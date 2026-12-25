import { createClient, type RealtimeChannel } from '@supabase/supabase-js';
import type {
  AccessLogEventType,
  AccessLogRecord,
  CinemaMetadata,
  SourceCategory,
  StreamSource,
  UserRole,
} from '../types/stream';
import {
  isValidEmail,
  sanitizeSources,
  serializeSourceUrls,
  toStoredSourcePayload,
} from '../utils/streamHelpers';

function readEnv(value: unknown, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return trimmed || fallback;
}

export const SUPABASE_URL = readEnv(import.meta.env.VITE_SUPABASE_URL);
export const SUPABASE_ANON_KEY = readEnv(import.meta.env.VITE_SUPABASE_ANON_KEY);
export const SUPABASE_TABLE = readEnv(import.meta.env.VITE_SUPABASE_TABLE, 'stream_sources');
export const SUPABASE_VIEWERS_TABLE = readEnv(
  import.meta.env.VITE_SUPABASE_VIEWERS_TABLE,
  'stream_viewers',
);
export const SUPABASE_ACCESS_LOGS_TABLE = readEnv(
  import.meta.env.VITE_SUPABASE_ACCESS_LOGS_TABLE,
  'stream_access_logs',
);
export const ADMIN_EMAIL = readEnv(import.meta.env.VITE_ADMIN_EMAIL).toLowerCase();

export const hasCloudConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const supabase = hasCloudConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

const CLIENT_INSTANCE_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `client-${Math.random().toString(36).slice(2)}`;

export type RealtimeSyncKind = 'sources' | 'viewers';

export type RealtimeConnectionState = 'disconnected' | 'connecting' | 'connected';

type RealtimeSyncPayload = {
  kind: RealtimeSyncKind;
  action: string;
  clientId: string;
  ts: number;
};

const BROADCAST_CHANNEL_NAME = `izle-sync-broadcast:${SUPABASE_TABLE}`;
const BROADCAST_EVENT_NAME = 'izle_sync';

let sharedBroadcastChannel: RealtimeChannel | null = null;
let isSharedBroadcastReady = false;

export function notifyRealtimeSync(kind: RealtimeSyncKind, action: string): void {
  if (!supabase) return;

  const payload: RealtimeSyncPayload = {
    kind,
    action,
    clientId: CLIENT_INSTANCE_ID,
    ts: Date.now(),
  };

  if (sharedBroadcastChannel && isSharedBroadcastReady) {
    void sharedBroadcastChannel.send({
      type: 'broadcast',
      event: BROADCAST_EVENT_NAME,
      payload,
    });
    return;
  }

  const tempChannel = supabase.channel(
    `${BROADCAST_CHANNEL_NAME}:oneshot:${Math.random().toString(36).slice(2, 8)}`,
    {
      config: { broadcast: { self: false } },
    },
  );

  tempChannel.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      void tempChannel
        .send({
          type: 'broadcast',
          event: BROADCAST_EVENT_NAME,
          payload,
        })
        .finally(() => {
          window.setTimeout(() => {
            void supabase.removeChannel(tempChannel);
          }, 800);
        });
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      void supabase.removeChannel(tempChannel);
    }
  });
}

