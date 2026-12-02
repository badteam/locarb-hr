-- Late roster updates fix the past: when a published roster day that has already passed is changed (someone covered a
-- shift, moved branch, was sick), that day's punches are checked again against the new plan: expected branch and
-- "outside the branch" flag, lateness, missed-punch flags, overtime and short hours. Publishing a month that already
-- started does the same for its past days.

create or replace function private.reprocess_attendance_day(p_emp uuid, p_day date)
returns int language plpgsql security definer set search_path = public, private as $$
declare a attendance; exp_b uuid; hit uuid; hit_name text; new_branch uuid; new_inside boolean; new_note text; new_late int;
        n int := 0; rr roster_days; today date := (now() at time zone 'Asia/Kuwait')::date;
begin
  rr := private.roster_on(p_emp, p_day);   -- published roster only
  for a in select * from attendance where employee_id = p_emp and work_date = p_day loop
    exp_b := private.expected_branch(p_emp, a.check_in_at);
    new_branch := a.branch_id; new_inside := a.inside_geofence; new_note := a.note;
    if a.check_in_lat is not null and a.check_in_lng is not null then
      hit := private.branch_at(a.check_in_lat, a.check_in_lng, exp_b);
      select name into hit_name from branches where id = hit;
      new_branch := coalesce(hit, exp_b);
      new_inside := hit is not null;
      new_note := case when hit is not null and hit is distinct from exp_b then 'فرع ' || hit_name end;
    end if;
    new_late := case when a.method in ('app','kiosk','device','correction','biometric') and a.check_in_at is not null
                     then private.late_for(p_emp, a.check_in_at) else a.late_minutes end;
    if (new_branch, new_inside, new_note, new_late) is distinct from (a.branch_id, a.inside_geofence, a.note, a.late_minutes) then
      update attendance set branch_id = new_branch, inside_geofence = new_inside, note = new_note, late_minutes = new_late where id = a.id;
      n := n + 1;
    end if;
  end loop;

  if rr.kind is not null and rr.kind <> 'work' then
    -- now an off / leave / sick day: a "forgot to punch" flag for it no longer stands
    update missed_punches set resolved = true where employee_id = p_emp and work_date = p_day and not resolved;
    if found then n := n + 1; end if;
  elsif rr.kind = 'work' and p_day < today
        and not exists (select 1 from attendance where employee_id = p_emp and work_date = p_day)
        and not exists (select 1 from leave_requests l where l.employee_id = p_emp and l.status = 'approved' and p_day between l.start_date and l.end_date) then
    -- now a work day with no punch at all: flag it for HR (the employee is not notified again for an old day)
    insert into missed_punches(employee_id, work_date, kind) values (p_emp, p_day, 'no_punch') on conflict do nothing;
    if found then n := n + 1; end if;
  end if;

  perform private.recompute_day_hours(p_emp, p_day);
  return n;
end $$;

create or replace function public.roster_save(p_changes jsonb, p_source text default 'roster')
returns json language plpgsql security definer set search_path = public, private as $$
declare c jsonb; me uuid := private.current_employee_id(); e employees; old roster_days; nr roster_days; t roster_templates;
        k text; d date; n int := 0; today date := (now() at time zone 'Asia/Kuwait')::date;
        changed jsonb := '{}'::jsonb; emp_id uuid; days text; cnt int; notified int := 0;
        past jsonb := '[]'::jsonb; p jsonb; fixed int := 0; fixed_days int := 0; r int;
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
      if exists (select 1 from roster_months m where m.month = date_trunc('month', d)::date and m.published_at is not null) then
        if d >= today then
          changed := jsonb_set(changed, array[e.id::text], coalesce(changed->(e.id::text), '[]'::jsonb) || to_jsonb(d));
        end if;
        -- today and earlier days: fix the punches already recorded
        if d <= today then past := past || jsonb_build_object('e', e.id, 'd', d); end if;
      end if;
    end if;
  end loop;

  for p in select * from jsonb_array_elements(past) loop
    r := private.reprocess_attendance_day((p->>'e')::uuid, (p->>'d')::date);
    fixed := fixed + r; fixed_days := fixed_days + 1;
  end loop;

  for emp_id in select (jsonb_object_keys(changed))::uuid loop
    select string_agg(to_char(x, 'DD/MM'), '، ' order by x), count(*) into days, cnt from (
      select distinct x::date as x from (
        select jsonb_array_elements_text(changed->(emp_id::text)) as x
        union all
        select jsonb_array_elements_text(nt.params->'iso') from notifications nt
        where nt.employee_id = emp_id and nt.kind = 'roster_changed' and nt.read_at is null and nt.created_at > now() - interval '15 minutes') a) b;
    update notifications set params = jsonb_build_object('days', days, 'n', cnt, 'iso', (select jsonb_agg(distinct v) from (
             select jsonb_array_elements(coalesce(params->'iso', '[]'::jsonb)) v union all select jsonb_array_elements(changed->(emp_id::text))) z)),
           body = 'تغيّر جدول دوامك بتاريخ: ' || days
    where id = (select nt.id from notifications nt where nt.employee_id = emp_id and nt.kind = 'roster_changed' and nt.read_at is null
                and nt.created_at > now() - interval '15 minutes' order by nt.created_at desc limit 1);
    if not found then
      insert into notifications(employee_id, title, body, link, kind, params)
      values (emp_id, 'تغيّر دوامك', 'تغيّر جدول دوامك بتاريخ: ' || days, '/my-schedule', 'roster_changed',
              jsonb_build_object('days', days, 'n', cnt, 'iso', changed->(emp_id::text)));
    end if;
    notified := notified + 1;
  end loop;
  return json_build_object('saved', n, 'notified', notified, 'past_days', fixed_days, 'fixed', fixed);
end $$;

create or replace function public.roster_publish(p_month date)
returns json language plpgsql security definer set search_path = public, private as $$
declare m date := date_trunc('month', p_month)::date; n int := 0; was timestamptz; today date := (now() at time zone 'Asia/Kuwait')::date;
        r record; fixed int := 0; fixed_days int := 0;
begin
  if not private.has_perm('manage_roster') then raise exception 'not allowed'; end if;
  select published_at into was from roster_months where month = m;
  insert into roster_months(month, published_at, published_by) values (m, now(), private.current_employee_id())
  on conflict (month) do update set published_at = coalesce(roster_months.published_at, now()), published_by = coalesce(roster_months.published_by, excluded.published_by);
  if was is null then
    insert into notifications(employee_id, title, body, link, kind, params)
    select distinct r2.employee_id, 'جدول الدوام نزل', 'جدول دوامك لشهر ' || to_char(m, 'MM/YYYY') || ' جاهز. افتحه وشوف أيامك.', '/my-schedule',
           'roster_published', jsonb_build_object('month', to_char(m, 'MM/YYYY'))
    from roster_days r2 join employees e on e.id = r2.employee_id and e.active
    where r2.day >= m and r2.day < m + interval '1 month';
    get diagnostics n = row_count;
    -- a month published after it started: its days so far are re-checked against the roster
    for r in select employee_id, day from roster_days where day >= m and day <= least(today, (m + interval '1 month' - interval '1 day')::date) loop
      fixed := fixed + private.reprocess_attendance_day(r.employee_id, r.day); fixed_days := fixed_days + 1;
    end loop;
  end if;
  return json_build_object('published', true, 'notified', n, 'past_days', fixed_days, 'fixed', fixed);
end $$;
