import { isLgWebOsBrowser } from './tvEnvironment';

export const WEBOS_LOCAL_ENGINE_ORIGIN = 'http://127.0.0.1:47832';
export const WINDOWS_LOCAL_ENGINE_ORIGIN = 'http://127.0.0.1:47831';
const QUOTA_SHIELD_STORAGE_KEY = 'stream-hub-vercel-quota-shield-v1';
const LAST_VERIFIED_ENGINE_KEY = 'stream-hub-verified-local-engine-v1';
const LAST_VERIFIED_VLCPIPE_KEY = 'stream-hub-verified-local-vlcpipe-v1';
const HUHU_WORKER_STORAGE_KEY = 'stream-hub-huhu-worker-url-v1';

export type LocalEngineKind = 'webos-ipk' | 'windows-v3' | 'none';

function encodeAsciiB64Url(raw: string): string {
  if (!raw || typeof btoa !== 'function') return '';
  try {
    return btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    return '';
  }
}

function loadInitialCachedEngine(): { origin: string; kind: LocalEngineKind } {
  if (typeof window === 'undefined') return { origin: '', kind: 'none' };
  if (window.location?.origin === WEBOS_LOCAL_ENGINE_ORIGIN) {
    return { origin: WEBOS_LOCAL_ENGINE_ORIGIN, kind: 'webos-ipk' };
  }
  try {
    const saved = localStorage.getItem(LAST_VERIFIED_ENGINE_KEY);
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    if (saved === 'webos-ipk' && (isLgWebOsBrowser() || window.location?.protocol === 'file:')) {
      return { origin: WEBOS_LOCAL_ENGINE_ORIGIN, kind: 'webos-ipk' };
    }
    if (saved === 'windows-v3' && /Windows/i.test(ua)) {
      return { origin: WINDOWS_LOCAL_ENGINE_ORIGIN, kind: 'windows-v3' };
    }
  } catch {
    // Ignore storage errors
  }
  return { origin: '', kind: 'none' };
}

const initialCached = loadInitialCachedEngine();
function loadInitialCachedVlcPipe(kind: LocalEngineKind): boolean {
  if (kind !== 'windows-v3' || typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(LAST_VERIFIED_VLCPIPE_KEY) !== 'false';
  } catch {
    return true;
  }
}

let detectedLocalOrigin = initialCached.origin;
let detectedEngineKind: LocalEngineKind = initialCached.kind;
let detectedVlcPipeAvailable = loadInitialCachedVlcPipe(initialCached.kind);
let currentUserIsAdmin = false;
const stateListeners = new Set<() => void>();

function persistVerifiedEngineKind(kind: LocalEngineKind): void {
  if (typeof window === 'undefined') return;
  try {
    if (kind === 'none') {
      localStorage.removeItem(LAST_VERIFIED_ENGINE_KEY);
    } else {
      localStorage.setItem(LAST_VERIFIED_ENGINE_KEY, kind);
    }
  } catch {
    // Ignore storage errors
  }
}

function emitEngineStateChange(): void {
  for (const fn of stateListeners) {
    try {
      fn();
    } catch {
      // Ignore listener errors
    }
  }
}

export function subscribeLocalEngineState(listener: () => void): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

export function isRunningInsideNativeIpkContext(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.location?.protocol === 'file:') return true;
  if (window.location?.origin === WEBOS_LOCAL_ENGINE_ORIGIN) return true;
  try {
    const sp = new URLSearchParams(window.location?.search || '');
    if (sp.get('ipk') === '1') return true;
  } catch {
    // Ignore URL parse error
  }
  return false;
}

export function isDirectPlainHttpPlaybackAllowed(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location?.protocol !== 'https:';
}

export function getActiveLocalStreamEngineOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin === WEBOS_LOCAL_ENGINE_ORIGIN) {
    return WEBOS_LOCAL_ENGINE_ORIGIN;
  }
  return detectedLocalOrigin;
}

export function getActiveLocalEngineKind(): LocalEngineKind {
  if (typeof window !== 'undefined' && window.location?.origin === WEBOS_LOCAL_ENGINE_ORIGIN) {
    return 'webos-ipk';
  }
  return detectedEngineKind;
}

