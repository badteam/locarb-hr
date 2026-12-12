// Stations, checks and test data for the pilot test page (/app-test). Text is shown to the testers as is.
export const DUR={d1:{n:"يوم واحد",box:1,pause:1},w1:{n:"أسبوع",box:7,pause:2},w2:{n:"أسبوعين",box:14,pause:4},nw:{n:"شهر بدون ويكند",box:20,pause:6},nf:{n:"شهر بدون جمعة",box:26,pause:10}};
const S=(t,lane,todo,rec,chk)=>({t,lane,todo,rec,chk});
export const ST=[
S("الدخول للتطبيق","الزبون",["افتح رابط التطبيق وسجّل برقم موبايل الزبون التجريبي.","استلم كود التحقق وادخله."],["الكود وصل بعد كام ثانية؟"],[["الكود وصل على الواتساب خلال دقيقة",1],["لو الواتساب ما وصلش، الكود وصل على الإيميل"],["التطبيق يتحوّل عربي وإنجليزي من غير ما يتلخبط"]]),
S("اختيار الباقة والمدة","الزبون",["اختار الباقة والمدة المكتوبين فوق.","اختار تاريخ البداية وأدخل العنوان.","جرّب تعمل اشتراك تاني لنفس الزبون على نفس الأيام."],["السعر اللي ظهر","تاريخ البداية والنهاية"],[["السعر يطابق السعر المتوقع",1],["عدد البوكسات يطابق المتوقع",1],["أيام الإجازة صح (الجمعة، أو الجمعة والسبت)"],["النظام رفض الاشتراك التاني على نفس الأيام"],["العنوان اتحفظ ومعاه موقع على الخريطة"]]),
S("الدفع","الزبون + خدمة العملاء",["ادفع بالطريقة المكلّف بيها: كي نت، فيزا، ديمة، رابط دفع، أو كاش.","لو كاش: خدمة العملاء يفعّل الاشتراك من لوحة الإدارة."],["طريقة الدفع","المبلغ المخصوم ورقم العملية"],[["الدفع تم جوّه التطبيق من غير ما يطلّعك على المتصفح"],["المبلغ المخصوم يساوي السعر بالظبط",1],["الاشتراك اتفعّل لوحده بعد الدفع",1],["الكاش ما اتفعّلش غير من حساب عنده صلاحية التفعيل"],["وصلت للزبون رسالة تأكيد"]]),
S("اختيار الوجبات (الصينية)","الزبون",["افتح الصينية واختار طبق لكل خانة ليوم التجربة.","جرّب تختار طبقين مميزين (لحم، سلمون) في نفس اليوم.","شيل مكوّن من طبق، وجرّب طبق فيه مكوّن الزبون عنده حساسية منه.","سيب يوم كامل من غير اختيار."],["الأطباق اللي اخترتها ليوم التجربة"],[["عدد الخانات يساوي وجبات وسناكات الباقة",1],["الجرامات الظاهرة هي وزن المطبوخ"],["النظام سمح بطبق مميز واحد بس في اليوم"],["ظهر تحذير (على مسؤوليتك) للمكوّن اللي ما يتشالش"],["اليوم اللي سبته اتملّى تلقائي من غير تكرار ومن غير اللي الزبون ما يحبوش"]]),
S("تقرير الشيف","المطبخ",["افتح تقرير الشيف ليوم التجربة.","عدّ من ورقة اختياراتك كل طبق مطلوب كام مرة، وقارن."],["العدد في التقرير مقابل عدّك إنت"],[["أعداد الأطباق تطابق اختيارات الزباين بالظبط",1],["التقرير أعداد بس، من غير أسماء زباين"],["الجرامات مقسّمة صح (100 / 150 / 200)"],["المكوّن المشال والملاحظات ظاهرين، والعربي معاه ترجمة إنجليزي"]]),
S("الطبخ والتعليم","المطبخ",["الشيف يعلّم (خلص) على كل طبق من الشاشة أول ما يجهز."],["وقت أول طبق وآخر طبق"],[["التعليم اتحفظ وظهر عند الباكجينج"],["الشاشة واضحة للشيف وما علّقتش"]]),
S("الباكجينج والستيكر","الباكجينج",["اطبع ستيكرات بوكسات يوم التجربة.","عبّي كل بوكس حسب كشف التعبئة.","افتح بوكسين عشوائي وطابق اللي جواهم باختيار الزبون."],["عدد الستيكرات المطبوعة","رقم البوكسين اللي فتحتهم"],[["كل زبون بوكس واحد، والدبل بوكسين",1],["المحتوى جوّه البوكس يطابق اختيار الزبون",1],["الحساسية والمكوّن المشال مكتوبين على الستيكر",1],["اسم الزبون زي ما كتبه، وأسماء الأطباق عربي وإنجليزي"],["كود السكان مطبوع وواضح"]]),
S("تحميل السيارة","السواق",["السواق يدخل برقم موبايله.","يعمل سكان لكل بوكس وهو بيحمّل.","يبحث برقم اشتراك أو تليفون زبون."],["عدد البوكسات اللي اتحمّلت"],[["عدد المحمّل يساوي عدد بوكسات اليوم",1],["السكان قرأ كل الأكواد من أول مرة"],["البحث بيّن حالة الزبون (شغّال، مجمّد، منتهي)"],["الصفحة ظهرت بلغة السواق"]]),
S("التسليم","السواق",["وصّل حسب ترتيب المسار.","صوّر إثبات التسليم عند كل عنوان.","سجّل بوكس واحد (فشل تسليم) عن قصد."],["وقت أول وآخر تسليم","سبب الفشل اللي سجّلته"],[["صورة الإثبات اتحفظت لكل بوكس",1],["الموقع على الخريطة ودّاك للعنوان الصح"],["فشل التسليم ظهر عند خدمة العملاء"],["الزبون شاف (تم التسليم) في التطبيق"]]),
S("بعد التسليم","الزبون",["افتح التقويم وارجع ليوم التسليم وقيّم الوجبات.","افتح المحفظة وشوف نقاط بيزات."],["النقاط اللي ظهرت"],[["التقييم اتحفظ وظهر في لوحة الإدارة"],["نقاط بيزات اتضافت صح بعد الاشتراك"]]),
S("التجميد والتعديل والإلغاء","خدمة العملاء",["جمّد الاشتراك يومين.","غيّر عنوان الزبون.","الغِ الاشتراك واطلب استرجاع."],["مبلغ الاسترجاع: حسابك إنت مقابل اللي طلع في النظام"],[["المجمّد ما طلعش له بوكس، وتاريخ النهاية اتمدّ",1],["الاسترجاع = البوكسات الباقية × سعر اليوم − رسوم الإلغاء",1],["النظام رفض تجميد أكتر من الحد المتوقع"],["العنوان الجديد ظهر عند السواق"],["ما فيش بوكس طلع بعد آخر يوم توصيل"]]),
S("المالية","الإدارة",["افتح صفحة المالية وطلّع عمليات اشتراك التجربة."],["إجمالي اللي اتدفع مقابل إجمالي المسجّل"],[["كل دفعة وكل استرجاع مسجّلين بالمبلغ الصح",1],["العمولة محسوبة حسب طريقة الدفع والصافي ظاهر"]])
];
ST[0].info=["استخدم رقم موبايل حقيقي معاك، لأن كود التحقق بيوصل عليه واتساب."];
ST[2].info=["النظام على وضع التجربة: مفيش فلوس حقيقية بتتخصم. استخدم البيانات دي بالظبط.",
"كي نت (ينجح): من قائمة البنوك اختار KNET Test Card [KNET1]، رقم البطاقة 8888880000000001، الانتهاء 09/30، الرقم السري 1234.",
"كي نت (يفشل، عشان نجرّب الرفض): نفس الرقم 8888880000000001 بس الانتهاء 05/21، الرقم السري 1234.",
"فيزا (تنجح): الرقم 4508750015741019، الانتهاء 01/39، الرمز CVV 100.",
"فيزا (تترفض): نفس الرقم 4508750015741019 بس الانتهاء 05/22، الرمز CVV 100.",
"ماستركارد (تنجح): الرقم 5123450000000008، الانتهاء 01/39، الرمز CVV 100.",
"ديمة وApple Pay: مالهمش بيانات تجربة، وديمة مقفولة حالياً. لو ظهروا لك اكتب ده في التعليق وما تكملش بيهم.",
"ممنوع تستخدم بطاقتك الحقيقية."];
ST[3].info=["الأطباق المميزة هي اللي عليها علامة مميز في المنيو (زي اللحم والسلمون)."];
ST[6].info=["البوكس هو الكرتونة اللي فيها كل وجبات الزبون لليوم. كل زبون بوكس واحد، مش عدد الوجبات."];
ST[10].info=["رسوم الإلغاء 5 د.ك. سعر اليوم = المبلغ المدفوع ÷ عدد أيام المدة."];

