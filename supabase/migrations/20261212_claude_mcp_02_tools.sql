-- 12 Dec 2026 — LoCarb MCP, part 2: the read-only tools Claude can call.
-- Every tool is STABLE (Postgres refuses any write inside it) and the edge function calls it with GET
-- (PostgREST runs GET in a READ ONLY transaction), so a tool can never change data.
-- Every tool starts with private.mcp_need(<departments>) — a person without the department gets «no_access».
-- No phone numbers, civil IDs, salaries, customer names or free-text reasons are returned by any tool.
-- Needs 20261212_claude_mcp_01_access.sql first.

-- date window helper: to = today (Kuwait) unless given, from = to − 30 days; at most 366 days
create or replace function private.mcp_dates(p_from date, p_to date, out d_from date, out d_to date)
 language plpgsql stable
as $$
begin
  d_to := coalesce(p_to, (now() at time zone 'Asia/Kuwait')::date);
  d_from := coalesce(p_from, d_to - 30);
  if d_from > d_to then raise exception 'from is after to' using errcode = '22023'; end if;
  if d_to - d_from > 366 then raise exception 'range too long (max 366 days)' using errcode = '22023'; end if;
end $$;

-- branches (anyone with any department)
create or replace function public.mcp_branches() returns json
 language plpgsql stable security definer set search_path to 'public'
as $$
begin
  perform private.mcp_need(variadic private.mcp_all_scopes());
  return (select coalesce(json_agg(json_build_object('name', name, 'name_en', name_en, 'central_kitchen', is_central_kitchen) order by name), '[]'::json)
            from branches where active);
end $$;

-- menu with calories (+ cost and margin for finance)
create or replace function public.mcp_menu(p_menu text default null, p_q text default null) returns json
 language plpgsql stable security definer set search_path to 'public'
as $$
declare fin boolean := private.mcp_has('claude_finance');
begin
  perform private.mcp_need('claude_media', 'claude_kitchen', 'claude_finance');
  return (select coalesce(json_agg(row_to_json(x)), '[]'::json) from (
    select mi.menu, mi.cat as category, r.name_ar, r.name_en, r.size_label, mi.price,
           t.kcal, t.protein, t.carbs, t.fat, t.allergens, t.portion_g,
           case when fin then round(t.cost::numeric, 3) end as cost,
           case when fin and mi.price > 0 and t.cost is not null then round(100 * (mi.price - t.cost) / mi.price, 1) end as margin_pct
      from (select * from menu_items mi
             where mi.active
               and (p_menu is null or mi.menu = p_menu)
               and (p_q is null or exists (select 1 from recipes r2 where r2.id = mi.recipe_id
                                              and (r2.name_ar ilike '%' || p_q || '%' or r2.name_en ilike '%' || p_q || '%')))
             order by mi.menu, mi.cat limit 200) mi
      join recipes r on r.id = mi.recipe_id
      cross join lateral private.recipe_totals(mi.recipe_id) t
     order by mi.menu, mi.cat, r.name_ar) x);
end $$;

-- one recipe with its lines and method (kitchen / finance)
create or replace function public.mcp_recipe(p_q text) returns json
 language plpgsql stable security definer set search_path to 'public'
as $$
declare fin boolean := private.mcp_has('claude_finance');
begin
  perform private.mcp_need('claude_kitchen', 'claude_finance');
  if coalesce(trim(p_q), '') = '' then raise exception 'say which recipe' using errcode = '22023'; end if;
  return (select coalesce(json_agg(row_to_json(x)), '[]'::json) from (
    select r.name_ar, r.name_en, r.kind, r.size_label, r.yield_g, r.yield_pcs, r.portion_g, r.prep_method, r.method,
           t.kcal, t.protein, t.carbs, t.fat, t.allergens,
           case when fin then round(t.cost::numeric, 3) end as cost,
           (select json_agg(json_build_object(
               'item', coalesce(i.name_ar, sr.name_ar), 'item_en', coalesce(i.name_en, sr.name_en),
               'sub_recipe', l.sub_recipe_id is not null, 'qty_gross', l.qty_gross, 'qty_net', l.qty_net,
               'unit', l.unit, 'note', l.note) order by l.line_no)
              from recipe_lines l left join inv_items i on i.id = l.item_id left join recipes sr on sr.id = l.sub_recipe_id
             where l.recipe_id = r.id) as lines
      from recipes r cross join lateral private.recipe_totals(r.id) t
     where r.active and not coalesce(r.is_test, false)
       and (r.name_ar ilike '%' || p_q || '%' or r.name_en ilike '%' || p_q || '%')
     order by (r.kind = 'dish') desc, length(r.name_ar) limit 5) x);
