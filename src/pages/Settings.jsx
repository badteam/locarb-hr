import { useEffect, useState } from 'react'
import { supabase, fmtDate, errMsg } from '../lib/supabase'
import Icon from '../components/Icon.jsx'

const TEST_MSG = {
  invalid_key: 'المفتاح غلط أو انمسح. انسخه من جديد من صفحة Anthropic.',
  no_credit: 'المفتاح صحيح، بس الحساب ما فيه رصيد. اشحن رصيد من صفحة Billing في Anthropic.',
  not_configured: 'ما فيه مفتاح محفوظ.',
}

export default function Settings() {
  const [status, setStatus] = useState(undefined)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState(null)

  useEffect(() => { supabase.rpc('app_settings_status').then(({ data }) => setStatus(data)) }, [])
  const ai = status?.anthropic_api_key

  const test = async () => {
    const { data, error } = await supabase.functions.invoke('read-invoice', { body: { test: true } })
    if (error) return { ok: false, t: 'ما قدرنا نتأكد من المفتاح. جرّب بعد شوي.' }
    return data.ok ? { ok: true, t: 'المفتاح شغال ✓ قراءة الفواتير والمستندات مفعّلة.' } : { ok: false, t: TEST_MSG[data.error] || `فيه مشكلة في المفتاح (${data.error})` }
  }

  const save = async (e) => {
    e.preventDefault(); setMsg(null)
    if (!key.trim().startsWith('sk-')) { setMsg({ ok: false, t: 'المفتاح لازم يبدأ بـ sk-ant- . تأكد إنك نسخته كامل.' }); return }
    setBusy('save')
    const { data, error } = await supabase.rpc('set_app_secret', { p_key: 'anthropic_api_key', p_value: key })
    if (error) { setMsg({ ok: false, t: errMsg(error) }); setBusy(''); return }
    setStatus(data); setKey('')
    setMsg(await test())
    setBusy('')
  }
  const runTest = async () => { setBusy('test'); setMsg(await test()); setBusy('') }
  const remove = async () => {
    if (!window.confirm('تمسح المفتاح؟ قراءة الفواتير والمستندات بتوقف لين تحط مفتاح جديد.')) return
    setBusy('del')
    const { data } = await supabase.rpc('set_app_secret', { p_key: 'anthropic_api_key', p_value: '' })
    setStatus(data); setMsg(null); setBusy('')
  }

  // ---- B2B sales feed (20 Dec 2026) ----
  const b2bKey = status?.b2b_api_key
  const b2bSync = status?.b2b_last_sync
  const [b2bLogin, setB2bLogin] = useState('')
  const [b2bVal, setB2bVal] = useState('')
  const [b2bMsg, setB2bMsg] = useState(null)
  useEffect(() => { if (status?.b2b_login) setB2bLogin(status.b2b_login) }, [status?.b2b_login])
  const B2B_ERR = {
    no_key: 'ما فيه مفتاح B2B محفوظ.',
    bad_key: 'B2B رفض الدخول. تأكد إن الإيميل هو نفس اللي تدخل فيه B2B، وإنك نسخت المفتاح كامل.',
  }
  const syncB2b = async (body) => {
    const { data, error } = await supabase.functions.invoke('b2b-sales-sync', { body })
    if (error && !data) return { ok: false, t: 'ما قدرنا نوصل لـ B2B الحين. جرّب بعد شوي.' }
    if (data?.ok && data.test) return { ok: true, t: 'الربط شغال ✓' }
    if (data?.ok) return { ok: true, t: `الربط شغال ✓ انسحبت ${data.orders} طلب من B2B (من ${data.from} لين ${data.to}).` }
    return { ok: false, t: B2B_ERR[data?.error] || `فيه مشكلة في الربط (${data?.error || 'غير معروفة'})` }
  }
  const saveB2b = async (e) => {
    e.preventDefault(); setB2bMsg(null)
    if (!b2bLogin.trim() || !b2bVal.trim()) { setB2bMsg({ ok: false, t: 'اكتب الإيميل والصق المفتاح.' }); return }
    setBusy('b2b')
    let r = await supabase.rpc('set_app_secret', { p_key: 'b2b_login', p_value: b2bLogin })
    if (!r.error) r = await supabase.rpc('set_app_secret', { p_key: 'b2b_api_key', p_value: b2bVal })
    if (r.error) { setB2bMsg({ ok: false, t: errMsg(r.error) }); setBusy(''); return }
    setB2bVal('')
    setB2bMsg(await syncB2b({ from: '2026-12-17' }))
    const { data } = await supabase.rpc('app_settings_status'); setStatus(data)
    setBusy('')
  }
  const runB2b = async () => { setBusy('b2bt'); setB2bMsg(await syncB2b({})); const { data } = await supabase.rpc('app_settings_status'); setStatus(data); setBusy('') }
  const removeB2b = async () => {
    if (!window.confirm('تمسح مفتاح B2B؟ سحب المبيعات بيوقف لين تحط مفتاح جديد.')) return
    setBusy('b2bd')
    const { data } = await supabase.rpc('set_app_secret', { p_key: 'b2b_api_key', p_value: '' })
    setStatus(data); setB2bMsg(null); setBusy('')
  }

  if (status === undefined) return <div className="center sub" style={{ minHeight: 300 }}><span className="spinner" /></div>
  if (status === null) return <div className="card empty">الإعدادات للمالك بس</div>

  return (
    <div style={{ maxWidth: 680 }}>
      <div className="page-head"><div><h1>الإعدادات</h1><div className="sub">تظهر للمالك بس</div></div></div>

      <div className="card form">
        <div className="row"><span className="avatar"><Icon name="camera" /></span>
          <div className="grow"><h2 style={{ fontSize: 18 }}>القراءة بالذكاء الاصطناعي</h2>
            <div className="sub">مفتاح واحد لكل شي: فواتير الموردين، ومستندات الموظفين، وتراخيص الفروع</div></div>
          {ai ? <span className="pill ok">مفعّل</span> : <span className="pill gray">مو مفعّل</span>}</div>

        {ai && <div className="row" style={{ background: '#F7F9F5', borderRadius: 12, padding: '10px 12px', flexWrap: 'wrap' }}>
          <span className="grow">المفتاح المحفوظ: <span className="ltr num">sk-ant-••••{ai.last4}</span>
            <div className="cell-sub">{fmtDate(ai.updated_at)}{ai.updated_by ? ` · ${ai.updated_by}` : ''}</div></span>
          <button className="btn" style={{ minHeight: 38 }} disabled={!!busy} onClick={runTest}>{busy === 'test' ? <span className="spinner" /> : null} تأكد إنه شغال</button>
          <button className="btn danger" style={{ minHeight: 38 }} disabled={!!busy} onClick={remove}>مسح</button></div>}

        <form className="form" style={{ gap: 10 }} onSubmit={save}>
          <div className="field"><label htmlFor="k">{ai ? 'تغيير المفتاح' : 'الصق المفتاح هنا'}</label>
            <input id="k" className="input ltr" style={{ textAlign: 'left' }} type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-..." value={key} onChange={(e) => setKey(e.target.value)} /></div>
          <button className="btn primary block" disabled={!key.trim() || !!busy}>{busy === 'save' ? <span className="spinner" /> : null} حفظ المفتاح</button>
        </form>
        {msg && <div className={msg.ok ? 'notice' : 'error'}>{msg.t}</div>}

        <div className="sub" style={{ lineHeight: 1.8 }}>
          تجيب المفتاح من <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com</a> ← API Keys ← Create Key.
          المفتاح ينحفظ في السيرفر بس، وما أحد يقدر يشوفه بعد الحفظ، حتى أنت. يبين بس آخر ٤ حروف منه عشان تعرفه.
        </div>
      </div>

      <div className="card form" style={{ marginTop: 16 }}>
        <div className="row"><span className="avatar"><Icon name="camera" /></span>
          <div className="grow"><h2 style={{ fontSize: 18 }}>ربط مبيعات B2B</h2>
            <div className="sub">يسحب مبيعات الفروع من B2B كل نص ساعة: الكاونتر وطلبات وكيتا وديليفرو. قراءة بس، ما يغيّر شي في B2B</div></div>
          {b2bKey ? <span className="pill ok">مربوط</span> : <span className="pill gray">مو مربوط</span>}</div>

        {b2bKey && <div className="row" style={{ background: '#F7F9F5', borderRadius: 12, padding: '10px 12px', flexWrap: 'wrap' }}>
          <span className="grow">المفتاح المحفوظ: <span className="ltr num">••••{b2bKey.last4}</span>
            <div className="cell-sub">{b2bSync ? `آخر سحب: ${fmtDate(b2bSync.at)} · ${b2bSync.ok ? `${b2bSync.orders} طلب` : 'فشل'}` : 'ما صار سحب للحين'}</div></span>
          <button className="btn" style={{ minHeight: 38 }} disabled={!!busy} onClick={runB2b}>{busy === 'b2bt' ? <span className="spinner" /> : null} اسحب الحين</button>
          <button className="btn danger" style={{ minHeight: 38 }} disabled={!!busy} onClick={removeB2b}>مسح</button></div>}

        <form className="form" style={{ gap: 10 }} onSubmit={saveB2b}>
          <div className="field"><label htmlFor="bl">إيميل الدخول في B2B</label>
            <input id="bl" className="input ltr" style={{ textAlign: 'left' }} type="email" autoComplete="off" spellCheck={false} value={b2bLogin} onChange={(e) => setB2bLogin(e.target.value)} /></div>
          <div className="field"><label htmlFor="bk">{b2bKey ? 'تغيير المفتاح' : 'الصق مفتاح B2B هنا'}</label>
            <input id="bk" className="input ltr" style={{ textAlign: 'left' }} type="password" autoComplete="off" spellCheck={false} value={b2bVal} onChange={(e) => setB2bVal(e.target.value)} /></div>
          <button className="btn primary block" disabled={!b2bVal.trim() || !!busy}>{busy === 'b2b' ? <span className="spinner" /> : null} حفظ واسحب المبيعات</button>
        </form>
        {b2bMsg && <div className={b2bMsg.ok ? 'notice' : 'error'}>{b2bMsg.t}</div>}

        <div className="sub" style={{ lineHeight: 1.8 }}>
          تجيب المفتاح من B2B: افتح <a href="https://locarb.saasmerx.com/web?debug=1" target="_blank" rel="noreferrer">B2B</a> ← اسمك فوق ← Preferences ← Account Security ← New API Key، واكتب كلمة سر B2B حقتك، وسمّه «تقارير لوكارب»، وانسخ المفتاح.
          المفتاح ينحفظ في السيرفر بس، وما أحد يقدر يشوفه بعد الحفظ. وتقدر توقفه أي وقت من نفس المكان في B2B.
        </div>
      </div>
    </div>
  )
}