export function subscribeToCloudRealtimeSync(callbacks: {
  onRemoteChange: (kind: RealtimeSyncKind, action: string) => void;
  onStatusChange: (state: RealtimeConnectionState) => void;
}): () => void {
  if (!supabase) {
    callbacks.onStatusChange('disconnected');
    return () => undefined;
  }

  let disposed = false;
  callbacks.onStatusChange('connecting');

  // 1. Anlik WebSocket Broadcast kanali (ekstra SQL ayari gerektirmeden aninda calisir)
  const broadcastChannel = supabase.channel(BROADCAST_CHANNEL_NAME, {
    config: {
      broadcast: { self: false },
    },
  });

  sharedBroadcastChannel = broadcastChannel;
  isSharedBroadcastReady = false;

  broadcastChannel.on('broadcast', { event: BROADCAST_EVENT_NAME }, (envelope) => {
    if (disposed) return;
    const raw = (envelope as { payload?: Partial<RealtimeSyncPayload> })?.payload;
    if (!raw || raw.clientId === CLIENT_INSTANCE_ID) return;
    const kind: RealtimeSyncKind = raw.kind === 'viewers' ? 'viewers' : 'sources';
    callbacks.onRemoteChange(kind, raw.action ?? 'broadcast');
  });

  broadcastChannel.subscribe((status) => {
    if (disposed) return;
    if (status === 'SUBSCRIBED') {
      isSharedBroadcastReady = true;
      callbacks.onStatusChange('connected');
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      isSharedBroadcastReady = false;
      callbacks.onStatusChange('disconnected');
    } else {
      callbacks.onStatusChange('connecting');
    }
  });

  // 2. Opsiyonel Postgres CDC kanali (Supabase tablosunda Realtime aciksa dogrudan DB degisikliklerini de yakalar)
  const cdcChannel = supabase.channel(
    `izle-sync-cdc:${SUPABASE_TABLE}:${CLIENT_INSTANCE_ID.slice(0, 8)}`,
  );

  cdcChannel
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: SUPABASE_TABLE },
      () => {
        if (!disposed) {
          callbacks.onRemoteChange('sources', 'postgres_changes');
        }
      },
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: SUPABASE_VIEWERS_TABLE },
      () => {
        if (!disposed) {
          callbacks.onRemoteChange('viewers', 'postgres_changes');
        }
      },
    )
    .subscribe();

  return () => {
    disposed = true;
    if (sharedBroadcastChannel === broadcastChannel) {
      sharedBroadcastChannel = null;
      isSharedBroadcastReady = false;
    }
    void supabase.removeChannel(broadcastChannel);
    void supabase.removeChannel(cdcChannel);
  };
}

export function isAdminEmail(email: string): boolean {
  return Boolean(ADMIN_EMAIL) && email.trim().toLowerCase() === ADMIN_EMAIL;
}

export async function loginWithEmailPassword(
  email: string,
  password: string,
): Promise<{ ok: boolean; message: string; email: string }> {
  if (!supabase) {
    return { ok: false, message: 'Supabase baglantisi yok.', email: '' };
  }

  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) {
    return { ok: false, message: 'Lutfen e-posta girin.', email: '' };
  }
  if (!isValidEmail(normalizedEmail)) {
    return { ok: false, message: 'Gecerli bir e-posta girin.', email: '' };
  }
  if (!password.trim()) {
    return { ok: false, message: 'Lutfen sifreni gir.', email: '' };
  }

  const { error } = await supabase.auth.signInWithPassword({
    email: normalizedEmail,
    password,
  });

  if (error) {
    return {
      ok: false,
      message: `Giris yapilamadi: ${error.message}`,
      email: normalizedEmail,
    };
  }

  return { ok: true, message: 'Giris basarili.', email: normalizedEmail };
}

export async function signOutCloudSession(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}

export async function mintIndependentTvSession(
  email: string,
  password: string,
): Promise<{
  ok: boolean;
  accessToken: string;
  refreshToken: string;
  email: string;
  errorMessage: string | null;
}> {
  if (!hasCloudConfigured || !SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return {
      ok: false,
      accessToken: '',
      refreshToken: '',
      email: '',
      errorMessage: 'Supabase baglantisi yapilandirilmamis.',
    };
  }

  const normalizedEmail = email.trim().toLowerCase();
  const trimmedPassword = password.trim();
  if (!normalizedEmail || !trimmedPassword) {
    return {
      ok: false,
      accessToken: '',
      refreshToken: '',
      email: normalizedEmail,
      errorMessage: 'Onay icin hesap sifresi gerekli.',
    };
  }

  // Telefonun kendi oturumunu (localStorage ve refresh_token zincirini) hic etkilemeden
  // yalnizca TV icin tamamen bagimsiz bir Supabase oturumu (session_id) uretir.
  const isolatedMemoryStorage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  };

  const ephemeralClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: `izle-ephemeral-tv-mint-${Date.now()}`,
      storage: isolatedMemoryStorage,
    },
  });

  const { data, error } = await ephemeralClient.auth.signInWithPassword({
    email: normalizedEmail,
    password: trimmedPassword,
  });

  if (error || !data.session?.access_token || !data.session?.refresh_token) {
    return {
      ok: false,
      accessToken: '',
      refreshToken: '',
      email: normalizedEmail,
      errorMessage: error?.message ?? 'TV icin bagimsiz oturum uretilemedi.',
    };
  }

  return {
    ok: true,
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
    email: normalizedEmail,
    errorMessage: null,
  };
}

