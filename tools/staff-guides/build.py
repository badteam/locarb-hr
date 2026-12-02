# Builds shareable picture guides (WhatsApp / print) for LoCarb staff, in 4 languages:
#   cv_<lang>.png       where and how to upload the CV in the app
#   install_<lang>.png  save the HR app on the phone (Android + iPhone) and turn on notifications
import base64, subprocess, pathlib
from PIL import Image

HERE = pathlib.Path(__file__).parent
OUT = HERE / 'out'; OUT.mkdir(exist_ok=True)
F = HERE / 'node_modules/@fontsource'
def font(path): return base64.b64encode((F / path).read_bytes()).decode()
FONTS = {
  'ar': font('noto-sans-arabic/files/noto-sans-arabic-arabic-400-normal.woff2'), 'arb': font('noto-sans-arabic/files/noto-sans-arabic-arabic-700-normal.woff2'),
  'dv': font('noto-sans-devanagari/files/noto-sans-devanagari-devanagari-400-normal.woff2'), 'dvb': font('noto-sans-devanagari/files/noto-sans-devanagari-devanagari-700-normal.woff2'),
  'la': font('noto-sans/files/noto-sans-latin-400-normal.woff2'), 'lab': font('noto-sans/files/noto-sans-latin-700-normal.woff2'),
}
ICON = base64.b64encode((pathlib.Path('/home/claude/locarb-hr/public/icon-192.png')).read_bytes()).decode()
APP_URL = 'badteam.github.io/locarb-hr'
QR = (HERE / 'qr.txt').read_text()

