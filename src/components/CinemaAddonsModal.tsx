import { FormEvent, useEffect, useState } from 'react';
import {
  getAutoEmbedServersEnabled,
  getSavedTmdbApiKey,
  installStremioAddonFromUrl,
  loadCustomEmbedTemplates,
  loadStremioAddons,
  READY_STREMIO_ADDON_DIRECTORY,
  saveCustomEmbedTemplates,
  saveStremioAddons,
  saveTmdbApiKey,
  setAutoEmbedServersEnabled,
  type CustomEmbedServerTemplate,
  type StremioAddonPresetItem,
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
  const [installingPresetId, setInstallingPresetId] = useState('');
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

  async function handleQuickInstallPreset(preset: StremioAddonPresetItem) {
    if (!preset.manifestUrl || installingPresetId) return;
    setAddonFeedback('');
    setInstallingPresetId(preset.id);
    const res = await installStremioAddonFromUrl(preset.manifestUrl);
    setInstallingPresetId('');
    setAddons(res.addons);
    setAddonFeedback(res.message);
    if (res.ok) {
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
        seriesUrlTemplate:
          cleanSeries.startsWith('https://') || cleanSeries.startsWith('http://')
            ? cleanSeries
            : cleanMovie,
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
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-700/90 bg-zinc-950 text-zinc-100 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3 sm:px-5">
          <div>
            <h2 className="text-base font-bold text-white sm:text-lg">
              🧩 Hazir Stremio Eklentileri &amp; Sinema Kaynaklari
            </h2>
            <p className="text-[11px] text-zinc-400">
              Stremio eklenti sorgulari Turkiye ISS / ofis engellerine takilmamasi icin otomatik Vercel ABD koprusunden gecirilir.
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
          {/* 1. Hazir Stremio Eklenti Katalogu (Tek Tikla Kur) */}
          <div className="space-y-2.5 rounded-xl border border-purple-500/35 bg-zinc-900/60 p-3.5">
            <div>
              <p className="text-xs font-bold text-purple-200 sm:text-sm">
                🚀 Hazir Stremio Eklenti Magazasi (Tek Tikla Kur &amp; Yonet)
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-400">
                <strong>WebStreamrMBG</strong> (ucretsiz HTTP akislar) ve <strong>OpenSubtitles v3</strong> (otomatik Turkce altyazi) sisteminizde varsayilan olarak kurulu ve aktiftir. Diger topluluk eklentilerini tek tikla ekleyebilir veya kendi <code className="text-purple-200">manifest.json</code> adresinizi yapistirabilirsiniz.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {READY_STREMIO_ADDON_DIRECTORY.map((preset) => {
                const installed = addons.find(
                  (a) =>
                    preset.manifestUrl &&
                    a.manifestUrl.toLowerCase() === preset.manifestUrl.toLowerCase(),
                );
                const isBusy = installingPresetId === preset.id;

                return (
                  <div
                    key={preset.id}
                    className="flex flex-col justify-between gap-2 rounded-xl border border-zinc-800 bg-black/80 p-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-bold text-white">{preset.name}</span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                            preset.requiresDebrid
                              ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                              : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                          }`}
                        >
                          {preset.badge}
                        </span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-zinc-400">
                        {preset.description}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {preset.manifestUrl && (
                        <button
                          type="button"
                          disabled={Boolean(installed) || isBusy}
                          onClick={() => void handleQuickInstallPreset(preset)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                            installed
                              ? 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                              : 'bg-purple-400 text-zinc-950 hover:bg-purple-300 disabled:opacity-50'
                          }`}
                        >
                          {installed ? '✓ Kurulu' : isBusy ? 'Kuruluyor...' : '+ Tek Tikla Kur'}
                        </button>
                      )}

                      {preset.configureUrl && (
                        <a
                          href={preset.configureUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:border-purple-400 hover:text-purple-200"
                        >
                          ⚙️ Ayar Sayfasi ↗
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <form onSubmit={(e) => void handleInstallAddon(e)} className="flex flex-wrap gap-1.5 pt-1">
              <input
                type="text"
                value={manifestInput}
                onChange={(e) => setManifestInput(e.target.value)}
                placeholder="Ozel Stremio eklenti linki: https://.../manifest.json veya stremio://..."
                className="min-w-[200px] flex-1 rounded-lg border border-zinc-700 bg-black px-3 py-2 text-xs text-zinc-100 outline-none focus:border-purple-400"
              />
              <button
                type="submit"
                disabled={isInstalling || !manifestInput.trim()}
                className="rounded-lg bg-purple-400 px-3.5 py-2 text-xs font-bold text-zinc-950 transition hover:bg-purple-300 disabled:opacity-50"
              >
                {isInstalling ? 'Ekleniyor...' : '+ Manifest Ekle'}
              </button>
            </form>

            {addonFeedback && <p className="text-[11px] text-purple-200">{addonFeedback}</p>}

            {addons.length > 0 && (
              <div className="space-y-1.5 border-t border-zinc-800 pt-2.5">
                <p className="text-[11px] font-semibold text-zinc-300">
                  Kurulu Stremio Eklentileri ({addons.length}):
                </p>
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

          {/* 2. Otomatik 8'li 2026 Dogrulanmis Embed Sunuculari */}
          <div className="space-y-2 rounded-xl border border-emerald-500/35 bg-zinc-900/60 p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-emerald-200 sm:text-sm">
                  🌐 2026 Aktif Yedek Web Oynatici Sunuculari (8 Ayna)
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-400">
                  Kapanan eski adresler temizlenerek VidFast Pro, VidLink Pro, 2Embed Skin, AutoEmbed CO, VidSrc TO/PM/CC ve MoviesAPI TO sunuculari tanimlandi. (Not: Ofis agi guvenlik duvari yabanci video gomme sitelerini engelliyorsa 1.1.1.1 DNS acik telefonda/ev TV&apos;sinde veya ozel yakalanan Worker .m3u8 akislarinda engelsiz acilir.)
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

          {/* 3. Ozel Oto-Sunucu Ayna Sablonu Ekleme */}
          <div className="space-y-2.5 rounded-xl border border-cyan-500/30 bg-zinc-900/50 p-3.5">
            <div>
              <p className="text-xs font-bold text-cyan-200 sm:text-sm">
                🛠️ Ozel Oto-Sunucu Ayna (Mirror) Sablonu Ekle
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-400">
                Agınızda engelsiz calisan herhangi bir embed oynatici adresini{' '}
                <code className="text-cyan-200">{'{tmdbId}'}</code>,{' '}
                <code className="text-cyan-200">{'{imdbId}'}</code>,{' '}
                <code className="text-cyan-200">{'{s}'}</code>,{' '}
                <code className="text-cyan-200">{'{e}'}</code> degiskenleriyle tum kataloga baglayabilirsiniz.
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
