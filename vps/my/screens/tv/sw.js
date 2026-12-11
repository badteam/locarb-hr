/* LoCarb screens: keeps the screen page working with no internet.
   Page + scripts: network first, saved copy if offline. Logo + fonts: saved copy first.
   Images/videos are saved by the page itself (cache "lc-screens-media-v1"). */
var SHELL = 'lc-screens-shell-v6';
var CORE = ['./', '../engine.js?v=6', '../player.js?v=4', '../menu.json', 'https://locarbkw.com/images/lor.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(SHELL).then(function (c) { return c.addAll(CORE); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('lc-screens-shell-') === 0 && k !== SHELL; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function timeout(ms, p) { return new Promise(function (ok, bad) { var t = setTimeout(function () { bad(new Error('timeout')); }, ms); p.then(function (r) { clearTimeout(t); ok(r); }, function (e) { clearTimeout(t); bad(e); }); }); }

self.addEventListener('fetch', function (e) {
  var req = e.request, u = new URL(req.url);
  if (req.method !== 'GET') return;
  var isPage = req.mode === 'navigate' || (u.origin === location.origin && u.pathname.indexOf('/my/screens/') === 0 && /\.(js|json|html)$|\/$/.test(u.pathname));
  if (isPage) {
    e.respondWith(timeout(6000, fetch(req)).then(function (r) {
      if (r && r.ok) { var cp = r.clone(); caches.open(SHELL).then(function (c) { c.put(req.mode === 'navigate' ? './' : req, cp); }); }
      return r;
    }).catch(function () {
      return caches.open(SHELL).then(function (c) { return c.match(req.mode === 'navigate' ? './' : req, { ignoreSearch: req.mode === 'navigate' }); })
        .then(function (r) { return r || new Response('', { status: 504 }); });
    }));
    return;
  }
  if (/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname) || u.pathname === '/images/lor.png') {
    e.respondWith(caches.open(SHELL).then(function (c) {
      return c.match(req).then(function (hit) {
        return hit || fetch(req).then(function (r) { if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()); return r; });
      });
    }));
  }
});
