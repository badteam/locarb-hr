-- Rollback of 20261222_alerts_from_b2b.sql: puts back the four functions as they were live on 22 Dec 2026.
-- The two new tables are left in place (nothing else reads them); dropping them needs the owner's OK.
CREATE OR REPLACE FUNCTION public.run_monitor()
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; n int := 0; v_today date := (now() at time zone 'Asia/Kuwait')::date; v_wk text := to_char(v_today, 'IYYY-IW');
begin
  if auth.uid() is not null and not private.has_perm('monitor_alerts') then raise exception 'not allowed'; end if;

  -- 1. sales: yesterday far below the usual for that weekday; or sales not updated
  for r in
    select b.id, b.name, y.net_sales, avg(p.net_sales) usual
    from branches b join sales_daily y on y.branch_id = b.id and y.sale_date = v_today - 1
    join sales_daily p on p.branch_id = b.id and p.sale_date in (v_today - 8, v_today - 15, v_today - 22, v_today - 29)
    group by b.id, b.name, y.net_sales having y.net_sales < 0.7 * avg(p.net_sales)
  loop
    n := n + private.add_alert('sales_drop:' || r.id || ':' || (v_today - 1), 'sales', 'warn', r.id,
      'مبيعات ' || r.name || ' نزلت أمس',
      'أمس ' || round(r.net_sales) || ' د.ك والمعتاد لنفس اليوم ' || round(r.usual) || ' د.ك (' || round(100 * (r.net_sales / r.usual - 1)) || '٪)', '/inventory/sales');
  end loop;
  if (select max(sale_date) from sales_daily) < v_today - 2 then
    n := n + private.add_alert('sales_stale:' || v_today, 'sales', 'info', null, 'المبيعات ما تحدثت',
      'آخر يوم مبيعات مسجل ' || (select max(sale_date) from sales_daily) || '. ارفع ملف فودكس أو قول لكلود "حدّث المبيعات من فودكس".', '/inventory/sales');
  end if;

  -- 2. supplies per sales: last 14 days vs the branch's own previous 6 weeks and vs the other branches
  for r in
    with base as (
      select b.id, b.name,
        (select sum(private.mv_value(m)) from stock_movements m where m.branch_id = b.id and m.kind = 'transfer_in' and m.created_at >= v_today - 14) sup_now,
        (select sum(net_sales) from sales_daily where branch_id = b.id and sale_date >= v_today - 14) sal_now,
        (select sum(private.mv_value(m)) from stock_movements m where m.branch_id = b.id and m.kind = 'transfer_in' and m.created_at >= v_today - 56 and m.created_at < v_today - 14) sup_prev,
        (select sum(net_sales) from sales_daily where branch_id = b.id and sale_date >= v_today - 56 and sale_date < v_today - 14) sal_prev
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
      where m.kind = 'transfer_in' and m.created_at >= v_today - 28 group by 1, 2),
    s as (select branch_id, sum(net_sales) ns from sales_daily where sale_date >= v_today - 28 group by 1),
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

  -- 4. count shortages in the last 7 days, with who counted
  for r in
    select m.branch_id, b.name, sum(private.mv_value(m)) val, string_agg(distinct e.full_name, '، ') who
    from stock_movements m join branches b on b.id = m.branch_id left join employees e on e.id = m.created_by
    where m.kind = 'count_adjust' and m.qty < 0 and m.created_at >= v_today - 7
    group by 1, 2 having sum(private.mv_value(m)) > 15
  loop
    n := n + private.add_alert('count_gap:' || r.branch_id || ':' || v_wk, 'count', case when r.val > 50 then 'high' else 'warn' end, r.branch_id,
      r.name || ': نقص في الجرد ' || round(r.val, 1) || ' د.ك',
      'الجرد آخر ٧ أيام طلع أقل من الدفتر بقيمة ' || round(r.val, 3) || ' د.ك. جرده: ' || coalesce(r.who, '—'), '/inventory/movements');
  end loop;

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

CREATE OR REPLACE FUNCTION private.monitor_smart()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_today date := (now() at time zone 'Asia/Kuwait')::date;
        wt date; wf date; b record; cur record; prev record; m4 record; n int := 0;
        hist numeric[]; x numeric; mu numeric; sd numeric; z numeric; pct numeric; s numeric; others numeric;
        r record; med_void numeric; med_disc numeric;
