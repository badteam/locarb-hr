-- ROLLBACK for 20261216_item_branch_access.sql
-- 1) re-apply submit_branch_request and edit_branch_request from 20261122_branch_order_rules.sql
-- 2) then:
drop function if exists public.set_item_branch_access(uuid, uuid[]);
drop function if exists private.branch_can_order_item(uuid, uuid);
drop function if exists private.item_allowed_for(uuid, uuid);
drop table if exists public.inv_item_branch_access;
