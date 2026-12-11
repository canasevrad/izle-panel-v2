import { FormEvent, useEffect, useState } from 'react';
import {
  getAutoEmbedServersEnabled,
  getSavedTmdbApiKey,
  installStremioAddonFromUrl,
  loadCustomEmbedTemplates,
  loadStremioAddons,
  saveCustomEmbedTemplates,
  saveStremioAddons,
  saveTmdbApiKey,
  setAutoEmbedServersEnabled,
  type CustomEmbedServerTemplate,
  type StremioInstalledAddon,
} from '../utils/cinemaHelpers';

type CinemaAddonsModalProps = {
  onClose: () => void;
  onConfigChanged: () => void;
};

export function CinemaAddonsModal({ onClose, onConfigChanged }: CinemaAddonsModalProps) {
  const [addons, setAddons] = useState<StremioInstalledAddon[]>(() => loadStremioAddons());
  const [manifestInput, setManifestInput] = useState('');
  const [isInstalling, setIsInstalling] = useState(false);
  const [addonFeedback, setAddonFeedback] = useState('');

  const [autoEmbedsEnabled, setAutoEmbedsEnabledState] = useState<boolean>(() =>
    getAutoEmbedServersEnabled(),
  );

  const [customTemplates, setCustomTemplates] = useState<CustomEmbedServerTemplate[]>(() =>
    loadCustomEmbedTemplates(),
  );
  const [tplName, setTplName] = useState('');
  const [tplMovieUrl, setTplMovieUrl] = useState('');
  const [tplSeriesUrl, setTplSeriesUrl] = useState('');
  const [tplFeedback, setTplFeedback] = useState('');

  const [tmdbKeyInput, setTmdbKeyInput] = useState<string>(() => getSavedTmdbApiKey());
  const [tmdbFeedback, setTmdbFeedback] = useState('');

  useEffect(() => {
    function handleEsc(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose]);

  async function handleInstallAddon(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!manifestInput.trim() || isInstalling) return;
    setAddonFeedback('');
    setIsInstalling(true);
    const res = await installStremioAddonFromUrl(manifestInput);
    setIsInstalling(false);
    setAddons(res.addons);
    setAddonFeedback(res.message);
    if (res.ok) {
      setManifestInput('');
      onConfigChanged();
    }
  }

  function handleToggleAddon(manifestUrl: string) {
    const next = addons.map((a) =>
      a.manifestUrl === manifestUrl ? { ...a, enabled: !a.enabled } : a,
    );
    setAddons(next);
    saveStremioAddons(next);
    onConfigChanged();
  }

  function handleRemoveAddon(manifestUrl: string) {
    const next = addons.filter((a) => a.manifestUrl !== manifestUrl);
    setAddons(next);
    saveStremioAddons(next);
    onConfigChanged();
  }

  function handleToggleAutoEmbeds() {
    const next = !autoEmbedsEnabled;
    setAutoEmbedsEnabledState(next);
    setAutoEmbedServersEnabled(next);
    onConfigChanged();
  }

  function handleAddCustomTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTplFeedback('');
    const cleanName = tplName.trim() || `Ozel Sunucu ${customTemplates.length + 1}`;
    const cleanMovie = tplMovieUrl.trim();
    const cleanSeries = tplSeriesUrl.trim();

    if (!cleanMovie.startsWith('https://') && !cleanMovie.startsWith('http://')) {
      setTplFeedback('Film sablonu https:// ile baslamalidir (orn: https://site.com/movie/{tmdbId}).');
      return;
    }

    const next: CustomEmbedServerTemplate[] = [
      ...customTemplates,
      {
        id: `tpl-${Date.now()}`,
        name: cleanName,
        movieUrlTemplate: cleanMovie,
        seriesUrlTemplate: cleanSeries.startsWith('https://') || cleanSeries.startsWith('http://') ? cleanSeries : cleanMovie,
        enabled: true,
      },
    ];
    setCustomTemplates(next);
    saveCustomEmbedTemplates(next);
    setTplName('');
    setTplMovieUrl('');
    setTplSeriesUrl('');
    setTplFeedback(`✓ "${cleanName}" sunucu sablonu 1. siraya eklendi.`);
    onConfigChanged();
  }

  function handleRemoveTemplate(id: string) {
    const next = customTemplates.filter((t) => t.id !== id);
    setCustomTemplates(next);
    saveCustomEmbedTemplates(next);
    onConfigChanged();
  }

  function handleSaveTmdb() {
    saveTmdbApiKey(tmdbKeyInput);
    setTmdbFeedback(
      tmdbKeyInput.trim()
        ? '✓ Ucretsiz TMDB anahtari kaydedildi (Turkce baslik ve ozetler aktif).'
        : 'TMDB anahtari temizlendi; ucretsiz ve uyeliksiz Stremio Cinemeta katalogu aktif.',
    );
    onConfigChanged();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-700/90 bg-zinc-950 text-zinc-100 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3 sm:px-5">
          <div>
            <h2 className="text-base font-bold text-white sm:text-lg">
              🧩 Sinema Kaynaklari &amp; Stremio Eklentileri
            </h2>
            <p className="text-[11px] text-zinc-400">
              IMDb ve sayisal TMDB kimlikleri Stremio Cinemeta uzerinden ucretsiz/uyeliksiz cozulur.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:border-zinc-500 hover:text-white"
          >
            ✕ Kapat
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs sm:p-5">
          {/* 1. Otomatik 7'li IMDb + TMDB Embed Sunuculari */}
          <div className="space-y-2 rounded-xl border border-emerald-500/35 bg-zinc-900/60 p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-emerald-200 sm:text-sm">
                  🌐 Otomatik IMDb / TMDB Oynatma Sunuculari (7 Yedekli Ayna)
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-400">
                  Cinemeta uzerinden sayisal TMDB kimligini otomatik cozerek VidLink Pro, VidSrc ICU, Embed.su, VidSrc CC, VidSrc PM/IN ve MoviesAPI sunucularini uretir. Bulundugunuz agda engelli bir sunucu cikarsa ust cubuktaki S1..S7 dugmeleriyle tek tikla digerine gecebilirsiniz.
                </p>
              </div>
              <button
                type="button"
                onClick={handleToggleAutoEmbeds}
                className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                  autoEmbedsEnabled
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                    : 'border-zinc-700 bg-zinc-900 text-zinc-400'
                }`}
              >
                {autoEmbedsEnabled ? 'Acik' : 'Kapali'}
              </button>
            </div>
          </div>

          {/* 2. Ozel Oto-Sunucu Ayna (Mirror) Sablonu Ekleme */}
          <div className="space-y-2.5 rounded-xl border border-cyan-500/30 bg-zinc-900/50 p-3.5">
            <div>
              <p className="text-xs font-bold text-cyan-200 sm:text-sm">
                🛠️ Ozel Oto-Sunucu Ayna (Mirror) Sablonu Ekle
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-400">
                Turkiye&apos;de engellenmeyen yeni bir embed alan adi buldugunuzda{' '}
                <code className="text-cyan-200">{'{tmdbId}'}</code>,{' '}
                <code className="text-cyan-200">{'{imdbId}'}</code>,{' '}
                <code className="text-cyan-200">{'{s}'}</code> ve{' '}
                <code className="text-cyan-200">{'{e}'}</code> degiskenleriyle tum kataloga tek seferde baglayabilirsiniz.
              </p>
            </div>

            <form onSubmit={handleAddCustomTemplate} className="space-y-1.5">
              <div className="flex flex-wrap gap-1.5">
                <input
                  type="text"
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  placeholder="Sunucu Adi (orn: Ozel Ayna 1)"
                  className="w-40 rounded-lg border border-zinc-700 bg-black px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
                />
                <input
                  type="text"
                  value={tplMovieUrl}
                  onChange={(e) => setTplMovieUrl(e.target.value)}
                  placeholder="Film: https://ornek.com/movie/{tmdbId}"
                  className="min-w-[200px] flex-1 rounded-lg border border-zinc-700 bg-black px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                <input
                  type="text"
                  value={tplSeriesUrl}
                  onChange={(e) => setTplSeriesUrl(e.target.value)}
                  placeholder="Dizi: https://ornek.com/tv/{tmdbId}/{s}/{e}"
                  className="min-w-[200px] flex-1 rounded-lg border border-zinc-700 bg-black px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-bold text-zinc-950 transition hover:bg-cyan-400"
                >
                  + Sablon Ekle
                </button>
              </div>
            </form>

            {tplFeedback && <p className="text-[11px] text-cyan-200">{tplFeedback}</p>}

            {customTemplates.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {customTemplates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-black/80 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-white">{tpl.name}</p>
                      <p className="truncate text-[10px] text-zinc-500">{tpl.movieUrlTemplate}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveTemplate(tpl.id)}
                      className="rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-400 hover:border-rose-400 hover:text-rose-300"
                    >
                      Sil
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 3. Stremio Akis Eklentileri (manifest.json) */}
          <div className="space-y-2.5 rounded-xl border border-purple-500/35 bg-zinc-900/60 p-3.5">
            <div>
              <p className="text-xs font-bold text-purple-200 sm:text-sm">
                🧩 Stremio Akis Eklentileri (manifest.json)
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-400">
                HTTP / HTTPS dogrudan video akisi (.m3u8 / .mp4) donduren Stremio eklentileri reklamsiz dahili oynaticida acilir.
              </p>
            </div>

            <form onSubmit={(e) => void handleInstallAddon(e)} className="flex flex-wrap gap-1.5">
              <input
                type="text"
                value={manifestInput}
                onChange={(e) => setManifestInput(e.target.value)}
                placeholder="https://.../manifest.json veya stremio://.../manifest.json"
                className="min-w-[200px] flex-1 rounded-lg border border-zinc-700 bg-black px-3 py-2 text-xs text-zinc-100 outline-none focus:border-purple-400"
              />
              <button
                type="submit"
                disabled={isInstalling || !manifestInput.trim()}
                className="rounded-lg bg-purple-400 px-3.5 py-2 text-xs font-bold text-zinc-950 transition hover:bg-purple-300 disabled:opacity-50"
              >
                {isInstalling ? 'Ekleniyor...' : '+ Eklenti Kur'}
              </button>
            </form>

            {addonFeedback && <p className="text-[11px] text-purple-200">{addonFeedback}</p>}

            {addons.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {addons.map((addon) => (
                  <div
                    key={addon.manifestUrl}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-black/80 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-white">
                        {addon.name}{' '}
                        <span className="text-[10px] font-normal text-zinc-500">
                          v{addon.version}
                        </span>
                      </p>
                      <p className="truncate text-[10px] text-zinc-500">{addon.manifestUrl}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleAddon(addon.manifestUrl)}
                        className={`rounded border px-2 py-1 text-[11px] font-medium ${
                          addon.enabled
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                            : 'border-zinc-700 text-zinc-400'
                        }`}
                      >
                        {addon.enabled ? 'Aktif' : 'Pasif'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveAddon(addon.manifestUrl)}
                        className="rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-400 hover:border-rose-400 hover:text-rose-300"
                      >
                        Kaldir
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 4. Opsiyonel TMDB Turkce Dil Anahtari */}
          <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/40 p-3.5">
            <p className="text-xs font-semibold text-zinc-200">
              🌍 Opsiyonel Turkce Ozet Anahtari (TMDB — Ucretsiz, Zorunlu Degil)
            </p>
            <div className="flex flex-wrap gap-1.5">
              <input
                type="text"
                value={tmdbKeyInput}
                onChange={(e) => setTmdbKeyInput(e.target.value)}
                placeholder="Opsiyonel TMDB API Key (bos birakilabilir)"
                className="min-w-[200px] flex-1 rounded-lg border border-zinc-700 bg-black px-3 py-1.5 text-xs text-zinc-100 outline-none focus:border-cyan-400"
              />
              <button
                type="button"
                onClick={handleSaveTmdb}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-cyan-400"
              >
                Kaydet
              </button>
            </div>
            {tmdbFeedback && <p className="text-[11px] text-cyan-200">{tmdbFeedback}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
