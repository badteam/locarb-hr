# Delivery platform reports (portal page `/my/platforms/`)

Status: live since 27 Dec 2026 (Badr «انشره»). Database: `supabase/migrations/20261226_delivery_platforms.sql`. Undo: `supabase/pending/20261226_delivery_platforms_ROLLBACK.sql`, then remove `vps/my/platforms/`.

**Every day:** build the day's Excel, then load it on the page. A session with no portal sign-in: `node read.mjs file.xlsx [Drive link]`, then `select private.dp_load_core('<json>'::jsonb);`. Loading the same day or the same orders again replaces them, it never doubles them.

**A new platform:** same sheets and headings, no code change. Orders sheet: رقم الطلب، تاريخ ووقت الطلب، الفرع، قيمة الطلب، نوع المشكلة (متأخر / ملغي)، من منو حسب الأوقات، الدليل، سبب الإلغاء. Refunds sheet: رقم الطلب المختصر، وقت الخصم، الفرع، السبب عند…، المسؤولية عند…، المبلغ، رجع لنا، وضع الاعتراض، آخر موعد للاعتراض، رأيي، الدليل. Summary sheet: a row «من تاريخ | … | إلى تاريخ | …», which tells the page which days are known. A platform that isn't in the list yet is one row in `dp_platforms`.

This repository is public: never commit a report, its JSON or its numbers. Files with customer names, phones or addresses are refused.
