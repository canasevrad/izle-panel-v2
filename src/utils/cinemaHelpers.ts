import type { CinemaMediaType, CinemaMetadata, CinemaSubtitleTrack } from '../types/stream';
import { isValidUrl, normalizeUrl } from './streamHelpers';

const CINEMA_PROGRESS_PREFIX_V2 = 'stream-hub-cinema-progress-v2:';
const CINEMA_WATCHLIST_PREFIX_V1 = 'stream-hub-cinema-watchlist-v1:';
const CINEMA_ADDONS_STORAGE_KEY = 'stream-hub-stremio-addons-v1';
const CINEMA_AUTO_EMBEDS_ENABLED_KEY = 'stream-hub-cinema-auto-embeds-v1';
const CINEMA_CUSTOM_EMBED_TEMPLATES_KEY = 'stream-hub-cinema-embed-templates-v1';
const TMDB_API_KEY_STORAGE_KEY = 'stream-hub-tmdb-api-key-v1';

export const CINEMA_VIRTUAL_SOURCE_PREFIX = '__cinema_virtual__:';

export function isCinemaVirtualSourceId(sourceId: string): boolean {
  return sourceId.startsWith(CINEMA_VIRTUAL_SOURCE_PREFIX);
}

export type CinemaEpisodeItem = {
  id: string;
  season: number;
  episode: number;
  title: string;
  overview: string;
  thumbnail: string;
  released: string;
};

export type CinemaCatalogSearchItem = {
  id: string;
  tmdbId?: string;
  imdbId: string;
  customSourceId?: string;
  mediaType: CinemaMediaType;
  title: string;
  year: string;
  rating: string;
  runtime: string;
  genres: string[];
  poster: string;
  backdrop: string;
  overview: string;
  cast: string;
  director: string;
  episodes?: CinemaEpisodeItem[];
  source?: string;
};

export type CinemaWatchProgress = {
  itemKey: string;
  imdbId?: string;
  tmdbId?: string;
  customSourceId?: string;
  mediaType: CinemaMediaType;
  title: string;
  poster?: string;
  backdrop?: string;
  year?: string;
  rating?: string;
  season?: number;
  episode?: number;
  episodeTitle?: string;
  positionSec: number;
  durationSec: number;
  variantIndex: number;
  variantLabel?: string;
  updatedAt: number;
};

export type CinemaWatchlistEntry = {
  key: string;
  imdbId: string;
  tmdbId?: string;
  customSourceId?: string;
  mediaType: CinemaMediaType;
  title: string;
  year: string;
  rating: string;
  genres: string[];
  poster: string;
  backdrop: string;
  addedAt: number;
};

export type StremioInstalledAddon = {
  id: string;
  name: string;
  version: string;
  description: string;
  manifestUrl: string;
  baseUrl: string;
  enabled: boolean;
};

export type ResolvedCinemaStreamOption = {
  label: string;
  detail: string;
  url: string;
  kind: 'custom' | 'addon' | 'auto-embed';
  subtitles?: CinemaSubtitleTrack[];
};

export type ParsedVodM3uEntry = {
  name: string;
  url: string;
  poster: string;
  year: string;
  genre: string;
  mediaType: CinemaMediaType;
};

export const CINEMETA_GENRE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'all', label: 'Tum Turler' },
  { value: 'Action', label: 'Aksiyon' },
  { value: 'Adventure', label: 'Macera' },
  { value: 'Sci-Fi', label: 'Bilim Kurgu' },
  { value: 'Thriller', label: 'Gerilim' },
  { value: 'Comedy', label: 'Komedi' },
  { value: 'Drama', label: 'Dram' },
  { value: 'Crime', label: 'Suc' },
  { value: 'Horror', label: 'Korku' },
  { value: 'Fantasy', label: 'Fantastik' },
  { value: 'Animation', label: 'Animasyon' },
  { value: 'Mystery', label: 'Gizem' },
  { value: 'Biography', label: 'Biyografi' },
  { value: 'History', label: 'Tarih' },
  { value: 'Romance', label: 'Romantik' },
  { value: 'Family', label: 'Aile' },
  { value: 'Documentary', label: 'Belgesel' },
  { value: 'War', label: 'Savas' },
  { value: 'Sport', label: 'Spor' },
  { value: 'Western', label: 'Western' },
];

const GENRE_TR_LOOKUP: Record<string, string> = Object.fromEntries(
  CINEMETA_GENRE_OPTIONS.filter((g) => g.value !== 'all').map((g) => [g.value, g.label]),
);

function translateGenreName(raw: string): string {
  const clean = raw.trim();
  return GENRE_TR_LOOKUP[clean] || clean;
}

export function getCinemaItemKey(item: {
  imdbId?: string;
  customSourceId?: string;
  id?: string;
}): string {
  if (item.imdbId && /^tt\d+$/i.test(item.imdbId.trim())) {
    return `imdb:${item.imdbId.trim().toLowerCase()}`;
  }
  if (item.customSourceId) {
    return `custom:${item.customSourceId}`;
  }
  return `item:${item.id || 'unknown'}`;
}

export function getSavedTmdbApiKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    const envKey = String(
      (import.meta as unknown as { env?: Record<string, unknown> })?.env?.VITE_TMDB_API_KEY ?? '',
    ).trim();
    return localStorage.getItem(TMDB_API_KEY_STORAGE_KEY)?.trim() || envKey;
  } catch {
    return '';
  }
}