T = {
 'ar': dict(dir='rtl',
   cv_title='عندك CV؟ ارفعه من التطبيق ⭐',
   cv_why='فرصة للترقية والتطوير. الشركة تطوّر فريقها، وسيرتك الذاتية تعرّفنا على خبرتك. حتى الـ CV اللي دخلت بيه الشركة يكفي — صفحة وحدة مختصرة.',
   card_title='عندك CV؟ ارفعه هنا ⭐', card_btn='ارفع الـ CV', tap='دوس هنا',
   hello='أهلاً', today='دوامك اليوم', punch='بصمة حضور',
   cv_steps=['افتح تطبيق LoCarb HR (صفحة البصمة)', 'دوس الزر الأصفر "ارفع الـ CV"', 'صوّر الـ CV أو اختار ملف PDF — خلاص ✓'],
   cv_note='أي لغة · صورة واضحة · صفحة وحدة تكفي',
   in_title='نزّل تطبيق LoCarb HR على جوالك وشغّل الإشعارات',
   why=['⏰ تذكير قبل دوامك وتذكير البصمة', '📅 أي تغيير في دوامك أو مهامك', '💰 رصيد إجازاتك وراتبك', '💬 رسائل الإدارة، وتتواصل معانا ونتواصل معاك'],
   android='أندرويد (Chrome)', iphone='آيفون (Safari)',
   a_steps=['افتح الرابط في Chrome', 'دوس ⋮ فوق', 'اختار "تثبيت التطبيق" أو "إضافة إلى الشاشة الرئيسية"'],
   i_steps=['افتح الرابط في Safari', 'دوس ••• تحت ← "مشاركة"', 'دوس "المزيد" ← "إضافة إلى الشاشة الرئيسية" ← "إضافة"'],
   notif='افتح التطبيق من الأيقونة الجديدة، ودوس "شغّل التنبيهات" ← "سماح"',
   link='الرابط'),
 'en': dict(dir='ltr',
   cv_title='Have a CV? Upload it in the app ⭐',
   cv_why='A chance for promotion and growth. The company is developing its team, and your CV shows us your experience. Even the CV you joined with is enough — one short page.',
   card_title='Have a CV? Upload it here ⭐', card_btn='Upload CV', tap='Tap here',
   hello='Hello', today='Your shift today', punch='Check in',
   cv_steps=['Open the LoCarb HR app (the punch page)', 'Tap the yellow button "Upload CV"', 'Take a photo of your CV or choose a PDF — done ✓'],
   cv_note='Any language · clear photo · one page is enough',
   in_title='Get the LoCarb HR app on your phone and turn on notifications',
   why=['⏰ Reminders before your shift and to punch', '📅 Any change in your schedule or tasks', '💰 Your leave balance and salary', '💬 Messages from management — stay in touch with us'],
   android='Android (Chrome)', iphone='iPhone (Safari)',
   a_steps=['Open the link in Chrome', 'Tap ⋮ at the top', 'Choose "Install app" or "Add to Home screen"'],
   i_steps=['Open the link in Safari', 'Tap ••• at the bottom → "Share"', 'Tap "View More" → "Add to Home Screen" → "Add"'],
   notif='Open the app from the new icon, tap "Turn on notifications" → "Allow"',
   link='Link'),
 'ne': dict(dir='ltr',
   cv_title='तपाईंसँग CV छ? एपमा अपलोड गर्नुहोस् ⭐',
   cv_why='बढुवा र विकासको अवसर। कम्पनीले आफ्नो टोलीको विकास गर्दैछ, र तपाईंको CV ले हामीलाई तपाईंको अनुभव देखाउँछ। कम्पनीमा आउँदा दिएको CV भए पनि पुग्छ — छोटो एक पेज।',
   card_title='तपाईंसँग CV छ? यहाँ अपलोड गर्नुहोस् ⭐', card_btn='CV अपलोड गर्नुहोस्', tap='यहाँ थिच्नुहोस्',
   hello='नमस्ते', today='आजको सिफ्ट', punch='हाजिरी',
   cv_steps=['LoCarb HR एप खोल्नुहोस् (हाजिरी पेज)', 'पहेँलो बटन "CV अपलोड गर्नुहोस्" थिच्नुहोस्', 'CV को फोटो खिच्नुहोस् वा PDF छान्नुहोस् — भयो ✓'],
   cv_note='जुनसुकै भाषा · स्पष्ट फोटो · एक पेज पुग्छ',
   in_title='फोनमा LoCarb HR एप राख्नुहोस् र सूचना सक्रिय गर्नुहोस्',
   why=['⏰ सिफ्ट अघि र हाजिरीको सम्झना', '📅 तालिका वा कामको कुनै परिवर्तन', '💰 बिदाको ब्यालेन्स र तलब', '💬 व्यवस्थापनका सन्देश — हामीसँग सम्पर्कमा रहनुहोस्'],
   android='एन्ड्रोइड (Chrome)', iphone='आइफोन (Safari)',
   a_steps=['लिङ्क Chrome मा खोल्नुहोस्', 'माथि ⋮ थिच्नुहोस्', '"Install app" वा "Add to Home screen" छान्नुहोस्'],
   i_steps=['लिङ्क Safari मा खोल्नुहोस्', 'तल ••• थिच्नुहोस् → "Share"', '"View More" → "Add to Home Screen" → "Add"'],
   notif='नयाँ आइकनबाट एप खोल्नुहोस्, "सूचना सक्रिय गर्नुहोस्" → "Allow" थिच्नुहोस्',
   link='लिङ्क'),
 'hi': dict(dir='ltr',
   cv_title='क्या आपके पास CV है? ऐप में अपलोड करें ⭐',
   cv_why='प्रमोशन और विकास का मौका। कंपनी अपनी टीम को आगे बढ़ा रही है, और आपका CV हमें आपका अनुभव दिखाता है। कंपनी में आते समय वाला CV भी चलेगा — एक छोटा पेज।',
   card_title='क्या आपके पास CV है? यहाँ अपलोड करें ⭐', card_btn='CV अपलोड करें', tap='यहाँ दबाएँ',
   hello='नमस्ते', today='आज की शिफ्ट', punch='चेक इन',
   cv_steps=['LoCarb HR ऐप खोलें (हाज़िरी पेज)', 'पीला बटन "CV अपलोड करें" दबाएँ', 'CV की फोटो लें या PDF चुनें — हो गया ✓'],
   cv_note='कोई भी भाषा · साफ फोटो · एक पेज काफ़ी है',
   in_title='फ़ोन पर LoCarb HR ऐप लगाएँ और सूचनाएँ चालू करें',
   why=['⏰ शिफ्ट से पहले और हाज़िरी की याद', '📅 शेड्यूल या काम में कोई भी बदलाव', '💰 छुट्टी का बैलेंस और सैलरी', '💬 प्रबंधन के संदेश — हमसे जुड़े रहें'],
   android='Android (Chrome)', iphone='iPhone (Safari)',
   a_steps=['लिंक Chrome में खोलें', 'ऊपर ⋮ दबाएँ', '"Install app" या "Add to Home screen" चुनें'],
   i_steps=['लिंक Safari में खोलें', 'नीचे ••• दबाएँ → "Share"', '"View More" → "Add to Home Screen" → "Add"'],
   notif='नए आइकन से ऐप खोलें, "सूचनाएँ चालू करें" → "Allow" दबाएँ',
   link='लिंक'),
}

