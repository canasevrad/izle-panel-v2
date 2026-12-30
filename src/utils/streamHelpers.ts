import { isHuhuPlayUrl, parseHuhuPlayTarget } from './huhuHelpers';
import type {
  CinemaMetadata,
  CinemaSubtitleTrack,
  SourceCategory,
  StoredSourceCategory,
  StreamSource,
} from '../types/stream';

export const STORAGE_KEY = 'stream-hub-sources-v1';
export const PLAYER_MODE_STORAGE_KEY = 'stream-hub-player-mode-v2';
export const STREAM_INFO_OSD_MODE_KEY = 'stream-hub-info-osd-mode-v1';
export const LEGACY_FILM_PREFIX = '[FILM] ';
export const MUSIC_CATEGORY_PREFIX = '[MUZIK] ';
export const HIDDEN_CATEGORY_PREFIX = '[GIZLI] ';
export const CINEMA_VOD_PREFIX = '[SINEMA_VOD] ';
export const IPTV_VAULT_PREFIX = '[IPTV_VAULT] ';
export const IPTV_VAULT_PLACEHOLDER_URL = 'https://iptv-vault.izle.local/v1';
export const IZLE_META_LINE_PREFIX = '#IZLE_META:';
export const IZLE_IPTV_VAULT_LINE_PREFIX = '#IZLE_IPTV_VAULT:';

export const AUTO_SWITCH_MIN_SOURCE_WAIT_MS = 3500;
export const AUTO_HEALTH_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const HEALTH_CHECK_TIMEOUT_MS = 7000;
export const HEALTH_CHECK_SPACING_MS = 450;
export const LEFT_PANEL_OPEN_DELAY_MS = 70;
export const LEFT_PANEL_CLOSE_DELAY_MS = 320;

export type PlayerModeOverride = 'auto' | 'video' | 'iframe';
export type StreamInfoOsdMode = 'startup' | 'always' | 'off';

const KNOWN_EMBED_HOST_PATTERNS = [
  /(^|\.)youtube\.com$/i,
  /(^|\.)youtu\.be$/i,
  /(^|\.)youtube-nocookie\.com$/i,
  /(^|\.)twitch\.tv$/i,
  /(^|\.)dailymotion\.com$/i,
  /(^|\.)vimeo\.com$/i,
  /(^|\.)kick\.com$/i,
  /(^|\.)facebook\.com$/i,
  /(^|\.)instagram\.com$/i,
  /(^|\.)twitter\.com$/i,
  /(^|\.)x\.com$/i,
  /(^|\.)vkvideo\.ru$/i,
  /(^|\.)vk\.com$/i,
  /(^|\.)ok\.ru$/i,
];

const IPTV_STREAM_PORTS = new Set([
  '8080',
  '8000',
  '8880',
  '25461',
  '25462',
  '2095',
  '2086',
  '2082',
  '2052',
]);

const WEB_PAGE_EXTENSIONS = new Set(['html', 'htm', 'asp', 'aspx', 'jsp']);

export const defaultSources: StreamSource[] = [
  {
    id: crypto.randomUUID(),
    name: 'TRT Spor (ornek)',
    url: 'https://www.youtube.com/embed/jfKfPfyJRdk',
    urls: ['https://www.youtube.com/embed/jfKfPfyJRdk'],
    category: 'sports',
    enabled: true,
  },
];

export function splitUrlAndInlinePipeMeta(raw: string): {
  cleanUrl: string;
  pipeMeta: string;
} {
  const trimmed = String(raw || '').trim();
  const pipeIdx = trimmed.indexOf('|');
  if (pipeIdx <= 0) {
    return { cleanUrl: trimmed, pipeMeta: '' };
  }
  return {
    cleanUrl: trimmed.slice(0, pipeIdx).trim(),
    pipeMeta: trimmed.slice(pipeIdx + 1).trim(),
  };
}

export function normalizeSocialVideoWatchToEmbedUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');

    if (
      host === 'vkvideo.ru' ||
      host === 'm.vkvideo.ru' ||
      host === 'vk.com' ||
      host === 'm.vk.com'
    ) {
      if (parsed.pathname === '/video_ext.php') {
        if (!parsed.searchParams.has('hd')) parsed.searchParams.set('hd', '2');
        return `https://vkvideo.ru/video_ext.php?${parsed.searchParams.toString()}`;
      }
      const combined = `${parsed.pathname} ${parsed.searchParams.get('z') || ''}`;
      const vkMatch = combined.match(/(?:video|clip)(-?\d+)_(\d+)/i);
      if (vkMatch) {
        const oid = vkMatch[1];
        const vid = vkMatch[2];
        const hash = parsed.searchParams.get('hash') || parsed.searchParams.get('list') || '';
        const hashParam = /^[a-f0-9]{8,32}$/i.test(hash) ? `&hash=${encodeURIComponent(hash)}` : '';
        return `https://vkvideo.ru/video_ext.php?oid=${oid}&id=${vid}&hd=2${hashParam}`;
      }
    }

    if (host === 'ok.ru' || host === 'm.ok.ru' || host === 'odnoklassniki.ru') {
      const okMatch = parsed.pathname.match(/^\/video\/(\d+)/i);
      if (okMatch?.[1]) {
        return `https://ok.ru/videoembed/${okMatch[1]}`;
      }
    }
  } catch {
    // Keep original
  }
  return rawUrl;
}