export async function applyPairedTvSession(
  accessToken: string,
  refreshToken: string,
): Promise<{ ok: boolean; email: string; errorMessage: string | null }> {
  if (!supabase) {
    return { ok: false, email: '', errorMessage: 'Supabase baglantisi yok.' };
  }

  const { data, error } = await supabase.auth.setSession({
    access_token: accessToken,
    refresh_token: refreshToken,
  });

  const resolvedEmail = data.session?.user?.email?.trim().toLowerCase() ?? '';
  if (error || !resolvedEmail) {
    return {
      ok: false,
      email: '',
      errorMessage: error?.message ?? 'TV oturumu etkinlestirilemedi.',
    };
  }

  return {
    ok: true,
    email: resolvedEmail,
    errorMessage: null,
  };
}

export type FetchCloudSourcesResult = {
  sources: StreamSource[];
  supportsCloudOrdering: boolean;
  errorMessage: string | null;
  isPermissionError: boolean;
};

export async function fetchCloudSources(): Promise<FetchCloudSourcesResult> {
  if (!supabase) {
    return {
      sources: [],
      supportsCloudOrdering: false,
      errorMessage: 'Supabase baglantisi yapilandirilmamis.',
      isPermissionError: false,
    };
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const currentEmail = sessionData.session?.user.email?.trim().toLowerCase() ?? '';

  if (!currentEmail) {
    return {
      sources: [],
      supportsCloudOrdering: true,
      errorMessage: 'Aktif oturum bulunamadi.',
      isPermissionError: true,
    };
  }

  if (!isAdminEmail(currentEmail)) {
    const { data: viewerRow, error: viewerError } = await supabase
      .from(SUPABASE_VIEWERS_TABLE)
      .select('email')
      .ilike('email', currentEmail)
      .maybeSingle();

    if (viewerError || !viewerRow) {
      return {
        sources: [],
        supportsCloudOrdering: true,
        errorMessage: viewerError?.message ?? 'Bu hesap izin listesinde yer almiyor.',
        isPermissionError: true,
      };
    }
  }

  const primaryQuery = await supabase
    .from(SUPABASE_TABLE)
    .select('id, name, url, category, enabled, sort_order, created_at')
    .order('sort_order', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: true });

  let data: unknown = primaryQuery.data;
  let error = primaryQuery.error;
  let supportsCloudOrdering = true;

  if (error && (error.code === '42703' || error.message.toLowerCase().includes('sort_order'))) {
    const fallbackQuery = await supabase
      .from(SUPABASE_TABLE)
      .select('id, name, url, category, enabled, created_at')
      .order('created_at', { ascending: true });

    data = fallbackQuery.data;
    error = fallbackQuery.error;
    supportsCloudOrdering = false;
  }

  if (error) {
    const isPermissionError =
      error.code === '42501' || error.message.toLowerCase().includes('permission');
    return {
      sources: [],
      supportsCloudOrdering,
      errorMessage: error.message,
      isPermissionError,
    };
  }

  return {
    sources: sanitizeSources(data),
    supportsCloudOrdering,
    errorMessage: null,
    isPermissionError: false,
  };
}

export async function insertCloudSource(
  draft: {
    name: string;
    urls: string[];
    category: SourceCategory;
    enabled: boolean;
    cinemaMeta?: CinemaMetadata;
    iptvVaultRaw?: string;
  },
  sortOrder?: number,
): Promise<{ source: StreamSource | null; errorMessage: string | null }> {
  if (!supabase) {
    return { source: null, errorMessage: 'Supabase baglantisi yok.' };
  }

  const serializedUrl = serializeSourceUrls(draft.urls, draft.cinemaMeta, draft.iptvVaultRaw);
  if (!serializedUrl) {
    return { source: null, errorMessage: 'Gecerli bir URL bulunamadi.' };
  }

  const stored = toStoredSourcePayload(draft.name, draft.category);
  const { data, error } = await supabase
    .from(SUPABASE_TABLE)
    .insert({
      name: stored.name,
      url: serializedUrl,
      category: stored.category,
      enabled: draft.enabled,
      ...(typeof sortOrder === 'number' ? { sort_order: sortOrder } : {}),
    })
    .select('id, name, url, category, enabled')
    .single();

  if (error) {
    return { source: null, errorMessage: error.message };
  }

  const parsed = sanitizeSources([data]);
  if (parsed.length === 0) {
    return { source: null, errorMessage: 'Kaynak kaydedildi ama veri okunamadi.' };
  }

  notifyRealtimeSync('sources', 'insert');
  return { source: parsed[0], errorMessage: null };
}

