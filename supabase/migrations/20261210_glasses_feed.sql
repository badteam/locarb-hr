-- Sales feed for the XREAL glasses app (Unity on Beam Pro). Badr asked for it 2026-12-10.
-- Read-only, aggregate numbers only (no customers, no staff). The app calls the RPC with the public
-- anon key plus a device token; the token lives in private.device_tokens (value NOT in this repo),
-- so it can be revoked by deleting/disabling its row. Data comes from sales_daily (nightly Foodics import)
-- and foodics_product_sales (weekly), so "last day" is yesterday, not live.

create table if not exists private.device_tokens (
  name text primary key,
  token text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table private.device_tokens enable row level security;

create or replace function public.glasses_feed(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public, private as $$
declare d1 date; d0 date; r jsonb;
begin
  if not exists (select 1 from private.device_tokens where token = p_token and active) then
    raise exception 'not allowed';
  end if;
  select max(sale_date) into d1 from sales_daily;
  select max(sale_date) into d0 from sales_daily where sale_date < d1;
  select jsonb_build_object(
    'day', d1, 'prev_day', d0,
    'total', (select coalesce(sum(net_sales),0) from sales_daily where sale_date = d1),
    'prev_total', (select coalesce(sum(net_sales),0) from sales_daily where sale_date = d0),
    'orders', (select coalesce(sum(order_count),0) from sales_daily where sale_date = d1),
    'branches', (select coalesce(jsonb_agg(x order by (x->>'net')::numeric desc), '[]') from (
        select jsonb_build_object('name', coalesce(b.name_en, b.name), 'net', s.net_sales, 'orders', s.order_count,
               'prev', (select p.net_sales from sales_daily p where p.branch_id = s.branch_id and p.sale_date = d0)) x
        from sales_daily s join branches b on b.id = s.branch_id where s.sale_date = d1) q),
    'top_week', (select coalesce(jsonb_agg(t), '[]') from (
        select jsonb_build_object('name', product_name, 'qty', sum(qty), 'net', sum(net_sales)) t
        from foodics_product_sales
        where period_to = (select max(period_to) from foodics_product_sales)
        group by product_name order by sum(net_sales) desc limit 5) z),
    'week', (select jsonb_build_object('from', max(period_from), 'to', max(period_to)) from foodics_product_sales
             where period_to = (select max(period_to) from foodics_product_sales))
  ) into r;
  return r;
end $$;

revoke all on function public.glasses_feed(text) from public;
grant execute on function public.glasses_feed(text) to anon, authenticated;
