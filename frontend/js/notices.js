// Every message WaveScope can show above the dashboard, in one place.

const LOST_SERVER = {
  tone: 'alert',
  title: 'WaveScope has stopped.',
  text: 'Run npm start in the project folder. This page reconnects by itself.',
};

const BY_STATUS = {
  disconnected: {
    tone: 'alert',
    title: 'Wi-Fi is disconnected.',
    text: 'Pick a network from the taskbar. Readings resume as soon as you are back online.',
  },
  'radio-off': {
    tone: 'alert',
    title: 'Wi-Fi is turned off.',
    text: 'Turn it on from the taskbar, or check whether airplane mode is on.',
  },
  connecting: {
    tone: 'info',
    title: 'Joining a network.',
    text: 'Readings start once Windows finishes connecting.',
  },
};

const BY_REASON = {
  'location-permission': {
    tone: 'alert',
    title: 'Windows is hiding Wi-Fi details.',
    text: 'Turn on Location services and allow desktop apps to use your location. Windows requires it for Wi-Fi information.',
    link: { label: 'Open Location settings', href: 'ms-settings:privacy-location' },
  },
  'no-adapter': {
    tone: 'alert',
    title: 'No Wi-Fi adapter found.',
    text: 'Check that your wireless adapter is plugged in and enabled in Device Manager.',
  },
  'service-stopped': {
    tone: 'alert',
    title: 'The Windows Wi-Fi service is not running.',
    text: 'Open Services, then start WLAN AutoConfig.',
  },
  'not-windows': {
    tone: 'alert',
    title: 'WaveScope needs Windows.',
    text: 'It reads the signal with the Windows netsh command, which this system does not have.',
  },
  timeout: {
    tone: 'alert',
    title: 'Windows is slow to answer.',
    text: 'The last reading timed out. WaveScope keeps trying.',
  },
};

const NO_READING = {
  tone: 'alert',
  title: 'The signal reading is unavailable.',
  text: 'Windows did not return a usable value. WaveScope keeps trying.',
};

const WEAK = {
  tone: 'warning',
  title: 'Your signal is weak.',
  text: 'Move closer to the router, or clear walls and metal objects out of the way.',
};

export function chooseNotice({ online, reading, weak }) {
  if (!online) return LOST_SERVER;
  if (!reading) return null;
  if (reading.status === 'unavailable') return BY_REASON[reading.reason] ?? NO_READING;
  if (reading.status !== 'connected') return BY_STATUS[reading.status] ?? NO_READING;
  if (reading.signal === null) return NO_READING;
  return weak ? WEAK : null;
}
