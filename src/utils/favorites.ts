const FAVORITES_STORAGE_PREFIX = 'stream-hub-favorites-v2';

function getFavoritesKey(userScope: string): string {
  const normalized = userScope.trim().toLowerCase() || 'local';
  return `${FAVORITES_STORAGE_PREFIX}:${normalized}`;
}

export function loadFavoriteIds(userScope: string): string[] {
  try {
    const raw = localStorage.getItem(getFavoritesKey(userScope));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed.filter(
          (item): item is string => typeof item === 'string' && item.trim().length > 0,
        ),
      ),
    );
  } catch {
    return [];
  }
}

export function saveFavoriteIds(userScope: string, ids: string[]): void {
  try {
    localStorage.setItem(getFavoritesKey(userScope), JSON.stringify(Array.from(new Set(ids))));
  } catch {
    // Ignore storage quota errors.
  }
}

const TURKISH_CHAR_MAP: Record<string, string> = {
  '\u0130': 'i',
  I: 'i',
  '\u0131': 'i',
  '\u015e': 's',
  '\u015f': 's',
  '\u011e': 'g',
  '\u011f': 'g',
  '\u00dc': 'u',
  '\u00fc': 'u',
  '\u00d6': 'o',
  '\u00f6': 'o',
  '\u00c7': 'c',
  '\u00e7': 'c',
};

export function normalizeSearchText(value: string): string {
  return value
    .replace(/[\u0130I\u0131\u015e\u015f\u011e\u011f\u00dc\u00fc\u00d6\u00f6\u00c7\u00e7]/g, (char) => TURKISH_CHAR_MAP[char] ?? char)
    .toLowerCase()
    .trim();
}
