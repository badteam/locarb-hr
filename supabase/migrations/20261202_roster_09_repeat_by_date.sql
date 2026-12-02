-- Repeat rule, refined after HR's note: most staff keep the same weekday off forever (copy from 14 days back), but the
-- 12-hour chefs at Ardiya / Jahra get 2 offs a month on fixed DATES (e.g. 1st and 14th) with one reliever rotating
-- between them. An employee whose offs in the last 5 weeks fell on different weekdays repeats by date (same day of the
-- previous month); everyone else by weekday. Relief days are rebuilt from the person who is off: whoever covered them
-- last time covers them again (with that branch and those hours), so the reliever always lands where somebody is off.

create or replace function private.roster_extend(p_from date default null, p_until date default null)
returns int language plpgsql security definer set search_path = public, private as $$
declare
  today date := (now() at time zone 'Asia/Kuwait')::date;
  d date; n int := 0; k int; first_day date;
  last_day date := coalesce(p_until, (now() at time zone 'Asia/Kuwait')::date + 62);
  c record;
begin
  select min(day) + 14 into first_day from roster_days;
  if first_day is null then return 0; end if;
  d := greatest(coalesce(p_from, today), first_day);
  while d <= last_day loop
    -- 1) everyone's own day (a relief day is copied as a normal day in their own branch; step 2 puts the relief back)
    insert into roster_days(employee_id, day, kind, branch_id, start_time, end_time, covers_employee_id, note, updated_by, updated_at)
    select s.employee_id, d, s.kind,
           case when s.kind = 'work' then case when s.covers_employee_id is null then s.branch_id else e.branch_id end end,
           case when s.kind = 'work' then coalesce(case when s.covers_employee_id is null then s.start_time end, own.start_time, s.start_time) end,
           case when s.kind = 'work' then coalesce(case when s.covers_employee_id is null then s.end_time end, own.end_time, s.end_time) end,
           null, 'تكرار تلقائي', null, now()
    from employees e
    cross join lateral (
      select count(distinct extract(dow from o.day)) > 1 as by_date
      from roster_days o where o.employee_id = e.id and o.kind = 'off' and o.day between d - 35 and d - 1
    ) m
    cross join lateral (
      select r.* from roster_days r
      where r.employee_id = e.id and r.kind in ('work', 'off')
        and r.day in (case when m.by_date then (d - interval '1 month')::date end, d - 14, d - 28)
      order by (r.day = (d - interval '1 month')::date and m.by_date) desc, r.day desc
      limit 1
    ) s
    left join lateral (
      select r.start_time, r.end_time from roster_days r
      where r.employee_id = e.id and r.kind = 'work' and r.covers_employee_id is null and r.day < d
      order by r.day desc limit 1
    ) own on true
    where e.active
    on conflict (employee_id, day) do update set
      kind = excluded.kind, branch_id = excluded.branch_id, start_time = excluded.start_time, end_time = excluded.end_time,
      covers_employee_id = null, note = excluded.note, updated_at = now()
    where roster_days.note like 'تكرار تلقائي%'
      and (roster_days.kind, roster_days.branch_id, roster_days.start_time, roster_days.end_time, roster_days.covers_employee_id)
          is distinct from (excluded.kind, excluded.branch_id, excluded.start_time, excluded.end_time, null::uuid);
    get diagnostics k = row_count; n := n + k;

    -- 2) relief: for each person off today, whoever covered their previous off covers them again
    for c in
      select x.employee_id as off_emp, cv.employee_id as coverer, cv.branch_id, cv.start_time, cv.end_time
      from roster_days x
      cross join lateral (
        select p.day from roster_days p
        where p.employee_id = x.employee_id and p.kind = 'off' and p.day < d and p.day >= d - 35
          and exists (select 1 from roster_days q where q.day = p.day and q.covers_employee_id = x.employee_id)
        order by p.day desc limit 1
      ) prev
      join roster_days cv on cv.day = prev.day and cv.covers_employee_id = x.employee_id
      join employees ce on ce.id = cv.employee_id and ce.active
      where x.day = d and x.kind = 'off'
    loop
      update roster_days set branch_id = c.branch_id, start_time = c.start_time, end_time = c.end_time,
             covers_employee_id = c.off_emp, note = 'تكرار تلقائي · تغطية', updated_at = now()
      where employee_id = c.coverer and day = d and kind = 'work' and note like 'تكرار تلقائي%'
        and covers_employee_id is distinct from c.off_emp;
      get diagnostics k = row_count; n := n + k;
    end loop;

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
