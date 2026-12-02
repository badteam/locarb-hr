import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import Icon from './Icon.jsx'

// "؟ شرح" on the roster page: how the roster works, a searchable list of "how do I…" questions — each with a button that
// takes you straight there — and at the bottom a box to ask anything else (answered by AI from this same guide).

export const ROSTER_FAQ = [
  { q: 'يعني إيه "مسودة" و"منشور"؟', a: 'المسودة: الجدول محفوظ بس الموظفين ما يشوفونه والبصمة ما تتأثر. أول ما تدوس "نشر الجدول" يصير منشور: كل موظف يوصله إشعار بلغته، ويشوف جدوله في صفحة "جدولي"، والبصمة تمشي على الفرع والساعات المكتوبة.', act: 'publish' },
  { q: 'إزاي أنشر الجدول للموظفين؟', a: 'فوق جنب اسم الشهر دوس "نشر الجدول". قبل النشر بيطلعلك فحص: أيام فاضية، حد شغال أكثر من 6 أيام ورا بعض، أسبوع فوق 48 ساعة، فرع ناقص ناس، أو حد عنده إجازة معتمدة ومحطوط له دوام. صلّح اللي تبيه وبعدين انشر.', act: 'publish' },
  { q: 'الجدول بيكمّل لوحده ولا لازم أعبّيه كل شهر؟', a: 'بيكمّل لوحده. كل ليلة السيستم يمد جدول كل موظف لقدّام شهرين بنفس النمط: اللي أوفه يوم ثابت في الأسبوع (مثلاً كل سبت) يفضل كده، واللي أوفه بالتاريخ (زي شيفات العارضية والجهراء: يومين في الشهر) يفضل على نفس التواريخ كل شهر، والبديل يروح يغطي مكانه تلقائي. لو غيّرت حاجة، اللي بعدها يمشي على الجديد. وأي شهر جديد يتنشر لوحده لو الشهر اللي قبله منشور.' },
  { q: 'إزاي أغيّر شفت موظف في يوم واحد؟', a: 'تأكد إن "✋ تعديل يوم" مختار في الشريط اللي فوق الجدول، ودوس على خانة الموظف في اليوم ده. تقدر تختار شفت جاهز أو تكتب الساعات بإيدك وتغيّر الفرع، وبعدين "حفظ".' },
  { q: 'إزاي أحط نفس الشفت لكذا يوم مرة واحدة؟', a: 'اختار الشفت من الشريط اللي فوق الجدول (مثلاً "صباحي" أو "أوف") وبعدين دوس أو اسحب صباعك على الأيام. ولما تخلص رجّع "✋ تعديل يوم". للأوقات الغريبة اختار "⏱ وقت مخصص".' },
  { q: 'موظف مريض أو غايب، أجيب بديل إزاي؟', a: 'دوس على خانته في اليوم ده ← اختار "مريض" أو "إجازة" أو "أوف" ← دوس "دوّر لي بديل". السيستم يجيبلك قايمة بالناس (الأوف أو الفاضي الأول، وبعدين اللي من نفس الفرع، وبعدين الأقل ساعات)، تختار واحد ويتحط مكانه في نفس الفرع والساعات، ويوصلهم إشعار.' },
  { q: 'إزاي أنقل موظف لفرع تاني؟', a: 'دوس على اسم الموظف في أول العمود ← "نقل لفرع ثاني" ← اختار الفرع وتاريخ البداية ← "انقل". لو النقل دائم علّم "وخلّه فرعه الأساسي في البروفايل". البصمة تقبله في الفرع الجديد من التاريخ ده.' },
  { q: 'غيّرت جدول يوم فات، البصمات القديمة هتتصلح؟', a: 'أيوه. لو الشهر منشور وعدّلت يوم فات (أو نقلت حد من تاريخ قديم)، السيستم يرجع يراجع بصمات الأيام دي: الفرع، التأخير، البصمة الناقصة، والساعات، ويكتبلك تحت كام يوم اتصلّح.' },
  { q: 'عندي جدول جديد في إكسل، أعمل إيه؟', a: 'ابعته للإدارة وهو يتحط في السيستم من اليوم اللي تقوله، والباقي يكمّل لوحده على النمط الجديد. ولو التغيير بسيط عدّله هنا على طول.' },
  { q: 'إزاي أشوف مين شغال النهاردة ساعة بساعة؟', a: 'دوس "اليوم" فوق (أو دوس على رقم أي يوم في رأس الجدول). هتشوف كل فرع ومين شغال كل ساعة، والساعات الناقصة.', act: 'day' },
  { q: 'إزاي أضيف أو أعدّل شفت (صباحي، مسائي...)؟', a: 'دوس "الشفتات" فوق ← تقدر تضيف شفت جديد باسمه وساعاته ولونه، أو تعدّل واحد موجود. الشفت اللي تخفيه ما يأثرش على الأيام المحطوط فيها.', act: 'templates' },
  { q: 'غلطت، أرجّع إزاي؟', a: 'دوس "↶ تراجع" فوق، وكل ضغطة بترجّع آخر تعديل. وكل خانة جواها سجل مين غيّرها وإمتى.', act: 'undo' },
  { q: 'أنزّل الجدول إكسل إزاي؟', a: 'دوس "إكسل" فوق، وينزل الشهر كله بالفروع.', act: 'export' },
  { q: 'إزاي أشوف فرع واحد بس؟', a: 'استخدم الأزرار اللي تحت اسم الشهر: "كل الفروع" أو اسم الفرع.' },
  { q: 'الألوان والكلام اللي جوه الخانات معناه إيه؟', a: 'كل لون شفت (اللون الرمادي الغامق = ساعات مخصصة). "بدل" = بيغطي مكان حد. اسم فرع صغير = شغال في فرع غير فرعه. "⚠ إجازة" = عنده إجازة معتمدة ومحطوط له دوام، لازم تصلّحها. الخانة الفاضية = ماشي على البروفايل.' },
  { q: 'البصمة بتمشي على إيه بالظبط؟', a: 'لو الشهر منشور: على فرع الموظف وساعاته في الجدول (الـ GPS على الفرع ده، والتأخير من بداية شفته). لو الشهر مسودة أو اليوم فاضي: على بروفايل الموظف زي زمان.' },
  { q: 'الموظف هيعرف جدوله منين؟', a: 'من صفحة "جدولي" في تطبيقه، ويوصله إشعار لما الجدول يتنشر أو لما يومه يتغير، وتذكير قبل الشفت. لو تحت اسمه مكتوب "ما فعّل حسابه" يعني ما يوصلوش إشعار لحد ما يفعّل.' },
  { q: 'إزاي أبعت رسالة لموظفين؟', a: 'من صفحة "رسائل للموظفين": تكتب بالعربي، ويتترجم لكل موظف بلغته، وتشوف مين قرأ.', act: 'messages' },
  { q: 'إزاي أنسخ الشهر اللي فات؟', a: 'دوس "انسخ الشهر اللي فات": بيحط نفس الأيام على نفس أيام الأسبوع في الأيام الفاضية بس. (غالباً مش محتاجها لأن الجدول بيكمّل لوحده.)' },
]