// English copy for testers whose portal language is not Arabic (same order and same number of lines as ST,
// because answers are saved by position). Keep both in step when a station changes.
export const DUR_EN = { d1: 'One day', w1: 'One week', w2: 'Two weeks', nw: 'One month, no weekend', nf: 'One month, no Friday' };
export const ST_EN = [
S("Signing in to the app","Customer",["Open the app link and sign up with the test customer's mobile number.","Get the verification code and enter it."],["How many seconds did the code take?"],[["The code arrived on WhatsApp within a minute",1],["If WhatsApp did not arrive, the code arrived by email"],["The app switches between Arabic and English without getting mixed up"]]),
S("Choosing the package and duration","Customer",["Choose the package and duration written at the top.","Choose the start date and enter the address.","Try to make a second subscription for the same customer on the same days."],["The price that showed","Start and end dates"],[["The price matches the expected price",1],["The number of boxes matches the expected number",1],["The days off are right (Friday, or Friday and Saturday)"],["The system refused the second subscription on the same days"],["The address was saved with a location on the map"]]),
S("Payment","Customer + customer service",["Pay with the method assigned to you: KNET, Visa, Deema, payment link, or cash.","If cash: customer service activates the subscription from the admin panel."],["Payment method","Amount charged and transaction number"],[["Payment was done inside the app without sending you to the browser"],["The amount charged equals the price exactly",1],["The subscription activated by itself after payment",1],["Cash was activated only from an account allowed to activate"],["The customer got a confirmation message"]]),
S("Choosing meals (the tray)","Customer",["Open the tray and pick a dish for every slot on the test day.","Try picking two premium dishes (beef, salmon) on the same day.","Remove an ingredient from a dish, and try a dish with an ingredient the customer is allergic to.","Leave one whole day without choosing."],["The dishes you chose for the test day"],[["The number of slots equals the package's meals and snacks",1],["The grams shown are the cooked weight"],["The system allowed only one premium dish a day"],["A warning (at your own risk) showed for the ingredient that cannot be removed"],["The day you left was filled automatically, with no repeats and nothing the customer dislikes"]]),
S("Chef report","Kitchen",["Open the chef report for the test day.","From your choices sheet, count how many times each dish is ordered, and compare."],["The count in the report against your own count"],[["Dish counts match the customers' choices exactly",1],["The report shows counts only, no customer names"],["Grams are split correctly (100 / 150 / 200)"],["Removed ingredients and notes are shown, and the Arabic has an English translation"]]),
S("Cooking and marking","Kitchen",["The chef marks each dish (done) on the screen as soon as it is ready."],["Time of the first and last dish"],[["The mark was saved and showed at packaging"],["The screen is clear for the chef and did not freeze"]]),
S("Packaging and stickers","Packaging",["Print the box stickers for the test day.","Fill every box according to the packing list.","Open two random boxes and match what is inside with the customer's choice."],["Number of stickers printed","Numbers of the two boxes you opened"],[["One box per customer, two for double",1],["What is inside the box matches the customer's choice",1],["Allergies and removed ingredients are written on the sticker",1],["The customer's name is as they wrote it, and dish names are in Arabic and English"],["The scan code is printed and clear"]]),
S("Loading the car","Driver",["The driver signs in with his mobile number.","He scans every box while loading.","He searches by subscription number or customer phone."],["Number of boxes loaded"],[["Boxes loaded equals the day's boxes",1],["The scanner read every code the first time"],["The search showed the customer's status (active, frozen, ended)"],["The page showed in the driver's language"]]),
S("Delivery","Driver",["Deliver in the route order.","Take a proof-of-delivery photo at each address.","Record one box as (failed delivery) on purpose."],["Time of first and last delivery","The failure reason you recorded"],[["The proof photo was saved for every box",1],["The map location took you to the right address"],["The failed delivery showed for customer service"],["The customer saw (delivered) in the app"]]),
S("After delivery","Customer",["Open the calendar, go back to the delivery day and rate the meals.","Open the wallet and check the Bezat points."],["The points that showed"],[["The rating was saved and showed in the admin panel"],["Bezat points were added correctly after the subscription"]]),
S("Freeze, change and cancel","Customer service",["Freeze the subscription for two days.","Change the customer's address.","Cancel the subscription and ask for a refund."],["Refund amount: your own calculation against what the system showed"],[["No box went out on frozen days, and the end date moved",1],["Refund = boxes left × day price − cancellation fee",1],["The system refused a freeze longer than the expected limit"],["The new address showed for the driver"],["No box went out after the last delivery day"]]),
S("Finance","Management",["Open the finance page and pull the test subscription's transactions."],["Total paid against total recorded"],[["Every payment and every refund is recorded with the right amount",1],["The fee is calculated by payment method and the net is shown"]])
];
ST_EN[0].info=["Use a real mobile number that you have with you, because the verification code comes to it on WhatsApp."];
ST_EN[2].info=["The system is in test mode: no real money is charged. Use exactly these details.",
"KNET (succeeds): from the bank list choose KNET Test Card [KNET1], card number 8888880000000001, expiry 09/30, PIN 1234.",
"KNET (fails, to test a refusal): the same number 8888880000000001 but expiry 05/21, PIN 1234.",
"Visa (succeeds): number 4508750015741019, expiry 01/39, CVV 100.",
"Visa (refused): the same number 4508750015741019 but expiry 05/22, CVV 100.",
"Mastercard (succeeds): number 5123450000000008, expiry 01/39, CVV 100.",
"Deema and Apple Pay: they have no test details, and Deema is switched off for now. If they show up, write that in the comment and do not continue with them.",
"Do not use your own card."];
ST_EN[3].info=["Premium dishes are the ones marked premium in the menu (like beef and salmon)."];
ST_EN[6].info=["The box is the carton holding all of the customer's meals for the day. One box per customer, not one per meal."];
ST_EN[10].info=["Cancellation fee is 5 KD. Day price = amount paid ÷ number of days in the duration."];

