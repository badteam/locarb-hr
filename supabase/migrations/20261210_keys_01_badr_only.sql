-- 20261210_keys_01_badr_only
-- Badr (9 Dec 2026): API keys page + changing any key/secret = Badr only.
-- Other owners (admins) keep everything else in the portal; the keys tile is hidden for them
-- and every key/secret setter refuses them. Keys were never shown (last 4 only); this stops replacing them.

create or replace function private.is_keys_admin()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from employees
                  where user_id = auth.uid() and active and app_role = 'admin'
                    and id = '647fed4b-0b60-4513-85ed-248632e6ffbf')  -- Badr
$$;
revoke all on function private.is_keys_admin() from public;
grant execute on function private.is_keys_admin() to authenticated;

-- swap the owner check for the Badr-only check inside every key/secret function
do $$
declare f record; d text;
begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in
              ('sanad_set_admin_key','sanad_clear_admin_key','sanad_set_tap_key','sanad_mark_rotated',
               'gwallet_key_status','gwallet_set_key','set_app_secret','vacuum_set_secret')
  loop
    d := pg_get_functiondef(f.oid);
    if position('private.is_owner()' in d) = 0 then raise exception 'no owner check in %', f.oid::regprocedure; end if;
    execute replace(d, 'private.is_owner()', 'private.is_keys_admin()');
  end loop;
end $$;

-- portal: tell the page who is the keys admin, and hide the keys tile from everyone else
create or replace function public.my_portal()
 returns json language sql stable security definer set search_path to 'public' as $function$
  with me as (
    select e.full_name, e.app_role = 'admin' as is_owner, e.must_change_password,
           coalesce(r.name, '') as role_name, coalesce(r.permissions, '{}') as perms,
           b.name as branch_name, private.is_keys_admin() as is_keys_admin
      from employees e
      left join roles r on r.id = e.role_id
      left join branches b on b.id = e.branch_id
     where e.user_id = auth.uid() and e.active
  )
  select json_build_object(
    'full_name', me.full_name,
    'is_owner', me.is_owner,
    'is_keys_admin', me.is_keys_admin,
    'role_name', case when me.is_owner then 'المالك' else me.role_name end,
    'branch_name', me.branch_name,
    'must_change_password', me.must_change_password,
    'allowed', me.is_owner or 'portal_access' = any(me.perms),
    'apps', coalesce((
      select json_agg(json_build_object('key', a.key, 'name', a.name, 'url', a.url, 'icon', a.icon) order by a.sort_order)
        from portal_apps a
       where a.active and (a.key <> 'keys' or me.is_keys_admin)
         and (me.is_owner or ('portal_access' = any(me.perms) and exists (
               select 1 from permission_catalog c where c.app = a.key and c.key = any(me.perms))))
    ), '[]'::json)
  ) from me
$function$;

-- ROLLBACK:
-- do $$ declare f record; begin for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
--   where n.nspname='public' and p.proname in ('sanad_set_admin_key','sanad_clear_admin_key','sanad_set_tap_key','sanad_mark_rotated',
--   'gwallet_key_status','gwallet_set_key','set_app_secret','vacuum_set_secret')
--   loop execute replace(pg_get_functiondef(f.oid),'private.is_keys_admin()','private.is_owner()'); end loop; end $$;
-- then restore my_portal without is_keys_admin / the keys filter (previous version in git history).
