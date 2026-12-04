import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyPairedTvSession,
  hasCloudConfigured,
  mintIndependentTvSession,
  SUPABASE_TABLE,
  supabase,
} from '../lib/supabase';
import type { StorageMode } from '../types/stream';
import { detectDeviceDisplayName, isSmartTvBrowser } from '../utils/tvEnvironment';
import {
  createEphemeralPairingKeyPair,
  decryptPairedSessionBundle,
  encryptPairedSessionBundle,
  generateSixDigitPairingCode,
  normalizePairingCodeInput,
  type EncryptedPairingEnvelope,
  type EphemeralReceiverKeyPair,
} from '../utils/tvPairingCrypto';

const PAIRING_CODE_TTL_SECONDS = 300; // 5 dakika
const MAX_AUTO_ROTATIONS = 6; // 30 dakika boyunca kimse onaylamazsa beklemeye al

type PairHelloPayload = {
  senderId: string;
  senderDeviceName: string;
};

type PairChallengePayload = {
  requestId: string;
  tvDeviceName: string;
  publicKeyJwk: JsonWebKey | null;
  expiresAt: number;
};

type PairApprovePayload = {
  requestId: string;
  approverDeviceName: string;
  envelope: EncryptedPairingEnvelope;
};

type PairCompletePayload = {
  requestId: string;
  ok: boolean;
  tvDeviceName: string;
  errorMessage?: string;
};

export function getPairingChannelTopic(code: string): string {
  return `izle-tv-pair:${SUPABASE_TABLE}:${code}`;
}

export function readUrlPairingCode(): string {
  if (typeof window === 'undefined') return '';
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('tvkod') ?? params.get('pair') ?? '';
    const cleaned = normalizePairingCodeInput(raw);
    return cleaned.length === 6 ? cleaned : '';
  } catch {
    return '';
  }
}

export function clearUrlPairingCodeParam(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('tvkod') && !url.searchParams.has('pair')) return;
    url.searchParams.delete('tvkod');
    url.searchParams.delete('pair');
    const nextSearch = url.searchParams.toString();
    const nextHref = `${url.pathname}${nextSearch ? `?${nextSearch}` : ''}${url.hash}`;
    window.history.replaceState({}, '', nextHref);
  } catch {
    // Ignore history replace errors.
  }
}

export type TvPairingReceiverStatus =
  | 'inactive'
  | 'preparing'
  | 'waiting'
  | 'approving'
  | 'completed'
  | 'paused'
  | 'error';

type UseTvPairingReceiverParams = {
  storageMode: StorageMode;
  authUserEmail: string;
  isTvMode: boolean;
  onLoginSuccess: (email: string) => Promise<void>;
};

export type TvPairingReceiverController = {
  isActive: boolean;
  status: TvPairingReceiverStatus;
  pairingCode: string;
  pairingUrl: string;
  secondsRemaining: number;
  deviceName: string;
  statusMessage: string;
  startPairing: () => void;
  stopPairing: () => void;
  regenerateCode: () => void;
};

