-- 22 Dec 2026: stock, usage, protein, sales and discount alerts computed from what the branches really sell (B2B MERX) after
-- the move from Foodics on 17 Dec 2026. Approved by Badr («نزّله») and applied live on 22 Dec 2026 as
-- alerts_from_b2b_1_feed, _2_checks, _3_protein_report_speed, _4_branch_week_speed. This file is the end state of the four.
-- What changes
--   * b2b_product_sales + b2b_products: quantity per dish, branch and day from B2B, and how much chicken/beef/fish is in each.
--   * protein_report: Foodics rows (up to the move, plus what is still rung there) + B2B rows. No order is in both.
--   * no judgement on an incomplete day: private.sales_last_ready() is the last day with full sales and no gap before it.
--   * count shortage is compared with the branch's own normal per 100 orders (sales are not deducted from stock, so the raw
--     shortage is the week's normal consumption and used to raise a "high" alert for every branch every week).
--   * protein alerts keep their rule, and now also show the normal of all branches; only a branch well above it is "high".
--   * cashier void/discount alerts only run when cashier figures cover the week. B2B has one shared login per branch, so
--     they stay quiet until every cashier has their own name there. New: large counter discounts per branch and day.
-- Data comes in through public.b2b_apply_products (service role): from b2b-sales-sync, or from the manual pull.
-- Rollback: 20261222_alerts_from_b2b_ROLLBACK.sql

-- stop if someone changed these functions since this file was written
do $chk$
declare r record;
begin
  for r in select * from (values
    ('run_monitor','ee761cbd5ba97c26a365405c240755da'),
    ('monitor_smart','b10bd985231db935682b00ffb4486085'),
    ('alert_causes','4d44e1251388fcfa3041d4337435c34a'),
    ('protein_report','66f0150e4c1ead2bc9b7259b528649e5')
) v(fn, h) loop
    if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname in ('public','private') and p.proname = r.fn and md5(p.prosrc) = r.h) then
      raise exception 'function % changed since 22 Dec 2026, re-check this migration first', r.fn;
    end if;
  end loop;
end $chk$;

-- 1. dishes sold per branch and day
create table if not exists public.b2b_products (
  id int primary key,                       -- product.product id in B2B
  name text not null,
  protein text references public.protein_groups(key),
  grams numeric,                            -- cooked grams of that protein in one unit sold
  source text not null default 'none' check (source in ('auto','estimate','manual','none')),
  updated_at timestamptz not null default now()
);
create table if not exists public.b2b_product_sales (
  branch_id uuid not null references public.branches(id),
  sale_date date not null,
  product_id int not null references public.b2b_products(id),
  qty numeric not null default 0,
  net_sales numeric not null default 0,
  synced_at timestamptz not null default now(),
  primary key (branch_id, sale_date, product_id)
);
create index if not exists b2b_product_sales_date on public.b2b_product_sales (sale_date);
alter table public.b2b_products enable row level security;
alter table public.b2b_product_sales enable row level security;
create policy b2b_products_owner_read on public.b2b_products for select to authenticated using (private.is_owner());
create policy b2b_product_sales_owner_read on public.b2b_product_sales for select to authenticated using (private.is_owner());

-- 2. protein and cooked grams from the B2B dish name. B2B puts the size in the name and sells add-ons as their own line,
--    e.g. "Chicken Buffalo (235 cals) (150g (353 cals ...))" and "+50g Buffalo Chicken (...)".
create or replace function private.b2b_protein(p_name text, out protein text, out grams numeric, out source text)
language plpgsql stable security definer set search_path to 'public' as $function$
declare n text := lower(coalesce(p_name,'')); g numeric := private.grams_of(p_name);
begin
  source := 'none';
  -- sides, sauces, drinks, and "no chicken"
  if n ~ '(no chicken|no protein|vegetarian|sauce|oz \(|potato|rice|quinoa|asparagus|broccoli|mix veg|extra pasta|shrimp|ربيان|روبيان)' then return; end if;
  -- dishes whose name does not say the protein, or says the wrong one (grams from the restaurant recipes)
  if n like 'burrito wrap%' then protein := 'beef'; grams := 90;
  elsif n like 'buffalo wrap box%' then protein := 'chicken'; grams := 90;
  elsif n like 'buffalo burger box%' then protein := 'chicken'; grams := 120;
  elsif n like 'tortilla buffalo pizza%' then protein := 'chicken'; grams := 75;
  elsif n like 'chicken (95 cals%' then protein := 'chicken'; grams := 50; -- add-on portion, 15 g protein
  elsif n like 'club sandwich%' then protein := 'chicken'; grams := 80;
  elsif n like 'bader meal%' then protein := 'chicken'; grams := g;
  elsif n like 'old school pasta%' then protein := 'beef'; grams := g;
  end if;
  if protein is not null then
    source := case when grams is null then 'none' when g is null then 'estimate' else 'auto' end;
    if grams is null then protein := null; end if;
    return;
  end if;
  protein := private.protein_of(p_name);
  if protein is null then return; end if;
  if g is not null then grams := g; source := 'auto'; return; end if;
  -- no size in the name: the same default portions the Foodics map uses
  grams := case when n ~ '^extra (chicken|beef)' then 50
                when n ~ 'burger' then 120
                when n ~ '(wrap|sandwich|ciabatta|sourdough|croissant|taco|quesadilla|philly)' then 90
                when n ~ '(pizza|soup|salad)' then 50 else 100 end;
  source := 'estimate';
end $function$;

