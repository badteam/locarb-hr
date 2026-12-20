-- Badr, 2026-12-16 («اقفل الأربعة»): raw proteins Jleeb marinates are for Jleeb and Qurain only.
-- Other branches stop seeing / ordering them; the kitchen can still send them anywhere.
insert into public.inv_item_branch_access(item_id, branch_id)
select i, b from unnest(array[
  '3f9b40fa-5cc9-4844-be2c-b1d5a1800e12',  -- صدر دجاج طرية مجمد (IQF)
  '221a338f-5ee8-415f-807e-3ef00cb300cf',  -- تندرلوين مجمد بدون عظم 3/4 رطل برازيلي
  '7e292f48-8303-490d-ac2d-d1921e4f430c',  -- فتايل بقر برازيلي تندرلوين 5 انش
  'a85c5689-9ab3-4256-a570-bfcacfdfd52d'   -- 000010 BEEF STRIPLION 1x1KG
]::uuid[]) i
cross join unnest(array[
  '3c8b88ac-af1b-45ef-8e2c-31ad00cd1366',  -- جويل
  'd1771227-75b4-4b68-9f0f-9b57ab14015f'   -- القرين
]::uuid[]) b
on conflict do nothing;
-- they were hidden from every branch; now open, but only for the two above
update public.inv_items set branch_order = 'open'
 where id in ('3f9b40fa-5cc9-4844-be2c-b1d5a1800e12','221a338f-5ee8-415f-807e-3ef00cb300cf','7e292f48-8303-490d-ac2d-d1921e4f430c','a85c5689-9ab3-4256-a570-bfcacfdfd52d')
   and branch_order = 'hidden';
