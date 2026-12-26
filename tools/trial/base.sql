-- A small copy of the live HR database for tests and for the trial page: only the tables the two parts touch, no data.
-- The functions are word for word the live ones (checked against md5 of prosrc on 24 Dec 2026).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role bypassrls; end if;
end $$;
create schema auth; create schema private; create schema storage;
grant usage on schema public, private, auth, storage to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text, unique (bucket_id, name));
alter table storage.objects enable row level security; grant all on storage.objects to authenticated;
create function storage.foldername(n text) returns text[] language sql immutable as $$ select (string_to_array(n, '/'))[1:array_length(string_to_array(n, '/'), 1) - 1] $$;
create type app_role as enum ('admin', 'employee');

create table roles(id uuid primary key default gen_random_uuid(), name text not null, description text, permissions text[] not null default '{}', branch_scope text not null default 'all', is_system boolean not null default false);
create table branches(id uuid primary key default gen_random_uuid(), name text not null, name_en text, is_central_kitchen boolean not null default false, active boolean not null default true, holds_stock boolean not null default true);
create table shifts(id uuid primary key default gen_random_uuid(), name text);
create table employees(id uuid primary key default gen_random_uuid(), user_id uuid, full_name text not null, phone text, email text, job_title text, app_role app_role not null default 'employee',
  branch_id uuid references branches(id), shift_id uuid, hire_date date, active boolean not null default true, role_id uuid references roles(id), leave_balance numeric(6,2) not null default 0, working_hours numeric(4,2),
  language text not null default 'ar', ot_mode text, ot_rate numeric(8,3), ot_multiplier numeric(5,2), civil_id text, is_driver boolean not null default false, name_ar text, name_en text, created_at timestamptz not null default now());
create table permission_catalog(key text primary key, label text not null, sort_order integer not null default 0, app text not null default 'hr');
create table payroll_settings(id integer primary key default 1 check (id = 1), working_days_per_month numeric(5,2) not null default 26, hours_per_day numeric(4,2) not null default 8, late_deduction_enabled boolean not null default true,
  absence_deduction_enabled boolean not null default true, monthly_leave_accrual numeric(4,2) not null default 2.5, currency text not null default 'د.ك', ot_mode text not null default 'fixed', ot_rate numeric(8,3) not null default 0,
  ot_multiplier numeric(5,2) not null default 1.25, ot_offday_factor numeric(5,2) not null default 1.5, ot_min_minutes integer not null default 30, driver_hours_per_day numeric not null default 10,
  official_grace_minutes integer not null default 10, short_hours_tolerance integer not null default 15);
create table employee_salaries(employee_id uuid primary key references employees(id) on delete cascade, basic_salary numeric(10,3) not null default 0, updated_at timestamptz not null default now());
create table employee_allowances(id uuid primary key default gen_random_uuid(), employee_id uuid not null references employees(id) on delete cascade, name text not null, amount numeric(10,3) not null, active boolean not null default true, created_at timestamptz not null default now());
create table attendance(id uuid primary key default gen_random_uuid(), employee_id uuid not null references employees(id) on delete cascade, branch_id uuid, work_date date not null, check_in_at timestamptz, check_out_at timestamptz, late_minutes integer not null default 0);
create table missed_punches(id uuid primary key default gen_random_uuid(), employee_id uuid not null references employees(id) on delete cascade, work_date date not null, kind text not null, resolved boolean not null default false, created_at timestamptz not null default now());
create table leave_types(id uuid primary key default gen_random_uuid(), name text not null, deducts_balance boolean not null default true, paid boolean not null default true);
create table leave_requests(id uuid primary key default gen_random_uuid(), employee_id uuid not null references employees(id), leave_type_id uuid not null references leave_types(id), start_date date not null, end_date date not null, days numeric(5,2) not null, attachment_path text, status text not null default 'pending');
create table punch_corrections(id uuid primary key default gen_random_uuid(), employee_id uuid not null references employees(id), work_date date not null, kind text not null default 'attended', status text not null default 'pending', attachment_path text);
create table overtime_entries(id uuid primary key default gen_random_uuid(), employee_id uuid not null references employees(id), work_date date not null, minutes integer not null default 0, approved_minutes integer, is_offday boolean not null default false, status text not null default 'pending');
create table disciplinary_notices(id uuid primary key default gen_random_uuid(), employee_id uuid not null references employees(id) on delete cascade, notice_type text not null check (notice_type in ('warning','final_warning','deduction','other')), title text not null, details text,
  deduction_amount numeric(10,3), deduction_period date, issued_by uuid, issued_at timestamptz not null default now(), status text not null default 'pending');
