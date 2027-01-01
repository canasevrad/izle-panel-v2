import { useEffect, useMemo, useRef, useState } from 'react';
import type { CinemaMediaType, CinemaSubtitleTrack, StreamSource } from '../types/stream';
import {
  customSourceToCatalogItem,
  formatDurationClock,
  formatRemainingMinutesLabel,
  getCinemaItemKey,
  getPosterFallbackGradient,
  parseSeasonEpisodeTag,
  type CinemaCatalogSearchItem,
  type CinemaWatchlistEntry,
  type CinemaWatchProgress,
} from '../utils/cinemaHelpers';
import { normalizeSearchText } from '../utils/favorites';
import { getSourceVariantLabel, isDirectMediaUrl } from '../utils/streamHelpers';
import {
  buildVodNightLookupKey,
  ensureNightBadgeMemoryHydrated,
  fetchVodNightBadgesBatchClient,
  getNightBadgeVisualClasses,
  lookupVodNightMemoryStatus,
  secretVodRuntimeCache,
  subscribeNightBadgeMemoryHydrated,
  type VodNightBatchCandidate,
} from '../utils/secretVodHelpers';
import { isRemoteBackKey } from '../utils/tvEnvironment';
import {
  CinemaEditorModal,
  type CinemaEditorSubmitPayload,
} from './CinemaEditorModal';
import {
  CinemaVodImportModal,
  type BulkCinemaImportItem,
} from './CinemaVodImportModal';

type ArchiveFilterKey = 'all' | 'movie' | 'series' | 'favorites';

export type CinemaPlaybackLaunchRequest = {
  itemKey: string;
  imdbId?: string;
  tmdbId?: string;
  customSourceId?: string;
  mediaType: CinemaMediaType;
  title: string;
  displayTitle: string;
  poster?: string;
  backdrop?: string;
  year?: string;
  rating?: string;
  season?: number;
  episode?: number;
  episodeTitle?: string;
  urls: string[];
  variantLabels: string[];
  subtitles?: CinemaSubtitleTrack[];
  selectedVariantIndex: number;
  resumePositionSec?: number;
};

type CinemaHubSectionProps = {
  customCinemaSources: StreamSource[];
  isAdmin: boolean;
  isTvMode: boolean;
  watchlist: CinemaWatchlistEntry[];
  onToggleWatchlist: (item: CinemaCatalogSearchItem) => void;
  progressMap: Record<string, CinemaWatchProgress>;
  onClearProgress: (itemKey: string) => void;
  hasActiveCinemaSession: boolean;
  canCastToTv: boolean;
  onCastCinemaStreamToTv: (params: {
    urls: string[];
    title: string;
    variantIndex: number;
  }) => void;
  onLaunchCinemaPlayback: (request: CinemaPlaybackLaunchRequest) => void;
  onResumeActivePlayer?: () => void;
  onSwitchToLiveTv: () => void;
  onSwitchToIptv: () => void;
  onLockSecretSession?: () => void;
  onSaveCinemaItem: (payload: CinemaEditorSubmitPayload) => Promise<boolean>;
  onBulkImportCinemaItems: (items: BulkCinemaImportItem[]) => Promise<number>;
  onDeleteCustomCinemaItem: (sourceId: string) => Promise<void>;
  onBulkDeleteCinemaItems: (
    targetIds: string[],
    wipeAllCinema: boolean,
  ) => Promise<{ ok: boolean; deletedCount: number; errorMessage?: string }>;
};

