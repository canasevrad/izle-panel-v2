import { upgradeRawStreamUrlForHttpsPlayback } from './huhuHelpers';
import { isValidUrl, normalizeUrl } from './streamHelpers';

const IPTV_SERVERS_STORAGE_KEY = 'stream-hub-iptv-servers-v1';
const IPTV_HUNTER_SOURCES_STORAGE_KEY = 'stream-hub-iptv-hunter-sources-v1';
const IPTV_FAVORITES_STORAGE_KEY = 'stream-hub-iptv-favorites-v1';
const IPTV_AUTO_HUNT_ENABLED_KEY = 'stream-hub-iptv-autohunt-v1';
const IPTV_LAST_HUNT_TS_KEY = 'stream-hub-iptv-lasthunt-ts-v1';
const IPTV_UI_SESSION_STORAGE_KEY = 'stream-hub-iptv-ui-session-v1';

export const IPTV_VIRTUAL_SOURCE_PREFIX = '__iptv_virtual__:';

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
  serverId?: string;
  serverName?: string;
};

export type IptvSeriesEpisode = {
  id: string;
  season: number;
  episode: number;
  title: string;
  ext: string;
  streamUrl: string;
};

export type IptvFavoriteItem = {
  favKey: string;
  name: string;
  poster: string;
  kind: 'vod' | 'live';
  ext: string;
  streamUrl: string;
  fallbackTsUrl?: string;
  serverName: string;
  addedAt: number;
};

export type IptvUiSessionState = {
  selectedServerId: string;
  selectedServerKey: string;
  browseKind: IptvBrowseKind;
  leftTab: IptvLeftDeckTab;
  hideDeadServers: boolean;
  prioritizeTrFolders: boolean;
  trPriorityV2?: boolean;
  hunterMaxAgeDays?: number;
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

export const iptvRuntimeCache = {
  foldersByContext: new Map<string, IptvCategoryFolder[]>(),
  itemsByContextFolder: new Map<string, IptvCatalogItem[]>(),
  parsedM3uByServerKey: new Map<string, ParsedRawM3uCatalog>(),
  folderSearch: '',
  itemSearch: '',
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
  if (!health || !health.active || !health.streamProbed) return null;

  const sampleHint = health.workingSampleName
    ? `Ornek acilan yayin: ${health.workingSampleName}`
    : undefined;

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

export function sortIptvServersByQuality(list: IptvServerEntry[]): IptvServerEntry[] {
  const rank = (s: IptvServerEntry): number => {
    let score = s.pinned ? 20000 : 0;
    if (s.kind === 'local-m3u') return score + 1800;
    if (!s.health) return score + 200;
    if (!s.health.reachable || !s.health.active) return score - 3000;

    if (isServerConfirmedLocked(s.health)) {
      return score - 900;
    }

    if (s.health.liveWorks === true && s.health.vodWorks === true) {
      score += 4500;
    } else if (s.health.liveWorks === true || s.health.vodWorks === true) {
      score += 3200;
    } else {
      score += 1000;
    }

    if (s.kind === 'portal') {
      const macBonus = Math.min(20, s.health.verifiedMacCount ?? s.macs?.length ?? 1) * 25;
      return score + macBonus;
    }

    const freeSlots = Math.max(1, s.health.maxCons) - s.health.activeCons;
    score += Math.min(50, freeSlots) * 15 - Math.min(50, s.health.activeCons) * 5;
    return score;
  };
  return [...list].sort((a, b) => rank(b) - rank(a));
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

export function saveIptvServers(servers: IptvServerEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    const serializable = servers.slice(0, 80).map((s) => {
      if (s.localM3uContent && s.localM3uContent.length > 350000) {
        return {
          ...s,
          localM3uContent: s.localM3uContent.slice(0, 350000),
        };
      }
      return s;
    });
    localStorage.setItem(IPTV_SERVERS_STORAGE_KEY, JSON.stringify(serializable));
  } catch {
    // Ignore storage quota errors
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

export function loadIptvFavorites(): IptvFavoriteItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(IPTV_FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is IptvFavoriteItem =>
        Boolean(
          x && typeof x === 'object' && typeof (x as IptvFavoriteItem).favKey === 'string',
        ),
    );
  } catch {
    return [];
  }
}

export function toggleIptvFavoriteItem(item: Omit<IptvFavoriteItem, 'addedAt'>): IptvFavoriteItem[] {
  const current = loadIptvFavorites();
  const exists = current.some((f) => f.favKey === item.favKey);
  const next = exists
    ? current.filter((f) => f.favKey !== item.favKey)
    : [{ ...item, addedAt: Date.now() }, ...current].slice(0, 200);

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(IPTV_FAVORITES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  }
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
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : '';
    return origin ? `${origin}${trimmed}` : trimmed;
  }
  return trimmed;
}

export function prepareIptvStreamUrlsForPlayer(
  primaryUrl: string,
  fallbackTsUrl?: string,
): string[] {
  const out: string[] = [];
  if (primaryUrl) {
    const expanded = expandRelativeTunnelUrl(primaryUrl);
    const up = upgradeRawStreamUrlForHttpsPlayback(expanded).finalUrl || expanded;
    out.push(up);
  }
  if (fallbackTsUrl) {
    const expandedFb = expandRelativeTunnelUrl(fallbackTsUrl);
    const upFallback =
      upgradeRawStreamUrlForHttpsPlayback(expandedFb).finalUrl || expandedFb;
    if (!out.includes(upFallback)) {
      out.push(upFallback);
    }
  }
  return out;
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

    return {
      checkedAt: now,
      reachable: Boolean(data?.reachable),
      active: Boolean(data?.active),
      status: String(data?.status || 'Offline'),
      activeCons: Number(data?.activeCons ?? 0),
      maxCons: Number(data?.maxCons ?? 1),
      expAtMs: typeof data?.expAtMs === 'number' ? data.expAtMs : null,
      isTrial: Boolean(data?.isTrial),
      streamProbed: shouldProbe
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
      return { ok: false, categories: [], error: data?.error || 'Klasorler alinamadi.' };
    }
    return { ok: true, categories: data.categories };
  } catch {
    return { ok: false, categories: [], error: 'Sunucu baglanti hatasi.' };
  }
}

