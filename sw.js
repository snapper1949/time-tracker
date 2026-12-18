// Offline support: try the network first so updates show right away,
// fall back to the cached copy when offline.
const CACHE = 'timetracker-v10';
const FILES = ['./', 'index.html', 'styles.css', 'config.js', 'store.js', 'sync.js', 'app.js', 'cloud-ui.js', 'dnd.js', 'manifest.webmanifest', 'icon.svg'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    // no-cache: always check with the server so a new version shows right away
    // (GitHub Pages otherwise lets browsers reuse files for up to 10 minutes).
    fetch(e.request, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
