import type { StreamSource } from '../types/stream';
import {
  buildStreamTunnelEndpointUrl,
  getActiveLocalStreamEngineOrigin,
  isVercelQuotaShieldEnabled,
  WINDOWS_LOCAL_ENGINE_ORIGIN,
} from './localStreamEngine';

const HUHU_DOMAINS = new Set(['huhu.to', 'oha.to', 'kool.to', 'vavoo.to']);
const HUHU_WORKER_URL_STORAGE_KEY = 'stream-hub-huhu-worker-url-v1';

export type ParsedHuhuTarget = {
  baseDomain: string;
  channelId: string;
  canonicalPlayUrl: string;
};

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

export type HuhuResolveVia =
  | 'cloudflare-worker'
  | 'vercel-tunnel'
  | 'chrome-bridge'
  | 'vercel-api';

export type HuhuResolveResult = {
  ok: boolean;
  playUrl: string;
  streamUrl: string;
  name: string;
  live: boolean;
  format: string;
  isHttps: boolean;
  via: HuhuResolveVia | null;
  errorMessage: string | null;
};

type CachedHuhuResolution = {
  result: HuhuResolveResult;
  expiresAt: number;
};

const SHORT_RESOLVE_CACHE_TTL_MS = 20_000;
const resolveCache = new Map<string, CachedHuhuResolution>();

export function normalizeHuhuWorkerBaseUrl(rawInput: string): string {
  if (typeof rawInput !== 'string') return '';
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
      return '';
    }
    return parsed.origin;
  } catch {
    return '';
  }
}

export function getHuhuWorkerBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const saved = localStorage.getItem(HUHU_WORKER_URL_STORAGE_KEY) ?? '';
    return normalizeHuhuWorkerBaseUrl(saved);
  } catch {
    return '';
  }
}

export function setHuhuWorkerBaseUrl(rawInput: string): string {
  const normalized = normalizeHuhuWorkerBaseUrl(rawInput);
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        localStorage.setItem(HUHU_WORKER_URL_STORAGE_KEY, normalized);
      } else {
        localStorage.removeItem(HUHU_WORKER_URL_STORAGE_KEY);
      }
      resolveCache.clear();
    } catch {
      // Ignore storage errors
    }
  }
  return normalized;
}

export function toBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function isCloudflareSafeStreamPort(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return CF_SAFE_PORTS.has(parsed.port);
  } catch {
    return false;
  }
}

export function getPanelSelfOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return '';
}

export function buildLocalVlcPipeStreamUrl(
  localOrigin: string,
  rawSourceUrl: string,
): string {
  const cleanOrigin = localOrigin.replace(/\/+$/, '');
  const huhuTarget = parseAnyHuhuTarget(rawSourceUrl);
  if (huhuTarget) {
    const workerBase = getHuhuWorkerBaseUrl();
    const webOrigin = getPanelSelfOrigin();
    const wParam = workerBase ? `&w=${encodeURIComponent(toBase64UrlUtf8(workerBase))}` : '';
    const pParam =
      webOrigin && !webOrigin.includes('127.0.0.1')
        ? `&panel=${encodeURIComponent(toBase64UrlUtf8(webOrigin))}`
        : '';
    return `${cleanOrigin}/api/stream?mode=vlcpipe&domain=${encodeURIComponent(
      huhuTarget.baseDomain,
    )}&id=${encodeURIComponent(huhuTarget.channelId)}${wParam}${pParam}&_t=${Date.now()}`;
  }

  const unwrapped = unwrapExternalStreamWithMeta(rawSourceUrl);
  const srcUrl = (unwrapped.streamUrl || rawSourceUrl).trim();
  if (!srcUrl) return '';
  const refParam = unwrapped.referer
    ? `&r=${encodeURIComponent(toBase64UrlUtf8(unwrapped.referer))}`
    : '';
  return `${cleanOrigin}/api/stream?mode=vlcpipe&src=${encodeURIComponent(
    toBase64UrlUtf8(srcUrl),
  )}${refParam}&_t=${Date.now()}`;
}

export function buildLocalEngineHuhuPlayUrl(
  localOrigin: string,
  target: ParsedHuhuTarget,
  fresh = false,
): string {
  const workerBase = getHuhuWorkerBaseUrl();
  const webOrigin = getPanelSelfOrigin();
  const wParam = workerBase ? `&w=${encodeURIComponent(toBase64UrlUtf8(workerBase))}` : '';
  const pParam =
    webOrigin && !webOrigin.includes('127.0.0.1')
      ? `&panel=${encodeURIComponent(toBase64UrlUtf8(webOrigin))}`
      : '';
  return `${localOrigin}/api/stream?mode=play&domain=${encodeURIComponent(
    target.baseDomain,
  )}&id=${encodeURIComponent(target.channelId)}${wParam}${pParam}&type=m3u8${
    fresh ? `&fresh=1&_t=${Date.now()}` : ''
  }`;
}

export function buildVercelTunnelPlayUrl(
  target: ParsedHuhuTarget,
  fresh = false,
): string {
  const localOrigin = getActiveLocalStreamEngineOrigin();
  if (localOrigin) {
    return buildLocalEngineHuhuPlayUrl(localOrigin, target, fresh);
  }
  const workerBase = getHuhuWorkerBaseUrl();
  const query = `mode=play&domain=${encodeURIComponent(
    target.baseDomain,
  )}&id=${encodeURIComponent(target.channelId)}&type=m3u8${
    fresh ? `&fresh=1&_t=${Date.now()}` : ''
  }`;
  const built = buildStreamTunnelEndpointUrl(query);
  if (built) return built;
  if (workerBase) {
    return buildWorkerPlayUrl(workerBase, target);
  }
  return target.canonicalPlayUrl;
}

export function parseVercelTunnelHuhuUrl(rawInput: string): ParsedHuhuTarget | null {
  if (typeof rawInput !== 'string') return null;
  const trimmed = rawInput.trim();
  if (!trimmed || !trimmed.includes('/api/stream')) return null;

  try {
    const base =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://izle-panel.local';
    const parsed = new URL(trimmed, base);
    if (parsed.pathname !== '/api/stream') return null;
    if ((parsed.searchParams.get('mode') || '').toLowerCase() !== 'play') return null;

    const rawId = (parsed.searchParams.get('id') || '').trim().replace(/\.m3u8$/i, '');
    if (!rawId) return null;
    const domRaw = (parsed.searchParams.get('domain') || parsed.searchParams.get('d') || 'huhu.to')
      .trim()
      .toLowerCase()
      .replace(/^www\d*\./, '');
    const baseDomain = HUHU_DOMAINS.has(domRaw) ? domRaw : 'huhu.to';
    return {
      baseDomain,
      channelId: rawId,
      canonicalPlayUrl: `https://${baseDomain}/live/play/${rawId}`,
    };
  } catch {
    return null;
  }
}

