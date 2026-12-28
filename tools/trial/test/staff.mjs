// Photo with the punch and end of service: the database rules, then the real screens clicked through. Run: npm run test:staff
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
const jpeg = (n = 40000) => new Blob([new Uint8Array(n)], { type: 'image/jpeg' })
URL.createObjectURL = () => 'blob:t/' + Math.random(); URL.revokeObjectURL = () => {}
// a stand-in camera and canvas: jsdom has neither
let camera = 'ok', stopped = 0
Object.defineProperty(w.navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => { if (camera !== 'ok') throw Object.assign(new Error(camera), { name: camera }); return { getTracks: () => [{ stop() { stopped++ } }] } } } })
Object.defineProperty(w.HTMLMediaElement.prototype, 'srcObject', { configurable: true, get() { return this._s }, set(v) { this._s = v } })
w.HTMLMediaElement.prototype.play = async function () { this.dispatchEvent(new w.Event('playing', { bubbles: false })) }
Object.defineProperty(w.HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => (camera === 'ok' ? 640 : 0) }); Object.defineProperty(w.HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get: () => 640 })
let drawn = null
w.HTMLCanvasElement.prototype.getContext = () => ({ drawImage: (...a) => { drawn = a.slice(3) } })
w.HTMLCanvasElement.prototype.toBlob = function (cb) { cb(jpeg()) }
globalThis.Image = class { set src(_) { setTimeout(() => this.onload(), 1) } naturalWidth = 3000; naturalHeight = 4000 }

