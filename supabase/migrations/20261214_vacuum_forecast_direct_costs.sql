-- مبيعات الفاكيوم: توقع آخر الشهر يحسب الطلبات المدفوعة بس، ويطلع ربحين:
--   1) ربح بعد الأكل (نفس الحساب القديم بس على المدفوع)
--   2) ربح بعد المصاريف المباشرة = بعد الأكل − التغليف − عمولة Tap − التوصيل − الإعلانات المسجّلة
-- أسعار التغليف تنقرا حيّة من المخزون (inv_items.last_price ÷ عدد الحبات في الوحدة).
-- عمولة Tap وتكلفة مشوار التوصيل وعدد البوكسات للطلب افتراضات لين يوصل الرقم الحقيقي (assumed).
-- Badr asked for this on 14 Dec 2026; NOT applied until he approves. Rollback: 20261214_vacuum_forecast_direct_costs_ROLLBACK.sql

alter table public.vacuum_config add column if not exists costs jsonb;

update public.vacuum_config set costs = coalesce(costs, jsonb_build_object(
  'pack', jsonb_build_array(
    -- كيس فاكيوم 20×30: الكرتون 28 باكت × 100 = 2,800 كيس (من فاتورة 8 ديسمبر)
    jsonb_build_object('item_id', '535a6e88-d165-4203-8e9e-e23a5b133d5f', 'per', 'meal',  'pieces', 2800, 'label', 'كيس فاكيوم 20×30'),
    -- ستيكر 100×80: الرول 500 ستيكر، واحد لكل وجبة
    jsonb_build_object('item_id', '6900e366-4e3e-42aa-9813-d6bc1c252d62', 'per', 'meal',  'pieces', 500,  'label', 'ستيكر الوجبة'),
    -- بوكس التوصيل الصغير (نفس بوكس الاشتراكات) + ستيكر البوكس
    jsonb_build_object('item_id', '9a5accd1-cb2c-4a13-a023-f525b8ac2ad2', 'per', 'order', 'pieces', 1,    'label', 'بوكس التوصيل'),
    jsonb_build_object('item_id', '6900e366-4e3e-42aa-9813-d6bc1c252d62', 'per', 'order', 'pieces', 500,  'label', 'ستيكر البوكس')
  ),
  'boxes_per_order', 1,        -- افتراض: بوكس واحد لكل طلب
  'tap_pct', 2.0,              -- افتراض لين يوصل تقرير Tap
  'delivery_kd', 0.75,         -- افتراض: تكلفة مشوار التوصيل للطلب
  'usd_kd', 0.307,
  'assumed', jsonb_build_array('tap_pct', 'delivery_kd', 'boxes_per_order')
)) where id = 1;

create or replace function public.vacuum_sales_forecast()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'private'
as $function$
declare
  v_today date := (now() at time zone 'Asia/Kuwait')::date;
  v_m0 date := date_trunc('month', v_today)::date;
  v_m1 date := (date_trunc('month', v_today) + interval '1 month - 1 day')::date;
  v_pv numeric;
  cf jsonb; c_meal numeric; c_order numeric; c_tap numeric; c_dlv numeric; c_usd numeric;
  a record; s record;
  g_rev numeric; g_pr numeric; g_prev numeric;
  bz_mtd numeric; bz7 numeric; ads7 numeric; ads_p7 numeric; ads_mtd numeric;
  res jsonb;