-- 3. load one or more full days. p_dump: one line per day and till: YYYY-MM-DD|till name|product:qty:fils,product:qty:fils,...
create or replace function public.b2b_apply_products(p_dump text, p_names jsonb, p_from date, p_to date, p_check numeric default null)
returns json language plpgsql security definer set search_path to 'public', 'private' as $function$
declare v_from date := greatest(p_from, date '2026-12-17'); v_n int; v_unknown text[]; v_noname int;
begin
  if p_to < v_from then return json_build_object('rows', 0, 'skipped', 'before 17 Dec'); end if;
  insert into b2b_products(id, name, protein, grams, source)
  select k::int, v, x.protein, x.grams, x.source from jsonb_each_text(p_names) e(k, v), private.b2b_protein(v) x
  on conflict (id) do update set name = excluded.name, updated_at = now(),
    protein = case when b2b_products.source = 'manual' then b2b_products.protein else excluded.protein end,
    grams   = case when b2b_products.source = 'manual' then b2b_products.grams else excluded.grams end,
    source  = case when b2b_products.source = 'manual' then 'manual' else excluded.source end;
  create temp table _p on commit drop as
    select split_part(l, '|', 1)::date d, split_part(l, '|', 2) till,
      (select m.branch_id from private.b2b_branch_map m where upper(split_part(l, '|', 2)) like '%' || m.pattern || '%' order by length(m.pattern) desc limit 1) branch_id,
      split_part(i, ':', 1)::int pid, split_part(i, ':', 2)::numeric qty, split_part(i, ':', 3)::numeric / 1000 net
    from regexp_split_to_table(trim(p_dump), E'\n') l, regexp_split_to_table(split_part(l, '|', 3), ',') i
    where split_part(l, '|', 1)::date between v_from and p_to and i <> '';
  -- p_check = sum of all lines in KD as B2B gave it: a copy that lost a piece on the way is refused
  if p_check is not null and abs(coalesce((select sum(net) from _p), 0) - p_check) > 0.001 then
    raise exception 'b2b_apply_products: lines add up to % but B2B said %', (select sum(net) from _p), p_check;
  end if;
  select array_agg(distinct till) into v_unknown from _p where branch_id is null;
  select count(distinct pid) into v_noname from _p where not exists (select 1 from b2b_products b where b.id = _p.pid);
  if v_noname > 0 then raise exception 'b2b_apply_products: % products have no name', v_noname; end if;
  -- a half-read day must not wipe another branch: every branch that sold in B2B that day has to be in the load
  if exists (select 1 from b2b_sales_daily h where h.channel <> 'foodics' and h.net_sales > 0 and h.sale_date in (select d from _p)
              and not exists (select 1 from _p where _p.branch_id = h.branch_id and _p.d = h.sale_date)) then
    raise exception 'b2b_apply_products: a branch that sold that day is missing from the load';
  end if;
  -- lines that no longer exist in B2B go to zero, only for days present in this load
  update b2b_product_sales s set qty = 0, net_sales = 0, synced_at = now()
   where s.sale_date in (select distinct d from _p)
     and not exists (select 1 from _p where _p.branch_id = s.branch_id and _p.d = s.sale_date and _p.pid = s.product_id);
  insert into b2b_product_sales(branch_id, sale_date, product_id, qty, net_sales, synced_at)
  select branch_id, d, pid, sum(qty), round(sum(net), 3), now() from _p where branch_id is not null group by 1, 2, 3
  on conflict (branch_id, sale_date, product_id) do update set qty = excluded.qty, net_sales = excluded.net_sales, synced_at = now();
  get diagnostics v_n = row_count;
  -- counter discounts are a product called "Discount" with a negative price
  update sales_daily s set discount_amount = coalesce((select -sum(p.net_sales) from b2b_product_sales p join b2b_products b on b.id = p.product_id
      where p.branch_id = s.branch_id and p.sale_date = s.sale_date and lower(b.name) = 'discount'), 0)
   where s.source = 'b2b' and s.sale_date in (select distinct d from _p);
  return json_build_object('rows', v_n, 'from', v_from, 'to', p_to, 'unknown_tills', coalesce(v_unknown, '{}'));
end $function$;
revoke all on function public.b2b_apply_products(text, jsonb, date, date, numeric) from public, anon, authenticated;
grant execute on function public.b2b_apply_products(text, jsonb, date, date, numeric) to service_role;

-- 4. is a day complete? Up to 16 Dec: Foodics imported it. From 17 Dec: B2B was read after that day ended (Kuwait).
create or replace function private.sales_day_ready(p_day date) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select case when p_day < date '2026-12-17' then exists (select 1 from sales_daily where sale_date = p_day)
    else exists (select 1 from b2b_sales_daily where sale_date = p_day and channel <> 'foodics'
                  and synced_at >= ((p_day + 1)::timestamp at time zone 'Asia/Kuwait')) end
$function$;
create or replace function private.products_ready(p_from date, p_to date) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select coalesce(bool_and(d < date '2026-12-17' or exists (select 1 from b2b_product_sales where sale_date = d
           and synced_at >= ((d + 1)::timestamp at time zone 'Asia/Kuwait'))), true)
  from (select generate_series(p_from, p_to, interval '1 day')::date d) x
$function$;
-- the last complete day with no gap in the 5 weeks before it
create or replace function private.sales_last_ready() returns date
language sql stable security definer set search_path to 'public' as $function$
  with t as (select (now() at time zone 'Asia/Kuwait')::date today)
  select coalesce((select min(d)::date - 1 from t, generate_series(today - 35, today - 1, interval '1 day') d where not private.sales_day_ready(d::date)), (select today - 1 from t))
$function$;
revoke all on function private.b2b_protein(text), private.sales_day_ready(date), private.products_ready(date, date), private.sales_last_ready() from public, anon, authenticated;

