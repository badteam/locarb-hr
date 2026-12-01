-- Roster editing: every change goes through roster_save (permission check, history, and one notification
-- per changed employee once the month is published).

create or replace function public.roster_save(p_changes jsonb, p_source text default 'roster')
returns json language plpgsql security definer set search_path = public, private as $$
declare c jsonb; me uuid := private.current_employee_id(); e employees; old roster_days; nr roster_days; t roster_templates;
        k text; d date; n int := 0; today date := (now() at time zone 'Asia/Kuwait')::date;
        changed jsonb := '{}'::jsonb; emp_id uuid; days text; cnt int; notified int := 0;
begin
  if me is null then raise exception 'not allowed'; end if;
  if jsonb_typeof(p_changes) <> 'array' then raise exception 'changes must be a list'; end if;
  for c in select * from jsonb_array_elements(p_changes) loop
    select * into e from employees where id = (c->>'employee_id')::uuid;
    if e.id is null then raise exception 'unknown employee'; end if;
    d := (c->>'day')::date;
    if d is null then raise exception 'day required'; end if;
    if not (private.perm_on_branch('manage_roster', e.branch_id)
            or (c->>'branch_id' is not null and private.perm_on_branch('manage_roster', (c->>'branch_id')::uuid))) then
      raise exception 'not allowed';
    end if;
    old := null; nr := null; t := null;
    select * into old from roster_days where employee_id = e.id and day = d;
    if coalesce((c->>'delete')::boolean, false) then
      delete from roster_days where employee_id = e.id and day = d;
    else
      if c->>'template_id' is not null then select * into t from roster_templates where id = (c->>'template_id')::uuid; end if;
      k := coalesce(c->>'kind', t.kind);
      if k is null or k not in ('work','off','leave','sick') then raise exception 'kind required'; end if;
      insert into roster_days(employee_id, day, kind, branch_id, start_time, end_time, template_id, covers_employee_id, note, updated_by, updated_at)
      values (e.id, d, k,
        case when k = 'work' then coalesce((c->>'branch_id')::uuid, old.branch_id, e.branch_id) end,
        case when k = 'work' then coalesce((c->>'start_time')::time, t.start_time, old.start_time) end,
        case when k = 'work' then coalesce((c->>'end_time')::time, t.end_time, old.end_time) end,
        t.id, (c->>'covers_employee_id')::uuid, nullif(trim(c->>'note'), ''), me, now())
      on conflict (employee_id, day) do update set kind = excluded.kind, branch_id = excluded.branch_id,
        start_time = excluded.start_time, end_time = excluded.end_time, template_id = excluded.template_id,
        covers_employee_id = excluded.covers_employee_id, note = excluded.note, updated_by = me, updated_at = now()
      returning * into nr;
    end if;
    if (old.kind, old.branch_id, old.start_time, old.end_time) is distinct from (nr.kind, nr.branch_id, nr.start_time, nr.end_time) then
      n := n + 1;
      insert into roster_log(employee_id, day, before, after, by_employee, source)
      values (e.id, d, case when old.employee_id is not null then to_jsonb(old) end, case when nr.employee_id is not null then to_jsonb(nr) end, me, coalesce(p_source, 'roster'));
      if d >= today and exists (select 1 from roster_months m where m.month = date_trunc('month', d)::date and m.published_at is not null) then
        changed := jsonb_set(changed, array[e.id::text], coalesce(changed->(e.id::text), '[]'::jsonb) || to_jsonb(d));
      end if;
    end if;
  end loop;

  for emp_id in select (jsonb_object_keys(changed))::uuid loop
    select string_agg(to_char(x::date, 'DD/MM'), '، ' order by x::date), count(*) into days, cnt
      from (select distinct jsonb_array_elements_text(changed->(emp_id::text)) x) s;
    insert into notifications(employee_id, title, body, link, kind, params)
    values (emp_id, 'تغيّر دوامك', 'تغيّر جدول دوامك بتاريخ: ' || days, '/my-schedule', 'roster_changed', jsonb_build_object('days', days, 'n', cnt));
    notified := notified + 1;
  end loop;
  return json_build_object('saved', n, 'notified', notified);
end $$;

