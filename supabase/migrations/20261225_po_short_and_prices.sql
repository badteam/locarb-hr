-- 25 Dec 2026, on top of 20261225_po_shared_trial.sql. Still the trial: nothing goes to a supplier, invoices and stock are not touched.
-- 1. Badr «نشوفه بس»: the approver's yes is enough for every order. Owners only see it; big orders and price rises are red.
-- 2. What the main store is short of, a price request to several suppliers, their answers side by side, and the best price becomes the order.
--    Owners only (po_settings.short_open = false) until an owner opens it to the people who write and approve.
-- 3. Alerts, WhatsApp first and then phone + popup. Switched off (po_settings.alerts = false): each one is only written down in po_alerts.
--    supabase/pending/20261225_po_alerts_on.sql turns them on.

alter table public.po_settings add column low_days int not null default 3 check (low_days between 1 and 30),   -- short = fewer days of use than this are left
  add column short_open boolean not null default false,   -- shortage and price requests: false = owners only
  add column wa_template text;                             -- approved WhatsApp template for staff alerts, when there is one

create table public.po_counts (id bigint generated always as identity primary key, item_id uuid not null references public.inv_items(id), qty numeric not null check (qty >= 0), at timestamptz not null default now(), by_id uuid references public.employees(id));
create index on public.po_counts(item_id, at desc);
create table public.po_asks (id uuid primary key default gen_random_uuid(), no bigint generated always as identity, status text not null default 'open' check (status in ('open', 'done', 'closed')), at timestamptz not null default now(), by_id uuid references public.employees(id));
create table public.po_ask_lines (ask_id uuid not null references public.po_asks(id) on delete cascade, item_id uuid not null references public.inv_items(id), qty numeric not null check (qty > 0), primary key (ask_id, item_id));
create table public.po_ask_suppliers (ask_id uuid not null references public.po_asks(id) on delete cascade, supplier_id uuid not null references public.suppliers(id), asked_at timestamptz, via text, asked_by uuid references public.employees(id), primary key (ask_id, supplier_id));
create table public.po_ask_prices (
  ask_id uuid not null references public.po_asks(id) on delete cascade, supplier_id uuid not null references public.suppliers(id), item_id uuid not null references public.inv_items(id),
  has boolean not null default true, price numeric check (price > 0), pack_factor numeric not null default 1 check (pack_factor > 0), unit_text text,
  terms text not null check (terms in ('cash', 'credit')), credit_days int, at timestamptz not null default now(), by_id uuid references public.employees(id), primary key (ask_id, supplier_id, item_id), check (has = (price is not null)));
create index on public.po_ask_prices(supplier_id, item_id, at desc);
create table public.po_alerts (
  id bigint generated always as identity primary key, at timestamptz not null default now(), po_id uuid references public.purchase_orders(id) on delete cascade, employee_id uuid not null references public.employees(id),
  title text not null, body text, red boolean not null default false, items uuid[],
  status text not null check (status in ('off', 'wa', 'sent', 'app')),   -- off: alerts are off; wa: waiting for WhatsApp; sent: WhatsApp took it; app: WhatsApp failed, went to phone and popup
  via text, req_id bigint, err text, done_at timestamptz);
create index on public.po_alerts(status) where status = 'wa';
alter table public.purchase_orders add column ask_id uuid references public.po_asks(id) on delete set null;
alter table public.po_counts enable row level security;
alter table public.po_asks enable row level security;
alter table public.po_ask_lines enable row level security;
alter table public.po_ask_suppliers enable row level security;
alter table public.po_ask_prices enable row level security;
alter table public.po_alerts enable row level security;
revoke all on public.po_counts, public.po_asks, public.po_ask_lines, public.po_ask_suppliers, public.po_ask_prices, public.po_alerts from anon, authenticated;

drop function private.po_tell(uuid[], text, text, uuid);

