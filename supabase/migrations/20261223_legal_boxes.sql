-- «الشؤون القانونية» round 3 (Badr, 23 Dec): case boxes, the lawyers' record with contract and payments, a notes box per owner,
-- and owners may delete a paper (through the app, so the stored file goes too). Owners only, like the rest of the section.

-- 1) boxes: البلدية / الشؤون / عمالي / جنح عادية / جنح تجارية / مرور (+ «غير مصنفة» for what fits none; closed cases show apart)
alter table public.legal_cases add column if not exists box text not null default 'other'
  check (box in ('municipality','manpower','labour','misdemeanor','commercial_misdemeanor','traffic','other'));
update public.legal_cases set box = case
    when coalesce(circuit,'') || ' ' || coalesce(case_number,'') || ' ' || coalesce(court,'') || ' ' || coalesce(title,'') ~ 'بلدي' then 'municipality'
    when coalesce(circuit,'') || ' ' || coalesce(case_number,'') ~ 'جنح\s*تجاري' then 'commercial_misdemeanor'
    when coalesce(circuit,'') || ' ' || coalesce(case_number,'') ~ 'مرور' then 'traffic'
    when coalesce(circuit,'') || ' ' || coalesce(case_number,'') ~ 'جنح' then 'misdemeanor'
    when area = 'labour' then 'labour'
    else 'other' end
  where box = 'other';

-- 2) lawyers: who they are, their contract, and every payment to them (a payment may also name a case)
create table if not exists public.legal_lawyers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 200),
  office text, phone text, address text,
  contract_start date, contract_end date, contract_amount numeric(14,3), notes text,
  created_by uuid references public.employees(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.legal_cases add column if not exists lawyer_id uuid references public.legal_lawyers(id) on delete set null;
alter table public.legal_payments add column if not exists lawyer_id uuid references public.legal_lawyers(id) on delete set null;
alter table public.legal_payments alter column case_id drop not null;
alter table public.legal_payments drop constraint if exists legal_payments_case_or_lawyer;
alter table public.legal_payments add constraint legal_payments_case_or_lawyer check (case_id is not null or lawyer_id is not null);

-- 3) one notes box per owner per case. Badr 23 Dec: «الكل يشوفها بس محد يقدر يغير شي فيها» — every owner reads all,
--    each writes, edits and deletes only their own (enforced here, not just in the page)
create table if not exists public.legal_owner_notes (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.legal_cases(id) on delete cascade,
  owner_id uuid not null references public.employees(id),
  body text not null default '' check (length(body) <= 8000),
  updated_at timestamptz not null default now(),
  unique (case_id, owner_id)
);

do $$ declare t text; begin
  foreach t in array array['legal_lawyers'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "owners only" on public.%I', t);
    execute format('create policy "owners only" on public.%I for all to authenticated using (private.is_owner()) with check (private.is_owner())', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;
alter table public.legal_owner_notes enable row level security;
revoke all on public.legal_owner_notes from anon;
drop policy if exists "notes read" on public.legal_owner_notes;
drop policy if exists "notes write own" on public.legal_owner_notes;
drop policy if exists "notes update own" on public.legal_owner_notes;
drop policy if exists "notes delete own" on public.legal_owner_notes;
create policy "notes read" on public.legal_owner_notes for select to authenticated using (private.is_owner());
create policy "notes write own" on public.legal_owner_notes for insert to authenticated with check (private.is_owner() and owner_id = private.current_employee_id());
create policy "notes update own" on public.legal_owner_notes for update to authenticated using (private.is_owner() and owner_id = private.current_employee_id()) with check (private.is_owner() and owner_id = private.current_employee_id());
create policy "notes delete own" on public.legal_owner_notes for delete to authenticated using (private.is_owner() and owner_id = private.current_employee_id());

drop trigger if exists legal_lawyers_touch on public.legal_lawyers;
create trigger legal_lawyers_touch before update on public.legal_lawyers for each row execute function private.legal_touch();
drop trigger if exists legal_owner_notes_touch on public.legal_owner_notes;
create trigger legal_owner_notes_touch before update on public.legal_owner_notes for each row execute function private.legal_touch();

-- the three owners by name, for the notes boxes (owners only)
create or replace function public.legal_owners() returns table (id uuid, full_name text)
language sql stable security definer set search_path = public as $$
  select e.id, e.full_name from public.employees e
  where private.is_owner() and e.app_role = 'admin' and e.active order by e.full_name $$;
revoke all on function public.legal_owners() from public, anon;
grant execute on function public.legal_owners() to authenticated;

-- 4) the card view again, so it carries box + lawyer (a view keeps the columns it was made with)
drop view if exists public.legal_case_cards;
create view public.legal_case_cards with (security_invoker = true) as
select c.*,
  e.full_name as employee_name,
  l.name as lawyer_record_name,
  (select count(*) from public.legal_files f where f.case_id = c.id) as files_count,
  (select count(*) from public.legal_comments m where m.case_id = c.id) as comments_count,
  (select min(r.due_date) from public.legal_reminders r where r.case_id = c.id and not r.done and r.due_date >= (now() at time zone 'Asia/Kuwait')::date) as next_reminder,
  (select coalesce(sum(p.amount),0) from public.legal_payments p where p.case_id = c.id) as fees_paid,
  (select a.result->'joint'->>'risk' from public.legal_analyses a where a.case_id = c.id order by a.created_at desc limit 1) as risk,
  (select max(a.created_at) from public.legal_analyses a where a.case_id = c.id) as analysed_at
from public.legal_cases c
left join public.employees e on e.id = c.employee_id
left join public.legal_lawyers l on l.id = c.lawyer_id;
revoke all on public.legal_case_cards from anon;
