-- 20261231_bezat_expiry_delivery  ·  APPLIED 31 Dec 2026 (migration bezat_expiry_delivery) on Badr's yes: «شغّل الانتهاء والتنبيهات». Start date 1 Jan 2027.
-- Why: the 15-day notice counted as «given» when Rabt accepted the WhatsApp message. In past campaigns about 1 in 5 of the checked messages failed at the customer.
-- Now: it counts only when WhatsApp says delivered or read. Until then nothing expires.
--   · Rabt refused or did not answer: the same message is handed over again, 3 times at most, same reference (no double message).
--   · WhatsApp says failed: a new try after 3 days, 3 tries at most. After that the customer keeps the Bezat.
--   · on its way for 10 days: counted as failed.
--   · 40 new notices an hour, 10:00 to 20:59 only, so the last day written in the message is right.
--   · a notice belongs to one month only: if the customer orders, an older notice never counts for the new month.
-- Needs on locarb-app first (applied the same day): bezat_expiry_wa.sql (locarb-system): bezat_wa_campaign gives back chat + mid, and bezat_wa_status.
-- This file sends nothing and switches nothing on.

alter table private.bezat_expiry_notices
  add column if not exists wa_chat text, add column if not exists wa_mid text, add column if not exists wa_status text,
  add column if not exists wa_tries integer not null default 0, add column if not exists wa_req_id bigint, add column if not exists wa_asked_at timestamptz;

-- a notice belongs to the month it was made for
create or replace function private.bezat_expiry(p_cid uuid, p_now timestamptz default now(),
  out open_pts integer, out dated_pts integer, out base_at timestamptz, out notice_at timestamptz, out expires_at timestamptz, out last_day date)
 language plpgsql stable security definer set search_path to 'public', 'private'
as $function$
declare c bezat_config; v_nd int; v_raw timestamptz;
begin
  select * into c from bezat_config where id = 1;
  select s.open_pts, s.dated_pts into open_pts, dated_pts from private.bezat_split(p_cid) s;
  if c.expire_grace_from is null or coalesce(c.expire_months, 0) <= 0 then return; end if;
  v_nd := greatest(coalesce(c.expire_notice_days, 15), 1);
  base_at := greatest(private.bezat_last_activity(p_cid, p_now), c.expire_grace_from);
  select max(n.sent_at) into notice_at from private.bezat_expiry_notices n where n.customer_id = p_cid and n.base_at = bezat_expiry.base_at;
  -- never sooner than 15 days after the notice; not told yet = the 15 days have not started
  v_raw := greatest(base_at + make_interval(months => c.expire_months), coalesce(notice_at, p_now) + make_interval(days => v_nd));
  last_day := (v_raw at time zone 'Asia/Kuwait')::date;
  expires_at := (last_day + 1)::timestamp at time zone 'Asia/Kuwait';
end $function$;

create or replace function private.bezat_expiry_notice_run(p_now timestamptz default now())
 returns integer language plpgsql security definer set search_path to 'public', 'private'
as $function$
declare c bezat_config; ru bezat_notify_rules; r record; x record; v_q bigint; v_wa boolean; n int := 0; v_msg text;
begin
  select * into c from bezat_config where id = 1;
  select * into ru from bezat_notify_rules where kind = 'expiry_15';
  if ru.kind is null or not ru.on_ or c.expire_grace_from is null or coalesce(c.expire_months, 0) <= 0 then return 0; end if;
  if extract(hour from p_now at time zone 'Asia/Kuwait') not between 10 and 20 then return 0; end if;   -- daytime only
  v_wa := coalesce((ru.params->>'whatsapp')::boolean, false);
  for r in
    select cu.id, cu.name, cu.phone from customers cu
      join (select customer_id from bezat_ledger group by customer_id having sum(delta_points) > 0
             and coalesce(max(created_at) filter (where delta_points > 0 and source not in ('referral', 'referral_friend')), '-infinity') < p_now - interval '10 days') b on b.customer_id = cu.id
     where not coalesce(cu.bezat_hold, false)
       and (exists (select 1 from private.bezat_pass_regs g where g.serial = cu.id) or (v_wa and cu.phone ~ '^[24569][0-9]{7}$'))   -- reachable
  loop
    exit when n >= 40;      -- what one hour can send, so every message says the right last day
    select * into x from private.bezat_expiry(r.id, p_now);
    if x.dated_pts <= 0 or x.notice_at is not null then continue; end if;
    if x.base_at + make_interval(months => c.expire_months) - make_interval(days => c.expire_notice_days) > p_now then continue; end if;
    if exists (select 1 from private.bezat_expiry_notices t where t.customer_id = r.id and t.base_at = x.base_at and t.status in ('queued', 'wa_wait', 'skipped'))
       or (select count(*) from private.bezat_expiry_notices t where t.customer_id = r.id and t.base_at = x.base_at and t.status = 'failed') >= 3
       or exists (select 1 from private.bezat_expiry_notices t where t.customer_id = r.id and t.base_at = x.base_at and t.status = 'failed' and t.created_at > p_now - interval '3 days') then continue; end if;
    v_msg := replace(replace(replace(ru.message, '{name}', coalesce(nullif(split_part(trim(coalesce(r.name, '')), ' ', 1), ''), 'عميلنا')),
               '{points}', to_char(x.dated_pts, 'FM999,999,999')), '{date}', private.bezat_day_ar(x.last_day))
             || case when x.open_pts > 0 then ' بيزات الإحالة (' || to_char(x.open_pts, 'FM999,999,999') || ') باقية بدون مدة.' else '' end;
    insert into bezat_notify_queue(kind, customer_id, message, gift_points, status) values ('expiry_15', r.id, v_msg, 0, 'pending') returning id into v_q;
    insert into private.bezat_expiry_notices(customer_id, base_at, points, expires_at, queue_id, created_at) values (r.id, x.base_at, x.dated_pts, x.expires_at, v_q, p_now);
    n := n + 1;
    if ru.auto then perform private.bezat_expiry_notice_send(v_q, p_now); end if;
  end loop;
  return n;
