// Heads the user chose to keep. They stay in this browser, on this device.
const open = () => new Promise((ok, bad) => {
  const r = indexedDB.open('3d-me', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('list', { keyPath: 'id' }); r.result.createObjectStore('heads'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error);
});
async function run(mode, work) {
  const db = await open();
  try {
    return await new Promise((ok, bad) => {
      const t = db.transaction(['list', 'heads'], mode), q = work(t.objectStore('list'), t.objectStore('heads'));
      t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => bad(t.error);
    });
  } finally { db.close(); }
}
export const listHeads = async () => (await run('readonly', (l) => l.getAll())).sort((a, b) => b.time - a.time);
export const loadHead = (id) => run('readonly', (_, h) => h.get(id));
export const keepHead = (info, head) => run('readwrite', (l, h) => { l.put(info); h.put(head, info.id); });
export const renameHead = (info) => run('readwrite', (l) => { l.put(info); });
export const dropHead = (id) => run('readwrite', (l, h) => { l.delete(id); h.delete(id); });
export const dropAll = () => run('readwrite', (l, h) => { l.clear(); h.clear(); });
