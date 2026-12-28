do $fix$
declare f record; n int := 0;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where ((s.nspname = 'public' and p.proname like 'admin\_account\_%') or (s.nspname = 'mainacct' and p.proname = 'set_tag'))
      and p.prosrc like '%''main-account''%'
  loop
    execute replace(pg_get_functiondef(f.oid), '''main-account''', '''rpc''');
    n := n + 1;
  end loop;
  if n <> 7 then raise exception 'Expected 7 functions, found %', n; end if;
end $fix$;
