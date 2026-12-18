// IndexedDB storage. Everything lives on the device first; Firebase holds a copy.
// Stores: records (every item, note, section, contact, image, setting),
// meta (sync bookkeeping), blobs (image files).

const DB_NAME = 'notes-app';
const DB_VERSION = 1;
let dbp = null;

function req(r) {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export function openDB() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then((v) => (out = v));
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

export async function allRecords() {
  return tx('records', 'readonly', (s) => req(s.getAll()));
}

export async function putRecords(recs) {
  if (!recs.length) return;
  return tx('records', 'readwrite', (s) => {
    for (const r of recs) s.put(r);
  });
}

export async function getMeta(key, fallback = null) {
  const v = await tx('meta', 'readonly', (s) => req(s.get(key)));
  return v === undefined ? fallback : v;
}

export async function setMeta(key, value) {
  return tx('meta', 'readwrite', (s) => {
    s.put(value, key);
  });
}

export async function getBlob(id) {
  return tx('blobs', 'readonly', (s) => req(s.get(id)));
}

export async function putBlob(id, blob) {
  return tx('blobs', 'readwrite', (s) => {
    s.put(blob, id);
  });
}

export async function deleteBlob(id) {
  return tx('blobs', 'readwrite', (s) => {
    s.delete(id);
  });
}

export async function eraseAll() {
  const db = await openDB();
  db.close();
  dbp = null;
  await new Promise((res, rej) => {
    const r = indexedDB.deleteDatabase(DB_NAME);
    r.onsuccess = () => res();
    r.onerror = () => rej(r.error);
    r.onblocked = () => res();
  });
}
