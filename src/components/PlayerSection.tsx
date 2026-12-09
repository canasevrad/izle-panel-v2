import { MutableRefObject, RefObject, useCallback, useEffect, useRef, useState } from 'react';
import type {
  LeftPanelMode,
  MultiViewMode,
  PlayerLiveActionsHandle,
  PlayerLiveSummary,
  PlayerState,
  StreamSource,
  TvFocusArea,
  TvPlayerControl,
} from '../types/stream';
import { isEphemeralSourceId } from '../utils/instantLinkHelpers';
import {
  exitVideoPipIfActive,
  isPipSupported,
  isVideoInPip,
  toggleVideoPip,
} from '../utils/pipHelpers';
import {
  categoryLabel,
  detectAutoPlaybackMode,
  formatResolution,
  getPlayerModeOverride,
  getSourceVariantLabel,
  readDecodedFrameCount,
  setPlayerModeOverride,
  type PlayerModeOverride,
} from '../utils/streamHelpers';
import {
  attachStreamToVideo,
  EMPTY_LIVE_EDGE_STATE,
  EMPTY_QUALITY_STATE,
  getAutoCatchUpPreference,
  getPreferredQualityMode,
  setAutoCatchUpPreference,
  type AttachedStreamController,
  type AudioTrackOption,
  type LiveEdgeStateSnapshot,
  type QualitySelectionValue,
  type QualityStateSnapshot,
} from '../utils/streamPlayerEngine';
import type { TvPairingReceiverController } from '../hooks/useTvPairing';
import { MultiViewPlayerTile } from './MultiViewPlayerTile';
import { TvCodeReceiverCard } from './TvCodeReceiverCard';

type PlayerSectionProps = {
  activeSource: StreamSource | null;
  activeVariantIndex: number;
  activeVariantCount: number;
  onSelectVariant: (variantIndex: number) => void;
  playbackMode: 'iframe' | 'video';
  iframeKey: number;
  reloadNonce: number;
  seekLiveNonce: number;
  canViewContent: boolean;
  hasCloudConfigured: boolean;
  isAuthenticated: boolean;
  tvPairingReceiver: TvPairingReceiverController;
  isAdmin: boolean;
  isTvMode: boolean;
  tvFocusArea: TvFocusArea;
  tvPlayerControls: ReadonlyArray<{ key: TvPlayerControl; label: string }>;
  tvPlayerControlIndex: number;
  onTvSelectPlayerControl: (index: number) => void;
  leftPanelMode: LeftPanelMode;
  onChangeLeftPanelMode: (mode: LeftPanelMode) => void;
  multiViewMode: MultiViewMode;
  onChangeMultiViewMode: (mode: MultiViewMode) => void;
  multiViewSlotCount: number;
  multiViewSourceIds: string[];
  enabledVisibleSources: StreamSource[];
  onUpdateMultiViewSource: (slotIndex: number, sourceId: string) => void;
  autoOpenInNewTabOnFail: boolean;
  onToggleAutoOpenInNewTabOnFail: () => void;
  onToggleAutoSwitch: () => void;
  onCycleVariant: () => void;
  onReloadActiveSource: () => void;
  onSeekAllMultiViewLive: () => void;
  onPreviousSource: () => void;
  onNextSource: () => void;
  isOledStageMode: boolean;
  onToggleOledStageMode: () => void;
  onOpenChannelsFromStage: () => void;
  channelNumberOsd: string;
  canCastToTv: boolean;
  onCastActiveSourceToTv: () => void;
  onExitEphemeralSource: () => void;
  onToggleFullscreen: () => void;
  onOpenActiveSourceInNewTab: () => void;
  playerState: PlayerState;
  playerMessage: string;
  onStatusChange: (state: PlayerState, message: string) => void;
  onPlaybackReadyResetCycle: (sourceId: string) => void;
  playerLiveActionsRef: MutableRefObject<PlayerLiveActionsHandle | null>;
  onLiveSummaryChange: (summary: PlayerLiveSummary) => void;
  playerContainerRef: RefObject<HTMLDivElement | null>;
  videoRef: RefObject<HTMLVideoElement | null>;
  iframeRef: RefObject<HTMLIFrameElement | null>;
};

