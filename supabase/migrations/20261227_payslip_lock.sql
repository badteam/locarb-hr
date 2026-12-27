-- 27 Dec 2026 — an approved payslip cannot be changed any more (Badr: «اقفله»).
-- The screen never did, but anyone with manage_payroll could still edit an approved payslip with a direct call.
-- Approving goes only through approve_payslips (it keeps the month's record and tells the employee), so a direct draft -> approved is closed too.
-- Drafts work as before. No row is touched.
alter policy "payroll edit payslips" on public.payslips
  using (private.has_perm('manage_payroll') and status = 'draft')
  with check (private.has_perm('manage_payroll') and status = 'draft');

-- a raise, deduction or advance instalment of an approved month could be moved to another month or person: the old month is checked as well
create or replace function private.guard_adjustment_locked() returns trigger
 language plpgsql set search_path to 'public' as $function$
begin
  if (tg_op <> 'INSERT' and exists (select 1 from payslips where employee_id = old.employee_id and period = old.period and status = 'approved'))
     or (tg_op <> 'DELETE' and exists (select 1 from payslips where employee_id = new.employee_id and period = new.period and status = 'approved')) then
    raise exception 'payslip already approved for this month';
  end if;
  return coalesce(new, old);
end $function$;

-- ROLLBACK:
-- alter policy "payroll edit payslips" on public.payslips using (private.has_perm('manage_payroll')) with check (private.has_perm('manage_payroll'));
-- create or replace function private.guard_adjustment_locked() returns trigger language plpgsql set search_path to 'public' as $function$
-- declare emp uuid := coalesce(new.employee_id, old.employee_id); per date := coalesce(new.period, old.period);
-- begin
--   if exists (select 1 from payslips where employee_id = emp and period = per and status = 'approved') then
--     raise exception 'payslip already approved for this month';
--   end if;
--   return coalesce(new, old);
-- end $function$;
