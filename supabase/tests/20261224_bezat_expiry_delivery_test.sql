-- fixture (20261223) → migration 20261223 → pending 20261224 → this. Made-up customers. Every line prints ok or stops the run.
set client_min_messages = notice;
create function pg_temp.ok(l text, a anyelement, b anyelement) returns void language plpgsql as $$ begin
  if a is distinct from b then raise exception 'FAIL % : got %, want %', l, a, b; end if; raise notice 'ok  %', l; end $$;
create function pg_temp.cust(n text, ph text, at timestamptz default '2026-12-20 12:00+03') returns uuid language plpgsql as $$ declare i uuid; begin
  insert into customers(name, phone) values (n, ph) returning id into i;
  insert into bezat_ledger(customer_id, delta_points, reason, cat, source, ref, created_at) values (i, 700, 'earn', 'earn', 'vacuum', 'V' || ph, at); return i; end $$;
create function pg_temp.st(c uuid) returns text language sql as $$ select string_agg(status || coalesce(':' || err, ''), ',' order by id) from private.bezat_expiry_notices where customer_id = c $$;
create function pg_temp.bal(c uuid) returns int language sql as $$ select private.bezat_balance(c) $$;
-- answer every open request of one customer (send: p_payload, status: p_mid)
create function pg_temp.answer_send(ph text, ans text) returns void language sql as $$
  insert into net._http_response select s.id, 200, ans from net.sent s where s.body->'p_payload'->>'number' = '965' || ph and not exists (select 1 from net._http_response z where z.id = s.id) $$;
create function pg_temp.answer_status(m text, ans text) returns void language sql as $$
  insert into net._http_response select s.id, 200, ans from net.sent s where s.body->>'p_mid' = m and not exists (select 1 from net._http_response z where z.id = s.id) $$;
create function pg_temp.accept(ph text) returns void language sql as $$ select pg_temp.answer_send(ph, '{"ok": true, "chat": "77", "mid": "wamid.' || ph || '"}') $$;

update bezat_config set expire_grace_from = '2027-01-01 00:00+03';
update bezat_notify_rules set on_ = true, auto = true, params = '{"whatsapp": true}' where kind = 'expiry_15';

