import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchCloudSources,
  subscribeToCloudRealtimeSync,
  type FetchCloudSourcesResult,
  type RealtimeConnectionState,
  type RealtimeSyncKind,
} from '../lib/supabase';
import type { StorageMode, StreamSource } from '../types/stream';

export function areSourceListsEqual(a: StreamSource[], b: StreamSource[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (
      left.id !== right.id ||
      left.name !== right.name ||
      left.url !== right.url ||
      left.category !== right.category ||
      left.enabled !== right.enabled
    ) {
      return false;
    }
    const leftUrls = left.urls && left.urls.length > 0 ? left.urls : [left.url];
    const rightUrls = right.urls && right.urls.length > 0 ? right.urls : [right.url];
    if (leftUrls.length !== rightUrls.length) return false;
    for (let j = 0; j < leftUrls.length; j += 1) {
      if (leftUrls[j] !== rightUrls[j]) return false;
    }
  }
  return true;
}

export function describeSourceDiff(prev: StreamSource[], next: StreamSource[]): string {
  const diffCount = next.length - prev.length;
  if (diffCount > 0) {
    return diffCount === 1
      ? 'Canli senkron: 1 yeni kanal eklendi.'
      : `Canli senkron: ${diffCount} yeni kanal eklendi.`;
  }
  if (diffCount < 0) {
    return 'Canli senkron: Kanal listesi guncellendi.';
  }

  const sameOrder = prev.every((item, idx) => item.id === next[idx]?.id);
  if (!sameOrder) {
    return 'Canli senkron: Kanal siralamasi guncellendi.';
  }

  for (let i = 0; i < next.length; i += 1) {
    const before = prev[i];
    const after = next[i];
    const beforeUrls = before.urls?.length ? before.urls : [before.url];
    const afterUrls = after.urls?.length ? after.urls : [after.url];
    if (afterUrls.length > beforeUrls.length) {
      return `Canli senkron: "${after.name}" kanalina yedek link eklendi.`;
    }
    if (beforeUrls.join('\n') !== afterUrls.join('\n')) {
      return `Canli senkron: "${after.name}" yayin linki guncellendi.`;
    }
  }

  return 'Canli senkron: Kanal bilgileri guncellendi.';
}

type UseRealtimeSourcesSyncParams = {
  storageMode: StorageMode;
  authUserEmail: string;
  isAdmin: boolean;
  onApplyCloudSync: (result: FetchCloudSourcesResult, kind: RealtimeSyncKind) => string | null;
  onSyncViewersForAdmin: () => Promise<void>;
};

type UseRealtimeSourcesSyncResult = {
  realtimeStatus: RealtimeConnectionState;
  syncBanner: string;
};

const DEBOUNCE_SYNC_MS = 260;
const FALLBACK_POLL_DISCONNECTED_MS = 35_000;
const FALLBACK_POLL_CONNECTED_MS = 90_000;

export function useRealtimeSourcesSync({
  storageMode,
  authUserEmail,
  isAdmin,
  onApplyCloudSync,
  onSyncViewersForAdmin,
}: UseRealtimeSourcesSyncParams): UseRealtimeSourcesSyncResult {
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeConnectionState>('disconnected');
  const [syncBanner, setSyncBanner] = useState('');

  const onApplyRef = useRef(onApplyCloudSync);
  const onSyncViewersRef = useRef(onSyncViewersForAdmin);
  const isAdminRef = useRef(isAdmin);

  onApplyRef.current = onApplyCloudSync;
  onSyncViewersRef.current = onSyncViewersForAdmin;
  isAdminRef.current = isAdmin;

  const isFetchingRef = useRef(false);
  const pendingKindRef = useRef<RealtimeSyncKind | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const lastSyncAtRef = useRef(0);

  const showSyncBanner = useCallback((message: string) => {
    if (!message) return;
    if (bannerTimerRef.current !== null) {
      window.clearTimeout(bannerTimerRef.current);
    }
    setSyncBanner(message);
    bannerTimerRef.current = window.setTimeout(() => {
      setSyncBanner('');
      bannerTimerRef.current = null;
    }, 4000);
  }, []);

  const executeCloudSync = useCallback(
    async (kind: RealtimeSyncKind) => {
      if (isFetchingRef.current) {
        pendingKindRef.current = kind === 'viewers' ? 'viewers' : pendingKindRef.current ?? kind;
        return;
      }

      isFetchingRef.current = true;
      try {
        const result = await fetchCloudSources();
        lastSyncAtRef.current = Date.now();
        const notice = onApplyRef.current(result, kind);
        if (notice) {
          showSyncBanner(notice);
        }

        if (kind === 'viewers' && isAdminRef.current) {
          await onSyncViewersRef.current();
        }
      } finally {
        isFetchingRef.current = false;
        if (pendingKindRef.current !== null) {
          const nextKind = pendingKindRef.current;
          pendingKindRef.current = null;
          void executeCloudSync(nextKind);
        }
      }
    },
    [showSyncBanner],
  );

  const scheduleSync = useCallback(
    (kind: RealtimeSyncKind) => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void executeCloudSync(kind);
      }, DEBOUNCE_SYNC_MS);
    },
    [executeCloudSync],
  );

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (storageMode !== 'cloud' || !authUserEmail) {
      setRealtimeStatus('disconnected');
      return;
    }

    const unsubscribe = subscribeToCloudRealtimeSync({
      onRemoteChange: (kind) => {
        scheduleSync(kind);
      },
      onStatusChange: (status) => {
        setRealtimeStatus(status);
      },
    });

    const handleVisibilityOrOnline = () => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - lastSyncAtRef.current < 8000) return;
      scheduleSync('sources');
    };

    document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    window.addEventListener('online', handleVisibilityOrOnline);

    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      window.removeEventListener('online', handleVisibilityOrOnline);
    };
  }, [storageMode, authUserEmail, scheduleSync]);

  // Sekme uyku modundan ciktiginda veya ag gecici koptugunda sessiz emniyet senkronu
  useEffect(() => {
    if (storageMode !== 'cloud' || !authUserEmail) return;

    const intervalMs =
      realtimeStatus === 'connected' ? FALLBACK_POLL_CONNECTED_MS : FALLBACK_POLL_DISCONNECTED_MS;

    const timerId = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void executeCloudSync('sources');
    }, intervalMs);

    return () => {
      window.clearInterval(timerId);
    };
  }, [storageMode, authUserEmail, realtimeStatus, executeCloudSync]);

  return {
    realtimeStatus,
    syncBanner,
  };
}
