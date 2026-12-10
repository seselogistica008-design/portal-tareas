-- ============================================================
-- 72_proteccion_historial_recursos.sql
-- Hallazgo A: task_history solo SELECT; el trigger SECURITY DEFINER
-- sigue registrando cambios legítimos.
-- Hallazgo B: resources.id y resources.created_by no se pueden cambiar
-- salvo superadmin general o auth.uid() IS NULL.
-- Solo PostgreSQL local. Orden: ... -> 71 -> 72.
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

\echo 'HIS-ACL-01: task_history solo SELECT para authenticated'
-- has_table_privilege evalúa privilegios efectivos, incluida la herencia
-- de roles y los grants a PUBLIC.
do $$
declare
  v_public int;
begin
  if has_table_privilege('authenticated', 'public.task_history', 'INSERT')
     or has_table_privilege('authenticated', 'public.task_history', 'UPDATE')
     or has_table_privilege('authenticated', 'public.task_history', 'DELETE')
     or has_table_privilege('authenticated', 'public.task_history', 'TRUNCATE')
     or has_table_privilege('authenticated', 'public.task_history', 'REFERENCES')
     or has_table_privilege('authenticated', 'public.task_history', 'TRIGGER') then
    raise exception 'HIS-ACL-01: authenticated conserva privilegios de escritura';
  end if;

  if has_table_privilege('anon', 'public.task_history', 'INSERT')
     or has_table_privilege('anon', 'public.task_history', 'UPDATE')
     or has_table_privilege('anon', 'public.task_history', 'DELETE')
     or has_table_privilege('anon', 'public.task_history', 'TRUNCATE')
     or has_table_privilege('anon', 'public.task_history', 'REFERENCES')
     or has_table_privilege('anon', 'public.task_history', 'TRIGGER') then
    raise exception 'HIS-ACL-01: anon conserva privilegios de escritura';
  end if;

  if not has_table_privilege('authenticated', 'public.task_history', 'SELECT') then
    raise exception 'HIS-ACL-01: authenticated sin SELECT';
  end if;

  if exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'task_history'
      and policyname = 'task_history_insert_visible'
  ) then
    raise exception 'HIS-ACL-01: task_history_insert_visible sigue presente';
  end if;

  select count(*) into v_public
  from pg_class c
  cross join lateral aclexplode(
    coalesce(c.relacl, acldefault('r', c.relowner))
  ) a
  where c.oid = 'public.task_history'::regclass
    and a.grantee = 0
    and a.privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER');

  if v_public > 0 then
    raise exception 'HIS-ACL-01: PUBLIC conserva privilegios de escritura';
  end if;

  raise notice 'HIS-ACL-01 OK';
end $$;

\echo 'HIS-01..05: historial automático y escritura directa bloqueada'
begin;
select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;

insert into public.tasks (title, department)
values ('T12-history-acl', 'general');

do $$
declare
  v_blocked boolean;
begin
  v_blocked := false;
  begin
    insert into public.task_history (task_id, user_id, action, old_value, new_value)
    select id, auth.uid(), 'created', null, 'falso'
    from public.tasks
    where title = 'T12-history-acl';
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'HIS-01: insert directo permitido';
  end if;

  v_blocked := false;
  begin
    update public.task_history
       set new_value = 'falso'
     where task_id = (select id from public.tasks where title = 'T12-history-acl');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'HIS-02: update directo permitido';
  end if;

  v_blocked := false;
  begin
    delete from public.task_history
     where task_id = (select id from public.tasks where title = 'T12-history-acl');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'HIS-03: delete directo permitido';
  end if;

  update public.tasks
     set status = 'doing'
   where title = 'T12-history-acl';

  if (
    select count(*)
    from public.task_history h
    join public.tasks t on t.id = h.task_id
    where t.title = 'T12-history-acl'
      and h.action = 'created'
  ) <> 1 then
    raise exception 'HIS-04: falta el registro automático created';
  end if;

  if (
    select count(*)
    from public.task_history h
    join public.tasks t on t.id = h.task_id
    where t.title = 'T12-history-acl'
      and h.action = 'status'
  ) <> 1 then
    raise exception 'HIS-05: falta el registro automático status';
  end if;
