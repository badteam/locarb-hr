// Stand-in for Tap and for Supabase Auth. "Tap" answers the list only when the call came through our relay.
import https from 'node:https'; import http from 'node:http'; import fs from 'node:fs';
const [,, crt, key, dir] = process.argv;
const HOUR = 3600e3, now = Date.now(), seen = [];
const mk = (id, h, phone, status = 'CAPTURED') => ({ id, amount: 20, currency: 'KWD', status, customer: { first_name: 'T', phone: { country_code: '965', number: phone } },
  transaction: { created: String(now - h * HOUR + 3 * HOUR) }, source: { payment_method: 'KNET' } });       // Tap stamps 3 hours ahead
const charges = [mk('chg_JUSTNOW', 0.2, '55550001')];
for (let i = 0; i < 130; i++) charges.push(mk('chg_N' + i, 2 + i * 2, i === 100 ? '55550001' : '6000' + String(1000 + i)));
const ctl = { mode: 'ok' };
https.createServer({ cert: fs.readFileSync(crt), key: fs.readFileSync(key) }, (q, s) => {
  let b = ''; q.on('data', d => b += d); q.on('end', () => {
    const direct = q.headers['x-mock-direct'] === '1';
    seen.push({ url: q.url, method: q.method, direct, headers: Object.keys(q.headers) });
    const send = (c, o) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); };
    if (q.url === '/v2/charges/list') {
      if (direct || ctl.mode === 'denied') return send(403, { errors: [{ code: '2108', description: 'Access denied' }] });
      if (ctl.mode === 'busy') return send(500, { errors: [{ code: '1', description: 'busy' }] });
      // 'partial': Tap approved one account only. 'both': a second account answers too, with one payment made 10 days ago.
      if (ctl.mode === 'partial' && !/897543$/.test(q.headers.authorization)) return send(403, { errors: [{ code: '2108', description: 'Access denied' }] });
      if (ctl.mode === 'both' && /68020530$/.test(q.headers.authorization)) {
        const r = JSON.parse(b), l = [mk('chg_SECOND', 240, '55550001')].filter(c => +c.transaction.created >= r.period.date.from && +c.transaction.created <= r.period.date.to);
        return l.length ? send(200, { has_more: false, charges: l }) : send(400, { errors: [{ code: '1249', description: 'Charges not found' }] });
      }
      if (!/897543$/.test(q.headers.authorization)) return send(400, { errors: [{ code: '1249', description: 'Charges not found' }] });
      const r = JSON.parse(b), at = c => Number(c.transaction.created);
      let l = charges.filter(c => at(c) >= r.period.date.from && at(c) <= r.period.date.to);
      if (r.starting_after) l = l.slice(l.findIndex(c => c.id === r.starting_after) + 1);
      return send(200, { has_more: l.length > r.limit, charges: l.slice(0, r.limit) });
    }
    const one = charges.find(c => q.url === '/v2/charges/' + c.id);
    return one && /897543$/.test(q.headers.authorization) ? send(200, one) : send(404, { errors: [{ code: '1143' }] });
  });
}).listen(19443, '127.0.0.1');
http.createServer((q, s) => {
  if (q.url.startsWith('/mode/')) { ctl.mode = q.url.slice(6); return s.end('ok'); }
  if (q.url === '/seen') { s.end(JSON.stringify(seen)); seen.length = 0; return; }
  if (q.url.startsWith('/auth/v1/user')) {
    const ok = q.headers.authorization === 'Bearer staff'; s.writeHead(ok ? 200 : 401, { 'content-type': 'application/json' });
    return s.end(JSON.stringify(ok ? { id: '11111111-1111-1111-1111-111111111111', aud: 'authenticated', email: 'x@x' } : { msg: 'bad' }));
  }
  s.writeHead(404); s.end();
}).listen(19080, '127.0.0.1', () => fs.writeFileSync(dir + '/mock.up', '1'));
