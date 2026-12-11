import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CinemaMediaType, CinemaSubtitleTrack, StreamSource } from '../types/stream';
import {
  buildAutoEmbedServersForImdb,
  CINEMETA_GENRE_OPTIONS,
  customSourceToCatalogItem,
  fetchCinemaMetadataDetails,
  fetchLiveImdbCatalog,
  formatDurationClock,
  formatRemainingMinutesLabel,
  getAutoEmbedServersEnabled,
  getCinemaItemKey,
  getPosterFallbackGradient,
  loadStremioAddons,
  parseSeasonEpisodeTag,
  queryInstalledStremioAddonStreams,
  resolveNumericTmdbIdForImdb,
  searchCinemaCatalog,
  type CinemaCatalogSearchItem,
  type CinemaEpisodeItem,
  type CinemaWatchlistEntry,
  type CinemaWatchProgress,
  type ResolvedCinemaStreamOption,
} from '../utils/cinemaHelpers';
import { normalizeSearchText } from '../utils/favorites';
import { getSourceVariantLabel, isDirectMediaUrl } from '../utils/streamHelpers';
import { CinemaAddonsModal } from './CinemaAddonsModal';
import {
  CinemaEditorModal,
  type CinemaEditorSubmitPayload,
} from './CinemaEditorModal';
import {
  CinemaVodImportModal,
  type BulkCinemaImportItem,
} from './CinemaVodImportModal';

