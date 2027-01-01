import type { CategoryFilter } from '../types/stream';

const DEVICE_ID_STORAGE_KEY = 'stream-hub-device-id-v1';
const TV_RECEIVER_PREF_KEY = 'stream-hub-tv-receiver-enabled-v1';
const TV_MODE_PREF_KEY = 'stream-hub-tv-mode-pref-v1';
const LAST_WATCHED_PREFIX = 'stream-hub-last-watched-v1:';

export type RemoteColorAction = 'red' | 'green' | 'yellow' | 'blue';

export type RemoteMediaTransportAction =
  | 'play'
  | 'pause'
  | 'playPause'
  | 'stop'
  | 'rewind'
  | 'fastForward';

export type LastWatchedState = {
  sourceId: string;
  category: CategoryFilter;
};

export function isLgWebOsBrowser(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const win = window as Window & {
    webOS?: unknown;
    PalmSystem?: unknown;
    PalmServiceBridge?: unknown;
    WebOSServiceBridge?: unknown;
  };
  if (win.webOS || win.PalmSystem || win.PalmServiceBridge || win.WebOSServiceBridge) {
    return true;
  }
  return /\b(Web0S|webOS|NetCast|LGE|LG\s*Browser|LGSmartTV)\b/i.test(ua);
}

// LG webOS Homebrew Channel uzerinden kurulan Chromium tarayicisini (Linux aarch64 / armv7l / armv8l) tani!
export function isWebOsHomebrewChromium(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (isLgWebOsBrowser()) return false;
  const ua = navigator.userAgent || '';
  if (/Android|Windows|Macintosh|iPhone|iPad/i.test(ua)) return false;
  const isArmLinux =
    /\bLinux\s+(?:aarch64|armv[78][a-z]*|arm64)\b/i.test(ua) ||
    (/\bX11;\s*Linux\b/i.test(ua) &&
      typeof navigator.platform === 'string' &&
      /aarch64|armv/i.test(navigator.platform));
  const noTouch = (navigator.maxTouchPoints ?? 0) === 0;
  return isArmLinux && noTouch;
}

export function isSmartTvBrowser(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (isLgWebOsBrowser() || isWebOsHomebrewChromium()) return true;
  const ua = navigator.userAgent || '';
  return /\b(SMART-TV|SmartTV|Tizen|BRAVIA|HbbTV|VIDAA|Viera|AFT[A-Z0-9]*|Android\s*TV|GoogleTV|AppleTV|CrKey|Hisense|PhilipsTV|Opera\s*TV)\b/i.test(
    ua,
  );
}

