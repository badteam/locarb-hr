-- Inventory integrity (Badr, 20 Dec 2026, after the stock investigation).
-- Builds on 20261216_internal_production (Jleeb/Sweets production units); apply after it.
-- 1. The subscriptions kitchen (القرين) uses what it receives the same day: every receipt there is booked as consumption,
--    so its book stock stops growing, and the day's cost can be set against the day's meals.
-- 2. Manual stock changes need a reason; big ones need an owner.
-- 3. Big quantities, and every "big number, confirmed" line, go to an owners' review list.
-- 4. Whoever dispatched an order cannot also confirm receiving it.
-- 5. Invoices from the two internal "suppliers" (Jleeb's marinated items, Shadi's sweets) cannot be approved any more:
--    that output is now recorded as production.
-- 6. A list of places whose full count is overdue.

-- 1 ---------------------------------------------------------------------------------------------
alter table public.stock_movements drop constraint if exists stock_movements_kind_check;
alter table public.stock_movements add constraint stock_movements_kind_check
  check (kind in ('purchase','transfer_out','transfer_in','waste','count_adjust','opening','manual',
                  'production_use','production_out','consumption'));

alter table public.branches add column if not exists consumes_on_receipt boolean not null default false;
comment on column public.branches.consumes_on_receipt is
  'A kitchen that cooks what it receives the same day (subscriptions). Each receipt is booked as consumption at once.';
update public.branches set consumes_on_receipt = true where id = 'd1771227-75b4-4b68-9f0f-9b57ab14015f';

create or replace function private.auto_consume_on_receipt()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'transfer_in' and exists (select 1 from branches where id = new.branch_id and consumes_on_receipt) then
    insert into stock_movements(branch_id, item_id, qty, kind, unit_cost, ref_type, ref_id, note, created_by, created_at)
    values (new.branch_id, new.item_id, -new.qty, 'consumption', new.unit_cost, 'auto_consume', new.ref_id,
            'استهلاك مطبخ الاشتراكات (نفس يوم الاستلام)', new.created_by, new.created_at);
  end if;
  return new;
end $$;
drop trigger if exists t_auto_consume on public.stock_movements;
create trigger t_auto_consume after insert on public.stock_movements
  for each row execute function private.auto_consume_on_receipt();

-- meals cooked per day, filled by the kitchen dashboard (or by hand until then)
create table if not exists public.kitchen_daily_meals (
  day date not null,
  branch_id uuid not null references public.branches(id),
  meals integer not null check (meals >= 0),
  vacuum_meals integer not null default 0 check (vacuum_meals >= 0),
  source text not null default 'manual',
  updated_by uuid references public.employees(id),
  updated_at timestamptz not null default now(),
  primary key (day, branch_id)
);
alter table public.kitchen_daily_meals enable row level security;
drop policy if exists "read kitchen meals" on public.kitchen_daily_meals;
create policy "read kitchen meals" on public.kitchen_daily_meals for select to authenticated using (private.inv_reader());
revoke insert, update, delete, truncate on public.kitchen_daily_meals from authenticated;

create or replace function public.set_kitchen_meals(p_day date, p_branch uuid, p_meals int, p_vacuum int default 0, p_source text default 'manual')
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (private.has_perm('manage_inventory') or private.has_perm('approve_branch_requests')) then raise exception 'not allowed'; end if;
  if not exists (select 1 from branches where id = p_branch and consumes_on_receipt) then raise exception 'المكان هذا مو مطبخ اشتراكات'; end if;
  insert into kitchen_daily_meals(day, branch_id, meals, vacuum_meals, source, updated_by)
  values (p_day, p_branch, p_meals, coalesce(p_vacuum,0), coalesce(nullif(trim(p_source),''),'manual'), private.current_employee_id())
  on conflict (day, branch_id) do update set meals = excluded.meals, vacuum_meals = excluded.vacuum_meals,
    source = excluded.source, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- the day's raw cost against the day's meals
create or replace function public.kitchen_daily_report(p_from date, p_to date)
returns table(day date, branch text, consumed_kd numeric, meals int, vacuum_meals int, kd_per_meal numeric)
language sql stable security definer set search_path = public as $$
  with c as (
    select (m.created_at at time zone 'Asia/Kuwait')::date d, m.branch_id, sum(-m.qty * coalesce(m.unit_cost,0)) kd
    from stock_movements m join branches b on b.id = m.branch_id and b.consumes_on_receipt
    where m.kind = 'consumption' and private.inv_reader()
      and m.created_at >= (p_from::timestamp at time zone 'Asia/Kuwait') and m.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Kuwait')
    group by 1, 2
  )
  select coalesce(c.d, k.day), b.name, round(coalesce(c.kd,0),3), k.meals, k.vacuum_meals,
         case when coalesce(k.meals,0) + coalesce(k.vacuum_meals,0) > 0
              then round(coalesce(c.kd,0) / (k.meals + k.vacuum_meals), 3) end
  from c full join kitchen_daily_meals k on k.day = c.d and k.branch_id = c.branch_id
  join branches b on b.id = coalesce(c.branch_id, k.branch_id)
  where private.inv_reader() and coalesce(c.d, k.day) between p_from and p_to
  order by 1, 2
