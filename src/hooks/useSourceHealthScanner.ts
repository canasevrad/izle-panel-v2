import { Dispatch, SetStateAction, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SourceHealthRecord, SourceHealthStatus, StreamSource } from '../types/stream';
import {
  isHighFpsValue,
  probeSingleStreamUrlTelemetry,
  snapBroadcastFps,
} from '../utils/fpsProbeHelpers';
import { getSourceVariantLabel, wait } from '../utils/streamHelpers';
import { isSmartTvBrowser } from '../utils/tvEnvironment';

const AUTO_FPS_SCAN_PREF_KEY = 'stream-hub-auto-fps-scan-v2';
const FPS_PRIORITY_SORT_PREF_KEY = 'stream-hub-fps-priority-sort-v2';

// Secili kategorideki kanallari arka planda 3.5 dakikada bir tarar
const AUTO_FPS_SCAN_INTERVAL_MS = 210_000;
// Kategori degistiginde yeni kategorideki olculmemis / bayat (>2 dk) kanallari 4.5 sn sonra tarar
const CATEGORY_WARMUP_DELAY_MS = 4500;
const STALE_CHANNEL_THRESHOLD_MS = 120_000;
const AUTO_SCAN_MAX_CHANNELS_PER_CYCLE = 22;
const CHANNEL_SCAN_SPACING_MS = 1050;
const VARIANT_SCAN_SPACING_MS = 260;

function loadBooleanPref(key: string, fallback: boolean): boolean {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return fallback;
  } catch {
    return fallback;
  }
}

