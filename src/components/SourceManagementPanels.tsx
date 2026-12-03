import { ChangeEvent, FormEvent, useState } from 'react';
import {
  hasCloudConfigured,
  insertBulkCloudSources,
  insertCloudSource,
} from '../lib/supabase';
import type {
  MessageType,
  ParsedM3uChannel,
  PlayerState,
  SourceCategory,
  StorageMode,
  StreamSource,
} from '../types/stream';
import {
  buildTxtFromChannels,
  downloadTextFile,
  isMixedContentUrl,
  isValidUrl,
  normalizeUrl,
  parseM3uPlaylist,
} from '../utils/streamHelpers';

type SourceManagementPanelsProps = {
  sources: StreamSource[];
  isLoadingSources: boolean;
  canViewContent: boolean;
  storageMode: StorageMode;
  supportsCloudOrdering: boolean;
  requireAdmin: () => boolean;
  onSourceAdded: (source: StreamSource) => void;
  onBulkSourcesAdded: (addedSources: StreamSource[]) => void;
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
  onBulkSourcesAdded,
  onStatusMessage,
}: SourceManagementPanelsProps) {
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newCategory, setNewCategory] = useState<SourceCategory>('sports');
  const [isSaving, setIsSaving] = useState(false);
  const [addSourceMessage, setAddSourceMessage] = useState('');
  const [addSourceMessageType, setAddSourceMessageType] = useState<MessageType>('info');

  const [showIptvTools, setShowIptvTools] = useState(false);
  const [m3uUrl, setM3uUrl] = useState('');
  const [m3uText, setM3uText] = useState('');
  const [m3uFileName, setM3uFileName] = useState('');
  const [parsedM3uChannels, setParsedM3uChannels] = useState<ParsedM3uChannel[]>([]);
  const [txtPreviewContent, setTxtPreviewContent] = useState('');
  const [showTxtPreview, setShowTxtPreview] = useState(false);
  const [isImportingM3u, setIsImportingM3u] = useState(false);
  const [iptvMessage, setIptvMessage] = useState('');
  const [iptvMessageType, setIptvMessageType] = useState<MessageType>('info');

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

    const hasSameName = sources.some((source) => source.name.trim().toLowerCase() === normalizedName);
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

  async function saveImportedChannels(channels: ParsedM3uChannel[]) {
    if (!requireAdmin()) return;
    if (channels.length === 0) {
      onStatusMessage('failed', 'M3U listesinde gecerli kanal bulunamadi.');
      setIptvMessageType('error');
      setIptvMessage(
        'M3U listesinde kanal URL bulunamadi. M3U iceriginin #EXTM3U formatinda oldugunu kontrol et.',
      );
      return;
    }

    const existingUrls = new Set(sources.map((source) => source.url.toLowerCase()));
    const deduped = channels.filter((channel) => !existingUrls.has(channel.url.toLowerCase()));
    if (deduped.length === 0) {
      onStatusMessage('idle', 'M3U listesinde yeni bir kaynak yok. Tum URLler zaten ekli.');
      setIptvMessageType('info');
      setIptvMessage('M3U okundu fakat tum linkler listede zaten mevcut.');
      return;
    }

    const limited = deduped.slice(0, 400);

    if (storageMode === 'cloud' && hasCloudConfigured) {
      setIsImportingM3u(true);
      const result = await insertBulkCloudSources(limited, sources.length, supportsCloudOrdering);
      setIsImportingM3u(false);

      if (result.errorMessage) {
        onStatusMessage('failed', `M3U kaynaklari buluta kaydedilemedi: ${result.errorMessage}`);
        setIptvMessageType('error');
        setIptvMessage(`Buluta kayit basarisiz: ${result.errorMessage}`);
        return;
      }

      if (result.sources.length > 0) {
        onBulkSourcesAdded(result.sources);
      }
    } else {
      const prepared: StreamSource[] = limited.map((item) => ({
        id: crypto.randomUUID(),
        name: item.name,
        url: item.url,
        category: item.category,
        enabled: true,
      }));
      onBulkSourcesAdded(prepared);
    }

    const limitMessage = limited.length < deduped.length ? ' Ilk 400 kaynak eklendi.' : '';
    onStatusMessage('idle', `${limited.length} IPTV kaynagi eklendi.${limitMessage}`);
    setIptvMessageType('success');
    setIptvMessage(`${limited.length} kanal eklendi.${limitMessage}`);
  }

  async function importM3uFromUrl(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!requireAdmin()) return;

    const normalized = normalizeUrl(m3uUrl);
    if (!isValidUrl(normalized)) {
      onStatusMessage('failed', 'M3U URL gecersiz.');
      setIptvMessageType('error');
      setIptvMessage('URL gecersiz. http:// veya https:// ile baslayan bir adres gir.');
      return;
    }

    if (isMixedContentUrl(normalized)) {
      onStatusMessage('failed', 'HTTPS siteden HTTP M3U URL cekilemez (mixed content).');
      setIptvMessageType('error');
      setIptvMessage(
        'Bu link http:// ile basliyor. HTTPS sayfadan cekilemez. Linki https yap veya dosyayi indirip yukle.',
      );
      return;
    }

    setIsImportingM3u(true);
    setIptvMessageType('info');
    setIptvMessage('M3U URL okunuyor...');
    try {
      const response = await fetch(normalized);
      if (!response.ok) {
        onStatusMessage('failed', `M3U dosyasi cekilemedi: HTTP ${response.status}`);
        setIptvMessageType('error');
        setIptvMessage(
          `URL yanit vermedi (HTTP ${response.status}). Linki tarayicida acip dosyanin inebildigini kontrol et.`,
        );
        return;
      }

      const raw = await response.text();
      setM3uText(raw);
      setM3uFileName('URL kaynagi');
      const parsedChannels = parseM3uPlaylist(raw);
      await saveImportedChannels(parsedChannels);
      setParsedM3uChannels(parsedChannels);
      setTxtPreviewContent(buildTxtFromChannels(parsedChannels));
      setShowTxtPreview(false);
      setM3uUrl('');
    } catch {
      onStatusMessage(
        'failed',
        'M3U URL cekilemedi. Kaynak CORS engelliyor olabilir, metni yapistirarak deneyin.',
      );
      setIptvMessageType('error');
      setIptvMessage(
        'Tarayici URLi okuyamadi. CORS veya operator engeli olabilir. Dosyayi indirip alttan yuklemek en garantili yoldur.',
      );
    } finally {
      setIsImportingM3u(false);
    }
  }

  async function importM3uFromText() {
    if (!requireAdmin()) return;

    if (!m3uText.trim()) {
      onStatusMessage('failed', 'M3U metni bos olamaz.');
      setIptvMessageType('error');
      setIptvMessage('Metin bos. M3U icerigini yapistir veya dosya yukle.');
      return;
    }

    setIsImportingM3u(true);
    const parsedChannels = parseM3uPlaylist(m3uText);
    await saveImportedChannels(parsedChannels);
    setParsedM3uChannels(parsedChannels);
    setTxtPreviewContent(buildTxtFromChannels(parsedChannels));
    setShowTxtPreview(false);
    setIsImportingM3u(false);
  }

  function prepareTxtFromLoadedM3u() {
    if (!requireAdmin()) return;

    if (!m3uText.trim()) {
      onStatusMessage('failed', 'TXT olusturmak icin once M3U linki veya dosyasi yukle.');
      setIptvMessageType('error');
      setIptvMessage('M3U icerigi bulunamadi. Once linkten cek veya dosya yukle.');
      return;
    }

    const parsedChannels = parseM3uPlaylist(m3uText);
    if (parsedChannels.length === 0) {
      onStatusMessage('failed', 'Yuklenen M3U iceriginde donusturulecek link bulunamadi.');
      setIptvMessageType('error');
      setIptvMessage('M3U formatini kontrol et. #EXTINF ve URL satirlari bulunamadi.');
      return;
    }

    setParsedM3uChannels(parsedChannels);
    setTxtPreviewContent(buildTxtFromChannels(parsedChannels));
    setShowTxtPreview(true);
    onStatusMessage('idle', `${parsedChannels.length} kanal icin TXT hazirlandi (Kanal Adi | URL).`);
    setIptvMessageType('success');
    setIptvMessage(`${parsedChannels.length} kanal donusturuldu. TXT onizleme acik.`);
  }

  function downloadPreparedTxt() {
    if (!requireAdmin()) return;
    if (!txtPreviewContent.trim()) {
      onStatusMessage('failed', 'Indirilecek TXT hazir degil. Once TXT olustur.');
      return;
    }

    downloadTextFile(txtPreviewContent, 'iptv-name-url.txt');
    onStatusMessage('idle', 'TXT dosyasi indirildi.');
  }

  async function handleM3uFileUpload(event: ChangeEvent<HTMLInputElement>) {
    if (!requireAdmin()) return;

    const file = event.target.files?.[0];
    if (!file) return;

    setIsImportingM3u(true);
    setIptvMessageType('info');
    setIptvMessage('M3U dosyasi okunuyor...');

    try {
      const raw = await file.text();
      setM3uFileName(file.name);
      setM3uText(raw);
      const parsedChannels = parseM3uPlaylist(raw);
      setParsedM3uChannels(parsedChannels);
      setTxtPreviewContent('');
      setShowTxtPreview(false);
      if (parsedChannels.length === 0) {
        setIptvMessageType('error');
        setIptvMessage('Dosya okundu ama M3U kanal satiri bulunamadi. Farkli bir dosya deneyin.');
      } else {
        setIptvMessageType('success');
        setIptvMessage(
          `${parsedChannels.length} kanal algilandi. Simdi TXT olusturup goruntuleyebilir veya indirebilirsin.`,
        );
      }
    } catch {
      setIptvMessageType('error');
      setIptvMessage('Dosya okunamadi. Dosyayi yeniden secip tekrar deneyin.');
    } finally {
      setIsImportingM3u(false);
      event.target.value = '';
    }
  }

  return (
    <>
      <form
        onSubmit={handleAddSource}
        className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/70 p-4"
      >
        <h2 className="text-sm font-medium text-zinc-200">Yeni Kaynak Ekle</h2>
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
          Not: .m3u8 ve .ts medya linkleri dahili oynaticida acilir. HTTPS sitede http:// medya
          linkleri engellenebilir.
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

      <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
        <button
          type="button"
          onClick={() => setShowIptvTools((prev) => !prev)}
          className="flex w-full items-center justify-between text-left text-sm font-medium text-zinc-200"
        >
          <span>IPTV / M3U Donusturucu</span>
          <span className="text-xs text-zinc-400">{showIptvTools ? 'Kapat' : 'Ac'}</span>
        </button>

        {showIptvTools && (
          <div className="space-y-3">
            <p className="text-xs text-zinc-400">
              M3U linki veya dosyasi yukleyip TXT (Kanal Adi | URL) olusturabilirsin.
            </p>

            <form onSubmit={importM3uFromUrl} className="space-y-2">
              <input
                value={m3uUrl}
                onChange={(event) => setM3uUrl(event.target.value)}
                placeholder="https://ornek.com/list.m3u"
                disabled={isImportingM3u || isLoadingSources}
                className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none transition focus:border-cyan-400 disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isImportingM3u || isLoadingSources}
                className="rounded-md border border-cyan-500 px-3 py-2 text-xs font-medium text-cyan-300 transition hover:bg-cyan-500/10 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isImportingM3u ? 'URLden cekiliyor...' : 'M3U Linkini Yukle'}
              </button>
            </form>

            <div className="space-y-1">
              <label className="text-[11px] text-zinc-400">
                M3U dosyasi yukle (.m3u, .m3u8, .txt)
              </label>
              <input
                type="file"
                accept=".m3u,.m3u8,.txt,text/plain,application/x-mpegURL,audio/x-mpegurl"
                onChange={handleM3uFileUpload}
                disabled={isImportingM3u || isLoadingSources}
                className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs file:mr-3 file:rounded file:border-0 file:bg-cyan-500 file:px-2 file:py-1 file:text-xs file:font-medium file:text-zinc-950 disabled:opacity-60"
              />
              {m3uFileName && (
                <p className="text-[11px] text-zinc-500">Yuklenen kaynak: {m3uFileName}</p>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={prepareTxtFromLoadedM3u}
                disabled={isImportingM3u || isLoadingSources}
                className="rounded-md bg-amber-400 px-3 py-2 text-xs font-medium text-zinc-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-70"
              >
                TXT Goruntule
              </button>
              <button
                type="button"
                onClick={downloadPreparedTxt}
                disabled={isImportingM3u || isLoadingSources || !txtPreviewContent.trim()}
                className="rounded-md border border-amber-400 px-3 py-2 text-xs font-medium text-amber-300 transition hover:bg-amber-500/10 disabled:cursor-not-allowed disabled:opacity-60"
              >
                TXT Indir
              </button>
              <button
                type="button"
                onClick={() => void importM3uFromText()}
                disabled={isImportingM3u || isLoadingSources || !m3uText.trim()}
                className="rounded-md border border-cyan-500 px-3 py-2 text-xs font-medium text-cyan-300 transition hover:bg-cyan-500/10 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Kaynaklara Ekle
              </button>
            </div>

            {parsedM3uChannels.length > 0 && (
              <p className="text-xs text-zinc-400">
                Algilanan kanal sayisi: {parsedM3uChannels.length}
              </p>
            )}

            {showTxtPreview && txtPreviewContent && (
              <textarea
                readOnly
                value={txtPreviewContent}
                rows={8}
                className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 outline-none"
              />
            )}

            <p className="text-[11px] text-zinc-500">
              Not: URLden cekme CORS nedeniyle engellenirse dosya yukleme en garanti yontemdir.
            </p>
            {iptvMessage && (
              <p
                className={`text-xs ${
                  iptvMessageType === 'error'
                    ? 'text-red-300'
                    : iptvMessageType === 'success'
                    ? 'text-emerald-300'
                    : 'text-zinc-300'
                }`}
              >
                {iptvMessage}
              </p>
            )}
          </div>
        )}
      </div>
    </>
  );
}
