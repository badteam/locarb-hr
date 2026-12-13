-- Rollback of 20261213_bezat_rolling_month: restore the 7 functions from private.bak20261213_*, 6 months, the gift job.
do $$ declare f text; d text; begin
  foreach f in array array['bezat_expire_run','bezat_qty_bonus','bezat_qty_bonus_expire','bezat_ref_friend','bezat_ref_sync','bezat_ref_vac','vacuum_offer_info'] loop
    select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = 'bak20261213_' || f;
    execute replace(d, 'FUNCTION private.bak20261213_' || f || '(', 'FUNCTION private.' || f || '(');
  end loop;
end $$;
update public.bezat_config set expire_months = 6 where id = 1;
select cron.schedule('bezat-qty-bonus-expire', '45 0 * * *', 'select private.bezat_qty_bonus_expire()');
-- expire_grace_from column can stay (unused by the old function).
