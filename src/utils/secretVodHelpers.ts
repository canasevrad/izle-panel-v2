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
import { idbGetJson, idbSetJson } from './nightVaultIdb';

// Yerel anahtar isimleri tamamen masum ve gizlidir ("night-filter"); hicbir yerde acik metin birakmaz!
const SECRET_NIGHT_PIN_HASH_KEY = 'stream-hub-night-filter-guard-v1';
const SECRET_NIGHT_SAVED_VODS_KEY = 'stream-hub-night-filter-items-v1';
const SECRET_NIGHT_SCAN_CACHE_KEY = 'stream-hub-night-filter-pool-cache-v1';
const LEGACY_NIGHT_BADGE_MEMORY_KEY = 'stream-hub-night-filter-badge-mem-v6';
const FASTBOOT_NIGHT_BADGE_PREVIEW_KEY = 'stream-hub-night-fastboot-v1';
const IDB_NIGHT_BADGE_MEMORY_KEY = 'night-badge-memory-v7';
const IDB_SECRET_POOL_CACHE_KEY = 'secret-adult-pool-cache-v2';

export const MAX_CLOUD_NIGHT_MEMORY_ENTRIES = 50_000;
const MAX_LOCAL_POSITIVE_NIGHT_RECORDS = 75_000;
const MAX_LOCAL_CLEAN_NIGHT_RECORDS = 175_000;
const SECRET_NIGHT_PROGRESS_KEY = 'stream-hub-night-filter-prog-v1';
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
  originalTitle?: string;
  tmdbId?: string;
  year: string;
  rating: string;
};

export type StoredVodNightMemoryRecord = {
  id: string;
  kind: 'vod' | 'series';
  tier: NeIzlesemNightTier | 'clean';
  badge: string;
  ageRating: string;
  shieldTags: string[];
  overviewTr: string;
  title: string;
  originalTitle?: string;
  tmdbId?: string;
  year: string;
  rating: string;
  aliasNorms: string[];
  updatedAt: number;
};

export type CompactCloudNightBadgeEntry = {
  k: 'v' | 's';
  tr: NeIzlesemNightTier;
  ti: string;
  ot?: string;
  tm?: string;
  yr?: string;
  ar?: string;
  ra?: string;
  st?: string[];
  ov?: string;
  ts: number;
};

