-- 26 Dec 2026 (Badr: «نحط في البورتل مشاكل منصات التوصيل، تقارير منصات... كل يوم نسوي تقرير ونرفع هناك»): portal page /my/platforms/.
-- Applied 27 Dec 2026 ~02:20 Kuwait, after Badr's «انشره» (02:13). New tables, functions, one private bucket and one portal button; nothing existing is changed.
-- One daily report per platform (Excel). The page reads the file and calls dp_load; a session without a portal sign-in calls private.dp_load_core.
-- A new platform is one row in dp_platforms: it shows as "not connected" until its first report is loaded.
-- No customer names, phones or addresses are kept: the reader refuses a file that has them.

create table public.dp_platforms (
  key text primary key, name_ar text not null, name_en text not null, sort_order int not null default 100, active boolean not null default true,
  connected_at timestamptz, needs text);          -- needs: what is still missing, shown until the first report

create table public.dp_orders (                   -- one row per late or cancelled order
  platform text not null references public.dp_platforms(key), order_no text not null, kind text not null check (kind in ('late', 'cancelled')),
  at timestamptz not null, day date not null, branch text not null, value numeric(10,3) not null default 0,
  cause text not null check (cause in ('kitchen', 'platform', 'both', 'unclear', 'customer')), strength text, evidence text, reason text,
  charged_to text check (charged_to in ('us', 'driver', 'platform', 'customer')), mins jsonb not null default '{}', updated_at timestamptz not null default now(),
  primary key (platform, order_no, kind));
create index dp_orders_day on public.dp_orders (day);

create table public.dp_cases (                    -- one row per refund or deduction, with its dispute
  id bigint generated always as identity primary key,
  platform text not null references public.dp_platforms(key), ref text not null, at timestamptz not null, day date not null, branch text not null,
  reason text, charged_to text check (charged_to in ('us', 'driver', 'platform', 'customer')),
  amount numeric(10,3) not null default 0, returned numeric(10,3) not null default 0,
  status text not null check (status in ('none', 'missed', 'review', 'accepted', 'rejected', 'removed', 'compensated', 'na')),
  deadline timestamptz, advice text, evidence text, appeal_text text, appeal_ready text, attachment text,
  from_log boolean not null default false, updated_at timestamptz not null default now());
create index dp_cases_ref on public.dp_cases (platform, ref);
create index dp_cases_day on public.dp_cases (day);

create table public.dp_reports (                  -- one per platform and day; the same day again replaces it
  id bigint generated always as identity primary key, platform text not null references public.dp_platforms(key), day date not null,
  covers jsonb not null default '{}',             -- {"late":[from,to],"cancelled":[from,to],"money":[from,to]}: outside these a number is unknown, not zero
  file_name text not null, storage_path text, url text, counts jsonb not null default '{}', loaded_by uuid, loaded_at timestamptz not null default now(),
  unique (platform, day));

alter table public.dp_platforms enable row level security;
alter table public.dp_orders enable row level security;
alter table public.dp_cases enable row level security;
alter table public.dp_reports enable row level security;
revoke all on public.dp_platforms, public.dp_orders, public.dp_cases, public.dp_reports from anon, authenticated;   -- read and written only through the functions below

