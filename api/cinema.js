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
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

const NON_JAV_CODE_PREFIXES = new Set([
  'UTF', 'ISO', 'WEB', 'HDR', 'SDR', 'DTS', 'AAC', 'AVC', 'HEVC', 'FPS',
  'VOL', 'PART', 'EP', 'SE', 'SEASON', 'COVID', 'APOLLO', 'AREA', 'CATCH',
  'DISTRICT', 'OCEAN', 'SAW', 'FAST', 'JOHN', 'IRON', 'SPIDER', 'STAR', 'TOP',
]);

function extractCatalogSearchParts(rawQuery) {
  const cleaned = String(rawQuery || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const hasCjk = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(cleaned);

  let javCode = '';
  const codeMatch = cleaned.match(/(?:^|[\s(\[【])([A-Za-z]{2,6})\s*[-_]\s*(\d{2,5})(?=$|[\s)\]】：:.,])/);
  if (codeMatch) {
    const pfx = codeMatch[1].toUpperCase();
    if (!NON_JAV_CODE_PREFIXES.has(pfx)) {
      javCode = `${pfx}-${codeMatch[2]}`;
    }
  }

  const queries = [];
  const addQ = (q) => {
    const t = String(q || '')
      .replace(/^[\s()\[\]【】「」『』"'•\-–:|]+|[\s()\[\]【】「」『』"'•\-–:|。！？]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (t.length >= 2 && !queries.includes(t)) {
      queries.push(t);
    }
  };

  for (const m of cleaned.matchAll(/[（(\[【]([^（）()\[\]【】]{2,140})[）)\]】]/g)) {
    addQ(m[1]);
  }

  if (javCode) {
    const withoutCode = cleaned
      .replace(new RegExp(javCode.replace('-', '\\s*[-_]\\s*'), 'ig'), ' ')
      .replace(/[()（）\[\]【】]/g, ' ');
    addQ(withoutCode);
  }

  addQ(cleaned);

  for (const existing of [...queries]) {
    if (/[\u3040-\u30ff\u3400-\u9fff]/.test(existing)) {
      const firstClause = existing.split(/[\s　。！？!?:：〜~]+/)[0]?.trim() || '';
      if (firstClause.length >= 4) {
        addQ(firstClause);
      }
    }
  }

  if (javCode) {
    addQ(javCode);
    addQ(javCode.replace('-', ' '));
  }

  return {
    cleaned,
    javCode,
    hasCjk,
    queries: queries.slice(0, 5),
  };
}

async function fetchTextHtmlWithTimeout(url, timeoutMs = 4000, extraHeaders = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9,ja;q=0.8,tr;q=0.7',
        'User-Agent': USER_AGENT,
        ...extraHeaders,
      },
      signal: controller.signal,
    });
    if (!res.ok) return '';
    return await res.text();
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

function decodeHtmlEntitiesBasic(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .trim();
}

