import {
  fetchRemoteRawM3uText,
  fetchXtreamCategories,
  fetchXtreamCategoryItems,
  formatCleanIptvServerDisplay,
  isApiCatalogIptvServer,
  isFakeSeparatorItemTitle,
  isServerConfirmedLocked,
  parseRawM3uToFoldersAndItems,
  searchSingleIptvServer,
  sortIptvServersByQuality,
  type IptvCatalogItem,
  type IptvServerEntry,
} from './iptvHelpers';

// Yerel anahtar isimleri tamamen masum ve gizlidir ("night-filter"); hicbir yerde acik metin birakmaz!
const SECRET_NIGHT_PIN_HASH_KEY = 'stream-hub-night-filter-guard-v1';
const SECRET_NIGHT_SAVED_VODS_KEY = 'stream-hub-night-filter-items-v1';
const SECRET_NIGHT_SCAN_CACHE_KEY = 'stream-hub-night-filter-pool-cache-v1';
const SECRET_NIGHT_AUTOLOCK_BLUR_KEY = 'stream-hub-night-filter-blur-lock-v1';
const SECRET_TMDB_CUSTOM_KEY = 'stream-hub-tmdb-key-v1';
const DEFAULT_FALLBACK_TMDB_API_KEY = '1686a512f225cfc665c2ffbb6009dec8';

export type SecretVaultTab = 'pool_scanner' | 'tmdb_night' | 'saved';

export type NeIzlesemNightTier = 'intense' | 'explicit_scene' | 'seductive';

export type VodNightBadgeInfo = {
  tier: NeIzlesemNightTier;
  badge: string;
  ageRating: string;
  shieldTags: string[];
  overviewTr: string;
  title: string;
  year: string;
  rating: string;
};

export type VodNightBatchCandidate = {
  lookupKey: string;
  title: string;
  year?: string;
  kind: 'vod' | 'series';
  tmdbId?: string;
  group?: string;
  plot?: string;
};

export type SecretVodContentMeta = {
  title: string;
  originalTitle?: string;
  year: string;
  rating: string;
  runtime: string;
  genres: string[];
  poster: string;
  backdrop: string;
  cast: string;
  director: string;
  studio?: string;
  overview: string;
  contentTags: string[];
  tmdbId?: string;
  imdbId?: string;
};

export type SecretServerVodCandidate = {
  uid: string;
  rawVodId: string;
  name: string;
  poster: string;
  year: string;
  rating: string;
  ext: string;
  streamUrl: string;
  fallbackTsUrl?: string;
  groupName: string;
  serverId: string;
  serverName: string;
  inlinePlot?: string;
  inlineGenre?: string;
  inlineCast?: string;
  inlineDirector?: string;
  inlineTmdbId?: string;
};

export type SecretDiscoverMovieItem = {
  id: string;
  tmdbId: string;
  imdbId: string;
  title: string;
  originalTitle?: string;
  year: string;
  rating: string;
  genres: string[];
  poster: string;
  backdrop: string;
  overview: string;
  contentTags: string[];
  cast?: string;
  director?: string;
  runtime?: string;
  isAdult?: boolean;
};

export type SecretSavedVodEntry = {
  key: string;
  title: string;
  poster: string;
  year: string;
  rating: string;
  overview: string;
  contentTags: string[];
  streamUrl: string;
  fallbackTsUrl?: string;
  serverName: string;
  addedAt: number;
};

// IPTV sunucularindaki +18 / Adult / Erotik / XXX klasor ve iceriklerini yakalayan kapsamli desen:
const EXPLICIT_ADULT_FOLDER_REGEX =
  /(?:\b(?:adult|adults|xxx|18\+|\+18|erotik|erotic|erotica|nsfw|porn|porno|mature|for\s*adults|yetiskin|onlyfans|playboy|penthouse|brazzers|dorcel|private|vixen|tushy|blacked|wicked|vivid|bangbros|naughty\s*america|reality\s*kings|evil\s*angel)\b)/i;

