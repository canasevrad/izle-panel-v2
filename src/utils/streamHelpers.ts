import type {
  ParsedM3uChannel,
  SourceCategory,
  StoredSourceCategory,
  StreamSource,
} from '../types/stream';

export const STORAGE_KEY = 'stream-hub-sources-v1';
export const LEGACY_FILM_PREFIX = '[FILM] ';
export const MUSIC_CATEGORY_PREFIX = '[MUZIK] ';
export const HIDDEN_CATEGORY_PREFIX = '[GIZLI] ';

export const AUTO_SWITCH_MIN_SOURCE_WAIT_MS = 3500;
export const AUTO_HEALTH_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const HEALTH_CHECK_TIMEOUT_MS = 7000;
export const HEALTH_CHECK_SPACING_MS = 450;
export const LEFT_PANEL_OPEN_DELAY_MS = 70;
export const LEFT_PANEL_CLOSE_DELAY_MS = 320;

export const defaultSources: StreamSource[] = [
  {
    id: crypto.randomUUID(),
    name: 'TRT Spor (ornek)',
    url: 'https://www.youtube.com/embed/jfKfPfyJRdk',
    category: 'sports',
    enabled: true,
  },
];

export function isValidUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function isMixedContentUrl(url: string): boolean {
  return (
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    /^http:\/\//i.test(url)
  );
}

export function categoryLabel(category: SourceCategory): string {
  if (category === 'sports') return 'Mac Yayinlari';
  if (category === 'film') return 'Film';
  if (category === 'tv') return 'TV';
  if (category === 'hidden') return 'Gizli';
  return 'Muzik';
}

export function isSourceCategory(value: string): value is SourceCategory {
  return (
    value === 'sports' ||
    value === 'tv' ||
    value === 'film' ||
    value === 'music' ||
    value === 'hidden'
  );
}

export function stripLegacyFilmPrefix(name: string): string {
  return name.startsWith(LEGACY_FILM_PREFIX) ? name.slice(LEGACY_FILM_PREFIX.length) : name;
}

export function stripMusicPrefix(name: string): string {
  return name.startsWith(MUSIC_CATEGORY_PREFIX) ? name.slice(MUSIC_CATEGORY_PREFIX.length) : name;
}

export function stripHiddenPrefix(name: string): string {
  return name.startsWith(HIDDEN_CATEGORY_PREFIX) ? name.slice(HIDDEN_CATEGORY_PREFIX.length) : name;
}

export function stripCategoryPrefixes(name: string): string {
  return stripHiddenPrefix(stripMusicPrefix(stripLegacyFilmPrefix(name)));
}

export function getDisplayCategoryFromStored(
  storedCategory: string,
  storedName: string,
): SourceCategory | null {
  if (storedCategory === 'film') return 'film';
  if (storedCategory === 'general' && storedName.startsWith(LEGACY_FILM_PREFIX)) return 'film';
  if (storedCategory === 'general' && storedName.startsWith(MUSIC_CATEGORY_PREFIX)) return 'music';
  if (storedCategory === 'general' && storedName.startsWith(HIDDEN_CATEGORY_PREFIX)) return 'hidden';
  if (isSourceCategory(storedCategory)) return storedCategory;
  if (storedCategory === 'general') return 'tv';
  return null;
}

export function toStoredSourcePayload(
  name: string,
  category: SourceCategory,
): { name: string; category: StoredSourceCategory } {
  const sanitizedName = stripCategoryPrefixes(name.trim());

  if (category === 'film') {
    return { name: `${LEGACY_FILM_PREFIX}${sanitizedName}`, category: 'general' };
  }
  if (category === 'music') {
    return { name: `${MUSIC_CATEGORY_PREFIX}${sanitizedName}`, category: 'general' };
  }
  if (category === 'hidden') {
    return { name: `${HIDDEN_CATEGORY_PREFIX}${sanitizedName}`, category: 'general' };
  }

  return { name: sanitizedName, category };
}

export function inferCategoryFromChannel(name: string, groupTitle: string): SourceCategory {
  const normalized = `${name} ${groupTitle}`.toLowerCase();
  if (/(spor|sport|futbol|football|basket|nba|uefa|champions)/.test(normalized)) return 'sports';
  if (/(film|movie|sinema|dizi|series|cinema)/.test(normalized)) return 'film';
  if (/(muzik|music|radio|radyo|fm|hits|pop|rock)/.test(normalized)) return 'music';
  if (/(tv|news|haber|belgesel|show|kanal)/.test(normalized)) return 'tv';
  return 'tv';
}

export function getUrlPathExtension(url: string): string {
  try {
    const parsed = new URL(url);
    const cleanPath = parsed.pathname.toLowerCase();
    const match = cleanPath.match(/\.([a-z0-9]+)$/i);
    return match?.[1] ?? '';
  } catch {
    return '';
  }
}

