-- 20261224_bezat_expiry_start  ·  NOT APPLIED. Only on Badr's own yes to switch the expiry on. Start date chosen by him 24 Dec 2026: 1 Jan 2027.
-- Order: (1) locarb-app db/pending/bezat_expiry_wa.sql  (2) 20261224_bezat_expiry_delivery.sql  (3) this file.
-- After it: first notices 17 Jan 2027 from 10:41 (40 an hour, 10:00 to 20:59), last good day 1 Feb, gone 2 Feb 03:30, only for customers whose notice was delivered.
update public.bezat_config set expire_grace_from = '2027-01-01 00:00+03' where id = 1 and expire_grace_from is null;
update public.bezat_notify_rules set on_ = true, auto = true, params = params || '{"whatsapp": true}' where kind = 'expiry_15';
-- ROLLBACK: update public.bezat_notify_rules set on_ = false, auto = false, params = params || '{"whatsapp": false}' where kind = 'expiry_15';
--           update public.bezat_config set expire_grace_from = null where id = 1;
