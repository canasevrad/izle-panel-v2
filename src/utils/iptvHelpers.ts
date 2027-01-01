import {
  getActiveLocalStreamEngineOrigin,
  isDirectPlainHttpPlaybackAllowed,
  isVercelQuotaShieldEnabled,
} from './localStreamEngine';
import {
  getHuhuWorkerBaseUrl,
  getPanelSelfOrigin,
  isCloudflareSafeStreamPort,
  toBase64UrlUtf8,
  upgradeRawStreamUrlForHttpsPlayback,
} from './huhuHelpers';
import {
  compressVaultTextToGzipTag,
  decompressVaultTextIfGzipTag,
  idbGetJson,
  idbSetJson,
} from './nightVaultIdb';
import { isValidUrl, normalizeUrl } from './streamHelpers';

const IPTV_SERVERS_STORAGE_KEY = 'stream-hub-iptv-servers-v1';
const IPTV_HUNTER_SOURCES_STORAGE_KEY = 'stream-hub-iptv-hunter-sources-v1';
const IPTV_FAVORITES_STORAGE_KEY = 'stream-hub-iptv-favorites-v1';
const IPTV_AUTO_HUNT_ENABLED_KEY = 'stream-hub-iptv-autohunt-v1';
const IPTV_LAST_HUNT_TS_KEY = 'stream-hub-iptv-lasthunt-ts-v1';
const IPTV_UI_SESSION_STORAGE_KEY = 'stream-hub-iptv-ui-session-v1';

export const IPTV_VIRTUAL_SOURCE_PREFIX = '__iptv_virtual__:';
export const MAX_IPTV_SERVERS_POOL = 1000;
export const MAX_IPTV_FAVORITES_POOL = 5000;
export const IPTV_VAULT_SHARD_DELIMITER = '\n@@IZLE_VAULT_SHARD@@\n';
const IDB_IPTV_FAVORITES_KEY = 'iptv-favorites-pool-v2';
const CLOUD_NIGHT_MEMORY_SHARD_SIZE = 5000;
const MAX_CLOUD_NIGHT_MEMORY_SHARDS = 10;
export const MAX_IPTV_HUNTER_SOURCES_POOL = 120;

export function isIptvVirtualSourceId(sourceId: string): boolean {
  return sourceId.startsWith(IPTV_VIRTUAL_SOURCE_PREFIX);
}

export type IptvServerKind = 'xtream' | 'portal' | 'm3u' | 'local-m3u';

export function isApiCatalogIptvServer(
  server?: Pick<IptvServerEntry, 'kind'> | null,
): boolean {
  return Boolean(server && (server.kind === 'xtream' || server.kind === 'portal'));
}

export type IptvServerHealth = {
  checkedAt: number;
  reachable: boolean;
  active: boolean;
  status: string;
  activeCons: number;
  maxCons: number;
  expAtMs: number | null;
  isTrial?: boolean;
  streamProbed?: boolean;
  liveWorks?: boolean | null;
  vodWorks?: boolean | null;
  liveTestedCount?: number;
  vodTestedCount?: number;
  workingSampleName?: string;
  verifiedMacCount?: number;
  totalMacs?: number;
  workingMacs?: string[];
  canonicalPortalUrl?: string;
  probeUncertainReason?: 'cloud_geo_block' | 'seat_busy';
  m3uFallbackUrl?: string;
  verifiedVia?: 'vercel' | 'istanbul-worker';
};

export type IptvServerEntry = {
  id: string;
  kind: IptvServerKind;
  name: string;
  host?: string;
  username?: string;
  password?: string;
  portalUrl?: string;
  macs?: string[];
  m3uUrl?: string;
  localM3uContent?: string;
  sourceLabel?: string;
  manualAdded?: boolean;
  addedAt: number;
  pinned?: boolean;
  health?: IptvServerHealth;
};

export type IptvHunterSource = {
  id: string;
  label: string;
  rawTarget: string;
  enabled: boolean;
  lastScannedAt?: number;
  lastFoundCount?: number;
  lastError?: string;
  latestPostAt?: number | null;
  autoDisabledReason?: string;
};

export type IptvBrowseKind = 'vod' | 'series' | 'live';

export type IptvLeftDeckTab = 'pool' | 'hunter' | 'favorites';

export type IptvCategoryFolder = {
  id: string;
  name: string;
  isTurkishPriority?: boolean;
};

export type IptvGlobalSearchScope = 'all' | 'live' | 'vod' | 'series';

export type IptvCatalogItem = {
  id: string;
  seriesId?: string;
  kind: 'vod' | 'series' | 'live';
  name: string;
  poster: string;
  rating: string;
  year: string;
  ext: string;
  streamUrl: string;
  fallbackTsUrl?: string;
  group?: string;
  plot?: string;
  genre?: string;
  cast?: string;
  director?: string;
  tmdbId?: string;
  isAdult?: boolean;
  serverId?: string;
  serverName?: string;
  pageBatch?: number;
};

export type IptvSeriesEpisode = {
  id: string;
  season: number;
  episode: number;
  title: string;
  ext: string;
  streamUrl: string;
};

export type IptvFavoriteCategory = 'music' | 'live' | 'vod';
export type IptvFavoriteFilterTab = 'all' | 'music' | 'live' | 'vod';

export type IptvFavoriteBackupEntry = {
  streamUrl: string;
  fallbackTsUrl?: string;
  serverName: string;
  isPermanentM3u?: boolean;
};

export type IptvFavoriteItem = {
  favKey: string;
  canonicalId?: string;
  name: string;
  cleanDisplayTitle?: string;
  cleanQuery?: string;
  poster: string;
  kind: 'vod' | 'live';
  favCategory?: IptvFavoriteCategory;
  group?: string;
  ext: string;
  streamUrl: string;
  fallbackTsUrl?: string;
  serverName: string;
  backupStreams?: IptvFavoriteBackupEntry[];
  lastHealedAt?: number;
  healStatus?: 'healthy' | 'healed' | 'waiting_backup';
  addedAt: number;
};

export type IptvPoolKindFilter = 'all' | 'xtream' | 'portal' | 'm3u';
export type IptvPoolSortMode = 'smart' | 'newest' | 'expiry' | 'capacity' | 'az';

export type IptvUiSessionState = {
  selectedServerId: string;
  selectedServerKey: string;
  browseKind: IptvBrowseKind;
  leftTab: IptvLeftDeckTab;
  hideDeadServers: boolean;
  prioritizeTrFolders: boolean;
  trPriorityV2?: boolean;
  hunterMaxAgeDays?: number;
  poolKindFilter?: IptvPoolKindFilter;
  poolSortMode?: IptvPoolSortMode;
  favFilterTab?: IptvFavoriteFilterTab;
  prioritizeFavItems?: boolean;
  selectedFolderByContext: Record<string, string>;
};

export type ParsedRawM3uCatalog = {
  folders: IptvCategoryFolder[];
  itemsByFolder: Record<string, IptvCatalogItem[]>;
  allItems: IptvCatalogItem[];
};

// Oynaticiya gidip "← IPTV Gezgini" ile geri donuldugunde hicbir ag beklemesi veya sifirlama
// yasanmamasi icin katalog, arama ve kaydirma (scroll) konumunu tutan bellek onbellegi:
export type StagedExtensionTrackedSource = {
  rawTarget: string;
  label: string;
};

export type StagedExtensionIptvBatch = {
  servers: IptvServerEntry[];
  trackedSources: StagedExtensionTrackedSource[];
};

export type GlobalSearchRuntimeSnapshot = {
  isActive: boolean;
  inputQuery: string;
  submittedQuery: string;
  scope: IptvGlobalSearchScope;
  kindFilter: IptvGlobalSearchScope;
  serverFilterId: string;
  onlyPlayableServers: boolean;
  results: IptvCatalogItem[];
  totalMatchedCount: number;
  scannedCount: number;
  targetServerCount: number;
};

export type IptvFolderPaginationMeta = {
  totalAvailable: number;
  hasMoreOnServer: boolean;
  nextOffset: number;
  nextPortalPage: number | null;
};

export const iptvRuntimeCache = {
  foldersByContext: new Map<string, IptvCategoryFolder[]>(),
  itemsByContextFolder: new Map<string, IptvCatalogItem[]>(),
  paginationByContextFolder: new Map<string, IptvFolderPaginationMeta>(),
  renderLimitByViewKey: new Map<string, number>(),
  parsedM3uByServerKey: new Map<string, ParsedRawM3uCatalog>(),
  folderSearch: '',
  itemSearch: '',
  onlyShowFavItems: false,
  onlyShowNightBadgedVods: false,
  lastPlayedItemId: '',
  windowScrollY: 0,
  poolScrollTop: 0,
  stagedExtensionBatch: {
    servers: [],
    trackedSources: [],
  } as StagedExtensionIptvBatch,
  globalSearch: {
    isActive: false,
    inputQuery: '',
    submittedQuery: '',
    scope: 'all',
    kindFilter: 'all',
    serverFilterId: 'all',
    onlyPlayableServers: true,
    results: [],
    totalMatchedCount: 0,
    scannedCount: 0,
    targetServerCount: 0,
  } as GlobalSearchRuntimeSnapshot,
};

const DEFAULT_UI_SESSION: IptvUiSessionState = {
  selectedServerId: '',
  selectedServerKey: '',
  browseKind: 'vod',
  leftTab: 'pool',
  hideDeadServers: false,
  prioritizeTrFolders: true,
  trPriorityV2: true,
  hunterMaxAgeDays: 14,
  poolKindFilter: 'all',
  poolSortMode: 'smart',
  favFilterTab: 'all',
  prioritizeFavItems: false,
  selectedFolderByContext: {},
};

export function loadIptvUiSession(): IptvUiSessionState {
  if (typeof window === 'undefined') return { ...DEFAULT_UI_SESSION };
  try {
    const raw = localStorage.getItem(IPTV_UI_SESSION_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_UI_SESSION };
    const parsed = JSON.parse(raw) as Partial<IptvUiSessionState>;
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_UI_SESSION };

    const browseKind: IptvBrowseKind =
      parsed.browseKind === 'live' || parsed.browseKind === 'series' || parsed.browseKind === 'vod'
        ? parsed.browseKind
        : 'vod';

    const leftTab: IptvLeftDeckTab =
      parsed.leftTab === 'hunter' || parsed.leftTab === 'favorites' || parsed.leftTab === 'pool'
        ? parsed.leftTab
        : 'pool';

    // v20/v21'de prioritizeTrFolders varsayilan false kaydedildigi icin trPriorityV2 ile otomatik true'ya gecir!
    const hasV2Flag = typeof parsed.trPriorityV2 === 'boolean';
    const effectiveTrPriority = hasV2Flag ? Boolean(parsed.trPriorityV2) : true;

    // Ilk v22 gecisinde eski otomatik secilmis yabanci ilk klasorleri temizle ki dogrudan TR klasoru acilsin
    const folderMap =
      hasV2Flag &&
      parsed.selectedFolderByContext &&
      typeof parsed.selectedFolderByContext === 'object'
        ? parsed.selectedFolderByContext
        : {};

    return {
      selectedServerId:
        typeof parsed.selectedServerId === 'string' ? parsed.selectedServerId : '',
      selectedServerKey:
        typeof parsed.selectedServerKey === 'string' ? parsed.selectedServerKey : '',
      browseKind,
      leftTab,
      hideDeadServers: Boolean(parsed.hideDeadServers),
      prioritizeTrFolders: effectiveTrPriority,
      trPriorityV2: effectiveTrPriority,
      hunterMaxAgeDays:
        typeof parsed.hunterMaxAgeDays === 'number' && parsed.hunterMaxAgeDays > 0
          ? Math.min(90, Math.round(parsed.hunterMaxAgeDays))
          : 14,
      poolKindFilter:
        parsed.poolKindFilter === 'xtream' ||
        parsed.poolKindFilter === 'portal' ||
        parsed.poolKindFilter === 'm3u'
          ? parsed.poolKindFilter
          : 'all',
      poolSortMode:
        parsed.poolSortMode === 'newest' ||
        parsed.poolSortMode === 'expiry' ||
        parsed.poolSortMode === 'capacity' ||
        parsed.poolSortMode === 'az'
          ? parsed.poolSortMode
          : 'smart',
      favFilterTab:
        parsed.favFilterTab === 'music' ||
        parsed.favFilterTab === 'live' ||
        parsed.favFilterTab === 'vod'
          ? parsed.favFilterTab
          : 'all',
      prioritizeFavItems: Boolean(parsed.prioritizeFavItems),
      selectedFolderByContext: folderMap,
    };
  } catch {
    return { ...DEFAULT_UI_SESSION };
  }
}

export function saveIptvUiSession(patch: Partial<IptvUiSessionState>): IptvUiSessionState {
  const current = loadIptvUiSession();
  const mergedFolders = patch.selectedFolderByContext
    ? { ...current.selectedFolderByContext, ...patch.selectedFolderByContext }
    : current.selectedFolderByContext;

  // Klasor haritasini 120 kayitla sinirla
  const folderEntries = Object.entries(mergedFolders);
  const trimmedFolders =
    folderEntries.length > 120
      ? Object.fromEntries(folderEntries.slice(folderEntries.length - 120))
      : mergedFolders;

  const syncedTr =
    typeof patch.prioritizeTrFolders === 'boolean'
      ? patch.prioritizeTrFolders
      : typeof patch.trPriorityV2 === 'boolean'
      ? patch.trPriorityV2
      : current.prioritizeTrFolders;

  const next: IptvUiSessionState = {
    ...current,
    ...patch,
    prioritizeTrFolders: syncedTr,
    trPriorityV2: syncedTr,
    selectedFolderByContext: trimmedFolders,
  };

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(IPTV_UI_SESSION_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

const TR_FOLDER_REGEX =
  /(?:\bTR\b|TR[:|\-_/\]•]|[\[(|]TR[\])|]|TÜRK|TURK|DUBLAJ|ALTYAZI|YERL[İI]|ULUSAL|YE[ŞS][İI]L[ÇC]AM|S[İI]NEMA\s*TV|BEIN\s*(?:TR|T[ÜU]RK|HABER|[İI]Z|GURME)|EXXEN|TAB[İI][İI]|GA[İI]N|BLU\s*TV|\bTOD\b|T[İI]V[İI]BU|D-?SMART|KABLO\s*TV|S\s*SPORT)/i;

const TR_ITEM_REGEX =
  /(?:\bTR\b|TR[:|\-_/\]•]|[\[(|]TR[\])|]|TÜRK|TURK|DUBLAJ|ALTYAZI|YERL[İI]|ULUSAL|YE[ŞS][İI]L[ÇC]AM|[ğĞşŞıİ]|Y[ÜU]Z[ÜU]KLER[İI]N\s*EFEND[İI]S[İI]|\bTRT\b|\bATV\b|KANAL\s*D|SHOW\s*TV|STAR\s*TV|NOW\s*TV|\bTV\s*8\b|KANAL\s*7|BEYAZ\s*TV|TEVE\s*2|HABERT[ÜU]RK|CNN\s*T[ÜU]RK|\bNTV\b|A\s*HABER|HALK\s*TV|S[ÖO]ZC[ÜU]|TELE\s*1|\bKRT\b|BEIN\s*(?:SPORTS\s*)?(?:TR|T[ÜU]RK|HABER|[İI]Z|GURME)|S\s*SPORT|T[İI]V[İI]BU|TAB[İI][İI]|EXXEN|GA[İI]N|BLU\s*TV|\bTOD\b|D-?SMART)/i;

export function isTurkishPriorityFolder(name: string): boolean {
  return TR_FOLDER_REGEX.test(name);
}

export function isTurkishPriorityItem(item: Pick<IptvCatalogItem, 'name' | 'group'>): boolean {
  return TR_ITEM_REGEX.test(item.name) || (Boolean(item.group) && TR_FOLDER_REGEX.test(item.group!));
}