// Package words used in the test runs (from the subscriptions system), for English testers
const WORDS = [
  ['كي نت: خلّيها تفشل مرة وبعدين ادفع صح', 'KNET: let it fail once, then pay correctly'], ['كاش (تفعيل من الإدارة)', 'Cash (activated by management)'],
  ['خسارة وزن', 'Weight loss'], ['خطة مخصصة', 'Custom plan'], ['دعم إبر التنحيف', 'Weight-loss injection support'], ['ضخامة', 'Bulking'], ['فتنس', 'Fitness'],
  ['وجبات غير محدودة بالجرامات', 'Unlimited meals by grams'], ['الباقة الشهرية للرجال', 'Monthly package for men'], ['الباقة الشهرية للسيدات', 'Monthly package for women'],
  ['يوم واحد', 'One day'], [' بدون ويك إند', ' (no weekend)'], ['و2 سناك', '+ 2 snacks'], ['وسناك', '+ 1 snack'], ['وجبتين', '2 meals'], ['وجبات', 'meals'],
  ['كي نت', 'KNET'], ['ماستركارد', 'Mastercard'], ['فيزا', 'Visa'], ['ديمة', 'Deema'], ['رابط دفع', 'Payment link'], ['كاش', 'Cash'],
]
// Arabic package / payment text from the subscriptions system -> English. Anything not in the list is left as it is.
export function planEn(s) {
  let out = String(s || '')
  for (const [a, e] of WORDS) out = out.split(a).join(e)
  return out.replace(/\s{2,}/g, ' ').trim()
}
