-- Undo 20261223_owner_activity.sql. Put the earlier tap-refunds function back first, and set refund_direct off.
-- The list of what staff did is removed with its table; the refunds themselves (private.tap_refunds) are not touched.
drop trigger if exists tap_refund_activity on private.tap_refunds;
drop function if exists private.tap_refund_activity();
drop function if exists public.owner_activity_srv(text, text, text, text, text, numeric, int, text, boolean);
drop function if exists private.owner_activity_add(text, text, text, text, numeric, int, text, text, boolean);
drop table if exists private.owner_activity;
do $fix$
declare d text := pg_get_functiondef('private.tap_refund_alert'::regproc);
begin
  execute replace(d, E'  if tg_op = ''INSERT'' and new.status <> ''pending'' then return new; end if;\n', '');
end $fix$;