CSS = f"""
@font-face {{ font-family: N; src: url(data:font/woff2;base64,{FONTS['la']}) format('woff2'); font-weight: 400; }}
@font-face {{ font-family: N; src: url(data:font/woff2;base64,{FONTS['lab']}) format('woff2'); font-weight: 700; }}
@font-face {{ font-family: A; src: url(data:font/woff2;base64,{FONTS['ar']}) format('woff2'); font-weight: 400; }}
@font-face {{ font-family: A; src: url(data:font/woff2;base64,{FONTS['arb']}) format('woff2'); font-weight: 700; }}
@font-face {{ font-family: D; src: url(data:font/woff2;base64,{FONTS['dv']}) format('woff2'); font-weight: 400; }}
@font-face {{ font-family: D; src: url(data:font/woff2;base64,{FONTS['dvb']}) format('woff2'); font-weight: 700; }}
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
body {{ width: 540px; min-height: 100px; font-family: N, A, D, sans-serif; background: #F4F6F1; color: #1B2A20; }}
.top {{ background: linear-gradient(135deg, #14532D, #1F6B45); color: #fff; padding: 22px 24px 20px; display: flex; gap: 14px; align-items: center; }}
.top img {{ width: 52px; height: 52px; border-radius: 13px; background: #fff; }}
.top h1 {{ font-size: 23px; line-height: 1.3; font-weight: 700; }}
.why {{ padding: 14px 24px 4px; font-size: 15px; line-height: 1.55; }}
.why b {{ color: #14532D; }}
.steps {{ list-style: none; padding: 6px 24px; display: flex; flex-direction: column; gap: 9px; }}
.steps li {{ display: flex; gap: 10px; align-items: flex-start; font-size: 16px; line-height: 1.4; font-weight: 700; }}
.n {{ flex: none; width: 30px; height: 30px; border-radius: 50%; background: #1F6B45; color: #fff; display: flex; align-items: center; justify-content: center; font-size: 15px; }}
.note {{ margin: 6px 24px 0; padding: 9px 12px; background: #fff; border-radius: 12px; font-size: 14px; color: #4A5A50; text-align: center; border: 1px solid #DDE6DF; }}
.foot {{ margin-top: 16px; background: #14532D; color: #fff; text-align: center; padding: 12px; font-size: 14px; display: flex; align-items: center; justify-content: center; gap: 12px; }}
.foot img {{ width: 84px; height: 84px; border-radius: 8px; background: #fff; }}
.foot b {{ direction: ltr; unicode-bidi: isolate; }}
/* phone mock */
.phone {{ margin: 14px auto 8px; width: 272px; border: 9px solid #1B1F1C; border-radius: 34px; background: #F4F6F1; overflow: hidden; position: relative; box-shadow: 0 10px 30px rgba(0,0,0,.18); }}
.ph-bar {{ height: 40px; background: #fff; border-bottom: 1px solid #E3E8E1; display: flex; align-items: center; gap: 7px; padding: 0 12px; font-weight: 700; font-size: 13px; color: #1F6B45; }}
.ph-bar img {{ width: 22px; height: 22px; border-radius: 6px; }}
.ph-body {{ padding: 10px; display: flex; flex-direction: column; gap: 8px; }}
.ph-hello {{ font-size: 15px; font-weight: 700; }}
.ph-card {{ background: #fff; border: 1px solid #E3E8E1; border-radius: 12px; padding: 10px; font-size: 12px; }}
.ph-cv {{ background: #FFFAEB; border: 1.5px solid #D69E2E; }}
.ph-cv b {{ font-size: 13px; display: block; margin-bottom: 7px; }}
.ph-btn {{ background: #1F6B45; color: #fff; border-radius: 10px; text-align: center; padding: 9px; font-weight: 700; font-size: 13px; }}
.ph-hl {{ outline: 4px solid #F6AD55; outline-offset: 3px; }}
.ph-grey {{ opacity: .55; }}
.arrow {{ position: absolute; font-size: 15px; font-weight: 700; color: #C53030; display: flex; align-items: center; gap: 4px; white-space: nowrap; }}
.arrow span.a {{ font-size: 46px; line-height: 1; }}
/* install guide */
.whylist {{ list-style: none; padding: 10px 24px 4px; display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }}
.whylist li {{ background: #fff; border: 1px solid #DDE6DF; border-radius: 12px; padding: 8px 10px; font-size: 13.5px; line-height: 1.35; }}
.cols {{ display: grid; grid-template-columns: 1fr 1fr; gap: 10px; padding: 10px 16px 0; }}
.col {{ background: #fff; border-radius: 14px; border: 1px solid #DDE6DF; padding: 10px; display: flex; flex-direction: column; gap: 7px; }}
.col h2 {{ font-size: 16px; color: #14532D; }}
.col .st {{ display: flex; gap: 7px; font-size: 13px; line-height: 1.35; font-weight: 700; }}
.col .st .n {{ width: 22px; height: 22px; font-size: 12px; }}
.mk {{ border: 1px solid #E3E8E1; border-radius: 9px; background: #F7F8F6; padding: 5px 7px; font-size: 11.5px; direction: ltr; font-family: N, sans-serif; }}
.mk .hl {{ color: #14532D; font-weight: 700; outline: 2.5px solid #F6AD55; border-radius: 6px; padding: 1px 5px; }}
.mk .row {{ display: flex; justify-content: space-between; align-items: center; gap: 6px; }}
.mk .url {{ flex: 1; background: #fff; border-radius: 10px; padding: 2px 7px; color: #888; }}
.bell {{ margin: 10px 16px 0; background: #fff; border: 2px solid #1F6B45; border-radius: 14px; padding: 10px 12px; display: flex; gap: 10px; align-items: center; font-size: 14.5px; font-weight: 700; line-height: 1.4; }}
.bell .ic {{ font-size: 28px; }}
"""

