-- Badr asked 2026-12-08 (before anyone was invited): take Mansour out of the pilot test team.
-- His not-started tasks are dealt to the other testers so all 30 subscription types stay covered, then his tester row is removed.
with gone as (
  select t.employee_id from public.app_test_testers t join public.employees e on e.id = t.employee_id
  where e.full_name = 'Mansour Muhammad Al-As'
), rest as (
  select employee_id, row_number() over (order by sort) - 1 as rn, count(*) over () as n
  from public.app_test_testers where employee_id not in (select employee_id from gone)
), mine as (
  select u.id, row_number() over (order by u.sort) - 1 as i
  from public.app_test_runs u where u.employee_id in (select employee_id from gone) and u.status = 'todo'
)
update public.app_test_runs u set employee_id = r.employee_id
from mine m join rest r on r.rn = m.i % r.n
where u.id = m.id;

delete from public.app_test_testers t using public.employees e
where e.id = t.employee_id and e.full_name = 'Mansour Muhammad Al-As'
  and not exists (select 1 from public.app_test_runs u where u.employee_id = t.employee_id);
