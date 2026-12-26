// node --test tools/tests/*.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { matchRecorded, oldestFirst, exactSet, propose, fils } from '../../src/lib/receipts.js'
const inv = (...a) => a.map((left, i) => ({ id: 'i' + (i + 1), left }))
const pay = (...a) => a.map(([amount, paid_at], i) => ({ id: 'p' + (i + 1), amount, paid_at }))

test('200 on 120+60+70+50: oldest first, and the one exact set is offered', () => {
  const p = propose({ amount: 200, date: '2026-12-20', open: inv(120, 60, 70, 50) })
  assert.deepEqual(p.oldest, { parts: { i1: 120000, i2: 60000, i3: 20000 }, rest: 0 })
  assert.equal(p.exact, null) // 120+... no set makes 200
  assert.deepEqual(propose({ amount: 180, open: inv(120, 60, 70, 50) }).exact, null) // oldest first is already whole
  assert.deepEqual(propose({ amount: 170, open: inv(120, 60, 70, 50) }).exact, ['i1', 'i4'])
})
test('two sets add up: no guess', () => assert.equal(exactSet(inv(50, 50, 30), 50), null))
test('fils do not drift', () => { assert.equal(fils(0.1 + 0.2), 300); assert.deepEqual(exactSet(inv(0.1, 0.2, 5), 0.3), ['i1', 'i2']) })
test('more than is owed leaves a rest', () => assert.equal(oldestFirst(inv(10, 5), 20).rest, 5000))
test('less than the first invoice pays part of it', () => assert.deepEqual(oldestFirst(inv(10, 5), 4), { parts: { i1: 4000 }, rest: 0 }))
test('recorded: one, a day together, a run, nearest date first', () => {
  const list = pay([40, '2026-11-01'], [60, '2026-11-01'], [100, '2026-12-01'], [25, '2026-12-05'], [75, '2026-12-06'])
  const r = matchRecorded(list, 100, '2026-12-05')
  assert.deepEqual(r.map((x) => x.ids), [['p4', 'p5'], ['p3'], ['p1', 'p2']])
  assert.equal(propose({ amount: 100, date: '2026-12-05', payments: list }).start, 'choose')
  assert.equal(propose({ amount: 40, date: '2026-12-05', payments: list, open: inv(40) }).start, 'recorded')
})
test('nothing recorded, nothing open', () => { const p = propose({ amount: 9 }); assert.equal(p.start, 'oldest'); assert.equal(p.oldest.rest, 9000) })
test('60 open invoices stay fast', () => { const t = performance.now(); exactSet(inv(...Array.from({ length: 60 }, (_, i) => 10 + i * 0.137)), 333.333); assert.ok(performance.now() - t < 1500) })
