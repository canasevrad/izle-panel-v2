import {
  canUseStreamTunnelNow,
  getActiveLocalStreamEngineOrigin,
  isQuotaShieldAdminUnlocked,
} from './localStreamEngine';
import {
  getHuhuWorkerBaseUrl,
  isHuhuPlayUrl,
  parseVercelTunnelHuhuUrl,
  parseWorkerBackedHuhuUrl,
  registerStreamHostWithChromeBridge,
  resolveHuhuPlayUrl,
} from './huhuHelpers';
import {
  detectAutoPlaybackMode,
  getPlayerModeOverride,
  HEALTH_CHECK_TIMEOUT_MS,
} from './streamHelpers';

const CLIENT_PROBE_MAX_TS_BYTES = 384 * 1024;
const CLIENT_TARGET_PTS_SAMPLES = 20;

export type SingleUrlProbeResult = {
  ok: boolean;
  isIframe: boolean;
  fps: number | null;
  resolution: string;
  detail: string;
};

export type ResolutionBucket = 'uhd' | '1080p' | '720p' | 'sd' | 'unknown';

export type ResolutionMetrics = {
  width: number;
  height: number;
  pixels: number;
  shortLabel: string;
  bucket: ResolutionBucket;
  tierRank: number;
};

export function parseResolutionMetrics(rawResolution?: string | null): ResolutionMetrics {
  const clean = typeof rawResolution === 'string' ? rawResolution.trim() : '';
  const match = clean.match(/^(\d{2,5})x(\d{2,5})$/i);
  if (!match) {
    return { width: 0, height: 0, pixels: 0, shortLabel: '', bucket: 'unknown', tierRank: 0 };
  }

  const width = Number.parseInt(match[1], 10);
  const height = Number.parseInt(match[2], 10);
  if (!width || !height) {
    return { width: 0, height: 0, pixels: 0, shortLabel: '', bucket: 'unknown', tierRank: 0 };
  }

  const minDim = Math.min(width, height);
  const maxDim = Math.max(width, height);
  const pixels = width * height;

  if (minDim >= 2000 || maxDim >= 3800) {
    return { width, height, pixels, shortLabel: '4K', bucket: 'uhd', tierRank: 5 };
  }
  if (minDim >= 1400 || maxDim >= 2500) {
    return { width, height, pixels, shortLabel: '2K', bucket: 'uhd', tierRank: 4 };
  }
  if (minDim >= 1000 || maxDim >= 1900) {
    return { width, height, pixels, shortLabel: '1080p', bucket: '1080p', tierRank: 3 };
  }
  if (minDim >= 700 || maxDim >= 1260) {
    return { width, height, pixels, shortLabel: '720p', bucket: '720p', tierRank: 2 };
  }

  return { width, height, pixels, shortLabel: `${minDim}p`, bucket: 'sd', tierRank: 1 };
}

function buildProbeDetailText(fps: number | null, resolution: string, fallback = 'Aktif'): string {
  const resInfo = parseResolutionMetrics(resolution);
  const resText = resInfo.shortLabel ? `${resInfo.shortLabel} (${resolution})` : resolution;
  const parts = [fps !== null ? `${fps} FPS` : '', resText].filter(Boolean);
  return parts.join(' • ') || fallback;
}

export function snapBroadcastFps(rawFps: number | null | undefined): number | null {
  if (typeof rawFps !== 'number' || !Number.isFinite(rawFps) || rawFps < 10 || rawFps > 125) {
    return null;
  }
  if (rawFps >= 58.3 && rawFps <= 61.7) return 60;
  if (rawFps >= 48.2 && rawFps <= 51.8) return 50;
  if (rawFps >= 29.0 && rawFps <= 31.0) return 30;
  if (rawFps >= 24.4 && rawFps <= 25.8) return 25;
  if (rawFps >= 23.3 && rawFps < 24.4) return 24;
  return Math.round(rawFps);
}

export function isHighFpsValue(fps: number | null | undefined): boolean {
  return typeof fps === 'number' && Number.isFinite(fps) && fps >= 45;
}

