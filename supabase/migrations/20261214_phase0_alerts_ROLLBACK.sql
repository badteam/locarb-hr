-- Rollback for 20261214_phase0_alerts.sql
select cron.unschedule('phase0-applicants-digest');
select cron.unschedule('phase0-supply-sales-weekly');
drop function if exists private.applicants_digest();
drop function if exists private.applicants_digest_text();
drop function if exists private.supply_sales_weekly();
drop function if exists private.supply_sales_text();
