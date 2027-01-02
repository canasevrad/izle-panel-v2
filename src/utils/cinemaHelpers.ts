import type { CinemaMediaType, CinemaMetadata, CinemaSubtitleTrack } from '../types/stream';
import { isChromeHuhuBridgeAvailable, toBase64UrlUtf8 } from './huhuHelpers';
import {
  getActiveLocalStreamEngineOrigin,
  isVercelQuotaShieldEnabled,
} from './localStreamEngine';
import { isValidUrl, normalizeUrl } from './streamHelpers';

const CINEMA_PROGRESS_PREFIX_V2 = 'stream-hub-cinema-progress-v2:';
const CINEMA_WATCHLIST_PREFIX_V1 = 'stream-hub-cinema-watchlist-v1:';
const CINEMA_ADDONS_STORAGE_KEY = 'stream-hub-stremio-addons-v2';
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

export function clearCinemaLocalStateForKeys(
  scope: string,
  itemKeysToClear: ReadonlyArray<string>,
  wipeAll = false,
): {
  nextProgressMap: Record<string, CinemaWatchProgress>;
  nextWatchlist: CinemaWatchlistEntry[];
} {
  const cleanScope = scope || 'local';
  if (wipeAll) {
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(`${CINEMA_PROGRESS_PREFIX_V2}${cleanScope}`);
        localStorage.removeItem(`${CINEMA_WATCHLIST_PREFIX_V1}${cleanScope}`);
      } catch {
        // Ignore storage errors
      }
    }
    return { nextProgressMap: {}, nextWatchlist: [] };
  }

  const keySet = new Set(itemKeysToClear);
  const currentProg = loadCinemaProgressMap(cleanScope);
  const nextProgressMap: Record<string, CinemaWatchProgress> = {};
  for (const [k, v] of Object.entries(currentProg)) {
    if (!keySet.has(k)) {
      nextProgressMap[k] = v;
    }
  }
  writeCinemaProgressMap(cleanScope, nextProgressMap);

  const currentWatch = loadCinemaWatchlist(cleanScope);
  const nextWatchlist = currentWatch.filter((w) => !keySet.has(w.key));
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(
        `${CINEMA_WATCHLIST_PREFIX_V1}${cleanScope}`,
        JSON.stringify(nextWatchlist),
      );
    } catch {
      // Ignore storage errors
    }
  }

  return { nextProgressMap, nextWatchlist };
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

export type StremioAddonPresetItem = {
  id: string;
  name: string;
  badge: string;
  requiresDebrid: boolean;
  description: string;
  manifestUrl: string;
  configureUrl?: string;
};

export const READY_STREMIO_ADDON_DIRECTORY: ReadonlyArray<StremioAddonPresetItem> = [
  {
    id: 'org.webstreamrmbg',
    name: 'WebStreamrMBG (HTTP Web Akislari)',
    badge: 'Ucretsiz • Dogrudan HTTP',
    requiresDebrid: false,
    description:
      'Torrent veya ucretli Debrid hesabi gerektirmeden cok dilli web kaynaklarindan dogrudan HTTPS video linkleri tarar.',
    manifestUrl: 'https://87d6a6ef6b58-webstreamrmbg.baby-beamup.club/manifest.json',
    configureUrl: 'https://87d6a6ef6b58-webstreamrmbg.baby-beamup.club/configure',
  },
  {
    id: 'org.stremio.opensubtitlesv3',
    name: 'OpenSubtitles v3 (Resmi Turkce Altyazi)',
    badge: 'Ucretsiz • Otomatik TR Altyazi',
    requiresDebrid: false,
    description:
      'Acilan her IMDb film ve dizi bolumu icin otomatik Turkce (.srt) altyazi bulup oynaticidaki 💬 Altyazi menusune ekler.',
    manifestUrl: 'https://opensubtitles-v3.strem.io/manifest.json',
  },
  {
    id: 'org.stremio.torrentio.tr',
    name: 'Torrentio (Turkce Oncelikli Profil)',
    badge: 'Debrid ile Tarayici Uyumlu',
    requiresDebrid: true,
    description:
      'Stremio dunyasinin en genis kaynak tarayicisidir. Not: Ucretsiz P2P modunda saf torrent (infoHash) dondurdugu icin web/TV tarayicisinda yalnizca Debrid yapilandirmasiyla HTTPS video acar.',
    manifestUrl: 'https://torrentio.strem.fun/language=turkish/manifest.json',
    configureUrl: 'https://torrentio.strem.fun/configure',
  },
  {
    id: 'org.elfhosted.mediafusion',
    name: 'MediaFusion | ElfHosted',
    badge: 'Bolgesel & Canli TV / Debrid',
    requiresDebrid: true,
    description:
      'Bolgesel film, dizi ve canli spor/TV akislari sunan acik kaynakli Stremio eklentisi (kendi ayar sayfasindan yapilandirilabilir).',
    manifestUrl: 'https://mediafusion.elfhosted.com/manifest.json',
    configureUrl: 'https://mediafusion.elfhosted.com/configure',
  },
  {
    id: 'org.elfhosted.comet',
    name: 'Comet | ElfHosted',
    badge: 'Hizli Yedek / Debrid',
    requiresDebrid: true,
    description:
      'Hizli indeksleme yapan alternatif Stremio kaynak eklentisi (tarayicida HTTPS akis icin Debrid anahtariyla yapilandirilir).',
    manifestUrl: 'https://comet.elfhosted.com/manifest.json',
    configureUrl: 'https://comet.elfhosted.com/configure',
  },
  {
    id: 'org.elfhosted.aiostreams',
    name: 'AIOStreams (Coklu EklentiBirlestirici)',
    badge: 'Toplayici Paket',
    requiresDebrid: false,
    description:
      'Birden fazla HTTP ve akis eklentisini tek bir manifest.json linkinde birlestirip filtrelemenizi saglayan ust eklenti.',
    manifestUrl: '',
    configureUrl: 'https://aiostreams.elfhosted.com/stremio/configure',
  },
];

