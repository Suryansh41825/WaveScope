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
- Detected devices on the same local network, refreshed every 30 seconds, with a manual rescan button
- A "LAN devices detected" count in the Connection card (shows "Unavailable" if a scan fails)

| Quality   | Signal     |
| --------- | ---------- |
| Excellent | 80–100%    |
| Good      | 60–79%     |
| Moderate  | 40–59%     |
| Poor      | below 40%  |

## How device discovery works

Every 30 seconds (and whenever you press **Rescan**) WaveScope actively probes
its own local network instead of just reading the ARP cache:

1. It identifies this laptop's address on the connected Wi-Fi network, matching
   the adapter by MAC address, and works out the local subnet.
2. It sends one small UDP packet (to the discard port) to each other address
   in that segment — capped at 254 addresses, so a large subnet is scanned one
   `/24` segment at a time and nothing outside your own network is contacted.
3. Devices that are awake answer the ARP request needed to deliver the packet.
   WaveScope then reads `arp -a` and keeps only the replies to this probe.
4. Duplicate addresses are merged, and the gateway, network and broadcast
   addresses are excluded. Reverse DNS names are shown when your router
   provides them; otherwise the device is "Unknown device".

Only one scan runs at a time — manual rescans during a scan join the running
one — and scans run independently of the once-a-second signal readings.

Endpoints: `GET /api/devices` returns the latest snapshot, `POST
/api/devices/rescan` starts a scan (same-origin pages only, no input), and
device updates also arrive on the existing `/api/stream` connection.

### Detected devices are not your router's client list

"Detected" means a device answered on your local network during that scan. It
is **not** proof of how many devices your router has connected:

- Sleeping phones and laptops often ignore probes until they wake up.
- Routers with client isolation, guest networks or separate VLANs can hide
  devices from each other — WaveScope then cannot see them at all.
- Devices that block incoming traffic, use another subnet, or sit behind a
  second router may be missed.
- A device that left moments before a scan can still appear once, and a
  phone using MAC randomisation can look like a new device.
- Hostnames come from your router's DNS and can be stale or wrong.

For an authoritative list, use your router's own client table. On shared or
public Wi-Fi, expect WaveScope to find fewer devices than are connected.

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

Device results also live in memory only. A failed scan keeps the previous
result and shows an error instead of guessing.

## Troubleshooting

| Message | What to do |
| --- | --- |
| Windows is hiding Wi-Fi details | Newer Windows 11 versions require location access for Wi-Fi information. In Settings → Privacy & security → Location, turn on Location services and allow desktop apps. |
| No Wi-Fi adapter found | Enable the wireless adapter in Device Manager. |
| The Windows Wi-Fi service is not running | Open Services and start **WLAN AutoConfig**. |
| Port 4780 is already in use | WaveScope may already be running. Otherwise choose another port as shown above. |
| A device is missing from the list | It may be asleep, isolated by the router, or on another subnet. Wake it and press Rescan. |
| The device scan shows an error | WaveScope scans only the network of the connected Wi-Fi adapter on a private address. Check the message in the Connected Devices panel. |

On Windows in other languages, the network name, signal and connection are still
recognised. Link speed may show a dash.

## Tests

```powershell
npm test
```

The tests use saved command output (netsh, ARP and route tables) with made-up
networks and addresses, so they don't need Wi-Fi. They cover duplicate
devices, gateway exclusion, identifying this laptop, empty networks, scan
failures, concurrent rescans and the API endpoints.

## Project structure

```
backend/
  index.js         starts the app
  server.js        serves the page, streams readings and answers device requests
  monitor.js       takes one reading per second and keeps the last 15 minutes
  wifiReader.js    runs netsh and builds a reading
  deviceScanner.js probes the local network and schedules 30-second scans
utils/
  netshParser.js   turns netsh text into data
  deviceParser.js  turns ARP and route output into a deduplicated device report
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
  js/devices.js    device counts, names and scan messages
tests/
```

The server only accepts connections from your own computer.
