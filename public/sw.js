// Keeps the app usable offline. Photos are never stored here.
const CACHE = '3d-me-v10';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const keep = (r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then((k) => k.put(e.request, c)).catch(() => {}); } return r; };
  // Hashed files never change; everything else is refreshed whenever there is a connection.
  if (url.pathname.startsWith('/assets/')) e.respondWith(caches.match(e.request, { ignoreVary: true }).then((r) => r || fetch(e.request).then(keep)));
  else e.respondWith(fetch(e.request).then(keep).catch(() => caches.match(e.request, { ignoreVary: true }).then((r) => r || Response.error())));
});
self.addEventListener('message', (e) => e.waitUntil(caches.open(CACHE).then((c) => Promise.all(e.data.map(async (u) => { if (new URL(u).origin === location.origin && !(await c.match(u, { ignoreVary: true }))) await c.add(u).catch(() => {}); })))));
