-- Turns the purchase-order alerts on. NOT APPLIED: it starts sending to staff, so it waits for Badr's yes.
-- Runs on top of supabase/migrations/20261225_po_short_and_prices.sql.
-- Who gets what: the approver, an order waiting; the writer, his order approved, returned or cancelled; the owners, every approved order
-- (red when it is big or a price rose); the writer, items that became short (only after an owner opens the shortage list, po_settings.short_open).
-- WhatsApp first. A person who did not write to the LoCarb number in the last 24 hours needs a template approved by Meta: put its name in
-- po_settings.wa_template (2 variables: title, text). Until then WhatsApp refuses those, and the alert goes to the phone and pops up by itself.

update public.po_settings set alerts = true where id = 1;
select cron.schedule('po-alert-tick', '* * * * *', $$select private.po_alert_tick()$$);
select cron.schedule('po-short-alert', '*/30 5-19 * * *', $$select private.po_short_alert()$$);   -- 8 in the morning to 10:30 at night, Kuwait

-- OFF AGAIN: update public.po_settings set alerts = false where id = 1; select cron.unschedule('po-alert-tick'); select cron.unschedule('po-short-alert');
