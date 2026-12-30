import { isLgWebOsBrowser } from './tvEnvironment';

export const WEBOS_LOCAL_ENGINE_ORIGIN = 'http://127.0.0.1:47832';
export const WINDOWS_LOCAL_ENGINE_ORIGIN = 'http://127.0.0.1:47831';
const QUOTA_SHIELD_STORAGE_KEY = 'stream-hub-vercel-quota-shield-v1';

export type LocalEngineKind = 'webos-ipk' | 'windows-v3' | 'none';

let detectedLocalOrigin = '';
let detectedEngineKind: LocalEngineKind = 'none';
const stateListeners = new Set<() => void>();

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

export function notifyWindowsDaemonProbeResult(hasStreamProxyV3: boolean): void {
  if (hasStreamProxyV3) {
    if (detectedLocalOrigin !== WINDOWS_LOCAL_ENGINE_ORIGIN || detectedEngineKind !== 'windows-v3') {
      detectedLocalOrigin = WINDOWS_LOCAL_ENGINE_ORIGIN;
      detectedEngineKind = 'windows-v3';
      emitEngineStateChange();
    }
  } else if (detectedEngineKind === 'windows-v3') {
    detectedLocalOrigin = '';
    detectedEngineKind = 'none';
    emitEngineStateChange();
  }
}

export function isVercelQuotaShieldEnabled(): boolean {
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

async function probeSingleOriginHealth(
  origin: string,
  timeoutMs: number,
): Promise<{ ok: boolean; streamProxy: boolean }> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${origin}/health?_t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok) return { ok: false, streamProxy: false };
    const data = (await res.json()) as { ok?: boolean; streamProxy?: boolean };
    return {
      ok: Boolean(data?.ok),
      streamProxy: Boolean(data?.streamProxy),
    };
  } catch {
    return { ok: false, streamProxy: false };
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
    emitEngineStateChange();
    return { activeOrigin: WEBOS_LOCAL_ENGINE_ORIGIN, kind: 'webos-ipk' };
  }

  const shouldCheckWebOs = isRunningInsideNativeIpkContext() || isLgWebOsBrowser();
  if (shouldCheckWebOs) {
    const tvHealth = await probeSingleOriginHealth(WEBOS_LOCAL_ENGINE_ORIGIN, timeoutMs);
    if (tvHealth.ok && tvHealth.streamProxy) {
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
      if (detectedLocalOrigin !== WINDOWS_LOCAL_ENGINE_ORIGIN) {
        detectedLocalOrigin = WINDOWS_LOCAL_ENGINE_ORIGIN;
        detectedEngineKind = 'windows-v3';
        emitEngineStateChange();
      }
      return { activeOrigin: WINDOWS_LOCAL_ENGINE_ORIGIN, kind: 'windows-v3' };
    }
  }

  if (detectedLocalOrigin) {
    detectedLocalOrigin = '';
    detectedEngineKind = 'none';
    emitEngineStateChange();
  }
  return { activeOrigin: '', kind: 'none' };
}
