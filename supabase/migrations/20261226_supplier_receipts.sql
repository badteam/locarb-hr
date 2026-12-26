-- 24 Dec 2026 — supplier payment receipts (link or bank transfer), asked by Abdullah Al-Failakawi, trial approved by Badr («ابدأ على نسخة تجربة»).
-- Live on 26 Dec 2026 («نزلها»). A receipt is filed once and spread over one or more payments:
--   first on payments already recorded without a receipt (they are only given the paper, no money moves),
--   then on open invoices (a new payment for each, so refresh_payment_status closes them as it does today),
--   and what is left can go on account.
-- The screen proposes, a person confirms, and receipt_save checks everything again under a lock.

-- "link" (payment link) next to the methods that exist today
alter table public.supplier_payments drop constraint supplier_payments_method_check;
alter table public.supplier_payments add constraint supplier_payments_method_check check (method in ('cash', 'transfer', 'cheque', 'knet', 'link', 'other'));

-- the same reference however it was typed or read: letters and digits only, one case
create function private.fold_ref(p text) returns text language sql immutable set search_path = '' as $$
  select nullif(lower(regexp_replace(translate(coalesce(p, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '[^0-9A-Za-z]', '', 'g')), '') $$;

create table public.supplier_receipts (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers(id),
  amount numeric(12,3) not null check (amount > 0),
  paid_at date not null,
  method text not null check (method in ('cash', 'transfer', 'cheque', 'knet', 'link', 'other')),
  reference text,
  payee_name text,                          -- as printed; the next receipt with this name finds its supplier
  file_path text not null,
  file_hash text not null,                  -- of the file as it was uploaded: the same file is never filed twice
  note text,
  split jsonb not null default '[]',        -- what it was spread over; stays readable after an undo
  created_by uuid references public.employees(id),
  created_at timestamptz not null default now(),
  voided_at timestamptz, voided_by uuid references public.employees(id), void_reason text
);
create unique index supplier_receipts_file on public.supplier_receipts(file_hash) where voided_at is null;
create index supplier_receipts_supplier on public.supplier_receipts(supplier_id, paid_at desc);
create index supplier_receipts_ref on public.supplier_receipts(private.fold_ref(reference)) where voided_at is null;
alter table public.supplier_receipts enable row level security;
revoke all on public.supplier_receipts from public, anon, authenticated;
grant select on public.supplier_receipts to authenticated;     -- written only by the functions below
create policy "receipts read" on public.supplier_receipts for select to authenticated
  using (private.has_perm('supplier_payments') or private.has_perm('approve_purchases') or private.has_perm('view_reports'));

alter table public.supplier_payments add column receipt_id uuid references public.supplier_receipts(id),
  add column from_receipt boolean not null default false;       -- true: this payment was created by filing the receipt
create index supplier_payments_receipt on public.supplier_payments(receipt_id) where receipt_id is not null;

-- what the screen needs to propose a match. Reads only.
create function public.receipt_lookup(p_supplier uuid, p_amount numeric, p_date date, p_reference text, p_hash text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_ref text := coalesce(private.fold_ref(p_reference), '');
begin
  if not private.has_perm('supplier_payments') then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    -- certain: the same file, or the same reference with the same amount. The money was already counted.
    'duplicate', (select jsonb_build_object('id', r.id, 'supplier', s.name, 'amount', r.amount, 'paid_at', r.paid_at, 'filed_at', r.created_at, 'by', e.full_name)
        from supplier_receipts r join suppliers s on s.id = r.supplier_id left join employees e on e.id = r.created_by
       where r.voided_at is null and (r.file_hash = p_hash or (length(v_ref) >= 4 and coalesce(private.fold_ref(r.reference), '') = v_ref and r.amount = p_amount)) limit 1),
    -- only looks alike: the person decides
    'similar', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'supplier', s.name, 'amount', r.amount, 'paid_at', r.paid_at, 'reference', r.reference) order by r.paid_at desc), '[]')
        from supplier_receipts r join suppliers s on s.id = r.supplier_id
       where r.voided_at is null and r.file_hash <> p_hash
         and not (length(v_ref) >= 4 and coalesce(private.fold_ref(r.reference), '') = v_ref and r.amount = p_amount)
         and ((length(v_ref) >= 4 and coalesce(private.fold_ref(r.reference), '') = v_ref)
              or (r.supplier_id = p_supplier and r.amount = p_amount and abs(r.paid_at - p_date) <= 3)))
      -- a payment entered by hand that already carries its photo
      || (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'supplier', s.name, 'amount', p.amount, 'paid_at', p.paid_at, 'reference', p.note)), '[]')
        from supplier_payments p join suppliers s on s.id = p.supplier_id
       where p.supplier_id = p_supplier and p.receipt_id is null and p.receipt_path is not null and p.amount = p_amount and abs(p.paid_at - p_date) <= 3),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'amount', p.amount, 'paid_at', p.paid_at, 'method', p.method, 'note', p.note,
          'invoice_id', i.id, 'invoice_no', i.invoice_no, 'invoice_date', coalesce(i.invoice_date, i.created_at::date))
          order by p.paid_at, coalesce(i.invoice_date, i.created_at::date), p.created_at, p.id), '[]')
        from supplier_payments p left join purchase_invoices i on i.id = p.invoice_id
       where p.supplier_id = p_supplier and p.receipt_path is null and p.receipt_id is null),
    'open', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'invoice_no', i.invoice_no, 'date', coalesce(i.invoice_date, i.created_at::date), 'dated', i.invoice_date is not null,
          'due_date', i.due_date, 'total', i.total_due, 'left', i.total_due - i.paid_amount) order by coalesce(i.invoice_date, i.created_at::date), i.created_at, i.id), '[]')
        from purchase_invoices i
       where i.supplier_id = p_supplier and i.status = 'approved' and not i.price_only and i.total_due - i.paid_amount > 0.0005));