// Katalogda GIZLENMEZ; yalnizca kullanicinin kategori ayrimi oldugunu daha rahat gormesi icin
// sahte baslik/ayrac kartlarini gorsel olarak isaretlemekte kullanilir.
export function isFakeSeparatorItemTitle(rawName: string): boolean {
  const s = rawName.trim();
  if (!s) return false;
  if (/[#*=_~•|]{3,}|-{4,}/.test(s)) return true;
  if (
    /^\s*(?:[-=*#~•|➤►★☆]+|\[\[|\(\(|<<)/.test(s) &&
    /(?:[-=*#~•|◄★☆]+|\]\]|\)\)|>>)\s*$/.test(s)
  ) {
    return true;
  }
  return false;
}

export function sortIptvFoldersWithTrPriority(
  folders: IptvCategoryFolder[],
  prioritizeTr: boolean,
): IptvCategoryFolder[] {
  const tagged = folders.map((f) => ({
    ...f,
    isTurkishPriority: isTurkishPriorityFolder(f.name),
  }));
  if (!prioritizeTr) return tagged;
  return [...tagged].sort((a, b) => {
    const aTr = a.isTurkishPriority ? 1 : 0;
    const bTr = b.isTurkishPriority ? 1 : 0;
    if (bTr !== aTr) return bTr - aTr;
    return 0;
  });
}

// Secili kategori / klasor ICINDEKI yayinlari da TR oncelikli siralar!
// Eger klasor icinde ##### KATEGORI ##### gibi sahte ayrac satirlari varsa, her ayraci altindaki
// kanallarla birlikte tek bir blok olarak korur ve TR bloklarini bozmadan en basa tasir.
export function sortIptvItemsWithTrPriority(
  items: IptvCatalogItem[],
  prioritizeTr: boolean,
): IptvCatalogItem[] {
  if (!prioritizeTr || items.length <= 1) return items;

  const hasSeparators = items.some((it) => isFakeSeparatorItemTitle(it.name));
  if (!hasSeparators) {
    return [...items].sort((a, b) => {
      const aTr = isTurkishPriorityItem(a) ? 1 : 0;
      const bTr = isTurkishPriorityItem(b) ? 1 : 0;
      if (bTr !== aTr) return bTr - aTr;
      return 0;
    });
  }

  type ItemSectionBlock = {
    isTrBlock: boolean;
    rows: IptvCatalogItem[];
  };

  const blocks: ItemSectionBlock[] = [];
  let currentRows: IptvCatalogItem[] = [];
  let currentHeaderTr = false;
  let currentTrHits = 0;

  const flushBlock = () => {
    if (currentRows.length === 0) return;
    blocks.push({
      isTrBlock: currentHeaderTr || currentTrHits > 0,
      rows: currentRows,
    });
    currentRows = [];
    currentHeaderTr = false;
    currentTrHits = 0;
  };

  for (const row of items) {
    if (isFakeSeparatorItemTitle(row.name)) {
      flushBlock();
      currentRows.push(row);
      currentHeaderTr = isTurkishPriorityItem(row);
    } else {
      currentRows.push(row);
      if (isTurkishPriorityItem(row)) {
        currentTrHits += 1;
      }
    }
  }
  flushBlock();

  blocks.sort((a, b) => {
    const aScore = a.isTrBlock ? 1 : 0;
    const bScore = b.isTrBlock ? 1 : 0;
    return bScore - aScore;
  });

  return blocks.flatMap((b) => b.rows);
}

// Sunucudan "Daha Fazla Yukle" ile yeni sayfa eklendiginde, daha once gosterilen ustteki
// filmlerin/kanallarin sirasini bozmadan her sayfa paketini kendi icinde TR oncelikli siralar:
export function sortIptvItemsPreservingBatches(
  items: IptvCatalogItem[],
  prioritizeTr: boolean,
): IptvCatalogItem[] {
  if (!prioritizeTr || items.length <= 1) return items;

  const hasMultipleBatches = items.some((it) => (it.pageBatch ?? 0) > 0);
  if (!hasMultipleBatches) {
    return sortIptvItemsWithTrPriority(items, prioritizeTr);
  }

  const byBatch = new Map<number, IptvCatalogItem[]>();
  for (const it of items) {
    const b = it.pageBatch ?? 0;
    const arr = byBatch.get(b);
    if (arr) {
      arr.push(it);
    } else {
      byBatch.set(b, [it]);
    }
  }

  const orderedBatches = Array.from(byBatch.entries()).sort((a, b) => a[0] - b[0]);
  return orderedBatches.flatMap(([, batchItems]) =>
    sortIptvItemsWithTrPriority(batchItems, prioritizeTr),
  );
}

export function deduplicateCatalogItems(
  existing: IptvCatalogItem[],
  incoming: IptvCatalogItem[],
  batchNumber: number,
): IptvCatalogItem[] {
  const seenKeys = new Set<string>();
  const extractKeyVariants = (it: IptvCatalogItem): string[] => {
    const keys = [it.id];
    const cleanUrl = (it.streamUrl || '').trim();
    if (cleanUrl) {
      // mode=portal URL'lerinde cmd parametresi ayni filmi yakalar; normal URL'lerde tam streamUrl yakalar
      const cmdMatch = cleanUrl.match(/[?&]cmd=([^&]+)/);
      if (cmdMatch?.[1]) {
        const epMatch = cleanUrl.match(/[?&]ep=([^&]+)/);
        keys.push(`cmd:${cmdMatch[1]}:${epMatch?.[1] ?? ''}`);
      } else {
        keys.push(`url:${cleanUrl}`);
      }
    } else if (it.seriesId) {
      keys.push(`series:${it.seriesId}`);
    }
    return keys;
  };

  for (const ex of existing) {
    for (const k of extractKeyVariants(ex)) {
      seenKeys.add(k);
    }
  }

  const uniqueNew: IptvCatalogItem[] = [];
  for (const cand of incoming) {
    const variants = extractKeyVariants(cand);
    if (variants.some((k) => seenKeys.has(k))) {
      continue;
    }
    for (const k of variants) {
      seenKeys.add(k);
    }
    uniqueNew.push({
      ...cand,
      pageBatch: batchNumber,
    });
  }
  return uniqueNew;
}

export function normalizeMacAddressClient(rawMac: string): string {
  const hex = String(rawMac || '')
    .toUpperCase()
    .replace(/[^0-9A-F]/g, '');
  if (hex.length !== 12) return '';
  return (hex.match(/.{1,2}/g) || []).join(':');
}

export function normalizePortalUrlClient(rawInput: string): string {
  let clean = String(rawInput || '').trim();
  if (!clean) return '';
  if (!/^https?:\/\//i.test(clean)) {
    clean = `http://${clean}`;
  }
  try {
    const p = new URL(clean);
    if (p.protocol !== 'http:' && p.protocol !== 'https:') return '';
    let path = p.pathname || '/c/';
    if (path === '/' || path === '') {
      path = '/c/';
    } else if (/\/c$/i.test(path)) {
      path = `${path}/`;
    }
    return `${p.protocol}//${p.host}${path}`;
  } catch {
    return '';
  }
}

export function buildIptvServerKey(entry: {
  kind: IptvServerKind;
  host?: string;
  username?: string;
  password?: string;
  portalUrl?: string;
  m3uUrl?: string;
  name?: string;
}): string {
  if (entry.kind === 'xtream' && entry.host && entry.username && entry.password) {
    return `xtream:${entry.host.toLowerCase().replace(/\/+$/, '')}|${entry.username}|${
      entry.password
    }`;
  }
  if (entry.kind === 'portal' && entry.portalUrl) {
    const normP = normalizePortalUrlClient(entry.portalUrl) || entry.portalUrl.trim();
    return `portal:${normP.toLowerCase().replace(/\/+$/, '')}`;
  }
  if (entry.kind === 'm3u' && entry.m3uUrl) {
    return `m3u:${entry.m3uUrl.trim()}`;
  }
  return `local:${entry.name || 'dosya'}`;
}

export function buildXtreamM3uDownloadUrl(server: IptvServerEntry): string {
  if (server.kind === 'xtream' && server.host && server.username && server.password) {
    return `${server.host.replace(/\/+$/, '')}/get.php?username=${encodeURIComponent(
      server.username,
    )}&password=${encodeURIComponent(server.password)}&type=m3u_plus&output=ts`;
  }
  if (server.kind === 'portal' && server.portalUrl) {
    const macLines = (server.macs ?? []).join('\n');
    return macLines ? `${server.portalUrl}\n${macLines}` : server.portalUrl;
  }
  return server.m3uUrl || '';
}

export function formatIptvExpiryDate(expAtMs: number | null | undefined): string {
  if (!expAtMs || !Number.isFinite(expAtMs)) return 'Suresiz / Belirsiz';
  try {
    return new Date(expAtMs).toLocaleDateString('tr-TR', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    return '-';
  }
}

export function isServerConfirmedLocked(health?: IptvServerHealth): boolean {
  if (!health || !health.active || !health.streamProbed) return false;
  if (health.probeUncertainReason) return false;
  return health.liveWorks !== true && health.vodWorks !== true;
}

export function isServerStreamVerifiedPlayable(health?: IptvServerHealth): boolean {
  if (!health || !health.active) return false;
  return health.liveWorks === true || health.vodWorks === true;
}

export function getServerStreamProbeBadge(health?: IptvServerHealth): {
  label: string;
  tone: 'emerald' | 'cyan' | 'purple' | 'rose';
  tooltip?: string;
} | null {
  if (!health || !health.active) return null;

  if (health.probeUncertainReason === 'seat_busy') {
    return {
      label: '⏳ Koltuk Dolu • Yayina Hazir',
      tone: 'cyan',
      tooltip:
        'Hesap aktif fakat test sirasinda tum izleyici koltuklari doluydu; kilitli olarak isaretlenmedi.',
    };
  }
  if (health.probeUncertainReason === 'cloud_geo_block') {
    return {
      label: '🌍 TR IP Korumali Olabilir',
      tone: 'cyan',
      tooltip:
        'Yurt disi veri merkezi test istegi engellendi; sunucu silinmedi, klasorleri dogrudan acip deneyebilirsiniz.',
    };
  }

  if (!health.streamProbed) return null;

  const viaNote = health.verifiedVia === 'istanbul-worker' ? ' (TR Worker ile dogrulandi)' : '';
  const sampleHint = health.workingSampleName
    ? `Ornek acilan yayin: ${health.workingSampleName}${viaNote}`
    : viaNote || undefined;

  if (health.liveWorks === true && health.vodWorks === true) {
    return { label: '✅ Canli + VOD Acik', tone: 'emerald', tooltip: sampleHint };
  }
  if (health.liveWorks === true && health.vodWorks === false) {
    return { label: '📺 Sadece Canli Acik', tone: 'cyan', tooltip: sampleHint };
  }
  if (health.liveWorks === true) {
    return { label: '✅ Canli Acik', tone: 'emerald', tooltip: sampleHint };
  }
  if (health.vodWorks === true && health.liveWorks === false) {
    return { label: '🎬 Sadece VOD Acik', tone: 'purple', tooltip: sampleHint };
  }
  if (health.vodWorks === true) {
    return { label: '✅ VOD Acik', tone: 'emerald', tooltip: sampleHint };
  }

  const totalTested = (health.liveTestedCount ?? 0) + (health.vodTestedCount ?? 0);
  return {
    label: `🔒 Yayin Kilitli (0/${totalTested || 5})`,
    tone: 'rose',
    tooltip:
      'Katalog veritabani acik fakat farkli kategorilerden denenen yayinlarin hicbiri video verisi vermedi (ISP/MAC veya ASN kilidi).',
  };
}

export function getServerCapacityBadge(health?: IptvServerHealth): {
  label: string;
  tone: 'emerald' | 'cyan' | 'amber' | 'rose' | 'zinc';
} {
  if (!health) {
    return { label: 'Test Edilmedi', tone: 'zinc' };
  }
  if (!health.reachable || !health.active) {
    return {
      label: health.status === 'Expired' ? '🔴 Suresi Dolmus' : '🔴 Kapali',
      tone: 'rose',
    };
  }
  if (health.status === 'M3U') {
    return { label: '🔗 Uzak M3U', tone: 'cyan' };
  }
  if (health.status === 'M3U_FALLBACK') {
    return { label: '🔗 get.php M3U Acik', tone: 'emerald' };
  }
  if (health.status === 'GeoProtected') {
    return { label: '🌍 TR IP Korumali', tone: 'cyan' };
  }
  if (typeof health.verifiedMacCount === 'number' && health.verifiedMacCount > 0) {
    const total = Math.max(health.verifiedMacCount, health.totalMacs ?? health.verifiedMacCount);
    return {
      label: `🎹 ${health.verifiedMacCount}/${total} MAC Aktif`,
      tone: 'emerald',
    };
  }
  const active = health.activeCons;
  const max = Math.max(1, health.maxCons);
  if (active === 0) {
    return { label: `🟢 Bos (0/${max})`, tone: 'emerald' };
  }
  if (active < max) {
    return { label: `🟢 Musait (${active}/${max})`, tone: 'emerald' };
  }
  if (active === max) {
    return { label: `🟡 Sinirda (${active}/${max})`, tone: 'cyan' };
  }
  return { label: `🟠 Yogun (${active}/${max})`, tone: 'amber' };
}

export function computeIptvServerSmartScore(s: IptvServerEntry): number {
  let score = s.pinned ? 50000 : 0;

  if (s.kind === 'local-m3u') return score + 2400;

  // Test edilmemis sunucular M3U ve denenecekler katmaninda dursun
  if (!s.health) {
    return score + (isApiCatalogIptvServer(s) ? 1400 : 1100);
  }

  // Kapali veya suresi dolmus sunucular en alta
  if (!s.health.reachable || !s.health.active) {
    return score - 5000;
  }

  // Katalogu acik ama yayini kilitli (🔒) sunucular kapalilarin hemen ustunde, calisanlarin altinda
  if (isServerConfirmedLocked(s.health)) {
    return score - 1500;
  }

  // API Kataloglu sunuculari (Xtream & Portal) duz statik M3U listelerinin onunde tut
  const kindBase = s.kind === 'xtream' ? 900 : s.kind === 'portal' ? 850 : 200;
  score += kindBase;

  if (s.health.liveWorks === true && s.health.vodWorks === true) {
    score += 5500;
  } else if (s.health.liveWorks === true || s.health.vodWorks === true) {
    score += 4000;
  } else if (s.health.probeUncertainReason) {
    score += 2100;
  } else {
    score += 1700;
  }

  if (s.kind === 'portal') {
    const macBonus = Math.min(25, s.health.verifiedMacCount ?? s.macs?.length ?? 1) * 24;
    score += macBonus;
  } else if (s.kind === 'xtream') {
    const freeSlots = Math.max(1, s.health.maxCons) - s.health.activeCons;
    score += Math.min(60, freeSlots) * 18 - Math.min(40, s.health.activeCons) * 5;
  }

  // Bitis tarihi daha uzun olan hesaba hafif arti puan
  if (s.health.expAtMs && s.health.expAtMs > Date.now()) {
    const daysLeft = Math.min(365, Math.floor((s.health.expAtMs - Date.now()) / (86400 * 1000)));
    score += daysLeft;
  }

  return score;
}

export function sortIptvServersByQuality(list: IptvServerEntry[]): IptvServerEntry[] {
  return [...list].sort((a, b) => {
    const diff = computeIptvServerSmartScore(b) - computeIptvServerSmartScore(a);
    if (diff !== 0) return diff;
    return (b.addedAt || 0) - (a.addedAt || 0);
  });
}

export function formatCleanIptvServerDisplay(srv: IptvServerEntry): {
  typeIcon: string;
  cleanTitle: string;
  subDetail: string;
} {
  if (srv.kind === 'xtream') {
    let hostLabel = (srv.host || srv.name || '')
      .replace(/^https?:\/\//i, '')
      .replace(/\/+$/, '')
      .replace(/:8080$|:80$|:443$/, '');
    if (!hostLabel) hostLabel = srv.name;
    const userPart = srv.username ? `👤 ${srv.username}` : '';
    const srcPart =
      srv.sourceLabel && srv.sourceLabel !== srv.username ? srv.sourceLabel : '';
    const subDetail = [userPart, srcPart].filter(Boolean).join(' • ');
    return {
      typeIcon: '⚡',
      cleanTitle: hostLabel,
      subDetail,
    };
  }

  if (srv.kind === 'portal') {
    const hostLabel = (srv.portalUrl || srv.name || '')
      .replace(/^https?:\/\//i, '')
      .replace(/\/+$/, '')
      .replace(/:80$|:443$/, '');
    const macTotal = srv.macs?.length ?? 1;
    const macVerified = srv.health?.verifiedMacCount;
    const macText =
      typeof macVerified === 'number' && macVerified > 0
        ? `${macVerified}/${macTotal} MAC havuzu`
        : `${macTotal} MAC havuzu`;
    const subDetail = [macText, srv.sourceLabel || ''].filter(Boolean).join(' • ');
    return {
      typeIcon: '🎹',
      cleanTitle: hostLabel || srv.name,
      subDetail,
    };
  }

  if (srv.kind === 'local-m3u') {
    return {
      typeIcon: '📂',
      cleanTitle: srv.name.replace(/^📂\s*/, ''),
      subDetail: 'Yerel M3U Dosyasi',
    };
  }

  // Uzak M3U Listesi
  let m3uTitle = srv.name;
  if (srv.m3uUrl) {
    try {
      const p = new URL(srv.m3uUrl);
      const hostShort = p.hostname.replace(/^www\./, '');
      const parts = p.pathname.split('/').filter(Boolean);
      const fileSlug = parts[parts.length - 1] || 'liste.m3u';
      if (hostShort === 'raw.githubusercontent.com' && parts.length >= 2) {
        m3uTitle = `${parts[0]}/${fileSlug}`;
      } else {
        m3uTitle = `${hostShort} • ${fileSlug}`;
      }
    } catch {
      // Keep srv.name
    }
  }
  return {
    typeIcon: '🔗',
    cleanTitle: m3uTitle,
    subDetail: srv.sourceLabel || 'Uzak M3U Listesi',
  };
}

export type IptvPoolSectionKey = 'pinned' | 'verified_api' | 'm3u_and_untested' | 'dead_or_locked';

export type IptvOrganizedPoolSection = {
  key: IptvPoolSectionKey;
  title: string;
  tone: 'amber' | 'emerald' | 'cyan' | 'rose';
  servers: IptvServerEntry[];
};

export function sortIptvServersByMode(
  list: IptvServerEntry[],
  sortMode: IptvPoolSortMode,
): IptvServerEntry[] {
  const getFreeCapacity = (s: IptvServerEntry): number => {
    if (!s.health || !s.health.active) return -1;
    if (s.kind === 'portal') return s.health.verifiedMacCount ?? s.macs?.length ?? 1;
    if (s.kind === 'xtream') return Math.max(0, s.health.maxCons - s.health.activeCons);
    return 1;
  };

  return [...list].sort((a, b) => {
    // Sabitlenenler her siralama modunda en tepede kalir
    if (Boolean(a.pinned) !== Boolean(b.pinned)) {
      return a.pinned ? -1 : 1;
    }

    if (sortMode === 'newest') {
      return (b.addedAt || 0) - (a.addedAt || 0);
    }

    if (sortMode === 'az') {
      const dispA = formatCleanIptvServerDisplay(a).cleanTitle;
      const dispB = formatCleanIptvServerDisplay(b).cleanTitle;
      return dispA.localeCompare(dispB, 'tr', { sensitivity: 'base' });
    }

    if (sortMode === 'expiry') {
      const expA = a.health?.active ? a.health?.expAtMs ?? 4102444800000 : -1;
      const expB = b.health?.active ? b.health?.expAtMs ?? 4102444800000 : -1;
      if (expB !== expA) return expB - expA;
      return computeIptvServerSmartScore(b) - computeIptvServerSmartScore(a);
    }

    if (sortMode === 'capacity') {
      const capDiff = getFreeCapacity(b) - getFreeCapacity(a);
      if (capDiff !== 0) return capDiff;
      return computeIptvServerSmartScore(b) - computeIptvServerSmartScore(a);
    }

    const scoreDiff = computeIptvServerSmartScore(b) - computeIptvServerSmartScore(a);
    if (scoreDiff !== 0) return scoreDiff;
    return (b.addedAt || 0) - (a.addedAt || 0);
  });
}

export function organizeIptvServerPool(
  servers: IptvServerEntry[],
  sortMode: IptvPoolSortMode,
): IptvOrganizedPoolSection[] {
  const sorted = sortIptvServersByMode(servers, sortMode);

  // "Akilli Kalite" modunda sunuculari 4 net baslik altinda grupla ki Xtream/Portal ile M3U ve oluler birbirine karismasin!
  if (sortMode !== 'smart') {
    const pinned = sorted.filter((s) => Boolean(s.pinned));
    const rest = sorted.filter((s) => !s.pinned);
    const sections: IptvOrganizedPoolSection[] = [];
    if (pinned.length > 0) {
      sections.push({
        key: 'pinned',
        title: `📌 Sabitlenenler (${pinned.length})`,
        tone: 'amber',
        servers: pinned,
      });
    }
    if (rest.length > 0) {
      const modeTitle =
        sortMode === 'newest'
          ? '🆕 En Son Eklenen Sirasi'
          : sortMode === 'expiry'
          ? '⏳ Bitis Tarihine Gore'
          : sortMode === 'capacity'
          ? '🟢 Bos Kapasiteye Gore'
          : '🔤 Alfabetik Sira (A-Z)';
      sections.push({
        key: 'verified_api',
        title: `${modeTitle} (${rest.length})`,
        tone: 'cyan',
        servers: rest,
      });
    }
    return sections;
  }

  const pinned: IptvServerEntry[] = [];
  const verifiedApi: IptvServerEntry[] = [];
  const m3uAndUntested: IptvServerEntry[] = [];
  const deadOrLocked: IptvServerEntry[] = [];

  for (const s of sorted) {
    if (s.pinned) {
      pinned.push(s);
      continue;
    }
    const isDead = Boolean(s.health && (!s.health.reachable || !s.health.active));
    const isLocked = isServerConfirmedLocked(s.health);

    if (isDead || isLocked) {
      deadOrLocked.push(s);
      continue;
    }

    if (
      isApiCatalogIptvServer(s) &&
      (isServerStreamVerifiedPlayable(s.health) || Boolean(s.health?.probeUncertainReason))
    ) {
      verifiedApi.push(s);
      continue;
    }

    m3uAndUntested.push(s);
  }

  const out: IptvOrganizedPoolSection[] = [];
  if (pinned.length > 0) {
    out.push({
      key: 'pinned',
      title: `📌 Sabitlenenler (${pinned.length})`,
      tone: 'amber',
      servers: pinned,
    });
  }
  if (verifiedApi.length > 0) {
    out.push({
      key: 'verified_api',
      title: `🟢 Calisan Sunucular • Xtream & Portal (${verifiedApi.length})`,
      tone: 'emerald',
      servers: verifiedApi,
    });
  }
  if (m3uAndUntested.length > 0) {
    out.push({
      key: 'm3u_and_untested',
      title: `🔗 M3U Listeleri & Denenecekler (${m3uAndUntested.length})`,
      tone: 'cyan',
      servers: m3uAndUntested,
    });
  }
  if (deadOrLocked.length > 0) {
    out.push({
      key: 'dead_or_locked',
      title: `🔒 Kilitli & Kapalilar (${deadOrLocked.length})`,
      tone: 'rose',
      servers: deadOrLocked,
    });
  }
  return out;
}

// -------------------------------------------------------------------------
// Bagimsiz LocalStorage Yonetimi (Canli TV ve Sinema'ya Asla Karismaz!)
// -------------------------------------------------------------------------
export function loadSavedIptvServers(): IptvServerEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(IPTV_SERVERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is IptvServerEntry =>
        Boolean(x && typeof x === 'object' && typeof (x as IptvServerEntry).id === 'string'),
    );
  } catch {
    return [];
  }
}

// Havuz 1000 sinirini asarsa calisan/aktif sunuculara dokunmadan once kapali ve yayin-kilitli (🔒)
// olanlari alttan temizler; 1000'in altindayken HICBIR kaydi silmez!
export function pruneIptvServersToCapacity(
  list: IptvServerEntry[],
  maxCapacity = MAX_IPTV_SERVERS_POOL,
): IptvServerEntry[] {
  const deduped: IptvServerEntry[] = [];
  const seenKeys = new Set<string>();
  for (const srv of list) {
    const key = buildIptvServerKey(srv);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    deduped.push(srv);
  }

  if (deduped.length <= maxCapacity) {
    return deduped;
  }

  const ordered = sortIptvServersByQuality(deduped);
  const protectedList: IptvServerEntry[] = [];
  const droppableDeadOrLocked: IptvServerEntry[] = [];

  for (const srv of ordered) {
    const isDead = Boolean(srv.health && (!srv.health.reachable || !srv.health.active));
    const isLocked = isServerConfirmedLocked(srv.health);
    if (!srv.pinned && srv.kind !== 'local-m3u' && (isDead || isLocked)) {
      droppableDeadOrLocked.push(srv);
    } else {
      protectedList.push(srv);
    }
  }

  if (protectedList.length >= maxCapacity) {
    return protectedList.slice(0, maxCapacity);
  }

  const remainingSlots = maxCapacity - protectedList.length;
  return [...protectedList, ...droppableDeadOrLocked.slice(0, remainingSlots)];
}

export function saveIptvServers(servers: IptvServerEntry[]): void {
  if (typeof window === 'undefined') return;
  const pruned = pruneIptvServersToCapacity(servers, MAX_IPTV_SERVERS_POOL);

  const buildPayload = (maxLocalM3uChars: number) =>
    JSON.stringify(
      pruned.map((s) => {
        if (s.localM3uContent && s.localM3uContent.length > maxLocalM3uChars) {
          return {
            ...s,
            localM3uContent: s.localM3uContent.slice(0, maxLocalM3uChars),
          };
        }
        return s;
      }),
    );

  try {
    localStorage.setItem(IPTV_SERVERS_STORAGE_KEY, buildPayload(350000));
  } catch {
    // Tarayici 5 MB localStorage kotasi buyuk yerel .m3u dosyalari yuzunden dolduysa
    // uzak sunuculari (1000 adet) kaybetmemek icin yerel M3U metin boyutunu daraltip tekrar yaz:
    try {
      localStorage.setItem(IPTV_SERVERS_STORAGE_KEY, buildPayload(80000));
    } catch {
      // Ignore storage quota errors
    }
  }
}

export function loadIptvHunterSources(): IptvHunterSource[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(IPTV_HUNTER_SOURCES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is IptvHunterSource =>
        Boolean(
          x &&
            typeof x === 'object' &&
            typeof (x as IptvHunterSource).id === 'string' &&
            typeof (x as IptvHunterSource).rawTarget === 'string',
        ),
    );
  } catch {
    return [];
  }
}

export function saveIptvHunterSources(sources: IptvHunterSource[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(IPTV_HUNTER_SOURCES_STORAGE_KEY, JSON.stringify(sources));
  } catch {
    // Ignore
  }
}

const CHANNEL_NOISE_TOKENS = new Set([
  'tr',
  'turkce',
  'uk',
  'us',
  'usa',
  'de',
  'fr',
  'nl',
  'az',
  'eu',
  'ar',
  'ru',
  'vip',
  'uhd',
  'fhd',
  'hd',
  'sd',
  'hevc',
  'h265',
  'h264',
  'avc',
  'raw',
  'hq',
  'lq',
  '4k',
  '8k',
  '1080p',
  '1080i',
  '720p',
  '576p',
  '480p',
  '2160p',
  '50fps',
  '60fps',
  '25fps',
  'yedek',
  'backup',
  'low',
  'multi',
  'org',
  'orj',
  'dublaj',
  'altyazi',
  'altyazili',
  'dual',
]);

const ACRONYM_STRIP_TRAILING_TV_SET = new Set([
  'ntv',
  'atv',
  'krt',
  'tlc',
  'dmax',
  'tv8',
  'a2',
  'cnn',
  'bbc',
  'mtv',
  'vh1',
]);

function foldAsciiChannelText(input: string): string {
  return String(input || '')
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

function normalizeCompoundBrandTokens(foldedQuery: string): string {
  return foldedQuery
    .replace(/(\d)_(\d)/g, '$1 $2')
    .replace(/\bpowerturk\b/g, 'power turk')
    .replace(/\bdreamturk\b/g, 'dream turk')
    .replace(/\bnumberone\b/g, 'number 1')
    .replace(/\bnumber1\b/g, 'number 1')
    .replace(/\bnr1\b/g, 'number 1')
    .replace(/\bcnnturk\b/g, 'cnn turk')
    .replace(/\bhaberturk\b/g, 'haber turk')
    .replace(/\bbeinsports?\b/g, 'bein sports')
    .replace(/\bbein\s+sport\b/g, 'bein sports')
    .replace(/\bssports?\b/g, 's sport')
    .replace(/\bs\s+sports\b/g, 's sport')
    .replace(/\btrtmuzik\b/g, 'trt muzik')
    .replace(/\btrtspor\b/g, 'trt spor')
    .replace(/\btrthaber\b/g, 'trt haber')
    .replace(/\btrtbelgesel\b/g, 'trt belgesel')
    .replace(/\btrtcocuk\b/g, 'trt cocuk')
    .replace(/\btrtturk\b/g, 'trt turk')
    .replace(/\bkralpop\b/g, 'kral pop')
    .replace(/\bkraltv\b/g, 'kral tv')
    .replace(/\bshowtv\b/g, 'show tv')
    .replace(/\bstartv\b/g, 'star tv')
    .replace(/\bkanald\b/g, 'kanal d')
    .replace(/\bkanal7\b/g, 'kanal 7')
    .replace(/\bbeyaztv\b/g, 'beyaz tv')
    .replace(/\bhalktv\b/g, 'halk tv')
    .replace(/\bnowtv\b/g, 'now')
    .replace(/\btele1\b/g, 'tele 1')
    .replace(/\btv8\b/g, 'tv 8')
    .replace(/\baspor\b/g, 'a spor')
    .replace(/\bahaber\b/g, 'a haber')
    .replace(/\bapara\b/g, 'a para')
    .replace(/\bteve2\b/g, 'teve 2')
    .replace(/\bnational\s+geographic\b/g, 'nat geo')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractCleanChannelIdentity(rawName: string): {
  cleanDisplayTitle: string;
  cleanQuery: string;
} {
  const rawTrimmed = String(rawName || '').trim();
  if (!rawTrimmed) return { cleanDisplayTitle: 'Kanal', cleanQuery: '' };

  let s = rawTrimmed.replace(/(\d)[.,](\d)/g, '$1_$2');
  s = s.replace(/^[\s|┃\[({★☆➤►•\-_:]+/, '');
  s = s.replace(
    /^(?:(?:TR|TURK|TÜRK|UK|US|DE|FR|NL|AZ|EU|VIP|MUSIC|MUZIK|MÜZİK|ULUSAL|SPOR|SINEMA|SİNEMA)\s*[:|\-•┃\]>]+\s*)+/i,
    '',
  );
  s = s.replace(/^\d{1,4}\s*[.\-:|]\s*(?=[A-Za-zÇĞİÖŞÜçğıöşü])/, '');
  s = s.replace(
    /[\[(]\s*(?:4K|UHD|FHD|HD|SD|HEVC|H\.?265|H\.?264|1080P|720P|50FPS|60FPS|VIP|BACKUP|YEDEK|TR|DUBLAJ|ALTYAZI)[^)\]]*[\])]/gi,
    ' ',
  );

  const rawTokens = s.split(/[\s|┃/•\-_:]+/);
  const keptDisplay: string[] = [];
  const keptQuery: string[] = [];

  for (const tok of rawTokens) {
    const cleanTok = tok.replace(/^[\[({<>.,!?'"★☆]+|[\])}<>.,!?'"★☆]+$/g, '');
    if (!cleanTok) continue;
    const folded = foldAsciiChannelText(cleanTok);
    const foldedNoDot = folded.replace(/[._]/g, '');
    if (CHANNEL_NOISE_TOKENS.has(foldedNoDot)) continue;

    keptDisplay.push(cleanTok.replace(/_/g, '.'));
    const subParts = folded.split(/[^a-z0-9_]+/).filter(Boolean);
    for (const sp of subParts) {
      if (!CHANNEL_NOISE_TOKENS.has(sp.replace(/_/g, ''))) {
        keptQuery.push(sp);
      }
    }
  }

  if (keptQuery.length === 0) {
    const fb = normalizeCompoundBrandTokens(
      foldAsciiChannelText(rawTrimmed)
        .replace(/[^a-z0-9]+/g, ' ')
        .trim(),
    );
    return { cleanDisplayTitle: rawTrimmed, cleanQuery: fb };
  }

  return {
    cleanDisplayTitle: keptDisplay.join(' '),
    cleanQuery: normalizeCompoundBrandTokens(keptQuery.join(' ')),
  };
}

const GENERIC_SINGLE_CHANNEL_TOKENS = new Set([
  'tv',
  'kanal',
  'channel',
  'radio',
  'radyo',
  'muzik',
  'music',
  'spor',
  'sport',
  'sinema',
  'film',
  'live',
  'stream',
]);

export function buildFavoriteCanonicalIdentityKey(
  kind: 'live' | 'vod',
  rawName: string,
): string {
  const trimmed = String(rawName || '').trim();
  if (!trimmed || isFakeSeparatorItemTitle(trimmed)) return '';

  if (kind === 'vod') {
    let v = foldAsciiChannelText(trimmed);
    v = v.replace(/^(?:(?:tr|en|de|fr|it|es|kr|jp|us|uk|vip|vod|film|sinema|yerli|yabanci)\s*[:|\-•┃\]>]+\s*)+/i, '');
    v = v.replace(/\[(?:4k|uhd|fhd|hd|sd|hevc|1080p|720p|tr|turkce|dual|multi|altyaz[a-z]*|dublaj)\]/gi, ' ');
    v = v.replace(/\b(?:4k|uhd|2160p|1080p|fhd|720p|480p|hevc|h265|h264|x264|x265|webrip|web\s*dl|bluray|tr\s*dublaj|turkce\s*dublaj|tr\s*altyazili|turkce\s*altyazili|dublaj|altyazili)\b/gi, ' ');
    const vodCore = v.replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!vodCore) return '';
    return `vod::${vodCore}`;
  }

  const { cleanQuery } = extractCleanChannelIdentity(trimmed);
  if (!cleanQuery) return '';

  let tokens = cleanQuery.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return '';

  if (tokens.length >= 3 && tokens[tokens.length - 1] === 'tv') {
    tokens = tokens.slice(0, -1);
  } else if (
    tokens.length === 2 &&
    tokens[1] === 'tv' &&
    ACRONYM_STRIP_TRAILING_TV_SET.has(tokens[0])
  ) {
    tokens = [tokens[0]];
  } else if (tokens.length === 2 && tokens[0] === 'now' && tokens[1] === 'tv') {
    tokens = ['now'];
  }

  if (tokens.length === 1 && GENERIC_SINGLE_CHANNEL_TOKENS.has(tokens[0])) {
    const rawFolded = foldAsciiChannelText(trimmed)
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (rawFolded.length >= 2) {
      return `${kind}::${rawFolded}`;
    }
  }

  const core = tokens.join(' ').trim();
  if (core.length < 2) return '';
  return `${kind}::${core}`;
}

const MUSIC_CHANNEL_DETECTION_REGEX =
  /\b(muzik|music|musik|radyo|radio|kral\s*pop|kral\s*tv|kral\s*fm|kral\s*world|powerturk|power\s*turk|power\s*tv|power\s*fm|power\s*love|power\s*dance|power\s*100|dream\s*turk|dream\s*tv|number\s*1|number1|nr1|trt\s*muzik|trt\s*nagme|trt\s*turku|tatlises|milyon\s*tv|tempo\s*tv|akustik|arabesk|damar|mtv|vh1|deluxe\s*music|mezzo|stingray|clubbing|trace\s*urban|trace\s*latina|mcm\s*top|kiss\s*tv|box\s*hits|4music|jukebox|vevo|konser|concert|schlager|lofi|chillout|hit\s*tv)\b/i;

export function detectIsMusicFavorite(name: string, group?: string): boolean {
  const hay = foldAsciiChannelText(`${name || ''} ${group || ''}`);
  return MUSIC_CHANNEL_DETECTION_REGEX.test(hay);
}

export function resolveFavoriteCategory(
  item: Pick<IptvFavoriteItem, 'name' | 'kind' | 'favCategory' | 'group'>,
): IptvFavoriteCategory {
  if (item.kind === 'vod') return 'vod';
  if (item.favCategory === 'music' || item.favCategory === 'live') {
    return item.favCategory;
  }
  return detectIsMusicFavorite(item.name, item.group) ? 'music' : 'live';
}

export function enrichIptvFavoriteItem(
  draft: Omit<IptvFavoriteItem, 'addedAt'> & { addedAt?: number },
): IptvFavoriteItem {
  const identity = extractCleanChannelIdentity(draft.name);
  const canonicalId =
    draft.canonicalId || buildFavoriteCanonicalIdentityKey(draft.kind, draft.name) || undefined;
  const favCategory = resolveFavoriteCategory(draft);
  return {
    ...draft,
    ...(canonicalId ? { canonicalId } : {}),
    cleanDisplayTitle: identity.cleanDisplayTitle || draft.cleanDisplayTitle,
    cleanQuery: identity.cleanQuery || draft.cleanQuery,
    favCategory,
    healStatus: draft.healStatus ?? 'healthy',
    addedAt: draft.addedAt ?? Date.now(),
  };
}

export function deduplicateFavoritesByCanonicalIdentity(
  rawList: IptvFavoriteItem[],
): IptvFavoriteItem[] {
  const mergedList: IptvFavoriteItem[] = [];
  const indexByCanonical = new Map<string, number>();
  const seenFavKeys = new Set<string>();

  for (const rawItem of rawList) {
    if (!rawItem || typeof rawItem.favKey !== 'string') continue;
    const item = enrichIptvFavoriteItem(rawItem);
    const cKey = item.canonicalId || '';

    if (cKey && indexByCanonical.has(cKey)) {
      const targetIdx = indexByCanonical.get(cKey)!;
      const existing = mergedList[targetIdx];
      const combinedBackups: IptvFavoriteBackupEntry[] = [...(existing.backupStreams ?? [])];
      const seenUrls = new Set<string>([
        existing.streamUrl,
        ...combinedBackups.map((b) => b.streamUrl),
      ]);

      if (item.streamUrl && !seenUrls.has(item.streamUrl)) {
        seenUrls.add(item.streamUrl);
        combinedBackups.push({
          streamUrl: item.streamUrl,
          ...(item.fallbackTsUrl ? { fallbackTsUrl: item.fallbackTsUrl } : {}),
          serverName: item.serverName || 'Yedek Sunucu',
        });
      }
      for (const b of item.backupStreams ?? []) {
        if (b?.streamUrl && !seenUrls.has(b.streamUrl)) {
          seenUrls.add(b.streamUrl);
          combinedBackups.push(b);
        }
      }

      mergedList[targetIdx] = {
        ...existing,
        poster: existing.poster || item.poster,
        backupStreams: combinedBackups.slice(0, 8),
      };
      continue;
    }

    if (seenFavKeys.has(item.favKey)) continue;
    seenFavKeys.add(item.favKey);
    if (cKey) {
      indexByCanonical.set(cKey, mergedList.length);
    }
    mergedList.push(item);
  }

  return mergedList.slice(0, MAX_IPTV_FAVORITES_POOL);
}

let authoritativeFavoritesRam: IptvFavoriteItem[] | null = null;
let favoritesIdbHydrationStarted = false;

function writeFavoritesToBrowserStorages(list: IptvFavoriteItem[]): void {
  const bounded = list.slice(0, MAX_IPTV_FAVORITES_POOL);
  authoritativeFavoritesRam = bounded;
  if (typeof window === 'undefined') return;

  void idbSetJson(IDB_IPTV_FAVORITES_KEY, bounded);

  const serialized = JSON.stringify(bounded);
  try {
    localStorage.setItem(IPTV_FAVORITES_STORAGE_KEY, serialized);
  } catch {
    try {
      localStorage.removeItem('stream-hub-night-filter-badge-mem-v6');
      localStorage.removeItem('stream-hub-night-filter-pool-cache-v1');
      localStorage.removeItem('stream-hub-night-fastboot-v1');
      localStorage.setItem(IPTV_FAVORITES_STORAGE_KEY, serialized);
    } catch {
      // IndexedDB and authoritativeFavoritesRam retain full 5,000 list
    }
  }
}

export function loadIptvFavorites(): IptvFavoriteItem[] {
  if (authoritativeFavoritesRam !== null) {
    return authoritativeFavoritesRam;
  }
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(IPTV_FAVORITES_STORAGE_KEY);
    if (!raw) {
      authoritativeFavoritesRam = [];
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      authoritativeFavoritesRam = [];
      return [];
    }
    const valid = parsed.filter(
      (x): x is IptvFavoriteItem =>
        Boolean(
          x && typeof x === 'object' && typeof (x as IptvFavoriteItem).favKey === 'string',
        ),
    );
    const deduped = deduplicateFavoritesByCanonicalIdentity(valid);
    authoritativeFavoritesRam = deduped;
    return deduped;
  } catch {
    authoritativeFavoritesRam = [];
    return [];
  }
}

export function hydrateIptvFavoritesFromIdb(
  onUpdated?: (merged: IptvFavoriteItem[]) => void,
): void {
  if (typeof window === 'undefined' || favoritesIdbHydrationStarted) return;
  favoritesIdbHydrationStarted = true;
  void idbGetJson<IptvFavoriteItem[]>(IDB_IPTV_FAVORITES_KEY).then((idbList) => {
    if (!Array.isArray(idbList) || idbList.length === 0) {
      const cur = loadIptvFavorites();
      if (cur.length > 0) {
        void idbSetJson(IDB_IPTV_FAVORITES_KEY, cur);
      }
      return;
    }
    const cur = loadIptvFavorites();
    if (idbList.length > cur.length) {
      const merged = deduplicateFavoritesByCanonicalIdentity([...cur, ...idbList]);
      writeFavoritesToBrowserStorages(merged);
      onUpdated?.(merged);
    }
  });
}

export function doesFavoriteMatchCandidate(
  fav: IptvFavoriteItem,
  candidate: {
    favKey?: string;
    kind: 'live' | 'vod';
    name: string;
    streamUrl?: string;
  },
): boolean {
  if (fav.kind !== candidate.kind) return false;
  if (candidate.favKey && fav.favKey === candidate.favKey) return true;
  if (candidate.streamUrl) {
    if (fav.streamUrl === candidate.streamUrl) return true;
    if ((fav.backupStreams ?? []).some((b) => b.streamUrl === candidate.streamUrl)) {
      return true;
    }
  }
  const favCanon = fav.canonicalId || buildFavoriteCanonicalIdentityKey(fav.kind, fav.name);
  const candCanon = buildFavoriteCanonicalIdentityKey(candidate.kind, candidate.name);
  return Boolean(favCanon && candCanon && favCanon === candCanon);
}

export function toggleIptvFavoriteItem(
  item: Omit<IptvFavoriteItem, 'addedAt'>,
  currentListOverride?: ReadonlyArray<IptvFavoriteItem>,
): IptvFavoriteItem[] {
  const baseList = currentListOverride ? [...currentListOverride] : loadIptvFavorites();
  const exists = baseList.some((f) => doesFavoriteMatchCandidate(f, item));
  const canonicalId = buildFavoriteCanonicalIdentityKey(item.kind, item.name);
  const stableFavKey = canonicalId ? `id:${canonicalId}` : item.favKey;

  const next = exists
    ? baseList.filter((f) => !doesFavoriteMatchCandidate(f, item))
    : [
        enrichIptvFavoriteItem({
          ...item,
          favKey: stableFavKey,
          ...(canonicalId ? { canonicalId } : {}),
        }),
        ...baseList,
      ].slice(0, MAX_IPTV_FAVORITES_POOL);

  writeFavoritesToBrowserStorages(next);
  return next;
}

export function getIptvAutoHuntEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(IPTV_AUTO_HUNT_ENABLED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setIptvAutoHuntEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(IPTV_AUTO_HUNT_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore
  }
}

export function getLastAutoHuntTimestamp(): number {
  if (typeof window === 'undefined') return 0;
  try {
    return Number.parseInt(localStorage.getItem(IPTV_LAST_HUNT_TS_KEY) || '0', 10) || 0;
  } catch {
    return 0;
  }
}

export function setLastAutoHuntTimestamp(ts: number): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(IPTV_LAST_HUNT_TS_KEY, String(ts));
  } catch {
    // Ignore
  }
}

// -------------------------------------------------------------------------
// Yapistirilan Metin / get.php / Host+User+Pass / M3U Ayiklayici (Istemci Tarafi)
// -------------------------------------------------------------------------
function normalizeHostClient(rawHost: string): string {
  let clean = rawHost.trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (!/^https?:\/\//i.test(clean)) {
    clean = `http://${clean}`;
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '';
  }
}

export function parsePastedIptvInput(
  rawText: string,
  sourceLabel = 'Manuel',
): IptvServerEntry[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  const isManualOrigin = sourceLabel === 'Manuel';

  if (trimmed.startsWith('#EXTM3U') || trimmed.includes('#EXTINF:')) {
    return [
      {
        id: crypto.randomUUID(),
        kind: 'local-m3u',
        name: `Yapistirilan M3U Listesi (${new Date().toLocaleTimeString('tr-TR', {
          hour: '2-digit',
          minute: '2-digit',
        })})`,
        localM3uContent: trimmed,
        sourceLabel,
        ...(isManualOrigin ? { manualAdded: true } : {}),
        addedAt: Date.now(),
      },
    ];
  }

  const found: IptvServerEntry[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (draft: Omit<IptvServerEntry, 'id' | 'addedAt'>) => {
    const k = buildIptvServerKey(draft);
    if (seenKeys.has(k)) return;
    seenKeys.add(k);
    found.push({
      ...draft,
      ...(isManualOrigin ? { manualAdded: true } : {}),
      id: crypto.randomUUID(),
      addedAt: Date.now(),
    });
  };

  const urls = trimmed.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  for (const rawU of urls) {
    const cleanU = rawU.replace(/[),;'"\]>]+$/, '');
    try {
      const parsed = new URL(cleanU);
      const uParam = parsed.searchParams.get('username') || parsed.searchParams.get('user');
      const pParam = parsed.searchParams.get('password') || parsed.searchParams.get('pass');
      if (uParam && pParam) {
        const host = `${parsed.protocol}//${parsed.host}`;
        pushUnique({
          kind: 'xtream',
          name: `${parsed.host} (${uParam})`,
          host,
          username: uParam.trim(),
          password: pParam.trim(),
          sourceLabel,
        });
        continue;
      }

      if (
        /\.(m3u|m3u8)($|\?)/i.test(cleanU) ||
        /pastebin\.com\/raw\//i.test(cleanU) ||
        /rentry\.(co|org)\/[^/]+\/raw/i.test(cleanU) ||
        /raw\.githubusercontent\.com\//i.test(cleanU)
      ) {
        const pathParts = parsed.pathname.split('/').filter(Boolean);
        const fileSlug = pathParts[pathParts.length - 1]?.slice(0, 28) || 'M3U Liste';
        pushUnique({
          kind: 'm3u',
          name: `${parsed.hostname} • ${fileSlug}`,
          m3uUrl: parsed.href,
          sourceLabel,
        });
      }
    } catch {
      // Ignore invalid URL
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const hostRe =
    /(?:^|\b)(?:host|panel|server|sunucu|url|adres|portal|dns|xtream)\s*[:=➤►\-]+\s*(https?:\/\/[^\s"'<>]+|[a-zA-Z0-9.-]+:\d{2,5})/i;
  const bareHostRe = /^(https?:\/\/[a-zA-Z0-9.-]+(?::\d{2,5})?)\/?$/;
  const userRe =
    /(?:^|\b)(?:user(?:name)?|kullan[ıi]c[ıi](?:\s*ad[ıi])?|login|hesap|usr|id)\s*[:=➤►\-]+\s*([^\s"'<>:;]+)/i;
  const passRe =
    /(?:^|\b)(?:pass(?:word)?|[şs]ifre|parola|pwd|key)\s*[:=➤►\-]+\s*([^\s"'<>:;]+)/i;

  let curHost = '';
  let curUser = '';
  let curPass = '';

  for (const line of lines) {
    const inlineH = line.match(/https?:\/\/[a-zA-Z0-9.-]+(?::\d{2,5})?/i);
    const uM = line.match(userRe);
    const pM = line.match(passRe);

    if (inlineH && uM && pM) {
      const h = normalizeHostClient(inlineH[0]);
      if (h) {
        pushUnique({
          kind: 'xtream',
          name: `${h.replace(/^https?:\/\//i, '')} (${uM[1]})`,
          host: h,
          username: uM[1].trim(),
          password: pM[1].trim(),
          sourceLabel,
        });
        continue;
      }
    }

    const hM = line.match(hostRe) || line.match(bareHostRe);
    if (hM?.[1] && !/get\.php/i.test(line)) {
      const h = normalizeHostClient(hM[1]);
      if (h) {
        curHost = h;
        curUser = '';
        curPass = '';
      }
    }
    if (uM?.[1]) curUser = uM[1].trim();
    if (pM?.[1]) curPass = pM[1].trim();

    if (curHost && curUser && curPass) {
      pushUnique({
        kind: 'xtream',
        name: `${curHost.replace(/^https?:\/\//i, '')} (${curUser})`,
        host: curHost,
        username: curUser,
        password: curPass,
        sourceLabel,
      });
      curUser = '';
      curPass = '';
    }
  }

  // 3. STB Portal (/c/, /stalker_portal/c/, portal.php) + Coklu Cihaz Profili (MAC) Havuz Ayiklayici
  const portalMap = new Map<string, { portalUrl: string; macs: string[] }>();
  const macGlobalRe = /\b([0-9A-Fa-f]{2}(?:[:\-][0-9A-Fa-f]{2}){5})\b/g;
  const portalUrlInLineRe =
    /https?:\/\/[a-zA-Z0-9.-]+(?::\d{2,5})?(?:\/(?:stalker_portal\/c|c|portal\.php|server\/load\.php|stalker_portal)[^\s"'<>]*)?\/?/i;

  let activePortal = '';
  let linesSincePortal = 0;

  for (const line of lines) {
    const urlM = line.match(portalUrlInLineRe);
    const hasPortalHint =
      /\b(?:portal|stalker|ministra|mag|stb)\b/i.test(line) ||
      /\/(?:c|stalker_portal|portal\.php)\b/i.test(line);

    if (urlM && (hasPortalHint || !userRe.test(line))) {
      const cleanedU = urlM[0].replace(/[),;'"\]>]+$/, '');
      if (!/get\.php|plus\.php|\.(?:m3u|m3u8|ts|mp4|mkv)($|\?)/i.test(cleanedU)) {
        const normP = normalizePortalUrlClient(cleanedU);
        if (normP) {
          activePortal = normP;
          linesSincePortal = 0;
        }
      }
    }

    const macMatches = Array.from(line.matchAll(macGlobalRe));
    if (macMatches.length > 0 && activePortal) {
      const pKey = activePortal.toLowerCase().replace(/\/+$/, '');
      const entry = portalMap.get(pKey) ?? { portalUrl: activePortal, macs: [] };
      for (const mm of macMatches) {
        const fmtMac = normalizeMacAddressClient(mm[1]);
        if (fmtMac && !entry.macs.includes(fmtMac) && entry.macs.length < 40) {
          entry.macs.push(fmtMac);
        }
      }
      portalMap.set(pKey, entry);
      linesSincePortal = 0;
      continue;
    }

    if (activePortal) {
      linesSincePortal += 1;
      if (linesSincePortal > 40) {
        activePortal = '';
      }
    }
  }

  for (const pGroup of portalMap.values()) {
    if (pGroup.macs.length === 0) continue;
    const hostTitle = pGroup.portalUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    pushUnique({
      kind: 'portal',
      name: `🎹 ${hostTitle} (${pGroup.macs.length} MAC)`,
      portalUrl: pGroup.portalUrl,
      macs: pGroup.macs,
      sourceLabel,
    });
  }

  if (found.length === 0) {
    const singleNormalized = normalizeUrl(trimmed.split(/\s+/)[0] || '');
    if (isValidUrl(singleNormalized) && !/\/c\/?$|portal\.php$/i.test(singleNormalized)) {
      try {
        const p = new URL(singleNormalized);
        pushUnique({
          kind: 'm3u',
          name: `${p.hostname} • M3U`,
          m3uUrl: p.href,
          sourceLabel,
        });
      } catch {
        // Ignore
      }
    }
  }

  return found;
}

// Canli TV -> Anlik Link kutusuna yanlislikla get.php?username=... veya Portal+MAC paketi
// yapistirildiginda tekil video sanip hata vermek yerine dogrudan 📡 IPTV gezginine yonlendirir:
export function stageManualIptvPasteForHub(rawInput: string): boolean {
  const trimmed = rawInput.trim();
  if (!trimmed) return false;

  const isMultiChannelIptvPayload =
    trimmed.startsWith('#EXTM3U') ||
    trimmed.includes('#EXTINF:') ||
    /(?:get|plus)\.php\?[^#\s]*username=/i.test(trimmed) ||
    (/\b([0-9A-Fa-f]{2}(?:[:\-][0-9A-Fa-f]{2}){5})\b/.test(trimmed) &&
      /https?:\/\//i.test(trimmed));

  if (!isMultiChannelIptvPayload) return false;

  const parsed = parsePastedIptvInput(trimmed, 'Manuel');
  if (parsed.length === 0) return false;

  const prev = iptvRuntimeCache.stagedExtensionBatch;
  const byKey = new Map<string, IptvServerEntry>();
  for (const s of [...parsed, ...prev.servers]) {
    byKey.set(buildIptvServerKey(s), s);
  }
  iptvRuntimeCache.stagedExtensionBatch = {
    servers: Array.from(byKey.values()),
    trackedSources: prev.trackedSources,
  };

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('izle-staged-iptv-ready'));
  }
  return true;
}

// -------------------------------------------------------------------------
// Ham .M3U Icerigini Klasorlu (group-title) ve Tiklanabilir Kataloga Cevirici
// (Sahte ayrac satirlari kullanici istegiyle GIZLENMEZ, oldugu yerde korunur!)
// -------------------------------------------------------------------------
export function parseRawM3uToFoldersAndItems(rawM3u: string): ParsedRawM3uCatalog {
  const lines = rawM3u.split(/\r?\n/);
  const itemsByFolder: Record<string, IptvCatalogItem[]> = {};
  const allItems: IptvCatalogItem[] = [];
  const folderOrder: string[] = [];

  let pending: {
    name: string;
    poster: string;
    group: string;
  } | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;

    if (trimmed.startsWith('#EXTINF:')) {
      const logoM = trimmed.match(/tvg-logo="([^"]+)"/i);
      const groupM = trimmed.match(/group-title="([^"]+)"/i);
      const commaIdx = trimmed.lastIndexOf(',');
      const rawTitle = commaIdx >= 0 ? trimmed.slice(commaIdx + 1).trim() : 'Medya';

      pending = {
        name: rawTitle || 'Medya',
        poster: logoM ? logoM[1].trim() : '',
        group: groupM && groupM[1].trim() ? groupM[1].trim() : 'Genel Liste',
      };
      continue;
    }

    if (trimmed.startsWith('#')) continue;

    const normalized = normalizeUrl(trimmed);
    if (!isValidUrl(normalized)) {
      pending = null;
      continue;
    }

    const cleanPath = normalized.split('?')[0].toLowerCase();
    const extMatch = cleanPath.match(/\.([a-z0-9]{2,5})$/);
    const ext = extMatch ? extMatch[1] : cleanPath.includes('/movie/') ? 'mp4' : 'm3u8';
    const isVod =
      ['mp4', 'mkv', 'avi', 'mov', 'm4v', 'webm'].includes(ext) ||
      cleanPath.includes('/movie/') ||
      cleanPath.includes('/series/');

    const groupName = pending?.group || 'Genel Liste';
    const title = pending?.name || `Kayit #${allItems.length + 1}`;
    const yearMatch = title.match(/\((\d{4})\)/);

    let fallbackSiblingUrl: string | undefined;
    if (!isVod) {
      try {
        const p = new URL(normalized);
        const xtreamLiveTs = p.pathname.match(/^\/live\/([^/]+)\/([^/]+)\/(\d+)\.ts$/i);
        const xtreamBare = p.pathname.match(/^\/([^/]+)\/([^/]+)\/(\d+)$/);
        const xtreamHls = p.pathname.match(/^\/live\/([^/]+)\/([^/]+)\/(\d+)\.m3u8$/i);

        if (xtreamLiveTs) {
          const [, u, pw, sid] = xtreamLiveTs;
          fallbackSiblingUrl = `${p.origin}/live/${u}/${pw}/${sid}.m3u8`;
        } else if (xtreamBare) {
          const [, u, pw, sid] = xtreamBare;
          fallbackSiblingUrl = `${p.origin}/live/${u}/${pw}/${sid}.m3u8`;
        } else if (xtreamHls) {
          const [, u, pw, sid] = xtreamHls;
          fallbackSiblingUrl = `${p.origin}/live/${u}/${pw}/${sid}.ts`;
        }
      } catch {
        fallbackSiblingUrl = undefined;
      }
    }

    const item: IptvCatalogItem = {
      id: `m3u-${allItems.length}`,
      kind: isVod ? 'vod' : 'live',
      name: title,
      poster: pending?.poster || '',
      rating: '',
      year: yearMatch ? yearMatch[1] : '',
      ext,
      streamUrl: normalized,
      ...(fallbackSiblingUrl ? { fallbackTsUrl: fallbackSiblingUrl } : {}),
      group: groupName,
    };

    pending = null;
    allItems.push(item);
    if (!itemsByFolder[groupName]) {
      itemsByFolder[groupName] = [];
      folderOrder.push(groupName);
    }
    itemsByFolder[groupName].push(item);

    if (allItems.length >= 4500) {
      break;
    }
  }

  const folders: IptvCategoryFolder[] = folderOrder.map((fName) => ({
    id: fName,
    name: `${fName} (${itemsByFolder[fName].length})`,
    isTurkishPriority: isTurkishPriorityFolder(fName),
  }));

  return { folders, itemsByFolder, allItems };
}

// -------------------------------------------------------------------------
// /api/iptv Istemci Servis Cagrilari & HTTPS Oynatma Hazirlayici
// -------------------------------------------------------------------------
function expandRelativeTunnelUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/api/stream?')) {
    const localOrigin = getActiveLocalStreamEngineOrigin();
    if (localOrigin) {
      return `${localOrigin}${trimmed}`;
    }
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : '';
    return origin ? `${origin}${trimmed}` : trimmed;
  }
  return trimmed;
}

function getIstanbulWorkerForUrl(targetUrl?: string): string {
  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) return '';
  const localOrigin = getActiveLocalStreamEngineOrigin();
  if (localOrigin) return localOrigin;
  const workerOrigin = getHuhuWorkerBaseUrl();
  if (!workerOrigin) return '';
  return isCloudflareSafeStreamPort(targetUrl) ? workerOrigin : '';
}

function isStaticVodStreamCandidate(rawUrl: string): boolean {
  const cleanP = rawUrl.split('?')[0].toLowerCase();
  if (cleanP.includes('/api/stream?')) return false;
  return (
    /\.(mp4|mkv|m4v|mov|webm|avi)$/.test(cleanP) ||
    /\/(?:movie|series)\/[^/]+\/[^/]+\//i.test(cleanP)
  );
}

export function prepareIptvStreamUrlsForPlayer(
  primaryUrl: string,
  fallbackTsUrl?: string,
): string[] {
  const out: string[] = [];
  const localOrigin = getActiveLocalStreamEngineOrigin();
  const quotaShieldOn = isVercelQuotaShieldEnabled();

  if (primaryUrl) {
    const expanded = expandRelativeTunnelUrl(primaryUrl);
    const isVod = isStaticVodStreamCandidate(expanded);

    if (localOrigin) {
      const localTunneled = upgradeRawStreamUrlForHttpsPlayback(expanded, {
        forceProxy: true,
      }).finalUrl;
      // KRITIK v59: VOD filmlerde 1/1 Xtream sunucu koltuk kilidini onleyen 1MB/4MB pencereli
      // Yerel Motor (127.0.0.1:47832 / 47831) akisini HER ZAMAN 1. siraya koy ki TV'de ileri/geri sarma aninda calissin!
      if (isVod && localTunneled) {
        out.push(localTunneled);
      }
      if (isDirectPlainHttpPlaybackAllowed() && !expanded.includes('/api/stream?')) {
        if (!out.includes(expanded)) out.push(expanded);
      }
      if (localTunneled && !out.includes(localTunneled)) {
        out.push(localTunneled);
      }
    } else {
      const cfWorker = getHuhuWorkerBaseUrl();
      const cfOk = Boolean(cfWorker && isCloudflareSafeStreamPort(expanded));

      if (cfOk && isVod) {
        const panelOrigin = !quotaShieldOn ? getPanelSelfOrigin() : '';
        const panelParam = panelOrigin ? `&panel=${encodeURIComponent(panelOrigin)}` : '';
        const workerVodUrl = `${cfWorker}/direct.mp4?u=${toBase64UrlUtf8(
          expanded,
        )}&ua=vlc${panelParam}`;
        out.push(workerVodUrl);
      }

      const up = upgradeRawStreamUrlForHttpsPlayback(expanded).finalUrl;
      if (up && !out.includes(up)) {
        out.push(up);
      } else if (out.length === 0) {
        out.push(expanded);
      }
    }
  }

  if (fallbackTsUrl) {
    const expandedFb = expandRelativeTunnelUrl(fallbackTsUrl);
    if (localOrigin && isDirectPlainHttpPlaybackAllowed() && !expandedFb.includes('/api/stream?')) {
      if (!out.includes(expandedFb)) out.push(expandedFb);
    }
    const upFallback = upgradeRawStreamUrlForHttpsPlayback(expandedFb, {
      forceProxy: Boolean(localOrigin),
    }).finalUrl;
    if (upFallback && !out.includes(upFallback)) {
      out.push(upFallback);
    }
  }
  return out;
}

// -------------------------------------------------------------------------
// Istanbul Cloudflare Worker (Worker v11) uzerinden TR IP Kurtarma & Dogrulama Motoru
// (ABD Vercel veri merkezini engelleyen tr1/tr2/tr3...:8080 yerli panelleri tarayicidan
// dogrudan Cloudflare Istanbul dugumu uzerinden VLC kimligiyle acar!)
// -------------------------------------------------------------------------
function sleepClientMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function fetchTextViaIstanbulWorker(
  workerOrigin: string,
  targetUrl: string,
  timeoutMs = 7500,
): Promise<{ ok: boolean; status: number; text: string }> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const proxyUrl = `${workerOrigin}/direct?u=${toBase64UrlUtf8(targetUrl)}&ua=vlc`;
    const res = await fetch(proxyUrl, {
      method: 'GET',
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok) {
      return { ok: false, status: res.status, text: '' };
    }
    const text = await res.text();
    return { ok: true, status: res.status, text };
  } catch {
    return { ok: false, status: 504, text: '' };
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchXtreamJsonViaIstanbulWorker(
  workerOrigin: string,
  host: string,
  username: string,
  password: string,
  extraParams = '',
  timeoutMs = 7500,
): Promise<{ ok: boolean; data: unknown; cleanHost: string }> {
  const cleanHost = normalizeHostClient(host);
  if (!cleanHost) return { ok: false, data: null, cleanHost: '' };
  const endpoint = `${cleanHost}/player_api.php?username=${encodeURIComponent(
    username,
  )}&password=${encodeURIComponent(password)}${extraParams ? `&${extraParams}` : ''}`;

  const res = await fetchTextViaIstanbulWorker(workerOrigin, endpoint, timeoutMs);
  if (!res.ok || !res.text) return { ok: false, data: null, cleanHost };

  const cleaned = res.text.replace(/^\uFEFF/, '').trim();
  if (!cleaned || cleaned.startsWith('<')) return { ok: false, data: null, cleanHost };

  try {
    let jsonSlice = cleaned;
    const b1 = cleaned.indexOf('{');
    const b2 = cleaned.indexOf('[');
    const startIdx = b1 >= 0 && b2 >= 0 ? Math.min(b1, b2) : Math.max(b1, b2);
    if (startIdx > 0) jsonSlice = cleaned.slice(startIdx);
    return { ok: true, data: JSON.parse(jsonSlice), cleanHost };
  } catch {
    return { ok: false, data: null, cleanHost };
  }
}

function hasValidMediaBytesClient(bytes: Uint8Array): boolean {
  if (!bytes || bytes.byteLength < 188) return false;
  const headText = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(96, bytes.byteLength)))
    .trimStart()
    .toLowerCase();

  if (
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html') ||
    headText.startsWith('{"') ||
    headText.startsWith('error') ||
    headText.startsWith('access denied') ||
    headText.startsWith('forbidden')
  ) {
    return false;
  }
  if (headText.startsWith('#extm3u')) {
    return headText.includes('#extinf') || headText.includes('#ext-x-stream-inf');
  }

  // MPEG-TS 0x47 sync byte
  const limit = Math.min(bytes.byteLength - 188, 376);
  for (let i = 0; i < limit; i += 1) {
    if (bytes[i] === 0x47 && bytes[i + 188] === 0x47) return true;
  }

  // MP4 / fMP4 box
  if (bytes.byteLength >= 12) {
    const box = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
    if (['ftyp', 'moov', 'moof', 'mdat', 'styp', 'free', 'wide'].includes(box)) return true;
  }

  // MKV / WebM EBML
  if (
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return true;
  }

  if (bytes.byteLength >= 512) {
    let binCount = 0;
    for (let i = 0; i < 512; i += 1) {
      if (bytes[i] === 0 || bytes[i] > 127) binCount += 1;
    }
    if (binCount >= 24) return true;
  }
  return false;
}

async function probeSingleStreamViaIstanbulWorker(
  workerOrigin: string,
  streamUrl: string,
  isLive: boolean,
  timeoutMs = 5800,
): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const route = isLive ? 'seg' : 'direct';
    const proxyUrl = `${workerOrigin}/${route}?u=${toBase64UrlUtf8(streamUrl)}&ua=vlc`;
    const res = await fetch(proxyUrl, {
      method: 'GET',
      cache: 'no-store',
      headers: isLive ? {} : { Range: 'bytes=0-16383' },
      signal: ctrl.signal,
    });
    if (!res.ok && res.status !== 206) return false;

    const cType = (res.headers.get('content-type') || '').toLowerCase();
    if (cType.includes('text/html') || cType.includes('application/json')) return false;

    if (!res.body || typeof res.body.getReader !== 'function') {
      const ab = await res.arrayBuffer();
      return hasValidMediaBytesClient(new Uint8Array(ab.slice(0, 4096)));
    }

    const reader = res.body.getReader();
    const parts: Uint8Array[] = [];
    let total = 0;
    try {
      while (total < 4096) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        parts.push(value);
        total += value.byteLength;
        if (total >= 1504) break;
      }
    } finally {
      try {
        await reader.cancel();
      } catch {
        // Ignore
      }
      ctrl.abort();
    }

    const merged = new Uint8Array(total);
    let offset = 0;
    for (const p of parts) {
      merged.set(p, offset);
      offset += p.byteLength;
    }
    return hasValidMediaBytesClient(merged);
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

function pickClientDispersed<T>(arr: T[], maxCount: number): T[] {
  if (arr.length <= maxCount) return [...arr];
  const out: T[] = [];
  const seen = new Set<number>();
  for (let k = 0; k < maxCount; k += 1) {
    const idx = Math.min(arr.length - 1, Math.floor(((k + 0.5) * arr.length) / maxCount));
    if (!seen.has(idx)) {
      seen.add(idx);
      out.push(arr[idx]);
    }
  }
  return out;
}

async function rescueXtreamCheckViaIstanbulWorker(
  workerOrigin: string,
  server: IptvServerEntry,
  shouldProbe: boolean,
): Promise<IptvServerHealth | null> {
  if (!server.host || !server.username || !server.password) return null;
  const now = Date.now();
  const cleanHost = normalizeHostClient(server.host);

  const apiRes = await fetchXtreamJsonViaIstanbulWorker(
    workerOrigin,
    cleanHost,
    server.username,
    server.password,
    '',
    7200,
  );

  // 1. player_api.php kapaliysa get.php M3U listesini Istanbul Worker uzerinden dene!
  if (!apiRes.ok || !apiRes.data || typeof apiRes.data !== 'object') {
    const getPhpCandidates = [
      `${cleanHost}/get.php?username=${encodeURIComponent(
        server.username,
      )}&password=${encodeURIComponent(server.password)}&type=m3u_plus&output=ts`,
      `${cleanHost}/get.php?username=${encodeURIComponent(
        server.username,
      )}&password=${encodeURIComponent(server.password)}&type=m3u`,
    ];

    for (const candUrl of getPhpCandidates) {
      const m3uRes = await fetchTextViaIstanbulWorker(workerOrigin, candUrl, 8000);
      if (
        m3uRes.ok &&
        m3uRes.text &&
        (m3uRes.text.includes('#EXTM3U') || m3uRes.text.includes('#EXTINF:'))
      ) {
        const parsedCatalog = parseRawM3uToFoldersAndItems(m3uRes.text);
        if (parsedCatalog.allItems.length > 0) {
          iptvRuntimeCache.parsedM3uByServerKey.set(buildIptvServerKey(server), parsedCatalog);

          let liveWorks: boolean | null = null;
          let vodWorks: boolean | null = null;
          let workingSampleName = '';
          let liveTestedCount = 0;
          let vodTestedCount = 0;

          if (shouldProbe) {
            const liveSamples = pickClientDispersed(
              parsedCatalog.allItems.filter(
                (it) => it.kind === 'live' && !isFakeSeparatorItemTitle(it.name),
              ),
              2,
            );
            const vodSamples = pickClientDispersed(
              parsedCatalog.allItems.filter(
                (it) => it.kind === 'vod' && !isFakeSeparatorItemTitle(it.name),
              ),
              2,
            );

            for (const ls of liveSamples) {
              if (!isCloudflareSafeStreamPort(ls.streamUrl)) continue;
              liveTestedCount += 1;
              const ok = await probeSingleStreamViaIstanbulWorker(
                workerOrigin,
                ls.streamUrl,
                true,
                5600,
              );
              await sleepClientMs(500);
              if (ok) {
                liveWorks = true;
                workingSampleName = ls.name;
                break;
              }
              liveWorks = false;
            }

            for (const vs of vodSamples) {
              if (!isCloudflareSafeStreamPort(vs.streamUrl)) continue;
              vodTestedCount += 1;
              const ok = await probeSingleStreamViaIstanbulWorker(
                workerOrigin,
                vs.streamUrl,
                false,
                5600,
              );
              await sleepClientMs(500);
              if (ok) {
                vodWorks = true;
                if (!workingSampleName) workingSampleName = vs.name;
                break;
              }
              vodWorks = false;
            }
          }

          return {
            checkedAt: now,
            reachable: true,
            active: true,
            status: 'M3U_FALLBACK',
            m3uFallbackUrl: candUrl,
            activeCons: 0,
            maxCons: 1,
            expAtMs: null,
            verifiedVia: 'istanbul-worker',
            streamProbed: shouldProbe && liveTestedCount + vodTestedCount > 0,
            liveWorks,
            vodWorks,
            liveTestedCount,
            vodTestedCount,
            workingSampleName,
          };
        }
      }
    }
    return null;
  }

  // 2. player_api.php Istanbul Worker uzerinden acildi!
  const rootObj = apiRes.data as {
    user_info?: Record<string, unknown>;
    server_info?: Record<string, unknown>;
  };
  const uInfo = rootObj.user_info ?? {};
  const statusStr = String(uInfo.status ?? 'Active').trim();
  const statusLow = statusStr.toLowerCase();
  const isBadStatus = ['expired', 'banned', 'disabled', 'blocked'].includes(statusLow);
  const authOk =
    Number(uInfo.auth ?? 0) === 1 ||
    statusLow === 'active' ||
    (Boolean(rootObj.server_info) && uInfo.auth !== 0 && !isBadStatus);
  const activeCons = Number.parseInt(String(uInfo.active_cons ?? '0'), 10) || 0;
  const maxCons = Math.max(1, Number.parseInt(String(uInfo.max_connections ?? '1'), 10) || 1);
  const expRaw = uInfo.exp_date ? Number.parseInt(String(uInfo.exp_date), 10) : 0;
  const expAtMs = expRaw > 100000000 ? expRaw * 1000 : null;
  const isExpired = expAtMs !== null && expAtMs < now;
  const accountActive = authOk && !isBadStatus && !isExpired;

  if (!accountActive || !shouldProbe) {
    return {
      checkedAt: now,
      reachable: true,
      active: accountActive,
      status: isExpired ? 'Expired' : statusStr,
      activeCons,
      maxCons,
      expAtMs,
      isTrial: String(uInfo.is_trial ?? '0') === '1',
      verifiedVia: 'istanbul-worker',
    };
  }

  if (activeCons >= maxCons) {
    return {
      checkedAt: now,
      reachable: true,
      active: true,
      status: statusStr,
      activeCons,
      maxCons,
      expAtMs,
      isTrial: String(uInfo.is_trial ?? '0') === '1',
      streamProbed: false,
      probeUncertainReason: 'seat_busy',
      verifiedVia: 'istanbul-worker',
    };
  }

  // Canli + VOD orneklerini Istanbul Worker uzerinden çekip gerçek video baytlarini dogrula
  const [liveListRes, vodListRes] = await Promise.all([
    fetchXtreamJsonViaIstanbulWorker(
      workerOrigin,
      cleanHost,
      server.username,
      server.password,
      'action=get_live_streams',
      7000,
    ),
    fetchXtreamJsonViaIstanbulWorker(
      workerOrigin,
      cleanHost,
      server.username,
      server.password,
      'action=get_vod_streams',
      7000,
    ),
  ]);

  const rawLives = Array.isArray(liveListRes.data)
    ? (liveListRes.data as Array<Record<string, unknown>>).filter(
        (s) => s?.stream_id && !isFakeSeparatorItemTitle(String(s?.name ?? '')),
      )
    : [];
  const rawVods = Array.isArray(vodListRes.data)
    ? (vodListRes.data as Array<Record<string, unknown>>).filter(
        (s) => s?.stream_id && !isFakeSeparatorItemTitle(String(s?.name ?? s?.title ?? '')),
      )
    : [];

  const pickedLives = pickClientDispersed(rawLives, 3);
  const pickedVods = pickClientDispersed(rawVods, 2);
  const gapMs = maxCons <= 1 ? 650 : 350;

  let liveTestedCount = 0;
  let liveWorks: boolean | null = pickedLives.length > 0 ? false : null;
  let workingSampleName = '';

  for (const lv of pickedLives) {
    const sid = String(lv.stream_id ?? '').trim();
    if (!sid) continue;
    liveTestedCount += 1;
    const tsUrl = `${cleanHost}/live/${encodeURIComponent(server.username)}/${encodeURIComponent(
      server.password,
    )}/${sid}.ts`;
    const ok = await probeSingleStreamViaIstanbulWorker(workerOrigin, tsUrl, true, 5600);
    await sleepClientMs(gapMs);
    if (ok) {
      liveWorks = true;
      workingSampleName = String(lv.name ?? 'Canli').trim();
      break;
    }
  }

  let vodTestedCount = 0;
  let vodWorks: boolean | null = pickedVods.length > 0 ? false : null;

  for (const vd of pickedVods) {
    const sid = String(vd.stream_id ?? '').trim();
    if (!sid) continue;
    vodTestedCount += 1;
    const ext =
      String(vd.container_extension ?? 'mp4')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '') || 'mp4';
    const vodUrl = `${cleanHost}/movie/${encodeURIComponent(
      server.username,
    )}/${encodeURIComponent(server.password)}/${sid}.${ext}`;
    const ok = await probeSingleStreamViaIstanbulWorker(workerOrigin, vodUrl, false, 5600);
    await sleepClientMs(gapMs);
    if (ok) {
      vodWorks = true;
      if (!workingSampleName) {
        workingSampleName = String(vd.name ?? vd.title ?? 'VOD').trim();
      }
      break;
    }
  }

  return {
    checkedAt: now,
    reachable: true,
    active: true,
    status: statusStr,
    activeCons,
    maxCons,
    expAtMs,
    isTrial: String(uInfo.is_trial ?? '0') === '1',
    verifiedVia: 'istanbul-worker',
    streamProbed: liveTestedCount + vodTestedCount > 0,
    liveWorks,
    vodWorks,
    liveTestedCount,
    vodTestedCount,
    workingSampleName,
  };
}

export async function checkXtreamServerHealth(
  server: IptvServerEntry,
  options?: { probeStreams?: boolean },
): Promise<IptvServerHealth> {
  const now = Date.now();
  const shouldProbe = Boolean(options?.probeStreams);

  if (server.kind === 'portal' && server.portalUrl && server.macs && server.macs.length > 0) {
    try {
      const qs = new URLSearchParams({
        action: 'check_portal',
        portal: server.portalUrl,
        macs: server.macs.slice(0, 35).join(','),
        ...(shouldProbe ? { probe: '1' } : {}),
      });
      const res = await fetch(`/api/iptv?${qs.toString()}`, { cache: 'no-store' });
      const data = (await res.json()) as {
        reachable?: boolean;
        active?: boolean;
        status?: string;
        canonicalPortalUrl?: string;
        workingMacs?: string[];
        verifiedMacCount?: number;
        totalMacs?: number;
        activeCons?: number;
        maxCons?: number;
        expAtMs?: number | null;
        streamProbed?: boolean;
        liveWorks?: boolean | null;
        vodWorks?: boolean | null;
        liveTestedCount?: number;
        vodTestedCount?: number;
        workingSampleName?: string;
      };

      const workingMacs = Array.isArray(data?.workingMacs)
        ? data.workingMacs.map((m) => normalizeMacAddressClient(m)).filter(Boolean)
        : undefined;

      return {
        checkedAt: now,
        reachable: Boolean(data?.reachable),
        active: Boolean(data?.active),
        status: String(data?.status || 'Offline'),
        activeCons: Number(data?.activeCons ?? 0),
        maxCons: Number(data?.maxCons ?? Math.max(1, server.macs.length)),
        expAtMs: typeof data?.expAtMs === 'number' ? data.expAtMs : null,
        verifiedMacCount:
          typeof data?.verifiedMacCount === 'number'
            ? data.verifiedMacCount
            : server.health?.verifiedMacCount,
        totalMacs:
          typeof data?.totalMacs === 'number' ? data.totalMacs : server.macs.length,
        workingMacs,
        canonicalPortalUrl:
          typeof data?.canonicalPortalUrl === 'string' ? data.canonicalPortalUrl : undefined,
        streamProbed: shouldProbe ? Boolean(data?.streamProbed) : server.health?.streamProbed,
        liveWorks: shouldProbe
          ? typeof data?.liveWorks === 'boolean'
            ? data.liveWorks
            : null
          : server.health?.liveWorks,
        vodWorks: shouldProbe
          ? typeof data?.vodWorks === 'boolean'
            ? data.vodWorks
            : null
          : server.health?.vodWorks,
        liveTestedCount: shouldProbe
          ? Number(data?.liveTestedCount ?? 0)
          : server.health?.liveTestedCount,
        vodTestedCount: shouldProbe
          ? Number(data?.vodTestedCount ?? 0)
          : server.health?.vodTestedCount,
        workingSampleName: shouldProbe
          ? typeof data?.workingSampleName === 'string'
            ? data.workingSampleName
            : ''
          : server.health?.workingSampleName,
      };
    } catch {
      return {
        checkedAt: now,
        reachable: false,
        active: false,
        status: 'Offline',
        activeCons: 0,
        maxCons: server.macs.length,
        expAtMs: null,
      };
    }
  }

  if (server.kind === 'm3u' && server.m3uUrl) {
    if (!shouldProbe) {
      return (
        server.health ?? {
          checkedAt: now,
          reachable: true,
          active: true,
          status: 'M3U',
          activeCons: 0,
          maxCons: 1,
          expAtMs: null,
        }
      );
    }

    try {
      const qs = new URLSearchParams({
        action: 'probe_m3u',
        url: server.m3uUrl,
      });
      const res = await fetch(`/api/iptv?${qs.toString()}`, { cache: 'no-store' });
      const data = (await res.json()) as {
        reachable?: boolean;
        active?: boolean;
        status?: string;
        streamProbed?: boolean;
        liveWorks?: boolean | null;
        vodWorks?: boolean | null;
        liveTestedCount?: number;
        vodTestedCount?: number;
        workingSampleName?: string;
      };
      return {
        checkedAt: now,
        reachable: Boolean(data?.reachable),
        active: Boolean(data?.active),
        status: String(data?.status || 'M3U'),
        activeCons: 0,
        maxCons: 1,
        expAtMs: null,
        streamProbed: Boolean(data?.streamProbed),
        liveWorks: typeof data?.liveWorks === 'boolean' ? data.liveWorks : null,
        vodWorks: typeof data?.vodWorks === 'boolean' ? data.vodWorks : null,
        liveTestedCount: Number(data?.liveTestedCount ?? 0),
        vodTestedCount: Number(data?.vodTestedCount ?? 0),
        workingSampleName:
          typeof data?.workingSampleName === 'string' ? data.workingSampleName : '',
      };
    } catch {
      return {
        checkedAt: now,
        reachable: false,
        active: false,
        status: 'Offline',
        activeCons: 0,
        maxCons: 1,
        expAtMs: null,
      };
    }
  }

  if (server.kind !== 'xtream' || !server.host || !server.username || !server.password) {
    return {
      checkedAt: now,
      reachable: true,
      active: true,
      status: 'M3U',
      activeCons: 0,
      maxCons: 1,
      expAtMs: null,
    };
  }

  const isManualServer = Boolean(server.manualAdded || server.sourceLabel === 'Manuel');
  const istWorker = getIstanbulWorkerForUrl(server.host);

  try {
    const qs = new URLSearchParams({
      action: 'check_xtream',
      host: server.host,
      username: server.username,
      password: server.password,
      ...(shouldProbe ? { probe: '1' } : {}),
    });
    const res = await fetch(`/api/iptv?${qs.toString()}`, { cache: 'no-store' });
    const data = (await res.json()) as {
      reachable?: boolean;
      active?: boolean;
      status?: string;
      m3uFallbackUrl?: string;
      cloudBlockedPossible?: boolean;
      probeUncertainReason?: 'cloud_geo_block' | 'seat_busy';
      activeCons?: number;
      maxCons?: number;
      expAtMs?: number | null;
      isTrial?: boolean;
      streamProbed?: boolean;
      liveWorks?: boolean | null;
      vodWorks?: boolean | null;
      liveTestedCount?: number;
      vodTestedCount?: number;
      workingSampleName?: string;
    };

    const vercelFailedToPlay =
      !data?.reachable ||
      (Boolean(data?.active) &&
        shouldProbe &&
        data?.liveWorks !== true &&
        data?.vodWorks !== true &&
        data?.probeUncertainReason !== 'seat_busy');

    // 1. ABD Vercel sunucusu ulasamadiysa veya yayin bayti alamadiysa (TR IP kilidi!),
    //    mevcut Cloudflare Worker'in ISTANBUL dugumu uzerinden gercek zamanli kurtar!
    if (vercelFailedToPlay && istWorker) {
      const rescued = await rescueXtreamCheckViaIstanbulWorker(istWorker, server, shouldProbe);
      if (rescued && rescued.reachable) {
        // Eger Istanbul Worker'dan da hem API acik hem bulut IP engeli varsa manuel yapistirmada kilitli damgasi vurma
        if (
          isManualServer &&
          rescued.active &&
          shouldProbe &&
          rescued.liveWorks !== true &&
          rescued.vodWorks !== true &&
          !rescued.probeUncertainReason
        ) {
          return {
            ...rescued,
            streamProbed: false,
            probeUncertainReason: 'cloud_geo_block',
          };
        }
        return rescued;
      }
    }

    // 2. Kullanici kendi oynaticisinda calistigini bildigi bir linki MANUEL yapistirdiysa ve
    //    bulut veri merkezi IP'si engellendiyse (Invalid/Expired degilse!), "Calismiyor" damgasi VURMA!
    if (!data?.reachable && isManualServer && data?.cloudBlockedPossible) {
      return {
        checkedAt: now,
        reachable: true,
        active: true,
        status: 'GeoProtected',
        activeCons: 0,
        maxCons: 1,
        expAtMs: null,
        streamProbed: false,
        probeUncertainReason: 'cloud_geo_block',
      };
    }

    const uncertainReason: 'cloud_geo_block' | 'seat_busy' | undefined =
      data?.probeUncertainReason ??
      (isManualServer &&
      Boolean(data?.active) &&
      shouldProbe &&
      data?.liveWorks !== true &&
      data?.vodWorks !== true
        ? 'cloud_geo_block'
        : undefined);

    return {
      checkedAt: now,
      reachable: Boolean(data?.reachable),
      active: Boolean(data?.active),
      status: String(data?.status || 'Offline'),
      activeCons: Number(data?.activeCons ?? 0),
      maxCons: Number(data?.maxCons ?? 1),
      expAtMs: typeof data?.expAtMs === 'number' ? data.expAtMs : null,
      isTrial: Boolean(data?.isTrial),
      verifiedVia: 'vercel',
      ...(typeof data?.m3uFallbackUrl === 'string' && data.m3uFallbackUrl
        ? { m3uFallbackUrl: data.m3uFallbackUrl }
        : {}),
      ...(uncertainReason ? { probeUncertainReason: uncertainReason } : {}),
      streamProbed: uncertainReason
        ? false
        : shouldProbe
        ? Boolean(data?.streamProbed)
        : server.health?.streamProbed,
      liveWorks: shouldProbe
        ? typeof data?.liveWorks === 'boolean'
          ? data.liveWorks
          : null
        : server.health?.liveWorks,
      vodWorks: shouldProbe
        ? typeof data?.vodWorks === 'boolean'
          ? data.vodWorks
          : null
        : server.health?.vodWorks,
      liveTestedCount: shouldProbe
        ? Number(data?.liveTestedCount ?? 0)
        : server.health?.liveTestedCount,
      vodTestedCount: shouldProbe
        ? Number(data?.vodTestedCount ?? 0)
        : server.health?.vodTestedCount,
      workingSampleName: shouldProbe
        ? typeof data?.workingSampleName === 'string'
          ? data.workingSampleName
          : ''
        : server.health?.workingSampleName,
    };
  } catch {
    if (istWorker) {
      const rescued = await rescueXtreamCheckViaIstanbulWorker(istWorker, server, shouldProbe);
      if (rescued) return rescued;
    }
    if (isManualServer) {
      return {
        checkedAt: now,
        reachable: true,
        active: true,
        status: 'GeoProtected',
        activeCons: 0,
        maxCons: 1,
        expAtMs: null,
        streamProbed: false,
        probeUncertainReason: 'cloud_geo_block',
      };
    }
    return {
      checkedAt: now,
      reachable: false,
      active: false,
      status: 'Offline',
      activeCons: 0,
      maxCons: 1,
      expAtMs: null,
    };
  }
}

export function parseBulkHunterTargetsInput(
  rawText: string,
  customLabel = '',
): Array<{ rawTarget: string; label: string }> {
  const tokens = rawText
    .split(/[\r\n,;\s]+/)
    .map((t) => t.trim().replace(/[)>\]"']+$/, ''))
    .filter(Boolean);

  const out: Array<{ rawTarget: string; label: string }> = [];
  const seen = new Set<string>();

  for (const tok of tokens) {
    let normalized = '';
    let autoLabel = '';

    if (/^@[a-zA-Z0-9_]{4,64}$/.test(tok)) {
      normalized = tok;
      autoLabel = tok;
    } else if (/^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/(?:s\/)?([a-zA-Z0-9_]{4,64})/i.test(tok)) {
      const m = tok.match(/(?:t\.me|telegram\.me)\/(?:s\/)?([a-zA-Z0-9_]{4,64})/i);
      if (m?.[1] && m[1].toLowerCase() !== 'joinchat') {
        normalized = `@${m[1]}`;
        autoLabel = `@${m[1]}`;
      }
    } else if (/^https?:\/\//i.test(tok) || /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\/.+/.test(tok)) {
      const withProto = /^https?:\/\//i.test(tok) ? tok : `https://${tok}`;
      try {
        const p = new URL(withProto);
        normalized = p.href;
        const slug = p.pathname.split('/').filter(Boolean).pop()?.slice(0, 22) || '';
        autoLabel = slug ? `${p.hostname.replace(/^www\./, '')}/${slug}` : p.hostname;
      } catch {
        normalized = '';
      }
    }

    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    out.push({
      rawTarget: normalized,
      label: tokens.length === 1 && customLabel.trim() ? customLabel.trim() : autoLabel,
    });
  }

  return out;
}

// -------------------------------------------------------------------------
// Chrome Eklentisi v6 (Izle Medya & Forum IPTV Avcisi) Kopru Fonksiyonlari
// Sifreli forumlari, Cloudflare Turnstile korumali konulari ve kapali Telegram Web
// sekmelerini kullanicinin kendi tarayici oturumuyla tarayip panele & LG TV'ye aktarir!
// -------------------------------------------------------------------------
type RawBridgeXtreamEntry = {
  name?: string;
  host?: string;
  username?: string;
  password?: string;
  sourceLabel?: string;
};

type RawBridgeM3uEntry = {
  name?: string;
  m3uUrl?: string;
  sourceLabel?: string;
};

type RawBridgePortalEntry = {
  name?: string;
  portalUrl?: string;
  macs?: string[];
  sourceLabel?: string;
};

function convertBridgeListsToServerEntries(
  xtreamList: RawBridgeXtreamEntry[] | undefined,
  m3uList: RawBridgeM3uEntry[] | undefined,
  fallbackLabel: string,
  portalList?: RawBridgePortalEntry[],
): IptvServerEntry[] {
  const out: IptvServerEntry[] = [];
  const seen = new Set<string>();
  const now = Date.now();

  for (const x of xtreamList ?? []) {
    const host = typeof x?.host === 'string' ? x.host.trim() : '';
    const username = typeof x?.username === 'string' ? x.username.trim() : '';
    const password = typeof x?.password === 'string' ? x.password.trim() : '';
    if (!host || !username || !password) continue;
    const label = (typeof x.sourceLabel === 'string' && x.sourceLabel.trim()) || fallbackLabel;
    const draft: IptvServerEntry = {
      id: crypto.randomUUID(),
      kind: 'xtream',
      name:
        (typeof x.name === 'string' && x.name.trim()) ||
        `${host.replace(/^https?:\/\//i, '')} (${username})`,
      host,
      username,
      password,
      sourceLabel: label,
      addedAt: now,
    };
    const key = buildIptvServerKey(draft);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(draft);
    }
  }

  for (const m of m3uList ?? []) {
    const m3uUrl = typeof m?.m3uUrl === 'string' ? m.m3uUrl.trim() : '';
    if (!m3uUrl || !/^https?:\/\//i.test(m3uUrl)) continue;
    const label = (typeof m.sourceLabel === 'string' && m.sourceLabel.trim()) || fallbackLabel;
    const draft: IptvServerEntry = {
      id: crypto.randomUUID(),
      kind: 'm3u',
      name: (typeof m.name === 'string' && m.name.trim()) || `${label} • M3U`,
      m3uUrl,
      sourceLabel: label,
      addedAt: now,
    };
    const key = buildIptvServerKey(draft);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(draft);
    }
  }

  for (const p of portalList ?? []) {
    const rawP = typeof p?.portalUrl === 'string' ? p.portalUrl.trim() : '';
    const normP = normalizePortalUrlClient(rawP);
    const macs = Array.isArray(p?.macs)
      ? Array.from(new Set(p.macs.map((m) => normalizeMacAddressClient(m)).filter(Boolean))).slice(
          0,
          40,
        )
      : [];
    if (!normP || macs.length === 0) continue;
    const label = (typeof p.sourceLabel === 'string' && p.sourceLabel.trim()) || fallbackLabel;
    const hostTitle = normP.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const draft: IptvServerEntry = {
      id: crypto.randomUUID(),
      kind: 'portal',
      name: `🎹 ${hostTitle} (${macs.length} MAC)`,
      portalUrl: normP,
      macs,
      sourceLabel: label,
      addedAt: now,
    };
    const key = buildIptvServerKey(draft);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(draft);
    }
  }

  return out;
}

export function isChromeForumHunterAvailable(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.documentElement?.dataset?.izleForumHunter);
}

export function subscribeChromeForumHunter(
  onChange: (available: boolean) => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined;

  const sync = () => {
    onChange(isChromeForumHunterAvailable());
  };

  sync();
  window.addEventListener('izle-huhu-bridge-ready', sync);
  const pollTimer = window.setTimeout(sync, 950);

  return () => {
    window.removeEventListener('izle-huhu-bridge-ready', sync);
    window.clearTimeout(pollTimer);
  };
}

let inFlightExtensionPullPromise: Promise<boolean> | null = null;

export function hasStagedExtensionIptvBatch(): boolean {
  return (
    iptvRuntimeCache.stagedExtensionBatch.servers.length > 0 ||
    iptvRuntimeCache.stagedExtensionBatch.trackedSources.length > 0
  );
}

export function consumeStagedExtensionIptvBatch(): StagedExtensionIptvBatch {
  const current = iptvRuntimeCache.stagedExtensionBatch;
  iptvRuntimeCache.stagedExtensionBatch = {
    servers: [],
    trackedSources: [],
  };
  return current;
}

export function pullAndStageExtensionIptvQueue(): Promise<boolean> {
  if (typeof window === 'undefined' || !isChromeForumHunterAvailable()) {
    return Promise.resolve(hasStagedExtensionIptvBatch());
  }
  if (inFlightExtensionPullPromise) {
    return inFlightExtensionPullPromise;
  }

  inFlightExtensionPullPromise = new Promise<boolean>((resolve) => {
    const reqId = `pull-iptv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let settled = false;

    const finish = (foundAny: boolean) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', handleMsg);
      inFlightExtensionPullPromise = null;
      if (foundAny) {
        window.dispatchEvent(new CustomEvent('izle-staged-iptv-ready'));
      }
      resolve(foundAny || hasStagedExtensionIptvBatch());
    };

    const handleMsg = (event: MessageEvent) => {
      if (settled || event.source !== window) return;
      const data = event.data as {
        type?: string;
        reqId?: string;
        xtreamServers?: RawBridgeXtreamEntry[];
        m3uPlaylists?: RawBridgeM3uEntry[];
        portalServers?: RawBridgePortalEntry[];
        trackedSources?: Array<{ rawTarget?: string; label?: string }>;
      } | null;
      if (!data || data.type !== 'IZLE_PULL_PENDING_IPTV_RES' || data.reqId !== reqId) {
        return;
      }

      const incomingServers = convertBridgeListsToServerEntries(
        data.xtreamServers,
        data.m3uPlaylists,
        'Chrome Avcisi',
        data.portalServers,
      );
      const incomingTracked: StagedExtensionTrackedSource[] = [];
      for (const ts of data.trackedSources ?? []) {
        const rt = typeof ts?.rawTarget === 'string' ? ts.rawTarget.trim() : '';
        if (!rt) continue;
        incomingTracked.push({
          rawTarget: rt,
          label:
            (typeof ts?.label === 'string' && ts.label.trim()) ||
            rt.replace(/^https?:\/\/(www\.)?/i, '').slice(0, 28),
        });
      }

      if (incomingServers.length > 0 || incomingTracked.length > 0) {
        const prev = iptvRuntimeCache.stagedExtensionBatch;
        const byServerKey = new Map<string, IptvServerEntry>();
        for (const s of [...prev.servers, ...incomingServers]) {
          byServerKey.set(buildIptvServerKey(s), s);
        }
        const byTargetKey = new Map<string, StagedExtensionTrackedSource>();
        for (const t of [...prev.trackedSources, ...incomingTracked]) {
          byTargetKey.set(t.rawTarget.toLowerCase(), t);
        }
        iptvRuntimeCache.stagedExtensionBatch = {
          servers: Array.from(byServerKey.values()),
          trackedSources: Array.from(byTargetKey.values()),
        };
        finish(true);
      } else {
        finish(false);
      }
    };

    window.addEventListener('message', handleMsg);
    window.postMessage({ type: 'IZLE_PULL_PENDING_IPTV_REQ', reqId }, '*');

    window.setTimeout(() => {
      finish(false);
    }, 2200);
  });

  return inFlightExtensionPullPromise;
}

export function scanOpenTabsViaChromeForumBridge(): Promise<{
  ok: boolean;
  scannedTabCount: number;
  servers: IptvServerEntry[];
  error?: string;
}> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !isChromeForumHunterAvailable()) {
      resolve({
        ok: false,
        scannedTabCount: 0,
        servers: [],
        error: 'Chrome Forum Avcisi v6 eklentisi aktif degil.',
      });
      return;
    }

    const reqId = `scan-tabs-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let settled = false;

    const handleMsg = (event: MessageEvent) => {
      if (settled || event.source !== window) return;
      const data = event.data as {
        type?: string;
        reqId?: string;
        ok?: boolean;
        scannedTabCount?: number;
        xtreamServers?: RawBridgeXtreamEntry[];
        m3uPlaylists?: RawBridgeM3uEntry[];
        portalServers?: RawBridgePortalEntry[];
        error?: string;
      } | null;
      if (!data || data.type !== 'IZLE_BRIDGE_SCAN_OPEN_TABS_RES' || data.reqId !== reqId) {
        return;
      }
      settled = true;
      window.removeEventListener('message', handleMsg);

      if (!data.ok) {
        resolve({
          ok: false,
          scannedTabCount: Number(data.scannedTabCount ?? 0),
          servers: [],
          error: data.error || 'Acik sekmeler taranamadi.',
        });
        return;
      }

      const servers = convertBridgeListsToServerEntries(
        data.xtreamServers,
        data.m3uPlaylists,
        'Acik Sekme',
        data.portalServers,
      );
      resolve({
        ok: true,
        scannedTabCount: Number(data.scannedTabCount ?? 0),
        servers,
      });
    };

    window.addEventListener('message', handleMsg);
    window.postMessage({ type: 'IZLE_BRIDGE_SCAN_OPEN_TABS_REQ', reqId }, '*');

    window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', handleMsg);
      resolve({
        ok: false,
        scannedTabCount: 0,
        servers: [],
        error: 'Sekme tarama istegi zaman asimina ugradi.',
      });
    }, 15000);
  });
}

export function scrapeUrlViaChromeForumBridge(
  rawUrl: string,
  maxAgeDays = 14,
  crawlThreads = true,
): Promise<{
  ok: boolean;
  sourceLabel: string;
  servers: IptvServerEntry[];
  latestPostAtMs: number | null;
  crawledThreadCount: number;
  error?: string;
}> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !isChromeForumHunterAvailable()) {
      resolve({
        ok: false,
        sourceLabel: rawUrl,
        servers: [],
        latestPostAtMs: null,
        crawledThreadCount: 0,
        error: 'Chrome Forum Avcisi v6 eklentisi aktif degil.',
      });
      return;
    }

    const reqId = `forum-scrape-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let settled = false;

    const handleMsg = (event: MessageEvent) => {
      if (settled || event.source !== window) return;
      const data = event.data as {
        type?: string;
        reqId?: string;
        ok?: boolean;
        sourceLabel?: string;
        xtreamServers?: RawBridgeXtreamEntry[];
        m3uPlaylists?: RawBridgeM3uEntry[];
        portalServers?: RawBridgePortalEntry[];
        latestPostAtMs?: number | null;
        crawledThreadCount?: number;
        error?: string;
      } | null;
      if (!data || data.type !== 'IZLE_BRIDGE_SCRAPE_URL_RES' || data.reqId !== reqId) {
        return;
      }
      settled = true;
      window.removeEventListener('message', handleMsg);

      const label = (typeof data.sourceLabel === 'string' && data.sourceLabel.trim()) || rawUrl;
      if (!data.ok) {
        resolve({
          ok: false,
          sourceLabel: label,
          servers: [],
          latestPostAtMs: typeof data.latestPostAtMs === 'number' ? data.latestPostAtMs : null,
          crawledThreadCount: Number(data.crawledThreadCount ?? 0),
          error: data.error || 'Forum sayfasi eklenti uzerinden okunamadi.',
        });
        return;
      }

      const servers = convertBridgeListsToServerEntries(
        data.xtreamServers,
        data.m3uPlaylists,
        label,
        data.portalServers,
      );
      resolve({
        ok: true,
        sourceLabel: label,
        servers,
        latestPostAtMs: typeof data.latestPostAtMs === 'number' ? data.latestPostAtMs : null,
        crawledThreadCount: Number(data.crawledThreadCount ?? 0),
      });
    };

    window.addEventListener('message', handleMsg);
    window.postMessage(
      {
        type: 'IZLE_BRIDGE_SCRAPE_URL_REQ',
        reqId,
        url: rawUrl.trim(),
        maxAgeDays,
        crawlThreads,
      },
      '*',
    );

    // 2 katmanli forum taramasi (son 5 konu + son sayfa gecisleri) ~15-22 sn surebildigi icin 28 sn tani
    window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', handleMsg);
      resolve({
        ok: false,
        sourceLabel: rawUrl,
        servers: [],
        latestPostAtMs: null,
        crawledThreadCount: 0,
        error: 'Forum taramasi zaman asimina ugradi.',
      });
    }, 28000);
  });
}

function isPublicCloudFriendlyScrapeTarget(rawInput: string): boolean {
  const trimmed = rawInput.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('@')) return true;

  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const p = new URL(withProto);
    const h = p.hostname.toLowerCase().replace(/^www\./, '');
    if (h === 't.me' || h === 'telegram.me') return true;
    if (h === 'pastebin.com' || h === 'rentry.co' || h === 'rentry.org') return true;
    if (h === 'raw.githubusercontent.com' || h.endsWith('.github.io')) return true;
    if (/\.(m3u|m3u8)($|\?)/i.test(p.href)) return true;
    return false;
  } catch {
    return true;
  }
}

export async function scrapeIptvHunterSource(
  rawTarget: string,
  maxAgeDays = 14,
): Promise<{
  ok: boolean;
  sourceLabel: string;
  servers: IptvServerEntry[];
  latestPostAtMs?: number | null;
  abandoned?: boolean;
  autoDisableRecommended?: boolean;
  mentionedHandles?: string[];
  viaChromeBridge?: boolean;
  crawledThreadCount?: number;
  error?: string;
}> {
  const cleanTarget = rawTarget.trim();
  const isForumOrCustomWeb = !isPublicCloudFriendlyScrapeTarget(cleanTarget);
  const bridgeReady = isChromeForumHunterAvailable();

  // 1. Sifreli Forum / web.telegram.org / Cloudflare korumali sitelerde PC Chrome Eklentisi v6 varsa
  //    once dogrudan kullanicinin oturum cerezleriyle (ve 2 katmanli son 5 konu gezginiyle) tara!
  if (isForumOrCustomWeb && bridgeReady) {
    const bridgeRes = await scrapeUrlViaChromeForumBridge(cleanTarget, maxAgeDays, true);
    if (bridgeRes.ok) {
      return {
        ok: true,
        sourceLabel: bridgeRes.sourceLabel,
        servers: bridgeRes.servers,
        latestPostAtMs: bridgeRes.latestPostAtMs,
        viaChromeBridge: true,
        crawledThreadCount: bridgeRes.crawledThreadCount,
      };
    }
  }

  // 2. Standart Bulut (/api/iptv) Taramasi (@telegram t.me/s/, GitHub, Rentry, Pastebin ve acik web)
  try {
    const qs = new URLSearchParams({
      action: 'scrape_source',
      url: cleanTarget,
      maxAgeDays: String(maxAgeDays),
    });
    const res = await fetch(`/api/iptv?${qs.toString()}`, { cache: 'no-store' });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      sourceLabel?: string;
      latestPostAtMs?: number | null;
      abandoned?: boolean;
      autoDisableRecommended?: boolean;
      mentionedHandles?: string[];
      xtreamServers?: Array<{
        name: string;
        host: string;
        username: string;
        password: string;
        sourceLabel?: string;
      }>;
      m3uPlaylists?: Array<{
        name: string;
        m3uUrl: string;
        sourceLabel?: string;
      }>;
      portalServers?: RawBridgePortalEntry[];
    };

    if (!data?.ok) {
      // Bulut sunucusu Cloudflare / giris duvarina takildiysa ve PC Eklentisi v6 varsa eklentiden kurtar!
      if (bridgeReady && !isForumOrCustomWeb && !data?.abandoned) {
        const fallbackBridge = await scrapeUrlViaChromeForumBridge(cleanTarget, maxAgeDays, true);
        if (fallbackBridge.ok) {
          return {
            ok: true,
            sourceLabel: fallbackBridge.sourceLabel,
            servers: fallbackBridge.servers,
            latestPostAtMs: fallbackBridge.latestPostAtMs,
            viaChromeBridge: true,
            crawledThreadCount: fallbackBridge.crawledThreadCount,
          };
        }
      }

      // TV veya Telefondan tarama yapilirken sifreli bir forum sayfasi 403/giris hatasi verirse
      // forum kaynagini kalici pasife alma ki PC Chrome acildiginda eklentiyle taranmaya devam etsin!
      const isAuthBlockedForumWithoutBridge = isForumOrCustomWeb && !bridgeReady && !data?.abandoned;

      return {
        ok: false,
        sourceLabel: rawTarget,
        servers: [],
        latestPostAtMs: typeof data?.latestPostAtMs === 'number' ? data.latestPostAtMs : null,
        abandoned: Boolean(data?.abandoned),
        autoDisableRecommended: isAuthBlockedForumWithoutBridge
          ? false
          : Boolean(data?.autoDisableRecommended),
        error: isAuthBlockedForumWithoutBridge
          ? 'Sifreli/korumali forum kaynagi (PC Chrome Eklentisi v6 uzerinden oturumunuzla taranir).'
          : data?.error || 'Kaynak taranamadi.',
      };
    }

    const label = data.sourceLabel || rawTarget;
    const servers = convertBridgeListsToServerEntries(
      data.xtreamServers,
      data.m3uPlaylists,
      label,
      data.portalServers,
    );

    // Forum kategori sayfasinda bulut 0 sonuc bulduysa (hesaplar alt konulardaysa) ve eklenti hazirsa 2-katmanli gez!
    if (servers.length === 0 && isForumOrCustomWeb && bridgeReady) {
      const deepBridge = await scrapeUrlViaChromeForumBridge(cleanTarget, maxAgeDays, true);
      if (deepBridge.ok && deepBridge.servers.length > 0) {
        return {
          ok: true,
          sourceLabel: deepBridge.sourceLabel,
          servers: deepBridge.servers,
          latestPostAtMs: deepBridge.latestPostAtMs,
          viaChromeBridge: true,
          crawledThreadCount: deepBridge.crawledThreadCount,
        };
      }
    }

    return {
      ok: true,
      sourceLabel: label,
      servers,
      latestPostAtMs: typeof data.latestPostAtMs === 'number' ? data.latestPostAtMs : null,
      mentionedHandles: Array.isArray(data.mentionedHandles) ? data.mentionedHandles : [],
    };
  } catch (err) {
    if (bridgeReady) {
      const emergencyBridge = await scrapeUrlViaChromeForumBridge(cleanTarget, maxAgeDays, true);
      if (emergencyBridge.ok) {
        return {
          ok: true,
          sourceLabel: emergencyBridge.sourceLabel,
          servers: emergencyBridge.servers,
          latestPostAtMs: emergencyBridge.latestPostAtMs,
          viaChromeBridge: true,
          crawledThreadCount: emergencyBridge.crawledThreadCount,
        };
      }
    }
    return {
      ok: false,
      sourceLabel: rawTarget,
      servers: [],
      error: err instanceof Error ? err.message : 'Ag hatasi',
    };
  }
}

export type DiscoveredFreshHunterSource = {
  rawTarget: string;
  label: string;
  sourceKind: string;
  latestPostAtMs: number | null;
  candidateCount: number;
};

export async function discoverFreshIptvHunterSources(options?: {
  maxAgeDays?: number;
  seedTargets?: string[];
}): Promise<{
  ok: boolean;
  sources: DiscoveredFreshHunterSource[];
  error?: string;
}> {
  try {
    const maxAgeDays = options?.maxAgeDays ?? 14;
    const seeds = (options?.seedTargets ?? []).slice(0, 10).join(',');
    const qs = new URLSearchParams({
      action: 'discover_fresh_sources',
      maxAgeDays: String(maxAgeDays),
      ...(seeds ? { seeds } : {}),
    });
    const res = await fetch(`/api/iptv?${qs.toString()}`, { cache: 'no-store' });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      sources?: DiscoveredFreshHunterSource[];
    };
    if (!data?.ok || !Array.isArray(data.sources)) {
      return {
        ok: false,
        sources: [],
        error: data?.error || 'Guncel kaynak kesfi tamamlanamadi.',
      };
    }
    return { ok: true, sources: data.sources };
  } catch (err) {
    return {
      ok: false,
      sources: [],
      error: err instanceof Error ? err.message : 'Ag hatasi',
    };
  }
}

export async function fetchXtreamCategories(
  server: IptvServerEntry,
  kind: IptvBrowseKind,
): Promise<{ ok: boolean; categories: IptvCategoryFolder[]; error?: string }> {
  if (server.kind === 'portal') {
    if (!server.portalUrl || !server.macs || server.macs.length === 0) {
      return { ok: false, categories: [], error: 'Eksik portal veya MAC bilgisi.' };
    }
    try {
      const qs = new URLSearchParams({
        action: 'portal_categories',
        portal: server.portalUrl,
        macs: server.macs.slice(0, 10).join(','),
        kind,
      });
      const res = await fetch(`/api/iptv?${qs.toString()}`);
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        categories?: IptvCategoryFolder[];
      };
      if (!data?.ok || !Array.isArray(data.categories)) {
        return { ok: false, categories: [], error: data?.error || 'Portal klasorleri alinamadi.' };
      }
      return { ok: true, categories: data.categories };
    } catch {
      return { ok: false, categories: [], error: 'Portal baglanti hatasi.' };
    }
  }

  if (!server.host || !server.username || !server.password) {
    return { ok: false, categories: [], error: 'Eksik Xtream bilgisi.' };
  }

  const rescueCategoriesViaIstanbulWorker = async (): Promise<{
    ok: boolean;
    categories: IptvCategoryFolder[];
  } | null> => {
    const istWorker = getIstanbulWorkerForUrl(server.host);
    if (!istWorker || !server.host || !server.username || !server.password) return null;

    const apiAction =
      kind === 'series'
        ? 'get_series_categories'
        : kind === 'live'
        ? 'get_live_categories'
        : 'get_vod_categories';

    const wRes = await fetchXtreamJsonViaIstanbulWorker(
      istWorker,
      server.host,
      server.username,
      server.password,
      `action=${apiAction}`,
      7500,
    );
    if (wRes.ok && Array.isArray(wRes.data)) {
      const categories = (wRes.data as Array<Record<string, unknown>>)
        .map((c) => ({
          id: String(c?.category_id ?? '').trim(),
          name: String(c?.category_name ?? '').trim() || 'Genel',
        }))
        .filter((c) => Boolean(c.id));
      return { ok: true, categories };
    }

    // player_api.php kapaliysa get.php M3U uzerinden klasor cikar
    if (kind !== 'series') {
      const cleanHost = normalizeHostClient(server.host);
      const getUrl =
        server.health?.m3uFallbackUrl ||
        `${cleanHost}/get.php?username=${encodeURIComponent(
          server.username,
        )}&password=${encodeURIComponent(server.password)}&type=m3u_plus&output=ts`;
      const m3uRes = await fetchTextViaIstanbulWorker(istWorker, getUrl, 8000);
      if (m3uRes.ok && m3uRes.text && m3uRes.text.includes('#EXTINF:')) {
        const parsed = parseRawM3uToFoldersAndItems(m3uRes.text);
        iptvRuntimeCache.parsedM3uByServerKey.set(buildIptvServerKey(server), parsed);
        if (parsed.folders.length > 0) {
          return { ok: true, categories: parsed.folders };
        }
      }
    }
    return null;
  };

  if (
    server.health?.verifiedVia === 'istanbul-worker' ||
    Boolean(getActiveLocalStreamEngineOrigin()) ||
    isVercelQuotaShieldEnabled()
  ) {
    const directIst = await rescueCategoriesViaIstanbulWorker();
    if (directIst?.ok) return directIst;
  }

  try {
    const qs = new URLSearchParams({
      action: 'xtream_categories',
      host: server.host,
      username: server.username,
      password: server.password,
      kind,
    });
    const res = await fetch(`/api/iptv?${qs.toString()}`);
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      categories?: IptvCategoryFolder[];
    };
    if (!data?.ok || !Array.isArray(data.categories)) {
      const rescued = await rescueCategoriesViaIstanbulWorker();
      if (rescued?.ok) return rescued;
      return { ok: false, categories: [], error: data?.error || 'Klasorler alinamadi.' };
    }
    return { ok: true, categories: data.categories };
  } catch {
    const rescued = await rescueCategoriesViaIstanbulWorker();
    if (rescued?.ok) return rescued;
    return { ok: false, categories: [], error: 'Sunucu baglanti hatasi.' };
  }
}

export async function fetchXtreamCategoryItems(
  server: IptvServerEntry,
  kind: IptvBrowseKind,
  categoryId: string,
  options?: {
    offset?: number;
    limit?: number;
    startPage?: number;
    pages?: number;
  },
): Promise<{
  ok: boolean;
  items: IptvCatalogItem[];
  totalAvailable: number;
  hasMore: boolean;
  nextOffset: number;
  nextPortalPage: number | null;
  error?: string;
}> {
  if (server.kind === 'portal') {
    if (!server.portalUrl || !server.macs || server.macs.length === 0) {
      return {
        ok: false,
        items: [],
        totalAvailable: 0,
        hasMore: false,
        nextOffset: 0,
        nextPortalPage: null,
        error: 'Eksik portal veya MAC bilgisi.',
      };
    }
    try {
      const startPage = options?.startPage && options.startPage >= 1 ? options.startPage : 1;
      const pages = options?.pages && options.pages >= 1 ? options.pages : 8;
      const qs = new URLSearchParams({
        action: 'portal_items',
        portal: server.portalUrl,
        macs: server.macs.slice(0, 10).join(','),
        kind,
        categoryId,
        startPage: String(startPage),
        pages: String(pages),
      });
      const res = await fetch(`/api/iptv?${qs.toString()}`);
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        totalAvailable?: number;
        hasMore?: boolean;
        nextPortalPage?: number | null;
        items?: IptvCatalogItem[];
      };
      if (!data?.ok || !Array.isArray(data.items)) {
        return {
          ok: false,
          items: [],
          totalAvailable: 0,
          hasMore: false,
          nextOffset: 0,
          nextPortalPage: null,
          error: data?.error || 'Portal icerikleri alinamadi.',
        };
      }
      return {
        ok: true,
        items: data.items,
        totalAvailable: Number(data.totalAvailable ?? data.items.length),
        hasMore: Boolean(data.hasMore && typeof data.nextPortalPage === 'number'),
        nextOffset: 0,
        nextPortalPage:
          typeof data.nextPortalPage === 'number' ? data.nextPortalPage : null,
      };
    } catch {
      return {
        ok: false,
        items: [],
        totalAvailable: 0,
        hasMore: false,
        nextOffset: 0,
        nextPortalPage: null,
        error: 'Portal baglanti hatasi.',
      };
    }
  }

  if (!server.host || !server.username || !server.password) {
    return {
      ok: false,
      items: [],
      totalAvailable: 0,
      hasMore: false,
      nextOffset: 0,
      nextPortalPage: null,
      error: 'Eksik Xtream bilgisi.',
    };
  }

  const offset = options?.offset && options.offset > 0 ? options.offset : 0;
  const limit = options?.limit && options.limit > 0 ? options.limit : 600;

  const rescueItemsViaIstanbulWorker = async (): Promise<{
    ok: boolean;
    items: IptvCatalogItem[];
    totalAvailable: number;
    hasMore: boolean;
    nextOffset: number;
    nextPortalPage: null;
  } | null> => {
    const istWorker = getIstanbulWorkerForUrl(server.host);
    if (!istWorker || !server.host || !server.username || !server.password) return null;
    const cleanHost = normalizeHostClient(server.host);
    const uEnc = encodeURIComponent(server.username);
    const pEnc = encodeURIComponent(server.password);

    const apiAction =
      kind === 'series'
        ? 'get_series'
        : kind === 'live'
        ? 'get_live_streams'
        : 'get_vod_streams';
    const catQuery =
      categoryId && categoryId !== 'all'
        ? `action=${apiAction}&category_id=${encodeURIComponent(categoryId)}`
        : `action=${apiAction}`;

    const wRes = await fetchXtreamJsonViaIstanbulWorker(
      istWorker,
      cleanHost,
      server.username,
      server.password,
      catQuery,
      8500,
    );

    if (wRes.ok && Array.isArray(wRes.data)) {
      const rawArr = wRes.data as Array<Record<string, unknown>>;
      const sliced = rawArr.slice(offset, offset + limit);
      const mapped: IptvCatalogItem[] = [];

      for (const raw of sliced) {
        if (kind === 'series') {
          const sid = String(raw?.series_id ?? '').trim();
          if (!sid) continue;
          const rNum = Number.parseFloat(String(raw?.rating ?? '0'));
          mapped.push({
            id: `series:${sid}`,
            seriesId: sid,
            kind: 'series',
            name: String(raw?.name ?? raw?.title ?? 'Dizi').trim(),
            poster: String(raw?.cover ?? '').trim(),
            rating: rNum > 0 ? rNum.toFixed(1) : '',
            year: String(raw?.releaseDate ?? raw?.year ?? '').slice(0, 4),
            ext: 'series',
            streamUrl: '',
            plot: String(raw?.plot ?? '').trim(),
            genre: String(raw?.genre ?? '').trim(),
          });
        } else if (kind === 'live') {
          const sid = String(raw?.stream_id ?? '').trim();
          if (!sid) continue;
          mapped.push({
            id: `live:${sid}`,
            kind: 'live',
            name: String(raw?.name ?? 'Canli Kanal').trim(),
            poster: String(raw?.stream_icon ?? '').trim(),
            rating: '',
            year: '',
            ext: 'm3u8',
            streamUrl: `${cleanHost}/live/${uEnc}/${pEnc}/${sid}.m3u8`,
            fallbackTsUrl: `${cleanHost}/live/${uEnc}/${pEnc}/${sid}.ts`,
          });
        } else {
          const sid = String(raw?.stream_id ?? '').trim();
          if (!sid) continue;
          const ext =
            String(raw?.container_extension ?? 'mp4')
              .trim()
              .toLowerCase()
              .replace(/[^a-z0-9]/g, '') || 'mp4';
          const rNum = Number.parseFloat(String(raw?.rating ?? '0'));
          mapped.push({
            id: `vod:${sid}`,
            kind: 'vod',
            name: String(raw?.name ?? raw?.title ?? 'VOD Film').trim(),
            poster: String(raw?.stream_icon ?? raw?.cover ?? '').trim(),
            rating: rNum > 0 ? rNum.toFixed(1) : '',
            year: String(raw?.year ?? '').slice(0, 4),
            ext,
            streamUrl: `${cleanHost}/movie/${uEnc}/${pEnc}/${sid}.${ext}`,
          });
        }
      }

      const nextOff = offset + sliced.length;
      return {
        ok: true,
        items: mapped,
        totalAvailable: rawArr.length,
        hasMore: nextOff < rawArr.length,
        nextOffset: nextOff,
        nextPortalPage: null,
      };
    }

    // get.php M3U yedegi
    const cachedM3u = iptvRuntimeCache.parsedM3uByServerKey.get(buildIptvServerKey(server));
    if (cachedM3u) {
      const folderList =
        categoryId && categoryId !== 'all'
          ? cachedM3u.itemsByFolder[categoryId] ?? []
          : cachedM3u.allItems;
      const sliced = folderList.slice(offset, offset + limit);
      const nextOff = offset + sliced.length;
      return {
        ok: true,
        items: sliced,
        totalAvailable: folderList.length,
        hasMore: nextOff < folderList.length,
        nextOffset: nextOff,
        nextPortalPage: null,
      };
    }
    return null;
  };

  if (
    server.health?.verifiedVia === 'istanbul-worker' ||
    Boolean(getActiveLocalStreamEngineOrigin()) ||
    isVercelQuotaShieldEnabled()
  ) {
    const directIst = await rescueItemsViaIstanbulWorker();
    if (directIst?.ok) return directIst;
  }

  try {
    const qs = new URLSearchParams({
      action: 'xtream_items',
      host: server.host,
      username: server.username,
      password: server.password,
      kind,
      categoryId,
      offset: String(offset),
      limit: String(limit),
    });
    const res = await fetch(`/api/iptv?${qs.toString()}`);
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      totalAvailable?: number;
      hasMore?: boolean;
      nextOffset?: number;
      items?: IptvCatalogItem[];
    };
    if (!data?.ok || !Array.isArray(data.items)) {
      const rescued = await rescueItemsViaIstanbulWorker();
      if (rescued?.ok) return rescued;
      return {
        ok: false,
        items: [],
        totalAvailable: 0,
        hasMore: false,
        nextOffset: 0,
        nextPortalPage: null,
        error: data?.error || 'Icerikler alinamadi.',
      };
    }
    const nextOffset =
      typeof data.nextOffset === 'number' ? data.nextOffset : offset + data.items.length;
    const totalAvail = Number(data.totalAvailable ?? data.items.length);
    return {
      ok: true,
      items: data.items,
      totalAvailable: totalAvail,
      hasMore: typeof data.hasMore === 'boolean' ? data.hasMore : nextOffset < totalAvail,
      nextOffset,
      nextPortalPage: null,
    };
  } catch {
    const rescued = await rescueItemsViaIstanbulWorker();
    if (rescued?.ok) return rescued;
    return {
      ok: false,
      items: [],
      totalAvailable: 0,
      hasMore: false,
      nextOffset: 0,
      nextPortalPage: null,
      error: 'Sunucu baglanti hatasi.',
    };
  }
}

export async function fetchXtreamSeriesEpisodes(
  server: IptvServerEntry,
  seriesId: string,
): Promise<{
  ok: boolean;
  info?: { name: string; plot: string; cast: string; genre: string; cover: string };
  episodes: IptvSeriesEpisode[];
  error?: string;
}> {
  if (server.kind === 'portal') {
    if (!server.portalUrl || !server.macs || server.macs.length === 0) {
      return { ok: false, episodes: [], error: 'Eksik portal veya MAC bilgisi.' };
    }
    try {
      const qs = new URLSearchParams({
        action: 'portal_series_info',
        portal: server.portalUrl,
        macs: server.macs.slice(0, 10).join(','),
        seriesId,
      });
      const res = await fetch(`/api/iptv?${qs.toString()}`);
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        info?: { name: string; plot: string; cast: string; genre: string; cover: string };
        episodes?: IptvSeriesEpisode[];
      };
      if (!data?.ok || !Array.isArray(data.episodes)) {
        return { ok: false, episodes: [], error: data?.error || 'Portal dizi bolumleri alinamadi.' };
      }
      return { ok: true, info: data.info, episodes: data.episodes };
    } catch {
      return { ok: false, episodes: [], error: 'Portal dizi baglanti hatasi.' };
    }
  }

  if (!server.host || !server.username || !server.password) {
    return { ok: false, episodes: [], error: 'Eksik Xtream bilgisi.' };
  }

  const rescueSeriesViaIstanbulWorker = async (): Promise<{
    ok: boolean;
    info?: { name: string; plot: string; cast: string; genre: string; cover: string };
    episodes: IptvSeriesEpisode[];
  } | null> => {
    const istWorker = getIstanbulWorkerForUrl(server.host);
    if (!istWorker || !server.host || !server.username || !server.password) return null;
    const cleanHost = normalizeHostClient(server.host);
    const wRes = await fetchXtreamJsonViaIstanbulWorker(
      istWorker,
      cleanHost,
      server.username,
      server.password,
      `action=get_series_info&series_id=${encodeURIComponent(seriesId)}`,
      8000,
    );
    if (!wRes.ok || !wRes.data || typeof wRes.data !== 'object') return null;
    const root = wRes.data as {
      info?: Record<string, unknown>;
      episodes?: Record<string, unknown> | unknown[];
    };
    const episodes: IptvSeriesEpisode[] = [];
    const uEnc = encodeURIComponent(server.username);
    const pEnc = encodeURIComponent(server.password);

    const pushEp = (epRaw: unknown, fallbackSeason: number) => {
      if (!epRaw || typeof epRaw !== 'object') return;
      const ep = epRaw as Record<string, unknown>;
      const epId = String(ep.id ?? '').trim();
      if (!epId) return;
      const ext =
        String(ep.container_extension ?? 'mp4')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '') || 'mp4';
      const sNum = Number.parseInt(String(ep.season ?? fallbackSeason), 10) || fallbackSeason;
      const epNum = Number.parseInt(String(ep.episode_num ?? '1'), 10) || 1;
      episodes.push({
        id: epId,
        season: sNum,
        episode: epNum,
        title: String(ep.title ?? `${epNum}. Bolum`).trim(),
        ext,
        streamUrl: `${cleanHost}/series/${uEnc}/${pEnc}/${epId}.${ext}`,
      });
    };

    if (Array.isArray(root.episodes)) {
      root.episodes.forEach((item, idx) => {
        if (Array.isArray(item)) item.forEach((ep) => pushEp(ep, idx + 1));
        else pushEp(item, 1);
      });
    } else if (root.episodes && typeof root.episodes === 'object') {
      for (const [sKey, list] of Object.entries(root.episodes)) {
        const sNum = Number.parseInt(sKey, 10) || 1;
        if (Array.isArray(list)) list.forEach((ep) => pushEp(ep, sNum));
      }
    }
    episodes.sort((a, b) => (a.season !== b.season ? a.season - b.season : a.episode - b.episode));
    return {
      ok: true,
      info: {
        name: String(root.info?.name ?? '').trim(),
        plot: String(root.info?.plot ?? '').trim(),
        cast: String(root.info?.cast ?? '').trim(),
        genre: String(root.info?.genre ?? '').trim(),
        cover: String(root.info?.cover ?? '').trim(),
      },
      episodes,
    };
  };

  if (
    server.health?.verifiedVia === 'istanbul-worker' ||
    Boolean(getActiveLocalStreamEngineOrigin()) ||
    isVercelQuotaShieldEnabled()
  ) {
    const directIst = await rescueSeriesViaIstanbulWorker();
    if (directIst?.ok) return directIst;
  }

  try {
    const qs = new URLSearchParams({
      action: 'xtream_series_info',
      host: server.host,
      username: server.username,
      password: server.password,
      seriesId,
    });
    const res = await fetch(`/api/iptv?${qs.toString()}`);
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      info?: { name: string; plot: string; cast: string; genre: string; cover: string };
      episodes?: IptvSeriesEpisode[];
    };
    if (!data?.ok || !Array.isArray(data.episodes)) {
      const rescued = await rescueSeriesViaIstanbulWorker();
      if (rescued?.ok) return rescued;
      return { ok: false, episodes: [], error: data?.error || 'Dizi bolumleri alinamadi.' };
    }
    return { ok: true, info: data.info, episodes: data.episodes };
  } catch {
    const rescued = await rescueSeriesViaIstanbulWorker();
    if (rescued?.ok) return rescued;
    return { ok: false, episodes: [], error: 'Dizi bolum baglanti hatasi.' };
  }
}

export async function fetchRemoteRawM3uText(m3uUrl: string): Promise<{
  ok: boolean;
  content: string;
  truncated: boolean;
  error?: string;
}> {
  const istWorker = getIstanbulWorkerForUrl(m3uUrl);

  if (istWorker && (Boolean(getActiveLocalStreamEngineOrigin()) || isVercelQuotaShieldEnabled())) {
    const wFirst = await fetchTextViaIstanbulWorker(istWorker, m3uUrl, 8500);
    if (wFirst.ok && wFirst.text && wFirst.text.includes('#EXT')) {
      return { ok: true, content: wFirst.text, truncated: false };
    }
  }

  try {
    const res = await fetch(`/api/iptv?action=fetch_m3u&url=${encodeURIComponent(m3uUrl)}`, {
      cache: 'no-store',
    });
    const data = (await res.json()) as {
      ok?: boolean;
      content?: string;
      truncated?: boolean;
      error?: string;
    };
    if (!data?.ok || typeof data.content !== 'string') {
      if (istWorker) {
        const wRes = await fetchTextViaIstanbulWorker(istWorker, m3uUrl, 8500);
        if (wRes.ok && wRes.text && wRes.text.includes('#EXT')) {
          return { ok: true, content: wRes.text, truncated: false };
        }
      }
      return {
        ok: false,
        content: '',
        truncated: false,
        error: data?.error || 'M3U listesi okunamadi.',
      };
    }
    return { ok: true, content: data.content, truncated: Boolean(data.truncated) };
  } catch {
    if (istWorker) {
      const wRes = await fetchTextViaIstanbulWorker(istWorker, m3uUrl, 8500);
      if (wRes.ok && wRes.text && wRes.text.includes('#EXT')) {
        return { ok: true, content: wRes.text, truncated: false };
      }
    }
    return { ok: false, content: '', truncated: false, error: 'M3U baglanti hatasi.' };
  }
}

// -------------------------------------------------------------------------
// Tum Sunucularda Akilli Arama (LOTR <-> Yuzuklerin Efendisi / Bein + TR En Ustte!)
// -------------------------------------------------------------------------
export function foldTrSearchText(input: string): string {
  return String(input || '')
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
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

type SmartSearchClause = {
  exactTokens: string[];
  subTokens: string[];
};

const CLIENT_SEARCH_ALIAS_GROUPS: ReadonlyArray<{
  shortTokens: string[];
  phrases: string[];
}> = [
  { shortTokens: ['lotr'], phrases: ['yuzuklerin efendisi', 'lord of the rings'] },
  { shortTokens: ['got'], phrases: ['game of thrones', 'taht oyunlari'] },
  { shortTokens: ['hotd'], phrases: ['house of the dragon'] },
  { shortTokens: ['hp'], phrases: ['harry potter'] },
  { shortTokens: ['sw'], phrases: ['star wars', 'yildiz savaslari'] },
  { shortTokens: ['potc'], phrases: ['pirates of the caribbean', 'karayip korsanlari'] },
  { shortTokens: ['ff'], phrases: ['fast and furious', 'fast furious', 'hizli ve ofkeli'] },
  { shortTokens: ['mi'], phrases: ['mission impossible', 'gorevimiz tehlike'] },
  { shortTokens: ['bjk'], phrases: ['besiktas'] },
  { shortTokens: ['gs'], phrases: ['galatasaray'] },
  { shortTokens: ['fb'], phrases: ['fenerbahce'] },
  { shortTokens: ['ucl'], phrases: ['champions league', 'sampiyonlar ligi'] },
];

export function buildSmartSearchClauses(rawQuery: string): SmartSearchClause[] {
  const folded = foldTrSearchText(rawQuery);
  if (!folded) return [];
  const queryTokens = folded.split(/\s+/).filter(Boolean);

  for (const grp of CLIENT_SEARCH_ALIAS_GROUPS) {
    const allForms = [...grp.shortTokens, ...grp.phrases];
    if (allForms.includes(folded)) {
      const clauses: SmartSearchClause[] = [];
      for (const st of grp.shortTokens) {
        clauses.push({ exactTokens: [st], subTokens: [] });
      }
      for (const ph of grp.phrases) {
        clauses.push({ exactTokens: [], subTokens: ph.split(/\s+/).filter(Boolean) });
      }
      return clauses;
    }
  }

  for (let i = 0; i < queryTokens.length; i += 1) {
    const tok = queryTokens[i];
    for (const grp of CLIENT_SEARCH_ALIAS_GROUPS) {
      if (grp.shortTokens.includes(tok)) {
        const rest = queryTokens.filter((_, idx) => idx !== i);
        const clauses: SmartSearchClause[] = [{ exactTokens: [tok], subTokens: rest }];
        for (const ph of grp.phrases) {
          clauses.push({
            exactTokens: [],
            subTokens: [...ph.split(/\s+/).filter(Boolean), ...rest],
          });
        }
        return clauses;
      }
    }
  }

  return [{ exactTokens: [], subTokens: queryTokens }];
}

export function scoreSmartSearchItem(
  item: Pick<IptvCatalogItem, 'name' | 'group'>,
  clauses: SmartSearchClause[],
  foldedQuery: string,
): number {
  const foldedTitle = foldTrSearchText(item.name);
  if (!foldedTitle) return 0;
  const foldedCat = foldTrSearchText(item.group || '');
  const combined = foldedCat ? `${foldedTitle} ${foldedCat}` : foldedTitle;
  const titleWords = foldedTitle.split(/\s+/).filter(Boolean);
  const combinedWords = combined.split(/\s+/).filter(Boolean);

  let matched = false;
  let matchedInTitle = false;

  for (const clause of clauses) {
    const exactTitle = clause.exactTokens.every((et) => titleWords.includes(et));
    const exactCombined =
      exactTitle || clause.exactTokens.every((et) => combinedWords.includes(et));
    if (!exactCombined) continue;

    const subTitle = clause.subTokens.every((st) => foldedTitle.includes(st));
    const subCombined = subTitle || clause.subTokens.every((st) => combined.includes(st));
    if (subCombined) {
      matched = true;
      if (exactTitle && subTitle) {
        matchedInTitle = true;
        break;
      }
    }
  }

  if (!matched) return 0;

  let score = matchedInTitle ? 100 : 55;
  if (foldedTitle === foldedQuery) score += 120;
  else if (foldedTitle.startsWith(foldedQuery)) score += 70;
  else if (titleWords.includes(foldedQuery)) score += 45;

  if (/(\b4k\b|\buhd\b|\b2160p\b)/i.test(item.name)) score += 12;
  else if (/(\bfhd\b|\b1080p\b|\b50\s*fps\b)/i.test(item.name)) score += 8;
  else if (/(\bhd\b|\b720p\b)/i.test(item.name)) score += 4;

  return score;
}

export function sortGlobalSearchResultsWithTrPriority(
  items: IptvCatalogItem[],
  rawQuery: string,
  serversById: Map<string, IptvServerEntry>,
  prioritizeTr = true,
): IptvCatalogItem[] {
  if (items.length <= 1) return items;
  const foldedQuery = foldTrSearchText(rawQuery);
  const clauses = buildSmartSearchClauses(rawQuery);

  const computeServerBonus = (srvId?: string): number => {
    if (!srvId) return 0;
    const srv = serversById.get(srvId);
    if (!srv) return 0;
    let bonus = srv.pinned ? 25 : 0;
    if (isServerStreamVerifiedPlayable(srv.health)) bonus += 30;
    else if (isServerConfirmedLocked(srv.health)) bonus -= 40;
    if (srv.health?.active) {
      const freeSlots = Math.max(1, srv.health.maxCons) - srv.health.activeCons;
      if (freeSlots > 0) bonus += 10;
    }
    return bonus;
  };

  return [...items].sort((a, b) => {
    if (prioritizeTr) {
      const aTr = isTurkishPriorityItem(a) ? 1 : 0;
      const bTr = isTurkishPriorityItem(b) ? 1 : 0;
      if (bTr !== aTr) return bTr - aTr;
    }

    const scoreA = scoreSmartSearchItem(a, clauses, foldedQuery) + computeServerBonus(a.serverId);
    const scoreB = scoreSmartSearchItem(b, clauses, foldedQuery) + computeServerBonus(b.serverId);
    if (scoreB !== scoreA) return scoreB - scoreA;

    return a.name.localeCompare(b.name, 'tr');
  });
}

const clientWorkerXtreamRowsCache = new Map<
  string,
  { rows: Array<Record<string, unknown>>; expiresAt: number }
>();

function getCachedClientWorkerXtreamRows(
  key: string,
): Array<Record<string, unknown>> | null {
  const hit = clientWorkerXtreamRowsCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.rows;
  if (hit) clientWorkerXtreamRowsCache.delete(key);
  return null;
}

function setCachedClientWorkerXtreamRows(
  key: string,
  rows: Array<Record<string, unknown>>,
): void {
  if (rows.length > 85000) return;
  if (clientWorkerXtreamRowsCache.size >= 14) {
    const oldest = clientWorkerXtreamRowsCache.keys().next().value;
    if (oldest) clientWorkerXtreamRowsCache.delete(oldest);
  }
  clientWorkerXtreamRowsCache.set(key, {
    rows,
    expiresAt: Date.now() + 10 * 60 * 1000,
  });
}

export async function searchSingleIptvServer(
  server: IptvServerEntry,
  rawQuery: string,
  scope: IptvGlobalSearchScope,
  signal?: AbortSignal,
): Promise<{ ok: boolean; items: IptvCatalogItem[]; totalMatched: number; error?: string }> {
  const foldedQuery = foldTrSearchText(rawQuery);
  const clauses = buildSmartSearchClauses(rawQuery);
  if (!foldedQuery || clauses.length === 0) {
    return { ok: true, items: [], totalMatched: 0 };
  }

  // 0. STB Portal Sunucusu -> /api/iptv?action=portal_search
  if (server.kind === 'portal') {
    if (!server.portalUrl || !server.macs || server.macs.length === 0) {
      return { ok: false, items: [], totalMatched: 0, error: 'Eksik portal bilgisi.' };
    }
    try {
      const qs = new URLSearchParams({
        action: 'portal_search',
        portal: server.portalUrl,
        macs: server.macs.slice(0, 10).join(','),
        q: rawQuery.trim(),
        scope,
      });
      const res = await fetch(`/api/iptv?${qs.toString()}`, {
        cache: 'no-store',
        signal,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        totalMatched?: number;
        items?: IptvCatalogItem[];
        error?: string;
      };
      if (!data?.ok || !Array.isArray(data.items)) {
        return {
          ok: false,
          items: [],
          totalMatched: 0,
          error: data?.error || 'Portal arama yaniti vermedi.',
        };
      }
      const tagged = data.items.map((it) => ({
        ...it,
        id: `${server.id}::${it.id}`,
        serverId: server.id,
        serverName: server.name,
      }));
      return {
        ok: true,
        items: tagged,
        totalMatched: Number(data.totalMatched ?? tagged.length),
      };
    } catch (err) {
      if (signal?.aborted) {
        return { ok: false, items: [], totalMatched: 0, error: 'Iptal edildi' };
      }
      return {
        ok: false,
        items: [],
        totalMatched: 0,
        error: err instanceof Error ? err.message : 'Portal arama hatasi',
      };
    }
  }

  // 1. Xtream Sunucusu -> /api/iptv?action=xtream_search (504 Korumali + Istanbul Worker Bellek Onbellekli Kurtarma!)
  if (server.kind === 'xtream') {
    if (!server.host || !server.username || !server.password) {
      return { ok: false, items: [], totalMatched: 0, error: 'Eksik Xtream bilgisi.' };
    }
    try {
      const qs = new URLSearchParams({
        action: 'xtream_search',
        host: server.host,
        username: server.username,
        password: server.password,
        q: rawQuery.trim(),
        scope,
      });

      let data: {
        ok?: boolean;
        totalMatched?: number;
        items?: IptvCatalogItem[];
        error?: string;
      } | null = null;

      // Sunucu basina 7.2 sn tavan koy; Vercel 504 HTML dondurse bile JSON parse patlayip catch'e dusmesin,
      // asagidaki Istanbul Cloudflare Worker kurtarmasina kesintisiz gecsin!
      const perSrvCtrl = new AbortController();
      const onParentAbort = () => perSrvCtrl.abort();
      signal?.addEventListener('abort', onParentAbort, { once: true });
      const srvTimer = setTimeout(() => perSrvCtrl.abort(), 7200);
      try {
        const res = await fetch(`/api/iptv?${qs.toString()}`, {
          cache: 'no-store',
          signal: perSrvCtrl.signal,
        });
        if (res.ok) {
          data = (await res.json().catch(() => null)) as typeof data;
        }
      } catch {
        if (signal?.aborted) {
          return { ok: false, items: [], totalMatched: 0, error: 'Iptal edildi' };
        }
        data = null;
      } finally {
        clearTimeout(srvTimer);
        signal?.removeEventListener('abort', onParentAbort);
      }

      if (!data?.ok || !Array.isArray(data.items)) {
        const istWorker = getIstanbulWorkerForUrl(server.host);
        if (istWorker && server.host && server.username && server.password && !signal?.aborted) {
          const cleanHost = normalizeHostClient(server.host);
          const uEnc = encodeURIComponent(server.username);
          const pEnc = encodeURIComponent(server.password);
          const scopesToFetch =
            scope === 'live'
              ? ['live']
              : scope === 'vod'
              ? ['vod']
              : scope === 'series'
              ? ['series']
              : ['live', 'vod', 'series'];

          const fetchedParts = await Promise.all(
            scopesToFetch.map(async (sc) => {
              const workerCacheKey = `${cleanHost}|${server.username}|${sc}`;
              const cachedRows = getCachedClientWorkerXtreamRows(workerCacheKey);
              if (cachedRows) {
                return { sc, rows: cachedRows };
              }
              const act =
                sc === 'series'
                  ? 'get_series'
                  : sc === 'live'
                  ? 'get_live_streams'
                  : 'get_vod_streams';
              const wr = await fetchXtreamJsonViaIstanbulWorker(
                istWorker,
                cleanHost,
                server.username!,
                server.password!,
                `action=${act}`,
                7500,
              );
              const rows = Array.isArray(wr.data)
                ? (wr.data as Array<Record<string, unknown>>)
                : [];
              if (rows.length > 0) {
                setCachedClientWorkerXtreamRows(workerCacheKey, rows);
              }
              return { sc, rows };
            }),
          );

          const scoredFb: Array<{ isTr: boolean; score: number; item: IptvCatalogItem }> = [];
          for (const part of fetchedParts) {
            for (const raw of part.rows) {
              const title = String(raw?.name ?? raw?.title ?? '').trim();
              if (!title || isFakeSeparatorItemTitle(title)) continue;
              const candItem: Pick<IptvCatalogItem, 'name' | 'group'> = { name: title, group: '' };
              const scVal = scoreSmartSearchItem(candItem, clauses, foldedQuery);
              if (scVal <= 0) continue;

              if (part.sc === 'series') {
                const sid = String(raw?.series_id ?? '').trim();
                if (!sid) continue;
                const rNum = Number.parseFloat(String(raw?.rating ?? '0'));
                const it: IptvCatalogItem = {
                  id: `${server.id}::series:${sid}`,
                  seriesId: sid,
                  kind: 'series',
                  name: title,
                  poster: String(raw?.cover ?? '').trim(),
                  rating: rNum > 0 ? rNum.toFixed(1) : '',
                  year: String(raw?.releaseDate ?? raw?.year ?? '').slice(0, 4),
                  ext: 'series',
                  streamUrl: '',
                  serverId: server.id,
                  serverName: server.name,
                };
                scoredFb.push({ isTr: isTurkishPriorityItem(it), score: scVal, item: it });
              } else if (part.sc === 'live') {
                const sid = String(raw?.stream_id ?? '').trim();
                if (!sid) continue;
                const it: IptvCatalogItem = {
                  id: `${server.id}::live:${sid}`,
                  kind: 'live',
                  name: title,
                  poster: String(raw?.stream_icon ?? '').trim(),
                  rating: '',
                  year: '',
                  ext: 'm3u8',
                  streamUrl: `${cleanHost}/live/${uEnc}/${pEnc}/${sid}.m3u8`,
                  fallbackTsUrl: `${cleanHost}/live/${uEnc}/${pEnc}/${sid}.ts`,
                  serverId: server.id,
                  serverName: server.name,
                };
                scoredFb.push({ isTr: isTurkishPriorityItem(it), score: scVal, item: it });
              } else {
                const sid = String(raw?.stream_id ?? '').trim();
                if (!sid) continue;
                const ext =
                  String(raw?.container_extension ?? 'mp4')
                    .trim()
                    .toLowerCase()
                    .replace(/[^a-z0-9]/g, '') || 'mp4';
                const rNum = Number.parseFloat(String(raw?.rating ?? '0'));
                const it: IptvCatalogItem = {
                  id: `${server.id}::vod:${sid}`,
                  kind: 'vod',
                  name: title,
                  poster: String(raw?.stream_icon ?? raw?.cover ?? '').trim(),
                  rating: rNum > 0 ? rNum.toFixed(1) : '',
                  year: String(raw?.year ?? '').slice(0, 4),
                  ext,
                  streamUrl: `${cleanHost}/movie/${uEnc}/${pEnc}/${sid}.${ext}`,
                  serverId: server.id,
                  serverName: server.name,
                };
                scoredFb.push({ isTr: isTurkishPriorityItem(it), score: scVal, item: it });
              }
            }
          }

          if (scoredFb.length > 0) {
            scoredFb.sort((a, b) =>
              a.isTr !== b.isTr ? (b.isTr ? 1 : 0) - (a.isTr ? 1 : 0) : b.score - a.score,
            );
            return {
              ok: true,
              items: scoredFb.slice(0, 160).map((x) => x.item),
              totalMatched: scoredFb.length,
            };
          }
        }

        return {
          ok: false,
          items: [],
          totalMatched: 0,
          error: data?.error || 'Sunucu yanit vermedi.',
        };
      }

      const tagged = data.items.map((it) => ({
        ...it,
        id: `${server.id}::${it.id}`,
        serverId: server.id,
        serverName: server.name,
      }));
      return {
        ok: true,
        items: tagged,
        totalMatched: Number(data.totalMatched ?? tagged.length),
      };
    } catch (err) {
      if (signal?.aborted) {
        return { ok: false, items: [], totalMatched: 0, error: 'Iptal edildi' };
      }
      return {
        ok: false,
        items: [],
        totalMatched: 0,
        error: err instanceof Error ? err.message : 'Baglanti hatasi',
      };
    }
  }

  // 2. Yerel veya Uzak .M3U Listesi -> Bellek onbelleginden veya indirerek aninda tara
  const serverKey = buildIptvServerKey(server);
  let parsedCatalog = iptvRuntimeCache.parsedM3uByServerKey.get(serverKey);

  if (!parsedCatalog) {
    let rawContent = server.localM3uContent || '';
    if (!rawContent && server.m3uUrl) {
      const remote = await fetchRemoteRawM3uText(server.m3uUrl);
      if (!remote.ok) {
        return { ok: false, items: [], totalMatched: 0, error: remote.error };
      }
      rawContent = remote.content;
    }
    if (!rawContent) {
      return { ok: false, items: [], totalMatched: 0, error: 'Bos M3U listesi.' };
    }
    parsedCatalog = parseRawM3uToFoldersAndItems(rawContent);
    iptvRuntimeCache.parsedM3uByServerKey.set(serverKey, parsedCatalog);
  }

  const scored: Array<{ isTr: boolean; score: number; item: IptvCatalogItem }> = [];
  for (const rawItem of parsedCatalog.allItems) {
    if (isFakeSeparatorItemTitle(rawItem.name)) continue;
    if (scope !== 'all' && rawItem.kind !== scope) continue;
    const sc = scoreSmartSearchItem(rawItem, clauses, foldedQuery);
    if (sc <= 0) continue;
    scored.push({
      isTr: isTurkishPriorityItem(rawItem),
      score: sc,
      item: {
        ...rawItem,
        id: `${server.id}::${rawItem.id}`,
        serverId: server.id,
        serverName: server.name,
      },
    });
  }

  scored.sort((a, b) => {
    const trDiff = (b.isTr ? 1 : 0) - (a.isTr ? 1 : 0);
    if (trDiff !== 0) return trDiff;
    return b.score - a.score;
  });

  return {
    ok: true,
    items: scored.slice(0, 180).map((s) => s.item),
    totalMatched: scored.length,
  };
}


// -------------------------------------------------------------------------
// Kendi Kendini Onaran (Auto-Heal) Akilli Favori & Muzik Yedekleme Motoru
// Kayitli kanal linki uctugunda veya 1/1 koltugu doldugunda havuzdaki acik .m3u
// (iptv-org music.m3u vb.) ve aktif Xtream/Portal sunucularindan yeni yayini bulup baglar!
// -------------------------------------------------------------------------
export const EVERGREEN_OPEN_MUSIC_M3U_URLS: ReadonlyArray<{
  url: string;
  name: string;
}> = [
  {
    url: 'https://iptv-org.github.io/iptv/categories/music.m3u',
    name: 'iptv-org • music.m3u (Acik Muzik Havuzu)',
  },
  {
    url: 'https://iptv-org.github.io/iptv/languages/tur.m3u',
    name: 'iptv-org • tur.m3u (Acik Turkce Havuz)',
  },
];

function extractStreamHostKey(rawUrl: string, fallbackServerName = ''): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return fallbackServerName.toLowerCase();
  if (trimmed.includes('mode=portal')) {
    const pMatch = trimmed.match(/[?&]p=([^&]+)/);
    if (pMatch?.[1]) return `portal:${pMatch[1]}`;
  }
  try {
    const p = new URL(trimmed, 'https://localhost');
    return p.host.toLowerCase();
  } catch {
    return fallbackServerName.toLowerCase() || trimmed.slice(0, 32).toLowerCase();
  }
}

export function buildAllPlayableUrlsForFavorite(fav: IptvFavoriteItem): {
  urls: string[];
  variantLabels: string[];
} {
  const urls: string[] = [];
  const variantLabels: string[] = [];
  const seen = new Set<string>();

  const appendPrepared = (
    primary: string,
    fallbackTs: string | undefined,
    baseLabel: string,
  ) => {
    const prepared = prepareIptvStreamUrlsForPlayer(primary, fallbackTs);
    prepared.forEach((u, idx) => {
      const key = u.trim();
      if (!key || seen.has(key)) return;
      seen.add(key);
      urls.push(key);
      variantLabels.push(idx === 0 ? baseLabel : `${baseLabel} (Alt)`);
    });
  };

  const cleanPrimarySrv = (fav.serverName || 'Ana Sunucu')
    .replace(/^https?:\/\//i, '')
    .slice(0, 26);
  appendPrepared(fav.streamUrl, fav.fallbackTsUrl, `Ana • ${cleanPrimarySrv}`);

  for (let i = 0; i < (fav.backupStreams?.length ?? 0); i += 1) {
    if (urls.length >= 10) break;
    const b = fav.backupStreams![i];
    const cleanB = (b.serverName || `Sunucu ${i + 2}`)
      .replace(/^https?:\/\//i, '')
      .slice(0, 24);
    const prefix = b.isPermanentM3u ? `Yedek ${i + 1} (Acik M3U)` : `Yedek ${i + 1}`;
    appendPrepared(b.streamUrl, b.fallbackTsUrl, `${prefix} • ${cleanB}`);
  }

  return { urls, variantLabels };
}

export function exportFavoritesAsM3uContent(favorites: IptvFavoriteItem[]): string {
  const lines: string[] = ['#EXTM3U'];

  for (const fav of favorites) {
    if (!fav.streamUrl) continue;
    const cat = resolveFavoriteCategory(fav);
    const groupTitle =
      cat === 'music'
        ? 'Muzik Favorilerim'
        : cat === 'vod'
        ? 'VOD Film Favorilerim'
        : 'Canli TV Favorilerim';
    const title = (fav.cleanDisplayTitle || fav.name || 'Kanal').replace(/[\r\n]+/g, ' ').trim();
    const logoAttr = fav.poster ? ` tvg-logo="${fav.poster.replace(/"/g, '')}"` : '';

    const primaryUrl = fav.streamUrl.startsWith('/api/stream?')
      ? `${getPanelSelfOrigin()}${fav.streamUrl}`
      : fav.streamUrl;
    lines.push(`#EXTINF:-1${logoAttr} group-title="${groupTitle}",${title}`);
    lines.push(primaryUrl);

    for (let i = 0; i < Math.min(fav.backupStreams?.length ?? 0, 3); i += 1) {
      const b = fav.backupStreams![i];
      if (!b?.streamUrl) continue;
      const bUrl = b.streamUrl.startsWith('/api/stream?')
        ? `${getPanelSelfOrigin()}${b.streamUrl}`
        : b.streamUrl;
      lines.push(
        `#EXTINF:-1${logoAttr} group-title="${groupTitle} (Yedekler)",${title} [Yedek ${
          i + 1
        } - ${b.serverName}]`,
      );
      lines.push(bUrl);
    }
  }

  return `${lines.join('\n')}\n`;
}

function stripOptionalTrailingTvToken(tokens: string[]): string[] {
  if (tokens.length >= 3 && tokens[tokens.length - 1] === 'tv') {
    return tokens.slice(0, -1);
  }
  return tokens;
}

export function scoreFavoriteReplacementMatch(
  fav: IptvFavoriteItem,
  candidate: IptvCatalogItem,
  isPermanentM3uServer: boolean,
): number {
  if (candidate.kind !== fav.kind) return 0;
  if (!candidate.streamUrl || isFakeSeparatorItemTitle(candidate.name)) return 0;

  const targetIdentity = extractCleanChannelIdentity(fav.name);
  const targetQuery = normalizeCompoundBrandTokens(fav.cleanQuery || targetIdentity.cleanQuery);
  const candIdentity = extractCleanChannelIdentity(candidate.name);
  const candQuery = candIdentity.cleanQuery;

  if (!targetQuery || !candQuery) return 0;

  const targetTokens = targetQuery.split(/\s+/).filter(Boolean);
  const candTokens = candQuery.split(/\s+/).filter(Boolean);
  if (targetTokens.length === 0 || candTokens.length === 0) return 0;

  // 1. Sayisal ve on-yil (80s, 90s, 1, 2, 7, 8, 100) eslesme zorunlulugu!
  // Boylece MTV 80s ASLA MTV 90s ile, beIN Sports 1 ASLA beIN Sports 2 ile karismaz!
  const numericRe = /^\d+(?:s|p)?$/;
  const targetNums = targetTokens.filter((t) => numericRe.test(t));
  const candNums = candTokens.filter((t) => numericRe.test(t));
  if (targetNums.join('|') !== candNums.join('|')) {
    return 0;
  }

  const coreTarget = stripOptionalTrailingTvToken(targetTokens);
  const coreCand = stripOptionalTrailingTvToken(candTokens);
  const coreTargetStr = coreTarget.join(' ');
  const coreCandStr = coreCand.join(' ');

  let score = 0;

  if (targetQuery === candQuery || coreTargetStr === coreCandStr) {
    score = 240;
  } else if (
    coreTarget.length >= 2 &&
    coreTarget.every((tok) => coreCand.includes(tok)) &&
    coreCand.length <= coreTarget.length + 1
  ) {
    score = 165;
  } else if (
    coreTarget.length === 1 &&
    coreTarget[0].length >= 4 &&
    coreCand.length === 1 &&
    coreCand[0] === coreTarget[0]
  ) {
    score = 200;
  } else {
    return 0;
  }

  // Acik / kalici M3U kaynaklarina (iptv-org music.m3u vb.) yuksek dayaniklilik bonusu ver
  if (isPermanentM3uServer) {
    score += 55;
  }
  if (isTurkishPriorityItem(candidate)) {
    score += 18;
  }
  if (/(\b4k\b|\buhd\b|\bfhd\b|\b1080p\b)/i.test(candidate.name)) {
    score += 12;
  } else if (/(\bhd\b|\b720p\b)/i.test(candidate.name)) {
    score += 6;
  }

  return score;
}

export async function verifyFavoriteStreamReachableClient(
  rawStreamUrl: string,
  kind: 'live' | 'vod',
  allServers: IptvServerEntry[] = [],
): Promise<boolean> {
  const trimmed = (rawStreamUrl || '').trim();
  if (!trimmed) return false;

  // STB Portal dinamik tunel linkiyse (/api/stream?mode=portal&p=...)
  if (trimmed.includes('mode=portal')) {
    try {
      const full = trimmed.startsWith('/') ? `https://localhost${trimmed}` : trimmed;
      const parsed = new URL(full);
      const pB64 = parsed.searchParams.get('p') || '';
      if (!pB64) return false;
      const matchingPortal = allServers.find(
        (s) =>
          s.kind === 'portal' &&
          s.portalUrl &&
          toBase64UrlUtf8(s.portalUrl) === pB64 &&
          s.health?.active !== false,
      );
      if (matchingPortal) return true;
    } catch {
      return false;
    }
  }

  if (!/^https?:\/\//i.test(trimmed)) return false;

  try {
    const qs = new URLSearchParams({
      action: 'probe_stream',
      url: trimmed,
      kind,
    });
    const res = await fetch(`/api/iptv?${qs.toString()}`, { cache: 'no-store' });
    const data = (await res.json()) as { ok?: boolean; playable?: boolean };
    if (data?.playable) {
      return true;
    }
  } catch {
    // Fall through to Istanbul Worker check
  }

  // ABD Vercel veri merkezi TR IP engeline takildiysa Istanbul Cloudflare Worker uzerinden kontrol et
  const istWorker = getIstanbulWorkerForUrl(trimmed);
  if (istWorker) {
    const okViaIst = await probeSingleStreamViaIstanbulWorker(
      istWorker,
      trimmed,
      kind === 'live',
      5800,
    );
    if (okViaIst) return true;
  }

  return false;
}

export async function harvestAndHealSingleFavorite(
  rawFav: IptvFavoriteItem,
  allServers: IptvServerEntry[],
  options?: {
    verifyPrimaryFirst?: boolean;
    forceReplacePrimary?: boolean;
    probeReplacementBytes?: boolean;
  },
): Promise<{
  updated: IptvFavoriteItem;
  changed: boolean;
  healedPrimary: boolean;
  primaryAlive: boolean;
  backupCount: number;
}> {
  const fav = enrichIptvFavoriteItem(rawFav);
  const searchQ = (fav.cleanQuery || fav.cleanDisplayTitle || fav.name).trim();
  const verifyPrimary = options?.verifyPrimaryFirst ?? true;
  const forceReplace = Boolean(options?.forceReplacePrimary);
  const shouldProbeReplacement = options?.probeReplacementBytes ?? true;

  let primaryAlive = !forceReplace;
  if (verifyPrimary && !forceReplace) {
    primaryAlive = await verifyFavoriteStreamReachableClient(fav.streamUrl, fav.kind, allServers);
  }

  if (!searchQ || allServers.length === 0) {
    const nextStatus = primaryAlive ? fav.healStatus ?? 'healthy' : 'waiting_backup';
    const updatedNoPool: IptvFavoriteItem = {
      ...fav,
      healStatus: nextStatus,
    };
    return {
      updated: updatedNoPool,
      changed: updatedNoPool.healStatus !== rawFav.healStatus,
      healedPrimary: false,
      primaryAlive,
      backupCount: fav.backupStreams?.length ?? 0,
    };
  }

  // 1. Katman: Acik / Kalici M3U Listeleri (iptv-org music.m3u, tur.m3u vb.) +
  // 2. Katman: Aktif & Yayini Dogrulanmis Xtream / STB Portal Sunuculari
  const permanentM3uServers = allServers.filter(
    (s) =>
      (s.kind === 'm3u' || s.kind === 'local-m3u') &&
      s.health?.active !== false &&
      !isServerConfirmedLocked(s.health),
  );

  const playableApiServers = sortIptvServersByQuality(
    allServers.filter(
      (s) =>
        isApiCatalogIptvServer(s) &&
        s.health?.active !== false &&
        !isServerConfirmedLocked(s.health),
    ),
  ).slice(0, 16);

  const candidateServers = [...permanentM3uServers.slice(0, 10), ...playableApiServers];
  const rawMatches: Array<{
    score: number;
    item: IptvCatalogItem;
    server: IptvServerEntry;
    isPermanentM3u: boolean;
  }> = [];

  const CONCURRENCY = 4;
  let cursor = 0;

  const worker = async () => {
    while (cursor < candidateServers.length) {
      const idx = cursor;
      cursor += 1;
      const srv = candidateServers[idx];
      const isPerm = srv.kind === 'm3u' || srv.kind === 'local-m3u';
      const searchRes = await searchSingleIptvServer(srv, searchQ, fav.kind);
      if (!searchRes.ok || searchRes.items.length === 0) continue;

      for (const cand of searchRes.items) {
        const sc = scoreFavoriteReplacementMatch(fav, cand, isPerm);
        if (sc > 0) {
          rawMatches.push({
            score: sc,
            item: cand,
            server: srv,
            isPermanentM3u: isPerm,
          });
        }
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, candidateServers.length) }, () => worker()),
  );

  // Mevcut kayitli backupStreams icindeki hala farkli sunucuda duran yedekleri de aday havuzunun sonuna ekle
  for (const oldB of fav.backupStreams ?? []) {
    if (!oldB?.streamUrl) continue;
    rawMatches.push({
      score: oldB.isPermanentM3u ? 145 : 110,
      item: {
        id: `old-b-${oldB.streamUrl}`,
        kind: fav.kind,
        name: fav.cleanDisplayTitle || fav.name,
        poster: fav.poster,
        rating: '',
        year: '',
        ext: fav.ext,
        streamUrl: oldB.streamUrl,
        fallbackTsUrl: oldB.fallbackTsUrl,
        serverName: oldB.serverName,
      },
      server: {
        id: 'cached-backup',
        kind: oldB.isPermanentM3u ? 'm3u' : 'xtream',
        name: oldB.serverName,
        addedAt: 0,
      },
      isPermanentM3u: Boolean(oldB.isPermanentM3u),
    });
  }

  rawMatches.sort((a, b) => b.score - a.score);

  // Her sunucu hostundan EN FAZLA 1 aday sec ki 6 yedek = 6 tamamen bagimsiz sunucu olsun!
  const distinctHostCandidates: typeof rawMatches = [];
  const seenHosts = new Set<string>();
  const primaryHostKey = extractStreamHostKey(fav.streamUrl, fav.serverName);

  if (primaryAlive) {
    seenHosts.add(primaryHostKey);
  }

  for (const m of rawMatches) {
    if (m.item.streamUrl === fav.streamUrl) continue;
    const hKey = extractStreamHostKey(m.item.streamUrl, m.server.name);
    if (seenHosts.has(hKey)) continue;
    seenHosts.add(hKey);
    distinctHostCandidates.push(m);
    if (distinctHostCandidates.length >= 8) break;
  }

  // A) Ana link saglamsa: yeni toplanan farkli sunucu yedeklerini backupStreams icine yaz
  if (primaryAlive) {
    const nextBackups: IptvFavoriteBackupEntry[] = distinctHostCandidates.slice(0, 6).map((m) => ({
      streamUrl: m.item.streamUrl,
      ...(m.item.fallbackTsUrl ? { fallbackTsUrl: m.item.fallbackTsUrl } : {}),
      serverName: formatCleanIptvServerDisplay(m.server).cleanTitle || m.server.name,
      ...(m.isPermanentM3u ? { isPermanentM3u: true } : {}),
    }));

    const prevBackupSig = (fav.backupStreams ?? []).map((b) => b.streamUrl).join('|');
    const nextBackupSig = nextBackups.map((b) => b.streamUrl).join('|');

    const updatedHealthy: IptvFavoriteItem = {
      ...fav,
      poster: fav.poster || distinctHostCandidates[0]?.item.poster || '',
      backupStreams: nextBackups,
      healStatus: fav.healStatus === 'healed' ? 'healed' : 'healthy',
    };

    return {
      updated: updatedHealthy,
      changed: prevBackupSig !== nextBackupSig || updatedHealthy.cleanQuery !== rawFav.cleanQuery,
      healedPrimary: false,
      primaryAlive: true,
      backupCount: nextBackups.length,
    };
  }

  // B) Ana link UCMUS / CEVAP VERMIYOR -> Adaylar arasindan gercekten video verisi veren ilk sunucuyu yeni Ana Yayin yap!
  let chosenReplacementIdx = -1;
  if (!shouldProbeReplacement && distinctHostCandidates.length > 0) {
    chosenReplacementIdx = 0;
  } else {
    for (let i = 0; i < Math.min(distinctHostCandidates.length, 5); i += 1) {
      const cand = distinctHostCandidates[i];
      const okPrimary = await verifyFavoriteStreamReachableClient(
        cand.item.streamUrl,
        fav.kind,
        allServers,
      );
      if (okPrimary) {
        chosenReplacementIdx = i;
        break;
      }
      if (cand.item.fallbackTsUrl) {
        const okFb = await verifyFavoriteStreamReachableClient(
          cand.item.fallbackTsUrl,
          fav.kind,
          allServers,
        );
        if (okFb) {
          chosenReplacementIdx = i;
          break;
        }
      }
    }
  }

  if (chosenReplacementIdx >= 0) {
    const winner = distinctHostCandidates[chosenReplacementIdx];
    const remainingForBackups = distinctHostCandidates.filter(
      (_, idx) => idx !== chosenReplacementIdx,
    );
    const nextBackups: IptvFavoriteBackupEntry[] = remainingForBackups.slice(0, 6).map((m) => ({
      streamUrl: m.item.streamUrl,
      ...(m.item.fallbackTsUrl ? { fallbackTsUrl: m.item.fallbackTsUrl } : {}),
      serverName: formatCleanIptvServerDisplay(m.server).cleanTitle || m.server.name,
      ...(m.isPermanentM3u ? { isPermanentM3u: true } : {}),
    }));

    const winnerServerLabel =
      formatCleanIptvServerDisplay(winner.server).cleanTitle || winner.server.name;

    const healedFav: IptvFavoriteItem = {
      ...fav,
      poster: fav.poster || winner.item.poster || '',
      ext: winner.item.ext || fav.ext,
      streamUrl: winner.item.streamUrl,
      fallbackTsUrl: winner.item.fallbackTsUrl,
      serverName: winnerServerLabel,
      backupStreams: nextBackups,
      healStatus: 'healed',
      lastHealedAt: Date.now(),
    };

    return {
      updated: healedFav,
      changed: true,
      healedPrimary: true,
      primaryAlive: true,
      backupCount: nextBackups.length,
    };
  }

  // C) Su an havuzda calisan kopya bulunamadi -> ASLA SILME, "waiting_backup" olarak sakla!
  const waitingFav: IptvFavoriteItem = {
    ...fav,
    healStatus: 'waiting_backup',
  };
  return {
    updated: waitingFav,
    changed: waitingFav.healStatus !== rawFav.healStatus,
    healedPrimary: false,
    primaryAlive: false,
    backupCount: fav.backupStreams?.length ?? 0,
  };
}

// -------------------------------------------------------------------------
// Bulut IPTV Kasasi (PC / Galaxy S23 Ultra <-> LG OLED55C34LA webOS Senkronu)
// Ek SQL tablosu gerektirmeden stream_sources tablosunda tek bir gizli satirda saklanir!
// -------------------------------------------------------------------------
const IPTV_VAULT_LOCAL_UPDATED_AT_KEY = 'stream-hub-iptv-vault-updated-at-v1';

export type IptvCloudVaultNightEntry = {
  k: 'v' | 's';
  tr: 'intense' | 'explicit_scene' | 'seductive';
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

export type IptvVodWatchProgressEntry = {
  pos: number;
  dur: number;
  ts: number;
  title?: string;
};

export type IptvCloudVaultPayload = {
  version: 1;
  updatedAt: number;
  servers: IptvServerEntry[];
  hunterSources: IptvHunterSource[];
  favorites: IptvFavoriteItem[];
  nightMemory?: IptvCloudVaultNightEntry[];
  vodProgress?: Record<string, IptvVodWatchProgressEntry>;
};

export function getLocalIptvVaultUpdatedAt(): number {
  if (typeof window === 'undefined') return 0;
  try {
    return Number.parseInt(localStorage.getItem(IPTV_VAULT_LOCAL_UPDATED_AT_KEY) || '0', 10) || 0;
  } catch {
    return 0;
  }
}

export function setLocalIptvVaultUpdatedAt(ts: number): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(IPTV_VAULT_LOCAL_UPDATED_AT_KEY, String(ts));
  } catch {
    // Ignore storage quota errors
  }
}

function doesStreamMatchSpecificServer(
  streamUrl: string,
  serverName: string,
  srv: IptvServerEntry,
): boolean {
  const u = (streamUrl || '').trim();
  if (srv.kind === 'xtream' && srv.host) {
    const srvHostKey = extractStreamHostKey(srv.host, srv.name);
    const urlHostKey = extractStreamHostKey(u, '');
    if (!srvHostKey || srvHostKey !== urlHostKey) return false;
    if (!srv.username) return true;
    const encU = encodeURIComponent(srv.username);
    return (
      u.includes(`/${srv.username}/`) ||
      u.includes(`/${encU}/`) ||
      u.includes(`username=${srv.username}`) ||
      u.includes(`username=${encU}`)
    );
  }

  if (srv.kind === 'portal' && srv.portalUrl && u.includes('mode=portal')) {
    const pB64 = toBase64UrlUtf8(srv.portalUrl);
    return u.includes(`p=${pB64}`);
  }

  if (srv.kind === 'm3u' || srv.kind === 'local-m3u') {
    const cleanSrvTitle = formatCleanIptvServerDisplay(srv).cleanTitle;
    const sName = (serverName || '').trim().toLowerCase();
    if (!sName) return false;
    return (
      sName === srv.name.trim().toLowerCase() ||
      (Boolean(cleanSrvTitle) && sName === cleanSrvTitle.trim().toLowerCase())
    );
  }

  return false;
}

export function isFavoritePrimaryOrphanedOrDead(
  fav: IptvFavoriteItem,
  allServers: IptvServerEntry[],
): boolean {
  if (!fav.streamUrl || fav.healStatus === 'waiting_backup') return true;
  if (allServers.length === 0) return false;

  const matchingActive = allServers.some(
    (srv) =>
      doesStreamMatchSpecificServer(fav.streamUrl, fav.serverName, srv) &&
      srv.health?.active !== false &&
      !isServerConfirmedLocked(srv.health),
  );
  if (matchingActive) return false;

  const matchingDeadOrLocked = allServers.some(
    (srv) =>
      doesStreamMatchSpecificServer(fav.streamUrl, fav.serverName, srv) &&
      (srv.health?.active === false || isServerConfirmedLocked(srv.health)),
  );
  if (matchingDeadOrLocked) return true;

  const urlLow = fav.streamUrl.toLowerCase();
  if (urlLow.includes('iptv-org') || urlLow.includes('akamaized.net')) {
    return false;
  }
  const hasAnyMatchingInPool = allServers.some((srv) =>
    doesStreamMatchSpecificServer(fav.streamUrl, fav.serverName, srv),
  );
  return !hasAnyMatchingInPool;
}

export function evictDeletedServersFromFavorites(
  currentFavorites: IptvFavoriteItem[],
  deletedServers: IptvServerEntry[],
  remainingServers: IptvServerEntry[],
): {
  nextFavorites: IptvFavoriteItem[];
  changed: boolean;
  promotedCount: number;
  orphanedFavorites: IptvFavoriteItem[];
} {
  if (currentFavorites.length === 0 || deletedServers.length === 0) {
    return {
      nextFavorites: currentFavorites,
      changed: false,
      promotedCount: 0,
      orphanedFavorites: [],
    };
  }

  let changed = false;
  let promotedCount = 0;
  const orphanedFavorites: IptvFavoriteItem[] = [];

  const isOwnedByDeletedAndNotRemaining = (streamUrl: string, srvName: string): boolean => {
    const stillActiveInRemaining = remainingServers.some(
      (rem) =>
        doesStreamMatchSpecificServer(streamUrl, srvName, rem) &&
        rem.health?.active !== false &&
        !isServerConfirmedLocked(rem.health),
    );
    if (stillActiveInRemaining) return false;
    return deletedServers.some((del) => doesStreamMatchSpecificServer(streamUrl, srvName, del));
  };

  const nextFavorites = currentFavorites.map((rawFav) => {
    const fav = enrichIptvFavoriteItem(rawFav);
    const prevBackups = fav.backupStreams ?? [];
    const survivingBackups = prevBackups.filter(
      (b) => !isOwnedByDeletedAndNotRemaining(b.streamUrl, b.serverName),
    );
    const backupsPruned = survivingBackups.length !== prevBackups.length;
    const primaryDeleted = isOwnedByDeletedAndNotRemaining(fav.streamUrl, fav.serverName);

    if (!primaryDeleted && !backupsPruned) {
      return rawFav;
    }

    changed = true;

    if (primaryDeleted) {
      if (survivingBackups.length > 0) {
        const promoted = survivingBackups[0];
        promotedCount += 1;
        return {
          ...fav,
          streamUrl: promoted.streamUrl,
          fallbackTsUrl: promoted.fallbackTsUrl,
          serverName: promoted.serverName,
          backupStreams: survivingBackups.slice(1),
          healStatus: 'healed' as const,
          lastHealedAt: Date.now(),
        };
      }

      const waitingItem: IptvFavoriteItem = {
        ...fav,
        backupStreams: [],
        healStatus: 'waiting_backup',
      };
      orphanedFavorites.push(waitingItem);
      return waitingItem;
    }

    return {
      ...fav,
      backupStreams: survivingBackups,
    };
  });

  return {
    nextFavorites,
    changed,
    promotedCount,
    orphanedFavorites,
  };
}

export function absorbCatalogItemsIntoFavorites(
  currentFavorites: IptvFavoriteItem[],
  catalogItems: IptvCatalogItem[],
  defaultServer: IptvServerEntry | null,
  allServers: IptvServerEntry[],
): {
  nextFavorites: IptvFavoriteItem[];
  changed: boolean;
  adoptedPrimaryCount: number;
  addedBackupCount: number;
} {
  if (currentFavorites.length === 0 || catalogItems.length === 0) {
    return {
      nextFavorites: currentFavorites,
      changed: false,
      adoptedPrimaryCount: 0,
      addedBackupCount: 0,
    };
  }

  const serversById = new Map(allServers.map((s) => [s.id, s]));
  const favIndexByCanonical = new Map<string, number>();
  const workingFavs = currentFavorites.map((f, idx) => {
    const enriched = enrichIptvFavoriteItem(f);
    if (enriched.canonicalId && !favIndexByCanonical.has(enriched.canonicalId)) {
      favIndexByCanonical.set(enriched.canonicalId, idx);
    }
    return enriched;
  });

  if (favIndexByCanonical.size === 0) {
    return {
      nextFavorites: currentFavorites,
      changed: false,
      adoptedPrimaryCount: 0,
      addedBackupCount: 0,
    };
  }

  let changed = false;
  let adoptedPrimaryCount = 0;
  let addedBackupCount = 0;

  for (const item of catalogItems) {
    if (item.kind !== 'live' && item.kind !== 'vod') continue;
    if (!item.streamUrl || isFakeSeparatorItemTitle(item.name)) continue;

    const cKey = buildFavoriteCanonicalIdentityKey(item.kind, item.name);
    if (!cKey) continue;
    const favIdx = favIndexByCanonical.get(cKey);
    if (favIdx === undefined) continue;

    const owningSrv = (item.serverId ? serversById.get(item.serverId) : null) ?? defaultServer;
    if (
      owningSrv &&
      (owningSrv.health?.active === false || isServerConfirmedLocked(owningSrv.health))
    ) {
      continue;
    }

    const fav = workingFavs[favIdx];
    const cleanSrvLabel = owningSrv
      ? formatCleanIptvServerDisplay(owningSrv).cleanTitle || owningSrv.name
      : item.serverName || 'IPTV Sunucu';
    const isPerm = owningSrv ? owningSrv.kind === 'm3u' || owningSrv.kind === 'local-m3u' : false;

    const candHostKey = extractStreamHostKey(item.streamUrl, cleanSrvLabel);
    const primaryOrphaned = isFavoritePrimaryOrphanedOrDead(fav, allServers);

    if (primaryOrphaned && item.streamUrl !== fav.streamUrl) {
      const filteredBackups = (fav.backupStreams ?? []).filter(
        (b) =>
          b.streamUrl !== item.streamUrl &&
          extractStreamHostKey(b.streamUrl, b.serverName) !== candHostKey,
      );
      workingFavs[favIdx] = {
        ...fav,
        poster: fav.poster || item.poster || '',
        ext: item.ext || fav.ext,
        streamUrl: item.streamUrl,
        fallbackTsUrl: item.fallbackTsUrl,
        serverName: cleanSrvLabel,
        backupStreams: filteredBackups.slice(0, 7),
        healStatus: 'healed',
        lastHealedAt: Date.now(),
      };
      changed = true;
      adoptedPrimaryCount += 1;
      continue;
    }

    if (item.streamUrl === fav.streamUrl) continue;
    const primaryHostKey = extractStreamHostKey(fav.streamUrl, fav.serverName);
    if (candHostKey === primaryHostKey) continue;

    const curBackups = fav.backupStreams ?? [];
    if (curBackups.length >= 8) continue;
    const hostAlreadyInBackups = curBackups.some(
      (b) =>
        b.streamUrl === item.streamUrl ||
        extractStreamHostKey(b.streamUrl, b.serverName) === candHostKey,
    );
    if (hostAlreadyInBackups) continue;

    const nextEntry: IptvFavoriteBackupEntry = {
      streamUrl: item.streamUrl,
      ...(item.fallbackTsUrl ? { fallbackTsUrl: item.fallbackTsUrl } : {}),
      serverName: cleanSrvLabel,
      ...(isPerm ? { isPermanentM3u: true } : {}),
    };

    workingFavs[favIdx] = {
      ...fav,
      poster: fav.poster || item.poster || '',
      backupStreams: isPerm
        ? [nextEntry, ...curBackups].slice(0, 8)
        : [...curBackups, nextEntry].slice(0, 8),
    };
    changed = true;
    addedBackupCount += 1;
  }

  return {
    nextFavorites: changed ? workingFavs : currentFavorites,
    changed,
    adoptedPrimaryCount,
    addedBackupCount,
  };
}

export function saveIptvFavorites(favorites: IptvFavoriteItem[]): void {
  const deduped = deduplicateFavoritesByCanonicalIdentity(favorites);
  writeFavoritesToBrowserStorages(deduped);
}

export function serializeIptvCloudVault(input: {
  servers: IptvServerEntry[];
  hunterSources: IptvHunterSource[];
  favorites: IptvFavoriteItem[];
  nightMemory?: IptvCloudVaultNightEntry[];
  vodProgress?: Record<string, IptvVodWatchProgressEntry>;
  updatedAt?: number;
}): string {
  // Yerel .m3u dosyalarini (local-m3u) veritabanini sisirmemek icin bulut kasasina koyma;
  // uzaktan erisilebilen tum Xtream ve uzak .M3U sunucularini saglik rozetleriyle birlikte esitle!
  const remoteServers = pruneIptvServersToCapacity(
    sortIptvServersByQuality(input.servers.filter((s) => s.kind !== 'local-m3u')),
    MAX_IPTV_SERVERS_POOL,
  ).map((s) => ({
      id: s.id,
      kind: s.kind,
      name: s.name,
      ...(s.host ? { host: s.host } : {}),
      ...(s.username ? { username: s.username } : {}),
      ...(s.password ? { password: s.password } : {}),
      ...(s.portalUrl ? { portalUrl: s.portalUrl } : {}),
      ...(s.macs && s.macs.length > 0 ? { macs: s.macs.slice(0, 35) } : {}),
      ...(s.m3uUrl ? { m3uUrl: s.m3uUrl } : {}),
      ...(s.sourceLabel ? { sourceLabel: s.sourceLabel } : {}),
      ...(s.manualAdded ? { manualAdded: true } : {}),
      addedAt: s.addedAt,
      ...(s.pinned ? { pinned: true } : {}),
      ...(s.health ? { health: s.health } : {}),
    }));

  const payload: IptvCloudVaultPayload = {
    version: 1,
    updatedAt: input.updatedAt ?? Date.now(),
    servers: remoteServers,
    hunterSources: input.hunterSources.slice(0, MAX_IPTV_HUNTER_SOURCES_POOL),
    favorites: input.favorites.slice(0, MAX_IPTV_FAVORITES_POOL),
    ...(input.nightMemory && input.nightMemory.length > 0
      ? {
          nightMemory: input.nightMemory.slice(
            0,
            CLOUD_NIGHT_MEMORY_SHARD_SIZE * MAX_CLOUD_NIGHT_MEMORY_SHARDS,
          ),
        }
      : {}),
    ...(input.vodProgress && Object.keys(input.vodProgress).length > 0
      ? {
          vodProgress: Object.fromEntries(
            Object.entries(input.vodProgress)
              .sort((a, b) => (b[1]?.ts || 0) - (a[1]?.ts || 0))
              .slice(0, 1000),
          ),
        }
      : {}),
  };

  return JSON.stringify(payload);
}

export function parseIptvCloudVault(rawJson?: string | null): IptvCloudVaultPayload | null {
  if (!rawJson || typeof rawJson !== 'string' || !rawJson.trim()) return null;
  try {
    const parsed = JSON.parse(rawJson) as Partial<IptvCloudVaultPayload>;
    if (!parsed || typeof parsed !== 'object') return null;

    const servers = Array.isArray(parsed.servers)
      ? parsed.servers.filter(
          (x): x is IptvServerEntry =>
            Boolean(x && typeof x === 'object' && typeof (x as IptvServerEntry).id === 'string'),
        )
      : [];
    const hunterSources = Array.isArray(parsed.hunterSources)
      ? parsed.hunterSources.filter(
          (x): x is IptvHunterSource =>
            Boolean(
              x &&
                typeof x === 'object' &&
                typeof (x as IptvHunterSource).id === 'string' &&
                typeof (x as IptvHunterSource).rawTarget === 'string',
            ),
        )
      : [];
    const favorites = Array.isArray(parsed.favorites)
      ? deduplicateFavoritesByCanonicalIdentity(
          parsed.favorites.filter(
            (x): x is IptvFavoriteItem =>
              Boolean(
                x && typeof x === 'object' && typeof (x as IptvFavoriteItem).favKey === 'string',
              ),
          ),
        )
      : [];

    const nightMemory = Array.isArray(parsed.nightMemory)
      ? parsed.nightMemory.filter(
          (x): x is IptvCloudVaultNightEntry =>
            Boolean(
              x &&
                typeof x === 'object' &&
                typeof (x as IptvCloudVaultNightEntry).ti === 'string' &&
                ((x as IptvCloudVaultNightEntry).tr === 'intense' ||
                  (x as IptvCloudVaultNightEntry).tr === 'explicit_scene' ||
                  (x as IptvCloudVaultNightEntry).tr === 'seductive'),
            ),
        )
      : [];

    const vodProgress: Record<string, IptvVodWatchProgressEntry> = {};
    if (parsed.vodProgress && typeof parsed.vodProgress === 'object') {
      for (const [k, v] of Object.entries(parsed.vodProgress)) {
        if (
          k.startsWith('iptv_') &&
          !k.includes('::tmdb:') &&
          v &&
          typeof v === 'object' &&
          typeof v.pos === 'number' &&
          typeof v.dur === 'number' &&
          v.pos >= 5 &&
          v.dur >= 30
        ) {
          vodProgress[k] = {
            pos: Math.floor(v.pos),
            dur: Math.floor(v.dur),
            ts: typeof v.ts === 'number' ? v.ts : 1,
            ...(typeof v.title === 'string' ? { title: v.title } : {}),
          };
        }
      }
    }

    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 1,
      servers: sortIptvServersByQuality(servers),
      hunterSources,
      favorites,
      ...(nightMemory.length > 0 ? { nightMemory } : {}),
      ...(Object.keys(vodProgress).length > 0 ? { vodProgress } : {}),
    };
  } catch {
    return null;
  }
}

type IptvCloudVaultNightShardPayload = {
  version: 1;
  isNightShard: true;
  shardIndex: number;
  updatedAt: number;
  nightMemory: IptvCloudVaultNightEntry[];
};

export async function buildShardedCompressedIptvCloudVaultPayloads(
  rawFullVaultJson: string,
): Promise<string[]> {
  const fullParsed = parseIptvCloudVault(rawFullVaultJson);
  if (!fullParsed) {
    return [await compressVaultTextToGzipTag(rawFullVaultJson)];
  }

  const allNight = fullParsed.nightMemory ?? [];
  const primaryNight = allNight.slice(0, CLOUD_NIGHT_MEMORY_SHARD_SIZE);
  const primaryObj: IptvCloudVaultPayload = {
    ...fullParsed,
    ...(primaryNight.length > 0 ? { nightMemory: primaryNight } : {}),
  };
  if (primaryNight.length === 0) {
    delete primaryObj.nightMemory;
  }

  const outShards: string[] = [await compressVaultTextToGzipTag(JSON.stringify(primaryObj))];

  for (
    let offset = CLOUD_NIGHT_MEMORY_SHARD_SIZE, sIdx = 1;
    offset < allNight.length && sIdx < MAX_CLOUD_NIGHT_MEMORY_SHARDS;
    offset += CLOUD_NIGHT_MEMORY_SHARD_SIZE, sIdx += 1
  ) {
    const slice = allNight.slice(offset, offset + CLOUD_NIGHT_MEMORY_SHARD_SIZE);
    if (slice.length === 0) break;
    const shardObj: IptvCloudVaultNightShardPayload = {
      version: 1,
      isNightShard: true,
      shardIndex: sIdx,
      updatedAt: fullParsed.updatedAt,
      nightMemory: slice,
    };
    outShards.push(await compressVaultTextToGzipTag(JSON.stringify(shardObj)));
  }

  return outShards;
}

export async function parseCombinedIptvCloudVaultAsync(
  combinedRaw?: string | null,
): Promise<IptvCloudVaultPayload | null> {
  if (!combinedRaw || typeof combinedRaw !== 'string' || !combinedRaw.trim()) {
    return null;
  }

  const rawParts = combinedRaw
    .split(IPTV_VAULT_SHARD_DELIMITER)
    .map((p) => p.trim())
    .filter(Boolean);
  if (rawParts.length === 0) return null;

  let primaryVault: IptvCloudVaultPayload | null = null;
  const extraShards: Array<{ shardIndex: number; entries: IptvCloudVaultNightEntry[] }> = [];

  for (const part of rawParts) {
    const plainJson = await decompressVaultTextIfGzipTag(part);
    if (!plainJson) continue;
    try {
      const rawObj = JSON.parse(plainJson) as {
        isNightShard?: boolean;
        shardIndex?: number;
        nightMemory?: unknown[];
      };
      if (rawObj && rawObj.isNightShard && Array.isArray(rawObj.nightMemory)) {
        const validEntries = rawObj.nightMemory.filter(
          (x): x is IptvCloudVaultNightEntry =>
            Boolean(
              x &&
                typeof x === 'object' &&
                typeof (x as IptvCloudVaultNightEntry).ti === 'string' &&
                ((x as IptvCloudVaultNightEntry).tr === 'intense' ||
                  (x as IptvCloudVaultNightEntry).tr === 'explicit_scene' ||
                  (x as IptvCloudVaultNightEntry).tr === 'seductive'),
            ),
        );
        extraShards.push({
          shardIndex: typeof rawObj.shardIndex === 'number' ? rawObj.shardIndex : 99,
          entries: validEntries,
        });
        continue;
      }
    } catch {
      continue;
    }

    const asPrimary = parseIptvCloudVault(plainJson);
    if (asPrimary && (!primaryVault || asPrimary.updatedAt >= primaryVault.updatedAt)) {
      primaryVault = asPrimary;
    }
  }

  if (!primaryVault) return null;
  if (extraShards.length === 0) return primaryVault;

  extraShards.sort((a, b) => a.shardIndex - b.shardIndex);
  const combinedNight: IptvCloudVaultNightEntry[] = [...(primaryVault.nightMemory ?? [])];
  for (const sh of extraShards) {
    combinedNight.push(...sh.entries);
  }

  return {
    ...primaryVault,
    ...(combinedNight.length > 0 ? { nightMemory: combinedNight } : {}),
  };
}

const SERIES_EPISODE_GUARD_RE = /\bS\d{1,2}\s*E\d{1,3}\b|\b\d{1,2}\.\s*Bolum\b/i;

const EXTRA_VOD_NOISE_TOKENS = new Set([
  'film',
  'filmi',
  'movie',
  'vod',
  'sinema',
  'yerli',
  'yabanci',
  'uncut',
  'unrated',
  'sansursuz',
  'extended',
  'subtitled',
  'subtitle',
  'eng',
  'en',
  'tl',
  'fil',
  'kor',
  'jpn',
]);

function cleanVodTitleAndTokensForMatch(rawTitle: string): {
  cleanQuery: string;
  tokens: string[];
  numbers: string[];
  extractedYear: string;
  bilingualParts: string[];
} {
  let s = String(rawTitle || '').trim();
  if (!s.includes(' ') && (s.match(/\./g) || []).length >= 2) {
    s = s.replace(/\./g, ' ');
  }
  const yrM = s.match(/(?:\(|\[|\b)(19\d{2}|20\d{2})(?:\)|\]|\b)/);
  const extractedYear = yrM ? yrM[1] : '';

  s = s.replace(/^[\s|┃\[({★☆➤►•\-_:]+/, '');
  s = s.replace(/^\d{1,4}\s*[.\-:|]\s+(?=[A-Za-zÇĞİÖŞÜçğıöşü])/, '');
  s = s.replace(
    /^(?:(?:TR|EN|DE|FR|IT|ES|KR|JP|PH|US|UK|VIP|VOD|FILM|FİLM|SINEMA|NETFLIX|DISNEY\+?|EXXEN|BLUTV|GAIN|MUBI|AMAZON|APPLE|HBO|MAX|TOD|TABII|VIVAMAX|VMX)\s*[:|\-•┃\]>]+\s*)+/i,
    '',
  );
  s = s.replace(/\[[^\]]*\]/g, ' ');
  s = s.replace(
    /\((?:[^)]*(?:4k|uhd|fhd|hd|sd|1080p|720p|dublaj|altyaz|dual|multi|hevc|uncut|unrated|sansursuz|sansürsüz|xyz|com|net|org|vip|panel|iptv|port|\d{2,5})[^)]*)\)/gi,
    ' ',
  );
  if (extractedYear) {
    s = s.replace(new RegExp(`[\\[(]?\\b${extractedYear}\\b[\\])]?`, 'g'), ' ');
  }
  s = s.replace(
    /\b(?:4K|UHD|2160p|1080p|FHD|720p|480p|HD|SD|HEVC|H\.?265|H\.?264|x264|x265|WEB-DL|WEBRip|BluRay|BRRip|HDRip|DVDRip|DUAL|MULTI|TR\s*DUBLAJ|TURKCE\s*DUBLAJ|TÜRKÇE\s*DUBLAJ|TR\s*ALTYAZILI|TURKCE\s*ALTYAZILI|TÜRKÇE\s*ALTYAZILI|ALTYAZILI|DUBLAJ|ALTYAZI|SANSURSUZ|SANSÜRSÜZ|UNCUT|UNRATED)\b/gi,
    ' ',
  );
  s = s.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();

  const bilingualParts =
    /\s+[-–/|]\s+/.test(s) || s.includes('|')
      ? s
          .split(/\s*[-–/|┃]\s*/)
          .map((p) => p.trim())
          .filter((p) => p.length >= 2)
      : [s];

  const folded = foldAsciiChannelText(s)
    .replace(/\bii\b/g, '2')
    .replace(/\biii\b/g, '3')
    .replace(/\biv\b/g, '4');

  const tokens = folded
    .split(/[^a-z0-9]+/)
    .filter(
      (t) =>
        t.length >= 1 &&
        !CHANNEL_NOISE_TOKENS.has(t) &&
        !EXTRA_VOD_NOISE_TOKENS.has(t),
    );
  const numbers = tokens.filter((t) => /^\d+$/.test(t));

  return {
    cleanQuery: tokens.join(' '),
    tokens,
    numbers,
    extractedYear,
    bilingualParts,
  };
}

