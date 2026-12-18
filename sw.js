// Keeps the app working offline. Bump V whenever files change.
const V = 'notes-v1';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css?v=1',
  'js/app.js?v=1',
  'js/util.js', 'js/db.js', 'js/store.js', 'js/model.js', 'js/search.js', 'js/sync.js',
  'js/exporter.js', 'js/sample.js',
  'js/ui/state.js', 'js/ui/menu.js', 'js/ui/text.js', 'js/ui/actions.js', 'js/ui/lists.js',
  'js/ui/detail.js', 'js/ui/screens.js', 'js/ui/drag.js',
  'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

// Own files: answer from the cache at once, then refresh the cache in the background.
// Google sign-in and Drive are never cached.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    caches.open(V).then(async (cache) => {
      const hit = await cache.match(e.request, { ignoreSearch: url.pathname.endsWith('/') || url.pathname.endsWith('index.html') });
      const net = fetch(e.request)
        .then((res) => {
          if (res && res.ok) cache.put(e.request, res.clone());
          return res;
        })
        .catch(() => hit);
      return hit || net;
    })
  );
});