export function isHlsUrl(url: string): boolean {
  if (getUrlPathExtension(url) === 'm3u8') return true;
  try {
    const parsed = new URL(url);
    return (
      /\.m3u8($|[?&])/i.test(parsed.search) ||
      /(?:^|[?&])(output|type|format)=m3u8(?:&|$)/i.test(parsed.search)
    );
  } catch {
    return false;
  }
}

export function isDirectMediaUrl(url: string): boolean {
  if (isHlsUrl(url)) return true;
  const ext = getUrlPathExtension(url);
  return ['ts', 'mp4', 'webm', 'ogg', 'mp3', 'aac'].includes(ext);
}

export function formatDateTime(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '-';
  return parsed.toLocaleString('tr-TR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatResolution(width: number, height: number): string {
  if (!width || !height) return '-';
  return `${width}x${height}`;
}

export function readDecodedFrameCount(video: HTMLVideoElement): number | null {
  const withPlaybackQuality = video as HTMLVideoElement & {
    getVideoPlaybackQuality?: () => { totalVideoFrames?: number };
    webkitDecodedFrameCount?: number;
  };

  const quality = withPlaybackQuality.getVideoPlaybackQuality?.();
  if (quality && typeof quality.totalVideoFrames === 'number') {
    return quality.totalVideoFrames;
  }

  if (typeof withPlaybackQuality.webkitDecodedFrameCount === 'number') {
    return withPlaybackQuality.webkitDecodedFrameCount;
  }

  return null;
}

export function parseM3uPlaylist(content: string): ParsedM3uChannel[] {
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const channels: ParsedM3uChannel[] = [];
  let pendingName = '';
  let pendingGroup = '';

  for (const line of lines) {
    if (line.startsWith('#EXTINF')) {
      const namePart = line.includes(',') ? line.split(',').at(-1) ?? '' : '';
      const groupMatch = line.match(/group-title="([^"]+)"/i);
      pendingName = namePart.trim();
      pendingGroup = groupMatch?.[1]?.trim() ?? '';
      continue;
    }

    if (line.startsWith('#')) continue;
    if (!isValidUrl(line)) {
      pendingName = '';
      pendingGroup = '';
      continue;
    }

    const name = pendingName || `Kanal ${channels.length + 1}`;
    channels.push({
      name,
      url: normalizeUrl(line),
      category: inferCategoryFromChannel(name, pendingGroup),
    });

    pendingName = '';
    pendingGroup = '';
  }

  const uniqueByUrl = new Map<string, ParsedM3uChannel>();
  for (const channel of channels) {
    const key = channel.url.toLowerCase();
    if (!uniqueByUrl.has(key)) {
      uniqueByUrl.set(key, channel);
    }
  }

  return Array.from(uniqueByUrl.values());
}

export function buildTxtFromChannels(channels: ParsedM3uChannel[]): string {
  return channels.map((channel) => `${channel.name} | ${channel.url}`).join('\n');
}

export function downloadTextFile(content: string, fileName: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(objectUrl);
}

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

export function sanitizeSources(input: unknown): StreamSource[] {
  if (!Array.isArray(input)) return [];

  return input
    .map((item) => {
      if (!item || typeof item !== 'object') return null;

      const source = item as Partial<StreamSource>;
      const normalizedUrl = normalizeUrl(String(source.url ?? ''));
      const rawName = String(source.name ?? '').trim();
      const storedCategory = String(source.category ?? 'tv');
      const displayCategory = getDisplayCategoryFromStored(storedCategory, rawName);

      if (!rawName || !isValidUrl(normalizedUrl) || !displayCategory) {
        return null;
      }

      return {
        id: source.id && source.id.trim() ? source.id : crypto.randomUUID(),
        name: stripCategoryPrefixes(rawName),
        url: normalizedUrl,
        category: displayCategory,
        enabled: source.enabled ?? true,
      } satisfies StreamSource;
    })
    .filter((item): item is StreamSource => Boolean(item));
}

export function getLocalSources(): StreamSource[] {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) return defaultSources;

  try {
    const parsed = sanitizeSources(JSON.parse(saved));
    return parsed.length > 0 ? parsed : defaultSources;
  } catch {
    return defaultSources;
  }
}

export function saveLocalSources(sources: StreamSource[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(sources));
}

export function buildReorderedList<T extends { id: string }>(
  list: T[],
  fromId: string,
  toId: string,
): T[] {
  const fromIndex = list.findIndex((item) => item.id === fromId);
  const toIndex = list.findIndex((item) => item.id === toId);
  if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) {
    return list;
  }

  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}