function saveBooleanPref(key: string, value: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, value ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

export type LivePlaybackTelemetryReport = {
  sourceId: string;
  variantIndex: number;
  fps: number | null;
  resolution?: string;
};

type UseSourceHealthScannerParams = {
  sources: StreamSource[];
  accessibleSources: StreamSource[];
  scopedSources: StreamSource[];
  excludedSourceIds: string[];
  canViewContent: boolean;
  pauseBackgroundAutoScan: boolean;
};

type UseSourceHealthScannerResult = {
  sourceHealthById: Record<string, SourceHealthRecord>;
  healthSummary: { ok: number; failed: number; highFps: number; measured: number };
  scanningSourceId: string;
  isHealthScanRunning: boolean;
  autoHealthCheckEnabled: boolean;
  setAutoHealthCheckEnabled: Dispatch<SetStateAction<boolean>>;
  fpsPrioritySortEnabled: boolean;
  setFpsPrioritySortEnabled: Dispatch<SetStateAction<boolean>>;
  healthScanMessage: string;
  runSourceHealthScan: (
    origin?: 'auto' | 'manual',
    scope?: 'category' | 'all',
  ) => Promise<void>;
  reportLivePlaybackTelemetry: (report: LivePlaybackTelemetryReport) => void;
};

export function useSourceHealthScanner({
  sources,
  accessibleSources,
  scopedSources,
  excludedSourceIds,
  canViewContent,
  pauseBackgroundAutoScan,
}: UseSourceHealthScannerParams): UseSourceHealthScannerResult {
  const [sourceHealthById, setSourceHealthById] = useState<Record<string, SourceHealthRecord>>({});
  const [scanningSourceId, setScanningSourceId] = useState('');
  const [isHealthScanRunning, setIsHealthScanRunning] = useState(false);
  const [autoHealthCheckEnabled, setAutoHealthCheckEnabledState] = useState<boolean>(() =>
    loadBooleanPref(AUTO_FPS_SCAN_PREF_KEY, false),
  );
  const [fpsPrioritySortEnabled, setFpsPrioritySortEnabledState] = useState<boolean>(() =>
    loadBooleanPref(FPS_PRIORITY_SORT_PREF_KEY, false),
  );
  const [healthScanMessage, setHealthScanMessage] = useState('');

  const isRunningRef = useRef(false);
  const scanAbortNonceRef = useRef(0);
  const healthMapRef = useRef<Record<string, SourceHealthRecord>>(sourceHealthById);
  healthMapRef.current = sourceHealthById;

  const excludedSetRef = useRef<Set<string>>(new Set(excludedSourceIds));
  excludedSetRef.current = new Set(excludedSourceIds);

  const pauseAutoRef = useRef(pauseBackgroundAutoScan);
  pauseAutoRef.current = pauseBackgroundAutoScan;

  const setAutoHealthCheckEnabled: Dispatch<SetStateAction<boolean>> = useCallback((updater) => {
    setAutoHealthCheckEnabledState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveBooleanPref(AUTO_FPS_SCAN_PREF_KEY, next);
      return next;
    });
  }, []);

  const setFpsPrioritySortEnabled: Dispatch<SetStateAction<boolean>> = useCallback((updater) => {
    setFpsPrioritySortEnabledState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveBooleanPref(FPS_PRIORITY_SORT_PREF_KEY, next);
      return next;
    });
  }, []);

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

  // Izlenen aktif kanalin oynaticidan gelen gercek FPS ve cozunurluk verisini aninda kanal kartina isler
  const reportLivePlaybackTelemetry = useCallback((report: LivePlaybackTelemetryReport) => {
    const snapped = snapBroadcastFps(report.fps);
    if (snapped === null) return;

    setSourceHealthById((prev) => {
      const existing = prev[report.sourceId];
      const prevVarFps = existing?.variantFps?.[report.variantIndex] ?? null;
      const cleanRes =
        report.resolution && report.resolution !== '-' && report.resolution !== 'Web Yayini'
          ? report.resolution
          : existing?.variantResolutions?.[report.variantIndex] ?? '';

      if (
        existing &&
        existing.status === 'ok' &&
        prevVarFps === snapped &&
        (existing.variantResolutions?.[report.variantIndex] ?? '') === cleanRes
      ) {
        return prev;
      }

      const nextVariantFps: Record<number, number | null> = {
        ...(existing?.variantFps ?? {}),
        [report.variantIndex]: snapped,
      };
      const nextVariantRes: Record<number, string> = {
        ...(existing?.variantResolutions ?? {}),
        ...(cleanRes ? { [report.variantIndex]: cleanRes } : {}),
      };

      let bestFps: number | null = null;
      let bestVariantIndex = report.variantIndex;
      for (const [k, v] of Object.entries(nextVariantFps)) {
        const idx = Number(k);
        if (typeof v === 'number' && (bestFps === null || v > bestFps)) {
          bestFps = v;
          bestVariantIndex = idx;
        }
      }

      const bestResolution = nextVariantRes[bestVariantIndex] || cleanRes || existing?.bestResolution || '';

      return {
        ...prev,
        [report.sourceId]: {
          status: 'ok',
          checkedAt: Date.now(),
          detail: [bestFps ? `${bestFps} FPS (Canli)` : 'Canli', bestResolution]
            .filter(Boolean)
            .join(' • '),
          workingCount: Math.max(1, existing?.workingCount ?? 1),
          totalCount: existing?.totalCount ?? 1,
          bestFps,
          bestResolution,
          bestVariantIndex,
          variantFps: nextVariantFps,
          variantResolutions: nextVariantRes,
        },
      };
    });
  }, []);

  const runSourceHealthScan = useCallback(
    async (
      origin: 'auto' | 'manual' = 'manual',
      scope: 'category' | 'all' = 'category',
    ) => {
      if (!canViewContent || isRunningRef.current) return;
      if (origin === 'auto' && pauseAutoRef.current) return;

      const basePool = scope === 'all' ? accessibleSources : scopedSources;
      const now = Date.now();
      const excluded = excludedSetRef.current;

      let candidates = basePool.filter(
        (source) => source.enabled && !excluded.has(source.id),
      );

      if (origin === 'auto') {
        // Otomatik taramada henuz taranmamis veya uzerinden >2 dk gecmis kanallara oncelik ver
        const staleOrUnchecked = candidates.filter((source) => {
          const rec = healthMapRef.current[source.id];
          return !rec || now - rec.checkedAt >= STALE_CHANNEL_THRESHOLD_MS;
        });
        candidates = (staleOrUnchecked.length > 0 ? staleOrUnchecked : candidates).slice(
          0,
          AUTO_SCAN_MAX_CHANNELS_PER_CYCLE,
        );
      }

      if (candidates.length === 0) {
        if (origin === 'manual') {
          setHealthScanMessage('Taranacak bosta aktif kanal yok (acik kanal kesilmemesi icin atlanir).');
        }
        return;
      }

      const myRunNonce = scanAbortNonceRef.current + 1;
      scanAbortNonceRef.current = myRunNonce;
      isRunningRef.current = true;
      setIsHealthScanRunning(true);

      const allowBinaryClientParse = !isSmartTvBrowser();
      if (origin === 'manual') {
        setHealthScanMessage(`FPS ve saglik taramasi basladi (0/${candidates.length})...`);
      }

      let okCount = 0;
      let failCount = 0;
      let highFpsFound = 0;

      try {
        for (let cIdx = 0; cIdx < candidates.length; cIdx += 1) {
          if (scanAbortNonceRef.current !== myRunNonce) break;
          if (origin === 'auto' && pauseAutoRef.current) break;

          const source = candidates[cIdx];
          // Kullanici bu sirada bu kanali actiysa tek-baglanti token'i dusurmemek icin atla
          if (excludedSetRef.current.has(source.id)) {
            continue;
          }

          setScanningSourceId(source.id);

          const urlList = source.urls && source.urls.length > 0 ? source.urls : [source.url];
          const prevRec = healthMapRef.current[source.id];
          const variantFps: Record<number, number | null> = { ...(prevRec?.variantFps ?? {}) };
          const variantResolutions: Record<number, string> = {
            ...(prevRec?.variantResolutions ?? {}),
          };

          let workingCount = 0;
          const details: string[] = [];

          for (let idx = 0; idx < urlList.length; idx += 1) {
            if (scanAbortNonceRef.current !== myRunNonce) break;
            if (excludedSetRef.current.has(source.id)) break;

            const probe = await probeSingleStreamUrlTelemetry(urlList[idx], {
              allowBinaryClientParse,
              bypassCache: origin === 'manual',
            });

            if (probe.ok) {
              workingCount += 1;
              variantFps[idx] = probe.fps;
              if (probe.resolution) {
                variantResolutions[idx] = probe.resolution;
              }
            } else {
              variantFps[idx] = null;
            }

            if (urlList.length > 1) {
              details.push(
                `${getSourceVariantLabel(idx)}: ${probe.ok ? probe.detail || 'Acik' : probe.detail}`,
              );
            } else {
              details.push(probe.detail);
            }

            // Otomatik arka plan taramasinda Ana Yayin zaten 50+ FPS ciktiysa yedekleri yormadan sonraki kanala gec
            if (origin === 'auto' && idx === 0 && probe.ok && isHighFpsValue(probe.fps)) {
              break;
            }

            if (idx + 1 < urlList.length) {
              await wait(VARIANT_SCAN_SPACING_MS);
            }
          }

          if (excludedSetRef.current.has(source.id)) {
            continue;
          }

          let bestFps: number | null = null;
          let bestVariantIndex = 0;

          for (let idx = 0; idx < urlList.length; idx += 1) {
            const vFps = variantFps[idx];
            if (typeof vFps === 'number') {
              if (bestFps === null || vFps > bestFps) {
                bestFps = vFps;
                bestVariantIndex = idx;
              }
            }
          }

          const status: SourceHealthStatus = workingCount > 0 ? 'ok' : 'failed';
          if (status === 'ok') {
            okCount += 1;
          } else {
            failCount += 1;
          }
          if (isHighFpsValue(bestFps)) {
            highFpsFound += 1;
          }

          const bestResolution = variantResolutions[bestVariantIndex] || '';

          setSourceHealthById((prev) => ({
            ...prev,
            [source.id]: {
              status,
              checkedAt: Date.now(),
              detail: details.join(' | '),
              workingCount,
              totalCount: urlList.length,
              bestFps,
              bestResolution,
              bestVariantIndex,
              variantFps,
              variantResolutions,
            },
          }));

          if (origin === 'manual') {
            setHealthScanMessage(
              `Taranan: ${cIdx + 1}/${candidates.length} • ${highFpsFound} adet 50+ FPS`,
            );
          }

          if (cIdx + 1 < candidates.length) {
            await wait(CHANNEL_SCAN_SPACING_MS);
          }
        }
      } finally {
        if (scanAbortNonceRef.current === myRunNonce) {
          setScanningSourceId('');
          isRunningRef.current = false;
          setIsHealthScanRunning(false);
          if (origin === 'manual') {
            setHealthScanMessage(
              `Tarama tamamlandi: ${highFpsFound} kanal 50+ FPS • ${okCount} aktif, ${failCount} hata.`,
            );
          }
        }
      }
    },
    [accessibleSources, canViewContent, scopedSources],
  );

  // Kategori acildiginda / degistiginde hafif baslangic FPS taramasi + 3.5 dakikada bir otomatik tazeleme
  const scopedSignature = useMemo(
    () => scopedSources.filter((s) => s.enabled).map((s) => s.id).join(','),
    [scopedSources],
  );

  useEffect(() => {
    if (!canViewContent || !autoHealthCheckEnabled || pauseBackgroundAutoScan || !scopedSignature) {
      return;
    }

    const warmupTimer = window.setTimeout(() => {
      void runSourceHealthScan('auto', 'category');
    }, CATEGORY_WARMUP_DELAY_MS);

    const intervalId = window.setInterval(() => {
      void runSourceHealthScan('auto', 'category');
    }, AUTO_FPS_SCAN_INTERVAL_MS);

    return () => {
      window.clearTimeout(warmupTimer);
      window.clearInterval(intervalId);
    };
  }, [
    autoHealthCheckEnabled,
    canViewContent,
    pauseBackgroundAutoScan,
    runSourceHealthScan,
    scopedSignature,
  ]);

  const healthSummary = useMemo(() => {
    let ok = 0;
    let failed = 0;
    let highFps = 0;
    let measured = 0;

    for (const source of scopedSources) {
      if (!source.enabled) continue;
      const rec = sourceHealthById[source.id];
      if (!rec) continue;
      if (rec.status === 'ok') ok += 1;
      if (rec.status === 'failed') failed += 1;
      if (typeof rec.bestFps === 'number') {
        measured += 1;
        if (isHighFpsValue(rec.bestFps)) {
          highFps += 1;
        }
      }
    }

    return { ok, failed, highFps, measured };
  }, [scopedSources, sourceHealthById]);

  return {
    sourceHealthById,
    healthSummary,
    scanningSourceId,
    isHealthScanRunning,
    autoHealthCheckEnabled,
    setAutoHealthCheckEnabled,
    fpsPrioritySortEnabled,
    setFpsPrioritySortEnabled,
    healthScanMessage,
    runSourceHealthScan,
    reportLivePlaybackTelemetry,
  };
}