export async function updateCloudSource(
  id: string,
  updates: {
    name: string;
    urls: string[];
    category: SourceCategory;
    enabled?: boolean;
    cinemaMeta?: CinemaMetadata;
    iptvVaultRaw?: string;
  },
): Promise<{ errorMessage: string | null }> {
  if (!supabase) {
    return { errorMessage: 'Supabase baglantisi yok.' };
  }

  const serializedUrl = serializeSourceUrls(
    updates.urls,
    updates.cinemaMeta,
    updates.iptvVaultRaw,
  );
  if (!serializedUrl) {
    return { errorMessage: 'Gecerli bir URL bulunamadi.' };
  }

  const stored = toStoredSourcePayload(updates.name, updates.category);
  const { error } = await supabase
    .from(SUPABASE_TABLE)
    .update({
      name: stored.name,
      url: serializedUrl,
      category: stored.category,
      ...(typeof updates.enabled === 'boolean' ? { enabled: updates.enabled } : {}),
    })
    .eq('id', id);

  if (!error) {
    notifyRealtimeSync('sources', 'update');
  }

  return { errorMessage: error ? error.message : null };
}

export async function deleteCloudSource(id: string): Promise<{ errorMessage: string | null }> {
  if (!supabase) {
    return { errorMessage: 'Supabase baglantisi yok.' };
  }

  const { error } = await supabase.from(SUPABASE_TABLE).delete().eq('id', id);
  if (!error) {
    notifyRealtimeSync('sources', 'delete');
  }
  return { errorMessage: error ? error.message : null };
}

export async function deleteCloudSourcesBatch(
  ids: string[],
  sweepAllCinemaVod = false,
): Promise<{ errorMessage: string | null }> {
  if (!supabase) {
    return { errorMessage: 'Supabase baglantisi yok.' };
  }

  const uniqueIds = Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean)));
  const CHUNK_SIZE = 50;

  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
    const { error } = await supabase.from(SUPABASE_TABLE).delete().in('id', chunk);
    if (error) {
      return { errorMessage: error.message };
    }
  }

  if (sweepAllCinemaVod) {
    // Pasif veya gizli kalmis tum [SINEMA_VOD] / cinema_vod satirlarini da supur (Canli TV ve IPTV Vault'a dokunmaz!)
    const sweepPrefix = await supabase
      .from(SUPABASE_TABLE)
      .delete()
      .ilike('name', '[SINEMA_VOD]%');
    if (sweepPrefix.error) {
      return { errorMessage: sweepPrefix.error.message };
    }
    await supabase.from(SUPABASE_TABLE).delete().eq('category', 'cinema_vod');
  }

  notifyRealtimeSync('sources', 'delete');
  return { errorMessage: null };
}

export async function persistCloudSourceOrder(
  nextSources: StreamSource[],
): Promise<{ errorMessage: string | null }> {
  if (!supabase || nextSources.length === 0) {
    return { errorMessage: null };
  }

  const payload = nextSources.map((source, index) => {
    const stored = toStoredSourcePayload(source.name, source.category);
    const urls = source.urls && source.urls.length > 0 ? source.urls : [source.url];
    return {
      id: source.id,
      name: stored.name,
      url: serializeSourceUrls(urls, source.cinemaMeta, source.iptvVaultRaw),
      category: stored.category,
      enabled: source.enabled,
      sort_order: index + 1,
    };
  });

  const { error } = await supabase.from(SUPABASE_TABLE).upsert(payload, { onConflict: 'id' });
  if (!error) {
    notifyRealtimeSync('sources', 'reorder');
  }
  return { errorMessage: error ? error.message : null };
}

