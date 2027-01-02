import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import {
  getUrlPathExtension,
  isHlsUrl,
  isMpegTsUrl,
  isStaticDirectMediaUrl,
} from './streamHelpers';
import {
  buildFreshWorkerPlayRetryUrl,
  buildLocalEngineHuhuPlayUrl,
  buildLocalVlcPipeStreamUrl,
  buildVercelTunnelPlayUrl,
  getHuhuWorkerBaseUrl,
  isAlreadyProxiedStreamUrl,
  isHuhuPlayUrl,
  parseAnyHuhuTarget,
  parseVercelTunnelHuhuUrl,
  parseWorkerBackedHuhuUrl,
  resolveHuhuPlayUrl,
  unwrapWorkerProxiedStreamUrl,
  upgradeRawStreamUrlForHttpsPlayback,
  withFreshStreamAttemptParams,
  type HuhuResolveVia,
} from './huhuHelpers';
import {
  canUseStreamTunnelNow,
  getActiveLocalStreamEngineOrigin,
  getActiveVlcPipeOrigin,
  isLocalVlcPipeAvailable,
  isQuotaShieldAdminUnlocked,
  isVercelQuotaShieldEnabled,
  stopActiveLocalVlcPipeSession,
} from './localStreamEngine';
import {
  getRememberedDecoder,
  rememberWorkingDecoder,
  type RememberedProxyMode,
} from './decoderMemory';
import { isSmartTvBrowser } from './tvEnvironment';

export type AudioTrackOption = {
  index: number;
  label: string;
};

export type QualityLevelOption = {
  index: number;
  height: number;
  width: number;
  bitrate: number;
  label: string;
  shortLabel: string;
};

export type PreferredQualityMode = 'auto' | 'highest';

export type QualitySelectionValue = 'auto' | 'highest' | number;

export type QualityStateSnapshot = {
  levels: QualityLevelOption[];
  selection: QualitySelectionValue;
  playingLevelIndex: number;
  playingShortLabel: string;
};

export const EMPTY_QUALITY_STATE: QualityStateSnapshot = {
  levels: [],
  selection: 'auto',
  playingLevelIndex: -1,
  playingShortLabel: '',
};

export type LiveEdgeStateSnapshot = {
  isLive: boolean;
  behindSeconds: number;
  isAtLiveEdge: boolean;
  isCatchingUp: boolean;
  playbackRate: number;
  userRewound: boolean;
};

export const EMPTY_LIVE_EDGE_STATE: LiveEdgeStateSnapshot = {
  isLive: false,
  behindSeconds: 0,
  isAtLiveEdge: true,
  isCatchingUp: false,
  playbackRate: 1,
  userRewound: false,
};

export type SeekToLiveResult = {
  ok: boolean;
  isLive: boolean;
  jumped: boolean;
  closedSeconds: number;
  message: string;
};

const PREFERRED_QUALITY_STORAGE_KEY = 'stream-hub-preferred-quality-v2';
const AUTO_CATCHUP_STORAGE_KEY = 'stream-hub-auto-catchup-v1';

const LIVE_EDGE_THRESHOLD_SEC = 4.0;
const CATCHUP_START_THRESHOLD_SEC = 5.5;
const CATCHUP_STOP_THRESHOLD_SEC = 2.0;
const CATCHUP_SNAP_JUMP_THRESHOLD_SEC = 30.0;
const CATCHUP_PLAYBACK_RATE = 1.04;

export function getPreferredQualityMode(): PreferredQualityMode {
  if (typeof window === 'undefined') return 'auto';
  try {
    const saved = localStorage.getItem(PREFERRED_QUALITY_STORAGE_KEY);
    if (saved === 'highest' || saved === 'auto') {
      return saved;
    }
    return isSmartTvBrowser() ? 'highest' : 'auto';
  } catch {
    return 'auto';
  }
}

export function setPreferredQualityMode(mode: PreferredQualityMode): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PREFERRED_QUALITY_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota errors.
  }
}

