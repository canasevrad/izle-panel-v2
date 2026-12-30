const IDB_DB_NAME = 'izle_panel_vault_db_v1';
const IDB_STORE_NAME = 'kv';
const GZIP_TAG_PREFIX = 'izlegz1:';

let openDbPromise: Promise<IDBDatabase | null> | null = null;

function openVaultIdb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (openDbPromise) return openDbPromise;

  openDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          db.createObjectStore(IDB_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        openDbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        openDbPromise = null;
        resolve(null);
      };
    } catch {
      openDbPromise = null;
      resolve(null);
    }
  });

  return openDbPromise;
}

export async function idbGetJson<T>(key: string): Promise<T | null> {
  const db = await openVaultIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const store = tx.objectStore(IDB_STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        resolve((req.result as T | undefined) ?? null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbSetJson<T>(key: string, value: T): Promise<boolean> {
  const db = await openVaultIdb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IDB_STORE_NAME);
      store.put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64.trim());
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function compressVaultTextToGzipTag(plainText: string): Promise<string> {
  if (!plainText || plainText.length < 1024 || typeof CompressionStream === 'undefined') {
    return plainText;
  }
  try {
    const inputBytes = new TextEncoder().encode(plainText);
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    void writer.write(inputBytes);
    void writer.close();

    const compressedBuf = await new Response(cs.readable).arrayBuffer();
    const compressedBytes = new Uint8Array(compressedBuf);
    const tagged = `${GZIP_TAG_PREFIX}${uint8ToBase64(compressedBytes)}`;
    return tagged.length < plainText.length ? tagged : plainText;
  } catch {
    return plainText;
  }
}

export async function decompressVaultTextIfGzipTag(rawText: string): Promise<string> {
  const trimmed = (rawText || '').trim();
  if (!trimmed.startsWith(GZIP_TAG_PREFIX)) {
    return trimmed;
  }
  if (typeof DecompressionStream === 'undefined') {
    return '';
  }
  try {
    const compressedBytes = base64ToUint8(trimmed.slice(GZIP_TAG_PREFIX.length));
    const ds = new DecompressionStream('gzip');
    const writer = ds.writable.getWriter();
    void writer.write(compressedBytes);
    void writer.close();

    const decompressedBuf = await new Response(ds.readable).arrayBuffer();
    return new TextDecoder().decode(decompressedBuf);
  } catch {
    return '';
  }
}
