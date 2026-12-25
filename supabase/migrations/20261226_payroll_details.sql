-- 24 Dec 2026 — payroll boxes asked by Abdullah Al-Failakawi, trial approved by Badr («ابدأ على نسخة تجربة»), live on 26 Dec 2026 («نزلها»).
--   work-permit salary (its own box, for comparison; never replaces basic_salary) · cash or K-Net · advances with a monthly deduction ·
--   a month sheet with absences, lateness, forgotten punches, warnings and rewards beside each name · saved months keep the numbers they were approved with.
-- Everything new is readable and writable only with manage_payroll (owners included), by database rules.
-- What an employee is paid still comes from private.compute_payslip, unchanged: an advance reaches it as an ordinary deduction for the month.

create table public.employee_pay_info (
  employee_id uuid primary key references public.employees(id) on delete cascade,
  pay_method text check (pay_method in ('cash', 'knet')),
  permit_salary numeric(10,3) check (permit_salary >= 0),
  permit_no text, permit_issue date, permit_expiry date, permit_path text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.employees(id) default private.current_employee_id()
);
create table public.employee_advances (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  amount numeric(10,3) not null check (amount > 0),
  monthly numeric(10,3) not null check (monthly > 0),
  given_at date not null,
  start_period date not null check (start_period = date_trunc('month', start_period::timestamp)::date),
  skip_periods date[] not null default '{}',
  note text,
  cancelled_at timestamptz,
  created_by uuid references public.employees(id) default private.current_employee_id(),
  created_at timestamptz not null default now()
);
create index employee_advances_employee on public.employee_advances(employee_id);
-- paid back by hand (cash, or on leaving), outside the payslip
create table public.employee_advance_repayments (
  id uuid primary key default gen_random_uuid(),
  advance_id uuid not null references public.employee_advances(id),
  amount numeric(10,3) not null check (amount > 0),
  paid_at date not null, note text,
  created_by uuid references public.employees(id) default private.current_employee_id(),
  created_at timestamptz not null default now()
);
create index employee_advance_repayments_advance on public.employee_advance_repayments(advance_id);
-- the month as it was on the day of approval
create table public.payslip_snapshots (
  payslip_id uuid primary key references public.payslips(id) on delete cascade,
  data jsonb not null, created_at timestamptz not null default now()
);
-- a good mark an owner writes down for the month's count. It is not money (a raise is its own step) and staff never see it:
-- staff_kudos is the public honour on everyone's home page, so it is not used for this.
create table public.employee_rewards (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  given_on date not null,
  note text not null check (btrim(note) <> ''),
  created_by uuid references public.employees(id) default private.current_employee_id(),
  created_at timestamptz not null default now(),
  cancelled_at timestamptz, cancelled_by uuid references public.employees(id)
);
create unique index employee_rewards_once on public.employee_rewards(employee_id, given_on, note) where cancelled_at is null;   -- a double press
alter table public.salary_adjustments add column advance_id uuid references public.employee_advances(id),
  add column advance_fixed boolean not null default false;       -- true: someone typed this month's amount, so recalculating leaves it alone
create unique index salary_adjustments_advance_month on public.salary_adjustments(advance_id, period) where advance_id is not null;
-- Labour Law 6/2010 article 59: no more than 10% of the wage a month towards debts owed to the employer, and no interest. To be confirmed by the lawyer.
alter table public.payroll_settings add column advance_max_pct numeric(5,2) not null default 10 check (advance_max_pct between 0 and 100);

