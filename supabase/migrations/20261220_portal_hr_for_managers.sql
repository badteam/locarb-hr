-- 20 Dec 2026 (Badr): Adham (and 12 other managers) had no HR tile, so no punch in the portal: their role holds
-- portal_access but no HR-app permission. HR (for_staff) is now listed for every portal user, managers too.
-- The portal page sends managers (not owners) to the same staff home (punch, schedule, messages) with their systems under it.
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
              or (m.is_admin and (a.for_staff or exists (select 1 from permission_catalog c where c.app = a.key and c.key = any(m.perms))))
              or (m.is_staff_home and (a.for_staff or exists (
                    select 1 from permission_catalog c where c.app = a.key and c.app <> 'portal' and c.key = any(m.perms)))))
    ), '[]'::json),
    -- owners only: the app keys a regular employee would see, for the "see it as staff" preview
    'staff_keys', case when m.is_owner then coalesce((select json_agg(a.key) from portal_apps a where a.active and a.for_staff), '[]'::json) end
  ) from m
$function$;
