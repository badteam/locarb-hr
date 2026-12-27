-- Production takes its raw from Qurain only (Badr, 26 Dec 2026).
-- Before: Joel / Sweets ordered raw from Qurain (Qurain -> Joel), then a production run deducted the raw from Joel,
--         and the finished goods went into Qurain, so restaurants ordered marinated items from Qurain.
-- After:  a production run at a production unit (Joel, Sweets) deducts its raw straight from Qurain, once.
--         Production units can't order raw food from Qurain any more (only packaging, cleaning, stationery, tools),
--         so the same raw can't leave Qurain twice. Finished goods stay at the unit, and restaurants' orders for
--         an item made there go to that unit (one cart is split into one order per place), which dispatches it.
-- Which items each unit makes is set per item (inv_items.made_at). A finished item stays at the unit only when it is
-- marked as made there; otherwise it still goes into Qurain as before, so restaurants' orders keep matching the stock.

alter table public.branches add column if not exists production_unit boolean not null default false;
alter table public.inv_items add column if not exists made_at uuid references public.branches(id);
alter table public.prod_runs add column if not exists raw_branch_id uuid references public.branches(id);
alter table public.prod_run_outputs add column if not exists dest_branch_id uuid references public.branches(id);
update public.prod_runs set raw_branch_id = site_branch_id where raw_branch_id is null;
update public.branches set production_unit = true
 where id in ('3c8b88ac-af1b-45ef-8e2c-31ad00cd1366' /* جويل */, '98933f65-be90-4131-8aa1-bf9eeff342e1' /* قسم الحلويات */);

create or replace function private.kitchen_id() returns uuid language sql stable security definer set search_path = public as $$
  select id from branches where is_central_kitchen order by created_at limit 1
$$;
-- where restaurants get an item from: the unit that makes it, else Qurain
create or replace function private.item_source(p_item uuid, p_branch uuid) returns uuid language sql stable security definer set search_path = public as $$
  select coalesce((select i.made_at from inv_items i join branches b on b.id = i.made_at
                    where i.id = p_item and b.production_unit and b.active and i.made_at <> p_branch), private.kitchen_id())
$$;
-- what a production unit may still order from Qurain (not raw food)
create or replace function private.unit_may_order(p_item uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select c.name in ('تغليف','تنظيف','قرطاسية','أدوات ومستلزمات العمل')
                     from inv_items i join inv_categories c on c.id = i.category_id where i.id = p_item), false)
$$;

