-- 24 Dec 2026 (Badr: «نزلها على تجربة الأول... متواصلة بداتا أصلية، بس خلها ديمو»): trial of the Qurain purchase orders.
-- The trial page reads real suppliers, items and prices through the one read-only function below.
-- Orders written in the trial stay on the phone that wrote them: no order table, no trigger, no notification, nothing sent.
-- The full version waits in supabase/pending/20261224_purchase_orders.sql; it drops these two functions when it goes live.

-- one outside supplier's items: last price, the price before it, weekly use and buying, a cheaper supplier
create function private.po_trial_items(p_supplier uuid) returns jsonb language sql stable security definer set search_path = public as $$
  with k as (select id from branches where is_central_kitchen limit 1),
  ext as (select id from suppliers where not internal_unit),
  hist as (   -- every approved price from this supplier, newest first; a missing or impossible invoice date falls back to the entry date
    select pl.item_id, pl.unit_price p, coalesce(nullif(pl.pack_factor, 0), 1) f, pl.unit_price / coalesce(nullif(pl.pack_factor, 0), 1) u, x.d, pl.raw_name, pl.unit_text,
           row_number() over (partition by pl.item_id order by x.d desc, i.created_at desc, pl.line_no desc) rn
      from purchase_invoice_lines pl join purchase_invoices i on i.id = pl.invoice_id
      cross join lateral (select case when i.invoice_date between i.created_at::date - 60 and i.created_at::date + 1 then i.invoice_date else i.created_at::date end d) x
     where i.supplier_id = p_supplier and i.status = 'approved' and pl.item_id is not null and pl.unit_price > 0),
  si as (select item_id, p last_price, d last_date, f, u, raw_name, nullif(trim(unit_text), '') pack_unit from hist where rn = 1),
  mix as (select h.item_id from hist h join si on si.item_id = h.item_id where h.d >= current_date - 28 group by h.item_id having max(greatest(h.f, si.f)) > min(least(h.f, si.f)) * 1.1),   -- pack entered with different sizes this month: no quantity is suggested
  chg as (    -- newest invoice whose price was different: the price before the current one. A jump of x1.8 is a pack mistake, not a price
    select distinct on (h.item_id) h.item_id, h.u, h.d, h.rn from hist h join si c on c.item_id = h.item_id
     where abs(h.u - c.u) > c.u * 0.005 and h.u between c.u / 1.8 and c.u * 1.8 order by h.item_id, h.rn),
  since as (select h.item_id, min(h.d) d from hist h join chg c on c.item_id = h.item_id and h.rn < c.rn group by 1),
  mv as (
    select m.item_id, greatest(sum(-m.qty) filter (where m.kind in ('transfer_out', 'production_use', 'consumption')), 0) / 4 w,
           greatest(sum(m.qty) filter (where m.kind = 'purchase'), 0) / 4 b
      from stock_movements m where m.branch_id = (select id from k) and m.created_at >= now() - interval '28 days'
       and m.item_id in (select item_id from si) group by 1),
  buy as (
    select pl.item_id, i.supplier_id, sum(coalesce(pl.received_qty, pl.qty) * coalesce(pl.pack_factor, 1)) q
      from purchase_invoice_lines pl join purchase_invoices i on i.id = pl.invoice_id join ext on ext.id = i.supplier_id
     where i.status = 'approved' and coalesce(i.invoice_date, i.created_at::date) >= current_date - 56 and pl.item_id in (select item_id from si) group by 1, 2),
  share as (select item_id, sum(q) filter (where supplier_id = p_supplier) / nullif(sum(q), 0) s from buy group by 1),
  other as (  -- cheapest other outside supplier in the last 60 days; big gaps are usually another pack, so they are left out
    select distinct on (x.item_id) x.item_id, s.name, x.last_price / coalesce(nullif(x.pack_factor, 0), 1) u, x.last_date
      from supplier_items x join suppliers s on s.id = x.supplier_id and not s.internal_unit and s.status = 'active'
      join si on si.item_id = x.item_id
     where x.supplier_id <> p_supplier and x.last_price > 0 and x.last_date between current_date - 60 and current_date
       and x.last_price / coalesce(nullif(x.pack_factor, 0), 1) between si.u * 0.6 and si.u * 0.98
     order by x.item_id, x.last_price / coalesce(nullif(x.pack_factor, 0), 1))
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', it.id, 'ar', it.name_ar, 'en', it.name_en, 'sn', nullif(trim(si.raw_name), ''), 'cat', cat.name, 'fresh', coalesce(cat.name like 'خضار%', false),
      'u', coalesce(si.pack_unit, un.name), 'iu', un.name, 'f', si.f,
      'p', round(si.last_price, 4), 'src', 'invoice',
      'at', si.last_date,
      'last', si.last_price, 'lastAt', si.last_date,
      'was', round(chg.u * si.f, 4), 'wasAt', since.d,
      'base', round(case when chg.u < si.u and since.d >= current_date - 30 then chg.u else si.u end * si.f, 4),
      'baseSrc', case when chg.u < si.u and since.d >= current_date - 30 then 'before' else 'invoice' end,
      'w', round(mv.w * share.s / si.f, 3), 'b', round(mv.b * share.s / si.f, 3),
      'mix', case when mix.item_id is not null then true end, 'cs', other.name, 'cp', round(other.u * si.f, 4)
    )) order by coalesce(mv.b * share.s / si.f * si.last_price, 0) desc, it.name_ar), '[]')
  from si join inv_items it on it.id = si.item_id and it.active and it.merged_into is null
    left join inv_units un on un.id = it.unit_id left join inv_categories cat on cat.id = it.category_id
    left join mix on mix.item_id = si.item_id left join chg on chg.item_id = si.item_id left join since on since.item_id = si.item_id
    left join mv on mv.item_id = si.item_id left join share on share.item_id = si.item_id
    left join other on other.item_id = si.item_id
