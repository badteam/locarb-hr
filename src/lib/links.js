// Where a notification link really goes (28 Dec 2026: tapping a portal alert showed owners "not in your permissions").
// Alerts are shared by two sites: HR pages are inside this app ("/leaves"), portal pages live on locarbkw.com
// ("/my/refunds/" or "https://locarbkw.com/my/pastry/"). The router only knows its own pages, so portal links must leave the app.
// public/sw.js has the same rule for a tap on the phone's own notification: change both together.
export const PORTAL = 'https://locarbkw.com'
// alerts written with an address that never had a page
const MOVED = { '/inventory/alerts': '/inventory/movements' }

// → { url } leave the app · { path } a page in this app · null not a link we open
export function resolveLink(link) {
  let s = String(link || '').trim()
  // an address the old service worker glued onto this app: "//https://locarbkw.com/my/pastry/"
  s = s.replace(/^\/+(?=https?:\/)/i, '').replace(/^(https?):\/+/i, '$1://')
  if (/^https?:/i.test(s)) {
    let u
    try { u = new URL(s) } catch { return null }
    if (u.origin !== PORTAL) return null // only our own portal, never an outside site
    return { url: u.href }
  }
  if (!s.startsWith('/') || s.startsWith('//') || s.includes('\\')) return null
  if (/^\/my(\/|$)/.test(s)) return { url: PORTAL + s }
  const cut = s.search(/[?#]/)
  const path = cut < 0 ? s : s.slice(0, cut)
  return { path: MOVED[path.replace(/\/+$/, '')] || s }
}

export function openLink(link, navigate) {
  const to = resolveLink(link)
  if (to?.url) window.location.assign(to.url)
  else if (to) navigate(to.path)
}
