-- Undo 20261216_council_decisions.sql (deletes the decisions log: needs Badr's yes before running).
drop function if exists public.mcp_decisions(text, text, date, date);
drop function if exists private.council_decision_add(text, date, text, text, text, text, text, text);
drop table if exists public.council_decisions;
drop function if exists private.council_dec_touch();
