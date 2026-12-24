-- Run after the fixture and 20261224_mcp_legal.sql on a local Postgres. Any failure stops with the line that failed.
do $$ declare r record; begin
  for r in select * from (values
    ('مدني 285010112345 انتهى', 'مدني [رقم محجوب] انتهى'), ('الرقم المدني: 2 85 01 01 12345.', 'الرقم المدني: [رقم محجوب].'),
    ('٢٨٥٠١٠١١٢٣٤٥', '[رقم محجوب]'), ('IBAN KW81 CBKU 0000 0000 0000 1234 5601 01', 'IBAN [رقم محجوب]'),
    ('جواز سفر رقم A1234567 صادر', 'جواز سفر رقم [رقم محجوب] صادر'), ('هاتف: 5550-0022', 'هاتف: [رقم محجوب]'), ('+965 55500022', '[رقم محجوب]'),
    ('رقم الحساب 0112-345-678', 'رقم الحساب [رقم محجوب]'), ('4111 1111 1111 1111', '[رقم محجوب]'), ('تاريخ الميلاد 1985-01-01', 'تاريخ الميلاد [تاريخ محجوب]'),
    -- must stay: court numbers, dates, amounts
    ('الرقم الآلي 260000003', 'الرقم الآلي 260000003'), ('القضية 54123456 جنح', 'القضية 54123456 جنح'), ('01 24123456', '01 24123456'),
    ('جلسة 2026-12-23 الساعة 09:30', 'جلسة 2026-12-23 الساعة 09:30'), ('مبلغ 12500.750 د.ك', 'مبلغ 12500.750 د.ك'), ('القضية رقم 8250/2025', 'القضية رقم 8250/2025')
  ) v(i, want) loop
    if private.legal_mask(r.i) is distinct from r.want then raise exception 'mask: % -> % (want %)', r.i, private.legal_mask(r.i), r.want; end if;
  end loop;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
do $$ declare j jsonb; begin
  j := public.mcp_legal_cases();
  assert jsonb_array_length(j->'cases') = 3 and j->'cases'->0->>'title' = 'قضية تجربة جديدة', 'owner list, newest first';
  assert j->'cases'->0->'last_event'->>'title' = 'جلسة أولى' and (j->'cases'->0->>'next_hearing')::date = current_date + 20, 'past hearing is not called next; the coming one comes from the events';
  assert jsonb_array_length(public.mcp_legal_cases(p_box => 'municipality')->'cases') = 1, 'box';
  assert jsonb_array_length(public.mcp_legal_cases(p_status => 'closed')->'cases') = 1, 'closed';
  assert jsonb_array_length(public.mcp_legal_cases(p_q => 'كلمة_نادرة')->'cases') = 1, 'search in papers';
  assert jsonb_array_length(public.mcp_legal_cases(p_q => 'مخالفه بلديه')->'cases') = 1, 'search ة/ه';
  j := public.mcp_legal_case('24123456');
  assert (j->>'found')::int = 1 and jsonb_array_length(j->'events') = 2 and jsonb_array_length(j->'owners_notes') = 1, 'one case';
  assert not (j->'papers'->0 ? 'text'), 'no text unless asked';
  j := public.mcp_legal_case('30000000-0000-4000-8000-000000000003', true);
  assert j->'papers'->0 ? 'text', 'text when asked';
  assert j::text !~ '285010112345|٢٨٥٠١٠١١٢٣٤٥|5550 0022|KW81', 'identifiers masked';
  assert j::text ~ '260000003', 'court number kept';
  assert public.mcp_legal_case('مخالفة')::text !~ '55500011', 'lawyer phone not returned';
  assert (public.mcp_legal_case('قضية')->>'found')::int = 2, 'several matches are listed';
  assert (public.mcp_legal_case('لا يوجد')->>'found')::int = 0, 'no match';
end $$;
-- a staff member, a former owner, and no login: nothing
do $$ declare u text; f text; n int := 0; begin
  foreach u in array array['10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003',''] loop
    perform set_config('request.jwt.claim.sub', u, true);
    foreach f in array array['select public.mcp_legal_cases()', 'select public.mcp_legal_case(''24123456'')'] loop
      begin execute f; raise exception 'LEAK % %', u, f; exception when insufficient_privilege then n := n + 1; end;
    end loop;
    assert (select count(*) from legal_cases) = 0, 'RLS';
  end loop;
  assert n = 6, 'six refusals';
end $$;
set role anon;
do $$ begin perform public.mcp_legal_cases(); raise exception 'LEAK anon'; exception when insufficient_privilege then null; end $$;
reset role;
select 'ALL PASS' result, (select count(*) from pg_proc where proname like 'mcp_legal%' and provolatile = 's' and not prosecdef) read_only_functions;
