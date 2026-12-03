import { FormEvent, useState } from 'react';
import { hasCloudConfigured, insertCloudSource } from '../lib/supabase';
import type {
  MessageType,
  PlayerState,
  SourceCategory,
  StorageMode,
  StreamSource,
} from '../types/stream';
import { isValidUrl, normalizeUrl } from '../utils/streamHelpers';

type SourceManagementPanelsProps = {
  sources: StreamSource[];
  isLoadingSources: boolean;
  canViewContent: boolean;
  storageMode: StorageMode;
  supportsCloudOrdering: boolean;
  requireAdmin: () => boolean;
  onSourceAdded: (source: StreamSource) => void;
  onStatusMessage: (state: PlayerState, message: string) => void;
};

export function SourceManagementPanels({
  sources,
  isLoadingSources,
  canViewContent,
  storageMode,
  supportsCloudOrdering,
  requireAdmin,
  onSourceAdded,
  onStatusMessage,
}: SourceManagementPanelsProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newCategory, setNewCategory] = useState<SourceCategory>('sports');
  const [isSaving, setIsSaving] = useState(false);
  const [addSourceMessage, setAddSourceMessage] = useState('');
  const [addSourceMessageType, setAddSourceMessageType] = useState<MessageType>('info');

  async function handleAddSource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!requireAdmin()) return;

    setAddSourceMessage('');
    setAddSourceMessageType('info');

    if (!newName.trim()) {
      setAddSourceMessageType('error');
      setAddSourceMessage('Kaynak adi bos olamaz.');
      return;
    }

    const normalizedName = newName.trim().toLowerCase();
    const normalizedUrl = normalizeUrl(newUrl);
    if (!isValidUrl(normalizedUrl)) {
      setAddSourceMessageType('error');
      setAddSourceMessage('Kaynak URL gecersiz. http veya https ile baslayan bir link girin.');
      return;
    }

    const hasSameName = sources.some(
      (source) => source.name.trim().toLowerCase() === normalizedName,
    );
    const hasSameUrl = sources.some(
      (source) => source.url.trim().toLowerCase() === normalizedUrl.toLowerCase(),
    );

    if (hasSameName && hasSameUrl) {
      setAddSourceMessageType('error');
      setAddSourceMessage('Ayni isimde ve ayni URLde bir kaynak zaten var.');
      return;
    }
    if (hasSameName) {
      setAddSourceMessageType('error');
      setAddSourceMessage('Ayni isimde bir kaynak zaten var.');
      return;
    }
    if (hasSameUrl) {
      setAddSourceMessageType('error');
      setAddSourceMessage('Ayni URLde bir kaynak zaten var.');
      return;
    }

    const draft: StreamSource = {
      id: crypto.randomUUID(),
      name: newName.trim(),
      url: normalizedUrl,
      category: newCategory,
      enabled: true,
    };

    if (storageMode === 'cloud' && hasCloudConfigured) {
      setIsSaving(true);
      const sortOrder = supportsCloudOrdering ? sources.length + 1 : undefined;
      const result = await insertCloudSource(draft, sortOrder);
      setIsSaving(false);

      if (result.errorMessage || !result.source) {
        const msg = result.errorMessage ?? 'Kaynak kaydedilemedi.';
        onStatusMessage('failed', `Kaynak buluta kaydedilemedi: ${msg}`);
        setAddSourceMessageType('error');
        setAddSourceMessage(`Kaynak eklenemedi: ${msg}`);
        return;
      }

      onSourceAdded(result.source);
    } else {
      onSourceAdded(draft);
    }

    setNewName('');
    setNewUrl('');
    setNewCategory('sports');
    setAddSourceMessageType('success');
    setAddSourceMessage('Kaynak eklendi.');
  }

  return (
    <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/70 p-3">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="flex w-full items-center justify-between text-left text-sm font-medium text-zinc-200"
      >
        <span>Yeni Kaynak Ekle</span>
        <span className="text-xs text-zinc-400">{isOpen ? 'Kapat' : 'Ac'}</span>
      </button>

      {isOpen && (
        <form
          onSubmit={handleAddSource}
          className="space-y-3 border-t border-zinc-800/80 pt-3"
        >
          <input
            value={newName}
            onChange={(event) => {
              setNewName(event.target.value);
              if (addSourceMessage) setAddSourceMessage('');
            }}
            placeholder="Kaynak adi"
            disabled={isSaving || isLoadingSources}
            className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none transition focus:border-cyan-400 disabled:opacity-60"
          />
          <input
            value={newUrl}
            onChange={(event) => {
              setNewUrl(event.target.value);
              if (addSourceMessage) setAddSourceMessage('');
            }}
            placeholder="https://..."
            disabled={isSaving || isLoadingSources}
            className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none transition focus:border-cyan-400 disabled:opacity-60"
          />
          <p className="text-[11px] text-zinc-500">
            Not: .m3u8, .ts ve uzantisiz IPTV linkleri dahili oynaticida acilir. HTTPS sitede
            http:// medya linkleri tarayici tarafindan engellenebilir.
          </p>
          <div className="flex items-center gap-2">
            <label className="text-xs text-zinc-400">Tur:</label>
            <select
              value={newCategory}
              onChange={(event) => {
                setNewCategory(event.target.value as SourceCategory);
                if (addSourceMessage) setAddSourceMessage('');
              }}
              disabled={isSaving || isLoadingSources}
              className="rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm disabled:opacity-60"
            >
              <option value="sports">Mac Yayinlari</option>
              <option value="film">Film</option>
              <option value="tv">TV</option>
              <option value="music">Muzik</option>
              <option value="hidden">Gizli (Sadece Admin)</option>
            </select>
            <button
              type="submit"
              disabled={isSaving || isLoadingSources}
              className="ml-auto rounded-md bg-cyan-500 px-3 py-2 text-sm font-medium text-zinc-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-70"
            >
              {isSaving ? 'Kaydediliyor...' : 'Ekle'}
            </button>
          </div>
          {addSourceMessage && (
            <p
              className={`text-xs ${
                addSourceMessageType === 'error'
                  ? 'text-rose-300'
                  : addSourceMessageType === 'success'
                  ? 'text-emerald-300'
                  : 'text-zinc-400'
              }`}
            >
              {addSourceMessage}
            </p>
          )}
          {!canViewContent && storageMode === 'cloud' && (
            <p className="text-xs text-zinc-500">
              Yayin listesi icin once izinli e-postayla giris yapmalisin.
            </p>
          )}
        </form>
      )}
    </div>
  );
}
