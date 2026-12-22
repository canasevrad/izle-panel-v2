import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { getPosterFallbackGradient } from '../utils/cinemaHelpers';
import { normalizeSearchText } from '../utils/favorites';
import {
  buildIptvServerKey,
  buildXtreamM3uDownloadUrl,
  checkXtreamServerHealth,
  fetchRemoteRawM3uText,
  fetchXtreamCategories,
  fetchXtreamCategoryItems,
  fetchXtreamSeriesEpisodes,
  formatIptvExpiryDate,
  getIptvAutoHuntEnabled,
  getLastAutoHuntTimestamp,
  getServerCapacityBadge,
  loadIptvFavorites,
  loadIptvHunterSources,
  loadSavedIptvServers,
  parsePastedIptvInput,
  parseRawM3uToFoldersAndItems,
  prepareIptvStreamUrlsForPlayer,
  saveIptvHunterSources,
  saveIptvServers,
  scrapeIptvHunterSource,
  setIptvAutoHuntEnabled,
  setLastAutoHuntTimestamp,
  sortIptvFoldersWithTrPriority,
  sortIptvServersByQuality,
  toggleIptvFavoriteItem,
  type IptvBrowseKind,
  type IptvCatalogItem,
  type IptvCategoryFolder,
  type IptvFavoriteItem,
  type IptvHunterSource,
  type IptvSeriesEpisode,
  type IptvServerEntry,
} from '../utils/iptvHelpers';

export type IptvPlaybackLaunchRequest = {
  title: string;
  urls: string[];
  isVod: boolean;
  poster?: string;
};

type LeftDeckTab = 'pool' | 'hunter' | 'favorites';

type IptvHubSectionProps = {
  hasActiveIptvSession: boolean;
  canCastToTv: boolean;
  onCastIptvStreamToTv: (params: { urls: string[]; title: string }) => void;
  onLaunchIptvPlayback: (request: IptvPlaybackLaunchRequest) => void;
  onResumeActivePlayer?: () => void;
  onSwitchToLiveTv: () => void;
  onSwitchToCinema: () => void;
};

