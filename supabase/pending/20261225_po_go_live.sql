-- 25 Dec 2026: the real start of the Qurain purchase orders. NOT APPLIED. Waits for Badr's «نزّله» after the shared trial.
-- Runs on top of supabase/migrations/20261225_po_shared_trial.sql and 20261225_po_short_and_prices.sql.
-- It empties the trial orders and price requests, so Badr is asked about that first. Counts of the main store stay. Alerts have their own file (20261225_po_alerts_on.sql).
-- The page needs no change: it reads po_settings.trial.
-- One extra AFTER trigger on purchase_invoices; it can never stop an invoice (errors are swallowed).

delete from public.po_asks;
delete from public.po_alerts;
delete from public.purchase_orders;   -- trial orders only; lines, events and receipts go with them
drop function public.po_trial_arrive(uuid, jsonb);
drop table public.po_trial_receipts cascade;
alter table public.purchase_orders alter column po_no set default 'PO-' || to_char(now() at time zone 'Asia/Kuwait', 'YY') || '-' || lpad(nextval('public.po_no_seq')::text, 4, '0');
alter sequence public.po_no_seq restart with 1;
update public.po_settings set trial = false where id = 1;

-- ---------- order against invoice against what arrived ----------
create or replace function private.po_match(p_id uuid) returns jsonb language sql stable security definer set search_path = public as $$
  with inv as (select i.* from po_invoices x join purchase_invoices i on i.id = x.invoice_id where x.po_id = p_id and i.status <> 'rejected'),
  il as (
    select pl.item_id, max(pl.raw_name) raw, sum(pl.qty * coalesce(pl.pack_factor, 1)) q,
           sum(coalesce(pl.received_qty, pl.qty) * coalesce(pl.pack_factor, 1)) filter (where inv.received_at is not null) r,
           sum(pl.qty * coalesce(pl.charge_price, pl.unit_price)) / nullif(sum(pl.qty * coalesce(pl.pack_factor, 1)), 0) u
      from purchase_invoice_lines pl join inv on inv.id = pl.invoice_id group by pl.item_id)
  select jsonb_build_object(
    'invoices', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'no', invoice_no, 'at', coalesce(invoice_date, created_at::date), 'total', total_due, 'received', received_at is not null, 'status', status) order by created_at), '[]') from inv),
    'lines', (select coalesce(jsonb_object_agg(l.item_id, jsonb_strip_nulls(jsonb_build_object('inv', round(il.q / l.pack_factor, 3), 'got', round(il.r / l.pack_factor, 3), 'price', round(il.u * l.pack_factor, 4)))), '{}')
                from purchase_order_lines l join il on il.item_id = l.item_id where l.po_id = p_id),
    'extra', (select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(it.name_ar, il.raw), 'qty', round(il.q, 3), 'price', round(il.u, 4))), '[]')
                from il left join inv_items it on it.id = il.item_id
               where il.item_id is null or not exists (select 1 from purchase_order_lines l where l.po_id = p_id and l.item_id = il.item_id)))
$$;

create or replace function public.po_get(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o purchase_orders; v_cat jsonb := '[]';
begin
  if not private.po_can('view') then raise exception 'ما عندك صلاحية' using errcode = '42501'; end if;
  select * into o from purchase_orders where id = p_id;
  if o.id is null then raise exception 'الطلب مو موجود'; end if;
  if o.status = 'pending' then v_cat := private.po_items_json(o.supplier_id); end if;   -- a cheaper supplier is shown while somebody decides
  return jsonb_build_object(
    'order', jsonb_build_object('id', o.id, 'no', o.po_no, 'status', o.status, 'supplier_id', o.supplier_id, 'supplier', (select name from suppliers where id = o.supplier_id),
      'needed_by', o.needed_by, 'note', o.note, 'total', o.total, 'reasons', o.reasons, 'created_by', o.created_by, 'created_at', o.created_at, 'decision_note', o.decision_note, 'sent_via', o.sent_via,
      'who', (select coalesce(name_ar, full_name) from employees where id = o.created_by), 'decider', (select coalesce(name_ar, full_name) from employees where id = o.decided_by), 'decided_at', o.decided_at),
    'contacts', (select coalesce(jsonb_agg(jsonb_build_object('role', role, 'name', name, 'phone', phone, 'email', email) order by sort_order, created_at), '[]') from supplier_contacts where supplier_id = o.supplier_id and coalesce(phone, email) is not null),
    'phone', (select phone from suppliers where id = o.supplier_id), 'email', (select email from suppliers where id = o.supplier_id),
    'lines', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', l.item_id, 'ar', it.name_ar, 'en', it.name_en, 'sn', l.supplier_name, 'qty', l.qty, 'u', l.unit_text, 'iu', un.name, 'f', l.pack_factor,
        'price', l.unit_price, 'ref', l.ref_price, 'refSrc', l.ref_src, 'refAt', l.ref_at, 'rise', l.rise, 'cs', c.e ->> 'cs', 'cp', (c.e ->> 'cp')::numeric)) order by l.line_no)
        from purchase_order_lines l join inv_items it on it.id = l.item_id left join inv_units un on un.id = it.unit_id
        left join lateral (select e from jsonb_array_elements(v_cat) e where e ->> 'id' = l.item_id::text) c on true
       where l.po_id = o.id),
    'match', private.po_match(o.id),
    'candidates', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'no', i.invoice_no, 'at', coalesce(i.invoice_date, i.created_at::date), 'total', i.total_due) order by i.created_at desc), '[]')
        from purchase_invoices i where i.supplier_id = o.supplier_id and i.received_at is not null and i.status <> 'rejected' and not i.price_only and o.status in ('approved', 'sent', 'partial')
         and i.created_at >= o.created_at and not exists (select 1 from po_invoices x where x.invoice_id = i.id)),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('at', e.at, 'kind', e.kind, 'note', e.note, 'who', (select coalesce(name_ar, full_name) from employees where id = e.by_id)) order by e.id), '[]') from po_events e where e.po_id = o.id));
