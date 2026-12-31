// Pure display helpers for the device panel. No DOM access, so Node can test them.

const STATUS_LABELS = {
  idle: 'Not scanned yet',
  scanning: 'Scanning…',
  completed: 'Completed',
  error: 'Error',
};

export function deviceScanLabel(snapshot) {
  return STATUS_LABELS[snapshot?.status] ?? 'Not scanned yet';
}

// A name is only ever what Windows or the router actually returned. Anything
// unknown stays unknown rather than being given an invented device type.
export function deviceDisplayName(device) {
  if (device.isLocal) return device.hostname ? `${device.hostname} (this laptop)` : 'This laptop';
  return device.hostname ?? 'Unknown device';
}

export function deviceCounts(snapshot) {
  return snapshot?.counts ?? { detected: null, mine: null, others: null };
}

// The Connection card row. A failed scan says "Unavailable" rather than a
// dash; while the very first scan runs it says "Scanning…"; after that the
// last real count stays visible while a new scan runs.
export function lanCountLabel(snapshot) {
  if (!snapshot) return '–';
  if (snapshot.status === 'error') return 'Unavailable';
  const count = snapshot.deviceCount ?? snapshot.counts?.detected;
  if (typeof count === 'number') return String(count);
  return snapshot.status === 'idle' ? '–' : 'Scanning…';
}

const ERROR_NOTES = {
  'not-connected': 'Wi-Fi is not connected, so there is no local network to scan. Connect, then rescan.',
  'not-windows': 'Device discovery needs Windows networking commands, which this system does not have.',
  'no-local-address': 'WaveScope could not find this laptop’s address on the connected Wi-Fi network.',
  'not-private-network': 'This laptop’s Wi-Fi address is not on a private local network, so WaveScope did not scan it.',
  'probe-failed': 'The local network probe could not be sent. Check that Windows allows WaveScope on private networks.',
  'arp-failed': 'Windows did not return the local address table. WaveScope will try again on the next scan.',
  'command-failed': 'A Windows networking command failed. WaveScope will try again on the next scan.',
  timeout: 'Windows was slow to answer during the scan. WaveScope will try again on the next scan.',
  unavailable: 'Device discovery is unavailable right now.',
};

export function deviceScanNote(snapshot) {
  if (!snapshot || snapshot.status === 'idle') return 'No scan yet. Detected devices are found on your local network.';
  if (snapshot.status === 'scanning') return 'Scanning your local network…';
  if (snapshot.status === 'error') return ERROR_NOTES[snapshot.reason] ?? 'The last device scan failed. WaveScope will try again.';
  return 'Detected means the device answered on your local network. This is not your router’s client list — sleeping or isolated devices can be missed, and the gateway is not counted.';
}
