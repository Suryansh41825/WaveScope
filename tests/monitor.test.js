import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createMonitor } from '../backend/monitor.js';

function fakeReader(readings) {
  const read = async () => {
    read.calls += 1;
    return readings[Math.min(read.calls, readings.length) - 1];
  };
  read.calls = 0;
  return read;
}

function collect(monitor, count) {
  const events = [];
  let stop;
  const done = new Promise((resolve) => {
    stop = monitor.subscribe((event, data) => {
      events.push({ event, data: structuredClone(data) });
      if (events.length === count) resolve(events);
    });
  });
  return { done, stop };
}

const home = { ssid: 'Home', signal: 70 };
const gone = { ssid: null, signal: null };

test('sends history first, then one event per reading', async () => {
  const monitor = createMonitor({ read: fakeReader([home, gone, home]), intervalMs: 5 });
  const { done, stop } = collect(monitor, 4);
  const events = await done;
  stop();
  assert.deepEqual(events.map(({ event }) => event), ['history', 'reading', 'reading', 'reading']);
  assert.deepEqual(events.slice(1).map(({ data }) => data.signal), [70, null, 70]);
});

test('keeps history across a disconnect but starts over on another network', async () => {
  const read = fakeReader([home, gone, home, { ssid: 'Office', signal: 50 }]);
  const { done, stop } = collect(createMonitor({ read, intervalMs: 5 }), 5);
  const last = (await done).at(-1);
  stop();
  assert.equal(last.event, 'history');
  assert.deepEqual(last.data.points.map((point) => point.signal), [50]);
  assert.equal(last.data.reading.ssid, 'Office');
});

test('two viewers share one sampling loop, which stops when both leave', async () => {
  const read = fakeReader([home]);
  const monitor = createMonitor({ read, intervalMs: 20 });
  const first = collect(monitor, 4);
  const second = collect(monitor, 4);
  await Promise.all([first.done, second.done]);
  assert.equal(read.calls, 3);

  first.stop();
  second.stop();
  await sleep(60);
  assert.equal(read.calls, 3);

  const third = collect(monitor, 2);
  const [history] = await third.done;
  third.stop();
  assert.equal(history.data.points.length, 3);
});
