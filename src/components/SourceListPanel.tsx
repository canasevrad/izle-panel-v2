import { DragEvent, useEffect, useMemo, useRef, useState } from 'react';
import type { SourceQualityHealthSummary } from '../hooks/useSourceHealthScanner';
import type {
  CategoryFilter,
  QualitySortMode,
  SourceCategory,
  SourceHealthRecord,
  SourceStatusFilter,
  StorageMode,
  StreamSource,
  TvFocusArea,
} from '../types/stream';
import { isHighFpsValue, parseResolutionMetrics } from '../utils/fpsProbeHelpers';
import { sourceHasHuhuFixedUrl } from '../utils/huhuHelpers';
import {
  categoryLabel,
  formatDateTime,
  getSourceVariantLabel,
} from '../utils/streamHelpers';

type SourceListPanelProps = {
  allSources: StreamSource[];
  accessibleSourcesCount: number;
  disabledSourcesCount: number;
  visibleSources: StreamSource[];
  activeSourceId: string;
  activeVariantIndex: number;
  isAdmin: boolean;
  canViewContent: boolean;
  isLoadingSources: boolean;
  storageMode: StorageMode;
  supportsCloudOrdering: boolean;
  isTvMode: boolean;
  onToggleTvMode: () => void;
  selectedCategoryFilter: CategoryFilter;
  onSelectCategoryFilter: (filter: CategoryFilter) => void;
  statusFilter: SourceStatusFilter;
  onSelectStatusFilter: (filter: SourceStatusFilter) => void;
  searchQuery: string;
  onChangeSearchQuery: (query: string) => void;
  favoriteIds: Set<string>;
  favoritesCount: number;
  onToggleFavorite: (sourceId: string) => void;
  tvCategoryOptions: ReadonlyArray<{ value: CategoryFilter; label: string }>;
  tvFocusArea: TvFocusArea;
  tvCategoryIndex: number;
  focusedSourceId: string;
  onTvFocusCategory: (index: number) => void;
  onTvFocusSource: (sourceId: string) => void;
  isManageMode: boolean;
  onToggleManageMode: () => void;
  sourceHealthById: Record<string, SourceHealthRecord>;
  healthSummary: SourceQualityHealthSummary;
  scanningSourceId: string;
  qualitySortMode: QualitySortMode;
  onChangeQualitySortMode: (mode: QualitySortMode) => void;
  autoHealthCheckEnabled: boolean;
  onToggleAutoHealthCheck: () => void;
  isHealthScanRunning: boolean;
  healthScanMessage: string;
  onRunFpsScan: () => void;
  onRunManualHealthScan: () => void;
  onApplyAlphabeticalSort: () => void;
  onQuickOpenAddSource?: () => void;
  canCastToTv: boolean;
  tvActiveSourceId: string;
  tvActiveVariantIndex: number;
  onCastSourceToTv: (sourceId: string, sourceName: string, variantIndex?: number) => void;
  onSelectSource: (id: string) => void;
  onSelectSourceVariant: (sourceId: string, variantIndex: number) => void;
  onReorderPreview: (fromId: string, toId: string) => void;
  onReorderDrop: (fromId: string, toId: string) => void;
  onToggleSourceEnabled: (id: string) => Promise<void>;
  onUpdateSource: (
    id: string,
    updates: { name: string; urls: string[]; category: SourceCategory },
  ) => Promise<boolean>;
  onMergeSourceIntoTarget: (sourceId: string, targetId: string) => Promise<boolean>;
  onRemoveSource: (id: string) => Promise<void>;
};

