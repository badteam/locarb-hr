-- 20261213_bezat_rolling_month  (Badr, 13 Dec 2026, "go ahead" on the 3 changes)
-- Bezat = gift, not money. Rolling month: every order renews the WHOLE balance for a month;
-- a month with no order = the whole balance expires. Existing balances start their month from the
-- reminder send date (bezat_config.expire_grace_from). Empty date = expiry paused (nothing expires).
-- The 2000 quantity gift follows the same rule (its own 30-day job is stopped).
-- Card/notification texts: no KD value. Rollback: 20261213_bezat_rolling_month_ROLLBACK.sql

-- 0) backups of every function touched (private.bak20261213_*)
do $$ declare f text; d text; begin
  foreach f in array array['bezat_expire_run','bezat_qty_bonus','bezat_qty_bonus_expire','bezat_ref_friend','bezat_ref_sync','bezat_ref_vac','vacuum_offer_info'] loop
    select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = f;
    if d is null then raise exception 'missing %', f; end if;
    execute replace(d, 'FUNCTION private.' || f || '(', 'FUNCTION private.bak20261213_' || f || '(');
  end loop;
end $$;

-- 1) config
alter table public.bezat_config add column if not exists expire_grace_from timestamptz;
comment on column public.bezat_config.expire_grace_from is
  'تاريخ إرسال تذكير البيزات: الرصيد اللي قبله يبدأ شهره من هذا التاريخ. فاضي = انتهاء البيزات موقوف (ما ينتهي شي).';
update public.bezat_config set expire_months = 1 where id = 1;

-- 2) rolling expiry with grace
create or replace function private.bezat_expire_run()
 returns integer language plpgsql security definer set search_path to 'public', 'private'
as $function$
declare c bezat_config; n int;
begin
  select * into c from bezat_config where id = 1;
  if coalesce(c.expire_months,0) <= 0 then return 0; end if;
  -- 13 Dec 2026 (Badr): no reminder date yet = nothing expires
  if c.expire_grace_from is null then return 0; end if;
  with b as (
    select customer_id, sum(delta_points) bal,
           max(created_at) filter (where cat in ('earn','redeem') or source='app') last_act
      from bezat_ledger group by customer_id)
  insert into bezat_ledger(customer_id, delta_points, reason, cat, source, ref, note, actor)
  select customer_id, -bal, 'expire', 'manual', 'system', 'expire-'||to_char(now(),'YYYYMMDD'),
         'انتهاء البيزات: ' || case when c.expire_months = 1 then 'شهر' else c.expire_months || ' شهور' end || ' من غير طلب', 'system'
    from b where bal > 0
     and greatest(coalesce(last_act, '-infinity'), c.expire_grace_from) < now() - make_interval(months => c.expire_months);
  get diagnostics n = row_count; return n;
end $function$;

-- 3) the 2000 gift: stop its own 30-day expiry (the rolling rule covers it)
do $$ begin
  if exists (select 1 from cron.job where jobname = 'bezat-qty-bonus-expire') then perform cron.unschedule('bezat-qty-bonus-expire'); end if;
end $$;

-- 4) texts: no KD value, no "valid N days"
create or replace function private._mig_sub(f text, o text, nw text) returns void language plpgsql as $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = f;
  if position(o in d) = 0 then raise exception 'text not found in %: %', f, left(o, 60); end if;
  execute replace(d, o, nw);
end $$;

select private._mig_sub('bezat_qty_bonus',
  $q$'هدية طلب ' || c.qty_bonus_meals || ' وجبة وفوق، صالحة ' || c.qty_bonus_days || ' يوم'$q$,
  $q$'هدية طلب ' || c.qty_bonus_meals || ' وجبة وفوق (تتجدد مع كل طلب)'$q$);
select private._mig_sub('bezat_qty_bonus',
  E'\' بيزة (\' || to_char(v_want * v_pv, \'FM990.000\')\n    || \' د.ك) هدية طلبك. استخدمها بطلبك الياي خلال \' || c.qty_bonus_days || \' يوم.\'',
  $q$' بيزة هدية طلبك. استخدمها بطلبك الياي، وكل طلب يجدد بيزاتك شهر.'$q$);
select private._mig_sub('bezat_ref_friend',
  $q$' بيزة (' || to_char(v_pts * coalesce(c.point_value_kd,0.001), 'FM990.000') || ' د.ك) هدية لأنك استخدمت كود صاحبك.'$q$,
  $q$' بيزة هدية لأنك استخدمت كود صاحبك.'$q$);
select private._mig_sub('bezat_ref_sync',
  $q$' بيزة (' || to_char((v_want - v_have) * coalesce(c.point_value_kd, 0.001), 'FM990.000') || ' د.ك): اشترك عميل من طرفك بكودك.'$q$,
  $q$' بيزة هدية: اشترك عميل من طرفك بكودك.'$q$);
select private._mig_sub('bezat_ref_vac',
  $q$' بيزة (' || to_char(v_d * coalesce(c.point_value_kd, 0.001), 'FM990.000') || ' د.ك): أول طلب لعميل من طرفك بكودك. شارك كودك أكثر!'$q$,
  $q$' بيزة هدية: أول طلب لعميل من طرفك بكودك. شارك كودك أكثر!'$q$);
select private._mig_sub('vacuum_offer_info',
  $q$(تنضاف بعد ما تستلم طلبك وصالحة ' || b.qty_bonus_days || ' يوم)'$q$,
  $q$(تنضاف بعد ما تستلم طلبك، وتمشي على نفس صلاحية البيزات)'$q$);
select private._mig_sub('vacuum_offer_info',
  $q$'expire_months', b.expire_months,$q$,
  $q$'expire_months', b.expire_months, 'rule_ar', 'البيزات هدية من لوكارب مو فلوس، لا تذكر لها قيمة بالدينار. رصيدك صالح شهر من آخر طلب، وكل طلب يجدد رصيدك كامل شهر ويزيد عليه بيزات جديدة، وإذا مر شهر بدون طلب ينتهي الرصيد كامل. ما نقدر نمدد أكثر من شهر لأن عروضنا مرتبطة بأسعار السوق وتقلباتها.',$q$);

drop function private._mig_sub(text, text, text);