end $$;

-- best-selling dishes (Foodics product sales); money only for finance
create or replace function public.mcp_popular_dishes(p_from date default null, p_to date default null, p_branch text default null)
 returns json language plpgsql stable security definer set search_path to 'public'
as $$
declare d record; b uuid := private.mcp_branch(p_branch); fin boolean := private.mcp_has('claude_finance');
begin
  perform private.mcp_need('claude_media', 'claude_finance');
  select * into d from private.mcp_dates(p_from, p_to);
  return json_build_object('from', d.d_from, 'to', d.d_to, 'branch', (select name from branches where id = b),
    'dishes', (select coalesce(json_agg(row_to_json(x)), '[]'::json) from (
      select f.product_name as dish, sum(f.qty) as qty, case when fin then round(sum(f.net_sales)::numeric, 3) end as net_sales
        from foodics_product_sales f
       where f.period_to >= d.d_from and f.period_from <= d.d_to and (b is null or f.branch_id = b)   -- weekly Foodics periods that overlap the window
       group by f.product_name order by sum(f.qty) desc nulls last limit 50) x));
end $$;

-- ad campaigns (media)
create or replace function public.mcp_ads(p_q text default null) returns json
 language plpgsql stable security definer set search_path to 'public'
as $$
begin
  perform private.mcp_need('claude_media');
  return (select coalesce(json_agg(row_to_json(x)), '[]'::json) from (
    select name, platform, ad_format, product, status, start_on, end_on, daily_budget_usd, audience,
           landing_url, ad_text, notes
      from ad_campaigns
     where p_q is null or name ilike '%' || p_q || '%' or product ilike '%' || p_q || '%'
     order by coalesce(start_on, '1900-01-01') desc limit 100) x);
end $$;

-- stock levels (inventory); value only for finance/inventory
create or replace function public.mcp_stock(p_q text default null, p_branch text default null, p_low boolean default false)
 returns json language plpgsql stable security definer set search_path to 'public'
as $$
declare b uuid := private.mcp_branch(p_branch);
begin
  perform private.mcp_need('claude_inventory');
  return json_build_object(
    'items', (select coalesce(json_agg(row_to_json(x)), '[]'::json) from (
      select br.name as branch, i.name_ar as item, i.name_en as item_en, c.name as category, u.name as unit,
             s.qty, i.min_qty, i.is_critical, (s.qty < coalesce(i.min_qty, 0)) as below_min,
             round((s.qty * coalesce(i.avg_cost, i.last_price, 0))::numeric, 3) as value, s.updated_at
        from stock_levels s join inv_items i on i.id = s.item_id join branches br on br.id = s.branch_id
        left join inv_categories c on c.id = i.category_id left join inv_units u on u.id = i.unit_id
       where i.active and i.merged_into is null
         and (b is null or s.branch_id = b)
         and (p_q is null or i.name_ar ilike '%' || p_q || '%' or i.name_en ilike '%' || p_q || '%' or c.name ilike '%' || p_q || '%')
         and (not coalesce(p_low, false) or s.qty < coalesce(i.min_qty, 0))
       order by br.name, i.name_ar limit 300) x),
    'branch_totals', (select coalesce(json_agg(row_to_json(y)), '[]'::json) from (
      select br.name as branch, count(*) as items, round(sum(s.qty * coalesce(i.avg_cost, i.last_price, 0))::numeric, 3) as value
        from stock_levels s join inv_items i on i.id = s.item_id join branches br on br.id = s.branch_id
       where i.active and i.merged_into is null and (b is null or s.branch_id = b)
       group by br.name order by br.name) y));
end $$;

-- stock movements summary incl. waste (inventory)
create or replace function public.mcp_stock_moves(p_from date default null, p_to date default null, p_branch text default null, p_kind text default null)
 returns json language plpgsql stable security definer set search_path to 'public'
