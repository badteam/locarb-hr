\set ON_ERROR_STOP 0
\pset footer off
-- seed
insert into branches(id,name,is_central_kitchen) values
 ('968f53f0-ad0c-4552-99d4-60df314d73ed','المطبخ المركزي',true),
 ('95a306d3-c849-4da6-897c-582388b341cf','الجابرية',false),
 ('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','جويل',false);
insert into branches(id,name) values ('d1771227-75b4-4b68-9f0f-9b57ab14015f','القرين');
update branches set consumes_on_receipt = true where name='القرين';
insert into roles(id,name,permissions,branch_scope) values
 ('00000000-0000-0000-0000-0000000000a1','kitchen',array['approve_branch_requests','manage_inventory'],'all'),
 ('00000000-0000-0000-0000-0000000000a2','branch',array['branch_orders','branch_count'],'own');
insert into employees(id,user_id,full_name,app_role,branch_id,role_id) values
 ('00000000-0000-0000-0000-00000000e001','00000000-0000-0000-0000-00000000f101','Owner','admin',null,null),
 ('00000000-0000-0000-0000-00000000e002','00000000-0000-0000-0000-00000000f102','Kitchen','employee','968f53f0-ad0c-4552-99d4-60df314d73ed','00000000-0000-0000-0000-0000000000a1'),
 ('00000000-0000-0000-0000-00000000e003','00000000-0000-0000-0000-00000000f103','Jabriya staff','employee','95a306d3-c849-4da6-897c-582388b341cf','00000000-0000-0000-0000-0000000000a2'),
 ('00000000-0000-0000-0000-00000000e004','00000000-0000-0000-0000-00000000f104','Kitchen2','employee','95a306d3-c849-4da6-897c-582388b341cf','00000000-0000-0000-0000-0000000000a1');
insert into inv_units(id,name) values ('00000000-0000-0000-0000-0000000000b1','كغ');
insert into inv_items(id,name_ar,unit_id,avg_cost) values
 ('00000000-0000-0000-0000-0000000000c1','صدر دجاج','00000000-0000-0000-0000-0000000000b1',2.0),
 ('00000000-0000-0000-0000-0000000000c2','خس','00000000-0000-0000-0000-0000000000b1',2.1),
 ('00000000-0000-0000-0000-0000000000c3','تندرلوين','00000000-0000-0000-0000-0000000000b1',9.0);
insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,note) values
 ('968f53f0-ad0c-4552-99d4-60df314d73ed','00000000-0000-0000-0000-0000000000c1',500,'purchase',2,'seed'),
 ('968f53f0-ad0c-4552-99d4-60df314d73ed','00000000-0000-0000-0000-0000000000c2',100,'purchase',2.1,'seed'),
 ('968f53f0-ad0c-4552-99d4-60df314d73ed','00000000-0000-0000-0000-0000000000c3',200,'purchase',9,'seed');
insert into suppliers(id,name) values ('a05e4ca4-c1e3-4c36-a3d3-464485a9ca8b','مورد جويل'),('5a54e57d-cba1-4f19-9a6e-a55fa4d2dc55','ahmed'),('00000000-0000-0000-0000-0000000000d1','مورد حقيقي');
update suppliers set internal_unit = true where id in ('a05e4ca4-c1e3-4c36-a3d3-464485a9ca8b','5a54e57d-cba1-4f19-9a6e-a55fa4d2dc55');
insert into purchase_invoices(id,supplier_id,branch_id,status) values
 ('00000000-0000-0000-0000-0000000000f1','a05e4ca4-c1e3-4c36-a3d3-464485a9ca8b','968f53f0-ad0c-4552-99d4-60df314d73ed','review'),
 ('00000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000000d1','968f53f0-ad0c-4552-99d4-60df314d73ed','review');

\echo '=== T1 Qurain Excel import is consumed the same day; undo puts it back'
select set_config('test.uid','00000000-0000-0000-0000-00000000f102',false);
select (post_order_import('d1771227-75b4-4b68-9f0f-9b57ab14015f','2026-12-09','QURAIN.xlsx','h1','9-12',
  '[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":40},{"item_id":"00000000-0000-0000-0000-0000000000c3","qty":10}]'))->>'value' as import_value;
