import { FormEvent, useState } from 'react';
import {
  createViewerAccountWithAccess,
  grantViewerAccess,
  revokeViewerAccess,
} from '../lib/supabase';
import type { AccessLogRecord, PlayerState } from '../types/stream';
import { formatDateTime, isValidEmail } from '../utils/streamHelpers';

type AdminAccessPanelsProps = {
  adminEmail: string;
  authUserEmail: string;
  viewerEmails: string[];
  isLoadingViewers: boolean;
  accessLogs: AccessLogRecord[];
  isLoadingAccessLogs: boolean;
  accessLogsError: string;
  requireAdmin: () => boolean;
  onReloadViewers: () => Promise<void>;
  onReloadAccessLogs: () => Promise<void>;
  onStatusMessage: (state: PlayerState, message: string) => void;
};

export function AdminAccessPanels({
  adminEmail,
  authUserEmail,
  viewerEmails,
  isLoadingViewers,
  accessLogs,
  isLoadingAccessLogs,
  accessLogsError,
  requireAdmin,
  onReloadViewers,
  onReloadAccessLogs,
  onStatusMessage,
}: AdminAccessPanelsProps) {
  const [showPermissionsPanel, setShowPermissionsPanel] = useState(false);
  const [showLogsPanel, setShowLogsPanel] = useState(false);
  const [viewerEmailInput, setViewerEmailInput] = useState('');
  const [viewerPasswordInput, setViewerPasswordInput] = useState('');
  const [showNewViewerPassword, setShowNewViewerPassword] = useState(false);
  const [grantViewerEmailInput, setGrantViewerEmailInput] = useState('');
  const [isSavingViewer, setIsSavingViewer] = useState(false);
  const [isCreatingViewerUser, setIsCreatingViewerUser] = useState(false);

  async function handleCreateViewerAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!requireAdmin()) return;

    const normalizedEmail = viewerEmailInput.trim().toLowerCase();
    const password = viewerPasswordInput.trim();

    if (!isValidEmail(normalizedEmail)) {
      onStatusMessage('failed', 'Gecerli bir e-posta adresi girin.');
      return;
    }

    if (password.length < 6) {
      onStatusMessage('failed', 'Sifre en az 6 karakter olmali.');
      return;
    }

    setIsCreatingViewerUser(true);
    const result = await createViewerAccountWithAccess(
      normalizedEmail,
      password,
      authUserEmail || adminEmail,
    );
    setIsCreatingViewerUser(false);

    if (result.errorMessage) {
      onStatusMessage('failed', result.errorMessage);
      return;
    }

    setViewerEmailInput('');
    setViewerPasswordInput('');
    onStatusMessage('idle', 'Kullanici olusturuldu ve izleme izni verildi.');
    await onReloadViewers();
  }

  async function handleAddViewerEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!requireAdmin()) return;

    const normalized = grantViewerEmailInput.trim().toLowerCase();
    if (!isValidEmail(normalized)) {
      onStatusMessage('failed', 'Gecerli bir e-posta adresi girin.');
      return;
    }

    setIsSavingViewer(true);
    const result = await grantViewerAccess(normalized, authUserEmail || adminEmail);
    setIsSavingViewer(false);

    if (result.errorMessage) {
      onStatusMessage('failed', `Izinli e-posta eklenemedi: ${result.errorMessage}`);
      return;
    }

    setGrantViewerEmailInput('');
    onStatusMessage('idle', 'E-posta izin listesine eklendi.');
    await onReloadViewers();
  }

  async function handleRemoveViewerEmail(email: string) {
    if (!requireAdmin()) return;

    const normalized = email.trim().toLowerCase();
    if (normalized === adminEmail) {
      onStatusMessage('failed', 'Admin e-postasi izin listesinden silinemez.');
      return;
    }

    setIsSavingViewer(true);
    const result = await revokeViewerAccess(normalized);
    setIsSavingViewer(false);

    if (result.errorMessage) {
      onStatusMessage('failed', `Izinli e-posta silinemedi: ${result.errorMessage}`);
      return;
    }

    onStatusMessage('idle', 'E-posta izin listesinden kaldirildi.');
    await onReloadViewers();
  }

  return (
    <>
      <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/70 p-3">
        <button
          type="button"
          onClick={() => setShowPermissionsPanel((prev) => !prev)}
          className="flex w-full items-center justify-between text-left text-sm font-medium text-zinc-200"
        >
          <span>Izleme Izinleri ({viewerEmails.length})</span>
          <span className="text-xs text-zinc-400">{showPermissionsPanel ? 'Kapat' : 'Ac'}</span>
        </button>

        {showPermissionsPanel && (
          <div className="space-y-3 border-t border-zinc-800/80 pt-3">
            <p className="text-xs text-zinc-400">
              Kullanici olusturup izleme yetkisi verebilir, mevcut izinleri kaldirabilirsin.
            </p>

            <form
              onSubmit={handleCreateViewerAccount}
              className="space-y-2 rounded-md border border-zinc-800 bg-zinc-950/50 p-3"
            >
              <p className="text-xs text-zinc-300">Yeni izleyici olustur</p>
              <input
                value={viewerEmailInput}
                onChange={(event) => setViewerEmailInput(event.target.value)}
                placeholder="izleyici@ornek.com"
                disabled={isSavingViewer || isCreatingViewerUser}
                className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none transition focus:border-cyan-400 disabled:opacity-60"
              />
              <input
                type={showNewViewerPassword ? 'text' : 'password'}
                value={viewerPasswordInput}
                onChange={(event) => setViewerPasswordInput(event.target.value)}
                placeholder="Sifre (min 6 karakter)"
                disabled={isSavingViewer || isCreatingViewerUser}
                className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none transition focus:border-cyan-400 disabled:opacity-60"
              />
              <label className="flex items-center gap-2 text-xs text-zinc-400">
                <input
                  type="checkbox"
                  checked={showNewViewerPassword}
                  onChange={(event) => setShowNewViewerPassword(event.target.checked)}
                  className="accent-cyan-400"
                />
                Sifreyi goster
              </label>
              <button
                type="submit"
                disabled={isSavingViewer || isCreatingViewerUser}
                className="rounded-md bg-cyan-500 px-3 py-2 text-xs font-medium text-zinc-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {isCreatingViewerUser ? 'Kullanici aciliyor...' : 'Kullanici Ac ve Izin Ver'}
              </button>
            </form>

            <form onSubmit={handleAddViewerEmail} className="space-y-2">
              <p className="text-xs text-zinc-300">Mevcut hesaba sadece izleme izni ver</p>
              <input
                value={grantViewerEmailInput}
                onChange={(event) => setGrantViewerEmailInput(event.target.value)}
                placeholder="izleyici@ornek.com"
                disabled={isSavingViewer || isCreatingViewerUser}
                className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm outline-none transition focus:border-cyan-400 disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isSavingViewer || isCreatingViewerUser}
                className="rounded-md bg-cyan-500 px-3 py-2 text-xs font-medium text-zinc-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {isSavingViewer ? 'Kaydediliyor...' : 'Sadece Izin Ekle'}
              </button>
            </form>

            <div className="space-y-2 pr-1">
              {isLoadingViewers && (
                <p className="text-xs text-zinc-400">Izin listesi yukleniyor...</p>
              )}
              {!isLoadingViewers && viewerEmails.length === 0 && (
                <p className="text-xs text-zinc-400">
                  Henuz izinli izleyici yok. Sadece admin erisebilir.
                </p>
              )}
              {viewerEmails.map((email) => (
                <div
                  key={email}
                  className="flex items-center justify-between rounded-md border border-zinc-800 px-2 py-1 text-xs"
                >
                  <span className="truncate text-zinc-300">{email}</span>
                  {email === adminEmail ? (
                    <span className="text-emerald-300">Admin</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleRemoveViewerEmail(email)}
                      className="rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:border-red-400 hover:text-red-300"
                    >
                      Kaldir
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/70 p-3">
        <button
          type="button"
          onClick={() => setShowLogsPanel((prev) => !prev)}
          className="flex w-full items-center justify-between text-left text-sm font-medium text-zinc-200"
        >
          <span>Giris Gecmisi ({accessLogs.length})</span>
          <span className="text-xs text-zinc-400">{showLogsPanel ? 'Kapat' : 'Ac'}</span>
        </button>

        {showLogsPanel && (
          <div className="space-y-3 border-t border-zinc-800/80 pt-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-zinc-400">
                Kim ne zaman giris yapti veya cikis yapti goruntuleyebilirsin.
              </p>
              <button
                type="button"
                onClick={() => void onReloadAccessLogs()}
                disabled={isLoadingAccessLogs}
                className="rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 transition hover:border-cyan-400 hover:text-cyan-300 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Yenile
              </button>
            </div>

            {isLoadingAccessLogs && (
              <p className="text-xs text-zinc-400">Giris kayitlari yukleniyor...</p>
            )}
            {!isLoadingAccessLogs && accessLogsError && (
              <p className="text-xs text-amber-300">{accessLogsError}</p>
            )}
            {!isLoadingAccessLogs && !accessLogsError && accessLogs.length === 0 && (
              <p className="text-xs text-zinc-400">Henuz giris veya cikis kaydi yok.</p>
            )}

            {!accessLogsError && accessLogs.length > 0 && (
              <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
                {accessLogs.map((record) => (
                  <div
                    key={record.id}
                    className="rounded-md border border-zinc-800 bg-zinc-950/40 px-2 py-1.5 text-xs"
                  >
                    <p className="truncate text-zinc-200">{record.email}</p>
                    <p className="text-[11px] text-zinc-500">
                      {record.event_type === 'login' ? 'Giris' : 'Cikis'} -{' '}
                      {record.role === 'admin' ? 'Admin' : 'Izleyici'} -{' '}
                      {formatDateTime(record.created_at)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
