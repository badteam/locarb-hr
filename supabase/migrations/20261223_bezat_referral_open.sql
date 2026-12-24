-- 20261223_bezat_referral_open  ·  APPLIED 23 Dec 2026 after Badr's «انشر الشروط والقاعدة» (as 3 parts: bezat_referral_open_1_core, _2_notice_off, _3_texts). Starting the expiry is a SECOND, separate yes.
-- Badr, 23 Dec 2026:
--   1) Bezat that come from a referral (the one who shared the code AND the friend) never expire.
--   2) Every other Bezat keeps the 13 Dec rule: each order renews the whole balance for a month; a month with no order = it goes.
--   3) 15 days before it goes the customer gets a notice.  4) The terms are shown.
-- What this file does NOT do: it does not set bezat_config.expire_grace_from (expiry stays paused), does not switch the notice on,
-- and sends nothing. Rollback: 20261223_bezat_referral_open_ROLLBACK.sql
--
-- How a balance is split (private.bezat_split): the ledger is replayed in order.
--   · using Bezat takes the ones with a date first, the open referral ones last (best for the customer)
--   · a cancelled order gives back exactly what it took, the open part first
--   · a cancelled referral takes back from the open part first
-- Safety: nothing expires unless the notice really reached the customer at least 15 days earlier.

do $guard$ declare bad text; begin
  select string_agg(x.n, ', ') into bad from (values
    ('private', 'bezat_expire_run',  '135b37e6b3e08e6d27feb6aa28ebd981'),
    ('private', 'bezat_notify_send', '08d8401d324c0d1216843210809a8b24'),
    ('public',  'bezat_pass_data',   '1f545244afb328eccbc650e379467869'),
    ('public',  'vacuum_profile',    '9f58af1d9036e6f723cf31f011f9653e'),
    ('private', 'vacuum_offer_info', 'fde49c0470d3747f30dcb31d24d257fd')) x(s, n, m)
   where coalesce(current_setting('bezat.test', true), '') <> 'on'
     and not exists (select 1 from pg_proc p where p.pronamespace = x.s::regnamespace and p.proname = x.n and md5(replace(p.prosrc, chr(13), '')) = x.m);
  if bad is not null then raise exception 'another version is live for: %. Re-read it before applying', bad; end if;
end $guard$;

-- 1) settings and the record of who was told
alter table public.bezat_config add column if not exists expire_notice_days integer not null default 15;
comment on column public.bezat_config.expire_notice_days is 'التنبيه يوصل العميل قبل الانتهاء بهالعدد من الأيام، وما ينتهي شي بدونه';

create table if not exists private.bezat_expiry_notices (
  id bigint generated always as identity primary key,
  customer_id uuid not null references public.customers(id),
  base_at timestamptz not null,           -- the activity (or start date) this month is counted from
  points integer not null,
  expires_at timestamptz,
  queue_id bigint,
  channel text,
  status text not null default 'queued' check (status in ('queued', 'wa_wait', 'sent', 'failed', 'skipped')),
  sent_at timestamptz,
  err text,
  created_at timestamptz not null default now());
create index if not exists bezat_expiry_notices_cust on private.bezat_expiry_notices(customer_id, sent_at desc);
create index if not exists bezat_expiry_notices_queue on private.bezat_expiry_notices(queue_id);
revoke all on private.bezat_expiry_notices from public, anon, authenticated;

insert into public.bezat_notify_rules(kind, title_ar, on_, auto, message, params)
values ('expiry_15', 'باقي 15 يوم على البيزات', false, false,
        'هلا {name}، باقي 15 يوم على {points} بيزة في رصيدك، آخر يوم لها {date}. أي طلب قبلها يجدد رصيدك كله شهر كامل.', '{"whatsapp": false}'::jsonb)
on conflict (kind) do nothing;

-- 2) split one balance into open (referral, no date) and dated
create or replace function private.bezat_split(p_cid uuid, out open_pts integer, out dated_pts integer)
 language plpgsql stable security definer set search_path to 'public', 'private'
