-- 19 Dec 2026 (Badr): the portal becomes every employee's entry point.
-- Today my_portal() lets in only owners and roles with 'portal_access' (management), so 96 regular staff get "no permission".
-- This adds a staff mode behind a switch. Nothing changes for anyone until the switch is moved:
--   off  = as today (staff denied)
--   test = only employees listed in test_ids get the staff home
--   all  = every active employee gets the staff home
-- Staff mode gives no new permission: the staff home shows only apps marked for_staff (HR = punch, schedule, leaves)
-- plus apps the person already holds a permission for. Admin pages keep checking their own app key / permissions.

alter table public.portal_apps add column if not exists for_staff boolean not null default false;
comment on column public.portal_apps.for_staff is 'Shown to every employee in the portal staff home, no permission needed (19 Dec 2026)';
update public.portal_apps set for_staff = true where key = 'hr';

create table if not exists private.portal_rollout (
  id int primary key default 1 check (id = 1),
  staff_mode text not null default 'off' check (staff_mode in ('off', 'test', 'all')),
  test_ids uuid[] not null default '{}',
  updated_at timestamptz not null default now()
);
insert into private.portal_rollout (id) values (1) on conflict (id) do nothing;
revoke all on private.portal_rollout from public, anon, authenticated;

create or replace function public.my_portal()
 returns json
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with me as (
    select e.id as emp_id, e.full_name, e.language, e.app_role = 'admin' as is_owner, e.must_change_password,
           coalesce(r.name, '') as role_name, coalesce(r.permissions, '{}') as perms,
           b.name as branch_name, private.is_keys_admin() as is_keys_admin
      from employees e
      left join roles r on r.id = e.role_id
      left join branches b on b.id = e.branch_id
     where e.user_id = auth.uid() and e.active
  ), m as (
    select me.*,
           (me.is_owner or 'portal_access' = any(me.perms)) as is_admin,
           (not me.is_owner and not ('portal_access' = any(me.perms)) and exists (
              select 1 from private.portal_rollout pr
               where pr.staff_mode = 'all' or (pr.staff_mode = 'test' and me.emp_id = any(pr.test_ids)))) as is_staff_home
      from me
  )
  select json_build_object(
    'full_name', m.full_name,
    'language', m.language,
    'is_owner', m.is_owner,
    'is_keys_admin', m.is_keys_admin,
    'mode', case when m.is_admin then 'admin' when m.is_staff_home then 'staff' else 'none' end,
    'role_name', case when m.is_owner then 'المالك' else m.role_name end,
    'branch_name', m.branch_name,
    'must_change_password', m.must_change_password,
    'allowed', m.is_admin or m.is_staff_home,
    'apps', coalesce((
      select json_agg(json_build_object('key', a.key, 'name', a.name, 'url', a.url, 'icon', a.icon) order by a.sort_order)
        from portal_apps a
       where a.active and (a.key <> 'keys' or m.is_keys_admin)
         and (m.is_owner
              or (m.is_admin and exists (select 1 from permission_catalog c where c.app = a.key and c.key = any(m.perms)))
              or (m.is_staff_home and (a.for_staff or exists (
                    select 1 from permission_catalog c where c.app = a.key and c.app <> 'portal' and c.key = any(m.perms)))))
    ), '[]'::json),
    -- owners only: the app keys a regular employee would see, for the "see it as staff" preview
    'staff_keys', case when m.is_owner then coalesce((select json_agg(a.key) from portal_apps a where a.active and a.for_staff), '[]'::json) end
  ) from m
$function$;
