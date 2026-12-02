-- Errors the app could not explain to the user are logged here (code + raw message + page),
-- so they get fixed instead of staying hidden. Shown to the owner in Sanad.
create table if not exists public.client_errors (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid default auth.uid(),
  employee_id uuid,
  code text not null,
  raw text,
  path text
);
create index if not exists client_errors_at on public.client_errors (at desc);
alter table public.client_errors enable row level security;
drop policy if exists client_errors_owner_read on public.client_errors;
create policy client_errors_owner_read on public.client_errors for select to authenticated
  using (exists (select 1 from public.employees e where e.user_id = auth.uid() and e.app_role = 'admin'));

create or replace function public.log_client_error(p_code text, p_raw text, p_path text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  -- at most 30 a minute per user, and the same message once a minute
  if (select count(*) from client_errors where user_id = auth.uid() and at > now() - interval '1 minute') >= 30 then return; end if;
  if exists (select 1 from client_errors where user_id = auth.uid() and raw = left(p_raw, 500) and at > now() - interval '1 minute') then return; end if;
  insert into client_errors(code, raw, path, employee_id)
  values (left(coalesce(p_code, ''), 20), left(p_raw, 500), left(p_path, 200),
          (select id from employees where user_id = auth.uid() limit 1));
end $$;
revoke all on function public.log_client_error(text, text, text) from public, anon;
grant execute on function public.log_client_error(text, text, text) to authenticated;
-- No automatic cleanup: deleting rows needs Badr's approval. The per-user limits above keep it small.