const DEFAULT_PREINSTALLED_STREMIO_ADDONS: StremioInstalledAddon[] = [
  {
    id: 'org.webstreamrmbg',
    name: 'WebStreamrMBG (HTTP Web Akislari)',
    version: '0.73.2',
    description: 'Torrent/Debrid gerektirmeyen dogrudan HTTP film ve dizi akis tarayicisi.',
    manifestUrl: 'https://87d6a6ef6b58-webstreamrmbg.baby-beamup.club/manifest.json',
    baseUrl: 'https://87d6a6ef6b58-webstreamrmbg.baby-beamup.club',
    enabled: true,
  },
  {
    id: 'org.stremio.opensubtitlesv3',
    name: 'OpenSubtitles v3 (Resmi Turkce Altyazi)',
    version: '1.0.0',
    description: 'IMDb kimligine gore otomatik Turkce altyazi saglayicisi.',
    manifestUrl: 'https://opensubtitles-v3.strem.io/manifest.json',
    baseUrl: 'https://opensubtitles-v3.strem.io',
    enabled: true,
  },
];

export function loadStremioAddons(): StremioInstalledAddon[] {
  if (typeof window === 'undefined') return [...DEFAULT_PREINSTALLED_STREMIO_ADDONS];
  try {
    const raw = localStorage.getItem(CINEMA_ADDONS_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(
        CINEMA_ADDONS_STORAGE_KEY,
        JSON.stringify(DEFAULT_PREINSTALLED_STREMIO_ADDONS),
      );
      return [...DEFAULT_PREINSTALLED_STREMIO_ADDONS];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_PREINSTALLED_STREMIO_ADDONS];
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
    return [...DEFAULT_PREINSTALLED_STREMIO_ADDONS];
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
    let data: {
      id?: string;
      name?: string;
      version?: string;
      description?: string;
    } | null = null;

    try {
      const directRes = await fetch(manifestUrl, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (directRes.ok) {
        data = (await directRes.json()) as {
          id?: string;
          name?: string;
          version?: string;
          description?: string;
        };
      }
    } catch {
      // Dogrudan erisim ISS veya CORS nedeniyle engellendiyse Vercel ABD koprusunu kullan
    }

    if (!data?.name) {
      const proxyRes = await fetch(
        `/api/cinema?action=addon_manifest&url=${encodeURIComponent(manifestUrl)}`,
        {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        },
      );
      if (!proxyRes.ok) {
        return {
          ok: false,
          addons: loadStremioAddons(),
          message: `Eklenti manifesti okunamadi (HTTP ${proxyRes.status}).`,
        };
      }
      const proxyJson = (await proxyRes.json()) as {
        ok?: boolean;
        manifest?: {
          id?: string;
          name?: string;
          version?: string;
          description?: string;
        };
      };
      data = proxyJson?.manifest ?? null;
    }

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

  const streamCapableAddons = activeAddons.filter(
    (a) => !a.baseUrl.includes('opensubtitles-v3.strem.io'),
  );

  await Promise.allSettled(
    streamCapableAddons.map(async (addon) => {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 7500);
      try {
        type RawAddonStreamPayload = {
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

        let payload: RawAddonStreamPayload | null = null;

        try {
          const proxyUrl = `/api/cinema?action=addon_streams&base=${encodeURIComponent(
            addon.baseUrl,
          )}&type=${encodeURIComponent(params.mediaType)}&id=${encodeURIComponent(
            stremioStreamId,
          )}`;
          const proxyRes = await fetch(proxyUrl, {
            method: 'GET',
            cache: 'no-store',
            signal: controller.signal,
          });
          const cType = proxyRes.headers.get('content-type') || '';
          if (proxyRes.ok && cType.includes('application/json')) {
            payload = (await proxyRes.json()) as RawAddonStreamPayload;
          }
        } catch {
          // Fallback to direct fetch below
        }

        if (!payload?.streams) {
          const endpoint = `${addon.baseUrl}/stream/${params.mediaType}/${encodeURIComponent(
            stremioStreamId,
          )}.json`;
          const res = await fetch(endpoint, {
            method: 'GET',
            cache: 'no-store',
            signal: controller.signal,
          });
          if (!res.ok) return;
          payload = (await res.json()) as RawAddonStreamPayload;
        }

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
    out.push({
      label: `🌐 Sunucu ${out.length + 1} (VidFast Pro)`,
      detail: `${epCode} • Hizli HLS & Coklu Altyazi`,
      url: `https://vidfast.pro/tv/${preferredId}/${s}/${e}?autoPlay=true`,
      kind: 'auto-embed',
    });

    if (cleanTmdb) {
      out.push({
        label: `🌐 Sunucu ${out.length + 1} (VidLink Pro)`,
        detail: `${epCode} • TMDB #${cleanTmdb} • 1080p HLS`,
        url: `https://vidlink.pro/tv/${cleanTmdb}/${s}/${e}?autoplay=true`,
        kind: 'auto-embed',
      });
    }

    if (cleanImdb) {
      out.push(
        {
          label: `🌐 Sunucu ${out.length + 1} (2Embed Skin)`,
          detail: `${epCode} • Alternatif Global Sunucu`,
          url: `https://www.2embed.skin/embedtv/${cleanImdb}&s=${s}&e=${e}`,
          kind: 'auto-embed',
        },
        {
          label: `🌐 Sunucu ${out.length + 2} (AutoEmbed CO)`,
          detail: `${epCode} • Coklu Kaynak Toplayici`,
          url: `https://autoembed.co/tv/imdb/${cleanImdb}-${s}-${e}`,
          kind: 'auto-embed',
        },
      );
    }

    out.push(
      {
        label: `🌐 Sunucu ${out.length + 1} (VidSrc TO)`,
        detail: `${epCode} • VidPlay & FileMoon Kaynagi`,
        url: `https://vidsrc.to/embed/tv/${preferredId}/${s}/${e}`,
        kind: 'auto-embed',
      },
      {
        label: `🌐 Sunucu ${out.length + 2} (VidSrc PM)`,
        detail: `${epCode} • Alternatif Ayna (Mirror)`,
        url: cleanImdb
          ? `https://vidsrc.pm/embed/tv?imdb=${cleanImdb}&season=${s}&episode=${e}`
          : `https://vidsrc.pm/embed/tv/${preferredId}/${s}/${e}`,
        kind: 'auto-embed',
      },
      {
        label: `🌐 Sunucu ${out.length + 3} (VidSrc CC)`,
        detail: `${epCode} • Yedek Oynatici`,
        url: `https://vidsrc.cc/v2/embed/tv/${preferredId}/${s}/${e}`,
        kind: 'auto-embed',
      },
    );

    if (cleanTmdb) {
      out.push({
        label: `🌐 Sunucu ${out.length + 1} (MoviesAPI TO)`,
        detail: `${epCode} • Yedek Film/Dizi CDN`,
        url: `https://moviesapi.to/tv/${cleanTmdb}-${s}-${e}`,
        kind: 'auto-embed',
      });
    }

    return out;
  }

  // FILM SUNUCULARI (2026 Aktif Dogrulanmis Ayna Listesi):
  out.push({
    label: `🌐 Sunucu ${out.length + 1} (VidFast Pro)`,
    detail: '1080p Hizli HLS & Coklu Altyazi',
    url: `https://vidfast.pro/movie/${preferredId}?autoPlay=true`,
    kind: 'auto-embed',
  });

  if (cleanTmdb) {
    out.push({
      label: `🌐 Sunucu ${out.length + 1} (VidLink Pro)`,
      detail: `TMDB #${cleanTmdb} • 1080p HLS & Altyazi`,
      url: `https://vidlink.pro/movie/${cleanTmdb}?autoplay=true`,
      kind: 'auto-embed',
    });
  }

  if (cleanImdb) {
    out.push(
      {
        label: `🌐 Sunucu ${out.length + 1} (2Embed Skin)`,
        detail: 'Alternatif Global Film Sunucusu',
        url: `https://www.2embed.skin/embed/${cleanImdb}`,
        kind: 'auto-embed',
      },
      {
        label: `🌐 Sunucu ${out.length + 2} (AutoEmbed CO)`,
        detail: 'Coklu Kaynak Toplayici',
        url: `https://autoembed.co/movie/imdb/${cleanImdb}`,
        kind: 'auto-embed',
      },
    );
  }

  out.push(
    {
      label: `🌐 Sunucu ${out.length + 1} (VidSrc TO)`,
      detail: 'VidPlay & FileMoon Kaynagi',
      url: `https://vidsrc.to/embed/movie/${preferredId}`,
      kind: 'auto-embed',
    },
    {
      label: `🌐 Sunucu ${out.length + 2} (VidSrc PM)`,
      detail: 'Alternatif Ayna Sunucu (Mirror)',
      url: cleanImdb
        ? `https://vidsrc.pm/embed/movie?imdb=${cleanImdb}`
        : `https://vidsrc.pm/embed/movie/${preferredId}`,
      kind: 'auto-embed',
    },
    {
      label: `🌐 Sunucu ${out.length + 3} (VidSrc CC)`,
      detail: 'Yedek Oynatici',
      url: `https://vidsrc.cc/v2/embed/movie/${preferredId}`,
      kind: 'auto-embed',
    },
  );

  if (cleanTmdb) {
    out.push({
      label: `🌐 Sunucu ${out.length + 1} (MoviesAPI TO)`,
      detail: 'Yedek Global Film CDN',
      url: `https://moviesapi.to/movie/${cleanTmdb}`,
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

const VOD_SUBTITLE_DEFAULT_MODE_KEY = 'stream-hub-vod-sub-default-v2';

export type VodSubtitleDefaultMode = 'manual' | 'smart_tr' | 'always_tr';

export function getVodSubtitleDefaultMode(): VodSubtitleDefaultMode {
  if (typeof window === 'undefined') return 'smart_tr';
  try {
    const raw = localStorage.getItem(VOD_SUBTITLE_DEFAULT_MODE_KEY);
    if (raw === 'smart_tr' || raw === 'always_tr' || raw === 'manual') {
      return raw;
    }
    return 'smart_tr';
  } catch {
    return 'smart_tr';
  }
}

export function setVodSubtitleDefaultMode(mode: VodSubtitleDefaultMode): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(VOD_SUBTITLE_DEFAULT_MODE_KEY, mode);
  } catch {
    // Ignore storage errors
  }
}

function parseVttTimestampMs(hmsPart: string, msPart: string): number {
  const cols = hmsPart.split(':').map((n) => Number.parseInt(n, 10) || 0);
  const hh = cols.length === 3 ? cols[0] : 0;
  const mm = cols.length === 3 ? cols[1] : cols[0] || 0;
  const ss = cols.length === 3 ? cols[2] : cols[1] || 0;
  const ms = Number.parseInt(msPart.padEnd(3, '0').slice(0, 3), 10) || 0;
  return (hh * 3600 + mm * 60 + ss) * 1000 + ms;
}

function formatVttTimestampMs(totalMs: number): string {
  const clamped = Math.max(0, Math.round(totalMs));
  const hh = Math.floor(clamped / 3_600_000);
  const rem1 = clamped % 3_600_000;
  const mm = Math.floor(rem1 / 60_000);
  const rem2 = rem1 % 60_000;
  const ss = Math.floor(rem2 / 1000);
  const ms = rem2 % 1000;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(
    2,
    '0',
  )}.${String(ms).padStart(3, '0')}`;
}

export function convertSrtOrVttTextToVttBlobUrl(rawText: string, offsetSec = 0): string {
  const cleaned = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
  if (!cleaned) return '';

  const offsetMs = Math.round((Number.isFinite(offsetSec) ? offsetSec : 0) * 1000);
  const normalizedBody = cleaned.replace(/^WEBVTT[^\n]*\n?/i, '').trim();
  const convertedTimestamps = normalizedBody.replace(
    /(\d{1,2}:\d{2}(?::\d{2})?)[,.](\d{3})\s*-->\s*(\d{1,2}:\d{2}(?::\d{2})?)[,.](\d{3})/g,
    (_full, startHms: string, startMs: string, endHms: string, endMs: string) => {
      const sMs = parseVttTimestampMs(startHms, startMs) + offsetMs;
      const eMs = Math.max(sMs + 120, parseVttTimestampMs(endHms, endMs) + offsetMs);
      return `${formatVttTimestampMs(sMs)} --> ${formatVttTimestampMs(eMs)}`;
    },
  );

  const vttContent = `WEBVTT\n\n${convertedTimestamps}\n`;
  const blob = new Blob([vttContent], { type: 'text/vtt;charset=utf-8' });
  return URL.createObjectURL(blob);
}

export async function loadRemoteSubtitleDecodedText(rawUrl: string): Promise<string> {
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
  } catch (directErr) {
    const localOrigin = getActiveLocalStreamEngineOrigin();
    if (localOrigin) {
      try {
        buf = await tryFetchBuffer(
          `${localOrigin}/api/stream?mode=seg&ext=srt&u=${encodeURIComponent(
            toBase64UrlUtf8(cleanUrl),
          )}`,
        );
      } catch {
        if (isVercelQuotaShieldEnabled()) {
          throw directErr;
        }
        buf = await tryFetchBuffer(
          `/api/cinema?action=subtitle&url=${encodeURIComponent(cleanUrl)}`,
        );
      }
    } else if (isVercelQuotaShieldEnabled()) {
      throw directErr;
    } else {
      buf = await tryFetchBuffer(`/api/cinema?action=subtitle&url=${encodeURIComponent(cleanUrl)}`);
    }
  }

  const decoded = decodeSubtitleBytesWithTurkishFallback(buf).trim();
  if (!decoded) {
    throw new Error('Altyazi icerigi bos.');
  }
  return decoded;
}

export async function loadRemoteSubtitleAsVttBlobUrl(
  rawUrl: string,
  offsetSec = 0,
): Promise<string> {
  const decoded = await loadRemoteSubtitleDecodedText(rawUrl);
  const blobUrl = convertSrtOrVttTextToVttBlobUrl(decoded, offsetSec);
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


// -------------------------------------------------------------------------
// Bilindik Turkce Film Siteleri: <iframe src> Ayiklayici, Cloudflare Worker
// Evrensel Referer Koprusu, Chrome Medya Yakalayici ve OpenSubtitles v3 TR
// -------------------------------------------------------------------------
export type CapturedBrowserMediaItem = {
  url: string;
  kind: 'hls' | 'mp4' | 'subtitle' | 'embed';
  referer: string;
  pageUrl: string;
  tabTitle: string;
  poster?: string;
  embedBackupUrl?: string;
  qualityLabel?: string;
  capturedAt: number;
};

export function isResolvableSocialVideoPageUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim().split('|')[0].trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const u = new URL(trimmed);
    const h = u.hostname.toLowerCase().replace(/^www\./, '');
    if (
      (h === 'vkvideo.ru' || h === 'm.vkvideo.ru' || h === 'vk.com' || h === 'm.vk.com') &&
      (/(?:video|clip)-?\d+_\d+/i.test(`${u.pathname} ${u.search}`) ||
        u.pathname === '/video_ext.php')
    ) {
      return true;
    }
    if ((h === 'ok.ru' || h === 'm.ok.ru') && /\/(?:video|videoembed)\/\d+/i.test(u.pathname)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function normalizeCinemaStreamInputWithWorker(
  rawInput: string,
  explicitReferer = '',
): { url: string; usedWorkerProxy: boolean } {
  let text = rawInput.trim();
  if (!text) return { url: '', usedWorkerProxy: false };

  if (text.toLowerCase().includes('<iframe')) {
    const srcMatch = text.match(/\bsrc=["']([^"']+)["']/i);
    if (srcMatch?.[1]) {
      text = srcMatch[1].trim();
    }
  }

  if (text.startsWith('//')) {
    text = `https:${text}`;
  }

  let inlineReferer = explicitReferer.trim();
  const pipeIdx = text.indexOf('|');
  if (pipeIdx > 0) {
    const metaPart = text.slice(pipeIdx + 1).trim();
    text = text.slice(0, pipeIdx).trim();
    const refMatch = metaPart.match(/(?:referer|origin)\s*=\s*([^\s|]+)/i);
    if (refMatch?.[1] && !inlineReferer) {
      inlineReferer = refMatch[1].trim();
    }
  }

  const normalizedStreamUrl = normalizeUrl(text);
  if (!isValidUrl(normalizedStreamUrl)) {
    return { url: normalizedStreamUrl, usedWorkerProxy: false };
  }

  if (
    normalizedStreamUrl.includes('/proxy.m3u8?') ||
    normalizedStreamUrl.includes('/direct.mp4?')
  ) {
    return { url: normalizedStreamUrl, usedWorkerProxy: true };
  }

  if (inlineReferer) {
    const cleanRef = normalizeUrl(inlineReferer).split('|')[0];
    if (isValidUrl(cleanRef)) {
      return {
        url: `${normalizedStreamUrl}|Referer=${cleanRef}`,
        usedWorkerProxy: false,
      };
    }
  }

  return { url: normalizedStreamUrl, usedWorkerProxy: false };
}

export function fetchCapturedMediaFromChromeBridge(): Promise<CapturedBrowserMediaItem[]> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !isChromeHuhuBridgeAvailable()) {
      resolve([]);
      return;
    }

    const reqId = `media-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let settled = false;

    const handleMsg = (event: MessageEvent) => {
      if (settled || event.source !== window) return;
      const data = event.data as {
        type?: string;
        reqId?: string;
        items?: CapturedBrowserMediaItem[];
      } | null;
      if (!data || data.type !== 'IZLE_GET_CAPTURED_MEDIA_RES' || data.reqId !== reqId) {
        return;
      }
      settled = true;
      window.removeEventListener('message', handleMsg);
      resolve(Array.isArray(data.items) ? data.items : []);
    };

    window.addEventListener('message', handleMsg);
    window.postMessage({ type: 'IZLE_GET_CAPTURED_MEDIA_REQ', reqId }, '*');

    window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', handleMsg);
      resolve([]);
    }, 4500);
  });
}

function cleanVodTitleForDirectCinemetaLookup(rawTitle: string): {
  cleanTitle: string;
  altTitle: string;
  extractedYear: string;
} {
  let s = String(rawTitle || '').trim();
  let extractedYear = '';
  const yearMatch = s.match(/\b((?:19|20)\d{2})\b/);
  if (yearMatch) extractedYear = yearMatch[1];

  s = s
    .replace(/^(?:\|?\s*(?:TR|EN|DE|FR|NL|AR|VIP|VOD|4K|FHD|HD|UHD|FILM|DIZI)\s*\|?[:\-]\s*)+/gi, '')
    .replace(/^\[[^\]]{1,18}\]\s*/g, '')
    .replace(/\bS\d{1,2}\s*E\d{1,3}\b.*$/i, ' ')
    .replace(/\b\d{1,2}\.\s*Sezon\b.*$/i, ' ')
    .replace(
      /\b(?:1080p|720p|2160p|4K|UHD|FHD|HEVC|H\.?265|H\.?264|x264|x265|BluRay|WEB-DL|WEBRip|HDR|DUAL|MULTI|TR\s*DUBLAJ|DUBLAJ|ALTYAZILI|ALTYAZI|ALYZ|ORIJINAL)\b/gi,
      ' ',
    )
    .replace(/\(\s*(?:19|20)\d{2}\s*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^()]{1,24}\)/g, ' ')
    .replace(/[|_]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  let altTitle = '';
  const splitParts = s
    .split(/\s+[-/]\s+/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 2);
  if (splitParts.length >= 2) {
    s = splitParts[0];
    altTitle = splitParts[1];
  }

  return { cleanTitle: s, altTitle, extractedYear };
}

async function queryCinemetaSingleTitle(
  queryTitle: string,
  mediaType: CinemaMediaType,
  targetYear: string,
): Promise<string> {
  if (!queryTitle || queryTitle.length < 2) return '';
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(
      `https://v3-cinemeta.strem.io/catalog/${mediaType}/top/search=${encodeURIComponent(
        queryTitle,
      )}.json`,
      { method: 'GET', signal: ctrl.signal },
    );
    if (!res.ok) return '';
    const data = (await res.json()) as {
      metas?: Array<{ id?: string; imdb_id?: string; name?: string; releaseInfo?: string }>;
    };
    const metas = Array.isArray(data?.metas) ? data.metas : [];
    if (metas.length === 0) return '';

    const normQuery = queryTitle.toLowerCase();
    let bestId = '';
    let bestScore = -1;

    for (const m of metas.slice(0, 12)) {
      const id = String(m.imdb_id || m.id || '').trim();
      if (!/^tt\d+$/i.test(id)) continue;
      const mName = String(m.name || '').trim().toLowerCase();
      const mYear = String(m.releaseInfo || '').slice(0, 4);
      let score = 0;
      if (mName === normQuery) score += 55;
      else if (mName.startsWith(normQuery) || normQuery.startsWith(mName)) score += 28;
      if (targetYear && mYear) {
        const dy = Math.abs(Number(targetYear) - Number(mYear));
        if (dy === 0) score += 45;
        else if (dy === 1) score += 20;
      }
      if (score > bestScore) {
        bestScore = score;
        bestId = id.toLowerCase();
      }
    }
    return bestId;
  } catch {
    return '';
  } finally {
    window.clearTimeout(timer);
  }
}