def page(lang, body):
    t = T[lang]
    return f"<!doctype html><html lang='{lang}' dir='{t['dir']}'><head><meta charset='utf-8'><style>{CSS}</style></head><body>{body}</body></html>"

def cv(lang):
    t = T[lang]
    side = 'right' if t['dir'] == 'ltr' else 'left'
    arrow = '⬅' if t['dir'] == 'ltr' else '➡'
    steps = ''.join(f"<li><span class='n'>{i+1}</span><span>{s}</span></li>" for i, s in enumerate(t['cv_steps']))
    return page(lang, f"""
<div class='top'><img src='data:image/png;base64,{ICON}'><h1>{t['cv_title']}</h1></div>
<p class='why'>{t['cv_why']}</p>
<div style='position:relative'>
 <div class='phone'>
  <div class='ph-bar'><img src='data:image/png;base64,{ICON}'>LoCarb HR</div>
  <div class='ph-body'>
   <div class='ph-hello'>{t['hello']} Ahmed 👋</div>
   <div class='ph-card ph-cv'><b>{t['card_title']}</b><div class='ph-btn ph-hl'>📷 {t['card_btn']}</div></div>
   <div class='ph-card ph-grey'><b>{t['today']}</b><div style='font-size:20px;font-weight:700;direction:ltr'>08:00 — 16:00</div></div>
   <div class='ph-btn ph-grey' style='padding:14px'>{t['punch']}</div>
  </div>
 </div>
 <div class='arrow' style='top:118px;{side}:10px;flex-direction:{"row" if t["dir"]=="ltr" else "row-reverse"}'><span class='a'>{arrow}</span>{t['tap']}</div>
</div>
<ol class='steps'>{steps}</ol>
<div class='note'>{t['cv_note']}</div>
<div class='foot'><img src='{QR}'><span>{t['link']}:<br><b>{APP_URL}</b></span></div>""")

