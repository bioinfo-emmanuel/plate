// Keeps PLATE working offline. Bump VERSION whenever any file changes so devices fetch the update.
const VERSION = 'plate-v1.0.0';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'logic.js', 'store.js', 'vault.js', 'seed.json', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'fonts/inter.woff2', 'fonts/archivo.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});
