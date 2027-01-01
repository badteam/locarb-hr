-- 1 Jan 2027 — «مهام الشفت»: shift tasks after the punch, first as a TEST copy for Sabah Al-Salem.
-- Badr, 1 Jan: «يلا نبتدي ونطبق. نعمل تيست والسيناريو كله عشان افهم منار واحمد ... هيبقى احمد ومنار هم المفتشين».
-- He tried the test page (artifact) and said «جربتها، تمام».
--
-- What this adds (additive only, no existing table, function or trigger is changed):
--   * task lists per branch + shift + role (shift_task_templates), seeded for Sabah Al-Salem
--   * the day's tasks (shift_task_runs), alerts (shift_task_alerts)
--   * TEST people and TEST punches (shift_task_people, shift_task_punches): invented names, never employees or attendance
--   * RPCs the page /shift-tasks uses. Every RPC here refuses mode 'live' for now.
--   * permission «shift_tasks_inspect» (no role gets it here) and a private photo bucket «shift-tasks»
-- Nothing reads attendance, nothing is sent to staff, no trigger is added. Going live is a later migration on Badr's yes:
--   a trigger on attendance (branch from attendance.branch_id) calling private.st_rebalance, and a cron for the
--   30-minute absence check and the night clean.
--
-- Rules (agreed with Badr, see the design doc):
--   1. Tasks belong to branch + shift + role, not to a person. Whoever punches in a branch gets that branch's tasks.
--   2. Tasks are split only among those present, and re-split on every punch in or out, so an absence never leaves a task.
--   3. 30 minutes after the shift starts, a missing rostered person is an alert for the supervisor (the count if no roster).
--   4. At most 5 tasks a person; what does not fit stays with nobody and is an alert for the supervisor.
--   5. Night shift: one extra cleaning item each at the quiet hour.
--   6. Ticks are checked here, not only on the phone: temperature from a number list, a reason when out of range,
--      OK/problem with a reason, counts, a photo where the rule asks for one, a reason before leaving with tasks open,
--      and the next shift's note on a task the previous shift left.
-- Rollback: 20270101_shift_tasks_test_ROLLBACK.sql

-- ---------- tables ----------
create table if not exists public.shift_task_templates (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  shift_key text not null check (shift_key in ('M','E')),          -- M morning, E evening/night
  role_key text not null check (role_key in ('c','a','f','s','n')), -- cashier, assistant chef, chef, supervisor, night clean
  code text not null,
  kind text not null check (kind in ('check','temp','okbad','count')),
  photo_rule text not null default 'no' check (photo_rule in ('always','random','ifbad','no')),
  title jsonb not null,                                           -- {ar,en,hi,ne}
  cfg jsonb not null default '{}'::jsonb,                         -- temp: {eq:[{n:{..},min,max,ok_min,ok_max}]}, okbad: {list,count}, count: {items:[{..}]}
  is_end boolean not null default false,                          -- end-of-shift task: never carried to the next shift
  no_carry boolean not null default false,
  min_secs int not null default 60,                               -- usual time; a tick under 1/6 of it is «fast» for inspectors
  sort int not null default 0,
  active boolean not null default true,
  unique (branch_id, shift_key, code)
);

create table if not exists public.shift_task_people (              -- TEST people only
  key text primary key,
  name text not null,
  role_key text not null check (role_key in ('c','a','f','s')),
  shift_key text not null check (shift_key in ('M','E')),
  home text not null,                                             -- home branch name, for «covering from»
  branch_id uuid not null references public.branches(id),        -- the branch whose roster lists them
  lang text not null default 'ar' check (lang in ('ar','en','hi','ne')),
  rostered boolean not null default true
);

create table if not exists public.shift_task_punches (             -- TEST punches only
  id bigint generated always as identity primary key,
  mode text not null default 'test' check (mode = 'test'),
  person text not null references public.shift_task_people(key),
  branch_id uuid not null references public.branches(id),         -- the branch punched at
  work_date date not null,
  shift_key text not null check (shift_key in ('M','E')),
  in_at timestamptz not null,
  out_at timestamptz,
  out_reason int,
  unique (mode, person, work_date, shift_key)
);

