import { isLgWebOsBrowser } from './tvEnvironment';

export const WEBOS_LOCAL_ENGINE_ORIGIN = 'http://127.0.0.1:47832';
export const WINDOWS_LOCAL_ENGINE_ORIGIN = 'http://127.0.0.1:47831';
const QUOTA_SHIELD_STORAGE_KEY = 'stream-hub-vercel-quota-shield-v1';
const LAST_VERIFIED_ENGINE_KEY = 'stream-hub-verified-local-engine-v1';
const LAST_VERIFIED_VLCPIPE_KEY = 'stream-hub-verified-local-vlcpipe-v1';
const LAST_DETECTED_LAN_PC_KEY = 'stream-hub-detected-lan-pc-origin-v1';
const MANUAL_LAN_PC_ORIGIN_KEY = 'stream-hub-manual-lan-pc-origin-v1';
const HUHU_WORKER_STORAGE_KEY = 'stream-hub-huhu-worker-url-v1';

export type LocalEngineKind = 'webos-ipk' | 'windows-v3' | 'lan-pc' | 'none';

function encodeAsciiB64Url(raw: string): string {
  if (!raw || typeof btoa !== 'function') return '';
  try {
    return btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    return '';
  }
}

export function normalizeLanPcBridgeOrigin(rawInput: string): string {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return '';
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (!parsed.hostname) return '';
    const port = parsed.port || '47831';
    return `http://${parsed.hostname}:${port}`;
  } catch {
    return '';
  }
}

function captureUrlLanPcQueryOnBoot(): void {
  if (typeof window === 'undefined') return;
  try {
    const sp = new URLSearchParams(window.location?.search || '');
    const fromQuery = normalizeLanPcBridgeOrigin(sp.get('lan_pc') || '');
    if (fromQuery) {
      localStorage.setItem(MANUAL_LAN_PC_ORIGIN_KEY, fromQuery);
    }
  } catch {
    // Ignore URL parse errors
  }
}
captureUrlLanPcQueryOnBoot();

export function getSavedManualLanPcOrigin(): string {
  if (typeof window === 'undefined') return '';
  try {
    return normalizeLanPcBridgeOrigin(localStorage.getItem(MANUAL_LAN_PC_ORIGIN_KEY) || '');
  } catch {
    return '';
  }
}

export function setSavedManualLanPcOrigin(rawInput: string): string {
  const normalized = normalizeLanPcBridgeOrigin(rawInput);
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        localStorage.setItem(MANUAL_LAN_PC_ORIGIN_KEY, normalized);
      } else {
        localStorage.removeItem(MANUAL_LAN_PC_ORIGIN_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }
  return normalized;
}

// LG webOS TV uzerinde calisirken arka plan Luna servisini (127.0.0.1:47832) otomatik uyandir ve canli tut!
type WebOsBridgeInstance = {
  onservicecallback?: (msg: string) => void;
  call: (uri: string, payload: string) => void;
};
let activeWebOsBridges: WebOsBridgeInstance[] = [];
let webOsHeartbeatStarted = false;

