-- ============================================================
-- 71_hardening_funciones.sql
-- Endurecimiento de set_updated_at y regresión de sus triggers.
-- Solo PostgreSQL local.
-- ============================================================

\set ON_ERROR_STOP on

-- Barrera de seguridad: solo portal_test por TCP local.
do $$
begin
  if current_database() <> 'portal_test' then
    raise exception 'Guard: este script solo se ejecuta sobre portal_test (actual: %).', current_database();
  end if;

  if coalesce(host(inet_client_addr()), '') <> '127.0.0.1' then
    raise exception 'Guard: se exige conexión TCP local 127.0.0.1 (actual: %).', coalesce(host(inet_client_addr()), 'socket');
  end if;
end $$;

\echo 'FUN-01: set_updated_at tiene search_path vacío'
do $$
declare
  v_config text[];
begin
  select proconfig into v_config
  from pg_proc
  where oid = 'public.set_updated_at()'::regprocedure;

  if v_config is null or not ('search_path=""' = any(v_config)) then
    raise exception 'FUN-01: set_updated_at sin search_path vacío: %', v_config;
  end if;
end $$;

\echo 'FUN-02: tasks_updated_at y resources_updated_at siguen asociados'
do $$
declare
  v_count int;
begin
  select count(*) into v_count
  from pg_trigger t
  where t.tgrelid in ('public.tasks'::regclass, 'public.resources'::regclass)
    and t.tgname in ('tasks_updated_at', 'resources_updated_at')
    and not t.tgisinternal
    and t.tgenabled = 'O'
    and t.tgfoid = 'public.set_updated_at()'::regprocedure;

  if v_count <> 2 then
    raise exception 'FUN-02: se esperaban 2 triggers activos, encontrados %', v_count;
  end if;
end $$;

\echo 'FUN-03: el trigger actualiza updated_at'
begin;
do $$
declare
  v_before timestamptz;
  v_after timestamptz;
begin
  select updated_at into v_before
  from public.tasks
  where id = 'aaaaaaaa-0000-4000-8000-000000000001';

  update public.tasks
     set title = title
   where id = 'aaaaaaaa-0000-4000-8000-000000000001';

  select updated_at into v_after
  from public.tasks
  where id = 'aaaaaaaa-0000-4000-8000-000000000001';

  if v_after is null or v_after <= v_before then
    raise exception 'FUN-03: updated_at no avanzó (% -> %)', v_before, v_after;
  end if;
end $$;
rollback;
