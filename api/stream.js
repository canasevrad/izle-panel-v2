/**
 * İzle Panel V2 — Dahili Vercel Node.js HTTPS & Tüm Portlar (:8008 / :8080 / :25461) Yayın Tüneli
 *
 * Ne İşe Yarar?
 * 1. Huhu'nun BEIN SPORTS 1 50 FPS gibi kanallarda döndürdüğü şifresiz (http://...:8008/sunshine/...)
 *    adreslerini (Cloudflare Worker'ın :8008 port kısıtına ve tarayıcıların Mixed Content engeline
 *    takılmadan) güvenli HTTPS üzerinden PC, telefon ve LG OLED TV'ye aktarır.
 * 2. Herhangi bir harici şifresiz http://.m3u8 / .ts veya CORS/Referer kilitli yayını HTTPS'e çevirir.
 * 3. Kalıcı Huhu kanalları için (?mode=play&domain=huhu.to&id=...) ~1 saatlik token süresini arka planda
 *    otomatik yeniler.
 * 4. ?mode=probe ucu ile :8008 portlu HTTP kanallarda bile 50/60 FPS MPEG-TS PTS ölçümü yapar.
 */

const ALLOWED_HUHU_DOMAINS = new Set(['huhu.to', 'oha.to', 'kool.to', 'vavoo.to']);
const MIRROR_ROTATION = ['huhu.to', 'kool.to', 'vavoo.to', 'oha.to'];
const CF_SAFE_PORTS = new Set([
  '',
  '80',
  '443',
  '8080',
  '8443',
  '2052',
  '2053',
  '2082',
  '2083',
  '2086',
  '2087',
  '2095',
  '2096',
]);

import crypto from 'node:crypto';

export const config = {
  maxDuration: 60,
};

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const VLC_USER_AGENT = 'VLC/3.0.20 LibVLC/3.0.20';

const tokenCache = new Map();
const probeCache = new Map();
const liveSessionCache = new Map();
const prefetchedPlaylistCache = new Map();
const consumedFreshSidSet = new Set();
const portalEndpointCache = new Map();
const portalSessionCache = new Map();
const portalResolvedLinkCache = new Map();
const PROBE_CACHE_TTL_MS = 45 * 1000;
const PROBE_MAX_TS_BYTES = 420 * 1024;
const PROBE_TARGET_PTS_SAMPLES = 20;
const INITIAL_VOD_PROBE_CHUNK_BYTES = 1024 * 1024;
const STREAM_VOD_RANGE_CHUNK_BYTES = 4 * 1024 * 1024;
const LIVE_TS_GRACEFUL_SLICE_MS = 47 * 1000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toB64Url(input) {
  return Buffer.from(String(input), 'utf-8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function fromB64Url(b64url) {
  const padded = String(b64url).replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf-8');
}

function firstQueryParam(val) {
  if (Array.isArray(val)) return String(val[0] || '').trim();
  return typeof val === 'string' ? val.trim() : '';
}

function sanitizeHuhuDomain(raw) {
  const clean = String(raw || 'huhu.to')
    .trim()
    .toLowerCase()
    .replace(/^www\d*\./, '');
  return ALLOWED_HUHU_DOMAINS.has(clean) ? clean : 'huhu.to';
}

function isPrivateOrBlockedHostname(hostname) {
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

  const ipv4Match = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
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

function isPublicFetchableUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !/^https?:\/\//i.test(rawUrl.trim())) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (isPrivateOrBlockedHostname(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

function isCloudflareSafePortUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl.trim());
    return CF_SAFE_PORTS.has(parsed.port);
  } catch {
    return false;
  }
}

function getSelfOrigin(req) {
  const protoHeader = String(req.headers['x-forwarded-proto'] || 'https')
    .split(',')[0]
    .trim();
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  if (!hostHeader) return '';
  const proto =
    hostHeader.startsWith('localhost') || hostHeader.startsWith('127.0.0.1')
      ? 'http'
      : protoHeader || 'https';
  return `${proto}://${hostHeader}`;
}

function mergeSetCookiesOnNode(headers, existingCookie = '') {
  const map = new Map();
  if (existingCookie) {
    for (const part of existingCookie.split(';')) {
      const eq = part.indexOf('=');
      if (eq > 0) map.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
    }
  }
  let list = [];
  if (headers && typeof headers.getSetCookie === 'function') {
    list = headers.getSetCookie();
  } else if (headers) {
    const s = headers.get('set-cookie');
    if (s) list = [s];
  }
  for (const sc of list) {
    const first = String(sc || '').split(';')[0].trim();
    const eq = first.indexOf('=');
    if (eq > 0) map.set(first.slice(0, eq).trim(), first.slice(eq + 1).trim());
  }
  if (map.size === 0) return '';
  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function resolveRefHeaders(query, targetUrl = '') {
  const b64Ref = firstQueryParam(query?.r);
  const rawRef = firstQueryParam(query?.ref);
  const b64Cookie = firstQueryParam(query?.c);
  const uaParam = firstQueryParam(query?.ua).toLowerCase();
  let customRef = '';
  let cookie = '';

  if (b64Cookie) {
    try {
      cookie = fromB64Url(b64Cookie).trim();
    } catch {
      cookie = '';
    }
  }

  if (b64Ref) {
    try {
      customRef = fromB64Url(b64Ref).trim();
    } catch {
      customRef = '';
    }
  } else if (rawRef) {
    customRef = rawRef;
  }

  const preferredUa = uaParam === 'vlc' ? VLC_USER_AGENT : USER_AGENT;

  if (customRef) {
    const withProto = /^https?:\/\//i.test(customRef) ? customRef : `https://${customRef}`;
    try {
      const parsed = new URL(withProto);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return {
          origin: parsed.origin,
          referer:
            parsed.href.endsWith('/') || parsed.pathname !== '/'
              ? parsed.href
              : `${parsed.origin}/`,
          customRefUrl: parsed.href,
          huhuDomain: '',
          cookie,
          userAgent: preferredUa,
        };
      }
    } catch {
      // Ignore malformed custom ref
    }
  }

  const explicitDomain = firstQueryParam(query?.d) || firstQueryParam(query?.domain);
  if (explicitDomain || /\/sunshine\//i.test(targetUrl)) {
    const dom = sanitizeHuhuDomain(explicitDomain || 'huhu.to');
    return {
      origin: `https://www.${dom}`,
      referer: `https://www.${dom}/`,
      customRefUrl: '',
      huhuDomain: dom,
      cookie,
      userAgent: USER_AGENT,
    };
  }

  return {
    origin: '',
    referer: '',
    customRefUrl: '',
    huhuDomain: '',
    cookie,
    userAgent: preferredUa,
  };
}

function parseHuhuTargetInput(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;

  if (/^\d{4,16}$/.test(trimmed)) {
    return {
      baseDomain: 'huhu.to',
      channelId: trimmed,
      canonicalPlayUrl: `https://huhu.to/live/play/${trimmed}`,
    };
  }

  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(withProto);
  } catch {
    return null;
  }

  // Worker /play/<domain>/<id>.m3u8 (Astra http://IP:6333/play/a01q adresleriyle karismamasi icin kati kontrol!)
  const playWorkerMatch = parsed.pathname.match(
    /^\/play\/(?:([a-z0-9.-]+\.to)\/)?([A-Za-z0-9_-]+?)(?:\.m3u8)?$/i,
  );
  const host = parsed.hostname.toLowerCase().replace(/^www\d*\./, '');
  const isRawIpv4Host = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host);

  if (
    !ALLOWED_HUHU_DOMAINS.has(host) &&
    !isRawIpv4Host &&
    parsed.protocol === 'https:' &&
    playWorkerMatch &&
    playWorkerMatch[2]
  ) {
    const rawCid = playWorkerMatch[2].replace(/\.m3u8$/i, '');
    const hasExplicitToDom = Boolean(playWorkerMatch[1]);
    if (hasExplicitToDom || /^\d{4,16}$/.test(rawCid)) {
      const dom = sanitizeHuhuDomain(playWorkerMatch[1] || 'huhu.to');
      return {
        baseDomain: dom,
        channelId: rawCid,
        canonicalPlayUrl: `https://${dom}/live/play/${rawCid}`,
      };
    }
  }

  // Vercel /api/stream?mode=play&domain=huhu.to&id=...
  if (parsed.pathname === '/api/stream' && parsed.searchParams.get('mode') === 'play') {
    const cid = (parsed.searchParams.get('id') || '').trim();
    const dom = sanitizeHuhuDomain(parsed.searchParams.get('domain') || 'huhu.to');
    if (cid) {
      return {
        baseDomain: dom,
        channelId: cid,
        canonicalPlayUrl: `https://${dom}/live/play/${cid}`,
      };
    }
  }

  if (!ALLOWED_HUHU_DOMAINS.has(host)) return null;

  if (parsed.pathname.toLowerCase().includes('/resolve')) {
    const nested = parsed.searchParams.get('url');
    if (nested && nested !== rawInput) return parseHuhuTargetInput(nested);
  }

  const match = parsed.pathname.match(/\/(?:live\/)?play\/([A-Za-z0-9_-]+)/i);
  if (!match || !match[1]) return null;
  const channelId = match[1].replace(/\.m3u8$/i, '');
  return {
    baseDomain: host,
    channelId,
    canonicalPlayUrl: `https://${host}/live/play/${channelId}`,
  };
}

