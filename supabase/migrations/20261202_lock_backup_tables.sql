-- Lock old backup / temp copies in the private schema (Badr approved 2026-12-02: lock only, nothing deleted).
-- They were not reachable from the website anyway (no grants to anon/authenticated, private schema not exposed);
-- this turns on row level security with no policies so they stay closed even if a grant is added by mistake.
-- The service role and the table owner (used by the server functions) are not affected.
do $$
declare r record;
begin
  for r in select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where c.relkind = 'r' and not c.relrowsecurity and n.nspname = 'private'
             and (c.relname ~ '(bak|backup|before|snap|tmp_|_tmp|imp_|over400|fix_candidates|demo_rows)'
                  or c.relname in ('imp_rec','imp_line','imp_items','imp_ph','photo_import','dish_snap','dish_snap2','app_lines_20261119','app_ing_names'))
  loop
    execute format('alter table %I.%I enable row level security', r.nspname, r.relname);
  end loop;
end $$;
