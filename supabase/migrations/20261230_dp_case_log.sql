-- 30 Dec 2026 (Badr: «عدل الموقع ده البلاتفورم ... كل ما تلاقي حاجة تحدثها هناك، مثلا اعتراض، وافق، ما وافقش، كل المعلومات فيها بالتاريخ»).
-- /my/platforms/ becomes the live log of every platform case (Talabat, Keeta, Deliveroo, Snoonu): order and refund times, item,
-- shift on duty, customer photo, our proof, the question to the branch and its answer, appeal filed, result, deadline, all dated.
-- Every later check writes rows here with dp_case_save (or private.dp_case_save_core from a session): no redeploy for data.
-- Additive only: new columns are empty for the old rows, the daily Excel load keeps working, nothing existing is removed.
-- Branch answers come from the staff WhatsApp group. Badr's rule (27 Dec): WhatsApp data is for him only. So an event or photo
-- marked private is returned only to the users in private.dp_private_viewers (Badr only; the row is added at apply time, not in git).
-- No customer names, phones or addresses: photos are checked and cropped before they are saved.

alter table public.dp_cases
  add column if not exists in_log boolean not null default false,   -- shown in the case log
  add column if not exists kind text check (kind in ('refund', 'refund_request', 'cancelled', 'deduction', 'claim')),
  add column if not exists order_at timestamptz,                    -- when the customer ordered
  add column if not exists order_value numeric(10,3),
  add column if not exists item text,                               -- what the refund is for
  add column if not exists shift_staff text,                        -- who was on duty at the branch (HR attendance)
  add column if not exists asked_at timestamptz,                    -- question sent to the branch group
  add column if not exists answered_at timestamptz,                 -- branch answered
  add column if not exists filed_at timestamptz,                    -- appeal or claim sent to the platform
  add column if not exists result_at timestamptz,                   -- platform answered the appeal
  add column if not exists waiting_on text check (waiting_on in ('branch', 'platform', 'badr', 'customer')),
  add column if not exists next_step text;

create table if not exists public.dp_case_events (                 -- the dated history of a case
  id bigint generated always as identity primary key,
  case_id bigint not null references public.dp_cases(id) on delete cascade,
  at timestamptz not null, what text not null,
  private boolean not null default false,                           -- from WhatsApp: Badr only
  created_at timestamptz not null default now());
create index if not exists dp_case_events_case on public.dp_case_events (case_id, at);
create unique index if not exists dp_case_events_once on public.dp_case_events (case_id, at, what);

create table if not exists public.dp_case_photos (                 -- small JPEGs, read one at a time through dp_case_photo
  id bigint generated always as identity primary key,
  case_id bigint not null references public.dp_cases(id) on delete cascade,
  what text not null,                                               -- e.g. «صورة العميل للأكل»
  source text,                                                      -- where it came from (Keeta portal, Talabat ticket, branch)
  private boolean not null default false,
  mime text not null default 'image/jpeg' check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  data bytea not null check (octet_length(data) <= 700000),
  sha text generated always as (encode(sha256(data), 'hex')) stored,
  added_at timestamptz not null default now(),
  unique (case_id, sha));

create table if not exists private.dp_private_viewers (user_id uuid primary key);

alter table public.dp_case_events enable row level security;
alter table public.dp_case_photos enable row level security;
revoke all on public.dp_case_events, public.dp_case_photos from anon, authenticated;

create or replace function private.dp_can_private() returns boolean language sql stable security definer set search_path = public as $$
  select private.has_perm('delivery_view') and exists (select 1 from private.dp_private_viewers v where v.user_id = auth.uid())
$$;

