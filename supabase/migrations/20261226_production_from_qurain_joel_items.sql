-- Marinated items Joel makes (Badr, 26 Dec: "الدياي المتبل واللحم المتبل والسمك المتبل" are ordered from Joel).
-- Chosen by name and because Qurain shows them below zero (made in-house, never bought). Sweets: none yet, added from the production page.
update public.inv_items set made_at = '3c8b88ac-af1b-45ef-8e2c-31ad00cd1366'
 where active and made_at is null and name_ar in (
  'دجاج 65 (طبق دجاج هندي متبّل)', 'دجاج برياني متبّل', 'دجاج طاووق متبّل', 'دجاج فاهيتا متبّل', 'ربيان متبّل (مرابيان) بالكركم',
  'سمك أبيض متبّل (فيليه)', 'شاورما دجاج متبلة', 'شاورما لحم بقري متبّلة', 'فاهيتا لحم بقري متبّلة', 'فيليه سلمون متبّل بالثوم والأعشاب',
  'كرسبي تشكن متبّل (قطع دجاج متبلة في كيس مفرغ)', 'لحم أسترالي متبّل (مع مناريناد) مفرغ من الهواء', 'لحم تندرلين مع مناريشن');
-- undo: update public.inv_items set made_at = null where made_at = '3c8b88ac-af1b-45ef-8e2c-31ad00cd1366';
