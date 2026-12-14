-- Owners don't punch (Badr, Dec 14). Owners = employees.app_role = 'admin' (private.is_owner()), today:
-- Badr, Abdullah Al-Failakawi, Abdullah Al-Juwaisri.
-- 1) Keep owners out of every attendance check: missed punches, shift reminders, absence board, "no punch" notices,
--    overtime / short hours.
-- 2) Lock owner accounts: only an owner can switch an owner row to another login, deactivate it, change its
--    phone/email, or delete it. Before this, HR (manage_employees) could move an owner's login to themselves.
-- 3) owner_today(): the owners' «لوحة اليوم» data. Owners only, checked here in the database.
-- 4) Close the 60 old "missed punch" rows that were opened for owners.

-- small helper: patch one function's current definition, failing loudly if the text isn't there exactly once
create or replace function private._patch_fn(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_fn); n int;
begin
  n := (length(d) - length(replace(d, p_old, ''))) / length(p_old);
  if n <> 1 then raise exception 'patch % : expected 1 match, found %', p_fn, n; end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1) attendance checks skip owners
select private._patch_fn('private.detect_missed_punches(date)',
  'where e.active' || chr(10),
  'where e.active and e.app_role is distinct from ''admin''' || chr(10));

select private._patch_fn('private.shift_reminders()',
  'join employees e on e.id = rd.employee_id and e.active',
  'join employees e on e.id = rd.employee_id and e.active and e.app_role is distinct from ''admin''');

select private._patch_fn('public.attendance_days(uuid,date,date)',
  'from employees e where e.active and (p_branch',
  'from employees e where e.active and e.app_role is distinct from ''admin'' and (p_branch');

select private._patch_fn('public.notify_no_punch(uuid[],date)',
  '    continue when exists (select 1 from attendance where employee_id = e and work_date = p_date);',
  '    continue when exists (select 1 from employees x where x.id = e and x.app_role = ''admin'');' || chr(10) ||
  '    continue when exists (select 1 from attendance where employee_id = e and work_date = p_date);');

select private._patch_fn('private.recompute_day_hours(uuid,date)',
  '  if e.id is null then return; end if;',
  '  if e.id is null or e.app_role = ''admin'' then return; end if;');

drop function private._patch_fn(regprocedure, text, text);

-- 2) owner accounts stay with the owners
create or replace function private.guard_employee_role()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare basic uuid;
begin
  if auth.uid() is null or private.is_owner() then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    if old.app_role = 'admin' then raise exception 'only the owner can change roles'; end if;
    return old;
  end if;
  -- making someone owner, or touching the owner's own account (login, active, phone, email, role), stays with the owner
  if new.app_role = 'admin' or (tg_op = 'UPDATE' and old.app_role = 'admin' and (
       new.app_role is distinct from old.app_role or new.role_id is distinct from old.role_id
       or new.user_id is distinct from old.user_id or new.active is distinct from old.active
       or new.phone is distinct from old.phone or new.email is distinct from old.email)) then
    raise exception 'only the owner can change roles';
  end if;
  if private.has_perm('manage_roles') then return new; end if;
  if tg_op = 'INSERT' then
    select id into basic from roles where name = 'موظف' limit 1;
    new.role_id := basic;
  elsif new.role_id is distinct from old.role_id then
    raise exception 'only the owner can change roles';
  end if;
  return new;
end $function$;

drop trigger if exists trg_guard_employee_role on public.employees;
create trigger trg_guard_employee_role before insert or update or delete on public.employees
  for each row execute function private.guard_employee_role();

-- 3) owners' «لوحة اليوم»
create or replace function public.owner_today()
 returns json language plpgsql stable security definer set search_path to 'public', 'private'
as $function$
declare
  today date := (now() at time zone 'Asia/Kuwait')::date;
  last_sale date := (select max(sale_date) from sales_daily);
  last_cash date := (select max(period_to) from cashier_sales);
  res json;
begin
  if not private.is_owner() then raise exception 'owners only' using errcode = '42501'; end if;

  with days as (select * from public.attendance_days(null, today, today)),
  sales as (
    select b.name, sum(s.net_sales) as net, sum(s.order_count) as orders,
      (select sum(p.net_sales) from sales_daily p where p.branch_id = s.branch_id and p.sale_date = last_sale - 7) as last_week
    from sales_daily s join branches b on b.id = s.branch_id
    where s.sale_date = last_sale group by s.branch_id, b.name),
  alerts as (
    select a.kind, a.severity, a.title, a.body, a.link, a.created_at, b.name as branch
    from monitor_alerts a left join branches b on b.id = a.branch_id
    where a.created_at > now() - interval '48 hours' and a.severity in ('high', 'warn')
    order by (a.severity = 'high') desc, a.created_at desc limit 12),
  voids as (
    select c.cashier, b.name as branch, c.void_amount, c.void_qty, c.return_amount, c.discount_amount, c.net_sales
    from cashier_sales c left join branches b on b.id = c.branch_id
    where c.period_to = last_cash and (coalesce(c.void_amount, 0) + coalesce(c.return_amount, 0)) > 0
    order by coalesce(c.void_amount, 0) + coalesce(c.return_amount, 0) desc limit 5),
  outside as (
    select e.full_name, b.name as branch, a.check_in_at
    from attendance a join employees e on e.id = a.employee_id left join branches b on b.id = a.branch_id
    where a.work_date = today and a.inside_geofence = false and e.app_role is distinct from 'admin'
    order by a.check_in_at desc limit 10)
  select json_build_object(
    'today', today,
    'staff', json_build_object(
      'present', (select count(*) from days where status = 'present'),
      'late', (select count(*) from days where status = 'present' and late_minutes > 0),
      'absent', (select count(*) from days where status = 'absent'),
      'not_started', (select count(*) from days where status = 'not_started'),
      'off', (select count(*) from days where status in ('off', 'leave')),
      'outside', (select count(*) from days where outside)),
    'pending', json_build_object(
      'leaves', (select count(*) from leave_requests where status = 'pending'),
      'corrections', (select count(*) from punch_corrections where status = 'pending'),
      'overtime', (select count(*) from overtime_entries where status = 'pending'),
      'missed', (select count(*) from missed_punches m join employees e on e.id = m.employee_id where not m.resolved and e.app_role is distinct from 'admin')),
    'sales_day', last_sale,
    'sales', coalesce((select json_agg(s order by s.net desc) from sales s), '[]'),
    'secret', json_build_object(
      'alerts', coalesce((select json_agg(a) from alerts a), '[]'),
      'alerts_48h', (select count(*) from monitor_alerts where created_at > now() - interval '48 hours' and severity in ('high', 'warn')),
      'voids_week', last_cash,
      'voids', coalesce((select json_agg(v) from voids v), '[]'),
      'outside', coalesce((select json_agg(o) from outside o), '[]'),
      'corrections_today', (select count(*) from punch_corrections where created_at >= today::timestamp at time zone 'Asia/Kuwait'))
  ) into res;
  return res;
end $function$;

revoke all on function public.owner_today() from public, anon;
grant execute on function public.owner_today() to authenticated;

-- 4) old missed punches opened for owners
update public.missed_punches m set resolved = true
from public.employees e where e.id = m.employee_id and e.app_role = 'admin' and not m.resolved;
