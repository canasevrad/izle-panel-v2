import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminAccessPanels } from './components/AdminAccessPanels';
import { AuthPanel } from './components/AuthPanel';
import type { CinemaEditorSubmitPayload } from './components/CinemaEditorModal';
import {
  CinemaHubSection,
  type CinemaPlaybackLaunchRequest,
} from './components/CinemaHubSection';
import type { BulkCinemaImportItem } from './components/CinemaVodImportModal';
import { HuhuAutoRefresherPanel } from './components/HuhuAutoRefresherPanel';
import {
  IptvHubSection,
  type IptvPlaybackLaunchRequest,
  type IptvSiblingQueueEntry,
} from './components/IptvHubSection';
import { PlayerSection } from './components/PlayerSection';
import { SourceListPanel } from './components/SourceListPanel';
import { SourceManagementPanels } from './components/SourceManagementPanels';
import { TvRemoteControlPanel } from './components/TvRemoteControlPanel';
import {
  areSourceListsEqual,
  describeSourceDiff,
  useRealtimeSourcesSync,
} from './hooks/useRealtimeSourcesSync';
import { useSourceHealthScanner } from './hooks/useSourceHealthScanner';
import { useTvNavigation } from './hooks/useTvNavigation';
import {
  clearUrlPairingCodeParam,
  readUrlPairingCode,
  useTvPairingReceiver,
} from './hooks/useTvPairing';
import { useTvRemoteCast } from './hooks/useTvRemoteCast';
import {
  ADMIN_EMAIL,
  deleteCloudSource,
  deleteCloudSourcesBatch,
  fetchAccessLogs,
  fetchCloudSources,
  fetchViewerEmails,
  hasCloudConfigured,
  insertAccessLog,
  insertCloudSource,
  isAdminEmail,
  persistCloudSourceOrder,
  signOutCloudSession,
  supabase,
  updateCloudSource,
  type FetchCloudSourcesResult,
  type RealtimeSyncKind,
} from './lib/supabase';
import type {
  AccessLogRecord,
  CategoryFilter,
  LeftPanelMode,
  MultiViewMode,
  PlayerLiveActionsHandle,
  PlayerLiveSummary,
  PlayerState,
  SourceCategory,
  SourceStatusFilter,
  StorageMode,
  StreamSource,
  TvPlayerControl,
  WorkspaceMode,
} from './types/stream';
import {
  isTvStarfishShellActive,
  sendStarfishControl,
  subscribeLocalEngineState,
} from './utils/localStreamEngine';
import {
  getSecretAutoLockOnTabBlur,
  lockSecretVodRuntimeSession,
  secretVodRuntimeCache,
  subscribeSecretSessionUnlocked,
} from './utils/secretVodHelpers';
import {
  CINEMA_VIRTUAL_SOURCE_PREFIX,
  clearCinemaLocalStateForKeys,
  customSourceToCatalogItem,
  getCinemaItemKey,
  isCinemaVirtualSourceId,
  parseSeasonEpisodeTag,
  loadCinemaProgressMap,
  loadCinemaWatchlist,
  recordCinemaLaunchHistory,
  removeCinemaProgressEntry,
  toggleCinemaWatchlistEntry,
  updateCinemaPlaybackSeconds,
  type CinemaCatalogSearchItem,
  type CinemaWatchlistEntry,
  type CinemaWatchProgress,
} from './utils/cinemaHelpers';
import { loadFavoriteIds, normalizeSearchText, saveFavoriteIds } from './utils/favorites';
import { isHighFpsValue, parseResolutionMetrics } from './utils/fpsProbeHelpers';
import {
  isHuhuPlayUrl,
  parseWorkerBackedHuhuUrl,
  syncHuhuWorkerBaseUrlFromSources,
  withFreshStreamAttemptParams,
} from './utils/huhuHelpers';
import {
  buildInstantStreamTitle,
  EPHEMERAL_SOURCE_ID_PREFIX,
  isEphemeralSourceId,
} from './utils/instantLinkHelpers';
import {
  buildIptvVodProgressKey,
  discoverCrossServerLiveBackups,
  discoverCrossServerVodBackups,
  buildPrimaryVodEditionLabel,
  buildShardedCompressedIptvCloudVaultPayloads,
  iptvRuntimeCache,
  IPTV_VAULT_SHARD_DELIMITER,
  IPTV_VIRTUAL_SOURCE_PREFIX,
  isIptvVirtualSourceId,
  loadIptvVodProgressMap,
  pullAndStageExtensionIptvQueue,
  stageManualIptvPasteForHub,
  updateIptvVodProgressSeconds,
} from './utils/iptvHelpers';
import {
  exportNightMemoryForCloudVault,
  loadSecretVodProgressMap,
  saveSecretVodProgressSeconds,
} from './utils/secretVodHelpers';
import { loadLastWatchedState, saveLastWatchedState } from './utils/tvEnvironment';
import {
  areCinemaMetaListsEqual,
  AUTO_SWITCH_MIN_SOURCE_WAIT_MS,
  buildReorderedList,
  categoryLabel,
  getLocalSources,
  getPlayerModeOverride,
  getSourceVariantLabel,
  getSourceVariantShortLabel,
  IPTV_VAULT_PLACEHOLDER_URL,
  isDirectMediaUrl,
  isHlsUrl,
  isValidUrl,
  LEFT_PANEL_CLOSE_DELAY_MS,
  LEFT_PANEL_OPEN_DELAY_MS,
  normalizeUrl,
  parseSourceUrlList,
  saveLocalSources,
  setPlayerModeOverride,
  splitRawUrlCandidates,
  type PlayerModeOverride,
} from './utils/streamHelpers';

type AppCrashBoundaryProps = {
  children: ReactNode;
};

type AppCrashBoundaryState = {
  errorMessage: string | null;
};

class AppCrashBoundary extends Component<AppCrashBoundaryProps, AppCrashBoundaryState> {
  constructor(props: AppCrashBoundaryProps) {
    super(props);
    this.state = { errorMessage: null };
  }

