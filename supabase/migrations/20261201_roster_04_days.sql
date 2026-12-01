-- Absence board, missed-punch alerts and daily hours follow the roster day when there is one.

create or replace function public.attendance_days(p_branch uuid, p_from date, p_to date)
returns table(employee_id uuid, full_name text, job_title text, branch_id uuid, pic text, work_date date, status text, detail text,
              check_in_at timestamp with time zone, check_out_at timestamp with time zone, late_minutes integer, att_branch_id uuid, outside boolean, notified boolean)
language plpgsql stable security definer set search_path to 'public', 'private' as $function$
declare today date := (now() at time zone 'Asia/Kuwait')::date; nowt time := (now() at time zone 'Asia/Kuwait')::time; one boolean := p_from = p_to;
begin
  if p_branch is null then
    if not private.has_perm('view_attendance') and not private.has_perm('manage_attendance') then raise exception 'not allowed'; end if;
  elsif not private.perm_on_branch('view_attendance', p_branch) and not private.perm_on_branch('manage_attendance', p_branch) then raise exception 'not allowed';
  end if;
  if p_to - p_from > 62 then raise exception 'range too long'; end if;
  return query
  with days as (select d::date as d from generate_series(p_from, least(p_to, today), interval '1 day') d),
  emps as (select e.*, (select min(x.work_date) from attendance x where x.employee_id = e.id) as fp
           from employees e where e.active and (p_branch is null or e.branch_id = p_branch)
             and (private.perm_on_branch('view_attendance', e.branch_id) or private.perm_on_branch('manage_attendance', e.branch_id))),
  att as (select distinct on (a.employee_id, a.work_date) a.* from attendance a join emps e on e.id = a.employee_id
          where a.work_date between p_from and p_to order by a.employee_id, a.work_date, a.check_in_at)
  select e.id, e.full_name, e.job_title, e.branch_id, e.personal_pic_path, dy.d,
    case when a.id is not null then 'present'
         when lv.id is not null or rd.kind in ('leave','sick') then 'leave'
         when rd.kind = 'off' then 'off'
         when rd.kind is null and lower(to_char(dy.d, 'FMday')) = any(coalesce(e.weekly_holidays, '{}')) then 'off'
         when dy.d = today and coalesce(case when rd.kind = 'work' then rd.start_time when e.work_mode = 'shift' then sh.start_time when e.work_mode = 'official' then e.official_start end, time '00:00') > nowt then 'not_started'
         else 'absent' end,
    case when a.id is null and lv.id is not null then lt.name
         when a.id is null and rd.kind = 'sick' then 'مريض'
         when a.id is null and rd.kind = 'leave' then 'إجازة'
         when a.id is null and dy.d = today then to_char(case when rd.kind = 'work' then rd.start_time when e.work_mode = 'shift' then sh.start_time when e.work_mode = 'official' then e.official_start end, 'HH24:MI')
           || case when rd.kind = 'work' and rd.branch_id is distinct from e.branch_id then ' · ' || coalesce((select b.name from branches b where b.id = rd.branch_id), '') else '' end end,
    a.check_in_at, a.check_out_at, a.late_minutes, a.branch_id, (a.inside_geofence = false),
    exists (select 1 from notifications n where n.employee_id = e.id and n.kind = 'missed_no_punch' and n.params->>'day' = dy.d::text)
  from emps e cross join days dy
  left join att a on a.employee_id = e.id and a.work_date = dy.d
  left join shifts sh on sh.id = e.shift_id
  left join roster_days rd on rd.employee_id = e.id and rd.day = dy.d
  left join lateral (select l.id, l.leave_type_id from leave_requests l where l.employee_id = e.id and l.status = 'approved' and dy.d between l.start_date and l.end_date limit 1) lv on true
  left join leave_types lt on lt.id = lv.leave_type_id
  where (e.hire_date is null or e.hire_date <= dy.d) and (one or (e.fp is not null and dy.d >= e.fp))
  union all
  select e.id, e.full_name, e.job_title, e.branch_id, e.personal_pic_path, null::date, 'never', null, null, null, null, null, null, false
  from emps e where not one and e.fp is null;
end $function$;

create or replace function private.detect_missed_punches(p_date date default null)
returns integer language plpgsql security definer set search_path to 'public' as $function$
declare d date := coalesce(p_date, (now() at time zone 'Asia/Kuwait')::date);
        dow text := lower(trim(to_char(d, 'FMDay'))); r record; n int := 0;
