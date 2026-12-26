/* Reads a delivery-platform report (.xlsx) into the rows dp_load takes. Used by the page and by tools/platform-report/read.mjs.
   Columns are found by their Arabic heading, never by position, so a new platform (Snoonu, Deliveroo) uses the same sheet layout with no code change.
   Only the headings listed here are read. A file with customer names, phones or addresses is refused. */
(function (root) {
  'use strict';
  /* ---------- xlsx: a zip of XML, read with what the browser already has ---------- */
  async function unzip(buf) {
    var u = new Uint8Array(buf), v = new DataView(u.buffer, u.byteOffset, u.byteLength), e = u.length - 22, out = {}, td = new TextDecoder();
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('الملف مو إكسل (xlsx)');
    var n = v.getUint16(e + 10, true), p = v.getUint32(e + 16, true);
    for (var i = 0; i < n; i++) {
      var method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), full = v.getUint32(p + 24, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), at = v.getUint32(p + 42, true);
      var name = td.decode(u.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
      if (!/^xl\/(workbook\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(name)) continue;
      if (full > 80e6) throw new Error('الملف كبير وايد');
      var s = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = u.slice(s, s + size);
      out[name] = method === 0 ? td.decode(raw) : await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    }
    return out;
  }
  var ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  function un(s) { return s.replace(/&(#x?[0-9a-f]+|\w+);/gi, function (m, k) { return k[0] === '#' ? String.fromCodePoint(k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : +k.slice(1)) : ENT[k] || m; }); }
  function texts(x) { var t = '', re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, m; x = x.replace(/<rPh[\s\S]*?<\/rPh>/g, ''); while ((m = re.exec(x))) t += un(m[1]); return t; }
  function attr(s, k) { var m = new RegExp('(?:^|\\s)' + k + '="([^"]*)"').exec(s); return m ? un(m[1]) : null; }
  function col(ref) { var n = 0; for (var i = 0; i < ref.length && ref.charCodeAt(i) > 64; i++) n = n * 26 + ref.charCodeAt(i) - 64; return n - 1; }
  async function sheets(buf) {
    var z = await unzip(buf), ss = [], rel = {}, list = [], m, re;
    if (!z['xl/workbook.xml']) throw new Error('الملف مو إكسل (xlsx)');
    re = /<si>([\s\S]*?)<\/si>|<si\/>/g; while ((m = re.exec(z['xl/sharedStrings.xml'] || ''))) ss.push(m[1] ? texts(m[1]) : '');
    re = /<Relationship\s([^>]*)>/g; while ((m = re.exec(z['xl/_rels/workbook.xml.rels'] || ''))) rel[attr(m[1], 'Id')] = attr(m[1], 'Target').replace(/^\/?(xl\/)?/, 'xl/');
    re = /<sheet\s([^>]*)>/g; while ((m = re.exec(z['xl/workbook.xml']))) list.push({ name: attr(m[1], 'name'), xml: z[rel[attr(m[1], 'r:id')]] || '' });
    return list.map(function (s) {
      var rows = [], r, rr = /<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g;
      while ((r = rr.exec(s.xml))) {
        var row = [], c, cr = /<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
        while ((c = cr.exec(r[1]))) {
          if (!c[2]) continue;
          var t = attr(c[1], 't'), val = /<v>([\s\S]*?)<\/v>/.exec(c[2]), x = val ? un(val[1]) : null;
          if (t === 's') x = ss[+x]; else if (t === 'inlineStr') x = texts(c[2]); else if (t === 'b') x = x === '1'; else if (t === 'e') x = null; else if (t !== 'str' && x !== null) x = +x;
          if (x !== null && x !== '') row[col(attr(c[1], 'r'))] = x;
        }
        if (row.length) rows.push(row);
      }
      return { name: s.name, rows: rows };
    });
  }
  /* ---------- values ---------- */
  function txt(x) { return x == null ? null : String(x).trim() || null; }
  function num(x) { return typeof x === 'number' && isFinite(x) ? Math.round(x * 1000) / 1000 : 0; }
  function when(x) {   // Excel day number, Kuwait clock
    if (typeof x !== 'number' || x < 40000 || x > 60000) return null;
    return new Date(Math.round((x - 25569) * 1440) * 60000).toISOString().slice(0, 16) + ':00+03:00';
  }
  var BR = ['صباح السالم', 'الجهراء', 'المهبولة', 'الجابرية', 'العارضية'];
  function branch(x) { x = (txt(x) || '').replace(/\s*\(.*\)$/, '').replace(/ه$/, 'ة'); return x; }
  function cause(x) { x = txt(x) || ''; return /^(الفرع|المطبخ|مطبخنا)$/.test(x) ? 'kitchen' : /الاثنين/.test(x) ? 'both' : /^العميل$/.test(x) ? 'customer' : /السائق|المنصة/.test(x) ? 'platform' : /غير واضح/.test(x) ? 'unclear' : null; }
  function charged(x) { x = txt(x) || ''; return /^(المتجر|المطعم|الفرع)$/.test(x) ? 'us' : /السائق/.test(x) ? 'driver' : /^العميل$/.test(x) ? 'customer' : !x || /ما في خصم/.test(x) ? null : 'platform'; }
  function status(x) {
    x = txt(x) || '';
    return /ما قدمنا.*خلصت/.test(x) ? 'missed' : /ما قدمنا/.test(x) ? 'none' : /قيد المراجعة/.test(x) ? 'review' : /انشال من/.test(x) ? 'removed' : /مرفوض|لسا محسوب/.test(x) ? 'rejected' :
      /مقبول/.test(x) ? 'accepted' : /عوضتنا/.test(x) ? 'compensated' : /ما في خصم|مو محسوب|ما يحتاج/.test(x) ? 'na' : null;
  }
  var H = {   // field: heading
    order_no: /^رقم الطلب$/, ref: /^رقم الطلب( المختصر)?$/, at: /^تاريخ ووقت الطلب$/, cat: /^وقت الخصم$/, branch: /^الفرع$/, value: /^قيمة الطلب/, kind: /^نوع المشكلة$/, cancel: /^وقت الإلغاء$/,
    cause: /من منو حسب الأوقات$/, strength: /^قوة الدليل$/, evidence: /^الدليل$/, oreason: /^سبب الإلغاء/, ocharged: /^(مسؤولية الخصم عند|.*تحسبه على$)/, oamount: /^(مبلغ الاسترداد|الخصم علينا)/, oreturned: /^تعويض/, status: /^وضع الاعتراض/,
    creason: /^السبب( عند.*)?$/, ccharged: /^المسؤولية/, camount: /^المبلغ/, creturned: /^رجع لنا/, deadline: /^آخر موعد/, advice: /^رأيي$/,
    text: /^نص الاعتراض$/, ready: /^الوضع$/, attach: /^المرفق$/, check: /^نتأكد من الفرع قبل$/, second: /^نوع الاعتراض$/,
    total: /^المدة من الطلب للتوصيل/, foodWait: /^انتظر الأكل السائق/, driverWait: /^انتظر السائق الأكل/, ride: /^المشوار/, prepLate: /^تأخير التجهيز/, afterFood: /^السائق وصل بعد الأكل/, delivLate: /^تأخير التوصيل/
  };
  var PRIVATE = /(اسم|هاتف|تلفون|تليفون|جوال|موبايل|رقم|عنوان) (العميل|الزبون)|^(العنوان|الهاتف|التلفون|الجوال|الموبايل)$|customer ?(name|phone|address)|^(phone|mobile|address)$/i;
  var MINS = ['total', 'foodWait', 'driverWait', 'ride', 'prepLate', 'afterFood', 'delivLate'];

  function table(rows) {   // the heading row is the first one that has an order number and a branch
    for (var i = 0; i < Math.min(rows.length, 12); i++) {
      var h = rows[i], ix = {};
      for (var j = 0; j < h.length; j++) { var t = txt(h[j]); if (!t) continue; if (PRIVATE.test(t)) throw new Error('الملف فيه بيانات عملاء (' + t + '). شيل العمود وارفعه مرة ثانية.'); Object.keys(H).forEach(function (k) { if (ix[k] === undefined && H[k].test(t)) ix[k] = j; }); }
      if (ix.ref !== undefined && ix.branch !== undefined) return { ix: ix, body: rows.slice(i + 1), head: h };
    }
    return null;
  }
  function range(list) {   // «من تاريخ … إلى تاريخ …» on the summary sheet
    var a = [];
    list.forEach(function (s) { s.rows.forEach(function (r) { var i = r.indexOf('من تاريخ'), j = r.indexOf('إلى تاريخ'); if (i > -1 && j > -1 && when(r[i + 1]) && when(r[j + 1])) a.push([when(r[i + 1]).slice(0, 10), when(r[j + 1]).slice(0, 10)]); }); });
    return a.sort(function (x, y) { return x[0] < y[0] ? -1 : 1; });
  }
  function guess(list, platforms) {   // the platform is named in the first heading; «طلبات» is also the word for orders, so it is tried last and only as a name
    var t = list.slice(0, 3).map(function (s) { return txt((s.rows[0] || [])[0]) || ''; }).join(' | ');
    var hit = platforms.filter(function (p) { return p.key !== 'talabat' && (t.indexOf(p.ar) > -1 || t.toLowerCase().indexOf(p.en.toLowerCase()) > -1); })[0];
    return hit ? hit.key : /(^|\| |سجل )طلبات(:|$| )|talabat/i.test(t) ? 'talabat' : null;
  }

  async function read(buf, platforms) {
    var list = await sheets(buf), orders = {}, cases = [], fromLog = [], txts = {}, bad = [], kinds = {};
    list.forEach(function (s) {
      var t = table(s.rows); if (!t) return;
      var ix = t.ix, g = function (r, k) { return ix[k] === undefined ? null : r[ix[k]]; };
      var isOrders = ix.at !== undefined && ix.cause !== undefined, isCases = ix.status !== undefined && ix.cat !== undefined, isText = ix.text !== undefined;
      if (isText) t.body.forEach(function (r) { var ref = txt(g(r, 'ref')); if (ref && txt(g(r, 'text'))) txts[ref] = { text: txt(g(r, 'text')), ready: txt(g(r, 'ready')), attach: txt(g(r, 'attach')), check: txt(g(r, 'check')), second: /ثاني/.test(txt(g(r, 'second')) || '') }; });
      else if (isCases) t.body.forEach(function (r) {
        var ref = txt(g(r, 'ref')), at = when(g(r, 'cat')); if (!ref || !at) return;
        var st = status(g(r, 'status')); if (!st) { bad.push(ref + ': وضع الاعتراض «' + (txt(g(r, 'status')) || 'فاضي') + '»'); return; }
        cases.push({ ref: ref, at: at, branch: branch(g(r, 'branch')), reason: txt(g(r, 'creason')), charged_to: charged(g(r, 'ccharged')), amount: num(g(r, 'camount')), returned: num(g(r, 'creturned')), status: st, deadline: when(g(r, 'deadline')), advice: txt(g(r, 'advice')), evidence: txt(g(r, 'evidence')) });
        kinds.money = 1;
      });
      else if (isOrders) {
        if (ix.oamount !== undefined && ix.cancel !== undefined) kinds.money2 = 1;
        t.body.forEach(function (r) {
          var no = txt(g(r, 'order_no')), at = when(g(r, 'at')); if (!no || !at) return;
          var kt = txt(g(r, 'kind')), kind = kt ? (/ملغ/.test(kt) ? 'cancelled' : 'late') : ix.cancel !== undefined ? 'cancelled' : 'late', cs = cause(g(r, 'cause'));
          if (!cs) { bad.push(no + ': من منو «' + (txt(g(r, 'cause')) || 'فاضي') + '»'); return; }
          kinds[kind] = 1;
          var ch = charged(g(r, 'ocharged')), mins = {}; MINS.forEach(function (k) { var x = g(r, k); if (typeof x === 'number') mins[k] = Math.round(x); });
          var isNew = !orders[no + kind];
          orders[no + kind] = { order_no: no, kind: kind, at: at, branch: branch(g(r, 'branch')), value: num(g(r, 'value')), cause: cs, strength: txt(g(r, 'strength')), evidence: txt(g(r, 'evidence')), reason: txt(g(r, 'oreason')), charged_to: ch, mins: mins };
          var am = num(g(r, 'oamount')), st = status(g(r, 'status'));
          if (isNew && st && (kind === 'cancelled' ? ch === 'us' || (st !== 'na' && ch) : am > 0)) {
            var why = /\(([\s\S]*)\)$/.exec(txt(g(r, 'status')) || '');
            fromLog.push({ ref: kind === 'cancelled' ? no : no.slice(-4), at: at, branch: branch(g(r, 'branch')), reason: txt(g(r, 'oreason')) || (why && why[1]), charged_to: ch, amount: am, returned: num(g(r, 'oreturned')), status: st, deadline: null, advice: null,
              evidence: kind === 'cancelled' ? txt(g(r, 'evidence')) : null, from_log: kind !== 'cancelled' });
          }
        });
      }
    });
    // a refund noted on a late order and also listed on the refunds sheet is one refund
    cases = cases.concat(fromLog.filter(function (f) { return !cases.some(function (c) { return c.ref === f.ref && c.branch === f.branch && Math.abs(new Date(c.at) - new Date(f.at)) <= 3 * 864e5; }); }));
    cases.forEach(function (c) { var x = txts[c.ref]; if (!x) return; c.appeal_text = x.text; c.attachment = x.attach; if (!c.advice) c.advice = x.second ? 'نعترض مرة ثانية' : 'نعترض';
      c.appeal_ready = x.ready && !/^جاهز/.test(x.ready) ? x.ready : x.check && !/ما يحتاج/.test(x.check) ? 'بس إذا الفرع أكد ' + x.check : null; });
    var o = Object.keys(orders).map(function (k) { return orders[k]; });
    if (!o.length && !cases.length) throw new Error('ما لقيت جدول طلبات ولا خصومات بالملف');
    var days = o.map(function (x) { return x.at.slice(0, 10); }).concat(cases.filter(function (c) { return !c.from_log; }).map(function (c) { return c.at.slice(0, 10); })).sort(), rg = range(list);
    var full = rg.length ? [rg[0][0], rg.map(function (x) { return x[1]; }).sort().pop()] : [days[0], days[days.length - 1]], covers = {};
    if (kinds.late) covers.late = full; if (kinds.cancelled) covers.cancelled = full;
    if (kinds.money2) covers.money = full; if (kinds.money) covers.money = rg.length ? rg[rg.length - 1] : full;   // the refunds sheet covers the short period
    var odd = {}; o.concat(cases).forEach(function (x) { if (BR.indexOf(x.branch) < 0) odd[x.branch || 'فاضي'] = 1; });
    return { platform: guess(list, platforms || []), day: full[1], covers: covers, orders: o, cases: cases, skipped: bad, oddBranches: Object.keys(odd) };
  }
  root.PlatformReader = { read: read };
})(typeof window !== 'undefined' ? window : globalThis);