async function fetchSingleHuhuResolve(mirrorDomain, channelId, region = 'TR', language = 'tr') {
  const playUrl = `https://${mirrorDomain}/live/play/${channelId}`;
  const endpoint = `https://www.${mirrorDomain}/live/resolve?region=${encodeURIComponent(
    region,
  )}&language=${encodeURIComponent(language)}&url=${encodeURIComponent(playUrl)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5200);

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Accept: 'application/json, text/plain, */*',
        'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
        Origin: `https://www.${mirrorDomain}`,
        Referer: `https://www.${mirrorDomain}/`,
        'User-Agent': USER_AGENT,
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      return { ok: false, error: `${mirrorDomain} HTTP ${res.status}` };
    }

    const data = await res.json();
    const streamUrl = typeof data?.url === 'string' ? data.url.trim() : '';
    if (!streamUrl || !isPublicFetchableUrl(streamUrl)) {
      return { ok: false, error: `${mirrorDomain} gecerli yayin adresi dondurmedi.` };
    }

    return {
      ok: true,
      streamUrl,
      name: typeof data?.name === 'string' ? data.name.trim() : '',
      live: data?.live !== false,
      format: typeof data?.format === 'string' ? data.format.trim().toLowerCase() : 'hls',
      isHttps: /^https:\/\//i.test(streamUrl),
      isCfPort: isCloudflareSafePortUrl(streamUrl),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : `${mirrorDomain} baglanti hatasi`,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function getOrResolveHuhuToken(baseDomain, channelId, forceRefresh = false, excludeUrl = '') {
  const cacheKey = `${baseDomain}:${channelId}`;
  const now = Date.now();

  if (forceRefresh) {
    tokenCache.delete(cacheKey);
  } else {
    const cached = tokenCache.get(cacheKey);
    if (cached && isPublicFetchableUrl(cached.streamUrl)) {
      const ageMs = now - cached.resolvedAt;
      const idleMs = now - cached.lastPolledAt;
      if (ageMs < 48 * 60 * 1000 && !(idleMs > 90 * 1000 && ageMs > 15 * 60 * 1000)) {
        cached.lastPolledAt = now;
        return { ok: true, entry: cached, fromCache: true };
      }
    }
    tokenCache.delete(cacheKey);
  }

  const orderedMirrors = [baseDomain, ...MIRROR_ROTATION.filter((d) => d !== baseDomain)];
  let lastError = 'Huhu yayin adresi cozulemedi.';
  let fallbackCandidate = null;

  for (let i = 0; i < orderedMirrors.length; i += 1) {
    const dom = orderedMirrors[i];
    const tries = i === 0 ? 2 : 1;
    for (let attempt = 0; attempt < tries; attempt += 1) {
      const res = await fetchSingleHuhuResolve(dom, channelId, 'TR', 'tr');
      if (!res.ok) {
        lastError = res.error;
        break;
      }
      if (excludeUrl && res.streamUrl === excludeUrl) {
        if (attempt + 1 < tries) await sleep(160);
        continue;
      }
      // HTTPS veya her turlu HTTP / :8008 akisini kabul et (Node.js tum portlari acar!)
      const entry = {
        streamUrl: res.streamUrl,
        name: res.name,
        live: res.live,
        format: res.format,
        resolvedAt: Date.now(),
        lastPolledAt: Date.now(),
      };
      if (res.isHttps) {
        tokenCache.set(cacheKey, entry);
        return { ok: true, entry, fromCache: false };
      }
      if (!fallbackCandidate) {
        fallbackCandidate = entry;
      }
      if (attempt + 1 < tries) await sleep(160);
    }
    if (fallbackCandidate) break;
  }

  if (fallbackCandidate) {
    tokenCache.set(cacheKey, fallbackCandidate);
    return { ok: true, entry: fallbackCandidate, fromCache: false };
  }

  return { ok: false, error: lastError };
}

async function fetchHopByHopTextPlaylist(
  startUrl,
  uaToUse,
  originHeader,
  refererHeader,
  initialCookie = '',
) {
  if (!isPublicFetchableUrl(startUrl)) {
    return { ok: false, status: 400, text: '', finalUrl: startUrl, cookie: '', ua: uaToUse };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7200);
  let curUrl = startUrl;
  let curCookie = initialCookie;

  try {
    for (let hop = 0; hop < 5; hop += 1) {
      if (!isPublicFetchableUrl(curUrl)) {
        return { ok: false, status: 400, text: '', finalUrl: curUrl, cookie: curCookie, ua: uaToUse };
      }

      const headers = {
        Accept: '*/*',
        'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
        'User-Agent': uaToUse,
      };
      if (originHeader) headers.Origin = originHeader;
      if (refererHeader) headers.Referer = refererHeader;
      if (curCookie) headers.Cookie = curCookie;

      const res = await fetch(curUrl, {
        method: 'GET',
        redirect: 'manual',
        headers,
        signal: controller.signal,
      });

      curCookie = mergeSetCookiesOnNode(res.headers, curCookie);

      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        const nextUrl = new URL(res.headers.get('location').trim(), curUrl).href;
        if (nextUrl && nextUrl !== curUrl) {
          curUrl = nextUrl;
          continue;
        }
      }

      if (!res.ok) {
        return { ok: false, status: res.status, text: '', finalUrl: curUrl, cookie: curCookie, ua: uaToUse };
      }

      const text = await res.text();
      if (!text.includes('#EXTM3U')) {
        return { ok: false, status: 502, text: '', finalUrl: curUrl, cookie: curCookie, ua: uaToUse };
      }

      return {
        ok: true,
        status: 200,
        text,
        finalUrl: curUrl,
        cookie: curCookie,
        ua: uaToUse,
      };
    }
    return { ok: false, status: 508, text: '', finalUrl: curUrl, cookie: curCookie, ua: uaToUse };
  } catch {
    return { ok: false, status: 504, text: '', finalUrl: curUrl, cookie: curCookie, ua: uaToUse };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchUpstreamTextPlaylist(targetUrl, refHeaders, forceFresh = false, sid = '') {
  const sessKey = `m3u8:${sid}:${targetUrl}`;
  if (forceFresh) {
    liveSessionCache.delete(sessKey);
  }
  const cached = !forceFresh ? liveSessionCache.get(sessKey) : null;

  if (cached && cached.expiresAt > Date.now()) {
    const fromSess = await fetchHopByHopTextPlaylist(
      cached.resolvedUrl,
      cached.ua,
      cached.origin,
      cached.referer,
      cached.cookie,
    );
    if (fromSess.ok) {
      cached.expiresAt = Date.now() + 65000;
      if (fromSess.cookie) cached.cookie = fromSess.cookie;
      return {
        ...fromSess,
        effectiveOrigin: cached.origin,
        effectiveReferer: cached.referer,
        effectiveCustomRefUrl: cached.customRefUrl,
      };
    }
    liveSessionCache.delete(sessKey);
  }

  const initialUa = refHeaders.userAgent || USER_AGENT;

  // 1. Standart Chrome User-Agent ile dene (Tum genel HLS / Turk TV CDN / Huhu yayinlariyla %100 uyumlu)
  let attempt = await fetchHopByHopTextPlaylist(
    targetUrl,
    initialUa,
    refHeaders.origin,
    refHeaders.referer,
    refHeaders.cookie || '',
  );
  let effectiveOrigin = refHeaders.origin || '';
  let effectiveReferer = refHeaders.referer || '';
  let effectiveCustomRefUrl = refHeaders.customRefUrl || '';

  // 2. 401/403 donduyse hedef sitenin kendi Origin/Referer basligiyla dene (v16 uyumu)
  if (!attempt.ok && (attempt.status === 401 || attempt.status === 403) && !refHeaders.origin) {
    try {
      const targetOrigin = new URL(targetUrl).origin;
      const retryOrigin = await fetchHopByHopTextPlaylist(
        targetUrl,
        USER_AGENT,
        targetOrigin,
        `${targetOrigin}/`,
        refHeaders.cookie || '',
      );
      if (retryOrigin.ok) {
        attempt = retryOrigin;
        effectiveOrigin = targetOrigin;
        effectiveReferer = `${targetOrigin}/`;
        effectiveCustomRefUrl = `${targetOrigin}/`;
      }
    } catch {
      // Ignore URL parse error
    }
  }

  // 3. Hala basarisizsa kati Xtream IPTV sunuculari icin VLC User-Agent ile dene
  if (!attempt.ok && initialUa !== VLC_USER_AGENT && !refHeaders.huhuDomain) {
    const retryVlc = await fetchHopByHopTextPlaylist(
      targetUrl,
      VLC_USER_AGENT,
      '',
      '',
      refHeaders.cookie || '',
    );
    if (retryVlc.ok) {
      attempt = retryVlc;
      effectiveOrigin = '';
      effectiveReferer = '';
      effectiveCustomRefUrl = '';
    }
  }

  if (
    attempt.ok &&
    (attempt.finalUrl !== targetUrl || attempt.cookie || attempt.ua === VLC_USER_AGENT)
  ) {
    if (liveSessionCache.size > 250) {
      const oldest = liveSessionCache.keys().next().value;
      if (oldest) liveSessionCache.delete(oldest);
    }
    liveSessionCache.set(sessKey, {
      resolvedUrl: attempt.finalUrl,
      cookie: attempt.cookie || '',
      ua: attempt.ua,
      origin: effectiveOrigin,
      referer: effectiveReferer,
      customRefUrl: effectiveCustomRefUrl,
      expiresAt: Date.now() + 65000,
    });
  }

  return {
    ...attempt,
    effectiveOrigin,
    effectiveReferer,
    effectiveCustomRefUrl,
  };
}

function rewritePlaylistForVercelTunnel(
  playlistText,
  baseUrl,
  selfOrigin,
  refHeaders,
  extraMeta = null,
) {
  const lines = playlistText.split(/\r?\n/);
  let expectVariantPlaylist = false;

  const customRefUrl = extraMeta?.customRefUrl || refHeaders.customRefUrl || '';
  const cookieStr = extraMeta?.cookie ?? refHeaders.cookie ?? '';
  const uaStr = extraMeta?.ua || refHeaders.userAgent || USER_AGENT;
  const sidStr = extraMeta?.sid || '';

  const suffixParts = [];
  if (customRefUrl) {
    suffixParts.push(`r=${toB64Url(customRefUrl)}`);
  } else if (refHeaders.huhuDomain) {
    suffixParts.push(`d=${encodeURIComponent(refHeaders.huhuDomain)}`);
  }
  if (extraMeta?.allowVercelQuota) {
    suffixParts.push('allow_vercel_quota=1');
  }
  if (sidStr) {
    suffixParts.push(`sid=${encodeURIComponent(sidStr)}`);
  }
  if (uaStr === VLC_USER_AGENT) {
    suffixParts.push('ua=vlc');
  }
  if (cookieStr) {
    suffixParts.push(`c=${toB64Url(cookieStr)}`);
  }
  const refSuffix = suffixParts.length > 0 ? `&${suffixParts.join('&')}` : '';

  const prefix = selfOrigin ? `${selfOrigin}/api/stream` : '/api/stream';

  const buildProxiedUri = (rawTarget, forcePlaylist) => {
    let absUrl;
    try {
      absUrl = new URL(rawTarget.trim(), baseUrl).href;
    } catch {
      return rawTarget;
    }
    if (!isPublicFetchableUrl(absUrl)) return rawTarget;

    const cleanPath = absUrl.split('?')[0].toLowerCase();
    const isPlaylist =
      forcePlaylist ||
      cleanPath.endsWith('.m3u8') ||
      cleanPath.endsWith('.m3u') ||
      /[?&](type|format|output)=(m3u8|hls)(?:&|$)/i.test(absUrl);

    const encoded = toB64Url(absUrl);
    if (isPlaylist) {
      return `${prefix}?mode=m3u8&u=${encoded}&child=1${refSuffix}&type=m3u8`;
    }
    return `${prefix}?mode=seg&u=${encoded}${refSuffix}`;
  };

  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;

      if (trimmed.startsWith('#')) {
        if (trimmed.startsWith('#EXT-X-STREAM-INF')) {
          expectVariantPlaylist = true;
        }
        if (trimmed.includes('URI="')) {
          const isPlaylistTag =
            trimmed.startsWith('#EXT-X-MEDIA') ||
            trimmed.startsWith('#EXT-X-I-FRAME-STREAM-INF');
          return line.replace(/URI="([^"]+)"/g, (_m, uriVal) => {
            return `URI="${buildProxiedUri(uriVal, isPlaylistTag)}"`;
          });
        }
        return line;
      }

      const isVariant = expectVariantPlaylist;
      expectVariantPlaylist = false;
      return buildProxiedUri(trimmed, isVariant);
    })
    .join('\n');
}