export function saveTmdbApiKey(rawKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = rawKey.trim();
    if (trimmed) {
      localStorage.setItem(TMDB_API_KEY_STORAGE_KEY, trimmed);
    } else {
      localStorage.removeItem(TMDB_API_KEY_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getAutoEmbedServersEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = localStorage.getItem(CINEMA_AUTO_EMBEDS_ENABLED_KEY);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function setAutoEmbedServersEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CINEMA_AUTO_EMBEDS_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

export function loadCinemaWatchlist(scope: string): CinemaWatchlistEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${CINEMA_WATCHLIST_PREFIX_V1}${scope || 'local'}`);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CinemaWatchlistEntry =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as CinemaWatchlistEntry).key === 'string',
        ),
    );
  } catch {
    return [];
  }
}

export function toggleCinemaWatchlistEntry(
  scope: string,
  item: CinemaCatalogSearchItem,
): CinemaWatchlistEntry[] {
  const current = loadCinemaWatchlist(scope);
  const key = getCinemaItemKey(item);
  const exists = current.some((entry) => entry.key === key);
  const next = exists
    ? current.filter((entry) => entry.key !== key)
    : [
        {
          key,
          imdbId: item.imdbId || '',
          tmdbId: item.tmdbId,
          customSourceId: item.customSourceId,
          mediaType: item.mediaType,
          title: item.title,
          year: item.year || '',
          rating: item.rating || '',
          genres: item.genres || [],
          poster: item.poster || '',
          backdrop: item.backdrop || '',
          addedAt: Date.now(),
        },
        ...current,
      ];

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(
        `${CINEMA_WATCHLIST_PREFIX_V1}${scope || 'local'}`,
        JSON.stringify(next),
      );
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export function loadCinemaProgressMap(scope: string): Record<string, CinemaWatchProgress> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(`${CINEMA_PROGRESS_PREFIX_V2}${scope || 'local'}`);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, CinemaWatchProgress>;
  } catch {
    return {};
  }
}

function writeCinemaProgressMap(
  scope: string,
  map: Record<string, CinemaWatchProgress>,
): Record<string, CinemaWatchProgress> {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(`${CINEMA_PROGRESS_PREFIX_V2}${scope || 'local'}`, JSON.stringify(map));
    } catch {
      // Ignore storage errors
    }
  }
  return map;
}

export function recordCinemaLaunchHistory(
  scope: string,
  entry: Omit<CinemaWatchProgress, 'positionSec' | 'durationSec' | 'updatedAt'> & {
    positionSec?: number;
    durationSec?: number;
  },
): Record<string, CinemaWatchProgress> {
  const current = loadCinemaProgressMap(scope);
  const prev = current[entry.itemKey];
  const sameEpisode =
    prev &&
    (prev.season ?? 0) === (entry.season ?? 0) &&
    (prev.episode ?? 0) === (entry.episode ?? 0);

  const next: Record<string, CinemaWatchProgress> = {
    ...current,
    [entry.itemKey]: {
      ...entry,
      positionSec:
        typeof entry.positionSec === 'number' && entry.positionSec > 0
          ? Math.floor(entry.positionSec)
          : sameEpisode
          ? prev.positionSec
          : 0,
      durationSec:
        typeof entry.durationSec === 'number' && entry.durationSec > 0
          ? Math.floor(entry.durationSec)
          : sameEpisode
          ? prev.durationSec
          : 0,
      updatedAt: Date.now(),
    },
  };
  return writeCinemaProgressMap(scope, next);
}

export function updateCinemaPlaybackSeconds(
  scope: string,
  itemKey: string,
  positionSec: number,
  durationSec: number,
  variantIndex: number,
): Record<string, CinemaWatchProgress> {
  const current = loadCinemaProgressMap(scope);
  const existing = current[itemKey];
  if (!existing) return current;
  if (!Number.isFinite(positionSec) || !Number.isFinite(durationSec) || durationSec < 45) {
    return current;
  }

  const ratio = positionSec / durationSec;
  const next = { ...current };

  if (ratio >= 0.95 && existing.mediaType === 'movie') {
    delete next[itemKey];
  } else if (positionSec >= 8) {
    next[itemKey] = {
      ...existing,
      positionSec: Math.floor(positionSec),
      durationSec: Math.floor(durationSec),
      variantIndex,
      updatedAt: Date.now(),
    };
  }

  return writeCinemaProgressMap(scope, next);
}

export function removeCinemaProgressEntry(
  scope: string,
  itemKey: string,
): Record<string, CinemaWatchProgress> {
  const current = loadCinemaProgressMap(scope);
  if (!(itemKey in current)) return current;
  const next = { ...current };
  delete next[itemKey];
  return writeCinemaProgressMap(scope, next);
}

export function normalizeStremioManifestUrl(rawInput: string): string {
  let trimmed = rawInput.trim();
  if (!trimmed) return '';
  if (/^stremio:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed.slice('stremio://'.length)}`;
  } else if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (!parsed.pathname.toLowerCase().endsWith('/manifest.json')) {
      parsed.pathname = `${parsed.pathname.replace(/\/+$/, '')}/manifest.json`;
    }
    return parsed.href;
  } catch {
    return '';
  }
}

export function loadStremioAddons(): StremioInstalledAddon[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CINEMA_ADDONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StremioInstalledAddon =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as StremioInstalledAddon).manifestUrl === 'string' &&
            typeof (item as StremioInstalledAddon).baseUrl === 'string',
        ),
    );
  } catch {
    return [];
  }
}

export function saveStremioAddons(addons: StremioInstalledAddon[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CINEMA_ADDONS_STORAGE_KEY, JSON.stringify(addons));
  } catch {
    // Ignore storage errors
  }
}

