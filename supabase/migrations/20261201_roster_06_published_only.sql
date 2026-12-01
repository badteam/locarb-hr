-- A roster month only governs punching, absences and reminders once it is published, so a draft being prepared
-- (or a half-filled month) never changes anything for staff. Plus the people list for the roster page.

create or replace view private.roster_live as
  select r.* from public.roster_days r
  join public.roster_months m on m.month = date_trunc('month', r.day)::date and m.published_at is not null;

create or replace function private.roster_on(p_emp uuid, p_day date)
returns public.roster_days language sql stable security definer set search_path = public, private as $$
  select r.* from private.roster_live r where r.employee_id = p_emp and r.day = p_day
$$;

create or replace function private.roster_at(p_emp uuid, p_at timestamptz)
returns public.roster_days language sql stable security definer set search_path = public, private as $$
  with d as (select (p_at at time zone 'Asia/Kuwait')::date as d),
  w as (
    select r.*, ((r.day + r.start_time) at time zone 'Asia/Kuwait') as s_ts,
           ((r.day + r.end_time + case when r.end_time <= r.start_time then interval '1 day' else interval '0' end) at time zone 'Asia/Kuwait') as e_ts
    from private.roster_live r, d
    where r.employee_id = p_emp and r.day between d.d - 1 and d.d + 1 and r.kind = 'work')
  select x.employee_id, x.day, x.kind, x.branch_id, x.start_time, x.end_time, x.template_id, x.covers_employee_id, x.note, x.updated_by, x.updated_at
  from (
    select w.employee_id, w.day, w.kind, w.branch_id, w.start_time, w.end_time, w.template_id, w.covers_employee_id, w.note, w.updated_by, w.updated_at,
           0 as pri, abs(extract(epoch from p_at - w.s_ts)) as dist
    from w where p_at between w.s_ts - interval '3 hours' and w.e_ts + interval '3 hours'
    union all
    select r.*, 1, 0 from private.roster_live r, d where r.employee_id = p_emp and r.day = d.d
  ) x order by x.pri, x.dist limit 1
$$;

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
  left join private.roster_live rd on rd.employee_id = e.id and rd.day = dy.d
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
    left join private.roster_live rd on rd.employee_id = e.id and rd.day = d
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


-- people for the roster page (roster managers may not have the employees-page permission)
create or replace function public.roster_people(p_from date, p_to date)
returns json language sql stable security definer set search_path = public, private as $$
  select case when not private.has_perm('manage_roster') then null else json_build_object(
    'employees', coalesce((select json_agg(json_build_object('id', e.id, 'full_name', e.full_name, 'name_ar', e.name_ar, 'job_title', e.job_title,
        'branch_id', e.branch_id, 'weekly_holidays', e.weekly_holidays, 'pic', e.personal_pic_path, 'is_driver', e.is_driver,
        'work_mode', e.work_mode, 'has_login', e.user_id is not null) order by e.full_name)
      from employees e where e.active and e.app_role <> 'admin' and private.perm_on_branch('manage_roster', e.branch_id)), '[]'::json),
    'leaves', coalesce((select json_agg(json_build_object('employee_id', l.employee_id, 'start_date', l.start_date, 'end_date', l.end_date, 'type', lt.name))
      from leave_requests l left join leave_types lt on lt.id = l.leave_type_id join employees e on e.id = l.employee_id and e.active
      where l.status = 'approved' and l.start_date <= p_to and l.end_date >= p_from and private.perm_on_branch('manage_roster', e.branch_id)), '[]'::json)
  ) end
$$;
grant execute on function public.roster_people(date, date) to authenticated;

-- overnight roster shifts: the punch belongs to the roster day
create or replace function public.check_in(p_lat double precision default null, p_lng double precision default null, p_method text default 'biometric')
returns attendance language plpgsql security definer set search_path to 'public', 'private' as $function$
declare emp employees; home branches; hit uuid; rec attendance; inside boolean; at_branch uuid; title text; msg text; hit_name text; r roster_days; exp_b uuid;
        loc_today date := (now() at time zone 'Asia/Kuwait')::date; hhmm text := to_char(now() at time zone 'Asia/Kuwait', 'HH24:MI');
