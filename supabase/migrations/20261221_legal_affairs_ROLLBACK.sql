-- Undo 20261221_legal_affairs.sql. Deletes every case, file record, comment and reminder: needs Badr's yes before running.
select cron.unschedule('legal-reminders') where exists (select 1 from cron.job where jobname = 'legal-reminders');
drop function if exists private.legal_reminders_run();
drop function if exists public.legal_employee_file(uuid);
drop function if exists public.legal_am_owner();
drop function if exists public.legal_my_employee_id();
drop view if exists public.legal_case_cards;
drop policy if exists "legal owners read" on storage.objects;
drop policy if exists "legal owners write" on storage.objects;
drop policy if exists "legal owners delete" on storage.objects;
drop table if exists public.legal_payments, public.legal_analyses, public.legal_comments, public.legal_reminders, public.legal_events, public.legal_files, public.legal_cases;
drop function if exists private.legal_touch();
-- the «legal» bucket stays until its files are removed from the Supabase dashboard (Storage → legal), then: delete from storage.buckets where id = 'legal';
