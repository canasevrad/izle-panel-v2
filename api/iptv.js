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

import crypto from 'node:crypto';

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
  const portalMap = new Map();
  const mentionedHandles = new Set();

  for (const fb of freshBlocks) {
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
    for (const p of part.portalServers || []) {
      const pk = p.portalUrl.toLowerCase();
      const prevP = portalMap.get(pk);
      if (prevP) {
        const mergedMacs = Array.from(new Set([...prevP.macs, ...p.macs])).slice(0, 40);
        portalMap.set(pk, { ...prevP, macs: mergedMacs });
      } else if (portalMap.size < 25) {
        portalMap.set(pk, p);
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
    portalServers: Array.from(portalMap.values()),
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

  // 3. Portal Adresi (/c/, /stalker_portal/c/, portal.php) + Coklu Cihaz Kimligi (MAC) Havuz Avcisi
  const portalMap = new Map();
  let activePortalUrl = '';
  let linesSincePortal = 0;

  const normalizePortalEntryUrl = (rawU) => {
    const cleaned = cleanCredentialToken(rawU);
    if (!cleaned) return '';
    const withProto = /^https?:\/\//i.test(cleaned) ? cleaned : `http://${cleaned}`;
    try {
      const p = new URL(withProto);
      if (p.protocol !== 'http:' && p.protocol !== 'https:') return '';
      if (isPrivateHostname(p.hostname)) return '';
      const hLow = p.hostname.toLowerCase();
      if (
        hLow.includes('t.me') ||
        hLow.includes('telegram.') ||
        hLow.includes('youtube.com') ||
        hLow.includes('pastebin.com') ||
        hLow.includes('rentry.')
      ) {
        return '';
      }
      if (/get\.php|plus\.php|\.(?:m3u|m3u8|ts|mp4|mkv)$/i.test(p.pathname)) {
        return '';
      }
      let normPath = p.pathname || '/c/';
      if (normPath === '/' || normPath === '') {
        normPath = '/c/';
      } else if (/\/c$/i.test(normPath)) {
        normPath = `${normPath}/`;
      }
      return `${p.protocol}//${p.host}${normPath}`;
    } catch {
      return '';
    }
  };

  const addPortalMac = (pUrl, rawMac) => {
    const hex = String(rawMac || '')
      .toUpperCase()
      .replace(/[^0-9A-F]/g, '');
    if (hex.length !== 12) return;
    const formattedMac = hex.match(/.{1,2}/g).join(':');
    const key = pUrl.toLowerCase();
    const existing = portalMap.get(key);
    if (existing) {
      if (!existing.macs.includes(formattedMac) && existing.macs.length < 40) {
        existing.macs.push(formattedMac);
      }
    } else if (portalMap.size < 25) {
      const hostLabel = pUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
      portalMap.set(key, {
        kind: 'portal',
        name: sourceLabel ? `${hostLabel} (${sourceLabel})` : hostLabel,
        portalUrl: pUrl,
        macs: [formattedMac],
        sourceLabel,
      });
    }
  };

  const macRegexGlobal = /\b([0-9A-Fa-f]{2}(?:[:\-][0-9A-Fa-f]{2}){5})\b/g;
  const portalUrlHintRe =
    /https?:\/\/[a-zA-Z0-9.-]+(?::\d{2,5})?(?:\/(?:stalker_portal\/c|c|portal\.php|server\/load\.php|stalker_portal)[^\s"'<>]*)?\/?/i;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const urlM = line.match(portalUrlHintRe);
    const hasPortalKeyword =
      /\b(?:portal|stalker|ministra|mag|stb)\b/i.test(line) ||
      /\/(?:c|stalker_portal|portal\.php)\b/i.test(line);

    if (urlM && (hasPortalKeyword || !line.match(userLineRe))) {
      const candidateP = normalizePortalEntryUrl(urlM[0]);
      if (candidateP) {
        activePortalUrl = candidateP;
        linesSincePortal = 0;
      }
    }

    const macMatches = Array.from(line.matchAll(macRegexGlobal));
    if (macMatches.length > 0 && activePortalUrl) {
      for (const mm of macMatches) {
        addPortalMac(activePortalUrl, mm[1]);
      }
      linesSincePortal = 0;
      continue;
    }

    if (activePortalUrl) {
      linesSincePortal += 1;
      if (linesSincePortal > 35) {
        activePortalUrl = '';
      }
    }
  }

  return {
    xtreamServers: Array.from(xtreamMap.values()).slice(0, 60),
    m3uPlaylists: Array.from(m3uMap.values()).slice(0, 30),
    portalServers: Array.from(portalMap.values()),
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

async function fetchXtreamJson(host, username, password, extraParams = '', timeoutMs = 7500) {
  const cleanHost = normalizeServerHost(host);
  if (!cleanHost || !username || !password) {
    return {
      ok: false,
      status: 400,
      data: null,
      networkOrGeoBlocked: false,
      error: 'Gecersiz Xtream sunucu bilgisi.',
    };
  }

  const endpoint = `${cleanHost}/player_api.php?username=${encodeURIComponent(
    username,
  )}&password=${encodeURIComponent(password)}${extraParams ? `&${extraParams}` : ''}`;

  const tryWithUa = async (ua, perAttemptMs) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), perAttemptMs);
    try {
      const res = await fetch(endpoint, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          Accept: 'application/json, text/plain, */*',
          'User-Agent': ua,
        },
        signal: controller.signal,
      });

      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          data: null,
          networkOrGeoBlocked: res.status === 403 || res.status === 429 || res.status >= 500,
          error: `HTTP ${res.status}`,
        };
      }

      const rawText = await res.text();
      const cleaned = String(rawText || '')
        .replace(/^\uFEFF/, '')
        .trim();
      if (!cleaned || cleaned.startsWith('<')) {
        return {
          ok: false,
          status: 502,
          data: null,
          networkOrGeoBlocked: true,
          error: 'HTML veya korumali yanit dondu',
        };
      }

      // Bazi PHP paneller JSON oncesine warning satiri basabiliyor; ilk { veya [ karakterinden itibaren coz
      let jsonSlice = cleaned;
      const firstBrace = cleaned.indexOf('{');
      const firstBracket = cleaned.indexOf('[');
      const startIdx =
        firstBrace >= 0 && firstBracket >= 0
          ? Math.min(firstBrace, firstBracket)
          : Math.max(firstBrace, firstBracket);
      if (startIdx > 0) {
        jsonSlice = cleaned.slice(startIdx);
      }

      const data = JSON.parse(jsonSlice);
      return { ok: true, status: 200, data, cleanHost, networkOrGeoBlocked: false };
    } catch (err) {
      return {
        ok: false,
        status: 504,
        data: null,
        networkOrGeoBlocked: true,
        error: err instanceof Error ? err.message : 'Xtream sunucusu yanit vermedi',
      };
    } finally {
      clearTimeout(timer);
    }
  };

  const first = await tryWithUa(IPTV_PLAYER_UA, timeoutMs);
  if (first.ok) return first;

  // Ilk deneme UA filtrelemesine veya gecici ag hatasina takildiysa VLC kimligiyle ikinci sans ver
  const second = await tryWithUa(VLC_PROBE_UA, Math.min(5500, timeoutMs));
  if (second.ok) return second;

  return first;
}

async function fetchXtreamGetPhpM3uFallback(host, username, password, timeoutMs = 7500) {
  const cleanHost = normalizeServerHost(host);
  if (!cleanHost || !username || !password) {
    return { ok: false, usedUrl: '', text: '', networkOrGeoBlocked: false };
  }

  const candidateUrls = [
    `${cleanHost}/get.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(
      password,
    )}&type=m3u_plus&output=ts`,
    `${cleanHost}/get.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(
      password,
    )}&type=m3u`,
  ];

  let sawNetworkOr403 = false;
  for (const u of candidateUrls) {
    const resVlc = await fetchTextWithLimit(u, MAX_M3U_BYTES, timeoutMs, VLC_PROBE_UA);
    const res =
      resVlc.ok && resVlc.text
        ? resVlc
        : await fetchTextWithLimit(u, MAX_M3U_BYTES, Math.min(4500, timeoutMs), IPTV_PLAYER_UA);

    if (res.ok && res.text) {
      const trimmed = res.text.replace(/^\uFEFF/, '').trimStart();
      if (
        (trimmed.startsWith('#EXTM3U') || trimmed.includes('#EXTINF:')) &&
        /https?:\/\//i.test(trimmed)
      ) {
        return { ok: true, usedUrl: u, text: res.text, networkOrGeoBlocked: false };
      }
    } else if (!res.status || res.status === 403 || res.status >= 500) {
      sawNetworkOr403 = true;
    }
  }

  return { ok: false, usedUrl: '', text: '', networkOrGeoBlocked: sawNetworkOr403 };
}

function parseSimpleM3uOnNode(rawM3uText) {
  const lines = String(rawM3uText || '').split(/\r?\n/);
  const categoriesMap = new Map();
  const liveItems = [];
  const vodItems = [];
  let pending = null;

  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].trim();
    if (!t) continue;
    if (t.startsWith('#EXTINF:')) {
      const logoM = t.match(/tvg-logo="([^"]+)"/i);
      const groupM = t.match(/group-title="([^"]+)"/i);
      const cIdx = t.lastIndexOf(',');
      const title = cIdx >= 0 ? t.slice(cIdx + 1).trim() : 'Kanal';
      pending = {
        name: title || 'Kanal',
        poster: logoM?.[1]?.trim() || '',
        group: groupM?.[1]?.trim() || 'Genel Liste',
      };
      continue;
    }
    if (t.startsWith('#')) continue;
    if (!/^https?:\/\//i.test(t)) {
      pending = null;
      continue;
    }

    const cleanP = t.split('?')[0].toLowerCase();
    const extMatch = cleanP.match(/\.([a-z0-9]{2,5})$/);
    const ext = extMatch ? extMatch[1] : 'ts';
    const isVod =
      ['mp4', 'mkv', 'avi', 'mov', 'm4v', 'webm'].includes(ext) ||
      cleanP.includes('/movie/') ||
      cleanP.includes('/series/');
    const groupName = pending?.group || 'Genel Liste';
    const itemKind = isVod ? 'vod' : 'live';

    const catMapKey = `${itemKind}::${groupName}`;
    categoriesMap.set(catMapKey, {
      id: groupName,
      name: groupName,
      kind: itemKind,
    });

    const entry = {
      id: `m3ufb-${liveItems.length + vodItems.length}`,
      kind: itemKind,
      name: pending?.name || 'Yayin',
      poster: pending?.poster || '',
      rating: '',
      year: '',
      ext: isVod ? (ext === 'ts' ? 'mp4' : ext) : ext === 'm3u8' ? 'm3u8' : 'ts',
      streamUrl: t,
      group: groupName,
    };

    if (isVod) {
      vodItems.push(entry);
    } else {
      liveItems.push(entry);
    }
    pending = null;
    if (liveItems.length + vodItems.length >= 6000) break;
  }

  return { categoriesMap, liveItems, vodItems };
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

