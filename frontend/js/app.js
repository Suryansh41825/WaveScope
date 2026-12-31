import { createBeam } from './beam.js';
import { createChart } from './chart.js';
import { deviceCounts, deviceDisplayName, deviceScanLabel, deviceScanNote, lanCountLabel } from './devices.js';
import { chooseNotice } from './notices.js';
import { connectStream } from './stream.js';
import { createWeakSignalDetector, describeStandard, summarise } from './summary.js';

const KEEP_MS = 15 * 60_000;
const NONE = '–';

const STATUS_LABELS = {
  connected: 'Connected',
  connecting: 'Connecting',
  disconnected: 'Disconnected',
  'radio-off': 'Wi-Fi off',
  unavailable: 'Unavailable',
};

const HEADINGS = {
  connecting: 'Joining a network…',
  disconnected: 'Not connected',
  'radio-off': 'Wi-Fi is off',
  unavailable: 'No Wi-Fi information',
};

const $ = (id) => document.getElementById(id);
const updateBeam = createBeam($('beam'));
const chart = createChart($('chart'), $('tooltip'));
const detectWeakSignal = createWeakSignalDetector();

const state = { points: [], reading: null, devices: null, weak: false, online: true, minutes: 1 };

function setText(id, text) {
  if ($(id).textContent !== text) $(id).textContent = text;
}

const percent = (value) => (value === null || value === undefined ? NONE : `${value}%`);

function renderHero(reading) {
  const { signal, dbm, quality } = reading;
  const connected = reading.status === 'connected';

  setText('network', connected ? reading.ssid ?? 'Hidden network' : HEADINGS[reading.status]);
  setText('signal', signal === null ? NONE : String(signal));
  setText('quality', quality ?? 'No reading');
  $('percent-sign').hidden = signal === null;
  $('hero').dataset.quality = quality ?? 'none';

  $('dbm').hidden = dbm === null;
  if (dbm) {
    const estimated = dbm.source === 'estimated';
    setText('dbm-value', `${estimated ? '≈ ' : ''}${String(dbm.value).replace('-', '−')} dBm`);
    setText('dbm-source', estimated ? 'estimated from the percentage' : 'reported by Windows');
  }

  for (const item of $('scale').children) {
    item.classList.toggle('current', item.dataset.level === quality);
  }
  updateBeam(signal);
}

function renderConnection(reading) {
  const { receiveMbps, transmitMbps } = reading;
  setText('status', STATUS_LABELS[reading.status]);
  setText('channel', reading.channel === null ? NONE : String(reading.channel));
  setText('band', reading.band ?? NONE);
  setText('standard', describeStandard(reading.radioType) ?? NONE);
  setText('speed', receiveMbps === null || transmitMbps === null
    ? NONE
    : `${receiveMbps} down / ${transmitMbps} up Mbps`);
}

function renderHistory() {
  const stats = summarise(state.points, state.minutes * 60_000, Date.now());
  setText('average', percent(stats?.average));
  setText('highest', percent(stats?.highest));
  setText('lowest', percent(stats?.lowest));
  setText('stats-title', state.minutes === 1 ? 'Last minute' : `Last ${state.minutes} minutes`);

  $('plot-empty').hidden = stats !== null;
  $('chart').setAttribute('aria-label', stats
    ? `Line graph of signal strength. Average ${stats.average}%, highest ${stats.highest}%, lowest ${stats.lowest}%.`
    : 'Line graph of signal strength. No readings yet.');
  chart.update(state.points, state.minutes);
}

function renderNotice() {
  const notice = chooseNotice(state);
  $('notice').hidden = !notice;
  if (!notice) return;

  $('notice').dataset.tone = notice.tone;
  setText('notice-title', notice.title);
  setText('notice-text', notice.text);
  $('notice-link').hidden = !notice.link;
  if (notice.link) {
    setText('notice-link', notice.link.label);
    $('notice-link').href = notice.link.href;
  }
}

function renderLive() {
  const { online, reading } = state;
  $('live').dataset.state = online ? (reading ? 'live' : 'connecting') : 'offline';
  document.body.classList.toggle('stale', !online);
  if (state.devices) renderDevices(state.devices);
  if (!online) setText('live-text', reading ? `Last reading ${formatTime(reading.time)}` : 'Offline');
  else if (reading) setText('live-text', `Live, updated ${formatTime(reading.time)}`);
}

const formatTime = (time) => new Date(time).toLocaleTimeString();

function renderDevices(snapshot) {
  if (!snapshot) return;
  state.devices = snapshot;
  const counts = deviceCounts(snapshot);
  const count = (value) => (value === null || value === undefined ? NONE : String(value));

  $('devices').dataset.status = snapshot.status;
  setText('lan-count', lanCountLabel(snapshot));
  setText('device-status', deviceScanLabel(snapshot));
  setText('device-detected', count(counts.detected));
  setText('device-mine', count(counts.mine));
  setText('device-others', count(counts.others));
  setText('device-scanned', snapshot.lastScanAt ? formatTime(snapshot.lastScanAt) : NONE);
  setText('device-note', deviceScanNote(snapshot));

  const button = $('rescan');
  button.disabled = !state.online || snapshot.status === 'scanning';
  setText('rescan', snapshot.status === 'scanning' ? 'Scanning…' : 'Rescan');

  const rows = $('device-rows');
  rows.replaceChildren();
  const devices = snapshot.devices ?? [];
  if (devices.length === 0) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 4;
    cell.textContent = snapshot.status === 'error' ? 'No devices from the last scan.' : 'No scan results yet.';
    row.append(cell);
    rows.append(row);
    return;
  }

  for (const device of devices) {
    const row = document.createElement('tr');
    const values = [deviceDisplayName(device), device.ip, device.mac ?? NONE, 'Detected'];
    for (const value of values) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    rows.append(row);
  }
}

function renderTitle() {
  const { online, reading } = state;
  const label = !online ? 'Offline'
    : reading?.signal != null ? `${reading.signal}% ${reading.quality}`
      : reading ? STATUS_LABELS[reading.status] : null;
  document.title = label ? `${label} – WaveScope` : 'WaveScope – Wi-Fi Signal Monitor';
}

function showReading(reading) {
  state.online = true;
  state.reading = reading;
  state.weak = detectWeakSignal(reading.signal);
  renderHero(reading);
  renderConnection(reading);
  renderHistory();
  renderNotice();
  renderLive();
  renderTitle();
}

connectStream({
  onHistory({ points, reading }) {
    state.points = points;
    // After a pause the stored reading is old. Wait for the next one instead.
    if (reading && Date.now() - reading.time < 3000) showReading(reading);
    else renderHistory();
  },
  onReading(reading) {
    state.points.push({ time: reading.time, signal: reading.signal });
    state.points = state.points.filter((point) => point.time > reading.time - KEEP_MS);
    showReading(reading);
  },
  onDevices(snapshot) {
    state.online = true;
    renderDevices(snapshot);
  },
  onOffline() {
    state.online = false;
    renderNotice();
    renderLive();
    renderTitle();
  },
});

$('windows').addEventListener('change', (event) => {
  state.minutes = Number(event.target.value);
  renderHistory();
});

$('rescan').addEventListener('click', async () => {
  if (state.devices) renderDevices({ ...state.devices, status: 'scanning' });
  try {
    const response = await fetch('/api/devices/rescan', {
      method: 'POST',
      headers: { 'X-WaveScope-Action': 'rescan' },
    });
    if (response.ok) renderDevices(await response.json());
    else if (state.devices) renderDevices(state.devices);
  } catch {
    if (state.devices) renderDevices(state.devices);
  }
});
