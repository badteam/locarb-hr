import { useEffect, useState } from 'react'
import { useLang } from '../lib/i18n.jsx'
import Icon from './Icon.jsx'
import { PUSH_READY, PLATFORM, isStandalone, pushState, enablePush, canPromptInstall, onInstallable, promptInstall } from '../lib/push.js'

// Bar above the bottom menu on phones until the employee has (1) saved the site as an app on the home screen and
// (2) turned notifications on. Each step opens a picture guide for his phone (Android / iPhone) in his language.
// "Later" hides it for one day only: it keeps coming back until both are done.

const UA = typeof navigator !== 'undefined' ? navigator.userAgent : ''
const IN_APP = /Instagram|FBAN|FBAV|Snapchat|TikTok|Line\/|WhatsApp|; wv\)/i.test(UA)
const IOS_OTHER = PLATFORM === 'ios' && /CriOS|FxiOS|EdgiOS/i.test(UA)   // Chrome/Firefox on iPhone can't add to home screen as an app

const T = {
  install_q: { ar: 'نزّل تطبيق لوكارب على جوالك', en: 'Get the LoCarb app on your phone', ne: 'फोनमा LoCarb एप राख्नुहोस्', hi: 'अपने फ़ोन पर LoCarb ऐप लगाएँ' },
  install_sub: { ar: 'يوصلك تذكير البصمة، تغيير دوامك ومهامك، رصيدك، ورسائلنا', en: 'Get punch reminders, schedule and task changes, your balance, and our messages', ne: 'हाजिरी सम्झना, तालिका र कामको परिवर्तन, ब्यालेन्स र हाम्रा सन्देश पाउनुहोस्', hi: 'हाज़िरी याद, शेड्यूल व काम में बदलाव, आपका बैलेंस और हमारे संदेश पाएँ' },
  notif_q: { ar: 'شغّل التنبيهات', en: 'Turn on notifications', ne: 'सूचना सक्रिय गर्नुहोस्', hi: 'सूचनाएँ चालू करें' },
  notif_sub: { ar: 'عشان نتواصل معاك وتتواصل معانا على طول', en: 'So we can stay in touch with you all the time', ne: 'ताकि हामी सधैं सम्पर्कमा रहौं', hi: 'ताकि हम हमेशा संपर्क में रहें' },
  how: { ar: 'كيف؟', en: 'How?', ne: 'कसरी?', hi: 'कैसे?' },
  install: { ar: 'ثبّت', en: 'Install', ne: 'इन्स्टल', hi: 'इंस्टॉल' },
  turn_on: { ar: 'شغّل', en: 'Turn on', ne: 'सक्रिय', hi: 'चालू' },
  later: { ar: 'بعدين', en: 'Later', ne: 'पछि', hi: 'बाद में' },
  done: { ar: 'تمام ✓', en: 'Done ✓', ne: 'भयो ✓', hi: 'हो गया ✓' },
  close: { ar: 'فهمت', en: 'Got it', ne: 'बुझें', hi: 'समझ गया' },
  copy: { ar: 'انسخ الرابط', en: 'Copy link', ne: 'लिङ्क कपी गर्नुहोस्', hi: 'लिंक कॉपी करें' },
  copied: { ar: 'انسخ ✓', en: 'Copied ✓', ne: 'कपी भयो ✓', hi: 'कॉपी हो गया ✓' },
  g_android: { ar: 'على الأندرويد (Chrome)', en: 'On Android (Chrome)', ne: 'एन्ड्रोइडमा (Chrome)', hi: 'Android पर (Chrome)' },
  a1: { ar: 'اضغط على النقط الثلاث ⋮ فوق يمين الشاشة', en: 'Tap the three dots ⋮ at the top right', ne: 'माथि दायाँ तीन थोप्ला ⋮ थिच्नुहोस्', hi: 'ऊपर दाईं ओर तीन बिंदु ⋮ दबाएँ' },
  a2: { ar: 'اختار "تثبيت التطبيق" أو "إضافة إلى الشاشة الرئيسية"', en: 'Choose "Install app" or "Add to Home screen"', ne: '"Install app" वा "Add to Home screen" छान्नुहोस्', hi: '"Install app" या "Add to Home screen" चुनें' },
  a3: { ar: 'اضغط "تثبيت" — الأيقونة تطلع على شاشة جوالك', en: 'Tap "Install" — the icon appears on your home screen', ne: '"Install" थिच्नुहोस् — आइकन होम स्क्रिनमा आउँछ', hi: '"Install" दबाएँ — आइकन होम स्क्रीन पर आ जाएगा' },
  g_ios: { ar: 'على الآيفون (Safari)', en: 'On iPhone (Safari)', ne: 'आइफोनमा (Safari)', hi: 'iPhone पर (Safari)' },
  i1: { ar: 'اضغط على الثلاث نقط ••• تحت جنب شريط العنوان', en: 'Tap the three dots ••• at the bottom, next to the address bar', ne: 'तल ठेगाना पट्टीको छेउमा तीन थोप्ला ••• थिच्नुहोस्', hi: 'नीचे एड्रेस बार के पास तीन बिंदु ••• दबाएँ' },
  i2: { ar: 'اضغط "مشاركة" (Share)', en: 'Tap "Share"', ne: '"Share" थिच्नुहोस्', hi: '"Share" दबाएँ' },
  i3: { ar: 'اضغط "المزيد" (View More) عشان تطلع كل الخيارات', en: 'Tap "View More" to see all options', ne: 'सबै विकल्प हेर्न "View More" थिच्नुहोस्', hi: 'सभी विकल्प देखने के लिए "View More" दबाएँ' },
  i4: { ar: 'اختار "إضافة إلى الشاشة الرئيسية" وبعدين "إضافة" فوق', en: 'Choose "Add to Home Screen", then "Add" at the top', ne: '"Add to Home Screen" छान्नुहोस्, त्यसपछि माथि "Add"', hi: '"Add to Home Screen" चुनें, फिर ऊपर "Add"' },
  i5: { ar: 'افتح التطبيق من الأيقونة الجديدة على الشاشة (مو من Safari)', en: 'Open the app from the new icon on your home screen (not from Safari)', ne: 'होम स्क्रिनको नयाँ आइकनबाट एप खोल्नुहोस् (Safari बाट होइन)', hi: 'होम स्क्रीन के नए आइकन से ऐप खोलें (Safari से नहीं)' },
  i_old: { ar: 'لو جوالك نسخته قديمة: زر المشاركة (مربع وسهم لفوق) موجود تحت على طول، اضغطه وكمّل من خطوة 3.', en: 'Older iPhone: the Share button (square with an arrow) is right at the bottom — tap it and continue from step 3.', ne: 'पुरानो आइफोन: Share बटन (बाकस र तीर) तल नै छ — थिचेर चरण 3 बाट जारी राख्नुहोस्।', hi: 'पुराना iPhone: Share बटन (डिब्बा और तीर) नीचे ही है — दबाएँ और चरण 3 से आगे बढ़ें।' },
  ios_safari: { ar: 'لازم تفتح الرابط في Safari (المتصفح الأزرق ذي البوصلة). انسخ الرابط والصقه في Safari.', en: 'Open this link in Safari (the blue compass browser). Copy the link and paste it in Safari.', ne: 'यो लिङ्क Safari मा खोल्नुहोस्। लिङ्क कपी गरेर Safari मा टाँस्नुहोस्।', hi: 'यह लिंक Safari में खोलें। लिंक कॉपी करके Safari में पेस्ट करें।' },
  in_app: { ar: 'أنت فاتح الرابط من داخل تطبيق ثاني. افتحه في Chrome (أندرويد) أو Safari (آيفون).', en: 'You opened this inside another app. Open it in Chrome (Android) or Safari (iPhone).', ne: 'तपाईंले अर्को एप भित्र खोल्नुभयो। Chrome (एन्ड्रोइड) वा Safari (आइफोन) मा खोल्नुहोस्।', hi: 'आपने इसे किसी दूसरे ऐप के अंदर खोला है। Chrome (Android) या Safari (iPhone) में खोलें।' },
  n_title: { ar: 'تشغيل التنبيهات', en: 'Turning on notifications', ne: 'सूचना सक्रिय गर्ने', hi: 'सूचनाएँ चालू करना' },
  n1: { ar: 'اضغط "شغّل" تحت', en: 'Tap "Turn on" below', ne: 'तल "सक्रिय" थिच्नुहोस्', hi: 'नीचे "चालू" दबाएँ' },
  n2: { ar: 'يطلع لك سؤال من الجوال: اضغط "سماح" (Allow)', en: 'Your phone asks: tap "Allow"', ne: 'फोनले सोध्छ: "Allow" थिच्नुहोस्', hi: 'फ़ोन पूछेगा: "Allow" दबाएँ' },
  denied_android: { ar: 'التنبيهات مقفولة. اضغط مطوّل على أيقونة التطبيق ← معلومات التطبيق ← الإشعارات ← سماح. (أو من Chrome: ⋮ ← الإعدادات ← إعدادات المواقع ← الإشعارات)', en: 'Notifications are blocked. Long-press the app icon → App info → Notifications → Allow. (Or Chrome ⋮ → Settings → Site settings → Notifications)', ne: 'सूचना बन्द छ। एप आइकन लामो थिच्नुहोस् → App info → Notifications → Allow।', hi: 'सूचनाएँ बंद हैं। ऐप आइकन को देर तक दबाएँ → App info → Notifications → Allow।' },
  denied_ios: { ar: 'التنبيهات مقفولة. افتح الإعدادات ← الإشعارات ← LoCarb HR ← فعّل "السماح بالإشعارات".', en: 'Notifications are blocked. Open Settings → Notifications → LoCarb HR → turn on "Allow Notifications".', ne: 'सूचना बन्द छ। Settings → Notifications → LoCarb HR → "Allow Notifications" सक्रिय गर्नुहोस्।', hi: 'सूचनाएँ बंद हैं। Settings → Notifications → LoCarb HR → "Allow Notifications" चालू करें।' },
}