$$;

-- 2 ---------------------------------------------------------------------------------------------
create or replace function private.guard_client_movement()
returns trigger language plpgsql set search_path = public as $$
declare v_val numeric;
begin
  -- only rows written straight from the app; the database's own functions are not affected
  if current_user not in ('anon','authenticated') then return new; end if;
  if new.kind in ('manual','opening','count_adjust','waste') then
    if coalesce(btrim(new.note), '') = '' then
      raise exception 'اكتب سبب التعديل اليدوي في الملاحظة';
    end if;
    v_val := private.mv_value(new);
    if v_val > 250 and not private.is_owner() then
      raise exception 'قيمة التعديل % د.ك أكبر من ٢٥٠ د.ك، ويحتاج موافقة المالك', round(v_val, 3);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists t_guard_client_movement on public.stock_movements;
create trigger t_guard_client_movement before insert on public.stock_movements
  for each row execute function private.guard_client_movement();

-- 3 ---------------------------------------------------------------------------------------------
create table if not exists public.inv_alerts (
  id bigserial primary key,
  movement_id uuid not null references public.stock_movements(id),
  branch_id uuid not null references public.branches(id),
  item_id uuid not null references public.inv_items(id),
  reason text not null,
  value numeric not null,
  created_at timestamptz not null default now(),
  reviewed_by uuid references public.employees(id),
  reviewed_at timestamptz,
  review_note text
);
create index if not exists inv_alerts_open on public.inv_alerts(created_at) where reviewed_at is null;
alter table public.inv_alerts enable row level security;
drop policy if exists "owners read alerts" on public.inv_alerts;
create policy "owners read alerts" on public.inv_alerts for select to authenticated using (private.is_owner());
revoke insert, update, delete, truncate on public.inv_alerts from authenticated;

create or replace function private.flag_big_movement()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_val numeric; v_reason text;
begin
  if new.kind not in ('manual','opening','count_adjust','waste','transfer_in','transfer_out') then return new; end if;
  if new.ref_type in ('order_import_undo','auto_consume') then return new; end if;
  v_val := private.mv_value(new);
  if coalesce(new.note,'') like '%رقم كبير%' then
    v_reason := 'رقم كبير أكّده الموظف بنفسه';
  elsif v_val > 300 and new.kind in ('manual','opening','count_adjust','waste') then
    v_reason := 'تعديل مخزون بقيمة كبيرة';
  elsif v_val > 1000 then
    v_reason := 'حركة بقيمة كبيرة';
  end if;
  if v_reason is not null then
    insert into inv_alerts(movement_id, branch_id, item_id, reason, value) values (new.id, new.branch_id, new.item_id, v_reason, round(v_val,3));
    perform private.notify_perm('inventory_alerts', 'تنبيه مخزون: ' || v_reason,
      coalesce((select name_ar from inv_items where id = new.item_id),'') || ' · ' || coalesce((select name from branches where id = new.branch_id),'')
      || ' · ' || trim(to_char(new.qty,'FM9999990.###')) || ' · ' || round(v_val,3) || ' د.ك', '/inventory/alerts');
  end if;
  return new;
end $$;
drop trigger if exists t_flag_big_movement on public.stock_movements;
create trigger t_flag_big_movement after insert on public.stock_movements
  for each row execute function private.flag_big_movement();