export function isExplicitAdultFolderName(folderName: string): boolean {
  const s = String(folderName || '').trim();
  if (!s) return false;
  return EXPLICIT_ADULT_FOLDER_REGEX.test(s);
}

export function isExplicitAdultCatalogItem(item: Pick<IptvCatalogItem, 'name' | 'group'>): boolean {
  return (
    isExplicitAdultFolderName(item.group || '') || isExplicitAdultFolderName(item.name || '')
  );
}

async function sha256HexBrowser(rawInput: string): Promise<string> {
  const salted = `izle-night-vault-v1::${rawInput.trim()}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = new TextEncoder().encode(salted);
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback FNV-1a
  let h = 2166136261;
  for (let i = 0; i < salted.length; i += 1) {
    h ^= salted.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv:${(h >>> 0).toString(16)}`;
}

export function hasSecretNightPinConfigured(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(localStorage.getItem(SECRET_NIGHT_PIN_HASH_KEY));
  } catch {
    return false;
  }
}

export async function setupSecretNightPin(newPin: string): Promise<boolean> {
  const clean = newPin.trim();
  if (clean.length < 4) return false;
  const hashed = await sha256HexBrowser(clean);
  try {
    localStorage.setItem(SECRET_NIGHT_PIN_HASH_KEY, hashed);
    return true;
  } catch {
    return false;
  }
}

export async function verifySecretNightPin(candidatePin: string): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const stored = localStorage.getItem(SECRET_NIGHT_PIN_HASH_KEY);
    if (!stored) return false;
    const hashed = await sha256HexBrowser(candidatePin.trim());
    return hashed === stored;
  } catch {
    return false;
  }
}

export function getSavedCustomTmdbApiKey(): string {
  if (typeof window === 'undefined') return DEFAULT_FALLBACK_TMDB_API_KEY;
  try {
    const custom = (localStorage.getItem(SECRET_TMDB_CUSTOM_KEY) || '').trim();
    return custom || DEFAULT_FALLBACK_TMDB_API_KEY;
  } catch {
    return DEFAULT_FALLBACK_TMDB_API_KEY;
  }
}

