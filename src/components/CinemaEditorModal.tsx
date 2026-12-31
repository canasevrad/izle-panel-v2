import { FormEvent, useEffect, useState } from 'react';
import type {
  CinemaMediaType,
  CinemaMetadata,
  CinemaSubtitleTrack,
  StreamSource,
} from '../types/stream';
import {
  fetchCapturedMediaFromChromeBridge,
  fetchCinemaMetadataDetails,
  getPosterFallbackGradient,
  getSavedTmdbApiKey,
  isResolvableSocialVideoPageUrl,
  normalizeCinemaStreamInputWithWorker,
  resolveWebVideoWatchUrl,
  saveTmdbApiKey,
  searchCinemaCatalog,
  type CapturedBrowserMediaItem,
  type CinemaCatalogSearchItem,
} from '../utils/cinemaHelpers';
import { getHuhuWorkerBaseUrl, isChromeHuhuBridgeAvailable } from '../utils/huhuHelpers';
import { isValidUrl, normalizeUrl } from '../utils/streamHelpers';

export type CinemaEditorSubmitPayload = {
  existingId?: string;
  name: string;
  urls: string[];
  cinemaMeta: CinemaMetadata;
};

type StreamRowDraft = {
  label: string;
  url: string;
};

type CinemaEditorModalProps = {
  editingSource: StreamSource | null;
  prefillCatalogItem?: CinemaCatalogSearchItem | null;
  isSaving: boolean;
  onClose: () => void;
  onSubmit: (payload: CinemaEditorSubmitPayload) => Promise<boolean>;
};

