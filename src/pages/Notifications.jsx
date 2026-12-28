import { useEffect, useState, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useLang } from '../lib/i18n.jsx'
import Icon from '../components/Icon.jsx'
import Pager from '../components/Pager.jsx'
import { usePaged } from '../lib/usePaged'
import { openLink } from '../lib/links'

// linkPrefix: inside a section app (سند, GPS) only that section's notifications are listed
export default function Notifications({ linkPrefix }) {
  const { t, tn, fmtDate, lang } = useLang()
  const nav = useNavigate()
  // one page at a time from the server (older ones are a tap on "التالي" away)
  const pg = usePaged((from, to) => {
    let q = supabase.from('notifications').select('*', { count: 'exact' }).order('created_at', { ascending: false }).order('id')
    if (linkPrefix) q = q.like('link', linkPrefix + '%')
    return q.range(from, to)
  }, [linkPrefix])
  const items = pg.rows
  const [unread, setUnread] = useState(0)
  const countUnread = useCallback(() => {
    let q = supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null)
    if (linkPrefix) q = q.like('link', linkPrefix + '%')
    q.then(({ count }) => setUnread(count || 0))
  }, [linkPrefix])
  useEffect(() => { countUnread() }, [countUnread, items])
  const reload = pg.reload
  // a message from management counts as read once it has been shown here (management sees who read it)
  useEffect(() => {
    const msgs = items.filter((n) => n.kind === 'message' && !n.read_at).map((n) => n.id)
    if (!msgs.length) return
    const tm = setTimeout(() => supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', msgs)
      .then(() => window.dispatchEvent(new Event('notifications-changed'))), 2500)
    return () => clearTimeout(tm)
  }, [items])

  // employee notifications carry a kind + params so they show in the employee's language
  const text = (n) => {
    if (!n.kind) return [n.params?.title_tr?.[lang] || n.title, n.params?.tr?.[lang] || n.body]
    if (n.kind === 'message') return [t('nk_message') + (n.params?.from ? ' · ' + n.params.from : ''), n.params?.tr?.[lang] || n.params?.text || n.body]
    const p = { ...n.params, doc: tn(n.params?.doc), type: tn(n.params?.type), branch: lang === 'ar' ? n.params?.branch : (n.params?.branch_en || tn(n.params?.branch)) }
    const title = t('nk_' + n.kind)
    const bodyKey = { doc_expiring: 'nk_doc_expiring_b', doc_expired: 'nk_doc_expired_b', missed_no_punch: 'nk_missed_no_punch_b', missed_no_checkout: 'nk_missed_no_checkout_b', leave_approved: 'nk_leave_b', leave_rejected: 'nk_leave_b', notice_issued: 'nk_notice_issued_b', payslip_ready: 'nk_payslip_ready_b', doc_approved: 'nk_doc_review_b', doc_missing: 'nk_doc_review_b', doc_rejected: 'nk_doc_review_b', photo_approved: 'nk_doc_review_b', photo_rejected: 'nk_doc_review_b', roster_published: 'nk_roster_published_b', roster_changed: 'nk_roster_changed_b', shift_soon: 'nk_shift_soon_b', shift_late: 'nk_shift_late_b', shift_out: 'nk_shift_out_b', cv_request: 'nk_cv_request_b', photo_request: 'nk_photo_request_b', skills_request: 'nk_skills_request_b' }[n.kind]
    let body = bodyKey ? t(bodyKey, p) : (n.params?.text || n.body)
    if (n.params?.note) body += ' — ' + n.params.note
    return [title, body]
  }

  const markAll = async () => {
    let q = supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null)
    if (linkPrefix) q = q.like('link', linkPrefix + '%')
    await q
    window.dispatchEvent(new Event('notifications-changed')); reload()
  }
  const open = async (n) => {
    if (!n.read_at) { await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id); window.dispatchEvent(new Event('notifications-changed')) }
    if (n.link) openLink(n.link, nav)
  }

  return (
    <div style={{ maxWidth: 680, margin: '0 auto' }}>
      <div className="page-head"><h1>{t('notif_title')}</h1>{unread > 0 && <button className="btn" onClick={markAll}>{t('mark_all')}</button>}</div>
      <div className="card list" style={{ padding: '4px 14px' }}>
        {pg.loading && items.length === 0 && <div className="empty"><span className="spinner" /></div>}
        {!pg.loading && items.length === 0 && <div className="empty">{t('no_notifs')}</div>}
        {items.map((n) => {
          const [title, body] = text(n)
          return (
            <button key={n.id} className="list-item" style={{ width: '100%', background: 'none', border: 0, cursor: 'pointer', textAlign: 'start' }} onClick={() => open(n)} dir={n.kind ? undefined : 'rtl'}>
              <span className="avatar" style={{ background: n.read_at ? '#EEF1EC' : 'var(--amber-bg)', color: n.read_at ? 'var(--muted)' : 'var(--amber)' }}><Icon name="bell" /></span>
              <span className="grow">
                <div style={{ fontWeight: n.read_at ? 500 : 700 }}>{title}</div>
                <div className="sub" style={{ whiteSpace: 'pre-line' }}>{body}</div>
                <div className="sub" style={{ fontSize: 12, marginTop: 2 }}>{fmtDate(n.created_at)}</div>
              </span>
            </button>
          )
        })}
      </div>
      <Pager {...pg} />
    </div>
  )
}
