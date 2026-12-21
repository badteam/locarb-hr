\pset footer off
insert into branches(id,name,is_central_kitchen) values
 ('968f53f0-ad0c-4552-99d4-60df314d73ed','القرين',true),('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','جويل',false);
insert into employees(id,user_id,full_name,app_role) values ('00000000-0000-0000-0000-00000000e001','00000000-0000-0000-0000-00000000f101','Owner','admin');
insert into inv_units(id,name) values ('00000000-0000-0000-0000-0000000000b1','كغ');
insert into inv_items(id,name_ar,unit_id,avg_cost) values
 ('00000000-0000-0000-0000-0000000000c1','دجاج خام','00000000-0000-0000-0000-0000000000b1',2.0),
 ('00000000-0000-0000-0000-0000000000c2','بهارات','00000000-0000-0000-0000-0000000000b1',5.0),
 ('00000000-0000-0000-0000-0000000000d1','شاورما دجاج','00000000-0000-0000-0000-0000000000b1',null),
 ('00000000-0000-0000-0000-0000000000d2','دجاج مشوي','00000000-0000-0000-0000-0000000000b1',null),
 ('00000000-0000-0000-0000-0000000000d3','فاهيتا','00000000-0000-0000-0000-0000000000b1',null);
insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,note) values
 ('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','00000000-0000-0000-0000-0000000000c1',1200,'purchase',2,'seed'),
 ('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','00000000-0000-0000-0000-0000000000c2',20,'purchase',5,'seed');
select set_config('test.uid','00000000-0000-0000-0000-00000000f101',false);
\echo '=== M1: 1000 kg raw + 10 kg spice -> 3 outputs'
select post_production_multi('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366',
 '[{"item_id":"00000000-0000-0000-0000-0000000000d1","qty":500},{"item_id":"00000000-0000-0000-0000-0000000000d2","qty":250},{"item_id":"00000000-0000-0000-0000-0000000000d3","qty":100}]',
 '[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":1000},{"item_id":"00000000-0000-0000-0000-0000000000c2","qty":10}]') r \gset
\echo :r
select b.name, i.name_ar, s.qty from stock_levels s join branches b on b.id=s.branch_id join inv_items i on i.id=s.item_id order by 1,2;
select i.name_ar, o.qty, o.unit_cost, i.avg_cost from prod_run_outputs o join inv_items i on i.id=o.item_id;
\echo '=== M2: errors: duplicate output, output as raw, zero qty, short stock'
select post_production_multi('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','[{"item_id":"00000000-0000-0000-0000-0000000000d1","qty":5},{"item_id":"00000000-0000-0000-0000-0000000000d1","qty":5}]','[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":10}]');
select post_production_multi('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','[{"item_id":"00000000-0000-0000-0000-0000000000d1","qty":5}]','[{"item_id":"00000000-0000-0000-0000-0000000000d1","qty":10}]');
select post_production_multi('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','[{"item_id":"00000000-0000-0000-0000-0000000000d1","qty":0}]','[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":10}]');
select post_production_multi('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','[{"item_id":"00000000-0000-0000-0000-0000000000d1","qty":5}]','[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":900}]');
\echo '=== M3: reverse the multi run -> everything back'
select reverse_production((select id from prod_runs limit 1));
select b.name, i.name_ar, s.qty from stock_levels s join branches b on b.id=s.branch_id join inv_items i on i.id=s.item_id order by 1,2;
\echo '=== M4: old one-output function still works'
select post_production('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','00000000-0000-0000-0000-0000000000d1',40,'[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":50}]')->>'unit_cost' unit_cost;
select reverse_production((select id from prod_runs where status='posted' limit 1)); select count(*) posted_left from prod_runs where status='posted';
