import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminAccessPanels } from './components/AdminAccessPanels';
import { AuthPanel } from './components/AuthPanel';
import { PlayerSection } from './components/PlayerSection';
import { SourceListPanel } from './components/SourceListPanel';
import { SourceManagementPanels } from './components/SourceManagementPanels';
import { useSourceHealthScanner } from './hooks/useSourceHealthScanner';
import { useTvNavigation } from './hooks/useTvNavigation';
import {
  ADMIN_EMAIL,
  deleteCloudSource,
  fetchAccessLogs,
  fetchCloudSources,
  fetchViewerEmails,
  hasCloudConfigured,
  insertAccessLog,
  isAdminEmail,
  persistCloudSourceOrder,
  signOutCloudSession,
  supabase,
  updateCloudSource,
} from './lib/supabase';
import type {
  AccessLogRecord,
  CategoryFilter,
  LeftPanelMode,
  MultiViewMode,
  PlayerState,
  SourceCategory,
  SourceStatusFilter,
  StorageMode,
  StreamSource,
  TvPlayerControl,
} from './types/stream';
import { loadFavoriteIds, normalizeSearchText, saveFavoriteIds } from './utils/favorites';
import {
  AUTO_SWITCH_MIN_SOURCE_WAIT_MS,
  buildReorderedList,
  categoryLabel,
  getLocalSources,
  isDirectMediaUrl,
  isValidUrl,
  LEFT_PANEL_CLOSE_DELAY_MS,
  LEFT_PANEL_OPEN_DELAY_MS,
  normalizeUrl,
  saveLocalSources,
} from './utils/streamHelpers';

