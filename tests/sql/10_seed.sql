-- ============================================================
-- 10_seed.sql · fixtures del portal para PostgreSQL local
--
-- Limpieza limitada a los IDs y títulos reservados por este archivo.
-- Al borrar auth.users, profiles cae por cascada y las tareas que
-- apunten a esas personas quedan con created_by/assignee_id NULL.
-- Esos IDs son exclusivamente de prueba.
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

begin;

create schema if not exists tests;
grant usage on schema tests to public;

create or replace function tests.act_as(p_uid uuid) returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', p_uid::text, 'role', 'authenticated')::text,
    true
  );
end;
$$;

-- Comprueba la visibilidad real bajo el rol actual (SECURITY INVOKER).
create or replace function tests.assert_visible_titles(p_expected text[]) returns void
language plpgsql
as $$
declare
  v_actual text[];
begin
  select coalesce(array_agg(title order by title), '{}')
    into v_actual
    from public.tasks
   where title ~ '^T[0-9]{2}-';

  if v_actual is distinct from p_expected then
    raise exception 'RLS visible=% esperado=%', v_actual, p_expected;
  end if;
end;
$$;

grant execute on function tests.act_as(uuid) to public;
grant execute on function tests.assert_visible_titles(text[]) to public;

-- 1. Limpieza limitada a fixtures reservados.
delete from public.tasks
 where id in (
   'aaaaaaaa-0000-4000-8000-000000000001',
   'aaaaaaaa-0000-4000-8000-000000000002',
   'aaaaaaaa-0000-4000-8000-000000000003',
   'aaaaaaaa-0000-4000-8000-000000000004',
   'aaaaaaaa-0000-4000-8000-000000000005',
   'aaaaaaaa-0000-4000-8000-000000000006',
   'aaaaaaaa-0000-4000-8000-000000000007',
   'aaaaaaaa-0000-4000-8000-000000000008',
   'aaaaaaaa-0000-4000-8000-000000000009',
   'aaaaaaaa-0000-4000-8000-000000000010'
 )
    or title in (
   'T01-general-null',
   'T02-general-mgen',
   'T03-general-mit',
   'T04-it-null',
   'T05-it-mit',
   'T06-it-mgen',
   'T07-hr-null',
   'T08-hr-mhr',
   'T09-hr-mgen',
   'T10-hr-mhr-own'
 );

delete from auth.users
 where id in (
   '11111111-1111-4111-8111-111111111111',
   '22222222-2222-4222-8222-222222222222',
   '33333333-3333-4333-8333-333333333333',
   '44444444-4444-4444-8444-444444444444',
   '55555555-5555-4555-8555-555555555555',
   '66666666-6666-4666-8666-666666666666',
   '77777777-7777-4777-8777-777777777777'
 );

-- 2. Personas. handle_new_user crea el perfil inactivo.
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-4111-8111-111111111111','sa@example.test','{"name":"SA"}'),
  ('22222222-2222-4222-8222-222222222222','ait@example.test','{"name":"AIT"}'),
  ('33333333-3333-4333-8333-333333333333','ahr@example.test','{"name":"AHR"}'),
  ('44444444-4444-4444-8444-444444444444','mgen@example.test','{"name":"MGEN"}'),
  ('55555555-5555-4555-8555-555555555555','mit@example.test','{"name":"MIT"}'),
  ('66666666-6666-4666-8666-666666666666','mhr@example.test','{"name":"MHR"}'),
  ('77777777-7777-4777-8777-777777777777','inact@example.test','{"name":"INACT"}');

update public.profiles set role='admin',  is_super_admin=true,  active=true,  department='general' where id='11111111-1111-4111-8111-111111111111';
update public.profiles set role='admin',  is_super_admin=false, active=true,  department='it'      where id='22222222-2222-4222-8222-222222222222';
update public.profiles set role='admin',  is_super_admin=false, active=true,  department='hr'      where id='33333333-3333-4333-8333-333333333333';
update public.profiles set role='member', is_super_admin=false, active=true,  department='general' where id='44444444-4444-4444-8444-444444444444';
update public.profiles set role='member', is_super_admin=false, active=true,  department='it'      where id='55555555-5555-4555-8555-555555555555';
update public.profiles set role='member', is_super_admin=false, active=true,  department='hr'      where id='66666666-6666-4666-8666-666666666666';
update public.profiles set role='member', is_super_admin=false, active=false, department='general' where id='77777777-7777-4777-8777-777777777777';