export async function installStremioAddonFromUrl(rawUrl: string): Promise<{
  ok: boolean;
  addons: StremioInstalledAddon[];
  message: string;
}> {
  const manifestUrl = normalizeStremioManifestUrl(rawUrl);
  if (!manifestUrl) {
    return {
      ok: false,
      addons: loadStremioAddons(),
      message: 'Gecerli bir Stremio manifest.json adresi girin (https://... veya stremio://...).',
    };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch(manifestUrl, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        addons: loadStremioAddons(),
        message: `Eklenti manifesti okunamadi (HTTP ${res.status}).`,
      };
    }

    const data = (await res.json()) as {
      id?: string;
      name?: string;
      version?: string;
      description?: string;
    };

    const name = typeof data?.name === 'string' && data.name.trim() ? data.name.trim() : '';
    if (!name) {
      return {
        ok: false,
        addons: loadStremioAddons(),
        message: 'Gecerli bir Stremio eklenti manifest.json yaniti bulunamadi.',
      };
    }

    const baseUrl = manifestUrl.replace(/\/manifest\.json(\?.*)?$/i, '');
    const id =
      (typeof data.id === 'string' && data.id.trim()) ||
      `addon-${Math.random().toString(36).slice(2, 9)}`;

    const current = loadStremioAddons();
    const filtered = current.filter(
      (a) => a.manifestUrl.toLowerCase() !== manifestUrl.toLowerCase(),
    );
    const next: StremioInstalledAddon[] = [
      ...filtered,
      {
        id,
        name,
        version: typeof data.version === 'string' ? data.version : '1.0.0',
        description: typeof data.description === 'string' ? data.description.trim() : '',
        manifestUrl,
        baseUrl,
        enabled: true,
      },
    ];

    saveStremioAddons(next);
    return {
      ok: true,
      addons: next,
      message: `✓ "${name}" Stremio eklentisi basariyla eklendi.`,
    };
  } catch (err) {
    return {
      ok: false,
      addons: loadStremioAddons(),
      message:
        err instanceof Error
          ? `Eklentiye ulasilamadi: ${err.message}`
          : 'Eklenti baglanti hatasi.',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function queryInstalledStremioAddonStreams(params: {
  mediaType: CinemaMediaType;
  imdbId: string;
  season?: number;
  episode?: number;
}): Promise<{
  streams: ResolvedCinemaStreamOption[];
  p2pSkippedCount: number;
}> {
  const cleanImdb = params.imdbId.trim().toLowerCase();
  if (!/^tt\d+$/i.test(cleanImdb)) {
    return { streams: [], p2pSkippedCount: 0 };
  }

  const activeAddons = loadStremioAddons().filter((a) => a.enabled);
  if (activeAddons.length === 0) {
    return { streams: [], p2pSkippedCount: 0 };
  }

  const stremioStreamId =
    params.mediaType === 'series' &&
    typeof params.season === 'number' &&
    typeof params.episode === 'number'
      ? `${cleanImdb}:${params.season}:${params.episode}`
      : cleanImdb;

  let p2pSkippedCount = 0;
  const collected: ResolvedCinemaStreamOption[] = [];
  const seenUrls = new Set<string>();

  await Promise.allSettled(
    activeAddons.map(async (addon) => {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 6500);
      try {
        const endpoint = `${addon.baseUrl}/stream/${params.mediaType}/${encodeURIComponent(
          stremioStreamId,
        )}.json`;
        const res = await fetch(endpoint, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!res.ok) return;
        const payload = (await res.json()) as {
          streams?: Array<{
            name?: string;
            title?: string;
            description?: string;
            url?: string;
            externalUrl?: string;
            infoHash?: string;
            subtitles?: Array<{ id?: string; url?: string; lang?: string }>;
          }>;
        };

        for (const s of payload?.streams ?? []) {
          const candidateUrl = String(s?.url || s?.externalUrl || '').trim();
          if (/^https?:\/\//i.test(candidateUrl)) {
            const key = candidateUrl.toLowerCase();
            if (seenUrls.has(key)) continue;
            seenUrls.add(key);

            const firstLineName = String(s.name || addon.name)
              .replace(/\r?\n/g, ' ')
              .trim();
            const descLine = String(s.title || s.description || '')
              .replace(/\r?\n/g, ' • ')
              .trim();

            const subs: CinemaSubtitleTrack[] = [];
            if (Array.isArray(s.subtitles)) {
              for (const sub of s.subtitles) {
                if (sub?.url && /^https?:\/\//i.test(sub.url)) {
                  subs.push({
                    label: sub.lang ? sub.lang.toUpperCase() : 'Altyazi',
                    lang: sub.lang || 'tr',
                    url: sub.url,
                  });
                }
              }
            }

            collected.push({
              label: `🧩 ${firstLineName}`,
              detail: descLine || addon.name,
              url: candidateUrl,
              kind: 'addon',
              ...(subs.length > 0 ? { subtitles: subs } : {}),
            });
          } else if (s?.infoHash) {
            p2pSkippedCount += 1;
          }
        }
      } catch {
        // Ignore single addon timeout/CORS failure
      } finally {
        window.clearTimeout(timer);
      }
    }),
  );

  return { streams: collected, p2pSkippedCount };
}

export type CustomEmbedServerTemplate = {
  id: string;
  name: string;
  movieUrlTemplate: string;
  seriesUrlTemplate: string;
  enabled: boolean;
};

export function loadCustomEmbedTemplates(): CustomEmbedServerTemplate[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CINEMA_CUSTOM_EMBED_TEMPLATES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CustomEmbedServerTemplate =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as CustomEmbedServerTemplate).name === 'string' &&
            typeof (item as CustomEmbedServerTemplate).movieUrlTemplate === 'string',
        ),
    );
  } catch {
    return [];
  }
}

export function saveCustomEmbedTemplates(templates: CustomEmbedServerTemplate[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CINEMA_CUSTOM_EMBED_TEMPLATES_KEY, JSON.stringify(templates));
  } catch {
    // Ignore storage errors
  }
}

const tmdbIdMemoryCache = new Map<string, string>();

export function rememberImdbToTmdbMapping(imdbId?: string, tmdbId?: string): void {
  const cleanImdb = String(imdbId || '').trim().toLowerCase();
  const cleanTmdb = String(tmdbId || '').trim();
  if (/^tt\d+$/i.test(cleanImdb) && /^\d+$/.test(cleanTmdb)) {
    tmdbIdMemoryCache.set(cleanImdb, cleanTmdb);
  }
}

