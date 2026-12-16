-- ============================================================
-- 83_security_advisors.sql
-- Endurecimiento de funciones SECURITY DEFINER y Storage.
-- Solo PostgreSQL local. Ejecutar después de schema.sql y migraciones.
-- ============================================================

\set ON_ERROR_STOP on

do $$
begin
  if current_database() <> 'portal_test' then
    raise exception 'Guard: este script solo se ejecuta sobre portal_test (actual: %).', current_database();
  end if;
  if coalesce(host(inet_client_addr()), '') <> '127.0.0.1' then
    raise exception 'Guard: se exige conexión TCP local 127.0.0.1.';
  end if;
end $$;

begin;

\echo 'SECURITY-01: funciones SECURITY DEFINER legacy fijan search_path vacío'
do $$
declare
  v_count integer;
begin
  select count(*)
    into v_count
    from pg_proc p
   where p.oid in (
     'public.admin_delete_user(uuid)'::regprocedure,
     'public.can_create_task(text, uuid)'::regprocedure,
     'public.can_create_task(text, uuid[])'::regprocedure,
     'public.can_view_task(uuid)'::regprocedure,
     'public.current_department()'::regprocedure,
     'public.is_active()'::regprocedure,
     'public.is_admin()'::regprocedure,
     'public.is_area_admin()'::regprocedure,
     'public.is_hr()'::regprocedure,
     'public.is_it()'::regprocedure,
     'public.is_super_admin()'::regprocedure
   )
     and coalesce(p.proconfig, '{}'::text[]) @> array['search_path=""'];
  if v_count <> 11 then
    raise exception 'SECURITY-01: se esperaban 11 funciones con search_path vacío; se encontraron %.', v_count;
  end if;
end $$;

\echo 'SECURITY-02: el overload obsoleto de can_create_task no es ejecutable por authenticated'
do $$
begin
  if has_function_privilege('authenticated', 'public.can_create_task(text, uuid)', 'execute') then
    raise exception 'SECURITY-02: authenticated conserva EXECUTE sobre el overload obsoleto.';
  end if;
  if not has_function_privilege('authenticated', 'public.can_create_task(text, uuid[])', 'execute') then
    raise exception 'SECURITY-02: se retiró por error el overload vigente usado por RLS.';
  end if;
end $$;

\echo 'SECURITY-03: la comprobación de rutas conserva acceso solo autenticado y valida permisos'
do $$
declare
  v_definition text;
begin
  if has_function_privilege('anon', 'public.library_version_exists(text)', 'execute') then
    raise exception 'SECURITY-03: anon puede ejecutar library_version_exists.';
  end if;
  if not has_function_privilege('authenticated', 'public.library_version_exists(text)', 'execute') then
    raise exception 'SECURITY-03: authenticated no puede ejecutar la función desde Storage RLS.';
  end if;
  select pg_get_functiondef('public.library_version_exists(text)'::regprocedure)
    into v_definition;
  if position('can_manage_library_department' in v_definition) = 0
     or position('split_part' in v_definition) = 0 then
    raise exception 'SECURITY-03: la función no limita la consulta al departamento y documento.';
  end if;
end $$;

rollback;
