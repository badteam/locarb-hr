-- 2026-12-13 — صفحة «وصفات جديدة»: النوع صار اختياري (بدر: «مفيش حاجة إجباري»)
-- قبل: category NOT NULL default 'dessert' → وصفة بدون نوع كانت بتنحفظ «حلويات» (أو «وجبة رئيسية» من الصفحة القديمة).
-- بعد: category ممكن تكون فاضية (null)، والإشعارات تكتب «بدون نوع». الاسم والمكونات (أو صورة) باقيين مثل ما هم.
-- ما في مسح ولا تغيير لأي وصفة موجودة.
-- Applied by: Claude, with Badr's approval («شيله», 13 Dec 02:41Z)

alter table public.pastry_submissions alter column category drop default;
alter table public.pastry_submissions alter column category drop not null;

create or replace function private.pastry_notify()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare who text; kind text;
begin
  select full_name into who from employees where id = new.employee_id;
  kind := case new.category when 'dessert' then 'حلويات' when 'breakfast' then 'فطور' when 'salad' then 'سلطة' when 'main' then 'وجبة رئيسية' else 'بدون نوع' end;
  perform private.notify_perm('__owners_only__', 'وصفة جديدة (' || kind || '): ' || new.name,
    coalesce(who,'') || ' رفع وصفة جديدة بانتظار المراجعة.', 'https://locarbkw.com/my/pastry/');
  return new;
end $$;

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
    kind := case new.category when 'dessert' then 'حلويات' when 'breakfast' then 'فطور' when 'salad' then 'سلطة' when 'main' then 'وجبة رئيسية' else 'بدون نوع' end;
    perform private.notify_perm('__owners_only__', 'تعديل وصفة (' || kind || '): ' || new.name,
      coalesce(who, '') || ' عدّل وصفته (التعديل رقم ' || new.edit_count || ') وهي بانتظار المراجعة.', 'https://locarbkw.com/my/pastry/');
  end if;
  return new;
end $$;
revoke all on function private.pastry_before_update() from public, anon, authenticated;

create or replace trigger pastry_before_update before update on public.pastry_submissions
  for each row execute function private.pastry_before_update();

-- ROLLBACK:
-- update public.pastry_submissions set category = 'dessert' where category is null;  -- (needs owner approval: changes rows)
-- alter table public.pastry_submissions alter column category set default 'dessert';
-- alter table public.pastry_submissions alter column category set not null;
-- then re-run private.pastry_notify / private.pastry_before_update from 20261213_pastry_edit_yield.sql (old else-branch 'حلويات').
