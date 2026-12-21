-- 21 Dec 2026 (Badr): «الشؤون القانونية» — the owners' legal affairs section inside HR.
-- Owners only (private.is_owner() = active employee with app_role 'admin'). No permission key on purpose:
-- nobody can be granted it by mistake from the roles page. Case files and lawyer chats live ONLY here
-- (private bucket «legal»), never in git (this repo is public).
-- NOT APPLIED until Badr says yes in his own message. Rollback: 20261221_legal_affairs_ROLLBACK.sql

-- 1) cases
create table if not exists public.legal_cases (
  id uuid primary key default gen_random_uuid(),
  title text not null,                       -- short Arabic title, e.g. «قضية عمالية — مطالبة نهاية خدمة»
  area text not null default 'other' check (area in ('commercial','labour','health','other')),  -- which expert leads
  our_role text check (our_role in ('plaintiff','defendant','other')),
  case_number text,                          -- رقم الدعوى as printed
  auto_number text,                          -- الرقم الآلي (for the MOJ lookup later)
  court text, circuit text, judge text,
  opponent text, opponent_lawyer text,
  law_office text, lawyer_name text,         -- our side
  employee_id uuid references public.employees(id) on delete set null,   -- labour case → the employee's HR file
  status text not null default 'filed' check (status in ('pre','filed','hearing','expert','judgment','appeal','execution','closed')),
  next_hearing date,
  claimed_amount numeric(14,3),              -- KD, what the other side asks (or we ask)
  likely_amount numeric(14,3),               -- KD, owners' / council's estimate (marked as estimate in the UI)
  fees_total numeric(14,3) default 0,        -- lawyer fees agreed for this case
  summary text,                              -- short AI summary, owners can edit
  lessons text,                              -- after closing: what to change in HR so it does not repeat
  needs_review boolean not null default false,  -- opened by the AI from an upload: owners confirm the details
  created_by uuid references public.employees(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz
);

-- 2) files: court papers, pleadings, judgments, notices, lawyer chats (text or screenshots), invoices
create table if not exists public.legal_files (
  id uuid primary key default gen_random_uuid(),
  case_id uuid references public.legal_cases(id) on delete set null,  -- null = not sorted yet
  batch_id uuid,                              -- files uploaded together
  path text,                                  -- in bucket «legal»; null for pasted chat text
  file_name text, mime text, size_bytes int,
  kind text check (kind in ('pleading','judgment','hearing','notice','expert','chat','contract','invoice','evidence','other')),
  doc_date date,
  pasted_text text,                           -- chat pasted as text
  ai_status text not null default 'new' check (ai_status in ('new','reading','done','failed','no_key')),
  ai_error text,
  ai_data jsonb,                              -- what the reader found (case no., court, judge, dates, amounts, summary)
  extracted_text text,
  uploaded_by uuid references public.employees(id),
  created_at timestamptz not null default now()
);
create index if not exists legal_files_case on public.legal_files(case_id, created_at desc);

-- 3) timeline: filing, hearings, postponements, expert, judgment, appeal, execution, lawyer updates, payments
create table if not exists public.legal_events (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.legal_cases(id) on delete cascade,
  event_date date,
  kind text not null default 'update' check (kind in ('filing','hearing','postponement','expert','judgment','appeal','execution','update','payment','other')),
  title text not null,
  details text,
  source_file_id uuid references public.legal_files(id) on delete set null,
  from_ai boolean not null default false,
  confirmed boolean not null default false,   -- dates read by the AI stay «to confirm» until an owner ticks them
  created_by uuid references public.employees(id),
  created_at timestamptz not null default now()
);
create index if not exists legal_events_case on public.legal_events(case_id, event_date);

