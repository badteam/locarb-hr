import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, errMsg } from '../lib/supabase'
import { useLang } from '../lib/i18n.jsx'
import { TaskCard, LISTS, ST_CSS } from './ShiftTasks.jsx'

// «مهامي اليوم»: the real shift tasks of the signed-in employee (live since 2 Jan 2027, the 5 restaurants).
// The tasks come from the punch: whoever is in the branch gets that branch's tasks for their role, at most 5, and they
// are split again on every punch in or out. Everything is checked again in shift_tasks_tick on the server.
export default function MyTasks() {
  const { tr, lang } = useLang()
  const [st, setSt] = useState(null)
  const [err, setErr] = useState('')
  const [why, setWhy] = useState('')
  const [saved, setSaved] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('shift_tasks_my')
    if (error) setErr(errMsg(error)); else { setErr(''); setSt(data) }
  }, [])
  useEffect(() => {
    load()
    const id = setInterval(load, 60000) // a colleague's punch can move a task to or from me
    return () => clearInterval(id)
  }, [load])

  const tpl = useMemo(() => Object.fromEntries((st?.templates || []).map((t) => [t.id, t])), [st])
  const runs = st?.runs || []
  const done = runs.filter((r) => r.done_at).length
  const left = runs.length - done

  const saveWhy = async () => {
    if (why === '') return
    const { error } = await supabase.rpc('shift_tasks_reason', { p_reason: Number(why) })
    if (error) setErr(errMsg(error)); else setSaved(true)
  }

  let body
  if (!st) body = <div className="st-cheer">{err || tr('لحظة…')}</div>
  else if (!st.on) body = <div className="st-cheer">{tr('مهام الشفت ما بدت في فرعك للحين.')}</div>
  else if (st.out) body = <div className="st-cheer">{tr('سجّلت خروج. شكراً على شغلك اليوم.')}</div>
  else if (!st.punched) body = (
    <div className="st-cheer">{tr('ما بصمت للحين. المهام تطلع بعد البصمة.')}
      <div style={{ marginTop: 8 }}><Link className="btn primary" to="/">{tr('روح للبصمة')}</Link></div>
    </div>)
  else body = (
    <>
      <div className="st-cheer">{runs.length === 0 ? tr('ما عندك مهام في هذا الشفت.') : left === 0 ? tr('يعطيك العافية، خلصت كل مهامك.') : left === 1 ? tr('باقي لك مهمة وحدة بس.') : tr('باقي {n} مهام، كمّل.', { n: left })}</div>
      {runs.map((r, i) => tpl[r.template_id] && (
        <TaskCard key={r.id} r={r} t={tpl[r.template_id]} n={i + 1} tr={tr} lang={lang} me={st.me} active reload={load} step={0}
          live={{ day: st.day, branch: st.branch_en || st.branch }} />
      ))}
      {left > 0 && (
        <div className="st-task">
          <label className="field"><span>{tr('باقي عندك مهام. ليش ما خلصت؟')}</span>
            <select className="input" value={why} onChange={(e) => { setWhy(e.target.value); setSaved(false) }}>
              <option value="">{tr('اختر')}</option>
              {LISTS.leftWhy.map((x, k) => <option key={k} value={k}>{tr(x)}</option>)}
            </select></label>
          <button type="button" className="btn" disabled={why === ''} onClick={saveWhy}>{tr('احفظ السبب')}</button>
          {saved && <p className="sub">{tr('تمام، انحفظ السبب.')}</p>}
          <p className="sub">{tr('الخروج من زر البصمة مثل العادة. اختر السبب قبل لو باقي عندك مهام.')}</p>
        </div>
      )}
      {st.alerts && (
        <div className="st-task">
          <b>{tr('تنبيهات الشفت')}</b>
          {st.alerts.length === 0 ? <p className="sub">{tr('ما فيه تنبيهات للحين.')}</p>
            : st.alerts.map((a) => <p key={a.id} className={'st-alert ' + a.level} dir="rtl" lang="ar">{a.body}</p>)}
        </div>
      )}
      {err && <p className="error">{err}</p>}
    </>)

  return (
    <div className="page st-page">
      <style>{ST_CSS}</style>
      <div className="st-phone" style={{ maxWidth: 520, margin: '0 auto', width: '100%', border: 0, borderRadius: 18 }}>
        <div className="st-ph-top">
          <b>{tr('مهامي اليوم')}</b>
          {st?.punched && st?.branch && <div className="sub">{st.covering ? tr('تغطي اليوم في {b}', { b: lang === 'ar' ? st.branch : st.branch_en || st.branch }) : lang === 'ar' ? st.branch : st.branch_en || st.branch}</div>}
          {st?.punched && runs.length > 0 && <>
            <div className="sub">{tr('خلصت {a} من {b}', { a: done, b: runs.length })}</div>
            <div className="st-prog"><i style={{ width: `${runs.length ? done / runs.length * 100 : 0}%` }} /></div>
          </>}
        </div>
        <div className="st-ph-body" style={{ maxHeight: 'none' }}>{body}</div>
      </div>
    </div>
  )
}

// the small card on the home screen, under the punch button
export function MyTasksCard() {
  const { tr } = useLang()
  const [b, setB] = useState(null)
  useEffect(() => { supabase.rpc('shift_tasks_badge').then(({ data }) => setB(data || null)) }, [])
  if (!b?.on) return null
  return (
    <Link to="/my-tasks" className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, textDecoration: 'none' }}>
      <b>{tr('مهامي اليوم')}</b>
      <span className="chip">{b.left > 0 ? tr('باقي {n}', { n: b.left }) : tr('افتح')}</span>
    </Link>
  )
}

// 2 Jan 2027: many staff are signed in here but forgot their password, so the new portal (locarbkw.com/my) asks for one.
// This opens the portal already signed in, with a new session of its own (portal-handoff, app 'portal').
export function PortalCard() {
  const { tr } = useLang()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const go = async () => {
    setBusy(true); setErr('')
    try {
      const { data: s, error } = await supabase.functions.invoke('portal-handoff', { body: { app: 'portal' } })
      if (error || !s?.access_token) throw new Error('handoff')
      const hash = `access_token=${encodeURIComponent(s.access_token)}&refresh_token=${encodeURIComponent(s.refresh_token)}&expires_in=${s.expires_in}&expires_at=${s.expires_at}&token_type=bearer&type=magiclink`
      location.href = `https://locarbkw.com/my/#${hash}`
    } catch { setErr(tr('ما قدرت أفتح البوابة. جرّب مرة ثانية.')); setBusy(false) }
  }
  return (
    <div className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <div><b>{tr('بوابة لوكارب الجديدة')}</b><div className="sub">{err || tr('تدخل بدون كلمة سر من هنا.')}</div></div>
      <button className="btn primary" disabled={busy} onClick={go}>{busy ? tr('لحظة…') : tr('افتح')}</button>
    </div>
  )
}
