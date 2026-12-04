import type { CategoryFilter } from '../types/stream';

const LAST_WATCHED_STORAGE_PREFIX = 'stream-hub-last-watched-v2';
const DEVICE_ID_STORAGE_KEY = 'stream-hub-device-id-v2';
const TV_RECEIVER_PREF_KEY = 'stream-hub-tv-receiver-mode-v2';

export type LastWatchedRecord = {
  sourceId: string;
  category?: CategoryFilter;
};

export type RemoteColorAction = 'red' | 'green' | 'yellow' | 'blue' | null;

export function isSmartTvBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /(Web0S|webOS|LG Browser|NetCast|LGE|SmartTV|SMART-TV|HbbTV|Tizen|VIDAA|BRAVIA)/i.test(ua);
}

export function detectDeviceDisplayName(): string {
  if (typeof navigator === 'undefined') return 'Tarayici';
  const ua = navigator.userAgent || '';
  if (/(Web0S|webOS|LG Browser|NetCast|LGE)/i.test(ua)) return 'LG webOS TV';
  if (/(SmartTV|SMART-TV|HbbTV|Tizen|VIDAA|BRAVIA)/i.test(ua)) return 'Akilli TV';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? 'Android Telefon' : 'Android Cihaz';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac';
  if (/Linux/i.test(ua)) return 'Bilgisayar';
  return 'Tarayici';
}

export function getOrCreateDeviceId(): string {
  const fallback = `dev-${Math.random().toString(36).slice(2, 10)}`;
  if (typeof window === 'undefined') return fallback;
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.trim()) return existing.trim();
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : fallback;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return fallback;
  }
}

export function loadTvReceiverPreference(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = localStorage.getItem(TV_RECEIVER_PREF_KEY);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
    return isSmartTvBrowser();
  } catch {
    return isSmartTvBrowser();
  }
}

export function saveTvReceiverPreference(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(TV_RECEIVER_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors.
  }
}

export function getRemoteColorAction(event: KeyboardEvent): RemoteColorAction {
  const code = event.keyCode || event.which;
  if (event.key === 'ColorF0Red' || code === 403) return 'red';
  if (event.key === 'ColorF1Green' || code === 404) return 'green';
  if (event.key === 'ColorF2Yellow' || code === 405) return 'yellow';
  if (event.key === 'ColorF3Blue' || code === 406) return 'blue';
  return null;
}

export function isRemoteBackKey(event: KeyboardEvent): boolean {
  const code = event.keyCode || event.which;
  return (
    event.key === 'Escape' ||
    event.key === 'GoBack' ||
    event.key === 'BrowserBack' ||
    code === 461
  );
}

function getLastWatchedKey(scope: string): string {
  const normalized = scope.trim().toLowerCase() || 'local';
  return `${LAST_WATCHED_STORAGE_PREFIX}:${normalized}`;
}

export function loadLastWatchedState(scope: string): LastWatchedRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(getLastWatchedKey(scope));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastWatchedRecord> | null;
    if (!parsed || typeof parsed.sourceId !== 'string' || !parsed.sourceId.trim()) {
      return null;
    }
    return {
      sourceId: parsed.sourceId.trim(),
      category: parsed.category,
    };
  } catch {
    return null;
  }
}

export function saveLastWatchedState(scope: string, record: LastWatchedRecord): void {
  if (typeof window === 'undefined' || !record.sourceId) return;
  try {
    localStorage.setItem(getLastWatchedKey(scope), JSON.stringify(record));
  } catch {
    // Ignore storage quota errors.
  }
}
