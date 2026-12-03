import { createClient } from '@supabase/supabase-js';
import type {
  AccessLogEventType,
  AccessLogRecord,
  ParsedM3uChannel,
  SourceCategory,
  StreamSource,
  UserRole,
} from '../types/stream';
import { isValidEmail, sanitizeSources, toStoredSourcePayload } from '../utils/streamHelpers';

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
  draft: { name: string; url: string; category: SourceCategory; enabled: boolean },
  sortOrder?: number,
): Promise<{ source: StreamSource | null; errorMessage: string | null }> {
  if (!supabase) {
    return { source: null, errorMessage: 'Supabase baglantisi yok.' };
  }

  const stored = toStoredSourcePayload(draft.name, draft.category);
  const { data, error } = await supabase
    .from(SUPABASE_TABLE)
    .insert({
      name: stored.name,
      url: draft.url,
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

  return { source: parsed[0], errorMessage: null };
}

export async function insertBulkCloudSources(
  channels: ParsedM3uChannel[],
  baseSortOrder: number,
  supportsOrdering: boolean,
): Promise<{ sources: StreamSource[]; errorMessage: string | null }> {
  if (!supabase) {
    return { sources: [], errorMessage: 'Supabase baglantisi yok.' };
  }

  const payload = channels.map((item, index) => {
    const stored = toStoredSourcePayload(item.name, item.category);
    return {
      name: stored.name,
      url: item.url,
      category: stored.category,
      enabled: true,
      ...(supportsOrdering ? { sort_order: baseSortOrder + index + 1 } : {}),
    };
  });

  const { data, error } = await supabase
    .from(SUPABASE_TABLE)
    .insert(payload)
    .select('id, name, url, category, enabled');

  if (error) {
    return { sources: [], errorMessage: error.message };
  }

  return { sources: sanitizeSources(data ?? []), errorMessage: null };
}

export async function updateCloudSource(
  id: string,
  updates: { name: string; url: string; category: SourceCategory; enabled?: boolean },
): Promise<{ errorMessage: string | null }> {
  if (!supabase) {
    return { errorMessage: 'Supabase baglantisi yok.' };
  }

  const stored = toStoredSourcePayload(updates.name, updates.category);
  const { error } = await supabase
    .from(SUPABASE_TABLE)
    .update({
      name: stored.name,
      url: updates.url,
      category: stored.category,
      ...(typeof updates.enabled === 'boolean' ? { enabled: updates.enabled } : {}),
    })
    .eq('id', id);

  return { errorMessage: error ? error.message : null };
}

export async function deleteCloudSource(id: string): Promise<{ errorMessage: string | null }> {
  if (!supabase) {
    return { errorMessage: 'Supabase baglantisi yok.' };
  }

  const { error } = await supabase.from(SUPABASE_TABLE).delete().eq('id', id);
  return { errorMessage: error ? error.message : null };
}

export async function persistCloudSourceOrder(
  nextSources: StreamSource[],
): Promise<{ errorMessage: string | null }> {
  if (!supabase || nextSources.length === 0) {
    return { errorMessage: null };
  }

  const payload = nextSources.map((source, index) => {
    const stored = toStoredSourcePayload(source.name, source.category);
    return {
      id: source.id,
      name: stored.name,
      url: source.url,
      category: stored.category,
      enabled: source.enabled,
      sort_order: index + 1,
    };
  });

  const { error } = await supabase.from(SUPABASE_TABLE).upsert(payload, { onConflict: 'id' });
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

  return { errorMessage: error ? error.message : null };
}

export async function revokeViewerAccess(email: string): Promise<{ errorMessage: string | null }> {
  if (!supabase) {
    return { errorMessage: 'Supabase baglantisi yok.' };
  }

  const normalized = email.trim().toLowerCase();
  const { error } = await supabase.from(SUPABASE_VIEWERS_TABLE).delete().eq('email', normalized);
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
