import { useCallback, useEffect, useRef, useState } from 'react';
import type { StreamSource } from '../types/stream';
import {
  exitVideoPipIfActive,
  isPipSupported,
  isVideoInPip,
  toggleVideoPip,
} from '../utils/pipHelpers';
import { getSourceVariantShortLabel, isDirectMediaUrl } from '../utils/streamHelpers';
import {
  attachStreamToVideo,
  EMPTY_QUALITY_STATE,
  type AttachedStreamController,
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
  compact: boolean;
};

export function MultiViewPlayerTile({
  slotIndex,
  sourceId,
  sources,
  onSourceChange,
  allowAudio,
  onSelectAudio,
  reloadSignal,
  compact,
}: MultiViewPlayerTileProps) {
  const source = sources.find((item) => item.id === sourceId) ?? null;
  const urlList = source ? (source.urls && source.urls.length > 0 ? source.urls : [source.url]) : [];
  const [variantIndex, setVariantIndex] = useState(0);
  const triedVariantsRef = useRef<Set<number>>(new Set([0]));

  const safeVariantIndex = variantIndex < urlList.length ? variantIndex : 0;
  const activeUrl = urlList[safeVariantIndex] ?? '';
  const playbackMode = activeUrl && isDirectMediaUrl(activeUrl) ? 'video' : 'iframe';

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controllerRef = useRef<AttachedStreamController | null>(null);
  const allowAudioRef = useRef(allowAudio);
  const [tileState, setTileState] = useState<
    'idle' | 'loading' | 'reconnecting' | 'ready' | 'failed'
  >('idle');
  const [reconnectBadge, setReconnectBadge] = useState('');
  const [localReloadCount, setLocalReloadCount] = useState(0);
  const [isTilePipActive, setIsTilePipActive] = useState(false);
  const [qualityState, setQualityState] = useState<QualityStateSnapshot>(EMPTY_QUALITY_STATE);

  const effectiveReloadKey = reloadSignal + localReloadCount;
  const canUsePip = playbackMode === 'video' && isPipSupported(videoRef.current);

  useEffect(() => {
    setVariantIndex(0);
    triedVariantsRef.current = new Set([0]);
  }, [source?.id]);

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
      return;
    }

    setTileState('loading');
    setReconnectBadge('');
    setQualityState(EMPTY_QUALITY_STATE);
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

  useEffect(() => {
    if (!source || !activeUrl || playbackMode !== 'iframe') {
      return;
    }
    setReconnectBadge('');
    setQualityState(EMPTY_QUALITY_STATE);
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

  function handleTileVariantChange(nextIdx: number) {
    triedVariantsRef.current = new Set([nextIdx]);
    setVariantIndex(nextIdx);
  }

  function handleTileQualityChange(rawValue: string) {
    const parsed: QualitySelectionValue =
      rawValue === 'auto' || rawValue === 'highest' ? rawValue : Number(rawValue);
    controllerRef.current?.setQualitySelection(parsed);
  }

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
        className={`w-full overflow-hidden rounded bg-black ${
          compact ? 'min-h-0 flex-1' : 'aspect-video'
        }`}
      >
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
