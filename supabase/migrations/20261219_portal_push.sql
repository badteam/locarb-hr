-- 19 Dec 2026 (Badr, «ابدأ بالخطوة 1»): phone notifications move to the portal (locarbkw.com/my), so staff install one icon.
-- The HR app's push keeps working. A person who turned notifications on in the portal gets each notification there only
-- (no double alerts); while their portal subscription is failing (3+ failures) or absent, the HR app's subscriptions still get it.
-- No change for anyone until they turn notifications on in the portal.

alter table public.push_subscriptions add column if not exists app text not null default 'hr';
alter table public.push_subscriptions drop constraint if exists push_subscriptions_app_check;
alter table public.push_subscriptions add constraint push_subscriptions_app_check check (app in ('hr', 'portal'));

-- the portal's own save: same rules as save_push_subscription, marks the row 'portal'.
-- Admin alerts follow what the person chose in the HR app (default on, like the HR app).
create or replace function public.save_portal_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_ua text default null)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'private'
as $function$
declare me uuid := private.current_employee_id(); v_admin boolean;
begin
  if me is null then raise exception 'not an active employee'; end if;
  select coalesce(bool_or(admin_alerts), true) into v_admin from push_subscriptions where employee_id = me and app = 'hr';
  insert into push_subscriptions(employee_id, endpoint, p256dh, auth, user_agent, app, admin_alerts)
  values (me, p_endpoint, p_p256dh, p_auth, left(p_ua, 300), 'portal', coalesce(v_admin, true))
  on conflict (endpoint) do update set employee_id = me, p256dh = excluded.p256dh, auth = excluded.auth,
    user_agent = excluded.user_agent, failures = 0, app = 'portal';
end $function$;
revoke all on function public.save_portal_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_portal_push_subscription(text, text, text, text) to authenticated;

-- same as before + no double alerts: an HR-app subscription is skipped when the person has a working portal one for that notification
create or replace function public.push_targets(p_ids uuid[])
 returns table(notification_id uuid, subscription_id uuid, endpoint text, p256dh text, auth text, lang text, kind text, params jsonb, title text, body text, link text)
 language sql
 stable security definer
 set search_path to 'public', 'private'
as $function$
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
$function$;
