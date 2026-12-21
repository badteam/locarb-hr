-- Production with several outputs from one batch of raw (Badr, 21 Dec 2026):
-- e.g. 1000 kg raw chicken -> chicken shawarma + other items, each with its own quantity.
-- The raw cost is shared over all outputs by quantity (same cost per unit for every output of the batch).
-- One-output runs keep using post_production (standard recipe, expected yield) unchanged.

create table if not exists public.prod_run_outputs (
  run_id    uuid not null references public.prod_runs(id) on delete cascade,
  item_id   uuid not null references public.inv_items(id),
  qty       numeric not null check (qty > 0),
  unit_cost numeric,
  primary key (run_id, item_id)
);
alter table public.prod_run_outputs enable row level security;
drop policy if exists "read production" on public.prod_run_outputs;
create policy "read production" on public.prod_run_outputs for select to authenticated using (private.can_see_production());
revoke all on public.prod_run_outputs from anon;
revoke insert, update, delete, truncate on public.prod_run_outputs from authenticated;
grant select on public.prod_run_outputs to authenticated;

-- p_outputs = [{item_id, qty}] finished items that came out; p_lines = [{item_id, qty}] raw items used
create or replace function public.post_production_multi(p_site uuid, p_outputs jsonb, p_lines jsonb,
                                                        p_dest uuid default null, p_note text default null, p_confirm_short boolean default false)
returns json language plpgsql security definer set search_path = public as $$
declare v_me uuid := private.current_employee_id(); v_dest uuid; v_run uuid; x jsonb; v_item uuid; v_qty numeric; v_cost numeric;
        v_total numeric := 0; v_unit numeric; v_short text[] := '{}'; v_have numeric; v_name text; n int := 0;
        v_out_total numeric := 0; v_first uuid; v_old_qty numeric; v_old_avg numeric; v_outs uuid[] := '{}'; v_names text;
begin
  if not private.can_produce_at(p_site) then raise exception 'not allowed'; end if;
  if not exists (select 1 from branches where id = p_site and active and holds_stock) then raise exception 'مكان التصنيع غير صحيح'; end if;
  v_dest := coalesce(p_dest, (select id from branches where is_central_kitchen limit 1));
  if not exists (select 1 from branches where id = v_dest and active and holds_stock) then raise exception 'مكان استلام الناتج غير صحيح'; end if;

  -- outputs
  for x in select * from jsonb_array_elements(coalesce(p_outputs, '[]')) loop
    v_item := (x->>'item_id')::uuid; v_qty := coalesce((x->>'qty')::numeric, 0);
    if v_qty <= 0 then raise exception 'اكتب كمية كل منتج طالع'; end if;
    if v_item = any(v_outs) then raise exception 'نفس المنتج مكرر في الناتج'; end if;
    if not exists (select 1 from inv_items where id = v_item and active) then raise exception 'المنتج الناتج غير موجود أو موقوف'; end if;
    v_outs := v_outs || v_item; v_out_total := v_out_total + v_qty;
    if v_first is null then v_first := v_item; end if;
  end loop;
  if v_first is null then raise exception 'اختار المنتج الطالع'; end if;

  -- raw: enough at the site?
  if jsonb_array_length(coalesce(p_lines, '[]')) = 0 then raise exception 'اكتب المواد الخام اللي انصرفت'; end if;
  for x in select * from jsonb_array_elements(p_lines) loop
    v_item := (x->>'item_id')::uuid; v_qty := coalesce((x->>'qty')::numeric, 0);
    if v_qty <= 0 then continue; end if;
    if v_item = any(v_outs) then raise exception 'المنتج الناتج ما ينفع يكون من المواد الخام'; end if;
    select coalesce(qty, 0) into v_have from stock_levels where branch_id = p_site and item_id = v_item;
    if coalesce(v_have, 0) < v_qty then
      select name_ar into v_name from inv_items where id = v_item;
      v_short := v_short || (v_name || ' (الرصيد ' || trim(to_char(coalesce(v_have,0), 'FM999999990.###')) || ')');
    end if;
  end loop;
  if array_length(v_short, 1) > 0 and not p_confirm_short then
    raise exception 'SHORT: الرصيد عندكم أقل من اللي كتبته: %', array_to_string(v_short, '، ');
  end if;

  select string_agg(i.name_ar, ' + ' order by array_position(v_outs, i.id)) into v_names from inv_items i where i.id = any(v_outs);
  insert into prod_runs(site_branch_id, dest_branch_id, output_item_id, output_qty, note, short_confirmed, created_by)
  values (p_site, v_dest, v_first, v_out_total, nullif(trim(p_note),''), coalesce(array_length(v_short, 1), 0) > 0, v_me)
  returning id into v_run;

  for x in select * from jsonb_array_elements(p_lines) loop
    v_item := (x->>'item_id')::uuid; v_qty := coalesce((x->>'qty')::numeric, 0);
    if v_qty <= 0 then continue; end if;
    select coalesce(avg_cost, last_price, 0) into v_cost from inv_items where id = v_item;
    insert into prod_run_lines(run_id, item_id, qty, unit_cost) values (v_run, v_item, v_qty, v_cost)
    on conflict (run_id, item_id) do update set qty = prod_run_lines.qty + excluded.qty;
    insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,ref_type,ref_id,note,created_by)
    values (p_site, v_item, -v_qty, 'production_use', v_cost, 'production', v_run, 'تصنيع: ' || v_names, v_me);
    v_total := v_total + v_qty * v_cost; n := n + 1;
  end loop;
  if n = 0 then raise exception 'اكتب المواد الخام اللي انصرفت'; end if;

  v_unit := round(v_total / v_out_total, 4);
  for x in select * from jsonb_array_elements(p_outputs) loop
    v_item := (x->>'item_id')::uuid; v_qty := (x->>'qty')::numeric;
    insert into prod_run_outputs(run_id, item_id, qty, unit_cost) values (v_run, v_item, v_qty, v_unit);
    select coalesce(sum(qty), 0) into v_old_qty from stock_levels where item_id = v_item;
    select avg_cost into v_old_avg from inv_items where id = v_item;
    if v_old_qty > 0 and v_old_avg is not null then
      update inv_items set avg_cost = round(greatest((v_old_qty * v_old_avg + v_qty * v_unit) / (v_old_qty + v_qty), 0), 4) where id = v_item;
    else
      update inv_items set avg_cost = v_unit where id = v_item;
    end if;
    insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,ref_type,ref_id,note,created_by)
    values (v_dest, v_item, v_qty, 'production_out', v_unit, 'production', v_run,
            'ناتج تصنيع من ' || (select name from branches where id = p_site), v_me);
  end loop;

  update prod_runs set input_cost = round(v_total, 3), unit_cost = v_unit where id = v_run;
  return json_build_object('run_id', v_run, 'input_cost', round(v_total, 3), 'unit_cost', v_unit, 'outputs', jsonb_array_length(p_outputs));
