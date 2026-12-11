import { useEffect, useMemo, useRef, useState } from 'react';
import type { StreamSource } from '../types/stream';
import {
  formatDurationClock,
  formatRemainingMinutesLabel,
  getPosterFallbackGradient,
  OPEN_CINEMA_STARTER_SAMPLES,
  parseSeasonEpisodeTag,
  type CinemaWatchProgress,
} from '../utils/cinemaHelpers';
import { normalizeSearchText } from '../utils/favorites';
import { getSourceVariantLabel, isDirectMediaUrl } from '../utils/streamHelpers';
import {
  CinemaEditorModal,
  type CinemaEditorSubmitPayload,
} from './CinemaEditorModal';
import {
  CinemaVodImportModal,
  type BulkCinemaImportItem,
} from './CinemaVodImportModal';

type CinemaTypeFilter = 'all' | 'movie' | 'series' | 'favorites';

type CinemaHubSectionProps = {
  cinemaSources: StreamSource[];
  isAdmin: boolean;
  isTvMode: boolean;
  favoriteIds: Set<string>;
  onToggleFavorite: (sourceId: string) => void;
  progressMap: Record<string, CinemaWatchProgress>;
  onClearProgress: (sourceId: string) => void;
  activeCinemaSourceId: string;
  canCastToTv: boolean;
  onCastCinemaToTv: (sourceId: string, sourceName: string, variantIndex: number) => void;
  onPlayCinemaSource: (
    sourceId: string,
    variantIndex: number,
    resumePositionSec?: number,
  ) => void;
  onResumeActivePlayer?: () => void;
  onSwitchToLiveTv: () => void;
  onSaveCinemaItem: (payload: CinemaEditorSubmitPayload) => Promise<boolean>;
  onBulkImportCinemaItems: (items: BulkCinemaImportItem[]) => Promise<number>;
  onDeleteCinemaItem: (sourceId: string) => Promise<void>;
};

