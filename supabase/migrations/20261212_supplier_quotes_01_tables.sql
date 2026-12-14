-- Supplier quotation page locarbkw.com/q (Badr, 12 Dec 2026).
-- Part 1: tables, private bucket, permissions, portal button. Nothing here is visible to the public:
-- the page talks only to the edge function `supplier-quote`, which uses the service role.

create table if not exists public.quote_settings (
  id int primary key default 1 check (id = 1),
  active boolean not null default true,              -- page on/off
  orange_max_pct numeric not null default 15,        -- up to this % above our price = orange, above it = red
  auto_reads_per_phone int not null default 2,       -- uploads read straight away per phone; more wait for approval
  daily_read_cap int not null default 40,            -- safety cap on AI reads per day (all suppliers)
  notify_phones text[] not null default '{}',        -- WhatsApp numbers told about each new quote (empty = none)
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.quote_settings (id) values (1) on conflict do nothing;

create table if not exists public.quote_viewers (    -- phones allowed to see our real monthly quantities
  phone text primary key check (phone ~ '^[0-9]{8,15}$'),
  name text,
  note text,
  added_by uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.supplier_quotes (
  id uuid primary key default gen_random_uuid(),
  phone text not null check (phone ~ '^[0-9]{8,15}$'),
  company text,
  contact_name text,
  file_path text,
  file_name text,
  file_type text,
  file_sha text,
  status text not null default 'reading' check (status in ('held','reading','done','failed','rejected')),
  error text,
  read_raw jsonb,
  supplier_name_read text,
  currency text,
  valid_until date,
  lines_total int,
  lines_matched int,
  n_red int,
  n_orange int,
  n_ok int,
  supplier_id uuid references public.suppliers(id) on delete set null,
  ip_hash text,
  suspicious_text text,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  released_by uuid,
  seen_at timestamptz
);
create index if not exists supplier_quotes_phone_idx on public.supplier_quotes (phone, created_at desc);
create index if not exists supplier_quotes_created_idx on public.supplier_quotes (created_at desc);

create table if not exists public.supplier_quote_lines (
  id bigserial primary key,
  quote_id uuid not null references public.supplier_quotes(id) on delete cascade,
  line_no int not null,
  raw_name text,
  brand_read text,
  unit_text text,
  unit_price numeric,
  item_id uuid references public.inv_items(id) on delete set null,
  item_sure boolean,
  same_brand boolean,
  stock_qty_per_unit numeric,
  factor_sure boolean,
  price_per_unit numeric,       -- supplier price converted to our stock unit
  ref_price numeric,            -- our price per stock unit when the quote was read
  ref_source text,              -- invoice | avg_cost | last_price
  diff_pct numeric,
  band text check (band in ('red','orange','ok','unsure','nomatch','noref')),
  unique (quote_id, line_no)
);
create index if not exists supplier_quote_lines_item_idx on public.supplier_quote_lines (item_id);

alter table public.quote_settings enable row level security;
alter table public.quote_viewers enable row level security;
alter table public.supplier_quotes enable row level security;
alter table public.supplier_quote_lines enable row level security;

-- portal staff: quotes_view reads, quotes_manage changes settings / allowed phones. anon gets nothing.
drop policy if exists qs_read on public.quote_settings;
create policy qs_read on public.quote_settings for select to authenticated using (private.has_perm('quotes_view') or private.has_perm('quotes_manage'));
drop policy if exists qs_write on public.quote_settings;
create policy qs_write on public.quote_settings for update to authenticated using (private.has_perm('quotes_manage')) with check (private.has_perm('quotes_manage'));
drop policy if exists qv_read on public.quote_viewers;
create policy qv_read on public.quote_viewers for select to authenticated using (private.has_perm('quotes_view') or private.has_perm('quotes_manage'));
drop policy if exists qv_ins on public.quote_viewers;
create policy qv_ins on public.quote_viewers for insert to authenticated with check (private.has_perm('quotes_manage'));
drop policy if exists qv_upd on public.quote_viewers;
create policy qv_upd on public.quote_viewers for update to authenticated using (private.has_perm('quotes_manage')) with check (private.has_perm('quotes_manage'));
drop policy if exists qv_del on public.quote_viewers;
create policy qv_del on public.quote_viewers for delete to authenticated using (private.has_perm('quotes_manage'));
drop policy if exists sq_read on public.supplier_quotes;
create policy sq_read on public.supplier_quotes for select to authenticated using (private.has_perm('quotes_view'));
drop policy if exists sql_read on public.supplier_quote_lines;
create policy sql_read on public.supplier_quote_lines for select to authenticated using (private.has_perm('quotes_view'));

revoke all on public.quote_settings, public.quote_viewers, public.supplier_quotes, public.supplier_quote_lines from anon;
grant select, update on public.quote_settings to authenticated;
grant select, insert, update, delete on public.quote_viewers to authenticated;
grant select on public.supplier_quotes, public.supplier_quote_lines to authenticated;

-- private bucket for the uploaded files (written by the edge function only)
insert into storage.buckets (id, name, public, file_size_limit)
values ('supplier-quotes', 'supplier-quotes', false, 15728640)
on conflict (id) do nothing;
drop policy if exists "supplier quotes read" on storage.objects;
create policy "supplier quotes read" on storage.objects for select to authenticated
  using (bucket_id = 'supplier-quotes' and private.has_perm('quotes_view'));

-- portal button + permissions (LINKS.md §1). Owners (admin) have every permission already.
insert into public.portal_apps (key, name, url, icon, sort_order, active)
values ('quotes', 'عروض أسعار الموردين', 'https://locarbkw.com/my/quotes/', 'stock', 21, true)
on conflict (key) do update set name = excluded.name, url = excluded.url, active = true;
insert into public.permission_catalog (key, label, sort_order, app) values
  ('quotes_view', 'عروض الموردين: مشاهدة العروض والمقارنة والأرخص لكل منتج (فيها أسعارنا)', 215, 'quotes'),
  ('quotes_manage', 'عروض الموردين: الأرقام المسموح لها تشوف الكميات، والموافقة على الرفع الزيادة، والإعدادات', 216, 'quotes')
on conflict (key) do update set label = excluded.label, app = excluded.app;

-- ROLLBACK:
-- delete from public.permission_catalog where key in ('quotes_view','quotes_manage');
-- delete from public.portal_apps where key = 'quotes';
-- drop policy if exists "supplier quotes read" on storage.objects;
-- (bucket 'supplier-quotes': empty it from the dashboard, then delete it)
-- drop table public.supplier_quote_lines, public.supplier_quotes, public.quote_viewers, public.quote_settings;
