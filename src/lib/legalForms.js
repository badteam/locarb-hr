// Legal / HR forms for the owners' «الشؤون القانونية» section.
// Texts follow Kuwait Law No. 6 of 2010 (private sector). Article numbers checked 21 Dec 2026 against the law text
// (manpower.gov.kw copy). These are TEMPLATES: every printed form says to review it with the company lawyer before first use.
// No company or employee data lives here (this repo is public): company details come from legal_settings, people from HR.

export const LAW = {
  probationMaxDays: 100, // art. 32: «ألا تزيد على مائة يوم عمل»
  annualLeaveMin: 30, // art. 70
  noticeMonthsMonthly: 3, // art. 44 (monthly-paid)
  noticeMonthsOther: 1, // art. 44 (others)
  maxHoursDay: 8, // art. 64
  maxHoursWeek: 48, // art. 64
}

// End-of-service estimate (art. 51 monthly-paid: 15 days a year for the first 5 years, then a month a year, cap 1.5 years' pay;
// art. 53 resignation from an indefinite contract: <3 years none, 3–5 half, 5–10 two thirds, 10+ full). An estimate only.
export function eosEstimate({ years, monthly, resigned }) {
  const y = Math.max(0, Number(years) || 0), m = Math.max(0, Number(monthly) || 0)
  const day = m / 26 // a common daily-wage divisor; the lawyer confirms the divisor and which pay counts
  let full = Math.min(y, 5) * 15 * day + Math.max(0, y - 5) * m
  full = Math.min(full, m * 18)
  let share = 1
  if (resigned) share = y < 3 ? 0 : y < 5 ? 1 / 2 : y < 10 ? 2 / 3 : 1
  return { full: Math.round(full * 1000) / 1000, due: Math.round(full * share * 1000) / 1000, share }
}

const yesNo = [['yes', 'نعم'], ['no', 'لا']]