export type VodAudioEditionKind = 'tr_dub' | 'dual' | 'tr_sub' | 'original';

export function detectVodAudioEditionTag(
  rawName: string,
  groupName = '',
): { kind: VodAudioEditionKind; badge: string } {
  const combined = foldAsciiChannelText(`${rawName || ''} ${groupName || ''}`);
  if (/\b(dual|multi)\b/i.test(combined)) {
    return { kind: 'dual', badge: '🎧 DUAL' };
  }
  if (/\b(dublaj|dublajli|tr\s*dub|turkce\s*dub|yerli\s*film|yerli\s*dizi)\b/i.test(combined)) {
    return { kind: 'tr_dub', badge: '🇹🇷 TR Dublaj' };
  }
  if (/\b(altyazi|altyazili|tr\s*sub|turkce\s*alt)\b/i.test(combined)) {
    return { kind: 'tr_sub', badge: '💬 TR Altyazili' };
  }
  return { kind: 'original', badge: '🌐 Orijinal' };
}

export function buildPrimaryVodEditionLabel(
  rawName: string,
  groupName = '',
  serverName = '',
): string {
  const edition = detectVodAudioEditionTag(rawName, groupName);
  const qualM = (rawName || '').match(/\b(4K|UHD|2160p|1080p|FHD|720p)\b/i);
  const qualSuffix = qualM ? ` (${qualM[1].toUpperCase()})` : '';
  const srvShort = serverName.trim() ? ` • ${serverName.trim().slice(0, 18)}` : '';
  return `${edition.badge}${srvShort}${qualSuffix}`;
}

