import { createClient } from '@supabase/supabase-js'

export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY)

// employees log in with their phone number; mapped to an internal email
export const loginEmail = (phone) => `${String(phone).replace(/\D/g, '')}@staff.locarb.local`
// 2 Jan 2027: staff type their number in many ways (+965, 00965, Arabic or Hindi digits). Try the ways it may be saved.
const ZERO = { '٠': 0x660, '۰': 0x6f0, '०': 0x966, '০': 0x9e6 }
export const phoneDigits = (p) => String(p).replace(/[٠-٩۰-۹०-९০-৯]/g, (c) => {
  for (const z of Object.values(ZERO)) { const n = c.charCodeAt(0) - z; if (n >= 0 && n <= 9) return String(n) }
  return c
}).replace(/\D/g, '')
export const loginEmails = (phone) => {
  const d = phoneDigits(phone)
  const list = [d]
  if (d.startsWith('00')) list.push(d.slice(2))
  const k = d.replace(/^(00)?965/, '')
  if (k.length === 8) list.push(k)
  return [...new Set(list)].filter(Boolean).map((x) => `${x}@staff.locarb.local`)
}
export const signInPhone = async (phone, password) => {
  if (String(phone).includes('@')) return supabase.auth.signInWithPassword({ email: String(phone).trim(), password })
  let r = { error: new Error('empty') }
  for (const email of loginEmails(phone)) { r = await supabase.auth.signInWithPassword({ email, password }); if (!r.error) break }
  return r
}

export const todayKuwait = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuwait' }).format(new Date())

