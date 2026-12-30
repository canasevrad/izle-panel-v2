import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { hasCloudConfigured, insertCloudSource } from '../lib/supabase';
import type { PlayerState, SourceCategory, StorageMode, StreamSource } from '../types/stream';
import {
  buildWorkerPlayUrl,
  buildZeroInterruptionRefreshedUrls,
  getHuhuWorkerBaseUrl,
  getSourceHuhuFixedUrls,
  normalizeHuhuPlayUrl,
  parseAnyHuhuTarget,
  resolveHuhuPlayUrl,
  setHuhuWorkerBaseUrl,
  sourceHasHuhuFixedUrl,
  sourceUsesWorkerPlayUrl,
  subscribeChromeHuhuBridge,
  syncHuhuWorkerBaseUrlFromSources,
  testHuhuWorkerConnection,
} from '../utils/huhuHelpers';
import { wait } from '../utils/streamHelpers';
import { isSmartTvBrowser } from '../utils/tvEnvironment';

const AUTO_REFRESH_PREF_KEY = 'stream-hub-huhu-autorefresh-v1';
const AUTO_REFRESH_INTERVAL_MS = 40 * 60 * 1000;

type HuhuBatchUpdateItem = {
  id: string;
  urls: string[];
};

type HuhuAutoRefresherPanelProps = {
  sources: StreamSource[];
  isLoadingSources: boolean;
  storageMode: StorageMode;
  supportsCloudOrdering: boolean;
  requireAdmin: () => boolean;
  onSourceAdded: (source: StreamSource) => void;
  onBatchUpdateSourceUrls: (updates: HuhuBatchUpdateItem[]) => Promise<number>;
  onTestInstantStream: (urls: string[], title: string) => void;
  onStatusMessage: (state: PlayerState, message: string) => void;
};

function loadSavedAutoRefreshPref(): boolean | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(AUTO_REFRESH_PREF_KEY);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return null;
  } catch {
    return null;
  }
}

function saveAutoRefreshPref(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(AUTO_REFRESH_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors.
  }
}

