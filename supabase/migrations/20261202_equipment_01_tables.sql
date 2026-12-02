-- Equipment register (fridges, chillers, grills, ovens, microwaves…) per branch and station,
-- breakdown reports from staff, and alerts to owners / HR / maintenance / branch manager.
-- Additive only: new tables, new permissions, one new (empty) role, one private bucket.
-- Badr approved 2026-12-02. Page is owners-only until he reviews it (no role has the staff permissions yet).

create table if not exists public.equipment (
  id uuid primary key default gen_random_uuid(),
  code text unique,                                   -- our sticker number, e.g. JAB-FR-03 (set by trigger)
  branch_id uuid not null references public.branches(id),
  kind text not null check (kind in ('fridge','freezer','chiller','grill','charcoal','oven','micro','other')),
  name text,                                          -- optional label ("ثلاجة الصوصات")
  station text,                                       -- grill / cold / hot / prep / barista / cashier / storage / other
  location_note text,                                 -- where exactly in the branch
  brand text, model text, serial_no text,
  purchase_date date, purchase_cost numeric(12,3),
  warranty_until date,
  tech_name text, tech_phone text,                    -- who fixes it (WhatsApp goes here)
  min_temp numeric, max_temp numeric,                 -- allowed range for cold equipment
  status text not null default 'ok' check (status in ('ok','issue','broken','repair','retired')),
  photo_path text, plate_path text,                   -- photo of the unit and of its serial plate (bucket "equipment")
  notes text,
  active boolean not null default true,
  created_by uuid references public.employees(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists equipment_branch_idx on public.equipment(branch_id) where active;

create table if not exists public.equipment_reports (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipment(id),
  branch_id uuid not null references public.branches(id),
  kind text not null check (kind in ('broken','issue','missing')),
  description text,                                   -- as the employee wrote it (any language)
  description_ar text,                                -- Arabic version (AI), for management
  photo_paths text[] not null default '{}',
  urgent boolean not null default false,              -- cold equipment broken = food at risk
  status text not null default 'open' check (status in ('open','repair','fixed','closed')),
  reported_by uuid references public.employees(id),
  reported_at timestamptz not null default now(),
  food_moved_at timestamptz, food_moved_by uuid references public.employees(id),
  fixed_at timestamptz, fix_cost numeric(12,3), fix_vendor text, fix_notes text,
  closed_by uuid references public.employees(id),
  wa_status text, wa_error text,                      -- WhatsApp to the technician
  updated_at timestamptz not null default now()
);
create index if not exists equipment_reports_open_idx on public.equipment_reports(status, reported_at desc);
create index if not exists equipment_reports_eq_idx on public.equipment_reports(equipment_id, reported_at desc);

create table if not exists public.equipment_events (
  id bigint generated always as identity primary key,
  equipment_id uuid not null references public.equipment(id),
  report_id uuid references public.equipment_reports(id),
  kind text not null,                                 -- created / edited / reported / repair / fixed / closed / food_moved / status
  note text,
  by_employee uuid references public.employees(id),
  at timestamptz not null default now()
);
create index if not exists equipment_events_eq_idx on public.equipment_events(equipment_id, at desc);

-- sticker code: <branch 3 letters>-<kind 2 letters>-<nn>
create or replace function private.equipment_code() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare pre text; k text; n int;
begin
  if new.code is null or btrim(new.code) = '' then
    select upper(left(regexp_replace(coalesce(nullif(name_en,''), 'BR'), '[^A-Za-z]', '', 'g') || 'XXX', 3)) into pre from branches where id = new.branch_id;
    k := case new.kind when 'fridge' then 'FR' when 'freezer' then 'FZ' when 'chiller' then 'CH' when 'grill' then 'GR'
                       when 'charcoal' then 'CG' when 'oven' then 'OV' when 'micro' then 'MW' else 'OT' end;
    select count(*) + 1 into n from equipment where branch_id = new.branch_id and kind = new.kind;
    loop
      new.code := pre || '-' || k || '-' || lpad(n::text, 2, '0');
      exit when not exists (select 1 from equipment where code = new.code);
      n := n + 1;
    end loop;
  end if;
  new.code := upper(btrim(new.code));
  if tg_op = 'INSERT' and new.min_temp is null and new.max_temp is null then
    if new.kind in ('fridge','chiller') then new.min_temp := 0; new.max_temp := 5;
    elsif new.kind = 'freezer' then new.max_temp := -18; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists equipment_code on public.equipment;
create trigger equipment_code before insert or update on public.equipment for each row execute function private.equipment_code();

-- permissions
insert into public.permission_catalog(key, label, sort_order, app) values
  ('manage_equipment', 'سجل المعدات: إضافة وتعديل المعدات ومتابعة البلاغات والصيانة', 21, 'hr'),
  ('equipment_alerts', 'استلام تنبيهات أعطال المعدات', 22, 'hr'),
  ('equipment_report', 'التبليغ عن عطل في معدات الفرع (للموظفين)', 23, 'hr')
on conflict (key) do nothing;

-- maintenance worker role (empty until someone is hired)
insert into public.roles(name, description, permissions, branch_scope, is_system)
select 'عامل صيانة', 'يستلم بلاغات الأعطال ويحدّث حالة الإصلاح', array['manage_equipment','equipment_alerts','equipment_report'], 'all', false
where not exists (select 1 from public.roles where name = 'عامل صيانة');

-- who may see a branch's equipment
create or replace function private.equipment_can_see(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select private.perm_on_branch('manage_equipment', b) or private.perm_on_branch('equipment_alerts', b)
      or exists (select 1 from employees e where e.user_id = auth.uid() and e.active and e.branch_id = b
                 and (e.is_branch_manager or private.has_perm('equipment_report')))
$$;

alter table public.equipment enable row level security;
alter table public.equipment_reports enable row level security;
alter table public.equipment_events enable row level security;

drop policy if exists equipment_read on public.equipment;
create policy equipment_read on public.equipment for select to authenticated using (private.equipment_can_see(branch_id));
drop policy if exists equipment_insert on public.equipment;
create policy equipment_insert on public.equipment for insert to authenticated with check (private.perm_on_branch('manage_equipment', branch_id));
drop policy if exists equipment_update on public.equipment;
create policy equipment_update on public.equipment for update to authenticated using (private.perm_on_branch('manage_equipment', branch_id)) with check (private.perm_on_branch('manage_equipment', branch_id));

drop policy if exists equipment_reports_read on public.equipment_reports;
create policy equipment_reports_read on public.equipment_reports for select to authenticated using (private.equipment_can_see(branch_id));
drop policy if exists equipment_events_read on public.equipment_events;
create policy equipment_events_read on public.equipment_events for select to authenticated
  using (exists (select 1 from equipment q where q.id = equipment_id and private.equipment_can_see(q.branch_id)));
-- reports and events are written only through the functions below

create or replace function private.equipment_folder_ok(f text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when f ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then private.equipment_can_see(f::uuid) else false end
$$;

-- photos: private bucket, path <branch_id>/<...>
insert into storage.buckets(id, name, public) values ('equipment', 'equipment', false) on conflict (id) do nothing;
drop policy if exists "equipment read" on storage.objects;
create policy "equipment read" on storage.objects for select to authenticated
  using (bucket_id = 'equipment' and private.equipment_folder_ok((storage.foldername(name))[1]));
drop policy if exists "equipment upload" on storage.objects;
create policy "equipment upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'equipment' and (private.equipment_folder_ok((storage.foldername(name))[1]) or private.has_perm('equipment_report')));
