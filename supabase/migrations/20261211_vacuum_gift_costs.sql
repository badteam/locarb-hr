-- Vacuum gift items had no recipe lines, so their cost counted as 0 in the sales report.
-- Link them to their inventory items (cost reference = inventory + meal cost page).
-- Old orders pick up the cost automatically: the report falls back to recipe_totals when the stored line cost is null.
-- Mabooj sauce small (4aec6196-...) is made in-house and has no recipe yet: still missing.
-- Rollback: delete from recipe_lines where recipe_id in ('5a0ff451-1fcc-4258-9679-1b6f4c5272de','5d31e522-0be4-438a-93a3-a1b7ad28b5df') and note like 'هدية الفاكيوم%';
insert into recipe_lines(recipe_id, line_no, item_id, unit, qty_gross, note)
select v.recipe_id, 1, v.item_id, 'pc', 1, v.note
from (values
  ('5a0ff451-1fcc-4258-9679-1b6f4c5272de'::uuid, 'df81fb7f-474e-4012-b710-03db9fd93cf3'::uuid, 'هدية الفاكيوم: حبة كندر بايتس من المخزون'),
  ('5d31e522-0be4-438a-93a3-a1b7ad28b5df'::uuid, '4b7a5f2c-266f-4032-97e2-b2cc2bf203b0'::uuid, 'هدية الفاكيوم: عبوة رانش 130 مل من المخزون')
) v(recipe_id, item_id, note)
where not exists (select 1 from recipe_lines rl where rl.recipe_id = v.recipe_id);
