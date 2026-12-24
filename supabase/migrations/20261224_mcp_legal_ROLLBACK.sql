-- Undo 20261224_mcp_legal.sql. Removes four functions only; no data is touched.
-- Redeploy the previous locarb-mcp (without the legal tools) first.
drop function if exists public.mcp_legal_case(text, boolean);
drop function if exists public.mcp_legal_cases(text, text, text);
drop function if exists private.legal_norm(text);
drop function if exists private.legal_mask(text);