export default function App() {
  const [sources, setSources] = useState<StreamSource[]>([]);
  const [activeSourceId, setActiveSourceId] = useState('');
  const [showSourceList, setShowSourceList] = useState(true);
  const [leftPanelMode, setLeftPanelMode] = useState<LeftPanelMode>('open');
  const [isLeftPanelOpen, setIsLeftPanelOpen] = useState(true);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<CategoryFilter>('sports');
  const [statusFilter, setStatusFilter] = useState<SourceStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [favoriteIdList, setFavoriteIdList] = useState<string[]>([]);

  const [iframeKey, setIframeKey] = useState(0);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [playerState, setPlayerState] = useState<PlayerState>('idle');
  const [playerMessage, setPlayerMessage] = useState('Kaynak secip yayini baslatin.');
  const [autoSwitch, setAutoSwitch] = useState(false);
  const [autoOpenInNewTabOnFail, setAutoOpenInNewTabOnFail] = useState(false);
  const [isLoadingSources, setIsLoadingSources] = useState(true);
  const [storageMode, setStorageMode] = useState<StorageMode>(hasCloudConfigured ? 'cloud' : 'local');
  const [hasSourceAccess, setHasSourceAccess] = useState(!hasCloudConfigured);

  const [authUserEmail, setAuthUserEmail] = useState('');
  const [viewerEmails, setViewerEmails] = useState<string[]>([]);
  const [isLoadingViewers, setIsLoadingViewers] = useState(false);
  const [accessLogs, setAccessLogs] = useState<AccessLogRecord[]>([]);
  const [isLoadingAccessLogs, setIsLoadingAccessLogs] = useState(false);
  const [accessLogsError, setAccessLogsError] = useState('');
  const [supportsCloudOrdering, setSupportsCloudOrdering] = useState(true);

  const [multiViewMode, setMultiViewMode] = useState<MultiViewMode>('single');
  const [multiViewSourceIds, setMultiViewSourceIds] = useState<string[]>([]);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const isLeftPanelAuto = leftPanelMode === 'auto';

  const triedInCycleRef = useRef<Set<string>>(new Set());
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const sourceLoadStartedAtRef = useRef(0);
  const failedAutoOpenAttemptRef = useRef('');
  const wasAdminRef = useRef(false);
  const leftPanelCloseTimerRef = useRef<number | null>(null);
  const leftPanelOpenTimerRef = useRef<number | null>(null);

  const handleStatusMessage = useCallback((state: PlayerState, message: string) => {
    setPlayerState(state);
    setPlayerMessage(message);
  }, []);

  const handlePlaybackReadyResetCycle = useCallback((sourceId: string) => {
    triedInCycleRef.current = new Set([sourceId]);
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
  }, [favoriteScope]);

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

  const accessibleSources = useMemo(
    () =>
      isAdmin
        ? sources
        : sources.filter(
            (source) =>
              source.enabled &&
              source.category !== 'film' &&
              source.category !== 'music' &&
              source.category !== 'hidden',
          ),
    [isAdmin, sources],
  );

  const disabledSourcesCount = useMemo(
    () => (isAdmin ? accessibleSources.filter((source) => !source.enabled).length : 0),
    [isAdmin, accessibleSources],
  );

  const favoritesCount = useMemo(
    () => accessibleSources.filter((source) => favoriteIds.has(source.id)).length,
    [accessibleSources, favoriteIds],
  );

  const activeSource = useMemo(
    () => accessibleSources.find((source) => source.id === activeSourceId) ?? null,
    [accessibleSources, activeSourceId],
  );

  const playbackMode = useMemo<'iframe' | 'video'>(() => {
    if (!activeSource) return 'iframe';
    return isDirectMediaUrl(activeSource.url) ? 'video' : 'iframe';
  }, [activeSource]);

  useEffect(() => {
    if (!isAdmin) {
      setStatusFilter('all');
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
    setIsLeftPanelOpen(true);
  }, [clearLeftPanelCloseTimer, clearLeftPanelOpenTimer]);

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
      setSelectedCategoryFilter('sports');
      setShowSourceList(true);
    }
    wasAdminRef.current = isAdmin;
  }, [isAdmin]);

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

  const visibleSources = useMemo(() => {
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
  const enabledVisibleSources = useMemo(
    () => visibleSources.filter((source) => source.enabled),
    [visibleSources],
  );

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

  const {
    sourceHealthById,
    healthSummary,
    isHealthScanRunning,
    autoHealthCheckEnabled,
    setAutoHealthCheckEnabled,
    healthScanMessage,
    runSourceHealthScan,
  } = useSourceHealthScanner({
    sources,
    accessibleSources,
    activeSourceId,
    isAdmin,
    canViewContent,
  });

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
    const controls = [
      { key: 'toggleAutoSwitch' as const, label: `Oto Gecis: ${autoSwitch ? 'Acik' : 'Kapali'}` },
      {
        key: 'reloadSource' as const,
        label: isMultiView ? 'Tumunu Yenile' : 'Yayini Yenile',
      },
      { key: 'previousSource' as const, label: 'Onceki Kaynak' },
      { key: 'nextSource' as const, label: 'Sonraki Kaynak' },
      {
        key: 'toggleFullscreen' as const,
        label: isFullscreen ? 'Tam Ekrandan Cik' : 'Tam Ekran',
      },
    ] satisfies Array<{ key: TvPlayerControl; label: string }>;

    let scoped = isAdmin
      ? controls
      : controls.filter((control) => control.key !== 'toggleAutoSwitch');
    if (isMultiView) {
      scoped = scoped.filter((control) => control.key !== 'toggleFullscreen');
    }
    return scoped;
  }, [autoSwitch, isFullscreen, isAdmin, isMultiView]);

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
    failedAutoOpenAttemptRef.current = '';
    sourceLoadStartedAtRef.current = Date.now();
    setReloadNonce((prev) => prev + 1);

    if (playbackMode === 'iframe') {
      setIframeKey((prev) => prev + 1);
    }

    setPlayerState('loading');
    setPlayerMessage(`${activeSource.name} yeniden yukleniyor...`);
  }, [activeSource, canViewContent, isMultiView, playbackMode]);

  const toggleFullscreen = useCallback(async () => {
    if (!canViewContent || !activeSource?.enabled) return;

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

    const container = playerContainerRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;

    if (!container) return;

    if (container.requestFullscreen) {
      await container.requestFullscreen();
      return;
    }
    if (container.webkitRequestFullscreen) {
      container.webkitRequestFullscreen();
      return;
    }

    setPlayerState('failed');
    setPlayerMessage('Tarayici tam ekran API destegi vermiyor.');
  }, [activeSource?.enabled, canViewContent, playbackMode]);

  const selectSourceBase = useCallback(
    (id: string) => {
      triedInCycleRef.current = new Set([id]);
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

  const computeStepTarget = useCallback(
    (step: 1 | -1): StreamSource | null => {
      if (enabledVisibleSources.length === 0) {
        setPlayerState('failed');
        setPlayerMessage('Secili listede etkin kaynak yok.');
        return null;
      }

      const currentIndex = enabledVisibleSources.findIndex(
        (source) => source.id === activeSourceId,
      );
      const safeIndex = currentIndex >= 0 ? currentIndex : 0;
      return enabledVisibleSources[
        (safeIndex + step + enabledVisibleSources.length) % enabledVisibleSources.length
      ];
    },
    [activeSourceId, enabledVisibleSources],
  );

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
  } = useTvNavigation({
    canViewContent,
    isLeftPanelOpen,
    openLeftPanel,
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
    onToggleAutoSwitch: () => setAutoSwitch((prev) => !prev),
    onReloadSource: reloadActiveSource,
    onPreviousSource: () => {
      const target = computeStepTarget(-1);
      if (target) {
        selectSourceBase(target.id);
        setFocusedSourceId(target.id);
      }
    },
    onNextSource: () => {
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
      selectSourceBase(id);
      if (isTvMode) {
        setFocusedSourceId(id);
      }
    },
    [isTvMode, selectSourceBase, setFocusedSourceId],
  );

  const switchToNextSource = useCallback(() => {
    const target = computeStepTarget(1);
    if (!target) return;
    selectSourceBase(target.id);
    if (isTvMode) {
      setFocusedSourceId(target.id);
      setTvFocusArea('sources');
    }
  }, [computeStepTarget, isTvMode, selectSourceBase, setFocusedSourceId, setTvFocusArea]);

  const switchToPreviousSource = useCallback(() => {
    const target = computeStepTarget(-1);
    if (!target) return;
    selectSourceBase(target.id);
    if (isTvMode) {
      setFocusedSourceId(target.id);
      setTvFocusArea('sources');
    }
  }, [computeStepTarget, isTvMode, selectSourceBase, setFocusedSourceId, setTvFocusArea]);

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
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthUserEmail(session?.user.email?.toLowerCase() ?? '');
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

  useEffect(() => {
    let isMounted = true;

    async function loadSources() {
      if (!isMounted) return;
      setIsLoadingSources(true);

      if (!supabase) {
        setSources(getLocalSources());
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

      setSources(result.sources);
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
    setActiveSourceId(fallback?.id ?? '');
    triedInCycleRef.current = new Set(fallback ? [fallback.id] : []);
  }, [visibleSources, accessibleSources, activeSourceId, searchQuery, statusFilter]);

  useEffect(() => {
    if (isMultiView) {
      setPlayerState('idle');
      setPlayerMessage('Coklu izleme acik. Her pencereden kaynak secip izleyebilirsiniz.');
      return;
    }

    if (!activeSource) {
      setPlayerState('idle');
      setPlayerMessage('Kaynak secip yayini baslatin.');
      return;
    }

    if (!activeSource.enabled) {
      setPlayerState('failed');
      setPlayerMessage(
        'Secili kaynak pasif durumda. Tekrar izlemek icin Aktif butonuna basin veya baska kaynak secin.',
      );
      return;
    }

    if (
      window.location.protocol === 'https:' &&
      activeSource.url.startsWith('http://') &&
      playbackMode === 'video'
    ) {
      setPlayerState('failed');
      setPlayerMessage(
        'HTTPS sitede HTTP medya (.ts/.m3u8) acilamaz. Mumkunse HTTPS kaynak kullanin.',
      );
      return;
    }

    setPlayerState('loading');
    sourceLoadStartedAtRef.current = Date.now();
    setPlayerMessage(
      playbackMode === 'video'
        ? `${activeSource.name} dahili oynaticida aciliyor...`
        : `${activeSource.name} iframe baglantisi aciliyor...`,
    );

    if (playbackMode === 'iframe') {
      setIframeKey((prev) => prev + 1);
    }
  }, [activeSource, playbackMode, isMultiView]);

  useEffect(() => {
    if (isMultiView || playerState !== 'loading') return;

    const timeoutId = window.setTimeout(() => {
      setPlayerState('failed');
      setPlayerMessage(
        'Yayin yuklenemedi veya iframe engellendi. Yayini Yenile butonunu veya sonraki kaynagi deneyebilirsiniz.',
      );
    }, 12000);

    return () => window.clearTimeout(timeoutId);
  }, [playerState, iframeKey, reloadNonce, activeSource?.id, activeSource?.url, isMultiView]);

  useEffect(() => {
    if (isMultiView || playerState !== 'failed' || !autoSwitch || !activeSource) return;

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
      setPlayerMessage('Tum etkin kaynaklar denendi. Manuel kaynak secip tekrar deneyin.');
      return;
    }

    const elapsedSinceLoad = Date.now() - sourceLoadStartedAtRef.current;
    const switchDelay = Math.max(1200, AUTO_SWITCH_MIN_SOURCE_WAIT_MS - elapsedSinceLoad);

    const switchTimer = window.setTimeout(() => {
      setActiveSourceId(nextSource!.id);
    }, switchDelay);

    return () => window.clearTimeout(switchTimer);
  }, [playerState, autoSwitch, activeSource, enabledVisibleSources, isMultiView]);

  useEffect(() => {
    if (playerState === 'failed') return;
    failedAutoOpenAttemptRef.current = '';
  }, [playerState, activeSourceId]);

  useEffect(() => {
    if (isMultiView || playerState !== 'failed' || !autoOpenInNewTabOnFail || !activeSource) return;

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
  }, [playerState, autoOpenInNewTabOnFail, activeSource, isMultiView]);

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

  async function handleLoginSuccess(email: string) {
    await insertAccessLog('login', email);
    if (isAdminEmail(email)) {
      await loadAccessLogs();
    }
  }

  async function handleLogout() {
    if (storageMode === 'cloud' && authUserEmail) {
      await insertAccessLog('logout', authUserEmail);
    }
    await signOutCloudSession();
    setViewerEmails([]);
  }

  function handleSourceAdded(source: StreamSource) {
    setSources((prev) => [...prev, source]);
    setActiveSourceId(source.id);
    triedInCycleRef.current = new Set([source.id]);
  }

  async function handleToggleSourceEnabled(id: string) {
    if (!requireAdmin()) return;

    const target = sources.find((source) => source.id === id);
    if (!target) return;

    const nextEnabled = !target.enabled;

    if (storageMode === 'cloud' && supabase) {
      const result = await updateCloudSource(id, {
        name: target.name,
        url: target.url,
        category: target.category,
        enabled: nextEnabled,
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
      setActiveSourceId(nextFallback?.id ?? '');
      triedInCycleRef.current = new Set(nextFallback ? [nextFallback.id] : []);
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
      setActiveSourceId(fallback?.id ?? '');
      triedInCycleRef.current = new Set(fallback ? [fallback.id] : []);
    }
  }

  async function handleUpdateSource(
    id: string,
    updates: { name: string; url: string; category: SourceCategory },
  ): Promise<boolean> {
    if (!requireAdmin()) return false;

    if (!updates.name.trim()) {
      setPlayerState('failed');
      setPlayerMessage('Kaynak adi bos olamaz.');
      return false;
    }

    const normalizedUrl = normalizeUrl(updates.url);
    if (!isValidUrl(normalizedUrl)) {
      setPlayerState('failed');
      setPlayerMessage('Duzenleme kaydedilemedi. Gecerli bir URL girin.');
      return false;
    }

    if (storageMode === 'cloud' && supabase) {
      const result = await updateCloudSource(id, {
        name: updates.name,
        url: normalizedUrl,
        category: updates.category,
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
              url: normalizedUrl,
              category: updates.category,
            }
          : source,
      ),
    );
    setPlayerState('idle');
    setPlayerMessage('Kaynak bilgileri guncellendi.');
    return true;
  }

  function updateMultiViewSource(slotIndex: number, sourceId: string) {
    setMultiViewSourceIds((prev) => {
      const next = [...prev];
      next[slotIndex] = sourceId;
      return next;
    });

    if (slotIndex === 0) {
      triedInCycleRef.current = new Set([sourceId]);
      setActiveSourceId(sourceId);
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
    setSources((prev) => buildReorderedList(prev, fromId, toId));
  }

  function handleReorderDrop(fromId: string, toId: string) {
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

  function openActiveSourceInNewTab() {
    if (!activeSource) return;
    const popup = window.open(activeSource.url, '_blank', 'noopener,noreferrer');
    if (!popup) {
      setPlayerState('failed');
      setPlayerMessage('Yeni sekme acilamadi. Tarayicida pop-up izni verip tekrar deneyin.');
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 lg:h-screen lg:h-dvh lg:overflow-hidden">
      {!isTvMode && isLeftPanelAuto && !isLeftPanelOpen && (
        <div
          className="fixed left-0 top-0 z-40 hidden h-screen w-px bg-transparent lg:block"
          onMouseEnter={scheduleLeftPanelOpenFromEdge}
          onMouseLeave={clearLeftPanelOpenTimer}
          aria-hidden="true"
        />
      )}
      <main
        className="mx-auto w-full max-w-7xl space-y-5 px-4 py-4 lg:grid lg:h-full lg:min-h-0 lg:grid-rows-[minmax(0,1fr)] lg:gap-5 lg:space-y-0 lg:px-6 lg:py-4 lg:transition-[grid-template-columns] lg:duration-300"
        style={{
          gridTemplateColumns: isLeftPanelOpen
            ? 'minmax(340px,430px) minmax(0,1fr)'
            : '0px minmax(0,1fr)',
        }}
      >
        <aside
          className={`relative lg:h-full lg:min-h-0 lg:overflow-hidden ${
            isLeftPanelOpen ? '' : 'pointer-events-none'
          }`}
          onMouseEnter={clearLeftPanelCloseTimer}
          onMouseLeave={scheduleLeftPanelClose}
        >
          <section
            className={`space-y-3 transition-all duration-300 lg:h-full lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pb-8 lg:pr-2 ${
              isLeftPanelOpen
                ? 'translate-x-0 opacity-100'
                : 'pointer-events-none -translate-x-3 opacity-0'
            }`}
          >
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/50 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-cyan-300">
                  İzle Panel
                </p>
                <span className="text-[11px] text-zinc-500">
                  {storageMode === 'cloud' ? 'Bulut (Ortak Liste)' : 'Lokal (Bu Cihaz)'}
                </span>
              </div>
              <h1 className="mt-1 text-lg font-semibold tracking-tight text-zinc-100">
                Kaynak Yonetimi ve Hizli Gecis
              </h1>
              {isViewerOnlyMode && (
                <p className="mt-0.5 text-xs text-zinc-400">
                  Kategori secip kanallari ac, kumandadan hizli gecis yap.
                </p>
              )}
            </div>

            <AuthPanel
              storageMode={storageMode}
              hasCloudConfigured={hasCloudConfigured}
              adminEmail={ADMIN_EMAIL}
              authUserEmail={authUserEmail}
              isAdmin={isAdmin}
              isViewerOnlyMode={isViewerOnlyMode}
              onLoginSuccess={handleLoginSuccess}
              onLogout={handleLogout}
            />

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

            {isAdmin && (
              <SourceManagementPanels
                sources={sources}
                isLoadingSources={isLoadingSources}
                canViewContent={canViewContent}
                storageMode={storageMode}
                supportsCloudOrdering={supportsCloudOrdering}
                requireAdmin={requireAdmin}
                onSourceAdded={handleSourceAdded}
                onStatusMessage={handleStatusMessage}
              />
            )}

            <SourceListPanel
              accessibleSourcesCount={accessibleSources.length}
              disabledSourcesCount={disabledSourcesCount}
              visibleSources={visibleSources}
              activeSourceId={activeSourceId}
              isAdmin={isAdmin}
              canViewContent={canViewContent}
              isLoadingSources={isLoadingSources}
              storageMode={storageMode}
              supportsCloudOrdering={supportsCloudOrdering}
              showSourceList={showSourceList}
              onToggleShowSourceList={() => setShowSourceList((prev) => !prev)}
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
              sourceHealthById={sourceHealthById}
              healthSummary={healthSummary}
              autoHealthCheckEnabled={autoHealthCheckEnabled}
              onToggleAutoHealthCheck={() => setAutoHealthCheckEnabled((prev) => !prev)}
              isHealthScanRunning={isHealthScanRunning}
              healthScanMessage={healthScanMessage}
              onRunManualHealthScan={() => void runSourceHealthScan('manual')}
              onApplyAlphabeticalSort={() => void applyAlphabeticalSort()}
              onSelectSource={selectSource}
              onReorderPreview={handleReorderPreview}
              onReorderDrop={handleReorderDrop}
              onToggleSourceEnabled={handleToggleSourceEnabled}
              onUpdateSource={handleUpdateSource}
              onRemoveSource={handleRemoveSource}
            />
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
          activeSource={activeSource}
          playbackMode={playbackMode}
          iframeKey={iframeKey}
          reloadNonce={reloadNonce}
          canViewContent={canViewContent}
          isAdmin={isAdmin}
          isTvMode={isTvMode}
          tvFocusArea={tvFocusArea}
          tvPlayerControls={tvPlayerControls}
          tvPlayerControlIndex={tvPlayerControlIndex}
          onTvSelectPlayerControl={(index) => {
            setTvPlayerControlIndex(index);
            setTvFocusArea('playerControls');
          }}
          leftPanelMode={leftPanelMode}
          onChangeLeftPanelMode={setLeftPanelMode}
          multiViewMode={multiViewMode}
          onChangeMultiViewMode={setMultiViewMode}
          multiViewSlotCount={multiViewSlotCount}
          multiViewSourceIds={multiViewSourceIds}
          enabledVisibleSources={enabledVisibleSources}
          onUpdateMultiViewSource={updateMultiViewSource}
          autoOpenInNewTabOnFail={autoOpenInNewTabOnFail}
          onToggleAutoOpenInNewTabOnFail={() => setAutoOpenInNewTabOnFail((prev) => !prev)}
          onToggleAutoSwitch={() => setAutoSwitch((prev) => !prev)}
          onReloadActiveSource={reloadActiveSource}
          onPreviousSource={switchToPreviousSource}
          onNextSource={switchToNextSource}
          onToggleFullscreen={() => void toggleFullscreen()}
          onOpenActiveSourceInNewTab={openActiveSourceInNewTab}
          playerState={playerState}
          playerMessage={playerMessage}
          onStatusChange={handleStatusMessage}
          onPlaybackReadyResetCycle={handlePlaybackReadyResetCycle}
          playerContainerRef={playerContainerRef}
          videoRef={videoRef}
          iframeRef={iframeRef}
        />
      </main>
    </div>
  );
}
