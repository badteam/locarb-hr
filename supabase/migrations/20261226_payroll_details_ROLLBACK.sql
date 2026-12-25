-- the three functions as they were live on 24 Dec 2026, for undoing 20261226_payroll_details.sql
CREATE OR REPLACE FUNCTION private.can_read_attachment(p_name text) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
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

CREATE OR REPLACE FUNCTION public.generate_payslips(p_month date) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'private' AS $function$
declare e record; n int := 0;
begin
  if not private.has_perm('manage_payroll') then raise exception 'not allowed'; end if;
  for e in select id from employees where active loop
    perform private.compute_payslip(e.id, p_month, true);
    n := n + 1;
  end loop;
  return n;
end $function$;

CREATE OR REPLACE FUNCTION public.approve_payslips(p_month date) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'private' AS $function$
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