// field: [key, label, type, extra]  type: text | number | date | textarea | select | employee
export const FORMS = {
  contract: {
    title: 'عقد عمل', en: 'Employment contract',
    hint: 'عقد عمل في القطاع الأهلي، عربي وإنجليزي. العربي هو المعتمد (المادة 29).',
    fields: [
      ['employee_id', 'الموظف', 'employee'],
      ['job_title', 'المسمى الوظيفي', 'text'],
      ['workplace', 'مكان العمل / الفرع', 'text'],
      ['start_date', 'تاريخ بداية العمل', 'date'],
      ['contract_kind', 'نوع العقد', 'select', [['indefinite', 'غير محدد المدة'], ['fixed', 'محدد المدة']]],
      ['duration_months', 'مدة العقد بالشهور (للمحدد)', 'number'],
      ['probation_days', 'فترة التجربة (أيام عمل)', 'number', { def: 100 }],
      ['basic_salary', 'الراتب الأساسي الشهري (د.ك)', 'number'],
      ['housing_allowance', 'بدل سكن (د.ك)', 'number'],
      ['transport_allowance', 'بدل مواصلات (د.ك)', 'number'],
      ['other_allowance', 'بدلات أخرى (د.ك)', 'number'],
      ['accommodation', 'سكن من الشركة', 'select', yesNo],
      ['transport', 'مواصلات من الشركة', 'select', yesNo],
      ['meals', 'وجبات أثناء الدوام', 'select', yesNo],
      ['hours_day', 'ساعات العمل باليوم', 'number', { def: 8 }],
      ['rest_day', 'يوم الراحة الأسبوعية', 'text', { def: 'الجمعة' }],
      ['annual_leave', 'الإجازة السنوية (يوم)', 'number', { def: 30 }],
      ['notice_months', 'مدة الإخطار عند إنهاء العقد (شهر)', 'number', { def: 3 }],
      ['ticket', 'تذكرة سفر', 'select', [['none', 'بدون'], ['yearly', 'كل سنة'], ['two_years', 'كل سنتين'], ['end', 'عند نهاية الخدمة']]],
      ['extra_terms', 'شروط إضافية (كل شرط في سطر)', 'textarea'],
    ],
  },
  offer: {
    title: 'عرض عمل', en: 'Job offer',
    hint: 'عرض قبل العقد: الراتب والمزايا وتاريخ البداية.',
    fields: [
      ['employee_id', 'الموظف (إذا مسجل)', 'employee'],
      ['candidate_name', 'اسم المرشح (إذا مو مسجل)', 'text'],
      ['job_title', 'المسمى الوظيفي', 'text'],
      ['start_date', 'تاريخ البداية المتوقع', 'date'],
      ['basic_salary', 'الراتب الأساسي الشهري (د.ك)', 'number'],
      ['allowances', 'البدلات (د.ك)', 'number'],
      ['benefits', 'المزايا (كل ميزة في سطر)', 'textarea'],
      ['valid_until', 'العرض ساري لين', 'date'],
    ],
  },
  termination: {
    title: 'إخطار إنهاء خدمة', en: 'Termination notice',
    hint: 'إخطار من الشركة بإنهاء عقد غير محدد المدة. مدة الإخطار 3 شهور للراتب الشهري (المادة 44)، أو بدل عنها.',
    fields: [
      ['employee_id', 'الموظف', 'employee'],
      ['notice_date', 'تاريخ الإخطار', 'date'],
      ['last_day', 'آخر يوم عمل', 'date'],
      ['pay_in_lieu', 'يُدفع بدل مهلة الإخطار بدل العمل فيها', 'select', [['no', 'لا، يعمل مدة الإخطار'], ['yes', 'نعم، بدل مهلة']]],
      ['reason', 'السبب (اختياري)', 'textarea'],
      ['years', 'سنوات الخدمة (للتقدير)', 'number'],
      ['monthly', 'الأجر الشهري المعتمد للمكافأة (د.ك)', 'number'],
    ],
  },
  resignation: {
    title: 'استقالة', en: 'Resignation',
    hint: 'نموذج استقالة يوقعه الموظف. الموظف يقدر يقدمها أونلاين من صفحته بعد.',
    fields: [
      ['employee_id', 'الموظف', 'employee'],
      ['submit_date', 'تاريخ تقديم الاستقالة', 'date'],
      ['last_day', 'آخر يوم عمل مطلوب', 'date'],
      ['reason', 'السبب (اختياري)', 'textarea'],
    ],
  },
  accommodation: {
    title: 'إقرار سكن', en: 'Accommodation acknowledgement',
    hint: 'الموظف يقر باستلام سكن الشركة وشروطه.',
    fields: [
      ['employee_id', 'الموظف', 'employee'],
      ['address', 'عنوان السكن / رقم الوحدة', 'text'],
      ['from_date', 'من تاريخ', 'date'],
      ['paid_by', 'السكن', 'select', [['company', 'مجاني على الشركة'], ['allowance', 'عوضاً عن بدل السكن']]],
      ['rules', 'شروط السكن (كل شرط في سطر)', 'textarea', { def: 'المحافظة على السكن ونظافته\nعدم استضافة أي شخص من خارج الشركة\nتسليم السكن عند انتهاء الخدمة' }],
    ],
  },
  benefits: {
    title: 'تعديل راتب أو مزايا', en: 'Salary / benefits change',
    hint: 'ملحق للعقد بتعديل الراتب أو المزايا من تاريخ معيّن.',
    fields: [
      ['employee_id', 'الموظف', 'employee'],
      ['effective_date', 'يسري من', 'date'],
      ['new_basic', 'الراتب الأساسي الجديد (د.ك)', 'number'],
      ['new_allowances', 'البدلات الجديدة (د.ك)', 'number'],
      ['changes', 'التعديلات الأخرى (كل تعديل في سطر)', 'textarea'],
    ],
  },
  settlement: {
    title: 'مخالصة نهائية', en: 'Final settlement',
    hint: 'الموظف يستلم مستحقاته ويقر بالاستلام. المبالغ تدخلها الإدارة من الرواتب.',
    fields: [
      ['employee_id', 'الموظف', 'employee'],
      ['end_date', 'تاريخ انتهاء الخدمة', 'date'],
      ['end_reason', 'سبب الانتهاء', 'select', [['resignation', 'استقالة'], ['termination', 'إنهاء من الشركة'], ['contract_end', 'انتهاء العقد']]],
      ['salary_due', 'رواتب مستحقة (د.ك)', 'number'],
      ['leave_days', 'أيام إجازة مستحقة', 'number'],
      ['leave_amount', 'بدل الإجازة (د.ك)', 'number'],
      ['eos_amount', 'مكافأة نهاية الخدمة (د.ك)', 'number'],
      ['deductions', 'خصومات / سلف (د.ك)', 'number'],
      ['years', 'سنوات الخدمة (للتقدير)', 'number'],
      ['monthly', 'الأجر الشهري المعتمد للمكافأة (د.ك)', 'number'],
    ],
  },
}

