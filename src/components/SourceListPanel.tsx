import { DragEvent, useEffect, useRef, useState } from 'react';
import type {
  CategoryFilter,
  SourceCategory,
  SourceHealthRecord,
  SourceStatusFilter,
  StorageMode,
  StreamSource,
  TvFocusArea,
} from '../types/stream';
import {
  categoryLabel,
  formatDateTime,
  getSourceVariantLabel,
} from '../utils/streamHelpers';
import { sourceHasHuhuFixedUrl } from '../utils/huhuHelpers';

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
  showSourceList: boolean;
  onToggleShowSourceList: () => void;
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
  sourceHealthById: Record<string, SourceHealthRecord>;
  healthSummary: { ok: number; failed: number };
  autoHealthCheckEnabled: boolean;
  onToggleAutoHealthCheck: () => void;
  isHealthScanRunning: boolean;
  healthScanMessage: string;
  onRunManualHealthScan: () => void;
  onApplyAlphabeticalSort: () => void;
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
  showSourceList,
  onToggleShowSourceList,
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
  sourceHealthById,
  healthSummary,
  autoHealthCheckEnabled,
  onToggleAutoHealthCheck,
  isHealthScanRunning,
  healthScanMessage,
  onRunManualHealthScan,
  onApplyAlphabeticalSort,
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
    isAdmin && selectedCategoryFilter === 'all' && statusFilter === 'all' && !hasActiveSearch;

  useEffect(() => {
    if (!isTvMode || tvFocusArea !== 'sources' || !focusedSourceId) return;
    sourceItemRefs.current[focusedSourceId]?.scrollIntoView({ block: 'nearest' });
  }, [isTvMode, tvFocusArea, focusedSourceId]);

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
    <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
      <button
        type="button"
        onClick={onToggleShowSourceList}
        className="flex w-full items-center justify-between text-left text-sm font-medium text-zinc-200"
      >
        <span>
          Kaynak Listesi ({accessibleSourcesCount}
          {isAdmin && disabledSourcesCount > 0 ? ` • ${disabledSourcesCount} pasif` : ''})
        </span>
        <span className="text-xs text-zinc-400">{showSourceList ? 'Kapat' : 'Ac'}</span>
      </button>

      {showSourceList && (
        <>
          {canViewContent && (
            <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/60 p-2.5">
              <div className="relative flex items-center gap-2">
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => onChangeSearchQuery(event.target.value)}
                  placeholder="Kanal ara (orn: TRT, Spor, Haber)..."
                  className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100 outline-none transition focus:border-cyan-400"
                />
                {hasActiveSearch && (
                  <button
                    type="button"
                    onClick={() => onChangeSearchQuery('')}
                    className="shrink-0 rounded-md border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-zinc-500 hover:text-white"
                  >
                    Temizle
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onSelectCategoryFilter(
                        selectedCategoryFilter === 'favorites' ? 'all' : 'favorites',
                      )
                    }
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                      selectedCategoryFilter === 'favorites'
                        ? 'border-amber-400 bg-amber-400/15 text-amber-200'
                        : 'border-zinc-700 text-zinc-300 hover:border-amber-400/60 hover:text-amber-200'
                    }`}
                  >
                    ★ Favoriler ({favoritesCount})
                  </button>

                  {isAdmin && (
                    <select
                      value={statusFilter}
                      onChange={(event) =>
                        onSelectStatusFilter(event.target.value as SourceStatusFilter)
                      }
                      className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-200"
                      title="Aktif / Pasif durum filtresi"
                    >
                      <option value="all">Durum: Tumu</option>
                      <option value="enabled">Sadece Aktif</option>
                      <option value="disabled">Sadece Pasif ({disabledSourcesCount})</option>
                    </select>
                  )}
                </div>

                <span className="text-[11px] text-zinc-400">
                  Gosterilen: {visibleSources.length} / {accessibleSourcesCount}
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-zinc-500">
              {isAdmin
                ? 'Her kanala birden fazla yedek link ekleyebilir, silmeden Aktif/Pasif yapabilirsin.'
                : 'Kanallari arayabilir, yildizla favorileyebilir veya yedek link secebilirsin.'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onToggleTvMode}
                className={`rounded-md border px-2 py-1 text-xs transition ${
                  isTvMode
                    ? 'border-emerald-400 text-emerald-300 hover:border-emerald-300'
                    : 'border-zinc-700 text-zinc-200 hover:border-zinc-500'
                }`}
              >
                TV Modu: {isTvMode ? 'Acik' : 'Kapali'}
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={onApplyAlphabeticalSort}
                  className="rounded-md border border-zinc-700 px-2 py-1 text-xs text-zinc-200 transition hover:border-zinc-500"
                >
                  A-Z Sirala (Kalici)
                </button>
              )}
              {isTvMode ? (
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-300">
                  <span>Kategori:</span>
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
                        className={`rounded-md border px-3 py-1.5 text-sm font-medium transition ${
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
                <div className="flex items-center gap-2 text-xs text-zinc-300">
                  <span>Kategori:</span>
                  <select
                    value={selectedCategoryFilter}
                    onChange={(event) =>
                      onSelectCategoryFilter(event.target.value as CategoryFilter)
                    }
                    className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs"
                  >
                    <option value="all">Tum kategoriler</option>
                    <option value="favorites">★ Favoriler ({favoritesCount})</option>
                    <option value="sports">Mac Yayinlari</option>
                    {isAdmin && <option value="film">Film</option>}
                    <option value="tv">TV</option>
                    {isAdmin && <option value="music">Muzik</option>}
                    {isAdmin && <option value="hidden">Gizli</option>}
                  </select>
                </div>
              )}
            </div>
          </div>

          {isAdmin && (
            <div className="rounded-md border border-zinc-800 bg-zinc-950/40 p-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleAutoHealthCheck}
                  className="rounded-md border border-zinc-700 px-2 py-1 text-xs text-zinc-200 transition hover:border-zinc-500"
                >
                  Oto Saglik Taramasi: {autoHealthCheckEnabled ? 'Acik' : 'Kapali'}
                </button>
                <button
                  type="button"
                  onClick={onRunManualHealthScan}
                  disabled={isHealthScanRunning}
                  className="rounded-md border border-cyan-600/60 px-2 py-1 text-xs text-cyan-200 transition hover:border-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isHealthScanRunning ? 'Taraniyor...' : 'Simdi Tara'}
                </button>
                <span className="text-xs text-zinc-400">
                  Durum: {healthSummary.ok} calisiyor, {healthSummary.failed} sorunlu
                </span>
              </div>
              <p className="mt-1 text-[11px] text-zinc-500">
                Oto tarama aktif kanallarin tum yedek linklerini arka planda kontrol eder.
              </p>
              {healthScanMessage && (
                <p className="mt-1 text-xs text-emerald-300">{healthScanMessage}</p>
              )}
            </div>
          )}

          {isTvMode && (
            <div className="space-y-1 rounded-md border border-emerald-500/30 bg-black/90 px-2.5 py-2 text-xs text-emerald-200">
              <p className="font-medium text-emerald-300">
                LG webOS / Sihirli Kumanda Modu Aktif
              </p>
              <p className="text-[11px] leading-relaxed text-zinc-300">
                CH+/CH- kanal degistirir • 1-9 rakamlarla kanala atla • 0 onceki kanala doner (Zap)
                • Kirmizi: Yenile • Yesil: Yedek Link • Sari: Liste • Mavi: OLED Sahne
              </p>
            </div>
          )}
          {isAdmin && !canReorder && (
            <p className="text-xs text-amber-300">
              Surukle-birak veya A-Z siralama icin kategori &quot;Tum kategoriler&quot;, durum
              &quot;Tumu&quot; olmali ve arama kutusu bos birakilmalidir.
            </p>
          )}
          {isAdmin && storageMode === 'cloud' && !supportsCloudOrdering && (
            <p className="text-xs text-amber-300">
              Tum izleyicilerde ayni siralama icin stream_sources tablosuna sort_order kolonu
              ekleyin.
            </p>
          )}

          <div className="space-y-2 pr-1">
            {isLoadingSources && <p className="text-sm text-zinc-400">Kaynaklar yukleniyor...</p>}
            {!canViewContent && !isLoadingSources && (
              <p className="text-sm text-zinc-400">
                Kaynaklari listelemek icin once giris yapmalisin.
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
                    className={`cursor-pointer rounded-lg border p-3 transition ${
                      isActive
                        ? 'border-cyan-400/80 bg-black'
                        : 'border-zinc-800 bg-black/75 hover:border-zinc-600'
                    } ${!source.enabled ? 'border-dashed opacity-65' : ''} ${
                      isDragOver ? 'border-cyan-300 bg-cyan-400/5' : ''
                    } ${isDragging ? 'opacity-50' : ''} ${isTvMode ? 'p-4' : ''} ${
                      isTvMode && isFocused
                        ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-black'
                        : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1 text-left">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              onToggleFavorite(source.id);
                            }}
                            className={`shrink-0 rounded px-1 py-0.5 text-sm leading-none transition ${
                              isFavorite
                                ? 'text-amber-400 hover:text-amber-300'
                                : 'text-zinc-500 hover:text-amber-300'
                            }`}
                            title={isFavorite ? 'Favorilerden cikar' : 'Favorilere ekle'}
                            aria-label={isFavorite ? 'Favorilerden cikar' : 'Favorilere ekle'}
                          >
                            {isFavorite ? '★' : '☆'}
                          </button>
                          <p className={`truncate font-medium ${isTvMode ? 'text-base' : 'text-sm'}`}>
                            <span className="mr-1.5 text-zinc-400">{sourceOrder}.</span>
                            {source.name}
                          </p>
                          {canCastToTv && source.id === tvActiveSourceId && (
                            <span className="rounded border border-emerald-400/60 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                              📺 TV&apos;de Acik
                            </span>
                          )}
                          {sourceHasHuhuFixedUrl(source) && (
                            <span
                              className="rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-200"
                              title="Kalici sabit Huhu kimligi kayitli (Oto-tazeleme destekli)"
                            >
                              🔄 Huhu
                            </span>
                          )}
                          {backupCount > 0 && (
                            <span className="rounded border border-cyan-500/40 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] font-medium text-cyan-200">
                              +{backupCount} Yedek
                            </span>
                          )}
                          {!source.enabled && (
                            <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-amber-300">
                              Pasif
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-zinc-400">
                          {categoryLabel(source.category)}
                        </p>
                        {isAdmin && health && (
                          <p
                            className={`text-[11px] ${
                              health.status === 'ok' ? 'text-emerald-300' : 'text-amber-300'
                            }`}
                            title={health.detail}
                          >
                            {health.status === 'ok' ? 'Saglik: Calisiyor' : 'Saglik: Sorunlu'}
                            {health.totalCount && health.totalCount > 1
                              ? ` (${health.workingCount ?? 0}/${health.totalCount} link)`
                              : ''}{' '}
                            - {formatDateTime(new Date(health.checkedAt).toISOString())}
                          </p>
                        )}
                      </div>

                      {((canCastToTv && source.enabled) || isAdmin) && (
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {canCastToTv && source.enabled && (
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                onCastSourceToTv(source.id, source.name, 0);
                              }}
                              className={`rounded border px-2.5 py-1 text-xs font-semibold transition active:scale-[0.97] ${
                                source.id === tvActiveSourceId
                                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100 hover:bg-emerald-500/30'
                                  : 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200 hover:border-emerald-400 hover:bg-emerald-500/20'
                              }`}
                              title="Telefonda oynatmadan dogrudan acik TV ekraninda baslat"
                            >
                              📺 TV&apos;de Ac
                            </button>
                          )}
                          {isAdmin && canReorder && (
                            <button
                              type="button"
                              draggable
                              onDragStart={(event) => handleDragStart(event, source.id)}
                              onDragEnd={handleDragEnd}
                              onClick={(event) => event.stopPropagation()}
                              className="cursor-grab rounded border border-zinc-700 px-2 py-1 text-xs text-zinc-300 active:cursor-grabbing"
                              title="Siralamak icin surukle"
                            >
                              Surukle
                            </button>
                          )}
                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                disabled={isToggling}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void handleToggleEnabledClick(source.id);
                                }}
                                className={`rounded border px-2 py-1 text-xs font-medium transition disabled:opacity-60 ${
                                  source.enabled
                                    ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300 hover:border-emerald-400'
                                    : 'border-amber-500/50 bg-amber-500/10 text-amber-300 hover:border-amber-400'
                                }`}
                                title={
                                  source.enabled
                                    ? 'Kaynagi silmeden pasife al (izleyicilerden gizlenir)'
                                    : 'Kaynagi tekrar aktif et'
                                }
                              >
                                {isToggling ? '...' : source.enabled ? 'Aktif' : 'Pasif'}
                              </button>
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  startEditing(source);
                                }}
                                className="rounded border border-zinc-700 px-2 py-1 text-xs text-zinc-200 hover:border-cyan-400 hover:text-cyan-300"
                              >
                                Duzenle
                              </button>
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void handleDelete(source.id);
                                }}
                                className="rounded border border-zinc-700 px-2 py-1 text-xs text-zinc-300 hover:border-red-400 hover:text-red-300"
                              >
                                Sil
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    {isActive && urlCount > 1 && source.enabled && (
                      <div
                        className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-zinc-800/80 pt-2"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <span className="text-[11px] text-zinc-400">Alternatif:</span>
                        {source.urls.map((_, vIdx) => {
                          const selected = activeVariantIndex === vIdx;
                          return (
                            <button
                              key={`${source.id}-var-${vIdx}`}
                              type="button"
                              onClick={() => onSelectSourceVariant(source.id, vIdx)}
                              className={`rounded border px-2 py-0.5 text-[11px] font-medium transition ${
                                selected
                                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                                  : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-cyan-500/60 hover:text-cyan-200'
                              }`}
                            >
                              {getSourceVariantLabel(vIdx)}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {canCastToTv && source.id === tvActiveSourceId && urlCount > 1 && source.enabled && (
                      <div
                        className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-emerald-500/20 pt-2"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <span className="text-[11px] text-emerald-300/90">TV Yedek Sec:</span>
                        {source.urls.map((_, vIdx) => {
                          const tvSelected = tvActiveVariantIndex === vIdx;
                          return (
                            <button
                              key={`${source.id}-tv-var-${vIdx}`}
                              type="button"
                              onClick={() => onCastSourceToTv(source.id, source.name, vIdx)}
                              className={`rounded border px-2 py-0.5 text-[11px] font-medium transition ${
                                tvSelected
                                  ? 'border-emerald-400 bg-emerald-500/25 text-emerald-100'
                                  : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-emerald-400/60 hover:text-emerald-200'
                              }`}
                            >
                              {getSourceVariantLabel(vIdx)}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {isAdmin && editingId === source.id && (
                      <div
                        className="mt-3 space-y-2.5 border-t border-zinc-800 pt-3"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <input
                          value={editName}
                          onChange={(event) => setEditName(event.target.value)}
                          placeholder="Kaynak adi"
                          className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none transition focus:border-cyan-400"
                        />

                        <div className="space-y-1.5">
                          <p className="text-[11px] text-zinc-400">
                            Yayin Linkleri (Ilk sira Ana Yayin olarak acilir):
                          </p>
                          {editUrls.map((urlVal, uIdx) => (
                            <div key={`edit-url-${uIdx}`} className="flex items-center gap-1.5">
                              <span
                                className={`shrink-0 rounded border px-2 py-1.5 text-[11px] font-medium ${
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
                                className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-sm outline-none transition focus:border-cyan-400"
                              />
                              {uIdx > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handlePromoteEditUrlToPrimary(uIdx)}
                                  className="shrink-0 rounded border border-zinc-700 px-2 py-1.5 text-[11px] text-cyan-200 transition hover:border-cyan-400"
                                  title="Bu yedek linki Ana Yayin (1. sira) yap"
                                >
                                  Ana Yap
                                </button>
                              )}
                              {editUrls.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveEditUrl(uIdx)}
                                  className="shrink-0 rounded border border-zinc-700 px-2 py-1.5 text-[11px] text-zinc-400 transition hover:border-rose-400 hover:text-rose-300"
                                  title="Bu linki sil"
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
                            className="rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm"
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
                            className="ml-auto rounded-md bg-cyan-500 px-3 py-2 text-xs font-medium text-zinc-950 hover:bg-cyan-400"
                          >
                            Kaydet
                          </button>
                          <button
                            type="button"
                            onClick={cancelEditing}
                            className="rounded-md border border-zinc-700 px-3 py-2 text-xs text-zinc-200 hover:border-zinc-500"
                          >
                            Iptal
                          </button>
                        </div>

                        {mergeCandidates.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-800/80 pt-2.5 text-xs">
                            <span className="text-[11px] text-zinc-400">
                              Baska kanala yedek olarak tasi:
                            </span>
                            <select
                              value={mergeTargetId}
                              onChange={(event) => setMergeTargetId(event.target.value)}
                              className="min-w-[140px] flex-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-200"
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
                              className="rounded border border-amber-400/60 bg-amber-400/10 px-2.5 py-1 text-xs font-medium text-amber-200 transition hover:border-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
                              title="Bu kaynagin tum linklerini secilen kanala yedek olarak ekler ve bu satiri kaldirir"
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
              <p className="text-sm text-zinc-400">
                {hasActiveSearch
                  ? `"${searchQuery}" aramasina uygun kanal bulunamadi.`
                  : selectedCategoryFilter === 'favorites'
                  ? 'Henuz favori kanal eklemedin. Kanallarin yanindaki ☆ yildiza tiklayarak ekleyebilirsin.'
                  : 'Bu filtrede kaynak yok.'}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
