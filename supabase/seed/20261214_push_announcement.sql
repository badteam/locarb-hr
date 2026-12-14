-- The "turn on notifications" message. Step 1 (test): only Badr sees it.
-- Step 2 (after Badr's yes): update public.staff_announcements set audience = 'all' where id = <this row>;
insert into public.staff_announcements (kind, audience, test_ids, created_by, title_tr, body_tr)
values ('push', 'test', array['647fed4b-0b60-4513-85ed-248632e6ffbf']::uuid[], '647fed4b-0b60-4513-85ed-248632e6ffbf',
jsonb_build_object(
 'ar', '🔔 شغّل الإشعارات، وخلّك معانا خطوة بخطوة 💚',
 'en', '🔔 Turn on notifications and stay with us every step 💚',
 'ne', '🔔 सूचना सक्रिय गर्नुहोस्, हरेक कदममा हामीसँगै रहनुहोस् 💚',
 'hi', '🔔 सूचनाएँ चालू करें, हर कदम पर हमारे साथ रहें 💚'),
jsonb_build_object(
 'ar', $t$السلام عليكم يا فريق لوكارب 👋
نطلب من الكل يشغّل الإشعارات على جواله 📲، واللي يعرف يساعد زميله يشغّلها 🤝
الإشعارات بتكون مهمة جداً في الفترة الجاية، وفيها الخير لنا كلنا، وتضمن حق كل موظف ✅
وقريب بإذن الله، وبجهودكم، نبدأ الخطة القادمة 🚀 لنجاح تكون أنت شريك فيه 🏆، نجاح يكون معاك، ويعطيك حقك، ويكون سند لك 💪
إدارة لوكارب 💚$t$,
 'en', $t$Hello LoCarb team 👋
We ask everyone to turn on notifications on their phone 📲, and if you know how, please help a colleague turn them on too 🤝
Notifications will be very important in the coming period. They are good for all of us, and they protect every employee's rights ✅
Soon, God willing and with your efforts, we start our next plan 🚀 for a success where you are a partner 🏆, a success that stands with you, gives you your rights and supports you 💪
LoCarb Management 💚$t$,
 'ne', $t$नमस्ते LoCarb टिम 👋
सबैलाई आफ्नो फोनमा सूचना (notifications) सक्रिय गर्न अनुरोध छ 📲, र जान्नेहरूले साथीलाई पनि सक्रिय गर्न मद्दत गर्नुहोस् 🤝
आउने दिनमा सूचनाहरू धेरै महत्त्वपूर्ण हुनेछन्। यसले हामी सबैको भलो गर्छ र हरेक कर्मचारीको अधिकार सुनिश्चित गर्छ ✅
चाँडै, ईश्वरको कृपा र तपाईंहरूको मेहनतले, हामी अर्को योजना सुरु गर्दैछौं 🚀 एउटा सफलताका लागि जसमा तपाईं साझेदार हुनुहुन्छ 🏆, जुन सफलता तपाईंसँग रहन्छ, तपाईंलाई तपाईंको हक दिन्छ र तपाईंको सहारा बन्छ 💪
LoCarb व्यवस्थापन 💚$t$,
 'hi', $t$नमस्ते LoCarb टीम 👋
सभी से अनुरोध है कि अपने फ़ोन पर सूचनाएँ (notifications) चालू करें 📲, और जो जानते हैं वे अपने साथी की भी मदद करें 🤝
आने वाले समय में सूचनाएँ बहुत ज़रूरी होंगी। इसमें हम सबकी भलाई है और यह हर कर्मचारी का हक़ सुनिश्चित करती हैं ✅
जल्द ही, ईश्वर की कृपा और आपकी मेहनत से, हम अपनी अगली योजना शुरू करेंगे 🚀 एक ऐसी सफलता के लिए जिसमें आप साझेदार हैं 🏆, जो सफलता आपके साथ रहे, आपको आपका हक़ दे और आपका सहारा बने 💪
LoCarb प्रबंधन 💚$t$));
