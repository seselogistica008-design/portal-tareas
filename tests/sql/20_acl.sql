-- ============================================================
-- 20_acl.sql · privilegios efectivos + intentos reales
-- Requiere M0 instalada en supabase/schema.sql y 10_seed.sql ejecutado (tests.act_as).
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

-- 1. Comprobación de privilegios efectivos en catálogo.
do $$
declare
  v_public int;
begin
  if has_function_privilege('anon','public.can_view_task_row(text,uuid)','EXECUTE') then
    raise exception 'ACL: anon conserva EXECUTE en can_view_task_row';
  end if;

  if has_function_privilege('service_role','public.can_view_task_row(text,uuid)','EXECUTE') then
    raise exception 'ACL: service_role conserva EXECUTE en can_view_task_row';
  end if;

  if not has_function_privilege('authenticated','public.can_view_task_row(text,uuid)','EXECUTE') then
    raise exception 'ACL: authenticated sin EXECUTE en can_view_task_row';
  end if;

  select count(*) into v_public
  from pg_proc p
  cross join lateral aclexplode(p.proacl) a
  where p.oid = 'public.can_view_task_row(text,uuid)'::regprocedure
    and a.grantee = 0;

  if v_public > 0 then
    raise exception 'ACL: PUBLIC conserva EXECUTE en can_view_task_row';
  end if;

  if has_function_privilege('anon','public.can_view_task(uuid)','EXECUTE') then
    raise exception 'ACL: anon ejecuta can_view_task';
  end if;

  if not has_function_privilege('authenticated','public.can_view_task(uuid)','EXECUTE') then
    raise exception 'ACL: authenticated sin EXECUTE en can_view_task';
  end if;

  raise notice 'ACL catalogo OK';
end $$;

-- 2. Intento real de ejecución como anon.
\echo 'ACL-5: anon no debe ejecutar can_view_task_row'
begin;
set local role anon;
do $$
begin
  begin
    perform public.can_view_task_row('general', null);
    raise exception 'ACL-5: anon ejecutó la función';
  exception when insufficient_privilege then
    null;
  end;
end $$;
rollback;

-- 3. Intento real de ejecución como service_role.
\echo 'ACL-6: service_role no debe ejecutar can_view_task_row'
begin;
set local role service_role;
do $$
begin
  begin
    perform public.can_view_task_row('general', null);
    raise exception 'ACL-6: service_role ejecutó la función';
  exception when insufficient_privilege then
    null;
  end;
end $$;
rollback;

-- 4. authenticated sí debe poder ejecutarla.
\echo 'ACL-7: authenticated ejecuta can_view_task_row'
begin;
select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;
do $$
begin
  if public.can_view_task_row('general', null) is not true then
    raise exception 'ACL-7: authenticated no obtuvo true';
  end if;
end $$;
rollback;

-- 5. Las funciones de autorización conservan su ACL: solo authenticated.
\echo 'ACL-8: ACL de las funciones de autorización'
do $$
declare
  v_sig text;
  v_public int;
  v_signatures text[] := array[
    'public.admin_delete_user(uuid)',
    'public.can_create_task(text,uuid)',
    'public.can_view_task(uuid)',
    'public.can_view_task_row(text,uuid)',
    'public.current_department()',
    'public.get_my_access_state()',
    'public.is_active()',
    'public.is_admin()',
    'public.is_area_admin()',
    'public.is_hr()',
    'public.is_it()',
    'public.is_super_admin()'
  ];
begin
  foreach v_sig in array v_signatures loop
    if not has_function_privilege('authenticated', v_sig, 'EXECUTE') then
      raise exception 'ACL-8: authenticated sin EXECUTE en %', v_sig;
    end if;
    if has_function_privilege('anon', v_sig, 'EXECUTE') then
      raise exception 'ACL-8: anon conserva EXECUTE en %', v_sig;
    end if;
    if has_function_privilege('service_role', v_sig, 'EXECUTE') then
      raise exception 'ACL-8: service_role conserva EXECUTE en %', v_sig;
    end if;

    select count(*) into v_public
    from pg_proc p
    cross join lateral aclexplode(
      coalesce(p.proacl, acldefault('f', p.proowner))
    ) a
    where p.oid = v_sig::regprocedure
      and a.grantee = 0;

    if v_public > 0 then
      raise exception 'ACL-8: PUBLIC conserva EXECUTE en %', v_sig;
    end if;
  end loop;

  raise notice 'ACL-8 OK: 12 funciones de autorización';
end $$;