-- managers set which unit makes an item (null = Qurain)
create or replace function public.set_item_made_at(p_item uuid, p_branch uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not private.has_perm('manage_inventory') then raise exception 'not allowed'; end if;
  if p_branch is not null and not exists (select 1 from branches where id = p_branch and production_unit) then
    raise exception 'المكان هذا مو وحدة تصنيع';
  end if;
  update inv_items set made_at = p_branch, updated_at = now() where id = p_item;
end $$;

-- ===== production: raw from Qurain at a production unit =====
create or replace function public.post_production(p_site uuid, p_output uuid, p_output_qty numeric, p_lines jsonb,
                                                  p_dest uuid default null, p_note text default null, p_confirm_short boolean default false)
returns json language plpgsql security definer set search_path = public as $$
declare v_me uuid := private.current_employee_id(); v_dest uuid; v_run uuid; x jsonb; v_item uuid; v_qty numeric; v_cost numeric;
        v_total numeric := 0; v_unit numeric; v_short text[] := '{}'; v_have numeric; v_f prod_formulas; v_std numeric;
        v_old_qty numeric; v_old_avg numeric; v_exp numeric; v_name text; n int := 0; v_raw uuid; v_is_unit boolean;
begin
  if not private.can_produce_at(p_site) then raise exception 'not allowed'; end if;
  if not exists (select 1 from branches where id = p_site and active and holds_stock) then raise exception 'مكان التصنيع غير صحيح'; end if;
  if coalesce(p_output_qty, 0) <= 0 then raise exception 'اكتب كمية الناتج'; end if;
  if not exists (select 1 from inv_items where id = p_output and active) then raise exception 'المنتج الناتج غير موجود أو موقوف'; end if;
  select production_unit into v_is_unit from branches where id = p_site;
  v_raw := case when v_is_unit then private.kitchen_id() else p_site end;
  v_dest := coalesce(p_dest, case when v_is_unit and (select made_at from inv_items where id = p_output) = p_site then p_site else private.kitchen_id() end);
  if not exists (select 1 from branches where id = v_dest and active and holds_stock) then raise exception 'مكان استلام الناتج غير صحيح'; end if;
  if jsonb_array_length(coalesce(p_lines, '[]')) = 0 then raise exception 'اكتب المواد الخام اللي انصرفت'; end if;
  for x in select * from jsonb_array_elements(p_lines) loop
    v_item := (x->>'item_id')::uuid; v_qty := coalesce((x->>'qty')::numeric, 0);
    if v_qty <= 0 then continue; end if;
    if v_item = p_output then raise exception 'المنتج الناتج ما ينفع يكون من المواد الخام'; end if;
    select coalesce(qty, 0) into v_have from stock_levels where branch_id = v_raw and item_id = v_item;
    if coalesce(v_have, 0) < v_qty then
      select name_ar into v_name from inv_items where id = v_item;
      v_short := v_short || (v_name || ' (الرصيد ' || trim(to_char(coalesce(v_have,0), 'FM999999990.###')) || ')');
    end if;
  end loop;
  if array_length(v_short, 1) > 0 and not p_confirm_short then
    raise exception 'SHORT: الرصيد في % أقل من اللي كتبته: %', (select name from branches where id = v_raw), array_to_string(v_short, '، ');
  end if;
  select * into v_f from prod_formulas where site_branch_id = p_site and output_item_id = p_output and active;
  insert into prod_runs(site_branch_id, dest_branch_id, raw_branch_id, output_item_id, output_qty, formula_id, note, short_confirmed, created_by)
  values (p_site, v_dest, v_raw, p_output, p_output_qty, v_f.id, nullif(trim(p_note),''), coalesce(array_length(v_short, 1), 0) > 0, v_me)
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
    values (v_raw, v_item, -v_qty, 'production_use', v_cost, 'production', v_run,
            'تصنيع في ' || (select name from branches where id = p_site) || ': ' || (select name_ar from inv_items where id = p_output), v_me);
    v_total := v_total + v_qty * v_cost; n := n + 1;
  end loop;
  if n = 0 then raise exception 'اكتب المواد الخام اللي انصرفت'; end if;
  if v_f.id is not null then
    select round(min(r.qty * v_f.batch_qty / l.qty), 3) into v_exp
      from prod_run_lines r join prod_formula_lines l on l.formula_id = v_f.id and l.item_id = r.item_id
     where r.run_id = v_run;
  end if;
  v_unit := round(v_total / p_output_qty, 4);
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
  return json_build_object('run_id', v_run, 'input_cost', round(v_total, 3), 'unit_cost', v_unit, 'expected_qty', v_exp,
                           'raw_from', (select name from branches where id = v_raw), 'stored_at', (select name from branches where id = v_dest));
end $$;

create or replace function public.post_production_multi(p_site uuid, p_outputs jsonb, p_lines jsonb,
                                                        p_dest uuid default null, p_note text default null, p_confirm_short boolean default false)
returns json language plpgsql security definer set search_path = public as $$
declare v_me uuid := private.current_employee_id(); v_dest uuid; v_run uuid; x jsonb; v_item uuid; v_qty numeric; v_cost numeric;
        v_total numeric := 0; v_unit numeric; v_short text[] := '{}'; v_have numeric; v_name text; n int := 0;
        v_out_total numeric := 0; v_first uuid; v_old_qty numeric; v_old_avg numeric; v_outs uuid[] := '{}'; v_names text;
        v_raw uuid; v_is_unit boolean; v_odest uuid; v_places text[] := '{}';
begin
  if not private.can_produce_at(p_site) then raise exception 'not allowed'; end if;
  if not exists (select 1 from branches where id = p_site and active and holds_stock) then raise exception 'مكان التصنيع غير صحيح'; end if;
  select production_unit into v_is_unit from branches where id = p_site;
  v_raw := case when v_is_unit then private.kitchen_id() else p_site end;
  v_dest := coalesce(p_dest, private.kitchen_id());
  if not exists (select 1 from branches where id = v_dest and active and holds_stock) then raise exception 'مكان استلام الناتج غير صحيح'; end if;

  for x in select * from jsonb_array_elements(coalesce(p_outputs, '[]')) loop
    v_item := (x->>'item_id')::uuid; v_qty := coalesce((x->>'qty')::numeric, 0);
    if v_qty <= 0 then raise exception 'اكتب كمية كل منتج طالع'; end if;
    if v_item = any(v_outs) then raise exception 'نفس المنتج مكرر في الناتج'; end if;
    if not exists (select 1 from inv_items where id = v_item and active) then raise exception 'المنتج الناتج غير موجود أو موقوف'; end if;
    v_outs := v_outs || v_item; v_out_total := v_out_total + v_qty;
    if v_first is null then v_first := v_item; end if;
  end loop;
  if v_first is null then raise exception 'اختار المنتج الطالع'; end if;

  if jsonb_array_length(coalesce(p_lines, '[]')) = 0 then raise exception 'اكتب المواد الخام اللي انصرفت'; end if;
  for x in select * from jsonb_array_elements(p_lines) loop
    v_item := (x->>'item_id')::uuid; v_qty := coalesce((x->>'qty')::numeric, 0);
    if v_qty <= 0 then continue; end if;
    if v_item = any(v_outs) then raise exception 'المنتج الناتج ما ينفع يكون من المواد الخام'; end if;
    select coalesce(qty, 0) into v_have from stock_levels where branch_id = v_raw and item_id = v_item;
    if coalesce(v_have, 0) < v_qty then
      select name_ar into v_name from inv_items where id = v_item;
      v_short := v_short || (v_name || ' (الرصيد ' || trim(to_char(coalesce(v_have,0), 'FM999999990.###')) || ')');
    end if;
  end loop;
  if array_length(v_short, 1) > 0 and not p_confirm_short then
    raise exception 'SHORT: الرصيد في % أقل من اللي كتبته: %', (select name from branches where id = v_raw), array_to_string(v_short, '، ');
  end if;

  select string_agg(i.name_ar, ' + ' order by array_position(v_outs, i.id)) into v_names from inv_items i where i.id = any(v_outs);
  insert into prod_runs(site_branch_id, dest_branch_id, raw_branch_id, output_item_id, output_qty, note, short_confirmed, created_by)
  values (p_site, v_dest, v_raw, v_first, v_out_total, nullif(trim(p_note),''), coalesce(array_length(v_short, 1), 0) > 0, v_me)
  returning id into v_run;

  for x in select * from jsonb_array_elements(p_lines) loop
    v_item := (x->>'item_id')::uuid; v_qty := coalesce((x->>'qty')::numeric, 0);
    if v_qty <= 0 then continue; end if;
    select coalesce(avg_cost, last_price, 0) into v_cost from inv_items where id = v_item;
    insert into prod_run_lines(run_id, item_id, qty, unit_cost) values (v_run, v_item, v_qty, v_cost)
    on conflict (run_id, item_id) do update set qty = prod_run_lines.qty + excluded.qty;
    insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,ref_type,ref_id,note,created_by)
    values (v_raw, v_item, -v_qty, 'production_use', v_cost, 'production', v_run,
            'تصنيع في ' || (select name from branches where id = p_site) || ': ' || v_names, v_me);
    v_total := v_total + v_qty * v_cost; n := n + 1;
  end loop;
  if n = 0 then raise exception 'اكتب المواد الخام اللي انصرفت'; end if;

  v_unit := round(v_total / v_out_total, 4);
  for x in select * from jsonb_array_elements(p_outputs) loop
    v_item := (x->>'item_id')::uuid; v_qty := (x->>'qty')::numeric;
    v_odest := case when p_dest is null and v_is_unit and (select made_at from inv_items where id = v_item) = p_site then p_site else v_dest end;
    v_places := v_places || (select name from branches where id = v_odest);
    insert into prod_run_outputs(run_id, item_id, qty, unit_cost, dest_branch_id) values (v_run, v_item, v_qty, v_unit, v_odest);
    select coalesce(sum(qty), 0) into v_old_qty from stock_levels where item_id = v_item;
    select avg_cost into v_old_avg from inv_items where id = v_item;
    if v_old_qty > 0 and v_old_avg is not null then
      update inv_items set avg_cost = round(greatest((v_old_qty * v_old_avg + v_qty * v_unit) / (v_old_qty + v_qty), 0), 4) where id = v_item;
    else
      update inv_items set avg_cost = v_unit where id = v_item;
    end if;
    insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,ref_type,ref_id,note,created_by)
    values (v_odest, v_item, v_qty, 'production_out', v_unit, 'production', v_run,
            'ناتج تصنيع من ' || (select name from branches where id = p_site), v_me);
  end loop;

  update prod_runs set input_cost = round(v_total, 3), unit_cost = v_unit where id = v_run;
  return json_build_object('run_id', v_run, 'input_cost', round(v_total, 3), 'unit_cost', v_unit, 'outputs', jsonb_array_length(p_outputs),
                           'raw_from', (select name from branches where id = v_raw),
                           'stored_at', (select string_agg(distinct p, ' و') from unnest(v_places) p));
