# Delivery platform reports (portal page `/my/platforms/`)

Status: built and tested on a copy, not live. Waits for Badr's yes.

**Go live, in this order**
1. Run `supabase/pending/20261226_delivery_platforms.sql` on the HR database, then move it to `supabase/migrations/`. Undo: the `_ROLLBACK` file.
2. Merge this branch to `main` (the server copies `vps/` by itself).
3. An owner opens the page and loads the first two Excel files with «ارفع تقرير».

**Every day:** build the day's Excel, then load it on the page. A session with no portal sign-in: `node read.mjs file.xlsx [Drive link]`, then `select private.dp_load_core('<json>'::jsonb);`. Loading the same day or the same orders again replaces them, it never doubles them.

**A new platform:** same sheets and headings, no code change. Orders sheet: رقم الطلب، تاريخ ووقت الطلب، الفرع، قيمة الطلب، نوع المشكلة (متأخر / ملغي)، من منو حسب الأوقات، الدليل، سبب الإلغاء. Refunds sheet: رقم الطلب المختصر، وقت الخصم، الفرع، السبب عند…، المسؤولية عند…، المبلغ، رجع لنا، وضع الاعتراض، آخر موعد للاعتراض، رأيي، الدليل. Summary sheet: a row «من تاريخ | … | إلى تاريخ | …», which tells the page which days are known. A platform that isn't in the list yet is one row in `dp_platforms`.

This repository is public: never commit a report, its JSON or its numbers. Files with customer names, phones or addresses are refused.