export function isTurkishDubbedVariantLabel(label: string): boolean {
  const folded = foldAsciiChannelText(label);
  return /\b(dublaj|yerli)\b/i.test(folded) && !/\b(dual|multi|altyazi)\b/i.test(folded);
}

function scoreCrossServerVodCandidate(
  targetAliases: ReadonlyArray<ReturnType<typeof cleanVodTitleAndTokensForMatch>>,
  targetYear: string,
  candidate: IptvCatalogItem,
): number {
  if (candidate.kind !== 'vod' || !candidate.streamUrl) return 0;
  if (isFakeSeparatorItemTitle(candidate.name) || SERIES_EPISODE_GUARD_RE.test(candidate.name)) {
    return 0;
  }

  const candParsed = cleanVodTitleAndTokensForMatch(candidate.name);
  const candYear = (candidate.year || candParsed.extractedYear || '').slice(0, 4);

  if (targetYear && candYear) {
    const y1 = Number.parseInt(targetYear, 10);
    const y2 = Number.parseInt(candYear, 10);
    if (Number.isFinite(y1) && Number.isFinite(y2) && Math.abs(y1 - y2) > 1) {
      return 0;
    }
  }

  const candVariants = [
    candParsed,
    ...candParsed.bilingualParts.map((bp) => cleanVodTitleAndTokensForMatch(bp)),
  ];

  let bestBaseScore = 0;

  for (const targ of targetAliases) {
    if (targ.tokens.length === 0) continue;
    for (const cv of candVariants) {
      if (cv.tokens.length === 0) continue;
      if (targ.numbers.join('|') !== cv.numbers.join('|')) {
        continue;
      }

      if (targ.cleanQuery === cv.cleanQuery) {
        bestBaseScore = Math.max(bestBaseScore, 260);
      } else if (
        targ.tokens.length === 1 &&
        targ.tokens[0].length >= 3 &&
        cv.tokens.includes(targ.tokens[0]) &&
        cv.tokens.length <= 2
      ) {
        // Tek kelimeli filmler ("Hibang", "Tubero", "Oppenheimer", "Gladiator") artik elenmez!
        bestBaseScore = Math.max(bestBaseScore, 205);
      } else if (
        targ.tokens.length >= 2 &&
        targ.tokens.every((tok) => cv.tokens.includes(tok)) &&
        cv.tokens.length <= targ.tokens.length + 2
      ) {
        bestBaseScore = Math.max(bestBaseScore, 195);
      }
    }
  }

  if (bestBaseScore === 0) return 0;

  let bonus = 0;
  if (targetYear && candYear && targetYear === candYear) bonus += 25;
  if (/\b(dublaj|dual|multi)\b/i.test(candidate.name)) bonus += 32;
  else if (/\b(altyazi|altyazili)\b/i.test(candidate.name) || isTurkishPriorityItem(candidate)) {
    bonus += 22;
  }
  if (/\b(4k|uhd|2160p)\b/i.test(candidate.name)) bonus += 16;
  else if (/\b(1080p|fhd)\b/i.test(candidate.name)) bonus += 10;
  if ((candidate.ext || '').toLowerCase() === 'mp4') bonus += 6;

  return bestBaseScore + bonus;
}

