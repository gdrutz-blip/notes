// Keeps the app working offline. Bump V (and ?v= in index.html) whenever files change.
const V = 'notes-v3';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css?v=3',
  'js/app.js?v=3',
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

// Own files: get the newest copy from the network first, so an update never
// mixes old and new files. If the network is slow (3 s) or offline, use the
// saved copy. Google sign-in and Drive are never cached.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    caches.open(V).then(async (cache) => {
      const isPage = e.request.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('index.html');
      const saved = () => cache.match(e.request, { ignoreSearch: isPage });
      const net = fetch(e.request, { cache: 'no-cache' }).then((res) => {
        if (res && res.ok) cache.put(e.request, res.clone());
        return res;
      });
      net.catch(() => {});
      const slow = new Promise((resolve) => setTimeout(resolve, 3000)).then(saved);
      try {
        const first = await Promise.race([net, slow]);
        if (first) return first;
        return await net;
      } catch (err) {
        return (await saved()) || Response.error();
      }
    })
  );
});
