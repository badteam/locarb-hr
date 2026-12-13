/* مبيعات الفاكيوم: قسم "الفواتير" — فلتر بنوع الفاتورة (أونلاين / كاش / كي نت عند الاستلام)، طريقة الدفع، وحالة الدفع،
   مع المجموع، وكل فاتورة تنفتح بتفاصيلها. Add-on like sources.js / paystate.js: re-inserts itself after every re-render of #view. */
(function () {
  var V = document.getElementById('view'); if (!V || !window.supabase) return;
  var sb = window.supabase.createClient('https://kuvccaqlyyskuvwoykbs.supabase.co', 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_',
    { auth: { persistSession: true, storageKey: 'locarb-portal-auth' } });
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var kd = function (n) { return Number(n || 0).toFixed(3); };
  var TYP = { online: 'أونلاين', cash: 'كاش', knet: 'كي نت عند الاستلام' };
  var METH = { apple_pay: 'Apple Pay', knet: 'كي نت أونلاين', card: 'بطاقة أونلاين', online: 'أونلاين', google_pay: 'Google Pay',
    cash: 'كاش', knet_door: 'كي نت عند الاستلام', link: 'رابط دفع (تأكيد يدوي)', restaurant: 'مدفوع بالمطعم' };
  var PAYST = { paid: 'مدفوع', due: 'لم يُحصّل', cancel: 'ملغي' };
  var STATUS = { new: 'جديد', prep: 'قيد التحضير', out: 'بالطريق', done: 'تم التسليم', cancel: 'ملغي' };
  var STN = { online: ['ok', '✓ مدفوع أونلاين'], paid_knet_door: ['ok', 'كي نت · تم التحصيل'], paid_cash: ['ok', 'كاش · تم التحصيل'],
    paid_restaurant: ['ok', 'مدفوع بالمطعم'], paid_link: ['ok', 'مدفوع بالرابط'], link_unopened: ['wait', 'الرابط ما انفتح'],
    link_opened: ['bad', 'انفتح الرابط وما دفع'], knet_due: ['wait', 'كي نت · لم يُحصّل'], cash_due: ['wait', 'كاش · لم يُحصّل'], cancel: ['bad', 'ملغي'] };
  var F = { typ: 'all', meth: 'all', pay: 'all', q: '', pg: 0 }, PER = 20;
  var cache = {}, busy = null, rows = null;

  function payGroup(r) { return r.st === 'cancel' || r.status === 'cancel' ? 'cancel' : (r.st === 'online' || r.st.indexOf('paid_') === 0) ? 'paid' : 'due'; }
  function kwToday() { return new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10); }
  function addDays(s, n) { var d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function range() {
    var r = 'month'; try { r = JSON.parse(localStorage.getItem('vac-sales-ui') || '{}').range || 'month'; } catch (e) {}
    var t = kwToday(), m0 = t.slice(0, 8) + '01';
    if (r === 'last_month') { var lm = addDays(m0, -1); return [lm.slice(0, 8) + '01', lm]; }
    if (r === '7') return [addDays(t, -6), t];
    if (r === '30') return [addDays(t, -29), t];
    if (r === '90') return [addDays(t, -89), t];
    if (r === 'custom') { var f = document.getElementById('from'), to = document.getElementById('to'); if (f && to && f.value && to.value) return [f.value, to.value]; }
    return [m0, t];
  }
  function when(s) {
    var d = new Date(new Date(s).getTime() + 3 * 3600 * 1000), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getUTCDate()) + '/' + p(d.getUTCMonth() + 1) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
  }
  // which rows pass every filter except `skip` (so each chip can show how many it would give)
  function pass(r, skip) {
    if (skip !== 'typ' && F.typ !== 'all' && r.typ !== F.typ) return false;
    if (skip !== 'meth' && F.meth !== 'all' && r.meth !== F.meth) return false;
    var g = payGroup(r);
    if (skip !== 'pay') { if (F.pay === 'all' ? g === 'cancel' : g !== F.pay) return false; }
    if (F.q) { var q = F.q.toLowerCase(); if ((String(r.no) + ' ' + (r.nm || '') + ' ' + (r.phone || '') + ' ' + (r.area || '')).toLowerCase().indexOf(q) < 0) return false; }
    return true;
  }
  function chips(key, opts) {
    return '<div class="ivchips" role="group">' + opts.map(function (o) {
      var n = rows.filter(function (r) { if (!pass(r, key)) return false; if (o[0] === 'all') return key !== 'pay' || payGroup(r) !== 'cancel';
        return (key === 'pay' ? payGroup(r) : r[key]) === o[0]; });
      var sum = n.reduce(function (a, r) { return a + Number(r.total); }, 0);
      return '<button type="button" class="chip" data-f="' + key + '" data-v="' + o[0] + '" aria-pressed="' + (F[key] === o[0]) + '">' + o[1] +
        ' <small class="num">' + n.length + ' · ' + kd(sum) + '</small></button>';
    }).join('') + '</div>';
  }
  function html() {
    if (!rows) return '<h2>الفواتير</h2><p class="quiet">جاري التحميل…</p>';
    var list = rows.filter(function (r) { return pass(r); });
    var sum = 0, cost = 0, meals = 0; list.forEach(function (r) { sum += Number(r.total); cost += Number(r.cost); meals += Number(r.meals || 0); });
    var meths = {}; rows.forEach(function (r) { meths[r.meth] = 1; });
    var mopts = [['all', 'الكل']].concat(Object.keys(meths).map(function (m) { return [m, METH[m] || m]; }));
    var by = {}; list.forEach(function (r) { var k = r.typ; by[k] = by[k] || [0, 0]; by[k][0]++; by[k][1] += Number(r.total); });
    return '<div class="hrow"><h2>الفواتير</h2><div class="ivtools"><input type="search" id="ivq" placeholder="بحث: رقم الفاتورة، الاسم، الموبايل، المنطقة" value="' + esc(F.q) + '">' +
        '<button type="button" class="pill" id="ivcsv">تنزيل Excel</button></div></div>' +
      '<div class="ivf"><span>نوع الفاتورة</span>' + chips('typ', [['all', 'الكل'], ['online', TYP.online], ['cash', TYP.cash], ['knet', TYP.knet]]) + '</div>' +
      '<div class="ivf"><span>طريقة الدفع</span>' + chips('meth', mopts) + '</div>' +
      '<div class="ivf"><span>حالة الدفع</span>' + chips('pay', [['all', 'الكل (بدون الملغي)'], ['paid', PAYST.paid], ['due', PAYST.due], ['cancel', PAYST.cancel]]) + '</div>' +
      '<div class="stats ivsum">' +
        '<div class="stat"><span>عدد الفواتير</span><b class="num">' + list.length + '</b></div>' +
        '<div class="stat"><span>المجموع</span><b class="num">' + kd(sum) + ' <small>د.ك</small></b></div>' +
        '<div class="stat"><span>تكلفة الأكل</span><b class="num">' + kd(cost) + ' <small>د.ك</small></b></div>' +
        '<div class="stat"><span>الربح (قبل المصاريف)</span><b class="num">' + kd(sum - cost) + '</b></div>' +
        '<div class="stat"><span>الوجبات</span><b class="num">' + meals + '</b></div>' +
        '<div class="stat"><span>متوسط الفاتورة</span><b class="num">' + kd(list.length ? sum / list.length : 0) + '</b></div>' +
      '</div>' +
      (Object.keys(by).length > 1 ? '<p class="quiet">' + Object.keys(by).map(function (k) { return TYP[k] + ': <b class="num">' + by[k][0] + '</b> فاتورة · <b class="num">' + kd(by[k][1]) + '</b> د.ك'; }).join(' &nbsp;|&nbsp; ') + '</p>' : '') +
      (list.length ? '<div class="tblwrap"><table class="ivt"><thead><tr><th>الفاتورة</th><th>الوقت</th><th>العميل</th><th>النوع</th><th>طريقة الدفع</th><th>حالة الدفع</th><th>الطلب</th><th class="n">المبلغ</th></tr></thead><tbody>' +
        list.slice(F.pg * PER, F.pg * PER + PER).map(function (r) {
          var s = STN[r.st] || ['wait', r.st];
          return '<tr data-id="' + r.id + '" tabindex="0"><td class="num"><b>' + esc(r.no) + '</b></td><td class="num">' + when(r.at) + '</td><td>' + esc(r.nm) + '<br><small class="quiet num" dir="ltr">' + esc(r.phone) + '</small></td>' +
            '<td>' + (TYP[r.typ] || r.typ) + '</td><td>' + esc(METH[r.meth] || r.meth) + '</td><td><span class="pb ' + s[0] + '">' + s[1] + '</span></td><td>' + (STATUS[r.status] || esc(r.status)) + '</td>' +
            '<td class="n num"><b>' + kd(r.total) + '</b></td></tr>';
        }).join('') + '</tbody><tfoot><tr><td colspan="7">المجموع (' + list.length + ' فاتورة)</td><td class="n num"><b>' + kd(sum) + '</b></td></tr></tfoot></table></div>' +
        pager(list.length)
        : '<p class="empty">ما في فواتير بهالفلتر.</p>') +
      '<p class="quiet">اضغط على أي فاتورة تشوف تفاصيلها. "أونلاين" = اندفعت أونلاين (حتى لو العميل اختار كاش/كي نت وبعدين دفع بالرابط).</p>';
  }
  // pages of 20 with page numbers (same look as the page's other lists)
  function pager(total) {
    var n = Math.ceil(total / PER); if (n < 2) return '';
    if (F.pg > n - 1) F.pg = n - 1;
    var p = F.pg, nums = [], i;
    for (i = 0; i < n; i++) if (i === 0 || i === n - 1 || Math.abs(i - p) <= 1) nums.push(i); else if (nums[nums.length - 1] !== -1) nums.push(-1);
    return '<nav class="pager" aria-label="صفحات الفواتير">' +
      '<button type="button" data-ivpg="' + (p - 1) + '"' + (p === 0 ? ' disabled' : '') + ' aria-label="السابقة">›</button>' +
      nums.map(function (x) { return x === -1 ? '<span class="quiet">…</span>' : '<button type="button" class="num" data-ivpg="' + x + '"' + (x === p ? ' aria-current="page"' : '') + '>' + (x + 1) + '</button>'; }).join('') +
      '<button type="button" data-ivpg="' + (p + 1) + '"' + (p === n - 1 ? ' disabled' : '') + ' aria-label="التالية">‹</button>' +
      '<span class="quiet num">' + (p * PER + 1) + '–' + Math.min(total, p * PER + PER) + ' من ' + total + '</span></nav>';
  }
  function paint() { var b = document.getElementById('ivbox'); if (b) b.innerHTML = html(); }
  function place() {
    if (document.getElementById('ivbox')) return;
    var anchor = document.getElementById('paybox') || document.getElementById('srcbox') || V.querySelector('section.box'); if (!anchor) return;
    var box = document.createElement('section'); box.className = 'box'; box.id = 'ivbox';
    anchor.after(box);
    var rd = range(), key = rd.join('_');
    if (cache[key]) { rows = cache[key]; paint(); return; }
    rows = null; paint();
    var p = busy && busy.key === key ? busy.p : (busy = { key: key, p: sb.rpc('vacuum_sales_invoices', { p_from: rd[0], p_to: rd[1] }) }).p;
    p.then(function (r) {
      var b = document.getElementById('ivbox'); if (!b) return;
      if (r.error) { b.innerHTML = '<p class="quiet">ما تحمّل هالمرة. اضغط "تحديث" فوق.</p>'; return; }
      cache[key] = r.data || []; rows = cache[key]; F.pg = 0; paint();
    });
  }

  // invoice detail
  function line(l, v, cls) { return '<div class="ivl' + (cls ? ' ' + cls : '') + '"><span>' + l + '</span><b class="num">' + v + '</b></div>'; }
  async function openInv(id) {
    var dlg = document.getElementById('ivdlg');
    if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'ivdlg'; document.body.appendChild(dlg);
      dlg.addEventListener('click', function (e) { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); }); }
    dlg.innerHTML = '<div class="ivd"><p class="quiet">جاري التحميل…</p></div>'; dlg.showModal();
    var r = await sb.rpc('vacuum_order_detail', { p_id: id });
    if (r.error || !r.data) { dlg.innerHTML = '<div class="ivd"><p>ما قدرت أفتح الفاتورة.</p><button class="pill" data-close>إغلاق</button></div>'; return; }
    var o = r.data.order, row = (rows || []).filter(function (x) { return x.id === id; })[0] || {}, s = STN[o.state] || ['wait', o.state];
    var items = o.items || [], cost = 0;
    var addr = o.fulfil === 'pickup' ? 'استلام من الفرع' + (o.pickup_branch ? ': ' + esc(o.pickup_branch) : '') :
      [o.governorate, o.area, o.block && 'ق ' + o.block, o.street && 'ش ' + o.street, o.house && 'م ' + o.house].filter(Boolean).map(esc).join('، ');
    dlg.innerHTML = '<div class="ivd">' +
      '<div class="hrow"><h2>فاتورة ' + esc(o.no) + '</h2><button type="button" class="pill" data-close>إغلاق ✕</button></div>' +
      '<p class="quiet num">' + when(o.created_at) + ' · ' + (STATUS[o.status] || esc(o.status)) + (o.status_by_name ? ' (' + esc(o.status_by_name) + ')' : '') + '</p>' +
      '<div class="ivcols"><div><b>' + esc(o.customer_name) + '</b><br><span class="num" dir="ltr">' + esc(o.phone) + '</span><br><small class="quiet">' + addr + '</small>' +
        (o.notes ? '<br><small>ملاحظة: ' + esc(o.notes) + '</small>' : '') + '</div>' +
      '<div>' + line('نوع الفاتورة', TYP[row.typ] || '—') + line('طريقة الدفع', esc(METH[row.meth] || row.meth || o.pay)) +
        line('حالة الدفع', '<span class="pb ' + s[0] + '">' + s[1] + '</span>') + (o.paid_at ? line('وقت الدفع', when(o.paid_at)) : '') +
        (o.paid_by_name ? line('أكّد الدفع', esc(o.paid_by_name)) : '') + (o.tap_charge_id ? line('رقم العملية', '<small dir="ltr">' + esc(o.tap_charge_id) + '</small>') : '') +
        (o.pay_note ? line('ملاحظة الدفع', esc(o.pay_note)) : '') + '</div></div>' +
      '<div class="tblwrap"><table><thead><tr><th>الوجبة</th><th>الحجم</th><th class="n">العدد</th><th class="n">السعر</th><th class="n">المجموع</th></tr></thead><tbody>' +
        items.map(function (i) { var q = Number(i.qty || 0), p = Number(i.price || 0); cost += q * Number(i.cost || 0);
          return '<tr><td>' + esc(i.name_ar || i.name_en) + '</td><td class="num">' + esc(i.size || '') + (/^\d+$/.test(i.size || '') ? ' جم' : '') + '</td><td class="n num">' + q + '</td><td class="n num">' + kd(p) +
            (i.list_price && Number(i.list_price) > p ? ' <s class="quiet">' + kd(i.list_price) + '</s>' : '') + '</td><td class="n num">' + kd(q * p) + '</td></tr>'; }).join('') +
      '</tbody></table></div>' +
      '<div class="ivtot">' +
        (o.subtotal != null ? line('المجموع قبل الخصم', kd(o.subtotal)) : '') +
        (Number(o.discount) ? line('الخصم', '−' + kd(o.discount)) : '') +
        (Number(o.bezat_value) ? line('بيزات مستخدمة (' + (o.bezat_redeemed || 0) + ')', '−' + kd(o.bezat_value)) : '') +
        (Number(o.delivery_fee) ? line('التوصيل', kd(o.delivery_fee)) : '') +
        line('الإجمالي', kd(o.total) + ' د.ك', 'big') +
        line('تكلفة الأكل', kd(cost)) + line('الربح (قبل المصاريف)', kd(Number(o.total) - cost)) +
        (o.bezat_earned ? line('بيزات كسبها العميل', o.bezat_earned) : '') +
      '</div>' +
      ((r.data.pay_log || []).length ? '<details><summary>سجل الدفع</summary><ul class="quiet">' + r.data.pay_log.map(function (l) {
        return '<li class="num">' + when(l.at) + ' · ' + esc(l.action) + (l.method ? ' · ' + esc(METH[l.method] || l.method) : '') + (l.amount ? ' · ' + kd(l.amount) : '') + (l.by ? ' · ' + esc(l.by) : '') + (l.note ? ' · ' + esc(l.note) : '') + '</li>'; }).join('') + '</ul></details>' : '') +
      '<p><a class="pill" href="/my/vacuum-history/">فتح سجل الطلبات</a></p></div>';
  }

  function csv() {
    var list = (rows || []).filter(function (r) { return pass(r); });
    var q = function (v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var out = [['الفاتورة', 'الوقت', 'العميل', 'الموبايل', 'المنطقة', 'نوع الفاتورة', 'طريقة الدفع', 'حالة الدفع', 'حالة الطلب', 'الوجبات', 'المبلغ', 'التكلفة', 'الربح']].concat(
      list.map(function (r) { return [r.no, when(r.at), r.nm, r.phone, r.area, TYP[r.typ] || r.typ, METH[r.meth] || r.meth, (STN[r.st] || [0, r.st])[1], STATUS[r.status] || r.status,
        r.meals, kd(r.total), kd(r.cost), kd(Number(r.total) - Number(r.cost))]; }));
    var blob = new Blob(['﻿' + out.map(function (a) { return a.map(q).join(','); }).join('\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'vacuum-invoices-' + range().join('_') + '.csv'; a.click();
  }

  V.addEventListener('click', function (e) {
    if (!e.target.closest('#ivbox')) return;
    var b = e.target.closest('button[data-f]');
    if (b) { F[b.dataset.f] = b.dataset.v; F.pg = 0; paint(); return; }
    var pb = e.target.closest('[data-ivpg]'); if (pb && !pb.disabled) { F.pg = Number(pb.dataset.ivpg); paint(); var bx = document.getElementById('ivbox'); if (bx) bx.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
    if (e.target.closest('#ivcsv')) { csv(); return; }
    var tr = e.target.closest('tr[data-id]'); if (tr) openInv(tr.dataset.id);
  });
  V.addEventListener('keydown', function (e) { var tr = e.target.closest && e.target.closest('#ivbox tr[data-id]'); if (tr && e.key === 'Enter') openInv(tr.dataset.id); });
  var qt; V.addEventListener('input', function (e) {
    if (e.target.id !== 'ivq') return; clearTimeout(qt);
    qt = setTimeout(function () { F.q = e.target.value.trim(); F.pg = 0; paint(); var i = document.getElementById('ivq'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250);
  });

  var st = document.createElement('style');
  st.textContent = '#ivbox .pb,#ivdlg .pb{display:inline-block;font-size:.78rem;font-weight:700;border-radius:8px;padding:1px 8px;white-space:nowrap}' +
    '.pb.ok{background:#DDEBD3;color:#3E8E41}.pb.wait{background:rgba(224,161,0,.18);color:#8A6200}.pb.bad{background:rgba(179,38,30,.10);color:#B3261E}' +
    '#ivbox .ivf{display:flex;gap:10px;align-items:flex-start;margin:8px 0}#ivbox .ivf>span{flex:0 0 92px;font-weight:700;font-size:.85rem;padding-top:7px}' +
    '#ivbox .ivchips{display:flex;flex-wrap:wrap;gap:6px}#ivbox .ivchips small{opacity:.75;font-size:.75rem}' +
    '#ivbox .ivtools{display:flex;gap:8px;flex-wrap:wrap}#ivbox #ivq{padding:8px 12px;border:1px solid rgba(22,25,15,.18);border-radius:10px;min-width:240px;background:#fff}' +
    '#ivbox .ivsum{margin:12px 0}#ivbox .ivt tbody tr{cursor:pointer}#ivbox .ivt tbody tr:hover{background:rgba(255,119,0,.07)}#ivbox .ivt tfoot td{font-weight:700;border-top:2px solid rgba(22,25,15,.2)}' +
    '#ivdlg{border:0;border-radius:18px;padding:0;width:min(720px,94vw);max-height:90vh}#ivdlg::backdrop{background:rgba(22,25,15,.45)}' +
    '#ivdlg .ivd{padding:20px;font-family:"IBM Plex Sans Arabic",system-ui,sans-serif}#ivdlg .ivcols{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:12px 0}' +
    '#ivdlg .ivl{display:flex;justify-content:space-between;gap:10px;padding:3px 0;font-size:.9rem}#ivdlg .ivl.big{font-size:1.1rem;border-top:1px solid rgba(22,25,15,.15);margin-top:4px;padding-top:6px}' +
    '#ivdlg .ivtot{max-width:340px;margin:12px 0 12px auto}#ivdlg table{width:100%}' +
    '@media (max-width:760px){#ivbox .ivf{flex-direction:column;gap:4px}#ivbox .ivf>span{padding:0}#ivdlg .ivcols{grid-template-columns:1fr}#ivbox #ivq{min-width:0;width:100%}}';
  document.head.appendChild(st);
  new MutationObserver(place).observe(V, { childList: true });
  document.getElementById('refresh') && document.getElementById('refresh').addEventListener('click', function () { cache = {}; });
  place();
})();