do $$ declare t text; begin
  foreach t in array array['employee_pay_info', 'employee_advances', 'employee_advance_repayments', 'payslip_snapshots', 'employee_rewards'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy "payroll only" on public.%I for all to authenticated using (private.has_perm(''manage_payroll'')) with check (private.has_perm(''manage_payroll''))', t);
  end loop;
end $$;
grant insert, update on public.employee_pay_info to authenticated;   -- advances, repayments and rewards change only through the functions below

-- work permits hold a salary: their own private bucket
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('payroll-docs', 'payroll-docs', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']) on conflict (id) do nothing;
create policy "payroll docs read" on storage.objects for select to authenticated using (bucket_id = 'payroll-docs' and private.has_perm('manage_payroll'));
create policy "payroll docs upload" on storage.objects for insert to authenticated with check (bucket_id = 'payroll-docs' and private.has_perm('manage_payroll'));

-- smart upload keeps a first copy in "attachments", which HR and supplier staff can read. Once the reader sees a work permit, that copy is closed to them.
create table private.payroll_attachments (path text primary key, created_at timestamptz not null default now());
create function public.lock_payroll_attachment(p_path text) returns void language sql security definer set search_path = public as $$
  insert into private.payroll_attachments(path) values (p_path) on conflict do nothing $$;
revoke execute on function public.lock_payroll_attachment(text) from public, anon, authenticated;
grant execute on function public.lock_payroll_attachment(text) to service_role;

create or replace function private.can_read_attachment(p_name text) returns boolean
 language plpgsql stable security definer set search_path to 'public' as $function$
declare me uuid := private.current_employee_id();
begin
  if me is null then return false; end if;
  if split_part(p_name, '/', 2) = me::text then return true; end if;
  if exists (select 1 from private.payroll_attachments where path = p_name) then return private.has_perm('manage_payroll'); end if;
  if private.is_hr() then return true; end if;
  if exists (select 1 from leave_requests where attachment_path = p_name)
     or exists (select 1 from punch_corrections where attachment_path = p_name) then
    return exists (select 1 from leave_requests lr join employees e on e.id = lr.employee_id
                   where lr.attachment_path = p_name and private.perm_on_branch('approve_leaves', e.branch_id))
        or exists (select 1 from punch_corrections pc join employees e on e.id = pc.employee_id
                   where pc.attachment_path = p_name and private.perm_on_branch('manage_attendance', e.branch_id));
  end if;
  return private.has_perm('manage_documents') or private.has_perm('manage_branch_docs') or private.has_perm('manage_suppliers');
end $function$;

-- ---------- advances
-- everything taken back so far, one month left out when it is being recalculated
create function private.advance_taken(p_advance uuid, p_except date default null) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select sum(amount) from salary_adjustments where advance_id = p_advance and period is distinct from p_except), 0)
       + coalesce((select sum(amount) from employee_advance_repayments where advance_id = p_advance), 0) $$;
-- what the employee still owes: a month counts only once its payslip is approved
create function private.advance_left(p_advance uuid) returns numeric language sql stable security definer set search_path = public as $$
  select case when a.cancelled_at is not null then 0 else a.amount
       - coalesce((select sum(s.amount) from salary_adjustments s join payslips p on p.employee_id = s.employee_id and p.period = s.period and p.status = 'approved' where s.advance_id = a.id), 0)
       - coalesce((select sum(r.amount) from employee_advance_repayments r where r.advance_id = a.id), 0) end
    from employee_advances a where a.id = p_advance $$;

-- nothing may take back more than was lent, whichever screen writes it
create function private.guard_advance_row() returns trigger language plpgsql security definer set search_path = public as $$
declare a employee_advances;
begin
  select * into a from employee_advances where id = new.advance_id for update;
  if tg_table_name = 'salary_adjustments' then
    if new.kind <> 'deduction' or new.employee_id <> a.employee_id then raise exception 'advance row is wrong'; end if;
    if private.advance_taken(a.id, new.period) + new.amount > a.amount + 0.0005 then raise exception 'more than the advance'; end if;
  elsif private.advance_taken(a.id) + new.amount > a.amount + 0.0005 then raise exception 'more than the advance';
  end if;
  return new;
end $$;
create trigger t_guard_advance before insert or update of amount, advance_id, period, kind, employee_id on public.salary_adjustments for each row when (new.advance_id is not null) execute function private.guard_advance_row();
create trigger t_guard_repayment before insert on public.employee_advance_repayments for each row execute function private.guard_advance_row();

