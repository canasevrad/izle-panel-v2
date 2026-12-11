import { FormEvent, useEffect, useState } from 'react';
import {
  getAutoEmbedServersEnabled,
  getSavedTmdbApiKey,
  installStremioAddonFromUrl,
  loadStremioAddons,
  saveStremioAddons,
  saveTmdbApiKey,
  setAutoEmbedServersEnabled,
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
              IMDb katalogu tamamen ucretsiz ve uyeliksiz calisir. Buradan oynatma kaynaklarini yonetebilirsiniz.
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
          <div className="space-y-2 rounded-xl border border-emerald-500/35 bg-zinc-900/60 p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-emerald-200 sm:text-sm">
                  🌐 Otomatik Ucretsiz IMDb Oynatma Sunuculari (5 Sunucu)
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-400">
                  Hicbir link veya eklenti girmeden IMDb katalogundaki tum film ve dizi bolumleri icin 5 adet hazir web oynatici sunucusu (VidSrc, VidLink, AutoEmbed, MultiEmbed) uretir.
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

          <div className="space-y-2.5 rounded-xl border border-purple-500/35 bg-zinc-900/60 p-3.5">
            <div>
              <p className="text-xs font-bold text-purple-200 sm:text-sm">
                🧩 Stremio Akis Eklentileri (manifest.json)
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-400">
                HTTP / HTTPS dogrudan video akisi (.m3u8 / .mp4) donduren herhangi bir Stremio eklenti adresini (https://.../manifest.json veya stremio://...) ekleyebilirsiniz. (Not: Web tarayicilari saf P2P torrent/magnet protokolunu dogrudan acamaz; HTTPS akis veren eklentiler oynatilir.)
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

            {addons.length > 0 ? (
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
            ) : (
              <p className="text-[11px] text-zinc-500">
                Henuz harici Stremio eklentisi eklenmedi (ustteki 5 otomatik IMDb sunucusu tek basina yeterlidir).
              </p>
            )}
          </div>

          <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/40 p-3.5">
            <p className="text-xs font-semibold text-zinc-200">
              🌍 Opsiyonel Turkce Ozet Anahtari (TMDB — Ucretsiz, Zorunlu Degil)
            </p>
            <p className="text-[11px] leading-relaxed text-zinc-400">
              Bos birakirsaniz hicbir uyelik gerekmeden Stremio&apos;nun kendi ucretsiz Cinemeta servisi kullanilir. Ileride ucretsiz bir TMDB v3 API anahtari girerseniz film konulari Turkce ceviriyle zenginlestirilir.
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
