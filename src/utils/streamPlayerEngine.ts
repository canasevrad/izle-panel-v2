import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import {
  getUrlPathExtension,
  isHlsUrl,
  isMpegTsUrl,
  isStaticDirectMediaUrl,
} from './streamHelpers';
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

const PREFERRED_QUALITY_STORAGE_KEY = 'stream-hub-preferred-quality-v2';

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
  onEngineResolved?: (engineLabel: string) => void;
  onReconnecting?: (attempt: number, maxAttempts: number, reason: string) => void;
  onReconnected?: () => void;
};

export type AttachStreamOptions = {
  persistGlobalPreference?: boolean;
  initialQualityMode?: PreferredQualityMode;
};

export type AttachedStreamController = {
  destroy: () => void;
  setAudioTrack: (trackIndex: number) => void;
  setQualitySelection: (selection: QualitySelectionValue) => void;
  isFallbackPending: () => boolean;
  isRecovering: () => boolean;
};

type EngineKind = 'native' | 'hls' | 'mpegts';

type StartEngineOptions = {
  isReconnect: boolean;
  savedMuted: boolean;
  savedVolume: number;
};

const MAX_LIVE_RECONNECT_ATTEMPTS = 3;
const INITIAL_FALLBACK_TIMEOUT_MS = 4500;
const RECONNECT_ATTEMPT_TIMEOUT_MS = 8000;
const WATCHDOG_INTERVAL_MS = 2000;
const STALL_THRESHOLD_MS = 8000;
const HEALTHY_RESET_MS = 8000;