begin
  select * into emp from employees where user_id = auth.uid() and active;
  if emp.id is null then raise exception 'not an active employee'; end if;
  if emp.punch_mode in ('device','kiosk') then raise exception 'punch mode %', emp.punch_mode; end if;
  if p_lat is null or p_lng is null then raise exception 'location required'; end if;
  select * into rec from attendance where employee_id = emp.id and check_out_at is null and check_in_at > now() - interval '16 hours'
    order by check_in_at desc limit 1;
  if rec.id is not null then raise exception 'already checked in'; end if;
  if exists (select 1 from attendance where employee_id = emp.id and check_out_at > now() - interval '5 minutes') then
    raise exception 'just checked out';
  end if;

  r := private.roster_at(emp.id, now());
  exp_b := case when r.kind = 'work' then r.branch_id else emp.branch_id end;
  -- an overnight roster shift punched in just before midnight belongs to the roster day
  if r.kind = 'work' then loc_today := r.day; end if;
  select * into home from branches where id = exp_b;
  hit := private.branch_at(p_lat, p_lng, exp_b);
  select name into hit_name from branches where id = hit;
  if hit is not null then
    inside := true; at_branch := hit;
    if hit is distinct from exp_b and emp.location_mode <> 'flex' then
      title := 'بصمة في فرع ثاني';
      msg := emp.full_name || ' بصم حضور من جواله في فرع ' || hit_name || ' (' || case when r.kind = 'work' then 'دوامه اليوم في ' else 'فرعه ' end || coalesce(home.name, '—') || ') الساعة ' || hhmm;
    end if;
  else
    at_branch := exp_b;
    if home.latitude is not null or emp.location_mode = 'flex' then
      inside := false; title := 'بصمة برا الفرع';
      msg := emp.full_name || case when emp.location_mode = 'flex' then ' (مرن) بصم حضور من جواله وهو برا كل الفروع'
                                   else ' بصم حضور من جواله وهو برا الفرع (' || coalesce(home.name, '—') || ')' end || ' الساعة ' || hhmm;
    end if;
  end if;
  if msg is null and r.kind in ('off','leave','sick') then
    title := 'بصمة في يوم مو دوامه';
    msg := emp.full_name || ' بصم حضور الساعة ' || hhmm || ' واليوم في جدول الدوام ' || case r.kind when 'off' then 'أوف' when 'leave' then 'إجازة' else 'مريض' end;
  end if;

  insert into attendance(employee_id, branch_id, work_date, check_in_at, check_in_lat, check_in_lng, inside_geofence, method, note)
  values (emp.id, at_branch, loc_today, now(), p_lat, p_lng, inside, p_method,
          case when hit is not null and hit is distinct from exp_b then 'فرع ' || hit_name end)
  returning * into rec;

  if msg is not null then perform private.punch_alert(emp, title, msg); end if;
  return rec;
end $function$;


create or replace function public.kiosk_punch(p_token text, p_phone text, p_code text, p_action text)
returns json language plpgsql security definer set search_path to 'public', 'private' as $function$
declare r json; emp employees; sh shifts; a attendance; br uuid; bname text; home text; other_branch boolean := false; other_shift boolean := false; diff numeric;
        ro roster_days; exp_b uuid; start_t time;
