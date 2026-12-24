// Which payments or invoices a supplier receipt belongs to. Pure functions, all sums in whole fils so nothing is lost to rounding.
// The result is only a proposal: a person confirms, and receipt_save checks it again on the server.
export const fils = (n) => Math.round(Number(n || 0) * 1000)
export const kd = (f) => Math.round(f) / 1000
const days = (a, b) => (a && b ? Math.abs(Date.parse(a) - Date.parse(b)) / 864e5 : 9999)

// payments already recorded without a receipt whose total is exactly the receipt:
// one payment, everything entered on one day, or a run of neighbours (they are entered invoice after invoice)
export function matchRecorded(payments, amount, date) {
  const want = fils(amount), out = new Map()
  const add = (list) => { const ids = list.map((p) => p.id).sort(); out.set(ids.join(), { ids: list.map((p) => p.id), gap: Math.min(...list.map((p) => days(p.paid_at, date))), n: list.length }) }
  if (want <= 0) return []
  const byDay = {}
  for (const p of payments) { (byDay[p.paid_at] ||= []).push(p); if (fils(p.amount) === want) add([p]) }
  for (const list of Object.values(byDay)) if (list.length > 1 && list.reduce((s, p) => s + fils(p.amount), 0) === want) add(list)
  for (let i = 0; i < payments.length; i++) {
    let sum = 0
    for (let j = i; j < payments.length && sum < want; j++) { sum += fils(payments[j].amount); if (sum === want && j > i) add(payments.slice(i, j + 1)) }
  }
  return [...out.values()].sort((a, b) => a.gap - b.gap || a.n - b.n).slice(0, 4)
}

// open invoices, oldest first, until the money ends -> { parts: { invoiceId: fils }, rest }
export function oldestFirst(open, amount) {
  let rest = Math.max(0, fils(amount)); const parts = {}
  for (const v of open) { if (!rest) break; const x = Math.min(rest, fils(v.left)); if (x > 0) { parts[v.id] = x; rest -= x } }
  return { parts, rest }
}

// a set of whole invoices that adds up to the receipt exactly. Given only when there is one such set: two would be a guess.
export function exactSet(open, amount, limit = 200000) {
  const want = fils(amount), list = open.map((v) => ({ id: v.id, f: fils(v.left) })).filter((v) => v.f > 0 && v.f <= want)
  const tail = Array(list.length + 1).fill(0)
  for (let i = list.length - 1; i >= 0; i--) tail[i] = tail[i + 1] + list[i].f
  const found = []; let steps = 0
  const go = (i, left, picked) => {
    if (found.length > 1 || ++steps > limit) return
    if (left === 0) { found.push(picked); return }
    if (i === list.length || tail[i] < left) return
    if (list[i].f <= left) go(i + 1, left - list[i].f, [...picked, list[i].id])
    go(i + 1, left, picked)
  }
  if (want > 0) go(0, want, [])
  return steps <= limit && found.length === 1 ? found[0] : null
}

export function propose({ amount, date, payments = [], open = [] }) {
  const recorded = matchRecorded(payments, amount, date)
  const old = oldestFirst(open, amount), exact = exactSet(open, amount)
  const oldIsWhole = old.rest === 0 && open.every((v) => !old.parts[v.id] || old.parts[v.id] === fils(v.left))
  return { recorded, oldest: old, exact: exact && !oldIsWhole ? exact : null, start: recorded.length === 1 ? 'recorded' : recorded.length > 1 ? 'choose' : 'oldest' }
}

export async function fileHash(file, part = '') {
  const h = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('') + (part ? ':' + part : '')
}