end $$;

-- reverse: raw goes back where it was taken from
create or replace function public.reverse_production(p_run uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r prod_runs; v_me uuid := private.current_employee_id(); l prod_run_lines; o record; v_old_qty numeric; v_old_avg numeric;
        v_note text := 'إلغاء تصنيع' || coalesce(': ' || nullif(trim(p_note),''), '');
begin
  if not private.has_perm('manage_inventory') then raise exception 'not allowed'; end if;
  select * into r from prod_runs where id = p_run for update;
  if r.id is null then raise exception 'not found'; end if;
  if r.status <> 'posted' then raise exception 'العملية ملغية من قبل'; end if;
  for o in select item_id, qty, unit_cost, coalesce(dest_branch_id, r.dest_branch_id) dest from prod_run_outputs where run_id = r.id
           union all
           select r.output_item_id, r.output_qty, r.unit_cost, r.dest_branch_id where not exists (select 1 from prod_run_outputs where run_id = r.id) loop
    select coalesce(sum(qty), 0) into v_old_qty from stock_levels where item_id = o.item_id;
    select avg_cost into v_old_avg from inv_items where id = o.item_id;
    if v_old_qty - o.qty > 0 and v_old_avg is not null then
      update inv_items set avg_cost = round(greatest((v_old_qty * v_old_avg - o.qty * coalesce(o.unit_cost, 0)) / (v_old_qty - o.qty), 0), 4)
       where id = o.item_id;
    end if;
    insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,ref_type,ref_id,note,created_by)
    values (o.dest, o.item_id, -o.qty, 'production_out', o.unit_cost, 'production', r.id, v_note, v_me);
  end loop;
  for l in select * from prod_run_lines where run_id = r.id loop
    insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,ref_type,ref_id,note,created_by)
    values (coalesce(r.raw_branch_id, r.site_branch_id), l.item_id, l.qty, 'production_use', l.unit_cost, 'production', r.id, v_note, v_me);
  end loop;
  update prod_runs set status = 'reversed', reversed_by = v_me, reversed_at = now(), reverse_note = nullif(trim(p_note),'') where id = r.id;
