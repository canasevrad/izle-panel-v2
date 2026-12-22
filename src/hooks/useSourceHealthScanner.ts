import { Dispatch, SetStateAction, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  QualitySortMode,
  SourceHealthRecord,
  SourceHealthStatus,
  StreamSource,
} from '../types/stream';
import {
  isHighFpsValue,
  parseResolutionMetrics,
  probeSingleStreamUrlTelemetry,
  snapBroadcastFps,
  type SingleUrlProbeResult,
} from '../utils/fpsProbeHelpers';
import { parseAnyHuhuTarget } from '../utils/huhuHelpers';
import { getSourceVariantLabel, wait } from '../utils/streamHelpers';
import { isSmartTvBrowser } from '../utils/tvEnvironment';

const AUTO_FPS_SCAN_PREF_KEY = 'stream-hub-auto-fps-scan-v2';
const QUALITY_SORT_MODE_PREF_KEY = 'stream-hub-quality-sort-mode-v1';

const AUTO_FPS_SCAN_INTERVAL_MS = 210_000;
const CATEGORY_WARMUP_DELAY_MS = 4500;
const STALE_CHANNEL_THRESHOLD_MS = 120_000;
const AUTO_SCAN_MAX_CHANNELS_PER_CYCLE = 22;
const CHANNEL_SCAN_SPACING_MS = 900;
const VARIANT_SCAN_SPACING_MS = 220;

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

function loadQualitySortModePref(): QualitySortMode {
  if (typeof window === 'undefined') return 'off';
  try {
    const raw = localStorage.getItem(QUALITY_SORT_MODE_PREF_KEY);
    if (raw === 'fps_first' || raw === 'resolution_first' || raw === 'off') {
      return raw;
    }
    return 'off';
  } catch {
    return 'off';
  }
}

function saveQualitySortModePref(mode: QualitySortMode): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(QUALITY_SORT_MODE_PREF_KEY, mode);
  } catch {
    // Ignore storage errors
  }
}

function computeBestVariantsFromMaps(
  variantCount: number,
  variantFps: Record<number, number | null>,
  variantResolutions: Record<number, string>,
): {
  bestFps: number | null;
  bestResolution: string;
  bestVariantIndex: number;
  bestResVariantIndex: number;
} {
  let bestFps: number | null = null;
  let bestResolution = '';
  let bestResolutionPixels = 0;

  let bestFpsFirstIdx = 0;
  let bestFpsFirstScore = -1;

  let bestResFirstIdx = 0;
  let bestResFirstScore = -1;

  for (let idx = 0; idx < variantCount; idx += 1) {
    const fps = variantFps[idx] ?? null;
    const resStr = variantResolutions[idx] ?? '';
    const resMetrics = parseResolutionMetrics(resStr);

    if (typeof fps === 'number' && (bestFps === null || fps > bestFps)) {
      bestFps = fps;
    }
    if (resMetrics.pixels > bestResolutionPixels) {
      bestResolutionPixels = resMetrics.pixels;
      bestResolution = resStr;
    }

    if (fps === null && !resMetrics.pixels) {
      continue;
    }

    const highFpsBonus = isHighFpsValue(fps) ? 1_000_000_000 + (fps ?? 50) * 1_000_000 : 0;
    const fpsFirstScore =
      highFpsBonus +
      resMetrics.tierRank * 100_000 +
      Math.floor(resMetrics.pixels / 100) +
      (fps ?? 0);
    if (fpsFirstScore > bestFpsFirstScore) {
      bestFpsFirstScore = fpsFirstScore;
      bestFpsFirstIdx = idx;
    }

    const resFirstScore =
      resMetrics.tierRank * 100_000_000 + resMetrics.pixels * 10 + (fps ?? 0);
    if (resFirstScore > bestResFirstScore) {
      bestResFirstScore = resFirstScore;
      bestResFirstIdx = idx;
    }
  }

  return {
    bestFps,
    bestResolution: bestResolution || variantResolutions[bestFpsFirstIdx] || '',
    bestVariantIndex: bestFpsFirstIdx,
    bestResVariantIndex: bestResFirstIdx,
  };
}

export type LivePlaybackTelemetryReport = {
  sourceId: string;
  variantIndex: number;
  fps: number | null;
  resolution?: string;
};

