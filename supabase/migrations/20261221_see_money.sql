-- 21 Dec 2026 (Badr, owner approved): hide money from the central-kitchen chefs (Radi, Shadi, Mustafa).
-- New permission 'see_money' («يشوف الأسعار والتكاليف والمبيعات»). Without it (and not owner) the stock app and the
-- vacuum (pack) pages show no prices, costs, values, totals, sales or margins; the daily work stays the same
-- (branch orders, counts, production runs, receiving goods, vacuum order handling / kitchen / labels).
-- Owners always see everything. Every existing role that works in stock / vacuum gets 'see_money' here, so nobody
-- else loses anything; only the two «شيف المطبخ المركزي» roles are left without it.
-- This is a screen-level hide: the database still sends the money columns (avg_cost, unit_price…) to those users.
--
-- Rollback:
--   update public.roles set permissions = array_remove(permissions, 'see_money');
--   delete from public.permission_catalog where key = 'see_money';
--   re-run the my_portal() from 20261220_portal_hr_for_managers.sql
--   (the screens then treat everyone without see_money as "no money", so roll back the front-end too, or keep the grants).

-- 1. the permission, listed with the stock app in the roles screen
insert into public.permission_catalog(key, label, sort_order, app)
select 'see_money', 'الأسعار والتكاليف والمبيعات (المخزون والفاكيوم)', 6, 'stock'
where not exists (select 1 from public.permission_catalog where key = 'see_money');

-- 2. everyone who sees money today keeps seeing it
update public.roles
   set permissions = array_append(coalesce(permissions, '{}'), 'see_money')
 where coalesce(permissions, '{}') && array['manage_inventory','manage_suppliers','approve_purchases','approve_branch_requests',
         'view_reports','receive_goods','supplier_payments','branch_orders','branch_count','production_run','vacuum_orders',
         'vacuum_products','vacuum_reports','vacuum_support','monitor_alerts']::text[]
   and name not in ('شيف المطبخ المركزي', 'شيف المطبخ المركزي (مؤقت)')
   and not ('see_money' = any(coalesce(permissions, '{}')));

-- 3. my_portal(): same as 20261220_portal_hr_for_managers.sql plus 'see_money' for the static /my pages (vacuum).
--    One more guard: 'see_money' alone never brings in an app tile (c.key <> 'see_money'), so a vacuum-only role
--    that got it above does not suddenly see the stock tile.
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
    'see_money', (m.is_owner or 'see_money' = any(m.perms)),
    'apps', coalesce((
      select json_agg(json_build_object('key', a.key, 'name', a.name, 'url', a.url, 'icon', a.icon) order by a.sort_order)
        from portal_apps a
       where a.active and (a.key <> 'keys' or m.is_keys_admin)
         and (m.is_owner
              or (m.is_admin and (a.for_staff or exists (select 1 from permission_catalog c where c.app = a.key and c.key <> 'see_money' and c.key = any(m.perms))))
              or (m.is_staff_home and (a.for_staff or exists (
                    select 1 from permission_catalog c where c.app = a.key and c.app <> 'portal' and c.key <> 'see_money' and c.key = any(m.perms)))))
    ), '[]'::json),
    -- owners only: the app keys a regular employee would see, for the "see it as staff" preview
    'staff_keys', case when m.is_owner then coalesce((select json_agg(a.key) from portal_apps a where a.active and a.for_staff), '[]'::json) end
  ) from m
$function$;

-- 4. Mustafa joins the full «شيف المطبخ المركزي» role now that stock and vacuum hide money (Badr «نزّلها», 21 Dec).
--    Rollback: back to «شيف المطبخ المركزي (مؤقت)».
update public.employees set role_id = (select id from public.roles where name = 'شيف المطبخ المركزي')
 where id = '5ee04163-aa99-49e8-83bf-5768d259cc23';