end $function$;

create or replace function private.bezat_expiry_wa_send(p_n integer default 40)
 returns integer language plpgsql security definer set search_path to 'public', 'private'
as $function$
declare r record; x record; t private.bezat_expiry_notices; v_req bigint; n int := 0;
begin
  if not coalesce((select on_ and (params->>'whatsapp')::boolean from bezat_notify_rules where kind = 'expiry_15'), false) then return 0; end if;
  for r in select * from bezat_wa_outbox where kind = 'expiry_15' and status = 'queued' order by id limit p_n for update skip locked loop
    -- ordered meanwhile, balance used up or under review: no message
    select * into t from private.bezat_expiry_notices where id = substr(r.order_no, 4)::bigint;
    select e.* into x from private.bezat_expiry(t.customer_id, now()) e;
    if x.base_at is distinct from t.base_at or x.dated_pts <= 0 or (select bezat_hold from customers where id = t.customer_id) then
      update bezat_wa_outbox set status = 'skipped', resp = 'changed' where id = r.id;
      if t.sent_at is null then
        update private.bezat_expiry_notices set status = 'skipped', err = 'changed' where id = t.id;
        update bezat_notify_queue set status = 'skipped', err = 'changed' where id = t.queue_id;
      end if;
      continue;
    end if;
    select net.http_post(
      url := 'https://ismnxzvywbhboxgiiuqh.supabase.co/rest/v1/rpc/bezat_wa_campaign',
      headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', 'sb_publishable_w9FsdCeRuDKMlWYLUdqk2w__42o6za1'),
      body := jsonb_build_object('p_token', (select value from private.app_secrets where key = 'bezat_wa_token'), 'p_payload', r.payload, 'p_ref', r.order_no),
      timeout_milliseconds := 30000) into v_req;
    update bezat_wa_outbox set req_id = v_req, sent_at = now(), status = 'sent' where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $function$;

-- 1) did Rabt take the message? Yes = keep chat + message number and wait for WhatsApp. No = hand it over again.
create or replace function private.bezat_expiry_wa_check(p_now timestamptz default now())
 returns integer language plpgsql security definer set search_path to 'public', 'private'
as $function$
declare r record; j jsonb; v_id bigint; v_tries int; n int := 0;
begin
  for r in select w.id, w.order_no, h.content, h.id is null and w.sent_at < p_now - interval '5 hours' lost, h.id hid
             from bezat_wa_outbox w left join net._http_response h on h.id = w.req_id
            where w.kind = 'expiry_15' and w.status = 'sent' and w.resp is null loop
    if r.hid is null and not coalesce(r.lost, false) then continue; end if;
    begin j := r.content::jsonb; exception when others then j := null; end;
    v_id := substr(r.order_no, 4)::bigint;
    if coalesce(j->>'ok', '') = 'true' and coalesce(j->>'mid', '') <> '' and coalesce(j->>'chat', '') <> '' then
      update bezat_wa_outbox set resp = left(r.content, 300) where id = r.id;
      update private.bezat_expiry_notices set wa_chat = j->>'chat', wa_mid = j->>'mid' where id = v_id;
    else
      update private.bezat_expiry_notices set wa_tries = wa_tries + 1 where id = v_id returning wa_tries into v_tries;
      if v_tries < 3 then
        update bezat_wa_outbox set status = 'queued', req_id = null, sent_at = null where id = r.id;
      else
        update bezat_wa_outbox set status = 'failed', resp = left(coalesce(r.content, 'no_answer'), 300) where id = r.id;
        perform private.bezat_expiry_wa_result(v_id, false, 'whatsapp', p_now);
      end if;
    end if;
    n := n + 1;
  end loop;
  return n;
end $function$;

