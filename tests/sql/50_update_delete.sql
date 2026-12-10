-- ============================================================
-- 50_update_delete.sql · UPDATE y DELETE bajo RLS
--
-- Distingue:
--   * 42501 -> violación de política (insufficient_privilege)
--   * 23514 -> trigger validate_task_assignee (check_violation)
--   * 0 filas -> la política USING no selecciona la fila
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

\echo 'UPD-01: SA actualiza T07 (devuelve fila)'
begin;
select tests.act_as('11111111-1111-4111-8111-111111111111');
set local role authenticated;
do $$ declare v uuid; begin
  update public.tasks set priority='high'
   where id='aaaaaaaa-0000-4000-8000-000000000007' returning id into v;
  if v is null then raise exception 'UPD-01: 0 filas'; end if;
end $$;
rollback;

\echo 'UPD-02: AIT actualiza T05 (devuelve fila)'
begin;
select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;
do $$ declare v uuid; begin
  update public.tasks set status='doing'
   where id='aaaaaaaa-0000-4000-8000-000000000005' returning id into v;
  if v is null then raise exception 'UPD-02: 0 filas'; end if;
end $$;
rollback;

\echo 'UPD-03: AIT intenta T01 (0 filas)'
begin;
select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;
do $$ declare v uuid; begin
  update public.tasks set status='doing'
   where id='aaaaaaaa-0000-4000-8000-000000000001' returning id into v;
  if v is not null then raise exception 'UPD-03: afectó filas'; end if;
end $$;
rollback;

\echo 'UPD-04: MGEN actualiza T02 (devuelve fila)'
begin;
select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;
do $$ declare v uuid; begin
  update public.tasks set status='review'
   where id='aaaaaaaa-0000-4000-8000-000000000002' returning id into v;
  if v is null then raise exception 'UPD-04: 0 filas'; end if;
end $$;
rollback;

\echo 'UPD-05: MGEN intenta T04 (0 filas)'
begin;
select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;
do $$ declare v uuid; begin
  update public.tasks set status='review'
   where id='aaaaaaaa-0000-4000-8000-000000000004' returning id into v;
  if v is not null then raise exception 'UPD-05: afectó filas'; end if;
end $$;
rollback;

\echo 'UPD-06: MHR actualiza T08 (devuelve fila)'
begin;
select tests.act_as('66666666-6666-4666-8666-666666666666');
set local role authenticated;
do $$ declare v uuid; begin
  update public.tasks set status='review'
   where id='aaaaaaaa-0000-4000-8000-000000000008' returning id into v;
  if v is null then raise exception 'UPD-06: 0 filas'; end if;
end $$;
rollback;

\echo 'UPD-07: MHR intenta T07 (0 filas)'
begin;
select tests.act_as('66666666-6666-4666-8666-666666666666');
set local role authenticated;
do $$ declare v uuid; begin
  update public.tasks set status='review'
   where id='aaaaaaaa-0000-4000-8000-000000000007' returning id into v;
  if v is not null then raise exception 'UPD-07: afectó filas'; end if;
end $$;
rollback;

\echo 'UPD-08: AIT deja T05 sin asignar (devuelve fila)'
begin;
select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;
do $$ declare v uuid; begin
  update public.tasks set assignee_id=null
   where id='aaaaaaaa-0000-4000-8000-000000000005' returning id into v;
  if v is null then raise exception 'UPD-08: 0 filas'; end if;
end $$;
rollback;

\echo 'UPD-09: AIT reasigna T05 a MGEN (42501)'
begin;
select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;
do $$ begin
  begin
    update public.tasks set assignee_id='44444444-4444-4444-8444-444444444444'
     where id='aaaaaaaa-0000-4000-8000-000000000005';
    raise exception 'UPD-09: debía fallar';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

\echo 'UPD-10: AIT reasigna T04 a MIT (devuelve fila)'
begin;
select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;
do $$ declare v uuid; begin
  update public.tasks set assignee_id='55555555-5555-4555-8555-555555555555'
   where id='aaaaaaaa-0000-4000-8000-000000000004' returning id into v;
  if v is null then raise exception 'UPD-10: 0 filas'; end if;
end $$;
rollback;