-- 4) reminders (owners' own + proposed by the AI from a hearing / judgment date)
create table if not exists public.legal_reminders (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.legal_cases(id) on delete cascade,
  due_date date not null,
  remind_days_before int not null default 2,
  title text not null,
  source_file_id uuid references public.legal_files(id) on delete set null,
  from_ai boolean not null default false,
  confirmed boolean not null default false,
  done boolean not null default false,
  notified_at timestamptz,
  created_by uuid references public.employees(id),
  created_at timestamptz not null default now()
);
create index if not exists legal_reminders_due on public.legal_reminders(due_date) where not done;

-- 5) owners' comments on a case or on one file
create table if not exists public.legal_comments (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.legal_cases(id) on delete cascade,
  file_id uuid references public.legal_files(id) on delete cascade,
  body text not null check (length(body) between 1 and 4000),
  author uuid not null references public.employees(id),
  created_at timestamptz not null default now()
);

-- 6) the experts' council analyses (kept as history, newest first)
create table if not exists public.legal_analyses (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.legal_cases(id) on delete cascade,
  result jsonb not null,                     -- {commercial:{…}, labour:{…}, health_other:{…}, joint:{…}}
  model text,
  files_used int,
  asked_by uuid references public.employees(id),
  created_at timestamptz not null default now()
);

-- 7) lawyer fees / invoices per case
create table if not exists public.legal_payments (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.legal_cases(id) on delete cascade,
  paid_on date, amount numeric(14,3) not null, note text,
  source_file_id uuid references public.legal_files(id) on delete set null,
  created_by uuid references public.employees(id),
  created_at timestamptz not null default now()
);

-- RLS: owners only, on every table
do $$ declare t text; begin
  foreach t in array array['legal_cases','legal_files','legal_events','legal_reminders','legal_comments','legal_analyses','legal_payments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "owners only" on public.%I', t);
    execute format('create policy "owners only" on public.%I for all to authenticated using (private.is_owner()) with check (private.is_owner())', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;
-- a comment keeps its author: you write your own, you cannot write in another owner's name
drop policy if exists "owners only" on public.legal_comments;
create policy "owners read" on public.legal_comments for select to authenticated using (private.is_owner());
create policy "owners write own" on public.legal_comments for insert to authenticated with check (private.is_owner() and author = private.current_employee_id());
create policy "owners delete own" on public.legal_comments for delete to authenticated using (private.is_owner() and author = private.current_employee_id());

create or replace function private.legal_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists legal_cases_touch on public.legal_cases;
create trigger legal_cases_touch before update on public.legal_cases for each row execute function private.legal_touch();

-- 8) private bucket «legal»: owners only, files under <batch or case>/<uuid>.<ext>; 25 MB a file
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('legal', 'legal', false, 26214400, array['application/pdf','image/jpeg','image/png','image/webp','image/heic','text/plain'])
on conflict (id) do nothing;
drop policy if exists "legal owners read" on storage.objects;
drop policy if exists "legal owners write" on storage.objects;
drop policy if exists "legal owners delete" on storage.objects;
create policy "legal owners read" on storage.objects for select to authenticated using (bucket_id = 'legal' and private.is_owner());
create policy "legal owners write" on storage.objects for insert to authenticated with check (bucket_id = 'legal' and private.is_owner());
create policy "legal owners delete" on storage.objects for delete to authenticated using (bucket_id = 'legal' and private.is_owner());

-- 9) one row per case for the list page (cards + totals)
create or replace view public.legal_case_cards with (security_invoker = true) as
select c.*,
  e.full_name as employee_name,
  (select count(*) from public.legal_files f where f.case_id = c.id) as files_count,
  (select count(*) from public.legal_comments m where m.case_id = c.id) as comments_count,
  (select min(r.due_date) from public.legal_reminders r where r.case_id = c.id and not r.done and r.due_date >= (now() at time zone 'Asia/Kuwait')::date) as next_reminder,
  (select coalesce(sum(p.amount),0) from public.legal_payments p where p.case_id = c.id) as fees_paid,
  (select a.result->'joint'->>'risk' from public.legal_analyses a where a.case_id = c.id order by a.created_at desc limit 1) as risk,
  (select max(a.created_at) from public.legal_analyses a where a.case_id = c.id) as analysed_at