begin
  if not private.has_perm('vacuum_reports') then raise exception 'no_perm'; end if;
  select coalesce(point_value_kd, 0.001) into v_pv from bezat_config where id = 1;

  -- direct cost settings (packaging prices live from inventory)
  select coalesce(costs, '{}'::jsonb) into cf from vacuum_config where id = 1;
  cf := coalesce(cf, '{}'::jsonb);
  select coalesce(sum(i.last_price / nullif((p->>'pieces')::numeric, 0)) filter (where p->>'per' = 'meal'), 0),
         coalesce(sum(i.last_price / nullif((p->>'pieces')::numeric, 0)
                      * case when (p->>'label') = 'بوكس التوصيل' then coalesce((cf->>'boxes_per_order')::numeric, 1) else 1 end)
                  filter (where p->>'per' = 'order'), 0)
    into c_meal, c_order
    from jsonb_array_elements(coalesce(cf->'pack', '[]'::jsonb)) p
    join inv_items i on i.id = (p->>'item_id')::uuid;
  c_tap := coalesce((cf->>'tap_pct')::numeric, 0) / 100;
  c_dlv := coalesce((cf->>'delivery_kd')::numeric, 0);
  c_usd := coalesce((cf->>'usd_kd')::numeric, 0.307);

  create temp table if not exists _vf_rc(rid uuid primary key, cost numeric) on commit drop;
  truncate _vf_rc;
  insert into _vf_rc
  select r.rid, (select case when t.line_count > 0 then t.cost end from private.recipe_totals(r.rid) t)
    from (select distinct (i->>'recipe_id')::uuid rid
            from vacuum_orders vo cross join jsonb_array_elements(vo.items) i
           where vo.created_at >= ((v_today - 42)::timestamp at time zone 'Asia/Kuwait')
             and vo.status <> 'cancel'
             and i->>'cost' is null and i->>'recipe_id' is not null) r;

  -- rev / pr = PAID orders only. rec = all non-cancelled (recorded), kept for the "not collected" line.
  -- dc = direct costs of the paid orders (packaging + Tap + delivery), ads are added on top.
  drop table if exists _vf_day;
  create temp table _vf_day(d date primary key, rev numeric, pr numeric, dc numeric, n int, rec numeric,
                            pack numeric, tap numeric, dlv numeric, miss_lines int, miss_rev numeric) on commit drop;
  insert into _vf_day
  select g::date, coalesce(x.rev, 0), coalesce(x.pr, 0), coalesce(x.pack + x.tap + x.dlv, 0), coalesce(x.n, 0), coalesce(x.rec, 0),
         coalesce(x.pack, 0), coalesce(x.tap, 0), coalesce(x.dlv, 0), coalesce(x.ml, 0), coalesce(x.mr, 0)
    from generate_series(v_today - 42, v_today, interval '1 day') g
    left join (
      select (vo.created_at at time zone 'Asia/Kuwait')::date d,
             sum(vo.total) rec,
             sum(vo.total) filter (where vo.pay_status = 'paid') rev,
             count(*) filter (where vo.pay_status = 'paid') n,
             sum(vo.total - coalesce(c.cost, 0)) filter (where vo.pay_status = 'paid') pr,
             sum(c.units * c_meal + c_order) filter (where vo.pay_status = 'paid') pack,
             sum(vo.total * c_tap) filter (where vo.pay_status = 'paid' and vo.pay_method in ('knet', 'card', 'apple_pay')) tap,
             sum(c_dlv) filter (where vo.pay_status = 'paid' and vo.fulfil = 'delivery') dlv,
             sum(c.miss) filter (where vo.pay_status = 'paid') ml,
             sum(c.miss_rev) filter (where vo.pay_status = 'paid') mr
        from vacuum_orders vo
        cross join lateral (
          select sum((i->>'qty')::int * coalesce((i->>'cost')::numeric, rt.cost)) cost,
                 sum((i->>'qty')::int) units,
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
    sum(dc) filter (where d between v_m0 and v_today - 1) dc_done,
    sum(rev) filter (where d = v_today) rev_today,
    sum(pr) filter (where d = v_today) pr_today,
    sum(dc) filter (where d between v_today - 14 and v_today - 1) / nullif(sum(rev) filter (where d between v_today - 14 and v_today - 1), 0) dc_ratio,
    sum(pack) filter (where d between v_m0 and v_today) pack_mtd,
    sum(tap) filter (where d between v_m0 and v_today) tap_mtd,
    sum(dlv) filter (where d between v_m0 and v_today) dlv_mtd,
    sum(n) filter (where d between v_m0 and v_today) orders_mtd,
    sum(rec) filter (where d between v_m0 and v_today) rec_mtd,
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
         coalesce(sum(spend_usd) filter (where day between v_m0 and v_today), 0)
    into ads7, ads_p7, ads_mtd from ad_campaign_stats where day between least(v_m0, v_today - 14) and v_today;

  declare
    f_rev numeric := coalesce(a.rev_done, 0) + s.rev_exp;
    f_food numeric := coalesce(a.pr_done, 0) + s.pr_exp;
    -- direct costs: done days exact, remaining days at the last-14-day cost ratio of revenue
    f_dc numeric := coalesce(a.dc_done, 0) + coalesce(a.dc_ratio, 0) * s.rev_exp;
    f_ads numeric := (ads_mtd + (ads7 / 7.0) * (v_m1 - v_today)) * c_usd;
    f_dir numeric := f_food - f_dc - f_ads;
    f_low numeric := coalesce(a.pr_done, 0) + least(s.pr_flat, s.pr_exp, s.pr_fast);
    f_high numeric := coalesce(a.pr_done, 0) + greatest(s.pr_flat, s.pr_exp, s.pr_fast);
    rv_lo numeric := coalesce(a.rev_done, 0) + least(s.rev_flat, s.rev_exp, s.rev_fast);
    rv_hi numeric := coalesce(a.rev_done, 0) + greatest(s.rev_flat, s.rev_exp, s.rev_fast);
    f_bz numeric := bz_mtd + (bz7 / 7.0) * (v_m1 - v_today);
  begin
  res := jsonb_build_object(
    'today', v_today, 'month_end', v_m1, 'days_left', v_m1 - v_today + 1,
    'basis', 'paid',
    'mtd', jsonb_build_object('revenue', round(coalesce(a.rec_mtd, 0), 3),
                              'collected', round(coalesce(a.rev_done, 0) + coalesce(a.rev_today, 0), 3),
                              'not_collected', round(coalesce(a.rec_mtd, 0) - coalesce(a.rev_done, 0) - coalesce(a.rev_today, 0), 3),
                              'profit', round(coalesce(a.pr_done, 0) + coalesce(a.pr_today, 0), 3),
                              'orders', coalesce(a.orders_mtd, 0), 'bezat_kd', round(bz_mtd, 3),
                              'packaging_kd', round(coalesce(a.pack_mtd, 0), 3), 'tap_kd', round(coalesce(a.tap_mtd, 0), 3),
                              'delivery_kd', round(coalesce(a.dlv_mtd, 0), 3), 'ads_kd', round(ads_mtd * c_usd, 3)),
    'last7', jsonb_build_object('revenue', round(coalesce(a.r7, 0), 3), 'profit', round(coalesce(a.p7, 0), 3),
                                'profit_per_day', round(coalesce(a.p7, 0) / 7, 3), 'revenue_per_day', round(coalesce(a.r7, 0) / 7, 3)),
    'growth', jsonb_build_object('profit_week_pct', round(g_pr * 100, 1), 'revenue_week_pct', round(g_rev * 100, 1),
                                 'prev_week_pct', round(g_prev * 100, 1),
                                 'trend', case when g_prev is null then 'new' when g_pr > g_prev + 0.03 then 'faster'
                                               when g_pr < g_prev - 0.03 then 'slower' else 'steady' end),
    'forecast', jsonb_build_object(
      'profit', round(f_food), 'profit_low', round(f_low), 'profit_high', round(f_high),
      'revenue', round(f_rev), 'revenue_low', round(rv_lo), 'revenue_high', round(rv_hi),
      'direct_profit', round(f_dir),
      'direct_profit_low', round(f_low - coalesce(a.dc_done, 0) - coalesce(a.dc_ratio, 0) * (rv_lo - coalesce(a.rev_done, 0)) - f_ads),
      'direct_profit_high', round(f_high - coalesce(a.dc_done, 0) - coalesce(a.dc_ratio, 0) * (rv_hi - coalesce(a.rev_done, 0)) - f_ads),
      'direct_margin_pct', round(100 * f_dir / nullif(f_rev, 0), 1),
      'direct_costs', jsonb_build_object(
        'packaging', round(coalesce(a.pack_mtd, 0) + coalesce(a.dc_ratio, 0) * s.rev_exp * coalesce(a.pack_mtd, 0) / nullif(coalesce(a.pack_mtd, 0) + coalesce(a.tap_mtd, 0) + coalesce(a.dlv_mtd, 0), 0)),
        'tap',       round(coalesce(a.tap_mtd, 0)  + coalesce(a.dc_ratio, 0) * s.rev_exp * coalesce(a.tap_mtd, 0)  / nullif(coalesce(a.pack_mtd, 0) + coalesce(a.tap_mtd, 0) + coalesce(a.dlv_mtd, 0), 0)),
        'delivery',  round(coalesce(a.dlv_mtd, 0)  + coalesce(a.dc_ratio, 0) * s.rev_exp * coalesce(a.dlv_mtd, 0)  / nullif(coalesce(a.pack_mtd, 0) + coalesce(a.tap_mtd, 0) + coalesce(a.dlv_mtd, 0), 0)),
        'ads', round(f_ads)),
      'bezat_kd', round(f_bz),
      'net_profit', case when coalesce(a.miss_mtd, 0) + coalesce(a.miss_base, 0) = 0 then round(f_food - f_bz) end,
      'margin_estimate', round(f_food - f_bz)),
    'assumptions', jsonb_build_object(
      'pack_per_meal_kd', round(c_meal, 4), 'pack_per_order_kd', round(c_order, 4),
      'boxes_per_order', coalesce((cf->>'boxes_per_order')::numeric, 1),
      'tap_pct', coalesce((cf->>'tap_pct')::numeric, 0), 'delivery_kd', c_dlv,
      'assumed', coalesce(cf->'assumed', '[]'::jsonb)),
    'costs', jsonb_build_object('complete', coalesce(a.miss_mtd, 0) + coalesce(a.miss_base, 0) = 0,
                                'missing_lines_mtd', coalesce(a.miss_mtd, 0),
                                'missing_sales_kd_mtd', round(coalesce(a.miss_rev_mtd, 0), 3),
                                'missing_lines_base14', coalesce(a.miss_base, 0)),
    'ads', jsonb_build_object('usd_last7', round(ads7, 1), 'usd_prev7', round(ads_p7, 1), 'usd_mtd', round(ads_mtd, 1),
                              'profit_per_usd', case when ads7 > 0 then round(coalesce(a.p7, 0) / ads7, 2) end,
                              'note', 'بيانات الإعلانات ناقصة بعض الأيام')
  );
  end;
  return res;
end $function$;

-- Owner edits the 3 assumptions from the sales page (Tap %, delivery trip cost, boxes per order).
-- Packaging item prices are NOT editable here: they follow the inventory price automatically.
create or replace function public.vacuum_set_costs(p jsonb)
 returns json
 language plpgsql
 security definer
 set search_path to 'public', 'private'
as $function$
declare v jsonb; a jsonb;
begin
  if not private.is_owner() then raise exception 'only the owner can change settings'; end if;
  if (p->>'tap_pct')::numeric not between 0 and 10 or (p->>'delivery_kd')::numeric not between 0 and 5
     or (p->>'boxes_per_order')::numeric not between 0 and 5 then raise exception 'bad_value'; end if;
  select coalesce(costs, '{}'::jsonb) into v from vacuum_config where id = 1;
  -- a value the owner saves stops being an assumption only when he ticks "real" for it
  a := coalesce(v->'assumed', '[]'::jsonb);
  if coalesce((p->>'tap_real')::boolean, false) then a := a - 'tap_pct'; elsif not a ? 'tap_pct' then a := a || '["tap_pct"]'; end if;
  if coalesce((p->>'delivery_real')::boolean, false) then a := a - 'delivery_kd'; elsif not a ? 'delivery_kd' then a := a || '["delivery_kd"]'; end if;
  if coalesce((p->>'boxes_real')::boolean, false) then a := a - 'boxes_per_order'; elsif not a ? 'boxes_per_order' then a := a || '["boxes_per_order"]'; end if;
  v := v || jsonb_build_object('tap_pct', round((p->>'tap_pct')::numeric, 2), 'delivery_kd', round((p->>'delivery_kd')::numeric, 3),
                               'boxes_per_order', round((p->>'boxes_per_order')::numeric, 1), 'assumed', a);
  update vacuum_config set costs = v, updated_at = now(), updated_by = auth.uid() where id = 1;
  return v::json;
end $function$;
revoke all on function public.vacuum_set_costs(jsonb) from public, anon;
grant execute on function public.vacuum_set_costs(jsonb) to authenticated;
