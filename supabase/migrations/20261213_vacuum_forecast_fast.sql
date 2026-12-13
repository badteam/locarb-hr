-- Vacuum sales page: the "توقع آخر الشهر" box was missing (Badr, 13 Dec, screenshot).
-- Cause: vacuum_sales_forecast() took ~28 s (private.recipe_totals called for every order line of 42 days),
-- the page's database limit is 8 s, so the call failed and the box hid itself.
-- How it started: the 11 Dec version called recipe_totals inside coalesce(stored cost, ...), so Postgres only ran it
-- for the ~385 lines with no stored cost (~1.5 s, 4 successful calls in pg_stat_statements). The 12 Dec version
-- (20261212_vacuum_forecast_collected, applied 12 Dec 14:44 Kuwait) moved it into a LEFT JOIN LATERAL, which runs
-- for all ~5,000 lines -> ~28 s. Checked 13 Dec: same 42-day profit (8856.837) and missing lines (155) both ways, 98 ms vs 28 s.
-- Fix: work out each recipe's cost once (only recipes on lines with no stored cost) in a temp table, then join.
-- Same numbers as before; nothing else changes.
-- Rollback: re-run 20261212_vacuum_forecast_collected.sql.
create or replace function public.vacuum_sales_forecast()
returns jsonb
language plpgsql
volatile security definer
set search_path to 'public', 'private'
as $function$
declare
  v_today date := (now() at time zone 'Asia/Kuwait')::date;
  v_m0 date := date_trunc('month', v_today)::date;
  v_m1 date := (date_trunc('month', v_today) + interval '1 month - 1 day')::date;
  v_pv numeric;
  a record; s record;
  g_rev numeric; g_pr numeric; g_prev numeric;
  bz_mtd numeric; bz7 numeric; ads7 numeric; ads_p7 numeric;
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
             -- collected = same rule as the "تحصيل الفلوس" box (vacuum_pay_summary): pay_status = 'paid' only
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

  -- weekly growth, clamped so one odd week cannot blow up the forecast
  g_rev := case when coalesce(a.rp7, 0) > 0 then least(greatest(a.r7 / a.rp7 - 1, -0.5), 1) else 0 end;
  g_pr  := case when coalesce(a.pp7, 0) > 0 then least(greatest(a.p7 / a.pp7 - 1, -0.5), 1) else 0 end;
  g_prev := case when coalesce(a.ppp7, 0) > 0 then least(greatest(a.pp7 / a.ppp7 - 1, -0.5), 1) end;

  -- remaining days (today included) with day-of-week weight and the three growth paths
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
      -- damped trend: growth per day fades by 0.9 each day -> effective days of growth = (1-0.9^(k+1))/(1-0.9)
      (a.p7 / 7.0) * wp as pr_flat,
      (a.p7 / 7.0) * wp * power(1 + g_pr, (1 - power(0.9, k + 1)) / 0.1 / 7.0) as pr_exp,
      (a.p7 / 7.0) * wp * power(1 + g_pr, (k + 1) / 7.0) as pr_fast,
      (a.r7 / 7.0) * wr as rev_flat,
      (a.r7 / 7.0) * wr * power(1 + g_rev, (1 - power(0.9, k + 1)) / 0.1 / 7.0) as rev_exp,
      (a.r7 / 7.0) * wr * power(1 + g_rev, (k + 1) / 7.0) as rev_fast
    from f
  )
  select
    -- today: never forecast less than what is already sold
    sum(case when k = 0 then greatest(pr_flat, coalesce(a.pr_today, 0)) else pr_flat end) pr_flat,
    sum(case when k = 0 then greatest(pr_exp, coalesce(a.pr_today, 0)) else pr_exp end) pr_exp,
    sum(case when k = 0 then greatest(pr_fast, coalesce(a.pr_today, 0)) else pr_fast end) pr_fast,
    sum(case when k = 0 then greatest(rev_flat, coalesce(a.rev_today, 0)) else rev_flat end) rev_flat,
    sum(case when k = 0 then greatest(rev_exp, coalesce(a.rev_today, 0)) else rev_exp end) rev_exp,
    sum(case when k = 0 then greatest(rev_fast, coalesce(a.rev_today, 0)) else rev_fast end) rev_fast
  into s from p;

  -- bezat given this month for vacuum (earn on delivery, welcome/referral gifts, quantity bonus), minus refunds of those
  select coalesce(sum(delta_points), 0) * v_pv into bz_mtd from bezat_ledger
   where source in ('vacuum', 'qty_bonus') and cat in ('earn', 'gift')
     and created_at >= (v_m0::timestamp at time zone 'Asia/Kuwait');
  select coalesce(sum(delta_points), 0) * v_pv into bz7 from bezat_ledger
   where source in ('vacuum', 'qty_bonus') and cat in ('earn', 'gift')
     and created_at >= ((v_today - 7)::timestamp at time zone 'Asia/Kuwait') and created_at < (v_today::timestamp at time zone 'Asia/Kuwait');

  select coalesce(sum(spend_usd) filter (where day between v_today - 7 and v_today - 1), 0),
         coalesce(sum(spend_usd) filter (where day between v_today - 14 and v_today - 8), 0)
    into ads7, ads_p7 from ad_campaign_stats where day between v_today - 14 and v_today - 1;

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
      -- bezat cost forecast: month-to-date bezat + last-7-days bezat rate over the remaining days
      'bezat_kd', round(bz_mtd + (bz7 / 7.0) * (v_m1 - v_today)),
      'net_profit', case when coalesce(a.miss_mtd, 0) + coalesce(a.miss_base, 0) = 0
                         then round(coalesce(a.pr_done, 0) + s.pr_exp - (bz_mtd + (bz7 / 7.0) * (v_m1 - v_today))) end,
      'margin_estimate', round(coalesce(a.pr_done, 0) + s.pr_exp - (bz_mtd + (bz7 / 7.0) * (v_m1 - v_today)))),
    'costs', jsonb_build_object('complete', coalesce(a.miss_mtd, 0) + coalesce(a.miss_base, 0) = 0,
                                'missing_lines_mtd', coalesce(a.miss_mtd, 0),
                                'missing_sales_kd_mtd', round(coalesce(a.miss_rev_mtd, 0), 3),
                                'missing_lines_base14', coalesce(a.miss_base, 0)),
    'ads', jsonb_build_object('usd_last7', round(ads7, 1), 'usd_prev7', round(ads_p7, 1),
                              'profit_per_usd', case when ads7 > 0 then round(coalesce(a.p7, 0) / ads7, 2) end,
                              'note', 'بيانات الإعلانات ناقصة بعض الأيام، للعلم فقط')
  );
  return res;
end $function$;

revoke all on function public.vacuum_sales_forecast() from public, anon;
grant execute on function public.vacuum_sales_forecast() to authenticated;
