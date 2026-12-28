-- What the punch and settlement screens need on top of ../base.sql. Functions are the live ones, read 28 Dec 2026.
alter table branches add column latitude double precision, add column longitude double precision, add column geofence_radius_m integer not null default 100;
alter table employees add column punch_mode text not null default 'mobile', add column work_mode text not null default 'flexible', add column location_mode text not null default 'branch', add column weekly_holidays text[] not null default '{friday}',
  add column personal_pic_path text, add column pending_pic_path text, add column pic_note text, add column is_branch_manager boolean not null default false, add column nationality text, add column passport_no text, add column official_start time, add column official_end time;
alter table shifts add column start_time time, add column end_time time;
alter table attendance add column check_in_lat double precision, add column check_in_lng double precision, add column inside_geofence boolean, add column method text not null default 'biometric', add column note text, add column created_at timestamptz not null default now(),
  add column check_out_lat double precision, add column check_out_lng double precision, add column check_out_branch_id uuid, add column check_out_inside boolean;
alter table notifications add column audience_perm text;
alter table storage.objects add column created_at timestamptz not null default now();
alter table leave_types add column sort_order integer not null default 0;
create table roster_days(employee_id uuid, day date, kind text, branch_id uuid, start_time time, end_time time, template_id uuid, covers_employee_id uuid, note text, updated_by uuid, updated_at timestamptz);
create view private.roster_live as select * from roster_days;
create table legal_settings(id integer primary key, company_name_ar text, company_name_en text, cr_number text, address text, signatory_name text, signatory_title text, phone text, updated_at timestamptz);
create table legal_forms(id uuid primary key default gen_random_uuid(), form_type text not null, employee_id uuid references employees(id), case_id uuid, title text, fields jsonb not null default '{}', status text not null default 'draft', created_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table punch_failures(id uuid primary key default gen_random_uuid());
create table announcements(id uuid primary key default gen_random_uuid());
CREATE FUNCTION private.distance_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
 RETURNS double precision
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
$function$;
CREATE FUNCTION private.branch_at(p_lat double precision, p_lng double precision, p_prefer uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
  select b.id from branches b
  where b.active and b.latitude is not null and private.distance_m(p_lat, p_lng, b.latitude, b.longitude) <= b.geofence_radius_m
  order by (b.id = p_prefer) desc, private.distance_m(p_lat, p_lng, b.latitude, b.longitude) limit 1
$function$;
CREATE FUNCTION private.roster_at(p_emp uuid, p_at timestamp with time zone)
 RETURNS roster_days
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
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
$function$;
CREATE FUNCTION private.expected_branch(p_emp uuid, p_at timestamp with time zone)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
  select coalesce((select r.branch_id from private.roster_at(p_emp, p_at) r where r.kind = 'work'), (select branch_id from employees where id = p_emp))
$function$;
CREATE FUNCTION private.punch_alert(emp employees, p_title text, p_msg text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
  insert into notifications(audience_perm, title, body, link) values ('manage_attendance', p_title, p_msg, '/attendance');
  insert into notifications(employee_id, title, body, link)
  select m.id, p_title, p_msg, '/attendance' from employees m
  where m.active and m.is_branch_manager and m.branch_id = emp.branch_id and m.id <> emp.id
    and not private.perm_on_branch('manage_attendance', emp.branch_id);
$function$;
CREATE FUNCTION public.check_in(p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision, p_method text DEFAULT 'biometric'::text)
 RETURNS attendance
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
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
CREATE FUNCTION public.check_out(p_lat double precision, p_lng double precision)
 RETURNS attendance
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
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
CREATE FUNCTION public.attendance_days(p_branch uuid, p_from date, p_to date)
 RETURNS TABLE(employee_id uuid, full_name text, job_title text, branch_id uuid, pic text, work_date date, status text, detail text, check_in_at timestamp with time zone, check_out_at timestamp with time zone, late_minutes integer, att_branch_id uuid, outside boolean, notified boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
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
           from employees e where e.active and e.app_role is distinct from 'admin' and (p_branch is null or e.branch_id = p_branch)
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

alter table legal_forms enable row level security; alter table legal_settings enable row level security;
create policy "owners only" on legal_forms for all to authenticated using (private.is_owner()) with check (private.is_owner());
create policy "owners only" on legal_settings for all to authenticated using (private.is_owner()) with check (private.is_owner());
drop policy if exists "read attendance" on attendance;
create policy "read attendance" on attendance for select to authenticated using ((employee_id = private.current_employee_id()) or private.perm_on_branch('view_attendance', branch_id));
create policy "pics read" on storage.objects for select to authenticated using (bucket_id = 'profile-pics' and ((storage.foldername(name))[1] = (private.current_employee_id())::text or private.has_perm('view_employees') or private.is_hr()));