-- one case, created or updated by platform + ref (+ branch when known). Only the keys given change; events and photos are added, never removed.
-- p: {platform, ref, branch, at, kind, order_at, order_value, item, reason, charged_to, amount, returned, status, deadline, advice, evidence,
--     appeal_text, shift_staff, asked_at, answered_at, filed_at, result_at, waiting_on, next_step,
--     events: [{at, what, private}], photos: [{what, source, private, mime, b64}]}
create or replace function private.dp_case_save_core(p jsonb) returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_pf text := p->>'platform'; v_ref text := p->>'ref'; e jsonb; f jsonb; v_at timestamptz := (p->>'at')::timestamptz;
begin
  if not exists (select 1 from dp_platforms where key = v_pf) then raise exception 'المنصة مو معروفة: %', v_pf; end if;
  if coalesce(v_ref, '') = '' then raise exception 'رقم الطلب ناقص'; end if;
  select id into v_id from dp_cases where platform = v_pf and ref = v_ref and (p->>'branch' is null or branch = p->>'branch')
    order by in_log desc, at desc limit 1;
  if v_id is null then
    if v_at is null or p->>'branch' is null then raise exception 'حالة جديدة تحتاج الوقت والفرع: %', v_ref; end if;
    insert into dp_cases (platform, ref, at, day, branch, status, in_log)
    values (v_pf, v_ref, v_at, (v_at at time zone 'Asia/Kuwait')::date, p->>'branch', coalesce(p->>'status', 'none'), true) returning id into v_id;
  end if;
  update dp_cases set
    in_log = true,
    at = coalesce(v_at, at), day = coalesce((v_at at time zone 'Asia/Kuwait')::date, day), branch = coalesce(p->>'branch', branch),
    kind = case when p ? 'kind' then p->>'kind' else kind end,
    order_at = case when p ? 'order_at' then (p->>'order_at')::timestamptz else order_at end,
    order_value = case when p ? 'order_value' then (p->>'order_value')::numeric else order_value end,
    item = case when p ? 'item' then p->>'item' else item end,
    reason = case when p ? 'reason' then p->>'reason' else reason end,
    charged_to = case when p ? 'charged_to' then p->>'charged_to' else charged_to end,
    amount = case when p ? 'amount' then coalesce((p->>'amount')::numeric, 0) else amount end,
    returned = case when p ? 'returned' then coalesce((p->>'returned')::numeric, 0) else returned end,
    status = coalesce(p->>'status', status),
    deadline = case when p ? 'deadline' then (p->>'deadline')::timestamptz else deadline end,
    advice = case when p ? 'advice' then p->>'advice' else advice end,
    evidence = case when p ? 'evidence' then p->>'evidence' else evidence end,
    appeal_text = case when p ? 'appeal_text' then p->>'appeal_text' else appeal_text end,
    shift_staff = case when p ? 'shift_staff' then p->>'shift_staff' else shift_staff end,
    asked_at = case when p ? 'asked_at' then (p->>'asked_at')::timestamptz else asked_at end,
    answered_at = case when p ? 'answered_at' then (p->>'answered_at')::timestamptz else answered_at end,
    filed_at = case when p ? 'filed_at' then (p->>'filed_at')::timestamptz else filed_at end,
    result_at = case when p ? 'result_at' then (p->>'result_at')::timestamptz else result_at end,
    waiting_on = case when p ? 'waiting_on' then p->>'waiting_on' else waiting_on end,
    next_step = case when p ? 'next_step' then p->>'next_step' else next_step end,
    updated_at = now()
  where id = v_id;
  for e in select * from jsonb_array_elements(coalesce(p->'events', '[]')) loop
    insert into dp_case_events (case_id, at, what, private) values (v_id, (e->>'at')::timestamptz, e->>'what', coalesce((e->>'private')::boolean, false))
    on conflict (case_id, at, what) do nothing;
  end loop;
  for f in select * from jsonb_array_elements(coalesce(p->'photos', '[]')) loop
    insert into dp_case_photos (case_id, what, source, private, mime, data)
    values (v_id, f->>'what', f->>'source', coalesce((f->>'private')::boolean, false), coalesce(f->>'mime', 'image/jpeg'), decode(f->>'b64', 'base64'))
    on conflict (case_id, sha) do nothing;
  end loop;
  return v_id;
end $$;

create or replace function public.dp_case_save(p jsonb) returns bigint language plpgsql security definer set search_path = public as $$
begin
  if not private.has_perm('delivery_manage') then raise exception 'ما عندك صلاحية' using errcode = '42501'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p->'events', '[]') || coalesce(p->'photos', '[]')) x where coalesce((x->>'private')::boolean, false))
     and not private.dp_can_private() then raise exception 'ما عندك صلاحية' using errcode = '42501'; end if;
  return private.dp_case_save_core(p);
end $$;

create or replace function public.dp_case_photo(p_id bigint) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r record;
begin
  if not private.has_perm('delivery_view') then raise exception 'ما عندك صلاحية' using errcode = '42501'; end if;
  select mime, data, private into r from dp_case_photos where id = p_id;
  if r is null or (r.private and not private.dp_can_private()) then return null; end if;
  return jsonb_build_object('mime', r.mime, 'b64', encode(r.data, 'base64'));
end $$;

