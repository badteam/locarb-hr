import { supabase } from './supabase'
import { compressImage, ext } from './docs'

// «الشؤون القانونية» — owners write everything (RLS private.is_owner()). Files go to the private bucket «legal», never to git.
// 29 Dec 2026: two permissions open it to a role: legal_view (read everything) and legal_forms (fill, save, print forms).
export function legalAccess(access) {
  const owner = !!access?.is_owner
  const perms = access?.permissions || []
  const view = owner || perms.includes('legal_view')
  const forms = owner || perms.includes('legal_forms')
  return { owner, view, forms, any: view || forms, readOnly: !owner }
}
export const AREA = {
  commercial: ['blue', 'تجاري وعدل'],
  labour: ['amber', 'عمالي وموظفين'],
  health: ['ok', 'صحة وغذاء'],
  other: ['gray', 'أمور أخرى'],
}
// the owners' boxes (Badr, 23 Dec). Closed cases live in their own box, whatever box they were in.
export const BOX = {
  municipality: 'البلدية', manpower: 'الشؤون', labour: 'عمالي', misdemeanor: 'جنح عادية',
  commercial_misdemeanor: 'جنح تجارية', traffic: 'مرور', other: 'غير مصنفة',
}
export const STATUS = {
  pre: 'قبل الرفع', filed: 'مرفوعة', hearing: 'جلسات', expert: 'عند الخبير', judgment: 'حكم', appeal: 'استئناف', execution: 'تنفيذ', closed: 'مقفلة',
}
export const FLOW = ['filed', 'hearing', 'expert', 'judgment', 'appeal', 'execution', 'closed']
export const ROLE = { plaintiff: 'لوكارب مدّعية', defendant: 'لوكارب مدّعى عليها', other: 'طرف آخر' }
export const KIND = {
  pleading: 'صحيفة / مذكرة', judgment: 'حكم', hearing: 'محضر جلسة', notice: 'إعلان / إنذار', expert: 'تقرير خبير',
  chat: 'محادثة المحامي', contract: 'عقد', invoice: 'أتعاب / فاتورة', evidence: 'دليل', other: 'ورقة',
}
export const EVENT = {
  filing: 'رفع الدعوى', hearing: 'جلسة', postponement: 'تأجيل', expert: 'الخبير', judgment: 'حكم', appeal: 'استئناف',
  execution: 'تنفيذ', update: 'تحديث', payment: 'دفعة', other: 'أخرى',
}
export const LEVEL = { high: ['red', '🔴 مهم'], medium: ['amber', '🟠 متوسط'], low: ['ok', '🟢 بسيط'] }
export const RISK = { high: ['red', 'خطر عالي'], medium: ['amber', 'خطر متوسط'], low: ['ok', 'خطر منخفض'] }

export const kd = (v) => (v === null || v === undefined || v === '' ? '—' : `${Number(v).toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} د.ك`)
export const days = (n) => (n === 1 ? 'يوم' : n === 2 ? 'يومين' : n >= 3 && n <= 10 ? `${n} أيام` : `${n} يوم`)
export const daysTo = (d) => (d ? Math.round((new Date(d) - new Date(new Date().toISOString().slice(0, 10))) / 86400000) : null)

const MAX = 25 * 1024 * 1024

// Upload one paper (image/PDF/text) to the private bucket and register it. Returns the legal_files row.
export async function uploadLegalFile(file, { batchId, caseId, employeeId }) {
  const isImg = /^image\//.test(file.type) && !/heic/i.test(file.type)
  const f = isImg ? await compressImage(file) : file
  if (f.size > MAX) throw new Error(`الملف «${file.name}» أكبر من 25 ميغا`)
  const e = /pdf/i.test(f.type) ? 'pdf' : /text\/plain/i.test(f.type) || /\.txt$/i.test(file.name) ? 'txt' : ext(f)
  const path = `${caseId || 'inbox/' + batchId}/${crypto.randomUUID()}.${e}`
  const { error } = await supabase.storage.from('legal').upload(path, f, { contentType: f.type || (e === 'txt' ? 'text/plain' : 'application/octet-stream') })
  if (error) throw error
  const { data, error: e2 } = await supabase.from('legal_files').insert({
    path, file_name: file.name, mime: f.type || null, size_bytes: f.size, batch_id: batchId, case_id: caseId || null, uploaded_by: employeeId,
  }).select('*').single()
  if (e2) throw e2
  return data
}

// A lawyer chat pasted as text (WhatsApp «export chat» text or copied lines)
export async function pasteLegalText(text, { batchId, caseId, employeeId }) {
  const { data, error } = await supabase.from('legal_files').insert({
    pasted_text: text.slice(0, 200000), kind: 'chat', file_name: 'محادثة ملصوقة', batch_id: batchId, case_id: caseId || null, uploaded_by: employeeId,
  }).select('*').single()
  if (error) throw error
  return data
}

async function callAi(body) {
  const { data, error } = await supabase.functions.invoke('legal-ai', { body })
  if (error) {
    let b = {}
    try { b = await error.context?.json() } catch { /* ignore */ }
    return { ok: false, error: b?.error || 'network' }
  }
  return data || { ok: false, error: 'network' }
}
export const readLegalFile = (fileId) => callAi({ action: 'read', file_id: fileId })
export const runCouncil = (caseId) => callAi({ action: 'analyze', case_id: caseId })

export const aiError = (e) => ({
  not_configured: 'مفتاح الذكاء الاصطناعي مو محفوظ في الإعدادات.',
  invalid_key: 'مفتاح الذكاء الاصطناعي غلط.',
  no_credit: 'رصيد الذكاء الاصطناعي خلص.',
  unreadable: 'ما قدرنا نقرأ الورقة. جرّب صورة أوضح أو PDF.',
  'owners only': 'هذا القسم للملاك بس.',
  network: 'ما وصلنا للخادم. الملف محفوظ، اضغط «أعد القراءة».',
  too_large: 'الملف كبير على القارئ. قسّمه لملفين أصغر وارفعهم.',
  busy: 'خدمة القراءة مشغولة الحين. الملف محفوظ، اضغط «أعد القراءة» بعد دقيقة.',
  no_answer: 'القارئ ما رجّع نتيجة. الملف محفوظ، اضغط «أعد القراءة».',
}[e] || 'ما قدرنا نقرأ الورقة الحين. الملف محفوظ، اضغط «أعد القراءة».')

// Papers that were saved but never sorted into a case (reading failed or stopped half way)
// Every stored paper with this name (and size for a PDF): uploading the same file again reuses it
export async function sameLegalFiles(names) {
  if (!names.length) return []
  const { data } = await supabase.from('legal_files').select('id,file_name,size_bytes,case_id,ai_status').in('file_name', names)
  return data || []
}

export async function unreadLegalFiles() {
  const { data } = await supabase.from('legal_files').select('id,file_name,size_bytes,ai_status,ai_error,created_at')
    .is('case_id', null).neq('ai_status', 'done').order('created_at', { ascending: true })
  return data || []
}

// an owner deletes a paper: the stored file first (Storage API), then its row. Its events stay, unlinked.
export async function deleteLegalFile(f) {
  if (f.path) {
    const { error } = await supabase.storage.from('legal').remove([f.path])
    if (error) return { error }
  }
  return supabase.from('legal_files').delete().eq('id', f.id)
}

// open a file for 60 seconds only (the link dies after a minute)
export async function openLegalFile(path) {
  const { data } = await supabase.storage.from('legal').createSignedUrl(path, 60)
  if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener')
}
