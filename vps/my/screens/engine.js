/* LoCarb screens: shared playback engine.
   Used by the screen page (/my/screens/tv/) and the live preview in the control panel (/my/screens/).
   Every screen computes what to show from the same feed + the same (server-synced) clock,
   so the three screens switch together and wide animations/videos run as one picture. */
(function (root) {
  var KW = 3 * 3600e3; // Kuwait = UTC+3 all year (no DST)

  function kw(ms) {
    var d = new Date(ms + KW);
    return { date: d.toISOString().slice(0, 10), dow: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
  }
  function hm(s) { if (!s) return null; var a = String(s).split(':'); return Number(a[0]) * 60 + Number(a[1] || 0); }

  // is this slide scheduled at time ms? (dates, weekdays, hours; hour ranges may cross midnight)
  function activeAt(s, ms) {
    var k = kw(ms);
    if (s.df && k.date < s.df) return false;
    if (s.dt && k.date > s.dt) return false;
    var day = function (dow) { return !s.days || !s.days.length || s.days.indexOf(dow) >= 0; };
    var f = hm(s.tf), t = hm(s.tt);
    if (f == null || t == null || f === t) return day(k.dow);
    if (f < t) return day(k.dow) && k.min >= f && k.min < t;
    if (k.min >= f) return day(k.dow);
    if (k.min < t) return day((k.dow + 6) % 7);
    return false;
  }

  function slideMs(feed, s) {
    var c = s.content || {};
    if (s.kind === 'wide' && c.t === 'media') {
      var m = feed.media && feed.media[c.media];
      if (m && m.k === 'video' && m.d > 1000) return m.d; // a wide video plays its full length
    }
    return Math.max(3, Number(s.dur) || 12) * 1000;
  }

  function usable(feed, s) {
    var c = s.content || {};
    if (s.kind === 'wide') return c.t === 'anim' || !!(c.t === 'media' && feed.media && feed.media[c.media]);
    return !!(c.parts && c.parts.some(function (p) { return p && ((p.media && feed.media && feed.media[p.media]) || (p.menu && p.menu.items && p.menu.items.length)); }));
  }

  /* LoCarb menu from Foodics (menu.json next to these files): { v, cats:[{id,n,ne}], items:{id:{c,n,ne,p,k,i}} } */
  root.LcMenu = root.LcMenu || null;
  function loadMenu(url) {
    if (typeof fetch === 'undefined') return Promise.resolve(null);
    return fetch(url, { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (m) { if (m && m.items) root.LcMenu = m; return root.LcMenu; }, function () { return root.LcMenu; });
  }

  // the loop playing right now: same answer on every screen
  function playlist(feed, ms) {
    var all = (feed.slides || []).filter(function (s) { return activeAt(s, ms) && usable(feed, s); });
    var mode = feed.wall && feed.wall.mode, L = all;
    if (mode === 'wide') L = all.filter(function (s) { return s.kind === 'wide'; });
    else if (mode === 'split') L = all.filter(function (s) { return s.kind === 'split'; });
    return L.length ? L : all;
  }

  // -> { slide, start (ms when it began), end, index, list } or null
  function current(feed, ms) {
    var L = playlist(feed, ms);
    if (!L.length) return null;
    var d = L.map(function (s) { return slideMs(feed, s); });
    var total = d.reduce(function (a, b) { return a + b; }, 0);
    var rev = (feed.wall && feed.wall.rev) || 0;
    var p = (((ms - rev) % total) + total) % total, i = 0;
    while (i < d.length - 1 && p >= d[i]) { p -= d[i]; i++; }
    return { slide: L[i], start: ms - p, end: ms - p + d[i], index: i, list: L };
  }

  // what screen number pos (1 = left) shows for a slide
  function part(feed, s, pos) {
    var c = s.content || {}, m;
    if (s.kind === 'wide') {
      if (c.t === 'anim') return { t: 'anim', tpl: c.tpl || 'car', h: c.h || '', s: c.s || '', bg: c.bg || '' };
      m = feed.media[c.media];
      return m ? { t: m.k, path: m.p[pos - 1] || m.p[0], fit: 'cover' } : null;
    }
    var pp = c.parts && c.parts[pos - 1];
    if (pp && pp.menu) {
      var M = root.LcMenu, its = [];
      (pp.menu.items || []).forEach(function (id) { var x = M && M.items[id]; if (x) its.push(x); });
      return { t: 'menu', title: pp.menu.title || '', sub: pp.menu.sub || '', items: its, v: M ? M.v : 0 };
    }
    m = pp && pp.media && feed.media[pp.media];
    return m ? { t: m.k, path: m.p[0], fit: m.f === 'cover' ? 'cover' : 'contain' } : null;
  }

  function mediaUrl(base, path) {
    if (!path) return '';
    if (/^https?:\/\//.test(path)) return path;
    return base + '/storage/v1/object/public/screens/' + path.split('/').map(encodeURIComponent).join('/');
  }

  // every file screen pos needs for this feed (for offline caching)
  function urlsFor(feed, base, pos) {
    var out = {};
    (feed.slides || []).forEach(function (s) {
      var p = part(feed, s, pos);
      if (p && p.path) out[mediaUrl(base, p.path)] = 1;
    });
    return Object.keys(out);
  }

  /* ---------- built-in animations (drawn the same on every screen; each screen draws its own third) ---------- */
  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function ease(x) { return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; }
  var SW = 160, H = 90; // one screen in scene units (16:9)

  function bg(ctx, total, color, h) {
    var g = ctx.createLinearGradient(0, 0, total, 0);
    g.addColorStop(0, color === 'orange' ? '#7a2e00' : '#123b25');
    g.addColorStop(1, color === 'orange' ? '#ff7700' : '#1f6b3d');
    ctx.fillStyle = g; ctx.fillRect(0, 0, total, h || H);
  }

  /* Kuwait landmarks as flat silhouettes (ground at y = 66), in two parallax layers */
  function kuwaitTowers(c, x) {
    c.fillRect(x - 1.1, 14, 2.2, 52); c.beginPath(); c.arc(x, 40, 6.2, 0, 7); c.fill(); c.beginPath(); c.arc(x, 29, 3.4, 0, 7); c.fill();
    c.beginPath(); c.moveTo(x - 1.1, 14); c.lineTo(x, 6); c.lineTo(x + 1.1, 14); c.fill();
    c.fillRect(x + 9, 26, 1.8, 40); c.beginPath(); c.arc(x + 9.9, 44, 4.6, 0, 7); c.fill();
    c.beginPath(); c.moveTo(x + 9, 26); c.lineTo(x + 9.9, 20); c.lineTo(x + 10.8, 26); c.fill();
    c.fillRect(x - 8, 36, 1.2, 30); c.beginPath(); c.moveTo(x - 8, 36); c.lineTo(x - 7.4, 30); c.lineTo(x - 6.8, 36); c.fill();
  }
  function liberationTower(c, x) {
    c.beginPath(); c.moveTo(x - 4, 66); c.lineTo(x - 2.4, 22); c.lineTo(x + 2.4, 22); c.lineTo(x + 4, 66); c.fill();
    c.fillRect(x - 4.6, 20, 9.2, 3.2); c.beginPath(); c.arc(x, 17, 3.4, 0, 7); c.fill(); c.fillRect(x - 0.5, 2, 1, 14);
  }
  function hamraTower(c, x) {
    c.beginPath(); c.moveTo(x - 6, 66); c.lineTo(x - 6, 10); c.quadraticCurveTo(x + 1, 6, x + 6, 14);
    c.quadraticCurveTo(x + 1, 40, x + 7, 66); c.closePath(); c.fill();
  }
  function grandMosque(c, x) {
    c.fillRect(x - 10, 52, 20, 14); c.beginPath(); c.arc(x, 52, 7, Math.PI, 0); c.fill();
    c.fillRect(x + 13, 30, 2.4, 36); c.beginPath(); c.moveTo(x + 13, 30); c.lineTo(x + 14.2, 25); c.lineTo(x + 15.4, 30); c.fill();
  }
  function scroll(c, offset, width, draw) { // repeat a layer so it scrolls forever
    var o = ((offset % width) + width) % width;
    c.save(); c.translate(-o, 0); draw(); c.translate(width, 0); draw(); c.restore();
  }
  function skyline(c, total, t, orange) {
    var far = orange ? 'rgba(60,20,0,.45)' : 'rgba(10,40,24,.55)', near = orange ? 'rgba(50,16,0,.75)' : 'rgba(8,30,18,.85)';
    scroll(c, -t / 90, total, function () { // far: plain city blocks, slow
      c.fillStyle = far; for (var x = 0; x < total; x += 22) c.fillRect(x, 66 - (14 + ((x * 37) % 23)), 14, 14 + ((x * 37) % 23));
    });
    scroll(c, -t / 45, total, function () { // near: the landmarks, a bit faster
      c.fillStyle = near; var k = total / 480;
      kuwaitTowers(c, 70 * k); grandMosque(c, 170 * k); liberationTower(c, 265 * k);
      c.fillRect(300 * k, 44, 12, 22); c.fillRect(315 * k, 36, 9, 30); hamraTower(c, 360 * k); c.fillRect(380 * k, 48, 14, 18);
    });
  }

  // the LoCarb logo, drawn on the van (same site, saved for offline by the screen page)
  var LOGO = null;
  if (typeof Image !== 'undefined') { LOGO = new Image(); LOGO.src = 'https://locarbkw.com/images/lor.png'; }

  // compact delivery van (tall roof, short nose), facing left, LoCarb livery; x = front bumper
  function drawVan(c, x, t) {
    var bob = Math.sin(t / 90) * 0.25; // tiny bounce on the road
    c.save(); c.translate(0, bob);
    c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.ellipse(x + 37, 67.5, 38, 2.2, 0, 0, 7); c.fill();
    // body
    c.beginPath();
    c.moveTo(x + 1.5, 61); c.lineTo(x, 55.5); c.quadraticCurveTo(x, 50, x + 4, 49);
    c.lineTo(x + 13, 46.5); c.lineTo(x + 21, 33.5); c.quadraticCurveTo(x + 22.5, 31.5, x + 25, 31.5);
    c.lineTo(x + 71, 31.5); c.quadraticCurveTo(x + 74, 31.5, x + 74, 34.5); c.lineTo(x + 74, 61);
    c.quadraticCurveTo(x + 74, 63, x + 72, 63); c.lineTo(x + 3, 63); c.closePath();
    c.fillStyle = '#f7f9f6'; c.fill();
    // lower trim and green belt line
    c.fillStyle = '#2b3a31'; c.fillRect(x + 1, 59.5, 73, 3.5);
    c.fillStyle = '#3E8E41'; c.fillRect(x + 25, 50.5, 49, 3.2);
    c.fillStyle = '#FF7700'; c.fillRect(x + 25, 53.7, 49, 1.1);
    // windscreen and front side window
    c.fillStyle = '#1d2b24';
    c.beginPath(); c.moveTo(x + 14, 46); c.lineTo(x + 21.6, 34); c.lineTo(x + 26, 34); c.lineTo(x + 26, 46); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(x + 27.5, 34); c.lineTo(x + 37, 34); c.lineTo(x + 37, 45); c.lineTo(x + 27.5, 45); c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,.18)'; c.beginPath(); c.moveTo(x + 17, 43); c.lineTo(x + 22, 35.5); c.lineTo(x + 23.5, 35.5); c.lineTo(x + 18.5, 43); c.fill();
    // door lines, mirror, handle
    c.strokeStyle = 'rgba(0,0,0,.18)'; c.lineWidth = 0.35;
    c.beginPath(); c.moveTo(x + 38.5, 33); c.lineTo(x + 38.5, 59.5); c.moveTo(x + 26.5, 46.5); c.lineTo(x + 26.5, 59.5); c.stroke();
    c.fillStyle = '#2b3a31'; c.fillRect(x + 22.5, 40.5, 2.6, 2); c.fillRect(x + 35, 47.5, 2.4, 0.8);
    // lights and grille
    c.fillStyle = '#fff6c9'; c.beginPath(); c.ellipse(x + 2.6, 51, 1.6, 1.1, -0.3, 0, 7); c.fill();
    c.fillStyle = '#2b3a31'; c.fillRect(x + 0.6, 54, 4, 1.4);
    c.fillStyle = '#e34b2a'; c.fillRect(x + 73, 36, 1, 4);
    // cargo panel: logo + "on the way to you"
    if (LOGO && LOGO.complete && LOGO.naturalWidth) {
      c.fillStyle = '#fff'; c.beginPath(); c.arc(x + 46, 41.5, 6.6, 0, 7); c.fill();
      c.save(); c.beginPath(); c.arc(x + 46, 41.5, 6.2, 0, 7); c.clip(); c.drawImage(LOGO, x + 39.8, 35.3, 12.4, 12.4); c.restore();
    }
    c.direction = 'rtl'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = '#1f5f2a'; c.font = '700 5.4px "Readex Pro","IBM Plex Sans Arabic",sans-serif'; c.fillText('جايينكم', x + 63, 38.6);
    c.fillStyle = '#FF7700'; c.font = '700 4.6px "Readex Pro","IBM Plex Sans Arabic",sans-serif'; c.fillText('بالطريق', x + 63, 44.6);
    // wheels with arches
    [x + 14, x + 59].forEach(function (wx) {
      c.fillStyle = '#16190F'; c.beginPath(); c.arc(wx, 62.5, 6.4, Math.PI, 0); c.fill();
      c.fillStyle = '#0a0f0c'; c.beginPath(); c.arc(wx, 63, 5.4, 0, 7); c.fill();
      c.fillStyle = '#b9c2bc'; c.beginPath(); c.arc(wx, 63, 3, 0, 7); c.fill();
      c.save(); c.translate(wx, 63); c.rotate(-t / 120); c.fillStyle = '#6d7871';
      for (var s = 0; s < 5; s++) { c.rotate(Math.PI * 2 / 5); c.fillRect(-0.35, 0.6, 0.7, 2.2); }
      c.restore();
      c.fillStyle = '#e8ece9'; c.beginPath(); c.arc(wx, 63, 0.8, 0, 7); c.fill();
    });
    c.restore();
  }

  // car drives right -> left across all screens, revealing the headline behind it (Kuwait skyline behind)
  // portrait screens: each screen is 90 x 160 units; the street scene sits at the bottom, sky above
  function drawCar(ctx, n, t, run, a, sw, hh) {
    sw = sw || SW; hh = hh || H;
    var total = sw * n, dy = hh - H, portrait = dy > 0;
    bg(ctx, total, a.bg, hh);
    ctx.save(); ctx.translate(0, dy);
    skyline(ctx, total, t, a.bg === 'orange');
    ctx.fillStyle = '#0b1f14'; ctx.fillRect(0, 66, total, 24);
    ctx.fillStyle = 'rgba(255,255,255,.33)';
    for (var x = 0; x < total; x += 24) { var o = (t / 40) % 24; ctx.fillRect(x + o, 77, 12, 1.4); }
    var p = Math.min(1, t / run), L = 74;
    var cx = total + 40 - (total + L + 80) * p;
    ctx.fillStyle = '#8ee0a6';
    for (var j = 1; j < 9; j++) { // leaves blowing behind the van
      ctx.globalAlpha = Math.max(0, 1 - j / 9);
      ctx.beginPath(); ctx.ellipse(cx + L - 4 + j * 14, 58 - Math.sin(j + t / 300) * 4, 3, 1.6, 0.6, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
    drawVan(ctx, cx, t);
    ctx.restore(); // back to the full screen (sky + street)
    var reveal = Math.min(1, Math.max(0, (total + 40 - cx) / total));
    var hy = portrait ? dy * 0.55 + 20 : 30, fs = Math.min(22, total / 13);
    ctx.save(); ctx.beginPath(); ctx.rect(cx + L, 0, total, hy + 32); ctx.clip();
    ctx.direction = 'rtl'; ctx.textAlign = 'center'; ctx.globalAlpha = ease(reveal);
    ctx.fillStyle = '#fff'; ctx.font = '700 ' + fs + 'px "Readex Pro",sans-serif'; ctx.fillText(a.h, total / 2, hy);
    ctx.font = '400 ' + Math.max(6, fs * 0.42) + 'px "IBM Plex Sans Arabic","Readex Pro",sans-serif'; ctx.fillStyle = '#cdebd6'; ctx.fillText(a.s, total / 2, hy + fs * 0.82);
    ctx.restore(); ctx.globalAlpha = 1;
  }

  // headline glides across all screens continuously (one screen width every 2.5 s)
  function drawTicker(ctx, n, t, run, a, sw, hh) {
    sw = sw || SW; hh = hh || H;
    var total = sw * n;
    bg(ctx, total, a.bg, hh);
    ctx.save(); ctx.translate(0, (hh - H) / 2);
    ctx.direction = 'rtl'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.font = '700 30px "Readex Pro",sans-serif';
    var txt = a.h + (a.s ? '   •   ' + a.s : '') + '   •   ';
    var w = Math.max(60, ctx.measureText(txt).width);
    var shift = (t / 2500) * sw;
    ctx.fillStyle = '#fff';
    for (var x = -w + (shift % w); x < total + w; x += w) ctx.fillText(txt, x, H / 2);
    ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(0, 74, total, 1);
    ctx.restore();
  }

  // draw screen pos (1 = left) of an animation at t ms since the slide began
  function drawAnim(ctx, cw, ch, pos, n, t, run, a) {
    var portrait = ch > cw * 1.05, sw = portrait ? 90 : SW, hh = portrait ? 160 : H, k = cw / sw;
    ctx.setTransform(k, 0, 0, ch / hh, -(pos - 1) * cw, 0);
    if (a.tpl === 'ticker') drawTicker(ctx, n, t, run, a, sw, hh); else drawCar(ctx, n, t, run, a, sw, hh);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  // keep a looping <video> on the shared clock (all screens start each loop together)
  function syncVideo(v, startMs, nowMs) {
    if (!v.duration || !isFinite(v.duration) || v.readyState < 2) return;
    var want = (((nowMs - startMs) / 1000) % v.duration + v.duration) % v.duration;
    var drift = v.currentTime - want;
    if (drift > v.duration / 2) drift -= v.duration; else if (drift < -v.duration / 2) drift += v.duration;
    if (Math.abs(drift) > 0.6) { v.currentTime = want; v.playbackRate = 1; }
    else if (Math.abs(drift) > 0.04) v.playbackRate = Math.max(0.92, Math.min(1.08, 1 - drift * 0.6));
    else v.playbackRate = 1;
    if (v.paused) { var pr = v.play(); if (pr && pr.catch) pr.catch(function () {}); }
  }

  root.LcScreens = { kw: kw, activeAt: activeAt, playlist: playlist, current: current, part: part, slideMs: slideMs,
    mediaUrl: mediaUrl, urlsFor: urlsFor, drawAnim: drawAnim, syncVideo: syncVideo, loadMenu: loadMenu };
})(typeof window !== 'undefined' ? window : this);
