-- Hard cases for supplier receipts and payroll boxes. Run on a throwaway database made from tools/trial/base.sql + the two migration files. Everything is rolled back.
-- People and amounts are invented.
\set ON_ERROR_STOP 1
begin;
create schema tt;
insert into roles(id, name, permissions) values ('00000000-0000-0000-0000-0000000000a1', 'hr', '{manage_employees,manage_payroll,supplier_payments,approve_purchases,manage_suppliers,manage_documents,issue_notices,view_employees}'),
 ('00000000-0000-0000-0000-0000000000a2', 'stock', '{approve_purchases,manage_suppliers,view_reports,receive_goods}'), ('00000000-0000-0000-0000-0000000000a3', 'cook', '{}'), ('00000000-0000-0000-0000-0000000000a4', 'papers', '{manage_documents,manage_employees}');
insert into branches(id, name) values ('00000000-0000-0000-0000-0000000000b1', 'B');
insert into employees(id, user_id, full_name, app_role, role_id, hire_date) values
 ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000011', 'Owner', 'admin', null, null),
 ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000012', 'HR', 'employee', '00000000-0000-0000-0000-0000000000a1', null),
 ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000013', 'Stock', 'employee', '00000000-0000-0000-0000-0000000000a2', null),
 ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000014', 'Cook', 'employee', '00000000-0000-0000-0000-0000000000a3', '2026-01-01'),
 ('00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000015', 'Papers', 'employee', '00000000-0000-0000-0000-0000000000a4', null);
