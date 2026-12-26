\set ON_ERROR_STOP 0
\pset footer off
update branches set id='98933f65-be90-4131-8aa1-bf9eeff342e1' where name='قسم الحلويات';
insert into branches(id,name,is_central_kitchen) values
 ('968f53f0-ad0c-4552-99d4-60df314d73ed','القرين (المخزن الرئيسي)',true),
 ('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','جويل',false),
 ('95a306d3-c849-4da6-897c-582388b341cf','الجابرية',false),
 ('d1771227-75b4-4b68-9f0f-9b57ab14015f','مطبخ الاشتراكات والفاكيوم',false);
update branches set consumes_on_receipt=true where id='d1771227-75b4-4b68-9f0f-9b57ab14015f';
\i /home/claude/badteam/locarb-hr/supabase/migrations/20261226_production_from_qurain.sql
insert into roles(id,name,permissions,branch_scope) values
 ('00000000-0000-0000-0000-0000000000a1','qurain',array['approve_branch_requests'],'all'),
 ('00000000-0000-0000-0000-0000000000a2','branch',array['branch_orders'],'own'),
 ('00000000-0000-0000-0000-0000000000a3','unit',array['production_run','branch_orders'],'own');
insert into employees(id,user_id,full_name,app_role,branch_id,role_id) values
 ('00000000-0000-0000-0000-00000000e001','00000000-0000-0000-0000-00000000f101','Owner','admin',null,null),
 ('00000000-0000-0000-0000-00000000e002','00000000-0000-0000-0000-00000000f102','Qurain','employee','968f53f0-ad0c-4552-99d4-60df314d73ed','00000000-0000-0000-0000-0000000000a1'),
 ('00000000-0000-0000-0000-00000000e003','00000000-0000-0000-0000-00000000f103','Jabriya','employee','95a306d3-c849-4da6-897c-582388b341cf','00000000-0000-0000-0000-0000000000a2'),
 ('00000000-0000-0000-0000-00000000e004','00000000-0000-0000-0000-00000000f104','Joel','employee','3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','00000000-0000-0000-0000-0000000000a3'),
 ('00000000-0000-0000-0000-00000000e005','00000000-0000-0000-0000-00000000f105','Shady','employee','98933f65-be90-4131-8aa1-bf9eeff342e1','00000000-0000-0000-0000-0000000000a3'),
 ('00000000-0000-0000-0000-00000000e006','00000000-0000-0000-0000-00000000f106','Subs','employee','d1771227-75b4-4b68-9f0f-9b57ab14015f','00000000-0000-0000-0000-0000000000a2');
insert into inv_categories(id,name) values ('00000000-0000-0000-0000-0000000000a9','لحوم ودواجن وأسماك'),('00000000-0000-0000-0000-0000000000aa','تغليف'),('00000000-0000-0000-0000-0000000000ab','مواد الحلويات والخبيز');
insert into inv_units(id,name) values ('00000000-0000-0000-0000-0000000000b1','كيلو');
insert into inv_items(id,name_ar,unit_id,avg_cost,category_id) values
 ('00000000-0000-0000-0000-0000000000c1','صدر دجاج خام','00000000-0000-0000-0000-0000000000b1',2.0,'00000000-0000-0000-0000-0000000000a9'),
 ('00000000-0000-0000-0000-0000000000c2','بهارات','00000000-0000-0000-0000-0000000000b1',5.0,'00000000-0000-0000-0000-0000000000a9'),
 ('00000000-0000-0000-0000-0000000000c3','أكياس تفريغ','00000000-0000-0000-0000-0000000000b1',1.0,'00000000-0000-0000-0000-0000000000aa'),
 ('00000000-0000-0000-0000-0000000000c4','طحين','00000000-0000-0000-0000-0000000000b1',0.5,'00000000-0000-0000-0000-0000000000ab'),
 ('00000000-0000-0000-0000-0000000000c5','خيار','00000000-0000-0000-0000-0000000000b1',0.4,'00000000-0000-0000-0000-0000000000a9'),
 ('00000000-0000-0000-0000-0000000000d1','شاورما دجاج متبلة','00000000-0000-0000-0000-0000000000b1',null,'00000000-0000-0000-0000-0000000000a9'),
 ('00000000-0000-0000-0000-0000000000d2','دجاج مشوي متبل','00000000-0000-0000-0000-0000000000b1',null,'00000000-0000-0000-0000-0000000000a9'),
 ('00000000-0000-0000-0000-0000000000d3','كيكة شوكولاتة','00000000-0000-0000-0000-0000000000b1',null,'00000000-0000-0000-0000-0000000000ab');