begin
  r := private.kiosk_check(p_token, p_phone, p_code);
  if not (r->>'ok')::boolean then return r; end if;
  select * into emp from employees where id = (r->>'employee_id')::uuid;
  br := (r->>'branch_id')::uuid;
  ro := private.roster_at(emp.id, now());
  exp_b := case when ro.kind = 'work' then ro.branch_id else emp.branch_id end;
  select name into bname from branches where id = br;
  select name into home from branches where id = exp_b;
  select * into a from attendance where employee_id = emp.id and check_out_at is null
    and check_in_at > now() - interval '16 hours' order by check_in_at desc limit 1;
  if p_action = 'in' then
    if a.id is not null then return json_build_object('ok', false, 'error', 'already_in'); end if;
    if exists (select 1 from attendance where employee_id = emp.id and check_out_at > now() - interval '5 minutes') then
      return json_build_object('ok', false, 'error', 'just_out');
    end if;
    insert into attendance(employee_id, branch_id, work_date, check_in_at, inside_geofence, method, note)
    values (emp.id, br, coalesce(case when ro.kind = 'work' then ro.day end, (now() at time zone 'Asia/Kuwait')::date), now(), true, 'kiosk',
            coalesce((select name from kiosk_devices where id = (r->>'kiosk_id')::uuid), 'صفحة البصمة'))
    returning * into a;
    other_branch := exp_b is distinct from br and emp.location_mode <> 'flex';
    if ro.kind = 'work' then start_t := ro.start_time;
    elsif ro.kind is null and emp.work_mode = 'shift' then
      select * into sh from shifts where id = emp.shift_id; start_t := sh.start_time;
    end if;
    if start_t is not null then
      diff := abs(extract(epoch from ((now() at time zone 'Asia/Kuwait')::time - start_t)) / 60);
      other_shift := least(diff, 1440 - diff) > 120;
    end if;
    -- with a roster the change is already planned by management: no need to ask the employee to request it
    if ro.kind = 'work' then other_shift := false; end if;
    if other_branch then
      insert into notifications(audience_perm, title, body, link)
      values ('manage_attendance', 'بصمة في فرع ثاني', emp.full_name || ' بصم حضور في فرع ' || coalesce(bname,'') || ' (' || case when ro.kind = 'work' then 'دوامه اليوم في ' else 'فرعه ' end || coalesce(home,'—') || ') الساعة ' || to_char(now() at time zone 'Asia/Kuwait', 'HH24:MI'), '/attendance');
    end if;
    return json_build_object('ok', true, 'action', 'in', 'at', a.check_in_at, 'late', a.late_minutes,
      'branch', bname, 'ask_branch', other_branch and ro.kind is distinct from 'work', 'ask_shift', other_shift);
  elsif p_action = 'out' then
    if a.id is null then return json_build_object('ok', false, 'error', 'not_in'); end if;
    if a.check_in_at > now() - interval '2 minutes' then return json_build_object('ok', false, 'error', 'too_soon'); end if;
    update attendance set check_out_at = now() where id = a.id returning * into a;
    return json_build_object('ok', true, 'action', 'out', 'at', a.check_out_at, 'in', a.check_in_at, 'branch', bname);
  end if;
  return json_build_object('ok', false, 'error', 'bad_action');
end $function$;

-- quick successive edits for one person merge into one notification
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
    -- several quick edits for the same person within 15 minutes: one notification (and one phone alert), days merged
    select string_agg(to_char(x, 'DD/MM'), '، ' order by x), count(*) into days, cnt from (
      select distinct x::date as x from (
        select jsonb_array_elements_text(changed->(emp_id::text)) as x
        union all
        select jsonb_array_elements_text(n.params->'iso') from notifications n
        where n.employee_id = emp_id and n.kind = 'roster_changed' and n.read_at is null and n.created_at > now() - interval '15 minutes') a) b;
    update notifications set params = jsonb_build_object('days', days, 'n', cnt, 'iso', (select jsonb_agg(distinct v) from (
             select jsonb_array_elements(coalesce(params->'iso', '[]'::jsonb)) v union all select jsonb_array_elements(changed->(emp_id::text))) z)),
           body = 'تغيّر جدول دوامك بتاريخ: ' || days
    where id = (select n.id from notifications n where n.employee_id = emp_id and n.kind = 'roster_changed' and n.read_at is null
                and n.created_at > now() - interval '15 minutes' order by n.created_at desc limit 1);
    if not found then
      insert into notifications(employee_id, title, body, link, kind, params)
      values (emp_id, 'تغيّر دوامك', 'تغيّر جدول دوامك بتاريخ: ' || days, '/my-schedule', 'roster_changed',
              jsonb_build_object('days', days, 'n', cnt, 'iso', changed->(emp_id::text)));
    end if;
    notified := notified + 1;
  end loop;
  return json_build_object('saved', n, 'notified', notified);
end $$;