end $$;

-- files the receipt. Everything or nothing.
create function public.receipt_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_sup uuid := (p ->> 'supplier_id')::uuid; v_amount numeric := round((p ->> 'amount')::numeric, 3); v_date date := (p ->> 'paid_at')::date;
  v_method text := p ->> 'method'; v_ref text := nullif(btrim(p ->> 'reference'), ''); v_hash text := nullif(p ->> 'file_hash', ''); v_path text := nullif(p ->> 'file_path', '');
  v_note text := nullif(btrim(p ->> 'note'), ''); v_account numeric := round(coalesce((p ->> 'on_account')::numeric, 0), 3);
  v_ids uuid[] := coalesce((select array_agg(distinct x::uuid) from jsonb_array_elements_text(coalesce(p -> 'payment_ids', '[]')) x), '{}');
  v_alloc jsonb := coalesce(p -> 'allocations', '[]');
  v_sum numeric; v_n int; r record; inv record; v_id uuid; me uuid := private.current_employee_id(); v_split jsonb := '[]'; v_dup jsonb;
begin
  if not private.has_perm('supplier_payments') then raise exception 'not allowed'; end if;
  if v_sup is null then raise exception 'receipt needs a supplier'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'receipt needs an amount'; end if;
  if v_date is null then raise exception 'receipt needs a date'; end if;
  if v_date > (now() at time zone 'Asia/Kuwait')::date then raise exception 'receipt date is in the future'; end if;
  if v_hash is null or v_path is null then raise exception 'receipt needs its file'; end if;
  if v_path not like 'payments/' || v_sup || '/%' then raise exception 'receipt file is in the wrong place'; end if;
  if v_account < 0 then raise exception 'receipt split is wrong'; end if;

  -- one receipt at a time, so two people filing the same paper cannot both pass the check
  perform pg_advisory_xact_lock(hashtext('supplier_receipt'));
  v_dup := public.receipt_lookup(v_sup, v_amount, v_date, v_ref, v_hash);
  if jsonb_typeof(v_dup -> 'duplicate') = 'object' then raise exception 'receipt already filed'; end if;
  if jsonb_array_length(v_dup -> 'similar') > 0 and not coalesce((p ->> 'confirm_similar')::boolean, false) then raise exception 'receipt looks like another'; end if;

  -- 1. payments recorded before without a receipt
  perform 1 from supplier_payments where id = any(v_ids) for update;
  select count(*), coalesce(sum(amount), 0) into v_n, v_sum from supplier_payments
   where id = any(v_ids) and supplier_id = v_sup and receipt_path is null and receipt_id is null;
  if v_n <> cardinality(v_ids) then raise exception 'receipt split changed'; end if;

  -- 2. open invoices, locked in one order; what is left on each is read after the lock
  if (select count(*) <> count(distinct x ->> 'invoice_id') from jsonb_array_elements(v_alloc) x) then raise exception 'receipt split is wrong'; end if;
  for r in select (x ->> 'invoice_id')::uuid iid, round((x ->> 'amount')::numeric, 3) amt from jsonb_array_elements(v_alloc) x order by 1 loop
    if r.amt is null or r.amt <= 0 then raise exception 'receipt split is wrong'; end if;
    select id, invoice_no, status, price_only, supplier_id, total_due - paid_amount as rest into inv from purchase_invoices where id = r.iid for update;
    if inv.id is null or inv.supplier_id <> v_sup or inv.status <> 'approved' or inv.price_only then raise exception 'receipt split changed'; end if;
    if r.amt > inv.rest + 0.0005 then raise exception 'receipt split changed'; end if;
    v_sum := v_sum + r.amt;
  end loop;

  if abs(v_sum + v_account - v_amount) > 0.0005 then raise exception 'receipt split does not add up'; end if;

  insert into supplier_receipts(supplier_id, amount, paid_at, method, reference, payee_name, file_path, file_hash, note, created_by)
  values (v_sup, v_amount, v_date, v_method, v_ref, nullif(btrim(p ->> 'payee_name'), ''), v_path, v_hash, v_note, me) returning id into v_id;

  update supplier_payments set receipt_id = v_id, receipt_path = v_path where id = any(v_ids);
  insert into supplier_payments(supplier_id, invoice_id, amount, method, paid_at, note, receipt_path, receipt_id, from_receipt, created_by)
    select v_sup, (x ->> 'invoice_id')::uuid, round((x ->> 'amount')::numeric, 3), v_method, v_date, coalesce(v_note, v_ref), v_path, v_id, true, me from jsonb_array_elements(v_alloc) x;
  if v_account > 0 then
    insert into supplier_payments(supplier_id, invoice_id, amount, method, paid_at, note, receipt_path, receipt_id, from_receipt, created_by)
    values (v_sup, null, v_account, v_method, v_date, coalesce(v_note, v_ref), v_path, v_id, true, me);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('payment_id', sp.id, 'invoice_id', sp.invoice_id, 'invoice_no', i.invoice_no, 'amount', sp.amount, 'new', sp.from_receipt,
           'left', case when i.id is not null then i.total_due - i.paid_amount end) order by coalesce(i.invoice_date, i.created_at::date), sp.id), '[]')
    into v_split from supplier_payments sp left join purchase_invoices i on i.id = sp.invoice_id where sp.receipt_id = v_id;
  update supplier_receipts set split = v_split where id = v_id;
  return jsonb_build_object('id', v_id, 'split', v_split);