-- this month's instalments of one employee. Runs after compute_payslip has made the draft.
-- The smallest of: the agreed amount, what is left, the legal share of the wage (basic + fixed allowances), and what the month's net can carry.
create function private.apply_advances(p_emp uuid, p_month date) returns void language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('month', p_month)::date; s payslips; a record; cur salary_adjustments; v_cap numeric; v_used numeric := 0; v_net numeric; v numeric;
begin
  select * into s from payslips where employee_id = p_emp and period = m;
  if s.id is null or s.status = 'approved' then return; end if;
  if not exists (select 1 from employees where id = p_emp and active) then return; end if;   -- compute_payslip does not touch a leaver's draft either
  select round((s.basic_salary + s.allowances_total) * advance_max_pct / 100, 3) into v_cap from payroll_settings where id = 1;
  -- the net without any advance
  select s.net_salary + coalesce(sum(amount), 0) into v_net from salary_adjustments where employee_id = p_emp and period = m and advance_id is not null;
  -- amounts typed by hand take their share first
  select coalesce(sum(amount), 0) into v_used from salary_adjustments where employee_id = p_emp and period = m and advance_id is not null and advance_fixed;
  for a in select * from employee_advances where employee_id = p_emp order by given_at, created_at, id loop
    select * into cur from salary_adjustments where advance_id = a.id and period = m;
    if cur.id is not null and cur.advance_fixed then continue; end if;
    v := case when a.cancelled_at is not null or a.start_period > m or m = any(a.skip_periods) then 0
              else least(a.monthly, a.amount - private.advance_taken(a.id, m), v_cap - v_used, v_net - v_used) end;
    v := greatest(round(v, 3), 0);
    if v = 0 then delete from salary_adjustments where id = cur.id;
    elsif cur.id is null then insert into salary_adjustments(employee_id, period, kind, amount, reason, advance_id, created_by)
      values (p_emp, m, 'deduction', v, 'قسط سلفة', a.id, private.current_employee_id());
    elsif cur.amount <> v then update salary_adjustments set amount = v where id = cur.id;
    end if;
    v_used := v_used + v;
  end loop;
end $$;

