import type { SaveFilePickerHandle } from './download'

const DB_NAME = 'meriz-file-handles'
const STORE_NAME = 'handles'
const DB_VERSION = 1

const memoryCache = new Map<string, SaveFilePickerHandle>()

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME)
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

/** Récupère le dernier handle de fichier associé à un document (mémoire puis IndexedDB). */
export async function getSavedFileHandle(key: string): Promise<SaveFilePickerHandle | null> {
  const cached = memoryCache.get(key)
  if (cached) return cached
  const db = await openDb()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).get(key)
      req.onsuccess = () => {
        const handle = (req.result as SaveFilePickerHandle | undefined) ?? null
        if (handle) memoryCache.set(key, handle)
        db.close()
        resolve(handle)
      }
      req.onerror = () => {
        db.close()
        resolve(null)
      }
    } catch {
      db.close()
      resolve(null)
    }
  })
}

/** Mémorise le handle de fichier en mémoire et dans IndexedDB pour survivre aux rechargements. */
export async function putSavedFileHandle(
  key: string,
  handle: SaveFilePickerHandle,
): Promise<void> {
  memoryCache.set(key, handle)
  const db = await openDb()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).put(handle, key)
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => {
        db.close()
        resolve()
      }
    } catch {
      db.close()
      resolve()
    }
  })
}

/** Supprime un handle devenu invalide. */
export async function deleteSavedFileHandle(key: string): Promise<void> {
  memoryCache.delete(key)
  const db = await openDb()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).delete(key)
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => {
        db.close()
        resolve()
      }
    } catch {
      db.close()
      resolve()
    }
  })
}
