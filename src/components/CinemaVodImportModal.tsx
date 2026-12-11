import { ChangeEvent, useMemo, useState } from 'react';
import type { CinemaMetadata } from '../types/stream';
import {
  getPosterFallbackGradient,
  parseVodM3uPlaylist,
  type ParsedVodM3uEntry,
} from '../utils/cinemaHelpers';

export type BulkCinemaImportItem = {
  name: string;
  urls: string[];
  cinemaMeta: CinemaMetadata;
};

type CinemaVodImportModalProps = {
  isImporting: boolean;
  onClose: () => void;
  onImportItems: (items: BulkCinemaImportItem[]) => Promise<number>;
};

export function CinemaVodImportModal({
  isImporting,
  onClose,
  onImportItems,
}: CinemaVodImportModalProps) {
  const [rawText, setRawText] = useState('');
  const [filterText, setFilterText] = useState('');
  const [sharedWithViewers, setSharedWithViewers] = useState(true);
  const [feedback, setFeedback] = useState('');

  const parsedEntries = useMemo(() => parseVodM3uPlaylist(rawText), [rawText]);

  const filteredEntries = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return parsedEntries;
    return parsedEntries.filter(
      (item) =>
        item.name.toLowerCase().includes(q) || item.genre.toLowerCase().includes(q),
    );
  }, [parsedEntries, filterText]);

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setRawText(content);
      setFeedback(`"${file.name}" okundu.`);
    } catch {
      setFeedback('Dosya okunamadi.');
    }
  }

  async function handleImportClick() {
    const toImport = filteredEntries.slice(0, 120);
    if (toImport.length === 0) {
      setFeedback('Aktarilacak gecerli VOD film/dizi bulunamadi.');
      return;
    }

    const groupedMap = new Map<string, ParsedVodM3uEntry[]>();
    for (const item of toImport) {
      const baseKey = item.name
        .replace(/\bS\d{1,2}\s*E\d{1,3}\b.*$/i, '')
        .trim()
        .toLowerCase();
      const key = baseKey || item.name.toLowerCase();
      const existing = groupedMap.get(key) ?? [];
      existing.push(item);
      groupedMap.set(key, existing);
    }

    const batch: BulkCinemaImportItem[] = [];
    for (const group of groupedMap.values()) {
      const first = group[0];
      const cleanSeriesName =
        first.mediaType === 'series'
          ? first.name.replace(/\bS\d{1,2}\s*E\d{1,3}\b.*$/i, '').trim() || first.name
          : first.name;

      batch.push({
        name: cleanSeriesName,
        urls: group.map((g) => g.url),
        cinemaMeta: {
          mediaType: first.mediaType,
          poster: first.poster || undefined,
          year: first.year || undefined,
          genres: first.genre ? [first.genre] : undefined,
          shared: sharedWithViewers,
          variantLabels:
            group.length > 1
              ? group.map((g, idx) =>
                  g.name !== cleanSeriesName ? g.name : `Kaynak ${idx + 1}`,
                )
              : ['Ana Kaynak'],
        },
      });
    }

    const addedCount = await onImportItems(batch);
    if (addedCount > 0) {
      onClose();
    } else {
      setFeedback('Icerikler aktarilamadi veya tamami zaten kayitli.');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-5"
      onClick={() => {
        if (!isImporting) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-700/90 bg-zinc-950 text-zinc-100 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
          <div>
            <h2 className="text-base font-bold text-white">📥 Toplu VOD (.m3u) Film &amp; Dizi Aktar</h2>
            <p className="text-[11px] text-zinc-400">
              #EXTINF icindeki tvg-logo afislerini, yil ve grup/tur bilgilerini otomatik ayiklar.
            </p>
          </div>
          <button
            type="button"
            disabled={isImporting}
            onClick={onClose}
            className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:border-zinc-500"
          >
            ✕ Kapat
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="cursor-pointer rounded-lg border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 font-semibold text-cyan-100 transition hover:border-cyan-400">
              📂 Bilgisayardan .M3U Dosyasi Sec
              <input
                type="file"
                accept=".m3u,.m3u8,.txt"
                onChange={(e) => void handleFileSelect(e)}
                className="hidden"
              />
            </label>
            {rawText && (
              <button
                type="button"
                onClick={() => {
                  setRawText('');
                  setFilterText('');
                  setFeedback('');
                }}
                className="rounded border border-zinc-700 px-2.5 py-1 text-zinc-400 hover:text-white"
              >
                Temizle
              </button>
            )}
          </div>

          <textarea
            rows={5}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={'#EXTM3U\n#EXTINF:-1 tvg-logo="https://.../poster.jpg" group-title="Bilim Kurgu", Interstellar (2014)\nhttps://.../movie.m3u8'}
            className="w-full resize-y rounded-lg border border-zinc-700 bg-black p-2.5 font-mono text-[11px] text-zinc-200 outline-none focus:border-cyan-400"
          />

          {parsedEntries.length > 0 && (
            <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-emerald-300">
                  Algilanan: {parsedEntries.length} icerik
                  {filteredEntries.length !== parsedEntries.length
                    ? ` (Filtrelenen: ${filteredEntries.length})`
                    : ''}
                </span>
                <input
                  type="search"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Icinde filtrele (orn: 2025, Bilim Kurgu)..."
                  className="w-56 rounded border border-zinc-700 bg-black px-2.5 py-1 text-xs text-zinc-100 outline-none focus:border-cyan-400"
                />
              </div>

              <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                {filteredEntries.slice(0, 60).map((entry, idx) => (
                  <div
                    key={`${entry.url}-${idx}`}
                    className="flex items-center gap-2 rounded border border-zinc-800/90 bg-black/75 px-2 py-1.5"
                  >
                    <div
                      className={`h-8 w-6 shrink-0 overflow-hidden rounded bg-gradient-to-br ${getPosterFallbackGradient(
                        entry.name,
                      )}`}
                    >
                      {entry.poster && (
                        <img
                          src={entry.poster}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <span className="min-w-0 flex-1 truncate font-medium text-zinc-100">
                      {entry.name}
                    </span>
                    {entry.genre && (
                      <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-400">
                        {entry.genre}
                      </span>
                    )}
                  </div>
                ))}
                {filteredEntries.length > 120 && (
                  <p className="pt-1 text-[11px] text-amber-200">
                    Performans icin tek seferde ilk 120 filtrelenmis icerik aktarilir.
                  </p>
                )}
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-zinc-300">
            <input
              type="checkbox"
              checked={sharedWithViewers}
              onChange={(e) => setSharedWithViewers(e.target.checked)}
              className="accent-cyan-400"
            />
            Aktarilan icerikleri izleyici hesaplarina da ac
          </label>

          {feedback && <p className="text-xs text-amber-200">{feedback}</p>}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-4 py-3">
          <button
            type="button"
            disabled={isImporting}
            onClick={onClose}
            className="rounded-lg border border-zinc-700 px-3.5 py-1.5 text-xs text-zinc-300"
          >
            Iptal
          </button>
          <button
            type="button"
            disabled={isImporting || filteredEntries.length === 0}
            onClick={() => void handleImportClick()}
            className="rounded-lg bg-cyan-500 px-4 py-1.5 text-xs font-bold text-zinc-950 transition hover:bg-cyan-400 disabled:opacity-50"
          >
            {isImporting
              ? 'Aktariliyor...'
              : `📥 Secili ${Math.min(120, filteredEntries.length)} Icerigi Aktar`}
          </button>
        </div>
      </div>
    </div>
  );
}
