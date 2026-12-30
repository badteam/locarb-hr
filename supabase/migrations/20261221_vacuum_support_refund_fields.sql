-- Vacuum customer-service screen: refund request button (Badr, 20 Dec 2026: every system that takes
-- payment gets a full/partial refund request; every request lands in /my/refunds/ as pending until an owner approves).
-- Adds two read-only fields to the order JSON the screen already gets. No money moves here: the screen sends the
-- request to the existing tap-refunds function (action "request"), which only inserts a pending row.
--   charge_id  : the Tap charge, only when the order was paid online (not cash / KNET at the door)
--   can_refund : the signed-in person is an owner or has the 'refunds' permission (same check tap-refunds makes)
--   refund_direct : that person's request is paid back at once by tap-refunds (staff with 'refunds' while
--                   private.app_secrets 'refund_direct' = 'on', Badr 23 Dec; owners get an alert). Owners' own requests always wait.
CREATE OR REPLACE FUNCTION private.vs_row(o vacuum_orders)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select jsonb_build_object(
  'no', o.no, 'created_at', o.created_at, 'customer_name', o.customer_name, 'phone', o.phone, 'status', o.status, 'status_at', o.status_at,
  'delivery_type', o.delivery_type, 'deliver_at', o.deliver_at, 'slot_minutes', o.slot_minutes,
  'fulfil', coalesce(o.fulfil, 'delivery'), 'pickup_branch', o.pickup_branch, 'pickup_branch_id', o.pickup_branch_id,
  'pay', o.pay, 'pay_method', o.pay_method, 'pay_status', o.pay_status, 'paid_method', o.paid_method, 'paid_at', o.paid_at,
  'refund_needed', coalesce(o.pay_note, '') like 'refund_needed%',
  'meals_count', o.meals_count, 'subtotal', o.subtotal, 'discount', o.discount, 'delivery_fee', o.delivery_fee, 'total', o.total,
  'governorate', o.governorate, 'area', o.area, 'block', o.block, 'street', o.street, 'house', o.house, 'notes', o.notes, 'lat', o.lat, 'lng', o.lng,
  'items', private.vs_items(o.items),
  'receipt', case when o.pay_token is not null then 'https://locarbkw.com/vacuum/?paid=' || o.no || '&t=' || o.pay_token end,
  'charge_id', case when o.pay_status = 'paid' and o.paid_method is null and o.tap_charge_id like 'chg\_%' then o.tap_charge_id end,
  'can_refund', exists (select 1 from employees e left join roles r on r.id = e.role_id
                        where e.user_id = auth.uid() and e.active and (e.app_role = 'admin' or 'refunds' = any(coalesce(r.permissions, '{}')))),
  'refund_direct', exists (select 1 from employees e join roles r on r.id = e.role_id
                        where e.user_id = auth.uid() and e.active and e.app_role is distinct from 'admin' and 'refunds' = any(coalesce(r.permissions, '{}')))
                   and exists (select 1 from private.app_secrets s where s.key = 'refund_direct' and s.value = 'on'),
  'can', private.vs_can(o)) $function$;