async function searchJavPublicCatalogFallback(javCode, cjkHintTitle = '') {
  if (!javCode) return [];
  const [prefix, numRaw] = javCode.toUpperCase().split('-');
  if (!prefix || !numRaw) return [];

  const padded5 = numRaw.padStart(5, '0');
  const dmmCandidates = Array.from(
    new Set([
      `${prefix.toLowerCase()}${padded5}`,
      `${prefix.toLowerCase()}${numRaw.padStart(3, '0')}`,
      `1${prefix.toLowerCase()}${padded5}`,
    ]),
  );

  for (const cid of dmmCandidates) {
    const r18 = await fetchJsonWithTimeout(
      `https://r18.dev/videos/vod/movies/detail/-/combined=${encodeURIComponent(cid)}/json`,
      3600,
    );
    if (r18 && (r18.dvd_id || r18.title_ja || r18.title_en)) {
      const jaTitle = String(r18.title_ja || '').trim();
      const enTitle = String(r18.title_en || '').trim();
      const baseTitle = enTitle || jaTitle || cjkHintTitle || javCode;
      const displayTitle = baseTitle.toUpperCase().includes(javCode)
        ? baseTitle
        : `${javCode} • ${baseTitle}`;
      const year = String(r18.release_date || '').slice(0, 4);
      const runtime = r18.runtime_mins ? formatRuntimeTr(Number(r18.runtime_mins)) : '';
      const fullJacket = String(r18.jacket_full_url || '').trim();
      const poster = String(r18.jacket_thumb_url || fullJacket || '').trim();
      const actresses = Array.isArray(r18.actresses)
        ? r18.actresses
            .map((a) => a?.name_romaji || a?.name_en || a?.name_kanji || '')
            .filter(Boolean)
            .slice(0, 5)
            .join(', ')
        : '';
      const directors = Array.isArray(r18.directors)
        ? r18.directors
            .map((d) => d?.name_romaji || d?.name_en || d?.name_kanji || '')
            .filter(Boolean)
            .slice(0, 2)
            .join(', ')
        : '';
      const studio = String(r18.maker_name_en || r18.maker_name_ja || '').trim();
      const rawSynopsis = String(r18.comment_en || r18.comment_ja || jaTitle || '').trim();
      const overviewTr = rawSynopsis ? await translateSynopsisToTurkish(rawSynopsis) : '';
      const rawCats = Array.isArray(r18.categories)
        ? r18.categories
            .map((c) => c?.name_en || '')
            .filter(Boolean)
            .slice(0, 4)
        : [];
      const genres = ['Dram', ...(studio ? [studio] : []), ...rawCats].slice(0, 4);

      return [
        {
          id: `jav:${javCode}`,
          imdbId: '',
          mediaType: 'movie',
          title: displayTitle,
          year,
          rating: '',
          runtime,
          genres,
          poster: fullJacket || poster,
          backdrop: fullJacket || poster,
          overview: overviewTr || (jaTitle && jaTitle !== baseTitle ? jaTitle : ''),
          cast: actresses,
          director: directors,
          source: 'jav-catalog',
        },
      ];
    }
  }

  const jdbHtml = await fetchTextHtmlWithTimeout(
    `https://www.javdatabase.com/movies/${encodeURIComponent(javCode.toLowerCase())}/`,
    3800,
  );
  if (jdbHtml && jdbHtml.includes(javCode.toUpperCase())) {
    const ogTitleM = jdbHtml.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i);
    const ogImgM = jdbHtml.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i);
    const dateM = jdbHtml.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
    const runtimeM = jdbHtml.match(/\b(\d{2,3})\s*(?:min|minutes)\b/i);
    const idolMatches = Array.from(
      jdbHtml.matchAll(/href=["']https?:\/\/www\.javdatabase\.com\/idols\/[^"']+["'][^>]*>([^<]{2,45})<\/a>/gi),
    ).map((m) => decodeHtmlEntitiesBasic(m[1]));
    const uniqueCast = Array.from(new Set(idolMatches.filter((n) => !/idol|actress/i.test(n)))).slice(0, 5);

    let cleanOgTitle = decodeHtmlEntitiesBasic(ogTitleM?.[1] || '')
      .replace(/\s*[-|]\s*JAV\s*Database.*$/i, '')
      .trim();
    if (!cleanOgTitle) {
      cleanOgTitle = cjkHintTitle ? `${javCode} • ${cjkHintTitle}` : javCode;
    }
    const trTitleDesc = await translateSynopsisToTurkish(
      cjkHintTitle || cleanOgTitle.replace(javCode, '').trim(),
    );
    const coverUrl = (ogImgM?.[1] || '').trim();

    return [
      {
        id: `jav:${javCode}`,
        imdbId: '',
        mediaType: 'movie',
        title:
          cjkHintTitle && !cleanOgTitle.includes(cjkHintTitle)
            ? `${javCode} • ${cjkHintTitle}`
            : cleanOgTitle,
        year: dateM ? dateM[1] : '',
        rating: '',
        runtime: runtimeM ? formatRuntimeTr(Number(runtimeM[1])) : '',
        genres: ['Dram'],
        poster: coverUrl,
        backdrop: coverUrl,
        overview: trTitleDesc || cleanOgTitle,
        cast: uniqueCast.join(', '),
        director: '',
        source: 'jav-catalog',
      },
    ];
  }

  return [];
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
  const parts = extractCatalogSearchParts(query);
  const candidateQueries = parts.queries.length > 0 ? parts.queries : [query.trim()];
  const out = [];
  const seenTmdbIds = new Set();

  const ingestResults = (results, forcedMediaType = '') => {
    for (const item of results) {
      if (!item?.id) continue;
      const mType =
        forcedMediaType ||
        (item?.media_type === 'tv' ? 'series' : item?.media_type === 'movie' ? 'movie' : '');
      if (!mType) continue;
      if (mediaTypeFilter !== 'all' && mediaTypeFilter !== mType) continue;

      const dedupKey = `${mType}:${item.id}`;
      if (seenTmdbIds.has(dedupKey)) continue;

      const rawTitle = String(
        item.title || item.name || item.original_title || item.original_name || '',
      ).trim();
      if (!rawTitle) continue;
      seenTmdbIds.add(dedupKey);

      const origTitle = String(item.original_title || item.original_name || '').trim();
      const displayTitle =
        parts.javCode && !rawTitle.toUpperCase().includes(parts.javCode)
          ? `${parts.javCode} • ${rawTitle}`
          : origTitle && origTitle !== rawTitle && parts.hasCjk && !rawTitle.includes(origTitle)
          ? `${rawTitle} (${origTitle})`
          : rawTitle;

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
        title: displayTitle,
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
  };

  const primaryBatch = candidateQueries.slice(0, 2);
  const reqPromises = [];
  for (const q of primaryBatch) {
    reqPromises.push(
      fetchJsonWithTimeout(
        `https://api.themoviedb.org/3/search/multi?api_key=${encodeURIComponent(
          apiKey,
        )}&language=tr-TR&include_adult=true&query=${encodeURIComponent(q)}`,
        4200,
      ).then((d) => ({ list: Array.isArray(d?.results) ? d.results : [], forced: '' })),
    );
    if (mediaTypeFilter !== 'series') {
      reqPromises.push(
        fetchJsonWithTimeout(
          `https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(
            apiKey,
          )}&language=tr-TR&include_adult=true&query=${encodeURIComponent(q)}`,
          4200,
        ).then((d) => ({ list: Array.isArray(d?.results) ? d.results : [], forced: 'movie' })),
      );
      if (parts.hasCjk || parts.javCode) {
        reqPromises.push(
          fetchJsonWithTimeout(
            `https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(
              apiKey,
            )}&language=ja-JP&include_adult=true&query=${encodeURIComponent(q)}`,
            4200,
          ).then((d) => ({ list: Array.isArray(d?.results) ? d.results : [], forced: 'movie' })),
        );
      }
    }
  }

  const batchSettled = await Promise.allSettled(reqPromises);
  for (const s of batchSettled) {
    if (s.status === 'fulfilled' && s.value.list.length > 0) {
      ingestResults(s.value.list, s.value.forced);
    }
  }

  if (out.length === 0 && candidateQueries.length > 2) {
    for (const q of candidateQueries.slice(2)) {
      const fallbackData = await fetchJsonWithTimeout(
        `https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(
          apiKey,
        )}&language=${parts.hasCjk ? 'ja-JP' : 'tr-TR'}&include_adult=true&query=${encodeURIComponent(q)}`,
        3800,
      );
      if (Array.isArray(fallbackData?.results) && fallbackData.results.length > 0) {
        ingestResults(fallbackData.results, 'movie');
        if (out.length > 0) break;
      }
    }
  }

  for (let i = 0; i < Math.min(out.length, 3); i += 1) {
    if (out[i].overview && !looksAlreadyTurkishText(out[i].overview)) {
      out[i].overview = await translateSynopsisToTurkish(out[i].overview);
    }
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
          result.overview = looksAlreadyTurkishText(trOverview)
            ? trOverview
            : await translateSynopsisToTurkish(trOverview);
        } else {
          const enDetail = await fetchJsonWithTimeout(
            `https://api.themoviedb.org/3/${tmdbType}/${encodeURIComponent(
              resolvedTmdbId,
            )}?api_key=${encodeURIComponent(tmdbKey)}&language=en-US`,
            3200,
          );
          let foreignOv = String(enDetail?.overview || '').trim();
          if (!foreignOv && detail.original_language && detail.original_language !== 'en') {
            const origDetail = await fetchJsonWithTimeout(
              `https://api.themoviedb.org/3/${tmdbType}/${encodeURIComponent(
                resolvedTmdbId,
              )}?api_key=${encodeURIComponent(tmdbKey)}&language=${encodeURIComponent(
                detail.original_language,
              )}`,
              3200,
            );
            foreignOv = String(origDetail?.overview || '').trim();
          }
          if (foreignOv) {
            result.overview = await translateSynopsisToTurkish(foreignOv);
          }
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


const TURKISH_CHAR_HINT_RE = /[ğüşıöçĞÜŞİÖÇ]|\b(bir|ve|ile|icin|olan|olarak|sonra|karsi|hayat|genc|kadin|adam|tutku|gizli|ask)\b/i;

const ADULT_THEME_RULES = [
  { re: /\b(erotic\s*thriller|thriller|gerilim|suspense|obsession|saplanti|stalker)\b/i, tag: 'Erotik Gerilim & Saplanti' },
  { re: /\b(affair|infidelity|unfaithful|cheating|yasak\s*ask|ihanet|aldatma|married|wife|husband)\b/i, tag: 'Yasak Iliski & Sadakatsizlik' },
  { re: /\b(romance|romantic|passion|love|sensual|tutku|romantik|duygusal)\b/i, tag: 'Tutkulu & Romantik' },
  { re: /\b(bdsm|fetish|dominat|submiss|bondage|secretary|fifty\s*shades)\b/i, tag: 'BDSM / Guc Dinamigi' },
  { re: /\b(comedy|parody|komedi)\b/i, tag: 'Yetiskin Komedi' },
  { re: /\b(drama|dram|arthouse|festival)\b/i, tag: 'Yetiskin Dram' },
  { re: /\b(vintage|classic|retro|70s|80s|90s|tinto\s*brass|emmanuelle|caligula)\b/i, tag: 'Kult / Klasik Erotik' },
  { re: /\b(4k|uhd|2160p|1080p|fhd)\b/i, tag: 'Yuksek Cozunurluk' },
];

const KNOWN_ADULT_STUDIOS_RE =
  /\b(Dorcel|Marc\s*Dorcel|Brazzers|Private|Playboy|Penthouse|Wicked|Vivid|Vixen|Tushy|Blacked|Deeper|Digital\s*Playground|Naughty\s*America|Reality\s*Kings|Evil\s*Angel|BangBros|Mofos|MetArt|Hegre|Erika\s*Lust|Harmony|Sweet\s*Sinner|New\s*Sensations|Pure\s*Taboo|Adult\s*Time)\b/i;

function looksAlreadyTurkishText(text) {
  const s = String(text || '').trim();
  if (!s) return false;
  return TURKISH_CHAR_HINT_RE.test(s);
}

async function translateSynopsisToTurkish(rawText) {
  const clean = String(rawText || '').trim();
  if (!clean || clean.length < 8 || looksAlreadyTurkishText(clean)) {
    return clean;
  }

  const sliced = clean.slice(0, 1400);
  const endpoint = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=tr&dt=t&q=${encodeURIComponent(
    sliced,
  )}`;
  const data = await fetchJsonWithTimeout(endpoint, 3600);
  if (Array.isArray(data) && Array.isArray(data[0])) {
    const joined = data[0]
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('')
      .trim();
    if (joined.length >= 8) {
      return joined;
    }
  }
  return clean;
}

async function sleepCinemaMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchTmdbJsonWithRetry(url, timeoutMs = 4500) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.status === 429 || (res.status >= 500 && res.status <= 504)) {
        const retryHdr = Number.parseInt(res.headers.get('retry-after') || '0', 10);
        const waitMs =
          Number.isFinite(retryHdr) && retryHdr > 0 && retryHdr <= 4
            ? retryHdr * 1000
            : 550 * (attempt + 1);
        await sleepCinemaMs(waitMs);
        continue;
      }

      if (res.status === 404) {
        return { ok: false, notFound: true, data: null };
      }
      if (!res.ok) {
        return { ok: false, transient: true, data: null };
      }
      const data = await res.json();
      return { ok: true, data };
    } catch {
      clearTimeout(timer);
      if (attempt < 2) {
        await sleepCinemaMs(450 * (attempt + 1));
        continue;
      }
      return { ok: false, transient: true, data: null };
    }
  }
  return { ok: false, transient: true, data: null };
}

function cleanVodRawTitleForLookup(rawTitle) {
  let s = String(rawTitle || '').trim();
  if (!s) {
    return {
      cleanTitle: '',
      altQueries: [],
      extractedYear: '',
      explicitTmdbSlugId: '',
      studio: '',
      quality: '',
      hasUncutHint: false,
    };
  }

  // Eger baslikta dogrudan TMDB slug veya URL geciyorsa ("1126629-live-show-4" vb.) yakala:
  const slugMatch = s.match(/(?:themoviedb\.org\/movie\/|\b)(\d{5,8})-[a-z0-9-]+/i);
  const explicitTmdbSlugId = slugMatch ? slugMatch[1] : '';

  const hasUncutHint = /\b(sansursuz|sansürsüz|uncut|unrated|explicit|erotik|erotic|18\+|\+18)\b/i.test(
    s,
  );
  if (!s.includes(' ') && (s.match(/\./g) || []).length >= 2) {
    s = s.replace(/\./g, ' ');
  }

  const yearMatch = s.match(/(?:\(|\[|\b)(19\d{2}|20\d{2})(?:\)|\]|\b)/);
  const extractedYear = yearMatch ? yearMatch[1] : '';
  const studioMatch = s.match(KNOWN_ADULT_STUDIOS_RE);
  const studio = studioMatch ? studioMatch[1].trim() : '';
  const qualMatch = s.match(/\b(4K|UHD|2160p|1080p|FHD|720p|HD|HEVC)\b/i);
  const quality = qualMatch ? qualMatch[1].toUpperCase() : '';

  s = s.replace(/^[\s|┃\[({★☆➤►•\-_:]+/, '');
  s = s.replace(/^\d{1,4}\s*[.\-:|]\s+(?=[A-Za-zÇĞİÖŞÜçğıöşü])/, '');
  s = s.replace(
    /^(?:(?:TR|EN|DE|FR|IT|ES|JP|KR|PH|TL|US|UK|VIP|VOD|FILM|FİLM|SINEMA|SİNEMA|DIZI|DİZİ|NETFLIX|DISNEY\+?|EXXEN|BLUTV|GAIN|MUBI|AMAZON|PRIME|APPLE|HBO|MAX|TOD|TABII|VIVAMAX|VMX|YERLI|YABANCI|ASYA|KORE|ADULT|XXX|18\+|\+18|EROTIK|EROTIC)\s*[:|\-•┃\]>]+\s*)+/i,
    '',
  );

  s = s.replace(
    /\[[^\]]*(?:4k|uhd|fhd|hd|sd|hevc|1080p|720p|tr|turkce|türkçe|dual|multi|altyaz|dublaj|orijinal|uncut|unrated|sansursuz|sansürsüz|extended|18\+|\+18|xxx|vip)[^\]]*\]/gi,
    ' ',
  );
  s = s.replace(
    /\([^)]*(?:4k|uhd|fhd|hd|sd|hevc|1080p|720p|tr|turkce|türkçe|dual|multi|altyaz|dublaj|orijinal|uncut|unrated|sansursuz|sansürsüz|extended|18\+|\+18|xxx|vip)[^)]*\)/gi,
    ' ',
  );

  if (extractedYear) {
    s = s.replace(new RegExp(`[\\[(]?\\b${extractedYear}\\b[\\])]?`, 'g'), ' ');
  }
  s = s.replace(
    /\b(?:4K|UHD|2160p|1080p|FHD|720p|480p|HD|SD|HEVC|H\.?265|H\.?264|x264|x265|WEB-DL|WEBRip|BluRay|BRRip|HDRip|DVDRip|DUAL|MULTI|TR\s*DUBLAJ|TURKCE\s*DUBLAJ|TÜRKÇE\s*DUBLAJ|TR\s*ALTYAZILI|TURKCE\s*ALTYAZILI|TÜRKÇE\s*ALTYAZILI|ALTYAZILI|DUBLAJ|ALTYAZI|SANSURSUZ|SANSÜRSÜZ|UNCUT|UNRATED)\b/gi,
    ' ',
  );
  s = s.replace(/[\s|•\-–:]+$/g, '').replace(/\s+/g, ' ').trim();

  const cleanTitle = s || String(rawTitle || '').trim();
  const altQueries = [cleanTitle];

  if (/\s+(?:[-–/|]|\|)\s+/.test(cleanTitle) || cleanTitle.includes('|')) {
    const parts = cleanTitle
      .split(/\s*[-–/|┃]\s*/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 2);
    if (parts.length >= 2) {
      altQueries.push(parts[parts.length - 1], parts[0]);
    }
  }
  const parenOrig = cleanTitle.match(/^(.+?)\s*\(([A-Za-z0-9'\s:,.!-]{2,45})\)$/);
  if (parenOrig) {
    altQueries.push(parenOrig[2].trim(), parenOrig[1].trim());
  }

  // TMDB slug numarasi eklenmis basliklar icin yedek sorgu ("Live Show 4" -> TMDB gercek adi "Live Show"!)
  const trailingNumMatch = cleanTitle.match(/^([A-Za-zÇĞİÖŞÜçğıöşü][A-Za-zÇĞİÖŞÜçğıöşü'\s]{2,40})\s+(\d{1,2})$/);
  if (trailingNumMatch) {
    altQueries.push(trailingNumMatch[1].trim());
  }

  return {
    cleanTitle,
    altQueries: Array.from(new Set(altQueries.filter((q) => q && q.length >= 2))),
    extractedYear,
    explicitTmdbSlugId,
    studio,
    quality,
    hasUncutHint,
  };
}

const nightBadgeEvalCache = new Map();
const vodSubtitlesResolveCache = new Map();
const NIGHT_BADGE_CACHE_TTL_MS = 12 * 60 * 60 * 1000;

const DEDICATED_EROTIC_STUDIOS_RE =
  /\b(Vivamax|VMX|VivaMax|Pelikula\s*Indiopendent|Pelikula\s*Independent|AQ\s*Prime|TBON|3:16\s*Media|LDG\s*Productions|Psyops8|Marc\s*Dorcel|Dorcel|Playboy|Penthouse|Wicked\s*Pictures|Vivid\s*Entertainment|Erika\s*Lust|Private\s*Media|Vixen|Tushy|Blacked|Deeper|Brazzers|Digital\s*Playground|Naughty\s*America|Reality\s*Kings|Okura\s*Pictures|Kokuei|Nikkatsu\s*Roman\s*Porno|SOD\s*Create|Soft\s*On\s*Demand|Prestige\s*Japan|Moodyz|IdeaPocket|S1\s*No\.?\s*1|Alice\s*Japan|MRG\s*Entertainment|Mainline\s*Releasing|Torchlight\s*Pictures|Blue\s*Underground|Cult\s*Epics|Younger\s*Film|Piki\s*Pictures|Breeze\s*Pictures| RaemongRaein\s*Adult|Joy\s*N\s*Contents|Contents\s*Panda\s*Adult|lumix\s*media| Golden\s* Tide\s*Pictures)\b/i;

const VIVA_GROUP_COMPANY_RE =
  /\b(Viva\s*Films|Viva\s*Communications|Aliud\s*Entertainment|The\s*IdeaFirst\s*Company)\b/i;

const CULT_EROTIC_AUTEURS_RE =
  /\b(Tinto\s*Brass|Zalman\s*King|Just\s*Jaeckin|Radley\s*Metzger|Russ\s*Meyer|Joe\s*D'Amato|Jesus\s*Franco|Jesús\s*Franco|Jean\s*Rollin|Walerian\s*Borowczyk|Catherine\s*Breillat|Gaspar\s*Noe|Gaspar\s*Noé|Abdellatif\s*Kechiche|Adrian\s*Lyne|Barbet\s*Schroeder|Bigas\s*Luna|Julio\s*Medem|Dae-woo\s*Kim|Jose\s*Javier\s*Reyes|Roman\s*Perez|Roman\s*S\.?\s*Perez|Bobby\s*Bonifacio|Sigrid\s*Polon|GB\s*Sampedro|Rodante\s*Pajemna|Christopher\s*Novabos|Albert\s*Langitan|Jose\s*Abdel\s*Langitan|Freidric\s*Macapagal|Easy\s*Ferrer|Topel\s*Lee|Mac\s*Alejandre|Lawrence\s*Fajardo|Yam\s*Laranas|Jeffrey\s*Hidalgo|Perry\s*Escano|Perry\s*Escaño|Brillante\s*Mendoza|Joel\s*Lamangan|cult\s*erotic|Kang\s*Je-gyu\s*erotic|Lee\s*Soo-sung|Lee\s*Dong-joon|Kim\s*Tae-kyun\s*erotic|Roh\s*Jin-soo|Shin\s*Jae-ho|Park\s*Sun-uk|Choi\s*Seok-won)\b/i;

// Genisletilmis Vivamax / Filipinler +18 basrol ve kadro imzasi (Tubero: Angela Morena, Vince Rillon, Alona Navarro dahil!)
const VIVAMAX_SIGNATURE_CAST_RE =
  /\b(AJ\s*Raval|Angeli\s*Khang|Christine\s*Bermas|Azi\s*Acosta|Robb\s*Guinto|Ayanna\s*Misola|Angela\s*Morena|Vince\s*Rillon|Alona\s*Navarro|Rica\s*Gonzales|Sahara\s*Bernales|Shiena\s*Yu|Denise\s*Esteban|Aiko\s*Garcia|Yen\s*Durano|Apple\s*Dy|Micaella\s*Raz|Sunshine\s*Guimary|Cindy\s*Miranda|Cara\s*Gonzales|Salome\s*Salvi|Vern\s*Kaye|Jenn\s*Rosa|Alessandra\s*Cruz|Dyessa\s*Garcia|Christy\s*Imperial|Skye\s*Gonzaga|Mariane\s*Saint|Aliyah\s*Raymundo|Chloe\s*Jenna|Franki\s*Russell|Ava\s*Mendez|Ataska|Heart\s*Ryan|Zsara\s*Tiblani|Candy\s*Veloso|Quinn\s*Carrillo|Jela\s*Cuenca|Cloe\s*Barreto|Stephanie\s*Raz|Princess\s*Garcia|Armina\s*Alegre|Ali\s*Asistio|Sean\s*de\s*Guzman|Jay\s*Manalo|Kit\s*Thompson|Benz\s*Sangalang|Marco\s*Gomez|VR\s*Relosa|Victor\s*Relosa|Gold\s*Aceron|Josef\s*Elizalde|Kiko\s*Estrada|Janelle\s*Tee|Arah\s*Alonzo|Athena\s*Red|Tiffany\s*Grey|Zia\s*Grace|Jamilla\s*Obispo|Hershie\s*de\s*Leon|Chloe\s*Aquino|JD\s*Aguas|Calvin\s*Reyes|Rash\s*Flores|Aerol\s*Carmelo|Chester\s*Grecia|Klaudia\s*Koronel|Maui\s*Taylor|Katya\s*Santos|Rosanna\s*Roces|eks\s*perience)\b/i;

// Kore 19+ Erotik VOD basrol oyunculari (TMDB'de keyword/ozet bos olan Kore 19+ VOD filmlerini yakalar)
const KOREAN_EROTIC_VOD_CAST_RE =
  /\b(Min\s*Do-yoon|Lee\s*Chae-dam|Baek\s*Se-ri|Han\s*Se-ah|Kang\s*Eun-hye|Viki|Yoo\s*Seul-ah|Jin\s*Si-ah|Seo\s*Ri-seul|Kim\s*Sun-young|Ha\s*Na-kyung|Kwak\s*Hyun-hwa|Lee\s* Soo|Yoon\s*Yul|Park\s*Ju-bin|Si\s*Woo|Sang\s*Woo|ang\s*Ha-ri|Kim\s*Ji-ah|Chae\s*Dam)\b/i;

const HEAVY_EROTIC_KW_RE =
  /\b(eroticism|erotic|erotica|erotic\s*thriller|erotic\s*drama|erotic\s*movie|erotic\s*romance|pink\s*film|roman\s*porno|vivamax|softcore|hardcore|pornography|porn|porno|pornstar|porn\s*actor|porn\s*actress|adult\s*film|sex\s*film|bdsm|sadomasochism|masochism|sadism|dominatrix|dominant\s*submissive|bondage|fetish|fetishism|foot\s*fetish|sex\s*addiction|sex\s*addict|nymphomania|nymphomaniac|orgy|swinger|swingers|wife\s*swapping|cuckold|sexploitation|explicit\s*sex|graphic\s*sex|unsimulated\s*sex|sexual\s*obsession|sex\s*club|sex\s*party|sex\s*game|sex\s*toy|sex\s*slave|sex\s*show|live\s*sex|red\s*light\s*district|kama\s*sutra|tantra)\b/i;

const EXPLICIT_SCENE_KW_RE =
  /\b(nudity|female\s*nudity|male\s*nudity|full\s*frontal\s*nudity|frontal\s*nudity|bare\s*breasts|topless|naked|sex\s*scene|sex|lovemaking|making\s*love|casual\s*sex|one\s*night\s*stand|threesome|menage\s*a\s*trois|ménage\s*à\s*trois|foursome|group\s*sex|sexual\s*awakening|sexual\s*desire|sexual\s*fantasy|sexual\s*attraction|sexual\s*relationship|sexuality|hypersexuality|lust|carnal|prostitute|prostitution|call\s*girl|hooker|escort|courtesan|concubine|brothel|whorehouse|gigolo|male\s*prostitute|stripper|strip\s*club|striptease|lap\s*dance|exotic\s*dancer|voyeur|voyeurism|peeping\s*tom|exhibitionism|adultery|infidelity|unfaithful|cheating\s*wife|cheating\s*husband|extramarital\s*affair|extra-marital\s*affair|illicit\s*affair|incest|taboo\s*sex|polyamory|open\s*marriage|open\s*relationship|friends\s*with\s*benefits|sugar\s*daddy|sugar\s*baby|mistress|seductress|cougar|older\s*woman\s*younger\s*man|older\s*man\s*younger\s*woman|forbidden\s*sex|virginity|losing\s*virginity|masturbation|orgasm|aphrodisiac|camgirl|cam\s*girl|webcam\s*girl|live\s*cam|onlyfans)\b/i;

const SEDUCTIVE_KW_RE =
  /\b(seduction|seduce|seducer|sensuality|sensual|passion|passionate|temptation|forbidden\s*love|forbidden\s*desire|affair|love\s*affair|secret\s*affair|romantic\s*affair|love\s*triangle|femme\s*fatale|intimacy|intimate|sexual\s*tension|sexual\s*chemistry|provocative|desire|object\s*of\s*desire|honeymoon|lingerie|cabaret|burlesque|geisha|harem|casanova|don\s*juan|womanizer|playboy)\b/i;

// Cok dilli (TR + EN + Korece + Tagalog + Japonca + FR/IT/ES) Yogun Erotik Konu Sinyalleri:
const HEAVY_PLOT_RE =
  /(?:\b(erotik|erotizm|nimfoman|bdsm|sadomazo|fetiş|fetis|cinsel\s*saplant|seks\s*bağımlı|seks\s*çılgın|seks\s*kulüb|seks\s*oyun|seks\s*şov|canlı\s*seks|grup\s*seks|pornograf|porno\s*yıldız|vivamax|erotic|eroticism|erotica|nymphomaniac|nympho|sex[\s-]*crazed|sex[\s-]*obsessed|live\s*sex\s*show|sex\s*show|torohan|sadomasoch|dominatrix|bondage|swinger|wife[\s-]*swapping|cuckold|orgy|sex\s*club|sex\s*addict|sex\s*game|sex\s*slave|sex\s*video|sex\s*tape|unsimulated|softcore|carnal\s*obsession|érotique|erotico|erótico)\b|정사|베드신|스와핑|성인영화|에로|관능|육체적\s*쾌락|섹스\s*파티|섹스\s*쇼|濡れ場|官能|肉欲|淫ら)/i;

// Cok dilli Acik Sahne & Cinsellik Konu Sinyalleri:
const EXPLICIT_PLOT_RE =
  /(?:\b(çıplak|ciplak|seviş|sevisme|cinsel\s*ilişki|cinsel\s*iliski|cinsel\s*arzu|cinsel\s*istek|cinsel\s*fantezi|cinsel\s*uyanış|cinsel\s*çekim|cinsel\s*açlık|cinsellik|seks\s*sahne|seks\s*yap|ateşli\s*gece|tek\s*gecelik|yasak\s*ilişki|yasak\s*aşk|evlilik\s*dışı|sadakatsizlik|aldatma|ihanet\s*ve\s*tutku|metres|fahişe|eskort|telekız|genelev|randevuevi|striptiz|striptizci|jigolo|röntgenci|şehvet|sehvet|tensel\s*arzu|tensel\s*haz|bedensel\s*haz|mahrem\s*ilişki|bekaret|webcam\s*kız|canlı\s*yayın\s*şov|nudity|naked|topless|sex\s*scene|have\s*sex|having\s*sex|sexual\s*desire|sexual\s*awakening|sexual\s*fantasy|sexual\s*affair|sexual\s*obsession|sexual\s*encounter|sexual\s*attraction|sexual\s*pleasure|sexual\s*favors|sexually\s*attracted|sexually\s*frustrated|intimate\s*relations|intimate\s*encounters|carnal|lust|lustful|temptations?\s*of\s*the\s*flesh|pleasures?\s*of\s*the\s*flesh|explicit\s*passion|prostitut|call\s*girl|courtesan|escort|brothel|stripper|striptease|gigolo|masseuse|massage\s*parlor|cam\s*girl|camgirl|webcam\s*model|adult\s*streamer|adult\s*broadcast|onlyfans|sugar\s*daddy|sugar\s*baby|adultery|adulterous|infidelity|extramarital|illicit\s*affair|forbidden\s*affair|threesome|menage\s*a\s*trois|voyeur|voyeuristic|one-night\s*stand|one\s*night\s*stand|pagnanasa|init\s*ng\s*katawan|hubad|kalaguyo|kabit|aliw|adultère|désir\s*charnel|lussuria|lujuria)\b|불륜|외도|치정|육체|욕망|쾌락|노출|잠자리|하룻밤|밀회|은밀한\s*거래|은밀한\s*유혹|여교사|처제|형수|새엄마|하숙집|마사지|출장\s*마사지|라이브\s*쇼|성인\s*방송|情事|不倫|快楽|肉体|愛人|人妻)/i;

// Cok dilli Cazibeli & Tutku Konu Sinyalleri:
const SEDUCTIVE_PLOT_RE =
  /(?:\b(baştan\s*çıkar|bastan\s*cikar|cazibe|tutkulu\s*bir\s*ilişki|tutkulu\s*bir\s*aşk|tutku\s*ve\s*arzu|ihtiras|yasak\s*arzu|yasak\s*tutku|ateşli\s*bir|gizli\s*ilişki|gizli\s*aşk|kaçamak|kacamak|arzular|seduce|seduced|seduces|seducing|seduction|seductive|sensual|sensuality|steamy|sultry|provocative|alluring|forbidden\s*passion|forbidden\s*desire|forbidden\s*romance|passionate\s*affair|love\s*affair|secret\s*lover|sexual\s*tension|temptation|intimate\s*relationship|desire\s*and\s*passion|between\s*lust\s*and\s*love|tukso|mapang-akit|sensuel|seduzione|seducción)\b|유혹|은밀한|뜨거운\s*밤|위험한\s*관계|금지된\s*사랑|誘惑|禁断)/i;

const VIOLENCE_CRIME_EXCLUSION_RE =
  /\b(serial\s*killer|murder|homicide|cartel|mafia|gangster|terrorist|zombie|vampire|holocaust|genocide|battlefield|military|soldier|superhero|war\s*crime|cinayet|seri\s*katil|mafya|kartel|terör|zombi|savaş\s*cephesi)\b/i;

const EXPLICIT_FOLDER_OR_TITLE_RE =
  /\b(adult|adults|xxx|18\+|\+18|erotik|erotic|erotica|nsfw|porn|porno|vivamax|vmx|onlyfans|playboy|penthouse|brazzers|dorcel|private|vixen|tushy|blacked|wicked|vivid|bangbros|emmanuelle|kama\s*sutra|caligula|nymphomaniac)\b/i;

function extractPosterFilenameHint(rawPosterUrl) {
  const s = String(rawPosterUrl || '').trim();
  if (!s) return '';
  const clean = s.split('?')[0];
  const m = clean.match(/\/([A-Za-z0-9_-]{8,}\.(?:jpg|jpeg|png|webp))$/i);
  return m ? m[1].toLowerCase() : '';
}

function doesTmdbDetailMatchCandidateTitle(detail, parsed, posterHint) {
  if (!detail || typeof detail !== 'object') return false;
  if (posterHint) {
    const dp = String(detail.poster_path || '').toLowerCase();
    const db = String(detail.backdrop_path || '').toLowerCase();
    if (dp.endsWith(posterHint) || db.endsWith(posterHint)) return true;
  }

  const candNorms = parsed.altQueries
    .map((q) => normalizeTitleKey(q))
    .filter((n) => n.length >= 2);
  if (candNorms.length === 0) return true;

  const detailTitles = [
    detail.title,
    detail.name,
    detail.original_title,
    detail.original_name,
  ];
  const transArr = Array.isArray(detail?.translations?.translations)
    ? detail.translations.translations
    : [];
  for (const tr of transArr) {
    if (tr?.data?.title) detailTitles.push(tr.data.title);
    if (tr?.data?.name) detailTitles.push(tr.data.name);
  }

  const detailNorms = detailTitles
    .map((t) => normalizeTitleKey(t || ''))
    .filter((n) => n.length >= 2);

  for (const cn of candNorms) {
    for (const dn of detailNorms) {
      if (cn === dn || cn.includes(dn) || dn.includes(cn)) {
        return true;
      }
    }
  }
  return false;
}

function extractNormalizedCertFromTmdb(detail, isSeries) {
  let certTier = '';
  let ageRating = '';
  let hasStrict18Cert = false;
  let hasExplicitSafeYouthCert = false;

  if (detail?.adult) {
    return {
      certTier: 'nc17',
      ageRating: '+18',
      hasStrict18Cert: true,
      hasExplicitSafeYouthCert: false,
    };
  }

  const applyCertCode = (country, rawCode) => {
    const rawTrimmed = String(rawCode || '').trim();
    const code = rawTrimmed.toUpperCase();
    if (!code) return;

    if (
      rawTrimmed.includes('청소년') ||
      rawTrimmed.includes('제한상영') ||
      rawTrimmed.includes('18세') ||
      rawTrimmed.includes('19세')
    ) {
      hasStrict18Cert = true;
      if (certTier !== 'nc17') {
        certTier = '18';
        ageRating = '19+ (+18)';
      }
      return;
    }

    if (
      code === 'NC-17' ||
      code === 'X' ||
      code === 'XXX' ||
      code === 'X18+' ||
      code === 'R18'
    ) {
      hasStrict18Cert = true;
      certTier = 'nc17';
      ageRating = 'NC-17 (+18)';
      return;
    }

    if (code === 'R-18' || code === 'R18+') {
      hasStrict18Cert = true;
      certTier = 'nc17';
      ageRating = 'R-18 (+18)';
      return;
    }

    if (
      code === 'TV-MA' ||
      code === '18' ||
      code === '18+' ||
      code === '+18' ||
      code === 'FSK 18' ||
      code === 'VM18' ||
      code === 'V.M. 18' ||
      code === 'INTERDIT AUX MOINS DE 18 ANS' ||
      code === '19' ||
      code === '19+' ||
      code === 'M18' ||
      code === 'CAT III' ||
      code === 'III'
    ) {
      if (code !== 'TV-MA') {
        hasStrict18Cert = true;
      }
      if (certTier !== 'nc17') {
        certTier = isSeries && code === 'TV-MA' ? 'tvma' : '18';
        ageRating = code === 'TV-MA' ? 'TV-MA (+18)' : '+18';
      }
      return;
    }

    if (code === 'R' && (country === 'US' || !certTier)) {
      if (!certTier || certTier === '16') {
        certTier = 'r';
        ageRating = 'R (+18)';
      }
      return;
    }

    if (
      code === '16' ||
      code === '16+' ||
      code === 'R-16' ||
      code === '15' ||
      code === '15+' ||
      code === 'FSK 16' ||
      code === 'VM14' ||
      code === 'MA15+' ||
      code === 'R15+'
    ) {
      if (!certTier) {
        certTier = '16';
        ageRating = '16+';
      }
      return;
    }

    if (
      code === 'G' ||
      code === 'PG' ||
      code === 'PG-13' ||
      code === 'R-13' ||
      code === 'TV-G' ||
      code === 'TV-Y' ||
      code === 'TV-Y7' ||
      code === 'TV-PG' ||
      code === 'U' ||
      code === 'ALL' ||
      code === '7' ||
      code === '7+' ||
      code === '12' ||
      code === '12+' ||
      code === '12A' ||
      code === 'FSK 0' ||
      code === 'FSK 6' ||
      code === 'FSK 12' ||
      rawTrimmed.includes('전체') ||
      rawTrimmed.includes('12세')
    ) {
      hasExplicitSafeYouthCert = true;
    }
  };

  const priorityCountries = ['PH', 'KR', 'JP', 'TR', 'US', 'GB', 'FR', 'IT', 'ES', 'DE', 'AU', 'BR', 'HK', 'SG'];

  if (isSeries) {
    const list = Array.isArray(detail?.content_ratings?.results)
      ? detail.content_ratings.results
      : [];
    for (const cc of priorityCountries) {
      const hit = list.find((r) => String(r?.iso_3166_1 || '').toUpperCase() === cc);
      if (hit?.rating) applyCertCode(cc, hit.rating);
    }
    for (const item of list) {
      if (item?.rating) applyCertCode(String(item.iso_3166_1 || '').toUpperCase(), item.rating);
    }
  } else {
    const list = Array.isArray(detail?.release_dates?.results)
      ? detail.release_dates.results
      : [];
    for (const cc of priorityCountries) {
      const hit = list.find((r) => String(r?.iso_3166_1 || '').toUpperCase() === cc);
      if (Array.isArray(hit?.release_dates)) {
        for (const rd of hit.release_dates) {
          if (rd?.certification) applyCertCode(cc, rd.certification);
        }
      }
    }
    for (const item of list) {
      const cc = String(item?.iso_3166_1 || '').toUpperCase();
      if (Array.isArray(item?.release_dates)) {
        for (const rd of item.release_dates) {
          if (rd?.certification) applyCertCode(cc, rd.certification);
        }
      }
    }
  }

  return {
    certTier,
    ageRating,
    hasStrict18Cert,
    hasExplicitSafeYouthCert: !certTier && hasExplicitSafeYouthCert,
  };
}

function computeNeIzlesemTierFromSignals({
  isAdultFlag,
  certTier,
  ageRating,
  hasStrict18Cert,
  hasExplicitSafeYouthCert,
  keywordNames,
  genreIds,
  plotText,
  titleText,
  directorText,
  castText,
  companyNamesText,
  originalLanguage,
  prodCountriesText,
  releaseYear,
  runtimeMin,
  voteCount,
  hasUncutHint,
  hasCinemetaEroticGenre,
}) {
  const kwJoined = (keywordNames || []).join(' | ');
  const plot = String(plotText || '');
  const companies = String(companyNamesText || '');
  const origLang = String(originalLanguage || '').toLowerCase();
  const countries = String(prodCountriesText || '').toUpperCase();
  const relYearNum = Number.parseInt(String(releaseYear || '0'), 10) || 0;

  const matchedEroticStudio = companies.match(DEDICATED_EROTIC_STUDIOS_RE)?.[1] || '';
  const isEroticAuteur = CULT_EROTIC_AUTEURS_RE.test(String(directorText || ''));
  const vivamaxCastMatches =
    String(castText || '').match(new RegExp(VIVAMAX_SIGNATURE_CAST_RE.source, 'gi')) || [];
  const koreanEroticCastMatches =
    String(castText || '').match(new RegExp(KOREAN_EROTIC_VOD_CAST_RE.source, 'gi')) || [];

  // KRITIK DUZELTME v46: TMDB'de bircok Vivamax filminin (Tubero, Hibang, Room Service, Live Show)
  // original_language alani 'en' veya 'fil' girilmistir ve turleri Komedi (35) veya Korku (27) olabilir!
  // Bu yuzden origLang === 'tl' kilidi KALDIRILDI; Vivamax kadrosu, yonetmeni veya PH/Viva 2021+ profili dogrudan yakalanir!
  const isPhilippineContext =
    origLang === 'tl' ||
    origLang === 'fil' ||
    countries.includes('PH') ||
    VIVA_GROUP_COMPANY_RE.test(companies);

  const isNonKidsNonDocGenre =
    !Array.isArray(genreIds) ||
    (!genreIds.includes(10751) &&
      !genreIds.includes(10762) &&
      !genreIds.includes(16) &&
      !genreIds.includes(99) &&
      !genreIds.includes(10402));

  // TMDB'de yapim sirketi, sertifikasi ve anahtar kelimeleri tamamen BOS birakilmis 2020+ Filipinler / Tagalog
  // dijital yetiskin VOD yapimlari (orn. 1214784-hibang, 1126629-live-show-4, 1029445-tubero):
  // G/PG/R-13 aile sertifikasi yoksa ve dusuk oylu (<= 45 oy) dijital VOD ise dogrudan yakala!
  const isModernPhilippineDigitalAdultVod =
    isPhilippineContext &&
    isNonKidsNonDocGenre &&
    !hasExplicitSafeYouthCert &&
    relYearNum >= 2020 &&
    (typeof voteCount !== 'number' || voteCount <= 45) &&
    (typeof runtimeMin !== 'number' || runtimeMin === 0 || (runtimeMin >= 35 && runtimeMin <= 125)) &&
    (hasStrict18Cert ||
      certTier === '16' ||
      !certTier ||
      /\b(live\s*show|room\s*service|hibang|tubero|boso|silip|kabit|uhaw|init|tukso|laman|kama|parausan|scorpio|toro|hubad|ligaya|tuhog|higop|sagad|dilig|kiskis|salsal|kalabit|himas|haplos|kiliti|sikíp|sikip|basa|patikim|tikim|kasa|paupahan|bedspacer|boarder)\b/i.test(
        String(titleText || ''),
      ));

  const isFilipinoVivamaxEcosystem =
    Boolean(matchedEroticStudio) ||
    vivamaxCastMatches.length >= 1 ||
    (isPhilippineContext && isEroticAuteur) ||
    isModernPhilippineDigitalAdultVod ||
    (isPhilippineContext &&
      VIVA_GROUP_COMPANY_RE.test(companies) &&
      relYearNum >= 2020 &&
      isNonKidsNonDocGenre &&
      !hasExplicitSafeYouthCert);

  // Kore 19+ Direct-to-VOD Erotik Film Profili (orn. Live Show 1126629 ve benzeri Kore 19+ VOD filmleri):
  const isKoreanAdultVodEcosystem =
    koreanEroticCastMatches.length >= 1 ||
    (origLang === 'ko' &&
      hasStrict18Cert &&
      typeof runtimeMin === 'number' &&
      runtimeMin >= 42 &&
      runtimeMin <= 98 &&
      (typeof voteCount !== 'number' || voteCount <= 40) &&
      !VIOLENCE_CRIME_EXCLUSION_RE.test(`${kwJoined} ${plot}`));

  const isFamilyKidsOrAnim =
    !isAdultFlag &&
    !matchedEroticStudio &&
    vivamaxCastMatches.length === 0 &&
    koreanEroticCastMatches.length === 0 &&
    Array.isArray(genreIds) &&
    (genreIds.includes(10751) || genreIds.includes(10762) || genreIds.includes(16));
  if (isFamilyKidsOrAnim) {
    return null;
  }

  const heavyKwHits = (keywordNames || []).filter((k) => HEAVY_EROTIC_KW_RE.test(k));
  const sceneKwHits = (keywordNames || []).filter((k) => EXPLICIT_SCENE_KW_RE.test(k));
  const seductiveKwHits = (keywordNames || []).filter((k) => SEDUCTIVE_KW_RE.test(k));

  const hasHeavyPlot = HEAVY_PLOT_RE.test(plot);
  const hasExplicitPlot = EXPLICIT_PLOT_RE.test(plot);
  const hasSeductivePlot = SEDUCTIVE_PLOT_RE.test(plot);

  const shieldTags = [];
  if (ageRating) shieldTags.push(ageRating);
  if (matchedEroticStudio) {
    shieldTags.push(`${matchedEroticStudio} (+18)`);
  } else if (isFilipinoVivamaxEcosystem) {
    shieldTags.push('Vivamax / PH (+18)');
  } else if (isKoreanAdultVodEcosystem) {
    shieldTags.push('Kore 19+ VOD');
  }
  if (hasUncutHint) shieldTags.push('Sansursuz / Uncut');
  if (
    /\b(nudity|bare\s*breasts|topless|frontal|naked)\b/i.test(kwJoined) ||
    /(?:\b(çıplak|ciplak|nudity|naked|topless|hubad)\b|노출)/i.test(plot)
  ) {
    shieldTags.push('Ciplaklik');
  }
  if (
    /\b(sex\s*scene|explicit\s*sex|graphic\s*sex|lovemaking|casual\s*sex|one\s*night\s*stand|threesome|orgy)\b/i.test(
      kwJoined,
    ) ||
    /(?:\b(seviş|cinsel\s*ilişki|have\s*sex|having\s*sex|sex\s*scene|sexual\s*encounter|intimate\s*relations|threesome|one-night\s*stand)\b|정사|베드신)/i.test(
      plot,
    )
  ) {
    shieldTags.push('Acik Cinsellik');
  }
  if (
    /\b(bdsm|bondage|fetish|dominatrix|sadomasoch)\b/i.test(kwJoined) ||
    /\b(bdsm|fetiş|fetis|dominatrix|bondage|sadomasoch)\b/i.test(plot)
  ) {
    shieldTags.push('BDSM / Fetis');
  }
  if (
    /\b(affair|adultery|infidelity|unfaithful|forbidden\s*love|love\s*triangle|mistress)\b/i.test(
      kwJoined,
    ) ||
    /(?:\b(yasak\s*aşk|yasak\s*ilişki|sadakatsizlik|aldatma|metres|adultery|infidelity|extramarital|illicit\s*affair|kabit|kalaguyo)\b|불륜|외도)/i.test(
      plot,
    )
  ) {
    shieldTags.push('Yasak Iliski');
  }
  if (
    /\b(stripper|striptease|brothel|prostitut|escort|courtesan|gigolo|camgirl|onlyfans)\b/i.test(
      kwJoined,
    ) ||
    /(?:\b(striptiz|eskort|fahişe|genelev|jigolo|stripper|prostitut|escort|brothel|courtesan|masseuse|camgirl|webcam|onlyfans)\b|성인\s*방송|라이브\s*쇼)/i.test(
      plot,
    )
  ) {
    shieldTags.push('Gece Hayati / Striptiz');
  }
  if (
    /\b(seduction|sensual|passion|femme\s*fatale|sexual\s*tension|temptation|lust)\b/i.test(
      kwJoined,
    ) ||
    hasSeductivePlot ||
    /(?:\b(lust|şehvet|sehvet|pagnanasa)\b|유혹|욕망)/i.test(plot)
  ) {
    shieldTags.push('Bastan Cikarma & Tutku');
  }

  const isMatureCert =
    certTier === 'nc17' || certTier === '18' || certTier === 'tvma' || certTier === 'r';
  const hasRomanceDramaThriller =
    !Array.isArray(genreIds) ||
    genreIds.length === 0 ||
    genreIds.includes(10749) ||
    genreIds.includes(18) ||
    genreIds.includes(53) ||
    genreIds.includes(9648);
  const hasRomance = Array.isArray(genreIds) && genreIds.includes(10749);
  const hasActionHorrorCrimeWarSciFi =
    Array.isArray(genreIds) &&
    (genreIds.includes(28) ||
      genreIds.includes(27) ||
      genreIds.includes(80) ||
      genreIds.includes(10752) ||
      genreIds.includes(878) ||
      genreIds.includes(99));
  const hasPureWarDoc =
    Array.isArray(genreIds) &&
    (genreIds.includes(10752) || genreIds.includes(99)) &&
    !hasRomance;

  const isStrict18NonViolentDramaOrRomance =
    hasStrict18Cert &&
    hasRomanceDramaThriller &&
    !hasActionHorrorCrimeWarSciFi &&
    !VIOLENCE_CRIME_EXCLUSION_RE.test(`${kwJoined} ${plot}`);

  // 1. Kademe 3: 🔞 Yogun Erotizm
  if (
    isAdultFlag ||
    Boolean(matchedEroticStudio) ||
    isFilipinoVivamaxEcosystem ||
    isKoreanAdultVodEcosystem ||
    certTier === 'nc17' ||
    hasCinemetaEroticGenre ||
    heavyKwHits.length >= 1 ||
    hasHeavyPlot ||
    (isEroticAuteur && !VIOLENCE_CRIME_EXCLUSION_RE.test(`${kwJoined} ${plot}`)) ||
    (sceneKwHits.length >= 3 && (isMatureCert || hasUncutHint))
  ) {
    if (
      !shieldTags.some(
        (t) => t.includes('Erotizm') || t.includes('Vivamax') || t.includes('19+') || t.includes('(+18)'),
      )
    ) {
      shieldTags.splice(ageRating ? 1 : 0, 0, 'Yogun Erotizm');
    }
    return {
      tier: 'intense',
      badge: '🔞 Yogun Erotizm',
      ageRating: ageRating || '+18',
      shieldTags: Array.from(new Set(shieldTags)).slice(0, 5),
    };
  }

  // 2. Kademe 2: 💋 Acik Sahne
  if (
    sceneKwHits.length >= 1 ||
    (hasExplicitPlot && !hasPureWarDoc) ||
    isStrict18NonViolentDramaOrRomance ||
    (hasUncutHint && (hasSeductivePlot || seductiveKwHits.length >= 1 || hasRomanceDramaThriller)) ||
    (seductiveKwHits.length >= 2 && (isMatureCert || certTier === '16'))
  ) {
    if (shieldTags.length <= (ageRating ? 1 : 0)) {
      shieldTags.push('Acik Sahne');
    }
    return {
      tier: 'explicit_scene',
      badge: '💋 Acik Sahne',
      ageRating: ageRating || (isMatureCert || hasStrict18Cert ? '+18' : '16+'),
      shieldTags: Array.from(new Set(shieldTags)).slice(0, 5),
    };
  }

  // 3. Kademe 1: 🔥 Cazibeli
  if (
    (seductiveKwHits.length >= 1 && (Boolean(certTier) || hasRomanceDramaThriller)) ||
    (hasSeductivePlot && hasRomanceDramaThriller && !hasPureWarDoc) ||
    (isMatureCert && hasRomance && !hasPureWarDoc)
  ) {
    if (shieldTags.length <= (ageRating ? 1 : 0)) {
      shieldTags.push('Romantik Cazibe');
    }
    return {
      tier: 'seductive',
      badge: '🔥 Cazibeli',
      ageRating: ageRating || '',
      shieldTags: Array.from(new Set(shieldTags)).slice(0, 5),
    };
  }

  return null;
}

function rankTmdbSearchCandidates(sList, queryText, targetYear, posterFilenameHint) {
  if (!Array.isArray(sList) || sList.length === 0) return [];
  const qNorm = normalizeTitleKey(queryText);
  const qStrippedNum = normalizeTitleKey(queryText.replace(/\s+\d{1,2}$/, ''));

  const scored = [];
  for (let idx = 0; idx < Math.min(sList.length, 15); idx += 1) {
    const it = sList[idx];
    if (!it?.id) continue;
    let score = 48 - idx * 2;

    const candPoster = String(it.poster_path || '').toLowerCase();
    const candBackdrop = String(it.backdrop_path || '').toLowerCase();
    if (
      posterFilenameHint &&
      (candPoster.endsWith(posterFilenameHint) || candBackdrop.endsWith(posterFilenameHint))
    ) {
      score += 850;
    }

    const tNorm = normalizeTitleKey(it.title || it.name || '');
    const origNorm = normalizeTitleKey(it.original_title || it.original_name || '');
    const hitYear = String(it.release_date || it.first_air_date || '').slice(0, 4);
    const hitYearNum = Number.parseInt(hitYear, 10) || 0;
    const origLang = String(it.original_language || '').toLowerCase();

    const isExactTitle = Boolean(
      (qNorm && (tNorm === qNorm || origNorm === qNorm)) ||
        (qStrippedNum && (tNorm === qStrippedNum || origNorm === qStrippedNum)),
    );
    if (isExactTitle) {
      score += 140;
    } else if (
      qNorm &&
      ((tNorm && tNorm.includes(qNorm)) || (origNorm && origNorm.includes(qNorm)))
    ) {
      score += 40;
    }

    if (targetYear && hitYear) {
      const diff = Math.abs(Number(targetYear) - hitYearNum);
      if (diff === 0) score += 145;
      else if (diff === 1) score += 75;
      else score -= 120;
    } else if (!targetYear && isExactTitle && hitYearNum > 0) {
      if (hitYearNum >= 2020) score += 65;
      else if (hitYearNum >= 2014) score += 35;
      else if (hitYearNum < 1985) score -= 60;
    }

    if (it.adult) score += 65;
    if (isExactTitle && (origLang === 'tl' || origLang === 'fil' || origLang === 'ko') && hitYearNum >= 2016) {
      score += 28;
    }

    scored.push({ item: it, score, isExactTitle });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored;
}

async function inspectSingleTmdbIdForNightBadge({
  resolvedId,
  tmdbType,
  kind,
  tmdbKey,
  parsed,
  rawTitle,
  year,
  inlinePlot,
  inlineCast,
  inlineDirector,
}) {
  const appendFields =
    tmdbType === 'tv'
      ? 'keywords,content_ratings,translations,external_ids,credits'
      : 'keywords,release_dates,translations,external_ids,credits';
  const detUrl = `https://api.themoviedb.org/3/${tmdbType}/${encodeURIComponent(
    resolvedId,
  )}?api_key=${encodeURIComponent(tmdbKey)}&language=tr-TR&append_to_response=${appendFields}`;

  const detFetch = await fetchTmdbJsonWithRetry(detUrl, 4800);
  if (!detFetch.ok || !detFetch.data) {
    return { transientError: Boolean(detFetch.transient), detail: null, evalResult: null };
  }
  const detail = detFetch.data;

  const rawKwList =
    tmdbType === 'tv' ? detail?.keywords?.results : detail?.keywords?.keywords;
  const keywordNames = Array.isArray(rawKwList)
    ? rawKwList.map((k) => String(k?.name || '').trim()).filter(Boolean)
    : [];
  const genreIds = Array.isArray(detail?.genres)
    ? detail.genres.map((g) => Number(g?.id)).filter((n) => Number.isFinite(n))
    : [];
  const certInfo = extractNormalizedCertFromTmdb(detail, tmdbType === 'tv');

  const prodCompanies = Array.isArray(detail?.production_companies)
    ? detail.production_companies.map((c) => String(c?.name || '').trim()).filter(Boolean)
    : [];
  const tvNetworks = Array.isArray(detail?.networks)
    ? detail.networks.map((n) => String(n?.name || '').trim()).filter(Boolean)
    : [];
  const companyNamesText = [...prodCompanies, ...tvNetworks].join(' | ');

  const prodCountries = Array.isArray(detail?.production_countries)
    ? detail.production_countries.map((c) => String(c?.iso_3166_1 || '').trim()).filter(Boolean)
    : [];
  const originCountries = Array.isArray(detail?.origin_country) ? detail.origin_country : [];
  const prodCountriesText = [...prodCountries, ...originCountries].join('|');

  // TUM dillerdeki (TR, EN, Korece ko, Tagalog tl, Japonca ja, FR, IT, ES...) ozet ve sloganlari topla!
  const translationsArr = Array.isArray(detail?.translations?.translations)
    ? detail.translations.translations
    : [];
  const trTrans = translationsArr.find((t) => String(t?.iso_639_1 || '').toLowerCase() === 'tr');
  const enTrans = translationsArr.find((t) => String(t?.iso_639_1 || '').toLowerCase() === 'en');

  const trOverviewRaw = String(detail.overview || trTrans?.data?.overview || '').trim();
  const enOverviewRaw = String(enTrans?.data?.overview || '').trim();

  const allTranslationPlots = [trOverviewRaw, enOverviewRaw, String(detail.tagline || '').trim()];
  let anyNativeOverviewFallback = '';
  for (const trObj of translationsArr) {
    const ov = String(trObj?.data?.overview || '').trim();
    const tg = String(trObj?.data?.tagline || '').trim();
    if (ov) {
      allTranslationPlots.push(ov);
      if (!anyNativeOverviewFallback) anyNativeOverviewFallback = ov;
    }
    if (tg) allTranslationPlots.push(tg);
  }
  if (inlinePlot) allTranslationPlots.push(inlinePlot);

  const crewList = Array.isArray(detail?.credits?.crew) ? detail.credits.crew : [];
  const directorNames = [
    inlineDirector,
    ...crewList
      .filter((c) => c?.job === 'Director' || c?.job === 'Writer' || c?.job === 'Producer')
      .slice(0, 10)
      .map((c) => String(c?.name || '').trim()),
  ]
    .filter(Boolean)
    .join(', ');

  const castList = Array.isArray(detail?.credits?.cast) ? detail.credits.cast : [];
  const topCastNames = [
    inlineCast,
    ...castList.slice(0, 12).map((c) => String(c?.name || '').trim()),
  ]
    .filter(Boolean)
    .join(', ');

  const imdbIdFromTmdb = String(detail?.imdb_id || detail?.external_ids?.imdb_id || '')
    .trim()
    .toLowerCase();

  const combinedPlotForSignals = allTranslationPlots.filter(Boolean).join(' ');

  let hasCinemetaEroticGenre = false;
  let cmFallbackDescription = '';

  if (
    imdbIdFromTmdb &&
    /^tt\d+$/i.test(imdbIdFromTmdb) &&
    keywordNames.length === 0 &&
    !DEDICATED_EROTIC_STUDIOS_RE.test(companyNamesText) &&
    combinedPlotForSignals.length < 60
  ) {
    const cmType = kind === 'series' ? 'series' : 'movie';
    const cmData = await fetchJsonWithTimeout(
      `https://v3-cinemeta.strem.io/meta/${cmType}/${encodeURIComponent(imdbIdFromTmdb)}.json`,
      2800,
    );
    const cmGenres = Array.isArray(cmData?.meta?.genres) ? cmData.meta.genres : [];
    if (cmGenres.some((g) => /erotic|adult/i.test(String(g || '')))) {
      hasCinemetaEroticGenre = true;
    }
    if (cmData?.meta?.description) {
      cmFallbackDescription = String(cmData.meta.description).trim();
    }
  }

  const resolvedTitle = String(
    detail.title || detail.name || trTrans?.data?.title || parsed.cleanTitle || rawTitle,
  ).trim();
  const resolvedOriginalTitle = String(
    detail.original_title || detail.original_name || enTrans?.data?.title || '',
  ).trim();
  const resolvedYear = String(
    detail.release_date || detail.first_air_date || year || '',
  ).slice(0, 4);
  const resolvedRating =
    typeof detail.vote_average === 'number' && detail.vote_average > 0
      ? detail.vote_average.toFixed(1)
      : '';
  const runtimeMin =
    typeof detail.runtime === 'number' && detail.runtime > 0
      ? detail.runtime
      : Array.isArray(detail.episode_run_time) && detail.episode_run_time[0]
      ? Number(detail.episode_run_time[0])
      : 0;
  const voteCount = typeof detail.vote_count === 'number' ? detail.vote_count : 0;

  const tierEval = computeNeIzlesemTierFromSignals({
    isAdultFlag: Boolean(detail.adult),
    certTier: certInfo.certTier,
    ageRating: certInfo.ageRating,
    hasStrict18Cert: certInfo.hasStrict18Cert,
    hasExplicitSafeYouthCert: certInfo.hasExplicitSafeYouthCert,
    keywordNames,
    genreIds,
    plotText: `${combinedPlotForSignals} ${cmFallbackDescription}`,
    titleText: `${resolvedTitle} ${resolvedOriginalTitle} ${rawTitle}`,
    directorText: directorNames,
    castText: topCastNames,
    companyNamesText,
    originalLanguage: String(detail.original_language || ''),
    prodCountriesText,
    releaseYear: resolvedYear,
    runtimeMin,
    voteCount,
    hasUncutHint: parsed.hasUncutHint,
    hasCinemetaEroticGenre,
  });

  return {
    transientError: false,
    detail,
    certInfo,
    resolvedTitle,
    resolvedOriginalTitle,
    resolvedYear,
    resolvedRating,
    trOverviewRaw,
    enOverviewRaw,
    anyNativeOverviewFallback,
    cmFallbackDescription,
    tierEval,
  };
}

