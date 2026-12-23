-- psql -v ON_ERROR_STOP=1 : fixture → migration → this. Every line prints ok or stops the run.
set client_min_messages = notice;
create function pg_temp.ok(l text, a anyelement, b anyelement) returns void language plpgsql as $$ begin
  if a is distinct from b then raise exception 'FAIL % : got %, want %', l, a, b; end if; raise notice 'ok  %', l; end $$;
create function pg_temp.cust(n text, ph text, wallet boolean default true) returns uuid language plpgsql as $$ declare i uuid; begin
  insert into customers(name, phone) values (n, ph) returning id into i; if wallet then insert into private.bezat_pass_regs values ('d' || ph, i, 't'); end if; return i; end $$;
create function pg_temp.led(c uuid, d int, reason text, cat text, src text, ref text, at timestamptz) returns void language sql as $$
  insert into bezat_ledger(customer_id, delta_points, reason, cat, source, ref, created_at) values (c, d, reason, cat, src, ref, at) $$;
create function pg_temp.ord(ph text, n text, st text, at timestamptz) returns void language sql as $$ insert into vacuum_orders(no, phone, status, pay_status, created_at) values (n, ph, st, 'paid', at) $$;
-- one simulated day: 3:30 am expiry, noon notice
create function pg_temp.days(a date, b date) returns void language plpgsql as $$ declare d date := a; begin
  while d <= b loop
    perform private.bezat_expire_at((d + time '03:30') at time zone 'Asia/Kuwait');
    perform private.bezat_expiry_notice_run((d + time '12:00') at time zone 'Asia/Kuwait');
    d := d + 1;
  end loop; end $$;
create function pg_temp.s(c uuid) returns text language sql as $$ select open_pts || '/' || dated_pts from private.bezat_split(c) $$;

