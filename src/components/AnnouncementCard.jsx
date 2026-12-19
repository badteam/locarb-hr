import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useLang } from '../lib/i18n.jsx'
import { pushState, enablePush, openPushGuide } from '../lib/push.js'

// Pinned messages from the management on the home (punch) page, in the employee's own language.
// Rows come from staff_announcements: the database only returns the ones meant for this employee.
// kind 'push' adds a "turn on notifications" button; once this phone has them on it says thanks instead.
const T = {
  on: { ar: '🔔 شغّل الإشعارات الحين', en: '🔔 Turn on notifications now', ne: '🔔 अहिले सूचना सक्रिय गर्नुहोस्', hi: '🔔 अभी सूचनाएँ चालू करें' },
  wait: { ar: 'لحظة…', en: 'One moment…', ne: 'एकछिन…', hi: 'एक पल…' },
  done: { ar: '✅ الإشعارات شغالة عندك، شكراً لك! ساعد زميلك يشغّلها 🤝', en: '✅ Notifications are on. Thank you! Now help a colleague turn them on 🤝', ne: '✅ तपाईंको सूचना सक्रिय छ, धन्यवाद! अब साथीलाई पनि सक्रिय गर्न मद्दत गर्नुहोस् 🤝', hi: '✅ आपकी सूचनाएँ चालू हैं, धन्यवाद! अब किसी साथी को भी चालू करने में मदद करें 🤝' },
  blocked: { ar: 'الإشعارات مقفولة في جوالك. اضغط «كيف؟» تحت وأوريك الطريقة.', en: 'Notifications are blocked on your phone. Tap "How?" below to see how to allow them.', ne: 'तपाईंको फोनमा सूचना बन्द छ। तल "कसरी?" थिच्नुहोस्।', hi: 'आपके फ़ोन पर सूचनाएँ बंद हैं। नीचे "कैसे?" दबाएँ।' },
  install: { ar: 'على الآيفون لازم تضيف التطبيق للشاشة الرئيسية أول. اضغط «كيف؟» وأوريك.', en: 'On iPhone, first add the app to your home screen. Tap "How?" to see how.', ne: 'आइफोनमा पहिले एपलाई होम स्क्रिनमा राख्नुहोस्। "कसरी?" थिच्नुहोस्।', hi: 'iPhone पर पहले ऐप को होम स्क्रीन पर जोड़ें। "कैसे?" दबाएँ।' },
  how: { ar: 'كيف؟', en: 'How?', ne: 'कसरी?', hi: 'कैसे?' },
  unsupported: { ar: 'هذا الجهاز ما يدعم الإشعارات. افتح النظام من جوالك.', en: 'This device does not support notifications. Open the system on your phone.', ne: 'यो उपकरणले सूचना समर्थन गर्दैन। फोनबाट खोल्नुहोस्।', hi: 'यह डिवाइस सूचनाएँ सपोर्ट नहीं करता। अपने फ़ोन से खोलें।' },
}

// opens the picture guide in the bottom bar (InstallBar), even if the employee pressed "later" today
const openGuide = () => { try { localStorage.removeItem('installbar_later') } catch { /* ignore */ } openPushGuide() }

export default function AnnouncementCard() {
  const { lang, dir } = useLang()
  const [rows, setRows] = useState([])
  const [push, setPush] = useState(null)
  const [busy, setBusy] = useState(false)
  const tx = (k) => T[k]?.[lang] || T[k]?.en || T[k]?.ar
  const pick = (o) => (o && (o[lang] || o.en || o.ar)) || ''

  useEffect(() => {
    let alive = true
    supabase.from('staff_announcements').select('id,kind,title_tr,body_tr,created_at').order('created_at', { ascending: false }).limit(3)
      .then(({ data }) => { if (alive) setRows(data || []) })
    pushState().then((s) => alive && setPush(s)).catch(() => alive && setPush('unsupported'))
    return () => { alive = false }
  }, [])

  if (!rows.length) return null

  const turnOn = async () => {
    if (push === 'need_install' || push === 'denied') { openGuide(); return }
    setBusy(true)
    try { setPush(await enablePush()) } catch (e) { setPush(e.message === 'denied' ? 'denied' : await pushState().catch(() => 'unsupported')); openGuide() }
    setBusy(false)
  }

  return rows.map((a) => (
    <div key={a.id} className="card" dir={dir} style={{ display: 'flex', flexDirection: 'column', gap: 10, borderInlineStart: '5px solid var(--green)', background: 'linear-gradient(90deg, rgba(46,160,90,.12), transparent)' }}>
      {pick(a.title_tr) && <strong style={{ fontSize: 18 }}>{pick(a.title_tr)}</strong>}
      <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.7 }}>{pick(a.body_tr)}</div>
      {a.kind === 'push' && (push === 'on'
        ? <div className="notice">{tx('done')}</div>
        : push === 'unsupported' ? <div className="sub">{tx('unsupported')}</div>
        : <>
          {push === 'denied' && <div className="warn">{tx('blocked')}</div>}
          {push === 'need_install' && <div className="warn">{tx('install')}</div>}
          <button className="btn primary block" disabled={busy || push === null} onClick={turnOn} style={{ fontSize: 17, padding: '12px 16px' }}>
            {busy ? tx('wait') : push === 'need_install' || push === 'denied' ? tx('how') : tx('on')}
          </button>
        </>)}
    </div>
  ))
}
