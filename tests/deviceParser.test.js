import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildDeviceReport, cleanHostname, parseArpOutput, parseRoutePrint, subnetInfo,
} from '../utils/deviceParser.js';
import { arpText, routePrint } from './fixtures.js';

test('parses ARP sections and normalises MAC addresses', () => {
  const entries = parseArpOutput(arpText);
  assert.equal(entries.length, 8);
  assert.deepEqual(entries[1], {
    interfaceAddress: '192.168.1.20',
    ip: '192.168.1.5',
    mac: '02:00:00:00:00:05',
    type: 'dynamic',
  });
  assert.equal(entries.at(-1).interfaceAddress, '10.0.0.20');
  assert.equal(parseArpOutput('not arp output').length, 0);
});

test('parses the default route', () => {
  assert.deepEqual(parseRoutePrint(routePrint), [
    { gateway: '192.168.1.1', interfaceAddress: '192.168.1.20', metric: 50 },
  ]);
});

test('caps a large subnet scan at the local /24 segment', () => {
  const subnet = subnetInfo('10.20.30.40', '255.255.0.0');
  assert.equal(subnet.cidr, '10.20.0.0/16');
  assert.equal(subnet.scanCidr, '10.20.30.0/24');
  assert.equal(subnet.scanNetworkAddress, '10.20.30.0');
  assert.equal(subnet.scanBroadcastAddress, '10.20.30.255');
  assert.equal(subnetInfo('192.168.1.256', '255.255.255.0'), null);
  assert.equal(subnetInfo('192.168.1.8', '255.0.255.0'), null);
});

test('excludes gateway, network, broadcast and duplicates, and counts this laptop separately', () => {
  const report = buildDeviceReport({
    entries: parseArpOutput(arpText),
    subnet: subnetInfo('192.168.1.20', '255.255.255.0'),
    gateway: '192.168.1.1',
    localAddress: '192.168.1.20',
    localMac: '02-00-00-00-00-01',
    localHostname: 'TEST-LAPTOP',
    hostnames: { '192.168.1.5': 'Phone-1' },
  });

  assert.deepEqual(report.counts, { detected: 2, mine: 1, others: 1 });
  assert.deepEqual(report.devices.map((d) => [d.ip, d.mac, d.hostname, d.isLocal]), [
    ['192.168.1.20', '02:00:00:00:00:01', 'TEST-LAPTOP', true],
    ['192.168.1.5', '02:00:00:00:00:05', 'Phone-1', false],
  ]);
});

test('deduplicates by IP as well as by MAC', () => {
  const report = buildDeviceReport({
    entries: [
      { ip: '192.168.1.5', mac: '02:00:00:00:00:05' },
      { ip: '192.168.1.5', mac: '02:00:00:00:00:06' },
      { ip: '192.168.1.6', mac: '02:00:00:00:00:05' },
    ],
    subnet: subnetInfo('192.168.1.20', '255.255.255.0'),
    gateway: '192.168.1.1',
    localAddress: '192.168.1.20',
    localMac: '02:00:00:00:00:01',
    localHostname: null,
  });
  assert.deepEqual(report.counts, { detected: 2, mine: 1, others: 1 });
});

test('an empty network is a completed scan with only this laptop', () => {
  const report = buildDeviceReport({
    entries: [{ ip: '192.168.1.1', mac: '02:00:00:00:00:02' }],
    subnet: subnetInfo('192.168.1.20', '255.255.255.0'),
    gateway: '192.168.1.1',
    localAddress: '192.168.1.20',
    localMac: '02:00:00:00:00:01',
    localHostname: null,
  });
  assert.deepEqual(report.counts, { detected: 1, mine: 1, others: 0 });
  assert.equal(report.devices[0].hostname, null);
});

test('only accepts plausible hostnames', () => {
  assert.equal(cleanHostname('Redmi-Note_5.'), 'Redmi-Note_5');
  assert.equal(cleanHostname('192.168.1.5'), null);
  assert.equal(cleanHostname('not a hostname!'), null);
  assert.equal(cleanHostname(''), null);
  assert.equal(cleanHostname(null), null);
});