export function PlayerSection({
  activeSource,
  activeVariantIndex,
  activeVariantCount,
  onSelectVariant,
  playbackMode,
  iframeKey,
  reloadNonce,
  seekLiveNonce,
  canViewContent,
  hasCloudConfigured,
  isAuthenticated,
  tvPairingReceiver,
  isAdmin,
  isTvMode,
  tvFocusArea,
  tvPlayerControls,
  tvPlayerControlIndex,
  onTvSelectPlayerControl,
  leftPanelMode,
  onChangeLeftPanelMode,
  multiViewMode,
  onChangeMultiViewMode,
  multiViewSlotCount,
  multiViewSourceIds,
  enabledVisibleSources,
  onUpdateMultiViewSource,
  autoOpenInNewTabOnFail,
  onToggleAutoOpenInNewTabOnFail,
  onToggleAutoSwitch,
  onCycleVariant,
  onReloadActiveSource,
  onSeekAllMultiViewLive,
  onPreviousSource,
  onNextSource,
  isOledStageMode,
  onToggleOledStageMode,
  onOpenChannelsFromStage,
  channelNumberOsd,
  canCastToTv,
  onCastActiveSourceToTv,
  onExitEphemeralSource,
  onToggleFullscreen,
  onOpenActiveSourceInNewTab,
  playerState,
  playerMessage,
  onStatusChange,
  onPlaybackReadyResetCycle,
  playerLiveActionsRef,
  onLiveSummaryChange,
  playerContainerRef,
  videoRef,
  iframeRef,
}: PlayerSectionProps) {
  const [videoResolution, setVideoResolution] = useState('-');
  const [videoFps, setVideoFps] = useState('-');
  const [engineLabel, setEngineLabel] = useState('');
  const [modeOverride, setModeOverride] = useState<PlayerModeOverride>('auto');
  const [audioTracks, setAudioTracks] = useState<AudioTrackOption[]>([]);
  const [activeAudioTrack, setActiveAudioTrack] = useState(-1);
  const [qualityState, setQualityState] = useState<QualityStateSnapshot>(EMPTY_QUALITY_STATE);
  const [liveEdgeState, setLiveEdgeState] = useState<LiveEdgeStateSnapshot>(EMPTY_LIVE_EDGE_STATE);
  const [autoCatchUpEnabled, setAutoCatchUpEnabled] = useState<boolean>(() =>
    getAutoCatchUpPreference(),
  );
  const [activeAudioSlot, setActiveAudioSlot] = useState<number | null>(0);
  const [localIframeRevision, setLocalIframeRevision] = useState(0);
  const [isPipActive, setIsPipActive] = useState(false);
  const [actionNotice, setActionNotice] = useState('');
  const [recoveryNotice, setRecoveryNotice] = useState('');
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [isAutoplayMuted, setIsAutoplayMuted] = useState(false);
  const [isStageUiVisible, setIsStageUiVisible] = useState(true);

  const streamControllerRef = useRef<AttachedStreamController | null>(null);
  const autoCatchUpRef = useRef(autoCatchUpEnabled);
  autoCatchUpRef.current = autoCatchUpEnabled;
  const lastLiveSummaryRef = useRef<PlayerLiveSummary>({
    isLive: false,
    isBehind: false,
    autoCatchUp: autoCatchUpEnabled,
  });
  const autoPlayAttemptKeyRef = useRef('');
  const actionNoticeTimerRef = useRef<number | null>(null);
  const recoveryClearTimerRef = useRef<number | null>(null);
  const stageIdleTimerRef = useRef<number | null>(null);

  const wakeStageUi = useCallback(() => {
    setIsStageUiVisible(true);
    if (stageIdleTimerRef.current !== null) {
      window.clearTimeout(stageIdleTimerRef.current);
      stageIdleTimerRef.current = null;
    }
    if (!isOledStageMode) return;
    stageIdleTimerRef.current = window.setTimeout(() => {
      setIsStageUiVisible(false);
      stageIdleTimerRef.current = null;
    }, 4000);
  }, [isOledStageMode]);

  useEffect(() => {
    if (!isOledStageMode) {
      setIsStageUiVisible(true);
      if (stageIdleTimerRef.current !== null) {
        window.clearTimeout(stageIdleTimerRef.current);
        stageIdleTimerRef.current = null;
      }
      return;
    }

    wakeStageUi();

    const handleActivity = () => {
      wakeStageUi();
    };

    window.addEventListener('mousemove', handleActivity, { passive: true });
    window.addEventListener('mousedown', handleActivity, { passive: true });
    window.addEventListener('keydown', handleActivity);
    window.addEventListener('wheel', handleActivity, { passive: true });
    window.addEventListener('touchstart', handleActivity, { passive: true });

    return () => {
      window.removeEventListener('mousemove', handleActivity);
      window.removeEventListener('mousedown', handleActivity);
      window.removeEventListener('keydown', handleActivity);
      window.removeEventListener('wheel', handleActivity);
      window.removeEventListener('touchstart', handleActivity);
      if (stageIdleTimerRef.current !== null) {
        window.clearTimeout(stageIdleTimerRef.current);
        stageIdleTimerRef.current = null;
      }
    };
  }, [isOledStageMode, wakeStageUi]);

  const isMultiView = multiViewMode !== 'single';

  const showActionNotice = useCallback((text: string) => {
    if (actionNoticeTimerRef.current !== null) {
      window.clearTimeout(actionNoticeTimerRef.current);
    }
    setActionNotice(text);
    actionNoticeTimerRef.current = window.setTimeout(() => {
      setActionNotice('');
      actionNoticeTimerRef.current = null;
    }, 3800);
  }, []);

  const clearRecoveryTimer = useCallback(() => {
    if (recoveryClearTimerRef.current !== null) {
      window.clearTimeout(recoveryClearTimerRef.current);
      recoveryClearTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (actionNoticeTimerRef.current !== null) {
        window.clearTimeout(actionNoticeTimerRef.current);
      }
      clearRecoveryTimer();
    };
  }, [clearRecoveryTimer]);

  useEffect(() => {
    if (!activeSource) {
      setModeOverride('auto');
      return;
    }
    setModeOverride(getPlayerModeOverride(activeSource.url));
  }, [activeSource?.id, activeSource?.url, reloadNonce]);

  useEffect(() => {
    if (activeAudioSlot !== null && activeAudioSlot >= multiViewSlotCount) {
      setActiveAudioSlot(0);
    }
  }, [activeAudioSlot, multiViewSlotCount]);

  const effectivePlaybackMode: 'video' | 'iframe' = !activeSource
    ? playbackMode
    : modeOverride === 'auto'
    ? detectAutoPlaybackMode(activeSource.url)
    : modeOverride;

  const browserSupportsPip = isPipSupported(videoRef.current);
  const canTogglePip =
    !isMultiView &&
    canViewContent &&
    Boolean(activeSource?.enabled) &&
    effectivePlaybackMode === 'video' &&
    browserSupportsPip;

  const hasMultipleQualities =
    !isMultiView && effectivePlaybackMode === 'video' && qualityState.levels.length > 1;

  const hasMultipleVariants =
    !isMultiView && Boolean(activeSource?.enabled) && activeVariantCount > 1;

  useEffect(() => {
    autoPlayAttemptKeyRef.current = '';
    setAudioTracks([]);
    setActiveAudioTrack(-1);
    setQualityState({
      ...EMPTY_QUALITY_STATE,
      selection: getPreferredQualityMode(),
    });
    setLiveEdgeState(EMPTY_LIVE_EDGE_STATE);
    setEngineLabel('');
    setIsAutoplayMuted(false);
    setIsReconnecting(false);
    setRecoveryNotice('');
    clearRecoveryTimer();
  }, [activeSource?.id, activeSource?.url, effectivePlaybackMode, reloadNonce, clearRecoveryTimer]);

  useEffect(() => {
    return () => {
      streamControllerRef.current?.destroy();
      streamControllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (
      isMultiView ||
      !canViewContent ||
      !activeSource?.enabled ||
      effectivePlaybackMode !== 'video'
    ) {
      setIsPipActive(false);
      return;
    }

    const video = videoRef.current;
    if (!video) {
      setIsPipActive(false);
      return;
    }

    const syncPipState = () => {
      setIsPipActive(isVideoInPip(video));
    };

    syncPipState();
    video.addEventListener('enterpictureinpicture', syncPipState);
    video.addEventListener('leavepictureinpicture', syncPipState);
    video.addEventListener('webkitpresentationmodechanged', syncPipState as EventListener);

    return () => {
      video.removeEventListener('enterpictureinpicture', syncPipState);
      video.removeEventListener('leavepictureinpicture', syncPipState);
      video.removeEventListener('webkitpresentationmodechanged', syncPipState as EventListener);
      void exitVideoPipIfActive(video);
    };
  }, [isMultiView, canViewContent, activeSource?.enabled, effectivePlaybackMode, videoRef]);

  useEffect(() => {
    if (
      isMultiView ||
      !canViewContent ||
      !activeSource?.enabled ||
      effectivePlaybackMode !== 'video' ||
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator)
    ) {
      return;
    }

    const session = navigator.mediaSession;
    if (typeof MediaMetadata !== 'undefined') {
      session.metadata = new MediaMetadata({
        title:
          activeVariantCount > 1
            ? `${activeSource.name} (${getSourceVariantLabel(activeVariantIndex)})`
            : activeSource.name,
        artist: 'İzle Panel',
        album: categoryLabel(activeSource.category),
      });
    }

    try {
      session.setActionHandler('previoustrack', () => {
        onPreviousSource();
      });
      session.setActionHandler('nexttrack', () => {
        onNextSource();
      });
    } catch {
      // Ignore unsupported MediaSession actions on older browsers.
    }

    return () => {
      try {
        session.setActionHandler('previoustrack', null);
        session.setActionHandler('nexttrack', null);
      } catch {
        // Ignore cleanup errors.
      }
    };
  }, [
    isMultiView,
    canViewContent,
    activeSource?.id,
    activeSource?.name,
    activeSource?.category,
    activeSource?.enabled,
    activeVariantCount,
    activeVariantIndex,
    effectivePlaybackMode,
    onPreviousSource,
    onNextSource,
  ]);

  const handleTogglePip = useCallback(async () => {
    if (!canTogglePip) return;
    const result = await toggleVideoPip(videoRef.current);
    setIsPipActive(result.active);
    showActionNotice(result.message);
  }, [canTogglePip, videoRef, showActionNotice]);

  const handleSeekToLive = useCallback((): { ok: boolean; message: string } => {
    if (!canViewContent) {
      return { ok: false, message: 'Giris yapilmamis.' };
    }

    if (isMultiView) {
      onSeekAllMultiViewLive();
      const msg = '🔴 Acik pencereler canli uca sarildi.';
      showActionNotice(msg);
      return { ok: true, message: msg };
    }

    if (!activeSource || !activeSource.enabled) {
      return { ok: false, message: 'Aktif kaynak yok.' };
    }

    if (effectivePlaybackMode !== 'video') {
      onReloadActiveSource();
      const msg = '🔴 Iframe yayini canli uca yenilendi.';
      showActionNotice(msg);
      return { ok: true, message: msg };
    }

    const controller = streamControllerRef.current;
    if (!controller) {
      return { ok: false, message: 'Oynatici henuz hazir degil.' };
    }

    const res = controller.seekToLive();
    showActionNotice(res.message);
    return { ok: res.ok, message: res.message };
  }, [
    activeSource,
    canViewContent,
    effectivePlaybackMode,
    isMultiView,
    onReloadActiveSource,
    onSeekAllMultiViewLive,
    showActionNotice,
  ]);

  const handleToggleAutoCatchUp = useCallback((): { enabled: boolean; message: string } => {
    const next = !autoCatchUpRef.current;
    autoCatchUpRef.current = next;
    setAutoCatchUpEnabled(next);
    setAutoCatchUpPreference(next);
    streamControllerRef.current?.setAutoCatchUp(next);
    const msg = next
      ? '⚡ Gecikme yakalayici acildi: Geride kalinca 1.04x hizla canli ucu otomatik yakalar.'
      : 'Gecikme yakalayici kapatildi.';
    showActionNotice(msg);
    return { enabled: next, message: next ? '⚡ Oto Yakala acildi (1.04x)' : 'Oto Yakala kapatildi' };
  }, [showActionNotice]);

  useEffect(() => {
    playerLiveActionsRef.current = {
      seekToLive: handleSeekToLive,
      toggleAutoCatchUp: handleToggleAutoCatchUp,
    };
    return () => {
      playerLiveActionsRef.current = null;
    };
  }, [handleSeekToLive, handleToggleAutoCatchUp, playerLiveActionsRef]);

  useEffect(() => {
    const effectiveIsLive =
      !isMultiView &&
      canViewContent &&
      Boolean(activeSource?.enabled) &&
      effectivePlaybackMode === 'video' &&
      liveEdgeState.isLive;
    const effectiveIsBehind =
      effectiveIsLive && !liveEdgeState.isAtLiveEdge && liveEdgeState.behindSeconds >= 5;

    const prev = lastLiveSummaryRef.current;
    if (
      prev.isLive === effectiveIsLive &&
      prev.isBehind === effectiveIsBehind &&
      prev.autoCatchUp === autoCatchUpEnabled
    ) {
      return;
    }

    const nextSummary: PlayerLiveSummary = {
      isLive: effectiveIsLive,
      isBehind: effectiveIsBehind,
      autoCatchUp: autoCatchUpEnabled,
    };
    lastLiveSummaryRef.current = nextSummary;
    onLiveSummaryChange(nextSummary);
  }, [
    isMultiView,
    canViewContent,
    activeSource?.enabled,
    effectivePlaybackMode,
    liveEdgeState.isLive,
    liveEdgeState.isAtLiveEdge,
    liveEdgeState.behindSeconds,
    autoCatchUpEnabled,
    onLiveSummaryChange,
  ]);

  const applyQualitySelection = useCallback(
    (nextSelection: QualitySelectionValue) => {
      streamControllerRef.current?.setQualitySelection(nextSelection);

      if (nextSelection === 'auto') {
        showActionNotice('Kalite: Otomatik (uyarlanabilir) moda alindi.');
        return;
      }

      if (nextSelection === 'highest') {
        const topLabel = qualityState.levels[0]?.shortLabel;
        showActionNotice(
          topLabel
            ? `Kalite: Hep En Yuksek (${topLabel}) olarak ayarlandi. Tum HLS kanallarinda en yuksek cozunurluk secilir.`
            : 'Kalite: Hep En Yuksek olarak ayarlandi.',
        );
        return;
      }

      const chosen = qualityState.levels.find((item) => item.index === nextSelection);
      if (chosen) {
        showActionNotice(`Kalite: ${chosen.label} olarak kilitlendi.`);
      }
    },
    [qualityState.levels, showActionNotice],
  );

  useEffect(() => {
    if (!canViewContent) return;

    function handlePlayerShortcuts(event: KeyboardEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;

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

      if ((event.key === 'p' || event.key === 'P') && canTogglePip) {
        event.preventDefault();
        void handleTogglePip();
        return;
      }

      if ((event.key === 'r' || event.key === 'R') && (isMultiView || activeSource?.enabled)) {
        event.preventDefault();
        onReloadActiveSource();
        return;
      }

      if ((event.key === 'l' || event.key === 'L') && (isMultiView || activeSource?.enabled)) {
        event.preventDefault();
        handleSeekToLive();
        return;
      }

      if ((event.key === 'y' || event.key === 'Y') && hasMultipleVariants) {
        event.preventDefault();
        const nextIdx = (activeVariantIndex + 1) % activeVariantCount;
        onSelectVariant(nextIdx);
        showActionNotice(`Alternatif gecis: ${getSourceVariantLabel(nextIdx)} aciliyor...`);
        return;
      }

      if ((event.key === 'f' || event.key === 'F') && !isMultiView && activeSource?.enabled) {
        event.preventDefault();
        onToggleOledStageMode();
        return;
      }

      if (
        (event.key === 'm' || event.key === 'M') &&
        !isMultiView &&
        effectivePlaybackMode === 'video' &&
        videoRef.current
      ) {
        event.preventDefault();
        const video = videoRef.current;
        const nextMuted = !video.muted;
        video.muted = nextMuted;
        if (!nextMuted && video.volume === 0) {
          video.volume = 1;
        }
        setIsAutoplayMuted(false);
        showActionNotice(nextMuted ? 'Ses kapatildi (M).' : 'Ses acildi (M).');
        return;
      }

      if ((event.key === 'q' || event.key === 'Q') && hasMultipleQualities) {
        event.preventDefault();
        const cycleOrder: QualitySelectionValue[] = [
          'auto',
          'highest',
          ...qualityState.levels.map((lvl) => lvl.index),
        ];
        const currentPos = cycleOrder.indexOf(qualityState.selection);
        const nextPos = (currentPos + 1) % cycleOrder.length;
        applyQualitySelection(cycleOrder[nextPos]);
      }
    }

    window.addEventListener('keydown', handlePlayerShortcuts);
    return () => window.removeEventListener('keydown', handlePlayerShortcuts);
  }, [
    canViewContent,
    canTogglePip,
    handleTogglePip,
    isMultiView,
    activeSource?.enabled,
    onReloadActiveSource,
    handleSeekToLive,
    hasMultipleVariants,
    activeVariantIndex,
    activeVariantCount,
    onSelectVariant,
    showActionNotice,
    hasMultipleQualities,
    qualityState.levels,
    qualityState.selection,
    applyQualitySelection,
    onToggleOledStageMode,
    effectivePlaybackMode,
    videoRef,
  ]);

  useEffect(() => {
    if (
      isMultiView ||
      !activeSource ||
      !canViewContent ||
      !activeSource.enabled ||
      effectivePlaybackMode !== 'video'
    ) {
      streamControllerRef.current?.destroy();
      streamControllerRef.current = null;
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    if (window.location.protocol === 'https:' && activeSource.url.startsWith('http://')) {
      onStatusChange(
        'failed',
        'HTTPS sitede HTTP medya (.ts/.m3u8) tarayici tarafindan engellenir. HTTPS link deneyin veya Yeni Sekmede Ac butonunu kullanin.',
      );
      return;
    }

    const controller = attachStreamToVideo(
      video,
      activeSource.url,
      {
        onFatalError: (message) => {
          clearRecoveryTimer();
          setIsReconnecting(false);
          setRecoveryNotice('');
          onStatusChange('failed', message);
        },
        onAudioTracksChange: (tracks, currentIndex) => {
          setAudioTracks(tracks);
          setActiveAudioTrack(currentIndex);
        },
        onQualityLevelsChange: (nextQuality) => {
          setQualityState(nextQuality);
        },
        onLiveEdgeStateChange: (nextLive) => {
          setLiveEdgeState(nextLive);
        },
        onEngineResolved: (resolved) => {
          setEngineLabel(resolved);
        },
      onReconnecting: (attempt, maxAttempts, reason) => {
        clearRecoveryTimer();
        setIsReconnecting(true);
        setRecoveryNotice(`${reason} (${attempt}/${maxAttempts})...`);
      },
      onReconnected: () => {
        clearRecoveryTimer();
        setIsReconnecting(false);
        setRecoveryNotice('Yayin baglantisi otomatik kurtarildi.');
        onStatusChange('ready', 'Yayin aktif.');
        onPlaybackReadyResetCycle(activeSource.id);
        recoveryClearTimerRef.current = window.setTimeout(() => {
          setRecoveryNotice('');
          recoveryClearTimerRef.current = null;
        }, 3500);
      },
      },
      {
        initialAutoCatchUp: autoCatchUpRef.current,
      },
    );
    streamControllerRef.current = controller;

    return () => {
      controller.destroy();
      if (streamControllerRef.current === controller) {
        streamControllerRef.current = null;
      }
    };
  }, [
    activeSource?.id,
    activeSource?.url,
    activeSource?.enabled,
    canViewContent,
    effectivePlaybackMode,
    reloadNonce,
    isMultiView,
    videoRef,
    onStatusChange,
    onPlaybackReadyResetCycle,
    clearRecoveryTimer,
  ]);

  useEffect(() => {
    if (isMultiView || !activeSource) {
      setVideoResolution('-');
      setVideoFps('-');
      return;
    }

    if (effectivePlaybackMode !== 'video') {
      setVideoResolution('Iframe kaynagi');
      setVideoFps('Olcum yok');
      return;
    }

    if (!canViewContent || !activeSource.enabled) {
      setVideoResolution('-');
      setVideoFps('-');
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    let lastFrameCount = readDecodedFrameCount(video);
    let lastFrameTimestamp = performance.now();

    const updateResolution = () => {
      setVideoResolution(formatResolution(video.videoWidth, video.videoHeight));
    };

    const sampleFps = () => {
      if (isOledStageMode && !isStageUiVisible) return;
      if (video.paused || video.ended) {
        setVideoFps('-');
        return;
      }
      const now = performance.now();
      const currentFrames = readDecodedFrameCount(video);
      if (currentFrames !== null && lastFrameCount !== null) {
        const elapsed = now - lastFrameTimestamp;
        if (elapsed >= 500) {
          const deltaFrames = currentFrames - lastFrameCount;
          const fps = deltaFrames / (elapsed / 1000);
          setVideoFps(Number.isFinite(fps) && fps >= 0 ? `${fps.toFixed(1)} FPS` : '-');
          lastFrameCount = currentFrames;
          lastFrameTimestamp = now;
        }
      } else {
        setVideoFps('Tarayici olcemiyor');
      }
    };

    const onLoadedMetadata = () => {
      updateResolution();
    };

    const onPlaying = () => {
      updateResolution();
      lastFrameCount = readDecodedFrameCount(video);
      lastFrameTimestamp = performance.now();
    };

    const onEndedOrPause = () => {
      setVideoFps('-');
    };

    const onVolumeSync = () => {
      if (!video.muted && video.volume > 0) {
        setIsAutoplayMuted(false);
      }
    };

    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('resize', onLoadedMetadata);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('pause', onEndedOrPause);
    video.addEventListener('ended', onEndedOrPause);
    video.addEventListener('volumechange', onVolumeSync);

    updateResolution();
    const intervalId = window.setInterval(sampleFps, 2000);

    return () => {
      window.clearInterval(intervalId);
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('resize', onLoadedMetadata);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('pause', onEndedOrPause);
      video.removeEventListener('ended', onEndedOrPause);
      video.removeEventListener('volumechange', onVolumeSync);
    };
  }, [
    effectivePlaybackMode,
    activeSource,
    canViewContent,
    isMultiView,
    isOledStageMode,
    isStageUiVisible,
    videoRef,
  ]);

  function handleChangePlayerModeOverride(nextMode: PlayerModeOverride) {
    if (!activeSource) return;
    setPlayerModeOverride(activeSource.url, nextMode);
    setModeOverride(nextMode);
    setLocalIframeRevision((prev) => prev + 1);
    onStatusChange(
      'loading',
      nextMode === 'iframe'
        ? `${activeSource.name} iframe modunda yeniden aciliyor...`
        : nextMode === 'video'
        ? `${activeSource.name} dahili oynaticida (HLS/MPEG-TS) yeniden aciliyor...`
        : `${activeSource.name} otomatik algilama ile aciliyor...`,
    );
  }

  function handleQualitySelectChange(rawValue: string) {
    const parsed: QualitySelectionValue =
      rawValue === 'auto' || rawValue === 'highest' ? rawValue : Number(rawValue);
    applyQualitySelection(parsed);
  }

  function handleSelectMultiViewAudio(slotIndex: number) {
    setActiveAudioSlot((prev) => (prev === slotIndex ? null : slotIndex));
  }

  function onIframeLoaded() {
    onStatusChange('ready', 'Yayin aktif. Kaynak engellenirse sonraki kaynaga gecebilirsiniz.');
    if (activeSource) {
      onPlaybackReadyResetCycle(activeSource.id);
    }
  }

  function onIframeError() {
    onStatusChange('failed', 'Bu kaynak iframe acmiyor olabilir. Sonraki kaynaga gecin.');
  }

  function onVideoCanPlay() {
    const video = videoRef.current;
    if (!video || !activeSource) return;

    const attemptKey = `${activeSource.id}:${activeSource.url}:${effectivePlaybackMode}:${reloadNonce}`;
    if (autoPlayAttemptKeyRef.current === attemptKey) {
      if (video.paused) {
        void video.play().catch(() => {
          video.muted = true;
          void video.play().catch(() => undefined);
        });
      }
      onStatusChange('ready', 'Yayin aktif.');
      return;
    }

    autoPlayAttemptKeyRef.current = attemptKey;

    const tryAutoPlay = async () => {
      try {
        video.muted = false;
        await video.play();
        setIsAutoplayMuted(false);
        onStatusChange(
          'ready',
          'Yayin otomatik baslatildi. Takilma olursa Yayini Yenile (R) veya yedek link deneyin.',
        );
        onPlaybackReadyResetCycle(activeSource.id);
        return;
      } catch {
        try {
          video.muted = true;
          await video.play();
          setIsAutoplayMuted(true);
          onStatusChange(
            'ready',
            'Tarayici sesli baslatmayi kisitladi. Ekrandaki "Sesi Acmak Icin Tiklayin" butonuna basabilirsiniz.',
          );
          onPlaybackReadyResetCycle(activeSource.id);
          return;
        } catch {
          onStatusChange(
            'failed',
            'Tarayici otomatik oynatmayi engelledi. Oynat tusuna basin veya Yayini Yenile deneyin.',
          );
        }
      }
    };

    void tryAutoPlay();
  }

  function onVideoError() {
    const controller = streamControllerRef.current;
    if (controller?.isFallbackPending() || controller?.isRecovering()) {
      return;
    }
    onStatusChange(
      'failed',
      'Bu medya baglantisi oynatilmadi. Yayini Yenile butonunu, Oynatici modunu veya yedek linki deneyin.',
    );
  }

  function handleUnmuteOverlayClick() {
    const video = videoRef.current;
    if (!video) return;
    video.muted = false;
    if (video.volume === 0) {
      video.volume = 1;
    }
    setIsAutoplayMuted(false);
    void video.play().catch(() => undefined);
    onStatusChange('ready', 'Yayin aktif.');
  }

  const nextVariantIndex =
    activeVariantCount > 1 ? (activeVariantIndex + 1) % activeVariantCount : 0;

  const shouldHideStageChrome =
    isOledStageMode && !isStageUiVisible && playerState !== 'failed';

  return (
    <section
      className={
        isOledStageMode
          ? `fixed inset-0 z-50 flex flex-col bg-black ${
              shouldHideStageChrome ? 'oled-hide-cursor' : ''
            }`
          : 'space-y-4 lg:h-full lg:min-h-0'
      }
    >
      <div
        className={
          isOledStageMode
            ? 'relative flex h-full w-full min-h-0 flex-col overflow-hidden bg-black'
            : `overflow-hidden rounded-xl border lg:flex lg:h-full lg:min-h-0 lg:flex-col ${
                isTvMode ? 'border-zinc-900 bg-black' : 'border-zinc-800 bg-zinc-950/90'
              }`
        }
      >
        {isOledStageMode && shouldHideStageChrome && (
          <div
            className="absolute inset-x-0 top-0 z-30 h-7 bg-transparent"
            onMouseEnter={wakeStageUi}
            onClick={wakeStageUi}
            aria-hidden="true"
          />
        )}

        <div
          onMouseMove={isOledStageMode ? wakeStageUi : undefined}
          className={
            isOledStageMode
              ? `absolute inset-x-0 top-0 z-30 flex flex-wrap items-center gap-2.5 border-b border-zinc-800/60 bg-black/85 px-5 py-3 backdrop-blur-sm transition-opacity duration-300 ${
                  shouldHideStageChrome ? 'pointer-events-none opacity-0' : 'opacity-100'
                }`
              : 'flex shrink-0 flex-wrap items-center gap-2.5 border-b border-zinc-800 px-4 py-2.5'
          }
        >
          {isOledStageMode && (
            <button
              type="button"
              onClick={onOpenChannelsFromStage}
              className="rounded-md border border-cyan-400/60 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-100 transition hover:border-cyan-300 hover:bg-cyan-500/25"
              title="Kanal listesini ac (Kumanda Sari Tus)"
            >
              ☰ Kanallar
            </button>
          )}
          <p className={isTvMode ? 'text-base text-zinc-200' : 'text-sm text-zinc-300'}>
            Aktif Kaynak:{' '}
            <span className="font-semibold text-white">{activeSource?.name ?? 'Secilmedi'}</span>
          </p>

          {!isMultiView && activeSource && isEphemeralSourceId(activeSource.id) && (
            <div className="flex items-center gap-1.5">
              <span className="rounded border border-amber-400/50 bg-amber-400/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
                ⚡ Anlik Link (Kaydedilmedi)
              </span>
              <button
                type="button"
                onClick={onExitEphemeralSource}
                className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-200 transition hover:border-amber-400 hover:text-amber-200"
                title="Anlik yayini kapatip kayitli kanala don (Kisayol: 0 / Zap)"
              >
                ✕ Kapat
              </button>
            </div>
          )}

          {!isMultiView && canViewContent && activeSource && activeVariantCount > 1 && (
            <div
              className="flex flex-wrap items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/5 px-2 py-1"
              title="Alternatif (Yedek) yayin linkleri arasinda gecis yap (Kisayol: Y)"
            >
              <span className="mr-0.5 text-[11px] text-amber-200/90">Link:</span>
              {activeVariantCount <= 5 ? (
                Array.from({ length: activeVariantCount }).map((_, vIdx) => {
                  const selected = activeVariantIndex === vIdx;
                  return (
                    <button
                      key={`top-var-${vIdx}`}
                      type="button"
                      onClick={() => onSelectVariant(vIdx)}
                      className={`rounded px-2 py-0.5 text-xs font-medium transition ${
                        selected
                          ? 'bg-amber-400 text-zinc-950'
                          : 'text-amber-100 hover:bg-zinc-800'
                      }`}
                    >
                      {getSourceVariantLabel(vIdx)}
                    </button>
                  );
                })
              ) : (
                <select
                  value={activeVariantIndex}
                  onChange={(event) => onSelectVariant(Number(event.target.value))}
                  className="rounded border border-amber-500/40 bg-zinc-950 px-2 py-0.5 text-xs text-amber-100"
                >
                  {Array.from({ length: activeVariantCount }).map((_, vIdx) => (
                    <option key={`top-var-opt-${vIdx}`} value={vIdx}>
                      {getSourceVariantLabel(vIdx)}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {!isMultiView &&
            canViewContent &&
            activeSource?.enabled &&
            effectivePlaybackMode === 'video' &&
            liveEdgeState.isLive && (
              <div className="flex items-center gap-1 rounded-md border border-zinc-800 bg-black/80 p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    handleSeekToLive();
                  }}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-semibold transition ${
                    liveEdgeState.isAtLiveEdge
                      ? 'border border-red-500/45 bg-red-500/15 text-red-100 hover:border-red-400 hover:bg-red-500/25'
                      : liveEdgeState.isCatchingUp
                      ? 'border border-amber-400/80 bg-amber-500/20 text-amber-100 hover:bg-amber-400 hover:text-zinc-950'
                      : 'border border-amber-300 bg-amber-400 text-zinc-950 hover:bg-amber-300'
                  }`}
                  title={
                    liveEdgeState.isAtLiveEdge
                      ? 'Yayin en guncel canli saniyede (Kisayol: L)'
                      : `Canli yayinin ${Math.max(
                          1,
                          Math.round(liveEdgeState.behindSeconds),
                        )} sn gerisindesiniz — En uç canli saniyeye sicramak icin tiklayin (Kisayol: L)`
                  }
                >
                  {liveEdgeState.isAtLiveEdge ? (
                    <>
                      <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
                      <span>CANLI</span>
                    </>
                  ) : (
                    <span>
                      {liveEdgeState.isCatchingUp ? '⚡' : '⏪'} -
                      {Math.max(1, Math.round(liveEdgeState.behindSeconds))} sn • Canliya Sar
                      {liveEdgeState.isCatchingUp ? ' (1.04x)' : ''}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    handleToggleAutoCatchUp();
                  }}
                  className={`rounded px-2 py-1 text-[11px] font-medium transition ${
                    autoCatchUpEnabled
                      ? 'text-emerald-300 hover:bg-zinc-900'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                  }`}
                  title="Gecikme Yakalayici: Yayin anlik takilma sonrasi geride kaldiginda sesi bozmadan 1.04x hizla canli ucu otomatik yakalar (30 sn ustu farkta aninda canliya sicrar)"
                >
                  Oto Yakala: {autoCatchUpEnabled ? 'Acik' : 'Kapali'}
                </button>
              </div>
            )}

          <p className="text-xs text-zinc-500">
            Mod:{' '}
            {effectivePlaybackMode === 'video'
              ? engineLabel
                ? `Dahili (${engineLabel})`
                : 'Dahili Oynatici'
              : 'Iframe'}
          </p>
          {!isMultiView && (
            <>
              <p className="text-xs text-zinc-500">Cozunurluk: {videoResolution}</p>
              <p className="text-xs text-zinc-500">FPS: {videoFps}</p>
            </>
          )}

          {!isMultiView && activeSource && canViewContent && (
            <div className="flex items-center gap-1.5 text-xs text-zinc-400">
              <span>Oynatici:</span>
              <select
                value={modeOverride}
                onChange={(event) =>
                  handleChangePlayerModeOverride(event.target.value as PlayerModeOverride)
                }
                className="rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-200"
                title="Uzantisiz IPTV linkleri veya ozel siteler icin oynatici modunu secin"
              >
                <option value="auto">Otomatik</option>
                <option value="video">Video (HLS / .ts)</option>
                <option value="iframe">Web Iframe</option>
              </select>
            </div>
          )}

          {!isMultiView && activeSource && canViewContent && effectivePlaybackMode === 'video' && (
            <div className="flex items-center gap-1.5 text-xs text-zinc-400">
              <span>Kalite:</span>
              {qualityState.levels.length > 1 ? (
                <select
                  value={String(qualityState.selection)}
                  onChange={(event) => handleQualitySelectChange(event.target.value)}
                  className="rounded border border-cyan-500/50 bg-zinc-950 px-2 py-1 text-xs text-cyan-100"
                  title="HLS yayin cozunurlugunu secin (Kisayol: Q)"
                >
                  <option value="auto">
                    {qualityState.selection === 'auto' && qualityState.playingShortLabel
                      ? `Otomatik (${qualityState.playingShortLabel})`
                      : 'Otomatik'}
                  </option>
                  <option value="highest">
                    {qualityState.levels[0]?.shortLabel
                      ? `Hep En Yuksek (${qualityState.levels[0].shortLabel})`
                      : 'Hep En Yuksek'}
                  </option>
                  {qualityState.levels.map((lvl) => (
                    <option key={lvl.index} value={String(lvl.index)}>
                      {lvl.label}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  value="fixed"
                  disabled
                  className="cursor-not-allowed rounded border border-zinc-800 bg-zinc-950/70 px-2 py-1 text-xs text-zinc-400"
                  title="Bu yayin kaynagi tek bir sabit cozunurluk sunuyor. Coklu kalite (1080p / 720p / 480p) iceren HLS yayinlarinda liste otomatik aktiflesir."
                >
                  <option value="fixed">
                    {videoResolution !== '-' && videoResolution !== 'Iframe kaynagi'
                      ? `Sabit (${videoResolution})`
                      : 'Tek Kalite'}
                  </option>
                </select>
              )}
            </div>
          )}

          {!isMultiView && effectivePlaybackMode === 'video' && audioTracks.length > 1 && (
            <div className="flex items-center gap-1.5 text-xs text-zinc-400">
              <span>Ses Dili:</span>
              <select
                value={activeAudioTrack}
                onChange={(event) => {
                  const idx = Number(event.target.value);
                  setActiveAudioTrack(idx);
                  streamControllerRef.current?.setAudioTrack(idx);
                }}
                className="rounded border border-cyan-500/50 bg-zinc-950 px-2 py-1 text-xs text-cyan-100"
              >
                {audioTracks.map((track) => (
                  <option key={track.index} value={track.index}>
                    {track.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {isMultiView && canViewContent && (
            <div className="flex flex-wrap items-center gap-1 rounded-md border border-zinc-700 px-2 py-1 text-xs">
              <span className="mr-1 text-zinc-400">Ses:</span>
              {Array.from({ length: multiViewSlotCount }).map((_, idx) => (
                <button
                  key={`audio-btn-${idx}`}
                  type="button"
                  onClick={() => handleSelectMultiViewAudio(idx)}
                  className={`rounded px-2 py-0.5 text-xs font-medium transition ${
                    activeAudioSlot === idx
                      ? 'bg-emerald-500 text-zinc-950'
                      : 'text-zinc-300 hover:bg-zinc-800'
                  }`}
                >
                  P{idx + 1}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setActiveAudioSlot(null)}
                className={`rounded px-2 py-0.5 text-xs transition ${
                  activeAudioSlot === null
                    ? 'bg-amber-400 font-medium text-zinc-950'
                    : 'text-zinc-400 hover:bg-zinc-800'
                }`}
              >
                Sessiz
              </button>
            </div>
          )}

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {!isOledStageMode && (
              <div className="flex items-center gap-1 rounded-md border border-zinc-700 p-1">
              <button
                type="button"
                onClick={() => onChangeLeftPanelMode('closed')}
                className={`rounded px-2 py-1 text-xs ${
                  leftPanelMode === 'closed'
                    ? 'bg-cyan-500 text-zinc-950'
                    : 'text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                Sol Panel: Kapali
              </button>
              <button
                type="button"
                onClick={() => onChangeLeftPanelMode('open')}
                className={`rounded px-2 py-1 text-xs ${
                  leftPanelMode === 'open'
                    ? 'bg-cyan-500 text-zinc-950'
                    : 'text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                Acik
              </button>
              <button
                type="button"
                onClick={() => onChangeLeftPanelMode('auto')}
                className={`rounded px-2 py-1 text-xs ${
                  leftPanelMode === 'auto'
                    ? 'bg-cyan-500 text-zinc-950'
                    : 'text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                Otomatik
              </button>
              </div>
            )}

            {!isOledStageMode && (
              <div className="flex items-center gap-1 rounded-md border border-zinc-700 p-1">
              <button
                type="button"
                onClick={() => onChangeMultiViewMode('single')}
                className={`rounded px-2 py-1 text-xs ${
                  multiViewMode === 'single'
                    ? 'bg-cyan-500 text-zinc-950'
                    : 'text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                Tekli
              </button>
              <button
                type="button"
                onClick={() => onChangeMultiViewMode('double')}
                className={`rounded px-2 py-1 text-xs ${
                  multiViewMode === 'double'
                    ? 'bg-cyan-500 text-zinc-950'
                    : 'text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                2&apos;li
              </button>
              <button
                type="button"
                onClick={() => onChangeMultiViewMode('quad')}
                className={`rounded px-2 py-1 text-xs ${
                  multiViewMode === 'quad'
                    ? 'bg-cyan-500 text-zinc-950'
                    : 'text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                4&apos;lu
              </button>
              </div>
            )}

            {tvPlayerControls.map((control, index) => {
              const isTvFocused =
                isTvMode && tvFocusArea === 'playerControls' && tvPlayerControlIndex === index;

              if (control.key === 'toggleAutoSwitch') {
                return (
                  <button
                    key={control.key}
                    type="button"
                    onClick={() => {
                      onToggleAutoSwitch();
                      if (isTvMode) {
                        onTvSelectPlayerControl(index);
                      }
                    }}
                    className={`rounded-md border border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 ${
                      isTvFocused ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-zinc-900' : ''
                    }`}
                  >
                    {control.label}
                  </button>
                );
              }

              if (control.key === 'cycleVariant') {
                if (!isTvMode) return null;
                return (
                  <button
                    key={control.key}
                    type="button"
                    onClick={() => {
                      onCycleVariant();
                      onTvSelectPlayerControl(index);
                    }}
                    title="Alternatif (Yedek) yayin linkine gec (Kisayol: Y)"
                    className={`rounded-md border border-amber-500/50 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-200 transition hover:border-amber-400 ${
                      isTvFocused ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-zinc-900' : ''
                    }`}
                  >
                    {control.label}
                  </button>
                );
              }

              if (control.key === 'seekToLive') {
                if (!isMultiView && !isTvMode) return null;
                return (
                  <button
                    key={control.key}
                    type="button"
                    onClick={() => {
                      handleSeekToLive();
                      if (isTvMode) {
                        onTvSelectPlayerControl(index);
                      }
                    }}
                    disabled={!canViewContent || (!isMultiView && !activeSource?.enabled)}
                    title="Canli yayin gerideyse en guncel saniyeye sicratir (Kisayol: L)"
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      !isMultiView && !liveEdgeState.isAtLiveEdge
                        ? 'border-amber-300 bg-amber-400 text-zinc-950 hover:bg-amber-300'
                        : 'border-red-500/50 bg-red-500/15 text-red-100 hover:border-red-400'
                    } ${
                      isTvFocused ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-black' : ''
                    }`}
                  >
                    {control.label}
                  </button>
                );
              }

              if (control.key === 'reloadSource') {
                return (
                  <button
                    key={control.key}
                    type="button"
                    onClick={() => {
                      onReloadActiveSource();
                      if (isTvMode) {
                        onTvSelectPlayerControl(index);
                      }
                    }}
                    disabled={!canViewContent || (!isMultiView && !activeSource?.enabled)}
                    title={
                      isMultiView
                        ? 'Acik olan tum pencereleri yenile (Kisayol: R)'
                        : 'Sayfayi yenilemeden sadece aktif yayini tazele (Kisayol: R)'
                    }
                    className={`rounded-md border border-cyan-500/50 bg-cyan-500/10 px-2.5 py-1.5 text-xs font-medium text-cyan-200 transition hover:border-cyan-400 hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-50 ${
                      isTvFocused ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-zinc-900' : ''
                    }`}
                  >
                    ↻ {control.label}
                  </button>
                );
              }

              if (control.key === 'previousSource') {
                return (
                  <button
                    key={control.key}
                    type="button"
                    onClick={() => {
                      onPreviousSource();
                      if (isTvMode) {
                        onTvSelectPlayerControl(index);
                      }
                    }}
                    className={`rounded-md border border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 ${
                      isTvFocused ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-zinc-900' : ''
                    }`}
                  >
                    {control.label}
                  </button>
                );
              }

              if (control.key === 'nextSource') {
                return (
                  <button
                    key={control.key}
                    type="button"
                    onClick={() => {
                      onNextSource();
                      if (isTvMode) {
                        onTvSelectPlayerControl(index);
                      }
                    }}
                    className={`rounded-md bg-cyan-500 px-2.5 py-1.5 text-xs font-medium text-zinc-950 transition hover:bg-cyan-400 ${
                      isTvFocused ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-zinc-900' : ''
                    }`}
                  >
                    {control.label}
                  </button>
                );
              }

              if (control.key === 'toggleOledStage') {
                return (
                  <button
                    key={control.key}
                    type="button"
                    onClick={() => {
                      onToggleOledStageMode();
                      if (isTvMode) {
                        onTvSelectPlayerControl(index);
                      }
                    }}
                    disabled={!activeSource || !canViewContent}
                    title="OLED piksel korumali tam sahne modu — 4 sn hareketsizlikte tum cubuklari ve imleci gizler (Kisayol: F veya Mavi Tus)"
                    className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      isOledStageMode
                        ? 'border-amber-400/70 bg-amber-400/15 text-amber-100 hover:border-amber-300'
                        : 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200 hover:border-emerald-400'
                    } ${
                      isTvFocused ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-black' : ''
                    }`}
                  >
                    {control.label}
                  </button>
                );
              }

              return (
                <button
                  key={control.key}
                  type="button"
                  onClick={() => {
                    onToggleFullscreen();
                    if (isTvMode) {
                      onTvSelectPlayerControl(index);
                    }
                  }}
                  disabled={!activeSource || !canViewContent}
                  className={`rounded-md border border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-60 ${
                    isTvFocused ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-zinc-900' : ''
                  }`}
                >
                  {control.label}
                </button>
              );
            })}

            {canCastToTv && !isMultiView && !isTvMode && activeSource?.enabled && (
              <button
                type="button"
                onClick={onCastActiveSourceToTv}
                className="rounded-md border border-emerald-500/60 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:border-emerald-400 hover:bg-emerald-500/25"
                title="Su an acik olan kanali (ve secili yedek linki) dogrudan TV ekraninda ac"
              >
                📺 TV&apos;de Ac
              </button>
            )}

            {!isMultiView && !isTvMode && browserSupportsPip && (
              <button
                type="button"
                onClick={() => void handleTogglePip()}
                disabled={!canTogglePip}
                className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  isPipActive
                    ? 'border-emerald-400 bg-emerald-500/15 text-emerald-200 hover:border-emerald-300'
                    : 'border-zinc-700 text-zinc-200 hover:border-cyan-400 hover:text-cyan-200'
                }`}
                title={
                  effectivePlaybackMode !== 'video'
                    ? 'Kucuk Pencere (PiP) yalnizca dahili video (.m3u8 / .ts / IPTV) yayinlarinda kullanilabilir'
                    : isPipActive
                    ? 'Kucuk pencereyi kapat (Kisayol: P)'
                    : 'Yayini ekran kosesinde kucuk pencere olarak ac (Kisayol: P)'
                }
              >
                {isPipActive ? 'PiP Kapat' : 'Kucuk Pencere (PiP)'}
              </button>
            )}

            {isAdmin && !isTvMode && !isOledStageMode && (
              <button
                type="button"
                onClick={onToggleAutoOpenInNewTabOnFail}
                className="rounded-md border border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-500"
              >
                Acilmazsa Yeni Sekme: {autoOpenInNewTabOnFail ? 'Acik' : 'Kapali'}
              </button>
            )}

            {!isMultiView && (
              <button
                type="button"
                onClick={onOpenActiveSourceInNewTab}
                disabled={!activeSource}
                className="rounded-md border border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Yeni Sekmede Ac
              </button>
            )}
          </div>
        </div>

        <div
          ref={playerContainerRef}
          onDoubleClick={() => {
            if (!isMultiView && activeSource?.enabled) {
              onToggleOledStageMode();
            }
          }}
          className={
            isMultiView
              ? 'relative w-full bg-black p-3 lg:flex-1 lg:min-h-0 lg:overflow-y-auto'
              : isOledStageMode
              ? 'relative h-full w-full flex-1 min-h-0 bg-black'
              : 'relative aspect-video w-full bg-black lg:aspect-auto lg:flex-1 lg:min-h-0'
          }
        >
          {channelNumberOsd && (
            <div className="pointer-events-none absolute right-6 top-16 z-40 rounded-xl border border-cyan-400/50 bg-black/90 px-5 py-2.5 text-lg font-semibold tracking-wide text-cyan-200 shadow-2xl">
              {channelNumberOsd}
            </div>
          )}

          {!isMultiView &&
            canViewContent &&
            activeSource?.enabled &&
            effectivePlaybackMode === 'video' &&
            isAutoplayMuted && (
              <button
                type="button"
                onClick={handleUnmuteOverlayClick}
                className="absolute bottom-16 left-6 z-30 flex items-center gap-2.5 rounded-xl border border-amber-400/80 bg-black/90 px-5 py-3 text-base font-semibold text-amber-200 shadow-2xl transition hover:scale-[1.02] hover:border-amber-300 hover:bg-amber-400 hover:text-zinc-950"
              >
                <span>🔇</span>
                <span>Sesi Acmak Icin Tiklayin (OK)</span>
              </button>
            )}

          {isOledStageMode && (isReconnecting || recoveryNotice || actionNotice) && (
            <div className="pointer-events-none absolute bottom-6 right-6 z-30 rounded-lg border border-zinc-800 bg-black/85 px-4 py-2 text-sm text-cyan-200">
              {recoveryNotice || actionNotice}
            </div>
          )}
          {!canViewContent ? (
            hasCloudConfigured && !isAuthenticated ? (
              <TvCodeReceiverCard receiver={tvPairingReceiver} variant="hero" />
            ) : (
              <div className="flex h-full items-center justify-center px-4 text-center text-sm text-zinc-400">
                Bu hesapla izleme izni yok veya giris bekleniyor.
              </div>
            )
          ) : isMultiView ? (
            <div
              className={`grid gap-3 ${
                multiViewMode === 'quad'
                  ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-2 lg:auto-rows-[minmax(200px,1fr)]'
                  : 'grid-cols-1 md:grid-cols-2 lg:h-full'
              }`}
            >
              {Array.from({ length: multiViewSlotCount }).map((_, slotIndex) => (
                <MultiViewPlayerTile
                  key={`multi-slot-${slotIndex}`}
                  slotIndex={slotIndex}
                  sourceId={multiViewSourceIds[slotIndex] ?? ''}
                  sources={enabledVisibleSources}
                  onSourceChange={onUpdateMultiViewSource}
                  allowAudio={activeAudioSlot === slotIndex}
                  onSelectAudio={handleSelectMultiViewAudio}
                  reloadSignal={reloadNonce}
                  seekLiveSignal={seekLiveNonce}
                  autoCatchUpEnabled={autoCatchUpEnabled}
                  compact={multiViewMode === 'quad'}
                />
              ))}
            </div>
          ) : activeSource?.enabled ? (
            effectivePlaybackMode === 'video' ? (
              <video
                ref={videoRef}
                className="h-full w-full object-contain"
                controls
                autoPlay
                playsInline
                onCanPlay={onVideoCanPlay}
                onError={onVideoError}
              />
            ) : (
              <iframe
                key={`${iframeKey}-${localIframeRevision}-${reloadNonce}-${activeVariantIndex}`}
                ref={iframeRef}
                src={activeSource.url}
                title="Canli Yayin"
                className="h-full w-full"
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
                onLoad={onIframeLoaded}
                onError={onIframeError}
              />
            )
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-zinc-500">
              Aktif kaynak yok. Listeden bir kaynak secin.
            </div>
          )}
        </div>

        {!isMultiView && canViewContent && playerState === 'failed' && activeSource && (
          <div className="shrink-0 border-t border-zinc-800 bg-zinc-950/70 px-4 py-2.5">
            <p className="text-xs text-zinc-300">
              Yayin acilmadiysa once{' '}
              <span className="font-medium text-cyan-300">Yayini Yenile</span>
              {activeVariantCount > 1 ? ' veya diger yedek linki' : ''} deneyebilir, ustteki{' '}
              <span className="font-medium text-white">Oynatici</span> modunu degistirebilir ya da
              baska kanala gecebilirsin.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onReloadActiveSource}
                className="rounded-md bg-cyan-500 px-3 py-1.5 text-xs font-medium text-zinc-950 transition hover:bg-cyan-400"
              >
                ↻ Yayini Yenile
              </button>
              {activeVariantCount > 1 && (
                <button
                  type="button"
                  onClick={() => onSelectVariant(nextVariantIndex)}
                  className="rounded-md bg-amber-400 px-3 py-1.5 text-xs font-medium text-zinc-950 transition hover:bg-amber-300"
                >
                  {getSourceVariantLabel(nextVariantIndex)} Linkine Gec
                </button>
              )}
              <button
                type="button"
                onClick={onOpenActiveSourceInNewTab}
                className="rounded-md bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-900 transition hover:bg-white"
              >
                Kaynagi Yeni Sekmede Ac
              </button>
              <button
                type="button"
                onClick={onPreviousSource}
                className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-zinc-500"
              >
                Onceki Kaynaga Gec
              </button>
              <button
                type="button"
                onClick={onNextSource}
                className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-zinc-500"
              >
                Sonraki Kaynaga Gec
              </button>
            </div>
          </div>
        )}

        {!isMultiView && !isOledStageMode && (
          <div className="shrink-0 border-t border-zinc-800 px-4 py-2.5">
            <p
              className={`text-sm ${
                isReconnecting
                  ? 'animate-pulse text-amber-300'
                  : recoveryNotice
                  ? 'text-emerald-300'
                  : actionNotice
                  ? 'text-cyan-300'
                  : playerState === 'failed'
                  ? 'text-red-300'
                  : playerState === 'ready'
                  ? 'text-emerald-300'
                  : 'text-zinc-300'
              }`}
            >
              {recoveryNotice || actionNotice || playerMessage}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
