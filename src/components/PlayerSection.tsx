import {
  ChangeEvent,
  MutableRefObject,
  RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  CinemaSubtitleTrack,
  LeftPanelMode,
  MultiViewMode,
  PlayerLiveActionsHandle,
  PlayerLiveSummary,
  PlayerState,
  StreamSource,
  TvFocusArea,
  TvPlayerControl,
  WorkspaceMode,
} from '../types/stream';
import {
  convertSrtOrVttTextToVttBlobUrl,
  decodeSubtitleBytesWithTurkishFallback,
  formatDurationClock,
  getVodSubtitleDefaultMode,
  isCinemaVirtualSourceId,
  loadRemoteSubtitleDecodedText,
  parseSeasonEpisodeTag,
  resolveAutoSubtitlesForVodSource,
  setVodSubtitleDefaultMode,
  type VodSubtitleDefaultMode,
} from '../utils/cinemaHelpers';
import {
  detectClientOsPlatform,
  downloadWindowsVlcBridgeInstallerBat,
  getAutoExternalLaunchEnabled,
  getExternalPlayerShortActionLabel,
  getPreferredExternalPlayer,
  isWindowsVlcBridgeMarkedInstalled,
  launchStreamInExternalPlayer,
  probeLocalWindowsVlcDaemon,
  setAutoExternalLaunchEnabled,
  setPreferredExternalPlayer,
  triggerEmergencyM3uDownload,
  type ExternalPlayerKind,
} from '../utils/externalPlayerLauncher';
import {
  getActiveLocalEngineKind,
  getDetectedLanPcBridgeOrigin,
  getSavedManualLanPcOrigin,
  getStarfishPlaybackSnapshot,
  isStarfishNodeProxyUp,
  isTvStarfishShellActive,
  isVercelQuotaShieldEnabled,
  probeLocalStreamEngines,
  sendStarfishControl,
  sendStarfishLoad,
  sendStarfishRect,
  sendStarfishSubtitle,
  setSavedManualLanPcOrigin,
  setVercelQuotaShieldEnabled,
  subscribeLocalEngineState,
  subscribeStarfishEvents,
  syncQuotaShieldAdminAccess,
  type LocalEngineKind,
} from '../utils/localStreamEngine';
import { getRememberedRoute, rememberWorkingRoute } from '../utils/decoderMemory';
import { unwrapExternalStreamWithMeta } from '../utils/huhuHelpers';
import { isEphemeralSourceId } from '../utils/instantLinkHelpers';
import { isIptvVirtualSourceId, isTurkishDubbedVariantLabel } from '../utils/iptvHelpers';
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
  getVodSeekStepSeconds,
  readDecodedFrameCount,
  sanitizeVodSeekStepSeconds,
  setPlayerModeOverride,
  setStreamInfoOsdMode,
  setVodSeekStepSeconds,
  VOD_SEEK_PRESET_SECONDS,
  type PlayerModeOverride,
  type StreamInfoOsdMode,
  normalizeSocialVideoWatchToEmbedUrl,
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
  workspaceMode?: WorkspaceMode;
  onReturnToCinemaCatalog?: () => void;
  onReturnToIptvCatalog?: () => void;
  initialResumePositionSec?: number;
  isSearchingCrossBackups?: boolean;
  onCinemaProgressUpdate?: (report: {
    sourceId: string;
    variantIndex: number;
    positionSec: number;
    durationSec: number;
  }) => void;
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
  onReportLiveTelemetry?: (report: {
    sourceId: string;
    variantIndex: number;
    fps: number | null;
    resolution?: string;
  }) => void;
  playerContainerRef: RefObject<HTMLDivElement | null>;
  videoRef: RefObject<HTMLVideoElement | null>;
  iframeRef: RefObject<HTMLIFrameElement | null>;
};

