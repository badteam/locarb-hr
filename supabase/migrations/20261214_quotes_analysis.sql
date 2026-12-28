-- Supplier quotes portal (/my/quotes): "who is best" ranking, monthly quantities for the written analysis,
-- and a price watcher that lists the purchase-price rises already caught by private.track_price_change
-- (item_price_events; the owners already get the 8 AM digest from private.price_digest). Badr, 2026-12-14.
-- Read only: no table changes. Rollback: 20261214_quotes_analysis_ROLLBACK.sql

-- monthly use per item: transfers out of the store in the last 60 days, else purchases in the last 60 days, divided by 2
create or replace function private.item_monthly()
returns table(item_id uuid, m numeric) language sql stable security definer set search_path = public as $$
  with t as (
    select sm.item_id, -sum(sm.qty) q from stock_movements sm
     where sm.kind = 'transfer_out' and sm.created_at > now() - interval '60 days' group by 1),
  p as (
    select coalesce(pl.posted_item_id, pl.item_id) item_id, sum(pl.posted_qty) q
      from purchase_invoice_lines pl join purchase_invoices pi on pi.id = pl.invoice_id
     where pi.status = 'approved' and coalesce(pi.invoice_date, pi.created_at::date) > current_date - 60
     group by 1)
  select s.id, round(greatest(coalesce(nullif(t.q, 0), p.q, 0), 0) / 2, 1)
    from inv_stock s left join t on t.item_id = s.id left join p on p.item_id = s.id
   where s.active
$$;
revoke all on function private.item_monthly() from public, anon, authenticated;

create or replace function public.quotes_item_monthly(p_items uuid[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.has_perm('quotes_view') then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_object_agg(im.item_id, im.m) from private.item_monthly() im where im.item_id = any(p_items)), '{}');
end $$;

-- one row per supplier phone, from the latest read line of each product: how many products are cheapest with them,
-- how many are cheaper than what we pay, and the money per month if we bought those products from them.
create or replace function public.quotes_ranking()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.has_perm('quotes_view') then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((
    with last_line as (
      select distinct on (l.item_id, q.phone) l.item_id, q.phone, q.id quote_id, q.created_at,
             coalesce(nullif(q.company, ''), q.supplier_name_read, q.phone) company, l.price_per_unit ppu, l.band
        from supplier_quote_lines l join supplier_quotes q on q.id = l.quote_id
       where q.status = 'done' and l.item_id is not null and l.price_per_unit > 0 and l.band in ('red', 'orange', 'ok')
       order by l.item_id, q.phone, q.created_at desc),
    r as (
      select ll.*, rank() over (partition by ll.item_id order by ll.ppu) rk, rp.ref_price ref, coalesce(im.m, 0) m
        from last_line ll
        left join public.quote_ref_prices_srv() rp on rp.item_id = ll.item_id
        left join private.item_monthly() im on im.item_id = ll.item_id),
    agg as (
      select phone, max(company) company, max(created_at) last_at, count(distinct quote_id) quotes, count(*) items,
             count(*) filter (where rk = 1) cheapest,
             count(*) filter (where ref > 0 and ppu < ref) cheaper_than_us,
             count(*) filter (where band = 'red') much_dearer,
             round(sum(greatest(ref - ppu, 0) * m) filter (where ref > 0 and ppu < ref), 3) saving_month,
             round(sum(greatest(ref - ppu, 0) * m) filter (where ref > 0 and ppu < ref and rk = 1), 3) saving_month_best
        from r group by phone)
    select jsonb_agg(to_jsonb(agg) order by coalesce(agg.saving_month_best, 0) desc, agg.cheapest desc, agg.cheaper_than_us desc) from agg), '[]');
end $$;

-- purchase-price rises: the latest change of each product in the window, kept while today's price is still above the old one.
-- With who sold it last, what it adds per month, and the cheapest supplier quote we hold for it.
create or replace function public.quotes_watch(p_days int default 90)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_pct numeric;
begin
  if not private.has_perm('quotes_view') then raise exception 'not allowed' using errcode = '42501'; end if;
  select coalesce(price_alert_pct, 10) into v_pct from meal_settings where id = 1;
  return jsonb_build_object('threshold', coalesce(v_pct, 10), 'days', p_days, 'rises', coalesce((
    with ev as (
      select distinct on (e.item_id) e.* from item_price_events e
       where e.created_at > now() - make_interval(days => greatest(1, least(p_days, 365)))
       order by e.item_id, e.created_at desc),
    lastbuy as (
      select distinct on (coalesce(pl.posted_item_id, pl.item_id)) coalesce(pl.posted_item_id, pl.item_id) item_id,
             coalesce(su.name, pi.supplier_name_read) supplier, pi.invoice_date, pi.id invoice_id
        from purchase_invoice_lines pl join purchase_invoices pi on pi.id = pl.invoice_id left join suppliers su on su.id = pi.supplier_id
       where pi.status = 'approved' and pl.posted_cost > 0 and coalesce(pl.issue, '') not in ('return', 'free')
       order by coalesce(pl.posted_item_id, pl.item_id), pi.invoice_date desc nulls last, pl.created_at desc),
    offer as (
      select distinct on (l.item_id) l.item_id, l.price_per_unit ppu, q.id quote_id,
             coalesce(nullif(q.company, ''), q.supplier_name_read, q.phone) company
        from supplier_quote_lines l join supplier_quotes q on q.id = l.quote_id
       where q.status = 'done' and l.item_id is not null and l.price_per_unit > 0 and l.band in ('red', 'orange', 'ok')
       order by l.item_id, l.price_per_unit, q.created_at desc)
    select jsonb_agg(jsonb_build_object(
             'item_id', ev.item_id, 'item_name', s.name_ar, 'unit', s.unit, 'category', s.category,
             'base', ev.base_price, 'new', ev.new_price, 'pct', ev.pct, 'at', ev.created_at, 'suspicious', ev.suspicious,
             'now_price', s.last_price, 'monthly', im.m,
             'extra_month', case when ev.suspicious then null else round((coalesce(s.last_price, ev.new_price) - ev.base_price) * coalesce(im.m, 0), 3) end,
             'supplier', lb.supplier, 'bought_at', lb.invoice_date,
             'offer_company', o.company, 'offer_price', round(o.ppu, 4), 'offer_quote', o.quote_id,
             'offer_cheaper', o.ppu is not null and o.ppu < coalesce(s.last_price, ev.new_price))
             order by ev.suspicious, (coalesce(s.last_price, ev.new_price) - ev.base_price) * coalesce(im.m, 0) desc, ev.pct desc)
      from ev join inv_stock s on s.id = ev.item_id
      left join private.item_monthly() im on im.item_id = ev.item_id
      left join lastbuy lb on lb.item_id = ev.item_id
      left join offer o on o.item_id = ev.item_id
     where ev.pct > 0 and coalesce(s.last_price, ev.new_price) > ev.base_price), '[]'));
end $$;

revoke all on function public.quotes_item_monthly(uuid[]), public.quotes_ranking(), public.quotes_watch(int) from public, anon;
grant execute on function public.quotes_item_monthly(uuid[]), public.quotes_ranking(), public.quotes_watch(int) to authenticated;
