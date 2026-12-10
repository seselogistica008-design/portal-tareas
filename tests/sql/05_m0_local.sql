-- ============================================================
-- 05_m0_local.sql · verificación de M0 ya integrada
--
-- M0 vive ahora en supabase/schema.sql:
--   * public.can_view_task_row(text, uuid)
--   * tasks_select_visible -> can_view_task_row
--   * EXECUTE solo para authenticated
--
-- Este archivo NO define nada: comprueba que el esquema instalado
-- coincide con lo aprobado. Solo PostgreSQL local.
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

do $$
declare
  v_public int;
  v_roles name[];
  v_cmd text;
  v_qual text;
begin
  -- 1. Función instalada con los atributos aprobados.
  if not exists (
    select 1
    from pg_proc p
    where p.oid = 'public.can_view_task_row(text,uuid)'::regprocedure
      and p.prosecdef = true
      and p.provolatile = 's'
      and 'search_path=""' = any(coalesce(p.proconfig, array[]::text[]))
  ) then
    raise exception 'M0: can_view_task_row no existe o no tiene SECURITY DEFINER/STABLE/search_path=""';
  end if;

  -- 2. Sin EXECUTE para PUBLIC/anon/service_role; sí para authenticated.
  if has_function_privilege('anon','public.can_view_task_row(text,uuid)','EXECUTE') then
    raise exception 'M0: anon conserva EXECUTE';
  end if;

  if has_function_privilege('service_role','public.can_view_task_row(text,uuid)','EXECUTE') then
    raise exception 'M0: service_role conserva EXECUTE';
  end if;

  if not has_function_privilege('authenticated','public.can_view_task_row(text,uuid)','EXECUTE') then
    raise exception 'M0: authenticated sin EXECUTE';
  end if;

  -- acldefault cubre el caso de proacl NULL (EXECUTE implícito a PUBLIC).
  select count(*) into v_public
  from pg_proc p
  cross join lateral aclexplode(
    coalesce(p.proacl, acldefault('f', p.proowner))
  ) a
  where p.oid = 'public.can_view_task_row(text,uuid)'::regprocedure
    and a.grantee = 0;

  if v_public > 0 then
    raise exception 'M0: PUBLIC conserva EXECUTE';
  end if;

  -- 3. Política SELECT actualizada.
  select roles, cmd, qual
    into v_roles, v_cmd, v_qual
  from pg_policies
  where schemaname = 'public'
    and tablename = 'tasks'
    and policyname = 'tasks_select_visible';

  if v_roles is null then
    raise exception 'M0: no existe tasks_select_visible';
  end if;

  if v_cmd <> 'SELECT' then
    raise exception 'M0: tasks_select_visible no es SELECT: %', v_cmd;
  end if;

  if v_roles <> array['authenticated']::name[] then
    raise exception 'M0: roles inesperados en tasks_select_visible: %', v_roles;
  end if;

  if v_qual is null
     or position('can_view_task_row(department, assignee_id)' in v_qual) = 0 then
    raise exception 'M0: tasks_select_visible no usa can_view_task_row(department, assignee_id): %', v_qual;
  end if;

  -- 4. can_view_task(uuid) sigue existiendo y accesible.
  if not exists (
    select 1 from pg_proc
    where oid = 'public.can_view_task(uuid)'::regprocedure
  ) then
    raise exception 'M0: desapareció can_view_task(uuid)';
  end if;

  if not has_function_privilege('authenticated','public.can_view_task(uuid)','EXECUTE') then
    raise exception 'M0: authenticated sin EXECUTE en can_view_task';
  end if;

  raise notice 'M0 verificada: funcion, ACL y politica SELECT';
end $$;