export function getCachedTmdbIdForImdb(imdbId?: string): string {
  const cleanImdb = String(imdbId || '').trim().toLowerCase();
  if (!cleanImdb) return '';
  return tmdbIdMemoryCache.get(cleanImdb) || '';
}

export async function resolveNumericTmdbIdForImdb(
  imdbId: string,
  mediaType: CinemaMediaType,
): Promise<string> {
  const cleanImdb = imdbId.trim().toLowerCase();
  if (!/^tt\d+$/i.test(cleanImdb)) return '';
  const cached = tmdbIdMemoryCache.get(cleanImdb);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 3600);
  try {
    const res = await fetch(
      `https://v3-cinemeta.strem.io/meta/${mediaType}/${cleanImdb}.json`,
      { method: 'GET', signal: controller.signal },
    );
    if (res.ok) {
      const data = (await res.json()) as {
        meta?: { moviedb_id?: number | string; tmdb_id?: number | string };
      };
      const raw = data?.meta?.moviedb_id ?? data?.meta?.tmdb_id ?? '';
      const str = String(raw).trim();
      if (/^\d+$/.test(str)) {
        tmdbIdMemoryCache.set(cleanImdb, str);
        return str;
      }
    }
  } catch {
    // Ignore timeout or network errors
  } finally {
    window.clearTimeout(timer);
  }
  return '';
}

function fillEmbedTemplate(
  template: string,
  vars: { imdbId: string; tmdbId: string; s: number; e: number },
): string {
  if (!template.trim()) return '';
  if (template.includes('{tmdbId}') && !vars.tmdbId) return '';
  return template
    .replace(/\{tmdbId\}/g, vars.tmdbId)
    .replace(/\{imdbId\}/g, vars.imdbId)
    .replace(/\{s\}/g, String(vars.s))
    .replace(/\{e\}/g, String(vars.e));
}

export function buildAutoEmbedServersForImdb(params: {
  imdbId: string;
  tmdbId?: string;
  mediaType: CinemaMediaType;
  season?: number;
  episode?: number;
}): ResolvedCinemaStreamOption[] {
  const cleanImdb = params.imdbId.trim().toLowerCase();
  const cleanTmdb =
    params.tmdbId && /^\d+$/.test(params.tmdbId.trim())
      ? params.tmdbId.trim()
      : getCachedTmdbIdForImdb(cleanImdb);

  if (!/^tt\d+$/i.test(cleanImdb) && !cleanTmdb) return [];

  const s = typeof params.season === 'number' && params.season > 0 ? params.season : 1;
  const e = typeof params.episode === 'number' && params.episode > 0 ? params.episode : 1;
  const epCode = `S${String(s).padStart(2, '0')}E${String(e).padStart(2, '0')}`;
  const preferredId = cleanTmdb || cleanImdb;

  const out: ResolvedCinemaStreamOption[] = [];

  // 0. Kullanicinin ekledigi ozel oto-sunucu sablonlari (varsa en ustte)
  const customTemplates = loadCustomEmbedTemplates().filter((t) => t.enabled);
  for (const tpl of customTemplates) {
    const targetTpl =
      params.mediaType === 'series' ? tpl.seriesUrlTemplate : tpl.movieUrlTemplate;
    const builtUrl = fillEmbedTemplate(targetTpl, {
      imdbId: cleanImdb,
      tmdbId: cleanTmdb,
      s,
      e,
    });
    if (builtUrl && /^https?:\/\//i.test(builtUrl)) {
      out.push({
        label: `🌐 ${tpl.name}`,
        detail:
          params.mediaType === 'series'
            ? `${epCode} • Ozel Sunucu Sablonu`
            : 'Ozel Sunucu Sablonu',
        url: builtUrl,
        kind: 'auto-embed',
      });
    }
  }

  if (params.mediaType === 'series') {
    // 1. VidLink Pro — Sadece sayisal TMDB ID ile calisir (tt... verildiginde sonsuz doner!)
    if (cleanTmdb) {
      out.push({
        label: '🌐 Sunucu 1 (VidLink Pro)',
        detail: `${epCode} • TMDB #${cleanTmdb} • Hizli HLS & Altyazi`,
        url: `https://vidlink.pro/tv/${cleanTmdb}/${s}/${e}?autoplay=true`,
        kind: 'auto-embed',
      });
    }

    out.push(
      {
        label: cleanTmdb ? '🌐 Sunucu 2 (VidSrc ICU)' : '🌐 Sunucu 1 (VidSrc ICU)',
        detail: `${epCode} • Coklu Yedek CDN`,
        url: `https://vidsrc.icu/embed/tv/${preferredId}/${s}/${e}`,
        kind: 'auto-embed',
      },
      {
        label: cleanTmdb ? '🌐 Sunucu 3 (Embed.su)' : '🌐 Sunucu 2 (Embed.su)',
        detail: `${epCode} • 1080p Adaptif HLS`,
        url: `https://embed.su/embed/tv/${preferredId}/${s}/${e}`,
        kind: 'auto-embed',
      },
      {
        label: cleanTmdb ? '🌐 Sunucu 4 (VidSrc CC)' : '🌐 Sunucu 3 (VidSrc CC)',
        detail: `${epCode} • Coklu Altyazi & Kalite`,
        url: `https://vidsrc.cc/v2/embed/tv/${preferredId}/${s}/${e}`,
        kind: 'auto-embed',
      },
    );

    if (cleanImdb) {
      out.push(
        {
          label: `🌐 Sunucu ${out.length + 1} (VidSrc PM)`,
          detail: `${epCode} • Alternatif Ayna (Mirror 1)`,
          url: `https://vidsrc.pm/embed/tv?imdb=${cleanImdb}&season=${s}&episode=${e}`,
          kind: 'auto-embed',
        },
        {
          label: `🌐 Sunucu ${out.length + 2} (VidSrc IN)`,
          detail: `${epCode} • Alternatif Ayna (Mirror 2)`,
          url: `https://vidsrc.in/embed/tv?imdb=${cleanImdb}&season=${s}&episode=${e}`,
          kind: 'auto-embed',
        },
      );
    }

    if (cleanTmdb) {
      out.push({
        label: `🌐 Sunucu ${out.length + 1} (MoviesAPI)`,
        detail: `${epCode} • Yedek Global Oynatici`,
        url: `https://moviesapi.club/tv/${cleanTmdb}-${s}-${e}`,
        kind: 'auto-embed',
      });
    }

    return out;
  }

  // FILM SUNUCULARI:
  if (cleanTmdb) {
    out.push({
      label: '🌐 Sunucu 1 (VidLink Pro)',
      detail: `TMDB #${cleanTmdb} • Hizli 1080p HLS & Altyazi`,
      url: `https://vidlink.pro/movie/${cleanTmdb}?autoplay=true`,
      kind: 'auto-embed',
    });
  }

  out.push(
    {
      label: cleanTmdb ? '🌐 Sunucu 2 (VidSrc ICU)' : '🌐 Sunucu 1 (VidSrc ICU)',
      detail: 'Otomatik Akis • Coklu Yedek CDN',
      url: `https://vidsrc.icu/embed/movie/${preferredId}`,
      kind: 'auto-embed',
    },
    {
      label: cleanTmdb ? '🌐 Sunucu 3 (Embed.su)' : '🌐 Sunucu 2 (Embed.su)',
      detail: 'Otomatik Akis • 1080p Adaptif HLS',
      url: `https://embed.su/embed/movie/${preferredId}`,
      kind: 'auto-embed',
    },
    {
      label: cleanTmdb ? '🌐 Sunucu 4 (VidSrc CC)' : '🌐 Sunucu 3 (VidSrc CC)',
      detail: 'Otomatik Akis • Coklu Altyazi & 1080p',
      url: `https://vidsrc.cc/v2/embed/movie/${preferredId}`,
      kind: 'auto-embed',
    },
  );

  if (cleanImdb) {
    out.push(
      {
        label: `🌐 Sunucu ${out.length + 1} (VidSrc PM)`,
        detail: 'Alternatif Ayna Sunucu (Mirror 1)',
        url: `https://vidsrc.pm/embed/movie?imdb=${cleanImdb}`,
        kind: 'auto-embed',
      },
      {
        label: `🌐 Sunucu ${out.length + 2} (VidSrc IN)`,
        detail: 'Alternatif Ayna Sunucu (Mirror 2)',
        url: `https://vidsrc.in/embed/movie?imdb=${cleanImdb}`,
        kind: 'auto-embed',
      },
    );
  }

  if (cleanTmdb) {
    out.push({
      label: `🌐 Sunucu ${out.length + 1} (MoviesAPI)`,
      detail: 'Yedek Global Film Sunucusu',
      url: `https://moviesapi.club/movie/${cleanTmdb}`,
      kind: 'auto-embed',
    });
  }

  return out;
}

