import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { createMonitor } from '../backend/monitor.js';
import { createServer } from '../backend/server.js';
import { buildReading } from '../backend/wifiReader.js';
import * as netsh from './fixtures.js';

const read = async () => buildReading(netsh.connected());
const server = createServer(createMonitor({ read, intervalMs: 10 }));
let port;

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});
after(() => {
  server.close();
  server.closeAllConnections?.();
});

// http.request sends the path and Host header exactly as written.
function get(path, { method = 'GET', host = 'localhost' } = {}) {
  return new Promise((resolve, reject) => {
    http.request({ host: '127.0.0.1', port, path, method, headers: { host } }, (response) => {
      let body = '';
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, type: response.headers['content-type'], body }));
    }).on('error', reject).end();
  });
}

test('serves the page and its assets', async () => {
  const page = await get('/');
  assert.equal(page.status, 200);
  assert.match(page.body, /WaveScope/);

  const assets = [...page.body.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((match) => match[1]);
  assert.ok(assets.length >= 3);
  for (const asset of assets) assert.equal((await get(asset)).status, 200, asset);
});

test('rejects unknown files, path traversal, other methods and other hosts', async () => {
  assert.equal((await get('/missing.js')).status, 404);
  assert.equal((await get('/../backend/server.js')).status, 404);
  assert.equal((await get('/..%5cbackend%5cserver.js')).status, 404);
  assert.equal((await get('/%')).status, 404);
  assert.equal((await get('/', { method: 'POST' })).status, 405);
  assert.equal((await get('/', { host: 'evil.example' })).status, 403);
  assert.equal((await get('/', { host: 'localhost.evil.example' })).status, 403);
});

test('streams live readings', async () => {
  const response = await fetch(`http://127.0.0.1:${port}/api/stream`);
  assert.match(response.headers.get('content-type'), /text\/event-stream/);

  let text = '';
  const decoder = new TextDecoder();
  for await (const chunk of response.body) {
    text += decoder.decode(chunk, { stream: true });
    if (text.split('event: reading').length > 2) break;
  }
  assert.match(text, /event: history/);
  const reading = JSON.parse(/event: reading\ndata: (.+)\n/.exec(text)[1]);
  assert.equal(reading.ssid, 'Harbour House');
  assert.equal(reading.signal, 82);
  assert.ok(Math.abs(Date.now() - reading.time) < 5000);
});
