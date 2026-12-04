const VAULT_DB_NAME = 'izle-tv-pairing-vault-db';
const VAULT_STORE_NAME = 'keys';
const VAULT_KEY_ID = 'device-vault-aes-key-v1';
const VAULT_STORAGE_KEY = 'stream-hub-pairing-vault-v1';

export type PairedSessionBundle = {
  accessToken: string;
  refreshToken: string;
  email: string;
};

export type EncryptedPairingEnvelope = {
  mode: 'ecdh-aes-gcm' | 'fallback-xor';
  senderPublicKeyJwk?: JsonWebKey;
  iv: string;
  ciphertext: string;
};

type StoredVaultPayload = {
  email: string;
  iv: string;
  ciphertext: string;
};

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function hasWebCryptoSubtle(): boolean {
  return typeof window !== 'undefined' && Boolean(window.crypto?.subtle);
}

export function generateSixDigitPairingCode(): string {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    const num = 100000 + (arr[0] % 900000);
    return String(num);
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function formatPairingCodeDisplay(code: string): string {
  const digits = code.replace(/\D/g, '').slice(0, 6);
  if (digits.length <= 3) return digits;
  return `${digits.slice(0, 3)} ${digits.slice(3)}`;
}

export function normalizePairingCodeInput(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6);
}

export type EphemeralReceiverKeyPair = {
  publicKeyJwk: JsonWebKey | null;
  privateKey: CryptoKey | null;
};

export async function createEphemeralPairingKeyPair(): Promise<EphemeralReceiverKeyPair> {
  if (!hasWebCryptoSubtle()) {
    return { publicKeyJwk: null, privateKey: null };
  }

  try {
    const pair = await window.crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits'],
    );
    const publicKeyJwk = await window.crypto.subtle.exportKey('jwk', pair.publicKey);
    return { publicKeyJwk, privateKey: pair.privateKey };
  } catch {
    return { publicKeyJwk: null, privateKey: null };
  }
}

async function deriveAesKeyFromSharedBits(
  sharedBits: ArrayBuffer,
  code: string,
  requestId: string,
): Promise<CryptoKey> {
  const contextBytes = new TextEncoder().encode(`izle-pair-v1:${code}:${requestId}`);
  const sharedArr = new Uint8Array(sharedBits);
  const combined = new Uint8Array(sharedArr.length + contextBytes.length);
  combined.set(sharedArr, 0);
  combined.set(contextBytes, sharedArr.length);

  const hash = await window.crypto.subtle.digest('SHA-256', combined);
  return window.crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

function xorFallbackTransform(input: Uint8Array, secret: string): Uint8Array {
  const keyBytes = new TextEncoder().encode(secret);
  const out = new Uint8Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    out[i] = input[i] ^ keyBytes[i % keyBytes.length];
  }
  return out;
}

export async function encryptPairedSessionBundle(
  bundle: PairedSessionBundle,
  code: string,
  requestId: string,
  receiverPublicKeyJwk: JsonWebKey | null,
): Promise<EncryptedPairingEnvelope> {
  const plainBytes = new TextEncoder().encode(JSON.stringify(bundle));

  if (hasWebCryptoSubtle() && receiverPublicKeyJwk) {
    const receiverPubKey = await window.crypto.subtle.importKey(
      'jwk',
      receiverPublicKeyJwk,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    );

    const senderPair = await window.crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits'],
    );

    const senderPublicKeyJwk = await window.crypto.subtle.exportKey('jwk', senderPair.publicKey);
    const sharedBits = await window.crypto.subtle.deriveBits(
      { name: 'ECDH', public: receiverPubKey },
      senderPair.privateKey,
      256,
    );

    const aesKey = await deriveAesKeyFromSharedBits(sharedBits, code, requestId);
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      aesKey,
      plainBytes,
    );

    return {
      mode: 'ecdh-aes-gcm',
      senderPublicKeyJwk,
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    };
  }

  const transformed = xorFallbackTransform(plainBytes, `${code}:${requestId}:izle`);
  return {
    mode: 'fallback-xor',
    iv: 'fallback',
    ciphertext: bytesToBase64(transformed),
  };
}

