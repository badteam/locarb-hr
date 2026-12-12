-- Supplier quotation page, part 2: functions.
-- *_srv functions are for the edge function only (service role). quotes_* are for the portal page and check permissions.

-- our price per stock unit: latest approved supplier invoice (posted_cost), else average cost, else last price
create or replace function public.quote_ref_prices_srv()
returns table (item_id uuid, ref_price numeric, ref_source text)
language sql stable security definer set search_path = public as $$
  with l as (
    select distinct on (coalesce(pl.posted_item_id, pl.item_id)) coalesce(pl.posted_item_id, pl.item_id) as item, pl.posted_cost
      from purchase_invoice_lines pl join purchase_invoices pi on pi.id = pl.invoice_id
     where pi.status = 'approved' and coalesce(pl.posted_item_id, pl.item_id) is not null
       and pl.posted_cost > 0 and coalesce(pl.issue, '') not in ('return', 'free')
     order by coalesce(pl.posted_item_id, pl.item_id), pi.invoice_date desc nulls last, pl.created_at desc)
  select s.id,
         round(coalesce(l.posted_cost, nullif(s.avg_cost, 0), nullif(s.last_price, 0)), 4),
         case when l.posted_cost is not null then 'invoice' when coalesce(s.avg_cost, 0) > 0 then 'avg_cost'
              when coalesce(s.last_price, 0) > 0 then 'last_price' end
    from inv_stock s left join l on l.item = s.id
   where s.active and coalesce(l.posted_cost, nullif(s.avg_cost, 0), nullif(s.last_price, 0)) is not null
$$;

-- every active product, by section, with the monthly quantity (what the branches draw from the kitchen;
-- items that are not sent to branches use what we bought). Average of the last 60 days.
create or replace function public.quote_catalog_srv()
returns jsonb
language sql stable security definer set search_path = public as $$
  with t as (
    select item_id, -sum(qty) q from stock_movements
     where kind = 'transfer_out' and created_at > now() - interval '60 days' group by 1),
  p as (
    select coalesce(pl.posted_item_id, pl.item_id) item_id, sum(pl.posted_qty) q
      from purchase_invoice_lines pl join purchase_invoices pi on pi.id = pl.invoice_id
     where pi.status = 'approved' and coalesce(pi.invoice_date, pi.created_at::date) > current_date - 60
     group by 1)
  select jsonb_build_object(
    'cats', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'n', c.name, 'e', c.name_en) order by c.sort_order, c.name), '[]')
               from inv_categories c where exists (select 1 from inv_stock s where s.active and s.category_id = c.id)),
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
                 'id', s.id, 'n', s.name_ar, 'e', s.name_en, 'b', nullif(trim(s.brand), ''), 'u', s.unit, 'c', s.category_id,
                 'g', s.unit_grams,
                 'm', round(greatest(coalesce(nullif(t.q, 0), p.q, 0), 0) / 2, 1))
                 order by s.category, s.name_ar), '[]')
               from inv_stock s left join t on t.item_id = s.id left join p on p.item_id = s.id
              where s.active));
$$;

-- tell the people who see quotes (portal notification → phone push)
create or replace function public.quote_notify_srv(p_id uuid)
returns void language plpgsql security definer set search_path = public, private as $$
declare q supplier_quotes;
begin
  select * into q from supplier_quotes where id = p_id;
  if not found then return; end if;
  perform private.notify_perm('quotes_view',
    case q.status when 'held' then 'عرض سعر ينتظر موافقتك' when 'failed' then 'عرض سعر ما انقرأ' else 'عرض سعر جديد من مورد' end,
    coalesce(nullif(q.company, ''), q.supplier_name_read, q.phone) ||
      case when q.status = 'done' then ' · ' || coalesce(q.lines_matched, 0) || ' منتج: ' || coalesce(q.n_red, 0) || ' أحمر، ' || coalesce(q.n_orange, 0) || ' برتقالي، ' || coalesce(q.n_ok, 0) || ' نفس سعرنا أو أرخص' else '' end,
    'https://locarbkw.com/my/quotes/#' || q.id);
end $$;

revoke all on function public.quote_ref_prices_srv() from public, anon, authenticated;
revoke all on function public.quote_catalog_srv() from public, anon, authenticated;
revoke all on function public.quote_notify_srv(uuid) from public, anon, authenticated;
grant execute on function public.quote_ref_prices_srv() to service_role;
grant execute on function public.quote_catalog_srv() to service_role;
grant execute on function public.quote_notify_srv(uuid) to service_role;

