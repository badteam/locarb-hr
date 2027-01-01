# Applied live 1 Jan 2027 ~19:20Z (Badr «شغلها وأحمد حامد بعد والملاك» in the shift-tasks thread)

- `20270101_shift_tasks_test.sql` + `20270101_shift_tasks_test_seed.sql` + `20270101_shift_tasks_test_grant.sql` → applied together as migration `20270101_shift_tasks_test` (one Allow).
  The evening templates were inserted as a copy of the morning ones (the seed file lists them twice with the same values); same 46 rows.
- Checked after applying, inside a rolled-back transaction: Manar's and Ahmed's sign-ins read the test day (20 tasks after 2 punches); mode 'live' refused for both; an ordinary staff sign-in refused.
- TEST ONLY: invented people and punches, no trigger on attendance, nothing sent to staff.
- Rollback: `20270101_shift_tasks_test_ROLLBACK.sql` (deletes only the test tables and their data); remove bucket `shift-tasks` by hand.