export const defaults = (type) => Object.fromEntries(FORMS[type].fields.filter((f) => f[3]?.def !== undefined).map((f) => [f[0], f[3].def]))

// Problems that break a legal minimum: shown in red and printing is blocked until fixed.
export function legalChecks(type, f) {
  const out = []
  const n = (k) => (f[k] === '' || f[k] === undefined || f[k] === null ? null : Number(f[k]))
  if (type === 'contract') {
    if (n('probation_days') > LAW.probationMaxDays) out.push(`فترة التجربة أكثر من ${LAW.probationMaxDays} يوم عمل، والقانون ما يسمح (المادة 32).`)
    if (n('annual_leave') !== null && n('annual_leave') < LAW.annualLeaveMin) out.push(`الإجازة السنوية أقل من ${LAW.annualLeaveMin} يوم (المادة 70).`)
    if (n('notice_months') !== null && n('notice_months') < LAW.noticeMonthsMonthly) out.push(`مدة الإخطار أقل من ${LAW.noticeMonthsMonthly} شهور للراتب الشهري (المادة 44).`)
    if (n('hours_day') > LAW.maxHoursDay) out.push(`ساعات العمل أكثر من ${LAW.maxHoursDay} باليوم (المادة 64).`)
    if (f.contract_kind === 'fixed' && !n('duration_months')) out.push('العقد محدد المدة: اكتب المدة بالشهور.')
    if (!n('basic_salary')) out.push('اكتب الراتب الأساسي.')
  }
  if (type === 'termination' && f.notice_date && f.last_day && f.pay_in_lieu !== 'yes') {
    const min = new Date(f.notice_date); min.setMonth(min.getMonth() + LAW.noticeMonthsMonthly)
    if (new Date(f.last_day) < min) out.push('آخر يوم قبل نهاية الإخطار (3 شهور، المادة 44). اختر «بدل مهلة» أو أخّر آخر يوم.')
  }
  if (!f.employee_id && !(type === 'offer' && f.candidate_name)) out.push('اختر الموظف.')
  return out
}

const L = (s) => String(s ?? '').split('\n').map((x) => x.trim()).filter(Boolean)
const kd = (v) => (v === '' || v === undefined || v === null ? '—' : `${Number(v).toFixed(3)}`)
const dt = (d) => (d ? new Date(d).toLocaleDateString('en-GB') : '……')
const yn = (v, ar, en) => (v === 'yes' ? [ar, en] : null)