create function public.advance_save(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := (p ->> 'id')::uuid; v_emp uuid; v_start date := date_trunc('month', (p ->> 'start_period')::date)::date; a employee_advances; v_amount numeric := round((p ->> 'amount')::numeric, 3);
begin
  if not private.has_perm('manage_payroll') then raise exception 'not allowed'; end if;
  if coalesce(v_amount, 0) <= 0 or coalesce((p ->> 'monthly')::numeric, 0) <= 0 then raise exception 'advance needs an amount'; end if;
  if v_start is null then raise exception 'advance needs a month'; end if;
  if v_id is null then
    if (p ->> 'given_at')::date > (now() at time zone 'Asia/Kuwait')::date then raise exception 'future date'; end if;
    insert into employee_advances(employee_id, amount, monthly, given_at, start_period, note)
    values ((p ->> 'employee_id')::uuid, v_amount, round((p ->> 'monthly')::numeric, 3), (p ->> 'given_at')::date, v_start, nullif(btrim(p ->> 'note'), '')) returning id, employee_id into v_id, v_emp;
  else
    select * into a from employee_advances where id = v_id for update;
    if a.id is null or a.cancelled_at is not null then raise exception 'already undone'; end if;
    if v_amount < private.advance_taken(v_id) then raise exception 'less than already taken'; end if;
    update employee_advances set amount = v_amount, monthly = round((p ->> 'monthly')::numeric, 3), start_period = v_start, note = nullif(btrim(p ->> 'note'), '') where id = v_id;
    v_emp := a.employee_id;
  end if;
  perform private.apply_advances(v_emp, x.period) from (select period from payslips where employee_id = v_emp and status = 'draft') x;
  return v_id;
end $$;

-- one month without the instalment (or with it again), or with an amount typed by hand
create function public.advance_month(p_advance uuid, p_month date, p_amount numeric) returns void language plpgsql security definer set search_path = public as $$
declare a employee_advances; m date := date_trunc('month', p_month)::date;
begin
  if not private.has_perm('manage_payroll') then raise exception 'not allowed'; end if;
  select * into a from employee_advances where id = p_advance for update;
  if a.id is null or a.cancelled_at is not null then raise exception 'already undone'; end if;
  if not exists (select 1 from payslips where employee_id = a.employee_id and period = m) then raise exception 'payslip not ready'; end if;
  if p_amount is null then                                             -- back to automatic
    update employee_advances set skip_periods = array_remove(skip_periods, m) where id = a.id;
    update salary_adjustments set advance_fixed = false where advance_id = a.id and period = m;
  elsif p_amount = 0 then                                              -- not this month
    update employee_advances set skip_periods = array_append(array_remove(skip_periods, m), m) where id = a.id;
    delete from salary_adjustments where advance_id = a.id and period = m;
  else
    if round(p_amount, 3) + coalesce((select sum(amount) from salary_adjustments where employee_id = a.employee_id and period = m and advance_id <> a.id), 0)
       > (select round((s.basic_salary + s.allowances_total) * ps.advance_max_pct / 100, 3) from payslips s, payroll_settings ps where s.employee_id = a.employee_id and s.period = m and ps.id = 1) + 0.0005
    then raise exception 'over the legal share'; end if;
    update employee_advances set skip_periods = array_remove(skip_periods, m) where id = a.id;
    insert into salary_adjustments(employee_id, period, kind, amount, reason, advance_id, advance_fixed, created_by)
    values (a.employee_id, m, 'deduction', round(p_amount, 3), 'قسط سلفة', a.id, true, private.current_employee_id())
    on conflict (advance_id, period) where advance_id is not null do update set amount = excluded.amount, advance_fixed = true;
  end if;
  perform private.apply_advances(a.employee_id, m);
end $$;

create function public.advance_repay(p_advance uuid, p_amount numeric, p_date date, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare a employee_advances;
begin
  if not private.has_perm('manage_payroll') then raise exception 'not allowed'; end if;
  select * into a from employee_advances where id = p_advance for update;
  if a.id is null or a.cancelled_at is not null then raise exception 'already undone'; end if;
  if p_date > (now() at time zone 'Asia/Kuwait')::date then raise exception 'future date'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'advance needs an amount'; end if;
  if round(p_amount, 3) > private.advance_left(a.id) + 0.0005 then raise exception 'more than the advance'; end if;
  -- instalments waiting in drafts step back first, then are worked out again on what is left
  delete from salary_adjustments s where s.advance_id = a.id and not exists (select 1 from payslips p where p.employee_id = s.employee_id and p.period = s.period and p.status = 'approved');
  insert into employee_advance_repayments(advance_id, amount, paid_at, note) values (a.id, round(p_amount, 3), p_date, nullif(btrim(p_note), ''));
  perform private.apply_advances(a.employee_id, x.period) from (select period from payslips where employee_id = a.employee_id and status = 'draft' order by period) x;
end $$;

-- entered by mistake: only while nothing was taken back
create function public.advance_cancel(p_advance uuid) returns void language plpgsql security definer set search_path = public as $$
declare a employee_advances;
begin
  if not private.has_perm('manage_payroll') then raise exception 'not allowed'; end if;
  select * into a from employee_advances where id = p_advance for update;
  if a.id is null or a.cancelled_at is not null then raise exception 'already undone'; end if;
  if private.advance_left(a.id) <> a.amount then raise exception 'advance already started'; end if;
  delete from salary_adjustments where advance_id = a.id;
  update employee_advances set cancelled_at = now() where id = a.id;
end $$;

-- ---------- the month
-- one row per person: active today, or with a payslip in that month
-- owners only. An approved month keeps the count it was approved with, so nothing is added to it or taken off it.
create function public.reward_add(p_employee uuid, p_date date, p_note text) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; st text;
begin
  if not private.is_owner() then raise exception 'owner only'; end if;
  if nullif(btrim(p_note), '') is null then raise exception 'reason required'; end if;
  if p_date is null then raise exception 'day required'; end if;
  if p_date > (now() at time zone 'Asia/Kuwait')::date then raise exception 'future date'; end if;
  if not exists (select 1 from employees where id = p_employee and active) then raise exception 'employee not found'; end if;
  select status into st from payslips where employee_id = p_employee and period = date_trunc('month', p_date)::date for update;
  if st = 'approved' then raise exception 'payslip already approved'; end if;
  insert into employee_rewards(employee_id, given_on, note) values (p_employee, p_date, btrim(p_note)) returning id into v_id;
  return v_id;
end $$;
create function public.reward_cancel(p_reward uuid) returns void language plpgsql security definer set search_path = public as $$
declare w employee_rewards; st text;
begin
  if not private.is_owner() then raise exception 'owner only'; end if;
  select * into w from employee_rewards where id = p_reward for update;
  if w.id is null or w.cancelled_at is not null then raise exception 'already undone'; end if;
  select status into st from payslips where employee_id = w.employee_id and period = date_trunc('month', w.given_on)::date for update;
  if st = 'approved' then raise exception 'payslip already approved'; end if;
  update employee_rewards set cancelled_at = now(), cancelled_by = private.current_employee_id() where id = p_reward;
end $$;

create function private.payroll_rows(p_month date) returns table(employee_id uuid, payslip_id uuid, status text, data jsonb) language sql stable security definer set search_path = public as $$
  with m as (select date_trunc('month', p_month)::date s, (date_trunc('month', p_month) + interval '1 month')::date e),
  adj as (select a.employee_id, sum(a.amount) filter (where a.kind = 'bonus') bonus, sum(a.amount) filter (where a.kind = 'deduction' and a.advance_id is null) deduction,
            sum(a.amount) filter (where a.advance_id is not null) advance from salary_adjustments a, m where a.period = m.s group by 1),
  adv as (select a.employee_id, sum(private.advance_left(a.id)) left_, sum(a.monthly) filter (where a.start_period <= m.s and private.advance_left(a.id) > 0) monthly from employee_advances a, m where a.cancelled_at is null group by 1),
  late as (select a.employee_id, count(*) filter (where a.late_minutes > 0) n, sum(a.late_minutes) mins from attendance a, m where a.work_date >= m.s and a.work_date < m.e group by 1),
  -- a day with a forgotten punch: no punch out and nothing accepted for it, or a request for a forgotten punch that was accepted. A day never punched and never explained is an absence, not a mistake.
  miss as (select x.employee_id, count(*) n, count(*) filter (where x.fixed) fixed from (
      select c.employee_id, c.work_date, true fixed from punch_corrections c, m where c.status = 'approved' and c.kind in ('attended', 'missed_checkout') and c.work_date >= m.s and c.work_date < m.e group by 1, 2
      union all select p.employee_id, p.work_date, false from missed_punches p, m where p.kind = 'no_checkout' and not p.resolved and p.work_date >= m.s and p.work_date < m.e
        and not exists (select 1 from punch_corrections c where c.employee_id = p.employee_id and c.work_date = p.work_date and c.status = 'approved' and c.kind in ('attended', 'missed_checkout')) group by 1, 2) x group by 1),
  warn as (select d.employee_id, count(*) n from disciplinary_notices d, m where d.notice_type <> 'other' and (d.issued_at at time zone 'Asia/Kuwait') >= m.s and (d.issued_at at time zone 'Asia/Kuwait') < m.e group by 1),
  kudo as (select x.employee_id, count(*) n from (
      select k.employee_id from staff_kudos k, m where (k.created_at at time zone 'Asia/Kuwait') >= m.s and (k.created_at at time zone 'Asia/Kuwait') < m.e
      union all select w.employee_id from employee_rewards w, m where w.cancelled_at is null and w.given_on >= m.s and w.given_on < m.e) x group by 1)
  select e.id, p.id, p.status, jsonb_build_object(
      'pay_method', i.pay_method, 'permit_salary', i.permit_salary, 'has_salary', coalesce(sal.basic_salary, 0) > 0, 'salary_now', sal.basic_salary,
      'bonus', coalesce(adj.bonus, 0), 'deduction', coalesce(adj.deduction, 0), 'advance', coalesce(adj.advance, 0), 'advance_left', coalesce(adv.left_, 0), 'advance_monthly', coalesce(adv.monthly, 0),
      'late_times', coalesce(late.n, 0), 'late_minutes', coalesce(late.mins, 0), 'missed_out', coalesce(miss.n, 0), 'punch_fixed', coalesce(miss.fixed, 0), 'warnings', coalesce(warn.n, 0), 'rewards', coalesce(kudo.n, 0))
    from employees e cross join m left join payslips p on p.employee_id = e.id and p.period = m.s
    left join employee_pay_info i on i.employee_id = e.id left join employee_salaries sal on sal.employee_id = e.id
    left join adj on adj.employee_id = e.id left join adv on adv.employee_id = e.id left join late on late.employee_id = e.id
    left join miss on miss.employee_id = e.id left join warn on warn.employee_id = e.id left join kudo on kudo.employee_id = e.id
   where e.active or p.id is not null $$;

create function public.payroll_month(p_month date) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.has_perm('manage_payroll') then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('employee_id', e.id, 'name', e.full_name, 'name_en', e.name_en, 'job', e.job_title, 'branch', b.name, 'active', e.active)
          || coalesce(s.data, r.data) || jsonb_build_object('slip', to_jsonb(p)) order by e.full_name), '[]')
        from private.payroll_rows(p_month) r join employees e on e.id = r.employee_id left join branches b on b.id = e.branch_id
        left join payslips p on p.id = r.payslip_id left join payslip_snapshots s on s.payslip_id = r.payslip_id and r.status = 'approved'),
    -- people who left and still owe
    'left_owing', (select coalesce(jsonb_agg(x order by x ->> 'name'), '[]') from (select jsonb_build_object('employee_id', e.id, 'name', e.full_name, 'left', sum(private.advance_left(a.id))) x
        from employee_advances a join employees e on e.id = a.employee_id where not e.active and a.cancelled_at is null group by e.id, e.full_name having sum(private.advance_left(a.id)) > 0) q),
    'advance_max_pct', (select advance_max_pct from payroll_settings where id = 1),
    -- months that have payslips, so any saved month is one press away
    'months', (select coalesce(jsonb_agg(jsonb_build_object('m', to_char(period, 'YYYY-MM'), 'n', n, 'approved', ok) order by period desc), '[]') from (select period, count(*) n, bool_and(status = 'approved') ok from payslips group by 1) z));
