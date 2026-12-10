import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { hasCloudConfigured, insertCloudSource } from '../lib/supabase';
import type { PlayerState, SourceCategory, StorageMode, StreamSource } from '../types/stream';
import {
  buildZeroInterruptionRefreshedUrls,
  getSourceHuhuFixedUrls,
  normalizeHuhuPlayUrl,
  resolveHuhuPlayUrl,
  sourceHasHuhuFixedUrl,
  subscribeChromeHuhuBridge,
} from '../utils/huhuHelpers';
import { wait } from '../utils/streamHelpers';
import { isSmartTvBrowser } from '../utils/tvEnvironment';

const AUTO_REFRESH_PREF_KEY = 'stream-hub-huhu-autorefresh-v1';
const AUTO_REFRESH_INTERVAL_MS = 40 * 60 * 1000; // 40 dakika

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
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState<boolean>(() => {
    const saved = loadSavedAutoRefreshPref();
    return saved ?? false;
  });
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);
  const [refreshStatusText, setRefreshStatusText] = useState('');
  const [lastRefreshedAt, setLastRefreshedAt] = useState<number | null>(null);
  const [minutesUntilNext, setMinutesUntilNext] = useState<number>(40);

  // Hizli Huhu Kanal Coz & Ekle form state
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
      if (ready && !isSmartTvBrowser() && loadSavedAutoRefreshPref() === null) {
        setAutoRefreshEnabled(true);
      }
    });
  }, []);

  const huhuSources = useMemo(
    () => sources.filter((source) => source.enabled && sourceHasHuhuFixedUrl(source)),
    [sources],
  );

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
      setRefreshStatusText(
        `Huhu kanallari tazeleniyor (0/${huhuSources.length})...`,
      );

      const batchUpdates: HuhuBatchUpdateItem[] = [];
      let httpsCount = 0;
      let httpSkippedCount = 0;
      let usedBridgeCount = 0;

      for (let i = 0; i < huhuSources.length; i += 1) {
        const channel = huhuSources[i];
        const fixedUrls = getSourceHuhuFixedUrls(channel);
        const freshStreamUrls: string[] = [];

        for (const fixedUrl of fixedUrls) {
          const resolved = await resolveHuhuPlayUrl(fixedUrl, {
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
            } else {
              freshStreamUrls.push(resolved.streamUrl);
              httpsCount += 1;
              if (resolved.via === 'chrome-bridge') {
                usedBridgeCount += 1;
              }
            }
          }
          await wait(160);
        }

        if (freshStreamUrls.length > 0) {
          const currentUrls =
            channel.urls && channel.urls.length > 0 ? channel.urls : [channel.url];
          const nextUrls = buildZeroInterruptionRefreshedUrls(
            currentUrls,
            freshStreamUrls,
            fixedUrls,
          );
          batchUpdates.push({ id: channel.id, urls: nextUrls });
        }

        setRefreshStatusText(
          `Huhu kanallari tazeleniyor (${i + 1}/${huhuSources.length})...`,
        );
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
        usedBridgeCount > 0 ? "Ev IP'si (Chrome Koprusu)" : 'Bulut (/api/huhu)';

      if (updatedCount > 0) {
        setRefreshStatusText(
          `✓ ${updatedCount}/${huhuSources.length} Huhu kanali ${viaLabel} ile kesintisiz tazelendi ve TV'ye senkronlandi.`,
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

  // 40 dakikalik otomatik tazeleme zamanlayicisi
  useEffect(() => {
    if (!autoRefreshEnabled || isSmartTvBrowser() || huhuSources.length === 0) {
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
  }, [autoRefreshEnabled, huhuSources.length, runRefreshAllHuhuChannels]);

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
    const canonical = normalizeHuhuPlayUrl(quickPlayInput);
    if (!canonical) {
      setQuickFeedback(
        'Gecerli bir Huhu linki girin (orn: https://huhu.to/live/play/3295699287).',
      );
      return;
    }

    setQuickPlayInput(canonical);
    setIsResolvingQuick(true);
    const res = await resolveHuhuPlayUrl(canonical, { bypassCache: true });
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
    const modeLabel = res.via === 'chrome-bridge' ? "Ev IP'si" : 'Bulut';
    setQuickFeedback(
      res.isHttps
        ? `✓ ${modeLabel} ile cozuldu${res.name ? ` (${res.name})` : ''}. Kaydedebilir veya anlik test edebilirsiniz.`
        : `⚠ Cozuldu fakat Huhu sifresiz HTTP sunucu dondurdu (${res.name || 'HTTP'}). HTTPS sitede baska bir kanal alternatifi secmeniz onerilir.`,
    );
  }

  async function handleQuickSaveChannel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!requireAdmin()) return;
    setQuickFeedback('');

    const canonical = normalizeHuhuPlayUrl(quickPlayInput);
    if (!canonical) {
      setQuickFeedback(
        'Lutfen sabit Huhu linki girin (orn: https://huhu.to/live/play/3295699287).',
      );
      return;
    }

    setIsSavingQuick(true);
    let finalName = quickChannelName.trim();
    let freshStream = resolvedPreviewUrl.trim();

    if (!freshStream || !finalName) {
      const res = await resolveHuhuPlayUrl(canonical, { bypassCache: true });
      if (res.ok) {
        if (!finalName && res.name) {
          finalName = res.name;
        }
        if (res.isHttps && res.streamUrl) {
          freshStream = res.streamUrl;
        }
      }
    }

    if (!finalName) {
      finalName = `Huhu Kanal (${canonical.split('/').pop() || 'Canli'})`;
    }

    const urlsToSave =
      freshStream && /^https:\/\//i.test(freshStream)
        ? [freshStream, canonical]
        : [canonical];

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
    setQuickFeedback(`✓ "${finalName}" kalici Huhu kanali olarak eklendi!`);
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
              isBridgeAvailable
                ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
                : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
            }`}
          >
            {isBridgeAvailable ? '🟢 Ev IP Koprusu' : '☁️ Bulut (/api/huhu)'}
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
            {huhuSources.length} sabit Huhu kanali •{' '}
            {autoRefreshEnabled ? `Oto-tazeleme acik (${minutesUntilNext} dk)` : 'Manuel tazeleme'}
          </span>
          <button
            type="button"
            disabled={isRefreshingAll || isLoadingSources}
            onClick={() => void runRefreshAllHuhuChannels('manual')}
            className="rounded border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 transition hover:border-emerald-400 hover:bg-emerald-500/25 disabled:opacity-50"
          >
            {isRefreshingAll ? 'Tazeleniyor...' : '⚡ Simdi Tazele'}
          </button>
        </div>
      )}

      {isOpen && (
        <div className="space-y-3 border-t border-zinc-800/90 pt-3 text-xs">
          <p className="leading-relaxed text-zinc-300">
            {isBridgeAvailable ? (
              <>
                <strong className="text-emerald-300">Ev Agi Chrome Koprusu bagli:</strong> Huhu
                tokenlari kendi modem IP&apos;nizle uretilir ve 40 dakikada bir TV&apos;deki yayini
                kesmeden arka planda tazelenir.
              </>
            ) : (
              <>
                <strong className="text-cyan-300">Bulut Cozucu aktif:</strong> IP kilitsiz Huhu
                kanallari PC kapaliyken bile dogrudan TV&apos;de acilir.{' '}
                <code className="text-zinc-400">/sunshine/</code> gibi ev IP&apos;si isteyen
                kanallar icin PC&apos;de Chrome Koprusu eklentisini acip tazeleyebilirsiniz.
              </>
            )}
          </p>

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
                Oto-Tazele (40 dk): {autoRefreshEnabled ? `Acik (${minutesUntilNext} dk)` : 'Kapali'}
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
                    const urls = canonical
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
