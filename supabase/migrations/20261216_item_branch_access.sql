-- Item visibility per branch (Badr, 16 Dec 2026).
-- An item with rows here can be seen and ordered only by the listed branches.
-- An item with no rows stays as before (every branch, subject to branch_order open/paused/hidden).
-- Kitchen-side tools (dispatch, Excel import by the kitchen) are not limited.

create table if not exists public.inv_item_branch_access (
  item_id    uuid not null references public.inv_items(id) on delete cascade,
  branch_id  uuid not null references public.branches(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid references public.employees(id),
  primary key (item_id, branch_id)
);
create index if not exists inv_item_branch_access_branch on public.inv_item_branch_access(branch_id);
alter table public.inv_item_branch_access enable row level security;
drop policy if exists "read item access" on public.inv_item_branch_access;
create policy "read item access" on public.inv_item_branch_access for select to authenticated using (true);
revoke all on public.inv_item_branch_access from anon;
revoke insert, update, delete, truncate on public.inv_item_branch_access from authenticated;
grant select on public.inv_item_branch_access to authenticated;

-- can this branch see / order this item at all?
create or replace function private.item_allowed_for(p_item uuid, p_branch uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from inv_item_branch_access where item_id = p_item)
      or exists (select 1 from inv_item_branch_access where item_id = p_item and branch_id = p_branch)
$$;

-- open for ordering AND allowed for this branch (the old one-argument version stays for old callers)
create or replace function private.branch_can_order_item(p_item uuid, p_branch uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select private.branch_can_order_item(p_item) and private.item_allowed_for(p_item, p_branch)
$$;

-- set the branches for an item; an empty list = every branch again
create or replace function public.set_item_branch_access(p_item uuid, p_branches uuid[])
returns int language plpgsql security definer set search_path = public as $$
declare v_me uuid := private.current_employee_id(); n int;
begin
  if not private.has_perm('manage_inventory') then raise exception 'not allowed'; end if;
  if not exists (select 1 from inv_items where id = p_item) then raise exception 'item not found'; end if;
  if exists (select 1 from unnest(coalesce(p_branches, '{}')) b where not exists (select 1 from branches where id = b and not is_central_kitchen)) then
    raise exception 'فرع غير صحيح';
  end if;
  delete from inv_item_branch_access where item_id = p_item;
  insert into inv_item_branch_access(item_id, branch_id, created_by)
  select distinct p_item, b, v_me from unnest(coalesce(p_branches, '{}')) b;
  get diagnostics n = row_count;
  -- limited to some branches means those branches must see it: a kitchen-only (hidden) item becomes open for them
  if n > 0 then update inv_items set branch_order = 'open', branch_order_note = null where id = p_item and branch_order = 'hidden'; end if;
  return n;
end $$;
revoke all on function public.set_item_branch_access(uuid, uuid[]) from public, anon;
grant execute on function public.set_item_branch_access(uuid, uuid[]) to authenticated;

-- submit: a line for an item that is not allowed for this branch is refused (only a count with no quantity is skipped)
create or replace function public.submit_branch_request(p_branch uuid, p_lines jsonb, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_me uuid := private.current_employee_id(); l jsonb; v_cur numeric; v_kitchen uuid; v_bname text; n int := 0;
        v_item uuid; v_on numeric; v_cost numeric; v_conf boolean; v_big text[] := '{}'; v_blocked text[] := '{}'; v_mode text;
        v_notyours text[] := '{}';
begin
  if not private.can_order_for(p_branch) then raise exception 'not allowed to order for this branch'; end if;
  select id into v_kitchen from branches where is_central_kitchen limit 1;
  if p_branch = v_kitchen then raise exception 'the central kitchen cannot order from itself'; end if;
  insert into branch_requests(branch_id, source_branch_id, note, created_by) values (p_branch, v_kitchen, nullif(trim(p_note),''), v_me) returning id into v_id;
  for l in select * from jsonb_array_elements(p_lines) loop
    if coalesce((l->>'qty')::numeric,0) <= 0 and (l->>'on_hand') is null then continue; end if;
    v_item := (l->>'item_id')::uuid; v_on := (l->>'on_hand')::numeric;
    select branch_order into v_mode from inv_items where id = v_item;
    if v_mode = 'hidden' then continue; end if;
    if not private.item_allowed_for(v_item, p_branch) then
      if coalesce((l->>'qty')::numeric,0) > 0 then v_notyours := v_notyours || (select name_ar from inv_items where id = v_item); end if;
      continue;
    end if;
    if v_mode = 'paused' and coalesce((l->>'qty')::numeric,0) > 0 then
      v_blocked := v_blocked || (select name_ar from inv_items where id = v_item); continue;
    end if;
    v_conf := coalesce(nullif(l->>'confirmed_large','')::boolean, false);
    select coalesce(qty,0) into v_cur from stock_levels where branch_id = p_branch and item_id = v_item;
    v_cur := coalesce(v_cur, 0);
    select avg_cost into v_cost from inv_items where id = v_item;
    if v_on is not null and not v_conf and private.qty_suspect(v_on, v_cur, v_cost) then
      v_big := v_big || private.qty_suspect_msg(v_item, v_on, v_cur); continue;
    end if;
    insert into branch_request_lines(request_id, item_id, on_hand, requested_qty, note, confirmed_large)
    values (v_id, v_item, v_on, greatest(coalesce((l->>'qty')::numeric,0),0), nullif(l->>'note',''), v_conf);
    if v_on is not null and v_cur <> v_on then
      insert into stock_movements(branch_id,item_id,qty,kind,unit_cost,ref_type,ref_id,note,created_by)
      values (p_branch, v_item, v_on - v_cur, 'count_adjust', v_cost, 'branch_request', v_id,
              case when v_conf then 'جرد مع طلب التوريد (رقم كبير، تأكد)' else 'جرد مع طلب التوريد' end, v_me);
    end if;
    if coalesce((l->>'qty')::numeric,0) > 0 then n := n + 1; end if;
  end loop;
  if array_length(v_notyours, 1) > 0 then
    raise exception 'الأصناف هذي مو متاحة لفرعكم: %. شيلها من الطلب', array_to_string(v_notyours, '، ');
  end if;
  if array_length(v_blocked, 1) > 0 then
    raise exception 'الأصناف هذي موقوفة مؤقتاً من المطبخ وما ينفع تنطلب الحين: %. شيلها من الطلب', array_to_string(v_blocked, '، ');
  end if;
  if array_length(v_big, 1) > 0 then
    raise exception 'الموجود عندكم أكبر بكثير من الرصيد: %. غالباً مكتوب بالجرام بدل الكيلو. صلّحه أو أكّد إنه صحيح', array_to_string(v_big, '، ');
  end if;
  if n = 0 then raise exception 'order has no quantities'; end if;
  select name into v_bname from branches where id = p_branch;
  perform private.notify_perm('approve_branch_requests', 'طلب توريد جديد من ' || v_bname, n || ' صنف', '/inventory/orders/' || v_id);
  delete from branch_order_drafts where branch_id = p_branch; return v_id;
end $$;
revoke all on function public.submit_branch_request(uuid, jsonb, text) from public, anon;
grant execute on function public.submit_branch_request(uuid, jsonb, text) to authenticated;

-- edit: adding or raising an item that is paused OR not allowed for this branch is refused
create or replace function public.edit_branch_request(p_id uuid, p_lines jsonb, p_note text default null)
returns json language plpgsql security definer set search_path = public as $$
declare r branch_requests; v_me uuid := private.current_employee_id(); x jsonb; v_item uuid; v_qty numeric; v_old numeric;
        v_changes jsonb := '[]'::jsonb; v_txt text[] := '{}'; v_name text; v_unit text; v_blocked text[] := '{}'; v_bname text; l record; v_left int;
begin
  select * into r from branch_requests where id = p_id for update;
  if r.id is null or not private.can_order_for(r.branch_id) then raise exception 'not allowed'; end if;
  if r.status <> 'submitted' then raise exception 'المطبخ أرسل الطلب خلاص، ما ينفع يتعدل'; end if;

  for x in select * from jsonb_array_elements(p_lines) loop
    v_item := (x->>'item_id')::uuid; v_qty := greatest(coalesce((x->>'qty')::numeric, 0), 0);
    v_old := null;
    select requested_qty into v_old from branch_request_lines where request_id = p_id and item_id = v_item;
    if v_old is not null and v_old = v_qty then continue; end if;
    select i.name_ar, u.name into v_name, v_unit from inv_items i left join inv_units u on u.id = i.unit_id where i.id = v_item;
    if v_qty > 0 and not private.branch_can_order_item(v_item, r.branch_id) and (v_old is null or v_qty > v_old) then
      v_blocked := v_blocked || v_name; continue;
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
revoke all on function public.edit_branch_request(uuid, jsonb, text) from public, anon;
grant execute on function public.edit_branch_request(uuid, jsonb, text) to authenticated;