begin
  wt := v_today - (extract(dow from v_today)::int + 1);   -- last Saturday
  wf := wt - 6;                                           -- the Sunday before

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
  end loop;

  -- B. protein: what was used vs what the sold dishes needed
  for r in select * from public.protein_report(wf, wt) where items_mapped > 0 and expected_kg > 0 and usage_kg > 0 loop
    s := private.monitor_sens('protein', r.branch_id);
    if r.variance_pct > r.tolerance_pct * s and r.variance_kg > 2 then
      n := n + private.add_alert_d('protein:' || r.branch_id || ':' || r.protein || ':' || wf, 'protein',
        case when r.variance_pct > 2 * r.tolerance_pct * s then 'high' else 'warn' end, r.branch_id,
        r.branch || ': ' || r.protein_name || ' زايد ' || round(r.variance_kg, 1) || ' كغ عن المبيعات',
        'الأسبوع ' || wf || ' إلى ' || wt || E':\n' ||
        '• حسب اللي انباع المفروض يصرف ' || r.expected_kg || ' كغ' || E'\n' ||
        '• صرف فعلياً ' || r.usage_kg || ' كغ' || case when r.counted then ' (محسوب من الجرد)' else ' (حسب المستلم، بدون جرد آخر الأسبوع)' end || E'\n' ||
        '• الفرق ' || r.variance_kg || ' كغ (' || r.variance_pct || '٪)' || case when r.value_kwd > 0 then ' ≈ ' || round(r.value_kwd, 1) || ' د.ك' else '' end ||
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
    from cashier_sales c join branches br on br.id = c.branch_id where c.period_from = wf and c.net_sales > 0 loop
    s := private.monitor_sens('cashier', r.branch_id);
    if r.void_amount >= 10 * s and (r.void_amount / r.net_sales >= greatest(3 * coalesce(med_void,0), 0.004) * s
        or (r.own_void > 0 and r.void_amount >= 2 * s * r.own_void)) then
      n := n + private.add_alert_d('cashier_void:' || r.cashier_id || ':' || wf, 'cashier', 'warn', r.branch_id,
        r.bname || ': إلغاءات الكاشير ' || r.cashier || ' عالية',
        'الأسبوع ' || wf || ': ألغى ' || round(r.void_amount, 1) || ' د.ك (' || coalesce(r.void_qty::int, 0) || ' صنف) من مبيعات ' || round(r.net_sales) || ' د.ك = ' ||
        round(100 * r.void_amount / r.net_sales, 2) || '٪. المعتاد بين الكاشيرية ' || round(100 * coalesce(med_void,0), 2) || '٪' ||
        coalesce('، ومعدله هو ' || round(r.own_void, 1) || ' د.ك بالأسبوع', '') || '. راجع تقرير الإلغاءات في فودكس.',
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

CREATE OR REPLACE FUNCTION private.alert_causes(p_branch uuid, p_from date, p_to date, p_protein text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare w record; h record; t text[] := '{}'; r record; v_new text;
begin
  select * into w from private.branch_week(p_branch, p_from, p_to);
  select avg(x.discounts) disc, avg(x.voids) voids, avg(x.orders) orders, avg(x.waste) waste from generate_series(1,4) k
    cross join lateral private.branch_week(p_branch, p_from - 7*k, p_to - 7*k) x into h;
  if w.discounts > 10 and w.discounts > 1.5 * coalesce(h.disc,0) then
    t := t || ('الخصومات في فودكس زادت: ' || round(w.discounts) || ' د.ك والمعتاد ' || round(coalesce(h.disc,0)) || ' د.ك'); end if;
  if w.voids > 10 and w.voids > 1.5 * coalesce(h.voids,0) then
    t := t || ('الإلغاءات (void) زادت: ' || round(w.voids) || ' د.ك والمعتاد ' || round(coalesce(h.voids,0)) || ' د.ك'); end if;
  if w.waste > 0 then t := t || ('هدر مسجل بقيمة ' || round(w.waste, 1) || ' د.ك'); end if;
  if w.gap > 0 then t := t || ('نقص في الجرد بقيمة ' || round(w.gap, 1) || ' د.ك'); end if;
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
  -- dishes sold this week that were not sold in the 4 weeks before
  select string_agg(distinct left(p.product_name, 40), '، ') into v_new from foodics_product_sales p
    where p.branch_id = p_branch and p.period_from between p_from and p_to and p.qty >= 5
      and not exists (select 1 from foodics_product_sales q where q.branch_id = p_branch and q.product_id = p.product_id and q.period_from between p_from - 28 and p_from - 1);
  if v_new is not null then t := t || ('أصناف جديدة انباعت: ' || v_new); end if;
  return case when array_length(t,1) > 0 then E'\nأسباب محتملة:\n• ' || array_to_string(t, E'\n• ') else E'\nما لقيت سبب واضح في البيانات. يحتاج تسأل الفرع.' end;
end $function$;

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
    group by 1, 2),
  exp as (select sold.branch_id, sold.protein, sum(grams) / 1000.0 / (max(g.yield_pct) / 100.0) kg
          from sold join g on g.key = sold.protein group by 1, 2),
  mv as (
    select m.branch_id, i.protein_group protein, m.kind, m.qty * private.item_kg(m.item_id) kg,
           (m.created_at at time zone 'Asia/Kuwait')::date d,
           coalesce(m.unit_cost, i.avg_cost, i.last_price, 0) / nullif(private.item_kg(m.item_id),0) cost_kg
    from stock_movements m join inv_items i on i.id = m.item_id
    where i.protein_group is not null and private.item_kg(m.item_id) is not null),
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
        and (m.created_at at time zone 'Asia/Kuwait')::date between p_from and p_to),
    (select coalesce(sum(private.mv_value(m)),0) from stock_movements m where m.branch_id = p_branch and m.kind = 'waste'
        and (m.created_at at time zone 'Asia/Kuwait')::date between p_from and p_to),
    (select coalesce(sum(case when m.qty < 0 then private.mv_value(m) else -private.mv_value(m) end),0) from stock_movements m
        where m.branch_id = p_branch and m.kind = 'count_adjust' and (m.created_at at time zone 'Asia/Kuwait')::date between p_from and p_to)
$function$;

drop function if exists public.b2b_apply_products(text, jsonb, date, date, numeric);
drop function if exists private.sales_last_ready();
drop function if exists private.products_ready(date, date);
drop function if exists private.sales_day_ready(date);
drop function if exists private.b2b_protein(text);