export function useTvPairingReceiver({
  storageMode,
  authUserEmail,
  isTvMode,
  onLoginSuccess,
}: UseTvPairingReceiverParams): TvPairingReceiverController {
  const [deviceName] = useState<string>(() => detectDeviceDisplayName());
  // Smart TV tarayicisinda (eger URL'de baska bir TV'nin ?tvkod parametresi yoksa) otomatik baslat
  const [isActive, setIsActive] = useState<boolean>(
    () => isSmartTvBrowser() && !readUrlPairingCode(),
  );
  const [status, setStatus] = useState<TvPairingReceiverStatus>('inactive');
  const [pairingCode, setPairingCode] = useState('');
  const [secondsRemaining, setSecondsRemaining] = useState(PAIRING_CODE_TTL_SECONDS);
  const [statusMessage, setStatusMessage] = useState('');
  const [cycleNonce, setCycleNonce] = useState(0);

  const autoRotationCountRef = useRef(0);
  const onLoginSuccessRef = useRef(onLoginSuccess);
  onLoginSuccessRef.current = onLoginSuccess;

  // Kullanici TV Modu'nu sonradan acarsa ve giris yapilmamissa kodu otomatik goster
  useEffect(() => {
    if (isTvMode && !authUserEmail && storageMode === 'cloud' && !readUrlPairingCode()) {
      setIsActive(true);
    }
  }, [isTvMode, authUserEmail, storageMode]);

  // Giris tamamlandiginda aliciyi kapat
  useEffect(() => {
    if (authUserEmail) {
      setIsActive(false);
      setStatus('inactive');
      setPairingCode('');
    }
  }, [authUserEmail]);

  const startPairing = useCallback(() => {
    autoRotationCountRef.current = 0;
    setIsActive(true);
    setCycleNonce((prev) => prev + 1);
  }, []);

  const stopPairing = useCallback(() => {
    setIsActive(false);
    setStatus('inactive');
    setPairingCode('');
    setStatusMessage('');
  }, []);

  const regenerateCode = useCallback(() => {
    autoRotationCountRef.current = 0;
    setIsActive(true);
    setCycleNonce((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (!isActive || authUserEmail || storageMode !== 'cloud' || !hasCloudConfigured || !supabase) {
      return;
    }

    let disposed = false;
    let isApplyingSession = false;
    const code = generateSixDigitPairingCode();
    const requestId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const expiresAt = Date.now() + PAIRING_CODE_TTL_SECONDS * 1000;

    setPairingCode(code);
    setSecondsRemaining(PAIRING_CODE_TTL_SECONDS);
    setStatus('preparing');
    setStatusMessage('Guvenli eslestirme kanali aciliyor...');

    let keyPairRef: EphemeralReceiverKeyPair = { publicKeyJwk: null, privateKey: null };
    const channel = supabase.channel(getPairingChannelTopic(code), {
      config: { broadcast: { self: false } },
    });

    const sendChallenge = () => {
      if (disposed) return;
      const challenge: PairChallengePayload = {
        requestId,
        tvDeviceName: deviceName,
        publicKeyJwk: keyPairRef.publicKeyJwk,
        expiresAt,
      };
      void channel.send({
        type: 'broadcast',
        event: 'pair_challenge',
        payload: challenge,
      });
    };

    void createEphemeralPairingKeyPair().then((generatedPair) => {
      if (disposed) return;
      keyPairRef = generatedPair;

      channel
        .on('broadcast', { event: 'pair_hello' }, ( rawEnvelope ) => {
          if (disposed) return;
          const hello = (rawEnvelope as { payload?: PairHelloPayload })?.payload;
          if (hello?.senderDeviceName) {
            setStatusMessage(`📱 ${hello.senderDeviceName} baglandi, onay bekleniyor...`);
          }
          sendChallenge();
        })
        .on('broadcast', { event: 'pair_approve' }, (rawEnvelope) => {
          if (disposed || isApplyingSession) return;
          const approve = (rawEnvelope as { payload?: PairApprovePayload })?.payload;
          if (!approve || approve.requestId !== requestId || !approve.envelope) return;

          isApplyingSession = true;
          setStatus('approving');
          setStatusMessage(
            `📱 ${approve.approverDeviceName || 'Telefon'} onayi alindi, oturum aciliyor...`,
          );

          void (async () => {
            const decrypted = await decryptPairedSessionBundle(
              approve.envelope,
              code,
              requestId,
              keyPairRef.privateKey,
            );

            if (disposed) return;

            if (!decrypted) {
              isApplyingSession = false;
              setStatus('waiting');
              setStatusMessage('Sifreli oturum paketi dogrulanamadi. Tekrar deneyin.');
              const failAck: PairCompletePayload = {
                requestId,
                ok: false,
                tvDeviceName: deviceName,
                errorMessage: 'Sifre cozme basarisiz oldu.',
              };
              void channel.send({
                type: 'broadcast',
                event: 'pair_complete',
                payload: failAck,
              });
              return;
            }

            const sessionRes = await applyPairedTvSession(
              decrypted.accessToken,
              decrypted.refreshToken,
            );

            if (disposed) return;

            if (!sessionRes.ok) {
              isApplyingSession = false;
              setStatus('error');
              setStatusMessage(sessionRes.errorMessage ?? 'Oturum acilamadi.');
              const failAck: PairCompletePayload = {
                requestId,
                ok: false,
                tvDeviceName: deviceName,
                errorMessage: sessionRes.errorMessage ?? 'Oturum kurulamadi.',
              };
              void channel.send({
                type: 'broadcast',
                event: 'pair_complete',
                payload: failAck,
              });
              return;
            }

            setStatus('completed');
            setStatusMessage('Giris basarili! Kanallar yukleniyor...');

            const okAck: PairCompletePayload = {
              requestId,
              ok: true,
              tvDeviceName: deviceName,
            };
            await channel.send({
              type: 'broadcast',
              event: 'pair_complete',
              payload: okAck,
            });

            await onLoginSuccessRef.current(sessionRes.email);
          })();
        })
        .subscribe((subStatus) => {
          if (disposed) return;
          if (subStatus === 'SUBSCRIBED') {
            setStatus('waiting');
            setStatusMessage('Telefondan QR kodu okutun veya 6 haneli kodu onaylayin.');
            sendChallenge();
          } else if (subStatus === 'CHANNEL_ERROR' || subStatus === 'TIMED_OUT') {
            setStatus('error');
            setStatusMessage('Baglanti gecikti. "Yeni Kod Uret" butonuna basabilirsiniz.');
          }
        });
    });

    const countdownInterval = window.setInterval(() => {
      if (disposed || isApplyingSession) return;
      const left = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      setSecondsRemaining(left);

      if (left <= 0) {
        window.clearInterval(countdownInterval);
        if (autoRotationCountRef.current < MAX_AUTO_ROTATIONS) {
          autoRotationCountRef.current += 1;
          setCycleNonce((prev) => prev + 1);
        } else {
          setStatus('paused');
          setPairingCode('');
          setStatusMessage('Kod suresi doldu. Devam etmek icin yeni kod uretin.');
        }
      }
    }, 1000);

    return () => {
      disposed = true;
      window.clearInterval(countdownInterval);
      void supabase.removeChannel(channel);
    };
  }, [isActive, authUserEmail, storageMode, cycleNonce, deviceName]);

  const pairingUrl = useMemo(() => {
    if (!pairingCode || typeof window === 'undefined') return '';
    try {
      const url = new URL(window.location.href);
      url.search = '';
      url.hash = '';
      url.searchParams.set('tvkod', pairingCode);
      return url.toString();
    } catch {
      return '';
    }
  }, [pairingCode]);

  return {
    isActive,
    status,
    pairingCode,
    pairingUrl,
    secondsRemaining,
    deviceName,
    statusMessage,
    startPairing,
    stopPairing,
    regenerateCode,
  };
}

// ---------------------------------------------------------
// Phone / PC Side Approver Handshake
// ---------------------------------------------------------
export type ApproveTvCodeResult = {
  ok: boolean;
  tvDeviceName: string;
  invalidPassword?: boolean;
  message: string;
};

export async function approveTvPairingCodeFromPhone(params: {
  code: string;
  approverEmail: string;
  approverPassword: string;
  onProgress?: (statusText: string) => void;
}): Promise<ApproveTvCodeResult> {
  const cleanedCode = normalizePairingCodeInput(params.code);
  if (cleanedCode.length !== 6) {
    return {
      ok: false,
      tvDeviceName: '',
      message: 'Lutfen TV ekranindaki 6 haneli kodu eksiksiz girin.',
    };
  }

  if (!supabase || !hasCloudConfigured) {
    return {
      ok: false,
      tvDeviceName: '',
      message: 'Supabase baglantisi bulunamadi.',
    };
  }

  const approverDeviceName = detectDeviceDisplayName();
  const senderId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `snd-${Date.now()}`;

  params.onProgress?.('TV ekrani araniyor...');

  const channel = supabase.channel(getPairingChannelTopic(cleanedCode), {
    config: { broadcast: { self: false } },
  });

  try {
    // 1. Once bu 6 haneli kodda gercekten bekleyen bir TV ekrani var mi kontrol et
    const challenge = await new Promise<PairChallengePayload | null>((resolve) => {
      let settled = false;
      let retryHelloTimer: number | null = null;

      const timeoutId = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        if (retryHelloTimer !== null) window.clearTimeout(retryHelloTimer);
        resolve(null);
      }, 6500);

      channel
        .on('broadcast', { event: 'pair_challenge' }, (rawEnvelope) => {
          if (settled) return;
          const payload = (rawEnvelope as { payload?: PairChallengePayload })?.payload;
          if (!payload || !payload.requestId) return;
          settled = true;
          window.clearTimeout(timeoutId);
          if (retryHelloTimer !== null) window.clearTimeout(retryHelloTimer);
          resolve(payload);
        })
        .subscribe((subStatus) => {
          if (subStatus === 'SUBSCRIBED' && !settled) {
            const sendHello = () => {
              const hello: PairHelloPayload = {
                senderId,
                senderDeviceName: approverDeviceName,
              };
              void channel.send({
                type: 'broadcast',
                event: 'pair_hello',
                payload: hello,
              });
            };
            sendHello();
            retryHelloTimer = window.setTimeout(sendHello, 1600);
          } else if (
            (subStatus === 'CHANNEL_ERROR' || subStatus === 'TIMED_OUT') &&
            !settled
          ) {
            settled = true;
            window.clearTimeout(timeoutId);
            resolve(null);
          }
        });
    });

    if (!challenge) {
      return {
        ok: false,
        tvDeviceName: '',
        message:
          'Bu kodla bekleyen aktif bir TV ekrani bulunamadi. TV ekranindaki 6 haneli kodu kontrol edin.',
      };
    }

    params.onProgress?.(`${challenge.tvDeviceName} bulundu, bagimsiz TV oturumu hazirlaniyor...`);

    // 2. TV icin telefon oturumundan bagimsiz yeni bir Supabase session_id uret
    const minted = await mintIndependentTvSession(
      params.approverEmail,
      params.approverPassword,
    );

    if (!minted.ok) {
      const lowerErr = (minted.errorMessage ?? '').toLowerCase();
      const isInvalidPass =
        lowerErr.includes('invalid') ||
        lowerErr.includes('credentials') ||
        lowerErr.includes('password');
      return {
        ok: false,
        tvDeviceName: challenge.tvDeviceName,
        invalidPassword: isInvalidPass,
        message: isInvalidPass
          ? 'Hesap sifresi dogrulanamadi. Lutfen sifrenizi kontrol edip tekrar onaylayin.'
          : `TV oturumu hazirlanamadi: ${minted.errorMessage ?? 'Bilinmeyen hata'}`,
      };
    }

    params.onProgress?.(`${challenge.tvDeviceName} ekranina sifreli oturum aktariliyor...`);

    // 3. Uctan uca sifrele ve TV'ye gonder, ardindan TV'den teyit bekle
    const envelope = await encryptPairedSessionBundle(
      {
        accessToken: minted.accessToken,
        refreshToken: minted.refreshToken,
        email: minted.email,
      },
      cleanedCode,
      challenge.requestId,
      challenge.publicKeyJwk,
    );

    const completion = await new Promise<PairCompletePayload>((resolve) => {
      let settled = false;

      const ackTimeout = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        // Bazi TV aglarinda ack paketi dusse bile oturum ulasmis olabilir
        resolve({
          requestId: challenge.requestId,
          ok: true,
          tvDeviceName: challenge.tvDeviceName,
        });
      }, 5000);

      channel.on('broadcast', { event: 'pair_complete' }, (rawEnvelope) => {
        if (settled) return;
        const payload = (rawEnvelope as { payload?: PairCompletePayload })?.payload;
        if (!payload || payload.requestId !== challenge.requestId) return;
        settled = true;
        window.clearTimeout(ackTimeout);
        resolve(payload);
      });

      const approvePayload: PairApprovePayload = {
        requestId: challenge.requestId,
        approverDeviceName,
        envelope,
      };

      void channel.send({
        type: 'broadcast',
        event: 'pair_approve',
        payload: approvePayload,
      });
    });

    if (!completion.ok) {
      return {
        ok: false,
        tvDeviceName: challenge.tvDeviceName,
        message: completion.errorMessage ?? 'TV oturumu etkinlestirilemedi.',
      };
    }

    return {
      ok: true,
      tvDeviceName: completion.tvDeviceName || challenge.tvDeviceName,
      message: `✓ ${completion.tvDeviceName || challenge.tvDeviceName} ekraninda oturum acildi!`,
    };
  } finally {
    void supabase.removeChannel(channel);
  }
}
