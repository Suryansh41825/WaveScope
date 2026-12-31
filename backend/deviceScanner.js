import { execFile } from 'node:child_process';
import dns from 'node:dns';
import dgram from 'node:dgram';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { runNetsh } from './wifiReader.js';
import {
  buildDeviceReport, cleanHostname, intToIpv4, isPrivateIpv4, normalizeMac,
  parseArpOutput, parseRoutePrint, subnetInfo,
} from '../utils/deviceParser.js';
import { parseInterfaces } from '../utils/netshParser.js';

const INTERVAL_MS = 30_000;
const SETTLE_MS = 1300;
const PROBE_PORT = 9; // discard protocol: one small packet, nothing answered on purpose

function scanError(reason) {
  return Object.assign(new Error(reason), { reason });
}

function systemExe(name) {
  return path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', name);
}

function runExe(file, args, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, timeout: timeoutMs, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error?.killed) reject(scanError('timeout'));
      else if (error && !stdout && !stderr) reject(scanError('command-failed'));
      else resolve(stdout + stderr);
    });
  });
}

const runArp = () => runExe(systemExe('arp.exe'), ['-a']);
const runRoute = () => runExe(systemExe('route.exe'), ['print', '-4']);

function reverseHostname(ip) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 800);
    dns.reverse(ip, (error, names) => {
      clearTimeout(timer);
      resolve(error ? null : cleanHostname(names?.[0]));
    });
  });
}

// Asks every address on the laptop's own segment to answer at layer 2. A
// device that is awake replies to ARP while preparing to accept the packet,
// even when it ignores the packet itself or never blocks ICMP. The resulting ARP
// entries are read afterwards, so an incomplete cache cannot inflate the count.
function probeHosts(hosts, localAddress, settleMs = SETTLE_MS) {
  if (hosts.length === 0) return Promise.resolve();
  const payload = Buffer.from('WaveScope LAN discovery');
  const socket = dgram.createSocket('udp4');

  return new Promise((resolve, reject) => {
    let finished = false;
    const finish = (error) => {
      if (finished) return;
      finished = true;
      socket.close();
      if (error) reject(error);
      else resolve();
    };

    const sendRound = () => {
      for (const host of hosts) socket.send(payload, PROBE_PORT, host, () => {});
    };

    socket.once('error', () => finish(scanError('probe-failed')));
    socket.bind(0, localAddress, () => {
      sendRound();
      setTimeout(sendRound, 350);
      setTimeout(() => finish(), settleMs);
    });
  });
}

async function mapWithLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) || 1 }, worker));
  return results;
}

function localCandidates(networkInterfaces) {
  const candidates = [];
  for (const [name, addresses] of Object.entries(networkInterfaces)) {
    for (const address of addresses ?? []) {
      if ((address.family === 'IPv4' || address.family === 4) && !address.internal) {
        candidates.push({ name, address: address.address, netmask: address.netmask, mac: normalizeMac(address.mac) });
      }
    }
  }
  return candidates;
}

// Finds this laptop's address on the connected Wi-Fi network. The Wi-Fi
// adapter is matched by MAC address, so a second adapter or a VPN interface
// cannot quietly change which network gets scanned.
async function getLocalConfig(deps) {
  const candidates = localCandidates(deps.networkInterfaces());
  let wifiMac = null;
  let wifiSeen = false;
  let wifiConnected = false;

  try {
    const interfaces = parseInterfaces(await deps.readWifiText());
    if (interfaces.length > 0) {
      wifiSeen = true;
      const connected = interfaces.find((item) => item.status === 'connected');
      wifiConnected = Boolean(connected);
      wifiMac = normalizeMac(connected?.physicalAddress);
    }
  } catch {
    // Fall back to the default route below.
  }
  if (wifiSeen && !wifiConnected) throw scanError('not-connected');

  let routes = [];
  try {
    routes = parseRoutePrint(await deps.readRoutes());
  } catch {
    // The Wi-Fi match below can still work without a route table.
  }

  let selected = null;
  if (wifiMac) {
    selected = candidates.find((c) => c.mac === wifiMac) ?? null;
    if (!selected) throw scanError('no-local-address');
  } else {
    const routed = routes.map((route) => candidates.find((c) => c.address === route.interfaceAddress)).find(Boolean);
    selected = routed ?? candidates.find((c) => isPrivateIpv4(c.address)) ?? null;
  }
  if (!selected) throw scanError('no-local-address');
  if (!isPrivateIpv4(selected.address)) throw scanError('not-private-network');

  const subnet = subnetInfo(selected.address, selected.netmask);
  if (!subnet) throw scanError('no-local-address');
  const route = routes.find((r) => r.interfaceAddress === selected.address) ?? routes[0];
  return { ...selected, subnet, gateway: route?.gateway ?? null };
}

