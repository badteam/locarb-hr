import { supabase, errMsg } from './supabase'
import { registerNames } from './i18n.jsx'

export const kwd = (n) => (n == null || n === '' ? '—' : Number(n).toFixed(3))
export const qtyFmt = (n) => {
  if (n == null) return '—'
  const v = Number(n)
  return Number.isInteger(v) ? String(v) : v.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
}

export const MOVE_KIND = {
  purchase: ['ok', 'فاتورة مورد'],
  transfer_out: ['amber', 'صرف لفرع'],
  transfer_in: ['ok', 'استلام من المطبخ'],
  waste: ['red', 'تالف'],
  count_adjust: ['gray', 'تعديل جرد'],
  opening: ['gray', 'رصيد افتتاحي'],
  manual: ['gray', 'تعديل يدوي'],
  production_use: ['amber', 'صرف للتصنيع'],
  production_out: ['ok', 'ناتج تصنيع'],
  consumption: ['amber', 'استهلاك مطبخ الاشتراكات'],
}

export const INVOICE_STATUS = {
  draft: ['gray', 'مسودة'],
  reading: ['amber', 'جاري القراءة'],
  review: ['amber', 'تنتظر المراجعة'],
  approved: ['ok', 'تمت المراجعة'],
  rejected: ['red', 'مرفوضة'],
  failed: ['red', 'ما انقرت'],
}

// where an invoice is in the receive -> review -> pay flow
export const invoiceStage = (v) => {
  if (v.status === 'approved') return 'approved'
  if (v.status === 'rejected') return 'rejected'
  if (v.status === 'reading') return 'reading'
  return v.received_at ? 'review' : 'receive'
}
export const STAGE = {
  receive: ['amber', 'تنتظر الاستلام'],
  reading: ['amber', 'جاري القراءة'],
  review: ['blue', 'تنتظر مراجعة المحاسب'],
  approved: ['ok', 'تمت المراجعة'],
  rejected: ['red', 'مرفوضة'],
}
export const PAY_STATUS = { unpaid: ['red', 'غير مدفوعة'], partial: ['amber', 'مدفوعة جزئياً'], paid: ['ok', 'مدفوعة'] }
export const PAY_METHOD = { cash: 'كاش', transfer: 'تحويل بنكي', cheque: 'شيك', knet: 'كي نت', link: 'رابط دفع', other: 'أخرى' }
export const ISSUES = {
  none: ['تمام', ''],
  short: ['ناقص', 'وصل أقل من المكتوب، وندفع بس على اللي وصل'],
  return: ['مرتجع', 'رجعناه للمورد. اكتب كم خلّيت عندك (غالباً صفر)'],
  free: ['مجاني', 'فيه مشكلة بس المورد قال خلّوه. يدخل المخزون بتكلفة صفر'],
  discount: ['خصم', 'فيه مشكلة والمورد نزّل السعر. اكتب السعر الجديد'],
}
// what we owe for one line, and the qty that goes to stock
export const lineRecv = (l) => (l.received_qty === '' || l.received_qty == null ? Number(l.qty) || 0 : Number(l.received_qty) || 0)
export const lineCharge = (l) => (l.issue === 'free' ? 0 : l.charge_price === '' || l.charge_price == null ? Number(l.unit_price) || 0 : Number(l.charge_price) || 0)
export const linePayable = (l) => lineRecv(l) * lineCharge(l)

export const ORDER_STATUS = {
  submitted: ['amber', 'تنتظر المطبخ'],
  dispatched: ['ok', 'في الطريق'],
  received: ['gray', 'انستلمت'],
  rejected: ['red', 'مرفوضة'],
  cancelled: ['gray', 'ملغية'],
}

export const pctChange = (now, prev) => (prev && Number(prev) > 0 ? ((Number(now) - Number(prev)) / Number(prev)) * 100 : null)

let lookupsCache = null
export async function loadLookups(force = false) {
  if (lookupsCache && !force) return lookupsCache
  const [c, u, b, s] = await Promise.all([
    supabase.from('inv_categories').select('id,name,name_en,sort_order').order('sort_order').order('name'),
    supabase.from('inv_units').select('id,name,name_en').order('name'),
    supabase.from('branches').select('*').order('is_central_kitchen', { ascending: false }).order('name'),
    supabase.from('suppliers').select('id,name,phone,active').order('name'),
  ])
  lookupsCache = { categories: c.data || [], units: u.data || [], branches: (b.data || []).filter((x) => x.active !== false), suppliers: s.data || [] }
  registerNames([...lookupsCache.categories, ...lookupsCache.units, ...lookupsCache.branches])
  lookupsCache.kitchen = lookupsCache.branches.find((x) => x.is_central_kitchen) || lookupsCache.branches[0]
  // places that actually keep stock (the main office does not)
  lookupsCache.stockBranches = lookupsCache.branches.filter((x) => x.holds_stock !== false)
  return lookupsCache
}
export const clearLookups = () => { lookupsCache = null }

