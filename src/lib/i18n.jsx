import { createContext, useContext, useEffect, useState, useCallback } from 'react'
import { supabase } from './supabase'
import PHRASES from './phrases.js'

export const LANGS = [
  { code: 'ar', name: 'العربية', dir: 'rtl', locale: 'ar-KW' },
  { code: 'en', name: 'English', dir: 'ltr', locale: 'en-GB' },
  { code: 'ne', name: 'नेपाली', dir: 'ltr', locale: 'ne-NP' },
  { code: 'hi', name: 'हिन्दी', dir: 'ltr', locale: 'hi-IN' },
]

// Employee-facing text only. Admin screens stay in Arabic.
const D = {
  // login
  login_sub: { ar: 'سجّل دخولك برقم هاتفك', en: 'Sign in with your phone number', ne: 'आफ्नो फोन नम्बरले लग इन गर्नुहोस्', hi: 'अपने फ़ोन नंबर से लॉग इन करें' },
  activate_sub: { ar: 'فعّل حسابك بالرمز اللي وصلك من الإدارة', en: 'Activate your account with the code from management', ne: 'व्यवस्थापनबाट पाएको कोडले खाता सक्रिय गर्नुहोस्', hi: 'प्रबंधन से मिले कोड से अपना खाता सक्रिय करें' },
  phone: { ar: 'رقم الهاتف', en: 'Phone number', ne: 'फोन नम्बर', hi: 'फ़ोन नंबर' },
  password: { ar: 'كلمة السر', en: 'Password', ne: 'पासवर्ड', hi: 'पासवर्ड' },
  choose_password: { ar: 'اختار كلمة سر', en: 'Choose a password', ne: 'पासवर्ड छान्नुहोस्', hi: 'पासवर्ड चुनें' },
  code6: { ar: 'رمز التفعيل (٦ أرقام)', en: 'Activation code (6 digits)', ne: 'सक्रियता कोड (६ अङ्क)', hi: 'सक्रियण कोड (6 अंक)' },
  sign_in: { ar: 'دخول', en: 'Sign in', ne: 'लग इन', hi: 'लॉग इन' },
  activate_and_sign_in: { ar: 'تفعيل ودخول', en: 'Activate & sign in', ne: 'सक्रिय गरेर लग इन', hi: 'सक्रिय करें और लॉग इन करें' },
  first_time: { ar: 'أول مرة؟ فعّل حسابك', en: 'First time? Activate your account', ne: 'पहिलो पटक? खाता सक्रिय गर्नुहोस्', hi: 'पहली बार? अपना खाता सक्रिय करें' },
  have_account: { ar: 'عندي حساب، أبي أدخل', en: 'I already have an account', ne: 'मेरो खाता छ, लग इन गर्छु', hi: 'मेरा खाता है, लॉग इन करूँ' },
  wait: { ar: 'لحظة…', en: 'Please wait…', ne: 'कृपया पर्खनुहोस्…', hi: 'कृपया प्रतीक्षा करें…' },
  err_login: { ar: 'رقم الهاتف أو كلمة السر غلط', en: 'Wrong phone number or password', ne: 'फोन नम्बर वा पासवर्ड गलत छ', hi: 'फ़ोन नंबर या पासवर्ड गलत है' },
  change_pw_title: { ar: 'غيّر كلمة السر', en: 'Change your password', ne: 'पासवर्ड परिवर्तन गर्नुहोस्', hi: 'अपना पासवर्ड बदलें' },
  change_pw_sub: { ar: 'لأمان حسابك، اختار كلمة سر جديدة قبل ما تبدأ.', en: 'For your security, choose a new password before you start.', ne: 'तपाईंको सुरक्षाका लागि सुरु गर्नु अघि नयाँ पासवर्ड छान्नुहोस्।', hi: 'आपकी सुरक्षा के लिए, शुरू करने से पहले नया पासवर्ड चुनें।' },
  new_password: { ar: 'كلمة السر الجديدة', en: 'New password', ne: 'नयाँ पासवर्ड', hi: 'नया पासवर्ड' },
  confirm_password: { ar: 'أعد كتابة كلمة السر', en: 'Repeat the password', ne: 'पासवर्ड फेरि लेख्नुहोस्', hi: 'पासवर्ड दोबारा लिखें' },
  pw_mismatch: { ar: 'كلمتين السر مو متطابقتين', en: 'The passwords do not match', ne: 'पासवर्ड मेल खाएन', hi: 'पासवर्ड मेल नहीं खाते' },
  pw_not_phone: { ar: 'لازم تكون غير رقم هاتفك، و٦ أحرف على الأقل', en: 'It must be different from your phone number and at least 6 characters', ne: 'फोन नम्बरभन्दा फरक र कम्तीमा ६ अक्षरको हुनुपर्छ', hi: 'यह फ़ोन नंबर से अलग और कम से कम 6 अक्षर का होना चाहिए' },
  save_continue: { ar: 'حفظ ومتابعة', en: 'Save & continue', ne: 'सेभ गरेर अगाडि बढ्नुहोस्', hi: 'सहेजें और जारी रखें' },
  first_login_hint: { ar: 'أول مرة؟ اطلب من الـHR يفعّل دخولك، بعدها كلمة السر هي رقم هاتفك.', en: 'First time? Ask HR to turn on your login, then your password is your phone number.', ne: 'पहिलो पटक? HR लाई तपाईंको लगइन खोल्न भन्नुहोस्, त्यसपछि पासवर्ड तपाईंको फोन नम्बर हो।', hi: 'पहली बार? HR से अपना लॉगिन चालू करवाएं, फिर पासवर्ड आपका फ़ोन नंबर है।' },
  ot_hours: { ar: '{n} ساعة', en: '{n} h', ne: '{n} घण्टा', hi: '{n} घंटे' },
  ot_month: { ar: 'إضافي هالشهر', en: 'Overtime this month', ne: 'यो महिनाको ओभरटाइम', hi: 'इस महीने ओवरटाइम' },
  ot_approved: { ar: 'معتمد: {n} ساعة', en: 'Approved: {n} h', ne: 'स्वीकृत: {n} घण्टा', hi: 'स्वीकृत: {n} घंटे' },
  ot_pending: { ar: 'ينتظر الموافقة: {n} ساعة', en: 'Pending: {n} h', ne: 'बाँकी: {n} घण्टा', hi: 'लंबित: {n} घंटे' },
  language: { ar: 'اللغة', en: 'Language', ne: 'भाषा', hi: 'भाषा' },
  loading: { ar: 'جاري التحميل…', en: 'Loading…', ne: 'लोड हुँदैछ…', hi: 'लोड हो रहा है…' },
  logout: { ar: 'تسجيل خروج', en: 'Sign out', ne: 'लग आउट', hi: 'लॉग आउट' },
  not_active: { ar: 'حسابك غير مفعّل. تواصل مع الإدارة.', en: 'Your account is not active. Please contact management.', ne: 'तपाईंको खाता सक्रिय छैन। व्यवस्थापनलाई सम्पर्क गर्नुहोस्।', hi: 'आपका खाता सक्रिय नहीं है। कृपया प्रबंधन से संपर्क करें।' },

  // nav
  nav_home: { ar: 'الرئيسية', en: 'Home', ne: 'गृहपृष्ठ', hi: 'होम' },
  nav_docs: { ar: 'مستنداتي', en: 'My documents', ne: 'मेरा कागजात', hi: 'मेरे दस्तावेज़' },
  nav_leaves: { ar: 'الإجازات', en: 'Leave', ne: 'बिदा', hi: 'छुट्टी' },
  nav_corrections: { ar: 'نسيان البصمة', en: 'Missed punch', ne: 'छुटेको हाजिरी', hi: 'छूटी हाज़िरी' },
  nav_payslips: { ar: 'كشوف راتبي', en: 'My payslips', ne: 'मेरो तलब विवरण', hi: 'मेरी सैलरी स्लिप' },
  nav_resignation: { ar: 'الاستقالة', en: 'Resignation', ne: 'राजीनामा', hi: 'इस्तीफ़ा' },
  resign_intro: { ar: 'تقدر تقدم استقالتك من هني وتوقع عليها. توصل الإدارة، ويوصلك ردها في التنبيهات.', en: 'You can send and sign your resignation here. Management gets it, and their answer comes to your notifications.', ne: 'तपाईं यहाँबाट राजीनामा पठाएर हस्ताक्षर गर्न सक्नुहुन्छ। व्यवस्थापनले पाउँछ र जवाफ तपाईंको सूचनामा आउँछ।', hi: 'आप यहाँ से अपना इस्तीफ़ा भेजकर हस्ताक्षर कर सकते हैं। प्रबंधन को मिलेगा और जवाब आपकी सूचनाओं में आएगा।' },
  resign_notice: { ar: 'حسب القانون، مدة الإخطار 3 شهور من تاريخ الاستقالة، إلا إذا اتفقت الإدارة معك على غير كذا.', en: 'By law the notice period is 3 months from the resignation date, unless management agrees otherwise with you.', ne: 'कानून अनुसार राजीनामा मितिबाट ३ महिना सूचना अवधि हुन्छ, व्यवस्थापनसँग अर्को सहमति नभएसम्म।', hi: 'क़ानून के अनुसार इस्तीफ़े की तारीख़ से नोटिस अवधि 3 महीने है, जब तक प्रबंधन आपसे कुछ और तय न करे।' },
  resign_last_day: { ar: 'آخر يوم عمل تطلبه (اختياري)', en: 'Last working day you ask for (optional)', ne: 'तपाईंले चाहेको अन्तिम कामको दिन (ऐच्छिक)', hi: 'आप जो आख़िरी कार्य दिवस चाहते हैं (वैकल्पिक)' },
  resign_reason: { ar: 'السبب (اختياري)', en: 'Reason (optional)', ne: 'कारण (ऐच्छिक)', hi: 'कारण (वैकल्पिक)' },
  resign_send: { ar: 'إرسال الاستقالة', en: 'Send resignation', ne: 'राजीनामा पठाउनुहोस्', hi: 'इस्तीफ़ा भेजें' },
  resign_confirm: { ar: 'متأكد إنك تبي تستقيل؟ الطلب يوصل الإدارة على طول.', en: 'Are you sure you want to resign? The request goes to management straight away.', ne: 'के तपाईं पक्का राजीनामा दिन चाहनुहुन्छ? अनुरोध तुरुन्तै व्यवस्थापनमा जान्छ।', hi: 'क्या आप सच में इस्तीफ़ा देना चाहते हैं? अनुरोध तुरंत प्रबंधन को जाएगा।' },
  resign_yes: { ar: 'نعم، أرسلها', en: 'Yes, send it', ne: 'हो, पठाउनुहोस्', hi: 'हाँ, भेजें' },
  resign_pending: { ar: 'استقالتك عند الإدارة تنتظر الرد', en: 'Your resignation is with management, waiting for an answer', ne: 'तपाईंको राजीनामा व्यवस्थापनमा छ, जवाफ पर्खँदै', hi: 'आपका इस्तीफ़ा प्रबंधन के पास है, जवाब का इंतज़ार है' },
  resign_accepted: { ar: 'قُبلت استقالتك. آخر يوم عمل: {d}', en: 'Your resignation was accepted. Last working day: {d}', ne: 'तपाईंको राजीनामा स्वीकृत भयो। अन्तिम कामको दिन: {d}', hi: 'आपका इस्तीफ़ा स्वीकार हुआ। आख़िरी कार्य दिवस: {d}' },
  resign_rejected: { ar: 'الإدارة ما قبلت الطلب. تواصل معهم.', en: 'Management did not accept the request. Please talk to them.', ne: 'व्यवस्थापनले अनुरोध स्वीकार गरेन। कृपया उहाँहरूसँग कुरा गर्नुहोस्।', hi: 'प्रबंधन ने अनुरोध स्वीकार नहीं किया। कृपया उनसे बात करें।' },
  resign_withdraw: { ar: 'سحب الاستقالة', en: 'Withdraw resignation', ne: 'राजीनामा फिर्ता लिनुहोस्', hi: 'इस्तीफ़ा वापस लें' },
  resign_withdrawn: { ar: 'سحبت الاستقالة', en: 'You withdrew the resignation', ne: 'तपाईंले राजीनामा फिर्ता लिनुभयो', hi: 'आपने इस्तीफ़ा वापस ले लिया' },
  resign_sent_on: { ar: 'أرسلتها {d}', en: 'Sent {d}', ne: '{d} मा पठाइयो', hi: '{d} को भेजा' },
  nk_resignation_accepted: { ar: 'تم قبول استقالتك', en: 'Your resignation was accepted', ne: 'तपाईंको राजीनामा स्वीकृत भयो', hi: 'आपका इस्तीफ़ा स्वीकार हुआ' },
  nk_resignation_rejected: { ar: 'تم رفض طلب الاستقالة', en: 'Your resignation request was not accepted', ne: 'तपाईंको राजीनामा अनुरोध स्वीकार भएन', hi: 'आपका इस्तीफ़ा अनुरोध स्वीकार नहीं हुआ' },
  nav_notices: { ar: 'العقوبات والإنذارات', en: 'Warnings & notices', ne: 'चेतावनी र सूचना', hi: 'चेतावनी और नोटिस' },
  nav_notifications: { ar: 'التنبيهات', en: 'Notifications', ne: 'सूचनाहरू', hi: 'सूचनाएँ' },

  // home
  good_morning: { ar: 'صباح الخير', en: 'Good morning', ne: 'शुभ प्रभात', hi: 'सुप्रभात' },
  good_evening: { ar: 'مساء الخير', en: 'Good evening', ne: 'शुभ साँझ', hi: 'शुभ संध्या' },
  branch: { ar: 'فرع', en: 'Branch', ne: 'शाखा', hi: 'शाखा' },
  no_shift: { ar: 'ما فيه شفت محدد لك', en: 'No shift assigned to you', ne: 'तपाईंलाई सिफ्ट तोकिएको छैन', hi: 'आपको कोई शिफ्ट नहीं दी गई है' },
  check_in: { ar: 'تسجيل حضور', en: 'Check in', ne: 'हाजिरी (आगमन)', hi: 'चेक इन' },
  check_out: { ar: 'تسجيل انصراف', en: 'Check out', ne: 'प्रस्थान', hi: 'चेक आउट' },
  day_done: { ar: 'خلصت دوامك اليوم 👋', en: 'Your day is done 👋', ne: 'आजको काम सकियो 👋', hi: 'आज का काम पूरा 👋' },
  checked_in_ok: { ar: 'تم تسجيل الحضور', en: 'Checked in', ne: 'हाजिरी दर्ता भयो', hi: 'चेक इन हो गया' },
  checked_out_ok: { ar: 'تم تسجيل الانصراف', en: 'Checked out', ne: 'प्रस्थान दर्ता भयो', hi: 'चेक आउट हो गया' },
  late_by: { ar: 'متأخر {n} دقيقة', en: '{n} min late', ne: '{n} मिनेट ढिलो', hi: '{n} मिनट देर' },
  loc_denied_ios: { ar: 'الموقع مقفول عن Safari. افتح: الإعدادات ← الخصوصية والأمان ← خدمات الموقع ← مواقع Safari ← "أثناء استخدام التطبيق". بعدين ارجع هنا واضغط البصمة، وإذا سألك اختار "سماح".', en: 'Location is blocked for Safari. Go to Settings → Privacy & Security → Location Services → Safari Websites → "While Using the App". Then come back, tap punch, and choose "Allow" if asked.', ne: 'Safari को लागि लोकेसन बन्द छ। Settings → Privacy & Security → Location Services → Safari Websites → "While Using the App" छान्नुहोस्। अनि यहाँ आएर फेरि थिच्नुहोस्, सोधेमा "Allow" छान्नुहोस्।', hi: 'Safari के लिए लोकेशन बंद है। Settings → Privacy & Security → Location Services → Safari Websites → "While Using the App" चुनें। फिर यहाँ आकर दोबारा दबाएँ, पूछे तो "Allow" चुनें।' },
  loc_denied_android: { ar: 'الموقع مقفول عن المتصفح. في Chrome اضغط ⋮ ← الإعدادات ← إعدادات المواقع ← الموقع ← سماح، وتأكد إن الموقع (GPS) شغّال. بعدين اضغط البصمة مرة ثانية.', en: 'Location is blocked for the browser. In Chrome tap ⋮ → Settings → Site settings → Location → Allow, and make sure GPS is on. Then tap punch again.', ne: 'ब्राउजरको लागि लोकेसन बन्द छ। Chrome मा ⋮ → Settings → Site settings → Location → Allow गर्नुहोस् र GPS खुला राख्नुहोस्। अनि फेरि थिच्नुहोस्।', hi: 'ब्राउज़र के लिए लोकेशन बंद है। Chrome में ⋮ → Settings → Site settings → Location → Allow करें और GPS चालू रखें। फिर दोबारा दबाएँ।' },
  loc_inapp_ios: { ar: 'أنت فاتح الصفحة من داخل تطبيق (مثل واتساب)، وهذا ما يعطي الموقع. اضغط ••• أو رمز البوصلة تحت ← "فتح في Safari"، وابصم من هناك.', en: 'You opened this page inside an app (like WhatsApp), which blocks location. Tap ••• or the compass icon → "Open in Safari", and punch from there.', ne: 'तपाईंले यो पेज एप भित्र (जस्तै WhatsApp) खोल्नुभयो, जसले लोकेसन दिँदैन। ••• वा कम्पास आइकन थिच्नुहोस् → "Open in Safari", अनि त्यहाँबाट हाजिरी गर्नुहोस्।', hi: 'आपने यह पेज किसी ऐप (जैसे WhatsApp) के अंदर खोला है, जो लोकेशन नहीं देता। ••• या कम्पास आइकन दबाएँ → "Open in Safari", और वहाँ से हाज़िरी लगाएँ।' },
  loc_inapp_android: { ar: 'أنت فاتح الصفحة من داخل تطبيق (مثل واتساب)، وهذا ما يعطي الموقع. اضغط ⋮ فوق ← "فتح في Chrome"، وابصم من هناك.', en: 'You opened this page inside an app (like WhatsApp), which blocks location. Tap ⋮ at the top → "Open in Chrome", and punch from there.', ne: 'तपाईंले यो पेज एप भित्र (जस्तै WhatsApp) खोल्नुभयो, जसले लोकेसन दिँदैन। माथि ⋮ थिच्नुहोस् → "Open in Chrome", अनि त्यहाँबाट हाजिरी गर्नुहोस्।', hi: 'आपने यह पेज किसी ऐप (जैसे WhatsApp) के अंदर खोला है, जो लोकेशन नहीं देता। ऊपर ⋮ दबाएँ → "Open in Chrome", और वहाँ से हाज़िरी लगाएँ।' },
  copy_link: { ar: 'نسخ رابط الصفحة', en: 'Copy page link', ne: 'पेजको लिंक कपी गर्नुहोस्', hi: 'पेज का लिंक कॉपी करें' },
  link_copied: { ar: 'انتسخ الرابط. افتح Safari أو Chrome والصقه فوق.', en: 'Link copied. Open Safari or Chrome and paste it.', ne: 'लिंक कपी भयो। Safari वा Chrome खोलेर पेस्ट गर्नुहोस्।', hi: 'लिंक कॉपी हो गया। Safari या Chrome खोलकर पेस्ट करें।' },
  pg_need: { ar: 'لازم تشغّل التنبيهات عشان تسجّل حضور. اضغط البصمة مرة ثانية واختار «سماح» (Allow).', en: 'You must turn on notifications to check in. Tap punch again and choose "Allow".', ne: 'हाजिरी गर्न सूचना सक्रिय गर्नुपर्छ। फेरि थिच्नुहोस् र "Allow" छान्नुहोस्।', hi: 'हाज़िरी के लिए सूचनाएँ चालू करना ज़रूरी है। दोबारा दबाएँ और "Allow" चुनें।' },
  pg_denied_android: { ar: 'التنبيهات مقفولة، ولازم تكون شغّالة عشان تسجّل حضور. من Chrome: النقط الثلاث ⋮ ← الإعدادات ← إعدادات المواقع ← الإشعارات ← سماح للموقع، وبعدين اضغط البصمة مرة ثانية.', en: 'Notifications are blocked, and they must be on to check in. In Chrome: ⋮ → Settings → Site settings → Notifications → allow this site, then tap punch again.', ne: 'सूचना बन्द छ, हाजिरी गर्न सक्रिय हुनुपर्छ। Chrome: ⋮ → Settings → Site settings → Notifications → यो साइटलाई Allow, अनि फेरि थिच्नुहोस्।', hi: 'सूचनाएँ बंद हैं, हाज़िरी के लिए चालू होनी चाहिए। Chrome: ⋮ → Settings → Site settings → Notifications → इस साइट को Allow करें, फिर दोबारा दबाएँ।' },
  pg_denied_ios: { ar: 'التنبيهات مقفولة، ولازم تكون شغّالة عشان تسجّل حضور. افتح الإعدادات ← الإشعارات ← LoCarb HR ← فعّل «السماح بالإشعارات»، وبعدين اضغط البصمة مرة ثانية.', en: 'Notifications are blocked, and they must be on to check in. Open Settings → Notifications → LoCarb HR → turn on "Allow Notifications", then tap punch again.', ne: 'सूचना बन्द छ, हाजिरी गर्न सक्रिय हुनुपर्छ। Settings → Notifications → LoCarb HR → "Allow Notifications" सक्रिय गर्नुहोस्, अनि फेरि थिच्नुहोस्।', hi: 'सूचनाएँ बंद हैं, हाज़िरी के लिए चालू होनी चाहिए। Settings → Notifications → LoCarb HR → "Allow Notifications" चालू करें, फिर दोबारा दबाएँ।' },
  pg_install_ios: { ar: 'على الآيفون لازم تضيف البوابة للشاشة الرئيسية، وتفتحها من الأيقونة الجديدة، وتشغّل التنبيهات. بعدها تقدر تسجّل حضور.', en: 'On iPhone, add the portal to your home screen, open it from the new icon and turn on notifications. Then you can check in.', ne: 'आइफोनमा पोर्टल होम स्क्रिनमा राख्नुहोस्, नयाँ आइकनबाट खोल्नुहोस् र सूचना सक्रिय गर्नुहोस्। त्यसपछि हाजिरी गर्न सक्नुहुन्छ।', hi: 'iPhone पर पोर्टल को होम स्क्रीन पर जोड़ें, नए आइकन से खोलें और सूचनाएँ चालू करें। फिर हाज़िरी कर सकते हैं।' },
  pg_how: { ar: 'وريني كيف', en: 'Show me how', ne: 'कसरी देखाउनुहोस्', hi: 'कैसे, दिखाएँ' },
  loc_denied: { ar: 'لازم تسمح بالموقع عشان تبصم. افتح إعدادات الجوال ← المتصفح (Safari أو Chrome) ← الموقع ← سماح، وبعدين اضغط البصمة مرة ثانية.', en: 'You must allow location to punch. Open phone Settings → your browser (Safari or Chrome) → Location → Allow, then tap punch again.', ne: 'हाजिरी गर्न लोकेसन अनुमति चाहिन्छ। फोन सेटिङ → ब्राउजर (Safari वा Chrome) → Location → Allow गर्नुहोस्, अनि फेरि थिच्नुहोस्।', hi: 'हाज़िरी के लिए लोकेशन की अनुमति ज़रूरी है। फ़ोन सेटिंग → ब्राउज़र (Safari या Chrome) → Location → Allow करें, फिर दोबारा दबाएँ।' },
  loc_unavailable: { ar: 'ما قدرنا نحدد موقعك. شغّل الموقع (GPS) في الجوال وجرّب مرة ثانية.', en: 'Could not get your location. Turn on location (GPS) on your phone and try again.', ne: 'तपाईंको लोकेसन भेटिएन। फोनमा लोकेसन (GPS) खोलेर फेरि प्रयास गर्नुहोस्।', hi: 'आपकी लोकेशन नहीं मिली। फ़ोन में लोकेशन (GPS) चालू करके फिर कोशिश करें।' },
  outside_branch: { ar: 'ملاحظة: موقعك خارج الفرع', en: 'Note: you are outside the branch', ne: 'नोट: तपाईं शाखा बाहिर हुनुहुन्छ', hi: 'नोट: आप शाखा से बाहर हैं' },
  punch_device_only: { ar: 'بصمتك من جهاز البصمة في الفرع', en: 'You punch on the fingerprint device at your branch', ne: 'तपाईंको हाजिरी शाखाको फिंगरप्रिन्ट मेसिनबाट हुन्छ', hi: 'आपकी हाज़िरी शाखा की फिंगरप्रिंट मशीन से होती है' },
  punch_kiosk_only: { ar: 'بصمتك من آيباد الفرع: رقم جوالك ثم الكود', en: 'You punch on the branch iPad: your phone number, then your code', ne: 'तपाईंको हाजिरी शाखाको आईप्याडबाट: फोन नम्बर र कोड', hi: 'आपकी हाज़िरी शाखा के आईपैड से: फ़ोन नंबर और कोड' },
  already_in: { ar: 'أنت مسجل حضور من قبل', en: 'You are already checked in', ne: 'तपाईंको हाजिरी पहिले नै छ', hi: 'आप पहले से चेक इन हैं' },
  in_time: { ar: 'الحضور', en: 'In', ne: 'आगमन', hi: 'आगमन' },
  out_time: { ar: 'الانصراف', en: 'Out', ne: 'प्रस्थान', hi: 'प्रस्थान' },
  hours: { ar: 'الساعات', en: 'Hours', ne: 'घण्टा', hi: 'घंटे' },
  missed_count: { ar: 'عندك {n} بصمة ناقصة', en: 'You have {n} missing punch(es)', ne: 'तपाईंको {n} हाजिरी छुटेको छ', hi: 'आपकी {n} हाज़िरी छूटी है' },
  send_request: { ar: 'أرسل طلب', en: 'Send request', ne: 'अनुरोध पठाउनुहोस्', hi: 'अनुरोध भेजें' },
  notice_needs_sign: { ar: 'وصلك إشعار من الإدارة يحتاج توقيعك', en: 'You have a notice from management to sign', ne: 'व्यवस्थापनबाट हस्ताक्षर गर्नुपर्ने सूचना आएको छ', hi: 'प्रबंधन से हस्ताक्षर के लिए नोटिस आया है' },
  read: { ar: 'اقرأ', en: 'Read', ne: 'पढ्नुहोस्', hi: 'पढ़ें' },
  request_leave_balance: { ar: 'طلب إجازة · رصيدك {n}', en: 'Request leave · balance {n}', ne: 'बिदा अनुरोध · बाँकी {n}', hi: 'छुट्टी अनुरोध · शेष {n}' },
  forgot_punch: { ar: 'نسيت أبصم', en: 'I forgot to punch', ne: 'हाजिरी गर्न बिर्सें', hi: 'हाज़िरी लगाना भूल गया' },
  doc_expires_in: { ar: '{doc} تنتهي بعد {n} يوم', en: '{doc} expires in {n} days', ne: '{doc} {n} दिनमा समाप्त हुन्छ', hi: '{doc} {n} दिन में समाप्त होगा' },
  doc_is_expired: { ar: '{doc} منتهية', en: '{doc} has expired', ne: '{doc} समाप्त भइसक्यो', hi: '{doc} समाप्त हो चुका है' },
  renew: { ar: 'جدّدها', en: 'Renew', ne: 'नवीकरण', hi: 'नवीनीकरण' },

  // documents
  add_document: { ar: 'إضافة مستند', en: 'Add document', ne: 'कागजात थप्नुहोस्', hi: 'दस्तावेज़ जोड़ें' },
  update_document: { ar: 'تحديث المستند', en: 'Update document', ne: 'कागजात अपडेट', hi: 'दस्तावेज़ अपडेट करें' },
  doc_type: { ar: 'نوع المستند', en: 'Document type', ne: 'कागजातको प्रकार', hi: 'दस्तावेज़ का प्रकार' },
  doc_photo: { ar: 'صورة المستند', en: 'Document photo', ne: 'कागजातको फोटो', hi: 'दस्तावेज़ की फ़ोटो' },
  front: { ar: 'الوجه الأمامي', en: 'Front side', ne: 'अगाडिको भाग', hi: 'सामने का भाग' },
  back: { ar: 'الوجه الخلفي', en: 'Back side', ne: 'पछाडिको भाग', hi: 'पीछे का भाग' },
  expiry_date: { ar: 'تاريخ الانتهاء', en: 'Expiry date', ne: 'समाप्ति मिति', hi: 'समाप्ति तिथि' },
  doc_number: { ar: 'رقم المستند (اختياري)', en: 'Document number (optional)', ne: 'कागजात नम्बर (ऐच्छिक)', hi: 'दस्तावेज़ संख्या (वैकल्पिक)' },
  remind_before: { ar: 'نبّهني قبل الانتهاء بـ', en: 'Remind me before expiry', ne: 'समाप्ति अघि सम्झाउनुहोस्', hi: 'समाप्ति से पहले याद दिलाएँ' },
  week: { ar: 'أسبوع', en: '1 week', ne: '१ हप्ता', hi: '1 सप्ताह' },
  two_weeks: { ar: 'أسبوعين', en: '2 weeks', ne: '२ हप्ता', hi: '2 सप्ताह' },
  month: { ar: 'شهر', en: '1 month', ne: '१ महिना', hi: '1 महीना' },
  two_months: { ar: 'شهرين', en: '2 months', ne: '२ महिना', hi: '2 महीने' },
  or_days: { ar: 'أو عدد أيام:', en: 'or number of days:', ne: 'वा दिनको संख्या:', hi: 'या दिनों की संख्या:' },
  notify_via: { ar: 'يوصل التنبيه عن طريق', en: 'Send the reminder by', ne: 'सूचना कसरी पठाउने', hi: 'रिमाइंडर कैसे भेजें' },
  in_app: { ar: 'إشعار في التطبيق', en: 'App notification', ne: 'एप सूचना', hi: 'ऐप सूचना' },
  email_mgmt: { ar: 'إيميل للإدارة', en: 'Email to management', ne: 'व्यवस्थापनलाई इमेल', hi: 'प्रबंधन को ईमेल' },
  save_document: { ar: 'حفظ المستند', en: 'Save document', ne: 'कागजात सेभ गर्नुहोस्', hi: 'दस्तावेज़ सहेजें' },
  saving: { ar: 'جاري الحفظ…', en: 'Saving…', ne: 'सेभ हुँदैछ…', hi: 'सहेजा जा रहा है…' },
  pick_type_date: { ar: 'اختار نوع المستند وتاريخ الانتهاء', en: 'Choose the document type and expiry date', ne: 'कागजातको प्रकार र समाप्ति मिति छान्नुहोस्', hi: 'दस्तावेज़ का प्रकार और समाप्ति तिथि चुनें' },
  valid: { ar: 'ساري', en: 'Valid', ne: 'मान्य', hi: 'वैध' },
  expiring: { ar: 'قرب ينتهي', en: 'Expiring soon', ne: 'छिट्टै समाप्त', hi: 'जल्द समाप्त' },
  expired: { ar: 'منتهي', en: 'Expired', ne: 'समाप्त', hi: 'समाप्त' },
  in_days: { ar: 'بعد {n} يوم', en: 'in {n} days', ne: '{n} दिनमा', hi: '{n} दिन में' },
  today_exp: { ar: 'ينتهي اليوم', en: 'Expires today', ne: 'आज समाप्त', hi: 'आज समाप्त' },
  expired_ago: { ar: 'منتهي من {n} يوم', en: 'expired {n} days ago', ne: '{n} दिन अघि समाप्त', hi: '{n} दिन पहले समाप्त' },
  expires_on: { ar: 'ينتهي {d}', en: 'Expires {d}', ne: '{d} मा समाप्त', hi: '{d} को समाप्त' },
  expired_on: { ar: 'انتهى {d}', en: 'Expired {d}', ne: '{d} मा समाप्त भयो', hi: '{d} को समाप्त हुआ' },
  medical_report: { ar: 'إرفاق التقرير الطبي (إذا عندك)', en: 'Attach the medical report (if you have one)', ne: 'मेडिकल रिपोर्ट संलग्न गर्नुहोस् (भए)', hi: 'मेडिकल रिपोर्ट लगाएँ (अगर है)' },
  medical_attached: { ar: 'التقرير مرفق ✓', en: 'Report attached ✓', ne: 'रिपोर्ट संलग्न ✓', hi: 'रिपोर्ट लगा दी ✓' },
  flexible_hours: { ar: 'دوام مرن · {n} ساعات باليوم', en: 'Flexible hours · {n} hours a day', ne: 'लचिलो समय · दिनको {n} घण्टा', hi: 'लचीला समय · रोज़ {n} घंटे' },
  punch_code: { ar: 'كود البصمة في الفرع', en: 'Branch punch code', ne: 'शाखा हाजिरी कोड', hi: 'शाखा हाज़िरी कोड' },
  punch_code_hint: { ar: 'على شاشة البصمة في الفرع تكتب رقم جوالك وهالكود (٤ أرقام). لا تعطيه لأحد.', en: 'On the branch punch screen you type your phone number and this 4-digit code. Do not share it.', ne: 'शाखाको हाजिरी स्क्रिनमा आफ्नो फोन नम्बर र यो ४ अंकको कोड लेख्नुहोस्। कसैलाई नदिनुहोस्।', hi: 'शाखा की हाज़िरी स्क्रीन पर अपना फ़ोन नंबर और यह 4 अंकों का कोड डालें। किसी को न बताएँ।' },
  set_code: { ar: 'اختار كودك', en: 'Choose your code', ne: 'आफ्नो कोड छान्नुहोस्', hi: 'अपना कोड चुनें' },
  change_code: { ar: 'تغيير الكود', en: 'Change code', ne: 'कोड बदल्नुहोस्', hi: 'कोड बदलें' },
  code_4: { ar: 'الكود لازم ٤ أرقام', en: 'The code must be 4 digits', ne: 'कोड ४ अंकको हुनुपर्छ', hi: 'कोड 4 अंकों का होना चाहिए' },
  code_easy: { ar: 'الكود سهل وايد، اختار غيره', en: 'That code is too easy, choose another', ne: 'यो कोड धेरै सजिलो छ, अर्को छान्नुहोस्', hi: 'यह कोड बहुत आसान है, दूसरा चुनें' },
  code_saved: { ar: 'انحفظ الكود ✓', en: 'Code saved ✓', ne: 'कोड सेभ भयो ✓', hi: 'कोड सेव हो गया ✓' },
  save: { ar: 'حفظ', en: 'Save', ne: 'सेभ', hi: 'सेव' },
  my_photo: { ar: 'صورتي', en: 'My photo', ne: 'मेरो फोटो', hi: 'मेरी फ़ोटो' },
  photo_sent: { ar: 'انرسلت صورتك لـHR، وبتطلع بعد الموافقة', en: 'Your photo was sent to HR and will show after approval', ne: 'तपाईंको फोटो HR लाई पठाइयो, स्वीकृति पछि देखिनेछ', hi: 'आपकी फ़ोटो HR को भेजी गई, मंज़ूरी के बाद दिखेगी' },
  photo_pending: { ar: 'صورتك الجديدة بانتظار موافقة HR', en: 'Your new photo is waiting for HR approval', ne: 'तपाईंको नयाँ फोटो HR स्वीकृतिको पर्खाइमा छ', hi: 'आपकी नई फ़ोटो HR की मंज़ूरी का इंतज़ार कर रही है' },
  photo_rejected_note: { ar: 'صورتك انرفضت: {note}. اضغط على الصورة وارفع غيرها', en: 'Your photo was rejected: {note}. Tap the photo to upload another', ne: 'तपाईंको फोटो अस्वीकृत: {note}। अर्को अपलोड गर्न फोटोमा थिच्नुहोस्', hi: 'आपकी फ़ोटो अस्वीकार हुई: {note}। दूसरी डालने के लिए फ़ोटो पर टैप करें' },
  nk_photo_approved: { ar: 'تم اعتماد صورتك', en: 'Your photo was approved', ne: 'तपाईंको फोटो स्वीकृत भयो', hi: 'आपकी फ़ोटो स्वीकृत हुई' },
  nk_photo_rejected: { ar: 'صورتك مرفوضة، ارفع غيرها', en: 'Your photo was rejected, please upload another', ne: 'तपाईंको फोटो अस्वीकृत भयो, अर्को अपलोड गर्नुहोस्', hi: 'आपकी फ़ोटो अस्वीकार हुई, दूसरी डालें' },
  yes: { ar: 'نعم', en: 'Yes', ne: 'हो', hi: 'हाँ' },
  no: { ar: 'لا', en: 'No', ne: 'होइन', hi: 'नहीं' },
  ask_moved: { ar: 'بصمت في فرع {b}. هل انتقلت للشغل فيه؟', en: 'You punched at {b} branch. Have you moved to work there?', ne: 'तपाईंले {b} शाखामा हाजिरी गर्नुभयो। के तपाईं त्यहाँ काम गर्न सर्नुभयो?', hi: 'आपने {b} शाखा में हाज़िरी लगाई। क्या आप वहाँ काम करने आ गए हैं?' },
  sent_hr_ok: { ar: 'وصل طلبك لـHR للموافقة', en: 'Sent to HR for approval', ne: 'स्वीकृतिको लागि HR लाई पठाइयो', hi: 'मंज़ूरी के लिए HR को भेजा गया' },
  more: { ar: 'المزيد', en: 'More', ne: 'थप', hi: 'और' },
  close: { ar: 'إغلاق', en: 'Close', ne: 'बन्द गर्नुहोस्', hi: 'बंद करें' },
  in_review: { ar: 'بانتظار المراجعة', en: 'Under review', ne: 'समीक्षामा', hi: 'समीक्षा में' },
  rejected_doc: { ar: 'مرفوض', en: 'Rejected', ne: 'अस्वीकृत', hi: 'अस्वीकृत' },
  upload_hint: { ar: 'صوّر المستند بس، والنظام يقرا التواريخ بنفسه. بعدها HR يراجعه ويعتمده.', en: 'Just take a photo. The system reads the dates itself, then HR reviews and approves it.', ne: 'कागजातको फोटो मात्र खिच्नुहोस्। प्रणालीले मिति आफैं पढ्छ, त्यसपछि HR ले जाँचेर स्वीकृत गर्छ।', hi: 'बस दस्तावेज़ की फोटो लें। सिस्टम खुद तारीखें पढ़ेगा, फिर HR जाँच कर मंज़ूरी देगा।' },
  reading_doc: { ar: 'جاري قراءة المستند…', en: 'Reading the document…', ne: 'कागजात पढ्दै…', hi: 'दस्तावेज़ पढ़ा जा रहा है…' },
  sent_review: { ar: 'تم الرفع ✓ المستند الحين عند HR للمراجعة، ويوصلك تنبيه لما ينعتمد.', en: 'Uploaded ✓ HR will review it and you will be notified.', ne: 'अपलोड भयो ✓ HR ले जाँच गर्नेछ र तपाईंलाई सूचना आउनेछ।', hi: 'अपलोड हो गया ✓ HR इसकी जाँच करेगा और आपको सूचना मिलेगी।' },
  renew_doc: { ar: 'رفع نسخة جديدة (تجديد)', en: 'Upload a new copy (renewal)', ne: 'नयाँ प्रति अपलोड (नवीकरण)', hi: 'नई कॉपी अपलोड करें (नवीनीकरण)' },
  reupload: { ar: 'ارفعه من جديد', en: 'Upload again', ne: 'फेरि अपलोड गर्नुहोस्', hi: 'फिर से अपलोड करें' },
  upload_doc: { ar: 'رفع المستند', en: 'Upload document', ne: 'कागजात अपलोड', hi: 'दस्तावेज़ अपलोड करें' },
  doc_type_optional: { ar: 'نوع المستند (اختياري)', en: 'Document type (optional)', ne: 'कागजातको प्रकार (ऐच्छिक)', hi: 'दस्तावेज़ का प्रकार (वैकल्पिक)' },
  need_photo: { ar: 'صوّر المستند أول', en: 'Take a photo of the document first', ne: 'पहिले कागजातको फोटो खिच्नुहोस्', hi: 'पहले दस्तावेज़ की फोटो लें' },
  review_reason: { ar: 'سبب الرفض: {note}', en: 'Reason: {note}', ne: 'कारण: {note}', hi: 'कारण: {note}' },
  no_expiry: { ar: 'بدون تاريخ انتهاء', en: 'No expiry date', ne: 'समाप्ति मिति छैन', hi: 'कोई समाप्ति तिथि नहीं' },
  doc_pending_note: { ar: 'قيد المراجعة عند HR', en: 'Waiting for HR review', ne: 'HR को समीक्षाको पर्खाइमा', hi: 'HR की समीक्षा का इंतज़ार' },
  new_doc: { ar: 'مستند جديد', en: 'New document', ne: 'नयाँ कागजात', hi: 'नया दस्तावेज़' },
  no_docs: { ar: 'ما فيه مستندات', en: 'No documents', ne: 'कुनै कागजात छैन', hi: 'कोई दस्तावेज़ नहीं' },

  // leaves
  leave_title: { ar: 'الإجازات', en: 'Leave', ne: 'बिदा', hi: 'छुट्टी' },
  your_balance: { ar: 'رصيدك: {n} يوم', en: 'Your balance: {n} days', ne: 'तपाईंको बाँकी: {n} दिन', hi: 'आपका शेष: {n} दिन' },
  request_leave: { ar: 'طلب إجازة', en: 'Request leave', ne: 'बिदा अनुरोध', hi: 'छुट्टी का अनुरोध' },
  leave_type: { ar: 'نوع الإجازة', en: 'Leave type', ne: 'बिदाको प्रकार', hi: 'छुट्टी का प्रकार' },
  from: { ar: 'من', en: 'From', ne: 'देखि', hi: 'से' },
  to: { ar: 'إلى', en: 'To', ne: 'सम्म', hi: 'तक' },
  days_n: { ar: '{n} يوم', en: '{n} days', ne: '{n} दिन', hi: '{n} दिन' },
  deducts: { ar: 'تنخصم من الرصيد', en: 'deducted from balance', ne: 'बाँकीबाट घट्छ', hi: 'शेष से कटेगी' },
  not_deducts: { ar: 'ما تنخصم من الرصيد', en: 'not deducted from balance', ne: 'बाँकीबाट घट्दैन', hi: 'शेष से नहीं कटेगी' },
  reason: { ar: 'السبب', en: 'Reason', ne: 'कारण', hi: 'कारण' },
  signature: { ar: 'التوقيع', en: 'Signature', ne: 'हस्ताक्षर', hi: 'हस्ताक्षर' },
  clear: { ar: 'مسح', en: 'Clear', ne: 'मेटाउनुहोस्', hi: 'मिटाएँ' },
  sign_here: { ar: 'وقّع بإصبعك أو بالماوس داخل المربع', en: 'Sign inside the box with your finger or mouse', ne: 'बाकसभित्र औंला वा माउसले हस्ताक्षर गर्नुहोस्', hi: 'बॉक्स में उंगली या माउस से हस्ताक्षर करें' },
  must_sign: { ar: 'لازم توقّع على الطلب', en: 'Please sign the request', ne: 'कृपया अनुरोधमा हस्ताक्षर गर्नुहोस्', hi: 'कृपया अनुरोध पर हस्ताक्षर करें' },
  send: { ar: 'إرسال الطلب', en: 'Send request', ne: 'अनुरोध पठाउनुहोस्', hi: 'अनुरोध भेजें' },
  sending: { ar: 'جاري الإرسال…', en: 'Sending…', ne: 'पठाउँदैछ…', hi: 'भेजा जा रहा है…' },
  no_balance: { ar: 'رصيدك ما يكفي', en: 'Not enough leave balance', ne: 'पर्याप्त बिदा बाँकी छैन', hi: 'पर्याप्त छुट्टी शेष नहीं है' },
  my_requests: { ar: 'طلباتي', en: 'My requests', ne: 'मेरा अनुरोधहरू', hi: 'मेरे अनुरोध' },
  no_requests: { ar: 'ما عندك طلبات', en: 'You have no requests', ne: 'तपाईंको कुनै अनुरोध छैन', hi: 'आपका कोई अनुरोध नहीं है' },
  // photo with the punch
  selfie_title: { ar: 'صورة مع البصمة', en: 'Photo with your punch', ne: 'हाजिरीसँग फोटो', hi: 'हाज़िरी के साथ फ़ोटो' },
  selfie_go_in: { ar: 'صوّر وسجّل حضور', en: 'Take photo and check in', ne: 'फोटो खिचेर हाजिरी गर्नुहोस्', hi: 'फ़ोटो लें और चेक इन करें' },
  selfie_go_out: { ar: 'صوّر وسجّل انصراف', en: 'Take photo and check out', ne: 'फोटो खिचेर प्रस्थान गर्नुहोस्', hi: 'फ़ोटो लें और चेक आउट करें' },
  selfie_privacy: { ar: 'تشوفها الإدارة بس، وتنمسح بعد 45 يوم.', en: 'Only management sees it. It is deleted after 45 days.', ne: 'व्यवस्थापनले मात्र हेर्छ। ४५ दिनपछि मेटिन्छ।', hi: 'इसे सिर्फ़ मैनेजमेंट देखता है। 45 दिन बाद हट जाती है।' },
  selfie_denied_ios: { ar: 'الكاميرا مقفولة عن Safari. افتح: الإعدادات ← التطبيقات ← Safari ← الكاميرا ← "سماح". أو استخدم كاميرا الجوال من الزر.', en: 'The camera is blocked for Safari. Go to Settings → Apps → Safari → Camera → "Allow". Or use the phone camera button below.', ne: 'Safari को लागि क्यामेरा बन्द छ। Settings → Apps → Safari → Camera → "Allow" गर्नुहोस्। वा तलको बटनबाट फोनको क्यामेरा प्रयोग गर्नुहोस्।', hi: 'Safari के लिए कैमरा बंद है। Settings → Apps → Safari → Camera → "Allow" करें। या नीचे के बटन से फ़ोन का कैमरा इस्तेमाल करें।' },
  selfie_denied_android: { ar: 'الكاميرا مقفولة. اضغط العلامة اللي جنب الرابط فوق ← الأذونات ← الكاميرا ← سماح. أو استخدم كاميرا الجوال من الزر.', en: 'The camera is blocked. Tap the icon next to the web address → Permissions → Camera → Allow. Or use the phone camera button below.', ne: 'क्यामेरा बन्द छ। लिङ्क छेउको चिन्ह → Permissions → Camera → Allow गर्नुहोस्। वा तलको बटनबाट फोनको क्यामेरा प्रयोग गर्नुहोस्।', hi: 'कैमरा बंद है। लिंक के पास वाले निशान → Permissions → Camera → Allow करें। या नीचे के बटन से फ़ोन का कैमरा इस्तेमाल करें।' },
  selfie_failed: { ar: 'الكاميرا ما اشتغلت هني. استخدم كاميرا الجوال من الزر.', en: 'The camera did not start here. Use the phone camera button below.', ne: 'यहाँ क्यामेरा चलेन। तलको बटनबाट फोनको क्यामेरा प्रयोग गर्नुहोस्।', hi: 'यहाँ कैमरा नहीं चला। नीचे के बटन से फ़ोन का कैमरा इस्तेमाल करें।' },
  selfie_phone_camera: { ar: 'افتح كاميرا الجوال', en: 'Open phone camera', ne: 'फोनको क्यामेरा खोल्नुहोस्', hi: 'फ़ोन का कैमरा खोलें' },
  selfie_again: { ar: 'جرّب الكاميرا مرة ثانية', en: 'Try the camera again', ne: 'क्यामेरा फेरि प्रयास गर्नुहोस्', hi: 'कैमरा फिर से आज़माएँ' },
  selfie_skip: { ar: 'سجّل بدون صورة (تبيّن عند الإدارة)', en: 'Punch without a photo (management will see this)', ne: 'फोटो बिना हाजिरी (व्यवस्थापनले देख्छ)', hi: 'बिना फ़ोटो हाज़िरी (मैनेजमेंट को दिखेगा)' },
  selfie_bad: { ar: 'ما قدرنا نقرا الصورة. صوّر مرة ثانية.', en: 'We could not read the photo. Take it again.', ne: 'फोटो पढ्न सकिएन। फेरि खिच्नुहोस्।', hi: 'फ़ोटो पढ़ी नहीं जा सकी। फिर से लें।' },
  selfie_slow: { ar: 'طوّلت الصورة. اضغط البصمة مرة ثانية.', en: 'That took too long. Tap punch again.', ne: 'धेरै समय लाग्यो। फेरि हाजिरी थिच्नुहोस्।', hi: 'बहुत देर हो गई। हाज़िरी फिर से दबाएँ।' },
  selfie_not_sent: { ar: 'البصمة تسجلت، بس الصورة ما وصلت.', en: 'Your punch is saved, but the photo was not sent.', ne: 'हाजिरी भयो, तर फोटो पुगेन।', hi: 'हाज़िरी दर्ज हो गई, पर फ़ोटो नहीं पहुँची।' },
  selfie_resend: { ar: 'أرسل الصورة', en: 'Send the photo', ne: 'फोटो पठाउनुहोस्', hi: 'फ़ोटो भेजें' },
  cancel: { ar: 'إلغاء', en: 'Cancel', ne: 'रद्द गर्नुहोस्', hi: 'रद्द करें' },
  st_pending: { ar: 'بانتظار الموافقة', en: 'Pending approval', ne: 'स्वीकृतिको पर्खाइमा', hi: 'स्वीकृति लंबित' },
  st_approved: { ar: 'مقبولة', en: 'Approved', ne: 'स्वीकृत', hi: 'स्वीकृत' },
  st_rejected: { ar: 'مرفوضة', en: 'Rejected', ne: 'अस्वीकृत', hi: 'अस्वीकृत' },
  st_cancelled: { ar: 'ملغية', en: 'Cancelled', ne: 'रद्द', hi: 'रद्द' },
  mgmt_note: { ar: 'ملاحظة الإدارة', en: 'Management note', ne: 'व्यवस्थापनको टिप्पणी', hi: 'प्रबंधन की टिप्पणी' },

  // corrections
  corr_title: { ar: 'نسيان البصمة', en: 'Missed punch', ne: 'छुटेको हाजिरी', hi: 'छूटी हाज़िरी' },
  corr_sub: { ar: 'لو نسيت تبصم حضور أو انصراف، أرسل طلب للإدارة', en: 'If you forgot to check in or out, send a request to management', ne: 'आगमन वा प्रस्थान हाजिरी बिर्सनुभयो भने व्यवस्थापनलाई अनुरोध पठाउनुहोस्', hi: 'अगर चेक इन या चेक आउट भूल गए, तो प्रबंधन को अनुरोध भेजें' },
  new_request: { ar: 'طلب جديد', en: 'New request', ne: 'नयाँ अनुरोध', hi: 'नया अनुरोध' },
  corr_form: { ar: 'طلب نسيان بصمة', en: 'Missed punch request', ne: 'छुटेको हाजिरी अनुरोध', hi: 'छूटी हाज़िरी अनुरोध' },
  date: { ar: 'التاريخ', en: 'Date', ne: 'मिति', hi: 'तारीख' },
  what_happened: { ar: 'وش صار؟', en: 'What happened?', ne: 'के भयो?', hi: 'क्या हुआ?' },
  k_attended: { ar: 'حضرت ونسيت أبصم', en: 'I worked but forgot to punch', ne: 'काम गरें तर हाजिरी बिर्सें', hi: 'काम किया पर हाज़िरी भूल गया' },
  k_missed_checkout: { ar: 'بصمت حضور ونسيت الانصراف', en: 'I checked in but forgot to check out', ne: 'आगमन गरें तर प्रस्थान बिर्सें', hi: 'चेक इन किया पर चेक आउट भूल गया' },
  k_leave: { ar: 'كنت إجازة', en: 'I was on leave', ne: 'म बिदामा थिएँ', hi: 'मैं छुट्टी पर था' },
  k_sick: { ar: 'كنت مرضي', en: 'I was sick', ne: 'म बिरामी थिएँ', hi: 'मैं बीमार था' },
  k_day_off: { ar: 'كان يوم أوف', en: 'It was my day off', ne: 'मेरो छुट्टीको दिन थियो', hi: 'मेरा ऑफ़ डे था' },
  in_at: { ar: 'وقت الحضور', en: 'Check-in time', ne: 'आगमन समय', hi: 'चेक इन समय' },
  out_at: { ar: 'وقت الانصراف', en: 'Check-out time', ne: 'प्रस्थान समय', hi: 'चेक आउट समय' },
  leave_one_day: { ar: 'يوم واحد ينخصم من رصيد إجازاتك لو انقبل الطلب.', en: 'One day will be deducted from your leave balance if approved.', ne: 'स्वीकृत भएमा बिदाबाट एक दिन घट्नेछ।', hi: 'स्वीकृत होने पर छुट्टी शेष से एक दिन कटेगा।' },
  missing_punches: { ar: 'بصمات ناقصة عندك', en: 'Your missing punches', ne: 'तपाईंका छुटेका हाजिरी', hi: 'आपकी छूटी हाज़िरी' },
  no_punch: { ar: 'ما فيه بصمة', en: 'No punch', ne: 'हाजिरी छैन', hi: 'कोई हाज़िरी नहीं' },
  no_checkout: { ar: 'ما فيه انصراف', en: 'No check-out', ne: 'प्रस्थान छैन', hi: 'चेक आउट नहीं' },
  c_approved: { ar: 'مقبول', en: 'Approved', ne: 'स्वीकृत', hi: 'स्वीकृत' },
  c_rejected: { ar: 'مرفوض', en: 'Rejected', ne: 'अस्वीकृत', hi: 'अस्वीकृत' },

  // notices
  notices_title: { ar: 'العقوبات والإنذارات', en: 'Warnings & notices', ne: 'चेतावनी र सूचना', hi: 'चेतावनी और नोटिस' },
  notices_for_you: { ar: 'الإشعارات الموجهة لك', en: 'Notices for you', ne: 'तपाईंका लागि सूचना', hi: 'आपके लिए नोटिस' },
  nothing: { ar: 'ما فيه شي ✓', en: 'Nothing here ✓', ne: 'केही छैन ✓', hi: 'कुछ नहीं ✓' },
  read_sign: { ar: 'اقرأ ووقّع', en: 'Read & sign', ne: 'पढेर हस्ताक्षर', hi: 'पढ़ें और हस्ताक्षर करें' },
  n_warning: { ar: 'إنذار', en: 'Warning', ne: 'चेतावनी', hi: 'चेतावनी' },
  n_final_warning: { ar: 'إنذار نهائي', en: 'Final warning', ne: 'अन्तिम चेतावनी', hi: 'अंतिम चेतावनी' },
  n_deduction: { ar: 'خصم', en: 'Deduction', ne: 'कटौती', hi: 'कटौती' },
  n_other: { ar: 'إشعار', en: 'Notice', ne: 'सूचना', hi: 'नोटिस' },
  ns_pending: { ar: 'بانتظار التوقيع', en: 'Awaiting signature', ne: 'हस्ताक्षर बाँकी', hi: 'हस्ताक्षर लंबित' },
  ns_signed: { ar: 'تم التوقيع', en: 'Signed', ne: 'हस्ताक्षर भयो', hi: 'हस्ताक्षरित' },
  ns_refused: { ar: 'رفض التوقيع', en: 'Refused to sign', ne: 'हस्ताक्षर अस्वीकार', hi: 'हस्ताक्षर से इनकार' },
  issued_on: { ar: 'صادر بتاريخ {d}', en: 'Issued on {d}', ne: '{d} मा जारी', hi: '{d} को जारी' },
  deduct_from: { ar: 'خصم {a} د.ك من راتب شهر {m}', en: 'Deduction of {a} KWD from {m} salary', ne: '{m} को तलबबाट {a} KWD कटौती', hi: '{m} के वेतन से {a} KWD कटौती' },
  your_comment: { ar: 'تعليقك (اختياري)', en: 'Your comment (optional)', ne: 'तपाईंको टिप्पणी (ऐच्छिक)', hi: 'आपकी टिप्पणी (वैकल्पिक)' },
  sign_means: { ar: 'توقيعك يعني إنك استلمت الإشعار واطلعت عليه.', en: 'Signing means you received and read this notice.', ne: 'हस्ताक्षरको अर्थ तपाईंले यो सूचना पाउनुभयो र पढ्नुभयो।', hi: 'हस्ताक्षर का अर्थ है कि आपने यह नोटिस प्राप्त किया और पढ़ लिया।' },
  sign_receive: { ar: 'توقيع واستلام', en: 'Sign & acknowledge', ne: 'हस्ताक्षर र प्राप्ति', hi: 'हस्ताक्षर और प्राप्ति' },
  refuse_sign: { ar: 'رفض التوقيع', en: 'Refuse to sign', ne: 'हस्ताक्षर अस्वीकार', hi: 'हस्ताक्षर से इनकार' },
  sign_first: { ar: 'وقّع أول', en: 'Please sign first', ne: 'पहिले हस्ताक्षर गर्नुहोस्', hi: 'पहले हस्ताक्षर करें' },
  emp_comment: { ar: 'تعليقك', en: 'Your comment', ne: 'तपाईंको टिप्पणी', hi: 'आपकी टिप्पणी' },

  // payslips
  payslips_title: { ar: 'كشوف راتبي', en: 'My payslips', ne: 'मेरो तलब विवरण', hi: 'मेरी सैलरी स्लिप' },
  print: { ar: 'طباعة / PDF', en: 'Print / PDF', ne: 'प्रिन्ट / PDF', hi: 'प्रिंट / PDF' },
  no_payslips: { ar: 'ما فيه كشوف رواتب معتمدة للحين', en: 'No approved payslips yet', ne: 'अहिलेसम्म स्वीकृत तलब विवरण छैन', hi: 'अभी कोई स्वीकृत सैलरी स्लिप नहीं' },
  payslip: { ar: 'كشف راتب', en: 'Payslip', ne: 'तलब विवरण', hi: 'सैलरी स्लिप' },
  approved_ps: { ar: 'معتمد', en: 'Approved', ne: 'स्वीकृत', hi: 'स्वीकृत' },
  draft: { ar: 'مسودة', en: 'Draft', ne: 'मस्यौदा', hi: 'ड्राफ्ट' },
  employee: { ar: 'الموظف', en: 'Employee', ne: 'कर्मचारी', hi: 'कर्मचारी' },
  job: { ar: 'الوظيفة', en: 'Job', ne: 'पद', hi: 'पद' },
  approved_on: { ar: 'تاريخ الاعتماد', en: 'Approved on', ne: 'स्वीकृत मिति', hi: 'स्वीकृति तिथि' },
  earnings: { ar: 'المستحقات', en: 'Earnings', ne: 'आम्दानी', hi: 'कमाई' },
  deductions: { ar: 'الخصومات', en: 'Deductions', ne: 'कटौती', hi: 'कटौतियाँ' },
  total: { ar: 'المجموع', en: 'Total', ne: 'जम्मा', hi: 'कुल' },
  no_deductions: { ar: 'ما فيه خصومات', en: 'No deductions', ne: 'कुनै कटौती छैन', hi: 'कोई कटौती नहीं' },
  net_salary: { ar: 'صافي الراتب', en: 'Net salary', ne: 'खुद तलब', hi: 'शुद्ध वेतन' },
  basic_salary: { ar: 'الراتب الأساسي', en: 'Basic salary', ne: 'आधारभूत तलब', hi: 'मूल वेतन' },
  overtime: { ar: 'الإضافي', en: 'Overtime', ne: 'ओभरटाइम', hi: 'ओवरटाइम' },
  late_ded: { ar: 'تأخير ({n} دقيقة)', en: 'Late ({n} min)', ne: 'ढिलाइ ({n} मिनेट)', hi: 'देरी ({n} मिनट)' },
  absence_ded: { ar: 'غياب ({n} يوم)', en: 'Absence ({n} days)', ne: 'अनुपस्थिति ({n} दिन)', hi: 'अनुपस्थिति ({n} दिन)' },
  unpaid_ded: { ar: 'إجازة بدون راتب ({n} يوم)', en: 'Unpaid leave ({n} days)', ne: 'बिना तलब बिदा ({n} दिन)', hi: 'अवैतनिक छुट्टी ({n} दिन)' },
  kwd: { ar: 'د.ك', en: 'KWD', ne: 'KWD', hi: 'KWD' },

  // notifications
  notif_title: { ar: 'التنبيهات', en: 'Notifications', ne: 'सूचनाहरू', hi: 'सूचनाएँ' },
  mark_all: { ar: 'تعليم الكل كمقروء', en: 'Mark all as read', ne: 'सबै पढिएको चिन्ह लगाउनुहोस्', hi: 'सभी को पढ़ा हुआ करें' },
  no_notifs: { ar: 'ما فيه تنبيهات', en: 'No notifications', ne: 'कुनै सूचना छैन', hi: 'कोई सूचना नहीं' },
  nk_doc_expiring: { ar: 'مستندك قرب ينتهي', en: 'Your document expires soon', ne: 'तपाईंको कागजात छिट्टै समाप्त हुँदैछ', hi: 'आपका दस्तावेज़ जल्द समाप्त होगा' },
  nk_doc_expiring_b: { ar: '{doc} تنتهي بعد {days} يوم ({date})', en: '{doc} expires in {days} days ({date})', ne: '{doc} {days} दिनमा समाप्त हुन्छ ({date})', hi: '{doc} {days} दिन में समाप्त होगा ({date})' },
  nk_doc_expired: { ar: 'مستندك منتهي', en: 'Your document has expired', ne: 'तपाईंको कागजात समाप्त भयो', hi: 'आपका दस्तावेज़ समाप्त हो गया' },
  nk_doc_approved: { ar: 'تم اعتماد مستندك', en: 'Your document was approved', ne: 'तपाईंको कागजात स्वीकृत भयो', hi: 'आपका दस्तावेज़ स्वीकृत हुआ' },
  nk_doc_rejected: { ar: 'مستندك مرفوض، ارفعه من جديد', en: 'Your document was rejected, please upload it again', ne: 'तपाईंको कागजात अस्वीकृत भयो, फेरि अपलोड गर्नुहोस्', hi: 'आपका दस्तावेज़ अस्वीकृत हुआ, कृपया फिर से अपलोड करें' },
  nk_doc_missing: { ar: 'ارفع مستندك الناقص', en: 'Please upload your missing document', ne: 'कृपया बाँकी कागजात अपलोड गर्नुहोस्', hi: 'कृपया अपना बाकी दस्तावेज़ अपलोड करें' },
  nk_doc_review_b: { ar: '{doc}', en: '{doc}', ne: '{doc}', hi: '{doc}' },
  nk_doc_expired_b: { ar: '{doc} انتهت بتاريخ {date}', en: '{doc} expired on {date}', ne: '{doc} {date} मा समाप्त भयो', hi: '{doc} {date} को समाप्त हुआ' },
  nk_missed_no_punch: { ar: 'نسيت تبصم؟', en: 'Did you forget to punch?', ne: 'हाजिरी गर्न बिर्सनुभयो?', hi: 'क्या आप हाज़िरी लगाना भूल गए?' },
  nk_missed_no_punch_b: { ar: 'ما فيه بصمة حضور بتاريخ {date}. أرسل طلب نسيان بصمة.', en: 'No check-in on {date}. Please send a missed punch request.', ne: '{date} मा आगमन हाजिरी छैन। छुटेको हाजिरी अनुरोध पठाउनुहोस्।', hi: '{date} को कोई चेक इन नहीं। छूटी हाज़िरी अनुरोध भेजें।' },
  nk_missed_no_checkout: { ar: 'نسيت تبصم انصراف؟', en: 'Did you forget to check out?', ne: 'प्रस्थान गर्न बिर्सनुभयो?', hi: 'क्या आप चेक आउट भूल गए?' },
  nk_missed_no_checkout_b: { ar: 'ما فيه بصمة انصراف بتاريخ {date}. أرسل طلب نسيان بصمة.', en: 'No check-out on {date}. Please send a missed punch request.', ne: '{date} मा प्रस्थान हाजिरी छैन। छुटेको हाजिरी अनुरोध पठाउनुहोस्।', hi: '{date} को कोई चेक आउट नहीं। छूटी हाज़िरी अनुरोध भेजें।' },
  nk_leave_approved: { ar: 'تمت الموافقة على إجازتك', en: 'Your leave was approved', ne: 'तपाईंको बिदा स्वीकृत भयो', hi: 'आपकी छुट्टी स्वीकृत हुई' },
  nk_leave_rejected: { ar: 'تم رفض طلب إجازتك', en: 'Your leave was rejected', ne: 'तपाईंको बिदा अस्वीकृत भयो', hi: 'आपकी छुट्टी अस्वीकृत हुई' },
  nk_leave_b: { ar: 'إجازة {type} من {from} إلى {to}', en: '{type} leave from {from} to {to}', ne: '{from} देखि {to} सम्म {type} बिदा', hi: '{from} से {to} तक {type} छुट्टी' },
  nk_notice_issued: { ar: 'وصلك إشعار من الإدارة', en: 'You received a notice from management', ne: 'व्यवस्थापनबाट सूचना आयो', hi: 'प्रबंधन से नोटिस मिला' },
  nk_notice_issued_b: { ar: '{title} — مطلوب توقيعك', en: '{title} — your signature is required', ne: '{title} — तपाईंको हस्ताक्षर चाहिन्छ', hi: '{title} — आपका हस्ताक्षर आवश्यक है' },
  nk_payslip_ready: { ar: 'كشف راتبك جاهز', en: 'Your payslip is ready', ne: 'तपाईंको तलब विवरण तयार छ', hi: 'आपकी सैलरी स्लिप तैयार है' },
  nk_payslip_ready_b: { ar: 'كشف راتب {month}', en: 'Payslip for {month}', ne: '{month} को तलब विवरण', hi: '{month} की सैलरी स्लिप' },
  nk_correction_approved: { ar: 'تم قبول طلب نسيان البصمة', en: 'Your missed punch request was approved', ne: 'छुटेको हाजिरी अनुरोध स्वीकृत भयो', hi: 'छूटी हाज़िरी अनुरोध स्वीकृत हुआ' },
  nk_correction_rejected: { ar: 'تم رفض طلب نسيان البصمة', en: 'Your missed punch request was rejected', ne: 'छुटेको हाजिरी अनुरोध अस्वीकृत भयो', hi: 'छूटी हाज़िरी अनुरोध अस्वीकृत हुआ' },

  // roster (work schedule) + reminders + messages
  nk_roster_published: { ar: 'جدول دوامك نزل', en: 'Your work schedule is out', ne: 'तपाईंको कामको तालिका आयो', hi: 'आपका काम का शेड्यूल आ गया' },
  nk_roster_published_b: { ar: 'جدول شهر {month} جاهز. افتحه وشوف أيامك.', en: 'The schedule for {month} is ready. Open it to see your days.', ne: '{month} को तालिका तयार छ। आफ्नो दिनहरू हेर्न खोल्नुहोस्।', hi: '{month} का शेड्यूल तैयार है। अपने दिन देखने के लिए खोलें।' },
  nk_roster_changed: { ar: 'تغيّر دوامك', en: 'Your schedule changed', ne: 'तपाईंको तालिका परिवर्तन भयो', hi: 'आपका शेड्यूल बदल गया' },
  nk_roster_changed_b: { ar: 'تغيّر دوامك بتاريخ: {days}', en: 'Changed on: {days}', ne: 'परिवर्तन मिति: {days}', hi: 'बदलाव की तारीख: {days}' },
  nk_shift_soon: { ar: 'دوامك قرب يبدأ', en: 'Your shift starts soon', ne: 'तपाईंको सिफ्ट छिट्टै सुरु हुँदैछ', hi: 'आपकी शिफ्ट जल्द शुरू होगी' },
  nk_shift_soon_b: { ar: 'الساعة {time} في فرع {branch}. لا تنسى تبصم حضور.', en: 'At {time} at {branch}. Don\'t forget to check in.', ne: '{time} मा {branch} मा। हाजिरी गर्न नबिर्सनुहोस्।', hi: '{time} बजे {branch} में। चेक इन करना न भूलें।' },
  nk_shift_late: { ar: 'ما بصمت حضور', en: 'You haven\'t checked in', ne: 'तपाईंले हाजिरी गर्नुभएको छैन', hi: 'आपने चेक इन नहीं किया' },
  nk_shift_late_b: { ar: 'دوامك بدأ الساعة {time}. إذا وصلت بصّم الحين.', en: 'Your shift started at {time}. If you are there, check in now.', ne: 'तपाईंको सिफ्ट {time} मा सुरु भयो। पुग्नुभएको छ भने अहिले हाजिरी गर्नुहोस्।', hi: 'आपकी शिफ्ट {time} बजे शुरू हुई। पहुँच गए हैं तो अभी चेक इन करें।' },
  nk_shift_out: { ar: 'لا تنسى تبصم انصراف', en: 'Don\'t forget to check out', ne: 'प्रस्थान गर्न नबिर्सनुहोस्', hi: 'चेक आउट करना न भूलें' },
  nk_shift_out_b: { ar: 'دوامك خلص الساعة {time} وأنت للحين مسجل حضور.', en: 'Your shift ended at {time} and you are still checked in.', ne: 'तपाईंको सिफ्ट {time} मा सकियो, तर अझै चेक आउट गर्नुभएको छैन।', hi: 'आपकी शिफ्ट {time} बजे खत्म हुई और आपने अभी चेक आउट नहीं किया।' },
  nk_message: { ar: 'رسالة من الإدارة', en: 'Message from management', ne: 'व्यवस्थापनबाट सन्देश', hi: 'प्रबंधन से संदेश' },
  nav_schedule: { ar: 'جدولي', en: 'My Roster', ne: 'मेरो रोस्टर', hi: 'मेरा रोस्टर' },
  now_at: { ar: 'إنت اليوم في فرع {b}', en: 'Today you work at {b}', ne: 'आज तपाईं {b} मा काम गर्नुहुन्छ', hi: 'आज आप {b} में काम करते हैं' },
  now_hours: { ar: 'دوامك من {s} إلى {e}', en: 'Your shift: {s} – {e}', ne: 'तपाईंको सिफ्ट: {s} – {e}', hi: 'आपकी शिफ्ट: {s} – {e}' },
  now_off: { ar: 'اليوم أوف 🌴 ارتاح', en: 'Today is your day off 🌴', ne: 'आज तपाईंको बिदा 🌴', hi: 'आज आपकी छुट्टी है 🌴' },
  st_not_in: { ar: 'لسه ما سجلت حضور', en: 'You have not checked in yet', ne: 'तपाईंले अझै हाजिरी गर्नुभएको छैन', hi: 'आपने अभी तक हाज़िरी नहीं लगाई' },
  st_in: { ar: 'سجلت حضور {t}', en: 'Checked in at {t}', ne: '{t} मा हाजिरी गर्नुभयो', hi: '{t} पर हाज़िरी लगाई' },
  st_ontime: { ar: 'في الوقت ✓', en: 'on time ✓', ne: 'समयमै ✓', hi: 'समय पर ✓' },
  month_title: { ar: 'التزامك هالشهر', en: 'Your record this month', ne: 'यो महिनाको तपाईंको रेकर्ड', hi: 'इस महीने आपका रिकॉर्ड' },
  month_sub: { ar: 'كل بصمة بتتسجل وبنتابعها يوم بيوم', en: 'Every punch is recorded and reviewed every day', ne: 'हरेक हाजिरी रेकर्ड हुन्छ र हरेक दिन हेरिन्छ', hi: 'हर हाज़िरी दर्ज होती है और रोज़ देखी जाती है' },
  m_days: { ar: 'أيام حضور', en: 'Days worked', ne: 'काम गरेका दिन', hi: 'काम के दिन' },
  m_ontime: { ar: 'في الوقت', en: 'On time', ne: 'समयमै', hi: 'समय पर' },
  m_late: { ar: 'دقايق تأخير', en: 'Minutes late', ne: 'ढिला मिनेट', hi: 'देरी (मिनट)' },
  m_outside: { ar: 'بصمة برّا الفرع', en: 'Punches outside branch', ne: 'शाखा बाहिर हाजिरी', hi: 'शाखा के बाहर हाज़िरी' },
  m_missed: { ar: 'بصمة ناقصة', en: 'Missing punches', ne: 'छुटेको हाजिरी', hi: 'छूटी हाज़िरी' },
  m_great: { ar: 'ممتاز 👏 كمّل كده', en: 'Excellent 👏 keep it up', ne: 'उत्कृष्ट 👏 यसै गरी जारी राख्नुहोस्', hi: 'बहुत बढ़िया 👏 ऐसे ही जारी रखें' },
  m_improve: { ar: 'حاول توصل قبل شفتك بخمس دقايق', en: 'Try to arrive 5 minutes before your shift', ne: 'सिफ्टभन्दा ५ मिनेट अगाडि आउने प्रयास गर्नुहोस्', hi: 'शिफ्ट से 5 मिनट पहले आने की कोशिश करें' },
  prof_title: { ar: 'ملفك عندنا مكتمل {n}%', en: 'Your profile is {n}% complete', ne: 'तपाईंको प्रोफाइल {n}% पूरा छ', hi: 'आपकी प्रोफ़ाइल {n}% पूरी है' },
  prof_sub: { ar: 'بنراجع بيانات كل موظف. كمّل الناقص:', en: "We review every employee's data. Complete what is missing:", ne: 'हामी हरेक कर्मचारीको विवरण हेर्छौं। बाँकी पूरा गर्नुहोस्:', hi: 'हम हर कर्मचारी का डेटा देखते हैं। जो बाकी है पूरा करें:' },
  prof_done: { ar: 'ملفك كامل ✓ شكراً', en: 'Your profile is complete ✓ thank you', ne: 'तपाईंको प्रोफाइल पूरा छ ✓ धन्यवाद', hi: 'आपकी प्रोफ़ाइल पूरी है ✓ धन्यवाद' },
  pi_photo: { ar: 'صورتك الشخصية', en: 'Your photo', ne: 'तपाईंको फोटो', hi: 'आपकी फ़ोटो' },
  pi_cv: { ar: 'السيرة الذاتية (CV)', en: 'Your CV', ne: 'तपाईंको CV', hi: 'आपका CV' },
  pi_docs: { ar: 'صورة البطاقة المدنية / الجواز', en: 'Civil ID / passport copy', ne: 'सिभिल आईडी / राहदानीको प्रति', hi: 'सिविल आईडी / पासपोर्ट की कॉपी' },
  pi_notif: { ar: 'تفعيل الإشعارات', en: 'Turn on notifications', ne: 'सूचना सक्रिय गर्नुहोस्', hi: 'सूचनाएँ चालू करें' },
  pi_info: { ar: 'بياناتك ({x})', en: 'Your details ({x})', ne: 'तपाईंको विवरण ({x})', hi: 'आपका विवरण ({x})' },
  pi_civil: { ar: 'الرقم المدني', en: 'civil ID', ne: 'सिभिल आईडी', hi: 'सिविल आईडी' },
  pi_nat: { ar: 'الجنسية', en: 'nationality', ne: 'राष्ट्रियता', hi: 'राष्ट्रीयता' },
  pi_birth: { ar: 'تاريخ الميلاد', en: 'birth date', ne: 'जन्म मिति', hi: 'जन्म तिथि' },
  pi_passport: { ar: 'رقم الجواز', en: 'passport number', ne: 'राहदानी नम्बर', hi: 'पासपोर्ट नंबर' },
  pi_info_hr: { ar: 'كلّم HR', en: 'Ask HR', ne: 'HR लाई भन्नुहोस्', hi: 'HR से कहें' },
  pi_add: { ar: 'ضيف', en: 'Add', ne: 'थप्नुहोस्', hi: 'जोड़ें' },
  pi_on: { ar: 'فعّل', en: 'Turn on', ne: 'सक्रिय', hi: 'चालू करें' },
  grow_title: { ar: 'شغلك محسوب لك 💚', en: 'Your work counts 💚', ne: 'तपाईंको काम गनिन्छ 💚', hi: 'आपका काम गिना जाता है 💚' },
  grow_body: { ar: 'التزامك بمواعيدك وشغلك بيتسجل ويتحسب لك. اللي ملتزم معانا هو اللي بيتطور ويترقّى مع لوكارب.', en: 'Your punctuality and your work are recorded and counted in your favour. The people who stay committed are the ones who grow and get promoted with LoCarb.', ne: 'तपाईंको समयपालना र काम रेकर्ड हुन्छ र तपाईंकै पक्षमा गनिन्छ। प्रतिबद्ध रहनेहरू नै LoCarb सँगै अगाडि बढ्छन् र बढुवा पाउँछन्।', hi: 'आपकी समय की पाबंदी और आपका काम दर्ज होता है और आपके हक़ में गिना जाता है। जो प्रतिबद्ध रहते हैं, वही LoCarb के साथ आगे बढ़ते हैं और तरक्की पाते हैं।' },
  sched_title: { ar: 'جدول دوامي', en: 'My work schedule', ne: 'मेरो कामको तालिका', hi: 'मेरा काम का शेड्यूल' },
  sched_today: { ar: 'دوامك اليوم', en: 'Your shift today', ne: 'आजको सिफ्ट', hi: 'आज की शिफ्ट' },
  sched_off: { ar: 'أوف', en: 'Day off', ne: 'बिदाको दिन', hi: 'छुट्टी का दिन' },
  sched_leave: { ar: 'إجازة', en: 'Leave', ne: 'बिदा', hi: 'छुट्टी' },
  sched_sick: { ar: 'مريض', en: 'Sick', ne: 'बिरामी', hi: 'बीमार' },
  sched_none: { ar: 'جدول دوامك لهالشهر ما نزل للحين', en: 'Your schedule for this month is not out yet', ne: 'यो महिनाको तालिका अझै आएको छैन', hi: 'इस महीने का शेड्यूल अभी नहीं आया' },
  sched_today_tag: { ar: 'اليوم', en: 'Today', ne: 'आज', hi: 'आज' },
  sched_tomorrow: { ar: 'بكرة', en: 'Tomorrow', ne: 'भोलि', hi: 'कल' },
  sched_all: { ar: 'جدول الشهر كامل', en: 'Whole month', ne: 'पूरा महिना', hi: 'पूरा महीना' },
  app_setup_title: { ar: 'فعّل التنبيهات على جوالك', en: 'Turn on notifications on your phone', ne: 'फोनमा सूचना सक्रिय गर्नुहोस्', hi: 'अपने फ़ोन पर सूचनाएँ चालू करें' },
  app_setup_sub: { ar: 'عشان يوصلك تذكير البصمة وتغيير الدوام ورسائل الإدارة', en: 'To get punch reminders, schedule changes and messages from management', ne: 'हाजिरी सम्झना, तालिका परिवर्तन र व्यवस्थापनका सन्देश पाउन', hi: 'हाज़िरी याद, शेड्यूल बदलाव और प्रबंधन के संदेश पाने के लिए' },
  install_app: { ar: 'ثبّت التطبيق على الشاشة', en: 'Install the app', ne: 'एप इन्स्टल गर्नुहोस्', hi: 'ऐप इंस्टॉल करें' },
  enable_notifs: { ar: 'شغّل التنبيهات', en: 'Turn on notifications', ne: 'सूचना सक्रिय गर्नुहोस्', hi: 'सूचनाएँ चालू करें' },
  notifs_on: { ar: 'التنبيهات شغالة على هالجوال ✓', en: 'Notifications are on for this phone ✓', ne: 'यो फोनमा सूचना सक्रिय छ ✓', hi: 'इस फ़ोन पर सूचनाएँ चालू हैं ✓' },
  notifs_denied: { ar: 'التنبيهات مقفولة من إعدادات الجوال. افتح إعدادات المتصفح ← الإشعارات وفعّلها لهالموقع.', en: 'Notifications are blocked in your phone settings. Open browser settings → Notifications and allow this site.', ne: 'फोन सेटिङमा सूचना बन्द छ। ब्राउजर सेटिङ → सूचनामा गएर यो साइटलाई अनुमति दिनुहोस्।', hi: 'फ़ोन सेटिंग में सूचनाएँ बंद हैं। ब्राउज़र सेटिंग → सूचनाएँ में जाकर इस साइट को अनुमति दें।' },
  notifs_err: { ar: 'ما قدرنا نشغل التنبيهات، جرّب مرة ثانية', en: 'Could not turn on notifications, please try again', ne: 'सूचना सक्रिय गर्न सकिएन, फेरि प्रयास गर्नुहोस्', hi: 'सूचनाएँ चालू नहीं हो सकीं, फिर कोशिश करें' },
  ios_install_steps: { ar: 'في الآيفون: افتح الموقع في Safari، اضغط زر المشاركة ⬆️ وبعدين "إضافة إلى الشاشة الرئيسية"، وافتح التطبيق من الشاشة وفعّل التنبيهات.', en: 'On iPhone: open this site in Safari, tap Share ⬆️ then "Add to Home Screen", open the app from the home screen and turn on notifications.', ne: 'आइफोनमा: Safari मा यो साइट खोल्नुहोस्, Share ⬆️ थिच्नुहोस् र "Add to Home Screen" छान्नुहोस्, त्यसपछि होम स्क्रिनबाट एप खोलेर सूचना सक्रिय गर्नुहोस्।', hi: 'iPhone पर: Safari में यह साइट खोलें, Share ⬆️ दबाएँ और "Add to Home Screen" चुनें, फिर होम स्क्रीन से ऐप खोलकर सूचनाएँ चालू करें।' },
  android_install_steps: { ar: 'عشان يفتح مثل التطبيق: من قائمة Chrome ⋮ اختار "إضافة إلى الشاشة الرئيسية" أو "تثبيت التطبيق".', en: 'To open it like an app: in the Chrome menu ⋮ choose "Add to Home screen" or "Install app".', ne: 'एप जस्तै खोल्न: Chrome मेनु ⋮ बाट "Add to Home screen" वा "Install app" छान्नुहोस्।', hi: 'ऐप की तरह खोलने के लिए: Chrome मेनू ⋮ से "Add to Home screen" या "Install app" चुनें।' },
  later: { ar: 'بعدين', en: 'Later', ne: 'पछि', hi: 'बाद में' },
  // CV + photo requests
  nk_cv_request: { ar: 'ارفع سيرتك الذاتية (CV)', en: 'Upload your CV', ne: 'आफ्नो CV अपलोड गर्नुहोस्', hi: 'अपना CV अपलोड करें' },
  nk_cv_request_b: { ar: 'فرصة للترقية والتطوير: ارفع سيرتك الذاتية من الصفحة الرئيسية.', en: 'A chance for promotion and growth: upload your CV from the home page.', ne: 'बढुवा र विकासको अवसर: होम पेजबाट आफ्नो CV अपलोड गर्नुहोस्।', hi: 'प्रमोशन और विकास का मौका: होम पेज से अपना CV अपलोड करें।' },
  nk_skills_request: { ar: 'عرّفنا على خبرتك (دقيقتين)', en: 'Tell us about your experience (2 minutes)', ne: 'आफ्नो अनुभव बताउनुहोस् (२ मिनेट)', hi: 'अपने अनुभव के बारे में बताएँ (2 मिनट)' },
  nk_skills_request_b: { ar: 'فرصة للترقية: جاوب ٩ أسئلة سريعة بالضغط من الصفحة الرئيسية.', en: 'A chance for promotion: answer 9 quick tap questions from the home page.', ne: 'बढुवाको अवसर: होम पेजबाट ९ छिटो प्रश्नको जवाफ दिनुहोस् (थिच्ने मात्र)।', hi: 'प्रमोशन का मौका: होम पेज से 9 छोटे सवालों के जवाब दें (सिर्फ़ दबाना है)।' },
  nk_photo_request: { ar: 'ارفع صورتك الشخصية', en: 'Upload your photo', ne: 'आफ्नो फोटो अपलोड गर्नुहोस्', hi: 'अपनी फोटो अपलोड करें' },
  nk_photo_request_b: { ar: 'نحتاج صورتك الشخصية لكرت الموظف. ارفعها من الصفحة الرئيسية.', en: 'We need your photo for your staff ID card. Upload it from the home page.', ne: 'कर्मचारी परिचय-पत्रका लागि तपाईंको फोटो चाहिन्छ। होम पेजबाट अपलोड गर्नुहोस्।', hi: 'स्टाफ ID कार्ड के लिए आपकी फोटो चाहिए। होम पेज से अपलोड करें।' },
  cv_title: { ar: 'عندك CV؟ ارفعه هنا ⭐', en: 'Have a CV? Upload it here ⭐', ne: 'तपाईंसँग CV छ? यहाँ अपलोड गर्नुहोस् ⭐', hi: 'क्या आपके पास CV है? यहाँ अपलोड करें ⭐' },
  cv_sub: { ar: 'لو عندك سيرة ذاتية، حتى اللي دخلت فيها الشركة، صوّرها وارفعها هنا. صفحة وحدة مختصرة تكفي. نحتاجها عشان نعرف خبرتك ونرشّحك للترقية والتطوير.', en: 'If you have a CV, even the one you joined the company with, take a photo and upload it here. One short page is enough. We need it to know your experience and consider you for promotion and growth.', ne: 'तपाईंसँग CV छ भने, कम्पनीमा आउँदा दिएको भए पनि, फोटो खिचेर यहाँ अपलोड गर्नुहोस्। छोटो एक पेज भए पुग्छ। तपाईंको अनुभव थाहा पाउन र बढुवा तथा विकासका लागि हामीलाई यो चाहिन्छ।', hi: 'अगर आपके पास CV है, कंपनी में आते समय वाला भी चलेगा, तो उसकी फोटो लेकर यहाँ अपलोड करें। एक छोटा पेज काफ़ी है। आपका अनुभव जानने और प्रमोशन व विकास के लिए हमें इसकी ज़रूरत है।' },
  cv_upload: { ar: 'ارفع الـ CV', en: 'Upload CV', ne: 'CV अपलोड गर्नुहोस्', hi: 'CV अपलोड करें' },
  cv_done: { ar: 'استلمنا سيرتك الذاتية ✓ شكراً', en: 'We received your CV ✓ Thank you', ne: 'तपाईंको CV प्राप्त भयो ✓ धन्यवाद', hi: 'आपका CV मिल गया ✓ धन्यवाद' },
  cv_replace: { ar: 'ارفع نسخة أحدث', en: 'Upload a newer one', ne: 'नयाँ संस्करण अपलोड गर्नुहोस्', hi: 'नया वाला अपलोड करें' },
  cv_failed: { ar: 'ما قدرنا نقرا الملف. صوّره واضح أو ارفع PDF.', en: 'We could not read the file. Take a clear photo or upload a PDF.', ne: 'फाइल पढ्न सकिएन। स्पष्ट फोटो खिच्नुहोस् वा PDF अपलोड गर्नुहोस्।', hi: 'फ़ाइल पढ़ी नहीं जा सकी। साफ फोटो लें या PDF अपलोड करें।' },
}

