-- 20 Dec 2026 (Badr, «صلّحه»): a notification reached Badr twice. His iPhone had two portal subscriptions:
-- one from a browser (in-app browser / Safari) and one from the home-screen icon, which iPhone treats as separate.
-- Fix: a new portal subscription replaces the older portal ones of the same person from the same phone (same user agent).
-- The page also stops offering notifications outside the home-screen icon on iPhone and drops such a subscription.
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
  -- one portal subscription per phone: drop this person's older portal rows from the same phone
  delete from push_subscriptions
   where employee_id = me and app = 'portal' and endpoint <> p_endpoint
     and user_agent is not distinct from left(p_ua, 300);
end $function$;
revoke all on function public.save_portal_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_portal_push_subscription(text, text, text, text) to authenticated;
