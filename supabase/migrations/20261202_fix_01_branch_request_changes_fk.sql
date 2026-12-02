-- The order page asks for the change history with the editor's name (employees:changed_by(full_name)).
-- There was no link from changed_by to employees, so every request failed (400) and the history never showed.
-- Adding only: all existing rows already point to real employees.
alter table public.branch_request_changes
  add constraint branch_request_changes_changed_by_fkey
  foreign key (changed_by) references public.employees(id) on delete set null;
notify pgrst, 'reload schema';