const ACT_LABEL = { publish: 'افتح النشر', day: 'افتح عرض اليوم', templates: 'افتح الشفتات', undo: 'تراجع', export: 'نزّل إكسل', messages: 'افتح الرسائل' }

export default function RosterHelp({ onClose, actions }) {
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(null)
  const [ask, setAsk] = useState('')
  const [busy, setBusy] = useState(false)
  const [reply, setReply] = useState(null)

  const list = useMemo(() => {
    const words = q.trim().split(/\s+/).filter((w) => w.length > 1)
    if (!words.length) return ROSTER_FAQ.map((f, i) => ({ ...f, i }))
    return ROSTER_FAQ.map((f, i) => ({ ...f, i, s: words.filter((w) => (f.q + ' ' + f.a).includes(w)).length })).filter((f) => f.s).sort((a, b) => b.s - a.s)
  }, [q])

  const run = (act) => {
    if (!act) return
    if (act === 'messages') { nav('/messages'); return }
    onClose(); actions[act]?.()
  }

  const send = async () => {
    const text = ask.trim(); if (!text) return
    setBusy(true); setReply(null)
    const { data, error } = await supabase.functions.invoke('roster-help', { body: { question: text, guide: ROSTER_FAQ.map((f) => ({ q: f.q, a: f.a, act: f.act || null })) } })
    setBusy(false)
    if (error || data?.error) setReply({ a: 'ما قدرت أجاوب دلوقتي. جرّب كمان شوية أو اسأل الإدارة.' })
    else setReply({ a: data.answer, act: ACT_LABEL[data.action] ? data.action : null })
  }

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet form">
        <div className="sheet-head"><h2 style={{ fontSize: 18 }}>طريقة استخدام جدول الدوام</h2>
          <button type="button" className="icon-btn" aria-label="إغلاق" onClick={onClose}><Icon name="x" /></button></div>

        <div className="notice" style={{ lineHeight: 1.8 }}>
          الفكرة باختصار: كل موظف له خانة لكل يوم (شفت / أوف / إجازة / مريض). تعدّل وأنت مرتاح، والموظفين ما يشوفوش حاجة إلا لما تدوس <b>"نشر الجدول"</b>.
          بعد النشر البصمة تمشي على الجدول، والجدول <b>يكمّل لوحده</b> كل شهر بنفس النمط لحد ما تغيّره.
        </div>

        <input className="input" placeholder="🔍 دوّر: بديل، نقل، نشر، إكسل..." value={q} onChange={(e) => setQ(e.target.value)} />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {list.map((f) => (
            <div key={f.i} className="card" style={{ padding: 0 }}>
              <button type="button" onClick={() => setOpen(open === f.i ? null : f.i)}
                style={{ width: '100%', background: 'none', border: 0, padding: '12px 14px', textAlign: 'start', cursor: 'pointer', font: 'inherit', fontWeight: 600, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <span>{f.q}</span><span aria-hidden>{open === f.i ? '−' : '+'}</span>
              </button>
              {open === f.i && <div style={{ padding: '0 14px 12px', lineHeight: 1.8 }}>
                <div>{f.a}</div>
                {f.act && <button className="btn primary" style={{ marginTop: 8 }} onClick={() => run(f.act)}>{ACT_LABEL[f.act]} ←</button>}
              </div>}
            </div>))}
          {!list.length && <div className="sub">ما لقيت سؤال قريب. اسأل تحت 👇</div>}
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 12 }}>
          <strong>عندك سؤال تاني؟</strong>
          <textarea className="input" rows={2} placeholder="اكتب سؤالك بطريقتك… مثلاً: إزاي أخلي فلان أوف يوم الخميس الجاي؟" value={ask} onChange={(e) => setAsk(e.target.value)} maxLength={500} />
          <button className="btn primary" disabled={busy || !ask.trim()} onClick={send}>{busy ? 'ثواني…' : 'اسأل'}</button>
          {reply && <div className="notice" style={{ lineHeight: 1.8 }}>
            <div style={{ whiteSpace: 'pre-wrap' }}>{reply.a}</div>
            {reply.act && <button className="btn primary" style={{ marginTop: 8 }} onClick={() => run(reply.act)}>{ACT_LABEL[reply.act]} ←</button>}
          </div>}
        </div>
      </div>
    </div>)
}
