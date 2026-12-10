-- مجلس الشركاء (partners council): shared chat + cards between the owners and their AIs.
-- Owners only (private.is_owner()). A private card is visible only to the owner who made it.
-- Claude/ChatGPT messages are written server-side (service role) with author_ai set.
-- Approved by Badr in chat, 10 Dec 2026.

create table if not exists public.council_cards (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  title text not null check (length(title) between 1 and 300),
  note text,
  stage text not null default 'draft' check (stage in ('draft','review','awaiting','done')),
  owner_emp uuid references public.employees(id),          -- who is responsible (null = not set)
  created_emp uuid references public.employees(id),        -- null when an AI made it
  created_ai text check (created_ai in ('claude','chatgpt')),
  is_private boolean not null default false,
  due date,
  link text,                                               -- e.g. https://locarbkw.com/my/purchasing/#<case id>
  source_msg uuid,
  client_key text unique,                                  -- stops double-send
  done_at timestamptz
);

create table if not exists public.council_messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  author_emp uuid references public.employees(id),         -- a partner
  author_ai text check (author_ai in ('claude','chatgpt')), -- or an assistant
  body text not null check (length(body) between 1 and 4000),
  is_decision boolean not null default false,
  card_id uuid references public.council_cards(id) on delete set null,
  client_key text unique,
  check ((author_emp is null) <> (author_ai is null))
);
create index if not exists council_messages_at on public.council_messages(created_at desc);
create index if not exists council_cards_stage on public.council_cards(stage, due);

alter table public.council_cards enable row level security;
alter table public.council_messages enable row level security;

-- messages: owners read all, write only as themselves
drop policy if exists council_msg_read on public.council_messages;
create policy council_msg_read on public.council_messages for select to authenticated using (private.is_owner());
drop policy if exists council_msg_ins on public.council_messages;
create policy council_msg_ins on public.council_messages for insert to authenticated
  with check (private.is_owner() and author_ai is null and author_emp = private.current_employee_id());
drop policy if exists council_msg_upd on public.council_messages;
create policy council_msg_upd on public.council_messages for update to authenticated
  using (private.is_owner()) with check (private.is_owner());

-- cards: shared ones for all owners, private ones only for their maker
drop policy if exists council_card_read on public.council_cards;
create policy council_card_read on public.council_cards for select to authenticated
  using (private.is_owner() and (not is_private or created_emp = private.current_employee_id()));
drop policy if exists council_card_ins on public.council_cards;
create policy council_card_ins on public.council_cards for insert to authenticated
  with check (private.is_owner() and created_ai is null and created_emp = private.current_employee_id());
drop policy if exists council_card_upd on public.council_cards;
create policy council_card_upd on public.council_cards for update to authenticated
  using (private.is_owner() and (not is_private or created_emp = private.current_employee_id()))
  with check (private.is_owner() and (not is_private or created_emp = private.current_employee_id()));
-- no delete policy: nothing is deleted from the page.

create or replace function private.council_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if new.stage = 'done' and old.stage <> 'done' then new.done_at := now(); end if;
  return new;
end $$;
drop trigger if exists council_cards_touch on public.council_cards;
create trigger council_cards_touch before update on public.council_cards for each row execute function private.council_touch();

-- push notification to the other owners for every new message
create or replace function private.council_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare who text;
begin
  select coalesce(case new.author_ai when 'claude' then 'Claude' when 'chatgpt' then 'ChatGPT' end,
                  (select split_part(full_name, ' ', 1) from employees where id = new.author_emp), '؟') into who;
  insert into notifications(employee_id, title, body, link)
  select e.id, 'مجلس الشركاء · ' || who, left(new.body, 140), 'https://locarbkw.com/my/council/'
    from employees e
   where e.app_role = 'admin' and e.active and e.id is distinct from new.author_emp;
  return new;
end $$;
drop trigger if exists council_messages_notify on public.council_messages;
create trigger council_messages_notify after insert on public.council_messages for each row execute function private.council_notify();

-- names of the owners for the page (owners only)
create or replace function public.council_people() returns json language sql stable security definer set search_path = public as $$
  select case when private.is_owner() then (
    select json_build_object('me', private.current_employee_id(),
      'people', coalesce(json_agg(json_build_object('id', e.id, 'name', split_part(e.full_name, ' ', 1)) order by e.created_at), '[]'::json))
      from employees e where e.app_role = 'admin' and e.active) end
$$;
revoke all on function public.council_people() from public, anon;
grant execute on function public.council_people() to authenticated;

-- portal tile (owners only: no permission_catalog row, so non-owners never see it)
insert into portal_apps(key, name, url, icon, sort_order, active)
values ('council', 'مجلس الشركاء', 'https://locarbkw.com/my/council/', 'web', 2, true)
on conflict (key) do update set name = excluded.name, url = excluded.url, active = true;
