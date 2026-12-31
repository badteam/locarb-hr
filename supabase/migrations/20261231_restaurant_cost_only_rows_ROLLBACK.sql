-- Run in this order: hide the rows first, then put the three functions back.
begin;
update menu_items set active = false, low_margin_alerted = false, info = info - 'cost_only' where info->>'cost_only' = 'true';
do $do$
declare f text; d text;
begin
  foreach f in array array['public.bot_lookup','private.chef_recipe_ids','public.mcp_menu'] loop
    d := pg_get_functiondef(f::regproc);
    d := regexp_replace(d, ' and coalesce\((mi|m2|m)\.info->>''cost_only'',''''\) <> ''true''', '', 'g');
    if d ~ 'cost_only' then raise exception 'left in %', f; end if;
    execute d;
  end loop;
end $do$;
commit;
