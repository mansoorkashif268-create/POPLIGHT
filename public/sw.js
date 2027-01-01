// Keeps the last version that loaded, so the app opens without internet.
const CACHE = 'poplight-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('message', (e) => {
  if (!Array.isArray(e.data)) return;
  // Files the page loaded before this worker took over.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(e.data)));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(e.request, { ignoreVary: true });
    // Built files have a unique name for each version, so a saved copy is always right.
    if (saved && url.pathname.includes('/assets/')) return saved;
    try {
      const fresh = await fetch(e.request);
      if (fresh.ok) await cache.put(e.request, fresh.clone());
      return fresh;
    } catch (err) {
      if (saved) return saved;
      throw err;
    }
  })());
});
