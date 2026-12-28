// LoCarb HR service worker: shows phone notifications (Web Push) and opens the right page when one is tapped.
// It does not cache pages, so a new version of the site is always what opens.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

const PORTAL = 'https://locarbkw.com'
const BASE = new URL('./', self.location).pathname // "/locarb-hr/" on GitHub Pages

self.addEventListener('push', (event) => {
  let d = {}
  try { d = event.data ? event.data.json() : {} } catch { d = { title: 'LoCarb', body: event.data ? event.data.text() : '' } }
  const title = d.title || 'LoCarb'
  event.waitUntil(self.registration.showNotification(title, {
    body: d.body || '',
    icon: BASE + 'icon-192.png',
    badge: BASE + 'badge-96.png',
    tag: d.tag || undefined,
    dir: d.dir || 'auto',
    lang: d.lang || undefined,
    data: { link: d.link || '/', id: d.id || null },
    vibrate: [120, 60, 120],
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const link = (event.notification.data && event.notification.data.link) || '/'
  // portal pages live on locarbkw.com, not in this app (same rule as src/lib/links.js; change both together)
  const portal = link.startsWith(PORTAL + '/') ? link : /^\/my(\/|$)/.test(link) ? PORTAL + link : null
  const url = portal || new URL(BASE.replace(/\/$/, '') + (link.startsWith('/') ? link : '/' + link), self.location.origin).href
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of all) {
      if (c.url.startsWith(self.location.origin + BASE)) {
        await c.focus()
        // the open app goes there itself (iPhone often can't move an open page to another site from here)
        if (portal) { c.postMessage({ type: 'open', link }); return }
        try { await c.navigate(url) } catch { c.postMessage({ type: 'open', link }) }
        return
      }
    }
    await self.clients.openWindow(url)
  })())
})
