-- 2 Jan 2027 — «مهام الشفت» goes LIVE for the 5 restaurants (Jabriya, Mahboula, Sabah Al-Salem, Ardiya, Jahra).
-- Badr, 1 Jan 23:22: «المهام الحقيقية», then «ليش ما ننزل للكل وخلاص» (all branches, staff announced in the group).
--
-- How it works live:
--   * a punch (public.attendance, the branch punched at) re-splits that branch's shift tasks among the people in it now
--     (after-trigger, wrapped so a task problem can never stop a punch);
--   * the shift is the branch's shift whose start is nearest the check-in; the «working day» is the day the morning
--     shift of that pair started (a night that runs past midnight stays on its day);
--   * role from the job title: كاشير = cashier, مساعد شيف = assistant chef, شيف = chef; the shift supervisor is named in
--     shift_task_live (only Sabah Al-Salem's morning today: Rohit, Badr's pick). Without a chef the chef's tasks go to the
--     assistant chefs; without a supervisor the supervisor's tasks are not made;
--   * a cron every 10 minutes: roster people 30 minutes late are an alert for the branch (named from the HR roster),
--     the night clean at the branch's quiet hour, and a re-split in case a punch came before the switch-on;
--   * staff see and tick only their own tasks (shift_tasks_my / shift_tasks_tick with mode 'live'); photos go to
--     shift-tasks/live/<employee id>/...; owners and «shift_tasks_inspect» (Manar, Ahmed Hamed) see every branch.
-- The test copy (mode 'test', invented people) keeps working as before.
--
-- ONE-STEP ROLLBACK (stops everything live, keeps the data):  delete from public.shift_task_live;
-- Full rollback: 20270102_shift_tasks_live_ROLLBACK.sql

-- ---------- which branches are live, from when, and who supervises ----------
create table if not exists public.shift_task_live (
  branch_id uuid primary key references public.branches(id),
  live_from timestamptz not null,
  supervisor_m uuid references public.employees(id),
  supervisor_e uuid references public.employees(id),
  night_at time not null default '02:00'          -- the quiet hour for the night clean (Kuwait time)
);
alter table public.shift_task_live enable row level security;
-- «who is in the branch now» and «my latest punch» read attendance by these
create index if not exists attendance_branch_check_in_idx on public.attendance (branch_id, check_in_at);
create index if not exists attendance_employee_check_in_idx on public.attendance (employee_id, check_in_at);

-- ---------- helpers ----------
create or replace function private.st_on(p_branch uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from shift_task_live where branch_id = p_branch and now() >= live_from)
$$;

-- the branch shift a punch belongs to: the one whose start is nearest the check-in (around the clock)
create or replace function private.st_shift(p_branch uuid, p_at timestamptz) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select s.shift_key from shift_task_shifts s
   where s.branch_id = p_branch
   order by least(abs(extract(epoch from ((p_at at time zone 'Asia/Kuwait')::time - s.starts))),
                  86400 - abs(extract(epoch from ((p_at at time zone 'Asia/Kuwait')::time - s.starts)))), s.shift_key
   limit 1
$$;

-- the working day a punch belongs to. The day turns over when the night shift is over (its end time), or 2 hours
-- before the morning starts where the night runs straight into the morning (Ardiya, Jahra: 00-12 then 12-00).
-- So a night that runs past midnight stays on the day its evening started. (p_shift is kept for the callers.)
create or replace function private.st_day(p_branch uuid, p_at timestamptz, p_shift text) returns date
language sql stable security definer set search_path = public, pg_temp as $$
  select ((p_at at time zone 'Asia/Kuwait')
          - make_interval(secs => case when ((extract(epoch from (m.starts - e.ends))::int + 86400) % 86400) >= 7200
                                       then extract(epoch from e.ends)::int
                                       else ((extract(epoch from m.starts)::int - 7200 + 86400) % 86400) end))::date
    from shift_task_shifts e join shift_task_shifts m on m.branch_id = e.branch_id and m.shift_key = 'M'
   where e.branch_id = p_branch and e.shift_key = 'E'
$$;

-- try the branch-day lock without waiting (a punch never waits for task work; the cron catches up)
create or replace function private.st_trylock(p_mode text, p_branch uuid, p_date date) returns boolean
language sql security definer set search_path = public, pg_temp as $$
  select pg_try_advisory_xact_lock(hashtext('shift_tasks:' || p_mode || p_branch::text || p_date::text))
$$;

-- when a shift of a working day ends
create or replace function private.st_end(p_branch uuid, p_date date, p_shift text) returns timestamptz
language sql stable security definer set search_path = public, pg_temp as $$
  select (((p_date + case when p_shift = 'E' and s.starts < m.starts then 1 else 0 end) + s.starts)
          + make_interval(secs => ((extract(epoch from (s.ends - s.starts))::int + 86400) % 86400)))
         at time zone 'Asia/Kuwait'
    from shift_task_shifts s join shift_task_shifts m on m.branch_id = s.branch_id and m.shift_key = 'M'
   where s.branch_id = p_branch and s.shift_key = p_shift
$$;

