/**
 * İzle Panel V2 — Bağımsız IPTV Kaynak Avcısı (Telegram / Forum / Raw) & Xtream / M3U API Köprüsü
 *
 * Desteklenen Aksiyonlar:
 * 1. ?action=scrape_source&url=... -> Açık Telegram kanalı (@kanal veya t.me/kanal -> t.me/s/kanal),
 *    forum sayfası, Pastebin, Rentry veya GitHub Raw adresini tarar; içindeki get.php M3U linklerini,
 *    Host+User+Pass Xtream hesap bloklarını ve doğrudan .m3u listelerini ayıklar.
 * 2. ?action=check_xtream&host=...&username=...&password=... -> Sunucu canlılık, aktif/maksimum
 *    izleyici (doluluk) ve bitiş tarihi kontrolü yapar.
 * 3. ?action=xtream_categories&host=...&username=...&password=...&kind=vod|series|live ->
 *    Dev M3U dosyasını indirmeden sadece klasör/kategori listesini çeker.
 * 4. ?action=xtream_items&host=...&username=...&password=...&kind=vod|series|live&categoryId=... ->
 *    Seçili klasördeki film, dizi veya canlı kanalları afiş ve dosya uzantısıyla (.mp4/.mkv/.ts) getirir.
 * 5. ?action=xtream_series_info&host=...&username=...&password=...&seriesId=... ->
 *    Seçili dizinin tüm sezon ve bölümlerini oynatma linkleriyle getirir.
 * 6. ?action=fetch_m3u&url=... -> Standart .m3u / .m3u8 listesini güvenli boyut sınırıyla (4.5 MB) çeker.
 */

export const config = {
  maxDuration: 60,
};

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const IPTV_PLAYER_UA = 'IPTVSmartersPro';
const VLC_PROBE_UA = 'VLC/3.0.20 LibVLC/3.0.20';

const MAX_M3U_BYTES = 4500000;

function firstParam(val) {
  if (Array.isArray(val)) return String(val[0] || '').trim();
  return typeof val === 'string' ? val.trim() : '';
}

function isPrivateHostname(hostname) {
  const h = String(hostname || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.startsWith('fe80:') ||
    h.startsWith('fc00:') ||
    h.startsWith('fd00:')
  ) {
    return true;
  }
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }
  return false;
}

function normalizeServerHost(rawHost) {
  let clean = String(rawHost || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (!/^https?:\/\//i.test(clean)) {
    clean = `http://${clean}`;
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (isPrivateHostname(parsed.hostname)) return '';
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '';
  }
}

function normalizeScrapeTargetUrl(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;

  // @kanaladi -> https://t.me/s/kanaladi
  if (/^@[a-zA-Z0-9_]{4,64}$/.test(trimmed)) {
    const handle = trimmed.slice(1);
    return {
      fetchUrl: `https://t.me/s/${handle}`,
      sourceLabel: `@${handle}`,
      sourceKind: 'telegram',
    };
  }

  // telegram.me veya t.me linkleri -> t.me/s/<kanal>
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(withProto);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (isPrivateHostname(parsed.hostname)) return null;

  const hostLower = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (hostLower === 't.me' || hostLower === 'telegram.me') {
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length === 0) return null;
    if (parts[0] === 's' && parts[1]) {
      return {
        fetchUrl: `https://t.me/s/${parts[1]}`,
        sourceLabel: `@${parts[1]}`,
        sourceKind: 'telegram',
      };
    }
    if (!parts[0].startsWith('+') && parts[0] !== 'joinchat') {
      return {
        fetchUrl: `https://t.me/s/${parts[0]}`,
        sourceLabel: `@${parts[0]}`,
        sourceKind: 'telegram',
      };
    }
  }

  // Pastebin normal linkini raw linke cevir
  if (hostLower === 'pastebin.com') {
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length === 1 && parts[0] !== 'raw') {
      return {
        fetchUrl: `https://pastebin.com/raw/${parts[0]}`,
        sourceLabel: `pastebin:${parts[0]}`,
        sourceKind: 'web',
      };
    }
  }

  // Rentry.co / Rentry.org normal linkini raw linke cevir
  if (hostLower === 'rentry.co' || hostLower === 'rentry.org') {
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length === 1) {
      return {
        fetchUrl: `https://${hostLower}/${parts[0]}/raw`,
        sourceLabel: `${hostLower}/${parts[0]}`,
        sourceKind: 'web',
      };
    }
  }

  return {
    fetchUrl: parsed.href,
    sourceLabel: hostLower,
    sourceKind: 'web',
  };
}

function decodeBasicHtmlEntities(input) {
  return String(input || '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x2F;/gi, '/')
    .replace(/&nbsp;/gi, ' ');
}

function htmlToLinePreservedText(rawHtml) {
  const withBreaks = String(rawHtml || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '\n')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote|pre|article|section)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeBasicHtmlEntities(withBreaks);
}