export function fromBase64UrlUtf8(b64url: string): string {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

let streamSessionSeq = 0;

export function withFreshStreamAttemptParams(rawUrl: string): string {
  if (!rawUrl || !isAlreadyProxiedStreamUrl(rawUrl)) {
    return rawUrl;
  }
  try {
    const baseOrigin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://localhost';
    const isRelative = rawUrl.startsWith('/');
    const parsed = new URL(rawUrl, baseOrigin);
    // KRITIK: URL icine ASLA kalici fresh=1 yazma (hls.js ayni URL'yi her 3 sn'de bir yeniledigi icin
    // fresh=1 her 3 sn'de aktif IPTV oturumunu silip 1. dakikada sunucu engelini tetikliyordu!).
    // Bunun yerine benzersiz oturum kimligi (sid) ata: ilk istek taze oturum acar, sonraki 3 sn yenilemeleri ayni sid'i korur!
    parsed.searchParams.delete('fresh');
    parsed.searchParams.delete('_t');
    streamSessionSeq = (streamSessionSeq + 1) % 100000;
    parsed.searchParams.set('sid', `${Date.now().toString(36)}-${streamSessionSeq}`);
    return isRelative ? `${parsed.pathname}${parsed.search}${parsed.hash}` : parsed.href;
  } catch {
    return rawUrl;
  }
}

export function isAlreadyProxiedStreamUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  return (
    rawUrl.includes('/api/stream?') ||
    rawUrl.includes('/proxy.m3u8?') ||
    rawUrl.includes('/m3u8?u=') ||
    rawUrl.includes('/seg?u=') ||
    rawUrl.includes('/direct.mp4?') ||
    rawUrl.includes('/direct.ts?') ||
    rawUrl.includes('/direct?') ||
    Boolean(parseWorkerBackedHuhuUrl(rawUrl)) ||
    Boolean(parseVercelTunnelHuhuUrl(rawUrl))
  );
}

export function unwrapWorkerProxiedStreamUrl(
  rawUrl: string,
): { rawStreamUrl: string; inlineReferer: string; refDomain: string } | null {
  if (!rawUrl || rawUrl.includes('/api/stream?') || parseWorkerBackedHuhuUrl(rawUrl)) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.pathname !== '/proxy.m3u8' &&
      parsed.pathname !== '/m3u8' &&
      parsed.pathname !== '/seg' &&
      parsed.pathname !== '/direct.mp4' &&
      parsed.pathname !== '/direct.ts' &&
      parsed.pathname !== '/direct'
    ) {
      return null;
    }

    const uB64 = parsed.searchParams.get('u');
    const uRaw = parsed.searchParams.get('url');
    const rawStreamUrl = uB64 ? fromBase64UrlUtf8(uB64).trim() : (uRaw || '').trim();
    if (!rawStreamUrl || !/^https?:\/\//i.test(rawStreamUrl)) {
      return null;
    }

    const rB64 = parsed.searchParams.get('r');
    const rRaw = parsed.searchParams.get('ref');
    const inlineReferer = rB64 ? fromBase64UrlUtf8(rB64).trim() : (rRaw || '').trim();
    const refDomain = (parsed.searchParams.get('d') || '').trim();

    return { rawStreamUrl, inlineReferer, refDomain };
  } catch {
    return null;
  }
}

// VLC, PotPlayer veya pano kopyalama icin Worker (/direct.mp4?u=..., /seg?u=...) veya
// Vercel Tunel (/api/stream?mode=seg&u=..., mode=m3u8&u=...) icindeki gercek ham yayin URL'sini cikarir.
// Dinamik STB Portal (mode=portal) veya Huhu /play/ linklerinde ise dogrudan tam HTTPS tunel adresini dondurur.
export function unwrapExternalStreamWithMeta(rawUrl: string): {
  streamUrl: string;
  referer: string;
} {
  let trimmed = (rawUrl || '').trim();
  if (!trimmed) return { streamUrl: '', referer: '' };

  let inlineRef = '';
  const pipeIdx = trimmed.indexOf('|');
  if (pipeIdx > 0) {
    const meta = trimmed.slice(pipeIdx + 1).trim();
    trimmed = trimmed.slice(0, pipeIdx).trim();
    const refM = meta.match(/(?:referer|origin)\s*=\s*([^\s|]+)/i);
    if (refM?.[1]) inlineRef = refM[1].trim();
  }

  const baseOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://localhost';

  const fullUrl = trimmed.startsWith('/') ? `${baseOrigin}${trimmed}` : trimmed;

  const workerUnwrapped = unwrapWorkerProxiedStreamUrl(fullUrl);
  if (workerUnwrapped?.rawStreamUrl) {
    const resolvedRef =
      workerUnwrapped.inlineReferer ||
      inlineRef ||
      (workerUnwrapped.refDomain ? `https://www.${workerUnwrapped.refDomain}/` : '');
    return {
      streamUrl: workerUnwrapped.rawStreamUrl,
      referer: resolvedRef,
    };
  }

  const localOriginForExt =
    getActiveLocalStreamEngineOrigin() ||
    (typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent || '')
      ? WINDOWS_LOCAL_ENGINE_ORIGIN
      : '');
  const workerBaseForExt = getHuhuWorkerBaseUrl();

  // Eger kaynak sabit bir Huhu/Kool/Vavoo/Oha adresi ise (https://huhu.to/live/play/3295699287),
  // VLC ham /live/play/ sayfasini dogrudan acamayacagi icin yerel 127.0.0.1:47831 (hem standart hem :8008 port acar!)
  // veya Cloudflare Worker .m3u8 akis koprusune cevir (ASLA vercel.app/api/stream gonderme!):
  const anyHuhuForExt = parseAnyHuhuTarget(fullUrl);
  if (anyHuhuForExt && localOriginForExt) {
    return {
      streamUrl: buildLocalEngineHuhuPlayUrl(localOriginForExt, anyHuhuForExt, false),
      referer: '',
    };
  }

  const directHuhu = parseHuhuPlayTarget(fullUrl);
  if (directHuhu) {
    if (workerBaseForExt) {
      return {
        streamUrl: buildWorkerPlayUrl(workerBaseForExt, directHuhu),
        referer: '',
      };
    }
    const fallbackTunnel = buildStreamTunnelEndpointUrl(
      `mode=play&domain=${encodeURIComponent(directHuhu.baseDomain)}&id=${encodeURIComponent(
        directHuhu.channelId,
      )}&type=m3u8`,
    );
    return {
      streamUrl: fallbackTunnel || directHuhu.canonicalPlayUrl,
      referer: '',
    };
  }

  try {
    const parsed = new URL(fullUrl);
    if (parsed.pathname === '/api/stream') {
      const mode = (parsed.searchParams.get('mode') || '').toLowerCase();
      if (mode === 'portal') {
        parsed.searchParams.delete('fmt');
        parsed.searchParams.delete('allow_vercel_quota');
        if (localOriginForExt) {
          return {
            streamUrl: `${localOriginForExt}/api/stream${parsed.search}`,
            referer: '',
          };
        }
        if (!isVercelQuotaShieldEnabled()) {
          parsed.searchParams.set('allow_vercel_quota', '1');
          return { streamUrl: parsed.href, referer: '' };
        }
        return { streamUrl: '', referer: '' };
      }
      if (mode === 'play') {
        parsed.searchParams.delete('allow_vercel_quota');
        if (localOriginForExt) {
          if (workerBaseForExt && !parsed.searchParams.get('w')) {
            parsed.searchParams.set('w', toBase64UrlUtf8(workerBaseForExt));
          }
          return {
            streamUrl: `${localOriginForExt}/api/stream${parsed.search}`,
            referer: '',
          };
        }
        const huhuTarget = parseVercelTunnelHuhuUrl(parsed.href);
        if (huhuTarget && workerBaseForExt) {
          return {
            streamUrl: buildWorkerPlayUrl(workerBaseForExt, huhuTarget),
            referer: '',
          };
        }
        if (!isVercelQuotaShieldEnabled()) {
          parsed.searchParams.set('allow_vercel_quota', '1');
          return { streamUrl: parsed.href, referer: '' };
        }
        return { streamUrl: huhuTarget?.canonicalPlayUrl || '', referer: '' };
      }

      const rB64 = parsed.searchParams.get('r');
      const rRaw = parsed.searchParams.get('ref');
      const domParam = (parsed.searchParams.get('d') || parsed.searchParams.get('domain') || '').trim();
      const extractedRef = rB64
        ? fromBase64UrlUtf8(rB64).trim()
        : rRaw
        ? rRaw.trim()
        : inlineRef || (domParam ? `https://www.${domParam}/` : '');

      const origB64 = parsed.searchParams.get('orig');
      if (origB64) {
        const decodedOrig = fromBase64UrlUtf8(origB64).trim();
        if (/^https?:\/\//i.test(decodedOrig)) {
          return { streamUrl: decodedOrig, referer: extractedRef };
        }
      }
      const uB64 = parsed.searchParams.get('u');
      if (uB64) {
        const decodedU = fromBase64UrlUtf8(uB64).trim();
        if (/^https?:\/\//i.test(decodedU)) {
          return { streamUrl: decodedU, referer: extractedRef };
        }
      }
      const directParam = (parsed.searchParams.get('url') || '').trim();
      if (/^https?:\/\//i.test(directParam)) {
        return { streamUrl: directParam, referer: extractedRef };
      }
    }
  } catch {
    // Keep fullUrl
  }

  return { streamUrl: fullUrl, referer: inlineRef };
}