// ---------------------------------------------------------
// MPEG-TS 90 kHz PTS & HLS Manifest FPS Olcum Motoru (Port :8008 Destekli)
// ---------------------------------------------------------
function snapBroadcastFps(rawFps) {
  if (!Number.isFinite(rawFps) || rawFps < 10 || rawFps > 125) return null;
  if (rawFps >= 58.4 && rawFps <= 61.6) return 60;
  if (rawFps >= 48.4 && rawFps <= 51.6) return 50;
  if (rawFps >= 29.1 && rawFps <= 30.9) return 30;
  if (rawFps >= 24.4 && rawFps <= 25.7) return 25;
  if (rawFps >= 23.4 && rawFps < 24.4) return 24;
  return Math.round(rawFps);
}

function removeNalEmulationPrevention(nal, maxLen = 256) {
  const limit = Math.min(nal.length, maxLen);
  const out = new Uint8Array(limit);
  let outIdx = 0;
  for (let i = 0; i < limit; ) {
    if (i + 2 < limit && nal[i] === 0x00 && nal[i + 1] === 0x00 && nal[i + 2] === 0x03) {
      out[outIdx++] = 0x00;
      out[outIdx++] = 0x00;
      i += 3;
    } else {
      out[outIdx++] = nal[i++];
    }
  }
  return out.subarray(0, outIdx);
}

function createBitReader(bytes, startByteOffset = 0) {
  let bitPos = startByteOffset * 8;
  const totalBits = bytes.length * 8;

  const readBit = () => {
    if (bitPos >= totalBits) throw new Error('EOF');
    const bIdx = bitPos >> 3;
    const shift = 7 - (bitPos & 7);
    bitPos += 1;
    return (bytes[bIdx] >> shift) & 1;
  };

  const readBits = (count) => {
    let val = 0;
    for (let i = 0; i < count; i += 1) {
      val = (val * 2) + readBit();
    }
    return val;
  };

  const skipBits = (count) => {
    if (bitPos + count > totalBits) throw new Error('EOF');
    bitPos += count;
  };

  const readUE = () => {
    let zeros = 0;
    while (readBit() === 0) {
      zeros += 1;
      if (zeros > 31) throw new Error('BAD_UE');
    }
    if (zeros === 0) return 0;
    return ((1 << zeros) - 1) + readBits(zeros);
  };

  const readSE = () => {
    const ue = readUE();
    return (ue & 1) !== 0 ? (ue + 1) >> 1 : -(ue >> 1);
  };

  return { readBit, readBits, skipBits, readUE, readSE };
}

function skipH264ScalingList(br, size) {
  let lastScale = 8;
  let nextScale = 8;
  for (let j = 0; j < size; j += 1) {
    if (nextScale !== 0) {
      const delta = br.readSE();
      nextScale = (lastScale + delta + 256) % 256;
    }
    lastScale = nextScale === 0 ? lastScale : nextScale;
  }
}

function parseH264SpsDimensions(rawNal) {
  const rbsp = removeNalEmulationPrevention(rawNal, 256);
  if (rbsp.length < 4) return '';
  try {
    const br = createBitReader(rbsp, 1);
    const profileIdc = br.readBits(8);
    br.skipBits(16);
    br.readUE();

    let chromaFormatIdc = 1;
    let separateColourPlaneFlag = 0;
    if (
      profileIdc === 100 ||
      profileIdc === 110 ||
      profileIdc === 122 ||
      profileIdc === 244 ||
      profileIdc === 44 ||
      profileIdc === 83 ||
      profileIdc === 86 ||
      profileIdc === 118 ||
      profileIdc === 128 ||
      profileIdc === 138 ||
      profileIdc === 139 ||
      profileIdc === 134 ||
      profileIdc === 135
    ) {
      chromaFormatIdc = br.readUE();
      if (chromaFormatIdc === 3) {
        separateColourPlaneFlag = br.readBit();
      }
      br.readUE();
      br.readUE();
      br.skipBits(1);
      const seqScalingMatrixPresent = br.readBit();
      if (seqScalingMatrixPresent) {
        const count = chromaFormatIdc !== 3 ? 8 : 12;
        for (let i = 0; i < count; i += 1) {
          if (br.readBit()) {
            skipH264ScalingList(br, i < 6 ? 16 : 64);
          }
        }
      }
    }

    br.readUE();
    const picOrderCntType = br.readUE();
    if (picOrderCntType === 0) {
      br.readUE();
    } else if (picOrderCntType === 1) {
      br.skipBits(1);
      br.readSE();
      br.readSE();
      const numRef = Math.min(br.readUE(), 256);
      for (let i = 0; i < numRef; i += 1) {
        br.readSE();
      }
    }

    br.readUE();
    br.skipBits(1);

    const picWidthInMbsMinus1 = br.readUE();
    const picHeightInMapUnitsMinus1 = br.readUE();
    const frameMbsOnlyFlag = br.readBit();
    if (!frameMbsOnlyFlag) {
      br.skipBits(1);
    }
    br.skipBits(1);

    const frameCroppingFlag = br.readBit();
    let cropLeft = 0;
    let cropRight = 0;
    let cropTop = 0;
    let cropBottom = 0;
    if (frameCroppingFlag) {
      cropLeft = br.readUE();
      cropRight = br.readUE();
      cropTop = br.readUE();
      cropBottom = br.readUE();
    }

    const chromaArrayType = separateColourPlaneFlag ? 0 : chromaFormatIdc;
    let cropUnitX = 1;
    let cropUnitY = 2 - frameMbsOnlyFlag;
    if (chromaArrayType !== 0) {
      const subWidthC = chromaFormatIdc === 1 || chromaFormatIdc === 2 ? 2 : 1;
      const subHeightC = chromaFormatIdc === 1 ? 2 : 1;
      cropUnitX = subWidthC;
      cropUnitY = subHeightC * (2 - frameMbsOnlyFlag);
    }

    const width = (picWidthInMbsMinus1 + 1) * 16 - cropUnitX * (cropLeft + cropRight);
    const height =
      (2 - frameMbsOnlyFlag) * (picHeightInMapUnitsMinus1 + 1) * 16 -
      cropUnitY * (cropTop + cropBottom);

    if (width >= 120 && width <= 8192 && height >= 90 && height <= 4352) {
      return `${width}x${height}`;
    }
  } catch {
    // Ignore malformed NAL
  }
  return '';
}

function parseHevcSpsDimensions(rawNal) {
  const rbsp = removeNalEmulationPrevention(rawNal, 256);
  if (rbsp.length < 15) return '';
  try {
    const br = createBitReader(rbsp, 2);
    br.skipBits(4);
    const maxSubLayersMinus1 = br.readBits(3);
    br.skipBits(1);

    br.skipBits(96);
    const subProfilePresent = [];
    const subLevelPresent = [];
    for (let i = 0; i < maxSubLayersMinus1; i += 1) {
      subProfilePresent.push(br.readBit());
      subLevelPresent.push(br.readBit());
    }
    if (maxSubLayersMinus1 > 0) {
      for (let i = maxSubLayersMinus1; i < 8; i += 1) {
        br.skipBits(2);
      }
    }
    for (let i = 0; i < maxSubLayersMinus1; i += 1) {
      if (subProfilePresent[i]) br.skipBits(88);
      if (subLevelPresent[i]) br.skipBits(8);
    }

    br.readUE();
    const chromaFormatIdc = br.readUE();
    if (chromaFormatIdc === 3) {
      br.skipBits(1);
    }
    let width = br.readUE();
    let height = br.readUE();
    if (br.readBit()) {
      const winLeft = br.readUE();
      const winRight = br.readUE();
      const winTop = br.readUE();
      const winBottom = br.readUE();
      const subW = chromaFormatIdc === 1 || chromaFormatIdc === 2 ? 2 : 1;
      const subH = chromaFormatIdc === 1 ? 2 : 1;
      width -= subW * (winLeft + winRight);
      height -= subH * (winTop + winBottom);
    }

    if (width >= 120 && width <= 8192 && height >= 90 && height <= 4352) {
      return `${width}x${height}`;
    }
  } catch {
    // Ignore malformed HEVC NAL
  }
  return '';
}

