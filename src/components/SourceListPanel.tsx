import { DragEvent, useEffect, useRef, useState } from 'react';
import type {
  CategoryFilter,
  SourceCategory,
  SourceHealthRecord,
  StorageMode,
  StreamSource,
  TvFocusArea,
} from '../types/stream';
import { categoryLabel, formatDateTime } from '../utils/streamHelpers';

type SourceListPanelProps = {
  accessibleSourcesCount: number;
  visibleSources: StreamSource[];
  activeSourceId: string;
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
  onSelectSource: (id: string) => void;
  onReorderPreview: (fromId: string, toId: string) => void;
  onReorderDrop: (fromId: string, toId: string) => void;
  onUpdateSource: (
    id: string,
    updates: { name: string; url: string; category: SourceCategory },
  ) => Promise<boolean>;
  onRemoveSource: (id: string) => Promise<void>;
};

export function SourceListPanel({
  accessibleSourcesCount,
  visibleSources,
  activeSourceId,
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
  onSelectSource,
  onReorderPreview,
  onReorderDrop,
  onUpdateSource,
  onRemoveSource,
}: SourceListPanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editCategory, setEditCategory] = useState<SourceCategory>('sports');
  const [draggingSourceId, setDraggingSourceId] = useState<string | null>(null);
  const [dragOverSourceId, setDragOverSourceId] = useState<string | null>(null);

  const sourceItemRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    if (!isTvMode || tvFocusArea !== 'sources' || !focusedSourceId) return;
    sourceItemRefs.current[focusedSourceId]?.scrollIntoView({ block: 'nearest' });
  }, [isTvMode, tvFocusArea, focusedSourceId]);

  function startEditing(source: StreamSource) {
    if (!isAdmin) return;
    setEditingId(source.id);
    setEditName(source.name);
    setEditUrl(source.url);
    setEditCategory(source.category);
  }

  function cancelEditing() {
    setEditingId(null);
    setEditName('');
    setEditUrl('');
    setEditCategory('sports');
  }

  async function handleSaveEdit(id: string) {
    const ok = await onUpdateSource(id, {
      name: editName,
      url: editUrl,
      category: editCategory,
    });
    if (ok) {
      setEditingId(null);
    }
  }

  async function handleDelete(id: string) {
    await onRemoveSource(id);
    if (editingId === id) {
      setEditingId(null);
    }
  }

  function handleDragStart(event: DragEvent<HTMLElement>, sourceId: string) {
    if (!isAdmin || selectedCategoryFilter !== 'all') return;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', sourceId);
    setDraggingSourceId(sourceId);
    setDragOverSourceId(sourceId);
  }

  function handleDragOver(event: DragEvent<HTMLElement>, sourceId: string) {
    if (!draggingSourceId || selectedCategoryFilter !== 'all') return;
    event.preventDefault();
    if (dragOverSourceId !== sourceId) {
      onReorderPreview(draggingSourceId, sourceId);
      setDragOverSourceId(sourceId);
    }
  }

  function handleDrop(sourceId: string) {
    if (!draggingSourceId || selectedCategoryFilter !== 'all') return;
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
        <span>Kaynak Listesi ({accessibleSourcesCount})</span>
        <span className="text-xs text-zinc-400">{showSourceList ? 'Kapat' : 'Ac'}</span>
      </button>

      {showSourceList && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-zinc-500">
              {isAdmin
                ? 'Kaynak sayisinda limit yok. Istedigin kadar kaynak ekleyebilir, surukle-birak ile sirayi degistirebilirsin.'
                : 'Kategori secip kanali ac. Izleyici modunda sadece izleme kontrolleri gosterilir.'}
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
                        className={`rounded-md border px-2 py-1 text-xs transition ${
                          isSelected
                            ? 'border-cyan-400 bg-cyan-400/10 text-cyan-200'
                            : 'border-zinc-700 text-zinc-300 hover:border-zinc-500'
                        } ${
                          isTvFocused
                            ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-zinc-900'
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
                Oto tarama acikken sistem kaynaklari arka planda kontrol eder. Aktif oynatilan
                kaynak taranmaz.
              </p>
              {healthScanMessage && (
                <p className="mt-1 text-xs text-emerald-300">{healthScanMessage}</p>
              )}
            </div>
          )}

          {isTvMode && (
            <p className="text-xs text-emerald-300">
              TV modu aktif: Sol ile sol panele, Sag ile yayin paneline gec. CH+/CH- (veya
              PageUp/PageDown) ile kanal degistir. Yukari/Asagi ile secimi degistir, Enter ile
              uygula.
            </p>
          )}
          {isAdmin && selectedCategoryFilter !== 'all' && (
            <p className="text-xs text-amber-300">
              Siralama yapmak icin kategori filtresini &quot;Tum kategoriler&quot; yap.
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
                const sourceOrder = index + 1;
                const health = sourceHealthById[source.id];

                return (
                  <article
                    key={source.id}
                    ref={(node) => {
                      sourceItemRefs.current[source.id] = node;
                    }}
                    onClick={() => {
                      onSelectSource(source.id);
                      if (isTvMode) {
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
                    className={`rounded-lg border p-3 transition ${
                      isActive ? 'border-cyan-400 bg-zinc-950' : 'border-zinc-800 bg-zinc-950/60'
                    } ${isDragOver ? 'border-cyan-300 bg-cyan-400/5' : ''} ${
                      isDragging ? 'opacity-60' : ''
                    } ${isTvMode ? 'p-4' : ''} ${
                      isTvMode && isFocused
                        ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-zinc-950'
                        : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-left">
                        <p className={`font-medium ${isTvMode ? 'text-base' : 'text-sm'}`}>
                          <span className="mr-2 text-zinc-400">{sourceOrder}.</span>
                          {source.name}
                        </p>
                        <p className="text-xs text-zinc-400">{categoryLabel(source.category)}</p>
                        {isAdmin && health && (
                          <p
                            className={`text-[11px] ${
                              health.status === 'ok' ? 'text-emerald-300' : 'text-amber-300'
                            }`}
                            title={health.detail}
                          >
                            {health.status === 'ok' ? 'Saglik: Calisiyor' : 'Saglik: Sorunlu'} -{' '}
                            {formatDateTime(new Date(health.checkedAt).toISOString())}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {isAdmin && selectedCategoryFilter === 'all' && (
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
                        )}
                        {isAdmin && (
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
                        )}
                      </div>
                    </div>

                    {isAdmin && editingId === source.id && (
                      <div
                        className="mt-3 space-y-2 border-t border-zinc-800 pt-3"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <input
                          value={editName}
                          onChange={(event) => setEditName(event.target.value)}
                          placeholder="Kaynak adi"
                          className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none transition focus:border-cyan-400"
                        />
                        <input
                          value={editUrl}
                          onChange={(event) => setEditUrl(event.target.value)}
                          placeholder="https://..."
                          className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none transition focus:border-cyan-400"
                        />
                        <div className="flex items-center gap-2">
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
                      </div>
                    )}
                  </article>
                );
              })}

            {canViewContent && !isLoadingSources && visibleSources.length === 0 && (
              <p className="text-sm text-zinc-400">Bu filtrede kaynak yok.</p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