end $$;

-- ===== branch orders: one cart -> one order per place (Qurain / Joel / Sweets) =====
create or replace function public.submit_branch_request(p_branch uuid, p_lines jsonb, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_me uuid := private.current_employee_id(); l jsonb; v_cur numeric; v_kitchen uuid := private.kitchen_id(); v_bname text;
        v_item uuid; v_on numeric; v_cost numeric; v_conf boolean; v_big text[] := '{}'; v_blocked text[] := '{}'; v_mode text;
        v_notyours text[] := '{}'; v_own text[] := '{}'; v_raw text[] := '{}'; v_is_unit boolean; v_src uuid; v_qty numeric;
        v_reqs jsonb := '{}'; v_main uuid; v_id uuid; v_keep jsonb := '[]'; k text; v_n int;
begin
  if not private.can_order_for(p_branch) then raise exception 'not allowed to order for this branch'; end if;
  if p_branch = v_kitchen then raise exception 'the central kitchen cannot order from itself'; end if;
  select production_unit into v_is_unit from branches where id = p_branch;
  -- check every line first
  for l in select * from jsonb_array_elements(p_lines) loop
    v_qty := greatest(coalesce((l->>'qty')::numeric,0),0);
    if v_qty <= 0 and (l->>'on_hand') is null then continue; end if;
    v_item := (l->>'item_id')::uuid; v_on := (l->>'on_hand')::numeric;
    select branch_order into v_mode from inv_items where id = v_item;
    if v_mode = 'hidden' then continue; end if;
    if not private.item_allowed_for(v_item, p_branch) then
      if v_qty > 0 then v_notyours := v_notyours || (select name_ar from inv_items where id = v_item); end if;
      continue;
    end if;
    if v_mode = 'paused' and v_qty > 0 then v_blocked := v_blocked || (select name_ar from inv_items where id = v_item); continue; end if;
    if v_qty > 0 and (select made_at from inv_items where id = v_item) = p_branch then
      v_own := v_own || (select name_ar from inv_items where id = v_item); continue;
    end if;
    v_src := private.item_source(v_item, p_branch);
    if v_qty > 0 and v_is_unit and v_src = v_kitchen and not private.unit_may_order(v_item) then
      v_raw := v_raw || (select name_ar from inv_items where id = v_item); continue;
    end if;
    v_conf := coalesce(nullif(l->>'confirmed_large','')::boolean, false);
    select coalesce(qty,0) into v_cur from stock_levels where branch_id = p_branch and item_id = v_item;
    v_cur := coalesce(v_cur, 0);
    select avg_cost into v_cost from inv_items where id = v_item;
    if v_on is not null and not v_conf and private.qty_suspect(v_on, v_cur, v_cost) then
      v_big := v_big || private.qty_suspect_msg(v_item, v_on, v_cur); continue;
    end if;
    v_keep := v_keep || jsonb_build_object('item_id', v_item, 'on_hand', v_on, 'qty', v_qty, 'note', nullif(l->>'note',''),
                                           'conf', v_conf, 'cur', v_cur, 'cost', v_cost, 'src', case when v_qty > 0 then v_src end);
  end loop;
  if array_length(v_notyours, 1) > 0 then raise exception 'الأصناف هذي مو متاحة لفرعكم: %. شيلها من الطلب', array_to_string(v_notyours, '، '); end if;
  if array_length(v_blocked, 1) > 0 then raise exception 'الأصناف هذي موقوفة مؤقتاً من المطبخ وما ينفع تنطلب الحين: %. شيلها من الطلب', array_to_string(v_blocked, '، '); end if;
  if array_length(v_own, 1) > 0 then raise exception 'الأصناف هذي تنصنع عندكم، ما تنطلب: %. شيلها من الطلب', array_to_string(v_own, '، '); end if;
  if array_length(v_raw, 1) > 0 then
    raise exception 'الخام ينخصم من القرين وقت التصنيع، فما ينطلب: %. سجّله في صفحة التصنيع بدال الطلب', array_to_string(v_raw, '، ');
  end if;
  if array_length(v_big, 1) > 0 then raise exception 'الموجود عندكم أكبر بكثير من الرصيد: %. غالباً مكتوب بالجرام بدل الكيلو. صلّحه أو أكّد إنه صحيح', array_to_string(v_big, '، '); end if;
  if not exists (select 1 from jsonb_array_elements(v_keep) e where (e->>'qty')::numeric > 0) then raise exception 'order has no quantities'; end if;

  -- one order per place; the Qurain one is the main one (it also carries count-only lines)
  for k in select z.s from (select distinct e->>'src' s from jsonb_array_elements(v_keep) e where e->>'src' is not null) z
           order by (z.s = v_kitchen::text) desc, z.s loop
    insert into branch_requests(branch_id, source_branch_id, note, created_by) values (p_branch, k::uuid, nullif(trim(p_note),''), v_me) returning id into v_id;
    v_reqs := v_reqs || jsonb_build_object(k, v_id);
    if v_main is null then v_main := v_id; end if;
  end loop;
  for l in select * from jsonb_array_elements(v_keep) loop
    v_id := coalesce((v_reqs->>(l->>'src'))::uuid, v_main);
    insert into branch_request_lines(request_id, item_id, on_hand, requested_qty, note, confirmed_large)
    values (v_id, (l->>'item_id')::uuid, (l->>'on_hand')::numeric, (l->>'qty')::numeric, l->>'note', (l->>'conf')::boolean);
    if (l->>'on_hand') is not null and (l->>'cur')::numeric <> (l->>'on_hand')::numeric then
      insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,ref_type,ref_id,note,created_by)
      values (p_branch, (l->>'item_id')::uuid, (l->>'on_hand')::numeric - (l->>'cur')::numeric, 'count_adjust', (l->>'cost')::numeric, 'branch_request', v_main,
              case when (l->>'conf')::boolean then 'جرد مع طلب التوريد (رقم كبير، تأكد)' else 'جرد مع طلب التوريد' end, v_me);
    end if;
  end loop;

  select name into v_bname from branches where id = p_branch;
  for k in select * from jsonb_object_keys(v_reqs) loop
    v_id := (v_reqs->>k)::uuid;
    select count(*) into v_n from branch_request_lines where request_id = v_id and requested_qty > 0;
    if k::uuid = v_kitchen then
      perform private.notify_perm('approve_branch_requests', 'طلب توريد جديد من ' || v_bname, v_n || ' صنف', '/inventory/orders/' || v_id);
    else
      insert into notifications(employee_id, title, body, link, for_hr)
      select e.id, 'طلب جديد من ' || v_bname, v_n || ' صنف من إنتاجكم', '/inventory/orders/' || v_id, false
        from employees e left join roles ro on ro.id = e.role_id
       where e.active and e.user_id is not null and e.branch_id = k::uuid and 'production_run' = any(coalesce(ro.permissions,'{}'));
    end if;
  end loop;
  delete from branch_order_drafts where branch_id = p_branch;
  return v_main;