export function getSecretAutoLockOnTabBlur(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    // Varsayilan KAPALI: Sekme degistirildiginde (orn. mesaj yazarken) Gizli Mod kendiliginden KAPANMAZ!
    return localStorage.getItem(SECRET_NIGHT_AUTOLOCK_BLUR_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setSecretAutoLockOnTabBlur(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SECRET_NIGHT_AUTOLOCK_BLUR_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

export function setSavedCustomTmdbApiKey(apiKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = apiKey.trim();
    if (clean) {
      localStorage.setItem(SECRET_TMDB_CUSTOM_KEY, clean);
    } else {
      localStorage.removeItem(SECRET_TMDB_CUSTOM_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

// Gizli Kaydedilenler (Base64 ile kodlanarak localStorage'da acik metin gorunmeyecek sekilde saklanir)
export function loadSecretSavedVods(): SecretSavedVodEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const encoded = localStorage.getItem(SECRET_NIGHT_SAVED_VODS_KEY);
    if (!encoded) return [];
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const jsonText = new TextDecoder().decode(bytes);
    const parsed: unknown = JSON.parse(jsonText);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is SecretSavedVodEntry =>
        Boolean(x && typeof x === 'object' && typeof (x as SecretSavedVodEntry).key === 'string'),
    );
  } catch {
    return [];
  }
}

export function saveSecretSavedVods(entries: SecretSavedVodEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    const jsonText = JSON.stringify(entries.slice(0, 250));
    const bytes = new TextEncoder().encode(jsonText);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    localStorage.setItem(SECRET_NIGHT_SAVED_VODS_KEY, btoa(binary));
  } catch {
    // Ignore storage errors
  }
}

export function toggleSecretSavedVod(
  entry: Omit<SecretSavedVodEntry, 'addedAt'>,
): SecretSavedVodEntry[] {
  const current = loadSecretSavedVods();
  const exists = current.some((e) => e.key === entry.key || e.streamUrl === entry.streamUrl);
  const next = exists
    ? current.filter((e) => e.key !== entry.key && e.streamUrl !== entry.streamUrl)
    : [{ ...entry, addedAt: Date.now() }, ...current].slice(0, 250);
  saveSecretSavedVods(next);
  return next;
}

// Sunucu +18 VOD Tarama Onbellegi (Base64 ile sifrelenmis olarak saklanir; her acilista sifirdan sunucu taramayi onler!)
export type CachedSecretVodPoolSnapshot = {
  items: SecretServerVodCandidate[];
  matchedServerCount: number;
  scannedAt: number;
};

export function loadCachedSecretVodPool(): CachedSecretVodPoolSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const encoded = localStorage.getItem(SECRET_NIGHT_SCAN_CACHE_KEY);
    if (!encoded) return null;
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const jsonText = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(jsonText) as Partial<CachedSecretVodPoolSnapshot>;
    if (!parsed || !Array.isArray(parsed.items) || parsed.items.length === 0) {
      return null;
    }
    return {
      items: parsed.items,
      matchedServerCount:
        typeof parsed.matchedServerCount === 'number' ? parsed.matchedServerCount : 1,
      scannedAt: typeof parsed.scannedAt === 'number' ? parsed.scannedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveCachedSecretVodPool(
  items: SecretServerVodCandidate[],
  matchedServerCount: number,
): void {
  if (typeof window === 'undefined' || items.length === 0) return;
  try {
    const payload: CachedSecretVodPoolSnapshot = {
      items: items.slice(0, 1200),
      matchedServerCount,
      scannedAt: Date.now(),
    };
    const jsonText = JSON.stringify(payload);
    const bytes = new TextEncoder().encode(jsonText);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    localStorage.setItem(SECRET_NIGHT_SCAN_CACHE_KEY, btoa(binary));
  } catch {
    // Ignore storage quota errors
  }
}

// Oturum Ici Bellek Onbellegi:
// Sayfa ilk acildiginda (veya F5 yapildiginda) varsayilan KAPALI (isUnlocked: false, isModalOpen: false) baslar.
// Ancak PIN ile bir kez acildiginda, film oynatip geri donerken veya baska sekmeye gecerken KAPANMAZ;
// kaldiginiz filmi, filtreyi ve listeyi aynen korur!
export const secretVodRuntimeCache: {
  isUnlocked: boolean;
  isModalOpen: boolean;
  activeTab: SecretVaultTab;
  poolCandidates: SecretServerVodCandidate[];
  matchedServerCount: number;
  scanProgressText: string;
  selectedServerFilter: string;
  poolSearchQuery: string;
  gridRenderLimit: number;
  spotlightCandidate: SecretServerVodCandidate | null;
  spotlightMeta: SecretVodContentMeta | null;
  spotlightHistory: SecretServerVodCandidate[];
  seenRandomUids: Set<string>;
  discoverPage: number;
  discoverItems: SecretDiscoverMovieItem[];
  discoverVia: string;
  selectedDiscoverMovie: SecretDiscoverMovieItem | null;
  matchedDiscoverStreams: SecretServerVodCandidate[];
  nightBadgesByKey: Map<string, VodNightBadgeInfo | null>;
} = {
  isUnlocked: false,
  isModalOpen: false,
  activeTab: 'pool_scanner',
  poolCandidates: [],
  matchedServerCount: 0,
  scanProgressText: '',
  selectedServerFilter: 'all',
  poolSearchQuery: '',
  gridRenderLimit: 36,
  spotlightCandidate: null,
  spotlightMeta: null,
  spotlightHistory: [],
  seenRandomUids: new Set<string>(),
  discoverPage: 1,
  discoverItems: [],
  discoverVia: '',
  selectedDiscoverMovie: null,
  matchedDiscoverStreams: [],
  nightBadgesByKey: new Map<string, VodNightBadgeInfo | null>(),
};

export function lockSecretVodRuntimeSession(): void {
  secretVodRuntimeCache.isUnlocked = false;
  secretVodRuntimeCache.isModalOpen = false;
  secretVodRuntimeCache.spotlightCandidate = null;
  secretVodRuntimeCache.spotlightMeta = null;
  secretVodRuntimeCache.spotlightHistory = [];
  secretVodRuntimeCache.discoverItems = [];
  secretVodRuntimeCache.selectedDiscoverMovie = null;
  secretVodRuntimeCache.matchedDiscoverStreams = [];
  secretVodRuntimeCache.seenRandomUids.clear();
  secretVodRuntimeCache.nightBadgesByKey.clear();
}

export function buildVodNightLookupKey(params: {
  kind: 'vod' | 'series';
  name: string;
  year?: string;
  tmdbId?: string;
}): string {
  const tmdb = (params.tmdbId || '').trim();
  if (/^\d+$/.test(tmdb) && tmdb !== '0') {
    return `${params.kind}:tmdb:${tmdb}`;
  }
  const cleanName = String(params.name || '')
    .toLowerCase()
    .replace(/\b(?:4k|uhd|fhd|hd|1080p|720p|hevc|dual|multi|dublaj|altyazili|altyazi|tr)\b/gi, '')
    .replace(/[^a-z0-9ğüşıöç]/gi, '')
    .slice(0, 48);
  const yr = String(params.year || '').slice(0, 4);
  return `${params.kind}:t:${cleanName}:${yr}`;
}

export function getNightBadgeVisualClasses(tier: NeIzlesemNightTier): string {
  if (tier === 'intense') {
    return 'border-rose-400/85 bg-rose-950/95 text-rose-100 hover:border-rose-300 hover:bg-rose-900/95';
  }
  if (tier === 'explicit_scene') {
    return 'border-fuchsia-400/80 bg-fuchsia-950/95 text-fuchsia-100 hover:border-fuchsia-300 hover:bg-fuchsia-900/95';
  }
  return 'border-amber-400/80 bg-amber-950/95 text-amber-100 hover:border-amber-300 hover:bg-amber-900/95';
}

export async function fetchVodNightBadgesBatchClient(
  candidates: VodNightBatchCandidate[],
): Promise<Record<string, VodNightBadgeInfo | null>> {
  if (candidates.length === 0) return {};
  const customTmdb = getSavedCustomTmdbApiKey();

  try {
    const res = await fetch('/api/cinema?action=night_badges_batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tmdbKey: customTmdb,
        items: candidates.slice(0, 16),
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      badges?: Record<string, VodNightBadgeInfo | null>;
    };
    const out = data?.ok && data.badges && typeof data.badges === 'object' ? data.badges : {};
    for (const c of candidates) {
      const val = Object.prototype.hasOwnProperty.call(out, c.lookupKey)
        ? out[c.lookupKey] ?? null
        : null;
      secretVodRuntimeCache.nightBadgesByKey.set(c.lookupKey, val);
    }
    return out;
  } catch {
    return {};
  }
}

// 1. Sunucu Havuzundaki Tum Aktif Xtream / STB Portal / M3U Sunucularindan Gizli (+18 / Adult) VOD Filmleri Tarar:
export async function scanIptvPoolForSecretAdultVods(
  allServers: IptvServerEntry[],
  options?: {
    maxServers?: number;
    onProgress?: (scannedServers: number, totalServers: number, foundCount: number) => void;
  },
): Promise<{
  items: SecretServerVodCandidate[];
  matchedServerCount: number;
  scannedServerCount: number;
}> {
  const maxServers = options?.maxServers ?? 18;
  const activeServers = sortIptvServersByQuality(
    allServers.filter(
      (s) => s.health?.active !== false && !isServerConfirmedLocked(s.health),
    ),
  ).slice(0, maxServers);

  const collected: SecretServerVodCandidate[] = [];
  const seenStreams = new Set<string>();
  let scanned = 0;
  let matchedServerCount = 0;
  let cursor = 0;
  const CONCURRENCY = 3;

  const pushCandidate = (
    item: IptvCatalogItem & {
      cast?: string;
      director?: string;
      tmdbId?: string;
    },
    srv: IptvServerEntry,
    folderTitle: string,
  ) => {
    if (!item.streamUrl || isFakeSeparatorItemTitle(item.name)) return false;
    const dedupKey = item.streamUrl.trim();
    if (seenStreams.has(dedupKey)) return false;
    seenStreams.add(dedupKey);

    const cleanSrvName = formatCleanIptvServerDisplay(srv).cleanTitle || srv.name;
    collected.push({
      uid: `${srv.id}::${item.id}`,
      rawVodId: item.id,
      name: item.name,
      poster: item.poster || '',
      year: item.year || '',
      rating: item.rating || '',
      ext: item.ext || 'mp4',
      streamUrl: item.streamUrl,
      fallbackTsUrl: item.fallbackTsUrl,
      groupName: folderTitle || item.group || '+18 VOD',
      serverId: srv.id,
      serverName: cleanSrvName,
      inlinePlot: item.plot,
      inlineGenre: item.genre,
      inlineCast: item.cast,
      inlineDirector: item.director,
      inlineTmdbId: item.tmdbId,
    });
    return true;
  };

  const worker = async () => {
    while (cursor < activeServers.length) {
      const idx = cursor;
      cursor += 1;
      const srv = activeServers[idx];
      let addedFromThisServer = 0;

      try {
        if (isApiCatalogIptvServer(srv)) {
          const catRes = await fetchXtreamCategories(srv, 'vod');
          if (catRes.ok && catRes.categories.length > 0) {
            const adultFolders = catRes.categories
              .filter((c) => isExplicitAdultFolderName(c.name))
              .slice(0, 4);

            for (const folder of adultFolders) {
              const itemsRes = await fetchXtreamCategoryItems(srv, 'vod', folder.id, {
                offset: 0,
                limit: 180,
              });
              if (itemsRes.ok && itemsRes.items.length > 0) {
                for (const it of itemsRes.items) {
                  if (pushCandidate(it, srv, folder.name)) {
                    addedFromThisServer += 1;
                  }
                }
              }
            }
          }
        } else {
          let rawM3u = srv.localM3uContent || '';
          if (!rawM3u && srv.m3uUrl) {
            const remote = await fetchRemoteRawM3uText(srv.m3uUrl);
            if (remote.ok) rawM3u = remote.content;
          }
          if (rawM3u) {
            const parsed = parseRawM3uToFoldersAndItems(rawM3u);
            for (const it of parsed.allItems) {
              if (it.kind === 'vod' && isExplicitAdultCatalogItem(it)) {
                if (pushCandidate(it, srv, it.group || '+18 M3U')) {
                  addedFromThisServer += 1;
                }
              }
            }
          }
        }
      } catch {
        // Ignore single server timeout
      }

      if (addedFromThisServer > 0) {
        matchedServerCount += 1;
      }
      scanned += 1;
      options?.onProgress?.(scanned, activeServers.length, collected.length);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, activeServers.length) }, () => worker()),
  );

  return {
    items: collected,
    matchedServerCount,
    scannedServerCount: scanned,
  };
}

// 2. Secilen Bir IPTV Gizli VOD Filminin Konusunu, Oyuncularini ve Icerik Etiketlerini (Xtream vod_info + TMDB Adult + Turkce Ceviri) Ceker:
const describeCache = new Map<string, SecretVodContentMeta>();

export async function fetchSecretVodFullDescription(
  item: SecretServerVodCandidate,
  owningServer?: IptvServerEntry | null,
): Promise<SecretVodContentMeta> {
  const cacheKey = `${item.serverId}::${item.rawVodId}::${item.name}`;
  const cached = describeCache.get(cacheKey);
  if (cached) return cached;

  let serverPlot = item.inlinePlot || '';
  let serverCast = item.inlineCast || '';
  let serverDirector = item.inlineDirector || '';
  let serverGenre = item.inlineGenre || '';
  let serverDuration = '';
  let serverYear = item.year || '';
  let serverRating = item.rating || '';
  let serverTmdbId = item.inlineTmdbId || '';
  let serverPoster = item.poster || '';
  let serverBackdrop = '';

  // Xtream sunucusuysa once sunucunun kendi icindeki get_vod_info detayini cek (cok hizli ve direkt!)
  if (
    owningServer &&
    owningServer.kind === 'xtream' &&
    owningServer.host &&
    owningServer.username &&
    owningServer.password &&
    item.rawVodId.startsWith('vod:')
  ) {
    try {
      const qs = new URLSearchParams({
        action: 'vod_info',
        host: owningServer.host,
        username: owningServer.username,
        password: owningServer.password,
        vodId: item.rawVodId,
      });
      const res = await fetch(`/api/iptv?${qs.toString()}`);
      const data = (await res.json()) as {
        ok?: boolean;
        info?: {
          plot?: string;
          cast?: string;
          director?: string;
          genre?: string;
          duration?: string;
          year?: string;
          rating?: string;
          tmdbId?: string;
          poster?: string;
          backdrop?: string;
        };
      };
      if (data?.ok && data.info) {
        if (data.info.plot) serverPlot = data.info.plot;
        if (data.info.cast) serverCast = data.info.cast;
        if (data.info.director) serverDirector = data.info.director;
        if (data.info.genre) serverGenre = data.info.genre;
        if (data.info.duration) serverDuration = data.info.duration;
        if (data.info.year && !serverYear) serverYear = data.info.year;
        if (data.info.rating && !serverRating) serverRating = data.info.rating;
        if (data.info.tmdbId && !serverTmdbId) serverTmdbId = data.info.tmdbId;
        if (data.info.poster && !serverPoster) serverPoster = data.info.poster;
        if (data.info.backdrop) serverBackdrop = data.info.backdrop;
      }
    } catch {
      // Fall through to cinema secret_describe
    }
  }

  // Ardindan /api/cinema?action=secret_describe ile TMDB include_adult=true + Turkce konu cevirisi + etiket analizi yap!
  try {
    const customTmdb = getSavedCustomTmdbApiKey();
    const qs = new URLSearchParams({
      action: 'secret_describe',
      title: item.name,
      ...(serverYear ? { year: serverYear } : {}),
      ...(serverTmdbId ? { tmdbId: serverTmdbId } : {}),
      ...(serverPlot ? { plot: serverPlot } : {}),
      ...(serverGenre ? { genre: serverGenre } : {}),
      ...(serverCast ? { cast: serverCast } : {}),
      ...(serverDirector ? { director: serverDirector } : {}),
      ...(serverDuration ? { runtime: serverDuration } : {}),
      ...(item.groupName ? { group: item.groupName } : {}),
      ...(customTmdb ? { tmdbKey: customTmdb } : {}),
    });

    const res = await fetch(`/api/cinema?${qs.toString()}`);
    const data = (await res.json()) as { ok?: boolean; meta?: SecretVodContentMeta };
    if (data?.ok && data.meta) {
      const mergedMeta: SecretVodContentMeta = {
        ...data.meta,
        poster: data.meta.poster || serverPoster,
        backdrop: data.meta.backdrop || serverBackdrop,
        rating: data.meta.rating || serverRating,
        year: data.meta.year || serverYear,
      };
      describeCache.set(cacheKey, mergedMeta);
      return mergedMeta;
    }
  } catch {
    // Fallback below
  }

  const fallbackMeta: SecretVodContentMeta = {
    title: item.name,
    year: serverYear,
    rating: serverRating,
    runtime: serverDuration,
    genres: serverGenre ? [serverGenre] : [],
    poster: serverPoster,
    backdrop: serverBackdrop,
    cast: serverCast,
    director: serverDirector,
    overview:
      serverPlot ||
      `"${item.groupName}" klasorunde yer alan yetiskin (+18) VOD yapim (${item.serverName}).`,
    contentTags: ['🔞 +18 Yetiskin Yapim'],
  };
  describeCache.set(cacheKey, fallbackMeta);
  return fallbackMeta;
}

// 3. Ne Izlesem Tarzi TMDB Gizli Gece Modu "🔥 Gece Seckisi" Kesif Akisi:
export async function fetchSecretNightDiscoverFeed(params: {
  page: number;
}): Promise<{
  items: SecretDiscoverMovieItem[];
  totalPages: number;
  via: string;
}> {
  const customTmdb = getSavedCustomTmdbApiKey();
  const qs = new URLSearchParams({
    action: 'secret_discover',
    flavor: 'all',
    page: String(params.page),
    ...(customTmdb ? { tmdbKey: customTmdb } : {}),
  });

  try {
    const res = await fetch(`/api/cinema?${qs.toString()}`);
    const data = (await res.json()) as {
      ok?: boolean;
      items?: SecretDiscoverMovieItem[];
      totalPages?: number;
      via?: string;
    };
    if (data?.ok && Array.isArray(data.items)) {
      return {
        items: data.items,
        totalPages: data.totalPages ?? 1,
        via: data.via || 'tmdb-adult',
      };
    }
  } catch {
    // Ignore network errors
  }

  return { items: [], totalPages: 1, via: 'none' };
}

// 4. Kesfedilen Bir Gizli Gece Filminin Aktif IPTV Sunucu Havuzundaki Oynatilabilir VODarsiligini Bulur:
export async function findPlayableIptvStreamsForSecretMovie(
  movie: Pick<SecretDiscoverMovieItem, 'title' | 'originalTitle' | 'year'>,
  allServers: IptvServerEntry[],
): Promise<SecretServerVodCandidate[]> {
  const playableServers = sortIptvServersByQuality(
    allServers.filter(
      (s) => s.health?.active !== false && !isServerConfirmedLocked(s.health),
    ),
  ).slice(0, 14);

  const queries = Array.from(
    new Set(
      [movie.title, movie.originalTitle || '']
        .map((q) => q.trim())
        .filter((q) => q.length >= 2),
    ),
  );
  if (queries.length === 0 || playableServers.length === 0) return [];

  const matches: SecretServerVodCandidate[] = [];
  const seenUrls = new Set<string>();
  let cursor = 0;
  const CONCURRENCY = 4;

  const worker = async () => {
    while (cursor < playableServers.length) {
      const idx = cursor;
      cursor += 1;
      const srv = playableServers[idx];
      const srvTitle = formatCleanIptvServerDisplay(srv).cleanTitle || srv.name;

      for (const q of queries) {
        const res = await searchSingleIptvServer(srv, q, 'vod');
        if (!res.ok || res.items.length === 0) continue;

        for (const cand of res.items) {
          if (cand.kind !== 'vod' || !cand.streamUrl) continue;
          if (seenUrls.has(cand.streamUrl)) continue;
          seenUrls.add(cand.streamUrl);
          matches.push({
            uid: `${srv.id}::${cand.id}`,
            rawVodId: cand.id,
            name: cand.name,
            poster: cand.poster || '',
            year: cand.year || '',
            rating: cand.rating || '',
            ext: cand.ext || 'mp4',
            streamUrl: cand.streamUrl,
            fallbackTsUrl: cand.fallbackTsUrl,
            groupName: cand.group || 'VOD',
            serverId: srv.id,
            serverName: srvTitle,
            inlinePlot: cand.plot,
            inlineGenre: cand.genre,
          });
        }
        if (matches.some((m) => m.serverId === srv.id)) break;
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, playableServers.length) }, () => worker()),
  );

  return matches.slice(0, 12);
}