export function IptvHubSection({
  hasActiveIptvSession,
  canCastToTv,
  onCastIptvStreamToTv,
  onLaunchIptvPlayback,
  onResumeActivePlayer,
  onSwitchToLiveTv,
  onSwitchToCinema,
}: IptvHubSectionProps) {
  const [leftTab, setLeftTab] = useState<LeftDeckTab>('pool');

  const [servers, setServers] = useState<IptvServerEntry[]>(() =>
    sortIptvServersByQuality(loadSavedIptvServers()),
  );
  const [selectedServerId, setSelectedServerId] = useState<string>(() => {
    const initial = sortIptvServersByQuality(loadSavedIptvServers());
    return initial[0]?.id ?? '';
  });
  const [hideDeadServers, setHideDeadServers] = useState(false);

  const [pasteInput, setPasteInput] = useState('');
  const [isAnalyzingPaste, setIsAnalyzingPaste] = useState(false);
  const [pasteFeedback, setPasteFeedback] = useState('');

  const [hunterSources, setHunterSources] = useState<IptvHunterSource[]>(() =>
    loadIptvHunterSources(),
  );
  const [newSourceTarget, setNewSourceTarget] = useState('');
  const [newSourceLabel, setNewSourceLabel] = useState('');
  const [autoHuntEnabled, setAutoHuntEnabledState] = useState<boolean>(() =>
    getIptvAutoHuntEnabled(),
  );
  const [isHunting, setIsHunting] = useState(false);
  const [isTestingPool, setIsTestingPool] = useState(false);
  const [hunterFeedback, setHunterFeedback] = useState('');

  const [iptvFavorites, setIptvFavorites] = useState<IptvFavoriteItem[]>(() =>
    loadIptvFavorites(),
  );

  // Sag Katalog Gezgini Durumlari
  const [browseKind, setBrowseKind] = useState<IptvBrowseKind>('vod');
  const [prioritizeTrFolders, setPrioritizeTrFolders] = useState(true);
  const [folderSearch, setFolderSearch] = useState('');
  const [itemSearch, setItemSearch] = useState('');

  const [folders, setFolders] = useState<IptvCategoryFolder[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [isLoadingFolders, setIsLoadingFolders] = useState(false);
  const [catalogError, setCatalogError] = useState('');

  const [items, setItems] = useState<IptvCatalogItem[]>([]);
  const [rawM3uItemsByFolder, setRawM3uItemsByFolder] = useState<
    Record<string, IptvCatalogItem[]>
  >({});
  const [rawM3uAllItems, setRawM3uAllItems] = useState<IptvCatalogItem[]>([]);
  const [isLoadingItems, setIsLoadingItems] = useState(false);

  // Dizi Sezon & Bolum Secim Modali
  const [activeSeriesCard, setActiveSeriesCard] = useState<IptvCatalogItem | null>(null);
  const [seriesEpisodes, setSeriesEpisodes] = useState<IptvSeriesEpisode[]>([]);
  const [seriesPlot, setSeriesPlot] = useState('');
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [isLoadingEpisodes, setIsLoadingEpisodes] = useState(false);

  const selectedServer = useMemo(
    () => servers.find((s) => s.id === selectedServerId) ?? null,
    [selectedServerId, servers],
  );

  const favoriteKeySet = useMemo(
    () => new Set(iptvFavorites.map((f) => f.favKey)),
    [iptvFavorites],
  );

  const persistAndSetServers = useCallback((updater: (prev: IptvServerEntry[]) => IptvServerEntry[]) => {
    setServers((prev) => {
      const next = sortIptvServersByQuality(updater(prev));
      saveIptvServers(next);
      return next;
    });
  }, []);

  // Paralel (4'lu gruplar halinde) Xtream sunucu saglik & kapasite testi
  const batchVerifyServers = useCallback(
    async (candidates: IptvServerEntry[]): Promise<IptvServerEntry[]> => {
      const results = [...candidates];
      const xtreamIndices = results
        .map((s, idx) => (s.kind === 'xtream' ? idx : -1))
        .filter((idx) => idx >= 0);

      const CONCURRENCY = 4;
      for (let i = 0; i < xtreamIndices.length; i += CONCURRENCY) {
        const chunk = xtreamIndices.slice(i, i + CONCURRENCY);
        await Promise.all(
          chunk.map(async (targetIdx) => {
            const health = await checkXtreamServerHealth(results[targetIdx]);
            results[targetIdx] = { ...results[targetIdx], health };
          }),
        );
      }
      return results;
    },
    [],
  );

  const mergeDiscoveredServers = useCallback(
    (incoming: IptvServerEntry[], autoSelectFirstActive = false) => {
      let chosenIdToSelect = '';

      persistAndSetServers((prev) => {
        const byKey = new Map<string, IptvServerEntry>();
        for (const existing of prev) {
          byKey.set(buildIptvServerKey(existing), existing);
        }

        for (const cand of incoming) {
          const key = buildIptvServerKey(cand);
          const prevMatch = byKey.get(key);
          if (prevMatch) {
            byKey.set(key, {
              ...prevMatch,
              health: cand.health ?? prevMatch.health,
              localM3uContent: cand.localM3uContent ?? prevMatch.localM3uContent,
            });
          } else {
            byKey.set(key, cand);
          }
        }

        const merged = sortIptvServersByQuality(Array.from(byKey.values()));
        if (autoSelectFirstActive) {
          const firstGood =
            merged.find(
              (s) =>
                incoming.some((inc) => buildIptvServerKey(inc) === buildIptvServerKey(s)) &&
                (s.kind !== 'xtream' || s.health?.active),
            ) ?? merged[0];
          if (firstGood) chosenIdToSelect = firstGood.id;
        }
        return merged;
      });

      if (chosenIdToSelect) {
        setSelectedServerId(chosenIdToSelect);
      }
    },
    [persistAndSetServers],
  );

  // 1. Denk Gelinen M3U / Xtream / Telegram Mesajini Analiz Et & Ac
  async function handleAnalyzePaste(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pasteInput.trim() || isAnalyzingPaste) return;

    setPasteFeedback('');
    const extracted = parsePastedIptvInput(pasteInput, 'Manuel');
    if (extracted.length === 0) {
      setPasteFeedback(
        'Gecerli bir M3U linki, get.php adresi veya Host + User + Pass satiri bulunamadi.',
      );
      return;
    }

    setIsAnalyzingPaste(true);
    const verified = await batchVerifyServers(extracted);
    setIsAnalyzingPaste(false);

    const activeCount = verified.filter(
      (s) => s.kind !== 'xtream' || Boolean(s.health?.active),
    ).length;

    mergeDiscoveredServers(verified, true);
    setPasteInput('');
    setPasteFeedback(
      `✓ ${verified.length} kaynak cozuldu (${activeCount} aktif) ve IPTV havuzuna eklendi.`,
    );
  }

  async function handleLocalM3uFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      if (!text.includes('#EXTINF') && !text.includes('http')) {
        setPasteFeedback('Secilen dosyada gecerli M3U yayin satiri bulunamadi.');
        return;
      }
      const localEntry: IptvServerEntry = {
        id: crypto.randomUUID(),
        kind: 'local-m3u',
        name: `📂 ${file.name}`,
        localM3uContent: text,
        sourceLabel: 'Yerel Dosya',
        addedAt: Date.now(),
        pinned: true,
      };
      mergeDiscoveredServers([localEntry], true);
      setPasteFeedback(`✓ "${file.name}" basariyla acildi (veritabani sisirilmedi).`);
    } catch {
      setPasteFeedback('Dosya okunamadi.');
    }
  }

  // 2. Telegram & Forum Otomatik Kaynak Avcisi
  function handleAddHunterSource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = newSourceTarget.trim();
    if (!raw) return;

    const cleanLabel =
      newSourceLabel.trim() ||
      (raw.startsWith('@')
        ? raw
        : raw.replace(/^https?:\/\/(www\.)?/i, '').slice(0, 28));

    const exists = hunterSources.some(
      (s) => s.rawTarget.trim().toLowerCase() === raw.toLowerCase(),
    );
    if (exists) {
      setHunterFeedback('Bu kaynak zaten takip listenizde ekli.');
      return;
    }

    const next: IptvHunterSource[] = [
      {
        id: crypto.randomUUID(),
        label: cleanLabel,
        rawTarget: raw,
        enabled: true,
      },
      ...hunterSources,
    ];
    setHunterSources(next);
    saveIptvHunterSources(next);
    setNewSourceTarget('');
    setNewSourceLabel('');
    setHunterFeedback(`✓ "${cleanLabel}" kaynak listesine eklendi. Simdi tarayabilirsiniz.`);
  }

  const runHunterScanAll = useCallback(
    async (origin: 'manual' | 'auto') => {
      const activeSources = hunterSources.filter((s) => s.enabled);
      if (activeSources.length === 0) {
        if (origin === 'manual') {
          setHunterFeedback('Once taranacak bir Telegram kanali (@kanal) veya forum/raw linki ekleyin.');
        }
        return;
      }

      setIsHunting(true);
      if (origin === 'manual') {
        setHunterFeedback(`Kaynaklar taraniyor (0/${activeSources.length})...`);
      }

      const updatedHunterList = [...hunterSources];
      const allDiscovered: IptvServerEntry[] = [];

      for (let i = 0; i < activeSources.length; i += 1) {
        const src = activeSources[i];
        const res = await scrapeIptvHunterSource(src.rawTarget);
        const idxInFull = updatedHunterList.findIndex((x) => x.id === src.id);

        if (idxInFull >= 0) {
          updatedHunterList[idxInFull] = {
            ...updatedHunterList[idxInFull],
            lastScannedAt: Date.now(),
            lastFoundCount: res.servers.length,
            lastError: res.ok ? undefined : res.error,
          };
        }

        if (res.ok && res.servers.length > 0) {
          allDiscovered.push(...res.servers);
        }

        if (origin === 'manual') {
          setHunterFeedback(
            `Kaynaklar taraniyor (${i + 1}/${activeSources.length}) • Bulunan aday: ${
              allDiscovered.length
            }...`,
          );
        }
      }

      setHunterSources(updatedHunterList);
      saveIptvHunterSources(updatedHunterList);
      setLastAutoHuntTimestamp(Date.now());

      if (allDiscovered.length === 0) {
        setIsHunting(false);
        if (origin === 'manual') {
          setHunterFeedback('Taranan kaynaklarda yeni M3U veya Xtream hesabi bulunamadi.');
        }
        return;
      }

      // Tekillestir ve en yeni 28 adayi canli kapasite testinden gecir
      const uniqueCandidates: IptvServerEntry[] = [];
      const seen = new Set<string>();
      for (const c of allDiscovered) {
        const k = buildIptvServerKey(c);
        if (!seen.has(k)) {
          seen.add(k);
          uniqueCandidates.push(c);
        }
        if (uniqueCandidates.length >= 28) break;
      }

      if (origin === 'manual') {
        setHunterFeedback(
          `${uniqueCandidates.length} hesap yakalandi, canlilik ve doluluk testi yapiliyor...`,
        );
      }

      const verified = await batchVerifyServers(uniqueCandidates);
      const activeOnes = verified.filter(
        (s) => s.kind !== 'xtream' || Boolean(s.health?.active),
      );

      if (activeOnes.length > 0) {
        mergeDiscoveredServers(activeOnes, !selectedServerId);
      }

      setIsHunting(false);
      setHunterFeedback(
        `✓ Tarama tamamlandi: ${uniqueCandidates.length} aday test edildi, calisan ${activeOnes.length} sunucu havuza eklendi!`,
      );
    },
    [batchVerifyServers, hunterSources, mergeDiscoveredServers, selectedServerId],
  );

  // Oto-Avci aciksa ve son taramadan >30 dk gectiyse IPTV ekrani acildiginda arka planda tara
  useEffect(() => {
    if (!autoHuntEnabled) return;
    const enabledCount = hunterSources.filter((s) => s.enabled).length;
    if (enabledCount === 0) return;
    const elapsed = Date.now() - getLastAutoHuntTimestamp();
    if (elapsed >= 30 * 60 * 1000) {
      void runHunterScanAll('auto');
    }
  }, [autoHuntEnabled, hunterSources, runHunterScanAll]);

  async function handleRetestAllPool() {
    if (servers.length === 0 || isTestingPool) return;
    setIsTestingPool(true);
    const retested = await batchVerifyServers(servers);
    persistAndSetServers(() => retested);
    setIsTestingPool(false);
  }

  function handleCleanDeadServers() {
    persistAndSetServers((prev) =>
      prev.filter((s) => s.pinned || s.kind !== 'xtream' || s.health?.active !== false),
    );
  }

  function handleTogglePinServer(serverId: string) {
    persistAndSetServers((prev) =>
      prev.map((s) => (s.id === serverId ? { ...s, pinned: !s.pinned } : s)),
    );
  }

  function handleDeleteServer(serverId: string) {
    persistAndSetServers((prev) => prev.filter((s) => s.id !== serverId));
    if (selectedServerId === serverId) {
      const remaining = servers.filter((s) => s.id !== serverId);
      setSelectedServerId(remaining[0]?.id ?? '');
    }
  }

  // 3. Secili Sunucu veya M3U Listesinin Klasorlerini Yukle
  useEffect(() => {
    setFolders([]);
    setSelectedFolderId('');
    setItems([]);
    setRawM3uItemsByFolder({});
    setRawM3uAllItems([]);
    setCatalogError('');
    setFolderSearch('');
    setItemSearch('');

    if (!selectedServer) return;

    let cancelled = false;

    if (selectedServer.kind === 'xtream') {
      setIsLoadingFolders(true);
      void (async () => {
        const res = await fetchXtreamCategories(selectedServer, browseKind);
        if (cancelled) return;
        setIsLoadingFolders(false);
        if (!res.ok) {
          setCatalogError(res.error || 'Sunucu klasorleri alinamadi.');
          return;
        }
        const sorted = sortIptvFoldersWithTrPriority(res.categories, true);
        setFolders(sorted);
        if (sorted[0]) {
          setSelectedFolderId(sorted[0].id);
        }
      })();
    } else {
      setIsLoadingFolders(true);
      void (async () => {
        let rawContent = selectedServer.localM3uContent || '';
        if (!rawContent && selectedServer.m3uUrl) {
          const remote = await fetchRemoteRawM3uText(selectedServer.m3uUrl);
          if (cancelled) return;
          if (!remote.ok) {
            setIsLoadingFolders(false);
            setCatalogError(remote.error || 'M3U listesi indirilemedi.');
            return;
          }
          rawContent = remote.content;
        }
        if (cancelled) return;
        const parsed = parseRawM3uToFoldersAndItems(rawContent);
        setIsLoadingFolders(false);
        setFolders(parsed.folders);
        setRawM3uItemsByFolder(parsed.itemsByFolder);
        setRawM3uAllItems(parsed.allItems);
        if (parsed.folders[0]) {
          setSelectedFolderId(parsed.folders[0].id);
        }
      })();
    }

    return () => {
      cancelled = true;
    };
  }, [selectedServer, browseKind]);

  // 4. Secili Klasordeki Icerikleri Yukle (Xtream veya Ham M3U)
  useEffect(() => {
    if (!selectedServer || !selectedFolderId) {
      setItems([]);
      return;
    }

    if (selectedServer.kind !== 'xtream') {
      if (selectedFolderId === '__all__') {
        setItems(rawM3uAllItems.slice(0, 500));
      } else {
        setItems(rawM3uItemsByFolder[selectedFolderId] ?? []);
      }
      return;
    }

    let cancelled = false;
    setIsLoadingItems(true);
    setCatalogError('');

    void (async () => {
      const res = await fetchXtreamCategoryItems(selectedServer, browseKind, selectedFolderId);
      if (cancelled) return;
      setIsLoadingItems(false);
      if (!res.ok) {
        setCatalogError(res.error || 'Klasor icerikleri okunamadi.');
        setItems([]);
        return;
      }
      setItems(res.items);
    })();

    return () => {
      cancelled = true;
    };
  }, [browseKind, rawM3uAllItems, rawM3uItemsByFolder, selectedFolderId, selectedServer]);

  const visibleServersInPool = useMemo(
    () =>
      hideDeadServers
        ? servers.filter((s) => s.pinned || s.kind !== 'xtream' || s.health?.active !== false)
        : servers,
    [hideDeadServers, servers],
  );

  const visibleFolders = useMemo(() => {
    const ordered = sortIptvFoldersWithTrPriority(folders, prioritizeTrFolders);
    const q = normalizeSearchText(folderSearch);
    if (!q) return ordered;
    return ordered.filter((f) => normalizeSearchText(f.name).includes(q));
  }, [folderSearch, folders, prioritizeTrFolders]);

  const visibleItems = useMemo(() => {
    const q = normalizeSearchText(itemSearch);
    if (!q) {
      return items;
    }
    // Ham M3U listesinde arama yapiliyorsa tum klasorlerde birden ara!
    const pool =
      selectedServer && selectedServer.kind !== 'xtream' && rawM3uAllItems.length > 0
        ? rawM3uAllItems
        : items;
    return pool.filter((item) => normalizeSearchText(item.name).includes(q)).slice(0, 300);
  }, [itemSearch, items, rawM3uAllItems, selectedServer]);

  const seriesSeasonsMap = useMemo(() => {
    const map = new Map<number, IptvSeriesEpisode[]>();
    for (const ep of seriesEpisodes) {
      const arr = map.get(ep.season) ?? [];
      arr.push(ep);
      map.set(ep.season, arr);
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [seriesEpisodes]);

  function handleOpenItem(item: IptvCatalogItem) {
    if (item.kind === 'series' && item.seriesId && selectedServer?.kind === 'xtream') {
      setActiveSeriesCard(item);
      setSeriesEpisodes([]);
      setSeriesPlot(item.plot || '');
      setIsLoadingEpisodes(true);

      void (async () => {
        const res = await fetchXtreamSeriesEpisodes(selectedServer, item.seriesId!);
        setIsLoadingEpisodes(false);
        if (res.info?.plot) setSeriesPlot(res.info.plot);
        setSeriesEpisodes(res.episodes);
        if (res.episodes[0]) {
          setSelectedSeason(res.episodes[0].season);
        }
      })();
      return;
    }

    const playableUrls = prepareIptvStreamUrlsForPlayer(item.streamUrl, item.fallbackTsUrl);
    if (playableUrls.length === 0) return;

    onLaunchIptvPlayback({
      title: item.name,
      urls: playableUrls,
      isVod: item.kind === 'vod',
      poster: item.poster || undefined,
    });
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      {/* Ust Navigasyon: Canli TV | Sinema | IPTV (Tamamen Ayri 3 Ekran) */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/90 bg-zinc-950/95 px-3 py-2.5 sm:px-6">
        <div className="mx-auto flex max-w-[1650px] flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-xl border border-zinc-800 bg-black p-1">
              <button
                type="button"
                onClick={onSwitchToLiveTv}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-zinc-300 transition hover:bg-zinc-900 hover:text-white"
              >
                📺 Canli TV
              </button>
              <button
                type="button"
                onClick={onSwitchToCinema}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-purple-300 transition hover:bg-zinc-900 hover:text-purple-200"
              >
                🎬 Sinema
              </button>
              <button
                type="button"
                className="rounded-lg bg-emerald-400 px-3 py-1.5 text-xs font-bold text-zinc-950 shadow-sm"
              >
                📡 IPTV ({servers.length})
              </button>
            </div>

            {onResumeActivePlayer && hasActiveIptvSession && (
              <button
                type="button"
                onClick={onResumeActivePlayer}
                className="rounded-xl border border-cyan-400/60 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-100 transition hover:border-cyan-300"
              >
                ▶ Oynaticiya Don
              </button>
            )}
          </div>

          <p className="hidden text-xs text-zinc-400 lg:block">
            Canli TV ve Sinema arsivinden %100 bagimsiz M3U / Xtream Klasor Gezgini &amp; Kaynak Avcisi
          </p>
        </div>
      </header>

      {/* Ana Govde: Sol Sunucu & Avci Paneli + Sag Klasor/Katalog Gezgini */}
      <div className="mx-auto grid max-w-[1650px] grid-cols-1 gap-4 px-3 py-4 sm:px-6 lg:grid-cols-[370px_minmax(0,1fr)]">
        {/* SOL SUTUN: Hizli M3U Ac + Sunucu Havuzu + Telegram/Forum Oto-Avcisi */}
        <aside className="space-y-3">
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-zinc-800 bg-black p-1 text-xs">
            <button
              type="button"
              onClick={() => setLeftTab('pool')}
              className={`rounded-lg px-2 py-1.5 font-semibold transition ${
                leftTab === 'pool'
                  ? 'bg-emerald-400 text-zinc-950'
                  : 'text-zinc-300 hover:bg-zinc-900'
              }`}
            >
              📡 Sunucular ({servers.length})
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('hunter')}
              className={`rounded-lg px-2 py-1.5 font-semibold transition ${
                leftTab === 'hunter'
                  ? 'bg-emerald-400 text-zinc-950'
                  : 'text-zinc-300 hover:bg-zinc-900'
              }`}
            >
              🤖 Oto-Avci ({hunterSources.length})
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('favorites')}
              className={`rounded-lg px-2 py-1.5 font-semibold transition ${
                leftTab === 'favorites'
                  ? 'bg-emerald-400 text-zinc-950'
                  : 'text-zinc-300 hover:bg-zinc-900'
              }`}
            >
              ★ Favori ({iptvFavorites.length})
            </button>
          </div>

          {/* SOL SEKME 1: DENK GELDIGIN M3U / XTREAM YAPISTIR & SUNUCU HAVUZU */}
          {leftTab === 'pool' && (
            <div className="space-y-3">
              <form
                onSubmit={(e) => void handleAnalyzePaste(e)}
                className="space-y-2 rounded-xl border border-emerald-500/35 bg-zinc-900/70 p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-emerald-200">
                    ⚡ Denk Geldigin M3U / Hesabi Ac
                  </span>
                  <label className="cursor-pointer rounded-lg border border-zinc-700 bg-black px-2 py-1 text-[11px] font-semibold text-zinc-200 hover:border-emerald-400">
                    📂 .M3U Dosya
                    <input
                      type="file"
                      accept=".m3u,.m3u8,.txt"
                      onChange={(e) => void handleLocalM3uFileUpload(e)}
                      className="hidden"
                    />
                  </label>
                </div>

                <textarea
                  rows={3}
                  value={pasteInput}
                  onChange={(e) => setPasteInput(e.target.value)}
                  placeholder={
                    'get.php?... M3U linki, uzak .m3u adresi veya kopyaladigin Telegram mesajini (Host + User + Pass) yapistir...'
                  }
                  className="w-full resize-y rounded-lg border border-zinc-700 bg-black p-2 text-[11.5px] text-zinc-100 outline-none focus:border-emerald-400"
                />

                <button
                  type="submit"
                  disabled={isAnalyzingPaste || !pasteInput.trim()}
                  className="w-full rounded-lg bg-emerald-400 py-2 text-xs font-bold text-zinc-950 transition hover:bg-emerald-300 disabled:opacity-50"
                >
                  {isAnalyzingPaste ? 'Sunucu Test Ediliyor...' : '🔍 Analiz Et, Test Et & Klasorleri Ac'}
                </button>

                {pasteFeedback && (
                  <p className="text-[11px] leading-snug text-emerald-200">{pasteFeedback}</p>
                )}
              </form>

              {/* Sunucu Havuzu Listesi */}
              <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-bold text-zinc-200">Sunucu &amp; Liste Havuzum</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isTestingPool || servers.length === 0}
                      onClick={() => void handleRetestAllPool()}
                      className="rounded border border-zinc-700 bg-black px-2 py-0.5 text-[10.5px] text-cyan-200 hover:border-cyan-400 disabled:opacity-50"
                    >
                      {isTestingPool ? 'Test...' : '↻ Test Et'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setHideDeadServers((v) => !v)}
                      className={`rounded border px-2 py-0.5 text-[10.5px] ${
                        hideDeadServers
                          ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
                          : 'border-zinc-700 bg-black text-zinc-400'
                      }`}
                    >
                      {hideDeadServers ? 'Sadece Aktif' : 'Tumu'}
                    </button>
                    {servers.some((s) => s.kind === 'xtream' && s.health?.active === false) && (
                      <button
                        type="button"
                        onClick={handleCleanDeadServers}
                        className="rounded border border-zinc-700 bg-black px-2 py-0.5 text-[10.5px] text-rose-300 hover:border-rose-400"
                        title="Sabitlenmemis kapali sunuculari temizle"
                      >
                        🧹 Temizle
                      </button>
                    )}
                  </div>
                </div>

                {visibleServersInPool.length === 0 ? (
                  <p className="py-5 text-center text-[11px] text-zinc-500">
                    Henuz IPTV sunucusu veya M3U listesi eklenmedi. Yukariya link yapistirabilir veya
                    &quot;🤖 Oto-Avci&quot; sekmesinden Telegram/Forum kaynagi tarayabilirsiniz.
                  </p>
                ) : (
                  <div className="max-h-[56vh] space-y-1.5 overflow-y-auto pr-1">
                    {visibleServersInPool.map((srv) => {
                      const isSelected = srv.id === selectedServerId;
                      const badge =
                        srv.kind === 'xtream'
                          ? getServerCapacityBadge(srv.health)
                          : {
                              label: srv.kind === 'local-m3u' ? '📂 Yerel M3U' : '🔗 Uzak M3U',
                              tone: 'cyan' as const,
                            };

                      return (
                        <div
                          key={srv.id}
                          onClick={() => setSelectedServerId(srv.id)}
                          className={`cursor-pointer rounded-xl border p-2.5 transition ${
                            isSelected
                              ? 'border-emerald-400 bg-emerald-950/25'
                              : 'border-zinc-800 bg-black/80 hover:border-zinc-600'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <p className="min-w-0 flex-1 break-words text-xs font-bold text-white">
                              {srv.pinned ? '📌 ' : ''}
                              {srv.name}
                            </p>
                            <div
                              className="flex shrink-0 items-center gap-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => handleTogglePinServer(srv.id)}
                                className={`rounded px-1.5 py-0.5 text-[11px] ${
                                  srv.pinned
                                    ? 'text-amber-300'
                                    : 'text-zinc-500 hover:text-zinc-200'
                                }`}
                                title={srv.pinned ? 'Sabitlemeyi kaldir' : 'Bu sunucuyu ustte sabitle'}
                              >
                                📌
                              </button>
                              {buildXtreamM3uDownloadUrl(srv) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    void navigator.clipboard?.writeText(
                                      buildXtreamM3uDownloadUrl(srv),
                                    );
                                  }}
                                  className="rounded px-1.5 py-0.5 text-[11px] text-zinc-400 hover:text-cyan-200"
                                  title="Tam M3U adresini panoya kopyala"
                                >
                                  📋
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteServer(srv.id)}
                                className="rounded px-1.5 py-0.5 text-[11px] text-zinc-500 hover:text-rose-300"
                                title="Havuzdan sil"
                              >
                                ✕
                              </button>
                            </div>
                          </div>

                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span
                              className={`rounded border px-1.5 py-0.5 font-bold ${
                                badge.tone === 'emerald'
                                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                                  : badge.tone === 'cyan'
                                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                                  : badge.tone === 'amber'
                                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                                  : badge.tone === 'rose'
                                  ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                                  : 'border-zinc-700 bg-zinc-900 text-zinc-400'
                              }`}
                            >
                              {badge.label}
                            </span>

                            {srv.kind === 'xtream' && srv.health?.expAtMs && (
                              <span className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-zinc-300">
                                Bitis: {formatIptvExpiryDate(srv.health.expAtMs)}
                              </span>
                            )}

                            {srv.sourceLabel && (
                              <span className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-zinc-400">
                                {srv.sourceLabel}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SOL SEKME 2: TELEGRAM & FORUM OTOMATIK KAYNAK AVCISI */}
          {leftTab === 'hunter' && (
            <div className="space-y-3 rounded-xl border border-cyan-500/35 bg-zinc-900/70 p-3 text-xs">
              <div>
                <p className="font-bold text-cyan-200">
                  🤖 Telegram &amp; Forum / Raw Kaynak Takibi
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-400">
                  Acik Telegram kanallarini (<code className="text-cyan-200">@kanaladi</code> veya{' '}
                  <code className="text-cyan-200">t.me/kanaladi</code>), Pastebin/Rentry/GitHub veya
                  acik forum sayfalarini ekleyin. Sistem paylasilan M3U ve Xtream hesaplarini otomatik
                  ayiklayip bos/calisanlari Sunucu Havuzunuza ceker.
                </p>
              </div>

              <form onSubmit={handleAddHunterSource} className="space-y-1.5">
                <input
                  type="text"
                  value={newSourceTarget}
                  onChange={(e) => setNewSourceTarget(e.target.value)}
                  placeholder="@telegram_kanali, https://t.me/... veya forum/raw URL"
                  className="w-full rounded-lg border border-zinc-700 bg-black px-2.5 py-2 text-xs text-zinc-100 outline-none focus:border-cyan-400"
                />
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newSourceLabel}
                    onChange={(e) => setNewSourceLabel(e.target.value)}
                    placeholder="Kisa Etiket (opsiyonel)"
                    className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-black px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
                  />
                  <button
                    type="submit"
                    disabled={!newSourceTarget.trim()}
                    className="rounded-lg bg-cyan-400 px-3 py-1.5 text-xs font-bold text-zinc-950 hover:bg-cyan-300 disabled:opacity-50"
                  >
                    + Kaynak Ekle
                  </button>
                </div>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-2.5">
                <button
                  type="button"
                  disabled={isHunting || hunterSources.length === 0}
                  onClick={() => void runHunterScanAll('manual')}
                  className="flex-1 rounded-lg bg-emerald-400 px-3 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-300 disabled:opacity-50"
                >
                  {isHunting ? 'Kaynaklar Taraniyor...' : '🔄 Kaynaklari Simdi Tara & Test Et'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const next = !autoHuntEnabled;
                    setAutoHuntEnabledState(next);
                    setIptvAutoHuntEnabled(next);
                  }}
                  className={`rounded-lg border px-2.5 py-2 text-[11px] font-semibold ${
                    autoHuntEnabled
                      ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-100'
                      : 'border-zinc-700 bg-black text-zinc-400'
                  }`}
                  title="IPTV ekranina girdiginizde son taramadan 30 dk gectiyse arka planda otomatik yeniler"
                >
                  Oto: {autoHuntEnabled ? 'Acik' : 'Kapali'}
                </button>
              </div>

              {hunterFeedback && (
                <p className="rounded-lg border border-cyan-500/30 bg-black/80 px-2.5 py-1.5 text-[11px] text-cyan-200">
                  {hunterFeedback}
                </p>
              )}

              {hunterSources.length > 0 && (
                <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                  {hunterSources.map((src) => (
                    <div
                      key={src.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-black/80 px-2.5 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-white">{src.label}</p>
                        <p className="truncate text-[10px] text-zinc-500">{src.rawTarget}</p>
                        {src.lastError ? (
                          <p className="truncate text-[10px] text-rose-300">{src.lastError}</p>
                        ) : typeof src.lastFoundCount === 'number' ? (
                          <p className="text-[10px] text-emerald-300">
                            Son tarama: {src.lastFoundCount} aday bulundu
                          </p>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            const next = hunterSources.map((x) =>
                              x.id === src.id ? { ...x, enabled: !x.enabled } : x,
                            );
                            setHunterSources(next);
                            saveIptvHunterSources(next);
                          }}
                          className={`rounded border px-2 py-0.5 text-[10px] ${
                            src.enabled
                              ? 'border-emerald-500/50 text-emerald-200'
                              : 'border-zinc-700 text-zinc-500'
                          }`}
                        >
                          {src.enabled ? 'Aktif' : 'Pasif'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = hunterSources.filter((x) => x.id !== src.id);
                            setHunterSources(next);
                            saveIptvHunterSources(next);
                          }}
                          className="rounded border border-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-rose-400 hover:text-rose-300"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SOL SEKME 3: BAGIMSIZ IPTV FAVORILERI */}
          {leftTab === 'favorites' && (
            <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 text-xs">
              <p className="font-bold text-amber-200">
                ★ IPTV Favorilerim (Canli TV &amp; Sinema&apos;dan Bagimsiz)
              </p>
              {iptvFavorites.length === 0 ? (
                <p className="py-5 text-center text-[11px] text-zinc-500">
                  Sagdaki IPTV katalogunda begendiginiz film veya kanallarin ☆ yildizina basarak buraya
                  sabitleyebilirsiniz.
                </p>
              ) : (
                <div className="max-h-[65vh] space-y-1.5 overflow-y-auto pr-1">
                  {iptvFavorites.map((fav) => (
                    <div
                      key={fav.favKey}
                      className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-black/85 p-2"
                    >
                      <div
                        onClick={() => {
                          const urls = prepareIptvStreamUrlsForPlayer(
                            fav.streamUrl,
                            fav.fallbackTsUrl,
                          );
                          onLaunchIptvPlayback({
                            title: fav.name,
                            urls,
                            isVod: fav.kind === 'vod',
                            poster: fav.poster || undefined,
                          });
                        }}
                        className="min-w-0 flex-1 cursor-pointer"
                      >
                        <p className="truncate font-semibold text-white">▶ {fav.name}</p>
                        <p className="truncate text-[10px] text-zinc-400">
                          {fav.kind === 'vod' ? '🎬 VOD' : '📺 Canli'} • {fav.ext.toUpperCase()} •{' '}
                          {fav.serverName}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIptvFavorites(toggleIptvFavoriteItem(fav))}
                        className="rounded px-1.5 py-0.5 text-xs text-amber-300 hover:bg-zinc-900"
                        title="Favorilerden cikar"
                      >
                        ★
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </aside>

        {/* SAG SUTUN: TIKLANABILIR KLASOR, FILM, DIZI & CANLI KANAL GEZGINI */}
        <section className="min-w-0 space-y-3 rounded-2xl border border-zinc-800/90 bg-zinc-900/40 p-3 sm:p-4">
          {!selectedServer ? (
            <div className="flex min-h-[420px] flex-col items-center justify-center p-6 text-center">
              <p className="text-3xl">📡</p>
              <h2 className="mt-2 text-base font-bold text-white sm:text-lg">
                IPTV Klasor &amp; VOD Gezgini Hazir
              </h2>
              <p className="mt-1 max-w-md text-xs leading-relaxed text-zinc-400">
                Soldaki kutuya herhangi bir <strong>.m3u</strong> linki,{' '}
                <strong>get.php?username=...</strong> adresi veya Telegram/Forum{' '}
                <strong>Host + User + Pass</strong> mesaji yapistirin; dev dosyalar indirilmeden
                klasorler burada tiklanabilir olarak acilir.
              </p>
            </div>
          ) : (
            <>
              {/* Secili Sunucu Ust Bar & Tur Secimi (Filmler | Diziler | Canli Kanallar) */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-extrabold text-white sm:text-base">
                    📡 {selectedServer.name}
                  </h2>
                  <p className="text-[11px] text-zinc-400">
                    {selectedServer.kind === 'xtream'
                      ? 'Hizli Xtream API Klasor Modu (Veritabani sisirmez)'
                      : `M3U Klasor Modu (${rawM3uAllItems.length} kayit)`}
                  </p>
                </div>

                {selectedServer.kind === 'xtream' && (
                  <div className="flex items-center gap-1 rounded-xl border border-zinc-800 bg-black p-1 text-xs">
                    {(
                      [
                        { key: 'vod', label: '🎬 VOD Filmler' },
                        { key: 'series', label: '📚 Diziler' },
                        { key: 'live', label: '📺 Canli Kanallar' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.key}
                        type="button"
                        onClick={() => setBrowseKind(mode.key)}
                        className={`rounded-lg px-3 py-1.5 font-bold transition ${
                          browseKind === mode.key
                            ? 'bg-emerald-400 text-zinc-950'
                            : 'text-zinc-300 hover:bg-zinc-900'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Klasor Arama + TR Oncelik + Icerik Arama Satiri */}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={folderSearch}
                  onChange={(e) => setFolderSearch(e.target.value)}
                  placeholder="Klasor filtrele (orn: Dublaj, 2026, Spor)..."
                  className="w-52 rounded-xl border border-zinc-800 bg-black px-3 py-1.5 text-xs text-zinc-100 outline-none focus:border-emerald-400"
                />

                <button
                  type="button"
                  onClick={() => setPrioritizeTrFolders((v) => !v)}
                  className={`rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                    prioritizeTrFolders
                      ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-100'
                      : 'border-zinc-800 bg-black text-zinc-400'
                  }`}
                >
                  🇹🇷 TR Klasorler Ustte
                </button>

                <input
                  type="search"
                  value={itemSearch}
                  onChange={(e) => setItemSearch(e.target.value)}
                  placeholder={
                    selectedServer.kind === 'xtream'
                      ? 'Secili klasorde film / dizi / kanal ara...'
                      : 'Tum M3U listesinde aninda ara...'
                  }
                  className="min-w-[200px] flex-1 rounded-xl border border-zinc-800 bg-black px-3 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
                />
              </div>

              {/* Klasor / Kategori Haplari */}
              {isLoadingFolders ? (
                <p className="py-4 text-xs text-emerald-300">Sunucu klasorleri okunuyor...</p>
              ) : (
                folders.length > 0 && (
                  <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-zinc-800/80 bg-black/60 p-2">
                    {selectedServer.kind !== 'xtream' && (
                      <button
                        type="button"
                        onClick={() => setSelectedFolderId('__all__')}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                          selectedFolderId === '__all__'
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white'
                        }`}
                      >
                        Tum Liste ({rawM3uAllItems.length})
                      </button>
                    )}

                    {visibleFolders.map((folder) => {
                      const active = folder.id === selectedFolderId;
                      return (
                        <button
                          key={folder.id}
                          type="button"
                          onClick={() => setSelectedFolderId(folder.id)}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                            active
                              ? 'border-emerald-400 bg-emerald-500/25 text-emerald-100'
                              : folder.isTurkishPriority
                              ? 'border-cyan-500/35 bg-cyan-950/30 text-cyan-100 hover:border-cyan-400'
                              : 'border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:border-zinc-600 hover:text-white'
                          }`}
                        >
                          {folder.name}
                        </button>
                      );
                    })}
                  </div>
                )
              )}

              {catalogError && (
                <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {catalogError}
                </p>
              )}

              {/* Tiklanabilir Icerik Izgarasi */}
              {isLoadingItems ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
                  {Array.from({ length: 10 }).map((_, idx) => (
                    <div
                      key={`iptv-skel-${idx}`}
                      className="h-44 animate-pulse rounded-xl border border-zinc-800 bg-zinc-900/60"
                    />
                  ))}
                </div>
              ) : visibleItems.length === 0 ? (
                <p className="py-10 text-center text-xs text-zinc-500">
                  Bu klasorde gosterilecek icerik bulunamadi.
                </p>
              ) : (
                <div
                  className={
                    browseKind === 'live' && selectedServer.kind === 'xtream'
                      ? 'grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3'
                      : 'grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5'
                  }
                >
                  {visibleItems.map((item) => {
                    const favKey = `${item.kind}:${item.streamUrl || item.id}`;
                    const isFav = favoriteKeySet.has(favKey);
                    const extUpper = (item.ext || 'm3u8').toUpperCase();

                    // Canli Kanal Kompakt Satir Karti
                    if (item.kind === 'live') {
                      return (
                        <div
                          key={item.id}
                          onClick={() => handleOpenItem(item)}
                          className="flex cursor-pointer items-center justify-between gap-2.5 rounded-xl border border-zinc-800 bg-black/80 p-2.5 transition hover:border-emerald-400/80"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900">
                              {item.poster ? (
                                <img
                                  src={item.poster}
                                  alt=""
                                  loading="lazy"
                                  className="h-full w-full object-contain"
                                  onError={(ev) => {
                                    (ev.currentTarget as HTMLImageElement).style.display = 'none';
                                  }}
                                />
                              ) : (
                                <span className="text-sm">📺</span>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="line-clamp-2 text-xs font-bold text-white">
                                {item.name}
                              </p>
                              {item.group && (
                                <p className="truncate text-[10px] text-zinc-500">{item.group}</p>
                              )}
                            </div>
                          </div>

                          <div
                            className="flex shrink-0 items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setIptvFavorites(
                                  toggleIptvFavoriteItem({
                                    favKey,
                                    name: item.name,
                                    poster: item.poster,
                                    kind: 'live',
                                    ext: item.ext,
                                    streamUrl: item.streamUrl,
                                    fallbackTsUrl: item.fallbackTsUrl,
                                    serverName: selectedServer.name,
                                  }),
                                )
                              }
                              className={`rounded px-1.5 py-1 text-xs ${
                                isFav ? 'text-amber-400' : 'text-zinc-500 hover:text-amber-300'
                              }`}
                            >
                              {isFav ? '★' : '☆'}
                            </button>
                            {canCastToTv && (
                              <button
                                type="button"
                                onClick={() => {
                                  const urls = prepareIptvStreamUrlsForPlayer(
                                    item.streamUrl,
                                    item.fallbackTsUrl,
                                  );
                                  onCastIptvStreamToTv({ urls, title: item.name });
                                }}
                                className="rounded border border-emerald-500/50 bg-emerald-500/15 px-2 py-1 text-[11px] font-semibold text-emerald-200"
                                title="TV ekranina gonder"
                              >
                                📺
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    }

                    // VOD Film veya Dizi Poster Karti
                    return (
                      <article
                        key={item.id}
                        onClick={() => handleOpenItem(item)}
                        className="group flex cursor-pointer flex-col overflow-hidden rounded-xl border border-zinc-800 bg-black/80 transition hover:-translate-y-0.5 hover:border-emerald-400/80"
                      >
                        <div
                          className={`relative aspect-[2/3] w-full overflow-hidden bg-gradient-to-br ${getPosterFallbackGradient(
                            item.name,
                          )}`}
                        >
                          {item.poster ? (
                            <img
                              src={item.poster}
                              alt={item.name}
                              loading="lazy"
                              className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                              onError={(ev) => {
                                (ev.currentTarget as HTMLImageElement).style.display = 'none';
                              }}
                            />
                          ) : (
                            <div className="flex h-full flex-col items-center justify-center p-3 text-center">
                              <span className="text-2xl">
                                {item.kind === 'series' ? '📚' : '🎬'}
                              </span>
                              <span className="mt-2 line-clamp-3 text-xs font-bold text-white/90">
                                {item.name}
                              </span>
                            </div>
                          )}

                          <div className="absolute inset-x-2 top-2 flex items-start justify-between gap-1">
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[9.5px] font-extrabold ${
                                extUpper === 'MP4'
                                  ? 'border-emerald-400/60 bg-zinc-950/90 text-emerald-300'
                                  : extUpper === 'MKV'
                                  ? 'border-amber-400/60 bg-zinc-950/90 text-amber-200'
                                  : 'border-cyan-400/60 bg-zinc-950/90 text-cyan-200'
                              }`}
                              title={
                                extUpper === 'MKV'
                                  ? 'MKV kapsayici (AC3/DTS ses varsa bazi tarayicilarda sessiz olabilir)'
                                  : 'Tarayici ve TV uyumlu'
                              }
                            >
                              {item.kind === 'series' ? 'DIZI' : extUpper}
                            </span>

                            {item.kind === 'vod' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setIptvFavorites(
                                    toggleIptvFavoriteItem({
                                      favKey,
                                      name: item.name,
                                      poster: item.poster,
                                      kind: 'vod',
                                      ext: item.ext,
                                      streamUrl: item.streamUrl,
                                      serverName: selectedServer.name,
                                    }),
                                  );
                                }}
                                className={`rounded bg-zinc-950/85 px-1.5 py-0.5 text-xs ${
                                  isFav ? 'text-amber-400' : 'text-zinc-400 hover:text-amber-300'
                                }`}
                              >
                                {isFav ? '★' : '☆'}
                              </button>
                            )}
                          </div>

                          {item.rating && (
                            <span className="absolute bottom-2 left-2 rounded border border-amber-400/40 bg-zinc-950/90 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                              ★ {item.rating}
                            </span>
                          )}

                          {canCastToTv && item.kind === 'vod' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const urls = prepareIptvStreamUrlsForPlayer(item.streamUrl);
                                onCastIptvStreamToTv({ urls, title: item.name });
                              }}
                              className="absolute bottom-2 right-2 rounded border border-emerald-400/60 bg-zinc-950/90 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/20"
                              title="TV ekraninda ac"
                            >
                              📺 TV
                            </button>
                          )}
                        </div>

                        <div className="p-2.5">
                          <p className="line-clamp-2 text-xs font-semibold leading-snug text-zinc-100 group-hover:text-white">
                            {item.name}
                          </p>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Xtream Dizi Sezon & Bolum Secim Modali */}
      {activeSeriesCard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-6"
          onClick={() => setActiveSeriesCard(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-700 bg-zinc-950 text-zinc-100 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
              <div className="min-w-0">
                <h3 className="truncate text-base font-bold text-white">
                  📚 {activeSeriesCard.name}
                </h3>
                {activeSeriesCard.genre && (
                  <p className="text-[11px] text-zinc-400">{activeSeriesCard.genre}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setActiveSeriesCard(null)}
                className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:text-white"
              >
                ✕ Kapat
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
              {seriesPlot && <p className="leading-relaxed text-zinc-300">{seriesPlot}</p>}

              {isLoadingEpisodes ? (
                <p className="py-6 text-center text-emerald-300">Sezon ve bolumler yukleniyor...</p>
              ) : seriesSeasonsMap.length === 0 ? (
                <p className="py-6 text-center text-zinc-500">Bu dizi icin bolum bulunamadi.</p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {seriesSeasonsMap.map(([sNum, eps]) => (
                      <button
                        key={`iptv-s-${sNum}`}
                        type="button"
                        onClick={() => setSelectedSeason(sNum)}
                        className={`rounded-lg border px-3 py-1 font-bold transition ${
                          selectedSeason === sNum
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {sNum}. Sezon ({eps.length})
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    {(
                      seriesSeasonsMap.find(([sNum]) => sNum === selectedSeason)?.[1] ??
                      seriesSeasonsMap[0][1]
                    ).map((ep) => (
                      <div
                        key={ep.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2 hover:border-emerald-400/60"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-bold text-white">
                            S{String(ep.season).padStart(2, '0')}E
                            {String(ep.episode).padStart(2, '0')} • {ep.title}
                          </span>
                          <span className="ml-2 rounded border border-zinc-700 bg-black px-1.5 py-0.5 text-[10px] uppercase text-zinc-400">
                            {ep.ext}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const urls = prepareIptvStreamUrlsForPlayer(ep.streamUrl);
                              const fullTitle = `${activeSeriesCard.name} • S${String(
                                ep.season,
                              ).padStart(2, '0')}E${String(ep.episode).padStart(2, '0')}`;
                              setActiveSeriesCard(null);
                              onLaunchIptvPlayback({
                                title: fullTitle,
                                urls,
                                isVod: true,
                                poster: activeSeriesCard.poster || undefined,
                              });
                            }}
                            className="rounded-lg bg-emerald-400 px-3 py-1.5 text-xs font-bold text-zinc-950 hover:bg-emerald-300"
                          >
                            ▶ Izle
                          </button>
                          {canCastToTv && (
                            <button
                              type="button"
                              onClick={() => {
                                const urls = prepareIptvStreamUrlsForPlayer(ep.streamUrl);
                                onCastIptvStreamToTv({
                                  urls,
                                  title: `${activeSeriesCard.name} S${ep.season}E${ep.episode}`,
                                });
                              }}
                              className="rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-200"
                            >
                              📺 TV
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
