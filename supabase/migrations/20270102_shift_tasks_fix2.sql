-- 2 Jan 2027 fix from the 6:30 AM check: night staff still punched in after the branch's day change
-- (Mahboula and Sabah Al-Salem night shifts run into the morning) got no tasks, because the 10-minute job only
-- looked at the new day. It now also hands out the night shift of the day before while anyone from it is still in.
-- Rollback: re-run st_cron from 20270102_shift_tasks_live.sql.
create or replace function private.st_cron() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare b record; s text; d date; t time;
begin
  for b in select * from shift_task_live where now() >= live_from loop
    begin
      perform private.st_absence_live(b.branch_id);
      d := private.st_day(b.branch_id, now(), 'M');
      if private.st_trylock('live', b.branch_id, d) then
        foreach s in array array['M', 'E'] loop perform private.st_rebalance('live', b.branch_id, d, s); end loop;
        t := (now() at time zone 'Asia/Kuwait')::time;
        if ((extract(epoch from (t - b.night_at))::int + 86400) % 86400) < 7200 then
          perform private.st_night('live', b.branch_id, d);
          perform private.st_rebalance('live', b.branch_id, d, 'E');
        end if;
      end if;
      if exists (select 1 from attendance a where a.branch_id = b.branch_id and a.check_out_at is null
                   and a.check_in_at > now() - interval '20 hours'
                   and private.st_shift(b.branch_id, a.check_in_at) = 'E'
                   and private.st_day(b.branch_id, a.check_in_at, 'E') = d - 1)
         and private.st_trylock('live', b.branch_id, d - 1) then
        perform private.st_rebalance('live', b.branch_id, d - 1, 'E');
      end if;
    exception when others then
      raise warning 'shift_tasks cron %: %', b.branch_id, sqlerrm;
    end;
  end loop;
end $$;
revoke all on function private.st_cron() from public, anon, authenticated;