export const fmtDate = (d) =>
  d ? new Intl.DateTimeFormat('ar-KW', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kuwait', numberingSystem: 'latn' }).format(new Date(d)) : '—'

export const fmtTime = (d) =>
  d ? new Intl.DateTimeFormat('ar-KW', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kuwait', numberingSystem: 'latn' }).format(new Date(d)) : '—'

export const docStatusPill = (status, daysLeft) => {
  if (status === 'expired') return { cls: 'red', text: daysLeft === 0 ? 'منتهي' : `منتهي من ${Math.abs(daysLeft)} يوم` }
  if (status === 'expiring') return { cls: 'amber', text: daysLeft === 0 ? 'ينتهي اليوم' : `بعد ${daysLeft} يوم` }
  return { cls: 'ok', text: 'ساري' }
}

// ---------- Errors: one place for every message the user sees ----------
// Each known problem has a fixed number (E-xxx) shown with the message, so a screenshot tells exactly what happened.
// Messages are Arabic; tr()/ErrorText show them in the employee's language (phrases.js), the number stays as is.
// Anything we do not recognise is logged to the server (client_errors) so it can be fixed, never shown raw.
const ERR = [
  // attendance
  ['already checked in', 101, 'أنت مسجل حضور من قبل'],
  ['no open check-in for that day', 102, 'ما فيه حضور مفتوح في هذا اليوم'],
  ['no open check-in', 103, 'ما فيه حضور مفتوح'],
  ['just checked in', 104, 'سجلت حضور قبل شوي. استنى دقيقة وجرّب'],
  ['just checked out', 105, 'سجلت انصراف قبل شوي. استنى دقيقة وجرّب'],
  ['location required', 106, 'لازم يكون الموقع شغّال في الجوال عشان تبصم'],
  ['punch mode device', 107, 'هذا الموظف يبصم من جهاز البصمة في الفرع'],
  ['punch mode kiosk', 108, 'هذا الموظف يبصم من آيباد الفرع'],
  ['not an active employee', 109, 'حسابك مو مفعّل كموظف. كلم الـ HR'],
  ['not an employee', 109, 'حسابك مو مفعّل كموظف. كلم الـ HR'],
  ['off_day', 110, 'اليوم أوف لك في الجدول'],
  ['code must be 4 digits', 111, 'الكود لازم يكون ٤ أرقام'],
  ['code too easy', 112, 'الكود سهل وايد. اختار ٤ أرقام مو متكررة ومو متسلسلة'],
  // dates & times
  ['future time', 120, 'ما تقدر تختار وقت بعد الوقت الحالي'],
  ['future date', 121, 'ما تقدر تختار تاريخ بعد اليوم'],
  ['order date is in the future', 121, 'ما تقدر تختار تاريخ بعد اليوم'],
  ['out before in', 122, 'وقت الانصراف لازم يكون بعد الحضور'],
  ['too long shift', 123, 'المدة بين الحضور والانصراف أطول من ٢٠ ساعة، تأكد من الأوقات'],
  ['end before start', 124, 'تاريخ النهاية لازم يكون بعد تاريخ البداية'],
  ['times required', 125, 'اكتب وقت الحضور أو الانصراف'],
  ['day required', 126, 'اختار اليوم'],
  ['start missing', 127, 'اكتب وقت البداية'],
  ['end missing', 128, 'اكتب وقت النهاية'],
  ['choose the shift', 129, 'اختار الشفت'],
  ['range too long', 130, 'الفترة طويلة وايد. اختار فترة أقصر'],
  // requests & approvals
  ['invalid leave type', 140, 'اختار نوع الإجازة'],
  ['reason required', 141, 'اكتب السبب'],
  ['signature required', 142, 'لازم توقّع أول'],
  ['already decided', 143, 'الطلب هذا انرد عليه من قبل'],
  ['already answered', 143, 'الطلب هذا انرد عليه من قبل'],
  ['already approved', 144, 'هذا معتمد من قبل'],
  ['not pending', 145, 'الطلب هذا مو منتظر موافقة'],
  ['already undone', 146, 'هذا انلغى من قبل'],
  ['payslip already approved', 147, 'كشف راتب هالشهر معتمد، ما ينفع تعدّل عليه'],
  ['ما تقدر توافق على طلبك بنفسك', 148, 'ما تقدر توافق على طلبك بنفسك'],
  ['empty message', 149, 'اكتب الرسالة'],
  // permissions
  ['only payroll can change salary', 160, 'الراتب ورصيد الإجازات يعدّلهم قسم الرواتب بس'],
  ['only the owner', 161, 'هذا التعديل للمالك فقط'],
  ['owner only', 161, 'هذا التعديل للمالك فقط'],
  ['owner_only', 161, 'هذا التعديل للمالك فقط'],
  ['not allowed to view reports', 162, 'ما عندك صلاحية تشوف التقارير'],
  ['not allowed to count this branch', 163, 'ما عندك صلاحية تجرد هالفرع'],
  ['not allowed to import orders', 164, 'ما عندك صلاحية ترفع الطلبات'],
  ['not allowed to set opening balance', 165, 'ما عندك صلاحية تحط الرصيد الافتتاحي'],
  ['row-level security', 166, 'ما عندك صلاحية لهذا الإجراء'],
  ['permission denied', 166, 'ما عندك صلاحية لهذا الإجراء'],
  ['not_allowed', 166, 'ما عندك صلاحية لهذا الإجراء'],
  ['not allowed', 166, 'ما عندك صلاحية لهذا الإجراء'],
  ['forbidden', 166, 'ما عندك صلاحية لهذا الإجراء'],
  // employees & devices
  ['employees_bio_pin_key', 180, 'هذا الرقم على جهاز البصمة مسجّل لموظف ثاني'],
  ['employees_bio_pin_check', 181, 'رقم جهاز البصمة لازم يكون أرقام بس'],
  ['employee not found', 182, 'الموظف هذا مو موجود'],
  ['unknown employee', 182, 'الموظف هذا مو موجود'],
  ['device not found', 183, 'الجهاز مو موجود أو مو معتمد'],
  ['device has no door', 184, 'الجهاز هذا مو مربوط بباب'],
  ['password too short', 185, 'كلمة السر قصيرة. ٦ أحرف على الأقل'],
  ['Invalid login', 186, 'رقم الهاتف أو كلمة السر غلط'],
  ['bad_phone', 187, 'رقم الهاتف غلط. اكتب ٨ أرقام'],
  ['equipment not found', 188, 'الجهاز هذا مو موجود في سجل المعدات'],
  // inventory
  ['quantity must be positive', 200, 'الكمية لازم تكون أكبر من صفر'],
  ['bad_qty', 200, 'الكمية لازم تكون أكبر من صفر'],
  ['price must not be negative', 201, 'السعر ما يصير بالسالب'],
  ['count has no lines', 202, 'اكتب كمية صنف واحد على الأقل في الجرد'],
  ['sheet already imported', 203, 'الشيت هذا انرفع من قبل'],
  ['invoice is not approved', 204, 'الفاتورة للحين ما انعتمدت'],
  ['price-only invoice', 205, 'فاتورة الأسعار بس ما تنستلم ولا تنعتمد'],
  ['reopened invoice cannot be rejected', 206, 'الفاتورة انفتحت للتعديل. صلّحها واعتمدها من جديد بدل الرفض'],
  ['request is not on the way', 207, 'الطلب ما انرسل للحين'],
  ['items still have stock', 208, 'فيه أصناف عليها كميات. صفّر المخزون أول'],
  ['insufficient balance', 209, 'الرصيد ما يكفي'],
  // generic database problems: say what to do, not what the database said
  ['statement timeout', 900, 'السيستم مشغول الحين. جرّب بعد دقيقة'],
  ['canceling statement', 900, 'السيستم مشغول الحين. جرّب بعد دقيقة'],
  ['JWT expired', 901, 'انتهت الجلسة. سجّل دخول من جديد'],
  ['invalid JWT', 901, 'انتهت الجلسة. سجّل دخول من جديد'],
  ['duplicate key', 902, 'موجود من قبل'],
  ['violates foreign key', 903, 'فيه خانة مربوطة بشي انمسح. حدّث الصفحة واختار من جديد'],
  ['violates check constraint', 904, 'فيه قيمة مو مسموحة. راجع الأرقام والتواريخ'],
  ['invalid input syntax for type uuid', 905, 'فيه اختيار ناقص. اختار من القائمة'],
  ['invalid input syntax for type numeric', 906, 'اكتب رقم صحيح'],
  ['invalid input syntax for type integer', 906, 'اكتب رقم صحيح'],
  ['invalid input syntax for type date', 907, 'التاريخ مو صحيح'],
  ['invalid input syntax for type time', 908, 'الوقت مو صحيح'],
  ['value too long', 909, 'الكلام أطول من المسموح. اختصره'],
  ['Payload too large', 910, 'الملف كبير وايد'],
  ['exceeded the maximum allowed size', 910, 'الملف كبير وايد'],
  ['mime type', 911, 'نوع الملف مو مدعوم. ارفع صورة أو PDF'],
]
// column -> what the user calls that box (for "box X is empty")
const FIELD = {
  name: 'الاسم', name_ar: 'الاسم بالعربي', name_en: 'الاسم بالإنجليزي', full_name: 'الاسم', phone: 'رقم الهاتف',
  branch_id: 'الفرع', employee_id: 'الموظف', item_id: 'الصنف', supplier_id: 'المورد', category_id: 'التصنيف', unit: 'الوحدة',
  qty: 'الكمية', quantity: 'الكمية', requested_qty: 'الكمية', price: 'السعر', unit_price: 'السعر', amount: 'المبلغ', total: 'المجموع',
  date: 'التاريخ', work_date: 'التاريخ', start_date: 'تاريخ البداية', end_date: 'تاريخ النهاية', expiry_date: 'تاريخ الانتهاء',
  reason: 'السبب', title: 'العنوان', body: 'النص', code: 'الرقم', kind: 'النوع', type: 'النوع', role_id: 'الوظيفة', job_title: 'الوظيفة',
  invoice_no: 'رقم الفاتورة', serial: 'السيريال', plate: 'رقم اللوحة', file_path: 'الملف', check_in: 'وقت الحضور', check_out: 'وقت الانصراف',
}
const isNet = (m) => /Failed to fetch|NetworkError|Load failed|network|fetch failed|ERR_INTERNET|timeout of/i.test(m)
const logged = new Set()
function logErr(code, raw) {
  const key = code + raw
  if (logged.has(key)) return
  logged.add(key)
  try {
    supabase.rpc('log_client_error', { p_code: 'E-' + String(code).padStart(3, '0'), p_raw: String(raw).slice(0, 500), p_path: (location.hash || location.pathname).slice(0, 200) })
      .then(() => {}, () => {})
  } catch { /* logging never breaks the screen */ }
}
// -> "message (#E-123)"
export const errMsg = (e) => {
  const m = String(e?.message || e?.error_description || e?.error || e || '')
  const raw = m + (e?.details ? ' | ' + e.details : '') + (e?.code ? ' | ' + e.code : '')
  if (!navigator.onLine) return 'ما فيه إنترنت. تأكد من الاتصال وجرّب (#E-001)'
  if (isNet(m)) { logErr(2, raw); return 'الاتصال انقطع قبل ما يوصل الطلب. جرّب مرة ثانية (#E-002)' }
  // our own Arabic messages from the server pass through as they are
  if (/[؀-ۿ]/.test(m) && !/[a-z]{4,}_[a-z]/i.test(m)) return m
  const nn = m.match(/null value in column "([^"]+)"/)
  if (nn) { logErr(920, raw); return `خانة "${FIELD[nn[1]] || nn[1]}" مطلوبة. عبّيها وجرّب (#E-920)` }
  for (const [k, code, ar] of ERR) if (m.includes(k)) {
    if (code >= 900) logErr(code, raw)
    return `${ar} (#E-${code})`
  }
  logErr(999, raw)
  return 'صار خطأ ما نعرفه. صوّر الشاشة وارسلها للإدارة (#E-999)'
}

// The server returns at most 1000 rows per request: fetch every page. `make` builds a fresh query each time.
export async function selectAll(make, page = 1000) {
  const out = []
  for (let from = 0; ; from += page) {
    const { data, error } = await make().range(from, from + page - 1)
    if (error) throw error
    out.push(...(data || []))
    if (!data || data.length < page) return out
  }
}