export async function scanDevices(deps, startedAt) {
  if (deps.platform !== 'win32') throw scanError('not-windows');
  const config = await getLocalConfig(deps);

  const hosts = [];
  for (let value = config.subnet.scanFirst; value <= config.subnet.scanLast; value += 1) {
    const ip = intToIpv4(value);
    if (ip !== config.address && ip !== config.gateway) hosts.push(ip);
  }

  await deps.probe(hosts, config.address);
  const arpOutput = await deps.readArp();
  const entries = parseArpOutput(arpOutput)
    .filter((entry) => entry.interfaceAddress === null || entry.interfaceAddress === config.address);

  const base = {
    entries,
    subnet: config.subnet,
    gateway: config.gateway,
    localAddress: config.address,
    localMac: config.mac,
    localHostname: deps.hostname(),
  };
  const preliminary = buildDeviceReport(base);
  const others = preliminary.devices.filter((device) => !device.isLocal);
  const names = await mapWithLimit(others, 16, async (device) => {
    try {
      return [device.ip, await deps.reverseHostname(device.ip)];
    } catch {
      return [device.ip, null];
    }
  });

  const report = buildDeviceReport({ ...base, hostnames: Object.fromEntries(names) });
  const completedAt = deps.now();
  return {
    status: 'completed',
    reason: null,
    startedAt,
    completedAt,
    lastScanAt: completedAt,
    lastAttemptAt: completedAt,
    subnet: report.subnet,
    scanSubnet: report.scanSubnet,
    gateway: report.gateway,
    localAddress: report.localAddress,
    counts: report.counts,
    deviceCount: report.counts.detected,
    devices: report.devices,
    method: 'active-lan-probe',
  };
}

const EMPTY_SNAPSHOT = {
  status: 'idle',
  reason: null,
  startedAt: null,
  completedAt: null,
  lastScanAt: null,
  lastAttemptAt: null,
  subnet: null,
  scanSubnet: null,
  gateway: null,
  localAddress: null,
  counts: { detected: null, mine: null, others: null },
  deviceCount: null,
  devices: [],
  method: 'active-lan-probe',
};

// Runs one discovery at a time on a 30-second rhythm. Subscribers (browser
// tabs) drive the schedule, so an idle WaveScope with no tab open does not
// keep probing the network.
export function createDeviceScanner(deps = {}) {
  const resolved = {
    platform: process.platform,
    networkInterfaces: () => os.networkInterfaces(),
    readWifiText: runNetsh,
    readRoutes: runRoute,
    readArp: runArp,
    probe: (hosts, localAddress) => probeHosts(hosts, localAddress, resolved.settleMs ?? SETTLE_MS),
    reverseHostname,
    hostname: () => os.hostname(),
    now: () => Date.now(),
    settleMs: SETTLE_MS,
    ...deps,
  };
  const intervalMs = resolved.intervalMs ?? INTERVAL_MS;

  const subscribers = new Set();
  let snapshot = structuredClone(EMPTY_SNAPSHOT);
  let active = null;
  let timer = null;

  function broadcast() {
    const copy = structuredClone(snapshot);
    for (const notify of subscribers) notify('devices', copy);
  }

  function scanNow() {
    if (active) return active;
    const startedAt = resolved.now();
    snapshot = { ...snapshot, status: 'scanning', startedAt, lastAttemptAt: startedAt };
    broadcast();

    active = (async () => {
      try {
        snapshot = await scanDevices(resolved, startedAt);
      } catch (error) {
        snapshot = {
          ...snapshot,
          status: 'error',
          reason: error.reason ?? 'scan-failed',
          startedAt,
          lastAttemptAt: startedAt,
          completedAt: resolved.now(),
        };
      } finally {
        broadcast();
        active = null;
      }
      return structuredClone(snapshot);
    })();
    return active;
  }

  function requestScan() {
    const coalesced = active !== null;
    const promise = scanNow();
    return { snapshot: structuredClone(snapshot), promise, coalesced };
  }

  function ensureTimer() {
    if (timer !== null) return;
    timer = setInterval(() => { scanNow(); }, intervalMs);
    timer.unref?.();
  }

  function subscribe(notify) {
    subscribers.add(notify);
    notify('devices', structuredClone(snapshot));
    if (subscribers.size === 1) {
      ensureTimer();
      const stale = snapshot.lastScanAt === null || resolved.now() - snapshot.lastScanAt >= intervalMs;
      if (snapshot.status === 'idle' || stale) scanNow();
    }

    return () => {
      subscribers.delete(notify);
      if (subscribers.size === 0 && timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
  }

  function stop() {
    if (timer !== null) clearInterval(timer);
    timer = null;
    subscribers.clear();
  }

  return {
    getSnapshot: () => structuredClone(snapshot),
    scanNow,
    requestScan,
    subscribe,
    stop,
  };
}
