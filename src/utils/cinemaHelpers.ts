import type { CinemaMediaType, CinemaMetadata } from '../types/stream';
import { isValidUrl, normalizeUrl } from './streamHelpers';

const CINEMA_PROGRESS_PREFIX = 'stream-hub-cinema-progress-v1:';
const TMDB_API_KEY_STORAGE_KEY = 'stream-hub-tmdb-api-key-v1';

export type CinemaWatchProgress = {
  sourceId: string;
  positionSec: number;
  durationSec: number;
  variantIndex: number;
  updatedAt: number;
};

export type CinemaCatalogSearchItem = {
  id: string;
  tmdbId?: string;
  imdbId: string;
  mediaType: CinemaMediaType;
  title: string;
  year: string;
  rating: string;
  runtime: string;
  genres: string[];
  poster: string;
  backdrop: string;
  overview: string;
  cast: string;
  director: string;
  source?: string;
};

export type ParsedVodM3uEntry = {
  name: string;
  url: string;
  poster: string;
  year: string;
  genre: string;
  mediaType: CinemaMediaType;
};

export type CinemaStarterSample = {
  name: string;
  urls: string[];
  cinemaMeta: CinemaMetadata;
};

export function getSavedTmdbApiKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    const envKey = String(
      (import.meta as unknown as { env?: Record<string, unknown> })?.env?.VITE_TMDB_API_KEY ?? '',
    ).trim();
    return localStorage.getItem(TMDB_API_KEY_STORAGE_KEY)?.trim() || envKey;
  } catch {
    return '';
  }
}

