import { FormEvent, useState } from 'react';
import type {
  CastInstantUrlsParams,
  TvRemoteCommandType,
  TvRemoteReceiverInfo,
} from '../hooks/useTvRemoteCast';
import type { StorageMode, StreamSource } from '../types/stream';
import {
  clearRecentInstantLinks,
  extractInstantUrls,
  isEphemeralSourceId,
  loadRecentInstantLinks,
  saveRecentInstantLink,
  type RecentInstantLinkItem,
} from '../utils/instantLinkHelpers';
import {
  getPlayerModeOverride,
  getSourceVariantLabel,
  isMixedContentUrl,
  type PlayerModeOverride,
} from '../utils/streamHelpers';

type TvRemoteControlPanelProps = {
  storageMode: StorageMode;
  isTvMode: boolean;
  isTvReceiver: boolean;
  onToggleTvReceiver: () => void;
  thisDeviceName: string;
  remoteReceivers: TvRemoteReceiverInfo[];
  selectedTargetId: string;
  onSelectTargetId: (targetId: string) => void;
  activeTargetReceiver: TvRemoteReceiverInfo | null;
  castStatusNotice: string;
  localActiveSource: StreamSource | null;
  localActiveVariantIndex: number;
  onCastSourceToTv: (sourceId: string, sourceName: string, variantIndex?: number) => void;
  onCastInstantUrlsToTv: (params: CastInstantUrlsParams) => boolean;
  onPlayInstantUrlsLocally: (params: {
    urls: string[];
    title?: string;
    playerMode?: PlayerModeOverride;
  }) => void;
  onSendTvCommand: (
    type: Exclude<TvRemoteCommandType, 'open_source' | 'open_instant_url'>,
  ) => void;
};