export type VodNightBatchCandidate = {
  lookupKey: string;
  title: string;
  year?: string;
  kind: 'vod' | 'series';
  tmdbId?: string;
  poster?: string;
  group?: string;
  plot?: string;
  cast?: string;
  director?: string;
  isAdult?: boolean;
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

// IPTV sunucularindaki +18 / Adult / Erotik / XXX / Yetiskin klasorlerini (Turkce İ/Ş harf katlamali ve +18 sinir hatasiz!) yakalayan desen:
const EXPLICIT_ADULT_PLUS18_TOKEN_RE = /(?:^|[^a-z0-9])(?:\+\s*18|18\s*\+)(?:$|[^a-z0-9])/i;
const EXPLICIT_ADULT_FOLDER_WORDS_RE =
  /\b(?:adult|adults|xxx|erotik|erotic|erotica|nsfw|porn|porno|for\s*adults|yetiskin|yetiskinler|onlyfans|playboy|penthouse|brazzers|dorcel|vixen|tushy|blacked|vivid|bangbros|naughty\s*america|reality\s*kings|evil\s*angel|jav|hentai)\b/i;
const EXPLICIT_ADULT_ITEM_TITLE_WORDS_RE =
  /\b(?:xxx|porn|porno|onlyfans|brazzers|dorcel|vixen|tushy|blacked|bangbros|naughty\s*america|reality\s*kings|evil\s*angel|jav\s*uncensored)\b/i;

function foldAdultCheckAscii(raw: string): string {
  return String(raw || '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function isExplicitAdultFolderName(folderName: string): boolean {
  const folded = foldAdultCheckAscii(folderName).trim();
  if (!folded) return false;
  return (
    EXPLICIT_ADULT_PLUS18_TOKEN_RE.test(folded) || EXPLICIT_ADULT_FOLDER_WORDS_RE.test(folded)
  );
}

export function isExplicitAdultCatalogItem(
  item: Pick<IptvCatalogItem, 'name' | 'group'> & { isAdult?: boolean },
): boolean {
  if (item.isAdult) return true;
  if (isExplicitAdultFolderName(item.group || '')) return true;
  const foldedTitle = foldAdultCheckAscii(item.name || '').trim();
  if (!foldedTitle) return false;
  return (
    EXPLICIT_ADULT_PLUS18_TOKEN_RE.test(foldedTitle) ||
    EXPLICIT_ADULT_ITEM_TITLE_WORDS_RE.test(foldedTitle)
  );
}

function isLegacySyntheticAdultFolderRecord(rec: {
  shieldTags?: string[];
  overviewTr?: string;
}): boolean {
  if (Array.isArray(rec.shieldTags) && rec.shieldTags.includes('Yetiskin (+18) Yapim')) {
    return true;
  }
  const ov = String(rec.overviewTr || '');
  return ov.includes('koleksiyonunda yer alan yetiskin (+18) yapim');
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
  const fullPayload: CachedSecretVodPoolSnapshot = {
    items: items.slice(0, 2500),
    matchedServerCount,
    scannedAt: Date.now(),
  };
  void idbSetJson(IDB_SECRET_POOL_CACHE_KEY, fullPayload);
  try {
    const lightPayload: CachedSecretVodPoolSnapshot = {
      items: items.slice(0, 80),
      matchedServerCount,
      scannedAt: fullPayload.scannedAt,
    };
    const jsonText = JSON.stringify(lightPayload);
    const bytes = new TextEncoder().encode(jsonText);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    localStorage.setItem(SECRET_NIGHT_SCAN_CACHE_KEY, btoa(binary));
  } catch {
    try {
      localStorage.removeItem(SECRET_NIGHT_SCAN_CACHE_KEY);
    } catch {
      // Ignore
    }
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

const secretSessionUnlockListeners = new Set<(unlocked: boolean) => void>();

function emitSecretSessionUnlockedChange(unlocked: boolean): void {
  for (const fn of secretSessionUnlockListeners) {
    try {
      fn(unlocked);
    } catch {
      // Ignore listener errors
    }
  }
}

export function subscribeSecretSessionUnlocked(
  listener: (unlocked: boolean) => void,
): () => void {
  secretSessionUnlockListeners.add(listener);
  return () => {
    secretSessionUnlockListeners.delete(listener);
  };
}

export function lockSecretVodRuntimeSession(): void {
  const wasUnlocked = secretVodRuntimeCache.isUnlocked;
  secretVodRuntimeCache.isUnlocked = false;
  secretVodRuntimeCache.isModalOpen = false;
  secretVodRuntimeCache.spotlightCandidate = null;
  secretVodRuntimeCache.spotlightMeta = null;
  secretVodRuntimeCache.spotlightHistory = [];
  secretVodRuntimeCache.discoverItems = [];
  secretVodRuntimeCache.selectedDiscoverMovie = null;
  secretVodRuntimeCache.matchedDiscoverStreams = [];
  secretVodRuntimeCache.seenRandomUids.clear();
  if (wasUnlocked || secretSessionUnlockListeners.size > 0) {
    emitSecretSessionUnlockedChange(false);
  }
}

export function setSecretVodRuntimeUnlocked(next: boolean): void {
  if (!next) {
    lockSecretVodRuntimeSession();
    return;
  }
  const changed = !secretVodRuntimeCache.isUnlocked;
  secretVodRuntimeCache.isUnlocked = true;
  ensureNightBadgeMemoryHydrated();
  if (changed || secretSessionUnlockListeners.size > 0) {
    emitSecretSessionUnlockedChange(true);
  }
}

function foldVodTitleAscii(raw: string): string {
  return String(raw || '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

// Ortak dil/kalite/kategori kelimelerinin ASLA tek basina film takma adi (alias) olup
// farkli filmlerin gece etiketini ezmesini onleyen kati koruma listesi:
const FORBIDDEN_GENERIC_VOD_ALIAS_NORMS = new Set([
  'tr',
  'en',
  'de',
  'fr',
  'it',
  'es',
  'kr',
  'jp',
  'ph',
  'tl',
  'turkce',
  'turkcedublaj',
  'turkcealtyazi',
  'turkcealtyazili',
  'trdublaj',
  'traltyazi',
  'traltyazili',
  'dublaj',
  'altyazi',
  'altyazili',
  'dual',
  'multi',
  'orijinal',
  'orjinal',
  'original',
  'yabanci',
  'yabancifilm',
  'yabancidizi',
  'yerli',
  'yerlifilm',
  'yerlidizi',
  'film',
  'filmi',
  'filmler',
  'sinema',
  'movie',
  'movies',
  'vod',
  'dizi',
  'series',
  'uncut',
  'unrated',
  'sansursuz',
  'extended',
  'directorscut',
  'remastered',
  'finalcut',
  'specialedition',
  'part1',
  'part2',
  'part3',
  'part4',
  'partone',
  'parttwo',
  'partthree',
  'vol1',
  'vol2',
  'volume1',
  'volume2',
  'chapter1',
  'chapter2',
  'bolum1',
  'bolum2',
  'sezon1',
  'sezon2',
  '4k',
  'uhd',
  'fhd',
  'hd',
  'sd',
  '1080p',
  '720p',
  '2160p',
  'hevc',
  'x264',
  'x265',
  'bluray',
  'webdl',
  'webrip',
  'netflix',
  'disney',
  'amazon',
  'prime',
  'mubi',
  'exxen',
  'blutv',
  'gain',
  'tod',
  'tabii',
  'vivamax',
  'vmx',
  'adult',
  'erotik',
  'erotic',
]);

export function extractVodTitleAliasesAndYear(rawName: string, explicitYear?: string): {
  cleanTitle: string;
  year: string;
  normAliases: string[];
  rawAliases: string[];
} {
  let s = String(rawName || '').trim();
  if (!s) return { cleanTitle: '', year: explicitYear || '', normAliases: [], rawAliases: [] };

  if (!s.includes(' ') && (s.match(/\./g) || []).length >= 2) {
    s = s.replace(/\./g, ' ');
  }

  const yrMatch = s.match(/(?:\(|\[|\b)(19\d{2}|20\d{2})(?:\)|\]|\b)/);
  const year = (explicitYear || (yrMatch ? yrMatch[1] : '') || '').slice(0, 4);

  s = s.replace(/^[\s|┃\[({★☆➤►•\-_:]+/, '');
  s = s.replace(/^\d{1,4}\s*[.\-:|]\s+(?=[A-Za-zÇĞİÖŞÜçğıöşü])/, '');
  s = s.replace(
    /^(?:(?:TR|EN|DE|FR|IT|ES|KR|JP|PH|TL|US|UK|VIP|VOD|FILM|FİLM|SINEMA|SİNEMA|DIZI|DİZİ|YERLI|YERLİ|YABANCI|YABANCİ|YERLI\s*FILM|YERLİ\s*FİLM|YABANCI\s*FILM|YABANCI\s*FİLM|NETFLIX|DISNEY\+?|EXXEN|BLUTV|GAIN|MUBI|AMAZON|PRIME|APPLE|HBO|MAX|TOD|TABII|VIVAMAX|VMX)\s*[:|\-–•┃\]>]+\s*)+/i,
    '',
  );
  s = s.replace(
    /\[[^\]]*(?:4K|UHD|FHD|HD|SD|HEVC|1080P|720P|TR|TURKCE|TÜRKÇE|DUAL|MULTI|ALTYAZ|DUBLAJ|ORIJINAL|ORİJİNAL|UNCUT|UNRATED|SANSURSUZ|SANSÜRSÜZ|EXTENDED|18\+|\+18|XXX|VIP)[^\]]*\]/gi,
    ' ',
  );
  s = s.replace(
    /\([^)]*(?:4K|UHD|FHD|HD|SD|HEVC|1080P|720P|TR|TURKCE|TÜRKÇE|DUAL|MULTI|ALTYAZ|DUBLAJ|ORIJINAL|ORİJİNAL|UNCUT|UNRATED|SANSURSUZ|SANSÜRSÜZ|EXTENDED|18\+|\+18|XXX|VIP)[^)]*\)/gi,
    ' ',
  );
  if (year) {
    s = s.replace(new RegExp(`[\\[(]?\\b${year}\\b[\\])]?`, 'g'), ' ');
  }
  s = s.replace(
    /\b(?:4K|UHD|2160p|1080p|FHD|720p|480p|HD|SD|HEVC|H\.?265|H\.?264|x264|x265|WEB-DL|WEBRip|BluRay|BRRip|HDRip|DVDRip|DUAL|MULTI|TURKCE\s*ALTYAZILI|TÜRKÇE\s*ALTYAZILI|TURKCE\s*ALTYAZI|TÜRKÇE\s*ALTYAZI|TR\s*ALTYAZILI|TR\s*ALTYAZI|TURKCE\s*DUBLAJ|TÜRKÇE\s*DUBLAJ|TR\s*DUBLAJ|ALTYAZILI|DUBLAJ|ALTYAZI|SANSURSUZ|SANSÜRSÜZ|UNCUT|UNRATED|EXTENDED\s*CUT|DIRECTOR'?S\s*CUT)\b/gi,
    ' ',
  );
  // Sondaki yetim "- Turkce", "- Orijinal", "- Yabanci Film" kuyruklarini tire bolunmesinden ONCE temizle!
  s = s.replace(
    /\s*[-–/|:]\s*(?:TURKCE|TÜRKÇE|TR|ORIJINAL|ORİJİNAL|ORIGINAL|YABANCI\s*FILM|YABANCI\s*FİLM|YERLI\s*FILM|YERLİ\s*FİLM|SINEMA|SİNEMA)\s*$/gi,
    '',
  );
  s = s.replace(/^[\s|•\-–:]+|[\s|•\-–:]+$/g, '').replace(/\s+/g, ' ').trim();

  const cleanTitle = s || String(rawName || '').trim();
  const rawAliases: string[] = [cleanTitle];

  // Sadece gercek cift dilli ayraclar (" / ", " | ") veya yan parca genel/part kelimesi degilse (" - ") bol:
  if (/\s+[/|┃]\s+/.test(cleanTitle) || /\s+[-–]\s+/.test(cleanTitle)) {
    const parts = cleanTitle
      .split(/\s+[-–/|┃]\s+/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 3);
    if (parts.length === 2) {
      for (const p of parts) {
        const pNorm = foldVodTitleAscii(p).replace(/[^a-z0-9]+/g, '');
        if (
          pNorm.length >= 3 &&
          !FORBIDDEN_GENERIC_VOD_ALIAS_NORMS.has(pNorm) &&
          !/^(?:part|vol|volume|chapter|bolum|sezon|episode|ep)(?:\d+|one|two|three|four|i|ii|iii|iv)$/i.test(
            pNorm,
          )
        ) {
          rawAliases.push(p);
        }
      }
    }
  }

  const fullNorm = foldVodTitleAscii(cleanTitle).replace(/[^a-z0-9]+/g, '');
  const normSet = new Set<string>();
  if (fullNorm.length >= 2) {
    normSet.add(fullNorm);
  }
  for (const cand of rawAliases.slice(1)) {
    const folded = foldVodTitleAscii(cand).replace(/[^a-z0-9]+/g, '');
    if (folded.length >= 3 && !FORBIDDEN_GENERIC_VOD_ALIAS_NORMS.has(folded)) {
      normSet.add(folded);
    }
  }

  return {
    cleanTitle,
    year,
    normAliases: Array.from(normSet),
    rawAliases: Array.from(new Set(rawAliases.filter((a) => a.length >= 2))),
  };
}

export function buildVodNightLookupKey(params: {
  kind: 'vod' | 'series';
  name: string;
  year?: string;
  tmdbId?: string;
}): string {
  const extracted = extractVodTitleAliasesAndYear(params.name, params.year);
  const unicodeNorm = foldVodTitleAscii(params.name)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
  const primaryNorm = extracted.normAliases[0] || unicodeNorm || 'item';
  return `${params.kind}:t:${primaryNorm.slice(0, 64)}:${extracted.year}`;
}

function tierToBadgeText(tier: NeIzlesemNightTier): string {
  if (tier === 'intense') return '🔞 Yogun Erotizm';
  if (tier === 'explicit_scene') return '💋 Acik Sahne';
  return '🔥 Cazibeli';
}

let nightMemoryLoadedOnce = false;
let nightMemoryIdbHydrated = false;
let persistNightTimerId: number | null = null;
const nightMemoryListeners = new Set<() => void>();
const nightMemoryRecordsById = new Map<string, StoredVodNightMemoryRecord>();
const nightMemoryIndexByToken = new Map<string, StoredVodNightMemoryRecord>();

function emitNightMemoryHydrated(): void {
  for (const fn of nightMemoryListeners) {
    try {
      fn();
    } catch {
      // Ignore listener errors
    }
  }
}

export function subscribeNightBadgeMemoryHydrated(listener: () => void): () => void {
  nightMemoryListeners.add(listener);
  return () => {
    nightMemoryListeners.delete(listener);
  };
}

function indexSingleNightRecordInRam(rec: StoredVodNightMemoryRecord): void {
  if (isLegacySyntheticAdultFolderRecord(rec)) {
    return;
  }
  const k = rec.kind;
  const isPositive = rec.tier !== 'clean';

  // KATI MONOTONIK KILIT: Daha once pozitif (🔥/💋/🔞) etiket almis HICBIR kayit 'clean' ile EZILEMEZ / SOKULEMEZ!
  const prevById = nightMemoryRecordsById.get(rec.id);
  if (prevById && prevById.tier !== 'clean' && !isPositive) {
    return;
  }
  nightMemoryRecordsById.set(rec.id, rec);

  if (rec.tmdbId && /^\d+$/.test(rec.tmdbId) && rec.tmdbId !== '0') {
    const tmdbKey = `${k}:tmdb:${rec.tmdbId}`;
    const prevTmdb = nightMemoryIndexByToken.get(tmdbKey);
    if (!prevTmdb || isPositive || prevTmdb.tier === 'clean') {
      nightMemoryIndexByToken.set(tmdbKey, rec);
    }
  }

  // 'clean' kayitlari YALNIZCA kendi tam ana baslik+yil anahtarina yaz (parcali alt basliklara veya yilsiz bare anahtara dagitma ki baska filmi veya homonimi ASLA silmesin!)
  if (!isPositive) {
    const primaryExt = extractVodTitleAliasesAndYear(rec.title, rec.year);
    const primaryNorm = primaryExt.normAliases[0] || (rec.aliasNorms && rec.aliasNorms[0]) || '';
    if (primaryNorm && primaryNorm.length >= 2 && !FORBIDDEN_GENERIC_VOD_ALIAS_NORMS.has(primaryNorm)) {
      if (rec.year) {
        const nyKey = `${k}:ny:${primaryNorm}:${rec.year}`;
        const prevNy = nightMemoryIndexByToken.get(nyKey);
        if (!prevNy || prevNy.tier === 'clean') {
          nightMemoryIndexByToken.set(nyKey, rec);
        }
      }
    }
    return;
  }

  const allTitleVariants = [rec.title, rec.originalTitle || ''].filter(Boolean);
  const norms = new Set<string>(rec.aliasNorms || []);
  for (const t of allTitleVariants) {
    const ext = extractVodTitleAliasesAndYear(t, rec.year);
    for (const n of ext.normAliases) norms.add(n);
  }

  for (const n of norms) {
    if (n.length < 2 || FORBIDDEN_GENERIC_VOD_ALIAS_NORMS.has(n)) continue;
    if (rec.year) {
      nightMemoryIndexByToken.set(`${k}:ny:${n}:${rec.year}`, rec);
    }
    nightMemoryIndexByToken.set(`${k}:n:${n}`, rec);
  }
}

function flushNightMemoryToStorageNow(): void {
  if (typeof window === 'undefined') return;
  const positives: StoredVodNightMemoryRecord[] = [];
  const cleans: StoredVodNightMemoryRecord[] = [];

  for (const rec of nightMemoryRecordsById.values()) {
    if (isLegacySyntheticAdultFolderRecord(rec)) continue;
    if (rec.tier !== 'clean') positives.push(rec);
    else cleans.push(rec);
  }

  positives.sort((a, b) => b.updatedAt - a.updatedAt);
  cleans.sort((a, b) => b.updatedAt - a.updatedAt);

  const boundedForIdb = [
    ...positives.slice(0, MAX_LOCAL_POSITIVE_NIGHT_RECORDS),
    ...cleans.slice(0, MAX_LOCAL_CLEAN_NIGHT_RECORDS),
  ];

  void idbSetJson(IDB_NIGHT_BADGE_MEMORY_KEY, boundedForIdb);

  try {
    localStorage.removeItem(LEGACY_NIGHT_BADGE_MEMORY_KEY);
    const previewSlice = positives.slice(0, 900);
    localStorage.setItem(FASTBOOT_NIGHT_BADGE_PREVIEW_KEY, JSON.stringify(previewSlice));
  } catch {
    try {
      localStorage.removeItem(FASTBOOT_NIGHT_BADGE_PREVIEW_KEY);
    } catch {
      // Ignore
    }
  }
}

function persistNightMemoryToLocalStorage(): void {
  if (typeof window === 'undefined') return;
  if (persistNightTimerId !== null) {
    window.clearTimeout(persistNightTimerId);
  }
  persistNightTimerId = window.setTimeout(() => {
    persistNightTimerId = null;
    flushNightMemoryToStorageNow();
  }, 420);
}

export function ensureNightBadgeMemoryHydrated(): void {
  if (nightMemoryLoadedOnce || typeof window === 'undefined') return;
  nightMemoryLoadedOnce = true;

  let migratedFromLegacyLocalStorage = false;

  try {
    const fastRaw = localStorage.getItem(FASTBOOT_NIGHT_BADGE_PREVIEW_KEY);
    if (fastRaw) {
      const fastParsed: unknown = JSON.parse(fastRaw);
      if (Array.isArray(fastParsed)) {
        for (const raw of fastParsed) {
          if (
            raw &&
            typeof raw === 'object' &&
            typeof (raw as StoredVodNightMemoryRecord).id === 'string'
          ) {
            indexSingleNightRecordInRam(raw as StoredVodNightMemoryRecord);
          }
        }
      }
    }
  } catch {
    // Ignore
  }

  try {
    const legacyEncoded = localStorage.getItem(LEGACY_NIGHT_BADGE_MEMORY_KEY);
    if (legacyEncoded) {
      const binary = atob(legacyEncoded);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
      if (Array.isArray(parsed)) {
        for (const raw of parsed) {
          if (
            raw &&
            typeof raw === 'object' &&
            typeof (raw as StoredVodNightMemoryRecord).id === 'string'
          ) {
            indexSingleNightRecordInRam(raw as StoredVodNightMemoryRecord);
            migratedFromLegacyLocalStorage = true;
          }
        }
      }
      localStorage.removeItem(LEGACY_NIGHT_BADGE_MEMORY_KEY);
    }
  } catch {
    try {
      localStorage.removeItem(LEGACY_NIGHT_BADGE_MEMORY_KEY);
    } catch {
      // Ignore
    }
  }

  if (!nightMemoryIdbHydrated) {
    void idbGetJson<StoredVodNightMemoryRecord[]>(IDB_NIGHT_BADGE_MEMORY_KEY).then((idbList) => {
      nightMemoryIdbHydrated = true;
      let addedCount = 0;
      if (Array.isArray(idbList)) {
        for (const rec of idbList) {
          if (rec && typeof rec === 'object' && typeof rec.id === 'string') {
            const prevSize = nightMemoryRecordsById.size;
            indexSingleNightRecordInRam(rec);
            if (nightMemoryRecordsById.size > prevSize || rec.tier !== 'clean') {
              addedCount += 1;
            }
          }
        }
      }
      if (migratedFromLegacyLocalStorage) {
        flushNightMemoryToStorageNow();
      }
      if (addedCount > 0 || migratedFromLegacyLocalStorage) {
        emitNightMemoryHydrated();
      }
    });
  }
}

export function lookupVodNightMemoryStatus(params: {
  kind: 'vod' | 'series';
  name: string;
  year?: string;
  tmdbId?: string;
}): VodNightBadgeInfo | null | undefined {
  ensureNightBadgeMemoryHydrated();

  const k = params.kind;
  let matched: StoredVodNightMemoryRecord | undefined;

  // Oncelikle HER ZAMAN filmin kendi temizlenmis basligiyla ara (sunucudan gelen sahte/klon tmdbId farkli filmleri birbirine karistirmasin!)
  const ext = extractVodTitleAliasesAndYear(params.name, params.year);
  if (ext.year) {
    for (const n of ext.normAliases) {
      matched = nightMemoryIndexByToken.get(`${k}:ny:${n}:${ext.year}`);
      if (matched) break;
    }
  }

  if (!matched) {
    for (const n of ext.normAliases) {
      const cand = nightMemoryIndexByToken.get(`${k}:n:${n}`);
      if (cand) {
        if (ext.year && cand.year && ext.year !== cand.year) {
          continue;
        }
        matched = cand;
        break;
      }
    }
  }

  if (!matched) {
    const lKey = buildVodNightLookupKey(params);
    if (secretVodRuntimeCache.nightBadgesByKey.has(lKey)) {
      return secretVodRuntimeCache.nightBadgesByKey.get(lKey) ?? null;
    }
    return undefined;
  }

  if (matched.tier === 'clean') {
    return null;
  }

  return {
    tier: matched.tier,
    badge: matched.badge || tierToBadgeText(matched.tier),
    ageRating: matched.ageRating,
    shieldTags: matched.shieldTags,
    overviewTr: matched.overviewTr,
    title: matched.title,
    originalTitle: matched.originalTitle,
    tmdbId: matched.tmdbId,
    year: matched.year,
    rating: matched.rating,
  };
}

export function lookupKnownVodBilingualAliases(params: {
  name: string;
  year?: string;
  tmdbId?: string;
}): { titleTr: string; originalTitle: string; year: string; tmdbId: string } | null {
  ensureNightBadgeMemoryHydrated();
  const tmdb = (params.tmdbId || '').trim();
  let rec: StoredVodNightMemoryRecord | undefined;
  if (/^\d+$/.test(tmdb) && tmdb !== '0') {
    rec = nightMemoryIndexByToken.get(`vod:tmdb:${tmdb}`);
  }
  const ext = extractVodTitleAliasesAndYear(params.name, params.year);
  if (!rec) {
    for (const n of ext.normAliases) {
      rec =
        (ext.year ? nightMemoryIndexByToken.get(`vod:ny:${n}:${ext.year}`) : undefined) ??
        nightMemoryIndexByToken.get(`vod:n:${n}`);
      if (rec) break;
    }
  }
  if (!rec) return null;
  return {
    titleTr: rec.title || ext.cleanTitle,
    originalTitle: rec.originalTitle || '',
    year: rec.year || ext.year,
    tmdbId: rec.tmdbId || tmdb,
  };
}

export function exportNightMemoryForCloudVault(): CompactCloudNightBadgeEntry[] {
  ensureNightBadgeMemoryHydrated();
  const positive = Array.from(nightMemoryRecordsById.values())
    .filter(
      (r): r is StoredVodNightMemoryRecord & { tier: NeIzlesemNightTier } =>
        r.tier !== 'clean' && !isLegacySyntheticAdultFolderRecord(r),
    )
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_CLOUD_NIGHT_MEMORY_ENTRIES);

  return positive.map((r) => ({
    k: r.kind === 'series' ? 's' : 'v',
    tr: r.tier,
    ti: r.title,
    ...(r.originalTitle && r.originalTitle !== r.title ? { ot: r.originalTitle } : {}),
    ...(r.tmdbId ? { tm: r.tmdbId } : {}),
    ...(r.year ? { yr: r.year } : {}),
    ...(r.ageRating ? { ar: r.ageRating } : {}),
    ...(r.rating ? { ra: r.rating } : {}),
    ...(r.shieldTags && r.shieldTags.length > 0 ? { st: r.shieldTags.slice(0, 5) } : {}),
    ...(r.overviewTr ? { ov: r.overviewTr.slice(0, 320) } : {}),
    ts: r.updatedAt,
  }));
}

export function mergeCloudNightMemoryEntries(
  entries: ReadonlyArray<CompactCloudNightBadgeEntry> | undefined,
): boolean {
  if (!entries || entries.length === 0) return false;
  ensureNightBadgeMemoryHydrated();
  let addedOrUpdated = 0;

  for (const c of entries) {
    if (!c || !c.ti || (c.tr !== 'intense' && c.tr !== 'explicit_scene' && c.tr !== 'seductive')) {
      continue;
    }
    if (isLegacySyntheticAdultFolderRecord({ shieldTags: c.st, overviewTr: c.ov })) {
      continue;
    }
    const kind: 'vod' | 'series' = c.k === 's' ? 'series' : 'vod';
    const recId = c.tm
      ? `${kind}:tmdb:${c.tm}`
      : `${kind}:norm:${foldVodTitleAscii(c.ti).replace(/[^a-z0-9]+/g, '')}:${c.yr || ''}`;
    const existing = nightMemoryRecordsById.get(recId);
    if (existing && existing.updatedAt >= (c.ts || 0) && existing.tier !== 'clean') {
      continue;
    }

    const aliasSet = new Set<string>();
    for (const rawT of [c.ti, c.ot || '']) {
      if (!rawT) continue;
      for (const n of extractVodTitleAliasesAndYear(rawT, c.yr).normAliases) {
        aliasSet.add(n);
      }
    }

    const rec: StoredVodNightMemoryRecord = {
      id: recId,
      kind,
      tier: c.tr,
      badge: tierToBadgeText(c.tr),
      ageRating: c.ar || '',
      shieldTags: Array.isArray(c.st) ? c.st : [],
      overviewTr: c.ov || '',
      title: c.ti,
      ...(c.ot ? { originalTitle: c.ot } : {}),
      ...(c.tm ? { tmdbId: c.tm } : {}),
      year: c.yr || '',
      rating: c.ra || '',
      aliasNorms: Array.from(aliasSet),
      updatedAt: typeof c.ts === 'number' && c.ts > 0 ? c.ts : Date.now(),
    };
    indexSingleNightRecordInRam(rec);
    addedOrUpdated += 1;
  }

  if (addedOrUpdated > 0) {
    persistNightMemoryToLocalStorage();
    return true;
  }
  return false;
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

type RawServerBadgeEvalResponse = {
  tier: NeIzlesemNightTier | 'clean';
  badge: string;
  ageRating: string;
  shieldTags: string[];
  overviewTr: string;
  title: string;
  originalTitle?: string;
  tmdbId?: string;
  year: string;
  rating: string;
} | null;

export async function fetchVodNightBadgesBatchClient(
  candidates: VodNightBatchCandidate[],
): Promise<{
  badges: Record<string, VodNightBadgeInfo | null>;
  learnedPositiveCount: number;
}> {
  if (candidates.length === 0) return { badges: {}, learnedPositiveCount: 0 };
  ensureNightBadgeMemoryHydrated();
  const customTmdb = getSavedCustomTmdbApiKey();

  try {
    const res = await fetch('/api/cinema?action=night_badges_batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tmdbKey: customTmdb,
        items: candidates.slice(0, 18),
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      badges?: Record<string, RawServerBadgeEvalResponse>;
    };
    const rawMap = data?.ok && data.badges && typeof data.badges === 'object' ? data.badges : {};
    const out: Record<string, VodNightBadgeInfo | null> = {};
    let learnedAny = false;
    let learnedPositiveCount = 0;

    for (const c of candidates) {
      // Sunucu gecici TMDB 429/timeout nedeniyle bu anahtari yanita koymadiysa onbellege 'null' yazma ki tekrar denensin!
      if (!Object.prototype.hasOwnProperty.call(rawMap, c.lookupKey)) {
        continue;
      }
      const rawVal = rawMap[c.lookupKey] ?? null;

      if (!rawVal) {
        const existingPos = secretVodRuntimeCache.nightBadgesByKey.get(c.lookupKey);
        if (!existingPos) {
          secretVodRuntimeCache.nightBadgesByKey.set(c.lookupKey, null);
          out[c.lookupKey] = null;
        } else {
          out[c.lookupKey] = existingPos;
        }
        continue;
      }

      const aliasSet = new Set<string>();
      for (const t of [c.title, rawVal.title, rawVal.originalTitle || '']) {
        if (!t) continue;
        for (const n of extractVodTitleAliasesAndYear(t, rawVal.year || c.year).normAliases) {
          aliasSet.add(n);
        }
      }

      const recId = rawVal.tmdbId
        ? `${c.kind}:tmdb:${rawVal.tmdbId}`
        : `${c.kind}:norm:${
            Array.from(aliasSet)[0] || foldVodTitleAscii(c.title).replace(/[^a-z0-9]+/g, '')
          }:${rawVal.year || c.year || ''}`;

      const storedRec: StoredVodNightMemoryRecord = {
        id: recId,
        kind: c.kind,
        tier: rawVal.tier,
        badge: rawVal.tier === 'clean' ? '' : rawVal.badge || tierToBadgeText(rawVal.tier),
        ageRating: rawVal.ageRating || '',
        shieldTags: Array.isArray(rawVal.shieldTags) ? rawVal.shieldTags : [],
        overviewTr: rawVal.overviewTr || '',
        title: rawVal.title || c.title,
        ...(rawVal.originalTitle ? { originalTitle: rawVal.originalTitle } : {}),
        ...(rawVal.tmdbId ? { tmdbId: rawVal.tmdbId } : {}),
        year: rawVal.year || c.year || '',
        rating: rawVal.rating || '',
        aliasNorms: Array.from(aliasSet),
        updatedAt: Date.now(),
      };

      indexSingleNightRecordInRam(storedRec);
      learnedAny = true;

      if (rawVal.tier === 'clean') {
        const existingPos =
          secretVodRuntimeCache.nightBadgesByKey.get(c.lookupKey) ??
          lookupVodNightMemoryStatus({
            kind: c.kind,
            name: c.title,
            year: c.year,
            tmdbId: c.tmdbId,
          });
        if (!existingPos) {
          secretVodRuntimeCache.nightBadgesByKey.set(c.lookupKey, null);
          out[c.lookupKey] = null;
        } else {
          secretVodRuntimeCache.nightBadgesByKey.set(c.lookupKey, existingPos);
          out[c.lookupKey] = existingPos;
        }
      } else {
        learnedPositiveCount += 1;
        const info: VodNightBadgeInfo = {
          tier: rawVal.tier,
          badge: storedRec.badge,
          ageRating: storedRec.ageRating,
          shieldTags: storedRec.shieldTags,
          overviewTr: storedRec.overviewTr,
          title: storedRec.title,
          originalTitle: storedRec.originalTitle,
          tmdbId: storedRec.tmdbId,
          year: storedRec.year,
          rating: storedRec.rating,
        };
        secretVodRuntimeCache.nightBadgesByKey.set(c.lookupKey, info);
        out[c.lookupKey] = info;
      }
    }

    if (learnedAny) {
      persistNightMemoryToLocalStorage();
    }

    return { badges: out, learnedPositiveCount };
  } catch {
    return { badges: {}, learnedPositiveCount: 0 };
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

// Izole Gizli Gece Modu VOD Izleme Ilerlemesi (Normal VOD gecmisine sizmadan kaldigi yerden devam ettirir!)
export type SecretVodProgressEntry = {
  pos: number;
  dur: number;
  ts: number;
};

export function buildSecretVodProgressKey(rawTitle: string): string {
  const ext = extractVodTitleAliasesAndYear(rawTitle);
  const norm = ext.normAliases[0] || foldVodTitleAscii(rawTitle).replace(/[^a-z0-9]+/g, '');
  return `secret_vod::${norm.slice(0, 64)}:${ext.year}`;
}

export function loadSecretVodProgressMap(): Record<string, SecretVodProgressEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const encoded = localStorage.getItem(SECRET_NIGHT_PROGRESS_KEY);
    if (!encoded) return {};
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, SecretVodProgressEntry>)
      : {};
  } catch {
    return {};
  }
}

export function saveSecretVodProgressSeconds(
  progressKey: string,
  positionSec: number,
  durationSec: number,
): void {
  if (typeof window === 'undefined' || !progressKey.startsWith('secret_vod::')) return;
  if (!Number.isFinite(positionSec) || !Number.isFinite(durationSec) || durationSec < 30) return;

  try {
    const cur = loadSecretVodProgressMap();
    const ratio = positionSec / durationSec;
    if (ratio >= 0.95) {
      delete cur[progressKey];
    } else if (positionSec >= 8) {
      cur[progressKey] = {
        pos: Math.floor(positionSec),
        dur: Math.floor(durationSec),
        ts: Date.now(),
      };
    }

    const trimmedEntries = Object.entries(cur)
      .sort((a, b) => (b[1]?.ts || 0) - (a[1]?.ts || 0))
      .slice(0, 400);
    const jsonText = JSON.stringify(Object.fromEntries(trimmedEntries));
    const bytes = new TextEncoder().encode(jsonText);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    localStorage.setItem(SECRET_NIGHT_PROGRESS_KEY, btoa(binary));
  } catch {
    // Ignore storage errors
  }
}
