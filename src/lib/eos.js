// End-of-service indemnity and unused leave, Kuwait Law 6/2010 (private sector), monthly-paid staff.
// Read 28 Dec 2026: law text (alkarama.org copy), art. 51 as in force (lawskw.com), Law 85/2017, and the Manpower Authority's
// answer on the daily wage (aljarida.com). Company-side working for the owners and the lawyer, not a legal opinion.
//
// art. 51: 15 days' pay a year for the first five years, then a month's pay a year, parts of a year in proportion, never above 18 months' pay.
//          The company's social-security share is not taken off it (Law 85/2017).
// art. 52: in full when the company ends the contract, a fixed term ends, or under arts 48, 49, 50; or a woman resigns within a year of marriage.
// art. 53: resignation from an open-ended contract: under 3 years nothing, 3 to under 5 half, 5 to under 10 two thirds, 10 and over in full.
// art. 41(a): three kinds of dismissal carry no indemnity. All others (41(b)) keep it.
// arts 55, 62: the last wage, with allowances paid regularly.
// art. 67: a day's pay = monthly pay ÷ actual working days, weekly rest days left out: 26 with one rest day a week, 22 with two.
// art. 73: unused annual leave is paid in cash when the contract ends.

export const EOS_REASONS = [
  ['resignation', 'استقالة'],
  ['termination', 'إنهاء من الشركة'],
  ['contract_end', 'انتهاء العقد المحدد المدة'],
  ['resignation_full', 'استقالة لسبب يحفظ المكافأة كاملة'],
  ['medical', 'وفاة أو عجز أو مرض طويل'],
  ['dismissal_none', 'فصل بدون مكافأة'],
]
const RULE = {
  termination: 'كاملة، لأن الشركة أنهت العقد (المادة 52)',
  contract_end: 'كاملة، لأن العقد المحدد انتهى (المادة 52)',
  resignation_full: 'كاملة (المواد 48 و52)',
  medical: 'كاملة (المواد 49 و52)',
  dismissal_none: 'ما في مكافأة (المادة 41 أ)',
}
export const EOS_HINT = {
  resignation: 'للعقد غير محدد المدة. إذا عقده محدد المدة، اسأل المحامي أول.',
  resignation_full: 'مثل إخلال الشركة بالعقد أو الاعتداء عليه، أو زواج الموظفة خلال سنة من الزواج.',
  dismissal_none: 'ثلاث حالات بس: خطأ سبّب خسارة جسيمة، غش للحصول على الوظيفة، أو إفشاء أسرار الشركة. لا تعتمده قبل المحامي.',
}

const DAY = 86400000
const utc = (d) => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(d || ''); if (!m) return null; const t = Date.UTC(+m[1], m[2] - 1, +m[3]); return new Date(t).toISOString().slice(0, 10) === m[0] ? t : null }
// the same day so many months later; 31 Jan + 1 month = 28/29 Feb
const plus = (t, months) => {
  const d = new Date(t), y = d.getUTCFullYear(), m = d.getUTCMonth() + months
  return Date.UTC(y, m, Math.min(d.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate()))
}
const fils = (n) => Math.round((n + Number.EPSILON) * 1000) / 1000

// Both days count: from 1 Jan 2022 to 31 Dec 2024 is exactly three years.
export function service(hire, last) {
  const a = utc(hire), z = utc(last)
  if (a === null || z === null || z < a) return null
  const end = z + DAY
  let years = 0; while (plus(a, 12 * (years + 1)) <= end) years++
  let months = 0; while (plus(a, 12 * years + months + 1) <= end) months++
  const days = Math.round((end - plus(a, 12 * years + months)) / DAY)
  const from = plus(a, 12 * years), to = plus(a, 12 * (years + 1))
  return { years, months, days, exact: years + (end - from) / (to - from) }
}

// allowances: [{ name, amount, out }] · out = left out of the wage by the person doing the settlement
export function eos({ hire, last, reason, basic, allowances = [], restDays = 1, leaveDays = 0 }) {
  const missing = []
  if (utc(hire) === null) missing.push('hire')
  if (utc(last) === null) missing.push('last')
  if (!reason) missing.push('reason')
  if (!(Number(basic) > 0)) missing.push('wage')
  const s = service(hire, last)
  if (!missing.length && !s) missing.push('order')
  if (missing.length) return { ok: false, missing }

  const wage = fils(Number(basic) + allowances.reduce((t, a) => t + (a.out ? 0 : Number(a.amount) || 0), 0))
  const divisor = restDays >= 2 ? 22 : 26, daily = wage / divisor
  const y1 = Math.min(s.exact, 5), y2 = Math.max(0, s.exact - 5)
  const first = y1 * 15 * daily, after = y2 * wage, cap = wage * 18
  const full = Math.min(first + after, cap)
  let share = [1, 1], rule = RULE[reason]
  if (reason === 'dismissal_none') share = [0, 1]
  if (reason === 'resignation') {
    if (s.years < 3) { share = [0, 1]; rule = 'ما في مكافأة، لأن خدمته أقل من 3 سنوات (المادة 53)' }
    else if (s.years < 5) { share = [1, 2]; rule = 'النص، لأن خدمته من 3 لأقل من 5 سنوات (المادة 53)' }
    else if (s.years < 10) { share = [2, 3]; rule = 'الثلثين، لأن خدمته من 5 لأقل من 10 سنوات (المادة 53)' }
    else rule = 'كاملة، لأن خدمته 10 سنوات أو أكثر (المادة 53)'
  }
  const leave = Math.max(0, Number(leaveDays) || 0)
  return {
    ok: true, service: s, wage, divisor, daily: fils(daily), y1, y2, first: fils(first), after: fils(after), cap: fils(cap), capped: first + after > cap,
    full: fils(full), share, rule, due: fils(full * share[0] / share[1]), leaveDays: leave, leave: fils(leave * daily),
  }
}

const n = (v, one, two, few, many) => (v === 1 ? one : v === 2 ? two : v <= 10 ? `${v} ${few}` : `${v} ${many}`)
export const serviceText = (s) => [s.years && n(s.years, 'سنة', 'سنتين', 'سنوات', 'سنة'), s.months && n(s.months, 'شهر', 'شهرين', 'شهور', 'شهر'), s.days && n(s.days, 'يوم', 'يومين', 'أيام', 'يوم')].filter(Boolean).join(' و') || 'أقل من يوم'