export function saveTmdbApiKey(rawKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = rawKey.trim();
    if (trimmed) {
      localStorage.setItem(TMDB_API_KEY_STORAGE_KEY, trimmed);
    } else {
      localStorage.removeItem(TMDB_API_KEY_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCinemaProgressMap(scope: string): Record<string, CinemaWatchProgress> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(`${CINEMA_PROGRESS_PREFIX}${scope || 'local'}`);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, CinemaWatchProgress>;
  } catch {
    return {};
  }
}

export function saveCinemaProgressEntry(
  scope: string,
  entry: CinemaWatchProgress,
): Record<string, CinemaWatchProgress> {
  const current = loadCinemaProgressMap(scope);
  if (
    !Number.isFinite(entry.positionSec) ||
    !Number.isFinite(entry.durationSec) ||
    entry.durationSec < 45
  ) {
    return current;
  }

  const ratio = entry.positionSec / entry.durationSec;
  const next = { ...current };

  if (ratio >= 0.95) {
    delete next[entry.sourceId];
  } else if (entry.positionSec >= 10) {
    next[entry.sourceId] = {
      sourceId: entry.sourceId,
      positionSec: Math.floor(entry.positionSec),
      durationSec: Math.floor(entry.durationSec),
      variantIndex: entry.variantIndex,
      updatedAt: entry.updatedAt,
    };
  }

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(`${CINEMA_PROGRESS_PREFIX}${scope || 'local'}`, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function removeCinemaProgressEntry(
  scope: string,
  sourceId: string,
): Record<string, CinemaWatchProgress> {
  const current = loadCinemaProgressMap(scope);
  if (!(sourceId in current)) return current;
  const next = { ...current };
  delete next[sourceId];
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(`${CINEMA_PROGRESS_PREFIX}${scope || 'local'}`, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export function formatDurationClock(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '00:00';
  const rounded = Math.floor(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function formatRemainingMinutesLabel(progress: CinemaWatchProgress): string {
  const remainingSec = Math.max(0, progress.durationSec - progress.positionSec);
  const mins = Math.max(1, Math.round(remainingSec / 60));
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h} sa ${m} dk kaldi` : `${h} sa kaldi`;
  }
  return `${mins} dk kaldi`;
}

export function getPosterFallbackGradient(seedText: string): string {
  const palettes = [
    'from-cyan-900/90 via-slate-900 to-zinc-950',
    'from-indigo-900/90 via-slate-900 to-zinc-950',
    'from-emerald-900/90 via-slate-900 to-zinc-950',
    'from-amber-900/80 via-zinc-900 to-zinc-950',
    'from-rose-900/85 via-slate-900 to-zinc-950',
    'from-purple-900/85 via-slate-900 to-zinc-950',
  ];
  let hash = 0;
  for (let i = 0; i < seedText.length; i += 1) {
    hash = (hash * 31 + seedText.charCodeAt(i)) >>> 0;
  }
  return palettes[hash % palettes.length];
}

export function decodeSubtitleBytesWithTurkishFallback(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const utf8Text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  if (utf8Text.includes('\uFFFD')) {
    try {
      return new TextDecoder('windows-1254').decode(bytes);
    } catch {
      return utf8Text;
    }
  }
  return utf8Text;
}

export function convertSrtOrVttTextToVttBlobUrl(rawText: string): string {
  const cleaned = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
  if (!cleaned) return '';

  let vttContent: string;
  if (/^WEBVTT\b/i.test(cleaned)) {
    vttContent = cleaned;
  } else {
    const convertedTimestamps = cleaned.replace(
      /(\d{1,2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}),(\d{3})/g,
      '$1.$2 --> $3.$4',
    );
    vttContent = `WEBVTT\n\n${convertedTimestamps}\n`;
  }

  const blob = new Blob([vttContent], { type: 'text/vtt;charset=utf-8' });
  return URL.createObjectURL(blob);
}

export async function loadRemoteSubtitleAsVttBlobUrl(rawUrl: string): Promise<string> {
  const cleanUrl = normalizeUrl(rawUrl);
  if (!isValidUrl(cleanUrl)) {
    throw new Error('Gecersiz altyazi URL adresi.');
  }

  const tryFetchBuffer = async (target: string): Promise<ArrayBuffer> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 6500);
    try {
      const res = await fetch(target, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.arrayBuffer();
    } finally {
      window.clearTimeout(timer);
    }
  };

  let buf: ArrayBuffer;
  try {
    buf = await tryFetchBuffer(cleanUrl);
  } catch {
    buf = await tryFetchBuffer(`/api/cinema?action=subtitle&url=${encodeURIComponent(cleanUrl)}`);
  }

  const decoded = decodeSubtitleBytesWithTurkishFallback(buf);
  const blobUrl = convertSrtOrVttTextToVttBlobUrl(decoded);
  if (!blobUrl) {
    throw new Error('Altyazi icerigi bos.');
  }
  return blobUrl;
}

export async function searchCinemaCatalog(
  query: string,
  typeFilter: 'all' | CinemaMediaType = 'all',
  customTmdbKey = '',
): Promise<CinemaCatalogSearchItem[]> {
  const clean = query.trim();
  if (!clean) return [];

  const tmdbKey = customTmdbKey.trim() || getSavedTmdbApiKey();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7500);

  try {
    const endpoint = `/api/cinema?action=search&q=${encodeURIComponent(
      clean,
    )}&type=${encodeURIComponent(typeFilter)}${
      tmdbKey ? `&tmdbKey=${encodeURIComponent(tmdbKey)}` : ''
    }`;
    const res = await fetch(endpoint, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const data = (await res.json()) as { ok?: boolean; results?: CinemaCatalogSearchItem[] };
      if (data?.ok && Array.isArray(data.results)) {
        return data.results;
      }
    }
  } catch {
    // Fallback below
  } finally {
    window.clearTimeout(timer);
  }

  const types: CinemaMediaType[] =
    typeFilter === 'movie' ? ['movie'] : typeFilter === 'series' ? ['series'] : ['movie', 'series'];
  const fallbackOut: CinemaCatalogSearchItem[] = [];

  for (const t of types) {
    try {
      const cmRes = await fetch(
        `https://v3-cinemeta.strem.io/catalog/${t}/top/search=${encodeURIComponent(clean)}.json`,
      );
      if (!cmRes.ok) continue;
      const cmJson = (await cmRes.json()) as {
        metas?: Array<{
          id?: string;
          imdb_id?: string;
          name?: string;
          releaseInfo?: string;
          year?: string;
          imdbRating?: string;
          runtime?: string;
          genres?: string[];
          poster?: string;
          background?: string;
          description?: string;
          cast?: string[];
          director?: string[];
        }>;
      };
      for (const m of (cmJson.metas ?? []).slice(0, 8)) {
        const imdbId = String(m.imdb_id || m.id || '').trim();
        const title = String(m.name || '').trim();
        if (!title) continue;
        const year = String(m.releaseInfo || m.year || '').match(/\d{4}/)?.[0] ?? '';
        fallbackOut.push({
          id: imdbId || `${t}:${title}`,
          imdbId: /^tt\d+$/i.test(imdbId) ? imdbId : '',
          mediaType: t,
          title,
          year,
          rating: m.imdbRating ? String(m.imdbRating) : '',
          runtime: String(m.runtime || ''),
          genres: Array.isArray(m.genres) ? m.genres : [],
          poster:
            m.poster ||
            (/^tt\d+$/i.test(imdbId)
              ? `https://images.metahub.space/poster/medium/${imdbId}/img`
              : ''),
          backdrop:
            m.background ||
            (/^tt\d+$/i.test(imdbId)
              ? `https://images.metahub.space/background/medium/${imdbId}/img`
              : ''),
          overview: String(m.description || ''),
          cast: Array.isArray(m.cast) ? m.cast.slice(0, 4).join(', ') : '',
          director: Array.isArray(m.director) ? m.director.slice(0, 2).join(', ') : '',
        });
      }
    } catch {
      // Ignore fallback error
    }
  }

  return fallbackOut;
}

export async function fetchCinemaMetadataDetails(
  item: CinemaCatalogSearchItem,
  customTmdbKey = '',
): Promise<CinemaCatalogSearchItem> {
  const tmdbKey = customTmdbKey.trim() || getSavedTmdbApiKey();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7500);

  try {
    const params = new URLSearchParams({
      action: 'meta',
      type: item.mediaType,
      title: item.title,
      year: item.year || '',
      imdbId: item.imdbId || '',
      tmdbId: item.tmdbId || '',
    });
    if (tmdbKey) {
      params.set('tmdbKey', tmdbKey);
    }
    const res = await fetch(`/api/cinema?${params.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const data = (await res.json()) as {
        ok?: boolean;
        meta?: Partial<CinemaCatalogSearchItem>;
      };
      if (data?.ok && data.meta) {
        return {
          ...item,
          imdbId: data.meta.imdbId || item.imdbId,
          title: data.meta.title || item.title,
          year: data.meta.year || item.year,
          rating: data.meta.rating || item.rating,
          runtime: data.meta.runtime || item.runtime,
          genres:
            Array.isArray(data.meta.genres) && data.meta.genres.length > 0
              ? data.meta.genres
              : item.genres,
          poster: data.meta.poster || item.poster,
          backdrop: data.meta.backdrop || item.backdrop,
          overview: data.meta.overview || item.overview,
          director: data.meta.director || item.director,
          cast: data.meta.cast || item.cast,
        };
      }
    }
  } catch {
    // Return item as-is if enrichment fails
  } finally {
    window.clearTimeout(timer);
  }

  return item;
}

export function parseSeasonEpisodeTag(
  rawLabel: string,
): { season: number; episode: number; cleanLabel: string } | null {
  const match = rawLabel.match(/\bS(\d{1,2})\s*E(\d{1,3})\b/i);
  if (match) {
    return {
      season: Number.parseInt(match[1], 10),
      episode: Number.parseInt(match[2], 10),
      cleanLabel: rawLabel.trim(),
    };
  }
  const trMatch = rawLabel.match(/(\d{1,2})\.\s*Sezon\s*(\d{1,3})\.\s*Bolum/i);
  if (trMatch) {
    return {
      season: Number.parseInt(trMatch[1], 10),
      episode: Number.parseInt(trMatch[2], 10),
      cleanLabel: rawLabel.trim(),
    };
  }
  return null;
}

export function parseVodM3uPlaylist(rawM3uText: string): ParsedVodM3uEntry[] {
  const lines = rawM3uText.split(/\r?\n/);
  const entries: ParsedVodM3uEntry[] = [];
  let pendingInfo: {
    name: string;
    poster: string;
    year: string;
    genre: string;
    mediaType: CinemaMediaType;
  } | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;

    if (trimmed.startsWith('#EXTINF:')) {
      const logoMatch = trimmed.match(/tvg-logo="([^"]+)"/i);
      const groupMatch = trimmed.match(/group-title="([^"]+)"/i);
      const commaIdx = trimmed.lastIndexOf(',');
      let rawTitle = commaIdx >= 0 ? trimmed.slice(commaIdx + 1).trim() : 'Isimsiz Film';
      const yearMatch = rawTitle.match(/\((\d{4})\)/);
      const year = yearMatch ? yearMatch[1] : '';
      if (yearMatch) {
        rawTitle = rawTitle.replace(/\(\d{4}\)/, '').trim();
      }

      const groupRaw = groupMatch ? groupMatch[1].trim() : '';
      const isSeries =
        /\bS\d{1,2}\s*E\d{1,3}\b/i.test(rawTitle) || /dizi|series|season|sezon/i.test(groupRaw);

      pendingInfo = {
        name: rawTitle || 'VOD Icerik',
        poster: logoMatch ? logoMatch[1].trim() : '',
        year,
        genre: groupRaw,
        mediaType: isSeries ? 'series' : 'movie',
      };
      continue;
    }

    if (trimmed.startsWith('#')) continue;

    const normalized = normalizeUrl(trimmed);
    if (!isValidUrl(normalized)) {
      pendingInfo = null;
      continue;
    }

    if (pendingInfo) {
      entries.push({
        ...pendingInfo,
        url: normalized,
      });
      pendingInfo = null;
    } else {
      const fileGuess =
        normalized
          .split('?')[0]
          .split('/')
          .pop()
          ?.replace(/\.[a-z0-9]+$/i, '')
          .replace(/[-_]+/g, ' ')
          .trim() || 'VOD Film';
      entries.push({
        name: fileGuess,
        url: normalized,
        poster: '',
        year: '',
        genre: '',
        mediaType: 'movie',
      });
    }
  }

  return entries;
}

export const OPEN_CINEMA_STARTER_SAMPLES: ReadonlyArray<CinemaStarterSample> = [
  {
    name: 'Tears of Steel',
    urls: [
      'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8',
      'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4',
    ],
    cinemaMeta: {
      mediaType: 'movie',
      imdbId: 'tt2285752',
      year: '2012',
      rating: '6.6',
      runtime: '12 dk',
      genres: ['Bilim Kurgu', 'Aksiyon'],
      poster: 'https://images.metahub.space/poster/medium/tt2285752/img',
      backdrop: 'https://images.metahub.space/background/medium/tt2285752/img',
      director: 'Ian Hubert',
      cast: 'Derek de Lint, Sergio Hasselbaink, Rogier Schippers',
      overview:
        'Gelecegin Amsterdam sehrinde bir grup bilim insani ve savasci, dunyayi ele geciren robotlara karsi gecmisteki kritik bir ani kurtarmak icin son bir operasyon baslatir (Acik Kaynak Blender Vakfi 1080p HLS Demo).',
      shared: true,
      variantLabels: ['1080p HLS (Coklu Kalite)', '1080p MP4 (Yedek)'],
    },
  },
  {
    name: 'Sintel',
    urls: ['https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4'],
    cinemaMeta: {
      mediaType: 'movie',
      imdbId: 'tt1727587',
      year: '2010',
      rating: '7.4',
      runtime: '15 dk',
      genres: ['Fantastik', 'Macera', 'Animasyon'],
      poster: 'https://images.metahub.space/poster/medium/tt1727587/img',
      backdrop: 'https://images.metahub.space/background/medium/tt1727587/img',
      director: 'Colin Levy',
      cast: 'Halina Reijn, Thom Hoffman',
      overview:
        'Yalniz bir savasci olan Sintel, buyutup iyilestirdigi yavru ejderha Scales kacirildiktan sonra karli daglardan atesli diyarlara uzanan tehlikeli bir arayisa cikar (Acik Kaynak 1080p Sinema Testi).',
      shared: true,
      variantLabels: ['1080p HD MP4'],
    },
  },
  {
    name: 'Big Buck Bunny',
    urls: [
      'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
      'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
    ],
    cinemaMeta: {
      mediaType: 'movie',
      imdbId: 'tt1254207',
      year: '2008',
      rating: '6.4',
      runtime: '10 dk',
      genres: ['Animasyon', 'Komedi', 'Aile'],
      poster: 'https://images.metahub.space/poster/medium/tt1254207/img',
      backdrop: 'https://images.metahub.space/background/medium/tt1254207/img',
      director: 'Sacha Goedegebure',
      overview:
        'Ormanin iyi kalpli dev tavsani, kelebeklere ve orman sakinlerine zorbalik yapan uc haylaz kemirgene unutamayacaklari zekice bir ders hazirlar (HLS Coklu Cozunurluk Testi).',
      shared: true,
      variantLabels: ['1080p HLS (Adaptif)', '1080p MP4 (Direkt)'],
    },
  },
  {
    name: 'Elephants Dream',
    urls: ['https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4'],
    cinemaMeta: {
      mediaType: 'movie',
      imdbId: 'tt0807840',
      year: '2006',
      rating: '6.1',
      runtime: '11 dk',
      genres: ['Bilim Kurgu', 'Fantastik'],
      poster: 'https://images.metahub.space/poster/medium/tt0807840/img',
      backdrop: 'https://images.metahub.space/background/medium/tt0807840/img',
      director: 'Bassam Kurdali',
      cast: 'Tygo Gernandt, Cas Jansen',
      overview:
        'Sonsuz kablolar ve carklardan olusan gercekustu dev bir makinenin icinde yasayan Proog ve genc Emo, gerceklik algilarinin sinirlarini zorlayan bir yolculuga adim atar.',
      shared: true,
      variantLabels: ['1080p HD MP4'],
    },
  },
];
