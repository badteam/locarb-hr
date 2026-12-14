-- سند heartbeat (Badr 14/12/2026, «ابنه»): lets the second watcher in locarb-app (edge function sanad-watch)
-- see from outside that the HR monitor is alive. Returns only how many seconds ago the last site check ran.
-- No names, no URLs, no results. Uses the (target_id, at desc) index, so it stays fast as monitor_checks grows.
create or replace function public.monitor_heartbeat()
returns json
language sql
stable
security definer
set search_path = public
as $$
  select json_build_object('age_s', extract(epoch from now() - max(l.at))::int)
  from monitor_targets t
  cross join lateral (
    select c.at from monitor_checks c where c.target_id = t.id order by c.at desc limit 1
  ) l
  where t.active
$$;

revoke all on function public.monitor_heartbeat() from public;
grant execute on function public.monitor_heartbeat() to anon, authenticated, service_role;

-- ROLLBACK:
--   revoke execute on function public.monitor_heartbeat() from anon, authenticated;
--   (full removal needs Badr's yes: drop function public.monitor_heartbeat();)
--   Without it the locarb-app watcher will alert «قاعدة HR ترد بخطأ 404»; turn the watcher off first:
--   in locarb-app: update public.sanad_watch set enabled = false where id = 1;