export function unwrapAnyProxiedStreamUrl(rawUrl: string): string {
  return unwrapExternalStreamWithMeta(rawUrl).streamUrl;
}

export function upgradeRawStreamUrlForHttpsPlayback(
  rawInput: string,
  options?: {
    forceProxy?: boolean;
    forceVercelTunnel?: boolean;
    defaultRefDomain?: string;
  },
): { finalUrl: string; via: HuhuResolveVia | null } {
  let text = rawInput.trim();
  if (!text) return { finalUrl: '', via: null };

  if (text.toLowerCase().includes('<iframe')) {
    const m = text.match(/\bsrc=["']([^"']+)["']/i);
    if (m?.[1]) text = m[1].trim();
  }

  let inlineReferer = '';
  const pipeIdx = text.indexOf('|');
  if (pipeIdx > 0) {
    const meta = text.slice(pipeIdx + 1).trim();
    text = text.slice(0, pipeIdx).trim();
    const refM = meta.match(/(?:referer|origin)\s*=\s*([^\s|]+)/i);
    if (refM?.[1]) inlineReferer = refM[1].trim();
  }

  let defaultRefDom = options?.defaultRefDomain || '';

  if (isAlreadyProxiedStreamUrl(text)) {
    const activeLocalOrigin = getActiveLocalStreamEngineOrigin();
    if (text.includes('/api/stream?')) {
      if (activeLocalOrigin && !text.startsWith(activeLocalOrigin)) {
        try {
          const base =
            typeof window !== 'undefined' && window.location?.origin
              ? window.location.origin
              : 'https://izle-panel.local';
          const parsedTunnel = new URL(text, base);
          if (parsedTunnel.pathname === '/api/stream') {
            const wBase = getHuhuWorkerBaseUrl();
            if (
              wBase &&
              (parsedTunnel.searchParams.get('mode') || '').toLowerCase() === 'play' &&
              !parsedTunnel.searchParams.get('w')
            ) {
              parsedTunnel.searchParams.set('w', toBase64UrlUtf8(wBase));
            }
            return {
              finalUrl: `${activeLocalOrigin}/api/stream${parsedTunnel.search}`,
              via: 'vercel-tunnel',
            };
          }
        } catch {
          // Keep text fallback
        }
      }
      if (!activeLocalOrigin) {
        if (isVercelQuotaShieldEnabled()) {
          const huhuFromTunnel = parseVercelTunnelHuhuUrl(text);
          const wBase = getHuhuWorkerBaseUrl();
          if (huhuFromTunnel && wBase) {
            return {
              finalUrl: buildWorkerPlayUrl(wBase, huhuFromTunnel),
              via: 'cloudflare-worker',
            };
          }
          return { finalUrl: '', via: null };
        }
        try {
          const base =
            typeof window !== 'undefined' && window.location?.origin
              ? window.location.origin
              : 'https://izle-panel.local';
          const allowedUrl = new URL(text, base);
          allowedUrl.searchParams.set('allow_vercel_quota', '1');
          return { finalUrl: allowedUrl.href, via: 'vercel-tunnel' };
        } catch {
          return { finalUrl: text, via: 'vercel-tunnel' };
        }
      }
      return { finalUrl: text, via: 'vercel-tunnel' };
    }

    const workerHuhu = parseWorkerBackedHuhuUrl(text);
    if (workerHuhu) {
      if (activeLocalOrigin) {
        return {
          finalUrl: buildLocalEngineHuhuPlayUrl(activeLocalOrigin, workerHuhu, false),
          via: 'vercel-tunnel',
        };
      }
      if (!options?.forceVercelTunnel) {
        try {
          const wUrl = new URL(text);
          if (isVercelQuotaShieldEnabled()) {
            wUrl.searchParams.delete('panel');
          }
          return { finalUrl: wUrl.href, via: 'cloudflare-worker' };
        } catch {
          return { finalUrl: text, via: 'cloudflare-worker' };
        }
      }
    }

    if (options?.forceVercelTunnel && !text.includes('/api/stream?')) {
      const unwrapped = unwrapWorkerProxiedStreamUrl(text);
      if (unwrapped) {
        text = unwrapped.rawStreamUrl;
        if (unwrapped.inlineReferer && !inlineReferer) {
          inlineReferer = unwrapped.inlineReferer;
        }
        if (unwrapped.refDomain && !defaultRefDom) {
          defaultRefDom = unwrapped.refDomain;
        }
      } else {
        return { finalUrl: text, via: 'cloudflare-worker' };
      }
    } else {
      return { finalUrl: text, via: 'cloudflare-worker' };
    }
  }

  const explicitMp4Hint = /[?&#]izle_fmt=mp4\b/i.test(text);
  const explicitM3u8Hint = /[?&#]izle_fmt=m3u8\b/i.test(text);
  text = text.replace(/#izle_fmt=(?:mp4|m3u8)\b/gi, '');

  const isHttpsPage =
    typeof window !== 'undefined' && window.location?.protocol === 'https:';
  const isPlainHttp = /^http:\/\//i.test(text);
  const isSunshine = isSunshineStreamUrl(text);
  const isIpLocked = /[?&](asn|ip|srcip|client_ip|uip)=[^&]+/i.test(text);
  const activeLocalForRaw = getActiveLocalStreamEngineOrigin();

  // 1. Huhu (Sunshine) akislari: v55 ile birebir ayni dogrudan Chrome DNR yolu (Huhu ASLA bozulmaz!)
  if (
    !options?.forceProxy &&
    !options?.forceVercelTunnel &&
    !isPlainHttp &&
    isChromeHuhuBridgeAvailable() &&
    isSunshine
  ) {
    registerStreamHostWithChromeBridge(text, defaultRefDom || 'huhu.to');
    return { finalUrl: text, via: 'chrome-bridge' };
  }

  // 2. Film sitelerinden yakalanan "|Referer=..." akislari: PC Yerel Motor kapaliysa Chrome Eklentisi v11 DNR + CORS ile ev IP'sinden oynat!
  if (
    !activeLocalForRaw &&
    !options?.forceProxy &&
    !options?.forceVercelTunnel &&
    !isPlainHttp &&
    isChromeHuhuBridgeAvailable() &&
    Boolean(inlineReferer)
  ) {
    registerStreamHostWithChromeBridge(text, inlineReferer);
    return { finalUrl: text, via: 'chrome-bridge' };
  }

  const needsProxy =
    Boolean(options?.forceProxy) ||
    Boolean(options?.forceVercelTunnel) ||
    (isHttpsPage && isPlainHttp) ||
    isSunshine ||
    Boolean(inlineReferer);

  if (!needsProxy) {
    return { finalUrl: text, via: null };
  }

  const cleanPath = text.split('?')[0].toLowerCase();
  const isExplicitHlsOrTs =
    explicitM3u8Hint ||
    cleanPath.endsWith('.m3u8') ||
    cleanPath.endsWith('.m3u') ||
    cleanPath.endsWith('.ts') ||
    /[?&](output|extension|type)=(m3u8|hls|ts|mpegts)(?:&|$)/i.test(text);

  const isVkOkProgressiveMp4 =
    /(?:mycdn\.me|okcdn\.ru|vkuser\.net|vkuservideo\.net)/i.test(text) &&
    !cleanPath.includes('.m3u8') &&
    /(?:[?&])ct=0(?:&|$)/i.test(text);

  const looksStaticVod =
    !isExplicitHlsOrTs &&
    (explicitMp4Hint ||
      isVkOkProgressiveMp4 ||
      cleanPath.endsWith('.mp4') ||
      cleanPath.endsWith('.mkv') ||
      cleanPath.endsWith('.m4v') ||
      cleanPath.endsWith('.mov') ||
      cleanPath.endsWith('.webm') ||
      cleanPath.endsWith('.avi') ||
      cleanPath.endsWith('.mpg') ||
      cleanPath.endsWith('.mpeg') ||
      cleanPath.endsWith('.flv') ||
      /\/(?:movie|series)\/[^/]+\/[^/]+\//i.test(cleanPath) ||
      /[?&](output|extension|type)=(mp4|mkv)(?:&|$)/i.test(text));

  let looksExtensionlessXtreamTs = false;
  if (!looksStaticVod && !cleanPath.endsWith('.m3u8') && !cleanPath.endsWith('.m3u')) {
    try {
      const p = new URL(text);
      if (
        /^\/live\/[^/]+\/[^/]+\/[^/.]+$/i.test(p.pathname) ||
        /^\/[^/]+\/[^/]+\/\d+$/.test(p.pathname) ||
        (/\/live\.php$/i.test(p.pathname) && /(?:^|[?&])stream=\d+/i.test(p.search))
      ) {
        looksExtensionlessXtreamTs = true;
      }
    } catch {
      looksExtensionlessXtreamTs = false;
    }
  }

  const looksLiveTs =
    cleanPath.endsWith('.ts') ||
    /[?&](output|extension|type)=(ts|mpegts)(?:&|$)/i.test(text) ||
    looksExtensionlessXtreamTs;

  const localEngineOrigin = getActiveLocalStreamEngineOrigin();
  const quotaShieldOn = isVercelQuotaShieldEnabled();
  const workerBase = !options?.forceVercelTunnel ? getHuhuWorkerBaseUrl() : '';
  const cfPortOk = isCloudflareSafeStreamPort(text);
  const encoded = toBase64UrlUtf8(text);
  const refQuery = inlineReferer
    ? `&r=${toBase64UrlUtf8(inlineReferer)}`
    : isSunshine || defaultRefDom
    ? `&d=${encodeURIComponent(defaultRefDom || 'huhu.to')}`
    : '';

  if (localEngineOrigin) {
    const localPrefix = `${localEngineOrigin}/api/stream`;
    if (looksLiveTs || looksStaticVod) {
      const extHint = looksLiveTs ? 'ts' : 'mp4';
      return {
        finalUrl: `${localPrefix}?mode=seg&ext=${extHint}&u=${encoded}${refQuery}`,
        via: 'vercel-tunnel',
      };
    }
    return {
      finalUrl: `${localPrefix}?mode=m3u8&u=${encoded}${refQuery}&type=m3u8`,
      via: 'vercel-tunnel',
    };
  }

  if (workerBase && cfPortOk && !isIpLocked) {
    const workerRefSuffix = inlineReferer
      ? `&r=${toBase64UrlUtf8(inlineReferer)}`
      : isSunshine || defaultRefDom
      ? `&d=${encodeURIComponent(defaultRefDom || 'huhu.to')}`
      : '';

    if (looksLiveTs) {
      return {
        finalUrl: `${workerBase}/seg?u=${encoded}&ext=ts${workerRefSuffix}`,
        via: 'cloudflare-worker',
      };
    }

    if (looksStaticVod) {
      if (inlineReferer) {
        return {
          finalUrl: `${workerBase}/direct.mp4?url=${encodeURIComponent(
            text,
          )}&ref=${encodeURIComponent(inlineReferer)}`,
          via: 'cloudflare-worker',
        };
      }
      if (quotaShieldOn) {
        return {
          finalUrl: `${workerBase}/direct.mp4?u=${encoded}&ua=vlc`,
          via: 'cloudflare-worker',
        };
      }
    } else if (inlineReferer) {
      return {
        finalUrl: `${workerBase}/proxy.m3u8?url=${encodeURIComponent(
          text,
        )}&ref=${encodeURIComponent(inlineReferer)}`,
        via: 'cloudflare-worker',
      };
    } else {
      return {
        finalUrl: buildWorkerStreamProxyUrl(
          workerBase,
          text,
          defaultRefDom || (isSunshine ? 'huhu.to' : ''),
        ),
        via: 'cloudflare-worker',
      };
    }
  }

  if (looksLiveTs || looksStaticVod) {
    const extHint = looksLiveTs ? 'ts' : 'mp4';
    const builtSeg = buildStreamTunnelEndpointUrl(`mode=seg&ext=${extHint}&u=${encoded}${refQuery}`);
    if (!builtSeg) {
      return { finalUrl: !isHttpsPage || !isPlainHttp ? text : '', via: null };
    }
    return {
      finalUrl: builtSeg,
      via: 'vercel-tunnel',
    };
  }

  const builtM3u8 = buildStreamTunnelEndpointUrl(`mode=m3u8&u=${encoded}${refQuery}&type=m3u8`);
  if (!builtM3u8) {
    return { finalUrl: !isHttpsPage || !isPlainHttp ? text : '', via: null };
  }
  return {
    finalUrl: builtM3u8,
    via: 'vercel-tunnel',
  };
}

export function buildWorkerPlayUrl(workerBaseUrl: string, target: ParsedHuhuTarget): string {
  const cleanBase = normalizeHuhuWorkerBaseUrl(workerBaseUrl);
  if (!cleanBase) return target.canonicalPlayUrl;
  return `${cleanBase}/play/${target.baseDomain}/${target.channelId}.m3u8`;
}

export function buildFreshWorkerPlayRetryUrl(rawWorkerPlayUrl: string): string {
  try {
    const parsed = new URL(rawWorkerPlayUrl);
    parsed.searchParams.set('fresh', '1');
    parsed.searchParams.set('_t', String(Date.now()));
    if (getActiveLocalStreamEngineOrigin() || isVercelQuotaShieldEnabled()) {
      parsed.searchParams.delete('panel');
    } else if (typeof window !== 'undefined' && window.location.protocol === 'https:') {
      parsed.searchParams.set('panel', window.location.origin);
    }
    return parsed.href;
  } catch {
    return rawWorkerPlayUrl;
  }
}

export function buildWorkerStreamProxyUrl(
  workerBaseUrl: string,
  rawStreamUrl: string,
  refDomain = '',
): string {
  const cleanBase = normalizeHuhuWorkerBaseUrl(workerBaseUrl);
  if (!cleanBase) return rawStreamUrl;
  const domSuffix = refDomain.trim() ? `&d=${encodeURIComponent(refDomain.trim())}` : '';
  return `${cleanBase}/proxy.m3u8?url=${encodeURIComponent(rawStreamUrl)}${domSuffix}`;
}

export function isSunshineStreamUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  return /\/sunshine\/[^/]+\/hls\//i.test(rawUrl);
}

export function parseWorkerBackedHuhuUrl(
  rawInput: string,
): (ParsedHuhuTarget & { workerOrigin: string }) | null {
  if (typeof rawInput !== 'string') return null;
  const trimmed = rawInput.trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return null;

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^www\d*\./, '');
    if (HUHU_DOMAINS.has(host)) return null;
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return null;
    if (parsed.protocol !== 'https:' && host !== 'localhost') return null;

    const match = parsed.pathname.match(
      /^\/play\/(?:(huhu\.to|oha\.to|kool\.to|vavoo\.to)\/)?([A-Za-z0-9_-]+?)\.m3u8$/i,
    );
    if (!match || !match[2]) return null;
    if (!match[1] && !/^\d{4,16}$/.test(match[2])) return null;

    const baseDomain = (match[1] || 'huhu.to').toLowerCase();
    const channelId = match[2];
    return {
      workerOrigin: parsed.origin,
      baseDomain,
      channelId,
      canonicalPlayUrl: `https://${baseDomain}/live/play/${channelId}`,
    };
  } catch {
    return null;
  }
}