// Returns { heading: [ar, en], parties, clauses: [[ar, en], …], sign: [labels] } — the page renders it in two columns.
export function buildForm(type, f, ctx) {
  const c = ctx.company || {}, e = ctx.employee || {}
  const coAr = c.company_name_ar || '……', coEn = c.company_name_en || '……'
  const who = e.full_name || f.candidate_name || '……'
  const whoEn = e.name_en || e.full_name || f.candidate_name || '……'
  const base = { heading: [FORMS[type].title, FORMS[type].en] }
  if (type === 'contract') {
    const allw = [['بدل سكن', 'Housing allowance', f.housing_allowance], ['بدل مواصلات', 'Transport allowance', f.transport_allowance], ['بدلات أخرى', 'Other allowances', f.other_allowance]].filter((x) => Number(x[2]) > 0)
    const perks = [yn(f.accommodation, 'سكن توفره الشركة', 'Company accommodation'), yn(f.transport, 'مواصلات توفرها الشركة', 'Company transport'), yn(f.meals, 'وجبات أثناء الدوام', 'Meals during duty')].filter(Boolean)
    const ticket = { yearly: ['تذكرة سفر سنوية', 'Air ticket every year'], two_years: ['تذكرة سفر كل سنتين', 'Air ticket every two years'], end: ['تذكرة عودة عند نهاية الخدمة', 'Return ticket at end of service'] }[f.ticket]
    return { ...base,
      parties: [[`الطرف الأول: ${coAr}${c.cr_number ? `، سجل تجاري رقم ${c.cr_number}` : ''}${c.address ? `، العنوان: ${c.address}` : ''}، ويمثلها ${c.signatory_name || '……'} بصفته ${c.signatory_title || '……'}.`,
        `First party: ${coEn}${c.cr_number ? `, C.R. No. ${c.cr_number}` : ''}, represented by ${c.signatory_name || '……'}, ${c.signatory_title || '……'}.`],
      [`الطرف الثاني: ${who}، الجنسية ${e.nationality || '……'}، الرقم المدني ${e.civil_id || '……'}، جواز رقم ${e.passport_no || '……'}.`,
        `Second party: ${whoEn}, nationality ${e.nationality || '……'}, Civil ID ${e.civil_id || '……'}, passport ${e.passport_no || '……'}.`]],
      clauses: [
        [`يعمل الطرف الثاني لدى الطرف الأول بوظيفة ${f.job_title || '……'} في ${f.workplace || '……'}، اعتباراً من ${dt(f.start_date)}.`, `The second party works for the first party as ${f.job_title || '……'} at ${f.workplace || '……'}, from ${dt(f.start_date)}.`],
        f.contract_kind === 'fixed'
          ? [`مدة العقد ${f.duration_months || '……'} شهراً تبدأ من تاريخ بداية العمل.`, `This contract is for ${f.duration_months || '……'} months from the start date.`]
          : ['هذا العقد غير محدد المدة.', 'This contract is for an indefinite period.'],
        [`فترة التجربة ${f.probation_days || '……'} يوم عمل، لا تزيد على مائة يوم عمل، ولكل طرف إنهاء العقد خلالها وفق القانون.`, `Probation is ${f.probation_days || '……'} working days (not more than 100), during which either party may end the contract as the law provides.`],
        [`الراتب الأساسي الشهري ${kd(f.basic_salary)} دينار كويتي، يُدفع في نهاية كل شهر بالتحويل إلى حساب الطرف الثاني.`, `Basic monthly salary KD ${kd(f.basic_salary)}, paid at the end of each month by transfer to the second party's account.`],
        ...allw.map((a) => [`${a[0]}: ${kd(a[2])} دينار كويتي شهرياً.`, `${a[1]}: KD ${kd(a[2])} per month.`]),
        ...perks.map((p) => [`يوفر الطرف الأول: ${p[0]}.`, `The first party provides: ${p[1]}.`]),
        ...(ticket ? [[`${ticket[0]}.`, `${ticket[1]}.`]] : []),
        [`ساعات العمل ${f.hours_day || 8} ساعات يومياً بحد أقصى 48 ساعة أسبوعياً، ويوم الراحة الأسبوعية ${f.rest_day || '……'}. العمل الإضافي يُحتسب وفق القانون.`, `Working hours are ${f.hours_day || 8} a day and no more than 48 a week; the weekly rest day is ${f.rest_day || '……'}. Overtime is paid as the law provides.`],
        [`للطرف الثاني إجازة سنوية مدفوعة الأجر مدتها ${f.annual_leave || 30} يوماً، والإجازات المرضية والرسمية وفق القانون.`, `The second party has ${f.annual_leave || 30} days of paid annual leave a year; sick leave and public holidays follow the law.`],
        [`لأي طرف إنهاء العقد غير محدد المدة بإخطار كتابي قبل ${f.notice_months || 3} شهور على الأقل، أو دفع بدل مهلة الإخطار.`, `Either party may end an indefinite contract with at least ${f.notice_months || 3} months' written notice, or pay in lieu of notice.`],
        ['يستحق الطرف الثاني مكافأة نهاية الخدمة وفق المواد 51 و53 من القانون رقم 6 لسنة 2010.', 'End-of-service indemnity is due under articles 51 and 53 of Law No. 6 of 2010.'],
        ...L(f.extra_terms).map((t) => [t, '']),
        ['يلتزم الطرف الثاني بأنظمة العمل ولوائح الشركة والمحافظة على أسرارها.', 'The second party follows the company\'s rules and keeps its information confidential.'],
        ['فيما لم يرد فيه نص في هذا العقد، يُطبق القانون رقم 6 لسنة 2010 في شأن العمل في القطاع الأهلي، والنص العربي هو المعتمد.', 'Anything not covered here follows Law No. 6 of 2010 on private-sector work. The Arabic text prevails.'],
        ['حرر هذا العقد من نسختين، بيد كل طرف نسخة.', 'Made in two copies, one for each party.'],
      ],
      sign: [['الطرف الأول', 'First party'], ['الطرف الثاني', 'Second party']],
    }
  }
  if (type === 'offer') return { ...base,
    parties: [[`إلى: ${who}`, `To: ${whoEn}`]],
    clauses: [
      [`يسر ${coAr} أن تعرض عليك وظيفة ${f.job_title || '……'} بالشروط التالية:`, `${coEn} is pleased to offer you the position of ${f.job_title || '……'} on these terms:`],
      [`الراتب الأساسي ${kd(f.basic_salary)} د.ك شهرياً، والبدلات ${kd(f.allowances)} د.ك شهرياً.`, `Basic salary KD ${kd(f.basic_salary)} a month; allowances KD ${kd(f.allowances)} a month.`],
      ...L(f.benefits).map((b) => [`• ${b}`, '']),
      [`تاريخ البداية المتوقع ${dt(f.start_date)}، والعرض ساري لين ${dt(f.valid_until)}.`, `Expected start date ${dt(f.start_date)}. This offer is valid until ${dt(f.valid_until)}.`],
      ['هذا العرض لا يعتبر عقد عمل، والعقد يوقع عند المباشرة ويكون وفق القانون رقم 6 لسنة 2010.', 'This offer is not an employment contract; the contract is signed on joining under Law No. 6 of 2010.'],
    ],
    sign: [['عن الشركة', 'For the company'], ['موافقة المرشح', 'Candidate acceptance']],
  }
  if (type === 'termination') {
    const est = eosEstimate({ years: f.years, monthly: f.monthly, resigned: false })
    return { ...base,
      parties: [[`إلى: ${who}، الرقم المدني ${e.civil_id || '……'}`, `To: ${whoEn}, Civil ID ${e.civil_id || '……'}`]],
      clauses: [
        [`تخطركم ${coAr} بإنهاء عقد عملكم غير محدد المدة، وذلك بتاريخ ${dt(f.notice_date)}.`, `${coEn} gives you notice on ${dt(f.notice_date)} that your indefinite contract will end.`],
        f.pay_in_lieu === 'yes'
          ? [`آخر يوم عمل ${dt(f.last_day)}، وتدفع لكم الشركة بدل مهلة الإخطار وفق المادة 44.`, `Your last working day is ${dt(f.last_day)}; the company pays you in lieu of notice under article 44.`]
          : [`تعملون خلال مهلة الإخطار، وآخر يوم عمل ${dt(f.last_day)}.`, `You work through the notice period; your last working day is ${dt(f.last_day)}.`],
        ...L(f.reason).map((r) => [`السبب: ${r}`, '']),
        ['تصرف لكم مستحقاتكم ومكافأة نهاية الخدمة وفق القانون بعد تسليم عهدة الشركة.', 'Your dues and end-of-service indemnity are paid under the law after you return company property.'],
      ],
      note: est.full ? `تقدير داخلي (ما يطبع للموظف إلا إذا تبون): المكافأة حوالي ${kd(est.full)} د.ك حسب المادة 51. يتأكد مع المحامي.` : null,
      sign: [['عن الشركة', 'For the company'], ['استلمت الإخطار', 'Received by']],
    }
  }
  if (type === 'resignation') return { ...base,
    parties: [[`إلى إدارة ${coAr}`, `To the management of ${coEn}`]],
    clauses: [
      [`أنا ${who}، الرقم المدني ${e.civil_id || '……'}، وظيفتي ${e.job_title || '……'}، أقدم استقالتي من العمل بتاريخ ${dt(f.submit_date)}.`, `I, ${whoEn}, Civil ID ${e.civil_id || '……'}, working as ${e.job_title || '……'}, resign from my work on ${dt(f.submit_date)}.`],
      [`آخر يوم عمل أطلبه ${dt(f.last_day)}، مع العلم أن مدة الإخطار وفق القانون 3 شهور ما لم تتفق الشركة معي على غير ذلك.`, `I ask that my last working day be ${dt(f.last_day)}. I understand the legal notice period is 3 months unless the company agrees otherwise.`],
      ...L(f.reason).map((r) => [`السبب: ${r}`, '']),
    ],
    sign: [['توقيع الموظف', 'Employee signature'], ['استلام الشركة', 'Received by the company']],
  }
  if (type === 'accommodation') return { ...base,
    parties: [[`أنا ${who}، الرقم المدني ${e.civil_id || '……'}`, `I, ${whoEn}, Civil ID ${e.civil_id || '……'}`]],
    clauses: [
      [`أقر باستلام سكن من ${coAr} في ${f.address || '……'} اعتباراً من ${dt(f.from_date)}، ${f.paid_by === 'allowance' ? 'عوضاً عن بدل السكن' : 'بدون مقابل'}.`, `I confirm I received accommodation from ${coEn} at ${f.address || '……'} from ${dt(f.from_date)}, ${f.paid_by === 'allowance' ? 'in place of the housing allowance' : 'free of charge'}.`],
      ...L(f.rules).map((r) => [`• ${r}`, '']),
      ['أتعهد بتسليم السكن بحالته عند انتهاء خدمتي أو عند طلب الشركة.', 'I will hand the accommodation back in good condition when my service ends or when the company asks.'],
    ],
    sign: [['توقيع الموظف', 'Employee signature'], ['عن الشركة', 'For the company']],
  }
  if (type === 'benefits') return { ...base,
    parties: [[`ملحق عقد عمل: ${who}`, `Contract annex: ${whoEn}`]],
    clauses: [
      [`اتفق الطرفان على تعديل عقد العمل اعتباراً من ${dt(f.effective_date)} كالتالي:`, `Both parties agree to amend the employment contract from ${dt(f.effective_date)} as follows:`],
      ...(f.new_basic ? [[`الراتب الأساسي الجديد ${kd(f.new_basic)} د.ك شهرياً.`, `New basic salary KD ${kd(f.new_basic)} a month.`]] : []),
      ...(f.new_allowances ? [[`البدلات الجديدة ${kd(f.new_allowances)} د.ك شهرياً.`, `New allowances KD ${kd(f.new_allowances)} a month.`]] : []),
      ...L(f.changes).map((x) => [`• ${x}`, '']),
      ['باقي بنود العقد كما هي.', 'All other terms stay the same.'],
    ],
    sign: [['الطرف الأول', 'First party'], ['الطرف الثاني', 'Second party']],
  }
  if (type === 'settlement') {
    const total = ['salary_due', 'leave_amount', 'eos_amount'].reduce((a, k) => a + (Number(f[k]) || 0), 0) - (Number(f.deductions) || 0)
    const est = eosEstimate({ years: f.years, monthly: f.monthly, resigned: f.end_reason === 'resignation' })
    return { ...base,
      parties: [[`أنا ${who}، الرقم المدني ${e.civil_id || '……'}`, `I, ${whoEn}, Civil ID ${e.civil_id || '……'}`]],
      clauses: [
        [`انتهت خدمتي لدى ${coAr} بتاريخ ${dt(f.end_date)}.`, `My service with ${coEn} ended on ${dt(f.end_date)}.`],
        [`رواتب مستحقة: ${kd(f.salary_due)} د.ك`, `Salary due: KD ${kd(f.salary_due)}`],
        [`بدل إجازة (${f.leave_days || 0} يوم): ${kd(f.leave_amount)} د.ك`, `Leave pay (${f.leave_days || 0} days): KD ${kd(f.leave_amount)}`],
        [`مكافأة نهاية الخدمة: ${kd(f.eos_amount)} د.ك`, `End-of-service indemnity: KD ${kd(f.eos_amount)}`],
        [`خصومات وسلف: ${kd(f.deductions)} د.ك`, `Deductions and advances: KD ${kd(f.deductions)}`],
        [`الصافي المستلم: ${kd(total)} د.ك`, `Net received: KD ${kd(total)}`],
        ['أقر باستلام المبلغ أعلاه كاملاً.', 'I confirm I received the amount above in full.'],
      ],
      note: est.full ? `تقدير داخلي حسب المادتين 51 و53: المكافأة الكاملة حوالي ${kd(est.full)} د.ك${est.share < 1 ? `، والمستحق للاستقالة حوالي ${kd(est.due)} د.ك` : ''}. يتأكد مع المحامي قبل الدفع.` : null,
      sign: [['توقيع الموظف', 'Employee signature'], ['عن الشركة', 'For the company']],
    }
  }
  return base
}
