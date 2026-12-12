-- Badr-only lock (Badr, 12 Dec 2026): nobody but Badr programs or gives orders to LoCarb systems.
-- NOT APPLIED. Apply only after Badr's yes. Reversible: the "rollback" block at the end restores today's rules.

-- 1) Roles: only Badr (is_keys_admin) may make someone admin or touch an admin's role.
--    Before: any owner (both Abdullahs) could make anyone admin (= owner everywhere) or change Badr's role.
create or replace function private.guard_employee_role()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare basic uuid;
begin
  if auth.uid() is null or private.is_keys_admin() then return new; end if;
  if new.app_role = 'admin' or (tg_op = 'UPDATE' and old.app_role = 'admin' and (new.app_role is distinct from old.app_role or new.role_id is distinct from old.role_id)) then
    raise exception 'only Badr can change admin roles';
  end if;
  if private.has_perm('manage_roles') then return new; end if;
  if tg_op = 'INSERT' then
    select id into basic from roles where name = 'موظف' limit 1;
    new.role_id := basic;
  elsif new.role_id is distinct from old.role_id then
    raise exception 'only the owner can change roles';
  end if;
  return new;
end $function$;

-- 2) Portal apps (buttons, links, who sees them): Badr only.
drop policy if exists "manage portal apps" on public.portal_apps;
create policy "manage portal apps" on public.portal_apps for all
  using (private.is_keys_admin()) with check (private.is_keys_admin());

-- 3) Partners' council: each owner edits only his own messages (no editing Badr's or the AI entries).
drop policy if exists council_msg_upd on public.council_messages;
create policy council_msg_upd on public.council_messages for update
  using (private.is_owner() and author_emp = private.current_employee_id())
  with check (private.is_owner() and author_emp = private.current_employee_id());

-- rollback (run only to undo):
-- create or replace function private.guard_employee_role() ... (same body with private.is_owner() in the first line)
-- drop policy "manage portal apps" on public.portal_apps; create policy "manage portal apps" on public.portal_apps for all using (private.is_owner()) with check (private.is_owner());
-- drop policy council_msg_upd on public.council_messages; create policy council_msg_upd on public.council_messages for update using (private.is_owner()) with check (private.is_owner());