export type SourceQualityHealthSummary = {
  ok: number;
  failed: number;
  highFps: number;
  uhdCount: number;
  fhd1080Count: number;
  hd720Count: number;
  sdCount: number;
  measured: number;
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
  healthSummary: SourceQualityHealthSummary;
  scanningSourceId: string;
  isHealthScanRunning: boolean;
  autoHealthCheckEnabled: boolean;
  setAutoHealthCheckEnabled: Dispatch<SetStateAction<boolean>>;
  qualitySortMode: QualitySortMode;
  setQualitySortMode: Dispatch<SetStateAction<QualitySortMode>>;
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
  const [qualitySortMode, setQualitySortModeState] = useState<QualitySortMode>(() =>
    loadQualitySortModePref(),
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

  const setQualitySortMode: Dispatch<SetStateAction<QualitySortMode>> = useCallback((updater) => {
    setQualitySortModeState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveQualitySortModePref(next);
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

  const reportLivePlaybackTelemetry = useCallback((report: LivePlaybackTelemetryReport) => {
    const snapped = snapBroadcastFps(report.fps);
    const hasValidRes =
      Boolean(report.resolution) &&
      report.resolution !== '-' &&
      report.resolution !== 'Web Yayini' &&
      parseResolutionMetrics(report.resolution).pixels > 0;

    if (snapped === null && !hasValidRes) return;

    setSourceHealthById((prev) => {
      const existing = prev[report.sourceId];
      const prevVarFps = existing?.variantFps?.[report.variantIndex] ?? null;
      const nextVarFpsValue = snapped !== null ? snapped : prevVarFps;
      const cleanRes = hasValidRes
        ? report.resolution!
        : existing?.variantResolutions?.[report.variantIndex] ?? '';

      if (
        existing &&
        existing.status === 'ok' &&
        prevVarFps === nextVarFpsValue &&
        (existing.variantResolutions?.[report.variantIndex] ?? '') === cleanRes
      ) {
        return prev;
      }

      const nextVariantFps: Record<number, number | null> = {
        ...(existing?.variantFps ?? {}),
        ...(nextVarFpsValue !== null ? { [report.variantIndex]: nextVarFpsValue } : {}),
      };
      const nextVariantRes: Record<number, string> = {
        ...(existing?.variantResolutions ?? {}),
        ...(cleanRes ? { [report.variantIndex]: cleanRes } : {}),
      };

      const maxIdx = Math.max(
        existing?.totalCount ?? 1,
        report.variantIndex + 1,
        ...Object.keys(nextVariantFps).map((k) => Number(k) + 1),
        ...Object.keys(nextVariantRes).map((k) => Number(k) + 1),
      );

      const best = computeBestVariantsFromMaps(maxIdx, nextVariantFps, nextVariantRes);
      const resShort = parseResolutionMetrics(best.bestResolution).shortLabel;

      return {
        ...prev,
        [report.sourceId]: {
          status: 'ok',
          checkedAt: Date.now(),
          detail: [
            resShort ? `${resShort} (${best.bestResolution})` : '',
            best.bestFps ? `${best.bestFps} FPS (Canli)` : 'Canli',
          ]
            .filter(Boolean)
            .join(' • '),
          workingCount: Math.max(1, existing?.workingCount ?? 1),
          totalCount: maxIdx,
          bestFps: best.bestFps,
          bestResolution: best.bestResolution,
          bestVariantIndex: best.bestVariantIndex,
          bestResVariantIndex: best.bestResVariantIndex,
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
        setHealthScanMessage(`Cozunurluk ve FPS taramasi basladi (0/${candidates.length})...`);
      }

      let okCount = 0;
      let failCount = 0;
      let highFpsFound = 0;
      let fhdOrAboveFound = 0;
      let hd720Found = 0;

      try {
        for (let cIdx = 0; cIdx < candidates.length; cIdx += 1) {
          if (scanAbortNonceRef.current !== myRunNonce) break;
          if (origin === 'auto' && pauseAutoRef.current) break;

          const source = candidates[cIdx];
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

          const probedHuhuIdentityCache = new Map<string, SingleUrlProbeResult>();

          let workingCount = 0;
          const details: string[] = [];

          for (let idx = 0; idx < urlList.length; idx += 1) {
            if (scanAbortNonceRef.current !== myRunNonce) break;
            if (excludedSetRef.current.has(source.id)) break;

            const currentUrl = urlList[idx];
            const huhuTarget = parseAnyHuhuTarget(currentUrl);
            const huhuIdentityKey = huhuTarget
              ? `${huhuTarget.baseDomain}:${huhuTarget.channelId}`
              : '';

            let probe: SingleUrlProbeResult;
            const cachedSameChannel = huhuIdentityKey
              ? probedHuhuIdentityCache.get(huhuIdentityKey)
              : undefined;

            if (cachedSameChannel && cachedSameChannel.ok) {
              probe = cachedSameChannel;
            } else {
              probe = await probeSingleStreamUrlTelemetry(currentUrl, {
                allowBinaryClientParse,
                bypassCache: origin === 'manual',
              });
              if (huhuIdentityKey && probe.ok && (probe.fps !== null || Boolean(probe.resolution))) {
                probedHuhuIdentityCache.set(huhuIdentityKey, probe);
              }
            }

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

            if (
              origin === 'auto' &&
              idx === 0 &&
              probe.ok &&
              isHighFpsValue(probe.fps) &&
              parseResolutionMetrics(probe.resolution).tierRank >= 3
            ) {
              break;
            }

            if (!cachedSameChannel && idx + 1 < urlList.length) {
              await wait(VARIANT_SCAN_SPACING_MS);
            }
          }

          if (excludedSetRef.current.has(source.id)) {
            continue;
          }

          const best = computeBestVariantsFromMaps(
            urlList.length,
            variantFps,
            variantResolutions,
          );

          const status: SourceHealthStatus = workingCount > 0 ? 'ok' : 'failed';
          if (status === 'ok') {
            okCount += 1;
          } else {
            failCount += 1;
          }
          if (isHighFpsValue(best.bestFps)) {
            highFpsFound += 1;
          }
          const bestResBucket = parseResolutionMetrics(best.bestResolution).bucket;
          if (bestResBucket === 'uhd' || bestResBucket === '1080p') {
            fhdOrAboveFound += 1;
          } else if (bestResBucket === '720p') {
            hd720Found += 1;
          }

          setSourceHealthById((prev) => ({
            ...prev,
            [source.id]: {
              status,
              checkedAt: Date.now(),
              detail: details.join(' | '),
              workingCount,
              totalCount: urlList.length,
              bestFps: best.bestFps,
              bestResolution: best.bestResolution,
              bestVariantIndex: best.bestVariantIndex,
              bestResVariantIndex: best.bestResVariantIndex,
              variantFps,
              variantResolutions,
            },
          }));

          if (origin === 'manual') {
            setHealthScanMessage(
              `Taranan: ${cIdx + 1}/${candidates.length} • 1080p+: ${fhdOrAboveFound} • 720p: ${hd720Found} • 50+ FPS: ${highFpsFound}`,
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
              `Tarama bitti: ${fhdOrAboveFound} kanal 1080p+ • ${hd720Found} kanal 720p • ${highFpsFound} kanal 50+ FPS (${okCount} aktif, ${failCount} hata).`,
            );
          }
        }
      }
    },
    [accessibleSources, canViewContent, scopedSources],
  );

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

  const healthSummary = useMemo<SourceQualityHealthSummary>(() => {
    let ok = 0;
    let failed = 0;
    let highFps = 0;
    let uhdCount = 0;
    let fhd1080Count = 0;
    let hd720Count = 0;
    let sdCount = 0;
    let measured = 0;

    for (const source of scopedSources) {
      if (!source.enabled) continue;
      const rec = sourceHealthById[source.id];
      if (!rec) continue;
      if (rec.status === 'ok') ok += 1;
      if (rec.status === 'failed') failed += 1;

      const hasFps = typeof rec.bestFps === 'number';
      const resInfo = parseResolutionMetrics(rec.bestResolution);
      const hasRes = resInfo.bucket !== 'unknown';

      if (hasFps || hasRes) {
        measured += 1;
      }
      if (hasFps && isHighFpsValue(rec.bestFps)) {
        highFps += 1;
      }
      if (resInfo.bucket === 'uhd') uhdCount += 1;
      else if (resInfo.bucket === '1080p') fhd1080Count += 1;
      else if (resInfo.bucket === '720p') hd720Count += 1;
      else if (resInfo.bucket === 'sd') sdCount += 1;
    }

    return {
      ok,
      failed,
      highFps,
      uhdCount,
      fhd1080Count,
      hd720Count,
      sdCount,
      measured,
    };
  }, [scopedSources, sourceHealthById]);

  return {
    sourceHealthById,
    healthSummary,
    scanningSourceId,
    isHealthScanRunning,
    autoHealthCheckEnabled,
    setAutoHealthCheckEnabled,
    qualitySortMode,
    setQualitySortMode,
    healthScanMessage,
    runSourceHealthScan,
    reportLivePlaybackTelemetry,
  };
}
