/* LoCarb vacuum shop: ad tracking (Meta Pixel + Snap Pixel + TikTok Pixel + order source). Loaded by /vacuum/ and /vacuum/pay/ with one line. Remove that line and the shop is exactly as before. */
(function () {
  if (window.__lcTrack) return; window.__lcTrack = true;
  var META_ID = '1920208442292637';
  var SNAP_ID = '6e2a1c09-4e0a-4374-83b3-a015e3c48e10';
  var TT_ID = 'DC7BJR3C77UDGJAO3J5G';
  var SB = 'https://kuvccaqlyyskuvwoykbs.supabase.co', KEY = 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_';
  var SRC = {};
  try {
    var q = new URLSearchParams(location.search), now = Date.now();
    var old = JSON.parse(localStorage.getItem('lc-src') || 'null');
    if (q.get('utm_source') || q.get('fbclid') || q.get('ScCid') || q.get('ttclid')) {
      SRC = { utm_source: q.get('utm_source'), utm_medium: q.get('utm_medium'), utm_campaign: q.get('utm_campaign'), utm_content: q.get('utm_content'), fbclid: q.get('fbclid'), sccid: q.get('ScCid'), ttclid: q.get('ttclid'), referrer: document.referrer, landing: location.pathname, first_seen: new Date().toISOString(), t: now };
      if (!SRC.utm_source && SRC.fbclid) SRC.utm_source = 'meta';
      if (!SRC.utm_source && SRC.sccid) SRC.utm_source = 'snapchat';
      if (!SRC.utm_source && SRC.ttclid) SRC.utm_source = 'tiktok';
      localStorage.setItem('lc-src', JSON.stringify(SRC));
    } else if (old && now - old.t < 7 * 864e5) SRC = old;
    else if (document.referrer && !/locarbkw\.com/.test(document.referrer)) { SRC = { referrer: document.referrer, landing: location.pathname, first_seen: new Date().toISOString(), t: now }; localStorage.setItem('lc-src', JSON.stringify(SRC)); }
  } catch (e) {}
  if (META_ID) {
    !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
    fbq('init', META_ID); fbq('track', 'PageView');
  }
  if (SNAP_ID) {
    (function(e,t,n){if(e.snaptr)return;var a=e.snaptr=function(){a.handleRequest?a.handleRequest.apply(a,arguments):a.queue.push(arguments)};a.queue=[];var s='script',r=t.createElement(s);r.async=!0;r.src=n;var u=t.getElementsByTagName(s)[0];u.parentNode.insertBefore(r,u)})(window,document,'https://sc-static.net/scevent.min.js');
    snaptr('init', SNAP_ID); snaptr('track', 'PAGE_VIEW');
  }
  if (TT_ID) {
    !function (w, d, t) { w.TiktokAnalyticsObject = t; var ttq = w[t] = w[t] || []; ttq.methods = ['page','track','identify','instances','debug','on','off','once','ready','alias','group','enableCookie','disableCookie','holdConsent','revokeConsent','grantConsent']; ttq.setAndDefer = function (t, e) { t[e] = function () { t.push([e].concat(Array.prototype.slice.call(arguments, 0))) } }; for (var i = 0; i < ttq.methods.length; i++) ttq.setAndDefer(ttq, ttq.methods[i]); ttq.instance = function (t) { for (var e = ttq._i[t] || [], n = 0; n < ttq.methods.length; n++) ttq.setAndDefer(e, ttq.methods[n]); return e }; ttq.load = function (e, n) { var r = 'https://analytics.tiktok.com/i18n/pixel/events.js'; ttq._i = ttq._i || {}; ttq._i[e] = []; ttq._i[e]._u = r; ttq._t = ttq._t || {}; ttq._t[e] = +new Date; ttq._o = ttq._o || {}; ttq._o[e] = n || {}; var o = d.createElement('script'); o.type = 'text/javascript'; o.async = !0; o.src = r + '?sdkid=' + e + '&lib=' + t; var a = d.getElementsByTagName('script')[0]; a.parentNode.insertBefore(o, a) }; ttq.load(TT_ID); ttq.page(); }(window, document, 'ttq');
  }
  var TTMAP = { AddToCart: 'AddToCart', InitiateCheckout: 'InitiateCheckout', Purchase: 'CompletePayment' };
  function ev(meta, snap, data) {
    try { if (window.ttq && TT_ID && TTMAP[meta]) ttq.track(TTMAP[meta], data ? { value: data.value, currency: data.currency, content_type: 'product', order_id: data.order_id } : {}, data && data.order_id ? { event_id: 'lc-' + data.order_id } : undefined); } catch (e) {}
    try { if (window.fbq && meta) fbq('track', meta, data || {}); } catch (e) {}
    try { if (window.snaptr && snap) snaptr('track', snap, data ? { price: data.value, currency: data.currency, transaction_id: data.order_id, number_items: data.num_items } : {}); } catch (e) {}
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button'); if (!b) return;
    if (b.dataset && b.dataset.inc) ev('AddToCart', 'ADD_CART');
    else if (b.id === 'next') ev('InitiateCheckout', 'START_CHECKOUT');
  }, true);
  var sent = {};
  function purchase(no, total, n) {
    if (!no || sent[no]) return; sent[no] = 1;
    try { if (sessionStorage.getItem('lc-buy-' + no)) return; sessionStorage.setItem('lc-buy-' + no, '1'); } catch (e) {}
    ev('Purchase', 'PURCHASE', { value: Number(total) || 0, currency: 'KWD', order_id: String(no), num_items: n || undefined });
  }
  function tag(no, token) {
    if (!no || !token || !(SRC.utm_source || SRC.fbclid || SRC.sccid || SRC.ttclid || SRC.referrer)) return;
    var s = Object.assign({}, SRC); delete s.t;
    fetch(SB + '/rest/v1/rpc/vacuum_tag_order', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_no: String(no), p_token: token, p_src: s }) }).catch(function () {});
  }
  var of = window.fetch;
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var p = of.apply(this, arguments);
    if (/\/functions\/v1\/vacuum-(order|tap)/.test(url)) {
      p.then(function (r) { return r.clone().json(); }).then(function (d) {
        if (!d || d.error) return;
        if (/vacuum-order/.test(url) && d.no) { tag(d.no, d.token); if (d.pay !== 'tap') purchase(d.no, d.total, d.count); }
        else if (/vacuum-tap/.test(url) && (d.paid === true || d.status === 'paid' || d.pay_status === 'paid')) { purchase(d.no, d.total || d.amount, null); }
      }).catch(function () {});
    }
    return p;
  };
})();
