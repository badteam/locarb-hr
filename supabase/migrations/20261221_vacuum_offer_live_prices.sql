-- 21 Dec 2026 (Badr): the bot quotes vacuum prices exactly as the shop shows them while buying:
-- one-meal price per size, and the per-meal price at the full-quantity deal, read live from the menu and vacuum_config.
-- When the deal changes or ends, the bot's numbers change with it.
create table if not exists private.bak20261221_vacuum_offer_info as
  select pg_get_functiondef('private.vacuum_offer_info()'::regprocedure) as def, now() as saved_at;

do $$
declare d text := pg_get_functiondef('private.vacuum_offer_info()'::regprocedure);
begin
  if position('''prices''' in d) > 0 then return; end if;
  d := replace(d, '''shop_url'', c.site_url)', $r$'prices', (select json_build_object(
        'note_ar', 'أسعار الدجاج (أرخص صنف) كما تطلع بالموقع وقت الشراء. اللحم والسمك أغلى شوي، والسعر النهائي يطلع بالسلة. قول دايمًا سعر الوجبة الوحدة وسعرها عند أكبر كمية مع بعض.',
        'full_deal_meals', case when (c.qty_discount->>'on')::boolean then (c.qty_discount->>'full')::int end,
        'sizes', json_agg(json_build_object('size_g', z.sz, 'one_meal_kd', z.p1,
                  'per_meal_at_full_deal_kd', case when (c.qty_discount->>'on')::boolean then ceil(z.p1 * (1 - (c.qty_discount->>'max_pct')::numeric / 100) * 1000) / 1000 end) order by z.sz))
      from (select (e->>'size_label')::int sz, min((e->>'price')::numeric) p1
              from json_array_elements(public.vacuum_menu()) e
             where e->>'cat' = 'chicken' and e->>'size_label' ~ '^\d+$' and coalesce((e->>'no_deal')::boolean, false) = false
             group by 1) z),
    'shop_url', c.site_url)$r$);
  execute d;
end $$;