export default function InstallBar() {
  const { lang } = useLang()
  const tx = (k) => T[k]?.[lang] || T[k]?.ar
  const [push, setPush] = useState(null)
  const [installable, setInstallable] = useState(canPromptInstall())
  const [guide, setGuide] = useState(false)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [hidden, setHidden] = useState(() => { try { return Number(localStorage.getItem('installbar_later') || 0) > Date.now() } catch { return false } })
  const standalone = isStandalone()

  useEffect(() => { if (PUSH_READY) pushState().then(setPush); return onInstallable(setInstallable) }, [])
  // the punch button sends this when check-in is held for notifications: show the guide even after "Later"
  useEffect(() => {
    const open = () => { setHidden(false); pushState().then(setPush); setGuide(true) }
    window.addEventListener('locarb:push-guide', open)
    return () => window.removeEventListener('locarb:push-guide', open)
  }, [])

  const phone = PLATFORM === 'android' || PLATFORM === 'ios'
  // step 1: get the app on the home screen. step 2 (once phone notifications are live): turn them on
  const step = !standalone ? 'install' : PUSH_READY && push && push !== 'on' && push !== 'unsupported' ? 'notify' : null
  if (!phone || !step || hidden) return null

  const later = () => { try { localStorage.setItem('installbar_later', String(Date.now() + 864e5)) } catch { /* ignore */ } setHidden(true) }
  const primary = async () => {
    if (step === 'install') { if (installable && await promptInstall()) return; setGuide(true); return }
    if (push === 'denied') { setGuide(true); return }
    setBusy(true)
    try { setPush(await enablePush()) } catch (e) { if (e.message === 'denied') setPush('denied'); setGuide(true) }
    setBusy(false)
  }
  const copy = async () => { try { await navigator.clipboard.writeText(window.location.origin + import.meta.env.BASE_URL); setCopied(true) } catch { /* ignore */ } }

  return <>
    <div className="install-bar no-print">
      <Icon name={step === 'install' ? 'download' : 'bell'} />
      <div className="grow" style={{ minWidth: 0 }}>
        <strong>{tx(step === 'install' ? 'install_q' : 'notif_q')}</strong>
        <div className="sub" style={{ fontSize: 12 }}>{tx(step === 'install' ? 'install_sub' : 'notif_sub')}</div>
      </div>
      <button className="btn primary" disabled={busy} onClick={primary}>{step === 'install' ? (installable ? tx('install') : tx('how')) : tx('turn_on')}</button>
      <button className="icon-btn" aria-label={tx('later')} onClick={later}><Icon name="x" size={18} /></button>
    </div>

    {guide && <div className="overlay" onClick={(e) => e.target === e.currentTarget && setGuide(false)}>
      <div className="sheet" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {step === 'install' && IN_APP && <div className="warn">{tx('in_app')}</div>}
        {step === 'install' && IOS_OTHER && <div className="warn">{tx('ios_safari')}</div>}
        {step === 'install' && (IN_APP || IOS_OTHER) && <button className="btn" onClick={copy}>{copied ? tx('copied') : tx('copy')}</button>}

        {step === 'install' && PLATFORM === 'android' && <>
          <strong style={{ fontSize: 17 }}>{tx('g_android')}</strong>
          <Steps items={[[tx('a1'), <Mock key="1" kind="android-menu" />], [tx('a2'), <Mock key="2" kind="android-item" />], [tx('a3'), <Mock key="3" kind="home" />]]} />
        </>}
        {step === 'install' && PLATFORM === 'ios' && <>
          <strong style={{ fontSize: 17 }}>{tx('g_ios')}</strong>
          <Steps items={[[tx('i1'), <Mock key="1" kind="ios-dots" />], [tx('i2'), <Mock key="2" kind="ios-share-item" />], [tx('i3'), <Mock key="3" kind="ios-more" />], [tx('i4'), <Mock key="4" kind="ios-item" />], [tx('i5'), <Mock key="5" kind="home" />]]} />
          <div className="sub">{tx('i_old')}</div>
        </>}

        {step === 'notify' && <>
          <strong style={{ fontSize: 17 }}>{tx('n_title')}</strong>
          {push === 'denied'
            ? <div className="warn">{tx(PLATFORM === 'ios' ? 'denied_ios' : 'denied_android')}</div>
            : <Steps items={[[tx('n1'), null], [tx('n2'), <Mock key="a" kind="allow" />]]} />}
        </>}
        <button className="btn primary block" onClick={() => setGuide(false)}>{tx('close')}</button>
      </div>
    </div>}
  </>
}