function resetVideoElement(video: HTMLVideoElement): void {
  try {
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
  let fallbackPending = false;
  let recovering = false;
  let reconnectAttempt = 0;
  let mediaErrorRecoveryCount = 0;
  let desiredMuted = video.muted;
  let desiredVolume = Number.isFinite(video.volume) ? video.volume : 1;

  let qualitySelection: QualitySelectionValue = initialMode;
  let lockedResolutionHeight: number | null = null;
  let cachedLevels: QualityLevelOption[] = [];

  let hlsInstance: Hls | null = null;
  let mpegtsInstance: mpegts.Player | null = null;
  let fallbackTimerId: number | null = null;
  let reconnectDelayTimerId: number | null = null;
  let reconnectAttemptTimerId: number | null = null;
  let watchdogIntervalId: number | null = null;

  let lastObservedTime = -1;
  let stalledMs = 0;
  let healthyPlayMs = 0;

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
  };

  let engineOrder: EngineKind[];
  if (isStaticDirectMediaUrl(url)) {
    engineOrder = ['native'];
  } else if (getUrlPathExtension(url) === 'ts') {
    engineOrder = ['mpegts', 'hls'];
  } else if (isHlsUrl(url)) {
    engineOrder = ['hls', 'mpegts'];
  } else if (isMpegTsUrl(url)) {
    engineOrder = ['mpegts', 'hls'];
  } else {
    engineOrder = ['hls', 'mpegts'];
  }

  let currentStepIndex = 0;

  const markMediaLoaded = () => {
    hasMediaLoaded = true;
    fallbackPending = false;
    clearFallbackTimer();
  };

  const handleCanPlayDuringRecovery = () => {
    markMediaLoaded();
    if (!recovering || disposed) return;

    video.volume = desiredVolume;
    video.muted = desiredMuted;
    void video.play().catch(() => {
      video.muted = true;
      void video.play().catch(() => undefined);
    });
  };

  const handlePlaying = () => {
    markMediaLoaded();
    stalledMs = 0;
    lastObservedTime = video.currentTime;

    if (recovering && !disposed) {
      if (reconnectAttemptTimerId !== null) {
        window.clearTimeout(reconnectAttemptTimerId);
        reconnectAttemptTimerId = null;
      }
      recovering = false;
      callbacks.onReconnected?.();
    }
  };

  const handleVolumeChange = () => {
    if (recovering) return;
    desiredMuted = video.muted;
    if (Number.isFinite(video.volume)) {
      desiredVolume = video.volume;
    }
  };

  video.addEventListener('loadedmetadata', markMediaLoaded);
  video.addEventListener('canplay', handleCanPlayDuringRecovery);
  video.addEventListener('playing', handlePlaying);
  video.addEventListener('volumechange', handleVolumeChange);

  callbacks.onAudioTracksChange?.([], -1);
  emitEmptyQuality();

  const scheduleAutoReconnect = (reason: string, failMessage: string) => {
    if (disposed) return;

    if (!hasMediaLoaded && currentStepIndex + 1 < engineOrder.length) {
      fallbackPending = true;
      currentStepIndex += 1;
      startEngine(engineOrder[currentStepIndex], {
        isReconnect: false,
        savedMuted: desiredMuted,
        savedVolume: desiredVolume,
      });
      return;
    }

    if (reconnectDelayTimerId !== null) {
      return;
    }

    const maxAttempts = hasMediaLoaded ? MAX_LIVE_RECONNECT_ATTEMPTS : 1;
    if (reconnectAttempt >= maxAttempts) {
      recovering = false;
      fallbackPending = false;
      clearReconnectTimers();
      cleanupEngines();
      callbacks.onFatalError(failMessage);
      return;
    }

    reconnectAttempt += 1;
    recovering = true;
    fallbackPending = false;
    stalledMs = 0;
    healthyPlayMs = 0;

    desiredMuted = video.muted;
    if (Number.isFinite(video.volume)) {
      desiredVolume = video.volume;
    }

    clearReconnectTimers();
    cleanupEngines();

    callbacks.onReconnecting?.(reconnectAttempt, maxAttempts, reason);

    const delayMs = reason.toLowerCase().includes('dondu') ? 600 : reconnectAttempt * 1200;
    const targetKind = hasMediaLoaded ? engineOrder[currentStepIndex] : engineOrder[0];
    if (!hasMediaLoaded) {
      currentStepIndex = 0;
    }

    reconnectDelayTimerId = window.setTimeout(() => {
      reconnectDelayTimerId = null;
      if (disposed) return;

      reconnectAttemptTimerId = window.setTimeout(() => {
        reconnectAttemptTimerId = null;
        if (disposed || !recovering) return;
        scheduleAutoReconnect('Yeniden baglanti zaman asimina ugradi', failMessage);
      }, RECONNECT_ATTEMPT_TIMEOUT_MS);

      startEngine(targetKind, {
        isReconnect: true,
        savedMuted: desiredMuted,
        savedVolume: desiredVolume,
      });
    }, delayMs);
  };

  function startEngine(kind: EngineKind, options: StartEngineOptions) {
    if (disposed) return;
    cleanupEngines();
    resetVideoElement(video);

    video.volume = options.savedVolume;
    video.muted = options.savedMuted;

    const hasFallbackEngine = !options.isReconnect && currentStepIndex + 1 < engineOrder.length;
    fallbackPending = hasFallbackEngine;

    if (kind === 'native') {
      fallbackPending = false;
      emitEmptyQuality();
      callbacks.onEngineResolved?.('Dahili Video');
      video.src = url;
      video.load();
      return;
    }

    if (kind === 'hls') {
      if (Hls.isSupported()) {
        callbacks.onEngineResolved?.('HLS');
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: !isTv,
          backBufferLength: isTv ? 25 : 60,
          maxBufferLength: isTv ? 30 : 45,
          maxMaxBufferLength: isTv ? 60 : 90,
          capLevelToPlayerSize: false,
          manifestLoadingMaxRetry: 2,
          levelLoadingMaxRetry: 2,
          fragLoadingMaxRetry: 3,
        });
        hlsInstance = hls;
        hls.loadSource(url);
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
          syncTracks();
          syncLevelsAndApply();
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

          scheduleAutoReconnect(
            hasMediaLoaded
              ? 'Yayin kesildi, otomatik yeniden baglaniliyor'
              : 'Baglanti tekrar deneniyor',
            'HLS oynatici bu yayini acamadi. Yayini Yenile butonunu veya sonraki kaynagi deneyin.',
          );
        });

        if (hasFallbackEngine) {
          fallbackTimerId = window.setTimeout(() => {
            if (!disposed && !hasMediaLoaded && hlsInstance === hls) {
              scheduleAutoReconnect('HLS zaman asimi', 'HLS yayini zaman asimina ugradi.');
            }
          }, INITIAL_FALLBACK_TIMEOUT_MS);
        }
        return;
      }

      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        fallbackPending = false;
        emitEmptyQuality();
        callbacks.onEngineResolved?.('HLS (Native)');
        video.src = url;
        video.load();
        return;
      }

      scheduleAutoReconnect('HLS desteklenmiyor', 'Tarayici HLS destegi vermiyor.');
      return;
    }

    if (mpegts.isSupported()) {
      emitEmptyQuality();
      callbacks.onEngineResolved?.('MPEG-TS');
      const player = mpegts.createPlayer(
        {
          type: 'mpegts',
          isLive: true,
          url,
        },
        {
          enableWorker: true,
          enableStashBuffer: true,
          stashInitialSize: isTv ? 512 * 1024 : 384 * 1024,
          autoCleanupSourceBuffer: true,
          autoCleanupMaxBackwardDuration: isTv ? 25 : 60,
          autoCleanupMinBackwardDuration: isTv ? 12 : 30,
        },
      );
      mpegtsInstance = player;
      player.attachMediaElement(video);
      player.load();

      player.on(mpegts.Events.ERROR, () => {
        if (disposed || mpegtsInstance !== player) return;
        scheduleAutoReconnect(
          hasMediaLoaded
            ? 'TS yayini kesildi, otomatik yeniden baglaniliyor'
            : 'TS baglantisi tekrar deneniyor',
          'MPEG-TS (.ts) yayini acilamadi. Kaynak aktif olmayabilir veya CORS engeli var.',
        );
      });

      if (hasFallbackEngine) {
        fallbackTimerId = window.setTimeout(() => {
          if (!disposed && !hasMediaLoaded && mpegtsInstance === player) {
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

  watchdogIntervalId = window.setInterval(() => {
    if (disposed) return;
    const activeKind = engineOrder[currentStepIndex];
    if (activeKind === 'native') return;

    if (!hasMediaLoaded || fallbackPending || recovering || reconnectDelayTimerId !== null) {
      stalledMs = 0;
      lastObservedTime = video.currentTime;
      return;
    }

    if (video.paused || video.ended || video.seeking) {
      stalledMs = 0;
      lastObservedTime = video.currentTime;
      return;
    }

    const currentTime = video.currentTime;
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

    if (reconnectAttempt > 0 || mediaErrorRecoveryCount > 0) {
      healthyPlayMs += WATCHDOG_INTERVAL_MS;
      if (healthyPlayMs >= HEALTHY_RESET_MS) {
        reconnectAttempt = 0;
        mediaErrorRecoveryCount = 0;
        healthyPlayMs = 0;
      }
    }
  }, WATCHDOG_INTERVAL_MS);

  startEngine(engineOrder[0], {
    isReconnect: false,
    savedMuted: desiredMuted,
    savedVolume: desiredVolume,
  });

  return {
    destroy: () => {
      disposed = true;
      fallbackPending = false;
      recovering = false;
      if (watchdogIntervalId !== null) {
        window.clearInterval(watchdogIntervalId);
        watchdogIntervalId = null;
      }
      clearReconnectTimers();
      video.removeEventListener('loadedmetadata', markMediaLoaded);
      video.removeEventListener('canplay', handleCanPlayDuringRecovery);
      video.removeEventListener('playing', handlePlaying);
      video.removeEventListener('volumechange', handleVolumeChange);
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
    isFallbackPending: () => fallbackPending && !hasMediaLoaded,
    isRecovering: () => recovering || reconnectDelayTimerId !== null,
  };
}
