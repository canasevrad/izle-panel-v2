import {
  type CSSProperties,
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { getPosterFallbackGradient } from '../utils/cinemaHelpers';
import {
  detectClientOsPlatform,
  launchStreamInExternalPlayer,
} from '../utils/externalPlayerLauncher';
import { normalizeSearchText } from '../utils/favorites';
import {
  prepareIptvStreamUrlsForPlayer,
  type IptvServerEntry,
} from '../utils/iptvHelpers';
import {
  fetchSecretNightDiscoverFeed,
  fetchSecretVodFullDescription,
  findPlayableIptvStreamsForSecretMovie,
  getSavedCustomTmdbApiKey,
  getSecretAutoLockOnTabBlur,
  hasSecretNightPinConfigured,
  loadCachedSecretVodPool,
  loadSecretSavedVods,
  saveCachedSecretVodPool,
  scanIptvPoolForSecretAdultVods,
  secretVodRuntimeCache,
  setSavedCustomTmdbApiKey,
  setSecretAutoLockOnTabBlur,
  setupSecretNightPin,
  toggleSecretSavedVod,
  verifySecretNightPin,
  type SecretDiscoverFlavor,
  type SecretDiscoverMovieItem,
  type SecretSavedVodEntry,
  type SecretServerVodCandidate,
  type SecretVaultTab,
  type SecretVodContentMeta,
} from '../utils/secretVodHelpers';
import { isRemoteBackKey } from '../utils/tvEnvironment';

type SecretVodVaultModalProps = {
  isOpen: boolean;
  isUnlocked: boolean;
  servers: IptvServerEntry[];
  canCastToTv: boolean;
  onUnlockSuccess: () => void;
  onCloseKeepUnlocked: () => void;
  onLockAndClose: () => void;
  onPlaySecretStream: (params: {
    title: string;
    urls: string[];
    poster?: string;
  }) => void;
  onCastSecretStreamToTv: (params: {
    urls: string[];
    title: string;
  }) => void;
};

export function SecretVodVaultModal({
  isOpen,
  isUnlocked,
  servers,
  canCastToTv,
  onUnlockSuccess,
  onCloseKeepUnlocked,
  onLockAndClose,
  onPlaySecretStream,
  onCastSecretStreamToTv,
}: SecretVodVaultModalProps) {
  const clientOs = useMemo(() => detectClientOsPlatform(), []);

  // PIN Kilit Durumlari
  const [hasPinSetup, setHasPinSetup] = useState<boolean>(() => hasSecretNightPinConfigured());
  const [pinInput, setPinInput] = useState('');
  const [pinConfirmInput, setPinConfirmInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [autoLockOnBlur, setAutoLockOnBlurState] = useState<boolean>(() =>
    getSecretAutoLockOnTabBlur(),
  );
  const [isPinSettingsOpen, setIsPinSettingsOpen] = useState(false);
  const [tmdbKeyDraft, setTmdbKeyDraft] = useState<string>(() => getSavedCustomTmdbApiKey());
  const [settingsNotice, setSettingsNotice] = useState('');

  // Sekme & Sunucu Gizli VOD Tarama Durumlari (Oturum Bellek Onbellegi + Sifreli Yerel Onbellek Destekli!)
  const [activeTab, setActiveTabState] = useState<SecretVaultTab>(
    () => secretVodRuntimeCache.activeTab,
  );
  const [isScanningPool, setIsScanningPool] = useState(false);
  const [scanProgressText, setScanProgressTextState] = useState<string>(
    () => secretVodRuntimeCache.scanProgressText,
  );
  const [poolCandidates, setPoolCandidatesState] = useState<SecretServerVodCandidate[]>(
    () => secretVodRuntimeCache.poolCandidates,
  );
  const [matchedServerCount, setMatchedServerCountState] = useState<number>(
    () => secretVodRuntimeCache.matchedServerCount,
  );
  const [selectedServerFilter, setSelectedServerFilterState] = useState<string>(
    () => secretVodRuntimeCache.selectedServerFilter,
  );
  const [poolSearchQuery, setPoolSearchQueryState] = useState<string>(
    () => secretVodRuntimeCache.poolSearchQuery,
  );
  const [gridRenderLimit, setGridRenderLimitState] = useState<number>(
    () => secretVodRuntimeCache.gridRenderLimit,
  );

  // Ne Izlesem Tarzi Rastgele Vitrin (Spotlight) & Icerik Anlatici Durumlari
  const [spotlightCandidate, setSpotlightCandidateState] =
    useState<SecretServerVodCandidate | null>(() => secretVodRuntimeCache.spotlightCandidate);
  const [spotlightMeta, setSpotlightMetaState] = useState<SecretVodContentMeta | null>(
    () => secretVodRuntimeCache.spotlightMeta,
  );
  const [isDescribingSpotlight, setIsDescribingSpotlight] = useState(false);
  const [spotlightHistory, setSpotlightHistoryState] = useState<SecretServerVodCandidate[]>(
    () => secretVodRuntimeCache.spotlightHistory,
  );
  const describeReqSeqRef = useRef<number>(0);

  // TMDB Gizli Gece Kesfi Durumlari
  const [discoverFlavor, setDiscoverFlavorState] = useState<SecretDiscoverFlavor>(
    () => secretVodRuntimeCache.discoverFlavor,
  );
  const [discoverMinRating, setDiscoverMinRatingState] = useState<number>(
    () => secretVodRuntimeCache.discoverMinRating,
  );
  const [discoverPage, setDiscoverPageState] = useState<number>(
    () => secretVodRuntimeCache.discoverPage,
  );
  const [discoverItems, setDiscoverItemsState] = useState<SecretDiscoverMovieItem[]>(
    () => secretVodRuntimeCache.discoverItems,
  );
  const [discoverVia, setDiscoverViaState] = useState<string>(
    () => secretVodRuntimeCache.discoverVia,
  );
  const [isLoadingDiscover, setIsLoadingDiscover] = useState(false);
  const [selectedDiscoverMovie, setSelectedDiscoverMovieState] =
    useState<SecretDiscoverMovieItem | null>(() => secretVodRuntimeCache.selectedDiscoverMovie);
  const [isMatchingDiscoverIptv, setIsMatchingDiscoverIptv] = useState(false);
  const [matchedDiscoverStreams, setMatchedDiscoverStreamsState] = useState<
    SecretServerVodCandidate[]
  >(() => secretVodRuntimeCache.matchedDiscoverStreams);

  // Izole Gizli Kaydedilenler
  const [savedEntries, setSavedEntries] = useState<SecretSavedVodEntry[]>(() =>
    loadSecretSavedVods(),
  );

  // Runtime cache senkron yardimcilari (oynaticiya gidip donuldugunde hicbir sey sifirlanmasin!)
  const setActiveTab = useCallback((next: SecretVaultTab) => {
    secretVodRuntimeCache.activeTab = next;
    setActiveTabState(next);
  }, []);

  const setScanProgressText = useCallback((txt: string) => {
    secretVodRuntimeCache.scanProgressText = txt;
    setScanProgressTextState(txt);
  }, []);

  const setPoolCandidates = useCallback((list: SecretServerVodCandidate[]) => {
    secretVodRuntimeCache.poolCandidates = list;
    setPoolCandidatesState(list);
  }, []);

  const setMatchedServerCount = useCallback((num: number) => {
    secretVodRuntimeCache.matchedServerCount = num;
    setMatchedServerCountState(num);
  }, []);

  const setSelectedServerFilter = useCallback((val: string) => {
    secretVodRuntimeCache.selectedServerFilter = val;
    setSelectedServerFilterState(val);
  }, []);

  const setPoolSearchQuery = useCallback((val: string) => {
    secretVodRuntimeCache.poolSearchQuery = val;
    setPoolSearchQueryState(val);
  }, []);

  const setGridRenderLimit = useCallback((updater: number | ((prev: number) => number)) => {
    setGridRenderLimitState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      secretVodRuntimeCache.gridRenderLimit = next;
      return next;
    });
  }, []);

  const serversByIdMap = useMemo(() => new Map(servers.map((s) => [s.id, s])), [servers]);
  const savedUrlSet = useMemo(
    () => new Set(savedEntries.map((s) => s.streamUrl)),
    [savedEntries],
  );

  useEffect(() => {
    if (!isOpen) {
      setPinInput('');
      setPinConfirmInput('');
      setPinError('');
      setIsPinSettingsOpen(false);
      setSettingsNotice('');
    } else {
      setHasPinSetup(hasSecretNightPinConfigured());
    }
  }, [isOpen]);

  // YALNIZCA kullanici "🔒 Kilitle & Cik" dediginde (isUnlocked === false) ekran durumunu sifirla
  useEffect(() => {
    if (!isUnlocked) {
      setSpotlightCandidateState(null);
      setSpotlightMetaState(null);
      setSpotlightHistoryState([]);
      setDiscoverItemsState([]);
      setSelectedDiscoverMovieState(null);
      setMatchedDiscoverStreamsState([]);
    }
  }, [isUnlocked]);

  // Esc tusu: Kilit aciksa sadece pencereyi kapatir (oturumu ve filmi kaybetmez!), kilitliyse kapatir.
  // Sekme degistirildiginde ise varsayilan olarak KAPANMAZ (kullanici ozellikle acarsa kilitler).
  useEffect(() => {
    if (!isOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || isRemoteBackKey(event)) {
        const target = event.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        if (event.key === 'Backspace' && (tag === 'input' || tag === 'textarea')) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (isUnlocked) {
          onCloseKeepUnlocked();
        } else {
          onLockAndClose();
        }
      }
    };

    const onVisibilityChange = () => {
      if (autoLockOnBlur && document.visibilityState === 'hidden' && isUnlocked) {
        onLockAndClose();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [autoLockOnBlur, isOpen, isUnlocked, onCloseKeepUnlocked, onLockAndClose]);

  const inspectCandidateContent = useCallback(
    async (candidate: SecretServerVodCandidate, pushHistory = true) => {
      const reqSeq = describeReqSeqRef.current + 1;
      describeReqSeqRef.current = reqSeq;

      setSpotlightCandidateState((prev) => {
        if (pushHistory && prev && prev.uid !== candidate.uid) {
          setSpotlightHistoryState((hist) => {
            const nextHist = [prev, ...hist].slice(0, 25);
            secretVodRuntimeCache.spotlightHistory = nextHist;
            return nextHist;
          });
        }
        secretVodRuntimeCache.spotlightCandidate = candidate;
        return candidate;
      });
      secretVodRuntimeCache.spotlightMeta = null;
      setSpotlightMetaState(null);
      setIsDescribingSpotlight(true);

      const owningSrv = serversByIdMap.get(candidate.serverId) ?? null;
      const meta = await fetchSecretVodFullDescription(candidate, owningSrv);
      if (describeReqSeqRef.current !== reqSeq) return;
      secretVodRuntimeCache.spotlightMeta = meta;
      setSpotlightMetaState(meta);
      setIsDescribingSpotlight(false);
    },
    [serversByIdMap],
  );

  const filteredPoolCandidates = useMemo(() => {
    const q = normalizeSearchText(poolSearchQuery);
    return poolCandidates.filter((c) => {
      if (selectedServerFilter !== 'all' && c.serverId !== selectedServerFilter) return false;
      if (q) {
        const hay = normalizeSearchText(
          `${c.name} ${c.groupName} ${c.serverName} ${c.inlineGenre || ''} ${c.inlineCast || ''}`,
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [poolCandidates, poolSearchQuery, selectedServerFilter]);

  const serverBreakdown = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    for (const c of poolCandidates) {
      const ex = map.get(c.serverId);
      if (ex) {
        ex.count += 1;
      } else {
        map.set(c.serverId, { id: c.serverId, name: c.serverName, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [poolCandidates]);

  const handlePickRandomFromPool = useCallback(
    (sourceList?: SecretServerVodCandidate[]) => {
      const list = sourceList ?? filteredPoolCandidates;
      if (list.length === 0) return;

      let unseen = list.filter((item) => !secretVodRuntimeCache.seenRandomUids.has(item.uid));
      if (unseen.length === 0) {
        secretVodRuntimeCache.seenRandomUids.clear();
        unseen = list;
      }
      const picked = unseen[Math.floor(Math.random() * unseen.length)];
      if (!picked) return;
      secretVodRuntimeCache.seenRandomUids.add(picked.uid);
      void inspectCandidateContent(picked, true);
    },
    [filteredPoolCandidates, inspectCandidateContent],
  );

  const handleStepBackSpotlight = useCallback(() => {
    if (spotlightHistory.length === 0) return;
    const [prevItem, ...rest] = spotlightHistory;
    secretVodRuntimeCache.spotlightHistory = rest;
    setSpotlightHistoryState(rest);
    if (prevItem) {
      void inspectCandidateContent(prevItem, false);
    }
  }, [inspectCandidateContent, spotlightHistory]);

  const runSecretPoolScan = useCallback(async () => {
    if (isScanningPool || servers.length === 0) return;
    setIsScanningPool(true);
    setScanProgressText('Aktif IPTV sunucularindaki gizli (+18) VOD klasorleri taraniyor...');

    const res = await scanIptvPoolForSecretAdultVods(servers, {
      maxServers: 20,
      onProgress: (done, total, found) => {
        setScanProgressText(
          `Taraniyor: ${done}/${total} sunucu • ${found} gizli VOD bulundu...`,
        );
      },
    });

    setIsScanningPool(false);
    setPoolCandidates(res.items);
    setMatchedServerCount(res.matchedServerCount);
    setGridRenderLimit(36);

    if (res.items.length > 0) {
      saveCachedSecretVodPool(res.items, res.matchedServerCount);
      setScanProgressText(
        `✓ ${res.matchedServerCount} sunucuda toplam ${res.items.length} gizli VOD bulundu ve hizli acilis onbellegine kaydedildi.`,
      );
      const randomFirst = res.items[Math.floor(Math.random() * res.items.length)];
      if (randomFirst) {
        secretVodRuntimeCache.seenRandomUids.add(randomFirst.uid);
        void inspectCandidateContent(randomFirst, false);
      }
    } else {
      setScanProgressText(
        `Taranan ${res.scannedServerCount} sunucuda ayri bir +18 VOD klasoru gorunmedi. "🌙 Ne Izlesem TMDB Gizli Kesif" sekmesinden film kesfedip sunucularda baslikla aratabilirsiniz.`,
      );
    }
  }, [
    inspectCandidateContent,
    isScanningPool,
    servers,
    setGridRenderLimit,
    setMatchedServerCount,
    setPoolCandidates,
    setScanProgressText,
  ]);

  // Kilit acildiginda:
  // 1) Oturum belleginde (filmden geri donuste) liste zaten varsa 0ms'de dokunmadan koru!
  // 2) Sifreli yerel onbellekte daha once taranmis liste varsa sunuculari bastan taramadan 0ms'de yukle!
  // 3) Sadece hic onbellek yoksa (ilk kurulumda) sunuculari otomatik tara!
  useEffect(() => {
    if (!isOpen || !isUnlocked || isScanningPool) return;

    if (secretVodRuntimeCache.poolCandidates.length > 0) {
      if (poolCandidates.length === 0) {
        setPoolCandidatesState(secretVodRuntimeCache.poolCandidates);
        setMatchedServerCountState(secretVodRuntimeCache.matchedServerCount);
      }
      if (!secretVodRuntimeCache.spotlightCandidate) {
        const firstPick =
          secretVodRuntimeCache.poolCandidates[
            Math.floor(Math.random() * secretVodRuntimeCache.poolCandidates.length)
          ];
        if (firstPick) {
          void inspectCandidateContent(firstPick, false);
        }
      } else if (!secretVodRuntimeCache.spotlightMeta && !isDescribingSpotlight) {
        void inspectCandidateContent(secretVodRuntimeCache.spotlightCandidate, false);
      }
      return;
    }

    const cachedSnap = loadCachedSecretVodPool();
    if (cachedSnap && cachedSnap.items.length > 0) {
      setPoolCandidates(cachedSnap.items);
      setMatchedServerCount(cachedSnap.matchedServerCount);
      const timeLabel = new Date(cachedSnap.scannedAt).toLocaleTimeString('tr-TR', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setScanProgressText(
        `⚡ Hazir onbellekten ${cachedSnap.matchedServerCount} sunucudaki ${cachedSnap.items.length} gizli VOD aninda yuklendi (Son tarama: ${timeLabel} • Guncellemek isterseniz "↻ Sunuculari Yeniden Tara"ya basin).`,
      );
      const randomPick =
        cachedSnap.items[Math.floor(Math.random() * cachedSnap.items.length)];
      if (randomPick) {
        secretVodRuntimeCache.seenRandomUids.add(randomPick.uid);
        void inspectCandidateContent(randomPick, false);
      }
      return;
    }

    if (servers.length > 0) {
      void runSecretPoolScan();
    }
  }, [
    inspectCandidateContent,
    isDescribingSpotlight,
    isOpen,
    isScanningPool,
    isUnlocked,
    poolCandidates.length,
    runSecretPoolScan,
    servers.length,
    setMatchedServerCount,
    setPoolCandidates,
    setScanProgressText,
  ]);

  const loadDiscoverFeed = useCallback(
    async (pageToLoad: number, flavorToUse: SecretDiscoverFlavor, minRat: number) => {
      setIsLoadingDiscover(true);
      const feed = await fetchSecretNightDiscoverFeed({
        flavor: flavorToUse,
        page: pageToLoad,
        minRating: minRat,
      });
      setIsLoadingDiscover(false);
      secretVodRuntimeCache.discoverItems = feed.items;
      secretVodRuntimeCache.discoverVia = feed.via;
      secretVodRuntimeCache.discoverPage = pageToLoad;
      setDiscoverItemsState(feed.items);
      setDiscoverViaState(feed.via);
      setDiscoverPageState(pageToLoad);
      if (feed.items[0]) {
        secretVodRuntimeCache.selectedDiscoverMovie = feed.items[0];
        secretVodRuntimeCache.matchedDiscoverStreams = [];
        setSelectedDiscoverMovieState(feed.items[0]);
        setMatchedDiscoverStreamsState([]);
      }
    },
    [],
  );

  useEffect(() => {
    if (!isOpen || !isUnlocked || activeTab !== 'tmdb_night') return;
    if (discoverItems.length === 0 && !isLoadingDiscover) {
      void loadDiscoverFeed(1, discoverFlavor, discoverMinRating);
    }
  }, [
    activeTab,
    discoverFlavor,
    discoverItems.length,
    discoverMinRating,
    isLoadingDiscover,
    isOpen,
    isUnlocked,
    loadDiscoverFeed,
  ]);

  const handleFindDiscoverMovieInIptv = useCallback(
    async (movie: SecretDiscoverMovieItem) => {
      secretVodRuntimeCache.selectedDiscoverMovie = movie;
      secretVodRuntimeCache.matchedDiscoverStreams = [];
      setSelectedDiscoverMovieState(movie);
      setIsMatchingDiscoverIptv(true);
      setMatchedDiscoverStreamsState([]);
      const matches = await findPlayableIptvStreamsForSecretMovie(movie, servers);
      setIsMatchingDiscoverIptv(false);
      secretVodRuntimeCache.matchedDiscoverStreams = matches;
      setMatchedDiscoverStreamsState(matches);
    },
    [servers],
  );

  const handlePinSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setPinError('');

    if (!hasPinSetup) {
      if (pinInput.trim().length < 4) {
        setPinError('En az 4 haneli bir gizli PIN belirleyin.');
        return;
      }
      if (pinInput.trim() !== pinConfirmInput.trim()) {
        setPinError('Girdiginiz iki PIN birbiriyle eslesmiyor.');
        return;
      }
      const ok = await setupSecretNightPin(pinInput);
      if (!ok) {
        setPinError('PIN kaydedilemedi.');
        return;
      }
      setHasPinSetup(true);
      setPinInput('');
      setPinConfirmInput('');
      onUnlockSuccess();
      return;
    }

    const valid = await verifySecretNightPin(pinInput);
    if (!valid) {
      setPinError('Hatali PIN kodu.');
      setPinInput('');
      return;
    }
    setPinInput('');
    onUnlockSuccess();
  };

  const handlePlayStreamInternal = (params: {
    title: string;
    streamUrl: string;
    fallbackTsUrl?: string;
    poster?: string;
  }) => {
    const urls = prepareIptvStreamUrlsForPlayer(params.streamUrl, params.fallbackTsUrl);
    if (urls.length === 0) return;
    // KRITIK v41: Film acildiginda Gizli Moddan CIKMA!
    // Oynaticidan "← IPTV Kataloguna Don" dendiginde dogrudan bu pencere ve bu film acik kalir!
    secretVodRuntimeCache.isUnlocked = true;
    secretVodRuntimeCache.isModalOpen = true;
    onPlaySecretStream({
      title: params.title,
      urls,
      poster: params.poster,
    });
  };

  const handleLaunchDirectVlc = (params: { title: string; streamUrl: string }) => {
    void launchStreamInExternalPlayer({
      rawStreamUrl: params.streamUrl,
      title: params.title,
      player: 'vlc',
      isAutoTriggered: false,
    });
  };

  const handleToggleBlurAutoLock = () => {
    setAutoLockOnBlurState((prev) => {
      const next = !prev;
      setSecretAutoLockOnTabBlur(next);
      return next;
    });
  };

  const handleSaveSettings = () => {
    setSavedCustomTmdbApiKey(tmdbKeyDraft);
    setSettingsNotice('✓ TMDB API anahtari kaydedildi. Kesif listesi yenileniyor...');
    if (activeTab === 'tmdb_night') {
      void loadDiscoverFeed(1, discoverFlavor, discoverMinRating);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-2 sm:p-5"
      onClick={() => {
        if (isUnlocked) {
          onCloseKeepUnlocked();
        } else {
          onLockAndClose();
        }
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-rose-500/35 bg-zinc-950 text-zinc-100 shadow-2xl"
      >
        {/* Ust Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-black/90 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-rose-500/45 bg-rose-500/15 text-base">
              🌙
            </span>
            <div>
              <h2 className="text-sm font-extrabold tracking-tight text-rose-100 sm:text-base">
                Gizli Gece Modu &amp; +18 VOD Icerik Tarayici
              </h2>
              <p className="text-[11px] text-zinc-400">
                Film acip dondugunuzde veya sekme degistirdiginizde kapanmaz • Yalnizca siz
                kilitleyince kapanir
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {isUnlocked && (
              <>
                <button
                  type="button"
                  onClick={handleToggleBlurAutoLock}
                  className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                    autoLockOnBlur
                      ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                  title="Kapaliyken baska sekmeye gecseniz bile Gizli Mod acik kalir"
                >
                  🛡️ Sekme Degisince Kilitle: {autoLockOnBlur ? 'Acik' : 'Kapali'}
                </button>

                <button
                  type="button"
                  onClick={() => setIsPinSettingsOpen((v) => !v)}
                  className="rounded-xl border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-300 hover:border-rose-400 hover:text-white"
                >
                  ⚙️ Ayarlar
                </button>

                <button
                  type="button"
                  onClick={onCloseKeepUnlocked}
                  className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-bold text-zinc-200 transition hover:border-zinc-500 hover:text-white"
                  title="Pencereyi kapatir ama Gizli Mod oturumunu acik tutar (PIN sormadan tek tikla geri acabilirsiniz)"
                >
                  ✕ Pencereyi Kapat
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onLockAndClose}
              className="rounded-xl bg-rose-500 px-3.5 py-1.5 text-xs font-extrabold text-white transition hover:bg-rose-400"
              title="Gizli Modu tamamen kilitler ve +18 klasorleri tekrar gizler"
            >
              🔒 Kilitle &amp; Gizle
            </button>
          </div>
        </div>

        {/* 1. KILITLI DURUM: PIN OLUSTURMA VEYA PIN GIRIS EKRANI */}
        {!isUnlocked ? (
          <div className="flex flex-1 items-center justify-center p-6 sm:p-12">
            <form
              onSubmit={(e) => void handlePinSubmit(e)}
              autoComplete="off"
              className="w-full max-w-sm space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6 text-xs shadow-xl"
            >
              <div className="space-y-1 text-center">
                <span className="text-3xl">🔒</span>
                <h3 className="text-base font-extrabold text-white">
                  {hasPinSetup ? 'Gizli Gece Kasasi Kilitli' : 'Kisisel Gizli PIN Belirleyin'}
                </h3>
                <p className="text-[11.5px] leading-relaxed text-zinc-400">
                  {hasPinSetup
                    ? 'Kilidi bir kez actiginizda siz "Kilitle & Gizle" diyene veya sayfayi yenileyene kadar acik kalir.'
                    : 'Ilk kullanim icin en az 4 haneli bir PIN belirleyin. Panel her yenilendiginde otomatik kilitli baslar.'}
                </p>
              </div>

              <div className="space-y-2.5">
                <input
                  type="text"
                  inputMode="numeric"
                  autoFocus
                  autoComplete="off"
                  name="izle_night_pin_guard"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder={hasPinSetup ? 'PIN kodunuz...' : 'Yeni PIN (en az 4 hane)...'}
                  style={{ WebkitTextSecurity: 'disc' } as CSSProperties}
                  className="w-full rounded-xl border border-zinc-700 bg-black px-3.5 py-2.5 text-center text-base font-extrabold tracking-widest text-white outline-none focus:border-rose-400"
                />

                {!hasPinSetup && (
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    name="izle_night_pin_confirm"
                    value={pinConfirmInput}
                    onChange={(e) => setPinConfirmInput(e.target.value)}
                    placeholder="Yeni PIN tekrar..."
                    style={{ WebkitTextSecurity: 'disc' } as CSSProperties}
                    className="w-full rounded-xl border border-zinc-700 bg-black px-3.5 py-2.5 text-center text-base font-extrabold tracking-widest text-white outline-none focus:border-rose-400"
                  />
                )}
              </div>

              {pinError && (
                <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-center text-[11px] font-semibold text-rose-200">
                  {pinError}
                </p>
              )}

              <button
                type="submit"
                className="w-full rounded-xl bg-rose-500 py-2.5 text-xs font-extrabold text-white transition hover:bg-rose-400"
              >
                {hasPinSetup ? '🔓 Kilidi Ac' : '✓ PIN Kaydet & Ac'}
              </button>
            </form>
          </div>
        ) : (
          /* 2. KILIT ACIK: NE IZLESEM TARZI GIZLI VOD VITRINI & ICERIK ANLATICI */
          <div className="flex-1 space-y-4 overflow-y-auto p-3.5 sm:p-5">
            {isPinSettingsOpen && (
              <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/75 p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-rose-200">
                    ⚙️ Gizli Mod &amp; TMDB API Ayarlari
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsPinSettingsOpen(false)}
                    className="text-zinc-400 hover:text-white"
                  >
                    ✕
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-semibold text-zinc-300">
                      TMDB v3 API Anahtari (Otomatik Tanimli):
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        autoComplete="off"
                        value={tmdbKeyDraft}
                        onChange={(e) => setTmdbKeyDraft(e.target.value)}
                        placeholder="TMDB v3 API Key..."
                        className="flex-1 rounded-lg border border-zinc-700 bg-black px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-rose-400"
                      />
                      <button
                        type="button"
                        onClick={handleSaveSettings}
                        className="rounded-lg bg-emerald-400 px-3 py-1.5 font-bold text-zinc-950 hover:bg-emerald-300"
                      >
                        Kaydet
                      </button>
                    </div>
                    <p className="text-[10.5px] text-emerald-300/90">
                      ✓ TMDB anahtariniz hazir bagli (<code>include_adult=true</code> + Turkce konu
                      cevirisi aktif).
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-semibold text-zinc-300">
                      Gizli PIN Degistir:
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        value={pinInput}
                        onChange={(e) => setPinInput(e.target.value)}
                        placeholder="Yeni 4+ haneli PIN..."
                        style={{ WebkitTextSecurity: 'disc' } as CSSProperties}
                        className="flex-1 rounded-lg border border-zinc-700 bg-black px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-rose-400"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (pinInput.trim().length < 4) {
                            setSettingsNotice('Yeni PIN en az 4 haneli olmalidir.');
                            return;
                          }
                          void setupSecretNightPin(pinInput).then((ok) => {
                            setPinInput('');
                            setSettingsNotice(
                              ok ? '✓ Gizli PIN guncellendi.' : 'PIN guncellenemedi.',
                            );
                          });
                        }}
                        className="rounded-lg border border-rose-400/60 bg-rose-500/20 px-3 py-1.5 font-bold text-rose-100 hover:bg-rose-500/30"
                      >
                        PIN Guncelle
                      </button>
                    </div>
                  </div>
                </div>
                {settingsNotice && <p className="text-[11px] text-emerald-300">{settingsNotice}</p>}
              </div>
            )}

            {/* Ust Sekmeler */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-zinc-800 bg-black p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setActiveTab('pool_scanner')}
                  className={`rounded-lg px-3 py-1.5 font-bold transition ${
                    activeTab === 'pool_scanner'
                      ? 'bg-rose-500 text-white'
                      : 'text-zinc-300 hover:bg-zinc-900'
                  }`}
                >
                  🎲 Sunucu +18 VOD Tarayici ({poolCandidates.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('tmdb_night')}
                  className={`rounded-lg px-3 py-1.5 font-bold transition ${
                    activeTab === 'tmdb_night'
                      ? 'bg-rose-500 text-white'
                      : 'text-zinc-300 hover:bg-zinc-900'
                  }`}
                >
                  🌙 Ne Izlesem TMDB Gizli Kesif
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('saved')}
                  className={`rounded-lg px-3 py-1.5 font-bold transition ${
                    activeTab === 'saved'
                      ? 'bg-rose-500 text-white'
                      : 'text-zinc-300 hover:bg-zinc-900'
                  }`}
                >
                  🔖 Gizli Listem ({savedEntries.length})
                </button>
              </div>

              {activeTab === 'pool_scanner' && (
                <button
                  type="button"
                  disabled={isScanningPool || servers.length === 0}
                  onClick={() => void runSecretPoolScan()}
                  className="rounded-xl border border-rose-400/60 bg-rose-500/15 px-3 py-1.5 text-xs font-bold text-rose-100 transition hover:border-rose-300 hover:bg-rose-500/25 disabled:opacity-50"
                  title="Onbellekteki hazir listeyi tazelemek istediginizde sunuculari yeniden tarar"
                >
                  {isScanningPool ? '⏳ Sunucular Taraniyor...' : '↻ Sunuculari Yeniden Tara'}
                </button>
              )}
            </div>

            {/* SEKME 1: SUNUCU +18 VOD TARAYICI & NE IZLESEM RASTGELE VITRINI */}
            {activeTab === 'pool_scanner' && (
              <div className="space-y-4">
                {scanProgressText && (
                  <p className="rounded-xl border border-zinc-800 bg-black/70 px-3 py-2 text-xs text-zinc-300">
                    {scanProgressText}
                  </p>
                )}

                {/* NE IZLESEM TARZI VITRIN (SPOTLIGHT) VE TURKCE ICERIK ANLATICI KARTI */}
                {spotlightCandidate && (
                  <div className="grid grid-cols-1 gap-4 rounded-2xl border border-rose-500/40 bg-gradient-to-br from-zinc-900/95 via-zinc-950 to-black p-4 md:grid-cols-[210px_minmax(0,1fr)]">
                    <div
                      className={`relative aspect-[2/3] w-full max-w-[210px] justify-self-center overflow-hidden rounded-xl border border-zinc-800 bg-gradient-to-br ${getPosterFallbackGradient(
                        spotlightCandidate.name,
                      )}`}
                    >
                      {(spotlightMeta?.poster || spotlightCandidate.poster) ? (
                        <img
                          src={spotlightMeta?.poster || spotlightCandidate.poster}
                          alt={spotlightCandidate.name}
                          className="h-full w-full object-cover"
                          onError={(ev) => {
                            (ev.currentTarget as HTMLImageElement).style.display = 'none';
                          }}
                        />
                      ) : (
                        <div className="flex h-full flex-col items-center justify-center p-4 text-center">
                          <span className="text-3xl">🔞</span>
                          <span className="mt-2 text-xs font-bold text-white/90">
                            {spotlightCandidate.name}
                          </span>
                        </div>
                      )}
                      <span className="absolute left-2 top-2 rounded border border-rose-400/70 bg-black/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-rose-200">
                        {spotlightCandidate.ext}
                      </span>
                    </div>

                    <div className="flex flex-col justify-between space-y-3 text-xs">
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h3 className="text-base font-extrabold text-white sm:text-lg">
                              {spotlightMeta?.title || spotlightCandidate.name}
                            </h3>
                            {spotlightMeta?.originalTitle &&
                              spotlightMeta.originalTitle !== spotlightMeta.title && (
                                <p className="text-[11px] text-zinc-400">
                                  Orijinal Baslik: {spotlightMeta.originalTitle}
                                </p>
                              )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {spotlightHistory.length > 0 && (
                              <button
                                type="button"
                                onClick={handleStepBackSpotlight}
                                className="rounded-xl border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-bold text-zinc-200 hover:border-zinc-500"
                                title="Az onceki filme geri don"
                              >
                                ↩ Geri Al
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handlePickRandomFromPool()}
                              className="rounded-xl bg-rose-500 px-3.5 py-1.5 text-xs font-extrabold text-white shadow transition hover:bg-rose-400"
                            >
                              🎲 Rastgele Baska Film Cek
                            </button>
                          </div>
                        </div>

                        {/* Ust Rozetler: Puan, Yil, Sure, Sunucu, Klasor */}
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          {(spotlightMeta?.rating || spotlightCandidate.rating) && (
                            <span className="rounded-lg border border-amber-400/60 bg-amber-500/15 px-2 py-0.5 font-extrabold text-amber-200">
                              ★ {spotlightMeta?.rating || spotlightCandidate.rating}
                            </span>
                          )}
                          {(spotlightMeta?.year || spotlightCandidate.year) && (
                            <span className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-0.5 font-semibold text-zinc-200">
                              {spotlightMeta?.year || spotlightCandidate.year}
                            </span>
                          )}
                          {spotlightMeta?.runtime && (
                            <span className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-zinc-300">
                              ⏱ {spotlightMeta.runtime}
                            </span>
                          )}
                          <span className="rounded-lg border border-emerald-500/45 bg-emerald-950/40 px-2 py-0.5 font-semibold text-emerald-200">
                            📡 {spotlightCandidate.serverName}
                          </span>
                          <span className="rounded-lg border border-zinc-800 bg-black px-2 py-0.5 text-zinc-400">
                            📂 {spotlightCandidate.groupName}
                          </span>
                        </div>

                        {/* Icerik & Tema Etiketleri */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(spotlightMeta?.contentTags ?? ['🔞 +18 Yetiskin Yapim']).map((tag) => (
                            <span
                              key={tag}
                              className="rounded-md border border-rose-400/45 bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-bold text-rose-100"
                            >
                              {tag}
                            </span>
                          ))}
                          {(spotlightMeta?.genres ?? []).map((g) => (
                            <span
                              key={g}
                              className="rounded-md border border-purple-400/40 bg-purple-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-purple-200"
                            >
                              {g}
                            </span>
                          ))}
                        </div>

                        {/* FILMIN ICERIGI / KONUSU KUTUSU */}
                        <div className="rounded-xl border border-zinc-800 bg-black/80 p-3">
                          <p className="mb-1 text-[11px] font-extrabold uppercase tracking-wider text-rose-300">
                            📖 Filmin Icerigi &amp; Konu Ozeti
                          </p>
                          {isDescribingSpotlight ? (
                            <p className="animate-pulse text-xs text-rose-200">
                              Sunucu kaydi ve TMDB (+18) veritabanindan filmin konusu, oyunculari ve
                              icerik detayi cozuluyor...
                            </p>
                          ) : (
                            <p className="text-xs leading-relaxed text-zinc-200">
                              {spotlightMeta?.overview ||
                                spotlightCandidate.inlinePlot ||
                                `"${spotlightCandidate.groupName}" koleksiyonunda yer alan yetiskin (+18) VOD yapim.`}
                            </p>
                          )}

                          {!isDescribingSpotlight &&
                            (spotlightMeta?.cast || spotlightMeta?.director) && (
                              <div className="mt-2 space-y-0.5 border-t border-zinc-800/90 pt-2 text-[11px] text-zinc-400">
                                {spotlightMeta.cast && (
                                  <p>
                                    <strong className="text-zinc-200">👥 Oyuncular:</strong>{' '}
                                    {spotlightMeta.cast}
                                  </p>
                                )}
                                {spotlightMeta.director && (
                                  <p>
                                    <strong className="text-zinc-200">🎬 Yonetmen:</strong>{' '}
                                    {spotlightMeta.director}
                                  </p>
                                )}
                              </div>
                            )}
                        </div>
                      </div>

                      {/* Oynatma / VLC / Gizli Kaydet Butonlari */}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            handlePlayStreamInternal({
                              title: spotlightMeta?.title || spotlightCandidate.name,
                              streamUrl: spotlightCandidate.streamUrl,
                              fallbackTsUrl: spotlightCandidate.fallbackTsUrl,
                              poster: spotlightMeta?.poster || spotlightCandidate.poster,
                            })
                          }
                          className="rounded-xl bg-emerald-400 px-4 py-2 text-xs font-extrabold text-zinc-950 transition hover:bg-emerald-300"
                        >
                          ▶ Panelde Hemen Izle
                        </button>

                        {clientOs !== 'tv' && (
                          <button
                            type="button"
                            onClick={() =>
                              handleLaunchDirectVlc({
                                title: spotlightMeta?.title || spotlightCandidate.name,
                                streamUrl: spotlightCandidate.streamUrl,
                              })
                            }
                            className="rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-extrabold text-zinc-950 transition hover:bg-amber-300"
                          >
                            🟠 Dogrudan VLC&apos;de Ac
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            const updated = toggleSecretSavedVod({
                              key: spotlightCandidate.uid,
                              title: spotlightMeta?.title || spotlightCandidate.name,
                              poster: spotlightMeta?.poster || spotlightCandidate.poster,
                              year: spotlightMeta?.year || spotlightCandidate.year,
                              rating: spotlightMeta?.rating || spotlightCandidate.rating,
                              overview:
                                spotlightMeta?.overview || spotlightCandidate.inlinePlot || '',
                              contentTags: spotlightMeta?.contentTags ?? ['🔞 +18'],
                              streamUrl: spotlightCandidate.streamUrl,
                              fallbackTsUrl: spotlightCandidate.fallbackTsUrl,
                              serverName: spotlightCandidate.serverName,
                            });
                            setSavedEntries(updated);
                          }}
                          className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                            savedUrlSet.has(spotlightCandidate.streamUrl)
                              ? 'border-rose-400 bg-rose-500/25 text-rose-100'
                              : 'border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-rose-400'
                          }`}
                        >
                          {savedUrlSet.has(spotlightCandidate.streamUrl)
                            ? '🔖 Gizli Listemde'
                            : '🔖 Gizli Listeme Kaydet'}
                        </button>

                        {canCastToTv && (
                          <button
                            type="button"
                            onClick={() => {
                              const urls = prepareIptvStreamUrlsForPlayer(
                                spotlightCandidate.streamUrl,
                                spotlightCandidate.fallbackTsUrl,
                              );
                              onCastSecretStreamToTv({
                                urls,
                                title: spotlightMeta?.title || spotlightCandidate.name,
                              });
                            }}
                            className="rounded-xl border border-emerald-400/55 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-100 hover:border-emerald-300"
                          >
                            📺 TV&apos;ye Gonder
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Filtre & Sunucu Secimi + Tum Gizli VOD Izgarasi */}
                {poolCandidates.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="search"
                        autoComplete="off"
                        value={poolSearchQuery}
                        onChange={(e) => {
                          setPoolSearchQuery(e.target.value);
                          setGridRenderLimit(36);
                        }}
                        placeholder={`Gizli VOD ara (${matchedServerCount} sunucuda ${poolCandidates.length} film • baslik, studyo, oyuncu)...`}
                        className="min-w-[220px] flex-1 rounded-xl border border-zinc-800 bg-black px-3.5 py-2 text-xs text-zinc-100 outline-none focus:border-rose-400"
                      />

                      <select
                        value={selectedServerFilter}
                        onChange={(e) => {
                          setSelectedServerFilter(e.target.value);
                          setGridRenderLimit(36);
                        }}
                        className="rounded-xl border border-zinc-800 bg-black px-3 py-2 text-xs text-zinc-200 outline-none focus:border-rose-400"
                      >
                        <option value="all">
                          Tum Sunucular ({serverBreakdown.length} sunucu • {poolCandidates.length})
                        </option>
                        {serverBreakdown.map((srv) => (
                          <option key={srv.id} value={srv.id}>
                            {srv.name} ({srv.count})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                      {filteredPoolCandidates.slice(0, gridRenderLimit).map((item) => {
                        const isSelected = spotlightCandidate?.uid === item.uid;
                        return (
                          <div
                            key={item.uid}
                            onClick={() => void inspectCandidateContent(item, true)}
                            className={`group flex cursor-pointer flex-col overflow-hidden rounded-xl border transition ${
                              isSelected
                                ? 'border-rose-400 bg-rose-950/30 ring-2 ring-rose-400/70'
                                : 'border-zinc-800 bg-black/85 hover:border-rose-400/70'
                            }`}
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
                                  decoding="async"
                                  className="h-full w-full object-cover transition group-hover:scale-[1.03]"
                                  onError={(ev) => {
                                    (ev.currentTarget as HTMLImageElement).style.display = 'none';
                                  }}
                                />
                              ) : (
                                <div className="flex h-full flex-col items-center justify-center p-2.5 text-center">
                                  <span className="text-xl">🔞</span>
                                  <span className="mt-1.5 line-clamp-3 text-[11px] font-bold text-white/90">
                                    {item.name}
                                  </span>
                                </div>
                              )}
                              <span className="absolute left-1.5 top-1.5 rounded bg-black/85 px-1.5 py-0.5 text-[9px] font-bold uppercase text-rose-200">
                                📖 Icerigi Gor
                              </span>
                            </div>

                            <div className="space-y-1 p-2">
                              <p className="line-clamp-2 text-[11px] font-bold leading-snug text-zinc-100">
                                {item.name}
                              </p>
                              <p className="truncate text-[10px] text-zinc-400">
                                📡 {item.serverName}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {filteredPoolCandidates.length > gridRenderLimit && (
                      <div className="flex justify-center pt-1">
                        <button
                          type="button"
                          onClick={() => setGridRenderLimit((prev) => prev + 36)}
                          className="rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-bold text-zinc-200 hover:border-rose-400"
                        >
                          Daha Fazla Goster ({gridRenderLimit}/{filteredPoolCandidates.length})
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* SEKME 2: NE IZLESEM TARZI TMDB GIZLI GECE KESFI + IPTV ESLESTIRME */}
            {activeTab === 'tmdb_night' && (
              <div className="space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-black/75 p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { key: 'all', label: '🔥 Gece Seckisi' },
                        { key: 'erotic_cinema', label: '🍷 Erotik Sinema & Kult' },
                        { key: 'thriller_affair', label: '🕵️ Tutku & Gerilim' },
                        { key: 'explicit_adult', label: '🔞 +18 Explicit' },
                      ] as const
                    ).map((fl) => (
                      <button
                        key={fl.key}
                        type="button"
                        onClick={() => {
                          secretVodRuntimeCache.discoverFlavor = fl.key;
                          setDiscoverFlavorState(fl.key);
                          void loadDiscoverFeed(1, fl.key, discoverMinRating);
                        }}
                        className={`rounded-lg border px-2.5 py-1.5 font-bold transition ${
                          discoverFlavor === fl.key
                            ? 'border-rose-400 bg-rose-500/25 text-rose-100'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {fl.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      value={String(discoverMinRating)}
                      onChange={(e) => {
                        const val = Number(e.target.value) || 0;
                        secretVodRuntimeCache.discoverMinRating = val;
                        setDiscoverMinRatingState(val);
                        void loadDiscoverFeed(1, discoverFlavor, val);
                      }}
                      className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200"
                    >
                      <option value="0">Tum Puanlar</option>
                      <option value="5">★ 5.0+ Puan</option>
                      <option value="6">★ 6.0+ Puan</option>
                    </select>

                    <button
                      type="button"
                      disabled={isLoadingDiscover}
                      onClick={() =>
                        void loadDiscoverFeed(discoverPage + 1, discoverFlavor, discoverMinRating)
                      }
                      className="rounded-lg bg-rose-500 px-3 py-1.5 font-extrabold text-white hover:bg-rose-400 disabled:opacity-50"
                    >
                      {isLoadingDiscover ? '⏳ Cekiliyor...' : '🎲 Yeni Gece Seckisi Cek'}
                    </button>
                  </div>
                </div>

                {discoverVia === 'cinemeta-fallback' && (
                  <p className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                    Not: Yedek Gece Sinemasi katalogu gosteriliyor.
                  </p>
                )}

                {selectedDiscoverMovie && (
                  <div className="grid grid-cols-1 gap-4 rounded-2xl border border-rose-500/40 bg-zinc-900/60 p-4 md:grid-cols-[180px_minmax(0,1fr)]">
                    <div
                      className={`aspect-[2/3] w-full max-w-[180px] justify-self-center overflow-hidden rounded-xl border border-zinc-800 bg-gradient-to-br ${getPosterFallbackGradient(
                        selectedDiscoverMovie.title,
                      )}`}
                    >
                      {selectedDiscoverMovie.poster ? (
                        <img
                          src={selectedDiscoverMovie.poster}
                          alt={selectedDiscoverMovie.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-3xl">🌙</div>
                      )}
                    </div>

                    <div className="space-y-2.5">
                      <div>
                        <h3 className="text-base font-extrabold text-white">
                          {selectedDiscoverMovie.title}{' '}
                          {selectedDiscoverMovie.year ? `(${selectedDiscoverMovie.year})` : ''}
                        </h3>
                        {selectedDiscoverMovie.originalTitle &&
                          selectedDiscoverMovie.originalTitle !== selectedDiscoverMovie.title && (
                            <p className="text-[11px] text-zinc-400">
                              Orijinal: {selectedDiscoverMovie.originalTitle}
                            </p>
                          )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {selectedDiscoverMovie.rating && (
                          <span className="rounded border border-amber-400/60 bg-amber-500/15 px-2 py-0.5 font-bold text-amber-200">
                            ★ {selectedDiscoverMovie.rating}
                          </span>
                        )}
                        {selectedDiscoverMovie.contentTags.map((t) => (
                          <span
                            key={t}
                            className="rounded border border-rose-400/45 bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-bold text-rose-100"
                          >
                            {t}
                          </span>
                        ))}
                      </div>

                      <div className="rounded-xl border border-zinc-800 bg-black/80 p-3">
                        <p className="mb-1 text-[11px] font-extrabold text-rose-300">
                          📖 Filmin Icerigi
                        </p>
                        <p className="leading-relaxed text-zinc-200">
                          {selectedDiscoverMovie.overview}
                        </p>
                      </div>

                      <div className="space-y-2 pt-1">
                        <button
                          type="button"
                          disabled={isMatchingDiscoverIptv || servers.length === 0}
                          onClick={() => void handleFindDiscoverMovieInIptv(selectedDiscoverMovie)}
                          className="rounded-xl bg-emerald-400 px-4 py-2 text-xs font-extrabold text-zinc-950 hover:bg-emerald-300 disabled:opacity-50"
                        >
                          {isMatchingDiscoverIptv
                            ? '⏳ IPTV Sunucularinizda Araniyor...'
                            : '🔍 IPTV Sunucularimda Bul & Izle'}
                        </button>

                        {matchedDiscoverStreams.length > 0 && (
                          <div className="space-y-1.5 rounded-xl border border-emerald-500/40 bg-black/80 p-2.5">
                            <p className="text-[11px] font-bold text-emerald-300">
                              ✓ Sunucularinizda {matchedDiscoverStreams.length} eslesen VOD bulundu:
                            </p>
                            {matchedDiscoverStreams.map((m) => (
                              <div
                                key={m.uid}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 py-1.5"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="truncate font-bold text-white">{m.name}</p>
                                  <p className="truncate text-[10px] text-zinc-400">
                                    📡 {m.serverName} • {m.ext.toUpperCase()}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handlePlayStreamInternal({
                                        title: m.name,
                                        streamUrl: m.streamUrl,
                                        fallbackTsUrl: m.fallbackTsUrl,
                                        poster: selectedDiscoverMovie.poster || m.poster,
                                      })
                                    }
                                    className="rounded-lg bg-emerald-400 px-2.5 py-1 font-bold text-zinc-950 hover:bg-emerald-300"
                                  >
                                    ▶ Izle
                                  </button>
                                  {clientOs !== 'tv' && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleLaunchDirectVlc({
                                          title: m.name,
                                          streamUrl: m.streamUrl,
                                        })
                                      }
                                      className="rounded-lg bg-amber-400 px-2.5 py-1 font-bold text-zinc-950 hover:bg-amber-300"
                                    >
                                      🟠 VLC
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                  {discoverItems.map((movie) => (
                    <div
                      key={movie.id}
                      onClick={() => {
                        secretVodRuntimeCache.selectedDiscoverMovie = movie;
                        secretVodRuntimeCache.matchedDiscoverStreams = [];
                        setSelectedDiscoverMovieState(movie);
                        setMatchedDiscoverStreamsState([]);
                      }}
                      className={`cursor-pointer overflow-hidden rounded-xl border transition ${
                        selectedDiscoverMovie?.id === movie.id
                          ? 'border-rose-400 bg-rose-950/30 ring-2 ring-rose-400/70'
                          : 'border-zinc-800 bg-black/85 hover:border-rose-400/60'
                      }`}
                    >
                      <div
                        className={`relative aspect-[2/3] w-full overflow-hidden bg-gradient-to-br ${getPosterFallbackGradient(
                          movie.title,
                        )}`}
                      >
                        {movie.poster && (
                          <img
                            src={movie.poster}
                            alt={movie.title}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        )}
                        {movie.rating && (
                          <span className="absolute bottom-1.5 left-1.5 rounded bg-black/90 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                            ★ {movie.rating}
                          </span>
                        )}
                      </div>
                      <div className="p-2">
                        <p className="line-clamp-2 text-[11px] font-bold text-zinc-100">
                          {movie.title}
                        </p>
                        {movie.year && <p className="text-[10px] text-zinc-400">{movie.year}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* SEKME 3: IZOLE GIZLI KAYDEDILENLER */}
            {activeTab === 'saved' && (
              <div className="space-y-3 text-xs">
                {savedEntries.length === 0 ? (
                  <p className="py-10 text-center text-zinc-500">
                    Gizli listeniz bos. Begendiginiz +18 VOD filmleri &ldquo;🔖 Gizli Listeme
                    Kaydet&rdquo; ile buraya alabilirsiniz; normal favorilerde gorunmez.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    {savedEntries.map((entry) => (
                      <div
                        key={entry.key}
                        className="flex gap-3 rounded-xl border border-zinc-800 bg-black/85 p-3"
                      >
                        <div className="h-24 w-16 shrink-0 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900">
                          {entry.poster ? (
                            <img
                              src={entry.poster}
                              alt={entry.title}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center text-lg">
                              🔞
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <p className="truncate font-extrabold text-white">{entry.title}</p>
                            <button
                              type="button"
                              onClick={() => setSavedEntries(toggleSecretSavedVod(entry))}
                              className="text-rose-300 hover:text-rose-200"
                              title="Gizli listeden cikar"
                            >
                              ✕
                            </button>
                          </div>
                          <p className="line-clamp-2 text-[11px] text-zinc-300">
                            {entry.overview || entry.serverName}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                handlePlayStreamInternal({
                                  title: entry.title,
                                  streamUrl: entry.streamUrl,
                                  fallbackTsUrl: entry.fallbackTsUrl,
                                  poster: entry.poster,
                                })
                              }
                              className="rounded-lg bg-emerald-400 px-3 py-1 font-bold text-zinc-950 hover:bg-emerald-300"
                            >
                              ▶ Izle
                            </button>
                            {clientOs !== 'tv' && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleLaunchDirectVlc({
                                    title: entry.title,
                                    streamUrl: entry.streamUrl,
                                  })
                                }
                                className="rounded-lg bg-amber-400 px-2.5 py-1 font-bold text-zinc-950 hover:bg-amber-300"
                              >
                                🟠 VLC
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