-- 2) what became of it. The customer counts as told from the moment we SEE it was delivered.
create or replace function private.bezat_expiry_wa_result(p_id bigint, p_ok boolean, p_err text, p_now timestamptz)
 returns void language sql security definer set search_path to 'public', 'private'
as $function$
  update private.bezat_expiry_notices t set status = case when t.sent_at is not null or p_ok then 'sent' else 'failed' end, sent_at = coalesce(t.sent_at, case when p_ok then p_now end),
         err = case when p_ok then null else p_err end where t.id = p_id;
  update bezat_notify_queue q set status = case when q.status = 'sent' or p_ok then 'sent' else 'failed' end, sent_at = coalesce(q.sent_at, case when p_ok then p_now end),
         err = case when p_ok then null else p_err end where q.id = (select queue_id from private.bezat_expiry_notices where id = p_id);
$function$;

create or replace function private.bezat_expiry_wa_status(p_now timestamptz default now())
 returns jsonb language plpgsql security definer set search_path to 'public', 'private'
as $function$
declare r record; v_st text; v_req bigint; v_read int := 0; v_asked int := 0;
begin
  -- read the answers
  for r in select t.id, t.sent_at, t.created_at, h.id hid, h.content, t.wa_asked_at from private.bezat_expiry_notices t left join net._http_response h on h.id = t.wa_req_id
            where t.wa_req_id is not null loop
    if r.hid is null and r.wa_asked_at > p_now - interval '5 hours' then continue; end if;
    begin v_st := r.content::jsonb->>'status'; exception when others then v_st := null; end;
    update private.bezat_expiry_notices set wa_req_id = null, wa_status = coalesce(v_st, wa_status) where id = r.id;
    if v_st in ('delivered', 'read') then perform private.bezat_expiry_wa_result(r.id, true, null, p_now); v_read := v_read + 1;
    elsif v_st = 'failed' then perform private.bezat_expiry_wa_result(r.id, false, 'wa_failed', p_now); v_read := v_read + 1;
    elsif r.created_at < p_now - interval '10 days' then perform private.bezat_expiry_wa_result(r.id, false, 'undelivered', p_now); v_read := v_read + 1;
    end if;
  end loop;
  -- ask about the ones still on their way: every hour on the first day, then every 6 hours
  for r in select t.id, t.wa_chat, t.wa_mid from private.bezat_expiry_notices t
            where t.wa_mid is not null and t.wa_req_id is null and coalesce(t.wa_status, '') not in ('delivered', 'read', 'failed') and t.status in ('wa_wait', 'sent')
              and t.created_at > p_now - interval '11 days'
              and coalesce(t.wa_asked_at, '-infinity') < p_now - case when t.created_at > p_now - interval '1 day' then interval '50 minutes' else interval '6 hours' end
            order by t.wa_asked_at nulls first limit 60 loop
    select net.http_post(
      url := 'https://ismnxzvywbhboxgiiuqh.supabase.co/rest/v1/rpc/bezat_wa_status',
      headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', 'sb_publishable_w9FsdCeRuDKMlWYLUdqk2w__42o6za1'),
      body := jsonb_build_object('p_token', (select value from private.app_secrets where key = 'bezat_wa_token'), 'p_chat', r.wa_chat, 'p_mid', r.wa_mid),
      timeout_milliseconds := 15000) into v_req;
    update private.bezat_expiry_notices set wa_req_id = v_req, wa_asked_at = p_now where id = r.id;
    v_asked := v_asked + 1;
  end loop;
  return jsonb_build_object('read', v_read, 'asked', v_asked);
end $function$;

create or replace function private.bezat_expiry_tick() returns jsonb language plpgsql security definer set search_path to 'public', 'private'
as $function$
declare a int; b int; d int := 0; s jsonb;
begin
  a := private.bezat_expiry_wa_check(now()); s := private.bezat_expiry_wa_status(now()); b := private.bezat_expiry_notice_run(now());
  if extract(hour from now() at time zone 'Asia/Kuwait') between 10 and 20 then d := private.bezat_expiry_wa_send(40); end if;   -- daytime only
  return jsonb_build_object('checked', a, 'status', s, 'queued', b, 'handed', d);
end $function$;

do $$ declare f text; begin
  foreach f in array array['bezat_expiry(uuid,timestamptz)', 'bezat_expiry_notice_run(timestamptz)', 'bezat_expiry_wa_send(integer)', 'bezat_expiry_wa_check(timestamptz)',
    'bezat_expiry_wa_result(bigint,boolean,text,timestamptz)', 'bezat_expiry_wa_status(timestamptz)', 'bezat_expiry_tick()'] loop
    execute 'revoke all on function private.' || f || ' from public, anon, authenticated';
  end loop;
end $$;
-- ROLLBACK: first update public.bezat_notify_rules set on_ = false where kind = 'expiry_15'; update public.bezat_config set expire_grace_from = null where id = 1;
--   then run the five functions again from supabase/migrations/20261223_bezat_referral_open.sql. The added columns stay (record).
