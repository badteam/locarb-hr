-- Undoes 20261226_delivery_platforms.sql. Uploaded files stay in the bucket: empty and delete it from the dashboard if wanted.
delete from public.portal_apps where key = 'delivery';
delete from public.permission_catalog where app = 'delivery';
drop policy if exists "delivery reports read" on storage.objects;
drop policy if exists "delivery reports write" on storage.objects;
drop function if exists public.dp_day_orders(date, text), public.dp_dashboard(date, date), public.dp_load(jsonb), private.dp_load_core(jsonb, uuid);
drop table if exists public.dp_reports, public.dp_cases, public.dp_orders, public.dp_platforms;
