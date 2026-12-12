// «وصولي في Claude»: what each Claude department covers + example questions (ar/en). Shared by both pages.
window.LC_DEPTS = {
  claude_ops:       { ar: 'مدير العمليات', en: 'Operations manager', icon: '🧭',
    what: { ar: 'كل الأقسام تحت (بدون رواتب أو بيانات شخصية).', en: 'Every department below (no salaries or personal data).' }, q: { ar: [], en: [] } },
  claude_media:     { ar: 'الميديا والتسويق', en: 'Media & marketing', icon: '📣',
    what: { ar: 'المنيو والسعرات، الأطباق الأكثر طلبًا، صوت العميل، الحملات الإعلانية.', en: 'Menu and calories, best-selling dishes, customer voice, ad campaigns.' },
    q: { ar: ['وش أكثر 10 أطباق انطلبت هالشهر؟', 'اكتب لي بوست عن أعلى طبق بروتين في المنيو مع سعراته', 'وش أكثر شي يشتكي منه العملاء هالأسبوع؟'],
         en: ['What were the 10 best-selling dishes this month?', 'Write a post about our highest-protein dish with its calories', 'What did customers complain about most this week?'] } },
  claude_inventory: { ar: 'المخزون والمشتريات', en: 'Inventory & purchasing', icon: '📦',
    what: { ar: 'الأرصدة، الحركات والتالف، فواتير الموردين، الموردين، طلبات الفروع.', en: 'Stock, movements and waste, supplier invoices, suppliers, branch requests.' },
    q: { ar: ['وش الأصناف اللي تحت الحد الأدنى في المطبخ المركزي؟', 'كم قيمة التالف هالشهر لكل فرع؟', 'كم باقي علينا لكل مورد؟'],
         en: ['Which items are below minimum in the central kitchen?', 'What was the waste value per branch this month?', 'How much do we still owe each supplier?'] } },
  claude_finance:   { ar: 'المالية والمبيعات', en: 'Finance & sales', icon: '💰',
    what: { ar: 'مبيعات الفروع، تكلفة الأطباق والهامش، مبيعات الفاكيوم، أرصدة الموردين.', en: 'Branch sales, dish cost and margin, vacuum sales, supplier balances.' },
    q: { ar: ['قارن مبيعات الفروع هالشهر بالشهر اللي قبله', 'وش الأطباق اللي هامشها أقل من 50%؟', 'كم بعنا فاكيوم هالأسبوع؟'],
         en: ['Compare branch sales this month with last month', 'Which dishes have a margin under 50%?', 'How much vacuum did we sell this week?'] } },
  claude_kitchen:   { ar: 'المطبخ', en: 'Kitchen', icon: '👨‍🍳',
    what: { ar: 'الوصفات والمقادير وطريقة الطبخ والسعرات.', en: 'Recipes, ingredients, method and nutrition.' },
    q: { ar: ['عطني وصفة الدجاج المشوي ومقاديرها', 'كم سعرات وبروتين صحن السلمون؟', 'وش الأطباق اللي فيها مكسرات؟'],
         en: ['Give me the grilled chicken recipe and its ingredients', 'How many calories and protein in the salmon plate?', 'Which dishes contain nuts?'] } },
  claude_fleet:     { ar: 'السيارات', en: 'Vehicles', icon: '🚚',
    what: { ar: 'مكان السيارات وسرعتها وتنبيهات GPS.', en: 'Vehicle location, speed and GPS alerts.' },
    q: { ar: ['وين السيارات الحين؟', 'أي سيارة تعدّت السرعة هالأسبوع؟'], en: ['Where are the vehicles now?', 'Which vehicle went over the speed limit this week?'] } },
  claude_subs:      { ar: 'الاشتراكات', en: 'Subscriptions', icon: '🥗',
    what: { ar: 'أعداد الاشتراكات والطلبات والتقييمات. بدون بيانات العملاء.', en: 'Subscription, order and rating totals. No customer data.' },
    q: { ar: ['كم اشتراك فعّال الحين وكم جديد هالأسبوع؟', 'وش متوسط تقييم الوجبات هالشهر؟'], en: ['How many active subscriptions now, and how many new this week?', 'What is the average meal rating this month?'] } }
};
window.LC_MCP_URL = 'https://kuvccaqlyyskuvwoykbs.supabase.co/functions/v1/locarb-mcp';