export function PlayerSection({
  workspaceMode = 'live',
  onReturnToCinemaCatalog,
  onReturnToIptvCatalog,
  initialResumePositionSec = 0,
  isSearchingCrossBackups = false,
  onCinemaProgressUpdate,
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
  onReportLiveTelemetry,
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
  const [isBannerMounted, setIsBannerMounted] = useState(false);
  const [isAlwaysModeTemporarilyHidden, setIsAlwaysModeTemporarilyHidden] = useState(false);
  const [bannerClockText, setBannerClockText] = useState('');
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

  const clientOsPlatform = useMemo(() => detectClientOsPlatform(), []);
  const [autoExternalEnabled, setAutoExternalEnabledState] = useState<boolean>(() =>
    getAutoExternalLaunchEnabled(),
  );
  const [preferredExtPlayer, setPreferredExtPlayerState] = useState<ExternalPlayerKind>(() =>
    getPreferredExternalPlayer(),
  );
  const [winVlcBridgeReady, setWinVlcBridgeReadyState] = useState<boolean>(() =>
    isWindowsVlcBridgeMarkedInstalled(),
  );
  const [isLocalVlcDaemonOnline, setIsLocalVlcDaemonOnline] = useState<boolean>(false);
  const [localEngineKind, setLocalEngineKind] = useState<LocalEngineKind>(() =>
    getActiveLocalEngineKind(),
  );
  const [lanPcBridgeOrigin, setLanPcBridgeOrigin] = useState<string>(() =>
    getDetectedLanPcBridgeOrigin(),
  );
  const [manualLanPcDraft, setManualLanPcDraft] = useState<string>(() =>
    getSavedManualLanPcOrigin().replace(/^https?:\/\//i, '').replace(/:47831$/, ''),
  );
  const [quotaShieldEnabled, setQuotaShieldEnabled] = useState<boolean>(() =>
    isVercelQuotaShieldEnabled(),
  );
  const [externalHandoff, setExternalHandoff] = useState<{
    playerLabel: string;
    reason: 'manual' | 'failed' | 'black_video';
    confirmedLaunched: boolean;
    needsMobileTapConfirm: boolean;
    showWindowsSetupHint: boolean;
    errorMessage?: string;
  } | null>(null);
  const isExternalHandoffActive = Boolean(externalHandoff);
  const autoLaunchedAttemptKeyRef = useRef<string>('');
  const autoExternalEnabledLiveRef = useRef<boolean>(autoExternalEnabled);
  autoExternalEnabledLiveRef.current = autoExternalEnabled;

  const [isBlackVideoCodecWarning, setIsBlackVideoCodecWarning] = useState(false);
  const [isBlackVideoWarningDismissed, setIsBlackVideoWarningDismissed] = useState(false);
  const [isExternalMenuOpen, setIsExternalMenuOpen] = useState(false);
  const externalMenuRef = useRef<HTMLDivElement | null>(null);
  const triedBlackVideoVariantsRef = useRef<Set<number>>(new Set());
  const activeVariantIndexLiveRef = useRef<number>(activeVariantIndex);
  activeVariantIndexLiveRef.current = activeVariantIndex;
  const activeVariantCountLiveRef = useRef<number>(activeVariantCount);
  activeVariantCountLiveRef.current = activeVariantCount;
  const onSelectVariantLiveRef = useRef(onSelectVariant);
  onSelectVariantLiveRef.current = onSelectVariant;

  const [vodSeekStepSec, setVodSeekStepSecState] = useState<number>(() =>
    getVodSeekStepSeconds(),
  );
  const [customSeekDraft, setCustomSeekDraft] = useState<string>(() =>
    String(getVodSeekStepSeconds()),
  );
  const [isSeekMenuOpen, setIsSeekMenuOpen] = useState<boolean>(false);
  const [isFiniteSeekableVod, setIsFiniteSeekableVod] = useState<boolean>(false);
  const seekMenuRef = useRef<HTMLDivElement | null>(null);
  const coalescedSeekTimerRef = useRef<number | null>(null);
  const coalescedSeekTargetRef = useRef<number | null>(null);
  const coalescedSeekDeltaRef = useRef<number>(0);

  const [isSubtitleMenuOpen, setIsSubtitleMenuOpen] = useState(false);
  const [activeSubtitleKey, setActiveSubtitleKey] = useState<string>('off');
  const [activeSubtitleLabel, setActiveSubtitleLabel] = useState<string>('Turkce');
  const [subtitleBlobUrl, setSubtitleBlobUrl] = useState<string>('');
  const [subtitleRawText, setSubtitleRawText] = useState<string>('');
  const [subtitleOffsetSec, setSubtitleOffsetSec] = useState<number>(0);
  const [isResolvingAutoSubs, setIsResolvingAutoSubs] = useState<boolean>(false);
  const [vodSubDefaultMode, setVodSubDefaultModeState] = useState<VodSubtitleDefaultMode>(() =>
    getVodSubtitleDefaultMode(),
  );
  const [customSubUrlInput, setCustomSubUrlInput] = useState<string>('');
  const [isLoadingSubtitle, setIsLoadingSubtitle] = useState(false);
  const [subtitleFeedback, setSubtitleFeedback] = useState<string>('');
  const subtitleMenuRef = useRef<HTMLDivElement | null>(null);
  const subtitleBlobUrlRef = useRef<string>('');
  const userManuallyTouchedSubForSourceRef = useRef<string>('');
  const appliedResumeKeyRef = useRef<string>('');
  const lastProgressSavedAtRef = useRef<number>(0);
  const lastValidVodPosRef = useRef<{ pos: number; dur: number }>({ pos: 0, dur: 0 });
  const cinemaProgressCallbackRef = useRef(onCinemaProgressUpdate);
  cinemaProgressCallbackRef.current = onCinemaProgressUpdate;

  const isCinemaWorkspace = workspaceMode === 'cinema';
  const isIptvWorkspace = workspaceMode === 'iptv';
  const customVariantLabels = activeSource?.cinemaMeta?.variantLabels;
  const [autoOpenSubtitles, setAutoOpenSubtitles] = useState<CinemaSubtitleTrack[]>([]);
  const savedCinemaSubtitles = activeSource?.cinemaMeta?.subtitles ?? [];
  const allAvailableSubtitles = [...savedCinemaSubtitles, ...autoOpenSubtitles];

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

  useEffect(() => {
    if (!isSubtitleMenuOpen) return;

    function handleSubOutside(event: MouseEvent) {
      const target = event.target as Node | null;
      if (subtitleMenuRef.current && target && !subtitleMenuRef.current.contains(target)) {
        setIsSubtitleMenuOpen(false);
      }
    }

    function handleSubEsc(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsSubtitleMenuOpen(false);
      }
    }

    document.addEventListener('mousedown', handleSubOutside);
    window.addEventListener('keydown', handleSubEsc);
    return () => {
      document.removeEventListener('mousedown', handleSubOutside);
      window.removeEventListener('keydown', handleSubEsc);
    };
  }, [isSubtitleMenuOpen]);

  useEffect(() => {
    if (!isExternalMenuOpen) return;

    function handleExtOutside(event: MouseEvent) {
      const target = event.target as Node | null;
      if (externalMenuRef.current && target && !externalMenuRef.current.contains(target)) {
        setIsExternalMenuOpen(false);
      }
    }

    function handleExtEsc(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsExternalMenuOpen(false);
      }
    }

    document.addEventListener('mousedown', handleExtOutside);
    window.addEventListener('keydown', handleExtEsc);
    return () => {
      document.removeEventListener('mousedown', handleExtOutside);
      window.removeEventListener('keydown', handleExtEsc);
    };
  }, [isExternalMenuOpen]);

  useEffect(() => {
    if (!isSeekMenuOpen) return;

    function handleSeekOutside(event: MouseEvent) {
      const target = event.target as Node | null;
      if (seekMenuRef.current && target && !seekMenuRef.current.contains(target)) {
        setIsSeekMenuOpen(false);
      }
    }

    function handleSeekEsc(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsSeekMenuOpen(false);
      }
    }

    document.addEventListener('mousedown', handleSeekOutside);
    window.addEventListener('keydown', handleSeekEsc);
    return () => {
      document.removeEventListener('mousedown', handleSeekOutside);
      window.removeEventListener('keydown', handleSeekEsc);
    };
  }, [isSeekMenuOpen]);

  useEffect(() => {
    if (coalescedSeekTimerRef.current !== null) {
      window.clearTimeout(coalescedSeekTimerRef.current);
      coalescedSeekTimerRef.current = null;
    }
    coalescedSeekTargetRef.current = null;
    coalescedSeekDeltaRef.current = 0;
    setIsFiniteSeekableVod(false);
  }, [activeSource?.id, activeSource?.url, reloadNonce]);

  useEffect(() => {
    triedBlackVideoVariantsRef.current = new Set([activeVariantIndexLiveRef.current]);
  }, [activeSource?.id]);

  useEffect(() => {
    setIsBlackVideoCodecWarning(false);
    setIsBlackVideoWarningDismissed(false);
    setExternalHandoff(null);
  }, [activeSource?.id, activeSource?.url, reloadNonce]);

  useEffect(() => {
    syncQuotaShieldAdminAccess(isAdmin);
    setQuotaShieldEnabled(isVercelQuotaShieldEnabled());
  }, [isAdmin]);

  useEffect(() => {
    const unsubscribe = subscribeLocalEngineState(() => {
      setLocalEngineKind(getActiveLocalEngineKind());
      setLanPcBridgeOrigin(getDetectedLanPcBridgeOrigin());
      setQuotaShieldEnabled(isVercelQuotaShieldEnabled());
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    let cancelled = false;

    const checkLocalEngines = async () => {
      if (clientOsPlatform === 'windows') {
        const alive = await probeLocalWindowsVlcDaemon(550);
        if (!cancelled) {
          setIsLocalVlcDaemonOnline(alive);
          if (alive) {
            setWinVlcBridgeReadyState(true);
          }
        }
      }
      const engineRes = await probeLocalStreamEngines(600);
      if (!cancelled) {
        setLocalEngineKind(engineRes.kind);
      }
    };

    void checkLocalEngines();
    const onFocus = () => {
      void checkLocalEngines();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
    };
  }, [clientOsPlatform]);

  const replaceSubtitleBlob = useCallback((nextBlobUrl: string) => {
    if (subtitleBlobUrlRef.current) {
      URL.revokeObjectURL(subtitleBlobUrlRef.current);
    }
    subtitleBlobUrlRef.current = nextBlobUrl;
    setSubtitleBlobUrl(nextBlobUrl);
  }, []);

  useEffect(() => {
    return () => {
      if (subtitleBlobUrlRef.current) {
        URL.revokeObjectURL(subtitleBlobUrlRef.current);
        subtitleBlobUrlRef.current = '';
      }
    };
  }, []);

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
  const bannerUnmountTimerRef = useRef<number | null>(null);
  const videoHoverTimerRef = useRef<number | null>(null);
  const lastStageWakeAtRef = useRef(0);
  const lastHoverWakeAtRef = useRef(0);
  const isStageUiVisibleRef = useRef(isStageUiVisible);
  isStageUiVisibleRef.current = isStageUiVisible;
  const isVideoHoverActiveRef = useRef(isVideoHoverActive);
  isVideoHoverActiveRef.current = isVideoHoverActive;
  const playerStateLiveRef = useRef(playerState);
  playerStateLiveRef.current = playerState;
  const reportTelemetryRef = useRef(onReportLiveTelemetry);
  reportTelemetryRef.current = onReportLiveTelemetry;
  const prevFullscreenRef = useRef(isFullscreen);
  const prevStageModeRef = useRef(isOledStageMode);
  const lastAnnouncedResRef = useRef('');
  const streamInfoOsdModeRef = useRef<StreamInfoOsdMode>(streamInfoOsdMode);
  streamInfoOsdModeRef.current = streamInfoOsdMode;

  const supportsContainerFullscreen =
    typeof document !== 'undefined' &&
    Boolean(
      document.documentElement?.requestFullscreen ||
        (document.documentElement as HTMLElement & { webkitRequestFullscreen?: unknown })
          ?.webkitRequestFullscreen,
    );

  const wakeStageUi = useCallback(() => {
    const now = Date.now();
    if (isStageUiVisibleRef.current && now - lastStageWakeAtRef.current < 450) {
      return;
    }
    lastStageWakeAtRef.current = now;
    if (!isStageUiVisibleRef.current) {
      setIsStageUiVisible(true);
    }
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

  const clearBannerUnmountTimer = useCallback(() => {
    if (bannerUnmountTimerRef.current !== null) {
      window.clearTimeout(bannerUnmountTimerRef.current);
      bannerUnmountTimerRef.current = null;
    }
  }, []);

  const clearVideoHoverTimer = useCallback(() => {
    if (videoHoverTimerRef.current !== null) {
      window.clearTimeout(videoHoverTimerRef.current);
      videoHoverTimerRef.current = null;
    }
  }, []);

  const wakeVideoHoverUi = useCallback(() => {
    const now = Date.now();
    if (isVideoHoverActiveRef.current && now - lastHoverWakeAtRef.current < 450) {
      return;
    }
    lastHoverWakeAtRef.current = now;
    if (!isVideoHoverActiveRef.current) {
      setIsVideoHoverActive(true);
    }
    clearVideoHoverTimer();
    videoHoverTimerRef.current = window.setTimeout(() => {
      setIsVideoHoverActive(false);
      videoHoverTimerRef.current = null;
    }, 2800);
  }, [clearVideoHoverTimer]);

  const hideVideoHoverUi = useCallback(() => {
    clearVideoHoverTimer();
    if (isVideoHoverActiveRef.current) {
      setIsVideoHoverActive(false);
    }
  }, [clearVideoHoverTimer]);

  const readCurrentClockText = useCallback((): string => {
    return new Date().toLocaleTimeString('tr-TR', {
      hour: '2-digit',
      minute: '2-digit',
    });
  }, []);

  const hideStreamInfoBanner = useCallback(() => {
    clearStartupInfoTimer();
    setIsStartupInfoVisible(false);
    clearBannerUnmountTimer();
    bannerUnmountTimerRef.current = window.setTimeout(() => {
      setIsBannerMounted(false);
      bannerUnmountTimerRef.current = null;
    }, 280);
  }, [clearBannerUnmountTimer, clearStartupInfoTimer]);

  const showTemporaryStreamInfo = useCallback(
    (durationMs = 8500) => {
      clearStartupInfoTimer();
      clearBannerUnmountTimer();
      setIsAlwaysModeTemporarilyHidden(false);
      setBannerClockText(readCurrentClockText());
      setIsBannerMounted(true);
      setIsStartupInfoVisible(true);
      startupInfoTimerRef.current = window.setTimeout(() => {
        setIsStartupInfoVisible(false);
        startupInfoTimerRef.current = null;
        bannerUnmountTimerRef.current = window.setTimeout(() => {
          if (streamInfoOsdModeRef.current !== 'always') {
            setIsBannerMounted(false);
          }
          bannerUnmountTimerRef.current = null;
        }, 280);
      }, durationMs);
    },
    [clearBannerUnmountTimer, clearStartupInfoTimer, readCurrentClockText],
  );

  const handleChangeStreamInfoOsdMode = useCallback(
    (nextMode: StreamInfoOsdMode) => {
      setStreamInfoOsdMode(nextMode);
      setStreamInfoOsdModeState(nextMode);
      setIsAlwaysModeTemporarilyHidden(false);
      if (nextMode === 'off') {
        hideStreamInfoBanner();
      } else if (nextMode === 'always') {
        clearStartupInfoTimer();
        clearBannerUnmountTimer();
        setBannerClockText(readCurrentClockText());
        setIsBannerMounted(true);
        setIsStartupInfoVisible(true);
      } else {
        showTemporaryStreamInfo(8500);
      }
    },
    [
      clearBannerUnmountTimer,
      clearStartupInfoTimer,
      hideStreamInfoBanner,
      readCurrentClockText,
      showTemporaryStreamInfo,
    ],
  );

  const handleToggleSatelliteInfoBanner = useCallback(() => {
    if (isMultiView || !canViewContent || !activeSource?.enabled) return;

    if (streamInfoOsdModeRef.current === 'always') {
      setIsAlwaysModeTemporarilyHidden((prev) => {
        const nextHidden = !prev;
        if (!nextHidden) {
          setBannerClockText(readCurrentClockText());
          setIsBannerMounted(true);
        }
        return nextHidden;
      });
      return;
    }

    if (isStartupInfoVisible) {
      hideStreamInfoBanner();
    } else {
      showTemporaryStreamInfo(8500);
    }
  }, [
    activeSource?.enabled,
    canViewContent,
    hideStreamInfoBanner,
    isMultiView,
    isStartupInfoVisible,
    readCurrentClockText,
    showTemporaryStreamInfo,
  ]);

  useEffect(() => {
    return () => {
      if (actionNoticeTimerRef.current !== null) {
        window.clearTimeout(actionNoticeTimerRef.current);
      }
      clearRecoveryTimer();
      clearStartupInfoTimer();
      clearBannerUnmountTimer();
      clearVideoHoverTimer();
    };
  }, [
    clearBannerUnmountTimer,
    clearRecoveryTimer,
    clearStartupInfoTimer,
    clearVideoHoverTimer,
  ]);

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
    : modeOverride === 'iframe'
    ? 'iframe'
    : modeOverride === 'video' || isIptvVirtualSourceId(activeSource.id) || isIptvWorkspace
    ? 'video'
    : detectAutoPlaybackMode(activeSource.url);

  const [forceStarfishForUrl, setForceStarfishForUrl] = useState<string>('');
  const [bypassStarfishForUrl, setBypassStarfishForUrl] = useState<string>('');

  const isStarfishShellMode =
    localEngineKind === 'webos-starfish' || isTvStarfishShellActive();

  const prefersDirectStarfish = useMemo(() => {
    if (!isStarfishShellMode || !activeSource?.url) return false;
    const raw = activeSource.url.trim();

    // Akilli Cozucu Hafizasi: Bu kanal daha once Starfish/PC VLC katmaninda goruntu verdiyse hic beklemeden dogrudan ac!
    const rememberedRoute = getRememberedRoute(raw);
    if (rememberedRoute === 'starfish') {
      return true;
    }

    const unwrapped = unwrapExternalStreamWithMeta(raw);
    const cleanTarget = (unwrapped.url || raw).trim();
    const pathOnly = cleanTarget.split('?')[0].toLowerCase();

    const looksDirectVod =
      /\.(?:mp4|mkv|avi|mov|m4v|webm)$/.test(pathOnly) ||
      /\/(?:movie|series)\//i.test(pathOnly) ||
      /#izle_fmt=mp4\b/i.test(raw);
    if (looksDirectVod && (!unwrapped.referer || pathOnly.endsWith('.mkv'))) {
      return true;
    }

    if (/^http:\/\//i.test(cleanTarget) && isVercelQuotaShieldEnabled()) {
      try {
        const parsed = new URL(cleanTarget);
        const port = parsed.port ? Number(parsed.port) : 80;
        const cfSafePorts = [80, 8080, 8880, 2052, 2082, 2086, 2095];
        if (!cfSafePorts.includes(port)) {
          return true;
        }
      } catch {
        return false;
      }
    }
    return false;
  }, [activeSource?.url, isStarfishShellMode, quotaShieldEnabled]);

  const activeSourceUrlKey = activeSource?.url ?? '';
  const isStarfishVideoActive =
    isStarfishShellMode &&
    !isMultiView &&
    canViewContent &&
    Boolean(activeSource?.enabled) &&
    effectivePlaybackMode === 'video' &&
    !isExternalHandoffActive &&
    Boolean(activeSourceUrlKey) &&
    bypassStarfishForUrl !== activeSourceUrlKey &&
    (prefersDirectStarfish || forceStarfishForUrl === activeSourceUrlKey);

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
      streamInfoOsdModeRef.current === 'startup'
    ) {
      showTemporaryStreamInfo(7500);
    }
  }, [
    isFullscreen,
    isOledStageMode,
    isMultiView,
    canViewContent,
    activeSource?.enabled,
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
    setVideoResolution(effectivePlaybackMode === 'video' ? '-' : 'Web Yayini');
    setVideoQualityTier('');
    setVideoFps(effectivePlaybackMode === 'video' ? '-' : 'Harici Oynatici');
    setNumericFps(null);
    setIsAutoplayMuted(false);
    setIsReconnecting(false);
    setRecoveryNotice('');
    clearRecoveryTimer();

    const isVodStartup =
      isCinemaWorkspace ||
      activeSource?.category === 'cinema_vod' ||
      activeSource?.category === 'film' ||
      /\.(?:mp4|mkv|avi|mov|m4v|webm)(?:$|[?#])/i.test(activeSource?.url || '') ||
      /\/(?:movie|series)\//i.test(activeSource?.url || '');

    if (!isMultiView && canViewContent && activeSource?.enabled) {
      if (streamInfoOsdModeRef.current === 'always') {
        clearStartupInfoTimer();
        clearBannerUnmountTimer();
        setIsAlwaysModeTemporarilyHidden(false);
        setBannerClockText(readCurrentClockText());
        setIsBannerMounted(true);
        setIsStartupInfoVisible(true);
      } else if (streamInfoOsdModeRef.current === 'startup' || isVodStartup) {
        showTemporaryStreamInfo(8500);
      } else {
        hideStreamInfoBanner();
      }
    } else {
      hideStreamInfoBanner();
    }
  }, [
    activeSource?.id,
    activeSource?.url,
    activeSource?.enabled,
    canViewContent,
    isMultiView,
    effectivePlaybackMode,
    reloadNonce,
    clearBannerUnmountTimer,
    clearRecoveryTimer,
    clearStartupInfoTimer,
    hideStreamInfoBanner,
    readCurrentClockText,
    showTemporaryStreamInfo,
  ]);

  const activateRemoteSubtitleTrack = useCallback(
    async (subUrl: string, label: string, key: string, isManualUserAction = false) => {
      if (isManualUserAction && activeSource?.id) {
        userManuallyTouchedSubForSourceRef.current = activeSource.id;
      }
      setSubtitleFeedback('');
      setIsLoadingSubtitle(true);
      try {
        const decodedText = await loadRemoteSubtitleDecodedText(subUrl);
        const blobUrl = convertSrtOrVttTextToVttBlobUrl(decodedText, 0);
        if (!blobUrl) {
          throw new Error('Altyazi icerigi bos.');
        }
        setSubtitleRawText(decodedText);
        setSubtitleOffsetSec(0);
        replaceSubtitleBlob(blobUrl);
        setActiveSubtitleLabel(label || 'Turkce');
        setActiveSubtitleKey(key);
        setSubtitleFeedback(`✓ "${label}" altyazisi aktif.`);
      } catch (err) {
        setSubtitleFeedback(
          err instanceof Error ? `Altyazi yuklenemedi: ${err.message}` : 'Altyazi yuklenemedi.',
        );
      } finally {
        setIsLoadingSubtitle(false);
      }
    },
    [activeSource?.id, replaceSubtitleBlob],
  );

  const disableSubtitles = useCallback(
    (isManualUserAction = true) => {
      if (isManualUserAction && activeSource?.id) {
        userManuallyTouchedSubForSourceRef.current = activeSource.id;
      }
      setSubtitleRawText('');
      setSubtitleOffsetSec(0);
      replaceSubtitleBlob('');
      setActiveSubtitleKey('off');
      if (isManualUserAction) {
        setSubtitleFeedback('Altyazi kapatildi.');
      }
    },
    [activeSource?.id, replaceSubtitleBlob],
  );

  const handleAdjustSubtitleOffset = useCallback(
    (deltaSec: number, resetToZero = false) => {
      if (!subtitleRawText) return;
      const nextOffset = resetToZero
        ? 0
        : Math.max(-30, Math.min(30, Math.round((subtitleOffsetSec + deltaSec) * 10) / 10));
      const nextBlob = convertSrtOrVttTextToVttBlobUrl(subtitleRawText, nextOffset);
      if (!nextBlob) return;
      setSubtitleOffsetSec(nextOffset);
      replaceSubtitleBlob(nextBlob);
      const sign = nextOffset > 0 ? '+' : '';
      setSubtitleFeedback(
        nextOffset === 0
          ? '⏱️ Altyazi senkronu sifirlandi (0.0 sn).'
          : `⏱️ Altyazi senkronu: ${sign}${nextOffset.toFixed(1)} sn`,
      );
    },
    [replaceSubtitleBlob, subtitleOffsetSec, subtitleRawText],
  );

  const handleChangeVodSubDefaultMode = useCallback(
    (nextMode: VodSubtitleDefaultMode) => {
      setVodSubtitleDefaultMode(nextMode);
      setVodSubDefaultModeState(nextMode);
      if (nextMode === 'manual') {
        setSubtitleFeedback('Varsayilan: Altyazilar menude hazir bekler, sen secince acilir.');
        return;
      }
      const activeVarLabel =
        activeSource?.cinemaMeta?.variantLabels?.[activeVariantIndex] || activeSource?.name || '';
      const isDubbedNow = isTurkishDubbedVariantLabel(activeVarLabel);
      if (nextMode === 'smart_tr' && isDubbedNow) {
        setSubtitleFeedback('Varsayilan: Akilli TR (Dublajli kopyada kapali, orijinalde otomatik TR).');
        return;
      }
      if (activeSubtitleKey === 'off') {
        const savedSubs = activeSource?.cinemaMeta?.subtitles ?? [];
        const combined = [...savedSubs, ...autoOpenSubtitles];
        const firstTrIdx = combined.findIndex((s) => s.lang.toLowerCase().startsWith('tr'));
        if (firstTrIdx >= 0) {
          const target = combined[firstTrIdx];
          void activateRemoteSubtitleTrack(target.url, target.label, `saved-${firstTrIdx}`, false);
          return;
        }
      }
      setSubtitleFeedback(
        nextMode === 'always_tr'
          ? 'Varsayilan: Her VOD acilisinda ilk Turkce altyazi otomatik acilir.'
          : 'Varsayilan: Akilli TR (Dublajsiz VOD acilisinda Turkce altyazi otomatik acilir).',
      );
    },
    [
      activateRemoteSubtitleTrack,
      activeSource?.cinemaMeta?.subtitles,
      activeSource?.cinemaMeta?.variantLabels,
      activeSource?.name,
      activeSubtitleKey,
      activeVariantIndex,
      autoOpenSubtitles,
    ],
  );

  const handleLocalSubtitleFileChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;
      if (activeSource?.id) {
        userManuallyTouchedSubForSourceRef.current = activeSource.id;
      }
      setSubtitleFeedback('');
      try {
        const buf = await file.arrayBuffer();
        const decoded = decodeSubtitleBytesWithTurkishFallback(buf);
        const blobUrl = convertSrtOrVttTextToVttBlobUrl(decoded, 0);
        if (!blobUrl) {
          setSubtitleFeedback('Secilen altyazi dosyasi bos veya gecersiz.');
          return;
        }
        const cleanName = file.name.replace(/\.(srt|vtt|txt)$/i, '').slice(0, 28) || 'Yerel Altyazi';
        setSubtitleRawText(decoded);
        setSubtitleOffsetSec(0);
        replaceSubtitleBlob(blobUrl);
        setActiveSubtitleLabel(cleanName);
        setActiveSubtitleKey('local-file');
        setSubtitleFeedback(`✓ "${file.name}" altyazisi yuklendi.`);
      } catch {
        setSubtitleFeedback('Altyazi dosyasi okunamadi.');
      }
    },
    [activeSource?.id, replaceSubtitleBlob],
  );

  const lastSubResetSourceIdRef = useRef<string>('');
  const attemptedAutoSubFetchIdsRef = useRef<Set<string>>(new Set());
  const failedAutoSubUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const curId = activeSource?.id || '';
    if (lastSubResetSourceIdRef.current !== curId) {
      lastSubResetSourceIdRef.current = curId;
      userManuallyTouchedSubForSourceRef.current = '';
      failedAutoSubUrlsRef.current = new Set();
      setSubtitleRawText('');
      setSubtitleOffsetSec(0);
      replaceSubtitleBlob('');
      setActiveSubtitleKey('off');
      setSubtitleFeedback('');
      setAutoOpenSubtitles([]);
      setIsResolvingAutoSubs(false);
    }

    if (!activeSource?.enabled || effectivePlaybackMode !== 'video') {
      return;
    }

    const rawActiveUrl = activeSource.url || '';
    const looksUrlVod =
      /\.(?:mp4|mkv|avi|mov|m4v|webm)(?:$|[?#])/i.test(rawActiveUrl) ||
      /\/(?:movie|series)\//i.test(rawActiveUrl) ||
      /#izle_fmt=mp4\b/i.test(rawActiveUrl);

    const isVodCapableSource =
      isCinemaWorkspace ||
      activeSource.category === 'cinema_vod' ||
      activeSource.category === 'film' ||
      looksUrlVod ||
      isFiniteSeekableVod ||
      Boolean(activeSource.cinemaMeta?.imdbId) ||
      Boolean(activeSource.cinemaMeta?.tmdbId);

    if (!isVodCapableSource) {
      return;
    }

    const fetchKey = `${activeSource.id}::${activeSource.name}::${activeSource.cinemaMeta?.imdbId || ''}::${activeSource.cinemaMeta?.tmdbId || ''}`;
    if (attemptedAutoSubFetchIdsRef.current.has(fetchKey)) {
      return;
    }
    attemptedAutoSubFetchIdsRef.current.add(fetchKey);
    if (attemptedAutoSubFetchIdsRef.current.size > 80) {
      const oldest = attemptedAutoSubFetchIdsRef.current.values().next().value;
      if (oldest) attemptedAutoSubFetchIdsRef.current.delete(oldest);
    }

    let cancelled = false;
    const seFromTitle = parseSeasonEpisodeTag(activeSource.name);
    const mediaType =
      activeSource.cinemaMeta?.mediaType === 'series' || seFromTitle ? 'series' : 'movie';

    setIsResolvingAutoSubs(true);
    void (async () => {
      const resolved = await resolveAutoSubtitlesForVodSource({
        title: activeSource.name,
        imdbId: activeSource.cinemaMeta?.imdbId,
        tmdbId: activeSource.cinemaMeta?.tmdbId,
        year: activeSource.cinemaMeta?.year,
        mediaType,
        season: seFromTitle?.season,
        episode: seFromTitle?.episode,
      });
      if (cancelled) return;
      setIsResolvingAutoSubs(false);
      setAutoOpenSubtitles(resolved.subtitles);
    })();

    return () => {
      cancelled = true;
    };
  }, [
    activeSource?.id,
    activeSource?.name,
    activeSource?.url,
    activeSource?.enabled,
    activeSource?.category,
    activeSource?.cinemaMeta?.imdbId,
    activeSource?.cinemaMeta?.tmdbId,
    activeSource?.cinemaMeta?.year,
    activeSource?.cinemaMeta?.mediaType,
    effectivePlaybackMode,
    isCinemaWorkspace,
    isFiniteSeekableVod,
    replaceSubtitleBlob,
  ]);

  useEffect(() => {
    if (!activeSource?.id || !activeSource.enabled || effectivePlaybackMode !== 'video') {
      return;
    }
    if (userManuallyTouchedSubForSourceRef.current === activeSource.id) {
      return;
    }

    const savedSubs = activeSource.cinemaMeta?.subtitles ?? [];
    const combinedSubs = [...savedSubs, ...autoOpenSubtitles];
    if (combinedSubs.length === 0) return;

    const currentPref = getVodSubtitleDefaultMode();
    if (currentPref === 'manual') {
      return;
    }

    const activeVarLabel =
      activeSource.cinemaMeta?.variantLabels?.[activeVariantIndex] || activeSource.name || '';
    const isDubbedVariant = isTurkishDubbedVariantLabel(activeVarLabel);

    if (currentPref === 'smart_tr' && isDubbedVariant) {
      if (activeSubtitleKey !== 'off') {
        disableSubtitles(false);
      }
      return;
    }

    if (activeSubtitleKey === 'off' && !isLoadingSubtitle) {
      const candidateIndices: number[] = [];
      combinedSubs.forEach((s, idx) => {
        if (
          s.lang.toLowerCase().startsWith('tr') &&
          !failedAutoSubUrlsRef.current.has(s.url)
        ) {
          candidateIndices.push(idx);
        }
      });
      if (candidateIndices.length === 0 && savedSubs.length > 0 && !failedAutoSubUrlsRef.current.has(savedSubs[0].url)) {
        candidateIndices.push(0);
      }

      if (candidateIndices.length > 0) {
        let cancelledAutoLoad = false;
        void (async () => {
          for (const idx of candidateIndices.slice(0, 3)) {
            if (cancelledAutoLoad) return;
            const chosen = combinedSubs[idx];
            try {
              setIsLoadingSubtitle(true);
              const decodedText = await loadRemoteSubtitleDecodedText(chosen.url);
              if (cancelledAutoLoad) return;
              const blobUrl = convertSrtOrVttTextToVttBlobUrl(decodedText, 0);
              if (!blobUrl) {
                failedAutoSubUrlsRef.current.add(chosen.url);
                continue;
              }
              setSubtitleRawText(decodedText);
              setSubtitleOffsetSec(0);
              replaceSubtitleBlob(blobUrl);
              setActiveSubtitleLabel(chosen.label || 'Türkçe');
              setActiveSubtitleKey(`saved-${idx}`);
              setSubtitleFeedback(`✓ "${chosen.label}" otomatik yüklendi.`);
              return;
            } catch {
              failedAutoSubUrlsRef.current.add(chosen.url);
            } finally {
              if (!cancelledAutoLoad) {
                setIsLoadingSubtitle(false);
              }
            }
          }
        })();
        return () => {
          cancelledAutoLoad = true;
        };
      }
    }
  }, [
    activateRemoteSubtitleTrack,
    activeSource?.cinemaMeta?.subtitles,
    activeSource?.cinemaMeta?.variantLabels,
    activeSource?.enabled,
    activeSource?.id,
    activeSource?.name,
    activeSubtitleKey,
    activeVariantIndex,
    autoOpenSubtitles,
    disableSubtitles,
    effectivePlaybackMode,
    vodSubDefaultMode,
  ]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !subtitleBlobUrl) return;
    const enableTrack = () => {
      for (let i = 0; i < video.textTracks.length; i += 1) {
        const track = video.textTracks[i];
        if (track.kind === 'subtitles' || track.kind === 'captions') {
          track.mode = 'showing';
        }
      }
    };
    enableTrack();
    const timer = window.setTimeout(enableTrack, 350);
    return () => window.clearTimeout(timer);
  }, [subtitleBlobUrl, videoRef]);

  useEffect(() => {
    if (
      isStarfishVideoActive ||
      isMultiView ||
      !activeSource ||
      !activeSource.enabled ||
      effectivePlaybackMode !== 'video' ||
      (activeSource.category !== 'cinema_vod' && !isCinemaWorkspace)
    ) {
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    lastValidVodPosRef.current = { pos: 0, dur: 0 };
    const sourceIdSnap = activeSource.id;
    const variantIdxSnap = activeVariantIndex;
    const resumeKey = `${sourceIdSnap}:${variantIdxSnap}:${reloadNonce}:${initialResumePositionSec}`;

    const tryApplyResumeSeek = () => {
      if (initialResumePositionSec <= 5) return;
      if (appliedResumeKeyRef.current === resumeKey) return;
      const dur = video.duration;
      if (!Number.isFinite(dur) || dur < 30 || dur > 86400 * 2) return;

      const safeTarget = Math.min(initialResumePositionSec, Math.max(0, dur - 10));
      if (safeTarget > 5) {
        try {
          video.currentTime = safeTarget;
          lastValidVodPosRef.current = { pos: safeTarget, dur };
          appliedResumeKeyRef.current = resumeKey;
          showActionNotice(`▶ Kaldigin yerden devam ediliyor (${formatDurationClock(safeTarget)})`);
        } catch {
          // Retry on canplay
        }
      }
    };

    const snapshotLivePos = () => {
      const dur = video.duration;
      const pos = video.currentTime;
      if (Number.isFinite(dur) && Number.isFinite(pos) && dur >= 30 && dur <= 86400 * 2 && pos > 1) {
        lastValidVodPosRef.current = { pos, dur };
      }
    };

    const emitProgress = (force: boolean) => {
      const now = Date.now();
      if (!force && now - lastProgressSavedAtRef.current < 4000) return;

      snapshotLivePos();
      let dur = video.duration;
      let pos = video.currentTime;
      // Oynaticidan cikilirken <video> sifirlandiysa (NaN / 0) hafizadaki son gecerli saniyeyi kaydet!
      if (!Number.isFinite(dur) || !Number.isFinite(pos) || dur < 30 || pos <= 1) {
        dur = lastValidVodPosRef.current.dur;
        pos = lastValidVodPosRef.current.pos;
      }
      if (!Number.isFinite(dur) || !Number.isFinite(pos) || dur < 30 || dur > 86400 * 2 || pos <= 1) {
        return;
      }
      lastProgressSavedAtRef.current = now;
      cinemaProgressCallbackRef.current?.({
        sourceId: sourceIdSnap,
        variantIndex: variantIdxSnap,
        positionSec: pos,
        durationSec: dur,
      });
    };

    const onTimeUpdate = () => emitProgress(false);
    const onPauseOrSeeked = () => emitProgress(true);

    video.addEventListener('loadedmetadata', tryApplyResumeSeek);
    video.addEventListener('canplay', tryApplyResumeSeek);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('seeked', onPauseOrSeeked);
    video.addEventListener('pause', onPauseOrSeeked);
    window.addEventListener('pagehide', onPauseOrSeeked);
    window.addEventListener('beforeunload', onPauseOrSeeked);

    if (video.readyState >= 1) {
      tryApplyResumeSeek();
    }

    return () => {
      emitProgress(true);
      video.removeEventListener('loadedmetadata', tryApplyResumeSeek);
      video.removeEventListener('canplay', tryApplyResumeSeek);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('seeked', onPauseOrSeeked);
      video.removeEventListener('pause', onPauseOrSeeked);
      window.removeEventListener('pagehide', onPauseOrSeeked);
      window.removeEventListener('beforeunload', onPauseOrSeeked);
    };
  }, [
    activeSource?.id,
    activeSource?.enabled,
    activeSource?.category,
    activeVariantIndex,
    effectivePlaybackMode,
    initialResumePositionSec,
    isCinemaWorkspace,
    isMultiView,
    reloadNonce,
    showActionNotice,
    videoRef,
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
            ? `${activeSource.name} (${getSourceVariantLabel(activeVariantIndex, customVariantLabels)})`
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
    customVariantLabels,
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

  const extStreamMeta = activeSource
    ? unwrapExternalStreamWithMeta(activeSource.url)
    : { streamUrl: '', referer: '' };
  const rawExternalStreamUrl = extStreamMeta.streamUrl;
  const rawExternalReferer = extStreamMeta.referer;

  const detachBrowserVideoForExternalPlayer = useCallback(() => {
    clearRecoveryTimer();
    setIsReconnecting(false);
    setRecoveryNotice('');
    streamControllerRef.current?.destroy();
    streamControllerRef.current = null;
    const vid = videoRef.current;
    if (vid) {
      try {
        vid.pause();
        vid.removeAttribute('src');
        vid.load();
      } catch {
        // Ignore media reset errors
      }
    }
  }, [clearRecoveryTimer, videoRef]);

  const executeExternalPlayerLaunch = useCallback(
    async (
      overridePlayer?: ExternalPlayerKind,
      reason: 'manual' | 'failed' | 'black_video' = 'manual',
    ) => {
      if (!activeSource || !rawExternalStreamUrl) return;
      const targetPlayer = overridePlayer ?? preferredExtPlayer;

      // KRITIK: launchStreamInExternalPlayer icinde senkron <a href="izlevlc://..."> tiklamasi
      // kullanici jestini kaybetmesin diye ONCE harici oynaticiyi tetikle, hemen pesinden video soketini bosalt!
      const launchPromise = launchStreamInExternalPlayer({
        rawStreamUrl: rawExternalStreamUrl,
        title: activeSource.name || 'Canli Yayin',
        referer: rawExternalReferer,
        player: targetPlayer,
        isAutoTriggered: reason !== 'manual',
      });

      detachBrowserVideoForExternalPlayer();
      setIsExternalMenuOpen(false);

      const res = await launchPromise;
      if (!res.ok) return;

      if (res.confirmedLaunched && clientOsPlatform === 'windows') {
        setIsLocalVlcDaemonOnline(true);
        setWinVlcBridgeReadyState(true);
      }

      setExternalHandoff({
        playerLabel: res.playerLabel,
        reason,
        confirmedLaunched: res.confirmedLaunched,
        needsMobileTapConfirm: res.needsMobileTapConfirm,
        showWindowsSetupHint: res.showWindowsSetupHint,
        errorMessage: res.errorMessage,
      });

      if (res.confirmedLaunched && !res.needsMobileTapConfirm) {
        showActionNotice(
          reason === 'manual'
            ? `🟠 ${res.playerLabel} penceresi acildi.`
            : `⚡ Yayin otomatik olarak ${res.playerLabel} uygulamasinda baslatildi.`,
        );
      }
    },
    [
      activeSource,
      clientOsPlatform,
      detachBrowserVideoForExternalPlayer,
      preferredExtPlayer,
      rawExternalReferer,
      rawExternalStreamUrl,
      showActionNotice,
    ],
  );

  const executeExternalLaunchLiveRef = useRef(executeExternalPlayerLaunch);
  executeExternalLaunchLiveRef.current = executeExternalPlayerLaunch;

  const handleToggleAutoExternalLaunch = useCallback(() => {
    setAutoExternalEnabledState((prev) => {
      const next = !prev;
      setAutoExternalLaunchEnabled(next);
      return next;
    });
  }, []);

  const handleSelectPreferredExtPlayer = useCallback((kind: ExternalPlayerKind) => {
    setPreferredExtPlayerState(kind);
    setPreferredExternalPlayer(kind);
  }, []);

  const handleDownloadWinVlcBridge = useCallback(() => {
    downloadWindowsVlcBridgeInstallerBat();
    showActionNotice(
      '⚙️ izle-vlc-yerel-akis-kur-v3.7.bat indirildi; calistirdiginiz anda Yerel Akis Motoru v3 + VLC servisi aktif olur!',
    );
  }, [showActionNotice]);

  const handleToggleQuotaShield = useCallback(() => {
    if (!isAdmin) return;
    const next = !isVercelQuotaShieldEnabled();
    setVercelQuotaShieldEnabled(next);
    setQuotaShieldEnabled(next);
    showActionNotice(
      next
        ? '🛡️ Vercel Kota Kalkani ACILDI (Agir video baytlari Vercel kotasindan gecmez).'
        : '⚠️ Vercel Kota Kalkani kapatildi (Ozel portlu yayinlar Vercel /api/stream kotasini kullanabilir).',
    );
  }, [isAdmin, showActionNotice]);

  const handleEmergencyM3uOpen = useCallback(() => {
    if (!activeSource || !rawExternalStreamUrl) return;
    detachBrowserVideoForExternalPlayer();
    setIsExternalMenuOpen(false);
    triggerEmergencyM3uDownload(rawExternalStreamUrl, activeSource.name || 'Canli Yayin');
    showActionNotice('📄 .m3u dosyasi indirildi; tiklayip VLC ile acabilirsiniz.');
  }, [activeSource, detachBrowserVideoForExternalPlayer, rawExternalStreamUrl, showActionNotice]);

  const handleResumeInBrowserPlayer = useCallback(() => {
    setExternalHandoff(null);
    onReloadActiveSource();
  }, [onReloadActiveSource]);

  const handleCopyRawStreamUrl = useCallback(() => {
    if (!rawExternalStreamUrl) return;
    void navigator.clipboard?.writeText(rawExternalStreamUrl);
    setIsExternalMenuOpen(false);
    showActionNotice(
      '✓ Ham yayin linki kopyalandi (VLC icinde Ctrl+N yapip yapistirabilirsiniz).',
    );
  }, [rawExternalStreamUrl, showActionNotice]);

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
    if (isStarfishVideoActive) {
      return;
    }
    if (
      isMultiView ||
      !activeSource?.enabled ||
      effectivePlaybackMode !== 'video' ||
      !canViewContent
    ) {
      setIsFiniteSeekableVod(false);
      return;
    }
    const video = videoRef.current;
    if (!video) return;

    const syncDurationState = () => {
      const dur = video.duration;
      const finite = Number.isFinite(dur) && dur > 15 && dur < 86400 * 3 && !liveEdgeState.isLive;
      setIsFiniteSeekableVod(finite);
    };

    syncDurationState();
    video.addEventListener('loadedmetadata', syncDurationState);
    video.addEventListener('durationchange', syncDurationState);
    video.addEventListener('canplay', syncDurationState);
    return () => {
      video.removeEventListener('loadedmetadata', syncDurationState);
      video.removeEventListener('durationchange', syncDurationState);
      video.removeEventListener('canplay', syncDurationState);
    };
  }, [
    activeSource?.enabled,
    activeSource?.id,
    activeSource?.url,
    canViewContent,
    effectivePlaybackMode,
    isMultiView,
    isStarfishVideoActive,
    liveEdgeState.isLive,
    reloadNonce,
    videoRef,
  ]);

  const isExplicitVodSource =
    isCinemaWorkspace ||
    activeSource?.category === 'cinema_vod' ||
    activeSource?.category === 'film';

  const showVodSeekControls =
    !isMultiView &&
    canViewContent &&
    Boolean(activeSource?.enabled) &&
    effectivePlaybackMode === 'video' &&
    (isExplicitVodSource || (!liveEdgeState.isLive && isFiniteSeekableVod));

  const [vodTimeline, setVodTimeline] = useState<{
    currentSec: number;
    durationSec: number;
    bufferedSec: number;
    isPaused: boolean;
  }>({ currentSec: 0, durationSec: 0, bufferedSec: 0, isPaused: false });
  const [isVodDeckVisible, setIsVodDeckVisible] = useState<boolean>(true);
  const vodDeckTimerRef = useRef<number | null>(null);

  const wakeVodDeck = useCallback(() => {
    setIsVodDeckVisible(true);
    if (vodDeckTimerRef.current !== null) {
      window.clearTimeout(vodDeckTimerRef.current);
    }
    vodDeckTimerRef.current = window.setTimeout(() => {
      if (isStarfishVideoActive) {
        if (!getStarfishPlaybackSnapshot().paused) {
          setIsVodDeckVisible(false);
        }
      } else {
        const v = videoRef.current;
        if (v && !v.paused) {
          setIsVodDeckVisible(false);
        }
      }
      vodDeckTimerRef.current = null;
    }, 5200);
  }, [isStarfishVideoActive, videoRef]);

  useEffect(() => {
    if (!showVodSeekControls) {
      setVodTimeline({ currentSec: 0, durationSec: 0, bufferedSec: 0, isPaused: false });
      return;
    }
    wakeVodDeck();
    if (isStarfishVideoActive) {
      const onUserWakeSf = () => wakeVodDeck();
      window.addEventListener('mousemove', onUserWakeSf, { passive: true });
      window.addEventListener('wheel', onUserWakeSf, { passive: true });
      window.addEventListener('keydown', onUserWakeSf, true);
      window.addEventListener('touchstart', onUserWakeSf, { passive: true });
      return () => {
        window.removeEventListener('mousemove', onUserWakeSf);
        window.removeEventListener('wheel', onUserWakeSf);
        window.removeEventListener('keydown', onUserWakeSf, true);
        window.removeEventListener('touchstart', onUserWakeSf);
      };
    }
    const video = videoRef.current;
    if (!video) return;

    const syncTimeline = () => {
      const cur = Number.isFinite(video.currentTime) ? Math.max(0, video.currentTime) : 0;
      const rawDur = video.duration;
      const dur = Number.isFinite(rawDur) && rawDur > 0 && rawDur < 86400 * 3 ? rawDur : 0;
      let buf = 0;
      try {
        if (video.buffered && video.buffered.length > 0) {
          buf = video.buffered.end(video.buffered.length - 1);
        }
      } catch {
        buf = 0;
      }
      setVodTimeline({
        currentSec: cur,
        durationSec: dur,
        bufferedSec: Math.min(dur || buf, buf),
        isPaused: video.paused,
      });
    };

    syncTimeline();
    const onUserWake = () => wakeVodDeck();
    video.addEventListener('timeupdate', syncTimeline);
    video.addEventListener('durationchange', syncTimeline);
    video.addEventListener('progress', syncTimeline);
    video.addEventListener('play', syncTimeline);
    video.addEventListener('pause', syncTimeline);
    window.addEventListener('mousemove', onUserWake, { passive: true });
    window.addEventListener('wheel', onUserWake, { passive: true });
    window.addEventListener('keydown', onUserWake, true);
    window.addEventListener('touchstart', onUserWake, { passive: true });

    return () => {
      video.removeEventListener('timeupdate', syncTimeline);
      video.removeEventListener('durationchange', syncTimeline);
      video.removeEventListener('progress', syncTimeline);
      video.removeEventListener('play', syncTimeline);
      video.removeEventListener('pause', syncTimeline);
      window.removeEventListener('mousemove', onUserWake);
      window.removeEventListener('wheel', onUserWake);
      window.removeEventListener('keydown', onUserWake, true);
      window.removeEventListener('touchstart', onUserWake);
      if (vodDeckTimerRef.current !== null) {
        window.clearTimeout(vodDeckTimerRef.current);
        vodDeckTimerRef.current = null;
      }
    };
  }, [activeSource?.id, activeSource?.url, isStarfishVideoActive, showVodSeekControls, videoRef, wakeVodDeck]);

  const handleChangeVodSeekStep = useCallback(
    (nextRaw: number | string) => {
      const saved = setVodSeekStepSeconds(sanitizeVodSeekStepSeconds(nextRaw));
      setVodSeekStepSecState(saved);
      setCustomSeekDraft(String(saved));
      showActionNotice(`⏱ Atlama suresi ${saved} saniye olarak ayarlandi.`);
    },
    [showActionNotice],
  );

  const handleSaveManualLanPcIp = useCallback(() => {
    const saved = setSavedManualLanPcOrigin(manualLanPcDraft);
    setManualLanPcDraft(saved.replace(/^https?:\/\//i, '').replace(/:47831$/, ''));
    void probeLocalStreamEngines(950).then((res) => {
      if (res.kind === 'webos-starfish' || res.kind === 'webos-ipk' || res.kind === 'lan-pc') {
        showActionNotice(
          saved
            ? `🖥️ Ev PC VLC Koprusu kaydedildi (${saved}).`
            : '📺 Otomatik Ev PC tarama modu aktif.',
        );
      } else if (saved) {
        showActionNotice(`⚠️ ${saved} su an yanit vermedi (PC'de v3.7 acik oldugundan emin olun).`);
      }
    });
  }, [manualLanPcDraft, showActionNotice]);

  const performCoalescedVodSeek = useCallback(
    (deltaSeconds: number): boolean => {
      if (isStarfishVideoActive) {
        const sf = getStarfishPlaybackSnapshot();
        const dur = sf.duration;
        const hasFiniteDur = Number.isFinite(dur) && dur > 15 && dur < 86400 * 3;
        wakeVodDeck();

        const basePos =
          coalescedSeekTargetRef.current !== null
            ? coalescedSeekTargetRef.current
            : Number.isFinite(sf.currentTime)
            ? sf.currentTime
            : 0;
        const maxPos = hasFiniteDur ? Math.max(0, dur - 1) : basePos + Math.max(0, deltaSeconds);
        const nextTarget = Math.min(maxPos, Math.max(0, basePos + deltaSeconds));
        const nextAccumDelta = coalescedSeekDeltaRef.current + deltaSeconds;

        coalescedSeekTargetRef.current = nextTarget;
        coalescedSeekDeltaRef.current = nextAccumDelta;
        setVodTimeline((prev) => ({ ...prev, currentSec: nextTarget }));

        const signPrefix = nextAccumDelta >= 0 ? `+${nextAccumDelta}` : `${nextAccumDelta}`;
        const iconPrefix = nextAccumDelta >= 0 ? '⏩' : '⏪';
        showActionNotice(
          `${iconPrefix} ${signPrefix} sn → ${formatDurationClock(nextTarget)}${
            hasFiniteDur ? ` / ${formatDurationClock(dur)}` : ''
          }`,
        );

        if (coalescedSeekTimerRef.current !== null) {
          window.clearTimeout(coalescedSeekTimerRef.current);
          coalescedSeekTimerRef.current = null;
        }
        coalescedSeekTimerRef.current = window.setTimeout(() => {
          coalescedSeekTimerRef.current = null;
          const finalTarget = coalescedSeekTargetRef.current;
          coalescedSeekTargetRef.current = null;
          coalescedSeekDeltaRef.current = 0;
          if (finalTarget !== null) {
            sendStarfishControl({ action: 'seek', timeSec: finalTarget });
          }
        }, 220);
        return true;
      }

      const video = videoRef.current;
      if (!video || effectivePlaybackMode !== 'video' || isExternalHandoffActive) {
        return false;
      }

      const dur = video.duration;
      const hasFiniteDur = Number.isFinite(dur) && dur > 15 && dur < 86400 * 3;
      if (!hasFiniteDur && liveEdgeState.isLive && !isExplicitVodSource) {
        return false;
      }
      wakeVodDeck();

      const basePos =
        coalescedSeekTargetRef.current !== null
          ? coalescedSeekTargetRef.current
          : Number.isFinite(video.currentTime)
          ? video.currentTime
          : 0;

      const maxPos = hasFiniteDur ? Math.max(0, dur - 1) : basePos + Math.max(0, deltaSeconds);
      const nextTarget = Math.min(maxPos, Math.max(0, basePos + deltaSeconds));
      const nextAccumDelta = coalescedSeekDeltaRef.current + deltaSeconds;

      coalescedSeekTargetRef.current = nextTarget;
      coalescedSeekDeltaRef.current = nextAccumDelta;

      const signPrefix = nextAccumDelta >= 0 ? `+${nextAccumDelta}` : `${nextAccumDelta}`;
      const iconPrefix = nextAccumDelta >= 0 ? '⏩' : '⏪';
      showActionNotice(
        `${iconPrefix} ${signPrefix} sn → ${formatDurationClock(nextTarget)}${
          hasFiniteDur ? ` / ${formatDurationClock(dur)}` : ''
        }`,
      );

      // Eger hedef saniye halihazirda tarayici belleginde (buffered) varsa hic beklemeden 0ms'de sicra!
      let isTargetAlreadyBuffered = false;
      try {
        for (let i = 0; i < video.buffered.length; i += 1) {
          if (
            nextTarget >= video.buffered.start(i) &&
            nextTarget <= video.buffered.end(i) - 0.5
          ) {
            isTargetAlreadyBuffered = true;
            break;
          }
        }
      } catch {
        isTargetAlreadyBuffered = false;
      }

      if (coalescedSeekTimerRef.current !== null) {
        window.clearTimeout(coalescedSeekTimerRef.current);
        coalescedSeekTimerRef.current = null;
      }

      const commitTargetNow = () => {
        coalescedSeekTimerRef.current = null;
        const finalTarget = coalescedSeekTargetRef.current;
        coalescedSeekTargetRef.current = null;
        coalescedSeekDeltaRef.current = 0;
        if (finalTarget === null || !videoRef.current) return;
        try {
          videoRef.current.currentTime = finalTarget;
        } catch {
          // Ignore transient seek state error
        }
      };

      if (isTargetAlreadyBuffered) {
        commitTargetNow();
      } else {
        // Ard arda 3-4 kez basildiginda 1/1 IPTV sunucusunu 4 ayri Range istegiyle kilitlememek icin
        // son basistan 260ms sonra TEK BIR temiz HTTP Range istegi gonder!
        coalescedSeekTimerRef.current = window.setTimeout(commitTargetNow, 260);
      }

      return true;
    },
    [
      effectivePlaybackMode,
      isExplicitVodSource,
      isExternalHandoffActive,
      isStarfishVideoActive,
      liveEdgeState.isLive,
      showActionNotice,
      videoRef,
      wakeVodDeck,
    ],
  );

  const handleScrubVodTimelineRatio = useCallback(
    (ratio: number) => {
      if (isStarfishVideoActive) {
        const sf = getStarfishPlaybackSnapshot();
        if (!Number.isFinite(sf.duration) || sf.duration <= 5 || sf.duration >= 86400 * 3) return;
        const clampedRatio = Math.max(0, Math.min(1, ratio));
        const targetSec = Math.min(Math.max(0, sf.duration - 1), Math.round(sf.duration * clampedRatio));
        performCoalescedVodSeek(targetSec - (sf.currentTime || 0));
        return;
      }
      const video = videoRef.current;
      if (!video) return;
      const dur = video.duration;
      if (!Number.isFinite(dur) || dur <= 5 || dur >= 86400 * 3) return;
      const clampedRatio = Math.max(0, Math.min(1, ratio));
      const targetSec = Math.min(Math.max(0, dur - 1), Math.round(dur * clampedRatio));
      const cur = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      performCoalescedVodSeek(targetSec - cur);
    },
    [isStarfishVideoActive, performCoalescedVodSeek, videoRef],
  );

  const handleToggleVodPlayPause = useCallback(() => {
    wakeVodDeck();
    if (isStarfishVideoActive) {
      sendStarfishControl({ action: 'toggle' });
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, [isStarfishVideoActive, videoRef, wakeVodDeck]);

  // Capture-Phase Sol/Sag Ok Yakalayici:
  // Chrome'un yerlesik <video controls> cubugunun 1 dakikalik (%5) otomatik atlamasini engeller,
  // kullanicinin sectigi saniye (varsayilan 10 sn) kadar tek ve donmayan bir sicrama yapar!
  useEffect(() => {
    if (!canViewContent || isMultiView || effectivePlaybackMode !== 'video') return;

    const handleVodArrowCapture = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;

      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable
      ) {
        return;
      }

      if (isSettingsOpen || isSubtitleMenuOpen || isExternalMenuOpen || isSeekMenuOpen) {
        return;
      }

      if (
        isTvMode &&
        !isCinemaWorkspace &&
        !isIptvWorkspace &&
        !isOledStageMode &&
        !isFullscreen &&
        tvFocusArea !== 'playerControls'
      ) {
        return;
      }

      if (!showVodSeekControls) return;

      const step = event.shiftKey ? vodSeekStepSec * 3 : vodSeekStepSec;
      const delta = event.key === 'ArrowRight' ? step : -step;
      if (performCoalescedVodSeek(delta)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    window.addEventListener('keydown', handleVodArrowCapture, true);
    return () => {
      window.removeEventListener('keydown', handleVodArrowCapture, true);
    };
  }, [
    canViewContent,
    effectivePlaybackMode,
    isCinemaWorkspace,
    isExternalMenuOpen,
    isFullscreen,
    isIptvWorkspace,
    isMultiView,
    isOledStageMode,
    isSeekMenuOpen,
    isSettingsOpen,
    isSubtitleMenuOpen,
    isTvMode,
    performCoalescedVodSeek,
    showVodSeekControls,
    tvFocusArea,
    vodSeekStepSec,
  ]);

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
        isStarfishVideoActive
      ) {
        event.preventDefault();
        const nextMuted = !getStarfishPlaybackSnapshot().muted;
        sendStarfishControl({ action: 'volume', muted: nextMuted });
        setIsAutoplayMuted(false);
        showActionNotice(nextMuted ? 'Ses kapatildi (M).' : 'Ses acildi (M).');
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
        handleToggleSatelliteInfoBanner();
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
    isStarfishVideoActive,
    videoRef,
    handleToggleSatelliteInfoBanner,
  ]);

  useEffect(() => {
    if (
      isStarfishVideoActive ||
      isMultiView ||
      !activeSource ||
      !canViewContent ||
      !activeSource.enabled ||
      effectivePlaybackMode !== 'video' ||
      isExternalHandoffActive
    ) {
      streamControllerRef.current?.destroy();
      streamControllerRef.current = null;
      return;
    }

    const video = videoRef.current;
    if (!video) return;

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
      onBlackVideoDetected: () => {
        const titleLower = (activeSource.name || '').toLowerCase();
        if (/\b(radyo|radio)\b/.test(titleLower)) {
          return;
        }

        const curVar = activeVariantIndexLiveRef.current;
        const varCount = activeVariantCountLiveRef.current;
        triedBlackVideoVariantsRef.current.add(curVar);

        if (varCount > 1) {
          for (let step = 1; step < varCount; step += 1) {
            const candidateIdx = (curVar + step) % varCount;
            if (!triedBlackVideoVariantsRef.current.has(candidateIdx)) {
              triedBlackVideoVariantsRef.current.add(candidateIdx);
              setRecoveryNotice(
                'Goruntu karesi gelmedi (H.265/HEVC), alternatif akis deneniyor...',
              );
              onSelectVariantLiveRef.current(candidateIdx);
              return;
            }
          }
        }

        if (!isTvMode && clientOsPlatform !== 'tv' && autoExternalEnabledLiveRef.current) {
          autoLaunchedAttemptKeyRef.current = `${activeSource.id}:${activeSource.url}:${reloadNonce}`;
          void executeExternalLaunchLiveRef.current(undefined, 'black_video');
          return;
        }

        setIsBlackVideoCodecWarning(true);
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
    clientOsPlatform,
    effectivePlaybackMode,
    isExternalHandoffActive,
    isMultiView,
    isStarfishVideoActive,
    isTvMode,
    reloadNonce,
    videoRef,
    onStatusChange,
    onPlaybackReadyResetCycle,
    clearRecoveryTimer,
  ]);

  useEffect(() => {
    setForceStarfishForUrl('');
    setBypassStarfishForUrl('');
  }, [activeSource?.id, activeSource?.url, activeVariantIndex, reloadNonce]);

  useEffect(() => {
    if (
      !isStarfishShellMode ||
      isStarfishVideoActive ||
      isMultiView ||
      !canViewContent ||
      !activeSource?.enabled ||
      effectivePlaybackMode !== 'video' ||
      !activeSourceUrlKey ||
      bypassStarfishForUrl === activeSourceUrlKey
    ) {
      return;
    }
    if (playerState === 'failed' || isBlackVideoCodecWarning) {
      setIsBlackVideoCodecWarning(false);
      setForceStarfishForUrl(activeSourceUrlKey);
    }
  }, [
    activeSource?.enabled,
    activeSourceUrlKey,
    bypassStarfishForUrl,
    canViewContent,
    effectivePlaybackMode,
    isBlackVideoCodecWarning,
    isMultiView,
    isStarfishShellMode,
    isStarfishVideoActive,
    playerState,
  ]);

  const computeStarfishViewportRect = useCallback(() => {
    const el = playerContainerRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    let occluded =
      isSettingsOpen || isSubtitleMenuOpen || isExternalMenuOpen || isSeekMenuOpen;
    if (!occluded && r.width >= 40 && r.height >= 40 && typeof document !== 'undefined') {
      const cx = Math.round(r.left + r.width / 2);
      const cy = Math.round(r.top + r.height / 2);
      if (cx >= 0 && cy >= 0 && cx <= window.innerWidth && cy <= window.innerHeight) {
        const hit = document.elementFromPoint(cx, cy);
        if (hit && !el.contains(hit)) {
          occluded = true;
        }
      }
    }
    return { left: r.left, top: r.top, width: r.width, height: r.height, occluded };
  }, [
    isExternalMenuOpen,
    isSeekMenuOpen,
    isSettingsOpen,
    isSubtitleMenuOpen,
    playerContainerRef,
  ]);

  const computeStarfishRectLiveRef = useRef(computeStarfishViewportRect);
  computeStarfishRectLiveRef.current = computeStarfishViewportRect;

  // LG Starfish On Plan Donanim Video Katmani (IPK v6.0 file://) Yasam Dongusu, Boyut Senkronu & Canli Altyazi
  useEffect(() => {
    if (!isStarfishVideoActive || !activeSource) {
      if (isStarfishShellMode) {
        sendStarfishControl({ action: 'stop' });
      }
      return;
    }

    const playId = `sf-${activeSource.id}-${activeVariantIndex}-${reloadNonce}-${Date.now()}`;
    const sourceIdSnap = activeSource.id;
    const sourceUrlSnap = activeSource.url;
    const variantIdxSnap = activeVariantIndex;
    let lastRectSig = '';
    let routeSavedOnce = false;
    const readContainerRect = () => computeStarfishRectLiveRef.current();

    const candidates =
      activeSource.urls && activeSource.urls.length > 0 ? activeSource.urls : [activeSource.url];

    setIsReconnecting(false);
    setRecoveryNotice('');
    setEngineLabel('LG Starfish Donanım');
    onStatusChange('loading', 'LG Starfish donanım oynatıcı bağlanıyor...');

    sendStarfishLoad({
      playId,
      rawUrl: activeSource.url,
      title: activeSource.name,
      candidates,
      isVod: Boolean(isExplicitVodSource),
      resumeSec: initialResumePositionSec > 5 ? initialResumePositionSec : 0,
      muted: false,
      volume: 1,
      rect: readContainerRect(),
    });

    const syncRectNow = () => {
      const nextRect = readContainerRect();
      if (!nextRect) return;
      const sig = `${Math.round(nextRect.left)}:${Math.round(nextRect.top)}:${Math.round(
        nextRect.width,
      )}:${Math.round(nextRect.height)}:${nextRect.occluded ? 1 : 0}`;
      if (sig === lastRectSig) return;
      lastRectSig = sig;
      sendStarfishRect(nextRect);
    };
    const t1 = window.setTimeout(syncRectNow, 120);
    const t2 = window.setTimeout(syncRectNow, 360);
    const pollRectId = window.setInterval(syncRectNow, 400);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && playerContainerRef.current) {
      ro = new ResizeObserver(syncRectNow);
      ro.observe(playerContainerRef.current);
    }
    window.addEventListener('resize', syncRectNow);
    window.addEventListener('scroll', syncRectNow, true);

    const unsubEvents = subscribeStarfishEvents((ev) => {
      if (ev.playId && ev.playId !== playId) return;
      if (ev.engineLabel) {
        setEngineLabel(ev.engineLabel);
      }

      if (ev.event === 'loading') {
        onStatusChange('loading', `${ev.engineLabel || 'Starfish'} yayına bağlanıyor...`);
      } else if (ev.event === 'reconnecting') {
        setIsReconnecting(true);
        setRecoveryNotice(
          `${ev.engineLabel || 'Alternatif motor'} deneniyor (${ev.attempt ?? 1}/${ev.total ?? 2})...`,
        );
      } else if (ev.event === 'canplay' || ev.event === 'playing') {
        setIsReconnecting(false);
        setRecoveryNotice('');
        onStatusChange('ready', 'Yayin aktif.');
        onPlaybackReadyResetCycle(sourceIdSnap);
      } else if (ev.event === 'fatal_error') {
        setIsReconnecting(false);
        setRecoveryNotice('');
        if (prefersDirectStarfish && forceStarfishForUrl !== sourceUrlSnap) {
          setBypassStarfishForUrl(sourceUrlSnap);
          return;
        }
        onStatusChange('failed', ev.message || 'Yayın açılamadı.');
        return;
      }

      if (typeof ev.fps === 'number' && ev.fps > 0) {
        setVideoFps(`${ev.fps.toFixed(1)} FPS`);
        setNumericFps(ev.fps);
      }

      if (typeof ev.videoWidth === 'number' && typeof ev.videoHeight === 'number') {
        if (ev.videoWidth > 0 && ev.videoHeight > 0) {
          if (!routeSavedOnce) {
            routeSavedOnce = true;
            rememberWorkingRoute(sourceUrlSnap, 'starfish');
          }
          setVideoResolution(formatResolution(ev.videoWidth, ev.videoHeight));
          setVideoQualityTier(getResolutionTierLabel(ev.videoWidth, ev.videoHeight));
        }
      }

      const cur = typeof ev.currentTime === 'number' ? Math.max(0, ev.currentTime) : 0;
      const dur =
        typeof ev.duration === 'number' && ev.duration > 0 && ev.duration < 86400 * 3
          ? ev.duration
          : 0;
      const buf = typeof ev.bufferedEnd === 'number' ? Math.max(0, ev.bufferedEnd) : 0;
      const paused = typeof ev.paused === 'boolean' ? ev.paused : false;

      const finiteVod = dur > 15 && dur < 86400 * 3;
      setIsFiniteSeekableVod(finiteVod);
      setLiveEdgeState((prev) => ({
        ...prev,
        isLive: !finiteVod && !isExplicitVodSource,
        isAtLiveEdge: true,
        behindSeconds: 0,
      }));

      if (finiteVod || isExplicitVodSource) {
        setVodTimeline({
          currentSec: cur,
          durationSec: dur,
          bufferedSec: Math.min(dur || buf, buf),
          isPaused: paused,
        });

        if (dur >= 30 && cur > 2) {
          lastValidVodPosRef.current = { pos: cur, dur };
          const now = Date.now();
          if (ev.event === 'pause' || now - lastProgressSavedAtRef.current >= 4000) {
            lastProgressSavedAtRef.current = now;
            cinemaProgressCallbackRef.current?.({
              sourceId: sourceIdSnap,
              variantIndex: variantIdxSnap,
              positionSec: cur,
              durationSec: dur,
            });
          }
        }
      }
    });

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearInterval(pollRectId);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', syncRectNow);
      window.removeEventListener('scroll', syncRectNow, true);
      unsubEvents();
      const lastSnap = lastValidVodPosRef.current;
      if ((isExplicitVodSource || lastSnap.dur >= 30) && lastSnap.dur >= 30 && lastSnap.pos > 2) {
        cinemaProgressCallbackRef.current?.({
          sourceId: sourceIdSnap,
          variantIndex: variantIdxSnap,
          positionSec: lastSnap.pos,
          durationSec: lastSnap.dur,
        });
      }
      sendStarfishControl({ action: 'stop' });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeSource?.id,
    activeSource?.url,
    activeVariantIndex,
    isExplicitVodSource,
    isStarfishShellMode,
    isStarfishVideoActive,
    reloadNonce,
  ]);

  useEffect(() => {
    if (!isStarfishVideoActive || !playerContainerRef.current) return;
    const syncLayoutRect = () => {
      sendStarfishRect(computeStarfishViewportRect());
    };
    syncLayoutRect();
    const timer = window.setTimeout(syncLayoutRect, 340);
    return () => window.clearTimeout(timer);
  }, [
    computeStarfishViewportRect,
    isExternalMenuOpen,
    isFullscreen,
    isLeftPanelOpen,
    isOledStageMode,
    isSeekMenuOpen,
    isSettingsOpen,
    isStarfishVideoActive,
    isSubtitleMenuOpen,
    playerContainerRef,
    playerState,
  ]);

  const parsedStarfishSubCues = useMemo(() => {
    if (!isStarfishVideoActive || !subtitleBlobUrl || !subtitleRawText) return [];
    const lines = subtitleRawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n');
    const cues: Array<{ start: number; end: number; text: string }> = [];
    const timeRe =
      /(\d{1,2}):(\d{2})(?::(\d{2}))?[,.](\d{3})\s*-->\s*(\d{1,2}):(\d{2})(?::(\d{2}))?[,.](\d{3})/;
    const toSec = (a: string, b: string, c: string | undefined, ms: string) => {
      const hh = c !== undefined ? Number(a) : 0;
      const mm = c !== undefined ? Number(b) : Number(a);
      const ss = c !== undefined ? Number(c) : Number(b);
      return hh * 3600 + mm * 60 + ss + Number(ms) / 1000;
    };
    let i = 0;
    while (i < lines.length) {
      const m = lines[i].match(timeRe);
      if (!m) {
        i += 1;
        continue;
      }
      const start = Math.max(0, toSec(m[1], m[2], m[3], m[4]) + subtitleOffsetSec);
      const end = Math.max(start + 0.15, toSec(m[5], m[6], m[7], m[8]) + subtitleOffsetSec);
      i += 1;
      const textLines: string[] = [];
      while (i < lines.length && lines[i].trim() !== '') {
        textLines.push(lines[i].replace(/<[^>]+>/g, '').trim());
        i += 1;
      }
      if (textLines.length > 0) {
        cues.push({ start, end, text: textLines.join('\n') });
      }
    }
    return cues;
  }, [isStarfishVideoActive, subtitleBlobUrl, subtitleOffsetSec, subtitleRawText]);

  const activeStarfishSubtitleText = useMemo(() => {
    if (parsedStarfishSubCues.length === 0) return '';
    const t = vodTimeline.currentSec;
    const active = parsedStarfishSubCues.filter((c) => t >= c.start && t <= c.end);
    return active.map((c) => c.text).join('\n');
  }, [parsedStarfishSubCues, vodTimeline.currentSec]);

  useEffect(() => {
    if (!isStarfishVideoActive) return;
    sendStarfishSubtitle(activeStarfishSubtitleText);
    return () => {
      sendStarfishSubtitle('');
    };
  }, [activeStarfishSubtitleText, isStarfishVideoActive]);

  // Tarayicinin acamadigi (:6333 Astra, MPEG-2, TR IP kilitli vb.) yayinlarda tum yedekler
  // denendikten sonra otomatik olarak VLC / PotPlayer / VLC for Android baslatici:
  useEffect(() => {
    if (
      isMultiView ||
      isTvMode ||
      clientOsPlatform === 'tv' ||
      !autoExternalEnabled ||
      playerState !== 'failed' ||
      !activeSource?.enabled ||
      effectivePlaybackMode !== 'video' ||
      isExternalHandoffActive ||
      !rawExternalStreamUrl
    ) {
      return;
    }

    if (
      autoSwitch &&
      !isCinemaWorkspace &&
      !isIptvWorkspace &&
      !isEphemeralSourceId(activeSource.id)
    ) {
      return;
    }

    const attemptKey = `${activeSource.id}:${activeSource.url}:${reloadNonce}`;
    if (autoLaunchedAttemptKeyRef.current === attemptKey) {
      return;
    }

    const fastDelayMs =
      playerMessage.startsWith('🛡️') || playerMessage.startsWith('⚡') ? 280 : 1200;
    const timerId = window.setTimeout(() => {
      if (playerStateLiveRef.current !== 'failed') return;
      if (autoLaunchedAttemptKeyRef.current === attemptKey) return;
      autoLaunchedAttemptKeyRef.current = attemptKey;
      void executeExternalPlayerLaunch(undefined, 'failed');
    }, fastDelayMs);

    return () => window.clearTimeout(timerId);
  }, [
    activeSource,
    autoExternalEnabled,
    autoSwitch,
    clientOsPlatform,
    effectivePlaybackMode,
    executeExternalPlayerLaunch,
    isCinemaWorkspace,
    isExternalHandoffActive,
    isIptvWorkspace,
    isMultiView,
    isTvMode,
    playerState,
    rawExternalStreamUrl,
    reloadNonce,
    playerMessage,
  ]);

  const isSatelliteInfoVisible =
    !isMultiView &&
    canViewContent &&
    Boolean(activeSource?.enabled) &&
    ((streamInfoOsdMode === 'always' && !isAlwaysModeTemporarilyHidden) || isStartupInfoVisible);

  const isTelemetrySamplingActive =
    !isMultiView &&
    canViewContent &&
    Boolean(activeSource?.enabled) &&
    effectivePlaybackMode === 'video' &&
    (isSatelliteInfoVisible || isSettingsOpen);

  // Hafif video olay dinleyicisi (arka plan setInterval calistirmaz; sadece cozunurluk degisimi ve oynatma baslangicini yakalar)
  useEffect(() => {
    if (isMultiView || !activeSource) {
      setVideoResolution('-');
      setVideoQualityTier('');
      setVideoFps('-');
      setNumericFps(null);
      return;
    }

    if (effectivePlaybackMode !== 'video') {
      setVideoResolution('Web Yayini');
      setVideoQualityTier('');
      setVideoFps('Harici Oynatici');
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

    if (isStarfishVideoActive) {
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    const updateResolution = (announceIfChanged = false) => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setIsBlackVideoCodecWarning(false);
      }
      const nextRes = formatResolution(video.videoWidth, video.videoHeight);
      setVideoResolution(nextRes);
      setVideoQualityTier(getResolutionTierLabel(video.videoWidth, video.videoHeight));

      if (
        nextRes !== '-' &&
        !isEphemeralSourceId(activeSource.id) &&
        !isCinemaVirtualSourceId(activeSource.id) &&
        !isIptvVirtualSourceId(activeSource.id) &&
        activeSource.category !== 'cinema_vod'
      ) {
        reportTelemetryRef.current?.({
          sourceId: activeSource.id,
          variantIndex: activeVariantIndex,
          fps: null,
          resolution: nextRes,
        });
      }

      const isVodNow =
        isExplicitVodSource ||
        (Number.isFinite(video.duration) && video.duration > 15 && video.duration < 86400 * 3);

      if (announceIfChanged && nextRes !== '-' && nextRes !== lastAnnouncedResRef.current) {
        const hadPrevious = Boolean(lastAnnouncedResRef.current);
        lastAnnouncedResRef.current = nextRes;
        if (
          (streamInfoOsdModeRef.current === 'startup' || isVodNow) &&
          (!video.paused || hadPrevious)
        ) {
          showTemporaryStreamInfo(hadPrevious ? 6500 : 8500);
        }
      }
    };

    const onLoadedMetadata = () => {
      updateResolution(false);
    };

    const onResize = () => {
      updateResolution(true);
    };

    const onPlaying = () => {
      updateResolution(true);
      if (playerStateLiveRef.current !== 'ready') {
        onStatusChange('ready', 'Yayin aktif.');
        onPlaybackReadyResetCycle(activeSource.id);
      }
      const isVodNow =
        isExplicitVodSource ||
        (Number.isFinite(video.duration) && video.duration > 15 && video.duration < 86400 * 3);
      if (streamInfoOsdModeRef.current === 'startup' || isVodNow) {
        showTemporaryStreamInfo(8500);
      }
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
        showTemporaryStreamInfo(8500);
      }
    }

    return () => {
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
    activeVariantIndex,
    canViewContent,
    isMultiView,
    isStarfishVideoActive,
    reloadNonce,
    videoRef,
    onStatusChange,
    onPlaybackReadyResetCycle,
    showTemporaryStreamInfo,
  ]);

  // TV Dostu Tembel (Lazy) FPS Olcumu: Sadece Uydu Bilgi Bari veya ⚙️ Ayarlar acikken calisir;
  // bar kapandigi anda setInterval tamamen durur (mac boyunca sifir arka plan islemci/re-render yuku).
  useEffect(() => {
    if (!isTelemetrySamplingActive || isStarfishVideoActive) return;

    const video = videoRef.current;
    if (!video) return;

    setVideoResolution(formatResolution(video.videoWidth, video.videoHeight));
    setVideoQualityTier(getResolutionTierLabel(video.videoWidth, video.videoHeight));

    let lastFrameCount = readDecodedFrameCount(video);
    let lastFrameTimestamp = performance.now();

    const sampleNow = () => {
      if (video.paused || video.ended) {
        setVideoFps('-');
        setNumericFps(null);
        return;
      }
      const now = performance.now();
      const currentFrames = readDecodedFrameCount(video);
      if (currentFrames !== null && lastFrameCount !== null) {
        const elapsed = now - lastFrameTimestamp;
        if (elapsed >= 400) {
          const deltaFrames = currentFrames - lastFrameCount;
          const fps = deltaFrames / (elapsed / 1000);
          if (Number.isFinite(fps) && fps >= 0) {
            setVideoFps(`${fps.toFixed(1)} FPS`);
            setNumericFps(fps);
            if (
              activeSource &&
              !isEphemeralSourceId(activeSource.id) &&
              !isCinemaVirtualSourceId(activeSource.id) &&
        !isIptvVirtualSourceId(activeSource.id) &&
              activeSource.category !== 'cinema_vod' &&
              fps >= 15 &&
              fps <= 125
            ) {
              reportTelemetryRef.current?.({
                sourceId: activeSource.id,
                variantIndex: activeVariantIndex,
                fps,
                resolution: formatResolution(video.videoWidth, video.videoHeight),
              });
            }
          }
          lastFrameCount = currentFrames;
          lastFrameTimestamp = now;
        }
      } else {
        setVideoFps('Olcum yok');
        setNumericFps(null);
      }
    };

    const warm1 = window.setTimeout(sampleNow, 550);
    const warm2 = window.setTimeout(sampleNow, 1300);
    const intervalId = window.setInterval(sampleNow, 1800);

    return () => {
      window.clearTimeout(warm1);
      window.clearTimeout(warm2);
      window.clearInterval(intervalId);
    };
  }, [isTelemetrySamplingActive, activeSource, activeVariantIndex, reloadNonce, videoRef]);

  // Saat Guncelleyici: Sadece Uydu Bilgi Bari ekranda gorunurken 30 saniyede bir saati gunceller
  useEffect(() => {
    if (!isSatelliteInfoVisible) return;
    setBannerClockText(readCurrentClockText());
    const clockTimer = window.setInterval(() => {
      setBannerClockText(readCurrentClockText());
    }, 30000);
    return () => {
      window.clearInterval(clockTimer);
    };
  }, [isSatelliteInfoVisible, readCurrentClockText]);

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
    if (isExternalHandoffActive) return;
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

  const shouldRenderSatelliteBannerDom =
    !isMultiView &&
    canViewContent &&
    Boolean(activeSource?.enabled) &&
    (isBannerMounted || (streamInfoOsdMode === 'always' && !isAlwaysModeTemporarilyHidden));

  const activeChannelIndex = activeSource
    ? enabledVisibleSources.findIndex((item) => item.id === activeSource.id)
    : -1;

  const satelliteChannelNumberText =
    activeSource && isEphemeralSourceId(activeSource.id)
      ? '⚡'
      : activeChannelIndex >= 0
      ? String(activeChannelIndex + 1).padStart(2, '0')
      : '--';

  const nextChannelPeekName =
    activeChannelIndex >= 0 && enabledVisibleSources.length > 1
      ? enabledVisibleSources[(activeChannelIndex + 1) % enabledVisibleSources.length]?.name ?? ''
      : '';

  const availableResolutionListText =
    qualityState.levels.length > 1
      ? Array.from(
          new Set(
            qualityState.levels
              .map((lvl) => lvl.shortLabel || (lvl.height > 0 ? `${lvl.height}p` : lvl.label))
              .filter(Boolean),
          ),
        ).join(' / ')
      : '';

  return (
    <section
      className={
        isOledStageMode
          ? `fixed inset-0 z-50 flex flex-col ${isStarfishVideoActive ? 'bg-transparent' : 'bg-black'} ${
              shouldHideStageChrome ? 'oled-hide-cursor' : ''
            }`
          : 'space-y-3 lg:h-full lg:min-h-0'
      }
    >
      <div
        className={
          isOledStageMode
            ? `relative flex h-full w-full min-h-0 flex-col overflow-hidden ${
                isStarfishVideoActive ? 'bg-transparent' : 'bg-black'
              }`
            : `overflow-hidden rounded-xl border lg:flex lg:h-full lg:min-h-0 lg:flex-col ${
                isStarfishVideoActive
                  ? 'border-zinc-800/80 bg-transparent'
                  : isTvMode
                  ? 'border-zinc-900 bg-black'
                  : 'border-zinc-800/90 bg-zinc-950/95'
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
              ? `absolute inset-x-0 top-0 z-30 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/60 bg-zinc-950/90 px-4 py-2.5 transition-opacity duration-200 ${
                  shouldHideStageChrome ? 'pointer-events-none opacity-0' : 'opacity-100'
                }`
              : 'relative z-20 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 bg-zinc-950/95 px-3 py-2'
          }
        >
          {/* Sol Grup: Kanal Paneli Tetikleyici + Aktif Kanal Adi + Canliya Sar + Yedek Secici */}
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {isIptvWorkspace && onReturnToIptvCatalog ? (
              <button
                type="button"
                onClick={onReturnToIptvCatalog}
                className="shrink-0 rounded-lg border border-emerald-400/70 bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-100 transition hover:border-emerald-300 hover:bg-emerald-500/30"
                title="IPTV klasor ve sunucu gezginine geri don (Kumanda: Geri Tusu)"
              >
                ← 📡 IPTV Gezgini{isTvMode ? ' (Geri)' : ''}
              </button>
            ) : isCinemaWorkspace && onReturnToCinemaCatalog ? (
              <button
                type="button"
                onClick={onReturnToCinemaCatalog}
                className="shrink-0 rounded-lg border border-purple-400/70 bg-purple-500/20 px-3 py-1.5 text-xs font-bold text-purple-100 transition hover:border-purple-300 hover:bg-purple-500/30"
                title="Sinema poster vitrinine geri don"
              >
                ← 🎬 Sinema Vitrini
              </button>
            ) : (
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
            )}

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
                      <span className="h-2 w-2 rounded-full bg-red-500" />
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

            {!isMultiView && canViewContent && (
              localEngineKind === 'webos-starfish' ? (
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-400/75 bg-emerald-500/20 px-2.5 py-0.5 text-[10.5px] font-extrabold text-emerald-100"
                  title={
                    lanPcBridgeOrigin
                      ? `LG Starfish Donanım Oynatıcı v4 + Ev Ağı PC VLC Köprüsü (${lanPcBridgeOrigin}) aktif — Sıfır Vercel kotası`
                      : `LG Starfish Donanım Oynatıcı v4${isStarfishNodeProxyUp() ? ' + TV Yerel Servis' : ''} aktif — Sıfır Vercel kotası`
                  }
                >
                  {lanPcBridgeOrigin
                    ? '📺 Starfish TV + 🖥️ Ev PC VLC'
                    : '📺 Starfish TV Oynatıcı v4'}
                </span>
              ) : localEngineKind === 'webos-ipk' ? (
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-400/65 bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-extrabold text-emerald-200"
                  title={
                    lanPcBridgeOrigin
                      ? `LG webOS TV Yerel Motor (127.0.0.1:47832) + Ev Agi PC VLC Koprusu (${lanPcBridgeOrigin}) aktif`
                      : 'LG webOS TV Yerel Akis Motoru v3 (127.0.0.1:47832) aktif — Sifir Vercel video kotasi'
                  }
                >
                  {lanPcBridgeOrigin ? '📺 TV Yerel + 🖥️ Ev PC VLC' : '📺 TV Yerel Motor v3'}
                </span>
              ) : localEngineKind === 'lan-pc' ? (
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-400/65 bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-extrabold text-emerald-200"
                  title={`Ev Agi Windows PC Yerel Motoru & VLC Koprusu (${lanPcBridgeOrigin}) aktif`}
                >
                  🖥️ Ev PC Motoru (LAN)
                </span>
              ) : localEngineKind === 'windows-v3' ? (
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-400/60 bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-extrabold text-emerald-200"
                  title="Windows PC Yerel Akis Motoru & Ev Agi LG TV VLC Koprusu v3.7 (47831) aktif"
                >
                  🟢 PC Yerel Motor v3.7
                </span>
              ) : isAdmin && quotaShieldEnabled ? (
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-cyan-400/45 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-bold text-cyan-200"
                  title="Sadece Admin gorur — Vercel Kota Kalkani aktif: Vercel /api/stream video trafigi kapali"
                >
                  🛡️ Kota Kalkani
                </span>
              ) : null
            )}

            {!isMultiView && canViewContent && activeSource && isSearchingCrossBackups && (
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-cyan-400/45 bg-cyan-500/10 px-2 py-0.5 text-[10.5px] font-bold text-cyan-200"
                title="Diger aktif IPTV sunucularinda bu yayinin yedek kopyalari araniyor..."
              >
                🔍 Yedek araniyor...
              </span>
            )}

            {!isMultiView && canViewContent && activeSource && activeVariantCount > 1 && (
              <div
                className="flex shrink-0 flex-wrap items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/5 p-0.5"
                title="Alternatif sunucular arasinda tek tikla gecis yap (Kisayol: Y)"
              >
                {isIptvWorkspace && activeVariantCount <= 6 ? (
                  Array.from({ length: activeVariantCount }).map((_, vIdx) => {
                    const selected = activeVariantIndex === vIdx;
                    const fullLabel = getSourceVariantLabel(vIdx, customVariantLabels);
                    return (
                      <button
                        key={`top-iptv-var-${vIdx}`}
                        type="button"
                        onClick={() => onSelectVariant(vIdx)}
                        title={fullLabel}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-bold transition ${
                          selected
                            ? 'bg-emerald-400 text-zinc-950'
                            : 'text-zinc-200 hover:bg-zinc-800 hover:text-white'
                        }`}
                      >
                        {fullLabel}
                      </button>
                    );
                  })
                ) : isCinemaWorkspace && activeVariantCount <= 8 ? (
                  Array.from({ length: activeVariantCount }).map((_, vIdx) => {
                    const selected = activeVariantIndex === vIdx;
                    const fullLabel = getSourceVariantLabel(vIdx, customVariantLabels);
                    return (
                      <button
                        key={`top-cin-srv-${vIdx}`}
                        type="button"
                        onClick={() => onSelectVariant(vIdx)}
                        title={fullLabel}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-bold transition ${
                          selected
                            ? 'bg-purple-400 text-zinc-950'
                            : 'text-zinc-200 hover:bg-zinc-800 hover:text-white'
                        }`}
                      >
                        S{vIdx + 1}
                      </button>
                    );
                  })
                ) : activeVariantCount <= 3 && !customVariantLabels?.some(Boolean) ? (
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
                    className="max-w-[185px] rounded border border-amber-500/40 bg-zinc-950 px-2 py-0.5 text-[11px] text-amber-100"
                  >
                    {Array.from({ length: activeVariantCount }).map((_, vIdx) => (
                      <option key={`top-var-opt-${vIdx}`} value={vIdx}>
                        {getSourceVariantLabel(vIdx, customVariantLabels)}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            {isCinemaWorkspace &&
              !isMultiView &&
              !isTvMode &&
              activeSource &&
              effectivePlaybackMode === 'iframe' && (
                <button
                  type="button"
                  onClick={onOpenActiveSourceInNewTab}
                  className="shrink-0 rounded-lg border border-zinc-700 bg-zinc-900/80 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:border-cyan-400 hover:text-cyan-200"
                  title="Sunucu gomulu iframe icinde acilmayi reddederse dogrudan yeni sekmede ac"
                >
                  ↗ Yeni Sekme
                </button>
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

            {showVodSeekControls && (
              <div ref={seekMenuRef} className="relative inline-flex items-center">
                <button
                  type="button"
                  onClick={() => performCoalescedVodSeek(-vodSeekStepSec)}
                  className="rounded-l-lg border border-zinc-700/90 bg-zinc-900/80 px-2 py-1.5 text-xs font-bold text-cyan-200 transition hover:border-cyan-400 hover:bg-cyan-500/15"
                  title={`${vodSeekStepSec} saniye geri sar (Kisayol: Sol Ok)`}
                >
                  ⏪ -{vodSeekStepSec}s
                </button>
                <button
                  type="button"
                  onClick={() => setIsSeekMenuOpen((prev) => !prev)}
                  className="border-y border-r border-zinc-700/90 bg-black/80 px-2 py-1.5 text-[11px] font-semibold text-zinc-200 transition hover:border-cyan-400 hover:text-white"
                  title="Ileri / geri atlama suresini degistir (Varsayilan: 10 sn)"
                >
                  ⏱ {vodSeekStepSec} sn ▾
                </button>
                <button
                  type="button"
                  onClick={() => performCoalescedVodSeek(vodSeekStepSec)}
                  className="rounded-r-lg border border-l-0 border-zinc-700/90 bg-zinc-900/80 px-2 py-1.5 text-xs font-bold text-cyan-200 transition hover:border-cyan-400 hover:bg-cyan-500/15"
                  title={`${vodSeekStepSec} saniye ileri sar (Kisayol: Sag Ok • Shift+Ok: 3x)`}
                >
                  +{vodSeekStepSec}s ⏩
                </button>

                {isSeekMenuOpen && (
                  <div className="absolute right-0 top-full z-50 mt-2 w-64 space-y-2.5 rounded-xl border border-zinc-700/95 bg-zinc-950/95 p-3 text-xs text-zinc-200 shadow-2xl">
                    <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
                      <span className="font-bold text-cyan-200">⏱ Atlama Suresi (Sol/Sag Ok)</span>
                      <button
                        type="button"
                        onClick={() => setIsSeekMenuOpen(false)}
                        className="rounded px-1.5 py-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
                      >
                        ✕
                      </button>
                    </div>

                    <div className="grid grid-cols-5 gap-1">
                      {VOD_SEEK_PRESET_SECONDS.map((preset) => (
                        <button
                          key={`seek-p-${preset}`}
                          type="button"
                          onClick={() => {
                            handleChangeVodSeekStep(preset);
                            setIsSeekMenuOpen(false);
                          }}
                          className={`rounded-lg border py-1.5 text-[11px] font-bold transition ${
                            vodSeekStepSec === preset
                              ? 'border-cyan-400 bg-cyan-500/25 text-cyan-100'
                              : 'border-zinc-800 bg-black text-zinc-400 hover:border-zinc-600 hover:text-white'
                          }`}
                        >
                          {preset}s
                        </button>
                      ))}
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleChangeVodSeekStep(customSeekDraft);
                        setIsSeekMenuOpen(false);
                      }}
                      className="flex items-center gap-1.5 pt-0.5"
                    >
                      <input
                        type="number"
                        min={3}
                        max={300}
                        value={customSeekDraft}
                        onChange={(e) => setCustomSeekDraft(e.target.value)}
                        placeholder="Ozel sn (3-300)"
                        className="w-full rounded-lg border border-zinc-700 bg-black px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
                      />
                      <button
                        type="submit"
                        className="shrink-0 rounded-lg bg-cyan-400 px-2.5 py-1.5 font-extrabold text-zinc-950 hover:bg-cyan-300"
                      >
                        Uygula
                      </button>
                    </form>

                    <p className="text-[10.5px] leading-snug text-zinc-400">
                      Hizli ust uste basislar tek istekte birlestirilir; 1/1 sunucularda donma
                      yapmaz.
                    </p>
                  </div>
                )}
              </div>
            )}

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

            {!isMultiView &&
              !isTvMode &&
              clientOsPlatform !== 'tv' &&
              canViewContent &&
              activeSource?.enabled &&
              effectivePlaybackMode === 'video' &&
              Boolean(rawExternalStreamUrl) && (
                <div ref={externalMenuRef} className="relative inline-flex items-center">
                  <button
                    type="button"
                    onClick={() => void executeExternalPlayerLaunch(undefined, 'manual')}
                    className={`rounded-l-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                      isExternalHandoffActive || isBlackVideoCodecWarning
                        ? 'border-amber-400 bg-amber-400 text-zinc-950 hover:bg-amber-300'
                        : 'border-zinc-700/90 bg-zinc-900/80 text-amber-200 hover:border-amber-400 hover:bg-amber-500/15'
                    }`}
                    title="Dosya indirmeden dogrudan VLC / secili harici oynaticida ac (1/1 sunucu koltugunu otomatik devreder)"
                  >
                    {getExternalPlayerShortActionLabel(preferredExtPlayer, clientOsPlatform, isLocalVlcDaemonOnline)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsExternalMenuOpen((prev) => !prev)}
                    className="rounded-r-lg border border-l-0 border-zinc-700/90 bg-zinc-900/80 px-1.5 py-1.5 text-xs text-zinc-300 transition hover:border-amber-400 hover:text-white"
                    title="Otomatik VLC baslatma ve harici oynatici ayarlari"
                  >
                    ▾
                  </button>

                  {isExternalMenuOpen && (
                    <div className="absolute right-0 top-full z-50 mt-2 w-80 space-y-2.5 rounded-xl border border-zinc-700/95 bg-zinc-950/95 p-3.5 text-xs text-zinc-200 shadow-2xl">
                      <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                        <span className="font-bold text-amber-200">
                          🟠 Otomatik VLC &amp; Harici Oynatici
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsExternalMenuOpen(false)}
                          className="rounded px-1.5 py-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
                        >
                          ✕
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={handleToggleAutoExternalLaunch}
                        className="flex w-full items-center justify-between rounded-lg border border-zinc-800 bg-black/70 px-2.5 py-2 text-left transition hover:border-amber-400/60"
                      >
                        <div>
                          <p className="font-bold text-white">⚡ Acilmazsa Otomatik Baslat</p>
                          <p className="text-[10.5px] text-zinc-400">
                            :6333, H.265 ve MPEG-2 yayinlari dosya indirmeden acar
                          </p>
                        </div>
                        <span
                          className={`rounded px-2 py-0.5 text-[10.5px] font-extrabold ${
                            autoExternalEnabled
                              ? 'bg-emerald-400 text-zinc-950'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          {autoExternalEnabled ? 'ACIK' : 'KAPALI'}
                        </span>
                      </button>

                      <div className="space-y-1">
                        <span className="text-[10.5px] font-semibold text-zinc-400">
                          Varsayilan Oynatici Secimi:
                        </span>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSelectPreferredExtPlayer('vlc')}
                            className={`rounded-lg border px-2.5 py-1.5 font-bold transition ${
                              preferredExtPlayer === 'vlc'
                                ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                                : 'border-zinc-800 bg-black text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            🟠 VLC
                          </button>

                          {clientOsPlatform === 'windows' && (
                            <button
                              type="button"
                              onClick={() => handleSelectPreferredExtPlayer('potplayer')}
                              className={`rounded-lg border px-2.5 py-1.5 font-bold transition ${
                                preferredExtPlayer === 'potplayer'
                                  ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                                  : 'border-zinc-800 bg-black text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              🟡 PotPlayer
                            </button>
                          )}

                          {clientOsPlatform === 'android' && (
                            <button
                              type="button"
                              onClick={() => handleSelectPreferredExtPlayer('mxplayer')}
                              className={`rounded-lg border px-2.5 py-1.5 font-bold transition ${
                                preferredExtPlayer === 'mxplayer'
                                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                                  : 'border-zinc-800 bg-black text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              🔵 MX Player
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1.5 border-t border-zinc-800 pt-2">
                        <button
                          type="button"
                          onClick={() => void executeExternalPlayerLaunch('vlc', 'manual')}
                          className="flex w-full items-center justify-between rounded-lg bg-amber-400 px-3 py-2 font-extrabold text-zinc-950 transition hover:bg-amber-300"
                        >
                          <span>🟠 Simdi VLC&apos;de Dogrudan Ac</span>
                          <span className="text-[10px]">DOGRUDAN</span>
                        </button>

                        {clientOsPlatform === 'windows' && (
                          <button
                            type="button"
                            onClick={() => void executeExternalPlayerLaunch('potplayer', 'manual')}
                            className="flex w-full items-center justify-between rounded-lg border border-amber-400/50 bg-amber-500/10 px-3 py-1.5 font-semibold text-amber-100 transition hover:border-amber-300 hover:bg-amber-500/20"
                          >
                            <span>🟡 Simdi PotPlayer&apos;da Ac</span>
                            <span className="text-[10px] text-amber-300">DOGRUDAN</span>
                          </button>
                        )}

                        {clientOsPlatform === 'android' && (
                          <button
                            type="button"
                            onClick={() => void executeExternalPlayerLaunch('chooser', 'manual')}
                            className="flex w-full items-center justify-between rounded-lg border border-cyan-400/50 bg-cyan-500/10 px-3 py-1.5 font-semibold text-cyan-100 transition hover:border-cyan-300 hover:bg-cyan-500/20"
                          >
                            <span>📱 Android Uygulama Secici ile Ac</span>
                            <span className="text-[10px] text-cyan-300">INTENT</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={handleCopyRawStreamUrl}
                          className="flex w-full items-center justify-between rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-medium text-zinc-200 transition hover:border-cyan-400 hover:text-cyan-200"
                        >
                          <span>📋 Ham Yayin Linkini Kopyala</span>
                          <span className="text-[10px] text-zinc-400">Ctrl+N</span>
                        </button>

                        {isAdmin && (
                          <button
                            type="button"
                            onClick={handleToggleQuotaShield}
                            className={`flex w-full items-center justify-between rounded-lg border px-3 py-1.5 text-[11px] font-bold transition ${
                              quotaShieldEnabled
                                ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100 hover:border-cyan-300'
                                : 'border-zinc-700 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                            }`}
                            title="Sadece Admin degistirebilir — Acikken agir VOD/TS videolari Vercel /api/stream uzerinden gecirilmez"
                          >
                            <span>🛡️ Vercel 10 GB Kota Kalkani</span>
                            <span>{quotaShieldEnabled ? 'ACIK' : 'KAPALI'}</span>
                          </button>
                        )}

                        {clientOsPlatform === 'windows' && (
                          <>
                            <div className="flex items-center justify-between rounded-lg border border-zinc-800 bg-black/60 px-2.5 py-1.5 text-[11px]">
                              <span className="text-zinc-400">PC Yerel Motor &amp; VLC:</span>
                              <span
                                className={
                                  localEngineKind === 'windows-v3'
                                    ? 'font-bold text-emerald-300'
                                    : isLocalVlcDaemonOnline
                                    ? 'font-semibold text-cyan-300'
                                    : 'font-semibold text-amber-300'
                                }
                              >
                                {localEngineKind === 'windows-v3'
                                  ? '🟢 v3 Aktif (Yerel Akis + VLC)'
                                  : isLocalVlcDaemonOnline
                                  ? '🟡 v2 Aktif (v3 Guncelleme Hazir)'
                                  : '⚪ Kurulu Degil / Kapali'}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={handleDownloadWinVlcBridge}
                              className="flex w-full items-center justify-between rounded-lg border border-emerald-500/45 bg-emerald-500/10 px-3 py-1.5 font-semibold text-emerald-200 transition hover:border-emerald-400 hover:bg-emerald-500/20"
                              title="Windows 11'de 127.0.0.1:47831 Yerel Akis Motorunu (v3) ve otomatik VLC baslaticiyi tek tikla kurar"
                            >
                              <span>
                                ⚙️{' '}
                                {localEngineKind === 'windows-v3'
                                  ? 'PC Yerel Akis & VLC Servisini Indir (v3)'
                                  : 'PC Yerel Akis & VLC Kur (v3)'}
                              </span>
                              <span className="text-[10px] font-bold text-emerald-300">v3 .BAT</span>
                            </button>

                            <button
                              type="button"
                              onClick={handleEmergencyM3uOpen}
                              className="flex w-full items-center justify-between rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-medium text-zinc-300 transition hover:border-amber-400 hover:text-amber-200"
                            >
                              <span>📄 Yedek: .M3U Dosyasi Indirerek Ac</span>
                              <span className="text-[10px] text-zinc-400">.M3U</span>
                            </button>
                          </>
                        )}

                        {clientOsPlatform !== 'windows' && (
                          <div className="space-y-1.5 rounded-lg border border-zinc-800 bg-black/70 p-2.5 text-[11px]">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-zinc-300">TV &amp; Ev PC VLC Durumu:</span>
                              <span className="font-bold text-emerald-300">
                                {localEngineKind === 'webos-starfish'
                                  ? lanPcBridgeOrigin
                                    ? '🟢 Starfish + Ev PC VLC Aktif'
                                    : '🟢 Starfish TV Oynatici v4'
                                  : localEngineKind === 'webos-ipk'
                                  ? lanPcBridgeOrigin
                                    ? '🟢 TV + Ev PC VLC Aktif'
                                    : '🟢 TV Yerel Motor v3'
                                  : localEngineKind === 'lan-pc'
                                  ? '🟢 Ev PC LAN Bagli'
                                  : '⚪ Bulut / Kota Kalkani'}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={manualLanPcDraft}
                                onChange={(e) => setManualLanPcDraft(e.target.value)}
                                placeholder="Ev PC IP (orn: 192.168.1.5 - bos=otomatik)"
                                className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-100 outline-none focus:border-emerald-400"
                              />
                              <button
                                type="button"
                                onClick={handleSaveManualLanPcIp}
                                className="shrink-0 rounded bg-emerald-400 px-2.5 py-1 text-[11px] font-extrabold text-zinc-950 hover:bg-emerald-300"
                              >
                                Bagla
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

            {!isMultiView &&
              canViewContent &&
              activeSource?.enabled &&
              effectivePlaybackMode === 'video' &&
              (isCinemaWorkspace ||
                isIptvWorkspace ||
                activeSource.category === 'cinema_vod' ||
                activeSource.category === 'film' ||
                allAvailableSubtitles.length > 0 ||
                Boolean(subtitleBlobUrl)) && (
                <div ref={subtitleMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setIsSubtitleMenuOpen((prev) => !prev)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                      subtitleBlobUrl
                        ? 'border-purple-400 bg-purple-500/20 text-purple-100'
                        : allAvailableSubtitles.length > 0
                        ? 'border-purple-400/50 bg-zinc-900/80 text-purple-100 hover:border-purple-300'
                        : 'border-zinc-700/90 bg-zinc-900/70 text-zinc-200 hover:border-purple-400 hover:text-purple-200'
                    }`}
                    title="Otomatik Turkce / Ingilizce altyazi sec, varsayilani degistir veya senkron ayarla"
                  >
                    💬{' '}
                    {subtitleBlobUrl
                      ? `Altyazi: Acik${
                          subtitleOffsetSec !== 0
                            ? ` (${subtitleOffsetSec > 0 ? '+' : ''}${subtitleOffsetSec.toFixed(1)}s)`
                            : ''
                        }`
                      : isResolvingAutoSubs
                      ? 'Altyazi...'
                      : allAvailableSubtitles.length > 0
                      ? `Altyazi (${allAvailableSubtitles.length})`
                      : 'Altyazi'}
                  </button>

                  {isSubtitleMenuOpen && (
                    <div className="absolute right-0 top-full z-50 mt-2 w-80 space-y-2.5 rounded-xl border border-zinc-700/90 bg-zinc-950/95 p-3.5 text-xs text-zinc-200 shadow-xl">
                      <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                        <span className="font-semibold text-white">💬 Altyazi &amp; Varsayilan</span>
                        <button
                          type="button"
                          onClick={() => setIsSubtitleMenuOpen(false)}
                          className="rounded px-1.5 py-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
                        >
                          ✕
                        </button>
                      </div>

                      <div className="space-y-1 rounded-lg border border-zinc-800/90 bg-black/70 p-2">
                        <div className="flex items-center justify-between text-[10.5px] text-zinc-400">
                          <span>Varsayilan Acilis Tercihi:</span>
                          <span className="font-semibold text-purple-300">
                            {vodSubDefaultMode === 'manual'
                              ? 'Ben Seceyim'
                              : vodSubDefaultMode === 'smart_tr'
                              ? 'Dublajsizda TR'
                              : 'Her Zaman TR'}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1 pt-0.5">
                          {(
                            [
                              {
                                key: 'manual',
                                label: 'Kapali',
                                hint: 'Altyazilari hazir bulur ama sen tiklamadan acmaz',
                              },
                              {
                                key: 'smart_tr',
                                label: 'Akilli TR',
                                hint: 'Orijinal / Altyazili kopyada TR acar, TR Dublajda kapatir',
                              },
                              {
                                key: 'always_tr',
                                label: 'Hep TR',
                                hint: 'Her VOD film ve dizide ilk Turkce altyaziyi otomatik acar',
                              },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.key}
                              type="button"
                              title={opt.hint}
                              onClick={() => handleChangeVodSubDefaultMode(opt.key)}
                              className={`rounded py-1 text-[11px] font-bold transition ${
                                vodSubDefaultMode === opt.key
                                  ? 'bg-purple-400 text-zinc-950'
                                  : 'bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {subtitleBlobUrl && Boolean(subtitleRawText) && (
                        <div className="flex items-center justify-between gap-1.5 rounded-lg border border-purple-500/35 bg-purple-500/10 px-2.5 py-1.5">
                          <span className="text-[11px] font-medium text-purple-100">
                            ⏱️ Senkron:{' '}
                            <strong>
                              {subtitleOffsetSec > 0 ? '+' : ''}
                              {subtitleOffsetSec.toFixed(1)} sn
                            </strong>
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleAdjustSubtitleOffset(-0.5)}
                              className="rounded border border-purple-400/50 bg-black/70 px-1.5 py-0.5 text-[11px] font-bold text-purple-100 hover:border-purple-300"
                              title="Altyaziyi 0.5 saniye erkene al"
                            >
                              -0.5s
                            </button>
                            {subtitleOffsetSec !== 0 && (
                              <button
                                type="button"
                                onClick={() => handleAdjustSubtitleOffset(0, true)}
                                className="rounded border border-zinc-700 bg-black/70 px-1.5 py-0.5 text-[10.5px] text-zinc-300 hover:text-white"
                                title="Senkron kaymasini sifirla"
                              >
                                0
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleAdjustSubtitleOffset(0.5)}
                              className="rounded border border-purple-400/50 bg-black/70 px-1.5 py-0.5 text-[11px] font-bold text-purple-100 hover:border-purple-300"
                              title="Altyaziyi 0.5 saniye geciktir"
                            >
                              +0.5s
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="max-h-52 space-y-1 overflow-y-auto pr-0.5">
                        <button
                          type="button"
                          onClick={() => disableSubtitles(true)}
                          className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left transition ${
                            activeSubtitleKey === 'off'
                              ? 'border-cyan-400 bg-cyan-500/15 text-cyan-100'
                              : 'border-zinc-800 bg-black/60 text-zinc-300 hover:border-zinc-600'
                          }`}
                        >
                          <span>Kapali</span>
                          {activeSubtitleKey === 'off' && <span>✓</span>}
                        </button>

                        {isResolvingAutoSubs && allAvailableSubtitles.length === 0 && (
                          <p className="rounded-lg border border-zinc-800 bg-black/50 px-2.5 py-2 text-[11px] text-zinc-400">
                            🔍 OpenSubtitles uzerinden Turkce / Ingilizce altyazilar araniyor...
                          </p>
                        )}

                        {allAvailableSubtitles.map((sub, idx) => {
                          const key = `saved-${idx}`;
                          const isSelected = activeSubtitleKey === key;
                          return (
                            <button
                              key={key}
                              type="button"
                              disabled={isLoadingSubtitle}
                              onClick={() =>
                                void activateRemoteSubtitleTrack(sub.url, sub.label, key, true)
                              }
                              className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left transition ${
                                isSelected
                                  ? 'border-purple-400 bg-purple-500/20 text-purple-100'
                                  : 'border-zinc-800 bg-black/60 text-zinc-200 hover:border-purple-400/60'
                              }`}
                            >
                              <span className="truncate">{sub.label}</span>
                              {isSelected && <span>✓</span>}
                            </button>
                          );
                        })}
                      </div>

                      <div className="space-y-2 border-t border-zinc-800 pt-2.5">
                        <label className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-purple-400/55 bg-purple-500/15 px-3 py-1.5 font-semibold text-purple-100 transition hover:border-purple-300">
                          <span>📂 Cihazdan .SRT / .VTT Sec</span>
                          <input
                            type="file"
                            accept=".srt,.vtt,.txt"
                            onChange={(e) => void handleLocalSubtitleFileChange(e)}
                            className="hidden"
                          />
                        </label>

                        <div className="flex gap-1">
                          <input
                            type="text"
                            value={customSubUrlInput}
                            onChange={(e) => setCustomSubUrlInput(e.target.value)}
                            placeholder="Altyazi URL (https://...srt)"
                            className="min-w-0 flex-1 rounded border border-zinc-700 bg-black px-2 py-1 text-[11px] text-zinc-100 outline-none focus:border-purple-400"
                          />
                          <button
                            type="button"
                            disabled={isLoadingSubtitle || !customSubUrlInput.trim()}
                            onClick={() =>
                              void activateRemoteSubtitleTrack(
                                customSubUrlInput,
                                'Harici Altyazi',
                                'custom-url',
                                true,
                              )
                            }
                            className="shrink-0 rounded bg-purple-400 px-2.5 py-1 text-[11px] font-bold text-zinc-950 hover:bg-purple-300 disabled:opacity-50"
                          >
                            Yukle
                          </button>
                        </div>
                      </div>

                      {subtitleFeedback && (
                        <p className="text-[11px] text-purple-200">{subtitleFeedback}</p>
                      )}
                    </div>
                  )}
                </div>
              )}

            {!isMultiView && canViewContent && activeSource?.enabled && (
              <button
                type="button"
                onClick={handleToggleSatelliteInfoBanner}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  isSatelliteInfoVisible
                    ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                    : 'border-zinc-700/90 bg-zinc-900/70 text-zinc-200 hover:border-cyan-400 hover:text-cyan-200'
                }`}
                title="Uydu kanal bilgi barini goster / gizle (Kisayol: I)"
              >
                {isTvMode ? 'ⓘ Kanal Bilgisi' : 'ⓘ Bilgi'}
              </button>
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
                  <div className="absolute right-0 top-full z-50 mt-2 w-72 space-y-3 rounded-xl border border-zinc-700/90 bg-zinc-950/95 p-3.5 text-xs text-zinc-200 shadow-xl">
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
                          Uydu Kanal Bilgi Bari (Kisayol: I):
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
                          onClick={handleToggleQuotaShield}
                          className="flex w-full items-center justify-between rounded-lg border border-zinc-800 bg-black/60 px-2.5 py-1.5 text-left transition hover:border-cyan-500/60"
                          title="Sadece Admin gorur ve degistirebilir — Acikken agir VOD/TS videolari Vercel /api/stream uzerinden gecirilmez"
                        >
                          <span className="text-zinc-300">🛡️ Vercel 10 GB Kota Kalkani</span>
                          <span
                            className={`font-semibold ${
                              quotaShieldEnabled ? 'text-cyan-300' : 'text-zinc-500'
                            }`}
                          >
                            {quotaShieldEnabled ? 'Acik' : 'Kapali'}
                          </span>
                        </button>
                      )}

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
              ? `relative h-full w-full flex-1 min-h-0 ${isStarfishVideoActive ? 'bg-transparent' : 'bg-black'}`
              : `relative aspect-video w-full lg:aspect-auto lg:flex-1 lg:min-h-0 ${
                  isStarfishVideoActive ? 'bg-transparent' : 'bg-black'
                }`
          } ${isFullscreen && !isVideoHoverActive ? 'oled-hide-cursor' : ''}`}
        >
          {/* Sag Ust Hafif Hover Kontrolleri (Sadece fare hareketinde DOM'a eklenir, backdrop-blur kullanmaz) */}
          {!isMultiView && canViewContent && activeSource?.enabled && isVideoHoverActive && (
            <div
              onClick={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              className={`absolute right-3.5 z-30 flex items-center gap-1 rounded-lg border border-white/15 bg-zinc-950/75 p-1 text-xs text-white/90 ${
                isOledStageMode && !isFullscreen && !shouldHideStageChrome ? 'top-14' : 'top-3.5'
              }`}
            >
              {showVodSeekControls && (
                <>
                  <button
                    type="button"
                    onClick={() => performCoalescedVodSeek(-vodSeekStepSec)}
                    className="rounded px-2 py-1 text-[11px] font-bold text-cyan-200 transition hover:bg-white/10"
                    title={`${vodSeekStepSec} sn geri (Sol Ok)`}
                  >
                    ⏪ -{vodSeekStepSec}s
                  </button>
                  <button
                    type="button"
                    onClick={() => performCoalescedVodSeek(vodSeekStepSec)}
                    className="rounded px-2 py-1 text-[11px] font-bold text-cyan-200 transition hover:bg-white/10"
                    title={`${vodSeekStepSec} sn ileri (Sag Ok)`}
                  >
                    +{vodSeekStepSec}s ⏩
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={handleToggleSatelliteInfoBanner}
                className={`rounded px-2 py-1 text-[11px] font-medium transition ${
                  isSatelliteInfoVisible
                    ? 'bg-cyan-500/25 text-cyan-100'
                    : 'text-zinc-200 hover:bg-white/10 hover:text-white'
                }`}
                title="Uydu kanal bilgi barini goster / gizle (Kisayol: I)"
              >
                ⓘ Bilgi
              </button>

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

          {/* Kumanda Rakam Tuslama Kutusu (1-9 tuslanirken sag ustte belirir) */}
          {channelNumberOsd && (
            <div className="pointer-events-none absolute right-5 top-14 z-40 rounded-xl border border-cyan-400/50 bg-zinc-950/85 px-4 py-2 text-base font-semibold tracking-wide text-cyan-200 sm:text-lg">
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
                className="absolute left-4 top-14 z-30 flex items-center gap-2 rounded-xl border border-amber-400/80 bg-zinc-950/90 px-4 py-2 text-xs font-semibold text-amber-200 transition hover:border-amber-300 hover:bg-amber-400 hover:text-zinc-950 sm:text-sm"
              >
                <span>🔇</span>
                <span>Sesi Acmak Icin Tiklayin (OK)</span>
              </button>
            )}

          {/* Harici Oynatici (VLC / PotPlayer / Android VLC Intent) Aktarim Karti */}
          {!isMultiView &&
            !isTvMode &&
            canViewContent &&
            activeSource?.enabled &&
            externalHandoff && (
              <div
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                className="absolute inset-x-4 top-1/2 z-30 mx-auto max-w-lg -translate-y-1/2 rounded-2xl border border-amber-400/65 bg-zinc-950/95 p-4 text-xs text-zinc-100 shadow-2xl"
              >
                <div className="space-y-1.5">
                  <p className="text-sm font-extrabold text-amber-200">
                    {externalHandoff.needsMobileTapConfirm
                      ? `📱 Yayin ${externalHandoff.playerLabel} Icin Hazir`
                      : !externalHandoff.confirmedLaunched && clientOsPlatform === 'windows'
                      ? '⚠️ PC Yerel Akis & VLC Servisi (v3) Bekleniyor'
                      : externalHandoff.reason === 'manual'
                      ? `🟢 Yayin ${externalHandoff.playerLabel} Penceresinde Acildi`
                      : `⚡ Yayin Otomatik Olarak ${externalHandoff.playerLabel} Uygulamasinda Baslatildi`}
                  </p>
                  <p className="text-[11.5px] leading-relaxed text-zinc-300">
                    {externalHandoff.errorMessage
                      ? externalHandoff.errorMessage
                      : externalHandoff.needsMobileTapConfirm
                      ? 'Mobil tarayici guvenlik kurali geregi uygulamaya gecmek icin asagidaki dugmeye bir kez dokunun (dosya indirilmez, dogrudan acilir):'
                      : !externalHandoff.confirmedLaunched && clientOsPlatform === 'windows'
                      ? 'VLC penceresi acilmadiysa asagidaki "⚙️ PC Yerel Akis & VLC Servisini Indir (.bat v3)" dosyasini bir kez calistirin; yerel 127.0.0.1:47831 servisi kurulduktan sonra Chrome onay sormadan VLC aninda acilir.'
                      : '1/1 sunucu koltugu cakismamasi ve cift ses olusmamasi icin tarayici akisi duraklatildi.'}
                  </p>
                </div>

                <div className="mt-3.5 flex flex-wrap items-center gap-2">
                  {clientOsPlatform === 'windows' && !externalHandoff.confirmedLaunched && (
                    <button
                      type="button"
                      onClick={handleDownloadWinVlcBridge}
                      className="rounded-xl bg-emerald-400 px-3.5 py-2 text-xs font-extrabold text-zinc-950 transition hover:bg-emerald-300"
                    >
                      ⚙️ PC Yerel Akis & VLC Servisini Indir (.bat v3)
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void executeExternalPlayerLaunch('vlc', 'manual')}
                    className="rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-extrabold text-zinc-950 transition hover:bg-amber-300"
                  >
                    {externalHandoff.needsMobileTapConfirm
                      ? '🟠 VLC Uygulamasinda Hemen Ac'
                      : "🟠 VLC'de Tekrar Ac"}
                  </button>

                  {clientOsPlatform === 'windows' && (
                    <button
                      type="button"
                      onClick={handleEmergencyM3uOpen}
                      className="rounded-xl border border-amber-400/60 bg-amber-500/15 px-3 py-2 text-xs font-bold text-amber-100 transition hover:border-amber-300 hover:bg-amber-500/25"
                    >
                      📄 Gecici .M3U ile Ac
                    </button>
                  )}

                  {clientOsPlatform === 'android' && (
                    <button
                      type="button"
                      onClick={() => void executeExternalPlayerLaunch('chooser', 'manual')}
                      className="rounded-xl border border-cyan-400/60 bg-cyan-500/15 px-3 py-2 text-xs font-bold text-cyan-100 transition hover:border-cyan-300 hover:bg-cyan-500/25"
                    >
                      📱 Diger Oynatici Sec
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleResumeInBrowserPlayer}
                    className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:border-emerald-400 hover:text-emerald-200"
                  >
                    ▶ Tarayicida Oynat
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyRawStreamUrl}
                    className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:border-cyan-400 hover:text-cyan-200"
                  >
                    📋 Linki Kopyala
                  </button>
                </div>
              </div>
            )}

          {/* H.265 / HEVC Karanlik Ekran Karti (Yalnizca kullanici Oto-VLC ayari KAPALI iken gosterilir) */}
          {!isMultiView &&
            !isTvMode &&
            !externalHandoff &&
            canViewContent &&
            activeSource?.enabled &&
            effectivePlaybackMode === 'video' &&
            isBlackVideoCodecWarning &&
            !isBlackVideoWarningDismissed &&
            playerState !== 'failed' && (
              <div
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                className="absolute inset-x-4 top-1/2 z-30 mx-auto max-w-lg -translate-y-1/2 rounded-2xl border border-amber-400/60 bg-zinc-950/95 p-4 text-xs text-zinc-100 shadow-2xl"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-extrabold text-amber-200">
                      🎬 Ses/Sure Akiyor Ama Goruntu Karanlik mi? (H.265 / HEVC)
                    </p>
                    <p className="mt-1 text-[11.5px] leading-relaxed text-zinc-300">
                      Bu yayin tarayicinin cozemedigi <strong>H.265 (HEVC 10-bit)</strong> veya{' '}
                      <strong>MPEG-2 / MKV</strong> kodegi kullaniyor. Dosya indirmeden dogrudan
                      acabilirsiniz:
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsBlackVideoWarningDismissed(true)}
                    className="rounded-lg border border-zinc-700 px-2 py-1 text-[11px] text-zinc-400 hover:border-zinc-500 hover:text-white"
                  >
                    ✕
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void executeExternalPlayerLaunch('vlc', 'manual')}
                    className="rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-extrabold text-zinc-950 transition hover:bg-amber-300"
                  >
                    🟠 VLC&apos;de Dogrudan Ac
                  </button>

                  {clientOsPlatform === 'windows' && (
                    <button
                      type="button"
                      onClick={() => void executeExternalPlayerLaunch('potplayer', 'manual')}
                      className="rounded-xl border border-amber-400/60 bg-amber-500/15 px-3 py-2 text-xs font-bold text-amber-100 transition hover:border-amber-300 hover:bg-amber-500/25"
                    >
                      🟡 PotPlayer&apos;da Ac
                    </button>
                  )}

                  {canCastToTv && (
                    <button
                      type="button"
                      onClick={onCastActiveSourceToTv}
                      className="rounded-xl border border-emerald-400/65 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-100 transition hover:border-emerald-300 hover:bg-emerald-500/25"
                    >
                      📺 LG TV&apos;de Ac
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleCopyRawStreamUrl}
                    className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:border-cyan-400 hover:text-cyan-200"
                  >
                    📋 Linki Kopyala
                  </button>
                </div>
              </div>
            )}

          {/* Gecici Kurtarma / Aksiyon Bildirimi */}
          {(recoveryNotice || actionNotice) && playerState !== 'failed' && (
            <div
              className={`pointer-events-none absolute left-4 top-3.5 z-30 max-w-md rounded-lg border px-3 py-1.5 text-xs ${
                isReconnecting
                  ? 'animate-pulse border-amber-400/60 bg-zinc-950/85 text-amber-200'
                  : recoveryNotice
                  ? 'border-emerald-400/50 bg-zinc-950/85 text-emerald-200'
                  : 'border-zinc-700/80 bg-zinc-950/80 text-cyan-200'
              }`}
            >
              {recoveryNotice || actionNotice}
            </div>
          )}

          {/* UYDU ALICISI TARZI ALT KANAL GECIS & YAYIN BILGI BARI (Sifir backdrop-blur, VOD cubuguyla ust uste binmez) */}
          {shouldRenderSatelliteBannerDom && activeSource && !isStarfishVideoActive && (
            <div
              aria-hidden={!isSatelliteInfoVisible}
              className={`pointer-events-none absolute inset-x-3 z-30 mx-auto max-w-3xl rounded-xl border border-white/15 border-t-cyan-400/55 bg-zinc-950/85 px-3.5 py-2.5 transition-[opacity,transform,bottom] duration-200 sm:inset-x-6 sm:px-4 sm:py-3 ${
                showVodSeekControls && (isVodDeckVisible || vodTimeline.isPaused)
                  ? 'bottom-28 sm:bottom-32'
                  : 'bottom-12 sm:bottom-14'
              } ${
                isSatelliteInfoVisible
                  ? 'translate-y-0 opacity-100'
                  : 'translate-y-2 opacity-0'
              }`}
            >
              <div className="flex items-center gap-3 sm:gap-4">
                {/* Sol: Uydu Kanal Numarasi Kutusu */}
                <div className="flex h-11 w-12 shrink-0 flex-col items-center justify-center rounded-lg border border-cyan-400/35 bg-cyan-500/10 text-cyan-200 sm:h-12 sm:w-14">
                  <span className="text-[9px] font-semibold uppercase tracking-wider text-cyan-300/75">
                    CH
                  </span>
                  <span className="text-base font-bold leading-none tracking-tight text-white sm:text-lg">
                    {satelliteChannelNumberText}
                  </span>
                </div>

                {/* Orta: Kanal Ismi, Kategori ve Teknik Yayin Seridi */}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`max-w-full truncate font-bold tracking-tight text-white ${
                        isTvMode ? 'text-lg sm:text-xl' : 'text-sm sm:text-base'
                      }`}
                    >
                      {activeSource.name}
                    </span>

                    <span className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                      {isEphemeralSourceId(activeSource.id)
                        ? 'Anlik Yayin'
                        : categoryLabel(activeSource.category)}
                    </span>

                    {activeVariantCount > 1 && (
                      <span className="rounded border border-amber-400/35 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">
                        {getSourceVariantLabel(activeVariantIndex, customVariantLabels)}
                      </span>
                    )}

                    {effectivePlaybackMode === 'video' && liveEdgeState.isLive && (
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                          liveEdgeState.isAtLiveEdge
                            ? 'border-red-500/40 bg-red-500/15 text-red-100'
                            : 'border-amber-400/50 bg-amber-500/15 text-amber-100'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            liveEdgeState.isAtLiveEdge ? 'bg-red-500' : 'bg-amber-400'
                          }`}
                        />
                        {liveEdgeState.isAtLiveEdge
                          ? 'CANLI'
                          : `-${Math.max(1, Math.round(liveEdgeState.behindSeconds))} sn`}
                      </span>
                    )}
                  </div>

                  {/* Alt Teknik Satir: Cozunurluk, FPS, Motor ve Kalite Secenekleri */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-300 sm:text-xs">
                    {effectivePlaybackMode === 'video' ? (
                      <>
                        {videoQualityTier && (
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                              videoQualityTier.includes('4K') ||
                              videoQualityTier.includes('2K') ||
                              videoQualityTier.includes('1080p')
                                ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-100'
                                : videoQualityTier.includes('720p')
                                ? 'border-sky-400/35 bg-sky-500/15 text-sky-100'
                                : 'border-white/15 bg-white/5 text-zinc-200'
                            }`}
                          >
                            {videoQualityTier}
                          </span>
                        )}

                        <span className="font-medium text-zinc-100">
                          {videoResolution !== '-'
                            ? videoResolution
                            : playerState === 'loading'
                            ? 'Yayina baglaniliyor...'
                            : 'Cozunurluk okunuyor...'}
                        </span>

                        {videoFps !== '-' && (
                          <>
                            <span className="text-zinc-500">•</span>
                            <span
                              className={
                                numericFps !== null && numericFps >= 45
                                  ? 'rounded border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-100'
                                  : 'font-medium text-zinc-200'
                              }
                            >
                              {videoFps}
                            </span>
                          </>
                        )}

                        {engineLabel && (
                          <>
                            <span className="text-zinc-500">•</span>
                            <span className="text-zinc-400">{engineLabel}</span>
                          </>
                        )}

                        {availableResolutionListText && (
                          <span className="hidden text-[11px] text-zinc-400 md:inline">
                            • Kaliteler:{' '}
                            <span className="text-zinc-200">{availableResolutionListText}</span>
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-zinc-300">
                        Web Yayini (Iframe) • Harici oynatici uzerinden aktariliyor
                      </span>
                    )}
                  </div>
                </div>

                {/* Sag: Saat ve Siradaki Kanal Ipucu */}
                <div className="hidden shrink-0 flex-col items-end justify-center border-l border-white/10 pl-3 text-right sm:flex">
                  {bannerClockText && (
                    <span className="text-sm font-semibold tabular-nums text-zinc-100">
                      {bannerClockText}
                    </span>
                  )}
                  {nextChannelPeekName && (
                    <span className="max-w-[140px] truncate text-[10px] text-zinc-400">
                      CH▲ {nextChannelPeekName}
                    </span>
                  )}
                </div>
              </div>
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
                  onReportLiveTelemetry={onReportLiveTelemetry}
                />
              ))}
            </div>
          ) : activeSource?.enabled ? (
            effectivePlaybackMode === 'video' ? (
              <div
                className="relative h-full w-full"
                onClick={() => {
                  if (showVodSeekControls && isTvMode) {
                    wakeVodDeck();
                  }
                }}
              >
                <video
                  ref={videoRef}
                  className={`h-full w-full object-contain ${
                    isStarfishVideoActive ? 'pointer-events-none opacity-0' : ''
                  }`}
                  controls={!showVodSeekControls && !isStarfishVideoActive}
                  autoPlay
                  playsInline
                  onCanPlay={onVideoCanPlay}
                  onError={onVideoError}
                >
                  {subtitleBlobUrl && (
                    <track
                      key={subtitleBlobUrl}
                      kind="subtitles"
                      src={subtitleBlobUrl}
                      srcLang="tr"
                      label={activeSubtitleLabel}
                      default
                    />
                  )}
                </video>

                {isStarfishVideoActive && activeStarfishSubtitleText && (
                  <div
                    className={`pointer-events-none absolute inset-x-6 z-30 flex justify-center text-center ${
                      showVodSeekControls && (isVodDeckVisible || vodTimeline.isPaused)
                        ? 'bottom-28'
                        : 'bottom-8'
                    }`}
                  >
                    <p className="max-w-3xl whitespace-pre-line rounded-xl bg-black/80 px-4 py-1.5 text-base font-semibold leading-snug text-white shadow-lg sm:text-xl">
                      {activeStarfishSubtitleText}
                    </p>
                  </div>
                )}

                {showVodSeekControls && (isVodDeckVisible || vodTimeline.isPaused) && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    className="absolute inset-x-3 bottom-3 z-30 mx-auto max-w-4xl rounded-2xl border border-zinc-700/90 bg-zinc-950/95 px-4 py-3 text-xs text-zinc-100 shadow-2xl"
                  >
                    {/* Tiklanabilir Buyuk TV Sihirli Kumanda VOD Zaman Cubugu */}
                    {vodTimeline.durationSec > 0 && (
                      <div className="mb-2.5 space-y-1.5">
                        <div
                          role="slider"
                          tabIndex={0}
                          aria-label="VOD Zaman Cubugu"
                          aria-valuemin={0}
                          aria-valuemax={Math.round(vodTimeline.durationSec)}
                          aria-valuenow={Math.round(vodTimeline.currentSec)}
                          onClick={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            if (rect.width > 0) {
                              handleScrubVodTimelineRatio((e.clientX - rect.left) / rect.width);
                            }
                          }}
                          className="group relative h-3.5 w-full cursor-pointer overflow-hidden rounded-full border border-zinc-700 bg-zinc-900"
                          title="Istediginiz dakikaya atlamak icin Sihirli Kumanda veya fare ile tiklayin"
                        >
                          <div
                            className="absolute inset-y-0 left-0 bg-zinc-700/70"
                            style={{
                              width: `${Math.min(
                                100,
                                (vodTimeline.bufferedSec / vodTimeline.durationSec) * 100,
                              )}%`,
                            }}
                          />
                          <div
                            className="absolute inset-y-0 left-0 bg-cyan-400 transition-[width] duration-150"
                            style={{
                              width: `${Math.min(
                                100,
                                (vodTimeline.currentSec / vodTimeline.durationSec) * 100,
                              )}%`,
                            }}
                          />
                        </div>
                        <div className="flex items-center justify-between font-mono text-[11.5px] font-bold text-zinc-300">
                          <span className="text-cyan-200">
                            {formatDurationClock(vodTimeline.currentSec)}
                          </span>
                          <span className="truncate px-2 font-sans text-[11px] font-semibold text-zinc-400">
                            {activeSource.name}
                          </span>
                          <span>
                            -{formatDurationClock(Math.max(0, vodTimeline.durationSec - vodTimeline.currentSec))}{' '}
                            / {formatDurationClock(vodTimeline.durationSec)}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* TV Kumanda & Fare Dostu Buyuk Ileri / Geri Sarma Dugmeleri */}
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => performCoalescedVodSeek(-60)}
                        className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-extrabold text-zinc-200 transition hover:border-cyan-400 hover:text-cyan-200"
                      >
                        ⏮ -1 dk
                      </button>
                      <button
                        type="button"
                        onClick={() => performCoalescedVodSeek(-vodSeekStepSec)}
                        className="rounded-xl border border-cyan-500/50 bg-cyan-500/15 px-3.5 py-2 text-xs font-extrabold text-cyan-100 transition hover:border-cyan-300 hover:bg-cyan-500/25"
                      >
                        ⏪ -{vodSeekStepSec} sn
                      </button>
                      <button
                        type="button"
                        onClick={handleToggleVodPlayPause}
                        className="rounded-xl bg-cyan-400 px-4 py-2 text-xs font-extrabold text-zinc-950 transition hover:bg-cyan-300"
                      >
                        {vodTimeline.isPaused ? '▶ Oynat' : '⏸ Duraklat'}
                      </button>
                      <button
                        type="button"
                        onClick={() => performCoalescedVodSeek(vodSeekStepSec)}
                        className="rounded-xl border border-cyan-500/50 bg-cyan-500/15 px-3.5 py-2 text-xs font-extrabold text-cyan-100 transition hover:border-cyan-300 hover:bg-cyan-500/25"
                      >
                        +{vodSeekStepSec} sn ⏩
                      </button>
                      <button
                        type="button"
                        onClick={() => performCoalescedVodSeek(60)}
                        className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-extrabold text-zinc-200 transition hover:border-cyan-400 hover:text-cyan-200"
                      >
                        +1 dk ⏭
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <iframe
                key={`${iframeKey}-${localIframeRevision}-${reloadNonce}-${activeVariantIndex}`}
                ref={iframeRef}
                src={normalizeSocialVideoWatchToEmbedUrl(activeSource.url.split('|')[0])}
                title="Canli Yayin"
                className="h-full w-full"
                referrerPolicy="origin"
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

        {!isMultiView &&
          canViewContent &&
          playerState === 'failed' &&
          !externalHandoff &&
          activeSource && (
          <div className="shrink-0 border-t border-zinc-800 bg-zinc-950/90 px-4 py-2.5">
            <p className="text-xs text-rose-300">{playerMessage}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {!isTvMode && clientOsPlatform !== 'tv' && Boolean(rawExternalStreamUrl) && (
                <button
                  type="button"
                  onClick={() => void executeExternalPlayerLaunch('vlc', 'manual')}
                  className="rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-extrabold text-zinc-950 transition hover:bg-amber-300"
                >
                  🟠 VLC&apos;de Dogrudan Ac
                </button>
              )}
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
                  {getSourceVariantLabel(nextVariantIndex, customVariantLabels)} Kaynagina Gec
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