export function syncHuhuWorkerBaseUrlFromSources(sources: StreamSource[]): string {
  const existing = getHuhuWorkerBaseUrl();
  if (existing) return existing;

  for (const source of sources) {
    const candidates = source.urls && source.urls.length > 0 ? source.urls : [source.url];
    for (const candidate of candidates) {
      const parsedWorker = parseWorkerBackedHuhuUrl(candidate);
      if (parsedWorker?.workerOrigin && parsedWorker.workerOrigin.includes('.workers.dev')) {
        return setHuhuWorkerBaseUrl(parsedWorker.workerOrigin);
      }
    }
  }

  return '';
}

export async function testHuhuWorkerConnection(
  rawWorkerUrl: string,
): Promise<{ ok: boolean; workerOrigin: string; message: string }> {
  const workerOrigin = normalizeHuhuWorkerBaseUrl(rawWorkerUrl);
  if (!workerOrigin) {
    return {
      ok: false,
      workerOrigin: '',
      message: 'Gecerli bir HTTPS Worker adresi girin (orn: https://izle-huhu.kullanici.workers.dev).',
    };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(`${workerOrigin}/health`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        workerOrigin,
        message: `Worker yanit verdi fakat HTTP ${res.status} dondu. Kodun dogru yapistirildigindan emin olun.`,
      };
    }

    const data = (await res.json()) as { ok?: boolean; service?: string };
    if (!data?.ok) {
      return {
        ok: false,
        workerOrigin,
        message: 'Worker saglik yaniti gecersiz.',
      };
    }

    return {
      ok: true,
      workerOrigin,
      message: 'Cloudflare Worker TV koprusu dogrulandi ve kaydedildi!',
    };
  } catch (err) {
    return {
      ok: false,
      workerOrigin,
      message:
        err instanceof Error
          ? `Worker baglantisi kurulamadi: ${err.message}`
          : 'Worker adresine ulasilamadi.',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export function parseHuhuPlayTarget(rawInput: string): ParsedHuhuTarget | null {
  if (typeof rawInput !== 'string') return null;
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (/^huhu:\d{4,16}$/i.test(trimmed)) {
    const id = trimmed.split(':')[1];
    return {
      baseDomain: 'huhu.to',
      channelId: id,
      canonicalPlayUrl: `https://huhu.to/live/play/${id}`,
    };
  }

  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProto);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\d*\./, '');
  if (!HUHU_DOMAINS.has(host)) {
    return null;
  }

  if (parsed.pathname.toLowerCase().includes('/resolve')) {
    const nested = parsed.searchParams.get('url');
    if (nested && nested !== rawInput) {
      return parseHuhuPlayTarget(nested);
    }
  }

  const match = parsed.pathname.match(/\/(?:live\/)?play\/([A-Za-z0-9_-]+)/i);
  if (!match || !match[1]) {
    return null;
  }

  const channelId = match[1].replace(/\.m3u8$/i, '');
  return {
    baseDomain: host,
    channelId,
    canonicalPlayUrl: `https://${host}/live/play/${channelId}`,
  };
}

