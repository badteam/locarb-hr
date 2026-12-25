-- NOT APPLIED (25 Dec 2026): waits for Badr's yes.
-- 1) English name per unit, for the sticker and for staff who use the app in English / Hindi / Nepali.
-- 2) equipment_card(code): what the scan page needs, for an employee helping in another branch.
--    They may already report on any branch (public.equipment_report); they just could not open the page.
--    No prices, serials, technician phone, notes or photos are returned.
alter table public.equipment add column if not exists name_en text,
  add column if not exists sticker_name text,                       -- short Arabic name, printed on the sticker
  add column if not exists sticker_note text,                       -- short place in English, printed on the sticker
  add column if not exists has_sticker boolean not null default true; -- false: chairs, lamps… nothing to scan

update public.equipment e set name_en = coalesce(e.name_en, v.n), sticker_name = coalesce(e.sticker_name, v.a), sticker_note = coalesce(e.sticker_note, v.p) from (values
 ('ARD-CG-01', 'Gas char grill', 'شواية غاز', 'Right of flat grill'),
 ('ARD-CH-01', 'Sliding-door display chiller', 'ثلاجة عرض بابين سحب', 'Right of oven'),
 ('ARD-CH-02', 'Under-counter chiller, 2 doors', 'تشيلر تحت الكاونتر بابين', 'Left of microwave'),
 ('ARD-CH-03', 'Drawer chiller', 'تشيلر أدراج', 'Under cooking range'),
 ('ARD-FR-01', 'Drinks display fridge', 'ثلاجة عرض مشروبات', 'Dining area'),
 ('ARD-FR-02', 'Upright fridge, 1 door', 'ثلاجة باب واحد', 'Left side'),
 ('ARD-FZ-01', 'Freezer, 2 doors', 'فريزر بابين', 'Right of chiller'),
 ('ARD-GR-01', 'Electric griddle', 'قريدل كهرباء', 'Left of gas cooker'),
 ('ARD-MW-01', 'Microwave', 'مايكرويف', 'In front of grill'),
 ('ARD-OT-01', 'Ice machine', 'مكينة ثلج', 'Under counter chiller'),
 ('ARD-OT-02', 'Pasta cooker', 'مكينة سلق معكرونة', 'Left of grill'),
 ('ARD-OT-03', 'Sink', 'مغسلة', 'In front of freezer'),
 ('ARD-OT-04', 'Kitchen hood', 'هود المطبخ', 'Above cooking range'),
 ('ARD-OT-06', 'Cashier (POS)', 'كاشير', 'Cashier counter'),
 ('ARD-OT-07', 'Air conditioner', 'مكيف', 'Dining area, left wall'),
 ('ARD-OV-01', 'Convection oven', 'فرن كونفكشن', 'Right of char grill'),
 ('JAB-CH-01', 'Under-counter chiller, 3 doors', 'تشيلر كاونتر ٣ أبواب', 'Back kitchen'),
 ('JAB-CH-02', 'Salad chiller', 'تشيلر سلطات', 'Inside kitchen'),
 ('JAB-FR-01', 'Front display chiller', 'ثلاجة الكاشير', 'Cashier'),
 ('JAB-FZ-01', 'Freezer, 1 door', 'فريزر باب واحد', 'Back kitchen'),
 ('JAB-GR-01', 'Flat grill', 'قريدل مسطح', 'Inside kitchen'),
 ('JAB-GR-02', 'Gas char grill', 'شواية غاز', 'Inside kitchen'),
 ('JAB-GR-03', 'Gas range, 6 burners', 'طباخ غاز ٦ عيون', 'Inside kitchen'),
 ('JAB-MW-01', 'Microwave', 'مايكرويف', 'Right of door'),
 ('JAB-OT-01', 'Cashier (POS)', 'كاشير', 'Cashier'),
 ('JAB-OT-02', 'Blender', 'خلاط', 'Inside kitchen'),
 ('JAB-OT-03', 'Pasta cooker', 'مكينة سلق معكرونة', 'Inside kitchen'),
 ('JAB-OT-04', 'Cup sealer', 'مكينة تغليف أكواب', 'Inside kitchen'),
 ('JAB-OT-05', 'Ice machine', 'مكينة ثلج', 'Inside kitchen'),
 ('JAB-OV-01', 'Convection oven', 'فرن كونفكشن', 'Back kitchen'),
 ('JAH-CH-01', 'Sliding-door counter chiller', 'تشيلر كاونتر أبواب سحب', 'Under counter'),
 ('JAH-CH-02', 'Drawer chiller', 'تشيلر أدراج', 'Under grill'),
 ('JAH-CH-03', 'Display chiller', 'تشيلر عرض', null),
 ('JAH-CH-04', 'Salad chiller', 'تشيلر سلطات', 'Hot line'),
 ('JAH-FR-01', 'Upright fridge, 2 doors', 'ثلاجة بابين', 'Left of oven'),
 ('JAH-FR-02', 'Open drinks fridge', 'ثلاجة مشروبات مفتوحة', null),
 ('JAH-FR-03', 'Display fridge, 2 doors', 'ثلاجة عرض بابين', null),
 ('JAH-FZ-01', 'Freezer, 1 door', 'فريزر باب واحد', null),
 ('JAH-MW-01', 'Microwave', 'مايكرويف', 'Above chiller, hot line'),
 ('JAH-MW-02', 'Microwave', 'مايكرويف', 'Cashier'),
 ('JAH-OT-01', 'Blender', 'خلاط', 'On the table'),
 ('JAH-OT-02', 'Pasta cooker', 'مكينة سلق معكرونة', null),
 ('JAH-OT-03', 'Ice machine', 'مكينة ثلج', null),
 ('JAH-OT-04', 'Cup sealer', 'مكينة تغليف أكواب', null),
 ('JAH-OT-15', 'Air conditioner', 'مكيف', 'Cashier'),
 ('JAH-OT-16', 'Insect killer', 'صاعق حشرات', 'Cashier'),
 ('JAH-OT-17', 'Insect killer', 'صاعق حشرات', 'Prep area (1)'),
 ('JAH-OT-18', 'Insect killer', 'صاعق حشرات', 'Prep area (2)'),
 ('JAH-OT-19', 'Sink spray tap', 'حنفية المغسلة', 'Prep area'),
 ('JAH-OT-20', 'Oil filter', 'فلتر زيت', 'Prep area'),
 ('JAH-OV-01', 'Combi oven', 'فرن كومبي', null),
 ('MAH-CH-01', 'Under-counter chiller, 3 glass doors', 'تشيلر ٣ أبواب زجاج', 'Under counter'),
 ('MAH-CH-02', 'Prep chiller', 'تشيلر تحضير', 'Restaurant front'),
 ('MAH-FR-01', 'Ice machine', 'مكينة ثلج', 'Next to sink'),
 ('MAH-FR-02', 'Display fridge, 2 doors', 'ثلاجة عرض بابين', 'Next to cashier'),
 ('MAH-FR-03', 'Upright fridge, 2 doors', 'ثلاجة بابين', 'Inside kitchen'),
 ('MAH-FR-04', 'Drawer and door chiller', 'تشيلر جوارير وباب', 'Under hot line'),
 ('MAH-FR-05', 'Under-counter chiller, 3 doors', 'تشيلر كاونتر ٣ أبواب', 'Under counter'),
 ('MAH-FZ-01', 'Freezer, 2 doors', 'فريزر بابين', 'Kitchen, next to fridge'),
 ('MAH-GR-01', 'Gas char grill', 'شواية غاز', 'Hot line'),
 ('MAH-GR-02', 'Flat grill', 'قريدل مسطح', 'Hot line'),
 ('MAH-MW-01', 'Microwave', 'مايكرويف', 'Above ice machine'),
 ('MAH-MW-02', 'Microwave', 'مايكرويف', 'Next to hot line'),
 ('MAH-OT-01', 'Blender', 'خلاط', 'Restaurant front'),
 ('MAH-OT-02', 'Cup sealer', 'مكينة تغليف أكواب', 'Restaurant front'),
 ('MAH-OT-03', 'Hand blender', 'خلاط يد', 'Kitchen, by the door'),
 ('MAH-OT-04', 'Citrus juicer', 'عصارة حمضيات', null),
 ('MAH-OT-05', 'Blender', 'خلاط', 'Kitchen shelf, by the door'),
 ('MAH-OT-06', 'Pasta cooker', 'مكينة سلق معكرونة', 'Next to hot line'),
 ('MAH-OT-07', 'Electric kettle', 'غلاية ماي', null),
 ('MAH-OT-08', 'Kitchen order screen', 'شاشة طلبات المطبخ', 'Restaurant'),
 ('MAH-OT-09', 'Gas range, 4 burners', 'طباخ غاز ٤ عيون', 'Hot line'),
 ('MAH-OT-10', 'Menu screens (2)', 'شاشات المنيو', null),
 ('MAH-OT-11', 'Menu screens (2)', 'شاشات المنيو', null),
 ('MAH-OT-12', 'Menu screen', 'شاشة المنيو', 'Restaurant door'),
 ('MAH-OV-01', 'Combi oven', 'فرن كومبي', 'Oven room'),
 ('SAB-CG-01', 'Gas char grill', 'شواية غاز', 'Inside kitchen'),
 ('SAB-CH-01', 'Chiller', 'تشيلر', 'Inside kitchen'),
 ('SAB-CH-02', 'Topping chiller', 'تشيلر توبينج', 'Inside kitchen'),
 ('SAB-CH-03', 'Under-counter chiller, 3 doors', 'تشيلر كاونتر ٣ أبواب', 'Back kitchen'),
 ('SAB-CH-04', 'Under-counter chiller, 2 doors', 'تشيلر تحت الكاونتر بابين', 'Inside kitchen'),
 ('SAB-CH-05', 'Under-counter chiller, 3 glass doors', 'تشيلر ٣ أبواب زجاج', 'Behind cashier'),
 ('SAB-FR-01', 'Drinks fridge, 1 door', 'ثلاجة مشروبات باب واحد', 'Behind cashier'),
 ('SAB-FR-02', 'Fridge no. 4', 'ثلاجة رقم ٤', 'Back kitchen'),
 ('SAB-FZ-01', 'Freezer no. 1', 'فريزر عمودي رقم ١', 'Back kitchen'),
 ('SAB-GR-01', 'Flat grill', 'قريل مسطح (صاج)', 'Inside kitchen'),
 ('SAB-MW-01', 'Microwave', 'مايكرويف', 'Back kitchen'),
 ('SAB-OT-01', 'Cup sealer', 'مكينة تغليف أكواب', 'Behind cashier'),
 ('SAB-OT-02', 'Gas range', 'طباخ غاز', 'Inside kitchen'),
 ('SAB-OT-03', 'Pasta cooker', 'مكينة سلق معكرونة', 'Inside kitchen'),
 ('SAB-OT-04', 'Sink, 3 bowls', 'مغسلة ٣ أحواض', 'Back kitchen'),
 ('SAB-OT-05', 'Digital scale', 'ميزان رقمي', 'Inside kitchen'),
 ('SAB-OT-06', 'Kitchen scale', 'ميزان مطبخ', 'Back kitchen'),
 ('SAB-OT-07', 'Blender', 'خلاط', 'Back kitchen'),
 ('SAB-OT-08', 'Hand blender', 'خلاط يد', 'Back kitchen'),
 ('SAB-OT-09', 'Electric kettle', 'غلاية ماي', 'Behind cashier'),
 ('SAB-OT-10', 'Citrus juicer', 'عصارة حمضيات', 'Behind cashier'),
 ('SAB-OT-11', 'Blender', 'خلاط', 'Behind cashier'),
 ('SAB-OT-12', 'Ice machine', 'مكينة ثلج', 'Behind cashier'),
 ('SAB-OT-13', 'Gas cylinders and gauge', 'أسطوانات غاز وعداد', 'Store room'),
 ('SAB-OT-14', 'TV screen', 'شاشة تلفزيون', 'Cashier'),
 ('SAB-OT-16', 'Gas range, 4 burners', 'طباخ غاز ٤ عيون', 'Hot line'),
 ('SAB-OV-01', 'Convection oven', 'فرن كونفكشن', 'Back kitchen')
) v(c, n, a, p) where e.code = v.c;

