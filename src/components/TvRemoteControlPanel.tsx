import { useState } from 'react';
import type {
  TvRemoteCommandType,
  TvRemoteReceiverInfo,
} from '../hooks/useTvRemoteCast';
import type { StreamSource } from '../types/stream';
import { getSourceVariantLabel } from '../utils/streamHelpers';

type TvRemoteControlPanelProps = {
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
  onSendTvCommand: (type: Exclude<TvRemoteCommandType, 'open_source'>) => void;
};

export function TvRemoteControlPanel({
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
  onSendTvCommand,
}: TvRemoteControlPanelProps) {
  const [isControllerExpanded, setIsControllerExpanded] = useState(true);
  const hasRemoteTv = remoteReceivers.length > 0;

  // 1. Eger baska bir TV alicisi acik degilse tek satirlik kompakt durum / alici acma cubugu goster
  if (!hasRemoteTv) {
    return (
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
          isTvReceiver
            ? 'border-emerald-500/40 bg-emerald-500/5 text-emerald-200'
            : 'border-zinc-800 bg-zinc-900/60 text-zinc-400'
        }`}
      >
        <div className="min-w-0 flex-1">
          {isTvReceiver ? (
            <p className="truncate font-medium text-emerald-200">
              📺 TV Alicisi Aktif ({thisDeviceName}) — Telefondan &quot;TV&apos;de Ac&quot; hazir
            </p>
          ) : (
            <p className="truncate">
              📱 Cep Kumandasi: Acik TV bekleniyor (TV&apos;de ayni hesapla paneli acin)
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onToggleTvReceiver}
          className={`shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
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
          {isTvReceiver ? 'Aliciyi Kapat' : '📺 Bu Ekrani TV Alicisi Yap'}
        </button>
      </div>
    );
  }

  // 2. Hesapta en az 1 aktif TV ekrani varsa: Telefondan / PC'den TV Kumanda Karti
  const tvNowPlaying = activeTargetReceiver?.activeSourceName || 'Secilmedi';
  const tvVariantLabel =
    activeTargetReceiver && activeTargetReceiver.activeVariantCount > 1
      ? ` (${getSourceVariantLabel(activeTargetReceiver.activeVariantIndex)})`
      : '';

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
            onClick={() => setIsControllerExpanded((prev) => !prev)}
            className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-zinc-500"
          >
            {isControllerExpanded ? 'Kucult' : 'Kumanda'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/90 bg-black/70 px-2.5 py-1.5 text-xs">
        <span className="min-w-0 truncate text-zinc-300">
          TV&apos;de Acik:{' '}
          <strong className="font-semibold text-white">
            {tvNowPlaying}
            {tvVariantLabel}
          </strong>
        </span>

        {localActiveSource?.enabled && (
          <button
            type="button"
            onClick={() =>
              onCastSourceToTv(
                localActiveSource.id,
                localActiveSource.name,
                localActiveVariantIndex,
              )
            }
            className="shrink-0 rounded-md bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 transition hover:bg-emerald-400"
            title="Su an bu cihazda secili olan kanali TV ekraninda ac"
          >
            📺 Seciliyi TV&apos;de Ac
          </button>
        )}
      </div>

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

          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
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
            <span>Kanal listesindeki &quot;📺 TV&apos;de Ac&quot; butonu telefondaki yayini baslatmaz.</span>
            <div className="flex items-center gap-2">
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
