// Where progress is kept: IndexedDB, behind the few calls the app needs. Cards are one record each under the
// item's name, so an answer writes a record or two, never the whole deck.

export type Put = { store: StoreName; key: string; value: unknown }
export type StoreName = 'cards' | 'kv'

export type Store = {
  /** Everything in a store, by key. */
  all<T>(store: StoreName): Promise<Map<string, T>>
  /** All of these, or none. A value of undefined removes its key. */
  write(puts: Put[]): Promise<void>
  /** Empties a store. */
  clear(store: StoreName): Promise<void>
  /** False when nothing outlasts the page: private browsing in some browsers. */
  lasting: boolean
}

const NAME = 'jlpt-prep'

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((ok, fail) => { req.onsuccess = () => ok(req.result); req.onerror = () => fail(req.error) })
}

export async function openStore(name = NAME): Promise<Store> {
  let db: IDBDatabase
  try {
    const req = indexedDB.open(name, 1)
    req.onupgradeneeded = () => { for (const s of ['cards', 'kv']) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s) }
    db = await done(req)
  } catch {
    return memoryStore()
  }
  const finish = (tx: IDBTransaction) => new Promise<void>((ok, fail) => {
    tx.oncomplete = () => ok()
    tx.onerror = tx.onabort = () => fail(tx.error)
  })
  return {
    lasting: true,
    async all<T>(store: StoreName) {
      const s = db.transaction(store).objectStore(store)
      const [keys, values] = await Promise.all([done(s.getAllKeys()), done(s.getAll())])
      return new Map(keys.map((k, i) => [String(k), values[i] as T]))
    },
    write(puts) {
      if (!puts.length) return Promise.resolve()
      const tx = db.transaction([...new Set(puts.map(p => p.store))], 'readwrite')
      for (const p of puts) p.value === undefined ? tx.objectStore(p.store).delete(p.key) : tx.objectStore(p.store).put(p.value, p.key)
      return finish(tx)
    },
    clear(store) {
      const tx = db.transaction(store, 'readwrite')
      tx.objectStore(store).clear()
      return finish(tx)
    },
  }
}

/** Kept in memory only: for tests, and for a browser that refuses IndexedDB. */
export function memoryStore(): Store {
  const stores: Record<StoreName, Map<string, unknown>> = { cards: new Map(), kv: new Map() }
  return {
    lasting: false,
    all: async <T>(store: StoreName) => new Map(structuredClone([...stores[store]]) as [string, T][]),
    write: async puts => { for (const p of puts) p.value === undefined ? stores[p.store].delete(p.key) : stores[p.store].set(p.key, structuredClone(p.value)) },
    clear: async store => stores[store].clear(),
  }
}