as $$
declare d record; b uuid := private.mcp_branch(p_branch);
begin
  perform private.mcp_need('claude_inventory');
  select * into d from private.mcp_dates(p_from, p_to);
  return json_build_object('from', d.d_from, 'to', d.d_to,
    'by_kind', (select coalesce(json_agg(row_to_json(x)), '[]'::json) from (
      select br.name as branch, m.kind, count(*) as moves, round(sum(private.mv_value(m))::numeric, 3) as value
        from stock_movements m join branches br on br.id = m.branch_id
       where (m.created_at at time zone 'Asia/Kuwait')::date between d.d_from and d.d_to
         and (b is null or m.branch_id = b) and (p_kind is null or m.kind = p_kind)
       group by br.name, m.kind order by br.name, m.kind) x),
    'top_items', (select coalesce(json_agg(row_to_json(y)), '[]'::json) from (
      select i.name_ar as item, m.kind, round(sum(m.qty)::numeric, 3) as qty, round(sum(private.mv_value(m))::numeric, 3) as value
        from stock_movements m join inv_items i on i.id = m.item_id
       where (m.created_at at time zone 'Asia/Kuwait')::date between d.d_from and d.d_to
         and (b is null or m.branch_id = b) and (p_kind is null or m.kind = p_kind)
       group by i.name_ar, m.kind order by abs(sum(private.mv_value(m))) desc nulls last limit 40) y));
end $$;

-- supplier invoices (inventory / finance)
create or replace function public.mcp_purchases(p_from date default null, p_to date default null, p_supplier text default null)
 returns json language plpgsql stable security definer set search_path to 'public'
as $$
declare d record;
begin
  perform private.mcp_need('claude_inventory', 'claude_finance');
  select * into d from private.mcp_dates(p_from, p_to);
  return json_build_object('from', d.d_from, 'to', d.d_to,
    'invoices', (select coalesce(json_agg(row_to_json(x)), '[]'::json) from (
      select coalesce(s.name, p.supplier_name_read) as supplier, p.invoice_no, p.invoice_date, br.name as branch,
             p.status, p.total_read as total, p.total_due, p.paid_amount, p.payment_status, p.due_date
        from purchase_invoices p left join suppliers s on s.id = p.supplier_id left join branches br on br.id = p.branch_id
       where p.invoice_date between d.d_from and d.d_to
         and (p_supplier is null or s.name ilike '%' || p_supplier || '%' or p.supplier_name_read ilike '%' || p_supplier || '%')
       order by p.invoice_date desc limit 200) x),
    'by_supplier', (select coalesce(json_agg(row_to_json(y)), '[]'::json) from (
      select coalesce(s.name, p.supplier_name_read) as supplier, count(*) as invoices, round(sum(p.total_read)::numeric, 3) as total,
             round(sum(coalesce(p.total_due, p.total_read) - coalesce(p.paid_amount, 0))::numeric, 3) as unpaid
        from purchase_invoices p left join suppliers s on s.id = p.supplier_id
       where p.invoice_date between d.d_from and d.d_to and p.status <> 'rejected'
         and (p_supplier is null or s.name ilike '%' || p_supplier || '%' or p.supplier_name_read ilike '%' || p_supplier || '%')
       group by 1 order by 3 desc nulls last limit 50) y));
end $$;

-- suppliers (no phone/email)
create or replace function public.mcp_suppliers(p_q text default null) returns json
 language plpgsql stable security definer set search_path to 'public'
as $$
begin
  perform private.mcp_need('claude_inventory', 'claude_finance');
  return (select coalesce(json_agg(row_to_json(x)), '[]'::json) from (
    select s.name, s.status, s.categories, s.area, s.payment_terms, s.credit_days, s.preferred_payment, s.delivery_days,
           s.order_cutoff, s.min_order, s.contract_expiry, s.licence_expiry,
           (select round(sum(p.total_read)::numeric, 3) from purchase_invoices p where p.supplier_id = s.id and p.status <> 'rejected') as invoiced_total,
           (select round(sum(sp.amount)::numeric, 3) from supplier_payments sp where sp.supplier_id = s.id) as paid_total
      from suppliers s
     where p_q is null or s.name ilike '%' || p_q || '%' or s.categories::text ilike '%' || p_q || '%'
     order by s.name limit 100) x);
end $$;

-- branch requests to the central kitchen (inventory)
create or replace function public.mcp_branch_requests(p_from date default null, p_to date default null, p_branch text default null)
 returns json language plpgsql stable security definer set search_path to 'public'
