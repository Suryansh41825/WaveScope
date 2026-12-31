import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createDeviceScanner } from '../backend/deviceScanner.js';
import { createMonitor } from '../backend/monitor.js';
import { createServer } from '../backend/server.js';
import { buildReading } from '../backend/wifiReader.js';
import * as lan from './fixtures.js';
import * as netsh from './fixtures.js';

let releaseProbe;
let probes = 0;
let sequence = 0;
const scanner = createDeviceScanner({
  platform: 'win32',
  intervalMs: 60_000,
  now: () => { sequence += 1; return sequence * 1000; },
  hostname: () => 'TEST-LAPTOP',
  networkInterfaces: () => ({
    'Wi-Fi': [{ family: 'IPv4', address: '192.168.1.20', netmask: '255.255.255.0', mac: '02:00:00:00:00:01', internal: false }],
  }),
  readWifiText: async () => netsh.connected(),
  readRoutes: async () => lan.routePrint,
  readArp: async () => lan.arpText,
  probe: async () => { probes += 1; await new Promise((resolve) => { releaseProbe = resolve; }); },
  reverseHostname: async (ip) => (ip === '192.168.1.5' ? 'Phone-1' : null),
});
const server = createServer(
  createMonitor({ read: async () => buildReading(netsh.connected()), intervalMs: 1000 }),
  scanner,
);
let port;

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});
after(() => {
  scanner.stop();
  server.close();
  server.closeAllConnections?.();
});

function request(path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path, method, headers: { host: 'localhost', ...headers } },
      (response) => {
        let text = '';
        response.on('data', (chunk) => { text += chunk; });
        response.on('end', () => resolve({ status: response.statusCode, text, json: (() => { try { return JSON.parse(text); } catch { return null; } })() }));
      },
    );
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

const rescanHeaders = () => ({
  'x-wavescope-action': 'rescan',
  origin: `http://localhost:${port}`,
});

test('GET /api/devices returns the current snapshot', async () => {
  const res = await request('/api/devices');
  assert.equal(res.status, 200);
  assert.equal(res.json.status, 'idle');
  assert.deepEqual(res.json.counts, { detected: null, mine: null, others: null });
  assert.equal(res.json.deviceCount, null);
  assert.deepEqual(res.json.devices, []);
});

test('rescan needs the same-origin header, no body and no query', async () => {
  assert.equal((await request('/api/devices/rescan', { method: 'POST' })).status, 403);
  assert.equal((await request('/api/devices/rescan', {
    method: 'POST',
    headers: { ...rescanHeaders(), origin: 'https://evil.example' },
  })).status, 403);
  assert.equal((await request('/api/devices/rescan?target=8.8.8.8', {
    method: 'POST',
    headers: rescanHeaders(),
  })).status, 403);
  assert.equal((await request('/api/devices/rescan', {
    method: 'POST',
    headers: { ...rescanHeaders(), 'content-length': '4' },
    body: 'x=12',
  })).status, 403);
  assert.equal(probes, 0);
});

test('a valid rescan returns 202 and concurrent rescans probe once', async () => {
  const first = await request('/api/devices/rescan', { method: 'POST', headers: rescanHeaders() });
  assert.equal(first.status, 202);
  assert.equal(first.json.status, 'scanning');

  const second = await request('/api/devices/rescan', { method: 'POST', headers: rescanHeaders() });
  assert.equal(second.status, 202);
  await sleep(20);
  assert.equal(probes, 1);

  releaseProbe();
  let snapshot;
  for (let i = 0; i < 50 && snapshot?.status !== 'completed'; i += 1) {
    snapshot = (await request('/api/devices')).json;
    if (snapshot.status !== 'completed') await sleep(20);
  }
  assert.equal(snapshot.status, 'completed');
  assert.deepEqual(snapshot.counts, { detected: 2, mine: 1, others: 1 });
  assert.equal(snapshot.deviceCount, 2);
  assert.equal(snapshot.devices[1].hostname, 'Phone-1');
});

test('other methods and paths are rejected', async () => {
  assert.equal((await request('/api/devices')).status, 200);
  assert.equal((await request('/api/devices', { method: 'POST', headers: rescanHeaders() })).status, 405);
  assert.equal((await request('/api/devices/rescan')).status, 405);
});

test('the stream carries device updates next to signal readings', async () => {
  const response = await fetch(`http://127.0.0.1:${port}/api/stream`);
  let text = '';
  const decoder = new TextDecoder();
  for await (const chunk of response.body) {
    text += decoder.decode(chunk, { stream: true });
    if (text.includes('event: devices') && text.includes('event: reading')) break;
  }
  assert.match(text, /event: devices/);
  const deviceEvent = JSON.parse(/event: devices\ndata: (.+)\n/.exec(text)[1]);
  assert.ok('deviceCount' in deviceEvent);
  assert.match(text, /event: reading/);
});