create table if not exists public.shift_task_runs (
  id uuid primary key default gen_random_uuid(),
  mode text not null check (mode in ('test','live')),
  branch_id uuid not null references public.branches(id),
  work_date date not null,
  shift_key text not null check (shift_key in ('M','E')),
  template_id uuid not null references public.shift_task_templates(id),
  role_key text not null,
  sort int not null default 0,
  person text,                          -- test: shift_task_people.key; live (later): employees.id::text
  done_by text,
  done_at timestamptz,
  data jsonb,
  photo_path text,
  secs int,
  carried boolean not null default false,
  prev_reason int,
  prev_by text,
  left_reason int,
  left_by text,
  closed boolean not null default false, -- left open at the end of the shift: nobody else takes it, it goes to the next shift
  inspect jsonb,                        -- {ok, by, at} from Manar / Ahmed on a round
  unique (mode, branch_id, work_date, shift_key, template_id)
);
create index if not exists shift_task_runs_day_idx on public.shift_task_runs (mode, branch_id, work_date, shift_key, role_key);

create table if not exists public.shift_task_shifts (            -- when each shift starts and ends, per branch (Kuwait time)
  branch_id uuid not null references public.branches(id),
  shift_key text not null check (shift_key in ('M','E')),
  starts time not null,
  ends time not null,
  primary key (branch_id, shift_key)
);

create table if not exists public.shift_task_alerts (
  id bigint generated always as identity primary key,
  mode text not null check (mode in ('test','live')),
  branch_id uuid not null references public.branches(id),
  work_date date not null,
  at timestamptz not null default now(),
  level text not null default 'warn' check (level in ('warn','bad','info')),
  body text not null
);

alter table public.shift_task_templates enable row level security;
alter table public.shift_task_people enable row level security;
alter table public.shift_task_punches enable row level security;
alter table public.shift_task_runs enable row level security;
alter table public.shift_task_alerts enable row level security;
alter table public.shift_task_shifts enable row level security;
-- no policies: everything goes through the RPCs below

-- ---------- permission + photo bucket ----------
insert into public.permission_catalog(key, label, sort_order, app)
values ('shift_tasks_inspect', 'مهام الشفت: يشوف مهام الفروع والصور ويأكد عليها في الجولات (تجربة صباح السالم)', 660, 'shift_tasks')
on conflict (key) do update set label = excluded.label, sort_order = excluded.sort_order, app = excluded.app;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shift-tasks', 'shift-tasks', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
drop policy if exists "shift_tasks photos read" on storage.objects;
create policy "shift_tasks photos read" on storage.objects for select to authenticated
  using (bucket_id = 'shift-tasks' and (private.is_owner() or private.has_perm('shift_tasks_inspect')));
drop policy if exists "shift_tasks photos add" on storage.objects;
create policy "shift_tasks photos add" on storage.objects for insert to authenticated
  with check (bucket_id = 'shift-tasks' and (storage.foldername(name))[1] = 'test'
              and (private.is_owner() or private.has_perm('shift_tasks_inspect')));

-- ---------- helpers ----------
create or replace function private.st_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(private.is_owner(), false) or coalesce(private.has_perm('shift_tasks_inspect'), false)
$$;