export async function discoverCrossServerVodBackups(params: {
  rawTitle: string;
  year?: string;
  tmdbId?: string;
  knownAliases?: string[];
  primaryStreamUrls: string[];
  primaryServerId?: string;
  allServers: IptvServerEntry[];
  signal?: AbortSignal;
  onProgressBackups?: (partial: {
    backupUrls: string[];
    backupLabels: string[];
    matchedServerCount: number;
  }) => void;
}): Promise<{
  backupUrls: string[];
  backupLabels: string[];
  matchedServerCount: number;
}> {
  const rawTitle = (params.rawTitle || '').trim();
  if (!rawTitle || SERIES_EPISODE_GUARD_RE.test(rawTitle) || params.allServers.length === 0) {
    return { backupUrls: [], backupLabels: [], matchedServerCount: 0 };
  }

  const initialParsed = cleanVodTitleAndTokensForMatch(rawTitle);
  let targetYear = (params.year || initialParsed.extractedYear || '').slice(0, 4);
  const rawSearchQueries = new Set<string>();

  for (const bp of initialParsed.bilingualParts) {
    const cleanedBp = cleanVodTitleAndTokensForMatch(bp).cleanQuery;
    if (cleanedBp.length >= 2) {
      rawSearchQueries.add(cleanedBp);
    }
  }
  if (initialParsed.cleanQuery.length >= 2) {
    rawSearchQueries.add(initialParsed.cleanQuery);
  }
  for (const ka of params.knownAliases ?? []) {
    const cleanedKa = cleanVodTitleAndTokensForMatch(ka).cleanQuery;
    if (cleanedKa.length >= 2) rawSearchQueries.add(cleanedKa);
  }

  // TMDB cift dilli (TR <-> Orijinal) ad cozumlemesine en fazla 1.8 sn ver ki yedek taramasini HIC geciktirmesin!
  if (rawSearchQueries.size < 2) {
    const aliasCtrl = new AbortController();
    const aliasTimer = setTimeout(() => aliasCtrl.abort(), 1800);
    const onParentAbort = () => aliasCtrl.abort();
    params.signal?.addEventListener('abort', onParentAbort, { once: true });
    try {
      const qs = new URLSearchParams({
        action: 'vod_aliases',
        title: initialParsed.bilingualParts[0] || initialParsed.cleanQuery || rawTitle,
        ...(targetYear ? { year: targetYear } : {}),
      });
      const aliasRes = await fetch(`/api/cinema?${qs.toString()}`, {
        signal: aliasCtrl.signal,
      });
      if (aliasRes.ok) {
        const aliasData = (await aliasRes.json().catch(() => null)) as {
          ok?: boolean;
          titleTr?: string;
          originalTitle?: string;
          year?: string;
          aliases?: string[];
        } | null;
        if (aliasData?.ok) {
          if (!targetYear && aliasData.year) targetYear = aliasData.year.slice(0, 4);
          for (const candAlias of [
            aliasData.titleTr || '',
            aliasData.originalTitle || '',
            ...(aliasData.aliases ?? []),
          ]) {
            const cleanedAlias = cleanVodTitleAndTokensForMatch(candAlias).cleanQuery;
            if (cleanedAlias.length >= 2) {
              rawSearchQueries.add(cleanedAlias);
            }
          }
        }
      }
    } catch {
      // Proceed immediately with cleaned raw title
    } finally {
      clearTimeout(aliasTimer);
      params.signal?.removeEventListener('abort', onParentAbort);
    }
  }

  if (params.signal?.aborted) {
    return { backupUrls: [], backupLabels: [], matchedServerCount: 0 };
  }

  const queryList = Array.from(rawSearchQueries).slice(0, 4);
  const parsedTargets = queryList
    .map((q) => cleanVodTitleAndTokensForMatch(q))
    .filter((p) => p.tokens.length > 0);

  if (parsedTargets.length === 0) {
    return { backupUrls: [], backupLabels: [], matchedServerCount: 0 };
  }

  const evergreenLiveM3uUrls = new Set(
    EVERGREEN_OPEN_MUSIC_M3U_URLS.map((e) => e.url.trim().toLowerCase()),
  );

  // KRITIK v48: vodWorks === false filtresi KALDIRILDI! (ABD Vercel hizli testinde vodWorks:false gorunen
  // bircok TR Xtream sunucusu VOD katalogu ve yayini tasir!)
  const primarySrvObj = params.primaryServerId
    ? params.allServers.find((s) => s.id === params.primaryServerId)
    : undefined;
  const primarySrvAccountKey = primarySrvObj ? buildIptvServerKey(primarySrvObj) : '';

  const eligibleVodServers = params.allServers.filter((s) => {
    if (s.health?.active === false || isServerConfirmedLocked(s.health)) return false;
    if (s.kind === 'm3u' && s.m3uUrl && evergreenLiveM3uUrls.has(s.m3uUrl.trim().toLowerCase())) {
      return false;
    }
    return true;
  });

  const candidateServers = [...eligibleVodServers]
    .sort((a, b) => {
      const aPrimary = a.id === params.primaryServerId ? 1 : 0;
      const bPrimary = b.id === params.primaryServerId ? 1 : 0;
      if (aPrimary !== bPrimary) return bPrimary - aPrimary;
      const aApi = isApiCatalogIptvServer(a) ? 1 : 0;
      const bApi = isApiCatalogIptvServer(b) ? 1 : 0;
      if (aApi !== bApi) return bApi - aApi;
      return computeIptvServerSmartScore(b) - computeIptvServerSmartScore(a);
    })
    .slice(0, 28);

  if (candidateServers.length === 0) {
    return { backupUrls: [], backupLabels: [], matchedServerCount: 0 };
  }

  const scoredHits: Array<{
    score: number;
    item: IptvCatalogItem;
    server: IptvServerEntry;
  }> = [];

  const computeCurrentBackupSnapshot = () => {
    const primaryEdition = detectVodAudioEditionTag(rawTitle);
    const sorted = [...scoredHits].sort((a, b) => {
      const edA = detectVodAudioEditionTag(a.item.name, a.item.group);
      const edB = detectVodAudioEditionTag(b.item.name, b.item.group);
      const compBonusA = edA.kind !== primaryEdition.kind ? 45 : 0;
      const compBonusB = edB.kind !== primaryEdition.kind ? 45 : 0;
      return b.score + compBonusB - (a.score + compBonusA);
    });

    const existingUrlSet = new Set<string>(params.primaryStreamUrls.map((u) => u.trim()));
    const seenServerEditionSlots = new Set<string>();
    const perServerCountMap = new Map<string, number>();

    const backupUrls: string[] = [];
    const backupLabels: string[] = [];
    let distinctOptionsAdded = 0;

    for (const hit of sorted) {
      if (distinctOptionsAdded >= 8 || backupUrls.length >= 14) break;
      const srvAccountKey = buildIptvServerKey(hit.server) || hit.server.id;
      const edition = detectVodAudioEditionTag(hit.item.name, hit.item.group);
      const slotKey = `${srvAccountKey}::${edition.kind}`;

      if (seenServerEditionSlots.has(slotKey)) continue;
      const curSrvCnt = perServerCountMap.get(srvAccountKey) ?? 0;
      if (curSrvCnt >= 2) continue;

      const srvClean = formatCleanIptvServerDisplay(hit.server).cleanTitle || hit.server.name;
      const prepared = prepareIptvStreamUrlsForPlayer(hit.item.streamUrl, hit.item.fallbackTsUrl);
      const freshPrepared = prepared.filter((u) => u && !existingUrlSet.has(u.trim()));
      if (freshPrepared.length === 0) continue;

      seenServerEditionSlots.add(slotKey);
      perServerCountMap.set(srvAccountKey, curSrvCnt + 1);
      distinctOptionsAdded += 1;

      const qualM = hit.item.name.match(/\b(4K|UHD|2160p|1080p|FHD|720p)\b/i);
      const qualSuffix = qualM ? ` (${qualM[1].toUpperCase()})` : '';
      const srvTag = srvClean.slice(0, 18);
      const baseLabel = `${edition.badge} • ${srvTag}${qualSuffix}`;

      freshPrepared.forEach((u, idx) => {
        existingUrlSet.add(u.trim());
        backupUrls.push(u);
        backupLabels.push(idx === 0 ? baseLabel : `${baseLabel} [ Tunel ]`);
      });
    }

    return {
      backupUrls,
      backupLabels,
      matchedServerCount: distinctOptionsAdded,
    };
  };

  let lastEmittedServerCount = 0;
  const maybeEmitProgress = () => {
    if (!params.onProgressBackups || params.signal?.aborted) return;
    const snap = computeCurrentBackupSnapshot();
    if (snap.matchedServerCount > lastEmittedServerCount) {
      lastEmittedServerCount = snap.matchedServerCount;
      params.onProgressBackups(snap);
    }
  };

  // ADIM 0 (0ms Aninda Bellek Taramasi): Daha once gezilmis diger sunucu klasorlerinde bu film zaten varsa aninda bagla!
  const srvByKeyMap = new Map<string, IptvServerEntry>();
  for (const s of candidateServers) {
    srvByKeyMap.set(buildIptvServerKey(s), s);
  }
  for (const [cacheKey, cachedItems] of iptvRuntimeCache.itemsByContextFolder.entries()) {
    const srvKeyPrefix = cacheKey.split('::')[0] || '';
    const matchedSrv = srvByKeyMap.get(srvKeyPrefix);
    if (!matchedSrv) continue;
    for (const cand of cachedItems) {
      const sc = scoreCrossServerVodCandidate(parsedTargets, targetYear, cand);
      if (sc > 0) {
        scoredHits.push({ score: sc, item: cand, server: matchedSrv });
      }
    }
  }
  maybeEmitProgress();

  // ADIM 1 (Kademeli Akisli Sunucu Taramasi): 28 sunucunun bitmesini beklemeden bulunan HER yedegi aninda oynaticiya ekle!
  let cursor = 0;
  const CONCURRENCY = 5;

  const worker = async () => {
    while (!params.signal?.aborted && cursor < candidateServers.length && lastEmittedServerCount < 8) {
      const idx = cursor;
      cursor += 1;
      const srv = candidateServers[idx];

      for (const q of queryList) {
        if (params.signal?.aborted) break;
        const res = await searchSingleIptvServer(srv, q, 'vod', params.signal);
        if (!res.ok || res.items.length === 0) continue;

        let foundOnThisSrv = false;
        for (const cand of res.items) {
          const sc = scoreCrossServerVodCandidate(parsedTargets, targetYear, cand);
          if (sc > 0) {
            scoredHits.push({ score: sc, item: cand, server: srv });
            foundOnThisSrv = true;
          }
        }
        if (foundOnThisSrv) {
          maybeEmitProgress();
          break;
        }
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, candidateServers.length) }, () => worker()),
  );

  if (params.signal?.aborted || scoredHits.length === 0) {
    return { backupUrls: [], backupLabels: [], matchedServerCount: 0 };
  }

  return computeCurrentBackupSnapshot();
}

