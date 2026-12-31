// Pure helpers for turning Windows ARP and route output into a device report.
// Nothing here runs a command or touches the network, so it can be tested
// with saved text.

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const MAC = /^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i;
const HOSTNAME = /^[A-Za-z0-9]([A-Za-z0-9._-]{0,62}[A-Za-z0-9])?$/;

export function ipv4ToInt(ip) {
  const match = IPV4.exec(ip ?? '');
  if (!match) return null;
  const octets = match.slice(1).map(Number);
  if (octets.some((octet) => octet > 255)) return null;
  return ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
}

export function intToIpv4(value) {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255].join('.');
}

export function isPrivateIpv4(ip) {
  const value = ipv4ToInt(ip);
  if (value === null) return false;
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function normalizeMac(value) {
  if (!MAC.test(value ?? '')) return null;
  return value.replace(/-/g, ':').toUpperCase();
}

function isUsableMac(mac) {
  if (mac === null) return false;
  if (mac === '00:00:00:00:00:00' || mac === 'FF:FF:FF:FF:FF:FF') return false;
  // The low bit of the first octet marks a multicast address.
  return (Number.parseInt(mac.slice(0, 2), 16) & 1) === 0;
}

// Subnet of an address, plus the segment that is actually scanned. Scans are
// capped at one /24: home networks are usually /24, and probing a whole /16
// would mean thousands of packets.
export function subnetInfo(address, netmask) {
  const ip = ipv4ToInt(address);
  const mask = ipv4ToInt(netmask);
  if (ip === null || mask === null) return null;

  let prefixLength = 0;
  let seenZero = false;
  for (let bit = 31; bit >= 0; bit -= 1) {
    if (((mask >>> bit) & 1) === 1) {
      if (seenZero) return null; // non-contiguous mask
      prefixLength += 1;
    } else {
      seenZero = true;
    }
  }
  if (prefixLength === 32) return null;

  const network = (ip & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const scanPrefixLength = Math.max(prefixLength, 24);
  const scanMask = scanPrefixLength === 0 ? 0 : (0xffffffff << (32 - scanPrefixLength)) >>> 0;
  const scanNetwork = (ip & scanMask) >>> 0;
  const scanBroadcast = (scanNetwork | (~scanMask >>> 0)) >>> 0;

  return {
    networkAddress: intToIpv4(network),
    broadcastAddress: intToIpv4(broadcast),
    prefixLength,
    cidr: `${intToIpv4(network)}/${prefixLength}`,
    scanNetworkAddress: intToIpv4(scanNetwork),
    scanBroadcastAddress: intToIpv4(scanBroadcast),
    scanPrefixLength,
    scanCidr: `${intToIpv4(scanNetwork)}/${scanPrefixLength}`,
    scanFirst: scanNetwork + 1,
    scanLast: scanBroadcast - 1,
  };
}

// `arp -a` lists one section per interface. Older or translated output may
// have no header, in which case interfaceAddress is null.
export function parseArpOutput(output) {
  const entries = [];
  let interfaceAddress = null;

  for (const rawLine of String(output ?? '').replace(/\r/g, '').split('\n')) {
    const header = /^Interface:\s*(\S+)\s+---/.exec(rawLine.trim());
    if (header) {
      interfaceAddress = ipv4ToInt(header[1]) === null ? null : header[1];
      continue;
    }

    const match = /^\s*(\d{1,3}(?:\.\d{1,3}){3})\s+([0-9a-f]{2}(?:[-:][0-9a-f]{2}){5})\s+(\S+)/i.exec(rawLine);
    if (!match || ipv4ToInt(match[1]) === null) continue;
    entries.push({
      interfaceAddress,
      ip: match[1],
      mac: normalizeMac(match[2]),
      type: match[3].toLowerCase(),
    });
  }
  return entries;
}

// Default routes from `route print -4`: destination, mask, gateway, interface.
export function parseRoutePrint(output) {
  const routes = [];
  for (const rawLine of String(output ?? '').replace(/\r/g, '').split('\n')) {
    const match = /^\s*(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\d+)\s*$/.exec(rawLine);
    if (!match) continue;
    const [, destination, , gateway, interfaceAddress, metric] = match;
    if (destination !== '0.0.0.0') continue;
    if (ipv4ToInt(gateway) === null || ipv4ToInt(interfaceAddress) === null) continue;
    routes.push({ gateway, interfaceAddress, metric: Number(metric) });
  }
  return routes;
}

export function cleanHostname(value) {
  if (typeof value !== 'string') return null;
  const hostname = value.trim().replace(/\.+$/, '');
  if (!HOSTNAME.test(hostname) || ipv4ToInt(hostname) !== null) return null;
  return hostname;
}

function hostnameFor(hostnames, ip) {
  const value = hostnames instanceof Map ? hostnames.get(ip) : hostnames?.[ip];
  return cleanHostname(value);
}

// Builds the device list from ARP entries. The gateway, network and broadcast
// addresses are never counted as devices. This laptop is added from its own
// known address, because it does not appear in its own ARP cache.
export function buildDeviceReport({ entries, subnet, gateway, localAddress, localMac, localHostname, hostnames = {} }) {
  const excluded = new Set(
    [gateway, subnet.networkAddress, subnet.broadcastAddress, subnet.scanNetworkAddress, subnet.scanBroadcastAddress, '255.255.255.255']
      .filter((ip) => ipv4ToInt(ip) !== null),
  );

  const candidates = entries
    .filter((entry) => {
      const ip = ipv4ToInt(entry.ip);
      const mac = normalizeMac(entry.mac);
      if (ip === null || !isUsableMac(mac)) return false;
      if (ip < subnet.scanFirst || ip > subnet.scanLast) return false;
      if (excluded.has(entry.ip) || entry.ip === localAddress) return false;
      return true;
    })
    .sort((a, b) => ipv4ToInt(a.ip) - ipv4ToInt(b.ip) || String(normalizeMac(a.mac)).localeCompare(normalizeMac(b.mac)));

  const byMac = new Map();
  const byIp = new Map();
  const others = [];
  for (const entry of candidates) {
    const mac = normalizeMac(entry.mac);
    if (byMac.has(mac) || byIp.has(entry.ip)) continue;
    const device = {
      ip: entry.ip,
      mac,
      hostname: hostnameFor(hostnames, entry.ip),
      status: 'detected',
      isLocal: false,
    };
    byMac.set(mac, device);
    byIp.set(entry.ip, device);
    others.push(device);
  }

  const local = {
    ip: localAddress,
    mac: normalizeMac(localMac),
    hostname: cleanHostname(localHostname),
    status: 'detected',
    isLocal: true,
  };
  const devices = [local, ...others];

  return {
    subnet: subnet.cidr,
    scanSubnet: subnet.scanCidr,
    gateway: ipv4ToInt(gateway) === null ? null : gateway,
    localAddress,
    devices,
    counts: {
      detected: devices.length,
      mine: 1,
      others: others.length,
    },
  };
}
