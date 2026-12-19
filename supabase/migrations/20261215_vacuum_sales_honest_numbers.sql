-- Vacuum sales page, honest numbers (Dec 15):
-- 1) period tiles get "same period so far" comparisons: yesterday up to this hour, last week up to this weekday+hour,
--    last month up to this day+hour (Kuwait time). Old keys stay so the old page keeps working.
-- 2) each period also returns how much of its sales has no recipe cost (cost_missing_kd) so the page can say how far off profit can be.
CREATE OR REPLACE FUNCTION public.vacuum_sales_report(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
declare
  v_now timestamp := (now() at time zone 'Asia/Kuwait');
  v_today date := v_now::date;
  v_tod interval := v_now - v_today::timestamp;                    -- time since midnight, Kuwait
  v_from date; v_to date; v_week date; v_month date; v_lm date; v_lm_same date; res jsonb;
begin
  if not private.has_perm('vacuum_reports') then raise exception 'no_perm'; end if;
  v_week := v_today - extract(dow from v_today)::int;              -- week starts Sunday
  v_month := date_trunc('month', v_today)::date;
  v_lm := (v_month - interval '1 month')::date;
  v_lm_same := least(v_lm + (v_today - v_month), v_month - 1);     -- same day number last month (clamped to its last day)
  v_from := coalesce(p_from, v_month); v_to := coalesce(p_to, v_today);
  if v_to < v_from or v_to - v_from > 400 then raise exception 'bad_range'; end if;

  with o as (
    select vo.*, (vo.created_at at time zone 'Asia/Kuwait')::date as d, (vo.created_at at time zone 'Asia/Kuwait') as kt,
           extract(hour from vo.created_at at time zone 'Asia/Kuwait')::int as h,
           (vo.status <> 'cancel' and coalesce(vo.pay_status, 'paid') = 'paid') as sale
      from vacuum_orders vo
     where vo.created_at >= ((least(v_from, v_lm))::timestamp at time zone 'Asia/Kuwait')
  ),
  li as (
    select o.id, o.d, o.sale, i->>'recipe_id' as rid, i->>'name_ar' as name, coalesce(i->>'size', '100') as size, coalesce(i->>'name_en', '') as name_en,
           (i->>'qty')::int as qty, (i->>'price')::numeric as price,
           coalesce((i->>'cost')::numeric, (select case when t.line_count > 0 then t.cost end from private.recipe_totals((i->>'recipe_id')::uuid) t)) as cost
      from o, jsonb_array_elements(o.items) i
  ),
  oc as (select id, sum(qty * coalesce(cost, 0)) as cost, bool_or(cost is null) as miss,
                coalesce(sum(qty * price) filter (where cost is null), 0) as miss_kd from li group by id),
  os as (select o.*, coalesce(oc.cost, 0) as cost, coalesce(oc.miss_kd, 0) as miss_kd from o left join oc on oc.id = o.id),
  per as (
    -- half-open Kuwait-time windows [a, b)
    select k, jsonb_build_object(
      'orders', count(*) filter (where sale), 'meals', coalesce(sum(meals_count) filter (where sale), 0),
      'revenue', coalesce(sum(total) filter (where sale), 0), 'cost', round(coalesce(sum(cost) filter (where sale), 0), 3),
      'profit', round(coalesce(sum(total - cost) filter (where sale), 0), 3),
      'cost_missing_kd', round(coalesce(sum(miss_kd) filter (where sale), 0), 3),
      'cancelled', count(*) filter (where status = 'cancel')) as v
    from (values ('today', v_today::timestamp, (v_today + 1)::timestamp),
                 ('yesterday', (v_today - 1)::timestamp, v_today::timestamp),
                 ('yesterday_sofar', (v_today - 1)::timestamp, (v_today - 1)::timestamp + v_tod),
                 ('week', v_week::timestamp, (v_today + 1)::timestamp),
                 ('last_week', (v_week - 7)::timestamp, v_week::timestamp),
                 ('last_week_sofar', (v_week - 7)::timestamp, (v_today - 7)::timestamp + v_tod),
                 ('month', v_month::timestamp, (v_today + 1)::timestamp),
                 ('last_month', v_lm::timestamp, v_month::timestamp),
                 ('last_month_sofar', v_lm::timestamp, case when v_lm + (v_today - v_month) >= v_month then v_month::timestamp
                                                            else v_lm_same::timestamp + v_tod end)) p(k, a, b)
    left join os on os.kt >= p.a and os.kt < p.b
    group by k
  ),
  rg as (select * from os where d between v_from and v_to),
  rl as (select * from li where d between v_from and v_to and sale)
  select jsonb_build_object(
    'today', v_today, 'from', v_from, 'to', v_to, 'now', to_char(v_now, 'HH24:MI'),
    'kpi', (select jsonb_object_agg(k, v) from per),
    'range', (select jsonb_build_object(
        'orders', count(*) filter (where sale), 'meals', coalesce(sum(meals_count) filter (where sale), 0),
        'revenue', coalesce(sum(total) filter (where sale), 0), 'cost', round(coalesce(sum(cost) filter (where sale), 0), 3),
        'profit', round(coalesce(sum(total - cost) filter (where sale), 0), 3),
        'avg_order', round(coalesce(avg(total) filter (where sale), 0), 3),
        'customers', count(distinct phone) filter (where sale),
        'repeat', (select count(*) from (select phone from rg where sale group by phone having count(*) > 1) z),
        'cancelled', count(*) filter (where status = 'cancel'), 'cancelled_value', coalesce(sum(total) filter (where status = 'cancel'), 0),
        'unpaid', count(*) filter (where pay = 'tap' and coalesce(pay_status, '') <> 'paid' and status <> 'cancel'),
        'asap', count(*) filter (where sale and delivery_type = 'asap'), 'scheduled', count(*) filter (where sale and delivery_type = 'scheduled'),
        'cost_missing', (select count(*) from li where li.d between v_from and v_to and li.sale and li.cost is null),
        'cost_missing_kd', round(coalesce(sum(miss_kd) filter (where sale), 0), 3)) from rg),
    'daily', (select jsonb_agg(jsonb_build_object('d', g.d, 'orders', coalesce(x.orders, 0), 'meals', coalesce(x.meals, 0),
                     'revenue', coalesce(x.revenue, 0), 'profit', coalesce(x.profit, 0)) order by g.d)
                from generate_series(v_from, v_to, interval '1 day') g(d)
                left join (select d, count(*) orders, sum(meals_count) meals, sum(total) revenue, round(sum(total - cost), 3) profit
                             from rg where sale group by d) x on x.d = g.d::date),
    'products', (select coalesce(jsonb_agg(p order by p->>'revenue' desc), '[]') from (
                   select jsonb_build_object('name', regexp_replace(name, '^\s*فاكيوم\s+', ''), 'size', size, 'qty', sum(qty),
                     'revenue', sum(qty * price), 'cost', round(sum(qty * coalesce(cost, 0)), 3),
                     'profit', round(sum(qty * (price - coalesce(cost, 0))), 3), 'cost_missing', bool_or(cost is null)) p
                   from rl group by 1 is not null, name, size) z),
    'cats', (select coalesce(jsonb_agg(jsonb_build_object('cat', cat, 'qty', q, 'revenue', r, 'profit', pr) order by r desc), '[]') from (
               select coalesce((select m.cat from menu_items m where m.recipe_id::text = rid and m.menu = 'vacuum'), case when name_en ~* '(fish|tilapia)' then 'fish' when name_en ~* '(beef|steak|meat ?ball)' then 'beef' else 'chicken' end) cat,
                      sum(qty) q, sum(qty * price) r, round(sum(qty * (price - coalesce(cost, 0))), 3) pr from rl group by 1) z),
    'sizes', (select coalesce(jsonb_agg(jsonb_build_object('size', size, 'qty', q, 'revenue', r) order by size), '[]')
                from (select size, sum(qty) q, sum(qty * price) r from rl group by size) z),
    'pay', (select coalesce(jsonb_agg(jsonb_build_object('pay', case when pay = 'tap' then coalesce(pay_method, 'tap') else pay end, 'orders', n, 'revenue', r) order by r desc), '[]')
              from (select pay, pay_method, count(*) n, sum(total) r from rg where sale group by pay, pay_method) z),
    'hours', (select coalesce(jsonb_agg(jsonb_build_object('h', h, 'orders', n) order by h), '[]') from (select h, count(*) n from rg where sale group by h) z),
    'areas', (select coalesce(jsonb_agg(jsonb_build_object('area', a, 'orders', n, 'revenue', r) order by r desc), '[]')
                from (select coalesce(nullif(governorate, '') || ' · ', '') || area a, count(*) n, sum(total) r from rg where sale group by 1 order by 3 desc limit 10) z),
    'top_customers', (select coalesce(jsonb_agg(jsonb_build_object('name', nm, 'phone', phone, 'orders', n, 'revenue', r) order by r desc), '[]')
                from (select phone, max(customer_name) nm, count(*) n, sum(total) r from rg where sale group by phone order by 4 desc limit 5) z)
  ) into res;
  return res;
end $function$;
-- Where orders come from, honest shares (Dec 15):
-- tracking started with the first tagged order (12 Nov, Kuwait). Orders before that are 'before_tracking' and are shown apart
-- (tracked_kd / tracked_orders exclude them, so percentages only cover the tracked period).
-- After tracking started, an order with no source is a customer who came with no link: split into returning ('direct_return')
-- and new ('direct_new'). TikTok links get their own source. Each campaign row carries the ad names from ad_campaigns.
CREATE OR REPLACE FUNCTION public.vacuum_sales_sources(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare res jsonb; v_since timestamptz;
begin
  if not private.is_owner() then raise exception 'forbidden'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then raise exception 'bad_range'; end if;
  -- first tagged order (12 Nov 23:56 Kuwait); untagged orders before it are 'before_tracking'
  select coalesce(min(o.created_at), timestamptz '2026-11-12 21:00+00')
    into v_since from vacuum_order_source s join vacuum_orders o on o.no = s.order_no;
  with o as (
    select o.no, o.total, s.utm_source, s.utm_campaign, s.referrer,
      case
        when s.order_no is null and o.created_at < v_since then 'before_tracking'
        when s.order_no is null and exists (select 1 from vacuum_orders p where p.phone = o.phone and p.status <> 'cancel' and p.created_at < o.created_at) then 'direct_return'
        when s.order_no is null then 'direct_new'
        when lower(coalesce(s.utm_source,'')) in ('links','bio','linktree','linkinbio') then 'links'
        when lower(coalesce(s.utm_source,'')) in ('instagram','facebook','meta','ig','fb') or s.fbclid is not null then 'instagram'
        when lower(coalesce(s.utm_source,'')) in ('snapchat','snap') or s.sccid is not null then 'snapchat'
        when lower(coalesce(s.utm_source,'')) in ('tiktok','tt') then 'tiktok'
        when s.referrer ~* 'locarbkw\.com/links' then 'links'
        when s.referrer ~* 'google\.' then 'google'
        when s.referrer ~* 'instagram|facebook' then 'instagram_free'
        when s.referrer ~* 'snapchat' then 'snapchat_free'
        when s.referrer ~* 'wa\.me|whatsapp' then 'whatsapp'
        else 'other' end as src
    from vacuum_orders o left join vacuum_order_source s on s.order_no = o.no
    where o.status <> 'cancel' and (o.created_at at time zone 'Asia/Kuwait')::date between p_from and p_to)
  select jsonb_build_object(
    'by_source', coalesce((select jsonb_agg(x order by x.kd desc) from (select src, count(*) orders, coalesce(sum(total),0) kd from o group by src) x), '[]'::jsonb),
    'by_campaign', coalesce((select jsonb_agg(y order by y.kd desc) from (
        select src, coalesce(utm_campaign,'') campaign, count(*) orders, coalesce(sum(total),0) kd,
               (select coalesce(jsonb_agg(distinct c.name), '[]'::jsonb) from ad_campaigns c
                 where c.utm_campaign = o.utm_campaign and c.platform = o.src) names
          from o where src in ('instagram','snapchat','tiktok') group by 1, 2, utm_campaign) y), '[]'::jsonb),
    'tracked_orders', (select count(*) from o where src <> 'before_tracking'),
    'tracked_kd', (select coalesce(sum(total), 0) from o where src <> 'before_tracking'),
    'tracking_since', (v_since at time zone 'Asia/Kuwait')::date) into res;
  return res;
end $function$;
-- End-of-month forecast, honest ads line (Dec 15):
-- ad spend also in KWD (USD x 0.307, fixed approx rate), the sales that came from ad links (tracked orders from
-- Instagram/Facebook/Snapchat/TikTok ads) in the same 7 days, and how many of those 7 days have no spend rows.
-- The old profit_per_usd (ALL profit / ad dollars) stays for the old page but the new page no longer shows it.
-- Costs block gains missing_share_pct: the share of month sales whose recipe cost is missing.
CREATE OR REPLACE FUNCTION public.vacuum_sales_forecast()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private'
AS $function$
declare
  v_today date := (now() at time zone 'Asia/Kuwait')::date;
  v_m0 date := date_trunc('month', v_today)::date;
  v_m1 date := (date_trunc('month', v_today) + interval '1 month - 1 day')::date;
  v_pv numeric;
  v_usd_kd constant numeric := 0.307;
  a record; s record;
  g_rev numeric; g_pr numeric; g_prev numeric;
  bz_mtd numeric; bz7 numeric; ads7 numeric; ads_p7 numeric; ads_days7 int; ad_kd7 numeric; ad_n7 int;
  res jsonb;
begin
  if not private.has_perm('vacuum_reports') then raise exception 'no_perm'; end if;
  select coalesce(point_value_kd, 0.001) into v_pv from bezat_config where id = 1;

  -- Recipe cost once per recipe, and only for lines with no stored cost
  -- (before: recipe_totals ran for every line of 42 days ~ 28 s, over the 8 s page limit, so the box hid itself).
  create temp table if not exists _vf_rc(rid uuid primary key, cost numeric) on commit drop;
  truncate _vf_rc;
  insert into _vf_rc
  select r.rid, (select case when t.line_count > 0 then t.cost end from private.recipe_totals(r.rid) t)
    from (select distinct (i->>'recipe_id')::uuid rid
            from vacuum_orders vo cross join jsonb_array_elements(vo.items) i
           where vo.created_at >= ((v_today - 42)::timestamp at time zone 'Asia/Kuwait')
             and vo.status <> 'cancel'
             and i->>'cost' is null and i->>'recipe_id' is not null) r;

  create temp table if not exists _vf_day(d date primary key, rev numeric, pr numeric, n int, paid numeric, miss_lines int, miss_rev numeric) on commit drop;
  truncate _vf_day;
  insert into _vf_day
  select g::date, coalesce(x.rev, 0), coalesce(x.pr, 0), coalesce(x.n, 0), coalesce(x.paid, 0), coalesce(x.ml, 0), coalesce(x.mr, 0)
    from generate_series(v_today - 42, v_today, interval '1 day') g
    left join (
      select (vo.created_at at time zone 'Asia/Kuwait')::date d,
             sum(vo.total) rev, count(*) n,
             sum(vo.total) filter (where vo.pay_status = 'paid') paid,
             sum(vo.total - coalesce(c.cost, 0)) pr,
             sum(c.miss) ml, sum(c.miss_rev) mr
        from vacuum_orders vo
        cross join lateral (
          select sum((i->>'qty')::int * coalesce((i->>'cost')::numeric, rt.cost)) cost,
                 count(*) filter (where coalesce((i->>'cost')::numeric, rt.cost) is null) miss,
                 sum((i->>'qty')::int * coalesce((i->>'price')::numeric, 0)) filter (where coalesce((i->>'cost')::numeric, rt.cost) is null) miss_rev
            from jsonb_array_elements(vo.items) i
            left join _vf_rc rt on i->>'cost' is null and rt.rid = (i->>'recipe_id')::uuid) c
       where vo.created_at >= ((v_today - 42)::timestamp at time zone 'Asia/Kuwait')
         and vo.status <> 'cancel'
       group by 1) x on x.d = g::date;

  select
    sum(rev) filter (where d between v_today - 7 and v_today - 1) r7,
    sum(rev) filter (where d between v_today - 14 and v_today - 8) rp7,
    sum(pr) filter (where d between v_today - 7 and v_today - 1) p7,
    sum(pr) filter (where d between v_today - 14 and v_today - 8) pp7,
    sum(pr) filter (where d between v_today - 21 and v_today - 15) ppp7,
    sum(rev) filter (where d between v_m0 and v_today - 1) rev_done,
    sum(pr) filter (where d between v_m0 and v_today - 1) pr_done,
    sum(rev) filter (where d = v_today) rev_today,
    sum(pr) filter (where d = v_today) pr_today,
    sum(n) filter (where d between v_m0 and v_today) orders_mtd,
    sum(paid) filter (where d between v_m0 and v_today) paid_mtd,
    sum(miss_lines) filter (where d between v_m0 and v_today) miss_mtd,
    sum(miss_rev) filter (where d between v_m0 and v_today) miss_rev_mtd,
    sum(miss_lines) filter (where d between v_today - 14 and v_today - 1) miss_base
  into a from _vf_day;

  g_rev := case when coalesce(a.rp7, 0) > 0 then least(greatest(a.r7 / a.rp7 - 1, -0.5), 1) else 0 end;
  g_pr  := case when coalesce(a.pp7, 0) > 0 then least(greatest(a.p7 / a.pp7 - 1, -0.5), 1) else 0 end;
  g_prev := case when coalesce(a.ppp7, 0) > 0 then least(greatest(a.pp7 / a.ppp7 - 1, -0.5), 1) end;

  with w as (
    select extract(isodow from d)::int dw, avg(pr) / nullif((select avg(pr) from _vf_day where d between v_today - 28 and v_today - 1), 0) wp,
           avg(rev) / nullif((select avg(rev) from _vf_day where d between v_today - 28 and v_today - 1), 0) wr
      from _vf_day where d between v_today - 28 and v_today - 1 group by 1
  ),
  f as (
    select g::date d, (g::date - v_today) k,
           coalesce(w.wp, 1) wp, coalesce(w.wr, 1) wr
      from generate_series(v_today, v_m1, interval '1 day') g
      left join w on w.dw = extract(isodow from g)::int
  ),
  p as (
    select d, k,
      (a.p7 / 7.0) * wp as pr_flat,
      (a.p7 / 7.0) * wp * power(1 + g_pr, (1 - power(0.9, k + 1)) / 0.1 / 7.0) as pr_exp,
      (a.p7 / 7.0) * wp * power(1 + g_pr, (k + 1) / 7.0) as pr_fast,
      (a.r7 / 7.0) * wr as rev_flat,
      (a.r7 / 7.0) * wr * power(1 + g_rev, (1 - power(0.9, k + 1)) / 0.1 / 7.0) as rev_exp,
      (a.r7 / 7.0) * wr * power(1 + g_rev, (k + 1) / 7.0) as rev_fast
    from f
  )
  select
    sum(case when k = 0 then greatest(pr_flat, coalesce(a.pr_today, 0)) else pr_flat end) pr_flat,
    sum(case when k = 0 then greatest(pr_exp, coalesce(a.pr_today, 0)) else pr_exp end) pr_exp,
    sum(case when k = 0 then greatest(pr_fast, coalesce(a.pr_today, 0)) else pr_fast end) pr_fast,
    sum(case when k = 0 then greatest(rev_flat, coalesce(a.rev_today, 0)) else rev_flat end) rev_flat,
    sum(case when k = 0 then greatest(rev_exp, coalesce(a.rev_today, 0)) else rev_exp end) rev_exp,
    sum(case when k = 0 then greatest(rev_fast, coalesce(a.rev_today, 0)) else rev_fast end) rev_fast
  into s from p;

  select coalesce(sum(delta_points), 0) * v_pv into bz_mtd from bezat_ledger
   where source in ('vacuum', 'qty_bonus') and cat in ('earn', 'gift')
     and created_at >= (v_m0::timestamp at time zone 'Asia/Kuwait');
  select coalesce(sum(delta_points), 0) * v_pv into bz7 from bezat_ledger
   where source in ('vacuum', 'qty_bonus') and cat in ('earn', 'gift')
     and created_at >= ((v_today - 7)::timestamp at time zone 'Asia/Kuwait') and created_at < (v_today::timestamp at time zone 'Asia/Kuwait');

  select coalesce(sum(spend_usd) filter (where day between v_today - 7 and v_today - 1), 0),
         coalesce(sum(spend_usd) filter (where day between v_today - 14 and v_today - 8), 0),
         count(distinct day) filter (where day between v_today - 7 and v_today - 1)
    into ads7, ads_p7, ads_days7 from ad_campaign_stats where day between v_today - 14 and v_today - 1;

  -- sales that came from ad links in the same 7 full days (same rules as vacuum_sales_sources: instagram/snapchat/tiktok ads)
  select coalesce(sum(o.total), 0), count(*) into ad_kd7, ad_n7
    from vacuum_orders o join vacuum_order_source os on os.order_no = o.no
   where o.status <> 'cancel'
     and o.created_at >= ((v_today - 7)::timestamp at time zone 'Asia/Kuwait') and o.created_at < (v_today::timestamp at time zone 'Asia/Kuwait')
     and lower(coalesce(os.utm_source, '')) not in ('links','bio','linktree','linkinbio')
     and (lower(coalesce(os.utm_source, '')) in ('instagram','facebook','meta','ig','fb','snapchat','snap','tiktok','tt')
          or os.fbclid is not null or os.sccid is not null);

  res := jsonb_build_object(
    'today', v_today, 'month_end', v_m1, 'days_left', v_m1 - v_today + 1,
    'mtd', jsonb_build_object('revenue', round(coalesce(a.rev_done, 0) + coalesce(a.rev_today, 0), 3),
                              'collected', round(coalesce(a.paid_mtd, 0), 3),
                              'not_collected', round(coalesce(a.rev_done, 0) + coalesce(a.rev_today, 0) - coalesce(a.paid_mtd, 0), 3),
                              'profit', round(coalesce(a.pr_done, 0) + coalesce(a.pr_today, 0), 3),
                              'orders', coalesce(a.orders_mtd, 0), 'bezat_kd', round(bz_mtd, 3)),
    'last7', jsonb_build_object('revenue', round(coalesce(a.r7, 0), 3), 'profit', round(coalesce(a.p7, 0), 3),
                                'profit_per_day', round(coalesce(a.p7, 0) / 7, 3), 'revenue_per_day', round(coalesce(a.r7, 0) / 7, 3)),
    'growth', jsonb_build_object('profit_week_pct', round(g_pr * 100, 1), 'revenue_week_pct', round(g_rev * 100, 1),
                                 'prev_week_pct', round(g_prev * 100, 1),
                                 'trend', case when g_prev is null then 'new' when g_pr > g_prev + 0.03 then 'faster'
                                               when g_pr < g_prev - 0.03 then 'slower' else 'steady' end),
    'forecast', jsonb_build_object(
      'profit', round(coalesce(a.pr_done, 0) + s.pr_exp),
      'profit_low', round(coalesce(a.pr_done, 0) + least(s.pr_flat, s.pr_exp, s.pr_fast)),
      'profit_high', round(coalesce(a.pr_done, 0) + greatest(s.pr_flat, s.pr_exp, s.pr_fast)),
      'revenue', round(coalesce(a.rev_done, 0) + s.rev_exp),
      'revenue_low', round(coalesce(a.rev_done, 0) + least(s.rev_flat, s.rev_exp, s.rev_fast)),
      'revenue_high', round(coalesce(a.rev_done, 0) + greatest(s.rev_flat, s.rev_exp, s.rev_fast)),
      'bezat_kd', round(bz_mtd + (bz7 / 7.0) * (v_m1 - v_today)),
      'net_profit', case when coalesce(a.miss_mtd, 0) + coalesce(a.miss_base, 0) = 0
                         then round(coalesce(a.pr_done, 0) + s.pr_exp - (bz_mtd + (bz7 / 7.0) * (v_m1 - v_today))) end,
      'margin_estimate', round(coalesce(a.pr_done, 0) + s.pr_exp - (bz_mtd + (bz7 / 7.0) * (v_m1 - v_today)))),
    'costs', jsonb_build_object('complete', coalesce(a.miss_mtd, 0) + coalesce(a.miss_base, 0) = 0,
                                'missing_lines_mtd', coalesce(a.miss_mtd, 0),
                                'missing_sales_kd_mtd', round(coalesce(a.miss_rev_mtd, 0), 3),
                                'missing_share_pct', case when coalesce(a.rev_done, 0) + coalesce(a.rev_today, 0) > 0
                                  then round(coalesce(a.miss_rev_mtd, 0) * 100 / (coalesce(a.rev_done, 0) + coalesce(a.rev_today, 0)), 1) end,
                                'missing_lines_base14', coalesce(a.miss_base, 0)),
    'ads', jsonb_build_object('usd_last7', round(ads7, 1), 'usd_prev7', round(ads_p7, 1),
                              'profit_per_usd', case when ads7 > 0 then round(coalesce(a.p7, 0) / ads7, 2) end,
                              'usd_to_kd', v_usd_kd,
                              'kd_last7', round(ads7 * v_usd_kd, 3),
                              'days_with_data_last7', coalesce(ads_days7, 0),
                              'ad_sales_kd_last7', round(ad_kd7, 3), 'ad_orders_last7', ad_n7,
                              'sales_per_kd', case when ads7 > 0 then round(ad_kd7 / (ads7 * v_usd_kd), 1) end,
                              'note', 'بيانات الإعلانات ناقصة بعض الأيام، للعلم فقط')
  );
  return res;
end $function$;
