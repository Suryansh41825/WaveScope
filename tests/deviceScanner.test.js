import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createDeviceScanner } from '../backend/deviceScanner.js';
import * as lan from './fixtures.js';
import * as netsh from './fixtures.js';

let nowValue = 1000;
const now = () => {
  nowValue += 100;
  return nowValue;
};

function fakeDeps(overrides = {}) {
  const calls = { probe: [], reverse: [] };
  const deps = {
    platform: 'win32',
    intervalMs: 10_000,
    now,
    hostname: () => 'TEST-LAPTOP',
    networkInterfaces: () => ({
      'Wi-Fi': [{ family: 'IPv4', address: '192.168.1.20', netmask: '255.255.255.0', mac: '02:00:00:00:00:01', internal: false }],
      Ethernet: [{ family: 'IPv4', address: '10.0.0.20', netmask: '255.255.255.0', mac: '02:00:00:00:00:77', internal: false }],
    }),
    readWifiText: async () => netsh.connected(),
    readRoutes: async () => lan.routePrint,
    readArp: async () => lan.arpText,
    probe: async (hosts, localAddress) => { calls.probe.push({ hosts, localAddress }); },
    reverseHostname: async (ip) => { calls.reverse.push(ip); return ip === '192.168.1.5' ? 'Phone-1' : null; },
    ...overrides,
  };
  return { deps, calls };
}

test('runs an active probe on the Wi-Fi segment and reports detected devices', async () => {
  const { deps, calls } = fakeDeps();
  const scanner = createDeviceScanner(deps);
  const snapshot = await scanner.scanNow();

  assert.equal(snapshot.status, 'completed');
  assert.deepEqual(snapshot.counts, { detected: 2, mine: 1, others: 1 });
  assert.equal(snapshot.deviceCount, 2);
  assert.equal(snapshot.gateway, '192.168.1.1');
  assert.equal(snapshot.scanSubnet, '192.168.1.0/24');
  assert.equal(snapshot.devices[0].hostname, 'TEST-LAPTOP');
  assert.equal(snapshot.devices[1].hostname, 'Phone-1');
  assert.equal(calls.probe.length, 1);
  assert.equal(calls.probe[0].localAddress, '192.168.1.20');
  assert.equal(calls.probe[0].hosts.length, 252);
  assert.ok(!calls.probe[0].hosts.includes('192.168.1.1'));
  assert.ok(!calls.probe[0].hosts.includes('192.168.1.20'));
  assert.ok(!calls.probe[0].hosts.includes('192.168.1.0'));
  assert.ok(!calls.probe[0].hosts.includes('192.168.1.255'));
  assert.deepEqual(calls.reverse, ['192.168.1.5']);
  scanner.stop();
});

test('an empty network completes with only this laptop', async () => {
  const { deps } = fakeDeps({
    readArp: async () => 'Interface: 192.168.1.20 --- 0xf\n 192.168.1.1 02-00-00-00-00-02 dynamic\n',
  });
  const snapshot = await createDeviceScanner(deps).scanNow();
  assert.equal(snapshot.status, 'completed');
  assert.deepEqual(snapshot.counts, { detected: 1, mine: 1, others: 0 });
});

test('keeps the previous result when a scan fails', async () => {
  let fail = false;
  const { deps } = fakeDeps({
    probe: async () => { if (fail) throw Object.assign(new Error('probe'), { reason: 'probe-failed' }); },
  });
  const scanner = createDeviceScanner(deps);
  const good = await scanner.scanNow();
  fail = true;
  const bad = await scanner.scanNow();
  assert.equal(bad.status, 'error');
  assert.equal(bad.reason, 'probe-failed');
  assert.deepEqual(bad.counts, good.counts);
  assert.equal(bad.deviceCount, good.deviceCount);
  assert.deepEqual(bad.devices, good.devices);
  assert.equal(bad.lastScanAt, good.lastScanAt);
  scanner.stop();
});

test('does not scan when Wi-Fi is disconnected', async () => {
  const { deps, calls } = fakeDeps({ readWifiText: async () => netsh.disconnected, readRoutes: async () => '' });
  const snapshot = await createDeviceScanner(deps).scanNow();
  assert.equal(snapshot.status, 'error');
  assert.equal(snapshot.reason, 'not-connected');
  assert.equal(calls.probe.length, 0);
});

test('concurrent scan requests share a single probe', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let probes = 0;
  const { deps } = fakeDeps({ probe: async () => { probes += 1; await gate; } });
  const scanner = createDeviceScanner(deps);

  const pending = [scanner.scanNow(), scanner.scanNow(), scanner.scanNow()];
  assert.equal(scanner.requestScan().coalesced, true);
  await sleep(10);
  assert.equal(probes, 1);
  release();
  const snapshots = await Promise.all(pending);
  assert.ok(snapshots.every((s) => s.status === 'completed'));
  assert.equal(probes, 1);
  scanner.stop();
});

test('subscribing starts discovery and broadcasts the result', async () => {
  const { deps } = fakeDeps();
  const scanner = createDeviceScanner(deps);
  const statuses = [];
  let resolveDone;
  const done = new Promise((resolve) => { resolveDone = resolve; });
  const unsubscribe = scanner.subscribe((event, snapshot) => {
    assert.equal(event, 'devices');
    statuses.push(snapshot.status);
    if (snapshot.status === 'completed') resolveDone();
  });
  await done;
  unsubscribe();
  assert.deepEqual(statuses.slice(0, 3), ['idle', 'scanning', 'completed']);
  scanner.stop();
});

test('repeats scans on the interval until the last subscriber leaves', async () => {
  let probes = 0;
  const { deps } = fakeDeps({ intervalMs: 25, probe: async () => { probes += 1; } });
  const scanner = createDeviceScanner(deps);
  const unsubscribe = scanner.subscribe(() => {});
  await sleep(120);
  const seen = probes;
  assert.ok(seen >= 2, `expected repeated scans, saw ${seen}`);
  unsubscribe();
  await sleep(80);
  assert.equal(probes, seen);
  scanner.stop();
});
