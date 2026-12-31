import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildReading, readWifi } from '../backend/wifiReader.js';
import { estimateDbm, qualityFor } from '../utils/signal.js';
import * as netsh from './fixtures.js';

test('reads every field of a connected network', () => {
  assert.deepEqual(buildReading(netsh.connected()), {
    status: 'connected',
    reason: null,
    ssid: 'Harbour House',
    signal: 82,
    physicalAddress: '02:00:00:00:00:01',
    dbm: { value: -58, source: 'reported' },
    quality: 'Excellent',
    channel: 44,
    band: '5 GHz',
    radioType: '802.11ax',
    receiveMbps: 1201,
    transmitMbps: 960.5,
  });
});

test('marks dBm as estimated when Windows only gives a percentage', () => {
  const reading = buildReading(netsh.connected({ signal: 70, rssi: null }));
  assert.deepEqual(reading.dbm, { value: -65, source: 'estimated' });
});

test('ignores an RSSI that cannot be real', () => {
  assert.equal(buildReading(netsh.connected({ rssi: 0 })).dbm.source, 'estimated');
});

test('never fills in a missing signal', () => {
  const reading = buildReading(netsh.connected({ signal: null, rssi: null }));
  assert.equal(reading.status, 'connected');
  assert.equal(reading.signal, null);
  assert.equal(reading.dbm, null);
  assert.equal(reading.quality, null);
});

test('keeps unusual network names intact', () => {
  for (const ssid of ['100%', '5 GHz', 'Cafe: upstairs', 'software off', '東京 Wi-Fi']) {
    const reading = buildReading(netsh.connected({ ssid, signal: 55 }));
    assert.equal(reading.ssid, ssid);
    assert.equal(reading.signal, 55);
    assert.equal(reading.status, 'connected');
    assert.equal(reading.band, '5 GHz');
  }
});

test('tells disconnected, radio off and connecting apart, without a signal', () => {
  const cases = { disconnected: netsh.disconnected, 'radio-off': netsh.radioOff, connecting: netsh.authenticating };
  for (const [status, output] of Object.entries(cases)) {
    const reading = buildReading(output);
    assert.equal(reading.status, status);
    assert.equal(reading.signal, null);
    assert.equal(reading.dbm, null);
  }
});

test('prefers the connected adapter when there are several', () => {
  assert.equal(buildReading(netsh.twoAdapters).ssid, 'Second adapter');
});

test('understands translated Windows output', () => {
  const reading = buildReading(netsh.german);
  assert.equal(reading.status, 'connected');
  assert.equal(reading.ssid, 'Café Süd');
  assert.equal(reading.signal, 61);
  assert.equal(reading.channel, 36);
  assert.equal(reading.physicalAddress, '02:00:00:00:00:01');
  assert.equal(reading.radioType, '802.11ac');
  assert.equal(buildReading(netsh.germanDisconnected).status, 'disconnected');
});

test('explains why no reading is available', () => {
  assert.equal(buildReading(netsh.locationDenied).reason, 'location-permission');
  assert.equal(buildReading(netsh.serviceStopped).reason, 'service-stopped');
  assert.equal(buildReading(netsh.noAdapter).reason, 'no-adapter');
  assert.equal(buildReading('').reason, 'unreadable');
});

test('turns command failures into unavailable readings', async () => {
  const failing = (error) => () => Promise.reject(error);
  const timeout = await readWifi(failing(Object.assign(new Error(), { reason: 'timeout' })), 'win32');
  const missing = await readWifi(failing(new Error('ENOENT')), 'win32');
  const linux = await readWifi(failing(new Error()), 'linux');
  assert.deepEqual([timeout.reason, missing.reason, linux.reason], ['timeout', 'command-failed', 'not-windows']);
  assert.equal(missing.signal, null);
});

test('quality thresholds', () => {
  const expected = [
    [100, 'Excellent'], [80, 'Excellent'], [79, 'Good'], [60, 'Good'],
    [59, 'Moderate'], [40, 'Moderate'], [39, 'Poor'], [0, 'Poor'], [null, null],
  ];
  for (const [signal, quality] of expected) assert.equal(qualityFor(signal), quality);
});

test('dBm estimate follows the Windows scale', () => {
  assert.deepEqual([0, 50, 100, null].map(estimateDbm), [-100, -75, -50, null]);
});
