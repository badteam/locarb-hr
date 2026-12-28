// node --test tools/tests/*.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolveLink } from '../../src/lib/links.js'

const cases = [
  // portal pages leave the app
  ['https://locarbkw.com/my/pastry/', { url: 'https://locarbkw.com/my/pastry/' }],
  ['https://locarbkw.com/my/meals/chef/#/review', { url: 'https://locarbkw.com/my/meals/chef/#/review' }],
  ['/my/refunds/', { url: 'https://locarbkw.com/my/refunds/' }],
  ['/my/m/#moves', { url: 'https://locarbkw.com/my/m/#moves' }],
  // the address the old service worker opened (Abdullah Al-Failakawi, 28 Dec 5:17)
  ['//https://locarbkw.com/my/pastry/', { url: 'https://locarbkw.com/my/pastry/' }],
  ['/https:/locarbkw.com/my/pastry/', { url: 'https://locarbkw.com/my/pastry/' }],
  // pages of this app stay in it, also the ones that start with "my-"
  ['/my-documents', { path: '/my-documents' }],
  ['/my-schedule', { path: '/my-schedule' }],
  ['/documents?tab=review', { path: '/documents?tab=review' }],
  ['/legal/abc', { path: '/legal/abc' }],
  ['/inventory/alerts', { path: '/inventory/movements' }],
  // nothing else is ever opened
  ['https://example.com/my/', null], ['https://locarbkw.com.evil.com/my/', null], ['http://locarbkw.com/my/', null],
  ['//evil.com', null], ['javascript:alert(1)', null], ['/\\evil.com', null], [null, null], ['', null],
]
test('notification links', () => { for (const [a, b] of cases) assert.deepEqual(resolveLink(a), b, String(a)) })

// the service worker cannot import, so it carries its own copy of the rule
test('service worker opens the same place', async () => {
  const src = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8')
  const run = async (link, open) => {
    const on = {}, out = {}
    const client = { url: 'https://badteam.github.io/locarb-hr/', focus: async () => {}, navigate: async (u) => { out.nav = u }, postMessage: (m) => { out.msg = m } }
    const self = { location: new URL('https://badteam.github.io/locarb-hr/sw.js'), addEventListener: (k, f) => { on[k] = f }, skipWaiting() {},
      clients: { claim() {}, matchAll: async () => (open ? [client] : []), openWindow: async (u) => { out.win = u } } }
    new Function('self', src)(self)
    let p
    on.notificationclick({ notification: { close() {}, data: { link } }, waitUntil: (x) => { p = x } })
    await p
    return out
  }
  assert.deepEqual(await run('https://locarbkw.com/my/pastry/', false), { win: 'https://locarbkw.com/my/pastry/' })
  assert.deepEqual(await run('/my/refunds/', false), { win: 'https://locarbkw.com/my/refunds/' })
  assert.deepEqual(await run('/my/refunds/', true), { msg: { type: 'open', link: '/my/refunds/' } })
  assert.deepEqual(await run('/leaves', false), { win: 'https://badteam.github.io/locarb-hr/leaves' })
  assert.deepEqual(await run('/my-documents', true), { nav: 'https://badteam.github.io/locarb-hr/my-documents' })
})
