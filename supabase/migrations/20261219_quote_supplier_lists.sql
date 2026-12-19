-- Supplier quotes: a private list per supplier + one-time monthly-quantity requests (Badr, 2026-12-19).
-- 1) The owners pick, in the portal, which of our products one supplier sees. The supplier opens them through
--    a private link (locarbkw.com/q/#k=KEY). Without a link the page works as before (catalog_mode = 'all'),
--    or shows no list at all, only the upload box (catalog_mode = 'listed_only').
-- 2) On his list the supplier can ask to know the monthly quantity of some products. An owner approves or
--    refuses each one in the portal. An approved quantity shows on the next opening, for view_minutes, then hides.
--    Every showing is logged. (A screenshot can still keep it: this limits exposure, it does not stop it.)

alter table public.quote_settings
  add column if not exists catalog_mode text not null default 'all' check (catalog_mode in ('all', 'listed_only')),
  add column if not exists qty_view_minutes int not null default 10 check (qty_view_minutes between 1 and 1440),
  add column if not exists qty_requests_per_day int not null default 30 check (qty_requests_per_day between 1 and 500);

create table if not exists public.quote_supplier_lists (
  id uuid primary key default gen_random_uuid(),
  access_key text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  name text not null check (length(trim(name)) between 1 and 120),
  phone text check (phone is null or phone ~ '^[0-9]{8,15}$'),
  supplier_id uuid references public.suppliers(id) on delete set null,
  show_qty boolean not null default false,       -- true = this supplier sees the monthly quantity of his items always
  active boolean not null default true,
  note text,
  created_by uuid, created_at timestamptz not null default now(),
  updated_by uuid, updated_at timestamptz not null default now(),
  last_open_at timestamptz
);

create table if not exists public.quote_supplier_items (
  list_id uuid not null references public.quote_supplier_lists(id) on delete cascade,
  stock_id uuid not null references public.inv_items(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (list_id, stock_id)
);

create table if not exists public.quote_qty_requests (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.quote_supplier_lists(id) on delete cascade,
  stock_id uuid not null references public.inv_items(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_at timestamptz not null default now(),
  decided_by uuid, decided_at timestamptz,
  first_seen_at timestamptz,                      -- set the first time the page shows it; hidden after view_minutes
  view_minutes int
);
create unique index if not exists quote_qty_requests_open on public.quote_qty_requests (list_id, stock_id)
  where status = 'pending' or (status = 'approved' and first_seen_at is null);
create index if not exists quote_qty_requests_list on public.quote_qty_requests (list_id, requested_at desc);

create table if not exists public.quote_qty_views (    -- log: every time a quantity was shown to a supplier
  id bigserial primary key,
  request_id uuid references public.quote_qty_requests(id) on delete set null,
  list_id uuid, stock_id uuid, qty numeric, seen_at timestamptz not null default now()
);

alter table public.quote_supplier_lists enable row level security;
alter table public.quote_supplier_items enable row level security;
alter table public.quote_qty_requests enable row level security;
alter table public.quote_qty_views enable row level security;
-- no table policies: the portal goes through the functions below; the public page through the edge function.
revoke all on public.quote_supplier_lists, public.quote_supplier_items, public.quote_qty_requests, public.quote_qty_views from anon, authenticated;

-- ---------- portal (quotes_manage) ----------
create or replace function public.quote_lists_get()
returns jsonb language plpgsql stable security definer set search_path = public, private as $$
begin
  if not private.has_perm('quotes_manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'mode', (select catalog_mode from quote_settings where id = 1),
    'view_minutes', (select qty_view_minutes from quote_settings where id = 1),
    'lists', coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.id, 'key', l.access_key, 'name', l.name, 'phone', l.phone, 'show_qty', l.show_qty, 'active', l.active,
        'note', l.note, 'created_at', l.created_at, 'last_open_at', l.last_open_at,
        'items', (select coalesce(jsonb_agg(i.stock_id), '[]') from quote_supplier_items i where i.list_id = l.id),
        'quotes', (select count(*) from supplier_quotes q where l.phone is not null and q.phone = l.phone))
        order by l.active desc, l.name) from quote_supplier_lists l), '[]'),
    'requests', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'list_id', r.list_id, 'list', l.name, 'stock_id', r.stock_id, 'item', s.name_ar, 'unit', s.unit,
        'status', r.status, 'requested_at', r.requested_at, 'decided_at', r.decided_at, 'first_seen_at', r.first_seen_at)
        order by (r.status = 'pending') desc, r.requested_at desc)
        from (select * from quote_qty_requests order by requested_at desc limit 300) r
        join quote_supplier_lists l on l.id = r.list_id join inv_stock s on s.id = r.stock_id), '[]'));