do $t$
declare a uuid; b uuid; c uuid; d uuid; e uuid; f uuid; g uuid; n int; t0 timestamptz := '2027-01-17 10:41+03';
begin
  a := pg_temp.cust('وصل', '50000001'); b := pg_temp.cust('فشل', '50000002'); c := pg_temp.cust('طلب بعد الإرسال', '50000003');
  d := pg_temp.cust('تلفونه مقفول', '50000004'); e := pg_temp.cust('ربط رفضت مرتين', '50000005'); f := pg_temp.cust('طلب قبل الإرسال', '50000006');
  perform pg_temp.ok('16 Jan 20:41: too early', private.bezat_expiry_notice_run('2027-01-16 20:41+03'), 0);
  perform pg_temp.ok('17 Jan 09:41: not before 10', private.bezat_expiry_notice_run('2027-01-17 09:41+03'), 0);
  perform pg_temp.ok('17 Jan 10:41: all six', private.bezat_expiry_notice_run(t0), 6);
  perform pg_temp.ok('the message says 1 Feb', (select vars->>2 from bezat_wa_outbox where phone = '50000001'), private.bezat_day_ar('2027-02-01'));
  -- f orders between the queue and the send
  insert into bezat_ledger(customer_id, delta_points, reason, cat, source, ref, created_at) values (f, 100, 'earn', 'earn', 'vacuum', 'VF', t0 + interval '1 minute');
  perform pg_temp.ok('five handed over', private.bezat_expiry_wa_send(40), 5);
  perform pg_temp.ok('ordered before the send: no message', pg_temp.st(f), 'skipped:changed');
  perform pg_temp.accept('50000001'); perform pg_temp.accept('50000002'); perform pg_temp.accept('50000003'); perform pg_temp.accept('50000004');
  perform pg_temp.answer_send('50000005', '{"ok": false, "error": "template_pending"}');
  perform private.bezat_expiry_wa_check(t0 + interval '1 hour');
  perform pg_temp.ok('accepted by Rabt is NOT told', pg_temp.st(a), 'wa_wait');
  perform pg_temp.ok('no sent time yet', (select sent_at from private.bezat_expiry_notices where customer_id = a), null::timestamptz);
  perform pg_temp.ok('refused: back in line, same reference', (select status || '/' || order_no = 'queued/EX-' || (select id from private.bezat_expiry_notices where customer_id = e) from bezat_wa_outbox where phone = '50000005'), true);
  -- status round 1
  perform pg_temp.ok('asks about the four', private.bezat_expiry_wa_status(t0 + interval '1 hour')->>'asked', '4');
  perform pg_temp.answer_status('wamid.50000001', '{"ok": true, "status": "delivered"}'); perform pg_temp.answer_status('wamid.50000002', '{"ok": true, "status": "failed"}');
  perform pg_temp.answer_status('wamid.50000003', '{"ok": true, "status": "sent"}'); perform pg_temp.answer_status('wamid.50000004', '{"ok": true, "status": "sent"}');
  perform private.bezat_expiry_wa_status(t0 + interval '2 hours');
  perform pg_temp.ok('delivered: told', pg_temp.st(a), 'sent'); perform pg_temp.ok('failed: not told', pg_temp.st(b), 'failed:wa_failed'); perform pg_temp.ok('on its way: waits', pg_temp.st(d), 'wa_wait');
  perform pg_temp.ok('the owner list says the same', (select string_agg(status, ',' order by customer_id = a desc) from bezat_notify_queue where customer_id in (a, b)), 'sent,failed');
  -- refused again, then refused a third time
  perform private.bezat_expiry_wa_send(40); perform pg_temp.answer_send('50000005', 'timeout'); perform private.bezat_expiry_wa_check(t0 + interval '2 hours');
  perform pg_temp.ok('second refusal: still in line', (select status from bezat_wa_outbox where phone = '50000005'), 'queued');
  perform private.bezat_expiry_wa_send(40); perform pg_temp.accept('50000005'); perform private.bezat_expiry_wa_check(t0 + interval '3 hours');
  perform pg_temp.ok('third hand-over accepted: one notice only', pg_temp.st(e), 'wa_wait');
  -- c orders while the message is on its way, and it is delivered after the order
  insert into bezat_ledger(customer_id, delta_points, reason, cat, source, ref, created_at) values (c, 300, 'earn', 'earn', 'vacuum', 'VC', t0 + interval '150 minutes');
  perform private.bezat_expiry_wa_status(t0 + interval '3 hours');
  perform pg_temp.answer_status('wamid.50000003', '{"ok": true, "status": "read"}'); perform pg_temp.answer_status('wamid.50000005', '{"ok": true, "status": "read"}');
  perform private.bezat_expiry_wa_status(t0 + interval '4 hours');
  perform pg_temp.ok('old notice does not count for the new month', (select notice_at from private.bezat_expiry(c, t0 + interval '5 hours')), null::timestamptz);
  -- b is not tried again at once
  perform pg_temp.ok('no new try the same day', private.bezat_expiry_notice_run(t0 + interval '5 hours'), 0);
  perform pg_temp.ok('no new try after 2 days', private.bezat_expiry_notice_run(t0 + interval '2 days'), 0);
  perform pg_temp.ok('a new try after 3 days', private.bezat_expiry_notice_run(t0 + interval '3 days 1 hour'), 1);
  perform private.bezat_expiry_wa_send(40); perform pg_temp.answer_send('50000002', '{"ok": true, "chat": "78", "mid": "wamid.b2"}'); perform private.bezat_expiry_wa_check(t0 + interval '3 days 2 hours');
  perform private.bezat_expiry_wa_status(t0 + interval '3 days 2 hours'); perform pg_temp.answer_status('wamid.b2', '{"ok": true, "status": "delivered"}'); perform private.bezat_expiry_wa_status(t0 + interval '3 days 3 hours');
  perform pg_temp.ok('second try delivered', pg_temp.st(b), 'failed:wa_failed,sent');
  -- 2 Feb 03:30
  perform private.bezat_expire_at('2027-02-01 03:30+03'); perform pg_temp.ok('1 Feb: still there', pg_temp.bal(a), 700);
  perform private.bezat_expire_at('2027-02-02 03:30+03');
  perform pg_temp.ok('2 Feb: told and did not order = gone', pg_temp.bal(a), 0); perform pg_temp.ok('told 3 days later = 3 more days', pg_temp.bal(b), 700);
  perform pg_temp.ok('ordered = stays', pg_temp.bal(c), 1000); perform pg_temp.ok('message never arrived = stays', pg_temp.bal(d), 700); perform pg_temp.ok('ordered before = stays', pg_temp.bal(f), 800);
  perform private.bezat_expire_at('2027-02-04 03:30+03'); perform pg_temp.ok('4 Feb: b still there', pg_temp.bal(b), 700);
  perform private.bezat_expire_at('2027-02-05 03:30+03'); perform pg_temp.ok('5 Feb: b gone', pg_temp.bal(b), 0);
  -- d: asked again and again, 10 days, then counted as failed
  for n in 1..12 loop perform private.bezat_expiry_wa_status(t0 + make_interval(days => n)); perform pg_temp.answer_status('wamid.50000004', '{"ok": true, "status": "sent"}'); end loop;
  perform pg_temp.ok('10 days on its way: not told', split_part(pg_temp.st(d), ',', 1), 'failed:undelivered');
  perform private.bezat_expire_at('2027-03-01 03:30+03'); perform pg_temp.ok('so his Bezat stay', pg_temp.bal(d), 700);
  -- three failures: no fourth message
  g := pg_temp.cust('يفشل دايم', '50000007', '2027-01-20 12:00+03');
  for n in 0..5 loop
    perform private.bezat_expiry_notice_run(timestamptz '2027-02-10 12:00+03' + make_interval(days => n * 4));
    update private.bezat_expiry_notices set status = 'failed', err = 'wa_failed' where customer_id = g and status = 'wa_wait'; update bezat_wa_outbox set status = 'failed' where phone = '50000007';
  end loop;
  perform pg_temp.ok('three tries at most', (select count(*) from private.bezat_expiry_notices where customer_id = g), 3::bigint);
  -- 100 customers in one go
  delete from net.sent; perform pg_temp.cust('زحمة', (51000000 + i)::text, '2027-03-01 12:00+03') from generate_series(1, 100) i;
  perform pg_temp.ok('one hour takes 40', private.bezat_expiry_notice_run('2027-03-17 12:00+03'), 40); perform pg_temp.ok('and sends the same 40', private.bezat_expiry_wa_send(40), 40);
  perform pg_temp.ok('next hour the next 40', private.bezat_expiry_notice_run('2027-03-17 13:00+03'), 40);
  update bezat_notify_rules set on_ = false where kind = 'expiry_15';
  perform pg_temp.ok('rule off: nothing leaves', private.bezat_expiry_wa_send(40), 0);
end $t$;
