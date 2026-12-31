import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseNotice } from '../frontend/js/notices.js';
import { deviceCounts, deviceDisplayName, deviceScanLabel, deviceScanNote, lanCountLabel } from '../frontend/js/devices.js';
import { createWeakSignalDetector, describeStandard, summarise } from '../frontend/js/summary.js';

const points = [
  { time: 1000, signal: 10 },
  { time: 50_000, signal: 60 },
  { time: 51_000, signal: null },
  { time: 52_000, signal: 81 },
];

test('statistics use only real readings inside the window', () => {
  assert.deepEqual(summarise(points, 10_000, 52_000), { average: 71, highest: 81, lowest: 60 });
  assert.deepEqual(summarise(points, 60_000, 52_000), { average: 50, highest: 81, lowest: 10 });
  assert.equal(summarise([{ time: 1, signal: null }], 1000, 2), null);
});

test('weak signal warning waits for three readings and does not flicker', () => {
  const update = createWeakSignalDetector();
  const signals = [39, 38, 41, 35, 35, 35, 42, 45, 20, null, 20];
  assert.deepEqual(
    signals.map(update),
    [false, false, false, false, false, true, true, false, false, false, false],
  );
});

test('chooses the right notice', () => {
  const connected = { status: 'connected', signal: 70, reason: null };
  const title = (state) => chooseNotice({ online: true, weak: false, reading: connected, ...state })?.title ?? null;
  const unavailable = (reason) => ({ status: 'unavailable', signal: null, reason });

  assert.equal(title({}), null);
  assert.equal(title({ reading: null }), null);
  assert.match(title({ weak: true }), /weak/);
  assert.match(title({ online: false }), /stopped/);
  assert.match(title({ reading: { status: 'disconnected', signal: null } }), /disconnected/);
  assert.match(title({ reading: { status: 'radio-off', signal: null } }), /turned off/);
  assert.match(title({ reading: { status: 'connected', signal: null } }), /unavailable/);
  assert.match(title({ reading: unavailable('location-permission') }), /hiding/);
  assert.match(title({ reading: unavailable('command-failed') }), /unavailable/);
});

test('names Wi-Fi standards', () => {
  assert.equal(describeStandard('802.11n'), 'Wi-Fi 4 (802.11n)');
  assert.equal(describeStandard('802.11g'), '802.11g');
  assert.equal(describeStandard(null), null);
});

test('labels devices without inventing names', () => {
  assert.equal(deviceDisplayName({ hostname: 'Phone-1', isLocal: false }), 'Phone-1');
  assert.equal(deviceDisplayName({ hostname: null, isLocal: false }), 'Unknown device');
  assert.equal(deviceDisplayName({ hostname: 'TEST-LAPTOP', isLocal: true }), 'TEST-LAPTOP (this laptop)');
  assert.equal(deviceDisplayName({ hostname: null, isLocal: true }), 'This laptop');
});

test('device scan status, counts and notes', () => {
  assert.equal(deviceScanLabel({ status: 'scanning' }), 'Scanning…');
  assert.equal(deviceScanLabel({ status: 'completed' }), 'Completed');
  assert.equal(deviceScanLabel(null), 'Not scanned yet');
  assert.deepEqual(deviceCounts({ counts: { detected: 3, mine: 1, others: 2 } }), { detected: 3, mine: 1, others: 2 });
  assert.deepEqual(deviceCounts(null), { detected: null, mine: null, others: null });
  assert.match(deviceScanNote({ status: 'error', reason: 'not-connected' }), /not connected/);
  assert.match(deviceScanNote({ status: 'completed' }), /not your router/);
});

test('LAN devices row: count, scanning, and Unavailable on failure', () => {
  assert.equal(lanCountLabel({ status: 'completed', deviceCount: 6 }), '6');
  assert.equal(lanCountLabel({ status: 'completed', deviceCount: 0 }), '0');
  assert.equal(lanCountLabel({ status: 'scanning', deviceCount: 6 }), '6');
  assert.equal(lanCountLabel({ status: 'scanning', deviceCount: null }), 'Scanning…');
  assert.equal(lanCountLabel({ status: 'error', deviceCount: 6, reason: 'probe-failed' }), 'Unavailable');
  assert.equal(lanCountLabel({ status: 'error', deviceCount: null }), 'Unavailable');
  assert.equal(lanCountLabel({ status: 'idle', deviceCount: null }), '–');
  assert.equal(lanCountLabel(null), '–');
  assert.equal(lanCountLabel({ status: 'completed', counts: { detected: 4 } }), '4');
});