end $$;

-- products to pick from, with monthly use (same rule as the public page: transfers out, else purchases, 60 days / 2)
create or replace function public.quote_lists_stock()
returns jsonb language plpgsql stable security definer set search_path = public, private as $$
declare c jsonb;
begin
  if not private.has_perm('quotes_manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  c := public.quote_catalog_srv();
  return jsonb_build_object('cats', c->'cats', 'items',
    (select coalesce(jsonb_agg(jsonb_build_object('id', x->'id', 'n', x->'n', 'e', x->'e', 'u', x->'u', 'c', x->'c', 'm', x->'m')), '[]')
       from jsonb_array_elements(c->'items') x));
end $$;

create or replace function public.quote_list_save(p_id uuid, p_name text, p_phone text, p_show_qty boolean,
                                                  p_active boolean, p_note text, p_items uuid[])
returns uuid language plpgsql security definer set search_path = public, private as $$
declare v uuid; ph text := nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '');
begin
  if not private.has_perm('quotes_manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  if ph is not null and length(ph) = 8 then ph := '965' || ph; end if;
  if p_id is null then
    insert into quote_supplier_lists (name, phone, show_qty, active, note, created_by, updated_by,
                                      supplier_id)
    values (trim(p_name), ph, coalesce(p_show_qty, false), coalesce(p_active, true), nullif(trim(p_note), ''), auth.uid(), auth.uid(),
            (select s.id from suppliers s where ph is not null and right(regexp_replace(coalesce(s.phone, ''), '\D', '', 'g'), 8) = right(ph, 8) limit 1))
    returning id into v;
  else
    update quote_supplier_lists set name = trim(p_name), phone = ph, show_qty = coalesce(p_show_qty, false),
      active = coalesce(p_active, true), note = nullif(trim(p_note), ''), updated_by = auth.uid(), updated_at = now()
     where id = p_id returning id into v;
    if v is null then raise exception 'not found'; end if;
  end if;
  delete from quote_supplier_items where list_id = v and not (stock_id = any(coalesce(p_items, '{}')));
  insert into quote_supplier_items (list_id, stock_id)
    select v, s.id from inv_stock s where s.id = any(coalesce(p_items, '{}')) on conflict do nothing;
  return v;
end $$;

create or replace function public.quote_list_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public, private as $$
begin
  if not private.has_perm('quotes_manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from quote_supplier_lists where id = p_id;
end $$;

-- new private link (the old one stops working)
create or replace function public.quote_list_new_key(p_id uuid)
returns text language plpgsql security definer set search_path = public, private as $$
declare k text;
begin
  if not private.has_perm('quotes_manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  update quote_supplier_lists set access_key = encode(extensions.gen_random_bytes(18), 'hex'), updated_by = auth.uid(), updated_at = now()
   where id = p_id returning access_key into k;
  return k;
end $$;

create or replace function public.quote_qty_decide(p_ids uuid[], p_ok boolean)
returns int language plpgsql security definer set search_path = public, private as $$
declare n int;
begin
  if not private.has_perm('quotes_manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  update quote_qty_requests set status = case when p_ok then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now(),
         view_minutes = case when p_ok then (select qty_view_minutes from quote_settings where id = 1) end
   where id = any(p_ids) and status = 'pending';
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.quote_lists_mode(p_mode text, p_view_minutes int default null)
returns void language plpgsql security definer set search_path = public, private as $$
begin
  if not private.has_perm('quotes_manage') then raise exception 'not allowed' using errcode = '42501'; end if;
  update quote_settings set catalog_mode = coalesce(p_mode, catalog_mode),
         qty_view_minutes = coalesce(p_view_minutes, qty_view_minutes), updated_by = auth.uid(), updated_at = now() where id = 1;
end $$;

-- ---------- edge function (service role only) ----------
-- The list behind a private link, with what this supplier may see right now. Marks approved quantities as seen
-- (first showing starts the clock) and logs each showing.
create or replace function public.quote_list_open_srv(p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l quote_supplier_lists; c jsonb; mins int;
begin
  select * into l from quote_supplier_lists where access_key = p_key and active;
  if not found then return null; end if;
  update quote_supplier_lists set last_open_at = now() where id = l.id;
  update quote_qty_requests set first_seen_at = now()
   where list_id = l.id and status = 'approved' and first_seen_at is null;
  c := public.quote_catalog_srv();
  with vis as (
    select r.id, r.stock_id from quote_qty_requests r
     where r.list_id = l.id and r.status = 'approved' and r.first_seen_at > now() - make_interval(mins => coalesce(r.view_minutes, 10))),
  shown as (
    insert into quote_qty_views (request_id, list_id, stock_id, qty)
    select v.id, l.id, v.stock_id, (x->>'m')::numeric from vis v
      join jsonb_array_elements(c->'items') x on (x->>'id')::uuid = v.stock_id
    returning stock_id)
  select count(*) into mins from shown;
  return jsonb_build_object(
    'id', l.id, 'name', l.name, 'phone', l.phone, 'show_qty', l.show_qty,
    'items', (select coalesce(jsonb_agg(i.stock_id), '[]') from quote_supplier_items i where i.list_id = l.id),
    'visible', (select coalesce(jsonb_object_agg(r.stock_id,
                   extract(epoch from (r.first_seen_at + make_interval(mins => coalesce(r.view_minutes, 10)) - now()))::int), '{}')
                  from quote_qty_requests r
                 where r.list_id = l.id and r.status = 'approved' and r.first_seen_at > now() - make_interval(mins => coalesce(r.view_minutes, 10))),
    'req', (select coalesce(jsonb_object_agg(z.stock_id, z.st), '{}') from (
              select distinct on (r.stock_id) r.stock_id,
                     case when r.status = 'pending' then 'pending' when r.status = 'rejected' then 'rejected'
                          when r.first_seen_at > now() - make_interval(mins => coalesce(r.view_minutes, 10)) then 'open' else 'seen' end st
                from quote_qty_requests r where r.list_id = l.id order by r.stock_id, r.requested_at desc) z),
    'cat', c);
end $$;

create or replace function public.quote_qty_request_srv(p_key text, p_items uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare l quote_supplier_lists; cap int; used int; n int;
begin
  select * into l from quote_supplier_lists where access_key = p_key and active;
  if not found then return jsonb_build_object('ok', false, 'code', 'bad_key'); end if;
  select qty_requests_per_day into cap from quote_settings where id = 1;
  select count(*) into used from quote_qty_requests where list_id = l.id and requested_at > now() - interval '1 day';
  insert into quote_qty_requests (list_id, stock_id)
  select l.id, i.stock_id from quote_supplier_items i
   where i.list_id = l.id and i.stock_id = any(coalesce(p_items, '{}'))
     and not exists (select 1 from quote_qty_requests r where r.list_id = l.id and r.stock_id = i.stock_id
                      and (r.status = 'pending' or (r.status = 'approved' and r.first_seen_at is null)))
   limit greatest(0, coalesce(cap, 30) - used)
  on conflict do nothing;
  get diagnostics n = row_count;
  if n > 0 then
    perform private.notify_perm('quotes_manage', 'مورد يطلب يعرف السحب الشهري',
      l.name || ' · ' || n || ' منتج', 'https://locarbkw.com/my/quotes/#lists');
  end if;
  return jsonb_build_object('ok', true, 'added', n, 'name', l.name, 'left', greatest(0, coalesce(cap, 30) - used - n));
end $$;

revoke all on function public.quote_lists_get(), public.quote_lists_stock(),
  public.quote_list_save(uuid, text, text, boolean, boolean, text, uuid[]), public.quote_list_delete(uuid),
  public.quote_list_new_key(uuid), public.quote_qty_decide(uuid[], boolean), public.quote_lists_mode(text, int),
  public.quote_list_open_srv(text), public.quote_qty_request_srv(text, uuid[]) from public, anon, authenticated;
grant execute on function public.quote_lists_get(), public.quote_lists_stock(),
  public.quote_list_save(uuid, text, text, boolean, boolean, text, uuid[]), public.quote_list_delete(uuid),
  public.quote_list_new_key(uuid), public.quote_qty_decide(uuid[], boolean), public.quote_lists_mode(text, int) to authenticated;
grant execute on function public.quote_list_open_srv(text), public.quote_qty_request_srv(text, uuid[]) to service_role;

-- ROLLBACK:
-- drop function public.quote_lists_get(), public.quote_lists_stock(), public.quote_list_save(uuid, text, text, boolean, boolean, text, uuid[]),
--   public.quote_list_delete(uuid), public.quote_list_new_key(uuid), public.quote_qty_decide(uuid[], boolean), public.quote_lists_mode(text, int),
--   public.quote_list_open_srv(text), public.quote_qty_request_srv(text, uuid[]);
-- drop table public.quote_qty_views, public.quote_qty_requests, public.quote_supplier_items, public.quote_supplier_lists;
-- alter table public.quote_settings drop column catalog_mode, drop column qty_view_minutes, drop column qty_requests_per_day;