create or replace function private.st_role(p_emp uuid, p_branch uuid, p_shift text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case when exists (select 1 from shift_task_live l where l.branch_id = p_branch
                             and p_emp = case p_shift when 'M' then l.supervisor_m else l.supervisor_e end) then 's'
    else (select case trim(e.job_title) when 'كاشير' then 'c' when 'مساعد شيف' then 'a' when 'شيف' then 'f' end
            from employees e where e.id = p_emp) end
$$;

create or replace function private.st_name(p_mode text, p_person text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case when p_mode = 'test' then (select name from shift_task_people where key = p_person)
    else (select coalesce(nullif(trim(e.full_name), ''), 'موظف') from employees e where e.id::text = p_person) end
$$;

create or replace function private.st_guard(p_mode text) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_mode is null or p_mode not in ('test', 'live') then raise exception 'shift_tasks: unknown mode'; end if;
  if not private.st_admin() then raise exception 'shift_tasks: not allowed'; end if;
end $$;

-- who is in the branch now, for a role
create or replace function private.st_present(p_mode text, p_branch uuid, p_date date, p_shift text, p_role text)
returns table (person text, in_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.person, p.in_at
    from shift_task_punches p join shift_task_people x on x.key = p.person
   where p_mode = 'test' and p.mode = 'test' and p.branch_id = p_branch and p.work_date = p_date
     and p.shift_key = p_shift and x.role_key = p_role and p.out_at is null
  union all
  select q.person, q.in_at from (
    select distinct on (a.employee_id) a.employee_id::text as person, a.check_in_at as in_at, a.check_out_at as out_at
      from attendance a
     where p_mode = 'live' and a.branch_id = p_branch and a.check_in_at > now() - interval '20 hours'
       and private.st_shift(p_branch, a.check_in_at) = p_shift
       and private.st_day(p_branch, a.check_in_at, p_shift) = p_date
     order by a.employee_id, a.check_in_at desc) q
   where q.out_at is null and private.st_role(q.person::uuid, p_branch, p_shift) = p_role
  order by 2, 1
$$;

create or replace function private.st_is_present(p_mode text, p_person text, p_branch uuid, p_date date, p_shift text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select case when p_mode = 'test' then exists (
      select 1 from shift_task_punches where mode = 'test' and person = p_person and branch_id = p_branch
         and work_date = p_date and shift_key = p_shift and out_at is null)
    else exists (
      select 1 from (select distinct on (a.employee_id) a.check_in_at, a.check_out_at from attendance a
                      where a.employee_id::text = p_person and a.branch_id = p_branch and a.check_in_at > now() - interval '20 hours'
                      order by a.employee_id, a.check_in_at desc) q
       where q.check_out_at is null and private.st_shift(p_branch, q.check_in_at) = p_shift
         and private.st_day(p_branch, q.check_in_at, p_shift) = p_date) end
$$;

create or replace function private.st_ensure(p_mode text, p_branch uuid, p_date date, p_shift text)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into shift_task_runs (mode, branch_id, work_date, shift_key, template_id, role_key, sort)
  select p_mode, t.branch_id, p_date, t.shift_key, t.id, t.role_key, t.sort
    from shift_task_templates t
   where t.branch_id = p_branch and t.shift_key = p_shift and t.role_key <> 'n' and t.active
     and (p_mode = 'test'
          or (p_mode = 'live' and private.st_on(p_branch)
              and (t.role_key <> 's' or exists (select 1 from shift_task_live l where l.branch_id = p_branch
                     and (case p_shift when 'M' then l.supervisor_m else l.supervisor_e end) is not null))))
  on conflict (mode, branch_id, work_date, shift_key, template_id) do nothing
$$;

-- split the shift's tasks among those present, role by role (max 5 each, night clean extra)
create or replace function private.st_rebalance(p_mode text, p_branch uuid, p_date date, p_shift text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  cap constant int := 5;
  r text; ppl text[]; rid uuid; w0 text; w1 text; l0 int; l1 int; g int;
begin
  if p_mode is null or p_mode not in ('test', 'live') then raise exception 'shift_tasks: unknown mode'; end if;
  if p_mode = 'live' and not private.st_on(p_branch) then return; end if;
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
            where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift and role_key <> 'n'
            order by 1 loop
    ppl := array(select person from private.st_present(p_mode, p_branch, p_date, p_shift, r));
    -- no chef in the shift: the assistant chefs take the chef's tasks
    if cardinality(ppl) = 0 and r = 'f' then
      ppl := array(select person from private.st_present(p_mode, p_branch, p_date, p_shift, 'a'));
    end if;
    update shift_task_runs set person = null
     where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift and role_key = r
       and done_at is null and person is not null and not (person = any(ppl));
    continue when cardinality(ppl) = 0;
    -- the load counts every task of the person in the shift (not the night clean), so a fallback never passes 5
    for rid in select id from shift_task_runs
                where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift and role_key = r
                  and person is null and done_at is null and not closed order by sort, id loop
      select p, l into w0, l0 from (
        select u.p, u.o, (select count(*) from shift_task_runs x where x.mode = p_mode and x.branch_id = p_branch and x.work_date = p_date
                            and x.shift_key = p_shift and x.role_key <> 'n' and x.person = u.p)::int as l
          from unnest(ppl) with ordinality u(p, o)) q order by l, o limit 1;
      exit when l0 >= cap;
      update shift_task_runs set person = w0 where id = rid and person is null;
    end loop;
    for g in 1..40 loop
      select p, l into w0, l0 from (
        select u.p, u.o, (select count(*) from shift_task_runs x where x.mode = p_mode and x.branch_id = p_branch and x.work_date = p_date
                            and x.shift_key = p_shift and x.role_key <> 'n' and x.person = u.p)::int as l
          from unnest(ppl) with ordinality u(p, o)) q order by l, o limit 1;
      select p, l into w1, l1 from (
        select u.p, u.o, (select count(*) from shift_task_runs x where x.mode = p_mode and x.branch_id = p_branch and x.work_date = p_date
                            and x.shift_key = p_shift and x.role_key <> 'n' and x.person = u.p)::int as l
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

-- someone leaves the shift (test: the page's checkout; live: the check-out punch)
create or replace function private.st_leave(p_mode text, p_branch uuid, p_date date, p_shift text, p_person text,
                                            p_reason int, p_at timestamptz) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare n_open int; n_taken int; n_carry int := 0; at_end boolean; why text;
begin
  select count(*) into n_open from shift_task_runs
   where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift and person = p_person and done_at is null;
  -- leaving in the last 30 minutes of the shift (or after it) = the end of the shift: open tasks go to the next shift
  at_end := coalesce(p_at >= private.st_end(p_branch, p_date, p_shift) - interval '30 minutes', false);
  update shift_task_runs set left_reason = coalesce(p_reason, left_reason), left_by = p_person, closed = at_end,
         person = case when at_end then null else person end
   where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift and person = p_person and done_at is null;
  perform private.st_rebalance(p_mode, p_branch, p_date, p_shift);
  if n_open = 0 then return; end if;
  select count(*) into n_taken from shift_task_runs
   where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift and left_by = p_person
     and done_at is null and person is not null and person <> p_person;
  if p_shift = 'M' and at_end then
    -- the last one out at the end of the morning: every open morning task still with nobody closes too
    if (p_mode = 'test' and not exists (select 1 from shift_task_punches u where u.mode = 'test' and u.branch_id = p_branch
                                          and u.work_date = p_date and u.shift_key = 'M' and u.out_at is null))
       or (p_mode = 'live' and not exists (select 1 from (values ('c'), ('a'), ('f'), ('s')) k(role),
                                           lateral private.st_present('live', p_branch, p_date, 'M', k.role) x)) then
      update shift_task_runs set closed = true
       where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = 'M' and done_at is null and person is null;
    end if;
    perform private.st_ensure(p_mode, p_branch, p_date, 'E');
    with src as (
      select t.code, r.left_by, r.left_reason from shift_task_runs r join shift_task_templates t on t.id = r.template_id
       where r.mode = p_mode and r.branch_id = p_branch and r.work_date = p_date and r.shift_key = 'M' and r.closed
         and r.done_at is null and not t.is_end and not t.no_carry),
    upd as (
      update shift_task_runs e set carried = true, prev_reason = src.left_reason, prev_by = src.left_by
        from shift_task_templates te, src
       where te.id = e.template_id and te.code = src.code and e.mode = p_mode and e.branch_id = p_branch and e.work_date = p_date
         and e.shift_key = 'E' and e.done_at is null and not e.carried
      returning 1)
    select count(*) into n_carry from upd;
  end if;
  select max(left_reason) into p_reason from shift_task_runs
   where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift and left_by = p_person and done_at is null;
  why := coalesce(nullif(private.st_reason('leftWhy', p_reason), ''), 'ما اختار سبب');
  insert into shift_task_alerts (mode, branch_id, work_date, at, level, body)
  values (p_mode, p_branch, p_date, p_at, 'warn',
          format('%s طلع وباقي عنده %s. السبب: %s.%s%s', private.st_name(p_mode, p_person), private.st_count(n_open), why,
                 case when n_taken > 0 then format(' %s انقسمت على الموجودين.', private.st_count(n_taken)) else '' end,
                 case when n_carry > 0 then format(' %s تطلع للشفت الجاي بلون أصفر.', private.st_count(n_carry)) else '' end));
end $$;

-- the night clean: ONE extra item each for the assistant chefs and cashiers present in the night shift.
-- The items take turns: each night starts further down the list, so every item comes round.
create or replace function private.st_night(p_mode text, p_branch uuid, p_date date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare ppl text[]; items uuid[]; n int; k int; off int;
begin
  if p_mode = 'live' and not private.st_on(p_branch) then return; end if;
  ppl := array(select person from private.st_present(p_mode, p_branch, p_date, 'E', 'a'))
      || array(select person from private.st_present(p_mode, p_branch, p_date, 'E', 'c'));
  if cardinality(ppl) = 0 then return; end if;
  -- already made tonight: nothing more (a late arrival takes an open item through the re-split)
  if exists (select 1 from shift_task_runs where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = 'E' and role_key = 'n') then return; end if;
  items := array(select id from shift_task_templates where branch_id = p_branch and shift_key = 'E' and role_key = 'n' and active order by sort, id);
  n := cardinality(items);
  if n = 0 then return; end if;
  off := (p_date - date '2027-01-01') % n;
  for k in 0 .. least(cardinality(ppl), n) - 1 loop
    insert into shift_task_runs (mode, branch_id, work_date, shift_key, template_id, role_key, sort, person)
    select p_mode, p_branch, p_date, 'E', t.id, 'n', t.sort, ppl[k + 1] from shift_task_templates t where t.id = items[(off + k) % n + 1]
    on conflict (mode, branch_id, work_date, shift_key, template_id) do nothing;
  end loop;
end $$;

-- 30 minutes after a rostered start with no punch anywhere: an alert for the branch, once a person
create or replace function private.st_absence_live(p_branch uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare x record; cover text; sh text; d date; role text;
begin
  for x in select r.employee_id, e.full_name, ((r.day + r.start_time) at time zone 'Asia/Kuwait') as due
             from roster_days r join employees e on e.id = r.employee_id
            where r.branch_id = p_branch and r.kind = 'work' and r.start_time is not null and e.active
              and r.day between (now() at time zone 'Asia/Kuwait')::date - 1 and (now() at time zone 'Asia/Kuwait')::date
              and ((r.day + r.start_time) at time zone 'Asia/Kuwait') between now() - interval '6 hours' and now() - interval '30 minutes'
  loop
    continue when exists (select 1 from attendance a where a.employee_id = x.employee_id
                            and a.check_in_at between x.due - interval '4 hours' and x.due + interval '6 hours');
    sh := private.st_shift(p_branch, x.due); d := private.st_day(p_branch, x.due, sh);
    role := private.st_role(x.employee_id, p_branch, sh);
    continue when exists (select 1 from shift_task_alerts a where a.mode = 'live' and a.branch_id = p_branch and a.work_date = d
                            and a.body like coalesce(x.full_name, '') || ' (%ما بصم بعد 30 دقيقة%');
    select string_agg(private.st_name('live', q.person) || ' من ' || coalesce(b.name, ''), '، ') into cover
      from private.st_present('live', p_branch, d, sh, coalesce(role, 'x')) q
      join employees o on o.id::text = q.person left join branches b on b.id = o.branch_id
     where o.branch_id is distinct from p_branch;
    insert into shift_task_alerts (mode, branch_id, work_date, level, body)
    values ('live', p_branch, d, 'warn',
            format('%s (%s) ما بصم بعد 30 دقيقة من بداية دوامه.%s مهامه منقسمة على الموجودين.', coalesce(x.full_name, 'موظف'),
                   case role when 'c' then 'كاشير' when 'a' then 'مساعد شيف' when 'f' then 'شيف' when 's' then 'مشرف' else 'موظف' end,
                   case when cover is not null then ' ' || cover || ' بصم هنا.' else '' end));
  end loop;
end $$;

-- every 10 minutes: absence alerts, the night clean at the quiet hour, and a re-split (a punch that skipped, or came
-- before the switch-on). Branch by branch, never waiting for a lock.
create or replace function private.st_cron() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare b record; s text; d date; t time;
begin
  for b in select * from shift_task_live where now() >= live_from loop
    begin
      perform private.st_absence_live(b.branch_id);
      d := private.st_day(b.branch_id, now(), 'M');
      if private.st_trylock('live', b.branch_id, d) then
        foreach s in array array['M', 'E'] loop perform private.st_rebalance('live', b.branch_id, d, s); end loop;
        t := (now() at time zone 'Asia/Kuwait')::time;
        if ((extract(epoch from (t - b.night_at))::int + 86400) % 86400) < 7200 then
          perform private.st_night('live', b.branch_id, d);
          perform private.st_rebalance('live', b.branch_id, d, 'E');
        end if;
      end if;
    exception when others then
      raise warning 'shift_tasks cron %: %', b.branch_id, sqlerrm;
    end;
  end loop;
end $$;

-- a punch re-splits the branch's shift. It never waits: if task work holds the branch lock it skips, and the cron
-- re-splits within 10 minutes. Wrapped: a problem here must never stop the punch itself.
create or replace function private.st_on_attendance() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare s text; d date;
begin
  begin
    if new.check_in_at is null or new.check_in_at < now() - interval '20 hours' then return null; end if; -- old edits, backfills
    if tg_op = 'UPDATE' and old.branch_id is distinct from new.branch_id and old.branch_id is not null and private.st_on(old.branch_id) then
      s := private.st_shift(old.branch_id, old.check_in_at); d := private.st_day(old.branch_id, old.check_in_at, s);
      if private.st_trylock('live', old.branch_id, d) then perform private.st_rebalance('live', old.branch_id, d, s); end if;
    end if;
    if new.branch_id is not null and private.st_on(new.branch_id) then
      s := private.st_shift(new.branch_id, new.check_in_at); d := private.st_day(new.branch_id, new.check_in_at, s);
      if private.st_trylock('live', new.branch_id, d) then
        if tg_op = 'UPDATE' and new.check_out_at is not null and old.check_out_at is null then
          perform private.st_leave('live', new.branch_id, d, s, new.employee_id::text, null, new.check_out_at);
        else
          perform private.st_rebalance('live', new.branch_id, d, s);
        end if;
      end if;
    end if;
  exception when others then
    raise warning 'shift_tasks: %', sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists trg_shift_tasks on public.attendance;
create trigger trg_shift_tasks after insert or update of check_in_at, check_out_at, branch_id on public.attendance
  for each row execute function private.st_on_attendance();

-- ---------- RPCs ----------
-- the tick. Live: the signed-in employee, now, and a photo in their own folder.
create or replace function public.shift_tasks_tick(p_mode text, p_run uuid, p_person text, p_data jsonb, p_secs int,
                                                   p_photo text, p_at timestamptz default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r shift_task_runs; t shift_task_templates; e jsonb; i int; v numeric; bad boolean := false;
  need_photo boolean; who text; lbl text; at_ timestamptz; my_role text;
begin
  if p_mode = 'test' then perform private.st_guard('test');
  elsif p_mode = 'live' then
    p_person := private.current_employee_id()::text;
    if p_person is null then raise exception 'shift_tasks: not signed in'; end if;
  else raise exception 'shift_tasks: unknown mode'; end if;
  select * into r from shift_task_runs where id = p_run and mode = p_mode;
  if r.id is null then raise exception 'shift_tasks: no such task'; end if;
  if p_mode = 'live' and not private.st_on(r.branch_id) then raise exception 'shift_tasks: not open for this branch'; end if;
  perform private.st_lock(p_mode, r.branch_id, r.work_date);
  select * into r from shift_task_runs where id = p_run for update;
  if r.done_at is not null then return; end if;
  select * into t from shift_task_templates where id = r.template_id;
  if not private.st_is_present(p_mode, p_person, r.branch_id, r.work_date, r.shift_key) then
    raise exception 'shift_tasks: this person is not in the branch now';
  end if;
  my_role := case when p_mode = 'test' then (select role_key from shift_task_people where key = p_person and shift_key = r.shift_key)
                  else private.st_role(p_person::uuid, r.branch_id, r.shift_key) end;
  if r.person is distinct from p_person and not (my_role = r.role_key or (r.role_key = 'n' and my_role in ('a', 'c'))
                                                 or (p_mode = 'live' and r.role_key = 'f' and my_role = 'a')) then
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
  if length(coalesce(p_data->>'note', '')) > 500 then raise exception 'shift_tasks: note too long'; end if;
  need_photo := t.photo_rule = 'always' or (t.photo_rule = 'random' and private.st_random(r.id))
                or (t.photo_rule = 'ifbad' and bad) or (t.kind = 'temp' and bad);
  if need_photo and coalesce(p_photo, '') = '' then raise exception 'shift_tasks: photo needed'; end if;
  if p_photo is not null and (
        (p_mode = 'test' and p_photo not like 'test/%')
     or (p_mode = 'live' and p_photo not like 'live/' || p_person || '/%')
     or not exists (select 1 from storage.objects o where o.bucket_id = 'shift-tasks' and o.name = p_photo)) then
    raise exception 'shift_tasks: the photo was not uploaded';
  end if;
  -- live: a photo taken for this task now, not an old one used again
  if p_mode = 'live' and p_photo is not null and (
        not exists (select 1 from storage.objects o where o.bucket_id = 'shift-tasks' and o.name = p_photo and o.created_at > now() - interval '20 minutes')
     or exists (select 1 from shift_task_runs x where x.photo_path = p_photo and x.id <> r.id)) then
    raise exception 'shift_tasks: take a new photo now';
  end if;

  at_ := case when p_mode = 'test' then coalesce(p_at, now()) else now() end;
  update shift_task_runs set done_at = at_, done_by = p_person, person = p_person, data = p_data, secs = p_secs, photo_path = p_photo
   where id = r.id;
  who := private.st_name(p_mode, p_person);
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

-- test only from here: the page's checkout, absence and night buttons
create or replace function public.shift_tasks_checkout(p_mode text, p_person text, p_date date, p_reason int, p_at timestamptz default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare pu shift_task_punches; n_open int; at_ timestamptz;
begin
  if p_mode is distinct from 'test' then raise exception 'shift_tasks: live check-out is the punch'; end if;
  perform private.st_guard('test');
  select * into pu from shift_task_punches where mode = 'test' and person = p_person and work_date = p_date and out_at is null limit 1;
  if pu.id is null then return; end if;
  perform private.st_lock('test', pu.branch_id, p_date);
  select count(*) into n_open from shift_task_runs
   where mode = 'test' and branch_id = pu.branch_id and work_date = p_date and shift_key = pu.shift_key and person = p_person and done_at is null;
  if n_open > 0 and p_reason is null then raise exception 'shift_tasks: reason needed before leaving'; end if;
  if p_reason is not null and private.st_reason('leftWhy', p_reason) = '' then raise exception 'shift_tasks: reason not from the list'; end if;
  at_ := coalesce(p_at, now());
  update shift_task_punches set out_at = at_, out_reason = p_reason where id = pu.id;
  perform private.st_leave('test', pu.branch_id, p_date, pu.shift_key, p_person, p_reason, at_);
end $$;

create or replace function public.shift_tasks_night(p_mode text, p_branch uuid, p_date date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_mode is distinct from 'test' then raise exception 'shift_tasks: live night clean runs by itself'; end if;
  perform private.st_guard('test');
  perform private.st_lock('test', p_branch, p_date);
  perform private.st_night('test', p_branch, p_date);
end $$;

create or replace function public.shift_tasks_absence(p_mode text, p_branch uuid, p_date date, p_shift text, p_at timestamptz default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare x record; cover text; at_ timestamptz;
begin
  if p_mode is distinct from 'test' then raise exception 'shift_tasks: live absence runs by itself'; end if;
  perform private.st_guard('test');
  perform private.st_lock('test', p_branch, p_date);
  at_ := coalesce(p_at, now());
  if exists (select 1 from shift_task_shifts s where s.branch_id = p_branch and s.shift_key = p_shift
               and (at_ at time zone 'Asia/Kuwait') < p_date + s.starts + interval '30 minutes') then return; end if;
  for x in select p.* from shift_task_people p
            where p.branch_id = p_branch and p.shift_key = p_shift and p.rostered
              and not exists (select 1 from shift_task_punches u where u.mode = 'test' and u.person = p.key and u.work_date = p_date and u.shift_key = p_shift)
            order by p.key loop
    select string_agg(o.name || ' من ' || o.home, '، ') into cover
      from shift_task_punches u join shift_task_people o on o.key = u.person
     where u.mode = 'test' and u.branch_id = p_branch and u.work_date = p_date and u.shift_key = p_shift and u.out_at is null
       and o.role_key = x.role_key and o.branch_id <> p_branch;
    continue when exists (select 1 from shift_task_alerts a where a.mode = 'test' and a.branch_id = p_branch and a.work_date = p_date
                            and a.body like x.name || ' (%ما بصم بعد 30 دقيقة%');
    insert into shift_task_alerts (mode, branch_id, work_date, at, level, body)
    values ('test', p_branch, p_date, at_, 'warn',
            format('%s (%s) ما بصم بعد 30 دقيقة.%s مهامه منقسمة على الموجودين.', x.name,
                   case x.role_key when 'c' then 'كاشير' when 'a' then 'مساعد شيف' when 'f' then 'شيف' else 'مشرف' end,
                   case when cover is not null then ' ' || cover || ' بصم هنا، فالعدد مكتمل.' else '' end));
  end loop;
end $$;

-- the admin page (owners, Manar, Ahmed): test or live, one branch and one working day
create or replace function public.shift_tasks_state(p_mode text, p_branch uuid, p_date date) returns json
language plpgsql stable security definer set search_path = public, pg_temp as $$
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
    'people', case when p_mode = 'test' then
        (select coalesce(json_agg(to_json(x) order by x.shift_key, x.role_key, x.key), '[]'::json) from shift_task_people x)
      else (select coalesce(json_agg(json_build_object('key', q.id::text, 'name', q.full_name, 'role_key', q.role, 'shift_key', q.sh,
                      'home', coalesce(b.name, ''), 'branch_id', q.branch_id, 'lang', q.language, 'rostered', q.rostered)), '[]'::json)
              from (select distinct on (e.id) e.id, e.full_name, e.branch_id, e.language, z.sh,
                           private.st_role(e.id, p_branch, z.sh) as role, z.rostered
                      from (select a.employee_id as eid, private.st_shift(p_branch, a.check_in_at) as sh, false as rostered, 1 as pri
                              from attendance a where a.branch_id = p_branch and a.check_in_at > (p_date - 1)::timestamptz
                               and a.check_in_at < (p_date + 2)::timestamptz
                               and private.st_day(p_branch, a.check_in_at, private.st_shift(p_branch, a.check_in_at)) = p_date
                            union all
                            select r.employee_id, private.st_shift(p_branch, (r.day + r.start_time) at time zone 'Asia/Kuwait'), true, 2
                              from roster_days r where r.branch_id = p_branch and r.kind = 'work' and r.start_time is not null
                               and r.day between p_date and p_date + 1
                               and private.st_day(p_branch, (r.day + r.start_time) at time zone 'Asia/Kuwait',
                                                  private.st_shift(p_branch, (r.day + r.start_time) at time zone 'Asia/Kuwait')) = p_date) z
                      join employees e on e.id = z.eid
                     order by e.id, z.pri desc) q
              left join branches b on b.id = q.branch_id) end,
    'punches', case when p_mode = 'test' then
        (select coalesce(json_agg(to_json(p) order by p.in_at), '[]'::json)
           from shift_task_punches p where p.mode = 'test' and p.branch_id = p_branch and p.work_date = p_date)
      else (select coalesce(json_agg(json_build_object('person', a.employee_id::text, 'branch_id', a.branch_id, 'work_date', p_date,
                      'shift_key', private.st_shift(p_branch, a.check_in_at), 'in_at', a.check_in_at, 'out_at', a.check_out_at)
                      order by a.check_in_at), '[]'::json)
              from attendance a where a.branch_id = p_branch and a.check_in_at > (p_date - 1)::timestamptz
               and a.check_in_at < (p_date + 2)::timestamptz
               and private.st_day(p_branch, a.check_in_at, private.st_shift(p_branch, a.check_in_at)) = p_date) end,
    'alerts', (select coalesce(json_agg(to_json(a) order by a.at desc, a.id desc), '[]'::json)
                 from shift_task_alerts a where a.mode = p_mode and a.branch_id = p_branch and a.work_date = p_date),
    'live', (select to_json(l) from shift_task_live l where l.branch_id = p_branch)
  );
end $$;

-- the staff phone: my tasks in the shift I am punched in now (and the branch alerts for the shift supervisor)
create or replace function public.shift_tasks_my() returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := private.current_employee_id(); a attendance; s text; d date; role text; home uuid;
begin
  if me is null then return json_build_object('on', false); end if;
  select * into a from attendance x where x.employee_id = me and x.check_in_at > now() - interval '20 hours'
   order by x.check_in_at desc limit 1;
  if a.id is null or a.check_out_at is not null or not private.st_on(a.branch_id) then
    select branch_id into home from employees where id = me;
    return json_build_object('on', private.st_on(coalesce(a.branch_id, home)) or private.st_on(home), 'punched', a.id is not null and a.check_out_at is null,
                             'out', a.id is not null and a.check_out_at is not null);
  end if;
  s := private.st_shift(a.branch_id, a.check_in_at); d := private.st_day(a.branch_id, a.check_in_at, s);
  role := private.st_role(me, a.branch_id, s);
  if private.st_trylock('live', a.branch_id, d) then perform private.st_rebalance('live', a.branch_id, d, s); end if;
  return json_build_object('on', true, 'punched', true, 'branch', (select name from branches where id = a.branch_id),
    'branch_en', (select name_en from branches where id = a.branch_id),
    'branch_id', a.branch_id, 'day', d, 'shift', s, 'role', role, 'me', me::text,
    'covering', (select branch_id from employees where id = me) is distinct from a.branch_id,
    'runs', (select coalesce(json_agg(json_build_object(
               'id', r.id, 'shift_key', r.shift_key, 'template_id', r.template_id, 'role_key', r.role_key, 'sort', r.sort,
               'person', r.person, 'done_at', r.done_at, 'data', r.data, 'photo_path', r.photo_path, 'carried', r.carried,
               'prev_reason', r.prev_reason, 'left_reason', r.left_reason,
               'photo_needed', case t.photo_rule when 'always' then true when 'random' then private.st_random(r.id) else false end)
               order by (r.role_key = 'n'), r.sort), '[]'::json)
               from shift_task_runs r join shift_task_templates t on t.id = r.template_id
              where r.mode = 'live' and r.branch_id = a.branch_id and r.work_date = d and r.shift_key = s and r.person = me::text),
    'templates', (select coalesce(json_agg(json_build_object('id', t.id, 'role_key', t.role_key, 'kind', t.kind, 'photo_rule', t.photo_rule,
                    'title', t.title, 'cfg', t.cfg)), '[]'::json)
                    from shift_task_templates t where t.branch_id = a.branch_id and t.shift_key = s),
    'alerts', case when role = 's' then (select coalesce(json_agg(json_build_object('id', x.id, 'at', x.at, 'level', x.level, 'body', x.body)
                    order by x.at desc), '[]'::json) from shift_task_alerts x where x.mode = 'live' and x.branch_id = a.branch_id and x.work_date = d)
               end
  );
end $$;

-- for the portal tile: is it on for me, and how many of my tasks are left in the shift I am in now
create or replace function public.shift_tasks_badge() returns json
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare me uuid := private.current_employee_id(); a attendance; home uuid; s text; d date;
begin
  if me is null then return json_build_object('on', false, 'left', 0); end if;
  select branch_id into home from employees where id = me;
  select * into a from attendance x where x.employee_id = me and x.check_in_at > now() - interval '20 hours' order by x.check_in_at desc limit 1;
  if a.id is null or a.check_out_at is not null or a.branch_id is null or not private.st_on(a.branch_id) then
    return json_build_object('on', coalesce(private.st_on(home), false) or coalesce(private.st_on(a.branch_id), false), 'left', 0);
  end if;
  s := private.st_shift(a.branch_id, a.check_in_at); d := private.st_day(a.branch_id, a.check_in_at, s);
  return json_build_object('on', true, 'left', (select count(*) from shift_task_runs r where r.mode = 'live' and r.branch_id = a.branch_id
           and r.work_date = d and r.shift_key = s and r.person = me::text and r.done_at is null));
end $$;

-- «ليش ما خلصت؟» before leaving: saved on my open tasks, the check-out punch then carries it
create or replace function public.shift_tasks_reason(p_reason int) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me text := private.current_employee_id()::text;
begin
  if me is null then raise exception 'shift_tasks: not signed in'; end if;
  if private.st_reason('leftWhy', p_reason) = '' then raise exception 'shift_tasks: reason not from the list'; end if;
  update shift_task_runs set left_reason = p_reason
   where mode = 'live' and person = me and done_at is null and work_date >= (now() at time zone 'Asia/Kuwait')::date - 1;
end $$;

-- ---------- photos from staff phones ----------
drop policy if exists "shift_tasks photos add live" on storage.objects;
create policy "shift_tasks photos add live" on storage.objects for insert to authenticated
  with check (bucket_id = 'shift-tasks' and (storage.foldername(name))[1] = 'live'
              and (storage.foldername(name))[2] = private.current_employee_id()::text);
drop policy if exists "shift_tasks photos read own" on storage.objects;
create policy "shift_tasks photos read own" on storage.objects for select to authenticated
  using (bucket_id = 'shift-tasks' and (storage.foldername(name))[1] = 'live'
         and (storage.foldername(name))[2] = private.current_employee_id()::text);

-- ---------- shifts per branch (Kuwait time, from the January roster) ----------
insert into public.shift_task_shifts (branch_id, shift_key, starts, ends)
select b.id, v.k, v.s::time, v.e::time from public.branches b join (values
  ('صباح السالم', 'M', '10:00', '19:00'), ('صباح السالم', 'E', '19:00', '04:00'),
  ('الجابرية',   'M', '08:00', '17:00'), ('الجابرية',   'E', '17:00', '02:00'),
  ('المهبولة',   'M', '09:00', '18:00'), ('المهبولة',   'E', '18:00', '03:00'),
  ('العارضيه',   'M', '12:00', '00:00'), ('العارضيه',   'E', '00:00', '12:00'),
  ('الجهراء',    'M', '12:00', '00:00'), ('الجهراء',    'E', '00:00', '12:00')) v(n, k, s, e) on v.n = b.name
on conflict (branch_id, shift_key) do update set starts = excluded.starts, ends = excluded.ends;

-- ---------- task lists: the agreed list for every branch, with each branch's own fridges from the equipment census ----------
-- wording fixes that were Sabah-only
update public.shift_task_templates set title = jsonb_build_object(
    'ar', 'تشيلر واحد من الداخل (بالدور، كل ليلة واحد)', 'en', 'One chiller inside (in turn, one each night)',
    'hi', 'एक चिलर अंदर से (बारी से, हर रात एक)', 'ne', 'एउटा चिलर भित्रबाट (पालैपालो, हरेक रात एउटा)')
 where code = 'n4';
update public.shift_task_templates set title = jsonb_build_object(
    'ar', 'مكينة الثلج وصاعق الحشرات', 'en', 'Ice machine and insect killer',
    'hi', 'बर्फ़ मशीन और कीड़ा मारने की मशीन', 'ne', 'बरफ मेसिन र किरा मार्ने मेसिन')
 where code = 'n5';

-- copy the list to the other four branches (same codes, same wording)
insert into public.shift_task_templates (branch_id, shift_key, role_key, code, kind, photo_rule, title, cfg, is_end, no_carry, min_secs, sort)
select b.id, t.shift_key, t.role_key, t.code, t.kind, t.photo_rule, t.title, t.cfg, t.is_end, t.no_carry, t.min_secs, t.sort
  from public.shift_task_templates t
  join public.branches b on b.name in ('الجابرية', 'المهبولة', 'العارضيه', 'الجهراء')
 where t.branch_id = '522f7515-f291-40cc-a7cc-c1d744cab02a'
on conflict (branch_id, shift_key, code) do nothing;

-- each branch's fridges, by the name on their sticker (English name for en/hi/ne)
with eqp as (
  select e.branch_id, e.kind, e.code,
         jsonb_build_object('ar', coalesce(nullif(e.sticker_name, ''), e.name), 'en', coalesce(nullif(e.name_en, ''), e.name),
                            'hi', coalesce(nullif(e.name_en, ''), e.name), 'ne', coalesce(nullif(e.name_en, ''), e.name)) as n,
         coalesce(e.kind = 'fridge' and (coalesce(e.station, '') in ('cashier', 'barista') or coalesce(e.name, '') ilike '%مشروب%'
                  or coalesce(e.name_en, '') ilike '%drink%' or coalesce(e.name_en, '') ilike '%display%'
                  or coalesce(e.name_en, '') ilike '%front%'), false) as front
    from public.equipment e
   where e.active and e.kind in ('chiller', 'fridge', 'freezer') and coalesce(e.status, '') not in ('retired', 'broken', 'scrapped', 'removed')
     and coalesce(e.name, '') not ilike '%ثلج%' and coalesce(e.name_en, '') not ilike '%ice%'),
lists as (
  select branch_id,
    jsonb_agg(jsonb_build_object('n', n, 'min', -5, 'max', 30, 'ok_min', 0, 'ok_max', 5) order by code) filter (where front) as c2,
    jsonb_agg(jsonb_build_object('n', n, 'min', -5, 'max', 30, 'ok_min', 0, 'ok_max', 5) order by code) filter (where kind = 'chiller') as a1,
    jsonb_agg(case when kind = 'freezer' then jsonb_build_object('n', n, 'min', -30, 'max', 15, 'ok_min', -30, 'ok_max', -18)
                   else jsonb_build_object('n', n, 'min', -5, 'max', 30, 'ok_min', 0, 'ok_max', 5) end
              order by (kind = 'freezer') desc, code) filter (where kind = 'freezer' or (kind = 'fridge' and not front)) as a2
    from eqp group by branch_id)
update public.shift_task_templates t set
  cfg = jsonb_build_object('eq', coalesce(q.eq, '[]'::jsonb)),
  title = case t.code
    when 'c2' then jsonb_build_object('ar', 'ثلاجات الكاشير والمشروبات: اختر الحرارة', 'en', 'Cashier and drinks fridges: pick the temperature',
                                      'hi', 'कैशियर और ड्रिंक्स फ्रिज: तापमान चुनें', 'ne', 'क्यासियर र पेय फ्रिज: तापक्रम छान्नुहोस्')
    when 'a1' then jsonb_build_object('ar', 'تشيلرات المطبخ: اختر الحرارة', 'en', 'Kitchen chillers: pick the temperature',
                                      'hi', 'किचन चिलर: तापमान चुनें', 'ne', 'भान्साका चिलर: तापक्रम छान्नुहोस्')
    else jsonb_build_object('ar', 'الفريزر والثلاجات: اختر الحرارة', 'en', 'Freezer and fridges: pick the temperature',
                            'hi', 'फ्रीज़र और फ्रिज: तापमान चुनें', 'ne', 'फ्रिजर र फ्रिजहरू: तापक्रम छान्नुहोस्') end,
  active = q.eq is not null
  from (select x.id, case x.code when 'c2' then l.c2 when 'a1' then l.a1 else l.a2 end as eq
          from public.shift_task_templates x left join lists l on l.branch_id = x.branch_id
         where x.code in ('c2', 'a1', 'a2')
           and x.branch_id in (select id from public.branches where name in ('صباح السالم', 'الجابرية', 'المهبولة', 'العارضيه', 'الجهراء'))) q
 where q.id = t.id;
-- cleaning tasks from each branch's own equipment census: the task names the branch's own machines (the name on
-- their sticker, the code that is on its QR sticker), and a task with nothing to clean in that branch is not made.
-- (No branch lists a barista machine, so «clean the barista machine» becomes the branch's blenders and juicer.)
with eq as (
  select e.branch_id, e.code, coalesce(nullif(e.sticker_name, ''), e.name) as ar, coalesce(nullif(e.name_en, ''), e.name) as en,
    case
      when e.kind = 'chiller' then 'chiller'
      when e.kind in ('grill', 'charcoal') and coalesce(e.name, '') !~ 'طباخ' and coalesce(e.name_en, '') !~* 'range|stove' then 'grill'
      when coalesce(e.name, '') ~ 'طباخ' or coalesce(e.name_en, '') ~* 'range|stove' then 'stove'
      when e.kind in ('oven', 'micro') or coalesce(e.name, '') ~ 'معكرونة' or coalesce(e.name_en, '') ~* 'pasta' then 'hot'
      when coalesce(e.name, '') ~ 'خلاط|عصارة' or coalesce(e.name_en, '') ~* 'blender|juicer' then 'drink'
      when coalesce(e.name, '') ~ 'ثلج|حشرات' or coalesce(e.name_en, '') ~* 'ice machine|insect' then 'iceinsect'
    end as grp
    from public.equipment e
   where e.active and coalesce(e.status, '') not in ('retired', 'broken', 'scrapped', 'removed')
     and e.branch_id in (select id from public.branches where name in ('صباح السالم', 'الجابرية', 'المهبولة', 'العارضيه', 'الجهراء'))),
want(code, grps, p_ar, p_en, p_hi, p_ne) as (values
  ('a5', array['grill'],          'نظّف بعد الشغل: ', 'Clean after use: ', 'काम के बाद साफ़ करें: ', 'कामपछि सफा गर्नुहोस्: '),
  ('a6', array['stove', 'hot'],   'نظّف: ', 'Clean: ', 'साफ़ करें: ', 'सफा गर्नुहोस्: '),
  ('c4', array['drink'],          'نظّف: ', 'Clean: ', 'साफ़ करें: ', 'सफा गर्नुहोस्: '),
  ('n1', array['grill', 'stove'], 'إزالة الدهون: ', 'Degrease: ', 'चिकनाई साफ़ करें: ', 'चिल्लो सफा गर्नुहोस्: '),
  ('n2', array['hot'],            'من الداخل: ', 'Inside: ', 'अंदर से: ', 'भित्रबाट: '),
  ('n4', array['chiller'],        'تشيلر واحد من الداخل بالدور، كل ليلة واحد: ', 'One chiller inside, in turn, one each night: ', 'एक चिलर अंदर से, बारी से: ', 'एउटा चिलर भित्रबाट, पालैपालो: '),
  ('n5', array['iceinsect'],      'نظّف: ', 'Clean: ', 'साफ़ करें: ', 'सफा गर्नुहोस्: ')),
built as (
  select t.id, w.*, (select string_agg(distinct q.ar, '، ') from eq q where q.branch_id = t.branch_id and q.grp = any(w.grps)) as ar,
         (select string_agg(distinct q.en, ', ') from eq q where q.branch_id = t.branch_id and q.grp = any(w.grps)) as en,
         (select jsonb_agg(q.code order by q.code) from eq q where q.branch_id = t.branch_id and q.grp = any(w.grps)) as codes
    from public.shift_task_templates t join want w on w.code = t.code
   where t.branch_id in (select id from public.branches where name in ('صباح السالم', 'الجابرية', 'المهبولة', 'العارضيه', 'الجهراء')))
update public.shift_task_templates t set
  title = case when b.ar is null then t.title else jsonb_build_object('ar', b.p_ar || b.ar, 'en', b.p_en || b.en, 'hi', b.p_hi || b.en, 'ne', b.p_ne || b.en) end,
  cfg = t.cfg || jsonb_build_object('codes', coalesce(b.codes, '[]'::jsonb)),
  active = b.ar is not null
  from built b where b.id = t.id;
-- the fridge lines carry their codes too, so a reading is matched to the sticker
update public.shift_task_templates t set cfg = jsonb_set(t.cfg, '{eq}', (
    select coalesce(jsonb_agg(x.e || coalesce((select jsonb_build_object('code', q.code) from public.equipment q
                                                where q.branch_id = t.branch_id and q.active
                                                  and coalesce(nullif(q.sticker_name, ''), q.name) = x.e->'n'->>'ar' limit 1), '{}'::jsonb)
                              order by x.o), '[]'::jsonb)
      from jsonb_array_elements(t.cfg->'eq') with ordinality x(e, o)))
 where t.code in ('c2', 'a1', 'a2') and jsonb_typeof(t.cfg->'eq') = 'array';

-- the drinks-fridge sticker check only where there is a cashier fridge
update public.shift_task_templates t set active = c2.active
  from public.shift_task_templates c2
 where c2.branch_id = t.branch_id and c2.shift_key = t.shift_key and c2.code = 'c2' and t.code = 'c3';

-- ---------- switch on: every branch from the 2 Jan morning shift ----------
insert into public.shift_task_live (branch_id, live_from, supervisor_m, supervisor_e, night_at)
select b.id, timestamptz '2027-01-02 06:00+03',
       case when b.name = 'صباح السالم' then (select id from public.employees where lower(trim(full_name)) = 'rohit manandhar' and active limit 1) end,
       null, v.q::time
  from public.branches b join (values ('صباح السالم', '02:00'), ('الجابرية', '00:30'), ('المهبولة', '01:00'),
                                      ('العارضيه', '04:00'), ('الجهراء', '04:00')) v(n, q) on v.n = b.name
on conflict (branch_id) do update set live_from = excluded.live_from, supervisor_m = excluded.supervisor_m, night_at = excluded.night_at;

-- ---------- cron ----------
select cron.unschedule(jobid) from cron.job where jobname = 'shift-tasks-live';
select cron.schedule('shift-tasks-live', '*/10 * * * *', 'select private.st_cron()');

-- ---------- stop here if anything did not land (the whole migration rolls back) ----------
do $$
declare n int;
begin
  select count(*) into n from public.shift_task_live; if n <> 5 then raise exception 'shift_tasks live: % branches, expected 5', n; end if;
  select count(*) into n from public.shift_task_shifts s join public.shift_task_live l on l.branch_id = s.branch_id;
  if n <> 10 then raise exception 'shift_tasks live: % shift rows, expected 10', n; end if;
  if (select supervisor_m from public.shift_task_live l join public.branches b on b.id = l.branch_id where b.name = 'صباح السالم') is null then
    raise exception 'shift_tasks live: Rohit (Sabah morning supervisor) not found';
  end if;
  select count(*) into n from public.shift_task_live l
   where (select count(*) from public.shift_task_templates t where t.branch_id = l.branch_id and t.active and t.code in ('a1', 'a2')) < 2;
  if n > 0 then raise exception 'shift_tasks live: % branches without their fridge tasks', n; end if;
end $$;

-- ---------- grants ----------
revoke all on function private.st_on(uuid) from public, anon, authenticated;
revoke all on function private.st_trylock(text, uuid, date) from public, anon, authenticated;
revoke all on function private.st_shift(uuid, timestamptz) from public, anon, authenticated;
revoke all on function private.st_day(uuid, timestamptz, text) from public, anon, authenticated;
revoke all on function private.st_end(uuid, date, text) from public, anon, authenticated;
revoke all on function private.st_role(uuid, uuid, text) from public, anon, authenticated;
revoke all on function private.st_name(text, text) from public, anon, authenticated;
revoke all on function private.st_is_present(text, text, uuid, date, text) from public, anon, authenticated;
revoke all on function private.st_leave(text, uuid, date, text, text, int, timestamptz) from public, anon, authenticated;
revoke all on function private.st_night(text, uuid, date) from public, anon, authenticated;
revoke all on function private.st_absence_live(uuid) from public, anon, authenticated;
revoke all on function private.st_cron() from public, anon, authenticated;
revoke all on function private.st_on_attendance() from public, anon, authenticated;
revoke all on function public.shift_tasks_my() from public, anon;
revoke all on function public.shift_tasks_badge() from public, anon;
revoke all on function public.shift_tasks_reason(int) from public, anon;
grant execute on function public.shift_tasks_my() to authenticated;
grant execute on function public.shift_tasks_badge() to authenticated;
grant execute on function public.shift_tasks_reason(int) to authenticated;
-- ROLLBACK: one step = delete from public.shift_task_live;  full = 20270102_shift_tasks_live_ROLLBACK.sql
