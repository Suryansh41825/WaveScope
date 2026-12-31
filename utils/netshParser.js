// Turns the text printed by `netsh wlan show interfaces` into plain objects.
//
// Netsh translates most labels to the Windows display language, so anything
// that can be recognised by the shape of its value is (GUID, "95%", "5 GHz").

const GUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const PERCENT = /^(\d{1,3})\s?%$/;
const BAND = /^[\d.,]+\s?GHz$/i;
const RADIO = /^802\.11\w*$/i;
const RADIO_OFF = /\b(hardware|software) off\b/i;

const CHANNEL_LABELS = [
  'channel', 'kanal', 'canal', 'canale', 'kanaal', 'kanał', 'канал',
  'チャネル', '채널', '信道', '通道',
];

const CONNECTING_STATES = ['associating', 'authenticating', 'discovering'];

function parseFields(block) {
  const fields = new Map();
  for (const line of block.split('\n')) {
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const label = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (label && !fields.has(label)) fields.set(label, value);
  }
  return fields;
}

function toNumber(value) {
  if (value === undefined || value === '') return null;
  const number = Number(value.replace(',', '.'));
  return Number.isFinite(number) ? number : null;
}

function findValue(fields, pattern) {
  for (const [label, value] of fields) {
    // A network may legitimately be called "100%" or "5 GHz".
    if (label === 'ssid') continue;
    if (pattern.test(value)) return value;
  }
  return null;
}

function parseSignal(fields) {
  const text = findValue(fields, PERCENT);
  if (text === null) return null;
  const signal = Number(PERCENT.exec(text)[1]);
  return signal <= 100 ? signal : null;
}

function parseStatus(fields, block, signal) {
  const state = fields.get('state')?.toLowerCase();
  if (state === 'connected') return 'connected';
  if (RADIO_OFF.test(block)) return 'radio-off';
  if (CONNECTING_STATES.includes(state)) return 'connecting';
  // Translated Windows: only a connected adapter lists a network and a signal.
  if (state === undefined && fields.has('ssid') && signal !== null) return 'connected';
  return 'disconnected';
}

function parsePhysicalAddress(fields) {
  for (const [label, value] of fields) {
    if (/bssid|ssid/.test(label)) continue;
    // First MAC-shaped value that is not the access point's BSSID.
    if (/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i.test(value)) return value;
  }
  return null;
}

function parseInterface(block) {
  const fields = parseFields(block);
  const signal = parseSignal(fields);
  const channelLabel = CHANNEL_LABELS.find((label) => fields.has(label));

  return {
    status: parseStatus(fields, block, signal),
    ssid: fields.get('ssid') || null,
    physicalAddress: parsePhysicalAddress(fields),
    signal,
    rssi: toNumber(fields.get('rssi')),
    channel: toNumber(fields.get(channelLabel)),
    band: findValue(fields, BAND),
    radioType: findValue(fields, RADIO),
    receiveMbps: toNumber(fields.get('receive rate (mbps)')),
    transmitMbps: toNumber(fields.get('transmit rate (mbps)')),
  };
}

export function parseInterfaces(output) {
  return output
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .filter((block) => [...parseFields(block).values()].some((value) => GUID.test(value)))
    .map(parseInterface);
}

// Explains why netsh returned no interfaces at all.
export function explainFailure(output) {
  if (/privacy-location|location permission|error 5\b/i.test(output)) return 'location-permission';
  if (/wlansvc/i.test(output)) return 'service-stopped';
  if (/no wireless interface/i.test(output)) return 'no-adapter';
  return 'unreadable';
}
