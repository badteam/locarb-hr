-- 24 Dec 2026 (Badr «ابدأ»): purchase orders (PO) from the Qurain main store to outside suppliers.
-- NOT APPLIED. Waits for Badr's «نزّله» after he has tried the test copy.
-- Only the main store orders from suppliers. Branch withdrawals (branch_requests) are not touched.
-- Everything here is new and stands beside the old tables; no existing table, function or row changes,
-- except one extra AFTER trigger on purchase_invoices that can never stop an invoice (errors are swallowed).
-- Receiving stays on the existing invoice screen: the invoice is matched to the order, nobody counts twice.

create table public.po_settings (
  id int primary key default 1 check (id = 1),
  creators uuid[] not null default '{}',          -- employees who write orders
  approvers uuid[] not null default '{}',         -- employees who approve orders that do not need an owner
  owner_limit numeric not null default 1000 check (owner_limit >= 0),        -- KD: from this total an owner approves
  rise_pct numeric not null default 0 check (rise_pct >= 0),                 -- a price above the reference by more than this % needs an owner
  fresh_rise_pct numeric not null default 10 check (fresh_rise_pct >= 0),    -- same for vegetables and fruit (their price moves daily)
  cover_days int not null default 7 check (cover_days between 1 and 60),
  company_ar text, company_en text, phone text, deliver_ar text, deliver_en text,   -- printed on the order
  updated_at timestamptz not null default now(), updated_by uuid references public.employees(id)
);
insert into public.po_settings(id) values (1);

create sequence public.po_no_seq;
create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  po_no text not null unique default 'PO-' || to_char(now() at time zone 'Asia/Kuwait', 'YY') || '-' || lpad(nextval('public.po_no_seq')::text, 4, '0'),
  supplier_id uuid not null references public.suppliers(id),
  branch_id uuid not null references public.branches(id),
  status text not null default 'draft' check (status in ('draft','pending','returned','approved','sent','partial','received','closed','cancelled')),
  needed_by date, note text,
  total numeric not null default 0,
  reasons text[] not null default '{}',           -- why an owner is needed: limit, rise, noprice
  created_by uuid references public.employees(id), created_at timestamptz not null default now(),
  submitted_at timestamptz, decided_by uuid references public.employees(id), decided_at timestamptz, decision_note text,
  sent_by uuid references public.employees(id), sent_at timestamptz, sent_via text,
  updated_at timestamptz not null default now()
);
create index on public.purchase_orders(supplier_id, status);
create index on public.purchase_orders(created_at desc);

create table public.purchase_order_lines (
  id uuid primary key default gen_random_uuid(),
  po_id uuid not null references public.purchase_orders(id) on delete cascade,
  line_no int not null,
  item_id uuid not null references public.inv_items(id),
  qty numeric not null check (qty > 0),           -- in the supplier's unit (carton, kg …)
  unit_text text, pack_factor numeric not null default 1 check (pack_factor > 0),   -- stock units inside one supplier unit
  unit_price numeric not null default 0 check (unit_price >= 0),
  ref_price numeric, ref_src text, ref_at date,   -- what the price was compared with when the order was sent for approval
  rise boolean not null default false,
  supplier_name text,                             -- the supplier's own wording for the item
  unique (po_id, item_id)
);
create index on public.purchase_order_lines(item_id);

create table public.supplier_agreed_prices (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers(id),
  item_id uuid not null references public.inv_items(id),
  price numeric not null check (price > 0), pack_factor numeric not null default 1 check (pack_factor > 0),
  valid_from date not null default current_date, valid_to date,
  note text, created_by uuid references public.employees(id), created_at timestamptz not null default now()
);
create index on public.supplier_agreed_prices(supplier_id, item_id, valid_from desc);

create table public.po_invoices (
  invoice_id uuid primary key references public.purchase_invoices(id) on delete cascade,
  po_id uuid not null references public.purchase_orders(id) on delete cascade,
  auto boolean not null default false, linked_by uuid references public.employees(id), linked_at timestamptz not null default now()
);
create index on public.po_invoices(po_id);