export async function discoverCrossServerLiveBackups(params: {
  rawChannelName: string;
  primaryStreamUrls: string[];
  primaryServerId?: string;
  allServers: IptvServerEntry[];
  signal?: AbortSignal;
  onProgressBackups?: (partial: {
    backupUrls: string[];
    backupLabels: string[];
    matchedServerCount: number;
  }) => void;
}): Promise<{
  backupUrls: string[];
  backupLabels: string[];
  matchedServerCount: number;
}> {
  const rawName = (params.rawChannelName || '').trim();
  if (!rawName || isFakeSeparatorItemTitle(rawName) || params.allServers.length <= 1) {
    return { backupUrls: [], backupLabels: [], matchedServerCount: 0 };
  }

  const cleanIdent = extractCleanChannelIdentity(rawName);
  const searchQ = (cleanIdent.cleanQuery || cleanIdent.cleanDisplayTitle || rawName).trim();
  if (searchQ.length < 2) {
    return { backupUrls: [], backupLabels: [], matchedServerCount: 0 };
  }

  const virtualFavTarget: IptvFavoriteItem = enrichIptvFavoriteItem({
    favKey: `virtual_live:${searchQ}`,
    kind: 'live',
    name: rawName,
    poster: '',
    ext: 'm3u8',
    streamUrl: params.primaryStreamUrls[0] || '',
    serverName: '',
    addedAt: Date.now(),
  });

  const primarySrvObj = params.primaryServerId
    ? params.allServers.find((s) => s.id === params.primaryServerId)
    : undefined;
  const primarySrvAccountKey = primarySrvObj ? buildIptvServerKey(primarySrvObj) : '';

  const eligibleServers = params.allServers.filter((s) => {
    if (s.id === params.primaryServerId) return false;
    if (primarySrvAccountKey && buildIptvServerKey(s) === primarySrvAccountKey) return false;
    if (s.health?.active === false || isServerConfirmedLocked(s.health)) return false;
    return true;
  });

  const permanentM3us = eligibleServers.filter(
    (s) => s.kind === 'm3u' || s.kind === 'local-m3u',
  );
  const apiServers = sortIptvServersByQuality(
    eligibleServers.filter((s) => isApiCatalogIptvServer(s)),
  );
  const candidateServers = [...permanentM3us.slice(0, 8), ...apiServers.slice(0, 18)];

  if (candidateServers.length === 0) {
    return { backupUrls: [], backupLabels: [], matchedServerCount: 0 };
  }

  const scoredHits: Array<{
    score: number;
    item: IptvCatalogItem;
    server: IptvServerEntry;
  }> = [];

  const computeLiveSnapshot = () => {
    const sorted = [...scoredHits].sort((a, b) => b.score - a.score);
    const existingUrlSet = new Set<string>(params.primaryStreamUrls.map((u) => u.trim()));
    const seenAccounts = new Set<string>();
    if (params.primaryServerId) seenAccounts.add(params.primaryServerId);
    if (primarySrvAccountKey) seenAccounts.add(primarySrvAccountKey);

    const backupUrls: string[] = [];
    const backupLabels: string[] = [];
    let distinctAdded = 0;

    for (const hit of sorted) {
      if (distinctAdded >= 7 || backupUrls.length >= 12) break;
      const accKey = buildIptvServerKey(hit.server) || hit.server.id;
      if (seenAccounts.has(accKey)) continue;

      const srvClean = formatCleanIptvServerDisplay(hit.server).cleanTitle || hit.server.name;
      const prepared = prepareIptvStreamUrlsForPlayer(hit.item.streamUrl, hit.item.fallbackTsUrl);
      const fresh = prepared.filter((u) => u && !existingUrlSet.has(u.trim()));
      if (fresh.length === 0) continue;

      seenAccounts.add(accKey);
      distinctAdded += 1;
      const baseLabel = `Yedek ${distinctAdded} • ${srvClean.slice(0, 22)}`;

      fresh.forEach((u, idx) => {
        existingUrlSet.add(u.trim());
        backupUrls.push(u);
        backupLabels.push(idx === 0 ? baseLabel : `${baseLabel} (TS)`);
      });
    }

    return {
      backupUrls,
      backupLabels,
      matchedServerCount: distinctAdded,
    };
  };

  let lastEmittedCount = 0;
  const maybeEmitLiveProgress = () => {
    if (!params.onProgressBackups || params.signal?.aborted) return;
    const snap = computeLiveSnapshot();
    if (snap.matchedServerCount > lastEmittedCount) {
      lastEmittedCount = snap.matchedServerCount;
      params.onProgressBackups(snap);
    }
  };

  let cursor = 0;
  const CONCURRENCY = 5;

  const worker = async () => {
    while (!params.signal?.aborted && cursor < candidateServers.length && lastEmittedCount < 7) {
      const idx = cursor;
      cursor += 1;
      const srv = candidateServers[idx];
      const isPerm = srv.kind === 'm3u' || srv.kind === 'local-m3u';
      const res = await searchSingleIptvServer(srv, searchQ, 'live', params.signal);
      if (!res.ok || res.items.length === 0) continue;

      let foundHere = false;
      for (const cand of res.items) {
        const sc = scoreFavoriteReplacementMatch(virtualFavTarget, cand, isPerm);
        if (sc > 0) {
          scoredHits.push({ score: sc, item: cand, server: srv });
          foundHere = true;
        }
      }
      if (foundHere) {
        maybeEmitLiveProgress();
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, candidateServers.length) }, () => worker()),
  );

  if (params.signal?.aborted || scoredHits.length === 0) {
    return { backupUrls: [], backupLabels: [], matchedServerCount: 0 };
  }

  return computeLiveSnapshot();
}