create function tt.be(n int) returns void language sql as $$ select set_config('test.uid', '00000000-0000-0000-0000-00000000001' || n, true) $$;
create function tt.ok(c boolean, what text) returns void language plpgsql as $$ begin if c is not true then raise exception 'TEST FAILED: %', what; end if; raise notice 'ok  %', what; end $$;
create function tt.no(q text, why text, what text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then if sqlerrm like '%' || why || '%' then raise notice 'ok  %', what; return; end if; raise exception 'TEST wrong error for %: %', what, sqlerrm; end;
  raise exception 'TEST should have failed: %', what;
end $$;
insert into suppliers(id, name) values ('00000000-0000-0000-0000-0000000000c1', 'مخبز الجوهرة'), ('00000000-0000-0000-0000-0000000000c2', 'مورد ثاني');
-- the example in the request: four invoices worth 300, a transfer of 200
insert into purchase_invoices(id, supplier_id, invoice_no, invoice_date, branch_id, status, total_due, price_only) values
 ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', '1', '2026-12-01', '00000000-0000-0000-0000-0000000000b1', 'approved', 120, false),
 ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c1', '2', '2026-12-05', '00000000-0000-0000-0000-0000000000b1', 'approved', 60, false),
 ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000c1', '3', '2026-12-10', '00000000-0000-0000-0000-0000000000b1', 'approved', 70, false),
 ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000c1', '4', '2026-12-15', '00000000-0000-0000-0000-0000000000b1', 'approved', 50, false),
 ('00000000-0000-0000-0000-0000000000d5', '00000000-0000-0000-0000-0000000000c1', '5', '2026-12-16', '00000000-0000-0000-0000-0000000000b1', 'approved', 0, false),
 ('00000000-0000-0000-0000-0000000000d6', '00000000-0000-0000-0000-0000000000c1', '6', '2026-12-17', '00000000-0000-0000-0000-0000000000b1', 'review', 999, false),
 ('00000000-0000-0000-0000-0000000000d7', '00000000-0000-0000-0000-0000000000c2', '7', '2026-12-17', '00000000-0000-0000-0000-0000000000b1', 'approved', 40, false),
 ('00000000-0000-0000-0000-0000000000d8', '00000000-0000-0000-0000-0000000000c1', '8', '2026-11-01', '00000000-0000-0000-0000-0000000000b1', 'approved', 33.250, false),
 ('00000000-0000-0000-0000-0000000000d9', '00000000-0000-0000-0000-0000000000c1', '9', '2026-11-02', '00000000-0000-0000-0000-0000000000b1', 'approved', 66.750, false);
-- d8 and d9 were recorded as paid before, without a receipt
insert into supplier_payments(id, supplier_id, invoice_id, amount, method, paid_at) values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d8', 33.250, 'transfer', '2026-11-20'),
 ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d9', 66.750, 'transfer', '2026-11-20');

create function tt.rec(h text, amt numeric, allocs jsonb, ids jsonb default '[]', acc numeric default 0, more jsonb default '{}') returns text language sql as $$
  select format('select receipt_save(%L)', jsonb_build_object('supplier_id', '00000000-0000-0000-0000-0000000000c1', 'amount', amt, 'paid_at', '2026-12-20', 'method', 'transfer', 'reference', 'TRX-' || h,
    'file_hash', h, 'file_path', 'payments/00000000-0000-0000-0000-0000000000c1/' || h || '.jpg', 'allocations', allocs, 'payment_ids', ids, 'on_account', acc) || more) $$;
create function tt.al(variadic a text[]) returns jsonb language sql as $$ select jsonb_agg(jsonb_build_object('invoice_id', '00000000-0000-0000-0000-0000000000' || split_part(x, ':', 1), 'amount', split_part(x, ':', 2)::numeric)) from unnest(a) x $$;
grant usage, create on schema tt to authenticated, anon;
set local role authenticated;
do $$ declare j jsonb; rid uuid; n int; begin
  -- who
  perform tt.be(3); perform tt.no(tt.rec('h1', 200, tt.al('d1:120', 'd2:60', 'd3:20')), 'not allowed', 'stock keeper cannot file a receipt');
  perform tt.no('select receipt_lookup(null, 1, null, null, null)', 'not allowed', 'stock keeper cannot look up');
  perform tt.be(4); perform tt.ok((select count(*) = 0 from supplier_receipts), 'cook sees no receipts');
  perform tt.be(2);
  j := receipt_lookup('00000000-0000-0000-0000-0000000000c1', 200, '2026-12-20', 'TRX-h1', 'h1');
  perform tt.ok(jsonb_array_length(j -> 'open') = 4 and j -> 'open' -> 0 ->> 'invoice_no' = '1', 'open list: four, oldest first; not the zero one, the unreviewed one or the paid ones');
  perform tt.ok(jsonb_array_length(j -> 'payments') = 2, 'two recorded payments without a receipt');
  -- wrong splits
  perform tt.no(tt.rec('h1', 200, tt.al('d1:120', 'd2:60')), 'does not add up', 'split short of the receipt');
  perform tt.no(tt.rec('h1', 200, tt.al('d1:120', 'd2:80')), 'split changed', 'more than an invoice owes');
  perform tt.no(tt.rec('h1', 200, tt.al('d1:100', 'd1:100')), 'split is wrong', 'same invoice twice');
  perform tt.no(tt.rec('h1', 200, tt.al('d1:160', 'd2:60', 'd3:-20')), 'split', 'negative part');
  perform tt.no(tt.rec('h1', 40, tt.al('d7:40')), 'split changed', 'another supplier''s invoice');
  perform tt.no(tt.rec('h1', 40, tt.al('d6:40')), 'split changed', 'invoice not reviewed yet');
  perform tt.no(tt.rec('h1', 200, tt.al('d1:120'), '[]', 80, '{"paid_at":"2099-01-01"}'), 'future', 'date in the future');
  perform tt.no(tt.rec('h1', 200, tt.al('d1:120'), '[]', 80, '{"file_path":"payments/x/1.jpg"}'), 'wrong place', 'file of another supplier');
  perform tt.ok((select count(*) = 2 from supplier_payments) and (select sum(paid_amount) = 100 from purchase_invoices), 'nothing was kept from the failed tries');
  -- 200 of 300
  execute tt.rec('h1', 200, tt.al('d1:120', 'd2:60', 'd3:20'));
  perform tt.ok((select array_agg(payment_status order by invoice_no) = '{paid,paid,partial,unpaid}' from purchase_invoices where invoice_no in ('1','2','3','4')), '200 of 300: two closed, one part paid, one open');
  perform tt.ok((select count(*) = 3 and bool_and(receipt_path is not null) from supplier_payments where from_receipt), 'three payments, each with the receipt');
  -- again
  perform tt.no(tt.rec('h1', 200, tt.al('d3:50', 'd4:50'), '[]', 100), 'already filed', 'same file again');
  perform tt.no(tt.rec('h2', 200, tt.al('d3:50', 'd4:50'), '[]', 100, '{"reference":"trx h1"}'), 'already filed', 'new photo of the same transfer (same reference and amount)');
  perform tt.no(tt.rec('h3', 200, tt.al('d3:50', 'd4:50'), '[]', 100, '{"reference":null,"paid_at":"2026-12-21"}'), 'looks like another', 'same amount a day later, no reference');
  -- old payments get the paper, no money moves
  execute tt.rec('h4', 100, '[]', '["00000000-0000-0000-0000-0000000000e1","00000000-0000-0000-0000-0000000000e2"]');
  perform tt.ok((select count(*) = 5 and sum(amount) = 300 from supplier_payments), 'receipt for recorded payments adds no payment');
  perform tt.no(tt.rec('h5', 100, '[]', '["00000000-0000-0000-0000-0000000000e1","00000000-0000-0000-0000-0000000000e2"]', 0, '{"paid_at":"2026-12-10"}'), 'split changed', 'a payment cannot take two receipts');
  -- more than is owed: the rest on account
  perform tt.no(tt.rec('h6', 150.500, tt.al('d3:50', 'd4:50')), 'does not add up', 'overpaid without saying where the rest goes');
  execute tt.rec('h6', 150.500, tt.al('d3:50', 'd4:50'), '[]', 50.500);
  perform tt.ok((select (supplier_profile('00000000-0000-0000-0000-0000000000c1') -> 'kpi' ->> 'balance')::numeric = -50.500), 'overpaid 50.500: supplier balance shows it');
  -- undo
  select id into rid from supplier_receipts where file_hash = 'h1';
  perform tt.no(format('select receipt_void(%L, ''x'')', rid), 'only the owner', 'HR cannot undo');
  perform tt.no('insert into supplier_receipts(supplier_id, amount, paid_at, method, file_path, file_hash) values (''00000000-0000-0000-0000-0000000000c1'', 1, ''2026-12-01'', ''cash'', ''x'', ''x'')', 'permission denied', 'no direct writes');
  perform tt.be(1);
  perform tt.no(format('select receipt_void(%L, '' '')', rid), 'reason required', 'undo needs a reason');
  perform receipt_void(rid, 'مورد غلط');
  perform tt.ok((select array_agg(payment_status order by invoice_no) = '{unpaid,unpaid,partial,paid}' from purchase_invoices where invoice_no in ('1','2','3','4')), 'undo opens its invoices again and leaves the later receipt alone');
  perform tt.ok((select jsonb_array_length(split) = 3 and void_reason is not null from supplier_receipts where id = rid), 'the undone receipt keeps its history');
  perform receipt_void((select id from supplier_receipts where file_hash = 'h4'), 'تجربة');
  perform tt.ok((select count(*) = 2 and bool_and(receipt_path is null) from supplier_payments where id::text like '%e_' and not from_receipt), 'undo on old payments keeps the payments');
  execute tt.rec('h1', 200, tt.al('d1:120', 'd2:60'), '[]', 20);
  perform tt.ok(true, 'after an undo the same file can be filed again');
end $$;
reset role;

-- ---------- payroll
insert into employee_salaries values ('00000000-0000-0000-0000-000000000004', 260), ('00000000-0000-0000-0000-000000000002', 500);
insert into employee_allowances(employee_id, name, amount) values ('00000000-0000-0000-0000-000000000004', 'بدل سكن', 40);
insert into attendance(employee_id, work_date, check_in_at, check_out_at, late_minutes) select '00000000-0000-0000-0000-000000000004', d, d + time '05:00', d + time '13:00', case when extract(day from d) in (3, 10) then 30 else 0 end from generate_series('2026-09-01'::date, '2026-11-30', '1 day') d where extract(dow from d) <> 5 and d <> '2026-10-20';
insert into missed_punches(employee_id, work_date, kind, resolved) values ('00000000-0000-0000-0000-000000000004', '2026-10-05', 'no_checkout', false), ('00000000-0000-0000-0000-000000000004', '2026-10-06', 'no_checkout', true), ('00000000-0000-0000-0000-000000000004', '2026-10-20', 'no_punch', false), ('00000000-0000-0000-0000-000000000004', '2026-11-02', 'no_checkout', false);
-- punch mistakes: accepted on the 6th (asked twice) and the 7th; the 8th was a day off, the 9th refused and never punched, 1 November is another month
insert into punch_corrections(employee_id, work_date, kind, status) select '00000000-0000-0000-0000-000000000004', d::date, k, s from (values ('2026-10-06', 'missed_checkout', 'approved'), ('2026-10-06', 'missed_checkout', 'approved'), ('2026-10-07', 'attended', 'approved'), ('2026-10-08', 'day_off', 'approved'), ('2026-10-09', 'attended', 'rejected'), ('2026-11-01', 'attended', 'approved')) v(d, k, s);
insert into missed_punches(employee_id, work_date, kind, resolved) values ('00000000-0000-0000-0000-000000000004', '2026-10-07', 'no_punch', true), ('00000000-0000-0000-0000-000000000004', '2026-10-08', 'no_punch', true), ('00000000-0000-0000-0000-000000000004', '2026-10-09', 'no_punch', false);
-- 31 October 22:30 UTC is already November in Kuwait
insert into disciplinary_notices(employee_id, notice_type, title, issued_at) values ('00000000-0000-0000-0000-000000000004', 'warning', 'x', '2026-10-15T10:00Z'), ('00000000-0000-0000-0000-000000000004', 'warning', 'y', '2026-10-31T22:30Z');
set local role authenticated;
create function tt.cook(m date) returns jsonb language sql as $$ select x from jsonb_array_elements(payroll_month(m) -> 'rows') x where x ->> 'name' = 'Cook' $$;
do $$ declare j jsonb; a uuid; b uuid; net0 numeric; n int; cook uuid := '00000000-0000-0000-0000-000000000004'; begin
  for n in 3..5 loop
    perform tt.be(n);
    perform tt.no('select payroll_month(''2026-10-01'')', 'not allowed', 'payroll month is closed to user ' || n);
    perform tt.no(format('select advance_save(''{"employee_id":"%s","amount":1,"monthly":1,"given_at":"2026-10-01","start_period":"2026-10-01"}'')', cook), 'not allowed', 'advances are closed to user ' || n);
    perform tt.ok((select count(*) = 0 from employee_pay_info), 'pay info is empty for user ' || n);
    perform tt.no(format('insert into employee_pay_info(employee_id, permit_salary) values (%L, 1)', cook), 'row-level security', 'pay info cannot be written by user ' || n);
  end loop;
  perform tt.be(2);
  perform generate_payslips('2026-10-01');
  j := tt.cook('2026-10-01'); net0 := (j -> 'slip' ->> 'net_salary')::numeric;
  perform tt.ok((j ->> 'late_times')::int = 2 and (j ->> 'late_minutes')::int = 60 and (j ->> 'missed_out')::int = 3 and (j ->> 'punch_fixed')::int = 2 and (j ->> 'warnings')::int = 1, 'October beside the name: 2 late (60 min), 3 days with a forgotten punch (2 accepted), 1 warning (Kuwait month)');
  -- permit salary is only a number to compare with
  insert into employee_pay_info(employee_id, permit_salary, pay_method) values (cook, 450, 'cash');
  perform generate_payslips('2026-10-01');
  perform tt.ok((tt.cook('2026-10-01') -> 'slip' ->> 'net_salary')::numeric = net0, 'work-permit salary does not touch the net');
  -- advance 100, asked 50 a month: the law allows 10% of 300 = 30
  a := advance_save(jsonb_build_object('employee_id', cook, 'amount', 100, 'monthly', 50, 'given_at', '2026-10-02', 'start_period', '2026-10-01'));
  j := tt.cook('2026-10-01');
  perform tt.ok((j ->> 'advance')::numeric = 30 and (j -> 'slip' ->> 'net_salary')::numeric = net0 - 30, 'instalment stops at 10% of the wage and leaves the net');
  perform tt.ok((j ->> 'advance_left')::numeric = 100, 'a draft month does not count as paid back');
  perform generate_payslips('2026-10-01'); perform generate_payslips('2026-10-01');
  perform tt.ok((select count(*) = 1 from salary_adjustments where advance_id = a), 'recalculating three times takes one instalment');
  b := advance_save(jsonb_build_object('employee_id', cook, 'amount', 20, 'monthly', 20, 'given_at', '2026-10-05', 'start_period', '2026-10-01'));
  perform tt.ok((tt.cook('2026-10-01') ->> 'advance')::numeric = 30, 'two advances share the same 10%');
  perform tt.no(format('select advance_month(%L, ''2026-10-01'', 31)', a), 'legal share', 'typing more than 10% is refused');
  perform advance_month(a, '2026-10-01', 15);
  perform tt.ok((select sum(amount) = 30 from salary_adjustments where advance_id in (a, b)) and (tt.cook('2026-10-01') ->> 'advance')::numeric = 30, 'typed 15: the second advance takes the other 15');
  perform generate_payslips('2026-10-01');
  perform tt.ok((select amount = 15 from salary_adjustments where advance_id = a), 'a typed amount survives recalculating');
  perform advance_month(a, '2026-10-01', 0); perform generate_payslips('2026-10-01');
  perform tt.ok((select count(*) = 0 from salary_adjustments where advance_id = a), 'not this month: stays skipped after recalculating');
  perform advance_month(a, '2026-10-01', null); perform advance_cancel(b);
  perform tt.ok((select amount = 30 from salary_adjustments where advance_id = a), 'back to automatic');
  perform tt.no(format('insert into salary_adjustments(employee_id, period, kind, amount, advance_id) values (%L, ''2026-12-01'', ''deduction'', 90, %L)', cook, a), 'more than the advance', 'no screen can take back more than was lent');
  -- approve, and the month stays as it was
  perform approve_payslips('2026-10-01');
  perform tt.no(format('select advance_month(%L, ''2026-10-01'', 5)', a), 'approved', 'approved month is locked');
  perform tt.ok((tt.cook('2026-10-01') ->> 'advance_left')::numeric = 70, 'approved: 70 left');
  update employee_pay_info set permit_salary = 600, pay_method = 'knet' where employee_id = cook;
  perform generate_payslips('2026-11-01');
  perform tt.ok(tt.cook('2026-10-01') ->> 'pay_method' = 'cash' and (tt.cook('2026-10-01') ->> 'permit_salary')::numeric = 450, 'October keeps cash and 450 after both changed');
  perform tt.ok((tt.cook('2026-11-01') ->> 'warnings')::int = 1 and (tt.cook('2026-11-01') ->> 'advance')::numeric = 30, 'November: its own warning and its own instalment');
  -- pays back by hand
  perform tt.no(format('select advance_repay(%L, 71, ''2026-11-10'', null)', a), 'more than the advance', 'cannot pay back more than is left');
  perform advance_repay(a, 60, '2026-11-10', 'cash');
  perform tt.ok((tt.cook('2026-11-01') ->> 'advance_left')::numeric = 10 and (tt.cook('2026-11-01') ->> 'advance')::numeric = 10, 'paid 60 by hand: 10 left, and November takes only 10');
  perform approve_payslips('2026-11-01'); perform generate_payslips('2026-12-01');
  perform tt.ok((tt.cook('2026-12-01') ->> 'advance_left')::numeric = 0 and (tt.cook('2026-12-01') ->> 'advance')::numeric = 0, 'finished advance takes nothing more');
  perform tt.no(format('select advance_cancel(%L)', a), 'already started', 'an advance already taken back cannot be wiped');
  -- no salary on file, and a month of absence
  b := advance_save('{"employee_id":"00000000-0000-0000-0000-000000000003","amount":40,"monthly":10,"given_at":"2026-12-01","start_period":"2026-12-01"}');
  perform tt.ok((select net_salary = 0 from payslips where employee_id = '00000000-0000-0000-0000-000000000003' and period = '2026-12-01'), 'no salary on file: no instalment, net not below zero');
  b := advance_save(jsonb_build_object('employee_id', cook, 'amount', 40, 'monthly', 40, 'given_at', '2026-12-01', 'start_period', '2026-12-01'));
  perform tt.ok((tt.cook('2026-12-01') -> 'slip' ->> 'net_salary')::numeric >= 0, 'absent all month: the instalment never pushes the net below zero');
end $$;
reset role;
update employees set active = false where full_name = 'Stock';
set local role authenticated;
do $$ begin
  perform tt.be(2);
  perform tt.ok((payroll_month('2026-12-01') -> 'left_owing' -> 0 ->> 'left')::numeric = 40, 'someone who left still shows what they owe');
end $$;
-- rewards: written by owners, counted in the month, no effect on the pay, never seen by staff. October and November are approved, December is a draft.
do $$ declare w uuid; net numeric; n0 int; cook uuid := '00000000-0000-0000-0000-000000000004'; begin
  for n in 2..5 loop
    perform tt.be(n);
    perform tt.no(format('select reward_add(%L, ''2026-12-05'', ''x'')', cook), 'owner only', 'a reward is not for user ' || n || ' to record');
    perform tt.no(format('insert into employee_rewards(employee_id, given_on, note) values (%L, ''2026-12-05'', ''x'')', cook), 'permission denied', 'nor straight into the table, user ' || n);
  end loop;
  perform tt.be(1);
  net := (tt.cook('2026-12-01') -> 'slip' ->> 'net_salary')::numeric; n0 := (tt.cook('2026-12-01') ->> 'rewards')::int;
  w := reward_add(cook, '2026-12-05', ' ساعد زميله ');
  perform tt.ok((tt.cook('2026-12-01') ->> 'rewards')::int = n0 + 1 and (tt.cook('2026-12-01') -> 'slip' ->> 'net_salary')::numeric = net, 'a reward counts in the month and leaves the net alone');
  perform tt.ok((select count(*) = 0 from salary_adjustments where employee_id = cook and period = '2026-12-01' and kind = 'bonus') and (select count(*) = 0 from staff_kudos), 'no raise and no public honour comes with it');
  perform tt.no(format('select reward_add(%L, ''2026-12-05'', ''ساعد زميله'')', cook), 'duplicate key', 'a double press is one reward');
  perform tt.no(format('select reward_add(%L, ''2026-12-05'', ''  '')', cook), 'reason required', 'a reward needs its reason');
  perform tt.no(format('select reward_add(%L, ''2099-12-05'', ''x'')', cook), 'future date', 'not in the future');
  perform tt.no(format('select reward_add(%L, ''2026-10-05'', ''x'')', cook), 'already approved', 'not into an approved month');
  perform tt.no('select reward_add(''00000000-0000-0000-0000-000000000003'', ''2026-12-05'', ''x'')', 'employee not found', 'not for someone who left');
  perform tt.be(4); perform tt.ok((select count(*) = 0 from employee_rewards), 'the employee does not see it');
  perform tt.no(format('select reward_cancel(%L)', w), 'owner only', 'and cannot cancel it');
  perform tt.be(2); perform tt.ok((select count(*) = 1 from employee_rewards), 'payroll sees it');
  perform tt.no(format('select reward_cancel(%L)', w), 'owner only', 'but does not cancel it');
  perform tt.be(1); perform reward_cancel(w);
  perform tt.ok((tt.cook('2026-12-01') ->> 'rewards')::int = n0 and (select count(*) = 1 from employee_rewards where cancelled_at is not null and cancelled_by is not null), 'cancelled: off the count, the record stays');
  perform tt.no(format('select reward_cancel(%L)', w), 'already undone', 'cancelled once');
  w := reward_add(cook, '2026-12-05', 'ساعد زميله'); perform approve_payslips('2026-12-01');
  perform tt.no(format('select reward_cancel(%L)', w), 'already approved', 'an approved month keeps its rewards');
  perform tt.ok((tt.cook('2026-12-01') ->> 'rewards')::int = n0 + 1, 'and shows the count it was approved with');
end $$;
reset role;
do $$ begin perform tt.ok((select count(*) = 0 from notifications where title like '%امتياز%' or body like '%ساعد%'), 'nobody is notified'); end $$;
-- files
reset role;
insert into storage.objects(bucket_id, name) values ('attachments', 'u/00000000-0000-0000-0000-000000000005/permit.jpg'), ('attachments', 'u/00000000-0000-0000-0000-000000000002/id.jpg'), ('payroll-docs', 'x/1.jpg');
set local role service_role; select lock_payroll_attachment('u/00000000-0000-0000-0000-000000000005/permit.jpg'); reset role;
set local role authenticated;
do $$ begin
  perform tt.be(5); perform tt.ok((select count(*) = 2 from storage.objects), 'uploader keeps their own paper and the ordinary HR one, not payroll-docs');
  perform tt.be(2); perform tt.ok((select count(*) = 3 from storage.objects), 'payroll sees all three');
  perform tt.no('select lock_payroll_attachment(''x'')', 'permission denied', 'locking a file is for the server only');
end $$;
reset role;
insert into employees(id, user_id, full_name, role_id) values ('00000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000016', 'Papers2', '00000000-0000-0000-0000-0000000000a4');
set local role authenticated;
do $$ begin perform tt.be(6); perform tt.ok((select array_agg(name) = '{u/00000000-0000-0000-0000-000000000002/id.jpg}' from storage.objects), 'another HR person without payroll does not see the permit copy'); end $$;
reset role;
-- an approved payslip is locked, also for a direct call by someone with manage_payroll
set local role authenticated;
do $$ declare n int; ap uuid; dr uuid; a uuid; begin
  perform tt.be(2);
  select id into ap from payslips where status = 'approved' limit 1; select id into dr from payslips where status = 'draft' limit 1;
  if dr is null then perform generate_payslips('2027-02-01'); select id into dr from payslips where status = 'draft' limit 1; end if;
  update payslips set basic_salary = 1 where id = ap; get diagnostics n = row_count; perform tt.ok(n = 0, 'HR cannot edit an approved payslip');
  update payslips set status = 'draft' where id = ap; get diagnostics n = row_count; perform tt.ok(n = 0, 'nor open it again');
  delete from payslips where id = ap; get diagnostics n = row_count; perform tt.ok(n = 0, 'nor delete it');
  perform tt.no(format('update payslips set status = ''approved'' where id = %L', dr), 'row-level security', 'nor approve a draft around the approve button');
  update payslips set no_attendance = no_attendance where id = dr; get diagnostics n = row_count; perform tt.ok(n = 1, 'a draft is still editable');
  perform tt.be(1); update payslips set basic_salary = 1 where id = ap; get diagnostics n = row_count; perform tt.ok(n = 0, 'the owner neither');
  perform tt.be(2); insert into salary_adjustments(employee_id, period, kind, amount, reason) values ('00000000-0000-0000-0000-000000000004', '2027-03-01', 'bonus', 5, 'x') returning id into a;
  perform generate_payslips('2027-03-01'); perform approve_payslips('2027-03-01');
  perform tt.no(format('update salary_adjustments set period = ''2027-06-01'' where id = %L', a), 'already approved', 'a line cannot be moved out of an approved month');
  perform tt.no(format('delete from salary_adjustments where id = %L', a), 'already approved', 'nor deleted from it');
  insert into salary_adjustments(employee_id, period, kind, amount, reason) values ('00000000-0000-0000-0000-000000000004', '2027-06-01', 'bonus', 5, 'x') returning id into a;
  update salary_adjustments set amount = 6 where id = a; delete from salary_adjustments where id = a; get diagnostics n = row_count; perform tt.ok(n = 1, 'an open month is edited as before');
end $$;
reset role;
-- receipt files: a cook who receives goods opens invoice photos but not payment receipts, and only an owner deletes one
update employees set active = true where id = '00000000-0000-0000-0000-000000000003';
update roles set permissions = '{receive_goods}' where id = '00000000-0000-0000-0000-0000000000a3';
create policy "tt delete" on storage.objects for delete to authenticated using (bucket_id = 'invoices' and (private.has_perm('receive_goods') or private.has_perm('manage_suppliers') or private.is_owner()));
insert into storage.objects(bucket_id, name) values ('invoices', 'inv1/1.jpg'), ('invoices', 'inv2/1.jpg'), ('invoices', 'payments/s1/a.pdf');
set local role authenticated;
do $$ declare n int; begin
  perform tt.be(4); perform tt.ok((select array_agg(name order by name) = '{inv1/1.jpg,inv2/1.jpg}' from storage.objects where bucket_id = 'invoices'), 'goods receiver sees invoice photos, not payment receipts');
  perform tt.be(3); perform tt.ok((select count(*) = 3 from storage.objects where bucket_id = 'invoices'), 'stock keeper still sees all three');
  delete from storage.objects where bucket_id = 'invoices' and name <> 'inv2/1.jpg'; get diagnostics n = row_count; perform tt.ok(n = 1, 'stock keeper deletes an invoice photo as before, not a payment receipt');
  perform tt.be(2); delete from storage.objects where name like 'payments/%'; get diagnostics n = row_count; perform tt.ok(n = 0, 'neither does HR');
  perform tt.be(1); delete from storage.objects where name like 'payments/%'; get diagnostics n = row_count; perform tt.ok(n = 1, 'the owner can');
end $$;
reset role; set local role anon;
do $$ begin perform tt.no('select payroll_month(''2026-10-01'')', 'permission denied', 'a visitor cannot call it at all'); exception when others then if sqlerrm like '%tt%' then null; else raise; end if; end $$;
rollback;