create table public.po_events (
  id bigint generated always as identity primary key,
  po_id uuid not null references public.purchase_orders(id) on delete cascade,
  at timestamptz not null default now(), by_id uuid references public.employees(id), kind text not null, note text
);
create index on public.po_events(po_id, at);

-- no direct access: the page goes through the functions below only
alter table public.po_settings enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_order_lines enable row level security;
alter table public.supplier_agreed_prices enable row level security;
alter table public.po_invoices enable row level security;
alter table public.po_events enable row level security;
revoke all on public.po_settings, public.purchase_orders, public.purchase_order_lines, public.supplier_agreed_prices, public.po_invoices, public.po_events from anon, authenticated;

-- ---------- who may do what ----------
create function private.po_can(p text) returns boolean language sql stable security definer set search_path = public as $$
  select private.is_owner() or coalesce((
    select case p
      when 'create' then private.current_employee_id() = any(s.creators)
      when 'approve' then private.current_employee_id() = any(s.approvers)
      when 'view' then private.has_perm('po_view') or private.current_employee_id() = any(s.creators || s.approvers)
      else false end
    from po_settings s where s.id = 1), false)
$$;

create function private.po_tell(p_ids uuid[], p_title text, p_body text, p_po uuid) returns void
language sql security definer set search_path = public as $$
  insert into notifications(employee_id, title, body, link, for_hr)
  select e.id, p_title, p_body, 'https://locarbkw.com/my/po/#' || p_po, false
    from employees e where e.id = any(p_ids) and e.active and e.user_id is not null
$$;
create function private.po_owner_ids() returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') from employees where active and app_role = 'admin' $$;

-- ---------- one supplier's items: price, reference, use, what is already on order ----------
-- weekly use = what left the main store in the last 28 days; weekly buying is given beside it, because some
-- withdrawals are not recorded yet and then use reads too low. Paper stock is not used: it was never fully counted.
create function private.po_items_json(p_supplier uuid) returns jsonb language sql stable security definer set search_path = public as $$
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
  agreed as (
    select distinct on (a.item_id) a.item_id, a.price / a.pack_factor u, a.valid_from, a.valid_to from supplier_agreed_prices a
     where a.supplier_id = p_supplier and a.valid_from <= current_date and (a.valid_to is null or a.valid_to >= current_date)
     order by a.item_id, a.valid_from desc, a.created_at desc),
  okd as (    -- last price somebody already approved on an order
    select distinct on (l.item_id) l.item_id, l.unit_price / l.pack_factor u, o.decided_at::date d
      from purchase_order_lines l join purchase_orders o on o.id = l.po_id
     where o.supplier_id = p_supplier and o.status in ('approved', 'sent', 'partial', 'received', 'closed') and o.decided_at >= now() - interval '90 days'
     order by l.item_id, o.decided_at desc),
  onord as (
    select l.item_id, sum(l.qty * l.pack_factor) q from purchase_order_lines l join purchase_orders o on o.id = l.po_id
     where o.supplier_id = p_supplier and o.status in ('pending', 'approved', 'sent') group by 1),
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
      'p', round(coalesce(ag.u * si.f, si.last_price), 4), 'src', case when ag.u is not null then 'agreed' else 'invoice' end,
      'at', coalesce(ag.valid_from, si.last_date), 'till', ag.valid_to,
      'last', si.last_price, 'lastAt', si.last_date,
      'was', round(chg.u * si.f, 4), 'wasAt', since.d,
      'base', round(case when ag.u is not null then ag.u when okd.u is not null then okd.u
                         when chg.u < si.u and since.d >= current_date - 30 then chg.u else si.u end * si.f, 4),
      'baseSrc', case when ag.u is not null then 'agreed' when okd.u is not null then 'order'
                      when chg.u < si.u and since.d >= current_date - 30 then 'before' else 'invoice' end,
      'w', round(mv.w * share.s / si.f, 3), 'b', round(mv.b * share.s / si.f, 3), 'oo', round(onord.q / si.f, 3),
      'mix', case when mix.item_id is not null then true end, 'cs', other.name, 'cp', round(other.u * si.f, 4)
    )) order by coalesce(mv.b * share.s / si.f * si.last_price, 0) desc, it.name_ar), '[]')
  from si join inv_items it on it.id = si.item_id and it.active and it.merged_into is null
    left join inv_units un on un.id = it.unit_id left join inv_categories cat on cat.id = it.category_id
    left join mix on mix.item_id = si.item_id left join chg on chg.item_id = si.item_id left join since on since.item_id = si.item_id
    left join mv on mv.item_id = si.item_id left join share on share.item_id = si.item_id
    left join agreed ag on ag.item_id = si.item_id left join okd on okd.item_id = si.item_id
    left join onord on onord.item_id = si.item_id left join other on other.item_id = si.item_id