// -------------------------------------------------------------------------
// Evrensel IPTV VOD & Dizi Bolumu "Kaldigi Yerden Devam Et" Motoru
// Sunucudan bagimsiz film/dizi kimligi ile saniyeyi kaydeder; baska sunucudan
// acsaniz bile ayni saniyeden devam eder!
// -------------------------------------------------------------------------
// v2: Sunucularin klonlanmis/ortak tmdb_id hatasindan etkilenmemek icin 100% film basligi + yil bazli ayri anahtar!
const IPTV_VOD_PROGRESS_STORAGE_KEY = 'stream-hub-iptv-vod-progress-v2';

export function buildIptvVodProgressKey(params: {
  rawTitle: string;
  itemId?: string;
  year?: string;
  tmdbId?: string;
  season?: number;
  episode?: number;
}): string {
  const raw = String(params.rawTitle || '').trim();
  const parsed = cleanVodTitleAndTokensForMatch(raw);
  const yr = (params.year || parsed.extractedYear || '').slice(0, 4);

  // Unicode harf/rakam yedegi sayesinde Arapca/Kiril/Korece/Japonca veya ozel karakterli basliklar bile ASLA bos ("") kalmaz!
  const unicodeSlug = foldAsciiChannelText(raw)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
  const fallbackIdSlug = String(params.itemId || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
  const coreNorm = parsed.tokens.join('') || unicodeSlug || fallbackIdSlug || 'voditem';

  if (
    typeof params.season === 'number' &&
    typeof params.episode === 'number' &&
    params.episode > 0
  ) {
    const seTag = `s${String(params.season).padStart(2, '0')}e${String(params.episode).padStart(2, '0')}`;
    return `iptv_ep::${coreNorm.slice(0, 64)}::${seTag}`;
  }

  return `iptv_vod::${coreNorm.slice(0, 64)}:${yr}`;
}

export function loadIptvVodProgressMap(): Record<string, IptvVodWatchProgressEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(IPTV_VOD_PROGRESS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, IptvVodWatchProgressEntry>;
  } catch {
    return {};
  }
}