as $function$
declare r record; o int := 0; e int := 0; x int; k text; used jsonb := '{}'::jsonb;
begin
  for r in select delta_points d, cat, source, coalesce(ref, '') ref from bezat_ledger where customer_id = p_cid order by created_at, id loop
    if r.cat = 'redeem' then
      k := r.source || '|' || r.ref;
      if r.d < 0 then                                  -- used: dated first, open last
        x := greatest(least(-r.d - greatest(e, 0), o), 0);
        o := o - x; e := e + r.d + x;
        used := jsonb_set(used, array[k], to_jsonb(coalesce((used->>k)::int, 0) + x));
      else                                             -- given back: the open part first
        x := least(r.d, coalesce((used->>k)::int, 0));
        o := o + x; e := e + r.d - x;
        used := jsonb_set(used, array[k], to_jsonb(coalesce((used->>k)::int, 0) - x));
      end if;
    elsif r.source in ('referral', 'referral_friend') then o := o + r.d;
    else e := e + r.d;
    end if;
    -- one side can never borrow for longer than one line
    if e < 0 and o > 0 then x := least(-e, o); e := e + x; o := o - x; end if;
    if o < 0 and e > 0 then x := least(-o, e); o := o + x; e := e - x; end if;
  end loop;
  open_pts := o; dated_pts := e;
end $function$;

-- 3) the last thing the customer did that renews the month
create or replace function private.bezat_last_activity(p_cid uuid, p_now timestamptz default now())
 returns timestamptz language sql stable security definer set search_path to 'public', 'private'
as $function$
  with cu as (select phone from customers where id = p_cid),
  o as (select v.created_at, v.status from vacuum_orders v, cu
         where private.bezat_norm_phone(v.phone) = cu.phone and v.status <> 'cancel' and coalesce(v.pay_status, '') <> 'failed'
           and (v.pay_status = 'paid' or v.status = 'done' or v.pay <> 'tap'))
  select greatest(
    -- points landed, or were used, or came back. A friend's order (referral) is not the customer's own order.
    (select max(created_at) from bezat_ledger where customer_id = p_cid and source not in ('referral', 'referral_friend') and reason <> 'expire' and (delta_points > 0 or cat = 'redeem')),
    (select max(created_at) from o),
    -- an order still on its way: its Bezat have not landed yet, so the month cannot end
    (select p_now from o where status <> 'done' and created_at > p_now - interval '60 days' limit 1),
    -- a subscriber is active until the last day of the plan
    (select max(greatest(s.paid_at, ((s.end_date + 1)::timestamp at time zone 'Asia/Kuwait'))) from private.bezat_sub_sync s
      where s.customer_id = p_cid and s.paid_at is not null and s.cancelled_at is null),
    (select max(((l.info->>'last_sub_end')::date + 1)::timestamp at time zone 'Asia/Kuwait') from customer_links l
      where l.customer_id = p_cid and l.source = 'app' and l.info->>'last_sub_status' in ('active', 'not_started', 'frozen', 'completed')
        and l.info->>'last_sub_end' ~ '^\d{4}-\d\d-\d\d'))
$function$;

-- 4) the whole picture for one customer. expires_at = start of the Kuwait day AFTER the last good day; null = expiry is paused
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
  select max(n.sent_at) into notice_at from private.bezat_expiry_notices n where n.customer_id = p_cid and n.sent_at >= bezat_expiry.base_at;
  -- never sooner than 15 days after the notice; not told yet = the 15 days have not started
  v_raw := greatest(base_at + make_interval(months => c.expire_months), coalesce(notice_at, p_now) + make_interval(days => v_nd));
  last_day := (v_raw at time zone 'Asia/Kuwait')::date;
  expires_at := (last_day + 1)::timestamp at time zone 'Asia/Kuwait';
end $function$;

-- 5) the nightly run: only the dated part, only after a notice, never while the balance is under review
create or replace function private.bezat_expire_at(p_now timestamptz)
 returns integer language plpgsql security definer set search_path to 'public', 'private'
as $function$
declare c bezat_config; r record; x record; n int := 0;
begin
  select * into c from bezat_config where id = 1;
  if coalesce(c.expire_months, 0) <= 0 or c.expire_grace_from is null then return 0; end if;   -- paused
  for r in select distinct t.customer_id from private.bezat_expiry_notices t where t.sent_at <= p_now - make_interval(days => greatest(coalesce(c.expire_notice_days, 15), 1)) loop
    perform 1 from customers where id = r.customer_id and not coalesce(bezat_hold, false) for update;
    if not found then continue; end if;
    select * into x from private.bezat_expiry(r.customer_id, p_now);
    if x.dated_pts <= 0 or x.notice_at is null or p_now < x.expires_at then continue; end if;
    insert into bezat_ledger(customer_id, delta_points, reason, cat, source, ref, note, actor, created_at)
    values (r.customer_id, -x.dated_pts, 'expire', 'manual', 'system', 'expire-' || to_char(p_now at time zone 'Asia/Kuwait', 'YYYYMMDD'),
            'انتهاء البيزات: ' || case when c.expire_months = 1 then 'شهر' else c.expire_months || ' شهور' end || ' من غير طلب'
              || case when x.open_pts > 0 then ' (بيزات الإحالة باقية)' else '' end, 'system', p_now);
    n := n + 1;
  end loop;
  return n;
