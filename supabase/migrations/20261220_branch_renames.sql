-- Badr, 20 Dec 2026: the main store is Qurain; the record that receives the daily subscriptions issue is the subscriptions & vacuum kitchen (chef Mohamed Radi).
update public.branches set name = 'القرين (المخزن الرئيسي)', name_en = 'Qurain (main store)' where id = '968f53f0-ad0c-4552-99d4-60df314d73ed';
update public.branches set name = 'مطبخ الاشتراكات والفاكيوم', name_en = 'Subscriptions & vacuum kitchen' where id = 'd1771227-75b4-4b68-9f0f-9b57ab14015f';