\echo 'UPD-11: MGEN reasigna T02 a MIT (42501)'
begin;
select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;
do $$ begin
  begin
    update public.tasks set assignee_id='55555555-5555-4555-8555-555555555555'
     where id='aaaaaaaa-0000-4000-8000-000000000002';
    raise exception 'UPD-11: debía fallar';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

\echo 'UPD-12: MHR deja T10 sin asignar (42501)'
begin;
select tests.act_as('66666666-6666-4666-8666-666666666666');
set local role authenticated;
do $$ begin
  begin
    update public.tasks set assignee_id=null
     where id='aaaaaaaa-0000-4000-8000-000000000010';
    raise exception 'UPD-12: debía fallar';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

\echo 'UPD-13: AIT reasigna T05 a INACT (23514 del trigger)'
begin;
select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;
do $$ begin
  begin
    update public.tasks set assignee_id='77777777-7777-4777-8777-777777777777'
     where id='aaaaaaaa-0000-4000-8000-000000000005';
    raise exception 'UPD-13: debía fallar';
  exception when check_violation then null;
  end;
end $$;
rollback;

\echo 'DEL-01: SA borra T07 (devuelve fila)'
begin;
select tests.act_as('11111111-1111-4111-8111-111111111111');
set local role authenticated;
do $$ declare v uuid; begin
  delete from public.tasks where id='aaaaaaaa-0000-4000-8000-000000000007' returning id into v;
  if v is null then raise exception 'DEL-01: 0 filas'; end if;
end $$;
rollback;

\echo 'DEL-02: AIT borra T04 (devuelve fila)'
begin;
select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;
do $$ declare v uuid; begin
  delete from public.tasks where id='aaaaaaaa-0000-4000-8000-000000000004' returning id into v;
  if v is null then raise exception 'DEL-02: 0 filas'; end if;
end $$;
rollback;

\echo 'DEL-03: AHR borra T10 (devuelve fila)'
begin;
select tests.act_as('33333333-3333-4333-8333-333333333333');
set local role authenticated;
do $$ declare v uuid; begin
  delete from public.tasks where id='aaaaaaaa-0000-4000-8000-000000000010' returning id into v;
  if v is null then raise exception 'DEL-03: 0 filas'; end if;
end $$;
rollback;

\echo 'DEL-04: MGEN borra T06 (creador y asignado)'
begin;
select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;
do $$ declare v uuid; begin
  delete from public.tasks where id='aaaaaaaa-0000-4000-8000-000000000006' returning id into v;
  if v is null then raise exception 'DEL-04: 0 filas'; end if;
end $$;
rollback;

\echo 'DEL-05: MHR borra T10 (creador y asignado en HR)'
begin;
select tests.act_as('66666666-6666-4666-8666-666666666666');
set local role authenticated;
do $$ declare v uuid; begin
  delete from public.tasks where id='aaaaaaaa-0000-4000-8000-000000000010' returning id into v;
  if v is null then raise exception 'DEL-05: 0 filas'; end if;
end $$;
rollback;

\echo 'DEL-06: MGEN no borra T02 (creador SA; 0 filas)'
begin;
select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;
do $$ declare v uuid; begin
  delete from public.tasks where id='aaaaaaaa-0000-4000-8000-000000000002' returning id into v;
  if v is not null then raise exception 'DEL-06: borró'; end if;
end $$;
rollback;

\echo 'DEL-07: MHR no borra T08 (creador AHR; 0 filas)'
begin;
select tests.act_as('66666666-6666-4666-8666-666666666666');
set local role authenticated;
do $$ declare v uuid; begin
  delete from public.tasks where id='aaaaaaaa-0000-4000-8000-000000000008' returning id into v;
  if v is not null then raise exception 'DEL-07: borró'; end if;
end $$;
rollback;

\echo 'DEL-08: AIT no borra T01 (0 filas)'
begin;
select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;
do $$ declare v uuid; begin
  delete from public.tasks where id='aaaaaaaa-0000-4000-8000-000000000001' returning id into v;
  if v is not null then raise exception 'DEL-08: borró'; end if;
end $$;
rollback;

\echo 'DEL-09: inactivo no borra (0 filas)'
begin;
select tests.act_as('77777777-7777-4777-8777-777777777777');
set local role authenticated;
do $$ declare v uuid; begin
  delete from public.tasks where id='aaaaaaaa-0000-4000-8000-000000000001' returning id into v;
  if v is not null then raise exception 'DEL-09: borró'; end if;
end $$;
rollback;
