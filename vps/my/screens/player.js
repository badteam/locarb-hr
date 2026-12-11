/* LoCarb screens: draws one screen into a box. Used by the TV page (full screen) and by the phone preview (small).
   opts: { base, pos, n(), now(), feed(), src(url) -> url to load, onError(msg) } */
(function (root) {
  var E = root.LcScreens;

  function Player(box, opts) {
    this.box = box; this.o = opts;
    this.layers = [mk(box), mk(box)]; this.on = 0; this.key = null; this.cur = null;
    this.fallback = box.querySelector('.idle');
  }
  function mk(box) { var d = document.createElement('div'); d.className = 'lyr'; box.appendChild(d); return d; }
  function clear(l) {
    var v = l.querySelector('video');
    if (v) { try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) {} }
    l.innerHTML = ''; l._anim = null; l._video = null; l._menu = null;
  }

  Player.prototype.tick = function () {
    var o = this.o, f = o.feed(), ms = o.now();
    var c = f && E.current(f, ms);
    if (!c) { if (this.key !== 'idle') this.show(null, 'idle'); return; }
    var p = E.part(f, c.slide, o.pos());
    var key = (this.box.clientHeight > this.box.clientWidth * 1.05 ? 'P' : 'L') + c.slide.id + '|' + JSON.stringify(c.slide.content) + '|' + (p ? (p.path || p.tpl || ('menu' + p.v)) + (p.fit || '') : '-');
    if (key !== this.key) this.show(p, key, c);
    var l = this.layers[this.on];
    this.cur = c;
    if (l._anim) {
      var cv = l._anim, d = Math.min(window.devicePixelRatio || 1, 2); // offset size: still right when the box is rotated for portrait
      var w = Math.max(2, Math.round(cv.offsetWidth * d)), h = Math.max(2, Math.round(cv.offsetHeight * d));
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      E.drawAnim(cv.getContext('2d'), w, h, o.pos(), o.n(), ms - c.start, c.end - c.start, l._a);
    }
    if (l._video) E.syncVideo(l._video, c.start, ms);
    if (l._menu) { var bw = this.box.clientWidth || 1600, bh = this.box.clientHeight || 900, fs = (bh > bw * 1.05 ? bw * 1.6 : Math.min(bw, bh * 16 / 9)) / 100; if (l._fs !== fs) { l._fs = fs; l._menu.style.fontSize = fs + 'px'; } }
  };

  /* ---------- menu board: dishes with photo, name, 100 g price and calories ---------- */
  var CSS = '.lc-mb{position:absolute;inset:0;direction:rtl;font-family:"Readex Pro","IBM Plex Sans Arabic",Tahoma,sans-serif;color:#fff;' +
    'background:radial-gradient(circle at 85% 0%,#1f6b3d,#0f2017 70%);display:flex;flex-direction:column;padding:2.6em 3em 2.4em;box-sizing:border-box;overflow:hidden}' +
    '.lc-mb h2{margin:0;font-size:4.6em;font-weight:700;line-height:1.05;display:flex;align-items:center;gap:.35em}' +
    '.lc-mb h2:before{content:"";width:.28em;height:.95em;background:#FF7700;border-radius:.2em;display:inline-block}' +
    '.lc-mb .sub{color:#9fd6b0;font-size:1.9em;margin:.35em 0 0}' +
    '.lc-mb .gr{flex:1;display:grid;gap:1.6em;margin-top:2em;min-height:0}' +
    '.lc-mb .cd{background:#fff;color:#16190F;border-radius:1.4em;overflow:hidden;display:flex;flex-direction:column;min-height:0;box-shadow:0 .5em 1.4em rgba(0,0,0,.35)}' +
    '.lc-mb .ph{flex:1;min-height:0;background:#e9ede1 center/cover no-repeat}' +
    '.lc-mb .tx{padding:.9em 1.1em 1em;display:grid;gap:.25em}' +
    '.lc-mb .nm{font-weight:700;font-size:1.9em;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.lc-mb .ne{font-size:1.15em;color:#5C6352;direction:ltr;text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.lc-mb .ft{display:flex;justify-content:space-between;align-items:center;gap:.6em;margin-top:.35em}' +
    '.lc-mb .pr{background:#FF7700;color:#fff;font-weight:700;border-radius:.6em;padding:.15em .6em;font-size:1.8em;white-space:nowrap}' +
    '.lc-mb .pr small{font-size:.55em;font-weight:600;margin-inline-start:.25em}' +
    '.lc-mb .kc{color:#2f8f4e;font-weight:700;font-size:1.35em;white-space:nowrap}' +
    '.lc-mb .g{font-size:1.05em;color:#5C6352;font-weight:600}' +
    '.lc-mb .lg{position:absolute;top:2.2em;left:2.6em;width:6.5em;height:6.5em;border-radius:50%;background:#fff center/80% no-repeat}';
  function css() { if (document.getElementById('lc-mb-css')) return; var s = document.createElement('style'); s.id = 'lc-mb-css'; s.textContent = CSS; document.head.appendChild(s); }
  function escH(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function cols(n, tall) {
    if (tall) return n <= 3 ? [1, Math.max(1, n)] : n <= 6 ? [2, 3] : n <= 8 ? [2, 4] : [3, 4];
    return n <= 1 ? [1, 1] : n <= 2 ? [2, 1] : n <= 4 ? [2, 2] : n <= 6 ? [3, 2] : n <= 9 ? [3, 3] : [4, 3];
  }
  function menuBoard(p, logo, tall) {
    css();
    var d = document.createElement('div'); d.className = 'lc-mb';
    var its = p.items.slice(0, 12), g = cols(its.length, tall);
    d.innerHTML = '<div class="lg" style="background-image:url(\'' + logo + '\')"></div>' +
      '<h2>' + escH(p.title || 'المنيو') + '</h2>' + (p.sub ? '<p class="sub">' + escH(p.sub) + '</p>' : '') +
      '<div class="gr" style="grid-template-columns:repeat(' + g[0] + ',1fr);grid-template-rows:repeat(' + g[1] + ',1fr)">' +
      its.map(function (x) {
        return '<div class="cd"><div class="ph"' + (x.i ? ' style="background-image:url(\'' + escH(x.i) + '\')"' : '') + '></div><div class="tx">' +
          '<div class="nm">' + escH(x.n) + '</div><div class="ne">' + escH(x.ne) + '</div><div class="ft">' +
          (x.p ? '<span class="pr">' + Number(x.p).toFixed(3) + '<small>د.ك</small></span>' : '<span></span>') +
          (x.k ? '<span class="kc">' + x.k + ' سعرة' + (x.g ? ' <span class="g">· ١٠٠ جم</span>' : '') + '</span>' : '') + '</div></div></div>';
      }).join('') + '</div>';
    return d;
  }

  Player.prototype.show = function (p, key, c) {
    var self = this, nxt = 1 - this.on, l = this.layers[nxt], old = this.layers[this.on];
    this.key = key; clear(l);
    if (this.fallback) this.fallback.hidden = !!p;
    var swap = function () {
      if (self.key !== key) return;
      l.classList.add('on'); old.classList.remove('on'); self.on = nxt;
      setTimeout(function () { if (self.layers[self.on] !== old) clear(old); }, 700);
    };
    var retry = function () { setTimeout(function () { if (self.key === key) self.key = null; }, 4000); }; // try again (e.g. saved copy now ready)
    if (!p) { swap(); return; }
    if (p.t === 'menu') {
      var mb = menuBoard(p, this.o.src('https://locarbkw.com/images/lor.png'), this.box.clientHeight > this.box.clientWidth * 1.05);
      l.appendChild(mb); l._menu = mb; l._fs = 0; swap();
    } else if (p.t === 'anim') {
      var cv = document.createElement('canvas'); l.appendChild(cv); l._anim = cv; l._a = p; swap();
    } else if (p.t === 'image') {
      var url = this.o.src(E.mediaUrl(this.o.base, p.path));
      if (p.fit === 'contain') { // whole picture visible; a blurred copy fills the empty edges
        var bgi = new Image(); bgi.alt = ''; bgi.src = url;
        bgi.style.cssText = 'object-fit:cover;filter:blur(28px) brightness(.55);transform:scale(1.12)';
        l.appendChild(bgi);
      }
      var im = new Image(); im.alt = '';
      if (p.fit === 'contain') im.style.objectFit = 'contain';
      im.onload = swap;
      im.onerror = function () { self.o.onError && self.o.onError('img ' + p.path); if (self.fallback) self.fallback.hidden = false; swap(); retry(); };
      im.src = url;
      l.appendChild(im);
    } else {
      var v = document.createElement('video');
      v.muted = true; v.loop = true; v.autoplay = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('muted', '');
      v.preload = 'auto';
      if (p.fit === 'contain') { v.style.objectFit = 'contain'; l.style.background = '#0f2017'; } else l.style.background = '';
      var done = false, go = function () { if (done) return; done = true; if (c) E.syncVideo(v, c.start, self.o.now()); swap(); };
      v.addEventListener('canplay', go);
      v.addEventListener('error', function () { self.o.onError && self.o.onError('video ' + p.path); if (self.fallback) self.fallback.hidden = false; go(); retry(); });
      setTimeout(go, 2500);
      v.src = this.o.src(E.mediaUrl(this.o.base, p.path));
      l.appendChild(v); l._video = v;
    }
  };

  root.LcPlayer = Player;
})(window);