create or replace function private.st_guard(p_mode text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_mode is distinct from 'test' then raise exception 'shift_tasks: only the test copy is open for now'; end if;
  if not private.st_admin() then raise exception 'shift_tasks: not allowed'; end if;
end $$;

-- one writer at a time per branch + day (two punches or ticks at once must not over-fill anybody)
create or replace function private.st_lock(p_mode text, p_branch uuid, p_date date) returns void
language sql security definer set search_path = public as $$
  select pg_advisory_xact_lock(hashtext('shift_tasks:' || p_mode || p_branch::text || p_date::text))
$$;

-- who is in the branch now (test: test punches; live comes later from attendance)
create or replace function private.st_present(p_mode text, p_branch uuid, p_date date, p_shift text, p_role text)
returns table (person text, in_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.person, p.in_at
    from shift_task_punches p join shift_task_people x on x.key = p.person
   where p_mode = 'test' and p.mode = 'test' and p.branch_id = p_branch and p.work_date = p_date
     and p.shift_key = p_shift and x.role_key = p_role and p.out_at is null
   order by p.in_at, p.person
$$;

-- a surprise photo on about 1 task in 4 that have the «random» rule (the page gets the answer from state())
create or replace function private.st_random(p_id uuid) returns boolean
language sql immutable as $$
  select (('x' || substr(md5(p_id::text), 1, 8))::bit(32)::bigint % 4) = 0
$$;

create or replace function private.st_ensure(p_mode text, p_branch uuid, p_date date, p_shift text)
returns void language sql security definer set search_path = public as $$
  insert into shift_task_runs (mode, branch_id, work_date, shift_key, template_id, role_key, sort)
  select p_mode, t.branch_id, p_date, t.shift_key, t.id, t.role_key, t.sort
    from shift_task_templates t
   where p_mode = 'test' and t.branch_id = p_branch and t.shift_key = p_shift and t.role_key <> 'n' and t.active
  on conflict (mode, branch_id, work_date, shift_key, template_id) do nothing
$$;

-- split the shift's tasks among those present, role by role (rules 2 and 4)
create or replace function private.st_rebalance(p_mode text, p_branch uuid, p_date date, p_shift text)
returns void language plpgsql security definer set search_path = public as $$
declare
  cap constant int := 5;
  r text; ppl text[]; rid uuid; w0 text; w1 text; l0 int; l1 int; g int;
begin
  if p_mode is distinct from 'test' then raise exception 'shift_tasks: only the test copy is open for now'; end if;
  perform private.st_ensure(p_mode, p_branch, p_date, p_shift);
  -- night clean items: whoever left hands them to the assistant chef or cashier present with the fewest
  ppl := array(select person from private.st_present(p_mode, p_branch, p_date, p_shift, 'a'))
      || array(select person from private.st_present(p_mode, p_branch, p_date, p_shift, 'c'));
  update shift_task_runs set person = null
   where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift and role_key = 'n'
     and done_at is null and person is not null and not (person = any(ppl));
  if cardinality(ppl) > 0 then
    for rid in select id from shift_task_runs where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift
                  and role_key = 'n' and person is null and done_at is null order by sort, id loop
      select u.p into w0 from unnest(ppl) with ordinality u(p, o)
       order by (select count(*) from shift_task_runs x where x.mode = p_mode and x.branch_id = p_branch and x.work_date = p_date
                   and x.shift_key = p_shift and x.role_key = 'n' and x.person = u.p), u.o limit 1;
      update shift_task_runs set person = w0 where id = rid;
    end loop;
  end if;
  for r in select distinct role_key from shift_task_runs
            where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift and role_key <> 'n' loop
    ppl := array(select person from private.st_present(p_mode, p_branch, p_date, p_shift, r));
    -- open tasks of people who are not here any more go back to the pool
    update shift_task_runs set person = null
     where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift and role_key = r
       and done_at is null and person is not null and not (person = any(ppl));
    continue when cardinality(ppl) = 0;
    -- give every open task with nobody to the least busy person present, up to the cap
    for rid in select id from shift_task_runs
                where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift and role_key = r
                  and person is null and done_at is null and not closed order by sort, id loop
      select p, l into w0, l0 from (
        select u.p, u.o, (select count(*) from shift_task_runs x where x.mode = p_mode and x.branch_id = p_branch and x.work_date = p_date
                            and x.shift_key = p_shift and x.role_key = r and x.person = u.p)::int as l
          from unnest(ppl) with ordinality u(p, o)) q order by l, o limit 1;
      exit when l0 >= cap;
      update shift_task_runs set person = w0 where id = rid and person is null;
    end loop;
    -- even out: move a task nobody started from the busiest to the least busy
    for g in 1..40 loop
      select p, l into w0, l0 from (
        select u.p, u.o, (select count(*) from shift_task_runs x where x.mode = p_mode and x.branch_id = p_branch and x.work_date = p_date
                            and x.shift_key = p_shift and x.role_key = r and x.person = u.p)::int as l
          from unnest(ppl) with ordinality u(p, o)) q order by l, o limit 1;
      select p, l into w1, l1 from (
        select u.p, u.o, (select count(*) from shift_task_runs x where x.mode = p_mode and x.branch_id = p_branch and x.work_date = p_date
                            and x.shift_key = p_shift and x.role_key = r and x.person = u.p)::int as l
          from unnest(ppl) with ordinality u(p, o)) q order by l desc, o limit 1;
      exit when l1 - l0 <= 1 or l0 >= cap;
      select id into rid from shift_task_runs
       where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift and role_key = r
         and person = w1 and done_at is null order by sort desc, id desc limit 1;
      exit when rid is null;
      update shift_task_runs set person = w0 where id = rid;
    end loop;
  end loop;
end $$;

-- ---------- RPCs the page uses (test copy) ----------
create or replace function public.shift_tasks_state(p_mode text, p_branch uuid, p_date date) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform private.st_guard(p_mode);
  return json_build_object(
    'templates', (select coalesce(json_agg(to_json(t) order by t.shift_key, t.role_key, t.sort), '[]'::json)
                    from shift_task_templates t where t.branch_id = p_branch and t.active),
    'runs', (select coalesce(json_agg(json_build_object(
                 'id', r.id, 'shift_key', r.shift_key, 'template_id', r.template_id, 'role_key', r.role_key, 'sort', r.sort,
                 'person', r.person, 'done_by', r.done_by, 'done_at', r.done_at, 'data', r.data, 'photo_path', r.photo_path,
                 'secs', r.secs, 'carried', r.carried, 'prev_reason', r.prev_reason, 'prev_by', r.prev_by,
                 'left_reason', r.left_reason, 'left_by', r.left_by, 'closed', r.closed, 'inspect', r.inspect,
                 'photo_needed', case t.photo_rule when 'always' then true when 'random' then private.st_random(r.id) else false end,
                 'fast', r.secs is not null and r.secs * 6 < t.min_secs
               ) order by r.shift_key, r.role_key, r.sort), '[]'::json)
               from shift_task_runs r join shift_task_templates t on t.id = r.template_id
              where r.mode = p_mode and r.branch_id = p_branch and r.work_date = p_date),
    'shifts', (select coalesce(json_agg(to_json(s)), '[]'::json) from shift_task_shifts s where s.branch_id = p_branch),
    'people', (select coalesce(json_agg(to_json(x) order by x.shift_key, x.role_key, x.key), '[]'::json) from shift_task_people x),
    'punches', (select coalesce(json_agg(to_json(p) order by p.in_at), '[]'::json)
                  from shift_task_punches p where p.mode = p_mode and p.branch_id = p_branch and p.work_date = p_date),
    'alerts', (select coalesce(json_agg(to_json(a) order by a.at desc, a.id desc), '[]'::json)
                 from shift_task_alerts a where a.mode = p_mode and a.branch_id = p_branch and a.work_date = p_date)
  );
end $$;

-- test only: wipe one test day
create or replace function public.shift_tasks_test_reset(p_branch uuid, p_date date) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform private.st_guard('test');
  perform private.st_lock('test', p_branch, p_date);
  delete from shift_task_runs where mode = 'test' and branch_id = p_branch and work_date = p_date;
  delete from shift_task_alerts where mode = 'test' and branch_id = p_branch and work_date = p_date;
  delete from shift_task_punches where mode = 'test' and branch_id = p_branch and work_date = p_date;
end $$;

-- test only: an invented person punches in at a branch (their home branch or another one)
create or replace function public.shift_tasks_test_punch(p_person text, p_branch uuid, p_date date, p_at timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare x shift_task_people;
begin
  perform private.st_guard('test');
  perform private.st_lock('test', p_branch, p_date);
  select * into x from shift_task_people where key = p_person;
  if x.key is null then raise exception 'shift_tasks: unknown test person'; end if;
  insert into shift_task_punches (person, branch_id, work_date, shift_key, in_at)
  values (p_person, p_branch, p_date, x.shift_key, p_at)
  on conflict (mode, person, work_date, shift_key) do nothing;
  perform private.st_rebalance('test', p_branch, p_date, x.shift_key);
end $$;

-- a tick. The checks here are the real ones: the phone cannot skip a photo or a reason.
create or replace function public.shift_tasks_tick(p_mode text, p_run uuid, p_person text, p_data jsonb, p_secs int,
                                                   p_photo text, p_at timestamptz default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  r shift_task_runs; t shift_task_templates; e jsonb; i int; v numeric; bad boolean := false;
  need_photo boolean; who text; lbl text; at_ timestamptz;
begin
  perform private.st_guard(p_mode);
  select * into r from shift_task_runs where id = p_run and mode = p_mode;
  if r.id is null then raise exception 'shift_tasks: no such task'; end if;
  perform private.st_lock(p_mode, r.branch_id, r.work_date);
  select * into r from shift_task_runs where id = p_run for update;
  if r.done_at is not null then return; end if;                     -- already done: nothing to do
  select * into t from shift_task_templates where id = r.template_id;
  if not exists (select 1 from shift_task_punches where mode = p_mode and person = p_person and branch_id = r.branch_id
                   and work_date = r.work_date and shift_key = r.shift_key and out_at is null) then
    raise exception 'shift_tasks: this person is not in the branch now';
  end if;
  -- the task's own person, or a colleague of the same role in the same shift (night items: any assistant chef or cashier)
  if r.person is distinct from p_person and not exists (
       select 1 from shift_task_people x where x.key = p_person and x.shift_key = r.shift_key
          and (x.role_key = r.role_key or (r.role_key = 'n' and x.role_key in ('a','c')))) then
    raise exception 'shift_tasks: this task belongs to another role';
  end if;
  p_data := coalesce(p_data, '{}'::jsonb);
  if t.kind = 'temp' then
    if jsonb_array_length(coalesce(p_data->'temps', '[]')) <> jsonb_array_length(t.cfg->'eq') then raise exception 'shift_tasks: pick every temperature'; end if;
    for i in 0 .. jsonb_array_length(t.cfg->'eq') - 1 loop
      e := t.cfg->'eq'->i; v := (p_data->'temps'->>i)::numeric;
      if v is null or v < (e->>'min')::numeric or v > (e->>'max')::numeric then raise exception 'shift_tasks: temperature not from the list'; end if;
      if v < (e->>'ok_min')::numeric or v > (e->>'ok_max')::numeric then
        bad := true;
        if (p_data->'why'->>i::text) is null then raise exception 'shift_tasks: reason needed for an out-of-range temperature'; end if;
        if private.st_reason('tempBad', (p_data->'why'->>i::text)::int) = '' then raise exception 'shift_tasks: reason not from the list'; end if;
      end if;
    end loop;
  elsif t.kind = 'okbad' then
    if jsonb_typeof(p_data->'ok') is distinct from 'boolean' then raise exception 'shift_tasks: choose OK or problem'; end if;
    if not (p_data->>'ok')::boolean then
      bad := true;
      if (p_data->>'why') is null then raise exception 'shift_tasks: reason needed'; end if;
      if private.st_reason(t.cfg->>'list', (p_data->>'why')::int) = '' then raise exception 'shift_tasks: reason not from the list'; end if;
      if coalesce((t.cfg->>'count')::boolean, false) and coalesce((p_data->>'n')::int, 0) < 1 then raise exception 'shift_tasks: how many items'; end if;
    end if;
  elsif t.kind = 'count' then
    if jsonb_array_length(coalesce(p_data->'counts', '[]')) <> jsonb_array_length(t.cfg->'items') then raise exception 'shift_tasks: count every item'; end if;
    if exists (select 1 from jsonb_array_elements(p_data->'counts') c where jsonb_typeof(c) <> 'number' or (c #>> '{}')::numeric < 0 or (c #>> '{}')::numeric > 60) then
      raise exception 'shift_tasks: counts must come from the list';
    end if;
  end if;
  if r.carried and ((p_data->>'carry') is null or (p_data->>'carry')::int not between 0 and 2) then raise exception 'shift_tasks: say what you found from the last shift'; end if;
  need_photo := t.photo_rule = 'always' or (t.photo_rule = 'random' and private.st_random(r.id))
                or (t.photo_rule = 'ifbad' and bad) or (t.kind = 'temp' and bad);
  if need_photo and coalesce(p_photo, '') = '' then raise exception 'shift_tasks: photo needed'; end if;
  if p_photo is not null and (p_photo not like 'test/%'
      or not exists (select 1 from storage.objects o where o.bucket_id = 'shift-tasks' and o.name = p_photo)) then
    raise exception 'shift_tasks: the photo was not uploaded';
  end if;

  at_ := coalesce(case when p_mode = 'test' then p_at end, now());
  update shift_task_runs set done_at = at_, done_by = p_person, person = p_person, data = p_data, secs = p_secs, photo_path = p_photo
   where id = r.id;
  select name into who from shift_task_people where key = p_person;
  lbl := coalesce(t.cfg->>'label', t.title->>'ar');
  if t.kind = 'temp' and bad then
    for i in 0 .. jsonb_array_length(t.cfg->'eq') - 1 loop
      e := t.cfg->'eq'->i; v := (p_data->'temps'->>i)::numeric;
      if v < (e->>'ok_min')::numeric or v > (e->>'ok_max')::numeric then
        insert into shift_task_alerts (mode, branch_id, work_date, at, level, body)
        values (p_mode, r.branch_id, r.work_date, at_, 'bad',
                format('%s: %s° برا الحد (%s إلى %s). السبب: %s. %s صوّره.', e->'n'->>'ar', v, e->>'ok_min', e->>'ok_max',
                       private.st_reason('tempBad', (p_data->'why'->>i::text)::int), who));
      end if;
    end loop;
  elsif t.kind = 'okbad' and bad then
    insert into shift_task_alerts (mode, branch_id, work_date, at, level, body)
    values (p_mode, r.branch_id, r.work_date, at_, 'bad',
            format('%s: %s%s. (%s)', lbl, private.st_reason(t.cfg->>'list', (p_data->>'why')::int),
                   case when (p_data->>'n') is not null then format('، %s قطعة انشالت وانسجلت هدر', p_data->>'n') else '' end, who));
  end if;
  if r.role_key <> 'n' then perform private.st_rebalance(p_mode, r.branch_id, r.work_date, r.shift_key); end if;
end $$;

-- the Arabic words of a reason, for alerts (the page holds the same lists in 4 languages)
create or replace function private.st_reason(p_list text, p_ix int) returns text
language sql immutable as $$
  select coalesce((('{"tempBad":["الباب ما يتسكر زين","الثلاجة مليانة زيادة","توه انفتح وقت التحميل","الجهاز يحتاج صيانة"],
     "prodBad":["منتهي","لون الستيكر ما يطابق التاريخ","ما عليه ستيكر","مفتوح أو مو مغطى"],
     "orderBad":["ناقص صنف","الكمية أقل","صنف خربان"],
     "cashBad":["الكاش ناقص","الكاش زايد"],
     "leftWhy":["ضغط طلبات","الجهاز خربان","ناقص أغراض","طلعت بدري بإذن"]}'::jsonb)->p_list->>p_ix), '')
$$;

-- leaving: a reason first if tasks are still open; they are re-split, and what nobody can take goes to the next shift in yellow
create or replace function public.shift_tasks_checkout(p_mode text, p_person text, p_date date, p_reason int, p_at timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
declare pu shift_task_punches; n_open int; n_taken int; n_carry int; at_ timestamptz; at_end boolean;
begin
  perform private.st_guard(p_mode);
  select * into pu from shift_task_punches where mode = p_mode and person = p_person and work_date = p_date and out_at is null limit 1;
  if pu.id is null then return; end if;                              -- not in, or already out
  perform private.st_lock(p_mode, pu.branch_id, p_date);
  select count(*) into n_open from shift_task_runs
   where mode = p_mode and branch_id = pu.branch_id and work_date = p_date and shift_key = pu.shift_key and person = p_person and done_at is null;
  if n_open > 0 and p_reason is null then raise exception 'shift_tasks: reason needed before leaving'; end if;
  if p_reason is not null and private.st_reason('leftWhy', p_reason) = '' then raise exception 'shift_tasks: reason not from the list'; end if;
  at_ := coalesce(case when p_mode = 'test' then p_at end, now());
  -- leaving in the last 30 minutes of the shift (or after it) = the end of the shift: open tasks go to the next shift.
  -- Leaving earlier: they are split among the people still here.
  select (at_ at time zone 'Asia/Kuwait') >= (case when s.ends <= s.starts and pu.shift_key = 'E' then p_date + 1 else p_date end + s.ends) - interval '30 minutes'
    into at_end from shift_task_shifts s where s.branch_id = pu.branch_id and s.shift_key = pu.shift_key;
  at_end := coalesce(at_end, false);
  update shift_task_runs set left_reason = p_reason, left_by = p_person, closed = at_end, person = case when at_end then null else person end
   where mode = p_mode and branch_id = pu.branch_id and work_date = p_date and shift_key = pu.shift_key and person = p_person and done_at is null;
  update shift_task_punches set out_at = at_, out_reason = p_reason where id = pu.id;
  perform private.st_rebalance(p_mode, pu.branch_id, p_date, pu.shift_key);
  if n_open = 0 then return; end if;
  select count(*) into n_taken from shift_task_runs
   where mode = p_mode and branch_id = pu.branch_id and work_date = p_date and shift_key = pu.shift_key and left_by = p_person
     and done_at is null and person is not null and person <> p_person;
  n_carry := 0;
  if pu.shift_key = 'M' and at_end then
    -- the last one out at the end of the morning: every open morning task still with nobody closes too
    if not exists (select 1 from shift_task_punches u where u.mode = p_mode and u.branch_id = pu.branch_id and u.work_date = p_date
                     and u.shift_key = 'M' and u.out_at is null) then
      update shift_task_runs set closed = true
       where mode = p_mode and branch_id = pu.branch_id and work_date = p_date and shift_key = 'M' and done_at is null and person is null;
    end if;
    perform private.st_ensure(p_mode, pu.branch_id, p_date, 'E');
    with src as (
      select t.code, r.left_by, r.left_reason from shift_task_runs r join shift_task_templates t on t.id = r.template_id
       where r.mode = p_mode and r.branch_id = pu.branch_id and r.work_date = p_date and r.shift_key = 'M' and r.closed
         and r.done_at is null and not t.is_end and not t.no_carry),
    upd as (
      update shift_task_runs e set carried = true, prev_reason = src.left_reason, prev_by = src.left_by
        from shift_task_templates te, src
       where te.id = e.template_id and te.code = src.code and e.mode = p_mode and e.branch_id = pu.branch_id and e.work_date = p_date
         and e.shift_key = 'E' and e.done_at is null and not e.carried
      returning 1)
    select count(*) into n_carry from upd;
  end if;
  insert into shift_task_alerts (mode, branch_id, work_date, at, level, body)
  values (p_mode, pu.branch_id, p_date, at_, 'warn',
          format('%s طلع وباقي عنده %s. السبب: %s.%s%s', (select name from shift_task_people where key = p_person), private.st_count(n_open),
                 private.st_reason('leftWhy', p_reason),
                 case when n_taken > 0 then format(' %s انقسمت على الموجودين.', private.st_count(n_taken)) else '' end,
                 case when n_carry > 0 then format(' %s تطلع لشفت الليل بلون أصفر.', private.st_count(n_carry)) else '' end));
end $$;

create or replace function private.st_count(n int) returns text
language sql immutable as $$
  select case when n = 1 then 'مهمة وحدة' when n = 2 then 'مهمتين' else n || ' مهام' end
$$;

-- rule 3: 30 minutes after the shift starts (the page calls it in the test; a cron will call it live)
create or replace function public.shift_tasks_absence(p_mode text, p_branch uuid, p_date date, p_shift text, p_at timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
declare x record; cover text; at_ timestamptz;
begin
  perform private.st_guard(p_mode);
  perform private.st_lock(p_mode, p_branch, p_date);
  at_ := coalesce(case when p_mode = 'test' then p_at end, now());
  -- only from 30 minutes after the shift starts
  if exists (select 1 from shift_task_shifts s where s.branch_id = p_branch and s.shift_key = p_shift
               and (at_ at time zone 'Asia/Kuwait') < p_date + s.starts + interval '30 minutes') then return; end if;
  for x in select p.* from shift_task_people p
            where p.branch_id = p_branch and p.shift_key = p_shift and p.rostered
              and not exists (select 1 from shift_task_punches u where u.mode = p_mode and u.person = p.key and u.work_date = p_date and u.shift_key = p_shift)
            order by p.key loop
    select string_agg(o.name || ' من ' || o.home, '، ') into cover
      from shift_task_punches u join shift_task_people o on o.key = u.person
     where u.mode = p_mode and u.branch_id = p_branch and u.work_date = p_date and u.shift_key = p_shift and u.out_at is null
       and o.role_key = x.role_key and o.branch_id <> p_branch;
    continue when exists (select 1 from shift_task_alerts a where a.mode = p_mode and a.branch_id = p_branch and a.work_date = p_date
                            and a.body like x.name || ' (%ما بصم بعد 30 دقيقة%');
    insert into shift_task_alerts (mode, branch_id, work_date, at, level, body)
    values (p_mode, p_branch, p_date, at_, 'warn',
            format('%s (%s) ما بصم بعد 30 دقيقة.%s مهامه منقسمة على الموجودين.', x.name,
                   case x.role_key when 'c' then 'كاشير' when 'a' then 'مساعد شيف' when 'f' then 'شيف' else 'مشرف' end,
                   case when cover is not null then ' ' || cover || ' بصم هنا، فالعدد مكتمل.' else '' end));
  end loop;
end $$;

-- rule 5: the night clean, one item each for the night shift's assistant chefs and cashiers present
create or replace function public.shift_tasks_night(p_mode text, p_branch uuid, p_date date) returns void
language plpgsql security definer set search_path = public as $$
declare ppl text[]; t record; k int := 0;
begin
  perform private.st_guard(p_mode);
  perform private.st_lock(p_mode, p_branch, p_date);
  ppl := array(select person from private.st_present(p_mode, p_branch, p_date, 'E', 'a'))
      || array(select person from private.st_present(p_mode, p_branch, p_date, 'E', 'c'));
  for t in select * from shift_task_templates where branch_id = p_branch and shift_key = 'E' and role_key = 'n' and active order by sort loop
    insert into shift_task_runs (mode, branch_id, work_date, shift_key, template_id, role_key, sort, person)
    values (p_mode, p_branch, p_date, 'E', t.id, 'n', t.sort, case when cardinality(ppl) > 0 then ppl[k % cardinality(ppl) + 1] end)
    on conflict (mode, branch_id, work_date, shift_key, template_id) do nothing;
    k := k + 1;
  end loop;
end $$;

-- Manar / Ahmed on a round: matches what they see or not
create or replace function public.shift_tasks_inspect(p_mode text, p_run uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform private.st_guard(p_mode);
  update shift_task_runs set inspect = case when p_ok is null then null
           else jsonb_build_object('ok', p_ok, 'by', private.current_employee_id(), 'at', now()) end
   where id = p_run and mode = p_mode;
end $$;

revoke all on function private.st_admin() from public, anon, authenticated;
revoke all on function private.st_guard(text) from public, anon, authenticated;
revoke all on function private.st_lock(text, uuid, date) from public, anon, authenticated;
revoke all on function private.st_present(text, uuid, date, text, text) from public, anon, authenticated;
revoke all on function private.st_ensure(text, uuid, date, text) from public, anon, authenticated;
revoke all on function private.st_rebalance(text, uuid, date, text) from public, anon, authenticated;
revoke all on function private.st_reason(text, int) from public, anon, authenticated;
revoke all on function private.st_count(int) from public, anon, authenticated;
revoke all on function private.st_random(uuid) from public, anon, authenticated;
revoke all on function public.shift_tasks_state(text, uuid, date) from public, anon;
revoke all on function public.shift_tasks_test_reset(uuid, date) from public, anon;
revoke all on function public.shift_tasks_test_punch(text, uuid, date, timestamptz) from public, anon;
revoke all on function public.shift_tasks_tick(text, uuid, text, jsonb, int, text, timestamptz) from public, anon;
revoke all on function public.shift_tasks_checkout(text, text, date, int, timestamptz) from public, anon;
revoke all on function public.shift_tasks_absence(text, uuid, date, text, timestamptz) from public, anon;
revoke all on function public.shift_tasks_night(text, uuid, date) from public, anon;
revoke all on function public.shift_tasks_inspect(text, uuid, boolean) from public, anon;
grant execute on function public.shift_tasks_state(text, uuid, date) to authenticated;
grant execute on function public.shift_tasks_test_reset(uuid, date) to authenticated;
grant execute on function public.shift_tasks_test_punch(text, uuid, date, timestamptz) to authenticated;
grant execute on function public.shift_tasks_tick(text, uuid, text, jsonb, int, text, timestamptz) to authenticated;
grant execute on function public.shift_tasks_checkout(text, text, date, int, timestamptz) to authenticated;
grant execute on function public.shift_tasks_absence(text, uuid, date, text, timestamptz) to authenticated;
grant execute on function public.shift_tasks_night(text, uuid, date) to authenticated;
grant execute on function public.shift_tasks_inspect(text, uuid, boolean) to authenticated;
-- ROLLBACK: see 20270101_shift_tasks_test_ROLLBACK.sql
