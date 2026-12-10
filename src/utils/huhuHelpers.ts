import type { StreamSource } from '../types/stream';

const HUHU_DOMAINS = new Set(['huhu.to', 'oha.to', 'kool.to', 'vavoo.to']);

export type ParsedHuhuTarget = {
  baseDomain: string;
  channelId: string;
  canonicalPlayUrl: string;
};

export type HuhuResolveVia = 'chrome-bridge' | 'vercel-api';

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

  const channelId = match[1];
  return {
    baseDomain: host,
    channelId,
    canonicalPlayUrl: `https://${host}/live/play/${channelId}`,
  };
}

export function isHuhuPlayUrl(input: string): boolean {
  return parseHuhuPlayTarget(input) !== null;
}

export function normalizeHuhuPlayUrl(input: string): string | null {
  return parseHuhuPlayTarget(input)?.canonicalPlayUrl ?? null;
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

export function buildZeroInterruptionRefreshedUrls(
  existingUrls: string[],
  freshResolvedUrls: string[],
  fixedHuhuUrls: string[],
): string[] {
  const cleanFresh = freshResolvedUrls.map((u) => u.trim()).filter(Boolean);
  const cleanFixed = fixedHuhuUrls
    .map((u) => normalizeHuhuPlayUrl(u) ?? u.trim())
    .filter(Boolean);

  const freshLowerSet = new Set(cleanFresh.map((u) => u.toLowerCase()));
  const fixedLowerSet = new Set(cleanFixed.map((u) => u.toLowerCase()));

  // Mevcut listedeki (Huhu sabit linki olmayan) en ustteki aktif yayin linkini Yedek 1 olarak koru;
  // boylece o an TV'de devam eden mac yayini hic kesilmez, suresi bitince yeni Ana Yayin'a gecer.
  const previousNonHuhu = existingUrls
    .map((u) => u.trim())
    .filter(
      (u) =>
        Boolean(u) &&
        !isHuhuPlayUrl(u) &&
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

      resolve({
        ok: true,
        playUrl: target.canonicalPlayUrl,
        streamUrl,
        name: typeof data.name === 'string' ? data.name.trim() : '',
        live: data.live !== false,
        format: typeof data.format === 'string' ? data.format.trim().toLowerCase() : 'hls',
        isHttps: /^https:\/\//i.test(streamUrl),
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
      name?: string;
      live?: boolean;
      format?: string;
      error?: string;
    };

    const streamUrl = typeof payload?.url === 'string' ? payload.url.trim() : '';
    if (!response.ok || !payload?.ok || !streamUrl) {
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

    return {
      ok: true,
      playUrl: target.canonicalPlayUrl,
      streamUrl,
      name: typeof payload.name === 'string' ? payload.name.trim() : '',
      live: payload.live !== false,
      format: typeof payload.format === 'string' ? payload.format.trim().toLowerCase() : 'hls',
      isHttps: /^https:\/\//i.test(streamUrl),
      via: 'vercel-api',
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
    preferBridge?: boolean;
    allowCloudFallback?: boolean;
    bypassCache?: boolean;
    region?: string;
    language?: string;
  },
): Promise<HuhuResolveResult> {
  const target = parseHuhuPlayTarget(rawUrl);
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

  const preferBridge = options?.preferBridge ?? true;
  const allowCloudFallback = options?.allowCloudFallback ?? true;
  const bypassCache = options?.bypassCache ?? false;
  const region = options?.region ?? 'TR';
  const language = options?.language ?? 'tr';
  const cacheKey = `${target.canonicalPlayUrl}:${preferBridge && isChromeHuhuBridgeAvailable() ? 'bridge' : 'cloud'}`;

  if (!bypassCache) {
    const cached = resolveCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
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