export async function fetchXtreamCategoryItems(
  server: IptvServerEntry,
  kind: IptvBrowseKind,
  categoryId: string,
): Promise<{ ok: boolean; items: IptvCatalogItem[]; totalAvailable: number; error?: string }> {
  if (server.kind === 'portal') {
    if (!server.portalUrl || !server.macs || server.macs.length === 0) {
      return { ok: false, items: [], totalAvailable: 0, error: 'Eksik portal veya MAC bilgisi.' };
    }
    try {
      const qs = new URLSearchParams({
        action: 'portal_items',
        portal: server.portalUrl,
        macs: server.macs.slice(0, 10).join(','),
        kind,
        categoryId,
      });
      const res = await fetch(`/api/iptv?${qs.toString()}`);
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        totalAvailable?: number;
        items?: IptvCatalogItem[];
      };
      if (!data?.ok || !Array.isArray(data.items)) {
        return {
          ok: false,
          items: [],
          totalAvailable: 0,
          error: data?.error || 'Portal icerikleri alinamadi.',
        };
      }
      return {
        ok: true,
        items: data.items,
        totalAvailable: Number(data.totalAvailable ?? data.items.length),
      };
    } catch {
      return { ok: false, items: [], totalAvailable: 0, error: 'Portal baglanti hatasi.' };
    }
  }

  if (!server.host || !server.username || !server.password) {
    return { ok: false, items: [], totalAvailable: 0, error: 'Eksik Xtream bilgisi.' };
  }
  try {
    const qs = new URLSearchParams({
      action: 'xtream_items',
      host: server.host,
      username: server.username,
      password: server.password,
      kind,
      categoryId,
    });
    const res = await fetch(`/api/iptv?${qs.toString()}`);
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      totalAvailable?: number;
      items?: IptvCatalogItem[];
    };
    if (!data?.ok || !Array.isArray(data.items)) {
      return {
        ok: false,
        items: [],
        totalAvailable: 0,
        error: data?.error || 'Icerikler alinamadi.',
      };
    }
    return {
      ok: true,
      items: data.items,
      totalAvailable: Number(data.totalAvailable ?? data.items.length),
    };
  } catch {
    return { ok: false, items: [], totalAvailable: 0, error: 'Sunucu baglanti hatasi.' };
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
      return { ok: false, episodes: [], error: data?.error || 'Dizi bolumleri alinamadi.' };
    }
    return { ok: true, info: data.info, episodes: data.episodes };
  } catch {
    return { ok: false, episodes: [], error: 'Dizi bolum baglanti hatasi.' };
  }
}

