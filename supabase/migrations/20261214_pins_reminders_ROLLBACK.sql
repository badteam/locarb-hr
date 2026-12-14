-- Rollback of 20261214_pins_reminders.sql (removes pins and their reminders; needs Badr's yes because it deletes the pins table)
select cron.unschedule('pins-remind');
drop function if exists private.pins_remind();
drop function if exists public.pins_list(text);
drop function if exists public.pin_clear(text, uuid);
drop function if exists public.pin_set(text, uuid, date, text);
drop function if exists private.pin_target(text, uuid);
drop table if exists public.pins;
