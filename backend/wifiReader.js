import { execFile } from 'node:child_process';
import { explainFailure, parseInterfaces } from '../utils/netshParser.js';
import { qualityFor, resolveDbm } from '../utils/signal.js';

const TIMEOUT_MS = 5000;

// Switching the code page first makes netsh print UTF-8, so network names
// with accents or non-Latin characters survive. The console is hidden and
// private to this command.
const COMMAND = 'chcp 65001>nul & "%SystemRoot%\\System32\\netsh.exe" wlan show interfaces';

export function runNetsh() {
  return new Promise((resolve, reject) => {
    execFile(
      process.env.ComSpec || 'cmd.exe',
      ['/d', '/s', '/c', `"${COMMAND}"`],
      { windowsHide: true, windowsVerbatimArguments: true, timeout: TIMEOUT_MS, encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (error?.killed) reject(Object.assign(error, { reason: 'timeout' }));
        // netsh exits with 1 for expected cases too, and explains itself in its output.
        else if (error && !stdout && !stderr) reject(error);
        else resolve(stdout + stderr);
      },
    );
  });
}

function emptyReading(status, reason = null) {
  return {
    status,
    reason,
    ssid: null,
    signal: null,
    dbm: null,
    quality: null,
    channel: null,
    band: null,
    radioType: null,
    receiveMbps: null,
    transmitMbps: null,
  };
}

export function buildReading(output) {
  const interfaces = parseInterfaces(output);
  if (interfaces.length === 0) return emptyReading('unavailable', explainFailure(output));

  const active = interfaces.find((item) => item.status === 'connected') ?? interfaces[0];
  if (active.status !== 'connected') return emptyReading(active.status);

  const { rssi, ...details } = active;
  return {
    ...details,
    reason: null,
    dbm: resolveDbm(active.signal, rssi),
    quality: qualityFor(active.signal),
  };
}

// Always resolves: a failed command becomes an "unavailable" reading.
export async function readWifi(run = runNetsh, platform = process.platform) {
  if (platform !== 'win32') return emptyReading('unavailable', 'not-windows');
  try {
    return buildReading(await run());
  } catch (error) {
    return emptyReading('unavailable', error.reason ?? 'command-failed');
  }
}
