// Receives readings from the local server and reports whether it is reachable.

const SILENCE_MS = 8000;
const RETRY_MS = 3000;

export function connectStream({ onHistory, onReading, onDevices, onOffline }) {
  let source = null;
  let lastMessage = Date.now();

  function handle(callback) {
    return (event) => {
      lastMessage = Date.now();
      if (callback) callback(JSON.parse(event.data));
    };
  }

  function open() {
    source?.close();
    lastMessage = Date.now();
    source = new EventSource('/api/stream');
    source.addEventListener('history', handle(onHistory));
    source.addEventListener('reading', handle(onReading));
    source.addEventListener('devices', handle(onDevices));
    source.addEventListener('error', () => {
      onOffline();
      // The browser retries by itself unless the connection was refused outright.
      if (source.readyState === EventSource.CLOSED) setTimeout(open, RETRY_MS);
    });
  }

  // A reading arrives every second, so a long silence means the link is stuck.
  setInterval(() => {
    if (source.readyState === EventSource.OPEN && Date.now() - lastMessage > SILENCE_MS) {
      onOffline();
      open();
    }
  }, 1000);

  open();
}