$$;

-- no argument: who is asking and the outside suppliers. With a supplier: its items. Supplier phones, bank details and staff are never returned.
create function public.po_trial(p_supplier uuid default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (private.is_owner() or private.has_perm('po_view')) then raise exception 'ما عندك صلاحية' using errcode = '42501'; end if;
  if p_supplier is not null then
    if not exists (select 1 from suppliers where id = p_supplier and status = 'active' and not internal_unit) then raise exception 'المورد هذا موقوف أو قسم داخلي'; end if;
    return private.po_trial_items(p_supplier);
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'n', q.n, 'last', q.last, 'min', s.min_order) order by q.last desc nulls last, s.name), '[]')
    from suppliers s join (
      select i.supplier_id, count(distinct pl.item_id) n, max(case when i.invoice_date between i.created_at::date - 60 and i.created_at::date + 1 then i.invoice_date else i.created_at::date end) last
        from purchase_invoices i join purchase_invoice_lines pl on pl.invoice_id = i.id join inv_items it on it.id = pl.item_id and it.active and it.merged_into is null
       where i.status = 'approved' and pl.unit_price > 0 group by 1) q on q.supplier_id = s.id
   where s.status = 'active' and not s.internal_unit);
end $$;
revoke execute on function private.po_trial_items(uuid) from public;
revoke execute on function public.po_trial(uuid) from public, anon;
grant execute on function public.po_trial(uuid) to authenticated;

-- portal button. No role gets the permission yet, so only the owners see it.
insert into public.permission_catalog(key, label, sort_order, app) values ('po_view', 'طلبات الموردين: مشاهدة الطلبات والأسعار', 1, 'po') on conflict (key) do nothing;
insert into public.portal_apps(key, name, url, icon, sort_order, active, for_staff) values ('po', 'طلبات الموردين (تجربة)', 'https://locarbkw.com/my/po/', 'stock', 22, true, false) on conflict (key) do nothing;

-- ROLLBACK:
-- drop function if exists public.po_trial(uuid), private.po_trial_items(uuid);
-- delete from public.portal_apps where key = 'po'; delete from public.permission_catalog where key = 'po_view';
