const ALLOWED_DOMAINS = new Set(['huhu.to', 'oha.to', 'kool.to', 'vavoo.to']);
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

function isCloudflareSafePort(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return CF_SAFE_PORTS.has(parsed.port);
  } catch {
    return false;
  }
}

function getRequestOrigin(req) {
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

function parseCanonicalHuhuTarget(rawInput) {
  if (typeof rawInput !== 'string') return null;
  const trimmed = rawInput.trim();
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

  const host = parsed.hostname.toLowerCase().replace(/^www\d*\./, '');
  if (!ALLOWED_DOMAINS.has(host)) {
    return null;
  }

  if (parsed.pathname.toLowerCase().includes('/resolve')) {
    const nested = parsed.searchParams.get('url');
    if (nested && nested !== rawInput) {
      return parseCanonicalHuhuTarget(nested);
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchSingleResolve(baseDomain, canonicalPlayUrl, region, language) {
  const endpoint = `https://www.${baseDomain}/live/resolve?region=${encodeURIComponent(
    region,
  )}&language=${encodeURIComponent(language)}&url=${encodeURIComponent(canonicalPlayUrl)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Accept: 'application/json, text/plain, */*',
        'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
        Origin: `https://www.${baseDomain}`,
        Referer: `https://www.${baseDomain}/`,
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: `Huhu sunucusu HTTP ${response.status} yaniti verdi.`,
      };
    }

    const data = await response.json();
    const resolvedUrl = typeof data?.url === 'string' ? data.url.trim() : '';
    if (!resolvedUrl) {
      return {
        ok: false,
        status: 502,
        error: 'Huhu yanitinda gecerli yayin adresi (url) bulunamadi.',
      };
    }

    return {
      ok: true,
      url: resolvedUrl,
      name: typeof data?.name === 'string' ? data.name.trim() : '',
      live: data?.live !== false,
      format: typeof data?.format === 'string' ? data.format.trim().toLowerCase() : 'hls',
      isHttps: /^https:\/\//i.test(resolvedUrl),
    };
  } catch (err) {
    return {
      ok: false,
      status: 504,
      error: err instanceof Error ? err.message : 'Huhu baglanti zaman asimi.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  const rawUrl = Array.isArray(req.query?.url) ? req.query.url[0] : req.query?.url;
  const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
  const region =
    (Array.isArray(req.query?.region) ? req.query.region[0] : req.query?.region) || 'TR';
  const language =
    (Array.isArray(req.query?.language) ? req.query.language[0] : req.query?.language) || 'tr';

  const target = parseCanonicalHuhuTarget(rawUrl || rawId || '');
  if (!target) {
    return res.status(400).json({
      ok: false,
      error:
        'Gecersiz Huhu kanal adresi. Ornek: https://huhu.to/live/play/3295699287',
    });
  }

  const MIRROR_ORDER = [
    target.baseDomain,
    ...['huhu.to', 'kool.to', 'vavoo.to', 'oha.to'].filter((d) => d !== target.baseDomain),
  ];
  let bestResult = null;
  let resolvedDomain = target.baseDomain;

  for (let mIdx = 0; mIdx < MIRROR_ORDER.length; mIdx += 1) {
    const mirrorDom = MIRROR_ORDER[mIdx];
    const mirrorPlayUrl = `https://${mirrorDom}/live/play/${target.channelId}`;
    const tries = mIdx === 0 ? 2 : 1;

    for (let attempt = 0; attempt < tries; attempt += 1) {
      const current = await fetchSingleResolve(mirrorDom, mirrorPlayUrl, region, language);
      if (current.ok) {
        bestResult = current;
        resolvedDomain = mirrorDom;
        if (current.isHttps) {
          break;
        }
      } else if (!bestResult) {
        bestResult = current;
      }
      if (attempt + 1 < tries) {
        await sleep(160);
      }
    }

    if (bestResult && bestResult.ok) {
      break;
    }
  }

  if (!bestResult || !bestResult.ok) {
    return res.status(bestResult?.status || 502).json({
      ok: false,
      error: bestResult?.error || 'Huhu yayin adresi cozulemedi.',
      playUrl: target.canonicalPlayUrl,
    });
  }

  const selfOrigin = getRequestOrigin(req);
  const cfSafePort = isCloudflareSafePort(bestResult.url);
  const tunnelPlayUrl = `${selfOrigin}/api/stream?mode=play&domain=${encodeURIComponent(
    target.baseDomain,
  )}&id=${encodeURIComponent(target.channelId)}&type=m3u8`;

  return res.status(200).json({
    ok: true,
    via: 'vercel-api',
    playUrl: target.canonicalPlayUrl,
    resolvedDomain,
    channelId: target.channelId,
    url: bestResult.url,
    rawUpstreamUrl: bestResult.url,
    tunnelPlayUrl,
    name: bestResult.name,
    live: bestResult.live,
    format: bestResult.format,
    isHttps: true,
    rawIsHttps: bestResult.isHttps,
    isCloudflareSafePort: cfSafePort,
    resolvedAt: Date.now(),
  });
}