export function extractMpegTsFpsFromBytes(buf: Uint8Array): {
  fps: number | null;
  sampleCount: number;
} {
  const n = buf.length;
  if (n < 564) {
    return { fps: null, sampleCount: 0 };
  }

  let start = -1;
  const maxScanOffset = Math.min(n - 376, 752);
  for (let i = 0; i < maxScanOffset; i += 1) {
    if (buf[i] === 0x47 && buf[i + 188] === 0x47 && buf[i + 376] === 0x47) {
      start = i;
      break;
    }
  }

  if (start < 0) {
    return { fps: null, sampleCount: 0 };
  }

  const ptsByPid = new Map<number, number[]>();
  let maxSamplesForAnyPid = 0;

  for (let pos = start; pos + 188 <= n; ) {
    if (buf[pos] !== 0x47) {
      pos += 1;
      continue;
    }

    if ((buf[pos + 1] & 0x40) !== 0) {
      const pid = ((buf[pos + 1] & 0x1f) << 8) | buf[pos + 2];
      const afc = (buf[pos + 3] >> 4) & 0x03;
      let pay = -1;
      if (afc === 1) {
        pay = pos + 4;
      } else if (afc === 3) {
        pay = pos + 5 + buf[pos + 4];
      }

      if (pay >= 0 && pay + 14 <= pos + 188) {
        if (buf[pay] === 0x00 && buf[pay + 1] === 0x00 && buf[pay + 2] === 0x01) {
          const streamId = buf[pay + 3];
          if ((streamId & 0xf0) === 0xe0) {
            const ptsDtsFlags = (buf[pay + 7] >> 6) & 0x03;
            if ((ptsDtsFlags & 0x02) !== 0) {
              const b0 = buf[pay + 9];
              const b1 = buf[pay + 10];
              const b2 = buf[pay + 11];
              const b3 = buf[pay + 12];
              const b4 = buf[pay + 13];
              const pts =
                ((b0 >> 1) & 0x07) * 1073741824 +
                b1 * 4194304 +
                ((b2 >> 1) & 0x7f) * 32768 +
                b3 * 128 +
                ((b4 >> 1) & 0x7f);

              let arr = ptsByPid.get(pid);
              if (!arr) {
                arr = [];
                ptsByPid.set(pid, arr);
              }
              arr.push(pts);
              if (arr.length > maxSamplesForAnyPid) {
                maxSamplesForAnyPid = arr.length;
              }
            }
          }
        }
      }
    }

    pos += 188;
  }

  let bestPts: number[] | null = null;
  for (const arr of ptsByPid.values()) {
    if (!bestPts || arr.length > bestPts.length) {
      bestPts = arr;
    }
  }

  if (!bestPts || bestPts.length < 5) {
    return { fps: null, sampleCount: maxSamplesForAnyPid };
  }

  const WRAP_33 = 8589934592;
  const HALF_33 = 4294967296;
  const refPts = bestPts[0];
  const uniqueSet = new Set<number>();

  for (let i = 0; i < bestPts.length; i += 1) {
    const p = bestPts[i];
    const diff = p - refPts;
    if (diff > HALF_33) {
      uniqueSet.add(p - WRAP_33);
    } else if (diff < -HALF_33) {
      uniqueSet.add(p + WRAP_33);
    } else {
      uniqueSet.add(p);
    }
  }

  const sortedPts = Array.from(uniqueSet).sort((a, b) => a - b);
  const deltas: number[] = [];
  for (let i = 1; i < sortedPts.length; i += 1) {
    const d = sortedPts[i] - sortedPts[i - 1];
    if (d >= 720 && d <= 9000) {
      deltas.push(d);
    }
  }

  if (deltas.length < 3) {
    return { fps: null, sampleCount: maxSamplesForAnyPid };
  }

  deltas.sort((a, b) => a - b);
  const medianDelta = deltas[Math.floor(deltas.length / 2)];
  return {
    fps: snapBroadcastFps(90000 / medianDelta),
    sampleCount: maxSamplesForAnyPid,
  };
}