-- registered as a fridge but it is an ice machine: no fridge temperature on it
update public.equipment set min_temp = null, max_temp = null where code = 'MAH-FR-01' and min_temp = 0 and max_temp = 5;

-- the 22 pieces without a sticker (the last three wait for the branch to confirm what they are)
update public.equipment set has_sticker = false where code in ('JAH-OT-05', 'JAH-OT-06', 'JAH-OT-07', 'JAH-OT-08', 'JAH-OT-09', 'JAH-OT-10', 'JAH-OT-11', 'JAH-OT-12', 'JAH-OT-13', 'JAH-OT-14', 'JAH-OT-21', 'JAH-OT-22', 'JAH-OT-23', 'JAH-OT-24', 'JAH-OT-25', 'JAH-OT-26', 'JAH-OT-27', 'ARD-OT-05', 'CK-OT-01', 'SAB-OT-15', 'SAB-OT-17', 'SAB-OT-18');

create or replace function public.equipment_card(p_code text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('id', q.id, 'code', q.code, 'branch_id', q.branch_id, 'kind', q.kind, 'name', q.name, 'name_en', q.name_en,
           'location_note', q.location_note, 'min_temp', q.min_temp, 'max_temp', q.max_temp, 'status', q.status,
           'branch', jsonb_build_object('name', b.name, 'name_en', b.name_en))
    from equipment q join branches b on b.id = q.branch_id
   where q.code = upper(btrim(p_code)) and q.active and private.has_perm('equipment_report')
$$;
revoke all on function public.equipment_card(text) from public, anon;
grant execute on function public.equipment_card(text) to authenticated;
