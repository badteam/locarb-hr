-- Phone notifications (Web Push) for the saved-to-home-screen app, staff messages from management,
-- and shift reminders from the roster. VAPID keys + the push token live in private.app_secrets
-- ('vapid_public', 'vapid_private', 'push_token'), never in the code.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  admin_alerts boolean not null default true,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  failures int not null default 0
);
create index if not exists push_subs_emp on public.push_subscriptions(employee_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists "own push subs" on public.push_subscriptions;
create policy "own push subs" on public.push_subscriptions for select to authenticated
  using (employee_id = (select private.current_employee_id()));

create or replace function public.vapid_public_key()
returns text language sql stable security definer set search_path = private as $$
  select value from private.app_secrets where key = 'vapid_public'
$$;

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_ua text default null)
returns void language plpgsql security definer set search_path = public, private as $$
declare me uuid := private.current_employee_id();
begin
  if me is null then raise exception 'not an active employee'; end if;
  insert into push_subscriptions(employee_id, endpoint, p256dh, auth, user_agent)
  values (me, p_endpoint, p_p256dh, p_auth, left(p_ua, 300))
  on conflict (endpoint) do update set employee_id = me, p256dh = excluded.p256dh, auth = excluded.auth,
    user_agent = excluded.user_agent, failures = 0;
end $$;

create or replace function public.remove_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = public, private as $$
  delete from push_subscriptions where endpoint = p_endpoint and employee_id = private.current_employee_id()
$$;

create or replace function public.set_push_admin_alerts(p_endpoint text, p_on boolean)
returns void language sql security definer set search_path = public, private as $$
  update push_subscriptions set admin_alerts = p_on where endpoint = p_endpoint and employee_id = private.current_employee_id()
$$;

grant execute on function public.vapid_public_key(), public.save_push_subscription(text, text, text, text),
  public.remove_push_subscription(text), public.set_push_admin_alerts(text, boolean) to authenticated;

-- who a notification reaches: its employee, or (for HR / permission notifications inside this app) the people
-- holding that permission who left "management alerts" on
create or replace function public.push_targets(p_ids uuid[])
returns table(notification_id uuid, subscription_id uuid, endpoint text, p256dh text, auth text, lang text,
              kind text, params jsonb, title text, body text, link text)
language sql stable security definer set search_path = public, private as $$
  with n as (select * from notifications where id = any(p_ids)),
  rcpt as (
    select n.id as nid, n.employee_id as emp, false as admin from n where n.employee_id is not null
    union
    select n.id, e.id, true from n join employees e on e.active
      left join roles r on r.id = e.role_id
    where n.employee_id is null
      and coalesce(n.link, '') ~ '^/(attendance|employees|corrections|documents|leaves|overtime|inventory|branch|transactions|maintenance|smart-upload|dashboard|payroll|notices|roster|cvs)'
      and ((n.for_hr and (e.app_role = 'admin' or 'manage_documents' = any(coalesce(r.permissions, '{}'))))
        or (n.audience_perm is not null and (e.app_role = 'admin' or n.audience_perm = any(coalesce(r.permissions, '{}'))))))
  select n.id, s.id, s.endpoint, s.p256dh, s.auth, coalesce(e.language, 'ar'), n.kind, n.params, n.title, n.body, n.link
  from rcpt join n on n.id = rcpt.nid
  join employees e on e.id = rcpt.emp
  join push_subscriptions s on s.employee_id = rcpt.emp and (not rcpt.admin or s.admin_alerts)
$$;
revoke all on function public.push_targets(uuid[]) from public, anon, authenticated;
grant execute on function public.push_targets(uuid[]) to service_role;