export function detectDeviceDisplayName(): string {
  if (typeof navigator === 'undefined') return 'Web Cihazi';
  const ua = navigator.userAgent || '';

  if (isLgWebOsBrowser()) {
    return 'LG OLED webOS TV';
  }
  if (isWebOsHomebrewChromium()) {
    return 'LG TV Chromium';
  }
  if (/Tizen/i.test(ua)) return 'Samsung Smart TV';
  if (/BRAVIA/i.test(ua)) return 'Sony Bravia TV';
  if (/AFT|Android\s*TV|GoogleTV/i.test(ua)) return 'Android TV';
  if (isSmartTvBrowser()) return 'Smart TV';

  if (/SM-S918|Galaxy\s*S23/i.test(ua)) return 'Galaxy S23 Ultra';
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? 'Android Telefon' : 'Android Tablet';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Macintosh|Mac\s*OS/i.test(ua)) return 'Mac';
  if (/Linux/i.test(ua)) return 'Linux PC';
  return 'Web Tarayici';
}

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'server-device';
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.trim()) return existing.trim();
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `dev-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function loadTvModePreference(): boolean {
  if (typeof window === 'undefined') return false;
  const detectedTv = isSmartTvBrowser();
  try {
    const raw = localStorage.getItem(TV_MODE_PREF_KEY);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return detectedTv;
  } catch {
    return detectedTv;
  }
}

export function saveTvModePreference(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(TV_MODE_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors
  }
}

export function loadTvReceiverPreference(): boolean {
  if (typeof window === 'undefined') return false;
  const detectedTv = isSmartTvBrowser();
  try {
    const raw = localStorage.getItem(TV_RECEIVER_PREF_KEY);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return detectedTv;
  } catch {
    return detectedTv;
  }
}

export function saveTvReceiverPreference(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(TV_RECEIVER_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLastWatchedState(scope: string): LastWatchedState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${LAST_WATCHED_PREFIX}${scope || 'default'}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastWatchedState>;
    if (!parsed || typeof parsed.sourceId !== 'string' || !parsed.sourceId.trim()) {
      return null;
    }
    const category =
      typeof parsed.category === 'string' && parsed.category.trim()
        ? (parsed.category as CategoryFilter)
        : 'all';
    return { sourceId: parsed.sourceId.trim(), category };
  } catch {
    return null;
  }
}

export function saveLastWatchedState(scope: string, state: LastWatchedState): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      `${LAST_WATCHED_PREFIX}${scope || 'default'}`,
      JSON.stringify(state),
    );
  } catch {
    // Ignore storage quota errors
  }
}

function readLegacyKeyCode(event: KeyboardEvent): number {
  const legacy = event as KeyboardEvent & { keyCode?: number; which?: number };
  return Number(legacy.keyCode || legacy.which || 0);
}

// LG webOS Sihirli Kumanda Geri tusu (keyCode 461), Samsung Tizen (10009) ve standart Geri/Esc tuslari
export function isRemoteBackKey(event: KeyboardEvent): boolean {
  const code = readLegacyKeyCode(event);
  if (code === 461 || code === 10009) return true;
  const k = event.key;
  return (
    k === 'Escape' ||
    k === 'Backspace' ||
    k === 'GoBack' ||
    k === 'BrowserBack' ||
    k === 'XF86Back'
  );
}

// LG webOS Renkli Kumanda Tuslari: Kirmizi (403), Yesil (404), Sari (405), Mavi (406)
export function getRemoteColorAction(event: KeyboardEvent): RemoteColorAction | null {
  const code = readLegacyKeyCode(event);
  const k = event.key;
  if (code === 403 || k === 'ColorF0Red' || k === 'F1') return 'red';
  if (code === 404 || k === 'ColorF1Green' || k === 'F2') return 'green';
  if (code === 405 || k === 'ColorF2Yellow' || k === 'F3') return 'yellow';
  if (code === 406 || k === 'ColorF3Blue' || k === 'F4') return 'blue';
  return null;
}

// LG webOS CH+ / PAGE UP (keyCode 427 / 33)
export function isRemoteChannelUpKey(event: KeyboardEvent): boolean {
  const code = readLegacyKeyCode(event);
  const k = event.key;
  return (
    code === 427 ||
    code === 33 ||
    k === 'ChannelUp' ||
    k === 'PageUp' ||
    k === 'MediaTrackNext'
  );
}

// LG webOS CH- / PAGE DOWN (keyCode 428 / 34)
export function isRemoteChannelDownKey(event: KeyboardEvent): boolean {
  const code = readLegacyKeyCode(event);
  const k = event.key;
  return (
    code === 428 ||
    code === 34 ||
    k === 'ChannelDown' ||
    k === 'PageDown' ||
    k === 'MediaTrackPrevious'
  );
}

// LG webOS Medya Oynatma Tuslari: Play (415), Pause (19), PlayPause (179), Stop (413), Rewind (412), FastForward (417)
export function getRemoteMediaTransportAction(
  event: KeyboardEvent,
): RemoteMediaTransportAction | null {
  const code = readLegacyKeyCode(event);
  const k = event.key;

  if (code === 415 || k === 'MediaPlay') return 'play';
  if (code === 19 || k === 'MediaPause') return 'pause';
  if (code === 179 || k === 'MediaPlayPause') return 'playPause';
  if (code === 413 || k === 'MediaStop') return 'stop';
  if (code === 412 || k === 'MediaRewind') return 'rewind';
  if (code === 417 || k === 'MediaFastForward') return 'fastForward';
  return null;
}