export function CinemaHubSection({
  customCinemaSources,
  isAdmin,
  isTvMode,
  watchlist,
  onToggleWatchlist,
  progressMap,
  onClearProgress,
  hasActiveCinemaSession,
  canCastToTv,
  onCastCinemaStreamToTv,
  onLaunchCinemaPlayback,
  onResumeActivePlayer,
  onSwitchToLiveTv,
  onSwitchToIptv,
  onLockSecretSession,
  onSaveCinemaItem,
  onBulkImportCinemaItems,
  onDeleteCustomCinemaItem,
  onBulkDeleteCinemaItems,
}: CinemaHubSectionProps) {
  const cinemaScrollRef = useRef<HTMLDivElement | null>(null);
  const [showCinemaScrollTop, setShowCinemaScrollTop] = useState<boolean>(false);
  const [filterTab, setFilterTab] = useState<ArchiveFilterKey>('all');
  const [selectedGenre, setSelectedGenre] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [detailSourceId, setDetailSourceId] = useState<string | null>(null);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);

  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingSource, setEditingSource] = useState<StreamSource | null>(null);
  const [isSavingItem, setIsSavingItem] = useState(false);

  const [isVodImportOpen, setIsVodImportOpen] = useState(false);
  const [isImportingBatch, setIsImportingBatch] = useState(false);
  const [isConfirmingClearOpen, setIsConfirmingClearOpen] = useState(false);
  const [isClearingArchive, setIsClearingArchive] = useState(false);
  const [archiveNotice, setArchiveNotice] = useState('');
  const [focusedCardIndex, setFocusedCardIndex] = useState<number>(-1);
  const [cinemaNightTick, setCinemaNightTick] = useState<number>(0);

  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  const watchlistKeySet = useMemo(
    () => new Set(watchlist.map((w) => w.key)),
    [watchlist],
  );

  const allGenres = useMemo(() => {
    const counts = new Map<string, number>();
    for (const src of customCinemaSources) {
      for (const g of src.cinemaMeta?.genres ?? []) {
        const clean = g.trim();
        if (clean) counts.set(clean, (counts.get(clean) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([name]) => name);
  }, [customCinemaSources]);

  const filteredSources = useMemo(() => {
    let list = customCinemaSources;

    if (filterTab === 'movie') {
      list = list.filter((s) => (s.cinemaMeta?.mediaType ?? 'movie') === 'movie');
    } else if (filterTab === 'series') {
      list = list.filter((s) => s.cinemaMeta?.mediaType === 'series');
    } else if (filterTab === 'favorites') {
      list = list.filter((s) =>
        watchlistKeySet.has(getCinemaItemKey(customSourceToCatalogItem(s))),
      );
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
          ...(meta?.variantLabels ?? []),
        ].join(' ');
        return normalizeSearchText(haystack).includes(q);
      });
    }

    return list;
  }, [customCinemaSources, filterTab, searchQuery, selectedGenre, watchlistKeySet]);

  const sourceByIdMap = useMemo(
    () => new Map(customCinemaSources.map((s) => [s.id, s])),
    [customCinemaSources],
  );

  useEffect(() => {
    if (!isAdmin) return;
    ensureNightBadgeMemoryHydrated();
    return subscribeNightBadgeMemoryHydrated(() => {
      setCinemaNightTick((v) => v + 1);
    });
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin || !secretVodRuntimeCache.isUnlocked || customCinemaSources.length === 0) {
      return;
    }
    const pending: VodNightBatchCandidate[] = [];
    for (const src of customCinemaSources.slice(0, 28)) {
      const mType = src.cinemaMeta?.mediaType === 'series' ? 'series' : 'vod';
      const memStatus = lookupVodNightMemoryStatus({
        kind: mType,
        name: src.name,
        year: src.cinemaMeta?.year,
        tmdbId: src.cinemaMeta?.tmdbId,
      });
      if (memStatus !== undefined) continue;
      const lKey = buildVodNightLookupKey({
        kind: mType,
        name: src.name,
        year: src.cinemaMeta?.year,
        tmdbId: src.cinemaMeta?.tmdbId,
      });
      pending.push({
        lookupKey: lKey,
        title: src.name,
        year: src.cinemaMeta?.year,
        kind: mType,
        tmdbId: src.cinemaMeta?.tmdbId,
        poster: src.cinemaMeta?.poster,
        plot: src.cinemaMeta?.overview,
      });
    }
    if (pending.length === 0) return;

    let cancelled = false;
    void (async () => {
      for (let i = 0; i < pending.length; i += 14) {
        if (cancelled || !secretVodRuntimeCache.isUnlocked) break;
        await fetchVodNightBadgesBatchClient(pending.slice(i, i + 14));
        if (!cancelled) setCinemaNightTick((v) => v + 1);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [customCinemaSources, isAdmin]);

  const continueWatchingItems = useMemo(() => {
    const out: Array<{ source: StreamSource; progress: CinemaWatchProgress }> = [];
    const sorted = Object.values(progressMap).sort((a, b) => b.updatedAt - a.updatedAt);

    for (const entry of sorted) {
      const matched =
        (entry.customSourceId ? sourceByIdMap.get(entry.customSourceId) : undefined) ??
        customCinemaSources.find(
          (s) => getCinemaItemKey(customSourceToCatalogItem(s)) === entry.itemKey,
        );
      if (matched) {
        out.push({ source: matched, progress: entry });
      }
      if (out.length >= 10) break;
    }
    return out;
  }, [customCinemaSources, progressMap, sourceByIdMap]);

  const detailSource = useMemo(
    () => (detailSourceId ? sourceByIdMap.get(detailSourceId) ?? null : null),
    [detailSourceId, sourceByIdMap],
  );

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

    if (!parsedItems.some((item) => item.season !== null)) return null;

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

  function launchSourceVariant(
    source: StreamSource,
    variantIdx: number,
    resumeSec = 0,
  ) {
    const urls = source.urls && source.urls.length > 0 ? source.urls : [source.url];
    const safeIdx = variantIdx >= 0 && variantIdx < urls.length ? variantIdx : 0;
    const labels = urls.map((_, idx) =>
      getSourceVariantLabel(idx, source.cinemaMeta?.variantLabels),
    );
    const chosenLabel = labels[safeIdx] ?? '';
    const se = parseSeasonEpisodeTag(chosenLabel);
    const catItem = customSourceToCatalogItem(source);
    const itemKey = getCinemaItemKey(catItem);

    const displayTitle =
      source.cinemaMeta?.mediaType === 'series' && chosenLabel
        ? `${source.name} • ${chosenLabel}`
        : source.name;

    onLaunchCinemaPlayback({
      itemKey,
      imdbId: source.cinemaMeta?.imdbId,
      tmdbId: source.cinemaMeta?.tmdbId,
      customSourceId: source.id,
      mediaType: source.cinemaMeta?.mediaType ?? 'movie',
      title: source.name,
      displayTitle,
      poster: source.cinemaMeta?.poster,
      backdrop: source.cinemaMeta?.backdrop,
      year: source.cinemaMeta?.year,
      rating: source.cinemaMeta?.rating,
      season: se?.season,
      episode: se?.episode,
      episodeTitle: chosenLabel,
      urls,
      variantLabels: labels,
      subtitles: source.cinemaMeta?.subtitles,
      selectedVariantIndex: safeIdx,
      resumePositionSec: resumeSec,
    });
  }

  useEffect(() => {
    if (isEditorOpen || isVodImportOpen) return;

    function handleKeys(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if (detailSourceId) {
        if (isRemoteBackKey(event)) {
          event.preventDefault();
          setDetailSourceId(null);
        }
        return;
      }

      if (isRemoteBackKey(event)) {
        event.preventDefault();
        onSwitchToLiveTv();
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

    window.addEventListener('keydown', handleKeys);
    return () => window.removeEventListener('keydown', handleKeys);
  }, [detailSourceId, filteredSources, focusedCardIndex, isEditorOpen, isVodImportOpen, onSwitchToLiveTv]);

  async function handleEditorSubmit(payload: CinemaEditorSubmitPayload): Promise<boolean> {
    setIsSavingItem(true);
    const ok = await onSaveCinemaItem(payload);
    setIsSavingItem(false);
    return ok;
  }

  async function handleBulkImportSubmit(items: BulkCinemaImportItem[]): Promise<number> {
    setIsImportingBatch(true);
    const count = await onBulkImportCinemaItems(items);
    setIsImportingBatch(false);
    if (count > 0) {
      setArchiveNotice(`✓ ${count} film/dizi kisisel sinema arsivine eklendi.`);
    }
    return count;
  }

  async function handleExecuteBulkClear(onlyFiltered: boolean) {
    if (isClearingArchive) return;
    const targets = onlyFiltered ? filteredSources : customCinemaSources;
    const ids = targets.map((s) => s.id);
    if (ids.length === 0 && onlyFiltered) return;

    setIsClearingArchive(true);
    setArchiveNotice('⏳ Sinema arsivi temizleniyor...');
    const res = await onBulkDeleteCinemaItems(ids, !onlyFiltered);
    setIsClearingArchive(false);
    setIsConfirmingClearOpen(false);
    setDetailSourceId(null);

    if (!res.ok) {
      setArchiveNotice(`⚠️ Silme islemi tamamlanamadi: ${res.errorMessage || 'Bilinmeyen hata'}`);
      return;
    }

    if (!onlyFiltered) {
      setFilterTab('all');
      setSelectedGenre('all');
      setSearchQuery('');
      setArchiveNotice(
        `✓ ${res.deletedCount} kayit silindi; Sinema vitrini ve izleme gecmisi tamamen bosaltildi.`,
      );
    } else {
      setArchiveNotice(`✓ Secili filtredeki ${res.deletedCount} kayit silindi.`);
    }
  }

  return (
    <div
      ref={cinemaScrollRef}
      onScroll={(e) => setShowCinemaScrollTop(e.currentTarget.scrollTop > 220)}
      className={`h-screen overflow-y-auto overflow-x-hidden text-zinc-100 ${
        isTvMode ? 'bg-black' : 'bg-zinc-950'
      }`}
    >
      {/* Ust Navigasyon: Canli TV | Sinema (Kisisel Arsiv) | IPTV */}
      <header className={`sticky top-0 z-30 border-b border-zinc-800/90 px-3 py-2.5 sm:px-6 ${isTvMode ? 'bg-black/95' : 'bg-zinc-950/95'}`}>
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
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
                🎬 Sinema ({customCinemaSources.length})
              </button>
              <button
                type="button"
                onClick={onSwitchToIptv}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-zinc-900 hover:text-emerald-200"
              >
                📡 IPTV
              </button>
            </div>

            {onResumeActivePlayer && hasActiveCinemaSession && (
              <button
                type="button"
                onClick={onResumeActivePlayer}
                className="rounded-xl border border-cyan-400/60 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-100 transition hover:border-cyan-300"
              >
                ▶ Oynaticiya Don
              </button>
            )}

            {onLockSecretSession && (
              <button
                type="button"
                onClick={onLockSecretSession}
                className="rounded-xl border border-rose-400/75 bg-rose-500/20 px-2.5 py-1.5 text-xs font-bold text-rose-100 transition hover:bg-rose-500 hover:text-white"
                title="Gizli PIN oturumunu hemen kilitle ve Sinema bolumunu gizle"
              >
                🔒 Gizliyi Kilitle
              </button>
            )}
          </div>

          <div className="relative min-w-[210px] max-w-md flex-1">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Kisisel arsivimde ara (film, dizi, tur, etiket)..."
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
                title="Secili bir .m3u dosyasindaki filmleri kisisel arsive kaydet"
              >
                📥 Arsive .M3U Aktar
              </button>
              {customCinemaSources.length > 0 && (
                <button
                  type="button"
                  disabled={isClearingArchive}
                  onClick={() => setIsConfirmingClearOpen((v) => !v)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition disabled:opacity-50 ${
                    isConfirmingClearOpen
                      ? 'border-rose-400 bg-rose-500/25 text-rose-100'
                      : 'border-rose-500/50 bg-rose-950/40 text-rose-200 hover:border-rose-400 hover:bg-rose-500/20'
                  }`}
                  title="Yuklenen M3U filmlerini ve kisisel sinema arsivini tek tikla bosalt"
                >
                  🗑️ Arsivi Bosalt ({customCinemaSources.length})
                </button>
              )}
            </div>
          )}
        </div>

        {isAdmin && isConfirmingClearOpen && customCinemaSources.length > 0 && (
          <div className="mx-auto mt-2.5 flex max-w-[1600px] flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/55 bg-rose-950/35 px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-rose-100">
              ⚠️ Sinema vitrinindeki kayitlari kalici olarak silmek istiyor musunuz? (Canli TV ve IPTV sunuculariniza dokunulmaz)
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {filteredSources.length > 0 &&
                filteredSources.length < customCinemaSources.length && (
                  <button
                    type="button"
                    disabled={isClearingArchive}
                    onClick={() => void handleExecuteBulkClear(true)}
                    className="rounded-lg border border-amber-400/70 bg-amber-500/20 px-3 py-1.5 font-bold text-amber-100 hover:bg-amber-500/30 disabled:opacity-50"
                  >
                    {isClearingArchive
                      ? 'Siliniyor...'
                      : `🗑️ Sadece Filtrelenenleri Sil (${filteredSources.length})`}
                  </button>
                )}
              <button
                type="button"
                disabled={isClearingArchive}
                onClick={() => void handleExecuteBulkClear(false)}
                className="rounded-lg bg-rose-500 px-3.5 py-1.5 font-extrabold text-white hover:bg-rose-400 disabled:opacity-50"
              >
                {isClearingArchive
                  ? '⏳ Bosaltiliyor...'
                  : `💥 Evet, Tumunu Bosalt (${customCinemaSources.length})`}
              </button>
              <button
                type="button"
                disabled={isClearingArchive}
                onClick={() => setIsConfirmingClearOpen(false)}
                className="rounded-lg border border-zinc-700 bg-black px-3 py-1.5 font-semibold text-zinc-300 hover:border-zinc-500 hover:text-white"
              >
                Vazgec
              </button>
            </div>
          </div>
        )}

        {archiveNotice && (
          <div className="mx-auto mt-2 flex max-w-[1600px] items-center justify-between gap-2 rounded-xl border border-purple-400/40 bg-purple-950/25 px-3.5 py-2 text-xs text-purple-100">
            <span>{archiveNotice}</span>
            <button
              type="button"
              onClick={() => setArchiveNotice('')}
              className="rounded px-1.5 py-0.5 text-zinc-400 hover:text-white"
            >
              ✕
            </button>
          </div>
        )}

        {customCinemaSources.length > 0 && (
          <div className="mx-auto mt-2.5 flex max-w-[1600px] flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'all', label: `Arsivim (${customCinemaSources.length})` },
                { key: 'movie', label: '🎬 Filmler' },
                { key: 'series', label: '📺 Diziler' },
                { key: 'favorites', label: `★ Favorilerim (${watchlist.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilterTab(tab.key)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  filterTab === tab.key
                    ? 'border-purple-400 bg-purple-500/20 text-purple-100'
                    : 'border-zinc-800 bg-black/70 text-zinc-300 hover:border-zinc-600 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}

            {allGenres.length > 0 && <span className="mx-1 text-zinc-700">|</span>}

            {allGenres.map((genre) => (
              <button
                key={genre}
                type="button"
                onClick={() => setSelectedGenre((prev) => (prev === genre ? 'all' : genre))}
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
        )}
      </header>

      <div className="mx-auto max-w-[1600px] space-y-7 px-3 py-5 sm:px-6">
        {/* Bos Kisisel Arsiv Karsilama Ekrani */}
        {customCinemaSources.length === 0 && (
          <div className="rounded-2xl border border-purple-500/30 bg-gradient-to-br from-zinc-900 via-zinc-950 to-black p-6 text-center sm:p-10">
            <p className="text-3xl">🎬</p>
            <h2 className="mt-2 text-lg font-bold text-white sm:text-xl">
              Sana Ozel Sinema Arsivin
            </h2>
            <p className="mx-auto mt-1.5 max-w-xl text-xs leading-relaxed text-zinc-400 sm:text-sm">
              Dis katalog ve calismayan oto-sunucu karmasasi temizlendi. Buraya sadece kendi
              yakaladigin veya sectigin film ve dizileri ekleyebilirsin; gecici M3U ve Telegram/Forum
              sunucularini gezmek icin ise ustteki <strong>📡 IPTV</strong> ekranini kullanabilirsin.
            </p>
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
                onClick={onSwitchToIptv}
                className="rounded-xl border border-emerald-400/60 bg-emerald-500/15 px-4 py-2.5 text-xs font-semibold text-emerald-100 transition hover:border-emerald-300 sm:text-sm"
              >
                📡 IPTV &amp; M3U Gezginine Gec
              </button>
            </div>
          </div>
        )}

        {/* Izlemeye Devam Et Rafi */}
        {continueWatchingItems.length > 0 && !searchQuery.trim() && filterTab === 'all' && (
          <section className="space-y-3">
            <h2 className="text-sm font-bold tracking-wide text-zinc-200 sm:text-base">
              ▶️ Izlemeye Devam Et
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {continueWatchingItems.map(({ source, progress }) => {
                const pct =
                  progress.durationSec > 0
                    ? Math.min(
                        98,
                        Math.max(4, Math.round((progress.positionSec / progress.durationSec) * 100)),
                      )
                    : 0;
                return (
                  <div
                    key={`cw-${progress.itemKey}`}
                    onClick={() =>
                      launchSourceVariant(source, progress.variantIndex, progress.positionSec)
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
                          loading="lazy" decoding="async"
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="truncate text-xs font-bold text-white sm:text-sm">
                        {source.name}
                      </p>
                      <p className="truncate text-[11px] text-zinc-400">
                        {formatRemainingMinutesLabel(progress)}
                      </p>
                      {pct > 0 && (
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                          <div
                            className="h-full rounded-full bg-cyan-400"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onClearProgress(progress.itemKey);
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

        {/* Kisisel Poster Izgarasi */}
        {customCinemaSources.length > 0 && (
          <section className="space-y-3">
            {filteredSources.length === 0 ? (
              <p className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 py-10 text-center text-xs text-zinc-400 sm:text-sm">
                Bu filtreye uygun kayit bulunamadi.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {filteredSources.map((source, idx) => {
                  const meta = source.cinemaMeta;
                  const catItem = customSourceToCatalogItem(source);
                  const itemKey = getCinemaItemKey(catItem);
                  const prog = progressMap[itemKey];
                  const progPct =
                    prog && prog.durationSec > 0
                      ? Math.min(
                          98,
                          Math.max(4, Math.round((prog.positionSec / prog.durationSec) * 100)),
                        )
                      : 0;
                  const isFav = watchlistKeySet.has(itemKey);
                  const isFocused = focusedCardIndex === idx;
                  const streamCount = source.urls?.length ?? 1;
                  const primaryTag = meta?.variantLabels?.[0] ?? '';
                  const cinNightBadge =
                    isAdmin && secretVodRuntimeCache.isUnlocked && cinemaNightTick >= 0
                      ? lookupVodNightMemoryStatus({
                          kind: meta?.mediaType === 'series' ? 'series' : 'vod',
                          name: source.name,
                          year: meta?.year,
                          tmdbId: meta?.tmdbId,
                        }) ?? null
                      : null;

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
                            loading="lazy" decoding="async"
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

                        <div className="absolute inset-x-2 top-2 flex items-start justify-between gap-1">
                          <div className="flex flex-col items-start gap-1">
                            {meta?.rating && (
                              <span className="rounded-md border border-amber-400/40 bg-zinc-950/85 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                                ★ {meta.rating}
                              </span>
                            )}
                            {cinNightBadge && (
                              <span
                                title={`${cinNightBadge.badge} • ${cinNightBadge.shieldTags.join(' • ')}`}
                                className={`rounded-md border px-1.5 py-0.5 text-[9.5px] font-extrabold shadow ${getNightBadgeVisualClasses(
                                  cinNightBadge.tier,
                                )}`}
                              >
                                {cinNightBadge.badge}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleWatchlist(catItem);
                              }}
                              className={`rounded-md bg-zinc-950/80 px-1.5 py-0.5 text-xs transition ${
                                isFav
                                  ? 'text-amber-400'
                                  : 'text-zinc-400 opacity-85 hover:text-amber-300'
                              }`}
                              title={isFav ? 'Favorilerden cikar' : 'Favorilere ekle'}
                            >
                              {isFav ? '★' : '☆'}
                            </button>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void onDeleteCustomCinemaItem(source.id);
                                }}
                                className="rounded-md bg-zinc-950/80 px-1.5 py-0.5 text-xs text-zinc-400 opacity-0 transition group-hover:opacity-100 hover:bg-rose-500/25 hover:text-rose-300 focus:opacity-100"
                                title="Bu kaydi arsivden sil"
                              >
                                ✕
                              </button>
                            )}
                          </div>
                        </div>

                        {meta?.mediaType === 'series' ? (
                          <span className="absolute bottom-2.5 left-2 rounded bg-purple-500/90 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-zinc-950">
                            Dizi • {streamCount} B
                          </span>
                        ) : (
                          primaryTag && (
                            <span className="absolute bottom-2.5 left-2 max-w-[85%] truncate rounded border border-cyan-400/40 bg-zinc-950/90 px-1.5 py-0.5 text-[9.5px] font-semibold text-cyan-200">
                              {primaryTag}
                            </span>
                          )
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

      {/* Detay & Bolum / Kaynak Secim Cekmecesi */}
      {detailSource && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/85 p-3 sm:p-6"
          onClick={() => setDetailSourceId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-700/90 bg-zinc-950 text-zinc-100 shadow-2xl"
          >
            <div
              className={`relative min-h-[175px] shrink-0 overflow-hidden bg-gradient-to-r sm:min-h-[210px] ${getPosterFallbackGradient(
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
                className="absolute right-3.5 top-3.5 z-20 rounded-xl border border-white/15 bg-zinc-950/85 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-white/40 hover:text-white"
              >
                ✕ Kapat
              </button>

              <div className="relative z-10 flex items-end gap-4 p-4 pt-10 sm:p-6">
                {detailSource.cinemaMeta?.poster && (
                  <img
                    src={detailSource.cinemaMeta.poster}
                    alt={detailSource.name}
                    className="hidden h-32 w-22 shrink-0 rounded-xl border border-white/15 object-cover shadow-xl sm:block"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded border border-purple-400/50 bg-purple-500/20 px-2 py-0.5 text-[10px] font-bold text-purple-200">
                      {detailSource.cinemaMeta?.mediaType === 'series' ? 'DIZI' : 'FILM'}
                    </span>
                    {detailSource.cinemaMeta?.rating && (
                      <span className="rounded border border-amber-400/50 bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-200">
                        ★ {detailSource.cinemaMeta.rating}
                      </span>
                    )}
                    {detailSource.cinemaMeta?.year && (
                      <span className="text-zinc-300">{detailSource.cinemaMeta.year}</span>
                    )}
                    {detailSource.cinemaMeta?.runtime && (
                      <span className="text-zinc-300">• {detailSource.cinemaMeta.runtime}</span>
                    )}
                  </div>
                  <h2 className="text-xl font-extrabold text-white sm:text-2xl">
                    {detailSource.name}
                  </h2>
                </div>
              </div>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
              {detailSource.cinemaMeta?.overview && (
                <p className="text-xs leading-relaxed text-zinc-300 sm:text-sm">
                  {detailSource.cinemaMeta.overview}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/90 pt-3">
                <h3 className="text-sm font-bold text-white">
                  {detailSeriesSeasons ? '📺 Sezon & Bolumler' : '▶ Kayitli Yayin Kaynaklarim'}
                </h3>

                {isAdmin && (
                  <div className="flex items-center gap-1.5">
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
                        void onDeleteCustomCinemaItem(idToDelete);
                      }}
                      className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-400 hover:border-rose-400 hover:text-rose-300"
                    >
                      Sil
                    </button>
                  </div>
                )}
              </div>

              {detailSeriesSeasons && detailSeriesSeasons.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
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
                  const itemKey = getCinemaItemKey(customSourceToCatalogItem(detailSource));
                  const savedProg = progressMap[itemKey];
                  const hasResume =
                    savedProg &&
                    savedProg.variantIndex === streamItem.variantIndex &&
                    savedProg.positionSec >= 15;
                  const isDirect = isDirectMediaUrl(streamItem.url);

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
                              isDirect
                                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                                : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                            }`}
                          >
                            {isDirect ? 'Dahili Video (HLS/MP4)' : 'Web Embed'}
                          </span>
                        </div>
                        {hasResume && savedProg && (
                          <p className="mt-0.5 text-[11px] text-cyan-300">
                            Kaldigin yer: {formatDurationClock(savedProg.positionSec)} /{' '}
                            {formatDurationClock(savedProg.durationSec)}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {hasResume && savedProg && (
                          <button
                            type="button"
                            onClick={() => {
                              const target = detailSource;
                              setDetailSourceId(null);
                              launchSourceVariant(
                                target,
                                streamItem.variantIndex,
                                savedProg.positionSec,
                              );
                            }}
                            className="rounded-lg bg-cyan-400 px-3.5 py-1.5 text-xs font-bold text-zinc-950 hover:bg-cyan-300"
                          >
                            ▶ Devam ({formatDurationClock(savedProg.positionSec)})
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            const target = detailSource;
                            setDetailSourceId(null);
                            launchSourceVariant(target, streamItem.variantIndex, 0);
                          }}
                          className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                            hasResume
                              ? 'border border-zinc-700 bg-zinc-950 text-zinc-200 hover:border-zinc-500'
                              : 'bg-purple-400 text-zinc-950 hover:bg-purple-300'
                          }`}
                        >
                          {hasResume ? '↺ Bastan' : '▶ Izle'}
                        </button>

                        {canCastToTv && (
                          <button
                            type="button"
                            onClick={() => {
                              const urls = detailSource.urls?.length
                                ? detailSource.urls
                                : [detailSource.url];
                              onCastCinemaStreamToTv({
                                urls,
                                title: detailSource.name,
                                variantIndex: streamItem.variantIndex,
                              });
                            }}
                            className="rounded-lg border border-emerald-500/55 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-200 hover:border-emerald-400"
                            title="Dogrudan TV ekranina gonder"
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
      )}

      {isEditorOpen && (
        <CinemaEditorModal
          editingSource={editingSource}
          isSaving={isSavingItem}
          onClose={() => setIsEditorOpen(false)}
          onSubmit={handleEditorSubmit}
        />
      )}

      {showCinemaScrollTop && (
        <button
          type="button"
          onClick={() => {
            window.scrollTo(0, 0);
            cinemaScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="fixed bottom-5 right-5 z-40 rounded-2xl border border-purple-400/80 bg-zinc-950/95 px-4 py-2.5 text-xs font-extrabold text-purple-200 shadow-2xl transition hover:border-purple-300 hover:bg-purple-500 hover:text-zinc-950"
          title="Sinema vitrininin en ustune cik"
        >
          ⬆️ En Uste Cik
        </button>
      )}

      {isVodImportOpen && (
        <CinemaVodImportModal
          isImporting={isImportingBatch}
          onClose={() => setIsVodImportOpen(false)}
          onImportItems={handleBulkImportSubmit}
        />
      )}
    </div>
  );
}
