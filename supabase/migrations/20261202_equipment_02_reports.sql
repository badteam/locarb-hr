-- Equipment breakdown reports: staff report (photo + text), alerts go out at once:
--   in-app + phone push to owners, anyone with equipment_alerts (HR, maintenance), and that branch's manager;
--   owners' Telegram group (topic التشغيل); WhatsApp to the unit's technician via the equipment-alert function.
-- Urgent = cold equipment broken (food at risk): reminder if still open after 2 hours.

alter table public.equipment_reports add column if not exists reminded_at timestamptz;

create or replace function private.equipment_kind_ar(k text) returns text language sql immutable as $$
  select case k when 'fridge' then 'ثلاجة' when 'freezer' then 'فريزر' when 'chiller' then 'تشيلر أرضي' when 'grill' then 'جريل'
    when 'charcoal' then 'شوّاية فحم' when 'oven' then 'فرن حراري' when 'micro' then 'مايكرويف' else 'جهاز' end
$$;

create or replace function public.equipment_report(p_equipment uuid, p_kind text, p_text text default null, p_photos text[] default '{}')
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare me employees; q equipment; rid uuid; urg boolean; txt text := nullif(btrim(coalesce(p_text, '')), '');
begin
  select * into me from employees where user_id = auth.uid() and active;
  if me.id is null then raise exception 'not allowed'; end if;
  select * into q from equipment where id = p_equipment and active;
  if q.id is null then raise exception 'equipment not found'; end if;
  if not (private.perm_on_branch('manage_equipment', q.branch_id) or private.perm_on_branch('equipment_alerts', q.branch_id)
          or private.has_perm('equipment_report') or (me.is_branch_manager and me.branch_id = q.branch_id)) then
    raise exception 'not allowed';
  end if;
  if p_kind not in ('broken','issue','missing') then raise exception 'bad kind'; end if;
  if txt is not null and length(txt) > 1000 then txt := left(txt, 1000); end if;

  -- the same problem reported again within 2 hours: add to it instead of a second alert
  select id into rid from equipment_reports
   where equipment_id = q.id and kind = p_kind and status in ('open','repair') and reported_at > now() - interval '2 hours'
   order by reported_at desc limit 1;
  if rid is not null then
    update equipment_reports set photo_paths = photo_paths || coalesce(p_photos, '{}'),
           description = case when txt is null then description else concat_ws(E'\n', description, txt) end, updated_at = now()
     where id = rid;
    insert into equipment_events(equipment_id, report_id, kind, note, by_employee) values (q.id, rid, 'reported_again', txt, me.id);
    return rid;
  end if;

  urg := p_kind = 'broken' and q.kind in ('fridge','freezer','chiller');
  insert into equipment_reports(equipment_id, branch_id, kind, description, photo_paths, urgent, reported_by)
  values (q.id, q.branch_id, p_kind, txt, coalesce(p_photos, '{}'), urg, me.id) returning id into rid;
  update equipment set status = case when p_kind = 'broken' then 'broken' when status = 'ok' then 'issue' else status end where id = q.id;
  insert into equipment_events(equipment_id, report_id, kind, note, by_employee) values (q.id, rid, 'reported', concat_ws(': ', p_kind, txt), me.id);
  return rid;
end $$;
revoke all on function public.equipment_report(uuid, text, text, text[]) from public, anon;
grant execute on function public.equipment_report(uuid, text, text, text[]) to authenticated;