export function saveIptvVodProgressMap(
  map: Record<string, IptvVodWatchProgressEntry>,
): Record<string, IptvVodWatchProgressEntry> {
  const trimmed = Object.fromEntries(
    Object.entries(map)
      .filter(([, v]) => v && typeof v.pos === 'number' && v.pos >= 5 && v.dur >= 30)
      .sort((a, b) => (b[1]?.ts || 0) - (a[1]?.ts || 0))
      .slice(0, 800),
  );
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(IPTV_VOD_PROGRESS_STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore storage quota errors
    }
  }
  return trimmed;
}

export function updateIptvVodProgressSeconds(
  progressKey: string,
  positionSec: number,
  durationSec: number,
  title?: string,
): Record<string, IptvVodWatchProgressEntry> {
  const cur = loadIptvVodProgressMap();
  if (!progressKey || !Number.isFinite(positionSec) || !Number.isFinite(durationSec) || durationSec < 30) {
    return cur;
  }

  const next = { ...cur };
  const ratio = positionSec / durationSec;

  // Filmin veya bolumun %95'i bittiyse tamamlandi sayip kaydi temizle ki bir dahaki acilista bastan baslasin
  if (ratio >= 0.95) {
    delete next[progressKey];
  } else if (positionSec >= 8) {
    next[progressKey] = {
      pos: Math.floor(positionSec),
      dur: Math.floor(durationSec),
      ts: Date.now(),
      ...(title ? { title: title.slice(0, 90) } : {}),
    };
  }

  return saveIptvVodProgressMap(next);
}

export function mergeCloudIptvVodProgress(
  cloudMap?: Record<string, IptvVodWatchProgressEntry>,
): { merged: Record<string, IptvVodWatchProgressEntry>; changed: boolean } {
  const local = loadIptvVodProgressMap();
  if (!cloudMap || Object.keys(cloudMap).length === 0) {
    return { merged: local, changed: false };
  }
  let changed = false;
  const next = { ...local };
  for (const [k, cloudEntry] of Object.entries(cloudMap)) {
    if (!k.startsWith('iptv_') || k.includes('::tmdb:') || !cloudEntry) continue;
    const loc = next[k];
    if (!loc || (cloudEntry.ts || 0) > (loc.ts || 0)) {
      next[k] = cloudEntry;
      changed = true;
    }
  }
  return {
    merged: changed ? saveIptvVodProgressMap(next) : local,
    changed,
  };
}
