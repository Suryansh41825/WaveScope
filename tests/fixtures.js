// Text in the format netsh prints, with made-up networks and addresses.

const GUID = '11111111-2222-3333-4444-555555555555';

export const connected = ({ ssid = 'Harbour House', signal = 82, rssi = -58 } = {}) => [
  '',
  'There is 1 interface on the system: ',
  '',
  '    Name                   : Wi-Fi',
  '    Description            : Example Wi-Fi 6E Adapter',
  `    GUID                   : ${GUID}`,
  '    Physical address       : 02:00:00:00:00:01',
  '    Interface type         : Primary',
  '    State                  : connected',
  `    SSID                   : ${ssid}`,
  '    AP BSSID               : 02:00:00:00:00:02',
  '    Band                   : 5 GHz',
  '    Channel                : 44',
  '    Network type           : Infrastructure',
  '    Radio type             : 802.11ax',
  '    Authentication         : WPA2-Personal',
  '    Cipher                 : CCMP',
  '    Connection mode        : Auto Connect',
  '    Receive rate (Mbps)    : 1201',
  '    Transmit rate (Mbps)   : 960.5',
  ...(signal === null ? [] : [`    Signal                 : ${signal}% `]),
  ...(rssi === null ? [] : [`    Rssi                   : ${rssi}`]),
  `    Profile                : ${ssid} `,
  '',
].join('\r\n');

const inState = (state, extra = []) => [
  '',
  'There is 1 interface on the system: ',
  '',
  '    Name                   : Wi-Fi',
  '    Description            : Example Wi-Fi 6E Adapter',
  `    GUID                   : ${GUID}`,
  '    Physical address       : 02:00:00:00:00:01',
  `    State                  : ${state}`,
  ...extra,
  '',
  '    Hosted network status  : Not available',
  '',
].join('\r\n');

export const disconnected = inState('disconnected', [
  '    Radio status           : Hardware On',
  '                             Software On',
]);

export const radioOff = inState('disconnected', [
  '    Radio status           : Hardware On',
  '                             Software Off',
]);

export const authenticating = inState('authenticating', ['    SSID                   : Harbour House']);

export const twoAdapters = disconnected + connected({ ssid: 'Second adapter' });

export const german = [
  '',
  'Es ist 1 Schnittstelle auf dem System vorhanden: ',
  '',
  '    Name                   : WLAN',
  '    Beschreibung           : Example Wi-Fi 6E Adapter',
  `    GUID                   : ${GUID}`,
  '    Physische Adresse      : 02:00:00:00:00:01',
  '    Status                 : Verbunden',
  '    SSID                   : Café Süd',
  '    BSSID                  : 02:00:00:00:00:02',
  '    Netzwerktyp            : Infrastruktur',
  '    Funktyp                : 802.11ac',
  '    Kanal                  : 36',
  '    Empfangsrate (MBit/s)  : 866.7',
  '    Signal                 : 61% ',
  '    Profil                 : Café Süd ',
  '',
].join('\r\n');

export const germanDisconnected = german.split('\r\n').slice(0, 7)
  .concat('    Status                 : Getrennt', '')
  .join('\r\n');

export const locationDenied = [
  'Network shell commands need location permission to access WLAN information.',
  'Turn on Location services on the Location page in Privacy & security settings.',
  'ms-settings:privacy-location',
  'Function WlanQueryInterface returns error 5:',
  'Access is denied.',
].join('\r\n');

export const serviceStopped = 'The Wireless AutoConfig Service (wlansvc) is not running.\r\n';
export const noAdapter = 'There is no wireless interface on the system.\r\n';
