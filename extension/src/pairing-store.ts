// The extension's pairing (ADR 0012): the pairing ID and S as a non-extractable HKDF CryptoKey in
// the extension's IndexedDB. No `storage` permission, no other data: never a vault entry, never a
// password, never a website.

const DATABASE = 'kryptris';
const STORE = 'pairing';
const KEY = 'current';

export interface StoredPairing {
  pairingId: string;
  secret: CryptoKey;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('indexeddb'));
  });
}

async function transact<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest,
): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = run(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result as T);
      transaction.onerror = () => reject(transaction.error ?? new Error('indexeddb'));
      transaction.onabort = () => reject(transaction.error ?? new Error('indexeddb'));
    });
  } finally {
    database.close();
  }
}

/** The stored pairing, or null. Anything that does not look like one counts as none. */
export async function loadPairing(): Promise<StoredPairing | null> {
  const value = await transact<unknown>('readonly', (store) => store.get(KEY));
  if (typeof value !== 'object' || value === null) return null;
  const { pairingId, secret } = value as Partial<StoredPairing>;
  if (typeof pairingId !== 'string' || !(secret instanceof CryptoKey)) return null;
  if (secret.extractable) return null;
  return { pairingId, secret };
}

/** Replaces the stored pairing; called only after Kryptris' app-confirm was verified. */
export async function savePairing(pairing: StoredPairing): Promise<void> {
  await transact('readwrite', (store) =>
    store.put({ pairingId: pairing.pairingId, secret: pairing.secret }, KEY),
  );
}
