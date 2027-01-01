-- 2 Jan 2027 fix found by testing live as each role (rolled back):
-- 1) a punch late in a shift (e.g. 01:50 at Jabriya, evening 17:00-02:00) went to the next morning shift, because the shift
--    was picked by the nearest start only. Now a punch goes to the shift it falls in (from 2 hours before its start to its end),
--    and the nearest start only breaks a tie.
-- 2) a supervisor could fill up on kitchen tasks before the supervisor tasks were handed out. Supervisor tasks go first now,
--    and the chef's tasks after the assistants', so a fallback never crowds out a person's own role.
-- Rollback: re-run st_shift from 20270102_shift_tasks_live.sql and st_rebalance from 20270102_shift_task_supervisors.sql.
create or replace function private.st_shift(p_branch uuid, p_at timestamptz) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select s.shift_key from shift_task_shifts s
   cross join lateral (select extract(epoch from (p_at at time zone 'Asia/Kuwait')::time)::int as t,
                              extract(epoch from s.starts)::int as st, extract(epoch from s.ends)::int as en) x
   where s.branch_id = p_branch
   order by (((x.t - x.st + 7200 + 86400) % 86400) < ((x.en - x.st + 7200 + 86400) % 86400)) desc,
            least(abs(x.t - x.st), 86400 - abs(x.t - x.st)), s.shift_key
   limit 1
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
  for r in select k from (select distinct role_key as k from shift_task_runs
            where mode = p_mode and branch_id = p_branch and work_date = p_date and shift_key = p_shift and role_key <> 'n') q
            order by (k = 's') desc, (k = 'f'), k loop
    ppl := array(select person from private.st_present(p_mode, p_branch, p_date, p_shift, r));
    -- no chef in the shift: the assistant chefs take the chef's tasks
    if cardinality(ppl) = 0 and r = 'f' then
      ppl := array(select person from private.st_present(p_mode, p_branch, p_date, p_shift, 'a'));
    end if;
    if cardinality(ppl) = 0 and r in ('a', 'f') then   -- only supervisors in the kitchen: they take it
      ppl := array(select person from private.st_present(p_mode, p_branch, p_date, p_shift, 's'));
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
