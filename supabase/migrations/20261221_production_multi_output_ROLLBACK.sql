-- Only safe while no multi-output run exists (select count(*) from prod_run_outputs = 0).
drop function if exists public.post_production_multi(uuid, jsonb, jsonb, uuid, text, boolean);
drop table if exists public.prod_run_outputs;
-- reverse_production: re-apply its body from 20261216_internal_production.sql
