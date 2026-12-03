import { RefObject, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import type {
  LeftPanelMode,
  MultiViewMode,
  PlayerState,
  StreamSource,
  TvFocusArea,
  TvPlayerControl,
} from '../types/stream';
import { formatResolution, isHlsUrl, readDecodedFrameCount } from '../utils/streamHelpers';
import { MultiViewPlayerTile } from './MultiViewPlayerTile';

type PlayerSectionProps = {
  activeSource: StreamSource | null;
  playbackMode: 'iframe' | 'video';
  iframeKey: number;
  canViewContent: boolean;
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
  onPreviousSource: () => void;
  onNextSource: () => void;
  onToggleFullscreen: () => void;
  onOpenActiveSourceInNewTab: () => void;
  playerState: PlayerState;
  playerMessage: string;
  onStatusChange: (state: PlayerState, message: string) => void;
  onPlaybackReadyResetCycle: (sourceId: string) => void;
  playerContainerRef: RefObject<HTMLDivElement | null>;
  videoRef: RefObject<HTMLVideoElement | null>;
  iframeRef: RefObject<HTMLIFrameElement | null>;
};

export function PlayerSection({
  activeSource,
  playbackMode,
  iframeKey,
  canViewContent,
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
  onPreviousSource,
  onNextSource,
  onToggleFullscreen,
  onOpenActiveSourceInNewTab,
  playerState,
  playerMessage,
  onStatusChange,
  onPlaybackReadyResetCycle,
  playerContainerRef,
  videoRef,
  iframeRef,
}: PlayerSectionProps) {
  const [videoResolution, setVideoResolution] = useState('-');
  const [videoFps, setVideoFps] = useState('-');
  const hlsRef = useRef<Hls | null>(null);
  const autoPlayAttemptKeyRef = useRef('');

  const isMultiView = multiViewMode !== 'single';

  useEffect(() => {
    autoPlayAttemptKeyRef.current = '';
  }, [activeSource?.id, activeSource?.url]);

  useEffect(() => {
    return () => {
      hlsRef.current?.destroy();
      hlsRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (isMultiView || !activeSource || !canViewContent || !activeSource.enabled || playbackMode !== 'video') {
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    hlsRef.current?.destroy();
    hlsRef.current = null;
    video.pause();
    video.removeAttribute('src');
    video.load();

    let localHls: Hls | null = null;

    if (isHlsUrl(activeSource.url)) {
      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = activeSource.url;
        video.load();
        return () => {
          video.pause();
          video.removeAttribute('src');
          video.load();
        };
      }

      if (Hls.isSupported()) {
        const hls = new Hls({ enableWorker: true, lowLatencyMode: true });
        localHls = hls;
        hlsRef.current = hls;
        hls.loadSource(activeSource.url);
        hls.attachMedia(video);
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;
          onStatusChange('failed', 'HLS oynatici bu yayini acamadi. Sonraki kaynagi deneyin.');
        });
        return () => {
          localHls?.destroy();
          if (hlsRef.current === localHls) {
            hlsRef.current = null;
          }
          video.pause();
          video.removeAttribute('src');
          video.load();
        };
      }

      onStatusChange('failed', 'Tarayici HLS destegi vermiyor. M3U8 icin farkli tarayici deneyin.');
      return () => {
        video.pause();
        video.removeAttribute('src');
        video.load();
      };
    }

    video.src = activeSource.url;
    video.load();

    return () => {
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [activeSource, canViewContent, playbackMode, isMultiView, videoRef, onStatusChange]);

  useEffect(() => {
    if (isMultiView || !activeSource) {
      setVideoResolution('-');
      setVideoFps('-');
      return;
    }

    if (playbackMode !== 'video') {
      hlsRef.current?.destroy();
      hlsRef.current = null;
      setVideoResolution('Iframe kaynagi');
      setVideoFps('Olcum yok');
      const video = videoRef.current;
      if (video) {
        video.pause();
        video.removeAttribute('src');
        video.load();
      }
      return;
    }

    if (!canViewContent || !activeSource.enabled) {
      setVideoResolution('-');
      setVideoFps('-');
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    let rafId = 0;
    let lastFrameCount = readDecodedFrameCount(video);
    let lastFrameTimestamp = performance.now();
    let lastUiUpdate = performance.now();

    const updateResolution = () => {
      setVideoResolution(formatResolution(video.videoWidth, video.videoHeight));
    };

    const tick = (now: number) => {
      const currentFrames = readDecodedFrameCount(video);

      if (currentFrames !== null && lastFrameCount !== null) {
        const elapsed = now - lastFrameTimestamp;
        if (elapsed >= 1000) {
          const deltaFrames = currentFrames - lastFrameCount;
          const fps = deltaFrames / (elapsed / 1000);
          setVideoFps(Number.isFinite(fps) && fps >= 0 ? `${fps.toFixed(1)} FPS` : '-');
          lastFrameCount = currentFrames;
          lastFrameTimestamp = now;
          lastUiUpdate = now;
        }
      } else if (now - lastUiUpdate >= 1500) {
        setVideoFps('Tarayici olcemiyor');
        lastUiUpdate = now;
      }

      rafId = window.requestAnimationFrame(tick);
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

    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('resize', onLoadedMetadata);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('pause', onEndedOrPause);
    video.addEventListener('ended', onEndedOrPause);

    updateResolution();
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('resize', onLoadedMetadata);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('pause', onEndedOrPause);
      video.removeEventListener('ended', onEndedOrPause);
    };
  }, [playbackMode, activeSource, canViewContent, isMultiView, videoRef]);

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

    const attemptKey = `${activeSource.id}:${activeSource.url}`;
    if (autoPlayAttemptKeyRef.current === attemptKey && !video.paused) {
      onStatusChange('ready', 'Yayin aktif.');
      return;
    }

    autoPlayAttemptKeyRef.current = attemptKey;

    const tryAutoPlay = async () => {
      try {
        video.muted = false;
        await video.play();
        onStatusChange(
          'ready',
          'Yayin otomatik baslatildi. Takilma olursa sonraki kaynagi deneyin.',
        );
        onPlaybackReadyResetCycle(activeSource.id);
        return;
      } catch {
        try {
          video.muted = true;
          await video.play();
          onStatusChange(
            'ready',
            'Tarayici sesli autoplayi engelledi. Yayin sessiz baslatildi; sesi playerdan acabilirsiniz.',
          );
          onPlaybackReadyResetCycle(activeSource.id);
          return;
        } catch {
          onStatusChange(
            'failed',
            'Tarayici otomatik oynatmayi engelledi. Oynat tusuna basin veya baska kaynak deneyin.',
          );
        }
      }
    };

    void tryAutoPlay();
  }

  function onVideoError() {
    onStatusChange(
      'failed',
      'Bu medya baglantisi oynatilmadi. Linki veya codec destegini kontrol edin.',
    );
  }

  return (
    <section className="space-y-5 lg:sticky lg:top-0 lg:h-full lg:self-start">
      <div className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/70 lg:flex lg:h-full lg:min-h-0 lg:flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b border-zinc-800 px-4 py-3">
          <p className="text-sm text-zinc-300">
            Aktif Kaynak:{' '}
            <span className="font-medium text-white">{activeSource?.name ?? 'Secilmedi'}</span>
          </p>
          <p className="text-xs text-zinc-500">
            Mod: {playbackMode === 'video' ? 'Dahili Oynatici' : 'Iframe'}
          </p>
          <p className="text-xs text-zinc-500">Cozunurluk: {videoResolution}</p>
          <p className="text-xs text-zinc-500">FPS: {videoFps}</p>

          <div className="ml-auto flex flex-wrap items-center gap-2">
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
                    className={`rounded-md border border-zinc-700 px-3 py-2 text-sm font-medium text-zinc-200 transition hover:border-zinc-500 ${
                      isTvFocused ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-zinc-900' : ''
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
                    className={`rounded-md border border-zinc-700 px-3 py-2 text-sm font-medium text-zinc-200 transition hover:border-zinc-500 ${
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
                    className={`rounded-md bg-cyan-500 px-3 py-2 text-sm font-medium text-zinc-950 transition hover:bg-cyan-400 ${
                      isTvFocused ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-zinc-900' : ''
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
                  className={`rounded-md border border-zinc-700 px-3 py-2 text-sm font-medium text-zinc-200 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-60 ${
                    isTvFocused ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-zinc-900' : ''
                  }`}
                >
                  {control.label}
                </button>
              );
            })}

            {isAdmin && (
              <button
                type="button"
                onClick={onToggleAutoOpenInNewTabOnFail}
                className="rounded-md border border-zinc-700 px-3 py-2 text-sm font-medium text-zinc-200 transition hover:border-zinc-500"
              >
                Acilmazsa Yeni Sekme: {autoOpenInNewTabOnFail ? 'Acik' : 'Kapali'}
              </button>
            )}

            {!isMultiView && (
              <button
                type="button"
                onClick={onOpenActiveSourceInNewTab}
                disabled={!activeSource}
                className="rounded-md border border-zinc-700 px-3 py-2 text-sm font-medium text-zinc-200 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Yeni Sekmede Ac
              </button>
            )}
          </div>
        </div>

        <div
          ref={playerContainerRef}
          className={
            isMultiView
              ? 'w-full bg-black p-3 lg:flex-1 lg:min-h-0 lg:overflow-y-auto'
              : 'aspect-video w-full bg-black'
          }
        >
          {!canViewContent ? (
            <div className="flex h-full items-center justify-center px-4 text-center text-sm text-zinc-400">
              Yayinlari gormek icin izinli e-posta ile giris yapmalisin.
            </div>
          ) : isMultiView ? (
            <div
              className={`grid gap-3 ${
                multiViewMode === 'quad'
                  ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-2 lg:auto-rows-[minmax(230px,1fr)]'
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
                  allowAudio={slotIndex === 0}
                  compact={multiViewMode === 'quad'}
                />
              ))}
            </div>
          ) : activeSource?.enabled ? (
            playbackMode === 'video' ? (
              <video
                key={`${activeSource.id}-${activeSource.url}`}
                ref={videoRef}
                className="h-full w-full"
                controls
                autoPlay
                playsInline
                onCanPlay={onVideoCanPlay}
                onError={onVideoError}
              />
            ) : (
              <iframe
                key={iframeKey}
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
          <div className="border-t border-zinc-800 bg-zinc-950/70 px-4 py-3">
            <p className="text-xs text-zinc-300">
              Bu kaynak iframe icinde engellenmis olabilir. Dogrudan kaynak sayfasini yeni sekmede
              acabilirsin.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onOpenActiveSourceInNewTab}
                className="rounded-md bg-zinc-100 px-3 py-2 text-xs font-medium text-zinc-900 transition hover:bg-white"
              >
                Kaynagi Yeni Sekmede Ac
              </button>
              <button
                type="button"
                onClick={onPreviousSource}
                className="rounded-md border border-zinc-700 px-3 py-2 text-xs text-zinc-200 hover:border-zinc-500"
              >
                Onceki Kaynaga Gec
              </button>
              <button
                type="button"
                onClick={onNextSource}
                className="rounded-md border border-zinc-700 px-3 py-2 text-xs text-zinc-200 hover:border-zinc-500"
              >
                Sonraki Kaynaga Gec
              </button>
            </div>
          </div>
        )}

        {!isMultiView && (
          <div className="border-t border-zinc-800 px-4 py-3">
            <p
              className={`text-sm ${
                playerState === 'failed'
                  ? 'text-red-300'
                  : playerState === 'ready'
                  ? 'text-emerald-300'
                  : 'text-zinc-300'
              }`}
            >
              {playerMessage}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