export async function fetchRemoteRawM3uText(m3uUrl: string): Promise<{
  ok: boolean;
  content: string;
  truncated: boolean;
  error?: string;
}> {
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
      return {
        ok: false,
        content: '',
        truncated: false,
        error: data?.error || 'M3U listesi okunamadi.',
      };
    }
    return { ok: true, content: data.content, truncated: Boolean(data.truncated) };
  } catch {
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

  // 1. Xtream Sunucusu -> /api/iptv?action=xtream_search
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
// Bulut IPTV Kasasi (PC / Galaxy S23 Ultra <-> LG OLED55C34LA webOS Senkronu)
// Ek SQL tablosu gerektirmeden stream_sources tablosunda tek bir gizli satirda saklanir!
// -------------------------------------------------------------------------
const IPTV_VAULT_LOCAL_UPDATED_AT_KEY = 'stream-hub-iptv-vault-updated-at-v1';

export type IptvCloudVaultPayload = {
  version: 1;
  updatedAt: number;
  servers: IptvServerEntry[];
  hunterSources: IptvHunterSource[];
  favorites: IptvFavoriteItem[];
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

export function saveIptvFavorites(favorites: IptvFavoriteItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(IPTV_FAVORITES_STORAGE_KEY, JSON.stringify(favorites.slice(0, 200)));
  } catch {
    // Ignore storage quota errors
  }
}

export function serializeIptvCloudVault(input: {
  servers: IptvServerEntry[];
  hunterSources: IptvHunterSource[];
  favorites: IptvFavoriteItem[];
  updatedAt?: number;
}): string {
  // Yerel .m3u dosyalarini (local-m3u) veritabanini sisirmemek icin bulut kasasina koyma;
  // uzaktan erisilebilen tum Xtream ve uzak .M3U sunucularini saglik rozetleriyle birlikte esitle!
  const remoteServers = sortIptvServersByQuality(
    input.servers.filter((s) => s.kind !== 'local-m3u'),
  )
    .slice(0, 65)
    .map((s) => ({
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
      addedAt: s.addedAt,
      ...(s.pinned ? { pinned: true } : {}),
      ...(s.health ? { health: s.health } : {}),
    }));

  const payload: IptvCloudVaultPayload = {
    version: 1,
    updatedAt: input.updatedAt ?? Date.now(),
    servers: remoteServers,
    hunterSources: input.hunterSources.slice(0, 40),
    favorites: input.favorites.slice(0, 150),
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
      ? parsed.favorites.filter(
          (x): x is IptvFavoriteItem =>
            Boolean(
              x && typeof x === 'object' && typeof (x as IptvFavoriteItem).favKey === 'string',
            ),
        )
      : [];

    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 1,
      servers: sortIptvServersByQuality(servers),
      hunterSources,
      favorites,
    };
  } catch {
    return null;
  }
}