// texts used by the phone notification sender (supabase/functions/push-send keeps a copy of the nk_ keys)
export const NOTIF_TEXTS = Object.fromEntries(Object.entries(D).filter(([k]) => k.startsWith('nk_')))

// names stored in Arabic in the database
// names that come from the database (categories, units, branches): Arabic -> English,
// shown for every language other than Arabic
const DB_NAMES = {}
export function registerNames(rows) {
  for (const r of rows || []) if (r?.name && r?.name_en) DB_NAMES[r.name] = r.name_en
}

const NAMES = {
  'سنوية': { en: 'Annual', ne: 'वार्षिक', hi: 'वार्षिक' },
  'مرضية': { en: 'Sick', ne: 'बिरामी', hi: 'बीमारी' },
  'طارئة': { en: 'Emergency', ne: 'आपतकालीन', hi: 'आपातकालीन' },
  'بدون راتب': { en: 'Unpaid', ne: 'बिना तलब', hi: 'अवैतनिक' },
  'أوف': { en: 'Day off', ne: 'छुट्टी', hi: 'ऑफ़' },
  'البطاقة المدنية': { en: 'Civil ID', ne: 'सिभिल आईडी', hi: 'सिविल आईडी' },
  'رخصة القيادة': { en: 'Driving licence', ne: 'सवारी चालक अनुमतिपत्र', hi: 'ड्राइविंग लाइसेंस' },
  'كرت الصحة': { en: 'Health card', ne: 'स्वास्थ्य कार्ड', hi: 'हेल्थ कार्ड' },
  'جواز السفر': { en: 'Passport', ne: 'राहदानी', hi: 'पासपोर्ट' },
  'الإقامة': { en: 'Residency', ne: 'आवासीय अनुमति', hi: 'रेज़िडेंसी' },
  'بدل': { en: 'Allowance', ne: 'भत्ता', hi: 'भत्ता' },
  'بدل سكن': { en: 'Housing allowance', ne: 'आवास भत्ता', hi: 'आवास भत्ता' },
  'بدل مواصلات': { en: 'Transport allowance', ne: 'यातायात भत्ता', hi: 'परिवहन भत्ता' },
  'بدل عدوى': { en: 'Hazard allowance', ne: 'जोखिम भत्ता', hi: 'जोखिम भत्ता' },
  'بدل طعام': { en: 'Food allowance', ne: 'खाना भत्ता', hi: 'भोजन भत्ता' },
  'بدل هاتف': { en: 'Phone allowance', ne: 'फोन भत्ता', hi: 'फ़ोन भत्ता' },
  'مكافأة': { en: 'Bonus', ne: 'बोनस', hi: 'बोनस' },
  'خصم': { en: 'Deduction', ne: 'कटौती', hi: 'कटौती' },
  'شيف': { en: 'Chef', ne: 'सेफ', hi: 'शेफ़' },
  'مساعد شيف': { en: 'Assistant chef', ne: 'सहायक सेफ', hi: 'सहायक शेफ़' },
  'شيف سلطة': { en: 'Salad chef', ne: 'सलाद सेफ', hi: 'सलाद शेफ़' },
  'كاشير': { en: 'Cashier', ne: 'क्यासियर', hi: 'कैशियर' },
  'سايق': { en: 'Driver', ne: 'चालक', hi: 'ड्राइवर' },
  'تغليف': { en: 'Packing', ne: 'प्याकिङ', hi: 'पैकिंग' },
  'كول سنتر': { en: 'Call centre', ne: 'कल सेन्टर', hi: 'कॉल सेंटर' },
  'إدخال بيانات': { en: 'Data entry', ne: 'डाटा इन्ट्री', hi: 'डेटा एंट्री' },
  'موظف': { en: 'Employee', ne: 'कर्मचारी', hi: 'कर्मचारी' },
  'المطبخ المركزي': { en: 'Central kitchen', ne: 'केन्द्रीय भान्सा', hi: 'केंद्रीय रसोई' },
  'الإدارة الرئيسية': { en: 'Head office', ne: 'मुख्य कार्यालय', hi: 'मुख्य कार्यालय' },
  'صباح السالم': { en: 'Sabah Al-Salem', ne: 'सबाह अल-सालेम', hi: 'सबाह अल-सालेम' },
  'المهبولة': { en: 'Mahboula', ne: 'महबूला', hi: 'महबूला' },
  'الجابرية': { en: 'Jabriya', ne: 'जाब्रिया', hi: 'जाब्रिया' },
  'الجهراء': { en: 'Jahra', ne: 'जहरा', hi: 'जहरा' },
}