-- management: repair / fixed / closed (closed = not a real problem)
create or replace function public.equipment_report_update(p_id uuid, p_status text, p_cost numeric default null, p_vendor text default null, p_notes text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := private.current_employee_id(); r equipment_reports; q equipment; still int;
begin
  select * into r from equipment_reports where id = p_id;
  if r.id is null then raise exception 'not found'; end if;
  if not (private.perm_on_branch('manage_equipment', r.branch_id) or private.perm_on_branch('equipment_alerts', r.branch_id)) then raise exception 'not allowed'; end if;
  if p_status not in ('open','repair','fixed','closed') then raise exception 'bad status'; end if;
  select * into q from equipment where id = r.equipment_id;
  update equipment_reports set status = p_status, updated_at = now(),
         fixed_at = case when p_status = 'fixed' then coalesce(fixed_at, now()) else fixed_at end,
         fix_cost = coalesce(p_cost, fix_cost), fix_vendor = coalesce(nullif(btrim(p_vendor), ''), fix_vendor),
         fix_notes = coalesce(nullif(btrim(p_notes), ''), fix_notes),
         closed_by = case when p_status in ('fixed','closed') then me else closed_by end
   where id = p_id;
  select count(*) into still from equipment_reports where equipment_id = q.id and status in ('open','repair');
  update equipment set status = case
      when p_status = 'repair' then 'repair'
      when still = 0 then 'ok'
      when exists (select 1 from equipment_reports where equipment_id = q.id and status in ('open','repair') and kind = 'broken') then 'broken'
      else 'issue' end
   where id = q.id and status <> 'retired';
  insert into equipment_events(equipment_id, report_id, kind, note, by_employee)
  values (q.id, p_id, p_status, concat_ws(' · ', case when p_cost is not null then p_cost::text || ' د.ك' end, nullif(btrim(p_vendor), ''), nullif(btrim(p_notes), '')), me);
  if p_status = 'fixed' and r.reported_by is not null and r.reported_by is distinct from me then
    insert into notifications(employee_id, title, body, link)
    values (r.reported_by, '✅ ' || private.equipment_kind_ar(q.kind) || ' ' || q.code || ' اتصلّح', coalesce(nullif(btrim(p_notes), ''), 'شكراً على التبليغ'), '/equipment/reports/' || p_id);
  end if;
end $$;
revoke all on function public.equipment_report_update(uuid, text, numeric, text, text) from public, anon;
grant execute on function public.equipment_report_update(uuid, text, numeric, text, text) to authenticated;

-- branch confirms the food was moved out of a broken fridge
create or replace function public.equipment_food_moved(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me employees; r equipment_reports;
begin
  select * into me from employees where user_id = auth.uid() and active;
  select * into r from equipment_reports where id = p_id;
  if me.id is null or r.id is null then raise exception 'not allowed'; end if;
  if not (private.equipment_can_see(r.branch_id) or r.reported_by = me.id) then raise exception 'not allowed'; end if;
  update equipment_reports set food_moved_at = coalesce(food_moved_at, now()), food_moved_by = coalesce(food_moved_by, me.id), updated_at = now() where id = p_id;
  insert into equipment_events(equipment_id, report_id, kind, by_employee) values (r.equipment_id, p_id, 'food_moved', me.id);
end $$;
revoke all on function public.equipment_food_moved(uuid) from public, anon;
grant execute on function public.equipment_food_moved(uuid) to authenticated;

-- log new units
create or replace function private.equipment_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into equipment_events(equipment_id, kind, note, by_employee) values (new.id, 'created', new.code, private.current_employee_id());
  return null;
end $$;
drop trigger if exists equipment_created on public.equipment;
create trigger equipment_created after insert on public.equipment for each row execute function private.equipment_created();

-- alerts for a new report
create or replace function private.equipment_report_alert() returns trigger
language plpgsql security definer set search_path = public, private, pg_temp as $$
declare q equipment; b branches; who text; t text; body text; link text; pid bigint; tok text;
begin
  select * into q from equipment where id = new.equipment_id;
  select * into b from branches where id = new.branch_id;
  select full_name into who from employees where id = new.reported_by;
  t := case new.kind
         when 'broken' then case when new.urgent then '🚨 ' else '⚠️ ' end || private.equipment_kind_ar(q.kind) || ' ' || q.code || ' بايظة'
         when 'issue' then '⚠️ ' || private.equipment_kind_ar(q.kind) || ' ' || q.code || ' فيها مشكلة'
         else '🧰 ' || private.equipment_kind_ar(q.kind) || ' ' || q.code || ' ناقصها شي' end || ' — ' || b.name;
  body := concat_ws(' · ', new.description, 'بلّغ: ' || coalesce(who, '—'), case when new.urgent then 'الأكل اللي جواها لازم ينتقل' end);
  link := '/equipment/reports/' || new.id;

  insert into notifications(employee_id, title, body, link)
  select e.id, t, body, link
    from employees e left join roles r on r.id = e.role_id
   where e.active and e.id is distinct from new.reported_by
     and (e.app_role = 'admin' or 'equipment_alerts' = any(coalesce(r.permissions, '{}'))
          or (e.is_branch_manager and e.branch_id = new.branch_id));

  begin  -- owners' Telegram group, topic التشغيل
    insert into private.tg_notify_parts(thread, body) values (9, t || E'\n' || body || E'\nhttps://badteam.github.io/locarb-hr' || link) returning id into pid;
    perform private.tg_send_part(pid);
  exception when others then null; end;

  begin  -- WhatsApp to the technician (+ Arabic translation of the text)
    select value into tok from private.app_secrets where key = 'equipment_alert_token';
    if tok is not null then
      perform net.http_post(url := 'https://kuvccaqlyyskuvwoykbs.supabase.co/functions/v1/equipment-alert',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-equip-token', tok),
        body := jsonb_build_object('report', new.id), timeout_milliseconds := 30000);
    end if;
  exception when others then null; end;
  return null;
end $$;
drop trigger if exists equipment_report_alert on public.equipment_reports;
create trigger equipment_report_alert after insert on public.equipment_reports for each row execute function private.equipment_report_alert();

-- urgent reports still open after 2 hours: remind once
create or replace function private.equipment_remind() returns void
language plpgsql security definer set search_path = public, private as $$
declare r record;
begin
  for r in select x.*, q.code, q.kind qk, b.name bname from equipment_reports x join equipment q on q.id = x.equipment_id join branches b on b.id = x.branch_id
            where x.urgent and x.status = 'open' and x.reminded_at is null and x.reported_at < now() - interval '2 hours' loop
    insert into notifications(employee_id, title, body, link)
    select e.id, '⏰ لسه ما انحلّت: ' || private.equipment_kind_ar(r.qk) || ' ' || r.code || ' — ' || r.bname,
           'البلاغ مفتوح من ساعتين' || case when r.food_moved_at is null then ' · الفرع ما أكّد نقل الأكل' else '' end, '/equipment/reports/' || r.id
      from employees e left join roles ro on ro.id = e.role_id
     where e.active and (e.app_role = 'admin' or 'equipment_alerts' = any(coalesce(ro.permissions, '{}')) or (e.is_branch_manager and e.branch_id = r.branch_id));
    update equipment_reports set reminded_at = now() where id = r.id;
  end loop;
end $$;
do $$ begin
  perform cron.unschedule('equipment-remind') where exists (select 1 from cron.job where jobname = 'equipment-remind');
  perform cron.schedule('equipment-remind', '*/15 * * * *', 'select private.equipment_remind()');
end $$;
