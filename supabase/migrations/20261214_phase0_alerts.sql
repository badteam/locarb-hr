-- Phase 0 of «مهام الشفت والتفتيش والمراقبة الذكية» (Badr, 2026-12-14: «ابدأ المرحلة 0»).
-- No effort from staff. Two automatic messages, nothing else changes:
-- 1) Daily 9:00 Kuwait: new job applicants digest to HR (manage_employees) and owners, in the app.
--    Today nobody is told when someone applies; 12 of the first 13 waited with no contact.
-- 2) Sunday 9:00 Kuwait: supplies sent to each branch (at cost) vs its Foodics net sales, last 7 days
--    vs the 4 weeks before, to owners in the app + the owners Telegram group (report topic).
--    A branch that runs clearly higher than the others, or than its own usual, is marked.
--    A branch that receives supplies but has no sales in the system is listed too.
-- Each message is built by a read-only *_text() function, so it can be checked any time with a select.
-- Additive: new functions + 2 cron jobs. Rollback: 20261214_phase0_alerts_ROLLBACK.sql

create or replace function private.applicants_digest_text()
returns text language sql stable security definer set search_path = public, private as $$
  with a as (
    select count(*) filter (where created_at > now() - interval '24 hours') n_new,
           count(*) filter (where created_at > now() - interval '24 hours' and verdict = 'fit') n_fit,
           count(*) filter (where status = 'new' and created_at <= now() - interval '48 hours') n_wait,
           count(*) filter (where status = 'new' and verdict = 'fit' and created_at <= now() - interval '48 hours') n_wait_fit
      from job_applicants)
  select case when n_new = 0 and n_wait = 0 then null else
    concat_ws(E'\n',
      case when n_new > 0 then 'وصل ' || n_new || ' متقدم جديد آخر 24 ساعة، منهم ' || n_fit || ' مناسبين حسب قراءة السيرة.' end,
      case when n_wait > 0 then n_wait || ' متقدم ينتظرون أكثر من يومين بدون تواصل، منهم ' || n_wait_fit || ' مناسبين.' end,
      'افتح السير الذاتية ← المتقدمين من برّا.')
  end from a
$$;

create or replace function private.applicants_digest()
returns void language plpgsql security definer set search_path = public, private as $$
declare t text := private.applicants_digest_text();
begin
  if t is null then return; end if;
  perform private.notify_perm('manage_employees', 'المتقدمين للوظائف', t, '/cvs');
end $$;

create or replace function private.supply_sales_text()
returns text language plpgsql security definer set search_path = public, private as $$
declare
  d_end date := (now() at time zone 'Asia/Kuwait')::date - 1;
  med numeric; r record; lines text[] := '{}'; flag text; n_flag int := 0;
begin
  create temp table if not exists _ss (name text, linked boolean, s7 numeric, n7 numeric, r7 numeric, r28 numeric, last_sale date) on commit drop;
  truncate _ss;
  insert into _ss
  with sup as (
    select m.branch_id,
      sum(m.qty * coalesce(m.unit_cost,0)) filter (where (m.created_at at time zone 'Asia/Kuwait')::date between d_end-6 and d_end) s7,
      sum(m.qty * coalesce(m.unit_cost,0)) filter (where (m.created_at at time zone 'Asia/Kuwait')::date between d_end-34 and d_end-7) s28
    from stock_movements m where m.kind = 'transfer_in' and m.created_at >= now() - interval '40 days' group by 1),
  sal as (
    select s.branch_id,
      sum(s.net_sales) filter (where s.sale_date between d_end-6 and d_end) n7,
      sum(s.net_sales) filter (where s.sale_date between d_end-34 and d_end-7) n28,
      max(s.sale_date) last_sale
    from sales_daily s where s.sale_date >= d_end - 40 group by 1)
  select b.name, b.foodics_id is not null, sup.s7, sal.n7,
         round(100 * sup.s7 / nullif(sal.n7,0), 1), round(100 * sup.s28 / nullif(sal.n28,0), 1), sal.last_sale
  from branches b left join sup on sup.branch_id = b.id left join sal on sal.branch_id = b.id
  where b.active and not coalesce(b.is_central_kitchen, false);

  select percentile_cont(0.5) within group (order by r7) into med from _ss where r7 is not null;
  if med is null then return null; end if;

  for r in select * from _ss where r7 is not null order by r7 desc loop
    flag := case when r.r7 - med >= 3 then ' 🔴 أعلى من باقي الفروع'
                 when r.r28 is not null and r.r7 - r.r28 >= 3 then ' 🟠 أعلى من المعتاد له'
                 else '' end;
    if flag <> '' then n_flag := n_flag + 1; end if;
    lines := lines || ('• ' || r.name || ': ' || r.r7 || '% (المعتاد ' || coalesce(r.r28::text || '%', '-') || ')' || flag);
  end loop;
  for r in select * from _ss where r7 is null and coalesce(r.s7,0) > 0 loop
    lines := lines || ('• ' || r.name || ': استلم ' || round(r.s7) || ' د.ك وما له مبيعات في النظام 🟠');
    n_flag := n_flag + 1;
  end loop;
  if (select max(last_sale) from _ss) < d_end then
    lines := lines || ('ملاحظة: آخر مبيعات وصلت من فودكس بتاريخ ' || to_char((select max(last_sale) from _ss), 'DD/MM') || '، الأسبوع ناقص.');
  end if;

  return '📊 التوريد مقابل المبيعات، آخر 7 أيام لين ' || to_char(d_end, 'DD/MM') || E'\n'
      || 'النسبة = قيمة اللي انرسل للفرع بالتكلفة ÷ صافي مبيعاته. مؤشر للمتابعة، مو تكلفة أكل دقيقة.' || E'\n\n'
      || array_to_string(lines, E'\n')
      || case when n_flag = 0 then E'\n\nكل الفروع قريبة من بعض هالأسبوع ✓'
              else E'\n\nالمعلّم يحتاج سؤال المشرف: هدر، جرد زايد، أو صرف بدون بيع؟' end;
end $$;

create or replace function private.supply_sales_weekly()
returns void language plpgsql security definer set search_path = public, private as $$
declare t text := private.supply_sales_text(); tok text;
begin
  if t is null then return; end if;
  insert into notifications(employee_id, title, body, link, for_hr)
  select e.id, 'التوريد مقابل المبيعات', t, '/inventory/sales', false
    from employees e where e.active and e.user_id is not null and e.app_role = 'admin';
  select value into tok from private.app_secrets where key = 'app_tg_bridge_token';
  if tok is not null then perform public.tg_notify(tok, 'report', t); end if;
end $$;

revoke all on function private.applicants_digest_text(), private.applicants_digest(),
  private.supply_sales_text(), private.supply_sales_weekly() from public, anon, authenticated;

-- 06:00 UTC = 09:00 Kuwait
select cron.schedule('phase0-applicants-digest', '0 6 * * *', 'select private.applicants_digest()');
select cron.schedule('phase0-supply-sales-weekly', '0 6 * * 0', 'select private.supply_sales_weekly()');