-- the dashboard: same as before, plus the case log with its events and photo list (private ones only for the private viewers)
create or replace function public.dp_dashboard(p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_priv boolean := private.dp_can_private();
begin
  if not private.has_perm('delivery_view') then raise exception 'ما عندك صلاحية' using errcode = '42501'; end if;
  if p_to - p_from > 400 then raise exception 'الفترة طويلة'; end if;
  return jsonb_build_object(
    'can_manage', private.has_perm('delivery_manage'),
    'can_private', v_priv,
    'platforms', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'ar', name_ar, 'en', name_en, 'on', connected_at is not null, 'needs', needs) order by sort_order), '[]') from dp_platforms where active),
    'reports', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'platform', platform, 'day', day, 'covers', covers, 'file', file_name, 'path', storage_path, 'url', url, 'counts', counts, 'at', loaded_at) order by day desc, platform), '[]') from dp_reports),
    'rows', (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from (
        select platform, day, branch, kind, cause, count(*) n, count(*) filter (where charged_to = 'us') us from dp_orders where day between p_from and p_to group by 1, 2, 3, 4, 5) q),
    'hours', (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from (
        select platform, branch, day, extract(hour from at at time zone 'Asia/Kuwait')::int h, count(*) n from dp_orders
         where day between p_from and p_to and kind = 'late' and cause in ('kitchen', 'both') group by 1, 2, 3, 4) q),
    'reasons', (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from (
        select o.platform, o.day, o.reason, count(*) n from dp_orders o where day between p_from and p_to and kind = 'cancelled' and charged_to = 'us' group by 1, 2, 3) q),
    'cases', (select coalesce(jsonb_agg(to_jsonb(c) - 'updated_at' - 'from_log'
        || jsonb_build_object(
             'events', (select coalesce(jsonb_agg(jsonb_build_object('at', e.at, 'what', e.what, 'private', e.private) order by e.at), '[]') from dp_case_events e where e.case_id = c.id and (v_priv or not e.private)),
             'photos', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'what', f.what, 'source', f.source, 'private', f.private) order by f.id), '[]') from dp_case_photos f where f.case_id = c.id and (v_priv or not f.private)))
        order by c.at desc), '[]') from dp_cases c
       where c.day between p_from and p_to or c.status = 'review' or c.deadline > now() or c.in_log));
end $$;

-- the daily Excel load no longer overwrites a case that the log keeps (its status there is newer)
create or replace function private.dp_load_core(p jsonb, p_by uuid default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_pf text := p->>'platform'; v_day date := (p->>'day')::date; c record; v_id bigint; v_old boolean; v_log boolean; n_o int; n_c int := 0; v_counts jsonb;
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

  for c in select * from jsonb_to_recordset(coalesce(p->'cases', '[]')) x(ref text, at timestamptz, branch text, reason text, charged_to text, amount numeric, returned numeric,
      status text, deadline timestamptz, advice text, evidence text, appeal_text text, appeal_ready text, attachment text, from_log boolean) order by coalesce(from_log, false)
  loop
    v_id := null;
    select id, from_log, in_log into v_id, v_old, v_log from dp_cases k where k.platform = v_pf and k.ref = c.ref and k.branch = c.branch
       and abs(extract(epoch from k.at - c.at)) <= 3 * 86400 order by abs(extract(epoch from k.at - c.at)) limit 1;
    if v_id is not null and v_log then continue; end if;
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

revoke execute on function private.dp_case_save_core(jsonb), private.dp_can_private() from public, anon, authenticated;
revoke execute on function public.dp_case_save(jsonb), public.dp_case_photo(bigint) from public, anon;
grant execute on function public.dp_case_save(jsonb), public.dp_case_photo(bigint) to authenticated;

-- ROLLBACK:
-- The page code goes back with the previous commit of vps/my/platforms/. Then, in this order:
--   drop function if exists public.dp_case_save(jsonb), public.dp_case_photo(bigint), private.dp_case_save_core(jsonb);
--   (re-create public.dp_dashboard and private.dp_load_core from 20261226_delivery_platforms.sql)
--   drop function if exists private.dp_can_private();
--   drop table if exists public.dp_case_photos, public.dp_case_events, private.dp_private_viewers;
--   alter table public.dp_cases drop column if exists in_log, drop column if exists kind, drop column if exists order_at, drop column if exists order_value,
--     drop column if exists item, drop column if exists shift_staff, drop column if exists asked_at, drop column if exists answered_at,
--     drop column if exists filed_at, drop column if exists result_at, drop column if exists waiting_on, drop column if exists next_step;
-- Dropping the tables loses the log's history and photos: export them first.
