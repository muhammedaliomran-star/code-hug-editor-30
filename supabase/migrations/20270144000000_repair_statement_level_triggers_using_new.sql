-- إصلاح خطأ: relation "new" does not exist
-- السبب الكلاسيكي: trigger مُعلَّق بمستوى STATEMENT (بدون FOR EACH ROW) بينما
-- الدالة الخاصة به تستخدم NEW. على مستوى STATEMENT متغيّر NEW غير متاح، فيُفكَّر
-- PostgreSQL أن "new" جدول مفقود → relation "new" does not exist.
-- يظهر تحديدًا عند تسجيل دفعة (payments / payment_vouchers / invoices).
--
-- هذا المigration يعيد تعريف أي trigger كهذا كـ FOR EACH ROW بشكل آمن.

do $$
declare
  r record;
  v_def text;
begin
  for r in
    select t.oid          as tgoid,
           c.relname      as tbl,
           t.tgname       as tgname,
           f.proname      as proname
      from pg_trigger t
      join pg_class   c on c.oid = t.tgrelid
      join pg_proc    f on f.oid = t.tgfoid
     where not t.tgisinternal
       and (t.tgtype & 1) = 0          -- STATEMENT level (بدون ROW bit)
       and f.prosrc ~ '\mnew\.'        -- الدالة تستخدم NEW
  loop
    v_def := pg_get_triggerdef(r.tgoid);
    raise notice 'إصلاح trigger: %', v_def;

    execute 'drop trigger if exists ' || quote_ident(r.tgname)
         || ' on public.' || quote_ident(r.tbl);

    -- pg_get_triggerdef لا يكتب FOR EACH ROW في الوضع statement-level
    execute replace(v_def, ' EXECUTE ', ' FOR EACH ROW EXECUTE ');
  end loop;
end $$;