-- 4b. same results, but the week is a range the index can use (the monitor calls this about 150 times)
CREATE OR REPLACE FUNCTION private.branch_week(p_branch uuid, p_from date, p_to date)
 RETURNS TABLE(orders numeric, net_sales numeric, discounts numeric, voids numeric, supplies numeric, waste numeric, gap numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    (select coalesce(sum(order_count),0) from sales_daily where branch_id = p_branch and sale_date between p_from and p_to),
    (select coalesce(sum(net_sales),0) from sales_daily where branch_id = p_branch and sale_date between p_from and p_to),
    (select coalesce(sum(discount_amount),0) from sales_daily where branch_id = p_branch and sale_date between p_from and p_to),
    (select coalesce(sum(void_amount),0) from sales_daily where branch_id = p_branch and sale_date between p_from and p_to),
    (select coalesce(sum(private.mv_value(m)),0) from stock_movements m where m.branch_id = p_branch and (m.kind = 'transfer_in' or (m.kind = 'purchase' and m.qty > 0))
        and m.created_at >= (p_from::timestamp at time zone 'Asia/Kuwait') and m.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Kuwait')),
    (select coalesce(sum(private.mv_value(m)),0) from stock_movements m where m.branch_id = p_branch and m.kind = 'waste'
        and m.created_at >= (p_from::timestamp at time zone 'Asia/Kuwait') and m.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Kuwait')),
    (select coalesce(sum(case when m.qty < 0 then private.mv_value(m) else -private.mv_value(m) end),0) from stock_movements m
        where m.branch_id = p_branch and m.kind = 'count_adjust' and m.created_at >= (p_from::timestamp at time zone 'Asia/Kuwait') and m.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Kuwait'))
$function$;

-- 5. protein: Foodics + B2B
CREATE OR REPLACE FUNCTION public.protein_report(p_from date, p_to date)
 RETURNS TABLE(branch_id uuid, branch text, protein text, protein_name text, orders bigint, expected_kg numeric, received_kg numeric, waste_kg numeric, usage_kg numeric, counted boolean, variance_kg numeric, variance_pct numeric, value_kwd numeric, tolerance_pct numeric, items_mapped integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with g as (select * from protein_groups),
  b as (select id, name from branches where active and foodics_id is not null),
  sold as (
    select s.branch_id, m.protein, sum(s.qty * m.grams) grams
    from foodics_option_sales s join foodics_protein_map m on m.option_id = s.option_id and m.product_id = s.product_id
    where s.period_from >= p_from and s.period_to <= p_to and m.protein is not null and m.kind in ('size','extra')
    group by 1, 2
    union all
    select s.branch_id, m.protein, sum(s.qty * m.grams)
    from foodics_product_sales s join foodics_protein_map m on m.option_id is null and m.product_id = s.product_id
    where s.period_from >= p_from and s.period_to <= p_to and m.protein is not null and m.kind = 'default'
    group by 1, 2
    union all
    select s.branch_id, p.protein, sum(s.qty * p.grams)
    from b2b_product_sales s join b2b_products p on p.id = s.product_id
    where s.sale_date between p_from and p_to and p.protein is not null
    group by 1, 2),
  exp as (select sold.branch_id, sold.protein, sum(grams) / 1000.0 / (max(g.yield_pct) / 100.0) kg
          from sold join g on g.key = sold.protein group by 1, 2),
  -- kilos per unit once per item, not once per movement (the monitor reads this report for 5 weeks in one run)
  pi as materialized (select id, protein_group, avg_cost, last_price, private.item_kg(id) k from inv_items where protein_group is not null),
  mv as (
    select m.branch_id, i.protein_group protein, m.kind, m.qty * i.k kg,
           (m.created_at at time zone 'Asia/Kuwait')::date d,
           coalesce(m.unit_cost, i.avg_cost, i.last_price, 0) / nullif(i.k,0) cost_kg
    from stock_movements m join pi i on i.id = m.item_id
    where i.k is not null),
  act as (
    select mv.branch_id, mv.protein,
      coalesce(sum(kg) filter (where kind in ('transfer_in','purchase') and d between p_from and p_to and kg > 0),0) recv,
      coalesce(-sum(kg) filter (where kind = 'waste' and d between p_from and p_to),0) waste,
      coalesce(sum(kg) filter (where d < p_from),0) book_start,
      coalesce(sum(kg) filter (where d <= p_to),0) book_end,
      bool_or(kind = 'count_adjust' and d between p_to - 3 and p_to + 1) counted,
      avg(cost_kg) filter (where cost_kg > 0) cost_kg
    from mv group by 1, 2),
  ord as (select sd.branch_id, sum(order_count) o from sales_daily sd where sale_date between p_from and p_to group by 1),
  r as (
    select b.id, b.name, g.key, g.name_ar, g.sort_order, coalesce(ord.o,0) o, coalesce(exp.kg,0) e,
      coalesce(act.recv,0) rc, coalesce(act.waste,0) w, coalesce(act.counted,false) c,
      case when coalesce(act.counted,false) then act.book_start + act.recv - act.waste - act.book_end
           else coalesce(act.recv,0) - coalesce(act.waste,0) end u,
      act.cost_kg, g.tolerance_pct tol
    from b cross join g left join exp on exp.branch_id = b.id and exp.protein = g.key
    left join act on act.branch_id = b.id and act.protein = g.key
    left join ord on ord.branch_id = b.id)
  select r.id, r.name, r.key, r.name_ar, r.o, round(r.e,2), round(r.rc,2), round(r.w,2), round(r.u,2), r.c,
    round(r.u - r.e, 2), case when r.e > 0 then round(100 * (r.u - r.e) / r.e, 1) end,
    round((r.u - r.e) * coalesce(r.cost_kg,0), 3), r.tol,
    (select count(*) from inv_items i where i.protein_group = r.key and i.active)::int
  from r
  where (auth.uid() is null or private.has_perm('view_reports') or private.has_perm('monitor_alerts') or private.has_perm('manage_inventory'))
  order by r.name, r.sort_order
$function$;

-- 6. likely causes under each alert
CREATE OR REPLACE FUNCTION private.alert_causes(p_branch uuid, p_from date, p_to date, p_protein text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare w record; h record; v_gap numeric; t text[] := '{}'; r record; v_new text;
begin
  select * into w from private.branch_week(p_branch, p_from, p_to);
  select avg(x.discounts) disc, avg(x.voids) voids, avg(x.orders) orders, avg(x.waste) waste,
         percentile_cont(0.5) within group (order by x.gap / nullif(x.orders,0)) filter (where x.gap > 0) gap_rate from generate_series(1,4) k
    cross join lateral private.branch_week(p_branch, p_from - 7*k, p_to - 7*k) x into h;
  if w.discounts > 10 and w.discounts > 1.5 * coalesce(h.disc,0) then
    t := t || ('الخصومات زادت: ' || round(w.discounts) || ' د.ك والمعتاد ' || round(coalesce(h.disc,0)) || ' د.ك'); end if;
  if w.voids > 10 and w.voids > 1.5 * coalesce(h.voids,0) then
    t := t || ('الإلغاءات (void) زادت: ' || round(w.voids) || ' د.ك والمعتاد ' || round(coalesce(h.voids,0)) || ' د.ك'); end if;
  if w.waste > 0 then t := t || ('هدر مسجل بقيمة ' || round(w.waste, 1) || ' د.ك'); end if;
  -- the raw shortage is the week's consumption (sales are not deducted from stock): only what is above normal is a cause
  v_gap := w.gap - coalesce(h.gap_rate, 0) * w.orders;
  if h.gap_rate > 0 and w.gap > 1.25 * h.gap_rate * w.orders then
    t := t || ('نقص الجرد أعلى من استهلاكه المعتاد بـ ' || round(v_gap) || ' د.ك'); end if;
  if h.orders > 0 and w.orders > 1.15 * h.orders then t := t || ('الطلبات نفسها زادت ' || round(100 * (w.orders / h.orders - 1)) || '٪ (ممكن يكون طبيعي)'); end if;
  -- a big delivery can be stocking up rather than usage
  select into r m.ref_id, sum(private.mv_value(m)) v, max(e.full_name) who, min(m.created_at) at from stock_movements m
    left join branch_requests br on br.id = m.ref_id left join employees e on e.id = br.received_by
    where m.branch_id = p_branch and m.kind = 'transfer_in' and (m.created_at at time zone 'Asia/Kuwait')::date between p_from and p_to
    group by m.ref_id order by 2 desc limit 1;
  if r.v is not null and w.supplies > 0 and r.v > 0.5 * w.supplies and w.supplies > 30 then
    t := t || ('طلبية وحدة كبيرة بقيمة ' || round(r.v) || ' د.ك يوم ' || to_char(r.at at time zone 'Asia/Kuwait', 'YYYY-MM-DD') || coalesce(' استلمها ' || r.who, '') || ' (ممكن تخزين مو استهلاك)'); end if;
  -- price rises on the protein's items
  if p_protein is not null then
    select into r string_agg(distinct i.name_ar, '، ') n from purchase_invoice_lines l join purchase_invoices pi on pi.id = l.invoice_id join inv_items i on i.id = l.item_id
      where i.protein_group = p_protein and pi.status = 'approved' and pi.approved_at::date between p_from - 7 and p_to
        and l.prev_price > 0 and l.unit_price > l.prev_price * 1.05;
    if r.n is not null then t := t || ('سعر الشراء زاد: ' || r.n); end if;
  end if;
  -- dishes sold this week that were not sold in the 4 weeks before (Foodics + B2B, by name without the size)
  with sold as (
    select p.product_name nm, p.period_from d, p.qty from foodics_product_sales p where p.branch_id = p_branch and p.period_from between p_from - 28 and p_to
    union all
    select b.name, s.sale_date, s.qty from b2b_product_sales s join b2b_products b on b.id = s.product_id
     where s.branch_id = p_branch and s.sale_date between p_from - 28 and p_to and b.protein is not null and b.name !~* '^(\+|extra|add |chicken [0-9])'),
  n as (select trim(split_part(nm, '(', 1)) nm, d, qty from sold)
  select string_agg(left(x.nm, 40), '، ') into v_new from (select nm from n where d >= p_from group by nm having sum(qty) >= 5) x
    where not exists (select 1 from n where lower(n.nm) = lower(x.nm) and n.d < p_from);
  if v_new is not null then t := t || ('أصناف جديدة انباعت: ' || v_new); end if;
  return case when array_length(t,1) > 0 then E'\nأسباب محتملة:\n• ' || array_to_string(t, E'\n• ') else E'\nما لقيت سبب واضح في البيانات. يحتاج تسأل الفرع.' end;
end $function$;

-- 7. weekly checks
CREATE OR REPLACE FUNCTION private.monitor_smart()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare base_pct jsonb; v_today date := (now() at time zone 'Asia/Kuwait')::date;
        wt date; wf date; b record; cur record; prev record; m4 record; n int := 0;
        hist numeric[]; x numeric; mu numeric; sd numeric; z numeric; pct numeric; s numeric; others numeric;
        r record; med_void numeric; med_disc numeric;
begin
  wt := v_today - (extract(dow from v_today)::int + 1);   -- last Saturday
  wf := wt - 6;                                           -- the Sunday before
  -- judge the week only when every day of it has full sales; this runs daily, so a late week is checked as soon as it is complete
  if private.sales_last_ready() < wt then return 0; end if;

  for b in select id, name from branches where active and foodics_id is not null loop
    select * into cur from private.branch_week(b.id, wf, wt);
    select * into prev from private.branch_week(b.id, wf - 7, wt - 7);
    select * into m4 from private.branch_week(b.id, wf - 28, wt - 28);

    -- A. supplies per 100 orders against the branch's own normal range, last week, same week last month, other branches
    if cur.orders > 0 and cur.supplies > 20 then
      x := 100 * cur.supplies / cur.orders;
      select array_agg(100 * h.supplies / h.orders) into hist from generate_series(1,8) k
        cross join lateral private.branch_week(b.id, wf - 7*k, wt - 7*k) h where h.orders > 0 and h.supplies > 20;
      s := private.monitor_sens('consumption', b.id);
      select avg(v), stddev_samp(v) into mu, sd from unnest(hist) v;
      select avg(100 * o.supplies / o.orders) into others from branches ob cross join lateral private.branch_week(ob.id, wf, wt) o
        where ob.active and ob.foodics_id is not null and ob.id <> b.id and o.orders > 0 and o.supplies > 20;
      pct := case when mu > 0 then 100 * (x / mu - 1) end;
      z := case when sd > 0 then (x - mu) / sd end;
      if (coalesce(array_length(hist,1),0) >= 3 and z >= 2 * s and pct >= 15 * s)
         or (coalesce(array_length(hist,1),0) between 1 and 2 and pct >= 25 * s) then
        n := n + private.add_alert_d('smart_supply:' || b.id || ':' || wf, 'consumption', case when pct >= 40 then 'high' else 'warn' end, b.id,
          b.name || ': المواد لكل طلب زادت ' || round(pct) || '٪',
          'الأسبوع ' || wf || ' إلى ' || wt || E':\n' ||
          '• الطلبات ' || cur.orders::int || ' (الأسبوع اللي قبله ' || prev.orders::int || ')' || E'\n' ||
          '• المواد المستلمة ' || round(cur.supplies) || ' د.ك = ' || round(x, 1) || ' د.ك لكل ١٠٠ طلب' || E'\n' ||
          '• المعتاد للفرع ' || round(mu, 1) || coalesce(' · نفس الأسبوع الشهر اللي فات ' || round(100 * m4.supplies / nullif(m4.orders,0), 1), '') ||
          coalesce(' · باقي الفروع ' || round(others, 1), '') || private.alert_causes(b.id, wf, wt),
          '/inventory/sales', jsonb_build_object('metric', 'supply_per_100_orders', 'value', round(x,2), 'normal', round(mu,2), 'others', round(others,2)));
      end if;
    end if;

    -- C. orders dropped well below the branch's normal week
    if cur.orders > 0 then
      select avg(h.orders), stddev_samp(h.orders), count(*) into mu, sd, x from generate_series(1,6) k
        cross join lateral private.branch_week(b.id, wf - 7*k, wt - 7*k) h where h.orders > 0;
      s := private.monitor_sens('sales', b.id);
      if x >= 3 and mu > 0 and cur.orders < mu * (1 - 0.15 * s) and (sd = 0 or (mu - cur.orders) / sd >= 2 * s) then
        n := n + private.add_alert_d('smart_orders:' || b.id || ':' || wf, 'sales', 'warn', b.id,
          b.name || ': الطلبات نزلت ' || round(100 * (1 - cur.orders / mu)) || '٪ الأسبوع اللي فات',
          cur.orders::int || ' طلب، والمعتاد ' || round(mu) || ' بالأسبوع. المبيعات ' || round(cur.net_sales) || ' د.ك.' || private.alert_causes(b.id, wf, wt),
          '/inventory/sales', jsonb_build_object('orders', cur.orders, 'normal', round(mu)));
      end if;
    end if;

    -- E. count shortage against the branch's own normal consumption per 100 orders
    if cur.orders > 0 and cur.gap > 0 then
      select percentile_cont(0.5) within group (order by 100 * h.gap / h.orders), count(*) into mu, x from generate_series(1,8) k
        cross join lateral private.branch_week(b.id, wf - 7*k, wt - 7*k) h where h.orders > 0 and h.gap > 0;
      s := private.monitor_sens('count', b.id);
      if x >= 3 and mu > 0 and 100 * cur.gap / cur.orders > mu * (1 + 0.25 * s) and cur.gap - mu * cur.orders / 100 > 150 * s then
        n := n + private.add_alert_d('smart_gap:' || b.id || ':' || wf, 'count', case when cur.gap - mu * cur.orders / 100 > 600 then 'high' else 'warn' end, b.id,
          b.name || ': نقص الجرد أعلى من المعتاد بـ ' || round(cur.gap - mu * cur.orders / 100) || ' د.ك',
          'الأسبوع ' || wf || ' إلى ' || wt || E':\n' ||
          '• النقص المسجل ' || round(cur.gap) || ' د.ك على ' || cur.orders::int || ' طلب' || E'\n' ||
          '• المتوقع من البيع ' || round(mu * cur.orders / 100) || ' د.ك (المعتاد للفرع ' || round(mu::numeric) || ' د.ك لكل ١٠٠ طلب)' || E'\n' ||
          '• الأسبوع اللي قبله ' || round(100 * prev.gap / nullif(prev.orders,0)) || ' د.ك لكل ١٠٠ طلب. جرد متأخر ممكن ينقل نقص من أسبوع لأسبوع، فراجع الأسبوعين مع بعض.',
          '/inventory/movements', jsonb_build_object('gap', round(cur.gap), 'normal', round((mu * cur.orders / 100)::numeric)));
      end if;
    end if;
  end loop;

  -- B. protein: what was used vs what the sold dishes needed
  if not private.products_ready(wf, wt) then
    n := n + private.add_alert('products_stale:' || wf, 'protein', 'info', null, 'فحص اللحوم والدجاج واقف لأسبوع ' || wf,
      'مبيعات الأصناف من B2B ناقصة لهالأسبوع. ينحسب بروحه أول ما تنسحب.', '/inventory/monitor');
  end if;
  select jsonb_object_agg(q.protein, q.m) into base_pct from (
    select p.protein, greatest(percentile_cont(0.5) within group (order by p.variance_pct), 0) m
    from generate_series(1, 4) k cross join lateral public.protein_report(wf - 7*k, wt - 7*k) p
    where wf - 7*k >= date '2026-11-22' and p.expected_kg > 0 and p.usage_kg > 0 and private.products_ready(wf - 7*k, wt - 7*k)
    group by 1) q;
  for r in select * from public.protein_report(wf, wt) where private.products_ready(wf, wt) and items_mapped > 0 and expected_kg > 0 and usage_kg > 0 loop
    s := private.monitor_sens('protein', r.branch_id);
    if r.variance_pct > r.tolerance_pct * s and r.variance_kg > 2 then
      n := n + private.add_alert_d('protein:' || r.branch_id || ':' || r.protein || ':' || wf, 'protein',
        -- every branch has been over by a similar share for weeks (chicken about +38%): still reported, but "high" is kept for
        -- a branch that is clearly worse than all branches' normal of the last 4 weeks
        case when r.variance_pct > coalesce((base_pct ->> r.protein)::numeric, r.tolerance_pct * s) + r.tolerance_pct * s then 'high' else 'warn' end, r.branch_id,
        r.branch || ': ' || r.protein_name || ' زايد ' || round(r.variance_kg, 1) || ' كغ عن المبيعات',
        'الأسبوع ' || wf || ' إلى ' || wt || E':\n' ||
        '• حسب اللي انباع المفروض يصرف ' || r.expected_kg || ' كغ' || E'\n' ||
        '• صرف فعلياً ' || r.usage_kg || ' كغ' || case when r.counted then ' (محسوب من الجرد)' else ' (حسب المستلم، بدون جرد آخر الأسبوع)' end || E'\n' ||
        '• الفرق ' || r.variance_kg || ' كغ (' || r.variance_pct || '٪)' || case when r.value_kwd > 0 then ' ≈ ' || round(r.value_kwd, 1) || ' د.ك' else '' end ||
        coalesce(E'\n• معدل كل الفروع آخر ٤ أسابيع ' || round((base_pct ->> r.protein)::numeric) || '٪ زيادة', '') ||
        private.alert_causes(r.branch_id, wf, wt, r.protein),
        '/inventory/monitor', jsonb_build_object('expected', r.expected_kg, 'usage', r.usage_kg, 'counted', r.counted));
    end if;
  end loop;

  -- D. cashiers: voids and discounts far above colleagues or their own normal
  select percentile_cont(0.5) within group (order by void_amount / nullif(net_sales,0)),
         percentile_cont(0.5) within group (order by discount_amount / nullif(net_sales,0))
    into med_void, med_disc from cashier_sales where period_from between wf - 28 and wf and net_sales > 0;
  for r in select c.*, br.name bname,
      (select avg(o.void_amount) from cashier_sales o where o.cashier_id = c.cashier_id and o.period_from between wf - 42 and wf - 1) own_void,
      (select avg(o.discount_amount) from cashier_sales o where o.cashier_id = c.cashier_id and o.period_from between wf - 42 and wf - 1) own_disc
    from cashier_sales c join branches br on br.id = c.branch_id where c.period_from = wf and c.net_sales > 0
      -- only when the cashier figures cover the branch's week (B2B has no cashier names, so a Foodics-only week is partial)
      and (select sum(k.order_count) from cashier_sales k where k.branch_id = c.branch_id and k.period_from = wf) >=
          0.9 * (select sum(sd.order_count) from sales_daily sd where sd.branch_id = c.branch_id and sd.sale_date between wf and wt) loop
    s := private.monitor_sens('cashier', r.branch_id);
    if r.void_amount >= 10 * s and (r.void_amount / r.net_sales >= greatest(3 * coalesce(med_void,0), 0.004) * s
        or (r.own_void > 0 and r.void_amount >= 2 * s * r.own_void)) then
      n := n + private.add_alert_d('cashier_void:' || r.cashier_id || ':' || wf, 'cashier', 'warn', r.branch_id,
        r.bname || ': إلغاءات الكاشير ' || r.cashier || ' عالية',
        'الأسبوع ' || wf || ': ألغى ' || round(r.void_amount, 1) || ' د.ك (' || coalesce(r.void_qty::int, 0) || ' صنف) من مبيعات ' || round(r.net_sales) || ' د.ك = ' ||
        round(100 * r.void_amount / r.net_sales, 2) || '٪. المعتاد بين الكاشيرية ' || round(100 * coalesce(med_void,0), 2) || '٪' ||
        coalesce('، ومعدله هو ' || round(r.own_void, 1) || ' د.ك بالأسبوع', '') || '. راجع تقرير الإلغاءات.',
        '/inventory/monitor', jsonb_build_object('void', r.void_amount, 'net', r.net_sales));
    end if;
    if r.discount_amount >= 15 * s and (r.discount_amount / r.net_sales >= greatest(3 * coalesce(med_disc,0), 0.005) * s
        or (r.own_disc > 0 and r.discount_amount >= 2 * s * r.own_disc)) then
      n := n + private.add_alert_d('cashier_disc:' || r.cashier_id || ':' || wf, 'cashier', 'warn', r.branch_id,
        r.bname || ': خصومات الكاشير ' || r.cashier || ' عالية',
        'الأسبوع ' || wf || ': خصومات ' || round(r.discount_amount, 1) || ' د.ك من مبيعات ' || round(r.net_sales) || ' د.ك = ' ||
        round(100 * r.discount_amount / r.net_sales, 2) || '٪. المعتاد ' || round(100 * coalesce(med_disc,0), 2) || '٪' ||
        coalesce('، ومعدله هو ' || round(r.own_disc, 1) || ' د.ك بالأسبوع', '') || '.',
        '/inventory/monitor', jsonb_build_object('discount', r.discount_amount, 'net', r.net_sales));
    end if;
  end loop;
  return n;
end $function$;

-- 8. daily checks
CREATE OR REPLACE FUNCTION public.run_monitor()
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; n int := 0; v_today date := (now() at time zone 'Asia/Kuwait')::date; v_wk text := to_char(v_today, 'IYYY-IW');
        v_last date := private.sales_last_ready(); v_end date; v_ends timestamptz; v_missing text;
begin
  if auth.uid() is not null and not private.has_perm('monitor_alerts') then raise exception 'not allowed'; end if;

  -- windows end after the last complete day, never on a half-loaded one
  v_end := v_last + 1; v_ends := v_end::timestamp at time zone 'Asia/Kuwait';

  -- 1. sales: a complete day far below the usual for that weekday (looks back 3 days so late data is still checked once)
  for r in
    select b.id, b.name, d.day, coalesce(y.net_sales, 0) net_sales, avg(p.net_sales) usual
    from branches b cross join (select generate_series(v_today - 3, v_today - 1, interval '1 day')::date as day) d
    left join sales_daily y on y.branch_id = b.id and y.sale_date = d.day
    join sales_daily p on p.branch_id = b.id and p.sale_date in (d.day - 7, d.day - 14, d.day - 21, d.day - 28)
    where b.active and b.foodics_id is not null and private.sales_day_ready(d.day)
    group by b.id, b.name, d.day, y.net_sales having coalesce(y.net_sales, 0) < 0.7 * avg(p.net_sales)
  loop
    n := n + private.add_alert('sales_drop:' || r.id || ':' || r.day, 'sales', 'warn', r.id,
      'مبيعات ' || r.name || ' نزلت يوم ' || r.day,
      round(r.net_sales) || ' د.ك والمعتاد لنفس اليوم ' || round(r.usual) || ' د.ك (' || round(100 * (r.net_sales / r.usual - 1)) || '٪)', '/inventory/sales');
  end loop;
  -- say so when sales are missing, because the checks below wait for them
  if v_last < v_today - 2 then
    select string_agg(to_char(d, 'MM-DD'), '، ' order by d) into v_missing from generate_series(v_last + 1, v_today - 1, interval '1 day') d where not private.sales_day_ready(d::date);
    n := n + private.add_alert('sales_stale:' || v_today, 'sales', case when v_last < v_today - 3 then 'warn' else 'info' end, null, 'مبيعات الفروع ناقصة، والتنبيهات واقفة',
      'آخر يوم مكتمل ' || v_last || '. الأيام الناقصة: ' || v_missing || '. تنبيهات الاستهلاك والبروتين والنقص ما تنحسب لين تنسحب مبيعات B2B لهالأيام.', '/inventory/sales');
  end if;
  -- 1b. counter discounts in B2B: far above the branch's usual day
  for r in
    select b.id, b.name, y.sale_date as day, y.discount_amount disc,
      (select avg(coalesce(h.discount_amount, 0)) from sales_daily h where h.branch_id = b.id and h.source = 'b2b' and h.sale_date between y.sale_date - 14 and y.sale_date - 1) usual
    from branches b join sales_daily y on y.branch_id = b.id and y.source = 'b2b' and y.sale_date between v_today - 3 and v_today - 1
    where private.sales_day_ready(y.sale_date) and y.discount_amount >= 15
  loop
    if r.disc > 3 * coalesce(r.usual, 0) then
      n := n + private.add_alert('b2b_discount:' || r.id || ':' || r.day, 'cashier', case when r.disc >= 50 then 'high' else 'warn' end, r.id,
        r.name || ': خصومات كاونتر ' || round(r.disc, 3) || ' د.ك يوم ' || r.day,
        'المعتاد باليوم ' || round(coalesce(r.usual, 0), 1) || ' د.ك. B2B ما يبين اسم الكاشير، فاسأل مسؤول الشفت من وافق على الخصم.', '/inventory/sales');
    end if;
  end loop;

  -- 2. supplies per sales: last 14 days vs the branch's own previous 6 weeks and vs the other branches
  if v_last >= v_today - 3 then
  for r in
    with base as (
      select b.id, b.name,
        (select sum(private.mv_value(m)) from stock_movements m where m.branch_id = b.id and m.kind = 'transfer_in' and m.created_at >= v_ends - interval '14 days' and m.created_at < v_ends) sup_now,
        (select sum(net_sales) from sales_daily where branch_id = b.id and sale_date >= v_end - 14 and sale_date < v_end) sal_now,
        (select sum(private.mv_value(m)) from stock_movements m where m.branch_id = b.id and m.kind = 'transfer_in' and m.created_at >= v_ends - interval '56 days' and m.created_at < v_ends - interval '14 days') sup_prev,
        (select sum(net_sales) from sales_daily where branch_id = b.id and sale_date >= v_end - 56 and sale_date < v_end - 14) sal_prev
      from branches b where b.foodics_id is not null),
    ratios as (select *, sup_now / nullif(sal_now,0) rn, sup_prev / nullif(sal_prev,0) rp from base)
    select r1.*, (select avg(r2.rn) from ratios r2 where r2.id <> r1.id and r2.rn is not null) others from ratios r1
    where r1.sup_now > 20 and r1.rn is not null
  loop
    if r.rp is not null and r.rn > r.rp * 1.2 then
      n := n + private.add_alert('supply_vs_self:' || r.id || ':' || v_wk, 'consumption', 'warn', r.id,
        r.name || ': استهلاك أعلى من المعتاد',
        'تكلفة المواد لكل ١٠٠ د.ك مبيعات صارت ' || round(100 * r.rn, 1) || ' د.ك آخر أسبوعين، وكانت ' || round(100 * r.rp, 1) || ' قبلها.', '/inventory/sales');
    end if;
    if r.others is not null and r.rn > r.others * 1.25 then
      n := n + private.add_alert('supply_vs_others:' || r.id || ':' || v_wk, 'consumption', 'warn', r.id,
        r.name || ': يستهلك أكثر من باقي الفروع',
        'تكلفة المواد لكل ١٠٠ د.ك مبيعات ' || round(100 * r.rn, 1) || ' د.ك، ومتوسط باقي الفروع ' || round(100 * r.others, 1) || ' د.ك.', '/inventory/sales');
    end if;
  end loop;

  -- 3. one item used much more per sales than in the other branches (last 28 days)
  for r in
    with q as (
      select m.branch_id, m.item_id, sum(m.qty) qty, sum(private.mv_value(m)) val from stock_movements m
      where m.kind = 'transfer_in' and m.created_at >= v_ends - interval '28 days' and m.created_at < v_ends group by 1, 2),
    s as (select branch_id, sum(net_sales) ns from sales_daily where sale_date >= v_end - 28 and sale_date < v_end group by 1),
    k as (select q.*, q.qty / s.ns * 1000 per_k from q join s using (branch_id) where s.ns > 0),
    c as (select k1.*, (select percentile_cont(0.5) within group (order by k2.per_k) from k k2 where k2.item_id = k1.item_id and k2.branch_id <> k1.branch_id) med,
                (select count(*) from k k2 where k2.item_id = k1.item_id and k2.branch_id <> k1.branch_id) nb from k k1)
    select c.*, b.name bname, i.name_ar, u.name unit from c join branches b on b.id = c.branch_id join inv_items i on i.id = c.item_id left join inv_units u on u.id = i.unit_id
    where c.nb >= 2 and c.val > 50 and c.med > 0 and c.per_k > c.med * 1.35
  loop
    n := n + private.add_alert('item_vs_others:' || r.branch_id || ':' || r.item_id || ':' || v_wk, 'consumption', 'warn', r.branch_id,
      r.bname || ': ' || r.name_ar || ' أكثر من باقي الفروع',
      'لكل ١٠٠٠ د.ك مبيعات أخذ ' || round(r.per_k, 1) || ' ' || coalesce(r.unit,'') || '، والفروع الثانية ' || round(r.med::numeric, 1) || ' (+' || round(100 * (r.per_k / r.med::numeric - 1)) || '٪). آخر ٤ أسابيع.', '/inventory/movements');
  end loop;
  end if;

  -- 4. count shortage: moved to private.monitor_smart (weekly, against the branch's own normal consumption)

  -- 5. waste spike
  for r in
    select m.branch_id, b.name,
      sum(private.mv_value(m)) filter (where m.created_at >= v_today - 7) now7,
      sum(private.mv_value(m)) filter (where m.created_at < v_today - 7) / 4 usual
    from stock_movements m join branches b on b.id = m.branch_id
    where m.kind = 'waste' and m.created_at >= v_today - 35 group by 1, 2
  loop
    if coalesce(r.now7,0) > 5 and coalesce(r.now7,0) > 1.5 * coalesce(r.usual,0) then
      n := n + private.add_alert('waste:' || r.branch_id || ':' || v_wk, 'waste', 'warn', r.branch_id,
        r.name || ': الهدر زاد', 'هدر آخر ٧ أيام ' || round(r.now7, 3) || ' د.ك، والمعتاد بالأسبوع ' || round(coalesce(r.usual,0), 3) || ' د.ك.', '/inventory/reports');
    end if;
  end loop;

  -- 6. actions at odd hours (11pm - 5am Kuwait) in the last day
  for r in
    select m.branch_id, b.name, count(*) cnt, sum(private.mv_value(m)) val, string_agg(distinct e.full_name, '، ') who, min(m.created_at) first_at
    from stock_movements m join branches b on b.id = m.branch_id left join employees e on e.id = m.created_by
    where m.created_at >= now() - interval '1 day' and m.kind in ('manual','waste','count_adjust','transfer_out')
      and extract(hour from m.created_at at time zone 'Asia/Kuwait') not between 5 and 22
    group by 1, 2
  loop
    n := n + private.add_alert('odd_hours:' || r.branch_id || ':' || v_today, 'odd_hours', 'warn', r.branch_id,
      r.name || ': حركة مخزون بوقت غريب', r.cnt || ' حركة بعد ١١ بالليل أو قبل ٥ الصبح بقيمة ' || round(r.val, 3) || ' د.ك. سواها: ' || coalesce(r.who,'—'), '/inventory/movements');
  end loop;

  -- 7. big manual edits
  for r in
    select m.branch_id, b.name, sum(private.mv_value(m)) val, string_agg(distinct e.full_name, '، ') who
    from stock_movements m join branches b on b.id = m.branch_id left join employees e on e.id = m.created_by
    where m.kind = 'manual' and m.created_at >= now() - interval '1 day' group by 1, 2 having sum(private.mv_value(m)) > 20
  loop
    n := n + private.add_alert('manual:' || r.branch_id || ':' || v_today, 'manual', 'warn', r.branch_id,
      r.name || ': تعديل يدوي كبير على المخزون', 'تعديلات يدوية بقيمة ' || round(r.val, 3) || ' د.ك. سواها: ' || coalesce(r.who,'—'), '/inventory/movements');
  end loop;

  -- 8. invoices: waiting review too long, unusual size, problems at receipt
  for r in
    select i.id, coalesce(s.name, i.supplier_name_read, 'مورد') sname, i.invoice_no, i.received_at from purchase_invoices i left join suppliers s on s.id = i.supplier_id
    where i.status = 'review' and i.received_at < now() - interval '3 days'
  loop
    n := n + private.add_alert('inv_waiting:' || r.id, 'invoice', 'info', null, 'فاتورة ' || r.sname || ' تنتظر المراجعة من ٣ أيام',
      'رقم ' || coalesce(r.invoice_no,'—') || '. انستلمت ' || to_char(r.received_at at time zone 'Asia/Kuwait', 'YYYY-MM-DD'), '/inventory/invoices/' || r.id);
  end loop;
  for r in
    select i.id, s.name sname, i.invoice_no, i.total_due,
      (select avg(o.total_due) from purchase_invoices o where o.supplier_id = i.supplier_id and o.status = 'approved' and o.id <> i.id and o.created_at > now() - interval '120 days') usual
    from purchase_invoices i join suppliers s on s.id = i.supplier_id
    where i.received_at >= now() - interval '1 day' and i.total_due is not null
  loop
    if r.usual > 0 and r.total_due > 3 * r.usual then
      n := n + private.add_alert('inv_big:' || r.id, 'invoice', 'warn', null, 'فاتورة ' || r.sname || ' أكبر من العادة',
        'المبلغ ' || round(r.total_due, 3) || ' د.ك والمعتاد ' || round(r.usual, 3) || ' د.ك. تأكد من الكميات.', '/inventory/invoices/' || r.id);
    end if;
  end loop;
  for r in
    select i.id, coalesce(s.name, i.supplier_name_read) sname, count(*) cnt,
      string_agg(distinct case l.issue when 'return' then 'مرتجع' when 'free' then 'مجاني' when 'short' then 'ناقص' when 'discount' then 'خصم' end, '، ') kinds
    from purchase_invoices i join purchase_invoice_lines l on l.invoice_id = i.id left join suppliers s on s.id = i.supplier_id
    where i.received_at >= now() - interval '1 day' and l.issue <> 'none' group by 1, 2
  loop
    n := n + private.add_alert('inv_issues:' || r.id, 'invoice', 'info', null, 'مشاكل في بضاعة ' || coalesce(r.sname,''),
      r.cnt || ' صنف: ' || r.kinds, '/inventory/invoices/' || r.id);
  end loop;

  -- 9. bought dearer than another supplier's recent price
  for r in
    select l.invoice_id, i2.name_ar, s.name sname, l.unit_price / l.pack_factor cur, best.sname2, best.p
    from purchase_invoice_lines l join purchase_invoices i on i.id = l.invoice_id join suppliers s on s.id = i.supplier_id join inv_items i2 on i2.id = l.item_id
    cross join lateral (select s2.name sname2, si.last_price / nullif(si.pack_factor,0) p from supplier_items si join suppliers s2 on s2.id = si.supplier_id
       where si.item_id = l.item_id and si.supplier_id <> i.supplier_id and si.last_date > current_date - 90 order by 2 limit 1) best
    where i.approved_at >= now() - interval '1 day' and i.status = 'approved' and l.unit_price > 0 and best.p > 0 and l.unit_price / l.pack_factor > best.p * 1.15
  loop
    n := n + private.add_alert('cheaper:' || r.invoice_id || ':' || r.name_ar, 'price', 'info', null, r.name_ar || ' أرخص عند ' || r.sname2,
      'اشتريناه من ' || r.sname || ' بـ ' || round(r.cur, 3) || ' و' || r.sname2 || ' آخر سعر عنده ' || round(r.p, 3), '/inventory/invoices/' || r.invoice_id);
  end loop;

  -- 10. supplier payments due soon / late
  for r in
    select i.id, s.name sname, i.invoice_no, i.due_date, i.total_due - i.paid_amount rem from purchase_invoices i join suppliers s on s.id = i.supplier_id
    where i.status = 'approved' and i.payment_status <> 'paid' and i.due_date <= v_today + 3
  loop
    n := n + private.add_alert('due:' || r.id || ':' || case when r.due_date < v_today then 'late' else 'soon' end, 'payment',
      case when r.due_date < v_today then 'warn' else 'info' end, null,
      case when r.due_date < v_today then 'دفعة متأخرة: ' else 'دفعة قريبة: ' end || r.sname,
      'فاتورة ' || coalesce(r.invoice_no,'—') || ' باقي ' || round(r.rem, 3) || ' د.ك · الاستحقاق ' || r.due_date, '/inventory/invoices/' || r.id);
  end loop;

  n := n + private.monitor_smart();
  return json_build_object('new_alerts', n);
end $function$;

-- ROLLBACK: run 20261222_alerts_from_b2b_ROLLBACK.sql (puts the four functions back; the new tables stay, unused).
-- Data set by hand after the first load (names came from B2B, see b2b_daily_pull.md): the sauce is in the name, the dish is salmon.
-- update public.b2b_products set protein = 'salmon', grams = case id when 1731 then 100 else 150 end, source = 'manual' where id in (1731, 1732);
