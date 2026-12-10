-- ============================================================
-- 40_insert_returning.sql · INSERT ... RETURNING bajo RLS
--
-- Positivos: el INSERT debe devolver la fila.
-- Negativos: se espera SQLSTATE 42501 (RLS) salvo donde se indique.
-- IR-21: el trigger validate_task_assignee es solo BEFORE UPDATE;
--        en INSERT el bloqueo lo hace can_create_task => 42501.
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

\echo 'IR-01..04 + IR-27: SA'
begin;
select tests.act_as('11111111-1111-4111-8111-111111111111');
set local role authenticated;
insert into public.tasks (title, department, assignee_id) values
  ('IR-01','general',null),
  ('IR-02','general','44444444-4444-4444-8444-444444444444'),
  ('IR-03','it','55555555-5555-4555-8555-555555555555'),
  ('IR-04','hr','66666666-6666-4666-8666-666666666666')
returning title, created_by, department, assignee_id;

insert into public.tasks (title, department, assignee_id, created_by)
values ('IR-27','general',null,'22222222-2222-4222-8222-222222222222')
returning title, created_by;

do $$
begin
  if (select created_by from public.tasks where title='IR-27') is distinct from auth.uid() then
    raise exception 'IR-27: created_by no normalizado a auth.uid()';
  end if;
end $$;
rollback;

\echo 'IR-05, IR-06, IR-24 (forma PostgREST): AIT'
begin;
select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;
insert into public.tasks (title, department, assignee_id) values
  ('IR-05','it','55555555-5555-4555-8555-555555555555'),
  ('IR-06','it',null)
returning title, created_by;

with pgrst_source as (
  insert into public.tasks (title, department, assignee_id)
  values ('IR-24','it','55555555-5555-4555-8555-555555555555')
  returning *
)
select title, created_by from pgrst_source;
rollback;

\echo 'IR-09, IR-10: AHR'
begin;
select tests.act_as('33333333-3333-4333-8333-333333333333');
set local role authenticated;
insert into public.tasks (title, department, assignee_id) values
  ('IR-09','hr','66666666-6666-4666-8666-666666666666'),
  ('IR-10','hr',null)
returning title, created_by;
rollback;

\echo 'IR-11, IR-12: MGEN'
begin;
select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;
insert into public.tasks (title, department, assignee_id) values
  ('IR-11','general','44444444-4444-4444-8444-444444444444'),
  ('IR-12','general',null)
returning title, created_by;
rollback;

\echo 'IR-15, IR-16: MIT'
begin;
select tests.act_as('55555555-5555-4555-8555-555555555555');
set local role authenticated;
insert into public.tasks (title, department, assignee_id) values
  ('IR-15','it','55555555-5555-4555-8555-555555555555'),
  ('IR-16','it',null)
returning title, created_by;
rollback;

\echo 'IR-17: MHR'
begin;
select tests.act_as('66666666-6666-4666-8666-666666666666');
set local role authenticated;
insert into public.tasks (title, department, assignee_id)
values ('IR-17','hr','66666666-6666-4666-8666-666666666666')
returning title, created_by;
rollback;

\echo 'IR-07: AIT crea en general (42501)'
begin;
select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;
do $$
begin
  begin
    insert into public.tasks (title, department) values ('IR-07','general');
    raise exception 'IR-07: debía fallar';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

\echo 'IR-08: AIT asigna a MGEN (42501)'
begin;
select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;
do $$
begin
  begin
    insert into public.tasks (title, department, assignee_id)
    values ('IR-08','it','44444444-4444-4444-8444-444444444444');
    raise exception 'IR-08: debía fallar';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

\echo 'IR-13: MGEN asigna a MIT (42501)'
begin;
select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;
do $$
begin
  begin
    insert into public.tasks (title, department, assignee_id)
    values ('IR-13','general','55555555-5555-4555-8555-555555555555');
    raise exception 'IR-13: debía fallar';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

\echo 'IR-14: MGEN crea en IT (42501)'
begin;
select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;
do $$
begin
  begin
    insert into public.tasks (title, department) values ('IR-14','it');
    raise exception 'IR-14: debía fallar';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

\echo 'IR-18: MHR crea en HR sin asignar (42501)'
begin;
select tests.act_as('66666666-6666-4666-8666-666666666666');
set local role authenticated;
do $$
begin
  begin
    insert into public.tasks (title, department) values ('IR-18','hr');
    raise exception 'IR-18: debía fallar';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

\echo 'IR-19: MHR crea en general (42501)'
begin;
select tests.act_as('66666666-6666-4666-8666-666666666666');
set local role authenticated;
do $$
begin
  begin
    insert into public.tasks (title, department, assignee_id)
    values ('IR-19','general','66666666-6666-4666-8666-666666666666');
    raise exception 'IR-19: debía fallar';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

\echo 'IR-20: usuario inactivo (42501)'
begin;
select tests.act_as('77777777-7777-4777-8777-777777777777');
set local role authenticated;
do $$
begin
  begin
    insert into public.tasks (title, department) values ('IR-20','general');
    raise exception 'IR-20: debía fallar';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

\echo 'IR-21: SA asigna a inactivo (42501; trigger solo aplica en UPDATE)'
begin;
select tests.act_as('11111111-1111-4111-8111-111111111111');
set local role authenticated;
do $$
begin
  begin
    insert into public.tasks (title, department, assignee_id)
    values ('IR-21','general','77777777-7777-4777-8777-777777777777');
    raise exception 'IR-21: debía fallar';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

\echo 'IR-22: anon no puede insertar (42501)'
begin;
set local role anon;
do $$
begin
  begin
    insert into public.tasks (title, department) values ('IR-22','general');
    raise exception 'IR-22: debía fallar';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