export function TvRemoteControlPanel({
  storageMode,
  isTvMode,
  isTvReceiver,
  onToggleTvReceiver,
  thisDeviceName,
  remoteReceivers,
  selectedTargetId,
  onSelectTargetId,
  activeTargetReceiver,
  castStatusNotice,
  localActiveSource,
  localActiveVariantIndex,
  onCastSourceToTv,
  onCastInstantUrlsToTv,
  onPlayInstantUrlsLocally,
  onSendTvCommand,
}: TvRemoteControlPanelProps) {
  const hasRemoteTv = remoteReceivers.length > 0;
  const [isControllerExpanded, setIsControllerExpanded] = useState(true);
  const [isInstantOpen, setIsInstantOpen] = useState<boolean>(() => hasRemoteTv && !isTvMode);
  const [instantRawUrl, setInstantRawUrl] = useState('');
  const [instantTitle, setInstantTitle] = useState('');
  const [instantPlayerMode, setInstantPlayerMode] = useState<PlayerModeOverride>('auto');
  const [instantFeedback, setInstantFeedback] = useState('');
  const [recentInstantLinks, setRecentInstantLinks] = useState<RecentInstantLinkItem[]>(() =>
    loadRecentInstantLinks(),
  );

  const detectedPreviewUrls = extractInstantUrls(instantRawUrl);
  const hasMixedContentWarning =
    detectedPreviewUrls.length > 0 && isMixedContentUrl(detectedPreviewUrls[0]);

  async function handlePasteFromClipboard() {
    setInstantFeedback('');
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
      setInstantFeedback('Tarayici pano erisimine izin vermedi; kutuya basili tutup yapistirin.');
      return;
    }

    try {
      const clipText = await navigator.clipboard.readText();
      if (!clipText.trim()) {
        setInstantFeedback('Panoda kopyalanmis metin veya link bulunamadi.');
        return;
      }
      const urls = extractInstantUrls(clipText);
      if (urls.length > 0) {
        setInstantRawUrl(urls.join('\n'));
        setInstantFeedback(
          urls.length > 1
            ? `Panodan ${urls.length} link ayiklandi (1 Ana + ${urls.length - 1} Yedek).`
            : 'Link panodan yapistirildi.',
        );
      } else {
        setInstantRawUrl(clipText.trim());
        setInstantFeedback('Metin yapistirildi ancak gecerli bir URL algilanamadi.');
      }
    } catch {
      setInstantFeedback('Pano izni reddedildi; link kutusuna basili tutup Yapistir secin.');
    }
  }

  function handleLaunchInstant(target: 'tv' | 'local') {
    setInstantFeedback('');
    const urls = extractInstantUrls(instantRawUrl);
    if (urls.length === 0) {
      setInstantFeedback('Lutfen gecerli bir yayin veya web linki yapistirin (https://...).');
      return;
    }

    if (target === 'tv') {
      const sent = onCastInstantUrlsToTv({
        urls,
        title: instantTitle,
        playerMode: instantPlayerMode,
        variantIndex: 0,
      });
      if (!sent) return;
    } else {
      onPlayInstantUrlsLocally({
        urls,
        title: instantTitle,
        playerMode: instantPlayerMode,
      });
      setInstantFeedback('⚡ Anlik link bu cihazda baslatildi (listeye kaydedilmedi).');
    }

    const updatedRecents = saveRecentInstantLink({
      urls,
      title: instantTitle,
      playerMode: instantPlayerMode,
    });
    setRecentInstantLinks(updatedRecents);
    setInstantRawUrl('');
    setInstantTitle('');
  }

  function handleInstantFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    handleLaunchInstant(hasRemoteTv ? 'tv' : 'local');
  }

  function handleQuickReplayRecent(item: RecentInstantLinkItem, target: 'tv' | 'local') {
    setInstantFeedback('');
    if (target === 'tv') {
      onCastInstantUrlsToTv({
        urls: item.urls,
        title: item.title,
        playerMode: item.playerMode,
        variantIndex: 0,
      });
    } else {
      onPlayInstantUrlsLocally({
        urls: item.urls,
        title: item.title,
        playerMode: item.playerMode,
      });
    }
    const updatedRecents = saveRecentInstantLink({
      urls: item.urls,
      title: item.title,
      playerMode: item.playerMode,
    });
    setRecentInstantLinks(updatedRecents);
  }

  function handleCastCurrentSelectionToTv() {
    if (!localActiveSource?.enabled) return;

    if (isEphemeralSourceId(localActiveSource.id)) {
      const urls =
        localActiveSource.urls && localActiveSource.urls.length > 0
          ? localActiveSource.urls
          : [localActiveSource.url];
      onCastInstantUrlsToTv({
        urls,
        title: localActiveSource.name,
        playerMode: getPlayerModeOverride(localActiveSource.url),
        variantIndex: localActiveVariantIndex,
      });
      return;
    }

    onCastSourceToTv(localActiveSource.id, localActiveSource.name, localActiveVariantIndex);
  }

  const instantDrawerJsx = (
    <form
      onSubmit={handleInstantFormSubmit}
      className="space-y-2 rounded-lg border border-amber-500/35 bg-black/85 p-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="text-xs font-semibold text-amber-200">
          ⚡ Kaydetmeden Anlik Link Oynat
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handlePasteFromClipboard()}
            className="rounded border border-cyan-500/50 bg-cyan-500/10 px-2 py-0.5 text-[11px] font-medium text-cyan-200 transition hover:border-cyan-400 hover:bg-cyan-500/20"
            title="Panodaki linki veya mesaji yapistirip URL'yi otomatik ayiklar"
          >
            📋 Yapistir
          </button>
          {instantRawUrl && (
            <button
              type="button"
              onClick={() => {
                setInstantRawUrl('');
                setInstantFeedback('');
              }}
              className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-400 hover:border-zinc-500 hover:text-zinc-200"
            >
              Temizle
            </button>
          )}
        </div>
      </div>

      <textarea
        rows={2}
        value={instantRawUrl}
        onChange={(event) => {
          setInstantRawUrl(event.target.value);
          if (instantFeedback) setInstantFeedback('');
        }}
        placeholder="Linki buraya yapistirin (.m3u8, .ts, IPTV veya web sayfasi — alt alta yedek link de yapistirabilirsiniz)"
        className="w-full resize-y rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none transition focus:border-amber-400"
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <input
          type="text"
          value={instantTitle}
          onChange={(event) => setInstantTitle(event.target.value)}
          placeholder="Baslik (opsiyonel, orn: Derbi HD)"
          className="min-w-[140px] flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-100 outline-none transition focus:border-amber-400"
        />
        <select
          value={instantPlayerMode}
          onChange={(event) => setInstantPlayerMode(event.target.value as PlayerModeOverride)}
          className="rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-200"
          title="Oynatici modu (Otomatik algilar; uzantisiz ozel linklerde Video veya Web Iframe secebilirsiniz)"
        >
          <option value="auto">Mod: Otomatik</option>
          <option value="video">Video (HLS / .ts)</option>
          <option value="iframe">Web Iframe</option>
        </select>
      </div>

      {hasMixedContentWarning && (
        <p className="text-[11px] text-amber-300/90">
          Ipucu: Sifresiz http:// ve :8008 portlu yayinlar dahili HTTPS koprusuyle otomatik acilir.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        {hasRemoteTv && (
          <button
            type="submit"
            className="flex-1 rounded-md bg-amber-400 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-300 active:scale-[0.99]"
          >
            📺 TV&apos;de Oynat (Kaydetmeden)
          </button>
        )}
        <button
          type={hasRemoteTv ? 'button' : 'submit'}
          onClick={hasRemoteTv ? () => handleLaunchInstant('local') : undefined}
          className={`rounded-md border px-3 py-2 text-xs font-semibold transition active:scale-[0.99] ${
            hasRemoteTv
              ? 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-cyan-400 hover:text-cyan-200'
              : 'w-full border-amber-400/70 bg-amber-400 text-zinc-950 hover:bg-amber-300'
          }`}
          title="Kanal listesine eklemeden sadece bu cihazin oynaticisinda ac"
        >
          ▶ Bu Cihazda Oynat
        </button>
      </div>

      {instantFeedback && <p className="text-[11px] text-cyan-300">{instantFeedback}</p>}

      {recentInstantLinks.length > 0 && (
        <div className="space-y-1 border-t border-zinc-800/80 pt-2">
          <div className="flex items-center justify-between text-[10px] text-zinc-400">
            <span>Son Anlik Linkler (Sadece bu cihazda):</span>
            <button
              type="button"
              onClick={() => {
                clearRecentInstantLinks();
                setRecentInstantLinks([]);
              }}
              className="underline decoration-zinc-700 hover:text-zinc-200"
            >
              Gecmisi Temizle
            </button>
          </div>
          <div className="space-y-1">
            {recentInstantLinks.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-1.5 rounded border border-zinc-800/90 bg-zinc-950/80 px-2 py-1 text-[11px]"
              >
                <span className="min-w-0 flex-1 truncate text-zinc-300" title={item.urls[0]}>
                  {item.title}
                  {item.urls.length > 1 ? ` (+${item.urls.length - 1})` : ''}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  {hasRemoteTv && (
                    <button
                      type="button"
                      onClick={() => handleQuickReplayRecent(item, 'tv')}
                      className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/30"
                    >
                      📺 TV
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleQuickReplayRecent(item, 'local')}
                    className="rounded border border-zinc-700 px-2 py-0.5 text-[10px] text-zinc-300 hover:border-cyan-400 hover:text-cyan-200"
                  >
                    ▶ Ac
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </form>
  );

  // 1. Eger uzakta bagli baska bir TV ekrani yoksa: Kompakt durum cubugu + Anlik Link Oynat cekmecesi
  if (!hasRemoteTv) {
    return (
      <div
        className={`space-y-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
          isTvReceiver
            ? 'border-emerald-500/40 bg-emerald-500/5 text-emerald-200'
            : 'border-zinc-800 bg-zinc-900/60 text-zinc-400'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            {storageMode !== 'cloud' ? (
              <p className="truncate text-zinc-300">
                ⚡ Kanal listesine kaydetmeden tek seferlik link oynatabilirsiniz
              </p>
            ) : isTvReceiver ? (
              <p className="truncate font-medium text-emerald-200">
                📺 TV Alicisi Aktif ({thisDeviceName}) — Telefondan &quot;TV&apos;de Ac&quot; hazir
              </p>
            ) : (
              <p className="truncate">
                📱 Cep Kumandasi: Acik TV bekleniyor (TV&apos;de ayni hesapla paneli acin)
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsInstantOpen((prev) => !prev)}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                isInstantOpen
                  ? 'border-amber-400 bg-amber-400/15 text-amber-200'
                  : 'border-amber-500/50 bg-amber-500/10 text-amber-200 hover:border-amber-400'
              }`}
              title="Listeyi kirletmeden tek seferlik canli yayin veya film linki ac"
            >
              {isInstantOpen ? '⚡ Anlik Linki Kapat' : '⚡ Anlik Link Oynat'}
            </button>

            {storageMode === 'cloud' && (
              <button
                type="button"
                onClick={onToggleTvReceiver}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                  isTvReceiver
                    ? 'border-zinc-700 bg-black/60 text-zinc-300 hover:border-zinc-500'
                    : 'border-cyan-500/50 bg-cyan-500/10 text-cyan-200 hover:border-cyan-400'
                }`}
                title={
                  isTvReceiver
                    ? 'Bu ekranin uzaktan komut almasini kapat'
                    : 'Test etmek veya PC ekranini uzaktan yonetmek icin bu cihazi TV Alicisi yap'
                }
              >
                {isTvReceiver ? 'Aliciyi Kapat' : '📺 TV Alicisi Yap'}
              </button>
            )}
          </div>
        </div>

        {isInstantOpen && instantDrawerJsx}

        {castStatusNotice && (
          <p className="rounded-md border border-emerald-500/40 bg-black/80 px-2.5 py-1 text-xs font-medium text-emerald-300">
            {castStatusNotice}
          </p>
        )}
      </div>
    );
  }

  // 2. Hesapta en az 1 aktif TV ekrani varsa: Tam Cep Kumandasi + TV'de Kaydetmeden Anlik Link Oynat
  const tvNowPlaying = activeTargetReceiver?.activeSourceName || 'Secilmedi';
  const tvVariantLabel =
    activeTargetReceiver && activeTargetReceiver.activeVariantCount > 1
      ? ` (${getSourceVariantLabel(activeTargetReceiver.activeVariantIndex)})`
      : '';
  const isTvPlayingInstant = Boolean(activeTargetReceiver?.isEphemeralStream);

  return (
    <div className="space-y-2.5 rounded-xl border border-emerald-500/40 bg-emerald-950/15 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setIsControllerExpanded((prev) => !prev)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-400" />
          <span className="truncate text-xs font-semibold text-emerald-200">
            📺 TV Kumandasi ({activeTargetReceiver?.deviceName ?? 'TV Bagli'})
          </span>
          {activeTargetReceiver?.isOledStageMode && (
            <span className="shrink-0 rounded border border-amber-400/50 bg-amber-400/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">
              OLED Sahne
            </span>
          )}
        </button>

        <div className="flex items-center gap-1.5">
          {remoteReceivers.length > 1 && (
            <select
              value={selectedTargetId}
              onChange={(event) => onSelectTargetId(event.target.value)}
              className="rounded border border-emerald-500/40 bg-black px-2 py-0.5 text-[11px] text-emerald-100"
              title="Hangi TV ekranina komut gonderilecegini secin"
            >
              <option value="all">Tum Ekranlar ({remoteReceivers.length})</option>
              {remoteReceivers.map((rcv) => (
                <option key={rcv.deviceId} value={rcv.deviceId}>
                  {rcv.deviceName}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => setIsInstantOpen((prev) => !prev)}
            className={`rounded border px-2 py-0.5 text-[11px] font-semibold transition ${
              isInstantOpen
                ? 'border-amber-400 bg-amber-400/20 text-amber-100'
                : 'border-amber-500/50 bg-amber-500/10 text-amber-200 hover:border-amber-400'
            }`}
          >
            ⚡ Anlik Link
          </button>

          <button
            type="button"
            onClick={() => setIsControllerExpanded((prev) => !prev)}
            className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-zinc-500"
          >
            {isControllerExpanded ? 'Kucult' : 'Kumanda'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/90 bg-black/70 px-2.5 py-1.5 text-xs">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-zinc-300">
            TV&apos;de Acik:{' '}
            <strong className="font-semibold text-white">
              {tvNowPlaying}
              {tvVariantLabel}
            </strong>
          </span>
          {activeTargetReceiver?.isLiveStream && (
            activeTargetReceiver.isBehindLive ? (
              <span className="shrink-0 animate-pulse rounded border border-amber-400/70 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                ⏪ Geride
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-1 rounded border border-red-500/50 bg-red-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-red-200">
                <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                CANLI
              </span>
            )
          )}
          {isTvPlayingInstant && (
            <span className="shrink-0 rounded border border-amber-400/50 bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
              ⚡ Anlik
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isTvPlayingInstant && (
            <button
              type="button"
              onClick={() => onSendTvCommand('exit_ephemeral')}
              className="rounded-md border border-amber-400/60 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-200 transition hover:border-amber-300"
              title="TV'deki anlik linki kapatip onceki kayitli kanala don"
            >
              ↩ Kanala Don
            </button>
          )}
          {localActiveSource?.enabled && (
            <button
              type="button"
              onClick={handleCastCurrentSelectionToTv}
              className="rounded-md bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 transition hover:bg-emerald-400"
              title="Su an bu cihazda secili olan yayini TV ekraninda ac"
            >
              📺 Seciliyi TV&apos;de Ac
            </button>
          )}
        </div>
      </div>

      {isInstantOpen && instantDrawerJsx}

      {isControllerExpanded && (
        <div className="space-y-2 pt-0.5">
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => onSendTvCommand('prev_channel')}
              className="rounded-md border border-zinc-700 bg-black/80 px-2 py-2 text-xs font-medium text-zinc-200 transition hover:border-cyan-400 hover:text-cyan-200 active:scale-[0.98]"
            >
              ⏮ Onceki
            </button>
            <button
              type="button"
              onClick={() => onSendTvCommand('zap')}
              className="rounded-md border border-zinc-700 bg-black/80 px-2 py-2 text-xs font-medium text-amber-200 transition hover:border-amber-400 active:scale-[0.98]"
              title="TV'de bir onceki izlenen kanala don (Zap)"
            >
              ↩ Zap
            </button>
            <button
              type="button"
              onClick={() => onSendTvCommand('next_channel')}
              className="rounded-md border border-zinc-700 bg-black/80 px-2 py-2 text-xs font-medium text-zinc-200 transition hover:border-cyan-400 hover:text-cyan-200 active:scale-[0.98]"
            >
              Sonraki ⏭
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
            <button
              type="button"
              onClick={() => onSendTvCommand('seek_live')}
              className={`col-span-2 rounded-md border px-2 py-1.5 text-xs font-semibold transition active:scale-[0.98] sm:col-span-1 ${
                activeTargetReceiver?.isBehindLive
                  ? 'border-amber-300 bg-amber-400 text-zinc-950 hover:bg-amber-300'
                  : 'border-red-500/50 bg-red-500/15 text-red-100 hover:border-red-400 hover:bg-red-500/25'
              }`}
              title="TV'deki canli yayin geriye dustuyse en uç canli saniyeye sicratir"
            >
              {activeTargetReceiver?.isBehindLive ? '⏪ Canliya Sar' : '🔴 Canliya Sar'}
            </button>
            <button
              type="button"
              onClick={() => onSendTvCommand('reload')}
              className="rounded-md border border-cyan-500/40 bg-cyan-500/10 px-2 py-1.5 text-xs font-medium text-cyan-200 transition hover:border-cyan-400 active:scale-[0.98]"
            >
              ↻ TV Yenile
            </button>
            <button
              type="button"
              onClick={() => onSendTvCommand('cycle_variant')}
              className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-xs font-medium text-amber-200 transition hover:border-amber-400 active:scale-[0.98]"
            >
              🔀 Yedek Link
            </button>
            <button
              type="button"
              onClick={() => onSendTvCommand('toggle_mute')}
              className="rounded-md border border-zinc-700 bg-black/80 px-2 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 active:scale-[0.98]"
            >
              🔇 Ses Ac/Kapat
            </button>
            <button
              type="button"
              onClick={() => onSendTvCommand('toggle_oled_stage')}
              className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1.5 text-xs font-medium text-emerald-200 transition hover:border-emerald-400 active:scale-[0.98]"
            >
              ✨ OLED Sahne
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-zinc-400">
            <span>&quot;📺 TV&apos;de Oynat&quot; listeye kaydetmez ve telefonun pilini harcamaz.</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSendTvCommand('toggle_auto_catchup')}
                className="underline decoration-zinc-600 hover:text-emerald-200"
                title="TV'de otomatik gecikme yakalayiciyi (1.04x) ac/kapat"
              >
                Oto Yakala: {activeTargetReceiver?.autoCatchUpEnabled === false ? 'Kapali' : 'Acik'}
              </button>
              <span>•</span>
              <button
                type="button"
                onClick={() => onSendTvCommand('toggle_left_panel')}
                className="underline decoration-zinc-600 hover:text-zinc-200"
              >
                TV Listesini Ac/Kapat
              </button>
              <span>•</span>
              <button
                type="button"
                onClick={onToggleTvReceiver}
                className="underline decoration-zinc-600 hover:text-zinc-200"
              >
                {isTvReceiver ? 'Bu Ekran: Alici Acik' : 'Bu Ekrani da Alici Yap'}
              </button>
            </div>
          </div>
        </div>
      )}

      {castStatusNotice && (
        <p className="rounded-md border border-emerald-500/40 bg-black/80 px-2.5 py-1 text-xs font-medium text-emerald-300">
          {castStatusNotice}
        </p>
      )}
    </div>
  );
}
