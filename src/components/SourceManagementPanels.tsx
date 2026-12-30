import { FormEvent, useState } from 'react';
import { hasCloudConfigured, insertCloudSource } from '../lib/supabase';
import type {
  MessageType,
  PlayerState,
  SourceCategory,
  StorageMode,
  StreamSource,
} from '../types/stream';
import {
  isHuhuPlayUrl,
  normalizeHuhuPlayUrl,
  resolveHuhuPlayUrl,
  upgradeRawStreamUrlForHttpsPlayback,
} from '../utils/huhuHelpers';
import { isValidUrl, normalizeUrl, splitRawUrlCandidates } from '../utils/streamHelpers';

type SourceManagementPanelsProps = {
  sources: StreamSource[];
  isLoadingSources: boolean;
  canViewContent: boolean;
  storageMode: StorageMode;
  supportsCloudOrdering: boolean;
  requireAdmin: () => boolean;
  onSourceAdded: (source: StreamSource) => void;
  onAppendUrlsToSource: (sourceId: string, newUrls: string[]) => Promise<boolean>;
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
  onAppendUrlsToSource,
  onStatusMessage,
}: SourceManagementPanelsProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [backupUrls, setBackupUrls] = useState<string[]>([]);
  const [newCategory, setNewCategory] = useState<SourceCategory>('sports');
  const [isSaving, setIsSaving] = useState(false);
  const [isResolvingHuhu, setIsResolvingHuhu] = useState(false);
  const [addSourceMessage, setAddSourceMessage] = useState('');
  const [addSourceMessageType, setAddSourceMessageType] = useState<MessageType>('info');
  const [mergeSuggestion, setMergeSuggestion] = useState<{
    targetId: string;
    targetName: string;
    urlsToAppend: string[];
  } | null>(null);

  function clearFeedback() {
    if (addSourceMessage) setAddSourceMessage('');
    if (mergeSuggestion) setMergeSuggestion(null);
  }

  async function handleResolveHuhuInForm() {
    const firstCandidate = splitRawUrlCandidates(newUrl)[0] ?? '';
    const canonical = normalizeHuhuPlayUrl(firstCandidate);
    if (!canonical) return;

    clearFeedback();
    setIsResolvingHuhu(true);
    const res = await resolveHuhuPlayUrl(canonical, { bypassCache: true });
    setIsResolvingHuhu(false);

    if (!res.ok || !res.streamUrl) {
      setAddSourceMessageType('error');
      setAddSourceMessage(res.errorMessage || 'Huhu linki cozulemedi.');
      return;
    }

    if (!newName.trim() && res.name) {
      setNewName(res.name);
    }

    if (
      res.isHttps &&
      !res.streamUrl.includes('127.0.0.1') &&
      !res.streamUrl.includes('/api/stream?')
    ) {
      setNewUrl(res.streamUrl);
      setBackupUrls((prev) => {
        const exists = prev.some((u) => normalizeHuhuPlayUrl(u) === canonical);
        return exists ? prev : [canonical, ...prev.filter((u) => u.trim())];
      });
      setAddSourceMessageType('success');
      setAddSourceMessage(
        `Huhu cozuldu: Taze HTTPS yayin Ana Yayin'a, sabit kalici kimlik (${canonical}) Yedek 1'e yerlestirildi.`,
      );
    } else {
      setNewUrl(canonical);
      setAddSourceMessageType('info');
      setAddSourceMessage(
        'Huhu bu kanalda HTTP sunucu dondurdu; sabit link korundu. Baska bir kanal alternatifi secmeniz onerilir.',
      );
    }
  }

  function handleAddBackupInput() {
    clearFeedback();
    setBackupUrls((prev) => [...prev, '']);
  }

  function handleChangeBackupUrl(index: number, value: string) {
    clearFeedback();
    setBackupUrls((prev) => prev.map((item, idx) => (idx === index ? value : item)));
  }

  function handleRemoveBackupInput(index: number) {
    clearFeedback();
    setBackupUrls((prev) => prev.filter((_, idx) => idx !== index));
  }

  function collectValidatedUrls(): { urls: string[]; error: string | null } {
    const primaryParts = splitRawUrlCandidates(newUrl);
    if (primaryParts.length === 0) {
      return {
        urls: [],
        error: 'Ana yayin linki bos olamaz. http veya https ile baslayan bir link girin.',
      };
    }

    const collected: string[] = [];
    const seen = new Set<string>();

    for (const rawPart of primaryParts) {
      const upgradedCandidate = upgradeRawStreamUrlForHttpsPlayback(rawPart).finalUrl;
      const safeForCloud =
        upgradedCandidate &&
        !upgradedCandidate.includes('127.0.0.1') &&
        !upgradedCandidate.includes('/api/stream?')
          ? upgradedCandidate
          : rawPart;
      const normalized = normalizeUrl(safeForCloud);
      if (!isValidUrl(normalized)) {
        return {
          urls: [],
          error: 'Ana yayin URL gecersiz. http veya https ile baslayan bir link girin.',
        };
      }
      const key = normalized.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        collected.push(normalized);
      }
    }

    for (let i = 0; i < backupUrls.length; i += 1) {
      const parts = splitRawUrlCandidates(backupUrls[i]);
      for (const rawPart of parts) {
        const upgradedCandidate = upgradeRawStreamUrlForHttpsPlayback(rawPart).finalUrl;
      const safeForCloud =
        upgradedCandidate &&
        !upgradedCandidate.includes('127.0.0.1') &&
        !upgradedCandidate.includes('/api/stream?')
          ? upgradedCandidate
          : rawPart;
      const normalized = normalizeUrl(safeForCloud);
        if (!isValidUrl(normalized)) {
          return {
            urls: [],
            error: `Yedek ${i + 1} URL gecersiz. Bos birakin veya gecerli bir link girin.`,
          };
        }
        const key = normalized.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          collected.push(normalized);
        }
      }
    }

    return { urls: collected, error: null };
  }

  async function handleMergeIntoExisting() {
    if (!mergeSuggestion || !requireAdmin()) return;

    setIsSaving(true);
    const ok = await onAppendUrlsToSource(
      mergeSuggestion.targetId,
      mergeSuggestion.urlsToAppend,
    );
    setIsSaving(false);

    if (!ok) {
      setAddSourceMessageType('error');
      setAddSourceMessage('Yedek link mevcut kanala eklenemedi.');
      return;
    }

    const targetName = mergeSuggestion.targetName;
    const count = mergeSuggestion.urlsToAppend.length;
    setNewName('');
    setNewUrl('');
    setBackupUrls([]);
    setMergeSuggestion(null);
    setAddSourceMessageType('success');
    setAddSourceMessage(`"${targetName}" kanalina ${count} yedek link eklendi.`);
  }

  async function handleAddSource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!requireAdmin()) return;

    setAddSourceMessage('');
    setAddSourceMessageType('info');
    setMergeSuggestion(null);

    if (!newName.trim()) {
      setAddSourceMessageType('error');
      setAddSourceMessage('Kaynak adi bos olamaz.');
      return;
    }

    const validation = collectValidatedUrls();
    if (validation.error || validation.urls.length === 0) {
      setAddSourceMessageType('error');
      setAddSourceMessage(validation.error ?? 'Gecerli URL girin.');
      return;
    }

    const candidateUrls = validation.urls;
    const normalizedName = newName.trim().toLowerCase();

    for (const candidate of candidateUrls) {
      const lowerCandidate = candidate.toLowerCase();
      const existingOwner = sources.find((source) =>
        (source.urls.length > 0 ? source.urls : [source.url]).some(
          (u) => u.trim().toLowerCase() === lowerCandidate,
        ),
      );
      if (existingOwner) {
        setAddSourceMessageType('error');
        setAddSourceMessage(`Girilen link zaten "${existingOwner.name}" kanalinda kayitli.`);
        return;
      }
    }

    const sameNameSource = sources.find(
      (source) => source.name.trim().toLowerCase() === normalizedName,
    );

    if (sameNameSource) {
      setMergeSuggestion({
        targetId: sameNameSource.id,
        targetName: sameNameSource.name,
        urlsToAppend: candidateUrls,
      });
      setAddSourceMessageType('info');
      setAddSourceMessage(
        `"${sameNameSource.name}" adinda bir kanal zaten var. Yeni linki o kanala yedek olarak ekleyebilirsin:`,
      );
      return;
    }

    const draft: StreamSource = {
      id: crypto.randomUUID(),
      name: newName.trim(),
      url: candidateUrls[0],
      urls: candidateUrls,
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
    setBackupUrls([]);
    setNewCategory('sports');
    setAddSourceMessageType('success');
    setAddSourceMessage(
      candidateUrls.length > 1
        ? `Kaynak ve ${candidateUrls.length - 1} yedek link eklendi.`
        : 'Kaynak eklendi.',
    );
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
              clearFeedback();
            }}
            placeholder="Kaynak adi (orn: TRT Spor)"
            disabled={isSaving || isLoadingSources}
            className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none transition focus:border-cyan-400 disabled:opacity-60"
          />

          <div className="space-y-2">
            <input
              value={newUrl}
              onChange={(event) => {
                setNewUrl(event.target.value);
                clearFeedback();
              }}
              placeholder="Ana yayin linki (https://...)"
              disabled={isSaving || isLoadingSources}
              className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none transition focus:border-cyan-400 disabled:opacity-60"
            />

            {isHuhuPlayUrl(splitRawUrlCandidates(newUrl)[0] ?? '') && (
              <button
                type="button"
                disabled={isResolvingHuhu || isSaving}
                onClick={() => void handleResolveHuhuInForm()}
                className="rounded-md border border-emerald-500/50 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-200 transition hover:border-emerald-400"
              >
                {isResolvingHuhu
                  ? 'Huhu Cozuluyor...'
                  : '🔍 Huhu Kanal Adini ve Taze Linki Otomatik Doldur'}
              </button>
            )}

            {backupUrls.map((backupVal, idx) => (
              <div key={`new-backup-${idx}`} className="flex items-center gap-1.5">
                <span className="shrink-0 rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-[11px] text-zinc-300">
                  Yedek {idx + 1}
                </span>
                <input
                  value={backupVal}
                  onChange={(event) => handleChangeBackupUrl(idx, event.target.value)}
                  placeholder="Alternatif link (https://...)"
                  disabled={isSaving || isLoadingSources}
                  className="min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm outline-none transition focus:border-cyan-400 disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => handleRemoveBackupInput(idx)}
                  disabled={isSaving || isLoadingSources}
                  className="shrink-0 rounded border border-zinc-700 px-2 py-1.5 text-xs text-zinc-400 transition hover:border-rose-400 hover:text-rose-300"
                  title="Bu yedek satirini kaldir"
                >
                  Sil
                </button>
              </div>
            ))}

            <button
              type="button"
              onClick={handleAddBackupInput}
              disabled={isSaving || isLoadingSources}
              className="rounded-md border border-dashed border-cyan-500/40 px-2.5 py-1 text-xs text-cyan-200 transition hover:border-cyan-400 hover:bg-cyan-500/10 disabled:opacity-50"
            >
              + Yedek Link Ekle
            </button>
          </div>

          <p className="text-[11px] text-zinc-500">
            Not: Ana yayin acilmazsa oynatici otomatik olarak siradaki yedek linki dener.
          </p>

          <div className="flex items-center gap-2">
            <label className="text-xs text-zinc-400">Tur:</label>
            <select
              value={newCategory}
              onChange={(event) => {
                setNewCategory(event.target.value as SourceCategory);
                clearFeedback();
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
                  : 'text-amber-200'
              }`}
            >
              {addSourceMessage}
            </p>
          )}

          {mergeSuggestion && (
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleMergeIntoExisting()}
              className="w-full rounded-md border border-amber-400/60 bg-amber-400/15 px-3 py-2 text-xs font-medium text-amber-200 transition hover:border-amber-300 hover:bg-amber-400/25 disabled:opacity-60"
            >
              &quot;{mergeSuggestion.targetName}&quot; Kanalina Yedek Olarak Ekle
            </button>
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
