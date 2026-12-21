-- ROLLBACK of 20261221_vacuum_support_refund_fields.sql: vs_row exactly as it was before (no charge_id / can_refund).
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
  'can', private.vs_can(o)) $function$;
