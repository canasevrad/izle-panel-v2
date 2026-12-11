const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const GENRE_TR_MAP = {
  Action: 'Aksiyon',
  Adventure: 'Macera',
  Animation: 'Animasyon',
  Biography: 'Biyografi',
  Comedy: 'Komedi',
  Crime: 'Suc',
  Documentary: 'Belgesel',
  Drama: 'Dram',
  Family: 'Aile',
  Fantasy: 'Fantastik',
  History: 'Tarih',
  Horror: 'Korku',
  Music: 'Muzik',
  Musical: 'Muzikal',
  Mystery: 'Gizem',
  Romance: 'Romantik',
  'Sci-Fi': 'Bilim Kurgu',
  'Science Fiction': 'Bilim Kurgu',
  Sport: 'Spor',
  Thriller: 'Gerilim',
  War: 'Savas',
  Western: 'Western',
};

const TMDB_GENRE_ID_TR = {
  28: 'Aksiyon',
  12: 'Macera',
  16: 'Animasyon',
  35: 'Komedi',
  80: 'Suc',
  99: 'Belgesel',
  18: 'Dram',
  10751: 'Aile',
  14: 'Fantastik',
  36: 'Tarih',
  27: 'Korku',
  10402: 'Muzik',
  9648: 'Gizem',
  10749: 'Romantik',
  878: 'Bilim Kurgu',
  53: 'Gerilim',
  10752: 'Savas',
  37: 'Western',
  10759: 'Aksiyon & Macera',
  10765: 'Bilim Kurgu & Fantastik',
};

const ALLOWED_CINEMETA_GENRES = new Set([
  'Action',
  'Adventure',
  'Animation',
  'Biography',
  'Comedy',
  'Crime',
  'Documentary',
  'Drama',
  'Family',
  'Fantasy',
  'History',
  'Horror',
  'Mystery',
  'Romance',
  'Sci-Fi',
  'Sport',
  'Thriller',
  'War',
  'Western',
]);

function translateGenre(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  return GENRE_TR_MAP[clean] || clean;
}

function formatRuntimeTr(rawRuntime) {
  if (!rawRuntime) return '';
  if (typeof rawRuntime === 'number' && rawRuntime > 0) {
    const h = Math.floor(rawRuntime / 60);
    const m = rawRuntime % 60;
    return h > 0 ? (m > 0 ? `${h} sa ${m} dk` : `${h} sa`) : `${m} dk`;
  }
  const str = String(rawRuntime).trim();
  const minMatch = str.match(/^(\d+)\s*min/i);
  if (minMatch) {
    const total = Number.parseInt(minMatch[1], 10);
    if (total > 0) {
      const h = Math.floor(total / 60);
      const m = total % 60;
      return h > 0 ? (m > 0 ? `${h} sa ${m} dk` : `${h} sa`) : `${m} dk`;
    }
  }
  return str;
}

