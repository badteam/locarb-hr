-- Rollback for 20261214_vacuum_forecast_direct_costs.sql:
-- 1) re-run supabase/migrations/20261213_vacuum_forecast_fast.sql (restores the old vacuum_sales_forecast)
-- 2) then:
drop function if exists public.vacuum_set_costs(jsonb);
alter table public.vacuum_config drop column if exists costs;
