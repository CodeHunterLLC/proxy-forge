// The visitor's own browser storage (IndexedDB). Nothing a visitor makes leaves their browser: card data from Scryfall (kept 24 h, Scryfall's minimum cache time) and scans (kept).
const DB = "proxy-forge", VERSION = 1;
export const DAY_MS = 24 * 3600 * 1000;
let opening = null;

function open() {
  if (opening) return opening;
  opening = new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of ["cards", "scans"]) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);                       // private windows may refuse: the app still works, it just fetches again
  });
  return opening;
}

async function tx(store, mode, fn) {
  const db = await open();
  if (!db) return undefined;
  return new Promise((resolve) => {
    const t = db.transaction(store, mode), s = t.objectStore(store);
    const req = fn(s);
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = t.onabort = () => resolve(undefined);
  });
}

export async function getCard(key, maxAge = DAY_MS) {
  const v = await tx("cards", "readonly", (s) => s.get(key));
  return v && Date.now() - v.at < maxAge ? v.card : null;
}
export const putCard = (key, card) => tx("cards", "readwrite", (s) => s.put({ at: Date.now(), card }, key));
export const getScan = (key) => tx("scans", "readonly", (s) => s.get(key));
export const putScan = (key, blob) => tx("scans", "readwrite", (s) => s.put(blob, key));
export async function clearAll() {
  await tx("cards", "readwrite", (s) => s.clear());
  await tx("scans", "readwrite", (s) => s.clear());
}

// Ask the browser not to evict the cache when space runs low (it may say no; that is fine).
export async function persist() {
  try { return navigator.storage && navigator.storage.persist ? await navigator.storage.persist() : false; } catch { return false; }
}