export function parseAnyHuhuTarget(rawInput: string): ParsedHuhuTarget | null {
  const direct = parseHuhuPlayTarget(rawInput);
  if (direct) return direct;
  const workerBacked = parseWorkerBackedHuhuUrl(rawInput);
  if (workerBacked) {
    return {
      baseDomain: workerBacked.baseDomain,
      channelId: workerBacked.channelId,
      canonicalPlayUrl: workerBacked.canonicalPlayUrl,
    };
  }
  const tunnelBacked = parseVercelTunnelHuhuUrl(rawInput);
  if (tunnelBacked) {
    return tunnelBacked;
  }
  return null;
}

export function isHuhuPlayUrl(input: string): boolean {
  return parseHuhuPlayTarget(input) !== null;
}

export function normalizeHuhuPlayUrl(input: string): string | null {
  return parseAnyHuhuTarget(input)?.canonicalPlayUrl ?? null;
}

export function getSourceHuhuFixedUrls(source: StreamSource): string[] {
  const candidates = source.urls && source.urls.length > 0 ? source.urls : [source.url];
  const seen = new Set<string>();
  const fixed: string[] = [];

  for (const raw of candidates) {
    const canonical = normalizeHuhuPlayUrl(raw);
    if (!canonical) continue;
    const key = canonical.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      fixed.push(canonical);
    }
  }

  return fixed;
}

