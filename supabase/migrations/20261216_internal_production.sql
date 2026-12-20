-- Internal production (Badr, 16 Dec 2026): Jleeb marinates raw protein, the Sweets department bakes.
-- A production run takes raw items out of the site's stock (production_use) and puts the finished
-- item into stock (production_out, by default at the central kitchen so branches order it as usual).
-- Cost of the finished item = cost of the raw items actually used / quantity actually produced.
-- New kinds are separate from transfer_out/transfer_in so monthly withdrawal and branch food cost stay as they are.

alter table public.stock_movements drop constraint if exists stock_movements_kind_check;
alter table public.stock_movements add constraint stock_movements_kind_check
  check (kind in ('purchase','transfer_out','transfer_in','waste','count_adjust','opening','manual','production_use','production_out'));

-- standard recipe per finished item per site: "batch_qty of the output needs these inputs"
create table if not exists public.prod_formulas (
  id             uuid primary key default gen_random_uuid(),
  site_branch_id uuid not null references public.branches(id),
  output_item_id uuid not null references public.inv_items(id),
  batch_qty      numeric not null check (batch_qty > 0),
  note           text,
  active         boolean not null default true,
  created_by     uuid references public.employees(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (site_branch_id, output_item_id)
);
create table if not exists public.prod_formula_lines (
  formula_id uuid not null references public.prod_formulas(id) on delete cascade,
  item_id    uuid not null references public.inv_items(id),
  qty        numeric not null check (qty > 0),
  primary key (formula_id, item_id)
);

create table if not exists public.prod_runs (
  id             uuid primary key default gen_random_uuid(),
  site_branch_id uuid not null references public.branches(id),
  dest_branch_id uuid not null references public.branches(id),
  output_item_id uuid not null references public.inv_items(id),
  output_qty     numeric not null check (output_qty > 0),
  input_cost     numeric not null default 0,
  unit_cost      numeric,
  formula_id     uuid references public.prod_formulas(id) on delete set null,
  expected_qty   numeric,                    -- output the standard recipe expects from the inputs used
  note           text,
  status         text not null default 'posted' check (status in ('posted','reversed')),
  short_confirmed boolean not null default false,
  created_by     uuid references public.employees(id),
  created_at     timestamptz not null default now(),
  reversed_by    uuid references public.employees(id),
  reversed_at    timestamptz,
  reverse_note   text
);
create index if not exists prod_runs_site_time on public.prod_runs(site_branch_id, created_at desc);
create index if not exists prod_runs_output on public.prod_runs(output_item_id, created_at desc);
create table if not exists public.prod_run_lines (
  run_id       uuid not null references public.prod_runs(id) on delete cascade,
  item_id      uuid not null references public.inv_items(id),
  qty          numeric not null check (qty > 0),
  unit_cost    numeric,
  standard_qty numeric,                       -- what the standard recipe says for this output
  primary key (run_id, item_id)
);

alter table public.prod_formulas enable row level security;
alter table public.prod_formula_lines enable row level security;
alter table public.prod_runs enable row level security;
alter table public.prod_run_lines enable row level security;
-- read: people who run production or manage stock / see reports; writes only through the functions below
create or replace function private.can_see_production()
returns boolean language sql stable security definer set search_path = public as $$
  select private.has_perm('production_run') or private.has_perm('manage_inventory') or private.has_perm('view_reports')
$$;
do $$ declare t text; begin
  foreach t in array array['prod_formulas','prod_formula_lines','prod_runs','prod_run_lines'] loop
    execute format('drop policy if exists "read production" on public.%I', t);
    execute format('create policy "read production" on public.%I for select to authenticated using (private.can_see_production())', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

create or replace function private.can_produce_at(p_site uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select private.has_perm('manage_inventory') or private.perm_on_branch('production_run', p_site)
$$;

-- save the standard recipe for an output at a site
create or replace function public.save_prod_formula(p_site uuid, p_output uuid, p_batch numeric, p_lines jsonb, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_me uuid := private.current_employee_id(); x jsonb;
begin
  if not private.can_produce_at(p_site) then raise exception 'not allowed'; end if;
  if coalesce(p_batch, 0) <= 0 then raise exception 'اكتب كمية الناتج للوصفة'; end if;
  if jsonb_array_length(coalesce(p_lines, '[]')) = 0 then raise exception 'الوصفة لازم فيها مادة خام وحدة على الأقل'; end if;
  insert into prod_formulas(site_branch_id, output_item_id, batch_qty, note, created_by)
  values (p_site, p_output, p_batch, nullif(trim(p_note),''), v_me)
  on conflict (site_branch_id, output_item_id) do update
    set batch_qty = excluded.batch_qty, note = excluded.note, active = true, updated_at = now()
  returning id into v_id;
  delete from prod_formula_lines where formula_id = v_id;
  for x in select * from jsonb_array_elements(p_lines) loop
    if coalesce((x->>'qty')::numeric, 0) <= 0 then continue; end if;
    if (x->>'item_id')::uuid = p_output then raise exception 'المنتج الناتج ما ينفع يكون من المواد الخام'; end if;
    insert into prod_formula_lines(formula_id, item_id, qty) values (v_id, (x->>'item_id')::uuid, (x->>'qty')::numeric)
    on conflict (formula_id, item_id) do update set qty = prod_formula_lines.qty + excluded.qty;
  end loop;
  return v_id;
end $$;

-- record a production run
-- p_lines = [{item_id, qty}] raw items actually used (in the item's own unit)
create or replace function public.post_production(p_site uuid, p_output uuid, p_output_qty numeric, p_lines jsonb,
                                                  p_dest uuid default null, p_note text default null, p_confirm_short boolean default false)
returns json language plpgsql security definer set search_path = public as $$
declare v_me uuid := private.current_employee_id(); v_dest uuid; v_run uuid; x jsonb; v_item uuid; v_qty numeric; v_cost numeric;
        v_total numeric := 0; v_unit numeric; v_short text[] := '{}'; v_have numeric; v_f prod_formulas; v_std numeric;
        v_old_qty numeric; v_old_avg numeric; v_exp numeric; v_name text; n int := 0;
begin
  if not private.can_produce_at(p_site) then raise exception 'not allowed'; end if;
  if not exists (select 1 from branches where id = p_site and active and holds_stock) then raise exception 'مكان التصنيع غير صحيح'; end if;
  if coalesce(p_output_qty, 0) <= 0 then raise exception 'اكتب كمية الناتج'; end if;
  if not exists (select 1 from inv_items where id = p_output and active) then raise exception 'المنتج الناتج غير موجود أو موقوف'; end if;
  v_dest := coalesce(p_dest, (select id from branches where is_central_kitchen limit 1));
  if not exists (select 1 from branches where id = v_dest and active and holds_stock) then raise exception 'مكان استلام الناتج غير صحيح'; end if;
  if jsonb_array_length(coalesce(p_lines, '[]')) = 0 then raise exception 'اكتب المواد الخام اللي انصرفت'; end if;

  -- enough raw stock at the site?
  for x in select * from jsonb_array_elements(p_lines) loop
    v_item := (x->>'item_id')::uuid; v_qty := coalesce((x->>'qty')::numeric, 0);
    if v_qty <= 0 then continue; end if;
    if v_item = p_output then raise exception 'المنتج الناتج ما ينفع يكون من المواد الخام'; end if;
    select coalesce(qty, 0) into v_have from stock_levels where branch_id = p_site and item_id = v_item;
    if coalesce(v_have, 0) < v_qty then
      select name_ar into v_name from inv_items where id = v_item;
      v_short := v_short || (v_name || ' (الرصيد ' || trim(to_char(coalesce(v_have,0), 'FM999999990.###')) || ')');
    end if;
  end loop;
  if array_length(v_short, 1) > 0 and not p_confirm_short then
    raise exception 'SHORT: الرصيد عندكم أقل من اللي كتبته: %', array_to_string(v_short, '، ');
  end if;

  select * into v_f from prod_formulas where site_branch_id = p_site and output_item_id = p_output and active;
  insert into prod_runs(site_branch_id, dest_branch_id, output_item_id, output_qty, formula_id, note, short_confirmed, created_by)
  values (p_site, v_dest, p_output, p_output_qty, v_f.id, nullif(trim(p_note),''), coalesce(array_length(v_short, 1), 0) > 0, v_me)
  returning id into v_run;

  for x in select * from jsonb_array_elements(p_lines) loop
    v_item := (x->>'item_id')::uuid; v_qty := coalesce((x->>'qty')::numeric, 0);
    if v_qty <= 0 then continue; end if;
    select coalesce(avg_cost, last_price, 0) into v_cost from inv_items where id = v_item;
    v_std := null;
    if v_f.id is not null then
      select round(l.qty * p_output_qty / v_f.batch_qty, 4) into v_std from prod_formula_lines l where l.formula_id = v_f.id and l.item_id = v_item;
    end if;
    insert into prod_run_lines(run_id, item_id, qty, unit_cost, standard_qty) values (v_run, v_item, v_qty, v_cost, v_std)
    on conflict (run_id, item_id) do update set qty = prod_run_lines.qty + excluded.qty;
    insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,ref_type,ref_id,note,created_by)
    values (p_site, v_item, -v_qty, 'production_use', v_cost, 'production', v_run,
            'تصنيع: ' || (select name_ar from inv_items where id = p_output), v_me);
    v_total := v_total + v_qty * v_cost; n := n + 1;
  end loop;
  if n = 0 then raise exception 'اكتب المواد الخام اللي انصرفت'; end if;

  -- expected output from the standard recipe, judged on the first (main) recipe input that was used
  if v_f.id is not null then
    select round(min(r.qty * v_f.batch_qty / l.qty), 3) into v_exp
      from prod_run_lines r join prod_formula_lines l on l.formula_id = v_f.id and l.item_id = r.item_id
     where r.run_id = v_run;
  end if;

  v_unit := round(v_total / p_output_qty, 4);
  -- weighted average cost of the finished item (same rule as a purchase)
  select coalesce(sum(qty), 0) into v_old_qty from stock_levels where item_id = p_output;
  select avg_cost into v_old_avg from inv_items where id = p_output;
  if v_old_qty > 0 and v_old_avg is not null then
    update inv_items set avg_cost = round(greatest((v_old_qty * v_old_avg + p_output_qty * v_unit) / (v_old_qty + p_output_qty), 0), 4) where id = p_output;
  else
    update inv_items set avg_cost = v_unit where id = p_output;
  end if;
  insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,ref_type,ref_id,note,created_by)
  values (v_dest, p_output, p_output_qty, 'production_out', v_unit, 'production', v_run,
          'ناتج تصنيع من ' || (select name from branches where id = p_site), v_me);

  update prod_runs set input_cost = round(v_total, 3), unit_cost = v_unit, expected_qty = v_exp where id = v_run;
  return json_build_object('run_id', v_run, 'input_cost', round(v_total, 3), 'unit_cost', v_unit, 'expected_qty', v_exp);
end $$;

-- undo a run by mistake: opposite movements, average cost of the output put back, run marked reversed
create or replace function public.reverse_production(p_run uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r prod_runs; v_me uuid := private.current_employee_id(); l prod_run_lines; v_old_qty numeric; v_old_avg numeric;
begin
  if not private.has_perm('manage_inventory') then raise exception 'not allowed'; end if;
  select * into r from prod_runs where id = p_run for update;
  if r.id is null then raise exception 'not found'; end if;
  if r.status <> 'posted' then raise exception 'العملية ملغية من قبل'; end if;

  select coalesce(sum(qty), 0) into v_old_qty from stock_levels where item_id = r.output_item_id;
  select avg_cost into v_old_avg from inv_items where id = r.output_item_id;
  if v_old_qty - r.output_qty > 0 and v_old_avg is not null then
    update inv_items set avg_cost = round(greatest((v_old_qty * v_old_avg - r.output_qty * coalesce(r.unit_cost, 0)) / (v_old_qty - r.output_qty), 0), 4)
     where id = r.output_item_id;
  end if;
  insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,ref_type,ref_id,note,created_by)
  values (r.dest_branch_id, r.output_item_id, -r.output_qty, 'production_out', r.unit_cost, 'production', r.id,
          'إلغاء تصنيع' || coalesce(': ' || nullif(trim(p_note),''), ''), v_me);
  for l in select * from prod_run_lines where run_id = r.id loop
    insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,ref_type,ref_id,note,created_by)
    values (r.site_branch_id, l.item_id, l.qty, 'production_use', l.unit_cost, 'production', r.id,
            'إلغاء تصنيع' || coalesce(': ' || nullif(trim(p_note),''), ''), v_me);
  end loop;
  update prod_runs set status = 'reversed', reversed_by = v_me, reversed_at = now(), reverse_note = nullif(trim(p_note),'') where id = r.id;
end $$;

revoke all on function public.save_prod_formula(uuid, uuid, numeric, jsonb, text) from public, anon;
revoke all on function public.post_production(uuid, uuid, numeric, jsonb, uuid, text, boolean) from public, anon;
revoke all on function public.reverse_production(uuid, text) from public, anon;
grant execute on function public.save_prod_formula(uuid, uuid, numeric, jsonb, text) to authenticated;
grant execute on function public.post_production(uuid, uuid, numeric, jsonb, uuid, text, boolean) to authenticated;
grant execute on function public.reverse_production(uuid, text) to authenticated;

-- permission + who gets it (inventory roles and the pastry chef's role; admins always)
insert into public.permission_catalog(key, label, sort_order, app)
values ('production_run', 'التصنيع الداخلي: تسجيل التصنيع (خصم الخام وإضافة الناتج بتكلفته) ووصفة كل منتج', 9, 'stock')
on conflict (key) do update set label = excluded.label, app = excluded.app;
update public.roles set permissions = array_append(permissions, 'production_run')
 where name in ('مسؤول المخزون', 'مسؤول المخزون + حلواني', 'مسؤول المخزون + كول سنتر', 'شيف', 'مدير HR')
   and not ('production_run' = any(permissions));