export function isValidUrl(url: string): boolean {
  const { cleanUrl } = splitUrlAndInlinePipeMeta(url);
  if (!cleanUrl) return false;
  try {
    const parsed = new URL(cleanUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const { cleanUrl, pipeMeta } = splitUrlAndInlinePipeMeta(trimmed);
  if (!cleanUrl) return '';

  const rebuild = (base: string) => (pipeMeta ? `${base}|${pipeMeta}` : base);

  if (cleanUrl.startsWith('/api/stream?')) {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://localhost';
    return rebuild(`${origin}${cleanUrl}`);
  }
  const directHuhu = parseHuhuPlayTarget(cleanUrl);
  if (directHuhu) return directHuhu.canonicalPlayUrl;
  const withProto = /^https?:\/\//i.test(cleanUrl) ? cleanUrl : `https://${cleanUrl}`;
  return rebuild(normalizeSocialVideoWatchToEmbedUrl(withProto));
}

export function sanitizeCinemaMetadata(input: unknown): CinemaMetadata | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const raw = input as Partial<CinemaMetadata>;
  const cleaned: CinemaMetadata = {};

  if (raw.mediaType === 'movie' || raw.mediaType === 'series') {
    cleaned.mediaType = raw.mediaType;
  }
  const strFields = [
    'imdbId',
    'tmdbId',
    'poster',
    'backdrop',
    'year',
    'rating',
    'runtime',
    'overview',
    'director',
    'cast',
  ] as const;

  for (const key of strFields) {
    const val = raw[key];
    if (typeof val === 'string' && val.trim()) {
      cleaned[key] = val.trim();
    }
  }

  if (Array.isArray(raw.genres)) {
    const genres = raw.genres
      .map((g) => (typeof g === 'string' ? g.trim() : ''))
      .filter(Boolean)
      .slice(0, 8);
    if (genres.length > 0) cleaned.genres = genres;
  }

  if (typeof raw.shared === 'boolean') {
    cleaned.shared = raw.shared;
  }

  if (Array.isArray(raw.variantLabels)) {
    const labels = raw.variantLabels.map((lbl) => (typeof lbl === 'string' ? lbl.trim() : ''));
    if (labels.some(Boolean)) {
      cleaned.variantLabels = labels;
    }
  }

  if (Array.isArray(raw.subtitles)) {
    const subs: CinemaSubtitleTrack[] = [];
    for (const sub of raw.subtitles) {
      if (!sub || typeof sub !== 'object') continue;
      const s = sub as Partial<CinemaSubtitleTrack>;
      const url = typeof s.url === 'string' ? s.url.trim() : '';
      if (!url || !isValidUrl(normalizeUrl(url))) continue;
      subs.push({
        label: typeof s.label === 'string' && s.label.trim() ? s.label.trim() : 'Altyazi',
        lang: typeof s.lang === 'string' && s.lang.trim() ? s.lang.trim() : 'tr',
        url: normalizeUrl(url),
      });
    }
    if (subs.length > 0) cleaned.subtitles = subs;
  }

  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export function extractCinemaMetaFromRawUrl(rawUrl: unknown): CinemaMetadata | undefined {
  if (typeof rawUrl !== 'string' || !rawUrl.includes(IZLE_META_LINE_PREFIX)) {
    return undefined;
  }
  const lines = rawUrl.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith(IZLE_META_LINE_PREFIX)) {
      const jsonStr = trimmed.slice(IZLE_META_LINE_PREFIX.length).trim();
      if (!jsonStr) continue;
      try {
        return sanitizeCinemaMetadata(JSON.parse(jsonStr));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export function extractIptvVaultFromRawUrl(rawUrl: unknown): string | undefined {
  if (typeof rawUrl !== 'string' || !rawUrl.includes(IZLE_IPTV_VAULT_LINE_PREFIX)) {
    return undefined;
  }
  const lines = rawUrl.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith(IZLE_IPTV_VAULT_LINE_PREFIX)) {
      const jsonStr = trimmed.slice(IZLE_IPTV_VAULT_LINE_PREFIX.length).trim();
      if (jsonStr) return jsonStr;
    }
  }
  return undefined;
}

export function areCinemaMetaListsEqual(a: StreamSource[], b: StreamSource[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const metaA = a[i].cinemaMeta ? JSON.stringify(a[i].cinemaMeta) : '';
    const metaB = b[i].cinemaMeta ? JSON.stringify(b[i].cinemaMeta) : '';
    if (metaA !== metaB) return false;
    if ((a[i].iptvVaultRaw ?? '') !== (b[i].iptvVaultRaw ?? '')) return false;
  }
  return true;
}

export function splitRawUrlCandidates(raw: string): string[] {
  return raw
    .split(/\r?\n|\s*\|\|\s*/)
    .map((part) => part.trim())
    .filter((part) => Boolean(part) && !part.startsWith('#'));
}

export function parseSourceUrlList(rawUrl: unknown, rawUrls?: unknown): string[] {
  const rawParts: string[] = [];

  if (Array.isArray(rawUrls) && rawUrls.length > 0) {
    for (const item of rawUrls) {
      if (typeof item === 'string') {
        rawParts.push(...splitRawUrlCandidates(item));
      }
    }
  } else if (typeof rawUrl === 'string') {
    rawParts.push(...splitRawUrlCandidates(rawUrl));
  }

  const seen = new Set<string>();
  const validUrls: string[] = [];

  for (const candidate of rawParts) {
    if (candidate.startsWith('#')) continue;
    const normalized = normalizeUrl(candidate);
    if (!isValidUrl(normalized)) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    validUrls.push(normalized);
  }

  return validUrls;
}

export function serializeSourceUrls(
  urls: string[],
  cinemaMeta?: CinemaMetadata,
  iptvVaultRaw?: string,
): string {
  const cleanUrls = parseSourceUrlList('', urls);
  if (cleanUrls.length === 0) return '';
  const lines = [cleanUrls.join('\n')];
  const sanitizedMeta = sanitizeCinemaMetadata(cinemaMeta);
  if (sanitizedMeta) {
    lines.push(`${IZLE_META_LINE_PREFIX}${JSON.stringify(sanitizedMeta)}`);
  }
  if (typeof iptvVaultRaw === 'string' && iptvVaultRaw.trim()) {
    lines.push(`${IZLE_IPTV_VAULT_LINE_PREFIX}${iptvVaultRaw.trim()}`);
  }
  return lines.join('\n');
}

export function getSourceVariantLabel(
  index: number,
  customLabels?: ReadonlyArray<string>,
): string {
  const custom = customLabels?.[index]?.trim();
  if (custom) return custom;
  return index === 0 ? 'Ana Yayin' : `Yedek ${index}`;
}

export function getSourceVariantShortLabel(index: number): string {
  return index === 0 ? 'Ana' : `Yedek ${index}`;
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
  if (category === 'cinema_vod') return 'Sinema';
  if (category === 'iptv_vault') return 'IPTV Kasasi';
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
    value === 'hidden' ||
    value === 'cinema_vod' ||
    value === 'iptv_vault'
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

export function stripCinemaVodPrefix(name: string): string {
  return name.startsWith(CINEMA_VOD_PREFIX) ? name.slice(CINEMA_VOD_PREFIX.length) : name;
}

export function stripIptvVaultPrefix(name: string): string {
  return name.startsWith(IPTV_VAULT_PREFIX) ? name.slice(IPTV_VAULT_PREFIX.length) : name;
}

export function stripCategoryPrefixes(name: string): string {
  return stripIptvVaultPrefix(
    stripCinemaVodPrefix(stripHiddenPrefix(stripMusicPrefix(stripLegacyFilmPrefix(name)))),
  );
}

export function getDisplayCategoryFromStored(
  storedCategory: string,
  storedName: string,
): SourceCategory | null {
  if (storedCategory === 'iptv_vault') return 'iptv_vault';
  if (storedCategory === 'general' && storedName.startsWith(IPTV_VAULT_PREFIX)) {
    return 'iptv_vault';
  }
  if (storedCategory === 'cinema_vod') return 'cinema_vod';
  if (storedCategory === 'general' && storedName.startsWith(CINEMA_VOD_PREFIX)) {
    return 'cinema_vod';
  }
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

  if (category === 'iptv_vault') {
    return {
      name: `${IPTV_VAULT_PREFIX}${sanitizedName || 'IPTV Bulut Kasasi'}`,
      category: 'general',
    };
  }
  if (category === 'cinema_vod') {
    return { name: `${CINEMA_VOD_PREFIX}${sanitizedName}`, category: 'general' };
  }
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

export function getUrlPathExtension(url: string): string {
  const { cleanUrl } = splitUrlAndInlinePipeMeta(url);
  try {
    const parsed = new URL(cleanUrl);
    const cleanPath = parsed.pathname.toLowerCase();
    const match = cleanPath.match(/\.([a-z0-9]+)$/i);
    return match?.[1] ?? '';
  } catch {
    return '';
  }
}

export function isKnownEmbedHost(url: string): boolean {
  const { cleanUrl } = splitUrlAndInlinePipeMeta(url);
  try {
    const parsed = new URL(cleanUrl);
    const host = parsed.hostname.toLowerCase();
    if (
      /\.m3u8($|\?)/i.test(parsed.pathname) ||
      /\.(mp4|mkv|webm)($|\?)/i.test(parsed.pathname) ||
      /[?&#]izle_fmt=(m3u8|mp4)\b/i.test(cleanUrl)
    ) {
      return false;
    }
    return KNOWN_EMBED_HOST_PATTERNS.some((pattern) => pattern.test(host));
  } catch {
    return false;
  }
}

export function isStaticDirectMediaUrl(url: string): boolean {
  const { cleanUrl } = splitUrlAndInlinePipeMeta(url);
  if (/[?&#]izle_fmt=mp4\b/i.test(cleanUrl)) return true;
  const ext = getUrlPathExtension(cleanUrl);
  if (
    ['mp4', 'mkv', 'm4v', 'mov', 'webm', 'avi', 'mpg', 'mpeg', 'flv', 'ogg', 'mp3', 'aac'].includes(
      ext,
    )
  ) {
    return true;
  }
  if (/\/direct\.mp4(\?|$)/i.test(cleanUrl)) return true;
  if (
    /\/api\/stream\?[^#]*\bmode=(?:seg|portal)\b/i.test(cleanUrl) &&
    /\bext=(mp4|mkv|m4v|mov|webm|avi)\b/i.test(cleanUrl)
  ) {
    return true;
  }
  try {
    const parsed = new URL(cleanUrl);
    if (/^\/(?:movie|series)\/[^/]+\/[^/]+\/[^/?#]+$/i.test(parsed.pathname)) {
      return true;
    }
    if (
      /(?:mycdn\.me|okcdn\.ru|vkuser\.net|vkuservideo\.net)$/i.test(parsed.hostname) &&
      !parsed.pathname.toLowerCase().includes('.m3u8') &&
      /(?:^|[?&])ct=0(?:&|$)/i.test(parsed.search) &&
      !/(?:^|[?&])bytes=\d+-\d+/i.test(parsed.search)
    ) {
      return true;
    }
  } catch {
    // Ignore invalid URL
  }
  return false;
}

export function isHlsUrl(url: string): boolean {
  const { cleanUrl } = splitUrlAndInlinePipeMeta(url);
  if (/[?&#]izle_fmt=m3u8\b/i.test(cleanUrl)) return true;
  if (getUrlPathExtension(cleanUrl) === 'm3u8') return true;
  if (
    cleanUrl.includes('/proxy.m3u8?') ||
    cleanUrl.includes('/m3u8?u=') ||
    cleanUrl.includes('mode=m3u8') ||
    (cleanUrl.includes('mode=portal') && cleanUrl.includes('type=m3u8'))
  ) {
    return true;
  }
  try {
    const parsed = new URL(cleanUrl);
    return (
      /\.m3u8($|\/|[?&])/i.test(`${parsed.pathname}${parsed.search}`) ||
      /(?:^|[?&])(output|type|format|extension)=(m3u8|hls)(?:&|$)/i.test(parsed.search)
    );
  } catch {
    return false;
  }
}

export function isMpegTsUrl(url: string): boolean {
  if (isKnownEmbedHost(url)) return false;
  if (getUrlPathExtension(url) === 'ts') return true;
  if (
    /\/direct\.ts(\?|$)/i.test(url) ||
    (/\/(?:seg|api\/stream)\?/i.test(url) && /(?:^|[?&])ext=(ts|mpegts)(?:&|$)/i.test(url))
  ) {
    return true;
  }

  const { cleanUrl } = splitUrlAndInlinePipeMeta(url);
  try {
    const parsed = new URL(cleanUrl);
    const path = parsed.pathname;
    const search = parsed.search;

    if (
      /\.ts($|[?&])/i.test(search) ||
      /(?:^|[?&])(output|type|format|extension|ext)=(ts|mpegts)(?:&|$)/i.test(search)
    ) {
      return true;
    }

    if (/^\/live\/[^/]+\/[^/]+\/[^/.]+$/i.test(path)) {
      return true;
    }
    if (/^\/[^/]+\/[^/]+\/\d+$/.test(path)) {
      return true;
    }

    if (/\/live\.php$/i.test(path) && /(?:^|[?&])stream=\d+/i.test(search)) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

export function isExtensionlessIptvUrl(url: string): boolean {
  if (isKnownEmbedHost(url)) return false;
  if (isMpegTsUrl(url)) return true;

  const { cleanUrl } = splitUrlAndInlinePipeMeta(url);
  try {
    const parsed = new URL(cleanUrl);
    const ext = getUrlPathExtension(cleanUrl);
    const path = parsed.pathname.toLowerCase();
    const search = parsed.search;

    // IPTV .php yayin kapilari (live.php, movie.php, play.php, stream.php, load.php) iframe'e DUSMEMELI!
    if (
      ext === 'php' &&
      /\/(?:live|movie|play|stream|clients_live|load)\.php$/i.test(path) &&
      /(?:^|[?&])(?:stream|id|mac|cmd|channel|extension|output)=/i.test(search)
    ) {
      return true;
    }

    if (ext && WEB_PAGE_EXTENSIONS.has(ext)) return false;

    if (
      path.includes('/live2/play/') ||
      path.includes('/play/live') ||
      /^\/(?:live|movie|series)\/[^/]+\/[^/]+\/[^/.]+$/i.test(path) ||
      /^\/(hls|stream|iptv)\/[^/]+$/i.test(path)
    ) {
      return true;
    }

    if (parsed.port && IPTV_STREAM_PORTS.has(parsed.port) && ext !== 'php') {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

function readPlayerModeMap(): Record<string, PlayerModeOverride> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(PLAYER_MODE_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, PlayerModeOverride>;
  } catch {
    return {};
  }
}

export function getPlayerModeOverride(url: string): PlayerModeOverride {
  const key = normalizeUrl(url).toLowerCase();
  if (!key) return 'auto';
  const mode = readPlayerModeMap()[key];
  return mode === 'video' || mode === 'iframe' ? mode : 'auto';
}

export function setPlayerModeOverride(url: string, mode: PlayerModeOverride): void {
  if (typeof window === 'undefined') return;
  const key = normalizeUrl(url).toLowerCase();
  if (!key) return;

  try {
    const current = readPlayerModeMap();
    if (mode === 'auto') {
      delete current[key];
    } else {
      current[key] = mode;
    }
    const entries = Object.entries(current);
    const bounded =
      entries.length > 150
        ? Object.fromEntries(entries.slice(entries.length - 150))
        : current;
    localStorage.setItem(PLAYER_MODE_STORAGE_KEY, JSON.stringify(bounded));
  } catch {
    // Ignore storage quota errors.
  }
}

export function detectAutoPlaybackMode(url: string): 'video' | 'iframe' {
  if (
    url.includes('/api/stream?') ||
    url.includes('/proxy.m3u8?') ||
    url.includes('/m3u8?u=') ||
    url.includes('/seg?u=') ||
    url.includes('/direct.mp4?') ||
    url.includes('/direct.ts?') ||
    url.includes('/direct?') ||
    isHuhuPlayUrl(url) ||
    isHlsUrl(url) ||
    isStaticDirectMediaUrl(url) ||
    isExtensionlessIptvUrl(url)
  ) {
    return 'video';
  }
  return 'iframe';
}

export function isDirectMediaUrl(url: string): boolean {
  const override = getPlayerModeOverride(url);
  if (override === 'video') return true;
  if (override === 'iframe') return false;
  return detectAutoPlaybackMode(url) === 'video';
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

export function getResolutionTierLabel(width: number, height: number): string {
  if (!width || !height) return '';
  const maxDim = Math.max(width, height);
  const minDim = Math.min(width, height);
  if (minDim >= 2160 || maxDim >= 3840) return '4K UHD';
  if (minDim >= 1440 || maxDim >= 2560) return '2K QHD';
  if (minDim >= 1080 || maxDim >= 1920) return '1080p FHD';
  if (minDim >= 720 || maxDim >= 1280) return '720p HD';
  if (minDim >= 540) return '576p SD';
  return 'SD';
}

export function getStreamInfoOsdMode(): StreamInfoOsdMode {
  if (typeof window === 'undefined') return 'startup';
  try {
    const raw = localStorage.getItem(STREAM_INFO_OSD_MODE_KEY);
    if (raw === 'startup' || raw === 'always' || raw === 'off') {
      return raw;
    }
    return 'startup';
  } catch {
    return 'startup';
  }
}

export function setStreamInfoOsdMode(mode: StreamInfoOsdMode): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STREAM_INFO_OSD_MODE_KEY, mode);
  } catch {
    // Ignore storage quota errors.
  }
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
      const parsedUrls = parseSourceUrlList(source.url, source.urls);
      const rawName = String(source.name ?? '').trim();
      const storedCategory = String(source.category ?? 'tv');
      const displayCategory = getDisplayCategoryFromStored(storedCategory, rawName);

      if (!rawName || parsedUrls.length === 0 || !displayCategory) {
        return null;
      }

      const parsedMeta =
        sanitizeCinemaMetadata(source.cinemaMeta) ?? extractCinemaMetaFromRawUrl(source.url);
      const parsedVaultRaw =
        (typeof source.iptvVaultRaw === 'string' && source.iptvVaultRaw.trim()) ||
        extractIptvVaultFromRawUrl(source.url);

      return {
        id: source.id && source.id.trim() ? source.id : crypto.randomUUID(),
        name: stripCategoryPrefixes(rawName),
        url: parsedUrls[0],
        urls: parsedUrls,
        category: displayCategory,
        enabled: source.enabled ?? true,
        ...(parsedMeta ? { cinemaMeta: parsedMeta } : {}),
        ...(parsedVaultRaw ? { iptvVaultRaw: parsedVaultRaw } : {}),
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

const VOD_SEEK_STEP_STORAGE_KEY = 'stream-hub-vod-seek-step-sec-v1';
export const VOD_SEEK_PRESET_SECONDS = [5, 10, 15, 30, 60] as const;

export function sanitizeVodSeekStepSeconds(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(num)) return 10;
  return Math.min(300, Math.max(3, Math.round(num)));
}

export function getVodSeekStepSeconds(): number {
  if (typeof window === 'undefined') return 10;
  try {
    const saved = localStorage.getItem(VOD_SEEK_STEP_STORAGE_KEY);
    if (!saved) return 10;
    return sanitizeVodSeekStepSeconds(saved);
  } catch {
    return 10;
  }
}

export function setVodSeekStepSeconds(seconds: number): number {
  const clean = sanitizeVodSeekStepSeconds(seconds);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(VOD_SEEK_STEP_STORAGE_KEY, String(clean));
    } catch {
      // Ignore storage errors
    }
  }
  return clean;
}
