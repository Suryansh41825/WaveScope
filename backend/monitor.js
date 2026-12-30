const INTERVAL_MS = 1000;
const HISTORY_MS = 15 * 60 * 1000;

// Takes one reading per second and shares it with every subscriber, however
// many browser tabs are open. Sampling stops when nobody is watching.
export function createMonitor({ read, intervalMs = INTERVAL_MS }) {
  const subscribers = new Set();
  let points = [];
  let latest = null;
  let network = null;
  let timer = null;
  let sampling = false;

  function broadcast(event, data) {
    for (const notify of subscribers) notify(event, data);
  }

  function record(reading) {
    // Readings from two networks don't belong in the same graph or average.
    const switched = reading.ssid !== null && network !== null && reading.ssid !== network;
    if (reading.ssid !== null) network = reading.ssid;
    if (switched) points = [];

    latest = reading;
    points.push({ time: reading.time, signal: reading.signal });
    points = points.filter((point) => point.time > reading.time - HISTORY_MS);

    if (switched) broadcast('history', { points, reading });
    else broadcast('reading', reading);
  }

  async function sample() {
    if (sampling) return;
    sampling = true;
    const started = Date.now();

    const reading = await read();
    record({ time: Date.now(), ...reading });
    sampling = false;

    // Counting from the start keeps a steady rhythm without overlapping runs.
    const wait = Math.max(0, intervalMs - (Date.now() - started));
    timer = subscribers.size > 0 ? setTimeout(sample, wait) : null;
  }

  function subscribe(notify) {
    subscribers.add(notify);
    notify('history', { points, reading: latest });
    if (timer === null) sample();

    return () => {
      subscribers.delete(notify);
      if (subscribers.size === 0) {
        clearTimeout(timer);
        timer = null;
      }
    };
  }

  return { subscribe };
}