async function readClientBodySliceForFps(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<number | null> {
  if (!body || typeof body.getReader !== 'function') {
    return null;
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let detectedFps: number | null = null;
  let lastCheckAt = 0;

  const mergeChunks = (len: number): Uint8Array => {
    const merged = new Uint8Array(len);
    let offset = 0;
    for (let i = 0; i < chunks.length; i += 1) {
      const c = chunks[i];
      const take = Math.min(c.length, len - offset);
      if (take <= 0) break;
      merged.set(c.subarray(0, take), offset);
      offset += take;
    }
    return merged;
  };

  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      total += value.byteLength;

      if (total >= 172 * 1024 && total - lastCheckAt >= 90 * 1024) {
        lastCheckAt = total;
        const partial = mergeChunks(Math.min(total, maxBytes));
        const check = extractMpegTsFpsFromBytes(partial);
        if (check.fps !== null && check.sampleCount >= CLIENT_TARGET_PTS_SAMPLES) {
          detectedFps = check.fps;
          break;
        }
      }
    }
  } catch {
    // Partial buffer will still be evaluated below
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Ignore cancel errors
    }
  }

  if (detectedFps !== null) return detectedFps;
  if (total < 564) return null;

  const finalBuf = mergeChunks(Math.min(total, maxBytes));
  return extractMpegTsFpsFromBytes(finalBuf).fps;
}

function parseMasterVariantFromText(
  playlistText: string,
  baseUrl: string,
): { url: string; resolution: string; declaredFps: number | null } | null {
  const lines = playlistText.split(/\r?\n/);
  const variants: Array<{
    url: string;
    width: number;
    height: number;
    resolution: string;
    bandwidth: number;
    declaredFps: number | null;
  }> = [];

  let pending: {
    width: number;
    height: number;
    resolution: string;
    bandwidth: number;
    declaredFps: number | null;
  } | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;

    if (trimmed.startsWith('#EXT-X-STREAM-INF:')) {
      const attrs = trimmed.slice('#EXT-X-STREAM-INF:'.length);
      const bwMatch = attrs.match(/BANDWIDTH=(\d+)/i);
      const resMatch = attrs.match(/RESOLUTION=(\d+)x(\d+)/i);
      const fpsMatch = attrs.match(/FRAME-RATE=([\d.]+)/i);

      const width = resMatch ? Number.parseInt(resMatch[1], 10) : 0;
      const height = resMatch ? Number.parseInt(resMatch[2], 10) : 0;
      const bandwidth = bwMatch ? Number.parseInt(bwMatch[1], 10) : 0;
      const declaredFps = fpsMatch ? snapBroadcastFps(Number.parseFloat(fpsMatch[1])) : null;

      pending = {
        width,
        height,
        resolution: width > 0 && height > 0 ? `${width}x${height}` : '',
        bandwidth,
        declaredFps,
      };
      continue;
    }

    if (trimmed.startsWith('#')) continue;

    if (pending) {
      try {
        variants.push({
          ...pending,
          url: new URL(trimmed, baseUrl).href,
        });
      } catch {
        // Ignore invalid variant URL
      }
      pending = null;
    }
  }

  if (variants.length === 0) return null;

  variants.sort((a, b) => {
    const fpsA = a.declaredFps ?? 0;
    const fpsB = b.declaredFps ?? 0;
    if (fpsB !== fpsA && (fpsB >= 45 || fpsA >= 45)) return fpsB - fpsA;
    if (b.height !== a.height) return b.height - a.height;
    return b.bandwidth - a.bandwidth;
  });

  const best = variants[0];
  return {
    url: best.url,
    resolution: best.resolution,
    declaredFps: best.declaredFps,
  };
}

function pickSegmentFromMediaM3u8(
  playlistText: string,
  baseUrl: string,
): { segmentUrl: string; isEncrypted: boolean } {
  const lines = playlistText.split(/\r?\n/);
  let isEncrypted = false;
  const segments: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('#EXT-X-KEY:')) {
      if (!/METHOD=NONE/i.test(trimmed)) {
        isEncrypted = true;
      }
      continue;
    }
    if (trimmed.startsWith('#')) continue;
    try {
      segments.push(new URL(trimmed, baseUrl).href);
    } catch {
      // Ignore invalid segment URI
    }
  }

  if (segments.length === 0) {
    return { segmentUrl: '', isEncrypted };
  }

  const segmentUrl =
    segments.length >= 2 ? segments[segments.length - 2] : segments[segments.length - 1];
  return { segmentUrl, isEncrypted };
}