async function resolveImdbIdDirectViaCinemeta(
  rawTitle: string,
  mediaType: CinemaMediaType,
  hintYear?: string,
): Promise<string> {
  const { cleanTitle, altTitle, extractedYear } = cleanVodTitleForDirectCinemetaLookup(rawTitle);
  const targetYear = (hintYear || extractedYear || '').slice(0, 4);
  const firstHit = await queryCinemetaSingleTitle(cleanTitle, mediaType, targetYear);
  if (firstHit) return firstHit;
  if (altTitle) {
    return queryCinemetaSingleTitle(altTitle, mediaType, targetYear);
  }
  return '';
}

export async function fetchOpenSubtitlesForImdb(params: {
  imdbId: string;
  mediaType: CinemaMediaType;
  season?: number;
  episode?: number;
}): Promise<CinemaSubtitleTrack[]> {
  const cleanImdb = params.imdbId.trim().toLowerCase();
  if (!/^tt\d+$/i.test(cleanImdb)) return [];

  const subId =
    params.mediaType === 'series' && params.season && params.episode
      ? `${cleanImdb}:${params.season}:${params.episode}`
      : cleanImdb;

  // 1. Sifir Vercel Kotasi: Dogrudan tarayicidan / TV'den OpenSubtitles v3 JSON cek!
  const directCtrl = new AbortController();
  const directTimer = window.setTimeout(() => directCtrl.abort(), 5500);
  try {
    const directRes = await fetch(
      `https://opensubtitles-v3.strem.io/subtitles/${params.mediaType}/${encodeURIComponent(
        subId,
      )}.json`,
      { method: 'GET', signal: directCtrl.signal },
    );
    if (directRes.ok) {
      const directData = (await directRes.json()) as {
        subtitles?: Array<{ url?: string; lang?: string }>;
      };
      const trList: CinemaSubtitleTrack[] = [];
      const enList: CinemaSubtitleTrack[] = [];
      for (const s of directData.subtitles ?? []) {
        const url = String(s.url || '').trim();
        const lang = String(s.lang || '').toLowerCase();
        if (!/^https?:\/\//i.test(url)) continue;
        if ((lang === 'tur' || lang === 'tr' || lang.includes('turk')) && trList.length < 6) {
          trList.push({
            label: `🇹🇷 Türkçe #${trList.length + 1} (OpenSubtitles)`,
            lang: 'tr',
            url,
          });
        } else if ((lang === 'eng' || lang === 'en') && enList.length < 2) {
          enList.push({
            label: `🇬🇧 English #${enList.length + 1} (OpenSubtitles)`,
            lang: 'en',
            url,
          });
        }
      }
      if (trList.length > 0 || enList.length > 0) {
        return [...trList, ...enList];
      }
    }
  } catch {
    // Direct fetch failed; check quota shield before falling back to API
  } finally {
    window.clearTimeout(directTimer);
  }

  if (isVercelQuotaShieldEnabled()) {
    return [];
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 6000);
  try {
    const qs = new URLSearchParams({
      action: 'opensubtitles',
      type: params.mediaType,
      imdbId: cleanImdb,
    });
    if (params.season && params.season > 0) qs.set('season', String(params.season));
    if (params.episode && params.episode > 0) qs.set('episode', String(params.episode));

    const res = await fetch(`/api/cinema?${qs.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    const cType = res.headers.get('content-type') || '';
    if (res.ok && cType.includes('application/json')) {
      const data = (await res.json()) as {
        ok?: boolean;
        subtitles?: CinemaSubtitleTrack[];
      };
      if (data?.ok && Array.isArray(data.subtitles)) {
        return data.subtitles;
      }
    }
  } catch {
    // Ignore API fallback error
  } finally {
    window.clearTimeout(timer);
  }
  return [];
}

export type ResolvedWebVideoResult = {
  ok: boolean;
  title: string;
  poster: string;
  embedUrl: string;
  streams: Array<{ label: string; url: string; kind: 'hls' | 'mp4' | 'embed' }>;
  error?: string;
};

function resolveWebVideoViaExtensionBridge(rawUrl: string): Promise<ResolvedWebVideoResult | null> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !isChromeHuhuBridgeAvailable()) {
      resolve(null);
      return;
    }
    const reqId = `webvid-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let settled = false;

    const handleMsg = (event: MessageEvent) => {
      if (settled || event.source !== window) return;
      const data = event.data as {
        type?: string;
        reqId?: string;
        ok?: boolean;
        title?: string;
        poster?: string;
        embedUrl?: string;
        streams?: Array<{ label: string; url: string; kind: 'hls' | 'mp4' | 'embed' }>;
      } | null;
      if (!data || data.type !== 'IZLE_RESOLVE_WEB_VIDEO_RES' || data.reqId !== reqId) return;
      settled = true;
      window.removeEventListener('message', handleMsg);
      if (data.ok && Array.isArray(data.streams) && data.streams.length > 0) {
        resolve({
          ok: true,
          title: String(data.title || '').trim(),
          poster: String(data.poster || '').trim(),
          embedUrl: String(data.embedUrl || '').trim(),
          streams: data.streams,
        });
      } else {
        resolve(null);
      }
    };

    window.addEventListener('message', handleMsg);
    window.postMessage({ type: 'IZLE_RESOLVE_WEB_VIDEO_REQ', reqId, url: rawUrl.trim() }, '*');
    window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', handleMsg);
      resolve(null);
    }, 5500);
  });
}

