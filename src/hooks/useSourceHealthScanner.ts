import { Dispatch, SetStateAction, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SourceHealthRecord, SourceHealthStatus, StreamSource } from '../types/stream';
import {
  AUTO_HEALTH_CHECK_INTERVAL_MS,
  getSourceVariantLabel,
  HEALTH_CHECK_SPACING_MS,
  HEALTH_CHECK_TIMEOUT_MS,
  wait,
} from '../utils/streamHelpers';
import { isHuhuPlayUrl, resolveHuhuPlayUrl } from '../utils/huhuHelpers';
import { isSmartTvBrowser } from '../utils/tvEnvironment';

type UseSourceHealthScannerParams = {
  sources: StreamSource[];
  accessibleSources: StreamSource[];
  activeSourceId: string;
  isAdmin: boolean;
  canViewContent: boolean;
};

type UseSourceHealthScannerResult = {
  sourceHealthById: Record<string, SourceHealthRecord>;
  healthSummary: { ok: number; failed: number };
  isHealthScanRunning: boolean;
  autoHealthCheckEnabled: boolean;
  setAutoHealthCheckEnabled: Dispatch<SetStateAction<boolean>>;
  healthScanMessage: string;
  runSourceHealthScan: (origin?: 'auto' | 'manual') => Promise<void>;
};

async function probeSingleUrl(targetUrl: string): Promise<{ ok: boolean; detail: string }> {
  if (isHuhuPlayUrl(targetUrl)) {
    const resolved = await resolveHuhuPlayUrl(targetUrl);
    if (!resolved.ok || !resolved.streamUrl) {
      return { ok: false, detail: resolved.errorMessage ?? 'Huhu linki cozulemedi' };
    }
    if (window.location.protocol === 'https:' && resolved.streamUrl.startsWith('http://')) {
      return { ok: false, detail: 'Huhu sifresiz HTTP sunucu dondurdu' };
    }
    return {
      ok: true,
      detail: `Huhu aktif (${resolved.via === 'chrome-bridge' ? 'Ev IP' : 'Bulut'})`,
    };
  }

  if (window.location.protocol === 'https:' && targetUrl.startsWith('http://')) {
    return { ok: false, detail: 'HTTPS sayfada HTTP kaynak acilmaz' };
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), HEALTH_CHECK_TIMEOUT_MS);

  try {
    const response = await fetch(targetUrl, {
      method: 'HEAD',
      mode: 'no-cors',
      cache: 'no-store',
      signal: controller.signal,
    });

    if (response.type === 'opaque' || response.ok) {
      return {
        ok: true,
        detail:
          response.type === 'opaque'
            ? 'Erisim var (opaque response)'
            : `HTTP ${response.status}`,
      };
    }
    return { ok: false, detail: `HTTP ${response.status}` };
  } catch (error) {
    return {
      ok: false,
      detail: error instanceof Error ? error.message : 'Ag hatasi',
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export function useSourceHealthScanner({
  sources,
  accessibleSources,
  activeSourceId,
  isAdmin,
  canViewContent,
}: UseSourceHealthScannerParams): UseSourceHealthScannerResult {
  const [sourceHealthById, setSourceHealthById] = useState<Record<string, SourceHealthRecord>>({});
  const [isHealthScanRunning, setIsHealthScanRunning] = useState(false);
  const [autoHealthCheckEnabled, setAutoHealthCheckEnabled] = useState<boolean>(() => !isSmartTvBrowser());
  const [healthScanMessage, setHealthScanMessage] = useState('');
  const lastHealthScanAtRef = useRef(0);

  useEffect(() => {
    const sourceIds = new Set(sources.map((source) => source.id));
    setSourceHealthById((prev) => {
      let changed = false;
      const next: Record<string, SourceHealthRecord> = {};
      for (const [id, record] of Object.entries(prev)) {
        if (sourceIds.has(id)) {
          next[id] = record;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [sources]);

  const runSourceHealthScan = useCallback(
    async (origin: 'auto' | 'manual' = 'manual') => {
      if (!isAdmin || !canViewContent || isHealthScanRunning) return;

      const candidates = accessibleSources.filter(
        (source) => source.enabled && source.id !== activeSourceId,
      );
      if (candidates.length === 0) {
        if (origin === 'manual') {
          setHealthScanMessage('Taranacak uygun aktif kaynak bulunamadi.');
        }
        return;
      }

      setIsHealthScanRunning(true);
      if (origin === 'manual') {
        setHealthScanMessage(`Saglik taramasi basladi (${candidates.length} kanal)...`);
      }

      let okCount = 0;
      let failCount = 0;

      for (const source of candidates) {
        const urlList = source.urls && source.urls.length > 0 ? source.urls : [source.url];
        let workingCount = 0;
        const details: string[] = [];

        for (let idx = 0; idx < urlList.length; idx += 1) {
          const probe = await probeSingleUrl(urlList[idx]);
          if (probe.ok) {
            workingCount += 1;
          }
          if (urlList.length > 1) {
            details.push(`${getSourceVariantLabel(idx)}: ${probe.ok ? 'Acik' : probe.detail}`);
          } else {
            details.push(probe.detail);
          }

          if (idx + 1 < urlList.length) {
            await wait(180);
          }
        }

        const status: SourceHealthStatus = workingCount > 0 ? 'ok' : 'failed';
        if (status === 'ok') {
          okCount += 1;
        } else {
          failCount += 1;
        }

        setSourceHealthById((prev) => ({
          ...prev,
          [source.id]: {
            status,
            checkedAt: Date.now(),
            detail: details.join(' | '),
            workingCount,
            totalCount: urlList.length,
          },
        }));

        await wait(HEALTH_CHECK_SPACING_MS);
      }

      lastHealthScanAtRef.current = Date.now();
      setIsHealthScanRunning(false);
      setHealthScanMessage(`Saglik taramasi bitti: ${okCount} calisiyor, ${failCount} sorunlu.`);
    },
    [accessibleSources, activeSourceId, canViewContent, isAdmin, isHealthScanRunning],
  );

  useEffect(() => {
    if (!isAdmin || !canViewContent || !autoHealthCheckEnabled) return;

    const elapsed = Date.now() - lastHealthScanAtRef.current;
    const initialDelay =
      lastHealthScanAtRef.current === 0
        ? 15000
        : Math.max(10000, AUTO_HEALTH_CHECK_INTERVAL_MS - elapsed);

    const kickoffTimer = window.setTimeout(() => {
      void runSourceHealthScan('auto');
    }, initialDelay);

    const intervalId = window.setInterval(() => {
      void runSourceHealthScan('auto');
    }, AUTO_HEALTH_CHECK_INTERVAL_MS);

    return () => {
      window.clearTimeout(kickoffTimer);
      window.clearInterval(intervalId);
    };
  }, [isAdmin, canViewContent, autoHealthCheckEnabled, runSourceHealthScan]);

  const healthSummary = useMemo(() => {
    let ok = 0;
    let failed = 0;
    for (const source of accessibleSources) {
      const status = sourceHealthById[source.id]?.status;
      if (status === 'ok') ok += 1;
      if (status === 'failed') failed += 1;
    }
    return { ok, failed };
  }, [accessibleSources, sourceHealthById]);

  return {
    sourceHealthById,
    healthSummary,
    isHealthScanRunning,
    autoHealthCheckEnabled,
    setAutoHealthCheckEnabled,
    healthScanMessage,
    runSourceHealthScan,
  };
}
