-- 1 Jan 2027: «جولات المشرفين», a TEST copy (Badr «جهزها» to the proposal in تدوير-الفروع).
-- Manar and Ahmed Hamed's field visits: each visit is a task at its time, opens only with a live camera photo taken
-- inside the branch (phone GPS checked here against branches.latitude/longitude/geofence_radius_m), closes only when
-- every check is answered and a second photo is taken inside the branch. A visit not started 20 minutes after its
-- time is an alert. Owners see all of it on one screen (/supervisor-rounds).
--
-- TEST ONLY: additive, separate tables (sv_rounds*), nothing touches shift_task_* or attendance, no cron, no trigger.
-- Every RPC refuses mode 'live' and anyone who is not an owner, so Manar and Ahmed do not see it yet.
-- In the test the owner acts for the supervisor; the late alert notifies only the owner who pressed the check.
-- Going live (later, on Badr's yes): let the two supervisors act on their own visits, a cron for the late check,
-- and the alert to the owners.
-- Rollback: 20270102_supervisor_rounds_test_ROLLBACK.sql

create table if not exists public.sv_rounds (
  id uuid primary key default gen_random_uuid(),
  mode text not null default 'test' check (mode in ('test','live')),
  employee_id uuid not null references public.employees(id),   -- the supervisor doing the visit
  visit_date date not null,                                    -- Kuwait date
  due_at timestamptz not null,
  until_at timestamptz,
  branch_id uuid references public.branches(id),
  place_name text,                                             -- demo visit «where you are now»: name + centre below
  center_lat double precision, center_lng double precision, radius_m int,
  title text not null,
  checks jsonb not null default '[]'::jsonb,                   -- ["شيك الثلاجات وحرارتها", ...]
  sort int not null default 0,
  demo boolean not null default false,
  arrived_at timestamptz, arrive_photo text, arrive_lat double precision, arrive_lng double precision,
  arrive_acc int, arrive_dist int, arrive_live boolean,
  answers jsonb not null default '{}'::jsonb,                  -- {"0": {"ok": true, "note": "", "photo": "test/..", "at": ".."}}
  closed_at timestamptz, close_photo text, close_lat double precision, close_lng double precision,
  close_acc int, close_dist int, close_live boolean,
  note text,
  late_alert_at timestamptz,
  created_at timestamptz not null default now(),
  check (branch_id is not null or (center_lat is not null and center_lng is not null and radius_m is not null))
);
create index if not exists sv_rounds_day_idx on public.sv_rounds (mode, visit_date, due_at);

create table if not exists public.sv_round_alerts (
  id bigint generated always as identity primary key,
  mode text not null check (mode in ('test','live')),
  round_id uuid references public.sv_rounds(id) on delete cascade,
  visit_date date not null,
  at timestamptz not null default now(),
  level text not null default 'warn' check (level in ('warn','bad','info')),
  body text not null
);

alter table public.sv_rounds enable row level security;
alter table public.sv_round_alerts enable row level security;
-- no policies: everything goes through the RPCs below

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sv-rounds', 'sv-rounds', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;
drop policy if exists "sv_rounds photos read" on storage.objects;
create policy "sv_rounds photos read" on storage.objects for select to authenticated
  using (bucket_id = 'sv-rounds' and private.is_owner());
drop policy if exists "sv_rounds photos add" on storage.objects;
create policy "sv_rounds photos add" on storage.objects for insert to authenticated
  with check (bucket_id = 'sv-rounds' and (storage.foldername(name))[1] = 'test' and private.is_owner());

-- ---------- helpers ----------
create or replace function private.sv_guard(p_mode text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_mode is distinct from 'test' then raise exception 'sv_rounds: only the test copy is open for now'; end if;
  if not coalesce(private.is_owner(), false) then raise exception 'sv_rounds: not allowed'; end if;
end $$;

-- the photo must be in the bucket and uploaded in the last 10 minutes (server time, not the phone's)
create or replace function private.sv_photo_ok(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_path like 'test/%' and exists (select 1 from storage.objects o where o.bucket_id = 'sv-rounds' and o.name = p_path
                                            and o.created_at > now() - interval '10 minutes')
$$;

-- metres from the visit's place; null when the place has no location
create or replace function private.sv_dist(r public.sv_rounds, p_lat double precision, p_lng double precision) returns int
language sql stable security definer set search_path = public, private as $$
  select round(private.distance_m(p_lat, p_lng, coalesce(r.center_lat, b.latitude), coalesce(r.center_lng, b.longitude)))::int
    from (select 1) one left join branches b on b.id = r.branch_id
   where coalesce(r.center_lat, b.latitude) is not null
$$;

create or replace function private.sv_radius(r public.sv_rounds) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(r.radius_m, (select geofence_radius_m from branches where id = r.branch_id), 300)
$$;

create or replace function private.sv_place(r public.sv_rounds) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(r.place_name, (select name from branches where id = r.branch_id), '—')
$$;

create or replace function private.sv_who(p_emp uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(name_ar, ''), full_name) from employees where id = p_emp
$$;

-- distance when the location is inside the place; a refusal text otherwise (an outside try is logged as an alert,
-- so the callers return the text instead of raising, which would roll the alert back)
create or replace function private.sv_check_place(r public.sv_rounds, p_lat double precision, p_lng double precision, p_acc int, p_what text)
returns json language plpgsql security definer set search_path = public, private as $$
declare d int; rad int;
begin
  if p_lat is null or p_lng is null then return json_build_object('error', 'الموقع ما وصل. شغّل الموقع للمتصفح وجرّب مرة ثانية.'); end if;
  d := private.sv_dist(r, p_lat, p_lng); rad := private.sv_radius(r);
  if d is null then return json_build_object('error', 'هالفرع ما له موقع محفوظ.'); end if;
  if coalesce(p_acc, 9999) > 150 then
    return json_build_object('error', format('الموقع مو دقيق (±%s م). اطلع لمكان مفتوح داخل الفرع وجرّب مرة ثانية.', coalesce(p_acc, 0)));
  end if;
  if d > rad then
    insert into sv_round_alerts (mode, round_id, visit_date, level, body)
    values (r.mode, r.id, r.visit_date, 'bad',
            format('%s حاول %s في %s وهو برا الفرع (يبعد %s م، المسموح %s م).', private.sv_who(r.employee_id), p_what, private.sv_place(r), d, rad));
    return json_build_object('error', format('أنت برا الفرع: تبعد %s متر، والمسموح %s. انحفظت المحاولة.', d, rad));
  end if;
  return json_build_object('dist', d);
end $$;

-- ---------- RPCs ----------
create or replace function public.sv_rounds_state(p_mode text, p_from date, p_to date) returns json
language plpgsql stable security definer set search_path = public, private as $$
begin
  perform private.sv_guard(p_mode);
  return json_build_object(
    'now', now(),
    'rounds', (select coalesce(json_agg(json_build_object(
        'id', r.id, 'employee_id', r.employee_id, 'who', private.sv_who(r.employee_id), 'visit_date', r.visit_date,
        'due_at', r.due_at, 'until_at', r.until_at, 'branch_id', r.branch_id, 'place', private.sv_place(r),
        'radius', private.sv_radius(r), 'title', r.title, 'checks', r.checks, 'demo', r.demo,
        'arrived_at', r.arrived_at, 'arrive_photo', r.arrive_photo, 'arrive_dist', r.arrive_dist, 'arrive_acc', r.arrive_acc,
        'arrive_live', r.arrive_live, 'answers', r.answers,
        'closed_at', r.closed_at, 'close_photo', r.close_photo, 'close_dist', r.close_dist, 'close_acc', r.close_acc,
        'close_live', r.close_live, 'note', r.note, 'late_alert_at', r.late_alert_at
      ) order by r.visit_date, r.due_at, r.sort), '[]'::json)
      from sv_rounds r where r.mode = p_mode and r.visit_date between p_from and p_to),
    'alerts', (select coalesce(json_agg(json_build_object('id', a.id, 'round_id', a.round_id, 'at', a.at, 'level', a.level, 'body', a.body)
                 order by a.at desc, a.id desc), '[]'::json)
      from sv_round_alerts a where a.mode = p_mode and a.visit_date between p_from and p_to)
  );
end $$;

-- arrival: live photo + location inside the branch
create or replace function public.sv_rounds_arrive(p_mode text, p_round uuid, p_lat double precision, p_lng double precision,
                                                   p_acc int, p_photo text, p_live boolean) returns json
language plpgsql security definer set search_path = public, private as $$
declare r sv_rounds; d int; chk json;
begin
  perform private.sv_guard(p_mode);
  select * into r from sv_rounds where id = p_round and mode = p_mode for update;
  if r.id is null then raise exception 'sv_rounds: no such visit'; end if;
  if r.arrived_at is not null then return json_build_object('ok', true); end if;
  if (now() at time zone 'Asia/Kuwait')::date <> r.visit_date then return json_build_object('error', 'هالزيارة مو اليوم.'); end if;
  if not private.sv_photo_ok(p_photo) then return json_build_object('error', 'الصورة ما انرفعت. صوّر مرة ثانية.'); end if;
  chk := private.sv_check_place(r, p_lat, p_lng, p_acc, 'يسجل وصول');
  if chk->>'error' is not null then return chk; end if;
  d := (chk->>'dist')::int;
  update sv_rounds set arrived_at = now(), arrive_photo = p_photo, arrive_lat = p_lat, arrive_lng = p_lng, arrive_acc = p_acc,
         arrive_dist = d, arrive_live = coalesce(p_live, false)
   where id = r.id;
  if r.due_at < now() - interval '20 minutes' then
    insert into sv_round_alerts (mode, round_id, visit_date, level, body)
    values (r.mode, r.id, r.visit_date, 'warn', format('%s وصل %s متأخر %s دقيقة.', private.sv_who(r.employee_id), private.sv_place(r),
            round(extract(epoch from now() - r.due_at) / 60)::int));
  end if;
  if not coalesce(p_live, false) then
    insert into sv_round_alerts (mode, round_id, visit_date, level, body)
    values (r.mode, r.id, r.visit_date, 'warn', format('صورة وصول %s في %s انرفعت من ملف، مو من الكاميرا مباشرة.', private.sv_who(r.employee_id), private.sv_place(r)));
  end if;
  return json_build_object('ok', true, 'dist', d);
end $$;

-- one check: OK, or a problem with a note and a photo
create or replace function public.sv_rounds_answer(p_mode text, p_round uuid, p_ix int, p_ok boolean, p_note text, p_photo text) returns void
language plpgsql security definer set search_path = public, private as $$
declare r sv_rounds;
begin
  perform private.sv_guard(p_mode);
  select * into r from sv_rounds where id = p_round and mode = p_mode for update;
  if r.id is null then raise exception 'sv_rounds: no such visit'; end if;
  if r.arrived_at is null then raise exception 'sv_rounds: arrive first'; end if;
  if r.closed_at is not null then raise exception 'sv_rounds: visit closed'; end if;
  if p_ix is null or p_ix < 0 or p_ix >= jsonb_array_length(r.checks) then raise exception 'sv_rounds: no such check'; end if;
  if p_ok is null then raise exception 'sv_rounds: choose OK or problem'; end if;
  if not p_ok and coalesce(btrim(p_note), '') = '' then raise exception 'sv_rounds: write what the problem is'; end if;
  if not p_ok and not private.sv_photo_ok(p_photo) then raise exception 'sv_rounds: photo of the problem needed'; end if;
  if p_ok and p_photo is not null and not private.sv_photo_ok(p_photo) then raise exception 'sv_rounds: the photo was not uploaded'; end if;
  update sv_rounds set answers = answers || jsonb_build_object(p_ix::text,
           jsonb_build_object('ok', p_ok, 'note', nullif(btrim(coalesce(p_note, '')), ''), 'photo', p_photo, 'at', now()))
   where id = r.id;
end $$;

-- closing: every check answered, second photo inside the branch
create or replace function public.sv_rounds_close(p_mode text, p_round uuid, p_lat double precision, p_lng double precision,
                                                  p_acc int, p_photo text, p_live boolean, p_note text) returns json
language plpgsql security definer set search_path = public, private as $$
declare r sv_rounds; d int; n_bad int; stay int; chk json;
begin
  perform private.sv_guard(p_mode);
  select * into r from sv_rounds where id = p_round and mode = p_mode for update;
  if r.id is null then raise exception 'sv_rounds: no such visit'; end if;
  if r.closed_at is not null then return json_build_object('ok', true); end if;
  if r.arrived_at is null then return json_build_object('error', 'سجّل الوصول أول.'); end if;
  if (select count(*) from jsonb_object_keys(r.answers)) < jsonb_array_length(r.checks) then return json_build_object('error', 'جاوب على كل البنود أول.'); end if;
  if not private.sv_photo_ok(p_photo) then return json_build_object('error', 'الصورة ما انرفعت. صوّر مرة ثانية.'); end if;
  chk := private.sv_check_place(r, p_lat, p_lng, p_acc, 'يقفل الزيارة');
  if chk->>'error' is not null then return chk; end if;
  d := (chk->>'dist')::int;
  update sv_rounds set closed_at = now(), close_photo = p_photo, close_lat = p_lat, close_lng = p_lng, close_acc = p_acc,
         close_dist = d, close_live = coalesce(p_live, false), note = nullif(btrim(coalesce(p_note, '')), '')
   where id = r.id;
  select count(*) into n_bad from jsonb_each(r.answers) e where (e.value->>'ok')::boolean is false;
  stay := round(extract(epoch from now() - r.arrived_at) / 60)::int;
  insert into sv_round_alerts (mode, round_id, visit_date, level, body)
  values (r.mode, r.id, r.visit_date, case when n_bad > 0 then 'bad' else 'info' end,
          format('%s قفل زيارة %s بعد %s دقيقة. %s', private.sv_who(r.employee_id), private.sv_place(r), stay,
                 case when n_bad > 0 then format('فيها %s ملاحظة.', n_bad) else 'كل شي تمام.' end));
  if stay < 10 then
    insert into sv_round_alerts (mode, round_id, visit_date, level, body)
    values (r.mode, r.id, r.visit_date, 'warn', format('زيارة %s في %s قعد فيها %s دقيقة بس.', private.sv_who(r.employee_id), private.sv_place(r), stay));
  end if;
  return json_build_object('ok', true, 'dist', d);
end $$;

-- late check: a visit not started 20 minutes after its time. Test: the alert goes to the owner who pressed it, nobody else.
create or replace function public.sv_rounds_check_late(p_mode text) returns int
language plpgsql security definer set search_path = public, private as $$
declare r sv_rounds; n int := 0; me uuid; mins int;
begin
  perform private.sv_guard(p_mode);
  select id into me from employees where user_id = auth.uid() and active;
  for r in select * from sv_rounds where mode = p_mode and arrived_at is null and late_alert_at is null
             and due_at < now() - interval '20 minutes' and visit_date = (now() at time zone 'Asia/Kuwait')::date for update loop
    mins := round(extract(epoch from now() - r.due_at) / 60)::int;
    update sv_rounds set late_alert_at = now() where id = r.id;
    insert into sv_round_alerts (mode, round_id, visit_date, level, body)
    values (r.mode, r.id, r.visit_date, 'bad', format('%s ما وصل %s لين الحين. موعده %s، متأخر %s دقيقة.', private.sv_who(r.employee_id),
            private.sv_place(r), to_char(r.due_at at time zone 'Asia/Kuwait', 'HH12:MI'), mins));
    if me is not null then
      insert into notifications (employee_id, title, body, link, for_hr, params)
      values (me, 'جولة متأخرة (تجربة)', format('%s ما وصل %s، متأخر %s دقيقة.', private.sv_who(r.employee_id), private.sv_place(r), mins),
              '/supervisor-rounds', false, jsonb_build_object('source', 'sv_rounds', 'round', r.id));
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- test only: a demo visit where the owner stands now, so the whole flow can be tried away from a branch
create or replace function public.sv_rounds_test_here(p_lat double precision, p_lng double precision, p_late boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid; nid uuid;
begin
  perform private.sv_guard('test');
  if p_lat is null or p_lng is null then raise exception 'sv_rounds: location needed'; end if;
  select id into me from employees where user_id = auth.uid() and active;
  insert into sv_rounds (mode, employee_id, visit_date, due_at, until_at, place_name, center_lat, center_lng, radius_m, title, checks, demo)
  values ('test', me, (now() at time zone 'Asia/Kuwait')::date,
          now() - case when p_late then interval '30 minutes' else interval '0' end,
          now() + interval '1 hour', 'مكانك الحين (تجربة)', p_lat, p_lng, 150,
          case when p_late then 'زيارة تجريبية متأخرة' else 'زيارة تجريبية' end,
          '["الثلاجات وحرارتها","التواريخ والستيكرات"]'::jsonb, true)
  returning id into nid;
  return nid;
end $$;

-- test only: start a visit over (clears arrival, answers, closing and its alerts); demo visits are deleted
create or replace function public.sv_rounds_test_reset(p_round uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform private.sv_guard('test');
  delete from sv_round_alerts where round_id = p_round and mode = 'test';
  delete from sv_rounds where id = p_round and mode = 'test' and demo;
  update sv_rounds set arrived_at = null, arrive_photo = null, arrive_lat = null, arrive_lng = null, arrive_acc = null, arrive_dist = null,
         arrive_live = null, answers = '{}'::jsonb, closed_at = null, close_photo = null, close_lat = null, close_lng = null,
         close_acc = null, close_dist = null, close_live = null, note = null, late_alert_at = null
   where id = p_round and mode = 'test';
end $$;

revoke all on function public.sv_rounds_state(text, date, date) from public, anon;
revoke all on function public.sv_rounds_arrive(text, uuid, double precision, double precision, int, text, boolean) from public, anon;
revoke all on function public.sv_rounds_answer(text, uuid, int, boolean, text, text) from public, anon;
revoke all on function public.sv_rounds_close(text, uuid, double precision, double precision, int, text, boolean, text) from public, anon;
revoke all on function public.sv_rounds_check_late(text) from public, anon;
revoke all on function public.sv_rounds_test_here(double precision, double precision, boolean) from public, anon;
revoke all on function public.sv_rounds_test_reset(uuid) from public, anon;
grant execute on function public.sv_rounds_state(text, date, date) to authenticated;
grant execute on function public.sv_rounds_arrive(text, uuid, double precision, double precision, int, text, boolean) to authenticated;
grant execute on function public.sv_rounds_answer(text, uuid, int, boolean, text, text) to authenticated;
grant execute on function public.sv_rounds_close(text, uuid, double precision, double precision, int, text, boolean, text) to authenticated;
grant execute on function public.sv_rounds_check_late(text) to authenticated;
grant execute on function public.sv_rounds_test_here(double precision, double precision, boolean) to authenticated;
grant execute on function public.sv_rounds_test_reset(uuid) to authenticated;