export function CinemaHubSection({
  cinemaSources,
  isAdmin,
  isTvMode,
  favoriteIds,
  onToggleFavorite,
  progressMap,
  onClearProgress,
  activeCinemaSourceId,
  canCastToTv,
  onCastCinemaToTv,
  onPlayCinemaSource,
  onResumeActivePlayer,
  onSwitchToLiveTv,
  onSaveCinemaItem,
  onBulkImportCinemaItems,
  onDeleteCinemaItem,
}: CinemaHubSectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<CinemaTypeFilter>('all');
  const [selectedGenre, setSelectedGenre] = useState('all');
  const [detailSourceId, setDetailSourceId] = useState<string | null>(null);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);

  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingSource, setEditingSource] = useState<StreamSource | null>(null);
  const [isSavingItem, setIsSavingItem] = useState(false);

  const [isVodImportOpen, setIsVodImportOpen] = useState(false);
  const [isImportingBatch, setIsImportingBatch] = useState(false);
  const [focusedCardIndex, setFocusedCardIndex] = useState<number>(-1);

  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  const allGenres = useMemo(() => {
    const counts = new Map<string, number>();
    for (const src of cinemaSources) {
      for (const g of src.cinemaMeta?.genres ?? []) {
        const clean = g.trim();
        if (!clean) continue;
        counts.set(clean, (counts.get(clean) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([name]) => name);
  }, [cinemaSources]);

  const filteredSources = useMemo(() => {
    let list = cinemaSources;

    if (typeFilter === 'favorites') {
      list = list.filter((s) => favoriteIds.has(s.id));
    } else if (typeFilter === 'movie') {
      list = list.filter((s) => (s.cinemaMeta?.mediaType ?? 'movie') === 'movie');
    } else if (typeFilter === 'series') {
      list = list.filter((s) => s.cinemaMeta?.mediaType === 'series');
    }

    if (selectedGenre !== 'all') {
      list = list.filter((s) =>
        (s.cinemaMeta?.genres ?? []).some(
          (g) => g.toLowerCase() === selectedGenre.toLowerCase(),
        ),
      );
    }

    const q = normalizeSearchText(searchQuery);
    if (q) {
      list = list.filter((s) => {
        const meta = s.cinemaMeta;
        const haystack = [
          s.name,
          meta?.year ?? '',
          meta?.director ?? '',
          meta?.cast ?? '',
          ...(meta?.genres ?? []),
        ].join(' ');
        return normalizeSearchText(haystack).includes(q);
      });
    }

    return list;
  }, [cinemaSources, favoriteIds, searchQuery, selectedGenre, typeFilter]);

  const continueWatchingItems = useMemo(() => {
    const byId = new Map(cinemaSources.map((s) => [s.id, s]));
    return Object.values(progressMap)
      .filter((entry) => byId.has(entry.sourceId) && entry.durationSec > 0)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 10)
      .map((entry) => ({
        source: byId.get(entry.sourceId)!,
        progress: entry,
      }));
  }, [cinemaSources, progressMap]);

  const heroSource = useMemo(() => {
    if (continueWatchingItems.length > 0 && !searchQuery.trim() && typeFilter === 'all') {
      return continueWatchingItems[0].source;
    }
    const withBackdrop = filteredSources.find((s) => Boolean(s.cinemaMeta?.backdrop));
    return withBackdrop ?? filteredSources[0] ?? null;
  }, [continueWatchingItems, filteredSources, searchQuery, typeFilter]);

  const detailSource = useMemo(
    () =>
      detailSourceId ? cinemaSources.find((item) => item.id === detailSourceId) ?? null : null,
    [cinemaSources, detailSourceId],
  );

  // Dizilerde S01E01 etiketlerinden otomatik Sezon gruplari olustur
  const detailSeriesSeasons = useMemo(() => {
    if (!detailSource) return null;
    const urls =
      detailSource.urls && detailSource.urls.length > 0
        ? detailSource.urls
        : [detailSource.url];
    const labels = detailSource.cinemaMeta?.variantLabels ?? [];

    const parsedItems = urls.map((url, idx) => {
      const label = getSourceVariantLabel(idx, labels);
      const se = parseSeasonEpisodeTag(label);
      return {
        variantIndex: idx,
        url,
        label,
        season: se?.season ?? null,
        episode: se?.episode ?? idx + 1,
      };
    });

    const hasSeasonTags = parsedItems.some((item) => item.season !== null);
    if (!hasSeasonTags) return null;

    const seasonMap = new Map<number, typeof parsedItems>();
    for (const item of parsedItems) {
      const sNum = item.season ?? 1;
      const arr = seasonMap.get(sNum) ?? [];
      arr.push(item);
      seasonMap.set(sNum, arr);
    }

    return Array.from(seasonMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([season, episodes]) => ({
        season,
        episodes: episodes.sort((a, b) => a.episode - b.episode),
      }));
  }, [detailSource]);

  useEffect(() => {
    if (detailSeriesSeasons && detailSeriesSeasons.length > 0) {
      setSelectedSeason(detailSeriesSeasons[0].season);
    }
  }, [detailSourceId, detailSeriesSeasons]);

  // LG TV Kumanda Yön Tuslariyla Poster Izgarasinda Gezinme
  useEffect(() => {
    if (isEditorOpen || isVodImportOpen) return;

    function handleCinemaKeys(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if (detailSourceId) {
        if (event.key === 'Escape' || event.key === 'Backspace') {
          event.preventDefault();
          setDetailSourceId(null);
        }
        return;
      }

      if (filteredSources.length === 0) return;

      if (
        event.key === 'ArrowRight' ||
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowDown' ||
        event.key === 'ArrowUp'
      ) {
        event.preventDefault();
        const cols =
          window.innerWidth >= 1280
            ? 6
            : window.innerWidth >= 1024
            ? 5
            : window.innerWidth >= 768
            ? 4
            : window.innerWidth >= 640
            ? 3
            : 2;

        setFocusedCardIndex((prev) => {
          const base = prev < 0 ? 0 : prev;
          let next = base;
          if (event.key === 'ArrowRight') next = Math.min(filteredSources.length - 1, base + 1);
          if (event.key === 'ArrowLeft') next = Math.max(0, base - 1);
          if (event.key === 'ArrowDown') next = Math.min(filteredSources.length - 1, base + cols);
          if (event.key === 'ArrowUp') next = Math.max(0, base - cols);
          const item = filteredSources[next];
          if (item) {
            cardRefs.current[item.id]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          }
          return next;
        });
        return;
      }

      if (event.key === 'Enter' && focusedCardIndex >= 0) {
        const picked = filteredSources[focusedCardIndex];
        if (picked) {
          event.preventDefault();
          setDetailSourceId(picked.id);
        }
      }
    }

    window.addEventListener('keydown', handleCinemaKeys);
    return () => window.removeEventListener('keydown', handleCinemaKeys);
  }, [
    detailSourceId,
    filteredSources,
    focusedCardIndex,
    isEditorOpen,
    isVodImportOpen,
  ]);

  async function handleEditorSubmit(payload: CinemaEditorSubmitPayload): Promise<boolean> {
    setIsSavingItem(true);
    const ok = await onSaveCinemaItem(payload);
    setIsSavingItem(false);
    return ok;
  }

  async function handleLoadStarterSamples() {
    setIsImportingBatch(true);
    await onBulkImportCinemaItems(
      OPEN_CINEMA_STARTER_SAMPLES.map((s) => ({
        name: s.name,
        urls: [...s.urls],
        cinemaMeta: { ...s.cinemaMeta },
      })),
    );
    setIsImportingBatch(false);
  }

  const heroProgress = heroSource ? progressMap[heroSource.id] : undefined;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      {/* Ust Stremio Navigasyon Seridi */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/90 bg-zinc-950/95 px-3 py-2.5 sm:px-6">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            {/* Mod Anahtari: Canli TV <-> Sinema */}
            <div className="flex items-center rounded-xl border border-zinc-800 bg-black p-1">
              <button
                type="button"
                onClick={onSwitchToLiveTv}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-zinc-300 transition hover:bg-zinc-900 hover:text-white"
              >
                📺 Canli TV
              </button>
              <button
                type="button"
                className="rounded-lg bg-purple-500 px-3 py-1.5 text-xs font-bold text-zinc-950 shadow-sm"
              >
                🎬 Sinema ({cinemaSources.length})
              </button>
            </div>

            {onResumeActivePlayer && activeCinemaSourceId && (
              <button
                type="button"
                onClick={onResumeActivePlayer}
                className="rounded-xl border border-cyan-400/60 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-100 transition hover:border-cyan-300"
              >
                ▶ Oynaticiya Don
              </button>
            )}
          </div>

          {/* Orta Arama Kutusu */}
          <div className="relative min-w-[210px] max-w-md flex-1">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Film, dizi, tur, yil veya oyuncu ara..."
              className="w-full rounded-xl border border-zinc-800 bg-black py-1.5 pl-3.5 pr-8 text-xs text-zinc-100 outline-none transition focus:border-purple-400 sm:text-sm"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-xs text-zinc-400 hover:text-white"
              >
                ✕
              </button>
            )}
          </div>

          {/* Sag Yonetim Aksiyonlari */}
          {isAdmin && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setEditingSource(null);
                  setIsEditorOpen(true);
                }}
                className="rounded-xl bg-purple-400 px-3.5 py-1.5 text-xs font-bold text-zinc-950 transition hover:bg-purple-300"
              >
                ➕ Film / Dizi Ekle
              </button>
              <button
                type="button"
                onClick={() => setIsVodImportOpen(true)}
                className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-purple-400 hover:text-purple-200"
                title="Toplu VOD .m3u film listesi iceri aktar"
              >
                📥 VOD (.m3u)
              </button>
            </div>
          )}
        </div>

        {/* Alt Filtre Haplari (Tur & Kategori) */}
        <div className="mx-auto mt-2.5 flex max-w-[1600px] flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'all', label: 'Vitrin (Tumu)' },
              { key: 'movie', label: '🎬 Filmler' },
              { key: 'series', label: '📺 Diziler' },
              { key: 'favorites', label: '★ Listem' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setTypeFilter(tab.key)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                typeFilter === tab.key
                  ? 'border-purple-400 bg-purple-500/20 text-purple-100'
                  : 'border-zinc-800 bg-black/70 text-zinc-300 hover:border-zinc-600 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}

          {allGenres.length > 0 && <span className="mx-1 text-zinc-700">|</span>}

          {allGenres.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedGenre('all')}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                selectedGenre === 'all'
                  ? 'border-cyan-400/70 bg-cyan-500/15 text-cyan-100'
                  : 'border-zinc-800/90 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Tum Turler
            </button>
          )}

          {allGenres.map((genre) => (
            <button
              key={genre}
              type="button"
              onClick={() =>
                setSelectedGenre((prev) => (prev === genre ? 'all' : genre))
              }
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                selectedGenre === genre
                  ? 'border-cyan-400/70 bg-cyan-500/15 text-cyan-100'
                  : 'border-zinc-800/90 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {genre}
            </button>
          ))}
        </div>
      </header>

      <div className="mx-auto max-w-[1600px] space-y-7 px-3 py-5 sm:px-6">
        {/* Bos Kutuphane Karsilama Karti */}
        {cinemaSources.length === 0 && (
          <div className="rounded-2xl border border-purple-500/30 bg-gradient-to-br from-zinc-900 via-zinc-950 to-black p-6 text-center sm:p-10">
            <p className="text-3xl">🍿</p>
            <h2 className="mt-2 text-lg font-bold text-white sm:text-xl">
              Sinema Vitrinin Hazir!
            </h2>
            <p className="mx-auto mt-1.5 max-w-xl text-xs leading-relaxed text-zinc-400 sm:text-sm">
              Stremio tarzinda film veya dizilerini afisleri, IMDb puanlari, altyazilari ve
              kaldigin yerden devam etme ozelligiyle buraya ekleyebilirsin. Sistemi hemen simdi
              canli gormek icin acik kaynakli 1080p test filmlerini yukleyebilir veya ilk filmini
              ekleyebilirsin.
            </p>
            {isAdmin && (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditingSource(null);
                    setIsEditorOpen(true);
                  }}
                  className="rounded-xl bg-purple-400 px-4 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-purple-300 sm:text-sm"
                >
                  ➕ Ilk Filmini / Dizini Ekle
                </button>
                <button
                  type="button"
                  disabled={isImportingBatch}
                  onClick={() => void handleLoadStarterSamples()}
                  className="rounded-xl border border-cyan-400/60 bg-cyan-500/15 px-4 py-2.5 text-xs font-semibold text-cyan-100 transition hover:border-cyan-300 disabled:opacity-50 sm:text-sm"
                >
                  {isImportingBatch
                    ? 'Ornekler Yukleniyor...'
                    : '🎁 4 Acik Kaynak 1080p Ornek Filmi Yukle (Hemen Dene)'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* 1. Stremio Hero Spotlight Bandi */}
        {heroSource && !searchQuery.trim() && (
          <section className="relative overflow-hidden rounded-2xl border border-zinc-800/90 bg-zinc-900">
            <div
              className={`absolute inset-0 bg-gradient-to-r ${getPosterFallbackGradient(
                heroSource.name,
              )}`}
            >
              {(heroSource.cinemaMeta?.backdrop || heroSource.cinemaMeta?.poster) && (
                <img
                  src={heroSource.cinemaMeta?.backdrop || heroSource.cinemaMeta?.poster}
                  alt={heroSource.name}
                  className="h-full w-full object-cover opacity-40"
                  onError={(ev) => {
                    (ev.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/65 to-transparent" />
              <div className="absolute inset-0 bg-gradient-to-r from-zinc-950 via-zinc-950/80 to-transparent" />
            </div>

            <div className="relative z-10 flex flex-col justify-end gap-3 p-5 sm:min-h-[270px] sm:p-8 md:max-w-2xl">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-md border border-purple-400/50 bg-purple-500/20 px-2 py-0.5 text-[11px] font-bold text-purple-200">
                  {heroSource.cinemaMeta?.mediaType === 'series' ? '📺 DIZI' : '🎬 FILM'}
                </span>
                {heroSource.cinemaMeta?.rating && (
                  <span className="rounded-md border border-amber-400/50 bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-200">
                    ★ {heroSource.cinemaMeta.rating}
                  </span>
                )}
                {heroSource.cinemaMeta?.year && (
                  <span className="text-zinc-300">{heroSource.cinemaMeta.year}</span>
                )}
                {heroSource.cinemaMeta?.runtime && (
                  <span className="text-zinc-300">• {heroSource.cinemaMeta.runtime}</span>
                )}
                {(heroSource.cinemaMeta?.genres ?? []).slice(0, 3).map((g) => (
                  <span
                    key={g}
                    className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-zinc-200"
                  >
                    {g}
                  </span>
                ))}
              </div>

              <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-4xl">
                {heroSource.name}
              </h1>

              {heroSource.cinemaMeta?.overview && (
                <p className="line-clamp-3 text-xs leading-relaxed text-zinc-300 sm:text-sm">
                  {heroSource.cinemaMeta.overview}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {heroProgress ? (
                  <button
                    type="button"
                    onClick={() =>
                      onPlayCinemaSource(
                        heroSource.id,
                        heroProgress.variantIndex,
                        heroProgress.positionSec,
                      )
                    }
                    className="rounded-xl bg-cyan-400 px-5 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-cyan-300 sm:text-sm"
                  >
                    ▶ Devam Et ({formatDurationClock(heroProgress.positionSec)})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onPlayCinemaSource(heroSource.id, 0, 0)}
                    className="rounded-xl bg-white px-5 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-zinc-200 sm:text-sm"
                  >
                    ▶ Hemen Izle
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setDetailSourceId(heroSource.id)}
                  className="rounded-xl border border-white/20 bg-zinc-900/85 px-4 py-2.5 text-xs font-semibold text-white transition hover:border-white/40 sm:text-sm"
                >
                  📋 Detay &amp; Kaynaklar ({heroSource.urls?.length ?? 1})
                </button>

                <button
                  type="button"
                  onClick={() => onToggleFavorite(heroSource.id)}
                  className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition sm:text-sm ${
                    favoriteIds.has(heroSource.id)
                      ? 'border-amber-400 bg-amber-400/15 text-amber-200'
                      : 'border-white/15 bg-zinc-900/75 text-zinc-200 hover:border-amber-400/60'
                  }`}
                >
                  {favoriteIds.has(heroSource.id) ? '★ Listemde' : '☆ Listeme Ekle'}
                </button>
              </div>
            </div>
          </section>
        )}

        {/* 2. Izlemeye Devam Et Rafi */}
        {continueWatchingItems.length > 0 && typeFilter === 'all' && !searchQuery.trim() && (
          <section className="space-y-3">
            <h2 className="text-sm font-bold tracking-wide text-zinc-200 sm:text-base">
              ▶️ Izlemeye Devam Et
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {continueWatchingItems.map(({ source, progress }) => {
                const pct = Math.min(
                  98,
                  Math.max(3, Math.round((progress.positionSec / progress.durationSec) * 100)),
                );
                const variantLabel = getSourceVariantLabel(
                  progress.variantIndex,
                  source.cinemaMeta?.variantLabels,
                );
                return (
                  <div
                    key={`cw-${source.id}`}
                    onClick={() =>
                      onPlayCinemaSource(source.id, progress.variantIndex, progress.positionSec)
                    }
                    className="group relative flex cursor-pointer items-center gap-3 overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-900/70 p-2.5 transition hover:border-cyan-400/70 hover:bg-zinc-900"
                  >
                    <div
                      className={`h-16 w-12 shrink-0 overflow-hidden rounded-lg bg-gradient-to-br ${getPosterFallbackGradient(
                        source.name,
                      )}`}
                    >
                      {source.cinemaMeta?.poster && (
                        <img
                          src={source.cinemaMeta.poster}
                          alt={source.name}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="truncate text-xs font-bold text-white sm:text-sm">
                        {source.name}
                      </p>
                      <p className="truncate text-[11px] text-zinc-400">
                        {variantLabel} • {formatRemainingMinutesLabel(progress)}
                      </p>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                        <div
                          className="h-full rounded-full bg-cyan-400"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onClearProgress(source.id);
                      }}
                      className="shrink-0 rounded-md px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                      title="Devam Et listesinden kaldir"
                    >
                      ✕
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* 3. Stremio Poster Izgarasi */}
        {cinemaSources.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold tracking-wide text-zinc-200 sm:text-base">
                {typeFilter === 'favorites'
                  ? '★ Listem'
                  : typeFilter === 'series'
                  ? '📺 Diziler'
                  : typeFilter === 'movie'
                  ? '🎬 Filmler'
                  : selectedGenre !== 'all'
                  ? `🎭 ${selectedGenre}`
                  : '🍿 Katalog'}
                <span className="ml-2 text-xs font-normal text-zinc-500">
                  ({filteredSources.length})
                </span>
              </h2>
            </div>

            {filteredSources.length === 0 ? (
              <p className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 py-10 text-center text-xs text-zinc-400 sm:text-sm">
                Bu filtreye uygun film veya dizi bulunamadi.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {filteredSources.map((source, idx) => {
                  const meta = source.cinemaMeta;
                  const prog = progressMap[source.id];
                  const progPct = prog
                    ? Math.min(
                        98,
                        Math.max(4, Math.round((prog.positionSec / prog.durationSec) * 100)),
                      )
                    : 0;
                  const isFav = favoriteIds.has(source.id);
                  const isFocused = focusedCardIndex === idx;
                  const streamCount = source.urls?.length ?? 1;

                  return (
                    <article
                      key={source.id}
                      ref={(node) => {
                        cardRefs.current[source.id] = node;
                      }}
                      onClick={() => setDetailSourceId(source.id)}
                      className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border bg-zinc-900/75 transition duration-200 hover:-translate-y-0.5 hover:border-purple-400/80 ${
                        isFocused
                          ? 'border-emerald-400 ring-2 ring-emerald-400 ring-offset-2 ring-offset-zinc-950'
                          : 'border-zinc-800/90'
                      }`}
                    >
                      <div
                        className={`relative aspect-[2/3] w-full overflow-hidden bg-gradient-to-br ${getPosterFallbackGradient(
                          source.name,
                        )}`}
                      >
                        {meta?.poster ? (
                          <img
                            src={meta.poster}
                            alt={source.name}
                            loading="lazy"
                            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                            onError={(ev) => {
                              (ev.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                          />
                        ) : (
                          <div className="flex h-full flex-col items-center justify-center p-3 text-center">
                            <span className="text-2xl">🎬</span>
                            <span className="mt-2 line-clamp-3 text-xs font-bold text-white/90">
                              {source.name}
                            </span>
                          </div>
                        )}

                        {/* Ust Rozetler */}
                        <div className="absolute inset-x-2 top-2 flex items-start justify-between gap-1">
                          {meta?.rating ? (
                            <span className="rounded-md border border-amber-400/40 bg-zinc-950/85 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                              ★ {meta.rating}
                            </span>
                          ) : (
                            <span />
                          )}

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleFavorite(source.id);
                            }}
                            className={`rounded-md bg-zinc-950/80 px-1.5 py-0.5 text-xs transition ${
                              isFav
                                ? 'text-amber-400'
                                : 'text-zinc-400 opacity-85 hover:text-amber-300'
                            }`}
                            title={isFav ? 'Listemden cikar' : 'Listeme ekle'}
                          >
                            {isFav ? '★' : '☆'}
                          </button>
                        </div>

                        {meta?.mediaType === 'series' && (
                          <span className="absolute bottom-2.5 left-2 rounded bg-purple-500/90 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-zinc-950">
                            Dizi • {streamCount} B
                          </span>
                        )}

                        {isAdmin && meta?.shared === false && (
                          <span className="absolute bottom-2.5 right-2 rounded bg-zinc-950/90 px-1.5 py-0.5 text-[9px] font-semibold text-amber-300">
                            Gizli
                          </span>
                        )}

                        {progPct > 0 && (
                          <div className="absolute inset-x-0 bottom-0 h-1 bg-zinc-950/90">
                            <div
                              className="h-full bg-cyan-400"
                              style={{ width: `${progPct}%` }}
                            />
                          </div>
                        )}
                      </div>

                      <div className="flex flex-1 flex-col justify-between p-2.5">
                        <h3
                          className={`line-clamp-1 font-semibold text-zinc-100 group-hover:text-white ${
                            isTvMode ? 'text-sm' : 'text-xs sm:text-sm'
                          }`}
                        >
                          {source.name}
                        </h3>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-zinc-400">
                          <span>{meta?.year || (meta?.mediaType === 'series' ? 'Dizi' : 'Film')}</span>
                          <span className="truncate pl-2 text-[10px] text-zinc-500">
                            {(meta?.genres ?? [])[0] || `${streamCount} kaynak`}
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Stremio Detay & Kaynak / Bolum Secim Cekmecesi */}
      {detailSource && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/85 p-3 sm:p-6"
          onClick={() => setDetailSourceId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-700/90 bg-zinc-950 text-zinc-100 shadow-2xl"
          >
            {/* Ust Fanart Kapak */}
            <div
              className={`relative min-h-[180px] shrink-0 overflow-hidden bg-gradient-to-r sm:min-h-[220px] ${getPosterFallbackGradient(
                detailSource.name,
              )}`}
            >
              {(detailSource.cinemaMeta?.backdrop || detailSource.cinemaMeta?.poster) && (
                <img
                  src={detailSource.cinemaMeta?.backdrop || detailSource.cinemaMeta?.poster}
                  alt={detailSource.name}
                  className="absolute inset-0 h-full w-full object-cover opacity-35"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/60 to-transparent" />

              <button
                type="button"
                onClick={() => setDetailSourceId(null)}
                className="absolute right-3.5 top-3.5 z-20 rounded-xl border border-white/15 bg-zinc-950/85 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-white/40 hover:text-white"
              >
                ✕ Kapat
              </button>

              <div className="relative z-10 flex items-end gap-4 p-4 pt-10 sm:p-6">
                {detailSource.cinemaMeta?.poster && (
                  <img
                    src={detailSource.cinemaMeta.poster}
                    alt={detailSource.name}
                    className="hidden h-36 w-24 shrink-0 rounded-xl border border-white/15 object-cover shadow-xl sm:block"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded border border-purple-400/50 bg-purple-500/20 px-2 py-0.5 text-[10px] font-bold text-purple-200">
                      {detailSource.cinemaMeta?.mediaType === 'series' ? 'DIZI' : 'FILM'}
                    </span>
                    {detailSource.cinemaMeta?.rating && (
                      <span className="rounded border border-amber-400/50 bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-200">
                        ★ IMDb {detailSource.cinemaMeta.rating}
                      </span>
                    )}
                    {detailSource.cinemaMeta?.year && (
                      <span className="text-zinc-300">{detailSource.cinemaMeta.year}</span>
                    )}
                    {detailSource.cinemaMeta?.runtime && (
                      <span className="text-zinc-300">• {detailSource.cinemaMeta.runtime}</span>
                    )}
                  </div>
                  <h2 className="text-xl font-extrabold text-white sm:text-3xl">
                    {detailSource.name}
                  </h2>
                  {(detailSource.cinemaMeta?.genres ?? []).length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {(detailSource.cinemaMeta?.genres ?? []).map((g) => (
                        <span
                          key={g}
                          className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-zinc-300"
                        >
                          {g}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Govde: Ozet + Stremio Stream / Bolum Listesi */}
            <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
              {detailSource.cinemaMeta?.overview && (
                <p className="text-xs leading-relaxed text-zinc-300 sm:text-sm">
                  {detailSource.cinemaMeta.overview}
                </p>
              )}

              {(detailSource.cinemaMeta?.director || detailSource.cinemaMeta?.cast) && (
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-zinc-400">
                  {detailSource.cinemaMeta?.director && (
                    <p>
                      <span className="text-zinc-500">Yonetmen:</span>{' '}
                      <span className="text-zinc-200">{detailSource.cinemaMeta.director}</span>
                    </p>
                  )}
                  {detailSource.cinemaMeta?.cast && (
                    <p>
                      <span className="text-zinc-500">Oyuncular:</span>{' '}
                      <span className="text-zinc-200">{detailSource.cinemaMeta.cast}</span>
                    </p>
                  )}
                </div>
              )}

              {/* Stremio Kaynaklar / Sezonlar Bolumu */}
              <div className="space-y-2.5 border-t border-zinc-800/90 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-white">
                    {detailSeriesSeasons ? '📺 Sezon & Bolumler' : '▶ Mevcut Yayin Kaynaklari'}
                  </h3>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(detailSource.id)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                        favoriteIds.has(detailSource.id)
                          ? 'border-amber-400 bg-amber-400/15 text-amber-200'
                          : 'border-zinc-700 text-zinc-300 hover:border-amber-400/60'
                      }`}
                    >
                      {favoriteIds.has(detailSource.id) ? '★ Listemde' : '☆ Listeme Ekle'}
                    </button>

                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSource(detailSource);
                            setDetailSourceId(null);
                            setIsEditorOpen(true);
                          }}
                          className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-200 hover:border-cyan-400 hover:text-cyan-200"
                        >
                          ✏️ Duzenle
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const idToDelete = detailSource.id;
                            setDetailSourceId(null);
                            void onDeleteCinemaItem(idToDelete);
                          }}
                          className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-400 hover:border-rose-400 hover:text-rose-300"
                        >
                          Sil
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {detailSeriesSeasons && detailSeriesSeasons.length > 1 && (
                  <div className="flex flex-wrap gap-1.5 pb-1">
                    {detailSeriesSeasons.map((s) => (
                      <button
                        key={`season-tab-${s.season}`}
                        type="button"
                        onClick={() => setSelectedSeason(s.season)}
                        className={`rounded-lg border px-3 py-1 text-xs font-semibold transition ${
                          selectedSeason === s.season
                            ? 'border-purple-400 bg-purple-500/20 text-purple-100'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {s.season}. Sezon ({s.episodes.length})
                      </button>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  {(detailSeriesSeasons
                    ? detailSeriesSeasons.find((s) => s.season === selectedSeason)?.episodes ??
                      detailSeriesSeasons[0].episodes
                    : (detailSource.urls?.length ? detailSource.urls : [detailSource.url]).map(
                        (u, idx) => ({
                          variantIndex: idx,
                          url: u,
                          label: getSourceVariantLabel(
                            idx,
                            detailSource.cinemaMeta?.variantLabels,
                          ),
                          season: null,
                          episode: idx + 1,
                        }),
                      )
                  ).map((streamItem) => {
                    const savedProg = progressMap[detailSource.id];
                    const hasResumeOnThisVariant =
                      savedProg &&
                      savedProg.variantIndex === streamItem.variantIndex &&
                      savedProg.positionSec >= 15;
                    const isDirectVideo = isDirectMediaUrl(streamItem.url);

                    return (
                      <div
                        key={`detail-stream-${streamItem.variantIndex}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/70 px-3.5 py-2.5 transition hover:border-cyan-400/60"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-white sm:text-sm">
                              {streamItem.label}
                            </span>
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                isDirectVideo
                                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                                  : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                              }`}
                            >
                              {isDirectVideo ? 'Dahili Video (HLS/MP4)' : 'Web Embed'}
                            </span>
                          </div>
                          {hasResumeOnThisVariant && savedProg && (
                            <p className="mt-0.5 text-[11px] text-cyan-300">
                              Kaldigin yer: {formatDurationClock(savedProg.positionSec)} /{' '}
                              {formatDurationClock(savedProg.durationSec)}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {hasResumeOnThisVariant && savedProg && (
                            <button
                              type="button"
                              onClick={() => {
                                setDetailSourceId(null);
                                onPlayCinemaSource(
                                  detailSource.id,
                                  streamItem.variantIndex,
                                  savedProg.positionSec,
                                );
                              }}
                              className="rounded-lg bg-cyan-400 px-3.5 py-1.5 text-xs font-bold text-zinc-950 transition hover:bg-cyan-300"
                            >
                              ▶ Devam Et ({formatDurationClock(savedProg.positionSec)})
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setDetailSourceId(null);
                              onPlayCinemaSource(detailSource.id, streamItem.variantIndex, 0);
                            }}
                            className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                              hasResumeOnThisVariant
                                ? 'border border-zinc-700 bg-zinc-950 text-zinc-200 hover:border-zinc-500'
                                : 'bg-purple-400 text-zinc-950 hover:bg-purple-300'
                            }`}
                          >
                            {hasResumeOnThisVariant ? '↺ Bastan Izle' : '▶ Izle'}
                          </button>

                          {canCastToTv && (
                            <button
                              type="button"
                              onClick={() => {
                                onCastCinemaToTv(
                                  detailSource.id,
                                  detailSource.name,
                                  streamItem.variantIndex,
                                );
                              }}
                              className="rounded-lg border border-emerald-500/55 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-200 transition hover:border-emerald-400"
                              title="Bu kaynagi dogrudan acik TV ekranina gonder"
                            >
                              📺 TV
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {isEditorOpen && (
        <CinemaEditorModal
          editingSource={editingSource}
          isSaving={isSavingItem}
          onClose={() => setIsEditorOpen(false)}
          onSubmit={handleEditorSubmit}
        />
      )}

      {isVodImportOpen && (
        <CinemaVodImportModal
          isImporting={isImportingBatch}
          onClose={() => setIsVodImportOpen(false)}
          onImportItems={onBulkImportCinemaItems}
        />
      )}
    </div>
  );
}