// Error lines end with a number "(#E-123)" and may start with "ما انحفظ: ". Translate the message and keep the number.
function trError(text, one) {
  const m = text.match(/^(.*?)\s*(\(#E-\d+\))$/)
  if (!m) return null
  let head = m[1]
  let pre = ''
  const c = head.lastIndexOf(': ')
  if (c > 0 && one(head) == null) { pre = head.slice(0, c + 2); head = head.slice(c + 2) }
  const f = head.match(/^خانة "(.+)" مطلوبة\. عبّيها وجرّب$/)
  let body = f ? one('خانة "{f}" مطلوبة. عبّيها وجرّب')?.replace('{f}', one(f[1]) ?? f[1]) : one(head)
  if (body == null) return null
  const p2 = pre ? (one(pre.slice(0, -2)) ?? pre.slice(0, -2)) + ': ' : ''
  return p2 + body + ' ' + m[2]
}

const LangCtx = createContext(null)
const stored = () => { try { return localStorage.getItem('lang') } catch { return null } }

export function LangProvider({ employee, children }) {
  const [lang, setLangState] = useState(employee?.language || stored() || 'ar')
  useEffect(() => { if (employee?.language) setLangState(employee.language) }, [employee?.language])
  const info = LANGS.find((l) => l.code === lang) || LANGS[0]
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = info.dir
  }, [lang, info.dir])

  const setLang = useCallback(async (code) => {
    setLangState(code)
    try { localStorage.setItem('lang', code) } catch { /* ignore */ }
    if (employee) await supabase.rpc('set_my_language', { p_lang: code })
  }, [employee])

  const t = useCallback((key, p = {}) => {
    const s = D[key]?.[lang] ?? D[key]?.ar ?? key
    return s.replace(/\{(\w+)\}/g, (_, k) => (p[k] ?? ''))
  }, [lang])
  // translate an Arabic phrase used directly in a page (see phrases.js)
  const tr = useCallback((ar, p = {}) => {
    const one = (x) => (lang === 'ar' ? x : PHRASES[x]?.[lang] ?? DB_NAMES[x] ?? null)
    let s = one(ar)
    if (s == null) s = trError(String(ar), one) ?? ar
    return String(s).replace(/\{(\w+)\}/g, (_, k) => (p[k] ?? ''))
  }, [lang])
  const tn = useCallback((name) => (name && lang !== 'ar' ? NAMES[name]?.[lang] ?? DB_NAMES[name] ?? PHRASES[name]?.[lang] ?? name : name), [lang])
  const fmtDate = useCallback((d) => d ? new Intl.DateTimeFormat(info.locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kuwait', numberingSystem: 'latn' }).format(new Date(d)) : '—', [info.locale])
  const fmtTime = useCallback((d) => d ? new Intl.DateTimeFormat(info.locale, { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kuwait', numberingSystem: 'latn' }).format(new Date(d)) : '—', [info.locale])

  return <LangCtx.Provider value={{ lang, dir: info.dir, setLang, t, tr, tn, fmtDate, fmtTime }}>{children}</LangCtx.Provider>
}

export const useLang = () => useContext(LangCtx)

export function LangPicker({ compact }) {
  const { lang, setLang, t } = useLang()
  return (
    <label className="row" style={{ gap: 8, fontSize: 14 }}>
      {!compact && <span className="sub">{t('language')}</span>}
      <select className="input" style={{ height: 40, width: 'auto', minWidth: 120 }} value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Language">
        {LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
      </select>
    </label>
  )
}

// Admin screens always use Arabic, whatever the user's language
const arT = (key, p = {}) => (D[key]?.ar ?? key).replace(/\{(\w+)\}/g, (_, k) => (p[k] ?? ''))
const arDate = (d) => d ? new Intl.DateTimeFormat('ar-KW', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kuwait', numberingSystem: 'latn' }).format(new Date(d)) : '—'
const arTime = (d) => d ? new Intl.DateTimeFormat('ar-KW', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kuwait', numberingSystem: 'latn' }).format(new Date(d)) : '—'
// force: true = Arabic, 'en' = English (a paper printed in English from an Arabic screen)
export function useT(force) {
  const c = useLang()
  if (!force) return c
  if (force === 'en') return { ...c, lang: 'en', dir: 'ltr', t: (key, p = {}) => (D[key]?.en ?? key).replace(/\{(\w+)\}/g, (_, k) => (p[k] ?? '')), tn: (n) => (n ? NAMES[n]?.en ?? DB_NAMES[n] ?? PHRASES[n]?.en ?? n : n),
    fmtDate: (d) => (d ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kuwait' }).format(new Date(d)) : '—') }
  return { ...c, lang: 'ar', dir: 'rtl', t: arT, tr: (a, p = {}) => String(a).replace(/\{(\w+)\}/g, (_, k) => (p[k] ?? '')), tn: (n) => n, fmtDate: arDate, fmtTime: arTime }
}

// Error line on employee screens: shared Arabic messages shown in the employee's language
export function ErrorText({ text }) {
  const { tr } = useLang()
  if (!text) return null
  return <div className="error">{tr(text)}</div>
}