create table staff_kudos(id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), employee_id uuid not null references employees(id), name text not null, amount_kd numeric(8,3), stars integer);
create table payslips(id uuid primary key default gen_random_uuid(), employee_id uuid not null references employees(id) on delete cascade, period date not null, basic_salary numeric(10,3) not null default 0, allowances jsonb not null default '[]', allowances_total numeric(10,3) not null default 0,
  late_minutes integer not null default 0, late_deduction numeric(10,3) not null default 0, absence_days integer not null default 0, absence_deduction numeric(10,3) not null default 0, unpaid_leave_days numeric(5,2) not null default 0, unpaid_leave_deduction numeric(10,3) not null default 0,
  extra_items jsonb not null default '[]', extra_total numeric(10,3) not null default 0, net_salary numeric(10,3) not null default 0, status text not null default 'draft' check (status in ('draft','approved')), approved_at timestamptz, created_at timestamptz not null default now(),
  overtime_total numeric(10,3) not null default 0, legacy_id bigint unique, overtime_minutes integer not null default 0, no_attendance boolean not null default false, unique (employee_id, period));
create table salary_adjustments(id uuid primary key default gen_random_uuid(), employee_id uuid not null references employees(id) on delete cascade, period date not null check (period = date_trunc('month', period::timestamptz)::date), kind text not null check (kind in ('bonus','deduction','overtime')),
  amount numeric(10,3) not null check (amount > 0), reason text, notice_id uuid, created_by uuid references employees(id), legacy_id bigint unique, created_at timestamptz not null default now());
create table notifications(id uuid primary key default gen_random_uuid(), employee_id uuid, for_hr boolean not null default false, title text not null, body text, link text, read_at timestamptz, created_at timestamptz not null default now(), kind text, params jsonb not null default '{}');
create table document_types(id uuid primary key default gen_random_uuid(), name text not null unique, default_remind_days integer not null default 30, sort_order integer not null default 0, scope text not null default 'employee', required boolean not null default false);
create table employee_documents(id uuid primary key default gen_random_uuid(), employee_id uuid not null references employees(id), document_type_id uuid, document_number text, archived boolean not null default false);

create table suppliers(id uuid primary key default gen_random_uuid(), name text not null, phone text, contact_name text, payment_terms text, notes text, active boolean not null default true, created_at timestamptz not null default now(), doc_paths text[] not null default '{}', licence_no text, licence_expiry date,
  contract_expiry date, credit_days integer not null default 0, area text, address text, map_url text, cr_no text, email text, status text not null default 'active', status_reason text, categories text[] not null default '{}', delivery_days integer[] not null default '{}', order_cutoff text, min_order numeric, agreements text, preferred_payment text, internal_unit boolean not null default false, last_alert_stage text);
