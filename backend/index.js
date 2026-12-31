import { execFile } from 'node:child_process';
import { createDeviceScanner } from './deviceScanner.js';
import { createMonitor } from './monitor.js';
import { createServer } from './server.js';
import { readWifi } from './wifiReader.js';

const HOST = '127.0.0.1';
const port = Number(process.env.PORT || 4780);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`PORT must be a number from 1 to 65535, but it is "${process.env.PORT}".`);
  process.exit(1);
}

const url = `http://localhost:${port}`;
const server = createServer(
  createMonitor({ read: () => readWifi() }),
  createDeviceScanner(),
);

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. WaveScope may already be running at ${url}`);
    console.error('To use another port in PowerShell: $env:PORT=4790; npm start');
  } else {
    console.error(`WaveScope could not start: ${error.message}`);
  }
  process.exit(1);
});

server.listen(port, HOST, () => {
  console.log(`WaveScope is running at ${url}`);
  console.log('Press Ctrl+C to stop.');
  if (process.argv.includes('--open') && process.platform === 'win32') {
    execFile('cmd.exe', ['/c', 'start', '', url], { windowsHide: true }, () => {});
  }
});
