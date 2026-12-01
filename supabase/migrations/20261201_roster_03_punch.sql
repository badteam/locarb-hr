-- The roster drives punching: the day's branch (GPS geofence + "other branch" alerts), the start time (lateness),
-- work day vs off (missed-punch alerts, absences, overtime) and the expected hours. No roster row = profile as before.

create or replace function private.late_for(p_emp uuid, p_at timestamp with time zone)
returns integer language plpgsql stable security definer set search_path to 'public' as $function$
declare e employees; sh shifts; s payroll_settings; r roster_days; t time := (p_at at time zone 'Asia/Kuwait')::time; start_t time; grace int; d int;
begin
  select * into e from employees where id = p_emp;
  r := private.roster_at(p_emp, p_at);
  if r.kind = 'work' then
    select * into s from payroll_settings where id = 1;
    start_t := r.start_time; grace := coalesce(s.official_grace_minutes, 10);
  elsif r.kind is not null then
    return 0;                                  -- came in on a roster off / leave day: not lateness
  elsif e.work_mode = 'shift' then
    select * into sh from shifts where id = e.shift_id;
    start_t := sh.start_time; grace := sh.grace_minutes;
  elsif e.work_mode = 'official' then
    select * into s from payroll_settings where id = 1;
    start_t := e.official_start; grace := coalesce(s.official_grace_minutes, 10);
  end if;
  if start_t is null then return 0; end if;
  d := floor(extract(epoch from (t - start_t)) / 60)::int;
  d := ((d % 1440) + 1440) % 1440;
  if d >= 720 then d := d - 1440; end if;
  if abs(d) > 180 then return 0; end if;
  return least(180, greatest(0, d - coalesce(grace, 0)));
end $function$;

-- the branch an employee is expected at for a moment: the roster's branch on a roster work shift, else the profile branch
create or replace function private.expected_branch(p_emp uuid, p_at timestamptz)
returns uuid language sql stable security definer set search_path = public, private as $$
  select coalesce((select r.branch_id from private.roster_at(p_emp, p_at) r where r.kind = 'work'), (select branch_id from employees where id = p_emp))
$$;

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

create or replace function public.check_out(p_lat double precision, p_lng double precision)
returns attendance language plpgsql security definer set search_path to 'public', 'private' as $function$
declare emp employees; home branches; rec attendance; hit uuid; inside boolean; hit_name text; msg text; title text; exp_b uuid;
        hhmm text := to_char(now() at time zone 'Asia/Kuwait', 'HH24:MI');
begin
  select * into emp from employees where user_id = auth.uid() and active;
  if emp.id is null then raise exception 'not an active employee'; end if;
  if emp.punch_mode in ('device','kiosk') then raise exception 'punch mode %', emp.punch_mode; end if;
  if p_lat is null or p_lng is null then raise exception 'location required'; end if;
  select * into rec from attendance a where a.employee_id = emp.id and a.check_out_at is null and a.check_in_at > now() - interval '16 hours'
    order by a.check_in_at desc limit 1;
  if rec.id is null then raise exception 'no open check-in'; end if;
  if rec.check_in_at > now() - interval '2 minutes' then raise exception 'just checked in'; end if;

  exp_b := private.expected_branch(emp.id, rec.check_in_at);
  select * into home from branches where id = exp_b;
  hit := private.branch_at(p_lat, p_lng, rec.branch_id);
  select name into hit_name from branches where id = hit;
  inside := hit is not null;
  if hit is null then
    title := 'انصراف برا الفرع';
    msg := emp.full_name || case when emp.location_mode = 'flex' then ' (مرن) بصم انصراف وهو برا كل الفروع'
                                 else ' بصم انصراف من جواله وهو برا الفرع (' || coalesce(home.name, '—') || ')' end || ' الساعة ' || hhmm;
  elsif emp.location_mode <> 'flex' and hit is distinct from rec.branch_id and hit is distinct from exp_b then
    title := 'انصراف من فرع ثاني';
    msg := emp.full_name || ' بصم انصراف من فرع ' || hit_name || ' الساعة ' || hhmm;
  end if;

  update attendance set check_out_at = now(), check_out_lat = p_lat, check_out_lng = p_lng, check_out_branch_id = hit, check_out_inside = inside
  where id = rec.id returning * into rec;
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
    values (emp.id, br, (now() at time zone 'Asia/Kuwait')::date, now(), true, 'kiosk',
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