function cleanCredentialToken(raw) {
  return String(raw || '')
    .trim()
    .replace(/^['"`<\[\(]+|['"`>\]\),;]+$/g, '')
    .trim();
}


const DAY_MS = 24 * 60 * 60 * 1000;

function formatShortTrDateNode(tsMs) {
  if (!tsMs || !Number.isFinite(tsMs)) return '';
  try {
    return new Date(tsMs).toLocaleDateString('tr-TR', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    return new Date(tsMs).toISOString().slice(0, 10);
  }
}

// Metin blogunda acikca gecmis bir yila (orn. Exp: 2021 / Bitis: 12.05.2023) ait bitis tarihi varsa atla
function hasExplicitPastExpiryYear(blockText) {
  const curYear = new Date().getUTCFullYear();
  const lines = String(blockText || '').split(/\r?\n/);
  const expKeywordRe = /\b(exp(?:iry|ires|iration|_date)?|bit[iı][sş]|son\s*kullanma|valid\s*until|ge[cç]erlilik)\b/i;

  for (const line of lines) {
    if (!expKeywordRe.test(line)) continue;
    const years = line.match(/\b(202[0-9])\b/g);
    if (!years || years.length === 0) continue;
    const maxYearInLine = Math.max(...years.map((y) => Number.parseInt(y, 10)));
    if (maxYearInLine >= 2020 && maxYearInLine < curYear) {
      return true;
    }
  }
  return false;
}

// Telegram t.me/s/<kanal> HTML sayfasini mesaj bloklarina ayirir, <time datetime="..."> damgasini okur,
// maxAgeDays'den eski (2021-2025 vb.) mesajlari eler ve EN YENI mesajdan EN ESKIYE dogru ters cevirir!
function parseTelegramPublicChannelHtml(rawHtml, sourceLabel, maxAgeDays = 14) {
  const html = String(rawHtml || '');
  const hasMessageWrap =
    html.includes('tgme_widget_message_wrap') || html.includes('tgme_widget_message_text');

  if (!hasMessageWrap) {
    return {
      ok: false,
      autoDisableRecommended: true,
      latestPostAtMs: null,
      freshMessageCount: 0,
      totalMessageCount: 0,
      error:
        'Bu Telegram kanali mevcut degil, gizli gruba donusmus veya web onizlemesi (t.me/s/) kapali.',
      xtreamServers: [],
      m3uPlaylists: [],
    };
  }

  const rawBlocks = html.split(/<div[^>]+class="[^"]*tgme_widget_message_wrap[^"]*"[^>]*>/i);
  const messageBlocks = rawBlocks.length > 1 ? rawBlocks.slice(1) : [html];

  const now = Date.now();
  const cutoffMs = now - Math.max(1, maxAgeDays) * DAY_MS;

  let latestPostAtMs = 0;
  let datedBlockCount = 0;
  const parsedBlocks = [];

  for (const blockHtml of messageBlocks) {
    const timeMatches = Array.from(
      blockHtml.matchAll(/<time[^>]*datetime="([^"]+)"[^>]*>/gi),
    );
    let postTs = 0;
    for (const tm of timeMatches) {
      const parsedTs = Date.parse(tm[1]);
      if (Number.isFinite(parsedTs) && parsedTs > postTs) {
        postTs = parsedTs;
      }
    }
    if (postTs > 0) {
      datedBlockCount += 1;
      if (postTs > latestPostAtMs) {
        latestPostAtMs = postTs;
      }
    }
    parsedBlocks.push({ blockHtml, postTs });
  }

  if (datedBlockCount > 0 && latestPostAtMs < cutoffMs) {
    const lastDateLabel = formatShortTrDateNode(latestPostAtMs);
    return {
      ok: false,
      abandoned: true,
      autoDisableRecommended: true,
      latestPostAtMs,
      freshMessageCount: 0,
      totalMessageCount: parsedBlocks.length,
      error: `Terk edilmis kanal (Son paylasim: ${lastDateLabel} • Son ${maxAgeDays} gunde guncel paylasim yok). Otomatik pasife alindi.`,
      xtreamServers: [],
      m3uPlaylists: [],
    };
  }

  // Yalnizca cutoffMs sonrasi taze mesajlari tut ve EN YENI mesaj (sayfanin en alti) ilk siraya gelecek sekilde TERS CEVIR!
  const freshBlocks = parsedBlocks
    .filter((b) => (b.postTs > 0 ? b.postTs >= cutoffMs : latestPostAtMs >= cutoffMs))
    .reverse();

  const xtreamMap = new Map();
  const m3uMap = new Map();
  const mentionedHandles = new Set();

  for (const fb of freshBlocks) {
    // Mesaj icinde gecen diger @telegram veya t.me/kanal referanslarini kesif havuzu icin topla
    for (const hm of fb.blockHtml.matchAll(/(?:t\.me\/(?:s\/)?|@)([a-zA-Z][a-zA-Z0-9_]{4,31})\b/gi)) {
      const h = hm[1].toLowerCase();
      if (
        h !== 'share' &&
        h !== 'iv' &&
        h !== 'joinchat' &&
        h !== 'addstickers' &&
        h !== 'proxy' &&
        h !== 'socks' &&
        `@${h}` !== sourceLabel.toLowerCase()
      ) {
        mentionedHandles.add(h);
      }
    }

    const plainBlock = htmlToLinePreservedText(fb.blockHtml);
    if (hasExplicitPastExpiryYear(plainBlock)) {
      continue;
    }

    const part = extractAccountsAndPlaylistsFromText(plainBlock, sourceLabel);
    for (const x of part.xtreamServers) {
      const k = `${x.host.toLowerCase()}|${x.username}|${x.password}`;
      if (!xtreamMap.has(k) && xtreamMap.size < 60) {
        xtreamMap.set(k, x);
      }
    }
    for (const m of part.m3uPlaylists) {
      if (!m3uMap.has(m.m3uUrl) && m3uMap.size < 30) {
        m3uMap.set(m.m3uUrl, m);
      }
    }
  }

  return {
    ok: true,
    abandoned: false,
    autoDisableRecommended: false,
    latestPostAtMs: latestPostAtMs > 0 ? latestPostAtMs : null,
    freshMessageCount: freshBlocks.length,
    totalMessageCount: parsedBlocks.length,
    mentionedHandles: Array.from(mentionedHandles).slice(0, 15),
    xtreamServers: Array.from(xtreamMap.values()),
    m3uPlaylists: Array.from(m3uMap.values()),
  };
}

function checkWebPageStaleness(rawText, maxAgeDays = 14) {
  const text = String(rawText || '');
  const curYear = new Date().getUTCFullYear();
  const cutoffMs = Date.now() - Math.max(1, maxAgeDays) * DAY_MS;

  // Blog / makale sayfalarinda JSON-LD veya <time datetime="..."> veya <meta property="article:modified_time"> kontrolu
  const dateAttrMatches = Array.from(
    text.matchAll(
      /(?:datetime|dateModified|datePublished|article:modified_time|article:published_time)["'\s:=]+["'](\d{4}-\d{2}-\d{2}T[^"']+)["']/gi,
    ),
  );

  let newestPageTs = 0;
  for (const m of dateAttrMatches) {
    const ts = Date.parse(m[1]);
    if (Number.isFinite(ts) && ts > newestPageTs && ts <= Date.now() + DAY_MS) {
      newestPageTs = ts;
    }
  }

  if (newestPageTs > 0 && newestPageTs < cutoffMs) {
    return {
      isStale: true,
      latestPostAtMs: newestPageTs,
      reason: `Eski web paylasimi (Son guncelleme: ${formatShortTrDateNode(
        newestPageTs,
      )} • ${maxAgeDays} gunden eski).`,
    };
  }

  // Tarih etiketi olmayan duz metin/paste sayfalarinda: metinde curYear/curYear+1 HIC gecmiyor ama 2020-2025 yillari geciyorsa uyar
  const hasCurrentOrNextYear =
    text.includes(String(curYear)) || text.includes(String(curYear + 1));
  if (!hasCurrentOrNextYear) {
    const oldYearMatch = text.match(/\b(202[0-4])\b/);
    if (oldYearMatch && hasExplicitPastExpiryYear(text)) {
      return {
        isStale: true,
        latestPostAtMs: null,
        reason: `Metin icindeki hesap bitis tarihleri eski yillara (${oldYearMatch[1]}) ait gorunuyor.`,
      };
    }
  }

  return {
    isStale: false,
    latestPostAtMs: newestPageTs > 0 ? newestPageTs : null,
    reason: '',
  };
}

// -------------------------------------------------------------------------
// Canli Guncel Kaynak Kesif Motoru (discover_fresh_sources)
// 1) Son N gunde guncellenen GitHub IPTV M3U depolari
// 2) Bing RSS & DuckDuckGo HTML uzerinden guncel yil filtreli t.me/s/, rentry.co, pastebin.com kesfi
// 3) Kullanicinin mevcut kanallarindaki kardes Telegram kanal referanslari (Snowball)
// Tum adaylar canli indirilip <time datetime> + gercek hesap/M3U icerigi dogrulandiktan sonra doner!
// -------------------------------------------------------------------------
async function discoverFreshGitHubM3uSources(maxAgeDays = 14) {
  const sinceIsoDate = new Date(Date.now() - Math.max(7, maxAgeDays) * DAY_MS)
    .toISOString()
    .slice(0, 10);

  const queries = [
    `iptv m3u pushed:>=${sinceIsoDate}`,
    `turkish iptv m3u pushed:>=${sinceIsoDate}`,
  ];

  const candidateRepos = [];
  const seenRepoNames = new Set();

  await Promise.all(
    queries.map(async (q) => {
      const apiUrl = `https://api.github.com/search/repositories?q=${encodeURIComponent(
        q,
      )}&sort=updated&order=desc&per_page=8`;
      const res = await fetchTextWithLimit(apiUrl, 350000, 5000, USER_AGENT);
      if (!res.ok || !res.text) return;
      try {
        const parsed = JSON.parse(res.text);
        if (!Array.isArray(parsed?.items)) return;
        for (const repo of parsed.items) {
          const fullName = String(repo?.full_name || '').trim();
          const branch = String(repo?.default_branch || 'main').trim();
          const pushedAtMs = Date.parse(String(repo?.pushed_at || '')) || Date.now();
          if (!fullName || seenRepoNames.has(fullName.toLowerCase())) continue;
          seenRepoNames.add(fullName.toLowerCase());
          candidateRepos.push({ fullName, branch, pushedAtMs });
        }
      } catch {
        // Ignore GitHub rate-limit or parse error
      }
    }),
  );

  const verifiedM3uSources = [];
  const topRepos = candidateRepos.slice(0, 8);

  await Promise.all(
    topRepos.map(async (repo) => {
      const treeUrl = `https://api.github.com/repos/${repo.fullName}/git/trees/${encodeURIComponent(
        repo.branch,
      )}`;
      const treeRes = await fetchTextWithLimit(treeUrl, 350000, 4500, USER_AGENT);
      if (!treeRes.ok || !treeRes.text) return;
      try {
        const treeData = JSON.parse(treeRes.text);
        if (!Array.isArray(treeData?.tree)) return;
        const m3uFiles = treeData.tree
          .filter(
            (node) =>
              node?.type === 'blob' &&
              typeof node?.path === 'string' &&
              /\.(m3u|m3u8)$/i.test(node.path) &&
              Number(node?.size ?? 0) > 400 &&
              Number(node?.size ?? 0) < 4500000,
          )
          .sort((a, b) => {
            const aTr = /(?:^|[/_-])(tr|turk|tur|all|playlist|iptv|free)\./i.test(a.path) ? 1 : 0;
            const bTr = /(?:^|[/_-])(tr|turk|tur|all|playlist|iptv|free)\./i.test(b.path) ? 1 : 0;
            return bTr - aTr;
          })
          .slice(0, 2);

        for (const f of m3uFiles) {
          const rawUrl = `https://raw.githubusercontent.com/${repo.fullName}/${repo.branch}/${f.path}`;
          const headCheck = await fetchTextWithLimit(rawUrl, 32000, 3800, IPTV_PLAYER_UA);
          if (
            headCheck.ok &&
            headCheck.text &&
            (headCheck.text.includes('#EXTM3U') || headCheck.text.includes('#EXTINF'))
          ) {
            const streamMatches = headCheck.text.match(/https?:\/\/[^\s"'<>]+/gi) || [];
            if (streamMatches.length >= 3) {
              verifiedM3uSources.push({
                rawTarget: rawUrl,
                label: `GitHub: ${repo.fullName.split('/')[1]}/${f.path}`,
                sourceKind: 'github-m3u',
                latestPostAtMs: repo.pushedAtMs,
                candidateCount: streamMatches.length,
              });
            }
          }
        }
      } catch {
        // Ignore
      }
    }),
  );

  return verifiedM3uSources;
}

function extractCandidateTargetsFromSearchHtml(rawHtmlOrXml) {
  const decoded = decodeBasicHtmlEntities(String(rawHtmlOrXml || '')).replace(
    /%2F/gi,
    '/',
  ).replace(/%3A/gi, ':');

  const telegramHandles = new Set();
  const webTargets = new Set();

  for (const tm of decoded.matchAll(/https?:\/\/t\.me\/(?:s\/)?([a-zA-Z][a-zA-Z0-9_]{4,31})\b/gi)) {
    const h = tm[1].toLowerCase();
    if (!['share', 'iv', 'joinchat', 'addstickers', 'proxy', 'socks', 'telegram'].includes(h)) {
      telegramHandles.add(h);
    }
  }

  for (const rm of decoded.matchAll(/https?:\/\/rentry\.(?:co|org)\/([a-zA-Z0-9_-]{3,40})\b/gi)) {
    const slug = rm[1];
    if (slug.toLowerCase() !== 'raw' && slug.toLowerCase() !== 'new') {
      webTargets.add(`https://rentry.co/${slug}`);
    }
  }

  for (const pm of decoded.matchAll(/https?:\/\/pastebin\.com\/(?:raw\/)?([a-zA-Z0-9]{6,14})\b/gi)) {
    const pid = pm[1];
    if (!['archive', 'languages', 'faq', 'tools', 'login', 'signup', 'doc_api'].includes(pid.toLowerCase())) {
      webTargets.add(`https://pastebin.com/raw/${pid}`);
    }
  }

  return {
    telegramHandles: Array.from(telegramHandles),
    webTargets: Array.from(webTargets),
  };
}

async function discoverWebIndexedTargets(seedHandles = []) {
  const curYear = new Date().getUTCFullYear();
  const nextYear = curYear + 1;

  const searchUrls = [
    `https://www.bing.com/search?q=${encodeURIComponent(
      `site:t.me/s/ "get.php?username=" "${nextYear}"`,
    )}&format=rss`,
    `https://www.bing.com/search?q=${encodeURIComponent(
      `site:t.me/s/ "m3u_plus" "${curYear}"`,
    )}&format=rss`,
    `https://www.bing.com/search?q=${encodeURIComponent(
      `site:rentry.co "get.php?username="`,
    )}&format=rss`,
    `https://html.duckduckgo.com/html/?q=${encodeURIComponent(
      `site:t.me/s/ "get.php?username=" "${nextYear}"`,
    )}&df=m`,
    `https://html.duckduckgo.com/html/?q=${encodeURIComponent(
      `site:rentry.co "get.php?username=" "m3u_plus"`,
    )}&df=m`,
  ];

  const allHandles = new Set(
    seedHandles
      .map((s) => s.replace(/^@/, '').trim().toLowerCase())
      .filter((s) => /^[a-z][a-z0-9_]{4,31}$/.test(s)),
  );
  const allWebTargets = new Set();

  await Promise.all(
    searchUrls.map(async (sUrl) => {
      const res = await fetchTextWithLimit(sUrl, 450000, 5000, USER_AGENT);
      if (!res.ok || !res.text) return;
      const found = extractCandidateTargetsFromSearchHtml(res.text);
      found.telegramHandles.forEach((h) => allHandles.add(h));
      found.webTargets.forEach((w) => allWebTargets.add(w));
    }),
  );

  return {
    telegramHandles: Array.from(allHandles).slice(0, 18),
    webTargets: Array.from(allWebTargets).slice(0, 10),
  };
}

function extractAccountsAndPlaylistsFromText(rawContent, sourceLabel = '') {
  const plainText = rawContent.includes('<') ? htmlToLinePreservedText(rawContent) : decodeBasicHtmlEntities(rawContent);

  const xtreamMap = new Map();
  const m3uMap = new Map();

  const addXtream = (rawHost, rawUser, rawPass) => {
    const host = normalizeServerHost(rawHost);
    const username = cleanCredentialToken(rawUser);
    const password = cleanCredentialToken(rawPass);
    if (!host || !username || !password) return;
    if (username.length > 90 || password.length > 90) return;
    if (/\s/.test(username) || /\s/.test(password)) return;

    const key = `${host.toLowerCase()}|${username}|${password}`;
    if (!xtreamMap.has(key)) {
      let hostTitle = host.replace(/^https?:\/\//i, '');
      xtreamMap.set(key, {
        kind: 'xtream',
        name: sourceLabel ? `${hostTitle} (${sourceLabel})` : hostTitle,
        host,
        username,
        password,
        sourceLabel,
      });
    }
  };

  const addRawM3u = (rawUrl) => {
    const cleaned = cleanCredentialToken(rawUrl);
    if (!/^https?:\/\//i.test(cleaned)) return;
    try {
      const parsed = new URL(cleaned);
      if (isPrivateHostname(parsed.hostname)) return;
      const lowerPath = parsed.pathname.toLowerCase();

      // Eger get.php?username=...&password=... ise Xtream olarak kaydet (cok daha hizli klasor gezgini saglar!)
      const uParam = parsed.searchParams.get('username') || parsed.searchParams.get('user');
      const pParam = parsed.searchParams.get('password') || parsed.searchParams.get('pass');
      if (uParam && pParam && (lowerPath.includes('get.php') || lowerPath.includes('plus.php'))) {
        addXtream(`${parsed.protocol}//${parsed.host}`, uParam, pParam);
        return;
      }

      // Tekil canli yayin segmenti veya sosyal medya linki degil, gercek .m3u / playlist linki mi?
      const hLower = parsed.hostname.toLowerCase();
      if (
        hLower.includes('t.me') ||
        hLower.includes('telegram.') ||
        hLower.includes('youtube.com') ||
        hLower.includes('google.com')
      ) {
        return;
      }

      const key = parsed.href;
      if (!m3uMap.has(key)) {
        const fileGuess =
          parsed.pathname.split('/').filter(Boolean).pop()?.slice(0, 28) || 'liste.m3u';
        m3uMap.set(key, {
          kind: 'm3u',
          name: `${parsed.hostname} • ${fileGuess}`,
          m3uUrl: parsed.href,
          sourceLabel,
        });
      }
    } catch {
      // Ignore malformed URLs
    }
  };

  // 1. Metin icindeki tum http(s):// linklerini tara (get.php ve .m3u / raw listeler)
  const urlMatches = plainText.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  for (const rawUrl of urlMatches) {
    const cleanUrl = cleanCredentialToken(rawUrl);
    if (/get\.php\?[^#\s]*username=/i.test(cleanUrl)) {
      addRawM3u(cleanUrl);
    } else if (
      /\.(m3u|m3u8)($|\?)/i.test(cleanUrl) ||
      /pastebin\.com\/raw\//i.test(cleanUrl) ||
      /rentry\.(co|org)\/[^/]+\/raw/i.test(cleanUrl) ||
      /raw\.githubusercontent\.com\/[^\s]+\.(m3u|m3u8|txt)/i.test(cleanUrl) ||
      /[?&](type|output)=m3u/i.test(cleanUrl)
    ) {
      // Tekil HLS yayin parcalarini (index.m3u8, master.m3u8, mono.m3u8) toplu M3U listesi sanmamak icin filtrele
      if (!/\/(index|master|chunklist|mono|playlist|live|hls)\.(m3u8)(\?|$)/i.test(cleanUrl)) {
        addRawM3u(cleanUrl);
      }
    }
  }

  // 2. Satir bazli Host/Panel + User/Kullanici + Pass/Sifre blok avcisi (Telegram & Forum paylasim formati)
  const lines = plainText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let currentHost = '';
  let currentUser = '';
  let currentPass = '';
  let linesSinceHost = 0;

  const hostLineRe =
    /(?:^|\b)(?:host|panel|server|sunucu|url|adres|portal|dns|xtream)\s*[:=➤►\-]+\s*(https?:\/\/[^\s"'<>]+|[a-zA-Z0-9.-]+:\d{2,5})/i;
  const bareServerUrlRe = /^(https?:\/\/[a-zA-Z0-9.-]+(?::\d{2,5})?)\/?$/;
  const userLineRe =
    /(?:^|\b)(?:user(?:name)?|kullan[ıi]c[ıi](?:\s*ad[ıi])?|login|hesap|usr|id)\s*[:=➤►\-]+\s*([^\s"'<>:;]+)/i;
  const passLineRe =
    /(?:^|\b)(?:pass(?:word)?|[şs]ifre|parola|pwd|key)\s*[:=➤►\-]+\s*([^\s"'<>:;]+)/i;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    // Tek satirda "http://sunucu:8080 user: xxx pass: yyy" formati
    const inlineHostM = line.match(/https?:\/\/[a-zA-Z0-9.-]+(?::\d{2,5})?/i);
    const uMatch = line.match(userLineRe);
    const pMatch = line.match(passLineRe);

    if (inlineHostM && uMatch && pMatch) {
      addXtream(inlineHostM[0], uMatch[1], pMatch[1]);
      currentUser = '';
      currentPass = '';
      continue;
    }

    const hMatch = line.match(hostLineRe) || line.match(bareServerUrlRe);
    if (hMatch && hMatch[1] && !/get\.php/i.test(line)) {
      const candidateHost = normalizeServerHost(hMatch[1]);
      if (candidateHost) {
        currentHost = candidateHost;
        currentUser = '';
        currentPass = '';
        linesSinceHost = 0;
        if (!uMatch && !pMatch) continue;
      }
    }

    if (currentHost) {
      linesSinceHost += 1;
      if (linesSinceHost > 12) {
        currentHost = '';
        currentUser = '';
        currentPass = '';
        continue;
      }
      if (uMatch && uMatch[1]) {
        currentUser = uMatch[1];
      }
      if (pMatch && pMatch[1]) {
        currentPass = pMatch[1];
      }
      if (currentHost && currentUser && currentPass) {
        addXtream(currentHost, currentUser, currentPass);
        // Ayni host altinda birden fazla user/pass paylasilmissa host'u koru, user/pass sifirla
        currentUser = '';
        currentPass = '';
        linesSinceHost = 0;
      }
    }
  }

  return {
    xtreamServers: Array.from(xtreamMap.values()).slice(0, 60),
    m3uPlaylists: Array.from(m3uMap.values()).slice(0, 30),
  };
}

async function fetchTextWithLimit(targetUrl, maxBytes = MAX_M3U_BYTES, timeoutMs = 8000, ua = USER_AGENT) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        Accept: 'text/html,application/xhtml+xml,text/plain,audio/x-mpegurl,*/*',
        'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
        'User-Agent': ua,
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      return { ok: false, status: res.status, text: '', truncated: false };
    }

    if (!res.body || typeof res.body.getReader !== 'function') {
      const txt = await res.text();
      return {
        ok: true,
        status: 200,
        text: txt.slice(0, maxBytes),
        truncated: txt.length > maxBytes,
      };
    }

    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    let truncated = false;

    try {
      while (total < maxBytes) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        const remaining = maxBytes - total;
        if (value.byteLength > remaining) {
          chunks.push(Buffer.from(value.buffer, value.byteOffset, remaining));
          total += remaining;
          truncated = true;
          break;
        }
        chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
        total += value.byteLength;
      }
    } finally {
      try {
        await reader.cancel();
      } catch {
        // Ignore
      }
    }

    const text = Buffer.concat(chunks, total).toString('utf-8');
    return { ok: true, status: 200, text, truncated };
  } catch (err) {
    return {
      ok: false,
      status: 504,
      text: '',
      truncated: false,
      error: err instanceof Error ? err.message : 'Baglanti zaman asimi',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchXtreamJson(host, username, password, extraParams = '', timeoutMs = 6500) {
  const cleanHost = normalizeServerHost(host);
  if (!cleanHost || !username || !password) {
    return { ok: false, status: 400, data: null, error: 'Gecersiz Xtream sunucu bilgisi.' };
  }

  const endpoint = `${cleanHost}/player_api.php?username=${encodeURIComponent(
    username,
  )}&password=${encodeURIComponent(password)}${extraParams ? `&${extraParams}` : ''}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        Accept: 'application/json, text/plain, */*',
        'User-Agent': IPTV_PLAYER_UA,
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      return { ok: false, status: res.status, data: null, error: `HTTP ${res.status}` };
    }

    const data = await res.json();
    return { ok: true, status: 200, data, cleanHost };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      data: null,
      error: err instanceof Error ? err.message : 'Xtream sunucusu yanit vermedi',
    };
  } finally {
    clearTimeout(timer);
  }
}


function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// YALNIZCA arka plan yayin testi aday seciminde sahte baslik/ayrac satirlarini atlamak icin kullanilir.
// Katalog listesinde (xtream_items / fetch_m3u) sahte ayraclar kullanici istegiyle %100 GORUNUR kalir!
function isFakeSeparatorOrBannerTitle(rawName) {
  const s = String(rawName || '').trim();
  if (!s) return true;
  if (/[#*=_~•|]{3,}|-{4,}/.test(s)) return true;
  if (
    /^\s*(?:[-=*#~•|➤►★☆]+|\[\[|\(\(|<<)/.test(s) &&
    /(?:[-=*#~•|◄★☆]+|\]\]|\)\)|>>)\s*$/.test(s)
  ) {
    return true;
  }
  if (
    /\b(B[İI]LG[İI]LEND[İI]RME|DUYURU|INFO\s*CHANNEL|ACCOUNT\s*EXPIR|SUBSCRIPTION\s*EXPIR|PANEL\s*INFO)\b/i.test(
      s,
    )
  ) {
    return true;
  }
  const alphaNum = s.replace(/[^a-zA-Z0-9\u00C0-\u024F\u0400-\u04FF\u0600-\u06FF]/g, '');
  return alphaNum.length < 2;
}

function isInfoBannerCategoryName(rawCatName) {
  const s = String(rawCatName || '').trim();
  if (!s) return false;
  return /^\s*[-=*#•|]*\s*(INFO|INFORMATION|DUYURU|B[İI]LG[İI]|WELCOME|EXPIR)\b/i.test(s);
}

// Dil veya kategori ayrimi yapmaksizin (yabanci, adult, spor, ulusal fark etmez)
// listenin %10, %30, %50, %70, %90 noktalarindan daginik aday secer.
function pickDispersedItems(list, maxCount = 5) {
  if (!Array.isArray(list) || list.length === 0) return [];
  if (list.length <= maxCount) return [...list];

  const picked = [];
  const usedIndices = new Set();
  for (let k = 0; k < maxCount; k += 1) {
    const idx = Math.min(
      list.length - 1,
      Math.floor(((k + 0.5) * list.length) / maxCount),
    );
    if (!usedIndices.has(idx)) {
      usedIndices.add(idx);
      picked.push(list[idx]);
    }
  }
  return picked;
}

function hasValidVideoMediaSignature(buf, isLiveStream = false) {
  if (!buf || buf.length < 188) return false;

  // HTML / JSON / metin hata yanitlarini reddet
  const headAscii = buf
    .subarray(0, Math.min(96, buf.length))
    .toString('utf-8')
    .trimStart()
    .toLowerCase();
  if (
    headAscii.startsWith('<!doctype') ||
    headAscii.startsWith('<html') ||
    headAscii.startsWith('<head') ||
    headAscii.startsWith('<body') ||
    headAscii.startsWith('{"') ||
    headAscii.startsWith('error') ||
    headAscii.startsWith('access denied') ||
    headAscii.startsWith('forbidden') ||
    headAscii.startsWith('unauthorized')
  ) {
    return false;
  }

  // 1. MPEG-TS senkron bayti (0x47 her 188 baytta bir)
  const scanLimit = Math.min(buf.length - 188, 376);
  for (let i = 0; i < scanLimit; i += 1) {
    if (buf[i] === 0x47 && buf[i + 188] === 0x47) {
      return true;
    }
  }

  // 2. MP4 / MOV / fMP4 ('ftyp', 'moov', 'moof', 'mdat', 'free', 'wide', 'styp')
  if (buf.length >= 12) {
    const boxType = buf.subarray(4, 8).toString('ascii');
    if (
      boxType === 'ftyp' ||
      boxType === 'moov' ||
      boxType === 'moof' ||
      boxType === 'mdat' ||
      boxType === 'styp' ||
      boxType === 'free' ||
      boxType === 'wide'
    ) {
      return true;
    }
  }

  // 3. MKV / WebM (EBML 0x1A 0x45 0xDF 0xA3)
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return true;
  }

  // 4. AVI ('RIFF') veya FLV ('FLV') veya MPEG-PS (0x00 0x00 0x01 0xBA)
  if (
    buf.length >= 4 &&
    ((buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) ||
      (buf[0] === 0x46 && buf[1] === 0x4c && buf[2] === 0x56) ||
      (buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0xba))
  ) {
    return true;
  }

  // Canli TS/fMP4 veya buyuk VOD ikili akisinda en az 512 bayt ikili (null/yuksek bit) veri geldiyse kabul et
  if (buf.length >= (isLiveStream ? 564 : 512)) {
    let binaryByteCount = 0;
    const checkLen = Math.min(buf.length, 512);
    for (let i = 0; i < checkLen; i += 1) {
      const b = buf[i];
      if (b === 0 || b > 127) binaryByteCount += 1;
    }
    if (binaryByteCount >= 24) {
      return true;
    }
  }

  return false;
}

async function fetchInitialStreamBytes(targetUrl, timeoutMs = 2200, useRange = true) {
  const tryOnce = async (ua) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let curUrl = targetUrl;

    try {
      for (let hop = 0; hop < 4; hop += 1) {
        let parsed;
        try {
          parsed = new URL(curUrl);
        } catch {
          return { ok: false, status: 400 };
        }
        if (isPrivateHostname(parsed.hostname)) {
          return { ok: false, status: 403 };
        }

        const headers = {
          Accept: '*/*',
          'User-Agent': ua,
        };
        if (useRange) {
          headers.Range = 'bytes=0-16383';
        }

        const res = await fetch(curUrl, {
          method: 'GET',
          redirect: 'manual',
          headers,
          signal: controller.signal,
        });

        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
          const nextUrl = new URL(res.headers.get('location').trim(), curUrl).href;
          if (nextUrl && nextUrl !== curUrl) {
            curUrl = nextUrl;
            continue;
          }
        }

        if (!res.ok && res.status !== 206) {
          return { ok: false, status: res.status };
        }

        const cType = String(res.headers.get('content-type') || '').toLowerCase();
        if (cType.includes('text/html') || cType.includes('application/json')) {
          return { ok: false, status: 403 };
        }

        if (!res.body || typeof res.body.getReader !== 'function') {
          const ab = await res.arrayBuffer();
          return {
            ok: true,
            status: res.status,
            finalUrl: curUrl,
            contentType: cType,
            buf: Buffer.from(ab.slice(0, 4096)),
          };
        }

        const reader = res.body.getReader();
        const chunks = [];
        let total = 0;
        try {
          while (total < 4096) {
            const { done, value } = await reader.read();
            if (done || !value) break;
            const take = Math.min(value.byteLength, 4096 - total);
            chunks.push(Buffer.from(value.buffer, value.byteOffset, take));
            total += take;
            if (total >= 1504) break;
          }
        } finally {
          try {
            await reader.cancel();
          } catch {
            // Ignore
          }
          controller.abort();
        }

        return {
          ok: true,
          status: res.status,
          finalUrl: curUrl,
          contentType: cType,
          buf: Buffer.concat(chunks, total),
        };
      }
      return { ok: false, status: 508 };
    } catch {
      return { ok: false, status: 504 };
    } finally {
      clearTimeout(timer);
    }
  };

  const first = await tryOnce(USER_AGENT);
  if (first.ok) return first;
  if (first.status === 401 || first.status === 403 || first.status === 405) {
    return tryOnce(VLC_PROBE_UA);
  }
  return first;
}

function pickFirstNonCommentUriFromM3u8(m3u8Text, baseUrl) {
  const lines = String(m3u8Text || '').split(/\r?\n/);
  let isMasterVariant = false;
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].trim();
    if (!t) continue;
    if (t.startsWith('#EXT-X-STREAM-INF')) {
      isMasterVariant = true;
      continue;
    }
    if (t.startsWith('#')) continue;
    try {
      return { uri: new URL(t, baseUrl).href, isMasterVariant };
    } catch {
      return null;
    }
  }
  return null;
}

async function verifyLiveCandidatePlayable(candidate, timeoutMs = 2300) {
  // 1. Varsa dogrudan MPEG-TS (.ts) adresini dene (tek-soket, en hizli dogrulama)
  if (candidate.tsUrl) {
    const tsAttempt = await fetchInitialStreamBytes(candidate.tsUrl, timeoutMs, false);
    if (tsAttempt.ok && tsAttempt.buf && tsAttempt.buf.length > 0) {
      const asText = tsAttempt.buf.subarray(0, 64).toString('utf-8').trimStart();
      if (asText.startsWith('#EXTM3U')) {
        const fullTxt = tsAttempt.buf.toString('utf-8');
        const nextPick = pickFirstNonCommentUriFromM3u8(fullTxt, tsAttempt.finalUrl);
        if (nextPick?.uri) {
          const segRes = await fetchInitialStreamBytes(nextPick.uri, 1800, true);
          if (segRes.ok && hasValidVideoMediaSignature(segRes.buf, true)) return true;
        }
      } else if (hasValidVideoMediaSignature(tsAttempt.buf, true)) {
        return true;
      }
    }
  }

  // 2. HLS (.m3u8) adresini ve icindeki ilk gercek medya parcasini dogrula
  if (candidate.m3u8Url) {
    const plRes = await fetchTextWithLimit(candidate.m3u8Url, 96000, timeoutMs, USER_AGENT);
    const effectivePl =
      plRes.ok && plRes.text.includes('#EXTM3U')
        ? plRes
        : await fetchTextWithLimit(candidate.m3u8Url, 96000, 1800, VLC_PROBE_UA);

    if (effectivePl.ok && effectivePl.text.includes('#EXTM3U')) {
      let firstPick = pickFirstNonCommentUriFromM3u8(effectivePl.text, candidate.m3u8Url);
      if (firstPick?.uri && firstPick.isMasterVariant) {
        const subPl = await fetchTextWithLimit(firstPick.uri, 96000, 1800, USER_AGENT);
        if (subPl.ok && subPl.text.includes('#EXTM3U')) {
          firstPick = pickFirstNonCommentUriFromM3u8(subPl.text, firstPick.uri);
        }
      }
      if (firstPick?.uri) {
        const segRes = await fetchInitialStreamBytes(firstPick.uri, 1900, true);
        if (segRes.ok && hasValidVideoMediaSignature(segRes.buf, true)) {
          return true;
        }
      }
    }
  }

  return false;
}

async function verifyVodCandidatePlayable(candidate, timeoutMs = 2300) {
  if (!candidate.vodUrl) return false;
  const vodRes = await fetchInitialStreamBytes(candidate.vodUrl, timeoutMs, true);
  if (!vodRes.ok || !vodRes.buf) return false;
  return hasValidVideoMediaSignature(vodRes.buf, false);
}

async function runSequentialMultiCandidateProbe(liveCandidates, vodCandidates, totalBudgetMs = 9200) {
  const deadline = Date.now() + totalBudgetMs;

  let liveTestedCount = 0;
  let liveWorks = liveCandidates.length > 0 ? false : null;
  let workingLiveSample = '';

  for (let i = 0; i < liveCandidates.length; i += 1) {
    if (Date.now() > deadline - 1000) break;
    const cand = liveCandidates[i];
    liveTestedCount += 1;
    const ok = await verifyLiveCandidatePlayable(cand, 2100);
    if (ok) {
      liveWorks = true;
      workingLiveSample = cand.name || '';
      await sleepMs(65);
      break;
    }
    await sleepMs(65);
  }

  let vodTestedCount = 0;
  let vodWorks = vodCandidates.length > 0 ? false : null;
  let workingVodSample = '';

  for (let i = 0; i < vodCandidates.length; i += 1) {
    if (Date.now() > deadline - 700) break;
    const cand = vodCandidates[i];
    vodTestedCount += 1;
    const ok = await verifyVodCandidatePlayable(cand, 2100);
    if (ok) {
      vodWorks = true;
      workingVodSample = cand.name || '';
      await sleepMs(65);
      break;
    }
    await sleepMs(65);
  }

  return {
    streamProbed: liveTestedCount + vodTestedCount > 0,
    liveWorks,
    vodWorks,
    liveTestedCount,
    vodTestedCount,
    workingSampleName: workingLiveSample || workingVodSample || '',
  };
}

async function collectXtreamDispersedProbeCandidates(cleanHost, username, password) {
  const [liveCatsRes, vodCatsRes] = await Promise.all([
    fetchXtreamJson(cleanHost, username, password, 'action=get_live_categories', 3400),
    fetchXtreamJson(cleanHost, username, password, 'action=get_vod_categories', 3400),
  ]);

  const liveCats = Array.isArray(liveCatsRes.data)
    ? liveCatsRes.data.filter(
        (c) => c?.category_id && !isInfoBannerCategoryName(c?.category_name),
      )
    : [];
  const vodCats = Array.isArray(vodCatsRes.data)
    ? vodCatsRes.data.filter(
        (c) => c?.category_id && !isInfoBannerCategoryName(c?.category_name),
      )
    : [];

  const pickedLiveCats = pickDispersedItems(liveCats, 5);
  const pickedVodCats = pickDispersedItems(vodCats, 5);

  const [liveLists, vodLists] = await Promise.all([
    Promise.all(
      pickedLiveCats.map((cat) =>
        fetchXtreamJson(
          cleanHost,
          username,
          password,
          `action=get_live_streams&category_id=${encodeURIComponent(String(cat.category_id))}`,
          3200,
        ),
      ),
    ),
    Promise.all(
      pickedVodCats.map((cat) =>
        fetchXtreamJson(
          cleanHost,
          username,
          password,
          `action=get_vod_streams&category_id=${encodeURIComponent(String(cat.category_id))}`,
          3200,
        ),
      ),
    ),
  ]);

  const liveCandidates = [];
  const seenLiveIds = new Set();

  // Her daginik kategorinin ortasindan sahte ayrac olmayan gercek yayin sec (dil/ulke/adult ayrimi yok!)
  const validLivePools = liveLists
    .map((r) =>
      Array.isArray(r.data)
        ? r.data.filter((s) => s?.stream_id && !isFakeSeparatorOrBannerTitle(s?.name))
        : [],
    )
    .filter((arr) => arr.length > 0);

  for (const pool of validLivePools) {
    const mid = pool[Math.floor(pool.length * 0.5)];
    const sid = String(mid.stream_id).trim();
    if (sid && !seenLiveIds.has(sid)) {
      seenLiveIds.add(sid);
      liveCandidates.push({
        name: String(mid.name || 'Canli').trim(),
        tsUrl: `${cleanHost}/live/${encodeURIComponent(username)}/${encodeURIComponent(
          password,
        )}/${sid}.ts`,
        m3u8Url: `${cleanHost}/live/${encodeURIComponent(username)}/${encodeURIComponent(
          password,
        )}/${sid}.m3u8`,
      });
    }
    if (liveCandidates.length >= 5) break;
  }

  // Kategori sayisi 5'ten azsa mevcut havuzlarin farkli noktalarindan 5'e tamamla
  if (liveCandidates.length < 5 && validLivePools.length > 0) {
    const flatLive = validLivePools.flat();
    for (const extra of pickDispersedItems(flatLive, 8)) {
      if (liveCandidates.length >= 5) break;
      const sid = String(extra.stream_id).trim();
      if (sid && !seenLiveIds.has(sid)) {
        seenLiveIds.add(sid);
        liveCandidates.push({
          name: String(extra.name || 'Canli').trim(),
          tsUrl: `${cleanHost}/live/${encodeURIComponent(username)}/${encodeURIComponent(
            password,
          )}/${sid}.ts`,
          m3u8Url: `${cleanHost}/live/${encodeURIComponent(username)}/${encodeURIComponent(
            password,
          )}/${sid}.m3u8`,
        });
      }
    }
  }

  const vodCandidates = [];
  const seenVodIds = new Set();

  const validVodPools = vodLists
    .map((r) =>
      Array.isArray(r.data)
        ? r.data.filter(
            (s) => s?.stream_id && !isFakeSeparatorOrBannerTitle(s?.name || s?.title),
          )
        : [],
    )
    .filter((arr) => arr.length > 0);

  const pushVodItem = (rawVod) => {
    const sid = String(rawVod.stream_id).trim();
    if (!sid || seenVodIds.has(sid)) return;
    seenVodIds.add(sid);
    const ext =
      String(rawVod.container_extension || 'mp4')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '') || 'mp4';
    vodCandidates.push({
      name: String(rawVod.name || rawVod.title || 'VOD').trim(),
      vodUrl: `${cleanHost}/movie/${encodeURIComponent(username)}/${encodeURIComponent(
        password,
      )}/${sid}.${ext}`,
    });
  };

  for (const pool of validVodPools) {
    pushVodItem(pool[Math.floor(pool.length * 0.5)]);
    if (vodCandidates.length >= 5) break;
  }

  if (vodCandidates.length < 5 && validVodPools.length > 0) {
    const flatVod = validVodPools.flat();
    for (const extra of pickDispersedItems(flatVod, 8)) {
      if (vodCandidates.length >= 5) break;
      pushVodItem(extra);
    }
  }

  return { liveCandidates, vodCandidates };
}


// Kisa sureli (2.5 dk, en fazla 6 sunucu) katalog arama onbellegi:
// Kullanici arka arkaya "LOTR", "Bein", "Fenerbahce" arattiginda ayni sunucuyu tekrar indirmeden milisaniyede yanitlar!
const xtreamCatalogSearchCache = new Map();
const XTREAM_SEARCH_CACHE_TTL_MS = 150 * 1000;

function foldTrSearchTextNode(input) {
  return String(input || '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const SEARCH_ALIAS_GROUPS_NODE = [
  {
    shortTokens: ['lotr'],
    phrases: ['yuzuklerin efendisi', 'lord of the rings'],
  },
  {
    shortTokens: [],
    phrases: ['hobbit'],
  },
  {
    shortTokens: ['got'],
    phrases: ['game of thrones', 'taht oyunlari'],
  },
  {
    shortTokens: ['hotd'],
    phrases: ['house of the dragon'],
  },
  {
    shortTokens: ['hp'],
    phrases: ['harry potter'],
  },
  {
    shortTokens: ['sw'],
    phrases: ['star wars', 'yildiz savaslari'],
  },
  {
    shortTokens: ['potc'],
    phrases: ['pirates of the caribbean', 'karayip korsanlari'],
  },
  {
    shortTokens: ['ff'],
    phrases: ['fast and furious', 'fast furious', 'hizli ve ofkeli'],
  },
  {
    shortTokens: ['mi'],
    phrases: ['mission impossible', 'gorevimiz tehlike'],
  },
  {
    shortTokens: ['bjk'],
    phrases: ['besiktas'],
  },
  {
    shortTokens: ['gs'],
    phrases: ['galatasaray'],
  },
  {
    shortTokens: ['fb'],
    phrases: ['fenerbahce'],
  },
  {
    shortTokens: ['ucl'],
    phrases: ['champions league', 'sampiyonlar ligi'],
  },
];

function buildSmartSearchClausesNode(rawQuery) {
  const folded = foldTrSearchTextNode(rawQuery);
  if (!folded) return [];
  const queryTokens = folded.split(/\s+/).filter(Boolean);

  // 1. Tam ifade eslesmesi varsa tum es anlamlilari ekle
  for (const grp of SEARCH_ALIAS_GROUPS_NODE) {
    const allForms = [...grp.shortTokens, ...grp.phrases];
    if (allForms.includes(folded)) {
      const clauses = [];
      for (const st of grp.shortTokens) {
        clauses.push({ exactTokens: [st], subTokens: [] });
      }
      for (const ph of grp.phrases) {
        clauses.push({ exactTokens: [], subTokens: ph.split(/\s+/).filter(Boolean) });
      }
      return clauses;
    }
  }

  // 2. Cok kelimeli sorguda bir kisaltma geciyorsa (orn: "lotr 2", "lotr 4k", "bjk mac")
  for (let i = 0; i < queryTokens.length; i += 1) {
    const tok = queryTokens[i];
    for (const grp of SEARCH_ALIAS_GROUPS_NODE) {
      if (grp.shortTokens.includes(tok)) {
        const restTokens = queryTokens.filter((_, idx) => idx !== i);
        const clauses = [
          { exactTokens: [tok], subTokens: restTokens },
        ];
        for (const ph of grp.phrases) {
          clauses.push({
            exactTokens: [],
            subTokens: [...ph.split(/\s+/).filter(Boolean), ...restTokens],
          });
        }
        return clauses;
      }
    }
  }

  return [{ exactTokens: [], subTokens: queryTokens }];
}

function scoreSmartSearchMatchNode(rawTitle, rawCategory, clauses, foldedQuery) {
  const foldedTitle = foldTrSearchTextNode(rawTitle);
  if (!foldedTitle) return 0;
  const foldedCat = foldTrSearchTextNode(rawCategory);
  const combined = foldedCat ? `${foldedTitle} ${foldedCat}` : foldedTitle;
  const titleWords = foldedTitle.split(/\s+/).filter(Boolean);
  const combinedWords = combined.split(/\s+/).filter(Boolean);

  let matched = false;
  let matchedInTitleOnly = false;

  for (const clause of clauses) {
    const exactOkInTitle = clause.exactTokens.every((et) => titleWords.includes(et));
    const exactOkInCombined =
      exactOkInTitle || clause.exactTokens.every((et) => combinedWords.includes(et));
    if (!exactOkInCombined) continue;

    const subOkInTitle = clause.subTokens.every((st) => foldedTitle.includes(st));
    const subOkInCombined =
      subOkInTitle || clause.subTokens.every((st) => combined.includes(st));

    if (subOkInCombined) {
      matched = true;
      if (exactOkInTitle && subOkInTitle) {
        matchedInTitleOnly = true;
        break;
      }
    }
  }

  if (!matched) return 0;

  let score = matchedInTitleOnly ? 100 : 55;
  if (foldedTitle === foldedQuery) score += 120;
  else if (foldedTitle.startsWith(foldedQuery)) score += 70;
  else if (titleWords.includes(foldedQuery)) score += 45;

  if (/(\b4k\b|\buhd\b|\b2160p\b)/i.test(rawTitle)) score += 12;
  else if (/(\bfhd\b|\b1080p\b|\b50\s*fps\b)/i.test(rawTitle)) score += 8;
  else if (/(\bhd\b|\b720p\b)/i.test(rawTitle)) score += 4;

  return score;
}

const TR_CATEGORY_DETECT_RE =
  /(?:\bTR\b|TR[:|\-_/\]•]|[\[(|]TR[\])|]|TÜRK|TURK|DUBLAJ|ALTYAZI|YERL[İI]|ULUSAL|YE[ŞS][İI]L[ÇC]AM|S[İI]NEMA\s*TV|BEIN\s*(?:TR|T[ÜU]RK|HABER|[İI]Z|GURME)|EXXEN|TAB[İI][İI]|GA[İI]N|BLU\s*TV|\bTOD\b|T[İI]V[İI]BU|D-?SMART|KABLO\s*TV|S\s*SPORT)/i;

const TR_TITLE_DETECT_RE =
  /(?:\bTR\b|TR[:|\-_/\]•]|[\[(|]TR[\])|]|TÜRK|TURK|DUBLAJ|ALTYAZI|YERL[İI]|ULUSAL|YE[ŞS][İI]L[ÇC]AM|[ğĞşŞıİ]|Y[ÜU]Z[ÜU]KLER[İI]N\s*EFEND[İI]S[İI]|\bTRT\b|\bATV\b|KANAL\s*D|SHOW\s*TV|STAR\s*TV|NOW\s*TV|\bTV\s*8\b|KANAL\s*7|BEYAZ\s*TV|TEVE\s*2|HABERT[ÜU]RK|CNN\s*T[ÜU]RK|\bNTV\b|A\s*HABER|HALK\s*TV|S[ÖO]ZC[ÜU]|TELE\s*1|\bKRT\b|BEIN\s*(?:SPORTS\s*)?(?:TR|T[ÜU]RK|HABER|[İI]Z|GURME)|S\s*SPORT|T[İI]V[İI]BU|TAB[İI][İI]|EXXEN|GA[İI]N|BLU\s*TV|\bTOD\b|D-?SMART)/i;

function isTurkishStreamOrCategoryNode(rawTitle, rawCategory) {
  return TR_TITLE_DETECT_RE.test(String(rawTitle || '')) || TR_CATEGORY_DETECT_RE.test(String(rawCategory || ''));
}

async function getOrFetchXtreamKindBundle(cleanHost, username, password, kind) {
  const cacheKey = `${cleanHost}|${username}|${password}|${kind}`;
  const now = Date.now();
  const cached = xtreamCatalogSearchCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached;
  }

  const catAction =
    kind === 'series'
      ? 'get_series_categories'
      : kind === 'live'
      ? 'get_live_categories'
      : 'get_vod_categories';
  const streamAction =
    kind === 'series'
      ? 'get_series'
      : kind === 'live'
      ? 'get_live_streams'
      : 'get_vod_streams';

  const [catsRes, streamsRes] = await Promise.all([
    fetchXtreamJson(cleanHost, username, password, `action=${catAction}`, 5500),
    fetchXtreamJson(cleanHost, username, password, `action=${streamAction}`, 8200),
  ]);

  const catMap = new Map();
  if (catsRes.ok && Array.isArray(catsRes.data)) {
    for (const c of catsRes.data) {
      const cid = String(c?.category_id ?? '').trim();
      const cname = String(c?.category_name ?? '').trim();
      if (cid && cname) catMap.set(cid, cname);
    }
  }

  const list = streamsRes.ok && Array.isArray(streamsRes.data) ? streamsRes.data : [];
  const entry = {
    catMap,
    list,
    ok: streamsRes.ok && Array.isArray(streamsRes.data),
    expiresAt: now + XTREAM_SEARCH_CACHE_TTL_MS,
  };

  // Bellek sismesini onlemek icin en fazla 15 kind-bundle tut (5 tam sunucu)
  if (list.length <= 90000) {
    if (xtreamCatalogSearchCache.size >= 15) {
      const oldestKey = xtreamCatalogSearchCache.keys().next().value;
      if (oldestKey) xtreamCatalogSearchCache.delete(oldestKey);
    }
    xtreamCatalogSearchCache.set(cacheKey, entry);
  }

  return entry;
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

  const action = firstParam(req.query?.action).toLowerCase();

  // 1. Telegram Kanali / Forum / Pastebin / Rentry / GitHub Raw Tarayici (Tarih Kalkanli & En Yeniden Eskiye!)
  if (action === 'scrape_source') {
    const rawTarget = firstParam(req.query?.url);
    const maxAgeDaysRaw = Number.parseInt(firstParam(req.query?.maxAgeDays) || '14', 10);
    const maxAgeDays =
      Number.isFinite(maxAgeDaysRaw) && maxAgeDaysRaw > 0
        ? Math.min(365, maxAgeDaysRaw)
        : 14;

    const normalizedTarget = normalizeScrapeTargetUrl(rawTarget);
    if (!normalizedTarget) {
      return res.status(400).json({
        ok: false,
        error: 'Gecerli bir Telegram (@kanal / t.me/kanal) veya web adresi girin.',
      });
    }

    const fetched = await fetchTextWithLimit(normalizedTarget.fetchUrl, 2200000, 8000, USER_AGENT);
    if (!fetched.ok || !fetched.text) {
      return res.status(200).json({
        ok: false,
        autoDisableRecommended: fetched.status === 404 || fetched.status === 410,
        error: `Kaynak okunamadi (${fetched.error || `HTTP ${fetched.status}`}). Kapali veya Cloudflare korumali bir sayfa olabilir.`,
      });
    }

    res.setHeader('Cache-Control', 'no-store');

    // A) Telegram t.me/s/ kanaliysa <time datetime="..."> damgalarini kontrol et (2021-2025 eski kanallari ele!)
    if (normalizedTarget.sourceKind === 'telegram') {
      const tgParsed = parseTelegramPublicChannelHtml(
        fetched.text,
        normalizedTarget.sourceLabel,
        maxAgeDays,
      );
      if (!tgParsed.ok) {
        return res.status(200).json({
          ok: false,
          abandoned: Boolean(tgParsed.abandoned),
          autoDisableRecommended: Boolean(tgParsed.autoDisableRecommended),
          latestPostAtMs: tgParsed.latestPostAtMs,
          error: tgParsed.error,
        });
      }
      return res.status(200).json({
        ok: true,
        sourceLabel: normalizedTarget.sourceLabel,
        sourceKind: normalizedTarget.sourceKind,
        latestPostAtMs: tgParsed.latestPostAtMs,
        freshMessageCount: tgParsed.freshMessageCount,
        mentionedHandles: tgParsed.mentionedHandles,
        xtreamServers: tgParsed.xtreamServers,
        m3uPlaylists: tgParsed.m3uPlaylists,
      });
    }

    // B) Dogrudan #EXTM3U iceren ham bir M3U dosyasiysa tek bir M3U listesi olarak dondur
    if (fetched.text.trimStart().startsWith('#EXTM3U')) {
      const fileSlug =
        normalizedTarget.fetchUrl.split('?')[0].split('/').filter(Boolean).pop()?.slice(0, 28) ||
        normalizedTarget.sourceLabel;
      return res.status(200).json({
        ok: true,
        sourceLabel: normalizedTarget.sourceLabel,
        sourceKind: normalizedTarget.sourceKind,
        latestPostAtMs: Date.now(),
        xtreamServers: [],
        m3uPlaylists: [
          {
            kind: 'm3u',
            name: `${normalizedTarget.sourceLabel} • ${fileSlug}`,
            m3uUrl: normalizedTarget.fetchUrl,
            sourceLabel: normalizedTarget.sourceLabel,
          },
        ],
      });
    }

    // C) Web / Pastebin / Rentry sayfasi tarih kontrolu
    const webFreshCheck = checkWebPageStaleness(fetched.text, maxAgeDays);
    if (webFreshCheck.isStale) {
      return res.status(200).json({
        ok: false,
        abandoned: true,
        autoDisableRecommended: true,
        latestPostAtMs: webFreshCheck.latestPostAtMs,
        error: webFreshCheck.reason,
      });
    }

    const extracted = extractAccountsAndPlaylistsFromText(
      fetched.text,
      normalizedTarget.sourceLabel,
    );

    return res.status(200).json({
      ok: true,
      sourceLabel: normalizedTarget.sourceLabel,
      sourceKind: normalizedTarget.sourceKind,
      latestPostAtMs: webFreshCheck.latestPostAtMs,
      xtreamServers: extracted.xtreamServers,
      m3uPlaylists: extracted.m3uPlaylists,
    });
  }

  // 1b. Otomatik Guncel Kaynak Kesfi (Son N Gunde Aktif Paylasim Yapan GitHub M3U, Telegram, Rentry & Pastebin)
  if (action === 'discover_fresh_sources') {
    const maxAgeDaysRaw = Number.parseInt(firstParam(req.query?.maxAgeDays) || '14', 10);
    const maxAgeDays =
      Number.isFinite(maxAgeDaysRaw) && maxAgeDaysRaw > 0
        ? Math.min(90, maxAgeDaysRaw)
        : 14;
    const rawSeeds = firstParam(req.query?.seeds);
    const seedList = rawSeeds
      ? rawSeeds
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 12)
      : [];

    // 1. Mevcut aktif Telegram kanallarindaki kardes kanal (@handle) referanslarini topla
    const snowballHandles = new Set();
    await Promise.all(
      seedList.slice(0, 5).map(async (seed) => {
        const norm = normalizeScrapeTargetUrl(seed);
        if (!norm || norm.sourceKind !== 'telegram') return;
        const f = await fetchTextWithLimit(norm.fetchUrl, 900000, 4500, USER_AGENT);
        if (!f.ok || !f.text) return;
        const parsed = parseTelegramPublicChannelHtml(f.text, norm.sourceLabel, maxAgeDays);
        if (parsed.ok && Array.isArray(parsed.mentionedHandles)) {
          parsed.mentionedHandles.forEach((h) => snowballHandles.add(h));
        }
      }),
    );

    // 2. Paralel olarak GitHub son N gun M3U depolari + Web indekslerindeki guncel t.me/s/ & rentry hedeflerini kesfet
    const [githubVerified, webCandidates] = await Promise.all([
      discoverFreshGitHubM3uSources(maxAgeDays),
      discoverWebIndexedTargets(Array.from(snowballHandles)),
    ]);

    const seedLowerSet = new Set(seedList.map((s) => s.replace(/^@/, '').toLowerCase()));
    const handlesToVerify = webCandidates.telegramHandles
      .filter((h) => !seedLowerSet.has(h.toLowerCase()))
      .slice(0, 14);

    const verifiedSources = [...githubVerified];

    // 3. Bulunan her Telegram kanalini canli indir, <time datetime="..."> son N gun icinde mi ve gercek IPTV hesabi var mi dogrula!
    const TG_CONCURRENCY = 5;
    for (let i = 0; i < handlesToVerify.length; i += TG_CONCURRENCY) {
      const chunk = handlesToVerify.slice(i, i + TG_CONCURRENCY);
      await Promise.all(
        chunk.map(async (handle) => {
          const fetchUrl = `https://t.me/s/${handle}`;
          const f = await fetchTextWithLimit(fetchUrl, 1200000, 4500, USER_AGENT);
          if (!f.ok || !f.text) return;
          const parsed = parseTelegramPublicChannelHtml(f.text, `@${handle}`, maxAgeDays);
          const count =
            (parsed.xtreamServers?.length || 0) + (parsed.m3uPlaylists?.length || 0);
          if (parsed.ok && count > 0) {
            verifiedSources.push({
              rawTarget: `@${handle}`,
              label: `@${handle} (${count} taze aday)`,
              sourceKind: 'telegram',
              latestPostAtMs: parsed.latestPostAtMs,
              candidateCount: count,
            });
          }
        }),
      );
    }

    // 4. Bulunan Rentry / Pastebin sayfalarini canli indir, eskiligini ve IPTV icerigini dogrula!
    await Promise.all(
      webCandidates.webTargets.slice(0, 8).map(async (wUrl) => {
        const norm = normalizeScrapeTargetUrl(wUrl);
        if (!norm) return;
        const f = await fetchTextWithLimit(norm.fetchUrl, 900000, 4500, USER_AGENT);
        if (!f.ok || !f.text) return;
        const stale = checkWebPageStaleness(f.text, maxAgeDays);
        if (stale.isStale) return;
        const ext = extractAccountsAndPlaylistsFromText(f.text, norm.sourceLabel);
        const count = ext.xtreamServers.length + ext.m3uPlaylists.length;
        if (count > 0) {
          verifiedSources.push({
            rawTarget: wUrl,
            label: `${norm.sourceLabel} (${count} aday)`,
            sourceKind: 'web',
            latestPostAtMs: stale.latestPostAtMs,
            candidateCount: count,
          });
        }
      }),
    );

    // En guncel ve en cok aday iceren kaynaklari en uste diz
    verifiedSources.sort((a, b) => {
      const tsA = a.latestPostAtMs || 0;
      const tsB = b.latestPostAtMs || 0;
      if (tsB !== tsA) return tsB - tsA;
      return (b.candidateCount || 0) - (a.candidateCount || 0);
    });

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: true,
      maxAgeDays,
      sources: verifiedSources.slice(0, 20),
    });
  }

  // 2. Xtream Sunucu Canlilik, Kapasite + Istege Bagli 5-Adayli Gercek Yayin Dogrulamasi (&probe=1)
  if (action === 'check_xtream') {
    const host = firstParam(req.query?.host);
    const username = firstParam(req.query?.username);
    const password = firstParam(req.query?.password);
    const shouldProbeStreams = firstParam(req.query?.probe) === '1';

    const apiRes = await fetchXtreamJson(host, username, password, '', 5500);
    if (!apiRes.ok || !apiRes.data || typeof apiRes.data !== 'object') {
      return res.status(200).json({
        ok: true,
        reachable: false,
        active: false,
        status: 'Offline',
        error: apiRes.error || 'Sunucuya ulasilamadi',
      });
    }

    const uInfo = apiRes.data.user_info || {};
    const auth =
      Number(uInfo.auth || 0) === 1 || String(uInfo.status || '').toLowerCase() === 'active';
    const rawStatus = String(uInfo.status || (auth ? 'Active' : 'Invalid'));
    const isActive = auth && rawStatus.toLowerCase() === 'active';
    const activeCons = Number.parseInt(String(uInfo.active_cons ?? '0'), 10) || 0;
    const maxCons = Number.parseInt(String(uInfo.max_connections ?? '1'), 10) || 1;
    const expRaw = uInfo.exp_date ? Number.parseInt(String(uInfo.exp_date), 10) : 0;
    const expAtMs = expRaw > 100000000 ? expRaw * 1000 : null;
    const isExpiredByTime = expAtMs !== null && expAtMs < Date.now();
    const accountActive = isActive && !isExpiredByTime;

    let probeSummary = null;
    if (accountActive && shouldProbeStreams && apiRes.cleanHost) {
      const { liveCandidates, vodCandidates } = await collectXtreamDispersedProbeCandidates(
        apiRes.cleanHost,
        username,
        password,
      );
      probeSummary = await runSequentialMultiCandidateProbe(
        liveCandidates,
        vodCandidates,
        9200,
      );
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: true,
      reachable: true,
      active: accountActive,
      status: isExpiredByTime ? 'Expired' : rawStatus,
      activeCons,
      maxCons,
      expAtMs,
      isTrial: String(uInfo.is_trial || '0') === '1',
      serverName: String(apiRes.data?.server_info?.server_protocol || ''),
      ...(probeSummary || {}),
    });
  }

  // 2b. Uzak .M3U Listesi 5-Adayli Gercek Yayin Dogrulamasi (?action=probe_m3u&url=...)
  if (action === 'probe_m3u') {
    const rawUrl = firstParam(req.query?.url);
    if (!/^https?:\/\//i.test(rawUrl)) {
      return res.status(400).json({ ok: false, error: 'Gecerli M3U URL gerekli.' });
    }
    try {
      const parsed = new URL(rawUrl);
      if (isPrivateHostname(parsed.hostname)) {
        return res.status(400).json({ ok: false, error: 'Yerel ag desteklenmez.' });
      }
    } catch {
      return res.status(400).json({ ok: false, error: 'Gecersiz M3U URL.' });
    }

    const fetched = await fetchTextWithLimit(rawUrl, 2400000, 6000, IPTV_PLAYER_UA);
    if (!fetched.ok || !fetched.text) {
      return res.status(200).json({
        ok: true,
        reachable: false,
        active: false,
        status: 'Offline',
      });
    }

    const lines = fetched.text.split(/\r?\n/);
    const livePool = [];
    const vodPool = [];
    let pendingTitle = '';

    for (let i = 0; i < lines.length; i += 1) {
      const t = lines[i].trim();
      if (!t) continue;
      if (t.startsWith('#EXTINF:')) {
        const cIdx = t.lastIndexOf(',');
        pendingTitle = cIdx >= 0 ? t.slice(cIdx + 1).trim() : '';
        continue;
      }
      if (t.startsWith('#')) continue;
      if (!/^https?:\/\//i.test(t)) {
        pendingTitle = '';
        continue;
      }
      if (isFakeSeparatorOrBannerTitle(pendingTitle)) {
        pendingTitle = '';
        continue;
      }

      const cleanP = t.split('?')[0].toLowerCase();
      const isVod =
        /\.(mp4|mkv|avi|mov|m4v|webm)$/.test(cleanP) ||
        cleanP.includes('/movie/') ||
        cleanP.includes('/series/');

      if (isVod) {
        vodPool.push({ name: pendingTitle || 'VOD', vodUrl: t });
      } else {
        const isTs = cleanP.endsWith('.ts') || /[?&](output|type)=ts/i.test(t);
        livePool.push({
          name: pendingTitle || 'Canli',
          ...(isTs ? { tsUrl: t } : { m3u8Url: t }),
        });
      }
      pendingTitle = '';
      if (livePool.length + vodPool.length >= 2500) break;
    }

    const liveCandidates = pickDispersedItems(livePool, 5);
    const vodCandidates = pickDispersedItems(vodPool, 5);
    const probeSummary = await runSequentialMultiCandidateProbe(
      liveCandidates,
      vodCandidates,
      8500,
    );

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: true,
      reachable: true,
      active: livePool.length + vodPool.length > 0,
      status: livePool.length + vodPool.length > 0 ? 'M3U' : 'Empty',
      activeCons: 0,
      maxCons: 1,
      expAtMs: null,
      ...probeSummary,
    });
  }

  // 3. Xtream Klasor / Kategori Listesi (VOD | Series | Live)
  if (action === 'xtream_categories') {
    const host = firstParam(req.query?.host);
    const username = firstParam(req.query?.username);
    const password = firstParam(req.query?.password);
    const kind = firstParam(req.query?.kind).toLowerCase();

    const apiAction =
      kind === 'series'
        ? 'get_series_categories'
        : kind === 'live'
        ? 'get_live_categories'
        : 'get_vod_categories';

    const apiRes = await fetchXtreamJson(host, username, password, `action=${apiAction}`, 7000);
    if (!apiRes.ok || !Array.isArray(apiRes.data)) {
      return res.status(200).json({
        ok: false,
        error: apiRes.error || 'Kategoriler alinamadi.',
        categories: [],
      });
    }

    const categories = apiRes.data
      .map((c) => ({
        id: String(c?.category_id ?? '').trim(),
        name: String(c?.category_name ?? '').trim() || 'Genel',
      }))
      .filter((c) => Boolean(c.id));

    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.status(200).json({ ok: true, categories });
  }

  // 4. Xtream Klasor Icerikleri (VOD Film | Dizi | Canli Kanal)
  if (action === 'xtream_items') {
    const host = firstParam(req.query?.host);
    const username = firstParam(req.query?.username);
    const password = firstParam(req.query?.password);
    const kind = firstParam(req.query?.kind).toLowerCase();
    const categoryId = firstParam(req.query?.categoryId);

    const apiAction =
      kind === 'series'
        ? 'get_series'
        : kind === 'live'
        ? 'get_live_streams'
        : 'get_vod_streams';

    const catQuery =
      categoryId && categoryId !== 'all'
        ? `action=${apiAction}&category_id=${encodeURIComponent(categoryId)}`
        : `action=${apiAction}`;

    const apiRes = await fetchXtreamJson(host, username, password, catQuery, 8500);
    if (!apiRes.ok || !Array.isArray(apiRes.data)) {
      return res.status(200).json({
        ok: false,
        error: apiRes.error || 'Icerik listesi alinamadi.',
        items: [],
      });
    }

    const cleanHost = apiRes.cleanHost;
    const limit = categoryId && categoryId !== 'all' ? 600 : 240;
    const sliced = apiRes.data.slice(0, limit);

    const items = sliced
      .map((raw) => {
        if (kind === 'series') {
          const sid = String(raw?.series_id ?? '').trim();
          if (!sid) return null;
          const title = String(raw?.name || raw?.title || 'Dizi').trim();
          const ratingVal = Number.parseFloat(String(raw?.rating || '0'));
          return {
            id: `series:${sid}`,
            seriesId: sid,
            kind: 'series',
            name: title,
            poster: String(raw?.cover || '').trim(),
            rating: ratingVal > 0 ? ratingVal.toFixed(1) : '',
            year: String(raw?.releaseDate || raw?.year || '').slice(0, 4),
            ext: 'series',
            streamUrl: '',
            plot: String(raw?.plot || '').trim(),
            genre: String(raw?.genre || '').trim(),
          };
        }

        if (kind === 'live') {
          const streamId = String(raw?.stream_id ?? '').trim();
          if (!streamId) return null;
          const title = String(raw?.name || 'Canli Kanal').trim();
          return {
            id: `live:${streamId}`,
            kind: 'live',
            name: title,
            poster: String(raw?.stream_icon || '').trim(),
            rating: '',
            year: '',
            ext: 'm3u8',
            streamUrl: `${cleanHost}/live/${encodeURIComponent(username)}/${encodeURIComponent(
              password,
            )}/${streamId}.m3u8`,
            fallbackTsUrl: `${cleanHost}/live/${encodeURIComponent(username)}/${encodeURIComponent(
              password,
            )}/${streamId}.ts`,
          };
        }

        // VOD Film
        const streamId = String(raw?.stream_id ?? '').trim();
        if (!streamId) return null;
        const title = String(raw?.name || raw?.title || 'VOD Film').trim();
        const ext = String(raw?.container_extension || 'mp4')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '') || 'mp4';
        const ratingVal = Number.parseFloat(String(raw?.rating || '0'));
        return {
          id: `vod:${streamId}`,
          kind: 'vod',
          name: title,
          poster: String(raw?.stream_icon || raw?.cover || '').trim(),
          rating: ratingVal > 0 ? ratingVal.toFixed(1) : '',
          year: String(raw?.year || '').slice(0, 4),
          ext,
          streamUrl: `${cleanHost}/movie/${encodeURIComponent(username)}/${encodeURIComponent(
            password,
          )}/${streamId}.${ext}`,
        };
      })
      .filter(Boolean);

    res.setHeader('Cache-Control', 'public, max-age=180');
    return res.status(200).json({
      ok: true,
      totalAvailable: apiRes.data.length,
      items,
    });
  }

  // 4b. Xtream Sunucu Geneli Akilli Arama (Canli + VOD Film + Dizi • TR Oncelikli Siralama)
  if (action === 'xtream_search') {
    const host = firstParam(req.query?.host);
    const username = firstParam(req.query?.username);
    const password = firstParam(req.query?.password);
    const rawQuery = firstParam(req.query?.q);
    const scope = firstParam(req.query?.scope).toLowerCase() || 'all';

    const cleanHost = normalizeServerHost(host);
    if (!cleanHost || !username || !password) {
      return res.status(400).json({ ok: false, error: 'Eksik Xtream sunucu bilgisi.', items: [] });
    }

    const foldedQuery = foldTrSearchTextNode(rawQuery);
    const clauses = buildSmartSearchClausesNode(rawQuery);
    if (!foldedQuery || clauses.length === 0) {
      return res.status(200).json({ ok: true, totalMatched: 0, items: [] });
    }

    const kindsToSearch =
      scope === 'live'
        ? ['live']
        : scope === 'vod'
        ? ['vod']
        : scope === 'series'
        ? ['series']
        : ['live', 'vod', 'series'];

    const bundles = await Promise.all(
      kindsToSearch.map((k) => getOrFetchXtreamKindBundle(cleanHost, username, password, k)),
    );

    const anySucceeded = bundles.some((b) => b.ok);
    if (!anySucceeded) {
      return res.status(200).json({
        ok: false,
        error: 'Sunucu arama yaniti vermedi.',
        items: [],
      });
    }

    const scoredMatches = [];

    for (let kIdx = 0; kIdx < kindsToSearch.length; kIdx += 1) {
      const kind = kindsToSearch[kIdx];
      const { catMap, list } = bundles[kIdx];

      for (let i = 0; i < list.length; i += 1) {
        const raw = list[i];
        const title = String(raw?.name || raw?.title || '').trim();
        if (!title || isFakeSeparatorOrBannerTitle(title)) continue;

        const catId = String(raw?.category_id ?? '').trim();
        const catName = catMap.get(catId) || '';
        const matchScore = scoreSmartSearchMatchNode(title, catName, clauses, foldedQuery);
        if (matchScore <= 0) continue;

        const isTr = isTurkishStreamOrCategoryNode(title, catName);

        if (kind === 'series') {
          const sid = String(raw?.series_id ?? '').trim();
          if (!sid) continue;
          const ratingVal = Number.parseFloat(String(raw?.rating || '0'));
          scoredMatches.push({
            isTr,
            matchScore,
            item: {
              id: `series:${sid}`,
              seriesId: sid,
              kind: 'series',
              name: title,
              poster: String(raw?.cover || '').trim(),
              rating: ratingVal > 0 ? ratingVal.toFixed(1) : '',
              year: String(raw?.releaseDate || raw?.year || '').slice(0, 4),
              ext: 'series',
              streamUrl: '',
              group: catName,
              plot: String(raw?.plot || '').trim(),
              genre: String(raw?.genre || '').trim(),
            },
          });
        } else if (kind === 'live') {
          const streamId = String(raw?.stream_id ?? '').trim();
          if (!streamId) continue;
          scoredMatches.push({
            isTr,
            matchScore,
            item: {
              id: `live:${streamId}`,
              kind: 'live',
              name: title,
              poster: String(raw?.stream_icon || '').trim(),
              rating: '',
              year: '',
              ext: 'm3u8',
              streamUrl: `${cleanHost}/live/${encodeURIComponent(username)}/${encodeURIComponent(
                password,
              )}/${streamId}.m3u8`,
              fallbackTsUrl: `${cleanHost}/live/${encodeURIComponent(
                username,
              )}/${encodeURIComponent(password)}/${streamId}.ts`,
              group: catName,
            },
          });
        } else {
          const streamId = String(raw?.stream_id ?? '').trim();
          if (!streamId) continue;
          const ext =
            String(raw?.container_extension || 'mp4')
              .trim()
              .toLowerCase()
              .replace(/[^a-z0-9]/g, '') || 'mp4';
          const ratingVal = Number.parseFloat(String(raw?.rating || '0'));
          scoredMatches.push({
            isTr,
            matchScore,
            item: {
              id: `vod:${streamId}`,
              kind: 'vod',
              name: title,
              poster: String(raw?.stream_icon || raw?.cover || '').trim(),
              rating: ratingVal > 0 ? ratingVal.toFixed(1) : '',
              year: String(raw?.year || '').slice(0, 4),
              ext,
              streamUrl: `${cleanHost}/movie/${encodeURIComponent(username)}/${encodeURIComponent(
                password,
              )}/${streamId}.${ext}`,
              group: catName,
            },
          });
        }
      }
    }

    // KRITIK: Limit koymadan ONCE TR sonuclari en basa al ki yabanci kanallar (orn. AR/FR beIN)
    // TR sonuclari kesmesin!
    scoredMatches.sort((a, b) => {
      const trDiff = (b.isTr ? 1 : 0) - (a.isTr ? 1 : 0);
      if (trDiff !== 0) return trDiff;
      return b.matchScore - a.matchScore;
    });

    const items = scoredMatches.slice(0, 180).map((entry) => entry.item);

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: true,
      totalMatched: scoredMatches.length,
      items,
    });
  }

  // 5. Xtream Dizi Sezon & Bolum Detayi
  if (action === 'xtream_series_info') {
    const host = firstParam(req.query?.host);
    const username = firstParam(req.query?.username);
    const password = firstParam(req.query?.password);
    const seriesId = firstParam(req.query?.seriesId);

    if (!seriesId) {
      return res.status(400).json({ ok: false, error: 'seriesId gerekli.' });
    }

    const apiRes = await fetchXtreamJson(
      host,
      username,
      password,
      `action=get_series_info&series_id=${encodeURIComponent(seriesId)}`,
      7500,
    );

    if (!apiRes.ok || !apiRes.data || typeof apiRes.data !== 'object') {
      return res.status(200).json({
        ok: false,
        error: apiRes.error || 'Dizi bolumleri alinamadi.',
        episodes: [],
      });
    }

    const cleanHost = apiRes.cleanHost;
    const info = apiRes.data.info || {};
    const rawEpisodesBySeason = apiRes.data.episodes || {};
    const episodes = [];

    const pushEp = (epObj, fallbackSeason) => {
      const epId = String(epObj?.id ?? '').trim();
      if (!epId) return;
      const seasonNum = Number.parseInt(String(epObj?.season ?? fallbackSeason ?? '1'), 10) || 1;
      const epNum = Number.parseInt(String(epObj?.episode_num ?? '1'), 10) || 1;
      const ext = String(epObj?.container_extension || 'mp4')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '') || 'mp4';
      const epTitle = String(epObj?.title || `${epNum}. Bolum`).trim();

      episodes.push({
        id: epId,
        season: seasonNum,
        episode: epNum,
        title: epTitle,
        ext,
        streamUrl: `${cleanHost}/series/${encodeURIComponent(username)}/${encodeURIComponent(
          password,
        )}/${epId}.${ext}`,
      });
    };

    if (Array.isArray(rawEpisodesBySeason)) {
      rawEpisodesBySeason.forEach((list, idx) => {
        if (Array.isArray(list)) {
          list.forEach((ep) => pushEp(ep, idx + 1));
        } else if (list && typeof list === 'object') {
          pushEp(list, 1);
        }
      });
    } else if (rawEpisodesBySeason && typeof rawEpisodesBySeason === 'object') {
      for (const [seasonKey, list] of Object.entries(rawEpisodesBySeason)) {
        const sNum = Number.parseInt(seasonKey, 10) || 1;
        if (Array.isArray(list)) {
          list.forEach((ep) => pushEp(ep, sNum));
        }
      }
    }

    episodes.sort((a, b) => (a.season !== b.season ? a.season - b.season : a.episode - b.episode));

    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.status(200).json({
      ok: true,
      info: {
        name: String(info.name || '').trim(),
        plot: String(info.plot || '').trim(),
        cast: String(info.cast || '').trim(),
        genre: String(info.genre || '').trim(),
        cover: String(info.cover || '').trim(),
        backdrop: Array.isArray(info.backdrop_path) ? String(info.backdrop_path[0] || '') : '',
      },
      episodes,
    });
  }

  // 6. Standart Uzak .M3U Listesi Okuyucu
  if (action === 'fetch_m3u') {
    const rawUrl = firstParam(req.query?.url);
    if (!/^https?:\/\//i.test(rawUrl)) {
      return res.status(400).json({ ok: false, error: 'Gecerli bir M3U URL adresi girin.' });
    }
    try {
      const parsed = new URL(rawUrl);
      if (isPrivateHostname(parsed.hostname)) {
        return res.status(400).json({ ok: false, error: 'Yerel ag adresleri desteklenmez.' });
      }
    } catch {
      return res.status(400).json({ ok: false, error: 'Gecersiz M3U URL.' });
    }

    const fetched = await fetchTextWithLimit(rawUrl, MAX_M3U_BYTES, 8500, IPTV_PLAYER_UA);
    if (!fetched.ok || !fetched.text) {
      return res.status(200).json({
        ok: false,
        error: fetched.error || `M3U indirilemedi (HTTP ${fetched.status}).`,
      });
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: true,
      truncated: fetched.truncated,
      content: fetched.text,
    });
  }

  return res.status(400).json({ ok: false, error: 'Bilinmeyen IPTV API aksiyonu.' });
}