type CatalogTabKey =
  | 'popular-movies'
  | 'top-movies'
  | 'popular-series'
  | 'top-series'
  | 'watchlist'
  | 'custom';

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
  onSaveCinemaItem: (payload: CinemaEditorSubmitPayload) => Promise<boolean>;
  onBulkImportCinemaItems: (items: BulkCinemaImportItem[]) => Promise<number>;
  onDeleteCustomCinemaItem: (sourceId: string) => Promise<void>;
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
  onSaveCinemaItem,
  onBulkImportCinemaItems,
  onDeleteCustomCinemaItem,
}: CinemaHubSectionProps) {
  const [activeTab, setActiveTab] = useState<CatalogTabKey>('popular-movies');
  const [selectedGenre, setSelectedGenre] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [catalogItems, setCatalogItems] = useState<CinemaCatalogSearchItem[]>([]);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMoreCatalog, setHasMoreCatalog] = useState(false);

  const [searchItems, setSearchItems] = useState<CinemaCatalogSearchItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  const [detailItem, setDetailItem] = useState<CinemaCatalogSearchItem | null>(null);
  const [isLoadingDetailMeta, setIsLoadingDetailMeta] = useState(false);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [selectedEpisode, setSelectedEpisode] = useState<CinemaEpisodeItem | null>(null);
  const [addonStreams, setAddonStreams] = useState<ResolvedCinemaStreamOption[]>([]);
  const [addonP2pSkipped, setAddonP2pSkipped] = useState(0);
  const [isLoadingAddons, setIsLoadingAddons] = useState(false);

  const [configVersion, setConfigVersion] = useState(0);
  const [isAddonsModalOpen, setIsAddonsModalOpen] = useState(false);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingCustomSource, setEditingCustomSource] = useState<StreamSource | null>(null);
  const [prefillForEditor, setPrefillForEditor] = useState<CinemaCatalogSearchItem | null>(null);
  const [isSavingItem, setIsSavingItem] = useState(false);

  const [isVodImportOpen, setIsVodImportOpen] = useState(false);
  const [isImportingBatch, setIsImportingBatch] = useState(false);
  const [focusedCardIndex, setFocusedCardIndex] = useState<number>(-1);

  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  const watchlistKeySet = useMemo(
    () => new Set(watchlist.map((w) => w.key)),
    [watchlist],
  );

  const customByImdbMap = useMemo(() => {
    const map = new Map<string, StreamSource>();
    for (const src of customCinemaSources) {
      const imdb = src.cinemaMeta?.imdbId?.trim().toLowerCase();
      if (imdb && /^tt\d+$/i.test(imdb)) {
        map.set(imdb, src);
      }
    }
    return map;
  }, [customCinemaSources]);

  const installedAddonCount = useMemo(
    () => loadStremioAddons().filter((a) => a.enabled).length,
    [configVersion],
  );

  const autoEmbedEnabled = useMemo(
    () => getAutoEmbedServersEnabled(),
    [configVersion],
  );

  const isLiveCatalogTab =
    activeTab === 'popular-movies' ||
    activeTab === 'top-movies' ||
    activeTab === 'popular-series' ||
    activeTab === 'top-series';

  const tabCatalogConfig = useMemo((): {
    mediaType: CinemaMediaType;
    catalogId: 'top' | 'imdbRating';
  } => {
    if (activeTab === 'top-movies') return { mediaType: 'movie', catalogId: 'imdbRating' };
    if (activeTab === 'popular-series') return { mediaType: 'series', catalogId: 'top' };
    if (activeTab === 'top-series') return { mediaType: 'series', catalogId: 'imdbRating' };
    return { mediaType: 'movie', catalogId: 'top' };
  }, [activeTab]);

  useEffect(() => {
    if (!isLiveCatalogTab) return;
    let cancelled = false;
    setIsLoadingCatalog(true);

    void (async () => {
      const res = await fetchLiveImdbCatalog({
        mediaType: tabCatalogConfig.mediaType,
        catalogId: tabCatalogConfig.catalogId,
        genre: selectedGenre,
        skip: 0,
      });
      if (cancelled) return;
      setCatalogItems(res.items);
      setHasMoreCatalog(res.hasMore);
      setIsLoadingCatalog(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [isLiveCatalogTab, tabCatalogConfig, selectedGenre]);

  async function handleLoadMoreCatalog() {
    if (!isLiveCatalogTab || isLoadingMore || isLoadingCatalog) return;
    setIsLoadingMore(true);
    const res = await fetchLiveImdbCatalog({
      mediaType: tabCatalogConfig.mediaType,
      catalogId: tabCatalogConfig.catalogId,
      genre: selectedGenre,
      skip: catalogItems.length,
    });
    setIsLoadingMore(false);

    if (res.items.length === 0) {
      setHasMoreCatalog(false);
      return;
    }

    setCatalogItems((prev) => {
      const seen = new Set(prev.map((item) => getCinemaItemKey(item)));
      const appended = [...prev];
      for (const item of res.items) {
        const k = getCinemaItemKey(item);
        if (!seen.has(k)) {
          seen.add(k);
          appended.push(item);
        }
      }
      return appended;
    });
    setHasMoreCatalog(res.hasMore);
  }

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchItems([]);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        const remoteResults = await searchCinemaCatalog(q, 'all');
        if (cancelled) return;

        const normQ = normalizeSearchText(q);
        const localCustomMatches = customCinemaSources
          .filter((s) => normalizeSearchText(s.name).includes(normQ))
          .map(customSourceToCatalogItem);

        const combined: CinemaCatalogSearchItem[] = [];
        const seen = new Set<string>();
        for (const item of [...localCustomMatches, ...remoteResults]) {
          const key = getCinemaItemKey(item);
          if (seen.has(key)) continue;
          seen.add(key);
          combined.push(item);
        }
        setSearchItems(combined);
        setIsSearching(false);
      })();
    }, 420);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, customCinemaSources]);

  const displayedGridItems = useMemo((): CinemaCatalogSearchItem[] => {
    if (searchQuery.trim()) {
      return searchItems;
    }
    if (activeTab === 'watchlist') {
      return watchlist.map((w) => ({
        id: w.imdbId || w.customSourceId || w.key,
        tmdbId: w.tmdbId,
        imdbId: w.imdbId,
        customSourceId: w.customSourceId,
        mediaType: w.mediaType,
        title: w.title,
        year: w.year,
        rating: w.rating,
        runtime: '',
        genres: w.genres,
        poster: w.poster,
        backdrop: w.backdrop,
        overview: '',
        cast: '',
        director: '',
      }));
    }
    if (activeTab === 'custom') {
      return customCinemaSources.map(customSourceToCatalogItem);
    }
    return catalogItems;
  }, [activeTab, catalogItems, customCinemaSources, searchItems, searchQuery, watchlist]);

  const continueWatchingList = useMemo(() => {
    return Object.values(progressMap)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 10);
  }, [progressMap]);

  const heroItem = useMemo((): CinemaCatalogSearchItem | null => {
    if (searchQuery.trim()) return null;
    const withBg = displayedGridItems.find((i) => Boolean(i.backdrop));
    return withBg ?? displayedGridItems[0] ?? null;
  }, [displayedGridItems, searchQuery]);

  const openDetailForCard = useCallback(
    (card: CinemaCatalogSearchItem) => {
      setDetailItem(card);
      setAddonStreams([]);
      setAddonP2pSkipped(0);
      setSelectedEpisode(null);

      if (!card.imdbId && card.customSourceId) {
        setIsLoadingDetailMeta(false);
        return;
      }

      setIsLoadingDetailMeta(true);
      void (async () => {
        const enriched = await fetchCinemaMetadataDetails(card, '');
        setDetailItem((current) => {
          if (!current || getCinemaItemKey(current) !== getCinemaItemKey(card)) {
            return current;
          }
          return enriched;
        });
        setIsLoadingDetailMeta(false);

        if (
          enriched.mediaType === 'series' &&
          enriched.episodes &&
          enriched.episodes.length > 0
        ) {
          const itemKey = getCinemaItemKey(enriched);
          const savedProg = progressMap[itemKey];
          const matchedSavedEp =
            savedProg &&
            typeof savedProg.season === 'number' &&
            typeof savedProg.episode === 'number'
              ? enriched.episodes.find(
                  (ep) =>
                    ep.season === savedProg.season && ep.episode === savedProg.episode,
                )
              : null;
          const firstRegular =
            enriched.episodes.find((ep) => ep.season > 0) ?? enriched.episodes[0];
          const chosenEp = matchedSavedEp ?? firstRegular;
          setSelectedSeason(chosenEp.season);
          setSelectedEpisode(chosenEp);
        }
      })();
    },
    [progressMap],
  );

  const detailSeasons = useMemo(() => {
    if (!detailItem || detailItem.mediaType !== 'series') return [];
    const eps = detailItem.episodes ?? [];
    if (eps.length === 0) return [];

    const map = new Map<number, CinemaEpisodeItem[]>();
    for (const ep of eps) {
      const list = map.get(ep.season) ?? [];
      list.push(ep);
      map.set(ep.season, list);
    }

    return Array.from(map.entries())
      .sort((a, b) => {
        if (a[0] === 0 && b[0] !== 0) return 1;
        if (b[0] === 0 && a[0] !== 0) return -1;
        return a[0] - b[0];
      })
      .map(([season, episodes]) => ({
        season,
        label: season === 0 ? 'Ozel Bolumler' : `${season}. Sezon`,
        episodes,
      }));
  }, [detailItem]);

  useEffect(() => {
    if (!detailItem || !detailItem.imdbId) {
      setAddonStreams([]);
      setAddonP2pSkipped(0);
      setIsLoadingAddons(false);
      return;
    }
    if (detailItem.mediaType === 'series' && !selectedEpisode) {
      return;
    }
    if (loadStremioAddons().filter((a) => a.enabled).length === 0) {
      setAddonStreams([]);
      setAddonP2pSkipped(0);
      setIsLoadingAddons(false);
      return;
    }

    let cancelled = false;
    setIsLoadingAddons(true);

    void (async () => {
      const res = await queryInstalledStremioAddonStreams({
        mediaType: detailItem.mediaType,
        imdbId: detailItem.imdbId,
        season: selectedEpisode?.season,
        episode: selectedEpisode?.episode,
      });
      if (cancelled) return;
      setAddonStreams(res.streams);
      setAddonP2pSkipped(res.p2pSkippedCount);
      setIsLoadingAddons(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [detailItem, selectedEpisode, configVersion]);

  const linkedCustomSource = useMemo((): StreamSource | null => {
    if (!detailItem) return null;
    if (detailItem.customSourceId) {
      return (
        customCinemaSources.find((s) => s.id === detailItem.customSourceId) ?? null
      );
    }
    if (detailItem.imdbId) {
      return customByImdbMap.get(detailItem.imdbId.toLowerCase()) ?? null;
    }
    return null;
  }, [customByImdbMap, customCinemaSources, detailItem]);

  const resolvedStreamOptions = useMemo((): ResolvedCinemaStreamOption[] => {
    if (!detailItem) return [];
    const options: ResolvedCinemaStreamOption[] = [];
    const seenUrls = new Set<string>();

    if (linkedCustomSource) {
      const urls =
        linkedCustomSource.urls && linkedCustomSource.urls.length > 0
          ? linkedCustomSource.urls
          : [linkedCustomSource.url];
      const labels = linkedCustomSource.cinemaMeta?.variantLabels ?? [];
      const subs = linkedCustomSource.cinemaMeta?.subtitles;

      urls.forEach((u, idx) => {
        const lbl = getSourceVariantLabel(idx, labels);
        if (detailItem.mediaType === 'series' && selectedEpisode) {
          const parsedTag = parseSeasonEpisodeTag(lbl);
          if (
            parsedTag &&
            (parsedTag.season !== selectedEpisode.season ||
              parsedTag.episode !== selectedEpisode.episode)
          ) {
            return;
          }
        }
        const key = u.toLowerCase();
        if (seenUrls.has(key)) return;
        seenUrls.add(key);
        options.push({
          label: `⭐ Ozel: ${lbl}`,
          detail: isDirectMediaUrl(u)
            ? 'Dahili Oynatici (HLS / MP4 • Altyazi & Saniye Kayitli)'
            : 'Ozel Web Embed Kaynagi',
          url: u,
          kind: 'custom',
          subtitles: subs,
        });
      });
    }

    for (const addonOpt of addonStreams) {
      const key = addonOpt.url.toLowerCase();
      if (seenUrls.has(key)) continue;
      seenUrls.add(key);
      options.push(addonOpt);
    }

    if (autoEmbedEnabled && (detailItem.imdbId || detailItem.tmdbId)) {
      const autoEmbeds = buildAutoEmbedServersForImdb({
        imdbId: detailItem.imdbId,
        tmdbId: detailItem.tmdbId,
        mediaType: detailItem.mediaType,
        season: selectedEpisode?.season ?? 1,
        episode: selectedEpisode?.episode ?? 1,
      });
      for (const emb of autoEmbeds) {
        const key = emb.url.toLowerCase();
        if (seenUrls.has(key)) continue;
        seenUrls.add(key);
        options.push(emb);
      }
    }

    return options;
  }, [addonStreams, autoEmbedEnabled, configVersion, detailItem, linkedCustomSource, selectedEpisode]);

  function launchStreamOptionFromDetail(optionIndex: number, resumeSec = 0) {
    if (!detailItem || resolvedStreamOptions.length === 0) return;
    const safeIdx =
      optionIndex >= 0 && optionIndex < resolvedStreamOptions.length ? optionIndex : 0;

    const epSuffix =
      detailItem.mediaType === 'series' && selectedEpisode
        ? ` • S${String(selectedEpisode.season).padStart(2, '0')}E${String(
            selectedEpisode.episode,
          ).padStart(2, '0')} (${selectedEpisode.title})`
        : '';

    const mergedSubtitles: CinemaSubtitleTrack[] = [
      ...(linkedCustomSource?.cinemaMeta?.subtitles ?? []),
      ...(resolvedStreamOptions[safeIdx]?.subtitles ?? []),
    ];

    onLaunchCinemaPlayback({
      itemKey: getCinemaItemKey(detailItem),
      imdbId: detailItem.imdbId || undefined,
      tmdbId: detailItem.tmdbId || undefined,
      customSourceId: linkedCustomSource?.id ?? detailItem.customSourceId,
      mediaType: detailItem.mediaType,
      title: detailItem.title,
      displayTitle: `${detailItem.title}${epSuffix}`,
      poster: detailItem.poster || undefined,
      backdrop: detailItem.backdrop || undefined,
      year: detailItem.year || undefined,
      rating: detailItem.rating || undefined,
      season: selectedEpisode?.season,
      episode: selectedEpisode?.episode,
      episodeTitle: selectedEpisode?.title,
      urls: resolvedStreamOptions.map((o) => o.url),
      variantLabels: resolvedStreamOptions.map((o) => o.label),
      subtitles: mergedSubtitles.length > 0 ? mergedSubtitles : undefined,
      selectedVariantIndex: safeIdx,
      resumePositionSec: resumeSec,
    });
    setDetailItem(null);
  }

  async function handleQuickPlayHero(card: CinemaCatalogSearchItem) {
    if (card.mediaType === 'series') {
      openDetailForCard(card);
      return;
    }

    let resolvedTmdb = card.tmdbId || '';
    if (!resolvedTmdb && card.imdbId) {
      resolvedTmdb = await resolveNumericTmdbIdForImdb(card.imdbId, 'movie');
    }

    const customMatch = card.customSourceId
      ? customCinemaSources.find((s) => s.id === card.customSourceId)
      : card.imdbId
      ? customByImdbMap.get(card.imdbId.toLowerCase())
      : undefined;

    const streams: ResolvedCinemaStreamOption[] = [];
    if (customMatch) {
      const urls = customMatch.urls?.length ? customMatch.urls : [customMatch.url];
      urls.forEach((u, idx) => {
        streams.push({
          label: `⭐ Ozel: ${getSourceVariantLabel(
            idx,
            customMatch.cinemaMeta?.variantLabels,
          )}`,
          detail: 'Ozel Kaynak',
          url: u,
          kind: 'custom',
          subtitles: customMatch.cinemaMeta?.subtitles,
        });
      });
    }
    if ((card.imdbId || resolvedTmdb) && autoEmbedEnabled) {
      streams.push(
        ...buildAutoEmbedServersForImdb({
          imdbId: card.imdbId,
          tmdbId: resolvedTmdb,
          mediaType: 'movie',
        }),
      );
    }

    if (streams.length === 0) {
      openDetailForCard(card);
      return;
    }

    const key = getCinemaItemKey(card);
    const savedProg = progressMap[key];

    onLaunchCinemaPlayback({
      itemKey: key,
      imdbId: card.imdbId || undefined,
      tmdbId: resolvedTmdb || undefined,
      customSourceId: customMatch?.id,
      mediaType: 'movie',
      title: card.title,
      displayTitle: card.title,
      poster: card.poster || undefined,
      backdrop: card.backdrop || undefined,
      year: card.year || undefined,
      rating: card.rating || undefined,
      urls: streams.map((s) => s.url),
      variantLabels: streams.map((s) => s.label),
      subtitles: customMatch?.cinemaMeta?.subtitles,
      selectedVariantIndex:
        savedProg && savedProg.variantIndex < streams.length ? savedProg.variantIndex : 0,
      resumePositionSec: savedProg?.positionSec ?? 0,
    });
  }

  async function handleResumeFromShelf(prog: CinemaWatchProgress) {
    let resolvedTmdb = prog.tmdbId || '';
    if (!resolvedTmdb && prog.imdbId) {
      resolvedTmdb = await resolveNumericTmdbIdForImdb(prog.imdbId, prog.mediaType);
    }

    const customMatch = prog.customSourceId
      ? customCinemaSources.find((s) => s.id === prog.customSourceId)
      : prog.imdbId
      ? customByImdbMap.get(prog.imdbId.toLowerCase())
      : undefined;

    const streams: ResolvedCinemaStreamOption[] = [];
    if (customMatch) {
      const urls = customMatch.urls?.length ? customMatch.urls : [customMatch.url];
      urls.forEach((u, idx) => {
        streams.push({
          label: `⭐ Ozel: ${getSourceVariantLabel(
            idx,
            customMatch.cinemaMeta?.variantLabels,
          )}`,
          detail: 'Ozel Kaynak',
          url: u,
          kind: 'custom',
          subtitles: customMatch.cinemaMeta?.subtitles,
        });
      });
    }
    if ((prog.imdbId || resolvedTmdb) && autoEmbedEnabled) {
      streams.push(
        ...buildAutoEmbedServersForImdb({
          imdbId: prog.imdbId || '',
          tmdbId: resolvedTmdb,
          mediaType: prog.mediaType,
          season: prog.season ?? 1,
          episode: prog.episode ?? 1,
        }),
      );
    }

    if (streams.length === 0) {
      openDetailForCard({
        id: prog.imdbId || prog.itemKey,
        tmdbId: resolvedTmdb || undefined,
        imdbId: prog.imdbId || '',
        customSourceId: prog.customSourceId,
        mediaType: prog.mediaType,
        title: prog.title,
        year: prog.year || '',
        rating: prog.rating || '',
        runtime: '',
        genres: [],
        poster: prog.poster || '',
        backdrop: prog.backdrop || '',
        overview: '',
        cast: '',
        director: '',
      });
      return;
    }

    const epSuffix =
      prog.mediaType === 'series' &&
      typeof prog.season === 'number' &&
      typeof prog.episode === 'number'
        ? ` • S${String(prog.season).padStart(2, '0')}E${String(prog.episode).padStart(2, '0')}${
            prog.episodeTitle ? ` (${prog.episodeTitle})` : ''
          }`
        : '';

    onLaunchCinemaPlayback({
      itemKey: prog.itemKey,
      imdbId: prog.imdbId,
      tmdbId: resolvedTmdb || undefined,
      customSourceId: customMatch?.id ?? prog.customSourceId,
      mediaType: prog.mediaType,
      title: prog.title,
      displayTitle: `${prog.title}${epSuffix}`,
      poster: prog.poster,
      backdrop: prog.backdrop,
      year: prog.year,
      rating: prog.rating,
      season: prog.season,
      episode: prog.episode,
      episodeTitle: prog.episodeTitle,
      urls: streams.map((s) => s.url),
      variantLabels: streams.map((s) => s.label),
      subtitles: customMatch?.cinemaMeta?.subtitles,
      selectedVariantIndex:
        prog.variantIndex >= 0 && prog.variantIndex < streams.length ? prog.variantIndex : 0,
      resumePositionSec: prog.positionSec,
    });
  }

  useEffect(() => {
    if (isEditorOpen || isVodImportOpen || isAddonsModalOpen) return;

    function handleCinemaKeys(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if (detailItem) {
        if (event.key === 'Escape' || event.key === 'Backspace') {
          event.preventDefault();
          setDetailItem(null);
        }
        return;
      }

      if (displayedGridItems.length === 0) return;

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
          if (event.key === 'ArrowRight') {
            next = Math.min(displayedGridItems.length - 1, base + 1);
          }
          if (event.key === 'ArrowLeft') next = Math.max(0, base - 1);
          if (event.key === 'ArrowDown') {
            next = Math.min(displayedGridItems.length - 1, base + cols);
          }
          if (event.key === 'ArrowUp') next = Math.max(0, base - cols);
          const item = displayedGridItems[next];
          if (item) {
            const k = getCinemaItemKey(item);
            cardRefs.current[k]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          }
          return next;
        });
        return;
      }

      if (event.key === 'Enter' && focusedCardIndex >= 0) {
        const picked = displayedGridItems[focusedCardIndex];
        if (picked) {
          event.preventDefault();
          openDetailForCard(picked);
        }
      }
    }

    window.addEventListener('keydown', handleCinemaKeys);
    return () => window.removeEventListener('keydown', handleCinemaKeys);
  }, [
    detailItem,
    displayedGridItems,
    focusedCardIndex,
    isAddonsModalOpen,
    isEditorOpen,
    isVodImportOpen,
    openDetailForCard,
  ]);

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
    return count;
  }

  function handleSearchFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
  }

  const detailProgress = detailItem ? progressMap[getCinemaItemKey(detailItem)] : undefined;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="sticky top-0 z-30 border-b border-zinc-800/90 bg-zinc-950/95 px-3 py-2.5 sm:px-6">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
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
                🎬 Sinema (IMDb)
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
          </div>

          <form
            onSubmit={handleSearchFormSubmit}
            className="relative min-w-[210px] max-w-md flex-1"
          >
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="IMDb'de ara (orn: Kill Bill, Schindler's List, Breaking Bad, tt0266697)..."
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
          </form>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsAddonsModalOpen(true)}
              className="rounded-xl border border-purple-400/55 bg-purple-500/15 px-3 py-1.5 text-xs font-semibold text-purple-100 transition hover:border-purple-300"
              title="Stremio manifest.json eklentileri ve otomatik IMDb sunucu ayarlari"
            >
              🧩 Eklentiler{installedAddonCount > 0 ? ` (${installedAddonCount})` : ''}
            </button>

            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setEditingCustomSource(null);
                    setPrefillForEditor(null);
                    setIsEditorOpen(true);
                  }}
                  className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-cyan-400 hover:text-cyan-200"
                  title="Kendi .m3u8 / .mp4 film linkini ozel arsive ekle (Canli TV'den bagimsiz)"
                >
                  ➕ Ozel Link Ekle
                </button>
                <button
                  type="button"
                  onClick={() => setIsVodImportOpen(true)}
                  className="rounded-xl border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-semibold text-zinc-300 transition hover:border-purple-400 hover:text-purple-200"
                  title="Toplu VOD (.m3u) film arsivi aktar"
                >
                  📥 .M3U
                </button>
              </>
            )}
          </div>
        </div>

        <div className="mx-auto mt-2.5 flex max-w-[1600px] flex-col gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'popular-movies', label: '🔥 Populer Filmler' },
                { key: 'top-movies', label: '🏆 IMDb En Iyi Filmler' },
                { key: 'popular-series', label: '📺 Populer Diziler' },
                { key: 'top-series', label: '⭐ IMDb En Iyi Diziler' },
                { key: 'watchlist', label: `★ Listem (${watchlist.length})` },
                ...(customCinemaSources.length > 0 || isAdmin
                  ? [
                      {
                        key: 'custom' as const,
                        label: `📁 Ozel Arsivim (${customCinemaSources.length})`,
                      },
                    ]
                  : []),
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setActiveTab(tab.key);
                  if (searchQuery) setSearchQuery('');
                }}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  !searchQuery.trim() && activeTab === tab.key
                    ? 'border-purple-400 bg-purple-500/20 text-purple-100'
                    : 'border-zinc-800 bg-black/70 text-zinc-300 hover:border-zinc-600 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {isLiveCatalogTab && !searchQuery.trim() && (
            <div className="flex flex-wrap items-center gap-1">
              {CINEMETA_GENRE_OPTIONS.map((g) => (
                <button
                  key={g.value}
                  type="button"
                  onClick={() => setSelectedGenre(g.value)}
                  className={`rounded-lg border px-2.5 py-0.5 text-[11px] font-medium transition ${
                    selectedGenre === g.value
                      ? 'border-cyan-400/75 bg-cyan-500/15 text-cyan-100'
                      : 'border-zinc-800/90 bg-zinc-900/60 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      <div className="mx-auto max-w-[1600px] space-y-7 px-3 py-5 sm:px-6">
        {heroItem && !isLoadingCatalog && (
          <section className="relative overflow-hidden rounded-2xl border border-zinc-800/90 bg-zinc-900">
            <div
              className={`absolute inset-0 bg-gradient-to-r ${getPosterFallbackGradient(
                heroItem.title,
              )}`}
            >
              {(heroItem.backdrop || heroItem.poster) && (
                <img
                  src={heroItem.backdrop || heroItem.poster}
                  alt={heroItem.title}
                  className="h-full w-full object-cover opacity-40"
                  onError={(ev) => {
                    (ev.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/65 to-transparent" />
              <div className="absolute inset-0 bg-gradient-to-r from-zinc-950 via-zinc-950/80 to-transparent" />
            </div>

            <div className="relative z-10 flex flex-col justify-end gap-3 p-5 sm:min-h-[265px] sm:p-8 md:max-w-2xl">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-md border border-purple-400/50 bg-purple-500/20 px-2 py-0.5 text-[11px] font-bold text-purple-200">
                  {heroItem.mediaType === 'series' ? '📺 IMDb DIZI' : '🎬 IMDb FILM'}
                </span>
                {heroItem.rating && (
                  <span className="rounded-md border border-amber-400/50 bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-200">
                    ★ {heroItem.rating}
                  </span>
                )}
                {heroItem.year && <span className="text-zinc-300">{heroItem.year}</span>}
                {heroItem.runtime && <span className="text-zinc-300">• {heroItem.runtime}</span>}
                {heroItem.genres.slice(0, 3).map((g) => (
                  <span
                    key={g}
                    className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-zinc-200"
                  >
                    {g}
                  </span>
                ))}
              </div>

              <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-4xl">
                {heroItem.title}
              </h1>

              {heroItem.overview && (
                <p className="line-clamp-3 text-xs leading-relaxed text-zinc-300 sm:text-sm">
                  {heroItem.overview}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void handleQuickPlayHero(heroItem)}
                  className="rounded-xl bg-white px-5 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-zinc-200 sm:text-sm"
                >
                  {heroItem.mediaType === 'series' ? '📺 Bolumleri Ac' : '▶ Hemen Izle'}
                </button>

                <button
                  type="button"
                  onClick={() => openDetailForCard(heroItem)}
                  className="rounded-xl border border-white/20 bg-zinc-900/85 px-4 py-2.5 text-xs font-semibold text-white transition hover:border-white/40 sm:text-sm"
                >
                  📋 Sunucular &amp; Detay
                </button>

                <button
                  type="button"
                  onClick={() => onToggleWatchlist(heroItem)}
                  className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition sm:text-sm ${
                    watchlistKeySet.has(getCinemaItemKey(heroItem))
                      ? 'border-amber-400 bg-amber-400/15 text-amber-200'
                      : 'border-white/15 bg-zinc-900/75 text-zinc-200 hover:border-amber-400/60'
                  }`}
                >
                  {watchlistKeySet.has(getCinemaItemKey(heroItem))
                    ? '★ Listemde'
                    : '☆ Listeme Ekle'}
                </button>
              </div>
            </div>
          </section>
        )}

        {continueWatchingList.length > 0 && !searchQuery.trim() && activeTab !== 'watchlist' && (
          <section className="space-y-3">
            <h2 className="text-sm font-bold tracking-wide text-zinc-200 sm:text-base">
              ▶️ Izlemeye Devam Et
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {continueWatchingList.map((prog) => {
                const pct =
                  prog.durationSec > 0
                    ? Math.min(
                        98,
                        Math.max(4, Math.round((prog.positionSec / prog.durationSec) * 100)),
                      )
                    : 0;
                return (
                  <div
                    key={`cw-${prog.itemKey}`}
                    onClick={() => void handleResumeFromShelf(prog)}
                    className="group relative flex cursor-pointer items-center gap-3 overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-900/70 p-2.5 transition hover:border-cyan-400/70 hover:bg-zinc-900"
                  >
                    <div
                      className={`h-16 w-12 shrink-0 overflow-hidden rounded-lg bg-gradient-to-br ${getPosterFallbackGradient(
                        prog.title,
                      )}`}
                    >
                      {prog.poster && (
                        <img
                          src={prog.poster}
                          alt={prog.title}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="truncate text-xs font-bold text-white sm:text-sm">
                        {prog.title}
                      </p>
                      <p className="truncate text-[11px] text-zinc-400">
                        {formatRemainingMinutesLabel(prog)}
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
                        onClearProgress(prog.itemKey);
                      }}
                      className="shrink-0 rounded-md px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                      title="Gecmisten kaldir"
                    >
                      ✕
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold tracking-wide text-zinc-200 sm:text-base">
              {searchQuery.trim()
                ? `🔍 "${searchQuery}" IMDb Arama Sonuclari`
                : activeTab === 'popular-movies'
                ? '🔥 Populer Filmler'
                : activeTab === 'top-movies'
                ? '🏆 IMDb Puani En Yuksek Filmler'
                : activeTab === 'popular-series'
                ? '📺 Populer Diziler'
                : activeTab === 'top-series'
                ? '⭐ IMDb Puani En Yuksek Diziler'
                : activeTab === 'watchlist'
                ? '★ Sinema Listem (Canli TV Favorilerinden Bagimsiz)'
                : '📁 Ozel Ekledigim VOD Kaynaklari'}
              {!isLoadingCatalog && !isSearching && (
                <span className="ml-2 text-xs font-normal text-zinc-500">
                  ({displayedGridItems.length})
                </span>
              )}
            </h2>
          </div>

          {isLoadingCatalog || isSearching ? (
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {Array.from({ length: 12 }).map((_, idx) => (
                <div
                  key={`skel-${idx}`}
                  className="aspect-[2/3] animate-pulse rounded-xl border border-zinc-800/80 bg-zinc-900/60"
                />
              ))}
            </div>
          ) : displayedGridItems.length === 0 ? (
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 px-4 py-10 text-center text-xs text-zinc-400 sm:text-sm">
              {activeTab === 'watchlist'
                ? 'Sinema listeniz henuz bos. Herhangi bir IMDb film veya dizi kartinin ustundeki ☆ yildiza basarak buraya ekleyebilirsiniz.'
                : activeTab === 'custom'
                ? 'Ozel arsiviniz bos (Canli TV kanallariniz buraya kopyalanmaz). Ustteki "➕ Ozel Link Ekle" veya "📥 .M3U" dugmesiyle kendi .m3u8 / .mp4 filmlerinizi ekleyebilirsiniz.'
                : 'Sonuc bulunamadi. Farkli bir isim veya IMDb kodu (tt...) deneyin.'}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {displayedGridItems.map((card, idx) => {
                  const itemKey = getCinemaItemKey(card);
                  const isFav = watchlistKeySet.has(itemKey);
                  const prog = progressMap[itemKey];
                  const progPct =
                    prog && prog.durationSec > 0
                      ? Math.min(
                          98,
                          Math.max(4, Math.round((prog.positionSec / prog.durationSec) * 100)),
                        )
                      : 0;
                  const hasCustomLink =
                    Boolean(card.customSourceId) ||
                    Boolean(card.imdbId && customByImdbMap.has(card.imdbId.toLowerCase()));
                  const isFocused = focusedCardIndex === idx;

                  return (
                    <article
                      key={`${itemKey}-${idx}`}
                      ref={(node) => {
                        cardRefs.current[itemKey] = node;
                      }}
                      onClick={() => openDetailForCard(card)}
                      className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border bg-zinc-900/75 transition duration-200 hover:-translate-y-0.5 hover:border-purple-400/80 ${
                        isFocused
                          ? 'border-emerald-400 ring-2 ring-emerald-400 ring-offset-2 ring-offset-zinc-950'
                          : 'border-zinc-800/90'
                      }`}
                    >
                      <div
                        className={`relative aspect-[2/3] w-full overflow-hidden bg-gradient-to-br ${getPosterFallbackGradient(
                          card.title,
                        )}`}
                      >
                        {card.poster ? (
                          <img
                            src={card.poster}
                            alt={card.title}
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
                              {card.title}
                            </span>
                          </div>
                        )}

                        <div className="absolute inset-x-2 top-2 flex items-start justify-between gap-1">
                          {card.rating ? (
                            <span className="rounded-md border border-amber-400/40 bg-zinc-950/85 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                              ★ {card.rating}
                            </span>
                          ) : (
                            <span />
                          )}

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleWatchlist(card);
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

                        {card.mediaType === 'series' && (
                          <span className="absolute bottom-2.5 left-2 rounded bg-purple-500/90 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-zinc-950">
                            Dizi
                          </span>
                        )}

                        {hasCustomLink && (
                          <span className="absolute bottom-2.5 right-2 rounded border border-emerald-400/50 bg-zinc-950/90 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                            ⭐ Ozel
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
                          {card.title}
                        </h3>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-zinc-400">
                          <span>{card.year || (card.mediaType === 'series' ? 'Dizi' : 'Film')}</span>
                          <span className="truncate pl-2 text-[10px] text-zinc-500">
                            {card.genres[0] || (card.imdbId ? 'IMDb' : 'VOD')}
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              {isLiveCatalogTab && !searchQuery.trim() && hasMoreCatalog && (
                <div className="flex justify-center pt-3">
                  <button
                    type="button"
                    disabled={isLoadingMore}
                    onClick={() => void handleLoadMoreCatalog()}
                    className="rounded-xl border border-purple-400/60 bg-purple-500/15 px-6 py-2.5 text-xs font-bold text-purple-100 transition hover:border-purple-300 hover:bg-purple-500/25 disabled:opacity-50 sm:text-sm"
                  >
                    {isLoadingMore ? 'IMDb Katalogu Yukleniyor...' : '⬇ Daha Fazla Icerik Yukle'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {detailItem && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/85 p-3 sm:p-6"
          onClick={() => setDetailItem(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-700/90 bg-zinc-950 text-zinc-100 shadow-2xl"
          >
            <div
              className={`relative min-h-[180px] shrink-0 overflow-hidden bg-gradient-to-r sm:min-h-[215px] ${getPosterFallbackGradient(
                detailItem.title,
              )}`}
            >
              {(detailItem.backdrop || detailItem.poster) && (
                <img
                  src={detailItem.backdrop || detailItem.poster}
                  alt={detailItem.title}
                  className="absolute inset-0 h-full w-full object-cover opacity-35"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/60 to-transparent" />

              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="absolute right-3.5 top-3.5 z-20 rounded-xl border border-white/15 bg-zinc-950/85 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:border-white/40 hover:text-white"
              >
                ✕ Kapat
              </button>

              <div className="relative z-10 flex items-end gap-4 p-4 pt-10 sm:p-6">
                {detailItem.poster && (
                  <img
                    src={detailItem.poster}
                    alt={detailItem.title}
                    className="hidden h-36 w-24 shrink-0 rounded-xl border border-white/15 object-cover shadow-xl sm:block"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded border border-purple-400/50 bg-purple-500/20 px-2 py-0.5 text-[10px] font-bold text-purple-200">
                      {detailItem.mediaType === 'series' ? 'DIZI' : 'FILM'}
                    </span>
                    {detailItem.rating && (
                      <span className="rounded border border-amber-400/50 bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-200">
                        ★ IMDb {detailItem.rating}
                      </span>
                    )}
                    {detailItem.year && <span className="text-zinc-300">{detailItem.year}</span>}
                    {detailItem.runtime && (
                      <span className="text-zinc-300">• {detailItem.runtime}</span>
                    )}
                    {detailItem.imdbId && (
                      <span className="font-mono text-[11px] text-zinc-500">
                        {detailItem.imdbId}
                      </span>
                    )}
                  </div>
                  <h2 className="text-xl font-extrabold text-white sm:text-3xl">
                    {detailItem.title}
                  </h2>
                  {detailItem.genres.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {detailItem.genres.map((g) => (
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

            <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
              {isLoadingDetailMeta && !detailItem.overview && (
                <p className="text-xs text-purple-300">Detaylar ve bolum rehberi yukleniyor...</p>
              )}

              {detailItem.overview && (
                <p className="text-xs leading-relaxed text-zinc-300 sm:text-sm">
                  {detailItem.overview}
                </p>
              )}

              {(detailItem.director || detailItem.cast) && (
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-zinc-400">
                  {detailItem.director && (
                    <p>
                      <span className="text-zinc-500">Yonetmen:</span>{' '}
                      <span className="text-zinc-200">{detailItem.director}</span>
                    </p>
                  )}
                  {detailItem.cast && (
                    <p>
                      <span className="text-zinc-500">Oyuncular:</span>{' '}
                      <span className="text-zinc-200">{detailItem.cast}</span>
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800/90 pt-3">
                <button
                  type="button"
                  onClick={() => onToggleWatchlist(detailItem)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    watchlistKeySet.has(getCinemaItemKey(detailItem))
                      ? 'border-amber-400 bg-amber-400/15 text-amber-200'
                      : 'border-zinc-700 text-zinc-200 hover:border-amber-400/60'
                  }`}
                >
                  {watchlistKeySet.has(getCinemaItemKey(detailItem))
                    ? '★ Listemde'
                    : '☆ Listeme Ekle'}
                </button>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      const currentDetail = detailItem;
                      setEditingCustomSource(linkedCustomSource);
                      setPrefillForEditor(linkedCustomSource ? null : currentDetail);
                      setDetailItem(null);
                      setIsEditorOpen(true);
                    }}
                    className="rounded-lg border border-cyan-500/45 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-100 transition hover:border-cyan-400"
                  >
                    {linkedCustomSource
                      ? '✏️ Bagli Ozel Linki / Altyaziyi Duzenle'
                      : '🔗 Bu Icerige Ozel .m3u8 / .mp4 / .SRT Bagla'}
                  </button>
                )}

                {isAdmin && linkedCustomSource && (
                  <button
                    type="button"
                    onClick={() => {
                      const idToRemove = linkedCustomSource.id;
                      if (!detailItem.imdbId) {
                        setDetailItem(null);
                      }
                      void onDeleteCustomCinemaItem(idToRemove);
                    }}
                    className="rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-400 hover:border-rose-400 hover:text-rose-300"
                  >
                    Ozel Kaydi Sil
                  </button>
                )}
              </div>

              {detailItem.mediaType === 'series' && detailSeasons.length > 0 && (
                <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {detailSeasons.map((s) => (
                      <button
                        key={`season-${s.season}`}
                        type="button"
                        onClick={() => {
                          setSelectedSeason(s.season);
                          if (s.episodes[0]) {
                            setSelectedEpisode(s.episodes[0]);
                          }
                        }}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                          selectedSeason === s.season
                            ? 'border-purple-400 bg-purple-500/20 text-purple-100'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {s.label} ({s.episodes.length})
                      </button>
                    ))}
                  </div>

                  <div className="grid max-h-52 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
                    {(
                      detailSeasons.find((s) => s.season === selectedSeason)?.episodes ??
                      detailSeasons[0].episodes
                    ).map((ep) => {
                      const isEpSelected =
                        selectedEpisode?.season === ep.season &&
                        selectedEpisode?.episode === ep.episode;
                      return (
                        <button
                          key={ep.id}
                          type="button"
                          onClick={() => setSelectedEpisode(ep)}
                          className={`flex items-center gap-2.5 rounded-lg border p-2 text-left transition ${
                            isEpSelected
                              ? 'border-cyan-400 bg-cyan-500/15 text-white'
                              : 'border-zinc-800 bg-black/75 text-zinc-300 hover:border-zinc-600'
                          }`}
                        >
                          {ep.thumbnail ? (
                            <img
                              src={ep.thumbnail}
                              alt=""
                              loading="lazy"
                              className="h-11 w-16 shrink-0 rounded object-cover"
                              onError={(ev) => {
                                (ev.currentTarget as HTMLImageElement).style.display = 'none';
                              }}
                            />
                          ) : (
                            <div className="flex h-11 w-14 shrink-0 items-center justify-center rounded bg-zinc-900 text-[11px] font-bold text-cyan-300">
                              E{String(ep.episode).padStart(2, '0')}
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-bold">
                              {ep.episode}. {ep.title}
                            </p>
                            {ep.released && (
                              <p className="text-[10px] text-zinc-500">{ep.released}</p>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-2.5 border-t border-zinc-800/90 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-white">
                    ▶ Oynatma Sunuculari
                    {detailItem.mediaType === 'series' && selectedEpisode
                      ? ` — S${String(selectedEpisode.season).padStart(2, '0')}E${String(
                          selectedEpisode.episode,
                        ).padStart(2, '0')} • ${selectedEpisode.title}`
                      : ''}
                  </h3>
                  {isLoadingAddons && (
                    <span className="text-[11px] text-purple-300">
                      Stremio eklentileri sorgulaniyor...
                    </span>
                  )}
                </div>

                {addonP2pSkipped > 0 && (
                  <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
                    Not: Kurulu eklentiden gelen {addonP2pSkipped} adet saf P2P torrent (infoHash) sonucu tarayicida dogrudan acilamayacagi icin gizlendi; asagidaki HTTPS ve Otomatik Sunuculari kullanabilirsiniz.
                  </p>
                )}

                {resolvedStreamOptions.length === 0 ? (
                  <p className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 text-xs text-zinc-400">
                    Oynatilabilir kaynak bulunamadi. &quot;🧩 Eklentiler&quot; menusunden Otomatik IMDb Sunucularini acabilir veya ozel link baglayabilirsiniz.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {resolvedStreamOptions.map((opt, idx) => {
                      const isDirect = isDirectMediaUrl(opt.url);
                      const hasSavedSeconds =
                        isDirect &&
                        detailProgress &&
                        detailProgress.positionSec >= 15 &&
                        (detailItem.mediaType === 'movie' ||
                          (detailProgress.season === selectedEpisode?.season &&
                            detailProgress.episode === selectedEpisode?.episode));

                      return (
                        <div
                          key={`${opt.url}-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/70 px-3.5 py-2.5 transition hover:border-cyan-400/60"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-bold text-white sm:text-sm">
                                {opt.label}
                              </span>
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                  opt.kind === 'custom'
                                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                                    : opt.kind === 'addon'
                                    ? 'border-purple-400/50 bg-purple-500/15 text-purple-200'
                                    : 'border-cyan-400/40 bg-cyan-500/10 text-cyan-200'
                                }`}
                              >
                                {isDirect ? 'Dahili Video (HLS/MP4)' : 'Web Oynatici'}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-zinc-400">
                              {opt.detail}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {hasSavedSeconds && detailProgress && (
                              <button
                                type="button"
                                onClick={() =>
                                  launchStreamOptionFromDetail(idx, detailProgress.positionSec)
                                }
                                className="rounded-lg bg-cyan-400 px-3 py-1.5 text-xs font-bold text-zinc-950 transition hover:bg-cyan-300"
                              >
                                ▶ Devam ({formatDurationClock(detailProgress.positionSec)})
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => launchStreamOptionFromDetail(idx, 0)}
                              className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                                hasSavedSeconds
                                  ? 'border border-zinc-700 bg-zinc-950 text-zinc-200 hover:border-zinc-500'
                                  : 'bg-purple-400 text-zinc-950 hover:bg-purple-300'
                              }`}
                            >
                              {hasSavedSeconds ? '↺ Bastan' : '▶ Izle'}
                            </button>

                            {canCastToTv && (
                              <button
                                type="button"
                                onClick={() => {
                                  const epTag =
                                    detailItem.mediaType === 'series' && selectedEpisode
                                      ? ` S${String(selectedEpisode.season).padStart(
                                          2,
                                          '0',
                                        )}E${String(selectedEpisode.episode).padStart(2, '0')}`
                                      : '';
                                  onCastCinemaStreamToTv({
                                    urls: resolvedStreamOptions.map((o) => o.url),
                                    title: `${detailItem.title}${epTag}`,
                                    variantIndex: idx,
                                  });
                                }}
                                className="rounded-lg border border-emerald-500/55 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-200 transition hover:border-emerald-400"
                                title="Dogrudan acik TV ekranina gonder"
                              >
                                📺 TV
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {isAddonsModalOpen && (
        <CinemaAddonsModal
          onClose={() => setIsAddonsModalOpen(false)}
          onConfigChanged={() => setConfigVersion((v) => v + 1)}
        />
      )}

      {isEditorOpen && (
        <CinemaEditorModal
          editingSource={editingCustomSource}
          prefillCatalogItem={prefillForEditor}
          isSaving={isSavingItem}
          onClose={() => {
            setIsEditorOpen(false);
            setPrefillForEditor(null);
          }}
          onSubmit={handleEditorSubmit}
        />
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