export async function resolveWebVideoWatchUrl(rawUrl: string): Promise<ResolvedWebVideoResult> {
  const trimmed = rawUrl.trim().split('|')[0].trim();
  if (!trimmed) {
    return { ok: false, title: '', poster: '', embedUrl: '', streams: [], error: 'Bos URL.' };
  }

  const viaExt = await resolveWebVideoViaExtensionBridge(trimmed);
  if (viaExt && viaExt.streams.length > 0) {
    return viaExt;
  }

  try {
    const res = await fetch(
      `/api/cinema?action=resolve_web_video&url=${encodeURIComponent(trimmed)}`,
      { method: 'GET', cache: 'no-store' },
    );
    if (res.ok) {
      const data = (await res.json()) as ResolvedWebVideoResult;
      if (data?.ok && Array.isArray(data.streams) && data.streams.length > 0) {
        return data;
      }
    }
  } catch {
    // Fallback below
  }

  const normalizedEmbed = normalizeUrl(trimmed);
  return {
    ok: true,
    title: '',
    poster: '',
    embedUrl: normalizedEmbed,
    streams: [{ label: 'Embed Oynatici', url: normalizedEmbed, kind: 'embed' }],
  };
}

const vodResolvedSubsRamCache = new Map<
  string,
  { imdbId: string; subtitles: CinemaSubtitleTrack[] }
