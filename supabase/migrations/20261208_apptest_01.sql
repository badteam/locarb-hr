-- Pilot test of the new subscription system by the four call-centre staff ("تجربة النظام الجديد").
-- Page: /app-test in the HR app, with a button in the portal. Badr asked for it 2026-12-08.
-- Additive only: two new tables, four RPCs, one portal button. No existing table is changed.
-- Tables have RLS on and NO policies: everything goes through the RPCs below.

create table if not exists public.app_test_testers (
  employee_id uuid primary key references public.employees(id),
  sort int not null default 0,
  ready_at timestamptz                                -- when the tester pressed his own name on the welcome screen
);

create table if not exists public.app_test_runs (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.app_test_testers(employee_id),
  sort int not null default 0,
  plan_cat text not null,                             -- خسارة وزن / فتنس / …
  plan_name text not null,
  duration_key text not null check (duration_key in ('d1','w1','w2','nw','nf')),
  expected_price numeric(10,3),                       -- null = by the grams table (custom plan)
  meals int not null default 0,
  snacks int not null default 0,
  pay_method text not null,                           -- which payment method this run must use
  customer_phone text,                                -- the test customer's mobile
  data jsonb not null default '{}'::jsonb,            -- {f: readings, c: checks y/n, n: fail notes, q: AI questions+answers, m: comments}
  ok_count int not null default 0,
  bad_count int not null default 0,
  left_count int,
  stop_fail boolean not null default false,           -- a "blocks the launch" check failed
  status text not null default 'todo' check (status in ('todo','doing','done')),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists app_test_runs_emp_idx on public.app_test_runs(employee_id, sort);

alter table public.app_test_testers enable row level security;
alter table public.app_test_runs enable row level security;

-- 'admin' for owners, 'tester' for the four, null for everyone else
create or replace function private.app_test_role() returns text
language sql stable security definer set search_path = public as $$
  select case
    when private.is_owner() then 'admin'
    when exists (select 1 from app_test_testers t join employees e on e.id = t.employee_id
                 where e.user_id = auth.uid() and e.active) then 'tester'
  end
$$;

-- everything the page needs in one call. Testers see the four names with progress, and only their own runs.
create or replace function public.app_test_state() returns json
language plpgsql stable security definer set search_path = public as $$
declare r text := private.app_test_role(); me uuid; my_name text;
begin
  if r is null then return null; end if;
  select id, coalesce(nullif(btrim(name_ar), ''), full_name) into me, my_name from employees where user_id = auth.uid() and active;
  return json_build_object(
    'role', r,
    'me', json_build_object('employee_id', me, 'name', my_name),
    'testers', (select coalesce(json_agg(x order by x.sort), '[]'::json) from (
        select t.employee_id, t.sort, coalesce(nullif(btrim(e.name_ar), ''), e.full_name) as name, t.ready_at,
               (select count(*) from app_test_runs u where u.employee_id = t.employee_id) as total,
               (select count(*) from app_test_runs u where u.employee_id = t.employee_id and u.status = 'done') as done,
               (select count(*) from app_test_runs u where u.employee_id = t.employee_id and u.status = 'doing') as doing,
               (select coalesce(sum(u.bad_count), 0) from app_test_runs u where u.employee_id = t.employee_id) as bad,
               (select count(*) from app_test_runs u where u.employee_id = t.employee_id and u.stop_fail) as stops,
               (select max(u.updated_at) from app_test_runs u where u.employee_id = t.employee_id and u.status <> 'todo') as last_at
        from app_test_testers t join employees e on e.id = t.employee_id) x),
    'runs', (select coalesce(json_agg(to_json(u) order by u.employee_id, u.sort), '[]'::json)
             from app_test_runs u where r = 'admin' or u.employee_id = me)
  );
end $$;

-- the tester presses his own name on the welcome screen
create or replace function public.app_test_ready() returns void
language sql security definer set search_path = public as $$
  update app_test_testers t set ready_at = coalesce(t.ready_at, now())
  from employees e where e.id = t.employee_id and e.user_id = auth.uid() and e.active
$$;

-- a tester saves his own run (nobody can write somebody else's run, owners included)
create or replace function public.app_test_save(p_run uuid, p_data jsonb, p_phone text, p_ok int, p_bad int, p_left int, p_stop boolean, p_done boolean)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid;
begin
  select id into me from employees where user_id = auth.uid() and active;
  if me is null then raise exception 'not allowed'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or octet_length(p_data::text) > 200000 then raise exception 'bad data'; end if;
  update app_test_runs set
    data = p_data,
    customer_phone = nullif(left(btrim(coalesce(p_phone, '')), 20), ''),
    ok_count = greatest(coalesce(p_ok, 0), 0), bad_count = greatest(coalesce(p_bad, 0), 0), left_count = p_left,
    stop_fail = coalesce(p_stop, false),
    status = case when p_done then 'done' else 'doing' end,
    started_at = coalesce(started_at, now()),
    finished_at = case when p_done then coalesce(finished_at, now()) else null end,
    updated_at = now()
  where id = p_run and employee_id = me;
  if not found then raise exception 'not allowed'; end if;
end $$;

revoke all on function public.app_test_state() from public, anon;
revoke all on function public.app_test_ready() from public, anon;
revoke all on function public.app_test_save(uuid, jsonb, text, int, int, int, boolean, boolean) from public, anon;
grant execute on function public.app_test_state() to authenticated;
grant execute on function public.app_test_ready() to authenticated;
grant execute on function public.app_test_save(uuid, jsonb, text, int, int, int, boolean, boolean) to authenticated;

-- the four testers = everyone on the call-centre role
insert into public.app_test_testers(employee_id, sort)
select e.id, row_number() over (order by e.full_name)
from public.employees e join public.roles r on r.id = e.role_id
where r.name = 'كول سنتر' and e.active
on conflict (employee_id) do nothing;

-- the tasks: every active plan x duration (30), dealt round-robin to the four, payment methods rotating
with t as (select employee_id, row_number() over (order by sort) - 1 as rn, count(*) over () as n from public.app_test_testers),
c as (
  select v.*, row_number() over () - 1 as i from (values
    ('خسارة وزن','يوم واحد','d1',9::numeric,3,2),
    ('فتنس','وجبتين وسناك','w1',47,2,1),
    ('خسارة وزن','وجبتين و2 سناك','nf',109,2,2),
    ('فتنس','4 وجبات و2 سناك','w2',109,4,2),
    ('دعم إبر التنحيف','الباقة الشهرية للسيدات','nf',95,2,1),
    ('خسارة وزن','وجبتين وسناك بدون ويك إند','nw',85,2,1),
    ('فتنس','3 وجبات و2 سناك','w1',75,3,2),
    ('ضخامة','3 وجبات و2 سناك','nf',179,3,2),
    ('خسارة وزن','3 وجبات و2 سناك','w2',88,3,2),
    ('فتنس','وجبتين و2 سناك','nf',129,2,2),
    ('دعم إبر التنحيف','الباقة الشهرية للرجال','nf',99,2,1),
    ('فتنس','4 وجبات وسناك','w1',77,4,1),
    ('خسارة وزن','وجبتين و2 سناك','w1',49,2,2),
    ('فتنس','وجبتين وسناك بدون ويك إند','nw',99,2,1),
    ('ضخامة','4 وجبات و2 سناك','nf',212,4,2),
    ('خسارة وزن','3 وجبات وسناك بدون ويك إند','nw',99,3,1),
    ('فتنس','وجبتين وسناك','w2',65,2,1),
    ('خسارة وزن','3 وجبات و2 سناك','nf',129,3,2),
    ('فتنس','4 وجبات و2 سناك','w1',79,4,2),
    ('خطة مخصصة','وجبات غير محدودة بالجرامات','w1',null,0,0),
    ('خسارة وزن','وجبتين و2 سناك','w2',77,2,2),
    ('فتنس','3 وجبات و2 سناك','nf',159,3,2),
    ('فتنس','وجبتين و2 سناك','w1',59,2,2),
    ('فتنس','4 وجبات وسناك','w2',103,4,1),
    ('خسارة وزن','3 وجبات و2 سناك','w1',59,3,2),
    ('فتنس','وجبتين وسناك','nf',119,2,1),
    ('فتنس','3 وجبات و2 سناك','w2',95,3,2),
    ('فتنس','4 وجبات وسناك','nf',169,4,1),
    ('فتنس','وجبتين و2 سناك','w2',83,2,2),
    ('فتنس','4 وجبات و2 سناك','nf',179,4,2)
  ) as v(cat, name, dur, price, meals, snacks)
)
insert into public.app_test_runs(employee_id, sort, plan_cat, plan_name, duration_key, expected_price, meals, snacks, pay_method)
select t.employee_id, c.i, c.cat, c.name, c.dur, c.price, c.meals, c.snacks,
       (array['كي نت','فيزا','كاش (تفعيل من الإدارة)','ماستركارد','رابط دفع','كي نت: خلّيها تفشل مرة وبعدين ادفع صح'])[1 + ((c.i + c.i / 4) % 6)::int]
from c join t on t.rn = c.i % t.n
where not exists (select 1 from public.app_test_runs);

-- portal button
insert into public.portal_apps(key, name, url, icon, sort_order, active)
values ('apptest', 'تجربة النظام الجديد', 'https://badteam.github.io/locarb-hr/app-test', 'shield', 8, true)
on conflict (key) do nothing;
