// Persistence: small preferences in localStorage, translation history in IndexedDB
// (IndexedDB has room for the images; localStorage does not).

export const prefs = {
  get(key, fallback) { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch {} },
};

const DB_NAME = "quick-ai-translator";
const STORE = "history";

export const historyDb = {
  db: null,

  open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
      req.onsuccess = () => resolve((this.db = req.result));
      req.onerror = () => reject(req.error);
    });
  },

  // Runs fn(store) in a transaction and resolves with its request's result once committed.
  run(mode, fn) {
    return new Promise((resolve, reject) => {
      if (!this.db) return resolve(null);
      const tx = this.db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
    });
  },

  all() { return this.run("readonly", (s) => s.getAll()); },
  put(entry) { return this.run("readwrite", (s) => s.put(entry)); },
  remove(ids) { return this.run("readwrite", (s) => { ids.forEach((id) => s.delete(id)); }); },
};
