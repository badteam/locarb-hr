// node tools/tests/eos.test.mjs · figures worked by hand from arts 51-53, 67, 73, and two published examples
import assert from 'node:assert/strict'
import { eos, service, serviceText } from '../../src/lib/eos.js'
let n = 0
const t = (name, f) => { f(); n++; console.log('ok  ' + name) }
const run = (o) => eos({ reason: 'termination', basic: 780, ...o })
const y = (years, o = {}) => run({ hire: '2010-01-01', last: `${2009 + years}-12-31`, ...o })

t('service: both days count', () => {
  assert.deepEqual(service('2022-01-01', '2024-12-31'), { years: 3, months: 0, days: 0, exact: 3 })
  assert.deepEqual([service('2022-01-01', '2024-12-30').years, service('2022-01-01', '2024-12-30').months, service('2022-01-01', '2024-12-30').days], [2, 11, 30])
  assert.equal(service('2024-02-29', '2025-02-27').years, 1); assert.equal(service('2024-01-31', '2024-02-28').months, 1); assert.equal(service('2024-01-31', '2024-02-27').days, 28)
  assert.equal(service('2024-05-02', '2024-05-01'), null); assert.equal(service('2024-02-30', '2025-01-01'), null)
  assert.equal(serviceText(service('2018-03-10', '2026-05-21')), '8 سنوات وشهرين و12 يوم')
})
t('published example: 780 a month, 7 years = 3,810; resigned = 2,540', () => {
  assert.equal(y(7).daily, 30); assert.equal(y(7).first, 2250); assert.equal(y(7).after, 1560); assert.equal(y(7).due, 3810)
  assert.equal(y(7, { reason: 'resignation' }).due, 2540)
})
t('published example: 1,000 a month, 8 years = 5,884.615; resigned after 4 = 1,153.846', () => {
  assert.equal(y(8, { basic: 1000 }).due, 5884.615); assert.equal(y(4, { basic: 1000, reason: 'resignation' }).due, 1153.846)
})
t('cap: 25 years of 1,000 stops at 18,000', () => { const r = y(25, { basic: 1000 }); assert.equal(r.due, 18000); assert.equal(r.capped, true); assert.equal(y(20, { basic: 1000 }).due, 17884.615) })
t('resignation steps on the exact day', () => {
  const at = (last) => run({ hire: '2020-07-01', last, reason: 'resignation' }).share.join('/')
  assert.deepEqual([at('2023-06-29'), at('2023-06-30'), at('2025-06-29'), at('2025-06-30'), at('2030-06-29'), at('2030-06-30')], ['0/1', '1/2', '1/2', '2/3', '2/3', '1/1'])
})
t('company ending the contract pays in full even in year one', () => { assert.equal(y(1).due, 450); assert.equal(run({ hire: '2025-01-01', last: '2025-07-02' }).due, fil(183 / 365 * 450)) })
function fil(x) { return Math.round(x * 1000) / 1000 }
t('part of a year in proportion, leap year included', () => { assert.equal(run({ hire: '2024-01-01', last: '2024-02-29' }).due, fil(60 / 366 * 450)) })
t('who ends it', () => {
  for (const reason of ['termination', 'contract_end', 'resignation_full', 'medical']) assert.equal(y(2, { reason }).due, 900, reason)
  assert.equal(y(12, { reason: 'dismissal_none' }).due, 0); assert.ok(y(12, { reason: 'dismissal_none' }).full > 0)
})
t('wage: basic with regular allowances, one can be left out', () => {
  const allowances = [{ name: 'a', amount: 52 }, { name: 'b', amount: '26.000' }]
  assert.equal(y(1, { basic: 182, allowances }).wage, 260); assert.equal(y(1, { basic: 182, allowances }).due, 150)
  assert.equal(y(1, { basic: 182, allowances: [allowances[0], { ...allowances[1], out: true }] }).wage, 234)
})
t('two rest days a week: 22', () => { assert.equal(y(1, { basic: 220, restDays: 2 }).due, 150) })
t('unused leave: days by a day of pay, never minus', () => { assert.equal(y(1, { leaveDays: 12.5 }).leave, 375); assert.equal(y(1, { leaveDays: -4 }).leave, 0); assert.equal(y(1, { reason: 'dismissal_none', leaveDays: 10 }).leave, 300) })
t('says what is missing instead of guessing', () => {
  assert.deepEqual(eos({}).missing, ['hire', 'last', 'reason', 'wage']); assert.deepEqual(run({ hire: null, last: '2025-01-01' }).missing, ['hire']); assert.deepEqual(run({ hire: '2025-01-02', last: '2025-01-01' }).missing, ['order'])
})
console.log(n + ' passed')
