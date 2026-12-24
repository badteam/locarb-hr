-- 23 Dec 2026 (Badr «نزّلها», applied live 23 Dec): what staff did, for the owner's compact portal (/my/m/).
-- Badr: refunds, free subscriptions and added or removed days need no yes from him, but he must know each one: who, for which customer, how much.
-- Card refunds are written by a trigger here. Days and subscription refunds come from the kitchen database through owner_activity_srv once it is linked.
-- Free subscriptions already ring through the kitchen's own notice (approval_notify_srv); owner-mobile reads them from there.
-- Settings (private.app_secrets), written by hand after his yes, never in this public repo:
--   approval_notify_employee, approval_token_hash : same two as the kitchen's phone alert (its file 112)
--   owner_mobile_token, kitchen_url, kitchen_key  : for the owner-mobile function
--   refund_direct = 'on'                          : staff refund by themselves. Until it is 'on', refunds wait for an owner exactly as today.
-- Rollback: 20261223_owner_activity_ROLLBACK.sql
do $chk$ begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = 'tap_refund_alert' and md5(p.prosrc) = 'b91664e912795d0ce320aedb7f3cab48') then
    raise exception 'tap_refund_alert changed since 23 Dec 2026, re-check this migration first'; end if;
end $chk$;

create table private.owner_activity (
  id bigint generated always as identity primary key,
  ref text not null unique,                 -- one line for each event, however many times it is sent
  kind text not null check (kind in ('refund','refund_failed','refund_wait','free','day_add','day_cut','approved','rejected')),
  who text not null, customer text, amount numeric(12,3), days int, note text, place text,
  at timestamptz not null default now()
);
create index owner_activity_at on private.owner_activity (at desc);
alter table private.owner_activity enable row level security;   -- no policy: only the server reads it
revoke all on private.owner_activity from public, anon, authenticated;

create or replace function private.owner_activity_add(p_ref text, p_kind text, p_who text, p_customer text, p_amount numeric, p_days int, p_note text, p_place text, p_alert boolean) returns boolean
language plpgsql security definer set search_path to 'public', 'private' as $function$
declare emp uuid; n int; what text; d int := abs(p_days);
begin
  insert into private.owner_activity(ref, kind, who, customer, amount, days, note, place)
  values (p_ref, p_kind, coalesce(nullif(trim(p_who), ''), 'موظف'), nullif(trim(p_customer), ''), p_amount, d, nullif(left(trim(p_note), 200), ''), p_place) on conflict (ref) do nothing;
  if not found then return false; end if;
  if not p_alert then return true; end if;
  select e.id into emp from employees e join private.app_secrets s on s.key = 'approval_notify_employee' and s.value = e.id::text where e.active and e.app_role = 'admin';
  if emp is null then return true; end if;
  -- the phone rings at most 30 times an hour; the page always has every line
  select count(*) into n from notifications where employee_id = emp and params->>'source' = 'activity' and created_at > now() - interval '1 hour';
  if n >= 30 then return true; end if;
  what := case p_kind
    when 'refund' then 'رجّع ' || trim_scale(p_amount) || ' د.ك'
    when 'free' then 'فعّل اشتراك ببلاش، قيمته ' || trim_scale(p_amount) || ' د.ك'
    when 'day_add' then 'زاد ' when 'day_cut' then 'نقّص ' else p_kind end
    || case when p_kind in ('day_add','day_cut') then case when d = 1 then 'يوم' when d = 2 then 'يومين' when d <= 10 then d || ' أيام' else d || ' يوم' end else '' end;
  insert into notifications(employee_id, title, body, link, for_hr, params)
  values (emp, coalesce(nullif(trim(p_who), ''), 'موظف') || ' ' || what, coalesce('للزبون ' || nullif(trim(p_customer), ''), 'افتح التفاصيل'), '/my/m/#moves', false, jsonb_build_object('source', 'activity', 'ref', p_ref));
  return true;
end $function$;
revoke all on function private.owner_activity_add(text, text, text, text, numeric, int, text, text, boolean) from public, anon, authenticated;

-- called by the kitchen database only, with its own token (HR keeps the sha256)
create or replace function public.owner_activity_srv(p_token text, p_ref text, p_kind text, p_who text, p_customer text default null, p_amount numeric default null, p_days int default null, p_note text default null, p_self boolean default false) returns boolean
language plpgsql security definer set search_path to 'public', 'private' as $function$
declare h text;
begin
  select value into h from private.app_secrets where key = 'approval_token_hash';
  if h is null or length(coalesce(p_token, '')) < 32 or encode(sha256(convert_to(p_token, 'UTF8')), 'hex') <> h then raise exception 'no' using errcode = '42501'; end if;
  if coalesce(p_ref, '') = '' or p_kind not in ('refund','day_add','day_cut') then raise exception 'bad' using errcode = '22023'; end if;
  return private.owner_activity_add('kitchen:' || p_ref, p_kind, p_who, p_customer, p_amount, p_days, p_note, 'الاشتراكات', not p_self);
end $function$;
revoke all on function public.owner_activity_srv(text, text, text, text, text, numeric, int, text, boolean) from public, authenticated;
grant execute on function public.owner_activity_srv(text, text, text, text, text, numeric, int, text, boolean) to anon, service_role;

-- card refunds: the line is written here; the phone notice, with the names, comes from tap-refunds (refundNews), so there is one notice and not two
create or replace function private.tap_refund_activity() returns trigger language plpgsql security definer set search_path to 'public', 'private' as $function$
begin
  if new.status = 'done' or new.status = 'failed' or (new.status = 'processing' and new.tap_status is not null) then
    perform private.owner_activity_add('tap:' || new.id || ':' || new.status, case new.status when 'done' then 'refund' when 'failed' then 'refund_failed' else 'refund_wait' end,
      new.requested_by_name, coalesce(new.customer_name, new.customer_phone), new.amount, null, new.reason, 'الكارت', false);
  end if;
  return new;
exception when others then return new;   -- the record of a refund must never stop the refund
end $function$;
create trigger tap_refund_activity after update of status, tap_status on private.tap_refunds for each row execute function private.tap_refund_activity();

-- Telegram said «a request needs approval» for every new row; a refund that staff made by themselves is not a request
do $fix$
declare d text := pg_get_functiondef('private.tap_refund_alert'::regproc);
begin
  d := replace(d, E'  if tg_op = ''INSERT'' then\n', E'  if tg_op = ''INSERT'' and new.status <> ''pending'' then return new; end if;\n  if tg_op = ''INSERT'' then\n');
  execute d;
end $fix$;