  static getDerivedStateFromError(error: unknown): AppCrashBoundaryState {
    const msg = error instanceof Error ? error.message : String(error || 'Bilinmeyen arayuz hatasi');
    return { errorMessage: msg };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('[IzlePanel Crash Shield]', error, info);
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-zinc-950 p-4 text-zinc-100">
          <div className="w-full max-w-lg space-y-3 rounded-2xl border border-rose-500/50 bg-zinc-900/90 p-5 shadow-2xl">
            <h1 className="text-base font-extrabold text-rose-200">
              ⚠️ Panel Yuklenirken Beklenmeyen Bir Hata Olustu
            </h1>
            <p className="rounded-xl border border-zinc-800 bg-black p-3 font-mono text-xs text-rose-300">
              {this.state.errorMessage}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-xl bg-emerald-400 px-4 py-2 text-xs font-extrabold text-zinc-950 hover:bg-emerald-300"
              >
                ↻ Sayfayi Yenile
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    localStorage.removeItem('stream-hub-iptv-ui-session-v1');
                  } catch {
                    // Ignore
                  }
                  window.location.reload();
                }}
                className="rounded-xl border border-zinc-700 bg-black px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-cyan-400"
              >
                🧹 Arayuz Oturumunu Sifirla &amp; Ac
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function AppWorkspace() {
  const [sources, setSources] = useState<StreamSource[]>([]);
  const [ephemeralSource, setEphemeralSource] = useState<StreamSource | null>(null);
  const [activeSourceId, setActiveSourceId] = useState('');
  const [activeVariantIndex, setActiveVariantIndex] = useState(0);
  const [showSourceList, setShowSourceList] = useState(true);
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('live');
  const [isStarfishShell, setIsStarfishShell] = useState<boolean>(() =>
    isTvStarfishShellActive(),
  );

  useEffect(() => {
    const syncSf = () => setIsStarfishShell(isTvStarfishShellActive());
    syncSf();
    return subscribeLocalEngineState(syncSf);
  }, []);
  const [isSecretPinUnlocked, setIsSecretPinUnlocked] = useState<boolean>(
    () => secretVodRuntimeCache.isUnlocked,
  );

  useEffect(() => {
    return subscribeSecretSessionUnlocked((unlocked) => {
      setIsSecretPinUnlocked(unlocked);
    });
  }, []);
  const [isCinemaPlaying, setIsCinemaPlaying] = useState(false);
  const [cinemaVirtualSource, setCinemaVirtualSource] = useState<StreamSource | null>(null);
  const [isIptvPlaying, setIsIptvPlaying] = useState(false);
  const [iptvVirtualSource, setIptvVirtualSource] = useState<StreamSource | null>(null);
  const [lastIptvLaunch, setLastIptvLaunch] = useState<IptvPlaybackLaunchRequest | null>(null);
  const [iptvZapOsd, setIptvZapOsd] = useState('');
  const iptvSiblingQueueRef = useRef<IptvSiblingQueueEntry[]>([]);
  const iptvSiblingIdxRef = useRef<number>(-1);
  const prevIptvSiblingIdxRef = useRef<number>(-1);
  const attemptedAutoHealVirtualIdsRef = useRef<Set<string>>(new Set());
  const isAutoHealingFavRef = useRef<boolean>(false);
  const iptvZapOsdTimerRef = useRef<number | null>(null);
  const [activeCinemaItemKey, setActiveCinemaItemKey] = useState('');
  const [cinemaResumeSec, setCinemaResumeSec] = useState(0);
  const [iptvVodResumeSec, setIptvVodResumeSec] = useState<number>(0);
  const iptvVirtualSeqRef = useRef<number>(0);
  const iptvProgressByVirtualIdRef = useRef<Map<string, { progressKey: string; title: string }>>(
    new Map(),
  );
  const [cinemaWatchlist, setCinemaWatchlist] = useState<CinemaWatchlistEntry[]>([]);
  const [cinemaProgressMap, setCinemaProgressMap] = useState<Record<string, CinemaWatchProgress>>(
    {},
  );
  const [sidebarTab, setSidebarTab] = useState<'channels' | 'remote' | 'manage'>('channels');
  const [isChannelManageMode, setIsChannelManageMode] = useState(false);
  const [leftPanelMode, setLeftPanelMode] = useState<LeftPanelMode>('open');
  const [isLeftPanelOpen, setIsLeftPanelOpen] = useState(true);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<CategoryFilter>('sports');
  const [statusFilter, setStatusFilter] = useState<SourceStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [favoriteIdList, setFavoriteIdList] = useState<string[]>([]);

  const [iframeKey, setIframeKey] = useState(0);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [seekLiveNonce, setSeekLiveNonce] = useState(0);
  const [liveSummary, setLiveSummary] = useState<PlayerLiveSummary>({
    isLive: false,
    isBehind: false,
    autoCatchUp: true,
  });
  const [playerState, setPlayerState] = useState<PlayerState>('idle');
  const [playerMessage, setPlayerMessage] = useState('Kaynak secip yayini baslatin.');
  const [autoSwitch, setAutoSwitch] = useState(false);
  const [autoOpenInNewTabOnFail, setAutoOpenInNewTabOnFail] = useState(false);
  const [isLoadingSources, setIsLoadingSources] = useState(true);
  const [storageMode, setStorageMode] = useState<StorageMode>(hasCloudConfigured ? 'cloud' : 'local');
  const [hasSourceAccess, setHasSourceAccess] = useState(!hasCloudConfigured);

  const [authUserEmail, setAuthUserEmail] = useState('');
  const [initialPairCodeFromUrl, setInitialPairCodeFromUrl] = useState<string>(() =>
    readUrlPairingCode(),
  );

  useEffect(() => {
    if (initialPairCodeFromUrl && authUserEmail) {
      setSidebarTab('manage');
    }
  }, [initialPairCodeFromUrl, authUserEmail]);
  const [viewerEmails, setViewerEmails] = useState<string[]>([]);
  const [isLoadingViewers, setIsLoadingViewers] = useState(false);
  const [accessLogs, setAccessLogs] = useState<AccessLogRecord[]>([]);
  const [isLoadingAccessLogs, setIsLoadingAccessLogs] = useState(false);
  const [accessLogsError, setAccessLogsError] = useState('');
  const [supportsCloudOrdering, setSupportsCloudOrdering] = useState(true);

  const [multiViewMode, setMultiViewMode] = useState<MultiViewMode>('single');
  const [multiViewSourceIds, setMultiViewSourceIds] = useState<string[]>([]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isOledStageMode, setIsOledStageMode] = useState(false);

  const isLeftPanelAuto = leftPanelMode === 'auto';

  const triedInCycleRef = useRef<Set<string>>(new Set());
  const triedVariantsInSourceRef = useRef<Set<number>>(new Set([0]));
  const prevActiveSourceIdRef = useRef('');
  const activeVariantIndexRef = useRef(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const playerLiveActionsRef = useRef<PlayerLiveActionsHandle | null>(null);
  const sourceLoadStartedAtRef = useRef(0);
  const failedAutoOpenAttemptRef = useRef('');
  const wasAdminRef = useRef(false);
  const leftPanelCloseTimerRef = useRef<number | null>(null);
  const leftPanelOpenTimerRef = useRef<number | null>(null);
  const sourcesRef = useRef<StreamSource[]>(sources);
  const hasSourceAccessRef = useRef(hasSourceAccess);
  const activeSourceIdRef = useRef(activeSourceId);
  const playerStateRef = useRef<PlayerState>(playerState);
  const lastDragPreviewAtRef = useRef(0);
  const committedSourceIdRef = useRef('');
  const previousWatchedSourceIdRef = useRef('');
  const crossVodHarvestAbortRef = useRef<AbortController | null>(null);
  const isHarvestingCrossVodRef = useRef<boolean>(false);
  const [isSearchingCrossBackups, setIsSearchingCrossBackups] = useState<boolean>(false);

  sourcesRef.current = sources;
  hasSourceAccessRef.current = hasSourceAccess;
  activeSourceIdRef.current = activeSourceId;
  playerStateRef.current = playerState;

  const handleStatusMessage = useCallback((state: PlayerState, message: string) => {
    setPlayerState(state);
    setPlayerMessage(message);
  }, []);

  useEffect(() => {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    const syncFullscreenState = () => {
      setIsFullscreen(Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement));
    };

    syncFullscreenState();
    document.addEventListener('fullscreenchange', syncFullscreenState);
    document.addEventListener('webkitfullscreenchange', syncFullscreenState as EventListener);

    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreenState);
      document.removeEventListener('webkitfullscreenchange', syncFullscreenState as EventListener);
    };
  }, []);

  const isAdmin = storageMode === 'cloud' ? isAdminEmail(authUserEmail) : true;
  const canViewContent = storageMode === 'local' ? true : Boolean(authUserEmail) && hasSourceAccess;
  const isViewerOnlyMode = canViewContent && !isAdmin;
  const cloudAuthReady = storageMode === 'local' || Boolean(authUserEmail);

  const favoriteScope = storageMode === 'cloud' ? authUserEmail || 'guest' : 'local';

  useEffect(() => {
    setFavoriteIdList(loadFavoriteIds(favoriteScope));
    setCinemaWatchlist(loadCinemaWatchlist(favoriteScope));
    setCinemaProgressMap(loadCinemaProgressMap(favoriteScope));
  }, [favoriteScope]);

  const handleToggleCinemaWatchlist = useCallback(
    (item: CinemaCatalogSearchItem) => {
      setCinemaWatchlist(toggleCinemaWatchlistEntry(favoriteScope, item));
    },
    [favoriteScope],
  );

  const favoriteIds = useMemo(() => new Set(favoriteIdList), [favoriteIdList]);

  const handleToggleFavorite = useCallback(
    (sourceId: string) => {
      setFavoriteIdList((prev) => {
        const exists = prev.includes(sourceId);
        const next = exists ? prev.filter((id) => id !== sourceId) : [...prev, sourceId];
        saveFavoriteIds(favoriteScope, next);
        return next;
      });
    },
    [favoriteScope],
  );

  const liveSources = useMemo(
    () =>
      sources.filter(
        (source) => source.category !== 'cinema_vod' && source.category !== 'iptv_vault',
      ),
    [sources],
  );

  const combinedIptvVaultRaw = useMemo(() => {
    const vaultRows = sources.filter(
      (source) => source.category === 'iptv_vault' && Boolean(source.iptvVaultRaw),
    );
    if (vaultRows.length === 0) return undefined;
    const sortedRows = [...vaultRows].sort((a, b) => {
      const aIsShard = a.name.includes('Ek-') ? 1 : 0;
      const bIsShard = b.name.includes('Ek-') ? 1 : 0;
      if (aIsShard !== bIsShard) return aIsShard - bIsShard;
      return a.name.localeCompare(b.name);
    });
    return sortedRows.map((r) => r.iptvVaultRaw!.trim()).join(IPTV_VAULT_SHARD_DELIMITER);
  }, [sources]);

  const accessibleSources = useMemo(
    () =>
      isAdmin
        ? liveSources
        : liveSources.filter(
            (source) =>
              source.enabled &&
              source.category !== 'film' &&
              source.category !== 'music' &&
              source.category !== 'hidden',
          ),
    [isAdmin, liveSources],
  );

  const customCinemaSources = useMemo(
    () =>
      !isAdmin || !isSecretPinUnlocked
        ? []
        : sources.filter(
            (source) => source.enabled && source.category === 'cinema_vod',
          ),
    [isAdmin, isSecretPinUnlocked, sources],
  );

  const disabledSourcesCount = useMemo(
    () => (isAdmin ? accessibleSources.filter((source) => !source.enabled).length : 0),
    [isAdmin, accessibleSources],
  );

  const favoritesCount = useMemo(
    () => accessibleSources.filter((source) => favoriteIds.has(source.id)).length,
    [accessibleSources, favoriteIds],
  );

  const rawActiveSource = useMemo(() => {
    if (iptvVirtualSource && activeSourceId === iptvVirtualSource.id) {
      return iptvVirtualSource;
    }
    if (cinemaVirtualSource && activeSourceId === cinemaVirtualSource.id) {
      return cinemaVirtualSource;
    }
    if (ephemeralSource && activeSourceId === ephemeralSource.id) {
      return ephemeralSource;
    }
    return accessibleSources.find((source) => source.id === activeSourceId) ?? null;
  }, [iptvVirtualSource, cinemaVirtualSource, ephemeralSource, accessibleSources, activeSourceId]);

  const activeVariantUrls = useMemo(
    () =>
      rawActiveSource
        ? rawActiveSource.urls && rawActiveSource.urls.length > 0
          ? rawActiveSource.urls
          : [rawActiveSource.url]
        : [],
    [rawActiveSource],
  );

  const safeActiveVariantIndex =
    activeVariantIndex >= 0 && activeVariantIndex < activeVariantUrls.length
      ? activeVariantIndex
      : 0;

  activeVariantIndexRef.current = safeActiveVariantIndex;

  const handlePlaybackReadyResetCycle = useCallback((sourceId: string) => {
    triedInCycleRef.current = new Set([sourceId]);
    triedVariantsInSourceRef.current = new Set([activeVariantIndexRef.current]);
  }, []);

  useEffect(() => {
    if (prevActiveSourceIdRef.current !== activeSourceId) {
      prevActiveSourceIdRef.current = activeSourceId;
      setActiveVariantIndex(0);
      triedVariantsInSourceRef.current = new Set([0]);
    }
  }, [activeSourceId]);

  useEffect(() => {
    if (activeVariantUrls.length > 0 && activeVariantIndex >= activeVariantUrls.length) {
      setActiveVariantIndex(0);
      triedVariantsInSourceRef.current = new Set([0]);
    }
  }, [activeVariantIndex, activeVariantUrls.length]);

  const activeSource = useMemo<StreamSource | null>(() => {
    if (!rawActiveSource) return null;
    const effectiveUrl = activeVariantUrls[safeActiveVariantIndex] ?? rawActiveSource.url;
    return {
      ...rawActiveSource,
      url: effectiveUrl,
    };
  }, [rawActiveSource, activeVariantUrls, safeActiveVariantIndex]);

  const playbackMode = useMemo<'iframe' | 'video'>(() => {
    if (!activeSource) return 'iframe';
    if (isIptvVirtualSourceId(activeSource.id)) {
      return getPlayerModeOverride(activeSource.url) === 'iframe' ? 'iframe' : 'video';
    }
    return isDirectMediaUrl(activeSource.url) ? 'video' : 'iframe';
  }, [activeSource]);

  useEffect(() => {
    if (!isAdmin) {
      setStatusFilter('all');
      setIsChannelManageMode(false);
    }
  }, [isAdmin]);

  const clearLeftPanelCloseTimer = useCallback(() => {
    if (leftPanelCloseTimerRef.current !== null) {
      window.clearTimeout(leftPanelCloseTimerRef.current);
      leftPanelCloseTimerRef.current = null;
    }
  }, []);

  const clearLeftPanelOpenTimer = useCallback(() => {
    if (leftPanelOpenTimerRef.current !== null) {
      window.clearTimeout(leftPanelOpenTimerRef.current);
      leftPanelOpenTimerRef.current = null;
    }
  }, []);

  const openLeftPanel = useCallback(() => {
    clearLeftPanelOpenTimer();
    clearLeftPanelCloseTimer();
    setSidebarTab('channels');
    setIsLeftPanelOpen(true);
  }, [clearLeftPanelCloseTimer, clearLeftPanelOpenTimer]);

  const closeLeftPanel = useCallback(() => {
    clearLeftPanelOpenTimer();
    clearLeftPanelCloseTimer();
    setLeftPanelMode('closed');
    setIsLeftPanelOpen(false);
  }, [clearLeftPanelCloseTimer, clearLeftPanelOpenTimer]);

  const toggleLeftPanel = useCallback(() => {
    clearLeftPanelOpenTimer();
    clearLeftPanelCloseTimer();
    setIsLeftPanelOpen((prev) => {
      const next = !prev;
      setLeftPanelMode(next ? 'open' : 'closed');
      return next;
    });
  }, [clearLeftPanelCloseTimer, clearLeftPanelOpenTimer]);

  const toggleOledStageMode = useCallback(() => {
    setIsOledStageMode((prev) => !prev);
  }, []);

  const exitOledStageMode = useCallback(() => {
    setIsOledStageMode(false);
  }, []);

  useEffect(() => {
    clearLeftPanelOpenTimer();
    clearLeftPanelCloseTimer();

    if (leftPanelMode === 'open') {
      setIsLeftPanelOpen(true);
      return;
    }
    if (leftPanelMode === 'closed') {
      setIsLeftPanelOpen(false);
      return;
    }
    setIsLeftPanelOpen(true);
  }, [clearLeftPanelCloseTimer, clearLeftPanelOpenTimer, leftPanelMode]);

  useEffect(
    () => () => {
      clearLeftPanelCloseTimer();
      clearLeftPanelOpenTimer();
    },
    [clearLeftPanelCloseTimer, clearLeftPanelOpenTimer],
  );

  useEffect(() => {
    if (isAdmin && !wasAdminRef.current) {
      if (!loadLastWatchedState(favoriteScope)) {
        setSelectedCategoryFilter('sports');
      }
      setShowSourceList(true);
    }
    wasAdminRef.current = isAdmin;
  }, [isAdmin, favoriteScope]);

  useEffect(() => {
    if (
      !isAdmin &&
      (selectedCategoryFilter === 'film' ||
        selectedCategoryFilter === 'music' ||
        selectedCategoryFilter === 'hidden')
    ) {
      setSelectedCategoryFilter('sports');
    }
  }, [isAdmin, selectedCategoryFilter]);

  const baseFilteredSources = useMemo(() => {
    let filtered = accessibleSources;

    if (selectedCategoryFilter === 'favorites') {
      filtered = filtered.filter((source) => favoriteIds.has(source.id));
    } else if (selectedCategoryFilter !== 'all') {
      filtered = filtered.filter((source) => source.category === selectedCategoryFilter);
    }

    if (isAdmin && statusFilter === 'enabled') {
      filtered = filtered.filter((source) => source.enabled);
    } else if (isAdmin && statusFilter === 'disabled') {
      filtered = filtered.filter((source) => !source.enabled);
    }

    const normalizedQuery = normalizeSearchText(searchQuery);
    if (normalizedQuery) {
      filtered = filtered.filter(
        (source) =>
          normalizeSearchText(source.name).includes(normalizedQuery) ||
          normalizeSearchText(categoryLabel(source.category)).includes(normalizedQuery),
      );
    }

    return filtered;
  }, [
    accessibleSources,
    selectedCategoryFilter,
    favoriteIds,
    isAdmin,
    statusFilter,
    searchQuery,
  ]);

  const isMultiView = multiViewMode !== 'single';
  const multiViewSlotCount = multiViewMode === 'quad' ? 4 : multiViewMode === 'double' ? 2 : 1;

  const excludedScanSourceIds = useMemo(
    () =>
      isMultiView
        ? multiViewSourceIds.filter(Boolean)
        : activeSourceId
        ? [activeSourceId]
        : [],
    [isMultiView, multiViewSourceIds, activeSourceId],
  );

  // Tam ekran, OLED Sahne veya sol kanal listesi gizliyken arka plan otomatik taramayi durdur (TV'de sifir yuk)
  const pauseBackgroundFpsScan =
    workspaceMode !== 'live' ||
    isOledStageMode ||
    isFullscreen ||
    (!isLeftPanelOpen && sidebarTab === 'channels');

  const {
    sourceHealthById,
    healthSummary,
    scanningSourceId,
    isHealthScanRunning,
    autoHealthCheckEnabled,
    setAutoHealthCheckEnabled,
    qualitySortMode,
    setQualitySortMode,
    healthScanMessage,
    runSourceHealthScan,
    reportLivePlaybackTelemetry,
  } = useSourceHealthScanner({
    sources: liveSources,
    accessibleSources,
    scopedSources: baseFilteredSources,
    excludedSourceIds: excludedScanSourceIds,
    canViewContent,
    pauseBackgroundAutoScan: pauseBackgroundFpsScan,
  });

  const visibleSources = useMemo(() => {
    if (qualitySortMode === 'off' || isChannelManageMode) {
      return baseFilteredSources;
    }

    const orderMap = new Map<string, number>();
    baseFilteredSources.forEach((item, idx) => {
      orderMap.set(item.id, idx);
    });

    const getQualityRank = (
      item: StreamSource,
    ): {
      group: number;
      resTier: number;
      pixels: number;
      fps: number;
      highFps: number;
    } => {
      if (!item.enabled) {
        return { group: -1, resTier: 0, pixels: 0, fps: 0, highFps: 0 };
      }
      const rec = sourceHealthById[item.id];
      if (!rec) {
        return { group: 1, resTier: 0, pixels: 0, fps: 0, highFps: 0 };
      }
      if (rec.status === 'failed') {
        return { group: 0, resTier: 0, pixels: 0, fps: 0, highFps: 0 };
      }

      const resInfo = parseResolutionMetrics(rec.bestResolution);
      const fps = typeof rec.bestFps === 'number' ? rec.bestFps : 0;
      const highFps = isHighFpsValue(rec.bestFps) ? 1 : 0;
      const hasMeasurement = resInfo.pixels > 0 || fps > 0;

      if (!hasMeasurement) {
        return { group: 1, resTier: 0, pixels: 0, fps: 0, highFps: 0 };
      }

      if (qualitySortMode === 'resolution_first') {
        // Saf Yuksek Cozunurluk Modu: 4K -> 2K -> 1080p -> 720p -> SD -> Olculmemis -> Hatali
        const group = resInfo.pixels > 0 ? 3 : 2;
        return { group, resTier: resInfo.tierRank, pixels: resInfo.pixels, fps, highFps };
      }

      // fps_first ("⚡ 50FPS+Çöz.") Modu:
      // 1) 50/60 FPS kanallar (kendi icinde 4K -> 1080p -> 720p sirali)
      // 2) 50 FPS cikmazsa bile tum olculmus kanallar en yuksek cozunurlukten dusuge (4K -> 1080p -> 720p -> SD)!
      const group = highFps ? 4 : 3;
      return { group, resTier: resInfo.tierRank, pixels: resInfo.pixels, fps, highFps };
    };

    return [...baseFilteredSources].sort((a, b) => {
      const rA = getQualityRank(a);
      const rB = getQualityRank(b);
      if (rB.group !== rA.group) return rB.group - rA.group;

      if (qualitySortMode === 'resolution_first') {
        if (rB.resTier !== rA.resTier) return rB.resTier - rA.resTier;
        if (rB.pixels !== rA.pixels) return rB.pixels - rA.pixels;
        if (rB.highFps !== rA.highFps) return rB.highFps - rA.highFps;
        if (rB.fps !== rA.fps) return rB.fps - rA.fps;
      } else {
        if (rB.resTier !== rA.resTier) return rB.resTier - rA.resTier;
        if (rB.pixels !== rA.pixels) return rB.pixels - rA.pixels;
        if (rB.fps !== rA.fps) return rB.fps - rA.fps;
      }

      return (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0);
    });
  }, [baseFilteredSources, isChannelManageMode, qualitySortMode, sourceHealthById]);

  const enabledVisibleSources = useMemo(
    () => visibleSources.filter((source) => source.enabled),
    [visibleSources],
  );

  useEffect(() => {
    if (isMultiView && isOledStageMode) {
      setIsOledStageMode(false);
    }
  }, [isMultiView, isOledStageMode]);

  useEffect(() => {
    if (!isMultiView) return;

    setMultiViewSourceIds((prev) => {
      const availableIds = enabledVisibleSources.map((source) => source.id);
      const next: string[] = [];
      const used = new Set<string>();

      for (let index = 0; index < multiViewSlotCount; index += 1) {
        const previousId = prev[index];
        if (previousId && availableIds.includes(previousId) && !used.has(previousId)) {
          next.push(previousId);
          used.add(previousId);
          continue;
        }

        const fallbackId = availableIds.find((id) => !used.has(id));
        if (fallbackId) {
          next.push(fallbackId);
          used.add(fallbackId);
        } else {
          next.push('');
        }
      }

      return next;
    });
  }, [isMultiView, enabledVisibleSources, multiViewSlotCount]);

  useEffect(() => {
    if (!isMultiView) return;
    const primaryId = multiViewSourceIds[0];
    if (!primaryId || primaryId === activeSourceId) return;
    setActiveSourceId(primaryId);
  }, [isMultiView, multiViewSourceIds, activeSourceId]);

  const tvCategoryOptions = useMemo(
    () => [
      { value: 'all' as const, label: 'Tum kategoriler' },
      { value: 'favorites' as const, label: `★ Favoriler (${favoritesCount})` },
      { value: 'sports' as const, label: 'Mac Yayinlari' },
      ...(isAdmin ? [{ value: 'film' as const, label: 'Film' }] : []),
      { value: 'tv' as const, label: 'TV' },
      ...(isAdmin ? [{ value: 'music' as const, label: 'Muzik' }] : []),
      ...(isAdmin ? [{ value: 'hidden' as const, label: 'Gizli' }] : []),
    ],
    [isAdmin, favoritesCount],
  );

  const tvPlayerControls = useMemo(() => {
    const controls: Array<{ key: TvPlayerControl; label: string }> = [
      { key: 'toggleAutoSwitch', label: `Oto Gecis: ${autoSwitch ? 'Acik' : 'Kapali'}` },
      ...(!isMultiView && activeVariantUrls.length > 1
        ? [
            {
              key: 'cycleVariant' as const,
              label: `Alternatif: ${getSourceVariantShortLabel(safeActiveVariantIndex)} (${
                safeActiveVariantIndex + 1
              }/${activeVariantUrls.length})`,
            },
          ]
        : []),
      ...(isMultiView
        ? [{ key: 'seekToLive' as const, label: '🔴 Tumunu Canliya Sar' }]
        : liveSummary.isLive
        ? [
            {
              key: 'seekToLive' as const,
              label: liveSummary.isBehind ? '⏪ Canliya Sar' : '🔴 Canliya Sar',
            },
          ]
        : []),
      {
        key: 'reloadSource',
        label: isMultiView ? 'Tumunu Yenile' : 'Yayini Yenile',
      },
      { key: 'previousSource', label: 'Onceki Kaynak' },
      { key: 'nextSource', label: 'Sonraki Kaynak' },
      ...(!isMultiView
        ? [
            {
              key: 'toggleOledStage' as const,
              label: isOledStageMode ? '✕ Sahneyi Kapat' : 'OLED Sahne',
            },
          ]
        : []),
      {
        key: 'toggleFullscreen',
        label: isFullscreen ? 'Tam Ekrandan Cik' : 'Tam Ekran',
      },
    ];

    let scoped = isAdmin
      ? controls
      : controls.filter((control) => control.key !== 'toggleAutoSwitch');
    if (isMultiView) {
      scoped = scoped.filter((control) => control.key !== 'toggleFullscreen');
    }
    return scoped;
  }, [
    autoSwitch,
    isFullscreen,
    isAdmin,
    isMultiView,
    activeVariantUrls.length,
    safeActiveVariantIndex,
    isOledStageMode,
    liveSummary.isLive,
    liveSummary.isBehind,
  ]);

  const reloadActiveSource = useCallback(() => {
    if (!canViewContent) return;

    if (isMultiView) {
      setReloadNonce((prev) => prev + 1);
      setPlayerState('idle');
      setPlayerMessage('Coklu izleme pencereleri yenilendi.');
      return;
    }

    if (!activeSource || !activeSource.enabled) return;

    triedInCycleRef.current = new Set([activeSource.id]);
    triedVariantsInSourceRef.current = new Set([safeActiveVariantIndex]);
    failedAutoOpenAttemptRef.current = '';
    sourceLoadStartedAtRef.current = Date.now();
    setReloadNonce((prev) => prev + 1);

    if (playbackMode === 'iframe') {
      setIframeKey((prev) => prev + 1);
    }

    setPlayerState('loading');
    setPlayerMessage(
      activeVariantUrls.length > 1
        ? `${activeSource.name} (${getSourceVariantLabel(safeActiveVariantIndex)}) yeniden yukleniyor...`
        : `${activeSource.name} yeniden yukleniyor...`,
    );
  }, [
    activeSource,
    activeVariantUrls.length,
    canViewContent,
    isMultiView,
    playbackMode,
    safeActiveVariantIndex,
  ]);

  const handleSeekAllMultiViewLive = useCallback(() => {
    setSeekLiveNonce((prev) => prev + 1);
  }, []);

  const handleSeekToLive = useCallback((): string => {
    if (playerLiveActionsRef.current) {
      return playerLiveActionsRef.current.seekToLive().message;
    }
    if (isMultiView) {
      setSeekLiveNonce((prev) => prev + 1);
      return '🔴 Tum pencereler canli uca sarildi';
    }
    reloadActiveSource();
    return '🔴 Yayin canli uca yenilendi';
  }, [isMultiView, reloadActiveSource]);

  const handleToggleAutoCatchUpFromRemote = useCallback((): string => {
    if (playerLiveActionsRef.current) {
      return playerLiveActionsRef.current.toggleAutoCatchUp().message;
    }
    return 'Oynatici hazir degil';
  }, []);

  const selectSourceWithVariant = useCallback(
    (id: string, variantIdx = 0) => {
      if (!isEphemeralSourceId(id)) {
        setEphemeralSource(null);
      }
      prevActiveSourceIdRef.current = id;
      triedInCycleRef.current = new Set([id]);
      triedVariantsInSourceRef.current = new Set([variantIdx]);
      failedAutoOpenAttemptRef.current = '';
      setActiveVariantIndex(variantIdx);
      if (isMultiView) {
        setMultiViewSourceIds((prev) => {
          const next = [...prev];
          if (next.length === 0) {
            next.push(id);
          } else {
            next[0] = id;
          }
          return next;
        });
      }
      setActiveSourceId(id);
    },
    [isMultiView],
  );

  const launchInstantStream = useCallback(
    (
      rawUrls: string[],
      customTitle = '',
      playerMode: PlayerModeOverride = 'auto',
      variantIdx = 0,
    ): { ok: boolean; label: string } => {
      // Kullanici tekil kanal yerine get.php?username=... / #EXTM3U / Portal+MAC listesini
      // Canli TV -> Anlik Link kutusuna yapistirdiysa tek video sanip hata vermek yerine dogrudan 📡 IPTV gezgininde ac!
      if (isAdmin && rawUrls.length > 0 && stageManualIptvPasteForHub(rawUrls.join('\n'))) {
        setIsOledStageMode(false);
        setIsCinemaPlaying(false);
        setIsIptvPlaying(false);
        setIptvVirtualSource(null);
        setPlayerState('idle');
        setWorkspaceMode('iptv');
        return { ok: true, label: 'IPTV Listesi Gezginde Acildi' };
      }

      const validUrls = parseSourceUrlList('', rawUrls);
      if (validUrls.length === 0) {
        return { ok: false, label: '' };
      }

      for (const u of validUrls) {
        setPlayerModeOverride(u, playerMode);
      }

      const resolvedTitle = buildInstantStreamTitle(customTitle, validUrls[0]);
      const ephemeralId = `${EPHEMERAL_SOURCE_ID_PREFIX}${Date.now()}`;
      const safeVar = variantIdx >= 0 && variantIdx < validUrls.length ? variantIdx : 0;

      const transientSource: StreamSource = {
        id: ephemeralId,
        name: resolvedTitle,
        url: validUrls[0],
        urls: validUrls,
        category: 'sports',
        enabled: true,
      };

      if (isMultiView) {
        setMultiViewMode('single');
      }

      setEphemeralSource(transientSource);
      prevActiveSourceIdRef.current = ephemeralId;
      triedInCycleRef.current = new Set([ephemeralId]);
      triedVariantsInSourceRef.current = new Set([safeVar]);
      failedAutoOpenAttemptRef.current = '';
      sourceLoadStartedAtRef.current = Date.now();
      setActiveVariantIndex(safeVar);
      setActiveSourceId(ephemeralId);
      setReloadNonce((prev) => prev + 1);

      return { ok: true, label: resolvedTitle };
    },
    [isAdmin, isMultiView],
  );

  const getPreferredVariantForSource = useCallback(
    (sourceId: string): number => {
      const target = accessibleSources.find((item) => item.id === sourceId);
      if (!target) return 0;
      const urlCount = target.urls && target.urls.length > 0 ? target.urls.length : 1;
      if (urlCount <= 1) return 0;

      const rec = sourceHealthById[sourceId];
      if (!rec) return 0;

      const primaryFps = rec.variantFps?.[0] ?? null;
      const primaryPixels = parseResolutionMetrics(rec.variantResolutions?.[0]).pixels;

      if (qualitySortMode === 'resolution_first') {
        const resIdx = rec.bestResVariantIndex ?? 0;
        const bestResPixels = parseResolutionMetrics(rec.variantResolutions?.[resIdx]).pixels;
        if (resIdx > 0 && resIdx < urlCount && bestResPixels > primaryPixels) {
          return resIdx;
        }
      }

      const bestIdx = rec.bestVariantIndex ?? 0;
      if (bestIdx > 0 && bestIdx < urlCount) {
        const candidateFps = rec.variantFps?.[bestIdx] ?? null;
        const candidatePixels = parseResolutionMetrics(rec.variantResolutions?.[bestIdx]).pixels;

        if (
          isHighFpsValue(candidateFps) &&
          !(typeof primaryFps === 'number' && primaryFps >= (candidateFps ?? 50))
        ) {
          return bestIdx;
        }

        if (!isHighFpsValue(primaryFps) && candidatePixels > primaryPixels) {
          return bestIdx;
        }
      }

      return 0;
    },
    [accessibleSources, qualitySortMode, sourceHealthById],
  );

  const selectSourceBase = useCallback(
    (id: string) => {
      selectSourceWithVariant(id, getPreferredVariantForSource(id));
    },
    [getPreferredVariantForSource, selectSourceWithVariant],
  );

  const handleSelectActiveVariant = useCallback(
    (variantIdx: number) => {
      if (!rawActiveSource || variantIdx < 0 || variantIdx >= activeVariantUrls.length) return;
      triedInCycleRef.current = new Set([rawActiveSource.id]);
      triedVariantsInSourceRef.current = new Set([variantIdx]);
      failedAutoOpenAttemptRef.current = '';
      sourceLoadStartedAtRef.current = Date.now();

      const vid = videoRef.current;
      if (vid && rawActiveSource.category === 'cinema_vod') {
        const curPos = vid.currentTime;
        const curDur = vid.duration;
        if (
          Number.isFinite(curPos) &&
          Number.isFinite(curDur) &&
          curPos > 5 &&
          curDur >= 30 &&
          curDur <= 86400 * 2
        ) {
          const snapSec = Math.floor(curPos);
          if (isIptvVirtualSourceId(rawActiveSource.id)) {
            setIptvVodResumeSec(snapSec);
          } else if (isCinemaVirtualSourceId(rawActiveSource.id)) {
            setCinemaResumeSec(snapSec);
          }
        }
      }

      if (variantIdx === safeActiveVariantIndex) {
        reloadActiveSource();
        return;
      }

      setActiveVariantIndex(variantIdx);
    },
    [activeVariantUrls.length, rawActiveSource, reloadActiveSource, safeActiveVariantIndex],
  );

  const cycleActiveVariant = useCallback(() => {
    if (!rawActiveSource || activeVariantUrls.length <= 1) return;
    const nextIdx = (safeActiveVariantIndex + 1) % activeVariantUrls.length;
    handleSelectActiveVariant(nextIdx);
  }, [activeVariantUrls.length, handleSelectActiveVariant, rawActiveSource, safeActiveVariantIndex]);

  const toggleFullscreen = useCallback(async () => {
    if (!canViewContent || !activeSource?.enabled) return;

    if (isTvStarfishShellActive()) {
      setIsOledStageMode((prev) => !prev);
      return;
    }

    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };

    const fullscreenElement = doc.fullscreenElement ?? doc.webkitFullscreenElement;
    if (fullscreenElement) {
      if (document.exitFullscreen) {
        await document.exitFullscreen();
        return;
      }
      if (doc.webkitExitFullscreen) {
        doc.webkitExitFullscreen();
      }
      return;
    }

    // Once oynatici kapsayicisini (playerContainerRef) tam ekran yap ki Cozunurluk/FPS etiketi,
    // TV kanal numarasi OSD'si ve ses/kurtarma bildirimleri tam ekranda da videonun ustunde gorunsun.
    const container = playerContainerRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;

    if (container) {
      if (container.requestFullscreen) {
        try {
          await container.requestFullscreen();
          return;
        } catch {
          // Kapsayici tam ekrani reddedilirse alt elemanlara gec
        }
      } else if (container.webkitRequestFullscreen) {
        try {
          await container.webkitRequestFullscreen();
          return;
        } catch {
          // Kapsayici tam ekrani reddedilirse alt elemanlara gec
        }
      }
    }

    // Kapsayici tam ekran desteklemeyen cihazlar (orn: iPhone iOS Safari) icin dogrudan video/iframe yedegi
    if (playbackMode === 'video' && videoRef.current) {
      const video = videoRef.current as HTMLVideoElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
        webkitEnterFullscreen?: () => void;
      };

      if (video.requestFullscreen) {
        await video.requestFullscreen();
        return;
      }
      if (video.webkitRequestFullscreen) {
        video.webkitRequestFullscreen();
        return;
      }
      if (video.webkitEnterFullscreen) {
        video.webkitEnterFullscreen();
        return;
      }
    }

    if (playbackMode === 'iframe' && iframeRef.current) {
      const iframe = iframeRef.current as HTMLIFrameElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };

      if (iframe.requestFullscreen) {
        await iframe.requestFullscreen();
        return;
      }
      if (iframe.webkitRequestFullscreen) {
        iframe.webkitRequestFullscreen();
        return;
      }
    }

    setPlayerState('failed');
    setPlayerMessage('Tarayici tam ekran API destegi vermiyor.');
  }, [activeSource?.enabled, canViewContent, playbackMode]);

  const computeStepTarget = useCallback(
    (step: 1 | -1): StreamSource | null => {
      const currentInVisibleIdx = enabledVisibleSources.findIndex(
        (source) => source.id === activeSourceId,
      );
      if (currentInVisibleIdx >= 0 && enabledVisibleSources.length > 0) {
        return enabledVisibleSources[
          (currentInVisibleIdx + step + enabledVisibleSources.length) %
            enabledVisibleSources.length
        ];
      }

      // Eger aktif kanal o an secili filtrede (orn. Mac Yayinlari) degilse (orn. TV veya Film kategorisindeyse),
      // Mac Yayinlari'na atlamak yerine kanalin KENDI kategorisi icinde ileri/geri gec!
      const currentLiveObj = accessibleSources.find(
        (source) => source.id === activeSourceId && source.enabled,
      );
      if (currentLiveObj) {
        const sameCategoryPool = accessibleSources.filter(
          (source) => source.enabled && source.category === currentLiveObj.category,
        );
        if (sameCategoryPool.length > 0) {
          const catIdx = sameCategoryPool.findIndex((s) => s.id === currentLiveObj.id);
          const safeCatIdx = catIdx >= 0 ? catIdx : 0;
          setSelectedCategoryFilter(currentLiveObj.category);
          return sameCategoryPool[
            (safeCatIdx + step + sameCategoryPool.length) % sameCategoryPool.length
          ];
        }
      }

      if (enabledVisibleSources.length === 0) {
        setPlayerState('failed');
        setPlayerMessage('Secili listede etkin kaynak yok.');
        return null;
      }

      return enabledVisibleSources[
        (step > 0 ? 0 : enabledVisibleSources.length - 1) % enabledVisibleSources.length
      ];
    },
    [accessibleSources, activeSourceId, enabledVisibleSources],
  );

  useEffect(() => {
    if (!activeSourceId) return;
    if (!accessibleSources.some((item) => item.id === activeSourceId && item.enabled)) return;
    if (committedSourceIdRef.current && committedSourceIdRef.current !== activeSourceId) {
      previousWatchedSourceIdRef.current = committedSourceIdRef.current;
    }
    committedSourceIdRef.current = activeSourceId;
  }, [activeSourceId, accessibleSources]);

  const exitEphemeralSource = useCallback((): string => {
    setEphemeralSource(null);
    const candidateId = committedSourceIdRef.current || previousWatchedSourceIdRef.current;
    const fallback =
      (candidateId
        ? accessibleSources.find((item) => item.id === candidateId && item.enabled)
        : undefined) ??
      visibleSources.find((item) => item.enabled) ??
      accessibleSources.find((item) => item.enabled);

    if (fallback) {
      selectSourceBase(fallback.id);
      return `${fallback.name} kanalina donuldu`;
    }

    setActiveSourceId('');
    setPlayerState('idle');
    setPlayerMessage('Anlik yayin kapatildi.');
    return 'Anlik yayin kapatildi';
  }, [accessibleSources, selectSourceBase, visibleSources]);

  const zapToPreviousChannel = useCallback(() => {
    if (ephemeralSource && activeSourceId === ephemeralSource.id) {
      exitEphemeralSource();
      return;
    }
    const prevId = previousWatchedSourceIdRef.current;
    if (!prevId || prevId === activeSourceId) return;
    const target = accessibleSources.find((item) => item.id === prevId && item.enabled);
    if (!target) return;
    if (!visibleSources.some((item) => item.id === target.id)) {
      setSelectedCategoryFilter('all');
    }
    selectSourceBase(target.id);
  }, [
    accessibleSources,
    activeSourceId,
    ephemeralSource,
    exitEphemeralSource,
    selectSourceBase,
    visibleSources,
  ]);

  const isCinemaTheaterActive =
    canViewContent &&
    isAdmin &&
    isSecretPinUnlocked &&
    workspaceMode === 'cinema' &&
    isCinemaPlaying;
  const isIptvTheaterActive =
    canViewContent && isAdmin && workspaceMode === 'iptv' && isIptvPlaying;
  const isDetachedTheaterActive = isCinemaTheaterActive || isIptvTheaterActive;

  const showIptvZapBanner = useCallback((label: string) => {
    if (iptvZapOsdTimerRef.current !== null) {
      window.clearTimeout(iptvZapOsdTimerRef.current);
    }
    setIptvZapOsd(label);
    iptvZapOsdTimerRef.current = window.setTimeout(() => {
      setIptvZapOsd('');
      iptvZapOsdTimerRef.current = null;
    }, 2400);
  }, []);

  // Favoriye eklemeye gerek kalmadan tiklanan HER VOD film icin arka planda diger aktif sunuculari
  // (hem Turkce hem TMDB Orijinal ismiyle) tarayip oynaticidaki Alternatif/Yedek listesine canli ekler!
  // Favoriye eklemeye gerek kalmadan tiklanan HER VOD film ve Canli TV kanali icin arka planda
  // diger aktif sunuculari kademeli (streaming) tarayip bulunan her yedegi ANINDA oynaticiya baglar!
  const startCrossServerVodHarvest = useCallback(
    (
      virtualId: string,
      isVodStream: boolean,
      baseRawUrls: string[],
      baseCleanUrls: string[],
      baseLabels: string[],
      hint?: IptvVodCrossServerSearchHint,
      fallbackTitle?: string,
    ) => {
      crossVodHarvestAbortRef.current?.abort();
      crossVodHarvestAbortRef.current = null;
      isHarvestingCrossVodRef.current = false;

      const savedPool = loadSavedIptvServers();
      if (savedPool.length === 0 || (!isVodStream && savedPool.length <= 1)) {
        setIsSearchingCrossBackups(false);
        return;
      }

      const effectiveHint: IptvVodCrossServerSearchHint = hint ?? {
        rawTitle: fallbackTitle || '',
      };
      if (!effectiveHint.rawTitle.trim()) {
        setIsSearchingCrossBackups(false);
        return;
      }

      const abortCtrl = new AbortController();
      crossVodHarvestAbortRef.current = abortCtrl;
      isHarvestingCrossVodRef.current = true;
      setIsSearchingCrossBackups(true);

      let appliedBackupUrlCount = 0;
      let autoJumpedOnFailure = false;

      const applyDiscoveredBackupsToPlayer = (
        snap: {
          backupUrls: string[];
          backupLabels: string[];
          matchedServerCount: number;
        },
        isFinalPass: boolean,
      ) => {
        if (abortCtrl.signal.aborted || activeSourceIdRef.current !== virtualId) return;
        if (snap.backupUrls.length === 0) return;
        if (snap.backupUrls.length === appliedBackupUrlCount && !isFinalPass) return;

        appliedBackupUrlCount = snap.backupUrls.length;
        const freshBackupUrls = snap.backupUrls.map((u) => withFreshStreamAttemptParams(u));
        const firstNewIdx = baseCleanUrls.length;
        const combinedCleanUrls = [...baseCleanUrls, ...freshBackupUrls];
        const combinedLabels = [...baseLabels, ...snap.backupLabels];

        setIptvVirtualSource((prev) => {
          if (!prev || prev.id !== virtualId) return prev;
          return {
            ...prev,
            urls: combinedCleanUrls,
            cinemaMeta: {
              ...prev.cinemaMeta,
              variantLabels: combinedLabels,
            },
          };
        });

        setLastIptvLaunch((prev) =>
          prev
            ? {
                ...prev,
                urls: [...baseRawUrls, ...snap.backupUrls],
                variantLabels: combinedLabels,
              }
            : prev,
        );

        if (!autoJumpedOnFailure && playerStateRef.current === 'failed') {
          autoJumpedOnFailure = true;
          triedVariantsInSourceRef.current.add(firstNewIdx);
          setActiveVariantIndex(firstNewIdx);
          showIptvZapBanner(
            `🩺 Diger sunucudan yedek aciliyor (+${snap.matchedServerCount} sunucu bulundu)`,
          );
        } else if (isFinalPass || snap.matchedServerCount === 1) {
          showIptvZapBanner(
            isVodStream
              ? `🎧 +${snap.matchedServerCount} Dublaj / Altyazili / Yedek secenegi hazir (Ust bardan veya Y ile gecis)`
              : `📡 +${snap.matchedServerCount} farkli sunucudan yedek baglandi (Ust menuden / Y ile gecis)`,
          );
        }
      };

      void (async () => {
        try {
          const res = isVodStream
            ? await discoverCrossServerVodBackups({
                rawTitle: effectiveHint.rawTitle,
                year: effectiveHint.year,
                tmdbId: effectiveHint.tmdbId,
                knownAliases: effectiveHint.knownAliases,
                primaryStreamUrls: baseRawUrls,
                primaryServerId: effectiveHint.primaryServerId,
                allServers: savedPool,
                signal: abortCtrl.signal,
                onProgressBackups: (partial) => applyDiscoveredBackupsToPlayer(partial, false),
              })
            : await discoverCrossServerLiveBackups({
                rawChannelName: effectiveHint.rawTitle,
                primaryStreamUrls: baseRawUrls,
                primaryServerId: effectiveHint.primaryServerId,
                allServers: savedPool,
                signal: abortCtrl.signal,
                onProgressBackups: (partial) => applyDiscoveredBackupsToPlayer(partial, false),
              });

          if (abortCtrl.signal.aborted || activeSourceIdRef.current !== virtualId) {
            return;
          }

          isHarvestingCrossVodRef.current = false;
          setIsSearchingCrossBackups(false);
          applyDiscoveredBackupsToPlayer(res, true);
        } catch {
          if (!abortCtrl.signal.aborted) {
            isHarvestingCrossVodRef.current = false;
            setIsSearchingCrossBackups(false);
          }
        }
      })();
    },
    [showIptvZapBanner],
  );

  const launchIptvQueueIndex = useCallback(
    (targetIdx: number): boolean => {
      const queue = iptvSiblingQueueRef.current;
      if (targetIdx < 0 || targetIdx >= queue.length) return false;
      const target = queue[targetIdx];
      if (!target || target.urls.length === 0) return false;

      if (iptvSiblingIdxRef.current >= 0 && iptvSiblingIdxRef.current !== targetIdx) {
        prevIptvSiblingIdxRef.current = iptvSiblingIdxRef.current;
      }
      iptvSiblingIdxRef.current = targetIdx;
      iptvRuntimeCache.lastPlayedItemId = target.itemId;

      const cleanUrls = target.urls.map((u) => withFreshStreamAttemptParams(u));
      iptvVirtualSeqRef.current += 1;
      const virtualId = `${IPTV_VIRTUAL_SOURCE_PREFIX}${Date.now()}_${iptvVirtualSeqRef.current}`;
      const computedLabels =
        target.variantLabels && target.variantLabels.length === cleanUrls.length
          ? target.variantLabels
          : cleanUrls.map((u, idx) => {
              if (target.isVod) return idx === 0 ? 'Ana Akis' : `Yedek ${idx}`;
              return isHlsUrl(u) ? 'HLS (.m3u8)' : 'Direkt TS';
            });

      const queueVodSe = target.isVod ? parseSeasonEpisodeTag(target.title) : null;
      const virtualSource: StreamSource = {
        id: virtualId,
        name: target.title,
        url: cleanUrls[0],
        urls: cleanUrls,
        category: target.isVod ? 'cinema_vod' : 'tv',
        enabled: true,
        cinemaMeta: {
          ...(target.poster ? { poster: target.poster } : {}),
          ...(target.isVod
            ? {
                mediaType: queueVodSe ? 'series' : 'movie',
                ...(target.vodCrossServerSearch?.year
                  ? { year: target.vodCrossServerSearch.year }
                  : {}),
                ...(target.vodCrossServerSearch?.tmdbId
                  ? { tmdbId: target.vodCrossServerSearch.tmdbId }
                  : {}),
              }
            : {}),
          variantLabels: computedLabels,
        },
      };

      if (target.isVod) {
        const pKey =
          target.progressKey ||
          buildIptvVodProgressKey({
            rawTitle: target.vodCrossServerSearch?.rawTitle || target.title,
            itemId: target.itemId,
            year: target.vodCrossServerSearch?.year,
          });
        if (iptvProgressByVirtualIdRef.current.size > 60) {
          const oldestVid = iptvProgressByVirtualIdRef.current.keys().next().value;
          if (oldestVid) iptvProgressByVirtualIdRef.current.delete(oldestVid);
        }
        iptvProgressByVirtualIdRef.current.set(virtualId, {
          progressKey: pKey,
          title: target.title,
        });
        const savedEntry = pKey.startsWith('secret_vod::')
          ? loadSecretVodProgressMap()[pKey]
          : loadIptvVodProgressMap()[pKey];
        setIptvVodResumeSec(savedEntry && savedEntry.pos > 5 ? savedEntry.pos : 0);
      } else {
        setIptvVodResumeSec(0);
      }

      setLastIptvLaunch({
        title: target.title,
        urls: target.urls,
        variantLabels: target.variantLabels,
        favoriteKey: target.favoriteKey,
        progressKey: target.progressKey,
        isVod: target.isVod,
        poster: target.poster,
        vodCrossServerSearch: target.vodCrossServerSearch,
        siblingQueue: queue,
        siblingIndex: targetIdx,
      });
      setIptvVirtualSource(virtualSource);
      prevActiveSourceIdRef.current = virtualId;
      triedInCycleRef.current = new Set([virtualId]);
      triedVariantsInSourceRef.current = new Set([0]);
      failedAutoOpenAttemptRef.current = '';
      sourceLoadStartedAtRef.current = Date.now();
      setActiveVariantIndex(0);
      setActiveSourceId(virtualId);
      setReloadNonce((prev) => prev + 1);
      showIptvZapBanner(`📡 ${targetIdx + 1}/${queue.length} • ${target.title}`);

      startCrossServerVodHarvest(
        virtualId,
        target.isVod,
        target.urls,
        cleanUrls,
        computedLabels,
        target.vodCrossServerSearch,
        target.title,
      );
      return true;
    },
    [showIptvZapBanner, startCrossServerVodHarvest],
  );

  const stepIptvQueueItem = useCallback(
    (step: 1 | -1): boolean => {
      if (!isIptvTheaterActive) return false;
      const queue = iptvSiblingQueueRef.current;
      if (queue.length <= 1) {
        showIptvZapBanner('📡 Bu IPTV listesinde tek icerik bulunuyor');
        // KRITIK: true dondur ki ASLA Canli TV Mac Yayinlari listesine sizmasin!
        return true;
      }
      const curIdx = iptvSiblingIdxRef.current >= 0 ? iptvSiblingIdxRef.current : 0;
      const nextIdx = (curIdx + step + queue.length) % queue.length;
      return launchIptvQueueIndex(nextIdx) || true;
    },
    [isIptvTheaterActive, launchIptvQueueIndex, showIptvZapBanner],
  );

  const stepCinemaTheaterItem = useCallback(
    (step: 1 | -1): boolean => {
      if (!isCinemaTheaterActive) return false;

      // 1. Acik olan Sinema kaydi cok bolumlu bir diziyse dogrudan Onceki / Sonraki bolume gec!
      if (
        cinemaVirtualSource &&
        cinemaVirtualSource.cinemaMeta?.mediaType === 'series' &&
        activeVariantUrls.length > 1
      ) {
        const nextVar =
          (safeActiveVariantIndex + step + activeVariantUrls.length) % activeVariantUrls.length;
        const labels = cinemaVirtualSource.cinemaMeta?.variantLabels ?? [];
        const chosenLabel = getSourceVariantLabel(nextVar, labels);
        const baseTitle =
          customCinemaSources.find(
            (s) => getCinemaItemKey(customSourceToCatalogItem(s)) === activeCinemaItemKey,
          )?.name ?? cinemaVirtualSource.name.split(' • ')[0];
        const nextDisplayTitle = chosenLabel ? `${baseTitle} • ${chosenLabel}` : baseTitle;

        setCinemaVirtualSource((prev) =>
          prev ? { ...prev, name: nextDisplayTitle } : prev,
        );
        setCinemaResumeSec(0);
        handleSelectActiveVariant(nextVar);
        showIptvZapBanner(`🎬 ${nextDisplayTitle}`);
        return true;
      }

      // 2. Tekil filmse kisisel Sinema arsivindeki (customCinemaSources) siradaki / onceki filme gec!
      if (customCinemaSources.length > 1) {
        const curIdx = customCinemaSources.findIndex(
          (s) => getCinemaItemKey(customSourceToCatalogItem(s)) === activeCinemaItemKey,
        );
        const safeIdx = curIdx >= 0 ? curIdx : 0;
        const nextSrc =
          customCinemaSources[
            (safeIdx + step + customCinemaSources.length) % customCinemaSources.length
          ];
        if (nextSrc) {
          const urls = nextSrc.urls?.length ? nextSrc.urls : [nextSrc.url];
          const labels = urls.map((_, idx) =>
            getSourceVariantLabel(idx, nextSrc.cinemaMeta?.variantLabels),
          );
          const chosenLabel = labels[0] ?? '';
          const se = parseSeasonEpisodeTag(chosenLabel);
          const catItem = customSourceToCatalogItem(nextSrc);
          const nextKey = getCinemaItemKey(catItem);
          const updatedHistory = recordCinemaLaunchHistory(favoriteScope, {
            itemKey: nextKey,
            imdbId: nextSrc.cinemaMeta?.imdbId,
            customSourceId: nextSrc.id,
            mediaType: nextSrc.cinemaMeta?.mediaType ?? 'movie',
            title: nextSrc.name,
            poster: nextSrc.cinemaMeta?.poster,
            backdrop: nextSrc.cinemaMeta?.backdrop,
            year: nextSrc.cinemaMeta?.year,
            rating: nextSrc.cinemaMeta?.rating,
            season: se?.season,
            episode: se?.episode,
            episodeTitle: chosenLabel,
            variantIndex: 0,
            variantLabel: chosenLabel,
          });
          setCinemaProgressMap(updatedHistory);
          const savedProg = cinemaProgressMap[nextKey];
          const resumeSec =
            savedProg && savedProg.variantIndex === 0 && savedProg.positionSec > 15
              ? Math.floor(savedProg.positionSec)
              : 0;
          const displayTitle =
            nextSrc.cinemaMeta?.mediaType === 'series' && chosenLabel
              ? `${nextSrc.name} • ${chosenLabel}`
              : nextSrc.name;

          const virtualId = `${CINEMA_VIRTUAL_SOURCE_PREFIX}${nextKey}`;
          setCinemaVirtualSource({
            id: virtualId,
            name: displayTitle,
            url: urls[0],
            urls,
            category: 'cinema_vod',
            enabled: true,
            cinemaMeta: {
              ...nextSrc.cinemaMeta,
              variantLabels: labels,
            },
          });
          setActiveCinemaItemKey(nextKey);
          setCinemaResumeSec(resumeSec);
          prevActiveSourceIdRef.current = virtualId;
          triedInCycleRef.current = new Set([virtualId]);
          triedVariantsInSourceRef.current = new Set([0]);
          failedAutoOpenAttemptRef.current = '';
          sourceLoadStartedAtRef.current = Date.now();
          setActiveVariantIndex(0);
          setActiveSourceId(virtualId);
          setReloadNonce((prev) => prev + 1);
          showIptvZapBanner(`🎬 ${displayTitle}`);
          return true;
        }
      }

      showIptvZapBanner('🎬 Sinema arsivinde baska kayit bulunmuyor');
      // KRITIK: true dondur ki ASLA Canli TV Mac Yayinlari listesine sizmasin!
      return true;
    },
    [
      activeCinemaItemKey,
      activeVariantUrls.length,
      cinemaProgressMap,
      cinemaVirtualSource,
      customCinemaSources,
      favoriteScope,
      handleSelectActiveVariant,
      isCinemaTheaterActive,
      safeActiveVariantIndex,
      showIptvZapBanner,
    ],
  );

  const stepActiveWorkspaceItem = useCallback(
    (step: 1 | -1): boolean => {
      if (isIptvTheaterActive) {
        return stepIptvQueueItem(step);
      }
      if (isCinemaTheaterActive) {
        return stepCinemaTheaterItem(step);
      }
      // Canli TV'de Anlik Link (ephemeralSource) aciksa ve birden fazla linki varsa kendi icinde don, yoksa Canli TV'ye gecme:
      if (ephemeralSource && activeSourceId === ephemeralSource.id) {
        if (activeVariantUrls.length > 1) {
          const nextVar =
            (safeActiveVariantIndex + step + activeVariantUrls.length) %
            activeVariantUrls.length;
          handleSelectActiveVariant(nextVar);
        } else {
          showIptvZapBanner('⚡ Anlik yayinda tek link bulunuyor');
        }
        return true;
      }
      return false;
    },
    [
      activeSourceId,
      activeVariantUrls.length,
      ephemeralSource,
      handleSelectActiveVariant,
      isCinemaTheaterActive,
      isIptvTheaterActive,
      safeActiveVariantIndex,
      showIptvZapBanner,
      stepCinemaTheaterItem,
      stepIptvQueueItem,
    ],
  );

  const handleReturnFromDetachedTheater = useCallback(() => {
    setIsOledStageMode(false);
    if (workspaceMode === 'iptv') {
      setIsCinemaPlaying(false);
      setIsIptvPlaying(false);
      setIptvVirtualSource(null);
      setActiveSourceId((prev) => (isIptvVirtualSourceId(prev) ? '' : prev));
      setPlayerState('idle');
      return;
    }
    if (workspaceMode === 'cinema') {
      setIsIptvPlaying(false);
      setIsCinemaPlaying(false);
    }
  }, [workspaceMode]);

  const {
    isTvMode,
    toggleTvMode,
    focusedSourceId,
    setFocusedSourceId,
    tvFocusArea,
    setTvFocusArea,
    tvCategoryIndex,
    setTvCategoryIndex,
    tvPlayerControlIndex,
    setTvPlayerControlIndex,
    channelNumberOsd,
  } = useTvNavigation({
    canViewContent,
    workspaceMode,
    isDetachedTheaterActive,
    onReturnFromTheater: handleReturnFromDetachedTheater,
    isLeftPanelOpen,
    openLeftPanel,
    toggleLeftPanel,
    closeLeftPanel,
    isOledStageMode,
    toggleOledStageMode,
    exitOledStageMode,
    showSourceList,
    setShowSourceList,
    activeSourceId,
    tvNavigableSources: enabledVisibleSources,
    tvCategoryOptions,
    selectedCategoryFilter,
    onSelectCategoryFilter: setSelectedCategoryFilter,
    tvPlayerControls,
    playbackMode,
    videoRef,
    onSelectSource: selectSourceBase,
    onZapPreviousChannel: () => {
      if (isIptvTheaterActive) {
        if (prevIptvSiblingIdxRef.current >= 0) {
          launchIptvQueueIndex(prevIptvSiblingIdxRef.current);
        }
        return;
      }
      if (isCinemaTheaterActive) return;
      zapToPreviousChannel();
    },
    onToggleAutoSwitch: () => setAutoSwitch((prev) => !prev),
    onCycleVariant: cycleActiveVariant,
    onSeekToLive: () => {
      handleSeekToLive();
    },
    onReloadSource: reloadActiveSource,
    onPreviousSource: () => {
      if (stepActiveWorkspaceItem(-1)) return;
      const target = computeStepTarget(-1);
      if (target) {
        selectSourceBase(target.id);
        setFocusedSourceId(target.id);
      }
    },
    onNextSource: () => {
      if (stepActiveWorkspaceItem(1)) return;
      const target = computeStepTarget(1);
      if (target) {
        selectSourceBase(target.id);
        setFocusedSourceId(target.id);
      }
    },
    onToggleFullscreen: () => void toggleFullscreen(),
  });

  const selectSource = useCallback(
    (id: string) => {
      if (id === activeSourceId) return;
      selectSourceBase(id);
      if (isTvMode) {
        setFocusedSourceId(id);
      }
    },
    [activeSourceId, isTvMode, selectSourceBase, setFocusedSourceId],
  );

  const handleOpenChannelsFromStage = useCallback(() => {
    setIsOledStageMode(false);
    setLeftPanelMode('open');
    openLeftPanel();
    setShowSourceList(true);
    if (isTvMode) {
      setTvFocusArea('sources');
    }
  }, [isTvMode, openLeftPanel, setTvFocusArea]);

  const handleSelectSourceVariant = useCallback(
    (sourceId: string, variantIdx: number) => {
      if (sourceId === activeSourceId) {
        handleSelectActiveVariant(variantIdx);
        return;
      }
      selectSourceWithVariant(sourceId, variantIdx);
      if (isTvMode) {
        setFocusedSourceId(sourceId);
      }
    },
    [
      activeSourceId,
      handleSelectActiveVariant,
      isTvMode,
      selectSourceWithVariant,
      setFocusedSourceId,
    ],
  );

  const switchToNextSource = useCallback(() => {
    if (stepActiveWorkspaceItem(1)) return;
    const target = computeStepTarget(1);
    if (!target) return;
    selectSourceBase(target.id);
    if (isTvMode) {
      setFocusedSourceId(target.id);
      setTvFocusArea('sources');
    }
  }, [
    computeStepTarget,
    isTvMode,
    selectSourceBase,
    setFocusedSourceId,
    setTvFocusArea,
    stepActiveWorkspaceItem,
  ]);

  const switchToPreviousSource = useCallback(() => {
    if (stepActiveWorkspaceItem(-1)) return;
    const target = computeStepTarget(-1);
    if (!target) return;
    selectSourceBase(target.id);
    if (isTvMode) {
      setFocusedSourceId(target.id);
      setTvFocusArea('sources');
    }
  }, [
    computeStepTarget,
    isTvMode,
    selectSourceBase,
    setFocusedSourceId,
    setTvFocusArea,
    stepActiveWorkspaceItem,
  ]);

  const handleRemoteOpenSource = useCallback(
    (targetSourceId: string, variantIdx: number): { ok: boolean; label: string } => {
      const target = accessibleSources.find(
        (item) => item.id === targetSourceId && item.enabled,
      );
      if (!target) {
        return { ok: false, label: '' };
      }

      if (!visibleSources.some((item) => item.id === target.id)) {
        setSelectedCategoryFilter('all');
      }
      if (searchQuery.trim()) {
        setSearchQuery('');
      }

      const targetUrls = target.urls && target.urls.length > 0 ? target.urls : [target.url];
      const safeVar = variantIdx >= 0 && variantIdx < targetUrls.length ? variantIdx : 0;

      if (isMultiView) {
        setMultiViewMode('single');
      }

      if (target.id === activeSourceId && safeVar === safeActiveVariantIndex) {
        reloadActiveSource();
      } else {
        selectSourceWithVariant(target.id, safeVar);
        if (isTvMode) {
          setFocusedSourceId(target.id);
        }
      }

      return { ok: true, label: target.name };
    },
    [
      accessibleSources,
      activeSourceId,
      isMultiView,
      isTvMode,
      reloadActiveSource,
      safeActiveVariantIndex,
      searchQuery,
      selectSourceWithVariant,
      setFocusedSourceId,
      visibleSources,
    ],
  );

  const handleRemoteCycleVariant = useCallback((): string => {
    if (!rawActiveSource || activeVariantUrls.length <= 1) {
      return 'Bu kanalda yedek link yok';
    }
    const nextIdx = (safeActiveVariantIndex + 1) % activeVariantUrls.length;
    handleSelectActiveVariant(nextIdx);
    return `${getSourceVariantLabel(nextIdx)} secildi`;
  }, [activeVariantUrls.length, handleSelectActiveVariant, rawActiveSource, safeActiveVariantIndex]);

  const handleRemoteToggleMute = useCallback((): string => {
    const video = videoRef.current;
    if (!video || playbackMode !== 'video') {
      return 'Iframe yayinda ses TV kumandasindan ayarlanir';
    }
    const nextMuted = !video.muted;
    video.muted = nextMuted;
    if (!nextMuted && video.volume === 0) {
      video.volume = 1;
    }
    if (!nextMuted && video.paused) {
      void video.play().catch(() => undefined);
    }
    return nextMuted ? 'TV sesi kapatildi' : 'TV sesi acildi';
  }, [playbackMode]);

  const {
    isTvReceiver,
    toggleTvReceiverMode,
    thisDeviceName,
    remoteReceivers,
    selectedTargetId,
    setSelectedTargetId,
    activeTargetReceiver,
    castStatusNotice,
    remoteOsdMessage,
    castSourceToTv,
    castInstantUrlsToTv,
    sendTvCommand,
  } = useTvRemoteCast({
    storageMode,
    authUserEmail,
    canViewContent,
    activeSourceId,
    activeSourceName: activeSource?.name ?? '',
    activeVariantIndex: safeActiveVariantIndex,
    activeVariantCount: activeVariantUrls.length,
    isLiveStream: liveSummary.isLive,
    isBehindLive: liveSummary.isBehind,
    autoCatchUpEnabled: liveSummary.autoCatchUp,
    isOledStageMode,
    onRemoteOpenSource: handleRemoteOpenSource,
    onRemoteOpenInstantUrl: (urls, title, mode, variantIdx) =>
      launchInstantStream(urls, title, mode, variantIdx),
    onRemoteExitEphemeral: exitEphemeralSource,
    onRemoteSeekLive: handleSeekToLive,
    onRemoteToggleAutoCatchUp: handleToggleAutoCatchUpFromRemote,
    onRemoteReload: () => {
      reloadActiveSource();
      return 'Yayin yenilendi';
    },
    onRemoteCycleVariant: handleRemoteCycleVariant,
    onRemotePrevChannel: () => {
      switchToPreviousSource();
      return 'Onceki kanala gecildi';
    },
    onRemoteNextChannel: () => {
      switchToNextSource();
      return 'Sonraki kanala gecildi';
    },
    onRemoteZap: () => {
      if (isIptvTheaterActive) {
        if (prevIptvSiblingIdxRef.current >= 0) {
          launchIptvQueueIndex(prevIptvSiblingIdxRef.current);
          return 'Onceki IPTV kanalina donuldu';
        }
        return 'Onceki IPTV kanali yok';
      }
      if (isCinemaTheaterActive) {
        return 'Sinema modunda Zap aktif degil';
      }
      zapToPreviousChannel();
      return 'Onceki kanala donuldu (Zap)';
    },
    onRemoteToggleOledStage: () => {
      const nextStage = !isOledStageMode;
      setIsOledStageMode(nextStage);
      return nextStage ? 'OLED Sahne acildi' : 'OLED Sahne kapatildi';
    },
    onRemoteToggleMute: handleRemoteToggleMute,
    onRemoteToggleLeftPanel: () => {
      if (isOledStageMode) {
        setIsOledStageMode(false);
        setLeftPanelMode('open');
        openLeftPanel();
        return 'Kanal listesi acildi';
      }
      toggleLeftPanel();
      return 'Kanal listesi degistirildi';
    },
  });

  const canCastToTv = remoteReceivers.length > 0;

  const scheduleLeftPanelOpenFromEdge = useCallback(() => {
    if (isTvMode || !isLeftPanelAuto || isLeftPanelOpen) return;
    clearLeftPanelCloseTimer();
    clearLeftPanelOpenTimer();
    leftPanelOpenTimerRef.current = window.setTimeout(() => {
      setIsLeftPanelOpen(true);
      leftPanelOpenTimerRef.current = null;
    }, LEFT_PANEL_OPEN_DELAY_MS);
  }, [clearLeftPanelCloseTimer, clearLeftPanelOpenTimer, isLeftPanelAuto, isLeftPanelOpen, isTvMode]);

  const scheduleLeftPanelClose = useCallback(() => {
    if (isTvMode || !isLeftPanelAuto) return;
    clearLeftPanelOpenTimer();
    clearLeftPanelCloseTimer();
    leftPanelCloseTimerRef.current = window.setTimeout(() => {
      setIsLeftPanelOpen(false);
      leftPanelCloseTimerRef.current = null;
    }, LEFT_PANEL_CLOSE_DELAY_MS);
  }, [clearLeftPanelCloseTimer, clearLeftPanelOpenTimer, isLeftPanelAuto, isTvMode]);

  useEffect(() => {
    if (!supabase) return;

    let isMounted = true;

    void supabase.auth.getSession().then(({ data }) => {
      if (!isMounted) return;
      const sessionEmail = data.session?.user.email?.toLowerCase() ?? '';
      setAuthUserEmail(sessionEmail);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const nextEmail = session?.user.email?.toLowerCase() ?? '';
      if (!nextEmail && event === 'TOKEN_REFRESHED') {
        return;
      }
      setAuthUserEmail((prev) => (prev === nextEmail ? prev : nextEmail));
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const loadViewerEmails = useCallback(async () => {
    if (!supabase || !isAdmin) {
      setViewerEmails([]);
      return;
    }

    setIsLoadingViewers(true);
    const result = await fetchViewerEmails();
    setIsLoadingViewers(false);

    if (result.errorMessage) {
      setPlayerState('failed');
      setPlayerMessage(`Izin listesi yuklenemedi: ${result.errorMessage}`);
      return;
    }

    setViewerEmails(result.emails);
  }, [isAdmin]);

  const loadAccessLogs = useCallback(async () => {
    if (!supabase || !isAdmin || storageMode !== 'cloud') {
      setAccessLogs([]);
      setAccessLogsError('');
      return;
    }

    setIsLoadingAccessLogs(true);
    const result = await fetchAccessLogs(100);
    setIsLoadingAccessLogs(false);

    setAccessLogsError(result.errorMessage ?? '');
    setAccessLogs(result.logs);
  }, [isAdmin, storageMode]);

  useEffect(() => {
    if (storageMode !== 'cloud' || !isAdmin) {
      setViewerEmails([]);
      return;
    }
    void loadViewerEmails();
  }, [storageMode, isAdmin, loadViewerEmails]);

  useEffect(() => {
    if (storageMode !== 'cloud' || !isAdmin) {
      setAccessLogs([]);
      setAccessLogsError('');
      return;
    }
    void loadAccessLogs();
  }, [storageMode, isAdmin, loadAccessLogs]);

  const handleApplyCloudSync = useCallback(
    (result: FetchCloudSourcesResult, kind: RealtimeSyncKind): string | null => {
      if (Date.now() - lastDragPreviewAtRef.current < 3000) {
        return null;
      }

      setSupportsCloudOrdering(result.supportsCloudOrdering);

      if (result.errorMessage) {
        if (result.isPermissionError && hasSourceAccessRef.current) {
          setSources([]);
          setHasSourceAccess(false);
          setPlayerState('failed');
          setPlayerMessage('Bu hesapla izleme izni yok. Admin seni izin listesine eklemeli.');
          return 'Izleme izni guncellendi.';
        }
        return null;
      }

      syncHuhuWorkerBaseUrlFromSources(result.sources);

      if (!hasSourceAccessRef.current) {
        setSources(result.sources);
        setHasSourceAccess(true);
        setShowSourceList(true);
        setPlayerState('idle');
        setPlayerMessage('Izleme izni tanimlandi. Kaynaklar buluttan yuklendi.');
        return 'Canli senkron: Izleme izni aktiflesti.';
      }

      const currentSources = sourcesRef.current;
      if (
        areSourceListsEqual(currentSources, result.sources) &&
        areCinemaMetaListsEqual(currentSources, result.sources)
      ) {
        return null;
      }

      const currentActiveId = activeSourceIdRef.current;
      if (currentActiveId) {
        const prevActive = currentSources.find((item) => item.id === currentActiveId);
        const nextActive = result.sources.find((item) => item.id === currentActiveId);
        if (prevActive && nextActive && nextActive.enabled) {
          const prevUrls = prevActive.urls?.length ? prevActive.urls : [prevActive.url];
          const nextUrls = nextActive.urls?.length ? nextActive.urls : [nextActive.url];

          if (playerStateRef.current === 'failed') {
            let freshIdx = nextUrls.findIndex(
              (u, idx) => u !== prevUrls[idx] && !prevUrls.includes(u),
            );
            if (freshIdx === -1) {
              freshIdx = nextUrls.findIndex((u, idx) => u !== prevUrls[idx]);
            }
            if (freshIdx >= 0) {
              triedInCycleRef.current = new Set([nextActive.id]);
              triedVariantsInSourceRef.current = new Set([freshIdx]);
              failedAutoOpenAttemptRef.current = '';
              sourceLoadStartedAtRef.current = Date.now();
              if (freshIdx === activeVariantIndexRef.current) {
                setReloadNonce((prev) => prev + 1);
              } else {
                setActiveVariantIndex(freshIdx);
              }
            }
          } else {
            // Yayin o an TV'de sorunsuz oynuyorsa ve Oto-Tazeleyici Ana Yayin'a yeni 1 saatlik token yazip
            // mevcut oynayan linki Yedek 1'e kaydirdiysa: aktif indeks isaretcisini sessizce Yedek 1'e kaydir.
            // Boylece activeSource.url hic degismez (sifir kesinti), ilk link bittiginde ise yeni Ana Yayin'a otomatik gecer.
            const currentPlayingUrl = prevUrls[activeVariantIndexRef.current] ?? prevActive.url;
            const preservedIdx = nextUrls.findIndex((u) => u === currentPlayingUrl);
            if (preservedIdx >= 0) {
              triedVariantsInSourceRef.current = new Set([preservedIdx]);
              if (preservedIdx !== activeVariantIndexRef.current) {
                setActiveVariantIndex(preservedIdx);
              }
            }
          }
        }
      }

      const filterPublicDiff = (list: StreamSource[]) =>
        secretVodRuntimeCache.isUnlocked
          ? list.filter((s) => s.category !== 'iptv_vault')
          : list.filter(
              (s) =>
                s.category !== 'cinema_vod' &&
                s.category !== 'hidden' &&
                s.category !== 'iptv_vault',
            );
      const summary = describeSourceDiff(
        filterPublicDiff(currentSources),
        filterPublicDiff(result.sources),
      );
      setSources(result.sources);
      return kind === 'viewers' ? null : summary;
    },
    [],
  );

  const { realtimeStatus, syncBanner } = useRealtimeSourcesSync({
    storageMode,
    authUserEmail,
    isAdmin,
    onApplyCloudSync: handleApplyCloudSync,
    onSyncViewersForAdmin: loadViewerEmails,
  });

  useEffect(() => {
    let isMounted = true;

    async function loadSources() {
      if (!isMounted) return;
      setIsLoadingSources(true);

      const applyRestoredChannel = (loadedList: StreamSource[], scope: string, adminFlag: boolean) => {
        const saved = loadLastWatchedState(scope);
        if (!saved?.sourceId) return;
        const liveOnly = loadedList.filter(
          (item) => item.category !== 'cinema_vod' && item.category !== 'iptv_vault',
        );
        const accessible = adminFlag
          ? liveOnly
          : liveOnly.filter(
              (item) =>
                item.enabled &&
                item.category !== 'film' &&
                item.category !== 'music' &&
                item.category !== 'hidden',
            );
        const matched = accessible.find((item) => item.id === saved.sourceId && item.enabled);
        if (!matched) return;

        if (saved.category === 'all') {
          setSelectedCategoryFilter('all');
        } else if (
          saved.category === 'favorites' &&
          loadFavoriteIds(scope).includes(matched.id)
        ) {
          setSelectedCategoryFilter('favorites');
        } else {
          setSelectedCategoryFilter(matched.category);
        }

        prevActiveSourceIdRef.current = matched.id;
        committedSourceIdRef.current = matched.id;
        triedInCycleRef.current = new Set([matched.id]);
        triedVariantsInSourceRef.current = new Set([0]);
        setActiveVariantIndex(0);
        setActiveSourceId(matched.id);
      };

      if (!supabase) {
        const localList = getLocalSources();
        syncHuhuWorkerBaseUrlFromSources(localList);
        setSources(localList);
        applyRestoredChannel(localList, 'local', true);
        setStorageMode('local');
        setHasSourceAccess(true);
        setIsLoadingSources(false);
        return;
      }

      setStorageMode('cloud');
      setHasSourceAccess(false);

      if (!authUserEmail) {
        setSources([]);
        setPlayerState('idle');
        setPlayerMessage('Kaynaklari gormek icin giris yapin.');
        setIsLoadingSources(false);
        return;
      }

      const result = await fetchCloudSources();
      if (!isMounted) return;

      setSupportsCloudOrdering(result.supportsCloudOrdering);

      if (result.errorMessage) {
        setSources([]);
        setHasSourceAccess(false);
        setPlayerState('failed');
        if (result.isPermissionError) {
          setPlayerMessage('Bu hesapla izleme izni yok. Admin seni izin listesine eklemeli.');
        } else {
          setPlayerMessage(`Bulut kaynaklari yuklenemedi: ${result.errorMessage}`);
        }
        setIsLoadingSources(false);
        return;
      }

      syncHuhuWorkerBaseUrlFromSources(result.sources);
      setSources(result.sources);
      applyRestoredChannel(result.sources, authUserEmail, isAdminEmail(authUserEmail));
      setHasSourceAccess(true);
      setShowSourceList(true);
      setPlayerState('idle');
      setPlayerMessage('Kaynaklar buluttan yuklendi.');
      setIsLoadingSources(false);
    }

    void loadSources();

    return () => {
      isMounted = false;
    };
  }, [authUserEmail]);

  useEffect(() => {
    if (isLoadingSources || storageMode !== 'local') return;
    saveLocalSources(sources);
  }, [sources, storageMode, isLoadingSources]);

  useEffect(() => {
    if (isLoadingSources || !canViewContent || !activeSourceId) return;
    if (!accessibleSources.some((item) => item.id === activeSourceId && item.enabled)) return;
    saveLastWatchedState(favoriteScope, {
      sourceId: activeSourceId,
      category: selectedCategoryFilter,
    });
  }, [
    activeSourceId,
    selectedCategoryFilter,
    canViewContent,
    isLoadingSources,
    accessibleSources,
    favoriteScope,
  ]);

  useEffect(() => {
    if (
      (ephemeralSource && activeSourceId === ephemeralSource.id) ||
      (cinemaVirtualSource && activeSourceId === cinemaVirtualSource.id) ||
      (iptvVirtualSource && activeSourceId === iptvVirtualSource.id)
    ) {
      return;
    }

    const isFilteringBySearchOrDisabled =
      searchQuery.trim().length > 0 || statusFilter === 'disabled';
    if (
      isFilteringBySearchOrDisabled &&
      accessibleSources.some((source) => source.id === activeSourceId && source.enabled)
    ) {
      return;
    }

    if (visibleSources.some((source) => source.id === activeSourceId && source.enabled)) {
      return;
    }

    const scopedList = visibleSources.length > 0 ? visibleSources : accessibleSources;
    const fallback = scopedList.find((source) => source.enabled) ?? scopedList[0];
    prevActiveSourceIdRef.current = fallback?.id ?? '';
    setActiveSourceId(fallback?.id ?? '');
    setActiveVariantIndex(0);
    triedVariantsInSourceRef.current = new Set([0]);
    triedInCycleRef.current = new Set(fallback ? [fallback.id] : []);
  }, [
    iptvVirtualSource,
    cinemaVirtualSource,
    ephemeralSource,
    visibleSources,
    accessibleSources,
    activeSourceId,
    searchQuery,
    statusFilter,
  ]);

  const activeSourceUrl = activeSource?.url ?? '';
  const activeSourceName = activeSource?.name ?? '';
  const activeSourceEnabled = activeSource?.enabled ?? false;
  const hasActiveSource = Boolean(activeSource);
  const activeDisplayMetaRef = useRef({
    name: activeSourceName,
    variantCount: activeVariantUrls.length,
    variantIndex: safeActiveVariantIndex,
  });
  activeDisplayMetaRef.current = {
    name: activeSourceName,
    variantCount: activeVariantUrls.length,
    variantIndex: safeActiveVariantIndex,
  };

  useEffect(() => {
    if (isMultiView) {
      setPlayerState('idle');
      setPlayerMessage('Coklu izleme acik. Her pencereden kaynak secip izleyebilirsiniz.');
      return;
    }

    if (!hasActiveSource) {
      setPlayerState('idle');
      setPlayerMessage('Kaynak secip yayini baslatin.');
      return;
    }

    if (!activeSourceEnabled) {
      setPlayerState('failed');
      setPlayerMessage(
        'Secili kaynak pasif durumda. Tekrar izlemek icin Aktif butonuna basin veya baska kaynak secin.',
      );
      return;
    }

    const meta = activeDisplayMetaRef.current;
    const variantSuffix =
      meta.variantCount > 1 ? ` (${getSourceVariantLabel(meta.variantIndex)})` : '';

    setPlayerState('loading');
    sourceLoadStartedAtRef.current = Date.now();
    setPlayerMessage(
      playbackMode === 'video'
        ? `${meta.name}${variantSuffix} dahili oynaticida aciliyor...`
        : `${meta.name}${variantSuffix} iframe baglantisi aciliyor...`,
    );

    if (playbackMode === 'iframe') {
      setIframeKey((prev) => prev + 1);
    }
  }, [
    hasActiveSource,
    activeSourceId,
    activeSourceUrl,
    activeSourceEnabled,
    playbackMode,
    isMultiView,
  ]);

  useEffect(() => {
    if (isMultiView || playerState !== 'loading') return;

    const isTunneledOrIptvOrVod =
      isIptvVirtualSourceId(activeSourceId) ||
      isCinemaVirtualSourceId(activeSourceId) ||
      activeSourceUrl.includes('/api/stream?') ||
      activeSourceUrl.includes('/proxy.m3u8?') ||
      activeSourceUrl.includes('/seg?u=') ||
      playbackMode === 'video';

    const waitMs = isTunneledOrIptvOrVod
      ? 32000
      : isHuhuPlayUrl(activeSourceUrl) || Boolean(parseWorkerBackedHuhuUrl(activeSourceUrl))
      ? 20000
      : 12000;
    const timeoutId = window.setTimeout(() => {
      setPlayerState('failed');
      setPlayerMessage(
        'Yayin yuklenemedi veya iframe engellendi. Yayini Yenile butonunu veya yedek linki deneyebilirsiniz.',
      );
    }, waitMs);

    return () => window.clearTimeout(timeoutId);
  }, [
    playerState,
    iframeKey,
    reloadNonce,
    activeSourceId,
    activeSourceUrl,
    safeActiveVariantIndex,
    isMultiView,
  ]);

  const handleOpenCinemaShowcase = useCallback(() => {
    if (!secretVodRuntimeCache.isUnlocked) return;
    sendStarfishControl({ action: 'stop' });
    setIsOledStageMode(false);
    setIsIptvPlaying(false);
    setIptvVirtualSource(null);
    setActiveSourceId((prev) => (isIptvVirtualSourceId(prev) ? '' : prev));
    setWorkspaceMode('cinema');
    setIsCinemaPlaying(false);
  }, []);

  const handleOpenIptvHub = useCallback(() => {
    sendStarfishControl({ action: 'stop' });
    crossVodHarvestAbortRef.current?.abort();
    crossVodHarvestAbortRef.current = null;
    isHarvestingCrossVodRef.current = false;
    setIsSearchingCrossBackups(false);
    setIsOledStageMode(false);
    setIsCinemaPlaying(false);
    setIsIptvPlaying(false);
    // Oynaticidan cikildigi an sanal IPTV kaynagini sifirla ki arka planda eski soket veya bayat URL kalmasin!
    setIptvVirtualSource(null);
    setIptvVodResumeSec(0);
    setActiveSourceId((prev) => (isIptvVirtualSourceId(prev) ? '' : prev));
    setPlayerState('idle');
    setWorkspaceMode('iptv');
  }, []);

  const handleLaunchIptvPlayback = useCallback(
    (request: IptvPlaybackLaunchRequest) => {
      const parsedUrls = parseSourceUrlList('', request.urls);
      if (parsedUrls.length === 0) return;

      // Ayni kanal veya VOD ikinci kez acildiginda bayat oturum onbellegine takilmamasi icin her acilista taze anahtar ekle:
      const cleanUrls = parsedUrls.map((u) => withFreshStreamAttemptParams(u));

      if (isMultiView) {
        setMultiViewMode('single');
      }

      if (request.siblingQueue && request.siblingQueue.length > 0) {
        const nextIdx = request.siblingIndex ?? 0;
        if (
          iptvSiblingQueueRef.current === request.siblingQueue &&
          iptvSiblingIdxRef.current >= 0 &&
          iptvSiblingIdxRef.current !== nextIdx
        ) {
          prevIptvSiblingIdxRef.current = iptvSiblingIdxRef.current;
        } else {
          prevIptvSiblingIdxRef.current = -1;
        }
        iptvSiblingQueueRef.current = request.siblingQueue;
        iptvSiblingIdxRef.current = nextIdx;
      } else {
        iptvSiblingQueueRef.current = [];
        iptvSiblingIdxRef.current = -1;
        prevIptvSiblingIdxRef.current = -1;
      }

      iptvVirtualSeqRef.current += 1;
      const virtualId = `${IPTV_VIRTUAL_SOURCE_PREFIX}${Date.now()}_${iptvVirtualSeqRef.current}`;

      if (request.isVod) {
        const pKey =
          request.progressKey ||
          buildIptvVodProgressKey({
            rawTitle: request.vodCrossServerSearch?.rawTitle || request.title,
            year: request.vodCrossServerSearch?.year,
          });
        if (iptvProgressByVirtualIdRef.current.size > 60) {
          const oldestVid = iptvProgressByVirtualIdRef.current.keys().next().value;
          if (oldestVid) iptvProgressByVirtualIdRef.current.delete(oldestVid);
        }
        iptvProgressByVirtualIdRef.current.set(virtualId, {
          progressKey: pKey,
          title: request.title,
        });
        const savedEntry = pKey.startsWith('secret_vod::')
          ? loadSecretVodProgressMap()[pKey]
          : loadIptvVodProgressMap()[pKey];
        setIptvVodResumeSec(savedEntry && savedEntry.pos > 5 ? savedEntry.pos : 0);
      } else {
        setIptvVodResumeSec(0);
      }

      setLastIptvLaunch(request);
      const computedLabels =
        request.variantLabels && request.variantLabels.length === cleanUrls.length
          ? request.variantLabels
          : cleanUrls.map((u, idx) => {
              if (request.isVod) {
                const edLbl = buildPrimaryVodEditionLabel(request.title);
                return idx === 0 ? edLbl : `${edLbl} [ Yedek ${idx} ]`;
              }
              return isHlsUrl(u) ? 'HLS (.m3u8)' : 'Direkt TS';
            });

      const detectedVodSe = request.isVod ? parseSeasonEpisodeTag(request.title) : null;

      const virtualSource: StreamSource = {
        id: virtualId,
        name: request.title,
        url: cleanUrls[0],
        urls: cleanUrls,
        category: request.isVod ? 'cinema_vod' : 'tv',
        enabled: true,
        cinemaMeta: {
          ...(request.poster ? { poster: request.poster } : {}),
          ...(request.isVod
            ? {
                mediaType: detectedVodSe ? 'series' : 'movie',
                ...(request.vodCrossServerSearch?.year
                  ? { year: request.vodCrossServerSearch.year }
                  : {}),
                ...(request.vodCrossServerSearch?.tmdbId
                  ? { tmdbId: request.vodCrossServerSearch.tmdbId }
                  : {}),
              }
            : {}),
          variantLabels: computedLabels,
        },
      };

      setIptvVirtualSource(virtualSource);
      prevActiveSourceIdRef.current = virtualId;
      triedInCycleRef.current = new Set([virtualId]);
      triedVariantsInSourceRef.current = new Set([0]);
      failedAutoOpenAttemptRef.current = '';
      sourceLoadStartedAtRef.current = Date.now();
      setActiveVariantIndex(0);
      setActiveSourceId(virtualId);
      setReloadNonce((prev) => prev + 1);
      setWorkspaceMode('iptv');
      setIsIptvPlaying(true);

      startCrossServerVodHarvest(
        virtualId,
        request.isVod,
        parsedUrls,
        cleanUrls,
        computedLabels,
        request.vodCrossServerSearch,
        request.title,
      );
    },
    [isMultiView, startCrossServerVodHarvest],
  );

  const handlePersistIptvCloudVault = useCallback(
    async (rawVaultJson: string): Promise<boolean> => {
      if (!isAdmin || storageMode !== 'cloud' || !supabase) return false;

      const compressedPayloads = await buildShardedCompressedIptvCloudVaultPayloads(rawVaultJson);
      if (compressedPayloads.length === 0) return false;

      const allExistingVaultRows = sourcesRef.current.filter((s) => s.category === 'iptv_vault');
      const primaryExisting =
        allExistingVaultRows.find((s) => !s.name.includes('Ek-')) ?? allExistingVaultRows[0] ?? null;
      const shardExistingByName = new Map<string, StreamSource>();
      for (const row of allExistingVaultRows) {
        if (primaryExisting && row.id === primaryExisting.id) continue;
        shardExistingByName.set(row.name.trim(), row);
      }

      const updatedById = new Map<string, string>();
      const newlyInserted: StreamSource[] = [];
      const usedRowIds = new Set<string>();

      for (let idx = 0; idx < compressedPayloads.length; idx += 1) {
        const rowName = idx === 0 ? 'IPTV Bulut Kasasi' : `IPTV Bulut Kasasi Ek-${idx}`;
        const rowPayload = compressedPayloads[idx];
        const existingTarget = idx === 0 ? primaryExisting : shardExistingByName.get(rowName) ?? null;

        if (existingTarget) {
          usedRowIds.add(existingTarget.id);
          if (existingTarget.iptvVaultRaw === rowPayload && existingTarget.name === rowName) {
            continue;
          }
          const res = await updateCloudSource(existingTarget.id, {
            name: rowName,
            urls: [IPTV_VAULT_PLACEHOLDER_URL],
            category: 'iptv_vault',
            enabled: false,
            iptvVaultRaw: rowPayload,
          });
          if (res.errorMessage) {
            if (idx === 0) return false;
            continue;
          }
          updatedById.set(existingTarget.id, rowPayload);
        } else {
          const sortOrder = supportsCloudOrdering
            ? sourcesRef.current.length + newlyInserted.length + 1
            : undefined;
          const inserted = await insertCloudSource(
            {
              name: rowName,
              urls: [IPTV_VAULT_PLACEHOLDER_URL],
              category: 'iptv_vault',
              enabled: false,
              iptvVaultRaw: rowPayload,
            },
            sortOrder,
          );
          if (inserted.errorMessage || !inserted.source) {
            if (idx === 0) return false;
            continue;
          }
          usedRowIds.add(inserted.source.id);
          newlyInserted.push(inserted.source);
        }
      }

      const obsoleteRows = allExistingVaultRows.filter((r) => !usedRowIds.has(r.id));
      for (const oldRow of obsoleteRows) {
        await deleteCloudSource(oldRow.id);
      }
      const obsoleteIdSet = new Set(obsoleteRows.map((r) => r.id));

      if (updatedById.size > 0 || newlyInserted.length > 0 || obsoleteIdSet.size > 0) {
        setSources((prev) => {
          const kept = prev
            .filter((item) => !obsoleteIdSet.has(item.id))
            .map((item) =>
              updatedById.has(item.id)
                ? { ...item, iptvVaultRaw: updatedById.get(item.id) }
                : item,
            );
          for (const ins of newlyInserted) {
            if (!kept.some((s) => s.id === ins.id)) {
              kept.push(ins);
            }
          }
          return kept;
        });
      }

      return true;
    },
    [isAdmin, storageMode, supportsCloudOrdering],
  );

  const handlePromoteIptvFavoriteToLiveTv = useCallback(
    async (params: {
      title: string;
      urls: string[];
      category: 'music' | 'tv';
    }): Promise<{ ok: boolean; merged: boolean; totalUrls: number; errorMessage?: string }> => {
      if (!requireAdmin()) {
        return {
          ok: false,
          merged: false,
          totalUrls: 0,
          errorMessage: 'Yonetici yetkisi gerekli.',
        };
      }

      const cleanTitle = params.title.trim();
      const cleanUrls = parseSourceUrlList('', params.urls);
      if (!cleanTitle || cleanUrls.length === 0) {
        return {
          ok: false,
          merged: false,
          totalUrls: 0,
          errorMessage: 'Gecerli kanal adi veya yayin linki bulunamadi.',
        };
      }

      const normalizedTitle = normalizeSearchText(cleanTitle);
      const existingMatch = sourcesRef.current.find(
        (s) =>
          s.category !== 'cinema_vod' &&
          s.category !== 'iptv_vault' &&
          normalizeSearchText(s.name) === normalizedTitle,
      );

      if (existingMatch) {
        const curUrls =
          existingMatch.urls && existingMatch.urls.length > 0
            ? existingMatch.urls
            : [existingMatch.url];
        const mergedUrls = parseSourceUrlList('', [...curUrls, ...cleanUrls]);

        if (storageMode === 'cloud' && supabase) {
          const upd = await updateCloudSource(existingMatch.id, {
            name: existingMatch.name,
            urls: mergedUrls,
            category: existingMatch.category,
            enabled: true,
            cinemaMeta: existingMatch.cinemaMeta,
          });
          if (upd.errorMessage) {
            return {
              ok: false,
              merged: false,
              totalUrls: 0,
              errorMessage: upd.errorMessage,
            };
          }
        }

        setSources((prev) =>
          prev.map((item) =>
            item.id === existingMatch.id
              ? { ...item, enabled: true, url: mergedUrls[0], urls: mergedUrls }
              : item,
          ),
        );
        return { ok: true, merged: true, totalUrls: mergedUrls.length };
      }

      if (storageMode === 'cloud' && supabase) {
        const sortOrder = supportsCloudOrdering ? sourcesRef.current.length + 1 : undefined;
        const ins = await insertCloudSource(
          {
            name: cleanTitle,
            urls: cleanUrls,
            category: params.category,
            enabled: true,
          },
          sortOrder,
        );
        if (ins.errorMessage || !ins.source) {
          return {
            ok: false,
            merged: false,
            totalUrls: 0,
            errorMessage: ins.errorMessage || 'Buluta kaydedilemedi.',
          };
        }
        setSources((prev) => [...prev, ins.source!]);
        return { ok: true, merged: false, totalUrls: cleanUrls.length };
      }

      const localSource: StreamSource = {
        id: crypto.randomUUID(),
        name: cleanTitle,
        url: cleanUrls[0],
        urls: cleanUrls,
        category: params.category,
        enabled: true,
      };
      setSources((prev) => [...prev, localSource]);
      return { ok: true, merged: false, totalUrls: cleanUrls.length };
    },
    [storageMode, supportsCloudOrdering],
  );

  useEffect(() => {
    if (isMultiView || playerState !== 'failed' || !activeSource) return;

    // 1. Once ayni kanalin kendi yedek linklerini (Yedek 1, Yedek 2...) otomatik dene:
    triedVariantsInSourceRef.current.add(safeActiveVariantIndex);

    if (activeVariantUrls.length > 1) {
      let nextVariantIdx: number | null = null;
      for (let step = 1; step <= activeVariantUrls.length; step += 1) {
        const candidateIdx = (safeActiveVariantIndex + step) % activeVariantUrls.length;
        if (!triedVariantsInSourceRef.current.has(candidateIdx)) {
          nextVariantIdx = candidateIdx;
          break;
        }
      }

      if (nextVariantIdx !== null) {
        const targetVariant = nextVariantIdx;
        const backupTimer = window.setTimeout(() => {
          triedVariantsInSourceRef.current.add(targetVariant);
          setActiveVariantIndex(targetVariant);
        }, 900);

        return () => window.clearTimeout(backupTimer);
      }
    }

    // 1b. Eger acik olan yayin bir ★ IPTV Favorisi (orn. Muzik kanali) ise ve kayitli tum linkleri ucmussa,
    //     oynaticidan cikmadan arka planda 1000 sunuculuk havuzu tarayip YENI calisan sunucuyu canli bagla!
    if (
      isIptvTheaterActive &&
      lastIptvLaunch?.favoriteKey &&
      !isAutoHealingFavRef.current &&
      !attemptedAutoHealVirtualIdsRef.current.has(activeSource.id)
    ) {
      const targetFavKey = lastIptvLaunch.favoriteKey;
      const savedFavs = loadIptvFavorites();
      const matchedFav = savedFavs.find(
        (f) =>
          f.favKey === targetFavKey ||
          Boolean(f.canonicalId && `id:${f.canonicalId}` === targetFavKey),
      );
      const savedPool = loadSavedIptvServers();

      if (matchedFav && savedPool.length > 0) {
        attemptedAutoHealVirtualIdsRef.current.add(activeSource.id);
        isAutoHealingFavRef.current = true;
        setPlayerState('loading');
        setPlayerMessage(
          `🩺 "${matchedFav.cleanDisplayTitle || matchedFav.name}" kayitli linki dusmus; aktif sunucu havuzundan taze kopya aranip onariliyor...`,
        );

        void (async () => {
          try {
            const healRes = await harvestAndHealSingleFavorite(matchedFav, savedPool, {
              verifyPrimaryFirst: false,
              forceReplacePrimary: true,
              probeReplacementBytes: true,
            });

            const nextFavList = savedFavs.map((f) =>
              f.favKey === matchedFav.favKey ? healRes.updated : f,
            );
            saveIptvFavorites(nextFavList);

            const nowTs = Date.now();
            setLocalIptvVaultUpdatedAt(nowTs);
            if (storageMode === 'cloud') {
              const nightMem = exportNightMemoryForCloudVault();
              const curVodProg = loadIptvVodProgressMap();
              const vaultJson = serializeIptvCloudVault({
                servers: savedPool,
                hunterSources: loadIptvHunterSources(),
                favorites: nextFavList,
                ...(nightMem.length > 0 ? { nightMemory: nightMem } : {}),
                ...(Object.keys(curVodProg).length > 0 ? { vodProgress: curVodProg } : {}),
                updatedAt: nowTs,
              });
              void handlePersistIptvCloudVault(vaultJson);
            }

            if (healRes.healedPrimary) {
              const rebuilt = buildAllPlayableUrlsForFavorite(healRes.updated);
              if (rebuilt.urls.length > 0) {
                const updatedQueue = iptvSiblingQueueRef.current.map((qItem) =>
                  qItem.favoriteKey === targetFavKey
                    ? {
                        ...qItem,
                        urls: rebuilt.urls,
                        variantLabels: rebuilt.variantLabels,
                      }
                    : qItem,
                );
                iptvSiblingQueueRef.current = updatedQueue;

                showIptvZapBanner(
                  `🩺 Onarildi: ${healRes.updated.serverName} (+${healRes.backupCount} yedek)`,
                );
                handleLaunchIptvPlayback({
                  title: healRes.updated.cleanDisplayTitle || healRes.updated.name,
                  urls: rebuilt.urls,
                  variantLabels: rebuilt.variantLabels,
                  favoriteKey: targetFavKey,
                  isVod: healRes.updated.kind === 'vod',
                  poster: healRes.updated.poster || undefined,
                  siblingQueue: updatedQueue.length > 0 ? updatedQueue : undefined,
                  siblingIndex:
                    iptvSiblingIdxRef.current >= 0 ? iptvSiblingIdxRef.current : 0,
                });
                return;
              }
            }

            setPlayerState('failed');
            setPlayerMessage(
              `🔍 "${
                matchedFav.cleanDisplayTitle || matchedFav.name
              }" icin su anki sunucularda aktif kopya bulunamadi (favoriniz silinmedi; Oto-Avci ile taze sunucu cektiginizde otomatik onarilir).`,
            );
          } finally {
            isAutoHealingFavRef.current = false;
          }
        })();
        return;
      }
    }

    // 2. Kanalin tum yedekleri denendiyse ve Oto Gecis aciksa (yalnizca Canli TV'de!) siradaki kanala gec:
    if (!autoSwitch || isDetachedTheaterActive) return;

    triedInCycleRef.current.add(activeSource.id);
    const currentIndex = enabledVisibleSources.findIndex(
      (source) => source.id === activeSource.id,
    );
    if (currentIndex === -1) return;

    let nextSource: StreamSource | null = null;
    for (let i = 1; i <= enabledVisibleSources.length; i += 1) {
      const candidate = enabledVisibleSources[(currentIndex + i) % enabledVisibleSources.length];
      if (!triedInCycleRef.current.has(candidate.id)) {
        nextSource = candidate;
        break;
      }
    }

    if (!nextSource) {
      setPlayerMessage('Tum etkin kaynaklar ve yedek linkler denendi. Manuel kaynak secip tekrar deneyin.');
      return;
    }

    const elapsedSinceLoad = Date.now() - sourceLoadStartedAtRef.current;
    const switchDelay = Math.max(1200, AUTO_SWITCH_MIN_SOURCE_WAIT_MS - elapsedSinceLoad);

    const switchTimer = window.setTimeout(() => {
      selectSourceWithVariant(nextSource!.id, 0);
    }, switchDelay);

    return () => window.clearTimeout(switchTimer);
  }, [
    playerState,
    autoSwitch,
    activeSource,
    activeVariantUrls.length,
    safeActiveVariantIndex,
    enabledVisibleSources,
    handleLaunchIptvPlayback,
    handlePersistIptvCloudVault,
    isDetachedTheaterActive,
    isIptvTheaterActive,
    isMultiView,
    lastIptvLaunch,
    selectSourceWithVariant,
    showIptvZapBanner,
    storageMode,
  ]);

  useEffect(() => {
    if (playerState === 'failed') return;
    failedAutoOpenAttemptRef.current = '';
  }, [playerState, activeSourceId, safeActiveVariantIndex]);

  useEffect(() => {
    if (isMultiView || playerState !== 'failed' || !autoOpenInNewTabOnFail || !activeSource) return;

    const hasUntriedBackup =
      activeVariantUrls.length > 1 &&
      activeVariantUrls.some(
        (_, idx) => idx !== safeActiveVariantIndex && !triedVariantsInSourceRef.current.has(idx),
      );
    if (hasUntriedBackup) return;

    const attemptKey = `${activeSource.id}:${activeSource.url}`;
    if (failedAutoOpenAttemptRef.current === attemptKey) return;
    failedAutoOpenAttemptRef.current = attemptKey;

    const popup = window.open(activeSource.url, '_blank', 'noopener,noreferrer');
    if (popup) {
      setPlayerMessage('Kaynak oynatilamadi. Kaynak sayfasi yeni sekmede acildi.');
    } else {
      setPlayerMessage(
        'Kaynak oynatilamadi. Otomatik yeni sekme engellendi; Yeni Sekmede Ac butonunu kullanin.',
      );
    }
  }, [
    playerState,
    autoOpenInNewTabOnFail,
    activeSource,
    activeVariantUrls,
    safeActiveVariantIndex,
    isMultiView,
  ]);

  function requireAdmin() {
    if (storageMode !== 'cloud') return true;
    if (!ADMIN_EMAIL) {
      setPlayerState('failed');
      setPlayerMessage('Admin e-posta ayari eksik. Vercel env degiskenine VITE_ADMIN_EMAIL ekleyin.');
      return false;
    }
    if (!cloudAuthReady || !isAdmin) {
      setPlayerState('failed');
      setPlayerMessage(
        'Duzenleme yetkisi yok. Sadece admin e-postasi ile giris yapan kullanici duzenleyebilir.',
      );
      return false;
    }
    return true;
  }

  const handleLoginSuccess = useCallback(
    async (email: string) => {
      await insertAccessLog('login', email);
      if (isAdminEmail(email)) {
        await loadAccessLogs();
      }
    },
    [loadAccessLogs],
  );

  const handleClearUrlPairCode = useCallback(() => {
    setInitialPairCodeFromUrl('');
    clearUrlPairingCodeParam();
  }, []);

  const tvPairingReceiver = useTvPairingReceiver({
    storageMode,
    authUserEmail,
    isTvMode,
    onLoginSuccess: handleLoginSuccess,
  });

  async function handleLogout() {
    if (storageMode === 'cloud' && authUserEmail) {
      await insertAccessLog('logout', authUserEmail);
    }
    await signOutCloudSession();
    setEphemeralSource(null);
    setCinemaVirtualSource(null);
    setIptvVirtualSource(null);
    setLastIptvLaunch(null);
    setIsIptvPlaying(false);
    setActiveCinemaItemKey('');
    setViewerEmails([]);
  }

  function handleSourceAdded(source: StreamSource) {
    setSources((prev) => [...prev, source]);
    selectSourceWithVariant(source.id, 0);
  }

  async function handleBatchUpdateHuhuUrls(
    updates: Array<{ id: string; urls: string[] }>,
  ): Promise<number> {
    if (!requireAdmin() || updates.length === 0) return 0;

    const succeededMap = new Map<string, string[]>();

    for (const item of updates) {
      const target = sourcesRef.current.find((s) => s.id === item.id);
      if (!target) continue;
      const cleanUrls = parseSourceUrlList('', item.urls);
      if (cleanUrls.length === 0) continue;

      if (storageMode === 'cloud' && supabase) {
        const res = await updateCloudSource(target.id, {
          name: target.name,
          urls: cleanUrls,
          category: target.category,
          enabled: target.enabled,
        });
        if (res.errorMessage) {
          continue;
        }
      }
      succeededMap.set(target.id, cleanUrls);
    }

    if (succeededMap.size === 0) return 0;

    const currentActiveId = activeSourceIdRef.current;
    if (currentActiveId && succeededMap.has(currentActiveId) && playerStateRef.current !== 'failed') {
      const prevSource = sourcesRef.current.find((s) => s.id === currentActiveId);
      const nextUrls = succeededMap.get(currentActiveId)!;
      if (prevSource) {
        const prevUrls = prevSource.urls.length > 0 ? prevSource.urls : [prevSource.url];
        const currentPlayingUrl = prevUrls[activeVariantIndexRef.current] ?? prevSource.url;
        const preservedIdx = nextUrls.findIndex((u) => u === currentPlayingUrl);
        if (preservedIdx >= 0) {
          triedVariantsInSourceRef.current = new Set([preservedIdx]);
          if (preservedIdx !== activeVariantIndexRef.current) {
            setActiveVariantIndex(preservedIdx);
          }
        }
      }
    }

    setSources((prev) =>
      prev.map((source) => {
        const updatedUrls = succeededMap.get(source.id);
        if (!updatedUrls) return source;
        return {
          ...source,
          url: updatedUrls[0],
          urls: updatedUrls,
        };
      }),
    );

    return succeededMap.size;
  }

  async function handleAppendUrlsToSource(
    sourceId: string,
    newUrls: string[],
  ): Promise<boolean> {
    if (!requireAdmin()) return false;

    const target = sources.find((item) => item.id === sourceId);
    if (!target) return false;

    const existingUrls = target.urls.length > 0 ? target.urls : [target.url];
    const mergedUrls = parseSourceUrlList('', [...existingUrls, ...newUrls]);
    if (mergedUrls.length === 0) return false;

    if (storageMode === 'cloud' && supabase) {
      const result = await updateCloudSource(target.id, {
        name: target.name,
        urls: mergedUrls,
        category: target.category,
        enabled: target.enabled,
        cinemaMeta: target.cinemaMeta,
      });

      if (result.errorMessage) {
        setPlayerState('failed');
        setPlayerMessage(`Yedek link kaydedilemedi: ${result.errorMessage}`);
        return false;
      }
    }

    setSources((prev) =>
      prev.map((source) =>
        source.id === sourceId
          ? { ...source, url: mergedUrls[0], urls: mergedUrls }
          : source,
      ),
    );

    const addedFirstIdx = Math.min(existingUrls.length, mergedUrls.length - 1);
    selectSourceWithVariant(target.id, addedFirstIdx);
    setPlayerState('idle');
    setPlayerMessage(`"${target.name}" kanalina yedek link eklendi.`);
    return true;
  }

  async function handleMergeSourceIntoTarget(
    sourceId: string,
    targetId: string,
  ): Promise<boolean> {
    if (!requireAdmin()) return false;
    if (!sourceId || !targetId || sourceId === targetId) return false;

    const fromSource = sources.find((item) => item.id === sourceId);
    const toTarget = sources.find((item) => item.id === targetId);
    if (!fromSource || !toTarget) return false;

    const targetUrls = toTarget.urls.length > 0 ? toTarget.urls : [toTarget.url];
    const fromUrls = fromSource.urls.length > 0 ? fromSource.urls : [fromSource.url];
    const mergedUrls = parseSourceUrlList('', [...targetUrls, ...fromUrls]);
    if (mergedUrls.length === 0) return false;

    if (storageMode === 'cloud' && supabase) {
      const updateRes = await updateCloudSource(toTarget.id, {
        name: toTarget.name,
        urls: mergedUrls,
        category: toTarget.category,
        enabled: toTarget.enabled,
        cinemaMeta: toTarget.cinemaMeta,
      });
      if (updateRes.errorMessage) {
        setPlayerState('failed');
        setPlayerMessage(`Birlestirme basarisiz: ${updateRes.errorMessage}`);
        return false;
      }

      const deleteRes = await deleteCloudSource(fromSource.id);
      if (deleteRes.errorMessage) {
        setPlayerState('failed');
        setPlayerMessage(
          `Yedek link eklendi fakat eski satir silinemedi: ${deleteRes.errorMessage}`,
        );
        return false;
      }
    }

    setSources((prev) =>
      prev
        .filter((item) => item.id !== fromSource.id)
        .map((item) =>
          item.id === toTarget.id
            ? { ...item, url: mergedUrls[0], urls: mergedUrls }
            : item,
        ),
    );

    if (activeSourceId === fromSource.id) {
      selectSourceWithVariant(toTarget.id, 0);
    }

    setPlayerState('idle');
    setPlayerMessage(
      `"${fromSource.name}" linkleri "${toTarget.name}" kanalina yedek olarak tasindi.`,
    );
    return true;
  }

  async function handleToggleSourceEnabled(id: string) {
    if (!requireAdmin()) return;

    const target = sources.find((source) => source.id === id);
    if (!target) return;

    const nextEnabled = !target.enabled;
    const targetUrls = target.urls.length > 0 ? target.urls : [target.url];

    if (storageMode === 'cloud' && supabase) {
      const result = await updateCloudSource(id, {
        name: target.name,
        urls: targetUrls,
        category: target.category,
        enabled: nextEnabled,
        cinemaMeta: target.cinemaMeta,
      });

      if (result.errorMessage) {
        setPlayerState('failed');
        setPlayerMessage(`Kaynak durumu guncellenemedi: ${result.errorMessage}`);
        return;
      }
    }

    setSources((prev) =>
      prev.map((source) => (source.id === id ? { ...source, enabled: nextEnabled } : source)),
    );

    if (!nextEnabled && activeSourceId === id) {
      const nextFallback =
        visibleSources.find((source) => source.id !== id && source.enabled) ??
        accessibleSources.find((source) => source.id !== id && source.enabled);
      selectSourceWithVariant(nextFallback?.id ?? '', 0);
    }

    setPlayerState('idle');
    setPlayerMessage(
      nextEnabled
        ? `"${target.name}" tekrar aktif edildi.`
        : `"${target.name}" pasife alindi (izleyicilerden gizlendi).`,
    );
  }

  async function handleRemoveSource(id: string) {
    if (!requireAdmin()) return;

    if (storageMode === 'cloud' && supabase) {
      const result = await deleteCloudSource(id);
      if (result.errorMessage) {
        setPlayerState('failed');
        setPlayerMessage(`Kaynak silinemedi: ${result.errorMessage}`);
        return;
      }
    }

    setSources((prev) => prev.filter((source) => source.id !== id));
    if (activeSourceId === id) {
      const fallback = sources.find((source) => source.id !== id && source.enabled);
      selectSourceWithVariant(fallback?.id ?? '', 0);
    }
  }

  async function handleUpdateSource(
    id: string,
    updates: { name: string; urls: string[]; category: SourceCategory },
  ): Promise<boolean> {
    if (!requireAdmin()) return false;

    if (!updates.name.trim()) {
      setPlayerState('failed');
      setPlayerMessage('Kaynak adi bos olamaz.');
      return false;
    }

    const rawCandidates = updates.urls.flatMap((entry) => splitRawUrlCandidates(entry));
    if (rawCandidates.length === 0) {
      setPlayerState('failed');
      setPlayerMessage('En az bir yayin linki girmelisiniz.');
      return false;
    }

    const normalizedUrls: string[] = [];
    const seen = new Set<string>();
    for (const candidate of rawCandidates) {
      const normalized = normalizeUrl(candidate);
      if (!isValidUrl(normalized)) {
        setPlayerState('failed');
        setPlayerMessage(`Duzenleme kaydedilemedi. Gecersiz URL: ${candidate}`);
        return false;
      }
      const key = normalized.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        normalizedUrls.push(normalized);
      }
    }

    const existingTarget = sources.find((s) => s.id === id);

    if (storageMode === 'cloud' && supabase) {
      const result = await updateCloudSource(id, {
        name: updates.name,
        urls: normalizedUrls,
        category: updates.category,
        cinemaMeta: existingTarget?.cinemaMeta,
      });

      if (result.errorMessage) {
        setPlayerState('failed');
        setPlayerMessage(`Duzenleme kaydedilemedi: ${result.errorMessage}`);
        return false;
      }
    }

    setSources((prev) =>
      prev.map((source) =>
        source.id === id
          ? {
              ...source,
              name: updates.name.trim(),
              url: normalizedUrls[0],
              urls: normalizedUrls,
              category: updates.category,
            }
          : source,
      ),
    );

    if (id === activeSourceId && safeActiveVariantIndex >= normalizedUrls.length) {
      setActiveVariantIndex(0);
      triedVariantsInSourceRef.current = new Set([0]);
    }

    setPlayerState('idle');
    setPlayerMessage(
      normalizedUrls.length > 1
        ? `Kaynak bilgileri ve ${normalizedUrls.length - 1} yedek link guncellendi.`
        : 'Kaynak bilgileri guncellendi.',
    );
    return true;
  }

  function updateMultiViewSource(slotIndex: number, sourceId: string) {
    setMultiViewSourceIds((prev) => {
      const next = [...prev];
      next[slotIndex] = sourceId;
      return next;
    });

    if (slotIndex === 0) {
      selectSourceWithVariant(sourceId, 0);
    }
  }

  async function persistSourceOrder(nextSources: StreamSource[]) {
    if (!isAdmin || storageMode !== 'cloud' || !supabase || !supportsCloudOrdering) {
      return;
    }

    const result = await persistCloudSourceOrder(nextSources);
    if (result.errorMessage) {
      setPlayerState('failed');
      setPlayerMessage(`Kaynak sirasi buluta yazilamadi: ${result.errorMessage}`);
      return;
    }

    setPlayerState('idle');
    setPlayerMessage('Kaynak sirasi guncellendi. Izleyiciler ayni sirayi gorur.');
  }

  function handleReorderPreview(fromId: string, toId: string) {
    lastDragPreviewAtRef.current = Date.now();
    setSources((prev) => buildReorderedList(prev, fromId, toId));
  }

  function handleReorderDrop(fromId: string, toId: string) {
    lastDragPreviewAtRef.current = 0;
    if (selectedCategoryFilter !== 'all' || statusFilter !== 'all' || searchQuery.trim()) {
      return;
    }

    const ordered = buildReorderedList(sources, fromId, toId);
    setSources(ordered);

    if (storageMode === 'cloud' && !supportsCloudOrdering) {
      setPlayerState('failed');
      setPlayerMessage(
        'Kalici ortak siralama icin sort_order kolonu gerekli. Asagidaki notu uygulayin.',
      );
      return;
    }

    void persistSourceOrder(ordered);
  }

  async function applyAlphabeticalSort() {
    if (!requireAdmin()) return;
    if (selectedCategoryFilter !== 'all' || statusFilter !== 'all' || searchQuery.trim()) {
      setPlayerState('failed');
      setPlayerMessage(
        'A-Z siralama icin kategori "Tum kategoriler", durum "Tumu" olmali ve arama kutusu bos birakilmalidir.',
      );
      return;
    }

    const ordered = [...sources].sort((a, b) =>
      a.name.localeCompare(b.name, 'tr', { sensitivity: 'base' }),
    );
    setSources(ordered);

    if (storageMode === 'cloud') {
      if (!supportsCloudOrdering) {
        setPlayerState('failed');
        setPlayerMessage('A-Z siralamayi herkes icin kalici yapmak icin sort_order kolonu gerekli.');
        return;
      }

      await persistSourceOrder(ordered);
      return;
    }

    setPlayerState('idle');
    setPlayerMessage('A-Z siralama uygulandi.');
  }

  const handleCinemaProgressUpdate = useCallback(
    (report: {
      sourceId: string;
      variantIndex: number;
      positionSec: number;
      durationSec: number;
    }) => {
      if (isIptvVirtualSourceId(report.sourceId)) {
        const boundVod = iptvProgressByVirtualIdRef.current.get(report.sourceId);
        if (!boundVod || !boundVod.progressKey) return;
        if (boundVod.progressKey.startsWith('secret_vod::')) {
          saveSecretVodProgressSeconds(boundVod.progressKey, report.positionSec, report.durationSec);
        } else {
          updateIptvVodProgressSeconds(
            boundVod.progressKey,
            report.positionSec,
            report.durationSec,
            boundVod.title,
          );
        }
        return;
      }

      if (!activeCinemaItemKey) return;
      const updated = updateCinemaPlaybackSeconds(
        favoriteScope,
        activeCinemaItemKey,
        report.positionSec,
        report.durationSec,
        report.variantIndex,
      );
      setCinemaProgressMap(updated);
    },
    [activeCinemaItemKey, favoriteScope],
  );

  const handleClearCinemaProgress = useCallback(
    (itemKey: string) => {
      setCinemaProgressMap(removeCinemaProgressEntry(favoriteScope, itemKey));
    },
    [favoriteScope],
  );

  const handleLaunchCinemaPlayback = useCallback(
    (request: CinemaPlaybackLaunchRequest) => {
      if (!secretVodRuntimeCache.isUnlocked) return;
      const cleanUrls = parseSourceUrlList('', request.urls);
      if (cleanUrls.length === 0) return;

      if (isMultiView) {
        setMultiViewMode('single');
      }

      const safeVar =
        request.selectedVariantIndex >= 0 && request.selectedVariantIndex < cleanUrls.length
          ? request.selectedVariantIndex
          : 0;

      const virtualId = `${CINEMA_VIRTUAL_SOURCE_PREFIX}${request.itemKey}`;
      const virtualSource: StreamSource = {
        id: virtualId,
        name: request.displayTitle,
        url: cleanUrls[0],
        urls: cleanUrls,
        category: 'cinema_vod',
        enabled: true,
        cinemaMeta: {
          mediaType: request.mediaType,
          imdbId: request.imdbId,
          tmdbId: request.tmdbId,
          poster: request.poster,
          backdrop: request.backdrop,
          year: request.year,
          rating: request.rating,
          variantLabels: request.variantLabels,
          subtitles: request.subtitles,
        },
      };

      const updatedHistory = recordCinemaLaunchHistory(favoriteScope, {
        itemKey: request.itemKey,
        imdbId: request.imdbId,
        tmdbId: request.tmdbId,
        customSourceId: request.customSourceId,
        mediaType: request.mediaType,
        title: request.title,
        poster: request.poster,
        backdrop: request.backdrop,
        year: request.year,
        rating: request.rating,
        season: request.season,
        episode: request.episode,
        episodeTitle: request.episodeTitle,
        variantIndex: safeVar,
        variantLabel: request.variantLabels[safeVar],
      });
      setCinemaProgressMap(updatedHistory);

      setCinemaVirtualSource(virtualSource);
      setActiveCinemaItemKey(request.itemKey);
      setCinemaResumeSec(
        request.resumePositionSec && request.resumePositionSec > 5
          ? Math.floor(request.resumePositionSec)
          : 0,
      );
      prevActiveSourceIdRef.current = virtualId;
      triedInCycleRef.current = new Set([virtualId]);
      triedVariantsInSourceRef.current = new Set([safeVar]);
      failedAutoOpenAttemptRef.current = '';
      sourceLoadStartedAtRef.current = Date.now();
      setActiveVariantIndex(safeVar);
      setActiveSourceId(virtualId);
      setReloadNonce((prev) => prev + 1);
      setWorkspaceMode('cinema');
      setIsCinemaPlaying(true);
    },
    [favoriteScope, isMultiView],
  );

  const handleLockSecretSessionGlobal = useCallback(() => {
    lockSecretVodRuntimeSession();
    setIsCinemaPlaying(false);
    setCinemaVirtualSource(null);
    setCinemaResumeSec(0);
    setActiveCinemaItemKey('');
    setWorkspaceMode((prev) => (prev === 'cinema' ? 'live' : prev));
    setActiveSourceId((prev) => (isCinemaVirtualSourceId(prev) ? '' : prev));
  }, []);

  // Gizli PIN kilitlendigi an Sinema vitrini veya Sinema oynaticisi aciksa aninda kapatip Canli TV'ye don!
  useEffect(() => {
    if (isSecretPinUnlocked) return;
    if (workspaceMode === 'cinema' || isCinemaPlaying || cinemaVirtualSource) {
      setIsCinemaPlaying(false);
      setCinemaVirtualSource(null);
      setCinemaResumeSec(0);
      setActiveCinemaItemKey('');
      if (workspaceMode === 'cinema') {
        setWorkspaceMode('live');
      }
      setActiveSourceId((prev) => {
        if (!isCinemaVirtualSourceId(prev)) return prev;
        const fallbackLive =
          accessibleSources.find((s) => s.enabled) ?? accessibleSources[0] ?? null;
        return fallbackLive ? fallbackLive.id : '';
      });
    }
  }, [
    accessibleSources,
    cinemaVirtualSource,
    isCinemaPlaying,
    isSecretPinUnlocked,
    workspaceMode,
  ]);

  // "Sekme Degisince Otomatik Kilitle" aciksa Sinema ekranindayken de sekme gizlenince PIN'i kilitle!
  useEffect(() => {
    if (!isSecretPinUnlocked) return;
    const onVis = () => {
      if (document.visibilityState === 'hidden' && getSecretAutoLockOnTabBlur()) {
        handleLockSecretSessionGlobal();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [handleLockSecretSessionGlobal, isSecretPinUnlocked]);

  // Canli TV veya Sinema ekranindayken Ctrl+Shift+L basilirsa:
  // - PIN kapaliysa IPTV uzerindeki Gizli PIN giris penceresini acar
  // - Sinema ekranindayken basilirsa aninda Gizli Modu kilitler ve Sinema'yi gizler!
  useEffect(() => {
    if (!canViewContent || !isAdmin) return;
    const onGlobalSecretKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'l')) return;
      if (workspaceMode === 'iptv' && !isIptvPlaying) return; // IPTV kendi icinde modal toggle yapar
      event.preventDefault();
      if (workspaceMode === 'cinema') {
        handleLockSecretSessionGlobal();
        return;
      }
      secretVodRuntimeCache.isModalOpen = true;
      handleOpenIptvHub();
    };
    window.addEventListener('keydown', onGlobalSecretKey);
    return () => window.removeEventListener('keydown', onGlobalSecretKey);
  }, [
    canViewContent,
    handleLockSecretSessionGlobal,
    handleOpenIptvHub,
    isAdmin,
    isIptvPlaying,
    workspaceMode,
  ]);

  const handleSwitchToLiveTv = useCallback(() => {
    setIsOledStageMode(false);
    setIsCinemaPlaying(false);
    setIsIptvPlaying(false);
    setCinemaResumeSec(0);
    setWorkspaceMode('live');

    if (
      !activeSourceId ||
      isCinemaVirtualSourceId(activeSourceId) ||
      isIptvVirtualSourceId(activeSourceId)
    ) {
      const rememberedId = committedSourceIdRef.current || previousWatchedSourceIdRef.current;
      const targetLive =
        (rememberedId
          ? accessibleSources.find((s) => s.id === rememberedId && s.enabled)
          : undefined) ??
        visibleSources.find((s) => s.enabled) ??
        accessibleSources.find((s) => s.enabled) ??
        null;

      if (targetLive) {
        selectSourceWithVariant(targetLive.id, 0);
      } else {
        setActiveSourceId('');
        setPlayerState('idle');
        setPlayerMessage('Kaynak secip yayini baslatin.');
      }
    }
  }, [accessibleSources, activeSourceId, selectSourceWithVariant, visibleSources]);

  // LG OLED55C34LA webOS Tarayici Gecmisi (popstate) Korumasi:
  // Kumandanin Geri tusu keydown yerine history.back() tetiklerse uygulamadan cikmak yerine kademeli geri doner!
  const backGuardActive =
    canViewContent && (workspaceMode !== 'live' || isOledStageMode || isCinemaPlaying || isIptvPlaying);
  const backStateLiveRef = useRef({
    workspaceMode,
    isOledStageMode,
    isCinemaPlaying,
    isIptvPlaying,
  });
  backStateLiveRef.current = {
    workspaceMode,
    isOledStageMode,
    isCinemaPlaying,
    isIptvPlaying,
  };

  useEffect(() => {
    if (typeof window === 'undefined' || !backGuardActive) return;
    if (!window.history.state?.izleBackGuard) {
      window.history.pushState({ izleBackGuard: true }, '');
    }
  }, [backGuardActive, workspaceMode, isCinemaPlaying, isIptvPlaying, isOledStageMode]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      const st = backStateLiveRef.current;
      if (st.isOledStageMode) {
        setIsOledStageMode(false);
        window.history.pushState({ izleBackGuard: true }, '');
        return;
      }
      if (st.workspaceMode === 'iptv' && st.isIptvPlaying) {
        handleOpenIptvHub();
        window.history.pushState({ izleBackGuard: true }, '');
        return;
      }
      if (st.workspaceMode === 'cinema' && st.isCinemaPlaying) {
        handleOpenCinemaShowcase();
        window.history.pushState({ izleBackGuard: true }, '');
        return;
      }
      if (st.workspaceMode !== 'live') {
        handleSwitchToLiveTv();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [handleOpenCinemaShowcase, handleOpenIptvHub, handleSwitchToLiveTv]);

  // Chrome Eklentisi ("🚀 Panele & LG TV'ye Gonder") Dinleyicisi (v50 Sekme Degistirme Korumali!):
  // Sekme degistirildiginde veya acik bir yayin oynarken ASLA yayini kesip ekrani zorla 📡 IPTV kismina atmaz!
  useEffect(() => {
    if (typeof window === 'undefined' || !canViewContent || !isAdmin) return;
    const mountedAt = Date.now();

    const checkIncomingFromExtension = async (trigger: 'boot' | 'explicit_push') => {
      const hasItems = await pullAndStageExtensionIptvQueue();
      if (!hasItems) return;

      const st = backStateLiveRef.current;
      const isAnyStreamCurrentlyActive =
        st.isIptvPlaying ||
        st.isCinemaPlaying ||
        playerStateRef.current === 'ready' ||
        playerStateRef.current === 'loading';

      if (isAnyStreamCurrentlyActive) {
        if (trigger === 'explicit_push') {
          showIptvZapBanner('📥 Eklentiden yeni IPTV kaynagi yakalandi (📡 IPTV sekmesinde hazir)');
        }
        return;
      }

      const isFreshBootTab = trigger === 'boot' && Date.now() - mountedAt < 4000;
      if (trigger === 'explicit_push' || isFreshBootTab) {
        if (st.workspaceMode !== 'iptv') {
          handleOpenIptvHub();
        }
      }
    };

    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.dataset.izlePanelApp = '1';
    }
    void checkIncomingFromExtension('boot');

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window) return;
      const data = event.data as { type?: string } | null;
      if (data?.type === 'IZLE_EXTENSION_IPTV_PUSH_AVAILABLE') {
        void checkIncomingFromExtension('explicit_push');
      }
    };

    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
    };
  }, [canViewContent, handleOpenIptvHub, isAdmin, showIptvZapBanner]);

  async function handleSaveCinemaItem(payload: CinemaEditorSubmitPayload): Promise<boolean> {
    if (!requireAdmin()) return false;

    const cleanUrls = parseSourceUrlList('', payload.urls);
    if (cleanUrls.length === 0) return false;

    if (payload.existingId) {
      const existing = sources.find((s) => s.id === payload.existingId);
      if (!existing) return false;

      if (storageMode === 'cloud' && supabase) {
        const res = await updateCloudSource(existing.id, {
          name: payload.name,
          urls: cleanUrls,
          category: 'cinema_vod',
          enabled: existing.enabled,
          cinemaMeta: payload.cinemaMeta,
        });
        if (res.errorMessage) {
          setPlayerState('failed');
          setPlayerMessage(`Sinema kaydi guncellenemedi: ${res.errorMessage}`);
          return false;
        }
      }

      setSources((prev) =>
        prev.map((item) =>
          item.id === existing.id
            ? {
                ...item,
                name: payload.name,
                url: cleanUrls[0],
                urls: cleanUrls,
                category: 'cinema_vod',
                cinemaMeta: payload.cinemaMeta,
              }
            : item,
        ),
      );
      return true;
    }

    if (storageMode === 'cloud' && supabase) {
      const sortOrder = supportsCloudOrdering ? sources.length + 1 : undefined;
      const res = await insertCloudSource(
        {
          name: payload.name,
          urls: cleanUrls,
          category: 'cinema_vod',
          enabled: true,
          cinemaMeta: payload.cinemaMeta,
        },
        sortOrder,
      );
      if (res.errorMessage || !res.source) {
        setPlayerState('failed');
        setPlayerMessage(`Sinema kaydi eklenemedi: ${res.errorMessage ?? 'Bilinmeyen hata'}`);
        return false;
      }
      setSources((prev) => [...prev, res.source!]);
      return true;
    }

    const localCreated: StreamSource = {
      id: crypto.randomUUID(),
      name: payload.name,
      url: cleanUrls[0],
      urls: cleanUrls,
      category: 'cinema_vod',
      enabled: true,
      cinemaMeta: payload.cinemaMeta,
    };
    setSources((prev) => [...prev, localCreated]);
    return true;
  }

  async function handleBulkImportCinemaItems(items: BulkCinemaImportItem[]): Promise<number> {
    if (!requireAdmin() || items.length === 0) return 0;

    const existingNames = new Set(
      sources
        .filter((s) => s.category === 'cinema_vod')
        .map((s) => s.name.trim().toLowerCase()),
    );

    const addedSources: StreamSource[] = [];
    let orderCursor = sources.length + 1;

    for (const item of items) {
      const key = item.name.trim().toLowerCase();
      if (!key || existingNames.has(key)) continue;
      const cleanUrls = parseSourceUrlList('', item.urls);
      if (cleanUrls.length === 0) continue;

      if (storageMode === 'cloud' && supabase) {
        const sortOrder = supportsCloudOrdering ? orderCursor : undefined;
        orderCursor += 1;
        const res = await insertCloudSource(
          {
            name: item.name.trim(),
            urls: cleanUrls,
            category: 'cinema_vod',
            enabled: true,
            cinemaMeta: item.cinemaMeta,
          },
          sortOrder,
        );
        if (res.source && !res.errorMessage) {
          addedSources.push(res.source);
          existingNames.add(key);
        }
      } else {
        addedSources.push({
          id: crypto.randomUUID(),
          name: item.name.trim(),
          url: cleanUrls[0],
          urls: cleanUrls,
          category: 'cinema_vod',
          enabled: true,
          cinemaMeta: item.cinemaMeta,
        });
        existingNames.add(key);
      }
    }

    if (addedSources.length > 0) {
      setSources((prev) => [...prev, ...addedSources]);
    }
    return addedSources.length;
  }

  async function handleBulkDeleteCinemaItems(
    targetIds: string[],
    wipeAllCinema: boolean,
  ): Promise<{ ok: boolean; deletedCount: number; errorMessage?: string }> {
    if (!requireAdmin()) {
      return { ok: false, deletedCount: 0, errorMessage: 'Admin yetkisi gerekli.' };
    }

    const allCinemaInState = sources.filter((s) => s.category === 'cinema_vod');
    const idSet = wipeAllCinema
      ? new Set(allCinemaInState.map((s) => s.id))
      : new Set(targetIds);

    const sourcesToRemove = sources.filter(
      (s) => s.category === 'cinema_vod' && (wipeAllCinema || idSet.has(s.id)),
    );
    const idsToDelete = sourcesToRemove.map((s) => s.id);

    if (storageMode === 'cloud' && supabase && (idsToDelete.length > 0 || wipeAllCinema)) {
      const cloudRes = await deleteCloudSourcesBatch(idsToDelete, wipeAllCinema);
      if (cloudRes.errorMessage) {
        return { ok: false, deletedCount: 0, errorMessage: cloudRes.errorMessage };
      }
    }

    const itemKeys = sourcesToRemove.map((s) =>
      getCinemaItemKey(customSourceToCatalogItem(s)),
    );
    const cleanedLocal = clearCinemaLocalStateForKeys(favoriteScope, itemKeys, wipeAllCinema);
    setCinemaProgressMap(cleanedLocal.nextProgressMap);
    setCinemaWatchlist(cleanedLocal.nextWatchlist);

    setSources((prev) =>
      prev.filter((s) =>
        wipeAllCinema ? s.category !== 'cinema_vod' : !idSet.has(s.id),
      ),
    );

    if (
      wipeAllCinema ||
      (activeCinemaItemKey && itemKeys.includes(activeCinemaItemKey))
    ) {
      setCinemaVirtualSource(null);
      setActiveCinemaItemKey('');
      setIsCinemaPlaying(false);
      setActiveSourceId((prev) => (isCinemaVirtualSourceId(prev) ? '' : prev));
    }

    return { ok: true, deletedCount: sourcesToRemove.length };
  }

  function openActiveSourceInNewTab() {
    if (!activeSource) return;
    const popup = window.open(activeSource.url, '_blank', 'noopener,noreferrer');
    if (!popup) {
      setPlayerState('failed');
      setPlayerMessage('Yeni sekme acilamadi. Tarayicida pop-up izni verip tekrar deneyin.');
    }
  }

  if (
    canViewContent &&
    isAdmin &&
    isSecretPinUnlocked &&
    workspaceMode === 'cinema' &&
    !isCinemaPlaying
  ) {
    return (
      <CinemaHubSection
        customCinemaSources={customCinemaSources}
        isAdmin={isAdmin}
        isTvMode={isTvMode}
        watchlist={cinemaWatchlist}
        onToggleWatchlist={handleToggleCinemaWatchlist}
        progressMap={cinemaProgressMap}
        onClearProgress={handleClearCinemaProgress}
        hasActiveCinemaSession={Boolean(
          cinemaVirtualSource && activeSourceId === cinemaVirtualSource.id,
        )}
        canCastToTv={canCastToTv}
        onCastCinemaStreamToTv={({ urls, title, variantIndex }) => {
          castInstantUrlsToTv({
            urls,
            title,
            playerMode: 'auto',
            variantIndex,
          });
        }}
        onLaunchCinemaPlayback={handleLaunchCinemaPlayback}
        onResumeActivePlayer={
          cinemaVirtualSource && activeSourceId === cinemaVirtualSource.id
            ? () => setIsCinemaPlaying(true)
            : undefined
        }
        onSwitchToLiveTv={handleSwitchToLiveTv}
        onSwitchToIptv={handleOpenIptvHub}
        onLockSecretSession={handleLockSecretSessionGlobal}
        onSaveCinemaItem={handleSaveCinemaItem}
        onBulkImportCinemaItems={handleBulkImportCinemaItems}
        onDeleteCustomCinemaItem={handleRemoveSource}
        onBulkDeleteCinemaItems={handleBulkDeleteCinemaItems}
      />
    );
  }

  const isIptvWorkspaceActive = canViewContent && isAdmin && workspaceMode === 'iptv';
  const showMainPlayerShell = !isIptvWorkspaceActive || isIptvPlaying;

  return (
    <>
      {isIptvWorkspaceActive && (
        <div className={isIptvPlaying ? 'hidden' : 'block'}>
          <IptvHubSection
            isHidden={isIptvPlaying}
            isTvMode={isTvMode}
            onToggleTvMode={toggleTvMode}
            storageMode={storageMode}
            cloudVaultRaw={combinedIptvVaultRaw}
            onPersistCloudVault={handlePersistIptvCloudVault}
            hasActiveIptvSession={Boolean(lastIptvLaunch)}
            canCastToTv={canCastToTv}
            onCastIptvStreamToTv={({ urls, title }) => {
              castInstantUrlsToTv({
                urls,
                title,
                playerMode: 'video',
                variantIndex: 0,
              });
            }}
            onLaunchIptvPlayback={handleLaunchIptvPlayback}
            onPromoteFavoriteToLiveTv={handlePromoteIptvFavoriteToLiveTv}
            onResumeActivePlayer={
              lastIptvLaunch ? () => handleLaunchIptvPlayback(lastIptvLaunch) : undefined
            }
            onSwitchToLiveTv={handleSwitchToLiveTv}
            onSwitchToCinema={handleOpenCinemaShowcase}
          />
        </div>
      )}
      {showMainPlayerShell && (
        <div
          className="min-h-screen bg-black text-zinc-100 lg:h-screen lg:h-dvh lg:overflow-hidden"
        >
      {!isDetachedTheaterActive && !isTvMode && isLeftPanelAuto && !isLeftPanelOpen && (
        <div
          className="fixed left-0 top-0 z-40 hidden h-screen w-px bg-transparent lg:block"
          onMouseEnter={scheduleLeftPanelOpenFromEdge}
          onMouseLeave={clearLeftPanelOpenTimer}
          aria-hidden="true"
        />
      )}
      <main
        className="mx-auto w-full max-w-[1600px] space-y-4 px-3 py-3 lg:grid lg:h-full lg:min-h-0 lg:grid-rows-[minmax(0,1fr)] lg:gap-4 lg:space-y-0 lg:px-4 lg:py-3 lg:transition-[grid-template-columns] lg:duration-300"
        style={{
          gridTemplateColumns:
            !isDetachedTheaterActive && isLeftPanelOpen
              ? 'minmax(320px,390px) minmax(0,1fr)'
              : '0px minmax(0,1fr)',
        }}
      >
        <aside
          className={`relative lg:h-full lg:min-h-0 lg:overflow-hidden ${
            isDetachedTheaterActive
              ? 'hidden lg:block lg:pointer-events-none'
              : isLeftPanelOpen
              ? ''
              : 'pointer-events-none'
          }`}
          onMouseEnter={clearLeftPanelCloseTimer}
          onMouseLeave={scheduleLeftPanelClose}
        >
          <section
            className={`space-y-2.5 transition-all duration-300 lg:h-full lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pb-6 lg:pr-1.5 ${
              isStarfishShell ? 'rounded-xl bg-zinc-950/95 p-1.5 ' : ''
            }${
              isLeftPanelOpen
                ? 'translate-x-0 opacity-100'
                : 'pointer-events-none -translate-x-3 opacity-0'
            }`}
          >
            {/* Kompakt Tek Satir Ust Baslik */}
            <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/60 px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-[0.18em] text-cyan-300">
                    İzle Panel
                  </span>
                  {storageMode === 'cloud' && authUserEmail && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                        realtimeStatus === 'connected'
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                          : realtimeStatus === 'connecting'
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                          : 'border-zinc-700 bg-zinc-800/80 text-zinc-400'
                      }`}
                      title="Canli bulut senkronizasyonu durumu"
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          realtimeStatus === 'connected'
                            ? 'bg-emerald-400'
                            : realtimeStatus === 'connecting'
                            ? 'animate-pulse bg-amber-400'
                            : 'bg-zinc-500'
                        }`}
                      />
                      {realtimeStatus === 'connected'
                        ? 'Canli'
                        : realtimeStatus === 'connecting'
                        ? 'Senkron...'
                        : 'Bulut'}
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {canViewContent && isAdmin && (
                    <>
                      {isSecretPinUnlocked && (
                        <div className="inline-flex items-center">
                          <button
                            type="button"
                            onClick={handleOpenCinemaShowcase}
                            className="rounded-l-lg border border-purple-400/60 bg-purple-500/15 px-2 py-0.5 text-[11px] font-bold text-purple-100 transition hover:border-purple-300 hover:bg-purple-500/25"
                            title="Sana ozel Film & Dizi Sinema Arsivini ac"
                          >
                            🎬 Sinema
                          </button>
                          <button
                            type="button"
                            onClick={handleLockSecretSessionGlobal}
                            className="rounded-r-lg border border-l-0 border-rose-400/60 bg-rose-950/60 px-1.5 py-0.5 text-[10px] font-bold text-rose-200 transition hover:bg-rose-500 hover:text-white"
                            title="Gizli PIN oturumunu kilitle ve Sinema bolumunu gizle"
                          >
                            🔒
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={handleOpenIptvHub}
                        className="rounded-lg border border-emerald-400/60 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-100 transition hover:border-emerald-300 hover:bg-emerald-500/25"
                        title="Bagimsiz IPTV Klasor Gezgini & Telegram/Forum Kaynak Avcisini ac"
                      >
                        📡 IPTV
                      </button>
                    </>
                  )}
                  {authUserEmail && (
                    <span className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-400">
                      {isAdmin ? 'Admin' : 'Izleyici'}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={closeLeftPanel}
                    className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-xs text-zinc-400 transition hover:border-zinc-600 hover:text-white"
                    title="Sol paneli gizle"
                  >
                    ◀
                  </button>
                </div>
              </div>

              {syncBanner && (
                <p className="mt-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[11px] font-medium text-cyan-200">
                  ↻ {syncBanner}
                </p>
              )}
            </div>

            {/* Giris Yapilmamissa Dogrudan Giris / TV Kodu Kartini Goster */}
            {!canViewContent && (
              <AuthPanel
                storageMode={storageMode}
                hasCloudConfigured={hasCloudConfigured}
                adminEmail={ADMIN_EMAIL}
                authUserEmail={authUserEmail}
                isAdmin={isAdmin}
                isViewerOnlyMode={isViewerOnlyMode}
                tvPairingReceiver={tvPairingReceiver}
                initialPairCodeFromUrl={initialPairCodeFromUrl}
                onClearUrlPairCode={handleClearUrlPairCode}
                onLoginSuccess={handleLoginSuccess}
                onLogout={handleLogout}
              />
            )}

            {/* Giris Yapilmissa 3 Sekmeli Temiz Navigasyon: Kanallar | Kumanda | Yonetim/Hesap */}
            {canViewContent && (
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-1">
                <button
                  type="button"
                  onClick={() => setSidebarTab('channels')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold transition ${
                    sidebarTab === 'channels'
                      ? 'bg-cyan-500 text-zinc-950 shadow-sm'
                      : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                  }`}
                >
                  <span>📺 Kanallar</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSidebarTab('remote')}
                  className={`relative flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold transition ${
                    sidebarTab === 'remote'
                      ? 'bg-cyan-500 text-zinc-950 shadow-sm'
                      : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                  }`}
                >
                  <span>📱 Kumanda</span>
                  {(canCastToTv || isTvReceiver) && (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        sidebarTab === 'remote' ? 'bg-zinc-950' : 'bg-emerald-400'
                      }`}
                    />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setSidebarTab('manage')}
                  className={`relative flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold transition ${
                    sidebarTab === 'manage'
                      ? 'bg-cyan-500 text-zinc-950 shadow-sm'
                      : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                  }`}
                >
                  <span>{isAdmin ? '⚙️ Yonetim' : '👤 Hesap'}</span>
                  {initialPairCodeFromUrl && (
                    <span className="h-2 w-2 animate-pulse rounded-full bg-amber-400" />
                  )}
                </button>
              </div>
            )}

            {/* SEKME 1: KANALLAR (Varsayilan Acik) */}
            <div className={!canViewContent || sidebarTab === 'channels' ? 'block' : 'hidden'}>
              <SourceListPanel
                allSources={liveSources}
                accessibleSourcesCount={accessibleSources.length}
                disabledSourcesCount={disabledSourcesCount}
                visibleSources={visibleSources}
                activeSourceId={activeSourceId}
                activeVariantIndex={safeActiveVariantIndex}
                isAdmin={isAdmin}
                canViewContent={canViewContent}
                isLoadingSources={isLoadingSources}
                storageMode={storageMode}
                supportsCloudOrdering={supportsCloudOrdering}
                isTvMode={isTvMode}
                onToggleTvMode={toggleTvMode}
                selectedCategoryFilter={selectedCategoryFilter}
                onSelectCategoryFilter={setSelectedCategoryFilter}
                statusFilter={statusFilter}
                onSelectStatusFilter={setStatusFilter}
                searchQuery={searchQuery}
                onChangeSearchQuery={setSearchQuery}
                favoriteIds={favoriteIds}
                favoritesCount={favoritesCount}
                onToggleFavorite={handleToggleFavorite}
                tvCategoryOptions={tvCategoryOptions}
                tvFocusArea={tvFocusArea}
                tvCategoryIndex={tvCategoryIndex}
                focusedSourceId={focusedSourceId}
                onTvFocusCategory={(index) => {
                  setTvCategoryIndex(index);
                  setTvFocusArea('categories');
                }}
                onTvFocusSource={(sourceId) => {
                  setFocusedSourceId(sourceId);
                  setTvFocusArea('sources');
                }}
                isManageMode={isChannelManageMode}
                onToggleManageMode={() => setIsChannelManageMode((prev) => !prev)}
                sourceHealthById={sourceHealthById}
                healthSummary={healthSummary}
                scanningSourceId={scanningSourceId}
                qualitySortMode={qualitySortMode}
                onChangeQualitySortMode={setQualitySortMode}
                autoHealthCheckEnabled={autoHealthCheckEnabled}
                onToggleAutoHealthCheck={() => setAutoHealthCheckEnabled((prev) => !prev)}
                isHealthScanRunning={isHealthScanRunning}
                healthScanMessage={healthScanMessage}
                onRunFpsScan={() => void runSourceHealthScan('manual', 'category')}
                onRunManualHealthScan={() => void runSourceHealthScan('manual', 'all')}
                onApplyAlphabeticalSort={() => void applyAlphabeticalSort()}
                onQuickOpenAddSource={isAdmin ? () => setSidebarTab('manage') : undefined}
                canCastToTv={canCastToTv}
                tvActiveSourceId={activeTargetReceiver?.activeSourceId ?? ''}
                tvActiveVariantIndex={activeTargetReceiver?.activeVariantIndex ?? 0}
                onCastSourceToTv={castSourceToTv}
                onSelectSource={selectSource}
                onSelectSourceVariant={handleSelectSourceVariant}
                onReorderPreview={handleReorderPreview}
                onReorderDrop={handleReorderDrop}
                onToggleSourceEnabled={handleToggleSourceEnabled}
                onUpdateSource={handleUpdateSource}
                onMergeSourceIntoTarget={handleMergeSourceIntoTarget}
                onRemoveSource={handleRemoveSource}
              />
            </div>

            {/* SEKME 2: KUMANDA & ANLIK LINK OYNAT */}
            {canViewContent && (
              <div className={sidebarTab === 'remote' ? 'space-y-2.5' : 'hidden'}>
                <TvRemoteControlPanel
                  storageMode={storageMode}
                  isTvMode={isTvMode}
                  isTvReceiver={isTvReceiver}
                  onToggleTvReceiver={toggleTvReceiverMode}
                  thisDeviceName={thisDeviceName}
                  remoteReceivers={remoteReceivers}
                  selectedTargetId={selectedTargetId}
                  onSelectTargetId={setSelectedTargetId}
                  activeTargetReceiver={activeTargetReceiver}
                  castStatusNotice={castStatusNotice}
                  localActiveSource={activeSource}
                  localActiveVariantIndex={safeActiveVariantIndex}
                  onCastSourceToTv={castSourceToTv}
                  onCastInstantUrlsToTv={castInstantUrlsToTv}
                  onPlayInstantUrlsLocally={({ urls, title, playerMode }) => {
                    launchInstantStream(urls, title ?? '', playerMode ?? 'auto', 0);
                  }}
                  onSendTvCommand={sendTvCommand}
                />
              </div>
            )}

            {/* SEKME 3: YONETIM (Yeni Kanal, Huhu & Worker, Izinler, Hesap) */}
            {canViewContent && (
              <div className={sidebarTab === 'manage' ? 'space-y-2.5' : 'hidden'}>
                {isAdmin && (
                  <SourceManagementPanels
                    sources={liveSources}
                    isLoadingSources={isLoadingSources}
                    canViewContent={canViewContent}
                    storageMode={storageMode}
                    supportsCloudOrdering={supportsCloudOrdering}
                    requireAdmin={requireAdmin}
                    onSourceAdded={(added) => {
                      handleSourceAdded(added);
                    }}
                    onAppendUrlsToSource={handleAppendUrlsToSource}
                    onStatusMessage={handleStatusMessage}
                  />
                )}

                {isAdmin && (
                  <HuhuAutoRefresherPanel
                    sources={liveSources}
                    isLoadingSources={isLoadingSources}
                    storageMode={storageMode}
                    supportsCloudOrdering={supportsCloudOrdering}
                    requireAdmin={requireAdmin}
                    onSourceAdded={handleSourceAdded}
                    onBatchUpdateSourceUrls={handleBatchUpdateHuhuUrls}
                    onTestInstantStream={(urls, title) => {
                      launchInstantStream(urls, title, 'video', 0);
                    }}
                    onStatusMessage={handleStatusMessage}
                  />
                )}

                {isAdmin && storageMode === 'cloud' && (
                  <AdminAccessPanels
                    adminEmail={ADMIN_EMAIL}
                    authUserEmail={authUserEmail}
                    viewerEmails={viewerEmails}
                    isLoadingViewers={isLoadingViewers}
                    accessLogs={accessLogs}
                    isLoadingAccessLogs={isLoadingAccessLogs}
                    accessLogsError={accessLogsError}
                    requireAdmin={requireAdmin}
                    onReloadViewers={loadViewerEmails}
                    onReloadAccessLogs={loadAccessLogs}
                    onStatusMessage={handleStatusMessage}
                  />
                )}

                <AuthPanel
                  storageMode={storageMode}
                  hasCloudConfigured={hasCloudConfigured}
                  adminEmail={ADMIN_EMAIL}
                  authUserEmail={authUserEmail}
                  isAdmin={isAdmin}
                  isViewerOnlyMode={isViewerOnlyMode}
                  tvPairingReceiver={tvPairingReceiver}
                  initialPairCodeFromUrl={initialPairCodeFromUrl}
                  onClearUrlPairCode={handleClearUrlPairCode}
                  onLoginSuccess={handleLoginSuccess}
                  onLogout={handleLogout}
                />
              </div>
            )}
          </section>
        </aside>

        {!isTvMode && isLeftPanelAuto && (
          <button
            type="button"
            onClick={() => {
              clearLeftPanelOpenTimer();
              clearLeftPanelCloseTimer();
              setIsLeftPanelOpen((prev) => !prev);
            }}
            onMouseEnter={() => {
              if (isLeftPanelOpen) {
                clearLeftPanelCloseTimer();
              }
            }}
            onMouseLeave={() => {
              if (isLeftPanelOpen) {
                scheduleLeftPanelClose();
              }
            }}
            className="fixed left-0 top-1/2 z-50 hidden -translate-y-1/2 items-center rounded-r-md border border-zinc-700 bg-zinc-900/95 px-2 py-3 text-xs text-zinc-200 transition hover:border-cyan-400 hover:text-cyan-300 lg:flex"
            aria-label={isLeftPanelOpen ? 'Sol paneli kapat' : 'Sol paneli ac'}
          >
            {isLeftPanelOpen ? '<' : '>'}
          </button>
        )}

        <PlayerSection
          workspaceMode={
            isIptvTheaterActive ? 'iptv' : isCinemaTheaterActive ? 'cinema' : 'live'
          }
          onReturnToCinemaCatalog={handleOpenCinemaShowcase}
          onReturnToIptvCatalog={handleOpenIptvHub}
          initialResumePositionSec={
            isCinemaTheaterActive ? cinemaResumeSec : isIptvTheaterActive ? iptvVodResumeSec : 0
          }
          isSearchingCrossBackups={isIptvTheaterActive && isSearchingCrossBackups}
          onCinemaProgressUpdate={handleCinemaProgressUpdate}
          activeSource={activeSource}
          activeVariantIndex={safeActiveVariantIndex}
          activeVariantCount={activeVariantUrls.length}
          onSelectVariant={handleSelectActiveVariant}
          playbackMode={playbackMode}
          iframeKey={iframeKey}
          reloadNonce={reloadNonce}
          seekLiveNonce={seekLiveNonce}
          canViewContent={canViewContent}
          hasCloudConfigured={hasCloudConfigured}
          isAuthenticated={Boolean(authUserEmail)}
          tvPairingReceiver={tvPairingReceiver}
          isAdmin={isAdmin}
          isTvMode={isTvMode}
          tvFocusArea={tvFocusArea}
          tvPlayerControls={tvPlayerControls}
          tvPlayerControlIndex={tvPlayerControlIndex}
          onTvSelectPlayerControl={(index) => {
            setTvPlayerControlIndex(index);
            setTvFocusArea('playerControls');
          }}
          isLeftPanelOpen={isLeftPanelOpen}
          onToggleLeftPanel={toggleLeftPanel}
          leftPanelMode={leftPanelMode}
          onChangeLeftPanelMode={setLeftPanelMode}
          multiViewMode={multiViewMode}
          onChangeMultiViewMode={setMultiViewMode}
          multiViewSlotCount={multiViewSlotCount}
          multiViewSourceIds={multiViewSourceIds}
          enabledVisibleSources={enabledVisibleSources}
          onUpdateMultiViewSource={updateMultiViewSource}
          autoSwitch={autoSwitch}
          autoOpenInNewTabOnFail={autoOpenInNewTabOnFail}
          onToggleAutoOpenInNewTabOnFail={() => setAutoOpenInNewTabOnFail((prev) => !prev)}
          onToggleAutoSwitch={() => setAutoSwitch((prev) => !prev)}
          onCycleVariant={cycleActiveVariant}
          onReloadActiveSource={reloadActiveSource}
          onSeekAllMultiViewLive={handleSeekAllMultiViewLive}
          onPreviousSource={switchToPreviousSource}
          onNextSource={switchToNextSource}
          isFullscreen={isFullscreen}
          isOledStageMode={isOledStageMode}
          onToggleOledStageMode={toggleOledStageMode}
          onOpenChannelsFromStage={handleOpenChannelsFromStage}
          channelNumberOsd={remoteOsdMessage || iptvZapOsd || channelNumberOsd}
          canCastToTv={canCastToTv}
          onCastActiveSourceToTv={() => {
            if (!activeSource) return;
            if (
              isEphemeralSourceId(activeSource.id) ||
              isCinemaVirtualSourceId(activeSource.id) ||
              isIptvVirtualSourceId(activeSource.id)
            ) {
              const urls =
                activeSource.urls && activeSource.urls.length > 0
                  ? activeSource.urls
                  : [activeSource.url];
              castInstantUrlsToTv({
                urls,
                title: activeSource.name,
                playerMode: getPlayerModeOverride(activeSource.url),
                variantIndex: safeActiveVariantIndex,
              });
              return;
            }
            castSourceToTv(activeSource.id, activeSource.name, safeActiveVariantIndex);
          }}
          onExitEphemeralSource={() => {
            exitEphemeralSource();
          }}
          onToggleFullscreen={() => void toggleFullscreen()}
          onOpenActiveSourceInNewTab={openActiveSourceInNewTab}
          playerState={playerState}
          playerMessage={playerMessage}
          onStatusChange={handleStatusMessage}
          onPlaybackReadyResetCycle={handlePlaybackReadyResetCycle}
          playerLiveActionsRef={playerLiveActionsRef}
          onLiveSummaryChange={setLiveSummary}
          onReportLiveTelemetry={reportLivePlaybackTelemetry}
          playerContainerRef={playerContainerRef}
          videoRef={videoRef}
          iframeRef={iframeRef}
        />
      </main>
        </div>
      )}
    </>
  );
}

export default function App() {
  return (
    <AppCrashBoundary>
      <AppWorkspace />
    </AppCrashBoundary>
  );
}
