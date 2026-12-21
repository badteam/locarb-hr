-- 21 Dec 2026 (Badr «اعتمدها»): Radi, Shadi and Mustafa (central kitchen, Qurain) get one identical set,
-- with no money permissions (meal costs, vacuum product prices, purchase approval, suppliers, reports, Claude inventory).
-- Mustafa joins the full role once the stock and vacuum pages hide money figures; until then he gets the same set without them.
-- Rollback: Radi -> role 3d187936-c769-4e52-9222-ef5760b3efe8 («شيف»), Shadi -> 83de0b1a-20b1-4380-b5bd-3b8482fd063b
-- («مسؤول المخزون + حلواني»), Mustafa -> 2147ceff-0845-4dd9-a081-1a9509eb6fc6 («موظف»).
insert into roles (name, description, permissions, branch_scope)
select 'شيف المطبخ المركزي', 'راضي وشادي ومصطفى: المطبخ والباك والمخزون بدون صلاحيات مالية',
       array['portal_access','manage_inventory','branch_orders','branch_count','approve_branch_requests','receive_goods',
             'production_run','vacuum_orders','photo_count','photo_review','meals_view','meals_edit','meals_chef_kitchen',
             'meals_chef_restaurant','meals_taste','pastry_submit','claude_kitchen','equipment_census','equipment_report'], 'all'
where not exists (select 1 from roles where name = 'شيف المطبخ المركزي');

insert into roles (name, description, permissions, branch_scope)
select 'شيف المطبخ المركزي (مؤقت)', 'نفس «شيف المطبخ المركزي» بدون المخزون والفاكيوم لين تنخفي الأرقام فيهم',
       array['portal_access','photo_count','photo_review','meals_view','meals_edit','meals_chef_kitchen',
             'meals_chef_restaurant','meals_taste','pastry_submit','claude_kitchen','equipment_census','equipment_report'], 'all'
where not exists (select 1 from roles where name = 'شيف المطبخ المركزي (مؤقت)');

update employees set role_id = (select id from roles where name = 'شيف المطبخ المركزي')
 where id in ('26ba14fd-38c5-4e60-b7d5-9a2fe1d0c526', '463c7631-9be8-4c5d-bece-cab0953911b7');
update employees set role_id = (select id from roles where name = 'شيف المطبخ المركزي (مؤقت)')
 where id = '5ee04163-aa99-49e8-83bf-5768d259cc23';