create function private.dp_load_core(p jsonb, p_by uuid default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_pf text := p->>'platform'; v_day date := (p->>'day')::date; c record; v_id bigint; v_old boolean; n_o int; n_c int := 0; v_counts jsonb;
begin
  if not exists (select 1 from dp_platforms where key = v_pf and active) then raise exception 'المنصة مو معروفة: %', v_pf; end if;
  if v_day is null or v_day > (now() at time zone 'Asia/Kuwait')::date or v_day < date '2026-01-01' then raise exception 'تاريخ التقرير مو صحيح'; end if;
  if coalesce(p->>'file_name', '') = '' then raise exception 'اسم الملف ناقص'; end if;

  insert into dp_orders as o (platform, order_no, kind, at, day, branch, value, cause, strength, evidence, reason, charged_to, mins)
  select v_pf, x.order_no, x.kind, x.at, (x.at at time zone 'Asia/Kuwait')::date, x.branch, coalesce(x.value, 0), x.cause, x.strength, x.evidence, x.reason, x.charged_to, coalesce(x.mins, '{}')
    from jsonb_to_recordset(coalesce(p->'orders', '[]')) x(order_no text, kind text, at timestamptz, branch text, value numeric, cause text, strength text, evidence text, reason text, charged_to text, mins jsonb)
  on conflict (platform, order_no, kind) do update set at = excluded.at, day = excluded.day, branch = excluded.branch, value = excluded.value, cause = excluded.cause,
     strength = excluded.strength, evidence = excluded.evidence, reason = excluded.reason, charged_to = excluded.charged_to, mins = excluded.mins, updated_at = now();
  get diagnostics n_o = row_count;

  -- a refund is the same one when platform, order number and branch match within 3 days (Keeta shows only the last 4 digits).
  -- from_log = seen only as a note on a late order: it never overwrites the refunds sheet.
  for c in select * from jsonb_to_recordset(coalesce(p->'cases', '[]')) x(ref text, at timestamptz, branch text, reason text, charged_to text, amount numeric, returned numeric,
      status text, deadline timestamptz, advice text, evidence text, appeal_text text, appeal_ready text, attachment text, from_log boolean) order by coalesce(from_log, false)
  loop
    v_id := null;
    select id, from_log into v_id, v_old from dp_cases k where k.platform = v_pf and k.ref = c.ref and k.branch = c.branch
       and abs(extract(epoch from k.at - c.at)) <= 3 * 86400 order by abs(extract(epoch from k.at - c.at)) limit 1;
    if v_id is not null and coalesce(c.from_log, false) and not v_old then continue; end if;
    if v_id is null then insert into dp_cases (platform, ref, at, day, branch, status) values (v_pf, c.ref, c.at, current_date, c.branch, c.status) returning id into v_id; end if;
    update dp_cases set at = c.at, day = (c.at at time zone 'Asia/Kuwait')::date, reason = c.reason, charged_to = c.charged_to, amount = coalesce(c.amount, 0), returned = coalesce(c.returned, 0),
       status = c.status, deadline = c.deadline, advice = c.advice, evidence = c.evidence, appeal_text = coalesce(c.appeal_text, appeal_text), appeal_ready = coalesce(c.appeal_ready, appeal_ready),
       attachment = coalesce(c.attachment, attachment), from_log = coalesce(c.from_log, false), updated_at = now() where id = v_id;
    n_c := n_c + 1;
  end loop;

  v_counts := jsonb_build_object('orders', n_o, 'cases', n_c);
  insert into dp_reports as r (platform, day, covers, file_name, storage_path, url, counts, loaded_by)
  values (v_pf, v_day, coalesce(p->'covers', '{}'), p->>'file_name', p->>'storage_path', p->>'url', v_counts, p_by)
  on conflict (platform, day) do update set covers = excluded.covers, file_name = excluded.file_name, storage_path = excluded.storage_path, url = excluded.url,
     counts = excluded.counts, loaded_by = excluded.loaded_by, loaded_at = now();
  update dp_platforms set connected_at = coalesce(connected_at, now()) where key = v_pf;
  return v_counts;
end $$;

create function public.dp_load(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not private.has_perm('delivery_manage') then raise exception 'ما عندك صلاحية ترفع تقرير' using errcode = '42501'; end if;
  return private.dp_load_core(p, auth.uid());
end $$;

-- everything the page needs for a range: numbers per day, platform and branch; refunds of the range and any dispute still open
create function public.dp_dashboard(p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.has_perm('delivery_view') then raise exception 'ما عندك صلاحية' using errcode = '42501'; end if;
  if p_to - p_from > 400 then raise exception 'الفترة طويلة'; end if;
  return jsonb_build_object(
    'can_manage', private.has_perm('delivery_manage'),
    'platforms', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'ar', name_ar, 'en', name_en, 'on', connected_at is not null, 'needs', needs) order by sort_order), '[]') from dp_platforms where active),
    'reports', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'platform', platform, 'day', day, 'covers', covers, 'file', file_name, 'path', storage_path, 'url', url, 'counts', counts, 'at', loaded_at) order by day desc, platform), '[]') from dp_reports),
    'rows', (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from (
        select platform, day, branch, kind, cause, count(*) n, count(*) filter (where charged_to = 'us') us from dp_orders where day between p_from and p_to group by 1, 2, 3, 4, 5) q),
    'hours', (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from (
        select platform, branch, day, extract(hour from at at time zone 'Asia/Kuwait')::int h, count(*) n from dp_orders
         where day between p_from and p_to and kind = 'late' and cause in ('kitchen', 'both') group by 1, 2, 3, 4) q),
    'reasons', (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from (
        select o.platform, o.day, o.reason, count(*) n from dp_orders o where day between p_from and p_to and kind = 'cancelled' and charged_to = 'us' group by 1, 2, 3) q),
    'cases', (select coalesce(jsonb_agg(to_jsonb(c) - 'updated_at' - 'from_log' order by c.at desc), '[]') from dp_cases c
       where c.day between p_from and p_to or c.status = 'review' or c.deadline > now()));
end $$;

create function public.dp_day_orders(p_day date, p_platform text) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.has_perm('delivery_view') then raise exception 'ما عندك صلاحية' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(o) - 'updated_at' - 'day' order by o.at desc), '[]') from dp_orders o where day = p_day and platform = p_platform);
end $$;

revoke execute on function private.dp_load_core(jsonb, uuid) from public, anon, authenticated;
revoke execute on function public.dp_load(jsonb), public.dp_dashboard(date, date), public.dp_day_orders(date, text) from public, anon;
grant execute on function public.dp_load(jsonb), public.dp_dashboard(date, date), public.dp_day_orders(date, text) to authenticated;

insert into public.dp_platforms (key, name_ar, name_en, sort_order, needs) values
  ('keeta', 'كيتا', 'Keeta', 10, null), ('talabat', 'طلبات', 'Talabat', 20, null),
  ('snoonu', 'سنونو', 'Snoonu', 30, 'دخول لوحة الشركاء فيه سجل الطلبات بأوقاتها، والملغي، والخصومات والاعتراضات.'),
  ('deliveroo', 'ديليفرو', 'Deliveroo', 40, 'دخول لوحة الشركاء فيه سجل الطلبات بأوقاتها، والملغي، والخصومات والاعتراضات.');

-- the day's Excel files: private, read with a short signed link
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('delivery-reports', 'delivery-reports', false, 15728640, array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
create policy "delivery reports read" on storage.objects for select to authenticated using (bucket_id = 'delivery-reports' and private.has_perm('delivery_view'));
create policy "delivery reports write" on storage.objects for insert to authenticated with check (bucket_id = 'delivery-reports' and private.has_perm('delivery_manage'));

-- portal button. No role gets the permissions, so only the three owners see it; Badr can give them from the permissions page.
insert into public.permission_catalog (key, label, sort_order, app) values
  ('delivery_view', 'منصات التوصيل: مشاهدة التقارير والخصومات والاعتراضات', 570, 'delivery'),
  ('delivery_manage', 'منصات التوصيل: رفع تقرير اليوم', 571, 'delivery');
insert into public.portal_apps (key, name, url, icon, sort_order, active, for_staff) values ('delivery', 'منصات التوصيل', 'https://locarbkw.com/my/platforms/', 'delivery', 12, true, false);
