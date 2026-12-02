-- Owner rule: no Egyptian wording anywhere. Text-only edits of user-facing strings
-- (alerts, notifications, error messages, notes). No logic, conditions or compared
-- strings change. Each function is backed up into private.fn_backups first, then
-- its live definition is rewritten with plain text replacements; the block stops
-- if an expected old text is missing (so it can never apply half-way).

do $mig$
declare
  r record; d text; o text; i int;
  edits constant jsonb := jsonb_build_array(
    jsonb_build_array('private.vacuum_alert_notify()', 'اتلغى', 'انلغى'),
    jsonb_build_array('private.vacuum_alert_notify()', 'مش نفس', 'مو نفس'),
    jsonb_build_array('private.equipment_remind()', 'لسه ما انحلّت', 'للحين ما انحلّت'),
    jsonb_build_array('private.equipment_report_alert()', ' بايظة''', ' خربانة'''),
    jsonb_build_array('public.edit_branch_request(uuid,jsonb,text)', 'الأصناف دي', 'الأصناف هذي'),
    jsonb_build_array('public.submit_branch_request(uuid,jsonb,text)', 'الأصناف دي', 'الأصناف هذي'),
    jsonb_build_array('public.submit_branch_request(uuid,jsonb,text)', 'رقم كبير، اتأكد', 'رقم كبير، تأكد'),
    jsonb_build_array('public.dispatch_branch_request(uuid,jsonb,text)', 'رقم كبير، اتأكد', 'رقم كبير، تأكد'),
    jsonb_build_array('public.finish_stock_count(uuid,jsonb,text,text)', 'رقم كبير، اتأكد', 'رقم كبير، تأكد'),
    jsonb_build_array('public.my_badges()', 'محتاج تصوير تاني', 'يبيله تصوير مرة ثانية'),
    jsonb_build_array('public.sanad_set_admin_key(text,text)', 'ده مفتاح Admin مش مفتاح عادي', 'هذا مفتاح Admin مو مفتاح عادي'),
    jsonb_build_array('public.sanad_clear_admin_key(text)', 'اتشال مفتاح Admin', 'انشال مفتاح Admin'),
    jsonb_build_array('public.sanad_billing_store(text,jsonb,text)', ' امبارح $', ' أمس $'),
    jsonb_build_array('public.bot_lookup(text,text)', 'مش من هنا', 'مو من هني')
  );
  fns text[];
begin
  select array_agg(distinct e->>0) into fns from jsonb_array_elements(edits) e;
  foreach o in array fns loop
    d := pg_get_functiondef(o::regprocedure);
    insert into private.fn_backups(name, def) values (o || ' @lang_01', d);
    for i in 0 .. jsonb_array_length(edits) - 1 loop
      if edits->i->>0 = o then
        if position(edits->i->>1 in d) = 0 then
          raise exception 'lang_01: text "%" not found in %', edits->i->>1, o;
        end if;
        d := replace(d, edits->i->>1, edits->i->>2);
      end if;
    end loop;
    execute d;
  end loop;
end $mig$;