end $$;

-- one person's advances with their history
create function public.employee_advances_list(p_employee uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.has_perm('manage_payroll') then raise exception 'not allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'amount', a.amount, 'monthly', a.monthly, 'given_at', a.given_at, 'start_period', a.start_period, 'skip_periods', a.skip_periods, 'note', a.note,
      'cancelled', a.cancelled_at is not null, 'left', private.advance_left(a.id),
      'taken', (select coalesce(jsonb_agg(jsonb_build_object('period', s.period, 'amount', s.amount, 'fixed', s.advance_fixed, 'approved', coalesce(p.status = 'approved', false)) order by s.period), '[]')
                  from salary_adjustments s left join payslips p on p.employee_id = s.employee_id and p.period = s.period where s.advance_id = a.id),
      'repaid', (select coalesce(jsonb_agg(jsonb_build_object('paid_at', r.paid_at, 'amount', r.amount, 'note', r.note) order by r.paid_at), '[]') from employee_advance_repayments r where r.advance_id = a.id)
      ) order by a.given_at desc, a.created_at desc), '[]') from employee_advances a where a.employee_id = p_employee);
end $$;

-- after a change on one person's sheet, their draft of the month on screen (compute_payslip leaves an approved one alone)
create function public.payslip_refresh(p_employee uuid, p_month date) returns void language plpgsql security definer set search_path = public as $$
begin
  if not private.has_perm('manage_payroll') then raise exception 'not allowed'; end if;
  perform private.compute_payslip(p_employee, p_month, false);
  perform private.apply_advances(p_employee, p_month);