export async function fetchLiveImdbCatalog(params: {
  mediaType: CinemaMediaType;
  catalogId: 'top' | 'imdbRating';
  genre?: string;
  skip?: number;
}): Promise<{ items: CinemaCatalogSearchItem[]; hasMore: boolean }> {
  const safeGenre = params.genre && params.genre !== 'all' ? params.genre : '';
  const safeSkip = params.skip && params.skip > 0 ? Math.floor(params.skip) : 0;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7500);

  try {
    const qs = new URLSearchParams({
      action: 'catalog',
      type: params.mediaType,
      catalog: params.catalogId,
      skip: String(safeSkip),
    });
    if (safeGenre) qs.set('genre', safeGenre);

    const res = await fetch(`/api/cinema?${qs.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    const cType = res.headers.get('content-type') || '';
    if (res.ok && cType.includes('application/json')) {
      const data = (await res.json()) as {
        ok?: boolean;
        items?: CinemaCatalogSearchItem[];
        hasMore?: boolean;
      };
      if (data?.ok && Array.isArray(data.items) && data.items.length > 0) {
        for (const it of data.items) {
          rememberImdbToTmdbMapping(it.imdbId, it.tmdbId);
        }
        return {
          items: data.items,
          hasMore: Boolean(data.hasMore),
        };
      }
    }
  } catch {
    // Fallback below
  } finally {
    window.clearTimeout(timer);
  }

  try {
    const extraParts: string[] = [];
    if (safeGenre) extraParts.push(`genre=${encodeURIComponent(safeGenre)}`);
    if (safeSkip > 0) extraParts.push(`skip=${safeSkip}`);
    const cmEndpoint =
      extraParts.length > 0
        ? `https://v3-cinemeta.strem.io/catalog/${params.mediaType}/${params.catalogId}/${extraParts.join('&')}.json`
        : `https://v3-cinemeta.strem.io/catalog/${params.mediaType}/${params.catalogId}.json`;

    const cmRes = await fetch(cmEndpoint);
    if (!cmRes.ok) return { items: [], hasMore: false };
    const cmJson = (await cmRes.json()) as {
      metas?: Array<{
        id?: string;
        imdb_id?: string;
        moviedb_id?: number | string;
        tmdb_id?: number | string;
        name?: string;
        releaseInfo?: string;
        year?: string;
        imdbRating?: string;
        runtime?: string;
        genres?: string[];
        poster?: string;
        background?: string;
        description?: string;
        cast?: string[];
        director?: string[];
      }>;
    };

    const rawMetas = Array.isArray(cmJson.metas) ? cmJson.metas : [];
    const items: CinemaCatalogSearchItem[] = [];
    const seen = new Set<string>();

    for (const m of rawMetas) {
      const imdbId = String(m.imdb_id || m.id || '').trim().toLowerCase();
      const title = String(m.name || '').trim();
      if (!title || !/^tt\d+$/i.test(imdbId) || seen.has(imdbId)) continue;
      seen.add(imdbId);
      const year = String(m.releaseInfo || m.year || '').match(/\d{4}/)?.[0] ?? '';
      const rawTmdb = String(m.moviedb_id ?? m.tmdb_id ?? '').trim();
      const validTmdb = /^\d+$/.test(rawTmdb) ? rawTmdb : undefined;
      rememberImdbToTmdbMapping(imdbId, validTmdb);
      items.push({
        id: imdbId,
        tmdbId: validTmdb,
        imdbId,
        mediaType: params.mediaType,
        title,
        year,
        rating: m.imdbRating ? String(m.imdbRating) : '',
        runtime: String(m.runtime || ''),
        genres: Array.isArray(m.genres) ? m.genres.map(translateGenreName) : [],
        poster: m.poster || `https://images.metahub.space/poster/medium/${imdbId}/img`,
        backdrop: m.background || `https://images.metahub.space/background/medium/${imdbId}/img`,
        overview: String(m.description || ''),
        cast: Array.isArray(m.cast) ? m.cast.slice(0, 4).join(', ') : '',
        director: Array.isArray(m.director) ? m.director.slice(0, 2).join(', ') : '',
      });
    }

    return {
      items,
      hasMore: rawMetas.length >= 20,
    };
  } catch {
    return { items: [], hasMore: false };
  }
}

