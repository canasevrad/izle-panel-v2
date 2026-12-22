import { useCallback, useEffect, useRef, useState } from 'react';
import type { StreamSource } from '../types/stream';
import {
  exitVideoPipIfActive,
  isPipSupported,
  isVideoInPip,
  toggleVideoPip,
} from '../utils/pipHelpers';
import {
  formatResolution,
  getResolutionTierLabel,
  getSourceVariantShortLabel,
  isDirectMediaUrl,
  readDecodedFrameCount,
} from '../utils/streamHelpers';
import {
  attachStreamToVideo,
  EMPTY_LIVE_EDGE_STATE,
  EMPTY_QUALITY_STATE,
  type AttachedStreamController,
  type LiveEdgeStateSnapshot,
  type QualitySelectionValue,
  type QualityStateSnapshot,
} from '../utils/streamPlayerEngine';

type MultiViewPlayerTileProps = {
  slotIndex: number;
  sourceId: string;
  sources: StreamSource[];
  onSourceChange: (slotIndex: number, sourceId: string) => void;
  allowAudio: boolean;
  onSelectAudio: (slotIndex: number) => void;
  reloadSignal: number;
  seekLiveSignal: number;
  autoCatchUpEnabled: boolean;
  compact: boolean;
  onReportLiveTelemetry?: (report: {
    sourceId: string;
    variantIndex: number;
    fps: number | null;
    resolution?: string;
  }) => void;
};