// Dil veya kategori ayrimi yapmaksizin (yabanci, spor, sinema, ulusal fark etmez)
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

function extractRedirectCookiesNode(headers, existingCookie = '') {
  const map = new Map();
  if (existingCookie) {
    for (const part of existingCookie.split(';')) {
      const eq = part.indexOf('=');
      if (eq > 0) {
        map.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
      }
    }
  }
  const setCookies =
    typeof headers?.getSetCookie === 'function'
      ? headers.getSetCookie()
      : headers?.get('set-cookie')
      ? [headers.get('set-cookie')]
      : [];
  for (const raw of setCookies) {
    if (!raw) continue;
    const firstPair = String(raw).split(';')[0] || '';
    const eq = firstPair.indexOf('=');
    if (eq > 0) {
      map.set(firstPair.slice(0, eq).trim(), firstPair.slice(eq + 1).trim());
    }
  }
  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

async function fetchInitialStreamBytes(targetUrl, timeoutMs = 5600, useRange = true) {
  const tryOnce = async (ua, rangeEnabled, attemptTimeoutMs) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), attemptTimeoutMs);
    let curUrl = targetUrl;
    let curCookie = '';

    try {
      for (let hop = 0; hop < 5; hop += 1) {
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
          ...(curCookie ? { Cookie: curCookie } : {}),
        };
        if (rangeEnabled) {
          headers.Range = 'bytes=0-16383';
        }

        const res = await fetch(curUrl, {
          method: 'GET',
          redirect: 'manual',
          headers,
          signal: controller.signal,
        });

        curCookie = extractRedirectCookiesNode(res.headers, curCookie);

        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
          const nextUrl = new URL(res.headers.get('location').trim(), curUrl).href;
          try {
            await res.body?.cancel();
          } catch {
            // Ignore
          }
          if (nextUrl && nextUrl !== curUrl) {
            curUrl = nextUrl;
            continue;
          }
        }

        if (!res.ok && res.status !== 206) {
          try {
            await res.body?.cancel();
          } catch {
            // Ignore
          }
          return { ok: false, status: res.status };
        }

        const cType = String(res.headers.get('content-type') || '').toLowerCase();
        if (cType.includes('text/html') || cType.includes('application/json')) {
          try {
            await res.body?.cancel();
          } catch {
            // Ignore
          }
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

  // KRITIK: Once gercek IPTV oynatici kimligi (VLC) ile dene!
  // Bircok Xtream sunucusu Chrome User-Agent gordugunde baglantiyi cevapsiz birakip 504'e dusurur!
  const first = await tryOnce(VLC_PROBE_UA, useRange, timeoutMs);
  if (first.ok) return first;

  // Range basligina 400/416 donduyse Range olmadan tekrar dene
  if (useRange && (first.status === 400 || first.status === 416)) {
    const noRange = await tryOnce(VLC_PROBE_UA, false, Math.min(4200, timeoutMs));
    if (noRange.ok) return noRange;
  }

  // Zaman asimi disindaki HTTP redlerinde (401/403/404/405/406) IPTVSmartersPro kimligiyle yedek dene
  if (first.status !== 504) {
    const second = await tryOnce(IPTV_PLAYER_UA, useRange, Math.min(4200, timeoutMs));
    if (second.ok) return second;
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

async function verifyLiveCandidatePlayable(candidate, timeoutMs = 5600) {
  // 1. Varsa dogrudan MPEG-TS (.ts) adresini VLC kimligiyle ve yeterli uyanma suresiyle dene
  if (candidate.tsUrl) {
    const tsAttempt = await fetchInitialStreamBytes(candidate.tsUrl, timeoutMs, false);
    if (tsAttempt.ok && tsAttempt.buf && tsAttempt.buf.length > 0) {
      const asText = tsAttempt.buf.subarray(0, 64).toString('utf-8').trimStart();
      if (asText.startsWith('#EXTM3U')) {
        const fullTxt = tsAttempt.buf.toString('utf-8');
        const nextPick = pickFirstNonCommentUriFromM3u8(fullTxt, tsAttempt.finalUrl);
        if (nextPick?.uri) {
          const segRes = await fetchInitialStreamBytes(nextPick.uri, 3800, true);
          if (segRes.ok && hasValidVideoMediaSignature(segRes.buf, true)) return true;
        }
      } else if (hasValidVideoMediaSignature(tsAttempt.buf, true)) {
        return true;
      }
    }
  }

  // 2. HLS (.m3u8) adresini VLC kimligiyle dogrula
  if (candidate.m3u8Url) {
    const plRes = await fetchTextWithLimit(candidate.m3u8Url, 96000, timeoutMs, VLC_PROBE_UA);
    const effectivePl =
      plRes.ok && plRes.text.includes('#EXTM3U')
        ? plRes
        : await fetchTextWithLimit(candidate.m3u8Url, 96000, 3400, IPTV_PLAYER_UA);

    if (effectivePl.ok && effectivePl.text.includes('#EXTM3U')) {
      let firstPick = pickFirstNonCommentUriFromM3u8(effectivePl.text, candidate.m3u8Url);
      if (firstPick?.uri && firstPick.isMasterVariant) {
        const subPl = await fetchTextWithLimit(firstPick.uri, 96000, 3400, VLC_PROBE_UA);
        if (subPl.ok && subPl.text.includes('#EXTM3U')) {
          firstPick = pickFirstNonCommentUriFromM3u8(subPl.text, firstPick.uri);
        }
      }
      if (firstPick?.uri) {
        const segRes = await fetchInitialStreamBytes(firstPick.uri, 4200, true);
        if (segRes.ok && hasValidVideoMediaSignature(segRes.buf, true)) {
          return true;
        }
      }
    }
  }

  return false;
}

async function verifyVodCandidatePlayable(candidate, timeoutMs = 5600) {
  if (!candidate.vodUrl) return false;
  const vodRes = await fetchInitialStreamBytes(candidate.vodUrl, timeoutMs, true);
  if (!vodRes.ok || !vodRes.buf) return false;
  return hasValidVideoMediaSignature(vodRes.buf, false);
}

async function runSequentialMultiCandidateProbe(
  liveCandidates,
  vodCandidates,
  totalBudgetMs = 16000,
  maxConnections = 2,
) {
  const deadline = Date.now() + totalBudgetMs;
  const slotReleaseDelayMs = maxConnections <= 1 ? 700 : 380;
  const cappedLive = liveCandidates.slice(0, 3);
  const cappedVod = vodCandidates.slice(0, 3);

  let liveTestedCount = 0;
  let liveWorks = cappedLive.length > 0 ? false : null;
  let workingLiveSample = '';

  for (let i = 0; i < cappedLive.length; i += 1) {
    if (Date.now() > deadline - 1800) break;
    const cand = cappedLive[i];
    liveTestedCount += 1;
    const ok = await verifyLiveCandidatePlayable(cand, 5400);
    await sleepMs(slotReleaseDelayMs);
    if (ok) {
      liveWorks = true;
      workingLiveSample = cand.name || '';
      break;
    }
  }

  let vodTestedCount = 0;
  let vodWorks = cappedVod.length > 0 ? false : null;
  let workingVodSample = '';

  for (let i = 0; i < cappedVod.length; i += 1) {
    if (Date.now() > deadline - 1500) break;
    const cand = cappedVod[i];
    vodTestedCount += 1;
    const ok = await verifyVodCandidatePlayable(cand, 5400);
    await sleepMs(slotReleaseDelayMs);
    if (ok) {
      vodWorks = true;
      workingVodSample = cand.name || '';
      break;
    }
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

  // Her daginik kategorinin ortasindan sahte ayrac olmayan gercek yayin sec (dil/ulke ayrimi yok!)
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
const xtreamCategoryItemsRawCache = new Map();
const XTREAM_CATEGORY_CACHE_TTL_MS = 150 * 1000;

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
    fetchXtreamJson(cleanHost, username, password, `action=${catAction}`, 3200),
    fetchXtreamJson(cleanHost, username, password, `action=${streamAction}`, 6200),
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


// -------------------------------------------------------------------------
// Standart STB / Ministra Portal JSON-RPC Katalog, Arama & Canlilik Motoru
// -------------------------------------------------------------------------
const STB_PORTAL_UA =
  'Mozilla/5.0 (QtEmbedded; U; Linux; C) AppleWebKit/533.3 (KHTML, like Gecko) MAG200 stbapp ver: 2 rev: 250 Safari/533.3';

const portalApiEndpointCache = new Map();
const portalAuthTokenCache = new Map();

function toB64UrlNode(input) {
  return Buffer.from(String(input || ''), 'utf-8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function normalizeMacIptvNode(rawMac) {
  const hex = String(rawMac || '')
    .toUpperCase()
    .replace(/[^0-9A-F]/g, '');
  if (hex.length !== 12) return '';
  return hex.match(/.{1,2}/g).join(':');
}

function parseMacListIptvNode(rawMacs) {
  const tokens = String(rawMacs || '').split(/[\s,|;]+/);
  const list = [];
  const seen = new Set();
  for (const tok of tokens) {
    const m = normalizeMacIptvNode(tok);
    if (m && !seen.has(m)) {
      seen.add(m);
      list.push(m);
    }
    if (list.length >= 35) break;
  }
  return list;
}

function derivePortalDeviceIds(mac) {
  const sn = crypto
    .createHash('sha256')
    .update(`stb-sn:${mac}`)
    .digest('hex')
    .toUpperCase()
    .slice(0, 13);
  const deviceId = crypto
    .createHash('sha256')
    .update(`stb-dev:${mac}`)
    .digest('hex')
    .toUpperCase()
    .slice(0, 64);
  return { sn, deviceId };
}

function resolvePortalEndpointsIptvNode(rawPortalUrl) {
  let clean = String(rawPortalUrl || '').trim();
  if (!clean) return null;
  if (!/^https?:\/\//i.test(clean)) {
    clean = `http://${clean}`;
  }
  let parsed;
  try {
    parsed = new URL(clean);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (isPrivateHostname(parsed.hostname)) return null;

  const origin = parsed.origin;
  const path = parsed.pathname || '/';
  let refererDir = `${origin}/c/`;
  const candidates = [];
  const addCand = (u) => {
    if (u && !candidates.includes(u)) candidates.push(u);
  };

  if (/\/(?:portal|load)\.php$/i.test(path)) {
    const dir = path.replace(/\/[^/]+$/, '/');
    refererDir = dir.includes('/server/')
      ? `${origin}${dir.replace(/\/server\/$/i, '/c/')}`
      : `${origin}/c/`;
    addCand(`${origin}${path}`);
  }

  if (/\/stalker_portal(?:\/c)?\/?$/i.test(path) || /\/stalker_portal\//i.test(path)) {
    refererDir = `${origin}/stalker_portal/c/`;
    addCand(`${origin}/stalker_portal/server/load.php`);
    addCand(`${origin}/stalker_portal/portal.php`);
  }

  const trimmedPath = path.replace(/\/+$/, '');
  if (trimmedPath && trimmedPath !== '/c' && !/\.php$/i.test(trimmedPath)) {
    const subBase = `${origin}${trimmedPath}`;
    if (trimmedPath.toLowerCase().endsWith('/c')) {
      const parentBase = subBase.slice(0, -2);
      refererDir = `${subBase}/`;
      addCand(`${parentBase}/server/load.php`);
      addCand(`${parentBase}/portal.php`);
      addCand(`${subBase}/portal.php`);
    } else {
      refererDir = `${subBase}/c/`;
      addCand(`${subBase}/server/load.php`);
      addCand(`${subBase}/portal.php`);
    }
  }

  addCand(`${origin}/portal.php`);
  addCand(`${origin}/server/load.php`);
  addCand(`${origin}/stalker_portal/server/load.php`);
  addCand(`${origin}/c/portal.php`);

  const cachedEp = portalApiEndpointCache.get(origin);
  if (cachedEp) {
    const rest = candidates.filter((x) => x !== cachedEp);
    rest.unshift(cachedEp);
    return { origin, canonicalPortalUrl: refererDir, refererDir, candidates: rest };
  }

  return { origin, canonicalPortalUrl: refererDir, refererDir, candidates };
}

async function callPortalRpcNode(apiEndpoint, refererDir, mac, token, params, timeoutMs = 5200) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) {
      qs.set(k, String(v));
    }
  }
  if (!qs.has('JsHttpRequest')) {
    qs.set('JsHttpRequest', '1-xml');
  }

  const sep = apiEndpoint.includes('?') ? '&' : '?';
  const url = `${apiEndpoint}${sep}${qs.toString()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers = {
    Accept: 'application/json, text/javascript, */*; q=0.01',
    'User-Agent': STB_PORTAL_UA,
    'X-User-Agent': 'Model: MAG250; Link: WiFi',
    Referer: refererDir,
    Cookie: `mac=${mac}; stb_lang=en; timezone=Europe/Istanbul`,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers,
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, status: res.status, data: null };
    const text = await res.text();
    if (!text || text.trimStart().startsWith('<')) {
      return { ok: false, status: 502, data: null };
    }
    return { ok: true, status: 200, data: JSON.parse(text.trim()) };
  } catch {
    return { ok: false, status: 504, data: null };
  } finally {
    clearTimeout(timer);
  }
}

function parsePortalExpiryTextToMs(rawText) {
  const s = String(rawText || '').trim();
  if (!s) return null;
  if (/unlimited|suresiz|never/i.test(s)) return null;

  // Unix timestamp kontrolu
  if (/^\d{9,13}$/.test(s)) {
    const num = Number.parseInt(s, 10);
    return num < 10000000000 ? num * 1000 : num;
  }

  // "2027-04-18 14:22:00" veya "April 18, 2027, 2:22 pm" veya metin icindeki tarih
  const isoMatch = s.match(/\b(202\d-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?)\b/);
  if (isoMatch) {
    const ms = Date.parse(isoMatch[1].replace(' ', 'T'));
    if (Number.isFinite(ms)) return ms;
  }

  const dotMatch = s.match(/\b(\d{1,2})\.(\d{1,2})\.(202\d)\b/);
  if (dotMatch) {
    const d = Number.parseInt(dotMatch[1], 10);
    const m = Number.parseInt(dotMatch[2], 10) - 1;
    const y = Number.parseInt(dotMatch[3], 10);
    return Date.UTC(y, m, d, 23, 59, 59);
  }

  const engMatch = s.match(
    /\b([A-Za-z]+\s+\d{1,2},?\s+202\d|\d{1,2}\s+[A-Za-z]+\s+202\d)\b/,
  );
  if (engMatch) {
    const ms = Date.parse(engMatch[1]);
    if (Number.isFinite(ms)) return ms;
  }

  const direct = Date.parse(s);
  if (Number.isFinite(direct) && direct > 1577836800000) {
    return direct;
  }
  return null;
}

async function authenticateSinglePortalMac(epInfo, mac, skipCache = false) {
  const cacheKey = `${epInfo.origin}|${mac}`;
  if (!skipCache) {
    const cached = portalAuthTokenCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached;
    }
  }

  const dev = derivePortalDeviceIds(mac);

  for (const apiEndpoint of epInfo.candidates) {
    const hs = await callPortalRpcNode(
      apiEndpoint,
      epInfo.refererDir,
      mac,
      '',
      { type: 'stb', action: 'handshake', token: '', prehash: '0' },
      4500,
    );
    const token = String(hs.data?.js?.token || '').trim();
    if (!hs.ok || !token) continue;

    portalApiEndpointCache.set(epInfo.origin, apiEndpoint);
    const random = String(hs.data?.js?.random || '').trim();

    const [profRes, infoRes] = await Promise.all([
      callPortalRpcNode(
        apiEndpoint,
        epInfo.refererDir,
        mac,
        token,
        {
          type: 'stb',
          action: 'get_profile',
          hd: '1',
          num_banks: '2',
          stb_type: 'MAG250',
          image_version: '218',
          device_id: dev.deviceId,
          device_id2: dev.deviceId,
          signature: '',
          sn: dev.sn,
          auth_second_step: '0',
          not_valid_token: '0',
          ...(random
            ? {
                metrics: JSON.stringify({
                  mac,
                  sn: dev.sn,
                  type: 'STB',
                  model: 'MAG250',
                  uid: '',
                  random,
                }),
              }
            : {}),
        },
        4500,
      ),
      callPortalRpcNode(
        apiEndpoint,
        epInfo.refererDir,
        mac,
        token,
        { type: 'account_info', action: 'get_main_info' },
        4200,
      ),
    ]);

    const profJs = profRes.data?.js;
    const infoJs = infoRes.data?.js;

    // Bazi portallar gecersiz/engelli MAC icin get_profile icinde status != 0 veya blocked == '1' dondurur
    const isBlocked =
      (profJs &&
        typeof profJs === 'object' &&
        (String(profJs.blocked || '') === '1' ||
          (profJs.status !== undefined &&
            Number(profJs.status) !== 0 &&
            String(profJs.msg || '').toLowerCase().includes('block')))) ||
      false;

    if (isBlocked) {
      return null;
    }

    // En az 1 canli kategori veya hesap bilgisi donuyor mu kontrol et (bos/tanimsiz MAC'leri elemek icin)
    const genresCheck = await callPortalRpcNode(
      apiEndpoint,
      epInfo.refererDir,
      mac,
      token,
      { type: 'itv', action: 'get_genres' },
      4200,
    );

    const genresArr = Array.isArray(genresCheck.data?.js) ? genresCheck.data.js : null;
    const hasValidAccount =
      (genresArr && genresArr.length > 0) ||
      Boolean(infoJs?.phone || infoJs?.mac || profJs?.id);

    if (!hasValidAccount) {
      return null;
    }

    const expAtMs =
      parsePortalExpiryTextToMs(infoJs?.phone) ||
      parsePortalExpiryTextToMs(infoJs?.end_date) ||
      parsePortalExpiryTextToMs(profJs?.expire_billing_date) ||
      null;

    if (expAtMs !== null && expAtMs < Date.now()) {
      return { expired: true, expAtMs };
    }

    const session = {
      ok: true,
      expired: false,
      apiEndpoint,
      refererDir: epInfo.refererDir,
      canonicalPortalUrl: epInfo.canonicalPortalUrl,
      mac,
      token,
      expAtMs,
      genres: genresArr || [],
      expiresAt: Date.now() + 210 * 1000,
    };

    if (portalAuthTokenCache.size > 200) {
      const oldest = portalAuthTokenCache.keys().next().value;
      if (oldest) portalAuthTokenCache.delete(oldest);
    }
    portalAuthTokenCache.set(cacheKey, session);
    return session;
  }

  return null;
}

async function getFirstActivePortalSession(rawPortalUrl, macList) {
  const epInfo = resolvePortalEndpointsIptvNode(rawPortalUrl);
  if (!epInfo || macList.length === 0) return null;

  for (let i = 0; i < Math.min(macList.length, 6); i += 1) {
    const sess = await authenticateSinglePortalMac(epInfo, macList[i], false);
    if (sess && sess.ok) return sess;
  }
  return null;
}

function cleanPortalCreatedUrl(rawCmd) {
  let text = String(rawCmd || '').trim();
  if (!text) return '';
  text = text.replace(/^(?:ffmpeg|ffrt\d*|auto|solution)\s+/i, '').trim();
  const sp = text.indexOf(' ');
  if (sp > 0 && /^https?:\/\//i.test(text)) {
    text = text.slice(0, sp).trim();
  }
  return text;
}

function buildPortalTunnelUrlsForItem({
  canonicalPortalUrl,
  macList,
  kind,
  rawCmd,
  episodeNum = '',
}) {
  const pB64 = toB64UrlNode(canonicalPortalUrl);
  const mB64 = toB64UrlNode(macList.slice(0, 8).join(','));
  const cB64 = toB64UrlNode(rawCmd);
  const epPart = episodeNum ? `&ep=${encodeURIComponent(String(episodeNum))}` : '';

  if (kind === 'vod') {
    return {
      streamUrl: `/api/stream?mode=portal&ext=mp4&kind=vod&p=${pB64}&m=${mB64}&cmd=${cB64}${epPart}`,
    };
  }

  return {
    streamUrl: `/api/stream?mode=portal&fmt=ts&ext=ts&kind=itv&p=${pB64}&m=${mB64}&cmd=${cB64}`,
    fallbackTsUrl: `/api/stream?mode=portal&fmt=m3u8&type=m3u8&kind=itv&p=${pB64}&m=${mB64}&cmd=${cB64}`,
  };
}

function resolvePortalPosterUrl(rawLogo, portalOrigin) {
  const s = String(rawLogo || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('/')) return `${portalOrigin}${s}`;
  return `${portalOrigin}/${s}`;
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
        portalServers: tgParsed.portalServers || [],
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
      portalServers: extracted.portalServers || [],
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
            (parsed.xtreamServers?.length || 0) +
            (parsed.m3uPlaylists?.length || 0) +
            (parsed.portalServers?.length || 0);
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
        const count =
          ext.xtreamServers.length + ext.m3uPlaylists.length + (ext.portalServers?.length || 0);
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

  // 2. Xtream Sunucu Canlilik, Kapasite + VLC-Oncelikli & get.php Yedekli Gercek Yayin Dogrulamasi (&probe=1)
  if (action === 'check_xtream') {
    const host = firstParam(req.query?.host);
    const username = firstParam(req.query?.username);
    const password = firstParam(req.query?.password);
    const shouldProbeStreams = firstParam(req.query?.probe) === '1';

    const apiRes = await fetchXtreamJson(host, username, password, '', 7200);
    if (!apiRes.ok || !apiRes.data || typeof apiRes.data !== 'object') {
      // player_api.php kapali/engelli ise pes etmeden once dogrudan get.php M3U kapisi acik mi kontrol et!
      const getPhpFb = await fetchXtreamGetPhpM3uFallback(host, username, password, 7500);
      if (getPhpFb.ok && getPhpFb.text) {
        const parsedFb = parseSimpleM3uOnNode(getPhpFb.text);
        let fbProbe = null;
        if (shouldProbeStreams) {
          const liveCands = pickDispersedItems(
            parsedFb.liveItems.filter((it) => !isFakeSeparatorOrBannerTitle(it.name)),
            3,
          ).map((it) => ({
            name: it.name,
            ...(it.ext === 'm3u8' ? { m3u8Url: it.streamUrl } : { tsUrl: it.streamUrl }),
          }));
          const vodCands = pickDispersedItems(
            parsedFb.vodItems.filter((it) => !isFakeSeparatorOrBannerTitle(it.name)),
            3,
          ).map((it) => ({
            name: it.name,
            vodUrl: it.streamUrl,
          }));
          fbProbe = await runSequentialMultiCandidateProbe(liveCands, vodCands, 14500, 1);
        }

        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json({
          ok: true,
          reachable: true,
          active: true,
          status: 'M3U_FALLBACK',
          m3uFallbackUrl: getPhpFb.usedUrl,
          activeCons: 0,
          maxCons: 1,
          expAtMs: null,
          ...(fbProbe || {}),
        });
      }

      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({
        ok: true,
        reachable: false,
        active: false,
        status: 'Offline',
        cloudBlockedPossible: Boolean(apiRes.networkOrGeoBlocked || getPhpFb.networkOrGeoBlocked),
        error: apiRes.error || 'Sunucuya ulasilamadi',
      });
    }

    const uInfo = apiRes.data.user_info || {};
    const statusLower = String(uInfo.status || '').trim().toLowerCase();
    const explicitlyBadStatus =
      statusLower === 'expired' ||
      statusLower === 'banned' ||
      statusLower === 'disabled' ||
      statusLower === 'blocked';
    const auth =
      Number(uInfo.auth || 0) === 1 ||
      statusLower === 'active' ||
      (Boolean(apiRes.data.server_info) && uInfo.auth !== 0 && !explicitlyBadStatus);
    const rawStatus = String(uInfo.status || (auth ? 'Active' : 'Invalid'));
    const isActive = auth && !explicitlyBadStatus;
    const activeCons = Number.parseInt(String(uInfo.active_cons ?? '0'), 10) || 0;
    const maxCons = Math.max(1, Number.parseInt(String(uInfo.max_connections ?? '1'), 10) || 1);
    const expRaw = uInfo.exp_date ? Number.parseInt(String(uInfo.exp_date), 10) : 0;
    const expAtMs = expRaw > 100000000 ? expRaw * 1000 : null;
    const isExpiredByTime = expAtMs !== null && expAtMs < Date.now();
    const accountActive = isActive && !isExpiredByTime;
    const isSeatCurrentlyFull = accountActive && activeCons >= maxCons;

    let probeSummary = null;
    if (accountActive && shouldProbeStreams && apiRes.cleanHost) {
      const { liveCandidates, vodCandidates } = await collectXtreamDispersedProbeCandidates(
        apiRes.cleanHost,
        username,
        password,
      );
      const rawProbe = await runSequentialMultiCandidateProbe(
        liveCandidates,
        vodCandidates,
        15500,
        maxCons,
      );

      if (
        isSeatCurrentlyFull &&
        rawProbe.liveWorks !== true &&
        rawProbe.vodWorks !== true
      ) {
        // 1/1 koltuk o an baska bir istemcide doluysa "Yayin Kilitli" damgasi VURMA!
        probeSummary = {
          streamProbed: false,
          liveWorks: null,
          vodWorks: null,
          liveTestedCount: rawProbe.liveTestedCount,
          vodTestedCount: rawProbe.vodTestedCount,
          workingSampleName: '',
          probeUncertainReason: 'seat_busy',
        };
      } else {
        probeSummary = {
          ...rawProbe,
          ...(rawProbe.liveWorks !== true && rawProbe.vodWorks !== true
            ? { cloudBlockedPossible: true }
            : {}),
        };
      }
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

  // 2c. Tekil Favori Kanal / VOD Akis Canlilik Kontolu (?action=probe_stream&url=...&kind=live|vod)
  if (action === 'probe_stream') {
    const rawUrl = firstParam(req.query?.url);
    const kindParam = firstParam(req.query?.kind).toLowerCase();
    if (!/^https?:\/\//i.test(rawUrl)) {
      return res.status(200).json({ ok: true, playable: false, error: 'Gecersiz protokol.' });
    }
    try {
      const parsed = new URL(rawUrl);
      if (isPrivateHostname(parsed.hostname)) {
        return res.status(200).json({ ok: true, playable: false, error: 'Yerel ag engellendi.' });
      }
    } catch {
      return res.status(200).json({ ok: true, playable: false, error: 'Gecersiz URL.' });
    }

    const cleanP = rawUrl.split('?')[0].toLowerCase();
    const isVod =
      kindParam === 'vod' ||
      /\.(mp4|mkv|avi|mov|m4v|webm)$/.test(cleanP) ||
      cleanP.includes('/movie/') ||
      cleanP.includes('/series/');

    let playable = false;
    if (isVod) {
      playable = await verifyVodCandidatePlayable({ name: 'FavVod', vodUrl: rawUrl }, 5600);
    } else {
      const isTs = cleanP.endsWith('.ts') || /[?&](output|type)=ts/i.test(rawUrl);
      playable = await verifyLiveCandidatePlayable(
        {
          name: 'FavLive',
          ...(isTs ? { tsUrl: rawUrl } : { m3u8Url: rawUrl }),
        },
        5600,
      );
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: true,
      playable: Boolean(playable),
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

    const apiRes = await fetchXtreamJson(host, username, password, `action=${apiAction}`, 7500);
    if (!apiRes.ok || !Array.isArray(apiRes.data)) {
      if (kind !== 'series') {
        const fb = await fetchXtreamGetPhpM3uFallback(host, username, password, 7500);
        if (fb.ok && fb.text) {
          const parsedFb = parseSimpleM3uOnNode(fb.text);
          const targetKind = kind === 'live' ? 'live' : 'vod';
          const fbCats = Array.from(parsedFb.categoriesMap.values())
            .filter((c) => c.kind === targetKind)
            .map((c) => ({ id: c.id, name: c.name }));
          if (fbCats.length > 0) {
            res.setHeader('Cache-Control', 'no-store');
            return res.status(200).json({ ok: true, categories: fbCats });
          }
        }
      }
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

  // 4. Xtream Klasor Icerikleri (VOD Film | Dizi | Canli Kanal • Sayfalamali offset/limit Destekli)
  if (action === 'xtream_items') {
    const host = firstParam(req.query?.host);
    const username = firstParam(req.query?.username);
    const password = firstParam(req.query?.password);
    const kind = firstParam(req.query?.kind).toLowerCase();
    const categoryId = firstParam(req.query?.categoryId);
    const offsetRaw = Number.parseInt(firstParam(req.query?.offset) || '0', 10);
    const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? offsetRaw : 0;
    const defaultLimit =
      categoryId && categoryId !== 'all'
        ? kind === 'live'
          ? 1200
          : 7500
        : kind === 'live'
        ? 800
        : 2500;
    const limitRaw = Number.parseInt(firstParam(req.query?.limit) || String(defaultLimit), 10);
    const limit =
      Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(10000, limitRaw) : defaultLimit;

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

    const cleanHostCheck = normalizeServerHost(host);
    const rawCacheKey = `${cleanHostCheck}|${username}|${password}|${catQuery}`;
    const cachedRaw = xtreamCategoryItemsRawCache.get(rawCacheKey);

    let rawDataArray = null;
    let cleanHost = cleanHostCheck;

    if (cachedRaw && cachedRaw.expiresAt > Date.now()) {
      rawDataArray = cachedRaw.data;
      cleanHost = cachedRaw.cleanHost;
    } else {
      const apiRes = await fetchXtreamJson(host, username, password, catQuery, 8500);
      if (!apiRes.ok || !Array.isArray(apiRes.data)) {
        if (kind !== 'series') {
          const fb = await fetchXtreamGetPhpM3uFallback(host, username, password, 7500);
          if (fb.ok && fb.text) {
            const parsedFb = parseSimpleM3uOnNode(fb.text);
            const pool = kind === 'live' ? parsedFb.liveItems : parsedFb.vodItems;
            const filtered =
              categoryId && categoryId !== 'all'
                ? pool.filter((it) => it.group === categoryId)
                : pool;
            const pageSlice = filtered.slice(offset, offset + limit);
            res.setHeader('Cache-Control', 'no-store');
            return res.status(200).json({
              ok: true,
              totalAvailable: filtered.length,
              hasMore: offset + pageSlice.length < filtered.length,
              nextOffset: offset + pageSlice.length,
              items: pageSlice,
            });
          }
        }
        return res.status(200).json({
          ok: false,
          error: apiRes.error || 'Icerik listesi alinamadi.',
          items: [],
        });
      }
      rawDataArray = apiRes.data;
      cleanHost = apiRes.cleanHost;
      if (rawDataArray.length <= 80000) {
        if (xtreamCategoryItemsRawCache.size >= 12) {
          const oldest = xtreamCategoryItemsRawCache.keys().next().value;
          if (oldest) xtreamCategoryItemsRawCache.delete(oldest);
        }
        xtreamCategoryItemsRawCache.set(rawCacheKey, {
          data: rawDataArray,
          cleanHost,
          expiresAt: Date.now() + XTREAM_CATEGORY_CACHE_TTL_MS,
        });
      }
    }

    const sliced = rawDataArray.slice(offset, offset + limit);
    const nextOffset = offset + sliced.length;
    const hasMore = nextOffset < rawDataArray.length;

    // Klonlanmis / sahte tmdb_id korumasi:
    // Bazi Xtream (XUI.one) panellerde binlerce VOD filme ayni sablon tmdb_id (orn. "1" veya tek bir filmin ID'si)
    // basildigi icin farkli basliklarda tekrar eden sahte tmdb_id degerlerini tespit edip temizle!
    const poisonedTmdbIds = new Set(['0', '1']);
    if (kind !== 'live') {
      const titlesByTmdb = new Map();
      for (const r of sliced) {
        const tid = String(r?.tmdb || r?.tmdb_id || '').trim();
        if (!/^\d+$/.test(tid) || tid === '0' || tid === '1') continue;
        const baseName = String(r?.name || r?.title || '')
          .toLowerCase()
          .replace(/\b(4k|uhd|fhd|hd|1080p|720p|dublaj|altyazili|altyazi|dual|multi|tr)\b/gi, '')
          .replace(/[^a-z0-9ğüşıöç]+/gi, '')
          .slice(0, 32);
        if (!baseName) continue;
        let setForTid = titlesByTmdb.get(tid);
        if (!setForTid) {
          setForTid = new Set();
          titlesByTmdb.set(tid, setForTid);
        }
        setForTid.add(baseName);
        if (setForTid.size >= 2) {
          poisonedTmdbIds.add(tid);
        }
      }
    }

    const items = sliced
      .map((raw) => {
        if (kind === 'series') {
          const sid = String(raw?.series_id ?? '').trim();
          if (!sid) return null;
          const title = String(raw?.name || raw?.title || 'Dizi').trim();
          const ratingVal = Number.parseFloat(String(raw?.rating || '0'));
          const rawSeriesTmdb = String(raw?.tmdb || raw?.tmdb_id || '').trim();
          const safeSeriesTmdb =
            /^\d+$/.test(rawSeriesTmdb) && !poisonedTmdbIds.has(rawSeriesTmdb)
              ? rawSeriesTmdb
              : '';
          const inlineCast = String(raw?.cast || raw?.actors || '').trim();
          const inlineDirector = String(raw?.director || '').trim();
          const isAdultFlag =
            String(raw?.is_adult ?? '').trim() === '1' || raw?.is_adult === true;
          return {
            id: `series:${sid}`,
            seriesId: sid,
            kind: 'series',
            name: title,
            poster: String(raw?.cover || '').trim(),
            rating: ratingVal > 0 ? ratingVal.toFixed(1) : '',
            year: String(
              raw?.releaseDate || raw?.releasedate || raw?.release_date || raw?.year || '',
            ).slice(0, 4),
            ext: 'series',
            streamUrl: '',
            plot: String(raw?.plot || '').trim(),
            genre: String(raw?.genre || '').trim(),
            ...(inlineCast ? { cast: inlineCast } : {}),
            ...(inlineDirector ? { director: inlineDirector } : {}),
            ...(safeSeriesTmdb ? { tmdbId: safeSeriesTmdb } : {}),
            ...(isAdultFlag ? { isAdult: true } : {}),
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
        const inlinePlot = String(raw?.plot || raw?.description || '').trim();
        const inlineGenre = String(raw?.genre || raw?.category_name || '').trim();
        const inlineCast = String(raw?.cast || raw?.actors || '').trim();
        const inlineDirector = String(raw?.director || '').trim();
        const inlineTmdb = String(raw?.tmdb || raw?.tmdb_id || '').trim();
        const safeTmdb =
          /^\d+$/.test(inlineTmdb) && !poisonedTmdbIds.has(inlineTmdb) ? inlineTmdb : '';
        const rawYearStr = String(
          raw?.year || raw?.releasedate || raw?.release_date || raw?.releaseDate || '',
        ).trim();
        const yearMatch = rawYearStr.match(/\b(19\d{2}|20\d{2})\b/);
        const resolvedYear = yearMatch ? yearMatch[1] : rawYearStr.slice(0, 4);
        const isAdultFlag =
          String(raw?.is_adult ?? '').trim() === '1' || raw?.is_adult === true;
        return {
          id: `vod:${streamId}`,
          kind: 'vod',
          name: title,
          poster: String(raw?.stream_icon || raw?.cover || '').trim(),
          rating: ratingVal > 0 ? ratingVal.toFixed(1) : '',
          year: /^\d{4}$/.test(resolvedYear) ? resolvedYear : '',
          ext,
          streamUrl: `${cleanHost}/movie/${encodeURIComponent(username)}/${encodeURIComponent(
            password,
          )}/${streamId}.${ext}`,
          ...(inlinePlot ? { plot: inlinePlot } : {}),
          ...(inlineGenre ? { genre: inlineGenre } : {}),
          ...(inlineCast ? { cast: inlineCast } : {}),
          ...(inlineDirector ? { director: inlineDirector } : {}),
          ...(safeTmdb ? { tmdbId: safeTmdb } : {}),
          ...(isAdultFlag ? { isAdult: true } : {}),
        };
      })
      .filter(Boolean);

    res.setHeader('Cache-Control', 'public, max-age=180');
    return res.status(200).json({
      ok: true,
      totalAvailable: rawDataArray.length,
      hasMore,
      nextOffset,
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
              ...(raw?.plot || raw?.description
                ? { plot: String(raw.plot || raw.description).trim() }
                : {}),
              ...(/^\d+$/.test(String(raw?.tmdb || raw?.tmdb_id || '').trim()) &&
              String(raw?.tmdb || raw?.tmdb_id || '').trim() !== '0'
                ? { tmdbId: String(raw?.tmdb || raw?.tmdb_id).trim() }
                : {}),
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

  // 4c. Xtream Tekil VOD Film Detayi (Konu / Oyuncular / Yonetmen / Sure / TMDB ID)
  if (action === 'vod_info') {
    const host = firstParam(req.query?.host);
    const username = firstParam(req.query?.username);
    const password = firstParam(req.query?.password);
    const rawVodId = firstParam(req.query?.vodId).replace(/^vod:/i, '').trim();

    if (!rawVodId) {
      return res.status(200).json({ ok: false, error: 'vodId gerekli.' });
    }

    const apiRes = await fetchXtreamJson(
      host,
      username,
      password,
      `action=get_vod_info&vod_id=${encodeURIComponent(rawVodId)}`,
      6500,
    );

    if (!apiRes.ok || !apiRes.data || typeof apiRes.data !== 'object') {
      return res.status(200).json({
        ok: false,
        error: apiRes.error || 'VOD detayi alinamadi.',
      });
    }

    const info = apiRes.data.info || {};
    const movieData = apiRes.data.movie_data || {};
    const rawTmdb = String(info.tmdb_id || movieData.tmdb_id || '').trim();
    const rawRating = Number.parseFloat(String(info.rating || '0'));

    res.setHeader('Cache-Control', 'public, max-age=1800');
    return res.status(200).json({
      ok: true,
      info: {
        title: String(info.name || movieData.name || '').trim(),
        originalTitle: String(info.o_name || '').trim(),
        plot: String(info.plot || info.description || '').trim(),
        cast: String(info.actors || info.cast || '').trim(),
        director: String(info.director || '').trim(),
        genre: String(info.genre || '').trim(),
        duration: String(info.duration || '').trim(),
        year: String(info.releasedate || info.release_date || '').slice(0, 4),
        rating: rawRating > 0 ? rawRating.toFixed(1) : '',
        country: String(info.country || '').trim(),
        tmdbId: /^\d+$/.test(rawTmdb) && rawTmdb !== '0' ? rawTmdb : '',
        poster: String(info.movie_image || info.cover_big || '').trim(),
        backdrop: Array.isArray(info.backdrop_path)
          ? String(info.backdrop_path[0] || '').trim()
          : typeof info.backdrop_path === 'string'
          ? info.backdrop_path.trim()
          : '',
      },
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

  // 7. Standart STB / Ministra Portal Canlilik, Coklu Cihaz Profili Havuzu & Yayin Dogrulamasi
  if (action === 'check_portal') {
    const rawPortal = firstParam(req.query?.portal) || firstParam(req.query?.host);
    const rawMacs = firstParam(req.query?.macs) || firstParam(req.query?.mac);
    const shouldProbe = firstParam(req.query?.probe) === '1';

    const epInfo = resolvePortalEndpointsIptvNode(rawPortal);
    const macList = parseMacListIptvNode(rawMacs);

    if (!epInfo || macList.length === 0) {
      return res.status(200).json({
        ok: true,
        reachable: false,
        active: false,
        status: 'Invalid',
        workingMacs: [],
        totalMacs: macList.length,
        error: 'Gecerli portal adresi ve en az 1 cihaz kimligi (MAC) gerekli.',
      });
    }

    const workingSessions = [];
    let latestExpAtMs = null;
    let sawExpiredOnly = false;

    // En fazla 12 profili 3'erli gruplar halinde hizli dogrula; 6 aktif profil bulundugunda erken bitir
    const toTest = macList.slice(0, 12);
    const untestedTail = macList.slice(12);
    const BATCH = 3;

    for (let i = 0; i < toTest.length; i += BATCH) {
      const slice = toTest.slice(i, i + BATCH);
      const batchOut = await Promise.all(
        slice.map((m) => authenticateSinglePortalMac(epInfo, m, false)),
      );
      for (const r of batchOut) {
        if (r && r.ok) {
          workingSessions.push(r);
          if (r.expAtMs && (!latestExpAtMs || r.expAtMs > latestExpAtMs)) {
            latestExpAtMs = r.expAtMs;
          }
        } else if (r && r.expired) {
          sawExpiredOnly = true;
        }
      }
      if (workingSessions.length >= 6) {
        break;
      }
    }

    if (workingSessions.length === 0) {
      return res.status(200).json({
        ok: true,
        reachable: sawExpiredOnly,
        active: false,
        status: sawExpiredOnly ? 'Expired' : 'Offline',
        workingMacs: [],
        totalMacs: macList.length,
        activeCons: 0,
        maxCons: macList.length,
        expAtMs: null,
      });
    }

    const verifiedMacs = workingSessions.map((s) => s.mac);
    // Test edilmemis kuyruk profilleri varsa en sona yedek olarak ekle
    const orderedMacPool = Array.from(new Set([...verifiedMacs, ...untestedTail]));

    let probeSummary = null;
    if (shouldProbe) {
      const primarySess = workingSessions[0];
      const [liveListRes, vodListRes] = await Promise.all([
        callPortalRpcNode(
          primarySess.apiEndpoint,
          primarySess.refererDir,
          primarySess.mac,
          primarySess.token,
          { type: 'itv', action: 'get_ordered_list', genre: '*', p: '1', sortby: 'number' },
          4500,
        ),
        callPortalRpcNode(
          primarySess.apiEndpoint,
          primarySess.refererDir,
          primarySess.mac,
          primarySess.token,
          { type: 'vod', action: 'get_ordered_list', category: '*', p: '1', sortby: 'added' },
          4500,
        ),
      ]);

      const rawLiveData = Array.isArray(liveListRes.data?.js?.data)
        ? liveListRes.data.js.data.filter(
            (item) => item?.cmd && !isFakeSeparatorOrBannerTitle(item?.name),
          )
        : [];
      const rawVodData = Array.isArray(vodListRes.data?.js?.data)
        ? vodListRes.data.js.data.filter(
            (item) =>
              item?.cmd &&
              String(item?.is_series || '0') !== '1' &&
              !isFakeSeparatorOrBannerTitle(item?.name),
          )
        : [];

      const pickedLives = pickDispersedItems(rawLiveData, 4);
      const pickedVods = pickDispersedItems(rawVodData, 4);

      const liveCandidates = [];
      for (const lv of pickedLives) {
        const cr = await callPortalRpcNode(
          primarySess.apiEndpoint,
          primarySess.refererDir,
          primarySess.mac,
          primarySess.token,
          { type: 'itv', action: 'create_link', cmd: lv.cmd },
          3600,
        );
        const link = cleanPortalCreatedUrl(cr.data?.js?.cmd || cr.data?.js?.url || lv.cmd);
        if (link && /^https?:\/\//i.test(link) && !isPrivateHostname(new URL(link).hostname)) {
          const isHls = /\.m3u8(\?|$)/i.test(link) || /extension=m3u8/i.test(link);
          liveCandidates.push({
            name: String(lv.name || 'Portal Canli').trim(),
            ...(isHls ? { m3u8Url: link } : { tsUrl: link }),
          });
        }
        if (liveCandidates.length >= 3) break;
      }

      const vodCandidates = [];
      for (const vd of pickedVods) {
        const cr = await callPortalRpcNode(
          primarySess.apiEndpoint,
          primarySess.refererDir,
          primarySess.mac,
          primarySess.token,
          { type: 'vod', action: 'create_link', cmd: vd.cmd },
          3600,
        );
        const link = cleanPortalCreatedUrl(cr.data?.js?.cmd || cr.data?.js?.url || vd.cmd);
        if (link && /^https?:\/\//i.test(link) && !isPrivateHostname(new URL(link).hostname)) {
          vodCandidates.push({
            name: String(vd.name || 'Portal VOD').trim(),
            vodUrl: link,
          });
        }
        if (vodCandidates.length >= 3) break;
      }

      probeSummary = await runSequentialMultiCandidateProbe(
        liveCandidates,
        vodCandidates,
        7800,
      );
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: true,
      reachable: true,
      active: true,
      status: 'Active',
      canonicalPortalUrl: epInfo.canonicalPortalUrl,
      workingMacs: orderedMacPool,
      verifiedMacCount: verifiedMacs.length,
      totalMacs: macList.length,
      activeCons: 0,
      maxCons: Math.max(1, verifiedMacs.length),
      expAtMs: latestExpAtMs,
      ...(probeSummary || {}),
    });
  }

  // 8. STB Portal Klasor / Kategori Listesi (live | vod | series)
  if (action === 'portal_categories') {
    const rawPortal = firstParam(req.query?.portal);
    const macList = parseMacListIptvNode(firstParam(req.query?.macs));
    const kind = firstParam(req.query?.kind).toLowerCase() || 'vod';

    const sess = await getFirstActivePortalSession(rawPortal, macList);
    if (!sess) {
      return res.status(200).json({
        ok: false,
        error: 'Portal oturumu acilamadi (aktif profil bulunamadi).',
        categories: [],
      });
    }

    let rawCats = [];
    if (kind === 'live') {
      if (Array.isArray(sess.genres) && sess.genres.length > 0) {
        rawCats = sess.genres;
      } else {
        const gRes = await callPortalRpcNode(
          sess.apiEndpoint,
          sess.refererDir,
          sess.mac,
          sess.token,
          { type: 'itv', action: 'get_genres' },
          5500,
        );
        rawCats = Array.isArray(gRes.data?.js) ? gRes.data.js : [];
      }
    } else if (kind === 'series') {
      const sRes = await callPortalRpcNode(
        sess.apiEndpoint,
        sess.refererDir,
        sess.mac,
        sess.token,
        { type: 'series', action: 'get_categories' },
        5500,
      );
      rawCats = Array.isArray(sRes.data?.js) ? sRes.data.js : [];
      if (rawCats.length === 0) {
        const vRes = await callPortalRpcNode(
          sess.apiEndpoint,
          sess.refererDir,
          sess.mac,
          sess.token,
          { type: 'vod', action: 'get_categories' },
          5500,
        );
        rawCats = Array.isArray(vRes.data?.js) ? vRes.data.js : [];
      }
    } else {
      const vRes = await callPortalRpcNode(
        sess.apiEndpoint,
        sess.refererDir,
        sess.mac,
        sess.token,
        { type: 'vod', action: 'get_categories' },
        5500,
      );
      rawCats = Array.isArray(vRes.data?.js) ? vRes.data.js : [];
    }

    const categories = rawCats
      .map((c) => ({
        id: String(c?.id ?? '').trim(),
        name: String(c?.title ?? c?.name ?? '').trim(),
      }))
      .filter((c) => Boolean(c.id && c.name && c.id !== '*' && c.name.toLowerCase() !== 'all'));

    if (categories.length === 0) {
      categories.push({ id: '*', name: 'Tum Icerikler' });
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ ok: true, categories });
  }

  // 9. STB Portal Klasor Icerikleri (live | vod | series • Gercek Sayfalama + Basa Sarma / Tekrar Korumali!)
  if (action === 'portal_items') {
    const rawPortal = firstParam(req.query?.portal);
    const macList = parseMacListIptvNode(firstParam(req.query?.macs));
    const kind = firstParam(req.query?.kind).toLowerCase() || 'vod';
    const categoryId = firstParam(req.query?.categoryId) || '*';
    const startPageRaw = Number.parseInt(firstParam(req.query?.startPage) || '1', 10);
    const startPage = Number.isFinite(startPageRaw) && startPageRaw >= 1 ? startPageRaw : 1;
    const pagesToFetchRaw = Number.parseInt(firstParam(req.query?.pages) || '8', 10);
    const pagesToFetch =
      Number.isFinite(pagesToFetchRaw) && pagesToFetchRaw >= 1
        ? Math.min(12, pagesToFetchRaw)
        : 8;

    const sess = await getFirstActivePortalSession(rawPortal, macList);
    if (!sess) {
      return res.status(200).json({
        ok: false,
        error: 'Portal oturumu acilamadi.',
        items: [],
      });
    }

    const portalOrigin = new URL(sess.canonicalPortalUrl).origin;
    const activeMacsForStream = [sess.mac, ...macList.filter((m) => m !== sess.mac)].slice(0, 8);

    // KRITIK: Ust duzey VOD/Dizi listesinde movie_id=0 / season_id=0 GONDERME!
    // StreamCreed / XUI tabanli portallarda movie_id parametresi isset() kontrolune takilip
    // p (sayfa) numarasini yok sayarak surekli 1. sayfayi (basa sararak) donduruyordu!
    const fetchPage = async (rpcType, pageNum) => {
      const params =
        rpcType === 'itv'
          ? {
              type: 'itv',
              action: 'get_ordered_list',
              genre: categoryId === 'all' ? '*' : categoryId,
              force_ch_link_check: '0',
              p: String(pageNum),
              page: String(pageNum),
              sortby: 'number',
            }
          : {
              type: rpcType,
              action: 'get_ordered_list',
              category: categoryId === 'all' ? '*' : categoryId,
              p: String(pageNum),
              page: String(pageNum),
              sortby: 'added',
            };
      return callPortalRpcNode(
        sess.apiEndpoint,
        sess.refererDir,
        sess.mac,
        sess.token,
        params,
        6200,
      );
    };

    const getRawSignature = (raw) => {
      const idPart = String(raw?.id ?? '').trim();
      const cmdPart = String(raw?.cmd ?? '').trim();
      const namePart = String(raw?.name || raw?.o_name || '').trim();
      return `${idPart}|${cmdPart || namePart}`;
    };

    let targetRpcType = kind === 'live' ? 'itv' : kind === 'series' ? 'series' : 'vod';
    let firstRes = await fetchPage(targetRpcType, startPage);
    let firstData = Array.isArray(firstRes.data?.js?.data) ? firstRes.data.js.data : [];

    if (kind === 'series' && firstData.length === 0) {
      targetRpcType = 'vod';
      firstRes = await fetchPage('vod', startPage);
      firstData = Array.isArray(firstRes.data?.js?.data) ? firstRes.data.js.data : [];
    }

    const totalItems = Number(firstRes.data?.js?.total_items ?? firstData.length);
    const perPage = Math.max(
      1,
      Number(firstRes.data?.js?.max_page_items ?? (firstData.length || 14)),
    );
    const totalPages = Math.max(1, Math.ceil(totalItems / perPage));

    const seenSignatures = new Set();
    const combinedRaw = [];

    for (const row of firstData) {
      const sig = getRawSignature(row);
      if (!seenSignatures.has(sig)) {
        seenSignatures.add(sig);
        combinedRaw.push(row);
      }
    }

    // Sayfalama p=1'i tekrar mi donduruyor (basa sarma bug'i) kontrol etmek icin startPage > 1 ise p=1 imzasini da cikar
    if (startPage > 1 && combinedRaw.length > 0) {
      const p1Check = await fetchPage(targetRpcType, 1);
      const p1Rows = Array.isArray(p1Check.data?.js?.data) ? p1Check.data.js.data : [];
      if (p1Rows.length > 0) {
        const p1Sigs = new Set(p1Rows.map((r) => getRawSignature(r)));
        const nonRepeating = combinedRaw.filter((r) => !p1Sigs.has(getRawSignature(r)));
        if (nonRepeating.length === 0) {
          // Portal sayfa parametresini desteklemiyor ve 1. sayfaya basa sardi! Bos dondur ve hasMore=false yap!
          res.setHeader('Cache-Control', 'no-store');
          return res.status(200).json({
            ok: true,
            totalAvailable: totalItems,
            hasMore: false,
            nextPortalPage: null,
            items: [],
          });
        }
      }
    }

    const lastTargetPage = Math.min(totalPages, startPage + pagesToFetch - 1);
    let highestValidPage = startPage;
    let portalWrappedOrStopped = firstData.length === 0 || startPage >= totalPages;

    // 4'erli kontrollu dalgalar halinde sonraki sayfalari cek; eger bir sayfa hic yeni kayit getirmezse (basa sardiysa) aninda dur!
    const WAVE_SIZE = 4;
    for (
      let waveStart = startPage + 1;
      waveStart <= lastTargetPage && !portalWrappedOrStopped;
      waveStart += WAVE_SIZE
    ) {
      const waveEnd = Math.min(lastTargetPage, waveStart + WAVE_SIZE - 1);
      const pageNums = [];
      for (let pNum = waveStart; pNum <= waveEnd; pNum += 1) {
        pageNums.push(pNum);
      }

      const waveResults = await Promise.all(
        pageNums.map((pNum) => fetchPage(targetRpcType, pNum)),
      );

      for (let wIdx = 0; wIdx < waveResults.length; wIdx += 1) {
        const pageNum = pageNums[wIdx];
        const rows = Array.isArray(waveResults[wIdx].data?.js?.data)
          ? waveResults[wIdx].data.js.data
          : [];
        if (rows.length === 0) {
          portalWrappedOrStopped = true;
          break;
        }

        let addedFromThisPage = 0;
        for (const row of rows) {
          const sig = getRawSignature(row);
          if (!seenSignatures.has(sig)) {
            seenSignatures.add(sig);
            combinedRaw.push(row);
            addedFromThisPage += 1;
          }
        }

        // Eger gelen sayfadaki tum filmler zaten mevcutsa portal 1. sayfaya basa sarmis demektir -> ANINDA DUR!
        if (addedFromThisPage === 0) {
          portalWrappedOrStopped = true;
          break;
        }
        highestValidPage = pageNum;
      }
    }

    const hasMorePortalPages = !portalWrappedOrStopped && highestValidPage < totalPages;
    const nextPortalPage = hasMorePortalPages ? highestValidPage + 1 : null;

    const items = combinedRaw
      .map((raw, idx) => {
        const itemId = String(raw?.id ?? idx).trim();
        const title = String(raw?.name || raw?.o_name || '').trim();
        if (!title) return null;

        const poster = resolvePortalPosterUrl(
          raw?.screenshot_uri || raw?.logo || raw?.pic || '',
          portalOrigin,
        );
        const rawCmd = String(raw?.cmd || '').trim();
        const isSeriesFlag =
          kind === 'series' ||
          String(raw?.is_series || '0') === '1' ||
          targetRpcType === 'series';

        if (kind === 'series' && targetRpcType === 'vod' && String(raw?.is_series || '0') !== '1') {
          return null;
        }

        if (isSeriesFlag && kind !== 'live') {
          const encodedSeriesToken = toB64UrlNode(
            JSON.stringify({
              id: itemId,
              rpcType: targetRpcType,
              cmd: rawCmd,
            }),
          );
          const ratingNum = Number.parseFloat(
            String(raw?.rating_imdb || raw?.rating_kinopoisk || '0'),
          );
          return {
            id: `pseries:${itemId}`,
            seriesId: encodedSeriesToken,
            kind: 'series',
            name: title,
            poster,
            rating: ratingNum > 0 ? ratingNum.toFixed(1) : '',
            year: String(raw?.year || '').slice(0, 4),
            ext: 'series',
            streamUrl: '',
            plot: String(raw?.description || '').trim(),
            genre: String(raw?.genres_str || '').trim(),
          };
        }

        if (!rawCmd) return null;

        if (kind === 'live') {
          const urls = buildPortalTunnelUrlsForItem({
            canonicalPortalUrl: sess.canonicalPortalUrl,
            macList: activeMacsForStream,
            kind: 'itv',
            rawCmd,
          });
          return {
            id: `plive:${itemId}`,
            kind: 'live',
            name: title,
            poster,
            rating: '',
            year: '',
            ext: 'ts',
            streamUrl: urls.streamUrl,
            fallbackTsUrl: urls.fallbackTsUrl,
          };
        }

        const vodUrls = buildPortalTunnelUrlsForItem({
          canonicalPortalUrl: sess.canonicalPortalUrl,
          macList: activeMacsForStream,
          kind: 'vod',
          rawCmd,
        });
        const ratingNum = Number.parseFloat(
          String(raw?.rating_imdb || raw?.rating_kinopoisk || '0'),
        );
        const portalActors = String(raw?.actors || '').trim();
        const portalDirector = String(raw?.director || '').trim();
        const portalGenre = String(raw?.genres_str || '').trim();
        return {
          id: `pvod:${itemId}`,
          kind: 'vod',
          name: title,
          poster,
          rating: ratingNum > 0 ? ratingNum.toFixed(1) : '',
          year: String(raw?.year || '').slice(0, 4),
          ext: 'mp4',
          streamUrl: vodUrls.streamUrl,
          plot: String(raw?.description || '').trim(),
          ...(portalGenre ? { genre: portalGenre } : {}),
          ...(portalActors ? { cast: portalActors } : {}),
          ...(portalDirector ? { director: portalDirector } : {}),
        };
      })
      .filter(Boolean);

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: true,
      totalAvailable: hasMorePortalPages ? totalItems : Math.max(combinedRaw.length, items.length),
      hasMore: hasMorePortalPages,
      nextPortalPage,
      items,
    });
  }

  // 10. STB Portal Dizi Sezon & Bolum Detayi
  if (action === 'portal_series_info') {
    const rawPortal = firstParam(req.query?.portal);
    const macList = parseMacListIptvNode(firstParam(req.query?.macs));
    const seriesToken = firstParam(req.query?.seriesId);

    const sess = await getFirstActivePortalSession(rawPortal, macList);
    if (!sess || !seriesToken) {
      return res.status(200).json({
        ok: false,
        error: 'Portal oturumu veya dizi kimligi alinamadi.',
        episodes: [],
      });
    }

    let movieId = seriesToken;
    let preferredRpcType = 'series';
    let fallbackCmd = '';

    try {
      const padded = seriesToken.replace(/-/g, '+').replace(/_/g, '/');
      const padLen = (4 - (padded.length % 4)) % 4;
      const decoded = JSON.parse(
        Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf-8'),
      );
      if (decoded && decoded.id) {
        movieId = String(decoded.id);
        preferredRpcType = decoded.rpcType === 'vod' ? 'vod' : 'series';
        fallbackCmd = String(decoded.cmd || '');
      }
    } catch {
      // Raw numeric seriesId
    }

    const activeMacsForStream = [sess.mac, ...macList.filter((m) => m !== sess.mac)].slice(0, 8);
    const sRes = await callPortalRpcNode(
      sess.apiEndpoint,
      sess.refererDir,
      sess.mac,
      sess.token,
      {
        type: preferredRpcType,
        action: 'get_ordered_list',
        movie_id: movieId,
        season_id: '0',
        episode_id: '0',
        p: '1',
      },
      6200,
    );

    const rows = Array.isArray(sRes.data?.js?.data) ? sRes.data.js.data : [];
    const episodes = [];

    for (const row of rows) {
      const sNum =
        Number.parseInt(
          String(row?.season_number || (String(row?.name || '').match(/(\d+)/)?.[1] ?? '1')),
          10,
        ) || 1;
      const rowCmd = String(row?.cmd || fallbackCmd || `/media/file_${row?.id}.mpg`).trim();
      const epNumbers = Array.isArray(row?.series) ? row.series : [];

      if (epNumbers.length > 0) {
        for (const rawEp of epNumbers) {
          const epNum = Number.parseInt(String(rawEp), 10) || 1;
          const built = buildPortalTunnelUrlsForItem({
            canonicalPortalUrl: sess.canonicalPortalUrl,
            macList: activeMacsForStream,
            kind: 'vod',
            rawCmd: rowCmd,
            episodeNum: epNum,
          });
          episodes.push({
            id: `${row?.id || sNum}-${epNum}`,
            season: sNum,
            episode: epNum,
            title: `${epNum}. Bolum`,
            ext: 'mp4',
            streamUrl: built.streamUrl,
          });
        }
      } else if (rowCmd) {
        const epNum = Number.parseInt(String(row?.episode_number || '1'), 10) || 1;
        const built = buildPortalTunnelUrlsForItem({
          canonicalPortalUrl: sess.canonicalPortalUrl,
          macList: activeMacsForStream,
          kind: 'vod',
          rawCmd: rowCmd,
        });
        episodes.push({
          id: `${row?.id || sNum}-${epNum}`,
          season: sNum,
          episode: epNum,
          title: String(row?.name || `${epNum}. Bolum`).trim(),
          ext: 'mp4',
          streamUrl: built.streamUrl,
        });
      }
    }

    episodes.sort((a, b) => (a.season !== b.season ? a.season - b.season : a.episode - b.episode));

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: true,
      episodes,
    });
  }

  // 11. STB Portal Sunucu Geneli Akilli Arama (Canli + VOD + Dizi • TR Oncelikli)
  if (action === 'portal_search') {
    const rawPortal = firstParam(req.query?.portal);
    const macList = parseMacListIptvNode(firstParam(req.query?.macs));
    const rawQuery = firstParam(req.query?.q);
    const scope = firstParam(req.query?.scope).toLowerCase() || 'all';

    const foldedQuery = foldTrSearchTextNode(rawQuery);
    const clauses = buildSmartSearchClausesNode(rawQuery);
    if (!foldedQuery || clauses.length === 0) {
      return res.status(200).json({ ok: true, totalMatched: 0, items: [] });
    }

    const sess = await getFirstActivePortalSession(rawPortal, macList);
    if (!sess) {
      return res.status(200).json({
        ok: false,
        error: 'Portal oturumu acilamadi.',
        items: [],
      });
    }

    const portalOrigin = new URL(sess.canonicalPortalUrl).origin;
    const activeMacsForStream = [sess.mac, ...macList.filter((m) => m !== sess.mac)].slice(0, 8);

    // Eger kullanici LOTR gibi bir kisaltma arattiysa portalin kendi search parametresine tum karsiliklari sor
    const searchTerms = [rawQuery.trim()];
    for (const grp of SEARCH_ALIAS_GROUPS_NODE) {
      const allForms = [...grp.shortTokens, ...grp.phrases];
      if (allForms.includes(foldedQuery)) {
        for (const ph of grp.phrases) {
          if (!searchTerms.includes(ph)) searchTerms.push(ph);
        }
        break;
      }
    }

    const rpcTypes =
      scope === 'live'
        ? ['itv']
        : scope === 'vod'
        ? ['vod']
        : scope === 'series'
        ? ['series', 'vod']
        : ['itv', 'vod', 'series'];

    const tasks = [];
    for (const term of searchTerms.slice(0, 3)) {
      for (const rt of rpcTypes) {
        tasks.push(
          callPortalRpcNode(
            sess.apiEndpoint,
            sess.refererDir,
            sess.mac,
            sess.token,
            rt === 'itv'
              ? { type: 'itv', action: 'get_ordered_list', genre: '*', search: term, p: '1' }
              : { type: rt, action: 'get_ordered_list', category: '*', search: term, p: '1' },
            5500,
          ).then((r) => ({ rpcType: rt, data: Array.isArray(r.data?.js?.data) ? r.data.js.data : [] })),
        );
      }
    }

    const taskOutputs = await Promise.all(tasks);
    const scoredMatches = [];
    const seenIds = new Set();

    for (const out of taskOutputs) {
      for (const raw of out.data) {
        const rawId = String(raw?.id ?? '').trim();
        const title = String(raw?.name || raw?.o_name || '').trim();
        if (!rawId || !title || isFakeSeparatorOrBannerTitle(title)) continue;

        const uniqKey = `${out.rpcType}:${rawId}`;
        if (seenIds.has(uniqKey)) continue;
        seenIds.add(uniqKey);

        const catName = String(raw?.genres_str || '').trim();
        const matchScore = scoreSmartSearchMatchNode(title, catName, clauses, foldedQuery);
        const effectiveScore = matchScore > 0 ? matchScore : 60;
        const isTr = isTurkishStreamOrCategoryNode(title, catName);
        const poster = resolvePortalPosterUrl(
          raw?.screenshot_uri || raw?.logo || raw?.pic || '',
          portalOrigin,
        );
        const rawCmd = String(raw?.cmd || '').trim();
        const isSeriesItem =
          out.rpcType === 'series' || String(raw?.is_series || '0') === '1';

        if (scope === 'series' && !isSeriesItem) continue;
        if (scope === 'vod' && isSeriesItem) continue;

        if (out.rpcType === 'itv') {
          if (!rawCmd) continue;
          const urls = buildPortalTunnelUrlsForItem({
            canonicalPortalUrl: sess.canonicalPortalUrl,
            macList: activeMacsForStream,
            kind: 'itv',
            rawCmd,
          });
          scoredMatches.push({
            isTr,
            matchScore: effectiveScore,
            item: {
              id: `plive:${rawId}`,
              kind: 'live',
              name: title,
              poster,
              rating: '',
              year: '',
              ext: 'ts',
              streamUrl: urls.streamUrl,
              fallbackTsUrl: urls.fallbackTsUrl,
              group: catName,
            },
          });
        } else if (isSeriesItem) {
          const encodedSeriesToken = toB64UrlNode(
            JSON.stringify({
              id: rawId,
              rpcType: out.rpcType,
              cmd: rawCmd,
            }),
          );
          const ratingNum = Number.parseFloat(
            String(raw?.rating_imdb || raw?.rating_kinopoisk || '0'),
          );
          scoredMatches.push({
            isTr,
            matchScore: effectiveScore,
            item: {
              id: `pseries:${rawId}`,
              seriesId: encodedSeriesToken,
              kind: 'series',
              name: title,
              poster,
              rating: ratingNum > 0 ? ratingNum.toFixed(1) : '',
              year: String(raw?.year || '').slice(0, 4),
              ext: 'series',
              streamUrl: '',
              group: catName,
              plot: String(raw?.description || '').trim(),
              genre: catName,
            },
          });
        } else if (rawCmd) {
          const vodUrls = buildPortalTunnelUrlsForItem({
            canonicalPortalUrl: sess.canonicalPortalUrl,
            macList: activeMacsForStream,
            kind: 'vod',
            rawCmd,
          });
          const ratingNum = Number.parseFloat(
            String(raw?.rating_imdb || raw?.rating_kinopoisk || '0'),
          );
          scoredMatches.push({
            isTr,
            matchScore: effectiveScore,
            item: {
              id: `pvod:${rawId}`,
              kind: 'vod',
              name: title,
              poster,
              rating: ratingNum > 0 ? ratingNum.toFixed(1) : '',
              year: String(raw?.year || '').slice(0, 4),
              ext: 'mp4',
              streamUrl: vodUrls.streamUrl,
              group: catName,
            },
          });
        }
      }
    }

    scoredMatches.sort((a, b) => {
      const trDiff = (b.isTr ? 1 : 0) - (a.isTr ? 1 : 0);
      if (trDiff !== 0) return trDiff;
      return b.matchScore - a.matchScore;
    });

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: true,
      totalMatched: scoredMatches.length,
      items: scoredMatches.slice(0, 140).map((entry) => entry.item),
    });
  }

  return res.status(400).json({ ok: false, error: 'Bilinmeyen IPTV API aksiyonu.' });
}