end $$;

-- who may send an order: Qurain's approvers, or the staff of the production unit it is addressed to
create or replace function private.can_send_order(p_source uuid) returns boolean language sql stable security definer set search_path = public as $$
  select private.has_perm('approve_branch_requests')
      or (exists (select 1 from branches where id = p_source and production_unit) and private.can_produce_at(p_source))
$$;

create or replace function public.dispatch_branch_request(p_id uuid, p_lines jsonb, p_note text default null)
returns json language plpgsql security definer set search_path = public as $$
declare r branch_requests; l record; x jsonb; v_sent numeric; v_me uuid := private.current_employee_id(); n int := 0; v_total numeric := 0; v_cost numeric;
        v_conf boolean; v_big text[] := '{}';
begin
  select * into r from branch_requests where id = p_id for update;
  if r.id is null then raise exception 'not found'; end if;
  if not private.can_send_order(r.source_branch_id) then raise exception 'not allowed to approve branch requests'; end if;
  if r.status <> 'submitted' then raise exception 'request is not open'; end if;
  for l in select * from branch_request_lines where request_id = p_id loop
    x := null;
    select e into x from jsonb_array_elements(p_lines) e where (e->>'id')::uuid = l.id;
    v_sent := greatest(coalesce((x->>'sent_qty')::numeric, l.requested_qty), 0);
    v_conf := coalesce(nullif(x->>'confirmed_large','')::boolean, false);
    select avg_cost into v_cost from inv_items where id = l.item_id;
    if not v_conf and private.qty_suspect(v_sent, l.requested_qty, v_cost) then
      v_big := v_big || private.qty_suspect_msg(l.item_id, v_sent, l.requested_qty); continue;
    end if;
    update branch_request_lines set sent_qty = v_sent, unit_cost = v_cost where id = l.id;
    if v_sent > 0 then
      insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,ref_type,ref_id,note,created_by)
      values (r.source_branch_id, l.item_id, -v_sent, 'transfer_out', v_cost, 'branch_request', p_id,
              'صرف لفرع ' || (select name from branches where id = r.branch_id) || case when v_conf then ' (رقم كبير، تأكد)' else '' end, v_me);
      n := n + 1; v_total := v_total + v_sent * coalesce(v_cost,0);
    end if;
  end loop;
  if array_length(v_big, 1) > 0 then
    raise exception 'المرسل أكبر بكثير من المطلوب: %. غالباً مكتوب بالجرام بدل الكيلو. صلّحه أو أكّد إنه صحيح', array_to_string(v_big, '، ');
  end if;
  if n = 0 then raise exception 'nothing to send'; end if;
  update branch_requests set status = 'dispatched', dispatched_by = v_me, dispatched_at = now(), decision_note = nullif(trim(p_note),'') where id = p_id;
  insert into notifications(employee_id, title, body, link, for_hr)
  select e.id, 'طلب التوريد في الطريق', n || ' صنف من ' || (select name from branches where id = r.source_branch_id) || '. أكد الاستلام لما يوصل.', '/inventory/orders/' || p_id, false
  from employees e left join roles ro on ro.id = e.role_id
  where e.active and e.user_id is not null and e.branch_id = r.branch_id and 'branch_orders' = any(coalesce(ro.permissions,'{}'));
  return json_build_object('lines', n, 'value', round(v_total,3));
