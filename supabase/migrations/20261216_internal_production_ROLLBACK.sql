-- ROLLBACK for 20261216_internal_production.sql
-- Only safe while no production run exists (otherwise reverse the runs first, or keep the tables).
update public.roles set permissions = array_remove(permissions, 'production_run');
delete from public.permission_catalog where key = 'production_run';
drop function if exists public.reverse_production(uuid, text);
drop function if exists public.post_production(uuid, uuid, numeric, jsonb, uuid, text, boolean);
drop function if exists public.save_prod_formula(uuid, uuid, numeric, jsonb, text);
drop function if exists private.can_produce_at(uuid);
drop table if exists public.prod_run_lines, public.prod_runs, public.prod_formula_lines, public.prod_formulas;
drop function if exists private.can_see_production();
alter table public.stock_movements drop constraint if exists stock_movements_kind_check;
alter table public.stock_movements add constraint stock_movements_kind_check
  check (kind in ('purchase','transfer_out','transfer_in','waste','count_adjust','opening','manual'));