do $t$
declare t0 timestamptz := '2027-01-01 12:00+03'; a uuid; b uuid; c uuid; d uuid; e uuid; f uuid; g uuid; h uuid; i uuid; j uuid; k uuid; l uuid; m uuid; o uuid; p uuid; n int; x record; msg text;
begin
  -- ---- split
  a := pg_temp.cust('كابتن', '50000001'); perform pg_temp.led(a, 1500, 'earn', 'earn', 'referral', 'RV1', t0);
  b := pg_temp.cust('صاحب مخلوط', '50000002'); perform pg_temp.ord('50000002', 'V2', 'done', t0); perform pg_temp.led(b, 1000, 'gift', 'gift', 'referral_friend', 'RFV2', t0);
    perform pg_temp.led(b, 400, 'earn', 'earn', 'vacuum', 'V2', t0); perform pg_temp.led(b, 200, 'gift', 'gift', 'vacuum', 'V2', t0);
  perform pg_temp.ok('captain: all open', pg_temp.s(a), '1500/0'); perform pg_temp.ok('friend: 1000 open, 600 dated', pg_temp.s(b), '1000/600');
  c := pg_temp.cust('طلب يوم 29', '50000003'); perform pg_temp.ord('50000003', 'V3', 'done', t0); perform pg_temp.led(c, 900, 'earn', 'earn', 'vacuum', 'V3', t0);
  d := pg_temp.cust('ما طلب', '50000004'); perform pg_temp.ord('50000004', 'V4', 'done', t0); perform pg_temp.led(d, 700, 'earn', 'earn', 'vacuum', 'V4', t0);
  e := pg_temp.cust('استخدم جزء', '50000005'); perform pg_temp.ord('50000005', 'V5', 'done', t0); perform pg_temp.led(e, 1000, 'earn', 'earn', 'referral', 'RV5', t0); perform pg_temp.led(e, 800, 'earn', 'earn', 'vacuum', 'V5', t0);
    perform pg_temp.led(e, -1100, 'redeem', 'redeem', 'vacuum', 'V6', t0 + interval '1 hour'); perform pg_temp.ord('50000005', 'V6', 'done', t0 + interval '1 hour');
  perform pg_temp.ok('used 1100: dated 800 first, then 300 open', pg_temp.s(e), '700/0');
  perform pg_temp.led(e, 1100, 'refund', 'redeem', 'vacuum', 'V6', t0 + interval '2 hour');
  perform pg_temp.ok('order cancelled: both parts come back exactly', pg_temp.s(e), '1000/800');
  f := pg_temp.cust('استرجاع إحالة', '50000006'); perform pg_temp.led(f, 1000, 'earn', 'earn', 'referral', 'RV7', t0); perform pg_temp.led(f, 500, 'earn', 'earn', 'vacuum', 'V7', t0); perform pg_temp.led(f, -1000, 'refund', 'earn', 'referral', 'RV7', t0);
  perform pg_temp.ok('friend cancelled: only the open part goes', pg_temp.s(f), '0/500');
  g := pg_temp.cust('استرجاع جزئي', '50000007'); perform pg_temp.led(g, 300, 'earn', 'earn', 'referral', 'RV8', t0); perform pg_temp.led(g, 500, 'earn', 'earn', 'subscription', 'S8', t0); perform pg_temp.led(g, -600, 'redeem', 'redeem', 'subscription', 'S9', t0); perform pg_temp.led(g, 200, 'refund', 'redeem', 'subscription', 'S9', t0);
  perform pg_temp.ok('part refund: open first', pg_temp.s(g), '300/100');
  perform pg_temp.ok('split always adds up to the balance', (select bool_and((s.open_pts + s.dated_pts) = private.bezat_balance(cu.id)) from customers cu, private.bezat_split(cu.id) s), true);

  -- ---- paused: nothing happens
  update bezat_notify_rules set on_ = true, auto = true where kind = 'expiry_15';
  perform pg_temp.days('2027-01-01', '2027-04-30');
  perform pg_temp.ok('no start date: nothing expires, no notice', (select count(*) from bezat_ledger where reason = 'expire') + (select count(*) from bezat_notify_queue), 0::bigint);

  -- ---- running from 1 Jan
  update bezat_config set expire_grace_from = t0;
  h := pg_temp.cust('مشترك', '50000008'); perform pg_temp.ord('50000008', 'V9', 'done', t0); perform pg_temp.led(h, 650, 'earn', 'earn', 'vacuum', 'V9', t0);
    insert into customer_links values (h, 'app', '1', '{"last_sub_status":"active","last_sub_end":"2027-02-20"}');
  i := pg_temp.cust('طلبه بالطريق', '50000009'); perform pg_temp.led(i, 650, 'earn', 'earn', 'vacuum', 'V10', t0); perform pg_temp.ord('50000009', 'V11', 'prep', t0 + interval '10 days');
  j := pg_temp.cust('بدون كرت', '50000010', false); perform pg_temp.led(j, 650, 'earn', 'earn', 'vacuum', 'V12', t0);
  k := pg_temp.cust('تحت المراجعة', '50000011'); perform pg_temp.led(k, 650, 'earn', 'earn', 'vacuum', 'V13', t0); update customers set bezat_hold = true where id = k;
  l := pg_temp.cust('طلب ملغي', '50000012'); perform pg_temp.led(l, 650, 'earn', 'earn', 'vacuum', 'V14', t0); perform pg_temp.ord('50000012', 'V15', 'cancel', t0 + interval '20 days');
  m := pg_temp.cust('كابتن له طلب', '50000013'); perform pg_temp.led(m, 650, 'earn', 'earn', 'vacuum', 'V16', t0); perform pg_temp.led(m, 900, 'earn', 'earn', 'referral', 'RV17', t0 + interval '20 days');

  perform pg_temp.days('2027-01-01', '2027-01-15');
  perform pg_temp.ok('no notice in the first two weeks', (select count(*) from bezat_notify_queue), 0::bigint);
  perform pg_temp.days('2027-01-16', '2027-01-29');
  select q.message, n2.* into x from private.bezat_expiry_notices n2 join bezat_notify_queue q on q.id = n2.queue_id where n2.customer_id = b;
  raise notice 'TEXT  %', x.message;
  perform pg_temp.ok('notice mid-month', (x.sent_at at time zone 'Asia/Kuwait')::date, date '2027-01-17');
  perform pg_temp.ok('notice shows the dated part only', x.points, 600);
  perform pg_temp.ok('notice says the referral part stays', x.message like '%بيزات الإحالة (1,000) باقية بدون مدة.%', true);
  perform pg_temp.ok('last day in the text = 1 Feb', x.message like '%1 فبراير%', true);
  perform pg_temp.ok('one notice only', (select count(*) from bezat_notify_queue where customer_id = b), 1::bigint);
  perform pg_temp.ok('captain with only referral: no notice', (select count(*) from bezat_notify_queue where customer_id = a), 0::bigint);
  perform pg_temp.ok('friend order does not renew the captain''s own points', (select count(*) from bezat_notify_queue where customer_id = m), 1::bigint);
  -- day 29: c orders
  perform pg_temp.ord('50000003', 'V20', 'done', '2027-01-30 13:00+03'); perform pg_temp.led(c, 100, 'earn', 'earn', 'vacuum', 'V20', '2027-01-30 18:00+03');
  perform pg_temp.days('2027-01-30', '2027-02-01');
  perform pg_temp.ok('nothing goes on the last day itself', (select count(*) from bezat_ledger where reason = 'expire'), 0::bigint);
  perform pg_temp.days('2027-02-02', '2027-02-14');
  perform pg_temp.ok('no order for a month: dated part gone', pg_temp.s(d), '0/0');
  perform pg_temp.ok('mixed: 600 gone, referral 1000 stays', pg_temp.s(b), '1000/0');
  perform pg_temp.ok('referral only: untouched', pg_temp.s(a), '1500/0');
  perform pg_temp.ok('captain with an order: own part gone, referral stays', pg_temp.s(m), '900/0');
  perform pg_temp.ok('used and refunded: dated gone, referral stays', pg_temp.s(e), '1000/0');
  perform pg_temp.ok('order on day 29 renews the whole balance', pg_temp.s(c), '0/1000');
  perform pg_temp.ok('subscriber: still active', pg_temp.s(h), '0/650');
  perform pg_temp.ok('order on its way: waits', pg_temp.s(i), '0/650');
  perform pg_temp.ok('no way to tell the customer: nothing goes', pg_temp.s(j), '0/650');
  perform pg_temp.ok('under review: waits', pg_temp.s(k), '0/650');
  perform pg_temp.ok('a cancelled order does not renew', pg_temp.s(l), '0/0');
  perform pg_temp.ok('running twice the same night takes nothing more', private.bezat_expire_at('2027-02-14 03:30+03'), 0);
  perform pg_temp.days('2027-02-15', '2027-03-04');
  perform pg_temp.ok('day-29 customer: second notice, then gone a month after the new order', pg_temp.s(c), '0/0');
  perform pg_temp.ok('second notice was sent', (select count(*) from private.bezat_expiry_notices where customer_id = c and status = 'sent'), 2::bigint);
  perform pg_temp.ok('subscriber: month starts from the last day of the plan', pg_temp.s(h), '0/650');
  perform pg_temp.days('2027-03-05', '2027-03-23');
  perform pg_temp.ok('subscriber: gone a month after the plan ended', pg_temp.s(h), '0/0');
  perform pg_temp.ok('referral still there after 80 days', pg_temp.s(a) || ' ' || pg_temp.s(b), '1500/0 1000/0');
  perform pg_temp.days('2027-03-24', '2028-01-05');
  perform pg_temp.ok('referral still there after a year', pg_temp.s(a) || ' ' || pg_temp.s(b), '1500/0 1000/0');

  -- ---- late notice pushes the date
  o := pg_temp.cust('تنبيه متأخر', '50000014', false); perform pg_temp.led(o, 500, 'earn', 'earn', 'vacuum', 'V30', '2028-02-01 12:00+03');
  perform pg_temp.days('2028-02-01', '2028-02-27'); insert into private.bezat_pass_regs values ('dx', o, 't');
  perform pg_temp.days('2028-02-28', '2028-03-14');
  perform pg_temp.ok('told on day 27: still there 15 days later', pg_temp.s(o), '0/500');
  perform pg_temp.days('2028-03-15', '2028-03-15');
  perform pg_temp.ok('then goes', pg_temp.s(o), '0/0');

  -- ---- WhatsApp: counts only when it was accepted
  update bezat_notify_rules set params = '{"whatsapp": true}' where kind = 'expiry_15';
  delete from private.bezat_expiry_notices where customer_id = j; 
  p := pg_temp.cust('واتساب', '50000015', false); perform pg_temp.led(p, 1200, 'earn', 'earn', 'vacuum', 'V31', '2028-04-01 12:00+03');
  perform private.bezat_expiry_notice_run('2028-04-20 12:00+03');
  perform pg_temp.ok('whatsapp line made, not counted as told yet', (select status from private.bezat_expiry_notices where customer_id = p), 'wa_wait');
  perform private.bezat_expiry_wa_send(40);
  insert into net._http_response select id, 200, '{"ok": false, "error": "template_pending"}' from net.sent where body->'p_payload'->>'number' = '96550000015';
  perform private.bezat_expiry_wa_check('2028-04-20 12:10+03');
  perform pg_temp.ok('Meta said no: not told', (select status from private.bezat_expiry_notices where customer_id = p), 'failed');
  perform private.bezat_expire_at('2028-08-01 03:30+03');
  perform pg_temp.ok('so nothing goes', pg_temp.s(p), '0/1200');
  perform private.bezat_expiry_notice_run('2028-08-01 12:00+03'); perform private.bezat_expiry_wa_send(40);
  insert into net._http_response select s.id, 200, '{"ok": true}' from net.sent s where s.body->'p_payload'->>'number' = '96550000015' and not exists (select 1 from net._http_response z where z.id = s.id);
  perform private.bezat_expiry_wa_check('2028-08-01 12:10+03');
  perform pg_temp.ok('second try accepted: told', (select count(*) from private.bezat_expiry_notices where customer_id = p and status = 'sent'), 1::bigint);
  perform private.bezat_expire_at('2028-08-16 03:30+03'); perform pg_temp.ok('day 15: still there', pg_temp.s(p), '0/1200');
  perform private.bezat_expire_at('2028-08-17 03:30+03'); perform pg_temp.ok('after 15 days: gone', pg_temp.s(p), '0/0');

  -- ---- owner approval instead of automatic, and an order arriving in between
  update bezat_notify_rules set auto = false, params = '{"whatsapp": false}' where kind = 'expiry_15';
  perform pg_temp.led(a, 800, 'earn', 'earn', 'vacuum', 'V40', now() - interval '20 days');
  update bezat_config set expire_grace_from = now() - interval '60 days';
  perform private.bezat_expiry_notice_run(((now() at time zone 'Asia/Kuwait')::date + time '12:00') at time zone 'Asia/Kuwait');
  perform pg_temp.ok('by approval: waits for the owner', (select status from bezat_notify_queue where customer_id = a), 'pending');
  perform pg_temp.ord('50000001', 'V41', 'done', now());
  perform private.bezat_notify_send((select id from bezat_notify_queue where customer_id = a));
  perform pg_temp.ok('he ordered before the send: no message goes', (select status from bezat_notify_queue where customer_id = a), 'skipped');

  -- ---- texts
  perform pg_temp.ok('bot knows referral has no date', private.vacuum_offer_info()::text like '%بيزات الإحالة (لصاحب الكود ولصاحبه) مفتوحة بدون مدة%', true);
  perform pg_temp.ok('card data carries the split', (public.bezat_pass_data('50000002')->'expiry'->>'open'), '1000');
end $t$;