end $$;

create or replace function public.generate_payslips(p_month date) returns integer
 language plpgsql security definer set search_path to 'public', 'private' as $function$
declare e record; n int := 0;
begin
  if not private.has_perm('manage_payroll') then raise exception 'not allowed'; end if;
  for e in select id from employees where active loop
    perform private.compute_payslip(e.id, p_month, true);
    perform private.apply_advances(e.id, p_month);
    n := n + 1;
  end loop;
  return n;
end $function$;

create or replace function public.approve_payslips(p_month date) returns integer
 language plpgsql security definer set search_path to 'public', 'private' as $function$
declare n int; ids uuid[];
begin
  if not private.has_perm('manage_payroll') then raise exception 'not allowed'; end if;
  -- the instalments fit the numbers being approved, also when attendance changed after the last calculation
  perform private.apply_advances(employee_id, period) from payslips where period = date_trunc('month', p_month)::date and status = 'draft';
  update payslips set status = 'approved', approved_at = now() where period = date_trunc('month', p_month)::date and status = 'draft';
  select coalesce(array_agg(id), '{}') into ids from payslips p where period = date_trunc('month', p_month)::date and status = 'approved' and not exists (select 1 from payslip_snapshots s where s.payslip_id = p.id) and approved_at = now();
  insert into payslip_snapshots(payslip_id, data) select r.payslip_id, r.data from private.payroll_rows(p_month) r where r.payslip_id = any(ids);
  insert into notifications(employee_id, title, body, link, kind, params)
  select employee_id, 'كشف راتبك جاهز', 'كشف راتب ' || to_char(p_month, 'MM/YYYY'), '/payslips', 'payslip_ready', jsonb_build_object('month', to_char(p_month, 'MM/YYYY')) from payslips where id = any(ids);
  get diagnostics n = row_count;
  return n;