export function HuhuAutoRefresherPanel({
  sources,
  isLoadingSources,
  storageMode,
  supportsCloudOrdering,
  requireAdmin,
  onSourceAdded,
  onBatchUpdateSourceUrls,
  onTestInstantStream,
  onStatusMessage,
}: HuhuAutoRefresherPanelProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isBridgeAvailable, setIsBridgeAvailable] = useState(false);
  const [workerBaseUrl, setWorkerBaseUrlState] = useState<string>(() => getHuhuWorkerBaseUrl());
  const [workerInput, setWorkerInput] = useState<string>(() => getHuhuWorkerBaseUrl());
  const [isTestingWorker, setIsTestingWorker] = useState(false);
  const [isMigratingWorker, setIsMigratingWorker] = useState(false);
  const [workerFeedback, setWorkerFeedback] = useState('');

  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState<boolean>(() => {
    const saved = loadSavedAutoRefreshPref();
    return saved ?? false;
  });
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);
  const [refreshStatusText, setRefreshStatusText] = useState('');
  const [lastRefreshedAt, setLastRefreshedAt] = useState<number | null>(null);
  const [minutesUntilNext, setMinutesUntilNext] = useState<number>(40);

  const [quickPlayInput, setQuickPlayInput] = useState('');
  const [quickChannelName, setQuickChannelName] = useState('');
  const [quickCategory, setQuickCategory] = useState<SourceCategory>('sports');
  const [resolvedPreviewUrl, setResolvedPreviewUrl] = useState('');
  const [isResolvingQuick, setIsResolvingQuick] = useState(false);
  const [isSavingQuick, setIsSavingQuick] = useState(false);
  const [quickFeedback, setQuickFeedback] = useState('');

  const isRefreshingRef = useRef(false);
  const nextRefreshAtRef = useRef<number>(0);

  useEffect(() => {
    return subscribeChromeHuhuBridge((ready) => {
      setIsBridgeAvailable(ready);
      if (ready && !isSmartTvBrowser() && loadSavedAutoRefreshPref() === null && !getHuhuWorkerBaseUrl()) {
        setAutoRefreshEnabled(true);
      }
    });
  }, []);

  useEffect(() => {
    if (sources.length === 0) return;
    const learned = syncHuhuWorkerBaseUrlFromSources(sources);
    if (learned && learned !== workerBaseUrl) {
      setWorkerBaseUrlState(learned);
      setWorkerInput(learned);
    }
  }, [sources, workerBaseUrl]);

  const huhuSources = useMemo(
    () => sources.filter((source) => source.enabled && sourceHasHuhuFixedUrl(source)),
    [sources],
  );

  const nonWorkerHuhuCount = useMemo(() => {
    if (!workerBaseUrl) return 0;
    return huhuSources.filter((s) => !sourceUsesWorkerPlayUrl(s, workerBaseUrl)).length;
  }, [huhuSources, workerBaseUrl]);

  async function handleSaveAndTestWorker() {
    setWorkerFeedback('');
    const trimmed = workerInput.trim();
    if (!trimmed) {
      setHuhuWorkerBaseUrl('');
      setWorkerBaseUrlState('');
      setWorkerFeedback('Cloudflare Worker adresi kaldirildi.');
      return;
    }

    setIsTestingWorker(true);
    const check = await testHuhuWorkerConnection(trimmed);
    setIsTestingWorker(false);

    if (!check.ok) {
      setWorkerFeedback(`⚠ ${check.message}`);
      return;
    }

    const saved = setHuhuWorkerBaseUrl(check.workerOrigin);
    setWorkerBaseUrlState(saved);
    setWorkerInput(saved);
    setWorkerFeedback(`✓ ${check.message}`);
  }

  function handleClearWorker() {
    setHuhuWorkerBaseUrl('');
    setWorkerBaseUrlState('');
    setWorkerInput('');
    setWorkerFeedback('Worker koprusu temizlendi.');
  }

  async function handleMigrateAllToPermanentHttps() {
    if (!requireAdmin() || huhuSources.length === 0) return;

    setIsMigratingWorker(true);
    const updates: HuhuBatchUpdateItem[] = [];
    let portTunnelCount = 0;

    for (const channel of huhuSources) {
      const fixedUrls = getSourceHuhuFixedUrls(channel);
      const primaryPermanent: string[] = [];
      const secondaryPermanent: string[] = [];

      for (const fixed of fixedUrls) {
        const parsed = parseAnyHuhuTarget(fixed);
        if (!parsed) continue;

        const resolved = await resolveHuhuPlayUrl(parsed.canonicalPlayUrl, {
          bypassCache: true,
        });

        if (resolved.ok && resolved.via === 'vercel-tunnel') {
          // :8008 ozel portlu Huhu kanali: Buluta vercel.app/api/stream YAZMA!
          // Sabit canonical linki 1. siraya koy ki PC (127.0.0.1:47831) ve LG TV (.ipk 127.0.0.1:47832) sifir Vercel kotasiyla yerel acsin!
          portTunnelCount += 1;
          primaryPermanent.push(parsed.canonicalPlayUrl);
          if (workerBaseUrl) {
            secondaryPermanent.push(buildWorkerPlayUrl(workerBaseUrl, parsed));
          }
        } else if (workerBaseUrl) {
          primaryPermanent.push(buildWorkerPlayUrl(workerBaseUrl, parsed));
        } else {
          primaryPermanent.push(parsed.canonicalPlayUrl);
        }
        await wait(120);
      }

      if (primaryPermanent.length > 0) {
        updates.push({
          id: channel.id,
          urls: [...primaryPermanent, ...secondaryPermanent, ...fixedUrls],
        });
      }
    }

    const updatedCount = updates.length > 0 ? await onBatchUpdateSourceUrls(updates) : 0;
    setIsMigratingWorker(false);
    setWorkerFeedback(
      updatedCount > 0
        ? `✓ ${updatedCount} Huhu kanali kalici HTTPS koprusune gecirildi (${portTunnelCount} adet sifresiz HTTP/:8008 kanali Dahili Port Tuneline baglandi)!`
        : 'Guncellenecek Huhu kanali bulunamadi.',
    );
  }

  const runRefreshAllHuhuChannels = useCallback(
    async (origin: 'manual' | 'auto') => {
      if (isRefreshingRef.current || isLoadingSources) return;
      if (huhuSources.length === 0) {
        if (origin === 'manual') {
          setRefreshStatusText(
            'Listede sabit Huhu linki (https://huhu.to/live/play/...) iceren aktif kanal bulunamadi.',
          );
        }
        return;
      }

      isRefreshingRef.current = true;
      setIsRefreshingAll(true);
      setRefreshStatusText(`Huhu kanallari tazeleniyor (0/${huhuSources.length})...`);

      const batchUpdates: HuhuBatchUpdateItem[] = [];
      let httpsCount = 0;
      let httpSkippedCount = 0;
      let usedVia: 'worker' | 'bridge' | 'cloud' = 'cloud';

      for (let i = 0; i < huhuSources.length; i += 1) {
        const channel = huhuSources[i];
        const fixedUrls = getSourceHuhuFixedUrls(channel);
        const freshStreamUrls: string[] = [];

        for (const fixedUrl of fixedUrls) {
          const resolved = await resolveHuhuPlayUrl(fixedUrl, {
            preferWorker: true,
            preferBridge: true,
            allowCloudFallback: true,
            bypassCache: true,
          });

          if (resolved.ok && resolved.streamUrl) {
            if (
              typeof window !== 'undefined' &&
              window.location.protocol === 'https:' &&
              resolved.streamUrl.startsWith('http://')
            ) {
              httpSkippedCount += 1;
            } else if (
              resolved.streamUrl.includes('127.0.0.1') ||
              resolved.streamUrl.includes('/api/stream?')
            ) {
              freshStreamUrls.push(fixedUrl);
              httpsCount += 1;
            } else {
              freshStreamUrls.push(resolved.streamUrl);
              httpsCount += 1;
              if (resolved.via === 'cloudflare-worker') {
                usedVia = 'worker';
              } else if (resolved.via === 'chrome-bridge' && usedVia !== 'worker') {
                usedVia = 'bridge';
              }
            }
          }
          await wait(160);
        }

        if (freshStreamUrls.length > 0) {
          const currentUrls =
            channel.urls && channel.urls.length > 0 ? channel.urls : [channel.url];
          const nextUrls =
            usedVia === 'worker'
              ? [...freshStreamUrls, ...fixedUrls]
              : buildZeroInterruptionRefreshedUrls(currentUrls, freshStreamUrls, fixedUrls);
          batchUpdates.push({ id: channel.id, urls: nextUrls });
        }

        setRefreshStatusText(`Huhu kanallari tazeleniyor (${i + 1}/${huhuSources.length})...`);
      }

      let updatedCount = 0;
      if (batchUpdates.length > 0) {
        updatedCount = await onBatchUpdateSourceUrls(batchUpdates);
      }

      const now = Date.now();
      setLastRefreshedAt(now);
      nextRefreshAtRef.current = now + AUTO_REFRESH_INTERVAL_MS;
      setMinutesUntilNext(40);
      isRefreshingRef.current = false;
      setIsRefreshingAll(false);

      const viaLabel =
        usedVia === 'worker'
          ? 'TV Worker Koprusu'
          : usedVia === 'bridge'
          ? 'Ev IP Chrome Koprusu'
          : 'Bulut (/api/huhu)';

      if (updatedCount > 0) {
        setRefreshStatusText(
          `✓ ${updatedCount}/${huhuSources.length} Huhu kanali ${viaLabel} ile guncellendi ve TV ile senkronlandi.`,
        );
      } else if (httpSkippedCount > 0 && httpsCount === 0) {
        setRefreshStatusText(
          'Huhu bu kanallar icin sifresiz HTTP sunucu dondurdu; HTTPS panelde engellenecegi icin mevcut link korundu.',
        );
      } else {
        setRefreshStatusText('Huhu kanallari su an tazelenemedi. Baglantiyi kontrol edin.');
      }
    },
    [huhuSources, isLoadingSources, onBatchUpdateSourceUrls],
  );

  useEffect(() => {
    if (!autoRefreshEnabled || isSmartTvBrowser() || huhuSources.length === 0 || Boolean(workerBaseUrl)) {
      return;
    }

    if (nextRefreshAtRef.current <= Date.now()) {
      nextRefreshAtRef.current = Date.now() + AUTO_REFRESH_INTERVAL_MS;
    }

    const intervalId = window.setInterval(() => {
      const remainingMs = nextRefreshAtRef.current - Date.now();
      const mins = Math.max(1, Math.ceil(remainingMs / 60_000));
      setMinutesUntilNext(mins);

      if (remainingMs <= 0) {
        nextRefreshAtRef.current = Date.now() + AUTO_REFRESH_INTERVAL_MS;
        void runRefreshAllHuhuChannels('auto');
      }
    }, 15_000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [autoRefreshEnabled, huhuSources.length, runRefreshAllHuhuChannels, workerBaseUrl]);

  function handleToggleAutoRefresh() {
    setAutoRefreshEnabled((prev) => {
      const next = !prev;
      saveAutoRefreshPref(next);
      if (next) {
        nextRefreshAtRef.current = Date.now() + AUTO_REFRESH_INTERVAL_MS;
        setMinutesUntilNext(40);
      }
      return next;
    });
  }

  async function handleQuickResolveClick() {
    setQuickFeedback('');
    const target = parseAnyHuhuTarget(quickPlayInput);
    if (!target) {
      setQuickFeedback(
        'Gecerli bir Huhu linki girin (orn: https://huhu.to/live/play/3295699287).',
      );
      return;
    }

    setQuickPlayInput(target.canonicalPlayUrl);
    setIsResolvingQuick(true);
    const res = await resolveHuhuPlayUrl(target.canonicalPlayUrl, { bypassCache: true });
    setIsResolvingQuick(false);

    if (!res.ok || !res.streamUrl) {
      setResolvedPreviewUrl('');
      setQuickFeedback(res.errorMessage || 'Huhu linki cozulemedi.');
      return;
    }

    if (res.name && !quickChannelName.trim()) {
      setQuickChannelName(res.name);
    }

    setResolvedPreviewUrl(res.streamUrl);
    const modeLabel =
      res.via === 'vercel-tunnel'
        ? 'Dahili HTTPS & Port (:8008) Koprusu'
        : res.via === 'cloudflare-worker'
        ? 'TV Worker Koprusu (Suresiz + kool.to Engelsiz)'
        : res.via === 'chrome-bridge'
        ? 'Ev IP Chrome Koprusu'
        : 'Bulut HTTPS Koprusu';
    setQuickFeedback(
      `✓ ${modeLabel} ile cozuldu${
        res.name ? ` (${res.name})` : ''
      }. Sifresiz HTTP / :8008 engeli olmadan kalici kaydedebilir veya test edebilirsiniz.`,
    );
  }

  async function handleQuickSaveChannel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!requireAdmin()) return;
    setQuickFeedback('');

    const target = parseAnyHuhuTarget(quickPlayInput);
    if (!target) {
      setQuickFeedback(
        'Lutfen sabit Huhu linki girin (orn: https://huhu.to/live/play/3295699287).',
      );
      return;
    }

    const canonical = target.canonicalPlayUrl;
    setIsSavingQuick(true);
    let finalName = quickChannelName.trim();
    let freshStream = resolvedPreviewUrl.trim();
    let resolvedVia: string | null = null;

    if (!freshStream || !finalName) {
      const res = await resolveHuhuPlayUrl(canonical, { bypassCache: true });
      if (res.ok) {
        resolvedVia = res.via;
        if (!finalName && res.name) {
          finalName = res.name;
        }
        if (res.streamUrl) {
          freshStream = res.streamUrl;
        }
      }
    }

    if (!finalName) {
      finalName = `Huhu Kanal (${target.channelId || 'Canli'})`;
    }

    const workerPlayUrl = workerBaseUrl ? buildWorkerPlayUrl(workerBaseUrl, target) : '';

    const isPortRestricted8008 =
      resolvedVia === 'vercel-tunnel' ||
      freshStream.includes('/api/stream?') ||
      !workerPlayUrl;

    // KRITIK KOTA KORUMASI v52: Veritabanina ASLA vercel.app/api/stream veya cihaza ozel 127.0.0.1 yazma!
    // :8008 kanallarda canonical link 1. sirada durur; oynatici actiginda 0 Vercel kotasiyla dogrudan Yerel Motora yonlendirir.
    const urlsToSave = isPortRestricted8008
      ? [canonical, ...(workerPlayUrl ? [workerPlayUrl] : [])]
      : [workerPlayUrl, canonical];

    const existingDup = sources.find((s) =>
      getSourceHuhuFixedUrls(s).some((u) => u.toLowerCase() === canonical.toLowerCase()),
    );
    if (existingDup) {
      setIsSavingQuick(false);
      setQuickFeedback(`Bu Huhu kanali zaten "${existingDup.name}" adinda kayitli.`);
      return;
    }

    const draft: StreamSource = {
      id: crypto.randomUUID(),
      name: finalName,
      url: urlsToSave[0],
      urls: urlsToSave,
      category: quickCategory,
      enabled: true,
    };

    if (storageMode === 'cloud' && hasCloudConfigured) {
      const sortOrder = supportsCloudOrdering ? sources.length + 1 : undefined;
      const cloudRes = await insertCloudSource(draft, sortOrder);
      setIsSavingQuick(false);

      if (cloudRes.errorMessage || !cloudRes.source) {
        const err = cloudRes.errorMessage ?? 'Kayit hatasi';
        onStatusMessage('failed', `Huhu kanali kaydedilemedi: ${err}`);
        setQuickFeedback(`Kaydedilemedi: ${err}`);
        return;
      }
      onSourceAdded(cloudRes.source);
    } else {
      setIsSavingQuick(false);
      onSourceAdded(draft);
    }

    setQuickPlayInput('');
    setQuickChannelName('');
    setResolvedPreviewUrl('');
    setQuickFeedback(
      workerBaseUrl
        ? `✓ "${finalName}" kalici TV Worker kanali olarak eklendi (1 saat siniri ve kool.to engeli yok)!`
        : `✓ "${finalName}" kalici Huhu kanali olarak eklendi!`,
    );
  }

  return (
    <div className="space-y-2.5 rounded-xl border border-emerald-500/35 bg-zinc-900/75 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm font-medium text-zinc-100"
        >
          <span>🔄 Huhu Kalici Kanal &amp; Oto-Tazeleyici</span>
          <span
            className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
              workerBaseUrl
                ? 'border-purple-400/60 bg-purple-500/15 text-purple-200'
                : isBridgeAvailable
                ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
                : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
            }`}
          >
            {workerBaseUrl
              ? '🟣 TV Worker Aktif'
              : isBridgeAvailable
              ? '🟢 Ev IP Koprusu'
              : '☁️ Bulut (/api/huhu)'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className="text-xs text-zinc-400 hover:text-zinc-200"
        >
          {isOpen ? 'Kapat' : `Ac (${huhuSources.length})`}
        </button>
      </div>

      {!isOpen && huhuSources.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
          <span className="text-zinc-400">
            {huhuSources.length} Huhu kanali •{' '}
            {workerBaseUrl
              ? 'TV Worker uzerinden otomatik yenileniyor'
              : autoRefreshEnabled
              ? `Oto-tazeleme acik (${minutesUntilNext} dk)`
              : 'Manuel tazeleme'}
          </span>
          {!workerBaseUrl && (
            <button
              type="button"
              disabled={isRefreshingAll || isLoadingSources}
              onClick={() => void runRefreshAllHuhuChannels('manual')}
              className="rounded border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 transition hover:border-emerald-400 hover:bg-emerald-500/25 disabled:opacity-50"
            >
              {isRefreshingAll ? 'Tazeleniyor...' : '⚡ Simdi Tazele'}
            </button>
          )}
        </div>
      )}

      {isOpen && (
        <div className="space-y-3 border-t border-zinc-800/90 pt-3 text-xs">
          <div className="space-y-2 rounded-lg border border-purple-500/35 bg-black/75 p-2.5">
            <p className="font-semibold text-purple-200">
              📺 LG TV &amp; Tum Cihazlar Icin Cloudflare Worker Koprusu (kool.to Engel Cozucu)
            </p>
            <p className="text-[11px] leading-relaxed text-zinc-400">
              LG TV tarayicisinda eklenti olmadigi icin <code className="text-zinc-300">/sunshine/</code>{' '}
              yayinlarindaki <em>&quot;Want to continue watching? www.kool.to&quot;</em> ekranini ve
              1 saat sinirini kalici olarak kaldirir; Vercel kotasini hic harcamaz.
            </p>

            <div className="flex flex-wrap gap-1.5">
              <input
                value={workerInput}
                onChange={(event) => {
                  setWorkerInput(event.target.value);
                  if (workerFeedback) setWorkerFeedback('');
                }}
                placeholder="https://izle-huhu.kullanici.workers.dev"
                disabled={isTestingWorker || isMigratingWorker}
                className="min-w-[190px] flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none transition focus:border-purple-400"
              />
              <button
                type="button"
                disabled={isTestingWorker || isMigratingWorker}
                onClick={() => void handleSaveAndTestWorker()}
                className="rounded bg-purple-400 px-2.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-purple-300 disabled:opacity-50"
              >
                {isTestingWorker ? 'Test Ediliyor...' : 'Test Et & Kaydet'}
              </button>
              {workerBaseUrl && (
                <button
                  type="button"
                  disabled={isTestingWorker || isMigratingWorker}
                  onClick={handleClearWorker}
                  className="rounded border border-zinc-700 px-2 py-1.5 text-xs text-zinc-300 transition hover:border-rose-400 hover:text-rose-200"
                >
                  Kaldir
                </button>
              )}
            </div>

            {huhuSources.length > 0 && (
              <button
                type="button"
                disabled={isMigratingWorker}
                onClick={() => void handleMigrateAllToPermanentHttps()}
                className="w-full rounded border border-emerald-400/65 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-100 transition hover:border-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
              >
                {isMigratingWorker
                  ? `Kanallar Kontrol Edilip HTTPS Tuneline Baglaniyor (${huhuSources.length})...`
                  : `⚡ Kayitli ${huhuSources.length} Huhu Kanalini HTTP / :8008 Korumali HTTPS Koprusune Guncelle${
                      nonWorkerHuhuCount > 0 ? ` (${nonWorkerHuhuCount} yeni)` : ''
                    }`}
              </button>
            )}

            {workerFeedback && (
              <p className="text-[11px] leading-snug text-purple-200">{workerFeedback}</p>
            )}
          </div>

          {!workerBaseUrl && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-800 bg-black/70 p-2.5">
              <button
                type="button"
                disabled={isRefreshingAll || isLoadingSources || huhuSources.length === 0}
                onClick={() => void runRefreshAllHuhuChannels('manual')}
                className="rounded-md bg-emerald-400 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isRefreshingAll
                  ? 'Tazeleniyor...'
                  : isBridgeAvailable
                  ? `⚡ Simdi Ev IP'siyle Tazele (${huhuSources.length})`
                  : `⚡ Simdi Buluttan Tazele (${huhuSources.length})`}
              </button>

              {!isSmartTvBrowser() && (
                <button
                  type="button"
                  onClick={handleToggleAutoRefresh}
                  className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
                    autoRefreshEnabled
                      ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-200'
                      : 'border-zinc-700 text-zinc-300 hover:border-zinc-500'
                  }`}
                  title="Bu sekme acikken her 40 dakikada bir taze 1 saatlik link uretip TV'deki yayini kesmeden yedek sirasini gunceller"
                >
                  Oto-Tazele (40 dk):{' '}
                  {autoRefreshEnabled ? `Acik (${minutesUntilNext} dk)` : 'Kapali'}
                </button>
              )}

              {lastRefreshedAt && (
                <span className="ml-auto text-[11px] text-zinc-400">
                  Son:{' '}
                  {new Date(lastRefreshedAt).toLocaleTimeString('tr-TR', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              )}
            </div>
          )}

          {refreshStatusText && (
            <p className="rounded border border-emerald-500/30 bg-black/80 px-2.5 py-1.5 text-[11px] text-emerald-200">
              {refreshStatusText}
            </p>
          )}

          <form
            onSubmit={(e) => void handleQuickSaveChannel(e)}
            className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/80 p-2.5"
          >
            <p className="font-semibold text-zinc-200">
              📌 Sabit Huhu Kanali Ekle (1 Saat Suresiz / Kalici)
            </p>

            <div className="flex gap-1.5">
              <input
                value={quickPlayInput}
                onChange={(event) => {
                  setQuickPlayInput(event.target.value);
                  setResolvedPreviewUrl('');
                  if (quickFeedback) setQuickFeedback('');
                }}
                placeholder="https://huhu.to/live/play/3295699287"
                disabled={isResolvingQuick || isSavingQuick}
                className="min-w-0 flex-1 rounded border border-zinc-700 bg-black px-2.5 py-1.5 text-xs text-zinc-100 outline-none transition focus:border-emerald-400"
              />
              <button
                type="button"
                disabled={isResolvingQuick || isSavingQuick || !quickPlayInput.trim()}
                onClick={() => void handleQuickResolveClick()}
                className="shrink-0 rounded border border-cyan-500/50 bg-cyan-500/10 px-2.5 py-1.5 text-xs font-medium text-cyan-200 transition hover:border-cyan-400 disabled:opacity-50"
              >
                {isResolvingQuick ? 'Cozuluyor...' : '🔍 Coz'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <input
                value={quickChannelName}
                onChange={(event) => setQuickChannelName(event.target.value)}
                placeholder="Kanal adi (Coz butonuna basinca otomatik dolar)"
                disabled={isSavingQuick}
                className="min-w-[150px] flex-1 rounded border border-zinc-700 bg-black px-2.5 py-1.5 text-xs text-zinc-100 outline-none transition focus:border-emerald-400"
              />
              <select
                value={quickCategory}
                onChange={(event) => setQuickCategory(event.target.value as SourceCategory)}
                disabled={isSavingQuick}
                className="rounded border border-zinc-700 bg-black px-2 py-1.5 text-xs text-zinc-200"
              >
                <option value="sports">Mac Yayinlari</option>
                <option value="tv">TV</option>
                <option value="film">Film</option>
                <option value="hidden">Gizli</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <button
                type="submit"
                disabled={isSavingQuick || !quickPlayInput.trim()}
                className="flex-1 rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-cyan-400 disabled:opacity-50"
              >
                {isSavingQuick ? 'Kaydediliyor...' : '➕ Kalici Kanal Olarak Kaydet'}
              </button>

              {resolvedPreviewUrl && /^https:\/\//i.test(resolvedPreviewUrl) && (
                <button
                  type="button"
                  onClick={() => {
                    const canonical = normalizeHuhuPlayUrl(quickPlayInput);
                    const urls =
                      canonical && canonical !== resolvedPreviewUrl
                        ? [resolvedPreviewUrl, canonical]
                        : [resolvedPreviewUrl];
                    onTestInstantStream(urls, quickChannelName.trim() || 'Huhu Test');
                  }}
                  className="rounded border border-amber-400/60 bg-amber-400/15 px-2.5 py-1.5 text-xs font-semibold text-amber-200 transition hover:border-amber-300"
                >
                  ▶ Anlik Test Et
                </button>
              )}
            </div>

            {quickFeedback && (
              <p className="text-[11px] leading-snug text-amber-200">{quickFeedback}</p>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