async function evaluateSingleVodNightBadge(candidate, tmdbKey) {
  const rawTitle = String(candidate?.title || '').trim();
  const kind = candidate?.kind === 'series' ? 'series' : 'vod';
  const groupName = String(candidate?.group || '').trim();
  const inlinePlot = String(candidate?.plot || '').trim();
  const inlineCast = String(candidate?.cast || '').trim();
  const inlineDirector = String(candidate?.director || '').trim();
  const serverIsAdult = Boolean(candidate?.isAdult);
  const posterHint = extractPosterFilenameHint(candidate?.poster || '');
  const parsed = cleanVodRawTitleForLookup(rawTitle);
  const year = String(candidate?.year || parsed.extractedYear || '').slice(0, 4);
  const rawTmdbId = String(parsed.explicitTmdbSlugId || candidate?.tmdbId || '').trim();

  const foldedGroup = groupName
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');
  const isExplicitAdultFolder =
    /(?:^|[^a-z0-9])(?:\+\s*18|18\s*\+)(?:$|[^a-z0-9])/i.test(foldedGroup) ||
    /\b(?:adult|adults|xxx|erotik|erotic|erotica|nsfw|porn|porno|for\s*adults|yetiskin|yetiskinler|onlyfans|playboy|penthouse|brazzers|dorcel|vixen|tushy|blacked|vivid|bangbros|naughty\s*america|reality\s*kings|evil\s*angel|jav|hentai)\b/i.test(
      foldedGroup,
    );

  // Adult (+18 / XXX / Erotik / Yetiskin) klasorlerindeki videolar adi ustunde oldugu icin Gece Etiketlemeye DAHIL EDILMEZ!
  if (serverIsAdult || isExplicitAdultFolder || parsed.studio || EXPLICIT_FOLDER_OR_TITLE_RE.test(rawTitle)) {
    return null;
  }

  // Normal film/dizi klasorlerinin icinde yer alan Vivamax veya Kore 19+ sinema filmleri etiketlenmeye devam eder:
  if (VIVAMAX_SIGNATURE_CAST_RE.test(inlineCast) || KOREAN_EROTIC_VOD_CAST_RE.test(inlineCast)) {
    return {
      tier: 'intense',
      badge: '🔞 Yogun Erotizm',
      ageRating: '+18',
      shieldTags: [
        '+18',
        VIVAMAX_SIGNATURE_CAST_RE.test(inlineCast) ? 'Vivamax (+18)' : 'Kore 19+ VOD',
        'Yogun Erotizm',
      ],
      overviewTr:
        inlinePlot || 'Normal film katalogunda yer alan yetiskin (+18) sinema yapimi.',
      title: parsed.cleanTitle || rawTitle,
      year,
      rating: '',
    };
  }

  if (!tmdbKey || (!parsed.cleanTitle && !rawTmdbId)) {
    return null;
  }

  const cacheKey = `v5|${kind}|${posterHint}|${normalizeTitleKey(parsed.cleanTitle)}|${year}|${rawTmdbId}`;
  const cached = nightBadgeEvalCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const tmdbType = kind === 'series' ? 'tv' : 'movie';
  let sawTransientError = false;
  let inspectedBest = null;

  // 1. Eger sunucudan tmdbId geldiyse basligin ve yilin gercekten bu filmle eslesip eslesmedigini dogrula!
  if (/^\d+$/.test(rawTmdbId) && rawTmdbId !== '0' && rawTmdbId !== '1') {
    const checkDirect = await inspectSingleTmdbIdForNightBadge({
      resolvedId: rawTmdbId,
      tmdbType,
      kind,
      tmdbKey,
      parsed,
      rawTitle,
      year,
      inlinePlot,
      inlineCast,
      inlineDirector,
    });
    if (checkDirect.transientError) {
      sawTransientError = true;
    } else if (
      checkDirect.detail &&
      (Boolean(parsed.explicitTmdbSlugId) ||
        doesTmdbDetailMatchCandidateTitle(checkDirect.detail, parsed, posterHint))
    ) {
      // Eger sunucu tmdbId ayni isimli ESKI/TEMIZ bir filme isaret ediyorsa (orn. 1938 Room Service veya baska Live Show)
      // ve tierEval null donduyse burada durma, asagidaki coklu aday aramasinin diger homonimleri kontrol etmesine izin ver!
      if (checkDirect.tierEval || Boolean(parsed.explicitTmdbSlugId)) {
        inspectedBest = { ...checkDirect, resolvedId: rawTmdbId };
      }
    }
  }

  // 2. Baslikla TMDB aramasi (YIL FILTRESI OLMADAN ara ki 2023-12-29 Hibang <-> 2024 sapmalari HIC elenmesin!)
  //    ve ayni isimli 5 adaya kadar PARALEL inceleme (1126629-live-show-4 gibi 4. siradaki homonimleri %100 yakalar!)
  if (!inspectedBest) {
    const candidateIdsToInspect = [];
    const seenCandIds = new Set();

    for (const q of parsed.altQueries) {
      const trUrl = `https://api.themoviedb.org/3/search/${tmdbType}?api_key=${encodeURIComponent(
        tmdbKey,
      )}&language=tr-TR&include_adult=true&query=${encodeURIComponent(q)}`;
      const trFetch = await fetchTmdbJsonWithRetry(trUrl, 3600);
      if (trFetch.transient) sawTransientError = true;
      const combinedResults = Array.isArray(trFetch.data?.results) ? [...trFetch.data.results] : [];

      // en-US aramasini da birlestir ki TR baslik indeksinde geride kalan Asya/Vivamax filmleri listeye girsin
      if (combinedResults.length < 6) {
        const enUrl = `https://api.themoviedb.org/3/search/${tmdbType}?api_key=${encodeURIComponent(
          tmdbKey,
        )}&language=en-US&include_adult=true&query=${encodeURIComponent(q)}`;
        const enFetch = await fetchTmdbJsonWithRetry(enUrl, 3400);
        if (enFetch.transient) sawTransientError = true;
        if (Array.isArray(enFetch.data?.results)) {
          const existingIds = new Set(combinedResults.map((x) => x?.id));
          for (const er of enFetch.data.results) {
            if (er?.id && !existingIds.has(er.id)) {
              combinedResults.push(er);
              existingIds.add(er.id);
            }
          }
        }
      }

      const ranked = rankTmdbSearchCandidates(combinedResults, q, year, posterHint);
      for (const r of ranked) {
        const idStr = String(r.item.id);
        if (seenCandIds.has(idStr)) continue;
        const candYearNum =
          Number.parseInt(
            String(r.item.release_date || r.item.first_air_date || '').slice(0, 4),
            10,
          ) || 0;
        const targetYearNum = Number.parseInt(year, 10) || 0;
        const yearCompatible =
          !targetYearNum || !candYearNum || Math.abs(targetYearNum - candYearNum) <= 2;

        if (
          candidateIdsToInspect.length === 0 ||
          r.score >= 800 ||
          (r.isExactTitle && yearCompatible && candidateIdsToInspect.length < 5)
        ) {
          seenCandIds.add(idStr);
          candidateIdsToInspect.push({
            id: idStr,
            posterMatched: r.score >= 800,
            yearCompatible,
          });
        }
        if (candidateIdsToInspect.length >= 5) break;
      }
      if (candidateIdsToInspect.some((c) => c.posterMatched) || candidateIdsToInspect.length >= 4) {
        break;
      }
    }

    if (candidateIdsToInspect.length > 0) {
      const inspectedList = await Promise.all(
        candidateIdsToInspect.map(async (candObj) => {
          const inspected = await inspectSingleTmdbIdForNightBadge({
            resolvedId: candObj.id,
            tmdbType,
            kind,
            tmdbKey,
            parsed,
            rawTitle,
            year,
            inlinePlot,
            inlineCast,
            inlineDirector,
          });
          return { candObj, inspected };
        }),
      );

      for (const { candObj, inspected } of inspectedList) {
        if (inspected.transientError) {
          sawTransientError = true;
          continue;
        }
        if (!inspected.detail) continue;

        if (!inspectedBest) {
          inspectedBest = { ...inspected, resolvedId: candObj.id };
        }
        if (candObj.posterMatched) {
          inspectedBest = { ...inspected, resolvedId: candObj.id };
          break;
        }
        if (inspected.tierEval && candObj.yearCompatible) {
          inspectedBest = { ...inspected, resolvedId: candObj.id };
          break;
        }
      }
    }
  }

  if (!inspectedBest) {
    if (inlinePlot || inlineCast || inlineDirector) {
      const inlineEval = computeNeIzlesemTierFromSignals({
        isAdultFlag: serverIsAdult,
        certTier: '',
        ageRating: '',
        hasStrict18Cert: false,
        hasExplicitSafeYouthCert: false,
        keywordNames: [],
        genreIds: [],
        plotText: inlinePlot,
        titleText: rawTitle,
        directorText: inlineDirector,
        castText: inlineCast,
        companyNamesText: '',
        originalLanguage: '',
        prodCountriesText: '',
        releaseYear: year,
        runtimeMin: 0,
        voteCount: 0,
        hasUncutHint: parsed.hasUncutHint,
        hasCinemetaEroticGenre: false,
      });
      if (inlineEval) {
        const trInline = await translateSynopsisToTurkish(inlinePlot);
        return {
          tier: inlineEval.tier,
          badge: inlineEval.badge,
          ageRating: inlineEval.ageRating,
          shieldTags: inlineEval.shieldTags,
          overviewTr: trInline || `${inlineEval.badge} etiketli yapim.`,
          title: parsed.cleanTitle || rawTitle,
          year,
          rating: '',
        };
      }
    }

    // KRITIK: Gecici TMDB zaman asimi veya 429 limitine takildiysa ASLA onbellege null yazma ki tekrar denensin!
    if (sawTransientError) {
      return { __transientRetry: true };
    }

    nightBadgeEvalCache.set(cacheKey, {
      value: null,
      expiresAt: Date.now() + NIGHT_BADGE_CACHE_TTL_MS,
    });
    return null;
  }

  const {
    resolvedId,
    certInfo,
    resolvedTitle,
    resolvedOriginalTitle,
    resolvedYear,
    resolvedRating,
    trOverviewRaw,
    enOverviewRaw,
    anyNativeOverviewFallback,
    cmFallbackDescription,
    tierEval,
  } = inspectedBest;

  if (!tierEval) {
    const cleanValue = {
      tier: 'clean',
      badge: '',
      ageRating: certInfo.ageRating || '',
      shieldTags: [],
      overviewTr: '',
      title: resolvedTitle,
      originalTitle: resolvedOriginalTitle,
      tmdbId: String(resolvedId),
      year: resolvedYear,
      rating: resolvedRating,
    };
    if (nightBadgeEvalCache.size > 35000) {
      const firstK = nightBadgeEvalCache.keys().next().value;
      if (firstK) nightBadgeEvalCache.delete(firstK);
    }
    nightBadgeEvalCache.set(cacheKey, {
      value: cleanValue,
      expiresAt: Date.now() + NIGHT_BADGE_CACHE_TTL_MS,
    });
    return cleanValue;
  }

  let overviewTr = trOverviewRaw || inlinePlot;
  const fallbackForeignOverview = enOverviewRaw || cmFallbackDescription || anyNativeOverviewFallback;
  if (!overviewTr && fallbackForeignOverview) {
    overviewTr = await translateSynopsisToTurkish(fallbackForeignOverview);
  } else if (overviewTr && !looksAlreadyTurkishText(overviewTr)) {
    overviewTr = await translateSynopsisToTurkish(overviewTr);
  }

  const finalValue = {
    tier: tierEval.tier,
    badge: tierEval.badge,
    ageRating: tierEval.ageRating,
    shieldTags: tierEval.shieldTags,
    overviewTr:
      overviewTr ||
      `${tierEval.badge} etiketli yapim (${tierEval.shieldTags.join(' • ')}).`,
    title: resolvedTitle,
    originalTitle: resolvedOriginalTitle,
    tmdbId: String(resolvedId),
    year: resolvedYear,
    rating: resolvedRating,
  };

  if (nightBadgeEvalCache.size > 25000) {
    const firstK = nightBadgeEvalCache.keys().next().value;
    if (firstK) nightBadgeEvalCache.delete(firstK);
  }
  nightBadgeEvalCache.set(cacheKey, {
    value: finalValue,
    expiresAt: Date.now() + NIGHT_BADGE_CACHE_TTL_MS,
  });

  return finalValue;
}

