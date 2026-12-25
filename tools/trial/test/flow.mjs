// The real screens, clicked through over the trial database, outside a browser. Run: npm test
// (test/noeval.mjs checks the database alone with eval switched off, as a published page has it.)
import { JSDOM } from 'jsdom'
import { createServer } from 'vite'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const dom = new JSDOM('<!DOCTYPE html><html lang="ar" dir="rtl"><body><div id="root"></div></body></html>', { url: 'https://trial.test/', pretendToBeVisual: true })
const w = dom.window
for (const k of ['window', 'document', 'HTMLElement', 'HTMLAnchorElement', 'HTMLInputElement', 'HTMLSelectElement', 'Element', 'Node', 'Event', 'MouseEvent', 'location', 'history', 'sessionStorage', 'localStorage', 'MutationObserver', 'requestAnimationFrame', 'cancelAnimationFrame', 'getComputedStyle'])
  Object.defineProperty(globalThis, k, { value: w[k] ?? (k === 'window' ? w : undefined), configurable: true, writable: true })
Object.defineProperty(globalThis, 'navigator', { value: w.navigator, configurable: true })
w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }); w.scrollTo = () => {}
globalThis.IS_REACT_ACT_ENVIRONMENT = false
const urls = []; URL.createObjectURL = (b) => { urls.push(b); return `blob:t/${urls.length}` }; URL.revokeObjectURL = () => {}