async function fetchJsonWithTimeout(url, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json, text/plain, */*',
        'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
        'User-Agent': USER_AGENT,
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeTitleKey(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9ğüşıöç]/gi, '');
}

function mapCinemetaMetaItem(m, mType) {
  if (!m) return null;
  const imdbId = String(m.imdb_id || m.id || '').trim();
  const title = String(m.name || '').trim();
  if (!title) return null;
  const yearRaw = String(m.releaseInfo || m.year || '').trim();
  const year = yearRaw.match(/\d{4}/)?.[0] || '';
  const validImdb = /^tt\d+$/i.test(imdbId) ? imdbId.toLowerCase() : '';
  const rawTmdb = m.moviedb_id || m.tmdb_id || '';
  const validTmdb = /^\d+$/.test(String(rawTmdb).trim()) ? String(rawTmdb).trim() : '';

  return {
    id: validImdb || `${mType}:${title}`,
    ...(validTmdb ? { tmdbId: validTmdb } : {}),
    imdbId: validImdb,
    mediaType: mType === 'series' ? 'series' : 'movie',
    title,
    year,
    rating: m.imdbRating ? String(m.imdbRating) : '',
    runtime: formatRuntimeTr(m.runtime),
    genres: Array.isArray(m.genres) ? m.genres.map(translateGenre).filter(Boolean) : [],
    poster:
      String(m.poster || '').trim() ||
      (validImdb ? `https://images.metahub.space/poster/medium/${validImdb}/img` : ''),
    backdrop:
      String(m.background || '').trim() ||
      (validImdb ? `https://images.metahub.space/background/medium/${validImdb}/img` : ''),
    overview: String(m.description || '').trim(),
    cast: Array.isArray(m.cast) ? m.cast.slice(0, 4).join(', ') : '',
    director: Array.isArray(m.director) ? m.director.slice(0, 2).join(', ') : '',
    source: 'cinemeta',
  };
}

async function fetchCinemetaLiveCatalog({ mediaType, catalogId, genre, skip }) {
  const safeType = mediaType === 'series' ? 'series' : 'movie';
  const safeCatalog = catalogId === 'imdbRating' ? 'imdbRating' : 'top';
  const safeGenre = ALLOWED_CINEMETA_GENRES.has(genre) ? genre : '';
  const safeSkip = Number.isFinite(skip) && skip > 0 ? Math.floor(skip) : 0;

  const extraParts = [];
  if (safeGenre) {
    extraParts.push(`genre=${encodeURIComponent(safeGenre)}`);
  }
  if (safeSkip > 0) {
    extraParts.push(`skip=${safeSkip}`);
  }

  const endpoint =
    extraParts.length > 0
      ? `https://v3-cinemeta.strem.io/catalog/${safeType}/${safeCatalog}/${extraParts.join('&')}.json`
      : `https://v3-cinemeta.strem.io/catalog/${safeType}/${safeCatalog}.json`;

  const data = await fetchJsonWithTimeout(endpoint, 5500);
  const metas = Array.isArray(data?.metas) ? data.metas : [];
  const items = [];
  const seen = new Set();

  for (const m of metas) {
    const mapped = mapCinemetaMetaItem(m, safeType);
    if (!mapped || !mapped.imdbId) continue;
    if (seen.has(mapped.imdbId)) continue;
    seen.add(mapped.imdbId);
    items.push(mapped);
  }

  return {
    items,
    hasMore: metas.length >= 20,
  };
}

async function searchTmdbTr(query, mediaTypeFilter, apiKey) {
  if (!apiKey) return [];
  const endpoint = `https://api.themoviedb.org/3/search/multi?api_key=${encodeURIComponent(
    apiKey,
  )}&language=tr-TR&query=${encodeURIComponent(query)}&include_adult=false`;
  const data = await fetchJsonWithTimeout(endpoint, 4500);
  const results = Array.isArray(data?.results) ? data.results : [];
  const out = [];

  for (const item of results) {
    const mType = item?.media_type === 'tv' ? 'series' : item?.media_type === 'movie' ? 'movie' : '';
    if (!mType) continue;
    if (mediaTypeFilter !== 'all' && mediaTypeFilter !== mType) continue;

    const title = String(item.title || item.name || '').trim();
    if (!title) continue;

    const dateStr = String(item.release_date || item.first_air_date || '');
    const year = dateStr.slice(0, 4);
    const rating =
      typeof item.vote_average === 'number' && item.vote_average > 0
        ? item.vote_average.toFixed(1)
        : '';
    const genres = Array.isArray(item.genre_ids)
      ? item.genre_ids.map((id) => TMDB_GENRE_ID_TR[id]).filter(Boolean)
      : [];

    out.push({
      id: `tmdb:${mType}:${item.id}`,
      tmdbId: String(item.id),
      imdbId: '',
      mediaType: mType,
      title,
      year,
      rating,
      runtime: '',
      genres,
      poster: item.poster_path ? `https://image.tmdb.org/t/p/w500${item.poster_path}` : '',
      backdrop: item.backdrop_path ? `https://image.tmdb.org/t/p/w1280${item.backdrop_path}` : '',
      overview: String(item.overview || '').trim(),
      cast: '',
      director: '',
      source: 'tmdb-tr',
    });
  }
  return out;
}

async function searchImdbSuggestions(query, mediaTypeFilter) {
  const clean = query.trim();
  if (!clean) return [];

  if (/^tt\d{5,10}$/i.test(clean)) {
    const imdbId = clean.toLowerCase();
    return [
      {
        id: imdbId,
        imdbId,
        mediaType: mediaTypeFilter === 'series' ? 'series' : 'movie',
        title: imdbId,
        year: '',
        rating: '',
        runtime: '',
        genres: [],
        poster: `https://images.metahub.space/poster/medium/${imdbId}/img`,
        backdrop: `https://images.metahub.space/background/medium/${imdbId}/img`,
        overview: '',
        cast: '',
        director: '',
        source: 'imdb-id',
      },
    ];
  }

  const asciiFirst =
    clean
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 1) || 'a';

  const endpoint = `https://v3.sg.media-imdb.com/suggestion/${asciiFirst}/${encodeURIComponent(
    clean,
  )}.json`;
  const data = await fetchJsonWithTimeout(endpoint, 4200);
  const list = Array.isArray(data?.d) ? data.d : [];
  const out = [];

  for (const item of list) {
    const id = String(item?.id || '').trim().toLowerCase();
    if (!/^tt\d+$/i.test(id)) continue;
    const qid = String(item?.qid || item?.q || '').toLowerCase();
    const isSeries =
      qid.includes('series') || qid.includes('tvmini') || qid.includes('tvshow');
    const isMovie =
      !isSeries &&
      (qid.includes('movie') ||
        qid.includes('feature') ||
        qid.includes('tvmovie') ||
        qid.includes('video') ||
        qid === '');
    if (!isSeries && !isMovie) continue;

    const mType = isSeries ? 'series' : 'movie';
    if (mediaTypeFilter !== 'all' && mediaTypeFilter !== mType) continue;

    const rawImg = String(item?.i?.imageUrl || '').trim();
    const resizedPoster = rawImg
      ? rawImg.replace(/\._V1_.*\.jpg$/i, '._V1_QL75_UX480_.jpg')
      : `https://images.metahub.space/poster/medium/${id}/img`;

    out.push({
      id,
      imdbId: id,
      mediaType: mType,
      title: String(item?.l || '').trim(),
      year: item?.y ? String(item.y) : '',
      rating: '',
      runtime: '',
      genres: [],
      poster: resizedPoster,
      backdrop: `https://images.metahub.space/background/medium/${id}/img`,
      overview: '',
      cast: String(item?.s || '').trim(),
      director: '',
      source: 'imdb',
    });
  }
  return out;
}

async function searchCinemetaCatalog(query, mediaTypeFilter) {
  const types =
    mediaTypeFilter === 'movie'
      ? ['movie']
      : mediaTypeFilter === 'series'
      ? ['series']
      : ['movie', 'series'];

  const settled = await Promise.allSettled(
    types.map((t) =>
      fetchJsonWithTimeout(
        `https://v3-cinemeta.strem.io/catalog/${t}/top/search=${encodeURIComponent(query)}.json`,
        4500,
      ),
    ),
  );

  const out = [];
  settled.forEach((entry, idx) => {
    if (entry.status !== 'fulfilled' || !entry.value) return;
    const mType = types[idx];
    const metas = Array.isArray(entry.value.metas) ? entry.value.metas : [];
    for (const m of metas.slice(0, 14)) {
      const mapped = mapCinemetaMetaItem(m, mType);
      if (mapped) out.push(mapped);
    }
  });
  return out;
}

async function searchItunesTrMovies(query) {
  const endpoint = `https://itunes.apple.com/search?term=${encodeURIComponent(
    query,
  )}&country=tr&media=movie&entity=movie&limit=8`;
  const data = await fetchJsonWithTimeout(endpoint, 3800);
  const results = Array.isArray(data?.results) ? data.results : [];
  return results
    .map((item) => {
      const title = String(item?.trackName || '').trim();
      if (!title) return null;
      const year = String(item?.releaseDate || '').slice(0, 4);
      const art = String(item?.artworkUrl100 || '').trim();
      const hiPoster = art ? art.replace(/100x100bb/i, '600x900bb') : '';
      const runtimeMin =
        typeof item?.trackTimeMillis === 'number' && item.trackTimeMillis > 0
          ? Math.round(item.trackTimeMillis / 60000)
          : 0;
      const genre = String(item?.primaryGenreName || '').trim();
      return {
        title,
        titleKey: normalizeTitleKey(title),
        year,
        poster: hiPoster,
        runtime: runtimeMin > 0 ? formatRuntimeTr(runtimeMin) : '',
        genres: genre ? [translateGenre(genre)] : [],
        overviewTr: String(item?.longDescription || item?.shortDescription || '').trim(),
        director: String(item?.artistName || '').trim(),
      };
    })
    .filter(Boolean);
}

async function fetchFullDetails({ imdbId, tmdbId, mediaType, title, year, tmdbKey }) {
  const safeType = mediaType === 'series' ? 'series' : 'movie';
  const result = {
    imdbId: imdbId ? imdbId.toLowerCase() : '',
    tmdbId: tmdbId && /^\d+$/.test(String(tmdbId).trim()) ? String(tmdbId).trim() : '',
    mediaType: safeType,
    title: title || '',
    year: year || '',
    rating: '',
    runtime: '',
    genres: [],
    poster: '',
    backdrop: '',
    overview: '',
    director: '',
    cast: '',
    episodes: [],
  };

  if (tmdbKey && (tmdbId || result.imdbId)) {
    let resolvedTmdbId = tmdbId;
    const tmdbType = safeType === 'series' ? 'tv' : 'movie';

    if (!resolvedTmdbId && /^tt\d+$/i.test(result.imdbId)) {
      const findData = await fetchJsonWithTimeout(
        `https://api.themoviedb.org/3/find/${encodeURIComponent(
          result.imdbId,
        )}?api_key=${encodeURIComponent(tmdbKey)}&external_source=imdb_id&language=tr-TR`,
        4000,
      );
      const foundItem =
        safeType === 'series' ? findData?.tv_results?.[0] : findData?.movie_results?.[0];
      if (foundItem?.id) {
        resolvedTmdbId = String(foundItem.id);
      }
    }

    if (resolvedTmdbId) {
      const detail = await fetchJsonWithTimeout(
        `https://api.themoviedb.org/3/${tmdbType}/${encodeURIComponent(
          resolvedTmdbId,
        )}?api_key=${encodeURIComponent(tmdbKey)}&language=tr-TR&append_to_response=external_ids,credits`,
        4500,
      );
      if (detail) {
        result.tmdbId = String(resolvedTmdbId);
        result.imdbId = String(detail?.external_ids?.imdb_id || result.imdbId || '').toLowerCase();
        result.title = String(detail.title || detail.name || result.title || '').trim();
        result.year = String(
          detail.release_date || detail.first_air_date || result.year || '',
        ).slice(0, 4);
        if (typeof detail.vote_average === 'number' && detail.vote_average > 0) {
          result.rating = detail.vote_average.toFixed(1);
        }
        const rt =
          typeof detail.runtime === 'number'
            ? detail.runtime
            : Array.isArray(detail.episode_run_time) && detail.episode_run_time[0]
            ? detail.episode_run_time[0]
            : 0;
        result.runtime = formatRuntimeTr(rt);
        if (Array.isArray(detail.genres)) {
          result.genres = detail.genres.map((g) => g?.name).filter(Boolean);
        }
        if (detail.poster_path) {
          result.poster = `https://image.tmdb.org/t/p/w500${detail.poster_path}`;
        }
        if (detail.backdrop_path) {
          result.backdrop = `https://image.tmdb.org/t/p/w1280${detail.backdrop_path}`;
        }
        const trOverview = String(detail.overview || '').trim();
        if (trOverview) {
          result.overview = trOverview;
        }
        if (Array.isArray(detail?.credits?.cast)) {
          result.cast = detail.credits.cast
            .slice(0, 4)
            .map((c) => c?.name)
            .filter(Boolean)
            .join(', ');
        }
        if (Array.isArray(detail?.credits?.crew)) {
          const dirs = detail.credits.crew
            .filter((c) => c?.job === 'Director')
            .slice(0, 2)
            .map((c) => c?.name)
            .filter(Boolean);
          if (dirs.length > 0) result.director = dirs.join(', ');
        }
      }
    }
  }

  if (/^tt\d+$/i.test(result.imdbId)) {
    const cleanImdb = result.imdbId.toLowerCase();
    const cmData = await fetchJsonWithTimeout(
      `https://v3-cinemeta.strem.io/meta/${safeType}/${cleanImdb}.json`,
      5200,
    );
    const meta = cmData?.meta;
    if (meta) {
      const cmTmdb = meta.moviedb_id || meta.tmdb_id || '';
      if (!result.tmdbId && /^\d+$/.test(String(cmTmdb).trim())) {
        result.tmdbId = String(cmTmdb).trim();
      }
      if (!result.title && meta.name) result.title = String(meta.name).trim();
      if (!result.year) {
        const yr = String(meta.releaseInfo || meta.year || '').match(/\d{4}/)?.[0];
        if (yr) result.year = yr;
      }
      if (meta.imdbRating) result.rating = String(meta.imdbRating);
      if (!result.runtime && meta.runtime) result.runtime = formatRuntimeTr(meta.runtime);
      if (result.genres.length === 0 && Array.isArray(meta.genres)) {
        result.genres = meta.genres.map(translateGenre).filter(Boolean);
      }
      if (!result.poster) {
        result.poster =
          String(meta.poster || '').trim() ||
          `https://images.metahub.space/poster/medium/${cleanImdb}/img`;
      }
      if (!result.backdrop) {
        result.backdrop =
          String(meta.background || '').trim() ||
          `https://images.metahub.space/background/medium/${cleanImdb}/img`;
      }
      if (!result.overview && meta.description) {
        result.overview = String(meta.description).trim();
      }
      if (!result.cast && Array.isArray(meta.cast)) {
        result.cast = meta.cast.slice(0, 4).join(', ');
      }
      if (!result.director && Array.isArray(meta.director)) {
        result.director = meta.director.slice(0, 2).join(', ');
      }

      if (safeType === 'series' && Array.isArray(meta.videos)) {
        const eps = [];
        for (const v of meta.videos) {
          const season = Number(v?.season);
          const episode = Number(v?.episode ?? v?.number);
          if (!Number.isFinite(season) || !Number.isFinite(episode) || episode <= 0) continue;
          if (season < 0) continue;
          eps.push({
            id: String(v.id || `${cleanImdb}:${season}:${episode}`),
            season,
            episode,
            title: String(v.name || v.title || `${episode}. Bolum`).trim(),
            overview: String(v.overview || v.description || '').trim(),
            thumbnail: String(v.thumbnail || '').trim(),
            released: v.released ? String(v.released).slice(0, 10) : '',
          });
        }
        eps.sort((a, b) => {
          if (a.season === 0 && b.season !== 0) return 1;
          if (b.season === 0 && a.season !== 0) return -1;
          if (a.season !== b.season) return a.season - b.season;
          return a.episode - b.episode;
        });
        result.episodes = eps;
      }
    } else {
      if (!result.poster) {
        result.poster = `https://images.metahub.space/poster/medium/${cleanImdb}/img`;
      }
      if (!result.backdrop) {
        result.backdrop = `https://images.metahub.space/background/medium/${cleanImdb}/img`;
      }
    }
  }

  if (safeType === 'movie' && result.title && !tmdbKey) {
    const trHits = await searchItunesTrMovies(result.title);
    if (trHits.length > 0) {
      const targetKey = normalizeTitleKey(result.title);
      const matched =
        trHits.find(
          (item) =>
            (result.year && item.year === result.year) ||
            (targetKey && item.titleKey === targetKey),
        ) || trHits[0];

      if (matched) {
        if (matched.overviewTr && matched.overviewTr.length > 25) {
          result.overview = matched.overviewTr;
        }
        if (result.genres.length === 0 && matched.genres.length > 0) {
          result.genres = matched.genres;
        }
        if (!result.runtime && matched.runtime) {
          result.runtime = matched.runtime;
        }
        if (!result.director && matched.director) {
          result.director = matched.director;
        }
        if (!result.poster && matched.poster) {
          result.poster = matched.poster;
        }
      }
    }
  }

  return result;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  const action = String(
    (Array.isArray(req.query?.action) ? req.query.action[0] : req.query?.action) || 'search',
  )
    .trim()
    .toLowerCase();

  if (action === 'subtitle') {
    const rawSubUrl = String(
      (Array.isArray(req.query?.url) ? req.query.url[0] : req.query?.url) || '',
    ).trim();
    if (!/^https?:\/\//i.test(rawSubUrl)) {
      return res.status(400).json({ ok: false, error: 'Gecersiz altyazi URL adresi.' });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const subRes = await fetch(rawSubUrl, {
        method: 'GET',
        headers: { 'User-Agent': USER_AGENT, Accept: '*/*' },
        signal: controller.signal,
      });
      if (!subRes.ok) {
        return res.status(subRes.status).send(`Subtitle HTTP ${subRes.status}`);
      }
      const buf = Buffer.from(await subRes.arrayBuffer());
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.status(200).send(buf);
    } catch (err) {
      return res
        .status(502)
        .send(err instanceof Error ? err.message : 'Altyazi indirilemedi.');
    } finally {
      clearTimeout(timer);
    }
  }

  // 1b. Stremio Eklenti Manifest & Stream Sunucu Koprusu (Turkiye ISS / Ofis Guvenlik Duvari & CORS asimi)
  if (action === 'addon_manifest') {
    const rawManifestUrl = String(
      (Array.isArray(req.query?.url) ? req.query.url[0] : req.query?.url) || '',
    ).trim();
    if (!/^https?:\/\//i.test(rawManifestUrl)) {
      return res.status(400).json({ ok: false, error: 'Gecersiz manifest.json URL adresi.' });
    }
    const data = await fetchJsonWithTimeout(rawManifestUrl, 6500);
    if (!data || typeof data !== 'object' || !data.name) {
      return res
        .status(502)
        .json({ ok: false, error: 'Stremio eklenti sunucusu gecerli manifest dondurmedi.' });
    }
    res.setHeader('Cache-Control', 'public, max-age=1800');
    return res.status(200).json({ ok: true, manifest: data });
  }

  if (action === 'addon_streams') {
    const rawBase = String(
      (Array.isArray(req.query?.base) ? req.query.base[0] : req.query?.base) || '',
    )
      .trim()
      .replace(/\/+$/, '');
    const mType =
      String((Array.isArray(req.query?.type) ? req.query.type[0] : req.query?.type) || 'movie') ===
      'series'
        ? 'series'
        : 'movie';
    const streamId = String(
      (Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id) || '',
    ).trim();

    if (!/^https?:\/\//i.test(rawBase) || !streamId) {
      return res.status(400).json({ ok: false, error: 'Eksik Stremio stream parametresi.' });
    }

    const endpoint = `${rawBase}/stream/${mType}/${encodeURIComponent(streamId)}.json`;
    const data = await fetchJsonWithTimeout(endpoint, 7000);
    const streams = Array.isArray(data?.streams) ? data.streams : [];
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.status(200).json({ ok: true, streams });
  }

  // 1c. Resmi Stremio OpenSubtitles v3 Otomatik Turkce / Ingilizce Altyazi Bulucu
  if (action === 'opensubtitles') {
    const mType =
      String((Array.isArray(req.query?.type) ? req.query.type[0] : req.query?.type) || 'movie') ===
      'series'
        ? 'series'
        : 'movie';
    const imdbId = String(
      (Array.isArray(req.query?.imdbId) ? req.query.imdbId[0] : req.query?.imdbId) || '',
    )
      .trim()
      .toLowerCase();
    const season = Number.parseInt(
      String((Array.isArray(req.query?.season) ? req.query.season[0] : req.query?.season) || '0'),
      10,
    );
    const episode = Number.parseInt(
      String((Array.isArray(req.query?.episode) ? req.query.episode[0] : req.query?.episode) || '0'),
      10,
    );

    if (!/^tt\d+$/i.test(imdbId)) {
      return res.status(200).json({ ok: true, subtitles: [] });
    }

    const subTargetId =
      mType === 'series' && season > 0 && episode > 0
        ? `${imdbId}:${season}:${episode}`
        : imdbId;

    const endpoint = `https://opensubtitles-v3.strem.io/subtitles/${mType}/${encodeURIComponent(
      subTargetId,
    )}.json`;
    const data = await fetchJsonWithTimeout(endpoint, 6000);
    const rawSubs = Array.isArray(data?.subtitles) ? data.subtitles : [];

    const trSubs = [];
    const enSubs = [];

    for (const s of rawSubs) {
      const url = typeof s?.url === 'string' ? s.url.trim() : '';
      if (!/^https?:\/\//i.test(url)) continue;
      const lang = String(s?.lang || '').toLowerCase();
      if (lang === 'tur' || lang === 'tr' || lang.includes('turk')) {
        if (trSubs.length < 6) {
          trSubs.push({
            label: `🇹🇷 Turkce #${trSubs.length + 1} (OpenSubtitles)`,
            lang: 'tr',
            url,
          });
        }
      } else if (lang === 'eng' || lang === 'en') {
        if (enSubs.length < 2) {
          enSubs.push({
            label: `🇬🇧 English #${enSubs.length + 1} (OpenSubtitles)`,
            lang: 'en',
            url,
          });
        }
      }
    }

    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.status(200).json({ ok: true, subtitles: [...trSubs, ...enSubs] });
  }

  if (action === 'catalog') {
    const mediaType = String(
      (Array.isArray(req.query?.type) ? req.query.type[0] : req.query?.type) || 'movie',
    ).trim();
    const catalogId = String(
      (Array.isArray(req.query?.catalog) ? req.query.catalog[0] : req.query?.catalog) || 'top',
    ).trim();
    const genre = String(
      (Array.isArray(req.query?.genre) ? req.query.genre[0] : req.query?.genre) || '',
    ).trim();
    const skipRaw = Number.parseInt(
      String((Array.isArray(req.query?.skip) ? req.query.skip[0] : req.query?.skip) || '0'),
      10,
    );

    const feed = await fetchCinemetaLiveCatalog({
      mediaType,
      catalogId,
      genre,
      skip: Number.isFinite(skipRaw) ? skipRaw : 0,
    });

    res.setHeader('Cache-Control', 'public, max-age=1800');
    return res.status(200).json({
      ok: true,
      items: feed.items,
      hasMore: feed.hasMore,
    });
  }

  const userTmdbKey = String(
    (Array.isArray(req.query?.tmdbKey) ? req.query.tmdbKey[0] : req.query?.tmdbKey) || '',
  ).trim();
  const effectiveTmdbKey = userTmdbKey || String(process.env.TMDB_API_KEY || '').trim();

  if (action === 'meta') {
    const imdbId = String(
      (Array.isArray(req.query?.imdbId) ? req.query.imdbId[0] : req.query?.imdbId) || '',
    ).trim();
    const tmdbId = String(
      (Array.isArray(req.query?.tmdbId) ? req.query.tmdbId[0] : req.query?.tmdbId) || '',
    ).trim();
    const mediaType = String(
      (Array.isArray(req.query?.type) ? req.query.type[0] : req.query?.type) || 'movie',
    ).trim();
    const title = String(
      (Array.isArray(req.query?.title) ? req.query.title[0] : req.query?.title) || '',
    ).trim();
    const year = String(
      (Array.isArray(req.query?.year) ? req.query.year[0] : req.query?.year) || '',
    ).trim();

    const meta = await fetchFullDetails({
      imdbId,
      tmdbId,
      mediaType,
      title,
      year,
      tmdbKey: effectiveTmdbKey,
    });
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.status(200).json({ ok: true, meta });
  }

  const query = String(
    (Array.isArray(req.query?.q) ? req.query.q[0] : req.query?.q) || '',
  ).trim();
  const typeFilter = String(
    (Array.isArray(req.query?.type) ? req.query.type[0] : req.query?.type) || 'all',
  )
    .trim()
    .toLowerCase();

  if (!query) {
    return res.status(200).json({ ok: true, results: [] });
  }

  const [tmdbSettled, cmSettled, imdbSettled, itunesSettled] = await Promise.allSettled([
    effectiveTmdbKey ? searchTmdbTr(query, typeFilter, effectiveTmdbKey) : Promise.resolve([]),
    searchCinemetaCatalog(query, typeFilter),
    searchImdbSuggestions(query, typeFilter),
    typeFilter !== 'series' ? searchItunesTrMovies(query) : Promise.resolve([]),
  ]);

  const tmdbList = tmdbSettled.status === 'fulfilled' ? tmdbSettled.value : [];
  const cmList = cmSettled.status === 'fulfilled' ? cmSettled.value : [];
  const imdbList = imdbSettled.status === 'fulfilled' ? imdbSettled.value : [];
  const itunesList = itunesSettled.status === 'fulfilled' ? itunesSettled.value : [];

  const merged = [];
  const seenImdb = new Set();
  const seenTitleYear = new Set();

  const pushUnique = (candidate) => {
    if (!candidate || !candidate.title) return;
    const imdbKey = candidate.imdbId ? candidate.imdbId.toLowerCase() : '';
    const tyKey = `${candidate.mediaType}:${normalizeTitleKey(candidate.title)}:${
      candidate.year || ''
    }`;

    if (imdbKey && seenImdb.has(imdbKey)) {
      const existing = merged.find((item) => item.imdbId?.toLowerCase() === imdbKey);
      if (existing) {
        if (!existing.rating && candidate.rating) existing.rating = candidate.rating;
        if (!existing.overview && candidate.overview) existing.overview = candidate.overview;
        if (existing.genres.length === 0 && candidate.genres?.length) {
          existing.genres = candidate.genres;
        }
        if (!existing.runtime && candidate.runtime) existing.runtime = candidate.runtime;
        if (!existing.backdrop && candidate.backdrop) existing.backdrop = candidate.backdrop;
      }
      return;
    }

    if (seenTitleYear.has(tyKey)) return;

    if (!candidate.overview || candidate.source !== 'tmdb-tr') {
      const cKey = normalizeTitleKey(candidate.title);
      const trMatch = itunesList.find(
        (tr) =>
          (cKey && tr.titleKey === cKey) ||
          (candidate.year && tr.year === candidate.year && tr.titleKey === cKey),
      );
      if (trMatch) {
        if (trMatch.overviewTr && (!candidate.overview || candidate.source !== 'tmdb-tr')) {
          candidate.overview = trMatch.overviewTr;
        }
        if ((!candidate.genres || candidate.genres.length === 0) && trMatch.genres.length > 0) {
          candidate.genres = trMatch.genres;
        }
        if (!candidate.runtime && trMatch.runtime) {
          candidate.runtime = trMatch.runtime;
        }
      }
    }

    if (imdbKey) seenImdb.add(imdbKey);
    seenTitleYear.add(tyKey);
    merged.push(candidate);
  };

  for (const item of tmdbList) pushUnique(item);
  for (const item of cmList) pushUnique(item);
  for (const item of imdbList) pushUnique(item);

  res.setHeader('Cache-Control', 'public, max-age=900');
  return res.status(200).json({
    ok: true,
    results: merged.slice(0, 24),
  });
}