-- who makes what (on live this list needs Badr / the kitchen to confirm)
update inv_items set made_at='3c8b88ac-af1b-45ef-8e2c-31ad00cd1366' where id in ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000d2');
update inv_items set made_at='98933f65-be90-4131-8aa1-bf9eeff342e1' where id='00000000-0000-0000-0000-0000000000d3';
insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,note) values
 ('968f53f0-ad0c-4552-99d4-60df314d73ed','00000000-0000-0000-0000-0000000000c1',1500,'purchase',2,'seed'),
 ('968f53f0-ad0c-4552-99d4-60df314d73ed','00000000-0000-0000-0000-0000000000c2',40,'purchase',5,'seed'),
 ('968f53f0-ad0c-4552-99d4-60df314d73ed','00000000-0000-0000-0000-0000000000c3',100,'purchase',1,'seed'),
 ('968f53f0-ad0c-4552-99d4-60df314d73ed','00000000-0000-0000-0000-0000000000c4',200,'purchase',0.5,'seed'),
 ('968f53f0-ad0c-4552-99d4-60df314d73ed','00000000-0000-0000-0000-0000000000c5',300,'purchase',0.4,'seed'),
 -- Joel's old paper raw (what was ordered before the change)
 ('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','00000000-0000-0000-0000-0000000000c1',300,'transfer_in',2,'old paper raw');
create view v as select b.name place, i.name_ar item, s.qty from stock_levels s join branches b on b.id=s.branch_id join inv_items i on i.id=s.item_id where s.qty<>0 order by 1,2;

\echo '=== T1 Joel records production: 1000 kg raw chicken + 12 kg spice -> 520 shawarma + 300 grilled (raw from Qurain only)'
select set_config('test.uid','00000000-0000-0000-0000-00000000f104',false);
select post_production_multi('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366',
 '[{"item_id":"00000000-0000-0000-0000-0000000000d1","qty":520},{"item_id":"00000000-0000-0000-0000-0000000000d2","qty":300}]',
 '[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":1000},{"item_id":"00000000-0000-0000-0000-0000000000c2","qty":12}]') as t1;
select * from v;
select i.name_ar, i.avg_cost from inv_items i where id in ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000d2');

\echo '=== T2 Shady records production (single item): 20 kg flour -> 40 cakes'
select set_config('test.uid','00000000-0000-0000-0000-00000000f105',false);
select post_production('98933f65-be90-4131-8aa1-bf9eeff342e1','00000000-0000-0000-0000-0000000000d3',40,'[{"item_id":"00000000-0000-0000-0000-0000000000c4","qty":20}]') as t2;

\echo '=== T3 Joel tries to order raw chicken from Qurain (blocked: would be deducted twice); packaging is fine'
select set_config('test.uid','00000000-0000-0000-0000-00000000f104',false);
select submit_branch_request('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":50}]');
select submit_branch_request('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','[{"item_id":"00000000-0000-0000-0000-0000000000c3","qty":5}]') is not null as packaging_ok;
\echo '--- Joel ordering its own product is refused'
select submit_branch_request('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','[{"item_id":"00000000-0000-0000-0000-0000000000d1","qty":5}]');

\echo '=== T4 Jabriya orders cucumber + shawarma + cake in one cart -> 3 orders (Qurain, Joel, Sweets)'
select set_config('test.uid','00000000-0000-0000-0000-00000000f103',false);
select submit_branch_request('95a306d3-c849-4da6-897c-582388b341cf','[{"item_id":"00000000-0000-0000-0000-0000000000c5","qty":10},{"item_id":"00000000-0000-0000-0000-0000000000d1","qty":30},{"item_id":"00000000-0000-0000-0000-0000000000d3","qty":4}]') as main_id \gset
select b.name source, r.status, (select string_agg(i.name_ar||' '||l.requested_qty, ', ') from branch_request_lines l join inv_items i on i.id=l.item_id where l.request_id=r.id) lines, r.id = :'main_id' as returned
  from branch_requests r join branches b on b.id=r.source_branch_id where r.branch_id='95a306d3-c849-4da6-897c-582388b341cf' order by r.created_at, b.name;

\echo '=== T5 who may send: Joel staff can send Joel order, not the Qurain one; Shady can send the cake'
select set_config('test.uid','00000000-0000-0000-0000-00000000f104',false);
select dispatch_branch_request((select id from branch_requests where branch_id='95a306d3-c849-4da6-897c-582388b341cf' and source_branch_id='968f53f0-ad0c-4552-99d4-60df314d73ed'),'[]');
select dispatch_branch_request((select id from branch_requests where branch_id='95a306d3-c849-4da6-897c-582388b341cf' and source_branch_id='3c8b88ac-af1b-45ef-8e2c-31ad00cd1366'),'[]') as joel_sent;
select set_config('test.uid','00000000-0000-0000-0000-00000000f105',false);
select dispatch_branch_request((select id from branch_requests where branch_id='95a306d3-c849-4da6-897c-582388b341cf' and source_branch_id='98933f65-be90-4131-8aa1-bf9eeff342e1'),'[]') as sweets_sent;
select set_config('test.uid','00000000-0000-0000-0000-00000000f102',false);
select dispatch_branch_request((select id from branch_requests where branch_id='95a306d3-c849-4da6-897c-582388b341cf' and source_branch_id='968f53f0-ad0c-4552-99d4-60df314d73ed'),'[]') as qurain_sent;
select set_config('test.uid','00000000-0000-0000-0000-00000000f103',false);
select receive_branch_request(id,'[]') from branch_requests where branch_id='95a306d3-c849-4da6-897c-582388b341cf' and status='dispatched';
select distinct note from stock_movements where kind='transfer_in' and branch_id='95a306d3-c849-4da6-897c-582388b341cf';
select * from v;