function persistVerifiedVlcPipe(supported: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LAST_VERIFIED_VLCPIPE_KEY, supported ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

export function isLocalVlcPipeAvailable(): boolean {
  return detectedEngineKind === 'windows-v3' && Boolean(detectedLocalOrigin) && detectedVlcPipeAvailable;
}

export function stopActiveLocalVlcPipeSession(): void {
  if (detectedEngineKind !== 'windows-v3' || !detectedLocalOrigin || typeof window === 'undefined') {
    return;
  }
  void fetch(`${detectedLocalOrigin}/api/stream?mode=vlcstop&_t=${Date.now()}`, {
    method: 'GET',
    cache: 'no-store',
  }).catch(() => undefined);
}

export function notifyWindowsDaemonProbeResult(
  hasStreamProxyV3: boolean,
  hasVlcPipe = false,
): void {
  if (hasStreamProxyV3) {
    persistVerifiedEngineKind('windows-v3');
    persistVerifiedVlcPipe(hasVlcPipe);
    const changed =
      detectedLocalOrigin !== WINDOWS_LOCAL_ENGINE_ORIGIN ||
      detectedEngineKind !== 'windows-v3' ||
      detectedVlcPipeAvailable !== hasVlcPipe;
    detectedLocalOrigin = WINDOWS_LOCAL_ENGINE_ORIGIN;
    detectedEngineKind = 'windows-v3';
    detectedVlcPipeAvailable = hasVlcPipe;
    if (changed) {
      emitEngineStateChange();
    }
  } else if (detectedEngineKind === 'windows-v3') {
    persistVerifiedEngineKind('none');
    detectedLocalOrigin = '';
    detectedEngineKind = 'none';
    detectedVlcPipeAvailable = false;
    emitEngineStateChange();
  }
}

export function syncQuotaShieldAdminAccess(isAdmin: boolean): void {
  const normalized = Boolean(isAdmin);
  if (currentUserIsAdmin !== normalized) {
    currentUserIsAdmin = normalized;
    emitEngineStateChange();
  }
}

export function isQuotaShieldAdminUnlocked(): boolean {
  return currentUserIsAdmin;
}

export function isVercelQuotaShieldEnabled(): boolean {
  // Admin disindaki hicbir kullanici Kota Kalkanini kapatamaz veya degistiremez (her zaman aktif kalir)!
  if (!currentUserIsAdmin) return true;
  if (typeof window === 'undefined') return true;
  try {
    const raw = localStorage.getItem(QUOTA_SHIELD_STORAGE_KEY);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function setVercelQuotaShieldEnabled(enabled: boolean): void {
  if (!currentUserIsAdmin) return;
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(QUOTA_SHIELD_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
  emitEngineStateChange();
}

export function canUseStreamTunnelNow(): boolean {
  if (getActiveLocalStreamEngineOrigin()) return true;
  return !isVercelQuotaShieldEnabled();
}

export function buildStreamTunnelEndpointUrl(queryWithoutLeadingQuestion: string): string {
  const cleanQ = queryWithoutLeadingQuestion.replace(/^\?+/, '');
  const localOrigin = getActiveLocalStreamEngineOrigin();
  if (localOrigin) {
    return `${localOrigin}/api/stream?${cleanQ}`;
  }
  if (isVercelQuotaShieldEnabled()) {
    return '';
  }
  const webOrigin =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  const prefix = webOrigin ? `${webOrigin}/api/stream` : '/api/stream';
  const quotaFlag = cleanQ.includes('allow_vercel_quota=1') ? '' : '&allow_vercel_quota=1';
  return `${prefix}?${cleanQ}${quotaFlag}`;
}

export function getPreferredStreamTunnelPrefix(): string {
  const localOrigin = getActiveLocalStreamEngineOrigin();
  if (localOrigin) {
    return `${localOrigin}/api/stream`;
  }
  if (isVercelQuotaShieldEnabled()) {
    return '';
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/api/stream`;
  }
  return '/api/stream';
}

function buildHealthContextQuery(): string {
  if (typeof window === 'undefined') return '';
  let wB64 = '';
  let pB64 = '';
  try {
    const savedWorker = (localStorage.getItem(HUHU_WORKER_STORAGE_KEY) || '').trim();
    if (savedWorker) wB64 = encodeAsciiB64Url(savedWorker);
    if (window.location?.origin && !window.location.origin.includes('127.0.0.1')) {
      pB64 = encodeAsciiB64Url(window.location.origin);
    }
  } catch {
    // Ignore storage errors
  }
  return `${wB64 ? `&w=${wB64}` : ''}${pB64 ? `&panel=${pB64}` : ''}`;
}

async function probeSingleOriginHealth(
  origin: string,
  timeoutMs: number,
): Promise<{ ok: boolean; streamProxy: boolean; vlcPipe: boolean }> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const ctxQuery = buildHealthContextQuery();
    const res = await fetch(`${origin}/health?_t=${Date.now()}${ctxQuery}`, {
      method: 'GET',
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok) return { ok: false, streamProxy: false, vlcPipe: false };
    const data = (await res.json()) as {
      ok?: boolean;
      streamProxy?: boolean;
      vlcPipe?: boolean;
      hasVlc?: boolean;
    };
    return {
      ok: Boolean(data?.ok),
      streamProxy: Boolean(data?.streamProxy),
      vlcPipe: Boolean(data?.vlcPipe && data?.hasVlc !== false),
    };
  } catch {
    return { ok: false, streamProxy: false, vlcPipe: false };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function probeLocalStreamEngines(
  timeoutMs = 650,
): Promise<{ activeOrigin: string; kind: LocalEngineKind }> {
  if (typeof window === 'undefined') {
    return { activeOrigin: '', kind: 'none' };
  }

  if (window.location?.origin === WEBOS_LOCAL_ENGINE_ORIGIN) {
    detectedLocalOrigin = WEBOS_LOCAL_ENGINE_ORIGIN;
    detectedEngineKind = 'webos-ipk';
    persistVerifiedEngineKind('webos-ipk');
    emitEngineStateChange();
    return { activeOrigin: WEBOS_LOCAL_ENGINE_ORIGIN, kind: 'webos-ipk' };
  }

  const shouldCheckWebOs = isRunningInsideNativeIpkContext() || isLgWebOsBrowser();
  if (shouldCheckWebOs) {
    const tvHealth = await probeSingleOriginHealth(WEBOS_LOCAL_ENGINE_ORIGIN, timeoutMs);
    if (tvHealth.ok && tvHealth.streamProxy) {
      persistVerifiedEngineKind('webos-ipk');
      if (detectedLocalOrigin !== WEBOS_LOCAL_ENGINE_ORIGIN) {
        detectedLocalOrigin = WEBOS_LOCAL_ENGINE_ORIGIN;
        detectedEngineKind = 'webos-ipk';
        emitEngineStateChange();
      }
      return { activeOrigin: WEBOS_LOCAL_ENGINE_ORIGIN, kind: 'webos-ipk' };
    }
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (/Windows/i.test(ua) && !shouldCheckWebOs) {
    const winHealth = await probeSingleOriginHealth(WINDOWS_LOCAL_ENGINE_ORIGIN, timeoutMs);
    if (winHealth.ok && winHealth.streamProxy) {
      persistVerifiedEngineKind('windows-v3');
      persistVerifiedVlcPipe(winHealth.vlcPipe);
      const changed =
        detectedLocalOrigin !== WINDOWS_LOCAL_ENGINE_ORIGIN ||
        detectedVlcPipeAvailable !== winHealth.vlcPipe;
      detectedLocalOrigin = WINDOWS_LOCAL_ENGINE_ORIGIN;
      detectedEngineKind = 'windows-v3';
      detectedVlcPipeAvailable = winHealth.vlcPipe;
      if (changed) {
        emitEngineStateChange();
      }
      return { activeOrigin: WINDOWS_LOCAL_ENGINE_ORIGIN, kind: 'windows-v3' };
    }
  }

  persistVerifiedEngineKind('none');
  if (detectedLocalOrigin) {
    detectedLocalOrigin = '';
    detectedEngineKind = 'none';
    emitEngineStateChange();
  }
  return { activeOrigin: '', kind: 'none' };
}