end $function$;

create or replace function private.bezat_expire_run()      -- same name, same cron job (bezat-expire-daily)
 returns integer language sql security definer set search_path to 'public', 'private'
as $function$ select private.bezat_expire_at(now()) $function$;

-- 6) the notice
create or replace function private.bezat_day_ar(p date) returns text language sql immutable
as $function$ select extract(day from p)::int || ' ' || (array['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'])[extract(month from p)::int] $function$;

-- finds who has 15 days or less left and was not told; makes one line each in the owner's queue (sends only if the rule is automatic)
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
    select * into x from private.bezat_expiry(r.id, p_now);
    if x.dated_pts <= 0 or x.notice_at is not null then continue; end if;
    if x.base_at + make_interval(months => c.expire_months) - make_interval(days => c.expire_notice_days) > p_now then continue; end if;
    if exists (select 1 from private.bezat_expiry_notices t where t.customer_id = r.id and t.base_at = x.base_at and t.status in ('queued', 'wa_wait', 'skipped'))
       or (select count(*) from private.bezat_expiry_notices t where t.customer_id = r.id and t.base_at = x.base_at and t.status = 'failed') >= 3 then continue; end if;
    v_msg := replace(replace(replace(ru.message, '{name}', coalesce(nullif(split_part(trim(coalesce(r.name, '')), ' ', 1), ''), 'عميلنا')),
               '{points}', to_char(x.dated_pts, 'FM999,999,999')), '{date}', private.bezat_day_ar(x.last_day))
             || case when x.open_pts > 0 then ' بيزات الإحالة (' || to_char(x.open_pts, 'FM999,999,999') || ') باقية بدون مدة.' else '' end;
    insert into bezat_notify_queue(kind, customer_id, message, gift_points, status) values ('expiry_15', r.id, v_msg, 0, 'pending') returning id into v_q;
    insert into private.bezat_expiry_notices(customer_id, base_at, points, expires_at, queue_id) values (r.id, x.base_at, x.dated_pts, x.expires_at, v_q);
    n := n + 1;
    if ru.auto then perform private.bezat_expiry_notice_send(v_q, p_now); end if;
  end loop;
  return n;
end $function$;

-- sends one notice. Re-reads the balance first: ordered or used meanwhile = no message. The date is always 15 days from the real send.
create or replace function private.bezat_expiry_notice_send(p_queue bigint, p_now timestamptz default now())
 returns void language plpgsql security definer set search_path to 'public', 'private'
as $function$
declare q bezat_notify_queue; t private.bezat_expiry_notices; ru bezat_notify_rules; cu customers; x record; v_msg text; v_name text; v_apple boolean; v_wa boolean; v_vars jsonb;
begin
  select * into q from bezat_notify_queue where id = p_queue and kind = 'expiry_15' and status in ('pending', 'approved') for update;
  if not found then return; end if;
  select * into t from private.bezat_expiry_notices where queue_id = p_queue for update;
  select * into ru from bezat_notify_rules where kind = 'expiry_15';
  select * into cu from customers where id = q.customer_id;
  select * into x from private.bezat_expiry(q.customer_id, p_now);
  if x.dated_pts <= 0 or x.expires_at is null or x.base_at is distinct from t.base_at or coalesce(cu.bezat_hold, false) then
    update bezat_notify_queue set status = 'skipped', err = 'changed' where id = q.id;
    update private.bezat_expiry_notices set status = case when x.base_at is distinct from t.base_at or x.dated_pts <= 0 then 'skipped' else 'failed' end, err = 'changed' where id = t.id;
    return;
  end if;
  v_name := coalesce(nullif(split_part(trim(coalesce(cu.name, '')), ' ', 1), ''), 'عميلنا');
  v_msg := replace(replace(replace(ru.message, '{name}', v_name), '{points}', to_char(x.dated_pts, 'FM999,999,999')), '{date}', private.bezat_day_ar(x.last_day))
           || case when x.open_pts > 0 then ' بيزات الإحالة (' || to_char(x.open_pts, 'FM999,999,999') || ') باقية بدون مدة.' else '' end;
  v_apple := exists (select 1 from private.bezat_pass_regs g where g.serial = cu.id);
  v_wa := coalesce((ru.params->>'whatsapp')::boolean, false) and cu.phone ~ '^[24569][0-9]{7}$';
  if v_apple then perform private.bezat_pass_touch(cu.id, v_msg); end if;
  if v_wa then
    v_vars := jsonb_build_array(v_name, to_char(x.dated_pts, 'FM999,999,999'), private.bezat_day_ar(x.last_day));
    insert into bezat_wa_outbox(order_no, kind, phone, template, vars, payload, status)
    values ('EX-' || t.id, 'expiry_15', cu.phone, 'locarb_bezat_expiry_15', v_vars,
            jsonb_build_object('number', '965' || cu.phone, 'type', 'template', 'templateName', 'locarb_bezat_expiry_15', 'templateLanguage', 'ar', 'templateBodyVariables', v_vars), 'queued')
    on conflict (order_no, kind) do nothing;
  end if;
  update private.bezat_expiry_notices set points = x.dated_pts, expires_at = x.expires_at, channel = concat_ws('+', case when v_apple then 'apple' end, case when v_wa then 'whatsapp' end),
         status = case when v_apple then 'sent' when v_wa then 'wa_wait' else 'failed' end, sent_at = case when v_apple then p_now end, err = case when not v_apple and not v_wa then 'no_channel' end where id = t.id;
  update bezat_notify_queue set message = v_msg, status = case when v_apple then 'sent' when v_wa then 'approved' else 'failed' end, sent_at = case when v_apple then p_now end,
         channel = concat_ws('+', case when v_apple then 'apple' end, case when v_wa then 'whatsapp' end), err = case when not v_apple and not v_wa then 'no_channel' end where id = q.id;
