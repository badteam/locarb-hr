-- Rollback of 20261229_legal_view_permission.sql (deletes no data except the forms' new rows stay)
update public.roles set permissions = array(select p from unnest(permissions) p where p not in ('legal_view','legal_forms'));
do $$
declare t text;
begin
  foreach t in array array['legal_analyses','legal_cases','legal_comments','legal_events','legal_files','legal_lawyers',
                           'legal_owner_notes','legal_payments','legal_reminders','legal_settings','resignations'] loop
    execute format('drop policy if exists "legal_view read" on public.%I', t);
  end loop;
end $$;
drop policy if exists "legal_forms read" on public.legal_forms;
drop policy if exists "legal_forms add" on public.legal_forms;
drop policy if exists "legal_forms edit own" on public.legal_forms;
drop policy if exists "legal_view read files" on storage.objects;
drop policy if exists "legal_view read resignation signatures" on storage.objects;
create or replace function public.legal_owners()
 returns table(id uuid, full_name text)
 language sql stable security definer set search_path to 'public'
as $function$
  select e.id, e.full_name from public.employees e
  where private.is_owner() and e.app_role = 'admin' and e.active order by e.full_name $function$;
delete from public.permission_catalog where key in ('legal_view','legal_forms');