export async function decryptPairedSessionBundle(
  envelope: EncryptedPairingEnvelope,
  code: string,
  requestId: string,
  receiverPrivateKey: CryptoKey | null,
): Promise<PairedSessionBundle | null> {
  try {
    if (
      envelope.mode === 'ecdh-aes-gcm' &&
      hasWebCryptoSubtle() &&
      receiverPrivateKey &&
      envelope.senderPublicKeyJwk
    ) {
      const senderPubKey = await window.crypto.subtle.importKey(
        'jwk',
        envelope.senderPublicKeyJwk,
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        [],
      );
      const sharedBits = await window.crypto.subtle.deriveBits(
        { name: 'ECDH', public: senderPubKey },
        receiverPrivateKey,
        256,
      );
      const aesKey = await deriveAesKeyFromSharedBits(sharedBits, code, requestId);
      const ivBytes = base64ToBytes(envelope.iv);
      const cipherBytes = base64ToBytes(envelope.ciphertext);
      const decrypted = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: ivBytes as BufferSource },
        aesKey,
        cipherBytes as BufferSource,
      );
      const decoded = JSON.parse(
        new TextDecoder().decode(new Uint8Array(decrypted)),
      ) as Partial<PairedSessionBundle>;
      if (!decoded.accessToken || !decoded.refreshToken || !decoded.email) return null;
      return {
        accessToken: decoded.accessToken,
        refreshToken: decoded.refreshToken,
        email: decoded.email,
      };
    }

    if (envelope.mode === 'fallback-xor') {
      const cipherBytes = base64ToBytes(envelope.ciphertext);
      const plainBytes = xorFallbackTransform(cipherBytes, `${code}:${requestId}:izle`);
      const decoded = JSON.parse(
        new TextDecoder().decode(plainBytes),
      ) as Partial<PairedSessionBundle>;
      if (!decoded.accessToken || !decoded.refreshToken || !decoded.email) return null;
      return {
        accessToken: decoded.accessToken,
        refreshToken: decoded.refreshToken,
        email: decoded.email,
      };
    }

    return null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------
// On-Device Non-Extractable AES-GCM Pairing Vault (IndexedDB + localStorage)
// ---------------------------------------------------------
function openVaultIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(VAULT_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(VAULT_STORE_NAME)) {
        db.createObjectStore(VAULT_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open error'));
  });
}

async function getOrCreateDeviceVaultKey(): Promise<CryptoKey | null> {
  if (!hasWebCryptoSubtle()) return null;

  try {
    const db = await openVaultIdb();
    const existing = await new Promise<CryptoKey | undefined>((resolve) => {
      const tx = db.transaction(VAULT_STORE_NAME, 'readonly');
      const getReq = tx.objectStore(VAULT_STORE_NAME).get(VAULT_KEY_ID);
      getReq.onsuccess = () => resolve(getReq.result as CryptoKey | undefined);
      getReq.onerror = () => resolve(undefined);
    });

    if (existing) {
      db.close();
      return existing;
    }

    const createdKey = await window.crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(VAULT_STORE_NAME, 'readwrite');
      tx.objectStore(VAULT_STORE_NAME).put(createdKey, VAULT_KEY_ID);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write error'));
    });

    db.close();
    return createdKey;
  } catch {
    return null;
  }
}

export async function savePairingVaultCredential(email: string, password: string): Promise<void> {
  if (typeof window === 'undefined') return;
  const normalizedEmail = email.trim().toLowerCase();
  const trimmedPassword = password.trim();
  if (!normalizedEmail || !trimmedPassword) return;

  const vaultKey = await getOrCreateDeviceVaultKey();
  if (!vaultKey) return;

  try {
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(
      JSON.stringify({ email: normalizedEmail, password: trimmedPassword }),
    );
    const encrypted = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      vaultKey,
      encoded,
    );
    const payload: StoredVaultPayload = {
      email: normalizedEmail,
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    };
    localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage / crypto errors silently.
  }
}

export async function loadPairingVaultPassword(email: string): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) return null;

  try {
    const raw = localStorage.getItem(VAULT_STORAGE_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as Partial<StoredVaultPayload> | null;
    if (!stored || stored.email !== normalizedEmail || !stored.iv || !stored.ciphertext) {
      return null;
    }

    const vaultKey = await getOrCreateDeviceVaultKey();
    if (!vaultKey) return null;

    const ivBytes = base64ToBytes(stored.iv);
    const cipherBytes = base64ToBytes(stored.ciphertext);
    const decrypted = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivBytes as BufferSource },
      vaultKey,
      cipherBytes as BufferSource,
    );
    const parsed = JSON.parse(new TextDecoder().decode(new Uint8Array(decrypted))) as {
      email?: string;
      password?: string;
    };
    if (parsed.email === normalizedEmail && parsed.password) {
      return parsed.password;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearPairingVault(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(VAULT_STORAGE_KEY);
  } catch {
    // Ignore errors.
  }
}