end $$;

create or replace function public.reject_branch_request(p_id uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r branch_requests;
begin
  select * into r from branch_requests where id = p_id for update;
  if r.id is null or not private.can_send_order(r.source_branch_id) then raise exception 'not allowed to approve branch requests'; end if;
  if r.status <> 'submitted' then raise exception 'request is not open'; end if;
  update branch_requests set status = 'rejected', dispatched_by = private.current_employee_id(), dispatched_at = now(), decision_note = nullif(trim(p_note),'') where id = p_id;
  insert into notifications(employee_id, title, body, link, for_hr)
  select e.id, 'انرفض طلب التوريد', coalesce(nullif(trim(p_note),''), 'راجع ' || (select name from branches where id = r.source_branch_id)), '/inventory/orders/' || p_id, false
  from employees e where e.id = r.created_by;
end $$;

create or replace function public.receive_branch_request(p_id uuid, p_lines jsonb, p_note text default null)
returns json language plpgsql security definer set search_path = public as $$
declare r branch_requests; l record; x jsonb; v_got numeric; v_me uuid := private.current_employee_id(); v_short text[] := '{}';
        v_conf boolean; v_big text[] := '{}'; v_src text;
begin
  select * into r from branch_requests where id = p_id for update;
  if r.id is null or not private.can_order_for(r.branch_id) then raise exception 'not allowed'; end if;
  if r.status <> 'dispatched' then raise exception 'request is not on the way'; end if;
  if v_me is not null and v_me = r.dispatched_by then
    raise exception 'اللي صرف الطلب ما يقدر يأكد استلامه. خلّ أحد من الفرع يأكد الاستلام';
  end if;
  select name into v_src from branches where id = r.source_branch_id;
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
              'استلام من ' || coalesce(v_src, 'المطبخ المركزي') || case when v_conf then ' (رقم كبير، تأكد)' else '' end, v_me);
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
end $$;

