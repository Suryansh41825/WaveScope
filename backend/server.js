import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { loadStaticFile } from '../utils/staticFiles.js';

const FRONTEND = fileURLToPath(new URL('../frontend', import.meta.url));
const LOCAL_HOST = /^(([\w-]+\.)*localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
};

function sendJson(response, code, data) {
  response.writeHead(code, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(data));
}

function unavailableSnapshot() {
  return {
    status: 'error',
    reason: 'unavailable',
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
}

function isLocalOrigin(origin) {
  if (!origin) return true;
  try {
    const url = new URL(origin);
    return url.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\]|::1)$/i.test(url.hostname);
  } catch {
    return false;
  }
}

// A rescan takes no input at all: no body, no query, and a header that only a
// page served from this origin can add without a CORS preflight.
function isValidRescan(request, url) {
  if (url.searchParams.size > 0) return false;
  if (Number(request.headers['content-length'] ?? 0) !== 0) return false;
  if (request.headers['x-wavescope-action'] !== 'rescan') return false;
  return isLocalOrigin(request.headers.origin);
}

// Server-sent events: one long response that receives a line per update.
function streamUpdates(monitor, deviceScanner, response) {
  response.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/event-stream; charset=utf-8',
  });
  response.write('retry: 2000\n\n');

  const write = (event, data) => {
    if (!response.writableEnded) response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  const unsubscribes = [monitor.subscribe((event, data) => write(event, data))];
  if (deviceScanner) {
    unsubscribes.push(deviceScanner.subscribe((event, data) => write(event, data)));
  }
  response.on('close', () => unsubscribes.forEach((unsubscribe) => unsubscribe()));
}

export function createServer(monitor, deviceScanner = null) {
  return http.createServer(async (request, response) => {
    const fail = (code, message) => {
      response.writeHead(code, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      response.end(message);
    };

    // Stops other websites from reading the network name through DNS rebinding.
    if (!LOCAL_HOST.test(request.headers.host ?? '')) return fail(403, 'Local access only');

    let url;
    try {
      url = new URL(request.url, 'http://localhost');
    } catch {
      return fail(400, 'Bad request');
    }
    const urlPath = url.pathname;

    if (urlPath === '/api/devices/rescan') {
      if (request.method !== 'POST') return fail(405, 'Method not allowed');
      if (!deviceScanner) return sendJson(response, 503, unavailableSnapshot());
      if (!isValidRescan(request, url)) return fail(403, 'Rescan not allowed');
      const { snapshot } = deviceScanner.requestScan();
      return sendJson(response, 202, snapshot);
    }

    if (request.method !== 'GET') return fail(405, 'Method not allowed');

    if (urlPath === '/api/devices') {
      if (!deviceScanner) return sendJson(response, 503, unavailableSnapshot());
      return sendJson(response, 200, deviceScanner.getSnapshot());
    }
    if (urlPath === '/api/stream') return streamUpdates(monitor, deviceScanner, response);

    const file = await loadStaticFile(FRONTEND, urlPath);
    if (!file) return fail(404, 'Not found');

    response.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': file.type,
    });
    response.end(file.body);
  });
}