create or replace function public.push_result(p_sub uuid, p_ok boolean, p_gone boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_gone then delete from push_subscriptions where id = p_sub;
  elsif p_ok then update push_subscriptions set last_ok_at = now(), failures = 0 where id = p_sub;
  else update push_subscriptions set failures = failures + 1 where id = p_sub;
       delete from push_subscriptions where id = p_sub and failures >= 20;
  end if;
end $$;
revoke all on function public.push_result(uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.push_result(uuid, boolean, boolean) to service_role;

-- every new notification is handed to the push-send function in one batch per statement (async, never blocks)
create or replace function private.notify_push()
returns trigger language plpgsql security definer set search_path = public, private as $$
declare ids uuid[]; tok text;
begin
  select array_agg(id) into ids from new_rows where employee_id is not null or coalesce(link, '') like '/%';
  if ids is null then return null; end if;
  if not exists (select 1 from push_subscriptions limit 1) then return null; end if;
  select value into tok from private.app_secrets where key = 'push_token';
  if tok is null then return null; end if;
  perform net.http_post(
    url := 'https://kuvccaqlyyskuvwoykbs.supabase.co/functions/v1/push-send',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-token', tok),
    body := jsonb_build_object('ids', ids), timeout_milliseconds := 20000);
  return null;
exception when others then return null;   -- a push problem must never stop the notification itself
end $$;
drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push after insert on public.notifications
  referencing new table as new_rows for each statement execute function private.notify_push();

-- messages from management: written once, translated to the 4 staff languages, delivered as notifications
create table if not exists public.staff_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid references public.employees(id),
  body text not null,
  translations jsonb not null default '{}'::jsonb,
  audience text not null check (audience in ('all','branch','people')),
  branch_id uuid references public.branches(id),
  recipients int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.staff_messages enable row level security;
drop policy if exists "roster managers read messages" on public.staff_messages;
create policy "roster managers read messages" on public.staff_messages for select to authenticated using (private.has_perm('manage_roster'));

create or replace function public.send_staff_message(p_body text, p_tr jsonb, p_audience text, p_branch uuid default null, p_people uuid[] default null)
returns json language plpgsql security definer set search_path = public, private as $$
declare me employees; m uuid; n int;
begin
  select * into me from employees where id = private.current_employee_id();
  if me.id is null or not private.has_perm('manage_roster') then raise exception 'not allowed'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'empty message'; end if;
  if p_audience = 'branch' and not private.perm_on_branch('manage_roster', p_branch) then raise exception 'not allowed'; end if;
  insert into staff_messages(sender_id, body, translations, audience, branch_id) values (me.id, trim(p_body), coalesce(p_tr, '{}'::jsonb), p_audience, p_branch)
  returning id into m;
  insert into notifications(employee_id, title, body, link, kind, params)
  select e.id, 'رسالة من الإدارة', trim(p_body), '/notifications', 'message',
         jsonb_build_object('text', trim(p_body), 'tr', coalesce(p_tr, '{}'::jsonb), 'msg_id', m, 'from', me.full_name)
  from employees e
  where e.active and e.id <> me.id and e.user_id is not null
    and case p_audience when 'all' then private.perm_on_branch('manage_roster', e.branch_id)
                        when 'branch' then e.branch_id = p_branch
                                        or exists (select 1 from roster_days r where r.employee_id = e.id and r.branch_id = p_branch and r.kind = 'work'
                                                   and r.day = (now() at time zone 'Asia/Kuwait')::date)
                        when 'people' then e.id = any(p_people) and private.perm_on_branch('manage_roster', e.branch_id)
                        else false end;
  get diagnostics n = row_count;
  update staff_messages set recipients = n where id = m;
  return json_build_object('id', m, 'recipients', n);
end $$;

create or replace function public.staff_message_reads(p_id uuid)
returns table(employee_id uuid, full_name text, branch_id uuid, read_at timestamptz)
language sql stable security definer set search_path = public, private as $$
  select e.id, e.full_name, e.branch_id, n.read_at
  from notifications n join employees e on e.id = n.employee_id
  where private.has_perm('manage_roster') and n.kind = 'message' and n.params->>'msg_id' = p_id::text
  order by n.read_at nulls first, e.full_name
$$;

create or replace function public.staff_message_counts(p_ids uuid[])
returns table(msg_id uuid, total int, read int)
language sql stable security definer set search_path = public, private as $$
  select (n.params->>'msg_id')::uuid, count(*)::int, count(n.read_at)::int
  from notifications n
  where private.has_perm('manage_roster') and n.kind = 'message' and n.params->>'msg_id' = any(select x::text from unnest(p_ids) x)
  group by 1
$$;
grant execute on function public.send_staff_message(text, jsonb, text, uuid, uuid[]), public.staff_message_reads(uuid), public.staff_message_counts(uuid[]) to authenticated;

-- shift reminders from the published roster (every 5 minutes): ~15 min before the start, 15+ min late with no punch,
-- and 20+ min after the end still checked in. Each one at most once per employee per day.
create table if not exists private.shift_reminders_sent (
  employee_id uuid not null, day date not null, kind text not null, at timestamptz not null default now(),
  primary key (employee_id, day, kind)
);

create or replace function private.shift_reminders()
returns int language plpgsql security definer set search_path = public, private as $$
declare r record; n int := 0; k text; s_ts timestamptz; e_ts timestamptz; today date := (now() at time zone 'Asia/Kuwait')::date;
begin
  for r in
    select rd.*, b.name as bname, b.name_en as bname_en
    from roster_days rd
    join employees e on e.id = rd.employee_id and e.active and e.user_id is not null and coalesce(e.punch_mode, 'any') <> 'device'
    join roster_months m on m.month = date_trunc('month', rd.day)::date and m.published_at is not null
    left join branches b on b.id = rd.branch_id
    where rd.kind = 'work' and rd.day between today - 1 and today + 1
      and not exists (select 1 from leave_requests l where l.employee_id = rd.employee_id and l.status = 'approved' and rd.day between l.start_date and l.end_date)
  loop
    s_ts := (r.day + r.start_time) at time zone 'Asia/Kuwait';
    e_ts := (r.day + r.end_time + case when r.end_time <= r.start_time then interval '1 day' else interval '0' end) at time zone 'Asia/Kuwait';
    k := null;
    if now() between s_ts - interval '20 minutes' and s_ts - interval '5 minutes'
       and not exists (select 1 from attendance a where a.employee_id = r.employee_id and a.check_in_at > s_ts - interval '3 hours') then
      k := 'shift_soon';
    elsif now() between s_ts + interval '15 minutes' and s_ts + interval '90 minutes'
       and not exists (select 1 from attendance a where a.employee_id = r.employee_id and a.check_in_at > s_ts - interval '3 hours') then
      k := 'shift_late';
    elsif now() between e_ts + interval '20 minutes' and e_ts + interval '3 hours'
       and exists (select 1 from attendance a where a.employee_id = r.employee_id and a.check_out_at is null and a.check_in_at > s_ts - interval '3 hours') then
      k := 'shift_out';
    end if;
    if k is not null then
      insert into private.shift_reminders_sent(employee_id, day, kind) values (r.employee_id, r.day, k) on conflict do nothing;
      if found then
        insert into notifications(employee_id, title, body, link, kind, params)
        values (r.employee_id,
          case k when 'shift_soon' then 'دوامك قرب يبدأ' when 'shift_late' then 'ما بصمت حضور' else 'لا تنسى تبصم انصراف' end,
          case k when 'shift_soon' then 'دوامك الساعة ' || to_char(r.start_time, 'HH24:MI') || ' في ' || coalesce(r.bname, '')
                 when 'shift_late' then 'دوامك بدأ الساعة ' || to_char(r.start_time, 'HH24:MI') || ' وما فيه بصمة حضور'
                 else 'دوامك خلص الساعة ' || to_char(r.end_time, 'HH24:MI') end,
          '/', k, jsonb_build_object('time', to_char(case when k = 'shift_out' then r.end_time else r.start_time end, 'HH24:MI'),
                                     'branch', r.bname, 'branch_en', r.bname_en));
        n := n + 1;
      end if;
    end if;
  end loop;
  delete from private.shift_reminders_sent where day < today - 7;
  return n;
end $$;

select cron.unschedule('shift-reminders') where exists (select 1 from cron.job where jobname = 'shift-reminders');
select cron.schedule('shift-reminders', '*/5 * * * *', 'select private.shift_reminders()');

-- push secrets are created inside the system, never typed or shown anywhere:
-- the token here, the VAPID key pair by the push-send function on its first run (stored through ensure_vapid)
insert into private.app_secrets(key, value)
select 'push_token', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
where not exists (select 1 from private.app_secrets where key = 'push_token');

create or replace function public.ensure_vapid(p_pub text, p_priv text)
returns boolean language plpgsql security definer set search_path = private, public as $$
begin
  if exists (select 1 from private.app_secrets where key = 'vapid_public') then return false; end if;
  insert into private.app_secrets(key, value) values ('vapid_public', p_pub), ('vapid_private', p_priv);
  return true;
end $$;
revoke all on function public.ensure_vapid(text, text) from public, anon, authenticated;
grant execute on function public.ensure_vapid(text, text) to service_role;