end $$;

reset role;
rollback;

\echo 'REC-ACL-01: protect_resource_update y resources_protect'
do $$
declare
  v_config text[];
begin
  select proconfig into v_config
  from pg_proc
  where oid = 'public.protect_resource_update()'::regprocedure;

  if v_config is null or not ('search_path=""' = any(v_config)) then
    raise exception 'REC-ACL-01: protect_resource_update sin search_path vacío: %', v_config;
  end if;

  if not exists (
    select 1
    from pg_proc
    where oid = 'public.protect_resource_update()'::regprocedure
      and prosecdef = true
  ) then
    raise exception 'REC-ACL-01: protect_resource_update sin SECURITY DEFINER';
  end if;

  if not exists (
    select 1
    from pg_trigger
    where tgname = 'resources_protect'
      and tgrelid = 'public.resources'::regclass
      and not tgisinternal
      and tgenabled = 'O'
      and tgfoid = 'public.protect_resource_update()'::regprocedure
  ) then
    raise exception 'REC-ACL-01: trigger resources_protect ausente o inactivo';
  end if;

  raise notice 'REC-ACL-01 OK';
end $$;

\echo 'REC-01: MGEN edita su recurso all; created_by/id bloqueados'
begin;
insert into public.resources (id, title, url, audience, created_by)
values (
  'bbbbbbbb-0000-4000-8000-000000000001',
  'R-MGEN-all',
  'https://example.test/r-mgen-all',
  'all',
  '44444444-4444-4444-8444-444444444444'
);

select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;

update public.resources
   set title = 'R-MGEN-all-edit'
 where id = 'bbbbbbbb-0000-4000-8000-000000000001';

do $$
declare
  v_blocked boolean;
begin
  v_blocked := false;
  begin
    update public.resources
       set created_by = '22222222-2222-4222-8222-222222222222'
     where id = 'bbbbbbbb-0000-4000-8000-000000000001';
  exception when raise_exception or insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'REC-01: MGEN cambió created_by';
  end if;

  v_blocked := false;
  begin
    update public.resources
       set id = 'bbbbbbbb-0000-4000-8000-000000000002'
     where id = 'bbbbbbbb-0000-4000-8000-000000000001';
  exception when raise_exception or insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'REC-01: MGEN cambió el id';
  end if;
end $$;

reset role;
rollback;

\echo 'REC-02: AIT edita un recurso it; created_by/id bloqueados'
begin;
insert into public.resources (id, title, url, audience, created_by)
values (
  'bbbbbbbb-0000-4000-8000-000000000003',
  'R-AIT-it',
  'https://example.test/r-ait-it',
  'it',
  '22222222-2222-4222-8222-222222222222'
);

select tests.act_as('22222222-2222-4222-8222-222222222222');
set local role authenticated;

update public.resources
   set title = 'R-AIT-it-edit'
 where id = 'bbbbbbbb-0000-4000-8000-000000000003';

do $$
declare
  v_blocked boolean;
begin
  v_blocked := false;
  begin
    update public.resources
       set created_by = '44444444-4444-4444-8444-444444444444'
     where id = 'bbbbbbbb-0000-4000-8000-000000000003';
  exception when raise_exception or insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'REC-02: AIT cambió created_by';
  end if;

  v_blocked := false;
  begin
    update public.resources
       set id = 'bbbbbbbb-0000-4000-8000-000000000004'
     where id = 'bbbbbbbb-0000-4000-8000-000000000003';
  exception when raise_exception or insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'REC-02: AIT cambió el id';
  end if;
end $$;

reset role;
rollback;

\echo 'REC-03: MGEN no puede actualizar un recurso ajeno (RLS intacta)'
begin;
insert into public.resources (id, title, url, audience, created_by)
values (
  'bbbbbbbb-0000-4000-8000-000000000005',
  'R-AIT-it-ajeno',
  'https://example.test/r-ait-it-ajeno',
  'it',
  '22222222-2222-4222-8222-222222222222'
);

