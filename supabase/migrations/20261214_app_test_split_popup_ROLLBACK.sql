-- Undo 20261214_app_test_split_popup.sql (only rounds Mansour has not started go back).
begin;
update public.app_test_runs set employee_id = 'a4bc1755-2aa2-4484-b8ea-add0cc0e22bf', updated_at = now()
 where status = 'todo' and sort in (12, 13, 24, 25) and employee_id = 'e0148265-09eb-489f-9630-5c0557060105';
update public.app_test_runs set employee_id = '22dbf921-d6d6-4f0f-8f1a-650d54f519d3', updated_at = now()
 where status = 'todo' and sort in (7, 23) and employee_id = 'e0148265-09eb-489f-9630-5c0557060105';
update public.app_test_runs set employee_id = 'b288148b-d1e5-423d-8db2-23b075334011', updated_at = now()
 where status = 'todo' and sort = 26 and employee_id = 'e0148265-09eb-489f-9630-5c0557060105';
delete from public.notifications where params->>'trial_key' = 'app-test-split-2026-12-14' and read_at is null;
delete from public.app_test_testers t where t.employee_id = 'e0148265-09eb-489f-9630-5c0557060105'
  and not exists (select 1 from public.app_test_runs u where u.employee_id = t.employee_id);
commit;
