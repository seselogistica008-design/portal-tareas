-- ============================================================
-- 73_espacio_privado.sql
-- Mi espacio: acceso por identidad, RLS, fotos y proteccion del autor.
-- Solo PostgreSQL local. Orden: ... -> 72 -> 73.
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

\echo 'ESP-ACL-01: tabla, RLS, funciones, triggers y privilegios'
do $$
declare
  v_public int;
  v_relrowsecurity boolean;
  v_config text[];
begin
  if not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'private_space_entries'
      and c.relkind = 'r'
  ) then
    raise exception 'ESP-ACL-01: falta public.private_space_entries';
  end if;

  select c.relrowsecurity into v_relrowsecurity
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'private_space_entries';

  if v_relrowsecurity is not true then
    raise exception 'ESP-ACL-01: RLS no esta habilitada';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'private_space_entries'
      and column_name = 'entry_type'
      and data_type = 'text'
      and is_nullable = 'NO'
      and column_default like '''nota''%'
  ) then
    raise exception 'ESP-ACL-01: entry_type ausente, nullable o sin default nota';
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.private_space_entries'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%entry_type%'
      and pg_get_constraintdef(oid) like '%nota%'
      and pg_get_constraintdef(oid) like '%mensaje%'
  ) then
    raise exception 'ESP-ACL-01: falta el check de entry_type nota/mensaje';
  end if;

  if not exists (
    select 1
    from pg_proc p
    where p.oid = 'public.is_private_space_member()'::regprocedure
      and p.prosecdef = true
      and p.provolatile = 's'
      and 'search_path=""' = any(coalesce(p.proconfig, array[]::text[]))
  ) then
    raise exception 'ESP-ACL-01: is_private_space_member sin SECURITY DEFINER/STABLE/search_path=""';
  end if;

  if has_function_privilege('anon', 'public.is_private_space_member()', 'EXECUTE') then
    raise exception 'ESP-ACL-01: anon conserva EXECUTE en is_private_space_member';
  end if;

  if has_function_privilege('service_role', 'public.is_private_space_member()', 'EXECUTE') then
    raise exception 'ESP-ACL-01: service_role conserva EXECUTE en is_private_space_member';
  end if;

  if not has_function_privilege('authenticated', 'public.is_private_space_member()', 'EXECUTE') then
    raise exception 'ESP-ACL-01: authenticated sin EXECUTE en is_private_space_member';
  end if;

  select count(*) into v_public
  from pg_proc p
  cross join lateral aclexplode(
    coalesce(p.proacl, acldefault('f', p.proowner))
  ) a
  where p.oid = 'public.is_private_space_member()'::regprocedure
    and a.grantee = 0;

  if v_public > 0 then
    raise exception 'ESP-ACL-01: PUBLIC conserva EXECUTE en is_private_space_member';
  end if;

  select p.proconfig into v_config
  from pg_proc p
  where p.oid = 'public.protect_private_space_entry_update()'::regprocedure;

  if v_config is null or not ('search_path=""' = any(v_config)) then
    raise exception 'ESP-ACL-01: protect_private_space_entry_update sin search_path vacio: %', v_config;
  end if;

  if not exists (
    select 1
    from pg_proc p
    where p.oid = 'public.protect_private_space_entry_update()'::regprocedure
      and p.prosecdef = true
  ) then
    raise exception 'ESP-ACL-01: protect_private_space_entry_update sin SECURITY DEFINER';
  end if;

  if not exists (
    select 1
    from pg_trigger t
    where t.tgname = 'private_space_entries_protect'
      and t.tgrelid = 'public.private_space_entries'::regclass
      and not t.tgisinternal
      and t.tgenabled = 'O'
      and t.tgfoid = 'public.protect_private_space_entry_update()'::regprocedure
  ) then
    raise exception 'ESP-ACL-01: trigger private_space_entries_protect ausente o inactivo';
  end if;

  if not exists (
    select 1
    from pg_trigger t
    where t.tgname = 'private_space_entries_updated_at'
      and t.tgrelid = 'public.private_space_entries'::regclass
      and not t.tgisinternal
      and t.tgenabled = 'O'
      and t.tgfoid = 'public.set_updated_at()'::regprocedure
  ) then
    raise exception 'ESP-ACL-01: trigger private_space_entries_updated_at ausente o inactivo';
  end if;

  if not has_table_privilege('authenticated', 'public.private_space_entries', 'SELECT')
     or not has_table_privilege('authenticated', 'public.private_space_entries', 'INSERT')
     or not has_table_privilege('authenticated', 'public.private_space_entries', 'UPDATE')
     or not has_table_privilege('authenticated', 'public.private_space_entries', 'DELETE') then
    raise exception 'ESP-ACL-01: authenticated sin los cuatro privilegios';
  end if;

  if has_table_privilege('anon', 'public.private_space_entries', 'SELECT')
     or has_table_privilege('anon', 'public.private_space_entries', 'INSERT')
     or has_table_privilege('anon', 'public.private_space_entries', 'UPDATE')
     or has_table_privilege('anon', 'public.private_space_entries', 'DELETE') then
    raise exception 'ESP-ACL-01: anon conserva privilegios sobre la tabla';
  end if;

  select count(*) into v_public
  from pg_class c
  cross join lateral aclexplode(
    coalesce(c.relacl, acldefault('r', c.relowner))
  ) a
  where c.oid = 'public.private_space_entries'::regclass
    and a.grantee = 0
    and a.privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER');

  if v_public > 0 then
    raise exception 'ESP-ACL-01: PUBLIC conserva privilegios sobre la tabla';
  end if;

  if (
    select count(*)
    from pg_policies
    where schemaname = 'public'
      and tablename = 'private_space_entries'
      and policyname in (
        'private_space_entries_select_members',
        'private_space_entries_insert_members',
        'private_space_entries_update_members',
        'private_space_entries_delete_members'
      )
      and roles = array['authenticated']::name[]
  ) <> 4 then
    raise exception 'ESP-ACL-01: faltan politicas o alguna no es solo para authenticated';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'private_space_entries'
      and policyname = 'private_space_entries_select_members'
      and cmd = 'SELECT'
  ) or not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'private_space_entries'
      and policyname = 'private_space_entries_insert_members'
      and cmd = 'INSERT'
  ) or not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'private_space_entries'
      and policyname = 'private_space_entries_update_members'
      and cmd = 'UPDATE'
  ) or not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'private_space_entries'
      and policyname = 'private_space_entries_delete_members'
      and cmd = 'DELETE'
  ) then
    raise exception 'ESP-ACL-01: comandos de las politicas inesperados';
  end if;

  raise notice 'ESP-ACL-01 OK';
end $$;

\echo 'ESP-ACL-02: fotos, bucket privado y politicas de Storage'
do $$
declare
  v_public int;
  v_relrowsecurity boolean;
begin
  if not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'private_space_images'
      and c.relkind = 'r'
  ) then
    raise exception 'ESP-ACL-02: falta public.private_space_images';
  end if;

  select c.relrowsecurity into v_relrowsecurity
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'private_space_images';

  if v_relrowsecurity is not true then
    raise exception 'ESP-ACL-02: RLS de private_space_images no esta habilitada';
  end if;

  if not has_table_privilege('authenticated', 'public.private_space_images', 'SELECT')
     or not has_table_privilege('authenticated', 'public.private_space_images', 'INSERT')
     or not has_table_privilege('authenticated', 'public.private_space_images', 'DELETE') then
    raise exception 'ESP-ACL-02: authenticated sin SELECT/INSERT/DELETE en fotos';
  end if;

  if has_table_privilege('authenticated', 'public.private_space_images', 'UPDATE') then
    raise exception 'ESP-ACL-02: authenticated conserva UPDATE en fotos';
  end if;

  if has_table_privilege('anon', 'public.private_space_images', 'SELECT')
     or has_table_privilege('anon', 'public.private_space_images', 'INSERT')
     or has_table_privilege('anon', 'public.private_space_images', 'UPDATE')
     or has_table_privilege('anon', 'public.private_space_images', 'DELETE') then
    raise exception 'ESP-ACL-02: anon conserva privilegios sobre fotos';
  end if;

  select count(*) into v_public
  from pg_class c
  cross join lateral aclexplode(
    coalesce(c.relacl, acldefault('r', c.relowner))
  ) a
  where c.oid = 'public.private_space_images'::regclass
    and a.grantee = 0
    and a.privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER');

  if v_public > 0 then
    raise exception 'ESP-ACL-02: PUBLIC conserva privilegios sobre fotos';
  end if;

  if (
    select count(*)
    from pg_policies
    where schemaname = 'public'
      and tablename = 'private_space_images'
      and policyname in (
        'private_space_images_select_members',
        'private_space_images_insert_members',
        'private_space_images_delete_members'
      )
      and roles = array['authenticated']::name[]
  ) <> 3 then
    raise exception 'ESP-ACL-02: faltan politicas de fotos o alguna no es solo para authenticated';
  end if;

  if not exists (
    select 1
    from storage.buckets b
    where b.id = 'private-space-images'
      and b."public" = false
      and b.file_size_limit = 8388608
      and b.allowed_mime_types @> array['image/webp']::text[]
  ) then
    raise exception 'ESP-ACL-02: bucket private-space-images ausente, publico o con limites incorrectos';
  end if;

  if (
    select count(*)
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname in (
        'private_space_images_storage_read',
        'private_space_images_storage_insert',
        'private_space_images_storage_delete'
      )
      and roles = array['authenticated']::name[]
  ) <> 3 then
    raise exception 'ESP-ACL-02: faltan politicas de Storage para fotos';
  end if;

  raise notice 'ESP-ACL-02 OK';
end $$;

\echo 'ESP-01..10: identidad, fotos, autoria y aislamiento'
begin;

-- Fixtures locales de las dos identidades autorizadas.
select tests.act_as(null);

insert into auth.users (id, email, raw_user_meta_data) values
  ('1eb0a42a-e1b2-4c40-9be9-fc1c0320f780', 'berenice@example.test', '{"name":"Berenice"}'),
  ('c9881ce9-c55c-40fa-9cf0-12adcb67f62d', 'propietario@example.test', '{"name":"Propietario"}')
on conflict (id) do nothing;

insert into public.profiles (id, name, email, role, is_super_admin, active, department)
values
  ('1eb0a42a-e1b2-4c40-9be9-fc1c0320f780', 'Berenice', 'berenice@example.test', 'member', false, true, 'general'),
  ('c9881ce9-c55c-40fa-9cf0-12adcb67f62d', 'Propietario', 'propietario@example.test', 'admin', true, true, 'general')
on conflict (id) do update
  set name = excluded.name,
      email = excluded.email,
      role = excluded.role,
      is_super_admin = excluded.is_super_admin,
      active = excluded.active,
      department = excluded.department;

-- Las fixtures de 10_seed siguen siendo la referencia de terceros.
update public.profiles
   set role = 'admin', is_super_admin = true, active = true, department = 'general'
 where id = '11111111-1111-4111-8111-111111111111';

update public.profiles
   set role = 'member', is_super_admin = false, active = true, department = 'general'
 where id = '44444444-4444-4444-8444-444444444444';

\echo 'ESP-01: Berenice crea una entrada y el autor es ella'
select tests.act_as('1eb0a42a-e1b2-4c40-9be9-fc1c0320f780');
set local role authenticated;

insert into public.private_space_entries
  (id, author_id, title, body, created_at, updated_at)
values
  (
    'cccccccc-0000-4000-8000-000000000001',
    '1eb0a42a-e1b2-4c40-9be9-fc1c0320f780',
    'Nota de Berenice',
    'Contenido privado de Berenice.',
    now() - interval '3 days',
    now() - interval '2 days'
  );

do $$
begin
  if (
    select author_id
    from public.private_space_entries
    where id = 'cccccccc-0000-4000-8000-000000000001'
  ) <> '1eb0a42a-e1b2-4c40-9be9-fc1c0320f780' then
    raise exception 'ESP-01: author_id no es Berenice';
  end if;

  if (
    select entry_type
    from public.private_space_entries
    where id = 'cccccccc-0000-4000-8000-000000000001'
  ) <> 'nota' then
    raise exception 'ESP-01: entry_type por defecto no es nota';
  end if;

  raise notice 'ESP-01 OK';
end $$;

\echo 'ESP-02: Berenice no puede falsificar el autor'
do $$
begin
  begin
    insert into public.private_space_entries
      (id, author_id, title)
    values
      (
        'cccccccc-0000-4000-8000-000000000010',
        'c9881ce9-c55c-40fa-9cf0-12adcb67f62d',
        'Autor falsificado'
      );
    raise exception 'ESP-02: insert con autor ajeno permitido';
  exception when insufficient_privilege then
    null;
  end;

  raise notice 'ESP-02 OK';
end $$;

reset role;

\echo 'ESP-03: el propietario ve y edita la entrada de Berenice sin cambiar el autor'
select tests.act_as('c9881ce9-c55c-40fa-9cf0-12adcb67f62d');
set local role authenticated;

do $$
begin
  if (
    select count(*)
    from public.private_space_entries
    where id = 'cccccccc-0000-4000-8000-000000000001'
  ) <> 1 then
    raise exception 'ESP-03: el propietario no ve la entrada de Berenice';
  end if;
end $$;

update public.private_space_entries
   set title = 'Nota de Berenice editada',
       body = 'Contenido editado por el propietario.'
 where id = 'cccccccc-0000-4000-8000-000000000001';

do $$
begin
  if (
    select author_id
    from public.private_space_entries
    where id = 'cccccccc-0000-4000-8000-000000000001'
  ) <> '1eb0a42a-e1b2-4c40-9be9-fc1c0320f780' then
    raise exception 'ESP-03: el propietario cambio author_id';
  end if;

  if (
    select title
    from public.private_space_entries
    where id = 'cccccccc-0000-4000-8000-000000000001'
  ) <> 'Nota de Berenice editada' then
    raise exception 'ESP-03: el propietario no pudo editar el titulo';
  end if;

  raise notice 'ESP-03 OK';
end $$;

\echo 'ESP-04: el propietario crea un mensaje'
insert into public.private_space_entries
  (id, author_id, entry_type, title, body, created_at, updated_at)
values
  (
    'cccccccc-0000-4000-8000-000000000002',
    'c9881ce9-c55c-40fa-9cf0-12adcb67f62d',
    'mensaje',
    'Mensaje del propietario',
    'Contenido privado del propietario.',
    now() - interval '2 days',
    now() - interval '1 day'
  );

do $$
begin
  if (
    select author_id
    from public.private_space_entries
    where id = 'cccccccc-0000-4000-8000-000000000002'
  ) <> 'c9881ce9-c55c-40fa-9cf0-12adcb67f62d' then
    raise exception 'ESP-04: author_id no es el propietario';
  end if;

  if (
    select entry_type
    from public.private_space_entries
    where id = 'cccccccc-0000-4000-8000-000000000002'
  ) <> 'mensaje' then
    raise exception 'ESP-04: entry_type explicito no es mensaje';
  end if;

  raise notice 'ESP-04 OK';
end $$;

reset role;

\echo 'ESP-05: Berenice ve las dos entradas y edita la del propietario'
select tests.act_as('1eb0a42a-e1b2-4c40-9be9-fc1c0320f780');
set local role authenticated;

do $$
begin
  if (select count(*) from public.private_space_entries) <> 2 then
    raise exception 'ESP-05: Berenice no ve exactamente dos entradas';
  end if;
end $$;

update public.private_space_entries
   set entry_type = 'nota',
       title = 'Nota del propietario editada',
       body = 'Contenido editado por Berenice.'
 where id = 'cccccccc-0000-4000-8000-000000000002';

do $$
begin
  if (
    select author_id
    from public.private_space_entries
    where id = 'cccccccc-0000-4000-8000-000000000002'
  ) <> 'c9881ce9-c55c-40fa-9cf0-12adcb67f62d' then
    raise exception 'ESP-05: Berenice cambio author_id';
  end if;

  if (
    select entry_type
    from public.private_space_entries
    where id = 'cccccccc-0000-4000-8000-000000000002'
  ) <> 'nota' then
    raise exception 'ESP-05: Berenice no pudo cambiar entry_type a nota';
  end if;

  if (
    select title
    from public.private_space_entries
    where id = 'cccccccc-0000-4000-8000-000000000002'
  ) <> 'Nota del propietario editada' then
    raise exception 'ESP-05: Berenice no pudo editar el titulo';
  end if;

  raise notice 'ESP-05 OK';
end $$;

\echo 'ESP-05B: un entry_type invalido es rechazado'
do $$
begin
  begin
    insert into public.private_space_entries
      (id, author_id, entry_type, title)
    values
      (
        'cccccccc-0000-4000-8000-000000000014',
        '1eb0a42a-e1b2-4c40-9be9-fc1c0320f780',
        'otro',
        'Tipo invalido'
      );
    raise exception 'ESP-05B: se acepto un entry_type invalido';
  exception when check_violation then
    null;
  end;

  raise notice 'ESP-05B OK';
end $$;

\echo 'ESP-05C: Berenice registra una foto privada y su objeto de Storage'
insert into public.private_space_images (id, entry_id, storage_path, uploaded_by)
values (
  'dddddddd-0000-4000-8000-000000000001',
  'cccccccc-0000-4000-8000-000000000001',
  'cccccccc-0000-4000-8000-000000000001/foto-privada.webp',
  '1eb0a42a-e1b2-4c40-9be9-fc1c0320f780'
);

insert into storage.objects (bucket_id, name, owner)
values (
  'private-space-images',
  'cccccccc-0000-4000-8000-000000000001/foto-privada.webp',
  '1eb0a42a-e1b2-4c40-9be9-fc1c0320f780'
);

do $$
begin
  if (select count(*) from public.private_space_images) <> 1 then
    raise exception 'ESP-05C: Berenice no ve exactamente una foto';
  end if;

  if (
    select count(*)
    from storage.objects
    where bucket_id = 'private-space-images'
  ) <> 1 then
    raise exception 'ESP-05C: Berenice no ve el objeto de Storage';
  end if;

  begin
    insert into public.private_space_images
      (entry_id, storage_path, uploaded_by)
    values (
      'cccccccc-0000-4000-8000-000000000001',
      'cccccccc-0000-4000-8000-000000000001/foto-ajena.webp',
      'c9881ce9-c55c-40fa-9cf0-12adcb67f62d'
    );
    raise exception 'ESP-05C: se pudo falsificar uploaded_by';
  exception when insufficient_privilege then
    null;
  end;

  begin
    insert into storage.objects (bucket_id, name, owner)
    values (
      'private-space-images',
      'dddddddd-0000-4000-8000-000000000099/foto-invalida.webp',
      '1eb0a42a-e1b2-4c40-9be9-fc1c0320f780'
    );
    raise exception 'ESP-05C: se pudo subir una foto a una entrada inexistente';
  exception when insufficient_privilege then
    null;
  end;

  raise notice 'ESP-05C OK';
end $$;

reset role;

\echo 'ESP-05D: el propietario ve la foto de Berenice'
select tests.act_as('c9881ce9-c55c-40fa-9cf0-12adcb67f62d');
set local role authenticated;

do $$
begin
  if (select count(*) from public.private_space_images) <> 1 then
    raise exception 'ESP-05D: el propietario no ve la foto de Berenice';
  end if;

  if (
    select count(*)
    from storage.objects
    where bucket_id = 'private-space-images'
  ) <> 1 then
    raise exception 'ESP-05D: el propietario no ve el objeto de Storage';
  end if;

  raise notice 'ESP-05D OK';
end $$;

reset role;

\echo 'ESP-06: un superadmin ajeno no ve ni escribe el espacio'
select tests.act_as('11111111-1111-4111-8111-111111111111');
set local role authenticated;

do $$
begin
  if exists (select 1 from public.private_space_entries) then
    raise exception 'ESP-06: el superadmin ajeno ve entradas';
  end if;

  if exists (select 1 from public.private_space_images) then
    raise exception 'ESP-06: el superadmin ajeno ve fotos';
  end if;

  if exists (
    select 1 from storage.objects where bucket_id = 'private-space-images'
  ) then
    raise exception 'ESP-06: el superadmin ajeno ve objetos de Storage';
  end if;

  begin
    insert into public.private_space_entries
      (id, author_id, title)
    values
      (
        'cccccccc-0000-4000-8000-000000000011',
        '11111111-1111-4111-8111-111111111111',
        'Intento ajeno'
      );
    raise exception 'ESP-06: el superadmin ajeno pudo insertar';
  exception when insufficient_privilege then
    null;
  end;

  begin
    insert into public.private_space_images
      (entry_id, storage_path, uploaded_by)
    values (
      'cccccccc-0000-4000-8000-000000000001',
      'cccccccc-0000-4000-8000-000000000001/foto-ajena-2.webp',
      '11111111-1111-4111-8111-111111111111'
    );
    raise exception 'ESP-06: el superadmin ajeno pudo insertar una foto';
  exception when insufficient_privilege then
    null;
  end;

  update public.private_space_entries
     set title = 'Intento ajeno'
   where id = 'cccccccc-0000-4000-8000-000000000001';

  if found then
    raise exception 'ESP-06: el superadmin ajeno pudo actualizar';
  end if;

  delete from public.private_space_entries
   where id = 'cccccccc-0000-4000-8000-000000000001';

  if found then
    raise exception 'ESP-06: el superadmin ajeno pudo eliminar';
  end if;

  raise notice 'ESP-06 OK';
end $$;

reset role;

\echo 'ESP-07: un miembro activo ajeno tampoco ve el espacio'
select tests.act_as('44444444-4444-4444-8444-444444444444');
set local role authenticated;

do $$
begin
  if exists (select 1 from public.private_space_entries) then
    raise exception 'ESP-07: el miembro ajeno ve entradas';
  end if;

  if exists (select 1 from public.private_space_images) then
    raise exception 'ESP-07: el miembro ajeno ve fotos';
  end if;

  if exists (
    select 1 from storage.objects where bucket_id = 'private-space-images'
  ) then
    raise exception 'ESP-07: el miembro ajeno ve objetos de Storage';
  end if;

  raise notice 'ESP-07 OK';
end $$;

reset role;

\echo 'ESP-08: una identidad autorizada inactiva pierde el acceso'
select tests.act_as(null);

update public.profiles
   set active = false
 where id = 'c9881ce9-c55c-40fa-9cf0-12adcb67f62d';

select tests.act_as('c9881ce9-c55c-40fa-9cf0-12adcb67f62d');
set local role authenticated;

do $$
begin
  if exists (select 1 from public.private_space_entries) then
    raise exception 'ESP-08: el propietario inactivo ve entradas';
  end if;

  if exists (select 1 from public.private_space_images) then
    raise exception 'ESP-08: el propietario inactivo ve fotos';
  end if;

  if exists (
    select 1 from storage.objects where bucket_id = 'private-space-images'
  ) then
    raise exception 'ESP-08: el propietario inactivo ve objetos de Storage';
  end if;

  begin
    insert into public.private_space_entries
      (id, author_id, title)
    values
      (
        'cccccccc-0000-4000-8000-000000000012',
        'c9881ce9-c55c-40fa-9cf0-12adcb67f62d',
        'Intento inactivo'
      );
    raise exception 'ESP-08: el propietario inactivo pudo insertar';
  exception when insufficient_privilege then
    null;
  end;

  begin
    insert into public.private_space_images
      (entry_id, storage_path, uploaded_by)
    values (
      'cccccccc-0000-4000-8000-000000000001',
      'cccccccc-0000-4000-8000-000000000001/foto-inactiva.webp',
      'c9881ce9-c55c-40fa-9cf0-12adcb67f62d'
    );
    raise exception 'ESP-08: el propietario inactivo pudo insertar una foto';
  exception when insufficient_privilege then
    null;
  end;

  update public.private_space_entries
     set title = 'Intento inactivo'
   where id = 'cccccccc-0000-4000-8000-000000000001';

  if found then
    raise exception 'ESP-08: el propietario inactivo pudo actualizar';
  end if;

  delete from public.private_space_entries
   where id = 'cccccccc-0000-4000-8000-000000000001';

  if found then
    raise exception 'ESP-08: el propietario inactivo pudo eliminar';
  end if;

  raise notice 'ESP-08 OK';
end $$;

reset role;
select tests.act_as(null);

update public.profiles
   set active = true
 where id = 'c9881ce9-c55c-40fa-9cf0-12adcb67f62d';

\echo 'ESP-09: autor, id y created_at quedan protegidos; updated_at avanza'
select tests.act_as('c9881ce9-c55c-40fa-9cf0-12adcb67f62d');
set local role authenticated;

insert into public.private_space_entries
  (id, author_id, title, body, created_at, updated_at)
values
  (
    'cccccccc-0000-4000-8000-000000000003',
    'c9881ce9-c55c-40fa-9cf0-12adcb67f62d',
    'Entrada para proteccion',
    'Contenido inicial.',
    now() - interval '5 days',
    now() - interval '2 days'
  );

do $$
declare
  v_blocked boolean;
  v_before timestamptz;
  v_after timestamptz;
begin
  select updated_at into v_before
  from public.private_space_entries
  where id = 'cccccccc-0000-4000-8000-000000000003';

  update public.private_space_entries
     set body = 'Contenido actualizado.'
   where id = 'cccccccc-0000-4000-8000-000000000003';

  select updated_at into v_after
  from public.private_space_entries
  where id = 'cccccccc-0000-4000-8000-000000000003';

  if v_after is null or v_after <= v_before then
    raise exception 'ESP-09: updated_at no avanzo (% -> %)', v_before, v_after;
  end if;

  v_blocked := false;
  begin
    update public.private_space_entries
       set author_id = '1eb0a42a-e1b2-4c40-9be9-fc1c0320f780'
     where id = 'cccccccc-0000-4000-8000-000000000003';
  exception when raise_exception or insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'ESP-09: se pudo cambiar author_id';
  end if;

  v_blocked := false;
  begin
    update public.private_space_entries
       set id = 'cccccccc-0000-4000-8000-000000000013'
     where id = 'cccccccc-0000-4000-8000-000000000003';
  exception when raise_exception or insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'ESP-09: se pudo cambiar id';
  end if;

  v_blocked := false;
  begin
    update public.private_space_entries
       set created_at = now() - interval '10 days'
     where id = 'cccccccc-0000-4000-8000-000000000003';
  exception when raise_exception or insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'ESP-09: se pudo cambiar created_at';
  end if;

  raise notice 'ESP-09 OK';
end $$;

\echo 'ESP-09B: el propietario elimina la foto y su objeto de Storage'
delete from public.private_space_images
 where id = 'dddddddd-0000-4000-8000-000000000001';

delete from storage.objects
 where bucket_id = 'private-space-images'
   and name = 'cccccccc-0000-4000-8000-000000000001/foto-privada.webp';

do $$
begin
  if exists (
    select 1
    from public.private_space_images
    where id = 'dddddddd-0000-4000-8000-000000000001'
  ) then
    raise exception 'ESP-09B: no se elimino la foto';
  end if;

  if exists (
    select 1
    from storage.objects
    where bucket_id = 'private-space-images'
      and name = 'cccccccc-0000-4000-8000-000000000001/foto-privada.webp'
  ) then
    raise exception 'ESP-09B: no se elimino el objeto de Storage';
  end if;

  raise notice 'ESP-09B OK';
end $$;

reset role;

\echo 'ESP-10: cualquiera de las dos personas puede eliminar entradas'
select tests.act_as('1eb0a42a-e1b2-4c40-9be9-fc1c0320f780');
set local role authenticated;

delete from public.private_space_entries
 where id = 'cccccccc-0000-4000-8000-000000000002';

do $$
begin
  if exists (
    select 1
    from public.private_space_entries
    where id = 'cccccccc-0000-4000-8000-000000000002'
  ) then
    raise exception 'ESP-10: Berenice no pudo eliminar la entrada del propietario';
  end if;
end $$;

reset role;

select tests.act_as('c9881ce9-c55c-40fa-9cf0-12adcb67f62d');
set local role authenticated;

delete from public.private_space_entries
 where id = 'cccccccc-0000-4000-8000-000000000001';

do $$
begin
  if exists (
    select 1
    from public.private_space_entries
    where id = 'cccccccc-0000-4000-8000-000000000001'
  ) then
    raise exception 'ESP-10: el propietario no pudo eliminar la entrada de Berenice';
  end if;

  raise notice 'ESP-10 OK';
end $$;

reset role;

\echo 'ESP-11: anon no tiene acceso ni privilegios de tabla'
set local role anon;

do $$
begin
  begin
    perform 1 from public.private_space_entries;
    raise exception 'ESP-11: anon pudo consultar la tabla';
  exception when insufficient_privilege then
    null;
  end;

  begin
    insert into public.private_space_entries
      (author_id, title)
    values
      (
        '1eb0a42a-e1b2-4c40-9be9-fc1c0320f780',
        'Intento anon'
      );
    raise exception 'ESP-11: anon pudo insertar';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform 1 from public.private_space_images;
    raise exception 'ESP-11: anon pudo consultar las fotos';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform 1 from storage.objects where bucket_id = 'private-space-images';
    raise exception 'ESP-11: anon pudo consultar objetos de Storage';
  exception when insufficient_privilege then
    null;
  end;

  raise notice 'ESP-11 OK';
end $$;

reset role;
rollback;
