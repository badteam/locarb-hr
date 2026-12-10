-- A management popup (notifications.params.image_path) may show one featured employee photo.
-- Recipients can read exactly that photo, nothing else in profile-pics. Badr, 10 Dec 2026.
drop policy if exists "pics read featured" on storage.objects;
create policy "pics read featured" on storage.objects for select to authenticated
  using (bucket_id = 'profile-pics' and exists (
    select 1 from public.notifications n
     where n.employee_id = private.current_employee_id()
       and n.params->>'image_path' = storage.objects.name));
