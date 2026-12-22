-- undo 20261223_legal_boxes (owners' notes and lawyers' records written after it are lost)
drop view if exists public.legal_case_cards;
create view public.legal_case_cards with (security_invoker = true) as
select c.id, c.title, c.area, c.our_role, c.case_number, c.auto_number, c.court, c.circuit, c.judge, c.opponent, c.opponent_lawyer, c.law_office, c.lawyer_name, c.employee_id, c.status, c.next_hearing, c.claimed_amount, c.likely_amount, c.fees_total, c.summary, c.lessons, c.needs_review, c.created_by, c.created_at, c.updated_at, c.closed_at,
  e.full_name as employee_name,
  (select count(*) from public.legal_files f where f.case_id = c.id) as files_count,
  (select count(*) from public.legal_comments m where m.case_id = c.id) as comments_count,
  (select min(r.due_date) from public.legal_reminders r where r.case_id = c.id and not r.done and r.due_date >= (now() at time zone 'Asia/Kuwait')::date) as next_reminder,
  (select coalesce(sum(p.amount),0) from public.legal_payments p where p.case_id = c.id) as fees_paid,
  (select a.result->'joint'->>'risk' from public.legal_analyses a where a.case_id = c.id order by a.created_at desc limit 1) as risk,
  (select max(a.created_at) from public.legal_analyses a where a.case_id = c.id) as analysed_at
from public.legal_cases c left join public.employees e on e.id = c.employee_id;
revoke all on public.legal_case_cards from anon;
drop function if exists public.legal_owners();
drop table if exists public.legal_owner_notes;
delete from public.legal_payments where case_id is null;
alter table public.legal_payments drop constraint if exists legal_payments_case_or_lawyer;
alter table public.legal_payments alter column case_id set not null;
alter table public.legal_payments drop column if exists lawyer_id;
alter table public.legal_cases drop column if exists lawyer_id;
drop table if exists public.legal_lawyers;
alter table public.legal_cases drop column if exists box;
