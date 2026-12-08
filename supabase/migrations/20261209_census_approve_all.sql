-- Badr asked on 2026-12-09 to approve every pending equipment census entry (all branches) so the
-- equipment list, maintenance and fault reports can use them. Same steps as census_review(..., 'approve'),
-- done in one go and recorded as reviewed by Badr. Data only, no schema change. Nothing is deleted.
do $$
declare c record; eid uuid; badr uuid := '647fed4b-0b60-4513-85ed-248632e6ffbf';
begin
  for c in select * from equipment_census where status = 'pending' order by created_at loop
    insert into equipment(branch_id, kind, name, station, location_note, brand, model, serial_no, photo_path, plate_path, created_by, notes)
    values (c.branch_id, c.kind, coalesce(nullif(btrim(c.name), ''), c.kind), c.station, c.location_note, c.brand, c.model,
            c.serial_no, c.photo_path, c.plate_path, badr, 'من الحصر')
    returning id into eid;
    update equipment_census set status = 'approved', equipment_id = eid, reviewed_by = badr, reviewed_at = now(),
           review_note = 'اعتماد جماعي بطلب بدر' where id = c.id;
  end loop;
end $$;
