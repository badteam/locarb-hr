-- 10 Dec 2026 (applied live): «تجربة النظام الجديد» gets a real permission instead of the exact role name «كول سنتر».
-- Why: Adham's role is «مسؤول المخزون + كول سنتر», so the menu (role_name === 'كول سنتر') hid the page from him,
-- and the roles page had no permission to tick for it.
-- Backups: private.roles_bak_20261210, private.bak20261210_app_test_role.

insert into public.permission_catalog(app, key, label, sort_order)
select 'apptest', 'app_test', 'تجربة النظام الجديد: تنفيذ سيناريوهات تجربة تطبيق الاشتراكات', 50
where not exists (select 1 from public.permission_catalog where key = 'app_test');

-- call-centre roles get it
update public.roles set permissions = array_append(permissions, 'app_test')
 where id in ('9a780840-85c6-4e32-8c4b-03a947a0b25e',  -- مسؤول المخزون + كول سنتر
              'b22ff674-e077-4162-841d-1ab4a9ace490')  -- كول سنتر
   and not ('app_test' = any(permissions));

create or replace function private.app_test_role()
 returns text language sql stable security definer set search_path to 'public'
as $function$
  select case
    when private.is_owner() then 'admin'
    when exists (select 1 from app_test_testers t join employees e on e.id = t.employee_id
                 where e.user_id = auth.uid() and e.active) then 'tester'
    when private.has_perm('app_test') then 'tester'
  end
$function$;