-- a branch editing an open order can only add items that come from the same place
create or replace function public.edit_branch_request(p_id uuid, p_lines jsonb, p_note text default null)
returns json language plpgsql security definer set search_path = public as $$
declare r branch_requests; v_me uuid := private.current_employee_id(); x jsonb; v_item uuid; v_qty numeric; v_old numeric;
        v_changes jsonb := '[]'::jsonb; v_txt text[] := '{}'; v_name text; v_unit text; v_blocked text[] := '{}'; v_bname text; l record; v_left int;
        v_other text[] := '{}'; v_is_unit boolean;
begin
  select * into r from branch_requests where id = p_id for update;
  if r.id is null or not private.can_order_for(r.branch_id) then raise exception 'not allowed'; end if;
  if r.status <> 'submitted' then raise exception 'المطبخ أرسل الطلب خلاص، ما ينفع يتعدل'; end if;
  select production_unit into v_is_unit from branches where id = r.branch_id;
  for x in select * from jsonb_array_elements(p_lines) loop
    v_item := (x->>'item_id')::uuid; v_qty := greatest(coalesce((x->>'qty')::numeric, 0), 0);
    v_old := null;
    select requested_qty into v_old from branch_request_lines where request_id = p_id and item_id = v_item;
    if v_old is not null and v_old = v_qty then continue; end if;
    select i.name_ar, u.name into v_name, v_unit from inv_items i left join inv_units u on u.id = i.unit_id where i.id = v_item;
    if v_qty > 0 and not private.branch_can_order_item(v_item, r.branch_id) and (v_old is null or v_qty > v_old) then
      v_blocked := v_blocked || v_name; continue;
    end if;
    if v_qty > 0 and v_old is null and (private.item_source(v_item, r.branch_id) <> r.source_branch_id
        or (v_is_unit and r.source_branch_id = private.kitchen_id() and not private.unit_may_order(v_item))) then
      v_other := v_other || v_name; continue;
    end if;
    if v_old is null then
      if v_qty = 0 then continue; end if;
      insert into branch_request_lines(request_id, item_id, requested_qty) values (p_id, v_item, v_qty);
      v_txt := v_txt || ('أضاف ' || v_name || ' ' || trim(to_char(v_qty, 'FM999999990.###')) || coalesce(' ' || v_unit, ''));
    elsif v_qty = 0 then
      delete from branch_request_lines where request_id = p_id and item_id = v_item;
      v_txt := v_txt || ('شال ' || v_name || ' (كان ' || trim(to_char(v_old, 'FM999999990.###')) || ')');
    else
      update branch_request_lines set requested_qty = v_qty where request_id = p_id and item_id = v_item;
      v_txt := v_txt || (v_name || ': ' || trim(to_char(v_old, 'FM999999990.###')) || ' ← ' || trim(to_char(v_qty, 'FM999999990.###')) || coalesce(' ' || v_unit, ''));
    end if;
    v_changes := v_changes || jsonb_build_object('item_id', v_item, 'name', v_name, 'unit', v_unit, 'old', v_old, 'new', v_qty);
  end loop;
  for l in select bl.item_id, bl.requested_qty, i.name_ar from branch_request_lines bl join inv_items i on i.id = bl.item_id
            where bl.request_id = p_id
              and not exists (select 1 from jsonb_array_elements(p_lines) e where (e->>'item_id')::uuid = bl.item_id) loop
    delete from branch_request_lines where request_id = p_id and item_id = l.item_id;
    v_txt := v_txt || ('شال ' || l.name_ar || ' (كان ' || trim(to_char(l.requested_qty, 'FM999999990.###')) || ')');
    v_changes := v_changes || jsonb_build_object('item_id', l.item_id, 'name', l.name_ar, 'old', l.requested_qty, 'new', 0);
  end loop;
  if array_length(v_blocked, 1) > 0 then
    raise exception 'الأصناف هذي موقوفة أو مو متاحة لفرعكم وما ينفع تنزاد: %', array_to_string(v_blocked, '، ');
  end if;
  if array_length(v_other, 1) > 0 then
    raise exception 'الأصناف هذي تيجي من مكان ثاني، اطلبها بطلب جديد: %', array_to_string(v_other, '، ');
  end if;
  select count(*) into v_left from branch_request_lines where request_id = p_id and requested_qty > 0;
  if v_left = 0 then raise exception 'الطلب صار فاضي. لو ما تبونه الغوه بدال ما تمسحون كل الأصناف'; end if;
  if p_note is not null and coalesce(trim(p_note),'') is distinct from coalesce(r.note,'') then
    update branch_requests set note = nullif(trim(p_note),'') where id = p_id;
    v_txt := v_txt || ('الملاحظة: ' || coalesce(nullif(trim(p_note),''), '(انمسحت)'));
    v_changes := v_changes || jsonb_build_object('note', nullif(trim(p_note),''), 'old_note', r.note);
  end if;
  if jsonb_array_length(v_changes) = 0 then return json_build_object('changes', 0); end if;
  update branch_requests set updated_at = now() where id = p_id;
  insert into branch_request_changes(request_id, changed_by, changes) values (p_id, v_me, v_changes);
  select name into v_bname from branches where id = r.branch_id;
  perform private.notify_perm('approve_branch_requests', 'فرع ' || v_bname || ' عدّل طلب التوريد',
    left(array_to_string(v_txt, '، '), 400), '/inventory/orders/' || p_id);
  return json_build_object('changes', jsonb_array_length(v_changes));
end $$;

-- production unit staff see the orders addressed to them
drop policy if exists "read requests sent to my unit" on public.branch_requests;
create policy "read requests sent to my unit" on public.branch_requests for select to authenticated
  using (exists (select 1 from branches b where b.id = source_branch_id and b.production_unit) and private.can_produce_at(source_branch_id));

revoke all on function public.set_item_made_at(uuid, uuid) from public, anon;
grant execute on function public.set_item_made_at(uuid, uuid) to authenticated;