-- ---------- one supplier's items, with the price he answered in the last 14 days on top ----------
alter function private.po_items_json(uuid) rename to po_items_hist;
create function private.po_items_json(p_supplier uuid) returns jsonb language sql stable security definer set search_path = public as $$
  with h as (select e, (e ->> 'id')::uuid id, (e ->> 'f')::numeric f, o from jsonb_array_elements(private.po_items_hist(p_supplier)) with ordinality x(e, o)),
  q as (select distinct on (item_id) * from po_ask_prices where supplier_id = p_supplier and has and at >= now() - interval '14 days' order by item_id, at desc),
  j as (select h.o, case when q.item_id is null then h.e else (h.e - 'till') || jsonb_strip_nulls(jsonb_build_object('p', q.price, 'src', 'quote', 'at', q.at::date, 'f', q.pack_factor, 'u', coalesce(q.unit_text, h.e ->> 'u'),
            -- the old figures were for a pack of another size
            'base', round((h.e ->> 'base')::numeric * r.k, 4), 'last', round((h.e ->> 'last')::numeric * r.k, 4), 'was', round((h.e ->> 'was')::numeric * r.k, 4), 'cp', round((h.e ->> 'cp')::numeric * r.k, 4),
            'w', round((h.e ->> 'w')::numeric / r.k, 3), 'b', round((h.e ->> 'b')::numeric / r.k, 3), 'oo', round((h.e ->> 'oo')::numeric / r.k, 3))) end e
          from h left join q on q.item_id = h.id left join lateral (select q.pack_factor / h.f k) r on true
        union all   -- he never sold it to us: the price is compared with the last one we paid anybody
        select 100000, jsonb_strip_nulls(jsonb_build_object('id', it.id, 'ar', it.name_ar, 'en', it.name_en, 'cat', cat.name, 'fresh', coalesce(cat.name like 'خضار%', false), 'u', coalesce(q.unit_text, un.name), 'iu', un.name, 'f', q.pack_factor,
               'p', q.price, 'src', 'quote', 'at', q.at::date, 'base', round(o.u * q.pack_factor, 4), 'baseSrc', 'other', 'last', q.price, 'lastAt', q.at::date))
          from q join inv_items it on it.id = q.item_id and it.active left join inv_units un on un.id = it.unit_id left join inv_categories cat on cat.id = it.category_id
          left join lateral (select si.last_price / coalesce(nullif(si.pack_factor, 0), 1) u from supplier_items si join suppliers s on s.id = si.supplier_id and not s.internal_unit where si.item_id = q.item_id and si.last_price > 0 and si.last_date <= current_date order by si.last_date desc limit 1) o on true
         where not exists (select 1 from h where h.id = q.item_id))
  select coalesce(jsonb_agg(e order by o), '[]') from j
$$;

-- ---------- shortage and price requests: owners only until an owner opens them on the settings page ----------
create function private.po_new() returns boolean language sql stable security definer set search_path = public as $$
  select private.is_owner() or ((select short_open from po_settings where id = 1) and (private.po_can('create') or private.po_can('approve')))
$$;
create function private.po_need_new() returns void language plpgsql stable security definer set search_path = public as $$
begin if not private.po_new() then raise exception 'ما عندك صلاحية' using errcode = '42501'; end if; end $$;

-- What the main store holds and uses, for items bought from outside suppliers in the last 90 days.
-- use a day = the bigger of what left the store and what was bought, over 28 days: some withdrawals are not recorded, and then the first reads too low.
-- 'counted' = somebody counted the item within 7 days, on this page (po_counts) or on the count screen. Every movement after a count is added to it.
create function private.po_stock() returns table(item_id uuid, use_day numeric, out28 numeric, buy28 numeric, avail numeric, counted_at timestamptz, counted boolean, last date, gap numeric, buys int, oo numeric, f numeric, unit_text text, price numeric)
language sql stable security definer set search_path = public as $$
  with k as (select id from branches where is_central_kitchen limit 1),
  l as (select pl.item_id, x.d, coalesce(pl.received_qty, pl.qty) * coalesce(nullif(pl.pack_factor, 0), 1) q, coalesce(nullif(pl.pack_factor, 0), 1) f, nullif(trim(pl.unit_text), '') u, pl.unit_price p, i.created_at
          from purchase_invoice_lines pl join purchase_invoices i on i.id = pl.invoice_id join suppliers s on s.id = i.supplier_id and not s.internal_unit
          cross join lateral (select case when i.invoice_date between i.created_at::date - 60 and i.created_at::date + 1 then i.invoice_date else i.created_at::date end d) x
         where i.status = 'approved' and pl.item_id is not null and i.created_at >= now() - interval '100 days'),
  days as (select item_id, d, sum(q) q from l where d >= current_date - 90 group by 1, 2),
  gaps as (select item_id, percentile_cont(0.5) within group (order by g) gap from (select item_id, d - lag(d) over (partition by item_id order by d) g from days where d >= current_date - 56) x where g is not null group by 1),
  buy as (select item_id, max(d) last, coalesce(sum(q) filter (where d >= current_date - 28), 0) b, (count(*) filter (where d >= current_date - 56))::int n from days group by 1),
  pk as (select distinct on (item_id) item_id, f, u, p from l where p > 0 order by item_id, d desc, created_at desc),
  mv as (select m.item_id, greatest(coalesce(sum(-m.qty) filter (where m.kind in ('transfer_out', 'production_use', 'consumption') and m.created_at >= now() - interval '28 days'), 0), 0) o,
                max(m.created_at) filter (where m.kind = 'count_adjust') adj
           from stock_movements m where m.branch_id = (select id from k) group by 1),
  c as (select distinct on (item_id) item_id, qty, at from po_counts order by item_id, at desc, id desc),
  oo as (select pol.item_id, sum(pol.qty * pol.pack_factor) q from purchase_order_lines pol join purchase_orders o on o.id = pol.po_id where o.status in ('pending', 'approved', 'sent') and coalesce(o.sent_at, o.created_at) >= now() - interval '10 days' group by 1)
  select it.id, greatest(coalesce(mv.o, 0), buy.b) / 28, coalesce(mv.o, 0), buy.b,
         case when c.at >= coalesce(mv.adj, '-infinity') then c.qty + coalesce((select sum(m.qty) from stock_movements m where m.branch_id = (select id from k) and m.item_id = it.id and m.created_at > c.at), 0) else coalesce(sl.qty, 0) end,
         greatest(c.at, mv.adj), coalesce(greatest(c.at, mv.adj) >= now() - interval '7 days', false), buy.last, gaps.gap, buy.n, coalesce(oo.q, 0), coalesce(pk.f, 1), pk.u, pk.p
    from buy join inv_items it on it.id = buy.item_id and it.active and it.merged_into is null
    left join mv on mv.item_id = it.id left join gaps on gaps.item_id = it.id left join pk on pk.item_id = it.id left join c on c.item_id = it.id left join oo on oo.item_id = it.id
    left join stock_levels sl on sl.item_id = it.id and sl.branch_id = (select id from k)
   where greatest(coalesce(mv.o, 0), buy.b) > 0