from public.legal_cases c left join public.employees e on e.id = c.employee_id;
revoke all on public.legal_case_cards from anon;


-- 9b) small helpers the page and the legal-ai function call (private.* is not reachable from the API)
create or replace function public.legal_am_owner() returns boolean language sql stable security definer set search_path = public as $$ select private.is_owner() $$;
create or replace function public.legal_my_employee_id() returns uuid language sql stable security definer set search_path = public as $$ select private.current_employee_id() $$;
revoke all on function public.legal_am_owner(), public.legal_my_employee_id() from public, anon;
grant execute on function public.legal_am_owner(), public.legal_my_employee_id() to authenticated;

-- 10) labour case → the employee's HR file in one call (owners only): job, dates, salary, warnings, leaves, attendance
create or replace function public.legal_employee_file(p_employee uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not private.is_owner() then raise exception 'owners only' using errcode = '42501'; end if;
  select jsonb_build_object(
    'employee', (select jsonb_build_object('name', full_name, 'job', job_title, 'hire_date', hire_date, 'active', active, 'nationality', nationality,
                  'branch', (select name from branches b where b.id = e.branch_id)) from employees e where e.id = p_employee),
    'last_payslips', (select coalesce(jsonb_agg(x order by x->>'period' desc), '[]') from (
        select jsonb_build_object('period', period, 'basic', basic_salary, 'allowances', allowances_total, 'net', net_salary, 'status', status) x
        from payslips where employee_id = p_employee order by period desc limit 6) s),
    'warnings', (select coalesce(jsonb_agg(jsonb_build_object('date', issued_at::date, 'type', notice_type, 'title', title, 'deduction', deduction_amount, 'status', status, 'employee_reply', employee_comment) order by issued_at desc), '[]')
        from disciplinary_notices where employee_id = p_employee),
    'leaves', (select coalesce(jsonb_agg(jsonb_build_object('from', start_date, 'to', end_date, 'days', days, 'status', status) order by start_date desc), '[]')
        from (select * from leave_requests where employee_id = p_employee order by start_date desc limit 20) l),
    'attendance_90d', (select jsonb_build_object('days_with_punch', count(distinct a.work_date), 'late_minutes', coalesce(sum(a.late_minutes),0)) from attendance a where a.employee_id = p_employee and a.work_date >= current_date - 90)
  ) into r;
  return r;
end $$;
revoke all on function public.legal_employee_file(uuid) from public, anon;
grant execute on function public.legal_employee_file(uuid) to authenticated;

-- 11) reminders → owners' notifications (in-app + phone), every morning 07:00 Kuwait = 04:00 UTC.
-- The title says only «تذكير قانوني» + the owner's own reminder title: no case details on a lock screen.
create or replace function private.legal_reminders_run() returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; r record;
begin
  for r in
    select rm.* from legal_reminders rm
    where not rm.done and rm.notified_at is null
      and rm.due_date - rm.remind_days_before <= (now() at time zone 'Asia/Kuwait')::date
  loop
    insert into notifications(employee_id, title, body, link, kind)
    select e.id, 'تذكير قانوني: ' || left(r.title, 80),
           case when r.confirmed then 'الموعد ' || to_char(r.due_date, 'DD/MM/YYYY')
                else 'الموعد ' || to_char(r.due_date, 'DD/MM/YYYY') || ' (قرأه الذكاء من ورقة، أكّده مع المحامي)' end,
           '/legal/' || r.case_id, 'legal_reminder'
    from employees e where e.app_role = 'admin' and e.active;
    update legal_reminders set notified_at = now() where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;
select cron.unschedule('legal-reminders') where exists (select 1 from cron.job where jobname = 'legal-reminders');
select cron.schedule('legal-reminders', '0 4 * * *', 'select private.legal_reminders_run()');

-- ROLLBACK: see 20261221_legal_affairs_ROLLBACK.sql (drops the legal tables, bucket policies, view, functions and the cron job;
-- the bucket itself can only be removed after its files are deleted — needs Badr's yes).
