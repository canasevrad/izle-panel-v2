export type RememberedRouteKind = 'panel' | 'starfish';
export type RememberedEngineKind = 'native' | 'hls' | 'mpegts' | 'vlcpipe';
export type RememberedProxyMode = 'normal' | 'force-proxy' | 'force-vercel';

export type DecoderMemoryEntry = {
  route?: RememberedRouteKind;
  engine?: RememberedEngineKind;
  proxyMode?: RememberedProxyMode;
  updatedAt: number;
};

const STORAGE_KEY = 'stream-hub-smart-decoder-memory-v1';
const MAX_ENTRIES = 650;

let memoryCache: Record<string, DecoderMemoryEntry> | null = null;

function loadMap(): Record<string, DecoderMemoryEntry> {
  if (memoryCache) return memoryCache;
  if (typeof window === 'undefined') {
    memoryCache = {};
    return memoryCache;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    memoryCache = raw ? (JSON.parse(raw) as Record<string, DecoderMemoryEntry>) : {};
  } catch {
    memoryCache = {};
  }
  return memoryCache || {};
}

function saveMap(map: Record<string, DecoderMemoryEntry>): void {
  memoryCache = map;
  if (typeof window === 'undefined') return;
  try {
    const keys = Object.keys(map);
    if (keys.length > MAX_ENTRIES) {
      keys
        .sort((a, b) => (map[a]?.updatedAt || 0) - (map[b]?.updatedAt || 0))
        .slice(0, keys.length - MAX_ENTRIES)
        .forEach((k) => {
          delete map[k];
        });
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function buildStreamDecoderKeys(rawUrl: string): {
  exactKey: string;
  patternKey: string;
} {
  const cleaned = String(rawUrl || '')
    .trim()
    .replace(/#izle_fmt=(?:mp4|m3u8)\b/gi, '')
    .split('|')[0]
    .trim();
  if (!cleaned) return { exactKey: '', patternKey: '' };

  try {
    const u = new URL(cleaned, 'http://127.0.0.1');
    ['fresh', '_t', '_cb', '_izle_try', 'allow_vercel_quota'].forEach((p) =>
      u.searchParams.delete(p),
    );
    const exactKey = `exact::${u.protocol}//${u.host}${u.pathname}?${u.searchParams.toString()}`;

    const segs = u.pathname.split('/').filter(Boolean);
    const lastSeg = segs[segs.length - 1] || '';
    const extMatch = lastSeg.match(/\.([a-z0-9]{2,5})$/i);
    const ext = extMatch ? extMatch[1].toLowerCase() : 'noext';
    const firstPrefix =
      segs.length >= 3 && /^(live|movie|series|play|hls|stream)$/i.test(segs[0])
        ? segs[0].toLowerCase()
        : `depth${Math.min(segs.length, 4)}`;
    const patternKey = `pat::${u.protocol}//${u.host}/${firstPrefix}/*.${ext}`;

    return { exactKey, patternKey };
  } catch {
    return { exactKey: `exact::${cleaned.slice(0, 180)}`, patternKey: '' };
  }
}

export function getRememberedRoute(rawUrl: string): RememberedRouteKind | null {
  const { exactKey } = buildStreamDecoderKeys(rawUrl);
  if (!exactKey) return null;
  const map = loadMap();
  return map[exactKey]?.route ?? null;
}

export function rememberWorkingRoute(rawUrl: string, route: RememberedRouteKind): void {
  const { exactKey } = buildStreamDecoderKeys(rawUrl);
  if (!exactKey) return;
  const map = loadMap();
  const prev = map[exactKey];
  if (prev?.route === route) return;
  map[exactKey] = {
    ...(prev || {}),
    route,
    updatedAt: Date.now(),
  };
  saveMap(map);
}

export function getRememberedDecoder(rawUrl: string): DecoderMemoryEntry | null {
  const { exactKey, patternKey } = buildStreamDecoderKeys(rawUrl);
  if (!exactKey && !patternKey) return null;
  const map = loadMap();
  if (exactKey && map[exactKey]) return map[exactKey];
  if (patternKey && map[patternKey]) return map[patternKey];
  return null;
}

export function rememberWorkingDecoder(
  rawUrl: string,
  patch: {
    route?: RememberedRouteKind;
    engine?: RememberedEngineKind;
    proxyMode?: RememberedProxyMode;
  },
): void {
  const { exactKey, patternKey } = buildStreamDecoderKeys(rawUrl);
  if (!exactKey) return;
  const map = loadMap();
  const now = Date.now();

  map[exactKey] = {
    ...(map[exactKey] || {}),
    ...patch,
    updatedAt: now,
  };

  if (patternKey && (patch.engine || patch.proxyMode)) {
    map[patternKey] = {
      ...(map[patternKey] || {}),
      ...(patch.engine ? { engine: patch.engine } : {}),
      ...(patch.proxyMode ? { proxyMode: patch.proxyMode } : {}),
      updatedAt: now,
    };
  }

  saveMap(map);
}