create or replace function public.review_inv_alert(p_id bigint, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not private.is_owner() then raise exception 'not allowed'; end if;
  if coalesce(btrim(p_note),'') = '' then raise exception 'اكتب نتيجة المراجعة'; end if;
  update inv_alerts set reviewed_by = private.current_employee_id(), reviewed_at = now(), review_note = btrim(p_note)
  where id = p_id and reviewed_at is null;
  if not found then raise exception 'التنبيه غير موجود أو تمت مراجعته'; end if;
end $$;

-- 4 ---------------------------------------------------------------------------------------------
create or replace function public.receive_branch_request(p_id uuid, p_lines jsonb, p_note text default null)
returns json language plpgsql security definer set search_path = public as $function$
declare r branch_requests; l record; x jsonb; v_got numeric; v_me uuid := private.current_employee_id(); v_short text[] := '{}';
        v_conf boolean; v_big text[] := '{}';
begin
  select * into r from branch_requests where id = p_id for update;
  if r.id is null or not private.can_order_for(r.branch_id) then raise exception 'not allowed'; end if;
  if r.status <> 'dispatched' then raise exception 'request is not on the way'; end if;
  if v_me is not null and v_me = r.dispatched_by then
    raise exception 'اللي صرف الطلب ما يقدر يأكد استلامه. خلّ أحد من الفرع يأكد الاستلام';
  end if;
  for l in select brl.*, i.name_ar from branch_request_lines brl join inv_items i on i.id = brl.item_id where request_id = p_id loop
    x := null;
    select e into x from jsonb_array_elements(p_lines) e where (e->>'id')::uuid = l.id;
    v_got := greatest(coalesce((x->>'received_qty')::numeric, l.sent_qty, 0), 0);
    v_conf := coalesce(nullif(x->>'confirmed_large','')::boolean, false);
    if not v_conf and private.qty_suspect(v_got, l.sent_qty, l.unit_cost) then
      v_big := v_big || private.qty_suspect_msg(l.item_id, v_got, l.sent_qty); continue;
    end if;
    update branch_request_lines set received_qty = v_got where id = l.id;
    if v_got > 0 then
      insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,ref_type,ref_id,note,created_by)
      values (r.branch_id, l.item_id, v_got, 'transfer_in', l.unit_cost, 'branch_request', p_id,
              'استلام من المطبخ المركزي' || case when v_conf then ' (رقم كبير، تأكد)' else '' end, v_me);
    end if;
    if v_got <> coalesce(l.sent_qty,0) then
      v_short := v_short || (l.name_ar || ': انرسل ' || trim(to_char(coalesce(l.sent_qty,0),'FM999990.###')) || ' ووصل ' || trim(to_char(v_got,'FM999990.###')));
    end if;
  end loop;
  if array_length(v_big, 1) > 0 then
    raise exception 'الواصل أكبر بكثير من المرسل: %. غالباً مكتوب بالجرام بدل الكيلو. صلّحه أو أكّد إنه صحيح', array_to_string(v_big, '، ');
  end if;
  update branch_requests set status = 'received', received_by = v_me, received_at = now(), receive_note = nullif(trim(p_note),'') where id = p_id;
  if array_length(v_short,1) > 0 then
    perform private.notify_perm('approve_branch_requests', 'فرق في استلام ' || (select name from branches where id = r.branch_id),
      array_to_string(v_short, '، '), '/inventory/orders/' || p_id);
  end if;
  return json_build_object('differences', v_short);
end $function$;

-- 5 ---------------------------------------------------------------------------------------------
alter table public.suppliers add column if not exists internal_unit boolean not null default false;
comment on column public.suppliers.internal_unit is 'Not a real supplier: an internal production unit. Its invoices cannot be approved; record production instead.';
update public.suppliers set internal_unit = true where id in ('a05e4ca4-c1e3-4c36-a3d3-464485a9ca8b', '5a54e57d-cba1-4f19-9a6e-a55fa4d2dc55');

create or replace function private.block_internal_invoice()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved'
     and exists (select 1 from suppliers where id = new.supplier_id and internal_unit) then
    raise exception 'هذي فاتورة إنتاج داخلي (جويل أو الحلويات). سجّلها من صفحة الإنتاج بدل الفاتورة';
  end if;
  return new;
end $$;
drop trigger if exists t_block_internal_invoice on public.purchase_invoices;
create trigger t_block_internal_invoice before update on public.purchase_invoices
  for each row execute function private.block_internal_invoice();

-- 6 ---------------------------------------------------------------------------------------------
create or replace function public.count_due()
returns table(place text, last_full_count date, days_since int, due_every_days int, overdue boolean)
language sql stable security definer set search_path = public as $$
  select b.name, max(c.created_at)::date,
         (current_date - max(c.created_at)::date),
         case when b.is_central_kitchen then 30
              when exists (select 1 from prod_runs pr where pr.site_branch_id = b.id) or b.name in ('جويل','قسم الحلويات') then 7
              else 30 end,
         coalesce(current_date - max(c.created_at)::date, 9999) >
         case when b.is_central_kitchen then 30
              when exists (select 1 from prod_runs pr where pr.site_branch_id = b.id) or b.name in ('جويل','قسم الحلويات') then 7
              else 30 end
  from branches b left join stock_counts c on c.branch_id = b.id and c.scope = 'all'
  where b.active and b.holds_stock and not b.consumes_on_receipt and private.inv_reader()
  group by b.id, b.name, b.is_central_kitchen
  order by 5 desc, 3 desc nulls first
$$;

insert into public.permission_catalog(key, label, sort_order, app)
values ('inventory_alerts', 'تنبيهات المخزون (أرقام كبيرة وتعديلات يدوية)', 20, 'stock')
on conflict (key) do nothing;