end $function$;

-- WhatsApp: hand over a few at a time, then count the notice as given ONLY when the WhatsApp side answered ok
create or replace function private.bezat_expiry_wa_send(p_n integer default 40)
 returns integer language plpgsql security definer set search_path to 'public', 'private'
as $function$
declare r record; v_req bigint; n int := 0;
begin
  if not coalesce((select on_ and (params->>'whatsapp')::boolean from bezat_notify_rules where kind = 'expiry_15'), false) then return 0; end if;
  for r in select * from bezat_wa_outbox where kind = 'expiry_15' and status = 'queued' order by id limit p_n for update skip locked loop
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

create or replace function private.bezat_expiry_wa_check(p_now timestamptz default now())
 returns integer language plpgsql security definer set search_path to 'public', 'private'
as $function$
declare r record; v_ok boolean; n int := 0;
begin
  for r in select w.id, w.order_no, h.status_code, h.content, h.id is null and w.sent_at < p_now - interval '5 hours' lost, h.id hid
             from bezat_wa_outbox w left join net._http_response h on h.id = w.req_id
            where w.kind = 'expiry_15' and w.status = 'sent' and w.resp is null loop
    if r.hid is null and not coalesce(r.lost, false) then continue; end if;
    begin v_ok := coalesce((r.content::jsonb->>'ok')::boolean, false); exception when others then v_ok := false; end;
    update bezat_wa_outbox set resp = left(coalesce(r.content, 'no_answer'), 300), status = case when v_ok then 'sent' else 'failed' end where id = r.id;
    update private.bezat_expiry_notices t set status = case when t.sent_at is not null or v_ok then 'sent' else 'failed' end, sent_at = coalesce(t.sent_at, case when v_ok then p_now end), err = case when v_ok then null else 'whatsapp' end
     where t.id = substr(r.order_no, 4)::bigint;
    update bezat_notify_queue q set status = case when q.status = 'sent' or v_ok then 'sent' else 'failed' end, sent_at = coalesce(q.sent_at, case when v_ok then p_now end), err = case when v_ok then null else 'whatsapp' end
     where q.id = (select queue_id from private.bezat_expiry_notices where id = substr(r.order_no, 4)::bigint);
    n := n + 1;
  end loop;
  return n;
end $function$;

create or replace function private.bezat_expiry_tick() returns jsonb language plpgsql security definer set search_path to 'public', 'private'
as $function$
declare a int; b int; d int;
begin
  a := private.bezat_expiry_wa_check(now()); b := private.bezat_expiry_notice_run(now()); d := private.bezat_expiry_wa_send(40);
  return jsonb_build_object('checked', a, 'queued', b, 'handed', d);
end $function$;

-- the owner's «أرسل للكل» button and the automatic path both come through bezat_notify_send
create or replace function private.bezat_notify_send(p_id bigint)
 returns void language plpgsql security definer set search_path to 'public', 'private'