globalThis.trialLog = (m, q) => /receipt|payslip/.test(m) || console.log('   db said:', m, '|', q.slice(0, 160))
const server = await createServer({ configFile: new URL('../vite.config.js', import.meta.url).pathname, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' })
const { start } = await server.ssrLoadModule('/src/engine.js')
const db = await start(undefined, {})
const { SAMPLES, mark } = await server.ssrLoadModule('/src/samples.js')
const Trial = (await server.ssrLoadModule('/src/app.jsx')).default
const { createRoot } = await import('react-dom/client'), React = await import('react')
createRoot(document.getElementById('root')).render(React.createElement(Trial))

const sleep = (n) => new Promise((r) => setTimeout(r, n))
const text = (el = document.body) => el.textContent.replace(/\s+/g, ' ')
const until = async (f, what) => { for (let i = 0; i < 150; i++) { const v = f(); if (v) return v; await sleep(20) } throw new Error(`waited for: ${what}\n--- page: ${text().slice(0, 1800)}`) }
const see = (t) => until(() => text().includes(t), t)
const all = (sel) => [...document.querySelectorAll(sel)]
const button = (t, exact) => until(() => all('button, a, .chip').find((b) => !b.disabled && (exact ? text(b).trim() === t : text(b).includes(t))), `button ${t}`)
const press = async (t, exact) => { (await button(t, exact)).dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await sleep(60) }
const type = async (sel, v) => { const e = await until(() => document.querySelector(sel), sel); Object.getOwnPropertyDescriptor(e.tagName === 'SELECT' ? w.HTMLSelectElement.prototype : w.HTMLInputElement.prototype, 'value').set.call(e, v); e.dispatchEvent(new w.Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); await sleep(60) }
const paper = {}
const give = async (id, sel = '.trial-main input[type=file]') => {
  if (!paper[id]) { paper[id] = new File([`sample ${id}`], `${id}.png`, { type: 'image/png' }); mark(paper[id], SAMPLES.find((s) => s.id === id)) }
  const box = await until(() => document.querySelector(sel), 'file box')
  Object.defineProperty(box, 'files', { value: [paper[id]], configurable: true }); box.dispatchEvent(new w.Event('change', { bubbles: true }))
}
const one = async (sql) => (await db.query(sql)).rows[0]
const shots = new URL('../shots/', import.meta.url); mkdirSync(shots, { recursive: true })
const shot = (name) => writeFileSync(new URL(`${name}.html`, shots), document.body.innerHTML.replace(/<script.*?<\/script>/g, ''))
const as = async (n) => { await type('.trial-bar select', `00000000-0000-4000-9000-0000000000${n}`); await sleep(200) }
let passed = 0
const part = process.argv[2] // receipts | payroll | nothing = both
const step = async (name, f) => { try { await f(); passed++; console.log('ok  ' + name) } catch (e) { console.error('FAIL ' + name + '\n' + (e.stack || e)); shot('fail'); process.exit(1) } }

if (part !== 'payroll') {
await step('200 on four invoices worth 300: oldest first, third left half open', async () => {
  await see('رفع ذكي'); await give('r200'); await see('فواتير مفتوحة'); await sleep(200); shot('receipt')
  await see('تتسكر'); await see('يبقى 50.000')
  await press('سجّل الدفعة وسكّر 2 فاتورة'); await see('تسكرت 2 فاتورة'); await see('فاتورة A-103 باقي عليها 50.000'); shot('receipt-done')
  assert.deepEqual((await db.query(`select invoice_no n, payment_status s, paid_amount::float p from purchase_invoices where invoice_no like 'A-%' order by 1`)).rows, [{ n: 'A-101', s: 'paid', p: 80 }, { n: 'A-102', s: 'paid', p: 70 }, { n: 'A-103', s: 'partial', p: 50 }, { n: 'A-104', s: 'unpaid', p: 0 }])
})
await step('the same receipt again is refused', async () => {
  await give('r200'); await see('الوصل هذا مرفوع من قبل'); assert.equal((await one('select count(*)::int n from supplier_receipts')).n, 1)
})
await step('a payment recorded before gets its receipt, nothing is paid twice', async () => {
  const before = (await one('select count(*)::int n from supplier_payments')).n
  await give('r45'); await press('اربط الوصل بالدفعات المسجلة'); await see('انربط الوصل بـ 1 دفعة')
  assert.equal((await one('select count(*)::int n from supplier_payments')).n, before); assert.ok((await one(`select receipt_path p from supplier_payments where amount = 45.5`)).p)
})
await step('a failed transfer cannot be saved', async () => { await give('r90'); await see('الوصل يقول إن الدفعة ما تمت') })
await step('unknown payee: the person chooses the supplier, and it is known next time', async () => {
  await give('r60'); const sel = await until(() => all('select').filter((s) => s.id === 'rs' && !s.value).at(-1), 'empty supplier'); await sleep(100)
  Object.getOwnPropertyDescriptor(w.HTMLSelectElement.prototype, 'value').set.call(sel, '00000000-0000-4000-8000-0000000000c3'); sel.dispatchEvent(new w.Event('change', { bubbles: true }))
  await press('سجّل الدفعة وسكّر 1 فاتورة'); await see('تسكرت 1 فاتورة')
  const { payee } = await server.ssrLoadModule('../../supabase/functions/read-file/match.ts'); const { createClient } = await server.ssrLoadModule('/src/shim.js')
  assert.equal((await payee(createClient(), { payee_name: 'SAMPLE GEN EST' })).by, 'before')
})
await step('work permit from smart upload goes to payroll only', async () => {
  await give('permit'); await see('المعاش في الإذن'); await press('احفظ معاش الإذن'); await see('انحفظ معاش إذن العمل: 150.000')
  assert.equal((await one(`select permit_salary::float v from employee_pay_info i join employees e on e.id = i.employee_id where e.name_en = 'Salem Sample'`)).v, 150)
  assert.equal((await one(`select basic_salary::float v from employee_salaries s join employees e on e.id = s.employee_id where e.name_en = 'Salem Sample'`)).v, 120)
})
await step('invoices and supplier pages; owner undoes a receipt and the invoices reopen', async () => {
  await press('فواتير الموردين', true); await see('A-104'); shot('invoices')
  await press('الموردين', true); await press('خضار النموذج'); await press('الدفعات', true); await see('الوصولات المرفوعة'); shot('supplier')
  await press('إلغاء الوصل', true); await type('input[aria-label="السبب"]', 'تجربة'); await sleep(50)
  const b = all('button.danger').find((x) => text(x).includes('إلغاء الوصل')); b.click(); await see('ملغي: تجربة')
  assert.equal((await one(`select count(*)::int n from purchase_invoices where invoice_no like 'A-%' and payment_status = 'unpaid'`)).n, 4)
})
await step('receipt from the supplier page', async () => {
  await press('وصل دفع', true); await give('r200', '.overlay input[type=file]'); await see('فواتير مفتوحة'); await see('تتسكر'); shot('receipt-sheet'); await press('سجّل الدفعة وسكّر 2 فاتورة'); await press('تمام', true)
})
}
if (part !== 'receipts') {
await step('payroll month: saved month, new month, record beside each name', async () => {
  await press('الرواتب', true); await see('تجهيز كشوف الشهر'); await see('✓')
  const box = (l) => text(all('.month-counts > div').find((d) => text(d).startsWith(l)))
  await press('مريم الخيال', true); await see('جهّز كشف الشهر أول'); assert.equal(box('غيابات'), 'غيابات—جهّز كشف الشهر أول'); assert.equal(box('أغلاط بصمة'), 'أغلاط بصمة31 منها انقبل تعديلها'); assert.equal(box('إنذارات'), 'إنذارات0')
  document.querySelector('.overlay .icon-btn').click(); await sleep(60)
  await press('تجهيز كشوف الشهر'); await see('تم تجهيز 8 كشف'); await sleep(200); shot('payroll')
  const r = await one(`select payroll_rows.data d from private.payroll_rows(current_date) join employees e on e.id = employee_id where e.name_en = 'Rashed Model'`)
  assert.equal(r.d.advance, 20); assert.equal(r.d.warnings, 1); assert.equal(r.d.advance_left, 70)
  await see('إنذار 1'); await see('نسيان بصمة 3'); await see('امتياز 1'); await see('بدون راتب')
})
await step('one person: raise, advance skip, permit upload, cash', async () => {
  await press('راشد النموذج', true); await see('السلف والمديونية'); await see('القسط 20.000'); shot('person')
  { const c = text(await until(() => document.querySelector('.month-counts'), 'counts')); const r = await one(`select absence_days d, absence_deduction::text x from payslips p join employees e on e.id = p.employee_id where e.name_en = 'Rashed Model' and p.status = 'draft'`)
    assert.ok(r.d > 0); assert.ok(c.includes(`غيابات${r.d}انخصم ${r.x}`), c); assert.ok(c.includes('تأخير0بدون خصم'), c); assert.ok(c.includes('أغلاط بصمة1'), c); assert.ok(c.includes('إنذارات1'), c); assert.ok(c.includes('امتيازات0'), c); await see(`انخصم منهم ${r.x} تلقائي`)
    await press('خصم لهالشهر'); await until(() => text(document.querySelector('.overlay')).includes(`انخصم منهم ${r.x} تلقائي`), 'warning in the form'); shot('deduct'); document.querySelector('.overlay .icon-btn').click(); await see('السلف والمديونية') }
  { const f = text(document.querySelector('[data-fixed]')); assert.ok(f.includes('زياده سنويه') && f.includes('10.000') && f.includes('210.000'), f) }
  await press('قسط هالشهر'); await press('بدون قسط هالشهر'); await see('موقوف هالشهر')
  await press('زيادة لهالشهر'); await see('10.000 زيادة ثابتة كل شهر'); await type('#aa', '15'); await press('حفظ', true); await sleep(300)
  const s = await one(`select p.extra_total::float x from payslips p join employees e on e.id = p.employee_id where e.name_en = 'Rashed Model' and p.status = 'draft'`); assert.equal(s.x, 15)
  const o = await one(`select count(*)::int n from employee_advances`); await press('سلفة جديدة'); await type('#va', '50'); await type('#vm', '40'); await see('القسط ينزل للحد لحاله'); shot('advance'); await press('حفظ', true); await sleep(300)
  assert.equal((await one('select count(*)::int n from employee_advances')).n, o.n + 1)
  await give('permit', '.overlay .sheet input[type=file]'); await see('الإذن مكتوب باسم سالم التجريبي'); shot('permit-wrong')
  document.querySelector('.overlay .icon-btn').click(); await sleep(100)
})
await step('reward: owner records, counts, salary stays, wrong one is cancelled', async () => {
  const net = async () => (await one(`select net_salary::text v from payslips p join employees e on e.id = p.employee_id where e.name_en = 'Mariam Fiction' and p.status = 'draft'`)).v
  const n = () => all('.month-counts > div').map((d) => text(d)).find((t) => t.startsWith('امتيازات'))
  await press('مريم الخيال', true); await see('امتياز جديد'); assert.equal(n(), 'امتيازات0'); const before = await net()
  await press('امتياز جديد', true); await see('والموظف ما يشوفه'); await type('#rwn', 'غطت شفت زميلتها'); shot('reward'); await press('سجّل الامتياز', true)
  await until(() => n() === 'امتيازات1', 'one reward'); await see('غطت شفت زميلتها'); assert.equal(await net(), before); shot('reward-done')
  await press('امتياز جديد', true); await type('#rwn', 'غطت شفت زميلتها'); await press('سجّل الامتياز', true); await see('هالامتياز مسجل من قبل'); await press('رجوع', true)
  await press('إلغاء الامتياز', true); await press('أكيد، الغه', true); await until(() => n() === 'امتيازات0', 'cancelled')
  await press('امتياز جديد', true); await type('#rwn', 'ترتيب المخزن'); await press('سجّل الامتياز', true); await until(() => n() === 'امتيازات1', 'again')
  document.querySelector('.overlay .icon-btn').click(); await sleep(80)
  await press('نورة المثال', true); await see('1 من «آخر تكريم»'); document.querySelector('.overlay .icon-btn').click(); await sleep(80)
  await as('02'); await press('الرواتب', true); await press('مريم الخيال', true); await see('ترتيب المخزن'); assert.ok(!all('button').some((b) => /امتياز جديد|إلغاء الامتياز/.test(text(b)))); assert.equal(n(), 'امتيازات1')
  await as('01'); await press('الرواتب', true); await see('إعادة حساب الكشوف')
})
await step('payslip in English, month on paper in both languages', async () => {
  await press('نورة المثال', true); await press('كشف الراتب', true); await see('طباعة / PDF'); await press('English', true); await see('Net salary'); shot('payslip-en'); await press('رجوع', true)
  await press('طباعة', true); await see('التوقيع'); shot('print-ar'); await press('English', true); await see('Signature'); await see('Noura Example'); shot('print-en'); await press('رجوع', true)
})
await step('approve asks inside the page, then the month is locked', async () => {
  await press('اعتماد وإرسال للموظفين'); await see('بعد الاعتماد يشوفها الموظفين'); await press('اعتمد وأرسل'); await see('تم اعتماد 8 كشف')
  await press('مريم الخيال', true); await see('معتمد ومقفول'); await see('ترتيب المخزن'); assert.ok(!all('button').some((b) => /امتياز جديد|إلغاء الامتياز/.test(text(b)))); document.querySelector('.overlay .icon-btn').click()
})
await step('stock keeper: no receipts, no payroll', async () => {
  await as('03'); await see('فواتير الموردين'); assert.ok(!text().includes('الرواتب')); assert.ok(!text().includes('أوراق جاهزة'))
  await press('فواتير الموردين', true); await see('استلام بضاعة'); assert.ok(!all('button').some((b) => text(b).trim() === 'وصل دفع'))
})
await step('an employee sees only their own approved payslip', async () => {
  await as('05'); await see('كشوف راتبي'); await see('نورة المثال'); assert.ok(!text().includes('راشد')); assert.ok(!all('nav a').some((a) => text(a) === 'الرواتب')); shot('employee')
})
}
console.log(`${passed} passed`); process.exit(0)