export async function searchCinemaCatalog(
  query: string,
  typeFilter: 'all' | CinemaMediaType = 'all',
  customTmdbKey = '',
): Promise<CinemaCatalogSearchItem[]> {
  const clean = query.trim();
  if (!clean) return [];

  const tmdbKey = customTmdbKey.trim() || getSavedTmdbApiKey();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7500);

  try {
    const endpoint = `/api/cinema?action=search&q=${encodeURIComponent(
      clean,
    )}&type=${encodeURIComponent(typeFilter)}${
      tmdbKey ? `&tmdbKey=${encodeURIComponent(tmdbKey)}` : ''
    }`;
    const res = await fetch(endpoint, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const data = (await res.json()) as { ok?: boolean; results?: CinemaCatalogSearchItem[] };
      if (data?.ok && Array.isArray(data.results)) {
        for (const it of data.results) {
          rememberImdbToTmdbMapping(it.imdbId, it.tmdbId);
        }
        return data.results;
      }
    }
  } catch {
    // Fallback below
  } finally {
    window.clearTimeout(timer);
  }

  const types: CinemaMediaType[] =
    typeFilter === 'movie' ? ['movie'] : typeFilter === 'series' ? ['series'] : ['movie', 'series'];
  const fallbackOut: CinemaCatalogSearchItem[] = [];

  for (const t of types) {
    try {
      const cmRes = await fetch(
        `https://v3-cinemeta.strem.io/catalog/${t}/top/search=${encodeURIComponent(clean)}.json`,
      );
      if (!cmRes.ok) continue;
      const cmJson = (await cmRes.json()) as {
        metas?: Array<{
          id?: string;
          imdb_id?: string;
          moviedb_id?: number | string;
          tmdb_id?: number | string;
          name?: string;
          releaseInfo?: string;
          year?: string;
          imdbRating?: string;
          runtime?: string;
          genres?: string[];
          poster?: string;
          background?: string;
          description?: string;
          cast?: string[];
          director?: string[];
        }>;
      };
      for (const m of (cmJson.metas ?? []).slice(0, 12)) {
        const imdbId = String(m.imdb_id || m.id || '').trim().toLowerCase();
        const title = String(m.name || '').trim();
        if (!title) continue;
        const year = String(m.releaseInfo || m.year || '').match(/\d{4}/)?.[0] ?? '';
        const rawTmdb = String(m.moviedb_id ?? m.tmdb_id ?? '').trim();
        const validTmdb = /^\d+$/.test(rawTmdb) ? rawTmdb : undefined;
        rememberImdbToTmdbMapping(imdbId, validTmdb);
        fallbackOut.push({
          id: imdbId || `${t}:${title}`,
          tmdbId: validTmdb,
          imdbId: /^tt\d+$/i.test(imdbId) ? imdbId : '',
          mediaType: t,
          title,
          year,
          rating: m.imdbRating ? String(m.imdbRating) : '',
          runtime: String(m.runtime || ''),
          genres: Array.isArray(m.genres) ? m.genres.map(translateGenreName) : [],
          poster:
            m.poster ||
            (/^tt\d+$/i.test(imdbId)
              ? `https://images.metahub.space/poster/medium/${imdbId}/img`
              : ''),
          backdrop:
            m.background ||
            (/^tt\d+$/i.test(imdbId)
              ? `https://images.metahub.space/background/medium/${imdbId}/img`
              : ''),
          overview: String(m.description || ''),
          cast: Array.isArray(m.cast) ? m.cast.slice(0, 4).join(', ') : '',
          director: Array.isArray(m.director) ? m.director.slice(0, 2).join(', ') : '',
        });
      }
    } catch {
      // Ignore fallback error
    }
  }

  return fallbackOut;
}

