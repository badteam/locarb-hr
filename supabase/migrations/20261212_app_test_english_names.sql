-- /app-test: testers who read English get English names.
-- app_test_state() returns the same fields as before plus `name_en` on `me` and on each tester (additive, nothing removed).
-- English name = full_name when it is written in Latin letters, otherwise employees.name_en (passport spelling, title-cased).
-- Rollback: re-run the previous definition (same function without the two name_en lines).
create or replace function private.app_test_name_en(p_full text, p_en text)
returns text language sql immutable set search_path = public as $$
  select case
    when coalesce(p_full, '') ~ '[A-Za-z]' and coalesce(p_full, '') !~ '[؀-ۿ]' then btrim(p_full)
    when nullif(btrim(coalesce(p_en, '')), '') is not null then initcap(lower(btrim(p_en)))
    else null end
$$;

create or replace function public.app_test_state()
 returns json
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare r text := private.app_test_role(); me uuid; my_name text; my_en text;
begin
  if r is null then return null; end if;
  select id, coalesce(nullif(btrim(name_ar), ''), full_name), private.app_test_name_en(full_name, name_en)
    into me, my_name, my_en from employees where user_id = auth.uid() and active;
  return json_build_object(
    'role', r,
    'me', json_build_object('employee_id', me, 'name', my_name, 'name_en', my_en),
    'testers', (select coalesce(json_agg(x order by x.sort), '[]'::json) from (
        select t.employee_id, t.sort, coalesce(nullif(btrim(e.name_ar), ''), e.full_name) as name,
               private.app_test_name_en(e.full_name, e.name_en) as name_en, t.ready_at,
               (select count(*) from app_test_runs u where u.employee_id = t.employee_id) as total,
               (select count(*) from app_test_runs u where u.employee_id = t.employee_id and u.status = 'done') as done,
               (select count(*) from app_test_runs u where u.employee_id = t.employee_id and u.status = 'doing') as doing,
               (select coalesce(sum(u.bad_count), 0) from app_test_runs u where u.employee_id = t.employee_id) as bad,
               (select count(*) from app_test_runs u where u.employee_id = t.employee_id and u.stop_fail) as stops,
               (select max(u.updated_at) from app_test_runs u where u.employee_id = t.employee_id and u.status <> 'todo') as last_at
        from app_test_testers t join employees e on e.id = t.employee_id) x),
    'runs', (select coalesce(json_agg(to_json(u) order by u.employee_id, u.sort), '[]'::json)
             from app_test_runs u where r = 'admin' or u.employee_id = me)
  );
end $function$;