export function SourceListPanel({
  allSources,
  accessibleSourcesCount,
  disabledSourcesCount,
  visibleSources,
  activeSourceId,
  activeVariantIndex,
  isAdmin,
  canViewContent,
  isLoadingSources,
  storageMode,
  supportsCloudOrdering,
  isTvMode,
  onToggleTvMode,
  selectedCategoryFilter,
  onSelectCategoryFilter,
  statusFilter,
  onSelectStatusFilter,
  searchQuery,
  onChangeSearchQuery,
  favoriteIds,
  favoritesCount,
  onToggleFavorite,
  tvCategoryOptions,
  tvFocusArea,
  tvCategoryIndex,
  focusedSourceId,
  onTvFocusCategory,
  onTvFocusSource,
  isManageMode,
  onToggleManageMode,
  sourceHealthById,
  healthSummary,
  scanningSourceId,
  qualitySortMode,
  onChangeQualitySortMode,
  autoHealthCheckEnabled,
  onToggleAutoHealthCheck,
  isHealthScanRunning,
  healthScanMessage,
  onRunFpsScan,
  onRunManualHealthScan,
  onApplyAlphabeticalSort,
  onQuickOpenAddSource,
  canCastToTv,
  tvActiveSourceId,
  tvActiveVariantIndex,
  onCastSourceToTv,
  onSelectSource,
  onSelectSourceVariant,
  onReorderPreview,
  onReorderDrop,
  onToggleSourceEnabled,
  onUpdateSource,
  onMergeSourceIntoTarget,
  onRemoveSource,
}: SourceListPanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editUrls, setEditUrls] = useState<string[]>(['']);
  const [editCategory, setEditCategory] = useState<SourceCategory>('sports');
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [isMerging, setIsMerging] = useState(false);

  const [draggingSourceId, setDraggingSourceId] = useState<string | null>(null);
  const [dragOverSourceId, setDragOverSourceId] = useState<string | null>(null);
  const [togglingEnabledId, setTogglingEnabledId] = useState<string | null>(null);

  const sourceItemRefs = useRef<Record<string, HTMLElement | null>>({});

  const hasActiveSearch = searchQuery.trim().length > 0;
  const canReorder =
    isAdmin &&
    isManageMode &&
    selectedCategoryFilter === 'all' &&
    statusFilter === 'all' &&
    !hasActiveSearch;

  useEffect(() => {
    if (!isManageMode && editingId !== null) {
      setEditingId(null);
    }
  }, [isManageMode, editingId]);

  useEffect(() => {
    if (!isTvMode || tvFocusArea !== 'sources' || !focusedSourceId) return;
    sourceItemRefs.current[focusedSourceId]?.scrollIntoView({ block: 'nearest' });
  }, [isTvMode, tvFocusArea, focusedSourceId]);

  const categoryPills = useMemo(() => {
    const hasCat = (cat: SourceCategory) => allSources.some((item) => item.category === cat);
    const pills: Array<{ value: CategoryFilter; label: string }> = [
      { value: 'all', label: `Tumu (${accessibleSourcesCount})` },
      { value: 'favorites', label: `★ (${favoritesCount})` },
      { value: 'sports', label: 'Mac' },
      { value: 'tv', label: 'TV' },
    ];

    if (isAdmin && (isManageMode || hasCat('film') || selectedCategoryFilter === 'film')) {
      pills.push({ value: 'film', label: 'Film' });
    }
    if (isAdmin && (isManageMode || hasCat('music') || selectedCategoryFilter === 'music')) {
      pills.push({ value: 'music', label: 'Muzik' });
    }
    if (isAdmin && (isManageMode || hasCat('hidden') || selectedCategoryFilter === 'hidden')) {
      pills.push({ value: 'hidden', label: 'Gizli' });
    }
    return pills;
  }, [accessibleSourcesCount, allSources, favoritesCount, isAdmin, isManageMode, selectedCategoryFilter]);

  function handleToggleManageMode() {
    if (isManageMode) {
      setEditingId(null);
    }
    onToggleManageMode();
  }

  function startEditing(source: StreamSource) {
    if (!isAdmin) return;
    const initialUrls = source.urls && source.urls.length > 0 ? [...source.urls] : [source.url];
    setEditingId(source.id);
    setEditName(source.name);
    setEditUrls(initialUrls);
    setEditCategory(source.category);
    setMergeTargetId('');
  }

  function cancelEditing() {
    setEditingId(null);
    setEditName('');
    setEditUrls(['']);
    setEditCategory('sports');
    setMergeTargetId('');
  }

  function handleEditUrlChange(index: number, value: string) {
    setEditUrls((prev) => prev.map((item, idx) => (idx === index ? value : item)));
  }

  function handleAddEditBackupUrl() {
    setEditUrls((prev) => [...prev, '']);
  }

  function handleRemoveEditUrl(index: number) {
    setEditUrls((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((_, idx) => idx !== index);
    });
  }

  function handlePromoteEditUrlToPrimary(index: number) {
    if (index <= 0) return;
    setEditUrls((prev) => {
      if (index >= prev.length) return prev;
      const next = [...prev];
      const [chosen] = next.splice(index, 1);
      next.unshift(chosen);
      return next;
    });
  }

  async function handleSaveEdit(id: string) {
    const ok = await onUpdateSource(id, {
      name: editName,
      urls: editUrls,
      category: editCategory,
    });
    if (ok) {
      setEditingId(null);
    }
  }

  async function handleMergeClick(sourceId: string) {
    if (!mergeTargetId || isMerging) return;
    setIsMerging(true);
    try {
      const ok = await onMergeSourceIntoTarget(sourceId, mergeTargetId);
      if (ok) {
        setEditingId(null);
        setMergeTargetId('');
      }
    } finally {
      setIsMerging(false);
    }
  }

  async function handleDelete(id: string) {
    await onRemoveSource(id);
    if (editingId === id) {
      setEditingId(null);
    }
  }

  async function handleToggleEnabledClick(id: string) {
    if (!isAdmin || togglingEnabledId === id) return;
    setTogglingEnabledId(id);
    try {
      await onToggleSourceEnabled(id);
    } finally {
      setTogglingEnabledId(null);
    }
  }

  function handleDragStart(event: DragEvent<HTMLElement>, sourceId: string) {
    if (!canReorder) return;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', sourceId);
    setDraggingSourceId(sourceId);
    setDragOverSourceId(sourceId);
  }

  function handleDragOver(event: DragEvent<HTMLElement>, sourceId: string) {
    if (!draggingSourceId || !canReorder) return;
    event.preventDefault();
    if (dragOverSourceId !== sourceId) {
      onReorderPreview(draggingSourceId, sourceId);
      setDragOverSourceId(sourceId);
    }
  }

  function handleDrop(sourceId: string) {
    if (!draggingSourceId || !canReorder) return;
    const fromId = draggingSourceId;
    setDraggingSourceId(null);
    setDragOverSourceId(null);
    onReorderDrop(fromId, sourceId);
  }

  function handleDragEnd() {
    setDraggingSourceId(null);
    setDragOverSourceId(null);
  }

  return (
    <div className="space-y-2.5 rounded-xl border border-zinc-800/90 bg-zinc-900/55 p-3">
      {canViewContent && (
        <>
          <div className="flex items-center gap-1.5">
            <div className="relative min-w-0 flex-1">
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => onChangeSearchQuery(event.target.value)}
                placeholder="Kanal ara..."
                className="w-full rounded-lg border border-zinc-700/90 bg-zinc-950 py-1.5 pl-3 pr-7 text-sm text-zinc-100 outline-none transition focus:border-cyan-400"
              />
              {hasActiveSearch && (
                <button
                  type="button"
                  onClick={() => onChangeSearchQuery('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-xs text-zinc-400 hover:text-white"
                  title="Aramayi temizle"
                >
                  ✕
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onToggleTvMode}
              className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                isTvMode
                  ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-200'
                  : 'border-zinc-700/90 bg-zinc-950 text-zinc-300 hover:border-zinc-500'
              }`}
              title="Buyuk ekran ve TV kumanda navigasyon modu"
            >
              📺 TV
            </button>

            {isAdmin && (
              <button
                type="button"
                onClick={handleToggleManageMode}
                className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  isManageMode
                    ? 'border-amber-400/80 bg-amber-400/15 text-amber-200'
                    : 'border-zinc-700/90 bg-zinc-950 text-zinc-300 hover:border-cyan-400 hover:text-cyan-200'
                }`}
                title="Siralama, silme, aktif/pasif ve saglik taramasi araclarini goster/gizle"
              >
                {isManageMode ? '✓ Bitti' : '✏️ Duzenle'}
              </button>
            )}
          </div>

          {isTvMode ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {tvCategoryOptions.map((option, index) => {
                const isSelected = selectedCategoryFilter === option.value;
                const isTvFocused = tvFocusArea === 'categories' && tvCategoryIndex === index;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => {
                      onSelectCategoryFilter(option.value);
                      onTvFocusCategory(index);
                    }}
                    className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition ${
                      isSelected
                        ? 'border-cyan-400 bg-cyan-400/15 text-cyan-100'
                        : 'border-zinc-700 bg-black text-zinc-200 hover:border-zinc-500'
                    } ${
                      isTvFocused
                        ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-black'
                        : ''
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1">
              {categoryPills.map((pill) => {
                const isSelected = selectedCategoryFilter === pill.value;
                return (
                  <button
                    key={pill.value}
                    type="button"
                    onClick={() => onSelectCategoryFilter(pill.value)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      isSelected
                        ? pill.value === 'favorites'
                          ? 'border-amber-400/80 bg-amber-400/15 text-amber-100'
                          : 'border-cyan-400/80 bg-cyan-500/15 text-cyan-100'
                        : 'border-zinc-800 bg-zinc-950/80 text-zinc-300 hover:border-zinc-600 hover:text-white'
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="space-y-1.5 rounded-lg border border-zinc-800/90 bg-zinc-950/80 px-2 py-1.5 text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    onChangeQualitySortMode(qualitySortMode === 'fps_first' ? 'off' : 'fps_first')
                  }
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold transition ${
                    isManageMode
                      ? 'border-zinc-800 bg-zinc-900 text-zinc-500'
                      : qualitySortMode === 'fps_first'
                      ? 'border-emerald-400/80 bg-emerald-500/15 text-emerald-100 hover:border-emerald-300'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500 hover:text-white'
                  }`}
                  title="50/60 FPS kanallari en uste tasir; 50 FPS cikmazsa bile kanallari otomatik olarak en yuksek cozunurlukten dusuge (4K -> 1080p -> 720p -> SD) siralar"
                >
                  <span>⚡ 50FPS+Çöz.</span>
                  {!isManageMode && qualitySortMode === 'fps_first' && healthSummary.highFps > 0 && (
                    <span className="rounded bg-emerald-400/25 px-1 text-[10px] text-emerald-100">
                      {healthSummary.highFps}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onChangeQualitySortMode(
                      qualitySortMode === 'resolution_first' ? 'off' : 'resolution_first',
                    )
                  }
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold transition ${
                    isManageMode
                      ? 'border-zinc-800 bg-zinc-900 text-zinc-500'
                      : qualitySortMode === 'resolution_first'
                      ? 'border-cyan-400/80 bg-cyan-500/15 text-cyan-100 hover:border-cyan-300'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500 hover:text-white'
                  }`}
                  title="FPS fark etmeksizin en yuksek cozunurluklu kanallari (4K -> 1080p -> 720p -> SD) en uste siralar; ayni cozunurlukte 50+ FPS olanlara oncelik verir"
                >
                  <span>📺 Çözünürlük</span>
                  {!isManageMode &&
                    qualitySortMode === 'resolution_first' &&
                    healthSummary.uhdCount + healthSummary.fhd1080Count > 0 && (
                      <span className="rounded bg-cyan-400/25 px-1 text-[10px] text-cyan-100">
                        {healthSummary.uhdCount + healthSummary.fhd1080Count}
                      </span>
                    )}
                </button>

                {isManageMode && qualitySortMode !== 'off' && (
                  <span className="text-[10px] text-amber-300">(Sabit)</span>
                )}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onToggleAutoHealthCheck}
                  className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition ${
                    autoHealthCheckEnabled
                      ? 'border-cyan-500/45 bg-cyan-500/10 text-cyan-200 hover:border-cyan-400'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-600'
                  }`}
                  title="Secili kategoriyi arka planda 3.5 dakikada bir otomatik Cozunurluk ve FPS taramasindan gecirir"
                >
                  Oto: {autoHealthCheckEnabled ? 'Acik' : 'Kapali'}
                </button>

                <button
                  type="button"
                  onClick={onRunFpsScan}
                  disabled={isHealthScanRunning}
                  className="rounded-md border border-cyan-500/50 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-100 transition hover:border-cyan-400 hover:bg-cyan-500/20 disabled:opacity-55"
                  title="Bu kategorideki kanallarin canli Cozunurluk (4K/1080p/720p) ve FPS degerlerini simdi tara (acik kanal kesilmez)"
                >
                  {isHealthScanRunning ? 'Taraniyor...' : '↻ Kalite Tara'}
                </button>
              </div>
            </div>

            {healthSummary.measured > 0 && (
              <div className="flex flex-wrap items-center gap-1 border-t border-zinc-800/80 pt-1.5 text-[10px]">
                {healthSummary.uhdCount > 0 && (
                  <span className="rounded border border-purple-400/55 bg-purple-500/15 px-1.5 py-0.5 font-bold text-purple-200">
                    4K/2K: {healthSummary.uhdCount}
                  </span>
                )}
                <span
                  className={`rounded border px-1.5 py-0.5 font-semibold ${
                    healthSummary.fhd1080Count > 0
                      ? 'border-cyan-400/55 bg-cyan-500/15 text-cyan-100'
                      : 'border-zinc-800 bg-zinc-900/80 text-zinc-500'
                  }`}
                >
                  1080p: {healthSummary.fhd1080Count}
                </span>
                <span
                  className={`rounded border px-1.5 py-0.5 font-semibold ${
                    healthSummary.hd720Count > 0
                      ? 'border-sky-400/45 bg-sky-500/15 text-sky-100'
                      : 'border-zinc-800 bg-zinc-900/80 text-zinc-500'
                  }`}
                >
                  720p: {healthSummary.hd720Count}
                </span>
                {healthSummary.sdCount > 0 && (
                  <span className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-zinc-300">
                    SD: {healthSummary.sdCount}
                  </span>
                )}
                <span
                  className={`rounded border px-1.5 py-0.5 font-semibold ${
                    healthSummary.highFps > 0
                      ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-100'
                      : 'border-zinc-800 bg-zinc-900/80 text-zinc-500'
                  }`}
                >
                  50+ FPS: {healthSummary.highFps}
                </span>
              </div>
            )}
          </div>

          {!isManageMode && healthScanMessage && (
            <p className="px-1 text-[11px] text-cyan-200/90">{healthScanMessage}</p>
          )}

          {isAdmin && isManageMode && (
            <div className="space-y-2 rounded-lg border border-amber-500/30 bg-zinc-950/90 p-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={statusFilter}
                  onChange={(event) =>
                    onSelectStatusFilter(event.target.value as SourceStatusFilter)
                  }
                  className="rounded border border-zinc-700 bg-black px-2 py-1 text-xs text-zinc-200"
                  title="Aktif / Pasif durum filtresi"
                >
                  <option value="all">Durum: Tumu</option>
                  <option value="enabled">Sadece Aktif</option>
                  <option value="disabled">Pasif ({disabledSourcesCount})</option>
                </select>

                <button
                  type="button"
                  onClick={onApplyAlphabeticalSort}
                  className="rounded border border-zinc-700 bg-black px-2 py-1 text-xs text-zinc-200 transition hover:border-zinc-500"
                >
                  A-Z Sirala
                </button>

                {onQuickOpenAddSource && (
                  <button
                    type="button"
                    onClick={onQuickOpenAddSource}
                    className="ml-auto rounded border border-cyan-500/50 bg-cyan-500/10 px-2.5 py-1 text-xs font-medium text-cyan-200 transition hover:border-cyan-400"
                  >
                    + Kanal Ekle
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-800/80 pt-2">
                <button
                  type="button"
                  onClick={onRunManualHealthScan}
                  disabled={isHealthScanRunning}
                  className="rounded border border-cyan-600/60 bg-cyan-500/10 px-2 py-1 text-[11px] font-medium text-cyan-200 transition hover:border-cyan-400 disabled:opacity-50"
                >
                  {isHealthScanRunning ? 'Taraniyor...' : 'Tumunu Tara'}
                </button>
                <button
                  type="button"
                  onClick={onToggleAutoHealthCheck}
                  className="rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 transition hover:border-zinc-500"
                >
                  Oto Tarama: {autoHealthCheckEnabled ? 'Acik' : 'Kapali'}
                </button>
                <span className="ml-auto text-[11px] text-zinc-400">
                  1080p+: {healthSummary.uhdCount + healthSummary.fhd1080Count} • 720p: {healthSummary.hd720Count} • 50+ FPS: {healthSummary.highFps} • {healthSummary.failed} hata
                </span>
              </div>

              {healthScanMessage && (
                <p className="text-[11px] text-emerald-300">{healthScanMessage}</p>
              )}

              {!canReorder && (
                <p className="text-[11px] text-amber-200/90">
                  Surukle-birak siralama icin &quot;Tumu&quot; kategorisini secin ve aramayi temizleyin.
                </p>
              )}

              {storageMode === 'cloud' && !supportsCloudOrdering && (
                <p className="text-[11px] text-amber-300">
                  Kalici bulut siralamasi icin stream_sources tablosuna sort_order kolonu ekleyin.
                </p>
              )}
            </div>
          )}

          {isTvMode && (
            <p className="rounded-lg border border-emerald-500/25 bg-black/80 px-2.5 py-1.5 text-[11px] leading-relaxed text-zinc-300">
              <span className="font-semibold text-emerald-300">Kumanda:</span> CH+/CH- kanal • 1-9
              numara • 0 Zap • Kirmizi: Yenile • Yesil: Yedek • Sari: Liste • Mavi: Sahne
            </p>
          )}
        </>
      )}

      <div className="space-y-1.5">
        {isLoadingSources && <p className="py-2 text-xs text-zinc-400">Kanallar yukleniyor...</p>}
        {!canViewContent && !isLoadingSources && (
          <p className="py-2 text-xs text-zinc-400">
            Kanallari goruntulemek icin hesabiniza giris yapin.
          </p>
        )}

        {canViewContent &&
          visibleSources.map((source, index) => {
            const isActive = source.id === activeSourceId;
            const isDragging = draggingSourceId === source.id;
            const isDragOver = dragOverSourceId === source.id;
            const isFocused = focusedSourceId === source.id;
            const isFavorite = favoriteIds.has(source.id);
            const isToggling = togglingEnabledId === source.id;
            const sourceOrder = index + 1;
            const urlCount = source.urls?.length ?? 1;
            const backupCount = Math.max(0, urlCount - 1);
            const health = sourceHealthById[source.id];
            const isTvPlayingThis = canCastToTv && source.id === tvActiveSourceId;
            const mergeCandidates =
              editingId === source.id
                ? allSources.filter((item) => item.id !== source.id)
                : [];

            return (
              <article
                key={source.id}
                ref={(node) => {
                  sourceItemRefs.current[source.id] = node;
                }}
                onClick={() => {
                  onSelectSource(source.id);
                  if (isTvMode && source.enabled) {
                    onTvFocusSource(source.id);
                  }
                }}
                onMouseEnter={() => {
                  if (isTvMode && source.enabled) {
                    onTvFocusSource(source.id);
                  }
                }}
                onDragOver={(event) => handleDragOver(event, source.id)}
                onDrop={() => handleDrop(source.id)}
                className={`cursor-pointer rounded-lg border transition ${
                  isTvMode ? 'px-3.5 py-3' : 'px-2.5 py-2'
                } ${
                  isActive
                    ? 'border-cyan-400/85 bg-cyan-950/25 shadow-[inset_3px_0_0_0_rgb(34,211,238)]'
                    : 'border-zinc-800/90 bg-black/75 hover:border-zinc-600'
                } ${!source.enabled ? 'border-dashed opacity-60' : ''} ${
                  isDragOver ? 'border-cyan-300 bg-cyan-400/10' : ''
                } ${isDragging ? 'opacity-45' : ''} ${
                  isTvMode && isFocused
                    ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-black'
                    : ''
                }`}
              >
                {(() => {
                  const resMetrics = parseResolutionMetrics(health?.bestResolution);
                  const bestPreferredIdx =
                    qualitySortMode === 'resolution_first'
                      ? health?.bestResVariantIndex ?? health?.bestVariantIndex ?? 0
                      : health?.bestVariantIndex ?? 0;

                  const qualityBadgesJsx =
                    scanningSourceId === source.id ? (
                      <span className="shrink-0 rounded border border-cyan-400/45 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] font-medium text-cyan-200">
                        Olculuyor...
                      </span>
                    ) : (
                      <>
                        {resMetrics.shortLabel && (
                          <span
                            className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold tracking-tight ${
                              resMetrics.bucket === 'uhd'
                                ? 'border-purple-400/70 bg-purple-500/20 text-purple-100'
                                : resMetrics.bucket === '1080p'
                                ? 'border-cyan-400/70 bg-cyan-500/15 text-cyan-100'
                                : resMetrics.bucket === '720p'
                                ? 'border-sky-400/50 bg-sky-500/15 text-sky-100'
                                : 'border-zinc-700 bg-zinc-900/90 text-zinc-400'
                            }`}
                            title={
                              health?.bestResolution
                                ? `${health.bestResolution}${health.detail ? ` • ${health.detail}` : ''}`
                                : health?.detail
                            }
                          >
                            {resMetrics.shortLabel}
                          </span>
                        )}

                        {typeof health?.bestFps === 'number' ? (
                          <span
                            className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold tracking-tight ${
                              isHighFpsValue(health.bestFps)
                                ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-100'
                                : 'border-zinc-700 bg-zinc-900/90 text-zinc-400'
                            }`}
                            title={health.detail}
                          >
                            {health.bestFps} FPS
                            {bestPreferredIdx > 0 && !isActive ? `·Y${bestPreferredIdx}` : ''}
                          </span>
                        ) : (
                          !resMetrics.shortLabel &&
                          isAdmin &&
                          health &&
                          !isManageMode && (
                            <span
                              className={`h-2 w-2 shrink-0 rounded-full ${
                                health.status === 'ok' ? 'bg-emerald-400' : 'bg-amber-400'
                              }`}
                              title={`${
                                health.status === 'ok' ? 'Calisiyor' : 'Sorunlu'
                              } • ${health.detail}`}
                            />
                          )
                        )}
                      </>
                    );

                  if (isAdmin && isManageMode) {
                    return (
                      <div className="space-y-1.5">
                        {/* Ust Satir: Yalnizca Surukleme, Favori ve Tam Okunabilir Kanal Adi (... kesilmesi olmaz!) */}
                        <div className="flex items-start gap-1.5">
                          {canReorder && (
                            <button
                              type="button"
                              draggable
                              onDragStart={(event) => handleDragStart(event, source.id)}
                              onDragEnd={handleDragEnd}
                              onClick={(event) => event.stopPropagation()}
                              className="mt-0.5 shrink-0 cursor-grab rounded px-1 py-0.5 text-xs text-zinc-400 hover:text-zinc-200 active:cursor-grabbing"
                              title="Siralamak icin surukle"
                            >
                              ⋮⋮
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              onToggleFavorite(source.id);
                            }}
                            className={`mt-0.5 shrink-0 rounded px-1 py-0.5 text-sm leading-none transition ${
                              isFavorite
                                ? 'text-amber-400 hover:text-amber-300'
                                : 'text-zinc-600 hover:text-amber-300'
                            }`}
                            title={isFavorite ? 'Favorilerden cikar' : 'Favorilere ekle'}
                          >
                            {isFavorite ? '★' : '☆'}
                          </button>

                          <p
                            className={`min-w-0 flex-1 break-words font-semibold leading-snug ${
                              isTvMode ? 'text-base' : 'text-sm'
                            } ${isActive ? 'text-white' : 'text-zinc-100'}`}
                            title={source.name}
                          >
                            <span className="mr-1.5 text-xs font-normal text-zinc-500">
                              {sourceOrder}.
                            </span>
                            {source.name}
                          </p>
                        </div>

                        {/* Alt Satir: Etiketler (Sol) + Yonetim Butonlari (Sag) */}
                        <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-zinc-800/70 pt-1.5">
                          <div className="flex flex-wrap items-center gap-1 text-[10.5px]">
                            <span className="rounded border border-zinc-800 bg-zinc-900/90 px-1.5 py-0.5 text-zinc-400">
                              {categoryLabel(source.category)}
                            </span>

                            {sourceHasHuhuFixedUrl(source) && (
                              <span
                                className="rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 font-medium text-emerald-200"
                                title="Kalici Huhu kanali"
                              >
                                Huhu
                              </span>
                            )}

                            {backupCount > 0 && (
                              <span
                                className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-zinc-300"
                                title={`${backupCount} yedek yayin linki kayitli`}
                              >
                                +{backupCount} yedek
                              </span>
                            )}

                            {qualityBadgesJsx}

                            {health && (
                              <span
                                className={
                                  health.status === 'ok' ? 'text-emerald-300' : 'text-amber-300'
                                }
                                title={`${health.detail} • ${formatDateTime(
                                  new Date(health.checkedAt).toISOString(),
                                )}`}
                              >
                                {health.status === 'ok' ? '●' : '⚠'}
                              </span>
                            )}
                          </div>

                          <div className="ml-auto flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              disabled={isToggling}
                              onClick={(event) => {
                                event.stopPropagation();
                                void handleToggleEnabledClick(source.id);
                              }}
                              className={`rounded border px-2 py-0.5 text-[11px] font-medium transition disabled:opacity-60 ${
                                source.enabled
                                  ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                                  : 'border-amber-500/50 bg-amber-500/10 text-amber-300'
                              }`}
                            >
                              {isToggling ? '...' : source.enabled ? 'Aktif' : 'Pasif'}
                            </button>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                if (editingId === source.id) {
                                  cancelEditing();
                                } else {
                                  startEditing(source);
                                }
                              }}
                              className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-200 hover:border-cyan-400 hover:text-cyan-200"
                            >
                              Duzenle
                            </button>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                void handleDelete(source.id);
                              }}
                              className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-400 hover:border-rose-400 hover:text-rose-300"
                            >
                              Sil
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            onToggleFavorite(source.id);
                          }}
                          className={`shrink-0 rounded px-1 py-0.5 text-sm leading-none transition ${
                            isFavorite
                              ? 'text-amber-400 hover:text-amber-300'
                              : 'text-zinc-600 hover:text-amber-300'
                          }`}
                          title={isFavorite ? 'Favorilerden cikar' : 'Favorilere ekle'}
                          aria-label={isFavorite ? 'Favorilerden cikar' : 'Favorilere ekle'}
                        >
                          {isFavorite ? '★' : '☆'}
                        </button>

                        <p
                          className={`line-clamp-2 min-w-0 flex-1 break-words font-medium leading-snug ${
                            isTvMode ? 'text-base' : 'text-sm'
                          } ${isActive ? 'text-white' : 'text-zinc-100'}`}
                          title={source.name}
                        >
                          <span className="mr-1.5 text-xs text-zinc-500">{sourceOrder}.</span>
                          {source.name}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {qualityBadgesJsx}

                        {isTvPlayingThis && (
                          <span className="shrink-0 rounded border border-emerald-400/60 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                            TV
                          </span>
                        )}

                        {backupCount > 0 && (
                          <span
                            className="shrink-0 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300"
                            title={`${backupCount} yedek yayin linki kayitli`}
                          >
                            +{backupCount}
                          </span>
                        )}

                        {!source.enabled && (
                          <span className="shrink-0 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                            Pasif
                          </span>
                        )}

                        {canCastToTv && source.enabled && (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              const preferredVar =
                                bestPreferredIdx > 0 && bestPreferredIdx < urlCount
                                  ? bestPreferredIdx
                                  : 0;
                              onCastSourceToTv(source.id, source.name, preferredVar);
                            }}
                            className={`shrink-0 rounded border px-2 py-1 text-[11px] font-semibold transition active:scale-[0.97] ${
                              isTvPlayingThis
                                ? 'border-emerald-400 bg-emerald-500/25 text-emerald-100'
                                : 'border-zinc-700 bg-zinc-900/90 text-emerald-200 hover:border-emerald-400 hover:bg-emerald-500/15'
                            }`}
                            title="Bu kanali en yuksek kaliteli yedegiyle dogrudan TV ekraninda ac"
                          >
                            📺
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {isActive && urlCount > 1 && source.enabled && (
                  <div
                    className="mt-2 flex flex-wrap items-center gap-1 border-t border-zinc-800/80 pt-1.5"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <span className="mr-0.5 text-[10px] text-zinc-400">Link:</span>
                    {source.urls.map((_, vIdx) => {
                      const selected = activeVariantIndex === vIdx;
                      const vFps = health?.variantFps?.[vIdx];
                      const vResShort = parseResolutionMetrics(
                        health?.variantResolutions?.[vIdx],
                      ).shortLabel;
                      const vHigh = isHighFpsValue(vFps);
                      const vMeta = [
                        vResShort,
                        typeof vFps === 'number' ? `${vFps}fps` : '',
                      ]
                        .filter(Boolean)
                        .join(' ');
                      return (
                        <button
                          key={`${source.id}-var-${vIdx}`}
                          type="button"
                          onClick={() => onSelectSourceVariant(source.id, vIdx)}
                          className={`rounded border px-2 py-0.5 text-[11px] font-medium transition ${
                            selected
                              ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                              : vHigh
                              ? 'border-emerald-400/60 bg-emerald-500/10 text-emerald-200 hover:border-emerald-300'
                              : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-cyan-500/60'
                          }`}
                        >
                          {getSourceVariantLabel(vIdx)}
                          {vMeta ? ` · ${vMeta}` : ''}
                        </button>
                      );
                    })}
                  </div>
                )}

                {isTvPlayingThis && !isActive && urlCount > 1 && source.enabled && (
                  <div
                    className="mt-2 flex flex-wrap items-center gap-1 border-t border-emerald-500/20 pt-1.5"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <span className="mr-0.5 text-[10px] text-emerald-300/90">TV Link:</span>
                    {source.urls.map((_, vIdx) => {
                      const tvSelected = tvActiveVariantIndex === vIdx;
                      const vFps = health?.variantFps?.[vIdx];
                      const vResShort = parseResolutionMetrics(
                        health?.variantResolutions?.[vIdx],
                      ).shortLabel;
                      const vMeta = [
                        vResShort,
                        typeof vFps === 'number' ? `${vFps}fps` : '',
                      ]
                        .filter(Boolean)
                        .join(' ');
                      return (
                        <button
                          key={`${source.id}-tv-var-${vIdx}`}
                          type="button"
                          onClick={() => onCastSourceToTv(source.id, source.name, vIdx)}
                          className={`rounded border px-2 py-0.5 text-[11px] font-medium transition ${
                            tvSelected
                              ? 'border-emerald-400 bg-emerald-500/25 text-emerald-100'
                              : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-emerald-400/60'
                          }`}
                        >
                          {getSourceVariantLabel(vIdx)}
                          {vMeta ? ` · ${vMeta}` : ''}
                        </button>
                      );
                    })}
                  </div>
                )}

                {isAdmin && editingId === source.id && (
                  <div
                    className="mt-2.5 space-y-2.5 border-t border-zinc-800 pt-2.5"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <input
                      value={editName}
                      onChange={(event) => setEditName(event.target.value)}
                      placeholder="Kaynak adi"
                      className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm outline-none transition focus:border-cyan-400"
                    />

                    <div className="space-y-1.5">
                      <p className="text-[11px] text-zinc-400">
                        Yayin Linkleri (Ilk sira Ana Yayin olarak acilir):
                      </p>
                      {editUrls.map((urlVal, uIdx) => (
                        <div key={`edit-url-${uIdx}`} className="flex items-center gap-1.5">
                          <span
                            className={`shrink-0 rounded border px-2 py-1 text-[11px] font-medium ${
                              uIdx === 0
                                ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-200'
                                : 'border-zinc-700 bg-zinc-900 text-zinc-300'
                            }`}
                          >
                            {uIdx === 0 ? 'Ana' : `Yedek ${uIdx}`}
                          </span>
                          <input
                            value={urlVal}
                            onChange={(event) => handleEditUrlChange(uIdx, event.target.value)}
                            placeholder="https://..."
                            className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs outline-none transition focus:border-cyan-400"
                          />
                          {uIdx > 0 && (
                            <button
                              type="button"
                              onClick={() => handlePromoteEditUrlToPrimary(uIdx)}
                              className="shrink-0 rounded border border-zinc-700 px-2 py-1 text-[11px] text-cyan-200 transition hover:border-cyan-400"
                              title="Ana Yayin yap"
                            >
                              Ana Yap
                            </button>
                          )}
                          {editUrls.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveEditUrl(uIdx)}
                              className="shrink-0 rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-400 transition hover:border-rose-400 hover:text-rose-300"
                            >
                              Sil
                            </button>
                          )}
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={handleAddEditBackupUrl}
                        className="rounded-md border border-dashed border-cyan-500/40 px-2.5 py-1 text-xs text-cyan-200 transition hover:border-cyan-400 hover:bg-cyan-500/10"
                      >
                        + Yedek Link Ekle
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={editCategory}
                        onChange={(event) =>
                          setEditCategory(event.target.value as SourceCategory)
                        }
                        className="rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs"
                      >
                        <option value="sports">Mac Yayinlari</option>
                        <option value="film">Film</option>
                        <option value="tv">TV</option>
                        <option value="music">Muzik</option>
                        <option value="hidden">Gizli (Sadece Admin)</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(source.id)}
                        className="ml-auto rounded-md bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-cyan-400"
                      >
                        Kaydet
                      </button>
                      <button
                        type="button"
                        onClick={cancelEditing}
                        className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-zinc-500"
                      >
                        Iptal
                      </button>
                    </div>

                    {mergeCandidates.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-800/80 pt-2 text-xs">
                        <span className="text-[11px] text-zinc-400">Baska kanala yedek tasi:</span>
                        <select
                          value={mergeTargetId}
                          onChange={(event) => setMergeTargetId(event.target.value)}
                          className="min-w-[130px] flex-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-200"
                        >
                          <option value="">Hedef kanal sec...</option>
                          {mergeCandidates.map((cand) => (
                            <option key={cand.id} value={cand.id}>
                              {cand.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={!mergeTargetId || isMerging}
                          onClick={() => void handleMergeClick(source.id)}
                          className="rounded border border-amber-400/60 bg-amber-400/10 px-2.5 py-1 text-xs font-medium text-amber-200 transition hover:border-amber-300 disabled:opacity-50"
                        >
                          {isMerging ? 'Tasiniyor...' : 'Yedek Yap'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}

        {canViewContent && !isLoadingSources && visibleSources.length === 0 && (
          <p className="py-3 text-center text-xs text-zinc-400">
            {hasActiveSearch
              ? `"${searchQuery}" aramasina uygun kanal bulunamadi.`
              : selectedCategoryFilter === 'favorites'
              ? 'Henuz favori kanal eklemedin. Kanallarin yanindaki ☆ yildiza basarak ekleyebilirsin.'
              : 'Bu kategoride kaynak bulunmuyor.'}
          </p>
        )}
      </div>
    </div>
  );
}
