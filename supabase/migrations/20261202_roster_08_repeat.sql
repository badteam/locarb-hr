-- Roster repeats on its own (owner's rule): the last schedule HR gave stays in force until they send a change.
-- Every night each employee's roster is extended ~2 months ahead by copying the same weekday 14 days earlier
-- (14 days keeps both weekly offs and every-other-week offs, e.g. a reliever who alternates two branches).
-- Rows written by hand or from a file are never touched; only rows this job wrote itself ("تكرار تلقائي") are
-- rewritten, so a mid-month change automatically flows into the following weeks.
-- A new month is published automatically when the month before it is published (no notification: nothing changed).

create or replace function private.roster_extend(p_from date default null, p_until date default null)
returns int language plpgsql security definer set search_path = public, private as $$
declare
  today date := (now() at time zone 'Asia/Kuwait')::date;
  d date; n int := 0; k int;
  first_day date;
  last_day date := coalesce(p_until, (now() at time zone 'Asia/Kuwait')::date + 62);
begin
  select min(day) + 14 into first_day from roster_days;
  if first_day is null then return 0; end if;
  d := greatest(coalesce(p_from, today), first_day);
  while d <= last_day loop
    insert into roster_days(employee_id, day, kind, branch_id, start_time, end_time, covers_employee_id, note, updated_by, updated_at)
    select s.employee_id, d, s.kind, s.branch_id, s.start_time, s.end_time,
           case when c.active then s.covers_employee_id end,
           case when s.covers_employee_id is not null and c.active then 'تكرار تلقائي · تغطية' else 'تكرار تلقائي' end,
           null, now()
    from (
      -- same weekday two weeks back; if that day was leave/sick, four weeks back
      select distinct on (r.employee_id) r.*
      from roster_days r
      where r.day in (d - 14, d - 28) and r.kind in ('work', 'off')
      order by r.employee_id, r.day desc
    ) s
    join employees e on e.id = s.employee_id and e.active
    left join employees c on c.id = s.covers_employee_id
    on conflict (employee_id, day) do update set
      kind = excluded.kind, branch_id = excluded.branch_id, start_time = excluded.start_time, end_time = excluded.end_time,
      covers_employee_id = excluded.covers_employee_id, note = excluded.note, updated_at = now()
    where roster_days.note like 'تكرار تلقائي%'
      and (roster_days.kind, roster_days.branch_id, roster_days.start_time, roster_days.end_time, roster_days.covers_employee_id)
          is distinct from (excluded.kind, excluded.branch_id, excluded.start_time, excluded.end_time, excluded.covers_employee_id);
    get diagnostics k = row_count; n := n + k;

    if extract(day from d) = 1 then
      insert into roster_months(month, published_at)
      select d, case when exists (select 1 from roster_months p where p.month = (d - interval '1 month')::date and p.published_at is not null) then now() end
      on conflict (month) do update set published_at = coalesce(roster_months.published_at, excluded.published_at);
    end if;
    d := d + 1;
  end loop;
  return n;
end $$;
revoke all on function private.roster_extend(date, date) from public, anon, authenticated;

-- publishing a month also switches on the months already generated after it
create or replace function private.roster_publish_following() returns trigger language plpgsql security definer set search_path = public, private as $$
begin
  if new.published_at is not null and old.published_at is null then
    update roster_months set published_at = now()
    where month > new.month and published_at is null
      and month <= (select max(date_trunc('month', day))::date from roster_days);
  end if;
  return new;
end $$;
drop trigger if exists roster_months_follow on public.roster_months;
create trigger roster_months_follow after update of published_at on public.roster_months
for each row execute function private.roster_publish_following();

select cron.unschedule('roster-extend') where exists (select 1 from cron.job where jobname = 'roster-extend');
select cron.schedule('roster-extend', '10 0 * * *', 'select private.roster_extend()');