end $$;

-- reverse: a multi-output run puts back every output; a one-output run works as before
create or replace function public.reverse_production(p_run uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r prod_runs; v_me uuid := private.current_employee_id(); l prod_run_lines; o record; v_old_qty numeric; v_old_avg numeric;
        v_note text := 'إلغاء تصنيع' || coalesce(': ' || nullif(trim(p_note),''), '');
begin
  if not private.has_perm('manage_inventory') then raise exception 'not allowed'; end if;
  select * into r from prod_runs where id = p_run for update;
  if r.id is null then raise exception 'not found'; end if;
  if r.status <> 'posted' then raise exception 'العملية ملغية من قبل'; end if;

  for o in select item_id, qty, unit_cost from prod_run_outputs where run_id = r.id
           union all
           select r.output_item_id, r.output_qty, r.unit_cost where not exists (select 1 from prod_run_outputs where run_id = r.id) loop
    select coalesce(sum(qty), 0) into v_old_qty from stock_levels where item_id = o.item_id;
    select avg_cost into v_old_avg from inv_items where id = o.item_id;
    if v_old_qty - o.qty > 0 and v_old_avg is not null then
      update inv_items set avg_cost = round(greatest((v_old_qty * v_old_avg - o.qty * coalesce(o.unit_cost, 0)) / (v_old_qty - o.qty), 0), 4)
       where id = o.item_id;
    end if;
    insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,ref_type,ref_id,note,created_by)
    values (r.dest_branch_id, o.item_id, -o.qty, 'production_out', o.unit_cost, 'production', r.id, v_note, v_me);
  end loop;
  for l in select * from prod_run_lines where run_id = r.id loop
    insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,ref_type,ref_id,note,created_by)
    values (r.site_branch_id, l.item_id, l.qty, 'production_use', l.unit_cost, 'production', r.id, v_note, v_me);
  end loop;
  update prod_runs set status = 'reversed', reversed_by = v_me, reversed_at = now(), reverse_note = nullif(trim(p_note),'') where id = r.id;
end $$;

revoke all on function public.post_production_multi(uuid, jsonb, jsonb, uuid, text, boolean) from public, anon;
grant execute on function public.post_production_multi(uuid, jsonb, jsonb, uuid, text, boolean) to authenticated;