-- ---------- portal ----------
create or replace function public.quotes_list(p_limit int default 300)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.has_perm('quotes_view') then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select q.id, q.phone, q.company, q.contact_name, q.status, q.error, q.created_at, q.read_at, q.file_name,
           q.lines_total, q.lines_matched, q.n_red, q.n_orange, q.n_ok, q.supplier_name_read, q.currency, q.valid_until,
           q.suspicious_text is not null and q.suspicious_text <> '' as suspicious,
           s.name as supplier_name, (v.phone is not null) as can_see_qty
      from supplier_quotes q
      left join suppliers s on s.id = q.supplier_id
      left join quote_viewers v on v.phone = q.phone
     order by q.created_at desc limit greatest(1, least(p_limit, 1000))) x), '[]');
end $$;

create or replace function public.quote_detail(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q jsonb;
begin
  if not private.has_perm('quotes_view') then raise exception 'not allowed' using errcode = '42501'; end if;
  select to_jsonb(x) into q from (
    select sq.*, s.name as supplier_name, (v.phone is not null) as can_see_qty,
           (select count(*) from supplier_quotes o where o.phone = sq.phone) as uploads_from_phone
      from supplier_quotes sq left join suppliers s on s.id = sq.supplier_id left join quote_viewers v on v.phone = sq.phone
     where sq.id = p_id) x;
  if q is null then return null; end if;
  return q - 'read_raw' - 'ip_hash' || jsonb_build_object('lines', coalesce((
    select jsonb_agg(jsonb_build_object(
      'line_no', l.line_no, 'raw_name', l.raw_name, 'brand_read', l.brand_read, 'unit_text', l.unit_text, 'unit_price', l.unit_price,
      'item_id', l.item_id, 'item_name', s.name_ar, 'item_brand', s.brand, 'item_unit', s.unit, 'category', s.category,
      'item_sure', l.item_sure, 'same_brand', l.same_brand, 'factor', l.stock_qty_per_unit, 'factor_sure', l.factor_sure,
      'price_per_unit', l.price_per_unit, 'ref_price', l.ref_price, 'ref_source', l.ref_source, 'diff_pct', l.diff_pct, 'band', l.band)
      order by l.line_no)
      from supplier_quote_lines l left join inv_stock s on s.id = l.item_id where l.quote_id = p_id), '[]'));
end $$;

-- cheapest offer per product: the latest quote line of each supplier phone for that product, cheapest first
create or replace function public.quotes_best()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.has_perm('quotes_view') then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((
    with last_line as (
      select distinct on (l.item_id, q.phone) l.item_id, q.phone, q.id quote_id, q.created_at, coalesce(nullif(q.company, ''), q.supplier_name_read, q.phone) company,
             l.price_per_unit, l.raw_name, l.brand_read, l.same_brand
        from supplier_quote_lines l join supplier_quotes q on q.id = l.quote_id
       where q.status = 'done' and l.item_id is not null and l.price_per_unit > 0 and l.band in ('red', 'orange', 'ok')
       order by l.item_id, q.phone, q.created_at desc),
    ranked as (
      select ll.*, row_number() over (partition by ll.item_id order by ll.price_per_unit, ll.created_at desc) rn,
             count(*) over (partition by ll.item_id) offers
        from last_line ll)
    select jsonb_agg(jsonb_build_object(
             'item_id', r.item_id, 'item_name', s.name_ar, 'brand', s.brand, 'unit', s.unit, 'category', s.category,
             'our_price', rp.ref_price, 'best_price', round(r.price_per_unit, 4), 'company', r.company, 'phone', r.phone,
             'quote_id', r.quote_id, 'date', r.created_at, 'offers', r.offers, 'raw_name', r.raw_name, 'brand_read', r.brand_read,
             'saving_pct', case when rp.ref_price > 0 then round((rp.ref_price - r.price_per_unit) / rp.ref_price * 100, 1) end)
             order by s.category, s.name_ar)
      from ranked r join inv_stock s on s.id = r.item_id
      left join public.quote_ref_prices_srv() rp on rp.item_id = r.item_id
     where r.rn = 1), '[]');
end $$;

create or replace function public.quote_reject(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not private.has_perm('quotes_manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  update supplier_quotes set status = 'rejected', released_by = auth.uid() where id = p_id and status = 'held';
end $$;

-- the edge function asks this with the caller's login before releasing a held quote
create or replace function public.quotes_can_manage()
returns boolean language sql stable security definer set search_path = public as $$ select private.has_perm('quotes_manage') $$;

revoke all on function public.quotes_list(int), public.quote_detail(uuid), public.quotes_best(), public.quote_reject(uuid), public.quotes_can_manage() from public, anon;
grant execute on function public.quotes_list(int), public.quote_detail(uuid), public.quotes_best(), public.quote_reject(uuid), public.quotes_can_manage() to authenticated;

-- ROLLBACK:
-- drop function public.quotes_can_manage(), public.quote_reject(uuid), public.quotes_best(), public.quote_detail(uuid), public.quotes_list(int),
--   public.quote_notify_srv(uuid), public.quote_catalog_srv(), public.quote_ref_prices_srv();
