import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useLang, LANGS } from '../lib/i18n.jsx'
import { STEPS, TXT, say } from '../lib/skillsForm.js'
import Icon from './Icon.jsx'

// Home-page card + short skills form (taps only) for staff HR asked to fill it (mostly people with no CV).
// Shown only after HR sends the request (public.request_skills_form). Answers go to employee_skill_forms
// and become the same kind of summary the CV reader makes, so the org map sees everyone.
// Progress is kept on the phone, so a closed app or a call in the middle loses nothing.
const KEY = 'skills_form_draft'
const LKEY = 'skills_form_lang'
// The form has its own language: the person's pick, else the server's guess (their own app language if they chose
// Nepali/Hindi, else by nationality: Nepal -> Nepali, Arab countries -> Arabic, others -> English), else the app's.
// Changing it here doesn't change the language of the rest of the app.

export default function SkillsCard() {
  const { lang: appLang } = useLang()
  const [picked, setPicked] = useState(() => { try { return localStorage.getItem(LKEY) } catch { return null } })
  const [st, setSt] = useState(null)       // { show, submitted }
  const [open, setOpen] = useState(false)
  const [i, setI] = useState(0)            // step index; STEPS.length = note screen
  const [a, setA] = useState(() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} } })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState(false)

  useEffect(() => { supabase.rpc('my_skills_form').then(({ data, error }) => setSt(error ? null : data)) }, [])
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(a)) } catch { /* ignore */ } }, [a])

  if (!st?.show && !done) return null

  const lang = picked || st?.lang || appLang
  const dir = lang === 'ar' ? 'rtl' : 'ltr'
  const choose = (c) => { setPicked(c); try { localStorage.setItem(LKEY, c) } catch { /* ignore */ } }
  const langRow = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span className="sub">{say(TXT.lang_q, lang)}</span>
      <div className="chips">
        {LANGS.map((l) => <button key={l.code} type="button" lang={l.code} className={'chip' + (l.code === lang ? ' on' : '')} style={{ minHeight: 44, fontSize: 15 }} onClick={() => choose(l.code)}>{l.code === lang ? '✓ ' : ''}{l.name}</button>)}
      </div>
    </div>)

  const steps = STEPS.filter((s) => !s.skipIf?.(a))
  const total = steps.length + 1
  const step = steps[i]
  const answered = step ? (step.type === 'one' ? !!a[step.key] : (a[step.key] || []).length > 0) : true

  const pick = (code) => {
    if (step.type === 'one') { setA({ ...a, [step.key]: code }); return }
    let cur = a[step.key] || []
    if (cur.includes(code)) cur = cur.filter((c) => c !== code)
    else if (code === 'none') cur = ['none']
    else cur = [...cur.filter((c) => c !== 'none'), code]
    setA({ ...a, [step.key]: cur })
  }
  const next = () => setI(Math.min(i + 1, steps.length))
  const back = () => (i === 0 ? setOpen(false) : setI(i - 1))

  const send = async () => {
    setBusy(true); setErr('')
    const answers = {}
    for (const s of steps) if (a[s.key] != null) answers[s.key] = a[s.key]
    if (a.note?.trim()) answers.note = a.note.trim().slice(0, 300)
    const { error } = await supabase.rpc('save_my_skills_form', { p_answers: answers, p_lang: lang })
    setBusy(false)
    if (error) { setErr(say(TXT.error, lang)); return }
    try { localStorage.removeItem(KEY); localStorage.removeItem(LKEY) } catch { /* ignore */ }
    setDone(true); setSt({ ...st, show: false })
  }

  if (done && !open) return null

  if (!open) return (
    <div className="card" dir={dir} lang={lang} style={{ display: 'flex', flexDirection: 'column', gap: 10, borderColor: '#2F855A', background: '#F0FFF4' }}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <Icon name="doc" />
        <div className="grow">
          <strong>{say(TXT.card_title, lang)}</strong>
          <div className="sub">{say(TXT.card_sub, lang)}</div>
        </div>
      </div>
      {langRow}
      <button className="btn block primary" onClick={() => { setOpen(true); setI(0) }}>{say(TXT.start, lang)}</button>
    </div>)

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="sheet" dir={dir} lang={lang} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {done ? (
          <>
            <strong style={{ fontSize: 18 }}>{say(TXT.done_title, lang)}</strong>
            <div className="sub">{say(TXT.done_sub, lang)}</div>
            <button className="btn block primary" onClick={() => setOpen(false)}>{say(TXT.close, lang)}</button>
          </>
        ) : (
          <>
            <div className="sheet-head" style={{ marginBottom: 0 }}>
              <span className="sub">{say(TXT.step_of, lang, { n: i + 1, m: total })}</span>
              <button className="icon-btn" aria-label="close" onClick={() => setOpen(false)}><Icon name="x" /></button>
            </div>
            <div style={{ height: 6, borderRadius: 3, background: '#E2E8E0' }}>
              <div style={{ height: 6, borderRadius: 3, background: 'var(--green)', width: `${((i + 1) / total) * 100}%`, transition: 'width .2s' }} />
            </div>
            {step ? (
              <>
                {i === 0 && langRow}
                <strong style={{ fontSize: 18, lineHeight: 1.5 }}>{say(step.q, lang)}</strong>
                <span className="sub">{say(step.type === 'one' ? TXT.pick_one : TXT.pick_many, lang)}</span>
                <div className="chips">
                  {step.options.map((op) => {
                    const on = step.type === 'one' ? a[step.key] === op.code : (a[step.key] || []).includes(op.code)
                    return <button key={op.code} type="button" className={'chip' + (on ? ' on' : '')} style={{ minHeight: 48, fontSize: 15 }} onClick={() => pick(op.code)}>{on ? '✓ ' : ''}{say(op, lang)}</button>
                  })}
                </div>
              </>
            ) : (
              <>
                <strong style={{ fontSize: 18, lineHeight: 1.5 }}>{say(TXT.note_q, lang)}</strong>
                <textarea className="input" rows={3} maxLength={300} value={a.note || ''} onChange={(e) => setA({ ...a, note: e.target.value })} style={{ height: 'auto', padding: 10 }} />
              </>
            )}
            {err && <div className="error">{err}</div>}
            <div className="grid" style={{ gridTemplateColumns: '1fr 2fr', gap: 8 }}>
              <button className="btn" onClick={back} disabled={busy}>{say(TXT.back, lang)}</button>
              {step
                ? <button className="btn primary" disabled={!answered} onClick={next}>{say(TXT.next, lang)}</button>
                : <button className="btn primary" disabled={busy} onClick={send}>{say(busy ? TXT.sending : TXT.send, lang)}</button>}
            </div>
          </>
        )}
      </div>
    </div>)
}
