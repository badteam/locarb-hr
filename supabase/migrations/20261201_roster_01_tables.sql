-- Staff roster (دوام الموظفين): one row per employee per day. When a day has a roster row it decides
-- that day's branch (and so the GPS geofence), the hours, and whether it is a work day. Days without a row
-- fall back to the employee profile exactly as before, so nothing changes for anyone until a roster is filled.

insert into permission_catalog(key, label, sort_order, app)
values ('manage_roster', 'جدول دوام الموظفين (الروستر) وإرسال رسائل للموظفين', 4, 'hr')
on conflict (key) do update set label = excluded.label;

create table if not exists public.roster_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null default 'work' check (kind in ('work','off','leave','sick')),
  start_time time,
  end_time time,
  color text not null default '#1F6B45',
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (kind <> 'work' or (start_time is not null and end_time is not null))
);

create table if not exists public.roster_days (
  employee_id uuid not null references public.employees(id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('work','off','leave','sick')),
  branch_id uuid references public.branches(id),
  start_time time,
  end_time time,
  template_id uuid references public.roster_templates(id) on delete set null,
  covers_employee_id uuid references public.employees(id) on delete set null,
  note text,
  updated_by uuid references public.employees(id),
  updated_at timestamptz not null default now(),
  primary key (employee_id, day),
  check (kind <> 'work' or (branch_id is not null and start_time is not null and end_time is not null))
);
create index if not exists roster_days_day on public.roster_days(day, branch_id);

-- a month is "published" once: employees see it and get one notification; later changes notify only the people changed
create table if not exists public.roster_months (
  month date primary key check (extract(day from month) = 1),
  published_at timestamptz,
  published_by uuid references public.employees(id)
);

create table if not exists public.roster_log (
  id bigserial primary key,
  employee_id uuid not null,
  day date not null,
  before jsonb,
  after jsonb,
  by_employee uuid,
  source text not null default 'roster',
  at timestamptz not null default now()
);
create index if not exists roster_log_emp on public.roster_log(employee_id, day);

alter table public.roster_templates enable row level security;
alter table public.roster_days enable row level security;
alter table public.roster_months enable row level security;
alter table public.roster_log enable row level security;

drop policy if exists "roster templates read" on public.roster_templates;
create policy "roster templates read" on public.roster_templates for select to authenticated using (true);
drop policy if exists "roster templates manage" on public.roster_templates;
create policy "roster templates manage" on public.roster_templates for all to authenticated
  using (private.has_perm('manage_roster')) with check (private.has_perm('manage_roster'));

drop policy if exists "roster months read" on public.roster_months;
create policy "roster months read" on public.roster_months for select to authenticated using (true);

-- the employee sees his own published days; roster managers / attendance viewers see their branches
drop policy if exists "roster days read" on public.roster_days;
create policy "roster days read" on public.roster_days for select to authenticated using (
  (employee_id = (select private.current_employee_id())
     and exists (select 1 from public.roster_months m where m.month = date_trunc('month', day)::date and m.published_at is not null))
  or private.perm_on_branch('manage_roster', branch_id)
  or private.perm_on_branch('manage_roster', (select e.branch_id from public.employees e where e.id = employee_id))
  or private.perm_on_branch('view_attendance', (select e.branch_id from public.employees e where e.id = employee_id))
);

drop policy if exists "roster log read" on public.roster_log;
create policy "roster log read" on public.roster_log for select to authenticated using (private.has_perm('manage_roster'));

-- starter shift templates (they can rename / add their own from the roster page)
insert into public.roster_templates(name, kind, start_time, end_time, color, sort_order)
select * from (values
  ('صباحي', 'work', time '08:00', time '16:00', '#1F6B45', 1),
  ('مسائي', 'work', time '16:00', time '00:00', '#2F5DA8', 2),
  ('ليلي', 'work', time '00:00', time '08:00', '#5B3FA0', 3),
  ('أوف', 'off', null::time, null::time, '#8A8F87', 10),
  ('إجازة', 'leave', null::time, null::time, '#B7791F', 11),
  ('مريض', 'sick', null::time, null::time, '#C53030', 12)
) v(name, kind, s, e, color, so)
where not exists (select 1 from public.roster_templates);

-- the roster row that governs a moment: the work shift whose window (3h before start .. end) holds p_at,
-- nearest start first (handles shifts that cross midnight); otherwise that local day's row (off / leave / sick)
create or replace function private.roster_at(p_emp uuid, p_at timestamptz)
returns public.roster_days language sql stable security definer set search_path = public, private as $$
  with d as (select (p_at at time zone 'Asia/Kuwait')::date as d),
  w as (
    select r.*, ((r.day + r.start_time) at time zone 'Asia/Kuwait') as s_ts,
           ((r.day + r.end_time + case when r.end_time <= r.start_time then interval '1 day' else interval '0' end) at time zone 'Asia/Kuwait') as e_ts
    from public.roster_days r, d
    where r.employee_id = p_emp and r.day between d.d - 1 and d.d + 1 and r.kind = 'work')
  select x.employee_id, x.day, x.kind, x.branch_id, x.start_time, x.end_time, x.template_id, x.covers_employee_id, x.note, x.updated_by, x.updated_at
  from (
    select w.employee_id, w.day, w.kind, w.branch_id, w.start_time, w.end_time, w.template_id, w.covers_employee_id, w.note, w.updated_by, w.updated_at,
           0 as pri, abs(extract(epoch from p_at - w.s_ts)) as dist
    from w where p_at between w.s_ts - interval '3 hours' and w.e_ts + interval '3 hours'
    union all
    select r.*, 1, 0 from public.roster_days r, d where r.employee_id = p_emp and r.day = d.d
  ) x order by x.pri, x.dist limit 1
$$;

-- the roster row of one calendar day (null when the day has none)
create or replace function private.roster_on(p_emp uuid, p_day date)
returns public.roster_days language sql stable security definer set search_path = public as $$
  select * from public.roster_days where employee_id = p_emp and day = p_day
$$;

-- expected minutes of a roster work row
create or replace function private.roster_minutes(r public.roster_days)
returns int language sql immutable as $$
  select case when r.kind = 'work' and r.start_time is not null then
    ((extract(epoch from (r.end_time - r.start_time)) / 60)::int + 1440) % 1440 end
$$;
