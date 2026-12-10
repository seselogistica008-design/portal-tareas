-- ============================================================
-- 70_aprobacion_perfiles.sql · activación de cuentas bajo RLS
--
-- Requiere M0, seed y schema.sql con la protección de activación.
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

\echo 'PROF-01: SA aprueba cuenta pendiente como miembro de IT'
begin;
select tests.act_as('11111111-1111-4111-8111-111111111111');
set local role authenticated;
do $$
declare v uuid;
begin
  update public.profiles
     set role = 'member', is_super_admin = false, department = 'it', active = true
   where id = '77777777-7777-4777-8777-777777777777'
  returning id into v;
  if v is null then raise exception 'PROF-01: no actualizó'; end if;
end $$;
rollback;

\echo 'PROF-01b: SA aprueba cuenta pendiente como admin de área de RH'
begin;
select tests.act_as('11111111-1111-4111-8111-111111111111');
set local role authenticated;
do $$
declare v uuid;
begin
  update public.profiles
     set role = 'admin', is_super_admin = false, department = 'hr', active = true
   where id = '77777777-7777-4777-8777-777777777777'
  returning id into v;
  if v is null then raise exception 'PROF-01b: no actualizó'; end if;
end $$;
rollback;

\echo 'PROF-02: admin de área no activa una cuenta pendiente de su área'
begin;
-- Preparar una cuenta pendiente en IT como postgres (auth.uid() null).
update public.profiles
   set department = 'it'
 where id = '77777777-7777-4777-8777-777777777777';
select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;
do $$
begin
  begin
    update public.profiles
       set active = true
     where id = '77777777-7777-4777-8777-777777777777';
    raise exception 'PROF-02: activó una cuenta pendiente';
  exception when raise_exception then
    if sqlerrm not like '%Solo un administrador general puede aprobar cuentas pendientes.%' then
      raise;
    end if;
  end;
end $$;
rollback;

\echo 'PROF-03: admin de área desactiva un usuario de su área'
begin;
select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;
do $$
declare v uuid;
begin
  update public.profiles
     set active = false
   where id = '55555555-5555-4555-8555-555555555555'
  returning id into v;
  if v is null then raise exception 'PROF-03: no desactivó'; end if;
end $$;
rollback;

\echo 'PROF-04: admin de área no cambia el área de otro usuario'
begin;
select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;
do $$
begin
  begin
    update public.profiles
       set department = 'general'
     where id = '55555555-5555-4555-8555-555555555555';
    raise exception 'PROF-04: cambió el área';
  exception when raise_exception then
    if sqlerrm not like '%Solo un administrador general puede cambiar roles, áreas o superadministradores.%' then
      raise;
    end if;
  end;
end $$;
rollback;

\echo 'PROF-05: admin de área no cambia el rol de otro usuario'
begin;
select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;
do $$
begin
  begin
    update public.profiles
       set role = 'admin'
     where id = '55555555-5555-4555-8555-555555555555';
    raise exception 'PROF-05: cambió el rol';
  exception when raise_exception then
    if sqlerrm not like '%Solo un administrador general puede cambiar roles, áreas o superadministradores.%' then
      raise;
    end if;
  end;
end $$;
rollback;

\echo 'PROF-06: miembro no activa otra cuenta'
begin;
select tests.act_as('55555555-5555-4555-8555-555555555555');
set local role authenticated;
do $$
declare v uuid;
begin
  update public.profiles
     set active = true
   where id = '77777777-7777-4777-8777-777777777777'
  returning id into v;
  if v is not null then raise exception 'PROF-06: activó otra cuenta'; end if;
end $$;
rollback;

\echo 'PROF-07: miembro no cambia su propio estado'
begin;
select tests.act_as('55555555-5555-4555-8555-555555555555');
set local role authenticated;
do $$
begin
  begin
    update public.profiles
       set active = false
     where id = '55555555-5555-4555-8555-555555555555';
    raise exception 'PROF-07: cambió su estado';
  exception when raise_exception then
    if sqlerrm not like '%No tienes permiso para cambiar el rol, el estado%' then
      raise;
    end if;
  end;
end $$;
rollback;
