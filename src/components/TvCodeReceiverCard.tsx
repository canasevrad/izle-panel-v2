import { useMemo, useState } from 'react';
import type { TvPairingReceiverController } from '../hooks/useTvPairing';
import { buildQrSvgPath, encodeQrMatrix } from '../utils/qrCodeSvg';
import { formatPairingCodeDisplay } from '../utils/tvPairingCrypto';

type TvCodeReceiverCardProps = {
  receiver: TvPairingReceiverController;
  variant: 'hero' | 'compact';
};

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function TvCodeReceiverCard({ receiver, variant }: TvCodeReceiverCardProps) {
  const [showCompactQr, setShowCompactQr] = useState(false);

  const qrSvg = useMemo(() => {
    if (!receiver.pairingUrl) return null;
    const matrix = encodeQrMatrix(receiver.pairingUrl);
    if (!matrix) return null;
    return buildQrSvgPath(matrix, 3);
  }, [receiver.pairingUrl]);

  const formattedCode = receiver.pairingCode
    ? formatPairingCodeDisplay(receiver.pairingCode)
    : '--- ---';

  if (variant === 'compact') {
    if (!receiver.isActive || receiver.status === 'paused') {
      return (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-emerald-200">
                📺 Kodla Sifresiz Giris (TV / Ekran)
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-400">
                Sifre yazmadan telefondan 6 haneli kod veya QR ile giris yapin.
              </p>
            </div>
            <button
              type="button"
              onClick={receiver.startPairing}
              className="shrink-0 rounded-md bg-emerald-400 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-300"
            >
              Kod Goster
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-2.5 rounded-lg border border-emerald-500/50 bg-black/90 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
            📺 Kodla Sifresiz Giris
          </span>
          <span className="font-mono text-[11px] text-zinc-400">
            ⏱ {formatCountdown(receiver.secondsRemaining)}
          </span>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-950 py-2.5 text-center">
          <p className="font-mono text-2xl font-bold tracking-[0.22em] text-white">
            {formattedCode}
          </p>
        </div>

        {showCompactQr && qrSvg && (
          <div className="flex justify-center pt-1">
            <div className="rounded-lg bg-white p-2 shadow-md">
              <svg
                viewBox={`0 0 ${qrSvg.viewBoxSize} ${qrSvg.viewBoxSize}`}
                className="h-36 w-36"
                shapeRendering="crispEdges"
                aria-label="TV Giris QR Kodu"
              >
                <rect width={qrSvg.viewBoxSize} height={qrSvg.viewBoxSize} fill="#ffffff" />
                <path d={qrSvg.pathData} fill="#000000" />
              </svg>
            </div>
          </div>
        )}

        <p className="text-[11px] leading-relaxed text-zinc-300">
          {receiver.statusMessage ||
            'Telefonunuzda acik olan panelden "TV Kodu Onayla" bolumune bu kodu girin.'}
        </p>

        <div className="flex flex-wrap items-center gap-1.5">
          {qrSvg && (
            <button
              type="button"
              onClick={() => setShowCompactQr((prev) => !prev)}
              className="rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-200 transition hover:border-cyan-400 hover:text-cyan-200"
            >
              {showCompactQr ? 'QR Gizle' : 'QR goster'}
            </button>
          )}
          <button
            type="button"
            onClick={receiver.regenerateCode}
            className="rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-200 transition hover:border-emerald-400 hover:text-emerald-200"
          >
            ↻ Yeni Kod
          </button>
          <button
            type="button"
            onClick={receiver.stopPairing}
            className="ml-auto rounded border border-zinc-800 px-2 py-1 text-[11px] text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-200"
          >
            Kapat
          </button>
        </div>
      </div>
    );
  }

  // HERO VARIANT (Sag buyuk TV / Oyuncu ekrani)
  if (!receiver.isActive || receiver.status === 'paused') {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-black px-6 py-8 text-center">
        <div className="max-w-md space-y-4 rounded-2xl border border-zinc-800/90 bg-zinc-950/70 p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-300">
            TV &amp; Hizli Eslestirme
          </p>
          <h2 className="text-xl font-semibold text-white">
            Sifre Yazmadan Tek Dokunusla Giris
          </h2>
          <p className="text-sm leading-relaxed text-zinc-400">
            {receiver.status === 'paused'
              ? 'Bekleme suresi doldu. Yeni bir 6 haneli kod ve QR olusturmak icin asagidaki butona basin.'
              : 'Kumandayla e-posta ve sifre yazmak yerine ekranda 6 haneli kod ve QR acip telefonunuzdan aninda onaylayabilirsiniz.'}
          </p>
          <button
            type="button"
            onClick={receiver.startPairing}
            className="rounded-xl bg-emerald-400 px-5 py-3 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-300"
          >
            📺 Kodla Sifresiz Giris Baslat
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full items-center justify-center bg-black px-4 py-6 sm:px-8">
      <div className="w-full max-w-2xl rounded-2xl border border-zinc-800/90 bg-zinc-950/60 p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3.5">
          <div className="flex items-center gap-2">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                receiver.status === 'approving' || receiver.status === 'completed'
                  ? 'animate-ping bg-cyan-400'
                  : 'animate-pulse bg-emerald-400'
              }`}
            />
            <span className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-300">
              TV Kodla Sifresiz Giris • {receiver.deviceName}
            </span>
          </div>
          <span className="rounded-full border border-zinc-800 bg-black px-3 py-0.5 font-mono text-xs text-zinc-300">
            Gecerlilik: {formatCountdown(receiver.secondsRemaining)}
          </span>
        </div>

        <div className="mt-5 grid items-center gap-6 sm:grid-cols-[auto_1fr]">
          {qrSvg && (
            <div className="mx-auto flex flex-col items-center gap-2">
              <div className="rounded-xl bg-white p-2.5 shadow-lg">
                <svg
                  viewBox={`0 0 ${qrSvg.viewBoxSize} ${qrSvg.viewBoxSize}`}
                  className="h-40 w-40 sm:h-44 sm:w-44"
                  shapeRendering="crispEdges"
                  aria-label="TV Hizli Giris QR Kodu"
                >
                  <rect width={qrSvg.viewBoxSize} height={qrSvg.viewBoxSize} fill="#ffffff" />
                  <path d={qrSvg.pathData} fill="#000000" />
                </svg>
              </div>
              <span className="text-[11px] text-zinc-400">Telefon kamerasiyla okutun</span>
            </div>
          )}

          <div className="space-y-4 text-center sm:text-left">
            <div>
              <p className="text-xs uppercase tracking-wider text-zinc-400">
                6 Haneli Eslestirme Kodu
              </p>
              <div className="mt-1.5 inline-block rounded-xl border border-emerald-500/40 bg-black px-5 py-3">
                <span className="font-mono text-3xl font-bold tracking-[0.24em] text-white sm:text-5xl">
                  {formattedCode}
                </span>
              </div>
            </div>

            <ol className="space-y-1 text-xs leading-relaxed text-zinc-300 sm:text-sm">
              <li>
                1. Telefonunuzdan <strong className="text-white">QR kodu</strong> okutun veya acik
                olan panelde <strong className="text-emerald-300">TV Kodu Onayla</strong> butonuna
                dokunun.
              </li>
              <li>
                2. <strong className="text-white">{formattedCode}</strong> kodunu onayladiginiz
                anda TV oturumu kalici olarak acilir.
              </li>
            </ol>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1 sm:justify-start">
              <button
                type="button"
                onClick={receiver.regenerateCode}
                className="rounded-lg border border-zinc-700 bg-black px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:border-emerald-400 hover:text-emerald-200"
              >
                ↻ Yeni Kod Uret
              </button>
              <button
                type="button"
                onClick={receiver.stopPairing}
                className="rounded-lg border border-zinc-800 px-3 py-2 text-xs text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-200"
              >
                Gizle
              </button>
            </div>
          </div>
        </div>

        <div className="mt-5 rounded-lg border border-zinc-800/90 bg-black/80 px-3.5 py-2 text-xs">
          <span
            className={
              receiver.status === 'error'
                ? 'text-rose-300'
                : receiver.status === 'approving' || receiver.status === 'completed'
                ? 'font-medium text-cyan-300'
                : 'text-emerald-200/90'
            }
          >
            {receiver.statusMessage || 'Telefondan onay bekleniyor...'}
          </span>
        </div>
      </div>
    </div>
  );
}