export function CinemaEditorModal({
  editingSource,
  prefillCatalogItem = null,
  isSaving,
  onClose,
  onSubmit,
}: CinemaEditorModalProps) {
  const existingMeta = editingSource?.cinemaMeta;

  const [searchQuery, setSearchQuery] = useState('');
  const [searchType, setSearchType] = useState<'all' | CinemaMediaType>('all');
  const [isSearching, setIsSearching] = useState(false);
  const [isFetchingMetaId, setIsFetchingMetaId] = useState('');
  const [searchResults, setSearchResults] = useState<CinemaCatalogSearchItem[]>([]);
  const [searchFeedback, setSearchFeedback] = useState('');

  const [showTmdbConfig, setShowTmdbConfig] = useState(false);
  const [tmdbKeyInput, setTmdbKeyInput] = useState<string>(() => getSavedTmdbApiKey());

  const [title, setTitle] = useState(
    editingSource?.name ?? prefillCatalogItem?.title ?? '',
  );
  const [mediaType, setMediaType] = useState<CinemaMediaType>(
    existingMeta?.mediaType ?? prefillCatalogItem?.mediaType ?? 'movie',
  );
  const [imdbId, setImdbId] = useState(
    existingMeta?.imdbId ?? prefillCatalogItem?.imdbId ?? '',
  );
  const [tmdbId, setTmdbId] = useState(
    existingMeta?.tmdbId ?? prefillCatalogItem?.tmdbId ?? '',
  );
  const [resolvingRowIdx, setResolvingRowIdx] = useState<number | null>(null);
  const [year, setYear] = useState(existingMeta?.year ?? prefillCatalogItem?.year ?? '');
  const [rating, setRating] = useState(
    existingMeta?.rating ?? prefillCatalogItem?.rating ?? '',
  );
  const [runtime, setRuntime] = useState(
    existingMeta?.runtime ?? prefillCatalogItem?.runtime ?? '',
  );
  const [genresText, setGenresText] = useState(
    existingMeta?.genres && existingMeta.genres.length > 0
      ? existingMeta.genres.join(', ')
      : prefillCatalogItem?.genres && prefillCatalogItem.genres.length > 0
      ? prefillCatalogItem.genres.join(', ')
      : '',
  );
  const [poster, setPoster] = useState(
    existingMeta?.poster ?? prefillCatalogItem?.poster ?? '',
  );
  const [backdrop, setBackdrop] = useState(
    existingMeta?.backdrop ?? prefillCatalogItem?.backdrop ?? '',
  );
  const [director, setDirector] = useState(
    existingMeta?.director ?? prefillCatalogItem?.director ?? '',
  );
  const [cast, setCast] = useState(existingMeta?.cast ?? prefillCatalogItem?.cast ?? '');
  const [overview, setOverview] = useState(
    existingMeta?.overview ?? prefillCatalogItem?.overview ?? '',
  );
  const [sharedWithViewers, setSharedWithViewers] = useState<boolean>(
    existingMeta?.shared ?? false,
  );

  const [streamRows, setStreamRows] = useState<StreamRowDraft[]>(() => {
    if (editingSource) {
      const urls =
        editingSource.urls && editingSource.urls.length > 0
          ? editingSource.urls
          : [editingSource.url];
      const labels = existingMeta?.variantLabels ?? [];
      return urls.map((u, idx) => ({
        label: labels[idx] ?? (idx === 0 ? 'TR Dublaj / Ana Kaynak' : `Kaynak ${idx + 1}`),
        url: u,
      }));
    }
    return [{ label: '1080p Ana Kaynak', url: '' }];
  });

  const [subtitleRows, setSubtitleRows] = useState<CinemaSubtitleTrack[]>(() =>
    existingMeta?.subtitles && existingMeta.subtitles.length > 0
      ? [...existingMeta.subtitles]
      : [],
  );

  const [capturedMedia, setCapturedMedia] = useState<CapturedBrowserMediaItem[]>([]);
  const [isBridgeReady, setIsBridgeReady] = useState<boolean>(() =>
    isChromeHuhuBridgeAvailable(),
  );
  const [formError, setFormError] = useState('');

  async function refreshCapturedMedia() {
    const ready = isChromeHuhuBridgeAvailable();
    setIsBridgeReady(ready);
    if (!ready) return;
    const list = await fetchCapturedMediaFromChromeBridge();
    setCapturedMedia(list);
  }

  useEffect(() => {
    void refreshCapturedMedia();
    const onBridgeReady = () => {
      void refreshCapturedMedia();
    };
    const onWinMsg = (event: MessageEvent) => {
      if (event.source !== window) return;
      const data = event.data as { type?: string } | null;
      if (data?.type === 'IZLE_EXTENSION_MEDIA_UPDATED') {
        void refreshCapturedMedia();
      }
    };
    window.addEventListener('izle-huhu-bridge-ready', onBridgeReady);
    window.addEventListener('message', onWinMsg);
    return () => {
      window.removeEventListener('izle-huhu-bridge-ready', onBridgeReady);
      window.removeEventListener('message', onWinMsg);
    };
  }, []);

  function cleanCapturedTabTitle(rawTabTitle: string): string {
    return String(rawTabTitle || '')
      .replace(/\s*[—|\-]\s*(?:VK\s*Video|VK|OK\.ru|Odnoklassniki|YouTube|Dailymotion|Izle).*$/i, '')
      .replace(/^▶\s*/, '')
      .trim();
  }

  function handleAttachCapturedItem(item: CapturedBrowserMediaItem, asLabel: string) {
    if (item.kind === 'subtitle') {
      setSubtitleRows((prev) => [
        ...prev,
        { label: 'Turkce (Yakalanan)', lang: 'tr', url: item.url },
      ]);
      return;
    }

    const rawWithRef =
      item.referer && (item.kind === 'hls' || item.kind === 'mp4') && !item.url.includes('|Referer=')
        ? `${item.url}|Referer=${item.referer}`
        : item.url;
    const converted = normalizeCinemaStreamInputWithWorker(rawWithRef);

    const newEntries: StreamRowDraft[] = [
      { label: item.qualityLabel ? `${asLabel} (${item.qualityLabel})` : asLabel, url: converted.url },
    ];
    if (item.embedBackupUrl && item.embedBackupUrl !== converted.url) {
      newEntries.push({
        label: 'Kalici Embed Yedek',
        url: normalizeUrl(item.embedBackupUrl),
      });
    }

    setStreamRows((prev) => {
      const nonEmpty = prev.filter((r) => r.url.trim());
      const existingLower = new Set(nonEmpty.map((r) => r.url.trim().toLowerCase()));
      const filteredNew = newEntries.filter((e) => !existingLower.has(e.url.trim().toLowerCase()));
      const merged = [...nonEmpty, ...filteredNew];
      return merged.length > 0 ? merged : [{ label: asLabel, url: converted.url }];
    });

    const cleanedTab = cleanCapturedTabTitle(item.tabTitle);
    if (cleanedTab) {
      if (!searchQuery.trim()) setSearchQuery(cleanedTab);
      if (!title.trim()) setTitle(cleanedTab);
    }
    if (item.poster && !poster.trim()) {
      setPoster(item.poster);
    }
  }

  async function handleResolveSocialRowUrl(index: number) {
    const targetUrl = streamRows[index]?.url?.trim() || '';
    if (!targetUrl) return;
    setResolvingRowIdx(index);
    setFormError('');
    try {
      const resolved = await resolveWebVideoWatchUrl(targetUrl);
      if (resolved.ok && resolved.streams.length > 0) {
        if (resolved.title) {
          if (!searchQuery.trim()) setSearchQuery(resolved.title);
          if (!title.trim()) setTitle(resolved.title);
        }
        if (resolved.poster && !poster.trim()) {
          setPoster(resolved.poster);
        }
        setStreamRows((prev) => {
          const copy = [...prev];
          const mapped: StreamRowDraft[] = resolved.streams.map((s) => ({
            label: s.label,
            url: normalizeCinemaStreamInputWithWorker(s.url).url,
          }));
          copy.splice(index, 1, ...mapped);
          const seen = new Set<string>();
          return copy.filter((r) => {
            const k = r.url.trim().toLowerCase();
            if (!k) return true;
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          });
        });
      }
    } finally {
      setResolvingRowIdx(null);
    }
  }

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && !isSaving) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isSaving, onClose]);

  async function handleRunCatalogSearch(event?: FormEvent) {
    event?.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      setSearchFeedback('Aramak icin film/dizi adi veya tt... IMDb kodu yazin.');
      return;
    }

    setSearchFeedback('');
    setIsSearching(true);
    const items = await searchCinemaCatalog(q, searchType, tmdbKeyInput);
    setIsSearching(false);
    setSearchResults(items);

    if (items.length === 0) {
      setSearchFeedback('Sonuc bulunamadi. Alanlari asagidan manuel de doldurabilirsiniz.');
    }
  }

  async function handlePickCatalogItem(item: CinemaCatalogSearchItem) {
    setIsFetchingMetaId(item.id);
    const enriched = await fetchCinemaMetadataDetails(item, tmdbKeyInput);
    setIsFetchingMetaId('');

    setTitle(enriched.title);
    setMediaType(enriched.mediaType);
    setImdbId(enriched.imdbId || '');
    setTmdbId(enriched.tmdbId || '');
    setYear(enriched.year || '');
    setRating(enriched.rating || '');
    setRuntime(enriched.runtime || '');
    if (enriched.genres.length > 0) {
      setGenresText(enriched.genres.join(', '));
    }
    if (enriched.poster) setPoster(enriched.poster);
    if (enriched.backdrop) setBackdrop(enriched.backdrop);
    if (enriched.director) setDirector(enriched.director);
    if (enriched.cast) setCast(enriched.cast);
    if (enriched.overview) setOverview(enriched.overview);

    if (
      enriched.mediaType === 'series' &&
      streamRows.length === 1 &&
      !streamRows[0].url.trim()
    ) {
      setStreamRows([{ label: 'S01E01 • 1. Bolum', url: '' }]);
    }

    setSearchFeedback(`✓ "${enriched.title}" afis ve detaylari otomatik dolduruldu.`);
  }

  function handleSaveTmdbKey() {
    saveTmdbApiKey(tmdbKeyInput);
    setSearchFeedback(
      tmdbKeyInput.trim()
        ? '✓ TMDB API anahtari tarayiciya kaydedildi (Turkce poster ve ozet oncelikli).'
        : 'TMDB anahtari kaldirildi; ucretsiz Stremio Cinemeta + iTunes TR katalogu aktif.',
    );
    setShowTmdbConfig(false);
  }

  function handleStreamRowChange(index: number, field: 'label' | 'url', value: string) {
    setStreamRows((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row)),
    );
  }

  function handleAddStreamRow() {
    setStreamRows((prev) => {
      const nextNum = prev.length + 1;
      const defaultLabel =
        mediaType === 'series'
          ? `S01E${String(nextNum).padStart(2, '0')} • ${nextNum}. Bolum`
          : `Alternatif Kaynak ${nextNum}`;
      return [...prev, { label: defaultLabel, url: '' }];
    });
  }

  function handleRemoveStreamRow(index: number) {
    setStreamRows((prev) => (prev.length <= 1 ? prev : prev.filter((_, idx) => idx !== index)));
  }

  function handlePromoteStreamRow(index: number) {
    if (index <= 0) return;
    setStreamRows((prev) => {
      const next = [...prev];
      const [picked] = next.splice(index, 1);
      next.unshift(picked);
      return next;
    });
  }

  function handleAddSubtitleRow() {
    setSubtitleRows((prev) => [...prev, { label: 'Turkce', lang: 'tr', url: '' }]);
  }

  function handleSubtitleChange(
    index: number,
    field: keyof CinemaSubtitleTrack,
    value: string,
  ) {
    setSubtitleRows((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row)),
    );
  }

  function handleRemoveSubtitleRow(index: number) {
    setSubtitleRows((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError('');

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setFormError('Lutfen film veya dizi adini girin.');
      return;
    }

    const validUrls: string[] = [];
    const validLabels: string[] = [];
    const seenUrls = new Set<string>();

    const expandedRows: StreamRowDraft[] = [];
    for (const row of streamRows) {
      const rawU = row.url.trim();
      if (!rawU) continue;
      if (isResolvableSocialVideoPageUrl(rawU) && !rawU.includes('video_ext.php') && !rawU.includes('videoembed')) {
        const autoRes = await resolveWebVideoWatchUrl(rawU);
        if (autoRes.ok && autoRes.streams.length > 0) {
          for (const st of autoRes.streams) {
            expandedRows.push({ label: st.label, url: st.url });
          }
          continue;
        }
      }
      expandedRows.push(row);
    }

    for (let i = 0; i < expandedRows.length; i += 1) {
      const rawUrl = expandedRows[i].url.trim();
      if (!rawUrl) continue;
      const normalized = normalizeCinemaStreamInputWithWorker(rawUrl).url;
      if (!isValidUrl(normalized)) {
        setFormError(`Gecersiz yayin linki (${i + 1}. satir): ${rawUrl}`);
        return;
      }
      const lower = normalized.toLowerCase();
      if (seenUrls.has(lower)) continue;
      seenUrls.add(lower);
      validUrls.push(normalized);
      validLabels.push(
        expandedRows[i].label.trim() ||
          (validUrls.length === 1 ? 'Ana Kaynak' : `Kaynak ${validUrls.length}`),
      );
    }

    if (validUrls.length === 0) {
      setFormError(
        'En az bir gecerli yayin linki (.m3u8, .mp4, .ts veya Web Embed URL) yapistirmalisiniz.',
      );
      return;
    }

    const validSubtitles: CinemaSubtitleTrack[] = [];
    for (let i = 0; i < subtitleRows.length; i += 1) {
      const rawSubUrl = subtitleRows[i].url.trim();
      if (!rawSubUrl) continue;
      const normalizedSub = normalizeUrl(rawSubUrl);
      if (!isValidUrl(normalizedSub)) {
        setFormError(`Gecersiz altyazi URL adresi: ${rawSubUrl}`);
        return;
      }
      validSubtitles.push({
        label: subtitleRows[i].label.trim() || 'Turkce',
        lang: subtitleRows[i].lang.trim() || 'tr',
        url: normalizedSub,
      });
    }

    const genres = genresText
      .split(',')
      .map((g) => g.trim())
      .filter(Boolean);

    const cinemaMeta: CinemaMetadata = {
      mediaType,
      imdbId: imdbId.trim() || undefined,
      tmdbId: tmdbId.trim() || undefined,
      poster: poster.trim() ? normalizeUrl(poster.trim()) : undefined,
      backdrop: backdrop.trim() ? normalizeUrl(backdrop.trim()) : undefined,
      year: year.trim() || undefined,
      rating: rating.trim() || undefined,
      runtime: runtime.trim() || undefined,
      genres: genres.length > 0 ? genres : undefined,
      overview: overview.trim() || undefined,
      director: director.trim() || undefined,
      cast: cast.trim() || undefined,
      shared: sharedWithViewers,
      variantLabels: validLabels,
      subtitles: validSubtitles.length > 0 ? validSubtitles : undefined,
    };

    const ok = await onSubmit({
      existingId: editingSource?.id,
      name: cleanTitle,
      urls: validUrls,
      cinemaMeta,
    });

    if (ok) {
      onClose();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-5"
      onClick={() => {
        if (!isSaving) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-700/90 bg-zinc-950 text-zinc-100 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3 sm:px-5">
          <div>
            <h2 className="text-base font-bold text-white sm:text-lg">
              {editingSource ? '🎬 Film / Dizi Duzenle' : '🎬 Yeni Film veya Dizi Ekle'}
            </h2>
            <p className="text-[11px] text-zinc-400">
              Stremio Cinemeta &amp; iTunes TR ile afis, puan ve ozet otomatik cekilir (API anahtari gerekmez).
            </p>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 transition hover:border-zinc-500 hover:text-white"
          >
            ✕ Kapat
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          <div className="space-y-2.5 rounded-xl border border-purple-500/35 bg-zinc-900/65 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-purple-200">
                ✨ Otomatik Afis, Puan ve Turkce Ozet Bul
              </span>
              <button
                type="button"
                onClick={() => setShowTmdbConfig((prev) => !prev)}
                className="text-[11px] text-zinc-400 underline-offset-2 hover:text-purple-200 hover:underline"
              >
                {tmdbKeyInput.trim() ? '🟢 TMDB TR Aktif' : '⚙️ Opsiyonel TMDB Anahtari'}
              </button>
            </div>

            {showTmdbConfig && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-zinc-800 bg-black/80 p-2 text-xs">
                <input
                  type="text"
                  value={tmdbKeyInput}
                  onChange={(e) => setTmdbKeyInput(e.target.value)}
                  placeholder="TMDB v3 API Key (bos birakilirsa ucretsiz Cinemeta + iTunes TR kullanilir)"
                  className="min-w-[200px] flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-purple-400"
                />
                <button
                  type="button"
                  onClick={handleSaveTmdbKey}
                  className="rounded bg-purple-400 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-purple-300"
                >
                  Kaydet
                </button>
              </div>
            )}

            <form onSubmit={(e) => void handleRunCatalogSearch(e)} className="flex flex-wrap gap-1.5">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Film / Dizi adi veya IMDb kodu (orn: Kill Bill, Interstellar, tt0816692)..."
                className="min-w-[200px] flex-1 rounded-lg border border-zinc-700 bg-black px-3 py-2 text-xs text-zinc-100 outline-none transition focus:border-purple-400 sm:text-sm"
              />
              <select
                value={searchType}
                onChange={(e) => setSearchType(e.target.value as 'all' | CinemaMediaType)}
                className="rounded-lg border border-zinc-700 bg-black px-2.5 py-2 text-xs text-zinc-200"
              >
                <option value="all">Tumu</option>
                <option value="movie">Film</option>
                <option value="series">Dizi</option>
              </select>
              <button
                type="submit"
                disabled={isSearching}
                className="rounded-lg bg-purple-400 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-purple-300 disabled:opacity-50"
              >
                {isSearching ? 'Araniyor...' : '🔍 Katalogda Ara'}
              </button>
            </form>

            {searchFeedback && (
              <p className="text-[11px] text-purple-200">{searchFeedback}</p>
            )}

            {searchResults.length > 0 && (
              <div className="grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
                {searchResults.map((item) => {
                  const isBusy = isFetchingMetaId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={Boolean(isFetchingMetaId)}
                      onClick={() => void handlePickCatalogItem(item)}
                      className="flex items-center gap-2.5 rounded-lg border border-zinc-800 bg-black/85 p-2 text-left transition hover:border-purple-400/70 hover:bg-zinc-900"
                    >
                      <div
                        className={`h-14 w-10 shrink-0 overflow-hidden rounded bg-gradient-to-br ${getPosterFallbackGradient(
                          item.title,
                        )}`}
                      >
                        {item.poster && (
                          <img
                            src={item.poster}
                            alt={item.title}
                            loading="lazy"
                            className="h-full w-full object-cover"
                            onError={(ev) => {
                              (ev.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-white">{item.title}</p>
                        <p className="mt-0.5 text-[11px] text-zinc-400">
                          {item.mediaType === 'series' ? '📺 Dizi' : '🎬 Film'}
                          {item.year ? ` • ${item.year}` : ''}
                          {item.rating ? ` • ★ ${item.rating}` : ''}
                        </p>
                        {isBusy && (
                          <p className="text-[10px] font-medium text-purple-300">
                            Detaylar cekiliyor...
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <form id="cinema-editor-form" onSubmit={(e) => void handleFormSubmit(e)} className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row">
              <div
                className={`mx-auto flex aspect-[2/3] w-28 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-zinc-800 bg-gradient-to-br sm:mx-0 sm:w-32 ${getPosterFallbackGradient(
                  title || 'Film',
                )}`}
              >
                {poster.trim() ? (
                  <img
                    src={poster.trim()}
                    alt={title || 'Afis'}
                    className="h-full w-full object-cover"
                    onError={(ev) => {
                      (ev.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                ) : (
                  <span className="px-2 text-center text-[11px] font-medium text-zinc-300">
                    Afis Onizleme
                  </span>
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-2.5">
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Film veya Dizi Adi *"
                    className="min-w-[180px] flex-1 rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm font-medium text-white outline-none focus:border-cyan-400"
                  />
                  <select
                    value={mediaType}
                    onChange={(e) => setMediaType(e.target.value as CinemaMediaType)}
                    className="rounded-lg border border-zinc-700 bg-black px-3 py-2 text-xs font-medium text-zinc-200"
                  >
                    <option value="movie">🎬 Film</option>
                    <option value="series">📺 Dizi</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <input
                    type="text"
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                    placeholder="Yil (2026)"
                    className="rounded-lg border border-zinc-700 bg-black px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
                  />
                  <input
                    type="text"
                    value={rating}
                    onChange={(e) => setRating(e.target.value)}
                    placeholder="IMDb (8.4)"
                    className="rounded-lg border border-zinc-700 bg-black px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
                  />
                  <input
                    type="text"
                    value={runtime}
                    onChange={(e) => setRuntime(e.target.value)}
                    placeholder="Sure (2 sa 15 dk)"
                    className="rounded-lg border border-zinc-700 bg-black px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
                  />
                  <input
                    type="text"
                    value={imdbId}
                    onChange={(e) => setImdbId(e.target.value)}
                    placeholder="IMDb ID (tt...)"
                    className="rounded-lg border border-zinc-700 bg-black px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
                  />
                </div>

                <input
                  type="text"
                  value={genresText}
                  onChange={(e) => setGenresText(e.target.value)}
                  placeholder="Turler (virgulle: Bilim Kurgu, Macera, Gerilim)"
                  className="w-full rounded-lg border border-zinc-700 bg-black px-3 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
                />

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={poster}
                    onChange={(e) => setPoster(e.target.value)}
                    placeholder="Afis (Poster) gorsel URL (https://...)"
                    className="rounded-lg border border-zinc-700 bg-black px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
                  />
                  <input
                    type="text"
                    value={backdrop}
                    onChange={(e) => setBackdrop(e.target.value)}
                    placeholder="Genis Arka Plan (16:9 Fanart) URL"
                    className="rounded-lg border border-zinc-700 bg-black px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={director}
                onChange={(e) => setDirector(e.target.value)}
                placeholder="Yonetmen (opsiyonel)"
                className="rounded-lg border border-zinc-700 bg-black px-3 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
              />
              <input
                type="text"
                value={cast}
                onChange={(e) => setCast(e.target.value)}
                placeholder="Oyuncular (opsiyonel)"
                className="rounded-lg border border-zinc-700 bg-black px-3 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
              />
            </div>

            <textarea
              rows={3}
              value={overview}
              onChange={(e) => setOverview(e.target.value)}
              placeholder="Film / dizi konusu (ozet)..."
              className="w-full resize-y rounded-lg border border-zinc-700 bg-black px-3 py-2 text-xs leading-relaxed text-zinc-100 outline-none focus:border-cyan-400"
            />

            <div className="space-y-2.5 rounded-xl border border-cyan-500/30 bg-zinc-900/50 p-3">
              {/* Bilindik Turkce Film Sitelerinden Tek Tikla Dublaj / Altyazi Yakalayici */}
              <div className="space-y-2 rounded-lg border border-emerald-500/35 bg-black/80 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-emerald-200">
                      ⚡ Film Sitelerinden Dublaj &amp; Altyazi Aktarici
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      {isBridgeReady
                        ? getHuhuWorkerBaseUrl()
                          ? 'Chrome Medya Koprusu + Cloudflare Worker aktif: Yakalanan .m3u8/.mp4 yayinlar reklamsiz TV linkine otomatik cevrilir.'
                          : 'Chrome Medya Koprusu aktif (TV uyumu icin Yonetim sekmesinden Worker adresinizi tanimlamaniz onerilir).'
                        : 'Ipucu: izle-chrome-medya-koprusu-v3 eklentisiyle acik film sekmesindeki TR Dublaj .m3u8 akisini tek tikla buraya cekebilir veya asagiya <iframe src="..."> kodu yapistirabilirsiniz.'}
                    </p>
                  </div>
                  {isBridgeReady && (
                    <button
                      type="button"
                      onClick={() => void refreshCapturedMedia()}
                      className="rounded-lg border border-emerald-400/50 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-100 hover:border-emerald-300"
                    >
                      ↻ Sekmeleri Tara ({capturedMedia.length})
                    </button>
                  )}
                </div>

                {capturedMedia.length > 0 && (
                  <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                    {capturedMedia.slice(0, 25).map((cap, cIdx) => {
                      let siteHost = '';
                      try {
                        siteHost = new URL(cap.pageUrl || cap.referer || cap.url).hostname.replace(
                          /^www\./,
                          '',
                        );
                      } catch {
                        siteHost = '';
                      }
                      return (
                        <div
                          key={`${cap.url}-${cIdx}`}
                          className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-zinc-100">
                              <span className="mr-1.5 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-200">
                                {cap.qualityLabel || cap.kind}
                              </span>
                              {siteHost && (
                                <span className="mr-1.5 text-[10px] font-semibold text-cyan-300">
                                  [{siteHost}]
                                </span>
                              )}
                              {cap.tabTitle || 'Yakalanan Akis'}
                            </p>
                          <p className="truncate font-mono text-[10px] text-zinc-500">
                            {cap.url}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {cap.kind === 'subtitle' ? (
                            <button
                              type="button"
                              onClick={() => handleAttachCapturedItem(cap, 'Turkce')}
                              className="rounded bg-purple-400 px-2 py-1 text-[10px] font-bold text-zinc-950 hover:bg-purple-300"
                            >
                              + Altyazi Ekle
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  handleAttachCapturedItem(cap, '1080p Ana Kaynak')
                                }
                                className="rounded bg-amber-400 px-2 py-1 text-[10px] font-bold text-zinc-950 hover:bg-amber-300"
                                title="Yakalanan yayini (ve varsa kalici VK/OK embed yedegini) dogrudan ekler"
                              >
                                + Ana Kaynak
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleAttachCapturedItem(cap, 'TR Dublaj 1080p')
                                }
                                className="rounded bg-emerald-400 px-2 py-1 text-[10px] font-bold text-zinc-950 hover:bg-emerald-300"
                              >
                                + TR Dublaj
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleAttachCapturedItem(cap, 'TR Altyazili 1080p')
                                }
                                className="rounded border border-cyan-400/50 bg-cyan-500/15 px-2 py-1 text-[10px] font-semibold text-cyan-100 hover:border-cyan-300"
                              >
                                + Altyazili Ekle
                              </button>
                            </>
                          )}
                        </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-cyan-200">
                    ▶ Yayin Kaynaklari {mediaType === 'series' ? '/ Bolumler' : '(Streams)'} *
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    {mediaType === 'series'
                      ? 'Etiket kismina "S01E01 • Bolum Adi" yazarsaniz vitrinde otomatik Sezon sekmelerine ayrilir.'
                      : 'Ayni filme "TR Dublaj 1080p", "Altyazili 1080p" veya Embed yedekleri ekleyebilirsiniz.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddStreamRow}
                  className="rounded-lg border border-cyan-400/50 bg-cyan-500/15 px-2.5 py-1 text-xs font-semibold text-cyan-100 transition hover:border-cyan-300"
                >
                  + {mediaType === 'series' ? 'Bolum Ekle' : 'Kaynak Ekle'}
                </button>
              </div>

              <div className="space-y-2">
                {streamRows.map((row, idx) => (
                  <div
                    key={`stream-row-${idx}`}
                    className="flex flex-wrap items-center gap-1.5 rounded-lg border border-zinc-800 bg-black/80 p-2 sm:flex-nowrap"
                  >
                    <span className="shrink-0 rounded bg-zinc-900 px-2 py-1 text-[11px] font-semibold text-cyan-300">
                      #{idx + 1}
                    </span>
                    <input
                      type="text"
                      value={row.label}
                      onChange={(e) => handleStreamRowChange(idx, 'label', e.target.value)}
                      placeholder={
                        mediaType === 'series' ? 'S01E01 • 1. Bolum' : 'TR Dublaj 1080p'
                      }
                      className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400 sm:w-44"
                    />
                    <input
                      type="text"
                      value={row.url}
                      onChange={(e) => handleStreamRowChange(idx, 'url', e.target.value)}
                      placeholder="https://... (.m3u8, .mp4, vkvideo.ru/video-..., ok.ru veya <iframe src=...>)"
                      className="min-w-[180px] flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
                    />
                    {isResolvableSocialVideoPageUrl(row.url) && (
                      <button
                        type="button"
                        disabled={resolvingRowIdx === idx}
                        onClick={() => void handleResolveSocialRowUrl(idx)}
                        className="shrink-0 rounded border border-amber-400/60 bg-amber-500/15 px-2 py-1 text-[11px] font-bold text-amber-200 hover:border-amber-300 disabled:opacity-50"
                        title="VK Video / OK.ru sayfasindaki dogrudan HLS/MP4 akisini ve kalici Embed linkini cikar"
                      >
                        {resolvingRowIdx === idx ? 'Cozuluyor...' : '⚡ Coz'}
                      </button>
                    )}
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={() => handlePromoteStreamRow(idx)}
                        className="shrink-0 rounded border border-zinc-700 px-2 py-1 text-[11px] text-cyan-200 hover:border-cyan-400"
                        title="1. siraya tasi"
                      >
                        ↑
                      </button>
                    )}
                    {streamRows.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveStreamRow(idx)}
                        className="shrink-0 rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-400 hover:border-rose-400 hover:text-rose-300"
                      >
                        Sil
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-zinc-200">
                    💬 Kayitli Altyazi Linkleri (Opsiyonel — .srt veya .vtt)
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    Buraya URL ekleyebilir veya filmi oynatirken bilgisayar/telefondan dogrudan .srt dosyasi secebilirsiniz.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddSubtitleRow}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 hover:border-cyan-400"
                >
                  + Altyazi URL Ekle
                </button>
              </div>

              {subtitleRows.map((sub, idx) => (
                <div key={`sub-row-${idx}`} className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={sub.label}
                    onChange={(e) => handleSubtitleChange(idx, 'label', e.target.value)}
                    placeholder="Turkce"
                    className="w-28 rounded border border-zinc-700 bg-black px-2 py-1.5 text-xs text-zinc-100"
                  />
                  <input
                    type="text"
                    value={sub.url}
                    onChange={(e) => handleSubtitleChange(idx, 'url', e.target.value)}
                    placeholder="https://.../altyazi.srt (veya .vtt)"
                    className="min-w-[180px] flex-1 rounded border border-zinc-700 bg-black px-2.5 py-1.5 text-xs text-zinc-100"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveSubtitleRow(idx)}
                    className="rounded border border-zinc-700 px-2 py-1.5 text-xs text-zinc-400 hover:border-rose-400 hover:text-rose-300"
                  >
                    Sil
                  </button>
                </div>
              ))}
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/40 px-3 py-2.5 text-xs text-zinc-200">
              <input
                type="checkbox"
                checked={sharedWithViewers}
                onChange={(e) => setSharedWithViewers(e.target.checked)}
                className="h-4 w-4 accent-cyan-400"
              />
              <span>
                <strong>👥 Izleyici Hesaplarina da Ac:</strong> Izin verdigin aile / TV izleyici hesaplari da Sinema vitrininde bu icerigi gorebilsin (kapatirsan sadece Admin hesabinda gorunur).
              </span>
            </label>

            {formError && (
              <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {formError}
              </p>
            )}
          </form>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-800 bg-zinc-950 px-4 py-3 sm:px-5">
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="rounded-lg border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 hover:border-zinc-500"
          >
            Iptal
          </button>
          <button
            type="submit"
            form="cinema-editor-form"
            disabled={isSaving}
            className="rounded-lg bg-cyan-500 px-5 py-2 text-xs font-bold text-zinc-950 transition hover:bg-cyan-400 disabled:opacity-50"
          >
            {isSaving
              ? 'Kaydediliyor...'
              : editingSource
              ? '✓ Degisiklikleri Kaydet'
              : '➕ Sinema Vitrinine Kaydet'}
          </button>
        </div>
      </div>
    </div>
  );
}
