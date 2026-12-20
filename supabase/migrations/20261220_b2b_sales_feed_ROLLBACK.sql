-- Rollback of 20261220_b2b_sales_feed.sql (run only on Badr's yes).
select cron.unschedule('b2b-sales-sync') where exists (select 1 from cron.job where jobname = 'b2b-sales-sync');
-- sales_daily rows with source 'b2b' stay (they are the real sales since 17 Dec). To drop them too:
--   delete from public.sales_daily where source = 'b2b';
drop function if exists public.b2b_apply(jsonb, date, date, text[]);
drop function if exists public.b2b_log(boolean, int, text, text[], text);
drop table if exists public.b2b_sales_daily;
drop table if exists private.b2b_sync_log;
drop table if exists private.b2b_branch_map;
delete from private.app_secrets where key in ('b2b_sync_token');
-- set_app_secret / app_settings_status: restore the 19 Dec versions (anthropic_api_key only) from git history.