const server = await createServer({ configFile: new URL('../staff/vite.config.js', import.meta.url).pathname, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' })
const { start } = await server.ssrLoadModule('/start.js')
const db = await start(undefined, {}, async () => jpeg())
let passed = 0
const shots = new URL('../shots/', import.meta.url); mkdirSync(shots, { recursive: true })
const shot = (name) => writeFileSync(new URL(`staff-${name}.html`, shots), document.body.innerHTML)
const step = async (name, f) => { try { await f(); passed++; console.log('ok  ' + name) } catch (e) { console.error('FAIL ' + name + '\n' + (e.stack || e)); shot('fail'); process.exit(1) } }
const one = async (sql, p) => (await db.query(sql, p)).rows[0]

// ---- the rules in the database
const U = (n) => `00000000-0000-4000-9000-0000000000${n}`, E = (n) => `00000000-0000-4000-8000-0000000000${n}`
const as = (n, sql, p = []) => db.transaction(async (tx) => { await tx.query(`select set_config('test.uid', $1, true)`, [n ? U(n) : '']); await tx.exec(`set local role ${n ? 'authenticated' : 'anon'}`); return (await tx.query(sql, p)).rows })
const refuse = (p, re) => assert.rejects(p, (e) => (assert.match(e.message, re), true))
const add = (n, att, kind, path, how, reason) => as(n, 'select add_punch_selfie($1, $2, $3, $4, $5)', [att, kind, path, how, reason])
const put = (n, name) => as(n, `insert into storage.objects(bucket_id, name) values ('punch-selfies', $1)`, [name])

await step('who sees photos: own, own branch for its manager, all for the owner', async () => {
  const seen = async (n) => (await as(n, 'select distinct employee_id e from punch_selfies order by 1')).map((r) => r.e.slice(-2)).join()
  assert.deepEqual([await seen('01'), await seen('02'), await seen('04'), await seen('05'), await seen('09')], ['04,06,07,09', '04,06,07', '04', '', '09'])
  const files = async (n) => (await as(n, `select count(*)::int n from storage.objects where bucket_id = 'punch-selfies'`))[0].n
  assert.deepEqual([await files('01'), await files('02'), await files('04'), await files('05')], [4, 3, 2, 0])
  await refuse(as(null, 'select * from punch_selfies'), /permission denied/); await refuse(as(null, 'select add_punch_selfie(null, null)'), /permission denied/)
})
await step('nobody writes, swaps or deletes a photo line by hand, not even the owner', async () => {
  for (const n of ['01', '02', '04']) for (const q of [`insert into punch_selfies(attendance_id, employee_id, kind, how, reason) values ('${E('04')}', '${E('04')}', 'in', 'none', 'denied')`, `update punch_selfies set path = null`, `delete from punch_selfies`]) await refuse(as(n, q), /permission denied/)
  assert.equal((await as('04', `update storage.objects set name = name || 'x' where bucket_id = 'punch-selfies' returning 1`)).length, 0); assert.equal((await as('04', `delete from storage.objects where bucket_id = 'punch-selfies' returning 1`)).length, 0)
  await refuse(as('01', 'select selfies_expired()'), /permission denied/); await refuse(as('01', `select selfies_deleted('{a}')`), /permission denied/)
})
await step('a photo only for my own fresh phone punch, with a file that is really there', async () => {
  const mine = (await as('05', 'select * from check_in(29.3, 48, $1)', ['app']))[0]
  await refuse(add('04', mine.id, 'in', null, 'none', 'denied'), /no such punch/); await refuse(add('05', mine.id, 'out', null, 'none', 'denied'), /too late/)
  await refuse(add('05', mine.id, 'in', `${E('05')}/x.jpg`, 'live', null), /photo not found/); await refuse(add('05', mine.id, 'in', null, 'live', null), /photo not found/)
  await refuse(put('05', `${E('04')}/x.jpg`), /row-level security/)
  await add('05', mine.id, 'in', null, 'none', 'upload'); await put('05', `${E('05')}/late.jpg`); await add('05', mine.id, 'in', `${E('05')}/late.jpg`, 'live', null) // a gap may be filled…
  await put('05', `${E('05')}/other.jpg`); await add('05', mine.id, 'in', `${E('05')}/other.jpg`, 'live', null); await add('05', mine.id, 'in', null, 'none', 'denied') // …a photo stays
  assert.deepEqual(await one(`select how, path, reason from punch_selfies where attendance_id = $1`, [mine.id]), { how: 'live', path: `${E('05')}/late.jpg`, reason: null })
  await refuse(add('04', '00000000-0000-4000-8000-000000000104', 'in', null, 'none', 'denied'), /too late/)
  await db.query(`update attendance set method = 'manual' where id = $1`, [mine.id]); await refuse(add('05', mine.id, 'in', null, 'none', 'denied'), /no such punch/)
  await db.query('delete from attendance where id = $1', [mine.id]); assert.equal((await one('select count(*)::int n from punch_selfies where employee_id = $1', [E('05')])).n, 0)
})
await step('photos older than 45 days are deleted, the line stays; an error loses nothing', async () => {
  const { clean } = await server.ssrLoadModule('../../../supabase/functions/selfie-cleanup/clean.ts')
  await db.query(`update storage.objects set created_at = now() - interval '46 days' where name = $1`, [`${E('04')}/demo/in.jpg`])
  const removed = []; let broken = true
  const admin = { rpc: async (f, a) => { try { const r = await db.query(f === 'selfies_expired' ? 'select selfies_expired($1) n' : 'select selfies_deleted($1)', [Object.values(a)[0]]); return { data: r.rows.map((x) => x.n), error: null } } catch (e) { return { error: e } } },
    storage: { from: () => ({ remove: async (l) => { if (broken) return { error: { message: 'storage down' } }; removed.push(...l); await db.query(`delete from storage.objects where bucket_id = 'punch-selfies' and name = any($1)`, [l]); return { error: null } } }) } }
  assert.deepEqual(await clean(admin), { deleted: 0, error: 'storage down' }); assert.equal((await one(`select count(*)::int n from punch_selfies where path is null and how <> 'none'`)).n, 0)
  broken = false; assert.deepEqual(await clean(admin), { deleted: 1 }); assert.deepEqual(removed, [`${E('04')}/demo/in.jpg`])
  assert.deepEqual(await one(`select how, path from punch_selfies where employee_id = $1 and kind = 'in'`, [E('04')]), { how: 'live', path: null }); assert.deepEqual(await clean(admin), { deleted: 0 })
})

// ---- the screens
globalThis.trialLog = () => {}
const Trial = (await server.ssrLoadModule('/app.jsx')).default
const { createRoot } = await import('react-dom/client'), React = await import('react')
createRoot(document.getElementById('root')).render(React.createElement(Trial))
const sleep = (n) => new Promise((r) => setTimeout(r, n))
const text = (el = document.body) => el.textContent.replace(/\s+/g, ' ')
const until = async (f, what) => { for (let i = 0; i < 200; i++) { const v = await f(); if (v) return v; await sleep(20) } throw new Error(`waited for: ${what}\n--- page: ${text().slice(0, 1800)}`) }
const see = (t) => until(() => text().includes(t), t), gone = (t) => until(() => !text().includes(t), 'gone: ' + t)
const all = (sel) => [...document.querySelectorAll(sel)]
const shownEl = (b) => { for (let e = b; e; e = e.parentElement) if (e.style?.display === 'none') return false; return true }
const button = (t) => until(() => all('button, a, .chip, label.btn').find((b) => !b.disabled && shownEl(b) && text(b).includes(t)), `button ${t}`)
const press = async (t) => { (await button(t)).dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await sleep(60) }
const type = async (sel, v) => { const e = await until(() => document.querySelector(sel), sel); Object.getOwnPropertyDescriptor(e.tagName === 'SELECT' ? w.HTMLSelectElement.prototype : w.HTMLInputElement.prototype, 'value').set.call(e, v); e.dispatchEvent(new w.Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); await sleep(60) }
const who = async (n) => { await type('.trial-bar select', n); await sleep(250) }
const my = (kind) => one(`select s.how, s.reason, s.path from punch_selfies s join attendance a on a.id = s.attendance_id where a.employee_id = $1 and s.kind = $2 order by a.check_in_at desc limit 1`, [E('05'), kind])

await step('check in with a photo: one tap opens the camera, one tap takes it and punches', async () => {
  await see('تسجيل حضور'); await press('تسجيل حضور'); await see('صورة مع البصمة'); shot('camera')
  assert.equal((await one(`select count(*)::int n from attendance where employee_id = $1`, [E('05')])).n, 0, 'nothing is punched before the photo')
  await press('صوّر وسجّل حضور'); await see('تسجيل انصراف'); await gone('صورة مع البصمة')
  const s = await until(() => my('in'), 'photo line'); assert.equal(s.how, 'live'); assert.match(s.path, new RegExp(`^${E('05')}/\\d{4}-\\d\\d-\\d\\d/.+\\.jpg$`)); assert.deepEqual(drawn, [480, 480]); assert.ok(stopped > 0, 'camera switched off')
})
await step('closing the camera punches nothing', async () => {
  await press('عدّت 8 ساعات'); await see('قدّمنا الوقت'); await press('تسجيل انصراف'); await see('صوّر وسجّل انصراف')
  document.querySelector('.selfie .icon-btn').click(); await gone('صوّر وسجّل انصراف'); assert.equal((await one(`select check_out_at o from attendance where employee_id = $1`, [E('05')])).o, null); await button('تسجيل انصراف')
})
await step('camera refused: explains, takes the phone camera instead', async () => {
  camera = 'NotAllowedError'; await press('تسجيل انصراف'); await see('الكاميرا مقفولة'); shot('refused')
  const box = await until(() => document.querySelector('.selfie input[type=file]'), 'file box'); assert.equal(box.getAttribute('capture'), 'user')
  Object.defineProperty(box, 'files', { value: [new File([new Uint8Array(9)], 'x.jpg', { type: 'image/jpeg' })], configurable: true }); box.dispatchEvent(new w.Event('change', { bubbles: true }))
  const s = await until(() => my('out'), 'photo line'); assert.equal(s.how, 'file'); assert.deepEqual(drawn, [360, 480])
})
await step('no camera at all: the punch still goes through, marked without a photo', async () => {
  camera = 'NotFoundError'; await press('ابدأ من جديد'); await see('انمسحت'); await press('تسجيل حضور'); await see('الكاميرا ما اشتغلت'); await press('سجّل بدون صورة'); await see('تسجيل انصراف')
  assert.deepEqual(await until(() => my('in'), 'line'), { how: 'none', reason: 'no_camera', path: null })
})
await step('weak network: the punch stands, and the photo can be sent again', async () => {
  camera = 'ok'; await press('ابدأ من جديد'); await see('انمسحت'); await db.exec(`alter policy "selfie upload own" on storage.objects with check (false)`)
  await press('تسجيل حضور'); await press('صوّر وسجّل حضور'); await see('البصمة تسجلت، بس الصورة ما وصلت'); assert.equal((await my('in')).reason, 'upload')
  await db.exec(`alter policy "selfie upload own" on storage.objects with check (bucket_id = 'punch-selfies' and (storage.foldername(name))[1] = (private.current_employee_id())::text)`)
  await press('أرسل الصورة'); await gone('الصورة ما وصلت'); assert.equal((await my('in')).how, 'live')
})
await step('a camera left open for over two minutes punches nothing', async () => {
  await press('ابدأ من جديد'); await see('انمسحت'); await press('تسجيل حضور'); await button('صوّر وسجّل حضور')
  const real = Date.now; Date.now = () => real() + 130000; await press('صوّر وسجّل حضور'); Date.now = real
  await see('طوّلت الصورة'); assert.equal((await one(`select count(*)::int n from attendance where employee_id = $1`, [E('05')])).n, 0)
})
await step('English, Nepali and Hindi staff read it in their language', async () => {
  for (const [name, title] of [['English', 'Photo with your punch'], ['नेपाली', 'हाजिरीसँग फोटो'], ['हिन्दी', 'हाज़िरी के साथ फ़ोटो']]) {
    const pick = await until(() => all('select, button').find((e) => e.tagName === 'SELECT' && text(e).includes('नेपाली') || e.tagName === 'BUTTON' && text(e).trim() === name), 'language')
    if (pick.tagName === 'SELECT') { Object.getOwnPropertyDescriptor(w.HTMLSelectElement.prototype, 'value').set.call(pick, [...pick.options].find((o) => o.textContent.includes(name)).value); pick.dispatchEvent(new w.Event('change', { bubbles: true })) } else pick.click()
    await sleep(150); all('.checkin')[0].click(); await see(title); assert.ok(!/[؀-ۿ]/.test(text(document.querySelector('.selfie'))), text(document.querySelector('.selfie'))); document.querySelector('.selfie .icon-btn').click(); await gone(title)
  }
  const pick = all('select, button').find((e) => e.tagName === 'SELECT' && text(e).includes('नेपाली') || e.tagName === 'BUTTON' && text(e).trim() === 'العربية'); if (pick.tagName === 'BUTTON') pick.click(); else { Object.getOwnPropertyDescriptor(w.HTMLSelectElement.prototype, 'value').set.call(pick, 'ar'); pick.dispatchEvent(new w.Event('change', { bubbles: true })) }
  await see('تسجيل حضور'); await press('تسجيل حضور'); await press('صوّر وسجّل حضور'); await see('تسجيل انصراف')
})
await step('branch manager: sees who has no photo, compares side by side, moves to the next', async () => {
  await who('02'); await see('حضروا (4)'); await until(() => all('.selfie-thumb').length === 4, 'thumbs'); shot('board')
  assert.ok(!text().includes('هند المكان الثاني'), 'other branch'); await press('بدون صورة (1)'); await until(() => all('.selfie-thumb').length === 1, 'filter'); assert.ok(text().includes('مريم الخيال')); await press('بدون صورة (1)')
  all('.selfie-thumb')[0].click(); await see('صورته في الملف'); shot('compare'); await until(() => all('.selfie-pair img').length >= 1, 'pictures'); await see('1 / 4'); await press('التالي'); await see('2 / 4')
  let t = ''; for (let i = 0; i < 3; i++) { t += text(document.querySelector('.selfie-pair')); if (i < 2) await press('التالي') } assert.match(t, /الكاميرا مقفولة في جواله/); assert.match(t, /مو من الصفحة/)
  document.querySelector('.overlay .icon-btn').click()
})
await step('settlement: figures come from the file, resignation and leave worked out', async () => {
  await who('01'); await press('مخالصة نهائية'); await type('#lf-employee_id', E('04')); await see('حساب نهاية الخدمة'); await type('#lf-end_date', '2026-03-09'); await type('#lf-end_reason', 'resignation'); await see('الثلثين'); shot('settlement')
  // by hand: 8 years exactly, 260 a month, 10 a day: 5×15×10 + 3×260 = 1,530, two thirds = 1,020; leave 22.5 × 10 = 225
  await see('8 سنوات'); assert.equal(document.querySelector('#lf-eos_amount').value, '1020.000'); assert.equal(document.querySelector('#lf-leave_amount').value, '225.000')
  await see('الصافي المستلم: 1245.000'); assert.ok(!text(document.querySelector('.legal-doc')).includes('الثلثين'), 'the working stays off the paper')
  await type('#lf-end_reason', 'termination'); assert.equal(document.querySelector('#lf-eos_amount').value, '1530.000')
})
await step('a figure typed by hand is kept and flagged; an allowance can be left out', async () => {
  await type('#lf-eos_amount', '1500'); await see('كتبت رقم غير المحسوب (1530.000)'); await press('رجّع المحسوب'); assert.equal(document.querySelector('#lf-eos_amount').value, '1530.000')
  document.querySelector('[data-eos] input[type=checkbox]').click(); await sleep(60); assert.equal(document.querySelector('#lf-eos_amount').value, '1353.462') // 230 a month: 5×15×230/26 + 3×230
  document.querySelector('[data-eos] input[type=checkbox]').click(); await sleep(60)
})
await step('saved, then the salary goes up: the saved settlement does not move', async () => {
  await press('حفظ مسودة'); await see('انحفظ'); await db.query('update employee_salaries set basic_salary = 500 where employee_id = $1', [E('04')])
  await press('رجوع'); await see('النماذج المحفوظة'); all('.list button.list-item')[0].click(); await until(() => document.querySelector('#lf-eos_amount'), 'form'); await sleep(150); assert.equal(document.querySelector('#lf-eos_amount').value, '1530.000')
  await press('حدّث من الملف'); await until(() => document.querySelector('#lf-eos_amount').value !== '1530.000', 'new figure'); assert.equal(document.querySelector('#lf-eos_amount').value, String((5 * 15 * 530 / 26 + 3 * 530).toFixed(3)))
})
await step('no hire date in the file: says so, blocks printing, works once written', async () => {
  await press('رجوع'); await press('مخالصة نهائية'); await type('#lf-employee_id', E('08')); await see('تاريخ التعيين مو مكتوب'); await type('#lf-end_date', '2026-12-31'); await type('#lf-end_reason', 'termination'); await see('باقي: تاريخ التعيين'); shot('nohire')
  assert.ok(all('button').find((b) => text(b).includes('حفظ وطباعة')).disabled); await type('#eo-hire', '2024-01-01'); assert.equal(document.querySelector('#lf-eos_amount').value, '337.500') // 3 years × 15 days × 7.5
  assert.ok(!all('button').find((b) => text(b).includes('حفظ وطباعة')).disabled)
})
await step('termination notice shows the full indemnity to the owners only', async () => {
  await press('رجوع'); await press('إخطار إنهاء خدمة'); await type('#lf-employee_id', E('07')); await type('#lf-last_day', '2026-08-31'); await see('حساب نهاية الخدمة'); await see('راتب شهر')
  assert.ok(text(document.querySelector('[data-eos]')).includes((5 * 15 * 325 / 26 + 9 * 325).toFixed(3))); assert.ok(!text(document.querySelector('.legal-doc')).includes('3862'))
})
console.log(`${passed} passed`); process.exit(0)