export function sourceHasHuhuFixedUrl(source: StreamSource): boolean {
  return getSourceHuhuFixedUrls(source).length > 0;
}

export function sourceUsesWorkerPlayUrl(source: StreamSource, workerOrigin: string): boolean {
  const cleanWorker = normalizeHuhuWorkerBaseUrl(workerOrigin);
  const candidates = source.urls && source.urls.length > 0 ? source.urls : [source.url];
  return candidates.some((u) => {
    if (parseVercelTunnelHuhuUrl(u)) return true;
    if (!cleanWorker) return false;
    const parsed = parseWorkerBackedHuhuUrl(u);
    return parsed?.workerOrigin.toLowerCase() === cleanWorker.toLowerCase();
  });
}

export function buildZeroInterruptionRefreshedUrls(
  existingUrls: string[],
  freshResolvedUrls: string[],
  fixedHuhuUrls: string[],
): string[] {
  const cleanFresh = freshResolvedUrls.map((u) => u.trim()).filter(Boolean);
  const cleanFixed = fixedHuhuUrls
    .map((u) => parseHuhuPlayTarget(u)?.canonicalPlayUrl ?? u.trim())
    .filter(Boolean);

  const freshLowerSet = new Set(cleanFresh.map((u) => u.toLowerCase()));
  const fixedLowerSet = new Set(cleanFixed.map((u) => u.toLowerCase()));

  const previousNonHuhu = existingUrls
    .map((u) => u.trim())
    .filter(
      (u) =>
        Boolean(u) &&
        !isHuhuPlayUrl(u) &&
        !parseWorkerBackedHuhuUrl(u) &&
        !parseVercelTunnelHuhuUrl(u) &&
        !freshLowerSet.has(u.toLowerCase()) &&
        !fixedLowerSet.has(u.toLowerCase()),
    );

  const cushionToken = previousNonHuhu.length > 0 ? [previousNonHuhu[0]] : [];

  const combined = [...cleanFresh, ...cushionToken, ...cleanFixed];
  const deduped: string[] = [];
  const seen = new Set<string>();

  for (const item of combined) {
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(item);
    }
  }

  return deduped;
}

export function isChromeHuhuBridgeAvailable(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.documentElement?.dataset?.izleHuhuBridge);
}

export function registerStreamHostWithChromeBridge(
  streamUrl: string,
  baseDomain = 'huhu.to',
): void {
  if (typeof window === 'undefined' || !isChromeHuhuBridgeAvailable() || !streamUrl) return;
  try {
    window.postMessage(
      {
        type: 'IZLE_HUHU_REGISTER_HOST',
        streamUrl,
        baseDomain,
      },
      '*',
    );
  } catch {
    // Ignore postMessage errors
  }
}

