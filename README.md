# WaveScope – Wi-Fi Signal Monitor

WaveScope shows how strong your laptop's Wi-Fi connection is, live, in a browser
tab. It runs entirely on your Windows laptop, has no dependencies to install and
sends nothing to the internet.

![WaveScope dashboard](docs/screenshot.png)

*Screenshot taken with test data.*

## Start it

You need Windows 10 or 11 and [Node.js](https://nodejs.org) 18 or newer.

```powershell
git clone https://github.com/Suryansh41825/WaveScope.git
cd WaveScope
npm start
```

Open <http://localhost:4780>. Press `Ctrl+C` in the terminal to stop.

You can also double-click `start.bat`, which starts WaveScope and opens the
browser for you.

To use another port in PowerShell: `$env:PORT=4790; npm start`

## What it shows

- Network name, connection status, channel, band, Wi-Fi standard and link speed
- Signal strength as a percentage and in dBm, updated every second
- Connection quality
- A live graph of the last 1, 5 or 15 minutes
- Average, highest and lowest reading for the same period as the graph
- A warning when the signal stays weak, Wi-Fi drops, or readings are unavailable

| Quality   | Signal     |
| --------- | ---------- |
| Excellent | 80–100%    |
| Good      | 60–79%     |
| Moderate  | 40–59%     |
| Poor      | below 40%  |

## Where the numbers come from

Once a second, WaveScope runs `netsh wlan show interfaces` and reads the result.

- **Percentage:** exactly what Windows reports.
- **dBm:** recent Windows versions also report the real value (RSSI). WaveScope
  shows it as "reported by Windows". Otherwise it calculates `percentage / 2 − 100`
  and shows it with `≈` and "estimated from the percentage". An estimate can be
  10 dB or more away from the real value.
- **Missing readings:** shown as a dash and left as a gap in the graph. They are
  never filled in and never count towards the average.

Wi-Fi drivers don't always refresh their value every second, so the same number
several times in a row is normal.

The graph lives in memory only. It starts over when you join a different network
or restart WaveScope, and pauses while no browser tab is open.

## Troubleshooting

| Message | What to do |
| --- | --- |
| Windows is hiding Wi-Fi details | Newer Windows 11 versions require location access for Wi-Fi information. In Settings → Privacy & security → Location, turn on Location services and allow desktop apps. |
| No Wi-Fi adapter found | Enable the wireless adapter in Device Manager. |
| The Windows Wi-Fi service is not running | Open Services and start **WLAN AutoConfig**. |
| Port 4780 is already in use | WaveScope may already be running. Otherwise choose another port as shown above. |

On Windows in other languages, the network name, signal and connection are still
recognised. Link speed may show a dash.

## Tests

```powershell
npm test
```

The tests use saved command output with made-up networks, so they don't need Wi-Fi.

## Project structure

```
backend/
  index.js         starts the app
  server.js        serves the page and streams readings to it
  monitor.js       takes one reading per second and keeps the last 15 minutes
  wifiReader.js    runs netsh and builds a reading
utils/
  netshParser.js   turns netsh text into data
  signal.js        quality levels and the dBm estimate
  staticFiles.js   loads frontend files safely
frontend/
  index.html, css/styles.css
  js/app.js        updates the page
  js/stream.js     receives live readings and reconnects
  js/beam.js       the large signal indicator
  js/chart.js      the graph
  js/summary.js    statistics and weak-signal detection
  js/notices.js    all warning messages
tests/
```

The server only accepts connections from your own computer.
