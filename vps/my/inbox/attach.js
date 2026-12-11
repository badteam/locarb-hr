/* LoCarb المحادثات — attachments (Badr approved 14/11/2026): 📎 photo / video / file / voice note.
   Flow: pick or record → preview (+ caption) → inbox function upload_url → PUT the file straight into storage → send_media (Rabt sends it).
   Needs window.LCX (exposed by index.html): cur(), api(), toast(), reload(). */
(function () {
  var L = window.LCX; if (!L) return;
  var MB = 1048576, $ = function (id) { return document.getElementById(id); };
  var LIM = { image: 5 * MB, video: 16 * MB, audio: 16 * MB, document: 16 * MB };
  var DOCS = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'text/plain'];
  var BY_EXT = { pdf: DOCS[0], doc: DOCS[1], docx: DOCS[2], xls: DOCS[3], xlsx: DOCS[4], ppt: DOCS[5], pptx: DOCS[6], txt: DOCS[7] };
  var esc = L.esc;
  function size(n) { return n >= MB ? (n / MB).toFixed(1) + ' ميجا' : Math.max(1, Math.round(n / 1024)) + ' كيلو'; }
  function isIg() { var c = L.cur(); return !!c && c.channel === 'ig'; }

  var css = document.createElement('style');
  css.textContent = '.att-menu{display:grid;grid-template-columns:1fr 1fr;gap:8px}.att-menu button{padding:16px 10px;border-radius:16px;background:var(--ink-3);font-weight:700;font-size:1rem}' +
    '.att-prev{max-height:45dvh;overflow:auto;display:grid;place-items:center;background:var(--ink);border-radius:14px;padding:6px}.att-prev img,.att-prev video{max-width:100%;max-height:43dvh;border-radius:10px}.att-prev audio{width:100%}' +
    '.att-file{display:flex;gap:10px;align-items:center;padding:14px;font-weight:600;word-break:break-all}.att-bar{height:6px;border-radius:9px;background:var(--ink-3);overflow:hidden}.att-bar i{display:block;height:100%;width:0;background:var(--orange);transition:width .2s}' +
    '.rec-t{font-size:2.2rem;text-align:center;font-variant-numeric:tabular-nums;direction:ltr}.rec-dot{display:inline-block;width:12px;height:12px;border-radius:50%;background:var(--bad);margin-inline-end:8px;animation:recb 1s infinite}@keyframes recb{50%{opacity:.2}}' +
    '.att-row{display:flex;gap:8px}.att-row>*{flex:1}.m video{max-width:100%;border-radius:10px;display:block}.m audio{width:240px;max-width:100%;display:block}.m .file{display:flex;gap:8px;align-items:center;padding:8px 10px;border-radius:10px;background:rgba(244,246,238,.08);text-decoration:none;color:inherit}';
  document.head.appendChild(css);

  var wrap = document.createElement('div');
  wrap.innerHTML =
    '<div class="sheet" id="att-sheet" hidden role="dialog" aria-modal="true" aria-labelledby="att-title"><div class="card">' +
    '<div style="display:flex;justify-content:space-between;align-items:center"><h2 id="att-title">📎 إرسال مرفق</h2><button class="ghost" type="button" data-x>إغلاق</button></div>' +
    '<div class="att-menu"><button type="button" data-k="image">📷 صورة</button><button type="button" data-k="video">🎥 فيديو</button><button type="button" data-k="document" id="att-doc">📄 ملف</button><button type="button" data-k="audio">🎤 فويس</button></div>' +
    '<p class="faint" id="att-note"></p></div></div>' +
    '<div class="sheet" id="att-pv" hidden role="dialog" aria-modal="true" aria-labelledby="att-pv-t"><div class="card">' +
    '<div style="display:flex;justify-content:space-between;align-items:center"><h2 id="att-pv-t">معاينة</h2><button class="ghost" type="button" id="att-pv-x">إلغاء</button></div>' +
    '<div class="att-prev" id="att-pv-box"></div><p class="faint" id="att-pv-info"></p>' +
    '<input class="input" id="att-cap" maxlength="1000" placeholder="وصف مع المرفق (اختياري)" aria-label="وصف مع المرفق">' +
    '<div class="att-bar" id="att-bar" hidden><i></i></div><p class="err" id="att-err" hidden></p>' +
    '<button class="btn" type="button" id="att-go">إرسال ➤</button></div></div>' +
    '<div class="sheet" id="att-rec" hidden role="dialog" aria-modal="true" aria-labelledby="att-rec-t"><div class="card">' +
    '<h2 id="att-rec-t">🎤 فويس</h2><div class="rec-t"><span class="rec-dot" id="rec-dot"></span><span id="rec-time">0:00</span></div>' +
    '<p class="soft" id="rec-msg" style="text-align:center">جاري التسجيل… تكلم الحين</p>' +
    '<div class="att-row"><button class="ghost" type="button" id="rec-x">✖ إلغاء</button><button class="btn" type="button" id="rec-stop">⏹ خلصت</button></div></div></div>' +
    '<input type="file" id="att-in-image" accept="image/*" hidden><input type="file" id="att-in-video" accept="video/mp4,video/3gpp,video/quicktime,video/*" hidden>' +
    '<input type="file" id="att-in-document" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,application/pdf" hidden>';
  document.body.appendChild(wrap);

  /* ---------- how media shows inside the chat (used by index.html's loadMsgs) ---------- */
  L.media = function (m) {
    var u = esc(m.media.url), t = String(m.media.type || m.type || '').toLowerCase(), open = '<a class="faint" href="' + u + '" target="_blank" rel="noopener">فتح ↗</a>';
    if (/image|sticker/.test(t)) return '<a href="' + u + '" target="_blank" rel="noopener"><img src="' + u + '" alt="صورة" loading="lazy"></a>';
    if (/video/.test(t)) return '<video controls playsinline preload="metadata" src="' + u + '"></video>' + open;
    if (/audio|ogg|ptt|voice/.test(t)) return '<audio controls preload="none" src="' + u + '"></audio>' + open;
    return '<a class="file" href="' + u + '" target="_blank" rel="noopener">📄 <span>' + esc(m.media.name || 'ملف مرفق') + '</span></a>';
  };

  /* ---------- menu ---------- */
  var att = $('att'); if (!att) return;
  att.addEventListener('click', function () {
    var c = L.cur(); if (!c) return;
    if (isIg() && $('send').disabled) return L.toast('إنستجرام: انتهت الـ 24 ساعة، لازم العميل يكتب أول', true);
    $('att-doc').hidden = isIg();
    $('att-note').textContent = isIg() ? 'إنستجرام: صور وفيديو وفويس بس (ما يقبل ملفات PDF).' : 'الحدود: صورة 5 ميجا · فيديو وفويس وملف 16 ميجا.';
    $('att-sheet').hidden = false;
  });
  $('att-sheet').addEventListener('click', function (e) {
    if (e.target === $('att-sheet') || e.target.hasAttribute('data-x')) { $('att-sheet').hidden = true; return; }
    var b = e.target.closest('[data-k]'); if (!b) return;
    $('att-sheet').hidden = true;
    if (b.dataset.k === 'audio') return startRec();
    var inp = $('att-in-' + b.dataset.k); inp.value = ''; inp.click();
  });
  ['image', 'video', 'document'].forEach(function (k) {
    $('att-in-' + k).addEventListener('change', function () { var f = this.files && this.files[0]; if (f) prepare(k, f); });
  });

  /* ---------- prepare + preview ---------- */
  var P = null; // { kind, blob, mime, name, url }
  function ext(n) { var m = /\.([a-z0-9]+)$/i.exec(n || ''); return m ? m[1].toLowerCase() : ''; }
  async function prepare(kind, f) {
    try {
      var mime = String(f.type || '').toLowerCase().split(';')[0], blob = f, name = f.name || '';
      if (kind === 'image') {
      if (window.compressImage && /^image\/(jpeg|png|webp)$/.test(mime)) { var cb = await window.compressImage(f, 'doc'); if (cb && cb !== f) { blob = f = cb; mime = 'image/jpeg'; name = String(name).replace(/\.[^.]*$/, '') + '.jpg'; } }
        if (!/^image\//.test(mime) && !/heic|heif/.test(ext(name))) return L.toast('اختار صورة', true);
        if (!(mime === 'image/jpeg' || mime === 'image/png') || f.size > 4.5 * MB) { blob = await toJpeg(f); mime = 'image/jpeg'; name = name.replace(/\.[^.]*$/, '') + '.jpg'; }
        else { var dim = await imgSize(f); if (dim > 4096) { blob = await toJpeg(f); mime = 'image/jpeg'; } }
      } else if (kind === 'video') {
        if (mime === 'video/quicktime' || ext(name) === 'mov') {   // iPhone .mov: rewrapped as a real MP4 (WhatsApp refuses QuickTime)
          if (f.size > 40 * MB) return L.toast('الفيديو كبير، الحد 16 ميجا', true);
          var r = movToMp4(new Uint8Array(await f.arrayBuffer()));
          if (/^(hvc1|hev1)$/.test(r.video)) return L.toast('الفيديو بصيغة HEVC وواتساب ما يقبلها. من إعدادات الكاميرا اختار «الأكثر توافقًا» أو أرسله كرابط', true);
          blob = new Blob([r.data], { type: 'video/mp4' }); mime = 'video/mp4'; name = name.replace(/\.[^.]*$/, '') + '.mp4';
        }
        else if (!mime || mime === 'video/x-m4v') mime = 'video/mp4';
        if (mime !== 'video/mp4' && mime !== 'video/3gpp') return L.toast('صيغة الفيديو مو مقبولة في واتساب، لازم MP4', true);
      } else if (kind === 'document') {
        if (DOCS.indexOf(mime) < 0) mime = BY_EXT[ext(name)] || '';
        if (!mime) return L.toast('واتساب يقبل بس PDF و Word و Excel و PowerPoint و TXT', true);
      }
      if (blob.size > LIM[kind]) return L.toast('الملف كبير (' + size(blob.size) + '). الحد ' + (LIM[kind] / MB) + ' ميجا', true);
      if (!blob.size) return L.toast('الملف فاضي', true);
      openPreview({ kind: kind, blob: blob, mime: mime, name: name || ('LoCarb.' + (ext(name) || 'bin')) });
    } catch (e) { L.toast('ما قدرت أجهز الملف: ' + (e && e.message || e), true); }
  }
  function imgSize(f) { return new Promise(function (ok) { var u = URL.createObjectURL(f), i = new Image(); i.onload = function () { URL.revokeObjectURL(u); ok(Math.max(i.naturalWidth, i.naturalHeight)); }; i.onerror = function () { URL.revokeObjectURL(u); ok(0); }; i.src = u; }); }
  function toJpeg(f) {
    return new Promise(function (ok, bad) {
      var u = URL.createObjectURL(f), i = new Image();
      i.onload = function () {
        var s = Math.min(1, 2048 / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas');
        c.width = Math.round(i.naturalWidth * s); c.height = Math.round(i.naturalHeight * s);
        var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(i, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
        c.toBlob(function (b) { b ? ok(b) : bad(new Error('jpeg')); }, 'image/jpeg', 0.85);
      };
      i.onerror = function () { URL.revokeObjectURL(u); bad(new Error('الجهاز ما يقدر يفتح الصورة دي')); };
      i.src = u;
    });
  }
  function openPreview(p) {
    if (P && P.url) URL.revokeObjectURL(P.url);
    P = p; p.url = URL.createObjectURL(p.blob);
    var box = $('att-pv-box');
    box.innerHTML = p.kind === 'image' ? '<img alt="معاينة الصورة">' : p.kind === 'video' ? '<video controls playsinline preload="metadata"></video>' :
      p.kind === 'audio' ? '<audio controls preload="metadata"></audio>' : '<div class="att-file">📄 <span></span></div>';
    var el = box.firstChild; if (p.kind === 'document') el.querySelector('span').textContent = p.name; else el.src = p.url;
    var ig = isIg();
    $('att-pv-t').textContent = { image: '📷 صورة', video: '🎥 فيديو', audio: '🎤 فويس', document: '📄 ملف' }[p.kind];
    $('att-pv-info').textContent = size(p.blob.size) + (ig && p.kind !== 'audio' ? ' · إنستجرام: الوصف ينبعت كرسالة لحالها بعد المرفق' : '');
    $('att-cap').hidden = p.kind === 'audio'; $('att-cap').value = '';
    $('att-err').hidden = true; $('att-bar').hidden = true; $('att-go').disabled = false; $('att-go').textContent = 'إرسال ➤';
    $('att-pv').hidden = false;
  }
  var XHR = null;
  function closePreview() { if (XHR) { XHR.abort(); XHR = null; } $('att-pv').hidden = true; var v = $('att-pv-box').querySelector('video,audio'); if (v) v.pause(); if (P && P.url) URL.revokeObjectURL(P.url); P = null; }
  $('att-pv-x').addEventListener('click', closePreview);

  function put(url, blob, mime, onp) {
    return new Promise(function (ok, bad) {
      var x = new XMLHttpRequest(); XHR = x;
      x.open('PUT', url); x.setRequestHeader('Content-Type', mime); x.setRequestHeader('x-upsert', 'false');
      x.upload.onprogress = function (e) { if (e.lengthComputable) onp(e.loaded / e.total); };
      x.onload = function () { XHR = null; x.status >= 200 && x.status < 300 ? ok() : bad(new Error('الرفع فشل (' + x.status + ')')); };
      x.onerror = function () { XHR = null; bad(new Error('الإنترنت قطع أثناء الرفع')); };
      x.onabort = function () { XHR = null; bad(new Error('اتلغى')); };
      x.send(blob);
    });
  }
  $('att-go').addEventListener('click', async function () {
    var c = L.cur(), p = P; if (!c || !p) return;
    var go = $('att-go'), bar = $('att-bar'), err = $('att-err'); err.hidden = true;
    go.disabled = true; go.textContent = 'جاري الرفع…'; bar.hidden = false; bar.firstChild.style.width = '3%';
    try {
      var u = await L.api({ action: 'upload_url', chat_id: c.id, jid: c.jid, kind: p.kind, mimetype: p.mime, size: p.blob.size });
      if (!u || !u.signed_url) throw new Error('');
      await put(u.signed_url, p.blob, p.mime, function (f) { bar.firstChild.style.width = Math.round(5 + f * 85) + '%'; });
      if (P !== p) return;
      go.textContent = 'جاري الإرسال…'; bar.firstChild.style.width = '95%';
      var j = await L.api({ action: 'send_media', chat_id: c.id, jid: c.jid, kind: p.kind, path: u.path, caption: p.kind === 'audio' ? '' : $('att-cap').value.trim(), file_name: p.name });
      if (!j || !j.ok) throw new Error('');
      bar.firstChild.style.width = '100%'; closePreview();
      L.reload();   // Badr 15/11: no "sent" toast
    } catch (e) {
      if (P !== p) return;
      go.disabled = false; go.textContent = 'جرّب مرة ثانية ➤'; bar.hidden = true;
      if (e && e.message) { err.textContent = e.message; err.hidden = false; }
    }
  });

  /* ---------- voice note ---------- */
  var REC = null, T0 = 0, TIMER = null, CHUNKS = [], CANCEL = false;
  function recType() {
    if (!window.MediaRecorder) return null;
    // WhatsApp shows Ogg/Opus as a real voice note. Chrome/Android record WebM/Opus → remuxed to Ogg below. Safari (iPhone) records AAC in MP4.
    var ua = navigator.userAgent, chromium = /Chrome\//.test(ua) && !/iP(hone|ad|od)/.test(ua);
    var list = ['audio/ogg;codecs=opus'].concat(chromium ? ['audio/webm;codecs=opus'] : [], ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm']);
    for (var i = 0; i < list.length; i++) if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(list[i])) return list[i];
    return '';
  }
  async function startRec() {
    var t = recType();
    if (t === null || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return L.toast('الجهاز ده ما يدعم تسجيل الصوت من المتصفح', true);
    var stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e) { return L.toast('لازم تسمح بالمايك عشان تسجل فويس', true); }
    CHUNKS = []; CANCEL = false;
    try { REC = t ? new MediaRecorder(stream, { mimeType: t, audioBitsPerSecond: 64000 }) : new MediaRecorder(stream); }
    catch (e) { stream.getTracks().forEach(function (x) { x.stop(); }); return L.toast('ما قدرت أبدأ التسجيل', true); }
    REC.ondataavailable = function (e) { if (e.data && e.data.size) CHUNKS.push(e.data); };
    REC.onstop = function () { stream.getTracks().forEach(function (x) { x.stop(); }); clearInterval(TIMER); $('att-rec').hidden = true; if (!CANCEL) finishRec(REC.mimeType || t); };
    REC.start(1000); T0 = Date.now();
    $('rec-time').textContent = '0:00'; $('rec-msg').textContent = 'جاري التسجيل… تكلم الحين'; $('att-rec').hidden = false;
    TIMER = setInterval(function () {
      var s = Math.floor((Date.now() - T0) / 1000); $('rec-time').textContent = Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2);
      if (s >= 300) stopRec(false);   // 5 minutes max
    }, 250);
  }
  function stopRec(cancel) { CANCEL = cancel; if (REC && REC.state !== 'inactive') REC.stop(); else $('att-rec').hidden = true; }
  $('rec-stop').addEventListener('click', function () { stopRec(false); });
  $('rec-x').addEventListener('click', function () { stopRec(true); });
  async function finishRec(type) {
    var base = String(type || CHUNKS[0] && CHUNKS[0].type || '').split(';')[0].toLowerCase();
    var blob = new Blob(CHUNKS, { type: base });
    if (Date.now() - T0 < 800 || blob.size < 500) return L.toast('التسجيل قصير جدًا', true);
    var mime = base, name = 'voice';
    try {
      if (base === 'audio/webm' || base === 'video/webm') { blob = await webmToOgg(blob); mime = 'audio/ogg'; }   // Android/Chrome: WhatsApp takes Opus only inside OGG
      else if (base === 'audio/x-m4a' || base === 'audio/aac') mime = base === 'audio/aac' ? 'audio/aac' : 'audio/mp4';
      else if (base !== 'audio/ogg' && base !== 'audio/mp4') mime = 'audio/mp4';
    } catch (e) { return L.toast('ما قدرت أجهز الفويس: ' + (e && e.message || e), true); }
    openPreview({ kind: 'audio', blob: blob, mime: mime, name: name + (mime === 'audio/ogg' ? '.ogg' : '.m4a') });
  }

  /* ---------- WebM (Opus) → Ogg (Opus) remux, no re-encoding ---------- */
  async function webmToOgg(blob) {
    var b = new Uint8Array(await blob.arrayBuffer()), pos = 0, head = null, packets = [];
    var MASTERS = { 0x18538067: 1, 0x1F43B675: 1, 0x1654AE6B: 1, 0xAE: 1, 0xA0: 1 };
    function vint(keep) {
      var f = b[pos], len = 1, m = 0x80; while (len <= 8 && !(f & m)) { len++; m >>= 1; }
      if (len > 8) throw new Error('webm');
      var v = keep ? f : f & (m - 1), all = (f & (m - 1)) === m - 1;
      for (var i = 1; i < len; i++) { v = v * 256 + b[pos + i]; if (b[pos + i] !== 255) all = false; }
      pos += len; return { v: v, unk: all && !keep };
    }
    while (pos < b.length - 1) {
      var id = vint(true).v, sz = vint(false), start = pos;
      if (MASTERS[id]) continue;
      if (sz.unk) throw new Error('webm');
      var end = start + sz.v; if (end > b.length) break;
      if (id === 0x63A2) head = b.slice(start, end);
      else if (id === 0xA3 || id === 0xA1) {
        pos = start; vint(false); var flags = b[pos + 2]; pos += 3;
        if (flags & 0x06) throw new Error('webm lacing');
        packets.push(b.slice(pos, end));
      }
      pos = end;
    }
    if (!packets.length) throw new Error('فاضي');
    if (!head || String.fromCharCode.apply(null, head.slice(0, 8)) !== 'OpusHead') {
      head = new Uint8Array([79, 112, 117, 115, 72, 101, 97, 100, 1, 1, 0x38, 0x01, 0x80, 0xBB, 0, 0, 0, 0, 0]);
    }
    var vendor = 'LoCarb', tags = new Uint8Array(8 + 4 + vendor.length + 4);
    tags.set([79, 112, 117, 115, 84, 97, 103, 115]); tags[8] = vendor.length; for (var i = 0; i < vendor.length; i++) tags[12 + i] = vendor.charCodeAt(i);
    var pages = [], seq = 0, serial = (Math.random() * 0xffffffff) >>> 0;
    function page(pkts, gran, flag) {
      var segs = []; pkts.forEach(function (p) { var n = p.length; while (n >= 255) { segs.push(255); n -= 255; } segs.push(n); });
      var dl = pkts.reduce(function (a, p) { return a + p.length; }, 0), out = new Uint8Array(27 + segs.length + dl), dv = new DataView(out.buffer);
      out.set([79, 103, 103, 83, 0, flag]); dv.setUint32(6, gran % 4294967296, true); dv.setUint32(10, Math.floor(gran / 4294967296), true);
      dv.setUint32(14, serial, true); dv.setUint32(18, seq++, true); out[26] = segs.length; out.set(segs, 27);
      var o = 27 + segs.length; pkts.forEach(function (p) { out.set(p, o); o += p.length; });
      dv.setUint32(22, crc(out), true); pages.push(out);
    }
    page([head], 0, 2); page([tags], 0, 0);
    var gran = 0, cur = [], segN = 0, bytes = 0;
    for (var k = 0; k < packets.length; k++) {
      var p = packets[k], ns = Math.floor(p.length / 255) + 1;
      if (cur.length && (segN + ns > 255 || bytes + p.length > 8000)) { page(cur, gran, 0); cur = []; segN = 0; bytes = 0; }
      cur.push(p); segN += ns; bytes += p.length; gran += opusSamples(p);
    }
    page(cur, gran, 4);
    return new Blob(pages, { type: 'audio/ogg' });
  }
  function opusSamples(p) {
    var toc = p[0], c = toc >> 3, fs = c < 12 ? [480, 960, 1920, 2880][c & 3] : c < 16 ? [480, 960][c & 1] : [120, 240, 480, 960][c & 3];
    var n = (toc & 3) === 0 ? 1 : (toc & 3) === 3 ? (p[1] & 0x3f) : 2; return fs * n;
  }
  var CRC_T = null;
  function crc(d) {
    if (!CRC_T) { CRC_T = new Uint32Array(256); for (var i = 0; i < 256; i++) { var r = i << 24; for (var j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1; CRC_T[i] = r >>> 0; } }
    var c = 0; for (var k = 0; k < d.length; k++) c = ((c << 8) ^ CRC_T[((c >>> 24) ^ d[k]) & 0xff]) >>> 0; return c >>> 0;
  }
  /* ---------- iPhone .mov (QuickTime) → .mp4, no re-encoding ----------
     WhatsApp refuses the QuickTime container. Same H.264/AAC streams are rewrapped: new ftyp, QuickTime-only boxes dropped,
     the v1/v2 QuickTime sound entry rewritten as a plain MP4 'mp4a', moov moved in front of mdat and the chunk offsets fixed. */
  function movToMp4(b) {
    var dv = new DataView(b.buffer, b.byteOffset, b.byteLength), info = { video: '', audio: false };
    function u32(o) { return dv.getUint32(o); }
    function type(o) { return String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]); }
    function boxes(s, e) {
      var out = [];
      while (s + 8 <= e) {
        var sz = u32(s), h = 8;
        if (sz === 1) { sz = u32(s + 8) * 4294967296 + u32(s + 12); h = 16; } else if (sz === 0) sz = e - s;
        if (sz < h || s + sz > e) throw new Error('mov');
        out.push({ t: type(s), s: s, h: h, z: sz }); s += sz;
      }
      return out;
    }
    function box(t, parts) {
      var n = 8; parts.forEach(function (p) { n += p.length; });
      var o = new Uint8Array(n), d = new DataView(o.buffer); d.setUint32(0, n);
      for (var i = 0; i < 4; i++) o[4 + i] = t.charCodeAt(i);
      var k = 8; parts.forEach(function (p) { o.set(p, k); k += p.length; }); return o;
    }
    function raw(x) { return b.subarray(x.s, x.s + x.z); }
    function kids(x) { return boxes(x.s + x.h, x.s + x.z); }
    var CONT = { moov: 1, trak: 1, mdia: 1, minf: 1, stbl: 1, edts: 1, dinf: 1 };
    var DROP = { udta: 1, meta: 1, tapt: 1, tref: 1, clip: 1, matt: 1, load: 1, imap: 1, gmhd: 1, wide: 1, free: 1, skip: 1 };
    function handler(trak) {
      var md = kids(trak).filter(function (k) { return k.t === 'mdia'; })[0]; if (!md) return '';
      var hd = kids(md).filter(function (k) { return k.t === 'hdlr'; })[0]; return hd ? type(hd.s + hd.h + 4) : '';
    }
    function stsd(x) {
      var s = x.s + x.h, n = u32(s + 4), o = s + 8, ents = [];
      for (var i = 0; i < n; i++) {
        var sz = u32(o), t = type(o);
        if (t === 'mp4a') {
          var ver = dv.getUint16(o + 16), ch, bits = dv.getUint16(o + 26), rate;
          if (ver === 2) { rate = dv.getFloat64(o + 40); ch = u32(o + 48); bits = 16; } else { ch = dv.getUint16(o + 24); rate = u32(o + 32) / 65536; }
          var base = o + 36 + (ver === 1 ? 16 : ver === 2 ? 36 : 0), extra = [];
          boxes(base, o + sz).forEach(function (k) {
            if (k.t === 'esds' || k.t === 'btrt') extra.push(raw(k));
            else if (k.t === 'wave') kids(k).forEach(function (w) { if (w.t === 'esds') extra.push(raw(w)); });
          });
          if (!extra.some(function (e) { return type(e.byteOffset - b.byteOffset) === 'esds'; })) throw new Error('mov audio');
          var hd = new Uint8Array(28), hv = new DataView(hd.buffer);
          hd.set(b.subarray(o + 8, o + 16)); hv.setUint16(16, ch); hv.setUint16(18, bits || 16); hv.setUint32(24, Math.round(rate) * 65536);
          ents.push(box('mp4a', [hd].concat(extra))); info.audio = true;
        } else {
          if (/^(avc1|avc3|hvc1|hev1)$/.test(t)) info.video = t;
          ents.push(b.subarray(o, o + sz));
        }
        o += sz;
      }
      var head = new Uint8Array(8); new DataView(head.buffer).setUint32(4, ents.length);
      return box('stsd', [head].concat(ents));
    }
    function offs(x, delta) {
      var c = raw(x).slice(), d = new DataView(c.buffer), n = d.getUint32(x.h + 4), p = x.h + 8;
      for (var i = 0; i < n; i++) {
        if (x.t === 'stco') { d.setUint32(p, d.getUint32(p) + delta); p += 4; }
        else { var v = d.getUint32(p) * 4294967296 + d.getUint32(p + 4) + delta; d.setUint32(p, Math.floor(v / 4294967296)); d.setUint32(p + 4, v % 4294967296); p += 8; }
      }
      return c;
    }
    function rb(x, parent, delta) {
      if (DROP[x.t] || (parent === 'minf' && x.t === 'hdlr')) return null;
      if (x.t === 'trak') { var hn = handler(x); if (hn !== 'vide' && hn !== 'soun') return null; }
      if (x.t === 'stsd') return stsd(x);
      if (x.t === 'stco' || x.t === 'co64') return offs(x, delta);
      if (!CONT[x.t]) return raw(x);
      return box(x.t, kids(x).map(function (k) { return rb(k, x.t, delta); }).filter(Boolean));
    }
    var top = boxes(0, b.length), moov = top.filter(function (x) { return x.t === 'moov'; }), mdat = top.filter(function (x) { return x.t === 'mdat'; });
    if (moov.length !== 1 || mdat.length !== 1) throw new Error('mov layout');
    var ftyp = new Uint8Array([0, 0, 0, 32, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 2, 0, 105, 115, 111, 109, 105, 115, 111, 50, 97, 118, 99, 49, 109, 112, 52, 49]);
    var m1 = rb(moov[0], '', 0), delta = ftyp.length + m1.length - mdat[0].s, m2 = rb(moov[0], '', delta);
    if (m2.length !== m1.length) throw new Error('mov size');
    var out = new Uint8Array(ftyp.length + m2.length + mdat[0].z);
    out.set(ftyp, 0); out.set(m2, ftyp.length); out.set(raw(mdat[0]), ftyp.length + m2.length);
    return { data: out, video: info.video, audio: info.audio };
  }
  window.LCX.webmToOgg = webmToOgg; window.LCX.movToMp4 = movToMp4;   // kept reachable for testing
})();
