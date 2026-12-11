/* LoCarb Products & Vacuum orders: receipt printing for the kitchen thermal printer (Epson TM-T20III, 80 mm).
   Loaded by /my/vacuum-orders/ after the board. Every order prints 3 copies in one job, in this order:
     1. kitchen copy  (items, sizes, notes, delivery time)
     2. customer copy (logo, prices, and a QR to pay online when the order is not paid yet)
     3. driver copy   (name, phone, address, amount to collect, and a QR that opens the location in Google Maps)
   Adds a print button on every order card and every history row, plus an optional "auto print new orders" switch.
   Uses the browser print, so the printer must be installed on this computer and set as default. */
(function () {
  if (window.__vacPrint) return; window.__vacPrint = true;
  // reuse the board's login client: two clients on one page can lock each other up (seen on iPad)
  var sb = window.__lcSb || window.supabase.createClient('https://kuvccaqlyyskuvwoykbs.supabase.co', 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_',
    { auth: { persistSession: true, storageKey: 'locarb-portal-auth' } });
  var SITE = 'https://locarbkw.com', BRAND = 'لو كارب برودكتس آند فاكيوم', BRAND_EN = 'LoCarb Products & Vacuum';
  var AUTO = false, DONE = {}, READY = false, QUEUE = [], busy = false, CUR = null;
  try { AUTO = localStorage.getItem('vac-autoprint') === '1'; DONE = JSON.parse(localStorage.getItem('vac-printed') || '{}') || {}; } catch (e) {}
  /* receipt language, per copy: 'ar', 'en' or 'both' (both = an Arabic copy and an English copy, each cut on its own).
     Default: kitchen in Arabic, customer and driver in English. Saved on this device from the printer panel. */
  var LANGS = { kitchen: 'ar', customer: 'en', driver: 'en' };
  try { var _lg = JSON.parse(localStorage.getItem('vac-print-langs') || 'null'); if (_lg) ['kitchen', 'customer', 'driver'].forEach(function (k) { if (/^(ar|en|both)$/.test(_lg[k])) LANGS[k] = _lg[k]; }); } catch (e) {}
  var T = {
    ar: { kitchen: 'نسخة المطبخ', customer: 'نسخة العميل', driver: 'نسخة السايق', order: 'الطلب', pcs: 'قطعة', note: 'ملاحظة', total: 'الإجمالي', pay: 'الدفع',
      paid: 'مدفوع أونلاين', tap: 'أونلاين (للحين ما انتأكد)', link: 'رابط دفع (للحين ما دفع)', knet: 'كي نت عند الاستلام', cash: 'كاش عند الاستلام',
      payQr: 'تبي تدفع أونلاين؟ صوّر الكود', thanks: 'شكراً لاختيارك لو كارب', pickup: 'بيك أب: استلام من فرع ', pickupDue: '🏪 بيك أب · فرع ',
      sched: 'موعد: ', from: ' من ', to: ' إلى ', asap: 'أقرب وقت · ', blk: 'ق ', st: 'ش ', hs: 'م ', sep: '، ',
      paidDrv: 'مدفوع ✓ لا تاخذ فلوس', collect: 'المطلوب من العميل', mapQr: 'صوّر الكود يفتح لك الموقع', gps: 'الموقع من العميل (GPS)', typed: 'الموقع من العنوان المكتوب', g: 'جم' },
    en: { kitchen: 'KITCHEN COPY', customer: 'CUSTOMER COPY', driver: 'DRIVER COPY', order: 'Order', pcs: 'pcs', note: 'Note', total: 'Total', pay: 'Payment',
      paid: 'Paid online', tap: 'Online (not confirmed yet)', link: 'Pay link (not paid yet)', knet: 'KNET on delivery', cash: 'Cash on delivery',
      payQr: 'Pay online? Scan the code', thanks: 'Thank you for choosing LoCarb', pickup: 'Pickup from branch: ', pickupDue: '🏪 Pickup · ',
      sched: 'Slot: ', from: ' from ', to: ' to ', asap: 'ASAP · ', blk: 'Block ', st: 'St ', hs: 'House ', sep: ', ',
      paidDrv: 'PAID ✓ do not collect money', collect: 'Collect from customer', mapQr: 'Scan to open the location', gps: 'Location from customer (GPS)', typed: 'Location from the written address', g: 'g' }
  };
  // English branch names for pickup orders (from the shop's public settings)
  var BR_EN = {};
  function loadBranches() {
    if (loadBranches.p) return loadBranches.p;
    loadBranches.p = Promise.resolve(sb.rpc('vacuum_public_config')).then(function (r) {
      var b = r && r.data && r.data.pickup && r.data.pickup.branches || [];
      b.forEach(function (x) { if (x && x.en) { BR_EN[x.id] = x.en; if (x.ar) BR_EN[x.ar] = x.en; } });
    }).catch(function () { loadBranches.p = null; });
    return loadBranches.p;
  }
  function brName(o, lg) { var a = o.pickup_branch || o.area; return lg === 'en' ? (BR_EN[o.pickup_branch_id] || BR_EN[a] || a) : a; }
  function save() {
    try {
      var keys = Object.keys(DONE);
      if (keys.length > 400) { var keepK = keys.sort(function (a, b) { return DONE[b] - DONE[a]; }).slice(0, 300), nd = {}; keepK.forEach(function (k) { nd[k] = DONE[k]; }); DONE = nd; }
      localStorage.setItem('vac-printed', JSON.stringify(DONE)); localStorage.setItem('vac-autoprint', AUTO ? '1' : '0');
    } catch (e) {}
  }

  // QR codes are drawn on this computer (no outside service sees the order)
  var qrReady = null;
  function loadQr() {
    if (window.qrcode) return Promise.resolve(true);
    if (qrReady) return qrReady;
    qrReady = new Promise(function (ok) {
      var s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';
      s.onload = function () { ok(true); }; s.onerror = function () { qrReady = null; ok(false); };
      document.head.appendChild(s);
    });
    return qrReady;
  }
  function qrSvg(text, cell) {
    if (!window.qrcode) return '';
    try {
      if (qrcode.stringToBytesFuncs && qrcode.stringToBytesFuncs['UTF-8']) qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
      var q = qrcode(0, 'M'); q.addData(text); q.make();
      return q.createImgTag(cell || 3, 0);
    } catch (e) { return ''; }
  }

  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var bd = function (s) { return '<bdi>' + esc(s) + '</bdi>'; };
  var kd = function (n) { return Number(n || 0).toFixed(3); };
  function kw(iso) { return new Date(new Date(iso).getTime() + 3 * 3600 * 1000); }
  function hm(iso) { var d = kw(iso); return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0'); }
  function dm(iso) { var d = kw(iso); return d.getUTCDate() + '/' + (d.getUTCMonth() + 1); }
  function nm(i, lg) {
    if (lg === 'en' && i.name_en) return String(i.name_en).replace(/\s+vacuum\s*$/i, '').replace(/^\s*vacuum\s+/i, '');
    return String(i.name_ar || i.name_en || '').replace(/^\s*فاكيوم\s+/, '');
  }
  function szt(s, lg) { s = s || '100'; return /^\d+$/.test(String(s)) ? s + T[lg || 'ar'].g : String(s); }
  // online or pay-link orders wait until they are paid
  function unpaid(o) { return (o.pay === 'tap' || o.pay === 'link') && o.pay_status !== 'paid'; }
  function isPaid(o) { return o.pay_status === 'paid'; }
  function payText(o, lg) {
    var t = T[lg || 'ar'];
    if (isPaid(o)) return t.paid;
    return o.pay === 'tap' ? t.tap : o.pay === 'link' ? t.link : o.pay === 'knet' ? t.knet : t.cash;
  }
  function payUrl(o) { return o.pay_token ? SITE + '/vacuum/pay/?no=' + encodeURIComponent(o.no) + '&t=' + encodeURIComponent(o.pay_token) : ''; }
  // governorate and area names in English for the English copies (same list as the shop's address picker)
  var PLACE_EN = {"العاصمة": "Capital", "مدينة الكويت": "Kuwait City", "دسمان": "Dasman", "شرق": "Sharq", "المرقاب": "Mirqab", "الصالحية": "Salhiya", "القبلة": "Qibla", "بنيد القار": "Bneid Al-Qar", "الدسمة": "Dasma", "الدعية": "Daiya", "الشامية": "Shamiya", "الشويخ": "Shuwaikh", "ضاحية عبدالله السالم": "Abdullah Al-Salem", "النزهة": "Nuzha", "الفيحاء": "Faiha", "كيفان": "Kaifan", "الروضة": "Rawda", "العديلية": "Adailiya", "الخالدية": "Khaldiya", "القادسية": "Qadsiya", "المنصورية": "Mansouriya", "السرة": "Surra", "اليرموك": "Yarmouk", "قرطبة": "Qurtuba", "غرناطة": "Granada", "الصليبيخات": "Sulaibikhat", "الدوحة": "Doha", "القيروان": "Qairawan", "مدينة جابر الأحمد": "Jaber Al-Ahmad City", "شمال غرب الصليبيخات": "North West Sulaibikhat", "حولي": "Hawalli", "السالمية": "Salmiya", "الرميثية": "Rumaithiya", "الجابرية": "Jabriya", "مشرف": "Mishref", "بيان": "Bayan", "سلوى": "Salwa", "الشعب": "Shaab", "الشهداء": "Shuhada", "حطين": "Hateen", "الزهراء": "Zahra", "الصديق": "Siddiq", "السلام": "Salam", "البدع": "Bidaa", "ميدان حولي": "Maidan Hawalli", "مبارك العبدالله": "Mubarak Al-Abdullah", "الفروانية": "Farwaniya", "خيطان": "Khaitan", "جليب الشيوخ": "Jleeb Al-Shuyoukh", "العارضية": "Ardiya", "الرابية": "Rabiya", "الرحاب": "Rehab", "العمرية": "Omariya", "الأندلس": "Andalous", "الرقعي": "Riggae", "الفردوس": "Firdous", "الضجيج": "Dhajeej", "صباح الناصر": "Sabah Al-Nasser", "عبدالله المبارك": "Abdullah Al-Mubarak", "غرب عبدالله المبارك": "West Abdullah Al-Mubarak", "اشبيلية": "Ishbiliya", "الشدادية": "Shadadiya", "الري": "Rai", "الأحمدي": "Ahmadi", "الفحيحيل": "Fahaheel", "المنقف": "Mangaf", "أبو حليفة": "Abu Halifa", "الفنطاس": "Fintas", "المهبولة": "Mahboula", "الصباحية": "Sabahiya", "الرقة": "Riqqa", "هدية": "Hadiya", "العقيلة": "Egaila", "الظهر": "Dhaher", "جابر العلي": "Jaber Al-Ali", "فهد الأحمد": "Fahad Al-Ahmad", "علي صباح السالم": "Ali Sabah Al-Salem", "مدينة صباح الأحمد": "Sabah Al-Ahmad City", "الخيران": "Khairan", "الوفرة": "Wafra", "الزور": "Zour", "ميناء عبدالله": "Mina Abdullah", "الجهراء": "Jahra", "القصر": "Qasr", "النعيم": "Naeem", "الواحة": "Waha", "تيماء": "Taima", "العيون": "Oyoun", "النسيم": "Naseem", "سعد العبدالله": "Saad Al-Abdullah", "الصليبية": "Sulaibiya", "أمغرة": "Amghara", "كبد": "Kabd", "الصبية": "Subiya", "المطلاع": "Mutlaa", "مبارك الكبير": "Mubarak Al-Kabeer", "القرين": "Qurain", "القصور": "Qusour", "العدان": "Adan", "صباح السالم": "Sabah Al-Salem", "المسيلة": "Messila", "أبو فطيرة": "Abu Fatira", "الفنيطيس": "Funaitees", "أبو الحصانية": "Abu Al-Hasaniya", "المسايل": "Masayel", "الوسطى": "Wista", "صبحان": "Sabhan", "بيك أب": "Pickup"};
  function pl(s, lg) { s = s == null ? '' : String(s).trim(); return lg === 'en' ? (PLACE_EN[s] || PLACE_EN[s.replace(/^ال/, '')] || s) : s; }
  function addrText(o, lg) {
    var t = T[lg || 'ar'];
    if (o.fulfil === 'pickup') return esc(t.pickup) + bd(brName(o, lg));
    return (o.governorate ? bd(pl(o.governorate, lg)) + ' · ' : '') + bd(pl(o.area, lg)) + t.sep + t.blk + bd(o.block) + t.sep + t.st + bd(o.street) + t.sep + t.hs + bd(o.house);
  }
  function mapUrl(o) {
    if (o.lat && o.lng) return 'https://maps.google.com/?q=' + Number(o.lat).toFixed(6) + ',' + Number(o.lng).toFixed(6);
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([pl(o.area, 'en'), 'block ' + o.block, 'street ' + o.street, 'house ' + o.house, 'Kuwait'].join(', '));
  }
  function due(o, lg) {
    var t = T[lg || 'ar'], pk = o.fulfil === 'pickup' ? t.pickupDue + brName(o, lg) + ' · ' : '';
    if (!o.deliver_at) return pk;
    if (o.delivery_type === 'scheduled') { var en = new Date(new Date(o.deliver_at).getTime() + (o.slot_minutes || 120) * 60000).toISOString(); return pk + t.sched + dm(o.deliver_at) + t.from + hm(o.deliver_at) + t.to + hm(en); }
    return pk + t.asap + dm(o.deliver_at);
  }

  var CSS = '@page{size:80mm auto;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#000}' +
    'body{font-family:Tahoma,"Segoe UI",Arial,sans-serif;font-size:12.5px;line-height:1.35}' +
    '.slip{width:72mm;margin:0 auto;padding:3mm 0 7mm}.slip+.slip{break-before:page;page-break-before:always}' +
    '.c{text-align:center}.brand{font-size:15px;font-weight:700}.brand-en{font-size:10.5px;letter-spacing:.3px}' +
    '.logo{display:block;margin:0 auto 2px;width:24mm;height:auto;filter:grayscale(1) contrast(1.4)}' +
    '.copy{display:inline-block;border:2px solid #000;border-radius:4px;padding:1px 8px;font-weight:700;font-size:12px;margin:2px 0 4px}' +
    '.no{font-size:30px;font-weight:700;letter-spacing:1px;margin:2px 0}' +
    '.box{border:2px solid #000;padding:4px 6px;margin:6px 0;font-weight:700;font-size:13.5px;text-align:center}' +
    'table{width:100%;border-collapse:collapse}td{padding:3px 0;vertical-align:top;font-size:14px;font-weight:700}td.q{width:9mm}td.p{text-align:left;white-space:nowrap;font-weight:400;font-size:12px}' +
    '.sz{font-weight:400;font-size:11px;border:1px solid #000;border-radius:3px;padding:0 3px}' +
    'hr{border:0;border-top:1px dashed #000;margin:6px 0}.row{display:flex;justify-content:space-between;gap:6px}.tot{font-size:16px;font-weight:700}' +
    '.note{border:1px solid #000;padding:4px 6px;margin-top:4px;font-weight:700}.sm{font-size:11px}.ltr{direction:ltr;unicode-bidi:embed}' +
    '.big{font-size:15px;font-weight:700}.collect{border:3px solid #000;padding:6px;margin:6px 0;text-align:center;font-size:18px;font-weight:700}' +
    '.slip[dir=ltr]{direction:ltr;text-align:left}.slip[dir=ltr] .c,.slip[dir=ltr] .box,.slip[dir=ltr] .collect,.slip[dir=ltr] .qr{text-align:center}.slip[dir=ltr] td.p{text-align:right}.slip[dir=ltr] .big.ltr{text-align:left!important}' +
    '.qr{text-align:center;margin:6px 0 2px}.qr img{width:34mm;height:34mm;image-rendering:pixelated}.qr b{display:block;font-size:12.5px;margin-bottom:3px}';

  function itemRows(o, prices, lg) {
    return (o.items || []).map(function (i) {
      return '<tr><td class="q">' + i.qty + '×</td><td>' + esc(nm(i, lg)) + ' <span class="sz">' + esc(szt(i.size, lg)) + '</span></td>' +
        (prices ? '<td class="p">' + kd(i.qty * i.price) + '</td>' : '') + '</tr>';
    }).join('');
  }
  function slipOpen(lg) { return '<div class="slip" dir="' + (lg === 'en' ? 'ltr' : 'rtl') + '">'; }
  function head(o, copy, logo, lg) {
    var en = lg === 'en';
    return (logo ? '<img class="logo" src="' + SITE + '/images/lor.png" alt="">' : '') +
      '<div class="c brand' + (en ? ' ltr' : '') + '">' + (en ? BRAND_EN : BRAND) + '</div>' + (logo && !en ? '<div class="c brand-en ltr">' + BRAND_EN + '</div>' : '') +
      '<div class="c"><span class="copy">' + T[lg][copy] + '</span></div>' +
      '<div class="c no ltr">' + esc(o.no) + '</div>' +
      '<div class="c sm">' + T[lg].order + ': ' + dm(o.created_at) + ' ' + hm(o.created_at) + ' · ' + (o.meals_count || '') + ' ' + T[lg].pcs + '</div>';
  }

  // 1. kitchen: what to prepare and by when, no prices
  function kitchen(o, lg) {
    var t = T[lg];
    return slipOpen(lg) + head(o, 'kitchen', false, lg) +
      '<div class="box">' + esc(due(o, lg)) + '</div>' +
      '<table>' + itemRows(o, false, lg) + '</table>' +
      (o.notes ? '<div class="note">' + t.note + ': ' + bd(o.notes) + '</div>' : '') +
      '<hr><div class="sm">' + bd(o.customer_name) + ' · ' + bd(o.fulfil === 'pickup' ? brName(o, lg) : pl(o.area, lg)) + '</div>' +
      '</div>';
  }
  // 2. customer: the bill, with a pay QR when it is not paid yet
  function customer(o, lg) {
    var t = T[lg], pu = !isPaid(o) && o.status !== 'cancel' ? payUrl(o) : '', q = pu ? qrSvg(pu, 3) : '';
    return slipOpen(lg) + head(o, 'customer', true, lg) +
      '<div class="box">' + esc(due(o, lg)) + '</div>' +
      '<table>' + itemRows(o, true, lg) + '</table>' +
      (o.notes ? '<div class="note">' + t.note + ': ' + bd(o.notes) + '</div>' : '') +
      '<hr><div class="row tot"><span>' + t.total + '</span><span class="ltr">' + kd(o.total) + ' KD</span></div>' +
      '<div class="row"><span>' + t.pay + '</span><span>' + payText(o, lg) + '</span></div>' +
      (q ? '<div class="qr"><b>' + t.payQr + '</b>' + q + '<div class="sm">KNET · Card · Apple Pay</div></div>' : '') +
      '<hr><div><b>' + bd(o.customer_name) + '</b> · <span class="ltr">' + esc(o.phone) + '</span></div>' +
      '<div>' + addrText(o, lg) + '</div>' +
      '<hr><div class="c sm">' + t.thanks + ' · locarbkw.com/vacuum</div>' +
      '</div>';
  }
  // 3. driver: who, where, and how much to collect
  function driver(o, lg) {
    var t = T[lg], q = qrSvg(mapUrl(o), 3);
    return slipOpen(lg) + head(o, 'driver', false, lg) +
      '<div class="big">' + bd(o.customer_name) + '</div>' +
      '<div class="big ltr" style="text-align:right">' + esc(o.phone) + '</div>' +
      '<div style="margin-top:3px">' + addrText(o, lg) + '</div>' +
      (o.notes ? '<div class="note">' + t.note + ': ' + bd(o.notes) + '</div>' : '') +
      '<div class="box">' + esc(due(o, lg)) + '</div>' +
      (isPaid(o) ? '<div class="collect">' + t.paidDrv + '</div>'
                 : '<div class="collect">' + t.collect + '<br><span class="ltr">' + kd(o.total) + ' KD</span><div class="sm" style="font-weight:400">' + payText(o, lg) + '</div></div>') +
      (q ? '<div class="qr"><b>' + t.mapQr + '</b>' + q + '</div>' : '') +
      '<div class="c sm">' + (o.lat && o.lng ? t.gps : t.typed) + '</div>' +
      '</div>';
  }
  kitchen.kind = 'kitchen'; customer.kind = 'customer'; driver.kind = 'driver';
  // each copy is its own print job, so the printer cuts after every copy (it cuts at the end of each job)
  // pickup orders have no driver: kitchen + customer copies only
  function slips(o) { return o.fulfil === 'pickup' ? [kitchen, customer] : [kitchen, customer, driver]; }
  // turn copies into print parts in the chosen language; 'both' prints the Arabic copy then the English one
  function parts(list) {
    var out = [];
    list.forEach(function (fn) { var l = LANGS[fn.kind] || 'ar'; (l === 'both' ? ['ar', 'en'] : [l]).forEach(function (lg) { out.push({ fn: fn, lg: lg }); }); });
    return out;
  }
  function receipt(o, part) {
    return '<!doctype html><html lang="' + part.lg + '" dir="' + (part.lg === 'en' ? 'ltr' : 'rtl') + '"><head><meta charset="utf-8"><title>' + esc(o.no) + '</title><style>' + CSS + '</style></head><body>' +
      part.fn(o, part.lg) + '</body></html>';
  }

  function printHtml(html) {
    return new Promise(function (done) {
      var f = document.createElement('iframe');
      f.setAttribute('aria-hidden', 'true');
      f.style.cssText = 'position:fixed;left:-9999px;top:0;width:80mm;height:10px;border:0';
      document.body.appendChild(f);
      var d = f.contentWindow.document; d.open(); d.write(html); d.close();
      var go = function () {
        try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) {}
        setTimeout(function () { f.remove(); done(); }, 1500);
      };
      // wait for the logo so it is on the paper, but never more than 2.5 s
      var im = d.querySelector('img'), fired = false, once = function () { if (!fired) { fired = true; setTimeout(go, 150); } };
      if (!im || im.complete) once(); else { im.onload = once; im.onerror = once; setTimeout(once, 2500); }
    });
  }
  /* ---------- network printing (Epson ePOS), the same way the Foodics iPad prints ----------
     The page talks to the printer straight over the shop Wi-Fi: no driver, no print dialog, works on iPad and PC.
     Each copy is drawn as a picture (so Arabic prints perfectly), sent to the printer, and cut. */
  var NET = ''; try { NET = localStorage.getItem('vac-net-printer') || ''; } catch (e) {}
  var h2cReady = null;
  function loadH2c() {
    if (window.html2canvas) return Promise.resolve(true);
    if (h2cReady) return h2cReady;
    h2cReady = new Promise(function (ok) {
      var s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
      s.onload = function () { ok(true); }; s.onerror = function () { h2cReady = null; ok(false); };
      document.head.appendChild(s);
    });
    return h2cReady;
  }
  // draw one copy at the printer's real width (576 dots = 72 mm) and turn it into black/white dots
  async function slipRaster(html) {
    if (!(await loadH2c())) throw new Error('lib');
    var box = document.createElement('div');
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText = 'position:fixed;left:-10000px;top:0;width:272px;background:#fff;color:#000;font-family:Tahoma,"Segoe UI",Arial,sans-serif;font-size:12.5px;line-height:1.35';
    box.innerHTML = '<style>' + CSS.replace(/@page\{[^}]*\}/, '').replace(/html,body\{[^}]*\}/, '').replace(/body\{[^}]*\}/, '').replace('.slip{width:72mm;', '.slip{width:272px;') + '</style>' + html;
    document.body.appendChild(box);
    try {
      await Promise.all([].map.call(box.querySelectorAll('img'), function (im) {
        return im.complete ? 1 : new Promise(function (r) { im.onload = im.onerror = r; setTimeout(r, 2500); });
      }));
      var cv = await html2canvas(box, { scale: 576 / 272, backgroundColor: '#ffffff', useCORS: true, logging: false });
      var w = 576, h = cv.height, src = cv.getContext('2d').getImageData(0, 0, Math.min(w, cv.width), h).data, sw = Math.min(w, cv.width);
      var bytes = new Uint8Array(w / 8 * h);
      for (var y = 0; y < h; y++) for (var x = 0; x < sw; x++) {
        var i = (y * sw + x) * 4, lum = src[i] * 0.3 + src[i + 1] * 0.59 + src[i + 2] * 0.11;
        if (lum < 150) bytes[y * w / 8 + (x >> 3)] |= 0x80 >> (x & 7);
      }
      var bin = ''; for (var k = 0; k < bytes.length; k += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(k, k + 8192));
      return { w: w, h: h, b64: btoa(bin) };
    } finally { box.remove(); }
  }
  async function eposSend(body) {
    var url = 'https://' + NET + '/cgi-bin/epos/service.cgi?devid=local_printer&timeout=20000';
    var xml = '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>' +
      '<epos-print xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print">' + body + '</epos-print></s:Body></s:Envelope>';
    var ctl = window.AbortController ? new AbortController() : null, t = setTimeout(function () { if (ctl) ctl.abort(); }, 25000);
    try {
      var r = await fetch(url, { method: 'POST', body: xml, signal: ctl ? ctl.signal : undefined,
        headers: { 'Content-Type': 'text/xml; charset=utf-8', 'If-Modified-Since': 'Thu, 01 Jan 1970 00:00:00 GMT', SOAPAction: '""' } });
      var txt = await r.text();
      if (!/success="true"/.test(txt)) { var c = (txt.match(/code="([^"]*)"/) || [])[1]; throw new Error('printer:' + (c || r.status)); }
    } finally { clearTimeout(t); }
  }
  async function netPrint(html) {
    var img = await slipRaster(html);
    await eposSend('<image width="' + img.w + '" height="' + img.h + '" color="color_1" mode="mono">' + img.b64 + '</image><feed line="2"/><cut type="feed"/>');
  }
  function netError(e) {
    var m = String(e && e.message || e);
    if (/^printer:/.test(m)) {
      var c = m.slice(8);
      return c === 'EPTR_COVER_OPEN' ? 'غطا الطابعة مفتوح' : c === 'EPTR_REC_EMPTY' ? 'ورق الطابعة خلص' : c === 'DeviceNotFound' ? 'الطابعة ما ردّت (تأكد إنها شغالة)' : 'الطابعة رفضت الطباعة (' + c + ')';
    }
    return 'ما قدرنا نوصل للطابعة على الشبكة';
  }
  async function fetchByNo(no) {
    var r = await sb.from('vacuum_orders').select('*').eq('no', no).limit(1);
    return r.error || !r.data || !r.data.length ? null : r.data[0];
  }
  async function pump() {
    if (busy) return; busy = true;
    await loadQr(); await loadBranches();
    while (QUEUE.length) {
      var job = QUEUE.shift(); CUR = job.no;
      var o = await fetchByNo(job.no);
      if (!o) { toast('ما قدرت أجيب الطلب ' + job.no + ' للطباعة', true); continue; }
      if (unpaid(o) && !job.manual) continue;
      // only one open screen prints each new order (the first to claim it); a manual 🖨 always prints
      if (!job.manual) { var cl = await sb.rpc('vacuum_claim_print', { p_no: o.no }); if (!cl.error && cl.data === false) continue; }
      // new order: kitchen copy only. Hand-off (to the driver, or ready for pickup): customer + driver copies. 🖨 button: all copies
      var list = job.parts === 'handoff' ? slips(o).filter(function (x) { return x !== kitchen; }) : job.manual ? slips(o) : [kitchen];
      list = parts(list);
      if (NET) {
        try { for (var p2 of list) await netPrint(p2.fn(o, p2.lg)); }
        catch (e) { toast('الطلب ' + o.no + ' ما انطبع: ' + netError(e) + '. اضغط 🖨 على الطلب حتى تحاول مرة ثانية.', true); beepErr(); continue; }
      } else {
        for (var part of list) await printHtml(receipt(o, part));
      }
      DONE[o.no] = Date.now(); save(); mark();
    }
    busy = false; CUR = null;
  }
  // one order is never queued twice: not while it waits, and not while it is printing
  // the board calls this when an order is handed to the driver (or is ready for pickup)
  window.__vacHandoff = function (o) { if (!AUTO || !o || !o.no) return; QUEUE.push({ no: o.no, manual: true, parts: 'handoff' }); pump(); };
  function enqueue(no, manual) { if (CUR === no || QUEUE.some(function (j) { return j.no === no; })) return; QUEUE.push({ no: no, manual: manual }); pump(); }

  function toast(m, bad) { var t = document.getElementById('toast'); if (!t) return; t.textContent = m; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 3500); }

  // a print button on every card, and a small "printed" tag once it has gone out
  function mark() {
    document.querySelectorAll('#view article.ko').forEach(function (card) {
      var b = card.querySelector('.kh b'); if (!b) return;
      var no = b.textContent.trim(), ka = card.querySelector('.ka');
      if (ka && !ka.querySelector('.kprint')) {
        var btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'kprint'; btn.dataset.no = no; btn.title = 'اطبع الطلب (مطبخ + عميل + سايق)'; btn.textContent = '🖨';
        ka.appendChild(btn);
      }
      var p = ka && ka.querySelector('.kprint');
      if (p) p.classList.toggle('done', !!DONE[no]);
    });
    // history rows (done / cancelled): reprint from the first cell
    document.querySelectorAll('#view .htable tbody tr').forEach(function (tr) {
      var td = tr.querySelector('td'); if (!td || td.querySelector('.kprint')) return;
      var no = td.textContent.trim(); if (!no) return;
      var btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'kprint sm'; btn.dataset.no = no; btn.title = 'اطبع مرة ثانية'; btn.textContent = '🖨';
      td.appendChild(document.createTextNode(' ')); td.appendChild(btn);
    });
  }
  function scanNew() {
    if (!READY) return;
    document.querySelectorAll('#view article.ko').forEach(function (card) {
      var b = card.querySelector('.kh b'); if (!b) return;
      var no = b.textContent.trim();
      // marked as handled the moment it is queued, so later board refreshes don't queue it again
      if (AUTO && !DONE[no]) { DONE[no] = Date.now(); save(); enqueue(no, false); }
    });
  }

  function css() {
    var s = document.createElement('style');
    s.textContent = '.kprint{border:1px solid var(--line);border-radius:12px;padding:8px 12px;font-size:1.05rem;line-height:1}' +
      '.kprint.sm{padding:3px 7px;font-size:.85rem;border-radius:8px}' +
      '.kprint.done{opacity:.55}.kprint.done::after{content:" ✓";font-size:.8rem;color:var(--leaf);font-weight:700}' +
      '#printBtn.on{background:var(--leaf);color:#fff}' +
      '#prnPanel{position:fixed;inset:0;z-index:60;background:rgba(22,25,15,.55);display:grid;place-items:center;padding:16px}' +
      '#prnPanel .pp{background:var(--surface,#fff);color:var(--ink,#16190F);border-radius:20px;padding:18px;max-width:460px;width:100%;display:grid;gap:12px;max-height:calc(100vh - 32px);overflow:auto}' +
      '#prnPanel h3{margin:0;font-size:1.15rem}#prnPanel label.o{display:flex;gap:8px;align-items:flex-start;border:1px solid var(--line);border-radius:12px;padding:10px;cursor:pointer}' +
      '#prnPanel label.o small{display:block;color:var(--muted);font-size:.8rem}#prnPanel input[type=text]{border:1px solid var(--line);border-radius:10px;padding:8px 10px;width:100%;direction:ltr}' +
      '#prnPanel .r{display:flex;gap:8px;flex-wrap:wrap}#prnPanel .r button,#prnPanel .r a{border:1px solid var(--line);border-radius:10px;padding:8px 12px;font-weight:600;color:inherit;text-decoration:none;background:none;cursor:pointer}' +
      '#prnPanel .r .go{background:var(--orange,#FF7700);color:#fff;border-color:transparent}#prnPanel .msg{font-size:.88rem;margin:0;line-height:1.6}#prnPanel .msg.bad{color:var(--danger,#B3261E)}#prnPanel .msg.ok{color:var(--leaf,#3E8E41);font-weight:700}' +
      '#prnPanel .lg{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:6px}#prnPanel .lg label{display:grid;gap:4px;font-size:.85rem;font-weight:600}' +
      '#prnPanel .lg select{min-height:42px;border:1px solid var(--line);border-radius:10px;padding:0 8px;font:inherit;background:var(--paper,#F4F6EE)}@media(max-width:520px){#prnPanel .lg{grid-template-columns:1fr}}';
    document.head.appendChild(s);
  }
  function beepErr() {
    try { var A = new (window.AudioContext || window.webkitAudioContext)(), o = A.createOscillator(), g = A.createGain(); o.frequency.value = 220; o.connect(g); g.connect(A.destination); g.gain.value = 0.2; o.start(); o.stop(A.currentTime + 0.6); } catch (e) {}
  }
  // printer settings: normal (this computer's print) or direct to the printer over Wi-Fi
  function printerPanel() {
    var old = document.getElementById('prnPanel'); if (old) old.remove();
    var ip = NET || (function () { try { return localStorage.getItem('vac-net-printer-last') || '192.168.8.120'; } catch (e) { return '192.168.8.120'; } })();
    var p = document.createElement('div'); p.id = 'prnPanel';
    p.innerHTML = '<div class="pp" role="dialog" aria-label="إعدادات الطابعة"><h3>🖨 إعدادات الطابعة على هالجهاز</h3>' +
      '<label class="o"><input type="radio" name="pm" value="net"' + (NET ? ' checked' : '') + '><span><b>طباعة مباشرة على الطابعة</b><small>مثل فودكس: للآيباد وأي جهاز على نفس الواي فاي. بدون نافذة طباعة، وكل نسخة تطلع مقصوصة بروحها.</small></span></label>' +
      '<label class="o"><input type="radio" name="pm" value="pc"' + (NET ? '' : ' checked') + '><span><b>طباعة عادية من الكمبيوتر</b><small>تحتاج تعريف الطابعة على الكمبيوتر وأيقونة كروم الخاصة.</small></span></label>' +
      '<div><b style="font-size:.85rem">عنوان الطابعة (IP)</b><input type="text" id="pIp" value="' + esc(ip) + '" inputmode="decimal" autocomplete="off"></div>' +
      '<div class="r"><button type="button" class="go" id="pTest">اطبع ورقة تجربة</button><a id="pOpen" target="_blank" rel="noopener" href="https://' + esc(ip) + '/">افتح صفحة الطابعة</a></div>' +
      '<p class="msg" id="pMsg">أول مرة على كل جهاز: اضغط "افتح صفحة الطابعة". بيطلع تحذير أمان لأن الطابعة على شبكة المحل: اضغط "إظهار التفاصيل" ثم "زيارة الموقع" (بالآيباد)، أو "متقدم" ثم "متابعة" (بالكمبيوتر). سكّر الصفحة وارجع هني واضغط "اطبع ورقة تجربة".</p>' +
      '<div><b style="font-size:.95rem">لغة الفاتورة</b><div class="lg">' +
        [['kitchen', 'المطبخ'], ['customer', 'العميل'], ['driver', 'السايق']].map(function (k) {
          return '<label>' + k[1] + '<select data-lg="' + k[0] + '">' + [['ar', 'عربي'], ['en', 'إنجليزي'], ['both', 'الاثنين (نسختين)']].map(function (o) {
            return '<option value="' + o[0] + '"' + (LANGS[k[0]] === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>';
        }).join('') + '</div></div>' +
      '<div class="r"><button type="button" class="go" id="pSave">حفظ</button><button type="button" id="pClose">سكّر</button></div></div>';
    document.body.appendChild(p);
    var $p = function (id) { return document.getElementById(id); };
    $p('pIp').oninput = function () { $p('pOpen').href = 'https://' + this.value.trim() + '/'; };
    $p('pClose').onclick = function () { p.remove(); };
    p.onclick = function (e) { if (e.target === p) p.remove(); };
    $p('pTest').onclick = async function () {
      var b = this, m = $p('pMsg'), keep = NET; NET = $p('pIp').value.trim(); b.disabled = true; m.className = 'msg'; m.textContent = 'جاري الإرسال للطابعة…';
      try {
        var d = new Date(Date.now() + 3 * 3600 * 1000);
        await netPrint('<div class="slip"><div class="c brand">' + BRAND + '</div><div class="c"><span class="copy">ورقة تجربة</span></div>' +
          '<div class="c big" style="margin:8px 0">✓ الطابعة شغالة على الشبكة</div><div class="c sm">' + d.getUTCDate() + '/' + (d.getUTCMonth() + 1) + ' ' + String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0') + ' · ' + esc(NET) + '</div></div>');
        m.className = 'msg ok'; m.textContent = '✓ طلعت ورقة التجربة. اضغط "حفظ" وخلاص.';
      } catch (e) {
        m.className = 'msg bad'; m.textContent = netError(e) + '. تأكد إن الجهاز على واي فاي المحل وإن العنوان صح، واضغط "افتح صفحة الطابعة" ووافق على التحذير، وبعدين جرّب مرة ثانية.';
      }
      NET = keep; b.disabled = false;
    };
    $p('pSave').onclick = function () {
      var mode = (p.querySelector('input[name=pm]:checked') || {}).value, v = $p('pIp').value.trim();
      if (mode === 'net' && !/^[\w.-]+$/.test(v)) { $p('pMsg').className = 'msg bad'; $p('pMsg').textContent = 'اكتب عنوان الطابعة صح، مثل 192.168.8.120'; return; }
      NET = mode === 'net' ? v : '';
      p.querySelectorAll('select[data-lg]').forEach(function (x) { LANGS[x.dataset.lg] = x.value; });
      try { localStorage.setItem('vac-print-langs', JSON.stringify(LANGS)); } catch (e) {}
      try { localStorage.setItem('vac-net-printer', NET); if (v) localStorage.setItem('vac-net-printer-last', v); } catch (e) {}
      p.remove(); paintPrn(); toast(NET ? 'الطباعة بتروح على الطابعة مباشرة' : 'الطباعة من الكمبيوتر');
    };
  }
  function paintPrn() { var b = document.getElementById('prnBtn'); if (b) b.textContent = NET ? '🖨 الطابعة: مباشرة' : '🖨 الطابعة: الكمبيوتر'; }
  function toolbar() {
    var tools = document.querySelector('header .tools'); if (!tools || document.getElementById('printBtn')) return;
    var b = document.createElement('button');
    b.type = 'button'; b.id = 'printBtn'; b.className = 'kbtn';
    var paint = function () { b.classList.toggle('on', AUTO); b.textContent = AUTO ? '🖨 طباعة تلقائية شغالة' : '🖨 طباعة تلقائية'; };
    b.onclick = function () {
      AUTO = !AUTO;
      // turning it on never prints the backlog: only orders that arrive after this moment
      if (AUTO) document.querySelectorAll('#view article.ko .kh b').forEach(function (x) { var n = x.textContent.trim(); if (!DONE[n]) DONE[n] = Date.now(); });
      save(); paint(); mark(); toast(AUTO ? 'أي طلب جديد بينطبع بروحه' : 'الطباعة التلقائية انقفلت');
    };
    paint(); tools.insertBefore(b, tools.firstChild);
    var pb = document.createElement('button');
    pb.type = 'button'; pb.id = 'prnBtn'; pb.className = 'pill'; pb.onclick = printerPanel;
    tools.insertBefore(pb, b.nextSibling); paintPrn();
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('.kprint'); if (!b) return;
    e.stopPropagation(); e.preventDefault(); enqueue(b.dataset.no, true);
  }, true);

  function start() {
    var view = document.getElementById('view'); if (!view) return;
    css(); loadQr();
    var first = true;
    new MutationObserver(function () {
      if (!document.querySelector('#view article.ko, #view .cols')) return;
      toolbar();
      if (first) {
        first = false;
        // what is already on the board when the page opens counts as handled; only later arrivals auto-print
        document.querySelectorAll('#view article.ko .kh b').forEach(function (x) { var n = x.textContent.trim(); if (!DONE[n]) DONE[n] = Date.now(); });
        save(); READY = true;
      }
      mark(); scanNew();
    }).observe(view, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