-- 3. Tareas de referencia.
insert into public.tasks (id, title, department, assignee_id, created_by, status, priority, description) values
  ('aaaaaaaa-0000-4000-8000-000000000001','T01-general-null','general',null,'11111111-1111-4111-8111-111111111111','todo','medium',''),
  ('aaaaaaaa-0000-4000-8000-000000000002','T02-general-mgen','general','44444444-4444-4444-8444-444444444444','11111111-1111-4111-8111-111111111111','todo','medium',''),
  ('aaaaaaaa-0000-4000-8000-000000000003','T03-general-mit','general','55555555-5555-4555-8555-555555555555','11111111-1111-4111-8111-111111111111','todo','medium',''),
  ('aaaaaaaa-0000-4000-8000-000000000004','T04-it-null','it',null,'22222222-2222-4222-8222-222222222222','todo','medium',''),
  ('aaaaaaaa-0000-4000-8000-000000000005','T05-it-mit','it','55555555-5555-4555-8555-555555555555','22222222-2222-4222-8222-222222222222','todo','medium',''),
  ('aaaaaaaa-0000-4000-8000-000000000006','T06-it-mgen','it','44444444-4444-4444-8444-444444444444','44444444-4444-4444-8444-444444444444','todo','medium',''),
  ('aaaaaaaa-0000-4000-8000-000000000007','T07-hr-null','hr',null,'33333333-3333-4333-8333-333333333333','todo','medium',''),
  ('aaaaaaaa-0000-4000-8000-000000000008','T08-hr-mhr','hr','66666666-6666-4666-8666-666666666666','33333333-3333-4333-8333-333333333333','todo','medium',''),
  ('aaaaaaaa-0000-4000-8000-000000000009','T09-hr-mgen','hr','44444444-4444-4444-8444-444444444444','44444444-4444-4444-8444-444444444444','todo','medium',''),
  ('aaaaaaaa-0000-4000-8000-000000000010','T10-hr-mhr-own','hr','66666666-6666-4666-8666-666666666666','66666666-6666-4666-8666-666666666666','todo','medium','');

-- 4. Validación explícita de los fixtures (no reutilizar datos viejos).
do $$
declare
  v_profiles int;
  v_tasks int;
begin
  select count(*) into v_profiles
  from public.profiles p
  join (values
    ('11111111-1111-4111-8111-111111111111'::uuid,'admin', true,  true,  'general'),
    ('22222222-2222-4222-8222-222222222222'::uuid,'admin', false, true,  'it'),
    ('33333333-3333-4333-8333-333333333333'::uuid,'admin', false, true,  'hr'),
    ('44444444-4444-4444-8444-444444444444'::uuid,'member',false, true,  'general'),
    ('55555555-5555-4555-8555-555555555555'::uuid,'member',false, true,  'it'),
    ('66666666-6666-4666-8666-666666666666'::uuid,'member',false, true,  'hr'),
    ('77777777-7777-4777-8777-777777777777'::uuid,'member',false, false, 'general')
  ) as v(id, role, is_super_admin, active, department)
    on v.id = p.id
  where p.role = v.role
    and p.is_super_admin = v.is_super_admin
    and p.active = v.active
    and p.department = v.department;

  if v_profiles <> 7 then
    raise exception 'SEED: % de 7 perfiles no coinciden', 7 - v_profiles;
  end if;

  select count(*) into v_tasks
  from public.tasks t
  join (values
    ('aaaaaaaa-0000-4000-8000-000000000001'::uuid,'general',null::uuid,'11111111-1111-4111-8111-111111111111'::uuid),
    ('aaaaaaaa-0000-4000-8000-000000000002'::uuid,'general','44444444-4444-4444-8444-444444444444'::uuid,'11111111-1111-4111-8111-111111111111'::uuid),
    ('aaaaaaaa-0000-4000-8000-000000000003'::uuid,'general','55555555-5555-4555-8555-555555555555'::uuid,'11111111-1111-4111-8111-111111111111'::uuid),
    ('aaaaaaaa-0000-4000-8000-000000000004'::uuid,'it',null::uuid,'22222222-2222-4222-8222-222222222222'::uuid),
    ('aaaaaaaa-0000-4000-8000-000000000005'::uuid,'it','55555555-5555-4555-8555-555555555555'::uuid,'22222222-2222-4222-8222-222222222222'::uuid),
    ('aaaaaaaa-0000-4000-8000-000000000006'::uuid,'it','44444444-4444-4444-8444-444444444444'::uuid,'44444444-4444-4444-8444-444444444444'::uuid),
    ('aaaaaaaa-0000-4000-8000-000000000007'::uuid,'hr',null::uuid,'33333333-3333-4333-8333-333333333333'::uuid),
    ('aaaaaaaa-0000-4000-8000-000000000008'::uuid,'hr','66666666-6666-4666-8666-666666666666'::uuid,'33333333-3333-4333-8333-333333333333'::uuid),
    ('aaaaaaaa-0000-4000-8000-000000000009'::uuid,'hr','44444444-4444-4444-8444-444444444444'::uuid,'44444444-4444-4444-8444-444444444444'::uuid),
    ('aaaaaaaa-0000-4000-8000-000000000010'::uuid,'hr','66666666-6666-4666-8666-666666666666'::uuid,'66666666-6666-4666-8666-666666666666'::uuid)
  ) as v(id, department, assignee_id, created_by)
    on v.id = t.id
  where t.department = v.department
    and t.assignee_id is not distinct from v.assignee_id
    and t.created_by is not distinct from v.created_by;

  if v_tasks <> 10 then
    raise exception 'SEED: % de 10 tareas no coinciden', 10 - v_tasks;
  end if;

  raise notice 'SEED OK: 7 personas y 10 tareas verificadas';
end $$;

commit;
