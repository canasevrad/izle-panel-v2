import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import type { StreamSource } from '../types/stream';
import { isDirectMediaUrl, isHlsUrl } from '../utils/streamHelpers';

type MultiViewPlayerTileProps = {
  slotIndex: number;
  sourceId: string;
  sources: StreamSource[];
  onSourceChange: (slotIndex: number, sourceId: string) => void;
  allowAudio: boolean;
  compact: boolean;
};

export function MultiViewPlayerTile({
  slotIndex,
  sourceId,
  sources,
  onSourceChange,
  allowAudio,
  compact,
}: MultiViewPlayerTileProps) {
  const source = sources.find((item) => item.id === sourceId) ?? null;
  const playbackMode = source && isDirectMediaUrl(source.url) ? 'video' : 'iframe';
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [tileState, setTileState] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle');

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !source || playbackMode !== 'video') return;

    setTileState('loading');

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    video.pause();
    video.removeAttribute('src');
    video.load();

    const startPlayback = async () => {
      video.muted = !allowAudio;
      try {
        await video.play();
        setTileState('ready');
      } catch {
        setTileState('ready');
      }
    };

    if (isHlsUrl(source.url)) {
      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = source.url;
      } else if (Hls.isSupported()) {
        const hls = new Hls();
        hlsRef.current = hls;
        hls.loadSource(source.url);
        hls.attachMedia(video);
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (data.fatal) {
            setTileState('failed');
          }
        });
      } else {
        setTileState('failed');
      }
    } else {
      video.src = source.url;
    }

    const onCanPlay = () => {
      void startPlayback();
    };

    const onError = () => {
      setTileState('failed');
    };

    video.addEventListener('canplay', onCanPlay);
    video.addEventListener('error', onError);

    return () => {
      video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('error', onError);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [source, playbackMode, allowAudio]);

  useEffect(() => {
    if (!source || playbackMode !== 'iframe') {
      return;
    }
    setTileState('loading');
  }, [source, playbackMode]);

  return (
    <article
      className={`space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/60 p-2 ${
        compact ? 'flex h-full min-h-0 flex-col p-1.5' : ''
      }`}
    >
      <div className={`flex items-center gap-2 ${compact ? 'gap-1.5' : ''}`}>
        <p className={`font-medium text-zinc-300 ${compact ? 'text-[11px]' : 'text-xs'}`}>
          Pencere {slotIndex + 1}
        </p>
        <span className={`${compact ? 'text-[10px]' : 'text-[11px]'} text-zinc-500`}>
          {tileState === 'failed' ? 'Sorunlu' : tileState === 'ready' ? 'Hazir' : 'Yukleniyor'}
        </span>
        <select
          value={sourceId}
          onChange={(event) => onSourceChange(slotIndex, event.target.value)}
          className={`ml-auto min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-900 text-zinc-100 ${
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
        {!source ? (
          <div className="flex h-full items-center justify-center text-xs text-zinc-500">
            Kaynak secin
          </div>
        ) : playbackMode === 'video' ? (
          <video ref={videoRef} className="h-full w-full" controls playsInline autoPlay />
        ) : (
          <iframe
            title={`Coklu Yayin ${slotIndex + 1}`}
            src={source.url}
            className="h-full w-full"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            onLoad={() => setTileState('ready')}
            onError={() => setTileState('failed')}
          />
        )}
      </div>
    </article>
  );
}