export async function fetchCinemaMetadataDetails(
  item: CinemaCatalogSearchItem,
  customTmdbKey = '',
): Promise<CinemaCatalogSearchItem> {
  const tmdbKey = customTmdbKey.trim() || getSavedTmdbApiKey();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7500);

  try {
    const params = new URLSearchParams({
      action: 'meta',
      type: item.mediaType,
      title: item.title,
      year: item.year || '',
      imdbId: item.imdbId || '',
      tmdbId: item.tmdbId || '',
    });
    if (tmdbKey) {
      params.set('tmdbKey', tmdbKey);
    }
    const res = await fetch(`/api/cinema?${params.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const data = (await res.json()) as {
        ok?: boolean;
        meta?: Partial<CinemaCatalogSearchItem>;
      };
      if (data?.ok && data.meta) {
        const mergedTmdb = data.meta.tmdbId || item.tmdbId;
        rememberImdbToTmdbMapping(data.meta.imdbId || item.imdbId, mergedTmdb);
        return {
          ...item,
          tmdbId: mergedTmdb,
          imdbId: data.meta.imdbId || item.imdbId,
          title: data.meta.title || item.title,
          year: data.meta.year || item.year,
          rating: data.meta.rating || item.rating,
          runtime: data.meta.runtime || item.runtime,
          genres:
            Array.isArray(data.meta.genres) && data.meta.genres.length > 0
              ? data.meta.genres
              : item.genres,
          poster: data.meta.poster || item.poster,
          backdrop: data.meta.backdrop || item.backdrop,
          overview: data.meta.overview || item.overview,
          director: data.meta.director || item.director,
          cast: data.meta.cast || item.cast,
          episodes: Array.isArray(data.meta.episodes) ? data.meta.episodes : item.episodes,
        };
      }
    }
  } catch {
    // Fallback below
  } finally {
    window.clearTimeout(timer);
  }

  if (item.imdbId && /^tt\d+$/i.test(item.imdbId)) {
    try {
      const cleanImdb = item.imdbId.toLowerCase();
      const cmRes = await fetch(
        `https://v3-cinemeta.strem.io/meta/${item.mediaType}/${cleanImdb}.json`,
      );
      if (cmRes.ok) {
        const cmData = (await cmRes.json()) as {
          meta?: {
            moviedb_id?: number | string;
            tmdb_id?: number | string;
            name?: string;
            releaseInfo?: string;
            year?: string;
            imdbRating?: string;
            runtime?: string;
            genres?: string[];
            poster?: string;
            background?: string;
            description?: string;
            cast?: string[];
            director?: string[];
            videos?: Array<{
              id?: string;
              season?: number;
              episode?: number;
              number?: number;
              name?: string;
              title?: string;
              overview?: string;
              description?: string;
              thumbnail?: string;
              released?: string;
            }>;
          };
        };
        const meta = cmData.meta;
        if (meta) {
          const episodes: CinemaEpisodeItem[] = [];
          if (item.mediaType === 'series' && Array.isArray(meta.videos)) {
            for (const v of meta.videos) {
              const season = Number(v.season);
              const episode = Number(v.episode ?? v.number);
              if (
                !Number.isFinite(season) ||
                !Number.isFinite(episode) ||
                episode <= 0 ||
                season < 0
              ) {
                continue;
              }
              episodes.push({
                id: String(v.id || `${cleanImdb}:${season}:${episode}`),
                season,
                episode,
                title: String(v.name || v.title || `${episode}. Bolum`).trim(),
                overview: String(v.overview || v.description || '').trim(),
                thumbnail: String(v.thumbnail || '').trim(),
                released: v.released ? String(v.released).slice(0, 10) : '',
              });
            }
            episodes.sort((a, b) => {
              if (a.season === 0 && b.season !== 0) return 1;
              if (b.season === 0 && a.season !== 0) return -1;
              if (a.season !== b.season) return a.season - b.season;
              return a.episode - b.episode;
            });
          }

          const cmTmdbRaw = String(meta.moviedb_id ?? meta.tmdb_id ?? '').trim();
          const cmTmdb = /^\d+$/.test(cmTmdbRaw) ? cmTmdbRaw : item.tmdbId;
          rememberImdbToTmdbMapping(cleanImdb, cmTmdb);

          return {
            ...item,
            tmdbId: cmTmdb,
            title: meta.name || item.title,
            year:
              String(meta.releaseInfo || meta.year || item.year || '').match(/\d{4}/)?.[0] ||
              item.year,
            rating: meta.imdbRating ? String(meta.imdbRating) : item.rating,
            runtime: meta.runtime ? String(meta.runtime) : item.runtime,
            genres:
              Array.isArray(meta.genres) && meta.genres.length > 0
                ? meta.genres.map(translateGenreName)
                : item.genres,
            poster: meta.poster || item.poster,
            backdrop: meta.background || item.backdrop,
            overview: meta.description || item.overview,
            cast: Array.isArray(meta.cast) ? meta.cast.slice(0, 4).join(', ') : item.cast,
            director: Array.isArray(meta.director)
              ? meta.director.slice(0, 2).join(', ')
              : item.director,
            episodes,
          };
        }
      }
    } catch {
      // Ignore fallback error
    }
  }

  return item;
}

