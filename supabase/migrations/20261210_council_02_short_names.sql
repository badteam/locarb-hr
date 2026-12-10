-- Short display names for the council: "عبد الله الجويسري" -> "الجويسري", "بدر" -> "بدر".
create or replace function private.council_short(n text) returns text language sql immutable as $$
  select case when trim(n) ~ '^عبد' and trim(n) ~ ' ' then regexp_replace(trim(n), '^.* ', '') else split_part(trim(n), ' ', 1) end
$$;
create or replace function private.council_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare who text;
begin
  select coalesce(case new.author_ai when 'claude' then 'Claude' when 'chatgpt' then 'ChatGPT' end,
                  (select private.council_short(full_name) from employees where id = new.author_emp), '؟') into who;
  insert into notifications(employee_id, title, body, link)
  select e.id, 'مجلس الشركاء · ' || who, left(new.body, 140), 'https://locarbkw.com/my/council/'
    from employees e
   where e.app_role = 'admin' and e.active and e.id is distinct from new.author_emp;
  return new;
end $$;
create or replace function public.council_people() returns json language sql stable security definer set search_path = public as $$
  select case when private.is_owner() then (
    select json_build_object('me', private.current_employee_id(),
      'people', coalesce(json_agg(json_build_object('id', e.id, 'name', private.council_short(e.full_name)) order by e.created_at), '[]'::json))
      from employees e where e.app_role = 'admin' and e.active) end
$$;