as $$
declare d record; b uuid := private.mcp_branch(p_branch);
begin
  perform private.mcp_need('claude_inventory');
  select * into d from private.mcp_dates(p_from, p_to);
  return json_build_object('from', d.d_from, 'to', d.d_to,
    'by_branch', (select coalesce(json_agg(row_to_json(x)), '[]'::json) from (
      select br.name as branch, rq.status, count(*) as requests
        from branch_requests rq join branches br on br.id = rq.branch_id
       where (rq.created_at at time zone 'Asia/Kuwait')::date between d.d_from and d.d_to and (b is null or rq.branch_id = b)
       group by br.name, rq.status order by br.name, rq.status) x),
    'short_items', (select coalesce(json_agg(row_to_json(y)), '[]'::json) from (
      select i.name_ar as item, round(sum(l.requested_qty)::numeric, 3) as requested, round(sum(l.sent_qty)::numeric, 3) as sent,
             round(sum(l.received_qty)::numeric, 3) as received
        from branch_request_lines l join branch_requests rq on rq.id = l.request_id join inv_items i on i.id = l.item_id
       where (rq.created_at at time zone 'Asia/Kuwait')::date between d.d_from and d.d_to and (b is null or rq.branch_id = b)
       group by i.name_ar having sum(coalesce(l.sent_qty, 0)) < sum(l.requested_qty)
       order by sum(l.requested_qty) - sum(coalesce(l.sent_qty, 0)) desc limit 30) y));
end $$;

-- branch sales (finance)
create or replace function public.mcp_sales(p_from date default null, p_to date default null, p_branch text default null)
 returns json language plpgsql stable security definer set search_path to 'public'
as $$
declare d record; b uuid := private.mcp_branch(p_branch);
begin
  perform private.mcp_need('claude_finance');
  select * into d from private.mcp_dates(p_from, p_to);
  return json_build_object('from', d.d_from, 'to', d.d_to,
    'by_branch', (select coalesce(json_agg(row_to_json(x)), '[]'::json) from (
      select br.name as branch, round(sum(s.net_sales)::numeric, 3) as net_sales, round(sum(s.gross_sales)::numeric, 3) as gross_sales,
             sum(s.order_count) as orders, round(sum(s.discount_amount)::numeric, 3) as discounts,
             round(sum(s.void_amount)::numeric, 3) as voids, round(sum(s.return_amount)::numeric, 3) as returns
        from sales_daily s join branches br on br.id = s.branch_id
       where s.sale_date between d.d_from and d.d_to and (b is null or s.branch_id = b)
       group by br.name order by 2 desc nulls last) x),
    'by_day', (select coalesce(json_agg(row_to_json(y)), '[]'::json) from (
      select s.sale_date as day, round(sum(s.net_sales)::numeric, 3) as net_sales, sum(s.order_count) as orders
        from sales_daily s where s.sale_date between d.d_from and d.d_to and (b is null or s.branch_id = b)
       group by s.sale_date order by s.sale_date) y));
end $$;

-- vacuum (ready meals) sales, aggregates only — no customer names or phones
create or replace function public.mcp_vacuum_sales(p_from date default null, p_to date default null)
 returns json language plpgsql stable security definer set search_path to 'public'
as $$
declare d record;
begin
  perform private.mcp_need('claude_finance');
  select * into d from private.mcp_dates(p_from, p_to);
  return json_build_object('from', d.d_from, 'to', d.d_to,
    'by_status', (select coalesce(json_agg(row_to_json(x)), '[]'::json) from (
      select status, count(*) as orders, round(sum(total)::numeric, 3) as total, sum(meals_count) as meals
        from vacuum_orders where (created_at at time zone 'Asia/Kuwait')::date between d.d_from and d.d_to
       group by status order by status) x),
    'top_meals', (select coalesce(json_agg(row_to_json(y)), '[]'::json) from (
      select it->>'name_ar' as meal, sum((it->>'qty')::numeric) as qty,
             round(sum((it->>'qty')::numeric * (it->>'price')::numeric), 3) as sales,
             round(sum((it->>'qty')::numeric * nullif(it->>'cost', '')::numeric), 3) as cost
        from vacuum_orders o cross join lateral jsonb_array_elements(o.items) it
       where (o.created_at at time zone 'Asia/Kuwait')::date between d.d_from and d.d_to and o.status <> 'cancel'
       group by 1 order by 2 desc nulls last limit 30) y));
end $$;

-- staff list (no salary, phone, civil id, passport, address, birth date, nationality)
create or replace function public.mcp_staff(p_branch text default null, p_q text default null) returns json
 language plpgsql stable security definer set search_path to 'public'
as $$
declare b uuid := private.mcp_branch(p_branch);
begin
  perform private.mcp_need('claude_staff');
  return (select coalesce(json_agg(row_to_json(x)), '[]'::json) from (
    select e.full_name as name, e.name_en, e.job_title, r.name as role, br.name as branch, sh.name as shift,
           e.hire_date, e.work_mode, e.is_branch_manager, e.is_driver
      from employees e left join roles r on r.id = e.role_id left join branches br on br.id = e.branch_id
      left join shifts sh on sh.id = e.shift_id
     where e.active and (b is null or e.branch_id = b)
       and (p_q is null or e.full_name ilike '%' || p_q || '%' or e.name_en ilike '%' || p_q || '%' or e.job_title ilike '%' || p_q || '%')
     order by br.name, e.full_name limit 300) x);