create table supplier_contacts(id uuid primary key default gen_random_uuid(), supplier_id uuid not null references suppliers(id), role text, name text, phone text, sort_order integer default 0, created_at timestamptz not null default now());
create table supplier_notes(id uuid primary key default gen_random_uuid(), supplier_id uuid not null references suppliers(id), kind text, body text, created_by uuid references employees(id) default null, created_at timestamptz not null default now());
create table supplier_bank(supplier_id uuid primary key references suppliers(id), bank_name text, account_name text, account_no text, iban text, swift text, notes text);
create table purchase_invoices(id uuid primary key default gen_random_uuid(), supplier_id uuid references suppliers(id), supplier_name_read text, invoice_no text, invoice_date date, branch_id uuid not null references branches(id), image_paths text[] not null default '{}', status text not null default 'draft' check (status in ('draft','reading','review','approved','rejected','failed')),
  discount numeric(12,3) not null default 0, total_read numeric(12,3), created_by uuid, created_at timestamptz not null default now(), goods_photo_paths text[] not null default '{}', received_at timestamptz, due_date date,
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','partial','paid')), paid_amount numeric not null default 0, total_due numeric, price_only boolean not null default false);
create table inv_categories(id uuid primary key default gen_random_uuid(), name text, name_en text); create table inv_units(id uuid primary key default gen_random_uuid(), name text, name_en text);
create table inv_items(id uuid primary key default gen_random_uuid(), name_ar text, name_en text, unit_id uuid, category_id uuid);
create table supplier_items(supplier_id uuid, item_id uuid, last_price numeric, pack_factor numeric, last_date date);
create table purchase_invoice_lines(id uuid primary key default gen_random_uuid(), invoice_id uuid not null references purchase_invoices(id) on delete cascade, line_no integer not null default 0, raw_name text, item_id uuid, qty numeric(14,3) not null default 0, unit_text text, unit_price numeric(12,3) not null default 0,
  received_qty numeric, issue text not null default 'none', issue_note text, charge_price numeric, pack_factor numeric not null default 1);

CREATE FUNCTION private.current_employee_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  select id from public.employees where user_id = auth.uid() and active
$function$;
create table supplier_payments(id uuid primary key default gen_random_uuid(), supplier_id uuid not null references suppliers(id), invoice_id uuid references purchase_invoices(id), amount numeric not null check (amount > 0), method text not null default 'cash',
  paid_at date not null default current_date, receipt_path text, note text, created_by uuid references employees(id) default private.current_employee_id(), created_at timestamptz not null default now(),
  constraint supplier_payments_method_check check (method in ('cash','transfer','cheque','knet','other')));

CREATE FUNCTION private.has_perm(p text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  select coalesce((
    select e.app_role = 'admin' or p = any(coalesce(r.permissions, '{}'))
    from employees e left join roles r on r.id = e.role_id
    where e.user_id = auth.uid() and e.active), false)
$function$;
CREATE FUNCTION private.perm_on_branch(p text, b uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  select coalesce((
    select e.app_role = 'admin'
        or (p = any(coalesce(r.permissions, '{}')) and (r.branch_scope = 'all' or e.branch_id = b))
    from employees e left join roles r on r.id = e.role_id
    where e.user_id = auth.uid() and e.active), false)
$function$;
CREATE FUNCTION private.is_owner() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  select coalesce((select app_role = 'admin' from employees where user_id = auth.uid() and active), false)
$function$;
CREATE FUNCTION private.is_hr() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  select private.has_perm('manage_employees')
$function$;
CREATE FUNCTION private.is_staff() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$ select exists (select 1 from employees where user_id = auth.uid()) $function$;
CREATE FUNCTION private.inv_reader() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  select private.has_perm('manage_inventory') or private.has_perm('manage_suppliers') or private.has_perm('approve_purchases')
      or private.has_perm('approve_branch_requests') or private.has_perm('view_reports')
      or private.has_perm('receive_goods') or private.has_perm('supplier_payments')
$function$;
CREATE FUNCTION private.can_read_attachment(p_name text) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
declare me uuid := private.current_employee_id();
begin
  if me is null then return false; end if;
  if split_part(p_name, '/', 2) = me::text then return true; end if;
  if private.is_hr() then return true; end if;
  if exists (select 1 from leave_requests where attachment_path = p_name)
     or exists (select 1 from punch_corrections where attachment_path = p_name) then
    return exists (select 1 from leave_requests lr join employees e on e.id = lr.employee_id
                   where lr.attachment_path = p_name and private.perm_on_branch('approve_leaves', e.branch_id))
        or exists (select 1 from punch_corrections pc join employees e on e.id = pc.employee_id
                   where pc.attachment_path = p_name and private.perm_on_branch('manage_attendance', e.branch_id));
  end if;
  return private.has_perm('manage_documents') or private.has_perm('manage_branch_docs') or private.has_perm('manage_suppliers');
end $function$;
CREATE FUNCTION private.refresh_payment_status(p_invoice uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
declare v_paid numeric; v_due numeric;
begin
  select coalesce(sum(amount),0) into v_paid from supplier_payments where invoice_id = p_invoice;
  select total_due into v_due from purchase_invoices where id = p_invoice;
  update purchase_invoices set paid_amount = v_paid,
    payment_status = case when v_paid <= 0 then 'unpaid'
                          when v_paid >= coalesce(v_due,0) - 0.0005 then 'paid' else 'partial' end
  where id = p_invoice;
end $function$;
CREATE FUNCTION private.supplier_payment_sync() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
begin
  if tg_op in ('UPDATE','DELETE') and old.invoice_id is not null then perform private.refresh_payment_status(old.invoice_id); end if;
  if tg_op in ('INSERT','UPDATE') and new.invoice_id is not null then perform private.refresh_payment_status(new.invoice_id); end if;
  return null;
end $function$;
create trigger t_supplier_payment_sync after insert or delete or update on supplier_payments for each row execute function private.supplier_payment_sync();

CREATE FUNCTION private.daily_hours(e employees, s payroll_settings) RETURNS numeric LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp' AS $function$
  select coalesce(e.working_hours, case when e.is_driver then s.driver_hours_per_day else s.hours_per_day end, 9) $function$;
CREATE FUNCTION private.overtime_amount(p_emp uuid, p_minutes integer, p_offday boolean) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  select round(
    (p_minutes / 60.0) *
    (case coalesce(e.ot_mode, s.ot_mode)
       when 'fixed' then coalesce(e.ot_rate, s.ot_rate)
       else coalesce((select basic_salary from employee_salaries where employee_id = e.id), 0)
            / nullif(s.working_days_per_month, 0) / nullif(private.daily_hours(e, s), 0)
            * coalesce(e.ot_multiplier, s.ot_multiplier) end)
    * (case when p_offday then s.ot_offday_factor else 1 end), 3)
  from employees e, payroll_settings s where e.id = p_emp and s.id = 1
$function$;
CREATE FUNCTION private.payslip_totals() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
begin
  new.extra_total := coalesce((select sum((x->>'amount')::numeric) from jsonb_array_elements(new.extra_items) x), 0);
  new.allowances_total := coalesce((select sum((x->>'amount')::numeric) from jsonb_array_elements(new.allowances) x), 0);
  new.net_salary := round(new.basic_salary + new.allowances_total + new.overtime_total - new.late_deduction - new.absence_deduction - new.unpaid_leave_deduction + new.extra_total, 3);
  return new;
end $function$;
create trigger trg_payslip_totals before insert or update on payslips for each row execute function private.payslip_totals();
CREATE FUNCTION private.guard_adjustment_locked() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
declare emp uuid := coalesce(new.employee_id, old.employee_id); per date := coalesce(new.period, old.period);
begin
  if exists (select 1 from payslips where employee_id = emp and period = per and status = 'approved') then
    raise exception 'payslip already approved for this month';
  end if;
  return coalesce(new, old);
end $function$;
create trigger trg_adjustment_locked before insert or delete or update on salary_adjustments for each row execute function private.guard_adjustment_locked();
CREATE OR REPLACE FUNCTION private.compute_payslip(p_emp uuid, p_month date, p_create boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
declare
  s payroll_settings; e employees; m_start date := date_trunc('month', p_month)::date;
  m_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  last_day date; basic numeric; daily numeric; per_min numeric; late int; worked int; unpaid numeric; paid_leave numeric;
  expected int; absent int; allow jsonb; extras jsonb; ot numeric; ot_min int;
  first_punch date; cnt_start date; leave_in_window numeric; no_att boolean;
begin
  select * into e from employees where id = p_emp;
  if e.id is null or not e.active then return; end if;
  if exists (select 1 from payslips where employee_id = e.id and period = m_start and status = 'approved') then return; end if;
  if not p_create and not exists (select 1 from payslips where employee_id = e.id and period = m_start) then return; end if;
  select * into s from payroll_settings where id = 1;
  last_day := least(m_end, (now() at time zone 'Asia/Kuwait')::date);
  select coalesce((select basic_salary from employee_salaries where employee_id = e.id), 0) into basic;
  daily := basic / nullif(s.working_days_per_month, 0);
  per_min := daily / nullif(private.daily_hours(e, s) * 60, 0);

  select min(work_date) into first_punch from attendance where employee_id = e.id;
  no_att := first_punch is null;
  cnt_start := greatest(m_start, coalesce(e.hire_date, m_start), coalesce(first_punch, m_start));

  select coalesce(sum(late_minutes),0) into late
    from attendance where employee_id = e.id and work_date between m_start and last_day;
  select count(distinct work_date) into worked
    from attendance where employee_id = e.id and work_date between cnt_start and last_day
      and (check_out_at is null or check_out_at - check_in_at >= interval '30 minutes');

  select coalesce(sum(case when not lt.paid then x.d else 0 end),0), coalesce(sum(case when lt.paid then x.d else 0 end),0),
         coalesce(sum(x.dw),0)
    into unpaid, paid_leave, leave_in_window
    from leave_requests lr join leave_types lt on lt.id = lr.leave_type_id
    cross join lateral (select
        lr.days * (least(lr.end_date, last_day) - greatest(lr.start_date, m_start) + 1)::numeric / nullif(lr.end_date - lr.start_date + 1, 0) as d,
        lr.days * greatest(0, least(lr.end_date, last_day) - greatest(lr.start_date, cnt_start) + 1)::numeric / nullif(lr.end_date - lr.start_date + 1, 0) as dw) x
    where lr.employee_id = e.id and lr.status = 'approved' and lr.start_date <= last_day and lr.end_date >= m_start;
  unpaid := round(unpaid, 2); paid_leave := round(paid_leave, 2);

  if no_att or cnt_start > last_day then
    expected := 0;
  else
    expected := round(s.working_days_per_month * ((last_day - cnt_start + 1)::numeric / (m_end - m_start + 1)));
  end if;
  absent := greatest(0, expected - worked - ceil(leave_in_window)::int);

  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'amount', amount)), '[]') into allow
    from employee_allowances where employee_id = e.id and active;
  select coalesce(jsonb_agg(jsonb_build_object('name', case kind when 'bonus' then 'مكافأة' else 'خصم' end || coalesce(': ' || reason, ''),
                                               'amount', case kind when 'deduction' then -amount else amount end)), '[]')
    into extras from salary_adjustments where employee_id = e.id and period = m_start and kind in ('bonus','deduction');
  select coalesce(sum(private.overtime_amount(e.id, approved_minutes, is_offday)),0), coalesce(sum(approved_minutes),0)
    into ot, ot_min from overtime_entries where employee_id = e.id and status = 'approved' and work_date between m_start and m_end;
  insert into payslips(employee_id, period, basic_salary, allowances, overtime_total, overtime_minutes, late_minutes, late_deduction, absence_days, absence_deduction, unpaid_leave_days, unpaid_leave_deduction, extra_items, no_attendance)
  values (e.id, m_start, basic, allow, ot, ot_min, late,
          case when s.late_deduction_enabled then round(coalesce(late * per_min,0), 3) else 0 end,
          absent,
          case when s.absence_deduction_enabled then round(coalesce(absent * daily,0), 3) else 0 end,
          unpaid, round(coalesce(unpaid * daily,0), 3), extras, no_att)
  on conflict (employee_id, period) do update set
    basic_salary = excluded.basic_salary, allowances = excluded.allowances, overtime_total = excluded.overtime_total, overtime_minutes = excluded.overtime_minutes,
    late_minutes = excluded.late_minutes, late_deduction = excluded.late_deduction,
    absence_days = excluded.absence_days, absence_deduction = excluded.absence_deduction,
    unpaid_leave_days = excluded.unpaid_leave_days, unpaid_leave_deduction = excluded.unpaid_leave_deduction,
    extra_items = excluded.extra_items, no_attendance = excluded.no_attendance
  where payslips.status <> 'approved';
end $function$;
CREATE FUNCTION private.refresh_draft_payslip() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'private' AS $function$
declare emp uuid; d date; d2 date;
begin
  if tg_table_name in ('overtime_entries', 'attendance') then
    emp := coalesce(new.employee_id, old.employee_id); d := coalesce(new.work_date, old.work_date);
  elsif tg_table_name = 'salary_adjustments' then
    emp := coalesce(new.employee_id, old.employee_id); d := coalesce(new.period, old.period);
  elsif tg_table_name = 'leave_requests' then
    emp := new.employee_id; d := new.start_date; d2 := new.end_date;
  else
    emp := coalesce(new.employee_id, old.employee_id); d := (now() at time zone 'Asia/Kuwait')::date;
  end if;
  perform private.compute_payslip(emp, d, false);
  if d2 is not null and date_trunc('month', d2) <> date_trunc('month', d) then
    perform private.compute_payslip(emp, d2, false);
  end if;
  return null;
end $function$;
create trigger trg_ps_adjust after insert or delete or update on salary_adjustments for each row execute function private.refresh_draft_payslip();
create trigger trg_ps_salary after insert or update on employee_salaries for each row execute function private.refresh_draft_payslip();
create trigger trg_ps_att after insert or delete or update on attendance for each row execute function private.refresh_draft_payslip();
CREATE FUNCTION private.refresh_all_drafts() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'private' AS $function$
declare r record;
begin
  for r in select employee_id, period from payslips where status = 'draft' loop
    perform private.compute_payslip(r.employee_id, r.period, false);
  end loop;
  return null;
end $function$;
create trigger trg_ps_settings after update on payroll_settings for each row execute function private.refresh_all_drafts();
CREATE FUNCTION public.generate_payslips(p_month date) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'private' AS $function$
declare e record; n int := 0;
begin
  if not private.has_perm('manage_payroll') then raise exception 'not allowed'; end if;
  for e in select id from employees where active loop
    perform private.compute_payslip(e.id, p_month, true);
    n := n + 1;
  end loop;
  return n;
end $function$;
CREATE FUNCTION public.approve_payslips(p_month date) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'private' AS $function$
declare n int;
begin
  if not private.has_perm('manage_payroll') then raise exception 'not allowed'; end if;
  with u as (
    update payslips set status = 'approved', approved_at = now()
    where period = date_trunc('month', p_month)::date and status = 'draft' returning employee_id)
  insert into notifications(employee_id, title, body, link, kind, params)
  select employee_id, 'كشف راتبك جاهز', 'كشف راتب ' || to_char(p_month, 'MM/YYYY'), '/payslips', 'payslip_ready', jsonb_build_object('month', to_char(p_month, 'MM/YYYY')) from u;
  get diagnostics n = row_count;
  return n;
end $function$;
CREATE FUNCTION public.supplier_statement(p_supplier uuid) RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
declare r json;
begin
  if not (private.has_perm('supplier_payments') or private.has_perm('approve_purchases') or private.has_perm('view_reports')) then
    raise exception 'not allowed';
  end if;
  select json_build_object(
    'invoiced', coalesce((select sum(total_due) from purchase_invoices where supplier_id = p_supplier and status = 'approved'),0),
    'paid', coalesce((select sum(amount) from supplier_payments where supplier_id = p_supplier),0),
    'overdue', coalesce((select sum(total_due - paid_amount) from purchase_invoices where supplier_id = p_supplier and status = 'approved'
                          and payment_status <> 'paid' and due_date < current_date),0),
    'free_value', coalesce((select sum(coalesce(l.received_qty,l.qty) * l.unit_price) from purchase_invoice_lines l join purchase_invoices i on i.id = l.invoice_id
                          where i.supplier_id = p_supplier and i.status = 'approved' and l.issue = 'free'),0),
    'rows', coalesce((select json_agg(x order by x.d, x.kind desc) from (
        select 'invoice' kind, id, coalesce(invoice_date, created_at::date) d, invoice_no ref, total_due debit, 0::numeric credit,
               due_date, payment_status, paid_amount
          from purchase_invoices where supplier_id = p_supplier and status = 'approved'
        union all
        select 'payment', id, paid_at, coalesce(note,''), 0, amount, null, method, null
          from supplier_payments where supplier_id = p_supplier) x), '[]'::json)
  ) into r;
  return r;
end $function$;
CREATE FUNCTION public.supplier_profile(p_supplier uuid, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date) RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
declare f date := coalesce(p_from, '2000-01-01'); t date := coalesce(p_to, '2100-01-01'); r json; can_money boolean;
begin
  if not private.inv_reader() then raise exception 'not allowed'; end if;
  can_money := private.is_owner() or private.has_perm('supplier_payments') or private.has_perm('approve_purchases') or private.has_perm('view_reports');
  with inv as (
    select i.*, coalesce(i.invoice_date, i.created_at::date) d from purchase_invoices i
    where i.supplier_id = p_supplier and i.status <> 'rejected'),
  invp as (select * from inv where d between f and t),
  ln as (
    select l.*, invp.d, invp.invoice_no, invp.id inv_id, it.name_ar item_name, u.name unit, c.name category,
      coalesce(l.received_qty, l.qty) rq,
      coalesce(l.received_qty, l.qty) * case when l.issue = 'free' then 0 else coalesce(l.charge_price, l.unit_price) end payable
    from purchase_invoice_lines l join invp on invp.id = l.invoice_id
    left join inv_items it on it.id = l.item_id left join inv_units u on u.id = it.unit_id left join inv_categories c on c.id = it.category_id),
  alllines as (select l.issue, l.qty, l.received_qty, l.unit_price from purchase_invoice_lines l join inv on inv.id = l.invoice_id where inv.received_at is not null or inv.status = 'approved'),
  q as (select count(*) n,
          count(*) filter (where issue in ('short','return')) bad,
          count(*) filter (where issue in ('free','discount')) soft from alllines)
  select json_build_object(
    'can_money', can_money,
    'period', json_build_object('from', p_from, 'to', p_to),
    'kpi', json_build_object(
      'purchased', case when can_money then (select round(coalesce(sum(coalesce(total_due, 0)),0),3) from invp where status = 'approved') end,
      'invoices', (select count(*) from invp),
      'open_invoices', (select count(*) from invp where status <> 'approved'),
      'paid', case when can_money then (select round(coalesce(sum(amount),0),3) from supplier_payments where supplier_id = p_supplier and paid_at between f and t) end,
      'balance', case when can_money then (select round(coalesce(sum(total_due),0),3) from inv where status = 'approved') - (select coalesce(sum(amount),0) from supplier_payments where supplier_id = p_supplier) end,
      'overdue', case when can_money then (select round(coalesce(sum(total_due - paid_amount),0),3) from inv where status = 'approved' and payment_status <> 'paid' and due_date < current_date) end,
      'first_invoice', (select min(d) from inv), 'last_invoice', (select max(d) from inv),
      'items_count', (select count(distinct item_id) from ln)),
    'issues', (select json_build_object(
      'lines', count(*),
      'short', count(*) filter (where issue = 'short'), 'return', count(*) filter (where issue = 'return'),
      'free', count(*) filter (where issue = 'free'), 'discount', count(*) filter (where issue = 'discount'),
      'value_not_paid', round(coalesce(sum(qty * unit_price - payable) filter (where issue <> 'none'),0),3)) from ln),
    'rating', (select case when n >= 5 then greatest(1, least(5, round(5 - 8 * (bad + 0.5 * soft)::numeric / n, 1))) end from q),
    'rating_lines', (select n from q),
    'categories_auto', '[]'::json, 'items', '[]'::json, 'lines', '[]'::json,   -- goods are left out of the copy
    'invoices', (select coalesce(json_agg(json_build_object('id', id, 'd', d, 'no', invoice_no, 'status', status, 'received_at', received_at,
        'total', case when can_money then total_due end, 'paid', case when can_money then paid_amount end, 'payment_status', payment_status, 'due_date', due_date,
        'photos', image_paths, 'goods', goods_photo_paths,
        'lines', (select count(*) from purchase_invoice_lines where invoice_id = invp.id)) order by d desc), '[]') from invp),
    'payments', case when can_money then (select coalesce(json_agg(json_build_object('id', p.id, 'd', p.paid_at, 'amount', p.amount, 'method', p.method, 'note', p.note,
        'receipt', p.receipt_path, 'invoice_no', i.invoice_no) order by p.paid_at desc), '[]')
        from supplier_payments p left join purchase_invoices i on i.id = p.invoice_id where p.supplier_id = p_supplier and p.paid_at between f and t) else '[]'::json end
  ) into r;
  return r;
end $function$;
create function public.my_access() returns json language sql stable security definer set search_path to 'public' as $$
  select json_build_object('employee', to_json(e), 'branch_name', b.name, 'role_name', case when e.app_role = 'admin' then 'المالك' else r.name end, 'is_owner', e.app_role = 'admin',
    'branch_scope', case when e.app_role = 'admin' then 'all' else coalesce(r.branch_scope, 'own') end,
    'permissions', case when e.app_role = 'admin' then (select array_agg(key) from permission_catalog) else coalesce(r.permissions, '{}') end, 'shift', null, 'daily_hours', 8)
  from employees e left join roles r on r.id = e.role_id left join branches b on b.id = e.branch_id where e.user_id = auth.uid() and e.active $$;

-- the live rules on who reads and writes
do $$ declare t text; begin foreach t in array array['employees','roles','branches','employee_salaries','employee_allowances','salary_adjustments','payslips','payroll_settings','attendance','missed_punches','disciplinary_notices','staff_kudos','suppliers','supplier_payments','purchase_invoices','document_types'] loop
  execute format('alter table %I enable row level security', t); end loop; end $$;
create policy a on employees for select to authenticated using ((user_id = auth.uid()) or private.perm_on_branch('view_employees', branch_id) or private.is_hr());
create policy a on roles for select to authenticated using (private.is_staff()); create policy a on branches for select to authenticated using (private.is_staff());
create policy "payroll manage salary" on employee_salaries for all to authenticated using (private.has_perm('manage_payroll')) with check (private.has_perm('manage_payroll'));
create policy "read salary" on employee_salaries for select to authenticated using (employee_id = private.current_employee_id() or private.has_perm('manage_payroll'));
create policy "payroll manage allowances" on employee_allowances for all to authenticated using (private.has_perm('manage_payroll')) with check (private.has_perm('manage_payroll'));
create policy "payroll manage adjustments" on salary_adjustments for all to authenticated using (private.has_perm('manage_payroll')) with check (private.has_perm('manage_payroll'));
create policy "read adjustments" on salary_adjustments for select to authenticated using (employee_id = private.current_employee_id() or private.has_perm('manage_payroll'));
create policy "payroll edit payslips" on payslips for update to authenticated using (private.has_perm('manage_payroll')) with check (private.has_perm('manage_payroll'));
create policy "payroll delete payslips" on payslips for delete to authenticated using (private.has_perm('manage_payroll') and status = 'draft');
create policy "read payslips" on payslips for select to authenticated using ((employee_id = private.current_employee_id() and status = 'approved') or private.has_perm('manage_payroll'));
create policy "payroll edit settings" on payroll_settings for update to authenticated using (private.has_perm('manage_payroll')) with check (private.has_perm('manage_payroll'));
create policy "read payroll settings" on payroll_settings for select to authenticated using (private.is_staff());
create policy "read notices" on disciplinary_notices for select to authenticated using (employee_id = private.current_employee_id() or private.has_perm('issue_notices'));
create policy "manage suppliers" on suppliers for all to authenticated using (private.has_perm('manage_suppliers')) with check (private.has_perm('manage_suppliers'));
create policy "read suppliers" on suppliers for select to authenticated using (private.inv_reader());
create policy "payments manage" on supplier_payments using (private.has_perm('supplier_payments')) with check (private.has_perm('supplier_payments'));
create policy "payments read" on supplier_payments for select using (private.has_perm('approve_purchases') or private.has_perm('view_reports'));
create policy "read invoices" on purchase_invoices for select to authenticated using (private.has_perm('manage_suppliers') or private.has_perm('approve_purchases') or private.has_perm('view_reports'));
create policy "read doc types" on document_types for select to authenticated using (private.is_staff());
create policy "attachments read" on storage.objects for select using (bucket_id = 'attachments' and private.can_read_attachment(name));
create policy "attachments upload" on storage.objects for insert with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = 'u' and (storage.foldername(name))[2] = (private.current_employee_id())::text);
create policy "invoices read" on storage.objects for select to authenticated using (bucket_id = 'invoices' and (private.has_perm('manage_suppliers') or private.has_perm('approve_purchases') or private.has_perm('view_reports')));
create policy "invoices read receiver" on storage.objects for select using (bucket_id = 'invoices' and (private.has_perm('receive_goods') or private.has_perm('supplier_payments')));
create policy "invoices upload receiver" on storage.objects for insert with check (bucket_id = 'invoices' and (private.has_perm('receive_goods') or private.has_perm('supplier_payments')));
insert into payroll_settings(id) values (1);