\echo '=== T6 Joel staff see orders sent to Joel (row security)'
set role authenticated;
select set_config('test.uid','00000000-0000-0000-0000-00000000f104',false);
select b.name source, count(*) from branch_requests r join branches b on b.id=r.source_branch_id group by 1 order by 1;
reset role;

\echo '=== T7 branch edits the Qurain order and tries to add shawarma -> refused (comes from Joel)'
select set_config('test.uid','00000000-0000-0000-0000-00000000f103',false);
select submit_branch_request('95a306d3-c849-4da6-897c-582388b341cf','[{"item_id":"00000000-0000-0000-0000-0000000000c5","qty":5}]') as q2 \gset
select edit_branch_request(:'q2','[{"item_id":"00000000-0000-0000-0000-0000000000c5","qty":5},{"item_id":"00000000-0000-0000-0000-0000000000d1","qty":3}]');

\echo '=== T8 cancel the Joel run: raw back to Qurain, products off Joel'
select set_config('test.uid','00000000-0000-0000-0000-00000000f101',false);
select reverse_production((select id from prod_runs where site_branch_id='3c8b88ac-af1b-45ef-8e2c-31ad00cd1366' and status='posted' limit 1));
select * from v;

\echo '=== T9 an old run (raw taken from Joel before the change) still reverses to Joel'
insert into prod_runs(id,site_branch_id,dest_branch_id,raw_branch_id,output_item_id,output_qty,unit_cost,status) values
 ('00000000-0000-0000-0000-00000000aa01','3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','968f53f0-ad0c-4552-99d4-60df314d73ed','3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','00000000-0000-0000-0000-0000000000d1',10,0.2,'posted');
insert into prod_run_lines(run_id,item_id,qty,unit_cost) values ('00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-0000000000c1',1,2);
select reverse_production('00000000-0000-0000-0000-00000000aa01');
select b.name, m.qty, m.kind from stock_movements m join branches b on b.id=m.branch_id where m.ref_id='00000000-0000-0000-0000-00000000aa01' order by m.kind;

\echo '=== T10 subscriptions kitchen orders chicken from Qurain: still from Qurain and consumed on receipt'
select set_config('test.uid','00000000-0000-0000-0000-00000000f106',false);
select submit_branch_request('d1771227-75b4-4b68-9f0f-9b57ab14015f','[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":25}]') as s1 \gset
select b.name from branch_requests r join branches b on b.id=r.source_branch_id where r.id=:'s1';
select set_config('test.uid','00000000-0000-0000-0000-00000000f102',false);
select dispatch_branch_request(:'s1','[]') is not null as sent;
select set_config('test.uid','00000000-0000-0000-0000-00000000f106',false);
select receive_branch_request(:'s1','[]') is not null as received;
select kind, qty from stock_movements where branch_id='d1771227-75b4-4b68-9f0f-9b57ab14015f' order by created_at;
select * from v;

\echo '=== T11 an item not marked as made at Joel still goes into Qurain (shawarma -> Joel, burger -> Qurain); cancel returns each'
insert into inv_items(id,name_ar,unit_id,avg_cost,category_id) values ('00000000-0000-0000-0000-0000000000d4','برجر متبل','00000000-0000-0000-0000-0000000000b1',null,'00000000-0000-0000-0000-0000000000a9');
select set_config('test.uid','00000000-0000-0000-0000-00000000f104',false);
select post_production_multi('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366',
 '[{"item_id":"00000000-0000-0000-0000-0000000000d1","qty":50},{"item_id":"00000000-0000-0000-0000-0000000000d4","qty":40}]',
 '[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":100}]')->>'stored_at' as stored_at;
select b.name, i.name_ar, m.qty from stock_movements m join branches b on b.id=m.branch_id join inv_items i on i.id=m.item_id where m.kind='production_out' and m.created_at = (select max(created_at) from stock_movements where kind='production_out') order by 2;
select set_config('test.uid','00000000-0000-0000-0000-00000000f101',false);
select reverse_production((select id from prod_runs where status='posted' and site_branch_id='3c8b88ac-af1b-45ef-8e2c-31ad00cd1366' order by created_at desc limit 1));
select b.name, i.name_ar, sum(m.qty) net from stock_movements m join branches b on b.id=m.branch_id join inv_items i on i.id=m.item_id
 where m.ref_id=(select id from prod_runs where site_branch_id='3c8b88ac-af1b-45ef-8e2c-31ad00cd1366' order by created_at desc limit 1) group by 1,2 order by 2;
\echo '=== T12 single item not marked at Joel goes into Qurain'
select set_config('test.uid','00000000-0000-0000-0000-00000000f104',false);
select post_production('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366','00000000-0000-0000-0000-0000000000d4',8,'[{"item_id":"00000000-0000-0000-0000-0000000000c1","qty":10}]')->>'stored_at' stored_at;