export function formatDurationClock(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '00:00';
  const rounded = Math.floor(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function formatRemainingMinutesLabel(progress: CinemaWatchProgress): string {
  if (progress.durationSec <= 0) {
    if (typeof progress.season === 'number' && typeof progress.episode === 'number') {
      return `S${String(progress.season).padStart(2, '0')}E${String(progress.episode).padStart(
        2,
        '0',
      )} son izlenen`;
    }
    return progress.variantLabel || 'Son izlenen';
  }
  const remainingSec = Math.max(0, progress.durationSec - progress.positionSec);
  const mins = Math.max(1, Math.round(remainingSec / 60));
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h} sa ${m} dk kaldi` : `${h} sa kaldi`;
  }
  return `${mins} dk kaldi`;
}

export function getPosterFallbackGradient(seedText: string): string {
  const palettes = [
    'from-cyan-900/90 via-slate-900 to-zinc-950',
    'from-indigo-900/90 via-slate-900 to-zinc-950',
    'from-emerald-900/90 via-slate-900 to-zinc-950',
    'from-amber-900/80 via-zinc-900 to-zinc-950',
    'from-rose-900/85 via-slate-900 to-zinc-950',
    'from-purple-900/85 via-slate-900 to-zinc-950',
  ];
  let hash = 0;
  for (let i = 0; i < seedText.length; i += 1) {
    hash = (hash * 31 + seedText.charCodeAt(i)) >>> 0;
  }
  return palettes[hash % palettes.length];
}

export function decodeSubtitleBytesWithTurkishFallback(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const utf8Text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  if (utf8Text.includes('\uFFFD')) {
    try {
      return new TextDecoder('windows-1254').decode(bytes);
    } catch {
      return utf8Text;
    }
  }
  return utf8Text;
}

export function convertSrtOrVttTextToVttBlobUrl(rawText: string): string {
  const cleaned = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
  if (!cleaned) return '';

  let vttContent: string;
  if (/^WEBVTT\b/i.test(cleaned)) {
    vttContent = cleaned;
  } else {
    const convertedTimestamps = cleaned.replace(
      /(\d{1,2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}),(\d{3})/g,
      '$1.$2 --> $3.$4',
    );
    vttContent = `WEBVTT\n\n${convertedTimestamps}\n`;
  }

  const blob = new Blob([vttContent], { type: 'text/vtt;charset=utf-8' });
  return URL.createObjectURL(blob);
}

export async function loadRemoteSubtitleAsVttBlobUrl(rawUrl: string): Promise<string> {
  const cleanUrl = normalizeUrl(rawUrl);
  if (!isValidUrl(cleanUrl)) {
    throw new Error('Gecersiz altyazi URL adresi.');
  }

  const tryFetchBuffer = async (target: string): Promise<ArrayBuffer> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 6500);
    try {
      const res = await fetch(target, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.arrayBuffer();
    } finally {
      window.clearTimeout(timer);
    }
  };

  let buf: ArrayBuffer;
  try {
    buf = await tryFetchBuffer(cleanUrl);
  } catch {
    buf = await tryFetchBuffer(`/api/cinema?action=subtitle&url=${encodeURIComponent(cleanUrl)}`);
  }

  const decoded = decodeSubtitleBytesWithTurkishFallback(buf);
  const blobUrl = convertSrtOrVttTextToVttBlobUrl(decoded);
  if (!blobUrl) {
    throw new Error('Altyazi icerigi bos.');
  }
  return blobUrl;
}

export function parseSeasonEpisodeTag(
  rawLabel: string,
): { season: number; episode: number; cleanLabel: string } | null {
  const match = rawLabel.match(/\bS(\d{1,2})\s*E(\d{1,3})\b/i);
  if (match) {
    return {
      season: Number.parseInt(match[1], 10),
      episode: Number.parseInt(match[2], 10),
      cleanLabel: rawLabel.trim(),
    };
  }
  const trMatch = rawLabel.match(/(\d{1,2})\.\s*Sezon\s*(\d{1,3})\.\s*Bolum/i);
  if (trMatch) {
    return {
      season: Number.parseInt(trMatch[1], 10),
      episode: Number.parseInt(trMatch[2], 10),
      cleanLabel: rawLabel.trim(),
    };
  }
  return null;
}

export function parseVodM3uPlaylist(rawM3uText: string): ParsedVodM3uEntry[] {
  const lines = rawM3uText.split(/\r?\n/);
  const entries: ParsedVodM3uEntry[] = [];
  let pendingInfo: {
    name: string;
    poster: string;
    year: string;
    genre: string;
    mediaType: CinemaMediaType;
  } | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;

    if (trimmed.startsWith('#EXTINF:')) {
      const logoMatch = trimmed.match(/tvg-logo="([^"]+)"/i);
      const groupMatch = trimmed.match(/group-title="([^"]+)"/i);
      const commaIdx = trimmed.lastIndexOf(',');
      let rawTitle = commaIdx >= 0 ? trimmed.slice(commaIdx + 1).trim() : 'Isimsiz Film';
      const yearMatch = rawTitle.match(/\((\d{4})\)/);
      const year = yearMatch ? yearMatch[1] : '';
      if (yearMatch) {
        rawTitle = rawTitle.replace(/\(\d{4}\)/, '').trim();
      }

      const groupRaw = groupMatch ? groupMatch[1].trim() : '';
      const isSeries =
        /\bS\d{1,2}\s*E\d{1,3}\b/i.test(rawTitle) || /dizi|series|season|sezon/i.test(groupRaw);

      pendingInfo = {
        name: rawTitle || 'VOD Icerik',
        poster: logoMatch ? logoMatch[1].trim() : '',
        year,
        genre: groupRaw,
        mediaType: isSeries ? 'series' : 'movie',
      };
      continue;
    }

    if (trimmed.startsWith('#')) continue;

    const normalized = normalizeUrl(trimmed);
    if (!isValidUrl(normalized)) {
      pendingInfo = null;
      continue;
    }

    if (pendingInfo) {
      entries.push({
        ...pendingInfo,
        url: normalized,
      });
      pendingInfo = null;
    } else {
      const fileGuess =
        normalized
          .split('?')[0]
          .split('/')
          .pop()
          ?.replace(/\.[a-z0-9]+$/i, '')
          .replace(/[-_]+/g, ' ')
          .trim() || 'VOD Film';
      entries.push({
        name: fileGuess,
        url: normalized,
        poster: '',
        year: '',
        genre: '',
        mediaType: 'movie',
      });
    }
  }

  return entries;
}

export function customSourceToCatalogItem(source: {
  id: string;
  name: string;
  cinemaMeta?: CinemaMetadata;
}): CinemaCatalogSearchItem {
  const meta = source.cinemaMeta;
  const imdbId = meta?.imdbId ? meta.imdbId.trim().toLowerCase() : '';
  return {
    id: imdbId || `custom:${source.id}`,
    imdbId,
    customSourceId: source.id,
    mediaType: meta?.mediaType === 'series' ? 'series' : 'movie',
    title: source.name,
    year: meta?.year || '',
    rating: meta?.rating || '',
    runtime: meta?.runtime || '',
    genres: meta?.genres || [],
    poster: meta?.poster || '',
    backdrop: meta?.backdrop || '',
    overview: meta?.overview || '',
    cast: meta?.cast || '',
    director: meta?.director || '',
    source: 'custom',
  };
}
