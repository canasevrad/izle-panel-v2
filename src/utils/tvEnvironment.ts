import type { CategoryFilter } from '../types/stream';

const LAST_WATCHED_STORAGE_PREFIX = 'stream-hub-last-watched-v2';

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
