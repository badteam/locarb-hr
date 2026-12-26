-- Invented people, suppliers and amounts for the trial page.
insert into permission_catalog(key, label) select k, k from unnest('{manage_employees,view_employees,manage_payroll,supplier_payments,approve_purchases,manage_suppliers,view_reports,manage_inventory,receive_goods,manage_documents,issue_notices,see_money}'::text[]) k;
insert into roles(id, name, permissions) values
 ('00000000-0000-4000-8000-0000000000a1', 'مدير HR', '{manage_employees,view_employees,manage_payroll,supplier_payments,approve_purchases,manage_suppliers,view_reports,manage_documents,issue_notices,see_money}'),
 ('00000000-0000-4000-8000-0000000000a2', 'مسؤول المخزون', '{manage_inventory,manage_suppliers,approve_purchases,receive_goods,see_money}'),
 ('00000000-0000-4000-8000-0000000000a3', 'موظف', '{}');
insert into branches(id, name, name_en, is_central_kitchen) values ('00000000-0000-4000-8000-0000000000b1', 'المطبخ المركزي', 'Central kitchen', true), ('00000000-0000-4000-8000-0000000000b2', 'فرع التجربة', 'Trial branch', false);
insert into document_types(name) values ('البطاقة المدنية'), ('إذن العمل');
insert into employees(id, user_id, full_name, name_en, job_title, app_role, role_id, branch_id, hire_date) select ('00000000-0000-4000-8000-0000000000' || n)::uuid, ('00000000-0000-4000-9000-0000000000' || n)::uuid, a, e, j, r::app_role, role::uuid, ('00000000-0000-4000-8000-0000000000' || b)::uuid, '2025-01-01' from (values
 ('01', 'مالك التجربة', 'Trial Owner', 'مالك', 'admin', null, 'b1'),
 ('02', 'مدير التجربة', 'Trial Manager', 'مدير HR', 'employee', '00000000-0000-4000-8000-0000000000a1', 'b1'),
 ('03', 'أمين التجربة', 'Trial Keeper', 'مسؤول المخزون', 'employee', '00000000-0000-4000-8000-0000000000a2', 'b1'),
 ('04', 'سالم التجريبي', 'Salem Sample', 'شيف', 'employee', '00000000-0000-4000-8000-0000000000a3', 'b1'),
 ('05', 'نورة المثال', 'Noura Example', 'كاشير', 'employee', '00000000-0000-4000-8000-0000000000a3', 'b2'),
 ('06', 'راشد النموذج', 'Rashed Model', 'سائق', 'employee', '00000000-0000-4000-8000-0000000000a3', 'b2'),
 ('07', 'مريم الخيال', 'Mariam Fiction', 'مساعد شيف', 'employee', '00000000-0000-4000-8000-0000000000a3', 'b1'),
 ('08', 'فهد العينة', 'Fahad Specimen', 'كاشير', 'employee', '00000000-0000-4000-8000-0000000000a3', 'b2')) v(n, a, e, j, r, role, b);
insert into employee_salaries(employee_id, basic_salary) select ('00000000-0000-4000-8000-0000000000' || n)::uuid, s from (values ('02', 400), ('03', 300), ('04', 120), ('05', 180), ('06', 200), ('07', 140)) v(n, s);
insert into employee_allowances(employee_id, name, amount) values ('00000000-0000-4000-8000-000000000006', 'زياده سنويه', 10), ('00000000-0000-4000-8000-000000000004', 'بدل سكن', 30);
insert into employee_pay_info(employee_id, pay_method, permit_salary) select ('00000000-0000-4000-8000-0000000000' || n)::uuid, m, p from (values ('02', 'knet', null), ('03', 'knet', 300), ('05', 'knet', 180), ('06', 'cash', 250), ('07', 'cash', null::numeric)) v(n, m, p);
-- attendance: every day but Friday, last month whole and this month up to yesterday
insert into attendance(employee_id, branch_id, work_date, check_in_at, check_out_at, late_minutes)
 select e.id, e.branch_id, d::date, d + interval '6 hours', d + interval '14 hours', case when e.full_name = 'نورة المثال' and extract(day from d) in (3, 9, 12) then 25 when e.full_name = 'سالم التجريبي' and extract(day from d) = 5 then 40 else 0 end
 from employees e, generate_series(date_trunc('month', current_date) - interval '1 month', current_date - 1, interval '1 day') d
 where extract(dow from d) <> 5 and e.full_name not in ('مالك التجربة', 'فهد العينة') and not (e.full_name = 'راشد النموذج' and extract(day from d) in (2, 7, 8));
insert into missed_punches(employee_id, work_date, kind) select '00000000-0000-4000-8000-000000000007', date_trunc('month', current_date)::date + n, 'no_checkout' from generate_series(0, 1) n;
insert into punch_corrections(employee_id, work_date, kind, status) values ('00000000-0000-4000-8000-000000000007', date_trunc('month', current_date)::date + 3, 'missed_checkout', 'approved'), ('00000000-0000-4000-8000-000000000006', date_trunc('month', current_date)::date + 4, 'attended', 'approved'), ('00000000-0000-4000-8000-000000000006', date_trunc('month', current_date)::date + 5, 'missed_checkout', 'rejected');
insert into disciplinary_notices(employee_id, notice_type, title, issued_at) values ('00000000-0000-4000-8000-000000000006', 'warning', 'إنذار تجربة', date_trunc('month', current_date) + interval '12 hours');
insert into staff_kudos(employee_id, name, stars, created_at) values ('00000000-0000-4000-8000-000000000005', 'نورة المثال', 5, date_trunc('month', current_date) + interval '12 hours');
insert into employee_advances(employee_id, amount, monthly, given_at, start_period) values ('00000000-0000-4000-8000-000000000006', 90, 20, (date_trunc('month', current_date) - interval '20 days')::date, (date_trunc('month', current_date) - interval '1 month')::date);

insert into suppliers(id, name, credit_days) values ('00000000-0000-4000-8000-0000000000c1', 'خضار النموذج', 30), ('00000000-0000-4000-8000-0000000000c2', 'ألبان المثال', 30), ('00000000-0000-4000-8000-0000000000c3', 'تغليف التجربة', 30);
insert into purchase_invoices(supplier_id, invoice_no, invoice_date, due_date, branch_id, status, total_due, received_at) select ('00000000-0000-4000-8000-0000000000' || s)::uuid, no, current_date - ago, current_date - ago + 30, '00000000-0000-4000-8000-0000000000b1', 'approved', v, now() - ago * interval '1 day'
 from (values ('c1', 'A-101', 24, 80), ('c1', 'A-102', 18, 70), ('c1', 'A-103', 11, 100), ('c1', 'A-104', 5, 50), ('c2', 'B-201', 20, 45.5), ('c2', 'B-202', 4, 62.25), ('c3', 'C-301', 15, 60), ('c3', 'C-302', 6, 35)) x(s, no, ago, v);
insert into supplier_payments(supplier_id, invoice_id, amount, method, paid_at, created_by) select supplier_id, id, 45.5, 'transfer', current_date - 6, '00000000-0000-4000-8000-000000000002' from purchase_invoices where invoice_no = 'B-201';
-- last month: payslips made and approved, so there is a saved month to go back to
do $$ begin perform set_config('test.uid', '00000000-0000-4000-9000-000000000001', false); perform generate_payslips((date_trunc('month', current_date) - interval '1 month')::date); perform approve_payslips((date_trunc('month', current_date) - interval '1 month')::date); perform set_config('test.uid', '', false); end $$;
