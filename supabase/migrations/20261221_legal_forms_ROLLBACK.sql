-- Undo 20261221_legal_forms.sql. Deletes saved forms and every resignation request: needs Badr's yes before running.
drop function if exists public.decide_resignation(uuid, boolean, text, date);
drop function if exists public.withdraw_resignation(uuid);
drop function if exists public.submit_resignation(text, date, text);
drop table if exists public.resignations, public.legal_forms, public.legal_settings;
