import { FormEvent, useState } from 'react';
import { loginWithEmailPassword } from '../lib/supabase';
import type { StorageMode } from '../types/stream';
import { PasswordChangeBox } from './PasswordChangeBox';

type AuthPanelProps = {
  storageMode: StorageMode;
  hasCloudConfigured: boolean;
  adminEmail: string;
  authUserEmail: string;
  isAdmin: boolean;
  isViewerOnlyMode: boolean;
  onLoginSuccess: (email: string) => Promise<void>;
  onLogout: () => Promise<void>;
};

export function AuthPanel({
  storageMode,
  hasCloudConfigured,
  adminEmail,
  authUserEmail,
  isAdmin,
  isViewerOnlyMode,
  onLoginSuccess,
  onLogout,
}: AuthPanelProps) {
  const [adminAuthEmail, setAdminAuthEmail] = useState('');
  const [adminAuthPassword, setAdminAuthPassword] = useState('');
  const [viewerAuthEmail, setViewerAuthEmail] = useState('');
  const [viewerAuthPassword, setViewerAuthPassword] = useState('');
  const [adminAuthMessage, setAdminAuthMessage] = useState('');
  const [viewerAuthMessage, setViewerAuthMessage] = useState('');
  const [isAdminAuthSubmitting, setIsAdminAuthSubmitting] = useState(false);
  const [isViewerAuthSubmitting, setIsViewerAuthSubmitting] = useState(false);
  const [showAdminLoginPanel, setShowAdminLoginPanel] = useState(false);
  const [showViewerLoginPanel, setShowViewerLoginPanel] = useState(false);
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [showViewerPassword, setShowViewerPassword] = useState(false);

  async function handleAdminLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedAdminEmail = adminAuthEmail.trim().toLowerCase();
    if (adminEmail && normalizedAdminEmail !== adminEmail) {
      setAdminAuthMessage('Bu alan sadece yonetici e-postasi icindir.');
      return;
    }

    setIsAdminAuthSubmitting(true);
    setViewerAuthMessage('');

    const result = await loginWithEmailPassword(adminAuthEmail, adminAuthPassword);

    setIsAdminAuthSubmitting(false);
    setAdminAuthMessage(result.message);
    if (result.ok) {
      await onLoginSuccess(result.email);
      setAdminAuthPassword('');
    }
  }

  async function handleViewerLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsViewerAuthSubmitting(true);
    setAdminAuthMessage('');

    const result = await loginWithEmailPassword(viewerAuthEmail, viewerAuthPassword);

    setIsViewerAuthSubmitting(false);
    setViewerAuthMessage(result.message);
    if (result.ok) {
      await onLoginSuccess(result.email);
      setViewerAuthPassword('');
    }
  }

  async function handleLogoutClick() {
    await onLogout();
    setAdminAuthMessage('Cikis yapildi.');
    setViewerAuthMessage('Cikis yapildi.');
  }

  if (isViewerOnlyMode) {
    return (
      <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 text-xs text-amber-100">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="truncate">Izleyici oturumu: {authUserEmail}</span>
          <button
            type="button"
            onClick={() => void handleLogoutClick()}
            className="rounded border border-amber-500/60 px-2.5 py-1 hover:border-amber-300"
          >
            Cikis Yap
          </button>
        </div>
        <PasswordChangeBox accent="amber" />
      </div>
    );
  }

  if (storageMode === 'cloud' && authUserEmail && isAdmin) {
    return (
      <div className="space-y-2 rounded-xl border border-cyan-500/40 bg-cyan-500/5 p-3 text-xs text-cyan-100">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="truncate font-medium text-emerald-300">
            Admin oturumu: {authUserEmail}
          </span>
          <button
            type="button"
            onClick={() => void handleLogoutClick()}
            className="rounded border border-cyan-500/60 px-2.5 py-1 text-cyan-100 hover:border-cyan-300"
          >
            Cikis Yap
          </button>
        </div>
        <PasswordChangeBox accent="cyan" />
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/70 p-3">
      {!hasCloudConfigured && (
        <p className="text-xs text-amber-300">
          Supabase baglantisi kapali. VITE_SUPABASE_URL ve VITE_SUPABASE_ANON_KEY olmadan giris acilmaz.
        </p>
      )}
      {hasCloudConfigured && !adminEmail && (
        <p className="text-xs text-amber-300">
          VITE_ADMIN_EMAIL ayari yok. Env degiskenini tanimlamalisin.
        </p>
      )}

      <div className="rounded-lg border border-cyan-500/40 bg-cyan-500/5 p-2">
        <button
          type="button"
          onClick={() => setShowAdminLoginPanel((prev) => !prev)}
          className="flex w-full items-center justify-between text-left text-xs font-medium text-cyan-200"
        >
          <span>Yonetici Girisi</span>
          <span>{showAdminLoginPanel ? 'Kapat' : 'Ac'}</span>
        </button>

        {showAdminLoginPanel && (
          <div className="mt-2 space-y-2">
            <form onSubmit={handleAdminLogin} className="space-y-2">
              <input
                value={adminAuthEmail}
                onChange={(event) => setAdminAuthEmail(event.target.value)}
                placeholder="Yonetici e-posta"
                disabled={!hasCloudConfigured}
                className="w-full rounded-md border border-cyan-500/40 bg-zinc-950 px-3 py-2 text-sm outline-none transition focus:border-cyan-300 disabled:opacity-60"
              />
              <input
                type={showAdminPassword ? 'text' : 'password'}
                value={adminAuthPassword}
                onChange={(event) => setAdminAuthPassword(event.target.value)}
                placeholder="Sifre"
                disabled={!hasCloudConfigured}
                className="w-full rounded-md border border-cyan-500/40 bg-zinc-950 px-3 py-2 text-sm outline-none transition focus:border-cyan-300 disabled:opacity-60"
              />
              <label className="flex items-center gap-2 text-xs text-cyan-200/80">
                <input
                  type="checkbox"
                  checked={showAdminPassword}
                  onChange={(event) => setShowAdminPassword(event.target.checked)}
                  className="accent-cyan-400"
                />
                Sifreyi goster
              </label>
              <button
                type="submit"
                disabled={isAdminAuthSubmitting || !adminEmail || !hasCloudConfigured}
                className="rounded-md bg-cyan-500 px-3 py-2 text-xs font-medium text-zinc-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {isAdminAuthSubmitting ? 'Giris yapiliyor...' : 'Admin Girisi Yap'}
              </button>
            </form>
            {adminAuthMessage && <p className="text-xs text-cyan-100/90">{adminAuthMessage}</p>}
          </div>
        )}
      </div>

      <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-2">
        <button
          type="button"
          onClick={() => setShowViewerLoginPanel((prev) => !prev)}
          className="flex w-full items-center justify-between text-left text-xs font-medium text-amber-200"
        >
          <span>Izleyici Girisi</span>
          <span>{showViewerLoginPanel ? 'Kapat' : 'Ac'}</span>
        </button>

        {showViewerLoginPanel && (
          <div className="mt-2 space-y-2">
            {storageMode === 'cloud' && authUserEmail && !isAdmin ? (
              <div className="space-y-2">
                <p className="text-xs text-zinc-300">Izleyici oturumu acik: {authUserEmail}</p>
                <button
                  type="button"
                  onClick={() => void handleLogoutClick()}
                  className="rounded-md border border-amber-500/50 px-3 py-2 text-xs text-amber-100 hover:border-amber-300"
                >
                  Cikis Yap
                </button>
              </div>
            ) : (
              <form onSubmit={handleViewerLogin} className="space-y-2">
                <input
                  value={viewerAuthEmail}
                  onChange={(event) => setViewerAuthEmail(event.target.value)}
                  placeholder="Izleyici e-posta"
                  disabled={!hasCloudConfigured}
                  className="w-full rounded-md border border-amber-500/40 bg-zinc-950 px-3 py-2 text-sm outline-none transition focus:border-amber-300 disabled:opacity-60"
                />
                <input
                  type={showViewerPassword ? 'text' : 'password'}
                  value={viewerAuthPassword}
                  onChange={(event) => setViewerAuthPassword(event.target.value)}
                  placeholder="Sifre"
                  disabled={!hasCloudConfigured}
                  className="w-full rounded-md border border-amber-500/40 bg-zinc-950 px-3 py-2 text-sm outline-none transition focus:border-amber-300 disabled:opacity-60"
                />
                <label className="flex items-center gap-2 text-xs text-amber-200/80">
                  <input
                    type="checkbox"
                    checked={showViewerPassword}
                    onChange={(event) => setShowViewerPassword(event.target.checked)}
                    className="accent-amber-400"
                  />
                  Sifreyi goster
                </label>
                <button
                  type="submit"
                  disabled={isViewerAuthSubmitting || !hasCloudConfigured}
                  className="rounded-md bg-amber-400 px-3 py-2 text-xs font-medium text-zinc-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {isViewerAuthSubmitting ? 'Giris yapiliyor...' : 'Izleyici Girisi Yap'}
                </button>
              </form>
            )}
            {viewerAuthMessage && <p className="text-xs text-amber-100/90">{viewerAuthMessage}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
