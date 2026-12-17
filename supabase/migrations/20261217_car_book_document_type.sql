-- Applied 17 Dec 2026 (Badr). A place to upload car registration books, and two wrong records archived (nothing deleted).
-- Staff names are left out of git on purpose: the records are named by id here.
insert into public.document_types (name, scope, default_remind_days, sort_order, required)
values ('دفتر سيارة', 'branch', 30, 45, false) on conflict (name) do nothing;

-- licence line with no photo and no number, for a kitchen employee who has no driving licence (delegate confirmed)
update public.employee_documents set archived = true where id = '4475c741-5714-4118-985b-b5f64931c153';

-- Sabah Al Salem space-use licence uploaded twice: the copy that replaced the old licence stays
update public.branch_documents set archived = true where id = 'd825926f-1d1f-4d35-9bba-0100c11e3b00';

-- ROLLBACK:
-- update public.employee_documents set archived = false where id = '4475c741-5714-4118-985b-b5f64931c153';
-- update public.branch_documents set archived = false where id = 'd825926f-1d1f-4d35-9bba-0100c11e3b00';
-- delete from public.document_types where name = 'دفتر سيارة'; -- only while no document uses it
