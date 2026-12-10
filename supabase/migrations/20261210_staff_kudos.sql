-- Staff honours ("آخر تكريم" card on the HR home page). Every logged-in employee can read;
-- only owners write. The featured photo is readable by everyone through this table only.
create table if not exists public.staff_kudos (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  employee_id uuid not null references public.employees(id),
  name text not null,
  name_tr jsonb not null default '{}',
  reason_tr jsonb not null default '{}',
  amount_kd numeric(8,3),
  stars int,
  image_path text,
  created_by uuid references public.employees(id)
);
alter table public.staff_kudos enable row level security;
drop policy if exists kudos_read on public.staff_kudos;
create policy kudos_read on public.staff_kudos for select to authenticated using (private.current_employee_id() is not null);
drop policy if exists kudos_owner_write on public.staff_kudos;
create policy kudos_owner_write on public.staff_kudos for all to authenticated using (private.is_owner()) with check (private.is_owner());

drop policy if exists "pics read kudos" on storage.objects;
create policy "pics read kudos" on storage.objects for select to authenticated
  using (bucket_id = 'profile-pics' and private.current_employee_id() is not null
         and exists (select 1 from public.staff_kudos k where k.image_path = storage.objects.name));