async function probeViaWorkerEndpoint(
  workerOrigin: string,
  targetUrl: string,
  bypassCache: boolean,
): Promise<{ handled: boolean; result: SingleUrlProbeResult }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7000);

  try {
    const endpoint = `${workerOrigin}/probe?url=${encodeURIComponent(targetUrl)}${
      bypassCache ? '&fresh=1' : ''
    }`;
    const res = await fetch(endpoint, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });

    if (res.status === 404) {
      // Kullanici henuz Cloudflare Worker'i v2.0.0 surumune guncellememis; istemci yedegine gec
      return {
        handled: false,
        result: { ok: false, isIframe: false, fps: null, resolution: '', detail: '' },
      };
    }

    const data = (await res.json()) as {
      ok?: boolean;
      reachable?: boolean;
      fps?: number | null;
      resolution?: string;
      error?: string;
    };

    if (!res.ok || data?.ok === false || data?.reachable === false) {
      return {
        handled: true,
        result: {
          ok: false,
          isIframe: false,
          fps: null,
          resolution: '',
          detail: data?.error || `HTTP ${res.status}`,
        },
      };
    }

    const fps = snapBroadcastFps(typeof data?.fps === 'number' ? data.fps : null);
    const resolution = typeof data?.resolution === 'string' ? data.resolution : '';
    const detailParts = [
      fps !== null ? `${fps} FPS` : 'Erisim acik',
      resolution || '',
    ].filter(Boolean);

    return {
      handled: true,
      result: {
        ok: true,
        isIframe: false,
        fps,
        resolution,
        detail: detailParts.join(' • ') || 'Worker probe basarili',
      },
    };
  } catch {
    return {
      handled: false,
      result: { ok: false, isIframe: false, fps: null, resolution: '', detail: '' },
    };
  } finally {
    window.clearTimeout(timer);
  }
}