export function wakeWebOsLocalLunaService(): void {
  if (typeof window === 'undefined') return;
  try {
    const win = window as Window & {
      WebOSServiceBridge?: new () => WebOsBridgeInstance;
      PalmServiceBridge?: new () => WebOsBridgeInstance;
    };
    const BridgeCtor = win.WebOSServiceBridge || win.PalmServiceBridge;
    if (!BridgeCtor) return;
    const bridge = new BridgeCtor();
    bridge.onservicecallback = () => undefined;
    bridge.call('luna://com.izle.panel.tv.service/start', JSON.stringify({ subscribe: true }));
    activeWebOsBridges.push(bridge);
    if (activeWebOsBridges.length > 3) {
      activeWebOsBridges = activeWebOsBridges.slice(-3);
    }
    if (!webOsHeartbeatStarted) {
      webOsHeartbeatStarted = true;
      window.setInterval(() => {
        try {
          const b = new BridgeCtor();
          b.onservicecallback = () => undefined;
          b.call('luna://com.izle.panel.tv.service/start', JSON.stringify({ subscribe: true }));
          activeWebOsBridges.push(b);
          if (activeWebOsBridges.length > 3) {
            activeWebOsBridges = activeWebOsBridges.slice(-3);
          }
        } catch {
          // Ignore heartbeat error
        }
      }, 20000);
    }
  } catch {
    // Ignore on non-webOS browsers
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
    if (saved === 'lan-pc') {
      const manualPc = getSavedManualLanPcOrigin();
      if (manualPc && window.location?.protocol !== 'https:') {
        return { origin: manualPc, kind: 'lan-pc' };
      }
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
  if ((kind !== 'windows-v3' && kind !== 'webos-ipk' && kind !== 'lan-pc') || typeof window === 'undefined') {
    return false;
  }
  try {
    if (kind === 'windows-v3') {
      return localStorage.getItem(LAST_VERIFIED_VLCPIPE_KEY) !== 'false';
    }
    return localStorage.getItem(LAST_VERIFIED_VLCPIPE_KEY) === 'true';
  } catch {
    return kind === 'windows-v3';
  }
}

function loadInitialCachedLanPc(): string {
  if (typeof window === 'undefined') return '';
  try {
    return localStorage.getItem(LAST_DETECTED_LAN_PC_KEY) || '';
  } catch {
    return '';
  }
}

let detectedLocalOrigin = initialCached.origin;
let detectedEngineKind: LocalEngineKind = initialCached.kind;
let detectedVlcPipeAvailable = loadInitialCachedVlcPipe(initialCached.kind);
let detectedLanPcOrigin = loadInitialCachedLanPc();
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

function persistVerifiedVlcPipe(supported: boolean, lanPc = ''): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LAST_VERIFIED_VLCPIPE_KEY, supported ? 'true' : 'false');
    if (lanPc) {
      localStorage.setItem(LAST_DETECTED_LAN_PC_KEY, lanPc);
    } else {
      localStorage.removeItem(LAST_DETECTED_LAN_PC_KEY);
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

export function getDetectedLanPcBridgeOrigin(): string {
  return detectedLanPcOrigin;
}

export function getActiveVlcPipeOrigin(): string {
  if (detectedVlcPipeAvailable && detectedLocalOrigin) {
    return detectedLocalOrigin;
  }
  const manualPc = getSavedManualLanPcOrigin();
  if (manualPc && isDirectPlainHttpPlaybackAllowed()) {
    return manualPc;
  }
  return '';
}

export function isLocalVlcPipeAvailable(): boolean {
  return Boolean(getActiveVlcPipeOrigin());
}

export function stopActiveLocalVlcPipeSession(): void {
  const pipeOrigin = getActiveVlcPipeOrigin();
  if (!pipeOrigin || typeof window === 'undefined') {
    return;
  }
  void fetch(`${pipeOrigin}/api/stream?mode=vlcstop&_t=${Date.now()}`, {
    method: 'GET',
    cache: 'no-store',
  }).catch(() => undefined);
}

export function notifyWindowsDaemonProbeResult(
  hasStreamProxyV3: boolean,
  hasVlcPipe = false,
): void {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (!/Windows/i.test(ua) || isLgWebOsBrowser()) return;

  if (hasStreamProxyV3) {
    persistVerifiedEngineKind('windows-v3');
    persistVerifiedVlcPipe(hasVlcPipe, '');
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

function buildHealthContextQuery(includeLanPcHint: boolean): string {
  if (typeof window === 'undefined') return '';
  let wB64 = '';
  let pB64 = '';
  let lanPcParam = '';
  try {
    const savedWorker = (localStorage.getItem(HUHU_WORKER_STORAGE_KEY) || '').trim();
    if (savedWorker) wB64 = encodeAsciiB64Url(savedWorker);
    if (window.location?.origin && !window.location.origin.includes('127.0.0.1')) {
      pB64 = encodeAsciiB64Url(window.location.origin);
    }
    if (includeLanPcHint) {
      const manualPc = getSavedManualLanPcOrigin();
      if (manualPc) lanPcParam = `&lan_pc=${encodeURIComponent(manualPc)}`;
    }
  } catch {
    // Ignore storage errors
  }
  return `${wB64 ? `&w=${wB64}` : ''}${pB64 ? `&panel=${pB64}` : ''}${lanPcParam}`;
}

async function probeSingleOriginHealth(
  origin: string,
  timeoutMs: number,
  includeLanPcHint = false,
): Promise<{ ok: boolean; streamProxy: boolean; vlcPipe: boolean; lanPcOrigin: string }> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const ctxQuery = buildHealthContextQuery(includeLanPcHint);
    const res = await fetch(`${origin}/health?_t=${Date.now()}${ctxQuery}`, {
      method: 'GET',
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok) return { ok: false, streamProxy: false, vlcPipe: false, lanPcOrigin: '' };
    const data = (await res.json()) as {
      ok?: boolean;
      streamProxy?: boolean;
      vlcPipe?: boolean;
      hasVlc?: boolean;
      lanPcOrigin?: string;
    };
    return {
      ok: Boolean(data?.ok),
      streamProxy: Boolean(data?.streamProxy),
      vlcPipe: Boolean(data?.vlcPipe && data?.hasVlc !== false),
      lanPcOrigin: typeof data?.lanPcOrigin === 'string' ? data.lanPcOrigin.trim() : '',
    };
  } catch {
    return { ok: false, streamProxy: false, vlcPipe: false, lanPcOrigin: '' };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function probeLocalStreamEngines(
  timeoutMs = 850,
): Promise<{ activeOrigin: string; kind: LocalEngineKind }> {
  if (typeof window === 'undefined') {
    return { activeOrigin: '', kind: 'none' };
  }

  const shouldCheckWebOs =
    window.location?.origin === WEBOS_LOCAL_ENGINE_ORIGIN ||
    isRunningInsideNativeIpkContext() ||
    isLgWebOsBrowser();

  if (shouldCheckWebOs) {
    wakeWebOsLocalLunaService();
    let tvHealth = await probeSingleOriginHealth(WEBOS_LOCAL_ENGINE_ORIGIN, timeoutMs, true);
    if (!tvHealth.ok && isRunningInsideNativeIpkContext()) {
      await new Promise((r) => window.setTimeout(r, 380));
      wakeWebOsLocalLunaService();
      tvHealth = await probeSingleOriginHealth(WEBOS_LOCAL_ENGINE_ORIGIN, timeoutMs + 350, true);
    }

    if (tvHealth.ok && tvHealth.streamProxy) {
      persistVerifiedEngineKind('webos-ipk');
      persistVerifiedVlcPipe(tvHealth.vlcPipe, tvHealth.lanPcOrigin);
      const changed =
        detectedLocalOrigin !== WEBOS_LOCAL_ENGINE_ORIGIN ||
        detectedEngineKind !== 'webos-ipk' ||
        detectedVlcPipeAvailable !== tvHealth.vlcPipe ||
        detectedLanPcOrigin !== tvHealth.lanPcOrigin;
      detectedLocalOrigin = WEBOS_LOCAL_ENGINE_ORIGIN;
      detectedEngineKind = 'webos-ipk';
      detectedVlcPipeAvailable = tvHealth.vlcPipe;
      detectedLanPcOrigin = tvHealth.lanPcOrigin;
      if (changed) {
        emitEngineStateChange();
      }
      return { activeOrigin: WEBOS_LOCAL_ENGINE_ORIGIN, kind: 'webos-ipk' };
    }

    if (window.location?.origin === WEBOS_LOCAL_ENGINE_ORIGIN) {
      detectedLocalOrigin = WEBOS_LOCAL_ENGINE_ORIGIN;
      detectedEngineKind = 'webos-ipk';
      persistVerifiedEngineKind('webos-ipk');
      emitEngineStateChange();
      return { activeOrigin: WEBOS_LOCAL_ENGINE_ORIGIN, kind: 'webos-ipk' };
    }
  }

  // Eger kullanici Ev PC IP adresini manuel girdiyse (orn. 192.168.1.5:47831), dogrudan Ev PC Motorunu dene!
  const manualLanPc = getSavedManualLanPcOrigin();
  if (manualLanPc) {
    const lanHealth = await probeSingleOriginHealth(manualLanPc, timeoutMs + 250, false);
    if (lanHealth.ok && lanHealth.streamProxy) {
      persistVerifiedEngineKind('lan-pc');
      persistVerifiedVlcPipe(lanHealth.vlcPipe, manualLanPc);
      const changed =
        detectedLocalOrigin !== manualLanPc ||
        detectedEngineKind !== 'lan-pc' ||
        detectedVlcPipeAvailable !== lanHealth.vlcPipe ||
        detectedLanPcOrigin !== manualLanPc;
      detectedLocalOrigin = manualLanPc;
      detectedEngineKind = 'lan-pc';
      detectedVlcPipeAvailable = lanHealth.vlcPipe;
      detectedLanPcOrigin = manualLanPc;
      if (changed) {
        emitEngineStateChange();
      }
      return { activeOrigin: manualLanPc, kind: 'lan-pc' };
    }
  }

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (/Windows/i.test(ua) && !shouldCheckWebOs) {
    const winHealth = await probeSingleOriginHealth(WINDOWS_LOCAL_ENGINE_ORIGIN, timeoutMs, false);
    if (winHealth.ok && winHealth.streamProxy) {
      persistVerifiedEngineKind('windows-v3');
      persistVerifiedVlcPipe(winHealth.vlcPipe, '');
      const changed =
        detectedLocalOrigin !== WINDOWS_LOCAL_ENGINE_ORIGIN ||
        detectedEngineKind !== 'windows-v3' ||
        detectedVlcPipeAvailable !== winHealth.vlcPipe;
      detectedLocalOrigin = WINDOWS_LOCAL_ENGINE_ORIGIN;
      detectedEngineKind = 'windows-v3';
      detectedVlcPipeAvailable = winHealth.vlcPipe;
      detectedLanPcOrigin = '';
      if (changed) {
        emitEngineStateChange();
      }
      return { activeOrigin: WINDOWS_LOCAL_ENGINE_ORIGIN, kind: 'windows-v3' };
    }
  }

  persistVerifiedEngineKind('none');
  if (detectedLocalOrigin || detectedVlcPipeAvailable || detectedLanPcOrigin) {
    detectedLocalOrigin = '';
    detectedEngineKind = 'none';
    detectedVlcPipeAvailable = false;
    detectedLanPcOrigin = '';
    emitEngineStateChange();
  }
  return { activeOrigin: '', kind: 'none' };
}
