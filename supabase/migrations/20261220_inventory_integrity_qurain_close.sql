-- One-off, separate from the main file: close the subscriptions kitchen's old book stock.
-- Before 20 Dec every receipt at القرين stayed on its books (about 20,000 KD by 20 Dec) although it was cooked the same day.
-- This books the remaining positive balance as consumption dated today, with a note, so القرين starts from zero.
-- Run only on Badr's yes, right after 20261220_inventory_integrity.sql.
insert into public.stock_movements(branch_id, item_id, qty, kind, unit_cost, ref_type, note)
select s.branch_id, s.item_id, -s.qty, 'consumption', i.avg_cost, 'opening_close',
       'إقفال رصيد مطبخ الاشتراكات القديم: انطبخ قبل ٢٠ ديسمبر وما انخصم وقتها'
from public.stock_levels s join public.branches b on b.id = s.branch_id and b.consumes_on_receipt
join public.inv_items i on i.id = s.item_id
where s.qty > 0;
