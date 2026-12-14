-- APP project (ismnxzvywbhboxgiiuqh) — NOT the HR project. NOT APPLIED until Badr says yes.
-- سند: is a messaging connection (Instagram / WhatsApp through Rabt) still able to send? (14 Dec 2026, Claude for Badr)
-- Why: on 14 Dec 2026 the Instagram connection inside Rabt expired. Customers' messages kept arriving,
-- but every reply (bot and team) failed with "Instagram connection expired", and nothing told the owners.
-- How it decides: wa-monitor stores every bot/alert send in wa_messages, with Rabt's error in raw when it fails.
--   Broken = the newest send on that channel (last 3 days) failed with a connection-type error,
--            or the 3 newest sends all failed.
-- Answer: HTTP 200 body "ok" when fine; HTTP 503 (PostgREST sqlstate PT503) when broken.
--   It returns no names, numbers, ids or message text: only ok / not ok.
-- Limit: Rabt keeps the Meta token, and Rabt's API shows no expiry date, so this catches the break on the
--   first failed send, not days before. After a reconnect it turns green on the next successful bot reply.
-- Called by سند (HR monitor-run) every 5 minutes:
--   GET /rest/v1/rpc/messaging_health?p_channel=ig  (and p_channel=wa) with the publishable key.

create or replace function public.messaging_health(p_channel text default 'ig')
 returns text language plpgsql stable security definer set search_path to 'public'
as $$
declare
  v_latest_failed boolean; v_latest_err text; v_all_failed boolean; v_n int;
begin
  if p_channel not in ('ig', 'wa') then
    raise exception 'unknown channel' using errcode = 'PT400';
  end if;
  select (array_agg(x.raw is not null order by x.at desc))[1],
         (array_agg(coalesce(x.raw::text, '') order by x.at desc))[1],
         bool_and(x.raw is not null), count(*)
    into v_latest_failed, v_latest_err, v_all_failed, v_n
  from (select m.at, m.raw from wa_messages m
         where m.from_me and m.source in ('bot', 'alert') and coalesce(m.is_test, false) = false
           and m.at > now() - interval '3 days'
           and case when p_channel = 'ig' then m.phone like 'ig\_%' else m.phone not like 'ig\_%' and m.phone not like 'fb\_%' end
         order by m.at desc limit 3) x;
  if v_n > 0 and ((v_latest_failed and v_latest_err ~* 'expired|reconnect|disconnect|not connected|instance|token|unauthori')
                  or (v_n >= 3 and v_all_failed)) then
    raise exception 'channel down' using errcode = 'PT503';
  end if;
  return 'ok';
end $$;

revoke all on function public.messaging_health(text) from public;
grant execute on function public.messaging_health(text) to anon, authenticated, service_role;

-- ROLLBACK:
-- drop function if exists public.messaging_health(text);
