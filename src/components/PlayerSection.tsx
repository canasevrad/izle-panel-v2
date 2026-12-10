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
  getResolutionTierLabel,
  getSourceVariantLabel,
  getStreamInfoOsdMode,
  readDecodedFrameCount,
  setPlayerModeOverride,
  setStreamInfoOsdMode,
  type PlayerModeOverride,
  type StreamInfoOsdMode,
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
  isLeftPanelOpen: boolean;
  onToggleLeftPanel: () => void;
  leftPanelMode: LeftPanelMode;
  onChangeLeftPanelMode: (mode: LeftPanelMode) => void;
  multiViewMode: MultiViewMode;
  onChangeMultiViewMode: (mode: MultiViewMode) => void;
  multiViewSlotCount: number;
  multiViewSourceIds: string[];
  enabledVisibleSources: StreamSource[];
  onUpdateMultiViewSource: (slotIndex: number, sourceId: string) => void;
  autoSwitch: boolean;
  autoOpenInNewTabOnFail: boolean;
  onToggleAutoOpenInNewTabOnFail: () => void;
  onToggleAutoSwitch: () => void;
  onCycleVariant: () => void;
  onReloadActiveSource: () => void;
  onSeekAllMultiViewLive: () => void;
  onPreviousSource: () => void;
  onNextSource: () => void;
  isFullscreen: boolean;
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
  isLeftPanelOpen,
  onToggleLeftPanel,
  leftPanelMode,
  onChangeLeftPanelMode,
  multiViewMode,
  onChangeMultiViewMode,
  multiViewSlotCount,
  multiViewSourceIds,
  enabledVisibleSources,
  onUpdateMultiViewSource,
  autoSwitch,
  autoOpenInNewTabOnFail,
  onToggleAutoOpenInNewTabOnFail,
  onToggleAutoSwitch,
  onCycleVariant,
  onReloadActiveSource,
  onSeekAllMultiViewLive,
  onPreviousSource,
  onNextSource,
  isFullscreen,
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
  const [videoQualityTier, setVideoQualityTier] = useState('');
  const [videoFps, setVideoFps] = useState('-');
  const [numericFps, setNumericFps] = useState<number | null>(null);
  const [streamInfoOsdMode, setStreamInfoOsdModeState] = useState<StreamInfoOsdMode>(() =>
    getStreamInfoOsdMode(),
  );
  const [isStartupInfoVisible, setIsStartupInfoVisible] = useState(false);
  const [isVideoHoverActive, setIsVideoHoverActive] = useState(false);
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
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const settingsMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isSettingsOpen) return;

    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node | null;
      if (settingsMenuRef.current && target && !settingsMenuRef.current.contains(target)) {
        setIsSettingsOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsSettingsOpen(false);
      }
    }

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSettingsOpen]);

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
  const startupInfoTimerRef = useRef<number | null>(null);
  const videoHoverTimerRef = useRef<number | null>(null);
  const prevFullscreenRef = useRef(isFullscreen);
  const prevStageModeRef = useRef(isOledStageMode);
  const lastAnnouncedResRef = useRef('');
  const streamInfoOsdModeRef = useRef<StreamInfoOsdMode>(streamInfoOsdMode);
  streamInfoOsdModeRef.current = streamInfoOsdMode;
  const shouldSampleFpsRef = useRef(true);

  const supportsContainerFullscreen =
    typeof document !== 'undefined' &&
    Boolean(
      document.documentElement?.requestFullscreen ||
        (document.documentElement as HTMLElement & { webkitRequestFullscreen?: unknown })
          ?.webkitRequestFullscreen,
    );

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

  const clearStartupInfoTimer = useCallback(() => {
    if (startupInfoTimerRef.current !== null) {
      window.clearTimeout(startupInfoTimerRef.current);
      startupInfoTimerRef.current = null;
    }
  }, []);

  const clearVideoHoverTimer = useCallback(() => {
    if (videoHoverTimerRef.current !== null) {
      window.clearTimeout(videoHoverTimerRef.current);
      videoHoverTimerRef.current = null;
    }
  }, []);

  const wakeVideoHoverUi = useCallback(() => {
    setIsVideoHoverActive(true);
    clearVideoHoverTimer();
    videoHoverTimerRef.current = window.setTimeout(() => {
      setIsVideoHoverActive(false);
      videoHoverTimerRef.current = null;
    }, 2800);
  }, [clearVideoHoverTimer]);

  const hideVideoHoverUi = useCallback(() => {
    clearVideoHoverTimer();
    setIsVideoHoverActive(false);
  }, [clearVideoHoverTimer]);

  const showTemporaryStreamInfo = useCallback(
    (durationMs = 11000) => {
      clearStartupInfoTimer();
      setIsStartupInfoVisible(true);
      startupInfoTimerRef.current = window.setTimeout(() => {
        setIsStartupInfoVisible(false);
        startupInfoTimerRef.current = null;
      }, durationMs);
    },
    [clearStartupInfoTimer],
  );

  const handleChangeStreamInfoOsdMode = useCallback(
    (nextMode: StreamInfoOsdMode) => {
      setStreamInfoOsdMode(nextMode);
      setStreamInfoOsdModeState(nextMode);
      if (nextMode === 'off') {
        clearStartupInfoTimer();
        setIsStartupInfoVisible(false);
      } else if (nextMode === 'startup') {
        showTemporaryStreamInfo(9500);
      }
    },
    [clearStartupInfoTimer, showTemporaryStreamInfo],
  );

  shouldSampleFpsRef.current =
    !isOledStageMode ||
    isStageUiVisible ||
    isStartupInfoVisible ||
    streamInfoOsdMode === 'always' ||
    isSettingsOpen;

  useEffect(() => {
    return () => {
      if (actionNoticeTimerRef.current !== null) {
        window.clearTimeout(actionNoticeTimerRef.current);
      }
      clearRecoveryTimer();
      clearStartupInfoTimer();
      clearVideoHoverTimer();
    };
  }, [clearRecoveryTimer, clearStartupInfoTimer, clearVideoHoverTimer]);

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

  useEffect(() => {
    const video = videoRef.current;
    if (!video || isMultiView || effectivePlaybackMode !== 'video') return;
    if (supportsContainerFullscreen) {
      video.setAttribute('controlsList', 'nofullscreen');
    } else {
      video.removeAttribute('controlsList');
    }
  }, [
    supportsContainerFullscreen,
    isMultiView,
    effectivePlaybackMode,
    activeSource?.id,
    activeSource?.enabled,
    canViewContent,
    videoRef,
  ]);

  useEffect(() => {
    const enteredFullscreen = isFullscreen && !prevFullscreenRef.current;
    const enteredStage = isOledStageMode && !prevStageModeRef.current;
    prevFullscreenRef.current = isFullscreen;
    prevStageModeRef.current = isOledStageMode;

    if (
      (enteredFullscreen || enteredStage) &&
      !isMultiView &&
      canViewContent &&
      activeSource?.enabled &&
      effectivePlaybackMode === 'video' &&
      streamInfoOsdModeRef.current === 'startup'
    ) {
      showTemporaryStreamInfo(9500);
    }
  }, [
    isFullscreen,
    isOledStageMode,
    isMultiView,
    canViewContent,
    activeSource?.enabled,
    effectivePlaybackMode,
    showTemporaryStreamInfo,
  ]);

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
    lastAnnouncedResRef.current = '';
    setAudioTracks([]);
    setActiveAudioTrack(-1);
    setQualityState({
      ...EMPTY_QUALITY_STATE,
      selection: getPreferredQualityMode(),
    });
    setLiveEdgeState(EMPTY_LIVE_EDGE_STATE);
    setEngineLabel('');
    setVideoQualityTier('');
    setNumericFps(null);
    setIsStartupInfoVisible(false);
    setIsAutoplayMuted(false);
    setIsReconnecting(false);
    setRecoveryNotice('');
    clearRecoveryTimer();
    clearStartupInfoTimer();
  }, [
    activeSource?.id,
    activeSource?.url,
    effectivePlaybackMode,
    reloadNonce,
    clearRecoveryTimer,
    clearStartupInfoTimer,
  ]);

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

      if (
        (event.key === 'i' || event.key === 'I' || event.key === 'Info') &&
        !isMultiView &&
        activeSource?.enabled
      ) {
        event.preventDefault();
        if (effectivePlaybackMode !== 'video') {
          showActionNotice('Web Iframe yayinlarinda tarayici cozunurluk ve FPS olcumune izin vermez.');
          return;
        }
        if (isStartupInfoVisible && streamInfoOsdMode !== 'always') {
          clearStartupInfoTimer();
          setIsStartupInfoVisible(false);
        } else {
          showTemporaryStreamInfo(9500);
        }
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
    isStartupInfoVisible,
    streamInfoOsdMode,
    clearStartupInfoTimer,
    showTemporaryStreamInfo,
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
      setVideoQualityTier('');
      setVideoFps('-');
      setNumericFps(null);
      return;
    }

    if (effectivePlaybackMode !== 'video') {
      setVideoResolution('Iframe kaynagi');
      setVideoQualityTier('');
      setVideoFps('Olcum yok');
      setNumericFps(null);
      return;
    }

    if (!canViewContent || !activeSource.enabled) {
      setVideoResolution('-');
      setVideoQualityTier('');
      setVideoFps('-');
      setNumericFps(null);
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    let lastFrameCount = readDecodedFrameCount(video);
    let lastFrameTimestamp = performance.now();
    let warmupTimer1: number | null = null;
    let warmupTimer2: number | null = null;

    const clearWarmupTimers = () => {
      if (warmupTimer1 !== null) {
        window.clearTimeout(warmupTimer1);
        warmupTimer1 = null;
      }
      if (warmupTimer2 !== null) {
        window.clearTimeout(warmupTimer2);
        warmupTimer2 = null;
      }
    };

    const updateResolution = (announceIfChanged = false) => {
      const nextRes = formatResolution(video.videoWidth, video.videoHeight);
      setVideoResolution(nextRes);
      setVideoQualityTier(getResolutionTierLabel(video.videoWidth, video.videoHeight));

      if (announceIfChanged && nextRes !== '-' && nextRes !== lastAnnouncedResRef.current) {
        const hadPrevious = Boolean(lastAnnouncedResRef.current);
        lastAnnouncedResRef.current = nextRes;
        if (streamInfoOsdModeRef.current === 'startup' && (!video.paused || hadPrevious)) {
          showTemporaryStreamInfo(hadPrevious ? 9500 : 11000);
        }
      }
    };

    const sampleFps = (forceSample = false) => {
      if (!forceSample && !shouldSampleFpsRef.current) return;
      if (video.paused || video.ended) {
        setVideoFps('-');
        setNumericFps(null);
        return;
      }
      const now = performance.now();
      const currentFrames = readDecodedFrameCount(video);
      if (currentFrames !== null && lastFrameCount !== null) {
        const elapsed = now - lastFrameTimestamp;
        if (elapsed >= 450) {
          const deltaFrames = currentFrames - lastFrameCount;
          const fps = deltaFrames / (elapsed / 1000);
          if (Number.isFinite(fps) && fps >= 0) {
            setVideoFps(`${fps.toFixed(1)} FPS`);
            setNumericFps(fps);
          } else {
            setVideoFps('-');
            setNumericFps(null);
          }
          lastFrameCount = currentFrames;
          lastFrameTimestamp = now;
        }
      } else {
        setVideoFps('Tarayici olcemiyor');
        setNumericFps(null);
      }
    };

    const scheduleFastFpsWarmup = () => {
      clearWarmupTimers();
      lastFrameCount = readDecodedFrameCount(video);
      lastFrameTimestamp = performance.now();
      warmupTimer1 = window.setTimeout(() => {
        warmupTimer1 = null;
        sampleFps(true);
      }, 650);
      warmupTimer2 = window.setTimeout(() => {
        warmupTimer2 = null;
        sampleFps(true);
      }, 1450);
    };

    const onLoadedMetadata = () => {
      updateResolution(false);
    };

    const onResize = () => {
      updateResolution(true);
    };

    const onPlaying = () => {
      updateResolution(true);
      if (streamInfoOsdModeRef.current === 'startup') {
        showTemporaryStreamInfo(11000);
      }
      scheduleFastFpsWarmup();
    };

    const onEndedOrPause = () => {
      setVideoFps('-');
      setNumericFps(null);
    };

    const onVolumeSync = () => {
      if (!video.muted && video.volume > 0) {
        setIsAutoplayMuted(false);
      }
    };

    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('resize', onResize);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('pause', onEndedOrPause);
    video.addEventListener('ended', onEndedOrPause);
    video.addEventListener('volumechange', onVolumeSync);

    updateResolution(false);
    if (!video.paused && video.readyState >= 2) {
      updateResolution(true);
      if (streamInfoOsdModeRef.current === 'startup') {
        showTemporaryStreamInfo(11000);
      }
      scheduleFastFpsWarmup();
    }

    const intervalId = window.setInterval(() => {
      sampleFps(false);
    }, 1800);

    return () => {
      clearWarmupTimers();
      window.clearInterval(intervalId);
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('resize', onResize);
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
    reloadNonce,
    videoRef,
    showTemporaryStreamInfo,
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

  const floatingOverlayText =
    recoveryNotice ||
    actionNotice ||
    (!isMultiView && playerState === 'loading' ? playerMessage : '');

  const canRenderStreamInfoOsd =
    !isMultiView &&
    canViewContent &&
    Boolean(activeSource?.enabled) &&
    effectivePlaybackMode === 'video' &&
    playerState !== 'failed';

  const shouldShowStreamInfoOsd =
    canRenderStreamInfoOsd && (streamInfoOsdMode === 'always' || isStartupInfoVisible);

  const availableResolutionListText =
    qualityState.levels.length > 1
      ? Array.from(
          new Set(
            qualityState.levels
              .map((lvl) => lvl.shortLabel || (lvl.height > 0 ? `${lvl.height}p` : lvl.label))
              .filter(Boolean),
          ),
        ).join(' • ')
      : '';

  return (
    <section
      className={
        isOledStageMode
          ? `fixed inset-0 z-50 flex flex-col bg-black ${
              shouldHideStageChrome ? 'oled-hide-cursor' : ''
            }`
          : 'space-y-3 lg:h-full lg:min-h-0'
      }
    >
      <div
        className={
          isOledStageMode
            ? 'relative flex h-full w-full min-h-0 flex-col overflow-hidden bg-black'
            : `overflow-hidden rounded-xl border lg:flex lg:h-full lg:min-h-0 lg:flex-col ${
                isTvMode ? 'border-zinc-900 bg-black' : 'border-zinc-800/90 bg-zinc-950/95'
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
              ? `absolute inset-x-0 top-0 z-30 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/60 bg-black/85 px-4 py-2.5 backdrop-blur-md transition-opacity duration-300 ${
                  shouldHideStageChrome ? 'pointer-events-none opacity-0' : 'opacity-100'
                }`
              : 'relative z-20 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 bg-zinc-950/95 px-3 py-2'
          }
        >
          {/* Sol Grup: Kanal Paneli Tetikleyici + Aktif Kanal Adi + Canliya Sar + Yedek Secici */}
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={isOledStageMode ? onOpenChannelsFromStage : onToggleLeftPanel}
              className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                !isOledStageMode && isLeftPanelOpen
                  ? 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-cyan-400 hover:text-cyan-200'
                  : 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100 hover:border-cyan-300 hover:bg-cyan-500/25'
              }`}
              title={
                isOledStageMode
                  ? 'Kanal listesini ac (Kumanda Sari Tus)'
                  : isLeftPanelOpen
                  ? 'Sol kanal panelini gizle'
                  : 'Sol kanal panelini ac'
              }
            >
              {!isOledStageMode && isLeftPanelOpen ? '☰' : '☰ Kanallar'}
            </button>

            <div className="flex min-w-0 items-center gap-1.5">
              <span
                className={`max-w-[165px] truncate font-semibold text-white sm:max-w-[240px] md:max-w-[320px] ${
                  isTvMode ? 'text-base' : 'text-sm'
                }`}
                title={activeSource?.name ?? 'Kanal secilmedi'}
              >
                {isMultiView
                  ? `Coklu Izleme (${multiViewSlotCount} Ekran)`
                  : activeSource?.name ?? 'Kanal Secin'}
              </span>

              {!isMultiView && activeSource && isEphemeralSourceId(activeSource.id) && (
                <div className="flex shrink-0 items-center gap-1">
                  <span className="rounded border border-amber-400/50 bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                    ⚡ Anlik
                  </span>
                  <button
                    type="button"
                    onClick={onExitEphemeralSource}
                    className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-200 transition hover:border-amber-400 hover:text-amber-200"
                    title="Anlik yayini kapatip kayitli kanala don"
                  >
                    ✕
                  </button>
                </div>
              )}
            </div>

            {!isMultiView &&
              canViewContent &&
              activeSource?.enabled &&
              effectivePlaybackMode === 'video' &&
              liveEdgeState.isLive && (
                <button
                  type="button"
                  onClick={() => {
                    handleSeekToLive();
                  }}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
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
                        )} sn gerisindesiniz — Canli uca sicramak icin tiklayin (Kisayol: L)`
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
                    </span>
                  )}
                </button>
              )}

            {!isMultiView && !isTvMode && canViewContent && activeSource && activeVariantCount > 1 && (
              <div
                className="flex shrink-0 items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/5 p-0.5"
                title="Alternatif (Yedek) yayin linkleri arasinda gecis yap (Kisayol: Y)"
              >
                {activeVariantCount <= 3 ? (
                  Array.from({ length: activeVariantCount }).map((_, vIdx) => {
                    const selected = activeVariantIndex === vIdx;
                    return (
                      <button
                        key={`top-var-${vIdx}`}
                        type="button"
                        onClick={() => onSelectVariant(vIdx)}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                          selected
                            ? 'bg-amber-400 text-zinc-950'
                            : 'text-amber-100 hover:bg-zinc-800'
                        }`}
                      >
                        {vIdx === 0 ? 'Ana' : `Y${vIdx}`}
                      </button>
                    );
                  })
                ) : (
                  <select
                    value={activeVariantIndex}
                    onChange={(event) => onSelectVariant(Number(event.target.value))}
                    className="rounded border border-amber-500/40 bg-zinc-950 px-2 py-0.5 text-[11px] text-amber-100"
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
          </div>

          {/* Sag Grup: Temel Kontroller + Coklu Ekran + TV Gonder + Oynatici Ayarlari */}
          <div className="flex flex-wrap items-center gap-1.5">
            {isMultiView && canViewContent && (
              <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-black/80 px-2 py-1 text-xs">
                <span className="text-[11px] text-zinc-400">Ses:</span>
                {Array.from({ length: multiViewSlotCount }).map((_, idx) => (
                  <button
                    key={`audio-btn-${idx}`}
                    type="button"
                    onClick={() => handleSelectMultiViewAudio(idx)}
                    className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition ${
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
                  className={`rounded px-1.5 py-0.5 text-[11px] transition ${
                    activeAudioSlot === null
                      ? 'bg-amber-400 font-medium text-zinc-950'
                      : 'text-zinc-400 hover:bg-zinc-800'
                  }`}
                >
                  Sessiz
                </button>
              </div>
            )}

            {tvPlayerControls.map((control, index) => {
              const isTvFocused =
                isTvMode && tvFocusArea === 'playerControls' && tvPlayerControlIndex === index;

              if (control.key === 'toggleAutoSwitch') {
                if (!isTvMode) return null;
                return (
                  <button
                    key={control.key}
                    type="button"
                    onClick={() => {
                      onToggleAutoSwitch();
                      onTvSelectPlayerControl(index);
                    }}
                    className={`rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 ${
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
                    className={`rounded-lg border border-amber-500/50 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-200 transition hover:border-amber-400 ${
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
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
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
                    title="Onceki Kanal"
                    className={`rounded-lg border border-zinc-700/90 bg-zinc-900/70 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 hover:text-white ${
                      isTvFocused ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-zinc-900' : ''
                    }`}
                  >
                    {isTvMode ? control.label : '◀'}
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
                        : 'Sayfayi yenilemeden aktif yayini tazele (Kisayol: R)'
                    }
                    className={`rounded-lg border border-cyan-500/45 bg-cyan-500/10 px-2.5 py-1.5 text-xs font-medium text-cyan-200 transition hover:border-cyan-400 hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-50 ${
                      isTvFocused ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-zinc-900' : ''
                    }`}
                  >
                    {isTvMode ? `↻ ${control.label}` : isMultiView ? '↻ Tumu' : '↻ Yenile'}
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
                    title="Sonraki Kanal"
                    className={`rounded-lg border border-zinc-700/90 bg-zinc-900/70 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-cyan-400 hover:text-cyan-200 ${
                      isTvFocused ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-zinc-900' : ''
                    }`}
                  >
                    {isTvMode ? control.label : '▶'}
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
                    title="OLED Sahne Modu — 4 sn hareketsizlikte tum cubuklari ve imleci gizler (Kisayol: F veya Mavi Tus)"
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      isOledStageMode
                        ? 'border-amber-400/70 bg-amber-400/15 text-amber-100 hover:border-amber-300'
                        : 'border-emerald-500/55 bg-emerald-500/15 text-emerald-200 hover:border-emerald-400'
                    } ${
                      isTvFocused ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-black' : ''
                    }`}
                  >
                    {isOledStageMode ? '✕ Sahne' : 'Sahne'}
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
                  title={control.label}
                  className={`rounded-lg border border-zinc-700/90 bg-zinc-900/70 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-60 ${
                    isTvFocused ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-zinc-900' : ''
                  }`}
                >
                  {isTvMode ? control.label : '⛶'}
                </button>
              );
            })}

            {canCastToTv && !isMultiView && !isTvMode && activeSource?.enabled && (
              <button
                type="button"
                onClick={onCastActiveSourceToTv}
                className="rounded-lg border border-emerald-500/60 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-200 transition hover:border-emerald-400 hover:bg-emerald-500/25"
                title="Acik olan kanali dogrudan TV ekranina gonder"
              >
                📺 TV&apos;de Ac
              </button>
            )}

            {!isOledStageMode && !isTvMode && canViewContent && (
              <div
                className="hidden items-center gap-0.5 rounded-lg border border-zinc-800 bg-black/75 p-0.5 sm:flex"
                title="Tekli / 2'li / 4'lu coklu ekran gorunumu"
              >
                {(['single', 'double', 'quad'] as const).map((mode) => {
                  const selected = multiViewMode === mode;
                  const label = mode === 'single' ? '1x' : mode === 'double' ? "2'li" : "4'lu";
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onChangeMultiViewMode(mode)}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                        selected
                          ? 'bg-cyan-500 text-zinc-950'
                          : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* ⚙️ Oynatici Ayarlari ve Teknik Bilgi Menusu */}
            {canViewContent && (
              <div ref={settingsMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen((prev) => !prev)}
                  className={`relative rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                    isSettingsOpen
                      ? 'border-cyan-400 bg-cyan-500/15 text-cyan-100'
                      : 'border-zinc-700/90 bg-zinc-900/70 text-zinc-200 hover:border-zinc-500'
                  }`}
                  title="Kalite, oynatici motoru, sol panel davranisi ve teknik yayın bilgileri"
                >
                  ⚙️
                  {hasMultipleQualities && (
                    <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-cyan-400" />
                  )}
                </button>

                {isSettingsOpen && (
                  <div className="absolute right-0 top-full z-50 mt-2 w-72 space-y-3 rounded-xl border border-zinc-700/90 bg-zinc-950/95 p-3.5 text-xs text-zinc-200 shadow-2xl backdrop-blur-md">
                    <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                      <span className="font-semibold text-white">Oynatici Ayarlari</span>
                      <button
                        type="button"
                        onClick={() => setIsSettingsOpen(false)}
                        className="rounded px-1.5 py-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
                      >
                        ✕
                      </button>
                    </div>

                    {!isMultiView && (
                      <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-zinc-800/90 bg-black/70 p-2 text-[11px]">
                        <div>
                          <p className="text-[10px] text-zinc-500">Motor</p>
                          <p className="truncate font-medium text-zinc-200" title={engineLabel || 'Iframe'}>
                            {effectivePlaybackMode === 'video'
                              ? engineLabel || 'Dahili'
                              : 'Iframe'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-zinc-500">Cozunurluk</p>
                          <p className="truncate font-medium text-zinc-200">{videoResolution}</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-zinc-500">Kare Hizi</p>
                          <p className="truncate font-medium text-cyan-300">{videoFps}</p>
                        </div>
                      </div>
                    )}

                    {!isMultiView && (
                      <div className="space-y-1">
                        <span className="text-[11px] text-zinc-400">
                          Cozunurluk &amp; FPS Etiketi (Kisayol: I):
                        </span>
                        <div className="grid grid-cols-3 gap-1 rounded-lg border border-zinc-800 bg-black p-1">
                          {(
                            [
                              { key: 'startup', label: 'Acilista' },
                              { key: 'always', label: 'Hep Acik' },
                              { key: 'off', label: 'Kapali' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.key}
                              type="button"
                              onClick={() => handleChangeStreamInfoOsdMode(opt.key)}
                              className={`rounded py-1 text-[11px] font-medium transition ${
                                streamInfoOsdMode === opt.key
                                  ? 'bg-cyan-500 text-zinc-950'
                                  : 'text-zinc-300 hover:bg-zinc-900'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {!isMultiView && activeSource && effectivePlaybackMode === 'video' && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-400">Kalite (Q):</span>
                        {qualityState.levels.length > 1 ? (
                          <select
                            value={String(qualityState.selection)}
                            onChange={(event) => handleQualitySelectChange(event.target.value)}
                            className="min-w-[140px] rounded border border-cyan-500/50 bg-black px-2 py-1 text-xs text-cyan-100"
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
                          <span className="text-[11px] text-zinc-400">
                            {videoResolution !== '-' && videoResolution !== 'Iframe kaynagi'
                              ? `Sabit (${videoResolution})`
                              : 'Tek Kalite'}
                          </span>
                        )}
                      </div>
                    )}

                    {!isMultiView && effectivePlaybackMode === 'video' && audioTracks.length > 1 && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-400">Ses Dili:</span>
                        <select
                          value={activeAudioTrack}
                          onChange={(event) => {
                            const idx = Number(event.target.value);
                            setActiveAudioTrack(idx);
                            streamControllerRef.current?.setAudioTrack(idx);
                          }}
                          className="min-w-[140px] rounded border border-cyan-500/50 bg-black px-2 py-1 text-xs text-cyan-100"
                        >
                          {audioTracks.map((track) => (
                            <option key={track.index} value={track.index}>
                              {track.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {!isMultiView && activeSource && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-400">Oynatici Tipi:</span>
                        <select
                          value={modeOverride}
                          onChange={(event) =>
                            handleChangePlayerModeOverride(
                              event.target.value as PlayerModeOverride,
                            )
                          }
                          className="min-w-[140px] rounded border border-zinc-700 bg-black px-2 py-1 text-xs text-zinc-200"
                        >
                          <option value="auto">Otomatik</option>
                          <option value="video">Video (HLS / .ts)</option>
                          <option value="iframe">Web Iframe</option>
                        </select>
                      </div>
                    )}

                    {!isOledStageMode && (
                      <div className="space-y-1">
                        <span className="text-[11px] text-zinc-400">Sol Kanal Paneli:</span>
                        <div className="grid grid-cols-3 gap-1 rounded-lg border border-zinc-800 bg-black p-1">
                          {(
                            [
                              { key: 'open', label: 'Acik' },
                              { key: 'auto', label: 'Oto-Gizle' },
                              { key: 'closed', label: 'Kapali' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.key}
                              type="button"
                              onClick={() => onChangeLeftPanelMode(opt.key)}
                              className={`rounded py-1 text-[11px] font-medium transition ${
                                leftPanelMode === opt.key
                                  ? 'bg-cyan-500 text-zinc-950'
                                  : 'text-zinc-300 hover:bg-zinc-900'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {!isOledStageMode && (
                      <div className="space-y-1 sm:hidden">
                        <span className="text-[11px] text-zinc-400">Coklu Ekran:</span>
                        <div className="grid grid-cols-3 gap-1 rounded-lg border border-zinc-800 bg-black p-1">
                          {(
                            [
                              { key: 'single', label: 'Tekli' },
                              { key: 'double', label: "2'li" },
                              { key: 'quad', label: "4'lu" },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.key}
                              type="button"
                              onClick={() => onChangeMultiViewMode(opt.key)}
                              className={`rounded py-1 text-[11px] font-medium transition ${
                                multiViewMode === opt.key
                                  ? 'bg-cyan-500 text-zinc-950'
                                  : 'text-zinc-300 hover:bg-zinc-900'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="space-y-1.5 border-t border-zinc-800 pt-2.5">
                      <button
                        type="button"
                        onClick={handleToggleAutoCatchUp}
                        className="flex w-full items-center justify-between rounded-lg border border-zinc-800 bg-black/60 px-2.5 py-1.5 text-left transition hover:border-zinc-600"
                      >
                        <span className="text-zinc-300">Gecikme Yakalayici (1.04x)</span>
                        <span
                          className={`font-semibold ${
                            autoCatchUpEnabled ? 'text-emerald-300' : 'text-zinc-500'
                          }`}
                        >
                          {autoCatchUpEnabled ? 'Acik' : 'Kapali'}
                        </span>
                      </button>

                      {isAdmin && (
                        <button
                          type="button"
                          onClick={onToggleAutoSwitch}
                          className="flex w-full items-center justify-between rounded-lg border border-zinc-800 bg-black/60 px-2.5 py-1.5 text-left transition hover:border-zinc-600"
                        >
                          <span className="text-zinc-300">Hata Olursa Sonraki Kanal</span>
                          <span
                            className={`font-semibold ${
                              autoSwitch ? 'text-emerald-300' : 'text-zinc-500'
                            }`}
                          >
                            {autoSwitch ? 'Acik' : 'Kapali'}
                          </span>
                        </button>
                      )}

                      {isAdmin && !isTvMode && (
                        <button
                          type="button"
                          onClick={onToggleAutoOpenInNewTabOnFail}
                          className="flex w-full items-center justify-between rounded-lg border border-zinc-800 bg-black/60 px-2.5 py-1.5 text-left transition hover:border-zinc-600"
                        >
                          <span className="text-zinc-300">Acilmazsa Yeni Sekme</span>
                          <span
                            className={`font-semibold ${
                              autoOpenInNewTabOnFail ? 'text-emerald-300' : 'text-zinc-500'
                            }`}
                          >
                            {autoOpenInNewTabOnFail ? 'Acik' : 'Kapali'}
                          </span>
                        </button>
                      )}
                    </div>

                    {!isMultiView && (
                      <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-800 pt-2.5">
                        {!isTvMode && browserSupportsPip && (
                          <button
                            type="button"
                            disabled={!canTogglePip}
                            onClick={() => {
                              void handleTogglePip();
                              setIsSettingsOpen(false);
                            }}
                            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-cyan-400 disabled:opacity-45"
                          >
                            {isPipActive ? 'PiP Kapat' : 'PiP Pencere'}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={!activeSource}
                          onClick={() => {
                            onOpenActiveSourceInNewTab();
                            setIsSettingsOpen(false);
                          }}
                          className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 disabled:opacity-45"
                        >
                          Yeni Sekmede Ac
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div
          ref={playerContainerRef}
          onMouseMove={!isMultiView ? wakeVideoHoverUi : undefined}
          onMouseLeave={!isMultiView ? hideVideoHoverUi : undefined}
          onTouchStart={!isMultiView ? wakeVideoHoverUi : undefined}
          onDoubleClick={() => {
            if (isMultiView || !activeSource?.enabled) return;
            if (isOledStageMode && !isFullscreen) {
              onToggleOledStageMode();
              return;
            }
            if (supportsContainerFullscreen) {
              onToggleFullscreen();
            } else {
              onToggleOledStageMode();
            }
          }}
          className={`${
            isMultiView
              ? 'relative w-full bg-black p-3 lg:flex-1 lg:min-h-0 lg:overflow-y-auto'
              : isOledStageMode
              ? 'relative h-full w-full flex-1 min-h-0 bg-black'
              : 'relative aspect-video w-full bg-black lg:aspect-auto lg:flex-1 lg:min-h-0'
          } ${isFullscreen && !isVideoHoverActive ? 'oled-hide-cursor' : ''}`}
        >
          {canRenderStreamInfoOsd && (
            <div
              aria-hidden={!shouldShowStreamInfoOsd}
              className={`pointer-events-none absolute z-30 flex max-w-[88%] flex-col gap-0.5 rounded-lg border border-white/10 bg-black/35 px-2.5 py-1.5 shadow-sm backdrop-blur-[2px] transition-opacity duration-500 ${
                isOledStageMode && !isFullscreen && !shouldHideStageChrome
                  ? 'left-3.5 top-14'
                  : 'left-3.5 top-3.5'
              } ${shouldShowStreamInfoOsd ? 'opacity-85' : 'opacity-0'}`}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {videoQualityTier && (
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide ${
                      videoQualityTier.includes('4K') ||
                      videoQualityTier.includes('2K') ||
                      videoQualityTier.includes('1080p')
                        ? 'border-cyan-300/25 bg-cyan-400/10 text-cyan-100/90'
                        : videoQualityTier.includes('720p')
                        ? 'border-sky-300/25 bg-sky-400/10 text-sky-100/90'
                        : 'border-white/15 bg-white/5 text-zinc-200/85'
                    }`}
                  >
                    {videoQualityTier}
                  </span>
                )}

                <span
                  className={`font-medium tracking-tight text-white/90 ${
                    isTvMode ? 'text-sm' : 'text-xs'
                  }`}
                >
                  {videoResolution !== '-' ? videoResolution : 'Cozunurluk...'}
                </span>

                <span className="text-white/25">•</span>

                {videoFps === '-' ? (
                  <span className="text-[11px] text-zinc-300/70">FPS...</span>
                ) : numericFps !== null && numericFps >= 45 ? (
                  <span className="rounded border border-emerald-300/25 bg-emerald-400/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-100/90">
                    {videoFps}
                  </span>
                ) : (
                  <span
                    className={`text-[11px] font-medium ${
                      numericFps !== null ? 'text-amber-100/85' : 'text-zinc-300/75'
                    }`}
                  >
                    {videoFps}
                  </span>
                )}

                {engineLabel && (
                  <span className="hidden text-[10px] text-zinc-200/65 sm:inline">
                    • {engineLabel}
                  </span>
                )}
              </div>

              {availableResolutionListText && (
                <p className="text-[10px] text-zinc-300/70">
                  Kaliteler:{' '}
                  <span className="font-medium text-zinc-100/85">
                    {availableResolutionListText}
                  </span>
                </p>
              )}
            </div>
          )}

          {!isMultiView && canViewContent && activeSource?.enabled && (
            <div
              onClick={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              className={`absolute right-3.5 z-30 flex items-center gap-1 rounded-lg border border-white/15 bg-black/45 p-1 text-xs text-white/90 backdrop-blur-sm transition-opacity duration-300 ${
                isOledStageMode && !isFullscreen && !shouldHideStageChrome ? 'top-14' : 'top-3.5'
              } ${
                isVideoHoverActive
                  ? 'opacity-90 hover:bg-black/70 hover:opacity-100'
                  : 'pointer-events-none opacity-0'
              }`}
            >
              {effectivePlaybackMode === 'video' && (
                <button
                  type="button"
                  onClick={() => {
                    if (isStartupInfoVisible && streamInfoOsdMode !== 'always') {
                      clearStartupInfoTimer();
                      setIsStartupInfoVisible(false);
                    } else {
                      showTemporaryStreamInfo(9500);
                    }
                  }}
                  className="rounded px-2 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-white/10 hover:text-white"
                  title="Cozunurluk ve FPS bilgisini goster/gizle (Kisayol: I)"
                >
                  ⓘ Bilgi
                </button>
              )}

              {isFullscreen && (
                <>
                  <button
                    type="button"
                    onClick={onPreviousSource}
                    className="rounded px-2 py-1 text-[11px] text-zinc-200 transition hover:bg-white/10 hover:text-white"
                    title="Onceki Kanal"
                  >
                    ◀
                  </button>
                  <button
                    type="button"
                    onClick={onReloadActiveSource}
                    className="rounded px-2 py-1 text-[11px] text-cyan-200 transition hover:bg-white/10"
                    title="Yayini Yenile (R)"
                  >
                    ↻
                  </button>
                  <button
                    type="button"
                    onClick={onNextSource}
                    className="rounded px-2 py-1 text-[11px] text-zinc-200 transition hover:bg-white/10 hover:text-white"
                    title="Sonraki Kanal"
                  >
                    ▶
                  </button>
                </>
              )}

              {supportsContainerFullscreen && (
                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  className="rounded px-2 py-1 text-[11px] font-medium text-white transition hover:bg-white/15"
                  title={isFullscreen ? 'Tam ekrandan cik (Esc)' : 'Tam ekran yap (Cift tiklama)'}
                >
                  {isFullscreen ? '✕ Tam Ekrandan Cik' : '⛶ Tam Ekran'}
                </button>
              )}
            </div>
          )}

          {channelNumberOsd && (
            <div className="pointer-events-none absolute right-6 top-14 z-40 rounded-xl border border-cyan-400/50 bg-black/90 px-5 py-2.5 text-lg font-semibold tracking-wide text-cyan-200 shadow-2xl">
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
                className="absolute bottom-14 left-5 z-30 flex items-center gap-2.5 rounded-xl border border-amber-400/80 bg-black/90 px-4 py-2.5 text-sm font-semibold text-amber-200 shadow-2xl transition hover:scale-[1.02] hover:border-amber-300 hover:bg-amber-400 hover:text-zinc-950"
              >
                <span>🔇</span>
                <span>Sesi Acmak Icin Tiklayin (OK)</span>
              </button>
            )}

          {floatingOverlayText && playerState !== 'failed' && (
            <div
              className={`pointer-events-none absolute bottom-4 right-4 z-30 max-w-md rounded-lg border px-3.5 py-2 text-xs shadow-xl backdrop-blur-sm ${
                isReconnecting
                  ? 'animate-pulse border-amber-400/60 bg-black/90 text-amber-200'
                  : recoveryNotice
                  ? 'border-emerald-400/50 bg-black/90 text-emerald-200'
                  : 'border-zinc-700/80 bg-black/85 text-cyan-200'
              }`}
            >
              {floatingOverlayText}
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
              Kanal listesinden bir yayin secin.
            </div>
          )}
        </div>

        {!isMultiView && canViewContent && playerState === 'failed' && activeSource && (
          <div className="shrink-0 border-t border-zinc-800 bg-zinc-950/90 px-4 py-2.5">
            <p className="text-xs text-rose-300">{playerMessage}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onReloadActiveSource}
                className="rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-cyan-400"
              >
                ↻ Yayini Yenile
              </button>
              {activeVariantCount > 1 && (
                <button
                  type="button"
                  onClick={() => onSelectVariant(nextVariantIndex)}
                  className="rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-300"
                >
                  {getSourceVariantLabel(nextVariantIndex)} Linkine Gec
                </button>
              )}
              <button
                type="button"
                onClick={onOpenActiveSourceInNewTab}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-100 transition hover:border-zinc-500"
              >
                Yeni Sekmede Ac
              </button>
              <button
                type="button"
                onClick={onPreviousSource}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:border-zinc-500"
              >
                Onceki
              </button>
              <button
                type="button"
                onClick={onNextSource}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:border-zinc-500"
              >
                Sonraki
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