export function getAutoCatchUpPreference(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = localStorage.getItem(AUTO_CATCHUP_STORAGE_KEY);
    if (saved === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function setAutoCatchUpPreference(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(AUTO_CATCHUP_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors.
  }
}

function formatBitrate(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '';
  if (bps >= 1_000_000) {
    return `${(bps / 1_000_000).toFixed(1)} Mbps`;
  }
  if (bps >= 1_000) {
    return `${Math.round(bps / 1_000)} kbps`;
  }
  return '';
}

function buildQualityLevelOptions(hls: Hls): QualityLevelOption[] {
  const rawLevels = hls.levels ?? [];
  if (rawLevels.length === 0) return [];

  const heightCounts = new Map<number, number>();
  for (const lvl of rawLevels) {
    if (lvl.height > 0) {
      heightCounts.set(lvl.height, (heightCounts.get(lvl.height) ?? 0) + 1);
    }
  }

  const mapped: QualityLevelOption[] = rawLevels.map((lvl, idx) => {
    const height = lvl.height || 0;
    const width = lvl.width || 0;
    const bitrate = lvl.bitrate || 0;
    const bitrateText = formatBitrate(bitrate);

    let shortLabel = '';
    if (height > 0) {
      shortLabel = `${height}p`;
    } else if (lvl.name && lvl.name.trim()) {
      shortLabel = lvl.name.trim();
    } else if (bitrateText) {
      shortLabel = bitrateText;
    } else {
      shortLabel = `Kalite ${idx + 1}`;
    }

    let label = shortLabel;
    if (height > 0 && (heightCounts.get(height) ?? 0) > 1 && bitrateText) {
      label = `${height}p (${bitrateText})`;
    }

    return {
      index: idx,
      height,
      width,
      bitrate,
      label,
      shortLabel,
    };
  });

  mapped.sort((a, b) => {
    if (b.height !== a.height) return b.height - a.height;
    if (b.bitrate !== a.bitrate) return b.bitrate - a.bitrate;
    return a.index - b.index;
  });

  return mapped;
}

export type StreamEngineCallbacks = {
  onFatalError: (message: string) => void;
  onAudioTracksChange?: (tracks: AudioTrackOption[], activeIndex: number) => void;
  onQualityLevelsChange?: (state: QualityStateSnapshot) => void;
  onLiveEdgeStateChange?: (state: LiveEdgeStateSnapshot) => void;
  onEngineResolved?: (engineLabel: string) => void;
  onReconnecting?: (attempt: number, maxAttempts: number, reason: string) => void;
  onReconnected?: () => void;
  onBlackVideoDetected?: (reason: string) => void;
};

export type AttachStreamOptions = {
  persistGlobalPreference?: boolean;
  initialQualityMode?: PreferredQualityMode;
  initialAutoCatchUp?: boolean;
};

export type AttachedStreamController = {
  destroy: () => void;
  setAudioTrack: (trackIndex: number) => void;
  setQualitySelection: (selection: QualitySelectionValue) => void;
  seekToLive: () => SeekToLiveResult;
  setAutoCatchUp: (enabled: boolean) => void;
  isFallbackPending: () => boolean;
  isRecovering: () => boolean;
};

type EngineKind = 'native' | 'hls' | 'mpegts' | 'vlcpipe';

type StartEngineOptions = {
  isReconnect: boolean;
  savedMuted: boolean;
  savedVolume: number;
};

const MAX_LIVE_RECONNECT_ATTEMPTS = 3;
const INITIAL_FALLBACK_TIMEOUT_MS = 4500;
const RECONNECT_ATTEMPT_TIMEOUT_MS = 14000;
const WATCHDOG_INTERVAL_MS = 2000;
const LIVE_MONITOR_INTERVAL_MS = 1000;
const STALL_THRESHOLD_MS = 8000;
const HEALTHY_RESET_MS = 8000;

function getBufferedEnd(video: HTMLVideoElement): number {
  try {
    const buf = video.buffered;
    if (!buf || buf.length === 0) return 0;
    return buf.end(buf.length - 1);
  } catch {
    return 0;
  }
}

function getSeekableEnd(video: HTMLVideoElement): number {
  try {
    const seek = video.seekable;
    if (!seek || seek.length === 0) return 0;
    const end = seek.end(seek.length - 1);
    return Number.isFinite(end) ? end : 0;
  } catch {
    return 0;
  }
}

function applySafePlaybackRate(video: HTMLVideoElement, rate: number): void {
  try {
    const pitchVideo = video as HTMLVideoElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
      mozPreservesPitch?: boolean;
    };
    if ('preservesPitch' in pitchVideo) {
      pitchVideo.preservesPitch = true;
    } else if ('webkitPreservesPitch' in pitchVideo) {
      pitchVideo.webkitPreservesPitch = true;
    } else if ('mozPreservesPitch' in pitchVideo) {
      pitchVideo.mozPreservesPitch = true;
    }

    if (Math.abs(video.playbackRate - rate) > 0.005) {
      video.playbackRate = rate;
    }
  } catch {
    // Ignore temporary browser playbackRate restrictions.
  }
}

function resetVideoElement(video: HTMLVideoElement): void {
  try {
    applySafePlaybackRate(video, 1);
    video.defaultPlaybackRate = 1;
    video.pause();
    video.removeAttribute('src');
    video.load();
  } catch {
    // Ignore media element reset errors.
  }
}

function destroyMpegtsInstance(player: mpegts.Player | null): void {
  if (!player) return;
  try {
    player.pause();
    player.unload();
    player.detachMediaElement();
    player.destroy();
  } catch {
    // Ignore cleanup errors on already detached elements.
  }
}

export function attachStreamToVideo(
  video: HTMLVideoElement,
  url: string,
  callbacks: StreamEngineCallbacks,
  engineOptions?: AttachStreamOptions,
): AttachedStreamController {
  const persistGlobalPreference = engineOptions?.persistGlobalPreference ?? true;
  const initialMode = engineOptions?.initialQualityMode ?? getPreferredQualityMode();
  const isTv = isSmartTvBrowser();

  let disposed = false;
  let hasMediaLoaded = false;
  let hasPlayableData = false;
  let fallbackPending = false;
  let recovering = false;
  let reconnectAttempt = 0;
  let mediaErrorRecoveryCount = 0;
  let desiredMuted = video.muted;
  let desiredVolume = Number.isFinite(video.volume) ? video.volume : 1;

  let qualitySelection: QualitySelectionValue = initialMode;
  let lockedResolutionHeight: number | null = null;
  let cachedLevels: QualityLevelOption[] = [];

  let autoCatchUpEnabled = engineOptions?.initialAutoCatchUp ?? getAutoCatchUpPreference();
  let hlsDetailsLive: boolean | null = null;
  let hlsTargetDuration = 6;
  let isCatchingUp = false;
  let userRewound = false;
  let maxPlayedTime = 0;
  let programmaticSeekUntilMs = 0;
  let lastAutoSnapAtMs = 0;
  let pausedStartedAtMs: number | null = null;
  let accumulatedPauseDebtSec = 0;
  let lastEmittedLiveState: LiveEdgeStateSnapshot = { ...EMPTY_LIVE_EDGE_STATE };

  let hlsInstance: Hls | null = null;
  let mpegtsInstance: mpegts.Player | null = null;
  let fallbackTimerId: number | null = null;
  let reconnectDelayTimerId: number | null = null;
  let reconnectAttemptTimerId: number | null = null;
  let watchdogIntervalId: number | null = null;
  let liveMonitorIntervalId: number | null = null;

  let lastObservedTime = -1;
  let stalledMs = 0;
  let healthyPlayMs = 0;
  let lastZeroVideoSampleTime = -1;
  let zeroVideoPlayingAccumMs = 0;
  let triedHlsAvcLevelFallback = false;
  let notifiedBlackVideoOnce = false;
  let savedVodResumeTimeSec = 0;
  let pendingNativeSeekRestoreSec: number | null = null;
  let midVodRecoveryCount = 0;

  const emitLiveStateIfChanged = (next: LiveEdgeStateSnapshot, force = false) => {
    if (disposed) return;
    const prev = lastEmittedLiveState;
    const prevRoundedLag = prev.isAtLiveEdge ? 0 : Math.round(prev.behindSeconds);
    const nextRoundedLag = next.isAtLiveEdge ? 0 : Math.round(next.behindSeconds);

    if (
      !force &&
      prev.isLive === next.isLive &&
      prev.isAtLiveEdge === next.isAtLiveEdge &&
      prev.isCatchingUp === next.isCatchingUp &&
      prev.userRewound === next.userRewound &&
      prevRoundedLag === nextRoundedLag
    ) {
      return;
    }

    lastEmittedLiveState = next;
    callbacks.onLiveEdgeStateChange?.(next);
  };

  const resetLiveTrackingVariables = () => {
    hlsDetailsLive = null;
    hlsTargetDuration = 6;
    isCatchingUp = false;
    userRewound = false;
    maxPlayedTime = 0;
    programmaticSeekUntilMs = 0;
    pausedStartedAtMs = null;
    accumulatedPauseDebtSec = 0;
    applySafePlaybackRate(video, 1);
  };

  const emitEmptyQuality = () => {
    cachedLevels = [];
    callbacks.onQualityLevelsChange?.({
      levels: [],
      selection: qualitySelection === 'highest' ? 'highest' : 'auto',
      playingLevelIndex: -1,
      playingShortLabel: '',
    });
  };

  const emitHlsQualityState = (hls: Hls) => {
    if (disposed || hlsInstance !== hls) return;
    const playingIdx = hls.currentLevel;
    const playingOption = cachedLevels.find((item) => item.index === playingIdx);
    callbacks.onQualityLevelsChange?.({
      levels: cachedLevels,
      selection: qualitySelection,
      playingLevelIndex: playingIdx,
      playingShortLabel: playingOption?.shortLabel ?? '',
    });
  };

  const applySelectionToHls = (hls: Hls) => {
    if (cachedLevels.length <= 1) return;

    if (qualitySelection === 'auto') {
      hls.currentLevel = -1;
      return;
    }

    if (qualitySelection === 'highest') {
      const highest = cachedLevels[0];
      if (highest) {
        hls.currentLevel = highest.index;
      }
      return;
    }

    if (typeof qualitySelection === 'number') {
      const exactExists = cachedLevels.some((item) => item.index === qualitySelection);
      if (exactExists) {
        hls.currentLevel = qualitySelection;
        return;
      }

      if (lockedResolutionHeight !== null && lockedResolutionHeight > 0) {
        const matchedByHeight = cachedLevels.find(
          (item) => item.height === lockedResolutionHeight,
        );
        if (matchedByHeight) {
          qualitySelection = matchedByHeight.index;
          hls.currentLevel = matchedByHeight.index;
          return;
        }
      }

      qualitySelection = 'auto';
      hls.currentLevel = -1;
    }
  };

  const clearFallbackTimer = () => {
    if (fallbackTimerId !== null) {
      window.clearTimeout(fallbackTimerId);
      fallbackTimerId = null;
    }
  };

  const clearReconnectTimers = () => {
    if (reconnectDelayTimerId !== null) {
      window.clearTimeout(reconnectDelayTimerId);
      reconnectDelayTimerId = null;
    }
    if (reconnectAttemptTimerId !== null) {
      window.clearTimeout(reconnectAttemptTimerId);
      reconnectAttemptTimerId = null;
    }
  };

  let wasVlcPipeRunning = false;

  const cleanupEngines = () => {
    clearFallbackTimer();
    if (hlsInstance) {
      hlsInstance.destroy();
      hlsInstance = null;
    }
    if (mpegtsInstance) {
      destroyMpegtsInstance(mpegtsInstance);
      mpegtsInstance = null;
    }
    if (wasVlcPipeRunning) {
      wasVlcPipeRunning = false;
      stopActiveLocalVlcPipeSession();
    }
  };

  const initialLocalOrigin = getActiveLocalStreamEngineOrigin();
  const anyHuhuTarget = parseAnyHuhuTarget(url);
  const useDirectLocalHuhuEngine = Boolean(initialLocalOrigin && anyHuhuTarget);

  const parsedWorkerHuhu = !useDirectLocalHuhuEngine ? parseWorkerBackedHuhuUrl(url) : null;
  const parsedTunnelHuhu = !useDirectLocalHuhuEngine ? parseVercelTunnelHuhuUrl(url) : null;
  const shouldResolveSavedTunnelDynamically =
    !useDirectLocalHuhuEngine &&
    Boolean(parsedTunnelHuhu) &&
    isVercelQuotaShieldEnabled();
  const isHuhuFixedSource =
    !useDirectLocalHuhuEngine && (isHuhuPlayUrl(url) || shouldResolveSavedTunnelDynamically);
  const isWorkerBackedHuhu = Boolean(parsedWorkerHuhu);
  const isVercelTunnelHuhu = Boolean(parsedTunnelHuhu) && !shouldResolveSavedTunnelDynamically;

  const preparePlayableStreamUrl = (
    candidateUrl: string,
    mode: 'normal' | 'force-proxy' | 'force-vercel' = 'normal',
  ): {
    finalUrl: string;
    via: HuhuResolveVia | null;
  } => {
    const activeLocal = getActiveLocalStreamEngineOrigin();
    const candidateHuhu = parseAnyHuhuTarget(candidateUrl);
    if (activeLocal && candidateHuhu) {
      return {
        finalUrl: buildLocalEngineHuhuPlayUrl(activeLocal, candidateHuhu, false),
        via: 'vercel-tunnel',
      };
    }
    if (parseWorkerBackedHuhuUrl(candidateUrl) && mode !== 'force-vercel') {
      try {
        const cleanW = new URL(candidateUrl);
        if (activeLocal || isVercelQuotaShieldEnabled()) {
          cleanW.searchParams.delete('panel');
        }
        return { finalUrl: cleanW.href, via: 'cloudflare-worker' };
      } catch {
        return { finalUrl: candidateUrl, via: 'cloudflare-worker' };
      }
    }
    const tunnelHuhu = parseVercelTunnelHuhuUrl(candidateUrl);
    if (tunnelHuhu) {
      const redirected = buildVercelTunnelPlayUrl(tunnelHuhu, false);
      const via: HuhuResolveVia = redirected.includes('/api/stream?')
        ? 'vercel-tunnel'
        : 'cloudflare-worker';
      return { finalUrl: redirected, via };
    }
    return upgradeRawStreamUrlForHttpsPlayback(candidateUrl, {
      forceProxy: mode === 'force-proxy',
      forceVercelTunnel: mode === 'force-vercel',
    });
  };

  const rememberedDecoder = getRememberedDecoder(url);
  const initialProxyMode: RememberedProxyMode =
    rememberedDecoder?.proxyMode === 'force-vercel' && !canUseStreamTunnelNow()
      ? 'force-proxy'
      : rememberedDecoder?.proxyMode || 'normal';
  const initialPrepared = isHuhuFixedSource
    ? { finalUrl: url, via: null }
    : preparePlayableStreamUrl(url, initialProxyMode);
  let activeStreamUrl = initialPrepared.finalUrl;
  let huhuResolvedVia: HuhuResolveVia | null = initialPrepared.via;
  let triedWorkerProxyFailover =
    initialProxyMode !== 'normal' || isAlreadyProxiedStreamUrl(activeStreamUrl);
  let triedVercelTunnelFailover =
    initialProxyMode === 'force-vercel' ||
    !canUseStreamTunnelNow() ||
    activeStreamUrl.includes('/api/stream?');
  let savedWorkingDecoderOnce = false;
  let huhuPreRefreshTimerId: number | null = null;

  const appendVlcPipeIfSupported = (baseOrder: EngineKind[]): EngineKind[] => {
    if (!isLocalVlcPipeAvailable() || baseOrder.includes('vlcpipe')) {
      return baseOrder;
    }
    return [...baseOrder, 'vlcpipe'];
  };

  const toRawTsFallbackUrl = (candidate: string): string => {
    if (!candidate.includes('/api/stream?')) return candidate;
    try {
      const parsed = new URL(candidate, 'http://127.0.0.1:47831');
      parsed.searchParams.delete('expect');
      const curMode = (parsed.searchParams.get('mode') || '').toLowerCase();
      if (curMode === 'play') {
        parsed.searchParams.set('raw_ts', '1');
      } else if (curMode === 'm3u8') {
        parsed.searchParams.set('mode', 'seg');
        parsed.searchParams.set('ext', 'ts');
      }
      return candidate.startsWith('/') ? `${parsed.pathname}${parsed.search}` : parsed.href;
    } catch {
      return candidate;
    }
  };

  const withExpectM3u8ForLocalHls = (candidate: string): string => {
    if (!/^http:\/\/(?:127\.0\.0\.1|localhost|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)(?::\d+)?\/api\/stream\?/i.test(candidate)) {
      return candidate;
    }
    try {
      const parsed = new URL(candidate);
      const curMode = (parsed.searchParams.get('mode') || '').toLowerCase();
      if (curMode === 'play' || curMode === 'm3u8') {
        parsed.searchParams.delete('raw_ts');
        parsed.searchParams.set('expect', 'm3u8');
        return parsed.href;
      }
      return candidate;
    } catch {
      return candidate;
    }
  };

  const computeEngineOrderForUrl = (targetUrl: string, formatHint = ''): EngineKind[] => {
    if (targetUrl.includes('mode=portal') && targetUrl.includes('kind=vod')) {
      return appendVlcPipeIfSupported(['native', 'hls', 'mpegts']);
    }
    if (isStaticDirectMediaUrl(targetUrl)) return ['native'];
    if (
      Boolean(parseWorkerBackedHuhuUrl(targetUrl)) ||
      Boolean(parseVercelTunnelHuhuUrl(targetUrl)) ||
      isHlsUrl(targetUrl)
    ) {
      const isLocalLoopback = /^http:\/\/(?:127\.0\.0\.1|localhost|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)(?::\d+)?\//i.test(targetUrl);
      return appendVlcPipeIfSupported(isLocalLoopback ? ['hls', 'mpegts'] : ['hls']);
    }
    if (
      getUrlPathExtension(targetUrl) === 'ts' ||
      (/\/(?:seg|api\/stream)\?/i.test(targetUrl) &&
        /(?:^|[?&])ext=(ts|mpegts)(?:&|$)/i.test(targetUrl)) ||
      /\/direct\.ts(\?|$)/i.test(targetUrl)
    ) {
      return appendVlcPipeIfSupported(['mpegts']);
    }
    if (formatHint === 'hls') {
      return appendVlcPipeIfSupported(['hls', 'mpegts']);
    }
    if (isMpegTsUrl(targetUrl)) {
      return appendVlcPipeIfSupported(['mpegts', 'hls']);
    }
    return appendVlcPipeIfSupported(['hls', 'mpegts']);
  };

  const formatEngineDisplay = (base: string): string => {
    if (huhuResolvedVia === 'cloudflare-worker') return `${base} • Huhu TV Worker`;
    if (huhuResolvedVia === 'vercel-tunnel') return `${base} • HTTPS Port Koprusu`;
    if (huhuResolvedVia === 'chrome-bridge') return `${base} • Huhu Ev Koprusu`;
    if (huhuResolvedVia === 'vercel-api') return `${base} • Huhu Bulut`;
    if (isHuhuFixedSource || isWorkerBackedHuhu || isVercelTunnelHuhu) return `${base} • Huhu`;
    return base;
  };

  let engineOrder: EngineKind[] = computeEngineOrderForUrl(activeStreamUrl);
  if (
    rememberedDecoder?.engine &&
    (rememberedDecoder.engine !== 'vlcpipe' || isLocalVlcPipeAvailable()) &&
    (!isStaticDirectMediaUrl(activeStreamUrl) || rememberedDecoder.engine === 'native')
  ) {
    engineOrder = [
      rememberedDecoder.engine,
      ...engineOrder.filter((k) => k !== rememberedDecoder.engine),
    ];
  }
  let currentStepIndex = 0;

  const persistCurrentWorkingDecoderIfValid = () => {
    if (savedWorkingDecoderOnce || disposed) return;
    if (video.videoWidth > 0 && video.videoHeight > 0) {
      savedWorkingDecoderOnce = true;
      const activeKind = engineOrder[currentStepIndex] || 'hls';
      const curProxyMode: RememberedProxyMode =
        triedVercelTunnelFailover && activeStreamUrl.includes('/api/stream?')
          ? 'force-vercel'
          : triedWorkerProxyFailover && !isAlreadyProxiedStreamUrl(url)
          ? 'force-proxy'
          : 'normal';
      rememberWorkingDecoder(url, {
        route: 'panel',
        engine: activeKind,
        proxyMode: curProxyMode,
      });
    }
  };

  const computeLiveMetrics = (): {
    isLive: boolean;
    targetLivePos: number;
    manualTightPos: number;
    behindSeconds: number;
  } => {
    if (!hasMediaLoaded || fallbackPending) {
      return { isLive: false, targetLivePos: 0, manualTightPos: 0, behindSeconds: 0 };
    }

    const activeKind = engineOrder[currentStepIndex];
    const currentTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    const bufEnd = getBufferedEnd(video);
    const seekEnd = getSeekableEnd(video);
    const infiniteDuration = !Number.isFinite(video.duration) || video.duration > 86400 * 3;

    if (activeKind === 'mpegts' || activeKind === 'vlcpipe') {
      const safeMargin = 1.2;
      const targetPos = bufEnd > safeMargin ? bufEnd - safeMargin : currentTime;
      const tightPos = bufEnd > 0.9 ? bufEnd - 0.9 : currentTime;
      const bufferLag = Math.max(0, targetPos - currentTime);
      const pendingPauseSec =
        pausedStartedAtMs !== null
          ? accumulatedPauseDebtSec + Math.max(0, (Date.now() - pausedStartedAtMs) / 1000)
          : accumulatedPauseDebtSec;
      const effectiveLag = Math.max(bufferLag, pendingPauseSec > bufferLag + 3 ? pendingPauseSec : bufferLag);
      return {
        isLive: true,
        targetLivePos: targetPos,
        manualTightPos: tightPos,
        behindSeconds: effectiveLag,
      };
    }

    if (activeKind === 'hls') {
      const isLive = hlsDetailsLive !== null ? hlsDetailsLive : infiniteDuration;
      if (!isLive) {
        return { isLive: false, targetLivePos: 0, manualTightPos: 0, behindSeconds: 0 };
      }

      const rawSyncPos =
        hlsInstance &&
        typeof hlsInstance.liveSyncPosition === 'number' &&
        Number.isFinite(hlsInstance.liveSyncPosition) &&
        hlsInstance.liveSyncPosition > 0
          ? hlsInstance.liveSyncPosition
          : null;

      let targetPos = currentTime;
      if (rawSyncPos !== null) {
        targetPos = rawSyncPos;
      } else {
        const fallbackMargin = Math.max(4, hlsTargetDuration * 1.5);
        if (seekEnd > fallbackMargin) {
          targetPos = seekEnd - fallbackMargin;
        } else if (bufEnd > 2.5) {
          targetPos = bufEnd - 2.5;
        }
      }

      const tightBufPos = bufEnd > 2.0 ? bufEnd - 1.8 : 0;
      const manualTightPos = Math.max(targetPos, tightBufPos);
      const behindSeconds = Math.max(0, targetPos - currentTime);

      return {
        isLive: true,
        targetLivePos: targetPos,
        manualTightPos,
        behindSeconds,
      };
    }

    // native
    if (!infiniteDuration) {
      return { isLive: false, targetLivePos: 0, manualTightPos: 0, behindSeconds: 0 };
    }

    const targetPos = bufEnd > 1.5 ? bufEnd - 1.5 : currentTime;
    return {
      isLive: true,
      targetLivePos: targetPos,
      manualTightPos: targetPos,
      behindSeconds: Math.max(0, targetPos - currentTime),
    };
  };

  const tryRestorePendingVodPosition = () => {
    if (pendingNativeSeekRestoreSec === null || pendingNativeSeekRestoreSec <= 1) {
      return;
    }
    const dur = video.duration;
    if (!Number.isFinite(dur) || dur <= 5 || dur >= 86400 * 3) {
      return;
    }
    const safeTarget = Math.min(pendingNativeSeekRestoreSec, Math.max(0, dur - 2));
    pendingNativeSeekRestoreSec = null;
    programmaticSeekUntilMs = Date.now() + 1800;
    try {
      video.currentTime = safeTarget;
      savedVodResumeTimeSec = safeTarget;
    } catch {
      // Ignore temporary seek range error
    }
  };

  const markMediaLoaded = () => {
    hasMediaLoaded = true;
    fallbackPending = false;
    clearFallbackTimer();
    tryRestorePendingVodPosition();
  };

  const handleCanPlayDuringRecovery = () => {
    hasPlayableData = true;
    markMediaLoaded();
    tryRestorePendingVodPosition();
    if (!recovering || disposed) return;

    video.volume = desiredVolume;
    video.muted = desiredMuted;
    void video.play().catch(() => {
      video.muted = true;
      void video.play().catch(() => undefined);
    });
  };

  const handlePlaying = () => {
    hasPlayableData = true;
    markMediaLoaded();
    stalledMs = 0;
    lastObservedTime = video.currentTime;
    persistCurrentWorkingDecoderIfValid();

    if (pausedStartedAtMs !== null) {
      const pausedSec = Math.max(0, (Date.now() - pausedStartedAtMs) / 1000);
      accumulatedPauseDebtSec += pausedSec;
      pausedStartedAtMs = null;
    }

    if (recovering && !disposed) {
      if (reconnectAttemptTimerId !== null) {
        window.clearTimeout(reconnectAttemptTimerId);
        reconnectAttemptTimerId = null;
      }
      recovering = false;
      isGracefulTsSliceReconnect = false;
      callbacks.onReconnected?.();
    }
  };

  const handlePause = () => {
    if (!hasMediaLoaded || recovering || disposed) return;
    if (pausedStartedAtMs === null) {
      pausedStartedAtMs = Date.now();
    }
    if (isCatchingUp) {
      isCatchingUp = false;
      applySafePlaybackRate(video, 1);
    }
  };

  const handleSeeking = () => {
    if (disposed || recovering || !hasMediaLoaded) return;
    if (
      Number.isFinite(video.duration) &&
      video.duration > 10 &&
      video.duration < 86400 * 3 &&
      Number.isFinite(video.currentTime) &&
      video.currentTime >= 0
    ) {
      savedVodResumeTimeSec = video.currentTime;
    }
    if (Date.now() <= programmaticSeekUntilMs) return;

    // Kullanici bilerek geri sardiysa (orn: gol tekrarini izlemek icin), otomatik hizlandirmayi
    // gecici durdur ki normal 1.0x hizda izleyebilsin; "Canliya Sar" butonu tek tikla geri getirir.
    if (maxPlayedTime > 0 && video.currentTime < maxPlayedTime - 2.8) {
      userRewound = true;
      isCatchingUp = false;
      applySafePlaybackRate(video, 1);
    }
  };

  const handleVolumeChange = () => {
    if (recovering) return;
    desiredMuted = video.muted;
    if (Number.isFinite(video.volume)) {
      desiredVolume = video.volume;
    }
  };

  let isGracefulTsSliceReconnect = false;
  let frozenHlsPlaylistDetected = false;

  const isFiniteNativeVodActive = (): boolean => {
    const activeKind = engineOrder[currentStepIndex];
    if (activeKind !== 'native') return false;
    if (Number.isFinite(video.duration) && video.duration > 10 && video.duration < 86400 * 3) {
      return true;
    }
    return isStaticDirectMediaUrl(activeStreamUrl);
  };

  const canNativeVodRetryOrFailover = (): boolean => {
    const activeKind = engineOrder[currentStepIndex];
    if (activeKind !== 'native') return false;
    if (!hasPlayableData) return reconnectAttempt < 3;
    return isFiniteNativeVodActive() && midVodRecoveryCount < 4;
  };

  const recoverMidVodAtPosition = (reason: string) => {
    if (disposed || recovering || reconnectDelayTimerId !== null) return;
    if (midVodRecoveryCount >= 4) return;

    const currentPos =
      Number.isFinite(video.currentTime) && video.currentTime > 0 ? video.currentTime : 0;
    const resumeTarget = Math.max(savedVodResumeTimeSec, currentPos);

    midVodRecoveryCount += 1;
    recovering = true;
    stalledMs = 0;
    healthyPlayMs = 0;

    desiredMuted = video.muted;
    if (Number.isFinite(video.volume)) {
      desiredVolume = video.volume;
    }

    clearReconnectTimers();
    cleanupEngines();
    // 1/1 Xtream sunucu koltugunu milisaniyesinde bosaltmak icin asili kalan soketi hemen dusur:
    resetVideoElement(video);

    callbacks.onReconnecting?.(midVodRecoveryCount, 4, reason);

    reconnectDelayTimerId = window.setTimeout(() => {
      reconnectDelayTimerId = null;
      if (disposed) return;

      // Eger Worker /direct.mp4 uzerinde atlama (Range) takildiysa 4MB pencereli /api/stream?mode=seg tuneline gec!
      if (!triedVercelTunnelFailover && !activeStreamUrl.includes('/api/stream?')) {
        triedVercelTunnelFailover = true;
        triedWorkerProxyFailover = true;
        const tunneledVod = preparePlayableStreamUrl(activeStreamUrl, 'force-vercel');
        activeStreamUrl = withFreshStreamAttemptParams(tunneledVod.finalUrl);
        huhuResolvedVia = tunneledVod.via;
      } else {
        activeStreamUrl = withFreshStreamAttemptParams(activeStreamUrl);
      }

      pendingNativeSeekRestoreSec = resumeTarget > 1 ? resumeTarget : null;

      reconnectAttemptTimerId = window.setTimeout(() => {
        reconnectAttemptTimerId = null;
        if (disposed || !recovering) return;
        recovering = false;
        if (midVodRecoveryCount < 4) {
          recoverMidVodAtPosition('VOD oturumu yeniden baslatiliyor');
        } else {
          callbacks.onFatalError(
            'VOD ileri/geri sarma sirasinda sunucu yaniti kesildi. Yayini Yenile (R) veya VLC ile deneyin.',
          );
        }
      }, RECONNECT_ATTEMPT_TIMEOUT_MS);

      startEngine('native', {
        isReconnect: true,
        savedMuted: desiredMuted,
        savedVolume: desiredVolume,
      });
    }, 1050);
  };

  const handleNativeVideoError = () => {
    if (disposed) return;
    const activeKind = engineOrder[currentStepIndex];
    if (activeKind !== 'native') return;
    if (hasPlayableData && isFiniteNativeVodActive()) {
      recoverMidVodAtPosition('VOD atlama baglantisi tazeleniyor');
      return;
    }
    if (canNativeVodRetryOrFailover()) {
      const msg = !activeStreamUrl.includes('/api/stream?')
        ? 'VOD HTTPS tuneline baglaniyor'
        : 'Sunucu oturumu hazirlaniyor, tekrar deneniyor';
      scheduleAutoReconnect(
        msg,
        'Bu VOD medya dosyasi su an yanit vermedi. Birkac saniye sonra tekrar deneyin.',
      );
    }
  };

  video.addEventListener('loadedmetadata', markMediaLoaded);
  video.addEventListener('canplay', handleCanPlayDuringRecovery);
  video.addEventListener('playing', handlePlaying);
  video.addEventListener('pause', handlePause);
  video.addEventListener('seeking', handleSeeking);
  video.addEventListener('volumechange', handleVolumeChange);
  video.addEventListener('error', handleNativeVideoError);

  callbacks.onAudioTracksChange?.([], -1);
  emitEmptyQuality();
  emitLiveStateIfChanged({ ...EMPTY_LIVE_EDGE_STATE }, true);

  const tryJumpDirectlyToVlcPipe = (reasonText: string): boolean => {
    if (disposed) return false;
    const vlcIdx = engineOrder.indexOf('vlcpipe');
    if (vlcIdx < 0 || currentStepIndex === vlcIdx) {
      return false;
    }
    clearReconnectTimers();
    recovering = true;
    fallbackPending = false;
    currentStepIndex = vlcIdx;
    callbacks.onReconnecting?.(1, 1, reasonText);
    startEngine('vlcpipe', {
      isReconnect: true,
      savedMuted: desiredMuted,
      savedVolume: desiredVolume,
    });
    return true;
  };

  const scheduleAutoReconnect = (reason: string, failMessage: string) => {
    if (disposed) return;

    if (!hasMediaLoaded && currentStepIndex + 1 < engineOrder.length) {
      fallbackPending = true;
      currentStepIndex += 1;
      const nextFallbackEngine = engineOrder[currentStepIndex];
      if (nextFallbackEngine === 'vlcpipe') {
        callbacks.onReconnecting?.(1, 1, 'Panel ici VLC cozucu devreye aliniyor');
      }
      startEngine(nextFallbackEngine, {
        isReconnect: false,
        savedMuted: desiredMuted,
        savedVolume: desiredVolume,
      });
      return;
    }

    if (reconnectDelayTimerId !== null) {
      return;
    }

    const isStaticVod = isStaticDirectMediaUrl(activeStreamUrl);
    const isProxiedStream = isAlreadyProxiedStreamUrl(activeStreamUrl);
    const canTryNativeVod = canNativeVodRetryOrFailover();
    const canTryWorkerProxyOnCors =
      !hasMediaLoaded &&
      !isStaticVod &&
      !triedWorkerProxyFailover &&
      !isProxiedStream;
    const canTryVercelTunnelAfterWorker =
      !hasMediaLoaded &&
      !isStaticVod &&
      !triedVercelTunnelFailover &&
      (Boolean(unwrapWorkerProxiedStreamUrl(activeStreamUrl)) || !isProxiedStream);

    const maxAttempts = frozenHlsPlaylistDetected ||
      (!hasMediaLoaded && activeStreamUrl.includes('mode=portal') && activeStreamUrl.includes('fmt=ts'))
      ? 1
      : isStaticVod && !hasPlayableData
      ? 3
      : hasMediaLoaded
      ? MAX_LIVE_RECONNECT_ATTEMPTS
      : canTryWorkerProxyOnCors || isProxiedStream
      ? 3
      : isWorkerBackedHuhu ||
        isVercelTunnelHuhu ||
        isHuhuFixedSource ||
        canTryVercelTunnelAfterWorker ||
        canTryNativeVod
      ? 2
      : 1;
    if (reconnectAttempt >= maxAttempts) {
      recovering = false;
      fallbackPending = false;
      isGracefulTsSliceReconnect = false;
      clearReconnectTimers();
      cleanupEngines();
      emitLiveStateIfChanged({ ...EMPTY_LIVE_EDGE_STATE }, true);
      callbacks.onFatalError(failMessage);
      return;
    }

    reconnectAttempt += 1;
    recovering = true;
    fallbackPending = false;
    stalledMs = 0;
    healthyPlayMs = 0;
    isCatchingUp = false;
    applySafePlaybackRate(video, 1);

    desiredMuted = video.muted;
    if (Number.isFinite(video.volume)) {
      desiredVolume = video.volume;
    }

    clearReconnectTimers();
    cleanupEngines();

    callbacks.onReconnecting?.(reconnectAttempt, maxAttempts, reason);

    // 1/1 koltuklu (max_connections=1) IPTV sunucularinda eski oturumun dusmesi ve
    // uyuyan (On-Demand) kanallarin uyanmasi 1.5 - 3 sn surdugu icin akilli bekleme uygula:
    const delayMs = isGracefulTsSliceReconnect
      ? reconnectAttempt === 1
        ? 750
        : 1950
      : isStaticVod && !hasPlayableData
      ? 1100 + reconnectAttempt * 900
      : !hasMediaLoaded
      ? canTryWorkerProxyOnCors && reconnectAttempt === 1
        ? 450
        : reconnectAttempt === 1
        ? 1550
        : 2600
      : reason.toLowerCase().includes('dondu')
      ? 1450
      : Math.min(3800, reconnectAttempt * 1500);
    const targetKind = hasMediaLoaded ? engineOrder[currentStepIndex] : engineOrder[0];
    if (!hasMediaLoaded) {
      currentStepIndex = 0;
    }

    reconnectDelayTimerId = window.setTimeout(() => {
      reconnectDelayTimerId = null;
      if (disposed) return;

      const launchReconnectEngine = async () => {
        let nextKind = targetKind;

        if (useDirectLocalHuhuEngine && anyHuhuTarget) {
          const curLocal = getActiveLocalStreamEngineOrigin();
          const wBase = getHuhuWorkerBaseUrl();
          if (curLocal && reconnectAttempt !== 2) {
            activeStreamUrl = buildLocalEngineHuhuPlayUrl(curLocal, anyHuhuTarget, true);
            huhuResolvedVia = 'vercel-tunnel';
          } else if (wBase) {
            activeStreamUrl = `${wBase}/play/${anyHuhuTarget.baseDomain}/${anyHuhuTarget.channelId}.m3u8?fresh=1&_t=${Date.now()}`;
            huhuResolvedVia = 'cloudflare-worker';
          } else if (curLocal) {
            activeStreamUrl = buildLocalEngineHuhuPlayUrl(curLocal, anyHuhuTarget, true);
            huhuResolvedVia = 'vercel-tunnel';
          }
          engineOrder = ['hls'];
          currentStepIndex = 0;
          nextKind = 'hls';
        } else if (isWorkerBackedHuhu && parsedWorkerHuhu) {
          if (!hasMediaLoaded && !triedVercelTunnelFailover) {
            triedVercelTunnelFailover = true;
            const resolvedPortFallback = await resolveHuhuPlayUrl(
              parsedWorkerHuhu.canonicalPlayUrl,
              { bypassCache: true },
            );
            if (disposed) return;
            if (resolvedPortFallback.ok && resolvedPortFallback.streamUrl) {
              const prep = preparePlayableStreamUrl(resolvedPortFallback.streamUrl);
              activeStreamUrl = prep.finalUrl;
              huhuResolvedVia = prep.via ?? resolvedPortFallback.via;
            } else {
              activeStreamUrl = buildVercelTunnelPlayUrl(parsedWorkerHuhu, true);
              huhuResolvedVia = 'vercel-tunnel';
            }
          } else {
            activeStreamUrl = buildFreshWorkerPlayRetryUrl(url);
            huhuResolvedVia = 'cloudflare-worker';
          }
          engineOrder = ['hls'];
          currentStepIndex = 0;
          nextKind = 'hls';
        } else if (isVercelTunnelHuhu && parsedTunnelHuhu) {
          activeStreamUrl = buildVercelTunnelPlayUrl(parsedTunnelHuhu, true);
          huhuResolvedVia = 'vercel-tunnel';
          engineOrder = ['hls'];
          currentStepIndex = 0;
          nextKind = 'hls';
        } else if (isHuhuFixedSource) {
          const fresh = await resolveHuhuPlayUrl(url, { bypassCache: true });
          if (disposed) return;
          if (fresh.ok && fresh.streamUrl) {
            const preparedFresh = preparePlayableStreamUrl(
              fresh.streamUrl,
              !hasMediaLoaded ? 'force-vercel' : 'normal',
            );
            activeStreamUrl = preparedFresh.finalUrl;
            huhuResolvedVia = preparedFresh.via ?? fresh.via;
            engineOrder = computeEngineOrderForUrl(activeStreamUrl, fresh.format);
            currentStepIndex = 0;
            nextKind = engineOrder[0];
          }
        } else if (isStaticVod && !hasPlayableData) {
          if (!triedVercelTunnelFailover && !activeStreamUrl.includes('/api/stream?')) {
            triedVercelTunnelFailover = true;
            triedWorkerProxyFailover = true;
            const tunneledVod = preparePlayableStreamUrl(activeStreamUrl, 'force-vercel');
            activeStreamUrl = withFreshStreamAttemptParams(tunneledVod.finalUrl);
            huhuResolvedVia = tunneledVod.via;
          } else {
            // Zaten /api/stream tunelindeyse 1.5-2.6 sn koltuk bosalma beklemesinden sonra taze baglantiyla dene!
            activeStreamUrl = withFreshStreamAttemptParams(activeStreamUrl);
          }
          engineOrder = ['native'];
          currentStepIndex = 0;
          nextKind = 'native';
        } else if (!hasMediaLoaded && !isStaticVod) {
          if (!triedWorkerProxyFailover && !isAlreadyProxiedStreamUrl(activeStreamUrl)) {
            // 1. CORS Yedegi: Once Cloudflare Worker (veya Worker yoksa dogrudan HTTPS Port Tuneli) ile sar!
            triedWorkerProxyFailover = true;
            const proxied = preparePlayableStreamUrl(url, 'force-proxy');
            activeStreamUrl = proxied.finalUrl;
            huhuResolvedVia = proxied.via;
            if (proxied.via === 'vercel-tunnel') {
              triedVercelTunnelFailover = true;
            }
            engineOrder = computeEngineOrderForUrl(activeStreamUrl);
            currentStepIndex = 0;
            nextKind = engineOrder[0];
          } else if (!triedVercelTunnelFailover) {
            // 2. Port / CDN Yedegi: Worker acamadiysa (orn. :25461 port yonlendirmesi) Dahili Vercel HTTPS Tuneline gec!
            triedVercelTunnelFailover = true;
            const tunneled = preparePlayableStreamUrl(activeStreamUrl, 'force-vercel');
            activeStreamUrl = withFreshStreamAttemptParams(tunneled.finalUrl);
            huhuResolvedVia = tunneled.via;
            engineOrder = computeEngineOrderForUrl(activeStreamUrl);
            currentStepIndex = 0;
            nextKind = engineOrder[0];
          } else {
            // 3. Koltuk Bosalma / On-Demand Uyanma Tekrari: Bayat token onbellegini temizle (fresh=1) ve tekrar baglan!
            activeStreamUrl = withFreshStreamAttemptParams(activeStreamUrl);
          }
        } else if (hasMediaLoaded) {
          // Aktif izlenirken kesilen veya 46. sn'de dilim yenileyen canli yayinlarda bayat tokeni temizle!
          activeStreamUrl = withFreshStreamAttemptParams(activeStreamUrl);
        }

        if (disposed) return;

        reconnectAttemptTimerId = window.setTimeout(() => {
          reconnectAttemptTimerId = null;
          if (disposed || !recovering) return;
          scheduleAutoReconnect('Yeniden baglanti zaman asimina ugradi', failMessage);
        }, RECONNECT_ATTEMPT_TIMEOUT_MS);

        startEngine(nextKind, {
          isReconnect: true,
          savedMuted: desiredMuted,
          savedVolume: desiredVolume,
        });
      };

      void launchReconnectEngine();
    }, delayMs);
  };

  function startEngine(kind: EngineKind, options: StartEngineOptions) {
    if (disposed) return;
    cleanupEngines();
    resetVideoElement(video);
    resetLiveTrackingVariables();

    video.volume = options.savedVolume;
    video.muted = options.savedMuted;

    const hasFallbackEngine = !options.isReconnect && currentStepIndex + 1 < engineOrder.length;
    fallbackPending = hasFallbackEngine;

    if (kind === 'native') {
      fallbackPending = false;
      emitEmptyQuality();
      callbacks.onEngineResolved?.(formatEngineDisplay('Dahili Video'));
      video.src = activeStreamUrl;
      video.load();
      return;
    }

    if (kind === 'hls') {
      if (Hls.isSupported()) {
        callbacks.onEngineResolved?.(formatEngineDisplay('HLS'));
        const hlsLoadUrl = withExpectM3u8ForLocalHls(activeStreamUrl);
        const isLocalLoopbackStream =
          /^http:\/\/(?:127\.0\.0\.1|localhost|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)(?::\d+)?\//i.test(hlsLoadUrl);
        const hasVlcPipeFallback = engineOrder.includes('vlcpipe');
        let hlsManifestParsed = false;
        let startupCodecSwapTried = false;

        const hls = new Hls({
          enableWorker: !isLocalLoopbackStream,
          lowLatencyMode: false,
          liveSyncDurationCount: 3,
          liveMaxLatencyDurationCount: 10,
          maxLiveSyncPlaybackRate: 1,
          backBufferLength: isTv ? 25 : 60,
          maxBufferLength: isTv ? 35 : 50,
          maxMaxBufferLength: isTv ? 65 : 95,
          capLevelToPlayerSize: false,
          manifestLoadingTimeOut: 16000,
          manifestLoadingMaxRetry: hasVlcPipeFallback
            ? 1
            : isAlreadyProxiedStreamUrl(activeStreamUrl)
            ? 3
            : 1,
          levelLoadingTimeOut: 16000,
          levelLoadingMaxRetry: hasVlcPipeFallback ? 1 : 4,
          levelLoadingRetryDelay: 800,
          fragLoadingTimeOut: 18000,
          fragLoadingMaxRetry: hasVlcPipeFallback ? 1 : 5,
          fragLoadingRetryDelay: 700,
        });
        hlsInstance = hls;
        hls.loadSource(hlsLoadUrl);
        hls.attachMedia(video);

        const syncTracks = () => {
          if (disposed || hlsInstance !== hls) return;
          const tracks: AudioTrackOption[] = hls.audioTracks.map((track, idx) => ({
            index: idx,
            label: track.name || track.lang || `Ses ${idx + 1}`,
          }));
          callbacks.onAudioTracksChange?.(tracks, hls.audioTrack);
        };

        const syncLevelsAndApply = () => {
          if (disposed || hlsInstance !== hls) return;
          cachedLevels = buildQualityLevelOptions(hls);
          applySelectionToHls(hls);
          emitHlsQualityState(hls);
        };

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          hlsManifestParsed = true;
          syncTracks();
          syncLevelsAndApply();
        });
        let lastObservedEndSn = -1;
        let unchangedEndSnPolls = 0;

        hls.on(Hls.Events.LEVEL_LOADED, (_event, data) => {
          if (disposed || hlsInstance !== hls) return;
          const isLiveManifest = Boolean(data.details?.live);
          hlsDetailsLive = isLiveManifest;
          if (data.details?.targetduration && data.details.targetduration > 0) {
            hlsTargetDuration = data.details.targetduration;
          }
          if (isLiveManifest && typeof data.details?.endSN === 'number') {
            if (data.details.endSN === lastObservedEndSn) {
              unchangedEndSnPolls += 1;
              const remainingBuf = Math.max(0, getBufferedEnd(video) - video.currentTime);
              if (unchangedEndSnPolls >= 5 && remainingBuf < 6) {
                unchangedEndSnPolls = 0;
                frozenHlsPlaylistDetected = true;
                scheduleAutoReconnect(
                  'HLS akisi sunucuda ilerlemiyor, taze oturum / Direkt TS deneniyor',
                  'Bu kanalin HLS (.m3u8) listesi sunucuda sabit kaldi. Yedek Direkt TS akisina geciliyor.',
                );
              }
            } else {
              lastObservedEndSn = data.details.endSN;
              unchangedEndSnPolls = 0;
              frozenHlsPlaylistDetected = false;
            }
          }
        });
        hls.on(Hls.Events.LEVEL_UPDATED, (_event, data) => {
          if (disposed || hlsInstance !== hls) return;
          hlsDetailsLive = Boolean(data.details?.live);
          if (data.details?.targetduration && data.details.targetduration > 0) {
            hlsTargetDuration = data.details.targetduration;
          }
        });
        hls.on(Hls.Events.LEVELS_UPDATED, () => {
          syncLevelsAndApply();
        });
        hls.on(Hls.Events.LEVEL_SWITCHED, () => {
          emitHlsQualityState(hls);
        });
        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, syncTracks);
        hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, syncTracks);

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (disposed || hlsInstance !== hls || !data.fatal) return;

          // 1. Ilk acilista (!hasMediaLoaded) kodek / ses uyumsuzlugu (MEDIA_ERROR: MP2, AC-3, HEVC, MPEG-2) yakalandiysa:
          if (!hasMediaLoaded && data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            if (!startupCodecSwapTried) {
              startupCodecSwapTried = true;
              hls.swapAudioCodec();
              hls.recoverMediaError();
              return;
            }
            if (tryJumpDirectlyToVlcPipe('Tarayici kodegi desteklemedi, Panel ici VLC cozucu aciliyor')) {
              return;
            }
          }

          // 2. Manifest (#EXTM3U) okunduysa akis ham TS degildir; mpegts.js yerine dogrudan Panel ici VLC cozucuye gec!
          if (!hasMediaLoaded && hlsManifestParsed && hasVlcPipeFallback) {
            if (tryJumpDirectlyToVlcPipe('Panel ici VLC cozucu devreye aliniyor')) {
              return;
            }
          }

          if (!hasMediaLoaded && hasFallbackEngine) {
            scheduleAutoReconnect('Alternatif motor deneniyor', 'HLS yayini acilamadi.');
            return;
          }

          if (
            data.type === Hls.ErrorTypes.MEDIA_ERROR &&
            hasMediaLoaded &&
            mediaErrorRecoveryCount < 2
          ) {
            mediaErrorRecoveryCount += 1;
            recovering = true;
            isCatchingUp = false;
            applySafePlaybackRate(video, 1);
            callbacks.onReconnecting?.(
              mediaErrorRecoveryCount,
              2,
              'Goruntu/ses akisi onariliyor',
            );
            if (reconnectAttemptTimerId !== null) {
              window.clearTimeout(reconnectAttemptTimerId);
            }
            reconnectAttemptTimerId = window.setTimeout(() => {
              reconnectAttemptTimerId = null;
              if (disposed || !recovering) return;
              scheduleAutoReconnect(
                'Yayin akisi yeniden baslatiliyor',
                'HLS oynatici bu yayini kurtaramadi. Yayini Yenile butonunu veya sonraki kaynagi deneyin.',
              );
            }, RECONNECT_ATTEMPT_TIMEOUT_MS);

            if (mediaErrorRecoveryCount === 1) {
              hls.recoverMediaError();
            } else {
              hls.swapAudioCodec();
              hls.recoverMediaError();
            }
            return;
          }

          const huhuIpHint =
            isHuhuFixedSource && huhuResolvedVia === 'vercel-api' && !hasMediaLoaded
              ? 'Huhu alt sunucusu (/sunshine/) ev modemi IP eslesmesi istiyor olabilir. PC Chrome Koprusu ile "Simdi Ev IP\'siyle Tazele" butonunu kullanin.'
              : 'HLS oynatici bu yayini acamadi. Yayini Yenile butonunu veya sonraki kaynagi deneyin.';

          scheduleAutoReconnect(
            hasMediaLoaded
              ? isHuhuFixedSource
                ? 'Huhu token yenileniyor, otomatik baglaniliyor'
                : 'Yayin kesildi, otomatik yeniden baglaniliyor'
              : 'Baglanti tekrar deneniyor',
            huhuIpHint,
          );
        });

        if (hasFallbackEngine) {
          const hlsFallbackWaitMs = isLocalLoopbackStream ? 11500 : 7500;
          fallbackTimerId = window.setTimeout(() => {
            if (!disposed && !hasMediaLoaded && hlsInstance === hls) {
              if (hlsManifestParsed && tryJumpDirectlyToVlcPipe('HLS goruntu vermedi, Panel ici VLC cozucu aciliyor')) {
                return;
              }
              scheduleAutoReconnect('HLS zaman asimi', 'HLS yayini zaman asimina ugradi.');
            }
          }, hlsFallbackWaitMs);
        }
        return;
      }

      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        fallbackPending = false;
        emitEmptyQuality();
        callbacks.onEngineResolved?.(formatEngineDisplay('HLS (Native)'));
        video.src = activeStreamUrl;
        video.load();
        return;
      }

      scheduleAutoReconnect('HLS desteklenmiyor', 'Tarayici HLS destegi vermiyor.');
      return;
    }

    if ((kind === 'mpegts' || kind === 'vlcpipe') && mpegts.isSupported()) {
      const isVlcPipeMode = kind === 'vlcpipe';
      const vlcPipeOriginNow = getActiveVlcPipeOrigin() || getActiveLocalStreamEngineOrigin();
      const targetTsUrl = isVlcPipeMode
        ? vlcPipeOriginNow
          ? buildLocalVlcPipeStreamUrl(vlcPipeOriginNow, url)
          : ''
        : toRawTsFallbackUrl(activeStreamUrl);

      if (!targetTsUrl) {
        scheduleAutoReconnect('Yerel VLC koprusu hazir degil', 'Yayin acilamadi.');
        return;
      }

      if (isVlcPipeMode) {
        wasVlcPipeRunning = true;
      }

      const isLocalLoopbackTs =
        /^http:\/\/(?:127\.0\.0\.1|localhost|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)(?::\d+)?\//i.test(targetTsUrl);

      emitEmptyQuality();
      callbacks.onEngineResolved?.(
        isVlcPipeMode ? 'VLC Koprusu (Panel Ici)' : formatEngineDisplay('MPEG-TS'),
      );
      const player = mpegts.createPlayer(
        {
          type: 'mpegts',
          isLive: true,
          url: targetTsUrl,
        },
        {
          enableWorker: !isLocalLoopbackTs,
          enableStashBuffer: !isVlcPipeMode,
          stashInitialSize: isVlcPipeMode ? 64 * 1024 : isTv ? 512 * 1024 : 256 * 1024,
          lazyLoad: false,
          autoCleanupSourceBuffer: true,
          autoCleanupMaxBackwardDuration: isTv ? 25 : 60,
          autoCleanupMinBackwardDuration: isTv ? 12 : 30,
        },
      );
      mpegtsInstance = player;
      player.attachMediaElement(video);
      player.load();
      void Promise.resolve(player.play()).catch(() => {
        video.muted = true;
        void Promise.resolve(player.play()).catch(() => undefined);
      });

      player.on(mpegts.Events.ERROR, () => {
        if (disposed || mpegtsInstance !== player) return;
        if (!isVlcPipeMode && !hasMediaLoaded && tryJumpDirectlyToVlcPipe('Panel ici VLC cozucu devreye aliniyor')) {
          return;
        }
        scheduleAutoReconnect(
          hasMediaLoaded
            ? 'Yayin kesildi, otomatik yeniden baglaniliyor'
            : isVlcPipeMode
            ? 'Panel ici VLC akisi yeniden deneniyor'
            : 'Koprulu baglanti deneniyor',
          isVlcPipeMode
            ? 'Bu kanal su an kaynak sunucuda yanit vermiyor. Yedek linki veya masaustu VLC dugmesini deneyin.'
            : 'MPEG-TS (.ts) yayini acilamadi. Kaynak aktif olmayabilir veya CORS engeli var.',
        );
      });

      player.on(mpegts.Events.LOADING_COMPLETE, () => {
        if (disposed || mpegtsInstance !== player || !hasMediaLoaded) return;
        reconnectAttempt = 0;
        isGracefulTsSliceReconnect = true;
        scheduleAutoReconnect(
          'Canli akis kesintisiz surduruluyor',
          'Canli akis sonlandi.',
        );
      });

      if (hasFallbackEngine) {
        fallbackTimerId = window.setTimeout(() => {
          if (!disposed && !hasMediaLoaded && mpegtsInstance === player) {
            if (!isVlcPipeMode && tryJumpDirectlyToVlcPipe('TS goruntu vermedi, Panel ici VLC cozucu aciliyor')) {
              return;
            }
            scheduleAutoReconnect('MPEG-TS zaman asimi', 'MPEG-TS yayini zaman asimina ugradi.');
          }
        }, INITIAL_FALLBACK_TIMEOUT_MS);
      }
      return;
    }

    scheduleAutoReconnect(
      'MPEG-TS desteklenmiyor',
      'Bu tarayici .ts (MPEG-TS) yayinlarini desteklemiyor. Chrome, Edge veya masaustu tarayici deneyin.',
    );
  }

  // Canli gecikme olcumu ve otomatik Gecikme Yakalayici (1.04x / 30sn+ sicrama)
  liveMonitorIntervalId = window.setInterval(() => {
    if (disposed) return;

    if (!hasMediaLoaded || fallbackPending || recovering || reconnectDelayTimerId !== null) {
      return;
    }

    if (Number.isFinite(video.currentTime) && video.currentTime > maxPlayedTime) {
      maxPlayedTime = video.currentTime;
    }

    const metrics = computeLiveMetrics();
    if (!metrics.isLive) {
      if (isCatchingUp || video.playbackRate !== 1) {
        isCatchingUp = false;
        applySafePlaybackRate(video, 1);
      }
      emitLiveStateIfChanged({ ...EMPTY_LIVE_EDGE_STATE, isLive: false });
      return;
    }

    let behind = metrics.behindSeconds;

    if (userRewound && behind <= 3.0) {
      userRewound = false;
    }

    const canRunAutoCatchUp =
      autoCatchUpEnabled &&
      !userRewound &&
      !video.paused &&
      !video.ended &&
      !video.seeking &&
      video.readyState >= 2;

    if (canRunAutoCatchUp) {
      const bufEnd = getBufferedEnd(video);
      const bufferAhead = Math.max(0, bufEnd - video.currentTime);

      if (
        behind >= CATCHUP_SNAP_JUMP_THRESHOLD_SEC &&
        Date.now() - lastAutoSnapAtMs > 12000 &&
        metrics.targetLivePos > video.currentTime + 2
      ) {
        // 30 saniyeden fazla ag gecikmesi biriktiyse 1.04x ile dakikalarca beklemek yerine dogrudan canli uca sicra
        lastAutoSnapAtMs = Date.now();
        programmaticSeekUntilMs = Date.now() + 1500;
        isCatchingUp = false;
        stalledMs = 0;
        accumulatedPauseDebtSec = 0;
        applySafePlaybackRate(video, 1);
        try {
          video.currentTime = metrics.targetLivePos;
          maxPlayedTime = metrics.targetLivePos;
          behind = 0;
        } catch {
          // Ignore seek errors if buffer range just shifted.
        }
      } else if (
        !isCatchingUp &&
        behind >= CATCHUP_START_THRESHOLD_SEC &&
        bufferAhead >= 3.2
      ) {
        isCatchingUp = true;
        applySafePlaybackRate(video, CATCHUP_PLAYBACK_RATE);
      } else if (
        isCatchingUp &&
        (behind <= CATCHUP_STOP_THRESHOLD_SEC || bufferAhead < 1.3)
      ) {
        isCatchingUp = false;
        if (behind <= CATCHUP_STOP_THRESHOLD_SEC) {
          accumulatedPauseDebtSec = 0;
        }
        applySafePlaybackRate(video, 1);
      } else if (isCatchingUp) {
        applySafePlaybackRate(video, CATCHUP_PLAYBACK_RATE);
      }
    } else if (isCatchingUp || video.playbackRate !== 1) {
      isCatchingUp = false;
      applySafePlaybackRate(video, 1);
    }

    const isAtLiveEdge = behind < LIVE_EDGE_THRESHOLD_SEC;
    emitLiveStateIfChanged({
      isLive: true,
      behindSeconds: isAtLiveEdge ? 0 : behind,
      isAtLiveEdge,
      isCatchingUp,
      playbackRate: isCatchingUp ? CATCHUP_PLAYBACK_RATE : 1,
      userRewound,
    });
  }, LIVE_MONITOR_INTERVAL_MS);

  watchdogIntervalId = window.setInterval(() => {
    if (disposed) return;
    const activeKind = engineOrder[currentStepIndex];

    if (!hasMediaLoaded || fallbackPending || recovering || reconnectDelayTimerId !== null) {
      stalledMs = 0;
      zeroVideoPlayingAccumMs = 0;
      lastObservedTime = video.currentTime;
      lastZeroVideoSampleTime = video.currentTime;
      return;
    }

    if (video.paused || video.ended) {
      stalledMs = 0;
      lastObservedTime = video.currentTime;
      lastZeroVideoSampleTime = video.currentTime;
      return;
    }

    // Native VOD atlama (seeking) sirasinda 1/1 sunucu soketi asili kalirsa 7.5 sn sonra otomatik kurtar!
    if (video.seeking) {
      lastZeroVideoSampleTime = video.currentTime;
      if (activeKind === 'native' && hasPlayableData && isFiniteNativeVodActive()) {
        stalledMs += WATCHDOG_INTERVAL_MS;
        if (stalledMs >= 7500) {
          stalledMs = 0;
          recoverMidVodAtPosition('VOD atlama soketi takildi, kaldigi saniyeden surduruluyor');
        }
      } else {
        stalledMs = 0;
        lastObservedTime = video.currentTime;
      }
      return;
    }

    const currentTime = video.currentTime;

    // KARANLIK EKRAN / H.265 HEVC KODEK TESPITI:
    // Yayin suresi ilerliyor (ses oynuyor) fakat 3 saniye boyunca videoWidth === 0 (goruntu karesi yok) kaliyorsa:
    if (
      lastZeroVideoSampleTime >= 0 &&
      currentTime - lastZeroVideoSampleTime > 0.25
    ) {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        zeroVideoPlayingAccumMs = 0;
        notifiedBlackVideoOnce = false;
        persistCurrentWorkingDecoderIfValid();
      } else {
        zeroVideoPlayingAccumMs += WATCHDOG_INTERVAL_MS;
        if (zeroVideoPlayingAccumMs >= 3000) {
          // 1. HLS coklu kalite listesinde H.264 (avc1) katmani varsa otomatik ona gec:
          if (
            activeKind === 'hls' &&
            hlsInstance &&
            !triedHlsAvcLevelFallback &&
            hlsInstance.levels.length > 1
          ) {
            const avcIdx = hlsInstance.levels.findIndex((lvl, idx) => {
              const vc = (lvl.videoCodec || '').toLowerCase();
              if (idx === hlsInstance!.currentLevel) return false;
              return vc.startsWith('avc1') || (Boolean(vc) && !/hev1|hvc1/.test(vc));
            });
            if (avcIdx >= 0) {
              triedHlsAvcLevelFallback = true;
              zeroVideoPlayingAccumMs = 0;
              qualitySelection = avcIdx;
              hlsInstance.currentLevel = avcIdx;
              callbacks.onReconnecting?.(
                1,
                1,
                'H.265 goruntu acilmadi, H.264 uyumlu kaliteye geciliyor',
              );
              lastZeroVideoSampleTime = currentTime;
              return;
            }
          }

          // 1b. PC Yerel Motor v3.6+ aktifse H.265/HEVC/MPEG-2 goruntuyu harici pencere acmadan dogrudan Panel Ici VLC Cozucu ile ac!
          if (activeKind !== 'vlcpipe' && tryJumpDirectlyToVlcPipe('H.265/HEVC goruntu Panel ici VLC cozucuye aktariliyor')) {
            zeroVideoPlayingAccumMs = 0;
            return;
          }

          // 2. Sirada baska motor varsa (orn. mpegts -> hls veya portal vod native -> hls/mpegts) onu dene:
          if (currentStepIndex + 1 < engineOrder.length) {
            zeroVideoPlayingAccumMs = 0;
            fallbackPending = true;
            currentStepIndex += 1;
            startEngine(engineOrder[currentStepIndex], {
              isReconnect: false,
              savedMuted: desiredMuted,
              savedVolume: desiredVolume,
            });
            return;
          }

          // 3. Ust katmana bildir (alternatif .m3u8/.ts varyanti varsa otomatik gecer, yoksa VLC/LG TV kurtarma barini acar):
          if (!notifiedBlackVideoOnce) {
            notifiedBlackVideoOnce = true;
            callbacks.onBlackVideoDetected?.(
              'Ses/sure akiyor fakat tarayici bu yayinin goruntu kodegini (H.265 / HEVC) cozemedi.',
            );
          }
        }
      }
    }
    lastZeroVideoSampleTime = currentTime;

    if (activeKind === 'native') {
      if (isFiniteNativeVodActive() && currentTime > 1) {
        savedVodResumeTimeSec = currentTime;
      }
      if (
        hasPlayableData &&
        isFiniteNativeVodActive() &&
        lastObservedTime >= 0 &&
        Math.abs(currentTime - lastObservedTime) < 0.04
      ) {
        stalledMs += WATCHDOG_INTERVAL_MS;
        healthyPlayMs = 0;
        if (stalledMs >= STALL_THRESHOLD_MS) {
          stalledMs = 0;
          recoverMidVodAtPosition('VOD akisi takildi, kaldigi saniyeden devam ettiriliyor');
        }
        return;
      }
      lastObservedTime = currentTime;
      stalledMs = 0;
      if (midVodRecoveryCount > 0) {
        healthyPlayMs += WATCHDOG_INTERVAL_MS;
        if (healthyPlayMs >= HEALTHY_RESET_MS) {
          midVodRecoveryCount = 0;
          healthyPlayMs = 0;
        }
      }
      return;
    }
    if (lastObservedTime >= 0 && Math.abs(currentTime - lastObservedTime) < 0.04) {
      stalledMs += WATCHDOG_INTERVAL_MS;
      healthyPlayMs = 0;

      if (stalledMs >= STALL_THRESHOLD_MS) {
        stalledMs = 0;
        scheduleAutoReconnect(
          'Yayin dondu, otomatik yenileniyor',
          'Yayin uzun sure yanit vermedi. Yayini Yenile butonunu veya sonraki kaynagi deneyin.',
        );
      }
      return;
    }

    lastObservedTime = currentTime;
    stalledMs = 0;

    if (reconnectAttempt > 0 || mediaErrorRecoveryCount > 0 || midVodRecoveryCount > 0) {
      healthyPlayMs += WATCHDOG_INTERVAL_MS;
      if (healthyPlayMs >= HEALTHY_RESET_MS) {
        reconnectAttempt = 0;
        mediaErrorRecoveryCount = 0;
        midVodRecoveryCount = 0;
        healthyPlayMs = 0;
      }
    }
  }, WATCHDOG_INTERVAL_MS);

  const performManualSeekToLive = (): SeekToLiveResult => {
    if (disposed || !hasMediaLoaded) {
      return {
        ok: false,
        isLive: false,
        jumped: false,
        closedSeconds: 0,
        message: 'Yayin henuz hazir degil.',
      };
    }

    const metrics = computeLiveMetrics();
    if (!metrics.isLive) {
      return {
        ok: false,
        isLive: false,
        jumped: false,
        closedSeconds: 0,
        message: 'Bu icerik canli yayin degil (VOD / sabit medya).',
      };
    }

    userRewound = false;
    isCatchingUp = false;
    stalledMs = 0;
    applySafePlaybackRate(video, 1);

    const activeKind = engineOrder[currentStepIndex];
    const currentTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    const jumpTarget = Math.max(metrics.targetLivePos, metrics.manualTightPos);
    const seekableDelta = jumpTarget - currentTime;

    const totalPauseDebt =
      pausedStartedAtMs !== null
        ? accumulatedPauseDebtSec + Math.max(0, (Date.now() - pausedStartedAtMs) / 1000)
        : accumulatedPauseDebtSec;

    if (seekableDelta >= 1.8) {
      programmaticSeekUntilMs = Date.now() + 1500;
      pausedStartedAtMs = null;
      accumulatedPauseDebtSec = 0;

      try {
        video.currentTime = jumpTarget;
        maxPlayedTime = jumpTarget;
      } catch {
        // Fallback if seek throws on strict MSE range
      }

      if (video.paused) {
        void video.play().catch(() => undefined);
      }

      const closed = Math.max(1, Math.round(Math.max(seekableDelta, metrics.behindSeconds)));
      emitLiveStateIfChanged(
        {
          isLive: true,
          behindSeconds: 0,
          isAtLiveEdge: true,
          isCatchingUp: false,
          playbackRate: 1,
          userRewound: false,
        },
        true,
      );

      return {
        ok: true,
        isLive: true,
        jumped: true,
        closedSeconds: closed,
        message: `🔴 Canli uca sarildi (${closed} sn gecikme kapatildi).`,
      };
    }

    // MPEG-TS akisi uzun sure duraklatildiysa HTTP soket tamponu dolup durmus olabilir; temiz soketle en guncel saniyeye baglan
    if (activeKind === 'mpegts' && totalPauseDebt >= 6) {
      const closed = Math.round(totalPauseDebt);
      pausedStartedAtMs = null;
      accumulatedPauseDebtSec = 0;
      const savedMuted = video.muted;
      const savedVolume = Number.isFinite(video.volume) ? video.volume : 1;
      recovering = true;
      startEngine('mpegts', {
        isReconnect: true,
        savedMuted,
        savedVolume,
      });
      return {
        ok: true,
        isLive: true,
        jumped: true,
        closedSeconds: closed,
        message: `🔴 Canli TS akisi en guncel saniyeye yenilendi (${closed} sn kapatildi).`,
      };
    }

    pausedStartedAtMs = null;
    accumulatedPauseDebtSec = 0;
    if (video.paused) {
      void video.play().catch(() => undefined);
    }

    emitLiveStateIfChanged(
      {
        isLive: true,
        behindSeconds: 0,
        isAtLiveEdge: true,
        isCatchingUp: false,
        playbackRate: 1,
        userRewound: false,
      },
      true,
    );

    return {
      ok: true,
      isLive: true,
      jumped: false,
      closedSeconds: 0,
      message: '🔴 Zaten en guncel canli saniyedesiniz.',
    };
  };

  if (isHuhuFixedSource) {
    fallbackPending = true;
    callbacks.onEngineResolved?.('Huhu Cozucu...');

    void (async () => {
      const resolved = await resolveHuhuPlayUrl(url);
      if (disposed) return;

      if (!resolved.ok || !resolved.streamUrl) {
        fallbackPending = false;
        callbacks.onFatalError(
          resolved.errorMessage || 'Huhu sabit kanal adresi cozulemedi.',
        );
        return;
      }

      const preparedResolved = preparePlayableStreamUrl(resolved.streamUrl);
      activeStreamUrl = preparedResolved.finalUrl;
      huhuResolvedVia = preparedResolved.via ?? resolved.via;
      if (!activeStreamUrl) {
        fallbackPending = false;
        callbacks.onFatalError(
          isQuotaShieldAdminUnlocked()
            ? '🛡️ Vercel Kota Kalkani: :8008 portlu bu Huhu kanali 10 GB kotayi harcamamasi icin VLC veya Yerel Akis Motoruna (v3 / TV .ipk) yonlendirildi.'
            : '⚡ Bu yayin ozel port kullandigi icin harici oynaticida (VLC) acilmak uzere hazirlandi.',
        );
        return;
      }
      engineOrder = computeEngineOrderForUrl(activeStreamUrl, resolved.format);
      currentStepIndex = 0;

      startEngine(engineOrder[0], {
        isReconnect: false,
        savedMuted: desiredMuted,
        savedVolume: desiredVolume,
      });
    })();

    // Her 45 dakikada bir arka planda taze token hazirla; ~60. dakikada eski token suresi bittiginde aninda devreye girer
    huhuPreRefreshTimerId = window.setInterval(() => {
      if (disposed) return;
      void resolveHuhuPlayUrl(url, { bypassCache: true });
    }, 45 * 60 * 1000);
  } else if (!activeStreamUrl) {
    const quotaProtectedPlainHttp =
      typeof window !== 'undefined' &&
      window.location?.protocol === 'https:' &&
      /^http:\/\//i.test(url.trim()) &&
      !canUseStreamTunnelNow();
    window.setTimeout(() => {
      if (disposed) return;
      callbacks.onFatalError(
        quotaProtectedPlainHttp
          ? isQuotaShieldAdminUnlocked()
            ? '🛡️ Vercel Kota Kalkani: Ozel portlu yayin 10 GB kotayi harcamamasi icin dogrudan VLC / Yerel Akis Motoruna (v3) yonlendirildi.'
            : '⚡ Bu yayin ozel port kullandigi icin harici oynaticida (VLC) acilmak uzere hazirlandi.'
          : 'Gecerli bir yayin URL adresi bulunamadi.',
      );
    }, 30);
  } else {
    startEngine(engineOrder[0], {
      isReconnect: false,
      savedMuted: desiredMuted,
      savedVolume: desiredVolume,
    });
  }

  return {
    destroy: () => {
      disposed = true;
      fallbackPending = false;
      recovering = false;
      if (watchdogIntervalId !== null) {
        window.clearInterval(watchdogIntervalId);
        watchdogIntervalId = null;
      }
      if (liveMonitorIntervalId !== null) {
        window.clearInterval(liveMonitorIntervalId);
        liveMonitorIntervalId = null;
      }
      if (huhuPreRefreshTimerId !== null) {
        window.clearInterval(huhuPreRefreshTimerId);
        huhuPreRefreshTimerId = null;
      }
      clearReconnectTimers();
      video.removeEventListener('loadedmetadata', markMediaLoaded);
      video.removeEventListener('canplay', handleCanPlayDuringRecovery);
      video.removeEventListener('playing', handlePlaying);
      video.removeEventListener('pause', handlePause);
      video.removeEventListener('seeking', handleSeeking);
      video.removeEventListener('volumechange', handleVolumeChange);
      video.removeEventListener('error', handleNativeVideoError);
      cleanupEngines();
      resetVideoElement(video);
    },
    setAudioTrack: (trackIndex: number) => {
      if (!hlsInstance) return;
      hlsInstance.audioTrack = trackIndex;
    },
    setQualitySelection: (nextSelection: QualitySelectionValue) => {
      qualitySelection = nextSelection;

      if (nextSelection === 'auto') {
        lockedResolutionHeight = null;
        if (persistGlobalPreference) {
          setPreferredQualityMode('auto');
        }
      } else if (nextSelection === 'highest') {
        lockedResolutionHeight = null;
        if (persistGlobalPreference) {
          setPreferredQualityMode('highest');
        }
      } else {
        const chosen = cachedLevels.find((item) => item.index === nextSelection);
        lockedResolutionHeight = chosen?.height ?? null;
      }

      if (hlsInstance) {
        applySelectionToHls(hlsInstance);
        emitHlsQualityState(hlsInstance);
      }
    },
    seekToLive: performManualSeekToLive,
    setAutoCatchUp: (enabled: boolean) => {
      autoCatchUpEnabled = enabled;
      if (persistGlobalPreference) {
        setAutoCatchUpPreference(enabled);
      }
      if (!enabled && (isCatchingUp || video.playbackRate !== 1)) {
        isCatchingUp = false;
        applySafePlaybackRate(video, 1);
        emitLiveStateIfChanged(
          {
            ...lastEmittedLiveState,
            isCatchingUp: false,
            playbackRate: 1,
          },
          true,
        );
      }
    },
    isFallbackPending: () => (fallbackPending && !hasMediaLoaded) || canNativeVodRetryOrFailover(),
    isRecovering: () => recovering || reconnectDelayTimerId !== null,
  };
}
