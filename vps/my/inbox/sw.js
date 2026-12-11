// LoCarb inbox service worker v3: shows the push for a new customer message and opens that chat when tapped.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('push', function (e) {
  var d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: 'رسالة جديدة', body: e.data ? e.data.text() : '' }; }
  // v3 (Badr 14/11, speed): tell the open app to refresh now (list + that chat) instead of waiting for its next poll
  self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) { list.forEach(function (c) { c.postMessage({ refresh: d.tag || '' }); }); });
  e.waitUntil(self.registration.showNotification(d.title || 'رسالة جديدة', {
    body: d.body || '', tag: d.tag || 'locarb', renotify: true, icon: 'https://locarbkw.com/images/lor.png', badge: 'https://locarbkw.com/images/lor.png',
    data: { url: d.url || './', key: d.tag || '' }, dir: 'rtl', lang: 'ar'
  }));
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  var key = e.notification.data && e.notification.data.key;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) { var c = list[i]; if (c.url.indexOf(self.registration.scope) === 0 && 'focus' in c) { if (key) c.postMessage({ open: key }); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