$$;

-- short = less than low_days of use is left (stock and what is on order), or the usual day to buy it has passed.
-- st: 'sure' counted this week and low; 'likely' the system balance is low and the usual day has passed; 'check' only one of the two: count it first.
create function private.po_short_rows() returns table(item_id uuid, st text, low boolean, due boolean, s jsonb) language sql stable security definer set search_path = public as $$
  select x.item_id, case when x.counted then case when x.low then 'sure' end when x.low and x.due then 'likely' when x.low or x.due then 'check' end, x.low, x.due,
         jsonb_strip_nulls(jsonb_build_object('q', round(x.avail, 3), 'w', round(x.use_day * 7, 3), 'min', round(x.use_day * x.low_days, 3), 'o', round(x.out28, 3), 'b', round(x.buy28, 3), 'at', x.counted_at, 'counted', x.counted, 'last', x.last, 'gap', round(x.gap, 1), 'n', x.buys,
           'oo', nullif(round(x.oo, 3), 0), 'f', x.f, 'u', x.unit_text, 'p', x.price))
    from (select t.*, s.low_days, t.avail + t.oo < t.use_day * s.low_days low,
                 coalesce(t.buys >= 3 and t.oo = 0 and current_date - t.last > greatest(t.gap * 1.5, t.gap + 1), false) due
            from private.po_stock() t, po_settings s where s.id = 1) x
$$;

create function public.po_short() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform private.po_need_new();
  return (select coalesce(jsonb_agg(r.s || jsonb_strip_nulls(jsonb_build_object('id', it.id, 'ar', it.name_ar, 'en', it.name_en, 'cat', cat.name, 'iu', un.name, 'st', r.st, 'low', r.low, 'due', r.due,
      'sup', (select count(*) from supplier_items si join suppliers s on s.id = si.supplier_id and s.status = 'active' and not s.internal_unit where si.item_id = it.id)))
      order by (r.s ->> 'w')::numeric / coalesce((r.s ->> 'f')::numeric, 1) * coalesce((r.s ->> 'p')::numeric, 0) desc, it.name_ar), '[]')
    from private.po_short_rows() r join inv_items it on it.id = r.item_id left join inv_units un on un.id = it.unit_id left join inv_categories cat on cat.id = it.category_id);
end $$;

-- a count typed on this page. It corrects the shortage list only: the system's stock is not changed.
create function public.po_count(p_item uuid, p_qty numeric) returns void language plpgsql security definer set search_path = public as $$
begin
  perform private.po_need_new();
  if p_qty is null or p_qty < 0 then raise exception 'اكتب الكمية الموجودة'; end if;
  insert into po_counts(item_id, qty, by_id) values (p_item, p_qty, private.current_employee_id());
end $$;

