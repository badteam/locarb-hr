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
  var origin = self.location.origin, url;
  // 21 Dec 2026 (Badr: tapping did nothing): portal pages (/my/... or https://locarbkw.com/my/...) open as they are; HR pages go through /my/?go= (signed in)
  if (link.indexOf(origin + '/') === 0) url = link;
  else if (link.indexOf('/my/') === 0) url = origin + link;
  else url = origin + '/my/' + (link && link !== '/' && link.charAt(0) === '/' ? '?go=' + encodeURIComponent(link) : '');
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i], path = '';
      try { path = new URL(c.url).pathname; } catch (x) {}
      if (c.url.indexOf(origin + '/my/') !== 0 || path.indexOf('/my/inbox') === 0) continue;
      // an open portal page: iPhone often has no client.navigate, so the home page is told to go there itself
      if (path === '/my/' || path === '/my/index.html') {
        c.postMessage({ type: 'open', url: url });
        return c.focus().catch(function () {});
      }
      if (typeof c.navigate === 'function') {
        return c.navigate(url).then(function (w) { return (w || c).focus(); }).catch(function () { return self.clients.openWindow(url); });
      }
    }
    return self.clients.openWindow(url);
  }));
});
