-- Pinned announcement card on the HR home page (punch page) and the /my portal desk, in each employee's language.
-- Same idea as the "آخر تكريم" card (staff_kudos), but for messages from the management.
-- audience 'test' = only the employees in test_ids see it (Badr tries it first); 'all' = everyone logged in.
-- kind 'push' adds a "turn on notifications" button.
create table if not exists public.staff_announcements (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  kind text not null default 'info' check (kind in ('info', 'push')),
  title_tr jsonb not null default '{}',
  body_tr jsonb not null default '{}',
  audience text not null default 'test' check (audience in ('test', 'all')),
  test_ids uuid[] not null default '{}',
  active boolean not null default true,
  ends_at timestamptz,
  created_by uuid references public.employees(id)
);
alter table public.staff_announcements enable row level security;

-- reading: only what is meant for you (owners too: a test row stays hidden from the other owners)
drop policy if exists ann_read on public.staff_announcements;
create policy ann_read on public.staff_announcements for select to authenticated
  using (active and (ends_at is null or ends_at > now()) and private.current_employee_id() is not null
         and (audience = 'all' or private.current_employee_id() = any(test_ids)));
-- writing: owners only (no "for all", so owners don't read other people's test rows through it)
drop policy if exists ann_owner_ins on public.staff_announcements;
create policy ann_owner_ins on public.staff_announcements for insert to authenticated with check (private.is_owner());
drop policy if exists ann_owner_upd on public.staff_announcements;
create policy ann_owner_upd on public.staff_announcements for update to authenticated using (private.is_owner()) with check (private.is_owner());
drop policy if exists ann_owner_del on public.staff_announcements;
create policy ann_owner_del on public.staff_announcements for delete to authenticated using (private.is_owner());
grant select on public.staff_announcements to authenticated;
