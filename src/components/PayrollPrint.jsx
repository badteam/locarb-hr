import { useState } from 'react'

const money = (n) => Number(n || 0).toFixed(3)
const T = {
  ar: { title: 'كشف رواتب', name: 'الموظف', basic: 'الأساسي', permit: 'إذن العمل', allow: 'بدلات', ot: 'إضافي', plus: 'زيادة', minus: 'خصم', adv: 'قسط سلفة', left: 'باقي السلف', abs: 'غياب', late: 'تأخير', out: 'نسيان بصمة', warn: 'إنذارات', kudo: 'امتيازات', how: 'الدفع', net: 'الصافي', cash: 'كاش', knet: 'كي نت', total: 'المجموع', draft: 'مسودة', approved: 'معتمد', sign: 'التوقيع', min: 'د' },
  en: { title: 'Payroll', name: 'Employee', basic: 'Basic', permit: 'Work permit', allow: 'Allowances', ot: 'Overtime', plus: 'Additions', minus: 'Deductions', adv: 'Advance', left: 'Advance left', abs: 'Absent', late: 'Late', out: 'Missed punch', warn: 'Warnings', kudo: 'Rewards', how: 'Paid by', net: 'Net', cash: 'Cash', knet: 'K-Net', total: 'Total', draft: 'Draft', approved: 'Approved', sign: 'Signature', min: 'min' },
}
// the month on paper, in Arabic or English
export default function PayrollPrint({ rows, period, onBack }) {
  const [lang, setLang] = useState('ar')
  const t = T[lang], list = rows.filter((r) => r.slip)
  const sum = (f) => money(list.reduce((s, r) => s + Number(f(r) || 0), 0))
  const month = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-KW' : 'en-GB', { month: 'long', year: 'numeric', numberingSystem: 'latn' }).format(new Date(period))
  const cut = (s) => Number(s.late_deduction) + Number(s.absence_deduction) + Number(s.unpaid_leave_deduction)
  return (
    <div>
      <div className="page-head no-print"><button className="btn" onClick={onBack}>رجوع</button>
        <div className="row"><div className="chips">{[['ar', 'عربي'], ['en', 'English']].map(([k, l]) => <button key={k} className={'chip' + (lang === k ? ' on' : '')} onClick={() => setLang(k)}>{l}</button>)}</div>
          <button className="btn primary" onClick={() => window.print()}>طباعة / PDF</button></div></div>
      <div className="card payroll-print" dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang}>
        <style>{'@media print { @page { size: A4 landscape; margin: 8mm } }'}</style>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}><strong style={{ fontSize: 18, color: 'var(--green)' }}>LoCarb · {t.title} · {month}</strong>
          <span className="sub">{list.every((r) => r.slip.status === 'approved') ? t.approved : t.draft}</span></div>
        <div className="table-wrap"><table>
          <thead><tr>{[t.name, t.basic, t.permit, t.allow, t.ot, t.plus, t.minus, t.abs, t.late, t.adv, t.left, t.out, t.warn, t.kudo, t.how, t.net, t.sign].map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{list.map((r) => { const s = r.slip; return (
            <tr key={r.employee_id}><td>{lang === 'en' && r.name_en ? r.name_en : r.name}</td><td className="num">{money(s.basic_salary)}</td><td className="num">{r.permit_salary != null ? money(r.permit_salary) : '—'}</td><td className="num">{money(s.allowances_total)}</td><td className="num">{money(s.overtime_total)}</td>
              <td className="num">{money(r.bonus)}</td><td className="num">{money(r.deduction)}</td><td className="num">{s.absence_days ? `${s.absence_days} / ${money(s.absence_deduction)}` : '—'}</td><td className="num">{s.late_minutes ? `${s.late_minutes} ${t.min} / ${money(s.late_deduction)}` : '—'}</td>
              <td className="num">{money(r.advance)}</td><td className="num">{money(r.advance_left)}</td><td className="num">{r.missed_out || '—'}</td><td className="num">{r.warnings || '—'}</td><td className="num">{r.rewards || '—'}</td><td>{t[r.pay_method] || '—'}</td><td className="num"><strong>{money(s.net_salary)}</strong></td><td /></tr>) })}
            <tr><td><strong>{t.total} ({list.length})</strong></td><td className="num">{sum((r) => r.slip.basic_salary)}</td><td /><td className="num">{sum((r) => r.slip.allowances_total)}</td><td className="num">{sum((r) => r.slip.overtime_total)}</td><td className="num">{sum((r) => r.bonus)}</td><td className="num">{sum((r) => r.deduction)}</td>
              <td className="num" colSpan={2}>{sum((r) => cut(r.slip))}</td><td className="num">{sum((r) => r.advance)}</td><td className="num">{sum((r) => r.advance_left)}</td><td colSpan={4} /><td className="num"><strong>{sum((r) => r.slip.net_salary)}</strong></td><td /></tr></tbody>
        </table></div>
        <div className="row sub" style={{ gap: 20, marginTop: 10 }}>{['cash', 'knet'].map((k) => <span key={k}>{t[k]}: <strong className="num">{sum((r) => (r.pay_method === k ? r.slip.net_salary : 0))}</strong></span>)}</div>
      </div>
    </div>
  )
}