select b.name, i.name_ar, s.qty from stock_levels s join branches b on b.id=s.branch_id join inv_items i on i.id=s.item_id order by 1,2;
select kind, count(*), sum(qty) from stock_movements where branch_id='d1771227-75b4-4b68-9f0f-9b57ab14015f' group by 1 order by 1;
select set_meals from (select set_kitchen_meals('2026-12-09','d1771227-75b4-4b68-9f0f-9b57ab14015f',300,40,'test') as set_meals) z;
select * from kitchen_daily_report('2026-12-09','2026-12-09');
select undo_order_import((select id from order_imports limit 1)) as undo;
select b.name, i.name_ar, s.qty from stock_levels s join branches b on b.id=s.branch_id join inv_items i on i.id=s.item_id where b.name='القرين' order by 1,2;
select * from kitchen_daily_report('2026-12-09','2026-12-09');

\echo '=== T2 manual change from the app: no reason -> refused; reason -> ok; > 250 KD non-owner -> refused; owner -> ok'
set role authenticated;
select set_config('test.uid','00000000-0000-0000-0000-00000000f102',false);
insert into stock_movements(branch_id,item_id,qty,kind,created_by) values ('968f53f0-ad0c-4552-99d4-60df314d73ed','00000000-0000-0000-0000-0000000000c2',5,'manual','00000000-0000-0000-0000-00000000e002');
insert into stock_movements(branch_id,item_id,qty,kind,created_by,note) values ('968f53f0-ad0c-4552-99d4-60df314d73ed','00000000-0000-0000-0000-0000000000c2',5,'manual','00000000-0000-0000-0000-00000000e002','كرتون انلقى في الفريزر');
insert into stock_movements(branch_id,item_id,qty,kind,created_by,note) values ('968f53f0-ad0c-4552-99d4-60df314d73ed','00000000-0000-0000-0000-0000000000c3',40,'manual','00000000-0000-0000-0000-00000000e002','تصحيح');
select set_config('test.uid','00000000-0000-0000-0000-00000000f101',false);
insert into stock_movements(branch_id,item_id,qty,kind,created_by,note) values ('968f53f0-ad0c-4552-99d4-60df314d73ed','00000000-0000-0000-0000-0000000000c3',40,'manual','00000000-0000-0000-0000-00000000e001','تصحيح بعد الجرد');
reset role;
select kind, qty, note from stock_movements where kind='manual' order by created_at;

\echo '=== T3 order, big number confirmed at dispatch -> alert for owners; dispatcher cannot receive; branch staff can'
select set_config('test.uid','00000000-0000-0000-0000-00000000f103',false);
select submit_branch_request('95a306d3-c849-4da6-897c-582388b341cf','[{"item_id":"00000000-0000-0000-0000-0000000000c2","qty":2}]') as req \gset
select set_config('test.uid','00000000-0000-0000-0000-00000000f104',false);
select dispatch_branch_request(:'req', (select jsonb_agg(jsonb_build_object('id',id,'sent_qty',2000,'confirmed_large',true)) from branch_request_lines where request_id=:'req'));
select reason, value, (select name_ar from inv_items where id=item_id) item from inv_alerts order by id;
select count(*) as owner_notifications from notifications where employee_id='00000000-0000-0000-0000-00000000e001' and title like 'تنبيه مخزون%';
-- Kitchen2 dispatched; Kitchen2 also belongs to Jabriya -> must be refused
select receive_branch_request(:'req','[]');
select set_config('test.uid','00000000-0000-0000-0000-00000000f103',false);
select receive_branch_request(:'req','[]');
select status, (select full_name from employees where id=dispatched_by) dispatched, (select full_name from employees where id=received_by) received from branch_requests where id=:'req';

\echo '=== T4 internal supplier invoice cannot be approved; real supplier can'
update purchase_invoices set status='approved' where id='00000000-0000-0000-0000-0000000000f1';
update purchase_invoices set status='approved' where id='00000000-0000-0000-0000-0000000000f2';
select (select name from suppliers where id=supplier_id), status from purchase_invoices order by 1;

\echo '=== T5 count due'
select set_config('test.uid','00000000-0000-0000-0000-00000000f101',false);
select * from count_due();

\echo '=== T6 internal production still works with the new triggers (Jleeb: chicken -> shawarma)'
insert into inv_items(id,name_ar,unit_id,avg_cost) values ('00000000-0000-0000-0000-0000000000c9','شاورما دجاج متبلة','00000000-0000-0000-0000-0000000000b1',null);
insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,note) values ('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','00000000-0000-0000-0000-0000000000c1',20,'transfer_in',2,'seed');
select post_production('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','00000000-0000-0000-0000-0000000000c9',9,'[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":10}]');
select b.name, i.name_ar, s.qty from stock_levels s join branches b on b.id=s.branch_id join inv_items i on i.id=s.item_id where i.id in ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000c9') order by 1,2;