function Steps({ items }) {
  return <ol className="guide-steps">{items.map(([text, pic], i) => <li key={i}><span className="guide-n">{i + 1}</span><div className="grow"><div>{text}</div>{pic}</div></li>)}</ol>
}

// tiny drawings of what the phone shows, so people who don't read well still recognise the button
function Mock({ kind }) {
  if (kind === 'android-menu') return <div className="mock mock-bar ltr"><span className="mock-url">locarb…</span><span className="mock-hl">⋮</span></div>
  if (kind === 'android-item') return <div className="mock mock-menu ltr"><div>New tab</div><div>Bookmarks</div><div className="mock-hl-row">📲 Install app / Add to Home screen</div><div>Settings</div></div>
  if (kind === 'ios-dots') return <div className="mock mock-bar ltr"><span>‹</span><span className="mock-url" style={{ textAlign: 'center' }}>locarb…</span><span className="mock-hl">•••</span></div>
  if (kind === 'ios-share-item') return <div className="mock mock-menu ltr"><div className="mock-hl-row">⬆︎ Share</div><div>Add to Favorites</div><div>New Tab</div></div>
  if (kind === 'ios-more') return <div className="mock mock-menu ltr"><div style={{ display: 'flex', gap: 14 }}><span>Copy</span><span>Add Bookmark</span><span className="mock-hl">⌄ View More</span></div></div>
  if (kind === 'ios-item') return <div className="mock mock-menu ltr"><div>Add to Reading List</div><div className="mock-hl-row">⊞ Add to Home Screen</div><div>Find on Page</div></div>
  if (kind === 'allow') return <div className="mock mock-menu ltr" style={{ textAlign: 'center' }}><div>Allow notifications?</div><div className="row" style={{ justifyContent: 'center', gap: 16 }}><span>Block</span><span className="mock-hl">Allow</span></div></div>
  return <div className="mock ltr" style={{ display: 'flex', gap: 10, alignItems: 'center' }}><img src={import.meta.env.BASE_URL + 'icon-192.png'} alt="" style={{ width: 40, height: 40, borderRadius: 10 }} /><span>LoCarb HR</span></div>
}