function extractResolutionFromElementaryStream(esBuf) {
  const m = esBuf.length;
  if (m < 8) return '';

  for (let i = 0; i + 5 < m; ) {
    if (esBuf[i] !== 0x00 || esBuf[i + 1] !== 0x00 || esBuf[i + 2] !== 0x01) {
      i += 1;
      continue;
    }

    const nalStart = i + 3;
    const h0 = esBuf[nalStart];

    // Sadece MPEG-2 Sequence Header (0xB3), H.264 SPS (type 7) veya HEVC SPS (type 33) icin bitis ara
    const isMpeg2Seq = h0 === 0xb3;
    const isH264Sps = (h0 & 0x80) === 0 && (h0 & 0x1f) === 7;
    const isHevcSps = (h0 & 0x80) === 0 && ((h0 >> 1) & 0x3f) === 33;

    if (!isMpeg2Seq && !isH264Sps && !isHevcSps) {
      i = nalStart + 1;
      continue;
    }

    let j = nalStart + 1;
    const scanMax = Math.min(m - 3, nalStart + 260);
    while (j < scanMax) {
      if (
        esBuf[j] === 0x00 &&
        esBuf[j + 1] === 0x00 &&
        (esBuf[j + 2] === 0x01 || (esBuf[j + 2] === 0x00 && esBuf[j + 3] === 0x01))
      ) {
        break;
      }
      j += 1;
    }
    const nalEnd = j < scanMax ? j : Math.min(m, nalStart + 260);
    const nalSlice = esBuf.subarray(nalStart, nalEnd);

    if (isMpeg2Seq && nalSlice.length >= 4) {
      const w = (nalSlice[1] << 4) | (nalSlice[2] >> 4);
      const h = ((nalSlice[2] & 0x0f) << 8) | nalSlice[3];
      if (w >= 120 && w <= 8192 && h >= 90 && h <= 4352) {
        return `${w}x${h}`;
      }
    } else if (isH264Sps) {
      const dims = parseH264SpsDimensions(nalSlice);
      if (dims) return dims;
    } else if (isHevcSps) {
      const dims = parseHevcSpsDimensions(nalSlice);
      if (dims) return dims;
    }

    i = nalStart + 1;
  }

  return '';
}

function extractMpegTsTelemetryFromBytes(buf) {
  const n = buf.length;
  if (n < 564) return { fps: null, resolution: '', sampleCount: 0 };

  let start = -1;
  const maxScan = Math.min(n - 376, 752);
  for (let i = 0; i < maxScan; i += 1) {
    if (buf[i] === 0x47 && buf[i + 188] === 0x47 && buf[i + 376] === 0x47) {
      start = i;
      break;
    }
  }
  if (start < 0) return { fps: null, resolution: '', sampleCount: 0 };

  const ptsByPid = new Map();
  let maxSamples = 0;
  let primaryVideoPid = -1;
  const esSlices = [];
  let esTotal = 0;
  const MAX_ES_BYTES = 112 * 1024;

  for (let pos = start; pos + 188 <= n; ) {
    if (buf[pos] !== 0x47) {
      pos += 1;
      continue;
    }
    const pktEnd = pos + 188;
    const pusi = (buf[pos + 1] & 0x40) !== 0;
    const pid = ((buf[pos + 1] & 0x1f) << 8) | buf[pos + 2];
    const afc = (buf[pos + 3] >> 4) & 0x03;
    let pay = -1;
    if (afc === 1) pay = pos + 4;
    else if (afc === 3) pay = pos + 5 + buf[pos + 4];

    if (pay >= 0 && pay < pktEnd) {
      if (pusi && pay + 9 <= pktEnd) {
        if (buf[pay] === 0x00 && buf[pay + 1] === 0x00 && buf[pay + 2] === 0x01) {
          const streamId = buf[pay + 3];
          if ((streamId & 0xf0) === 0xe0) {
            if (primaryVideoPid < 0) primaryVideoPid = pid;
            if (pid === primaryVideoPid && esTotal < MAX_ES_BYTES) {
              const esStart = pay + 9 + buf[pay + 8];
              if (esStart < pktEnd) {
                const sub = buf.subarray(esStart, pktEnd);
                esSlices.push(sub);
                esTotal += sub.byteLength;
              }
            }
            if (pay + 14 <= pktEnd) {
              const ptsFlags = (buf[pay + 7] >> 6) & 0x03;
              if ((ptsFlags & 0x02) !== 0) {
                const pts =
                  ((buf[pay + 9] >> 1) & 0x07) * 1073741824 +
                  buf[pay + 10] * 4194304 +
                  ((buf[pay + 11] >> 1) & 0x7f) * 32768 +
                  buf[pay + 12] * 128 +
                  ((buf[pay + 13] >> 1) & 0x7f);

                let arr = ptsByPid.get(pid);
                if (!arr) {
                  arr = [];
                  ptsByPid.set(pid, arr);
                }
                arr.push(pts);
                if (arr.length > maxSamples) maxSamples = arr.length;
              }
            }
          }
        }
      } else if (!pusi && pid === primaryVideoPid && esTotal < MAX_ES_BYTES) {
        const sub = buf.subarray(pay, pktEnd);
        esSlices.push(sub);
        esTotal += sub.byteLength;
      }
    }
    pos += 188;
  }

  let resolution = '';
  if (esTotal >= 8) {
    const esMerged = Buffer.concat(esSlices, esTotal);
    resolution = extractResolutionFromElementaryStream(esMerged);
  }

  let bestPts = null;
  for (const arr of ptsByPid.values()) {
    if (!bestPts || arr.length > bestPts.length) bestPts = arr;
  }
  if (!bestPts || bestPts.length < 5) {
    return { fps: null, resolution, sampleCount: maxSamples };
  }

  const WRAP_33 = 8589934592;
  const HALF_33 = 4294967296;
  const refPts = bestPts[0];
  const uniqueSet = new Set();

  for (let i = 0; i < bestPts.length; i += 1) {
    const p = bestPts[i];
    const diff = p - refPts;
    if (diff > HALF_33) uniqueSet.add(p - WRAP_33);
    else if (diff < -HALF_33) uniqueSet.add(p + WRAP_33);
    else uniqueSet.add(p);
  }

  const sortedPts = Array.from(uniqueSet).sort((a, b) => a - b);
  const deltas = [];
  for (let i = 1; i < sortedPts.length; i += 1) {
    const d = sortedPts[i] - sortedPts[i - 1];
    if (d >= 720 && d <= 9000) deltas.push(d);
  }
  if (deltas.length < 3) {
    return { fps: null, resolution, sampleCount: maxSamples };
  }

  deltas.sort((a, b) => a - b);
  const median = deltas[Math.floor(deltas.length / 2)];
  return {
    fps: snapBroadcastFps(90000 / median),
    resolution,
    sampleCount: maxSamples,
  };
}

async function readStreamSliceForTelemetry(body, maxBytes) {
  if (!body || typeof body.getReader !== 'function') {
    return { fps: null, resolution: '' };
  }
  const reader = body.getReader();
  const chunks = [];
  let total = 0;
  let detectedFps = null;
  let detectedRes = '';
  let lastCheck = 0;

  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
      total += value.byteLength;

      if (total >= 180 * 1024 && total - lastCheck >= 96 * 1024) {
        lastCheck = total;
        const merged = Buffer.concat(chunks, total);
        const check = extractMpegTsTelemetryFromBytes(merged);
        if (check.resolution) detectedRes = check.resolution;
        if (
          check.fps !== null &&
          check.sampleCount >= PROBE_TARGET_PTS_SAMPLES &&
          Boolean(detectedRes)
        ) {
          detectedFps = check.fps;
          break;
        }
      }
    }
  } catch {
    // Evaluate partial chunks below
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Ignore
    }
  }

  if (detectedFps !== null) return { fps: detectedFps, resolution: detectedRes };
  if (total < 564) return { fps: null, resolution: detectedRes };
  const finalCheck = extractMpegTsTelemetryFromBytes(Buffer.concat(chunks, total));
  return {
    fps: finalCheck.fps,
    resolution: finalCheck.resolution || detectedRes,
  };
}

function parseBestMasterVariantOnNode(playlistText, baseUrl) {
  const lines = playlistText.split(/\r?\n/);
  const variants = [];
  let pending = null;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;

    if (trimmed.startsWith('#EXT-X-STREAM-INF:')) {
      const bwM = trimmed.match(/BANDWIDTH=(\d+)/i);
      const resM = trimmed.match(/RESOLUTION=(\d+)x(\d+)/i);
      const fpsM = trimmed.match(/FRAME-RATE=([\d.]+)/i);
      const width = resM ? Number.parseInt(resM[1], 10) : 0;
      const height = resM ? Number.parseInt(resM[2], 10) : 0;
      pending = {
        width,
        height,
        resolution: width > 0 && height > 0 ? `${width}x${height}` : '',
        bandwidth: bwM ? Number.parseInt(bwM[1], 10) : 0,
        declaredFps: fpsM ? snapBroadcastFps(Number.parseFloat(fpsM[1])) : null,
      };
      continue;
    }

    if (trimmed.startsWith('#')) continue;

    if (pending) {
      try {
        variants.push({ ...pending, url: new URL(trimmed, baseUrl).href });
      } catch {
        // Ignore
      }
      pending = null;
    }
  }

  if (variants.length === 0) return null;
  variants.sort((a, b) => {
    const fpsA = a.declaredFps || 0;
    const fpsB = b.declaredFps || 0;
    if (fpsB !== fpsA && (fpsB >= 45 || fpsA >= 45)) return fpsB - fpsA;
    if (b.height !== a.height) return b.height - a.height;
    return b.bandwidth - a.bandwidth;
  });
  return variants[0];
}

