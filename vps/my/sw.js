// LoCarb portal service worker (19 Dec 2026): phone notifications for staff who installed the portal.
// Same messages as the HR app (push-send). Tapping one opens the portal, which opens the right HR page already signed in.
// It does not cache pages, so a new version of the site is always what opens.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('push', function (e) {
  var d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: 'LoCarb', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'LoCarb', {
    body: d.body || '', tag: d.tag || undefined, dir: d.dir || 'auto', lang: d.lang || undefined,
    icon: 'https://locarbkw.com/images/lor.png', badge: 'https://locarbkw.com/images/lor.png',
    data: { link: d.link || '/', id: d.id || null }, vibrate: [120, 60, 120]
  }));
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var link = (e.notification.data && e.notification.data.link) || '/';
  var url = new URL('/my/' + (link && link !== '/' ? '?go=' + encodeURIComponent(link) : ''), self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.url.indexOf(self.location.origin + '/my/') === 0 && c.url.indexOf('/my/inbox') < 0 && 'focus' in c) {
        return c.focus().then(function (w) { return (w || c).navigate ? (w || c).navigate(url) : null; }).catch(function () { return self.clients.openWindow(url); });
      }
    }
    return self.clients.openWindow(url);
  }));
});
