// Signal maths used by the backend. Everything here is a pure function.

const QUALITY_LEVELS = [
  { min: 80, label: 'Excellent' },
  { min: 60, label: 'Good' },
  { min: 40, label: 'Moderate' },
  { min: 0, label: 'Poor' },
];

export function qualityFor(signal) {
  if (!Number.isFinite(signal)) return null;
  return QUALITY_LEVELS.find((level) => signal >= level.min)?.label ?? null;
}

// Microsoft documents signal quality as a linear scale where 0% is -100 dBm
// and 100% is -50 dBm. Drivers are free to differ, so this is only an estimate.
export function estimateDbm(signal) {
  if (!Number.isFinite(signal)) return null;
  return Math.round(signal / 2 - 100);
}

// Prefer the RSSI that Windows reports. Older versions only give a percentage,
// in which case the value is estimated and marked as such.
export function resolveDbm(signal, rssi) {
  if (Number.isFinite(rssi) && rssi < 0 && rssi >= -120) {
    return { value: rssi, source: 'reported' };
  }
  const value = estimateDbm(signal);
  return value === null ? null : { value, source: 'estimated' };
}