$$;

create function public.po_items(p_supplier uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (private.po_can('create') or private.po_can('approve')) then raise exception 'ما عندك صلاحية' using errcode = '42501'; end if;
  return private.po_items_json(p_supplier);
end $$;

-- ---------- order against invoice against what arrived ----------
create function private.po_match(p_id uuid) returns jsonb language sql stable security definer set search_path = public as $$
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

create function private.po_refresh(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_short int; v_got int; v_new text; v_old text;
begin
  select status into v_old from purchase_orders where id = p_id for update;
  if v_old not in ('approved', 'sent', 'partial', 'received') then return; end if;
  select count(*) filter (where coalesce((m -> l.item_id::text ->> 'got')::numeric, 0) < l.qty * 0.995), count(*) filter (where coalesce((m -> l.item_id::text ->> 'got')::numeric, 0) > 0)
    into v_short, v_got from purchase_order_lines l, (select private.po_match(p_id) -> 'lines' m) x where l.po_id = p_id;
  v_new := case when v_got = 0 then (select case when sent_at is null then 'approved' else 'sent' end from purchase_orders where id = p_id)
                when v_short = 0 then 'received' else 'partial' end;
  if v_new is distinct from v_old then
    update purchase_orders set status = v_new, updated_at = now() where id = p_id;
    insert into po_events(po_id, by_id, kind) values (p_id, private.current_employee_id(), v_new);
  end if;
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

-- ---------- what the page calls ----------
create function public.po_home() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := private.current_employee_id(); v_owner boolean := private.is_owner();
begin
  if not private.po_can('view') then raise exception 'ما عندك صلاحية' using errcode = '42501'; end if;
  return jsonb_build_object(
    'me', jsonb_build_object('id', me, 'name', (select coalesce(name_ar, full_name) from employees where id = me), 'owner', v_owner, 'create', private.po_can('create'), 'approve', private.po_can('approve')),
    'settings', (select to_jsonb(s) - 'id' - 'updated_at' - 'updated_by' - case when v_owner then '' else 'creators' end - case when v_owner then '' else 'approvers' end from po_settings s where id = 1),
    'orders', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
        select o.id, o.po_no no, o.status, s.name supplier, o.supplier_id, o.total, o.reasons, o.needed_by, o.created_by, o.created_at, o.submitted_at, o.sent_at,
               (select coalesce(e.name_ar, e.full_name) from employees e where e.id = o.created_by) who,
               (select count(*) from purchase_order_lines l where l.po_id = o.id) n
          from purchase_orders o join suppliers s on s.id = o.supplier_id order by o.created_at desc limit 300) x),
    'suppliers', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'n', q.n, 'last', q.last, 'min', s.min_order, 'days', s.delivery_days, 'cutoff', s.order_cutoff, 'credit', s.credit_days) order by q.last desc nulls last, s.name), '[]')
        from suppliers s join (select si.supplier_id, count(*) n, max(si.last_date) filter (where si.last_date <= current_date) last from supplier_items si group by 1) q on q.supplier_id = s.id
       where s.status = 'active' and not s.internal_unit));
