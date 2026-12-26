-- Fix statement-level triggers referencing NEW/OLD (case-insensitive,
-- including NEW.col, OLD.col, and to_jsonb(new)) that 20270144000000 missed
-- because of its case-sensitive `~ '\mnew\.'` filter.

do $$
declare
  r record;
  v_def text;
  v_new_def text;
begin
  for r in
    select t.oid     as tgoid,
           n.nspname as sch,
           c.relname as tbl,
           t.tgname  as tgname
      from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      join pg_proc f on f.oid = t.tgfoid
     where not t.tgisinternal
       and n.nspname = 'public'
       and (t.tgtype & 1) = 0
       and f.prosrc ~* '\m(new|old)\M'
  loop
    v_def := pg_get_triggerdef(r.tgoid);
    raise notice 'Repairing statement-level trigger on %.%: %', r.sch, r.tbl, v_def;

    execute format('drop trigger if exists %I on %I.%I', r.tgname, r.sch, r.tbl);

    if v_def ~* '\mfor\s+each\s+statement\M' then
      v_new_def := regexp_replace(v_def, '\mfor\s+each\s+statement\M', 'FOR EACH ROW', 'i');
    else
      v_new_def := regexp_replace(v_def, '\s+execute\s+(function|procedure)\s+', ' FOR EACH ROW EXECUTE \1 ', 'i');
    end if;

    execute v_new_def;
  end loop;
end $$;