end $$;

-- undo a receipt filed by mistake: owners only. Old payments lose the paper and stay; payments the receipt created go, and their invoices open again.
create function public.receipt_void(p_receipt uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not private.is_owner() then raise exception 'only the owner'; end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'reason required'; end if;
  perform 1 from supplier_receipts where id = p_receipt and voided_at is null for update;
  if not found then raise exception 'already undone'; end if;
  delete from supplier_payments where receipt_id = p_receipt and from_receipt;
  update supplier_payments set receipt_id = null, receipt_path = null where receipt_id = p_receipt;
  update supplier_receipts set voided_at = now(), voided_by = private.current_employee_id(), void_reason = btrim(p_reason) where id = p_receipt;
end $$;

revoke execute on function public.receipt_lookup(uuid, numeric, date, text, text), public.receipt_save(jsonb), public.receipt_void(uuid, text) from public, anon;
grant execute on function public.receipt_lookup(uuid, numeric, date, text, text), public.receipt_save(jsonb), public.receipt_void(uuid, text) to authenticated;
grant execute on function private.fold_ref(text) to authenticated;

-- the receipt files: goods receivers can open and delete anything in "invoices" today, so the payments folder is narrowed to the people who may read receipts,
-- and a filed paper is deleted only by an owner. Restrictive: these take away, they never give.
create policy "payment receipts read" on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'invoices' or name not like 'payments/%' or private.has_perm('supplier_payments') or private.has_perm('approve_purchases') or private.has_perm('view_reports'));
create policy "payment receipts delete" on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'invoices' or name not like 'payments/%' or private.is_owner());

-- ROLLBACK (payments filed meanwhile stay as ordinary payments with their receipt_path; only the grouping is lost):
-- drop policy "payment receipts read" on storage.objects; drop policy "payment receipts delete" on storage.objects;
-- drop function if exists public.receipt_void(uuid, text), public.receipt_save(jsonb), public.receipt_lookup(uuid, numeric, date, text, text);
-- alter table public.supplier_payments drop column receipt_id, drop column from_receipt;
-- drop table public.supplier_receipts; drop function private.fold_ref(text);
-- update public.supplier_payments set method = 'knet' where method = 'link';
-- alter table public.supplier_payments drop constraint supplier_payments_method_check;
-- alter table public.supplier_payments add constraint supplier_payments_method_check check (method in ('cash', 'transfer', 'cheque', 'knet', 'other'));
