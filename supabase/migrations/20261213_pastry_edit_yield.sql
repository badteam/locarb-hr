-- 2026-12-13 — صفحة «وصفات جديدة» (locarbkw.com/my/pastry)
-- 1) yield_info: أسئلة الكمية حسب النوع (حلويات: قطع + وزن القطعة، وجبة رئيسية: حصص + وزن الحصة بروتين/كارب/صوص ...)
-- 2) صاحب الوصفة (صلاحية pastry_submit: شادي، محمد راضي) يقدر يعدّل وصفته لين ما تنقبل.
--    التعديل يرجّع الحالة «وصلت · بانتظار المراجعة» ويبلّغ الملاك.
-- 3) سجل لكل تعديل على وصفة بعد إرسالها: pastry_submission_edits (قبل/بعد). ما في مسح لأي وصفة.
-- 4) قائمة لكل الوصفات للملاك واللي عندهم meals_edit (الإشعار كان يفتح الصفحة وما يبين فيها شي لهم).
-- Applied by: (pending Badr's approval)

-- ===== 1) new columns =====
alter table public.pastry_submissions
  add column if not exists yield_info jsonb,
  add column if not exists edit_count integer not null default 0,
  add column if not exists edited_at timestamptz;

alter table public.pastry_submissions
  add constraint pastry_submissions_yield_info_check
  check (yield_info is null or (jsonb_typeof(yield_info) = 'object' and octet_length(yield_info::text) <= 2000));

-- a new row starts with no edits
alter policy "pastry insert own" on public.pastry_submissions
  with check (private.has_perm('pastry_submit') and employee_id = private.current_employee_id()
              and status = 'new' and review is null and reviewed_at is null and reviewed_by is null
              and edit_count = 0 and edited_at is null);

-- ===== 3) edit log =====
create table if not exists public.pastry_submission_edits (
  id bigint generated always as identity primary key,
  submission_id uuid not null,            -- no FK on purpose: the log stays even if a row is ever removed
  edited_at timestamptz not null default now(),
  edited_by uuid,                          -- employees.id (null = system / SQL)
  edited_by_user uuid default auth.uid(),
  status_before text,
  status_after text,
  before jsonb not null,
  after jsonb not null
);
create index if not exists pastry_submission_edits_sub_idx on public.pastry_submission_edits (submission_id, edited_at desc);
alter table public.pastry_submission_edits enable row level security;
revoke all on public.pastry_submission_edits from anon, authenticated;
grant select on public.pastry_submission_edits to authenticated;
create policy "pastry edits read" on public.pastry_submission_edits for select to authenticated
  using (private.is_owner() or private.has_perm('meals_edit')
         or exists (select 1 from public.pastry_submissions s
                    where s.id = submission_id and s.employee_id = private.current_employee_id()));

-- ===== 2) the submitter may edit own recipe while it is not accepted =====
create policy "pastry edit own" on public.pastry_submissions for update to authenticated
  using (private.has_perm('pastry_submit') and employee_id = private.current_employee_id()
         and status in ('new', 'analyzed', 'rejected'))
  with check (private.has_perm('pastry_submit') and employee_id = private.current_employee_id());

create or replace function private.pastry_before_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  me uuid := private.current_employee_id();
  owner boolean := private.is_owner();
  sys boolean := auth.uid() is null;   -- SQL / service role (Claude review, edge functions): not limited
  reviewer boolean := sys or private.is_owner() or private.has_perm('meals_edit');
  is_sub boolean := me is not null and me = old.employee_id;
  changed boolean;
  who text; kind text;
