-- ROLLBACK for 20270102_shift_task_supervisors.
-- One step (supervisor tasks go back to Rohit only): delete from public.shift_task_supervisors;
-- Full undo: put back the three functions as they were in 20270102_shift_tasks_live.sql, then drop the table.
create or replace function private.st_role(p_emp uuid, p_branch uuid, p_shift text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case when exists (select 1 from shift_task_live l where l.branch_id = p_branch
                             and p_emp = case p_shift when 'M' then l.supervisor_m else l.supervisor_e end) then 's'
    else (select case trim(e.job_title) when 'كاشير' then 'c' when 'مساعد شيف' then 'a' when 'شيف' then 'f' end
            from employees e where e.id = p_emp) end
$$;

create or replace function private.st_ensure(p_mode text, p_branch uuid, p_date date, p_shift text)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into shift_task_runs (mode, branch_id, work_date, shift_key, template_id, role_key, sort)
  select p_mode, t.branch_id, p_date, t.shift_key, t.id, t.role_key, t.sort
    from shift_task_templates t
   where t.branch_id = p_branch and t.shift_key = p_shift and t.role_key <> 'n' and t.active
     and (p_mode = 'test'
          or (p_mode = 'live' and private.st_on(p_branch)
              and (t.role_key <> 's' or exists (select 1 from shift_task_live l where l.branch_id = p_branch
                     and (case p_shift when 'M' then l.supervisor_m else l.supervisor_e end) is not null))))
  on conflict (mode, branch_id, work_date, shift_key, template_id) do nothing
$$;

create or replace function private.st_rebalance(p_mode text, p_branch uuid, p_date date, p_shift text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  cap constant int := 5;
  r text; ppl text[]; rid uuid; w0 text; w1 text; l0 int; l1 int; g int;
begin
  if p_mode is null or p_mode not in ('test', 'live') then raise exception 'shift_tasks: unknown mode'; end if;
  if p_mode = 'live' and not private.st_on(p_branch) then return; end if;
  perform private.st_ensure(p_mode, p_branch, p_date, p_shift);
  -- night clean items: whoever left hands them to the assistant chef or cashier present with the fewest
  ppl := array(select person from private.st_present(p_mode, p_branch, p_date, p_shift, 'a'))
      || array(select person from private.st_present(p_mode, p_branch, p_date, p_shift, 'c'));
  update shift_task_runs set person = null
   where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift and role_key = 'n'
     and done_at is null and person is not null and not (person = any(ppl));
  if cardinality(ppl) > 0 then
    for rid in select id from shift_task_runs where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift
                  and role_key = 'n' and person is null and done_at is null order by sort, id loop
      select u.p into w0 from unnest(ppl) with ordinality u(p, o)
       order by (select count(*) from shift_task_runs x where x.mode = p_mode and x.branch_id = p_branch and x.work_date = p_date
                   and x.shift_key = p_shift and x.role_key = 'n' and x.person = u.p), u.o limit 1;
      update shift_task_runs set person = w0 where id = rid;
    end loop;
  end if;
  for r in select distinct role_key from shift_task_runs
            where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift and role_key <> 'n'
            order by 1 loop
    ppl := array(select person from private.st_present(p_mode, p_branch, p_date, p_shift, r));
    -- no chef in the shift: the assistant chefs take the chef's tasks
    if cardinality(ppl) = 0 and r = 'f' then
      ppl := array(select person from private.st_present(p_mode, p_branch, p_date, p_shift, 'a'));
    end if;
    update shift_task_runs set person = null
     where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift and role_key = r
       and done_at is null and person is not null and not (person = any(ppl));
    continue when cardinality(ppl) = 0;
    -- the load counts every task of the person in the shift (not the night clean), so a fallback never passes 5
    for rid in select id from shift_task_runs
                where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift and role_key = r
                  and person is null and done_at is null and not closed order by sort, id loop
      select p, l into w0, l0 from (
        select u.p, u.o, (select count(*) from shift_task_runs x where x.mode = p_mode and x.branch_id = p_branch and x.work_date = p_date
                            and x.shift_key = p_shift and x.role_key <> 'n' and x.person = u.p)::int as l
          from unnest(ppl) with ordinality u(p, o)) q order by l, o limit 1;
      exit when l0 >= cap;
      update shift_task_runs set person = w0 where id = rid and person is null;
    end loop;
    for g in 1..40 loop
      select p, l into w0, l0 from (
        select u.p, u.o, (select count(*) from shift_task_runs x where x.mode = p_mode and x.branch_id = p_branch and x.work_date = p_date
                            and x.shift_key = p_shift and x.role_key <> 'n' and x.person = u.p)::int as l
          from unnest(ppl) with ordinality u(p, o)) q order by l, o limit 1;
      select p, l into w1, l1 from (
        select u.p, u.o, (select count(*) from shift_task_runs x where x.mode = p_mode and x.branch_id = p_branch and x.work_date = p_date
                            and x.shift_key = p_shift and x.role_key <> 'n' and x.person = u.p)::int as l
          from unnest(ppl) with ordinality u(p, o)) q order by l desc, o limit 1;
      exit when l1 - l0 <= 1 or l0 >= cap;
      select id into rid from shift_task_runs
       where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift and role_key = r
         and person = w1 and done_at is null order by sort desc, id desc limit 1;
      exit when rid is null;
      update shift_task_runs set person = w0 where id = rid;
    end loop;
  end loop;
end $$;

drop table if exists public.shift_task_supervisors;
