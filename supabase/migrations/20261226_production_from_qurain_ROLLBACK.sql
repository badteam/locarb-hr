-- Rollback of 20261226_production_from_qurain. Re-run these function bodies from the repo (they match what was live on 26 Dec):
--   post_production            <- 20261216_internal_production.sql
--   post_production_multi, reverse_production <- 20261221_production_multi_output.sql
--   submit_branch_request, edit_branch_request <- 20261216_item_branch_access.sql
--   dispatch_branch_request    <- 20261120_qty_unit_guard.sql
--   receive_branch_request     <- 20261220_inventory_integrity.sql
-- reject_branch_request (not in an earlier migration file), as it was live:
create or replace function public.reject_branch_request(p_id uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r branch_requests;
begin
  if not private.has_perm('approve_branch_requests') then raise exception 'not allowed to approve branch requests'; end if;
  select * into r from branch_requests where id = p_id for update;
  if r.status <> 'submitted' then raise exception 'request is not open'; end if;
  update branch_requests set status = 'rejected', dispatched_by = private.current_employee_id(), dispatched_at = now(), decision_note = nullif(trim(p_note),'') where id = p_id;
  insert into notifications(employee_id, title, body, link, for_hr)
  select e.id, 'انرفض طلب التوريد', coalesce(nullif(trim(p_note),''), 'راجع المطبخ المركزي'), '/inventory/orders/' || p_id, false
  from employees e where e.id = r.created_by;
end $$;
drop policy if exists "read requests sent to my unit" on public.branch_requests;
drop function if exists public.set_item_made_at(uuid, uuid);
drop function if exists private.can_send_order(uuid);
drop function if exists private.unit_may_order(uuid);
drop function if exists private.item_source(uuid, uuid);
-- columns kept (harmless): branches.production_unit, inv_items.made_at, prod_runs.raw_branch_id
-- orders already split to Joel / Sweets stay addressed there: send or reject them before rolling back