begin
  if (new.employee_id, new.created_at) is distinct from (old.employee_id, old.created_at) and not (owner or sys) then
    raise exception 'ما ينفع تغيير صاحب الوصفة أو تاريخها';
  end if;

  changed := (new.category, new.name, new.ingredients, new.method, new.yield_note, new.yield_info, new.photos)
             is distinct from (old.category, old.name, old.ingredients, old.method, old.yield_note, old.yield_info, old.photos);

  if not reviewer then
    if (new.review, new.reviewed_at, new.reviewed_by) is distinct from (old.review, old.reviewed_at, old.reviewed_by) then
      raise exception 'المراجعة للإدارة بس';
    end if;
    if new.status is distinct from old.status and not changed then
      raise exception 'الحالة تغيّرها الإدارة بس';
    end if;
  end if;

  if not changed then
    new.edit_count := old.edit_count; new.edited_at := old.edited_at;
    return new;
  end if;

  if is_sub and not owner then
    if old.status in ('approved', 'moved') then
      raise exception 'الوصفة انقبلت وما تنعدل. كلّم الإدارة.';
    end if;
    new.status := 'new';   -- back to the review queue
  end if;

  new.edit_count := coalesce(old.edit_count, 0) + 1;
  new.edited_at := now();

  insert into public.pastry_submission_edits (submission_id, edited_by, status_before, status_after, before, after)
  values (old.id, me, old.status, new.status,
          jsonb_build_object('category', old.category, 'name', old.name, 'ingredients', old.ingredients, 'method', old.method,
                             'yield_note', old.yield_note, 'yield_info', old.yield_info, 'photos', to_jsonb(old.photos), 'review', old.review),
          jsonb_build_object('category', new.category, 'name', new.name, 'ingredients', new.ingredients, 'method', new.method,
                             'yield_note', new.yield_note, 'yield_info', new.yield_info, 'photos', to_jsonb(new.photos)));

  if is_sub and not owner then
    select full_name into who from employees where id = old.employee_id;
    kind := case new.category when 'breakfast' then 'فطور' when 'salad' then 'سلطة' when 'main' then 'وجبة رئيسية' else 'حلويات' end;
    perform private.notify_perm('__owners_only__', 'تعديل وصفة (' || kind || '): ' || new.name,
      coalesce(who, '') || ' عدّل وصفته (التعديل رقم ' || new.edit_count || ') وهي بانتظار المراجعة.', 'https://locarbkw.com/my/pastry/');
  end if;
  return new;
end $$;
revoke all on function private.pastry_before_update() from public, anon, authenticated;

create or replace trigger pastry_before_update before update on public.pastry_submissions
  for each row execute function private.pastry_before_update();

-- ===== 4) list + history for owners / meals_edit (employee names are not readable to them by RLS) =====
create or replace function public.pastry_all(p_limit int default 60)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (private.is_owner() or private.has_perm('meals_edit')) then raise exception 'not allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'name', s.name, 'category', s.category, 'status', s.status, 'created_at', s.created_at,
      'ingredients', s.ingredients, 'method', s.method, 'yield_note', s.yield_note, 'yield_info', s.yield_info,
      'photos', to_jsonb(s.photos), 'edit_count', s.edit_count, 'edited_at', s.edited_at, 'who', e.full_name) order by s.created_at desc)
    from (select * from pastry_submissions order by created_at desc limit least(greatest(coalesce(p_limit, 60), 1), 200)) s
    left join employees e on e.id = s.employee_id), '[]'::jsonb);
end $$;
revoke all on function public.pastry_all(int) from public, anon;
grant execute on function public.pastry_all(int) to authenticated;

create or replace function public.pastry_history(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (private.is_owner() or private.has_perm('meals_edit')
          or exists (select 1 from pastry_submissions where id = p_id and employee_id = private.current_employee_id())) then
    raise exception 'not allowed';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('at', x.edited_at, 'who', coalesce(e.full_name, 'النظام'),
      'status_before', x.status_before, 'status_after', x.status_after,
      'fields', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(x.after) k
                 where x.before -> k is distinct from x.after -> k)) order by x.edited_at desc)
    from pastry_submission_edits x left join employees e on e.id = x.edited_by where x.submission_id = p_id), '[]'::jsonb);
end $$;
revoke all on function public.pastry_history(uuid) from public, anon;
grant execute on function public.pastry_history(uuid) to authenticated;

-- permission label (what the owner sees when giving the permission)
update public.permission_catalog
   set label = 'وصفات جديدة: رفع أي وصفة (حلويات، فطور، سلطة، وجبة رئيسية) بالصور والمكونات، وتعديل وصفاته لين ما تنقبل (كل تعديل ينحفظ في السجل) — بدون مسح'
 where key = 'pastry_submit';

-- ROLLBACK:
-- drop trigger if exists pastry_before_update on public.pastry_submissions;
-- drop function if exists private.pastry_before_update();
-- drop policy if exists "pastry edit own" on public.pastry_submissions;
-- drop function if exists public.pastry_all(int); drop function if exists public.pastry_history(uuid);
-- alter policy "pastry insert own" on public.pastry_submissions with check (private.has_perm('pastry_submit') and employee_id = private.current_employee_id() and status = 'new' and review is null and reviewed_at is null and reviewed_by is null);
-- update public.permission_catalog set label = 'وصفات جديدة: رفع أي وصفة (حلويات، فطور، سلطة، وجبة رئيسية) بالصور والمكونات — إضافة فقط، بدون تعديل أو مسح' where key = 'pastry_submit';
-- Keep the edit log table and the new columns (they hold history). To remove them too (owner approval needed, data loss):
--   drop table public.pastry_submission_edits; alter table public.pastry_submissions drop constraint pastry_submissions_yield_info_check, drop column yield_info, drop column edit_count, drop column edited_at;