select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;

do $$
declare
  v_rows int;
begin
  update public.resources
     set title = 'R-AIT-it-ajeno-edit'
   where id = 'bbbbbbbb-0000-4000-8000-000000000005';

  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'REC-03: MGEN actualizó un recurso ajeno (%)', v_rows;
  end if;
end $$;

reset role;
rollback;

\echo 'REC-04: el superadmin puede cambiar created_by e id'
begin;
insert into public.resources (id, title, url, audience, created_by)
values (
  'bbbbbbbb-0000-4000-8000-000000000006',
  'R-SA-it',
  'https://example.test/r-sa-it',
  'it',
  '22222222-2222-4222-8222-222222222222'
);

select tests.act_as('11111111-1111-4111-8111-111111111111');
set local role authenticated;

do $$
declare
  v_rows int;
begin
  update public.resources
     set id = 'bbbbbbbb-0000-4000-8000-000000000007',
         created_by = '44444444-4444-4444-8444-444444444444'
   where id = 'bbbbbbbb-0000-4000-8000-000000000006';

  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'REC-04: el superadmin no pudo actualizar (%)', v_rows;
  end if;

  if not exists (
    select 1
    from public.resources
    where id = 'bbbbbbbb-0000-4000-8000-000000000007'
      and created_by = '44444444-4444-4444-8444-444444444444'
  ) then
    raise exception 'REC-04: no se guardaron id/created_by';
  end if;
end $$;

reset role;
rollback;

-- REC-05 se ejecuta como postgres: no se asume el rol authenticated.
-- auth.uid() es NULL y RLS no aplica al rol privilegiado; esta prueba
-- verifica la excepción del trigger, no un bypass de RLS para el cliente.
\echo 'REC-05: contexto de mantenimiento con auth.uid() NULL; cambia created_by/id'
begin;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '', true);

insert into public.resources (id, title, url, audience, created_by)
values (
  'bbbbbbbb-0000-4000-8000-000000000008',
  'R-NULL-it',
  'https://example.test/r-null-it',
  'it',
  '22222222-2222-4222-8222-222222222222'
);

do $$
declare
  v_rows int;
begin
  update public.resources
     set id = 'bbbbbbbb-0000-4000-8000-000000000009',
         created_by = '44444444-4444-4444-8444-444444444444'
   where id = 'bbbbbbbb-0000-4000-8000-000000000008';

  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'REC-05: auth.uid() NULL no pudo actualizar (%)', v_rows;
  end if;

  if not exists (
    select 1
    from public.resources
    where id = 'bbbbbbbb-0000-4000-8000-000000000009'
      and created_by = '44444444-4444-4444-8444-444444444444'
  ) then
    raise exception 'REC-05: no se guardaron id/created_by con auth.uid() NULL';
  end if;
end $$;

rollback;

-- REC-06: rol authenticated con claims vacíos. El trigger permite la
-- actualización por auth.uid() NULL, pero RLS sigue filtrando la fila:
-- el cliente no puede modificar el recurso aunque el trigger no lo bloquee.
\echo 'REC-06: authenticated sin identidad no puede actualizar (RLS)'
begin;
insert into public.resources (id, title, url, audience, created_by)
values (
  'bbbbbbbb-0000-4000-8000-00000000000a',
  'R-NULL-auth',
  'https://example.test/r-null-auth',
  'it',
  '22222222-2222-4222-8222-222222222222'
);

select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '', true);
set local role authenticated;

do $$
declare
  v_rows int;
begin
  update public.resources
     set title = 'R-NULL-auth-edit'
   where id = 'bbbbbbbb-0000-4000-8000-00000000000a';

  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'REC-06: RLS permitió actualizar sin identidad (%)', v_rows;
  end if;
end $$;

reset role;

do $$
begin
  if (
    select title
    from public.resources
    where id = 'bbbbbbbb-0000-4000-8000-00000000000a'
  ) <> 'R-NULL-auth' then
    raise exception 'REC-06: la fila cambió a pesar de RLS';
  end if;
end $$;

rollback;
