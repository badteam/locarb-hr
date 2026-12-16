-- Decisions log on the partners' council page (locarbkw.com/my/council/), Dec 16 2026 (Badr: «ابدأ بالاثنين»).
-- One row per LoCarb decision: date, subject, decision, who decided, done/open and what is still open.
-- Who sees it: owners only (app_role = admin), same as the rest of the council page.
-- Owners add rows as themselves from the page. Claude / ChatGPT add rows from their own sessions through
-- private.council_decision_add (SQL with the service role), never from a browser.
-- Each owner's own Claude reads it through the LoCarb connector: public.mcp_decisions() (read-only, owners only).
-- Rollback: 20261216_council_decisions_ROLLBACK.sql

create table if not exists public.council_decisions (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  decided_on  date not null default (now() at time zone 'Asia/Kuwait')::date,
  subject     text not null check (length(subject) between 1 and 200),
  decision    text not null check (length(decision) between 1 and 2000),
  decided_by  text not null check (length(decided_by) between 1 and 120),
  status      text not null default 'done' check (status in ('done', 'open')),
  open_note   text check (open_note is null or length(open_note) <= 1000),
  created_emp uuid references public.employees(id),
  created_ai  text check (created_ai in ('claude', 'chatgpt')),
  client_key  text unique check (client_key is null or length(client_key) <= 120),
  constraint council_decisions_one_author check ((created_emp is null) <> (created_ai is null))
);
create index if not exists council_decisions_on_idx on public.council_decisions (decided_on desc, created_at desc);

alter table public.council_decisions enable row level security;
revoke all on public.council_decisions from public, anon, authenticated;
grant select, insert on public.council_decisions to authenticated;
-- owners may correct the text or close an open item; who added it stays as it was
grant update (decided_on, subject, decision, decided_by, status, open_note) on public.council_decisions to authenticated;

drop policy if exists council_dec_read on public.council_decisions;
create policy council_dec_read on public.council_decisions for select to authenticated
  using (private.is_owner());
drop policy if exists council_dec_ins on public.council_decisions;
create policy council_dec_ins on public.council_decisions for insert to authenticated
  with check (private.is_owner() and created_ai is null and created_emp = private.current_employee_id());
drop policy if exists council_dec_upd on public.council_decisions;
create policy council_dec_upd on public.council_decisions for update to authenticated
  using (private.is_owner()) with check (private.is_owner());

create or replace function private.council_dec_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists council_decisions_touch on public.council_decisions;
create trigger council_decisions_touch before update on public.council_decisions
  for each row execute function private.council_dec_touch();

-- Claude / ChatGPT add or correct an entry (same client_key = same entry, so a retry never doubles it).
-- Not reachable from the browser: private schema, no grant to anon/authenticated.
create or replace function private.council_decision_add(
  p_key text, p_on date, p_subject text, p_decision text, p_by text,
  p_status text default 'done', p_open text default null, p_ai text default 'claude')
returns uuid
language sql security definer set search_path = public as $$
  insert into public.council_decisions (client_key, decided_on, subject, decision, decided_by, status, open_note, created_ai)
  values (p_key, coalesce(p_on, (now() at time zone 'Asia/Kuwait')::date), p_subject, p_decision, p_by,
          coalesce(p_status, 'done'), nullif(p_open, ''), coalesce(p_ai, 'claude'))
  on conflict (client_key) do update
    set decided_on = excluded.decided_on, subject = excluded.subject, decision = excluded.decision,
        decided_by = excluded.decided_by, status = excluded.status, open_note = excluded.open_note
  returning id
$$;
revoke all on function private.council_decision_add(text, date, text, text, text, text, text, text) from public, anon, authenticated;

-- Read-only for the LoCarb connector (each owner's own Claude). STABLE + called with GET = read-only transaction.
create or replace function public.mcp_decisions(p_q text default null, p_status text default null,
                                               p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := nullif(trim(coalesce(p_q, '')), '');
begin
  if not private.is_owner() then
    raise exception 'no_access: the decisions log is for owners only' using errcode = '42501';
  end if;
  if p_status is not null and p_status not in ('done', 'open') then
    raise exception 'status must be done or open';
  end if;
  return jsonb_build_object(
    'open_count', (select count(*) from council_decisions where status = 'open'),
    'decisions', coalesce((
      select jsonb_agg(s.x order by s.d_on desc, s.d_at desc)
      from (
        select jsonb_build_object(
          'date', d.decided_on, 'subject', d.subject, 'decision', d.decision, 'decided_by', d.decided_by,
          'status', d.status, 'still_open', d.open_note,
          'added_by', coalesce(case d.created_ai when 'claude' then 'Claude' when 'chatgpt' then 'ChatGPT' end, trim(e.full_name))) x,
               d.decided_on d_on, d.created_at d_at
        from council_decisions d left join employees e on e.id = d.created_emp
        where (q is null or d.subject ilike '%' || q || '%' or d.decision ilike '%' || q || '%' or coalesce(d.open_note, '') ilike '%' || q || '%')
          and (p_status is null or d.status = p_status)
          and (p_from is null or d.decided_on >= p_from)
          and (p_to is null or d.decided_on <= p_to)
        order by d.decided_on desc, d.created_at desc
        limit 200
      ) s), '[]'::jsonb)
  );
end $$;
revoke all on function public.mcp_decisions(text, text, date, date) from public, anon;
grant execute on function public.mcp_decisions(text, text, date, date) to authenticated;
