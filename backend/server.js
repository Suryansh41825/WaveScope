import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { loadStaticFile } from '../utils/staticFiles.js';

const FRONTEND = fileURLToPath(new URL('../frontend', import.meta.url));
const LOCAL_HOST = /^(([\w-]+\.)*localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'",
  'X-Content-Type-Options': 'nosniff',
};

// Server-sent events: one long response that receives a line per reading.
function streamReadings(monitor, response) {
  response.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.write('retry: 2000\n\n');

  const unsubscribe = monitor.subscribe((event, data) => {
    response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  });
  response.on('close', unsubscribe);
}

export function createServer(monitor) {
  return http.createServer(async (request, response) => {
    const fail = (code, message) => {
      response.writeHead(code, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      response.end(message);
    };

    // Stops other websites from reading the network name through DNS rebinding.
    if (!LOCAL_HOST.test(request.headers.host ?? '')) return fail(403, 'Local access only');
    if (request.method !== 'GET') return fail(405, 'Method not allowed');

    const urlPath = request.url.split('?')[0];
    if (urlPath === '/api/stream') return streamReadings(monitor, response);

    const file = await loadStaticFile(FRONTEND, urlPath);
    if (!file) return fail(404, 'Not found');

    response.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': file.type,
      'Cache-Control': 'no-cache',
    });
    response.end(file.body);
  });
}