-- ---------- asking suppliers for a price ----------
create function private.po_ask_code(p_n bigint) returns text language sql immutable as $$ select 'Q-' || lpad(p_n::text, 4, '0') $$;

-- p: {id?, lines: [{id, qty}], suppliers: [uuid]}. Quantities are in stock units.
create function public.po_ask_save(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid := nullif(p ->> 'id', '')::uuid; me uuid := private.current_employee_id();
begin
  perform private.po_need_new();
  if not private.po_can('create') then raise exception 'ما عندك صلاحية تكتب طلب' using errcode = '42501'; end if;
  if v is null then insert into po_asks(by_id) values (me) returning id into v;
  else
    perform 1 from po_asks where id = v and status = 'open' for update;
    if not found then raise exception 'طلب السعر انقفل'; end if;
  end if;
  if p ? 'lines' then
    delete from po_ask_lines where ask_id = v and item_id not in (select (x ->> 'id')::uuid from jsonb_array_elements(p -> 'lines') x where (x ->> 'qty')::numeric > 0);
    insert into po_ask_lines(ask_id, item_id, qty) select v, i.id, (x ->> 'qty')::numeric from jsonb_array_elements(p -> 'lines') x join inv_items i on i.id = (x ->> 'id')::uuid where (x ->> 'qty')::numeric > 0
      on conflict (ask_id, item_id) do update set qty = excluded.qty;
    if not exists (select 1 from po_ask_lines where ask_id = v) then raise exception 'اختار صنف واحد على الأقل'; end if;
  end if;
  if p ? 'suppliers' then
    delete from po_ask_suppliers where ask_id = v and asked_at is null and supplier_id not in (select x::uuid from jsonb_array_elements_text(p -> 'suppliers') x)
       and not exists (select 1 from po_ask_prices q where q.ask_id = v and q.supplier_id = po_ask_suppliers.supplier_id);
    insert into po_ask_suppliers(ask_id, supplier_id) select v, s.id from jsonb_array_elements_text(p -> 'suppliers') x join suppliers s on s.id = x::uuid and s.status = 'active' and not s.internal_unit on conflict do nothing;
  end if;
  return v;
end $$;

create function public.po_ask_get(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare a po_asks;
begin
  perform private.po_need_new();
  select * into a from po_asks where id = p_id;
  if a.id is null then raise exception 'طلب السعر مو موجود'; end if;
  return jsonb_build_object('id', a.id, 'no', private.po_ask_code(a.no), 'status', a.status, 'at', a.at, 'who', (select coalesce(name_ar, full_name) from employees where id = a.by_id),
    'lines', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', l.item_id, 'ar', it.name_ar, 'en', it.name_en, 'iu', un.name, 'qty', l.qty,
        -- what each supplier charged last time, for one stock unit
        'offers', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('s', s.id, 'p', si.last_price, 'f', si.pack_factor, 'u', si.pack_unit, 'at', si.last_date)) order by si.last_price / coalesce(nullif(si.pack_factor, 0), 1)), '[]')
                     from supplier_items si join suppliers s on s.id = si.supplier_id and s.status = 'active' and not s.internal_unit where si.item_id = l.item_id and si.last_price > 0),
        'replies', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('s', q.supplier_id, 'has', q.has, 'p', q.price, 'f', q.pack_factor, 'u', q.unit_text, 'terms', q.terms, 'days', q.credit_days)) order by q.price / q.pack_factor nulls last), '[]') from po_ask_prices q where q.ask_id = a.id and q.item_id = l.item_id)
      )) order by it.name_ar) from po_ask_lines l join inv_items it on it.id = l.item_id left join inv_units un on un.id = it.unit_id where l.ask_id = a.id),
    'suppliers', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', s.id, 'name', s.name, 'asked', x.asked_at, 'via', x.via, 'credit', s.credit_days, 'phone', case when (select trial from po_settings where id = 1) then null else ph.phone end, 'nophone', case when ph.phone is null then true end)) order by s.name), '[]')
        from po_ask_suppliers x join suppliers s on s.id = x.supplier_id
        cross join lateral (select coalesce((select nullif(trim(c.phone), '') from supplier_contacts c where c.supplier_id = s.id and nullif(trim(c.phone), '') is not null order by c.sort_order limit 1), nullif(trim(s.phone), '')) phone) ph where x.ask_id = a.id),
    'orders', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'no', o.po_no, 'supplier', s.name, 'total', o.total, 'status', o.status) order by o.created_at), '[]') from purchase_orders o join suppliers s on s.id = o.supplier_id where o.ask_id = a.id));
end $$;

