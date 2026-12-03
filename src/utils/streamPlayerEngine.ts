import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import {
  getUrlPathExtension,
  isHlsUrl,
  isMpegTsUrl,
  isStaticDirectMediaUrl,
} from './streamHelpers';

export type AudioTrackOption = {
  index: number;
  label: string;
};

export type StreamEngineCallbacks = {
  onFatalError: (message: string) => void;
  onAudioTracksChange?: (tracks: AudioTrackOption[], activeIndex: number) => void;
  onEngineResolved?: (engineLabel: string) => void;
};

export type AttachedStreamController = {
  destroy: () => void;
  setAudioTrack: (trackIndex: number) => void;
  isFallbackPending: () => boolean;
};

type EngineKind = 'native' | 'hls' | 'mpegts';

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
): AttachedStreamController {
  let disposed = false;
  let hasMediaLoaded = false;
  let fallbackPending = false;
  let hlsInstance: Hls | null = null;
  let mpegtsInstance: mpegts.Player | null = null;
  let fallbackTimerId: number | null = null;

  const clearFallbackTimer = () => {
    if (fallbackTimerId !== null) {
      window.clearTimeout(fallbackTimerId);
      fallbackTimerId = null;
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

  const markMediaLoaded = () => {
    hasMediaLoaded = true;
    fallbackPending = false;
    clearFallbackTimer();
  };

  video.addEventListener('loadedmetadata', markMediaLoaded);
  video.addEventListener('canplay', markMediaLoaded);

  callbacks.onAudioTracksChange?.([], -1);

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

  const tryNextOrFail = (failMessage: string) => {
    if (disposed) return;
    if (!hasMediaLoaded && currentStepIndex + 1 < engineOrder.length) {
      fallbackPending = true;
      currentStepIndex += 1;
      startEngine(engineOrder[currentStepIndex]);
      return;
    }
    fallbackPending = false;
    callbacks.onFatalError(failMessage);
  };

  const startEngine = (kind: EngineKind) => {
    if (disposed) return;
    cleanupEngines();
    resetVideoElement(video);

    const hasFallbackEngine = currentStepIndex + 1 < engineOrder.length;
    fallbackPending = hasFallbackEngine;

    if (kind === 'native') {
      fallbackPending = false;
      callbacks.onEngineResolved?.('Dahili Video');
      video.src = url;
      video.load();
      return;
    }

    if (kind === 'hls') {
      if (Hls.isSupported()) {
        callbacks.onEngineResolved?.('HLS');
        const hls = new Hls({ enableWorker: true, lowLatencyMode: true });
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

        hls.on(Hls.Events.MANIFEST_PARSED, syncTracks);
        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, syncTracks);
        hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, syncTracks);

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (disposed || hlsInstance !== hls || !data.fatal) return;

          if (!hasMediaLoaded && hasFallbackEngine) {
            tryNextOrFail('HLS yayini acilamadi.');
            return;
          }

          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
            return;
          }

          tryNextOrFail('HLS oynatici bu yayini acamadi. Sonraki kaynagi deneyin.');
        });

        if (hasFallbackEngine) {
          fallbackTimerId = window.setTimeout(() => {
            if (!disposed && !hasMediaLoaded && hlsInstance === hls) {
              tryNextOrFail('HLS zaman asimi.');
            }
          }, 4000);
        }
        return;
      }

      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        fallbackPending = false;
        callbacks.onEngineResolved?.('HLS (Native)');
        video.src = url;
        video.load();
        return;
      }

      tryNextOrFail('Tarayici HLS destegi vermiyor.');
      return;
    }

    // kind === 'mpegts'
    if (mpegts.isSupported()) {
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
        },
      );
      mpegtsInstance = player;
      player.attachMediaElement(video);
      player.load();

      player.on(mpegts.Events.ERROR, () => {
        if (disposed || mpegtsInstance !== player) return;
        tryNextOrFail(
          'MPEG-TS (.ts) yayini acilamadi. Kaynak aktif olmayabilir veya CORS engeli var.',
        );
      });

      if (hasFallbackEngine) {
        fallbackTimerId = window.setTimeout(() => {
          if (!disposed && !hasMediaLoaded && mpegtsInstance === player) {
            tryNextOrFail('MPEG-TS zaman asimi.');
          }
        }, 4000);
      }
      return;
    }

    tryNextOrFail(
      'Bu tarayici .ts (MPEG-TS) yayinlarini desteklemiyor. Chrome, Edge veya masaustu tarayici deneyin.',
    );
  };

  startEngine(engineOrder[0]);

  return {
    destroy: () => {
      disposed = true;
      fallbackPending = false;
      video.removeEventListener('loadedmetadata', markMediaLoaded);
      video.removeEventListener('canplay', markMediaLoaded);
      cleanupEngines();
      resetVideoElement(video);
    },
    setAudioTrack: (trackIndex: number) => {
      if (!hlsInstance) return;
      hlsInstance.audioTrack = trackIndex;
    },
    isFallbackPending: () => fallbackPending && !hasMediaLoaded,
  };
}
