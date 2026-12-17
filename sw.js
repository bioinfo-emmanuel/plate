// Keeps PLATE working offline. Online: always fetch fresh files (and refresh the offline copy). Offline: use the copy.
// Raise VERSION whenever files change.
const VERSION = 'plate-v3.11.0';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'logic.js', 'genworker.js', 'store.js', 'vault.js', 'seed.json', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'fonts/inter.woff2', 'fonts/archivo.woff2', 'fonts/caladea-400.woff2', 'fonts/caladea-700.woff2', 'fonts/caladea-400i.woff2', 'fonts/metropolis-300.woff2', 'fonts/metropolis-400.woff2', 'fonts/metropolis-700.woff2', 'fonts/marcellus.woff2', 'img/seal.jpg', 'img/bagong-pilipinas.png', 'img/cas.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(fetch(req, { cache: 'no-cache' }).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true })));
});