create function public.po_ask_sent(p_id uuid, p_supplier uuid, p_via text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform private.po_need_new();
  if p_via not in ('whatsapp', 'phone') then raise exception 'اختار طريقة الإرسال'; end if;
  update po_ask_suppliers x set asked_at = now(), via = p_via, asked_by = private.current_employee_id() from po_asks a where a.id = x.ask_id and a.status = 'open' and x.ask_id = p_id and x.supplier_id = p_supplier;
  if not found then raise exception 'المورد مو في طلب السعر'; end if;
end $$;

-- the supplier's answer, typed in. lines: [{id, has, price, f, u}] price for one pack of f stock units; terms for the whole answer
create function public.po_ask_reply(p_id uuid, p_supplier uuid, p_terms text, p_days int, p_lines jsonb) returns void language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  perform private.po_need_new();
  if coalesce(p_terms, '') not in ('cash', 'credit') then raise exception 'اختار كاش أو آجل'; end if;
  perform 1 from po_ask_suppliers x join po_asks a on a.id = x.ask_id and a.status = 'open' where x.ask_id = p_id and x.supplier_id = p_supplier;
  if not found then raise exception 'المورد مو في طلب السعر'; end if;
  if exists (select 1 from jsonb_array_elements(p_lines) x where (x ->> 'has')::boolean and (coalesce((x ->> 'price')::numeric, 0) <= 0 or coalesce((x ->> 'f')::numeric, 0) <= 0)) then raise exception 'اكتب السعر وحجم العبوة'; end if;
  delete from po_ask_prices where ask_id = p_id and supplier_id = p_supplier;
  insert into po_ask_prices(ask_id, supplier_id, item_id, has, price, pack_factor, unit_text, terms, credit_days, by_id)
  select p_id, p_supplier, l.item_id, (x ->> 'has')::boolean, case when (x ->> 'has')::boolean then round((x ->> 'price')::numeric, 4) end, case when (x ->> 'has')::boolean then (x ->> 'f')::numeric else 1 end,
         nullif(trim(x ->> 'u'), ''), p_terms, case when p_terms = 'credit' then nullif(p_days, 0) end, private.current_employee_id()
    from jsonb_array_elements(p_lines) x join po_ask_lines l on l.ask_id = p_id and l.item_id = (x ->> 'id')::uuid;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'اكتب سعر صنف واحد على الأقل'; end if;
end $$;

-- the chosen prices become one draft order for each supplier. picks: [{id, s}]. Only a price the supplier answered with can be chosen.
create function public.po_ask_order(p_id uuid, p_picks jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; v uuid; v_ids jsonb := '[]'; v_no text;
begin
  perform private.po_need_new();
  select private.po_ask_code(no) into v_no from po_asks where id = p_id and status = 'open' for update;
  if v_no is null then raise exception 'طلب السعر انقفل'; end if;
  for r in select q.supplier_id, min(q.terms) terms, max(q.credit_days) days, jsonb_agg(jsonb_build_object('id', q.item_id, 'price', q.price, 'qty', ceil(round(l.qty / q.pack_factor, 4) - 0.001))) lines
             from jsonb_array_elements(p_picks) x join po_ask_prices q on q.ask_id = p_id and q.item_id = (x ->> 'id')::uuid and q.supplier_id = (x ->> 's')::uuid and q.has join po_ask_lines l on l.ask_id = p_id and l.item_id = q.item_id
            group by q.supplier_id loop
    v := public.po_save(jsonb_build_object('supplier_id', r.supplier_id, 'submit', false, 'lines', r.lines, 'note', case when r.terms = 'cash' then 'الدفع كاش' else 'الدفع آجل' || coalesce(' ' || r.days || ' يوم', '') end));
    update purchase_orders set ask_id = p_id where id = v;
    insert into po_events(po_id, by_id, kind, note) values (v, private.current_employee_id(), 'ask', v_no);
    v_ids := v_ids || to_jsonb(v);
  end loop;
  if v_ids = '[]' then raise exception 'اختار سعر رده مورد'; end if;
  update po_asks set status = 'done' where id = p_id;
  return v_ids;
end $$;

create function public.po_ask_end(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin perform private.po_need_new(); update po_asks set status = 'closed' where id = p_id and status = 'open'; end $$;

-- ---------- alerts. All of it waits behind po_settings.alerts, which is off ----------
-- WhatsApp first, through the relay the equipment reports already use. If it is refused, or gives no answer in 90 seconds,
-- the alert goes to the person's phone and pops up in the portal and the staff system (an ordinary notification with popup = true).
create function private.po_alert_app(p_id bigint, p_err text) returns void language plpgsql security definer set search_path = public as $$
declare a po_alerts;
begin
  update po_alerts set status = 'app', err = left(p_err, 300), done_at = now() where id = p_id and status = 'wa' returning * into a;
  if a.id is null then return; end if;
  insert into notifications(employee_id, title, body, link, for_hr, params) values (a.employee_id, a.title, a.body, 'https://locarbkw.com/my/po/' || coalesce('#' || a.po_id, ''), false, jsonb_build_object('popup', true, 'portal_app', 'po', 'red', a.red));
end $$;

create function private.po_tell(p_ids uuid[], p_title text, p_body text, p_po uuid, p_red boolean default false, p_items uuid[] default null) returns void language plpgsql security definer set search_path = public as $$
declare e record; v_id bigint; v_req bigint; v_tok text; s po_settings; v_title text := case when p_red then '🔴 ' else '' end || p_title;
begin
  select * into s from po_settings where id = 1;
  for e in select id, nullif(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), '') phone from employees where id = any(p_ids) and active and user_id is not null loop
    insert into po_alerts(po_id, employee_id, title, body, red, items, status) values (p_po, e.id, v_title, p_body, p_red, p_items, case when s.alerts then 'wa' else 'off' end) returning id into v_id;
    if not s.alerts then continue; end if;
    begin
      select value into v_tok from private.app_secrets where key = 'wa_relay_token';
      if v_tok is null or e.phone is null then perform private.po_alert_app(v_id, 'no phone or no relay'); continue; end if;
      select net.http_post(url := 'https://ismnxzvywbhboxgiiuqh.supabase.co/functions/v1/hr-wa-relay', headers := jsonb_build_object('Content-Type', 'application/json', 'x-relay-token', v_tok),
        body := jsonb_strip_nulls(jsonb_build_object('to', e.phone, 'source', 'po', 'text', v_title || E'\n' || p_body || E'\nhttps://locarbkw.com/my/po/' || coalesce('#' || p_po, ''),
          'template', case when s.wa_template is not null then jsonb_build_object('name', s.wa_template, 'lang', 'ar', 'vars', jsonb_build_array(v_title, p_body)) end)), timeout_milliseconds := 30000) into v_req;
      update po_alerts set req_id = v_req where id = v_id;
    exception when others then perform private.po_alert_app(v_id, sqlerrm);
    end;
  end loop;
exception when others then raise warning 'po_tell: %', sqlerrm;   -- an alert never stops an order
end $$;

-- every minute while alerts are on: read WhatsApp's answers
create function private.po_alert_tick() returns void language plpgsql security definer set search_path = public as $$
declare a record; v_ok boolean; v_body jsonb;
begin
  for a in select x.id, x.at, r.id rid, r.status_code, r.content, r.error_msg from po_alerts x left join net._http_response r on r.id = x.req_id where x.status = 'wa' for update of x skip locked loop
    if a.rid is null then
      if a.at < now() - interval '90 seconds' then perform private.po_alert_app(a.id, 'no answer'); end if;
      continue;
    end if;
    begin v_body := a.content::jsonb; exception when others then v_body := null; end;
    v_ok := a.status_code = 200 and coalesce((v_body ->> 'ok')::boolean, false);
    if v_ok then update po_alerts set status = 'sent', via = v_body ->> 'via', done_at = now() where id = a.id;
    else perform private.po_alert_app(a.id, coalesce(v_body ->> 'error', a.error_msg, 'status ' || a.status_code)); end if;
  end loop;
end $$;

-- items that became short since the last three days, in one message to whoever writes the orders
create function private.po_short_alert() returns int language plpgsql security definer set search_path = public as $$
declare v_ids uuid[]; v_txt text; s po_settings;
begin
  select * into s from po_settings where id = 1;
  if not (s.alerts and s.short_open) then return 0; end if;
  select array_agg(r.item_id), string_agg(i.name_ar, '، ' order by i.name_ar) into v_ids, v_txt from private.po_short_rows() r join inv_items i on i.id = r.item_id
   where r.st in ('sure', 'likely') and not exists (select 1 from po_alerts a where a.items @> array[r.item_id] and a.at > now() - interval '3 days');
  if v_ids is null then return 0; end if;
  perform private.po_tell(s.creators, 'ناقص في القرين: ' || cardinality(v_ids) || ' صنف', left(v_txt, 500), null, false, v_ids);
  return cardinality(v_ids);
end $$;

create function public.po_alert_log() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_owner() then raise exception 'للمالك بس' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(x), '[]') from (select a.at, a.title, a.body, a.red, a.status, coalesce(e.name_ar, e.full_name) who from po_alerts a join employees e on e.id = a.employee_id order by a.id desc limit 12) x);
end $$;

