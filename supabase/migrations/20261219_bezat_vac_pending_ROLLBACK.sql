-- Undo 20261219_bezat_vac_pending.sql
do $$ begin
  execute replace(pg_get_functiondef('private.bak20261219_bezat_ref_vac(uuid,uuid,boolean)'::regprocedure),
                  'private.bak20261219_bezat_ref_vac(', 'private.bezat_ref_vac(');
  execute replace(pg_get_functiondef('private.bak20261219_vacuum_profile()'::regprocedure),
                  'private.bak20261219_vacuum_profile(', 'public.vacuum_profile(');
end $$;
drop function if exists private.bezat_vac_pending(uuid);
