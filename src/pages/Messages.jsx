import { useCallback, useEffect, useState } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import Icon from '../components/Icon.jsx'

// رسائل للموظفين: written once in Arabic, translated by AI to English / Nepali / Hindi, delivered as a phone
// notification + in the app. Shows who read it.
const LANG_NAMES = { en: 'English', ne: 'नेपाली', hi: 'हिन्दी' }

export default function Messages() {
  const [branches, setBranches] = useState([])
  const [people, setPeople] = useState([])
  const [body, setBody] = useState('')
  const [aud, setAud] = useState('all')
  const [branch, setBranch] = useState('')
  const [picked, setPicked] = useState([])
  const [q, setQ] = useState('')
  const [tr, setTr] = useState(null)      // translations preview
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState(null)
  const [sent, setSent] = useState([])
  const [counts, setCounts] = useState({})
  const [reads, setReads] = useState(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('staff_messages').select('*').order('created_at', { ascending: false }).limit(30)
    setSent(data || [])
    if (data?.length) {
      const { data: c } = await supabase.rpc('staff_message_counts', { p_ids: data.map((m) => m.id) })
      setCounts(Object.fromEntries((c || []).map((x) => [x.msg_id, x])))
    }
  }, [])
  useEffect(() => {
    load()
    supabase.from('branches').select('id,name').eq('active', true).order('name').then(({ data }) => setBranches(data || []))
    const m = new Date().toISOString().slice(0, 10)
    supabase.rpc('roster_people', { p_from: m, p_to: m }).then(({ data }) => setPeople(data?.employees || []))
  }, [load])

  const translate = async () => {
    setBusy('tr'); setMsg(null)
    const { data, error } = await supabase.functions.invoke('translate-message', { body: { text: body } })
    setBusy('')
    if (error || !data?.tr) { setMsg({ ok: false, t: 'الترجمة ما اشتغلت (' + (data?.error || errMsg(error)) + '). تقدر ترسل بالعربي بس.' }); setTr({}); return }
    setTr(data.tr)
  }
  const send = async () => {
    setBusy('send'); setMsg(null)
    const { data, error } = await supabase.rpc('send_staff_message', { p_body: body, p_tr: { ar: body, ...(tr || {}) }, p_audience: aud, p_branch: aud === 'branch' ? branch : null, p_people: aud === 'people' ? picked : null })
    setBusy('')
    if (error) { setMsg({ ok: false, t: errMsg(error) }); return }
    setMsg({ ok: true, t: `انرسلت لـ ${data.recipients} موظف ✓` }); setBody(''); setTr(null); setPicked([]); load()
  }
  const openReads = async (m) => { const { data } = await supabase.rpc('staff_message_reads', { p_id: m.id }); setReads({ m, list: data || [] }) }
  const bname = Object.fromEntries(branches.map((b) => [b.id, b.name]))
  const ready = body.trim() && (aud !== 'branch' || branch) && (aud !== 'people' || picked.length)

  return (
    <div style={{ maxWidth: 720, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="page-head"><h1>رسائل للموظفين</h1></div>
      <div className="card form">
        <div className="chips">
          <button className={'chip' + (aud === 'all' ? ' on' : '')} onClick={() => setAud('all')}>كل الموظفين</button>
          <button className={'chip' + (aud === 'branch' ? ' on' : '')} onClick={() => setAud('branch')}>فرع</button>
          <button className={'chip' + (aud === 'people' ? ' on' : '')} onClick={() => setAud('people')}>موظفين أختارهم</button>
        </div>
        {aud === 'branch' && <select className="input" value={branch} onChange={(e) => setBranch(e.target.value)}>
          <option value="">اختار الفرع</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
        {aud === 'branch' && <div className="sub">يوصل لموظفين الفرع + أي أحد داوم فيه اليوم حسب الجدول.</div>}
        {aud === 'people' && <>
          <input className="input" placeholder="دوّر بالاسم" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="chips" style={{ maxHeight: 180, overflowY: 'auto' }}>
            {people.filter((p) => picked.includes(p.id) || (q && p.full_name.toLowerCase().includes(q.toLowerCase()))).slice(0, 40).map((p) => (
              <button key={p.id} className={'chip' + (picked.includes(p.id) ? ' on' : '')} onClick={() => setPicked((x) => x.includes(p.id) ? x.filter((y) => y !== p.id) : [...x, p.id])}>{p.full_name}</button>))}
          </div>
          <div className="sub">{picked.length} مختار</div>
        </>}
        <div className="field"><label>الرسالة (بالعربي)</label>
          <textarea className="input" rows={4} value={body} onChange={(e) => { setBody(e.target.value); setTr(null) }} placeholder="مثلاً: بكرة جرد الساعة ١٠ الصبح، الكل يكون موجود" /></div>
        {tr === null && <button className="btn" disabled={!body.trim() || busy} onClick={translate}>{busy === 'tr' ? 'جاري الترجمة…' : 'ترجم وشوف قبل الإرسال'}</button>}
        {tr && Object.keys(tr).length > 0 && <div className="card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {Object.entries(LANG_NAMES).map(([k, n]) => tr[k] ? <div key={k}><span className="sub">{n}:</span> <span dir={k === 'en' ? 'ltr' : 'ltr'}>{tr[k]}</span></div> : null)}
          <div className="sub">كل موظف يشوفها بلغته.</div>
        </div>}
        {msg && <div className={msg.ok ? 'notice' : 'error'}>{msg.t}</div>}
        <button className="btn primary block" disabled={!ready || !!busy || tr === null} onClick={send}><Icon name="chat" size={18} /> {busy === 'send' ? 'جاري الإرسال…' : 'إرسال'}</button>
        {tr === null && body.trim() && <div className="sub">ترجم أول عشان توصل لكل واحد بلغته.</div>}
      </div>

      <div className="card list" style={{ padding: '4px 14px' }}>
        <strong style={{ padding: '10px 0' }}>اللي انرسل</strong>
        {sent.length === 0 && <div className="empty">ما فيه رسائل للحين.</div>}
        {sent.map((m) => {
          const c = counts[m.id]
          return (
            <button key={m.id} className="list-item" style={{ width: '100%', background: 'none', border: 0, cursor: 'pointer', textAlign: 'start' }} onClick={() => openReads(m)}>
              <span className="grow"><div style={{ whiteSpace: 'pre-line' }}>{m.body}</div>
                <div className="sub">{new Date(m.created_at).toLocaleString('ar-KW', { numberingSystem: 'latn', timeZone: 'Asia/Kuwait', dateStyle: 'medium', timeStyle: 'short' })} · {m.audience === 'all' ? 'الكل' : m.audience === 'branch' ? bname[m.branch_id] || 'فرع' : 'موظفين مختارين'}</div></span>
              <span className={'pill ' + (c && c.read === c.total ? 'ok' : 'gray')}>قرأها {c?.read || 0}/{c?.total ?? m.recipients}</span>
            </button>)
        })}
      </div>

      {reads && <div className="overlay" onClick={(e) => e.target === e.currentTarget && setReads(null)}>
        <div className="sheet">
          <div className="sheet-head"><h2 style={{ fontSize: 18 }}>مين قرأ</h2><button className="icon-btn" aria-label="إغلاق" onClick={() => setReads(null)}><Icon name="x" /></button></div>
          <div className="sub" style={{ marginBottom: 10, whiteSpace: 'pre-line' }}>{reads.m.body}</div>
          <div className="list">{reads.list.map((r) => (
            <div key={r.employee_id} className="list-item"><span className="grow">{r.full_name}<div className="sub">{bname[r.branch_id] || ''}</div></span>
              {r.read_at ? <span className="pill ok">قرأها</span> : <span className="pill gray">ما قرأها</span>}</div>))}</div>
        </div></div>}
    </div>)
}
