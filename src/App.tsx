import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminAccessPanels } from './components/AdminAccessPanels';
import { AuthPanel } from './components/AuthPanel';
import { PlayerSection } from './components/PlayerSection';
import { SourceListPanel } from './components/SourceListPanel';
import { SourceManagementPanels } from './components/SourceManagementPanels';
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
  SourceHealthRecord,
  SourceHealthStatus,
  StorageMode,
  StreamSource,
  TvFocusArea,
  TvPlayerControl,
} from './types/stream';
import {
  AUTO_HEALTH_CHECK_INTERVAL_MS,
  AUTO_SWITCH_MIN_SOURCE_WAIT_MS,
  buildReorderedList,
  getLocalSources,
  HEALTH_CHECK_SPACING_MS,
  HEALTH_CHECK_TIMEOUT_MS,
  isDirectMediaUrl,
  isValidUrl,
  LEFT_PANEL_CLOSE_DELAY_MS,
  LEFT_PANEL_OPEN_DELAY_MS,
  normalizeUrl,
  saveLocalSources,
  wait,
} from './utils/streamHelpers';

export default function App() {
  const [sources, setSources] = useState<StreamSource[]>([]);
  const [activeSourceId, setActiveSourceId] = useState('');
  const [showSourceList, setShowSourceList] = useState(true);
  const [leftPanelMode, setLeftPanelMode] = useState<LeftPanelMode>('open');
  const [isLeftPanelOpen, setIsLeftPanelOpen] = useState(true);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<CategoryFilter>('sports');
  const [iframeKey, setIframeKey] = useState(0);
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

  const [isTvMode, setIsTvMode] = useState(false);
  const [multiViewMode, setMultiViewMode] = useState<MultiViewMode>('single');
  const [multiViewSourceIds, setMultiViewSourceIds] = useState<string[]>([]);
  const [focusedSourceId, setFocusedSourceId] = useState('');
  const [tvFocusArea, setTvFocusArea] = useState<TvFocusArea>('sources');
  const [tvCategoryIndex, setTvCategoryIndex] = useState(0);
  const [tvPlayerControlIndex, setTvPlayerControlIndex] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [sourceHealthById, setSourceHealthById] = useState<Record<string, SourceHealthRecord>>({});
  const [isHealthScanRunning, setIsHealthScanRunning] = useState(false);
  const [autoHealthCheckEnabled, setAutoHealthCheckEnabled] = useState(true);
  const [healthScanMessage, setHealthScanMessage] = useState('');

  const isLeftPanelAuto = leftPanelMode === 'auto';

  const triedInCycleRef = useRef<Set<string>>(new Set());
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const sourceLoadStartedAtRef = useRef(0);
  const failedAutoOpenAttemptRef = useRef('');
  const wasAdminRef = useRef(false);
  const lastHealthScanAtRef = useRef(0);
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

  const accessibleSources = useMemo(
    () =>
      isAdmin
        ? sources
        : sources.filter(
            (source) =>
              source.category !== 'film' &&
              source.category !== 'music' &&
              source.category !== 'hidden',
          ),
    [isAdmin, sources],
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
      setShowSourceList(false);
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
    if (!isLeftPanelOpen && tvFocusArea !== 'playerControls') {
      setTvFocusArea('playerControls');
    }
  }, [isLeftPanelOpen, tvFocusArea]);

  useEffect(() => {
    if (isAdmin && !wasAdminRef.current) {
      setSelectedCategoryFilter('sports');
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
    if (selectedCategoryFilter === 'all') return accessibleSources;
    return accessibleSources.filter((source) => source.category === selectedCategoryFilter);
  }, [selectedCategoryFilter, accessibleSources]);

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

  const runSourceHealthScan = useCallback(
    async (origin: 'auto' | 'manual' = 'manual') => {
      if (!isAdmin || !canViewContent || isHealthScanRunning) return;

      const candidates = accessibleSources.filter(
        (source) => source.enabled && source.id !== activeSourceId,
      );
      if (candidates.length === 0) {
        if (origin === 'manual') {
          setHealthScanMessage('Taranacak uygun kaynak bulunamadi.');
        }
        return;
      }

      setIsHealthScanRunning(true);
      if (origin === 'manual') {
        setHealthScanMessage(`Saglik taramasi basladi (${candidates.length} kaynak)...`);
      }

      let okCount = 0;
      let failCount = 0;

      for (const source of candidates) {
        let status: SourceHealthStatus = 'failed';
        let detail = 'Yanit alinamadi';

        if (window.location.protocol === 'https:' && source.url.startsWith('http://')) {
          status = 'failed';
          detail = 'HTTPS sayfada HTTP kaynak acilmaz';
        } else {
          const controller = new AbortController();
          const timeoutId = window.setTimeout(() => controller.abort(), HEALTH_CHECK_TIMEOUT_MS);

          try {
            const response = await fetch(source.url, {
              method: 'HEAD',
              mode: 'no-cors',
              cache: 'no-store',
              signal: controller.signal,
            });

            if (response.type === 'opaque' || response.ok) {
              status = 'ok';
              detail =
                response.type === 'opaque'
                  ? 'Erisim var (opaque response)'
                  : `HTTP ${response.status}`;
            } else {
              status = 'failed';
              detail = `HTTP ${response.status}`;
            }
          } catch (error) {
            status = 'failed';
            detail = error instanceof Error ? error.message : 'Ag hatasi';
          } finally {
            window.clearTimeout(timeoutId);
          }
        }

        if (status === 'ok') {
          okCount += 1;
        } else {
          failCount += 1;
        }

        setSourceHealthById((prev) => ({
          ...prev,
          [source.id]: {
            status,
            checkedAt: Date.now(),
            detail,
          },
        }));

        await wait(HEALTH_CHECK_SPACING_MS);
      }

      lastHealthScanAtRef.current = Date.now();
      setIsHealthScanRunning(false);
      setHealthScanMessage(`Saglik taramasi bitti: ${okCount} calisiyor, ${failCount} sorunlu.`);
    },
    [accessibleSources, activeSourceId, canViewContent, isAdmin, isHealthScanRunning],
  );

  const tvCategoryOptions = useMemo(
    () => [
      { value: 'all' as const, label: 'Tum kategoriler' },
      { value: 'sports' as const, label: 'Mac Yayinlari' },
      ...(isAdmin ? [{ value: 'film' as const, label: 'Film' }] : []),
      { value: 'tv' as const, label: 'TV' },
      ...(isAdmin ? [{ value: 'music' as const, label: 'Muzik' }] : []),
      ...(isAdmin ? [{ value: 'hidden' as const, label: 'Gizli' }] : []),
    ],
    [isAdmin],
  );

  const healthSummary = useMemo(() => {
    let ok = 0;
    let failed = 0;
    for (const source of accessibleSources) {
      const status = sourceHealthById[source.id]?.status;
      if (status === 'ok') ok += 1;
      if (status === 'failed') failed += 1;
    }
    return { ok, failed };
  }, [accessibleSources, sourceHealthById]);

  const tvPlayerControls = useMemo(() => {
    const controls = [
      { key: 'toggleAutoSwitch' as const, label: `Oto Gecis: ${autoSwitch ? 'Acik' : 'Kapali'}` },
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

  const tvNavigableSources = useMemo(
    () => visibleSources.filter((source) => source.enabled),
    [visibleSources],
  );

  useEffect(() => {
    if (!isTvMode) {
      setFocusedSourceId('');
      setTvFocusArea('sources');
      return;
    }

    if (!showSourceList) {
      setShowSourceList(true);
    }

    const activeInList = tvNavigableSources.some((source) => source.id === activeSourceId);
    const firstId = tvNavigableSources[0]?.id ?? '';

    setFocusedSourceId((prev) => {
      if (prev && tvNavigableSources.some((source) => source.id === prev)) return prev;
      if (activeInList) return activeSourceId;
      return firstId;
    });
  }, [isTvMode, tvNavigableSources, activeSourceId, showSourceList]);

  useEffect(() => {
    const selectedIndex = tvCategoryOptions.findIndex(
      (option) => option.value === selectedCategoryFilter,
    );
    if (selectedIndex >= 0) {
      setTvCategoryIndex(selectedIndex);
    }
  }, [selectedCategoryFilter, tvCategoryOptions]);

  useEffect(() => {
    if (!isTvMode) return;
    if (tvFocusArea === 'sources' && tvNavigableSources.length === 0) {
      setTvFocusArea('categories');
    }
  }, [isTvMode, tvFocusArea, tvNavigableSources.length]);

  useEffect(() => {
    const sourceIds = new Set(sources.map((source) => source.id));
    setSourceHealthById((prev) => {
      let changed = false;
      const next: Record<string, SourceHealthRecord> = {};
      for (const [id, record] of Object.entries(prev)) {
        if (sourceIds.has(id)) {
          next[id] = record;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [sources]);

  useEffect(() => {
    if (!isAdmin || !canViewContent || !autoHealthCheckEnabled) return;

    const elapsed = Date.now() - lastHealthScanAtRef.current;
    const initialDelay =
      lastHealthScanAtRef.current === 0
        ? 15000
        : Math.max(10000, AUTO_HEALTH_CHECK_INTERVAL_MS - elapsed);

    const kickoffTimer = window.setTimeout(() => {
      void runSourceHealthScan('auto');
    }, initialDelay);

    const intervalId = window.setInterval(() => {
      void runSourceHealthScan('auto');
    }, AUTO_HEALTH_CHECK_INTERVAL_MS);

    return () => {
      window.clearTimeout(kickoffTimer);
      window.clearInterval(intervalId);
    };
  }, [isAdmin, canViewContent, autoHealthCheckEnabled, runSourceHealthScan]);

  const selectSource = useCallback(
    (id: string) => {
      triedInCycleRef.current = new Set([id]);
      if (isTvMode) {
        setFocusedSourceId(id);
      }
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
    [isMultiView, isTvMode],
  );

  const switchToSourceByStep = useCallback(
    (step: 1 | -1) => {
      const enabledInActiveCategory = visibleSources.filter((source) => source.enabled);
      if (enabledInActiveCategory.length === 0) {
        setPlayerState('failed');
        setPlayerMessage('Secili kategoride etkin kaynak yok.');
        return;
      }

      const currentIndex = enabledInActiveCategory.findIndex(
        (source) => source.id === activeSourceId,
      );
      const safeIndex = currentIndex >= 0 ? currentIndex : 0;
      const target =
        enabledInActiveCategory[
          (safeIndex + step + enabledInActiveCategory.length) % enabledInActiveCategory.length
        ];
      triedInCycleRef.current = new Set([target.id]);
      if (isTvMode) {
        setFocusedSourceId(target.id);
        setTvFocusArea('sources');
      }
      if (isMultiView) {
        setMultiViewSourceIds((prev) => {
          const next = [...prev];
          if (next.length === 0) {
            next.push(target.id);
          } else {
            next[0] = target.id;
          }
          return next;
        });
      }
      setActiveSourceId(target.id);
    },
    [activeSourceId, isMultiView, isTvMode, visibleSources],
  );

  const switchToNextSource = useCallback(() => {
    switchToSourceByStep(1);
  }, [switchToSourceByStep]);

  const switchToPreviousSource = useCallback(() => {
    switchToSourceByStep(-1);
  }, [switchToSourceByStep]);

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

  useEffect(() => {
    if (!isTvMode || !canViewContent) return;

    function focusLeftPanel() {
      openLeftPanel();
      if (tvNavigableSources.length > 0) {
        setTvFocusArea('sources');
      } else {
        setTvFocusArea('categories');
      }
    }

    function focusRightPanel() {
      setTvFocusArea('playerControls');
    }

    function moveArea(direction: 1 | -1) {
      const areas: TvFocusArea[] = ['categories', 'sources', 'playerControls'];
      const activeAreas = areas.filter((area) =>
        area !== 'sources' ? true : tvNavigableSources.length > 0,
      );
      const currentIndex = Math.max(activeAreas.indexOf(tvFocusArea), 0);
      const nextIndex = (currentIndex + direction + activeAreas.length) % activeAreas.length;
      setTvFocusArea(activeAreas[nextIndex]);
    }

    function activateTvControl(control: TvPlayerControl) {
      if (control === 'toggleAutoSwitch') {
        setAutoSwitch((prev) => !prev);
      }
      if (control === 'previousSource') {
        switchToPreviousSource();
      }
      if (control === 'nextSource') {
        switchToNextSource();
      }
      if (control === 'toggleFullscreen') {
        void toggleFullscreen();
      }
    }

    function seekVideoBy(seconds: number) {
      const video = videoRef.current;
      if (!video || playbackMode !== 'video') return false;

      const target = Math.max(0, video.currentTime + seconds);
      try {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          video.currentTime = Math.min(target, video.duration);
        } else {
          video.currentTime = target;
        }
        return true;
      } catch {
        return false;
      }
    }

    function handleTvKeyNavigation(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      if (
        tagName === 'input' ||
        tagName === 'textarea' ||
        tagName === 'select' ||
        target?.isContentEditable
      ) {
        return;
      }

      const isNextChannelKey =
        event.key === 'ChannelUp' || event.key === 'PageUp' || event.key === 'MediaTrackNext';
      const isPreviousChannelKey =
        event.key === 'ChannelDown' ||
        event.key === 'PageDown' ||
        event.key === 'MediaTrackPrevious';
      const isSeekForwardKey = event.key === 'MediaFastForward';
      const isSeekBackwardKey = event.key === 'MediaRewind';

      if (isNextChannelKey || isPreviousChannelKey) {
        event.preventDefault();
        if (tvNavigableSources.length > 0) {
          if (isNextChannelKey) {
            switchToNextSource();
          } else {
            switchToPreviousSource();
          }
          setTvFocusArea('sources');
        }
        return;
      }

      if (isSeekForwardKey || isSeekBackwardKey) {
        event.preventDefault();
        seekVideoBy(isSeekForwardKey ? 5 : -5);
        return;
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (tvFocusArea === 'playerControls') {
          setTvPlayerControlIndex((prev) => (prev + 1) % tvPlayerControls.length);
        } else if (tvFocusArea === 'categories') {
          setTvCategoryIndex((prev) => (prev + 1) % tvCategoryOptions.length);
        } else if (tvFocusArea === 'sources' && tvNavigableSources.length > 0) {
          const currentIndex = tvNavigableSources.findIndex(
            (source) => source.id === focusedSourceId,
          );
          const safeIndex = currentIndex >= 0 ? currentIndex : 0;
          const nextIndex = (safeIndex + 1) % tvNavigableSources.length;
          setFocusedSourceId(tvNavigableSources[nextIndex].id);
        } else {
          moveArea(1);
        }
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (tvFocusArea === 'playerControls') {
          setTvPlayerControlIndex(
            (prev) => (prev - 1 + tvPlayerControls.length) % tvPlayerControls.length,
          );
        } else if (tvFocusArea === 'categories') {
          setTvCategoryIndex(
            (prev) => (prev - 1 + tvCategoryOptions.length) % tvCategoryOptions.length,
          );
        } else if (tvFocusArea === 'sources' && tvNavigableSources.length > 0) {
          const currentIndex = tvNavigableSources.findIndex(
            (source) => source.id === focusedSourceId,
          );
          const safeIndex = currentIndex >= 0 ? currentIndex : 0;
          const previousIndex =
            (safeIndex - 1 + tvNavigableSources.length) % tvNavigableSources.length;
          setFocusedSourceId(tvNavigableSources[previousIndex].id);
        } else {
          moveArea(-1);
        }
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (tvFocusArea === 'playerControls' && seekVideoBy(5)) {
          return;
        }
        focusRightPanel();
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        if (tvFocusArea === 'playerControls' && seekVideoBy(-5)) {
          return;
        }
        focusLeftPanel();
      }

      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (tvFocusArea === 'categories') {
          const option = tvCategoryOptions[tvCategoryIndex];
          if (option) {
            setSelectedCategoryFilter(option.value);
          }
          return;
        }

        if (tvFocusArea === 'sources') {
          const currentIndex = tvNavigableSources.findIndex(
            (source) => source.id === focusedSourceId,
          );
          const safeIndex = currentIndex >= 0 ? currentIndex : 0;
          const targetSource = tvNavigableSources[safeIndex];
          if (targetSource) {
            selectSource(targetSource.id);
          }
          return;
        }

        const control = tvPlayerControls[tvPlayerControlIndex];
        if (control) {
          activateTvControl(control.key);
        }
      }
    }

    window.addEventListener('keydown', handleTvKeyNavigation);
    return () => window.removeEventListener('keydown', handleTvKeyNavigation);
  }, [
    isTvMode,
    canViewContent,
    tvNavigableSources,
    focusedSourceId,
    tvFocusArea,
    tvCategoryOptions,
    tvCategoryIndex,
    tvPlayerControls,
    tvPlayerControlIndex,
    playbackMode,
    openLeftPanel,
    selectSource,
    switchToNextSource,
    switchToPreviousSource,
    toggleFullscreen,
  ]);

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
    if (visibleSources.some((source) => source.id === activeSourceId)) return;

    const scopedList = visibleSources.length > 0 ? visibleSources : accessibleSources;
    const fallback = scopedList.find((source) => source.enabled) ?? scopedList[0];
    setActiveSourceId(fallback?.id ?? '');
    triedInCycleRef.current = new Set(fallback ? [fallback.id] : []);
  }, [visibleSources, accessibleSources, activeSourceId]);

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
      setPlayerMessage('Secili kaynak pasif. Baska bir kaynak secin.');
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
        'Yayin yuklenemedi veya iframe engellendi. Sonraki kaynaga gecebilirsiniz.',
      );
    }, 8000);

    return () => window.clearTimeout(timeoutId);
  }, [playerState, iframeKey, activeSource?.id, activeSource?.url, isMultiView]);

  useEffect(() => {
    if (isMultiView || playerState !== 'failed' || !autoSwitch || !activeSource) return;

    triedInCycleRef.current.add(activeSource.id);
    const enabled = visibleSources.filter((source) => source.enabled);
    const currentIndex = enabled.findIndex((source) => source.id === activeSource.id);
    if (currentIndex === -1) return;

    let nextSource: StreamSource | null = null;
    for (let i = 1; i <= enabled.length; i += 1) {
      const candidate = enabled[(currentIndex + i) % enabled.length];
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
  }, [playerState, autoSwitch, activeSource, visibleSources, isMultiView]);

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

  function handleBulkSourcesAdded(addedSources: StreamSource[]) {
    if (addedSources.length === 0) return;
    setSources((prev) => [...prev, ...addedSources]);
    setActiveSourceId(addedSources[0].id);
    triedInCycleRef.current = new Set([addedSources[0].id]);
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
    if (selectedCategoryFilter !== 'all') {
      setPlayerState('failed');
      setPlayerMessage('A-Z siralama icin once kategori filtresini "Tum kategoriler" yap.');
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
    <div className="min-h-screen bg-zinc-950 text-zinc-100 lg:h-screen lg:overflow-hidden">
      {!isTvMode && isLeftPanelAuto && !isLeftPanelOpen && (
        <div
          className="fixed left-0 top-0 z-40 hidden h-screen w-px bg-transparent lg:block"
          onMouseEnter={scheduleLeftPanelOpenFromEdge}
          onMouseLeave={clearLeftPanelOpenTimer}
          aria-hidden="true"
        />
      )}
      <main
        className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 lg:grid lg:h-full lg:gap-6 lg:space-y-0 lg:px-8 lg:py-6 lg:transition-[grid-template-columns] lg:duration-300"
        style={{
          gridTemplateColumns: isLeftPanelOpen
            ? 'minmax(340px,430px) minmax(0,1fr)'
            : '0px minmax(0,1fr)',
        }}
      >
        <aside
          className={`relative lg:h-full lg:overflow-hidden ${
            isLeftPanelOpen ? '' : 'pointer-events-none'
          }`}
          onMouseEnter={clearLeftPanelCloseTimer}
          onMouseLeave={scheduleLeftPanelClose}
        >
          <section
            className={`space-y-5 transition-all duration-300 lg:h-full lg:overflow-y-auto lg:pr-2 ${
              isLeftPanelOpen
                ? 'translate-x-0 opacity-100'
                : 'pointer-events-none -translate-x-3 opacity-0'
            }`}
          >
            <div>
              <p className="text-sm uppercase tracking-[0.22em] text-cyan-300">Yayin Merkezi</p>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight">
                Kaynak Yonetimi ve Hizli Gecis
              </h1>
              <p className="mt-2 text-sm text-zinc-400">
                {isViewerOnlyMode
                  ? 'Kategori secip kanallari ac, kumandadan hizli gecis yap.'
                  : 'Tum kaynaklarini tek panelden yonet. Bir kaynak acilmazsa tek tikla veya otomatik olarak digerine gec.'}
              </p>
              <p className="mt-2 text-xs text-zinc-500">
                Depolama:{' '}
                {storageMode === 'cloud'
                  ? 'Bulut (tum cihazlardan ortak liste)'
                  : 'Lokal (sadece bu cihaz)'}
              </p>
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
                onBulkSourcesAdded={handleBulkSourcesAdded}
                onStatusMessage={handleStatusMessage}
              />
            )}

            <SourceListPanel
              accessibleSourcesCount={accessibleSources.length}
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
              onToggleTvMode={() => {
                setIsTvMode((prev) => {
                  const next = !prev;
                  if (next) {
                    setShowSourceList(true);
                    setTvFocusArea('categories');
                  }
                  return next;
                });
              }}
              selectedCategoryFilter={selectedCategoryFilter}
              onSelectCategoryFilter={setSelectedCategoryFilter}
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
