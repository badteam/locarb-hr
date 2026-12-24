/* بيزات لوكارب: تبويبات «معلومات» و«الإشعارات» و«ماركتينج». v5 2 ديسمبر 2026 (كود إحالة من الموظف) — النصوص كويتية، البحث ما يعيد تحميل الصفحة، والعميل الموقوف ما ينعطى هدية. */
(function () {
  var V = document.getElementById('view'), TABS = document.getElementById('tabs'); if (!V || !TABS || !window.supabase) return;
  var sb = window.supabase.createClient('https://kuvccaqlyyskuvwoykbs.supabase.co', 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_',
    { auth: { persistSession: true, storageKey: 'locarb-portal-auth' } });
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var kd = function (n) { return Number(n || 0).toFixed(3); };
  var fmt = function (n) { return Number(n || 0).toLocaleString('en-US'); };
  function kpi(t, v, s) { return '<div class="kpi"><span>' + t + '</span><b class="num">' + v + '</b>' + (s ? '<small>' + s + '</small>' : '') + '</div>'; }
  function dstr(iso) { if (!iso) return '—'; var d = new Date(new Date(iso).getTime() + 3 * 3600 * 1000); return d.getUTCDate() + '/' + (d.getUTCMonth() + 1); }
  function err(e) {
    var m = (e && e.message) || String(e);
    if (/owner_only/.test(m)) return 'هذا للملاك بس';
    if (/not_allowed/.test(m)) return 'ما عندك صلاحية';
    if (/customer_on_hold/.test(m)) return 'هذا العميل موقوف عن البيزات لين تنتهي المراجعة، ما تقدر تعطيه هدية الحين';
    if (/message_required/.test(m)) return 'اكتب الرسالة أول';
    if (/bad_gift/.test(m)) return 'الهدية لازم تكون بين 0 و 20,000 بيزة';
    if (/no_card/.test(m)) return 'العميل ما عنده كرت البيزات على تلفونه، أرسل له واتساب';
    return 'صار خطأ: ' + m;
  }
  var DEV = { iphone: 'آيفون', android: 'أندرويد', computer: 'كمبيوتر', unknown: 'مو معروف' };
  var HELP = {
    near_branch: 'لما العميل يقرب من فرع، كرت Apple يطلع على شاشة القفل بهالرسالة. (جوجل ما يدعم الموقع.)',
    expiry_15: 'قبل ما تروح البيزات بـ 15 يوم يوصل العميل تنبيه. اللي ما يوصله التنبيه ما تروح بيزاته، وبيزات الإحالة ما تنتهي أبداً. بالرسالة تقدر تكتب {name} و {points} و {date}.',
    birthday: 'يوم ميلاد العميل توصله تهنئة وهدية بيزات. تاريخ الميلاد من تطبيق الاشتراكات.',
    top_customers: 'نطلّع قائمة العملاء اللي طلبوا وايد بالأيام اللي تحددها، مع هدية.',
    winback: 'العميل اللي عنده رصيد وما طلب من فترة يوصله تذكير برصيده.',
    new_meal: 'لما تنزل وجبة جديدة بالمنيو يوصل الخبر لكل اللي عندهم الكرت.'
  };
  function toggle(cls) { [].forEach.call(TABS.children, function (x) { x.classList.toggle('on', x.getAttribute('data-t') === cls); }); }

  /* ---------- معلومات ---------- */
  async function info() {
    V.innerHTML = '<div class="empty">جاري التحميل…</div>';
    var r = await sb.rpc('bezat_admin_insights'); if (r.error) { V.innerHTML = '<div class="empty">' + esc(err(r.error)) + '</div>'; return; }
    var d = r.data, dv = d.devices || {}, tot = 0; Object.keys(dv).forEach(function (k) { tot += dv[k]; });
    var exp = d.expiring_60d || {}, rf = d.referral || {};
    var h = '<div class="kpis">' +
      kpi('محافظ فيها رصيد', fmt(d.wallets), '') +
      kpi('بيزات عند العملاء', kd(d.liability_kd) + ' د.ك', 'مبلغ ممكن ينصرف علينا') +
      kpi('انصرف لين الحين', kd(d.redeemed_total_kd) + ' د.ك', '') +
      kpi('كروت Apple Wallet', fmt(d.apple_cards), 'عملاء حمّلوا الكرت') +
      kpi('عندهم رصيد وغايبين', fmt(d.idle_with_balance), 'ما طلبوا من 30 يوم') +
      kpi('تنتهي خلال 60 يوم', fmt(exp.customers), kd(exp.kd) + ' د.ك') + '</div>';
    h += '<div class="sec"><h3>نوع التلفون (من الطلبات)</h3>' + (tot ? Object.keys(dv).sort(function (a, b) { return dv[b] - dv[a]; }).map(function (k) {
      return '<div class="kv"><span>' + (DEV[k] || esc(k)) + '</span><span class="num">' + fmt(dv[k]) + ' · ' + Math.round(dv[k] / tot * 100) + '%</span></div>'; }).join('') +
      '<p class="hint">من ' + dstr(d.devices_since) + ' (قبلها ما كان ينسجّل).</p>' : '<p class="hint">ينسجّل من 2 ديسمبر مع كل طلب جديد، انطر أول الطلبات.</p>') + '</div>';
    h += '<div class="sec"><h3>الإحالة</h3><div class="kv"><span>الحالة</span><span>' + (rf.on ? '<span class="chip app">شغّالة</span>' : '<span class="chip">مسكّرة</span>') + '</span></div>' +
      '<div class="kv"><span>اللي جاب ربعه</span><span class="num">' + fmt(rf.per_kd) + ' بيزة / د.ك (أول اشتراك) + ' + fmt(rf.renew_per_kd) + ' / د.ك أول ' + fmt(rf.renew_max) + ' تجديدات</span></div>' +
      '<div class="kv"><span>العميل الجديد</span><span>هدية بيزات · التفاصيل بتبويب «أكواد الإحالة»</span></div>' +
      '<div class="kv"><span>إحالات اندفعت</span><span class="num">' + fmt(rf.paid) + '</span></div></div>';
    h += '<div class="sec"><h3>أعلى 10 أرصدة</h3>' + ((d.top || []).length ? d.top.map(function (t, i) {
      return '<div class="kv"><span>' + (i + 1) + '. ' + esc(t.name || '—') + ' <small class="num" dir="ltr">' + esc(t.phone) + '</small></span><span class="num">' + fmt(t.bal) + ' · ' + fmt(t.orders) + ' طلب</span></div>'; }).join('') : '<p class="hint">ما فيه</p>') + '</div>';
    V.innerHTML = h;
  }

  /* ---------- الإشعارات ---------- */
  var NOTI = null;
  async function notify() {
    V.innerHTML = '<div class="empty">جاري التحميل…</div>';
    var r = await sb.rpc('bezat_notify_get'); if (r.error) { V.innerHTML = '<div class="empty">' + esc(err(r.error)) + '</div>'; return; }
    NOTI = r.data; paintNotify();
  }
  function paintNotify(msg) {
    var pend = {}; (NOTI.pending || []).forEach(function (p) { pend[p.kind] = p.n; });
    V.innerHTML = (msg ? '<div class="banner">' + esc(msg) + '</div>' : '') +
      '<p class="hint">كل نوع: <b>تشغيل/إطفاء</b>، و<b>تلقائي</b> (ينرسل بروحه) أو <b>بموافقة</b> (ينطر واحد منكم يضغط «أرسل»). بالرسالة تقدر تكتب {name} و {balance}.</p>' +
      (NOTI.rules || []).map(function (x) {
        return '<div class="sec nx" data-k="' + esc(x.kind) + '"><div class="kv"><h3 style="margin:0">' + esc(x.title_ar) + '</h3>' +
          '<label class="sw"><input type="checkbox" class="n-on"' + (x.on_ ? ' checked' : '') + '> ' + (x.on_ ? 'شغّال' : 'طافي') + '</label></div>' +
          '<p class="hint">' + esc(HELP[x.kind] || '') + '</p>' +
          '<div class="filters"><button type="button" class="n-mode' + (x.auto ? ' on' : '') + '" data-auto="1">تلقائي</button><button type="button" class="n-mode' + (!x.auto ? ' on' : '') + '" data-auto="0">بموافقة</button></div>' +
          '<textarea class="n-msg" rows="2" maxlength="300" style="width:100%;border:1px solid var(--line);border-radius:12px;padding:10px;font:inherit">' + esc(x.message || '') + '</textarea>' +
          (x.kind === 'new_meal' ? '<div class="kv" style="gap:8px"><input class="n-meal" placeholder="اسم الوجبة الجديدة" style="flex:1;border:1px solid var(--line);border-radius:12px;padding:10px;font:inherit"><button type="button" class="btn n-meal-go">أرسل الخبر</button></div>' : '') +
          (pend[x.kind] ? '<div class="pend"><p class="hint"><b class="num">' + pend[x.kind] + '</b> رسالة تنطر موافقتك.</p><div class="filters"><button type="button" class="n-list">شوف الأسماء</button><button type="button" class="n-send">أرسل للكل</button><button type="button" class="n-skip">تجاهل</button></div><div class="n-names"></div></div>' : '') +
          '<button type="button" class="btn n-save">حفظ</button></div>';
      }).join('') + '<p class="hint">انرسل آخر 30 يوم: <b class="num">' + fmt(NOTI.sent_30d) + '</b>. الرسايل توصل على كرت Apple للعملاء اللي حمّلوه (الكرت الجديد). العروض تنحسب كل ساعة.</p>';
  }
  V.addEventListener('click', async function (e) {
    var box = e.target.closest('.nx'); if (!box || !NOTI) return;
    if (e.target.closest('.n-mode')) { [].forEach.call(box.querySelectorAll('.n-mode'), function (b) { b.classList.toggle('on', b === e.target.closest('.n-mode')); }); return; }
    var kind = box.getAttribute('data-k'), rr;
    if (e.target.closest('.n-list')) {
      rr = await sb.rpc('bezat_notify_pending', { p_kind: kind }); if (rr.error) { paintNotify(err(rr.error)); return; }
      box.querySelector('.n-names').innerHTML = (rr.data || []).map(function (q) { return '<div class="kv"><span>' + esc(q.name || '—') + ' <small class="num" dir="ltr">' + esc(q.phone) + '</small></span><span>' + esc(q.message) + (q.gift ? ' · +' + fmt(q.gift) : '') + '</span></div>'; }).join('');
      return;
    }
    if (e.target.closest('.n-send') || e.target.closest('.n-skip')) {
      var send = !!e.target.closest('.n-send');
      if (send && !confirm('ترسل هالرسايل لكل الأسماء؟')) return;
      rr = await sb.rpc('bezat_notify_decide', { p_kind: kind, p_ids: null, p_send: send }); if (rr.error) { paintNotify(err(rr.error)); return; }
      NOTI = rr.data.state; paintNotify((send ? 'انرسل ' : 'انتجاهل ') + rr.data.done + (rr.data.skipped ? ' · ' + rr.data.skipped + ' موقوفين ما انرسل لهم' : '') + ' ✓'); return;
    }
    if (e.target.closest('.n-meal-go')) {
      var meal = box.querySelector('.n-meal').value.trim(); if (meal.length < 2) return;
      rr = await sb.rpc('bezat_notify_new_meal', { p_meal: meal });
      if (rr.error) { paintNotify(/rule_off/.test(rr.error.message) ? 'شغّل «وجبة جديدة نزلت» واحفظ أول' : err(rr.error)); return; }
      NOTI = rr.data.state; paintNotify('انجهز الخبر لـ ' + rr.data.queued + ' عميل ✓'); return;
    }
    if (!e.target.closest('.n-save')) return;
    var p = { on: box.querySelector('.n-on').checked, auto: box.querySelector('.n-mode.on').getAttribute('data-auto') === '1', message: box.querySelector('.n-msg').value };
    var r = await sb.rpc('bezat_notify_set', { p_kind: kind, p: p });
    if (r.error) { paintNotify(err(r.error)); return; }
    NOTI = r.data; paintNotify('انحفظ ✓');
  });

  /* ---------- ماركتينج: منو وقّف وليش، والإرسال لعميل واحد ---------- */
  var MK = { seg: 'idle', days: 14, q: '', data: null, open: null, page: 1 };
  var MK_PER = 30; // the list shows 30 a page; tap a name to open the message
  var RSN = { pay_failed: ['bad', 'الدفع فشل وما رجع'], cancelled: ['bad', 'آخر طلب انلغى'], one_time: ['wait', 'طلب مرة وحدة بس'], stopped: ['', 'كان يطلب ووقّف'] };
  function waText(r) {
    var nm = String(r.name || '').split(' ')[0] || '';
    if (r.reason === 'pay_failed') return 'هلا ' + nm + '، لاحظنا إن طلبك الأخير من لوكارب ما كمل. تقدر تطلب من جديد من هالرابط: https://locarbkw.com/vacuum/ ولو واجهتك أي مشكلة بالدفع رد علينا هني ونساعدك.';
    return 'هلا ' + nm + '، وحشنا في لوكارب.' + (r.fav ? ' ' + r.fav + ' ينطرك.' : '') + (r.bal > 0 ? ' عندك ' + fmt(r.bal) + ' بيزة في حسابك تقدر تستخدمها في طلبك الجاي.' : '') + ' اطلب من هني: https://locarbkw.com/vacuum/';
  }
  async function mkt(listOnly) {
    if (!listOnly) V.innerHTML = '<div class="empty">جاري التحميل…</div>';
    else if (document.getElementById('mk-list')) document.getElementById('mk-list').innerHTML = '<div class="empty">جاري البحث…</div>';
    var r = await sb.rpc('bezat_marketing', { p: { seg: MK.seg, days: MK.days, q: MK.q } });
    if (r.error) { V.innerHTML = '<div class="empty">' + esc(err(r.error)) + '</div>'; return; }
    MK.data = r.data; MK.page = 1; paintMkt(null, listOnly);
  }
  function rowsHtml(msg) {
    var d = MK.data, all = d.rows || [], pages = Math.max(1, Math.ceil(all.length / MK_PER));
    if (MK.page > pages) MK.page = pages; if (MK.page < 1) MK.page = 1;
    var from = (MK.page - 1) * MK_PER;
    var pager = pages > 1 ? '<div class="filters" style="justify-content:center"><button type="button" data-mkpg="-1"' + (MK.page <= 1 ? ' disabled' : '') + '>السابق</button><small class="hint">صفحة ' + MK.page + ' من ' + pages + ' (' + fmt(all.length) + ' عميل)</small><button type="button" data-mkpg="1"' + (MK.page >= pages ? ' disabled' : '') + '>التالي</button></div>' : '';
    return (msg ? '<div class="banner">' + esc(msg) + '</div>' : '') + (all.slice(from, from + MK_PER).map(function (r, j) { var i = from + j;
      var rs = RSN[r.reason] || ['', r.reason], open = MK.open === r.id;
      return '<div class="sec mk" data-i="' + i + '"><div class="kv mk-h" style="cursor:pointer"><span><b>' + esc(r.name || '—') + '</b> <small class="num" dir="ltr">' + esc(r.phone) + '</small><br><small class="hint">' +
        fmt(r.orders) + ' طلب · ' + kd(r.spent) + ' د.ك' + (r.days_since != null ? ' · آخر طلب قبل ' + r.days_since + ' يوم' : '') + (r.fav ? ' · يحب ' + esc(r.fav) : '') + (r.bal > 0 ? ' · رصيده ' + fmt(r.bal) + ' بيزة' : '') + '</small></span>' +
        '<span><span class="chip ' + rs[0] + '">' + rs[1] + '</span>' + (r.hold ? ' <span class="chip bad">موقوف عن البيزات</span>' : '') + '</span></div>' +
        (open ? '<textarea class="mk-msg" rows="4" style="width:100%;border:1px solid var(--line);border-radius:12px;padding:10px;font:inherit">' + esc(waText(r)) + '</textarea>' +
          '<div class="kv" style="gap:8px"><label>هدية بيزات (اختياري) <input class="mk-gift" type="number" min="0" step="100" value="0" style="width:110px;border:1px solid var(--line);border-radius:10px;padding:6px"' + (r.hold || !r.has_card ? ' disabled' : '') + '></label></div>' +
          '<div class="filters"><button type="button" class="mk-wa">واتساب</button><button type="button" class="mk-card"' + (r.has_card ? '' : ' disabled') + '>على كرت البيزات</button></div>' +
          '<p class="hint">واتساب: يفتح المحادثة من تلفونك والرسالة مكتوبة، وانت تضغط إرسال. ' +
            (!r.has_card ? 'هالعميل ما عنده كرت البيزات، فما يوصله إشعار على الكرت ولا تقدر تعطيه هدية من هني.' : r.hold ? 'هالعميل موقوف عن البيزات لين المراجعة: تقدر ترسل له رسالة على الكرت بس بدون هدية.' : 'الكرت: يوصله إشعار على تلفونه، والهدية تنضاف لرصيده.') + '</p>' : '') + '</div>';
    }).join('') || '<p class="hint">ما فيه أحد بهالبحث.</p>') + pager;
  }
  function paintMkt(msg, listOnly) {
    var d = MK.data, t = d.tips || {}, br = d.by_reason || {};
    var sum = '<b class="num">' + fmt(d.count) + '</b> عميل · اشتروا قبل بـ <b class="num">' + kd(d.kd) + '</b> د.ك' +
      (Object.keys(br).length ? ' · ' + Object.keys(br).map(function (k) { return (RSN[k] || ['', k])[1] + ' ' + br[k]; }).join(' · ') : '');
    if (listOnly && document.getElementById('mk-list')) { document.getElementById('mk-list').innerHTML = rowsHtml(msg); document.getElementById('mk-sum').innerHTML = sum; return; }
    V.innerHTML =
      '<div class="sec"><h3>نصايح من الأرقام</h3>' +
      '<p>• <b class="num">' + fmt(t.one_time) + '</b> عميل طلبوا مرة وحدة بس، و<b class="num">' + fmt(t.repeat) + '</b> رجعوا طلبوا مرة ثانية. اللي طلب مرة وحدة أهم ناس تكلمهم: رسالة بعد أسبوع من أول طلب تفرق وايد.</p>' +
      (t.pay_failed_never_ordered ? '<p>• <b class="num">' + fmt(t.pay_failed_never_ordered) + '</b> عملاء حاولوا يدفعون والدفع فشل وما رجعوا. هذيل كانوا يبون يشترون، كلّمهم واتساب.</p>' : '') +
      '<p>• <b class="num">' + fmt(t.with_card) + '</b> بس عندهم كرت البيزات على تلفوناتهم. رسايل الكرت توصلهم هم بس، والباقين واتساب.</p></div>' +
      '<div class="sec"><h3>كود إحالة لعميل جديد</h3><p class="hint">العميل عطاك كود صاحبه على الواتساب؟ اكتب رقمه والكود هني قبل ما يدفع أول اشتراك.</p>' +
      '<div class="sbox" style="display:flex;gap:8px;flex-wrap:wrap"><input id="rf-ph" inputmode="tel" dir="ltr" placeholder="رقم العميل 9xxxxxxx" style="flex:1;min-width:140px">' +
      '<input id="rf-code" dir="ltr" maxlength="6" autocomplete="off" placeholder="كود صاحبه" style="flex:1;min-width:110px;text-transform:uppercase">' +
      '<button type="button" id="rf-go">سجّل</button></div><p class="hint" id="rf-msg"></p></div>' +
      '<div class="sec"><div class="filters">' + [['idle', 'غايبين'], ['one', 'طلبوا مرة وحدة'], ['failed', 'دفع فشل / انلغى'], ['top', 'أحسن العملاء']].map(function (x) {
        return '<button type="button" data-seg="' + x[0] + '"' + (MK.seg === x[0] && !MK.q ? ' class="on"' : '') + '>' + x[1] + '</button>'; }).join('') + '</div>' +
      (MK.seg === 'idle' && !MK.q ? '<div class="filters">' + [7, 14, 21, 30].map(function (n) { return '<button type="button" data-days="' + n + '"' + (MK.days === n ? ' class="on"' : '') + '>من ' + n + ' يوم</button>'; }).join('') + '</div>' : '') +
      '<div class="sbox"><input id="mk-q" type="search" enterkeyhint="search" placeholder="دوّر على عميل بالاسم أو الرقم" value="' + esc(MK.q) + '"></div>' +
      '<p class="hint" id="mk-sum">' + sum + '</p></div>' +
      '<div id="mk-list">' + rowsHtml(msg) + '</div>';
  }
  var RF = { bad_phone: 'الرقم لازم 8 أرقام.', bad_code: 'الكود غلط، تأكد منه.', self: 'هذا كود العميل نفسه، لازم كود صاحبه.', already: 'العميل مسجل له كود صاحب من قبل.', not_new: 'العميل اشترك عندنا قبل، الكود للعملاء الجدد بس.', off: 'الإحالة موقفة من الإعدادات.' };
  V.addEventListener('click', async function (e) {
    var b = e.target.closest('#rf-go'); if (!b) return;
    var dg = function (s) { return String(s || '').replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); }).replace(/\D/g, '').replace(/^(00965|965)(?=\d{8}$)/, ''); };
    var ph = dg(document.getElementById('rf-ph').value), code = String(document.getElementById('rf-code').value || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    var m = document.getElementById('rf-msg');
    if (!/^[24569]\d{7}$/.test(ph)) { m.textContent = RF.bad_phone; return; }
    if (code.length !== 6) { m.textContent = 'الكود 6 حروف وأرقام.'; return; }
    b.disabled = true; m.textContent = 'لحظة…';
    var r = await sb.rpc('bezat_ref_staff_use', { p_phone: ph, p_code: code });
    b.disabled = false;
    if (r.error) { m.textContent = err(r.error); return; }
    var d = r.data || {};
    if (d.ok) { m.textContent = 'تم. ' + (d.friend ? 'صاحبه ' + d.friend + '. ' : '') + 'العميل ياخذ أيام الهدية مع أول اشتراك، وصاحبه ياخذ بيزاته بعد 7 أيام من الدفع.'; document.getElementById('rf-ph').value = ''; document.getElementById('rf-code').value = ''; }
    else m.textContent = RF[d.error] || 'ما قدرنا نسجل الكود، جرّب مرة ثانية.';
  });
  var mkTimer;
  V.addEventListener('input', function (e) {
    if (e.target.id !== 'mk-q') return; clearTimeout(mkTimer);
    var v = e.target.value.trim();
    if (v.length && v.length < 3) return;   // نبدأ البحث بعد 3 حروف/أرقام
    mkTimer = setTimeout(function () { MK.q = v; MK.open = null; mkt(true); }, 900);
  });
  V.addEventListener('keydown', function (e) { if (e.target.id === 'mk-q' && e.key === 'Enter') { e.preventDefault(); clearTimeout(mkTimer); MK.q = e.target.value.trim(); MK.open = null; mkt(true); } });
  V.addEventListener('click', async function (e) {
    if (!MK.data || !document.getElementById('mk-q')) return;
    var b = e.target.closest('[data-seg]'); if (b) { MK.seg = b.getAttribute('data-seg'); MK.q = ''; MK.open = null; mkt(); return; }
    b = e.target.closest('[data-days]'); if (b) { MK.days = Number(b.getAttribute('data-days')); MK.open = null; mkt(); return; }
    b = e.target.closest('[data-mkpg]'); if (b) { MK.page += Number(b.getAttribute('data-mkpg')); MK.open = null; paintMkt(null, true); var l = document.getElementById('mk-list'); if (l) l.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
    var box = e.target.closest('.mk'); if (!box) return;
    var r = MK.data.rows[Number(box.getAttribute('data-i'))];
    if (e.target.closest('.mk-h')) { MK.open = MK.open === r.id ? null : r.id; paintMkt(null, true); return; }
    var text = (box.querySelector('.mk-msg') || {}).value || '';
    if (e.target.closest('.mk-wa')) { window.open('https://wa.me/965' + String(r.phone).replace(/\D/g, '').slice(-8) + '?text=' + encodeURIComponent(text), '_blank'); return; }
    if (e.target.closest('.mk-card')) {
      var gift = Math.max(0, Math.round(Number(box.querySelector('.mk-gift').value) || 0));
      if (text.trim().length < 2) { paintMkt('اكتب الرسالة أول', true); return; }
      if (!confirm('ترسل الرسالة على كرت ' + (r.name || 'العميل') + (gift ? ' مع هدية ' + fmt(gift) + ' بيزة' : ' بدون هدية (رسالة بس)') + '؟')) return;
      var btn = e.target.closest('.mk-card'); btn.disabled = true; btn.textContent = 'جاري الإرسال…';
      var rr = await sb.rpc('bezat_send_one', { p_cid: r.id, p_message: text, p_gift: gift });
      if (rr.error) { MK.open = r.id; paintMkt('ما انرسل: ' + err(rr.error), true); return; }
      MK.open = null; paintMkt('انرسل على كرت ' + (r.name || 'العميل') + (gift ? ' مع هدية ' + fmt(gift) + ' بيزة' : ' (رسالة بدون هدية)') + ' ✓ يوصله خلال دقيقة', true);
    }
  });

  function add(t, label, fn) {
    if (TABS.querySelector('[data-t="' + t + '"]')) return;
    var b = document.createElement('button'); b.type = 'button'; b.setAttribute('data-t', t); b.textContent = label;
    b.addEventListener('click', function (e) { e.stopPropagation(); toggle(t); fn(); }, true);
    TABS.appendChild(b);
  }
  add('x-info', 'معلومات', info);
  add('x-notify', 'الإشعارات', notify);
  add('x-mkt', 'ماركتينج', mkt);
})();
