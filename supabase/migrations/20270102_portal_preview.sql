-- 20270102_portal_preview.sql  (2 Jan 2027, Badr: «لما تقولي شوف الصفحة... نقي كاشير، شوفها كطباخ»)
-- Owners only: see the staff home as a given role sees it (same app rules as my_portal() for staff home).
-- p_role null -> list of roles that have active staff, with a count. Reads only; changes nothing.
-- Rollback: drop function public.portal_preview(uuid);
create or replace function public.portal_preview(p_role uuid default null)
returns json language plpgsql stable security definer set search_path = public, private as $$
declare r roles; is_admin boolean;
begin
  if not private.is_owner() then raise exception 'owners only'; end if;
  if p_role is null then
    return (select coalesce(json_agg(json_build_object('id', x.id, 'name', x.name, 'n', x.n, 'jobs', x.jobs) order by x.n desc), '[]'::json) from (
      select ro.id, ro.name, count(e.id) n, array_remove(array_agg(distinct nullif(trim(e.job_title), '')), null) jobs
        from roles ro join employees e on e.role_id = ro.id and e.active and e.app_role <> 'admin'
       group by ro.id, ro.name) x);
  end if;
  select * into r from roles where id = p_role;
  if r.id is null then return null; end if;
  is_admin := 'portal_access' = any(coalesce(r.permissions, '{}'));
  return json_build_object(
    'full_name', r.name, 'language', 'en', 'is_owner', false, 'preview', true,
    'mode', case when is_admin then 'admin' else 'staff' end, 'role_name', r.name, 'branch_name', null,
    'allowed', true, 'see_money', 'see_money' = any(coalesce(r.permissions, '{}')),
    'apps', coalesce((
      select json_agg(json_build_object('key', a.key, 'name', a.name, 'url', a.url, 'icon', a.icon) order by a.sort_order)
        from portal_apps a
       where a.active and a.key <> 'keys'
         and (a.for_staff or exists (select 1 from permission_catalog c where c.app = a.key and c.app <> 'portal' and c.key <> 'see_money'
                                       and c.key = any(coalesce(r.permissions, '{}'))))
    ), '[]'::json));
end $$;
revoke all on function public.portal_preview(uuid) from public, anon;
grant execute on function public.portal_preview(uuid) to authenticated;