function buildTurkishContentSummaryAndTags({
  rawTitle,
  cleanTitle,
  groupName,
  overviewTr,
  genres,
  cast,
  director,
  runtime,
  studio,
  quality,
  isAdultFlag,
}) {
  const tags = [];
  const combinedHay = `${rawTitle || ''} ${groupName || ''} ${overviewTr || ''} ${(genres || []).join(' ')}`;

  if (
    isAdultFlag ||
    /\b(xxx|18\+|\+18|adult|porn|brazzers|dorcel|private|vixen|tushy|blacked|wicked|penthouse|erotik|erotic|bdsm|nimfoman)\b/i.test(
      combinedHay,
    )
  ) {
    tags.push('🔞 Yogun Erotizm');
  } else if (/\b(ciplak|çıplak|sevis|seviş|nudity|sex|affair|yasak\s*ask)\b/i.test(combinedHay)) {
    tags.push('💋 Acik Sahne');
  } else {
    tags.push('🔥 Cazibeli');
  }

  if (studio) {
    tags.push(`🎬 Studyo: ${studio}`);
  }

  for (const rule of ADULT_THEME_RULES) {
    if (rule.re.test(combinedHay) && tags.length < 5) {
      tags.push(rule.tag);
    }
  }

  if (quality && !tags.some((t) => t.includes('Cozunurluk'))) {
    tags.push(`📺 ${quality}`);
  }

  let finalOverview = String(overviewTr || '').trim();
  if (!finalOverview) {
    // Veritabaninda sinopsis yoksa baslik, klasor, studyo ve oyuncu bilgisinden anlamli Turkce icerik aciklamasi uret:
    const parts = [];
    if (studio) {
      parts.push(`${studio} yapimi yetiskin (+18) VOD icerigi.`);
    } else if (groupName) {
      parts.push(`"${groupName}" koleksiyonunda yer alan yetiskin (+18) VOD yapim.`);
    } else {
      parts.push(`"${cleanTitle || rawTitle}" baslikli yetiskin (+18) VOD yapim.`);
    }

    // Baslikta "Starring / - Oyuncu Adi - Konu" kalibi varsa ayristir:
    const dashParts = String(cleanTitle || rawTitle || '')
      .split(/\s+[-–:|]\s+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (dashParts.length >= 2) {
      parts.push(`Bolum / Sahne detayi: ${dashParts.slice(0, 3).join(' • ')}.`);
    }
    if (cast) {
      parts.push(`Oyuncular: ${cast}.`);
    }
    if (director) {
      parts.push(`Yonetmen: ${director}.`);
    }
    if (runtime) {
      parts.push(`Sure: ${runtime}.`);
    }
    finalOverview = parts.join(' ');
  }

  return {
    overviewTr: finalOverview,
    contentTags: tags,
  };
}

async function discoverSecretNightMovies({
  tmdbKey,
  flavor = 'all',
  page = 1,
  minRating = 0,
  yearFrom = '',
}) {
  const safePage = Number.isFinite(page) && page >= 1 ? Math.min(50, Math.floor(page)) : 1;

  if (tmdbKey) {
    // TMDB Gizli Gece Modu: include_adult=true + erotik / +18 anahtar kelimeler & kesif
    // TMDB erotic keyword IDs: 256466 (erotic), 190370 (erotic movie), 155477 (softcore), 9840 (romance), 445 (pornography), 10726 (sexuality)
    let extraParams = '&include_adult=true&sort_by=popularity.desc';
    if (flavor === 'erotic_cinema') {
      extraParams =
        '&include_adult=true&sort_by=vote_count.desc&vote_count.gte=25&with_keywords=256466|190370|10726|159551';
    } else if (flavor === 'thriller_affair') {
      extraParams =
        '&include_adult=true&sort_by=popularity.desc&vote_count.gte=20&with_genres=53,10749|18&with_keywords=256466|10726|13084';
    } else if (flavor === 'explicit_adult') {
      extraParams = '&include_adult=true&sort_by=popularity.desc';
    } else {
      extraParams =
        '&include_adult=true&sort_by=popularity.desc&with_keywords=256466|190370|155477|10726';
    }

    if (minRating > 0) {
      extraParams += `&vote_average.gte=${encodeURIComponent(String(minRating))}`;
    }
    if (/^\d{4}$/.test(yearFrom)) {
      extraParams += `&primary_release_date.gte=${yearFrom}-01-01`;
    }

    const trUrl = `https://api.themoviedb.org/3/discover/movie?api_key=${encodeURIComponent(
      tmdbKey,
    )}&language=tr-TR&page=${safePage}${extraParams}`;
    const enUrl = `https://api.themoviedb.org/3/discover/movie?api_key=${encodeURIComponent(
      tmdbKey,
    )}&language=en-US&page=${safePage}${extraParams}`;

    const [trData, enData] = await Promise.all([
      fetchJsonWithTimeout(trUrl, 5000),
      fetchJsonWithTimeout(enUrl, 5000),
    ]);

    const trResults = Array.isArray(trData?.results) ? trData.results : [];
    const enResults = Array.isArray(enData?.results) ? enData.results : [];
    const enById = new Map(enResults.map((it) => [String(it?.id), it]));

    let rawList = trResults;
    if (flavor === 'explicit_adult') {
      const onlyAdult = trResults.filter((it) => Boolean(it?.adult));
      if (onlyAdult.length >= 4) rawList = onlyAdult;
    }

    const mapped = await Promise.all(
      rawList.slice(0, 18).map(async (item) => {
        const enMatch = enById.get(String(item?.id));
        const title = String(item?.title || enMatch?.title || item?.original_title || '').trim();
        if (!title) return null;
        const rawOverview = String(item?.overview || enMatch?.overview || '').trim();
        const overviewTr = await translateSynopsisToTurkish(rawOverview);
        const genres = Array.isArray(item?.genre_ids)
          ? item.genre_ids.map((id) => TMDB_GENRE_ID_TR[id]).filter(Boolean)
          : [];
        const rating =
          typeof item?.vote_average === 'number' && item.vote_average > 0
            ? item.vote_average.toFixed(1)
            : '';
        const year = String(item?.release_date || '').slice(0, 4);
        const profile = buildTurkishContentSummaryAndTags({
          rawTitle: title,
          cleanTitle: title,
          groupName: '',
          overviewTr,
          genres,
          cast: '',
          director: '',
          runtime: '',
          studio: '',
          quality: '',
          isAdultFlag: Boolean(item?.adult),
        });

        return {
          id: `tmdb:movie:${item.id}`,
          tmdbId: String(item.id),
          imdbId: '',
          title,
          originalTitle: String(item?.original_title || '').trim(),
          year,
          rating,
          genres,
          poster: item?.poster_path
            ? `https://image.tmdb.org/t/p/w500${item.poster_path}`
            : enMatch?.poster_path
            ? `https://image.tmdb.org/t/p/w500${enMatch.poster_path}`
            : '',
          backdrop: item?.backdrop_path
            ? `https://image.tmdb.org/t/p/w1280${item.backdrop_path}`
            : '',
          overview: profile.overviewTr,
          contentTags: profile.contentTags,
          isAdult: Boolean(item?.adult),
        };
      }),
    );

    const validItems = mapped.filter(Boolean);
    if (validItems.length > 0) {
      return {
        items: validItems,
        totalPages: Number(trData?.total_pages || 10),
        via: 'tmdb-adult',
      };
    }
  }

  // TMDB API anahtari tanimli degilse bile calisan yedek Erotik / Gece Sinemasi kesif havuzu (Cinemeta Romance/Thriller + Kult Gece Sinemasi)
  const fallbackQueries =
    flavor === 'thriller_affair'
      ? ['erotic', 'unfaithful', 'affair', 'instinct', 'obsession']
      : ['erotic', 'sensual', 'nymphomaniac', 'emmanuelle', 'desire', 'seduction'];
  const pickedQ = fallbackQueries[(safePage - 1) % fallbackQueries.length];
  const cmItems = await searchCinemetaCatalog(pickedQ, 'movie');

  const enrichedFallback = await Promise.all(
    cmItems.slice(0, 14).map(async (it) => {
      const overviewTr = await translateSynopsisToTurkish(it.overview || '');
      const profile = buildTurkishContentSummaryAndTags({
        rawTitle: it.title,
        cleanTitle: it.title,
        groupName: 'Gece Sinemasi',
        overviewTr,
        genres: it.genres,
        cast: it.cast,
        director: it.director,
        runtime: it.runtime,
        studio: '',
        quality: '',
        isAdultFlag: false,
      });
      return {
        id: it.id,
        tmdbId: it.tmdbId || '',
        imdbId: it.imdbId || '',
        title: it.title,
        originalTitle: it.title,
        year: it.year,
        rating: it.rating,
        genres: it.genres,
        poster: it.poster,
        backdrop: it.backdrop,
        overview: profile.overviewTr,
        contentTags: profile.contentTags,
        cast: it.cast,
        director: it.director,
        runtime: it.runtime,
        isAdult: false,
      };
    }),
  );

  return {
    items: enrichedFallback,
    totalPages: fallbackQueries.length,
    via: 'cinemeta-fallback',
  };
}

async function describeSecretVodMovie({
  rawTitle,
  year,
  tmdbId,
  imdbId,
  rawPlot,
  rawGenre,
  rawCast,
  rawDirector,
  rawRuntime,
  groupName,
  tmdbKey,
}) {
  const parsedTitle = cleanVodRawTitleForLookup(rawTitle);
  const lookupTitle = parsedTitle.cleanTitle;
  const lookupYear = year || parsedTitle.extractedYear;

  let resolvedTmdbId = tmdbId && /^\d+$/.test(String(tmdbId)) ? String(tmdbId) : '';
  let resolvedImdbId = imdbId && /^tt\d+$/i.test(String(imdbId)) ? String(imdbId).toLowerCase() : '';
  let matchedTitle = lookupTitle || rawTitle;
  let matchedOriginalTitle = '';
  let matchedYear = lookupYear;
  let matchedRating = '';
  let matchedRuntime = formatRuntimeTr(rawRuntime);
  let matchedGenres = rawGenre
    ? String(rawGenre)
        .split(/[,/|]+/)
        .map((g) => translateGenre(g.trim()))
        .filter(Boolean)
    : [];
  let matchedPoster = '';
  let matchedBackdrop = '';
  let matchedCast = String(rawCast || '').trim();
  let matchedDirector = String(rawDirector || '').trim();
  let bestPlot = String(rawPlot || '').trim();
  let isAdultFlag = false;

  // 1. TMDB include_adult=true ile ara (once tmdbId varsa dogrudan, yoksa baslikla!)
  if (tmdbKey) {
    if (!resolvedTmdbId && lookupTitle) {
      const searchUrl = `https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(
        tmdbKey,
      )}&language=tr-TR&include_adult=true&query=${encodeURIComponent(lookupTitle)}${
        lookupYear ? `&year=${encodeURIComponent(lookupYear)}` : ''
      }`;
      let sData = await fetchJsonWithTimeout(searchUrl, 4200);
      let sList = Array.isArray(sData?.results) ? sData.results : [];
      if (sList.length === 0 && lookupYear) {
        const retryNoYear = `https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(
          tmdbKey,
        )}&language=tr-TR&include_adult=true&query=${encodeURIComponent(lookupTitle)}`;
        sData = await fetchJsonWithTimeout(retryNoYear, 4200);
        sList = Array.isArray(sData?.results) ? sData.results : [];
      }
      if (sList[0]?.id) {
        resolvedTmdbId = String(sList[0].id);
        isAdultFlag = Boolean(sList[0].adult);
      }
    }

    if (resolvedTmdbId) {
      const [trDet, enDet] = await Promise.all([
        fetchJsonWithTimeout(
          `https://api.themoviedb.org/3/movie/${encodeURIComponent(
            resolvedTmdbId,
          )}?api_key=${encodeURIComponent(tmdbKey)}&language=tr-TR&append_to_response=external_ids,credits`,
          4500,
        ),
        fetchJsonWithTimeout(
          `https://api.themoviedb.org/3/movie/${encodeURIComponent(
            resolvedTmdbId,
          )}?api_key=${encodeURIComponent(tmdbKey)}&language=en-US`,
          4500,
        ),
      ]);

      const det = trDet || enDet;
      if (det) {
        isAdultFlag = Boolean(det.adult) || isAdultFlag;
        resolvedImdbId = String(det?.external_ids?.imdb_id || resolvedImdbId || '').toLowerCase();
        matchedTitle = String(det.title || matchedTitle).trim();
        matchedOriginalTitle = String(det.original_title || '').trim();
        matchedYear = String(det.release_date || matchedYear || '').slice(0, 4);
        if (typeof det.vote_average === 'number' && det.vote_average > 0) {
          matchedRating = det.vote_average.toFixed(1);
        }
        if (typeof det.runtime === 'number' && det.runtime > 0) {
          matchedRuntime = formatRuntimeTr(det.runtime);
        }
        if (Array.isArray(det.genres) && det.genres.length > 0) {
          matchedGenres = det.genres.map((g) => translateGenre(g?.name)).filter(Boolean);
        }
        if (det.poster_path) {
          matchedPoster = `https://image.tmdb.org/t/p/w500${det.poster_path}`;
        } else if (enDet?.poster_path) {
          matchedPoster = `https://image.tmdb.org/t/p/w500${enDet.poster_path}`;
        }
        if (det.backdrop_path) {
          matchedBackdrop = `https://image.tmdb.org/t/p/w1280${det.backdrop_path}`;
        }
        const trOv = String(trDet?.overview || '').trim();
        const enOv = String(enDet?.overview || '').trim();
        if (trOv) bestPlot = trOv;
        else if (!bestPlot && enOv) bestPlot = enOv;

        if (!matchedCast && Array.isArray(det?.credits?.cast)) {
          matchedCast = det.credits.cast
            .slice(0, 5)
            .map((c) => c?.name)
            .filter(Boolean)
            .join(', ');
        }
        if (!matchedDirector && Array.isArray(det?.credits?.crew)) {
          const dirs = det.credits.crew
            .filter((c) => c?.job === 'Director')
            .slice(0, 2)
            .map((c) => c?.name)
            .filter(Boolean);
          if (dirs.length > 0) matchedDirector = dirs.join(', ');
        }
      }
    }
  }

  // 2. TMDB'de bulunamadiysa veya ozet bos kaldiysa IMDb/Cinemeta uzerinden tamamla
  if ((!bestPlot || !matchedRating) && lookupTitle) {
    if (!resolvedImdbId) {
      const imdbHits = await searchImdbSuggestions(lookupTitle, 'movie');
      const matchedHit =
        imdbHits.find((h) => !lookupYear || !h.year || h.year === lookupYear) || imdbHits[0];
      if (matchedHit?.imdbId) {
        resolvedImdbId = matchedHit.imdbId;
        if (!matchedPoster && matchedHit.poster) matchedPoster = matchedHit.poster;
        if (!matchedCast && matchedHit.cast) matchedCast = matchedHit.cast;
      }
    }

    if (resolvedImdbId) {
      const cmRes = await fetchJsonWithTimeout(
        `https://v3-cinemeta.strem.io/meta/movie/${encodeURIComponent(resolvedImdbId)}.json`,
        4200,
      );
      const m = cmRes?.meta;
      if (m) {
        if (!bestPlot && m.description) bestPlot = String(m.description).trim();
        if (!matchedRating && m.imdbRating) matchedRating = String(m.imdbRating);
        if (!matchedRuntime && m.runtime) matchedRuntime = formatRuntimeTr(m.runtime);
        if (matchedGenres.length === 0 && Array.isArray(m.genres)) {
          matchedGenres = m.genres.map(translateGenre).filter(Boolean);
        }
        if (!matchedCast && Array.isArray(m.cast)) matchedCast = m.cast.slice(0, 5).join(', ');
        if (!matchedDirector && Array.isArray(m.director)) {
          matchedDirector = m.director.slice(0, 2).join(', ');
        }
        if (!matchedPoster && m.poster) matchedPoster = String(m.poster).trim();
      }
    }
  }

  // 3. Ingilizce veya yabanci dildeki sinopsisi otomatik Turkceye cevir:
  const overviewTr = await translateSynopsisToTurkish(bestPlot);
  const profile = buildTurkishContentSummaryAndTags({
    rawTitle,
    cleanTitle: matchedTitle,
    groupName,
    overviewTr,
    genres: matchedGenres,
    cast: matchedCast,
    director: matchedDirector,
    runtime: matchedRuntime,
    studio: parsedTitle.studio,
    quality: parsedTitle.quality,
    isAdultFlag,
  });

  return {
    title: matchedTitle,
    originalTitle: matchedOriginalTitle,
    year: matchedYear,
    rating: matchedRating,
    runtime: matchedRuntime,
    genres: matchedGenres,
    poster: matchedPoster,
    backdrop: matchedBackdrop,
    cast: matchedCast,
    director: matchedDirector,
    studio: parsedTitle.studio,
    overview: profile.overviewTr,
    contentTags: profile.contentTags,
    tmdbId: resolvedTmdbId,
    imdbId: resolvedImdbId,
  };
}

function parseIncomingJsonBody(req) {
  if (!req || !req.body) return {};
  if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  try {
    const str = Buffer.isBuffer(req.body) ? req.body.toString('utf-8') : String(req.body);
    return str ? JSON.parse(str) : {};
  } catch {
    return {};
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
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
  const effectiveTmdbKey =
    userTmdbKey ||
    String(process.env.TMDB_API_KEY || '').trim() ||
    '1686a512f225cfc665c2ffbb6009dec8';

  if (action === 'night_badges_batch') {
    const bodyObj = req.method === 'POST' ? parseIncomingJsonBody(req) : {};
    const bodyTmdbKey = typeof bodyObj?.tmdbKey === 'string' ? bodyObj.tmdbKey.trim() : '';
    const batchTmdbKey = bodyTmdbKey || effectiveTmdbKey;

    let rawItems = Array.isArray(bodyObj?.items) ? bodyObj.items : [];
    if (rawItems.length === 0 && req.query?.items) {
      try {
        const qStr = Array.isArray(req.query.items) ? req.query.items[0] : req.query.items;
        const parsedQ = JSON.parse(String(qStr));
        if (Array.isArray(parsedQ)) rawItems = parsedQ;
      } catch {
        rawItems = [];
      }
    }

    const boundedItems = rawItems.slice(0, 20);
    const badges = {};
    let cursor = 0;
    const CONCURRENCY = 7;
    const batchDeadlineAt = Date.now() + 6600;

    const runWorker = async () => {
      while (cursor < boundedItems.length && Date.now() < batchDeadlineAt) {
        const idx = cursor;
        cursor += 1;
        const entry = boundedItems[idx];
        const lookupKey = String(entry?.lookupKey || entry?.key || '').trim();
        if (!lookupKey) continue;
        try {
          const badgeInfo = await evaluateSingleVodNightBadge(entry, batchTmdbKey);
          if (badgeInfo && badgeInfo.__transientRetry) {
            // Gecici TMDB 429/timeout: badges nesnesine koyma ki istemci 'null' olarak kalici kilitlemesin!
            continue;
          }
          badges[lookupKey] = badgeInfo;
        } catch {
          // Transient error: skip poisoning cache
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, boundedItems.length) }, () => runWorker()),
    );

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: true,
      badges,
    });
  }

  if (action === 'resolve_web_video') {
    const rawTarget = String(
      (Array.isArray(req.query?.url) ? req.query.url[0] : req.query?.url) || '',
    ).trim();
    if (!/^https?:\/\//i.test(rawTarget)) {
      return res.status(400).json({ ok: false, error: 'Gecerli bir http/https video linki girin.' });
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(rawTarget);
    } catch {
      return res.status(400).json({ ok: false, error: 'Gecersiz URL formati.' });
    }

    const host = parsedUrl.hostname.toLowerCase().replace(/^www\./, '');

    if (
      host === 'vkvideo.ru' ||
      host === 'm.vkvideo.ru' ||
      host === 'vk.com' ||
      host === 'm.vk.com'
    ) {
      const combined = `${parsedUrl.pathname} ${parsedUrl.searchParams.get('z') || ''}`;
      const vkMatch =
        combined.match(/(?:video|clip)(-?\d+)_(\d+)/i) ||
        (parsedUrl.pathname === '/video_ext.php' &&
        parsedUrl.searchParams.get('oid') &&
        parsedUrl.searchParams.get('id')
          ? [null, parsedUrl.searchParams.get('oid'), parsedUrl.searchParams.get('id')]
          : null);

      if (vkMatch) {
        const oid = vkMatch[1];
        const vid = vkMatch[2];
        const desktopWatchUrl = `https://vkvideo.ru/video${oid}_${vid}`;
        const html = await fetchTextHtmlWithTimeout(desktopWatchUrl, 5000, {
          Referer: 'https://vkvideo.ru/',
        });

        const unescapeVkUrl = (s) =>
          String(s || '')
            .replace(/\\\//g, '/')
            .replace(/\\u0026/g, '&')
            .replace(/&amp;/g, '&')
            .trim();

        const hlsM =
          html.match(/"hls"\s*:\s*"([^"]+)"/) ||
          html.match(/"hls_ondemand"\s*:\s*"([^"]+)"/);
        const mp4_1080 = html.match(/"url1080"\s*:\s*"([^"]+)"/);
        const mp4_720 = html.match(/"url720"\s*:\s*"([^"]+)"/);
        const mp4_480 = html.match(/"url440|url480"\s*:\s*"([^"]+)"/);
        const hashM =
          html.match(/"embed_hash"\s*:\s*"([a-f0-9]{8,32})"/i) ||
          html.match(/video_ext\.php\?oid=-?\d+&(?:amp;)?id=\d+&(?:amp;)?hash=([a-f0-9]{8,32})/i);
        const ogTitleM = html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i);
        const ogImgM = html.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i);

        const embedHash = hashM?.[1] || parsedUrl.searchParams.get('hash') || '';
        const embedUrl = `https://vkvideo.ru/video_ext.php?oid=${oid}&id=${vid}&hd=2${
          embedHash ? `&hash=${encodeURIComponent(embedHash)}` : ''
        }`;

        const streams = [];
        if (hlsM?.[1]) {
          streams.push({
            label: 'VK HLS (1080p Adaptif)',
            url: `${unescapeVkUrl(hlsM[1])}|Referer=https://vkvideo.ru/`,
            kind: 'hls',
          });
        }
        for (const [lbl, m] of [
          ['VK 1080p MP4', mp4_1080],
          ['VK 720p MP4', mp4_720],
          ['VK 480p MP4', mp4_480],
        ]) {
          if (m?.[1]) {
            const rawMp4 = unescapeVkUrl(m[1]);
            const taggedMp4 = rawMp4.includes('.mp4') ? rawMp4 : `${rawMp4}#izle_fmt=mp4`;
            streams.push({
              label: lbl,
              url: `${taggedMp4}|Referer=https://vkvideo.ru/`,
              kind: 'mp4',
            });
          }
        }
        streams.push({
          label: 'VK Resmi Embed Oynatici',
          url: embedUrl,
          kind: 'embed',
        });

        const cleanTitle = decodeHtmlEntitiesBasic(ogTitleM?.[1] || '')
          .replace(/\s*[—|\-]\s*VK\s*Video.*$/i, '')
          .trim();

        return res.status(200).json({
          ok: true,
          provider: 'vkvideo',
          title: cleanTitle,
          poster: decodeHtmlEntitiesBasic(ogImgM?.[1] || ''),
          embedUrl,
          streams,
        });
      }
    }

    if (host === 'ok.ru' || host === 'm.ok.ru' || host === 'odnoklassniki.ru') {
      const okM = parsedUrl.pathname.match(/\/(?:video|videoembed)\/(\d+)/i);
      if (okM?.[1]) {
        const embedUrl = `https://ok.ru/videoembed/${okM[1]}`;
        const html = await fetchTextHtmlWithTimeout(embedUrl, 4500, { Referer: 'https://ok.ru/' });
        const hlsM = html.match(/hlsManifestUrl(?:&quot;|"|\\")\s*:\s*(?:&quot;|"|\\")([^"&\\]+)/i);
        const ogTitleM = html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i);
        const ogImgM = html.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i);
        const streams = [];
        if (hlsM?.[1]) {
          const cleanHls = decodeHtmlEntitiesBasic(hlsM[1])
            .replace(/\\u0026/g, '&')
            .replace(/\\\//g, '/');
          streams.push({
            label: 'OK.ru HLS Akisi',
            url: `${cleanHls}|Referer=https://ok.ru/`,
            kind: 'hls',
          });
        }
        streams.push({
          label: 'OK.ru Embed Oynatici',
          url: embedUrl,
          kind: 'embed',
        });
        return res.status(200).json({
          ok: true,
          provider: 'okru',
          title: decodeHtmlEntitiesBasic(ogTitleM?.[1] || ''),
          poster: decodeHtmlEntitiesBasic(ogImgM?.[1] || ''),
          embedUrl,
          streams,
        });
      }
    }

    return res.status(200).json({
      ok: true,
      provider: 'generic',
      title: '',
      poster: '',
      embedUrl: rawTarget,
      streams: [{ label: 'Web Kaynagi', url: rawTarget, kind: 'embed' }],
    });
  }

  if (action === 'resolve_vod_subtitles') {
    const rawTitle = String(
      (Array.isArray(req.query?.title) ? req.query.title[0] : req.query?.title) || '',
    ).trim();
    const rawYear = String(
      (Array.isArray(req.query?.year) ? req.query.year[0] : req.query?.year) || '',
    ).trim();
    const rawTmdbId = String(
      (Array.isArray(req.query?.tmdbId) ? req.query.tmdbId[0] : req.query?.tmdbId) || '',
    ).trim();
    const rawImdbId = String(
      (Array.isArray(req.query?.imdbId) ? req.query.imdbId[0] : req.query?.imdbId) || '',
    )
      .trim()
      .toLowerCase();
    const reqType = String(
      (Array.isArray(req.query?.type) ? req.query.type[0] : req.query?.type) || '',
    ).trim();
    const seasonNum = Number.parseInt(
      String((Array.isArray(req.query?.season) ? req.query.season[0] : req.query?.season) || '0'),
      10,
    );
    const episodeNum = Number.parseInt(
      String((Array.isArray(req.query?.episode) ? req.query.episode[0] : req.query?.episode) || '0'),
      10,
    );

    const seMatch =
      rawTitle.match(/\bS(\d{1,2})\s*E(\d{1,3})\b/i) ||
      rawTitle.match(/\b(\d{1,2})x(\d{1,3})\b/i);
    const season = seasonNum > 0 ? seasonNum : seMatch ? Number.parseInt(seMatch[1], 10) : 0;
    const episode = episodeNum > 0 ? episodeNum : seMatch ? Number.parseInt(seMatch[2], 10) : 0;
    const mType = reqType === 'series' || (season > 0 && episode > 0) ? 'series' : 'movie';

    const strippedSeriesTitle = rawTitle
      .replace(/\bS\d{1,2}\s*E\d{1,3}\b.*$/i, ' ')
      .replace(/\b\d{1,2}\.\s*Sezon\b.*$/i, ' ')
      .replace(/\s*\([^()]{2,32}\)$/, (m) => (/\(\d{4}\)/.test(m) ? m : ' '))
      .trim();

    const parsed = cleanVodRawTitleForLookup(strippedSeriesTitle || rawTitle);
    const year = (rawYear || parsed.extractedYear || '').slice(0, 4);
    let resolvedTmdbId =
      /^\d+$/.test(rawTmdbId) && rawTmdbId !== '0'
        ? rawTmdbId
        : parsed.explicitTmdbSlugId || '';
    let resolvedImdbId = /^tt\d+$/i.test(rawImdbId) ? rawImdbId : '';

    const cacheKey = `${mType}|${resolvedImdbId}|${resolvedTmdbId}|${normalizeTitleKey(
      parsed.cleanTitle || strippedSeriesTitle,
    )}|${year}|${season}|${episode}`;
    const cached = vodSubtitlesResolveCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'public, max-age=1800');
      return res.status(200).json(cached.payload);
    }

    const tmdbEndpointKind = mType === 'series' ? 'tv' : 'movie';

    if (!resolvedImdbId && resolvedTmdbId && effectiveTmdbKey) {
      const extData = await fetchJsonWithTimeout(
        `https://api.themoviedb.org/3/${tmdbEndpointKind}/${encodeURIComponent(
          resolvedTmdbId,
        )}/external_ids?api_key=${encodeURIComponent(effectiveTmdbKey)}`,
        3200,
      );
      if (typeof extData?.imdb_id === 'string' && /^tt\d+$/i.test(extData.imdb_id.trim())) {
        resolvedImdbId = extData.imdb_id.trim().toLowerCase();
      }
    }

    const queryCandidates = Array.from(
      new Set(
        [parsed.cleanTitle, ...(parsed.altQueries || [])]
          .map((q) => (q || '').trim())
          .filter((q) => q.length >= 2),
      ),
    ).slice(0, 3);

    if (!resolvedImdbId && effectiveTmdbKey && queryCandidates.length > 0) {
      for (const q of queryCandidates) {
        const yearParam =
          year && mType === 'movie'
            ? `&year=${encodeURIComponent(year)}`
            : year && mType === 'series'
            ? `&first_air_date_year=${encodeURIComponent(year)}`
            : '';
        let sData = await fetchJsonWithTimeout(
          `https://api.themoviedb.org/3/search/${tmdbEndpointKind}?api_key=${encodeURIComponent(
            effectiveTmdbKey,
          )}&language=tr-TR&include_adult=true&query=${encodeURIComponent(q)}${yearParam}`,
          3200,
        );
        let results = Array.isArray(sData?.results) ? sData.results : [];
        if (results.length === 0 && yearParam) {
          sData = await fetchJsonWithTimeout(
            `https://api.themoviedb.org/3/search/${tmdbEndpointKind}?api_key=${encodeURIComponent(
              effectiveTmdbKey,
            )}&language=tr-TR&include_adult=true&query=${encodeURIComponent(q)}`,
            3200,
          );
          results = Array.isArray(sData?.results) ? sData.results : [];
        }
        if (results[0]?.id) {
          resolvedTmdbId = String(results[0].id);
          const extData = await fetchJsonWithTimeout(
            `https://api.themoviedb.org/3/${tmdbEndpointKind}/${encodeURIComponent(
              resolvedTmdbId,
            )}/external_ids?api_key=${encodeURIComponent(effectiveTmdbKey)}`,
            3000,
          );
          if (typeof extData?.imdb_id === 'string' && /^tt\d+$/i.test(extData.imdb_id.trim())) {
            resolvedImdbId = extData.imdb_id.trim().toLowerCase();
            break;
          }
        }
      }
    }

    if (!resolvedImdbId && queryCandidates.length > 0) {
      for (const q of queryCandidates.slice(0, 2)) {
        const cmData = await fetchJsonWithTimeout(
          `https://v3-cinemeta.strem.io/catalog/${mType}/top/search=${encodeURIComponent(q)}.json`,
          3500,
        );
        const metas = Array.isArray(cmData?.metas) ? cmData.metas : [];
        const matchedMeta =
          (year
            ? metas.find(
                (m) =>
                  String(m?.releaseInfo || m?.year || '').startsWith(year) &&
                  /^tt\d+$/i.test(String(m?.id || '')),
              )
            : null) || metas.find((m) => /^tt\d+$/i.test(String(m?.id || '')));
        if (matchedMeta?.id) {
          resolvedImdbId = String(matchedMeta.id).trim().toLowerCase();
          break;
        }
      }
    }

    const subtitles = [];
    if (resolvedImdbId) {
      const subTargetId =
        mType === 'series' && season > 0 && episode > 0
          ? `${resolvedImdbId}:${season}:${episode}`
          : resolvedImdbId;
      const osData = await fetchJsonWithTimeout(
        `https://opensubtitles-v3.strem.io/subtitles/${mType}/${encodeURIComponent(subTargetId)}.json`,
        5500,
      );
      const rawSubs = Array.isArray(osData?.subtitles) ? osData.subtitles : [];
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
          if (enSubs.length < 3) {
            enSubs.push({
              label: `🇬🇧 English #${enSubs.length + 1} (OpenSubtitles)`,
              lang: 'en',
              url,
            });
          }
        }
      }
      subtitles.push(...trSubs, ...enSubs);
    }

    const payload = {
      ok: true,
      imdbId: resolvedImdbId,
      tmdbId: resolvedTmdbId,
      mediaType: mType,
      season: season > 0 ? season : undefined,
      episode: episode > 0 ? episode : undefined,
      subtitles,
    };

    if (vodSubtitlesResolveCache.size > 4000) {
      const oldestKey = vodSubtitlesResolveCache.keys().next().value;
      if (oldestKey) vodSubtitlesResolveCache.delete(oldestKey);
    }
    vodSubtitlesResolveCache.set(cacheKey, {
      payload,
      expiresAt: Date.now() + (subtitles.length > 0 ? 6 * 3600 * 1000 : 15 * 60 * 1000),
    });

    res.setHeader('Cache-Control', 'public, max-age=1800');
    return res.status(200).json(payload);
  }

  if (action === 'vod_aliases') {
    const rawTitle = String(
      (Array.isArray(req.query?.title) ? req.query.title[0] : req.query?.title) || '',
    ).trim();
    const rawYear = String(
      (Array.isArray(req.query?.year) ? req.query.year[0] : req.query?.year) || '',
    ).trim();
    const rawTmdbId = String(
      (Array.isArray(req.query?.tmdbId) ? req.query.tmdbId[0] : req.query?.tmdbId) || '',
    ).trim();

    const parsed = cleanVodRawTitleForLookup(rawTitle);
    const year = (rawYear || parsed.extractedYear || '').slice(0, 4);
    const aliases = new Set(parsed.altQueries.filter(Boolean));
    let resolvedTmdbId = /^\d+$/.test(rawTmdbId) && rawTmdbId !== '0' ? rawTmdbId : '';
    let resolvedYear = year;
    let titleTr = parsed.cleanTitle || rawTitle;
    let originalTitle = '';

    if (effectiveTmdbKey && (resolvedTmdbId || parsed.cleanTitle)) {
      if (!resolvedTmdbId) {
        for (const q of parsed.altQueries) {
          const yParam = year ? `&year=${encodeURIComponent(year)}` : '';
          const sUrl = `https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(
            effectiveTmdbKey,
          )}&language=tr-TR&include_adult=true&query=${encodeURIComponent(q)}${yParam}`;
          let sData = await fetchJsonWithTimeout(sUrl, 2800);
          let sList = Array.isArray(sData?.results) ? sData.results : [];
          if (sList.length === 0 && yParam) {
            const retryUrl = `https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(
              effectiveTmdbKey,
            )}&language=tr-TR&include_adult=true&query=${encodeURIComponent(q)}`;
            sData = await fetchJsonWithTimeout(retryUrl, 2800);
            sList = Array.isArray(sData?.results) ? sData.results : [];
          }
          if (sList[0]?.id) {
            resolvedTmdbId = String(sList[0].id);
            if (sList[0].title) {
              titleTr = String(sList[0].title).trim();
              aliases.add(titleTr);
            }
            if (sList[0].original_title) {
              originalTitle = String(sList[0].original_title).trim();
              aliases.add(originalTitle);
            }
            if (!resolvedYear && sList[0].release_date) {
              resolvedYear = String(sList[0].release_date).slice(0, 4);
            }
            break;
          }
        }
      } else {
        const det = await fetchJsonWithTimeout(
          `https://api.themoviedb.org/3/movie/${encodeURIComponent(
            resolvedTmdbId,
          )}?api_key=${encodeURIComponent(effectiveTmdbKey)}&language=tr-TR`,
          2800,
        );
        if (det) {
          if (det.title) {
            titleTr = String(det.title).trim();
            aliases.add(titleTr);
          }
          if (det.original_title) {
            originalTitle = String(det.original_title).trim();
            aliases.add(originalTitle);
          }
          if (!resolvedYear && det.release_date) {
            resolvedYear = String(det.release_date).slice(0, 4);
          }
        }
      }
    }

    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.status(200).json({
      ok: true,
      tmdbId: resolvedTmdbId,
      titleTr,
      originalTitle,
      year: resolvedYear,
      aliases: Array.from(aliases).filter((a) => a && a.length >= 2),
    });
  }

  if (action === 'secret_discover') {
    const flavor = String(
      (Array.isArray(req.query?.flavor) ? req.query.flavor[0] : req.query?.flavor) || 'all',
    ).trim();
    const pageRaw = Number.parseInt(
      String((Array.isArray(req.query?.page) ? req.query.page[0] : req.query?.page) || '1'),
      10,
    );
    const minRatingRaw = Number.parseFloat(
      String(
        (Array.isArray(req.query?.minRating) ? req.query.minRating[0] : req.query?.minRating) || '0',
      ),
    );
    const yearFrom = String(
      (Array.isArray(req.query?.yearFrom) ? req.query.yearFrom[0] : req.query?.yearFrom) || '',
    ).trim();

    const feed = await discoverSecretNightMovies({
      tmdbKey: effectiveTmdbKey,
      flavor,
      page: Number.isFinite(pageRaw) ? pageRaw : 1,
      minRating: Number.isFinite(minRatingRaw) ? minRatingRaw : 0,
      yearFrom,
    });

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: true,
      ...feed,
    });
  }

  if (action === 'secret_describe') {
    const rawTitle = String(
      (Array.isArray(req.query?.title) ? req.query.title[0] : req.query?.title) || '',
    ).trim();
    const year = String(
      (Array.isArray(req.query?.year) ? req.query.year[0] : req.query?.year) || '',
    ).trim();
    const tmdbId = String(
      (Array.isArray(req.query?.tmdbId) ? req.query.tmdbId[0] : req.query?.tmdbId) || '',
    ).trim();
    const imdbId = String(
      (Array.isArray(req.query?.imdbId) ? req.query.imdbId[0] : req.query?.imdbId) || '',
    ).trim();
    const rawPlot = String(
      (Array.isArray(req.query?.plot) ? req.query.plot[0] : req.query?.plot) || '',
    ).trim();
    const rawGenre = String(
      (Array.isArray(req.query?.genre) ? req.query.genre[0] : req.query?.genre) || '',
    ).trim();
    const rawCast = String(
      (Array.isArray(req.query?.cast) ? req.query.cast[0] : req.query?.cast) || '',
    ).trim();
    const rawDirector = String(
      (Array.isArray(req.query?.director) ? req.query.director[0] : req.query?.director) || '',
    ).trim();
    const rawRuntime = String(
      (Array.isArray(req.query?.runtime) ? req.query.runtime[0] : req.query?.runtime) || '',
    ).trim();
    const groupName = String(
      (Array.isArray(req.query?.group) ? req.query.group[0] : req.query?.group) || '',
    ).trim();

    if (!rawTitle && !tmdbId && !imdbId) {
      return res.status(200).json({ ok: false, error: 'Baslik veya kimlik gerekli.' });
    }

    const described = await describeSecretVodMovie({
      rawTitle,
      year,
      tmdbId,
      imdbId,
      rawPlot,
      rawGenre,
      rawCast,
      rawDirector,
      rawRuntime,
      groupName,
      tmdbKey: effectiveTmdbKey,
    });

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: true,
      meta: described,
    });
  }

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

  const parsedSearchParts = extractCatalogSearchParts(query);
  const primaryNonCodeQuery =
    parsedSearchParts.queries.find((q) => q.toUpperCase() !== parsedSearchParts.javCode) || query;

  const [tmdbSettled, javSettled, cmSettled, imdbSettled, itunesSettled] = await Promise.allSettled([
    effectiveTmdbKey ? searchTmdbTr(query, typeFilter, effectiveTmdbKey) : Promise.resolve([]),
    parsedSearchParts.javCode && typeFilter !== 'series'
      ? searchJavPublicCatalogFallback(
          parsedSearchParts.javCode,
          primaryNonCodeQuery !== query ? primaryNonCodeQuery : '',
        )
      : Promise.resolve([]),
    searchCinemetaCatalog(primaryNonCodeQuery, typeFilter),
    searchImdbSuggestions(primaryNonCodeQuery, typeFilter),
    typeFilter !== 'series' && !parsedSearchParts.hasCjk
      ? searchItunesTrMovies(primaryNonCodeQuery)
      : Promise.resolve([]),
  ]);

  const tmdbList = tmdbSettled.status === 'fulfilled' ? tmdbSettled.value : [];
  const javList = javSettled.status === 'fulfilled' ? javSettled.value : [];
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
  for (const item of javList) pushUnique(item);
  for (const item of cmList) pushUnique(item);
  for (const item of imdbList) pushUnique(item);

  res.setHeader('Cache-Control', 'public, max-age=900');
  return res.status(200).json({
    ok: true,
    results: merged.slice(0, 24),
  });
}