def install(lang):
    t = T[lang]
    why = ''.join(f"<li>{w}</li>" for w in t['why'])
    a_mk = ["<div class='mk'><div class='row'><span class='url'>" + APP_URL + "</span></div></div>",
            "<div class='mk'><div class='row'><span class='url'>locarb…</span><span class='hl'>⋮</span></div></div>",
            "<div class='mk'><div class='hl'>📲 Install app</div><div style='color:#888'>Add to Home screen</div></div>"]
    i_mk = ["<div class='mk'><div class='row'><span class='url'>" + APP_URL + "</span></div></div>",
            "<div class='mk'><div class='row'><span>‹</span><span class='url'>locarb…</span><span class='hl'>•••</span></div><div style='margin-top:3px'><span class='hl'>⬆ Share</span></div></div>",
            "<div class='mk'><span class='hl'>⌄ View More</span><div style='margin-top:4px'><span class='hl'>⊞ Add to Home Screen</span></div></div>"]
    def col(title, steps, mks):
        return f"<div class='col'><h2>{title}</h2>" + ''.join(f"<div class='st'><span class='n'>{i+1}</span><span>{s}</span></div>{mks[i]}" for i, s in enumerate(steps)) + "</div>"
    return page(lang, f"""
<div class='top'><img src='data:image/png;base64,{ICON}'><h1>{t['in_title']}</h1></div>
<ul class='whylist'>{why}</ul>
<div class='cols'>{col('🤖 ' + t['android'], t['a_steps'], a_mk)}{col(' ' + t['iphone'], t['i_steps'], i_mk)}</div>
<div class='bell'><span class='ic'>🔔</span><span>{t['notif']}<div class='mk' style='margin-top:6px;display:inline-block'>Allow notifications? &nbsp; Block &nbsp; <span class='hl'>Allow</span></div></span></div>
<div class='foot'><img src='{QR}'><span>{t['link']}:<br><b>{APP_URL}</b></span></div>""")

def render(name, html):
    f = OUT / (name + '.html'); f.write_text(html, encoding='utf-8')
    png = OUT / (name + '.png')
    subprocess.run(['google-chrome', '--headless', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--virtual-time-budget=2000',
                    f'--screenshot={png}', '--window-size=540,1400', '--force-device-scale-factor=2', f'file://{f}'],
                   check=True, capture_output=True)
    im = Image.open(png).convert('RGB')
    # trim the empty page below the footer (footer is the last dark band)
    w, h = im.size; px = im.load(); last = h - 1
    for y in range(h - 1, 0, -1):
        r, g, b = px[w // 2, y]
        if (r, g, b) != (244, 246, 241): last = y; break
    im.crop((0, 0, w, last + 1)).save(OUT / (name + '.jpg'), quality=90)

for lang in T:
    render(f'cv_{lang}', cv(lang))
    render(f'install_{lang}', install(lang))
print('ok')
