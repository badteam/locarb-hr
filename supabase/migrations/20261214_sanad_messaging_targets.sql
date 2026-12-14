-- HR project (kuvccaqlyyskuvwoykbs). NOT APPLIED until Badr says yes. Apply AFTER
-- supabase/app/migrations/20261214_messaging_health.sql is applied on the APP project.
-- سند: watch whether Instagram and WhatsApp replies through Rabt still go out (14 Dec 2026, Claude for Badr).
-- 503 = the newest reply failed because the connection is broken → سند opens an incident and the
-- Telegram alert repeats every 5 minutes until Badr presses «أوقف التنبيه». No customer data in the alert.
-- The key in headers is the APP project's publishable key (public by design, the same one the pages use).
insert into public.monitor_targets (key, name, url, headers, expect_status, slow_ms, sort_order, active) values
  ('rabt_ig', 'ربط إنستقرام في رابط (الردود على العملاء)',
   'https://ismnxzvywbhboxgiiuqh.supabase.co/rest/v1/rpc/messaging_health?p_channel=ig',
   '{"apikey":"sb_publishable_w9FsdCeRuDKMlWYLUdqk2w__42o6za1"}', '{200}', 5000, 53, true),
  ('rabt_wa', 'ربط واتساب في رابط (الردود على العملاء)',
   'https://ismnxzvywbhboxgiiuqh.supabase.co/rest/v1/rpc/messaging_health?p_channel=wa',
   '{"apikey":"sb_publishable_w9FsdCeRuDKMlWYLUdqk2w__42o6za1"}', '{200}', 5000, 53, true)
on conflict (key) do nothing;

-- ROLLBACK:
-- update public.monitor_targets set active = false where key in ('rabt_ig', 'rabt_wa');
