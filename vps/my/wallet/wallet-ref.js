/* بيزات لوكارب: تبويب «أكواد الإحالة» (9 ديسمبر 2026).
   المالك يتحكم بكل شي: الإحالة شغالة أو مسكّرة لكل الناس، الهدية والنسب الافتراضية،
   وكل كود لحاله: مفتوح/مسكّر، عميل أو مدرب، هدية خاصة، نسبة خاصة، وسعر خاص اختياري.
   كل البيزات تنحسب على الدينار اللي انْدفع فعلاً (بعد السعر الخاص والبيزات)، والسيرفر هو اللي يحسب. */
(function () {
  var V = document.getElementById('view'), TABS = document.getElementById('tabs'); if (!V || !TABS || !window.supabase) return;
  var sb = window.supabase.createClient('https://kuvccaqlyyskuvwoykbs.supabase.co', 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_',
    { auth: { persistSession: true, storageKey: 'locarb-portal-auth' } });
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var kd = function (n) { return Number(n || 0).toFixed(3); };
  var fmt = function (n) { return Number(n || 0).toLocaleString('en-US'); };
  var val = function (v) { return v == null ? '' : String(v); };
  function err(e) {
    var m = (e && e.message) || String(e);
    if (/owner_only/.test(m)) return 'هذا للملاك بس';
    if (/not_allowed/.test(m)) return 'ما عندك صلاحية';
    if (/taken/.test(m)) return 'هذا الكود مأخوذ، جرّب غيره';
    if (/bad_code/.test(m)) return 'الكود من 4 إلى 10 حروف وأرقام إنجليزي، وفيه حرف واحد على الأقل';
    if (/bad_phone/.test(m)) return 'رقم الموبايل غلط (8 أرقام)';
    if (/no_code/.test(m)) return 'اكتب كود لهذا الشخص';
    if (/check|bad_value/.test(m)) return 'في رقم برا الحدود المسموحة';
    return 'صار خطأ: ' + m;
  }
  var css = document.createElement('style');
  css.textContent =
    '.rf-card{background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:12px 14px;margin-top:10px}' +
    '.rf-card.off{opacity:.6}.rf-h{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}' +
    '.rf-code{font-weight:800;letter-spacing:.08em;direction:ltr;font-size:1.05rem}.rf-sub{color:var(--muted);font-size:.8rem;margin-top:2px}' +
    '.rf-stats{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}.rf-ed{margin-top:10px;display:grid;gap:8px}' +
    '.rf-ed[hidden]{display:none}.rf-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.rf-msg{font-size:.85rem;margin-top:6px;font-weight:600}' +
    '.rf-top{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px}.rf-top input{flex:1;min-width:160px;border:1px solid var(--line);border-radius:12px;padding:10px 12px;background:var(--surface)}';
  document.head.appendChild(css);

  var S = { d: null, q: '', open: null, msg: '', oc: null };

  function setHtml(s) {
    return '<div class="sec"><h3>الإعدادات العامة</h3>' +
      '<label class="sw"><span>الإحالة شغّالة<small class="hint" style="display:block">لو سكّرتها، ما في كود يشتغل لأي أحد</small></span><input type="checkbox" class="rf-s" data-k="referral_on"' + (s.referral_on ? ' checked' : '') + (S.d.can_edit ? '' : ' disabled') + '></label>' +
      '<label class="sw"><span>بالفاكيوم</span><input type="checkbox" class="rf-s" data-k="vac_referral_on"' + (s.vac_referral_on ? ' checked' : '') + (S.d.can_edit ? '' : ' disabled') + '></label>' +
      '<label class="sw"><span>بالاشتراكات</span><input type="checkbox" class="rf-s" data-k="sub_referral_on"' + (s.sub_referral_on ? ' checked' : '') + (S.d.can_edit ? '' : ' disabled') + '></label>' +
      '<div class="grid2" style="margin-top:8px">' +
        f('هدية العميل الجديد', 'friend_points', s.friend_points, 'بيزة (' + kd(s.friend_points * s.point_value_kd) + ' د.ك)', 'rf-g') +
        f('صاحب الكود بالفاكيوم', 'vac_per_kd', s.vac_per_kd, 'بيزة عن كل دينار انْدفع', 'rf-g') +
        f('صاحب الكود: أول اشتراك', 'sub_per_kd', s.sub_per_kd, 'بيزة عن كل دينار', 'rf-g') +
        f('صاحب الكود: التجديدات', 'sub_renew_per_kd', s.sub_renew_per_kd, 'بيزة عن كل دينار، أول ' + fmt(s.renew_max) + ' تجديدات', 'rf-g') +
      '</div>' +
      (S.d.can_edit ? '<div class="rf-row"><button type="button" class="btn" id="rfSaveG">احفظ الإعدادات</button></div>' : '') +
      '<p class="hint">كل البيزات تنحسب على الدينار اللي دفعه العميل فعلاً، بعد السعر الخاص والبيزات، وبدون التوصيل.</p></div>';
  }
  function f(label, k, v, small, cls, type) {
    return '<label class="f"><span>' + label + '</span><input class="' + cls + '" data-k="' + k + '" inputmode="decimal" ' + (type ? 'type="' + type + '" ' : '') + 'value="' + esc(val(v)) + '"' + (S.d.can_edit ? '' : ' disabled') + '>' + (small ? '<small>' + small + '</small>' : '') + '</label>';
  }
  function codeHtml(c) {
    var s = S.d.settings, pv = s.point_value_kd;
    var gift = c.friend_points != null ? c.friend_points : s.friend_points, rate = c.vac_per_kd != null ? c.vac_per_kd : s.vac_per_kd;
    var h = '<div class="rf-card' + (c.active ? '' : ' off') + '" data-id="' + c.id + '"><div class="rf-h"><div><span class="rf-code">' + esc(c.code) + '</span> ' +
      (c.kind === 'trainer' ? '<span class="chip gold">مدرب</span>' : '<span class="chip">عميل</span>') + ' ' +
      (c.active ? '<span class="chip app">مفتوح</span>' : '<span class="chip bad">مسكّر</span>') +
      '<div class="rf-sub">' + esc(c.name || '—') + ' · <span dir="ltr">' + esc(c.phone || '') + '</span>' + (c.note ? ' · ' + esc(c.note) : '') + '</div></div>' +
      (S.d.can_edit ? '<button type="button" class="pill rf-edit">' + (S.open === c.id ? 'سكّر' : 'عدّل') + '</button>' : '') + '</div>' +
      '<div class="rf-stats"><span class="chip">' + fmt(c.friends) + ' عميل من طرفه</span><span class="chip">كسب ' + fmt(c.earned) + ' بيزة (' + kd(c.earned * pv) + ' د.ك)</span>' +
      '<span class="chip">الهدية ' + fmt(gift) + (c.friend_points != null ? ' (خاصة)' : '') + '</span><span class="chip">' + fmt(rate) + ' / د.ك' + (c.vac_per_kd != null ? ' (خاصة)' : '') + '</span>' +
      (c.special_kd ? '<span class="chip vacuum">سعر خاص ' + kd(c.special_kd) + ' د.ك · انستخدم ' + fmt(c.special_used) + (c.special_max_uses ? ' من ' + fmt(c.special_max_uses) : '') + '</span>' : '') + '</div>';
    if (S.open === c.id) h += editHtml(c);
    return h + '</div>';
  }
  function editHtml(c) {
    var until = c.special_until ? new Date(new Date(c.special_until).getTime() + 3 * 3600 * 1000).toISOString().slice(0, 10) : '';
    return '<div class="rf-ed">' +
      '<label class="sw"><span>الكود مفتوح</span><input type="checkbox" class="rf-e" data-k="active"' + (c.active ? ' checked' : '') + '></label>' +
      '<label class="f"><span>النوع</span><select class="rf-e" data-k="kind"><option value="customer"' + (c.kind !== 'trainer' ? ' selected' : '') + '>عميل</option><option value="trainer"' + (c.kind === 'trainer' ? ' selected' : '') + '>مدرب / مشهور</option></select></label>' +
      '<div class="grid2">' + f('الكود', 'code', c.code, '4 إلى 10 حروف وأرقام', 'rf-e') + f('ملاحظة', 'note', c.note, 'مثلاً اسم الجيم', 'rf-e') + '</div>' +
      '<div class="grid2">' + f('هدية العميل الجديد', 'friend_points', c.friend_points, 'فاضي = الافتراضي', 'rf-e') + f('بالفاكيوم / د.ك', 'vac_per_kd', c.vac_per_kd, 'فاضي = الافتراضي', 'rf-e') + '</div>' +
      '<div class="grid2">' + f('أول اشتراك / د.ك', 'sub_per_kd', c.sub_per_kd, 'فاضي = الافتراضي', 'rf-e') + f('التجديدات / د.ك', 'sub_renew_per_kd', c.sub_renew_per_kd, 'فاضي = الافتراضي', 'rf-e') + '</div>' +
      '<div class="sec" style="margin:0"><h3>سعر خاص بالفاكيوم (اختياري)</h3>' +
      '<div class="grid2">' + f('ينقص من الطلب', 'special_kd', c.special_kd, 'د.ك، فاضي = بدون سعر خاص', 'rf-e') + f('أقل طلب', 'special_min_kd', c.special_min_kd, 'د.ك قبل التوصيل', 'rf-e') + '</div>' +
      '<div class="grid2">' + f('أقصى عدد استخدام', 'special_max_uses', c.special_max_uses, 'فاضي = بدون حد', 'rf-e') + f('آخر يوم', 'special_until', until, '', 'rf-e', 'date') + '</div>' +
      '<label class="sw"><span>للعملاء الجدد بس</span><input type="checkbox" class="rf-e" data-k="special_new_only"' + (c.special_new_only ? ' checked' : '') + '></label>' +
      '<p class="hint">مرة وحدة لكل رقم موبايل. ما يقدر يستخدم بيزاته بنفس الطلب. يبان للعميل «سعر خاص بكود ' + esc(c.code) + '».</p></div>' +
      '<div class="rf-row"><button type="button" class="btn rf-save">احفظ</button><button type="button" class="btn ghost rf-cancel">إلغاء</button></div><div class="rf-msg"></div></div>';
  }
  function newHtml() {
    return '<div class="sec"><h3>كود جديد لمدرب أو مشهور</h3><div class="grid2">' +
      '<label class="f"><span>الاسم</span><input id="rfnName" maxlength="60"></label>' +
      '<label class="f"><span>الموبايل</span><input id="rfnPhone" inputmode="numeric" maxlength="11" dir="ltr"></label></div>' +
      '<label class="f"><span>الكود</span><input id="rfnCode" maxlength="10" dir="ltr" style="text-transform:uppercase;letter-spacing:.1em" placeholder="COACHALI"></label>' +
      '<div class="rf-row"><button type="button" class="btn dark" id="rfNew">سوّ الكود</button></div><div class="rf-msg" id="rfnMsg"></div>' +
      '<p class="hint">بعدها افتح «عدّل» على الكود وحط الهدية أو النسبة أو السعر الخاص.</p></div>';
  }
  function paint() {
    var d = S.d, list = d.codes || [];
    var tr = list.filter(function (c) { return c.kind === 'trainer'; }).length;
    var h = '<div class="kpis"><div class="kpi"><span>أكواد شغّالة</span><b class="num">' + fmt(list.filter(function (c) { return c.active; }).length) + '</b><small>' + fmt(tr) + ' مدرب</small></div>' +
      '<div class="kpi"><span>عملاء جوا بكود</span><b class="num">' + fmt(list.reduce(function (a, c) { return a + Number(c.friends || 0); }, 0)) + '</b></div></div>';
    var oc = S.oc;
    if (oc && oc.since) {
      var b = oc.before || {}, a = oc.after || {};
      var row = function (t, x, y) { return '<div class="kv"><span>' + t + '</span><span class="num">' + x + ' ← ' + y + '</span></div>'; };
      h += '<div class="sec"><h3>تجربة عرض الكمية (15 وادفع 12 + ' + fmt(oc.points) + ' بيزة)</h3>' +
        '<p class="hint">آخر ' + oc.days + ' يوم مقابل نفس المدة قبلها (قبل ← بعد)</p>' +
        row('طلبات باليوم', b.per_day, a.per_day) + row('متوسط الطلب د.ك', kd(b.avg_kd), kd(a.avg_kd)) + row('متوسط الوجبات', b.avg_meals, a.avg_meals) +
        row('طلبات 15 وجبة وفوق', b.big_share + '%', a.big_share + '%') + row('المبيعات د.ك', kd(b.kd), kd(a.kd)) +
        '<div class="kv"><span>هدايا انعطت / انتهت</span><span class="num">' + fmt(oc.gift_given) + ' / ' + fmt(oc.gift_expired) + ' بيزة</span></div>' +
        '<div class="kv"><span>بيزات انصرفت بالطلبات</span><span class="num">' + kd(oc.redeemed_kd) + ' د.ك</span></div></div>';
    }
    h += setHtml(d.settings);
    if (d.can_edit) h += newHtml();
    h += '<div class="rf-top"><input id="rfQ" placeholder="دوّر بالكود أو الاسم أو الرقم" value="' + esc(S.q) + '"><button type="button" class="pill" id="rfGo">بحث</button></div>';
    h += S.msg ? '<p class="rf-msg">' + esc(S.msg) + '</p>' : '';
    h += list.length ? list.map(codeHtml).join('') : '<div class="empty">' + (S.q ? 'ما لقينا كود' : 'لين الحين ما في أحد جاب عميل بكوده. دوّر على عميل عشان تعدّل كوده، أو سوّ كود لمدرب.') + '</div>';
    V.innerHTML = h;
  }
  async function load() {
    V.innerHTML = '<div class="empty">جاري التحميل…</div>';
    var r = await sb.rpc('bezat_admin_ref_list', { p_q: S.q });
    if (r.error) { V.innerHTML = '<div class="empty">' + esc(err(r.error)) + '</div>'; return; }
    S.d = r.data;
    try { var oc = await sb.rpc('vacuum_offer_compare'); S.oc = oc && !oc.error ? oc.data : null; } catch (e) { S.oc = null; }
    paint();
  }
  function num(v) { v = String(v || '').replace(/[٠-٩]/g, function (c) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(c); }).trim(); return v === '' ? '' : v; }

  V.addEventListener('click', async function (e) {
    if (!S.d || !TABS.querySelector('[data-t="x-ref"].on')) return;
    var t = e.target;
    if (t.id === 'rfGo') { S.q = (document.getElementById('rfQ') || {}).value || ''; S.msg = ''; load(); return; }
    if (t.id === 'rfSaveG') {
      var p = {}; V.querySelectorAll('.rf-s').forEach(function (x) { p[x.dataset.k] = x.checked; });
      V.querySelectorAll('.rf-g').forEach(function (x) { if (num(x.value) !== '') p[x.dataset.k] = Math.round(Number(num(x.value))); });
      if (!p.referral_on && !confirm('تسكّر الإحالة لكل الناس؟ ما في كود بيشتغل.')) return;
      t.disabled = true; var r = await sb.rpc('bezat_admin_ref_settings', { p: p });
      if (r.error) { t.disabled = false; S.msg = err(r.error); paint(); return; }
      S.d = r.data; S.msg = 'انحفظت الإعدادات ✓'; paint(); return;
    }
    if (t.id === 'rfNew') {
      var m = document.getElementById('rfnMsg');
      var body = { name: document.getElementById('rfnName').value, phone: num(document.getElementById('rfnPhone').value), code: document.getElementById('rfnCode').value, kind: 'trainer' };
      t.disabled = true; var r2 = await sb.rpc('bezat_admin_ref_save', { p: body });
      if (r2.error) { t.disabled = false; m.textContent = err(r2.error); return; }
      S.q = body.code.toUpperCase(); S.open = r2.data.id; S.msg = 'انسوّى الكود ✓ كمّل الإعدادات تحت'; load(); return;
    }
    var card = t.closest('.rf-card'); if (!card) return;
    var id = card.getAttribute('data-id');
    if (t.classList.contains('rf-edit') || t.classList.contains('rf-cancel')) { S.open = S.open === id ? null : id; S.msg = ''; paint(); return; }
    if (t.classList.contains('rf-save')) {
      var p2 = { id: id };
      card.querySelectorAll('.rf-e').forEach(function (x) {
        var k = x.dataset.k;
        if (x.type === 'checkbox') p2[k] = x.checked;
        else if (k === 'kind' || k === 'note' || k === 'code') p2[k] = x.value;
        else if (k === 'special_until') p2[k] = x.value ? x.value + 'T23:59:00+03:00' : '';
        else p2[k] = num(x.value);
      });
      var c = (S.d.codes || []).filter(function (x) { return x.id === id; })[0];
      if (c && p2.code && p2.code.toUpperCase() === c.code) delete p2.code;
      if (c && c.active && !p2.active && !confirm('تسكّر كود ' + c.code + '؟ ما راح يشتغل لأي أحد، وصاحبه ما ياخذ بيزات جديدة.')) return;
      t.disabled = true; var r3 = await sb.rpc('bezat_admin_ref_save', { p: p2 });
      if (r3.error) { t.disabled = false; card.querySelector('.rf-msg').textContent = err(r3.error); return; }
      S.open = null; S.msg = 'انحفظ ✓'; load();
    }
  });
  V.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.id === 'rfQ') { e.preventDefault(); S.q = e.target.value; S.msg = ''; load(); } });

  function toggle(cls) { [].forEach.call(TABS.children, function (x) { x.classList.toggle('on', x.getAttribute('data-t') === cls); }); }
  (function add() {
    if (TABS.querySelector('[data-t="x-ref"]')) return;
    var b = document.createElement('button'); b.type = 'button'; b.setAttribute('data-t', 'x-ref'); b.textContent = 'أكواد الإحالة';
    b.addEventListener('click', function (e) { e.stopPropagation(); toggle('x-ref'); S.open = null; S.msg = ''; load(); }, true);
    TABS.appendChild(b);
  })();
})();
