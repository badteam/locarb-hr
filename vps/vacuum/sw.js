// LoCarb app service worker (8 Dec 2026). Network first, never caches pages, API calls or payments.
// It only keeps the app icons and an offline page, so a deploy is always live on the next open.
const V = 'lc-app-v1';
const KEEP = ['/vacuum/app/offline.html', '/vacuum/app/icon-192.png', '/vacuum/app/icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(KEEP)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || r.mode !== 'navigate') return; // everything else goes straight to the network
  e.respondWith(fetch(r).catch(() => caches.match('/vacuum/app/offline.html')));
});
