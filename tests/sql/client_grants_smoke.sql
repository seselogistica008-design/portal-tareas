-- Security contract for client grants; execute only in disposable test database.
\set ON_ERROR_STOP on

do $assert$
declare
  v_unsafe int;
begin
  select count(*) into v_unsafe
  from pg_class c
  join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind in ('r','p')
    and (has_table_privilege('anon',c.oid,'TRUNCATE')
      or has_table_privilege('anon',c.oid,'TRIGGER')
      or has_table_privilege('authenticated',c.oid,'TRUNCATE')
      or has_table_privilege('authenticated',c.oid,'TRIGGER'));
  if v_unsafe <> 0 then
    raise exception 'Unsafe grants remain on % tables', v_unsafe;
  end if;
  if not has_table_privilege('authenticated','public.tasks','SELECT')
     or not has_table_privilege('authenticated','public.tasks','INSERT')
     or not has_table_privilege('authenticated','public.tasks','UPDATE')
     or not has_table_privilege('authenticated','public.tasks','DELETE')
     or not has_table_privilege('service_role','public.tasks','TRUNCATE') then
    raise exception 'Normal DML or service_role contract changed';
  end if;
end
$assert$;

-- Verify the change to postgres-owned default public table privileges.
create table public.created_after_hardening (id int);

do $assert_defaults$
begin
  if has_table_privilege('anon','public.created_after_hardening','TRUNCATE')
     or has_table_privilege('authenticated','public.created_after_hardening','TRUNCATE')
     or has_table_privilege('anon','public.created_after_hardening','TRIGGER')
     or has_table_privilege('authenticated','public.created_after_hardening','TRIGGER')
     or not has_table_privilege('authenticated','public.created_after_hardening','INSERT')
     or not has_table_privilege('service_role','public.created_after_hardening','TRUNCATE') then
    raise exception 'Unsafe or incompatible default privileges';
  end if;
end
$assert_defaults$;
