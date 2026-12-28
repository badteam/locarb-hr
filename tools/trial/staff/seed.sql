-- Invented people and amounts. Day = today in Kuwait.
insert into permission_catalog(key, label) select k, k from unnest('{manage_employees,view_employees,manage_payroll,view_attendance,manage_attendance}'::text[]) k;
insert into roles(id, name, permissions, branch_scope) values
 ('00000000-0000-4000-8000-0000000000a1', 'مدير فرع', '{view_employees,view_attendance}', 'own'), ('00000000-0000-4000-8000-0000000000a3', 'موظف', '{}', 'own');
insert into branches(id, name, name_en, latitude, longitude) values ('00000000-0000-4000-8000-0000000000b1', 'فرع التجربة', 'Trial branch', 29.3, 48), ('00000000-0000-4000-8000-0000000000b2', 'الفرع الثاني', 'Second branch', 29.2, 48.1);
insert into leave_types(name) values ('سنوية');
insert into employees(id, user_id, full_name, name_en, job_title, app_role, role_id, branch_id, hire_date, leave_balance, civil_id, nationality, personal_pic_path)
 select ('00000000-0000-4000-8000-0000000000' || n)::uuid, ('00000000-0000-4000-9000-0000000000' || n)::uuid, a, e, j, r::app_role, role::uuid, ('00000000-0000-4000-8000-0000000000' || b)::uuid, h::date, lb, '000000000000', 'تجربة', case when n <> '01' then 'demo/' || n || '.jpg' end from (values
 ('01', 'مالك التجربة', 'Trial Owner', 'مالك', 'admin', null, 'b1', '2015-01-01', 0),
 ('02', 'مدير التجربة', 'Trial Manager', 'مدير فرع', 'employee', '00000000-0000-4000-8000-0000000000a1', 'b1', '2019-06-01', 14),
 ('04', 'سالم التجريبي', 'Salem Sample', 'شيف', 'employee', '00000000-0000-4000-8000-0000000000a3', 'b1', '2018-03-10', 22.5),
 ('05', 'نورة المثال', 'Noura Example', 'كاشير', 'employee', '00000000-0000-4000-8000-0000000000a3', 'b1', '2023-02-01', 9),
 ('06', 'راشد النموذج', 'Rashed Model', 'سائق', 'employee', '00000000-0000-4000-8000-0000000000a3', 'b1', '2025-01-05', 6),
 ('07', 'مريم الخيال', 'Mariam Fiction', 'مساعد شيف', 'employee', '00000000-0000-4000-8000-0000000000a3', 'b1', '2012-09-01', 41),
 ('08', 'فهد العينة', 'Fahad Specimen', 'كاشير', 'employee', '00000000-0000-4000-8000-0000000000a3', 'b1', null, 12.5),
 ('09', 'هند المكان الثاني', 'Hind Elsewhere', 'كاشير', 'employee', '00000000-0000-4000-8000-0000000000a3', 'b2', '2022-01-01', 5)) v(n, a, e, j, r, role, b, h, lb);
insert into employee_salaries(employee_id, basic_salary) select ('00000000-0000-4000-8000-0000000000' || n)::uuid, s from (values ('02', 450), ('04', 230), ('05', 200), ('06', 180), ('07', 260), ('08', 195), ('09', 200)) v(n, s);
insert into employee_allowances(employee_id, name, amount) values ('00000000-0000-4000-8000-000000000004', 'زياده سنويه', 30), ('00000000-0000-4000-8000-000000000007', 'زياده سنويه', 40), ('00000000-0000-4000-8000-000000000007', 'بدل مواصلات', 25);
insert into legal_settings(id, company_name_ar, company_name_en, cr_number, signatory_name, signatory_title) values (1, 'شركة التجربة', 'Trial Company', '000000', 'مالك التجربة', 'مدير عام');
insert into storage.objects(bucket_id, name) select 'profile-pics', personal_pic_path from employees where personal_pic_path is not null;
-- today: four people punched from their phones. The photos: right person, wrong person, camera refused, and somebody of the other branch
insert into attendance(id, employee_id, branch_id, work_date, check_in_at, check_out_at, inside_geofence, method)
 select ('00000000-0000-4000-8000-0000000001' || n)::uuid, ('00000000-0000-4000-8000-0000000000' || n)::uuid, ('00000000-0000-4000-8000-0000000000' || b)::uuid, (now() at time zone 'Asia/Kuwait')::date, now() - h * interval '1 hour', case when o then now() - interval '20 minutes' end, true, 'app'
 from (values ('04', 'b1', 7, true), ('06', 'b1', 6, false), ('07', 'b1', 5, false), ('09', 'b2', 5, false)) v(n, b, h, o);
insert into storage.objects(bucket_id, name) select 'punch-selfies', '00000000-0000-4000-8000-0000000000' || n || '/demo/' || k || '.jpg' from (values ('04', 'in'), ('04', 'out'), ('06', 'in'), ('09', 'in')) v(n, k);
insert into punch_selfies(attendance_id, employee_id, kind, how, reason, path) select ('00000000-0000-4000-8000-0000000001' || n)::uuid, ('00000000-0000-4000-8000-0000000000' || n)::uuid, k, h, r, case when h <> 'none' then '00000000-0000-4000-8000-0000000000' || n || '/demo/' || k || '.jpg' end
 from (values ('04', 'in', 'live', null), ('04', 'out', 'live', null), ('06', 'in', 'file', null), ('07', 'in', 'none', 'denied'), ('09', 'in', 'live', null)) v(n, k, h, r);
