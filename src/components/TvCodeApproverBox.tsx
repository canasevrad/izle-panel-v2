import { FormEvent, useEffect, useState } from 'react';
import { approveTvPairingCodeFromPhone } from '../hooks/useTvPairing';
import {
  clearPairingVault,
  formatPairingCodeDisplay,
  loadPairingVaultPassword,
  normalizePairingCodeInput,
  savePairingVaultCredential,
} from '../utils/tvPairingCrypto';

type TvCodeApproverBoxProps = {
  authUserEmail: string;
  accent?: 'cyan' | 'amber';
  initialCodeFromUrl: string;
  onClearUrlCode: () => void;
};

export function TvCodeApproverBox({
  authUserEmail,
  accent = 'cyan',
  initialCodeFromUrl,
  onClearUrlCode,
}: TvCodeApproverBoxProps) {
  const [isOpen, setIsOpen] = useState<boolean>(() => Boolean(initialCodeFromUrl));
  const [codeInput, setCodeInput] = useState<string>(() =>
    initialCodeFromUrl ? formatPairingCodeDisplay(initialCodeFromUrl) : '',
  );
  const [vaultPassword, setVaultPassword] = useState<string | null>(null);
  const [isCheckingVault, setIsCheckingVault] = useState(true);
  const [oneTimePassword, setOneTimePassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);

  useEffect(() => {
    if (!initialCodeFromUrl) return;
    setIsOpen(true);
    setCodeInput(formatPairingCodeDisplay(initialCodeFromUrl));
    setStatusMessage('QR kod algilandi. Onayladiginizda TV ekraninda oturum acilacak.');
    setIsSuccess(false);
    onClearUrlCode();
  }, [initialCodeFromUrl, onClearUrlCode]);

  useEffect(() => {
    let mounted = true;
    setIsCheckingVault(true);
    void loadPairingVaultPassword(authUserEmail).then((savedPass) => {
      if (!mounted) return;
      setVaultPassword(savedPass);
      setIsCheckingVault(false);
    });
    return () => {
      mounted = false;
    };
  }, [authUserEmail, isOpen]);

  async function handleApproveSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    const cleanedCode = normalizePairingCodeInput(codeInput);
    if (cleanedCode.length !== 6) {
      setIsSuccess(false);
      setStatusMessage('TV ekranindaki 6 haneli kodu eksiksiz girin.');
      return;
    }

    const effectivePassword = (vaultPassword ?? oneTimePassword).trim();
    if (!effectivePassword) {
      setIsSuccess(false);
      setStatusMessage('Ilk eslestirme icin hesap sifrenizi bir kez dogrulayin.');
      return;
    }

    setIsSubmitting(true);
    setIsSuccess(false);
    setStatusMessage('TV ekraniyla baglanti kuruluyor...');

    const result = await approveTvPairingCodeFromPhone({
      code: cleanedCode,
      approverEmail: authUserEmail,
      approverPassword: effectivePassword,
      onProgress: (progressText) => {
        setStatusMessage(progressText);
      },
    });

    setIsSubmitting(false);

    if (!result.ok) {
      if (result.invalidPassword && vaultPassword) {
        clearPairingVault();
        setVaultPassword(null);
      }
      setIsSuccess(false);
      setStatusMessage(result.message);
      return;
    }

    if (!vaultPassword && oneTimePassword.trim()) {
      await savePairingVaultCredential(authUserEmail, oneTimePassword.trim());
      setVaultPassword(oneTimePassword.trim());
      setOneTimePassword('');
    }

    setIsSuccess(true);
    setStatusMessage(result.message);
    setCodeInput('');
  }

  const toggleBtnStyle =
    accent === 'amber'
      ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200 hover:border-emerald-300'
      : 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200 hover:border-emerald-300';

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => {
          setIsOpen((prev) => !prev);
          setStatusMessage('');
        }}
        className={`rounded border px-2.5 py-1 text-xs font-medium transition ${toggleBtnStyle}`}
      >
        {isOpen ? 'TV Kodu Panelini Kapat' : '📺 TV Kodu Onayla'}
      </button>

      {isOpen && (
        <form
          onSubmit={(e) => void handleApproveSubmit(e)}
          className="space-y-2.5 rounded-md border border-emerald-500/40 bg-black/85 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-emerald-200">
              📺 TV&apos;de Sifresiz Oturum Ac
            </p>
            {vaultPassword && (
              <span className="rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-300">
                Tek Dokunus Hazir
              </span>
            )}
          </div>

          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={codeInput}
            onChange={(event) => {
              const digits = normalizePairingCodeInput(event.target.value);
              setCodeInput(formatPairingCodeDisplay(digits));
            }}
            placeholder="TV'deki 6 haneli kod (orn: 482 915)"
            disabled={isSubmitting}
            className="w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 text-center font-mono text-base font-semibold tracking-[0.2em] text-white outline-none transition focus:border-emerald-400 disabled:opacity-60"
          />

          {!isCheckingVault && !vaultPassword && (
            <div className="space-y-1.5 rounded border border-zinc-800 bg-zinc-950/90 p-2">
              <p className="text-[11px] leading-snug text-zinc-300">
                Bu telefonda ilk eslestirme icin sifrenizi <strong>yalnizca 1 kez</strong>{' '}
                dogrulayin; sonraki TV girisleri sifre sormadan tek dokunusla acilir:
              </p>
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={oneTimePassword}
                onChange={(event) => setOneTimePassword(event.target.value)}
                placeholder="Hesap sifreniz"
                disabled={isSubmitting}
                className="w-full rounded border border-zinc-700 bg-black px-2.5 py-1.5 text-xs text-zinc-100 outline-none transition focus:border-emerald-400 disabled:opacity-60"
              />
              <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                <input
                  type="checkbox"
                  checked={showPassword}
                  onChange={(event) => setShowPassword(event.target.checked)}
                  className="accent-emerald-400"
                />
                Sifreyi goster
              </label>
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting || isCheckingVault}
            className="w-full rounded-md bg-emerald-400 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? 'TV Baglaniyor...' : '✓ TV Girisini Onayla'}
          </button>

          {statusMessage && (
            <p className={`text-xs ${isSuccess ? 'text-emerald-300' : 'text-amber-200'}`}>
              {statusMessage}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