-- ---------- the functions of the first trial, changed ----------
create or replace function public.po_save(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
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
    perform private.po_tell(s.approvers,
      'طلب شراء ينتظر موافقتك ' || o.po_no, (select name from suppliers where id = v_sup) || ' · ' || to_char(o.total, 'FM999,990.000') || ' د.ك', v_id, cardinality(v_reasons) > 0);
  end if;
  return v_id;
end $$;

create or replace function public.po_decide(p_id uuid, p_ok boolean, p_note text default null) returns void language plpgsql security definer set search_path = public as $$
declare o purchase_orders; me uuid := private.current_employee_id();
begin
  select * into o from purchase_orders where id = p_id for update;
  if o.id is null or o.status <> 'pending' then raise exception 'الطلب مو بانتظار الموافقة'; end if;
  if not private.po_can('approve') then raise exception 'ما عندك صلاحية توافق' using errcode = '42501'; end if;
  if not private.is_owner() then
    if o.created_by = me then raise exception 'ما ينفع توافق على طلب كتبته إنت'; end if;
  end if;
  if not p_ok and coalesce(trim(p_note), '') = '' then raise exception 'اكتب سبب الرجوع'; end if;
  update purchase_orders set status = case when p_ok then 'approved' else 'returned' end, decided_by = me, decided_at = now(), decision_note = nullif(trim(p_note), ''), updated_at = now() where id = p_id;
  insert into po_events(po_id, by_id, kind, note) values (p_id, me, case when p_ok then 'approved' else 'returned' end, nullif(trim(p_note), ''));
  perform private.po_tell(array[o.created_by], case when p_ok then 'انعتمد الطلب ' || o.po_no || '، أرسله للمورد' else 'رجع لك الطلب ' || o.po_no end, coalesce(nullif(trim(p_note), ''), (select name from suppliers where id = o.supplier_id)), p_id);
  if p_ok then   -- the owners only see it; red when it is big or a price rose
    perform private.po_tell(array_remove(private.po_owner_ids(), me), 'انعتمد طلب شراء ' || o.po_no, 'وافق ' || (select coalesce(name_ar, full_name) from employees where id = me) || ' · ' || (select name from suppliers where id = o.supplier_id) || ' · ' || to_char(o.total, 'FM999,990.000') || ' د.ك'
      || case when 'limit' = any(o.reasons) then ' · طلب كبير' else '' end || case when 'rise' = any(o.reasons) then ' · فيه سعر زاد' else '' end || case when 'noprice' = any(o.reasons) then ' · فيه صنف بدون سعر' else '' end, p_id, cardinality(o.reasons) > 0);
  end if;
end $$;

create or replace function public.po_home() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := private.current_employee_id(); v_owner boolean := private.is_owner();
begin
  if not private.po_can('view') then raise exception 'ما عندك صلاحية' using errcode = '42501'; end if;
  return jsonb_build_object(
    'me', jsonb_build_object('id', me, 'name', (select coalesce(name_ar, full_name) from employees where id = me), 'owner', v_owner, 'create', private.po_can('create'), 'approve', private.po_can('approve')),
    'new', private.po_new(),
    'asks', case when private.po_new() then (select coalesce(jsonb_agg(x order by x.at desc), '[]') from (select a.id, private.po_ask_code(a.no) no, a.at, (select count(*) from po_ask_lines l where l.ask_id = a.id) n, (select count(*) from po_ask_suppliers q where q.ask_id = a.id) sup,
        (select count(distinct q.supplier_id) from po_ask_prices q where q.ask_id = a.id) back from po_asks a where a.status = 'open' order by a.at desc limit 50) x) else '[]'::jsonb end,
    'settings', (select to_jsonb(s) - 'id' - 'wa_template' - 'updated_at' - 'updated_by' - case when v_owner then '' else 'creators' end - case when v_owner then '' else 'approvers' end from po_settings s where id = 1),
    'orders', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
        select o.id, o.po_no no, o.status, s.name supplier, o.supplier_id, o.total, o.reasons, o.needed_by, o.created_by, o.created_at, o.submitted_at, o.sent_at, o.decided_at,
               (select coalesce(e.name_ar, e.full_name) from employees e where e.id = o.decided_by) decider,
               (select coalesce(e.name_ar, e.full_name) from employees e where e.id = o.created_by) who,
               (select count(*) from purchase_order_lines l where l.po_id = o.id) n
          from purchase_orders o join suppliers s on s.id = o.supplier_id order by o.created_at desc limit 300) x),
    'suppliers', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'n', q.n, 'last', q.last, 'min', s.min_order, 'days', s.delivery_days, 'cutoff', s.order_cutoff, 'credit', s.credit_days) order by q.last desc nulls last, s.name), '[]')
        from suppliers s join (select si.supplier_id, count(*) n, max(si.last_date) filter (where si.last_date <= current_date) last from supplier_items si group by 1) q on q.supplier_id = s.id
       where s.status = 'active' and not s.internal_unit));
