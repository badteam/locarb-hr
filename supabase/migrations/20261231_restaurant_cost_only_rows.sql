-- APPLIED on the HR database 31 Dec 2026 (migration 20261231153827). Badr: «أظهر الهامش».
-- Rows of menu_items with info.cost_only = true show cost and margin in the costs page only:
-- the customer reply lookup, the chef's method list and the staff menu tool skip them, so customers keep the printed menu calories.
-- The 36 rows were switched on in the same run (active = true, info.cost_only = true).
do $do$
declare d text; k int;
begin
  d := pg_get_functiondef('public.bot_lookup'::regproc);
  d := replace(d, 'where mi.active and r.active and coalesce(r.is_test,false) = false and (mnu is null or mi.menu = mnu)',
                  'where mi.active and r.active and coalesce(r.is_test,false) = false and coalesce(mi.info->>''cost_only'','''') <> ''true'' and (mnu is null or mi.menu = mnu)');
  d := replace(d, 'where m2.active and r2.active and (mnu is null or m2.menu = mnu)',
                  'where m2.active and r2.active and coalesce(m2.info->>''cost_only'','''') <> ''true'' and (mnu is null or m2.menu = mnu)');
  k := (length(d) - length(replace(d, 'cost_only', ''))) / 9;
  if k <> 2 then raise exception 'bot_lookup patched % times', k; end if;
  execute d;

  d := pg_get_functiondef('private.chef_recipe_ids'::regproc);
  d := replace(d, 'on m.recipe_id=r.id and m.active', 'on m.recipe_id=r.id and m.active and coalesce(m.info->>''cost_only'','''') <> ''true''');
  k := (length(d) - length(replace(d, 'cost_only', ''))) / 9;
  if k <> 1 then raise exception 'chef_recipe_ids patched % times', k; end if;
  execute d;

  d := pg_get_functiondef('public.mcp_menu'::regproc);
  d := replace(d, E'where mi.active\n', E'where mi.active and coalesce(mi.info->>''cost_only'','''') <> ''true''\n');
  k := (length(d) - length(replace(d, 'cost_only', ''))) / 9;
  if k <> 1 then raise exception 'mcp_menu patched % times', k; end if;
  execute d;
end $do$;
