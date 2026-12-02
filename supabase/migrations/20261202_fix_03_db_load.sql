-- Database load: 105 "statement timeout" errors a day (vacuum price quote, bezat wallet, unread counter…).
-- The two biggest costs found in pg_stat_statements:
--  1. The unread-notifications badge: 262k calls since Oct, 322 ms average. Tested today with real users it takes
--     3-6 ms (indexes added since), so the screen keeps its query. my_unread_count() below gives the same numbers
--     (checked for 6 users) and stays available if the table grows; it is not used yet.
--  2. vacuum_menu (public ordering site): 54k calls, 661 ms each. Any change to items/recipes marks the cache stale,
--     and until the minute job rebuilds it every visitor builds the menu live.
--     -> serve the cached menu for up to 3 minutes after a change (the job rebuilds it within a minute).
--        Prices charged are not affected: vacuum_quote always prices live.

create index if not exists notifications_unread_hr on public.notifications (id) where read_at is null and for_hr;

create or replace function public.my_unread_count(p_prefix text default null)
returns integer language sql stable security definer set search_path = public as $$
  with me as (
    select private.current_employee_id() as eid,
           coalesce(private.has_perm('manage_documents'), false) as hr,
           coalesce(private.is_owner(), false) as own,
           coalesce(private.my_perms()::text[], '{}') as perms
  ), ids as (
    select n.id from notifications n, me where n.read_at is null and n.employee_id = me.eid
    union
    select n.id from notifications n, me where n.read_at is null and n.for_hr and me.hr
    union
    select n.id from notifications n, me where n.read_at is null and n.audience_perm is not null and (me.own or n.audience_perm = any (me.perms))
  )
  select count(*)::int from ids join notifications n using (id)
  where p_prefix is null or n.link like p_prefix || '%'
$$;
revoke all on function public.my_unread_count(text) from public, anon;
grant execute on function public.my_unread_count(text) to authenticated;

create or replace function public.vacuum_menu()
returns json language sql stable security definer set search_path to 'public' as $function$
  select coalesce(
    (select c.data from private.vacuum_menu_cache c
      where c.id = 1 and c.data is not null
        and (c.built_at > c.changed_at or c.changed_at > now() - interval '3 minutes')),
    private.vacuum_menu_live())
$function$;