async function probeStreamOnNode(streamUrl, refHeaders) {
  if (!isPublicFetchableUrl(streamUrl)) {
    return { ok: false, error: 'Gecersiz URL' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6200);

  const baseHeaders = {
    Accept: '*/*',
    'User-Agent': USER_AGENT,
    ...(refHeaders.origin ? { Origin: refHeaders.origin } : {}),
    ...(refHeaders.referer ? { Referer: refHeaders.referer } : {}),
  };

  try {
    const firstRes = await fetch(streamUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: baseHeaders,
      signal: controller.signal,
    });
    if (!firstRes.ok) return { ok: false, error: `HTTP ${firstRes.status}` };

    const cType = (firstRes.headers.get('content-type') || '').toLowerCase();
    if (cType.includes('video/mp2t')) {
      const slice = await readStreamSliceForTelemetry(firstRes.body, PROBE_MAX_TS_BYTES);
      return { ok: true, fps: slice.fps, resolution: slice.resolution };
    }

    const text = await firstRes.text();
    const finalUrl = firstRes.url || streamUrl;
    if (!text.includes('#EXTM3U')) return { ok: false, error: 'Gecerli HLS listesi degil' };

    let mediaText = text;
    let mediaUrl = finalUrl;
    let declaredResolution = '';
    let declaredFps = null;

    const bestMaster = parseBestMasterVariantOnNode(text, finalUrl);
    if (bestMaster) {
      declaredResolution = bestMaster.resolution;
      declaredFps = bestMaster.declaredFps;
      if (declaredFps !== null && declaredResolution) {
        return { ok: true, fps: declaredFps, resolution: declaredResolution };
      }
      const subRes = await fetch(bestMaster.url, {
        method: 'GET',
        redirect: 'follow',
        headers: baseHeaders,
        signal: controller.signal,
      });
      if (subRes.ok) {
        mediaText = await subRes.text();
        mediaUrl = subRes.url || bestMaster.url;
      }
    }

    const segs = [];
    for (const rawLine of mediaText.split(/\r?\n/)) {
      const t = rawLine.trim();
      if (!t || t.startsWith('#')) continue;
      try {
        segs.push(new URL(t, mediaUrl).href);
      } catch {
        // Ignore
      }
    }
    if (segs.length === 0) return { ok: true, fps: declaredFps, resolution: declaredResolution };

    const chosenSeg = segs.length >= 2 ? segs[segs.length - 2] : segs[segs.length - 1];
    const segRes = await fetch(chosenSeg, {
      method: 'GET',
      redirect: 'follow',
      headers: { ...baseHeaders, Range: `bytes=0-${PROBE_MAX_TS_BYTES - 1}` },
      signal: controller.signal,
    });
    if (!segRes.ok) return { ok: true, fps: declaredFps, resolution: declaredResolution };

    const slice = await readStreamSliceForTelemetry(segRes.body, PROBE_MAX_TS_BYTES);
    return {
      ok: true,
      fps: slice.fps !== null ? slice.fps : declaredFps,
      resolution: declaredResolution || slice.resolution || '',
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Probe hatasi' };
  } finally {
    clearTimeout(timer);
  }
}


// -------------------------------------------------------------------------
// Standart STB / Ministra Portal JSON-RPC Oturum & Dinamik Akis Cozucu
// (Coklu Cihaz Profili Yedeklemeli: 1. profil doluysa 2. ve 3. profile gecer)
// -------------------------------------------------------------------------
const STB_CLIENT_UA =
  'Mozilla/5.0 (QtEmbedded; U; Linux; C) AppleWebKit/533.3 (KHTML, like Gecko) MAG200 stbapp ver: 2 rev: 250 Safari/533.3';

function normalizeMacAddressNode(rawMac) {
  const hex = String(rawMac || '')
    .toUpperCase()
    .replace(/[^0-9A-F]/g, '');
  if (hex.length !== 12) return '';
  return hex.match(/.{1,2}/g).join(':');
}

function parseMacListParamNode(rawInput) {
  const parts = String(rawInput || '').split(/[\s,|;]+/);
  const out = [];
  const seen = new Set();
  for (const p of parts) {
    const m = normalizeMacAddressNode(p);
    if (m && !seen.has(m)) {
      seen.add(m);
      out.push(m);
    }
    if (out.length >= 25) break;
  }
  return out;
}

function deriveDeterministicDeviceFields(mac) {
  const h1 = crypto.createHash('sha256').update(`stb-sn:${mac}`).digest('hex').toUpperCase();
  const h2 = crypto.createHash('sha256').update(`stb-dev:${mac}`).digest('hex').toUpperCase();
  return {
    sn: h1.slice(0, 13),
    deviceId: h2.slice(0, 64),
  };
}

function buildPortalCandidateEndpoints(rawPortalUrl) {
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
  if (!isPublicFetchableUrl(parsed.href)) return null;

  const origin = parsed.origin;
  let path = parsed.pathname || '/';

  // Referer dizinini ve olasi JSON API uclarini cikar
  let refererDir = `${origin}/c/`;
  const candidates = [];
  const pushUnique = (u) => {
    if (u && !candidates.includes(u)) candidates.push(u);
  };

  if (/\/(?:portal|load)\.php$/i.test(path)) {
    const dir = path.replace(/\/[^/]+$/, '/');
    refererDir = dir.includes('/server/')
      ? `${origin}${dir.replace(/\/server\/$/i, '/c/')}`
      : `${origin}/c/`;
    pushUnique(`${origin}${path}`);
  }

  if (/\/stalker_portal(?:\/c)?\/?$/i.test(path) || /\/stalker_portal\//i.test(path)) {
    refererDir = `${origin}/stalker_portal/c/`;
    pushUnique(`${origin}/stalker_portal/server/load.php`);
    pushUnique(`${origin}/stalker_portal/portal.php`);
  }

  const trimmedPath = path.replace(/\/+$/, '');
  if (trimmedPath && trimmedPath !== '/c' && !/\.php$/i.test(trimmedPath)) {
    const subBase = `${origin}${trimmedPath}`;
    if (trimmedPath.toLowerCase().endsWith('/c')) {
      const parentBase = subBase.slice(0, -2);
      refererDir = `${subBase}/`;
      pushUnique(`${parentBase}/server/load.php`);
      pushUnique(`${parentBase}/portal.php`);
      pushUnique(`${subBase}/portal.php`);
    } else {
      refererDir = `${subBase}/c/`;
      pushUnique(`${subBase}/server/load.php`);
      pushUnique(`${subBase}/portal.php`);
    }
  }

  pushUnique(`${origin}/portal.php`);
  pushUnique(`${origin}/server/load.php`);
  pushUnique(`${origin}/stalker_portal/server/load.php`);
  pushUnique(`${origin}/c/portal.php`);

  const cachedEp = portalEndpointCache.get(origin);
  if (cachedEp) {
    const filtered = candidates.filter((x) => x !== cachedEp);
    filtered.unshift(cachedEp);
    return { origin, refererDir, candidates: filtered };
  }

  return { origin, refererDir, candidates };
}

function stripPortalCmdPrefix(rawCmd) {
  let text = String(rawCmd || '').trim();
  if (!text) return '';
  text = text.replace(/^(?:ffmpeg|ffrt\d*|auto|solution)\s+/i, '').trim();
  // Bazi portallar URL sonuna boslukla ekstra parametre yazar; ilk gecerli URL parcasini al
  const spaceIdx = text.indexOf(' ');
  if (spaceIdx > 0 && /^https?:\/\//i.test(text)) {
    text = text.slice(0, spaceIdx).trim();
  }
  return text;
}

async function fetchPortalRpcJson(apiEndpoint, refererDir, mac, token, queryObj, timeoutMs = 5200) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(queryObj)) {
    if (v !== undefined && v !== null) {
      qs.set(k, String(v));
    }
  }
  if (!qs.has('JsHttpRequest')) {
    qs.set('JsHttpRequest', '1-xml');
  }

  const sep = apiEndpoint.includes('?') ? '&' : '?';
  const fullUrl = `${apiEndpoint}${sep}${qs.toString()}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers = {
    Accept: 'application/json, text/javascript, */*; q=0.01',
    'User-Agent': STB_CLIENT_UA,
    'X-User-Agent': 'Model: MAG250; Link: WiFi',
    Referer: refererDir,
    Cookie: `mac=${mac}; stb_lang=en; timezone=Europe/Istanbul`,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const res = await fetch(fullUrl, {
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
    const parsed = JSON.parse(text.trim());
    return { ok: true, status: 200, data: parsed };
  } catch {
    return { ok: false, status: 504, data: null };
  } finally {
    clearTimeout(timer);
  }
}

async function getOrInitPortalSessionOnStream(rawPortalUrl, mac, forceFresh = false) {
  const epInfo = buildPortalCandidateEndpoints(rawPortalUrl);
  if (!epInfo || !mac) return null;

  const sessKey = `${epInfo.origin}|${mac}`;
  if (!forceFresh) {
    const cached = portalSessionCache.get(sessKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached;
    }
  } else {
    portalSessionCache.delete(sessKey);
  }

  const dev = deriveDeterministicDeviceFields(mac);

  for (const candidateEp of epInfo.candidates) {
    const hs = await fetchPortalRpcJson(
      candidateEp,
      epInfo.refererDir,
      mac,
      '',
      { type: 'stb', action: 'handshake', token: '', prehash: '0' },
      4600,
    );
    const token = String(hs.data?.js?.token || '').trim();
    if (!hs.ok || !token) continue;

    portalEndpointCache.set(epInfo.origin, candidateEp);
    const random = String(hs.data?.js?.random || '').trim();

    // Oturumu yetkilendirmek icin get_profile cagir
    await fetchPortalRpcJson(
      candidateEp,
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
        ...(random ? { metrics: JSON.stringify({ mac, sn: dev.sn, type: 'STB', model: 'MAG250', uid: '', random }) } : {}),
      },
      4500,
    );

    const sessionObj = {
      apiEndpoint: candidateEp,
      refererDir: epInfo.refererDir,
      mac,
      token,
      expiresAt: Date.now() + 210 * 1000,
    };

    if (portalSessionCache.size > 200) {
      const oldest = portalSessionCache.keys().next().value;
      if (oldest) portalSessionCache.delete(oldest);
    }
    portalSessionCache.set(sessKey, sessionObj);
    return sessionObj;
  }

  return null;
}

async function resolvePortalPlayableUrlWithFailover({
  portalUrl,
  macList,
  portalKind,
  rawCmd,
  episodeNum,
  sid,
}) {
  const cacheKey = `${sid || 'default'}|${portalUrl}|${portalKind}|${rawCmd}|${episodeNum || ''}`;
  if (sid) {
    const cachedLink = portalResolvedLinkCache.get(cacheKey);
    if (cachedLink && cachedLink.expiresAt > Date.now()) {
      return { ok: true, streamUrl: cachedLink.streamUrl, usedMac: cachedLink.usedMac };
    }
  }

  const rpcType = portalKind === 'vod' ? 'vod' : 'itv';
  const maxProfilesToTry = Math.min(macList.length, 4);

  for (let idx = 0; idx < maxProfilesToTry; idx += 1) {
    const mac = macList[idx];
    let sess = await getOrInitPortalSessionOnStream(portalUrl, mac, false);
    if (!sess) continue;

    const createParams = {
      type: rpcType,
      action: 'create_link',
      cmd: rawCmd,
      series: episodeNum ? String(episodeNum) : '',
      forced_storage: 'undefined',
      disable_ad: '0',
      download: '0',
    };

    let linkRes = await fetchPortalRpcJson(
      sess.apiEndpoint,
      sess.refererDir,
      mac,
      sess.token,
      createParams,
      5200,
    );

    let extractedUrl = stripPortalCmdPrefix(linkRes.data?.js?.cmd || linkRes.data?.js?.url || '');

    // Token bayatlamissa 1 kez taze handshake ile yenile
    if (!extractedUrl || !isPublicFetchableUrl(extractedUrl)) {
      sess = await getOrInitPortalSessionOnStream(portalUrl, mac, true);
      if (sess) {
        linkRes = await fetchPortalRpcJson(
          sess.apiEndpoint,
          sess.refererDir,
          mac,
          sess.token,
          createParams,
          5200,
        );
        extractedUrl = stripPortalCmdPrefix(linkRes.data?.js?.cmd || linkRes.data?.js?.url || '');
      }
    }

    // Eger cmd'nin kendisi zaten dogrudan acik bir URL ise yedek olarak degerlendir
    if (!extractedUrl || !isPublicFetchableUrl(extractedUrl)) {
      const fallbackFromCmd = stripPortalCmdPrefix(rawCmd);
      if (fallbackFromCmd && isPublicFetchableUrl(fallbackFromCmd)) {
        extractedUrl = fallbackFromCmd;
      }
    }

    if (extractedUrl && isPublicFetchableUrl(extractedUrl)) {
      if (sid) {
        if (portalResolvedLinkCache.size > 250) {
          const firstK = portalResolvedLinkCache.keys().next().value;
          if (firstK) portalResolvedLinkCache.delete(firstK);
        }
        // VOD Range parcalarinda (1MB -> Cues -> 6MB) ayni gecici linki 25 sn koru ki her Range'de yeni token uretmesin!
        portalResolvedLinkCache.set(cacheKey, {
          streamUrl: extractedUrl,
          usedMac: mac,
          expiresAt: Date.now() + (portalKind === 'vod' ? 45000 : 12000),
        });
      }
      return { ok: true, streamUrl: extractedUrl, usedMac: mac };
    }
  }

  return { ok: false, streamUrl: '', usedMac: '' };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Expose-Headers', 'Accept-Ranges, Content-Length, Content-Range, Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  let mode = firstQueryParam(req.query?.mode).toLowerCase() || 'm3u8';
  const selfOrigin = getSelfOrigin(req);

  // 1. Saglik Kontrolu
  if (mode === 'health') {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: true,
      service: 'izle-vercel-stream-tunnel',
      version: '1.7.0',
      quotaShieldDefault: true,
      supportsAllPorts: true,
      cachedChannels: tokenCache.size,
      ts: Date.now(),
    });
  }

  // 1b. SUNUCU TARAFI KESIN VERCEL 10 GB KOTA SIGORTASI (v52):
  // Masaustu VLC, eski kayitli kanal veya arka plan sekmesi yanlislikla vercel.app/api/stream adresine
  // istek atsa bile allow_vercel_quota=1 acikca gonderilmedikce Vercel uzerinden TEK BAYT video cikmaz!
  const allowVercelQuota =
    firstQueryParam(req.query?.allow_vercel_quota) === '1' ||
    process.env.ALLOW_VERCEL_STREAM_TUNNEL === '1';
  if (!allowVercelQuota) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(403).json({
      ok: false,
      quotaShieldBlocked: true,
      error:
        'Vercel 10 GB Kota Kalkani (Sunucu Sigortasi) aktif: Video trafigi yerel motor (127.0.0.1:47831 / TV .ipk) veya Cloudflare Worker uzerinden akmalidir.',
    });
  }

  // 2. Arka Plan 50/60 FPS Olcum Ucu (?mode=probe&url=...)
  if (mode === 'probe') {
    const rawTarget = firstQueryParam(req.query?.url) || firstQueryParam(req.query?.id);
    const bypassCache = firstQueryParam(req.query?.fresh) === '1';
    if (!rawTarget) {
      return res.status(400).json({ ok: false, error: 'url parametresi gerekli.' });
    }

    const huhuTarget = parseHuhuTargetInput(rawTarget);
    const cacheKey = huhuTarget
      ? `huhu:${huhuTarget.baseDomain}:${huhuTarget.channelId}`
      : `url:${rawTarget}`;

    if (!bypassCache) {
      const cached = probeCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return res.status(200).json({ ...cached.payload, cached: true });
      }
    }

    let targetStreamUrl = rawTarget;
    let refHeaders = resolveRefHeaders(req.query, rawTarget);

    if (huhuTarget) {
      const state = await getOrResolveHuhuToken(
        huhuTarget.baseDomain,
        huhuTarget.channelId,
        bypassCache,
      );
      if (!state.ok) {
        return res.status(200).json({
          ok: false,
          reachable: false,
          fps: null,
          isHighFps: false,
          resolution: '',
          error: state.error,
        });
      }
      targetStreamUrl = state.entry.streamUrl;
      refHeaders = {
        origin: `https://www.${huhuTarget.baseDomain}`,
        referer: `https://www.${huhuTarget.baseDomain}/`,
        customRefUrl: '',
        huhuDomain: huhuTarget.baseDomain,
      };
    } else if (rawTarget.includes('/api/stream')) {
      try {
        const parsedSelf = new URL(rawTarget, selfOrigin || 'https://localhost');
        const uParam = parsedSelf.searchParams.get('u');
        if (uParam) {
          targetStreamUrl = fromB64Url(uParam);
        }
      } catch {
        // Keep rawTarget
      }
    }

    const probe = await probeStreamOnNode(targetStreamUrl, refHeaders);
    if (!probe.ok) {
      return res.status(200).json({
        ok: false,
        reachable: false,
        fps: null,
        isHighFps: false,
        resolution: '',
        error: probe.error,
      });
    }

    const payload = {
      ok: true,
      reachable: true,
      fps: probe.fps,
      isHighFps: typeof probe.fps === 'number' && probe.fps >= 45,
      resolution: probe.resolution || '',
      checkedAt: Date.now(),
    };
    probeCache.set(cacheKey, { payload, expiresAt: Date.now() + PROBE_CACHE_TTL_MS });
    return res.status(200).json(payload);
  }

  // 3. Kalici Huhu / Kool / Oha / Vavoo Kanal Tuneli (?mode=play&domain=huhu.to&id=3295699287&type=m3u8)
  if (mode === 'play') {
    const baseDomain = sanitizeHuhuDomain(
      firstQueryParam(req.query?.domain) || firstQueryParam(req.query?.d) || 'huhu.to',
    );
    const rawId = firstQueryParam(req.query?.id) || firstQueryParam(req.query?.url);
    const parsedTarget = parseHuhuTargetInput(rawId);
    const channelId = parsedTarget ? parsedTarget.channelId : rawId.replace(/\.m3u8$/i, '');
    const forceFresh = firstQueryParam(req.query?.fresh) === '1';

    if (!channelId) {
      return res.status(400).json({ ok: false, error: 'Gecerli kanal id gerekli.' });
    }

    let state = await getOrResolveHuhuToken(baseDomain, channelId, forceFresh);
    if (!state.ok) {
      return res.status(502).json({ ok: false, error: state.error });
    }

    const refHeaders = {
      origin: `https://www.${baseDomain}`,
      referer: `https://www.${baseDomain}/`,
      customRefUrl: '',
      huhuDomain: baseDomain,
    };

    let playlistRes = await fetchUpstreamTextPlaylist(state.entry.streamUrl, refHeaders);

    for (let retry = 0; !playlistRes.ok && retry < 2; retry += 1) {
      const failedUrl = state.entry.streamUrl;
      await sleep(retry === 0 ? 320 : 650);
      state = await getOrResolveHuhuToken(baseDomain, channelId, true, failedUrl);
      if (!state.ok) {
        return res.status(502).json({ ok: false, error: state.error });
      }
      playlistRes = await fetchUpstreamTextPlaylist(state.entry.streamUrl, refHeaders);
    }

    if (!playlistRes.ok) {
      tokenCache.delete(`${baseDomain}:${channelId}`);
      return res.status(502).json({
        ok: false,
        error: `Yayin sunucusu yanit vermedi (HTTP ${playlistRes.status}).`,
      });
    }

    const body = rewritePlaylistForVercelTunnel(
      playlistRes.text,
      playlistRes.finalUrl,
      selfOrigin,
      refHeaders,
      { allowVercelQuota },
    );

    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.status(200).send(body);
  }

  // 3b. Dinamik STB Portal Akis Cozucu (?mode=portal&p=<b64Portal>&m=<b64Macs>&kind=itv|vod&cmd=<b64Cmd>&ep=...)
  let portalResolvedTargetUrl = '';
  if (mode === 'portal') {
    let portalUrl = '';
    let macsRaw = '';
    let rawCmd = '';
    try {
      const pB64 = firstQueryParam(req.query?.p);
      const mB64 = firstQueryParam(req.query?.m);
      const cB64 = firstQueryParam(req.query?.cmd);
      portalUrl = pB64 ? fromB64Url(pB64).trim() : '';
      macsRaw = mB64 ? fromB64Url(mB64).trim() : '';
      rawCmd = cB64 ? fromB64Url(cB64).trim() : '';
    } catch {
      return res.status(400).json({ ok: false, error: 'Gecersiz kodlanmis portal parametresi.' });
    }

    const macList = parseMacListParamNode(macsRaw);
    const portalKind = firstQueryParam(req.query?.kind).toLowerCase() === 'vod' ? 'vod' : 'itv';
    const episodeNum = firstQueryParam(req.query?.ep);
    const fmtHint = firstQueryParam(req.query?.fmt).toLowerCase();
    const sid = firstQueryParam(req.query?.sid);

    if (!portalUrl || macList.length === 0 || !rawCmd) {
      return res.status(400).json({ ok: false, error: 'Eksik portal, profil veya komut bilgisi.' });
    }

    const resolvedPortal = await resolvePortalPlayableUrlWithFailover({
      portalUrl,
      macList,
      portalKind,
      rawCmd,
      episodeNum,
      sid,
      allowVercelQuota,
    });

    if (!resolvedPortal.ok || !resolvedPortal.streamUrl) {
      return res.status(502).json({
        ok: false,
        error: 'Portal uzerinden aktif yayin baglantisi uretilemedi.',
      });
    }

    portalResolvedTargetUrl = resolvedPortal.streamUrl;
    const cleanResolvedPath = portalResolvedTargetUrl.split('?')[0].toLowerCase();
    const looksResolvedHls =
      cleanResolvedPath.endsWith('.m3u8') ||
      cleanResolvedPath.endsWith('.m3u') ||
      /[?&](?:extension|type|output|format)=(?:m3u8|hls)(?:&|$)/i.test(portalResolvedTargetUrl);

    // Eger istemci Direkt TS (fmt=ts) ile sorduysa fakat portal yalnizca HLS (.m3u8) dondurduyse,
    // 415 dondur ki oynatici aninda 2. varyant olan HLS (.m3u8) moduna gecsin!
    if (fmtHint === 'ts' && looksResolvedHls) {
      return res.status(415).json({
        ok: false,
        error: 'Portal bu kanal icin HLS (.m3u8) akisi dondurdu.',
      });
    }

    if (fmtHint === 'm3u8') {
      mode = 'm3u8';
    } else if (portalKind === 'vod') {
      mode = looksResolvedHls ? 'm3u8' : 'seg';
    } else {
      mode = looksResolvedHls ? 'm3u8' : 'seg';
    }
  }

  // Hedef URL ayiklama (mode=m3u8, mode=seg ve cozulmus mode=portal icin)
  const b64Param = firstQueryParam(req.query?.u);
  const directParam = firstQueryParam(req.query?.url);
  let targetUrl = portalResolvedTargetUrl;
  if (!targetUrl) {
    try {
      if (b64Param) {
        targetUrl = fromB64Url(b64Param).trim();
      } else if (directParam) {
        targetUrl = directParam;
      }
    } catch {
      return res.status(400).json({ ok: false, error: 'Gecersiz kodlanmis URL parametresi.' });
    }
  }

  if (!isPublicFetchableUrl(targetUrl)) {
    return res.status(400).json({ ok: false, error: 'Gecersiz veya izin verilmeyen hedef URL.' });
  }

  const refHeaders = resolveRefHeaders(req.query, targetUrl);

  // 4. Evrensel HTTP / :8008 / Sentetik Master HLS Token Sabitleyici (.m3u8) Tuneli (?mode=m3u8&u=...)
  if (mode === 'm3u8') {
    const sid = firstQueryParam(req.query?.sid);
    const isChildPlaylist = firstQueryParam(req.query?.child) === '1';
    const origB64 = firstQueryParam(req.query?.orig);

    const prefetchKey = `${sid}|${targetUrl}`;
    const prefetched = prefetchedPlaylistCache.get(prefetchKey);
    if (prefetched) {
      prefetchedPlaylistCache.delete(prefetchKey);
      if (prefetched.expiresAt > Date.now()) {
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        return res.status(200).send(prefetched.body);
      }
    }

    const rawFreshFlag = firstQueryParam(req.query?.fresh) === '1';
    const freshOnceToken = `${sid || firstQueryParam(req.query?._t) || ''}|${targetUrl}`;
    let shouldEvictOnce = false;
    if (rawFreshFlag && !consumedFreshSidSet.has(freshOnceToken)) {
      if (consumedFreshSidSet.size > 400) consumedFreshSidSet.clear();
      consumedFreshSidSet.add(freshOnceToken);
      shouldEvictOnce = true;
    }

    let playlistRes = await fetchUpstreamTextPlaylist(
      targetUrl,
      refHeaders,
      shouldEvictOnce,
      sid,
    );

    // Sabitlenmis (child=1 & orig=...) kenar token 30-60 dk sonra suresi bittiginde orijinal giristen yenile
    if (
      !playlistRes.ok &&
      isChildPlaylist &&
      origB64 &&
      (playlistRes.status === 401 ||
        playlistRes.status === 403 ||
        playlistRes.status === 404 ||
        playlistRes.status === 410)
    ) {
      try {
        const origUrl = fromB64Url(origB64).trim();
        if (origUrl && origUrl !== targetUrl && isPublicFetchableUrl(origUrl)) {
          const renewed = await fetchUpstreamTextPlaylist(origUrl, refHeaders, true, sid);
          if (renewed.ok) {
            playlistRes = renewed;
          }
        }
      } catch {
        // Ignore malformed orig
      }
    }

    if (!playlistRes.ok) {
      return res.status(playlistRes.status || 502).json({
        ok: false,
        error: `HLS m3u8 listesi okunamadi (HTTP ${playlistRes.status}).`,
      });
    }

    const rewrittenMediaBody = rewritePlaylistForVercelTunnel(
      playlistRes.text,
      playlistRes.finalUrl,
      selfOrigin,
      refHeaders,
      {
        customRefUrl: playlistRes.effectiveCustomRefUrl,
        cookie: playlistRes.cookie,
        ua: playlistRes.ua,
        sid,
      },
    );

    // SENTETIK MASTER PLAYLIST SABITLEME:
    // Giris istegi (child !== '1') 302 ile kenar token URL'sine yonlendiyse ve donen icerik bir Medya Listesi ise:
    // hls.js LevelLoader'i dogrudan sabitlenmis token URL'sine kilitle ki /live/user/pass/ her 3 sn'de bir vurulmasin!
    if (
      !isChildPlaylist &&
      !refHeaders.huhuDomain &&
      playlistRes.finalUrl !== targetUrl &&
      !playlistRes.text.includes('#EXT-X-STREAM-INF')
    ) {
      if (prefetchedPlaylistCache.size > 120) {
        prefetchedPlaylistCache.clear();
      }
      prefetchedPlaylistCache.set(`${sid}|${playlistRes.finalUrl}`, {
        body: rewrittenMediaBody,
        expiresAt: Date.now() + 3500,
      });

      const prefix = selfOrigin ? `${selfOrigin}/api/stream` : '/api/stream';
      const extraParts = [];
      if (playlistRes.effectiveCustomRefUrl) {
        extraParts.push(`r=${toB64Url(playlistRes.effectiveCustomRefUrl)}`);
      }
      if (sid) extraParts.push(`sid=${encodeURIComponent(sid)}`);
      if (playlistRes.ua === VLC_USER_AGENT) extraParts.push('ua=vlc');
      if (playlistRes.cookie) extraParts.push(`c=${toB64Url(playlistRes.cookie)}`);
      const extraSuffix = extraParts.length > 0 ? `&${extraParts.join('&')}` : '';

      const pinnedChildUrl = `${prefix}?mode=m3u8&u=${toB64Url(
        playlistRes.finalUrl,
      )}&child=1&orig=${toB64Url(targetUrl)}${extraSuffix}&type=m3u8`;

      const syntheticMaster = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-STREAM-INF:BANDWIDTH=5000000
${pinnedChildUrl}
`;
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      return res.status(200).send(syntheticMaster);
    }

    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.status(200).send(rewrittenMediaBody);
  }

  // 5. Video Parcasi (.ts / .m4s / key) ve Akilli 1MB/6MB Pencereli + Oto-Tekrarli VOD (.mp4 / .mkv) Borusu
  if (mode === 'seg') {
    const extHintParam = firstQueryParam(req.query?.ext).toLowerCase();
    const cleanTargetPath = targetUrl.split('?')[0].toLowerCase();
    const isVodTarget =
      extHintParam === 'mp4' ||
      /\.(mp4|mkv|m4v|mov|webm|avi|mpg|mpeg|flv)$/.test(cleanTargetPath) ||
      /\/(?:movie|series)\/[^/]+\/[^/]+\//i.test(cleanTargetPath);

    const controller = new AbortController();
    // Soguk rclone / arsiv diskinden uyanan IPTV VOD filmleri ilk istekte 14-20 sn surebildigi icin VOD'a 22 sn tani!
    const connectTimer = setTimeout(() => controller.abort(), isVodTarget ? 22000 : 12000);

    const rawRangeHeader = req.headers.range || req.headers.Range;
    const rawRange = typeof rawRangeHeader === 'string' ? rawRangeHeader.trim() : '';
    const hasRange = Boolean(rawRange);

    // KRITIK 1: VOD (.mkv / .mp4) ilk baslik yoklamasinda (bytes=0-) 1 MB, devam akisinda 6 MB pencere kullan!
    // 1 MB ilk parca ~60ms icinde bitip 1/1 Xtream koltugunu aninda bosalttigi icin tarayicinin hemen pesinden
    // gonderdigi dosya-sonu indeks (MKV Cues / MP4 moov) istegi HIC 1/1 koltuk cakismasina takilmaz!
    let effectiveRange = rawRange;
    let wasVodRangeClamped = false;
    if (isVodTarget && hasRange) {
      const rm = rawRange.match(/^bytes=(\d+)-(\d*)$/i);
      if (rm) {
        const startByte = Number.parseInt(rm[1], 10);
        const endByte = rm[2] ? Number.parseInt(rm[2], 10) : null;
        const windowBytes =
          startByte === 0 ? INITIAL_VOD_PROBE_CHUNK_BYTES : STREAM_VOD_RANGE_CHUNK_BYTES;
        if (
          Number.isFinite(startByte) &&
          (endByte === null || endByte - startByte >= windowBytes)
        ) {
          effectiveRange = `bytes=${startByte}-${startByte + windowBytes - 1}`;
          wasVodRangeClamped = true;
        }
      }
    }

    // KRITIK 2: Tarayici videodan ciktigi an (res.on('close')) upstream IPTV soketini milisaniyesinde dusur!
    // (Node 18/20+ ve Vercel'de GET istegi govdesiz oldugu icin req.on('close') yanit kapanisini yakalamayabilir;
    // esas yanit soketi kapanisi res.on('close') uzerinden yakalanir!)
    let aborted = false;
    let activeReader = null;
    let liveSliceRotateTimer = null;

    const abortUpstreamImmediately = () => {
      if (aborted) return;
      aborted = true;
      if (liveSliceRotateTimer) {
        clearTimeout(liveSliceRotateTimer);
        liveSliceRotateTimer = null;
      }
      if (activeReader) {
        try {
          void activeReader.cancel().catch(() => undefined);
        } catch {
          // Ignore
        }
      }
      controller.abort();
    };

    res.on('close', () => {
      if (!res.writableEnded) {
        abortUpstreamImmediately();
      }
    });
    res.on('error', abortUpstreamImmediately);
    req.on('aborted', abortUpstreamImmediately);

    const fetchMethod = req.method === 'HEAD' ? 'HEAD' : 'GET';

    const fetchSegHopByHop = async (startUrl, uaToUse, rangeToSend, initCookie) => {
      let curUrl = startUrl;
      let curCookie = initCookie || '';

      for (let hop = 0; hop < 4; hop += 1) {
        if (!isPublicFetchableUrl(curUrl)) {
          return { res: null, finalUrl: curUrl, cookie: curCookie };
        }

        const hdrs = {
          Accept: '*/*',
          'User-Agent': uaToUse,
          ...(refHeaders.origin ? { Origin: refHeaders.origin } : {}),
          ...(refHeaders.referer ? { Referer: refHeaders.referer } : {}),
          ...(curCookie ? { Cookie: curCookie } : {}),
          ...(rangeToSend ? { Range: rangeToSend } : {}),
        };

        let r;
        try {
          r = await fetch(curUrl, {
            method: fetchMethod,
            redirect: 'manual',
            headers: hdrs,
            signal: controller.signal,
          });
        } catch (fetchErr) {
          if (aborted || controller.signal.aborted) {
            throw fetchErr;
          }
          return { res: null, finalUrl: curUrl, cookie: curCookie };
        }

        curCookie = mergeSetCookiesOnNode(r.headers, curCookie);

        if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
          const nextUrl = new URL(r.headers.get('location').trim(), curUrl).href;
          if (nextUrl && nextUrl !== curUrl) {
            try {
              await r.body?.cancel();
            } catch {
              // Ignore
            }
            curUrl = nextUrl;
            continue;
          }
        }

        return { res: r, finalUrl: curUrl, cookie: curCookie };
      }

      return { res: null, finalUrl: curUrl, cookie: curCookie };
    };

    try {
      const initialUa = refHeaders.userAgent || USER_AGENT;
      let hopOut = await fetchSegHopByHop(
        targetUrl,
        initialUa,
        effectiveRange,
        refHeaders.cookie || '',
      );

      // Clamped Range dosya boyutu sinirinda 416 donduyse orijinal Range ile tekrar dene
      if (
        wasVodRangeClamped &&
        hopOut.res &&
        (hopOut.res.status === 416 || hopOut.res.status === 400)
      ) {
        try {
          await hopOut.res.body?.cancel();
        } catch {
          // Ignore
        }
        hopOut = await fetchSegHopByHop(
          hopOut.finalUrl || targetUrl,
          initialUa,
          rawRange,
          hopOut.cookie,
        );
      }

      // Chrome UA ile 401/403 donduyse ve Huhu degilse VLC UA ile yedek deneme yap
      if (
        hopOut.res &&
        (hopOut.res.status === 401 || hopOut.res.status === 403) &&
        !refHeaders.huhuDomain &&
        initialUa !== VLC_USER_AGENT
      ) {
        try {
          await hopOut.res.body?.cancel();
        } catch {
          // Ignore
        }
        hopOut = await fetchSegHopByHop(
          hopOut.finalUrl || targetUrl,
          VLC_USER_AGENT,
          effectiveRange,
          hopOut.cookie,
        );
      }

      // KRITIK VOD KURTARICI: Tarayici <video> ard arda Range (baslik -> dosya sonu Cues -> akis) attiginda
      // 1/1 IPTV sunucusu onceki soketi dusurmekte 0.8-1.5 sn gecikirse veya rclone diski uyaniyorsa (403/429/458/502/503/504),
      // <video>'ya hata dondurup yayini bozmak yerine sunucu icinde 2 kez bekleyerek seffaf tekrar dene!
      if (isVodTarget && !aborted) {
        const retryableStatuses = new Set([401, 403, 404, 429, 458, 500, 502, 503, 504]);
        const retryDelaysMs = [550, 1150, 1950];
        for (let vodRetry = 0; vodRetry < retryDelaysMs.length && !aborted; vodRetry += 1) {
          const curSt = hopOut.res ? hopOut.res.status : 502;
          if (hopOut.res && !retryableStatuses.has(curSt)) break;
          try {
            await hopOut.res?.body?.cancel();
          } catch {
            // Ignore
          }
          await sleep(retryDelaysMs[vodRetry]);
          if (aborted) break;
          hopOut = await fetchSegHopByHop(
            targetUrl,
            vodRetry >= 1 ? VLC_USER_AGENT : initialUa,
            effectiveRange,
            hopOut.cookie || refHeaders.cookie || '',
          );
        }
      }

      clearTimeout(connectTimer);

      const upstreamRes = hopOut.res;
      if (!upstreamRes) {
        return res.status(502).send('Too many segment redirects or blocked host');
      }

      if (upstreamRes.status >= 400) {
        const errStatus = upstreamRes.status;
        try {
          await upstreamRes.body?.cancel();
        } catch {
          // Ignore
        }
        res.setHeader('Cache-Control', 'no-store');
        return res.status(errStatus).send(`Upstream segment HTTP ${errStatus}`);
      }

      const isExplicitTsPath =
        cleanTargetPath.endsWith('.ts') ||
        cleanTargetPath.endsWith('.m2ts') ||
        cleanTargetPath.endsWith('.mpg') ||
        cleanTargetPath.endsWith('.mpeg');
      const fallbackMime = cleanTargetPath.endsWith('.mkv')
        ? 'video/x-matroska'
        : cleanTargetPath.endsWith('.webm')
        ? 'video/webm'
        : !isExplicitTsPath &&
          (cleanTargetPath.endsWith('.mp4') ||
            cleanTargetPath.endsWith('.m4v') ||
            cleanTargetPath.endsWith('.mov') ||
            extHintParam === 'mp4')
        ? 'video/mp4'
        : 'video/mp2t';

      const rawUpstreamType = (upstreamRes.headers.get('content-type') || '').trim();
      if (rawUpstreamType.toLowerCase().includes('text/html')) {
        try {
          await upstreamRes.body?.cancel();
        } catch {
          // Ignore
        }
        return res.status(403).send('Blocked HTML response from upstream');
      }
      const contentType = rawUpstreamType || fallbackMime;

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
      const contentLength = upstreamRes.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      const contentRange = upstreamRes.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      const acceptRanges = upstreamRes.headers.get('accept-ranges');
      if (acceptRanges) {
        res.setHeader('Accept-Ranges', acceptRanges);
      } else if (upstreamRes.status === 206 || contentRange || isVodTarget) {
        res.setHeader('Accept-Ranges', 'bytes');
      }

      if (fetchMethod === 'HEAD' || !upstreamRes.body) {
        return res.status(upstreamRes.status).end();
      }

      res.status(upstreamRes.status);
      const reader = upstreamRes.body.getReader();
      activeReader = reader;

      // KRITIK 3: Kesintisiz canli .ts akislarinda Vercel'in 60. saniyedeki SIGKILL / konteyner dondurma
      // kesintisine HIC yakalanmamak icin 46. saniyede kontrollu TCP FIN gondererek dilimi temiz kapat!
      // (Konteyner 60. sn'de dondurulursa IPTV sunucusuna TCP FIN gitmez ve 1/1 koltuk 5-15 dk kilitli kalir!)
      let gracefulRotateTriggered = false;
      if (!hasRange && !isVodTarget) {
        liveSliceRotateTimer = setTimeout(() => {
          gracefulRotateTriggered = true;
          abortUpstreamImmediately();
        }, LIVE_TS_GRACEFUL_SLICE_MS);
      }

      try {
        while (!aborted && !res.destroyed && !res.writableEnded) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0 && !aborted && !res.destroyed) {
            const ok = res.write(
              Buffer.from(value.buffer, value.byteOffset, value.byteLength),
            );
            if (!ok && !aborted && !res.destroyed) {
              await new Promise((resolve) => {
                const onDone = () => {
                  res.removeListener('drain', onDone);
                  res.removeListener('close', onDone);
                  res.removeListener('error', onDone);
                  resolve();
                };
                res.once('drain', onDone);
                res.once('close', onDone);
                res.once('error', onDone);
              });
            }
          }
        }
      } catch {
        // Controlled abort (client exit or 46s graceful slice rotation)
        if (gracefulRotateTriggered) {
          // Expected graceful slice rotation
        }
      } finally {
        if (liveSliceRotateTimer) {
          clearTimeout(liveSliceRotateTimer);
          liveSliceRotateTimer = null;
        }
        activeReader = null;
        try {
          await reader.cancel();
        } catch {
          // Ignore
        }
        controller.abort();
        if (!res.writableEnded && !res.destroyed) {
          res.end();
        }
      }
      return;
    } catch {
      clearTimeout(connectTimer);
      if (liveSliceRotateTimer) {
        clearTimeout(liveSliceRotateTimer);
        liveSliceRotateTimer = null;
      }
      if (!res.headersSent) {
        return res.status(502).send('Upstream segment connection failed');
      }
      if (!res.writableEnded && !res.destroyed) {
        res.end();
      }
      return;
    }
  }

  return res.status(400).json({ ok: false, error: 'Bilinmeyen stream modu.' });
}