end $$;

-- an invoice was received or changed: tie it to the supplier's open order when there is only one that fits
create function private.po_on_invoice() returns trigger language plpgsql security definer set search_path = public as $$
declare v_po uuid; v_n int; v_no text; v_up int;
begin
  begin
    select po_id into v_po from po_invoices where invoice_id = new.id;
    if v_po is null and new.received_at is not null and new.status <> 'rejected' and not new.price_only then
      select count(*), min(o.id::text)::uuid into v_n, v_po from purchase_orders o
       where o.supplier_id = new.supplier_id and o.branch_id = new.branch_id and o.status in ('approved', 'sent', 'partial')
         and exists (select 1 from purchase_order_lines l join purchase_invoice_lines pl on pl.item_id = l.item_id and pl.invoice_id = new.id where l.po_id = o.id);
      if v_n = 1 then
        insert into po_invoices(invoice_id, po_id, auto, linked_by) values (new.id, v_po, true, private.current_employee_id());
        insert into po_events(po_id, by_id, kind, note) values (v_po, private.current_employee_id(), 'invoice', new.invoice_no);
        select po_no into v_no from purchase_orders where id = v_po;
        select count(*) into v_up from purchase_order_lines l, (select private.po_match(v_po) -> 'lines' m) x
         where l.po_id = v_po and l.unit_price > 0 and (m -> l.item_id::text ->> 'price')::numeric > l.unit_price * 1.001;
        if v_up > 0 then
          perform private.po_tell(private.po_owner_ids() || (select approvers from po_settings where id = 1), 'فاتورة أغلى من الطلب ' || v_no, v_up || ' صنف سعره في الفاتورة أعلى من المعتمد', v_po);
        end if;
      else v_po := null; end if;
    end if;
    if v_po is not null then perform private.po_refresh(v_po); end if;
  exception when others then null;   -- orders must never stop an invoice
  end;
  return null;
end $$;
create trigger t_po_on_invoice after update of received_at, status on public.purchase_invoices for each row execute function private.po_on_invoice();

create function public.po_link(p_id uuid, p_invoice uuid, p_on boolean default true) returns void language plpgsql security definer set search_path = public as $$
begin
  if not (private.po_can('create') or private.po_can('approve')) then raise exception 'ما عندك صلاحية' using errcode = '42501'; end if;
  if p_on then
    if not exists (select 1 from purchase_orders o join purchase_invoices i on i.supplier_id = o.supplier_id where o.id = p_id and i.id = p_invoice and o.status in ('approved', 'sent', 'partial')) then raise exception 'الفاتورة مو لهالمورد أو الطلب مقفول'; end if;
    insert into po_invoices(invoice_id, po_id, linked_by) values (p_invoice, p_id, private.current_employee_id());
    insert into po_events(po_id, by_id, kind, note) values (p_id, private.current_employee_id(), 'invoice', (select invoice_no from purchase_invoices where id = p_invoice));
  else delete from po_invoices where invoice_id = p_invoice and po_id = p_id; end if;
  perform private.po_refresh(p_id);
end $$;

create function public.po_agree(p_supplier uuid, p_item uuid, p_price numeric, p_until date default null, p_note text default null) returns void language plpgsql security definer set search_path = public as $$
begin
  if not private.po_can('approve') then raise exception 'ما عندك صلاحية' using errcode = '42501'; end if;
  insert into supplier_agreed_prices(supplier_id, item_id, price, pack_factor, valid_to, note, created_by)
  select p_supplier, p_item, p_price, coalesce(nullif(pack_factor, 0), 1), p_until, nullif(trim(p_note), ''), private.current_employee_id() from supplier_items where supplier_id = p_supplier and item_id = p_item;
  if not found then raise exception 'الصنف مو من أصناف هالمورد'; end if;
end $$;

revoke execute on function public.po_link(uuid, uuid, boolean), public.po_agree(uuid, uuid, numeric, date, text) from public, anon;
grant execute on function public.po_link(uuid, uuid, boolean), public.po_agree(uuid, uuid, numeric, date, text) to authenticated;
revoke execute on function private.po_on_invoice() from public;
update public.portal_apps set name = 'طلبات الموردين' where key = 'po';
drop function if exists public.po_trial(uuid), private.po_trial_items(uuid);

-- ROLLBACK:
-- drop trigger if exists t_po_on_invoice on public.purchase_invoices; drop function if exists private.po_on_invoice();
-- update public.po_settings set trial = true where id = 1; update public.portal_apps set name = 'طلبات الموردين (تجربة)' where key = 'po';