>();

export async function resolveAutoSubtitlesForVodSource(params: {
  title: string;
  imdbId?: string;
  tmdbId?: string;
  year?: string;
  mediaType?: CinemaMediaType;
  season?: number;
  episode?: number;
}): Promise<{ imdbId: string; subtitles: CinemaSubtitleTrack[] }> {
  const rawTitle = (params.title || '').trim();
  const directImdb = (params.imdbId || '').trim().toLowerCase();
  const directTmdb = (params.tmdbId || '').trim();
  const seTag =
    params.season && params.episode
      ? { season: params.season, episode: params.episode }
      : parseSeasonEpisodeTag(rawTitle);
  const effectiveType: CinemaMediaType =
    params.mediaType === 'series' || Boolean(seTag) ? 'series' : 'movie';

  if (/^tt\d+$/i.test(directImdb)) {
    const subs = await fetchOpenSubtitlesForImdb({
      imdbId: directImdb,
      mediaType: effectiveType,
      season: seTag?.season,
      episode: seTag?.episode,
    });
    return { imdbId: directImdb, subtitles: subs };
  }

  if (!rawTitle && !directTmdb) {
    return { imdbId: '', subtitles: [] };
  }

  const cacheKey = `${effectiveType}|${directTmdb}|${rawTitle.toLowerCase()}|${params.year || ''}|${
    seTag?.season || 0
  }:${seTag?.episode || 0}`;
  const cached = vodResolvedSubsRamCache.get(cacheKey);
  if (cached) return cached;

  // 1. Sifir Vercel Kotasi: Dogrudan tarayicidan / TV'den Cinemeta + OpenSubtitles v3 ile bul!
  if (rawTitle) {
    const directFoundImdb = await resolveImdbIdDirectViaCinemeta(
      rawTitle,
      effectiveType,
      params.year,
    );
    if (directFoundImdb) {
      const directSubs = await fetchOpenSubtitlesForImdb({
        imdbId: directFoundImdb,
        mediaType: effectiveType,
        season: seTag?.season,
        episode: seTag?.episode,
      });
      if (directSubs.length > 0) {
        const out = { imdbId: directFoundImdb, subtitles: directSubs };
        if (vodResolvedSubsRamCache.size > 600) {
          const oldest = vodResolvedSubsRamCache.keys().next().value;
          if (oldest) vodResolvedSubsRamCache.delete(oldest);
        }
        vodResolvedSubsRamCache.set(cacheKey, out);
        return out;
      }
    }
  }

  // Kota Kalkani aciksa Vercel Serverless /api/cinema fonksiyonunu hic cagirma!
  if (isVercelQuotaShieldEnabled()) {
    return { imdbId: '', subtitles: [] };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 8500);
  try {
    const qs = new URLSearchParams({
      action: 'resolve_vod_subtitles',
      type: effectiveType,
      title: rawTitle,
    });
    if (directTmdb) qs.set('tmdbId', directTmdb);
    if (params.year) qs.set('year', params.year.slice(0, 4));
    if (seTag?.season) qs.set('season', String(seTag.season));
    if (seTag?.episode) qs.set('episode', String(seTag.episode));
    const savedTmdb = getSavedTmdbApiKey();
    if (savedTmdb) qs.set('tmdbKey', savedTmdb);

    const res = await fetch(`/api/cinema?${qs.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
      const data = (await res.json()) as {
        ok?: boolean;
        imdbId?: string;
        subtitles?: CinemaSubtitleTrack[];
      };
      if (data?.ok && Array.isArray(data.subtitles)) {
        const out = {
          imdbId: typeof data.imdbId === 'string' ? data.imdbId : '',
          subtitles: data.subtitles,
        };
        if (vodResolvedSubsRamCache.size > 600) {
          const oldest = vodResolvedSubsRamCache.keys().next().value;
          if (oldest) vodResolvedSubsRamCache.delete(oldest);
        }
        vodResolvedSubsRamCache.set(cacheKey, out);
        return out;
      }
    }
  } catch {
    // Fallback below
  } finally {
    window.clearTimeout(timer);
  }

  return { imdbId: '', subtitles: [] };
}
