-- Rollback of 20261223_bezat_referral_open. First: expiry off. Then the old bodies.
-- Points that already expired are NOT given back by this file (see the ledger rows source='system', reason='expire').
update public.bezat_config set expire_grace_from = null where id = 1;
update public.bezat_notify_rules set on_ = false, auto = false where kind = 'expiry_15';
do $$ begin if exists (select 1 from cron.job where jobname = 'bezat-expiry-notice') then perform cron.unschedule('bezat-expiry-notice'); end if; end $$;
do $$ declare r record; d text; begin
  for r in select * from (values
    ('public', 'bezat_pass_data', $q$ 'expiry', private.bezat_expiry_json(cu.id),$q$, ''),
    ('public', 'vacuum_profile', $q$ 'expiry', private.bezat_expiry_json(v_cid),$q$, ''),
    ('private', 'vacuum_offer_info', $q$بيزات الإحالة (لصاحب الكود ولصاحبه) مفتوحة بدون مدة. باقي البيزات صالحة شهر من آخر طلب، وكل طلب يجددها كلها شهر كامل، وإذا مر شهر بدون طلب تروح. المشترك شهره يبدأ من آخر يوم في اشتراكه. نرسل تنبيه قبلها بـ 15 يوم. لما يستخدم بيزاته نصرف اللي عليها مدة أول. الشروط كاملة: locarbkw.com/b/terms$q$,
      $q$رصيدك صالح شهر من آخر طلب، وكل طلب يجدد رصيدك كامل شهر ويزيد عليه بيزات جديدة، وإذا مر شهر بدون طلب ينتهي الرصيد كامل. ما نقدر نمدد أكثر من شهر لأن عروضنا مرتبطة بأسعار السوق وتقلباتها.$q$),
    ('private', 'vacuum_offer_info', $q$ وبيزات الإحالة للاثنين مفتوحة بدون مدة.$q$, '')) v(s, f, o, n) loop
    select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = r.s::regnamespace and p.proname = r.f;
    if d is not null and position(r.o in d) > 0 then execute replace(d, r.o, r.n); end if;
  end loop;
end $$;
-- bezat_expire_run and bezat_notify_send: with no start date and the rule off, the new bodies do exactly what the old ones did. The tables stay (record of who was told).