end $$;

-- attendance summary per person
create or replace function public.mcp_attendance(p_from date default null, p_to date default null, p_branch text default null)
 returns json language plpgsql stable security definer set search_path to 'public'
as $$
declare d record; b uuid := private.mcp_branch(p_branch);
begin
  perform private.mcp_need('claude_staff');
  select * into d from private.mcp_dates(p_from, p_to);
  return json_build_object('from', d.d_from, 'to', d.d_to,
    'people', (select coalesce(json_agg(row_to_json(x)), '[]'::json) from (
      select e.full_name as name, br.name as branch, count(a.*) as days_present,
             count(*) filter (where a.late_minutes > 0) as late_days, coalesce(sum(a.late_minutes), 0) as late_minutes,
             count(*) filter (where a.check_in_at is not null and a.check_out_at is null) as missing_checkout,
             count(*) filter (where a.inside_geofence is false) as outside_geofence
        from employees e left join branches br on br.id = e.branch_id
        left join attendance a on a.employee_id = e.id and a.work_date between d.d_from and d.d_to
       where e.active and (b is null or e.branch_id = b)
       group by e.full_name, br.name order by br.name, e.full_name limit 300) x));
end $$;

-- leaves (no reason text)
create or replace function public.mcp_leaves(p_from date default null, p_to date default null) returns json
 language plpgsql stable security definer set search_path to 'public'
as $$
declare d record;
begin
  perform private.mcp_need('claude_staff');
  select * into d from private.mcp_dates(p_from, p_to);
  return (select coalesce(json_agg(row_to_json(x)), '[]'::json) from (
    select e.full_name as name, br.name as branch, lt.name as type, l.start_date, l.end_date, l.days, l.status
      from leave_requests l join employees e on e.id = l.employee_id left join branches br on br.id = e.branch_id
      left join leave_types lt on lt.id = l.leave_type_id
     where l.start_date <= d.d_to and l.end_date >= d.d_from
     order by l.start_date desc limit 300) x);
end $$;

-- fleet
create or replace function public.mcp_fleet() returns json
 language plpgsql stable security definer set search_path to 'public'
as $$
begin
  perform private.mcp_need('claude_fleet');
  return json_build_object(
    'vehicles', (select coalesce(json_agg(row_to_json(x)), '[]'::json) from (
      select v.name, v.plate, e.full_name as driver, br.name as branch, v.last_at, v.last_lat, v.last_lng, v.last_speed,
             v.ignition, v.speed_limit, v.last_overspeed_at
        from fleet_vehicles v left join employees e on e.id = v.driver_id left join branches br on br.id = v.branch_id
       order by v.name) x),
    'alerts_7d', (select coalesce(json_agg(row_to_json(y)), '[]'::json) from (
      select v.name as vehicle, f.kind, count(*) as times, max(f.at) as last_at
        from fleet_events f join fleet_vehicles v on v.id = f.vehicle_id
       where f.at > now() - interval '7 days'
       group by v.name, f.kind order by 3 desc) y));
end $$;

do $$
declare f text;
begin
  foreach f in array array['mcp_branches()','mcp_menu(text,text)','mcp_recipe(text)','mcp_popular_dishes(date,date,text)','mcp_ads(text)',
    'mcp_stock(text,text,boolean)','mcp_stock_moves(date,date,text,text)','mcp_purchases(date,date,text)','mcp_suppliers(text)',
    'mcp_branch_requests(date,date,text)','mcp_sales(date,date,text)','mcp_vacuum_sales(date,date)','mcp_staff(text,text)',
    'mcp_attendance(date,date,text)','mcp_leaves(date,date)','mcp_fleet()']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ROLLBACK:
-- drop function if exists public.mcp_branches(), public.mcp_menu(text,text), public.mcp_recipe(text), public.mcp_popular_dishes(date,date,text),
--   public.mcp_ads(text), public.mcp_stock(text,text,boolean), public.mcp_stock_moves(date,date,text,text), public.mcp_purchases(date,date,text),
--   public.mcp_suppliers(text), public.mcp_branch_requests(date,date,text), public.mcp_sales(date,date,text), public.mcp_vacuum_sales(date,date),
--   public.mcp_staff(text,text), public.mcp_attendance(date,date,text), public.mcp_leaves(date,date), public.mcp_fleet(),
--   private.mcp_dates(date,date);
