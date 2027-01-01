-- Rollback of 20270102_shift_tasks_live.sql.
-- ONE STEP (stops everything live, keeps the data, the test copy keeps working):
--   delete from public.shift_task_live;
-- FULL (below): also removes the trigger, the cron and the live functions, and puts back the test-only functions
-- by re-running 20270101_shift_tasks_test.sql afterwards. Live runs/alerts stay in the tables (mode = 'live') unless
-- you also run the last commented line (deletes data: owner's yes first).
delete from public.shift_task_live;
drop trigger if exists trg_shift_tasks on public.attendance;
select cron.unschedule(jobid) from cron.job where jobname = 'shift-tasks-live';
drop function if exists public.shift_tasks_my();
drop function if exists public.shift_tasks_badge();
drop function if exists public.shift_tasks_reason(int);
drop function if exists private.st_on_attendance();
drop function if exists private.st_cron();
drop function if exists private.st_absence_live(uuid);
drop policy if exists "shift_tasks photos add live" on storage.objects;
drop policy if exists "shift_tasks photos read own" on storage.objects;
drop index if exists public.attendance_branch_check_in_idx;
drop index if exists public.attendance_employee_check_in_idx;
-- then: run 20270101_shift_tasks_test.sql again (it replaces the shared functions with the test-only ones)
-- delete from public.shift_task_runs where mode = 'live'; delete from public.shift_task_alerts where mode = 'live';
