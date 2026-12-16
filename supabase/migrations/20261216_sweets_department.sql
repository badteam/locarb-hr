-- Sweets department (Badr, 16 Dec 2026): a stock place under Shadi that orders raw items from the
-- central kitchen and records production like Jleeb. Its finished items go to the central kitchen,
-- open to every branch. Nobody's HR branch changes (attendance stays as is).
insert into public.branches(name, name_en, is_central_kitchen, active, holds_stock)
select 'قسم الحلويات', 'Sweets Department', false, true, true
where not exists (select 1 from public.branches where name = 'قسم الحلويات');
