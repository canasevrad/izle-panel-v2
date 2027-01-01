import {
  ChangeEvent,
  FormEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { StorageMode } from '../types/stream';
import { formatDurationClock, getPosterFallbackGradient } from '../utils/cinemaHelpers';
import {
  detectClientOsPlatform,
  launchStreamInExternalPlayer,
} from '../utils/externalPlayerLauncher';
import { normalizeSearchText } from '../utils/favorites';
import {
  absorbCatalogItemsIntoFavorites,
  buildAllPlayableUrlsForFavorite,
  buildFavoriteCanonicalIdentityKey,
  buildIptvServerKey,
  buildIptvVodProgressKey,
  buildPrimaryVodEditionLabel,
  buildXtreamM3uDownloadUrl,
  checkXtreamServerHealth,
  consumeStagedExtensionIptvBatch,
  deduplicateCatalogItems,
  discoverFreshIptvHunterSources,
  doesFavoriteMatchCandidate,
  EVERGREEN_OPEN_MUSIC_M3U_URLS,
  evictDeletedServersFromFavorites,
  exportFavoritesAsM3uContent,
  fetchRemoteRawM3uText,
  fetchXtreamCategories,
  fetchXtreamCategoryItems,
  fetchXtreamSeriesEpisodes,
  formatCleanIptvServerDisplay,
  formatIptvExpiryDate,
  getIptvAutoHuntEnabled,
  getLastAutoHuntTimestamp,
  getLocalIptvVaultUpdatedAt,
  getServerCapacityBadge,
  getServerStreamProbeBadge,
  harvestAndHealSingleFavorite,
  hasStagedExtensionIptvBatch,
  iptvRuntimeCache,
  isApiCatalogIptvServer,
  isChromeForumHunterAvailable,
  isFakeSeparatorItemTitle,
  isFavoritePrimaryOrphanedOrDead,
  isServerConfirmedLocked,
  isServerStreamVerifiedPlayable,
  isTurkishPriorityItem,
  loadIptvFavorites,
  loadIptvHunterSources,
  loadIptvUiSession,
  loadIptvVodProgressMap,
  loadSavedIptvServers,
  MAX_IPTV_SERVERS_POOL,
  mergeCloudIptvVodProgress,
  organizeIptvServerPool,
  parseBulkHunterTargetsInput,
  deduplicateFavoritesByCanonicalIdentity,
  hydrateIptvFavoritesFromIdb,
  parseCombinedIptvCloudVaultAsync,
  parsePastedIptvInput,
  parseRawM3uToFoldersAndItems,
  prepareIptvStreamUrlsForPlayer,
  pruneIptvServersToCapacity,
  pullAndStageExtensionIptvQueue,
  resolveFavoriteCategory,
  saveIptvFavorites,
  saveIptvHunterSources,
  saveIptvServers,
  saveIptvUiSession,
  scanOpenTabsViaChromeForumBridge,
  scrapeIptvHunterSource,
  searchSingleIptvServer,
  serializeIptvCloudVault,
  setIptvAutoHuntEnabled,
  setLastAutoHuntTimestamp,
  setLocalIptvVaultUpdatedAt,
  sortGlobalSearchResultsWithTrPriority,
  sortIptvFoldersWithTrPriority,
  sortIptvItemsPreservingBatches,
  sortIptvServersByQuality,
  subscribeChromeForumHunter,
  toggleIptvFavoriteItem,
  type IptvBrowseKind,
  type IptvCatalogItem,
  type IptvCategoryFolder,
  type IptvFavoriteFilterTab,
  type IptvFavoriteItem,
  type IptvFolderPaginationMeta,
  type IptvGlobalSearchScope,
  type IptvHunterSource,
  type IptvPoolKindFilter,
  type IptvPoolSortMode,
  type IptvLeftDeckTab,
  type IptvSeriesEpisode,
  type IptvServerEntry,
} from '../utils/iptvHelpers';

import {
  buildVodNightLookupKey,
  ensureNightBadgeMemoryHydrated,
  exportNightMemoryForCloudVault,
  fetchVodNightBadgesBatchClient,
  getNightBadgeVisualClasses,
  isExplicitAdultCatalogItem,
  isExplicitAdultFolderName,
  subscribeNightBadgeMemoryHydrated,
  isExplicitAdultCatalogItem,
  isExplicitAdultFolderName,
  lockSecretVodRuntimeSession,
  setSecretVodRuntimeUnlocked,
  subscribeSecretSessionUnlocked,
  lookupKnownVodBilingualAliases,
  lookupVodNightMemoryStatus,
  mergeCloudNightMemoryEntries,
  secretVodRuntimeCache,
  type VodNightBadgeInfo,
  type VodNightBatchCandidate,
} from '../utils/secretVodHelpers';
import { isRemoteBackKey } from '../utils/tvEnvironment';
import { SecretVodVaultModal } from './SecretVodVaultModal';

const TV_PAGE_RENDER_BATCH = 60;
const POOL_SIDEBAR_RENDER_BATCH = 120;
const GLOBAL_SEARCH_WAVE_LIMIT = 150;

export type IptvVodCrossServerSearchHint = {
  rawTitle: string;
  year?: string;
  tmdbId?: string;
  knownAliases?: string[];
  primaryServerId?: string;
};

export type IptvSiblingQueueEntry = {
  itemId: string;
  title: string;
  urls: string[];
  variantLabels?: string[];
  favoriteKey?: string;
  progressKey?: string;
  isVod: boolean;
  poster?: string;
  vodCrossServerSearch?: IptvVodCrossServerSearchHint;
};

export type IptvPlaybackLaunchRequest = {
  title: string;
  urls: string[];
  variantLabels?: string[];
  favoriteKey?: string;
  progressKey?: string;
  isVod: boolean;
  poster?: string;
  vodCrossServerSearch?: IptvVodCrossServerSearchHint;
  siblingQueue?: IptvSiblingQueueEntry[];
  siblingIndex?: number;
};

type IptvHubSectionProps = {
  isHidden?: boolean;
  isTvMode: boolean;
  onToggleTvMode: () => void;
  storageMode: StorageMode;
  cloudVaultRaw?: string;
  onPersistCloudVault?: (rawVaultJson: string) => Promise<boolean>;
  hasActiveIptvSession: boolean;
  canCastToTv: boolean;
  onCastIptvStreamToTv: (params: { urls: string[]; title: string }) => void;
  onLaunchIptvPlayback: (request: IptvPlaybackLaunchRequest) => void;
  onPromoteFavoriteToLiveTv?: (params: {
    title: string;
    urls: string[];
    category: 'music' | 'tv';
  }) => Promise<{ ok: boolean; merged: boolean; totalUrls: number; errorMessage?: string }>;
  onResumeActivePlayer?: () => void;
  onSwitchToLiveTv: () => void;
  onSwitchToCinema: () => void;
};

function buildIptvRenderViewKey(params: {
  isGlobalSearchActive: boolean;
  globalSubmittedQuery: string;
  globalKindFilter: IptvGlobalSearchScope;
  globalServerFilterId: string;
  contextKey: string;
  selectedFolderId: string;
  itemSearch: string;
  onlyShowFavItems?: boolean;
  onlyShowNightBadgedVods?: boolean;
}): string {
  if (params.isGlobalSearchActive) {
    return `global::${params.globalSubmittedQuery.trim().toLowerCase()}::${
      params.globalKindFilter
    }::${params.globalServerFilterId}`;
  }
  const filterFlags = `${params.onlyShowFavItems ? ':fav1' : ''}${
    params.onlyShowNightBadgedVods ? ':night1' : ''
  }`;
  return `folder::${params.contextKey}::${params.selectedFolderId}::${params.itemSearch
    .trim()
    .toLowerCase()}${filterFlags}`;
}

function resolveInitialSnapshot() {
  const initialServers = sortIptvServersByQuality(loadSavedIptvServers());
  const session = loadIptvUiSession();

  const matchedServer =
    (session.selectedServerId
      ? initialServers.find((s) => s.id === session.selectedServerId)
      : undefined) ??
    (session.selectedServerKey
      ? initialServers.find((s) => buildIptvServerKey(s) === session.selectedServerKey)
      : undefined) ??
    initialServers[0] ??
    null;

  const serverKey = matchedServer ? buildIptvServerKey(matchedServer) : '';
  const ctxKey = serverKey ? `${serverKey}::${session.browseKind}` : '';

  let initialFolders: IptvCategoryFolder[] = [];
  let initialFolderId = '';
  let initialItems: IptvCatalogItem[] = [];
  let initialPagination: IptvFolderPaginationMeta | null = null;
  let initialM3uByFolder: Record<string, IptvCatalogItem[]> = {};
  let initialM3uAll: IptvCatalogItem[] = [];

  if (matchedServer && isApiCatalogIptvServer(matchedServer)) {
    const cachedFolders = iptvRuntimeCache.foldersByContext.get(ctxKey);
    if (cachedFolders && cachedFolders.length > 0) {
      initialFolders = cachedFolders;
      const orderedInit = sortIptvFoldersWithTrPriority(
        cachedFolders,
        session.prioritizeTrFolders,
      );
      const rememberedFolder = session.selectedFolderByContext[ctxKey];
      const validRemembered =
        rememberedFolder && cachedFolders.some((f) => f.id === rememberedFolder)
          ? rememberedFolder
          : orderedInit[0]?.id ?? cachedFolders[0].id;
      initialFolderId = validRemembered;
      const cacheItemKey = `${ctxKey}::${validRemembered}`;
      initialItems = iptvRuntimeCache.itemsByContextFolder.get(cacheItemKey) ?? [];
      initialPagination = iptvRuntimeCache.paginationByContextFolder.get(cacheItemKey) ?? null;
    }
  } else if (matchedServer) {
    const cachedM3u = iptvRuntimeCache.parsedM3uByServerKey.get(serverKey);
    if (cachedM3u) {
      initialFolders = cachedM3u.folders;
      initialM3uByFolder = cachedM3u.itemsByFolder;
      initialM3uAll = cachedM3u.allItems;
      const orderedInitM3u = sortIptvFoldersWithTrPriority(
        cachedM3u.folders,
        session.prioritizeTrFolders,
      );
      const rememberedFolder = session.selectedFolderByContext[ctxKey];
      const validRemembered =
        rememberedFolder === '__all__' ||
        (rememberedFolder && cachedM3u.folders.some((f) => f.id === rememberedFolder))
          ? rememberedFolder
          : orderedInitM3u[0]?.id ?? cachedM3u.folders[0]?.id ?? '';
      initialFolderId = validRemembered;
      initialItems =
        validRemembered === '__all__'
          ? cachedM3u.allItems
          : cachedM3u.itemsByFolder[validRemembered] ?? [];
    }
  }

  const gs = iptvRuntimeCache.globalSearch;
  const initialViewKey = buildIptvRenderViewKey({
    isGlobalSearchActive: gs.isActive,
    globalSubmittedQuery: gs.submittedQuery,
    globalKindFilter: gs.kindFilter,
    globalServerFilterId: gs.serverFilterId,
    contextKey: ctxKey,
    selectedFolderId: initialFolderId,
    itemSearch: iptvRuntimeCache.itemSearch,
    onlyShowFavItems: iptvRuntimeCache.onlyShowFavItems,
    onlyShowNightBadgedVods:
      secretVodRuntimeCache.isUnlocked && iptvRuntimeCache.onlyShowNightBadgedVods,
  });

  let initialRenderLimit =
    iptvRuntimeCache.renderLimitByViewKey.get(initialViewKey) ?? TV_PAGE_RENDER_BATCH;

  // Filmden geri donuldugunde son oynatilan kart 60'in ilerisindeyse (orn. 145. film),
  // limit otomatik genisletilir ki sayfa yuksekligi ve kaydirma hizasi birebir korunsun!
  if (iptvRuntimeCache.lastPlayedItemId) {
    const poolToCheck = gs.isActive
      ? gs.results
      : sortIptvItemsPreservingBatches(initialItems, session.prioritizeTrFolders);
    const playedIdx = poolToCheck.findIndex((it) => it.id === iptvRuntimeCache.lastPlayedItemId);
    if (playedIdx >= initialRenderLimit) {
      initialRenderLimit =
        Math.ceil((playedIdx + 1) / TV_PAGE_RENDER_BATCH) * TV_PAGE_RENDER_BATCH;
    }
  }

  return {
    initialServers,
    session,
    initialServerId: matchedServer?.id ?? '',
    initialFolders,
    initialFolderId,
    initialItems,
    initialPagination,
    initialM3uByFolder,
    initialM3uAll,
    initialViewKey,
    initialRenderLimit,
  };
}

export function IptvHubSection({
  isHidden = false,
  isTvMode,
  onToggleTvMode,
  storageMode,
  cloudVaultRaw,
  onPersistCloudVault,
  hasActiveIptvSession,
  canCastToTv,
  onCastIptvStreamToTv,
  onLaunchIptvPlayback,
  onPromoteFavoriteToLiveTv,
  onResumeActivePlayer,
  onSwitchToLiveTv,
  onSwitchToCinema,
}: IptvHubSectionProps) {
  const initSnapRef = useRef<ReturnType<typeof resolveInitialSnapshot> | null>(null);
  if (initSnapRef.current === null) {
    initSnapRef.current = resolveInitialSnapshot();
  }
  const snap = initSnapRef.current;

  const [leftTab, setLeftTabState] = useState<IptvLeftDeckTab>(snap.session.leftTab);
  const [servers, setServers] = useState<IptvServerEntry[]>(snap.initialServers);
  const [selectedServerId, setSelectedServerIdState] = useState<string>(snap.initialServerId);
  const [hideDeadServers, setHideDeadServersState] = useState<boolean>(
    snap.session.hideDeadServers,
  );
  const [poolKindFilter, setPoolKindFilterState] = useState<IptvPoolKindFilter>(
    snap.session.poolKindFilter ?? 'all',
  );
  const [poolSortMode, setPoolSortModeState] = useState<IptvPoolSortMode>(
    snap.session.poolSortMode ?? 'smart',
  );
  const [poolSearchQuery, setPoolSearchQuery] = useState<string>('');
  const [poolRenderLimit, setPoolRenderLimit] = useState<number>(POOL_SIDEBAR_RENDER_BATCH);
  const [globalRemainingServers, setGlobalRemainingServers] = useState<IptvServerEntry[]>([]);

  const [pasteInput, setPasteInput] = useState('');
  const [isAnalyzingPaste, setIsAnalyzingPaste] = useState(false);
  const [pasteFeedback, setPasteFeedback] = useState('');

  const [hunterSources, setHunterSources] = useState<IptvHunterSource[]>(() =>
    loadIptvHunterSources(),
  );
  const [newSourceTarget, setNewSourceTarget] = useState('');
  const [newSourceLabel, setNewSourceLabel] = useState('');
  const [autoHuntEnabled, setAutoHuntEnabledState] = useState<boolean>(() =>
    getIptvAutoHuntEnabled(),
  );
  const [hunterMaxAgeDays, setHunterMaxAgeDaysState] = useState<number>(
    snap.session.hunterMaxAgeDays ?? 14,
  );
  const [isForumBridgeReady, setIsForumBridgeReady] = useState<boolean>(() =>
    isChromeForumHunterAvailable(),
  );
  const [isScanningOpenTabs, setIsScanningOpenTabs] = useState(false);
  const [isDiscoveringSources, setIsDiscoveringSources] = useState(false);
  const [isHunting, setIsHunting] = useState(false);
  const isProcessingExtBatchRef = useRef(false);
  const [isTestingPool, setIsTestingPool] = useState(false);
  const [testingSingleServerId, setTestingSingleServerId] = useState('');
  const [poolStatusText, setPoolStatusText] = useState('');
  const [hunterFeedback, setHunterFeedback] = useState('');

  const [iptvFavorites, setIptvFavorites] = useState<IptvFavoriteItem[]>(() =>
    loadIptvFavorites(),
  );
  const [favFilterTab, setFavFilterTabState] = useState<IptvFavoriteFilterTab>(
    snap.session.favFilterTab ?? 'all',
  );
  const [isHealingFavorites, setIsHealingFavorites] = useState(false);
  const [healingSingleFavKey, setHealingSingleFavKey] = useState('');
  const [promotingFavKey, setPromotingFavKey] = useState('');
  const [favStationFeedback, setFavStationFeedback] = useState('');

  // Sag Katalog Gezgini Durumlari (Kalici Oturum + Bellek Onbellegi Destekli)
  const [browseKind, setBrowseKindState] = useState<IptvBrowseKind>(snap.session.browseKind);
  const [prioritizeTrFolders, setPrioritizeTrFoldersState] = useState<boolean>(
    snap.session.prioritizeTrFolders,
  );
  const [prioritizeFavItems, setPrioritizeFavItemsState] = useState<boolean>(
    Boolean(snap.session.prioritizeFavItems),
  );
  const isHiddenRef = useRef<boolean>(isHidden);
  isHiddenRef.current = isHidden;
  const wasHiddenRef = useRef<boolean>(isHidden);
  const freezeScrollCaptureUntilRef = useRef<number>(0);
  const hubMainScrollRef = useRef<HTMLDivElement | null>(null);
  const [showScrollTopBtn, setShowScrollTopBtn] = useState<boolean>(false);

  const readHubScrollTop = useCallback((): number => {
    const el = hubMainScrollRef.current;
    if (el) return el.scrollTop;
    return typeof window !== 'undefined' ? window.scrollY : 0;
  }, []);

  const applyHubScrollTop = useCallback((topPx: number, smooth = false) => {
    const behavior: ScrollBehavior = smooth ? 'smooth' : 'auto';
    if (typeof window !== 'undefined' && topPx <= 0) {
      window.scrollTo({ top: 0, behavior: 'auto' });
      if (document.documentElement) document.documentElement.scrollTop = 0;
      if (document.body) document.body.scrollTop = 0;
    }
    const el = hubMainScrollRef.current;
    if (el) {
      el.scrollTo({ top: Math.max(0, topPx), behavior });
    } else if (typeof window !== 'undefined') {
      window.scrollTo({ top: Math.max(0, topPx), behavior });
    }
  }, []);



  const [onlyShowFavItems, setOnlyShowFavItemsState] = useState<boolean>(
    () => iptvRuntimeCache.onlyShowFavItems,
  );
  const setOnlyShowFavItems = useCallback((updater: boolean | ((prev: boolean) => boolean)) => {
    setOnlyShowFavItemsState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      iptvRuntimeCache.onlyShowFavItems = next;
      return next;
    });
  }, []);

  const [isSecretModalOpen, setIsSecretModalOpenState] = useState<boolean>(
    () => secretVodRuntimeCache.isModalOpen,
  );
  const [isSecretSessionUnlocked, setIsSecretSessionUnlockedState] = useState<boolean>(
    () => secretVodRuntimeCache.isUnlocked,
  );

  const setIsSecretModalOpen = useCallback((updater: boolean | ((prev: boolean) => boolean)) => {
    setIsSecretModalOpenState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      secretVodRuntimeCache.isModalOpen = next;
      return next;
    });
  }, []);

  const setIsSecretSessionUnlocked = useCallback((next: boolean) => {
    setSecretVodRuntimeUnlocked(next);
    setIsSecretSessionUnlockedState(next);
  }, []);



  const [nightBadgeVersion, setNightBadgeVersion] = useState<number>(0);
  const [nightScanProgress, setNightScanProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [onlyShowNightBadgedVods, setOnlyShowNightBadgedVodsState] = useState<boolean>(
    () => secretVodRuntimeCache.isUnlocked && iptvRuntimeCache.onlyShowNightBadgedVods,
  );
  const setOnlyShowNightBadgedVods = useCallback(
    (updater: boolean | ((prev: boolean) => boolean)) => {
      setOnlyShowNightBadgedVodsState((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        iptvRuntimeCache.onlyShowNightBadgedVods = next;
        return next;
      });
    },
    [],
  );

  const [inspectedNightVod, setInspectedNightVod] = useState<{
    item: IptvCatalogItem;
    badgeInfo: VodNightBadgeInfo;
  } | null>(null);
  const inFlightNightKeysRef = useRef<Set<string>>(new Set());
  const autoExpandedFolderKeysRef = useRef<Set<string>>(new Set());
  const isAutoExpandingFolderRef = useRef<boolean>(false);
  const [nightRetryNonce, setNightRetryNonce] = useState<number>(0);
  const clientOsForNight = useMemo(() => detectClientOsPlatform(), []);

  useEffect(() => {
    return subscribeSecretSessionUnlocked((unlocked) => {
      setIsSecretSessionUnlockedState(unlocked);
      if (!unlocked) {
        iptvRuntimeCache.onlyShowNightBadgedVods = false;
        inFlightNightKeysRef.current.clear();
        setNightScanProgress(null);
        setInspectedNightVod(null);
        setOnlyShowNightBadgedVodsState(false);
        setIsSecretModalOpenState(false);
        setNightBadgeVersion((v) => v + 1);
      }
    });
  }, []);

  const handleLockSecretSessionCompletely = useCallback(() => {
    lockSecretVodRuntimeSession();
    iptvRuntimeCache.onlyShowNightBadgedVods = false;
    inFlightNightKeysRef.current.clear();
    setNightScanProgress(null);
    setInspectedNightVod(null);
    setOnlyShowNightBadgedVodsState(false);
    setNightBadgeVersion((v) => v + 1);
    setIsSecretSessionUnlockedState(false);
    setIsSecretModalOpenState(false);
  }, []);

  const isBackgroundRebindingFavsRef = useRef<boolean>(false);
  const [folderSearch, setFolderSearchState] = useState<string>(iptvRuntimeCache.folderSearch);
  const [itemSearch, setItemSearchState] = useState<string>(iptvRuntimeCache.itemSearch);
  const [lastPlayedItemId, setLastPlayedItemId] = useState<string>(
    iptvRuntimeCache.lastPlayedItemId,
  );
  const [vodProgressMap, setVodProgressMap] = useState(() => loadIptvVodProgressMap());
  const [catalogRefreshNonce, setCatalogRefreshNonce] = useState(0);

  const [folders, setFolders] = useState<IptvCategoryFolder[]>(snap.initialFolders);
  const [selectedFolderId, setSelectedFolderIdState] = useState<string>(snap.initialFolderId);
  const [isLoadingFolders, setIsLoadingFolders] = useState(false);
  const [catalogError, setCatalogError] = useState('');

  const [items, setItems] = useState<IptvCatalogItem[]>(snap.initialItems);
  const [rawM3uItemsByFolder, setRawM3uItemsByFolder] = useState<
    Record<string, IptvCatalogItem[]>
  >(snap.initialM3uByFolder);
  const [rawM3uAllItems, setRawM3uAllItems] = useState<IptvCatalogItem[]>(snap.initialM3uAll);
  const [isLoadingItems, setIsLoadingItems] = useState(false);

  // Tum Sunucularda Ortak Arama (Global Search) Durumlari (Konum & Sonuc Hafizali)
  const [isGlobalSearchActive, setIsGlobalSearchActive] = useState<boolean>(
    () => iptvRuntimeCache.globalSearch.isActive,
  );

  const activeSelectedFolderName = useMemo(() => {
    if (!selectedFolderId || selectedFolderId === '__all__') return '';
    return folders.find((f) => f.id === selectedFolderId)?.name || '';
  }, [folders, selectedFolderId]);

  const isCurrentFolderExplicitAdult = useMemo(
    () => Boolean(activeSelectedFolderName && isExplicitAdultFolderName(activeSelectedFolderName)),
    [activeSelectedFolderName],
  );

  const readNightBadgeForCatalogItem = useCallback(
    (item: IptvCatalogItem): VodNightBadgeInfo | null => {
      if (!isSecretSessionUnlocked || (item.kind !== 'vod' && item.kind !== 'series')) {
        return null;
      }
      if (!isGlobalSearchActive && isCurrentFolderExplicitAdult) {
        return null;
      }
      if (isExplicitAdultCatalogItem(item)) {
        return null;
      }
      if (isFakeSeparatorItemTitle(item.name)) return null;
      if (nightBadgeVersion < 0) return null;
      const status = lookupVodNightMemoryStatus({
        kind: item.kind,
        name: item.name,
        year: item.year,
        tmdbId: item.tmdbId,
      });
      return status ?? null;
    },
    [
      isCurrentFolderExplicitAdult,
      isGlobalSearchActive,
      isSecretSessionUnlocked,
      nightBadgeVersion,
    ],
  );
  const [globalSearchInput, setGlobalSearchInput] = useState<string>(
    () => iptvRuntimeCache.globalSearch.inputQuery,
  );
  const [globalSubmittedQuery, setGlobalSubmittedQuery] = useState<string>(
    () => iptvRuntimeCache.globalSearch.submittedQuery,
  );
  const [globalSearchScope, setGlobalSearchScope] = useState<IptvGlobalSearchScope>(
    () => iptvRuntimeCache.globalSearch.scope,
  );
  const [globalKindFilter, setGlobalKindFilter] = useState<IptvGlobalSearchScope>(
    () => iptvRuntimeCache.globalSearch.kindFilter,
  );
  const [globalServerFilterId, setGlobalServerFilterId] = useState<string>(
    () => iptvRuntimeCache.globalSearch.serverFilterId,
  );
  const [onlySearchPlayableServers, setOnlySearchPlayableServers] = useState<boolean>(
    () => iptvRuntimeCache.globalSearch.onlyPlayableServers,
  );
  const [globalRawResults, setGlobalRawResults] = useState<IptvCatalogItem[]>(
    () => iptvRuntimeCache.globalSearch.results,
  );
  const [globalTotalMatchedCount, setGlobalTotalMatchedCount] = useState<number>(
    () => iptvRuntimeCache.globalSearch.totalMatchedCount,
  );
  const [globalScannedCount, setGlobalScannedCount] = useState<number>(
    () => iptvRuntimeCache.globalSearch.scannedCount,
  );
  const [globalTargetServerCount, setGlobalTargetServerCount] = useState<number>(
    () => iptvRuntimeCache.globalSearch.targetServerCount,
  );
  const [isGlobalSearching, setIsGlobalSearching] = useState(false);
  const globalSearchAbortRef = useRef<AbortController | null>(null);

  // Dizi Sezon & Bolum Secim Modali
  const [activeSeriesCard, setActiveSeriesCard] = useState<IptvCatalogItem | null>(null);
  const [activeSeriesServerName, setActiveSeriesServerName] = useState<string>('');
  const [seriesEpisodes, setSeriesEpisodes] = useState<IptvSeriesEpisode[]>([]);
  const [seriesPlot, setSeriesPlot] = useState('');
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [isLoadingEpisodes, setIsLoadingEpisodes] = useState(false);

  const [renderLimit, setRenderLimit] = useState<number>(snap.initialRenderLimit);
  const [folderPagination, setFolderPagination] = useState<IptvFolderPaginationMeta | null>(
    snap.initialPagination,
  );
  const [isLoadingMoreItems, setIsLoadingMoreItems] = useState<boolean>(false);
  const [focusedCardIndex, setFocusedCardIndex] = useState<number>(-1);
  const [focusedEpisodeIndex, setFocusedEpisodeIndex] = useState<number>(0);
  const [iptvFocusZone, setIptvFocusZone] = useState<'servers' | 'folders' | 'grid'>('grid');
  const [focusedServerId, setFocusedServerId] = useState<string>(() => snap.initialServerId);
  const [focusedFolderIndex, setFocusedFolderIndex] = useState<number>(0);
  const lastRememberedGridIndexRef = useRef<number>(0);
  const isPointerInServerPoolRef = useRef<boolean>(false);
  const [cloudSyncState, setCloudSyncState] = useState<'idle' | 'saving' | 'synced'>('idle');
  const prevViewKeyRef = useRef<string>(snap.initialViewKey);

  const poolScrollRef = useRef<HTMLDivElement | null>(null);
  const activeServerCardRef = useRef<HTMLDivElement | null>(null);
  const serverCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const foldersScrollRef = useRef<HTMLDivElement | null>(null);
  const folderBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const handleScrollAllTheWayToTop = useCallback(() => {
    iptvRuntimeCache.windowScrollY = 0;
    applyHubScrollTop(0, true);
    if (poolScrollRef.current) {
      poolScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
    setFocusedCardIndex(0);
    setShowScrollTopBtn(false);
  }, [applyHubScrollTop]);

  const scrollChildInsideContainerOnly = useCallback(
    (container: HTMLElement | null, child: HTMLElement | null) => {
      if (!container || !child) return;
      const cRect = container.getBoundingClientRect();
      const elRect = child.getBoundingClientRect();
      const pad = 14;
      if (elRect.top < cRect.top + pad) {
        container.scrollTop = Math.max(0, container.scrollTop - (cRect.top + pad - elRect.top));
      } else if (elRect.bottom > cRect.bottom - pad) {
        container.scrollTop = container.scrollTop + (elRect.bottom - (cRect.bottom - pad));
      }
    },
    [],
  );
  const itemCardRefs = useRef<Record<string, HTMLElement | null>>({});
  const episodeRowRefs = useRef<Record<string, HTMLElement | null>>({});

  const lastAppliedVaultTsRef = useRef<number>(getLocalIptvVaultUpdatedAt());
  const cloudPushTimerRef = useRef<number | null>(null);
  const initialCloudSeedDoneRef = useRef<boolean>(false);

  const selectedServer = useMemo(
    () => servers.find((s) => s.id === selectedServerId) ?? null,
    [selectedServerId, servers],
  );
  const selectedServerRef = useRef<IptvServerEntry | null>(selectedServer);
  selectedServerRef.current = selectedServer;

  const selectedServerKey = useMemo(
    () => (selectedServer ? buildIptvServerKey(selectedServer) : ''),
    [selectedServer],
  );

  const contextKey = useMemo(
    () => (selectedServerKey ? `${selectedServerKey}::${browseKind}` : ''),
    [browseKind, selectedServerKey],
  );

  const serversByIdMap = useMemo(
    () => new Map(servers.map((s) => [s.id, s])),
    [servers],
  );

  const favoriteByLookupKeyMap = useMemo(() => {
    const map = new Map<string, IptvFavoriteItem>();
    for (const f of iptvFavorites) {
      map.set(f.favKey, f);
      const cKey = f.canonicalId || buildFavoriteCanonicalIdentityKey(f.kind, f.name);
      if (cKey && !map.has(`canon:${cKey}`)) {
        map.set(`canon:${cKey}`, f);
      }
      if (f.streamUrl) {
        map.set(`${f.kind}:${f.streamUrl}`, f);
      }
      for (const b of f.backupStreams ?? []) {
        if (b?.streamUrl && !map.has(`${f.kind}:${b.streamUrl}`)) {
          map.set(`${f.kind}:${b.streamUrl}`, f);
        }
      }
    }
    return map;
  }, [iptvFavorites]);

  const findMatchingFavoriteForCatalogItem = useCallback(
    (item: IptvCatalogItem): IptvFavoriteItem | undefined => {
      if (favoriteByLookupKeyMap.size === 0 || item.kind === 'series') return undefined;
      const directKey = `${item.kind}:${item.streamUrl || item.id}`;
      const byDirect = favoriteByLookupKeyMap.get(directKey);
      if (byDirect) return byDirect;
      const cKey = buildFavoriteCanonicalIdentityKey(item.kind, item.name);
      return cKey ? favoriteByLookupKeyMap.get(`canon:${cKey}`) : undefined;
    },
    [favoriteByLookupKeyMap],
  );

  const serversLatestRef = useRef(servers);
  serversLatestRef.current = servers;
  const hunterLatestRef = useRef(hunterSources);
  hunterLatestRef.current = hunterSources;
  const favoritesLatestRef = useRef(iptvFavorites);
  favoritesLatestRef.current = iptvFavorites;
  const persistCloudVaultRef = useRef(onPersistCloudVault);
  persistCloudVaultRef.current = onPersistCloudVault;

  const scheduleCloudVaultPush = useCallback(
    (nextData?: {
      servers?: IptvServerEntry[];
      hunterSources?: IptvHunterSource[];
      favorites?: IptvFavoriteItem[];
    }) => {
      const ts = Date.now();
      lastAppliedVaultTsRef.current = ts;
      setLocalIptvVaultUpdatedAt(ts);

      if (storageMode !== 'cloud' || !persistCloudVaultRef.current) return;

      const sList = nextData?.servers ?? serversLatestRef.current;
      const hList = nextData?.hunterSources ?? hunterLatestRef.current;
      const fList = nextData?.favorites ?? favoritesLatestRef.current;

      if (cloudPushTimerRef.current !== null) {
        window.clearTimeout(cloudPushTimerRef.current);
      }
      setCloudSyncState('saving');
      cloudPushTimerRef.current = window.setTimeout(() => {
        cloudPushTimerRef.current = null;
        const nightMem = exportNightMemoryForCloudVault();
        const curVodProg = loadIptvVodProgressMap();
        const serialized = serializeIptvCloudVault({
          servers: sList,
          hunterSources: hList,
          favorites: fList,
          ...(nightMem.length > 0 ? { nightMemory: nightMem } : {}),
          ...(Object.keys(curVodProg).length > 0 ? { vodProgress: curVodProg } : {}),
          updatedAt: ts,
        });
        void persistCloudVaultRef.current?.(serialized).then((ok) => {
          setCloudSyncState(ok ? 'synced' : 'idle');
        });
      }, 650);
    },
    [storageMode],
  );

  useEffect(() => {
    return subscribeChromeForumHunter((ready) => {
      setIsForumBridgeReady(ready);
    });
  }, []);

  useEffect(() => {
    ensureNightBadgeMemoryHydrated();
    const unsubNight = subscribeNightBadgeMemoryHydrated(() => {
      setNightBadgeVersion((v) => v + 1);
    });
    hydrateIptvFavoritesFromIdb((mergedFavs) => {
      setIptvFavorites(mergedFavs);
    });
    return unsubNight;
  }, []);

  useEffect(() => {
    const handleSecretShortcut = (event: KeyboardEvent) => {
      if (isHiddenRef.current) return;
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'l') {
        event.preventDefault();
        setIsSecretModalOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleSecretShortcut);
    return () => window.removeEventListener('keydown', handleSecretShortcut);
  }, [setIsSecretModalOpen]);

  useEffect(() => {
    return () => {
      if (cloudPushTimerRef.current !== null) {
        window.clearTimeout(cloudPushTimerRef.current);
      }
    };
  }, []);

  // PC / S23 Ultra <-> LG OLED55C34LA Bulut IPTV Kasasi Senkronu (v55: Gzip + 10-Parcali 50.000 Gece Hafizasi + 5.000 Favori!)
  useEffect(() => {
    if (storageMode !== 'cloud') return;
    let cancelled = false;

    void (async () => {
      const incomingVault = await parseCombinedIptvCloudVaultAsync(cloudVaultRaw);
      if (cancelled) return;

      if (!incomingVault) {
        if (!initialCloudSeedDoneRef.current && persistCloudVaultRef.current) {
          const hasLocalRemoteData =
            serversLatestRef.current.some((s) => s.kind !== 'local-m3u') ||
            hunterLatestRef.current.length > 0 ||
            favoritesLatestRef.current.length > 0;
          if (hasLocalRemoteData) {
            initialCloudSeedDoneRef.current = true;
            scheduleCloudVaultPush();
          }
        }
        return;
      }

      const localRemoteServers = serversLatestRef.current.filter((s) => s.kind !== 'local-m3u');
      const localHasNoRemoteServers = localRemoteServers.length === 0;
      const isNewerVault =
        incomingVault.updatedAt > lastAppliedVaultTsRef.current ||
        (localHasNoRemoteServers && incomingVault.servers.length > 0);

      if (incomingVault.nightMemory && incomingVault.nightMemory.length > 0) {
        const mergedNight = mergeCloudNightMemoryEntries(incomingVault.nightMemory);
        if (mergedNight) {
          setNightBadgeVersion((v) => v + 1);
        }
      }
      if (incomingVault.vodProgress) {
        const progRes = mergeCloudIptvVodProgress(incomingVault.vodProgress);
        if (progRes.changed) {
          setVodProgressMap(progRes.merged);
        }
      }

      if (!isNewerVault) {
        const localNightCount = exportNightMemoryForCloudVault().length;
        const cloudNightCount = incomingVault.nightMemory?.length ?? 0;
        const localFavCount = favoritesLatestRef.current.length;
        const cloudFavCount = incomingVault.favorites.length;
        if (
          !initialCloudSeedDoneRef.current &&
          persistCloudVaultRef.current &&
          (localRemoteServers.length > incomingVault.servers.length ||
            localNightCount > cloudNightCount ||
            localFavCount > cloudFavCount)
        ) {
          initialCloudSeedDoneRef.current = true;
          scheduleCloudVaultPush();
          return;
        }
        setCloudSyncState('synced');
        return;
      }

      lastAppliedVaultTsRef.current = incomingVault.updatedAt;
      setLocalIptvVaultUpdatedAt(incomingVault.updatedAt);

      const localOnlyFiles = serversLatestRef.current.filter((s) => s.kind === 'local-m3u');
      const mergedServers = pruneIptvServersToCapacity(
        sortIptvServersByQuality([...localOnlyFiles, ...incomingVault.servers]),
        MAX_IPTV_SERVERS_POOL,
      );

      const mergedFavorites =
        !initialCloudSeedDoneRef.current &&
        favoritesLatestRef.current.length > incomingVault.favorites.length
          ? deduplicateFavoritesByCanonicalIdentity([
              ...incomingVault.favorites,
              ...favoritesLatestRef.current,
            ])
          : incomingVault.favorites;

      saveIptvServers(mergedServers);
      saveIptvHunterSources(incomingVault.hunterSources);
      saveIptvFavorites(mergedFavorites);

      setServers(mergedServers);
      setHunterSources(incomingVault.hunterSources);
      setIptvFavorites(mergedFavorites);
      setCloudSyncState('synced');

      if (mergedFavorites.length > incomingVault.favorites.length) {
        initialCloudSeedDoneRef.current = true;
        scheduleCloudVaultPush({ favorites: mergedFavorites });
      }

      setSelectedServerIdState((prevId) => {
        if (prevId && mergedServers.some((s) => s.id === prevId)) return prevId;
        const bestFirst = mergedServers[0] ?? null;
        if (bestFirst) {
          saveIptvUiSession({
            selectedServerId: bestFirst.id,
            selectedServerKey: buildIptvServerKey(bestFirst),
          });
          return bestFirst.id;
        }
        return '';
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [cloudVaultRaw, scheduleCloudVaultPush, storageMode]);

  useEffect(() => {
    iptvRuntimeCache.globalSearch = {
      isActive: isGlobalSearchActive,
      inputQuery: globalSearchInput,
      submittedQuery: globalSubmittedQuery,
      scope: globalSearchScope,
      kindFilter: globalKindFilter,
      serverFilterId: globalServerFilterId,
      onlyPlayableServers: onlySearchPlayableServers,
      results: globalRawResults,
      totalMatchedCount: globalTotalMatchedCount,
      scannedCount: globalScannedCount,
      targetServerCount: globalTargetServerCount,
    };
  }, [
    globalKindFilter,
    globalRawResults,
    globalScannedCount,
    globalSearchInput,
    globalSearchScope,
    globalServerFilterId,
    globalSubmittedQuery,
    globalTargetServerCount,
    globalTotalMatchedCount,
    isGlobalSearchActive,
    onlySearchPlayableServers,
  ]);

  useEffect(() => {
    return () => {
      globalSearchAbortRef.current?.abort();
      globalSearchAbortRef.current = null;
    };
  }, []);

  const stopActiveGlobalSearch = useCallback(() => {
    globalSearchAbortRef.current?.abort();
    globalSearchAbortRef.current = null;
    setIsGlobalSearching(false);
  }, []);

  const closeGlobalSearch = useCallback(() => {
    globalSearchAbortRef.current?.abort();
    globalSearchAbortRef.current = null;
    setIsGlobalSearching(false);
    setIsGlobalSearchActive(false);
    setGlobalRemainingServers([]);
  }, []);

  const executeGlobalSearchWave = useCallback(
    async (
      waveServers: IptvServerEntry[],
      cleanQ: string,
      activeScope: IptvGlobalSearchScope,
      appendMode: boolean,
    ) => {
      if (waveServers.length === 0) return;

      globalSearchAbortRef.current?.abort();
      const abortCtrl = new AbortController();
      globalSearchAbortRef.current = abortCtrl;

      const currentBatch = waveServers.slice(0, GLOBAL_SEARCH_WAVE_LIMIT);
      const leftover = waveServers.slice(GLOBAL_SEARCH_WAVE_LIMIT);
      setGlobalRemainingServers(leftover);

      setIsGlobalSearchActive(true);
      setIsGlobalSearching(true);
      if (!appendMode) {
        setGlobalSubmittedQuery(cleanQ);
        setGlobalKindFilter(activeScope);
        setGlobalServerFilterId('all');
        setGlobalRawResults([]);
        setGlobalTotalMatchedCount(0);
        setGlobalScannedCount(0);
        setGlobalTargetServerCount(currentBatch.length);
        iptvRuntimeCache.windowScrollY = 0;
      } else {
        setGlobalTargetServerCount((prev) => prev + currentBatch.length);
      }

      const CONCURRENCY = 5;
      let cursor = 0;

      const workerLoop = async () => {
        while (!abortCtrl.signal.aborted) {
          const myIdx = cursor;
          cursor += 1;
          if (myIdx >= currentBatch.length) break;

          const srv = currentBatch[myIdx];
          const res = await searchSingleIptvServer(srv, cleanQ, activeScope, abortCtrl.signal);
          if (abortCtrl.signal.aborted) break;

          setGlobalScannedCount((prev) => prev + 1);

          if (res.ok && res.items.length > 0) {
            setGlobalTotalMatchedCount((prev) => prev + res.totalMatched);
            setGlobalRawResults((prev) => [...prev, ...res.items]);
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, currentBatch.length) }, () => workerLoop()),
      );

      if (globalSearchAbortRef.current === abortCtrl) {
        globalSearchAbortRef.current = null;
        setIsGlobalSearching(false);
      }
    },
    [],
  );

  const runGlobalSearchAcrossServers = useCallback(
    async (overrideScope?: IptvGlobalSearchScope, overrideQuery?: string) => {
      const cleanQ = (overrideQuery ?? globalSearchInput).trim();
      if (!cleanQ || servers.length === 0) return;
      if (typeof overrideQuery === 'string') {
        setGlobalSearchInput(overrideQuery);
      }

      const activeScope = overrideScope ?? globalSearchScope;
      const filteredTargets = onlySearchPlayableServers
        ? servers.filter(
            (s) =>
              s.kind === 'local-m3u' ||
              (s.health?.active !== false && !isServerConfirmedLocked(s.health)),
          )
        : servers.filter((s) => s.kind === 'local-m3u' || s.health?.active !== false);

      const targetServers = sortIptvServersByQuality(
        filteredTargets.length > 0 ? filteredTargets : servers,
      );

      await executeGlobalSearchWave(targetServers, cleanQ, activeScope, false);
    },
    [
      executeGlobalSearchWave,
      globalSearchInput,
      globalSearchScope,
      onlySearchPlayableServers,
      servers,
    ],
  );

  const handleContinueGlobalSearchWave = useCallback(() => {
    if (isGlobalSearching || globalRemainingServers.length === 0 || !globalSubmittedQuery) return;
    void executeGlobalSearchWave(
      globalRemainingServers,
      globalSubmittedQuery,
      globalSearchScope,
      true,
    );
  }, [
    executeGlobalSearchWave,
    globalRemainingServers,
    globalSearchScope,
    globalSubmittedQuery,
    isGlobalSearching,
  ]);

  function handleGlobalSearchFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!globalSearchInput.trim() || servers.length === 0) return;
    void runGlobalSearchAcrossServers();
  }

  // Oynaticidan "← IPTV Gezgini" ile donuldugunde hem sol sunucu havuzu hem de sayfa kaydirma konumunu geri yukle
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
    }
    if (poolScrollRef.current && iptvRuntimeCache.poolScrollTop > 0) {
      poolScrollRef.current.scrollTop = iptvRuntimeCache.poolScrollTop;
    } else if (activeServerCardRef.current) {
      activeServerCardRef.current.scrollIntoView({ block: 'nearest' });
    }

    const targetY = iptvRuntimeCache.windowScrollY;
    const playedId = iptvRuntimeCache.lastPlayedItemId;

    let raf1 = 0;
    let raf2 = 0;
    if (targetY > 0) {
      applyHubScrollTop(targetY, false);
      raf1 = window.requestAnimationFrame(() => {
        applyHubScrollTop(targetY, false);
        raf2 = window.requestAnimationFrame(() => {
          if (Math.abs(readHubScrollTop() - targetY) > 120) {
            applyHubScrollTop(targetY, false);
          }
        });
      });
    } else if (playedId) {
      raf1 = window.requestAnimationFrame(() => {
        itemCardRefs.current[playedId]?.scrollIntoView({
          block: 'center',
          behavior: 'auto',
        });
      });
    }

    return () => {
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [applyHubScrollTop, readHubScrollTop]);

  useLayoutEffect(() => {
    if (wasHiddenRef.current && !isHidden) {
      if (typeof window !== 'undefined') {
        window.scrollTo(0, 0);
      }
      freezeScrollCaptureUntilRef.current = Date.now() + 500;
      setVodProgressMap(loadIptvVodProgressMap());
      if (poolScrollRef.current && iptvRuntimeCache.poolScrollTop > 0) {
        poolScrollRef.current.scrollTop = iptvRuntimeCache.poolScrollTop;
      }
      const targetY = iptvRuntimeCache.windowScrollY;
      const playedId = iptvRuntimeCache.lastPlayedItemId;
      if (targetY > 0) {
        applyHubScrollTop(targetY, false);
        window.requestAnimationFrame(() => {
          if (!isHiddenRef.current && Math.abs(readHubScrollTop() - targetY) > 40) {
            applyHubScrollTop(targetY, false);
          }
        });
      } else if (playedId) {
        window.requestAnimationFrame(() => {
          if (!isHiddenRef.current) {
            itemCardRefs.current[playedId]?.scrollIntoView({
              block: 'center',
              behavior: 'auto',
            });
          }
        });
      }
    }
    wasHiddenRef.current = isHidden;
  }, [applyHubScrollTop, isHidden, readHubScrollTop]);

  const setLeftTab = useCallback((tab: IptvLeftDeckTab) => {
    setLeftTabState(tab);
    saveIptvUiSession({ leftTab: tab });
  }, []);

  const setHideDeadServers = useCallback((updater: (prev: boolean) => boolean) => {
    setHideDeadServersState((prev) => {
      const next = updater(prev);
      saveIptvUiSession({ hideDeadServers: next });
      return next;
    });
  }, []);

  const setPoolKindFilter = useCallback((next: IptvPoolKindFilter) => {
    setPoolKindFilterState(next);
    saveIptvUiSession({ poolKindFilter: next });
  }, []);

  const setPoolSortMode = useCallback((next: IptvPoolSortMode) => {
    setPoolSortModeState(next);
    saveIptvUiSession({ poolSortMode: next });
  }, []);

  const setPrioritizeTrFolders = useCallback((updater: (prev: boolean) => boolean) => {
    setPrioritizeTrFoldersState((prev) => {
      const next = updater(prev);
      saveIptvUiSession({ prioritizeTrFolders: next });
      return next;
    });
  }, []);

  const setFolderSearch = useCallback((val: string) => {
    iptvRuntimeCache.folderSearch = val;
    setFolderSearchState(val);
  }, []);

  const setItemSearch = useCallback((val: string) => {
    iptvRuntimeCache.itemSearch = val;
    setItemSearchState(val);
  }, []);

  const selectServerAndPersist = useCallback(
    (srv: IptvServerEntry | null, resetSearches = false) => {
      const nextId = srv?.id ?? '';
      const nextKey = srv ? buildIptvServerKey(srv) : '';
      setSelectedServerIdState(nextId);
      saveIptvUiSession({
        selectedServerId: nextId,
        selectedServerKey: nextKey,
      });

      if (resetSearches) {
        iptvRuntimeCache.folderSearch = '';
        iptvRuntimeCache.itemSearch = '';
        iptvRuntimeCache.lastPlayedItemId = '';
        iptvRuntimeCache.windowScrollY = 0;
        setFolderSearchState('');
        setItemSearchState('');
        setLastPlayedItemId('');
      }
    },
    [],
  );

  const handleChangeBrowseKind = useCallback((nextKind: IptvBrowseKind) => {
    setBrowseKindState(nextKind);
    saveIptvUiSession({ browseKind: nextKind });
    iptvRuntimeCache.itemSearch = '';
    iptvRuntimeCache.windowScrollY = 0;
    setItemSearchState('');
  }, []);

  const handleSelectFolder = useCallback(
    (folderId: string) => {
      setSelectedFolderIdState(folderId);
      iptvRuntimeCache.windowScrollY = 0;
      if (contextKey) {
        saveIptvUiSession({
          selectedFolderByContext: { [contextKey]: folderId },
        });
      }
    },
    [contextKey],
  );

  const persistAndSetServers = useCallback(
    (updater: (prev: IptvServerEntry[]) => IptvServerEntry[]) => {
      setServers((prev) => {
        const next = pruneIptvServersToCapacity(
          sortIptvServersByQuality(updater(prev)),
          MAX_IPTV_SERVERS_POOL,
        );
        saveIptvServers(next);
        scheduleCloudVaultPush({ servers: next });
        return next;
      });
    },
    [scheduleCloudVaultPush],
  );

  const persistAndSetHunterSources = useCallback(
    (nextList: IptvHunterSource[]) => {
      setHunterSources(nextList);
      saveIptvHunterSources(nextList);
      scheduleCloudVaultPush({ hunterSources: nextList });
    },
    [scheduleCloudVaultPush],
  );

  const persistAndSetFavorites = useCallback(
    (updater: IptvFavoriteItem[] | ((prev: IptvFavoriteItem[]) => IptvFavoriteItem[])) => {
      setIptvFavorites((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        saveIptvFavorites(next);
        scheduleCloudVaultPush({ favorites: next });
        return next;
      });
    },
    [scheduleCloudVaultPush],
  );

  const setFavFilterTab = useCallback((tab: IptvFavoriteFilterTab) => {
    setFavFilterTabState(tab);
    saveIptvUiSession({ favFilterTab: tab });
  }, []);

  const setPrioritizeFavItems = useCallback((updater: boolean | ((prev: boolean) => boolean)) => {
    setPrioritizeFavItemsState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveIptvUiSession({ prioritizeFavItems: next });
      return next;
    });
  }, []);

  const rebindNeedingFavoritesInBackground = useCallback(
    async (candidateServersPool: IptvServerEntry[]) => {
      if (isBackgroundRebindingFavsRef.current || candidateServersPool.length === 0) return;
      const curFavs = favoritesLatestRef.current;
      if (curFavs.length === 0) return;

      const needing = curFavs
        .filter(
          (f) =>
            isFavoritePrimaryOrphanedOrDead(f, candidateServersPool) ||
            (f.backupStreams?.length ?? 0) < 2,
        )
        .slice(0, 12);

      if (needing.length === 0) return;

      isBackgroundRebindingFavsRef.current = true;
      try {
        const updatesByFavKey = new Map<string, IptvFavoriteItem>();
        for (const fav of needing) {
          const isOrphan = isFavoritePrimaryOrphanedOrDead(fav, candidateServersPool);
          const res = await harvestAndHealSingleFavorite(fav, candidateServersPool, {
            verifyPrimaryFirst: false,
            forceReplacePrimary: isOrphan,
            probeReplacementBytes: isOrphan,
          });
          if (res.changed || res.healedPrimary) {
            updatesByFavKey.set(fav.favKey, res.updated);
          }
        }
        if (updatesByFavKey.size > 0) {
          persistAndSetFavorites((prev) =>
            prev.map((item) => updatesByFavKey.get(item.favKey) ?? item),
          );
        }
      } finally {
        isBackgroundRebindingFavsRef.current = false;
      }
    },
    [persistAndSetFavorites],
  );

  const handleToggleFavoriteAndSync = useCallback(
    (item: Omit<IptvFavoriteItem, 'addedAt'>) => {
      const existedBefore = favoritesLatestRef.current.some((f) =>
        doesFavoriteMatchCandidate(f, item),
      );
      const nextFavs = toggleIptvFavoriteItem(item, favoritesLatestRef.current);
      setIptvFavorites(nextFavs);
      scheduleCloudVaultPush({ favorites: nextFavs });

      if (!existedBefore && serversLatestRef.current.length > 1) {
        const addedEntry = nextFavs.find((f) => doesFavoriteMatchCandidate(f, item));
        if (addedEntry) {
          void (async () => {
            const res = await harvestAndHealSingleFavorite(addedEntry, serversLatestRef.current, {
              verifyPrimaryFirst: false,
              forceReplacePrimary: false,
              probeReplacementBytes: false,
            });
            if (res.changed && res.backupCount > 0) {
              persistAndSetFavorites((curList) =>
                curList.map((f) => (f.favKey === addedEntry.favKey ? res.updated : f)),
              );
            }
          })();
        }
      }
    },
    [persistAndSetFavorites, scheduleCloudVaultPush],
  );

  const favCategoryCounts = useMemo(() => {
    let music = 0;
    let live = 0;
    let vod = 0;
    for (const f of iptvFavorites) {
      const cat = resolveFavoriteCategory(f);
      if (cat === 'music') music += 1;
      else if (cat === 'vod') vod += 1;
      else live += 1;
    }
    return { all: iptvFavorites.length, music, live, vod };
  }, [iptvFavorites]);

  const filteredFavorites = useMemo(() => {
    if (favFilterTab === 'all') return iptvFavorites;
    return iptvFavorites.filter((f) => resolveFavoriteCategory(f) === favFilterTab);
  }, [favFilterTab, iptvFavorites]);

  const hasEvergreenMusicPackInPool = useMemo(() => {
    const musicUrlLow = EVERGREEN_OPEN_MUSIC_M3U_URLS[0].url.toLowerCase();
    return servers.some((s) => (s.m3uUrl || '').trim().toLowerCase() === musicUrlLow);
  }, [servers]);

  const handleAddEvergreenMusicSources = useCallback(() => {
    const existingUrls = new Set(
      serversLatestRef.current.map((s) => (s.m3uUrl || '').trim().toLowerCase()).filter(Boolean),
    );
    const toAdd: IptvServerEntry[] = [];
    for (const item of EVERGREEN_OPEN_MUSIC_M3U_URLS) {
      if (existingUrls.has(item.url.toLowerCase())) continue;
      toAdd.push({
        id: crypto.randomUUID(),
        kind: 'm3u',
        name: item.name,
        m3uUrl: item.url,
        sourceLabel: 'Kalici Acik Kaynak',
        pinned: true,
        addedAt: Date.now(),
        health: {
          checkedAt: Date.now(),
          reachable: true,
          active: true,
          status: 'M3U',
          activeCons: 0,
          maxCons: 1,
          expAtMs: null,
        },
      });
    }
    if (toAdd.length === 0) {
      setFavStationFeedback('✓ Acik Muzik M3U paketi zaten sunucu havuzunuzda ekli.');
      return;
    }
    persistAndSetServers((prev) => [...toAdd, ...prev]);
    setFavStationFeedback(
      `✓ ${toAdd.length} kalici acik M3U kaynagi (iptv-org Muzik & TR) havuza sabitlendi! Simdi "🩺 Onar & Yedekle" ile kalici yedekleri baglayabilirsiniz.`,
    );
  }, [persistAndSetServers]);

  const handleHealSingleFavorite = useCallback(
    async (fav: IptvFavoriteItem) => {
      if (isHealingFavorites || healingSingleFavKey) return;
      setHealingSingleFavKey(fav.favKey);
      setFavStationFeedback(
        `🩺 "${fav.cleanDisplayTitle || fav.name}" kontrol ediliyor ve farkli sunuculardan yedek toplaniyor...`,
      );

      const res = await harvestAndHealSingleFavorite(fav, serversLatestRef.current, {
        verifyPrimaryFirst: true,
        forceReplacePrimary: false,
        probeReplacementBytes: true,
      });

      persistAndSetFavorites((prev) =>
        prev.map((item) => (item.favKey === fav.favKey ? res.updated : item)),
      );
      setHealingSingleFavKey('');

      if (res.healedPrimary) {
        setFavStationFeedback(
          `✓ "${fav.cleanDisplayTitle || fav.name}" dusen link yeni sunucudan (${
            res.updated.serverName
          }) onarildi + ${res.backupCount} yedek baglandi!`,
        );
      } else if (res.primaryAlive) {
        setFavStationFeedback(
          `✓ "${fav.cleanDisplayTitle || fav.name}" ana yayini aktif • ${
            res.backupCount
          } farkli sunucudan yedek hazir.`,
        );
      } else {
        setFavStationFeedback(
          `🔍 "${
            fav.cleanDisplayTitle || fav.name
          }" su anki sunucularda aktif kopya bulunamadi; silinmedi, yeni sunucu eklendiginde otomatik canlanir.`,
        );
      }
    },
    [healingSingleFavKey, isHealingFavorites, persistAndSetFavorites],
  );

  const handleHealVisibleFavorites = useCallback(async () => {
    if (isHealingFavorites || filteredFavorites.length === 0) return;
    setIsHealingFavorites(true);
    const targets = [...filteredFavorites];

    let healedCount = 0;
    let totalBackupsLinked = 0;
    let waitingCount = 0;
    const updatedByKey = new Map<string, IptvFavoriteItem>();

    for (let i = 0; i < targets.length; i += 1) {
      const target = targets[i];
      setFavStationFeedback(
        `🩺 Favoriler kontrol edilip yedekleniyor (${i + 1}/${targets.length}): ${
          target.cleanDisplayTitle || target.name
        }...`,
      );
      const res = await harvestAndHealSingleFavorite(target, serversLatestRef.current, {
        verifyPrimaryFirst: true,
        forceReplacePrimary: false,
        probeReplacementBytes: true,
      });
      updatedByKey.set(target.favKey, res.updated);
      if (res.healedPrimary) healedCount += 1;
      if (!res.primaryAlive) waitingCount += 1;
      totalBackupsLinked += res.backupCount;
    }

    persistAndSetFavorites((prev) =>
      prev.map((item) => updatedByKey.get(item.favKey) ?? item),
    );
    setIsHealingFavorites(false);
    setFavStationFeedback(
      `✓ Bakim tamamlandi: ${healedCount} dusen kanal taze sunucudan onarildi, toplam ${totalBackupsLinked} yedek akis baglandi${
        waitingCount > 0 ? ` (${waitingCount} kanal yeni sunucu bekliyor)` : ''
      }.`,
    );
  }, [filteredFavorites, isHealingFavorites, persistAndSetFavorites]);

  const handleToggleFavoriteMusicTag = useCallback(
    (fav: IptvFavoriteItem) => {
      if (fav.kind === 'vod') return;
      const curCat = resolveFavoriteCategory(fav);
      const nextCat = curCat === 'music' ? 'live' : 'music';
      persistAndSetFavorites((prev) =>
        prev.map((item) =>
          item.favKey === fav.favKey ? { ...item, favCategory: nextCat } : item,
        ),
      );
    },
    [persistAndSetFavorites],
  );

  const handlePromoteFavoriteCardToLiveTv = useCallback(
    async (fav: IptvFavoriteItem) => {
      if (!onPromoteFavoriteToLiveTv || fav.kind === 'vod' || promotingFavKey) return;
      setPromotingFavKey(fav.favKey);
      let workingFav = fav;

      // Henuz yedek toplanmamissa sabitlemeden hemen once diger sunuculardan yedeklerini de topla!
      if ((fav.backupStreams?.length ?? 0) === 0 && serversLatestRef.current.length > 1) {
        const harvested = await harvestAndHealSingleFavorite(fav, serversLatestRef.current, {
          verifyPrimaryFirst: false,
          forceReplacePrimary: false,
          probeReplacementBytes: false,
        });
        workingFav = harvested.updated;
        if (harvested.changed) {
          persistAndSetFavorites((prev) =>
            prev.map((item) => (item.favKey === fav.favKey ? workingFav : item)),
          );
        }
      }

      const built = buildAllPlayableUrlsForFavorite(workingFav);
      const targetCat = resolveFavoriteCategory(workingFav) === 'music' ? 'music' : 'tv';
      const cleanTitle = (workingFav.cleanDisplayTitle || workingFav.name).trim();

      const res = await onPromoteFavoriteToLiveTv({
        title: cleanTitle,
        urls: built.urls,
        category: targetCat,
      });
      setPromotingFavKey('');

      if (!res.ok) {
        setFavStationFeedback(res.errorMessage || 'Canli TV listesine aktarilamadi.');
        return;
      }

      setFavStationFeedback(
        res.merged
          ? `✓ "${cleanTitle}" Canli TV (${
              targetCat === 'music' ? '🎵 Muzik' : '📺 TV'
            }) listesindeki mevcut kanala yedekleriyle birlestirildi (${res.totalUrls} link)!`
          : `✓ "${cleanTitle}" ${res.totalUrls} sunucu linkiyle Canli TV -> ${
              targetCat === 'music' ? '🎵 Muzik' : '📺 TV'
            } ekranina kalici eklendi!`,
      );
    },
    [onPromoteFavoriteToLiveTv, persistAndSetFavorites, promotingFavKey],
  );

  const handleExportFavoritesM3u = useCallback(() => {
    const listToExport = filteredFavorites.length > 0 ? filteredFavorites : iptvFavorites;
    if (listToExport.length === 0) return;
    const m3uText = exportFavoritesAsM3uContent(listToExport);
    const blob = new Blob([m3uText], { type: 'audio/x-mpegurl;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const suffix = favFilterTab === 'music' ? 'muzik' : favFilterTab;
    a.href = blobUrl;
    a.download = `izle-favoriler-${suffix}-${new Date().toISOString().slice(0, 10)}.m3u`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 6000);
    setFavStationFeedback(
      `📥 ${listToExport.length} favori kanal (yedekleriyle birlikte) .m3u dosyasi olarak indirildi.`,
    );
  }, [favFilterTab, filteredFavorites, iptvFavorites]);

  // Hizli API kontrolu (probeStreams=false) veya 5-Adayli Daginik Gercek Yayin Dogrulamasi (probeStreams=true)
  const batchVerifyServers = useCallback(
    async (
      candidates: IptvServerEntry[],
      options?: {
        probeStreams?: boolean;
        concurrency?: number;
        onProgress?: (done: number, total: number) => void;
      },
    ): Promise<IptvServerEntry[]> => {
      const shouldProbe = Boolean(options?.probeStreams);
      const concurrency = options?.concurrency ?? (shouldProbe ? 3 : 4);
      const results = [...candidates];
      const targetIndices = results
        .map((s, idx) =>
          s.kind === 'xtream' || s.kind === 'portal' || (shouldProbe && s.kind === 'm3u')
            ? idx
            : -1,
        )
        .filter((idx) => idx >= 0);

      let completed = 0;
      for (let i = 0; i < targetIndices.length; i += concurrency) {
        const chunk = targetIndices.slice(i, i + concurrency);
        await Promise.all(
          chunk.map(async (targetIdx) => {
            const curSrv = results[targetIdx];
            const health = await checkXtreamServerHealth(curSrv, {
              probeStreams: shouldProbe,
            });
            const updatedMacs =
              curSrv.kind === 'portal' && health.workingMacs && health.workingMacs.length > 0
                ? health.workingMacs
                : curSrv.macs;
            const updatedPortalUrl =
              curSrv.kind === 'portal' && health.canonicalPortalUrl
                ? health.canonicalPortalUrl
                : curSrv.portalUrl;
            const cleanHostLabel = updatedPortalUrl
              ? updatedPortalUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '')
              : '';
            const updatedName =
              curSrv.kind === 'portal' && cleanHostLabel && updatedMacs
                ? `🎹 ${cleanHostLabel} (${
                    health.verifiedMacCount ?? updatedMacs.length
                  }/${health.totalMacs ?? updatedMacs.length} MAC)`
                : curSrv.name;

            results[targetIdx] = {
              ...curSrv,
              name: updatedName,
              ...(updatedPortalUrl ? { portalUrl: updatedPortalUrl } : {}),
              ...(updatedMacs ? { macs: updatedMacs } : {}),
              health,
            };
            completed += 1;
            options?.onProgress?.(completed, targetIndices.length);
          }),
        );
      }
      return results;
    },
    [],
  );

  const mergeDiscoveredServers = useCallback(
    (incoming: IptvServerEntry[], autoSelectFirstPlayable = false) => {
      let chosenServerToSelect: IptvServerEntry | null = null;

      persistAndSetServers((prev) => {
        const byKey = new Map<string, IptvServerEntry>();
        for (const existing of prev) {
          byKey.set(buildIptvServerKey(existing), existing);
        }

        for (const cand of incoming) {
          const key = buildIptvServerKey(cand);
          const prevMatch = byKey.get(key);
          if (prevMatch) {
            if (prevMatch.kind === 'portal' || cand.kind === 'portal') {
              const mergedMacs = Array.from(
                new Set([...(cand.macs ?? []), ...(prevMatch.macs ?? [])]),
              ).slice(0, 40);
              const pUrl = cand.portalUrl || prevMatch.portalUrl || '';
              const hostTitle = pUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
              const nextHealth = cand.health ?? prevMatch.health;
              byKey.set(key, {
                ...prevMatch,
                kind: 'portal',
                portalUrl: pUrl,
                macs: mergedMacs,
                name: hostTitle
                  ? `🎹 ${hostTitle} (${
                      nextHealth?.verifiedMacCount ?? mergedMacs.length
                    }/${mergedMacs.length} MAC)`
                  : cand.name || prevMatch.name,
                health: nextHealth,
              });
            } else {
              byKey.set(key, {
                ...prevMatch,
                ...(cand.manualAdded ? { manualAdded: true } : {}),
                health: cand.health ?? prevMatch.health,
                localM3uContent: cand.localM3uContent ?? prevMatch.localM3uContent,
              });
            }
          } else {
            byKey.set(key, cand);
          }
        }

        const merged = sortIptvServersByQuality(Array.from(byKey.values()));
        if (autoSelectFirstPlayable) {
          const incomingKeys = new Set(incoming.map((inc) => buildIptvServerKey(inc)));
          const firstVerified =
            merged.find(
              (s) =>
                incomingKeys.has(buildIptvServerKey(s)) &&
                (s.kind === 'local-m3u' || isServerStreamVerifiedPlayable(s.health)),
            ) ??
            merged.find(
              (s) =>
                incomingKeys.has(buildIptvServerKey(s)) &&
                (!isApiCatalogIptvServer(s) || Boolean(s.health?.active)),
            ) ??
            merged[0] ??
            null;

          if (firstVerified) {
            chosenServerToSelect = firstVerified;
          }
        }
        return merged;
      });

      if (chosenServerToSelect) {
        selectServerAndPersist(chosenServerToSelect, true);
      }

      window.setTimeout(() => {
        void rebindNeedingFavoritesInBackground(serversLatestRef.current);
      }, 450);
    },
    [persistAndSetServers, rebindNeedingFavoritesInBackground, selectServerAndPersist],
  );

  // Eklenti Popup'indan ("🚀 Panele & LG TV'ye Gonder") veya "🗂️ Acik Sekmeleri Tara" butonundan
  // gelen adaylari 2 asamali (Uyelik + 5 Canli / 5 VOD gercek video) testten gecirip havuza ve LG TV'ye aktarir:
  const verifyAndIngestExternalCandidates = useCallback(
    async (
      rawCandidates: IptvServerEntry[],
      originTitle: string,
      onStatusUpdate: (msg: string) => void,
    ) => {
      const existingByKey = new Map<string, IptvServerEntry>();
      for (const ex of serversLatestRef.current) {
        existingByKey.set(buildIptvServerKey(ex), ex);
      }

      const freshFirst: IptvServerEntry[] = [];
      const recheckFallback: IptvServerEntry[] = [];
      const seen = new Set<string>();

      for (const c of rawCandidates) {
        const k = buildIptvServerKey(c);
        if (seen.has(k)) continue;
        seen.add(k);

        const prevSrv = existingByKey.get(k);
        const hasNewPortalMacs =
          c.kind === 'portal' &&
          prevSrv?.kind === 'portal' &&
          (c.macs ?? []).some((m) => !(prevSrv.macs ?? []).includes(m));

        if (!prevSrv || !prevSrv.health || Boolean(c.manualAdded) || hasNewPortalMacs) {
          freshFirst.push(c);
        } else {
          recheckFallback.push(c);
        }
      }

      const unique = [...freshFirst, ...recheckFallback].slice(0, 60);

      if (unique.length === 0) {
        onStatusUpdate(`${originTitle}: Gecerli M3U veya Xtream adayi bulunamadi.`);
        return;
      }

      onStatusUpdate(
        `🧩 ${originTitle}: ${unique.length} aday yakalandi; 1/2 uyelik ve kapasite kontrolu yapiliyor...`,
      );

      const quickChecked = await batchVerifyServers(unique, {
        probeStreams: false,
        concurrency: 5,
      });

      const apiActive = quickChecked
        .filter((s) => !isApiCatalogIptvServer(s) || Boolean(s.health?.active))
        .slice(0, 24);

      if (apiActive.length === 0) {
        onStatusUpdate(
          `🧩 ${originTitle}: Yakalanan ${unique.length} hesabin tamami suresi dolmus veya kapali cikti.`,
        );
        return;
      }

      const streamVerified = await batchVerifyServers(apiActive, {
        probeStreams: true,
        concurrency: 3,
        onProgress: (done, total) => {
          onStatusUpdate(
            `🧩 ${originTitle}: 2/2 Gercek video testi (${done}/${total} sunucu • 5 Canli + 5 VOD)...`,
          );
        },
      });

      const trulyPlayable = streamVerified.filter(
        (s) =>
          s.kind === 'local-m3u' ||
          Boolean(s.manualAdded) ||
          Boolean(s.health?.probeUncertainReason) ||
          isServerStreamVerifiedPlayable(s.health),
      );
      const lockedCount = apiActive.length - trulyPlayable.length;

      if (trulyPlayable.length > 0) {
        mergeDiscoveredServers(trulyPlayable, true);
        onStatusUpdate(
          `✓ ${originTitle}: ${unique.length} aday test edildi, gercek yayin acan ${
            trulyPlayable.length
          } sunucu eklendi ve LG TV ile esitlendi${
            lockedCount > 0 ? ` (${lockedCount} kilitli elendi)` : ''
          }!`,
        );
      } else {
        onStatusUpdate(
          `🧩 ${originTitle}: Katalogu acik ${apiActive.length} sunucu bulundu fakat denenen canli/VOD yayinlari kilitli (🔒) cikti.`,
        );
      }
    },
    [batchVerifyServers, mergeDiscoveredServers],
  );

  const handleScanOpenBrowserTabs = useCallback(async () => {
    if (isScanningOpenTabs || isAnalyzingPaste || isHunting) return;
    setIsScanningOpenTabs(true);
    const setBothFeedback = (msg: string) => {
      setPasteFeedback(msg);
      setHunterFeedback(msg);
    };
    setBothFeedback("🗂️ Chrome'da acik olan tum forum ve Telegram sekmeleri taraniyor...");

    const res = await scanOpenTabsViaChromeForumBridge();
    if (!res.ok) {
      setIsScanningOpenTabs(false);
      setBothFeedback(res.error || 'Acik sekmeler taranamadi.');
      return;
    }

    if (res.servers.length === 0) {
      setIsScanningOpenTabs(false);
      setBothFeedback(
        `🗂️ ${res.scannedTabCount} acik sekme tarandi fakat sayfalarda acik IPTV hesabi gorunmedi. Forum konu listesindeyseniz eklenti ikonundan "📂 Son 5 Konuyu Gez" veya "🔓 Spoiler / Begen Ac" butonunu kullanin.`,
      );
      return;
    }

    await verifyAndIngestExternalCandidates(
      res.servers,
      `${res.scannedTabCount} Acik Sekme`,
      setBothFeedback,
    );
    setIsScanningOpenTabs(false);
  }, [isAnalyzingPaste, isHunting, isScanningOpenTabs, verifyAndIngestExternalCandidates]);

  // 1. Denk Gelinen M3U / Xtream / Telegram Mesajini Analiz Et + 5 Adayli Gercek Yayin Testinden Gecir
  async function handleAnalyzePaste(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pasteInput.trim() || isAnalyzingPaste) return;

    setPasteFeedback('');
    const extracted = parsePastedIptvInput(pasteInput, 'Manuel');
    if (extracted.length === 0) {
      setPasteFeedback(
        'Gecerli bir M3U linki, get.php, Host + User + Pass veya Portal (/c/ + MAC) satiri bulunamadi.',
      );
      return;
    }

    setIsAnalyzingPaste(true);
    setPasteFeedback(
      `${extracted.length} kaynak cozuldu; farkli kategorilerden 5 canli + 5 VOD yayin dogrulamasi yapiliyor...`,
    );

    const verified = await batchVerifyServers(extracted, {
      probeStreams: true,
      concurrency: 3,
    });
    setIsAnalyzingPaste(false);

    const playableCount = verified.filter(
      (s) => s.kind === 'local-m3u' || isServerStreamVerifiedPlayable(s.health),
    ).length;
    const uncertainCount = verified.filter((s) => Boolean(s.health?.probeUncertainReason)).length;
    const lockedCount = verified.filter((s) => isServerConfirmedLocked(s.health)).length;

    mergeDiscoveredServers(verified, true);
    setPasteInput('');
    setPasteFeedback(
      playableCount > 0
        ? `✓ ${verified.length} kaynak eklendi (${playableCount} tanesinde canli/VOD video akisi dogrulandi) ve acildi.`
        : uncertainCount > 0
        ? `✓ ${verified.length} kaynak havuza eklendi ve acildi (Bulut IP korumasi veya dolu koltuk nedeniyle kilitli damgasi vurulmadi; sagdan klasorleri acip izleyebilirsiniz).`
        : lockedCount > 0
        ? `✓ ${verified.length} kaynak eklendi (katalog acik fakat bulut uzerinden denenen yayinlar yanit vermedi).`
        : `✓ ${verified.length} kaynak havuza eklendi.`,
    );
  }

  async function handleLocalM3uFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      if (!text.includes('#EXTINF') && !text.includes('http')) {
        setPasteFeedback('Secilen dosyada gecerli M3U yayin satiri bulunamadi.');
        return;
      }
      const localEntry: IptvServerEntry = {
        id: crypto.randomUUID(),
        kind: 'local-m3u',
        name: `📂 ${file.name}`,
        localM3uContent: text,
        sourceLabel: 'Yerel Dosya',
        addedAt: Date.now(),
        pinned: true,
      };
      mergeDiscoveredServers([localEntry], true);
      setPasteFeedback(`✓ "${file.name}" basariyla acildi (veritabani sisirilmedi).`);
    } catch {
      setPasteFeedback('Dosya okunamadi.');
    }
  }

  const handleChangeHunterMaxAgeDays = useCallback((days: number) => {
    setHunterMaxAgeDaysState(days);
    saveIptvUiSession({ hunterMaxAgeDays: days });
  }, []);

  // 2. Telegram & Forum Otomatik Kaynak Avcisi (Tarih Kalkanli: 2021-2025 Eski Paylasimlari Eler!)
  function handleAddHunterSource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = newSourceTarget.trim();
    if (!raw) return;

    const parsedTargets = parseBulkHunterTargetsInput(raw, newSourceLabel);
    if (parsedTargets.length === 0) {
      setHunterFeedback(
        'Gecerli bir @telegram_kanali, https://t.me/..., rentry.co/... veya .m3u linki girin.',
      );
      return;
    }

    const existingLower = new Set(hunterSources.map((s) => s.rawTarget.trim().toLowerCase()));
    const freshEntries: IptvHunterSource[] = [];

    for (const item of parsedTargets) {
      if (existingLower.has(item.rawTarget.toLowerCase())) continue;
      existingLower.add(item.rawTarget.toLowerCase());
      freshEntries.push({
        id: crypto.randomUUID(),
        label: item.label,
        rawTarget: item.rawTarget,
        enabled: true,
      });
    }

    if (freshEntries.length === 0) {
      setHunterFeedback('Girdiginiz kaynaklar zaten takip listenizde ekli.');
      return;
    }

    persistAndSetHunterSources([...freshEntries, ...hunterSources]);
    setNewSourceTarget('');
    setNewSourceLabel('');
    setHunterFeedback(
      freshEntries.length === 1
        ? `✓ "${freshEntries[0].label}" eklendi. Simdi tarayabilirsiniz.`
        : `✓ ${freshEntries.length} kaynak topluca eklendi. Simdi tarayabilirsiniz.`,
    );
  }

  const runHunterScanAll = useCallback(
    async (origin: 'manual' | 'auto', overrideSourcePool?: IptvHunterSource[]) => {
      const currentPool = overrideSourcePool ?? hunterSources;
      const activeSources = currentPool.filter((s) => s.enabled);
      if (activeSources.length === 0) {
        if (origin === 'manual') {
          setHunterFeedback(
            'Aktif kaynak yok. "🌐 Guncel Kaynaklari Kesfet" butonuna basabilir veya yeni @kanal / link ekleyebilirsiniz.',
          );
        }
        return;
      }

      setIsHunting(true);
      if (origin === 'manual') {
        setHunterFeedback(
          `Kaynaklar son ${hunterMaxAgeDays} gun filtresiyle taraniyor (0/${activeSources.length})...`,
        );
      }

      const updatedHunterList = [...currentPool];
      const allDiscovered: IptvServerEntry[] = [];
      let autoPausedStaleCount = 0;

      for (let i = 0; i < activeSources.length; i += 1) {
        const src = activeSources[i];
        const res = await scrapeIptvHunterSource(src.rawTarget, hunterMaxAgeDays);
        const idxInFull = updatedHunterList.findIndex((x) => x.id === src.id);

        if (idxInFull >= 0) {
          const shouldPause = Boolean(!res.ok && res.autoDisableRecommended);
          if (shouldPause) {
            autoPausedStaleCount += 1;
          }
          updatedHunterList[idxInFull] = {
            ...updatedHunterList[idxInFull],
            enabled: shouldPause ? false : updatedHunterList[idxInFull].enabled,
            lastScannedAt: Date.now(),
            lastFoundCount: res.servers.length,
            latestPostAt:
              typeof res.latestPostAtMs === 'number'
                ? res.latestPostAtMs
                : updatedHunterList[idxInFull].latestPostAt,
            autoDisabledReason: shouldPause ? res.error : undefined,
            lastError: res.ok ? undefined : res.error,
          };
        }

        if (res.ok && res.servers.length > 0) {
          allDiscovered.push(...res.servers);
        }

        if (origin === 'manual') {
          setHunterFeedback(
            `Kaynaklar taraniyor (${i + 1}/${activeSources.length}) • Son ${hunterMaxAgeDays} gunden taze aday: ${
              allDiscovered.length
            }${autoPausedStaleCount > 0 ? ` • Eski/kapali elenen: ${autoPausedStaleCount}` : ''}...`,
          );
        }
      }

      persistAndSetHunterSources(updatedHunterList);
      setLastAutoHuntTimestamp(Date.now());

      if (allDiscovered.length === 0) {
        setIsHunting(false);
        if (origin === 'manual') {
          setHunterFeedback(
            autoPausedStaleCount > 0
              ? `Tarama bitti: ${autoPausedStaleCount} eski/kapali kaynak (2021-2025 vb.) otomatik pasife alindi. "🌐 Guncel Kaynaklari Kesfet" ile son ${hunterMaxAgeDays} gunun aktif kaynaklarini cekebilirsiniz.`
              : `Son ${hunterMaxAgeDays} gun icinde paylasilmis yeni M3U veya Xtream hesabi bulunamadi.`,
          );
        }
        return;
      }

      // Havuzda zaten dogrulanmis olan sunuculari atla ki Oto-Avci her taramada YENI sunuculari yakalayip 1000'lik havuza eklesin!
      const existingByKey = new Map<string, IptvServerEntry>();
      for (const ex of serversLatestRef.current) {
        existingByKey.set(buildIptvServerKey(ex), ex);
      }

      const brandNewCandidates: IptvServerEntry[] = [];
      const untestedExistingCandidates: IptvServerEntry[] = [];
      const seen = new Set<string>();

      for (const c of allDiscovered) {
        const k = buildIptvServerKey(c);
        if (seen.has(k)) continue;
        seen.add(k);

        const prevSrv = existingByKey.get(k);
        const hasNewPortalMacs =
          c.kind === 'portal' &&
          prevSrv?.kind === 'portal' &&
          (c.macs ?? []).some((m) => !(prevSrv.macs ?? []).includes(m));

        if (!prevSrv || hasNewPortalMacs) {
          brandNewCandidates.push(c);
        } else if (!prevSrv.health) {
          untestedExistingCandidates.push(c);
        }
      }

      const uniqueCandidates = [...brandNewCandidates, ...untestedExistingCandidates].slice(0, 60);

      if (uniqueCandidates.length === 0) {
        setIsHunting(false);
        if (origin === 'manual') {
          setHunterFeedback(
            `Taranan kaynaklardaki aktif hesaplar zaten havuzunuzda kayitli (${serversLatestRef.current.length}/${MAX_IPTV_SERVERS_POOL}).`,
          );
        }
        return;
      }

      if (origin === 'manual') {
        setHunterFeedback(
          `1/2: Havuzda olmayan ${uniqueCandidates.length} YENI aday hesabin uyelik durumu kontrol ediliyor...`,
        );
      }

      const quickChecked = await batchVerifyServers(uniqueCandidates, {
        probeStreams: false,
        concurrency: 5,
      });

      const apiActiveCandidates = quickChecked
        .filter((s) => s.kind === 'm3u' || Boolean(s.health?.active))
        .slice(0, 24);

      if (apiActiveCandidates.length === 0) {
        setIsHunting(false);
        setHunterFeedback(
          `Tarama tamamlandi: Son ${hunterMaxAgeDays} gunden ${uniqueCandidates.length} aday denendi fakat tamami suresi dolmus/kapali cikti${
            autoPausedStaleCount > 0
              ? ` (${autoPausedStaleCount} terk edilmis kaynak pasife alindi)`
              : ''
          }.`,
        );
        return;
      }

      const streamVerified = await batchVerifyServers(apiActiveCandidates, {
        probeStreams: true,
        concurrency: 3,
        onProgress: (done, total) => {
          if (origin === 'manual') {
            setHunterFeedback(
              `2/2: Gercek video akisi dogrulaniyor (${done}/${total} sunucu • 5 Canli + 5 VOD ornek)...`,
            );
          }
        },
      });

      const trulyPlayable = streamVerified.filter((s) =>
        isServerStreamVerifiedPlayable(s.health),
      );
      const lockedSkippedCount = apiActiveCandidates.length - trulyPlayable.length;

      if (trulyPlayable.length > 0) {
        mergeDiscoveredServers(trulyPlayable, !selectedServerId);
      }

      setIsHunting(false);
      setHunterFeedback(
        trulyPlayable.length > 0
          ? `✓ ${uniqueCandidates.length} guncel aday incelendi: Gercekten yayin acan ${trulyPlayable.length} sunucu havuza eklendi${
              lockedSkippedCount > 0
                ? ` (${lockedSkippedCount} yayin-kilitli sunucu elendi)`
                : ''
            }${
              autoPausedStaleCount > 0
                ? ` • ${autoPausedStaleCount} eski kaynak oto-pasife alindi`
                : ''
            }!`
          : `Tarama bitti: API'si acik ${apiActiveCandidates.length} sunucu bulundu fakat denenen canli/VOD yayinlarinin hicbiri video verisi vermedi (🔒 kilitli).`,
      );
    },
    [
      batchVerifyServers,
      hunterMaxAgeDays,
      hunterSources,
      mergeDiscoveredServers,
      persistAndSetHunterSources,
      selectedServerId,
    ],
  );

  async function handleDiscoverFreshSources() {
    if (isDiscoveringSources || isHunting) return;
    setIsDiscoveringSources(true);
    setHunterFeedback(
      `🌐 Son ${hunterMaxAgeDays} gunde guncellenen aktif GitHub M3U, Telegram, Rentry ve Pastebin kaynaklari canli araniyor...`,
    );

    const activeSeeds = hunterSources
      .filter((s) => s.enabled)
      .map((s) => s.rawTarget)
      .slice(0, 8);

    const discovered = await discoverFreshIptvHunterSources({
      maxAgeDays: hunterMaxAgeDays,
      seedTargets: activeSeeds,
    });

    setIsDiscoveringSources(false);

    if (!discovered.ok || discovered.sources.length === 0) {
      setHunterFeedback(
        discovered.error ||
          `Son ${hunterMaxAgeDays} gun kriterine uyan yeni acik kaynak bulunamadi. Suresini 30 Gun yapip tekrar deneyebilirsiniz.`,
      );
      return;
    }

    const existingLower = new Set(hunterSources.map((s) => s.rawTarget.trim().toLowerCase()));
    const addedSources: IptvHunterSource[] = [];

    for (const src of discovered.sources) {
      const key = src.rawTarget.trim().toLowerCase();
      if (existingLower.has(key)) continue;
      existingLower.add(key);
      addedSources.push({
        id: crypto.randomUUID(),
        label: src.label,
        rawTarget: src.rawTarget,
        enabled: true,
        latestPostAt: src.latestPostAtMs,
        lastFoundCount: src.candidateCount,
      });
    }

    if (addedSources.length === 0) {
      setHunterFeedback(
        `Kesfedilen ${discovered.sources.length} guncel kaynak zaten listenizde ekli; simdi aktif kaynaklar taraniyor...`,
      );
      void runHunterScanAll('manual');
      return;
    }

    const mergedPool = [...addedSources, ...hunterSources];
    persistAndSetHunterSources(mergedPool);
    setHunterFeedback(
      `✓ Son ${hunterMaxAgeDays} gunde aktif ${addedSources.length} yeni kaynak kesfedildi! Icindeki calisan sunucular simdi dogrulaniyor...`,
    );
    void runHunterScanAll('manual', mergedPool);
  }

  function handleCleanStaleHunterSources() {
    const cleaned = hunterSources.filter((s) => !s.autoDisabledReason && !s.lastError);
    const removedCount = hunterSources.length - cleaned.length;
    persistAndSetHunterSources(cleaned);
    if (removedCount > 0) {
      setHunterFeedback(`🧹 ${removedCount} adet eski / hatali kaynak listeden temizlendi.`);
    }
  }

  // Chrome Eklentisi v6 ("🚀 Panele & LG TV'ye Gonder") Kuyruk Dinleyicisi (Sifir Kopyala-Yapistir!)
  const drainExtensionStagedBatch = useCallback(async () => {
    if (isProcessingExtBatchRef.current) return;
    await pullAndStageExtensionIptvQueue();
    if (!hasStagedExtensionIptvBatch() || isProcessingExtBatchRef.current) return;

    isProcessingExtBatchRef.current = true;
    try {
      const batch = consumeStagedExtensionIptvBatch();
      let mergedHunterList: IptvHunterSource[] | null = null;

      if (batch.trackedSources.length > 0) {
        const curHunter = hunterLatestRef.current;
        const existingLower = new Set(curHunter.map((s) => s.rawTarget.trim().toLowerCase()));
        const newTracked: IptvHunterSource[] = [];
        for (const ts of batch.trackedSources) {
          if (existingLower.has(ts.rawTarget.toLowerCase())) continue;
          existingLower.add(ts.rawTarget.toLowerCase());
          newTracked.push({
            id: crypto.randomUUID(),
            label: ts.label,
            rawTarget: ts.rawTarget,
            enabled: true,
          });
        }
        if (newTracked.length > 0) {
          mergedHunterList = [...newTracked, ...curHunter];
          persistAndSetHunterSources(mergedHunterList);
        }
      }

      if (batch.servers.length > 0) {
        setLeftTab('pool');
        setIsAnalyzingPaste(true);
        await verifyAndIngestExternalCandidates(
          batch.servers,
          'Forum Eklentisi',
          (msg) => {
            setPasteFeedback(msg);
            setHunterFeedback(msg);
          },
        );
        setIsAnalyzingPaste(false);
      } else if (mergedHunterList) {
        setLeftTab('hunter');
        setHunterFeedback(
          '🧩 Forum bolumu Oto-Avci listesine eklendi; oturum cerezinizle konular taraniyor...',
        );
        void runHunterScanAll('manual', mergedHunterList);
      }
    } finally {
      isProcessingExtBatchRef.current = false;
    }
  }, [
    persistAndSetHunterSources,
    runHunterScanAll,
    setLeftTab,
    verifyAndIngestExternalCandidates,
  ]);

  useEffect(() => {
    void drainExtensionStagedBatch();

    const onStagedEvent = () => {
      void drainExtensionStagedBatch();
    };
    const onWindowMessage = (event: MessageEvent) => {
      if (event.source !== window) return;
      const data = event.data as { type?: string } | null;
      if (data?.type === 'IZLE_EXTENSION_IPTV_PUSH_AVAILABLE') {
        void drainExtensionStagedBatch();
      }
    };
    const onWindowFocus = () => {
      if (isHiddenRef.current) return;
      if (isChromeForumHunterAvailable()) {
        void drainExtensionStagedBatch();
      }
    };

    window.addEventListener('izle-staged-iptv-ready', onStagedEvent);
    window.addEventListener('izle-huhu-bridge-ready', onStagedEvent);
    window.addEventListener('message', onWindowMessage);
    window.addEventListener('focus', onWindowFocus);

    return () => {
      window.removeEventListener('izle-staged-iptv-ready', onStagedEvent);
      window.removeEventListener('izle-huhu-bridge-ready', onStagedEvent);
      window.removeEventListener('message', onWindowMessage);
      window.removeEventListener('focus', onWindowFocus);
    };
  }, [drainExtensionStagedBatch]);

  useEffect(() => {
    if (!autoHuntEnabled) return;
    const enabledCount = hunterSources.filter((s) => s.enabled).length;
    if (enabledCount === 0) return;
    const elapsed = Date.now() - getLastAutoHuntTimestamp();
    if (elapsed >= 30 * 60 * 1000) {
      void runHunterScanAll('auto');
    }
  }, [autoHuntEnabled, hunterSources, runHunterScanAll]);

  async function handleRetestSingleServer(srv: IptvServerEntry) {
    if (testingSingleServerId || isTestingPool) return;
    setTestingSingleServerId(srv.id);
    const [retested] = await batchVerifyServers([srv], { probeStreams: true, concurrency: 1 });
    if (retested) {
      persistAndSetServers((prev) =>
        prev.map((item) => (item.id === srv.id ? retested : item)),
      );
    }
    setTestingSingleServerId('');
  }

  async function handleRetestAllPool() {
    if (servers.length === 0 || isTestingPool) return;
    setIsTestingPool(true);
    setPoolStatusText(`Havuz yayin testi basladi (0/${servers.length})...`);
    const retested = await batchVerifyServers(servers, {
      probeStreams: true,
      concurrency: 3,
      onProgress: (done, total) => {
        setPoolStatusText(`Gercek yayin testi: ${done}/${total} sunucu...`);
      },
    });
    persistAndSetServers(() => retested);
    setIsTestingPool(false);
    const playable = retested.filter(
      (s) => s.kind === 'local-m3u' || isServerStreamVerifiedPlayable(s.health),
    ).length;
    const locked = retested.filter((s) => isServerConfirmedLocked(s.health)).length;
    setPoolStatusText(
      `✓ Test bitti: ${playable} sunucu yayin aciyor${
        locked > 0 ? ` • ${locked} sunucu yayin-kilitli (🔒 alta alindi)` : ''
      }.`,
    );
  }

  function handleCleanDeadAndLockedServers() {
    const remainingSet = new Set<string>();
    const remaining: IptvServerEntry[] = [];
    const deleted: IptvServerEntry[] = [];

    for (const s of servers) {
      const keep =
        s.pinned ||
        s.kind === 'local-m3u' ||
        (s.health?.active !== false && !isServerConfirmedLocked(s.health));
      if (keep) {
        remaining.push(s);
        remainingSet.add(s.id);
      } else {
        deleted.push(s);
      }
    }

    persistAndSetServers(() => remaining);
    if (selectedServerId && !remainingSet.has(selectedServerId)) {
      selectServerAndPersist(remaining[0] ?? null, true);
    }

    const evicted = evictDeletedServersFromFavorites(
      favoritesLatestRef.current,
      deleted,
      remaining,
    );
    if (evicted.changed) {
      persistAndSetFavorites(evicted.nextFavorites);
      if (evicted.orphanedFavorites.length > 0 && remaining.length > 0) {
        void rebindNeedingFavoritesInBackground(remaining);
      }
    }

    setPoolStatusText(
      evicted.changed
        ? 'Kapali sunucular temizlendi; etkilenen favoriler aktif sunuculara devredildi.'
        : 'Kapali ve yayin-kilitli (🔒) sunucular havuzdan temizlendi.',
    );
  }

  function handleTogglePinServer(serverId: string) {
    persistAndSetServers((prev) =>
      prev.map((s) => (s.id === serverId ? { ...s, pinned: !s.pinned } : s)),
    );
  }

  function handleDeleteServer(serverId: string) {
    const deletedTarget = servers.find((s) => s.id === serverId);
    const remaining = servers.filter((s) => s.id !== serverId);
    persistAndSetServers(() => remaining);
    if (selectedServerId === serverId) {
      selectServerAndPersist(remaining[0] ?? null, true);
    }

    if (deletedTarget) {
      const evicted = evictDeletedServersFromFavorites(
        favoritesLatestRef.current,
        [deletedTarget],
        remaining,
      );
      if (evicted.changed) {
        persistAndSetFavorites(evicted.nextFavorites);
        if (evicted.orphanedFavorites.length > 0 && remaining.length > 0) {
          void rebindNeedingFavoritesInBackground(remaining);
        }
        setPoolStatusText(
          'Sunucu silindi; favori kanallariniz silinmedi ve aktif sunuculara devredildi.',
        );
      }
    }
  }

  // 3. Secili Sunucu veya M3U Listesinin Klasorlerini Yukle
  //    (selectedServer nesne referansi yerine selectedServerKey kullanilir; boylece saglik testi
  //    veya oynaticidan geri donus sirasinda klasor/sunucu secimi ASLA sifirlanmaz!)
  useEffect(() => {
    const srv = selectedServerRef.current;
    if (!srv || !selectedServerKey || !contextKey) {
      setFolders([]);
      setSelectedFolderIdState('');
      setItems([]);
      setRawM3uItemsByFolder({});
      setRawM3uAllItems([]);
      setCatalogError('');
      return;
    }

    setCatalogError('');
    const forceNetwork = catalogRefreshNonce > 0;
    const savedFolderMap = loadIptvUiSession().selectedFolderByContext;

    if (isApiCatalogIptvServer(srv)) {
      const cachedFolders = !forceNetwork
        ? iptvRuntimeCache.foldersByContext.get(contextKey)
        : undefined;

      if (cachedFolders && cachedFolders.length > 0) {
        setFolders(cachedFolders);
        const orderedCached = sortIptvFoldersWithTrPriority(
          cachedFolders,
          loadIptvUiSession().prioritizeTrFolders,
        );
        setSelectedFolderIdState((prevId) => {
          const remembered = savedFolderMap[contextKey];
          if (remembered && cachedFolders.some((f) => f.id === remembered)) return remembered;
          if (prevId && cachedFolders.some((f) => f.id === prevId)) return prevId;
          return orderedCached[0]?.id ?? cachedFolders[0].id;
        });
        return;
      }

      let cancelled = false;
      setIsLoadingFolders(true);
      setFolders([]);
      setItems([]);

      void (async () => {
        const res = await fetchXtreamCategories(srv, browseKind);
        if (cancelled) return;
        setIsLoadingFolders(false);
        if (!res.ok) {
          setCatalogError(res.error || 'Sunucu klasorleri alinamadi.');
          return;
        }
        const tagged = sortIptvFoldersWithTrPriority(res.categories, false);
        iptvRuntimeCache.foldersByContext.set(contextKey, tagged);
        setFolders(tagged);

        const curSess = loadIptvUiSession();
        const orderedForDefault = sortIptvFoldersWithTrPriority(
          tagged,
          curSess.prioritizeTrFolders,
        );
        const remembered = curSess.selectedFolderByContext[contextKey];
        const targetFolder =
          remembered && tagged.some((f) => f.id === remembered)
            ? remembered
            : orderedForDefault[0]?.id ?? tagged[0]?.id ?? '';
        setSelectedFolderIdState(targetFolder);
      })();

      return () => {
        cancelled = true;
      };
    }

    // Ham / Uzak M3U Sunucusu
    const cachedM3u = !forceNetwork
      ? iptvRuntimeCache.parsedM3uByServerKey.get(selectedServerKey)
      : undefined;

    if (cachedM3u) {
      setFolders(cachedM3u.folders);
      setRawM3uItemsByFolder(cachedM3u.itemsByFolder);
      setRawM3uAllItems(cachedM3u.allItems);
      const orderedCachedM3u = sortIptvFoldersWithTrPriority(
        cachedM3u.folders,
        loadIptvUiSession().prioritizeTrFolders,
      );
      setSelectedFolderIdState((prevId) => {
        const remembered = savedFolderMap[contextKey];
        if (
          remembered === '__all__' ||
          (remembered && cachedM3u.folders.some((f) => f.id === remembered))
        ) {
          return remembered;
        }
        if (
          prevId === '__all__' ||
          (prevId && cachedM3u.folders.some((f) => f.id === prevId))
        ) {
          return prevId;
        }
        return orderedCachedM3u[0]?.id ?? cachedM3u.folders[0]?.id ?? '';
      });
      return;
    }

    let cancelled = false;
    setIsLoadingFolders(true);
    setFolders([]);
    setItems([]);

    void (async () => {
      let rawContent = srv.localM3uContent || '';
      if (!rawContent && srv.m3uUrl) {
        const remote = await fetchRemoteRawM3uText(srv.m3uUrl);
        if (cancelled) return;
        if (!remote.ok) {
          setIsLoadingFolders(false);
          setCatalogError(remote.error || 'M3U listesi indirilemedi.');
          return;
        }
        rawContent = remote.content;
      }
      if (cancelled) return;
      const parsed = parseRawM3uToFoldersAndItems(rawContent);
      iptvRuntimeCache.parsedM3uByServerKey.set(selectedServerKey, parsed);
      setIsLoadingFolders(false);
      setFolders(parsed.folders);
      setRawM3uItemsByFolder(parsed.itemsByFolder);
      setRawM3uAllItems(parsed.allItems);

      const curSess = loadIptvUiSession();
      const orderedM3uDefault = sortIptvFoldersWithTrPriority(
        parsed.folders,
        curSess.prioritizeTrFolders,
      );
      const remembered = curSess.selectedFolderByContext[contextKey];
      const targetFolder =
        remembered === '__all__' ||
        (remembered && parsed.folders.some((f) => f.id === remembered))
          ? remembered
          : orderedM3uDefault[0]?.id ?? parsed.folders[0]?.id ?? '';
      setSelectedFolderIdState(targetFolder);
    })();

    return () => {
      cancelled = true;
    };
  }, [browseKind, catalogRefreshNonce, contextKey, selectedServerKey]);

  // 4. Secili Klasordeki Icerikleri Yukle (Bellek Onbellegi + Sunucu Sayfalama Meta Destekli)
  useEffect(() => {
    const srv = selectedServerRef.current;
    if (!srv || !selectedServerKey || !selectedFolderId || !contextKey) {
      setItems([]);
      setFolderPagination(null);
      return;
    }

    if (!isApiCatalogIptvServer(srv)) {
      setFolderPagination(null);
      if (selectedFolderId === '__all__') {
        setItems(rawM3uAllItems);
      } else {
        setItems(rawM3uItemsByFolder[selectedFolderId] ?? []);
      }
      return;
    }

    const itemCacheKey = `${contextKey}::${selectedFolderId}`;
    const forceNetwork = catalogRefreshNonce > 0;
    const cachedItems = !forceNetwork
      ? iptvRuntimeCache.itemsByContextFolder.get(itemCacheKey)
      : undefined;
    const cachedPag = !forceNetwork
      ? iptvRuntimeCache.paginationByContextFolder.get(itemCacheKey)
      : undefined;

    if (cachedItems) {
      setItems(cachedItems);
      setFolderPagination(cachedPag ?? null);
      return;
    }

    let cancelled = false;
    setIsLoadingItems(true);
    setFolderPagination(null);
    setCatalogError('');

    void (async () => {
      const res = await fetchXtreamCategoryItems(srv, browseKind, selectedFolderId);
      if (cancelled) return;
      setIsLoadingItems(false);
      if (!res.ok) {
        setCatalogError(res.error || 'Klasor icerikleri okunamadi.');
        setItems([]);
        setFolderPagination(null);
        return;
      }

      const uniqueFirstBatch = deduplicateCatalogItems([], res.items, 0);
      const pagMeta: IptvFolderPaginationMeta = {
        totalAvailable: Math.max(res.totalAvailable, uniqueFirstBatch.length),
        hasMoreOnServer: res.hasMore && uniqueFirstBatch.length > 0,
        nextOffset: res.nextOffset,
        nextPortalPage: res.nextPortalPage,
      };

      if (iptvRuntimeCache.itemsByContextFolder.size > 45) {
        const oldestKey = iptvRuntimeCache.itemsByContextFolder.keys().next().value;
        if (oldestKey) {
          iptvRuntimeCache.itemsByContextFolder.delete(oldestKey);
          iptvRuntimeCache.paginationByContextFolder.delete(oldestKey);
        }
      }
      iptvRuntimeCache.itemsByContextFolder.set(itemCacheKey, uniqueFirstBatch);
      iptvRuntimeCache.paginationByContextFolder.set(itemCacheKey, pagMeta);
      setItems(uniqueFirstBatch);
      setFolderPagination(pagMeta);
    })();

    return () => {
      cancelled = true;
    };
  }, [
    browseKind,
    catalogRefreshNonce,
    contextKey,
    rawM3uAllItems,
    rawM3uItemsByFolder,
    selectedFolderId,
    selectedServerKey,
  ]);

  const poolKindCounts = useMemo(() => {
    let xtream = 0;
    let portal = 0;
    let m3u = 0;
    for (const s of servers) {
      if (
        hideDeadServers &&
        s.id !== selectedServerId &&
        !s.pinned &&
        s.kind !== 'local-m3u' &&
        (s.health?.active === false || isServerConfirmedLocked(s.health))
      ) {
        continue;
      }
      if (s.kind === 'xtream') xtream += 1;
      else if (s.kind === 'portal') portal += 1;
      else m3u += 1;
    }
    return { all: xtream + portal + m3u, xtream, portal, m3u };
  }, [hideDeadServers, selectedServerId, servers]);

  const visibleServersInPool = useMemo(() => {
    const q = normalizeSearchText(poolSearchQuery);
    return servers.filter((s) => {
      if (
        hideDeadServers &&
        s.id !== selectedServerId &&
        !s.pinned &&
        s.kind !== 'local-m3u' &&
        (s.health?.active === false || isServerConfirmedLocked(s.health))
      ) {
        return false;
      }
      if (poolKindFilter === 'xtream' && s.kind !== 'xtream') return false;
      if (poolKindFilter === 'portal' && s.kind !== 'portal') return false;
      if (poolKindFilter === 'm3u' && s.kind !== 'm3u' && s.kind !== 'local-m3u') return false;

      if (q) {
        const hay = normalizeSearchText(
          `${s.name} ${s.host || ''} ${s.username || ''} ${s.portalUrl || ''} ${s.m3uUrl || ''} ${
            s.sourceLabel || ''
          }`,
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [hideDeadServers, poolKindFilter, poolSearchQuery, selectedServerId, servers]);

  useEffect(() => {
    setPoolRenderLimit(POOL_SIDEBAR_RENDER_BATCH);
  }, [hideDeadServers, poolKindFilter, poolSearchQuery, poolSortMode]);

  const fullOrderedPoolSections = useMemo(
    () => organizeIptvServerPool(visibleServersInPool, poolSortMode),
    [poolSortMode, visibleServersInPool],
  );

  const totalVisiblePoolCount = useMemo(
    () => fullOrderedPoolSections.reduce((acc, sec) => acc + sec.servers.length, 0),
    [fullOrderedPoolSections],
  );

  const effectivePoolRenderLimit = useMemo(() => {
    if (!selectedServerId || totalVisiblePoolCount <= poolRenderLimit) return poolRenderLimit;
    let flatIdx = 0;
    for (const sec of fullOrderedPoolSections) {
      for (const srv of sec.servers) {
        if (srv.id === selectedServerId && flatIdx >= poolRenderLimit) {
          return (
            Math.ceil((flatIdx + 1) / POOL_SIDEBAR_RENDER_BATCH) * POOL_SIDEBAR_RENDER_BATCH
          );
        }
        flatIdx += 1;
      }
    }
    return poolRenderLimit;
  }, [fullOrderedPoolSections, poolRenderLimit, selectedServerId, totalVisiblePoolCount]);

  const organizedPoolSections = useMemo(() => {
    if (totalVisiblePoolCount <= effectivePoolRenderLimit) {
      return fullOrderedPoolSections;
    }
    let budget = effectivePoolRenderLimit;
    const slicedSections: typeof fullOrderedPoolSections = [];
    for (const sec of fullOrderedPoolSections) {
      if (budget <= 0) break;
      const taken = sec.servers.slice(0, budget);
      budget -= taken.length;
      if (taken.length > 0) {
        slicedSections.push({
          ...sec,
          servers: taken,
        });
      }
    }
    return slicedSections;
  }, [effectivePoolRenderLimit, fullOrderedPoolSections, totalVisiblePoolCount]);

  const flatVisiblePoolServers = useMemo(
    () => organizedPoolSections.flatMap((sec) => sec.servers),
    [organizedPoolSections],
  );

  const hasDeadOrLockedInPool = useMemo(
    () =>
      servers.some(
        (s) =>
          !s.pinned &&
          s.kind !== 'local-m3u' &&
          (s.health?.active === false || isServerConfirmedLocked(s.health)),
      ),
    [servers],
  );

  const visibleFolders = useMemo(() => {
    const ordered = sortIptvFoldersWithTrPriority(folders, prioritizeTrFolders);
    const safeOrdered = isSecretSessionUnlocked
      ? ordered
      : ordered.filter((f) => !isExplicitAdultFolderName(f.name));
    const q = normalizeSearchText(folderSearch);
    if (!q) return safeOrdered;
    return safeOrdered.filter((f) => normalizeSearchText(f.name).includes(q));
  }, [folderSearch, folders, isSecretSessionUnlocked, prioritizeTrFolders]);

  // Eger secili sunucunun ilk klasoru +18 klasoruyse ve Gizli Mod kapaliysa otomatik olarak ilk normal klasore gec:
  useEffect(() => {
    if (isSecretSessionUnlocked || !selectedFolderId || selectedFolderId === '__all__') return;
    const currentFolder = folders.find((f) => f.id === selectedFolderId);
    if (currentFolder && isExplicitAdultFolderName(currentFolder.name)) {
      const firstSafe = visibleFolders[0];
      setSelectedFolderIdState(firstSafe ? firstSafe.id : '');
    }
  }, [folders, isSecretSessionUnlocked, selectedFolderId, visibleFolders]);

  useEffect(() => {
    if (items.length === 0 || favoritesLatestRef.current.length === 0) return;
    const absorbed = absorbCatalogItemsIntoFavorites(
      favoritesLatestRef.current,
      items,
      selectedServerRef.current ?? null,
      serversLatestRef.current,
    );
    if (absorbed.changed) {
      persistAndSetFavorites(absorbed.nextFavorites);
    }
  }, [items, persistAndSetFavorites]);

  useEffect(() => {
    if (isGlobalSearching || globalRawResults.length === 0 || favoritesLatestRef.current.length === 0) {
      return;
    }
    const absorbed = absorbCatalogItemsIntoFavorites(
      favoritesLatestRef.current,
      globalRawResults,
      selectedServerRef.current ?? null,
      serversLatestRef.current,
    );
    if (absorbed.changed) {
      persistAndSetFavorites(absorbed.nextFavorites);
    }
  }, [globalRawResults, isGlobalSearching, persistAndSetFavorites]);

  const folderFavMatchCount = useMemo(() => {
    if (favoriteByLookupKeyMap.size === 0) return 0;
    const pool =
      selectedServer && !isApiCatalogIptvServer(selectedServer) && rawM3uAllItems.length > 0
        ? rawM3uAllItems
        : items;
    let count = 0;
    for (const it of pool) {
      if (findMatchingFavoriteForCatalogItem(it)) count += 1;
    }
    return count;
  }, [favoriteByLookupKeyMap.size, findMatchingFavoriteForCatalogItem, items, rawM3uAllItems, selectedServer]);

  const visibleItems = useMemo(() => {
    const q = normalizeSearchText(itemSearch);
    const useFullM3uPool =
      (Boolean(q) || onlyShowFavItems) &&
      selectedServer &&
      !isApiCatalogIptvServer(selectedServer) &&
      rawM3uAllItems.length > 0;
    const rawPool = useFullM3uPool ? rawM3uAllItems : items;
    const basePool = isSecretSessionUnlocked
      ? rawPool
      : rawPool.filter((item) => !isExplicitAdultCatalogItem(item));

    let working = q
      ? basePool.filter((item) => normalizeSearchText(item.name).includes(q))
      : basePool;

    if (onlyShowFavItems) {
      working = working.filter((item) => Boolean(findMatchingFavoriteForCatalogItem(item)));
    }

    if (isSecretSessionUnlocked && onlyShowNightBadgedVods && !isCurrentFolderExplicitAdult) {
      working = working.filter((item) => Boolean(readNightBadgeForCatalogItem(item)));
    }

    const sorted = sortIptvItemsPreservingBatches(working, prioritizeTrFolders);
    const capped =
      q || onlyShowFavItems || onlyShowNightBadgedVods ? sorted.slice(0, 8000) : sorted;

    if (!prioritizeFavItems || onlyShowFavItems || favoriteByLookupKeyMap.size === 0) {
      return capped;
    }

    const favFirst: IptvCatalogItem[] = [];
    const restItems: IptvCatalogItem[] = [];
    for (const item of capped) {
      if (findMatchingFavoriteForCatalogItem(item)) {
        favFirst.push(item);
      } else {
        restItems.push(item);
      }
    }
    return favFirst.length > 0 ? [...favFirst, ...restItems] : capped;
  }, [
    favoriteByLookupKeyMap.size,
    findMatchingFavoriteForCatalogItem,
    isSecretSessionUnlocked,
    itemSearch,
    items,
    onlyShowFavItems,
    isCurrentFolderExplicitAdult,
    onlyShowNightBadgedVods,
    prioritizeFavItems,
    prioritizeTrFolders,
    readNightBadgeForCatalogItem,
    rawM3uAllItems,
    selectedServer,
  ]);

  const sortedGlobalResults = useMemo(
    () =>
      sortGlobalSearchResultsWithTrPriority(
        globalRawResults,
        globalSubmittedQuery,
        serversByIdMap,
        prioritizeTrFolders,
      ),
    [globalRawResults, globalSubmittedQuery, prioritizeTrFolders, serversByIdMap],
  );

  const globalKindCounts = useMemo(() => {
    let live = 0;
    let vod = 0;
    let series = 0;
    for (const it of sortedGlobalResults) {
      if (it.serverId && globalServerFilterId !== 'all' && it.serverId !== globalServerFilterId) {
        continue;
      }
      if (it.kind === 'live') live += 1;
      else if (it.kind === 'vod') vod += 1;
      else if (it.kind === 'series') series += 1;
    }
    return { all: live + vod + series, live, vod, series };
  }, [globalServerFilterId, sortedGlobalResults]);

  const globalServerBreakdown = useMemo(() => {
    const counts = new Map<string, { id: string; name: string; count: number; trCount: number }>();
    for (const it of sortedGlobalResults) {
      if (globalKindFilter !== 'all' && it.kind !== globalKindFilter) continue;
      if (!it.serverId) continue;
      const existing = counts.get(it.serverId);
      const isTr = isTurkishPriorityItem(it);
      if (existing) {
        existing.count += 1;
        if (isTr) existing.trCount += 1;
      } else {
        counts.set(it.serverId, {
          id: it.serverId,
          name: it.serverName || 'Sunucu',
          count: 1,
          trCount: isTr ? 1 : 0,
        });
      }
    }
    return Array.from(counts.values()).sort((a, b) =>
      b.trCount !== a.trCount ? b.trCount - a.trCount : b.count - a.count,
    );
  }, [globalKindFilter, sortedGlobalResults]);

  const visibleGlobalResults = useMemo(() => {
    const filtered = sortedGlobalResults
      .filter((it) => {
        if (!isSecretSessionUnlocked && isExplicitAdultCatalogItem(it)) return false;
        if (globalKindFilter !== 'all' && it.kind !== globalKindFilter) return false;
        if (globalServerFilterId !== 'all' && it.serverId !== globalServerFilterId) return false;
        return true;
      })
      .slice(0, 8000);

    if (!prioritizeFavItems || favoriteByLookupKeyMap.size === 0) {
      return filtered;
    }

    const favFirst: IptvCatalogItem[] = [];
    const restItems: IptvCatalogItem[] = [];
    for (const it of filtered) {
      if (findMatchingFavoriteForCatalogItem(it)) {
        favFirst.push(it);
      } else {
        restItems.push(it);
      }
    }
    return favFirst.length > 0 ? [...favFirst, ...restItems] : filtered;
  }, [
    favoriteByLookupKeyMap.size,
    findMatchingFavoriteForCatalogItem,
    globalKindFilter,
    globalServerFilterId,
    isSecretSessionUnlocked,
    prioritizeFavItems,
    sortedGlobalResults,
  ]);

  const activeViewKey = useMemo(
    () =>
      buildIptvRenderViewKey({
        isGlobalSearchActive,
        globalSubmittedQuery,
        globalKindFilter,
        globalServerFilterId,
        contextKey,
        selectedFolderId,
        itemSearch,
        onlyShowFavItems,
        onlyShowNightBadgedVods: isSecretSessionUnlocked && onlyShowNightBadgedVods,
      }),
    [
      contextKey,
      globalKindFilter,
      globalServerFilterId,
      globalSubmittedQuery,
      isGlobalSearchActive,
      isSecretSessionUnlocked,
      itemSearch,
      onlyShowFavItems,
      onlyShowNightBadgedVods,
      selectedFolderId,
    ],
  );

  const updateRenderLimitAndPersist = useCallback(
    (updater: number | ((prev: number) => number)) => {
      setRenderLimit((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        iptvRuntimeCache.renderLimitByViewKey.set(activeViewKey, next);
        return next;
      });
    },
    [activeViewKey],
  );

  // YALNIZCA kullanici baska bir klasore, sekmeye veya aramaya gectiginde o gorunumun kayitli
  // renderLimit degerini yukle; filmden geri donuste (ayni activeViewKey) acilmis kart sayisini KORU!
  useEffect(() => {
    if (prevViewKeyRef.current === activeViewKey) return;
    prevViewKeyRef.current = activeViewKey;
    const savedLimit =
      iptvRuntimeCache.renderLimitByViewKey.get(activeViewKey) ?? TV_PAGE_RENDER_BATCH;
    setRenderLimit(savedLimit);
    setFocusedCardIndex(-1);
  }, [activeViewKey]);

  const handleLoadMoreGlobalItems = useCallback(() => {
    const anchorY = readHubScrollTop();
    updateRenderLimitAndPersist((prev) => prev + TV_PAGE_RENDER_BATCH);
    if (anchorY > 0) {
      window.requestAnimationFrame(() => {
        if (readHubScrollTop() < anchorY - 40) {
          applyHubScrollTop(anchorY, false);
        }
      });
    }
  }, [applyHubScrollTop, readHubScrollTop, updateRenderLimitAndPersist]);

  const handleLoadMoreFolderItems = useCallback(async () => {
    if (isLoadingMoreItems) return;
    const anchorY = readHubScrollTop();
    const nextLimit = renderLimit + TV_PAGE_RENDER_BATCH;
    const isSearchingInFolder = Boolean(itemSearch.trim());

    const preserveScrollPosition = () => {
      if (anchorY > 0) {
        window.requestAnimationFrame(() => {
          if (readHubScrollTop() < anchorY - 40) {
            applyHubScrollTop(anchorY, false);
          }
        });
      }
    };

    // Bellekte hazir bekleyen yeterli kart varsa dogrudan pencereyi +60 genislet
    if (
      visibleItems.length >= nextLimit ||
      isSearchingInFolder ||
      !folderPagination?.hasMoreOnServer ||
      !selectedServer ||
      !isApiCatalogIptvServer(selectedServer)
    ) {
      updateRenderLimitAndPersist(nextLimit);
      preserveScrollPosition();
      // Eger bellekteki kalan kart 60'tan azsa VE sunucuda devam sayfasi varsa arka planda yeni paketi de cek!
      if (
        visibleItems.length >= nextLimit ||
        isSearchingInFolder ||
        !folderPagination?.hasMoreOnServer ||
        !selectedServer ||
        !isApiCatalogIptvServer(selectedServer)
      ) {
        return;
      }
    }

    if (!selectedServer || !contextKey || !selectedFolderId || !folderPagination) return;

    setIsLoadingMoreItems(true);
    const res = await fetchXtreamCategoryItems(selectedServer, browseKind, selectedFolderId, {
      offset: folderPagination.nextOffset,
      limit: 600,
      startPage: folderPagination.nextPortalPage ?? undefined,
      pages: 8,
    });
    setIsLoadingMoreItems(false);

    const itemCacheKey = `${contextKey}::${selectedFolderId}`;

    if (!res.ok) {
      setCatalogError(res.error || 'Devam sayfasi yuklenemedi.');
      preserveScrollPosition();
      return;
    }

    const currentMaxBatch = items.reduce((mx, it) => Math.max(mx, it.pageBatch ?? 0), 0);
    const uniqueNew = deduplicateCatalogItems(items, res.items, currentMaxBatch + 1);

    if (uniqueNew.length === 0) {
      // Sunucu basa sardi (ayni filmleri dondurdu) veya gercek son sayfaya ulasildi -> tekrari engelle ve kapat!
      const doneMeta: IptvFolderPaginationMeta = {
        totalAvailable: items.length,
        hasMoreOnServer: false,
        nextOffset: folderPagination.nextOffset,
        nextPortalPage: null,
      };
      iptvRuntimeCache.paginationByContextFolder.set(itemCacheKey, doneMeta);
      setFolderPagination(doneMeta);
      updateRenderLimitAndPersist(Math.max(renderLimit, items.length));
      preserveScrollPosition();
      return;
    }

    const mergedItems = [...items, ...uniqueNew];
    const nextMeta: IptvFolderPaginationMeta = {
      totalAvailable: res.hasMore
        ? Math.max(res.totalAvailable, mergedItems.length)
        : mergedItems.length,
      hasMoreOnServer: res.hasMore,
      nextOffset: res.nextOffset,
      nextPortalPage: res.nextPortalPage,
    };

    iptvRuntimeCache.itemsByContextFolder.set(itemCacheKey, mergedItems);
    iptvRuntimeCache.paginationByContextFolder.set(itemCacheKey, nextMeta);
    setItems(mergedItems);
    setFolderPagination(nextMeta);
    updateRenderLimitAndPersist(nextLimit);
    preserveScrollPosition();
  }, [
    browseKind,
    contextKey,
    applyHubScrollTop,
    folderPagination,
    isLoadingMoreItems,
    itemSearch,
    readHubScrollTop,
    items,
    renderLimit,
    selectedFolderId,
    selectedServer,
    updateRenderLimitAndPersist,
    visibleItems.length,
  ]);

  const activeFullGridList = isGlobalSearchActive ? visibleGlobalResults : visibleItems;
  const renderedGlobalResults = useMemo(
    () => visibleGlobalResults.slice(0, renderLimit),
    [renderLimit, visibleGlobalResults],
  );
  const renderedFolderItems = useMemo(
    () => visibleItems.slice(0, renderLimit),
    [renderLimit, visibleItems],
  );
  const activeRenderedList = isGlobalSearchActive ? renderedGlobalResults : renderedFolderItems;

  const folderNightBadgeMatchCount = useMemo(() => {
    if (!isSecretSessionUnlocked || (browseKind !== 'vod' && browseKind !== 'series')) {
      return 0;
    }
    let cnt = 0;
    for (const it of items) {
      if (readNightBadgeForCatalogItem(it)) cnt += 1;
    }
    return cnt;
  }, [browseKind, isSecretSessionUnlocked, items, readNightBadgeForCatalogItem]);

  // Eger klasor daha once eski 600 limitiyle onbellege alinmissa klasor basina TEK BIR KEZ
  // sessizce (alt butonu hic titretmeden ve sonsuz donguye girmeden!) 7500'e tamamla:
  useEffect(() => {
    if (
      !isSecretSessionUnlocked ||
      isCurrentFolderExplicitAdult ||
      isHidden ||
      isGlobalSearchActive ||
      isLoadingItems ||
      isAutoExpandingFolderRef.current ||
      (browseKind !== 'vod' && browseKind !== 'series')
    ) {
      return;
    }
    const srv = selectedServerRef.current;
    if (
      !srv ||
      !isApiCatalogIptvServer(srv) ||
      !selectedFolderId ||
      !contextKey ||
      !folderPagination?.hasMoreOnServer ||
      items.length >= 7500
    ) {
      return;
    }

    const itemCacheKey = `${contextKey}::${selectedFolderId}`;
    if (autoExpandedFolderKeysRef.current.has(itemCacheKey)) {
      return;
    }
    autoExpandedFolderKeysRef.current.add(itemCacheKey);
    isAutoExpandingFolderRef.current = true;

    const baseItemsSnap = items;
    const pagSnap = folderPagination;

    void (async () => {
      try {
        const res =
          srv.kind === 'portal'
            ? await fetchXtreamCategoryItems(srv, browseKind, selectedFolderId, {
                startPage: pagSnap.nextPortalPage ?? 9,
                pages: 16,
              })
            : await fetchXtreamCategoryItems(srv, browseKind, selectedFolderId, {
                offset: pagSnap.nextOffset,
                limit: Math.max(1500, 7500 - baseItemsSnap.length),
              });
        if (!res.ok) return;

        const currentMaxBatch = baseItemsSnap.reduce(
          (mx, it) => Math.max(mx, it.pageBatch ?? 0),
          0,
        );
        const uniqueNew = deduplicateCatalogItems(baseItemsSnap, res.items, currentMaxBatch + 1);
        const mergedItems = uniqueNew.length > 0 ? [...baseItemsSnap, ...uniqueNew] : baseItemsSnap;
        const nextMeta: IptvFolderPaginationMeta = {
          totalAvailable:
            uniqueNew.length > 0 && res.hasMore
              ? Math.max(res.totalAvailable, mergedItems.length)
              : mergedItems.length,
          hasMoreOnServer: uniqueNew.length > 0 && res.hasMore,
          nextOffset: res.nextOffset,
          nextPortalPage: uniqueNew.length > 0 ? res.nextPortalPage : null,
        };
        iptvRuntimeCache.itemsByContextFolder.set(itemCacheKey, mergedItems);
        iptvRuntimeCache.paginationByContextFolder.set(itemCacheKey, nextMeta);
        if (`${selectedServerRef.current ? buildIptvServerKey(selectedServerRef.current) : ''}::${browseKind}::${selectedFolderId}` === itemCacheKey) {
          setItems(mergedItems);
          setFolderPagination(nextMeta);
        }
      } finally {
        isAutoExpandingFolderRef.current = false;
      }
    })();
  }, [
    browseKind,
    contextKey,
    folderPagination,
    isCurrentFolderExplicitAdult,
    isGlobalSearchActive,
    isHidden,
    isLoadingItems,
    isSecretSessionUnlocked,
    items,
    selectedFolderId,
  ]);

  useEffect(() => {
    if (!isSecretSessionUnlocked || isHidden) return;
    if (!isGlobalSearchActive && isCurrentFolderExplicitAdult) {
      setNightScanProgress(null);
      return;
    }

    const fullFolderSource = isGlobalSearchActive ? sortedGlobalResults : items;
    if (activeRenderedList.length === 0 && fullFolderSource.length === 0) return;

    const combinedScanQueue = [
      ...activeRenderedList,
      ...fullFolderSource.slice(0, 7500),
    ];

    const pendingMap = new Map<string, VodNightBatchCandidate>();
    for (const item of combinedScanQueue) {
      if (item.kind !== 'vod' && item.kind !== 'series') continue;
      if (!item.name || isFakeSeparatorItemTitle(item.name)) continue;
      if (isExplicitAdultCatalogItem(item)) continue;

      const memStatus = lookupVodNightMemoryStatus({
        kind: item.kind,
        name: item.name,
        year: item.year,
        tmdbId: item.tmdbId,
      });
      if (memStatus !== undefined) continue;

      const lKey = buildVodNightLookupKey({
        kind: item.kind,
        name: item.name,
        year: item.year,
        tmdbId: item.tmdbId,
      });
      if (inFlightNightKeysRef.current.has(lKey)) continue;
      const activeFolderNameForScan =
        !isGlobalSearchActive && selectedFolderId && selectedFolderId !== '__all__'
          ? folders.find((f) => f.id === selectedFolderId)?.name || ''
          : '';
      if (!pendingMap.has(lKey)) {
        pendingMap.set(lKey, {
          lookupKey: lKey,
          title: item.name,
          year: item.year,
          kind: item.kind,
          tmdbId: item.tmdbId,
          poster: item.poster,
          group: item.group || activeFolderNameForScan,
          plot: item.plot,
          cast: item.cast,
          director: item.director,
          isAdult: item.isAdult,
        });
      }
    }

    const pendingList = Array.from(pendingMap.values());
    if (pendingList.length === 0) {
      setNightScanProgress(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        const CHUNK_SIZE = 14;
        const chunks: VodNightBatchCandidate[][] = [];
        for (let i = 0; i < pendingList.length; i += CHUNK_SIZE) {
          chunks.push(pendingList.slice(i, i + CHUNK_SIZE));
        }

        let completedItems = 0;
        let learnedPositiveTotal = 0;
        let chunkCursor = 0;
        setNightScanProgress({ done: 0, total: pendingList.length });

        const processOneChunk = async (rawChunk: VodNightBatchCandidate[]) => {
          const chunk = rawChunk.filter(
            (c) =>
              !secretVodRuntimeCache.nightBadgesByKey.has(c.lookupKey) &&
              !inFlightNightKeysRef.current.has(c.lookupKey),
          );
          if (chunk.length > 0) {
            for (const c of chunk) {
              inFlightNightKeysRef.current.add(c.lookupKey);
            }
            try {
              const batchRes = await fetchVodNightBadgesBatchClient(chunk);
              learnedPositiveTotal += batchRes.learnedPositiveCount;
            } finally {
              for (const c of chunk) {
                inFlightNightKeysRef.current.delete(c.lookupKey);
              }
            }
          }
          completedItems = Math.min(pendingList.length, completedItems + rawChunk.length);
          if (!cancelled && secretVodRuntimeCache.isUnlocked) {
            setNightBadgeVersion((v) => v + 1);
            setNightScanProgress({ done: completedItems, total: pendingList.length });
          }
        };

        // 1. Ilk paketi (ekranda gorunen kartlar) hemen tek basina coz ki posterler ~1 sn'de etiketlensin!
        if (chunks.length > 0 && !cancelled && secretVodRuntimeCache.isUnlocked && !isHiddenRef.current) {
          chunkCursor = 1;
          await processOneChunk(chunks[0]);
        }

        // 2. 5000+ filmlik buyuk kategorilerin geri kalanini 2 paralel isciyle hizla erit:
        const runParallelWorker = async () => {
          while (!cancelled && secretVodRuntimeCache.isUnlocked && !isHiddenRef.current && chunkCursor < chunks.length) {
            const idx = chunkCursor;
            chunkCursor += 1;
            await processOneChunk(chunks[idx]);
          }
        };

        if (chunkCursor < chunks.length) {
          await Promise.all([runParallelWorker(), runParallelWorker()]);
        }

        if (!cancelled) {
          setNightScanProgress(null);
          if (learnedPositiveTotal > 0) {
            scheduleCloudVaultPush();
          }
          // Gecici 6.6s sinirina veya TMDB 429'a takilip yanitsiz kalan tek-tuk film varsa 1.5 sn sonra tamamla:
          const stillUnresolved = pendingList.some(
            (c) =>
              !secretVodRuntimeCache.nightBadgesByKey.has(c.lookupKey) &&
              lookupVodNightMemoryStatus({
                kind: c.kind,
                name: c.title,
                year: c.year,
                tmdbId: c.tmdbId,
              }) === undefined,
          );
          if (stillUnresolved && secretVodRuntimeCache.isUnlocked && !isHiddenRef.current) {
            window.setTimeout(() => {
              if (!cancelled && secretVodRuntimeCache.isUnlocked) {
                setNightRetryNonce((n) => n + 1);
              }
            }, 1400);
          }
        }
      })();
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    activeRenderedList,
    folders,
    isCurrentFolderExplicitAdult,
    isGlobalSearchActive,
    isHidden,
    isSecretSessionUnlocked,
    items,
    nightRetryNonce,
    scheduleCloudVaultPush,
    selectedFolderId,
    sortedGlobalResults,
  ]);

  const isCompactLiveGridActive = isGlobalSearchActive
    ? globalKindFilter === 'live' ||
      (renderedGlobalResults.length > 0 &&
        renderedGlobalResults.every((it) => it.kind === 'live'))
    : browseKind === 'live' && isApiCatalogIptvServer(selectedServer);

  const seriesSeasonsMap = useMemo(() => {
    const map = new Map<number, IptvSeriesEpisode[]>();
    for (const ep of seriesEpisodes) {
      const arr = map.get(ep.season) ?? [];
      arr.push(ep);
      map.set(ep.season, arr);
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [seriesEpisodes]);

  const activeSeasonEpisodes = useMemo(() => {
    if (seriesSeasonsMap.length === 0) return [];
    return (
      seriesSeasonsMap.find(([sNum]) => sNum === selectedSeason)?.[1] ?? seriesSeasonsMap[0][1]
    );
  }, [selectedSeason, seriesSeasonsMap]);

  useEffect(() => {
    setFocusedEpisodeIndex(0);
  }, [activeSeriesCard?.id, selectedSeason]);

  function snapshotScrollAndItemBeforePlay(itemId: string) {
    if (!isHiddenRef.current && typeof window !== 'undefined') {
      iptvRuntimeCache.windowScrollY = readHubScrollTop();
    }
    iptvRuntimeCache.poolScrollTop = poolScrollRef.current?.scrollTop ?? 0;
    iptvRuntimeCache.renderLimitByViewKey.set(activeViewKey, renderLimit);
    iptvRuntimeCache.lastPlayedItemId = itemId;
    freezeScrollCaptureUntilRef.current = Date.now() + 1400;
    isHiddenRef.current = true;
    setLastPlayedItemId(itemId);
    if (selectedServer) {
      saveIptvUiSession({
        selectedServerId: selectedServer.id,
        selectedServerKey: buildIptvServerKey(selectedServer),
        browseKind,
        ...(contextKey && selectedFolderId
          ? { selectedFolderByContext: { [contextKey]: selectedFolderId } }
          : {}),
      });
    }
  }

  const launchSeriesEpisodeWithQueue = useCallback(
    (targetEp: IptvSeriesEpisode, seriesCard: IptvCatalogItem, allEpisodes: IptvSeriesEpisode[]) => {
      const urls = prepareIptvStreamUrlsForPlayer(targetEp.streamUrl);
      if (urls.length === 0) return;

      const poster = seriesCard.poster || undefined;
      const buildEpTitle = (ep: IptvSeriesEpisode) =>
        `${seriesCard.name} • S${String(ep.season).padStart(2, '0')}E${String(
          ep.episode,
        ).padStart(2, '0')}${ep.title ? ` • ${ep.title}` : ''}`;

      const siblingQueue: IptvSiblingQueueEntry[] = allEpisodes
        .map((ep) => ({
          itemId: `${seriesCard.id}::ep:${ep.id}`,
          title: buildEpTitle(ep),
          urls: prepareIptvStreamUrlsForPlayer(ep.streamUrl),
          progressKey: buildIptvVodProgressKey({
            rawTitle: seriesCard.name,
            year: seriesCard.year,
            tmdbId: seriesCard.tmdbId,
            season: ep.season,
            episode: ep.episode,
          }),
          isVod: true,
          poster,
        }))
        .filter((entry) => entry.urls.length > 0);

      const targetItemId = `${seriesCard.id}::ep:${targetEp.id}`;
      const mappedIdx = siblingQueue.findIndex((entry) => entry.itemId === targetItemId);

      setActiveSeriesCard(null);
      const epPrimaryLabel = buildPrimaryVodEditionLabel(
        `${seriesCard.name} ${targetEp.title || ''}`,
        seriesCard.group || activeSelectedFolderName,
        activeSeriesServerName,
      );
      onLaunchIptvPlayback({
        title: buildEpTitle(targetEp),
        urls,
        variantLabels: urls.map((_, idx) =>
          idx === 0 ? epPrimaryLabel : `${epPrimaryLabel} [ Yedek ]`,
        ),
        progressKey: buildIptvVodProgressKey({
          rawTitle: seriesCard.name,
          year: seriesCard.year,
          tmdbId: seriesCard.tmdbId,
          season: targetEp.season,
          episode: targetEp.episode,
        }),
        isVod: true,
        poster,
        vodCrossServerSearch: {
          rawTitle: seriesCard.name,
          year: seriesCard.year,
          tmdbId: seriesCard.tmdbId,
        },
        siblingQueue: siblingQueue.length > 0 ? siblingQueue : undefined,
        siblingIndex: mappedIdx >= 0 ? mappedIdx : 0,
      });
    },
    [onLaunchIptvPlayback],
  );

  const handleOpenItem = useCallback(
    (item: IptvCatalogItem, sourceListContext?: IptvCatalogItem[]) => {
      const owningServer =
        (item.serverId ? serversByIdMap.get(item.serverId) : undefined) ?? selectedServer;

      if (item.kind === 'series' && item.seriesId && isApiCatalogIptvServer(owningServer)) {
        snapshotScrollAndItemBeforePlay(item.id);
        setActiveSeriesCard(item);
        setActiveSeriesServerName(owningServer.name);
        setSeriesEpisodes([]);
        setSeriesPlot(item.plot || '');
        setIsLoadingEpisodes(true);

        void (async () => {
          const res = await fetchXtreamSeriesEpisodes(owningServer, item.seriesId!);
          setIsLoadingEpisodes(false);
          if (res.info?.plot) setSeriesPlot(res.info.plot);
          setSeriesEpisodes(res.episodes);
          if (res.episodes[0]) {
            setSelectedSeason(res.episodes[0].season);
          }
        })();
        return;
      }

      const matchedFavForPlay = findMatchingFavoriteForCatalogItem(item);
      const clickedServerUrls = prepareIptvStreamUrlsForPlayer(item.streamUrl, item.fallbackTsUrl);
      let playableUrls = clickedServerUrls;
      let playableVariantLabels: string[] | undefined;

      if (matchedFavForPlay) {
        const favBuilt = buildAllPlayableUrlsForFavorite(matchedFavForPlay);
        const clickedSrvLabel = (item.serverName || owningServer?.name || 'Secili Sunucu')
          .replace(/^https?:\/\//i, '')
          .slice(0, 24);
        const combinedUrls: string[] = [];
        const combinedLabels: string[] = [];
        const seenU = new Set<string>();

        clickedServerUrls.forEach((u, idx) => {
          const clean = u.trim();
          if (!clean || seenU.has(clean)) return;
          seenU.add(clean);
          combinedUrls.push(clean);
          combinedLabels.push(
            idx === 0 ? `Secili • ${clickedSrvLabel}` : `Secili • ${clickedSrvLabel} (Alt)`,
          );
        });

        favBuilt.urls.forEach((u, idx) => {
          const clean = u.trim();
          if (!clean || seenU.has(clean) || combinedUrls.length >= 10) return;
          seenU.add(clean);
          combinedUrls.push(clean);
          combinedLabels.push(favBuilt.variantLabels[idx] || `Favori Yedek ${idx + 1}`);
        });

        playableUrls = combinedUrls;
        playableVariantLabels = combinedLabels;
      }

      if (playableUrls.length === 0) return;

      // Hem Canli Kanal hem VOD Film acilislarinda (Klasor, M3U veya Tumunde Ara fark etmeksizin)
      // oynaticidaki ◀ / ▶ (Onceki / Sonraki) ve CH+/CH- tuslarinin KENDI LISTESI ICINDE gecis yapmasi icin kuyruk olustur:
      let siblingQueue: IptvSiblingQueueEntry[] | undefined;
      let siblingIndex: number | undefined;

      const rawPool = sourceListContext ?? activeFullGridList;
      const playableSiblings = rawPool.filter((cand) => {
        if (cand.kind === 'series') return false;
        if (isFakeSeparatorItemTitle(cand.name) && cand.id !== item.id) return false;
        // Ortak Aramada "Tumu" seciliyse canli kanaldayken canlilar arasinda, filmdeyken filmler arasinda gez:
        if (isGlobalSearchActive && globalKindFilter === 'all') {
          return cand.kind === item.kind;
        }
        return true;
      });

      const foundIdx = playableSiblings.findIndex((cand) => cand.id === item.id);
      if (foundIdx >= 0 && playableSiblings.length > 0) {
        const windowStart = Math.max(0, foundIdx - 200);
        const windowEnd = Math.min(playableSiblings.length, windowStart + 450);
        const sliced = playableSiblings.slice(windowStart, windowEnd);
        siblingQueue = sliced
          .map((cand) => {
            const candAliases =
              cand.kind === 'vod'
                ? lookupKnownVodBilingualAliases({
                    name: cand.name,
                    year: cand.year,
                    tmdbId: cand.tmdbId,
                  })
                : null;
            return {
              itemId: cand.id,
              title:
                cand.serverName && isGlobalSearchActive
                  ? `${cand.name} (${cand.serverName})`
                  : cand.name,
              urls: prepareIptvStreamUrlsForPlayer(cand.streamUrl, cand.fallbackTsUrl),
              ...(cand.kind === 'vod'
                ? {
                    progressKey: buildIptvVodProgressKey({
                      rawTitle: cand.name,
                      itemId: cand.id,
                      year: cand.year || candAliases?.year,
                    }),
                  }
                : {}),
              isVod: cand.kind === 'vod',
              poster: cand.poster || undefined,
              vodCrossServerSearch: {
                rawTitle: cand.name,
                ...(cand.kind === 'vod'
                  ? {
                      year: cand.year || candAliases?.year,
                      tmdbId: cand.tmdbId || candAliases?.tmdbId,
                      knownAliases: [
                        candAliases?.titleTr || '',
                        candAliases?.originalTitle || '',
                      ].filter(Boolean),
                    }
                  : {}),
                primaryServerId: cand.serverId || owningServer?.id,
              },
            };
          })
          .filter((entry) => entry.urls.length > 0);
        const mappedIdx = siblingQueue.findIndex((entry) => entry.itemId === item.id);
        siblingIndex = mappedIdx >= 0 ? mappedIdx : 0;
      }

      const itemKnownAliases =
        item.kind === 'vod'
          ? lookupKnownVodBilingualAliases({
              name: item.name,
              year: item.year,
              tmdbId: item.tmdbId,
            })
          : null;

      snapshotScrollAndItemBeforePlay(item.id);
      const autoVodPrimaryLabels =
        !playableVariantLabels && item.kind === 'vod'
          ? playableUrls.map((_, idx) => {
              const baseLbl = buildPrimaryVodEditionLabel(
                item.name,
                item.group || activeSelectedFolderName,
                owningServer
                  ? formatCleanIptvServerDisplay(owningServer).cleanTitle || owningServer.name
                  : item.serverName || '',
              );
              return idx === 0 ? baseLbl : `${baseLbl} [ Tunel ]`;
            })
          : playableVariantLabels;

      onLaunchIptvPlayback({
        title:
          item.serverName && isGlobalSearchActive
            ? `${item.name} (${item.serverName})`
            : item.name,
        urls: playableUrls,
        ...(autoVodPrimaryLabels ? { variantLabels: autoVodPrimaryLabels } : {}),
        ...(matchedFavForPlay ? { favoriteKey: matchedFavForPlay.favKey } : {}),
        ...(item.kind === 'vod'
          ? {
              progressKey: buildIptvVodProgressKey({
                rawTitle: item.name,
                itemId: item.id,
                year: item.year || itemKnownAliases?.year,
              }),
            }
          : {}),
        isVod: item.kind === 'vod',
        poster: item.poster || undefined,
        vodCrossServerSearch: {
          rawTitle: item.name,
          ...(item.kind === 'vod'
            ? {
                year: item.year || itemKnownAliases?.year,
                tmdbId: item.tmdbId || itemKnownAliases?.tmdbId,
                knownAliases: [
                  itemKnownAliases?.titleTr || '',
                  itemKnownAliases?.originalTitle || '',
                ].filter(Boolean),
              }
            : {}),
          primaryServerId: item.serverId || owningServer?.id,
        },
        siblingQueue,
        siblingIndex,
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      activeFullGridList,
      browseKind,
      contextKey,
      findMatchingFavoriteForCatalogItem,
      globalKindFilter,
      isGlobalSearchActive,
      onLaunchIptvPlayback,
      selectedFolderId,
      selectedServer,
      serversByIdMap,
    ],
  );

  // LG OLED55C34LA webOS Sihirli Kumanda (Yön Tuslari + OK + 461 Geri Tusu) Destegi
  useEffect(() => {
    function handleIptvTvKeys(event: KeyboardEvent) {
      if (isHiddenRef.current || isSecretModalOpen) return;
      if (inspectedNightVod) {
        if (event.key === 'Escape' || isRemoteBackKey(event)) {
          event.preventDefault();
          setInspectedNightVod(null);
        }
        return;
      }
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;

      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isInputFocused =
        tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable;

      if (isInputFocused) {
        // LG webOS kumandasinda Geri (461 / Escape) tusuna basildiginda sanal klavyeden cik
        if (isRemoteBackKey(event) && event.key !== 'Backspace') {
          event.preventDefault();
          target?.blur();
        }
        return;
      }

      // 1. Dizi Bolum Secim Modali Aciksa: Yukari/Asagi + Enter + Geri (461)
      if (activeSeriesCard) {
        if (isRemoteBackKey(event)) {
          event.preventDefault();
          setActiveSeriesCard(null);
          return;
        }
        if (activeSeasonEpisodes.length === 0) return;

        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          setFocusedEpisodeIndex((prev) => {
            const next =
              event.key === 'ArrowDown'
                ? Math.min(activeSeasonEpisodes.length - 1, prev + 1)
                : Math.max(0, prev - 1);
            const ep = activeSeasonEpisodes[next];
            if (ep) {
              episodeRowRefs.current[ep.id]?.scrollIntoView({
                block: 'nearest',
                behavior: 'smooth',
              });
            }
            return next;
          });
          return;
        }

        if (event.key === 'Enter') {
          const ep = activeSeasonEpisodes[focusedEpisodeIndex];
          if (ep) {
            event.preventDefault();
            launchSeriesEpisodeWithQueue(ep, activeSeriesCard, seriesEpisodes);
          }
        }
        return;
      }

      // 2. Kademeli Geri Tusu (461): Ortak Arama Aciksa Klasore Don, Degilse Canli TV'ye Don!
      if (isRemoteBackKey(event)) {
        event.preventDefault();
        if (isGlobalSearchActive) {
          closeGlobalSearch();
        } else {
          onSwitchToLiveTv();
        }
        return;
      }

      const isArrowKey =
        event.key === 'ArrowRight' ||
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowDown' ||
        event.key === 'ArrowUp';

      if (!isArrowKey && event.key !== 'Enter') return;

      // Imlec sol sunucu listesinin uzerindeyken Yukari/Asagi basilirsa otomatik sunucu moduna gec
      const effectiveZone =
        isPointerInServerPoolRef.current &&
        (event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
        flatVisiblePoolServers.length > 0
          ? 'servers'
          : iptvFocusZone;

      const focusLeftServerPoolAtRemembered = () => {
        if (flatVisiblePoolServers.length === 0) return false;
        if (leftTab !== 'pool') {
          setLeftTab('pool');
        }
        setIptvFocusZone('servers');
        const targetId =
          (focusedServerId && flatVisiblePoolServers.some((s) => s.id === focusedServerId)
            ? focusedServerId
            : selectedServerId && flatVisiblePoolServers.some((s) => s.id === selectedServerId)
            ? selectedServerId
            : flatVisiblePoolServers[0]?.id) || '';
        if (targetId) {
          setFocusedServerId(targetId);
          window.requestAnimationFrame(() => {
            scrollChildInsideContainerOnly(poolScrollRef.current, serverCardRefs.current[targetId]);
          });
        }
        return true;
      };

      // A. SOL SUNUCU LISTESI ODAK MODU (Ana sayfayi HIC oynatmadan sadece sunucu kutusunu kaydirir!)
      if (effectiveZone === 'servers' && flatVisiblePoolServers.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        if (iptvFocusZone !== 'servers') {
          setIptvFocusZone('servers');
        }

        const curIdx = flatVisiblePoolServers.findIndex((s) => s.id === focusedServerId);
        const selectedIdx = flatVisiblePoolServers.findIndex((s) => s.id === selectedServerId);
        const safeIdx = curIdx >= 0 ? curIdx : selectedIdx >= 0 ? selectedIdx : 0;

        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          const nextIdx =
            event.key === 'ArrowDown'
              ? Math.min(flatVisiblePoolServers.length - 1, safeIdx + 1)
              : Math.max(0, safeIdx - 1);

          if (
            event.key === 'ArrowDown' &&
            nextIdx >= flatVisiblePoolServers.length - 4 &&
            totalVisiblePoolCount > effectivePoolRenderLimit
          ) {
            setPoolRenderLimit((prev) => prev + POOL_SIDEBAR_RENDER_BATCH);
          }

          const nextSrv = flatVisiblePoolServers[nextIdx];
          if (nextSrv) {
            setFocusedServerId(nextSrv.id);
            window.requestAnimationFrame(() => {
              scrollChildInsideContainerOnly(
                poolScrollRef.current,
                serverCardRefs.current[nextSrv.id],
              );
            });
          }
          return;
        }

        if (event.key === 'Enter') {
          const pickedSrv = flatVisiblePoolServers[safeIdx];
          if (pickedSrv) {
            setFocusedServerId(pickedSrv.id);
            if (isGlobalSearchActive) {
              closeGlobalSearch();
            }
            if (pickedSrv.id !== selectedServerId) {
              lastRememberedGridIndexRef.current = 0;
              selectServerAndPersist(pickedSrv, true);
            }
          }
          return;
        }

        if (event.key === 'ArrowRight') {
          if (activeRenderedList.length > 0) {
            setIptvFocusZone('grid');
            const restored = Math.min(
              Math.max(0, lastRememberedGridIndexRef.current),
              activeRenderedList.length - 1,
            );
            setFocusedCardIndex(restored);
          } else if (visibleFolders.length > 0) {
            setIptvFocusZone('folders');
          }
          return;
        }
        return;
      }

      // B. KLASOR HAPLARI ODAK MODU
      if (effectiveZone === 'folders' && visibleFolders.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        const curF = Math.min(Math.max(0, focusedFolderIndex), visibleFolders.length - 1);

        if (event.key === 'ArrowLeft') {
          if (curF === 0) {
            focusLeftServerPoolAtRemembered();
          } else {
            const nextF = curF - 1;
            setFocusedFolderIndex(nextF);
            const fObj = visibleFolders[nextF];
            if (fObj) {
              scrollChildInsideContainerOnly(
                foldersScrollRef.current,
                folderBtnRefs.current[fObj.id],
              );
            }
          }
          return;
        }
        if (event.key === 'ArrowRight') {
          const nextF = Math.min(visibleFolders.length - 1, curF + 1);
          setFocusedFolderIndex(nextF);
          const fObj = visibleFolders[nextF];
          if (fObj) {
            scrollChildInsideContainerOnly(
              foldersScrollRef.current,
              folderBtnRefs.current[fObj.id],
            );
          }
          return;
        }
        if (event.key === 'ArrowDown') {
          if (activeRenderedList.length > 0) {
            setIptvFocusZone('grid');
            setFocusedCardIndex(0);
            lastRememberedGridIndexRef.current = 0;
          }
          return;
        }
        if (event.key === 'ArrowUp') {
          applyHubScrollTop(0, true);
          return;
        }
        if (event.key === 'Enter') {
          const fObj = visibleFolders[curF];
          if (fObj) {
            handleSelectFolder(fObj.id);
          }
          return;
        }
        return;
      }

      // C. SAG VOD / KANAL IZGARASI ODAK MODU
      if (activeRenderedList.length === 0) {
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          event.stopPropagation();
          focusLeftServerPoolAtRemembered();
        } else if (event.key === 'ArrowUp' && visibleFolders.length > 0) {
          event.preventDefault();
          event.stopPropagation();
          applyHubScrollTop(0, true);
          setIptvFocusZone('folders');
        }
        return;
      }

      if (isArrowKey) {
        event.preventDefault();
        event.stopPropagation();
        if (iptvFocusZone !== 'grid') {
          setIptvFocusZone('grid');
        }

        const w = window.innerWidth;
        const cols = isCompactLiveGridActive
          ? w >= 1280
            ? 3
            : w >= 640
            ? 2
            : 1
          : w >= 1280
          ? 5
          : w >= 768
          ? 4
          : w >= 640
          ? 3
          : 2;

        const base =
          focusedCardIndex < 0 ? 0 : Math.min(focusedCardIndex, activeRenderedList.length - 1);

        // KRITIK KURAL v60: Satirin en solundaki karttayken (base % cols === 0) SOLA basilirsa
        // VOD icinde bir ust satira CIKMA! Dogrudan sol Sunucu Listesinde kaldigin yere at!
        if (event.key === 'ArrowLeft' && base % cols === 0) {
          lastRememberedGridIndexRef.current = base;
          focusLeftServerPoolAtRemembered();
          return;
        }

        if (event.key === 'ArrowUp' && base < cols) {
          applyHubScrollTop(0, true);
          if (!isGlobalSearchActive && visibleFolders.length > 0) {
            const activeFIdx = visibleFolders.findIndex((f) => f.id === selectedFolderId);
            setFocusedFolderIndex(activeFIdx >= 0 ? activeFIdx : 0);
            setIptvFocusZone('folders');
          } else {
            setFocusedCardIndex(0);
            lastRememberedGridIndexRef.current = 0;
          }
          return;
        }

        let next = base;
        // Sadece SAGDAN giderken satir sonundan bir alt satira iner!
        if (event.key === 'ArrowRight') next = Math.min(activeRenderedList.length - 1, base + 1);
        if (event.key === 'ArrowLeft') next = Math.max(0, base - 1);
        if (event.key === 'ArrowDown') {
          next = Math.min(activeRenderedList.length - 1, base + cols);
        }
        if (event.key === 'ArrowUp') {
          next = Math.max(0, base - cols);
        }

        lastRememberedGridIndexRef.current = next;
        setFocusedCardIndex(next);

        if (next >= activeRenderedList.length - cols * 2) {
          if (activeFullGridList.length > activeRenderedList.length) {
            updateRenderLimitAndPersist((lim) => lim + TV_PAGE_RENDER_BATCH);
          } else if (!isGlobalSearchActive && folderPagination?.hasMoreOnServer) {
            void handleLoadMoreFolderItems();
          }
        }

        const picked = activeRenderedList[next];
        if (picked) {
          itemCardRefs.current[picked.id]?.scrollIntoView({
            block: 'nearest',
            behavior: 'smooth',
          });
        }
        return;
      }

      if (event.key === 'Enter' && focusedCardIndex >= 0) {
        const picked = activeRenderedList[focusedCardIndex];
        if (picked) {
          event.preventDefault();
          event.stopPropagation();
          handleOpenItem(picked, activeFullGridList);
        }
      }
    }

    window.addEventListener('keydown', handleIptvTvKeys, true);
    return () => window.removeEventListener('keydown', handleIptvTvKeys, true);
  }, [
    activeFullGridList,
    activeRenderedList,
    applyHubScrollTop,
    effectivePoolRenderLimit,
    flatVisiblePoolServers,
    focusedFolderIndex,
    focusedServerId,
    handleSelectFolder,
    iptvFocusZone,
    leftTab,
    scrollChildInsideContainerOnly,
    selectServerAndPersist,
    selectedFolderId,
    selectedServerId,
    totalVisiblePoolCount,
    visibleFolders,
    activeSeasonEpisodes,
    activeSeriesCard,
    closeGlobalSearch,
    focusedCardIndex,
    focusedEpisodeIndex,
    folderPagination?.hasMoreOnServer,
    handleLoadMoreFolderItems,
    handleOpenItem,
    inspectedNightVod,
    isCompactLiveGridActive,
    isSecretModalOpen,
    isGlobalSearchActive,
    launchSeriesEpisodeWithQueue,
    onSwitchToLiveTv,
    seriesEpisodes,
    updateRenderLimitAndPersist,
  ]);

  function handleForceReloadActiveCatalog() {
    if (!selectedServerKey) return;
    if (contextKey) {
      iptvRuntimeCache.foldersByContext.delete(contextKey);
      for (const k of Array.from(iptvRuntimeCache.itemsByContextFolder.keys())) {
        if (k.startsWith(`${contextKey}::`)) {
          iptvRuntimeCache.itemsByContextFolder.delete(k);
          iptvRuntimeCache.paginationByContextFolder.delete(k);
        }
      }
      for (const vk of Array.from(iptvRuntimeCache.renderLimitByViewKey.keys())) {
        if (vk.startsWith(`folder::${contextKey}::`)) {
          iptvRuntimeCache.renderLimitByViewKey.delete(vk);
        }
      }
    }
    iptvRuntimeCache.parsedM3uByServerKey.delete(selectedServerKey);
    updateRenderLimitAndPersist(TV_PAGE_RENDER_BATCH);
    setCatalogRefreshNonce((n) => n + 1);
  }

  return (
    <div
      ref={hubMainScrollRef}
      onScroll={(e) => {
        const st = e.currentTarget.scrollTop;
        setShowScrollTopBtn(st > 220);
        if (!isHiddenRef.current && Date.now() >= freezeScrollCaptureUntilRef.current) {
          iptvRuntimeCache.windowScrollY = st;
        }
      }}
      onWheelCapture={(e) => {
        // LG Magic Remote tekerlegi yukari cevrildiginde imlec ic kutulardan birinin (sunucu/klasor)
        // uzerindeyse ve o kutu zaten en ustteyse (scrollTop <= 0), kaydirmayi ana sayfaya aktar ki en ust bar her zaman acilsin!
        if (e.deltaY < 0 && hubMainScrollRef.current && hubMainScrollRef.current.scrollTop > 0) {
          let node = e.target as HTMLElement | null;
          while (node && node !== hubMainScrollRef.current) {
            if (node.scrollHeight > node.clientHeight + 4) {
              const oy = window.getComputedStyle(node).overflowY;
              if ((oy === 'auto' || oy === 'scroll') && node.scrollTop <= 0) {
                hubMainScrollRef.current.scrollTop = Math.max(
                  0,
                  hubMainScrollRef.current.scrollTop + e.deltaY * 1.35,
                );
                break;
              }
              if (oy === 'auto' || oy === 'scroll') break;
            }
            node = node.parentElement;
          }
        }
      }}
      className={`h-screen overflow-y-auto overflow-x-hidden text-zinc-100 ${
        isTvMode ? 'bg-black' : 'bg-zinc-950'
      }`}
    >
      {/* Ust Navigasyon: Canli TV | Sinema | IPTV (Tamamen Ayri 3 Ekran + LG OLED TV Uyumlu) */}
      <header
        className={`sticky top-0 z-30 border-b border-zinc-800/90 px-3 py-2.5 sm:px-6 ${
          isTvMode ? 'bg-black/95' : 'bg-zinc-950/95'
        }`}
      >
        <div className="mx-auto flex max-w-[1650px] flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-xl border border-zinc-800 bg-black p-1">
              <button
                type="button"
                onClick={onSwitchToLiveTv}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-zinc-300 transition hover:bg-zinc-900 hover:text-white"
              >
                📺 Canli TV
              </button>
              {isSecretSessionUnlocked && (
                <button
                  type="button"
                  onClick={onSwitchToCinema}
                  className="rounded-lg px-3 py-1.5 text-xs font-semibold text-purple-300 transition hover:bg-zinc-900 hover:text-purple-200"
                >
                  🎬 Sinema
                </button>
              )}
              <button
                type="button"
                className="rounded-lg bg-emerald-400 px-3 py-1.5 text-xs font-bold text-zinc-950 shadow-sm"
              >
                📡 IPTV ({servers.length})
              </button>
            </div>

            {onResumeActivePlayer && hasActiveIptvSession && (
              <button
                type="button"
                onClick={onResumeActivePlayer}
                className="rounded-xl border border-cyan-400/60 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-100 transition hover:border-cyan-300"
              >
                ▶ Oynaticiya Don
              </button>
            )}

            <button
              type="button"
              onClick={onToggleTvMode}
              className={`rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                isTvMode
                  ? 'border-emerald-400/75 bg-emerald-500/15 text-emerald-100'
                  : 'border-zinc-800 bg-black text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
              }`}
              title="LG OLED webOS TV kumanda (D-Pad + Geri Tusu + Saf Siyah) modunu ac/kapat"
            >
              📺 TV Modu: {isTvMode ? 'Acik' : 'Kapali'}
            </button>

            <div className="inline-flex items-center">
              <button
                type="button"
                onClick={() => setIsSecretModalOpen(true)}
                className={`border px-2.5 py-1.5 text-xs font-semibold transition ${
                  isSecretSessionUnlocked
                    ? 'rounded-l-xl border-rose-400/75 bg-rose-500/20 text-rose-100 hover:bg-rose-500/30'
                    : 'rounded-xl border-zinc-800/80 bg-black text-zinc-500 hover:border-zinc-700 hover:text-zinc-300'
                }`}
                title={
                  isSecretSessionUnlocked
                    ? 'Gizli Gece Vitrini Acik (Tiklayinca PIN sormadan kaldiginiz yerden acar)'
                    : 'Gece Filtresi (Kisayol: Ctrl+Shift+L)'
                }
                aria-label="Gece Filtresi"
              >
                {isSecretSessionUnlocked ? '🌙 Gizli Acik' : '🌙'}
              </button>
              {isSecretSessionUnlocked && (
                <button
                  type="button"
                  onClick={handleLockSecretSessionCompletely}
                  className="rounded-r-xl border border-l-0 border-rose-400/75 bg-rose-950/60 px-2 py-1.5 text-xs font-bold text-rose-200 transition hover:bg-rose-500 hover:text-white"
                  title="Gizli Modu Hemen Kilitle (Sinema & +18 Klasorleri Gizle)"
                >
                  🔒
                </button>
              )}
            </div>

            {storageMode === 'cloud' && (
              <span
                className={`rounded-xl border px-2.5 py-1 text-[11px] font-medium ${
                  cloudSyncState === 'saving'
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                    : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                }`}
                title="PC, Telefon ve LG OLED TV arasinda IPTV sunucu havuzu ve favoriler bulutta otomatik esitlenir"
              >
                {cloudSyncState === 'saving' ? '☁️ Kaydediliyor...' : '☁️ TV & Bulut Esit'}
              </span>
            )}

            {isForumBridgeReady && (
              <span
                className="rounded-xl border border-purple-400/50 bg-purple-500/15 px-2.5 py-1 text-[11px] font-semibold text-purple-200"
                title="Izle Medya & Forum IPTV Avcisi v6 aktif: Sifreli forumlar ve acik sekmeler kendi oturumunuzla taranir"
              >
                🧩 Forum Koprusu v6
              </span>
            )}
          </div>

          <form
            onSubmit={handleGlobalSearchFormSubmit}
            className="flex min-w-[260px] flex-1 flex-wrap items-center justify-end gap-1.5 lg:max-w-3xl"
          >
            <div className="relative min-w-[200px] flex-1">
              <input
                type="text"
                autoComplete="off"
                value={globalSearchInput}
                onChange={(e) => setGlobalSearchInput(e.target.value)}
                placeholder="Tum sunucularda ara (orn: GoT, LOTR, BJK, beIN)..."
                className="w-full rounded-xl border border-emerald-500/45 bg-black py-1.5 pl-3.5 pr-8 text-xs text-zinc-100 outline-none transition focus:border-emerald-400 sm:text-sm"
              />
              {globalSearchInput && (
                <button
                  type="button"
                  onClick={() => setGlobalSearchInput('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-xs text-zinc-400 hover:text-white"
                  title="Metni temizle"
                >
                  ✕
                </button>
              )}
            </div>

            <select
              value={globalSearchScope}
              onChange={(e) => setGlobalSearchScope(e.target.value as IptvGlobalSearchScope)}
              className="rounded-xl border border-zinc-700 bg-black px-2.5 py-1.5 text-xs font-semibold text-zinc-200 outline-none focus:border-emerald-400"
              title="Aranacak icerik turu"
            >
              <option value="all">Tumu (Canli+Film+Dizi)</option>
              <option value="live">📺 Sadece Canli</option>
              <option value="vod">🎬 Sadece Film</option>
              <option value="series">📚 Sadece Dizi</option>
            </select>

            <button
              type="submit"
              disabled={!globalSearchInput.trim() || servers.length === 0}
              className="rounded-xl bg-emerald-400 px-3.5 py-1.5 text-xs font-extrabold text-zinc-950 shadow-sm transition hover:bg-emerald-300 disabled:opacity-45"
              title="Yazdiginiz kelimeyi havuzdaki tum sunucularda tarar ve TR sonuclari en uste dizer"
            >
              🔍 Tumunde Ara
            </button>

            {isGlobalSearching && (
              <button
                type="button"
                onClick={stopActiveGlobalSearch}
                className="rounded-xl border border-amber-400/60 bg-amber-500/15 px-2.5 py-1.5 text-xs font-bold text-amber-200 hover:border-amber-300"
              >
                ⏹ Durdur
              </button>
            )}

            {isGlobalSearchActive && !isGlobalSearching && (
              <button
                type="button"
                onClick={closeGlobalSearch}
                className="rounded-xl border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 hover:border-zinc-500 hover:text-white"
                title="Ortak aramayi kapatip secili sunucu klasorlerine don"
              >
                ✕ Kapat
              </button>
            )}
          </form>
        </div>

        {isTvMode && (
          <div className="mx-auto mt-1.5 flex max-w-[1650px] justify-end">
            <span className="text-[11px] text-emerald-300/90">
              Kumanda: Ok Tuslari + OK secim • Geri: Onceki ekran • Oynaticida CH+/CH- kanal
            </span>
          </div>
        )}
      </header>

      {/* Ana Govde: Sol Sunucu & Avci Paneli + Sag Klasor/Katalog Gezgini */}
      <div className="mx-auto grid max-w-[1650px] grid-cols-1 gap-4 px-3 py-4 sm:px-6 lg:grid-cols-[380px_minmax(0,1fr)]">
        {/* SOL SUTUN: Hizli M3U Ac + Sunucu Havuzu + Telegram/Forum Oto-Avcisi */}
        <aside className="space-y-3">
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-zinc-800 bg-black p-1 text-xs">
            <button
              type="button"
              onClick={() => setLeftTab('pool')}
              className={`rounded-lg px-2 py-1.5 font-semibold transition ${
                leftTab === 'pool'
                  ? 'bg-emerald-400 text-zinc-950'
                  : 'text-zinc-300 hover:bg-zinc-900'
              }`}
            >
              📡 Sunucular ({servers.length})
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('hunter')}
              className={`rounded-lg px-2 py-1.5 font-semibold transition ${
                leftTab === 'hunter'
                  ? 'bg-emerald-400 text-zinc-950'
                  : 'text-zinc-300 hover:bg-zinc-900'
              }`}
            >
              🤖 Oto-Avci ({hunterSources.length})
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('favorites')}
              className={`rounded-lg px-2 py-1.5 font-semibold transition ${
                leftTab === 'favorites'
                  ? 'bg-emerald-400 text-zinc-950'
                  : 'text-zinc-300 hover:bg-zinc-900'
              }`}
            >
              ★ Favori ({iptvFavorites.length})
            </button>
          </div>

          {/* SOL SEKME 1: DENK GELDIGIN M3U / XTREAM YAPISTIR & SUNUCU HAVUZU */}
          {leftTab === 'pool' && (
            <div className="space-y-3">
              <form
                onSubmit={(e) => void handleAnalyzePaste(e)}
                className="space-y-2 rounded-xl border border-emerald-500/35 bg-zinc-900/70 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-bold text-emerald-200">
                    ⚡ Denk Geldigin M3U / Hesabi Ac
                  </span>
                  <div className="flex items-center gap-1">
                    {isForumBridgeReady && (
                      <button
                        type="button"
                        disabled={isScanningOpenTabs || isAnalyzingPaste}
                        onClick={() => void handleScanOpenBrowserTabs()}
                        className="rounded-lg border border-purple-400/60 bg-purple-500/15 px-2 py-1 text-[10.5px] font-bold text-purple-100 transition hover:border-purple-300 disabled:opacity-50"
                        title="Chrome'da acik olan tum sifreli forum ve Telegram Web sekmelerindeki IPTV hesaplarini tek tikla ceker"
                      >
                        {isScanningOpenTabs ? '⏳ Sekmeler...' : '🗂️ Sekmeleri Tara'}
                      </button>
                    )}
                    <label className="cursor-pointer rounded-lg border border-zinc-700 bg-black px-2 py-1 text-[10.5px] font-semibold text-zinc-200 hover:border-emerald-400">
                      📂 .M3U Dosya
                      <input
                        type="file"
                        accept=".m3u,.m3u8,.txt"
                        onChange={(e) => void handleLocalM3uFileUpload(e)}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                <textarea
                  rows={3}
                  value={pasteInput}
                  onChange={(e) => setPasteInput(e.target.value)}
                  placeholder={
                    'get.php?... M3U, Host + User + Pass veya STB Portal (/c/ + 00:1A:79:... MAC listesi) yapistir...'
                  }
                  className="w-full resize-y rounded-lg border border-zinc-700 bg-black p-2 text-[11.5px] text-zinc-100 outline-none focus:border-emerald-400"
                />

                <button
                  type="submit"
                  disabled={isAnalyzingPaste || !pasteInput.trim()}
                  className="w-full rounded-lg bg-emerald-400 py-2 text-xs font-bold text-zinc-950 transition hover:bg-emerald-300 disabled:opacity-50"
                >
                  {isAnalyzingPaste
                    ? '5 Canli + 5 VOD Yayin Dogrulaniyor...'
                    : '🔍 Analiz Et, Yayinlari Dogrula & Ac'}
                </button>

                {pasteFeedback && (
                  <p className="text-[11px] leading-snug text-emerald-200">{pasteFeedback}</p>
                )}
              </form>

              {/* Duzenli & Gruplu Sunucu Havuzu Listesi */}
              <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span
                    className="font-bold text-zinc-200"
                    title={`Maksimum kapasite: ${MAX_IPTV_SERVERS_POOL} sunucu (PC ve LG TV bulut esitlemeli)`}
                  >
                    Sunucu Havuzum ({servers.length}/{MAX_IPTV_SERVERS_POOL})
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      disabled={isTestingPool || servers.length === 0}
                      onClick={() => void handleRetestAllPool()}
                      className="rounded border border-zinc-700 bg-black px-2 py-0.5 text-[10.5px] font-semibold text-cyan-200 hover:border-cyan-400 disabled:opacity-50"
                      title="Tum sunucularda farkli kategorilerden gercek canli + VOD video testi yapar"
                    >
                      {isTestingPool ? 'Yayin Testi...' : '↻ Yayin Testi'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setHideDeadServers((v) => !v)}
                      className={`rounded border px-2 py-0.5 text-[10.5px] font-semibold ${
                        hideDeadServers
                          ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
                          : 'border-zinc-700 bg-black text-zinc-400'
                      }`}
                      title="Kapali ve yayin-kilitli (🔒) sunuculari listede gizle"
                    >
                      {hideDeadServers ? 'Sadece Acilanlar' : 'Tumu'}
                    </button>
                    {hasDeadOrLockedInPool && (
                      <button
                        type="button"
                        onClick={handleCleanDeadAndLockedServers}
                        className="rounded border border-zinc-700 bg-black px-2 py-0.5 text-[10.5px] font-semibold text-rose-300 hover:border-rose-400"
                        title="Sabitlenmemis kapali ve yayin-kilitli (🔒) sunuculari havuzdan sil"
                      >
                        🧹 Temizle
                      </button>
                    )}
                  </div>
                </div>

                {servers.length > 0 && (
                  <div className="space-y-1.5">
                    {/* Tur Filtre Haplari: Tumu | ⚡ Xtream | 🎹 Portal | 🔗 M3U */}
                    <div className="grid grid-cols-4 gap-1 rounded-lg border border-zinc-800 bg-black p-0.5 text-[10.5px]">
                      {(
                        [
                          { key: 'all', label: `Tumu (${poolKindCounts.all})` },
                          { key: 'xtream', label: `⚡ Xtream (${poolKindCounts.xtream})` },
                          { key: 'portal', label: `🎹 Portal (${poolKindCounts.portal})` },
                          { key: 'm3u', label: `🔗 M3U (${poolKindCounts.m3u})` },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={`pk-${tab.key}`}
                          type="button"
                          onClick={() => setPoolKindFilter(tab.key)}
                          className={`truncate rounded-md px-1.5 py-1 font-bold transition ${
                            poolKindFilter === tab.key
                              ? 'bg-emerald-400 text-zinc-950'
                              : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    {/* Sunucu Ici Hizli Arama + Siralama Secici */}
                    <div className="flex items-center gap-1.5">
                      <input
                        type="search"
                        value={poolSearchQuery}
                        onChange={(e) => setPoolSearchQuery(e.target.value)}
                        placeholder="Sunucu veya hesap ara..."
                        className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-black px-2.5 py-1 text-[11px] text-zinc-100 outline-none focus:border-emerald-400"
                      />
                      <select
                        value={poolSortMode}
                        onChange={(e) => setPoolSortMode(e.target.value as IptvPoolSortMode)}
                        className="rounded-lg border border-zinc-800 bg-black px-2 py-1 text-[11px] font-semibold text-zinc-200 outline-none focus:border-emerald-400"
                        title="Sunucu listesi siralama duzeni"
                      >
                        <option value="smart">🏆 Akilli Kalite</option>
                        <option value="newest">🆕 En Son Eklenen</option>
                        <option value="expiry">⏳ Bitis Tarihi</option>
                        <option value="capacity">🟢 Bos Kapasite</option>
                        <option value="az">🔤 A-Z Isim</option>
                      </select>
                    </div>
                  </div>
                )}

                {poolStatusText && (
                  <p className="rounded-lg border border-cyan-500/25 bg-black/75 px-2 py-1 text-[10.5px] text-cyan-200">
                    {poolStatusText}
                  </p>
                )}

                {servers.length === 0 ? (
                  <p className="py-5 text-center text-[11px] text-zinc-500">
                    Henuz IPTV sunucusu veya M3U listesi eklenmedi. Yukariya link yapistirabilir veya
                    &quot;🤖 Oto-Avci&quot; sekmesinden Telegram/Forum kaynagi tarayabilirsiniz.
                  </p>
                ) : visibleServersInPool.length === 0 ? (
                  <p className="py-5 text-center text-[11px] text-zinc-500">
                    Secili filtreye uyan sunucu bulunamadi.
                  </p>
                ) : (
                  <div
                    ref={poolScrollRef}
                    onMouseEnter={() => {
                      isPointerInServerPoolRef.current = true;
                    }}
                    onMouseLeave={() => {
                      isPointerInServerPoolRef.current = false;
                    }}
                    onMouseDown={() => {
                      setIptvFocusZone('servers');
                    }}
                    onScroll={(e) => {
                      const el = e.currentTarget;
                      iptvRuntimeCache.poolScrollTop = el.scrollTop;
                      if (
                        totalVisiblePoolCount > effectivePoolRenderLimit &&
                        el.scrollTop + el.clientHeight >= el.scrollHeight - 180
                      ) {
                        setPoolRenderLimit((prev) => prev + POOL_SIDEBAR_RENDER_BATCH);
                      }
                    }}
                    className="max-h-[56vh] space-y-3 overflow-y-auto pr-1"
                  >
                    {organizedPoolSections.map((section) => (
                      <div key={section.key} className="space-y-1.5">
                        <div className="flex items-center justify-between px-1">
                          <span
                            className={`text-[10.5px] font-extrabold tracking-wide ${
                              section.tone === 'amber'
                                ? 'text-amber-300'
                                : section.tone === 'emerald'
                                ? 'text-emerald-300'
                                : section.tone === 'rose'
                                ? 'text-rose-300/90'
                                : 'text-cyan-300'
                            }`}
                          >
                            {section.title}
                          </span>
                        </div>

                        {section.servers.map((srv) => {
                          const isSelected = srv.id === selectedServerId;
                          const isSingleTesting = testingSingleServerId === srv.id;
                          const displayInfo = formatCleanIptvServerDisplay(srv);
                          const capBadge =
                            srv.kind === 'local-m3u'
                              ? { label: '📂 Yerel M3U', tone: 'cyan' as const }
                              : srv.kind === 'portal' && !srv.health
                              ? {
                                  label: `🎹 ${srv.macs?.length ?? 1} MAC`,
                                  tone: 'cyan' as const,
                                }
                              : getServerCapacityBadge(srv.health);
                          const probeBadge = getServerStreamProbeBadge(srv.health);
                          const isDeadOrLocked =
                            Boolean(srv.health && (!srv.health.reachable || !srv.health.active)) ||
                            isServerConfirmedLocked(srv.health);

                          const isServerRemoteFocused =
                            iptvFocusZone === 'servers' && focusedServerId === srv.id;

                          return (
                            <div
                              key={srv.id}
                              tabIndex={0}
                              ref={(node) => {
                                serverCardRefs.current[srv.id] = node;
                                if (isSelected) {
                                  activeServerCardRef.current = node;
                                }
                              }}
                              onFocus={() => {
                                setIptvFocusZone('servers');
                                setFocusedServerId(srv.id);
                              }}
                              onClick={() => {
                                setIptvFocusZone('servers');
                                setFocusedServerId(srv.id);
                                if (isGlobalSearchActive) {
                                  closeGlobalSearch();
                                }
                                if (srv.id !== selectedServerId) {
                                  lastRememberedGridIndexRef.current = 0;
                                  selectServerAndPersist(srv, true);
                                }
                              }}
                              className={`cursor-pointer rounded-xl border p-2.5 outline-none transition ${
                                isServerRemoteFocused
                                  ? 'border-cyan-300 bg-zinc-900/95 ring-2 ring-cyan-300'
                                  : isSelected
                                  ? 'border-emerald-400 bg-emerald-950/35 ring-1 ring-emerald-400/60'
                                  : isDeadOrLocked
                                  ? 'border-rose-900/45 bg-black/50 opacity-70 hover:opacity-100'
                                  : 'border-zinc-800 bg-black/85 hover:border-zinc-600'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-1.5">
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-xs font-bold text-white" title={srv.name}>
                                    {srv.pinned ? '📌 ' : ''}
                                    <span className="mr-1">{displayInfo.typeIcon}</span>
                                    {displayInfo.cleanTitle}
                                  </p>
                                  {displayInfo.subDetail && (
                                    <p className="mt-0.5 truncate text-[10.5px] text-zinc-400">
                                      {displayInfo.subDetail}
                                    </p>
                                  )}
                                </div>

                                <div
                                  className="flex shrink-0 items-center gap-0.5"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {srv.kind !== 'local-m3u' && (
                                    <button
                                      type="button"
                                      disabled={isSingleTesting || isTestingPool}
                                      onClick={() => void handleRetestSingleServer(srv)}
                                      className="rounded px-1.5 py-0.5 text-[11px] text-cyan-300 hover:bg-zinc-900 disabled:opacity-40"
                                      title="Bu sunucuda gercek canli + VOD yayin testi yap"
                                    >
                                      {isSingleTesting ? '⏳' : '🎯'}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleTogglePinServer(srv.id)}
                                    className={`rounded px-1.5 py-0.5 text-[11px] ${
                                      srv.pinned
                                        ? 'text-amber-300'
                                        : 'text-zinc-500 hover:text-zinc-200'
                                    }`}
                                    title={
                                      srv.pinned ? 'Sabitlemeyi kaldir' : 'En uste sabitle'
                                    }
                                  >
                                    📌
                                  </button>
                                  {buildXtreamM3uDownloadUrl(srv) && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void navigator.clipboard?.writeText(
                                          buildXtreamM3uDownloadUrl(srv),
                                        );
                                      }}
                                      className="rounded px-1.5 py-0.5 text-[11px] text-zinc-400 hover:text-cyan-200"
                                      title="Tam adresi panoya kopyala"
                                    >
                                      📋
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteServer(srv.id)}
                                    className="rounded px-1.5 py-0.5 text-[11px] text-zinc-500 hover:text-rose-300"
                                    title="Havuzdan sil"
                                  >
                                    ✕
                                  </button>
                                </div>
                              </div>

                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                                {probeBadge && (
                                  <span
                                    title={probeBadge.tooltip}
                                    className={`rounded border px-1.5 py-0.5 font-extrabold ${
                                      probeBadge.tone === 'emerald'
                                        ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-100'
                                        : probeBadge.tone === 'cyan'
                                        ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-100'
                                        : probeBadge.tone === 'purple'
                                        ? 'border-purple-400/60 bg-purple-500/20 text-purple-100'
                                        : 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                                    }`}
                                  >
                                    {probeBadge.label}
                                  </span>
                                )}

                                <span
                                  className={`rounded border px-1.5 py-0.5 font-bold ${
                                    capBadge.tone === 'emerald'
                                      ? 'border-emerald-500/45 bg-emerald-500/10 text-emerald-200'
                                      : capBadge.tone === 'cyan'
                                      ? 'border-cyan-500/45 bg-cyan-500/10 text-cyan-200'
                                      : capBadge.tone === 'amber'
                                      ? 'border-amber-500/45 bg-amber-500/10 text-amber-200'
                                      : capBadge.tone === 'rose'
                                      ? 'border-rose-500/45 bg-rose-500/10 text-rose-200'
                                      : 'border-zinc-700 bg-zinc-900 text-zinc-400'
                                  }`}
                                >
                                  {capBadge.label}
                                </span>

                                {isApiCatalogIptvServer(srv) && srv.health?.expAtMs && (
                                  <span className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-zinc-300">
                                    Bitis: {formatIptvExpiryDate(srv.health.expAtMs)}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ))}

                    {totalVisiblePoolCount > effectivePoolRenderLimit && (
                      <button
                        type="button"
                        onClick={() =>
                          setPoolRenderLimit((prev) => prev + POOL_SIDEBAR_RENDER_BATCH)
                        }
                        className="w-full rounded-xl border border-emerald-400/50 bg-emerald-500/10 py-2 text-[11px] font-bold text-emerald-100 hover:border-emerald-300 hover:bg-emerald-500/20"
                      >
                        Daha Fazla Sunucu Goster (+{POOL_SIDEBAR_RENDER_BATCH} • Kalan:{' '}
                        {totalVisiblePoolCount - effectivePoolRenderLimit})
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SOL SEKME 2: TARIH KALKANLI TELEGRAM & WEB OTOMATIK KAYNAK AVCISI */}
          {leftTab === 'hunter' && (
            <div className="space-y-3 rounded-xl border border-cyan-500/35 bg-zinc-900/70 p-3 text-xs">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <p className="font-bold text-cyan-200">
                    🤖 Tarih Kalkanli Kaynak Avcisi
                  </p>
                  <div
                    className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-black p-0.5 text-[10.5px]"
                    title="Bu sureden eski (2021-2025 vb.) Telegram ve web paylasimlari otomatik elenir"
                  >
                    {([7, 14, 30] as const).map((days) => (
                      <button
                        key={`age-${days}`}
                        type="button"
                        onClick={() => handleChangeHunterMaxAgeDays(days)}
                        className={`rounded-md px-2 py-0.5 font-bold transition ${
                          hunterMaxAgeDays === days
                            ? 'bg-cyan-400 text-zinc-950'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        Son {days}g
                      </button>
                    ))}
                  </div>
                </div>

                <p className="text-[11px] leading-relaxed text-zinc-400">
                  <strong>Son {hunterMaxAgeDays} gun</strong> disindaki eski (2021–2025) mesajlari
                  yok sayar; en yeni mesajdan geriye dogru tarar.{' '}
                  {isForumBridgeReady ? (
                    <span className="text-purple-200">
                      <strong>🧩 Forum Koprusu v6 aktif:</strong> Sifreli forum bolum linklerini
                      kendi oturumunuzla (son 5 konu + son sayfa) otomatik gezer!
                    </span>
                  ) : (
                    <span>
                      Sifreli forumlar icin PC&apos;de <strong>Izle Kopru v6</strong> eklentisini
                      kullanabilirsiniz.
                    </span>
                  )}
                </p>
              </div>

              <div className="space-y-1.5">
                <button
                  type="button"
                  disabled={isDiscoveringSources || isHunting || isScanningOpenTabs}
                  onClick={() => void handleDiscoverFreshSources()}
                  className="w-full rounded-xl border border-cyan-400/70 bg-cyan-500/15 px-3 py-2 text-xs font-extrabold text-cyan-100 transition hover:border-cyan-300 hover:bg-cyan-500/25 disabled:opacity-50"
                  title="Son gunlerde guncellenmis aktif GitHub M3U, Telegram, Rentry ve Pastebin kaynaklarini bulup otomatik tarar"
                >
                  {isDiscoveringSources
                    ? `🌐 Son ${hunterMaxAgeDays} Gunun Aktif Kaynaklari Araniyor...`
                    : `🌐 Guncel Kaynaklari Otomatik Kesfet (Son ${hunterMaxAgeDays} Gun)`}
                </button>

                {isForumBridgeReady && (
                  <button
                    type="button"
                    disabled={isScanningOpenTabs || isHunting || isDiscoveringSources}
                    onClick={() => void handleScanOpenBrowserTabs()}
                    className="w-full rounded-xl border border-purple-400/65 bg-purple-500/15 px-3 py-2 text-xs font-extrabold text-purple-100 transition hover:border-purple-300 hover:bg-purple-500/25 disabled:opacity-50"
                    title="Chrome'da giris yaptiginiz acik forum ve Telegram Web sekmelerindeki tum hesaplara 5 Canli + 5 VOD testi uygulayip LG TV'ye esitler"
                  >
                    {isScanningOpenTabs
                      ? '⏳ Acik Forum & Telegram Sekmeleri Taraniyor...'
                      : '🗂️ Acik Forum / Telegram Sekmelerini Tara'}
                  </button>
                )}
              </div>

              <form onSubmit={handleAddHunterSource} className="space-y-1.5">
                <textarea
                  rows={2}
                  value={newSourceTarget}
                  onChange={(e) => setNewSourceTarget(e.target.value)}
                  placeholder={
                    '@kanal, sifreli forum bolum/konu linki (https://forum.../iptv/), rentry.co/... veya .m3u yapistir...'
                  }
                  className="w-full resize-y rounded-lg border border-zinc-700 bg-black px-2.5 py-2 text-[11.5px] text-zinc-100 outline-none focus:border-cyan-400"
                />
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newSourceLabel}
                    onChange={(e) => setNewSourceLabel(e.target.value)}
                    placeholder="Kisa Etiket (tekli eklemede opsiyonel)"
                    className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-black px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
                  />
                  <button
                    type="submit"
                    disabled={!newSourceTarget.trim()}
                    className="rounded-lg bg-cyan-400 px-3 py-1.5 text-xs font-bold text-zinc-950 hover:bg-cyan-300 disabled:opacity-50"
                  >
                    + Ekle
                  </button>
                </div>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-zinc-800 pt-2.5">
                <button
                  type="button"
                  disabled={isHunting || isDiscoveringSources || hunterSources.length === 0}
                  onClick={() => void runHunterScanAll('manual')}
                  className="flex-1 rounded-lg bg-emerald-400 px-3 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-300 disabled:opacity-50"
                >
                  {isHunting ? 'Yayinlar Dogrulaniyor...' : '🔄 Tara & Calisan Yayinlari Bul'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const next = !autoHuntEnabled;
                    setAutoHuntEnabledState(next);
                    setIptvAutoHuntEnabled(next);
                  }}
                  className={`rounded-lg border px-2.5 py-2 text-[11px] font-semibold ${
                    autoHuntEnabled
                      ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-100'
                      : 'border-zinc-700 bg-black text-zinc-400'
                  }`}
                  title="IPTV ekranina girdiginizde son taramadan 30 dk gectiyse arka planda otomatik yeniler"
                >
                  Oto: {autoHuntEnabled ? 'Acik' : 'Kapali'}
                </button>

                {hunterSources.some((s) => Boolean(s.lastError || s.autoDisabledReason)) && (
                  <button
                    type="button"
                    onClick={handleCleanStaleHunterSources}
                    className="rounded-lg border border-rose-500/45 bg-black px-2 py-2 text-[11px] font-semibold text-rose-300 hover:border-rose-400"
                    title="Terk edilmis (eski yil) ve kapali/hatali kaynaklari listeden sil"
                  >
                    🧹 Eskileri Sil
                  </button>
                )}
              </div>

              {hunterFeedback && (
                <p className="rounded-lg border border-cyan-500/30 bg-black/80 px-2.5 py-1.5 text-[11px] leading-snug text-cyan-200">
                  {hunterFeedback}
                </p>
              )}

              {hunterSources.length > 0 && (
                <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                  {hunterSources.map((src) => (
                    <div
                      key={src.id}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 ${
                        src.autoDisabledReason
                          ? 'border-rose-900/50 bg-black/50 opacity-75'
                          : 'border-zinc-800 bg-black/80'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-white">{src.label}</p>
                        <p className="truncate text-[10px] text-zinc-500">{src.rawTarget}</p>
                        {src.lastError ? (
                          <p className="line-clamp-2 text-[10px] leading-snug text-rose-300">
                            {src.lastError}
                          </p>
                        ) : (
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                            {typeof src.lastFoundCount === 'number' && (
                              <span className="text-emerald-300">
                                {src.lastFoundCount} taze aday
                              </span>
                            )}
                            {src.latestPostAt && (
                              <span className="text-cyan-300/90">
                                • Son paylasim: {formatIptvExpiryDate(src.latestPostAt)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            const next = hunterSources.map((x) =>
                              x.id === src.id
                                ? {
                                    ...x,
                                    enabled: !x.enabled,
                                    autoDisabledReason: !x.enabled ? undefined : x.autoDisabledReason,
                                  }
                                : x,
                            );
                            persistAndSetHunterSources(next);
                          }}
                          className={`rounded border px-2 py-0.5 text-[10px] ${
                            src.enabled
                              ? 'border-emerald-500/50 text-emerald-200'
                              : 'border-zinc-700 text-zinc-500'
                          }`}
                        >
                          {src.enabled ? 'Aktif' : 'Pasif'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = hunterSources.filter((x) => x.id !== src.id);
                            persistAndSetHunterSources(next);
                          }}
                          className="rounded border border-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-rose-400 hover:text-rose-300"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SOL SEKME 3: AKILLI & KENDI KENDINI ONARAN IPTV / MUZIK FAVORILERI */}
          {leftTab === 'favorites' && (
            <div className="space-y-2.5 rounded-xl border border-amber-500/30 bg-zinc-900/60 p-3 text-xs">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <p className="font-bold text-amber-200">
                    ★ Akilli Favoriler &amp; Muzik Istasyonu
                  </p>
                  {iptvFavorites.length > 0 && (
                    <button
                      type="button"
                      onClick={handleExportFavoritesM3u}
                      className="rounded-lg border border-zinc-700 bg-black px-2 py-0.5 text-[10.5px] font-semibold text-zinc-200 hover:border-amber-400 hover:text-amber-200"
                      title="Secili favorileri (yedekleriyle birlikte) .m3u yedek dosyasi olarak indir"
                    >
                      📥 .M3U Yedek
                    </button>
                  )}
                </div>
                <p className="text-[10.5px] leading-snug text-zinc-400">
                  Kanallari tek bir linke degil <strong>kanal kimligine</strong> baglar; link ucarsa
                  havuzdaki diger sunuculardan ve acik M3U kaynaklarindan otomatik onarir.
                </p>
              </div>

              {/* Kategori Haplari: Tumu | 🎵 Muzik | 📺 Canli | 🎬 VOD */}
              <div className="grid grid-cols-4 gap-1 rounded-lg border border-zinc-800 bg-black p-0.5 text-[10.5px]">
                {(
                  [
                    { key: 'all', label: `Tumu (${favCategoryCounts.all})` },
                    { key: 'music', label: `🎵 Muzik (${favCategoryCounts.music})` },
                    { key: 'live', label: `📺 Canli (${favCategoryCounts.live})` },
                    { key: 'vod', label: `🎬 VOD (${favCategoryCounts.vod})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={`fav-tab-${tab.key}`}
                    type="button"
                    onClick={() => setFavFilterTab(tab.key)}
                    className={`truncate rounded-md px-1.5 py-1 font-bold transition ${
                      favFilterTab === tab.key
                        ? 'bg-amber-400 text-zinc-950'
                        : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Oto-Onarim & Kalici Acik Muzik Omurgasi Butonlari */}
              <div className="flex flex-wrap items-center gap-1.5">
                {filteredFavorites.length > 0 && (
                  <button
                    type="button"
                    disabled={isHealingFavorites || Boolean(healingSingleFavKey)}
                    onClick={() => void handleHealVisibleFavorites()}
                    className="flex-1 rounded-lg border border-emerald-400/65 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-extrabold text-emerald-100 transition hover:border-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
                    title="Ucan linkleri taze sunuculardan onarir ve her kanal icin coklu yedek sunucu toplar"
                  >
                    {isHealingFavorites
                      ? '🩺 Onariliyor & Yedekleniyor...'
                      : `🩺 Onar & Coklu Yedekle (${filteredFavorites.length})`}
                  </button>
                )}

                {!hasEvergreenMusicPackInPool && (
                  <button
                    type="button"
                    onClick={handleAddEvergreenMusicSources}
                    className="rounded-lg border border-purple-400/60 bg-purple-500/15 px-2.5 py-1.5 text-[10.5px] font-bold text-purple-100 transition hover:border-purple-300 hover:bg-purple-500/25"
                    title="Gecici IPTV hesaplari kapansa bile muzik kanallarinin calismaya devam etmesi icin acik iptv-org Muzik & TR M3U kaynaklarini havuza sabitler"
                  >
                    🎵 +Acik Muzik Havuzu
                  </button>
                )}
              </div>

              {favStationFeedback && (
                <p className="rounded-lg border border-amber-400/35 bg-black/85 px-2.5 py-1.5 text-[10.5px] leading-snug text-amber-100">
                  {favStationFeedback}
                </p>
              )}

              {iptvFavorites.length === 0 ? (
                <p className="py-5 text-center text-[11px] text-zinc-500">
                  Sagdaki IPTV katalogunda begendiginiz muzik, TV veya film kartlarinin ☆ yildizina
                  basarak buraya ekleyin; sistem diger sunuculardaki yedeklerini otomatik toplar.
                </p>
              ) : filteredFavorites.length === 0 ? (
                <p className="py-5 text-center text-[11px] text-zinc-500">
                  Bu grupta henuz favori yok. Canli kanallardaki 🎵 simgesine basarak istediginiz
                  kanali Muzik grubuna alabilirsiniz.
                </p>
              ) : (
                <div className="max-h-[62vh] space-y-1.5 overflow-y-auto pr-1">
                  {filteredFavorites.map((fav) => {
                    const cat = resolveFavoriteCategory(fav);
                    const backupCount = fav.backupStreams?.length ?? 0;
                    const isSingleHealing = healingSingleFavKey === fav.favKey;
                    const isPromoting = promotingFavKey === fav.favKey;

                    return (
                      <div
                        key={fav.favKey}
                        className="rounded-xl border border-zinc-800 bg-black/85 p-2 transition hover:border-amber-400/55"
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <div
                            onClick={() => {
                              snapshotScrollAndItemBeforePlay(fav.favKey);
                              const builtTarget = buildAllPlayableUrlsForFavorite(fav);
                              const favQueue: IptvSiblingQueueEntry[] = filteredFavorites
                                .map((f) => {
                                  const b = buildAllPlayableUrlsForFavorite(f);
                                  return {
                                    itemId: f.favKey,
                                    title: f.cleanDisplayTitle || f.name,
                                    urls: b.urls,
                                    variantLabels: b.variantLabels,
                                    favoriteKey: f.favKey,
                                    isVod: f.kind === 'vod',
                                    poster: f.poster || undefined,
                                  };
                                })
                                .filter((entry) => entry.urls.length > 0);
                              const favIdx = favQueue.findIndex(
                                (entry) => entry.itemId === fav.favKey,
                              );
                              onLaunchIptvPlayback({
                                title: fav.cleanDisplayTitle || fav.name,
                                urls: builtTarget.urls,
                                variantLabels: builtTarget.variantLabels,
                                favoriteKey: fav.favKey,
                                isVod: fav.kind === 'vod',
                                poster: fav.poster || undefined,
                                siblingQueue: favQueue.length > 0 ? favQueue : undefined,
                                siblingIndex: favIdx >= 0 ? favIdx : 0,
                              });
                            }}
                            className="min-w-0 flex-1 cursor-pointer"
                          >
                            <p className="truncate font-bold text-white" title={fav.name}>
                              {cat === 'music' ? '🎵 ' : cat === 'vod' ? '🎬 ' : '📺 '}
                              {fav.cleanDisplayTitle || fav.name}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
                              <span className="max-w-[140px] truncate rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-zinc-300">
                                {fav.serverName}
                              </span>

                              {backupCount > 0 && (
                                <span
                                  className="rounded border border-emerald-500/45 bg-emerald-500/15 px-1.5 py-0.5 font-bold text-emerald-200"
                                  title={`${backupCount} farkli sunucudan hazir yedek bagli; ana link ucarsa kesintisiz yedekten acar`}
                                >
                                  🛡️ +{backupCount} Yedek
                                </span>
                              )}

                              {fav.healStatus === 'healed' && (
                                <span className="rounded border border-cyan-400/50 bg-cyan-500/15 px-1.5 py-0.5 font-semibold text-cyan-200">
                                  🩺 Onarildi
                                </span>
                              )}

                              {fav.healStatus === 'waiting_backup' && (
                                <span
                                  className="rounded border border-amber-400/55 bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-200"
                                  title="Son denemede aktif sunucu bulunamadi; favori silinmedi, yeni sunucu eklendiginde onarilir"
                                >
                                  🔍 Yedek Bekliyor
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              disabled={isHealingFavorites || isSingleHealing}
                              onClick={() => void handleHealSingleFavorite(fav)}
                              className="rounded px-1.5 py-0.5 text-[11px] text-emerald-300 hover:bg-zinc-900 disabled:opacity-40"
                              title="Bu kanalin linkini test et, ucmussa onar ve diger sunuculardan yedek topla"
                            >
                              {isSingleHealing ? '⏳' : '🩺'}
                            </button>

                            {fav.kind === 'live' && (
                              <button
                                type="button"
                                onClick={() => handleToggleFavoriteMusicTag(fav)}
                                className={`rounded px-1.5 py-0.5 text-[11px] ${
                                  cat === 'music'
                                    ? 'bg-purple-500/25 text-purple-200'
                                    : 'text-zinc-500 hover:bg-zinc-900 hover:text-purple-200'
                                }`}
                                title={
                                  cat === 'music'
                                    ? 'Muzik grubundan cikar (Normal Canli TV yap)'
                                    : '🎵 Muzik grubuna tasi'
                                }
                              >
                                🎵
                              </button>
                            )}

                            {fav.kind === 'live' && onPromoteFavoriteToLiveTv && (
                              <button
                                type="button"
                                disabled={isPromoting}
                                onClick={() => void handlePromoteFavoriteCardToLiveTv(fav)}
                                className="rounded px-1.5 py-0.5 text-[11px] text-cyan-300 hover:bg-zinc-900 disabled:opacity-40"
                                title={`Tum yedek linkleriyle birlikte ana 📺 Canli TV (${
                                  cat === 'music' ? 'Muzik' : 'TV'
                                }) ekranina kalici kanal olarak sabitle`}
                              >
                                {isPromoting ? '⏳' : '📺'}
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => handleToggleFavoriteAndSync(fav)}
                              className="rounded px-1.5 py-0.5 text-xs text-amber-300 hover:bg-zinc-900"
                              title="Favorilerden cikar"
                            >
                              ★
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </aside>

        {/* SAG SUTUN: TUM SUNUCULARDA ORTAK ARAMA SONUCLARI VEYA SECILI SUNUCU KLASOR GEZGINI */}
        <section className="min-w-0 space-y-3 rounded-2xl border border-zinc-800/90 bg-zinc-900/40 p-3 sm:p-4">
          {isGlobalSearchActive ? (
            <div className="space-y-3">
              {/* Ortak Arama Ust Bilgi & Kontrol Bari */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-extrabold text-white sm:text-base">
                      🔍 Tum Sunucularda Arama: &ldquo;{globalSubmittedQuery}&rdquo;
                    </h2>
                    {isGlobalSearching ? (
                      <span className="animate-pulse rounded-lg border border-emerald-400/60 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-200">
                        Taraniyor: {globalScannedCount}/{globalTargetServerCount} sunucu...
                      </span>
                    ) : (
                      <span className="rounded-lg border border-zinc-700 bg-black px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                        ✓ {globalScannedCount}/{globalTargetServerCount} sunucu tarandi •{' '}
                        {sortedGlobalResults.length} sonuc listelendi
                        {globalTotalMatchedCount > sortedGlobalResults.length
                          ? ` (toplam ${globalTotalMatchedCount} eslesme)`
                          : ''}
                      </span>
                    )}
                    {!isGlobalSearching && globalRemainingServers.length > 0 && (
                      <button
                        type="button"
                        onClick={handleContinueGlobalSearchWave}
                        className="rounded-lg border border-cyan-400/70 bg-cyan-500/15 px-2.5 py-0.5 text-[11px] font-bold text-cyan-100 hover:border-cyan-300 hover:bg-cyan-500/25"
                        title="Siradaki sunucu grubunu da tarayip mevcut sonuclarin uzerine ekler"
                      >
                        🔍 Kalan {globalRemainingServers.length} Sunucuyu da Tara
                      </button>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-zinc-400">
                    🇹🇷 Turkce / TR etiketli ve TR klasorundeki yayinlar tum sunucular genelinde en
                    basta siralanir (LOTR &harr; Yuzuklerin Efendisi gibi es anlamli aramalar aktiftir).
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPrioritizeTrFolders((v) => !v)}
                    className={`rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                      prioritizeTrFolders
                        ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-100'
                        : 'border-zinc-800 bg-black text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    🇹🇷 TR En Basta: {prioritizeTrFolders ? 'Acik' : 'Kapali'}
                  </button>

                  {iptvFavorites.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPrioritizeFavItems((v) => !v)}
                      className={`rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                        prioritizeFavItems
                          ? 'border-amber-400/75 bg-amber-500/20 text-amber-100'
                          : 'border-zinc-800 bg-black text-zinc-400 hover:text-amber-200'
                      }`}
                      title="Favorilediginiz kanallari hangi sunucuda olursa olsun en ustte gosterir"
                    >
                      ★ Favoriler Ustte: {prioritizeFavItems ? 'Acik' : 'Kapali'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setOnlySearchPlayableServers((v) => !v)}
                    className={`rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                      onlySearchPlayableServers
                        ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                        : 'border-zinc-800 bg-black text-zinc-400 hover:text-zinc-200'
                    }`}
                    title="Acikken kapali ve yayin-kilitli (🔒) sunuculari atlayip sadece calisan sunuculari hizli tarar"
                  >
                    {onlySearchPlayableServers ? '⚡ Sadece Calisan Sunucular' : 'Tum Havuz'}
                  </button>

                  <button
                    type="button"
                    onClick={closeGlobalSearch}
                    className="rounded-xl border border-zinc-700 bg-black px-3 py-1.5 text-xs font-bold text-zinc-200 hover:border-emerald-400 hover:text-white"
                  >
                    ← Klasor Gezginine Don
                  </button>
                </div>
              </div>

              {/* Tur Filtre Sekmeleri: Tumu | Canli | Film | Dizi */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: 'all', label: `Tumu (${globalKindCounts.all})` },
                    { key: 'live', label: `📺 Canli (${globalKindCounts.live})` },
                    { key: 'vod', label: `🎬 Film (${globalKindCounts.vod})` },
                    { key: 'series', label: `📚 Dizi (${globalKindCounts.series})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={`g-kind-${tab.key}`}
                    type="button"
                    onClick={() => setGlobalKindFilter(tab.key)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                      globalKindFilter === tab.key
                        ? 'border-emerald-400 bg-emerald-400 text-zinc-950'
                        : 'border-zinc-800 bg-black text-zinc-300 hover:border-zinc-600 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Eslesme Bulunan Sunucu Filtre Haplari */}
              {globalServerBreakdown.length > 1 && (
                <div className="flex max-h-24 flex-wrap items-center gap-1.5 overflow-y-auto rounded-xl border border-zinc-800/80 bg-black/60 p-2">
                  <button
                    type="button"
                    onClick={() => setGlobalServerFilterId('all')}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                      globalServerFilterId === 'all'
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white'
                    }`}
                  >
                    Tum Sunucular ({globalServerBreakdown.length})
                  </button>
                  {globalServerBreakdown.map((sb) => (
                    <button
                      key={`g-srv-${sb.id}`}
                      type="button"
                      onClick={() =>
                        setGlobalServerFilterId((prev) => (prev === sb.id ? 'all' : sb.id))
                      }
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                        globalServerFilterId === sb.id
                          ? 'border-emerald-400 bg-emerald-500/25 text-emerald-100'
                          : sb.trCount > 0
                          ? 'border-cyan-500/35 bg-cyan-950/30 text-cyan-100 hover:border-cyan-400'
                          : 'border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:text-white'
                      }`}
                    >
                      📡 {sb.name} ({sb.count}
                      {sb.trCount > 0 ? ` • 🇹🇷${sb.trCount}` : ''})
                    </button>
                  ))}
                </div>
              )}

              {/* Ortak Arama Sonuc Izgarasi (webOS 60-Kart Bellek Korumali + Kumanda Odakli) */}
              {renderedGlobalResults.length === 0 ? (
                isGlobalSearching ? (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
                    {Array.from({ length: 10 }).map((_, idx) => (
                      <div
                        key={`g-skel-${idx}`}
                        className="h-44 animate-pulse rounded-xl border border-zinc-800 bg-zinc-900/60"
                      />
                    ))}
                  </div>
                ) : (
                  <p className="py-12 text-center text-xs text-zinc-400">
                    &ldquo;{globalSubmittedQuery}&rdquo; icin taranan sunucularda sonuc bulunamadi.
                  </p>
                )
              ) : (
                <>
                <div
                  className={
                    isCompactLiveGridActive
                      ? 'grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3'
                      : 'grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5'
                  }
                >
                  {renderedGlobalResults.map((item, cardIdx) => {
                    const isTvFocused = iptvFocusZone === 'grid' && focusedCardIndex === cardIdx;
                    const favKey = `${item.kind}:${item.streamUrl || item.id}`;
                    const matchedFav = findMatchingFavoriteForCatalogItem(item);
                    const isFav = Boolean(matchedFav);
                    const nightBadge = readNightBadgeForCatalogItem(item);
                    const extUpper = (item.ext || 'm3u8').toUpperCase();
                    const isTr = isTurkishPriorityItem(item);
                    const isLastPlayed = lastPlayedItemId === item.id;
                    const srvName = item.serverName || selectedServer?.name || 'IPTV';

                    if (item.kind === 'live' && isCompactLiveGridActive) {
                      return (
                        <div
                          key={item.id}
                          ref={(node) => {
                            itemCardRefs.current[item.id] = node;
                          }}
                          onClick={() => {
                            setIptvFocusZone('grid');
                            setFocusedCardIndex(cardIdx);
                            lastRememberedGridIndexRef.current = cardIdx;
                            handleOpenItem(item, visibleGlobalResults);
                          }}
                          className={`flex cursor-pointer items-center justify-between gap-2.5 rounded-xl border p-2.5 transition ${
                            isTvFocused
                              ? 'border-emerald-400 bg-emerald-950/35 ring-2 ring-emerald-400 ring-offset-2 ring-offset-black'
                              : isLastPlayed
                              ? 'border-cyan-400 bg-cyan-950/30 ring-1 ring-cyan-400/50'
                              : isFav
                              ? 'border-amber-400/55 bg-amber-950/15 hover:border-amber-300'
                              : isTr
                              ? 'border-emerald-500/40 bg-black/85 hover:border-emerald-400'
                              : 'border-zinc-800 bg-black/75 hover:border-zinc-600'
                          }`}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900">
                              {item.poster ? (
                                <img
                                  src={item.poster}
                                  alt=""
                                  loading="lazy" decoding="async"
                                  className="h-full w-full object-contain"
                                  onError={(ev) => {
                                    (ev.currentTarget as HTMLImageElement).style.display = 'none';
                                  }}
                                />
                              ) : (
                                <span className="text-sm">📺</span>
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <p className="line-clamp-2 text-xs font-bold text-white">
                                {isTr ? '🇹🇷 ' : ''}
                                {item.name}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
                                {isFav && (
                                  <span className="rounded border border-amber-400/60 bg-amber-500/15 px-1.5 py-0.5 font-bold text-amber-200">
                                    ★ Favorim
                                  </span>
                                )}
                                <span className="max-w-[170px] truncate rounded border border-emerald-500/35 bg-emerald-950/35 px-1.5 py-0.5 font-semibold text-emerald-200">
                                  📡 {srvName}
                                </span>
                                {item.group && (
                                  <span className="max-w-[140px] truncate rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-zinc-400">
                                    {item.group}
                                  </span>
                                )}
                                {isLastPlayed && (
                                  <span className="font-bold text-cyan-300">▶ Son Acilan</span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div
                            className="flex shrink-0 items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                handleToggleFavoriteAndSync({
                                    favKey,
                                    name: item.name,
                                    poster: item.poster,
                                    kind: 'live',
                                    group: item.group,
                                    ext: item.ext,
                                    streamUrl: item.streamUrl,
                                    fallbackTsUrl: item.fallbackTsUrl,
                                    serverName: srvName,
                                  })
                              }
                              className={`rounded px-1.5 py-1 text-xs ${
                                isFav ? 'text-amber-400' : 'text-zinc-500 hover:text-amber-300'
                              }`}
                            >
                              {isFav ? '★' : '☆'}
                            </button>
                            {canCastToTv && (
                              <button
                                type="button"
                                onClick={() => {
                                  const urls = prepareIptvStreamUrlsForPlayer(
                                    item.streamUrl,
                                    item.fallbackTsUrl,
                                  );
                                  onCastIptvStreamToTv({ urls, title: item.name });
                                }}
                                className="rounded border border-emerald-500/50 bg-emerald-500/15 px-2 py-1 text-[11px] font-semibold text-emerald-200"
                                title="TV ekranina gonder"
                              >
                                📺
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    }

                    // Karisik veya VOD/Dizi Poster Karti (Canli + Film + Dizi bir aradayken uyumlu poster gorunumu)
                    return (
                      <article
                        key={item.id}
                        ref={(node) => {
                          itemCardRefs.current[item.id] = node;
                        }}
                        onClick={() => {
                            setIptvFocusZone('grid');
                            setFocusedCardIndex(cardIdx);
                            lastRememberedGridIndexRef.current = cardIdx;
                            handleOpenItem(item, visibleGlobalResults);
                          }}
                        className={`group flex cursor-pointer flex-col overflow-hidden rounded-xl border transition hover:-translate-y-0.5 ${
                          isTvFocused
                            ? 'border-emerald-400 bg-emerald-950/25 ring-2 ring-emerald-400 ring-offset-2 ring-offset-black'
                            : isLastPlayed
                            ? 'border-cyan-400 bg-cyan-950/25 ring-2 ring-cyan-400/60'
                            : isTr
                            ? 'border-emerald-500/45 bg-black/85 hover:border-emerald-400'
                            : 'border-zinc-800 bg-black/80 hover:border-zinc-600'
                        }`}
                      >
                        <div
                          className={`relative aspect-[2/3] w-full overflow-hidden bg-gradient-to-br ${getPosterFallbackGradient(
                            item.name,
                          )}`}
                        >
                          {item.poster ? (
                            <img
                              src={item.poster}
                              alt={item.name}
                              loading="lazy" decoding="async"
                              className={`h-full w-full transition duration-300 group-hover:scale-[1.03] ${
                                item.kind === 'live' ? 'object-contain p-4' : 'object-cover'
                              }`}
                              onError={(ev) => {
                                (ev.currentTarget as HTMLImageElement).style.display = 'none';
                              }}
                            />
                          ) : (
                            <div className="flex h-full flex-col items-center justify-center p-3 text-center">
                              <span className="text-2xl">
                                {item.kind === 'live'
                                  ? '📺'
                                  : item.kind === 'series'
                                  ? '📚'
                                  : '🎬'}
                              </span>
                              <span className="mt-2 line-clamp-4 text-xs font-bold text-white/90">
                                {item.name}
                              </span>
                            </div>
                          )}

                          <div className="absolute inset-x-2 top-2 flex items-start justify-between gap-1">
                            <div className="flex flex-col items-start gap-1">
                              <div className="flex flex-wrap items-center gap-1">
                                {isTr && (
                                  <span className="rounded border border-emerald-400/70 bg-zinc-950/90 px-1.5 py-0.5 text-[9.5px] font-extrabold text-emerald-200">
                                    🇹🇷 TR
                                  </span>
                                )}
                                <span
                                  className={`rounded border px-1.5 py-0.5 text-[9.5px] font-extrabold ${
                                    item.kind === 'live'
                                      ? 'border-cyan-400/60 bg-zinc-950/90 text-cyan-200'
                                      : item.kind === 'series'
                                      ? 'border-purple-400/60 bg-zinc-950/90 text-purple-200'
                                      : extUpper === 'MP4'
                                      ? 'border-emerald-400/60 bg-zinc-950/90 text-emerald-300'
                                      : 'border-amber-400/60 bg-zinc-950/90 text-amber-200'
                                  }`}
                                >
                                  {item.kind === 'live'
                                    ? 'CANLI'
                                    : item.kind === 'series'
                                    ? 'DIZI'
                                    : extUpper}
                                </span>
                              </div>

                              {nightBadge && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setInspectedNightVod({ item, badgeInfo: nightBadge });
                                  }}
                                  title={`${nightBadge.badge}${
                                    nightBadge.shieldTags.length > 0
                                      ? ` • ${nightBadge.shieldTags.join(' • ')}`
                                      : ''
                                  } — Icerigi okumak icin tiklayin`}
                                  className={`rounded-md border px-1.5 py-0.5 text-[9.5px] font-extrabold shadow transition ${getNightBadgeVisualClasses(
                                    nightBadge.tier,
                                  )}`}
                                >
                                  {nightBadge.badge}
                                </button>
                              )}
                            </div>

                            {item.kind !== 'series' && (
                              <div className="flex items-center gap-1">
                                {isFav && (
                                  <span className="rounded border border-amber-400/65 bg-zinc-950/90 px-1.5 py-0.5 text-[9.5px] font-extrabold text-amber-200">
                                    ★ FAVORIM
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleToggleFavoriteAndSync({
                                      favKey,
                                      name: item.name,
                                      poster: item.poster,
                                      kind: item.kind === 'live' ? 'live' : 'vod',
                                      group: item.group,
                                      ext: item.ext,
                                      streamUrl: item.streamUrl,
                                      fallbackTsUrl: item.fallbackTsUrl,
                                      serverName: srvName,
                                    });
                                  }}
                                  className={`rounded bg-zinc-950/85 px-1.5 py-0.5 text-xs ${
                                    isFav ? 'text-amber-400' : 'text-zinc-400 hover:text-amber-300'
                                  }`}
                                >
                                  {isFav ? '★' : '☆'}
                                </button>
                              </div>
                            )}
                          </div>

                          {(() => {
                            const vodProg =
                              item.kind === 'vod'
                                ? vodProgressMap[
                                    buildIptvVodProgressKey({
                                      rawTitle: item.name,
                                      itemId: item.id,
                                      year: item.year,
                                    })
                                  ]
                                : undefined;
                            const pct =
                              vodProg && vodProg.dur > 0
                                ? Math.min(98, Math.max(4, Math.round((vodProg.pos / vodProg.dur) * 100)))
                                : 0;
                            return (
                              <>
                                {vodProg && vodProg.pos >= 8 ? (
                                  <span className="absolute bottom-2.5 left-2 rounded border border-cyan-400/75 bg-zinc-950/95 px-1.5 py-0.5 text-[10px] font-extrabold text-cyan-200">
                                    ▶ {formatDurationClock(vodProg.pos)}
                                  </span>
                                ) : isLastPlayed ? (
                                  <span className="absolute bottom-2 left-2 rounded border border-cyan-400/60 bg-zinc-950/90 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200">
                                    ▶ Son Acilan
                                  </span>
                                ) : (
                                  item.rating && (
                                    <span className="absolute bottom-2 left-2 rounded border border-amber-400/40 bg-zinc-950/90 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                                      ★ {item.rating}
                                    </span>
                                  )
                                )}
                                {pct > 0 && (
                                  <div className="absolute inset-x-0 bottom-0 h-1 bg-zinc-950/90">
                                    <div
                                      className="h-full bg-cyan-400"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                )}
                              </>
                            );
                          })()}

                          {canCastToTv && item.kind !== 'series' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const urls = prepareIptvStreamUrlsForPlayer(
                                  item.streamUrl,
                                  item.fallbackTsUrl,
                                );
                                onCastIptvStreamToTv({ urls, title: item.name });
                              }}
                              className="absolute bottom-2 right-2 rounded border border-emerald-400/60 bg-zinc-950/90 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/20"
                              title="TV ekraninda ac"
                            >
                              📺 TV
                            </button>
                          )}
                        </div>

                        <div className="flex flex-1 flex-col justify-between gap-1.5 p-2.5">
                          <p className="line-clamp-2 text-xs font-semibold leading-snug text-zinc-100 group-hover:text-white">
                            {item.name}
                          </p>
                          <div className="space-y-0.5 text-[10px]">
                            <p className="truncate font-semibold text-emerald-300">
                              📡 {srvName}
                            </p>
                            {item.group && (
                              <p className="truncate text-zinc-500">{item.group}</p>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>

                {visibleGlobalResults.length > renderedGlobalResults.length && (
                  <div className="flex justify-center pt-2">
                    <button
                      type="button"
                      onClick={handleLoadMoreGlobalItems}
                      className="rounded-xl border border-emerald-400/60 bg-emerald-500/15 px-5 py-2 text-xs font-bold text-emerald-100 transition hover:border-emerald-300 hover:bg-emerald-500/25"
                    >
                      Daha Fazla Sonuc Yukle (+{TV_PAGE_RENDER_BATCH} • Gosterilen:{' '}
                      {renderedGlobalResults.length}/{visibleGlobalResults.length})
                    </button>
                  </div>
                )}
                </>
              )}
            </div>
          ) : !selectedServer ? (
            <div className="flex min-h-[420px] flex-col items-center justify-center p-6 text-center">
              <p className="text-3xl">📡</p>
              <h2 className="mt-2 text-base font-bold text-white sm:text-lg">
                IPTV Klasor &amp; VOD Gezgini Hazir
              </h2>
              <p className="mt-1 max-w-md text-xs leading-relaxed text-zinc-400">
                Soldaki kutuya herhangi bir <strong>.m3u</strong> linki,{' '}
                <strong>get.php?username=...</strong> adresi veya Telegram/Forum{' '}
                <strong>Host + User + Pass</strong> mesaji yapistirin; dev dosyalar indirilmeden
                klasorler burada tiklanabilir olarak acilir.
              </p>
            </div>
          ) : (
            <>
              {/* Secili Sunucu Ust Bar & Tur Secimi (Filmler | Diziler | Canli Kanallar) */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate text-sm font-extrabold text-white sm:text-base">
                      📡 {selectedServer.name}
                    </h2>
                    <button
                      type="button"
                      onClick={handleForceReloadActiveCatalog}
                      className="rounded-lg border border-zinc-700 bg-black px-2 py-0.5 text-[11px] font-semibold text-zinc-300 hover:border-cyan-400 hover:text-cyan-200"
                      title="Bu sunucunun klasor ve icerik listesini sunucudan yeniden cek"
                    >
                      ↻ Listeyi Yenile
                    </button>
                  </div>
                  <p className="mt-0.5 text-[11px] text-zinc-400">
                    {selectedServer.kind === 'portal'
                      ? `STB Portal Klasor Modu • ${
                          selectedServer.macs?.length ?? 1
                        } Yedekli MAC Havuzu${
                          selectedServer.health?.workingSampleName
                            ? ` • Ornek: ${selectedServer.health.workingSampleName}`
                            : ''
                        }`
                      : selectedServer.kind === 'xtream'
                      ? selectedServer.health?.workingSampleName
                        ? `Dogrulanan ornek yayin: ${selectedServer.health.workingSampleName}`
                        : 'Hizli Xtream API Klasor Modu (Konum hafizali)'
                      : `M3U Klasor Modu (${rawM3uAllItems.length} kayit • Konum hafizali)`}
                  </p>
                </div>

                {isApiCatalogIptvServer(selectedServer) && (
                  <div className="flex items-center gap-1 rounded-xl border border-zinc-800 bg-black p-1 text-xs">
                    {(
                      [
                        { key: 'vod', label: '🎬 VOD Filmler' },
                        { key: 'series', label: '📚 Diziler' },
                        { key: 'live', label: '📺 Canli Kanallar' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.key}
                        type="button"
                        onClick={() => handleChangeBrowseKind(mode.key)}
                        className={`rounded-lg px-3 py-1.5 font-bold transition ${
                          browseKind === mode.key
                            ? 'bg-emerald-400 text-zinc-950'
                            : 'text-zinc-300 hover:bg-zinc-900'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Klasor Arama + Opsiyonel TR Siralama + Icerik Arama Satiri */}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={folderSearch}
                  onChange={(e) => setFolderSearch(e.target.value)}
                  placeholder="Klasor filtrele (orn: TR, Spor, Sinema, Belgesel, 4K)..."
                  className="w-56 rounded-xl border border-zinc-800 bg-black px-3 py-1.5 text-xs text-zinc-100 outline-none focus:border-emerald-400"
                />

                <button
                  type="button"
                  onClick={() => setPrioritizeTrFolders((v) => !v)}
                  className={`rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                    prioritizeTrFolders
                      ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-100'
                      : 'border-zinc-800 bg-black text-zinc-400 hover:text-zinc-200'
                  }`}
                  title="Isterseniz TR klasorlerini uste alir; kapaliyken sunucunun orijinal siralama duzeni korunur"
                >
                  🇹🇷 TR Ustte: {prioritizeTrFolders ? 'Acik' : 'Orijinal Sira'}
                </button>

                {isSecretSessionUnlocked && !isCurrentFolderExplicitAdult && (browseKind === 'vod' || browseKind === 'series') && (
                  <button
                    type="button"
                    onClick={() => setOnlyShowNightBadgedVods((v) => !v)}
                    className={`rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                      onlyShowNightBadgedVods
                        ? 'border-rose-400 bg-rose-500 font-extrabold text-white'
                        : folderNightBadgeMatchCount > 0
                        ? 'border-rose-400/70 bg-rose-500/15 text-rose-100 hover:border-rose-300'
                        : 'border-zinc-800 bg-black text-rose-200/80 hover:border-rose-400/60'
                    }`}
                    title="Gece Modu acikken bu klasordeki normal filmler otomatik taranir; tiklayinca sadece 🔥 Cazibeli / 💋 Acik Sahne / 🔞 Yogun Erotizm etiketli yapimlari suzer"
                  >
                    🌙 Gece Etiketli
                    {folderNightBadgeMatchCount > 0 ? ` (${folderNightBadgeMatchCount})` : ''}
                    {nightScanProgress
                      ? ` • ⏳ ${nightScanProgress.done}/${nightScanProgress.total}`
                      : ''}
                  </button>
                )}

                {iptvFavorites.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setPrioritizeFavItems((v) => !v)}
                      className={`rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                        prioritizeFavItems
                          ? 'border-amber-400/75 bg-amber-500/20 text-amber-100'
                          : 'border-zinc-800 bg-black text-zinc-400 hover:text-amber-200'
                      }`}
                      title="Baska bir sunucudan favorilediginiz kanallari bu sunucuda da tanir ve klasorun en ustune cikarir"
                    >
                      ★ Favoriler Ustte: {prioritizeFavItems ? 'Acik' : 'Kapali'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setOnlyShowFavItems((v) => !v)}
                      className={`rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                        onlyShowFavItems
                          ? 'border-amber-400 bg-amber-400 font-bold text-zinc-950'
                          : folderFavMatchCount > 0
                          ? 'border-amber-500/45 bg-amber-950/25 text-amber-200 hover:border-amber-400'
                          : 'border-zinc-800 bg-black text-zinc-400 hover:text-amber-200'
                      }`}
                      title="Secili klasorde yalnizca favorilediginiz kanallari filtreler"
                    >
                      ★ Sadece Favorim{folderFavMatchCount > 0 ? ` (${folderFavMatchCount})` : ''}
                    </button>
                  </>
                )}

                <input
                  type="search"
                  value={itemSearch}
                  onChange={(e) => setItemSearch(e.target.value)}
                  placeholder={
                    isApiCatalogIptvServer(selectedServer)
                      ? 'Secili klasorde film / dizi / kanal ara...'
                      : 'Tum M3U listesinde aninda ara...'
                  }
                  className="min-w-[200px] flex-1 rounded-xl border border-zinc-800 bg-black px-3 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
                />
              </div>

              {/* Klasor / Kategori Haplari */}
              {isLoadingFolders ? (
                <p className="py-4 text-xs text-emerald-300">Sunucu klasorleri okunuyor...</p>
              ) : (
                folders.length > 0 && (
                  <div
                    ref={foldersScrollRef}
                    className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-zinc-800/80 bg-black/60 p-2"
                  >
                    {!isApiCatalogIptvServer(selectedServer) && (
                      <button
                        type="button"
                        onClick={() => handleSelectFolder('__all__')}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                          selectedFolderId === '__all__'
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white'
                        }`}
                      >
                        Tum Liste ({rawM3uAllItems.length})
                      </button>
                    )}

                    {visibleFolders.map((folder, fIdx) => {
                      const active = folder.id === selectedFolderId;
                      const isFolderFocused =
                        iptvFocusZone === 'folders' && focusedFolderIndex === fIdx;
                      return (
                        <button
                          key={folder.id}
                          ref={(node) => {
                            folderBtnRefs.current[folder.id] = node;
                          }}
                          type="button"
                          onClick={() => {
                            setIptvFocusZone('folders');
                            setFocusedFolderIndex(fIdx);
                            handleSelectFolder(folder.id);
                          }}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                            isFolderFocused
                              ? 'border-cyan-300 bg-cyan-500/30 text-white ring-2 ring-cyan-300'
                              : active
                              ? 'border-emerald-400 bg-emerald-500/25 text-emerald-100'
                              : folder.isTurkishPriority && prioritizeTrFolders
                              ? 'border-cyan-500/35 bg-cyan-950/30 text-cyan-100 hover:border-cyan-400'
                              : 'border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:border-zinc-600 hover:text-white'
                          }`}
                        >
                          {folder.name}
                        </button>
                      );
                    })}
                  </div>
                )
              )}

              {catalogError && (
                <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {catalogError}
                </p>
              )}

              {/* Tiklanabilir Icerik Izgarasi (Sahte Ayraclar Oldugu Yerde Korunur!) */}
              {isLoadingItems ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
                  {Array.from({ length: 10 }).map((_, idx) => (
                    <div
                      key={`iptv-skel-${idx}`}
                      className="h-44 animate-pulse rounded-xl border border-zinc-800 bg-zinc-900/60"
                    />
                  ))}
                </div>
              ) : renderedFolderItems.length === 0 ? (
                <div className="space-y-2 py-10 text-center text-xs text-zinc-500">
                  <p>
                    {onlyShowNightBadgedVods
                      ? 'Bu klasorde simdilik Gece Modu (🔥 / 💋 / 🔞) etiketi alan yapim bulunamadi.'
                      : onlyShowFavItems
                      ? 'Bu klasorde favorilerinizle eslesen kanal bulunamadi.'
                      : 'Bu klasorde gosterilecek icerik bulunamadi.'}
                  </p>
                  {(onlyShowFavItems || onlyShowNightBadgedVods) && (
                    <button
                      type="button"
                      onClick={() => {
                        setOnlyShowFavItems(false);
                        setOnlyShowNightBadgedVods(false);
                      }}
                      className="rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-200 hover:border-amber-300"
                    >
                      Tum Klasor Icerigini Goster
                    </button>
                  )}
                </div>
              ) : (
                <>
                <div
                  className={
                    browseKind === 'live' && isApiCatalogIptvServer(selectedServer)
                      ? 'grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3'
                      : 'grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5'
                  }
                >
                  {renderedFolderItems.map((item, cardIdx) => {
                    const isTvFocused = iptvFocusZone === 'grid' && focusedCardIndex === cardIdx;
                    const favKey = `${item.kind}:${item.streamUrl || item.id}`;
                    const matchedFav = findMatchingFavoriteForCatalogItem(item);
                    const isFav = Boolean(matchedFav);
                    const nightBadge = readNightBadgeForCatalogItem(item);
                    const extUpper = (item.ext || 'm3u8').toUpperCase();
                    const isSeparatorRow = isFakeSeparatorItemTitle(item.name);
                    const isLastPlayed = lastPlayedItemId === item.id;

                    // Canli Kanal Kompakt Satir Karti (Sahte Ayraclar Belirgin Baslik Gibi Korunur!)
                    if (item.kind === 'live') {
                      return (
                        <div
                          key={item.id}
                          ref={(node) => {
                            itemCardRefs.current[item.id] = node;
                          }}
                          onClick={() => {
                            setIptvFocusZone('grid');
                            setFocusedCardIndex(cardIdx);
                            lastRememberedGridIndexRef.current = cardIdx;
                            handleOpenItem(item, visibleItems);
                          }}
                          className={`flex cursor-pointer items-center justify-between gap-2.5 rounded-xl border p-2.5 transition ${
                            isTvFocused
                              ? 'border-emerald-400 bg-emerald-950/35 ring-2 ring-emerald-400 ring-offset-2 ring-offset-black'
                              : isLastPlayed
                              ? 'border-cyan-400 bg-cyan-950/30 ring-1 ring-cyan-400/50'
                              : isSeparatorRow
                              ? 'border-amber-500/45 bg-amber-950/20 hover:border-amber-400'
                              : isFav
                              ? 'border-amber-400/55 bg-amber-950/15 hover:border-amber-300'
                              : 'border-zinc-800 bg-black/80 hover:border-emerald-400/80'
                          }`}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <div
                              className={`flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border ${
                                isSeparatorRow
                                  ? 'border-amber-500/40 bg-amber-500/10'
                                  : 'border-zinc-800 bg-zinc-900'
                              }`}
                            >
                              {item.poster && !isSeparatorRow ? (
                                <img
                                  src={item.poster}
                                  alt=""
                                  loading="lazy" decoding="async"
                                  className="h-full w-full object-contain"
                                  onError={(ev) => {
                                    (ev.currentTarget as HTMLImageElement).style.display = 'none';
                                  }}
                                />
                              ) : (
                                <span className="text-sm">{isSeparatorRow ? '🏷️' : '📺'}</span>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p
                                className={`line-clamp-2 text-xs font-bold ${
                                  isSeparatorRow ? 'text-amber-200' : 'text-white'
                                }`}
                              >
                                {item.name}
                              </p>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                                {isSeparatorRow && (
                                  <span className="font-semibold text-amber-300/90">
                                    Kategori / Bolum Ayraci
                                  </span>
                                )}
                                {isFav && !isSeparatorRow && (
                                  <span
                                    className="rounded border border-amber-400/60 bg-amber-500/15 px-1.5 py-0.5 font-bold text-amber-200"
                                    title="Evrensel Favori • Tum eski ve yeni sunucularda otomatik taninir"
                                  >
                                    ★ Favorim
                                  </span>
                                )}
                                {isLastPlayed && (
                                  <span className="font-bold text-cyan-300">▶ Son Acilan</span>
                                )}
                                {item.group && (
                                  <span className="truncate text-zinc-500">{item.group}</span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div
                            className="flex shrink-0 items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                handleToggleFavoriteAndSync({
                                    favKey,
                                    name: item.name,
                                    poster: item.poster,
                                    kind: 'live',
                                    group:
                                      item.group ||
                                      folders.find((f) => f.id === selectedFolderId)?.name,
                                    ext: item.ext,
                                    streamUrl: item.streamUrl,
                                    fallbackTsUrl: item.fallbackTsUrl,
                                    serverName: selectedServer.name,
                                  })
                              }
                              className={`rounded px-1.5 py-1 text-xs ${
                                isFav ? 'text-amber-400' : 'text-zinc-500 hover:text-amber-300'
                              }`}
                            >
                              {isFav ? '★' : '☆'}
                            </button>
                            {canCastToTv && (
                              <button
                                type="button"
                                onClick={() => {
                                  const urls = prepareIptvStreamUrlsForPlayer(
                                    item.streamUrl,
                                    item.fallbackTsUrl,
                                  );
                                  onCastIptvStreamToTv({ urls, title: item.name });
                                }}
                                className="rounded border border-emerald-500/50 bg-emerald-500/15 px-2 py-1 text-[11px] font-semibold text-emerald-200"
                                title="TV ekranina gonder"
                              >
                                📺
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    }

                    // VOD Film veya Dizi Poster Karti (Sahte Ayraclar Yine Katalogda Korunur!)
                    return (
                      <article
                        key={item.id}
                        ref={(node) => {
                          itemCardRefs.current[item.id] = node;
                        }}
                        onClick={() => {
                            setIptvFocusZone('grid');
                            setFocusedCardIndex(cardIdx);
                            lastRememberedGridIndexRef.current = cardIdx;
                            handleOpenItem(item, visibleItems);
                          }}
                        className={`group flex cursor-pointer flex-col overflow-hidden rounded-xl border transition hover:-translate-y-0.5 ${
                          isTvFocused
                            ? 'border-emerald-400 bg-emerald-950/25 ring-2 ring-emerald-400 ring-offset-2 ring-offset-black'
                            : isLastPlayed
                            ? 'border-cyan-400 bg-cyan-950/25 ring-2 ring-cyan-400/60'
                            : isSeparatorRow
                            ? 'border-amber-500/50 bg-amber-950/20 hover:border-amber-400'
                            : nightBadge
                            ? 'border-rose-500/60 bg-black/85 hover:border-rose-400'
                            : 'border-zinc-800 bg-black/80 hover:border-emerald-400/80'
                        }`}
                      >
                        <div
                          className={`relative aspect-[2/3] w-full overflow-hidden bg-gradient-to-br ${getPosterFallbackGradient(
                            item.name,
                          )}`}
                        >
                          {item.poster && !isSeparatorRow ? (
                            <img
                              src={item.poster}
                              alt={item.name}
                              loading="lazy" decoding="async"
                              className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                              onError={(ev) => {
                                (ev.currentTarget as HTMLImageElement).style.display = 'none';
                              }}
                            />
                          ) : (
                            <div className="flex h-full flex-col items-center justify-center p-3 text-center">
                              <span className="text-2xl">
                                {isSeparatorRow ? '🏷️' : item.kind === 'series' ? '📚' : '🎬'}
                              </span>
                              <span
                                className={`mt-2 line-clamp-4 text-xs font-bold ${
                                  isSeparatorRow ? 'text-amber-200' : 'text-white/90'
                                }`}
                              >
                                {item.name}
                              </span>
                            </div>
                          )}

                          <div className="absolute inset-x-2 top-2 flex items-start justify-between gap-1">
                            <div className="flex flex-col items-start gap-1">
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[9.5px] font-extrabold ${
                                  isSeparatorRow
                                    ? 'border-amber-400/60 bg-zinc-950/90 text-amber-200'
                                    : extUpper === 'MP4'
                                    ? 'border-emerald-400/60 bg-zinc-950/90 text-emerald-300'
                                    : extUpper === 'MKV'
                                    ? 'border-amber-400/60 bg-zinc-950/90 text-amber-200'
                                    : 'border-cyan-400/60 bg-zinc-950/90 text-cyan-200'
                                }`}
                              >
                                {isSeparatorRow
                                  ? 'AYRAC'
                                  : item.kind === 'series'
                                  ? 'DIZI'
                                  : extUpper}
                              </span>

                              {nightBadge && !isSeparatorRow && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setInspectedNightVod({ item, badgeInfo: nightBadge });
                                  }}
                                  title={`${nightBadge.badge}${
                                    nightBadge.shieldTags.length > 0
                                      ? ` • ${nightBadge.shieldTags.join(' • ')}`
                                      : ''
                                  } — Icerigi okumak icin tiklayin`}
                                  className={`rounded-md border px-1.5 py-0.5 text-[9.5px] font-extrabold shadow transition ${getNightBadgeVisualClasses(
                                    nightBadge.tier,
                                  )}`}
                                >
                                  {nightBadge.badge}
                                </button>
                              )}
                            </div>

                            {item.kind === 'vod' && (
                              <div className="flex items-center gap-1">
                                {isFav && (
                                  <span className="rounded border border-amber-400/65 bg-zinc-950/90 px-1.5 py-0.5 text-[9.5px] font-extrabold text-amber-200">
                                    ★ FAVORIM
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleToggleFavoriteAndSync({
                                      favKey,
                                      name: item.name,
                                      poster: item.poster,
                                      kind: 'vod',
                                      ext: item.ext,
                                      streamUrl: item.streamUrl,
                                      serverName: selectedServer.name,
                                    });
                                  }}
                                  className={`rounded bg-zinc-950/85 px-1.5 py-0.5 text-xs ${
                                    isFav ? 'text-amber-400' : 'text-zinc-400 hover:text-amber-300'
                                  }`}
                                >
                                  {isFav ? '★' : '☆'}
                                </button>
                              </div>
                            )}
                          </div>

                          {(() => {
                            const vodProg =
                              item.kind === 'vod'
                                ? vodProgressMap[
                                    buildIptvVodProgressKey({
                                      rawTitle: item.name,
                                      itemId: item.id,
                                      year: item.year,
                                    })
                                  ]
                                : undefined;
                            const pct =
                              vodProg && vodProg.dur > 0
                                ? Math.min(98, Math.max(4, Math.round((vodProg.pos / vodProg.dur) * 100)))
                                : 0;
                            return (
                              <>
                                {vodProg && vodProg.pos >= 8 ? (
                                  <span className="absolute bottom-2.5 left-2 rounded border border-cyan-400/75 bg-zinc-950/95 px-1.5 py-0.5 text-[10px] font-extrabold text-cyan-200">
                                    ▶ {formatDurationClock(vodProg.pos)}
                                  </span>
                                ) : isLastPlayed ? (
                                  <span className="absolute bottom-2 left-2 rounded border border-cyan-400/60 bg-zinc-950/90 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200">
                                    ▶ Son Acilan
                                  </span>
                                ) : (
                                  item.rating && (
                                    <span className="absolute bottom-2 left-2 rounded border border-amber-400/40 bg-zinc-950/90 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                                      ★ {item.rating}
                                    </span>
                                  )
                                )}
                                {pct > 0 && (
                                  <div className="absolute inset-x-0 bottom-0 h-1 bg-zinc-950/90">
                                    <div
                                      className="h-full bg-cyan-400"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                )}
                              </>
                            );
                          })()}

                          {canCastToTv && item.kind === 'vod' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const urls = prepareIptvStreamUrlsForPlayer(item.streamUrl);
                                onCastIptvStreamToTv({ urls, title: item.name });
                              }}
                              className="absolute bottom-2 right-2 rounded border border-emerald-400/60 bg-zinc-950/90 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/20"
                              title="TV ekraninda ac"
                            >
                              📺 TV
                            </button>
                          )}
                        </div>

                        <div className="p-2.5">
                          <p
                            className={`line-clamp-2 text-xs font-semibold leading-snug ${
                              isSeparatorRow
                                ? 'text-amber-200'
                                : 'text-zinc-100 group-hover:text-white'
                            }`}
                          >
                            {item.name}
                          </p>
                        </div>
                      </article>
                    );
                  })}
                </div>

                {(visibleItems.length > renderedFolderItems.length ||
                  (!itemSearch.trim() && Boolean(folderPagination?.hasMoreOnServer))) && (
                  <div className="flex justify-center pt-2">
                    <button
                      type="button"
                      disabled={isLoadingMoreItems}
                      onClick={() => void handleLoadMoreFolderItems()}
                      className="rounded-xl border border-emerald-400/60 bg-emerald-500/15 px-5 py-2 text-xs font-bold text-emerald-100 transition hover:border-emerald-300 hover:bg-emerald-500/25 disabled:opacity-55"
                    >
                      {isLoadingMoreItems
                        ? '⏳ Sunucudan Yeni Icerikler Yukleniyor...'
                        : `Daha Fazla Icerik Yukle (+${TV_PAGE_RENDER_BATCH} • Gosterilen: ${
                            renderedFolderItems.length
                          }/${
                            !itemSearch.trim() && folderPagination
                              ? Math.max(folderPagination.totalAvailable, visibleItems.length)
                              : visibleItems.length
                          })`}
                    </button>
                  </div>
                )}
                </>
              )}
            </>
          )}
        </section>
      </div>

      {/* Xtream Dizi Sezon & Bolum Secim Modali */}
      {activeSeriesCard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-6"
          onClick={() => setActiveSeriesCard(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-700 bg-zinc-950 text-zinc-100 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
              <div className="min-w-0">
                <h3 className="truncate text-base font-bold text-white">
                  📚 {activeSeriesCard.name}
                </h3>
                <p className="truncate text-[11px] text-zinc-400">
                  {[
                    activeSeriesServerName ? `📡 ${activeSeriesServerName}` : '',
                    activeSeriesCard.group || '',
                    activeSeriesCard.genre || '',
                  ]
                    .filter(Boolean)
                    .join(' • ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveSeriesCard(null)}
                className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:text-white"
              >
                ✕ Kapat
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
              {seriesPlot && <p className="leading-relaxed text-zinc-300">{seriesPlot}</p>}

              {isLoadingEpisodes ? (
                <p className="py-6 text-center text-emerald-300">Sezon ve bolumler yukleniyor...</p>
              ) : seriesSeasonsMap.length === 0 ? (
                <p className="py-6 text-center text-zinc-500">Bu dizi icin bolum bulunamadi.</p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {seriesSeasonsMap.map(([sNum, eps]) => (
                      <button
                        key={`iptv-s-${sNum}`}
                        type="button"
                        onClick={() => setSelectedSeason(sNum)}
                        className={`rounded-lg border px-3 py-1 font-bold transition ${
                          selectedSeason === sNum
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {sNum}. Sezon ({eps.length})
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    {activeSeasonEpisodes.map((ep, epIdx) => (
                      <div
                        key={ep.id}
                        ref={(node) => {
                          episodeRowRefs.current[ep.id] = node;
                        }}
                        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 transition ${
                          focusedEpisodeIndex === epIdx
                            ? 'border-emerald-400 bg-emerald-950/30 ring-1 ring-emerald-400'
                            : 'border-zinc-800 bg-zinc-900/70 hover:border-emerald-400/60'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-bold text-white">
                            S{String(ep.season).padStart(2, '0')}E
                            {String(ep.episode).padStart(2, '0')} • {ep.title}
                          </span>
                          <span className="ml-2 rounded border border-zinc-700 bg-black px-1.5 py-0.5 text-[10px] uppercase text-zinc-400">
                            {ep.ext}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              launchSeriesEpisodeWithQueue(ep, activeSeriesCard, seriesEpisodes);
                            }}
                            className="rounded-lg bg-emerald-400 px-3 py-1.5 text-xs font-bold text-zinc-950 hover:bg-emerald-300"
                          >
                            {(() => {
                              const epProg =
                                vodProgressMap[
                                  buildIptvVodProgressKey({
                                    rawTitle: activeSeriesCard.name,
                                    year: activeSeriesCard.year,
                                    tmdbId: activeSeriesCard.tmdbId,
                                    season: ep.season,
                                    episode: ep.episode,
                                  })
                                ];
                              return epProg && epProg.pos >= 8
                                ? `▶ Devam (${formatDurationClock(epProg.pos)})`
                                : '▶ Izle';
                            })()}
                          </button>
                          {canCastToTv && (
                            <button
                              type="button"
                              onClick={() => {
                                const urls = prepareIptvStreamUrlsForPlayer(ep.streamUrl);
                                onCastIptvStreamToTv({
                                  urls,
                                  title: `${activeSeriesCard.name} S${ep.season}E${ep.episode}`,
                                });
                              }}
                              className="rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-200"
                            >
                              📺 TV
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Normal VOD / Dizi Uzerindeki Gizli Mod Etiketine Tiklandiginda Acilan Icerik Kalkani Karti */}
      {isSecretSessionUnlocked && inspectedNightVod && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-6"
          onClick={() => setInspectedNightVod(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl space-y-3.5 rounded-2xl border border-rose-500/50 bg-zinc-950 p-4 text-xs text-zinc-100 shadow-2xl sm:p-5"
          >
            <div className="flex items-start justify-between gap-3 border-b border-zinc-800 pb-3">
              <div className="flex items-start gap-3">
                {inspectedNightVod.item.poster && (
                  <img
                    src={inspectedNightVod.item.poster}
                    alt={inspectedNightVod.item.name}
                    className="h-20 w-14 shrink-0 rounded-lg border border-zinc-800 object-cover"
                  />
                )}
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-extrabold ${getNightBadgeVisualClasses(
                        inspectedNightVod.badgeInfo.tier,
                      )}`}
                    >
                      {inspectedNightVod.badgeInfo.badge}
                    </span>
                    {inspectedNightVod.badgeInfo.rating && (
                      <span className="rounded-md border border-amber-400/50 bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-bold text-amber-200">
                        ★ {inspectedNightVod.badgeInfo.rating}
                      </span>
                    )}
                    {inspectedNightVod.badgeInfo.year && (
                      <span className="rounded-md border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[11px] text-zinc-300">
                        {inspectedNightVod.badgeInfo.year}
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm font-extrabold text-white sm:text-base">
                    {inspectedNightVod.badgeInfo.title || inspectedNightVod.item.name}
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    {inspectedNightVod.item.name}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setInspectedNightVod(null)}
                className="rounded-lg border border-zinc-700 px-2 py-1 text-xs text-zinc-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            {inspectedNightVod.badgeInfo.shieldTags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {inspectedNightVod.badgeInfo.shieldTags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-md border border-rose-400/40 bg-rose-500/10 px-2 py-0.5 text-[10.5px] font-bold text-rose-100"
                  >
                    🛡️ {tag}
                  </span>
                ))}
              </div>
            )}

            <div className="rounded-xl border border-zinc-800 bg-black/80 p-3">
              <p className="mb-1 text-[11px] font-extrabold uppercase tracking-wider text-rose-300">
                📖 Filmin / Dizinin Icerigi
              </p>
              <p className="leading-relaxed text-zinc-200">
                {inspectedNightVod.badgeInfo.overviewTr}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  const target = inspectedNightVod.item;
                  setInspectedNightVod(null);
                  handleOpenItem(target);
                }}
                className="rounded-xl bg-emerald-400 px-4 py-2 text-xs font-extrabold text-zinc-950 hover:bg-emerald-300"
              >
                {inspectedNightVod.item.kind === 'series'
                  ? '📚 Bolumleri Ac'
                  : '▶ Panelde Hemen Izle'}
              </button>

              {clientOsForNight !== 'tv' &&
                inspectedNightVod.item.kind === 'vod' &&
                Boolean(inspectedNightVod.item.streamUrl) && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = inspectedNightVod.item;
                      setInspectedNightVod(null);
                      void launchStreamInExternalPlayer({
                        rawStreamUrl: target.streamUrl,
                        title: target.name,
                        player: 'vlc',
                        isAutoTriggered: false,
                      });
                    }}
                    className="rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-extrabold text-zinc-950 hover:bg-amber-300"
                  >
                    🟠 VLC&apos;de Ac
                  </button>
                )}
            </div>
          </div>
        </div>
      )}

      {showScrollTopBtn && (
        <button
          type="button"
          onClick={handleScrollAllTheWayToTop}
          className="fixed bottom-5 right-5 z-40 rounded-2xl border border-emerald-400/80 bg-zinc-950/95 px-4 py-2.5 text-xs font-extrabold text-emerald-200 shadow-2xl transition hover:border-emerald-300 hover:bg-emerald-500 hover:text-zinc-950"
          title="Sayfanin en ustune (Ust Menu ve Klasorlere) cik"
        >
          ⬆️ En Uste Cik
        </button>
      )}

      <SecretVodVaultModal
        isOpen={isSecretModalOpen}
        isUnlocked={isSecretSessionUnlocked}
        servers={servers}
        canCastToTv={canCastToTv}
        onUnlockSuccess={() => setIsSecretSessionUnlocked(true)}
        onCloseKeepUnlocked={() => setIsSecretModalOpen(false)}
        onLockAndClose={handleLockSecretSessionCompletely}
        onPlaySecretStream={({ title, urls, poster, progressKey }) => {
          snapshotScrollAndItemBeforePlay(iptvRuntimeCache.lastPlayedItemId);
          onLaunchIptvPlayback({
            title,
            urls,
            progressKey,
            isVod: true,
            poster,
            vodCrossServerSearch: {
              rawTitle: title,
            },
          });
        }}
        onCastSecretStreamToTv={onCastIptvStreamToTv}
      />
    </div>
  );
}
