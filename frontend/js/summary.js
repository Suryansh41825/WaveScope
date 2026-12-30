// Pure helpers that summarise readings. No DOM access, so Node can test them.

const WEAK_BELOW = 40;
const RECOVERED_AT = 45;
const WEAK_AFTER = 3;

// Average, highest and lowest of the real readings inside the time window.
export function summarise(points, windowMs, now) {
  const values = points
    .filter((point) => point.signal !== null && point.time >= now - windowMs)
    .map((point) => point.signal);
  if (values.length === 0) return null;

  return {
    average: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length),
    highest: Math.max(...values),
    lowest: Math.min(...values),
  };
}

// Three weak readings in a row raise the warning and it clears a little above
// the threshold, so a signal hovering around 40% doesn't make it flicker.
export function createWeakSignalDetector() {
  let weak = false;
  let streak = 0;

  return function update(signal) {
    if (signal === null) {
      weak = false;
      streak = 0;
    } else if (signal < WEAK_BELOW) {
      streak += 1;
      if (streak >= WEAK_AFTER) weak = true;
    } else {
      streak = 0;
      if (signal >= RECOVERED_AT) weak = false;
    }
    return weak;
  };
}

const WIFI_GENERATIONS = { n: 'Wi-Fi 4', ac: 'Wi-Fi 5', ax: 'Wi-Fi 6', be: 'Wi-Fi 7' };

export function describeStandard(radioType) {
  if (!radioType) return null;
  const generation = WIFI_GENERATIONS[radioType.toLowerCase().replace('802.11', '')];
  return generation ? `${generation} (${radioType})` : radioType;
}