as $function$
declare q bezat_notify_queue; v_who text;
begin
  select * into q from bezat_notify_queue where id = p_id and status in ('pending','approved') for update;
  if not found then return; end if;
  if q.kind = 'expiry_15' then perform private.bezat_expiry_notice_send(q.id, now()); return; end if;   -- 23 Dec 2026
  if q.gift_points > 0 then
    select coalesce(name_ar, full_name) into v_who from employees where id = q.decided_by;
    insert into bezat_ledger(customer_id, delta_points, reason, cat, source, ref, note, actor, actor_emp)
    values (q.customer_id, q.gift_points, 'adjust', 'manual', 'notify', q.kind || ':' || q.id, 'هدية مع رسالة (' || q.kind || ')', coalesce(v_who, 'system'), q.decided_by);
  end if;
  perform private.bezat_pass_touch(q.customer_id, q.message || ' · ' || to_char(now() at time zone 'Asia/Kuwait', 'DD/MM HH24:MI'));
  update bezat_notify_queue set status = 'sent', sent_at = now(), channel = 'apple' where id = q.id;
end $function$;

-- 7) what the card, the account page and the bot say. Edits the live text in place; stops if the text is not the one we read.
create or replace function private.bezat_expiry_json(p_cid uuid) returns jsonb language sql stable security definer set search_path to 'public', 'private'
as $function$
  select case when p_cid is null then '{}'::jsonb else (select jsonb_build_object('open', greatest(x.open_pts, 0), 'dated', greatest(x.dated_pts, 0), 'last_day', case when x.dated_pts > 0 then x.last_day end) from private.bezat_expiry(p_cid, now()) x) end
$function$;

do $$ declare r record; d text; begin
  for r in select * from (values
    ('public', 'bezat_pass_data', $q$'pending', v_pend, 'hold', cu.bezat_hold,$q$, $q$'pending', v_pend, 'expiry', private.bezat_expiry_json(cu.id), 'hold', cu.bezat_hold,$q$),
    ('public', 'vacuum_profile', $q$'bezat', jsonb_build_object('on', coalesce(cfg."on", false),$q$, $q$'bezat', jsonb_build_object('on', coalesce(cfg."on", false), 'expiry', private.bezat_expiry_json(v_cid),$q$),
    ('private', 'vacuum_offer_info',
      $q$رصيدك صالح شهر من آخر طلب، وكل طلب يجدد رصيدك كامل شهر ويزيد عليه بيزات جديدة، وإذا مر شهر بدون طلب ينتهي الرصيد كامل. ما نقدر نمدد أكثر من شهر لأن عروضنا مرتبطة بأسعار السوق وتقلباتها.$q$,
      $q$بيزات الإحالة (لصاحب الكود ولصاحبه) مفتوحة بدون مدة. باقي البيزات صالحة شهر من آخر طلب، وكل طلب يجددها كلها شهر كامل، وإذا مر شهر بدون طلب تروح. المشترك شهره يبدأ من آخر يوم في اشتراكه. نرسل تنبيه قبلها بـ 15 يوم. لما يستخدم بيزاته نصرف اللي عليها مدة أول. الشروط كاملة: locarbkw.com/b/terms$q$),
    ('private', 'vacuum_offer_info', $q$وصاحب الكود ياخذ بيزات على أول طلب لصاحبه بس.$q$, $q$وصاحب الكود ياخذ بيزات على أول طلب لصاحبه بس. وبيزات الإحالة للاثنين مفتوحة بدون مدة.$q$)
  ) v(s, f, o, n) loop
    select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = r.s::regnamespace and p.proname = r.f;
    if d is null or position(r.o in d) = 0 then raise exception 'text not found in %: %', r.f, left(r.o, 60); end if;
    execute replace(d, r.o, r.n);
  end loop;
end $$;

-- 8) hourly job. Does nothing until the rule is on AND a start date is set.
do $$ begin
  if not exists (select 1 from cron.job where jobname = 'bezat-expiry-notice') then
    perform cron.schedule('bezat-expiry-notice', '41 * * * *', 'select private.bezat_expiry_tick()');
  end if;
end $$;

do $$ declare f text; begin
  foreach f in array array['bezat_split(uuid)', 'bezat_last_activity(uuid,timestamptz)', 'bezat_expiry(uuid,timestamptz)', 'bezat_expire_at(timestamptz)', 'bezat_expiry_notice_run(timestamptz)',
    'bezat_expiry_notice_send(bigint,timestamptz)', 'bezat_expiry_wa_send(integer)', 'bezat_expiry_wa_check(timestamptz)', 'bezat_expiry_tick()', 'bezat_expiry_json(uuid)', 'bezat_day_ar(date)'] loop
    execute 'revoke all on function private.' || f || ' from public, anon, authenticated';
  end loop;
end $$;
-- ROLLBACK: run 20261223_bezat_referral_open_ROLLBACK.sql (stops the expiry and the notice, puts the texts back; tables stay as the record).
