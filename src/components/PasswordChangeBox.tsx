import { FormEvent, useState } from 'react';
import { supabase } from '../lib/supabase';
import { savePairingVaultCredential } from '../utils/tvPairingCrypto';

type PasswordChangeBoxProps = {
  accent?: 'cyan' | 'amber';
  userEmail?: string;
};

export function PasswordChangeBox({ accent = 'cyan', userEmail = '' }: PasswordChangeBoxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatusMessage('');
    setIsSuccess(false);

    if (!supabase) {
      setStatusMessage('Supabase baglantisi bulunamadi.');
      return;
    }

    const trimmed = newPassword.trim();
    if (trimmed.length < 6) {
      setStatusMessage('Yeni sifre en az 6 karakter olmalidir.');
      return;
    }

    if (trimmed !== confirmPassword.trim()) {
      setStatusMessage('Girilen sifreler birbiriyle eslesmiyor.');
      return;
    }

    setIsSubmitting(true);
    const { error } = await supabase.auth.updateUser({ password: trimmed });
    setIsSubmitting(false);

    if (error) {
      setStatusMessage(`Sifre degistirilemedi: ${error.message}`);
      return;
    }

    if (userEmail) {
      await savePairingVaultCredential(userEmail, trimmed);
    }

    setIsSuccess(true);
    setStatusMessage('Sifreniz basariyla guncellendi.');
    setNewPassword('');
    setConfirmPassword('');
  }

  const buttonBorder =
    accent === 'amber'
      ? 'border-amber-500/50 text-amber-100 hover:border-amber-300'
      : 'border-cyan-500/50 text-cyan-100 hover:border-cyan-300';

  const submitButton =
    accent === 'amber'
      ? 'bg-amber-400 text-zinc-950 hover:bg-amber-300'
      : 'bg-cyan-500 text-zinc-950 hover:bg-cyan-400';

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => {
          setIsOpen((prev) => !prev);
          setStatusMessage('');
        }}
        className={`rounded border px-2.5 py-1 text-xs transition ${buttonBorder}`}
      >
        {isOpen ? 'Sifre Panelini Kapat' : 'Sifre Degistir'}
      </button>

      {isOpen && (
        <form
          onSubmit={handleSubmit}
          className="space-y-2 rounded-md border border-zinc-800 bg-zinc-950/80 p-2.5"
        >
          <p className="text-xs font-medium text-zinc-200">Hesap Sifresini Yenile</p>
          <input
            type={showPasswords ? 'text' : 'password'}
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            placeholder="Yeni sifre (min 6 karakter)"
            disabled={isSubmitting}
            className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none transition focus:border-cyan-400 disabled:opacity-60"
          />
          <input
            type={showPasswords ? 'text' : 'password'}
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            placeholder="Yeni sifre (tekrar)"
            disabled={isSubmitting}
            className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 outline-none transition focus:border-cyan-400 disabled:opacity-60"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              <input
                type="checkbox"
                checked={showPasswords}
                onChange={(event) => setShowPasswords(event.target.checked)}
                className="accent-cyan-400"
              />
              Sifreyi goster
            </label>
            <button
              type="submit"
              disabled={isSubmitting}
              className={`rounded px-3 py-1 text-xs font-medium transition disabled:opacity-60 ${submitButton}`}
            >
              {isSubmitting ? 'Kaydediliyor...' : 'Sifreyi Kaydet'}
            </button>
          </div>
          {statusMessage && (
            <p className={`text-xs ${isSuccess ? 'text-emerald-300' : 'text-rose-300'}`}>
              {statusMessage}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
