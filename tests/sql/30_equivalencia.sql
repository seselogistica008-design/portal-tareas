-- ============================================================
-- 30_equivalencia.sql
--
-- Parte A: comparación LÓGICA de can_view_task vs can_view_task_row.
--          Se ejecuta como postgres; NO es una prueba de RLS.
-- Parte B: SELECT real bajo SET ROLE authenticated, una persona por
--          transacción, con la política SELECT aplicada.
-- Parte C: anon no puede leer public.tasks.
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

\echo 'PARTE A: equivalencia lógica de funciones (no RLS)'
do $$
declare
  r record;
  v_a text[];
  v_b text[];
begin
  for r in
    select * from (values
      ('11111111-1111-4111-8111-111111111111'::uuid,
       array['T01-general-null','T02-general-mgen','T03-general-mit','T04-it-null',
             'T05-it-mit','T06-it-mgen','T07-hr-null','T08-hr-mhr','T09-hr-mgen',
             'T10-hr-mhr-own']::text[]),
      ('22222222-2222-4222-8222-222222222222'::uuid,
       array['T04-it-null','T05-it-mit','T06-it-mgen']::text[]),
      ('33333333-3333-4333-8333-333333333333'::uuid,
       array['T07-hr-null','T08-hr-mhr','T09-hr-mgen','T10-hr-mhr-own']::text[]),
      ('44444444-4444-4444-8444-444444444444'::uuid,
       array['T01-general-null','T02-general-mgen','T06-it-mgen','T09-hr-mgen']::text[]),
      ('55555555-5555-4555-8555-555555555555'::uuid,
       array['T03-general-mit','T04-it-null','T05-it-mit']::text[]),
      ('66666666-6666-4666-8666-666666666666'::uuid,
       array['T08-hr-mhr','T10-hr-mhr-own']::text[]),
      ('77777777-7777-4777-8777-777777777777'::uuid,
       array[]::text[])
    ) as v(uid, expected)
  loop
    perform tests.act_as(r.uid);

    select coalesce(array_agg(t.title order by t.title), '{}')
      into v_a
      from public.tasks t
     where t.title ~ '^T[0-9]{2}-'
       and public.can_view_task(t.id);

    select coalesce(array_agg(t.title order by t.title), '{}')
      into v_b
      from public.tasks t
     where t.title ~ '^T[0-9]{2}-'
       and public.can_view_task_row(t.department, t.assignee_id);

    if v_a is distinct from v_b then
      raise exception 'EQUIV %: can_view_task=% vs row=%', r.uid, v_a, v_b;
    end if;

    if v_a is distinct from r.expected then
      raise exception 'MATRIZ %: obtenido=% esperado=%', r.uid, v_a, r.expected;
    end if;
  end loop;

  perform tests.act_as(null::uuid);

  select coalesce(array_agg(t.title order by t.title), '{}')
    into v_a
    from public.tasks t
   where t.title ~ '^T[0-9]{2}-'
     and public.can_view_task(t.id);

  select coalesce(array_agg(t.title order by t.title), '{}')
    into v_b
    from public.tasks t
   where t.title ~ '^T[0-9]{2}-'
     and public.can_view_task_row(t.department, t.assignee_id);

  if v_a is distinct from v_b or v_a <> '{}' then
    raise exception 'EQUIV anon: % vs %', v_a, v_b;
  end if;

  raise notice 'EQUIV logica OK: 7 personas + anon';
end $$;

\echo 'PARTE B: SELECT real bajo RLS por persona'

begin;
select tests.act_as('11111111-1111-4111-8111-111111111111');
set local role authenticated;
select tests.assert_visible_titles(array[
  'T01-general-null','T02-general-mgen','T03-general-mit','T04-it-null',
  'T05-it-mit','T06-it-mgen','T07-hr-null','T08-hr-mhr','T09-hr-mgen',
  'T10-hr-mhr-own']::text[]);
rollback;

begin;
select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;
select tests.assert_visible_titles(array[
  'T04-it-null','T05-it-mit','T06-it-mgen']::text[]);
rollback;

begin;
select tests.act_as('33333333-3333-4333-8333-333333333333');
set local role authenticated;
select tests.assert_visible_titles(array[
  'T07-hr-null','T08-hr-mhr','T09-hr-mgen','T10-hr-mhr-own']::text[]);
rollback;

begin;
select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;
select tests.assert_visible_titles(array[
  'T01-general-null','T02-general-mgen','T06-it-mgen','T09-hr-mgen']::text[]);
rollback;

begin;
select tests.act_as('55555555-5555-4555-8555-555555555555');
set local role authenticated;
select tests.assert_visible_titles(array[
  'T03-general-mit','T04-it-null','T05-it-mit']::text[]);
rollback;

begin;
select tests.act_as('66666666-6666-4666-8666-666666666666');
set local role authenticated;
select tests.assert_visible_titles(array[
  'T08-hr-mhr','T10-hr-mhr-own']::text[]);
rollback;

begin;
select tests.act_as('77777777-7777-4777-8777-777777777777');
set local role authenticated;
select tests.assert_visible_titles(array[]::text[]);
rollback;

\echo 'PARTE C: anon no puede leer tasks'
begin;
set local role anon;
do $$
begin
  begin
    perform count(*) from public.tasks;
    raise exception 'RLS anon: pudo leer public.tasks';
  exception when insufficient_privilege then
    null;
  end;
end $$;
rollback;