begin
  for r in
    select e.id, e.full_name,
      case when exists (select 1 from attendance a where a.employee_id = e.id and a.work_date = d and a.check_out_at is null) then 'no_checkout' else 'no_punch' end as kind
    from employees e
    left join roster_days rd on rd.employee_id = e.id and rd.day = d
    where e.active
      and case when rd.kind is not null then rd.kind = 'work' else not (dow = any(e.weekly_holidays)) end
      and (e.hire_date is null or d >= e.hire_date)
      and d >= (select min(a.work_date) from attendance a where a.employee_id = e.id)
      and not exists (select 1 from leave_requests lr where lr.employee_id = e.id and lr.status = 'approved' and d between lr.start_date and lr.end_date)
      and (not exists (select 1 from attendance a where a.employee_id = e.id and a.work_date = d)
           or exists (select 1 from attendance a where a.employee_id = e.id and a.work_date = d and a.check_out_at is null))
  loop
    insert into missed_punches(employee_id, work_date, kind) values (r.id, d, r.kind) on conflict do nothing;
    if found then
      insert into notifications(employee_id, title, body, link, kind, params) values
        (r.id, case when r.kind = 'no_punch' then 'نسيت تبصم اليوم؟' else 'نسيت تبصم انصراف؟' end,
         'ما فيه ' || case when r.kind = 'no_punch' then 'بصمة حضور' else 'بصمة انصراف' end || ' بتاريخ ' || to_char(d,'DD/MM/YYYY') || '. أرسل طلب نسيان بصمة.',
         '/corrections', 'missed_' || r.kind, jsonb_build_object('date', to_char(d,'DD/MM/YYYY')));
      n := n + 1;
    end if;
  end loop;
  if n > 0 then
    insert into notifications(for_hr, title, body, link)
    values (true, 'بصمات ناقصة', n || ' موظف ما كملوا بصمتهم بتاريخ ' || to_char(d,'DD/MM/YYYY'), '/corrections');
  end if;
  return n;
end $function$;

create or replace function private.recompute_day_hours(p_emp uuid, p_date date)
returns void language plpgsql security definer set search_path to 'public', 'private' as $function$
declare e employees; s payroll_settings; worked int; expected int; ot int; off boolean; dow text; rr roster_days;
        n int; open_n int; outside boolean; last_id uuid; review text;
begin
  if p_emp is null or p_date is null then return; end if;
  select * into e from employees where id = p_emp;
  if e.id is null then return; end if;
  select * into s from payroll_settings where id = 1;
  select count(*), count(*) filter (where check_out_at is null),
         coalesce(sum(floor(extract(epoch from (check_out_at - check_in_at)) / 60)) filter (where check_out_at is not null), 0),
         coalesce(bool_or(check_out_inside is false), false)
    into n, open_n, worked, outside
    from attendance where employee_id = e.id and work_date = p_date and check_in_at is not null;
  if n = 0 or open_n > 0 then return; end if;
  select id into last_id from attendance where employee_id = e.id and work_date = p_date order by check_out_at desc nulls last limit 1;
  dow := lower(trim(to_char(p_date, 'FMDay')));
  rr := private.roster_on(e.id, p_date);
  if rr.kind is not null then
    off := rr.kind <> 'work';
  else
    off := dow = any(e.weekly_holidays) or exists (
      select 1 from leave_requests lr join leave_types lt on lt.id = lr.leave_type_id
      where lr.employee_id = e.id and lr.status = 'approved' and lt.name = 'أوف' and p_date between lr.start_date and lr.end_date);
  end if;
  expected := coalesce(nullif(private.roster_minutes(rr), 0), round(private.daily_hours(e, s) * 60));
  ot := case when off then worked else worked - expected end;
  review := nullif(concat_ws(' · ',
    case when worked > 780 then 'يحتاج مراجعة: مجموع اليوم أكثر من 13 ساعة (يمكن نسي يبصم انصراف)' end,
    case when outside then 'يحتاج مراجعة: الانصراف كان برا الفرع' end), '');

  if ot >= s.ot_min_minutes then
    insert into overtime_entries(employee_id, work_date, attendance_id, minutes, is_offday, source, status, needs_review, note)
    values (e.id, p_date, last_id, ot, off, 'auto', 'pending', review is not null, review)
    on conflict (employee_id, work_date) where source = 'auto'
    do update set minutes = excluded.minutes, is_offday = excluded.is_offday, attendance_id = excluded.attendance_id,
                  needs_review = excluded.needs_review, note = excluded.note, status = 'pending'
    where overtime_entries.status not in ('approved','rejected');
  else
    update overtime_entries set status = 'void' where employee_id = e.id and work_date = p_date and source = 'auto' and status = 'pending';
  end if;

  if not off and worked >= 10 and worked < expected - coalesce(s.short_hours_tolerance, 15) then
    insert into short_hours(employee_id, work_date, attendance_id, worked_minutes, required_minutes)
    values (e.id, p_date, last_id, worked, expected)
    on conflict (employee_id, work_date) do update set worked_minutes = excluded.worked_minutes, required_minutes = excluded.required_minutes,
      attendance_id = excluded.attendance_id, status = case when short_hours.status = 'void' then 'pending' else short_hours.status end;
  else
    update short_hours set status = 'void' where employee_id = e.id and work_date = p_date and status = 'pending';
  end if;
end $function$;

-- the employee's own day for the home page: today's (or the current overnight) roster shift, published months only
create or replace function public.my_roster_now()
returns json language sql stable security definer set search_path = public, private as $$
  select case when r.employee_id is null then null else json_build_object('day', r.day, 'kind', r.kind, 'branch_id', r.branch_id,
    'branch_name', b.name, 'branch_name_en', b.name_en, 'start_time', r.start_time, 'end_time', r.end_time, 'note', r.note) end
  from (select (private.roster_at(e.id, now())).* from employees e where e.user_id = auth.uid() and e.active) r
  left join branches b on b.id = r.branch_id
  where exists (select 1 from roster_months m where m.month = date_trunc('month', r.day)::date and m.published_at is not null)
$$;
grant execute on function public.my_roster_now() to authenticated;