export function MultiViewPlayerTile({
  slotIndex,
  sourceId,
  sources,
  onSourceChange,
  allowAudio,
  onSelectAudio,
  reloadSignal,
  seekLiveSignal,
  autoCatchUpEnabled,
  compact,
  onReportLiveTelemetry,
}: MultiViewPlayerTileProps) {
  const reportTelemetryRef = useRef(onReportLiveTelemetry);
  reportTelemetryRef.current = onReportLiveTelemetry;
  const source = sources.find((item) => item.id === sourceId) ?? null;
  const urlList = source ? (source.urls && source.urls.length > 0 ? source.urls : [source.url]) : [];
  const [variantIndex, setVariantIndex] = useState(0);
  const triedVariantsRef = useRef<Set<number>>(new Set([0]));

  const safeVariantIndex = variantIndex < urlList.length ? variantIndex : 0;
  const activeUrl = urlList[safeVariantIndex] ?? '';
  const playbackMode = activeUrl && isDirectMediaUrl(activeUrl) ? 'video' : 'iframe';

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const tileBoxRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<AttachedStreamController | null>(null);
  const allowAudioRef = useRef(allowAudio);
  const autoCatchUpRef = useRef(autoCatchUpEnabled);
  autoCatchUpRef.current = autoCatchUpEnabled;

  const [tileState, setTileState] = useState<
    'idle' | 'loading' | 'reconnecting' | 'ready' | 'failed'
  >('idle');
  const [reconnectBadge, setReconnectBadge] = useState('');
  const [localReloadCount, setLocalReloadCount] = useState(0);
  const [isTilePipActive, setIsTilePipActive] = useState(false);
  const [qualityState, setQualityState] = useState<QualityStateSnapshot>(EMPTY_QUALITY_STATE);
  const [liveEdgeState, setLiveEdgeState] = useState<LiveEdgeStateSnapshot>(EMPTY_LIVE_EDGE_STATE);
  const [tileResolution, setTileResolution] = useState('-');
  const [tileQualityTier, setTileQualityTier] = useState('');
  const [tileFps, setTileFps] = useState('-');
  const [tileNumericFps, setTileNumericFps] = useState<number | null>(null);
  const [showTileInfoOsd, setShowTileInfoOsd] = useState(false);
  const [isTileFullscreen, setIsTileFullscreen] = useState(false);
  const tileInfoTimerRef = useRef<number | null>(null);
  const lastTileResRef = useRef('');

  const supportsContainerFullscreen =
    typeof document !== 'undefined' &&
    Boolean(
      document.documentElement?.requestFullscreen ||
        (document.documentElement as HTMLElement & { webkitRequestFullscreen?: unknown })
          ?.webkitRequestFullscreen,
    );

  const effectiveReloadKey = reloadSignal + localReloadCount;
  const canUsePip = playbackMode === 'video' && isPipSupported(videoRef.current);

  useEffect(() => {
    setVariantIndex(0);
    triedVariantsRef.current = new Set([0]);
  }, [source?.id]);

  useEffect(() => {
    controllerRef.current?.setAutoCatchUp(autoCatchUpEnabled);
  }, [autoCatchUpEnabled]);

  useEffect(() => {
    if (seekLiveSignal <= 0) return;
    if (playbackMode === 'video') {
      controllerRef.current?.seekToLive();
    }
  }, [seekLiveSignal, playbackMode]);

  const tryAdvanceBackupOrFail = useCallback(() => {
    triedVariantsRef.current.add(safeVariantIndex);
    if (urlList.length > 1) {
      for (let step = 1; step <= urlList.length; step += 1) {
        const candidateIdx = (safeVariantIndex + step) % urlList.length;
        if (!triedVariantsRef.current.has(candidateIdx)) {
          triedVariantsRef.current.add(candidateIdx);
          setVariantIndex(candidateIdx);
          return;
        }
      }
    }
    setReconnectBadge('');
    setTileState('failed');
  }, [safeVariantIndex, urlList.length]);

  useEffect(() => {
    allowAudioRef.current = allowAudio;
    const video = videoRef.current;
    if (!video || playbackMode !== 'video') return;

    video.muted = !allowAudio;
    if (allowAudio && video.paused && video.readyState >= 2) {
      void video.play().catch(() => {
        video.muted = true;
      });
    }
  }, [allowAudio, playbackMode]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !source || playbackMode !== 'video') {
      setIsTilePipActive(false);
      return;
    }

    const syncPipState = () => {
      setIsTilePipActive(isVideoInPip(video));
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
  }, [source?.id, playbackMode]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !source || !activeUrl || playbackMode !== 'video') {
      setQualityState(EMPTY_QUALITY_STATE);
      setLiveEdgeState(EMPTY_LIVE_EDGE_STATE);
      return;
    }

    setTileState('loading');
    setReconnectBadge('');
    setQualityState(EMPTY_QUALITY_STATE);
    setLiveEdgeState(EMPTY_LIVE_EDGE_STATE);
    video.muted = !allowAudioRef.current;

    const controller = attachStreamToVideo(
      video,
      activeUrl,
      {
        onFatalError: () => {
          tryAdvanceBackupOrFail();
        },
        onQualityLevelsChange: (nextQuality) => {
          setQualityState(nextQuality);
        },
        onLiveEdgeStateChange: (nextLive) => {
          setLiveEdgeState(nextLive);
        },
        onReconnecting: (attempt, maxAttempts) => {
          setTileState('reconnecting');
          setReconnectBadge(`Kurtariliyor ${attempt}/${maxAttempts}`);
        },
        onReconnected: () => {
          setReconnectBadge('');
          setTileState('ready');
        },
      },
      {
        persistGlobalPreference: false,
        initialQualityMode: 'auto',
        initialAutoCatchUp: autoCatchUpRef.current,
      },
    );
    controllerRef.current = controller;

    const onCanPlay = () => {
      triedVariantsRef.current = new Set([safeVariantIndex]);
      video.muted = !allowAudioRef.current;
      void video
        .play()
        .then(() => {
          setReconnectBadge('');
          setTileState('ready');
        })
        .catch(() => {
          video.muted = true;
          void video.play().finally(() => {
            setReconnectBadge('');
            setTileState('ready');
          });
        });
    };

    const onError = () => {
      if (controller.isFallbackPending() || controller.isRecovering()) return;
      tryAdvanceBackupOrFail();
    };

    video.addEventListener('canplay', onCanPlay);
    video.addEventListener('error', onError);

    return () => {
      video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('error', onError);
      controller.destroy();
      controllerRef.current = null;
    };
  }, [source?.id, activeUrl, playbackMode, effectiveReloadKey, safeVariantIndex, tryAdvanceBackupOrFail]);

  const triggerTileStartupInfo = useCallback((durationMs = 9500) => {
    if (tileInfoTimerRef.current !== null) {
      window.clearTimeout(tileInfoTimerRef.current);
    }
    setShowTileInfoOsd(true);
    tileInfoTimerRef.current = window.setTimeout(() => {
      setShowTileInfoOsd(false);
      tileInfoTimerRef.current = null;
    }, durationMs);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || playbackMode !== 'video') return;
    if (supportsContainerFullscreen) {
      video.setAttribute('controlsList', 'nofullscreen');
    } else {
      video.removeAttribute('controlsList');
    }
  }, [supportsContainerFullscreen, playbackMode, source?.id, activeUrl]);

  useEffect(() => {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    const syncTileFs = () => {
      const fsEl = doc.fullscreenElement ?? doc.webkitFullscreenElement;
      const nowFs = Boolean(fsEl && tileBoxRef.current && fsEl === tileBoxRef.current);
      setIsTileFullscreen((prev) => {
        if (!prev && nowFs && playbackMode === 'video') {
          triggerTileStartupInfo(9500);
        }
        return nowFs;
      });
    };
    document.addEventListener('fullscreenchange', syncTileFs);
    document.addEventListener('webkitfullscreenchange', syncTileFs as EventListener);
    return () => {
      document.removeEventListener('fullscreenchange', syncTileFs);
      document.removeEventListener('webkitfullscreenchange', syncTileFs as EventListener);
    };
  }, [playbackMode, triggerTileStartupInfo]);

  const handleToggleTileFullscreen = useCallback(async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const fsEl = doc.fullscreenElement ?? doc.webkitFullscreenElement;
    if (fsEl) {
      if (document.exitFullscreen) {
        await document.exitFullscreen();
      } else if (doc.webkitExitFullscreen) {
        await doc.webkitExitFullscreen();
      }
      return;
    }
    const box = tileBoxRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    if (!box) return;
    if (box.requestFullscreen) {
      await box.requestFullscreen();
    } else if (box.webkitRequestFullscreen) {
      await box.webkitRequestFullscreen();
    }
  }, []);

  useEffect(() => {
    return () => {
      if (tileInfoTimerRef.current !== null) {
        window.clearTimeout(tileInfoTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    lastTileResRef.current = '';
    setTileResolution('-');
    setTileQualityTier('');
    setTileFps('-');
    setTileNumericFps(null);

    if (!source || !activeUrl) {
      setShowTileInfoOsd(false);
      return;
    }

    triggerTileStartupInfo(7500);

    if (!video || playbackMode !== 'video') {
      return;
    }

    const syncRes = (announce: boolean) => {
      const nextRes = formatResolution(video.videoWidth, video.videoHeight);
      setTileResolution(nextRes);
      setTileQualityTier(getResolutionTierLabel(video.videoWidth, video.videoHeight));
      if (nextRes !== '-' && source) {
        reportTelemetryRef.current?.({
          sourceId: source.id,
          variantIndex: safeVariantIndex,
          fps: null,
          resolution: nextRes,
        });
      }
      if (announce && nextRes !== '-' && nextRes !== lastTileResRef.current) {
        lastTileResRef.current = nextRes;
        triggerTileStartupInfo(7500);
      }
    };

    const onMeta = () => syncRes(false);
    const onResize = () => syncRes(true);
    const onPlaying = () => {
      syncRes(true);
      triggerTileStartupInfo(7500);
    };

    video.addEventListener('loadedmetadata', onMeta);
    video.addEventListener('resize', onResize);
    video.addEventListener('playing', onPlaying);

    return () => {
      video.removeEventListener('loadedmetadata', onMeta);
      video.removeEventListener('resize', onResize);
      video.removeEventListener('playing', onPlaying);
    };
  }, [source, activeUrl, playbackMode, effectiveReloadKey, safeVariantIndex, triggerTileStartupInfo]);

  // Sadece bilgi bari acikken FPS olcumu yapar; kapaninca setInterval tamamen durur (TV'de sifir arka plan yuku)
  useEffect(() => {
    if (!showTileInfoOsd || playbackMode !== 'video') return;
    const video = videoRef.current;
    if (!video) return;

    setTileResolution(formatResolution(video.videoWidth, video.videoHeight));
    setTileQualityTier(getResolutionTierLabel(video.videoWidth, video.videoHeight));

    let lastFrames = readDecodedFrameCount(video);
    let lastTs = performance.now();

    const measureTileFps = () => {
      if (video.paused || video.ended) return;
      const now = performance.now();
      const cur = readDecodedFrameCount(video);
      if (cur !== null && lastFrames !== null) {
        const elapsed = now - lastTs;
        if (elapsed >= 400) {
          const fps = (cur - lastFrames) / (elapsed / 1000);
          if (Number.isFinite(fps) && fps >= 0) {
            setTileFps(`${fps.toFixed(1)} FPS`);
            setTileNumericFps(fps);
            if (source && fps >= 15 && fps <= 125) {
              reportTelemetryRef.current?.({
                sourceId: source.id,
                variantIndex: safeVariantIndex,
                fps,
                resolution: formatResolution(video.videoWidth, video.videoHeight),
              });
            }
          }
          lastFrames = cur;
          lastTs = now;
        }
      }
    };

    const warm1 = window.setTimeout(measureTileFps, 550);
    const warm2 = window.setTimeout(measureTileFps, 1300);
    const intervalId = window.setInterval(measureTileFps, 1900);

    return () => {
      window.clearTimeout(warm1);
      window.clearTimeout(warm2);
      window.clearInterval(intervalId);
    };
  }, [showTileInfoOsd, playbackMode, source, safeVariantIndex, activeUrl, effectiveReloadKey]);

  useEffect(() => {
    if (!source || !activeUrl || playbackMode !== 'iframe') {
      return;
    }
    setReconnectBadge('');
    setQualityState(EMPTY_QUALITY_STATE);
    setLiveEdgeState(EMPTY_LIVE_EDGE_STATE);
    setTileState('loading');
  }, [source?.id, activeUrl, playbackMode, effectiveReloadKey]);

  async function handleTilePipClick() {
    const result = await toggleVideoPip(videoRef.current);
    setIsTilePipActive(result.active);
  }

  function handleTileReloadClick() {
    if (!source) return;
    triedVariantsRef.current = new Set([safeVariantIndex]);
    setLocalReloadCount((prev) => prev + 1);
  }

  function handleTileSeekLiveClick() {
    controllerRef.current?.seekToLive();
  }

  function handleTileVariantChange(nextIdx: number) {
    triedVariantsRef.current = new Set([nextIdx]);
    setVariantIndex(nextIdx);
  }

  function handleTileQualityChange(rawValue: string) {
    const parsed: QualitySelectionValue =
      rawValue === 'auto' || rawValue === 'highest' ? rawValue : Number(rawValue);
    controllerRef.current?.setQualitySelection(parsed);
  }

  const roundedLag = Math.max(1, Math.round(liveEdgeState.behindSeconds));

  return (
    <article
      className={`space-y-2 rounded-lg border bg-zinc-950/60 p-2 transition ${
        allowAudio ? 'border-emerald-400/70' : 'border-zinc-800'
      } ${compact ? 'flex h-full min-h-0 flex-col p-1.5' : ''}`}
    >
      <div className={`flex flex-wrap items-center gap-2 ${compact ? 'gap-1.5' : ''}`}>
        <p className={`font-medium text-zinc-200 ${compact ? 'text-[11px]' : 'text-xs'}`}>
          P{slotIndex + 1}
        </p>

        <button
          type="button"
          onClick={() => onSelectAudio(slotIndex)}
          className={`rounded border px-2 py-0.5 font-medium transition ${
            compact ? 'text-[10px]' : 'text-[11px]'
          } ${
            allowAudio
              ? 'border-emerald-400 bg-emerald-500/15 text-emerald-200 hover:border-emerald-300'
              : 'border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:text-zinc-200'
          }`}
          title={
            playbackMode === 'iframe'
              ? 'Diger video pencerelerini susturur (Iframe sesi pencere icinden ayarlanir)'
              : allowAudio
              ? 'Bu pencerenin sesini kapat'
              : 'Sadece bu pencerenin sesini ac'
          }
        >
          {allowAudio ? 'Ses Acik' : 'Sessiz'}
        </button>

        {playbackMode === 'video' && liveEdgeState.isLive && (
          <button
            type="button"
            onClick={handleTileSeekLiveClick}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-semibold transition ${
              compact ? 'text-[10px]' : 'text-[11px]'
            } ${
              liveEdgeState.isAtLiveEdge
                ? 'border-red-500/45 bg-red-500/10 text-red-200 hover:border-red-400'
                : liveEdgeState.isCatchingUp
                ? 'border-amber-400/70 bg-amber-500/20 text-amber-100 hover:bg-amber-400 hover:text-zinc-950'
                : 'border-amber-300 bg-amber-400 text-zinc-950 hover:bg-amber-300'
            }`}
            title={
              liveEdgeState.isAtLiveEdge
                ? 'Yayin en guncel canli ucta (Tiklayarak canli ucu tazeleyebilirsiniz)'
                : `Canli uctan ${roundedLag} sn geride — Tiklayarak aninda canliya sar`
            }
          >
            {liveEdgeState.isAtLiveEdge ? (
              <>
                <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                <span>CANLI</span>
              </>
            ) : (
              <span>
                {liveEdgeState.isCatchingUp ? '⚡' : '⏪'} -{roundedLag}s
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={handleTileReloadClick}
          disabled={!source}
          className={`rounded border border-zinc-700 px-2 py-0.5 font-medium text-zinc-300 transition hover:border-cyan-400 hover:text-cyan-200 disabled:cursor-not-allowed disabled:opacity-50 ${
            compact ? 'text-[10px]' : 'text-[11px]'
          }`}
          title="Sadece bu penceredeki yayini yenile"
        >
          ↻ Yenile
        </button>

        {urlList.length > 1 && (
          <select
            value={safeVariantIndex}
            onChange={(event) => handleTileVariantChange(Number(event.target.value))}
            className={`rounded border border-amber-500/40 bg-zinc-900 text-amber-100 ${
              compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-1.5 py-0.5 text-[11px]'
            }`}
            title="Bu penceredeki alternatif (yedek) yayin linkini secin"
          >
            {urlList.map((_, idx) => (
              <option key={idx} value={idx}>
                {getSourceVariantShortLabel(idx)}
              </option>
            ))}
          </select>
        )}

        {playbackMode === 'video' && qualityState.levels.length > 1 && (
          <select
            value={String(qualityState.selection)}
            onChange={(event) => handleTileQualityChange(event.target.value)}
            className={`rounded border border-cyan-500/40 bg-zinc-900 text-cyan-100 ${
              compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-1.5 py-0.5 text-[11px]'
            }`}
            title="Bu pencerenin cozunurluk kalitesi"
          >
            <option value="auto">
              {qualityState.selection === 'auto' && qualityState.playingShortLabel
                ? `Oto (${qualityState.playingShortLabel})`
                : 'Oto'}
            </option>
            {qualityState.levels.map((lvl) => (
              <option key={lvl.index} value={String(lvl.index)}>
                {compact ? lvl.shortLabel : lvl.label}
              </option>
            ))}
          </select>
        )}

        {supportsContainerFullscreen && source && (
          <button
            type="button"
            onClick={() => void handleToggleTileFullscreen()}
            className={`rounded border border-zinc-700 px-2 py-0.5 font-medium text-zinc-300 transition hover:border-cyan-400 hover:text-cyan-200 ${
              compact ? 'text-[10px]' : 'text-[11px]'
            }`}
            title="Bu pencereyi tam ekran yap"
          >
            ⛶
          </button>
        )}

        {canUsePip && (
          <button
            type="button"
            onClick={() => void handleTilePipClick()}
            className={`rounded border px-2 py-0.5 font-medium transition ${
              compact ? 'text-[10px]' : 'text-[11px]'
            } ${
              isTilePipActive
                ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200 hover:border-cyan-300'
                : 'border-zinc-700 text-zinc-300 hover:border-cyan-400 hover:text-cyan-200'
            }`}
            title={
              isTilePipActive
                ? 'Kucuk pencereyi (PiP) kapat'
                : 'Bu pencereyi ekran kosesinde kucuk pencere (PiP) olarak ac'
            }
          >
            {isTilePipActive ? 'PiP Kapat' : 'PiP'}
          </button>
        )}

        <span
          className={`${compact ? 'text-[10px]' : 'text-[11px]'} ${
            tileState === 'reconnecting'
              ? 'text-amber-300'
              : tileState === 'failed'
              ? 'text-rose-300'
              : tileState === 'ready'
              ? 'text-emerald-300/90'
              : 'text-zinc-500'
          }`}
        >
          {tileState === 'reconnecting'
            ? reconnectBadge || 'Kurtariliyor...'
            : tileState === 'failed'
            ? 'Sorunlu'
            : tileState === 'ready'
            ? 'Hazir'
            : 'Yukleniyor'}
        </span>

        <select
          value={sourceId}
          onChange={(event) => onSourceChange(slotIndex, event.target.value)}
          className={`ml-auto min-w-[120px] flex-1 rounded border border-zinc-700 bg-zinc-900 text-zinc-100 ${
            compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-1 text-xs'
          }`}
        >
          {sources.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </div>

      <div
        ref={tileBoxRef}
        onDoubleClick={() => {
          if (supportsContainerFullscreen && source) {
            void handleToggleTileFullscreen();
          }
        }}
        className={`relative w-full overflow-hidden rounded bg-black ${
          compact ? 'min-h-0 flex-1' : 'aspect-video'
        }`}
      >
        {showTileInfoOsd && source && tileState !== 'failed' && (
          <div className="pointer-events-none absolute inset-x-2.5 bottom-10 z-20 mx-auto flex max-w-md flex-wrap items-center gap-1.5 rounded-lg border border-white/15 border-t-cyan-400/50 bg-zinc-950/75 px-2.5 py-1.5 text-[11px]">
            <span className="rounded border border-cyan-400/35 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200">
              P{slotIndex + 1}
            </span>
            <span className="max-w-[140px] truncate font-semibold text-white">
              {source.name}
            </span>
            {playbackMode === 'video' ? (
              <>
                <span className="text-zinc-500">•</span>
                {tileQualityTier && (
                  <span className="rounded border border-cyan-300/30 bg-cyan-500/15 px-1 py-0.5 text-[10px] font-semibold text-cyan-100">
                    {tileQualityTier}
                  </span>
                )}
                <span className="text-zinc-200">
                  {tileResolution !== '-' ? tileResolution : 'Baglaniyor...'}
                </span>
                {tileFps !== '-' && (
                  <>
                    <span className="text-zinc-500">•</span>
                    <span
                      className={
                        tileNumericFps !== null && tileNumericFps >= 45
                          ? 'font-semibold text-emerald-200'
                          : 'text-zinc-300'
                      }
                    >
                      {tileFps}
                    </span>
                  </>
                )}
              </>
            ) : (
              <span className="text-zinc-400">• Web Yayini</span>
            )}
          </div>
        )}
        {isTileFullscreen && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              void handleToggleTileFullscreen();
            }}
            onDoubleClick={(event) => event.stopPropagation()}
            className="absolute right-3 top-3 z-20 rounded-lg border border-white/15 bg-zinc-950/75 px-2.5 py-1 text-xs text-white/90 transition hover:bg-zinc-900"
          >
            ✕ Tam Ekrandan Cik
          </button>
        )}
        {!source || !activeUrl ? (
          <div className="flex h-full items-center justify-center text-xs text-zinc-500">
            Kaynak secin
          </div>
        ) : playbackMode === 'video' ? (
          <video ref={videoRef} className="h-full w-full" controls playsInline autoPlay />
        ) : (
          <iframe
            key={`tile-iframe-${source.id}-${safeVariantIndex}-${effectiveReloadKey}`}
            title={`Coklu Yayin ${slotIndex + 1}`}
            src={activeUrl}
            className="h-full w-full"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            onLoad={() => {
              triedVariantsRef.current = new Set([safeVariantIndex]);
              setTileState('ready');
            }}
            onError={() => tryAdvanceBackupOrFail()}
          />
        )}
      </div>
    </article>
  );
}