async function probeClientStreamDirect(streamUrl: string): Promise<SingleUrlProbeResult | null> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 5600);

  try {
    registerStreamHostWithChromeBridge(streamUrl, 'huhu.to');

    const cleanPath = streamUrl.split('?')[0].toLowerCase();
    const looksDirectTs =
      cleanPath.endsWith('.ts') ||
      cleanPath.endsWith('.m2ts') ||
      /[?&](output|extension|type)=(ts|mpegts)(?:&|$)/i.test(streamUrl);

    if (looksDirectTs) {
      const tsRes = await fetch(streamUrl, {
        method: 'GET',
        cache: 'no-store',
        headers: { Range: `bytes=0-${CLIENT_PROBE_MAX_TS_BYTES - 1}` },
        signal: controller.signal,
      });
      if (!tsRes.ok) {
        return {
          ok: false,
          isIframe: false,
          fps: null,
          resolution: '',
          detail: `HTTP ${tsRes.status}`,
        };
      }
      const fps = await readClientBodySliceForFps(tsRes.body, CLIENT_PROBE_MAX_TS_BYTES);
      return {
        ok: true,
        isIframe: false,
        fps,
        resolution: '',
        detail: fps !== null ? `${fps} FPS` : 'TS akisi aktif',
      };
    }

    const m3u8Res = await fetch(streamUrl, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });

    if (!m3u8Res.ok) {
      return {
        ok: false,
        isIframe: false,
        fps: null,
        resolution: '',
        detail: `HTTP ${m3u8Res.status}`,
      };
    }

    const cType = (m3u8Res.headers.get('content-type') || '').toLowerCase();
    if (cType.includes('video/mp2t')) {
      const fps = await readClientBodySliceForFps(m3u8Res.body, CLIENT_PROBE_MAX_TS_BYTES);
      return {
        ok: true,
        isIframe: false,
        fps,
        resolution: '',
        detail: fps !== null ? `${fps} FPS` : 'TS akisi aktif',
      };
    }

    const playlistText = await m3u8Res.text();
    const finalM3u8Url = m3u8Res.url || streamUrl;
    if (!playlistText.includes('#EXTM3U')) {
      return {
        ok: false,
        isIframe: false,
        fps: null,
        resolution: '',
        detail: 'Gecerli HLS listesi degil',
      };
    }

    let mediaText = playlistText;
    let mediaUrl = finalM3u8Url;
    let resolution = '';

    const masterBest = parseMasterVariantFromText(playlistText, finalM3u8Url);
    if (masterBest) {
      resolution = masterBest.resolution;
      if (masterBest.declaredFps !== null) {
        return {
          ok: true,
          isIframe: false,
          fps: masterBest.declaredFps,
          resolution,
          detail: [
            `${masterBest.declaredFps} FPS`,
            resolution,
          ]
            .filter(Boolean)
            .join(' • '),
        };
      }

      registerStreamHostWithChromeBridge(masterBest.url, 'huhu.to');
      const subRes = await fetch(masterBest.url, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!subRes.ok) {
        return {
          ok: false,
          isIframe: false,
          fps: null,
          resolution,
          detail: `Alt HLS HTTP ${subRes.status}`,
        };
      }
      mediaText = await subRes.text();
      mediaUrl = subRes.url || masterBest.url;
    }

    const picked = pickSegmentFromMediaM3u8(mediaText, mediaUrl);
    if (!picked.segmentUrl || picked.isEncrypted) {
      return {
        ok: true,
        isIframe: false,
        fps: null,
        resolution,
        detail: resolution ? `HLS aktif (${resolution})` : 'HLS aktif',
      };
    }

    registerStreamHostWithChromeBridge(picked.segmentUrl, 'huhu.to');
    const segRes = await fetch(picked.segmentUrl, {
      method: 'GET',
      cache: 'no-store',
      headers: { Range: `bytes=0-${CLIENT_PROBE_MAX_TS_BYTES - 1}` },
      signal: controller.signal,
    });

    if (!segRes.ok) {
      return {
        ok: true,
        isIframe: false,
        fps: null,
        resolution,
        detail: resolution ? `HLS aktif (${resolution})` : 'HLS aktif',
      };
    }

    const fps = await readClientBodySliceForFps(segRes.body, CLIENT_PROBE_MAX_TS_BYTES);
    const detailParts = [fps !== null ? `${fps} FPS` : 'HLS aktif', resolution].filter(Boolean);
    return {
      ok: true,
      isIframe: false,
      fps,
      resolution,
      detail: detailParts.join(' • '),
    };
  } catch {
    // CORS veya ag kisiti nedeniyle dogrudan okuma basarisiz; opaq erisim kontrolune dus
    return null;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

async function probeBasicReachability(targetUrl: string): Promise<SingleUrlProbeResult> {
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
        isIframe: false,
        fps: null,
        resolution: '',
        detail: response.type === 'opaque' ? 'Erisim var (CORS kapali)' : `HTTP ${response.status}`,
      };
    }
    return {
      ok: false,
      isIframe: false,
      fps: null,
      resolution: '',
      detail: `HTTP ${response.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      isIframe: false,
      fps: null,
      resolution: '',
      detail: err instanceof Error ? err.message : 'Ag hatasi',
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function probeSingleStreamUrlTelemetry(
  targetUrl: string,
  options: {
    allowBinaryClientParse: boolean;
    bypassCache?: boolean;
  },
): Promise<SingleUrlProbeResult> {
  const trimmed = targetUrl.trim();
  if (!trimmed) {
    return { ok: false, isIframe: false, fps: null, resolution: '', detail: 'Bos URL' };
  }

  const modeOverride = getPlayerModeOverride(trimmed);
  const effectiveMode =
    modeOverride === 'auto' ? detectAutoPlaybackMode(trimmed) : modeOverride;

  const isVercelTunnel =
    Boolean(parseVercelTunnelHuhuUrl(trimmed)) || trimmed.includes('/api/stream?');

  if (
    effectiveMode === 'iframe' &&
    !isHuhuPlayUrl(trimmed) &&
    !parseWorkerBackedHuhuUrl(trimmed) &&
    !isVercelTunnel
  ) {
    return {
      ok: true,
      isIframe: true,
      fps: null,
      resolution: '',
      detail: 'Web yayini (Iframe)',
    };
  }

  const parsedWorkerUrl = parseWorkerBackedHuhuUrl(trimmed);
  const workerOrigin = parsedWorkerUrl?.workerOrigin || getHuhuWorkerBaseUrl();

  // 1. Katman: Cloudflare Worker /probe (Worker v2.4.0+ hem FPS hem SPS Cozunurluk dondurur)
  let partialWorkerOk: SingleUrlProbeResult | null = null;
  if (workerOrigin && !isVercelTunnel) {
    const workerAttempt = await probeViaWorkerEndpoint(
      workerOrigin,
      trimmed,
      Boolean(options.bypassCache),
    );
    if (workerAttempt.handled && workerAttempt.result.ok) {
      if (workerAttempt.result.resolution) {
        const fps = workerAttempt.result.fps;
        const res = workerAttempt.result.resolution;
        return {
          ...workerAttempt.result,
          detail: buildProbeDetailText(fps, res, 'Worker probe basarili'),
        };
      }
      partialWorkerOk = workerAttempt.result;
    }
  }

  // 2. Katman: Yerel Akis Motoru (127.0.0.1:47831/47832) veya Kota Kalkani kapaliysa /api/stream?mode=probe
  if (!canUseStreamTunnelNow()) {
    const adminVisible = isQuotaShieldAdminUnlocked();
    if (partialWorkerOk) {
      return {
        ...partialWorkerOk,
        detail: buildProbeDetailText(
          partialWorkerOk.fps,
          partialWorkerOk.resolution,
          adminVisible ? 'Worker probe aktif (Kota Kalkani)' : 'Worker probe aktif',
        ),
      };
    }
    return {
      ok: false,
      isIframe: false,
      fps: null,
      resolution: '',
      detail: adminVisible
        ? 'Kota Kalkani aktif (Vercel probe devre disi)'
        : 'Harici port yayini',
    };
  }

  try {
    const localEngineOrigin = getActiveLocalStreamEngineOrigin();
    const probePrefix = localEngineOrigin ? `${localEngineOrigin}/api/stream` : '/api/stream';
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7200);
    try {
      const allowParam = !localEngineOrigin ? '&allow_vercel_quota=1' : '';
      const vercelProbeRes = await fetch(
        `${probePrefix}?mode=probe&url=${encodeURIComponent(trimmed)}${
          options.bypassCache ? '&fresh=1' : ''
        }${allowParam}`,
        { method: 'GET', cache: 'no-store', signal: controller.signal },
      );
      const cType = vercelProbeRes.headers.get('content-type') || '';
      if (vercelProbeRes.ok && cType.includes('application/json')) {
        const pData = (await vercelProbeRes.json()) as {
          ok?: boolean;
          reachable?: boolean;
          fps?: number | null;
          resolution?: string;
          error?: string;
        };
        if (pData?.ok && pData?.reachable) {
          const vFps = snapBroadcastFps(typeof pData.fps === 'number' ? pData.fps : null);
          const fps = vFps ?? partialWorkerOk?.fps ?? null;
          const resolution =
            (typeof pData.resolution === 'string' && pData.resolution) ||
            partialWorkerOk?.resolution ||
            '';
          return {
            ok: true,
            isIframe: false,
            fps,
            resolution,
            detail: buildProbeDetailText(fps, resolution, 'HTTPS Tuneli Aktif'),
          };
        }
      }
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    // Fall through to client direct probe below
  }

  if (partialWorkerOk) {
    return partialWorkerOk;
  }

  if (!options.allowBinaryClientParse) {
    if (isHuhuPlayUrl(trimmed)) {
      const resolved = await resolveHuhuPlayUrl(trimmed);
      return {
        ok: resolved.ok && Boolean(resolved.streamUrl),
        isIframe: false,
        fps: null,
        resolution: '',
        detail: resolved.ok ? 'Huhu aktif' : resolved.errorMessage || 'Huhu cozulemedi',
      };
    }
    return probeBasicReachability(trimmed);
  }

  // 3. Katman (PC / Telefon Yedek): Tarayici uzerinden dogrudan HLS + ~384KB MPEG-TS PTS okuma
  let streamUrlToProbe = trimmed;
  if (isHuhuPlayUrl(trimmed)) {
    const resolved = await resolveHuhuPlayUrl(trimmed, {
      bypassCache: Boolean(options.bypassCache),
    });
    if (!resolved.ok || !resolved.streamUrl) {
      return {
        ok: false,
        isIframe: false,
        fps: null,
        resolution: '',
        detail: resolved.errorMessage || 'Huhu linki cozulemedi',
      };
    }
    streamUrlToProbe = resolved.streamUrl;
  }

  const directProbe = await probeClientStreamDirect(streamUrlToProbe);
  if (directProbe !== null) {
    return directProbe;
  }

  return probeBasicReachability(streamUrlToProbe);
}
