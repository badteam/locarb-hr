drop trigger if exists t_auto_consume on public.stock_movements;
drop trigger if exists t_guard_client_movement on public.stock_movements;
drop trigger if exists t_flag_big_movement on public.stock_movements;
drop trigger if exists t_block_internal_invoice on public.purchase_invoices;
drop function if exists private.auto_consume_on_receipt();
drop function if exists private.guard_client_movement();
drop function if exists private.flag_big_movement();
drop function if exists private.block_internal_invoice();
drop function if exists public.set_kitchen_meals(date, uuid, int, int, text);
drop function if exists public.kitchen_daily_report(date, date);
drop function if exists public.review_inv_alert(bigint, text);
drop function if exists public.count_due();
-- receive_branch_request: restore the version before 20 Dec (without the "dispatcher can't receive" check) from git history.
-- consumption movements already written stay; they are real stock history.