-- fill a month from the one before it, weekday for weekday (Sunday copies a Sunday), only empty days unless overwrite
create or replace function public.roster_copy_month(p_month date, p_branch uuid default null, p_overwrite boolean default false)
returns json language plpgsql security definer set search_path = public, private as $$
declare m date := date_trunc('month', p_month)::date; ch jsonb;
begin
  if not private.has_perm('manage_roster') then raise exception 'not allowed'; end if;
  with days as (select g::date as d from generate_series(m, (m + interval '1 month' - interval '1 day')::date, interval '1 day') g),
  src as (select d, (d - 28 - 7 * greatest(0, ceil(((d - 28) - m + 1) / 7.0))::int) as s from days),
  rows as (
    select r.employee_id, x.d, r.kind, r.branch_id, r.start_time, r.end_time, r.template_id
    from src x join roster_days r on r.day = x.s
    join employees e on e.id = r.employee_id and e.active
    where (p_branch is null or e.branch_id = p_branch or r.branch_id = p_branch)
      and private.perm_on_branch('manage_roster', e.branch_id)
      and (p_overwrite or not exists (select 1 from roster_days t where t.employee_id = r.employee_id and t.day = x.d)))
  select coalesce(jsonb_agg(jsonb_build_object('employee_id', employee_id, 'day', d, 'kind', kind, 'branch_id', branch_id,
           'start_time', start_time, 'end_time', end_time, 'template_id', template_id)), '[]'::jsonb)
    into ch from rows;
  return public.roster_save(ch, 'copy');
end $$;

-- publish a month: employees can see it and each one gets one notification
create or replace function public.roster_publish(p_month date)
returns json language plpgsql security definer set search_path = public, private as $$
declare m date := date_trunc('month', p_month)::date; n int := 0; was timestamptz;
begin
  if not private.has_perm('manage_roster') then raise exception 'not allowed'; end if;
  select published_at into was from roster_months where month = m;
  insert into roster_months(month, published_at, published_by) values (m, now(), private.current_employee_id())
  on conflict (month) do update set published_at = coalesce(roster_months.published_at, now()), published_by = coalesce(roster_months.published_by, excluded.published_by);
  if was is null then
    insert into notifications(employee_id, title, body, link, kind, params)
    select distinct r.employee_id, 'جدول الدوام نزل', 'جدول دوامك لشهر ' || to_char(m, 'MM/YYYY') || ' جاهز. افتحه وشوف أيامك.', '/my-schedule',
           'roster_published', jsonb_build_object('month', to_char(m, 'MM/YYYY'))
    from roster_days r join employees e on e.id = r.employee_id and e.active
    where r.day >= m and r.day < m + interval '1 month';
    get diagnostics n = row_count;
  end if;
  return json_build_object('published', true, 'notified', n);
end $$;

-- who can cover a shift: people off or without a plan that day first, then the same branch, then the fewest hours that week
create or replace function public.roster_cover_candidates(p_day date, p_start time, p_end time, p_branch uuid, p_exclude uuid default null)
returns table(employee_id uuid, full_name text, branch_id uuid, status text, week_minutes int, same_branch boolean)
language plpgsql stable security definer set search_path = public, private as $$
#variable_conflict use_column
declare s int := extract(epoch from p_start)::int / 60; f int; dow text := lower(trim(to_char(p_day, 'FMDay')));
begin
  if not private.has_perm('manage_roster') then raise exception 'not allowed'; end if;
  f := extract(epoch from p_end)::int / 60; if f <= s then f := f + 1440; end if;
  return query
  with c as (
    select e.id, e.full_name, e.branch_id as home, r.kind, r.start_time, r.end_time, e.weekly_holidays
    from employees e left join roster_days r on r.employee_id = e.id and r.day = p_day
    where e.active and e.id is distinct from p_exclude
      and not exists (select 1 from leave_requests l where l.employee_id = e.id and l.status = 'approved' and p_day between l.start_date and l.end_date)
      and coalesce(r.kind, 'x') not in ('leave', 'sick')),
  st as (
    select c.*, case
      when c.kind = 'off' then 'off'
      when c.kind is null and dow = any(coalesce(c.weekly_holidays, '{}')) then 'off'
      when c.kind is null then 'free'
      else case when (extract(epoch from c.start_time)::int / 60) < f
                 and (extract(epoch from c.end_time)::int / 60 + case when c.end_time <= c.start_time then 1440 else 0 end) > s
            then 'busy' else 'other_time' end end as status
    from c)
  select st.id, st.full_name, st.home, st.status,
    coalesce((select sum(private.roster_minutes(w))::int from roster_days w where w.employee_id = st.id and w.day between p_day - 3 and p_day + 3), 0),
    st.home = p_branch
  from st where st.status <> 'busy'
  order by (st.status in ('off','free')) desc, (st.home = p_branch) desc, 5 asc, st.full_name
  limit 40;
end $$;

grant execute on function public.roster_save(jsonb, text), public.roster_copy_month(date, uuid, boolean), public.roster_publish(date),
  public.roster_cover_candidates(date, time, time, uuid, uuid) to authenticated;
