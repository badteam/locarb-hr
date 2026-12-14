-- سند: 9 more links to watch (14 Dec 2026, Claude for Badr). NOT APPLIED until Badr says yes.
-- Each one was probed from the database server on 14 Dec 2026 ~04:40 UTC and answered with the status listed in expect_status.
-- Edge functions are only pinged with GET: they answer «wrong method / bad request» without doing anything,
-- which is enough to know the function is deployed and running. No order, payment or message is created.
insert into public.monitor_targets (key, name, url, headers, expect_status, slow_ms, sort_order, active) values
  ('vacuum_store', 'متجر الفاكيوم', 'https://locarbkw.com/vacuum/', '{}', '{200}', 4000, 16, true),
  ('old_subs',     'نظام الاشتراكات القديم (app.locarbkw.com)', 'https://app.locarbkw.com/', '{}', '{200}', 6000, 25, true),
  ('hr_functions', 'خدمات قاعدة البورتال (طلبات الفاكيوم)', 'https://kuvccaqlyyskuvwoykbs.supabase.co/functions/v1/vacuum-order', '{}', '{200,400,401,405}', 4000, 45, true),
  ('inbox',        'المحادثات (خدمة العملاء)', 'https://locarbkw.com/my/inbox/', '{}', '{200}', 4000, 52, true),
  ('wallet',       'بيزات في البوابة', 'https://locarbkw.com/my/wallet/', '{}', '{200}', 4000, 54, true),
  ('quotes_public','صفحة عروض أسعار الموردين', 'https://locarbkw.com/q/', '{}', '{200}', 4000, 105, true),
  ('tv',           'صفحة تطبيق الشاشات', 'https://locarbkw.com/tv/', '{}', '{200}', 4000, 110, true),
  ('owners_bot',   'بوت الملاك في تليجرام', 'https://kuvccaqlyyskuvwoykbs.supabase.co/functions/v1/owners-telegram-in', '{}', '{200}', 4000, 120, true),
  ('fleet_ingest', 'استقبال مواقع السيارات (GPS)', 'https://kuvccaqlyyskuvwoykbs.supabase.co/functions/v1/fleet-ingest', '{}', '{405}', 4000, 130, true)
on conflict (key) do nothing;

-- ROLLBACK:
-- update public.monitor_targets set active = false
--  where key in ('vacuum_store','old_subs','hr_functions','inbox','wallet','quotes_public','tv','owners_bot','fleet_ingest');
-- (deleting the rows also deletes their check history and incidents; needs Badr's yes)