export async function fetchViewerEmails(): Promise<{
  emails: string[];
  errorMessage: string | null;
}> {
  if (!supabase) {
    return { emails: [], errorMessage: 'Supabase baglantisi yok.' };
  }

  if (ADMIN_EMAIL) {
    await supabase
      .from(SUPABASE_VIEWERS_TABLE)
      .upsert({ email: ADMIN_EMAIL }, { onConflict: 'email' });
  }

  const { data, error } = await supabase
    .from(SUPABASE_VIEWERS_TABLE)
    .select('email')
    .order('email', { ascending: true });

  if (error) {
    return { emails: [], errorMessage: error.message };
  }

  const sanitized = (data ?? [])
    .map((item) => String(item.email ?? '').trim().toLowerCase())
    .filter(Boolean);

  return { emails: Array.from(new Set(sanitized)), errorMessage: null };
}

export async function grantViewerAccess(
  email: string,
  addedBy?: string,
): Promise<{ errorMessage: string | null }> {
  if (!supabase) {
    return { errorMessage: 'Supabase baglantisi yok.' };
  }

  const normalized = email.trim().toLowerCase();
  const { error } = await supabase.from(SUPABASE_VIEWERS_TABLE).upsert(
    {
      email: normalized,
      ...(addedBy ? { added_by: addedBy } : {}),
    },
    { onConflict: 'email' },
  );

  if (!error) {
    notifyRealtimeSync('viewers', 'grant');
  }

  return { errorMessage: error ? error.message : null };
}

export async function revokeViewerAccess(email: string): Promise<{ errorMessage: string | null }> {
  if (!supabase) {
    return { errorMessage: 'Supabase baglantisi yok.' };
  }

  const normalized = email.trim().toLowerCase();
  const { error } = await supabase.from(SUPABASE_VIEWERS_TABLE).delete().eq('email', normalized);

  if (!error) {
    notifyRealtimeSync('viewers', 'revoke');
  }

  return { errorMessage: error ? error.message : null };
}

export async function createViewerAccountWithAccess(
  email: string,
  password: string,
  addedBy?: string,
): Promise<{ errorMessage: string | null }> {
  if (!supabase || !SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return { errorMessage: 'Supabase baglantisi yok.' };
  }

  const normalizedEmail = email.trim().toLowerCase();

  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: normalizedEmail, password: password.trim() }),
    });

    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
        msg?: string;
        error_description?: string;
        error_code?: string;
      } | null;

      const detail =
        payload?.message ??
        payload?.msg ??
        payload?.error_description ??
        payload?.error_code ??
        `HTTP ${response.status}`;

      if (!detail.toLowerCase().includes('already')) {
        return { errorMessage: `Kullanici olusturulamadi: ${detail}` };
      }
    }
  } catch {
    return { errorMessage: 'Kullanici olusturulamadi. Ag baglantisini kontrol edin.' };
  }

  const grantResult = await grantViewerAccess(normalizedEmail, addedBy || ADMIN_EMAIL);
  if (grantResult.errorMessage) {
    return { errorMessage: `Kullanici acildi ama izin atanamadi: ${grantResult.errorMessage}` };
  }

  return { errorMessage: null };
}

export async function fetchAccessLogs(limit = 100): Promise<{
  logs: AccessLogRecord[];
  errorMessage: string | null;
}> {
  if (!supabase) {
    return { logs: [], errorMessage: null };
  }

  const { data, error } = await supabase
    .from(SUPABASE_ACCESS_LOGS_TABLE)
    .select('id, email, event_type, role, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    if (error.message.toLowerCase().includes('does not exist') || error.code === '42P01') {
      return {
        logs: [],
        errorMessage: 'Giris kayit tablosu bulunamadi. Supabase SQL adimini eklemen gerekiyor.',
      };
    }
    if (error.code === '42501' || error.message.toLowerCase().includes('permission')) {
      return {
        logs: [],
        errorMessage: 'Giris kayitlarini gormek icin tablo policy ayarlarini kontrol et.',
      };
    }
    return { logs: [], errorMessage: `Giris kayitlari yuklenemedi: ${error.message}` };
  }

  return { logs: (data ?? []) as AccessLogRecord[], errorMessage: null };
}

export async function insertAccessLog(
  eventType: AccessLogEventType,
  email: string,
): Promise<void> {
  if (!supabase) return;

  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) return;

  const role: UserRole = isAdminEmail(normalizedEmail) ? 'admin' : 'viewer';
  await supabase.from(SUPABASE_ACCESS_LOGS_TABLE).insert({
    email: normalizedEmail,
    event_type: eventType,
    role,
  });
}
