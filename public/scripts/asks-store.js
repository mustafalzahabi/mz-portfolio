// ============================================================================
// CONTACT REQUESTS THIS DEVICE RECEIVED — kept only in this browser's IndexedDB,
// where the service worker puts them as they arrive (sw.js, "push"), and app.js one
// that came as a link in an email.
// { id, key, name, email, company, note, want: ["phone"], to, at }
// ============================================================================

const DB = "mz-asks";
const STORE = "asks";

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const r = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(r?.result);
      t.onerror = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

/** Newest first. */
export async function listAsks() {
  try {
    return ((await run("readonly", (s) => s.getAll())) || []).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  } catch {
    return [];
  }
}

export async function removeAsk(id) {
  await run("readwrite", (s) => s.delete(id));
  const left = (await listAsks()).length;
  await (left ? navigator.setAppBadge?.(left) : navigator.clearAppBadge?.())?.catch(() => {});
}

/** One that came in an email (readAskHash in passes.js). */
export const addAsk = (ask) => run("readwrite", (s) => s.put(ask));