export function subscribeChromeHuhuBridge(onChange: (available: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => undefined;

  const sync = () => {
    onChange(isChromeHuhuBridgeAvailable());
  };

  sync();
  window.addEventListener('izle-huhu-bridge-ready', sync);
  const pollTimer = window.setTimeout(sync, 900);

  return () => {
    window.removeEventListener('izle-huhu-bridge-ready', sync);
    window.clearTimeout(pollTimer);
  };
}

type BridgeResponsePayload = {
  type?: string;
  reqId?: string;
  ok?: boolean;
  url?: string;
  name?: string;
  live?: boolean;
  format?: string;
  error?: string;
};

async function resolveViaCloudflareWorker(
  workerOrigin: string,
  target: ParsedHuhuTarget,
  region: string,
  language: string,
): Promise<HuhuResolveResult> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 7000);

  try {
    const localOrigin = getActiveLocalStreamEngineOrigin();
    const panelParam =
      !localOrigin &&
      !isVercelQuotaShieldEnabled() &&
      typeof window !== 'undefined' &&
      window.location.protocol === 'https:'
        ? `&panel=${encodeURIComponent(window.location.origin)}`
        : '';
    const endpoint = `${workerOrigin}/resolve?url=${encodeURIComponent(
      target.canonicalPlayUrl,
    )}&region=${encodeURIComponent(region)}&language=${encodeURIComponent(language)}${panelParam}`;

    const response = await fetch(endpoint, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });

    const payload = (await response.json()) as {
      ok?: boolean;
      via?: string;
      portMode?: string;
      url?: string;
      rawUpstreamUrl?: string;
      name?: string;
      live?: boolean;
      format?: string;
      error?: string;
    };

    const rawUpstream =
      (typeof payload?.rawUpstreamUrl === 'string' && payload.rawUpstreamUrl.trim()) ||
      (typeof payload?.url === 'string' &&
      /^https?:\/\//i.test(payload.url.trim()) &&
      !payload.url.includes('/play/')
        ? payload.url.trim()
        : '');
    const upstreamNeedsPortTunnel =
      Boolean(rawUpstream) && !isCloudflareSafeStreamPort(rawUpstream);

    // Eger :8008 ozel portlu Huhu yayini geldiyse ve PC/TV Yerel Akis Motoru aktifse:
    // Turkiye BTK engeline hic takilmadan cozulen ham :8008 adresini dogrudan Yerel Motor mode=m3u8'e ver!
    if (upstreamNeedsPortTunnel && localOrigin && rawUpstream) {
      return {
        ok: true,
        playUrl: target.canonicalPlayUrl,
        streamUrl: `${localOrigin}/api/stream?mode=m3u8&u=${toBase64UrlUtf8(
          rawUpstream,
        )}&d=${encodeURIComponent(target.baseDomain)}&type=m3u8`,
        name: typeof payload?.name === 'string' ? payload.name.trim() : '',
        live: payload?.live !== false,
        format: typeof payload?.format === 'string' ? payload.format.trim().toLowerCase() : 'hls',
        isHttps: true,
        via: 'vercel-tunnel',
        errorMessage: null,
      };
    }

    const workerPlayUrl = upstreamNeedsPortTunnel
      ? buildVercelTunnelPlayUrl(target)
      : (typeof payload?.url === 'string' &&
          payload.url.trim() &&
          !payload.url.includes('?panel='))
      ? payload.url.trim()
      : buildWorkerPlayUrl(workerOrigin, target);

    if (!response.ok || !payload?.ok) {
      return {
        ok: false,
        playUrl: target.canonicalPlayUrl,
        streamUrl: '',
        name: '',
        live: true,
        format: 'hls',
        isHttps: true,
        via: 'cloudflare-worker',
        errorMessage: payload?.error || `Cloudflare Worker hatasi (HTTP ${response.status}).`,
      };
    }

    return {
      ok: true,
      playUrl: target.canonicalPlayUrl,
      streamUrl: workerPlayUrl,
      name: typeof payload.name === 'string' ? payload.name.trim() : '',
      live: payload.live !== false,
      format: typeof payload.format === 'string' ? payload.format.trim().toLowerCase() : 'hls',
      isHttps: true,
      via:
        upstreamNeedsPortTunnel || payload?.via === 'vercel-tunnel'
          ? 'vercel-tunnel'
          : 'cloudflare-worker',
      errorMessage: null,
    };
  } catch (err) {
    return {
      ok: false,
      playUrl: target.canonicalPlayUrl,
      streamUrl: '',
      name: '',
      live: true,
      format: 'hls',
      isHttps: true,
      via: 'cloudflare-worker',
      errorMessage:
        err instanceof Error ? err.message : 'Cloudflare Worker baglanti zaman asimi.',
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function resolveViaChromeBridge(
  target: ParsedHuhuTarget,
  region: string,
  language: string,
): Promise<HuhuResolveResult> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !isChromeHuhuBridgeAvailable()) {
      resolve({
        ok: false,
        playUrl: target.canonicalPlayUrl,
        streamUrl: '',
        name: '',
        live: true,
        format: 'hls',
        isHttps: false,
        via: null,
        errorMessage: 'Ev agi Chrome koprusu aktif degil.',
      });
      return;
    }

    const reqId = `huhu-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    let settled = false;

    const cleanup = () => {
      window.removeEventListener('message', handleMessage);
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        ok: false,
        playUrl: target.canonicalPlayUrl,
        streamUrl: '',
        name: '',
        live: true,
        format: 'hls',
        isHttps: false,
        via: null,
        errorMessage: 'Chrome koprusu yanit zaman asimina ugradi.',
      });
    }, 5500);

    function handleMessage(event: MessageEvent) {
      if (settled || event.source !== window) return;
      const data = event.data as BridgeResponsePayload | null;
      if (!data || data.type !== 'IZLE_HUHU_RESOLVE_RES' || data.reqId !== reqId) return;

      settled = true;
      window.clearTimeout(timer);
      cleanup();

      const streamUrl = typeof data.url === 'string' ? data.url.trim() : '';
      if (!data.ok || !streamUrl) {
        resolve({
          ok: false,
          playUrl: target.canonicalPlayUrl,
          streamUrl: '',
          name: '',
          live: true,
          format: 'hls',
          isHttps: false,
          via: 'chrome-bridge',
          errorMessage: data.error || 'Chrome koprusu Huhu linkini cozemedi.',
        });
        return;
      }

      const isHttpsPage =
        typeof window !== 'undefined' && window.location?.protocol === 'https:';
      const rawIsHttps = /^https:\/\//i.test(streamUrl);

      if (isHttpsPage && (!rawIsHttps || !isCloudflareSafeStreamPort(streamUrl))) {
        resolve({
          ok: true,
          playUrl: target.canonicalPlayUrl,
          streamUrl: buildVercelTunnelPlayUrl(target),
          name: typeof data.name === 'string' ? data.name.trim() : '',
          live: data.live !== false,
          format: typeof data.format === 'string' ? data.format.trim().toLowerCase() : 'hls',
          isHttps: true,
          via: 'vercel-tunnel',
          errorMessage: null,
        });
        return;
      }

      registerStreamHostWithChromeBridge(streamUrl, target.baseDomain);

      resolve({
        ok: true,
        playUrl: target.canonicalPlayUrl,
        streamUrl,
        name: typeof data.name === 'string' ? data.name.trim() : '',
        live: data.live !== false,
        format: typeof data.format === 'string' ? data.format.trim().toLowerCase() : 'hls',
        isHttps: rawIsHttps,
        via: 'chrome-bridge',
        errorMessage: null,
      });
    }

    window.addEventListener('message', handleMessage);
    window.postMessage(
      {
        type: 'IZLE_HUHU_RESOLVE_REQ',
        reqId,
        playUrl: target.canonicalPlayUrl,
        baseDomain: target.baseDomain,
        region,
        language,
      },
      '*',
    );
  });
}

async function resolveViaVercelApi(
  target: ParsedHuhuTarget,
  region: string,
  language: string,
): Promise<HuhuResolveResult> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 7000);

  try {
    const endpoint = `/api/huhu?url=${encodeURIComponent(
      target.canonicalPlayUrl,
    )}&region=${encodeURIComponent(region)}&language=${encodeURIComponent(language)}`;

    const response = await fetch(endpoint, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        playUrl: target.canonicalPlayUrl,
        streamUrl: '',
        name: '',
        live: true,
        format: 'hls',
        isHttps: false,
        via: 'vercel-api',
        errorMessage:
          'Bulut Huhu cozucusu (/api/huhu) yanit vermedi. Vercel dagitiminin tamamlandigindan emin olun.',
      };
    }

    const payload = (await response.json()) as {
      ok?: boolean;
      url?: string;
      tunnelPlayUrl?: string;
      isCloudflareSafePort?: boolean;
      rawIsHttps?: boolean;
      name?: string;
      live?: boolean;
      format?: string;
      error?: string;
    };

    const rawStreamUrl = typeof payload?.url === 'string' ? payload.url.trim() : '';
    if (!response.ok || !payload?.ok || !rawStreamUrl) {
      return {
        ok: false,
        playUrl: target.canonicalPlayUrl,
        streamUrl: '',
        name: '',
        live: true,
        format: 'hls',
        isHttps: false,
        via: 'vercel-api',
        errorMessage: payload?.error || `Huhu bulut cozucu hatasi (HTTP ${response.status}).`,
      };
    }

    const workerBase = getHuhuWorkerBaseUrl();
    const localOrigin = getActiveLocalStreamEngineOrigin();
    const cfPortSafe =
      typeof payload.isCloudflareSafePort === 'boolean'
        ? payload.isCloudflareSafePort
        : isCloudflareSafeStreamPort(rawStreamUrl);

    const permanentStreamUrl =
      workerBase && cfPortSafe
        ? buildWorkerPlayUrl(workerBase, target)
        : localOrigin
        ? `${localOrigin}/api/stream?mode=m3u8&u=${toBase64UrlUtf8(
            rawStreamUrl,
          )}&d=${encodeURIComponent(target.baseDomain)}&type=m3u8`
        : (typeof payload.tunnelPlayUrl === 'string' && payload.tunnelPlayUrl.trim()) ||
          buildVercelTunnelPlayUrl(target);

    const chosenVia: HuhuResolveVia =
      workerBase && cfPortSafe ? 'cloudflare-worker' : 'vercel-tunnel';

    return {
      ok: true,
      playUrl: target.canonicalPlayUrl,
      streamUrl: permanentStreamUrl,
      name: typeof payload.name === 'string' ? payload.name.trim() : '',
      live: payload.live !== false,
      format: typeof payload.format === 'string' ? payload.format.trim().toLowerCase() : 'hls',
      isHttps: true,
      via: chosenVia,
      errorMessage: null,
    };
  } catch (err) {
    return {
      ok: false,
      playUrl: target.canonicalPlayUrl,
      streamUrl: '',
      name: '',
      live: true,
      format: 'hls',
      isHttps: false,
      via: 'vercel-api',
      errorMessage:
        err instanceof Error ? err.message : 'Bulut Huhu cozucu baglantisi zaman asimina ugradi.',
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function resolveHuhuPlayUrl(
  rawUrl: string,
  options?: {
    preferWorker?: boolean;
    preferBridge?: boolean;
    allowCloudFallback?: boolean;
    bypassCache?: boolean;
    region?: string;
    language?: string;
  },
): Promise<HuhuResolveResult> {
  const target = parseAnyHuhuTarget(rawUrl);
  if (!target) {
    return {
      ok: false,
      playUrl: rawUrl,
      streamUrl: '',
      name: '',
      live: true,
      format: 'hls',
      isHttps: false,
      via: null,
      errorMessage: 'Gecerli bir Huhu sabit kanal adresi degil.',
    };
  }

  const preferWorker = options?.preferWorker ?? true;
  const preferBridge = options?.preferBridge ?? true;
  const allowCloudFallback = options?.allowCloudFallback ?? true;
  const bypassCache = options?.bypassCache ?? false;
  const region = options?.region ?? 'TR';
  const language = options?.language ?? 'tr';
  const workerOrigin = preferWorker ? getHuhuWorkerBaseUrl() : '';
  const modeTag = workerOrigin
    ? `worker:${workerOrigin}`
    : preferBridge && isChromeHuhuBridgeAvailable()
    ? 'bridge'
    : 'cloud';
  const cacheKey = `${target.canonicalPlayUrl}:${modeTag}`;

  if (!bypassCache) {
    const cached = resolveCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }
  }

  const activeLocalEngine = getActiveLocalStreamEngineOrigin();
  if (activeLocalEngine) {
    const localMetaRes = await resolveViaVercelApi(target, region, language);
    if (localMetaRes.ok) {
      const localPlayable: HuhuResolveResult = {
        ...localMetaRes,
        streamUrl: buildLocalEngineHuhuPlayUrl(activeLocalEngine, target, bypassCache),
        via: 'vercel-tunnel',
      };
      resolveCache.set(cacheKey, {
        result: localPlayable,
        expiresAt: Date.now() + SHORT_RESOLVE_CACHE_TTL_MS,
      });
      return localPlayable;
    }
    return {
      ok: true,
      playUrl: target.canonicalPlayUrl,
      streamUrl: buildLocalEngineHuhuPlayUrl(activeLocalEngine, target, bypassCache),
      name: '',
      live: true,
      format: 'hls',
      isHttps: true,
      via: 'vercel-tunnel',
      errorMessage: null,
    };
  }

  if (workerOrigin) {
    const workerRes = await resolveViaCloudflareWorker(workerOrigin, target, region, language);
    if (workerRes.ok) {
      resolveCache.set(cacheKey, {
        result: workerRes,
        expiresAt: Date.now() + SHORT_RESOLVE_CACHE_TTL_MS,
      });
      return workerRes;
    }
  }

  if (preferBridge && isChromeHuhuBridgeAvailable()) {
    const bridgeResult = await resolveViaChromeBridge(target, region, language);
    if (bridgeResult.ok) {
      resolveCache.set(cacheKey, {
        result: bridgeResult,
        expiresAt: Date.now() + SHORT_RESOLVE_CACHE_TTL_MS,
      });
      return bridgeResult;
    }
    if (!allowCloudFallback) {
      return bridgeResult;
    }
  }

  if (!allowCloudFallback) {
    return {
      ok: false,
      playUrl: target.canonicalPlayUrl,
      streamUrl: '',
      name: '',
      live: true,
      format: 'hls',
      isHttps: false,
      via: null,
      errorMessage: 'Ev agi Chrome koprusu bulunamadi.',
    };
  }

  const cloudResult = await resolveViaVercelApi(target, region, language);
  if (cloudResult.ok) {
    resolveCache.set(cacheKey, {
      result: cloudResult,
      expiresAt: Date.now() + SHORT_RESOLVE_CACHE_TTL_MS,
    });
  }
  return cloudResult;
}