end $$;

create function public.po_get(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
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

-- save (and send for approval). The server takes unit, pack, reference price and flags itself; the page only sends item, quantity and price.
create function public.po_save(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p ->> 'id', '')::uuid; v_sup uuid := (p ->> 'supplier_id')::uuid; me uuid := private.current_employee_id();
        o purchase_orders; s po_settings; v_cat jsonb; x jsonb; c jsonb; n int := 0; v_total numeric := 0; v_rise boolean; v_reasons text[] := '{}'; v_qty numeric; v_price numeric; v_lim numeric; v_submit boolean := coalesce((p ->> 'submit')::boolean, false);
begin
  if not private.po_can('create') then raise exception 'ما عندك صلاحية تكتب طلب' using errcode = '42501'; end if;
  select * into s from po_settings where id = 1;
  if not exists (select 1 from suppliers where id = v_sup and status = 'active' and not internal_unit) then raise exception 'المورد هذا موقوف أو قسم داخلي'; end if;
  if v_id is not null then
    select * into o from purchase_orders where id = v_id for update;
    if o.id is null then raise exception 'الطلب مو موجود'; end if;
    if o.status not in ('draft', 'returned') then raise exception 'الطلب انرسل للموافقة وما ينفع يتعدل'; end if;
    if o.supplier_id <> v_sup then raise exception 'ما ينفع يتغير المورد. اكتب طلب جديد'; end if;
    delete from purchase_order_lines where po_id = v_id;
  else
    insert into purchase_orders(supplier_id, branch_id, created_by) values (v_sup, (select id from branches where is_central_kitchen limit 1), me) returning * into o;
    v_id := o.id;
    insert into po_events(po_id, by_id, kind) values (v_id, me, 'created');
  end if;
  v_cat := private.po_items_json(v_sup);
  for x in select * from jsonb_array_elements(p -> 'lines') loop
    v_qty := (x ->> 'qty')::numeric;
    if coalesce(v_qty, 0) <= 0 then continue; end if;
    select e into c from jsonb_array_elements(v_cat) e where e ->> 'id' = x ->> 'id';
    if c is null then raise exception 'فيه صنف مو من أصناف هالمورد'; end if;
    v_price := round(coalesce((x ->> 'price')::numeric, (c ->> 'p')::numeric, 0), 4);
    if v_price < 0 then raise exception 'السعر غلط'; end if;
    v_lim := case when (c ->> 'fresh')::boolean and c ->> 'baseSrc' <> 'agreed' then s.fresh_rise_pct else s.rise_pct end;
    v_rise := (c ->> 'base') is not null and v_price > (c ->> 'base')::numeric * (1 + v_lim / 100) + 0.0005;
    n := n + 1;
    insert into purchase_order_lines(po_id, line_no, item_id, qty, unit_text, pack_factor, unit_price, ref_price, ref_src, ref_at, rise, supplier_name)
    values (v_id, n, (c ->> 'id')::uuid, v_qty, c ->> 'u', (c ->> 'f')::numeric, v_price, (c ->> 'base')::numeric, c ->> 'baseSrc',
            case c ->> 'baseSrc' when 'invoice' then (c ->> 'lastAt')::date when 'agreed' then (c ->> 'at')::date end, v_rise, c ->> 'sn');
    v_total := v_total + v_qty * v_price;
    if v_rise then v_reasons := v_reasons || 'rise'::text; end if;
    if v_price = 0 then v_reasons := v_reasons || 'noprice'::text; end if;
  end loop;
  if n = 0 then raise exception 'اكتب كمية لصنف واحد على الأقل'; end if;
  if v_total >= s.owner_limit then v_reasons := v_reasons || 'limit'::text; end if;
  select coalesce(array_agg(distinct r), '{}') into v_reasons from unnest(v_reasons) r;
  update purchase_orders set total = round(v_total, 3), reasons = v_reasons, note = nullif(trim(p ->> 'note'), ''), needed_by = nullif(p ->> 'needed_by', '')::date,
    status = case when v_submit then 'pending' else 'draft' end, submitted_at = case when v_submit then now() end, updated_at = now() where id = v_id returning * into o;
  if v_submit then
    insert into po_events(po_id, by_id, kind) values (v_id, me, 'pending');
    perform private.po_tell(case when cardinality(v_reasons) > 0 then private.po_owner_ids() else s.approvers end,
      'طلب شراء ينتظر موافقتك ' || o.po_no, (select name from suppliers where id = v_sup) || ' · ' || to_char(o.total, 'FM999,990.000') || ' د.ك', v_id);
  end if;
  return v_id;
end $$;

create function public.po_decide(p_id uuid, p_ok boolean, p_note text default null) returns void language plpgsql security definer set search_path = public as $$
declare o purchase_orders; me uuid := private.current_employee_id();
begin
  select * into o from purchase_orders where id = p_id for update;
  if o.id is null or o.status <> 'pending' then raise exception 'الطلب مو بانتظار الموافقة'; end if;
  if not private.po_can('approve') then raise exception 'ما عندك صلاحية توافق' using errcode = '42501'; end if;
  if not private.is_owner() then
    if o.created_by = me then raise exception 'ما ينفع توافق على طلب كتبته إنت'; end if;
    if p_ok and cardinality(o.reasons) > 0 then raise exception 'هالطلب يحتاج موافقة المالك'; end if;
  end if;
  if not p_ok and coalesce(trim(p_note), '') = '' then raise exception 'اكتب سبب الرجوع'; end if;
  update purchase_orders set status = case when p_ok then 'approved' else 'returned' end, decided_by = me, decided_at = now(), decision_note = nullif(trim(p_note), ''), updated_at = now() where id = p_id;
  insert into po_events(po_id, by_id, kind, note) values (p_id, me, case when p_ok then 'approved' else 'returned' end, nullif(trim(p_note), ''));
  perform private.po_tell(array[o.created_by], case when p_ok then 'انعتمد الطلب ' || o.po_no || '، أرسله للمورد' else 'رجع لك الطلب ' || o.po_no end, coalesce(nullif(trim(p_note), ''), (select name from suppliers where id = o.supplier_id)), p_id);
end $$;

create function public.po_mark_sent(p_id uuid, p_via text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not (private.po_can('create') or private.po_can('approve')) then raise exception 'ما عندك صلاحية' using errcode = '42501'; end if;
  if p_via not in ('whatsapp', 'email', 'phone') then raise exception 'اختار طريقة الإرسال'; end if;
  update purchase_orders set status = 'sent', sent_at = now(), sent_by = private.current_employee_id(), sent_via = p_via, updated_at = now() where id = p_id and status = 'approved';
  if not found then raise exception 'الطلب لازم يكون معتمد'; end if;
  insert into po_events(po_id, by_id, kind, note) values (p_id, private.current_employee_id(), 'sent', p_via);
end $$;

-- cancel before anything arrives, or close an order that will not be completed
create function public.po_end(p_id uuid, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare o purchase_orders; v text;
begin
  if not (private.po_can('create') or private.po_can('approve')) then raise exception 'ما عندك صلاحية' using errcode = '42501'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'اكتب السبب'; end if;
  select * into o from purchase_orders where id = p_id for update;
  if o.id is null or o.status in ('received', 'closed', 'cancelled') then raise exception 'الطلب انقفل من قبل'; end if;
  v := case when o.status = 'partial' then 'closed' else 'cancelled' end;
  update purchase_orders set status = v, updated_at = now() where id = p_id;
  insert into po_events(po_id, by_id, kind, note) values (p_id, private.current_employee_id(), v, trim(p_note));
end $$;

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

create function public.po_people() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_owner() then raise exception 'للمالك بس' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', coalesce(e.name_ar, e.full_name), 'job', e.job_title) order by coalesce(e.name_ar, e.full_name)), '[]')
    from employees e join roles r on r.id = e.role_id where e.active and e.user_id is not null and e.app_role <> 'admin' and 'portal_access' = any(r.permissions));
end $$;

create function public.po_settings_save(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare ids_c uuid[]; ids_a uuid[];
begin
  if not private.is_owner() then raise exception 'للمالك بس' using errcode = '42501'; end if;
  select coalesce(array_agg(v::uuid), '{}') into ids_c from jsonb_array_elements_text(p -> 'creators') v;
  select coalesce(array_agg(v::uuid), '{}') into ids_a from jsonb_array_elements_text(p -> 'approvers') v;
  update po_settings set creators = ids_c, approvers = ids_a, owner_limit = (p ->> 'owner_limit')::numeric, rise_pct = (p ->> 'rise_pct')::numeric,
    fresh_rise_pct = (p ->> 'fresh_rise_pct')::numeric, cover_days = (p ->> 'cover_days')::int, updated_at = now(), updated_by = private.current_employee_id() where id = 1;
end $$;

revoke execute on function public.po_items(uuid), public.po_home(), public.po_get(uuid), public.po_save(jsonb), public.po_decide(uuid, boolean, text), public.po_mark_sent(uuid, text),
  public.po_end(uuid, text), public.po_link(uuid, uuid, boolean), public.po_agree(uuid, uuid, numeric, date, text), public.po_people(), public.po_settings_save(jsonb) from public, anon;
grant execute on function public.po_items(uuid), public.po_home(), public.po_get(uuid), public.po_save(jsonb), public.po_decide(uuid, boolean, text), public.po_mark_sent(uuid, text),
  public.po_end(uuid, text), public.po_link(uuid, uuid, boolean), public.po_agree(uuid, uuid, numeric, date, text), public.po_people(), public.po_settings_save(jsonb) to authenticated;
revoke execute on function private.po_can(text), private.po_tell(uuid[], text, text, uuid), private.po_owner_ids(), private.po_items_json(uuid), private.po_match(uuid), private.po_refresh(uuid), private.po_on_invoice() from public;

-- portal button and permission. Who writes and who approves is chosen by name on the page's settings, not here.
insert into public.permission_catalog(key, label, sort_order, app) values ('po_view', 'طلبات الموردين: مشاهدة الطلبات والأسعار', 1, 'po') on conflict (key) do nothing;
insert into public.portal_apps(key, name, url, icon, sort_order, active, for_staff) values ('po', 'طلبات الموردين', 'https://locarbkw.com/my/po/', 'stock', 22, true, false) on conflict (key) do update set name = excluded.name;
-- the trial's read-only functions are no longer needed
drop function if exists public.po_trial(uuid), private.po_trial_items(uuid);

-- ROLLBACK:
-- drop trigger if exists t_po_on_invoice on public.purchase_invoices;
-- drop function if exists public.po_items(uuid), public.po_home(), public.po_get(uuid), public.po_save(jsonb), public.po_decide(uuid, boolean, text), public.po_mark_sent(uuid, text), public.po_end(uuid, text), public.po_link(uuid, uuid, boolean), public.po_agree(uuid, uuid, numeric, date, text), public.po_people(), public.po_settings_save(jsonb);
-- drop function if exists private.po_on_invoice(), private.po_refresh(uuid), private.po_match(uuid), private.po_items_json(uuid), private.po_tell(uuid[], text, text, uuid), private.po_owner_ids(), private.po_can(text);
-- drop table if exists public.po_events, public.po_invoices, public.supplier_agreed_prices, public.purchase_order_lines, public.purchase_orders, public.po_settings;
-- drop sequence if exists public.po_no_seq;
-- delete from public.portal_apps where key = 'po'; delete from public.permission_catalog where key = 'po_view';
