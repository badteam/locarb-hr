-- 20270101_staff_rewards.sql  (applied 1 Jan 2027 on Badr's word «يلا نزلها»)
-- 1 Jan 2027 (Badr, on a call): a staff wallet for counter upselling. Week-1 challenge: LoCarb's own Chocolate Muffin,
-- 100 fils for every piece a cashier sells at the counter (hall, phone and car orders count; Talabat, Keeta, Deliveroo don't).
-- Per cashier only, no teams yet. The page is /my/rewards/ in the portal. Nothing here pays anyone: it only counts.
--
-- Data: b2b-sales-sync (every 30 min, needs the B2B key in portal Settings) or the manual Chrome pull calls
-- public.b2b_apply_challenge() with rows {d, bemp, bname, pid, qty} for counter orders only.
-- Rollback: drop function public.my_rewards(); drop function public.b2b_apply_challenge(jsonb, date, date);
--           drop table public.staff_challenge_sales, public.b2b_cashier_map, public.staff_challenges;

create table if not exists public.staff_challenges (
  id uuid primary key default gen_random_uuid(),
  title_ar text not null,
  title_en text not null,
  product_ids int[] not null,               -- b2b_products.id
  fils_per_unit int not null check (fils_per_unit between 0 and 5000),
  levels int[] not null default '{10,25,50,100}', -- pieces; the page shows the fils each one is worth
  starts_on date not null,
  ends_on date not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);

-- B2B (MERX) cashier = hr.employee id there. The B2B cashiers were created with the HR English name, so most match by name.
create table if not exists public.b2b_cashier_map (
  b2b_employee_id int primary key,
  b2b_name text,
  employee_id uuid references public.employees(id),
  updated_at timestamptz not null default now()
);

create table if not exists public.staff_challenge_sales (
  challenge_id uuid not null references public.staff_challenges(id) on delete cascade,
  sale_date date not null,
  b2b_employee_id int not null,
  qty numeric not null default 0,
  synced_at timestamptz not null default now(),
  primary key (challenge_id, sale_date, b2b_employee_id)
);

alter table public.staff_challenges enable row level security;
alter table public.b2b_cashier_map enable row level security;
alter table public.staff_challenge_sales enable row level security;
-- no policies: staff read through my_rewards() only; owners through it and the SQL editor
revoke all on public.staff_challenges, public.b2b_cashier_map, public.staff_challenge_sales from anon, authenticated;

-- week 1: Sun 3 Jan to Sat 9 Jan 2027, our own Muffin Cake (Muffin Choco), B2B product 1781
insert into public.staff_challenges (title_ar, title_en, product_ids, fils_per_unit, starts_on, ends_on)
select 'تحدي مافن الشوكولاتة', 'Chocolate Muffin challenge', '{1781}', 100, '2027-01-03', '2027-01-09'
where not exists (select 1 from public.staff_challenges);

-- rows: [{"d":"2027-01-03","bemp":12,"bname":"Ram Kumar","pid":1781,"qty":3}, ...]  counter orders only.
-- Replaces every day from p_from to p_to, so a re-pull never counts twice and a day back to zero is cleared.
create or replace function public.b2b_apply_challenge(p_rows jsonb, p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public, private as $$
declare n int := 0;
begin
  p_rows := coalesce(p_rows, '[]');
  insert into b2b_cashier_map (b2b_employee_id, b2b_name)
  select distinct (r->>'bemp')::int, r->>'bname' from jsonb_array_elements(p_rows) r where r->>'bemp' is not null
  on conflict (b2b_employee_id) do update set b2b_name = excluded.b2b_name;
  -- fill unmapped cashiers by exact English name (HR name_en or full_name), only when exactly one active employee matches
  update b2b_cashier_map m set employee_id = e.id, updated_at = now()
  from (select lower(trim(coalesce(name_en, full_name))) k, (array_agg(id))[1] id, count(*) c from employees where active group by 1) e
  where m.employee_id is null and e.c = 1 and e.k = lower(trim(m.b2b_name));

  delete from staff_challenge_sales s using staff_challenges c
  where s.challenge_id = c.id and c.active and s.sale_date between p_from and p_to;
  insert into staff_challenge_sales (challenge_id, sale_date, b2b_employee_id, qty)
  select c.id, (r->>'d')::date, (r->>'bemp')::int, sum((r->>'qty')::numeric)
  from jsonb_array_elements(p_rows) r
  join staff_challenges c on c.active and (r->>'pid')::int = any(c.product_ids)
       and (r->>'d')::date between c.starts_on and c.ends_on
  where r->>'bemp' is not null
  group by 1, 2, 3;
  get diagnostics n = row_count;
  return jsonb_build_object('rows', n);
end $$;
revoke all on function public.b2b_apply_challenge(jsonb, date, date) from public, anon, authenticated;

-- What the signed-in employee sees. First names only on the board.
create or replace function public.my_rewards()
returns jsonb language plpgsql stable security definer set search_path = public, private as $$
declare me uuid := private.current_employee_id(); c staff_challenges; res jsonb;
begin
  if me is null then return null; end if;
  select * into c from staff_challenges where active and ends_on >= (now() at time zone 'Asia/Kuwait')::date - 7
    order by starts_on limit 1;
  if c.id is null then return jsonb_build_object('challenge', null); end if;
  with per as (
    select m.employee_id, sum(s.qty) qty
    from staff_challenge_sales s join b2b_cashier_map m using (b2b_employee_id)
    where s.challenge_id = c.id and m.employee_id is not null group by 1
  ), cashiers as (
    select e.id, initcap(split_part(trim(coalesce(nullif(e.name_en, ''), e.full_name)), ' ', 1)) first, b.name branch, e.job_title = 'كاشير' cashier,
           coalesce(p.qty, 0) qty
    from employees e left join branches b on b.id = e.branch_id left join per p on p.employee_id = e.id
    where e.active and (e.job_title = 'كاشير' or e.id in (select employee_id from b2b_cashier_map where employee_id is not null) or e.id = me)
  ), ranked as (
    select *, rank() over (order by qty desc) rk from cashiers
  )
  select jsonb_build_object(
    'challenge', jsonb_build_object('title_ar', c.title_ar, 'title_en', c.title_en, 'fils', c.fils_per_unit,
       'levels', to_jsonb(c.levels), 'starts_on', c.starts_on, 'ends_on', c.ends_on),
    'me', (select jsonb_build_object('qty', qty, 'rank', case when cashier or qty > 0 then rk end, 'first', first, 'cashier', cashier,
             'counted', exists (select 1 from b2b_cashier_map where employee_id = me)) from ranked where id = me),
    'board', (select jsonb_agg(jsonb_build_object('first', first, 'branch', branch, 'qty', qty, 'me', id = me) order by rk, first)
              from (select * from ranked where qty > 0 order by rk limit 5) t),
    'others', (select jsonb_agg(qty order by qty desc) from ranked where id <> me and (cashier or qty > 0)),
    'total', (select count(*) from ranked where cashier or qty > 0),
    'synced_at', (select max(synced_at) from staff_challenge_sales where challenge_id = c.id)
  ) into res;
  return res;
end $$;
revoke all on function public.my_rewards() from public, anon;
grant execute on function public.my_rewards() to authenticated;