export const invErr = (e) => {
  const m = e?.message || String(e)
  if (m.includes('not allowed to approve branch')) return 'ما عندك صلاحية الموافقة على طلبات الفروع' + ' (#E-301)'
  if (m.includes('request is not open')) return 'الطلب هذا انقفل من قبل' + ' (#E-302)'
  if (m.includes('every line needs')) return 'كل سطر لازم يكون مربوط بصنف وفيه كمية' + ' (#E-303)'
  if (m.includes('needs a supplier')) return 'اختار المورد أول' + ' (#E-304)'
  if (m.includes('not allowed to approve')) return 'ما عندك صلاحية الموافقة على الفواتير' + ' (#E-305)'
  if (m.includes('is not open')) return 'الفاتورة هذي انقفلت من قبل' + ' (#E-306)'
  if (m.includes('no lines')) return 'الفاتورة ما فيها أصناف' + ' (#E-307)'
  if (m.includes('row-level security')) return 'ما عندك صلاحية لهذا الإجراء' + ' (#E-308)'
  if (m.includes('order has no quantities')) return 'اكتب كمية لصنف واحد على الأقل' + ' (#E-309)'
  if (m.includes('cannot order from itself')) return 'المطبخ المركزي ما يطلب من نفسه. اختار الفرع' + ' (#E-310)'
  if (m.includes('not allowed to order')) return 'ما عندك صلاحية تطلب لهالفرع' + ' (#E-311)'
  if (m.includes('nothing to send')) return 'كل الكميات صفر. لو ما فيه شي ينرسل، ارفض الطلب' + ' (#E-312)'
  if (m.includes('not on the way')) return 'الطلب ما انرسل للحين' + ' (#E-313)'
  if (m.includes('duplicate invoice')) return 'الفاتورة هذي مدخلة من قبل لنفس المورد بنفس الرقم: ' + (m.split('duplicate invoice')[1] || '').trim() + ' (#E-314)'
  if (m.includes('already received')) return 'البضاعة هذي انستلمت من قبل' + ' (#E-315)'
  if (m.includes('not allowed to receive')) return 'ما عندك صلاحية استلام البضاعة' + ' (#E-316)'
  if (m.includes('choose where the goods')) return 'اختار وين استلمت البضاعة' + ' (#E-317)'
  if (m.includes('received invoice cannot be deleted')) return 'الفاتورة انستلمت ودخلت المخزون، ما تنمسح. ارفضها بدال الحذف عشان تطلع كمياتها' + ' (#E-318)'
  if (m.includes('line already in stock')) return 'السطر هذا دخل المخزون. خلّ الكمية المستلمة صفر بدال ما تمسحه' + ' (#E-319)'
  if (m.includes('receipt already filed')) return 'الوصل هذا مرفوع من قبل' + ' (#E-321)'
  if (m.includes('receipt looks like another')) return 'فيه وصل يشبهه. تأكد إنه مو نفسه' + ' (#E-322)'
  if (m.includes('receipt split changed')) return 'الفواتير تغيرت من شوي. راجع التوزيع من جديد' + ' (#E-323)'
  if (m.includes('does not add up') || m.includes('receipt split is wrong')) return 'التوزيع ما يساوي مبلغ الوصل' + ' (#E-324)'
  if (m.includes('receipt date is in the future')) return 'تاريخ الوصل بعد اليوم. تأكد منه' + ' (#E-325)'
  if (m.includes('duplicate key')) return 'موجود من قبل' + ' (#E-320)'
  return errMsg(e)
}

// item name in the reader's language: Arabic readers see Arabic first, everyone else English first
export const itemNames = (i, lang) => {
  const ar = i?.name_ar || i?.inv_items?.name_ar || ''
  const en = i?.name_en || i?.inv_items?.name_en || ''
  return lang === 'ar' || !en ? [ar, en] : [en, ar]
}

// where an item's nutrition numbers came from, as a short badge
export function nutSource(src) {
  const s = String(src || '')
  if (s.startsWith('تقدير')) return { label: 'تقديري', cls: 'amber' }
  if (s.startsWith('ورقة')) return { label: 'من المورد', cls: 'ok' }
  if (s.startsWith('إدخال يدوي')) return { label: 'يدوي', cls: 'gray' }
  if (s.startsWith('ملصق')) return { label: 'من الليبل', cls: 'ok' }
  return null
}

// Items stocked by the carton/pack whose content is a known number of pieces (drinks: 30 cans a carton).
// Branches often count loose pieces: they enter cartons and pieces, and the system stores cartons.
export const packPieces = (i) => (i && i.unit !== 'حبة' && Number(i.unit_pieces) > 1 ? Number(i.unit_pieces) : 0)
// Branches count and see carton drinks in pieces (the kitchen keeps cartons). Stock is stored in cartons either way.
// -> pieces per carton when this place should see the item in pieces, else 0
// only items marked "branches count in pieces" (inv_items.branch_by_piece), e.g. drinks
export const branchPieces = (i, isKitchen) => (isKitchen || !i?.branch_by_piece ? 0 : packPieces(i))
export const toPieces = (qty, n) => {
  if (qty == null || qty === '') return qty
  const x = Number(qty) * n
  // cartons are stored to 3 decimals, so 61 cans = 2.033 cartons = 60.99: show whole pieces when that close
  return Math.abs(x - Math.round(x)) < 0.05 * Math.max(1, n / 30) ? Math.round(x) : Math.round(x * 10) / 10
}
export const packTotal = (whole, pieces, n) => {
  if ((whole === '' || whole == null) && (pieces === '' || pieces == null)) return null
  return Math.round(((Number(whole) || 0) + (n ? (Number(pieces) || 0) / n : 0)) * 1000) / 1000
}
