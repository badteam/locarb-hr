-- 21 Dec 2026 (Badr): owners' phones ring only for what matters. Applied live 21 Dec on Badr's «نزّله».
-- Everything still shows in the alerts center (/my/alerts/) and the HR notifications page; only the phone push is skipped.
-- The sorting rules match cat() in vps/my/alerts/index.html. Staff and managers are not touched (owners = app_role 'admin').
-- Rollback: re-run the previous push_targets (kept below the change as push_targets_bak_20261221).

create or replace function private.notif_category(p_link text, p_title text, p_kind text, p_params jsonb)
returns text language sql immutable as $$
  select case
    when coalesce(p_title,'') ~ '^(فرق في استلام|نقص عند استلام)' then 'receiving'
    when left(coalesce(p_title,''),1) = '⚠' or coalesce(p_title,'') like 'تنبيه مخزون%'
      or coalesce(p_link,'') like '/inventory/movements%' or coalesce(p_link,'') like '/inventory/monitor%' then 'monitor'
    when coalesce(p_link,'') like '%/my/refunds%' then 'money'
    when coalesce(p_kind,'') = 'message' or coalesce(p_link,'') like '%/my/council%' or coalesce(p_title,'') like 'مجلس الشركاء%' then 'council'
    when coalesce(p_params->>'source','') in ('meals','vacuum') or coalesce(p_link,'') ~ '/my/(vacuum|pastry|quotes|meals)'
      or coalesce(p_title,'') like 'تغيّر أسعار%' then 'sales'
    when coalesce(p_link,'') like '/inventory/invoices%' then 'invoices'
    when coalesce(p_link,'') like '/inventory%' then 'orders'
    when coalesce(p_link,'') like '/fleet%' then 'fleet'
    when coalesce(p_link,'') ~ '^/(attendance|corrections|roster|overtime)' or coalesce(p_kind,'') ~ '^(missed_|correction_|shift_|roster_)' then 'attendance'
    when coalesce(p_link,'') ~ '^/(employees|documents|leaves|cvs|payroll|notices|transactions|branch)'
      or coalesce(p_kind,'') ~ '^(doc_|photo_|leave_|cv_|skills_|payslip|notice)' then 'staff'
    else 'other' end
$$;

-- which kinds still ring an owner's phone (Badr can change a row any time, no code change)
create table if not exists private.owner_push_categories (category text primary key, ring boolean not null default true);
insert into private.owner_push_categories(category, ring) values
  ('receiving', true), ('monitor', false), ('money', true), ('council', true), ('sales', true),
  ('orders', false), ('invoices', false), ('staff', false), ('fleet', false), ('attendance', false), ('other', true)
on conflict (category) do nothing;

do $$ begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = 'push_targets_bak_20261221') then
    execute replace(pg_get_functiondef('public.push_targets(uuid[])'::regprocedure), 'public.push_targets(', 'private.push_targets_bak_20261221(');
  end if;
end $$;

create or replace function public.push_targets(p_ids uuid[])
returns table(notification_id uuid, subscription_id uuid, endpoint text, p256dh text, auth text, lang text, kind text, params jsonb, title text, body text, link text)
language sql stable security definer set search_path = public, private as $$
  with n as (select * from notifications where id = any(p_ids)),
  rcpt as (
    select n.id as nid, n.employee_id as emp, false as admin from n where n.employee_id is not null
    union
    select n.id, e.id, true from n join employees e on e.active
      left join roles r on r.id = e.role_id
    where n.employee_id is null
      and coalesce(n.link, '') ~ '^/(attendance|employees|corrections|documents|leaves|overtime|inventory|branch|transactions|maintenance|smart-upload|dashboard|payroll|notices|roster|cvs)'
      and ((n.for_hr and (e.app_role = 'admin' or 'manage_documents' = any(coalesce(r.permissions, '{}'))))
        or (n.audience_perm is not null and (e.app_role = 'admin' or n.audience_perm = any(coalesce(r.permissions, '{}'))))))
  select n.id, s.id, s.endpoint, s.p256dh, s.auth, coalesce(e.language, 'ar'), n.kind, n.params, n.title, n.body, n.link
  from rcpt join n on n.id = rcpt.nid
  join employees e on e.id = rcpt.emp
  join push_subscriptions s on s.employee_id = rcpt.emp and (not rcpt.admin or s.admin_alerts)
   and (s.app = 'portal' or not exists (
         select 1 from push_subscriptions p
          where p.employee_id = rcpt.emp and p.app = 'portal' and p.failures < 3 and (not rcpt.admin or p.admin_alerts)))
  -- owners: skip the phone for kinds that only show in the alerts center
  where e.app_role <> 'admin'
     or coalesce((select c.ring from private.owner_push_categories c
                   where c.category = private.notif_category(n.link, n.title, n.kind, n.params)), true)
$$;
