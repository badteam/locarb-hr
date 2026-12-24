// Made-up papers, marked as samples, to try the screens without a real one.
const day = (back) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuwait' }).format(new Date(Date.now() - back * 864e5))
const receipt = (d) => ({ category: 'supplier_payment_receipt', is_receipt: true, currency: 'KWD', payment_state: 'done', payment_method: 'transfer', document_type: 'وصل دفع', ...d })
export const SAMPLES = [
  { id: 'r200', label: 'وصل تحويل 200', hint: 'أربع فواتير مجموعها 300', head: 'إشعار تحويل', data: receipt({ payee_name: 'خضار النموذج', total: 200, date: day(0), reference_no: 'TR-1001' }) },
  { id: 'r45', label: 'وصل رابط 45.500', hint: 'الدفعة مسجلة من قبل بدون وصل', head: 'تأكيد رابط دفع', data: receipt({ payee_name: 'ألبان المثال', total: 45.5, date: day(6), reference_no: 'LNK-2002', payment_method: 'link' }) },
  { id: 'r60', label: 'وصل باسم غريب 60', hint: 'المستفيد مو نفس اسم المورد', head: 'إشعار تحويل', data: receipt({ payee_name: 'Sample Gen. Est.', total: 60, date: day(1), reference_no: 'TR-3003' }) },
  { id: 'r90', label: 'وصل فاشل 90', hint: 'العملية ما تمت', head: 'العملية لم تتم', data: receipt({ payee_name: 'خضار النموذج', total: 90, date: day(0), reference_no: 'TR-4004', payment_state: 'failed' }) },
  { id: 'permit', label: 'إذن عمل', hint: 'معاشه 150 والأساسي 120', head: 'إذن عمل', data: { category: 'work_permit', is_work_permit: true, document_type: 'إذن عمل', holder_name: 'سالم التجريبي', permit_salary: 150, permit_no: 'WP-0001', issue_date: day(200), expiry_date: day(-165) } },
]
const made = new Map(), known = new WeakMap()
export function sampleData(blob, purpose) {
  const s = known.get(blob); if (!s) return null
  const d = { ...s.data }
  if (purpose === 'payment_receipt' && d.category === 'work_permit') d.is_receipt = false
  if (purpose === 'work_permit' && d.category !== 'work_permit') return { is_work_permit: false }
  return d
}
export const lines = (s) => { const d = s.data; return d.is_work_permit
  ? [['الاسم', d.holder_name], ['رقم الإذن', d.permit_no], ['الأجر الشهري', `${d.permit_salary.toFixed(3)} د.ك`], ['الإصدار', d.issue_date], ['الانتهاء', d.expiry_date]]
  : [['المستفيد', d.payee_name], ['المبلغ', `${d.total.toFixed(3)} د.ك`], ['التاريخ', d.date], ['رقم العملية', d.reference_no]] }
export async function samplePaper(s) {
  if (made.has(s.id)) return made.get(s.id)
  await document.fonts?.ready
  const c = document.createElement('canvas'); c.width = 900; c.height = 1100
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 900, 1100); x.direction = 'rtl'; x.textAlign = 'right'
  const font = (n, w = 400) => { x.font = `${w} ${n}px "Readex Pro Variable", system-ui, sans-serif` }
  x.save(); x.translate(450, 560); x.rotate(-0.5); x.textAlign = 'center'; x.fillStyle = '#E3E8E4'; font(150, 700); x.fillText('نموذج تجربة', 0, 0); x.restore()
  x.fillStyle = s.data.payment_state === 'failed' ? '#B3261E' : '#1F6B45'; font(58, 600); x.fillText(s.head, 830, 140)
  x.fillStyle = '#5C6B60'; font(28); x.fillText('ورقة من الخيال، مو صادرة من أي جهة', 830, 200)
  lines(s).forEach(([k, v], i) => { const y = 330 + i * 125; x.fillStyle = '#5C6B60'; font(30); x.fillText(k, 830, y); x.fillStyle = '#1B2A20'; font(42, 600); x.fillText(String(v), 830, y + 54) })
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'))
  const f = new File([blob], `${s.id}.png`, { type: 'image/png' }); known.set(f, s); made.set(s.id, f)
  return f
}
export const mark = (file, s) => known.set(file, s)