end $function$;

revoke execute on function public.advance_save(jsonb), public.advance_month(uuid, date, numeric), public.advance_repay(uuid, numeric, date, text), public.advance_cancel(uuid),
  public.payroll_month(date), public.employee_advances_list(uuid), public.payslip_refresh(uuid, date), public.reward_add(uuid, date, text), public.reward_cancel(uuid) from public, anon;
grant execute on function public.advance_save(jsonb), public.advance_month(uuid, date, numeric), public.advance_repay(uuid, numeric, date, text), public.advance_cancel(uuid),
  public.payroll_month(date), public.employee_advances_list(uuid), public.payslip_refresh(uuid, date), public.reward_add(uuid, date, text), public.reward_cancel(uuid) to authenticated;
revoke execute on function private.advance_taken(uuid, date), private.advance_left(uuid), private.guard_advance_row(), private.apply_advances(uuid, date), private.payroll_rows(date) from public, anon, authenticated;

-- ROLLBACK (instalments already on payslips stay as ordinary deductions; the record of advances is lost, so export it first):
-- drop function if exists public.advance_save(jsonb), public.advance_month(uuid, date, numeric), public.advance_repay(uuid, numeric, date, text), public.advance_cancel(uuid), public.payroll_month(date), public.employee_advances_list(uuid), public.payslip_refresh(uuid, date), public.reward_add(uuid, date, text), public.reward_cancel(uuid), public.lock_payroll_attachment(text);
-- drop trigger t_guard_advance on public.salary_adjustments; drop trigger t_guard_repayment on public.employee_advance_repayments;
-- put generate_payslips, approve_payslips and private.can_read_attachment back from supabase/migrations/20261226_payroll_details_ROLLBACK.sql
-- drop function if exists private.apply_advances(uuid, date), private.payroll_rows(date), private.guard_advance_row(), private.advance_left(uuid), private.advance_taken(uuid, date);
-- alter table public.salary_adjustments drop column advance_id, drop column advance_fixed; alter table public.payroll_settings drop column advance_max_pct;
-- drop table public.employee_rewards, public.payslip_snapshots, public.employee_advance_repayments, public.employee_advances, public.employee_pay_info, private.payroll_attachments;
-- drop policy "payroll docs read" on storage.objects; drop policy "payroll docs upload" on storage.objects;   -- empty the bucket payroll-docs by hand before removing it