end $$;

create or replace function public.po_end(p_id uuid, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare o purchase_orders; v text;
begin
  if not (private.po_can('create') or private.po_can('approve')) then raise exception 'ما عندك صلاحية' using errcode = '42501'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'اكتب السبب'; end if;
  select * into o from purchase_orders where id = p_id for update;
  if o.id is null or o.status in ('received', 'closed', 'cancelled') then raise exception 'الطلب انقفل من قبل'; end if;
  v := case when o.status = 'partial' then 'closed' else 'cancelled' end;
  update purchase_orders set status = v, updated_at = now() where id = p_id;
  insert into po_events(po_id, by_id, kind, note) values (p_id, private.current_employee_id(), v, trim(p_note));
  perform private.po_tell(array_remove(array[o.created_by], private.current_employee_id()), 'انلغى الطلب ' || o.po_no, trim(p_note), p_id);
end $$;

create or replace function public.po_settings_save(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare ids_c uuid[]; ids_a uuid[];
begin
  if not private.is_owner() then raise exception 'للمالك بس' using errcode = '42501'; end if;
  select coalesce(array_agg(v::uuid), '{}') into ids_c from jsonb_array_elements_text(p -> 'creators') v;
  select coalesce(array_agg(v::uuid), '{}') into ids_a from jsonb_array_elements_text(p -> 'approvers') v;
  update po_settings set creators = ids_c, approvers = ids_a, owner_limit = (p ->> 'owner_limit')::numeric, rise_pct = (p ->> 'rise_pct')::numeric,
    fresh_rise_pct = (p ->> 'fresh_rise_pct')::numeric, cover_days = (p ->> 'cover_days')::int,
    low_days = coalesce((p ->> 'low_days')::int, low_days), short_open = coalesce((p ->> 'short_open')::boolean, short_open), updated_at = now(), updated_by = private.current_employee_id() where id = 1;
end $$;

revoke execute on function public.po_short(), public.po_count(uuid, numeric), public.po_ask_save(jsonb), public.po_ask_get(uuid), public.po_ask_sent(uuid, uuid, text), public.po_ask_reply(uuid, uuid, text, int, jsonb), public.po_ask_order(uuid, jsonb), public.po_ask_end(uuid), public.po_alert_log() from public, anon;
grant execute on function public.po_short(), public.po_count(uuid, numeric), public.po_ask_save(jsonb), public.po_ask_get(uuid), public.po_ask_sent(uuid, uuid, text), public.po_ask_reply(uuid, uuid, text, int, jsonb), public.po_ask_order(uuid, jsonb), public.po_ask_end(uuid), public.po_alert_log() to authenticated;
revoke execute on function private.po_new(), private.po_need_new(), private.po_stock(), private.po_short_rows(), private.po_ask_code(bigint), private.po_items_json(uuid), private.po_items_hist(uuid), private.po_alert_app(bigint, text), private.po_tell(uuid[], text, text, uuid, boolean, uuid[]), private.po_alert_tick(), private.po_short_alert() from public;

-- ROLLBACK (the page must first go back to commit 994c16e): run the functions po_save, po_decide, po_home, po_end, po_settings_save and private.po_tell of 20261225_po_shared_trial.sql again, then
-- drop function public.po_short(), public.po_count(uuid, numeric), public.po_ask_save(jsonb), public.po_ask_get(uuid), public.po_ask_sent(uuid, uuid, text), public.po_ask_reply(uuid, uuid, text, int, jsonb), public.po_ask_order(uuid, jsonb), public.po_ask_end(uuid), public.po_alert_log();
-- drop function private.po_new(), private.po_need_new(), private.po_stock(), private.po_short_rows(), private.po_ask_code(bigint), private.po_items_json(uuid), private.po_alert_app(bigint, text), private.po_tell(uuid[], text, text, uuid, boolean, uuid[]), private.po_alert_tick(), private.po_short_alert(); alter function private.po_items_hist(uuid) rename to po_items_json;
-- alter table public.purchase_orders drop column ask_id; drop table public.po_alerts, public.po_ask_prices, public.po_ask_suppliers, public.po_ask_lines, public.po_asks, public.po_counts;
-- alter table public.po_settings drop column low_days, drop column short_open, drop column wa_template;
