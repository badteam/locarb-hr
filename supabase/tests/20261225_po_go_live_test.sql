-- For the real start: run after 20261225_po_shared_trial.sql, 20261225_po_short_and_prices.sql and pending/20261225_po_go_live.sql.
-- Walks one order from writing to receiving, with every role. Run on a copy only; everything is rolled back.
-- Needs one outside supplier with at least two priced items (picked automatically).
begin;
create temp table t(k text primary key, v uuid); grant all on t to authenticated;
insert into roles(id, name, permissions, branch_scope) values ('00000000-0000-0000-0000-0000000000a1', 't', '{portal_access,po_view}', 'all'), ('00000000-0000-0000-0000-0000000000a2', 'x', '{}', 'own');
insert into employees(id, user_id, full_name, app_role, role_id) values
 ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000011', 'Writer', 'employee', '00000000-0000-0000-0000-0000000000a1'),
 ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000012', 'Approver', 'employee', '00000000-0000-0000-0000-0000000000a1'),
 ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000013', 'Owner', 'admin', null),
 ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000014', 'Branch', 'employee', '00000000-0000-0000-0000-0000000000a2');
create function pg_temp.be(n int) returns void language sql as $$ select set_config('test.uid', '00000000-0000-0000-0000-00000000001' || n, true) $$;
create function pg_temp.must_fail(q text, why text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then if sqlerrm like '%' || why || '%' then return; end if; raise exception 'TEST wrong error for %: %', q, sqlerrm; end;
  raise exception 'TEST should have failed: %', q;
end $$;
do $$
declare v_sup uuid; its jsonb; a jsonb; b jsonb; po uuid; po2 uuid; g jsonb; inv uuid; k uuid; n int;
begin
  select id into k from branches where is_central_kitchen;
  select s.id into v_sup from suppliers s where s.status = 'active' and not s.internal_unit
     and (select count(*) from jsonb_array_elements(private.po_items_json(s.id)) x where (x ->> 'base')::numeric between 1 and 50 and not (x ->> 'fresh')::boolean and (x->>'p')::numeric <= (x->>'base')::numeric) >= 2 order by s.name limit 1;
  select jsonb_agg(x) into its from (select x from jsonb_array_elements(private.po_items_json(v_sup)) x where (x ->> 'base')::numeric between 1 and 50 and not (x ->> 'fresh')::boolean and (x->>'p')::numeric <= (x->>'base')::numeric limit 2) z;
  a := its -> 0; b := its -> 1;

  -- owner names who writes and who approves; nobody else can
  perform pg_temp.be(1); perform pg_temp.must_fail('select po_settings_save(''{}'')', 'للمالك بس');
  perform pg_temp.must_fail(format('select po_save(%L)', jsonb_build_object('supplier_id', v_sup, 'lines', jsonb_build_array(jsonb_build_object('id', a ->> 'id', 'qty', 1)))), 'ما عندك صلاحية');
  perform pg_temp.be(3);
  perform po_settings_save('{"creators":["00000000-0000-0000-0000-000000000001"],"approvers":["00000000-0000-0000-0000-000000000002"],"owner_limit":1000,"rise_pct":0,"fresh_rise_pct":10,"cover_days":7}');
  perform pg_temp.be(4); perform pg_temp.must_fail('select po_home()', 'ما عندك صلاحية');

  -- small order at the usual price: the approver is enough
  perform pg_temp.be(1);
  po := po_save(jsonb_build_object('supplier_id', v_sup, 'submit', true, 'lines', jsonb_build_array(jsonb_build_object('id', a ->> 'id', 'qty', 3), jsonb_build_object('id', b ->> 'id', 'qty', 2))));
  g := po_get(po);
  assert g #>> '{order,status}' = 'pending' and g #> '{order,reasons}' = '[]', 'TEST plain order: ' || (g -> 'order')::text;
  assert (g #>> '{order,total}')::numeric = round(3 * (a ->> 'p')::numeric + 2 * (b ->> 'p')::numeric, 3), 'TEST total';
  select count(*) into n from po_alerts where employee_id = '00000000-0000-0000-0000-000000000002'; assert n = 1, 'TEST approver told';
  select count(*) into n from po_alerts where employee_id = '00000000-0000-0000-0000-000000000003'; assert n = 0, 'TEST owner not disturbed';
  perform pg_temp.must_fail(format('select po_decide(%L, true)', po), 'ما عندك صلاحية توافق');
  perform pg_temp.must_fail(format('select po_mark_sent(%L, ''whatsapp'')', po), 'معتمد');
  perform pg_temp.be(2);
  perform pg_temp.must_fail(format('select po_decide(%L, false)', po), 'اكتب سبب');
  perform po_decide(po, false, 'x');
  perform pg_temp.be(1);
  assert (po_get(po) #>> '{order,status}') = 'returned', 'TEST returned';
  perform po_save(jsonb_build_object('id', po, 'supplier_id', v_sup, 'submit', true, 'lines', jsonb_build_array(jsonb_build_object('id', a ->> 'id', 'qty', 4), jsonb_build_object('id', b ->> 'id', 'qty', 2))));
  perform pg_temp.be(2); perform po_decide(po, true);
  perform pg_temp.be(1); perform po_mark_sent(po, 'whatsapp');
  assert (po_get(po) #>> '{order,status}') = 'sent', 'TEST sent';

  -- dearer price: owner only, and the approver cannot pass it
  po2 := po_save(jsonb_build_object('supplier_id', v_sup, 'submit', true, 'lines', jsonb_build_array(jsonb_build_object('id', a ->> 'id', 'qty', 1, 'price', (a ->> 'p')::numeric + 0.1))));
  assert po_get(po2) #> '{order,reasons}' = '["rise"]', 'TEST rise flagged';
  perform pg_temp.be(1); perform pg_temp.must_fail(format('select po_decide(%L, true)', po2), 'ما عندك صلاحية');
  perform pg_temp.be(3); perform po_decide(po2, true); perform po_end(po2, 'x');
  assert (po_get(po2) #>> '{order,status}') = 'cancelled', 'TEST cancelled';

  -- big order: limit
  perform pg_temp.be(1);
  po2 := po_save(jsonb_build_object('supplier_id', v_sup, 'submit', true, 'lines', jsonb_build_array(jsonb_build_object('id', a ->> 'id', 'qty', ceil(1000 / (a ->> 'p')::numeric)))));
  assert po_get(po2) #> '{order,reasons}' = '["limit"]', 'TEST limit flagged ' || (po_get(po2) -> 'order')::text;
  perform pg_temp.be(3); perform po_decide(po2, false, 'x');

  -- goods arrive on the existing invoice screen: one item short and one dearer; the order picks the invoice up by itself
  insert into purchase_invoices(supplier_id, invoice_no, invoice_date, branch_id, status) values (v_sup, 'T-1', current_date, k, 'review') returning id into inv;
  insert into purchase_invoice_lines(invoice_id, line_no, raw_name, item_id, qty, unit_price, received_qty, pack_factor) values
    (inv, 1, 'a', (a ->> 'id')::uuid, 4, (a ->> 'p')::numeric, 3, (a ->> 'f')::numeric), (inv, 2, 'b', (b ->> 'id')::uuid, 2, (b ->> 'p')::numeric + 0.25, 2, (b ->> 'f')::numeric);
  update purchase_invoices set received_at = now() where id = inv;
  g := po_get(po);
  assert g #>> '{order,status}' = 'partial', 'TEST partial ' || (g -> 'order')::text;
  assert (g #>> array['match', 'lines', a ->> 'id', 'got'])::numeric = 3 and (g #>> array['match', 'lines', b ->> 'id', 'price'])::numeric = (b ->> 'p')::numeric + 0.25, 'TEST match ' || (g -> 'match')::text;
  select count(*) into n from po_alerts where title like '%فاتورة أغلى من الطلب%' and employee_id = '00000000-0000-0000-0000-000000000003'; assert n = 1, 'TEST owner told about the dearer invoice';
  -- the missing one comes on a second invoice
  insert into purchase_invoices(supplier_id, invoice_no, invoice_date, branch_id, status) values (v_sup, 'T-2', current_date, k, 'review') returning id into inv;
  insert into purchase_invoice_lines(invoice_id, line_no, raw_name, item_id, qty, unit_price, received_qty, pack_factor) values (inv, 1, 'a', (a ->> 'id')::uuid, 1, (a ->> 'p')::numeric, null, (a ->> 'f')::numeric);
  update purchase_invoices set received_at = now() where id = inv;
  assert (po_get(po) #>> '{order,status}') = 'received', 'TEST received';
  -- a rejected invoice takes its goods back out
  update purchase_invoices set status = 'rejected' where id = inv;
  assert (po_get(po) #>> '{order,status}') = 'partial', 'TEST rejected invoice';

  -- agreed price wins over the invoice, and the next order is compared with it
  perform pg_temp.be(3); perform po_agree(v_sup, (a ->> 'id')::uuid, (a ->> 'p')::numeric - 0.5, current_date + 30);
  perform pg_temp.be(1);
  select x into a from jsonb_array_elements(po_items(v_sup)) x where x ->> 'id' = a ->> 'id';
  assert a ->> 'src' = 'agreed' and a ->> 'baseSrc' = 'agreed', 'TEST agreed price';

  -- internal departments are not suppliers
  if exists (select 1 from suppliers where internal_unit) then
    perform pg_temp.must_fail(format('select po_save(%L)', jsonb_build_object('supplier_id', (select id from suppliers where internal_unit limit 1), 'lines', '[]'::jsonb)), 'قسم داخلي'); end if;
  -- a failure inside the order code never stops an invoice
  alter table po_invoices rename to po_invoices_x;
  insert into purchase_invoices(supplier_id, invoice_no, branch_id, status) values (v_sup, 'T-3', k, 'review') returning id into inv;
  update purchase_invoices set received_at = now() where id = inv;
  assert (select received_at is not null from purchase_invoices where id = inv), 'TEST invoice went through';
  alter table po_invoices_x rename to po_invoices;
  raise notice 'ALL PASSED (%)', (select name from suppliers where id = v_sup);
end $$;
-- the tables cannot be read around the functions
set local role authenticated;
do $$ begin perform 1 from purchase_orders; raise exception 'TEST table is readable'; exception when insufficient_privilege then raise notice 'tables closed'; end $$;
rollback;
