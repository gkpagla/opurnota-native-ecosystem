do $migration$
declare
  fn regprocedure;
  definition text;
  updated text;
begin
  for fn in select p.oid::regprocedure from pg_proc p
    where (p.pronamespace = 'call_rec'::regnamespace and p.proname = 'eligible')
       or (p.pronamespace = 'public'::regnamespace and p.proname = 'admin_set_call_recording_settings')
  loop
    definition := pg_get_functiondef(fn);
    updated := replace(definition, $needle$ and (s.notice ilike '%record%' or s.notice like '%রেকর্ড%')$needle$, '');
    updated := replace(updated, $needle$if p_enabled and not (text_ ilike '%record%' or text_ like '%রেকর্ড%') then raise exception 'Notice must say record' using errcode = '22023'; end if;$needle$, '');
    if updated <> definition then execute updated; end if;
  end loop;
end;
$migration$;
