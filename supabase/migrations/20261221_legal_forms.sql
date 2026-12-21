-- 21 Dec 2026 (Badr): legal forms library (owners) + online resignation (every employee).
-- Forms: employment contract, offer letter, termination notice, resignation, accommodation, benefits change, final settlement.
-- The texts live in the app (src/lib/legalForms.js); here we keep the company details and each filled form.
-- Legal minimums in the app follow Kuwait Law 6/2010 (private sector): probation ≤ 100 working days (art. 32),
-- annual leave ≥ 30 days (art. 70), notice ≥ 3 months for monthly-paid (art. 44), ≤ 8 h/day, 48 h/week (art. 64).
-- Every printed form says it is a template to review with the company lawyer before first official use.
-- Needs 20261221_legal_affairs.sql first. NOT APPLIED until Badr says yes. Rollback: 20261221_legal_forms_ROLLBACK.sql

-- company details printed on every form (owners change them, nothing hardcoded)
create table if not exists public.legal_settings (
  id int primary key default 1 check (id = 1),
  company_name_ar text, company_name_en text, cr_number text, address text,
  signatory_name text, signatory_title text, phone text,
  updated_at timestamptz not null default now()
);
insert into public.legal_settings(id, company_name_ar, company_name_en) values (1, 'شركة لوكارب', 'LoCarb') on conflict (id) do nothing;

create table if not exists public.legal_forms (
  id uuid primary key default gen_random_uuid(),
  form_type text not null check (form_type in ('contract','offer','termination','resignation','accommodation','benefits','settlement')),
  employee_id uuid references public.employees(id) on delete set null,
  case_id uuid references public.legal_cases(id) on delete set null,
  title text,
  fields jsonb not null default '{}'::jsonb,
  status text not null default 'draft' check (status in ('draft','final')),
  created_by uuid references public.employees(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists legal_forms_emp on public.legal_forms(employee_id, created_at desc);

do $$ declare t text; begin
  foreach t in array array['legal_settings','legal_forms'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "owners only" on public.%I', t);
    execute format('create policy "owners only" on public.%I for all to authenticated using (private.is_owner()) with check (private.is_owner())', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;
drop trigger if exists legal_forms_touch on public.legal_forms;
create trigger legal_forms_touch before update on public.legal_forms for each row execute function private.legal_touch();

-- resignations: the employee sends their own; owners accept or reject
create table if not exists public.resignations (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  submitted_at timestamptz not null default now(),
  requested_last_day date,
  notice_end date,                 -- submitted date + 3 months (art. 44, monthly-paid): shown as «to confirm with HR»
  reason text check (length(reason) <= 2000),
  signature_path text,
  status text not null default 'pending' check (status in ('pending','accepted','rejected','withdrawn')),
  decided_by uuid references public.employees(id),
  decided_at timestamptz,
  decision_note text,
  agreed_last_day date
);
create index if not exists resignations_emp on public.resignations(employee_id, submitted_at desc);
create unique index if not exists resignations_one_pending on public.resignations(employee_id) where status = 'pending';
alter table public.resignations enable row level security;
drop policy if exists "own or owner read" on public.resignations;
create policy "own or owner read" on public.resignations for select to authenticated
  using (employee_id = private.current_employee_id() or private.is_owner());
revoke all on public.resignations from anon;
-- writes only through the functions below

create or replace function public.submit_resignation(p_reason text, p_last_day date, p_signature_path text)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := private.current_employee_id(); rid uuid; nm text; today date := (now() at time zone 'Asia/Kuwait')::date;
begin
  if me is null then raise exception 'no employee' using errcode = '42501'; end if;
  if exists (select 1 from resignations where employee_id = me and status = 'pending') then
    raise exception 'لك طلب استقالة مفتوح من قبل' using errcode = 'P0001';
  end if;
  if p_last_day is not null and p_last_day < today then raise exception 'آخر يوم لازم يكون بعد اليوم' using errcode = 'P0001'; end if;
  insert into resignations(employee_id, reason, requested_last_day, signature_path, notice_end)
  values (me, nullif(trim(p_reason), ''), p_last_day, p_signature_path, (today + interval '3 months')::date)
  returning id into rid;
  select full_name into nm from employees where id = me;
  insert into notifications(employee_id, title, body, link, kind)
  select e.id, 'طلب استقالة: ' || coalesce(nm, 'موظف'), 'افتح الشؤون القانونية ← الاستقالات', '/legal?tab=resign', null
  from employees e where e.app_role = 'admin' and e.active;
  return rid;
end $$;

create or replace function public.withdraw_resignation(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update resignations set status = 'withdrawn', decided_at = now()
  where id = p_id and employee_id = private.current_employee_id() and status = 'pending';
  if not found then raise exception 'not found' using errcode = 'P0002'; end if;
end $$;

create or replace function public.decide_resignation(p_id uuid, p_accept boolean, p_note text, p_last_day date)
returns void language plpgsql security definer set search_path = public as $$
declare r resignations;
begin
  if not private.is_owner() then raise exception 'owners only' using errcode = '42501'; end if;
  update resignations set status = case when p_accept then 'accepted' else 'rejected' end,
    decided_by = private.current_employee_id(), decided_at = now(), decision_note = nullif(trim(p_note), ''),
    agreed_last_day = case when p_accept then coalesce(p_last_day, requested_last_day, notice_end) end
  where id = p_id and status = 'pending' returning * into r;
  if r.id is null then raise exception 'not found or already decided' using errcode = 'P0002'; end if;
  insert into notifications(employee_id, title, body, link, kind, params)
  values (r.employee_id,
    case when p_accept then 'تم قبول استقالتك' else 'تم رفض طلب الاستقالة' end,
    case when p_accept then 'آخر يوم عمل: ' || to_char(r.agreed_last_day, 'DD/MM/YYYY') else '' end,
    '/resignation', case when p_accept then 'resignation_accepted' else 'resignation_rejected' end,
    jsonb_build_object('text', case when p_accept then to_char(r.agreed_last_day, 'DD/MM/YYYY') else '' end, 'note', nullif(trim(p_note), '')));
end $$;

revoke all on function public.submit_resignation(text, date, text), public.withdraw_resignation(uuid), public.decide_resignation(uuid, boolean, text, date) from public, anon;
grant execute on function public.submit_resignation(text, date, text), public.withdraw_resignation(uuid), public.decide_resignation(uuid, boolean, text, date) to authenticated;

-- ROLLBACK: 20261221_legal_forms_ROLLBACK.sql
