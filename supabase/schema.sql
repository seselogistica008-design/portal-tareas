-- ============================================================
--  Portal de Tareas
--  Esquema completo para Supabase (PostgreSQL + Auth + RLS)
--
--  Para una instalación nueva:
--   1. Abre tu proyecto en https://supabase.com
--   2. Ve a "SQL Editor" → "New query"
--   3. Pega todo este archivo y pulsa "Run"
--
--  Si la base de datos ya existe, no reejecutes este archivo:
--  aplica las migraciones internas desde el respaldo privado del equipo.
-- ============================================================

create extension if not exists "pgcrypto";

-- ============================================================
-- 1. Tablas
-- ============================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  email text not null default '',
  -- Legado sin uso; conservar hasta una decisión explícita de retención.
  teams_email text not null default '' check (
    teams_email = '' or teams_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  ),
  avatar_path text not null default '' check (
    avatar_path = '' or avatar_path ~ '^[0-9a-f-]{36}/avatar$'
  ),
  preferences jsonb not null default '{}'::jsonb check (jsonb_typeof(preferences) = 'object'),
  role text not null default 'member' check (role in ('admin', 'member')),
  is_super_admin boolean not null default false,
  department text not null default 'general' check (department in ('general', 'it', 'hr')),
  active boolean not null default false,
  color text not null default '#0066f9' check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 200),
  description text not null default '' check (char_length(description) <= 8000),
  status text not null default 'todo' check (status in ('todo', 'doing', 'review', 'done')),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  department text not null default 'general' check (department in ('general', 'it', 'hr')),
  assignee_id uuid references public.profiles(id) on delete set null,
  assignee_ids uuid[] not null default '{}',
  created_by uuid references public.profiles(id) on delete set null,
  due_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  body text not null check (char_length(body) between 1 and 3000),
  created_at timestamptz not null default now()
);

create table if not exists public.resources (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  url text not null check (url ~* '^https?://'),
  description text not null default '' check (char_length(description) <= 500),
  category text not null default 'General' check (char_length(category) <= 40),
  audience text not null default 'all' check (audience in ('all', 'hr', 'both', 'it', 'everyone')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists tasks_status_idx on public.tasks(status);
create index if not exists tasks_assignee_idx on public.tasks(assignee_id);
create index if not exists tasks_assignee_ids_idx on public.tasks using gin (assignee_ids);
create index if not exists tasks_department_idx on public.tasks(department);
create index if not exists tasks_department_status_idx on public.tasks(department, status);
create index if not exists tasks_assignee_status_idx on public.tasks(assignee_id, status);
create index if not exists tasks_updated_idx on public.tasks(updated_at desc);
create index if not exists comments_task_idx on public.comments(task_id);
create index if not exists comments_task_created_idx on public.comments(task_id, created_at);
create index if not exists profiles_active_idx on public.profiles(active);
create index if not exists profiles_department_active_idx on public.profiles(department, active);
create index if not exists resources_category_idx on public.resources(category);
create index if not exists resources_created_idx on public.resources(created_at desc);
create index if not exists resources_audience_created_idx on public.resources(audience, created_at desc);
create unique index if not exists resources_url_unique_idx on public.resources(lower(btrim(url)));

create table if not exists public.resource_favorites (
  user_id uuid not null references public.profiles(id) on delete cascade,
  resource_id uuid not null references public.resources(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, resource_id)
);

create index if not exists resource_favorites_resource_idx
  on public.resource_favorites(resource_id);

-- ============================================================
-- 2. Funciones de permisos
-- ============================================================

create or replace function public.is_active()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active = true
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active = true
      and p.role = 'admin'
  );
$$;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active = true
      and p.role = 'admin'
      and p.is_super_admin = true
  );
$$;

create or replace function public.current_department()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.department
  from public.profiles p
  where p.id = auth.uid()
    and p.active = true
  limit 1;
$$;

create or replace function public.is_area_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active = true
      and p.role = 'admin'
      and p.is_super_admin = false
  );
$$;

create or replace function public.is_hr()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active = true
      and p.department = 'hr'
  );
$$;

create or replace function public.is_it()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active = true
      and p.department = 'it'
  );
$$;

create or replace function public.can_view_task(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tasks t
    join public.profiles me on me.id = auth.uid() and me.active = true
    where t.id = p_task_id
      and (
        (me.role = 'admin' and me.is_super_admin = true)
        or auth.uid() = any(t.assignee_ids)
        or t.created_by = auth.uid()
        or (me.role = 'admin' and me.is_super_admin = false and me.department = t.department)
        or (
          me.role <> 'admin'
          and me.department = t.department
          and coalesce(cardinality(t.assignee_ids), 0) = 0
          and me.department <> 'hr'
        )
      )
  );
$$;

-- Visibilidad evaluada con las columnas de la fila, sin releer public.tasks.
-- Esto permite INSERT ... RETURNING con la fila recién creada.
create or replace function public.can_view_task_row(
  p_department text,
  p_assignee_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles me
    where me.id = auth.uid()
      and me.active = true
      and (
        (me.role = 'admin' and me.is_super_admin = true)
        or p_assignee_id = auth.uid()
        or (
          me.role = 'admin'
          and me.is_super_admin = false
          and me.department = p_department
        )
        or (
          me.role <> 'admin'
          and me.department = p_department
          and p_assignee_id is null
          and me.department <> 'hr'
        )
      )
  );
$$;

create or replace function public.can_view_task_row_ids(
  p_department text,
  p_assignee_ids uuid[],
  p_created_by uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles me
    where me.id = auth.uid()
      and me.active = true
      and (
        (me.role = 'admin' and me.is_super_admin = true)
        or auth.uid() = any(p_assignee_ids)
        or p_created_by = auth.uid()
        or (
          me.role = 'admin'
          and me.is_super_admin = false
          and me.department = p_department
        )
        or (
          me.role <> 'admin'
          and me.department = p_department
          and coalesce(cardinality(p_assignee_ids), 0) = 0
          and me.department <> 'hr'
        )
      )
  );
$$;

create or replace function public.can_create_task(
  p_department text,
  p_assignee uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles me
    where me.id = auth.uid()
      and me.active = true
      and (
        p_assignee is null
        or exists (
          select 1
          from public.profiles p
          where p.id = p_assignee
            and p.active = true
        )
      )
      and (
        (
          me.role = 'admin'
          and me.is_super_admin = true
        )
        or (
          me.role = 'admin'
          and me.is_super_admin = false
          and me.department = p_department
          and (
            p_assignee is null
            or exists (
              select 1
              from public.profiles p
              where p.id = p_assignee
                and p.department = me.department
            )
          )
        )
        or (
          me.role = 'member'
          and me.department = p_department
          and (
            p_assignee = auth.uid()
            or (
              p_assignee is null
              and me.department <> 'hr'
            )
          )
        )
      )
  );
$$;

create or replace function public.can_create_task(
  p_department text,
  p_assignee_ids uuid[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles me
    where me.id = auth.uid()
      and me.active = true
      and (
        coalesce(cardinality(p_assignee_ids), 0) = 0
        or not exists (
          select 1
          from unnest(p_assignee_ids) as assigned(uid)
          where not exists (
            select 1
            from public.profiles p
            where p.id = assigned.uid
              and p.active = true
          )
        )
      )
      and (
        (
          me.role = 'admin'
          and me.is_super_admin = true
        )
        or (
          me.role = 'admin'
          and me.is_super_admin = false
          and me.department = p_department
          and (
            coalesce(cardinality(p_assignee_ids), 0) = 0
            or not exists (
              select 1
              from unnest(p_assignee_ids) as assigned(uid)
              join public.profiles p on p.id = assigned.uid
              where p.role = 'admin'
                and p.is_super_admin = true
            )
          )
          and (
            coalesce(cardinality(p_assignee_ids), 0) = 0
            or not exists (
              select 1
              from unnest(p_assignee_ids) as assigned(uid)
              where not exists (
                select 1
                from public.profiles p
                where p.id = assigned.uid
                  and p.department = me.department
              )
            )
          )
        )
        or (
          me.role = 'member'
          and me.department = p_department
          and (
            (
              cardinality(p_assignee_ids) = 1
              and p_assignee_ids[1] = auth.uid()
            )
            or (
              coalesce(cardinality(p_assignee_ids), 0) = 0
              and me.department <> 'hr'
            )
          )
        )
      )
  );
$$;

-- RPC mínimo para la pantalla de cuenta pendiente. No expone el perfil completo.
create or replace function public.get_my_access_state()
returns table (
  id uuid,
  name text,
  active boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.name, p.active
  from public.profiles p
  where p.id = auth.uid()
  limit 1;
$$;

-- ============================================================
-- 3. Perfil automático al crear un usuario en Supabase Auth
-- ============================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  display_name text;
begin
  display_name := coalesce(
    nullif(new.raw_user_meta_data->>'name', ''),
    split_part(coalesce(new.email, 'usuario'), '@', 1)
  );

  insert into public.profiles (id, name, email, role, is_super_admin, active, color)
  values (
    new.id,
    left(display_name, 80),
    coalesce(new.email, ''),
    'member',
    false,
    false,
    '#0066f9'
  );

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Mantener el correo del perfil sincronizado si cambia en Supabase Auth.
create or replace function public.handle_user_email_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is distinct from old.email then
    update public.profiles
    set email = coalesce(new.email, '')
    where id = new.id;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated
  after update of email on auth.users
  for each row execute function public.handle_user_email_update();

-- Si ya existían usuarios de Auth antes de este esquema, se crean sus perfiles inactivos.
-- El primer administrador general se promueve manualmente tras la instalación.
insert into public.profiles (id, name, email, role, active, color)
select
  u.id,
  left(coalesce(nullif(u.raw_user_meta_data->>'name', ''), split_part(coalesce(u.email, 'usuario'), '@', 1)), 80),
  coalesce(u.email, ''),
  'member',
  false,
  '#0066f9'
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
on conflict (id) do nothing;

-- No hay autopromoción. Tras la instalación, promueve manualmente al primer
-- administrador general con el UUID de su perfil:
-- update public.profiles
-- set role = 'admin', is_super_admin = true, active = true
-- where id = '<uuid-del-admin-general>'
--   and auth.uid() is null;

-- ============================================================
-- 4. Actualizar updated_at en tareas
-- ============================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists tasks_updated_at on public.tasks;
create trigger tasks_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

drop trigger if exists resources_updated_at on public.resources;
create trigger resources_updated_at
  before update on public.resources
  for each row execute function public.set_updated_at();

-- ============================================================
-- 5. Proteger rol, estado y correo de los perfiles
-- ============================================================

create or replace function public.protect_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- auth.uid() es null en el SQL Editor o con una clave de servicio:
  -- esas operaciones administrativas se permiten (incluida la sincronización de Auth).
  -- Este retorno también habilita el bootstrap manual del primer superadmin;
  -- no ejecutar esa promoción con un JWT de usuario.
  if auth.uid() is null then
    return new;
  end if;

  if not public.is_active() then
    raise exception 'Tu cuenta está inactiva.';
  end if;

  -- Solo el administrador general puede aprobar una cuenta pendiente.
  -- Un admin de área conserva la desactivación, pero no la activación.
  if new.active = true and old.active = false and not public.is_super_admin() then
    raise exception 'Solo un administrador general puede aprobar cuentas pendientes.';
  end if;

  if new.id is distinct from old.id then
    raise exception 'No puedes cambiar el identificador del perfil.';
  end if;

  if new.email is distinct from old.email then
    raise exception 'El correo se gestiona desde Supabase Auth.';
  end if;

  if public.is_super_admin() then
    -- Proteger siempre al último administrador general activo.
    if old.role = 'admin' and old.is_super_admin and old.active
       and (new.role <> 'admin' or new.is_super_admin = false or new.active = false)
       and not exists (
         select 1
         from public.profiles p
         where p.id <> old.id
           and p.role = 'admin'
           and p.is_super_admin = true
           and p.active = true
       ) then
      raise exception 'Debe quedar al menos un administrador general activo.';
    end if;

    return new;
  end if;

  if public.is_area_admin() then
    if old.department <> public.current_department() then
      raise exception 'Solo puedes gestionar usuarios de tu área.';
    end if;
    if new.role is distinct from old.role
       or new.department is distinct from old.department
       or new.is_super_admin is distinct from old.is_super_admin then
      raise exception 'Solo un administrador general puede cambiar roles, áreas o superadministradores.';
    end if;

    return new;
  end if;

  if new.role is distinct from old.role
     or new.active is distinct from old.active
     or new.department is distinct from old.department
     or new.is_super_admin is distinct from old.is_super_admin then
    raise exception 'No tienes permiso para cambiar el rol, el estado, el área o el nivel de administración.';
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_protect on public.profiles;
create trigger profiles_protect
  before update on public.profiles
  for each row execute function public.protect_profile_update();

-- El creador de una tarea no puede cambiarse desde el cliente.
create or replace function public.protect_task_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_super_admin() then
    if new.created_by is distinct from old.created_by
       or new.id is distinct from old.id then
      raise exception 'No puedes cambiar el creador de la tarea.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists tasks_protect on public.tasks;
create trigger tasks_protect
  before update on public.tasks
  for each row execute function public.protect_task_update();

-- El creador y el identificador de un recurso no pueden cambiarse desde el cliente.
-- SECURITY DEFINER: llama a public.is_super_admin(), cuyo EXECUTE está
-- restringido a authenticated. Con INVOKER, service_role u otros roles
-- sin EXECUTE podrían fallar al actualizar resources si se evalúa
-- is_super_admin(). search_path='' y referencias cualificadas limitan el
-- alcance; no accede a tablas ni usa SQL dinámico.
create or replace function public.protect_resource_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_super_admin() then
    if new.id is distinct from old.id then
      raise exception 'No puedes cambiar el identificador del recurso.';
    end if;
    if new.created_by is distinct from old.created_by then
      raise exception 'No puedes cambiar el creador del recurso.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists resources_protect on public.resources;
create trigger resources_protect
  before update on public.resources
  for each row execute function public.protect_resource_update();

-- El creador de una tarea siempre es el usuario autenticado.
create or replace function public.set_task_creator()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null then
    new.created_by := auth.uid();
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_set_creator on public.tasks;
create trigger tasks_set_creator
  before insert on public.tasks
  for each row execute function public.set_task_creator();

-- Mantiene sincronizados assignee_ids (fuente de verdad) y assignee_id (compatibilidad).
create or replace function public.sync_task_assignees()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  v_ids := coalesce(new.assignee_ids, '{}'::uuid[]);

  if tg_op = 'UPDATE'
     and new.assignee_id is distinct from old.assignee_id
     and new.assignee_ids is not distinct from old.assignee_ids then
    v_ids := case
      when new.assignee_id is null then '{}'::uuid[]
      else array[new.assignee_id]
    end;
  elsif tg_op = 'INSERT'
     and coalesce(cardinality(new.assignee_ids), 0) = 0
     and new.assignee_id is not null then
    -- Compatibilidad con clientes antiguos que solo envían assignee_id.
    v_ids := array[new.assignee_id];
  end if;

  select coalesce(array_agg(id order by first_pos), '{}'::uuid[])
    into v_ids
    from (
      select assigned as id, min(ord) as first_pos
      from unnest(v_ids) with ordinality as t(assigned, ord)
      where assigned is not null
      group by assigned
    ) unique_ids;

  new.assignee_ids := v_ids;
  new.assignee_id := case when cardinality(v_ids) > 0 then v_ids[1] else null end;
  return new;
end;
$$;

drop trigger if exists tasks_assignees_sync on public.tasks;
create trigger tasks_assignees_sync
  before insert or update on public.tasks
  for each row execute function public.sync_task_assignees();

-- No se puede asignar una tarea a un usuario inactivo o inexistente.
-- Solo se validan los responsables que se agregan; retirar personas
-- (incluidas cuentas ya desactivadas) siempre está permitido.
create or replace function public.validate_task_assignee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_added uuid[];
begin
  -- Si la lista de responsables no cambió, permitir la edición normal.
  if tg_op = 'UPDATE' and new.assignee_ids is not distinct from old.assignee_ids then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    select coalesce(array_agg(candidate), '{}'::uuid[])
      into v_added
      from unnest(new.assignee_ids) as assigned(candidate)
     where not (candidate = any(coalesce(old.assignee_ids, '{}'::uuid[])));
  else
    v_added := coalesce(new.assignee_ids, '{}'::uuid[]);
  end if;

  -- Quitar responsables siempre está permitido.
  if coalesce(cardinality(v_added), 0) = 0 then
    return new;
  end if;

  -- Bloqueo de fila: serializa la asignación con una desactivación concurrente.
  perform 1
  from public.profiles p
  where p.id = any(v_added)
    and p.active = true
  for share;

  if exists (
    select 1
    from unnest(v_added) as assigned(uid)
    where not exists (
      select 1
      from public.profiles p
      where p.id = assigned.uid
        and p.active = true
    )
  ) then
    raise exception 'No se puede asignar una tarea a un usuario inactivo o inexistente.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

-- Una tarea nueva o una edición normal no pueden quedar sin responsables.
-- Se conservan las tareas antiguas ya vacías y la limpieza de admin_delete_user.
create or replace function public.require_task_assignee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(cardinality(new.assignee_ids), 0) > 0 then
    return new;
  end if;

  -- Compatibilidad con tareas históricas que ya estaban sin responsable.
  if tg_op = 'UPDATE' and coalesce(cardinality(old.assignee_ids), 0) = 0 then
    return new;
  end if;

  -- Migraciones, service_role y mantenimiento controlado.
  if public.is_internal_task_session() then
    return new;
  end if;

  -- Excepción acotada a la limpieza de una cuenta eliminada.
  if current_setting('tareas.internal_task_cleanup', true) = 'admin_delete_user' then
    return new;
  end if;

  raise exception 'La tarea debe tener al menos un responsable.'
    using errcode = '23514';
end;
$$;

drop trigger if exists tasks_validate_assignee on public.tasks;
create trigger tasks_validate_assignee
  before update on public.tasks
  for each row execute function public.validate_task_assignee();

drop trigger if exists tasks_require_assignee on public.tasks;
create trigger tasks_require_assignee
  before insert or update on public.tasks
  for each row execute function public.require_task_assignee();

-- Solo el admin general, el admin del área o quien creó la tarea
-- pueden cambiar la lista de responsables.
create or replace function public.protect_task_assignees()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.assignee_ids is not distinct from old.assignee_ids
     and new.department is not distinct from old.department then
    return new;
  end if;

  -- Operaciones internas: service_role, migraciones o administración.
  if public.is_internal_task_session() then
    return new;
  end if;

  if not exists (
    select 1
    from public.profiles me
    where me.id = auth.uid()
      and me.active = true
      and (
        (me.role = 'admin' and me.is_super_admin = true)
        or old.created_by = auth.uid()
        or (
          me.role = 'admin'
          and me.is_super_admin = false
          and me.department = old.department
        )
      )
  ) then
    raise exception 'Solo el administrador, el admin del área o quien creó la tarea puede cambiar los responsables.'
      using errcode = '42501';
  end if;

  -- Un actor que no es admin general solo puede conservar a un admin general
  -- que ya estaba asignado; no puede agregarlo por primera vez.
  if not exists (
    select 1
    from public.profiles me
    where me.id = auth.uid()
      and me.role = 'admin'
      and me.is_super_admin = true
  ) and exists (
    select 1
    from unnest(new.assignee_ids) as assigned(uid)
    join public.profiles p on p.id = assigned.uid
    where p.role = 'admin'
      and p.is_super_admin = true
      and not (assigned.uid = any(coalesce(old.assignee_ids, '{}'::uuid[])))
  ) then
    raise exception 'Solo el admin general puede agregar a un administrador general como responsable.'
      using errcode = '42501';
  end if;

  -- Salvo el admin general, los responsables deben ser del área de la tarea.
  -- La excepción de arriba permite conservar a un admin general ya asignado.
  if not exists (
    select 1
    from public.profiles me
    where me.id = auth.uid()
      and me.role = 'admin'
      and me.is_super_admin = true
  ) and exists (
    select 1
    from unnest(new.assignee_ids) as assigned(uid)
    join public.profiles p on p.id = assigned.uid
    where p.active = true
      and p.department <> new.department
      and not (p.role = 'admin' and p.is_super_admin = true)
  ) then
    raise exception 'Los responsables deben pertenecer al área de la tarea.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists tasks_protect_assignees on public.tasks;
create trigger tasks_protect_assignees
  before update on public.tasks
  for each row execute function public.protect_task_assignees();

-- Contexto interno fiable para tareas. No usa current_user/session_user
-- porque dentro de una función SECURITY DEFINER current_user es el owner.
-- PostgREST aplica SET LOCAL ROLE según el JWT verificado; service_role y las
-- sesiones administrativas/migraciones no deben confundirse con anon.
create or replace function public.is_internal_task_session()
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_claim_role text;
  v_db_role text;
begin
  v_claim_role := nullif(current_setting('request.jwt.claim.role', true), '');
  if v_claim_role is null then
    begin
      v_claim_role := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
    exception when others then
      v_claim_role := null;
    end;
  end if;

  -- Un JWT anon/authenticated nunca es contexto interno, aunque auth.uid()
  -- sea nulo o alguien haya intentado fijar un claim service_role a mano.
  if v_claim_role in ('anon', 'authenticated') then
    return false;
  end if;

  -- PostgREST aplica SET LOCAL ROLE desde el JWT verificado. SET ROLE
  -- service_role/postgres/supabase_admin exige privilegios reales.
  v_db_role := coalesce(current_setting('role', true), '');
  if v_db_role in ('service_role', 'postgres', 'supabase_admin') then
    return true;
  end if;

  -- Sin SET ROLE: solo si la conexión la abrió una identidad administrativa.
  -- 'none' o '' por sí solos no son suficientes.
  if v_db_role in ('none', '') then
    return session_user::text in ('postgres', 'supabase_admin', 'service_role');
  end if;

  return false;
end;
$$;

-- Un responsable que no creó la tarea solo puede cambiar estado y prioridad.
-- Se comparan todas las columnas menos las permitidas y las que gestionan
-- los triggers (updated_at) o acompañan al estado (completed_at).
create or replace function public.protect_task_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_admin boolean;
  v_is_creator boolean;
  v_is_assignee boolean;
  v_status_changed boolean;
begin
  -- Solo service_role o sesiones administrativas/migraciones pueden saltar
  -- la protección. anon con auth.uid() nulo NO es contexto interno.
  if public.is_internal_task_session() then
    return new;
  end if;

  select (
    (me.role = 'admin' and me.is_super_admin = true)
    or (
      me.role = 'admin'
      and me.is_super_admin = false
      and me.department = old.department
    )
  )
    into v_is_admin
    from public.profiles me
   where me.id = auth.uid()
     and me.active = true;

  if not found then
    raise exception 'Tu cuenta no está activa o no existe.'
      using errcode = '42501';
  end if;

  v_is_creator := old.created_by = auth.uid();
  v_is_assignee := auth.uid() = any(old.assignee_ids);

  -- Administradores y creador conservan permisos completos.
  if v_is_admin or v_is_creator then
    return new;
  end if;

  -- Conservar la edición completa de tareas sin responsables.
  if cardinality(coalesce(old.assignee_ids, '{}'::uuid[])) = 0 then
    return new;
  end if;

  -- Si la tarea ya tiene responsables, solo ellos pueden intentar el cambio;
  -- el resto queda bloqueado aunque RLS fuese más permisiva.
  if not v_is_assignee then
    raise exception 'No puedes modificar esta tarea.'
      using errcode = '42501';
  end if;

  -- Comparación futura-proof: cualquier columna nueva queda protegida
  -- automáticamente salvo que se agregue a la lista permitida.
  if (to_jsonb(new) - 'status' - 'priority' - 'completed_at' - 'updated_at')
     is distinct from
     (to_jsonb(old) - 'status' - 'priority' - 'completed_at' - 'updated_at') then
    raise exception 'Como responsable solo puedes cambiar el estado y la prioridad.'
      using errcode = '42501';
  end if;

  v_status_changed := new.status is distinct from old.status;

  if new.completed_at is distinct from old.completed_at then
    if not v_status_changed then
      raise exception 'No puedes cambiar completed_at sin cambiar el estado.'
        using errcode = '42501';
    end if;
    if new.status <> 'done' and new.completed_at is not null then
      raise exception 'completed_at solo puede tener valor cuando la tarea está completada.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists tasks_protect_fields on public.tasks;
create trigger tasks_protect_fields
  before update on public.tasks
  for each row execute function public.protect_task_fields();

-- ============================================================
-- 6. Row Level Security
-- ============================================================

alter table public.profiles enable row level security;
alter table public.tasks enable row level security;
alter table public.comments enable row level security;
alter table public.resources enable row level security;

-- Perfiles
drop policy if exists "profiles_select" on public.profiles;
-- Funciones dependientes de sesion envueltas en (select ...) para evaluarse una
-- vez por consulta (InitPlan) y no una vez por fila.
create policy "profiles_select"
  on public.profiles
  for select
  to authenticated
  using (
    (select public.is_active())
    and (
      id = (select auth.uid())
      or (select public.is_super_admin())
      or department = (select public.current_department())
    )
  );

drop policy if exists "profiles_update_own_or_admin" on public.profiles;
create policy "profiles_update_own_or_admin"
  on public.profiles
  for update
  to authenticated
  using (
    public.is_active()
    and (
      id = auth.uid()
      or public.is_super_admin()
      or (public.is_area_admin() and department = public.current_department())
    )
  )
  with check (
    public.is_active()
    and (
      id = auth.uid()
      or public.is_super_admin()
      or (public.is_area_admin() and department = public.current_department())
    )
  );

-- Tareas: el admin general ve todo; los admin de área, su área;
-- los miembros, lo suyo y lo sin responsable de su área (RH solo lo suyo).
drop policy if exists "tasks_select_active" on public.tasks;
drop policy if exists "tasks_select_visible" on public.tasks;
-- Equivalente a can_view_task_row_ids(department, assignee_ids, created_by)
-- con el contexto del usuario evaluado una vez por consulta (InitPlan).
create policy "tasks_select_visible"
  on public.tasks
  for select
  to authenticated
  using (
    (select public.is_active())
    and (
      (select public.is_super_admin())
      or (select auth.uid()) = any(assignee_ids)
      or created_by = (select auth.uid())
      or (
        (select public.is_admin())
        and not (select public.is_super_admin())
        and department = (select public.current_department())
      )
      or (
        not (select public.is_admin())
        and department = (select public.current_department())
        and coalesce(cardinality(assignee_ids), 0) = 0
        and (select public.current_department()) <> 'hr'
      )
    )
  );

drop policy if exists "tasks_insert_active" on public.tasks;
drop policy if exists "tasks_insert_visible" on public.tasks;
create policy "tasks_insert_visible"
  on public.tasks
  for insert
  to authenticated
  with check (
    created_by = auth.uid()
    and public.can_create_task(department, assignee_ids)
  );

drop policy if exists "tasks_update_active" on public.tasks;
drop policy if exists "tasks_update_visible" on public.tasks;
create policy "tasks_update_visible"
  on public.tasks
  for update
  to authenticated
  using (public.is_active() and public.can_view_task(id))
  with check (
    public.is_active()
    and (
      public.is_super_admin()
      or (
        created_by = auth.uid()
        and not (
          public.current_department() = 'hr'
          and coalesce(cardinality(assignee_ids), 0) = 0
        )
      )
      or (
        public.is_area_admin()
        and department = public.current_department()
      )
      or auth.uid() = any(assignee_ids)
      or (
        not public.is_area_admin()
        and department = public.current_department()
        and coalesce(cardinality(assignee_ids), 0) = 0
        and public.current_department() <> 'hr'
      )
    )
  );

drop policy if exists "tasks_delete_admin_or_creator" on public.tasks;
drop policy if exists "tasks_delete_visible" on public.tasks;
create policy "tasks_delete_visible"
  on public.tasks
  for delete
  to authenticated
  using (
    public.is_active()
    and (
      public.is_super_admin()
      or (
        public.is_area_admin()
        and department = public.current_department()
        and public.can_view_task(id)
      )
      or (
        not public.is_area_admin()
        and created_by = auth.uid()
        and public.current_department() <> 'hr'
        and (
          assignee_ids = array[auth.uid()]
          or coalesce(cardinality(assignee_ids), 0) = 0
        )
      )
      or (
        not public.is_area_admin()
        and public.current_department() = 'hr'
        and created_by = auth.uid()
        and assignee_ids = array[auth.uid()]
      )
    )
  );

-- Comentarios: solo de tareas visibles para el usuario.
drop policy if exists "comments_select_active" on public.comments;
drop policy if exists "comments_select_visible" on public.comments;
-- La tarea visible se resuelve con la política SELECT de public.tasks (mismo
-- criterio que can_view_task) una vez por consulta, no por cada comentario.
create policy "comments_select_visible"
  on public.comments
  for select
  to authenticated
  using (task_id in (select id from public.tasks));

drop policy if exists "comments_insert_active" on public.comments;
drop policy if exists "comments_insert_visible" on public.comments;
create policy "comments_insert_visible"
  on public.comments
  for insert
  to authenticated
  with check (
    public.is_active()
    and user_id = auth.uid()
    and public.can_view_task(task_id)
  );

drop policy if exists "comments_delete_own_or_admin" on public.comments;
drop policy if exists "comments_delete_visible" on public.comments;
create policy "comments_delete_visible"
  on public.comments
  for delete
  to authenticated
  using (
    public.is_active() and user_id = (select auth.uid()) and public.can_view_task(task_id)
  );

-- Recursos / enlaces útiles
drop policy if exists "resources_select_active" on public.resources;
-- Contexto de sesion en InitPlan por consulta; la audiencia se compara por fila.
create policy "resources_select_active"
  on public.resources
  for select
  to authenticated
  using (
    (select public.is_active())
    and (
      (select public.is_super_admin())
      or audience = 'everyone'
      or ((select public.is_hr()) and audience in ('hr', 'both'))
      or ((select public.is_it()) and audience = 'it')
      or (
        not (select public.is_hr())
        and not (select public.is_it())
        and audience in ('all', 'both')
      )
    )
  );

drop policy if exists "resources_insert_active" on public.resources;
create policy "resources_insert_active"
  on public.resources
  for insert
  to authenticated
  with check (
    public.is_active()
    and created_by = auth.uid()
    and (
      public.is_super_admin()
      or (
        public.is_area_admin()
        and (
          (public.is_hr() and audience in ('hr', 'both'))
          or (public.is_it() and audience = 'it')
        )
      )
      or (
        not public.is_area_admin()
        and (
          (public.is_hr() and audience = 'hr')
          or (public.is_it() and audience = 'it')
          or (
            not public.is_hr()
            and not public.is_it()
            and audience = 'all'
          )
        )
      )
    )
  );

-- El creador y el id de los recursos están protegidos por resources_protect.
drop policy if exists "resources_update_owner_or_admin" on public.resources;
create policy "resources_update_owner_or_admin"
  on public.resources
  for update
  to authenticated
  using (
    public.is_active()
    and (
      public.is_super_admin()
      or (
        created_by = auth.uid()
        and (
          (public.is_hr() and audience in ('hr', 'both'))
          or (public.is_it() and audience = 'it')
          or (not public.is_hr() and not public.is_it() and audience = 'all')
        )
      )
      or (
        public.is_area_admin()
        and (
          (public.is_hr() and audience in ('hr', 'both'))
          or (public.is_it() and audience = 'it')
        )
      )
    )
  )
  with check (
    public.is_active()
    and (
      public.is_super_admin()
      or (
        created_by = auth.uid()
        and (
          (public.is_hr() and audience in ('hr', 'both'))
          or (public.is_it() and audience = 'it')
          or (not public.is_hr() and not public.is_it() and audience = 'all')
        )
      )
      or (
        public.is_area_admin()
        and (
          (public.is_hr() and audience in ('hr', 'both'))
          or (public.is_it() and audience = 'it')
        )
      )
    )
  );

drop policy if exists "resources_delete_owner_or_admin" on public.resources;
create policy "resources_delete_owner_or_admin"
  on public.resources
  for delete
  to authenticated
  using (
    public.is_active()
    and (
      public.is_super_admin()
      or (
        created_by = auth.uid()
        and (
          (public.is_hr() and audience in ('hr', 'both'))
          or (public.is_it() and audience = 'it')
          or (not public.is_hr() and not public.is_it() and audience = 'all')
        )
      )
      or (
        public.is_area_admin()
        and (
          (public.is_hr() and audience in ('hr', 'both'))
          or (public.is_it() and audience = 'it')
        )
      )
    )
  );

-- Favoritos personales de recursos
alter table public.resource_favorites enable row level security;

drop policy if exists "resource_favorites_select_own" on public.resource_favorites;
create policy "resource_favorites_select_own"
  on public.resource_favorites
  for select
  to authenticated
  using (public.is_active() and user_id = auth.uid());

drop policy if exists "resource_favorites_insert_own" on public.resource_favorites;
create policy "resource_favorites_insert_own"
  on public.resource_favorites
  for insert
  to authenticated
  with check (public.is_active() and user_id = auth.uid());

drop policy if exists "resource_favorites_delete_own" on public.resource_favorites;
create policy "resource_favorites_delete_own"
  on public.resource_favorites
  for delete
  to authenticated
  using (public.is_active() and user_id = auth.uid());

revoke all on public.resource_favorites from anon;
grant select, insert, delete on public.resource_favorites to authenticated;

-- ============================================================
-- 7. Permisos de las tablas y funciones
-- ============================================================

revoke all on public.profiles, public.tasks, public.comments, public.resources from anon;
grant select, insert, update, delete on public.profiles, public.tasks, public.comments, public.resources to authenticated;

revoke execute on function public.is_active() from public;
revoke execute on function public.is_admin() from public;
revoke execute on function public.is_super_admin() from public;
revoke execute on function public.current_department() from public;
revoke execute on function public.is_area_admin() from public;
revoke execute on function public.is_hr() from public;
revoke execute on function public.is_it() from public;
revoke execute on function public.can_view_task(uuid) from public;
revoke execute on function public.can_view_task_row(text, uuid) from public;
revoke execute on function public.can_view_task_row(text, uuid) from anon;
revoke execute on function public.can_view_task_row(text, uuid) from service_role;
revoke execute on function public.can_view_task_row_ids(text, uuid[], uuid) from public;
revoke execute on function public.can_view_task_row_ids(text, uuid[], uuid) from anon;
revoke execute on function public.can_view_task_row_ids(text, uuid[], uuid) from service_role;
revoke execute on function public.can_create_task(text, uuid) from public;
revoke execute on function public.can_create_task(text, uuid) from anon;
revoke execute on function public.can_create_task(text, uuid) from service_role;
revoke execute on function public.can_create_task(text, uuid[]) from public;
revoke execute on function public.can_create_task(text, uuid[]) from anon;
revoke execute on function public.can_create_task(text, uuid[]) from service_role;
revoke execute on function public.get_my_access_state() from public;
revoke execute on function public.get_my_access_state() from anon;
revoke execute on function public.set_task_creator() from public;
revoke execute on function public.sync_task_assignees() from public;
revoke execute on function public.protect_task_assignees() from public;
revoke execute on function public.is_internal_task_session() from public;
revoke execute on function public.protect_task_fields() from public;
revoke execute on function public.require_task_assignee() from public;
revoke execute on function public.validate_task_assignee() from public;
revoke execute on function public.validate_task_assignee() from anon;
revoke execute on function public.validate_task_assignee() from authenticated;
revoke execute on function public.validate_task_assignee() from service_role;

grant execute on function public.is_active() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_super_admin() to authenticated;
grant execute on function public.current_department() to authenticated;
grant execute on function public.is_area_admin() to authenticated;
grant execute on function public.is_hr() to authenticated;
grant execute on function public.is_it() to authenticated;
grant execute on function public.can_view_task(uuid) to authenticated;
grant execute on function public.can_view_task_row(text, uuid) to authenticated;
grant execute on function public.can_view_task_row_ids(text, uuid[], uuid) to authenticated;
grant execute on function public.can_create_task(text, uuid[]) to authenticated;
grant execute on function public.get_my_access_state() to authenticated;
grant execute on function public.set_task_creator() to authenticated;

-- ============================================================
-- 8. Historial de cambios
-- ============================================================

create table if not exists public.task_history (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  action text not null check (action in ('created', 'status', 'priority', 'assignee', 'title')),
  old_value text,
  new_value text,
  created_at timestamptz not null default clock_timestamp()
);

create index if not exists task_history_task_idx
  on public.task_history(task_id, created_at);

alter table public.task_history enable row level security;

drop policy if exists "task_history_insert_visible" on public.task_history;
drop policy if exists "task_history_select_visible" on public.task_history;
-- Mismo criterio que can_view_task(task_id) mediante la tarea visible.
create policy "task_history_select_visible"
  on public.task_history
  for select
  to authenticated
  using (task_id in (select id from public.tasks));

-- Solo lectura para el cliente. El historial lo escribe el trigger SECURITY DEFINER.
revoke all on public.task_history from public, anon, authenticated;
grant select on public.task_history to authenticated;

create or replace function public.log_task_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.task_history (task_id, user_id, action, old_value, new_value)
    values (new.id, auth.uid(), 'created', null, new.title);
    return new;
  end if;

  if new.status is distinct from old.status then
    insert into public.task_history (task_id, user_id, action, old_value, new_value)
    values (new.id, auth.uid(), 'status', old.status, new.status);
  end if;

  if new.priority is distinct from old.priority then
    insert into public.task_history (task_id, user_id, action, old_value, new_value)
    values (new.id, auth.uid(), 'priority', old.priority, new.priority);
  end if;

  if new.assignee_ids is distinct from old.assignee_ids
     and not (
       coalesce(new.assignee_ids, '{}'::uuid[]) @> coalesce(old.assignee_ids, '{}'::uuid[])
       and coalesce(old.assignee_ids, '{}'::uuid[]) @> coalesce(new.assignee_ids, '{}'::uuid[])
     ) then
    insert into public.task_history (task_id, user_id, action, old_value, new_value)
    values (
      new.id,
      auth.uid(),
      'assignee',
      array_to_string(coalesce(old.assignee_ids, '{}'::uuid[]), ', '),
      array_to_string(coalesce(new.assignee_ids, '{}'::uuid[]), ', ')
    );
  end if;

  if new.title is distinct from old.title then
    insert into public.task_history (task_id, user_id, action, old_value, new_value)
    values (new.id, auth.uid(), 'title', old.title, new.title);
  end if;

  return new;
end;
$$;

drop trigger if exists tasks_history on public.tasks;
create trigger tasks_history
  after insert or update on public.tasks
  for each row execute function public.log_task_history();

-- ============================================================
-- 9. Adjuntos (Storage)
-- ============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'task-attachments',
  'task-attachments',
  false,
  10485760,
  array[
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/plain',
    'text/csv'
  ]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  false,
  3145728,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.task_attachments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 200),
  mime_type text not null default '',
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists task_attachments_task_idx
  on public.task_attachments(task_id, created_at);

alter table public.task_attachments enable row level security;

drop policy if exists "task_attachments_select_visible" on public.task_attachments;
-- Mismo criterio que can_view_task(task_id) mediante la tarea visible.
create policy "task_attachments_select_visible"
  on public.task_attachments
  for select
  to authenticated
  using (task_id in (select id from public.tasks));

drop policy if exists "task_attachments_insert_visible" on public.task_attachments;
create policy "task_attachments_insert_visible"
  on public.task_attachments
  for insert
  to authenticated
  with check (
    public.is_active()
    and uploaded_by = auth.uid()
    and public.can_view_task(task_id)
  );

drop policy if exists "task_attachments_delete_own_or_admin" on public.task_attachments;
create policy "task_attachments_delete_own_or_admin"
  on public.task_attachments
  for delete
  to authenticated
  using (
    public.is_active()
    and (public.is_super_admin() or public.is_area_admin() or uploaded_by = auth.uid())
    and public.can_view_task(task_id)
  );

revoke all on public.task_attachments from anon;
grant select, insert, delete on public.task_attachments to authenticated;

drop policy if exists "task_attachments_storage_read" on storage.objects;
create policy "task_attachments_storage_read"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'task-attachments'
    and public.is_active()
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.can_view_task(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "task_attachments_storage_insert" on storage.objects;
create policy "task_attachments_storage_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'task-attachments'
    and public.is_active()
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.can_view_task(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "task_attachments_storage_delete" on storage.objects;
create policy "task_attachments_storage_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'task-attachments'
    and public.is_active()
    and (public.is_super_admin() or public.is_area_admin() or owner = auth.uid())
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.can_view_task(((storage.foldername(name))[1])::uuid)
  );

-- Avatares: cada persona sube el suyo; el equipo activo puede verlos.
drop policy if exists "avatars_storage_read" on storage.objects;
create policy "avatars_storage_read"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'avatars'
    and public.is_active()
  );

drop policy if exists "avatars_storage_insert" on storage.objects;
create policy "avatars_storage_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and public.is_active()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_storage_update" on storage.objects;
create policy "avatars_storage_update"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and public.is_active()
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'avatars'
    and public.is_active()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_storage_delete" on storage.objects;
create policy "avatars_storage_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and public.is_active()
    and (
      public.is_super_admin()
      or (storage.foldername(name))[1] = auth.uid()::text
    )
  );


-- ============================================================
-- 10. Eliminación de usuarios desde Administración
-- ============================================================

create or replace function public.admin_delete_user(target_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Solo un administrador general puede eliminar usuarios.';
  end if;

  if target_id = auth.uid() then
    raise exception 'No puedes eliminar tu propia cuenta.';
  end if;

  if not exists (
    select 1
    from public.profiles p
    where p.id = target_id
  ) then
    raise exception 'Usuario no encontrado.';
  end if;

  if exists (
    select 1
    from public.profiles p
    where p.id = target_id
      and p.role = 'admin'
      and p.is_super_admin = true
      and p.active = true
  ) and not exists (
    select 1
    from public.profiles p
    where p.id <> target_id
      and p.role = 'admin'
      and p.is_super_admin = true
      and p.active = true
  ) then
    raise exception 'Debe quedar al menos un administrador general activo.';
  end if;

  -- Permite que la limpieza deje una tarea sin responsables solo dentro
  -- de esta función controlada.
  perform set_config('tareas.internal_task_cleanup', 'admin_delete_user', true);

  update public.tasks
     set assignee_ids = array_remove(assignee_ids, target_id)
   where target_id = any(assignee_ids);

  perform set_config('tareas.internal_task_cleanup', '', true);

  delete from auth.users where id = target_id;
end;
$$;

revoke all on function public.admin_delete_user(uuid) from public;
revoke all on function public.admin_delete_user(uuid) from anon;
grant execute on function public.admin_delete_user(uuid) to authenticated;


-- ============================================================
-- 11. Mi espacio privado (Berenice y propietario)
-- ============================================================
-- El acceso se concede por identidad, nunca por rol. Los dos UUID de
-- abajo son los únicos autorizados; la interfaz solo oculta la entrada.
-- RLS es la fuente de verdad y exige ademas que el perfil este activo.

create table if not exists public.private_space_entries (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  entry_type text not null default 'nota'
    constraint private_space_entries_entry_type_check
    check (entry_type in ('nota', 'mensaje')),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  body text not null default '' check (char_length(body) <= 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Compatibilidad con una instalacion que ya tenia la tabla sin entry_type.
alter table public.private_space_entries
  add column if not exists entry_type text not null default 'nota';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.private_space_entries'::regclass
      and conname = 'private_space_entries_entry_type_check'
  ) then
    alter table public.private_space_entries
      add constraint private_space_entries_entry_type_check
      check (entry_type in ('nota', 'mensaje'));
  end if;
end $$;

create index if not exists private_space_entries_updated_idx
  on public.private_space_entries(updated_at desc);

create index if not exists private_space_entries_author_idx
  on public.private_space_entries(author_id);

create table if not exists public.private_space_images (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.private_space_entries(id) on delete cascade,
  storage_path text not null unique check (char_length(storage_path) between 1 and 300),
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists private_space_images_entry_idx
  on public.private_space_images(entry_id, created_at);

create table if not exists public.private_space_replies (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.private_space_entries(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists private_space_replies_entry_idx
  on public.private_space_replies(entry_id, created_at);

create index if not exists private_space_replies_author_idx
  on public.private_space_replies(author_id);

-- Reacciones de Mi espacio: una sola por persona y entrada (un corazón).
create table if not exists public.private_space_reactions (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.private_space_entries(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'heart' check (kind = 'heart'),
  created_at timestamptz not null default now(),
  constraint private_space_reactions_entry_user_key unique (entry_id, user_id)
);

create index if not exists private_space_reactions_entry_idx
  on public.private_space_reactions(entry_id, created_at);

create index if not exists private_space_reactions_user_idx
  on public.private_space_reactions(user_id);

do $$
begin
  if exists (
    select 1
    from public.private_space_images
    group by entry_id
    having count(*) > 6
  ) then
    raise exception 'Hay entradas con más de 6 fotos. Elimina las fotos sobrantes antes de aplicar el límite.';
  end if;
end $$;

-- Bucket privado para las fotos de Mi espacio.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'private-space-images',
  'private-space-images',
  false,
  8388608,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set name = excluded.name,
      public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.is_private_space_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active = true
      and p.id in (
        '1eb0a42a-e1b2-4c40-9be9-fc1c0320f780'::uuid,
        'c9881ce9-c55c-40fa-9cf0-12adcb67f62d'::uuid
      )
  );
$$;

-- Perfiles mínimos para mostrar autor y foto dentro de Mi espacio.
-- No amplía profiles_select ni expone correo, rol o departamento.
create or replace function public.get_private_space_profiles()
returns table (
  id uuid,
  name text,
  avatar_path text,
  color text
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.name, p.avatar_path, p.color
  from public.profiles p
  where p.active = true
    and p.id in (
      '1eb0a42a-e1b2-4c40-9be9-fc1c0320f780'::uuid,
      'c9881ce9-c55c-40fa-9cf0-12adcb67f62d'::uuid
    )
    and exists (
      select 1
      from public.profiles me
      where me.id = auth.uid()
        and me.active = true
        and me.id in (
          '1eb0a42a-e1b2-4c40-9be9-fc1c0320f780'::uuid,
          'c9881ce9-c55c-40fa-9cf0-12adcb67f62d'::uuid
        )
    )
  order by p.name;
$$;

-- Perfiles mínimos de responsables de tareas visibles para el usuario.
-- No expone correo, rol ni departamento y no amplía profiles_select.
create or replace function public.get_visible_task_profiles()
returns table (
  id uuid,
  name text,
  avatar_path text,
  color text
)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct p.id, p.name, p.avatar_path, p.color
  from public.tasks t
  join public.profiles p on p.id = any(t.assignee_ids)
  where p.active = true
    and public.can_view_task_row_ids(t.department, t.assignee_ids, t.created_by)
  order by p.name;
$$;

-- La RPC exclusiva de avisos externos de Teams se retiró; no recrear.

-- El autor, el id y la fecha de creación no se pueden reescribir.
-- Solo el autor puede editar el contenido dentro de Mi espacio.
create or replace function public.protect_private_space_entry_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and (
    new.id is distinct from old.id
    or new.author_id is distinct from old.author_id
    or new.created_at is distinct from old.created_at
  ) then
    raise exception 'No puedes cambiar el autor, el identificador ni la fecha de creación de la publicación.';
  end if;

  return new;
end;
$$;

create or replace function public.protect_private_space_reply_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and (
    new.id is distinct from old.id
    or new.entry_id is distinct from old.entry_id
    or new.author_id is distinct from old.author_id
    or new.created_at is distinct from old.created_at
  ) then
    raise exception 'No puedes cambiar el autor, la entrada ni la fecha de creación de la respuesta.';
  end if;

  return new;
end;
$$;

-- Las fechas de una respuesta nueva las fija el servidor.
create or replace function public.set_private_space_reply_created_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.created_at := now();
  new.updated_at := now();
  return new;
end;
$$;

-- Limite de seis fotos por entrada, tambien para inserciones directas.
-- El advisory lock serializa los cambios y evita carreras entre peticiones.
create or replace function public.enforce_private_space_image_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('private_space_images_limit')::bigint
  );

  if exists (
    select 1
    from public.private_space_images i
    group by i.entry_id
    having count(*) > 6
  ) then
    raise exception 'Cada entrada puede tener como máximo 6 fotos.';
  end if;

  return null;
end;
$$;

drop trigger if exists private_space_images_limit on public.private_space_images;
create trigger private_space_images_limit
  after insert on public.private_space_images
  for each statement execute function public.enforce_private_space_image_limit();

drop trigger if exists private_space_images_limit_update on public.private_space_images;
create trigger private_space_images_limit_update
  after update of entry_id on public.private_space_images
  for each statement execute function public.enforce_private_space_image_limit();

drop trigger if exists private_space_entries_updated_at on public.private_space_entries;
create trigger private_space_entries_updated_at
  before update on public.private_space_entries
  for each row execute function public.set_updated_at();

drop trigger if exists private_space_entries_protect on public.private_space_entries;
create trigger private_space_entries_protect
  before update on public.private_space_entries
  for each row execute function public.protect_private_space_entry_update();

drop trigger if exists private_space_replies_created_at on public.private_space_replies;
create trigger private_space_replies_created_at
  before insert on public.private_space_replies
  for each row execute function public.set_private_space_reply_created_at();

drop trigger if exists private_space_replies_updated_at on public.private_space_replies;
create trigger private_space_replies_updated_at
  before update on public.private_space_replies
  for each row execute function public.set_updated_at();

drop trigger if exists private_space_replies_protect on public.private_space_replies;
create trigger private_space_replies_protect
  before update on public.private_space_replies
  for each row execute function public.protect_private_space_reply_update();

alter table public.private_space_entries enable row level security;
alter table public.private_space_replies enable row level security;
alter table public.private_space_reactions enable row level security;

drop policy if exists "private_space_entries_select_members" on public.private_space_entries;
create policy "private_space_entries_select_members"
  on public.private_space_entries
  for select
  to authenticated
  using ((select public.is_private_space_member()));

drop policy if exists "private_space_entries_insert_members" on public.private_space_entries;
create policy "private_space_entries_insert_members"
  on public.private_space_entries
  for insert
  to authenticated
  with check (
    public.is_private_space_member()
    and author_id = auth.uid()
  );

drop policy if exists "private_space_entries_update_members" on public.private_space_entries;
create policy "private_space_entries_update_members"
  on public.private_space_entries
  for update
  to authenticated
  using (public.is_private_space_member() and author_id = (select auth.uid()))
  with check (public.is_private_space_member() and author_id = (select auth.uid()));

drop policy if exists "private_space_entries_delete_members" on public.private_space_entries;
create policy "private_space_entries_delete_members"
  on public.private_space_entries
  for delete
  to authenticated
  using (
    public.is_private_space_member()
    and author_id = (select auth.uid())
    and not exists (
      select 1 from public.private_space_replies r
      where r.entry_id = private_space_entries.id and r.author_id is distinct from (select auth.uid())
    )
    and not exists (
      select 1 from public.private_space_images i
      where i.entry_id = private_space_entries.id and i.uploaded_by is distinct from (select auth.uid())
    )
  );

drop policy if exists "private_space_replies_select_members" on public.private_space_replies;
create policy "private_space_replies_select_members"
  on public.private_space_replies
  for select
  to authenticated
  using ((select public.is_private_space_member()));

drop policy if exists "private_space_replies_insert_members" on public.private_space_replies;
create policy "private_space_replies_insert_members"
  on public.private_space_replies
  for insert
  to authenticated
  with check (
    public.is_private_space_member()
    and author_id = auth.uid()
  );

drop policy if exists "private_space_replies_update_members" on public.private_space_replies;
create policy "private_space_replies_update_members"
  on public.private_space_replies
  for update
  to authenticated
  using (public.is_private_space_member() and author_id = (select auth.uid()))
  with check (public.is_private_space_member() and author_id = (select auth.uid()));

drop policy if exists "private_space_replies_delete_members" on public.private_space_replies;
create policy "private_space_replies_delete_members"
  on public.private_space_replies
  for delete
  to authenticated
  using (
    public.is_private_space_member() and author_id = (select auth.uid())
  );

-- Las reacciones no se editan: se crean y se quitan. Cada persona solo
-- puede crear y borrar la suya, aunque ambas se ven en Mi espacio.
drop policy if exists "private_space_reactions_select_members" on public.private_space_reactions;
create policy "private_space_reactions_select_members"
  on public.private_space_reactions
  for select
  to authenticated
  using ((select public.is_private_space_member()));

drop policy if exists "private_space_reactions_insert_members" on public.private_space_reactions;
create policy "private_space_reactions_insert_members"
  on public.private_space_reactions
  for insert
  to authenticated
  with check (
    public.is_private_space_member()
    and user_id = auth.uid()
  );

drop policy if exists "private_space_reactions_delete_own" on public.private_space_reactions;
create policy "private_space_reactions_delete_own"
  on public.private_space_reactions
  for delete
  to authenticated
  using (
    public.is_private_space_member()
    and user_id = auth.uid()
  );

alter table public.private_space_images enable row level security;

drop policy if exists "private_space_images_select_members" on public.private_space_images;
create policy "private_space_images_select_members"
  on public.private_space_images
  for select
  to authenticated
  using ((select public.is_private_space_member()));

drop policy if exists "private_space_images_insert_members" on public.private_space_images;
create policy "private_space_images_insert_members"
  on public.private_space_images
  for insert
  to authenticated
  with check (
    public.is_private_space_member()
    and uploaded_by = (select auth.uid())
    and exists (
      select 1 from public.private_space_entries e
      where e.id = private_space_images.entry_id and e.author_id = (select auth.uid())
    )
  );

drop policy if exists "private_space_images_delete_members" on public.private_space_images;
create policy "private_space_images_delete_members"
  on public.private_space_images
  for delete
  to authenticated
  using (
    public.is_private_space_member() and uploaded_by = (select auth.uid())
  );

drop policy if exists "private_space_images_storage_read" on storage.objects;
create policy "private_space_images_storage_read"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'private-space-images'
    and public.is_private_space_member()
  );

drop policy if exists "private_space_images_storage_insert" on storage.objects;
create policy "private_space_images_storage_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'private-space-images'
    and public.is_private_space_member()
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and exists (
      select 1
      from public.private_space_entries e
      where e.id = ((storage.foldername(name))[1])::uuid
    )
  );

drop policy if exists "private_space_images_storage_delete" on storage.objects;
create policy "private_space_images_storage_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'private-space-images'
    and public.is_private_space_member()
    and coalesce(owner_id, owner::text) = (select auth.uid())::text
  );

revoke all on public.private_space_entries from public;
revoke all on public.private_space_entries from anon;
grant select, insert, update, delete on public.private_space_entries to authenticated;

revoke all on public.private_space_replies from public;
revoke all on public.private_space_replies from anon;
grant select, insert, update, delete on public.private_space_replies to authenticated;

revoke all on public.private_space_reactions from public;
revoke all on public.private_space_reactions from anon;
grant select, insert, delete on public.private_space_reactions to authenticated;

revoke all on public.private_space_images from public;
revoke all on public.private_space_images from anon;
grant select, insert, delete on public.private_space_images to authenticated;

revoke all on function public.is_private_space_member() from public;
revoke all on function public.is_private_space_member() from anon;
revoke all on function public.is_private_space_member() from service_role;
grant execute on function public.is_private_space_member() to authenticated;

revoke all on function public.get_private_space_profiles() from public;
revoke all on function public.get_private_space_profiles() from anon;
revoke all on function public.get_private_space_profiles() from service_role;
grant execute on function public.get_private_space_profiles() to authenticated;

revoke all on function public.get_visible_task_profiles() from public;
revoke all on function public.get_visible_task_profiles() from anon;
revoke all on function public.get_visible_task_profiles() from service_role;
grant execute on function public.get_visible_task_profiles() to authenticated;


revoke all on function public.protect_private_space_entry_update() from public;
revoke all on function public.protect_private_space_entry_update() from anon;
revoke all on function public.protect_private_space_entry_update() from service_role;
grant execute on function public.protect_private_space_entry_update() to authenticated, service_role;

revoke all on function public.protect_private_space_reply_update() from public;
revoke all on function public.protect_private_space_reply_update() from anon;
revoke all on function public.protect_private_space_reply_update() from service_role;
grant execute on function public.protect_private_space_reply_update() to authenticated, service_role;

revoke all on function public.set_private_space_reply_created_at() from public;
revoke all on function public.set_private_space_reply_created_at() from anon;
revoke all on function public.set_private_space_reply_created_at() from service_role;
grant execute on function public.set_private_space_reply_created_at() to authenticated, service_role;

revoke all on function public.enforce_private_space_image_limit() from public;
revoke all on function public.enforce_private_space_image_limit() from anon;
revoke all on function public.enforce_private_space_image_limit() from service_role;
grant execute on function public.enforce_private_space_image_limit() to authenticated, service_role;


-- ============================================================
-- 12. Biblioteca de guias y documentacion
-- ============================================================

create table if not exists public.library_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  name text not null unique check (char_length(btrim(name)) between 1 and 80),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists library_categories_order_idx
  on public.library_categories(sort_order, name);

insert into public.library_categories (slug, name, sort_order)
values
  ('guias', 'Guías', 10),
  ('documentacion', 'Documentación', 20),
  ('formatos', 'Formatos', 30),
  ('inventarios', 'Inventarios', 40),
  ('otros', 'Otros', 50)
on conflict (slug) do nothing;

create table if not exists public.library_folders (
  id uuid primary key default gen_random_uuid(),
  department text not null check (department in ('general', 'it', 'hr')),
  category_id uuid not null references public.library_categories(id) on delete restrict,
  parent_id uuid references public.library_folders(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (parent_id is null or parent_id <> id)
);

create unique index if not exists library_folders_unique_name_idx
  on public.library_folders (
    department,
    category_id,
    coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid),
    lower(btrim(name))
  );

create index if not exists library_folders_department_category_idx
  on public.library_folders(department, category_id, parent_id);

create table if not exists public.library_documents (
  id uuid primary key default gen_random_uuid(),
  department text not null check (department in ('general', 'it', 'hr')),
  category_id uuid not null references public.library_categories(id) on delete restrict,
  folder_id uuid references public.library_folders(id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 2000),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists library_documents_department_idx
  on public.library_documents(department, updated_at desc);

create index if not exists library_documents_category_idx
  on public.library_documents(department, category_id, updated_at desc);

create index if not exists library_documents_folder_idx
  on public.library_documents(folder_id, updated_at desc);

create table if not exists public.library_document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.library_documents(id) on delete cascade,
  version_number integer not null check (version_number > 0),
  storage_path text not null unique check (
    char_length(storage_path) between 1 and 500
    and storage_path ~ '^(general|it|hr)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$'
  ),
  file_name text not null check (
    char_length(file_name) between 1 and 200
    and file_name ~* '\.(pdf|doc|docx|xls|xlsx|ppt|pptx|png|jpg|jpeg|webp|txt|csv|rtf|zip)$'
  ),
  mime_type text not null check (mime_type in (
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/png',
    'image/jpeg',
    'image/webp',
    'text/plain',
    'text/csv',
    'application/rtf',
    'application/zip'
  )),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (document_id, version_number)
);

create index if not exists library_document_versions_document_idx
  on public.library_document_versions(document_id, version_number desc);

create index if not exists library_document_versions_author_idx
  on public.library_document_versions(uploaded_by);

-- Permisos de la biblioteca.
-- General es un ambito global: lo puede consultar cualquier perfil activo.
-- Los departamentos especificos solo los ve su area o el admin general.
create or replace function public.can_view_library_department(p_department text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active = true
      and (
        p_department = 'general'
        or (p.role = 'admin' and p.is_super_admin = true)
        or p.department = p_department
      )
  );
$$;

-- General solo lo administra el admin general. Cada admin de area conserva
-- la gestion de su propio departamento, nunca la de General ni la de otra area.
create or replace function public.can_manage_library_department(p_department text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active = true
      and (
        (p.role = 'admin' and p.is_super_admin = true)
        or (
          p_department <> 'general'
          and p.role = 'admin'
          and p.is_super_admin = false
          and p.department = p_department
        )
      )
  );
$$;

-- MIME esperado segun la extension declarada. Evita combinaciones incoherentes.
create or replace function public.library_expected_mime(p_file_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case lower(substring(coalesce(p_file_name, '') from '\.([^.]+)$'))
    when 'pdf' then 'application/pdf'
    when 'doc' then 'application/msword'
    when 'docx' then 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    when 'xls' then 'application/vnd.ms-excel'
    when 'xlsx' then 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    when 'ppt' then 'application/vnd.ms-powerpoint'
    when 'pptx' then 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    when 'png' then 'image/png'
    when 'jpg' then 'image/jpeg'
    when 'jpeg' then 'image/jpeg'
    when 'webp' then 'image/webp'
    when 'txt' then 'text/plain'
    when 'csv' then 'text/csv'
    when 'rtf' then 'application/rtf'
    when 'zip' then 'application/zip'
    else null
  end;
$$;

-- Comprueba si una ruta de Storage ya pertenece a una version registrada.
-- SECURITY DEFINER: la politica de Storage debe ver todas las versiones,
-- no solo las que el usuario puede leer por RLS.
create or replace function public.library_version_exists(p_storage_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.library_document_versions v
    join public.library_documents d on d.id = v.document_id
    where v.storage_path = p_storage_path
      and d.id::text = split_part(p_storage_path, '/', 2)
      and d.department = split_part(p_storage_path, '/', 1)
      and public.can_manage_library_department(d.department)
  );
$$;

-- Una ruta solo es visible si esta registrada como version y su documento
-- pertenece a un departamento que el usuario puede consultar.
create or replace function public.can_view_library_storage_path(p_storage_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.library_document_versions v
    join public.library_documents d on d.id = v.document_id
    where v.storage_path = p_storage_path
      and d.department = split_part(p_storage_path, '/', 1)
      and public.can_view_library_department(d.department)
  );
$$;

-- Validacion de carpetas: ubicacion coherente e inmutable.
create or replace function public.validate_library_folder()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent_department text;
  v_parent_category uuid;
begin
  if new.parent_id is not null then
    select f.department, f.category_id
      into v_parent_department, v_parent_category
      from public.library_folders f
     where f.id = new.parent_id;

    if not found then
      raise exception 'La carpeta padre no existe.';
    end if;

    if v_parent_department <> new.department or v_parent_category <> new.category_id then
      raise exception 'La carpeta debe pertenecer al mismo departamento y categoría que su carpeta padre.';
    end if;
  end if;

  if tg_op = 'UPDATE' and (
    new.id is distinct from old.id
    or new.department is distinct from old.department
    or new.category_id is distinct from old.category_id
    or new.parent_id is distinct from old.parent_id
    or new.created_by is distinct from old.created_by
    or new.created_at is distinct from old.created_at
  ) then
    raise exception 'No puedes cambiar la ubicación ni el creador de la carpeta.';
  end if;

  return new;
end;
$$;

-- Validacion de documentos: la carpeta debe corresponder al departamento/categoria.
create or replace function public.validate_library_document()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_folder_department text;
  v_folder_category uuid;
begin
  if new.folder_id is not null then
    select f.department, f.category_id
      into v_folder_department, v_folder_category
      from public.library_folders f
     where f.id = new.folder_id;

    if not found then
      raise exception 'La carpeta seleccionada no existe.';
    end if;

    if v_folder_department <> new.department or v_folder_category <> new.category_id then
      raise exception 'El documento debe estar en una carpeta de su mismo departamento y categoría.';
    end if;
  end if;

  if tg_op = 'UPDATE' and (
    new.id is distinct from old.id
    or new.department is distinct from old.department
    or new.created_by is distinct from old.created_by
    or new.created_at is distinct from old.created_at
  ) then
    raise exception 'No puedes cambiar el departamento, el creador ni la fecha de creación del documento.';
  end if;

  return new;
end;
$$;

-- Numero de version consecutivo por documento, protegido ante concurrencia.
create or replace function public.set_library_version_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_department text;
begin
  select d.department
    into v_department
    from public.library_documents d
   where d.id = new.document_id
   for update;

  if v_department is null then
    raise exception 'Documento no encontrado.';
  end if;

  if new.mime_type is distinct from public.library_expected_mime(new.file_name) then
    raise exception 'El tipo MIME no corresponde a la extensión del archivo.';
  end if;

  if new.storage_path not like v_department || '/' || new.document_id::text || '/%' then
    raise exception 'La ruta del archivo no corresponde al documento.';
  end if;

  select coalesce(max(v.version_number), 0) + 1
    into new.version_number
    from public.library_document_versions v
   where v.document_id = new.document_id;

  return new;
end;
$$;

create or replace function public.touch_library_document()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.library_documents
     set updated_at = now()
   where id = new.document_id;
  return new;
end;
$$;

-- Eliminacion controlada de un documento completo.
-- Borra primero las filas (y sus versiones por cascade) y devuelve las rutas
-- de Storage que el cliente debe limpiar despues. Asi nunca quedan versiones
-- apuntando a archivos ya eliminados.
create or replace function public.delete_library_document(p_document_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_department text;
  v_paths text[];
begin
  if auth.uid() is null then
    raise exception 'No hay una sesión activa.';
  end if;

  select d.department
    into v_department
    from public.library_documents d
   where d.id = p_document_id
   for update;

  if v_department is null then
    raise exception 'Documento no encontrado.';
  end if;

  if not public.can_manage_library_department(v_department) then
    raise exception 'No tienes permiso para eliminar este documento.';
  end if;

  select coalesce(array_agg(v.storage_path order by v.version_number), '{}'::text[])
    into v_paths
    from public.library_document_versions v
   where v.document_id = p_document_id;

  delete from public.library_documents d
   where d.id = p_document_id;

  return to_jsonb(v_paths);
end;
$$;

drop trigger if exists library_folders_updated_at on public.library_folders;
create trigger library_folders_updated_at
  before update on public.library_folders
  for each row execute function public.set_updated_at();

drop trigger if exists library_folders_validate on public.library_folders;
create trigger library_folders_validate
  before insert or update on public.library_folders
  for each row execute function public.validate_library_folder();

drop trigger if exists library_documents_updated_at on public.library_documents;
create trigger library_documents_updated_at
  before update on public.library_documents
  for each row execute function public.set_updated_at();

drop trigger if exists library_documents_validate on public.library_documents;
create trigger library_documents_validate
  before insert or update on public.library_documents
  for each row execute function public.validate_library_document();

drop trigger if exists library_document_versions_number on public.library_document_versions;
create trigger library_document_versions_number
  before insert on public.library_document_versions
  for each row execute function public.set_library_version_number();

drop trigger if exists library_document_versions_touch on public.library_document_versions;
create trigger library_document_versions_touch
  after insert on public.library_document_versions
  for each row execute function public.touch_library_document();

-- Bucket privado de la biblioteca.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'library-documents',
  'library-documents',
  false,
  26214400,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/png',
    'image/jpeg',
    'image/webp',
    'text/plain',
    'text/csv',
    'application/rtf',
    'application/zip'
  ]
)
on conflict (id) do update
  set name = excluded.name,
      public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

alter table public.library_categories enable row level security;
alter table public.library_folders enable row level security;
alter table public.library_documents enable row level security;
alter table public.library_document_versions enable row level security;

-- Categorias: visibles para el equipo activo; solo el admin general las administra.
-- Definiciones separadas por operacion, alineadas con produccion.
drop policy if exists "library_categories_manage_super_admin" on public.library_categories; -- legado
drop policy if exists "library_categories_select_active" on public.library_categories;
create policy "library_categories_select_active"
  on public.library_categories
  for select
  to authenticated
  using (public.is_active() or public.is_super_admin());

drop policy if exists "library_categories_insert_super_admin" on public.library_categories;
create policy "library_categories_insert_super_admin"
  on public.library_categories
  for insert
  to authenticated
  with check (public.is_super_admin());

drop policy if exists "library_categories_update_super_admin" on public.library_categories;
create policy "library_categories_update_super_admin"
  on public.library_categories
  for update
  to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

drop policy if exists "library_categories_delete_super_admin" on public.library_categories;
create policy "library_categories_delete_super_admin"
  on public.library_categories
  for delete
  to authenticated
  using (public.is_super_admin());

-- Carpetas: lectura por departamento; gestion solo de su area o admin general.
drop policy if exists "library_folders_select_department" on public.library_folders;
-- Equivalente a can_view_library_department(department) con el contexto de
-- sesion en InitPlan por consulta.
create policy "library_folders_select_department"
  on public.library_folders
  for select
  to authenticated
  using (
    (select public.is_active())
    and (
      department = 'general'
      or (select public.is_super_admin())
      or department = (select public.current_department())
    )
  );

drop policy if exists "library_folders_insert_managers" on public.library_folders;
create policy "library_folders_insert_managers"
  on public.library_folders
  for insert
  to authenticated
  with check (
    public.can_manage_library_department(department)
    and created_by = auth.uid()
  );

drop policy if exists "library_folders_update_managers" on public.library_folders;
create policy "library_folders_update_managers"
  on public.library_folders
  for update
  to authenticated
  using (public.can_manage_library_department(department))
  with check (public.can_manage_library_department(department));

drop policy if exists "library_folders_delete_managers" on public.library_folders;
create policy "library_folders_delete_managers"
  on public.library_folders
  for delete
  to authenticated
  using (public.can_manage_library_department(department));

-- Documentos: lectura por departamento; gestion de su area o admin general.
drop policy if exists "library_documents_select_department" on public.library_documents;
-- Equivalente a can_view_library_department(department) con el contexto de
-- sesion en InitPlan por consulta.
create policy "library_documents_select_department"
  on public.library_documents
  for select
  to authenticated
  using (
    (select public.is_active())
    and (
      department = 'general'
      or (select public.is_super_admin())
      or department = (select public.current_department())
    )
  );

drop policy if exists "library_documents_insert_managers" on public.library_documents;
create policy "library_documents_insert_managers"
  on public.library_documents
  for insert
  to authenticated
  with check (
    public.can_manage_library_department(department)
    and created_by = auth.uid()
  );

drop policy if exists "library_documents_update_managers" on public.library_documents;
create policy "library_documents_update_managers"
  on public.library_documents
  for update
  to authenticated
  using (public.can_manage_library_department(department))
  with check (public.can_manage_library_department(department));

-- El borrado de documentos no se concede a authenticated: se hace mediante
-- public.delete_library_document(), que valida permisos y conserva la
-- consistencia entre las filas y Storage. Se elimina la politica anterior
-- para que una migracion sobre una base existente no conserve el borrado directo.
drop policy if exists "library_documents_delete_managers" on public.library_documents;

-- Versiones: solo lectura/insercion, nunca se sobrescriben.
drop policy if exists "library_versions_select_department" on public.library_document_versions;
-- La visibilidad del documento ya aplica su propia politica SELECT; se resuelve
-- como conjunto una vez por consulta.
create policy "library_versions_select_department"
  on public.library_document_versions
  for select
  to authenticated
  using (document_id in (select id from public.library_documents));

drop policy if exists "library_versions_insert_managers" on public.library_document_versions;
create policy "library_versions_insert_managers"
  on public.library_document_versions
  for insert
  to authenticated
  with check (
    uploaded_by = auth.uid()
    and exists (
      select 1
      from public.library_documents d
      where d.id = document_id
        and public.can_manage_library_department(d.department)
    )
  );

-- Storage de la biblioteca: ruta departamento/documento/version/archivo.
-- Lectura: solo objetos registrados como version y visibles por departamento.
drop policy if exists "library_documents_storage_read" on storage.objects;
create policy "library_documents_storage_read"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'library-documents'
    and public.is_active()
    and (storage.foldername(name))[1] in ('general', 'it', 'hr')
    and (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and (storage.foldername(name))[3] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.can_view_library_storage_path(name)
  );

-- Insercion: el objeto aun no tiene fila de version; se permite al gestor del
-- documento, pero no se puede reutilizar una ruta ya registrada como version.
drop policy if exists "library_documents_storage_insert" on storage.objects;
create policy "library_documents_storage_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'library-documents'
    and public.is_active()
    and (storage.foldername(name))[1] in ('general', 'it', 'hr')
    and (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and (storage.foldername(name))[3] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and not public.library_version_exists(name)
    and exists (
      select 1
      from public.library_documents d
      where d.id::text = (storage.foldername(name))[2]
        and d.department = (storage.foldername(name))[1]
        and public.can_manage_library_department(d.department)
    )
  );

-- Borrado: solo objetos que ya no estan registrados como version. El borrado
-- de un documento se hace primero en PostgreSQL mediante la RPC; despues el
-- cliente limpia las rutas huerfanas. Un archivo de una version existente no
-- se puede borrar individualmente.
drop policy if exists "library_documents_storage_delete" on storage.objects;
create policy "library_documents_storage_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'library-documents'
    and public.is_active()
    and (storage.foldername(name))[1] in ('general', 'it', 'hr')
    and (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and (storage.foldername(name))[3] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.can_manage_library_department((storage.foldername(name))[1])
    and not public.library_version_exists(name)
  );

-- No se crea una politica de UPDATE: los objetos registrados no se sobrescriben.

-- Permisos de tabla.
revoke all on public.library_categories from public;
revoke all on public.library_categories from anon;
grant select, insert, update, delete on public.library_categories to authenticated;

revoke all on public.library_folders from public;
revoke all on public.library_folders from anon;
grant select, insert, update, delete on public.library_folders to authenticated;

revoke all on public.library_documents from public;
revoke all on public.library_documents from anon;
revoke all on public.library_documents from authenticated;
grant select, insert, update on public.library_documents to authenticated;

revoke all on public.library_document_versions from public;
revoke all on public.library_document_versions from anon;
grant select, insert on public.library_document_versions to authenticated;

-- Permisos de funciones.
revoke all on function public.can_view_library_department(text) from public;
revoke all on function public.can_view_library_department(text) from anon;
revoke all on function public.can_view_library_department(text) from service_role;
grant execute on function public.can_view_library_department(text) to authenticated;

revoke all on function public.can_manage_library_department(text) from public;
revoke all on function public.can_manage_library_department(text) from anon;
revoke all on function public.can_manage_library_department(text) from service_role;
grant execute on function public.can_manage_library_department(text) to authenticated;

revoke all on function public.library_expected_mime(text) from public;
revoke all on function public.library_expected_mime(text) from anon;
revoke all on function public.library_expected_mime(text) from service_role;
grant execute on function public.library_expected_mime(text) to authenticated, service_role;

revoke all on function public.library_version_exists(text) from public;
revoke all on function public.library_version_exists(text) from anon;
revoke all on function public.library_version_exists(text) from service_role;
grant execute on function public.library_version_exists(text) to authenticated;

revoke all on function public.can_view_library_storage_path(text) from public;
revoke all on function public.can_view_library_storage_path(text) from anon;
revoke all on function public.can_view_library_storage_path(text) from service_role;
grant execute on function public.can_view_library_storage_path(text) to authenticated;

revoke all on function public.validate_library_folder() from public;
revoke all on function public.validate_library_folder() from anon;
revoke all on function public.validate_library_folder() from service_role;
grant execute on function public.validate_library_folder() to authenticated, service_role;

revoke all on function public.validate_library_document() from public;
revoke all on function public.validate_library_document() from anon;
revoke all on function public.validate_library_document() from service_role;
grant execute on function public.validate_library_document() to authenticated, service_role;

revoke all on function public.set_library_version_number() from public;
revoke all on function public.set_library_version_number() from anon;
revoke all on function public.set_library_version_number() from service_role;
grant execute on function public.set_library_version_number() to authenticated, service_role;

revoke all on function public.touch_library_document() from public;
revoke all on function public.touch_library_document() from anon;
revoke all on function public.touch_library_document() from service_role;
grant execute on function public.touch_library_document() to authenticated, service_role;

revoke all on function public.delete_library_document(uuid) from public;
revoke all on function public.delete_library_document(uuid) from anon;
revoke all on function public.delete_library_document(uuid) from service_role;
grant execute on function public.delete_library_document(uuid) to authenticated;


-- ============================================================
-- 13. Resumir CVs (exclusivo de Recursos Humanos)
-- ============================================================
-- Acceso: solo perfiles activos de RH. is_cv_hr_viewer() permite consultar y
-- descargar a admin o miembro; is_cv_hr_admin() exige admin y habilita las
-- escrituras. Ambas excluyen de forma explicita al administrador general,
-- aunque tenga department = 'hr': el superadmin no entra por el portal, la API
-- ni Storage. No se modifica is_hr() porque QR y Splan dependen de ella.
--
-- cv_documents solo concede SELECT a authenticated. Las altas y cambios de
-- estado los hacen las Edge Functions con service_role despues de validar el
-- perfil, para no confiar en identificadores ni rutas del navegador.
-- hr_candidates y hr_candidate_changes tienen RLS; las correcciones manuales
-- pasan por public.update_cv_candidate_profile() (security definer, admin RH) y
-- la auditoria es de solo lectura desde el navegador.
-- No hay borrado automatico de candidatos: los CV se conservan hasta que RH los
-- elimine o sean reemplazados por un CV nuevo ya validado. La limpieza del
-- documento anterior usa la tumba delete_pending y puede reintentarse.

create or replace function public.is_cv_hr_viewer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active = true
      and p.department = 'hr'
      and p.role in ('admin', 'member')
      and p.is_super_admin = false
  );
$$;

create or replace function public.is_cv_hr_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active = true
      and p.department = 'hr'
      and p.role = 'admin'
      and p.is_super_admin = false
  );
$$;

-- Compatibilidad: is_cv_hr() conserva el significado de consulta (viewer).
create or replace function public.is_cv_hr()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_cv_hr_viewer();
$$;

-- Solo authenticated: la policy se evalua con el JWT del usuario. Las Edge
-- Functions validan el perfil con ese mismo JWT, nunca con service_role.
revoke all on function public.is_cv_hr_viewer() from public;
revoke all on function public.is_cv_hr_viewer() from anon;
revoke all on function public.is_cv_hr_viewer() from service_role;
grant execute on function public.is_cv_hr_viewer() to authenticated;

revoke all on function public.is_cv_hr_admin() from public;
revoke all on function public.is_cv_hr_admin() from anon;
revoke all on function public.is_cv_hr_admin() from service_role;
grant execute on function public.is_cv_hr_admin() to authenticated;

revoke all on function public.is_cv_hr() from public;
revoke all on function public.is_cv_hr() from anon;
revoke all on function public.is_cv_hr() from service_role;
grant execute on function public.is_cv_hr() to authenticated;

-- Hash SHA-256 canónico para snapshots de fusión. Resuelve el esquema real de
-- pgcrypto (Supabase puede instalar la extensión fuera de public) y no cae a MD5.
do $$
declare
  v_schema text;
begin
  select n.nspname
    into v_schema
    from pg_extension e
    join pg_namespace n on n.oid = e.extnamespace
   where e.extname = 'pgcrypto';

  if v_schema is null
     or not exists (
       select 1
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = v_schema
          and p.proname = 'digest'
     ) then
    raise exception 'Preflight merge: pgcrypto no expone digest(). No se instala la función de hash.';
  end if;

  execute format($f$
    create or replace function public.cv_merge_sha256(p_value jsonb)
    returns text
    language sql
    immutable
    strict
    set search_path = ''
    as $body$
      select encode(%I.digest(convert_to(p_value::text, 'UTF8'), 'sha256'), 'hex')
    $body$;
  $f$, v_schema);
end $$;

revoke all on function public.cv_merge_sha256(jsonb) from public;
revoke all on function public.cv_merge_sha256(jsonb) from anon;
revoke all on function public.cv_merge_sha256(jsonb) from authenticated;
revoke all on function public.cv_merge_sha256(jsonb) from service_role;

-- Filtros compartidos para clasificar candidatos de RH.
create table if not exists public.hr_cv_filters (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists hr_cv_filters_name_unique_idx on public.hr_cv_filters(lower(btrim(name)));
create index if not exists hr_cv_filters_created_by_idx
  on public.hr_cv_filters(created_by) where created_by is not null;
drop trigger if exists hr_cv_filters_updated_at on public.hr_cv_filters;
create trigger hr_cv_filters_updated_at before update on public.hr_cv_filters
  for each row execute function public.set_updated_at();

-- Ficha de candidato. profile_overrides solo contiene correcciones de RH.
create table if not exists public.hr_candidates (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  profile_overrides jsonb not null default '{}'::jsonb,
  filter_id uuid references public.hr_cv_filters(id) on delete set null,
  -- Documento vigente del candidato; la FK se añade después de crear cv_documents.
  current_document_id uuid,
  -- Fusión manual de fichas: el origen queda terminal con merged_into/merged_at.
  merged_into_candidate_id uuid,
  merged_at timestamptz,
  constraint hr_candidates_profile_overrides_object
    check (jsonb_typeof(profile_overrides) = 'object'),
  constraint hr_candidates_merged_into_fkey
    foreign key (merged_into_candidate_id) references public.hr_candidates(id)
    on delete restrict,
  constraint hr_candidates_merge_not_self
    check (merged_into_candidate_id is null or merged_into_candidate_id <> id),
  constraint hr_candidates_merge_state
    check ((merged_into_candidate_id is null) = (merged_at is null))
);

drop trigger if exists hr_candidates_updated_at on public.hr_candidates;
create trigger hr_candidates_updated_at
  before update on public.hr_candidates
  for each row execute function public.set_updated_at();

create index if not exists hr_candidates_created_idx
  on public.hr_candidates(created_at desc);
create index if not exists hr_candidates_created_by_idx
  on public.hr_candidates(created_by) where created_by is not null;
create index if not exists hr_candidates_filter_idx on public.hr_candidates(filter_id) where filter_id is not null;
create index if not exists hr_candidates_merged_into_idx
  on public.hr_candidates(merged_into_candidate_id)
  where merged_into_candidate_id is not null;

-- Evento append-only de fusión manual de fichas de candidatos.
create table if not exists public.cv_candidate_merges (
  id uuid primary key default gen_random_uuid(),
  source_candidate_id uuid not null references public.hr_candidates(id) on delete restrict,
  target_candidate_id uuid not null references public.hr_candidates(id) on delete restrict,
  merged_by uuid references public.profiles(id) on delete restrict,
  merged_at timestamptz not null default now(),
  source_current_document_id uuid,
  target_current_document_id uuid,
  resulting_current_document_id uuid,
  expected_snapshot jsonb not null,
  documents jsonb not null default '[]'::jsonb,
  decisions jsonb not null default '{}'::jsonb,
  source_profile_overrides jsonb not null default '{}'::jsonb,
  target_profile_overrides jsonb not null default '{}'::jsonb,
  resulting_profile_overrides jsonb not null default '{}'::jsonb,
  constraint cv_candidate_merges_not_self
    check (source_candidate_id <> target_candidate_id),
  constraint cv_candidate_merges_source_unique
    unique (source_candidate_id),
  constraint cv_candidate_merges_expected_object
    check (jsonb_typeof(expected_snapshot) = 'object'),
  constraint cv_candidate_merges_documents_array
    check (jsonb_typeof(documents) = 'array'),
  constraint cv_candidate_merges_decisions_object
    check (jsonb_typeof(decisions) = 'object'),
  constraint cv_candidate_merges_source_overrides_object
    check (jsonb_typeof(source_profile_overrides) = 'object'),
  constraint cv_candidate_merges_target_overrides_object
    check (jsonb_typeof(target_profile_overrides) = 'object'),
  constraint cv_candidate_merges_resulting_overrides_object
    check (jsonb_typeof(resulting_profile_overrides) = 'object')
);

create index if not exists cv_candidate_merges_target_idx
  on public.cv_candidate_merges(target_candidate_id, merged_at desc);
create index if not exists cv_candidate_merges_merged_at_idx
  on public.cv_candidate_merges(merged_at desc);
create index if not exists cv_candidate_merges_merged_by_idx
  on public.cv_candidate_merges(merged_by) where merged_by is not null;

create table if not exists public.cv_documents (
  id uuid primary key default gen_random_uuid(),
  uploaded_by uuid references public.profiles(id) on delete set null,
  original_file_name text not null
    check (char_length(btrim(original_file_name)) between 1 and 255),
  storage_path text not null unique
    check (storage_path ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(pdf|docx)$'),
  -- Los .doc antiguos no se admiten: el runtime no puede convertirlos y el
  -- resumen saldria incompleto. RH debe convertir a PDF o DOCX.
  mime_type text not null
    check (mime_type in (
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    )),
  size_bytes bigint not null
    check (size_bytes > 0 and size_bytes <= 10485760),
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'completed', 'error')),
  attempts int not null default 0
    check (attempts >= 0 and attempts <= 10),
  -- Token de propiedad del intento. NULL en filas anteriores a la fase 0.1.
  attempt_id uuid,
  -- Ficha de candidato. NULL solo en filas historicas sin backfill.
  candidate_id uuid references public.hr_candidates(id) on delete set null,
  -- Documento anterior al que reemplaza esta fila. NULL en cargas iniciales.
  replaces_document_id uuid,
  -- SHA-256 hexadecimal calculado en el servidor sobre los bytes reales.
  file_sha256 text
    check (file_sha256 is null or file_sha256 ~ '^[0-9a-f]{64}$'),
  -- Perfil normalizado cv-profile-v2. NULL en filas antiguas o sin perfil.
  analysis_profile jsonb
    check (
      analysis_profile is null or (
        jsonb_typeof(analysis_profile) = 'object'
        and analysis_profile->>'schema_version' = 'cv-profile-v2'
      )
    ),
  -- Estado del analisis persistido (fase 6). NULL en filas antiguas o sin traza.
  analysis_status text
    check (analysis_status is null or analysis_status in ('ok', 'partial')),
  -- Contrato versionado cv-analysis-v1. Nunca contiene el documento completo.
  analysis_result jsonb
    check (analysis_result is null or jsonb_typeof(analysis_result) = 'object'),
  -- Solo codigos cortos, nunca contenido del CV ni datos personales.
  error_code text
    check (error_code is null or char_length(error_code) <= 60),
  candidate_name text
    check (candidate_name is null or char_length(candidate_name) <= 160),
  summary text
    check (summary is null or char_length(summary) <= 12000),
  experience jsonb not null default '[]'::jsonb
    check (jsonb_typeof(experience) = 'array'),
  education jsonb not null default '[]'::jsonb
    check (jsonb_typeof(education) = 'array'),
  skills jsonb not null default '{}'::jsonb
    check (jsonb_typeof(skills) = 'object'),
  additional jsonb not null default '{}'::jsonb
    check (jsonb_typeof(additional) = 'object'),
  model text
    check (model is null or char_length(model) <= 80),
  prompt_version text
    check (prompt_version is null or char_length(prompt_version) <= 40),
  tokens_in int
    check (tokens_in is null or tokens_in >= 0),
  tokens_out int
    check (tokens_out is null or tokens_out >= 0),
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists cv_documents_created_idx
  on public.cv_documents(created_at desc);

create index if not exists cv_documents_status_idx
  on public.cv_documents(status, created_at desc);

create index if not exists cv_documents_candidate_idx
  on public.cv_documents(candidate_id);
create index if not exists cv_documents_replaces_document_idx
  on public.cv_documents(replaces_document_id) where replaces_document_id is not null;
create index if not exists cv_documents_uploaded_by_idx
  on public.cv_documents(uploaded_by) where uploaded_by is not null;

create index if not exists cv_documents_file_sha256_idx
  on public.cv_documents(file_sha256)
  where file_sha256 is not null;

alter table public.hr_candidates
  drop constraint if exists hr_candidates_current_document_fkey;
alter table public.hr_candidates
  add constraint hr_candidates_current_document_fkey
  foreign key (current_document_id) references public.cv_documents(id)
  on delete set null;

create unique index if not exists hr_candidates_current_document_unique_idx
  on public.hr_candidates(current_document_id)
  where current_document_id is not null;

alter table public.cv_documents
  drop constraint if exists cv_documents_replaces_document_fkey;
alter table public.cv_documents
  add constraint cv_documents_replaces_document_fkey
  foreign key (replaces_document_id) references public.cv_documents(id)
  on delete set null;

alter table public.cv_documents
  drop constraint if exists cv_documents_not_replaces_self_check;
alter table public.cv_documents
  add constraint cv_documents_not_replaces_self_check
  check (replaces_document_id is null or replaces_document_id <> id);

-- Un candidato solo puede tener un reemplazo pendiente o en proceso.
create unique index if not exists cv_documents_active_replacement_idx
  on public.cv_documents(candidate_id)
  where candidate_id is not null
    and replaces_document_id is not null
    and status in ('pending', 'processing');

drop trigger if exists cv_documents_updated_at on public.cv_documents;
create trigger cv_documents_updated_at
  before update on public.cv_documents
  for each row execute function public.set_updated_at();

-- Reserva atómica por SHA-256. Es una tabla independiente: no se impone un
-- índice único sobre cv_documents.file_sha256 para no romper documentos
-- históricos, errores reintentables ni reemplazos.
create table if not exists public.cv_hash_reservations (
  file_sha256 text primary key,
  document_id uuid not null references public.cv_documents(id) on delete cascade,
  attempt_id uuid not null,
  state text not null default 'processing',
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cv_hash_reservations_file_sha256_check
    check (file_sha256 ~ '^[0-9a-f]{64}$'),
  constraint cv_hash_reservations_state_check
    check (state in ('processing', 'completed')),
  constraint cv_hash_reservations_expiry_check
    check (
      (state = 'processing' and expires_at is not null)
      or (state = 'completed' and expires_at is null)
    )
);

create index if not exists cv_hash_reservations_document_idx
  on public.cv_hash_reservations(document_id);

drop trigger if exists cv_hash_reservations_updated_at on public.cv_hash_reservations;
create trigger cv_hash_reservations_updated_at
  before update on public.cv_hash_reservations
  for each row execute function public.set_updated_at();

-- Finaliza o libera la reserva en la misma transacción que actualiza el
-- documento. La condición por attempt_id impide que un worker antiguo toque la
-- reserva de un intento posterior.
create or replace function public.sync_cv_document_hash_reservation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'completed'
     and old.status is distinct from 'completed'
     and new.file_sha256 is not null then
    if new.attempt_id is null then
      raise exception 'El documento completado no tiene un intento asociado.'
        using errcode = 'P0001';
    end if;

    update public.cv_hash_reservations r
       set state = 'completed',
           attempt_id = new.attempt_id,
           expires_at = null,
           updated_at = now()
     where r.file_sha256 = new.file_sha256
       and r.document_id = new.id
       and r.attempt_id = new.attempt_id
       and r.state = 'processing'
       and r.expires_at > now();

    if not found then
      raise exception 'El documento no posee una reserva vigente para su hash.'
        using errcode = 'P0001';
    end if;
  elsif old.status = 'processing'
        and (new.status <> 'processing'
             or old.attempt_id is distinct from new.attempt_id) then
    delete from public.cv_hash_reservations r
     where r.document_id = old.id
       and r.state = 'processing'
       and r.attempt_id = old.attempt_id;
  elsif old.status = 'completed' and new.status <> 'completed' then
    delete from public.cv_hash_reservations r
     where r.document_id = old.id
       and r.state = 'completed';
  end if;

  return new;
end;
$$;

drop trigger if exists cv_documents_sync_hash_reservation on public.cv_documents;
create trigger cv_documents_sync_hash_reservation
  before update on public.cv_documents
  for each row execute function public.sync_cv_document_hash_reservation();

-- Adquisición atómica de la reserva para un documento en processing.
create or replace function public.acquire_cv_hash_reservation(
  p_document_id uuid,
  p_attempt_id uuid,
  p_file_sha256 text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc record;
  v_res public.cv_hash_reservations%rowtype;
  v_owner record;
begin
  if p_document_id is null
     or p_attempt_id is null
     or p_file_sha256 is null
     or p_file_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'La reserva de hash no es válida.' using errcode = '22023';
  end if;

  select d.id, d.status, d.attempt_id, d.error_code
    into v_doc
    from public.cv_documents d
   where d.id = p_document_id
   for update;

  if not found
     or v_doc.status <> 'processing'
     or v_doc.error_code is not null
     or v_doc.attempt_id is distinct from p_attempt_id then
    return jsonb_build_object('status', 'lease_lost');
  end if;

  -- Cubre documentos completados históricos sin fila de reserva y también
  -- cualquier completado creado por el flujo nuevo.
  if exists (
    select 1
      from public.cv_documents d
     where d.file_sha256 = p_file_sha256
       and d.status = 'completed'
       and d.id <> p_document_id
  ) then
    return jsonb_build_object('status', 'duplicate');
  end if;

  loop
    select *
      into v_res
      from public.cv_hash_reservations r
     where r.file_sha256 = p_file_sha256
     for update;

    if found then
      if v_res.state = 'completed' then
        -- Revalidar tras el bloqueo: otro worker pudo completar y finalizar
        -- la reserva mientras esta transacción esperaba.
        if exists (
          select 1
            from public.cv_documents d
           where d.id = v_res.document_id
             and d.status = 'completed'
             and d.file_sha256 = p_file_sha256
        ) then
          return jsonb_build_object('status', 'duplicate');
        end if;

        update public.cv_hash_reservations r
           set document_id = p_document_id,
               attempt_id = p_attempt_id,
               state = 'processing',
               expires_at = now() + interval '15 minutes',
               updated_at = now()
         where r.file_sha256 = p_file_sha256;
        return jsonb_build_object('status', 'acquired');
      end if;

      select d.id, d.status, d.attempt_id, d.error_code, d.updated_at
        into v_owner
        from public.cv_documents d
       where d.id = v_res.document_id;

      -- Propietario vigente: mismo intento, processing sin error y updated_at
      -- reciente. authorizeAi() actualiza updated_at justo antes de la IA, por
      -- lo que la antigüedad se mide desde el documento, no solo desde la
      -- reserva. La expiración de expires_at por sí sola NO permite robar la
      -- reserva si el propietario sigue vigente.
      if found
         and v_owner.status = 'processing'
         and v_owner.error_code is null
         and v_owner.attempt_id = v_res.attempt_id
         and v_owner.updated_at is not null
         and now() - v_owner.updated_at <= interval '15 minutes' then
        if v_res.document_id = p_document_id
           and v_res.attempt_id = p_attempt_id then
          -- Reintento idempotente del mismo intento: renueva el lease.
          update public.cv_hash_reservations r
             set expires_at = now() + interval '15 minutes'
           where r.file_sha256 = p_file_sha256;
          return jsonb_build_object('status', 'acquired');
        end if;
        return jsonb_build_object('status', 'duplicate');
      end if;

      -- Propietario realmente obsoleto (> 15 min desde updated_at), fallido,
      -- con intento perdido, en otro estado o inexistente: sustitución atómica.
      update public.cv_hash_reservations r
         set document_id = p_document_id,
             attempt_id = p_attempt_id,
             state = 'processing',
             expires_at = now() + interval '15 minutes',
             updated_at = now()
       where r.file_sha256 = p_file_sha256;
      return jsonb_build_object('status', 'acquired');
    end if;

    begin
      insert into public.cv_hash_reservations (
        file_sha256,
        document_id,
        attempt_id,
        state,
        expires_at
      ) values (
        p_file_sha256,
        p_document_id,
        p_attempt_id,
        'processing',
        now() + interval '15 minutes'
      );
      return jsonb_build_object('status', 'acquired');
    exception when unique_violation then
      -- Otra transacción insertó la misma reserva: bloquear y reevaluar.
      null;
    end;
  end loop;
end;
$$;

-- Autorización atómica inmediatamente anterior a la llamada a IA.
-- Bloquea el documento y la reserva SHA-256 en la misma transacción: si otra
-- transacción recuperó la reserva (propietario realmente obsoleto), la
-- comprobación posterior al bloqueo ve el propietario nuevo y rechaza al
-- worker anterior. También renueva el lease del documento y de la reserva.
create or replace function public.authorize_cv_ai_processing(
  p_document_id uuid,
  p_attempt_id uuid,
  p_file_sha256 text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc record;
  v_res public.cv_hash_reservations%rowtype;
begin
  if p_document_id is null
     or p_attempt_id is null
     or p_file_sha256 is null
     or p_file_sha256 !~ '^[0-9a-f]{64}$' then
    return false;
  end if;

  -- Bloquear primero el documento (mismo orden que el trigger de
  -- sincronización y el reclamo de intento) para evitar deadlocks.
  select d.id, d.status, d.attempt_id, d.error_code
    into v_doc
    from public.cv_documents d
   where d.id = p_document_id
   for update;

  if not found
     or v_doc.status <> 'processing'
     or v_doc.error_code is not null
     or v_doc.attempt_id is distinct from p_attempt_id then
    return false;
  end if;

  -- Bloquear la reserva y validar su propietario real. Si una recuperación
  -- concurrente la sustituyó mientras esta transacción esperaba, FOR UPDATE
  -- devuelve la versión confirmada más reciente y la comprobación falla.
  select *
    into v_res
    from public.cv_hash_reservations r
   where r.file_sha256 = p_file_sha256
   for update;

  if not found
     or v_res.file_sha256 is distinct from p_file_sha256
     or v_res.state <> 'processing'
     or v_res.document_id is distinct from p_document_id
     or v_res.attempt_id is distinct from p_attempt_id then
    return false;
  end if;

  -- Renovar updated_at del documento (authorizeAi) y el lease de la reserva
  -- justo antes de la llamada externa. El trigger de sincronización no libera
  -- la reserva porque status y attempt_id no cambian.
  update public.cv_documents d
     set status = 'processing'
   where d.id = p_document_id;

  update public.cv_hash_reservations r
     set expires_at = now() + interval '15 minutes'
   where r.file_sha256 = p_file_sha256;

  return true;
end;
$$;

-- Auditoria de correcciones manuales. Solo lectura desde el navegador.
create table if not exists public.hr_candidate_changes (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.hr_candidates(id) on delete cascade,
  changed_by uuid references public.profiles(id) on delete set null,
  field_path text not null,
  old_value jsonb,
  new_value jsonb,
  merge_id uuid references public.cv_candidate_merges(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint hr_candidate_changes_field_path_check
    check (char_length(btrim(field_path)) between 1 and 200)
);

create index if not exists hr_candidate_changes_candidate_idx
  on public.hr_candidate_changes(candidate_id, created_at desc);
create index if not exists hr_candidate_changes_changed_by_idx
  on public.hr_candidate_changes(changed_by) where changed_by is not null;
create index if not exists hr_candidate_changes_merge_idx
  on public.hr_candidate_changes(merge_id)
  where merge_id is not null;

-- Protecciones de base de datos para fusión de fichas y cadenas A -> B -> C.
create or replace function public.cv_guard_hr_candidate_merge()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cycle boolean;
begin
  if tg_op = 'UPDATE' and old.merged_into_candidate_id is not null then
    raise exception 'La ficha ya está fusionada y no puede modificarse.'
      using errcode = 'P0001';
  end if;

  if new.current_document_id is not null then
    if not exists (
      select 1
        from public.cv_documents d
       where d.id = new.current_document_id
         and d.candidate_id = new.id
    ) then
      raise exception 'El documento vigente no pertenece a la ficha.'
        using errcode = 'P0001';
    end if;
  end if;

  if new.merged_into_candidate_id is null then
    if new.merged_at is not null then
      raise exception 'Una ficha activa no puede tener merged_at.'
        using errcode = 'P0001';
    end if;
    if exists (
      select 1 from public.cv_candidate_merges m
       where m.source_candidate_id = new.id
    ) then
      raise exception 'Una ficha activa no puede tener un evento como origen.'
        using errcode = 'P0001';
    end if;
    return new;
  end if;

  if new.merged_at is null then
    raise exception 'La ficha fusionada requiere merged_at.'
      using errcode = 'P0001';
  end if;
  if new.current_document_id is not null then
    raise exception 'Una ficha fusionada no puede conservar documento vigente.'
      using errcode = 'P0001';
  end if;
  if new.merged_into_candidate_id = new.id then
    raise exception 'Una ficha no puede fusionarse consigo misma.'
      using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.cv_candidate_merges m
     where m.source_candidate_id = new.id
  ) then
    raise exception 'La ficha ya tiene un evento como origen.'
      using errcode = 'P0001';
  end if;

  -- Recorrido con conjunto de visitados y corte explícito ante ciclos
  -- preexistentes en datos inconsistentes (evita UNION ALL infinito).
  with recursive chain(id, visited, is_cycle) as (
    select new.merged_into_candidate_id,
           array[new.id, new.merged_into_candidate_id],
           new.merged_into_candidate_id = new.id
    union all
    select c.merged_into_candidate_id,
           ch.visited || c.merged_into_candidate_id,
           c.merged_into_candidate_id = any(ch.visited)
      from public.hr_candidates c
      join chain ch on c.id = ch.id
     where c.merged_into_candidate_id is not null
       and not ch.is_cycle
  )
  select exists (
    select 1 from chain where is_cycle or id = new.id
  ) into v_cycle;
  if v_cycle then
    raise exception 'La fusión produciría un ciclo.'
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1
      from public.hr_candidates t
     where t.id = new.merged_into_candidate_id
       and t.merged_into_candidate_id is null
  ) then
    raise exception 'El destino de la fusión debe existir y estar activo.'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.cv_candidate_merges m
     where m.source_candidate_id = new.merged_into_candidate_id
  ) then
    raise exception 'El destino ya fue origen de otra fusión.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists hr_candidates_merge_guard on public.hr_candidates;
create trigger hr_candidates_merge_guard
  before insert or update on public.hr_candidates
  for each row execute function public.cv_guard_hr_candidate_merge();

create or replace function public.cv_guard_document_candidate_state()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.candidate_id is not null and exists (
    select 1
      from public.hr_candidates c
     where c.id = new.candidate_id
       and c.merged_into_candidate_id is not null
  ) then
    raise exception 'No se pueden asignar documentos a una ficha fusionada.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists cv_documents_guard_terminal_candidate on public.cv_documents;
create trigger cv_documents_guard_terminal_candidate
  before insert or update of candidate_id on public.cv_documents
  for each row execute function public.cv_guard_document_candidate_state();

create or replace function public.cv_guard_hr_candidate_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.merged_into_candidate_id is not null
     or exists (
       select 1 from public.cv_candidate_merges m
        where m.source_candidate_id = old.id or m.target_candidate_id = old.id
     )
     or exists (
       select 1 from public.hr_candidate_changes ch
        where ch.candidate_id = old.id
     ) then
    raise exception 'No se puede eliminar una ficha fusionada, referenciada por una fusión o con auditoría histórica.'
      using errcode = 'P0001';
  end if;
  return old;
end;
$$;

drop trigger if exists hr_candidates_protect_merge_trace on public.hr_candidates;
create trigger hr_candidates_protect_merge_trace
  before delete on public.hr_candidates
  for each row execute function public.cv_guard_hr_candidate_delete();

create or replace function public.cv_guard_merge_event_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'Los eventos de fusión son append-only.'
    using errcode = 'P0001';
end;
$$;

drop trigger if exists cv_candidate_merges_no_delete on public.cv_candidate_merges;
create trigger cv_candidate_merges_no_delete
  before update or delete on public.cv_candidate_merges
  for each row execute function public.cv_guard_merge_event_delete();

create or replace function public.cv_assert_candidate_merge_consistency()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
  v_candidate public.hr_candidates%rowtype;
begin
  if tg_table_name = 'hr_candidates' then
    select * into v_candidate
      from public.hr_candidates c
     where c.id = new.id;
    if not found then
      return null;
    end if;

    if v_candidate.merged_into_candidate_id is null then
      if exists (
        select 1 from public.cv_candidate_merges m
         where m.source_candidate_id = v_candidate.id
      ) then
        raise exception 'Ficha activa con evento como origen: %', v_candidate.id
          using errcode = 'P0001';
      end if;
    else
      select count(*) into v_count
        from public.cv_candidate_merges m
       where m.source_candidate_id = v_candidate.id
         and m.target_candidate_id = v_candidate.merged_into_candidate_id
         and m.merged_at = v_candidate.merged_at;
      if v_count <> 1 then
        raise exception 'Ficha terminal sin evento de fusión correspondiente: %', v_candidate.id
          using errcode = 'P0001';
      end if;
    end if;
  else
    if tg_op = 'DELETE' then
      raise exception 'Los eventos de fusión son append-only.'
        using errcode = 'P0001';
    end if;
    if not exists (
      select 1
        from public.hr_candidates c
       where c.id = new.source_candidate_id
         and c.merged_into_candidate_id = new.target_candidate_id
         and c.merged_at = new.merged_at
    ) then
      raise exception 'Evento de fusión sin ficha terminal correspondiente: %', new.source_candidate_id
        using errcode = 'P0001';
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists cv_candidates_merge_consistency on public.hr_candidates;
create constraint trigger cv_candidates_merge_consistency
  after insert or update on public.hr_candidates
  deferrable initially deferred
  for each row execute function public.cv_assert_candidate_merge_consistency();

drop trigger if exists cv_candidate_merges_state_consistency on public.cv_candidate_merges;
create constraint trigger cv_candidate_merges_state_consistency
  after insert or update or delete on public.cv_candidate_merges
  deferrable initially deferred
  for each row execute function public.cv_assert_candidate_merge_consistency();

-- Edicion manual del perfil: actualiza solo profile_overrides y audita cada
-- campo cambiado. No modifica cv_documents.analysis_profile.
create or replace function public.update_cv_candidate_profile(
  p_candidate_id uuid,
  p_profile_overrides jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_profile jsonb;
  v_current uuid;
  v_merged uuid;
  v_key text;
  v_value jsonb;
  v_item jsonb;
  v_type text;
  v_number numeric;
  v_old_present boolean;
  v_new_present boolean;
  v_old_value jsonb;
  v_new_value jsonb;
  v_old_effective jsonb;
  v_new_effective jsonb;
  v_parts text[];
  v_idx int;
  v_changed int := 0;
  v_updated_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'No hay una sesión activa.' using errcode = '42501';
  end if;

  if not public.is_cv_hr_admin() then
    raise exception 'Solo un administrador de RH puede editar el perfil.' using errcode = '42501';
  end if;

  if p_profile_overrides is null or jsonb_typeof(p_profile_overrides) <> 'object' then
    raise exception 'El perfil contiene ajustes inválidos.' using errcode = '22023';
  end if;

  if octet_length(p_profile_overrides::text) > 65536 then
    raise exception 'El perfil contiene demasiados ajustes.' using errcode = '22023';
  end if;

  select c.profile_overrides, c.current_document_id, c.merged_into_candidate_id
    into v_old, v_current, v_merged
    from public.hr_candidates c
   where c.id = p_candidate_id
   for update;

  if not found then
    raise exception 'Candidato no encontrado.' using errcode = 'P0002';
  end if;

  if v_merged is not null then
    raise exception 'La ficha está fusionada y no puede editarse.' using errcode = 'P0001';
  end if;

  v_old := coalesce(v_old, '{}'::jsonb);

  -- Perfil original inmutable del documento vigente para resolver valores
  -- efectivos del historial; si no tiene perfil, usa el último analizado.
  if v_current is not null then
    select d.analysis_profile
      into v_profile
      from public.cv_documents d
     where d.id = v_current
       and d.candidate_id = p_candidate_id
       and d.analysis_profile is not null;
  end if;
  if v_profile is null then
    select d.analysis_profile
      into v_profile
      from public.cv_documents d
     where d.candidate_id = p_candidate_id
       and d.analysis_profile is not null
     order by d.processed_at desc nulls last, d.created_at desc
     limit 1;
  end if;

  for v_key, v_value in
    select key, value from jsonb_each(p_profile_overrides)
  loop
    v_type := jsonb_typeof(v_value);
    if char_length(v_key) > 120 then
      raise exception 'Campo de perfil no permitido.' using errcode = '22023';
    end if;

    if v_key = 'summary' then
      if v_type <> 'string' then
        raise exception 'El resumen del perfil no es válido.' using errcode = '22023';
      end if;
      if char_length(v_value #>> '{}') > 5000 then
        raise exception 'El resumen del perfil es demasiado largo.' using errcode = '22023';
      end if;
    elsif v_key ~ '^(candidate\.(full_name|email|phone|location)|experience\.[0-9]{1,2}\.(company|position|period)|education\.[0-9]{1,2}\.(institution|program|level|period|status)|languages\.[0-9]{1,2}\.(name|level)|certifications\.[0-9]{1,2}\.(name|institution|date)|courses\.[0-9]{1,2}\.(name|institution|date)|additional\.(availability|mobility|driver_license|salary_expectation))$' then
      if v_type <> 'null' then
        if v_type <> 'string' then
          raise exception 'Campo de perfil no válido: %', v_key using errcode = '22023';
        end if;
        if char_length(v_value #>> '{}') > 500 then
          raise exception 'Campo de perfil demasiado largo: %', v_key using errcode = '22023';
        end if;
      end if;
    elsif v_key = 'candidate.age' then
      if v_type <> 'null' then
        if v_type <> 'number' then
          raise exception 'La edad del perfil no es válida.' using errcode = '22023';
        end if;
        v_number := (v_value #>> '{}')::numeric;
        if v_number < 0 or v_number > 120 or v_number <> trunc(v_number) then
          raise exception 'La edad del perfil no es válida.' using errcode = '22023';
        end if;
      end if;
    elsif v_key ~ '^experience\.[0-9]{1,2}\.type$' then
      if v_type <> 'null' then
        if v_type <> 'string' then
          raise exception 'Tipo de experiencia no válido.' using errcode = '22023';
        end if;
        if (v_value #>> '{}') not in ('formal', 'internship', 'social_service', 'freelance') then
          raise exception 'Tipo de experiencia no válido.' using errcode = '22023';
        end if;
      end if;
    elsif v_key ~ '^(experience\.[0-9]{1,2}\.(responsibilities|activities|tools)|skills\.(technical|professional|tools)|additional\.achievements)$' then
      if v_type <> 'array' then
        raise exception 'Lista de perfil no válida: %', v_key using errcode = '22023';
      end if;
      if jsonb_array_length(v_value) > 100 then
        raise exception 'Lista de perfil demasiado larga: %', v_key using errcode = '22023';
      end if;
      for v_item in select value from jsonb_array_elements(v_value)
      loop
        if jsonb_typeof(v_item) <> 'string' then
          raise exception 'Elemento de lista no válido: %', v_key using errcode = '22023';
        end if;
        if char_length(v_item #>> '{}') > 500 or btrim(v_item #>> '{}') = '' then
          raise exception 'Elemento de lista no válido: %', v_key using errcode = '22023';
        end if;
      end loop;
    else
      raise exception 'Campo de perfil no permitido: %', v_key using errcode = '22023';
    end if;

    if v_key ~ '^(experience|education|languages|certifications|courses)\.[0-9]{1,2}\.' then
      v_parts := string_to_array(v_key, '.');
      v_idx := v_parts[2]::int;
      if v_parts[2] <> v_idx::text then
        raise exception 'Campo de perfil no permitido: %', v_key using errcode = '22023';
      end if;
      if v_profile is null
         or jsonb_typeof(v_profile -> v_parts[1]) is distinct from 'array' then
        raise exception 'Campo de perfil fuera de rango: %', v_key using errcode = '22023';
      end if;
      if v_idx >= jsonb_array_length(v_profile -> v_parts[1]) then
        raise exception 'Campo de perfil fuera de rango: %', v_key using errcode = '22023';
      end if;
    end if;
  end loop;

  for v_key in
    select all_keys.key
      from (
        select key from jsonb_each(v_old)
        union
        select key from jsonb_each(p_profile_overrides)
      ) all_keys
     order by all_keys.key
  loop
    v_old_present := jsonb_exists(v_old, v_key);
    v_new_present := jsonb_exists(p_profile_overrides, v_key);
    v_old_value := case when v_old_present then v_old -> v_key else null::jsonb end;
    v_new_value := case when v_new_present then p_profile_overrides -> v_key else null::jsonb end;
    if v_old_present = v_new_present and v_old_value = v_new_value then
      continue;
    end if;

    -- Valor efectivo anterior: ajuste previo o valor original del análisis.
    if v_old_present then
      v_old_effective := v_old_value;
    elsif v_profile is null then
      v_old_effective := null;
    elsif v_key = 'summary' then
      v_old_effective := v_profile -> 'summary';
    elsif v_key ~ '^candidate\.' then
      v_old_effective := v_profile -> 'candidate' -> split_part(v_key, '.', 2);
    elsif v_key ~ '^skills\.' then
      v_old_effective := v_profile -> 'skills' -> split_part(v_key, '.', 2);
    elsif v_key ~ '^additional\.' then
      v_old_effective := v_profile -> 'additional' -> split_part(v_key, '.', 2);
    else
      v_parts := string_to_array(v_key, '.');
      v_old_effective := v_profile -> v_parts[1] -> (v_parts[2]::int) -> v_parts[3];
    end if;

    -- Valor efectivo nuevo: ajuste nuevo o valor original del análisis.
    if v_new_present then
      v_new_effective := v_new_value;
    elsif v_profile is null then
      v_new_effective := null;
    elsif v_key = 'summary' then
      v_new_effective := v_profile -> 'summary';
    elsif v_key ~ '^candidate\.' then
      v_new_effective := v_profile -> 'candidate' -> split_part(v_key, '.', 2);
    elsif v_key ~ '^skills\.' then
      v_new_effective := v_profile -> 'skills' -> split_part(v_key, '.', 2);
    elsif v_key ~ '^additional\.' then
      v_new_effective := v_profile -> 'additional' -> split_part(v_key, '.', 2);
    else
      v_parts := string_to_array(v_key, '.');
      v_new_effective := v_profile -> v_parts[1] -> (v_parts[2]::int) -> v_parts[3];
    end if;

    insert into public.hr_candidate_changes (
      candidate_id,
      changed_by,
      field_path,
      old_value,
      new_value
    )
    values (
      p_candidate_id,
      auth.uid(),
      v_key,
      v_old_effective,
      v_new_effective
    );
    v_changed := v_changed + 1;
  end loop;

  if v_changed = 0 then
    select c.updated_at
      into v_updated_at
      from public.hr_candidates c
     where c.id = p_candidate_id;
    return jsonb_build_object(
      'ok', true,
      'changed_fields', 0,
      'profile_overrides', v_old,
      'updated_at', v_updated_at
    );
  end if;

  update public.hr_candidates
     set profile_overrides = p_profile_overrides
   where id = p_candidate_id
  returning updated_at into v_updated_at;

  return jsonb_build_object(
    'ok', true,
    'changed_fields', v_changed,
    'profile_overrides', p_profile_overrides,
    'updated_at', v_updated_at
  );
end;
$$;

-- Reemplazo seguro del CV: el documento vigente no se toca mientras exista un
-- reemplazo pendiente o en proceso.
create or replace function public.prevent_cv_replacement_target_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
      from public.hr_candidates c
      join public.cv_documents r
        on r.candidate_id = c.id
     where c.current_document_id = old.id
       and r.id <> old.id
       and r.replaces_document_id is not null
       and r.status in ('pending', 'processing')
  ) then
    raise exception 'No se puede modificar ni eliminar el CV vigente mientras hay un reemplazo en curso.'
      using errcode = 'P0001';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists cv_documents_protect_replacement_target on public.cv_documents;
create trigger cv_documents_protect_replacement_target
  before update or delete on public.cv_documents
  for each row execute function public.prevent_cv_replacement_target_change();

-- Registra una fila pending de reemplazo enlazada al mismo candidato y al
-- documento vigente. No mueve current_document_id ni toca el documento actual.
create or replace function public.prepare_cv_replacement(
  p_old_document_id uuid,
  p_new_document_id uuid,
  p_uploaded_by uuid,
  p_original_file_name text,
  p_storage_path text,
  p_mime_type text,
  p_size_bytes bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_candidate_id uuid;
  v_candidate public.hr_candidates%rowtype;
  v_old public.cv_documents%rowtype;
begin
  if p_old_document_id is null
     or p_new_document_id is null
     or p_new_document_id = p_old_document_id then
    raise exception 'El reemplazo de CV no es válido.' using errcode = '22023';
  end if;

  select d.candidate_id
    into v_candidate_id
    from public.cv_documents d
   where d.id = p_old_document_id;
  if not found then
    raise exception 'El CV vigente no existe.' using errcode = 'P0002';
  end if;
  if v_candidate_id is null then
    raise exception 'El CV no pertenece a un candidato.' using errcode = 'P0001';
  end if;

  select *
    into v_candidate
    from public.hr_candidates c
   where c.id = v_candidate_id
   for update;
  if not found then
    raise exception 'El candidato no existe.' using errcode = 'P0002';
  end if;
  if v_candidate.merged_into_candidate_id is not null then
    raise exception 'La ficha está fusionada y no admite reemplazos.' using errcode = 'P0001';
  end if;

  select *
    into v_old
    from public.cv_documents d
   where d.id = p_old_document_id
   for update;
  if not found then
    raise exception 'El CV vigente no existe.' using errcode = 'P0002';
  end if;
  if v_old.candidate_id is distinct from v_candidate_id then
    raise exception 'El CV cambió de ficha durante el reemplazo.' using errcode = 'P0001';
  end if;

  if v_candidate.current_document_id is distinct from v_old.id then
    raise exception 'El CV seleccionado ya no es el documento vigente.' using errcode = 'P0001';
  end if;

  if v_old.status not in ('completed', 'error')
     or coalesce(v_old.error_code, '') in ('delete_pending', 'delete_pending_upload') then
    raise exception 'El CV vigente no se puede reemplazar en su estado actual.' using errcode = 'P0001';
  end if;

  if exists (
    select 1
      from public.cv_documents d
     where d.candidate_id = v_candidate.id
       and d.replaces_document_id is not null
       and d.status in ('pending', 'processing')
  ) then
    raise exception 'Ya hay un reemplazo en curso para este candidato.' using errcode = 'P0001';
  end if;

  insert into public.cv_documents (
    id,
    candidate_id,
    uploaded_by,
    original_file_name,
    storage_path,
    mime_type,
    size_bytes,
    status,
    replaces_document_id
  ) values (
    p_new_document_id,
    v_candidate.id,
    p_uploaded_by,
    p_original_file_name,
    p_storage_path,
    p_mime_type,
    p_size_bytes,
    'pending',
    v_old.id
  );

  return jsonb_build_object(
    'ok', true,
    'document_id', p_new_document_id,
    'candidate_id', v_candidate.id,
    'replaces_document_id', v_old.id
  );
end;
$$;

-- Confirma el reemplazo: mueve current_document_id al nuevo documento y marca
-- el anterior como tumba delete_pending en una sola transacción. Es idempotente
-- si el nuevo documento ya es el vigente, para que un reintento pueda completar
-- la limpieza del anterior sin volver a mover el puntero.
create or replace function public.promote_cv_replacement(p_document_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_candidate_id uuid;
  v_candidate public.hr_candidates%rowtype;
  v_new public.cv_documents%rowtype;
  v_old public.cv_documents%rowtype;
  v_old_id uuid;
  v_old_path text;
  v_replaces_from_new uuid;
begin
  if p_document_id is null then
    raise exception 'El documento no es válido.' using errcode = '22023';
  end if;

  select d.candidate_id, d.replaces_document_id
    into v_candidate_id, v_replaces_from_new
    from public.cv_documents d
   where d.id = p_document_id;
  if not found then
    raise exception 'El documento no existe.' using errcode = 'P0002';
  end if;
  if v_candidate_id is null then
    raise exception 'El documento no pertenece a un candidato.' using errcode = 'P0001';
  end if;

  select *
    into v_candidate
    from public.hr_candidates c
   where c.id = v_candidate_id
   for update;
  if not found then
    raise exception 'El candidato no existe.' using errcode = 'P0002';
  end if;
  if v_candidate.merged_into_candidate_id is not null then
    raise exception 'La ficha está fusionada y no admite promociones.' using errcode = 'P0001';
  end if;

  -- Bloquear ambos documentos en orden determinista (ficha -> documentos).
  perform 1
    from public.cv_documents d
   where d.id in (p_document_id, coalesce(v_replaces_from_new, p_document_id))
   order by d.id
   for update;

  select *
    into v_new
    from public.cv_documents d
   where d.id = p_document_id
   for update;
  if not found then
    raise exception 'El documento no existe.' using errcode = 'P0002';
  end if;
  if v_new.candidate_id is distinct from v_candidate_id then
    raise exception 'El documento cambió de ficha durante la promoción.' using errcode = 'P0001';
  end if;

  if v_candidate.current_document_id = p_document_id then
    v_old_id := v_new.replaces_document_id;
    if v_old_id is not null and v_old_id <> p_document_id then
      select *
        into v_old
        from public.cv_documents d
       where d.id = v_old_id
       for update;
      if found then
        if v_old.status <> 'error' or coalesce(v_old.error_code, '') <> 'delete_pending' then
          update public.cv_documents
             set status = 'error',
                 error_code = 'delete_pending',
                 processed_at = null
           where id = v_old.id;
        end if;
        v_old_path := v_old.storage_path;
      else
        v_old_id := null;
      end if;
    else
      v_old_id := null;
    end if;

    return jsonb_build_object(
      'ok', true,
      'old_document_id', v_old_id,
      'storage_path', v_old_path,
      'already_current', true
    );
  end if;

  if v_new.status <> 'processing' then
    raise exception 'El nuevo CV no está listo para activarse.' using errcode = 'P0001';
  end if;

  if v_new.replaces_document_id is null
     or v_candidate.current_document_id is distinct from v_new.replaces_document_id then
    raise exception 'El CV vigente cambió durante el reemplazo.' using errcode = 'P0001';
  end if;

  select *
    into v_old
    from public.cv_documents d
   where d.id = v_new.replaces_document_id
   for update;
  if not found or v_old.id = p_document_id then
    raise exception 'El CV anterior ya no está disponible.' using errcode = 'P0001';
  end if;

  if v_old.status not in ('completed', 'error')
     or coalesce(v_old.error_code, '') in ('delete_pending', 'delete_pending_upload') then
    raise exception 'El CV anterior cambió durante el reemplazo.' using errcode = 'P0001';
  end if;

  update public.hr_candidates
     set current_document_id = p_document_id
   where id = v_candidate.id;

  update public.cv_documents
     set status = 'error',
         error_code = 'delete_pending',
         processed_at = null
   where id = v_old.id;

  return jsonb_build_object(
    'ok', true,
    'old_document_id', v_old.id,
    'storage_path', v_old.storage_path,
    'already_current', false
  );
end;
$$;

-- RPC seguras para borrado y limpieza de fichas (solo service_role).
create or replace function public.delete_cv_documents_safe(p_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_candidates uuid[];
  v_recheck uuid[];
  v_deleted int := 0;
begin
  if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then
    return jsonb_build_object('ok', true, 'deleted', 0, 'candidate_ids', '[]'::jsonb);
  end if;

  select coalesce(array_agg(distinct x order by x), array[]::uuid[])
    into v_candidates
    from (
      select d.candidate_id as x
        from public.cv_documents d
       where d.id = any(p_ids) and d.candidate_id is not null
      union
      select c.id as x
        from public.hr_candidates c
       where c.current_document_id = any(p_ids)
    ) s;

  perform 1
    from public.hr_candidates c
   where c.id = any(v_candidates)
   order by c.id
   for update;

  perform 1
    from public.cv_documents d
   where d.id = any(p_ids)
   order by d.id
   for update;

  select coalesce(array_agg(distinct x order by x), array[]::uuid[])
    into v_recheck
    from (
      select d.candidate_id as x
        from public.cv_documents d
       where d.id = any(p_ids) and d.candidate_id is not null
      union
      select c.id as x
        from public.hr_candidates c
       where c.current_document_id = any(p_ids)
    ) s;

  if v_recheck is distinct from v_candidates then
    raise exception 'delete_stale' using errcode = '40001';
  end if;

  delete from public.cv_documents d where d.id = any(p_ids);
  get diagnostics v_deleted = row_count;

  return jsonb_build_object(
    'ok', true,
    'deleted', v_deleted,
    'candidate_ids', to_jsonb(v_candidates)
  );
exception
  when deadlock_detected or lock_not_available or query_canceled then
    raise exception 'delete_retryable_conflict' using errcode = '40001';
end;
$$;

create or replace function public.cleanup_cv_orphan_candidates(p_candidate_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_id uuid;
  v_deleted uuid[] := array[]::uuid[];
  v_skipped jsonb := '[]'::jsonb;
  v_reason text;
begin
  if p_candidate_ids is null or coalesce(array_length(p_candidate_ids, 1), 0) = 0 then
    return jsonb_build_object('ok', true, 'deleted_ids', '[]'::jsonb, 'skipped', '[]'::jsonb);
  end if;

  select coalesce(array_agg(distinct id order by id), array[]::uuid[])
    into v_ids
    from unnest(p_candidate_ids) id
   where id is not null;

  perform 1
    from public.hr_candidates c
   where c.id = any(v_ids)
   order by c.id
   for update;

  foreach v_id in array v_ids loop
    v_reason := null;
    if not exists (select 1 from public.hr_candidates c where c.id = v_id) then
      v_reason := 'missing';
    elsif exists (select 1 from public.hr_candidates c where c.id = v_id and c.merged_into_candidate_id is not null) then
      v_reason := 'merged';
    elsif exists (select 1 from public.cv_documents d where d.candidate_id = v_id) then
      v_reason := 'documents';
    elsif exists (
      select 1 from public.cv_candidate_merges m
       where m.source_candidate_id = v_id or m.target_candidate_id = v_id
    ) then
      v_reason := 'merge_trace';
    elsif exists (select 1 from public.hr_candidate_changes ch where ch.candidate_id = v_id) then
      v_reason := 'audit';
    end if;

    if v_reason is not null then
      v_skipped := v_skipped || jsonb_build_array(
        jsonb_build_object('candidate_id', v_id, 'reason', v_reason)
      );
    else
      delete from public.hr_candidates c where c.id = v_id;
      v_deleted := array_append(v_deleted, v_id);
    end if;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'deleted_ids', to_jsonb(v_deleted),
    'skipped', v_skipped
  );
exception
  when deadlock_detected or lock_not_available or query_canceled then
    return jsonb_build_object(
      'ok', false,
      'retryable', true,
      'deleted_ids', '[]'::jsonb,
      'skipped', '[]'::jsonb
    );
end;
$$;

-- Funciones auxiliares de perfil y snapshot esperado de fusión.
create or replace function public.cv_profile_effective_value(
  p_profile jsonb,
  p_key text,
  p_overrides jsonb
)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_parts text[];
begin
  if p_overrides is not null and jsonb_exists(p_overrides, p_key) then
    return p_overrides -> p_key;
  end if;
  if p_profile is null then
    return null;
  end if;
  if p_key = 'summary' then
    return p_profile -> 'summary';
  elsif p_key ~ '^candidate\.' then
    return p_profile -> 'candidate' -> split_part(p_key, '.', 2);
  elsif p_key ~ '^skills\.' then
    return p_profile -> 'skills' -> split_part(p_key, '.', 2);
  elsif p_key ~ '^additional\.' then
    return p_profile -> 'additional' -> split_part(p_key, '.', 2);
  else
    v_parts := string_to_array(p_key, '.');
    return p_profile -> v_parts[1] -> (v_parts[2]::int) -> v_parts[3];
  end if;
end;
$$;

create or replace function public.cv_validate_merge_overrides(
  p_overrides jsonb,
  p_profile jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_value jsonb;
  v_item jsonb;
  v_type text;
  v_number numeric;
  v_parts text[];
  v_idx int;
begin
  if p_overrides is null or jsonb_typeof(p_overrides) <> 'object' then
    raise exception 'merge_profile_invalid' using errcode = '22023';
  end if;
  if octet_length(p_overrides::text) > 65536 then
    raise exception 'merge_profile_invalid' using errcode = '22023';
  end if;

  for v_key, v_value in select key, value from jsonb_each(p_overrides) loop
    v_type := jsonb_typeof(v_value);
    if char_length(v_key) > 120 then
      raise exception 'merge_profile_invalid' using errcode = '22023';
    end if;

    if v_key = 'summary' then
      if v_type <> 'string' or char_length(v_value #>> '{}') > 5000 then
        raise exception 'merge_profile_invalid' using errcode = '22023';
      end if;
    elsif v_key ~ '^(candidate\.(full_name|email|phone|location)|experience\.[0-9]{1,2}\.(company|position|period)|education\.[0-9]{1,2}\.(institution|program|level|period|status)|languages\.[0-9]{1,2}\.(name|level)|certifications\.[0-9]{1,2}\.(name|institution|date)|courses\.[0-9]{1,2}\.(name|institution|date)|additional\.(availability|mobility|driver_license|salary_expectation))$' then
      if v_type <> 'null' then
        if v_type <> 'string' or char_length(v_value #>> '{}') > 500 then
          raise exception 'merge_profile_invalid' using errcode = '22023';
        end if;
      end if;
    elsif v_key = 'candidate.age' then
      if v_type <> 'null' then
        if v_type <> 'number' then
          raise exception 'merge_profile_invalid' using errcode = '22023';
        end if;
        v_number := (v_value #>> '{}')::numeric;
        if v_number < 0 or v_number > 120 or v_number <> trunc(v_number) then
          raise exception 'merge_profile_invalid' using errcode = '22023';
        end if;
      end if;
    elsif v_key ~ '^experience\.[0-9]{1,2}\.type$' then
      if v_type <> 'null' then
        if v_type <> 'string' or (v_value #>> '{}') not in ('formal', 'internship', 'social_service', 'freelance') then
          raise exception 'merge_profile_invalid' using errcode = '22023';
        end if;
      end if;
    elsif v_key ~ '^(experience\.[0-9]{1,2}\.(responsibilities|activities|tools)|skills\.(technical|professional|tools)|additional\.achievements)$' then
      if v_type <> 'array' or jsonb_array_length(v_value) > 100 then
        raise exception 'merge_profile_invalid' using errcode = '22023';
      end if;
      for v_item in select value from jsonb_array_elements(v_value) loop
        if jsonb_typeof(v_item) <> 'string'
           or char_length(v_item #>> '{}') > 500
           or btrim(v_item #>> '{}') = '' then
          raise exception 'merge_profile_invalid' using errcode = '22023';
        end if;
      end loop;
    else
      raise exception 'merge_profile_invalid' using errcode = '22023';
    end if;

    if v_key ~ '^(experience|education|languages|certifications|courses)\.[0-9]{1,2}\.' then
      v_parts := string_to_array(v_key, '.');
      v_idx := v_parts[2]::int;
      if v_parts[2] <> v_idx::text then
        raise exception 'merge_profile_invalid' using errcode = '22023';
      end if;
      if p_profile is null
         or jsonb_typeof(p_profile -> v_parts[1]) is distinct from 'array' then
        raise exception 'merge_profile_invalid' using errcode = '22023';
      end if;
      if v_idx >= jsonb_array_length(p_profile -> v_parts[1]) then
        raise exception 'merge_profile_invalid' using errcode = '22023';
      end if;
    end if;
  end loop;

  if p_overrides <> '{}'::jsonb and p_profile is null then
    raise exception 'merge_no_current_document' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function public.cv_candidate_merge_expected(
  p_source uuid,
  p_target uuid,
  p_current_document_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_source uuid;
  v_target uuid;
  v_current uuid;
  v_base_candidate uuid;
  v_base_profile jsonb;
  v_base_result jsonb;
  v_base_processed timestamptz;
  v_base_status text;
  v_docs jsonb;
  v_replacements jsonb;
  v_reservations jsonb;
begin
  select c.id into v_source from public.hr_candidates c where c.id = p_source;
  select c.id into v_target from public.hr_candidates c where c.id = p_target;

  v_current := p_current_document_id;
  if v_current is null then
    select coalesce(
      (select c.current_document_id from public.hr_candidates c where c.id = p_target),
      (select c.current_document_id from public.hr_candidates c where c.id = p_source)
    ) into v_current;
  end if;

  if v_current is not null then
    select d.candidate_id, d.analysis_profile, d.analysis_result, d.processed_at, d.analysis_status
      into v_base_candidate, v_base_profile, v_base_result, v_base_processed, v_base_status
      from public.cv_documents d
     where d.id = v_current;
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'document_id', d.id,
      'candidate_id', d.candidate_id,
      'status', d.status,
      'attempts', d.attempts,
      'attempt_id', d.attempt_id,
      'error_code', d.error_code,
      'replaces_document_id', d.replaces_document_id,
      'file_sha256', d.file_sha256,
      'analysis_status', d.analysis_status,
      'analysis_profile_sha256', case when d.analysis_profile is null then null else public.cv_merge_sha256(d.analysis_profile) end,
      'analysis_result_sha256', case when d.analysis_result is null then null else public.cv_merge_sha256(d.analysis_result) end,
      'processed_at', case when d.processed_at is null then null else to_char(d.processed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') end,
      'updated_at', to_char(d.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    ) order by d.id
  ), '[]'::jsonb)
  into v_docs
  from public.cv_documents d
  where d.candidate_id in (p_source, p_target);

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'document_id', d.id,
      'candidate_id', d.candidate_id,
      'status', d.status,
      'replaces_document_id', d.replaces_document_id,
      'updated_at', to_char(d.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    ) order by d.id
  ), '[]'::jsonb)
  into v_replacements
  from public.cv_documents d
  where d.candidate_id in (p_source, p_target)
    and d.replaces_document_id is not null
    and d.status in ('pending', 'processing');

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'file_sha256', r.file_sha256,
      'document_id', r.document_id,
      'attempt_id', r.attempt_id,
      'state', r.state,
      'expires_at', case when r.expires_at is null then null else to_char(r.expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') end,
      'updated_at', to_char(r.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    ) order by r.file_sha256, r.document_id, r.attempt_id
  ), '[]'::jsonb)
  into v_reservations
  from public.cv_hash_reservations r
  where r.document_id in (
    select d.id from public.cv_documents d where d.candidate_id in (p_source, p_target)
  );

  return jsonb_build_object(
    'version', 1,
    'source', (
      select jsonb_build_object(
        'candidate_id', c.id,
        'updated_at', to_char(c.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'merged_into_candidate_id', c.merged_into_candidate_id,
        'merged_at', case when c.merged_at is null then null else to_char(c.merged_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') end,
        'current_document_id', c.current_document_id,
        'profile_overrides_sha256', public.cv_merge_sha256(coalesce(c.profile_overrides, '{}'::jsonb))
      ) from public.hr_candidates c where c.id = p_source
    ),
    'target', (
      select jsonb_build_object(
        'candidate_id', c.id,
        'updated_at', to_char(c.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'merged_into_candidate_id', c.merged_into_candidate_id,
        'merged_at', case when c.merged_at is null then null else to_char(c.merged_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') end,
        'current_document_id', c.current_document_id,
        'profile_overrides_sha256', public.cv_merge_sha256(coalesce(c.profile_overrides, '{}'::jsonb))
      ) from public.hr_candidates c where c.id = p_target
    ),
    'base', jsonb_build_object(
      'candidate_id', v_base_candidate,
      'document_id', v_current,
      'analysis_profile_sha256', case when v_base_profile is null then null else public.cv_merge_sha256(v_base_profile) end,
      'analysis_result_sha256', case when v_base_result is null then null else public.cv_merge_sha256(v_base_result) end,
      'processed_at', case when v_base_processed is null then null else to_char(v_base_processed at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') end,
      'analysis_status', v_base_status
    ),
    'documents', v_docs,
    'active_replacements', v_replacements,
    'reservations', v_reservations
  );
end;
$$;

-- Vista previa de fusión: solo lectura, admin RH.
create or replace function public.preview_cv_candidate_merge(
  p_source_candidate_id uuid,
  p_target_candidate_id uuid,
  p_current_document_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source public.hr_candidates%rowtype;
  v_target public.hr_candidates%rowtype;
  v_base_candidate uuid;
  v_base_overrides jsonb;
  v_other_overrides jsonb;
  v_current uuid;
  v_key text;
  v_target_value jsonb;
  v_source_value jsonb;
  v_target_present boolean;
  v_source_present boolean;
  v_conflicts jsonb := '[]'::jsonb;
  v_blockers jsonb := '[]'::jsonb;
  v_invalid_chain boolean := false;
  v_options jsonb;
  v_expected jsonb;
  v_docs jsonb;
begin
  if auth.uid() is null or not public.is_cv_hr_admin() then
    raise exception 'Solo un administrador de RH puede previsualizar una fusión.'
      using errcode = '42501';
  end if;

  if p_source_candidate_id is null or p_target_candidate_id is null then
    raise exception 'Fichas inválidas.' using errcode = '22023';
  end if;
  if p_source_candidate_id = p_target_candidate_id then
    raise exception 'No se puede fusionar una ficha consigo misma.' using errcode = 'P0001';
  end if;

  select * into v_source from public.hr_candidates c where c.id = p_source_candidate_id;
  if not found then raise exception 'Ficha origen no encontrada.' using errcode = 'P0002'; end if;
  select * into v_target from public.hr_candidates c where c.id = p_target_candidate_id;
  if not found then raise exception 'Ficha destino no encontrada.' using errcode = 'P0002'; end if;
  if v_source.merged_into_candidate_id is not null or v_target.merged_into_candidate_id is not null then
    raise exception 'Una ficha fusionada no puede participar en otra fusión.' using errcode = 'P0001';
  end if;

  v_current := p_current_document_id;
  if v_current is null then
    v_current := coalesce(v_target.current_document_id, v_source.current_document_id);
  end if;
  if v_current is not null
     and v_current is distinct from v_source.current_document_id
     and v_current is distinct from v_target.current_document_id then
    raise exception 'El documento vigente elegido no pertenece a las fichas.' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.cv_documents d
     where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       and d.replaces_document_id is not null
       and d.status in ('pending', 'processing')
  ) then
    v_blockers := v_blockers || jsonb_build_array(jsonb_build_object('code', 'active_replacement'));
  end if;
  if exists (
    select 1 from public.cv_documents d
     where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       and (d.status in ('pending', 'processing')
            or d.error_code in ('delete_pending', 'delete_pending_upload'))
  ) then
    v_blockers := v_blockers || jsonb_build_array(jsonb_build_object('code', 'document_in_progress'));
  end if;
  if exists (
    select 1
      from public.cv_hash_reservations r
      join public.cv_documents d on d.id = r.document_id
     where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       and r.state = 'processing'
  ) then
    v_blockers := v_blockers || jsonb_build_array(jsonb_build_object('code', 'hash_reservation_processing'));
  end if;
  if v_current is null
     and (coalesce(v_source.profile_overrides, '{}'::jsonb) <> '{}'::jsonb
          or coalesce(v_target.profile_overrides, '{}'::jsonb) <> '{}'::jsonb) then
    v_blockers := v_blockers || jsonb_build_array(jsonb_build_object('code', 'merge_no_current_document'));
  end if;

  -- Mismas inconsistencias estructurales que valida merge_cv_candidates().
  if exists (
    select 1
      from public.cv_documents d
     where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       and d.replaces_document_id is not null
       and not exists (
         select 1 from public.cv_documents r
          where r.id = d.replaces_document_id
            and r.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       )
  ) then
    v_invalid_chain := true;
  else
    with recursive walk(start_id, current_id, path, is_cycle) as (
      select d.id, d.replaces_document_id, array[d.id], false
        from public.cv_documents d
       where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
      union all
      select w.start_id, r.replaces_document_id, w.path || r.id, r.id = any(w.path)
        from walk w
        join public.cv_documents r on r.id = w.current_id
       where not w.is_cycle and w.current_id is not null
    )
    select exists (select 1 from walk where is_cycle) into v_invalid_chain;
  end if;
  if v_invalid_chain then
    v_blockers := v_blockers || jsonb_build_array(jsonb_build_object('code', 'invalid_replacement_chain'));
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'document_id', x.id,
    'candidate_id', x.candidate_id,
    'status', x.status,
    'error_code', x.error_code,
    'replaces_document_id', x.replaces_document_id,
    'is_current', x.id in (v_source.current_document_id, v_target.current_document_id)
  ) order by x.id), '[]'::jsonb)
  into v_docs
  from public.cv_documents x
  where x.candidate_id in (p_source_candidate_id, p_target_candidate_id);

  select coalesce(jsonb_agg(jsonb_build_object(
    'document_id', x.id,
    'candidate_id', x.candidate_id
  ) order by x.id), '[]'::jsonb)
  into v_options
  from public.cv_documents x
  where x.id in (v_source.current_document_id, v_target.current_document_id);

  if v_current is null then
    v_base_candidate := null;
    v_base_overrides := '{}'::jsonb;
    v_other_overrides := '{}'::jsonb;
  else
    select d.candidate_id into v_base_candidate from public.cv_documents d where d.id = v_current;
    if v_base_candidate = p_source_candidate_id then
      v_base_overrides := coalesce(v_source.profile_overrides, '{}'::jsonb);
      v_other_overrides := coalesce(v_target.profile_overrides, '{}'::jsonb);
    else
      v_base_overrides := coalesce(v_target.profile_overrides, '{}'::jsonb);
      v_other_overrides := coalesce(v_source.profile_overrides, '{}'::jsonb);
    end if;

    for v_key in
      select distinct k
        from (
          select jsonb_object_keys(v_base_overrides) as k
          union
          select jsonb_object_keys(v_other_overrides) as k
        ) keys
       order by k
    loop
      v_target_present := jsonb_exists(coalesce(v_target.profile_overrides, '{}'::jsonb), v_key);
      v_source_present := jsonb_exists(coalesce(v_source.profile_overrides, '{}'::jsonb), v_key);
      v_target_value := case when v_target_present then v_target.profile_overrides -> v_key else null end;
      v_source_value := case when v_source_present then v_source.profile_overrides -> v_key else null end;
      if v_target_present and v_source_present and v_target_value = v_source_value then
        continue;
      end if;
      if v_base_candidate = p_source_candidate_id then
        if not v_target_present then
          continue;
        end if;
      else
        if not v_source_present then
          continue;
        end if;
      end if;
      v_conflicts := v_conflicts || jsonb_build_array(jsonb_build_object(
        'field_path', v_key,
        'target_present', v_target_present,
        'target_value', v_target_value,
        'source_present', v_source_present,
        'source_value', v_source_value
      ));
    end loop;
  end if;

  v_expected := public.cv_candidate_merge_expected(p_source_candidate_id, p_target_candidate_id, v_current);

  return jsonb_build_object(
    'ok', true,
    'source', jsonb_build_object(
      'candidate_id', v_source.id,
      'current_document_id', v_source.current_document_id,
      'profile_overrides', v_source.profile_overrides,
      'updated_at', v_source.updated_at
    ),
    'target', jsonb_build_object(
      'candidate_id', v_target.id,
      'current_document_id', v_target.current_document_id,
      'profile_overrides', v_target.profile_overrides,
      'updated_at', v_target.updated_at
    ),
    'documents', v_docs,
    'current_document_options', v_options,
    'base_candidate_id', v_base_candidate,
    'blockers', v_blockers,
    'conflicts', v_conflicts,
    'expected', v_expected
  );
end;
$$;

-- Fusión atómica y transaccional: bloquea fichas -> documentos -> reservas,
-- valida p_expected y deja ficha origen terminal + evento append-only.
create or replace function public.merge_cv_candidates(
  p_source_candidate_id uuid,
  p_target_candidate_id uuid,
  p_current_document_id uuid,
  p_override_decisions jsonb,
  p_expected jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source public.hr_candidates%rowtype;
  v_target public.hr_candidates%rowtype;
  v_source_current uuid;
  v_target_current uuid;
  v_current uuid;
  v_base_candidate uuid;
  v_base_profile jsonb;
  v_old_target_profile jsonb;
  v_base_overrides jsonb;
  v_other_overrides jsonb;
  v_final_overrides jsonb;
  v_expected jsonb;
  v_merged_at timestamptz := now();
  v_docs_json jsonb;
  v_merge_id uuid;
  v_key text;
  v_decision jsonb;
  v_choice text;
  v_target_overrides jsonb;
  v_source_overrides jsonb;
  v_target_present boolean;
  v_source_present boolean;
  v_required boolean;
  v_value jsonb;
  v_old_present boolean;
  v_new_present boolean;
  v_old_effective jsonb;
  v_new_effective jsonb;
  v_changed int := 0;
  v_cycle boolean;
  v_count int;
  v_doc record;
  v_decisions_valid boolean;
begin
  if auth.uid() is null or not public.is_cv_hr_admin() then
    raise exception 'Solo un administrador de RH puede fusionar fichas.'
      using errcode = '42501';
  end if;

  if p_source_candidate_id is null or p_target_candidate_id is null then
    raise exception 'Fichas inválidas.' using errcode = '22023';
  end if;
  if p_source_candidate_id = p_target_candidate_id then
    raise exception 'No se puede fusionar una ficha consigo misma.' using errcode = 'P0001';
  end if;
  if p_override_decisions is null or jsonb_typeof(p_override_decisions) <> 'object' then
    raise exception 'merge_override_decision_invalid' using errcode = '22023';
  end if;
  if p_expected is null or jsonb_typeof(p_expected) <> 'object' then
    raise exception 'merge_expected_invalid' using errcode = '22023';
  end if;

  set local lock_timeout = '5s';

  perform 1
    from public.hr_candidates c
   where c.id in (p_source_candidate_id, p_target_candidate_id)
   order by c.id
   for update;

  select * into v_source from public.hr_candidates c where c.id = p_source_candidate_id;
  if not found then raise exception 'Ficha origen no encontrada.' using errcode = 'P0002'; end if;
  select * into v_target from public.hr_candidates c where c.id = p_target_candidate_id;
  if not found then raise exception 'Ficha destino no encontrada.' using errcode = 'P0002'; end if;

  if v_source.merged_into_candidate_id is not null
     or v_target.merged_into_candidate_id is not null
     or exists (
       select 1 from public.cv_candidate_merges m
        where m.source_candidate_id in (p_source_candidate_id, p_target_candidate_id)
     ) then
    raise exception 'Una ficha fusionada o ya utilizada como origen no puede volver a fusionarse.'
      using errcode = 'P0001';
  end if;

  perform 1
    from public.cv_documents d
   where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
   order by d.id
   for update;

  perform 1
    from public.cv_hash_reservations r
   where r.document_id in (
     select d.id from public.cv_documents d
      where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
   )
   order by r.file_sha256
   for update;

  v_expected := public.cv_candidate_merge_expected(
    p_source_candidate_id, p_target_candidate_id, p_current_document_id
  );
  if v_expected is distinct from p_expected then
    raise exception 'merge_preview_stale' using errcode = '40001';
  end if;

  if exists (
    select 1 from public.cv_documents d
     where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       and d.replaces_document_id is not null
       and d.status in ('pending', 'processing')
  ) then
    raise exception 'La fusión está bloqueada: hay un reemplazo activo.'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.cv_documents d
     where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       and (d.status in ('pending', 'processing')
            or d.error_code in ('delete_pending', 'delete_pending_upload'))
  ) then
    raise exception 'La fusión está bloqueada: hay documentos en proceso o en eliminación.'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1
      from public.cv_hash_reservations r
      join public.cv_documents d on d.id = r.document_id
     where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       and r.state = 'processing'
  ) then
    raise exception 'La fusión está bloqueada: hay reservas SHA-256 en processing.'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1
      from public.cv_documents d
     where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       and d.replaces_document_id is not null
       and not exists (
         select 1 from public.cv_documents r
          where r.id = d.replaces_document_id
            and r.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       )
  ) then
    raise exception 'merge_invalid_replacement_chain' using errcode = 'P0001';
  end if;

  with recursive walk(start_id, current_id, path, cycle) as (
    select d.id, d.replaces_document_id, array[d.id], false
      from public.cv_documents d
     where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
    union all
    select w.start_id, r.replaces_document_id, w.path || r.id, r.id = any(w.path)
      from walk w
      join public.cv_documents r on r.id = w.current_id
     where not w.cycle and w.current_id is not null
  )
  select exists (select 1 from walk where cycle) into v_cycle;
  if v_cycle then
    raise exception 'merge_invalid_replacement_chain' using errcode = 'P0001';
  end if;

  v_current := p_current_document_id;
  if v_current is null then
    if v_source.current_document_id is not null or v_target.current_document_id is not null then
      raise exception 'Debe elegir un documento vigente entre los candidatos.'
        using errcode = 'P0001';
    end if;
    if coalesce(v_source.profile_overrides, '{}'::jsonb) <> '{}'::jsonb
       or coalesce(v_target.profile_overrides, '{}'::jsonb) <> '{}'::jsonb then
      raise exception 'merge_no_current_document' using errcode = 'P0001';
    end if;
    v_base_candidate := null;
    v_base_profile := null;
  else
    if v_current is distinct from v_source.current_document_id
       and v_current is distinct from v_target.current_document_id then
      raise exception 'El documento vigente elegido no pertenece a las fichas.'
        using errcode = 'P0001';
    end if;
    select d.candidate_id, d.analysis_profile
      into v_base_candidate, v_base_profile
      from public.cv_documents d
     where d.id = v_current;
    if not found then
      raise exception 'El documento vigente elegido no existe.' using errcode = 'P0002';
    end if;
  end if;

  v_source_overrides := coalesce(v_source.profile_overrides, '{}'::jsonb);
  v_target_overrides := coalesce(v_target.profile_overrides, '{}'::jsonb);

  if v_base_candidate is null then
    if p_override_decisions <> '{}'::jsonb then
      raise exception 'merge_override_decision_unexpected' using errcode = '22023';
    end if;
    v_final_overrides := '{}'::jsonb;
  else
    if v_base_candidate = p_source_candidate_id then
      v_base_overrides := v_source_overrides;
      v_other_overrides := v_target_overrides;
    else
      v_base_overrides := v_target_overrides;
      v_other_overrides := v_source_overrides;
    end if;

    v_final_overrides := v_base_overrides;
    for v_key, v_decision in select key, value from jsonb_each(p_override_decisions) loop
      if not (v_base_overrides ? v_key or v_other_overrides ? v_key) then
        raise exception 'merge_override_decision_unexpected' using errcode = '22023';
      end if;
      if jsonb_typeof(v_decision) = 'string' then
        v_choice := v_decision #>> '{}';
        if v_choice = 'target' then
          v_target_present := jsonb_exists(v_target_overrides, v_key);
          if not v_target_present then
            raise exception 'merge_override_decision_invalid' using errcode = '22023';
          end if;
          v_final_overrides := jsonb_set(v_final_overrides, array[v_key], v_target_overrides -> v_key, true);
        elsif v_choice = 'source' then
          v_source_present := jsonb_exists(v_source_overrides, v_key);
          if not v_source_present then
            raise exception 'merge_override_decision_invalid' using errcode = '22023';
          end if;
          v_final_overrides := jsonb_set(v_final_overrides, array[v_key], v_source_overrides -> v_key, true);
        elsif v_choice = 'remove' then
          v_final_overrides := v_final_overrides - v_key;
        else
          raise exception 'merge_override_decision_invalid' using errcode = '22023';
        end if;
      elsif jsonb_typeof(v_decision) = 'object' then
        if (select count(*) from jsonb_object_keys(v_decision) as k) = 1
           and v_decision ? 'value' then
          v_final_overrides := jsonb_set(v_final_overrides, array[v_key], v_decision -> 'value', true);
        else
          raise exception 'merge_override_decision_invalid' using errcode = '22023';
        end if;
      else
        raise exception 'merge_override_decision_invalid' using errcode = '22023';
      end if;
    end loop;

    for v_key in
      select distinct k
        from (
          select jsonb_object_keys(v_base_overrides) as k
          union
          select jsonb_object_keys(v_other_overrides) as k
        ) keys
       order by k
    loop
      v_target_present := jsonb_exists(v_target_overrides, v_key);
      v_source_present := jsonb_exists(v_source_overrides, v_key);
      v_required := false;
      if v_other_overrides ? v_key then
        if not v_base_overrides ? v_key
           or v_base_overrides -> v_key is distinct from v_other_overrides -> v_key then
          v_required := true;
        end if;
      end if;
      if v_required and not p_override_decisions ? v_key then
        raise exception 'merge_override_decision_missing: %', v_key
          using errcode = 'P0001';
      end if;
    end loop;

    perform public.cv_validate_merge_overrides(v_final_overrides, v_base_profile);
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'document_id', d.id,
      'previous_candidate_id', p_source_candidate_id,
      'status', d.status,
      'was_current', d.id is not distinct from v_source.current_document_id,
      'replaces_document_id', d.replaces_document_id,
      'is_current_after', d.id = v_current
    ) order by d.id
  ), '[]'::jsonb)
  into v_docs_json
  from public.cv_documents d
  where d.candidate_id = p_source_candidate_id;

  if v_target.current_document_id is not null then
    select d.analysis_profile into v_old_target_profile
      from public.cv_documents d where d.id = v_target.current_document_id;
  end if;

  update public.hr_candidates
     set current_document_id = null
   where id = p_source_candidate_id;

  update public.cv_documents
     set candidate_id = p_target_candidate_id
   where candidate_id = p_source_candidate_id;

  update public.hr_candidates
     set current_document_id = v_current,
         profile_overrides = v_final_overrides
   where id = p_target_candidate_id;

  update public.hr_candidates
     set merged_into_candidate_id = p_target_candidate_id,
         merged_at = v_merged_at
   where id = p_source_candidate_id;

  insert into public.cv_candidate_merges (
    source_candidate_id,
    target_candidate_id,
    merged_by,
    merged_at,
    source_current_document_id,
    target_current_document_id,
    resulting_current_document_id,
    expected_snapshot,
    documents,
    decisions,
    source_profile_overrides,
    target_profile_overrides,
    resulting_profile_overrides
  ) values (
    p_source_candidate_id,
    p_target_candidate_id,
    auth.uid(),
    v_merged_at,
    v_source.current_document_id,
    v_target.current_document_id,
    v_current,
    v_expected,
    v_docs_json,
    jsonb_build_object(
      'current_document_id', v_current,
      'base_candidate_id', v_base_candidate,
      'override_decisions', p_override_decisions
    ),
    v_source_overrides,
    v_target_overrides,
    v_final_overrides
  )
  returning id into v_merge_id;

  for v_key in
    select distinct k
      from (
        select jsonb_object_keys(v_target_overrides) as k
        union
        select jsonb_object_keys(v_final_overrides) as k
      ) keys
     order by k
  loop
    v_old_present := jsonb_exists(v_target_overrides, v_key);
    v_new_present := jsonb_exists(v_final_overrides, v_key);
    if v_old_present = v_new_present
       and (not v_old_present or v_target_overrides -> v_key = v_final_overrides -> v_key) then
      continue;
    end if;
    v_old_effective := public.cv_profile_effective_value(v_old_target_profile, v_key, v_target_overrides);
    v_new_effective := public.cv_profile_effective_value(v_base_profile, v_key, v_final_overrides);
    insert into public.hr_candidate_changes (
      candidate_id,
      changed_by,
      field_path,
      old_value,
      new_value,
      merge_id
    ) values (
      p_target_candidate_id,
      auth.uid(),
      v_key,
      v_old_effective,
      v_new_effective,
      v_merge_id
    );
    v_changed := v_changed + 1;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'merge_id', v_merge_id,
    'source_candidate_id', p_source_candidate_id,
    'target_candidate_id', p_target_candidate_id,
    'resulting_current_document_id', v_current,
    'changed_fields', v_changed,
    'documents', v_docs_json,
    'profile_overrides', v_final_overrides
  );
exception
  when deadlock_detected or lock_not_available or query_canceled then
    raise exception 'merge_retryable_conflict' using errcode = '40001';
end;
$$;

-- Una ficha por cada documento historico sin candidate_id. No se agrupan
-- documentos por nombre, correo ni similitud en esta fase.
do $$
declare
  doc record;
  new_candidate_id uuid;
begin
  for doc in
    select id, uploaded_by, created_at
    from public.cv_documents
    where candidate_id is null
    order by created_at
  loop
    new_candidate_id := gen_random_uuid();
    insert into public.hr_candidates (id, created_by, created_at, updated_at)
    values (
      new_candidate_id,
      doc.uploaded_by,
      coalesce(doc.created_at, now()),
      now()
    );
    update public.cv_documents
      set candidate_id = new_candidate_id
      where id = doc.id;
    update public.hr_candidates
      set current_document_id = doc.id
      where id = new_candidate_id;
  end loop;
end $$;

-- Backfill de candidatos existentes que ya tenían candidate_id pero aún no
-- tenían documento vigente (referencia canónica; las migraciones lo aplican).
update public.hr_candidates c
   set current_document_id = latest.id
  from (
    select distinct on (d.candidate_id) d.candidate_id, d.id
      from public.cv_documents d
     where d.candidate_id is not null
     order by d.candidate_id, d.created_at desc, d.id desc
  ) latest
 where latest.candidate_id = c.id
   and c.current_document_id is null;

-- Bucket privado. La ruta la genera el servidor: <document_id>/<uuid>.<ext>.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'hr-cvs',
  'hr-cvs',
  false,
  10485760,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do update
  set name = excluded.name,
      public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

alter table public.hr_candidates enable row level security;
alter table public.hr_cv_filters enable row level security;
alter table public.hr_candidate_changes enable row level security;
alter table public.cv_documents enable row level security;
alter table public.cv_hash_reservations enable row level security;
alter table public.cv_candidate_merges enable row level security;

drop policy if exists "hr_candidates_select_hr" on public.hr_candidates;
create policy "hr_candidates_select_hr"
  on public.hr_candidates
  for select
  to authenticated
  using (public.is_cv_hr_viewer());

-- Filtros compartidos administrables por los perfiles activos de RH.
drop policy if exists "hr_cv_filters_select_hr" on public.hr_cv_filters;
create policy "hr_cv_filters_select_hr" on public.hr_cv_filters for select to authenticated
  using (public.is_cv_hr_viewer());
drop policy if exists "hr_cv_filters_insert_hr" on public.hr_cv_filters;
create policy "hr_cv_filters_insert_hr" on public.hr_cv_filters for insert to authenticated
  with check ((select public.is_cv_hr_viewer()) and (created_by is null or created_by = (select auth.uid())));
drop policy if exists "hr_cv_filters_update_hr" on public.hr_cv_filters;
create policy "hr_cv_filters_update_hr" on public.hr_cv_filters for update to authenticated
  using (public.is_cv_hr_viewer()) with check (public.is_cv_hr_viewer());
drop policy if exists "hr_cv_filters_delete_hr" on public.hr_cv_filters;
create policy "hr_cv_filters_delete_hr" on public.hr_cv_filters for delete to authenticated
  using (public.is_cv_hr_viewer());

drop policy if exists "hr_candidates_classify_hr" on public.hr_candidates;
create policy "hr_candidates_classify_hr" on public.hr_candidates for update to authenticated
  using (public.is_cv_hr_viewer()) with check (public.is_cv_hr_viewer());

-- profile_overrides continúa escribiéndose exclusivamente mediante la RPC auditada.
drop policy if exists "hr_candidate_changes_select_hr" on public.hr_candidate_changes;
create policy "hr_candidate_changes_select_hr"
  on public.hr_candidate_changes
  for select
  to authenticated
  using (public.is_cv_hr_viewer());

-- No hay policies de INSERT/UPDATE/DELETE para authenticated en la auditoria.
-- Tampoco hay INSERT/DELETE de candidatos desde el navegador.

drop policy if exists "cv_candidate_merges_select_hr" on public.cv_candidate_merges;
create policy "cv_candidate_merges_select_hr"
  on public.cv_candidate_merges
  for select
  to authenticated
  using (public.is_cv_hr_viewer());

-- Los eventos de fusión son append-only y solo se escriben mediante RPC
-- SECURITY DEFINER; no hay policies de escritura directa.

drop policy if exists "cv_documents_select_hr" on public.cv_documents;
create policy "cv_documents_select_hr"
  on public.cv_documents
  for select
  to authenticated
  using (public.is_cv_hr_viewer());

-- Lectura para poder firmar URLs temporales del documento original.
-- Las URLs firmadas deben caducar en pocos minutos (60 segundos es suficiente),
-- generarse solo dentro de la vista de RH y nunca registrarse en logs,
-- guardarse en el historial del navegador ni compartirse con personas ajenas
-- a RH. La policy no concede escritura: la subida usa una URL firmada emitida
-- por la Edge Function y el borrado lo ejecuta service_role.
drop policy if exists "hr_cvs_storage_read" on storage.objects;
create policy "hr_cvs_storage_read"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'hr-cvs'
    and public.is_cv_hr_viewer()
  );

revoke all on public.hr_candidates from public;
revoke all on public.hr_candidates from anon;
revoke all on public.hr_candidates from authenticated;
grant select on public.hr_candidates to authenticated;
grant update (filter_id) on public.hr_candidates to authenticated;
revoke all on public.hr_cv_filters from public, anon, authenticated;
grant select, insert, update (name), delete on public.hr_cv_filters to authenticated;
grant select, insert, update, delete on public.hr_cv_filters to service_role;

revoke all on public.hr_candidate_changes from public;
revoke all on public.hr_candidate_changes from anon;
revoke all on public.hr_candidate_changes from authenticated;
grant select on public.hr_candidate_changes to authenticated;

revoke all on public.cv_candidate_merges from public;
revoke all on public.cv_candidate_merges from anon;
revoke all on public.cv_candidate_merges from authenticated;
revoke all on public.cv_candidate_merges from service_role;
grant select on public.cv_candidate_merges to authenticated;

revoke all on function public.cv_profile_effective_value(jsonb, text, jsonb) from public;
revoke all on function public.cv_profile_effective_value(jsonb, text, jsonb) from anon;
revoke all on function public.cv_profile_effective_value(jsonb, text, jsonb) from authenticated;
revoke all on function public.cv_profile_effective_value(jsonb, text, jsonb) from service_role;

revoke all on function public.cv_validate_merge_overrides(jsonb, jsonb) from public;
revoke all on function public.cv_validate_merge_overrides(jsonb, jsonb) from anon;
revoke all on function public.cv_validate_merge_overrides(jsonb, jsonb) from authenticated;
revoke all on function public.cv_validate_merge_overrides(jsonb, jsonb) from service_role;

revoke all on function public.cv_candidate_merge_expected(uuid, uuid, uuid) from public;
revoke all on function public.cv_candidate_merge_expected(uuid, uuid, uuid) from anon;
revoke all on function public.cv_candidate_merge_expected(uuid, uuid, uuid) from authenticated;
revoke all on function public.cv_candidate_merge_expected(uuid, uuid, uuid) from service_role;

revoke all on function public.preview_cv_candidate_merge(uuid, uuid, uuid) from public;
revoke all on function public.preview_cv_candidate_merge(uuid, uuid, uuid) from anon;
revoke all on function public.preview_cv_candidate_merge(uuid, uuid, uuid) from service_role;
grant execute on function public.preview_cv_candidate_merge(uuid, uuid, uuid) to authenticated;

revoke all on function public.merge_cv_candidates(uuid, uuid, uuid, jsonb, jsonb) from public;
revoke all on function public.merge_cv_candidates(uuid, uuid, uuid, jsonb, jsonb) from anon;
revoke all on function public.merge_cv_candidates(uuid, uuid, uuid, jsonb, jsonb) from service_role;
grant execute on function public.merge_cv_candidates(uuid, uuid, uuid, jsonb, jsonb) to authenticated;

revoke all on function public.delete_cv_documents_safe(uuid[]) from public;
revoke all on function public.delete_cv_documents_safe(uuid[]) from anon;
revoke all on function public.delete_cv_documents_safe(uuid[]) from authenticated;
grant execute on function public.delete_cv_documents_safe(uuid[]) to service_role;

revoke all on function public.cleanup_cv_orphan_candidates(uuid[]) from public;
revoke all on function public.cleanup_cv_orphan_candidates(uuid[]) from anon;
revoke all on function public.cleanup_cv_orphan_candidates(uuid[]) from authenticated;
grant execute on function public.cleanup_cv_orphan_candidates(uuid[]) to service_role;

revoke all on function public.update_cv_candidate_profile(uuid, jsonb) from public;
revoke all on function public.update_cv_candidate_profile(uuid, jsonb) from anon;
revoke all on function public.update_cv_candidate_profile(uuid, jsonb) from service_role;
grant execute on function public.update_cv_candidate_profile(uuid, jsonb) to authenticated;

revoke all on function public.prevent_cv_replacement_target_change() from public;
revoke all on function public.prevent_cv_replacement_target_change() from anon;
revoke all on function public.prevent_cv_replacement_target_change() from authenticated;
grant execute on function public.prevent_cv_replacement_target_change() to service_role;

revoke all on function public.prepare_cv_replacement(uuid, uuid, uuid, text, text, text, bigint) from public;
revoke all on function public.prepare_cv_replacement(uuid, uuid, uuid, text, text, text, bigint) from anon;
revoke all on function public.prepare_cv_replacement(uuid, uuid, uuid, text, text, text, bigint) from authenticated;
grant execute on function public.prepare_cv_replacement(uuid, uuid, uuid, text, text, text, bigint) to service_role;

revoke all on function public.promote_cv_replacement(uuid) from public;
revoke all on function public.promote_cv_replacement(uuid) from anon;
revoke all on function public.promote_cv_replacement(uuid) from authenticated;
grant execute on function public.promote_cv_replacement(uuid) to service_role;

revoke all on public.cv_hash_reservations from public;
revoke all on public.cv_hash_reservations from anon;
revoke all on public.cv_hash_reservations from authenticated;
revoke all on public.cv_hash_reservations from service_role;

revoke all on function public.sync_cv_document_hash_reservation() from public;
revoke all on function public.sync_cv_document_hash_reservation() from anon;
revoke all on function public.sync_cv_document_hash_reservation() from authenticated;
grant execute on function public.sync_cv_document_hash_reservation() to service_role;

revoke all on function public.acquire_cv_hash_reservation(uuid, uuid, text) from public;
revoke all on function public.acquire_cv_hash_reservation(uuid, uuid, text) from anon;
revoke all on function public.acquire_cv_hash_reservation(uuid, uuid, text) from authenticated;
grant execute on function public.acquire_cv_hash_reservation(uuid, uuid, text) to service_role;

revoke all on function public.authorize_cv_ai_processing(uuid, uuid, text) from public;
revoke all on function public.authorize_cv_ai_processing(uuid, uuid, text) from anon;
revoke all on function public.authorize_cv_ai_processing(uuid, uuid, text) from authenticated;
grant execute on function public.authorize_cv_ai_processing(uuid, uuid, text) to service_role;

grant select, insert, update, delete on public.hr_candidates to service_role;
grant select, insert, update, delete on public.hr_candidate_changes to service_role;

revoke all on public.cv_documents from public;
revoke all on public.cv_documents from anon;
revoke all on public.cv_documents from authenticated;
grant select on public.cv_documents to authenticated;
grant select, insert, update, delete on public.cv_documents to service_role;

comment on table public.hr_cv_filters is
  'Filtros compartidos de candidatos de RH. Eliminar un filtro devuelve sus candidatos a Sin clasificar.';
comment on column public.hr_candidates.filter_id is
  'Única clasificación del candidato. NULL significa Sin clasificar.';
comment on table public.hr_candidates is
  'Ficha de candidato. profile_overrides contiene exclusivamente correcciones manuales de RH.';
comment on column public.hr_candidates.current_document_id is
  'Documento vigente del candidato. Solo lo actualizan cv-create y promote_cv_replacement() mediante service_role.';
comment on column public.cv_documents.candidate_id is
  'Ficha de candidato asociada. El reemplazo conserva la misma ficha y mueve current_document_id.';
comment on column public.cv_documents.replaces_document_id is
  'Documento anterior al que reemplaza esta fila. NULL en cargas iniciales y tras limpiar el anterior.';
comment on column public.cv_documents.file_sha256 is
  'SHA-256 hexadecimal calculado en el servidor sobre los bytes reales del CV.';
comment on column public.cv_documents.analysis_profile is
  'Perfil normalizado cv-profile-v2 construido desde los hechos validados de cv-analysis-v1.';
comment on table public.hr_candidate_changes is
  'Auditoria inmutable de correcciones manuales. Sin escrituras directas desde el navegador.';
comment on function public.update_cv_candidate_profile(uuid, jsonb) is
  'Actualiza solo profile_overrides de un candidato y registra en hr_candidate_changes los valores efectivos anteriores y nuevos del perfil. No modifica analysis_profile.';
comment on function public.prepare_cv_replacement(uuid, uuid, uuid, text, text, text, bigint) is
  'Registra un reemplazo pending en el mismo candidato sin mover el documento vigente ni crear otro candidato.';
comment on function public.promote_cv_replacement(uuid) is
  'Activa de forma atómica el nuevo documento como vigente y deja el anterior en tumba delete_pending para su limpieza.';
comment on function public.prevent_cv_replacement_target_change() is
  'Impide modificar o eliminar el documento vigente mientras existe un reemplazo pendiente o en proceso.';
comment on table public.cv_hash_reservations is
  'Reserva atómica por SHA-256 para evitar que dos documentos inicien procesamiento con IA en paralelo. Solo accesible mediante RPC security definer de service_role.';
comment on column public.cv_hash_reservations.file_sha256 is
  'SHA-256 hexadecimal que identifica la reserva única.';
comment on column public.cv_hash_reservations.document_id is
  'Documento propietario o completado asociado a la reserva.';
comment on column public.cv_hash_reservations.attempt_id is
  'Intento propietario de la reserva; impide que un worker antiguo la libere o complete.';
comment on column public.cv_hash_reservations.state is
  'processing mientras hay un propietario activo; completed mientras el documento completado siga existiendo.';
comment on column public.cv_hash_reservations.expires_at is
  'Lease de la reserva processing (15 min, alineado con STALE_PROCESSING_MS). Su expiración no basta para sustituirla si el documento propietario sigue vigente. NULL en completed.';
comment on function public.acquire_cv_hash_reservation(uuid, uuid, text) is
  'Adquiere de forma atómica la reserva de un SHA-256 para un documento en processing y su attempt_id. Devuelve acquired, duplicate o lease_lost; no roba la reserva a un propietario vigente aunque expires_at haya pasado.';
comment on function public.authorize_cv_ai_processing(uuid, uuid, text) is
  'Autoriza la llamada a IA solo si el documento sigue en processing sin error, con el mismo attempt_id, y la reserva SHA-256 sigue en processing y pertenece a ese documento e intento. Bloquea ambas filas en la misma transacción y renueva sus leases.';
comment on function public.sync_cv_document_hash_reservation() is
  'Finaliza la reserva al completar un documento válido y libera solo la reserva del intento anterior al pasar a error, tumba o reclamo.';
comment on table public.cv_candidate_merges is
  'Evento append-only de fusión manual de fichas de candidatos. Conserva snapshots, decisiones y trazabilidad.';
comment on column public.hr_candidates.merged_into_candidate_id is
  'Ficha destino de una fusión. No nulo marca la ficha de origen como terminal.';
comment on column public.hr_candidate_changes.merge_id is
  'Evento de fusión que generó el cambio de perfil en la ficha destino.';
comment on function public.cv_merge_sha256(jsonb) is
  'SHA-256 hexadecimal determinista de un jsonb canónico para snapshots de fusión.';
comment on function public.preview_cv_candidate_merge(uuid, uuid, uuid) is
  'Vista previa de solo lectura de una fusión manual: bloqueos, cadena, conflictos y expected.';
comment on function public.merge_cv_candidates(uuid, uuid, uuid, jsonb, jsonb) is
  'Fusiona manualmente una ficha origen en una destino de forma atómica, con p_expected, decisiones tipadas y auditoría.';
comment on function public.delete_cv_documents_safe(uuid[]) is
  'Borra documentos tras bloquear fichas y documentos en orden global; devuelve las fichas afectadas.';
comment on function public.cleanup_cv_orphan_candidates(uuid[]) is
  'Limpia fichas huérfanas sin documentos, sin fusión ni auditoría; devuelve retryable ante bloqueos.';

-- ============================================================
-- CV chat: conversaciones aisladas por documento
-- Referencia canónica: aplicar cambios reales mediante la migración ordenada.
-- ============================================================
create table if not exists public.cv_conversations (
  id uuid primary key default gen_random_uuid(),
  document_id uuid unique references public.cv_documents(id) on delete set null,
  candidate_id uuid references public.hr_candidates(id) on delete set null,
  source_document_name text not null,
  created_by uuid references public.profiles(id) on delete set null,
  last_turn integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cv_conversations_source_name_check
    check (char_length(btrim(source_document_name)) between 1 and 255),
  constraint cv_conversations_last_turn_check check (last_turn >= 0)
);

create index if not exists cv_conversations_candidate_idx
  on public.cv_conversations(candidate_id, created_at desc);
create index if not exists cv_conversations_created_by_idx
  on public.cv_conversations(created_by) where created_by is not null;
drop trigger if exists cv_conversations_updated_at on public.cv_conversations;
create trigger cv_conversations_updated_at before update on public.cv_conversations
  for each row execute function public.set_updated_at();

create table if not exists public.cv_chat_turns (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.cv_conversations(id) on delete cascade,
  turn_number integer not null,
  user_message text not null,
  assistant_message text not null,
  model text not null,
  tokens_in integer not null default 0,
  tokens_out integer not null default 0,
  created_at timestamptz not null default now(),
  constraint cv_chat_turns_number_check check (turn_number > 0),
  constraint cv_chat_turns_user_message_check check (char_length(btrim(user_message)) between 1 and 4000),
  constraint cv_chat_turns_assistant_message_check check (char_length(btrim(assistant_message)) between 1 and 20000),
  constraint cv_chat_turns_model_check check (char_length(btrim(model)) between 1 and 120),
  constraint cv_chat_turns_tokens_check check (tokens_in >= 0 and tokens_out >= 0),
  constraint cv_chat_turns_conversation_turn_unique unique (conversation_id, turn_number)
);
create index if not exists cv_chat_turns_conversation_idx
  on public.cv_chat_turns(conversation_id, turn_number);

alter table public.cv_conversations enable row level security;
alter table public.cv_chat_turns enable row level security;
drop policy if exists "cv_conversations_select_hr" on public.cv_conversations;
create policy "cv_conversations_select_hr" on public.cv_conversations
  for select to authenticated using (public.is_cv_hr_viewer());
drop policy if exists "cv_chat_turns_select_hr" on public.cv_chat_turns;
create policy "cv_chat_turns_select_hr" on public.cv_chat_turns
  for select to authenticated using (
    exists (select 1 from public.cv_conversations c
      where c.id = cv_chat_turns.conversation_id and public.is_cv_hr_viewer())
  );
revoke all on public.cv_conversations from public, anon, authenticated;
revoke all on public.cv_chat_turns from public, anon, authenticated;
grant select on public.cv_conversations to authenticated;
grant select on public.cv_chat_turns to authenticated;
grant select, insert, update, delete on public.cv_conversations to service_role;
grant select, insert, update, delete on public.cv_chat_turns to service_role;

comment on table public.cv_conversations is 'Una conversación persistente por CV; conserva el historial al reemplazar el documento.';
comment on table public.cv_chat_turns is 'Turnos inmutables de conversación CV; cada fila contiene el mensaje de RH y la respuesta del asistente.';

-- Finalización atómica del análisis y del turno inicial del asistente CV.
-- Additive, server-only RPC. No existing rows or processing flags are modified.
create or replace function public.complete_cv_with_initial_chat(
  p_document_id uuid,
  p_attempt_id uuid,
  p_actor_id uuid,
  p_file_sha256 text,
  p_completed jsonb,
  p_initial_prompt text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_candidate_id uuid;
  v_doc public.cv_documents%rowtype;
  v_conversation_id uuid;
  v_summary text;
  v_model text;
begin
  if current_user <> 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_document_id is null or p_attempt_id is null or p_actor_id is null
     or p_file_sha256 is null or p_file_sha256 !~ '^[0-9a-f]{64}$'
     or p_completed is null or jsonb_typeof(p_completed) <> 'object'
     or p_completed->>'status' is distinct from 'completed'
     or p_completed->>'file_sha256' is distinct from p_file_sha256
     or coalesce(p_completed->>'prompt_version', '') not in ('cv-facts-v6-unified-chat', 'cv-narrative-v1')
     or (p_completed->>'prompt_version' = 'cv-narrative-v1' and p_completed->>'analysis_status' is distinct from 'partial')
     or p_initial_prompt is distinct from 'Analiza la información de este CV y genera un resumen ejecutivo profesional para Recursos Humanos de entre 150 y 250 palabras. Utiliza exclusivamente la información proporcionada. No inventes experiencia, habilidades ni logros. Distingue los datos documentados de aquellos que necesitan confirmación. Redacta el resultado de manera natural, objetiva y profesional, evitando repetir innecesariamente los datos.'
  then raise exception 'invalid_completion' using errcode = '22023'; end if;

  v_summary := p_completed->>'summary';
  v_model := p_completed->>'model';
  if v_summary is null or char_length(btrim(v_summary)) not between 1 and 12000
     or v_model is null or char_length(btrim(v_model)) not between 1 and 80
     or p_completed->'analysis_profile'->>'schema_version' is distinct from 'cv-profile-v2'
     or p_completed->'analysis_profile'->>'summary' is distinct from v_summary
     or p_completed->>'analysis_status' is null
     or p_completed->>'analysis_status' not in ('ok','partial')
     or jsonb_typeof(p_completed->'experience') is distinct from 'array'
     or jsonb_typeof(p_completed->'education') is distinct from 'array'
     or jsonb_typeof(p_completed->'skills') is distinct from 'object'
     or jsonb_typeof(p_completed->'additional') is distinct from 'object'
     or jsonb_typeof(p_completed->'analysis_profile') is distinct from 'object'
     or jsonb_typeof(p_completed->'tokens_in') is distinct from 'number'
     or jsonb_typeof(p_completed->'tokens_out') is distinct from 'number'
     or (p_completed->>'tokens_in') !~ '^[0-9]+$'
     or (p_completed->>'tokens_out') !~ '^[0-9]+$'
  then raise exception 'invalid_completion' using errcode = '22023'; end if;

  -- Same candidate -> document -> reservation lock order as merge/delete.
  select d.candidate_id into v_candidate_id
    from public.cv_documents d where d.id = p_document_id;
  if not found or v_candidate_id is null then
    raise exception 'completion_conflict' using errcode = '40001';
  end if;

  perform 1 from public.hr_candidates c
   where c.id = v_candidate_id
     and c.merged_into_candidate_id is null
     and c.current_document_id = p_document_id
   for update;
  if not found then raise exception 'completion_conflict' using errcode = '40001'; end if;

  select * into v_doc from public.cv_documents d
   where d.id = p_document_id for update;
  if not found or v_doc.candidate_id is distinct from v_candidate_id
     or v_doc.status <> 'processing'
     or v_doc.attempt_id is distinct from p_attempt_id
     or v_doc.error_code is not null
     or v_doc.replaces_document_id is not null
     or (p_completed->>'prompt_version' = 'cv-facts-v6-unified-chat' and v_doc.attempts <> 1)
     or (p_completed->>'prompt_version' = 'cv-narrative-v1' and v_doc.attempts < 1)
  then raise exception 'completion_conflict' using errcode = '40001'; end if;

  -- Do not overwrite or append to an existing conversation. Any concurrent
  -- insert is rejected by the existing unique constraint and rolls back.
  if exists (select 1 from public.cv_conversations c
             where c.document_id = p_document_id) then
    raise exception 'completion_conflict' using errcode = '40001';
  end if;

  -- Explicit allowlist. The existing hash-reservation trigger verifies the
  -- current attempt, hash ownership and expiry when status becomes completed.
  update public.cv_documents d set
    status = 'completed',
    candidate_name = p_completed->>'candidate_name',
    summary = v_summary,
    experience = p_completed->'experience',
    education = p_completed->'education',
    skills = p_completed->'skills',
    additional = p_completed->'additional',
    model = v_model,
    prompt_version = p_completed->>'prompt_version',
    tokens_in = (p_completed->>'tokens_in')::integer,
    tokens_out = (p_completed->>'tokens_out')::integer,
    analysis_status = p_completed->>'analysis_status',
    analysis_profile = p_completed->'analysis_profile',
    file_sha256 = p_file_sha256,
    processed_at = now(),
    error_code = null
  where d.id = p_document_id
    and d.status = 'processing'
    and d.attempt_id = p_attempt_id
    and d.error_code is null;
  if not found then raise exception 'completion_conflict' using errcode = '40001'; end if;

  insert into public.cv_conversations
    (document_id, candidate_id, source_document_name, created_by, last_turn)
  values
    (p_document_id, v_candidate_id, v_doc.original_file_name, p_actor_id, 1)
  returning id into v_conversation_id;

  insert into public.cv_chat_turns
    (conversation_id, turn_number, user_message, assistant_message, model, tokens_in, tokens_out)
  values
    (v_conversation_id, 1, p_initial_prompt, v_summary, v_model, 0, 0);

  return v_conversation_id;
end;
$function$;

revoke all on function public.complete_cv_with_initial_chat(uuid, uuid, uuid, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.complete_cv_with_initial_chat(uuid, uuid, uuid, text, jsonb, text)
  to service_role;

-- ============================================================
-- Special messages: isolated read-only foundation.
-- No pair is seeded. Only a separately reviewed privileged operation may
-- configure the pair and enable it. The future write API must validate
-- actor, state transitions, attachment contents, and schedule atomically.
-- ============================================================

create table if not exists public.special_message_pair (
  singleton boolean primary key default true check (singleton),
  sender_id uuid not null references public.profiles(id) on delete restrict,
  recipient_id uuid not null references public.profiles(id) on delete restrict,
  enabled boolean not null default false,
  unique (sender_id, recipient_id),
  check (sender_id <> recipient_id)
);

create table if not exists public.special_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null,
  recipient_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  body text not null check (char_length(btrim(body)) between 1 and 20000),
  state text not null default 'draft' check (state in ('draft', 'published', 'cancelled')),
  deliver_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  published_at timestamptz,
  foreign key (sender_id, recipient_id) references public.special_message_pair(sender_id, recipient_id) on delete restrict,
  check (state <> 'published' or published_at is not null)
);

create index if not exists special_messages_recipient_delivery_idx
  on public.special_messages (recipient_id, deliver_at desc, id)
  where state = 'published';
create index if not exists special_messages_sender_created_idx
  on public.special_messages (sender_id, created_at desc, id);

create table if not exists public.special_message_images (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.special_messages(id) on delete cascade,
  slot smallint not null check (slot between 1 and 6),
  storage_path text not null unique,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (message_id, slot),
  check (storage_path = message_id::text || '/' || id::text)
);

-- Local dismissal belongs to the recipient; it is not a response or a
-- sender-visible read receipt. History remains available after dismissal.
create table if not exists public.special_message_dismissals (
  message_id uuid primary key references public.special_messages(id) on delete cascade,
  dismissed_at timestamptz not null default now()
);

alter table public.special_message_pair enable row level security;
alter table public.special_messages enable row level security;
alter table public.special_message_images enable row level security;
alter table public.special_message_dismissals enable row level security;

revoke all on public.special_message_pair, public.special_messages,
  public.special_message_images, public.special_message_dismissals from public, anon, authenticated;
grant select on public.special_message_pair, public.special_messages,
  public.special_message_images, public.special_message_dismissals to authenticated;
grant select, insert, update, delete on public.special_message_pair, public.special_messages,
  public.special_message_images, public.special_message_dismissals to service_role;

drop policy if exists special_message_pair_read on public.special_message_pair;
create policy special_message_pair_read on public.special_message_pair
  for select to authenticated using (
    enabled and (select public.is_active())
    and (select auth.uid()) in (sender_id, recipient_id)
  );

drop policy if exists special_messages_read on public.special_messages;
create policy special_messages_read on public.special_messages
  for select to authenticated using (
    (select public.is_active())
    and exists (
      select 1 from public.special_message_pair p
      where p.enabled and p.sender_id = special_messages.sender_id
        and p.recipient_id = special_messages.recipient_id
    )
    and (
      sender_id = (select auth.uid())
      or (recipient_id = (select auth.uid()) and state = 'published'
        and published_at <= now() and deliver_at <= now())
    )
  );

-- Parent visibility is evaluated with the caller's RLS permissions.
drop policy if exists special_message_images_read on public.special_message_images;
create policy special_message_images_read on public.special_message_images
  for select to authenticated using (
    exists (select 1 from public.special_messages m where m.id = message_id)
  );

drop policy if exists special_message_dismissals_read on public.special_message_dismissals;
create policy special_message_dismissals_read on public.special_message_dismissals
  for select to authenticated using (
    exists (
      select 1 from public.special_messages m
      where m.id = message_id and m.recipient_id = (select auth.uid())
        and m.state = 'published' and m.published_at <= now() and m.deliver_at <= now()
    )
  );

-- Private bucket: no client upload, update or delete policies yet.
-- Exact object names correspond to visible image metadata, never merely
-- to a folder or to membership in another private module.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('special-message-images', 'special-message-images', false, 5242880,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

-- Fail closed if a pre-existing bucket has unexpected access or limits.
do $$
begin
  if not exists (select 1 from storage.buckets b where b.id='special-message-images'
      and b.public=false and b.file_size_limit=5242880
      and b.allowed_mime_types @> array['image/jpeg','image/png','image/webp']::text[]
      and b.allowed_mime_types <@ array['image/jpeg','image/png','image/webp']::text[]) then
    raise exception 'unsafe_special_message_bucket';
  end if;
end;
$$;

drop policy if exists special_message_objects_read on storage.objects;
create policy special_message_objects_read on storage.objects
  for select to authenticated using (
    bucket_id = 'special-message-images'
    and exists (
      select 1 from public.special_message_images i
      where i.storage_path = storage.objects.name
    )
  );

-- Write API for the configured pair. No account IDs in source control.
create table if not exists public.special_message_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  popup_enabled boolean not null default true
);
alter table public.special_message_preferences enable row level security;
revoke all on public.special_message_preferences from public, anon, authenticated;
grant select on public.special_message_preferences to authenticated;
grant select, insert, update, delete on public.special_message_preferences to service_role;
drop policy if exists special_message_preferences_read on public.special_message_preferences;
create policy special_message_preferences_read on public.special_message_preferences
  for select to authenticated using (
    user_id = (select auth.uid()) and (select public.is_active())
    and exists (select 1 from public.special_message_pair p where p.recipient_id = user_id)
  );

create or replace function public.special_message_mutate(
  p_action text,
  p_message_id uuid default null,
  p_title text default null,
  p_body text default null,
  p_deliver_at timestamptz default null,
  p_slot smallint default null,
  p_popup_enabled boolean default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_pair public.special_message_pair%rowtype;
  v_message public.special_messages%rowtype;
  v_image_id uuid;
  v_path text;
  v_now timestamptz;
begin
  if v_actor is null or not public.is_active() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_pair from public.special_message_pair
    where singleton and enabled and v_actor in (sender_id, recipient_id) for share;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;

  if p_action = 'preference' then
    if v_actor <> v_pair.recipient_id or p_popup_enabled is null then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    insert into public.special_message_preferences(user_id,popup_enabled)
      values(v_actor,p_popup_enabled)
      on conflict(user_id) do update set popup_enabled = excluded.popup_enabled;
    return jsonb_build_object('ok',true);
  end if;
  if p_action = 'create' then
    if v_actor <> v_pair.sender_id then raise exception 'forbidden' using errcode = '42501'; end if;
    insert into public.special_messages(sender_id,recipient_id,title,body,deliver_at)
      values(v_pair.sender_id,v_pair.recipient_id,btrim(p_title),btrim(p_body),coalesce(p_deliver_at,clock_timestamp()))
      returning * into v_message;
    return jsonb_build_object('id',v_message.id);
  end if;

  select * into v_message from public.special_messages
    where id = p_message_id and sender_id = v_pair.sender_id and recipient_id = v_pair.recipient_id
    for update;
  if not found then raise exception 'not_found' using errcode = '42501'; end if;
  v_now := clock_timestamp();
  if p_action = 'dismiss' then
    if v_actor <> v_pair.recipient_id or v_message.state <> 'published'
        or v_message.deliver_at > v_now or v_message.published_at > v_now then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    insert into public.special_message_dismissals(message_id) values(v_message.id)
      on conflict(message_id) do nothing;
    return jsonb_build_object('ok',true);
  end if;
  if v_actor <> v_pair.sender_id then raise exception 'forbidden' using errcode = '42501'; end if;
  -- Re-enable the same due detail, without changing its content, delivery
  -- timestamp, images or recipient preference. A dismissal is not a read receipt.
  -- The message row lock above serializes resend with dismissal and deletion.
  if p_action = 'resend' then
    if v_message.state <> 'published' or v_message.published_at is null
        or v_message.published_at > v_now or v_message.deliver_at > v_now then
      raise exception 'conflict' using errcode = '22023';
    end if;
    delete from public.special_message_dismissals where message_id=v_message.id;
    -- Identical response whether it was dismissed or already pending; do not
    -- disclose the recipient's viewing state or popup preference to the sender.
    return jsonb_build_object('ok',true);
  end if;
  -- Deletion is two-phase: stop delivery before touching Storage, and keep
  -- metadata until all files have actually been removed via the Storage API.
  if p_action = 'delete_prepare' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_message.id::text,112));
    update public.special_messages set state='cancelled' where id=v_message.id;
    return jsonb_build_object('ok',true,'paths',coalesce((
      select jsonb_agg(i.storage_path order by i.slot)
      from public.special_message_images i where i.message_id=v_message.id
    ),'[]'::jsonb));
  end if;
  if p_action = 'delete_finish' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_message.id::text,112));
    if v_message.state <> 'cancelled' or exists (
      select 1 from storage.objects o where o.bucket_id='special-message-images'
        and split_part(o.name,'/',1)=v_message.id::text
    ) then raise exception 'cleanup_pending' using errcode='22023'; end if;
    delete from public.special_messages where id=v_message.id;
    return jsonb_build_object('ok',true);
  end if;
  if p_action = 'cancel' then
    if not (v_message.state = 'draft' or
      (v_message.state = 'published' and v_message.deliver_at > v_now)) then
      raise exception 'conflict' using errcode = '22023';
    end if;
    update public.special_messages set state = 'cancelled' where id = v_message.id;
    return jsonb_build_object('ok',true);
  end if;
  if p_action = 'edit' then
    if not (v_message.state = 'draft' or
      (v_message.state = 'published' and v_message.deliver_at > v_now)) then
      raise exception 'conflict' using errcode = '22023';
    end if;
    update public.special_messages set title = btrim(p_title), body = btrim(p_body),
      deliver_at = coalesce(p_deliver_at,v_now) where id = v_message.id;
    return jsonb_build_object('ok',true);
  end if;
  if v_message.state <> 'draft' then raise exception 'conflict' using errcode = '22023'; end if;
  if p_action = 'reserve_image' then
    if p_slot is null or p_slot not between 1 and 6 then
      raise exception 'invalid_slot' using errcode = '22023';
    end if;
    select id, storage_path into v_image_id,v_path from public.special_message_images
      where message_id=v_message.id and slot=p_slot;
    if not found then
      v_image_id := gen_random_uuid();
      v_path := v_message.id::text || '/' || v_image_id::text;
      insert into public.special_message_images(id,message_id,slot,storage_path)
        values(v_image_id,v_message.id,p_slot,v_path);
    end if;
    return jsonb_build_object('path',v_path);
  end if;
  if p_action = 'publish' then
    -- No partially uploaded gallery is delivered.
    if exists (select 1 from public.special_message_images i
      where i.message_id = v_message.id and (i.verified_at is null or not exists (
        select 1 from storage.objects o where o.bucket_id='special-message-images'
          and o.name=i.storage_path
      ))) then raise exception 'unverified_image' using errcode = '22023'; end if;
    update public.special_messages set state='published', published_at=v_now,
      deliver_at=greatest(deliver_at,v_now) where id=v_message.id;
    return jsonb_build_object('ok',true);
  end if;
  raise exception 'invalid_action' using errcode = '22023';
end;
$$;
revoke all on function public.special_message_mutate(text,uuid,text,text,timestamptz,smallint,boolean) from public, anon;
grant execute on function public.special_message_mutate(text,uuid,text,text,timestamptz,smallint,boolean) to authenticated;

-- Only the trusted Edge Function can mark bytes checked. The row lock also
-- serializes this operation against reserve_image, cancel and publish.
create or replace function public.special_message_verify_images(
  p_actor uuid, p_message_id uuid, p_image_ids uuid[]
)
returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare
  v_message public.special_messages%rowtype;
  v_pair public.special_message_pair%rowtype;
  v_actual uuid[];
begin
  if current_user <> 'service_role' or p_actor is null or p_image_ids is null
     or cardinality(p_image_ids) > 6 then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_pair from public.special_message_pair p
    where p.singleton and p.enabled and p.sender_id=p_actor
      and exists(select 1 from public.profiles u where u.id=p_actor and u.active)
    for share;
  if not found then raise exception 'forbidden' using errcode='42501'; end if;
  select * into v_message from public.special_messages m
    where m.id=p_message_id and m.sender_id=v_pair.sender_id
      and m.recipient_id=v_pair.recipient_id and m.state='draft'
    for update;
  if not found then raise exception 'not_found' using errcode='42501'; end if;
  select coalesce(array_agg(i.id order by i.id),'{}'::uuid[]) into v_actual
    from public.special_message_images i where i.message_id=p_message_id;
  if v_actual is distinct from (select coalesce(array_agg(x order by x),'{}'::uuid[])
    from unnest(p_image_ids) x) then
    raise exception 'image_set_changed' using errcode='40001';
  end if;
  if exists(select 1 from public.special_message_images i where i.message_id=p_message_id
    and not exists(select 1 from storage.objects o where o.bucket_id='special-message-images' and o.name=i.storage_path)) then
    raise exception 'missing_image' using errcode='22023';
  end if;
  update public.special_message_images set verified_at=clock_timestamp() where message_id=p_message_id;
  return true;
end;
$$;
revoke all on function public.special_message_verify_images(uuid,uuid,uuid[]) from public, anon, authenticated;
grant execute on function public.special_message_verify_images(uuid,uuid,uuid[]) to service_role;

-- Coordinate object insertion with deletion using a per-message transaction lock.
-- Invoker permissions preserve RLS, and only a visible reserved draft can lock.
create or replace function public.special_message_upload_allowed(p_path text)
returns boolean language plpgsql volatile security invoker set search_path=''
as $upload$
begin
  if not exists (
    select 1 from public.special_message_images i
    join public.special_messages m on m.id=i.message_id
    where i.storage_path=p_path and m.sender_id=(select auth.uid()) and m.state='draft'
  ) then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(split_part(p_path,'/',1),112));
  return exists (
    select 1 from public.special_message_images i
    join public.special_messages m on m.id=i.message_id
    where i.storage_path=p_path and m.sender_id=(select auth.uid()) and m.state='draft'
  );
end;
$upload$;
revoke all on function public.special_message_upload_allowed(text) from public,anon;
grant execute on function public.special_message_upload_allowed(text) to authenticated;
drop policy if exists special_message_objects_insert on storage.objects;
create policy special_message_objects_insert on storage.objects
  for insert to authenticated with check (
    bucket_id='special-message-images' and public.special_message_upload_allowed(storage.objects.name)
  );

-- Only the sender may remove a reserved photo after the detail was cancelled.
-- Storage API performs physical deletion; SQL never deletes storage.objects.
drop policy if exists special_message_objects_delete on storage.objects;
create policy special_message_objects_delete on storage.objects
  for delete to authenticated using (
    bucket_id='special-message-images' and exists (
      select 1 from public.special_message_images i
      join public.special_messages m on m.id=i.message_id
      where i.storage_path=storage.objects.name and m.sender_id=(select auth.uid())
        and m.state='cancelled'
    )
  );

create or replace function public.special_message_pending()
returns setof public.special_messages
language sql stable security invoker set search_path = ''
as $$
  select m.* from public.special_messages m
  where m.recipient_id=(select auth.uid())
    and m.state='published' and m.published_at <= now() and m.deliver_at <= now()
    and coalesce((select popup_enabled from public.special_message_preferences
      where user_id=(select auth.uid())),true)
    and not exists (select 1 from public.special_message_dismissals d where d.message_id=m.id)
  order by m.deliver_at,m.id limit 1
$$;
revoke all on function public.special_message_pending() from public, anon;
grant execute on function public.special_message_pending() to authenticated;


-- ============================================================
-- Portal notification center. Separate events and per-viewer read receipts.
-- Existing task and private-space visibility is never expanded.
-- ============================================================
create table if not exists public.portal_notification_events (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('task_assigned','private_space_message')),
  task_id uuid references public.tasks(id) on delete cascade,
  entry_id uuid references public.private_space_entries(id) on delete cascade,
  assignee_id uuid references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  check ((kind='task_assigned' and task_id is not null and assignee_id is not null and entry_id is null)
      or (kind='private_space_message' and entry_id is not null and task_id is null and assignee_id is null))
);
-- Actor is assigned only by the trusted trigger; historical events keep NULL.
alter table public.portal_notification_events
  add column if not exists actor_id uuid references public.profiles(id) on delete set null;
create index if not exists portal_notifications_created_idx on public.portal_notification_events(created_at desc,id);
create index if not exists portal_notifications_task_idx on public.portal_notification_events(task_id) where task_id is not null;
create index if not exists portal_notifications_entry_idx on public.portal_notification_events(entry_id) where entry_id is not null;
create index if not exists portal_notifications_assignee_idx on public.portal_notification_events(assignee_id,created_at desc) where assignee_id is not null;
create table if not exists public.portal_notification_receipts (
  event_id uuid not null references public.portal_notification_events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key(event_id,user_id)
);
create index if not exists portal_notification_receipts_user_idx on public.portal_notification_receipts(user_id,event_id);
alter table public.portal_notification_events enable row level security;
alter table public.portal_notification_receipts enable row level security;
revoke all on public.portal_notification_events,public.portal_notification_receipts from public,anon,authenticated;
grant select on public.portal_notification_events,public.portal_notification_receipts to authenticated;
grant insert(event_id,user_id) on public.portal_notification_receipts to authenticated;
grant select,insert,update,delete on public.portal_notification_events,public.portal_notification_receipts to service_role;

drop policy if exists portal_notification_events_read on public.portal_notification_events;
create policy portal_notification_events_read on public.portal_notification_events
  for select to authenticated using (
    (select public.is_active()) and revoked_at is null and (
      (kind='task_assigned' and actor_id is distinct from (select auth.uid()) and exists (
        select 1 from public.tasks t
        where t.id=portal_notification_events.task_id
          and portal_notification_events.assignee_id=any(t.assignee_ids)
          and ((select public.is_super_admin())
            or ((select public.is_area_admin()) and t.department=(select public.current_department()))
            or portal_notification_events.assignee_id=(select auth.uid()))
      ))
      or (kind='private_space_message' and (select public.is_private_space_member())
        and exists (select 1 from public.private_space_entries e
          where e.id=portal_notification_events.entry_id and e.entry_type='mensaje' and e.author_id<>(select auth.uid())))
    )
  );

drop policy if exists portal_notification_receipts_read on public.portal_notification_receipts;
create policy portal_notification_receipts_read on public.portal_notification_receipts
  for select to authenticated using (user_id=(select auth.uid())
    and exists(select 1 from public.portal_notification_events e where e.id=event_id));
drop policy if exists portal_notification_receipts_insert on public.portal_notification_receipts;
create policy portal_notification_receipts_insert on public.portal_notification_receipts
  for insert to authenticated with check (user_id=(select auth.uid())
    and exists(select 1 from public.portal_notification_events e where e.id=event_id));

-- The task trigger runs after the existing assignee-normalization triggers.
-- It emits one event per newly assigned person; no historical backfill.
create or replace function public.portal_notify_task_assignment()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_previous uuid[] := '{}'::uuid[];
begin
  if tg_op='UPDATE' then
    v_previous := coalesce(old.assignee_ids,'{}'::uuid[]);
    if new.assignee_ids is not distinct from old.assignee_ids then return new; end if;
    -- A removed assignment must not reappear if the same person is assigned later.
    update public.portal_notification_events e set revoked_at=clock_timestamp()
    where e.kind='task_assigned' and e.task_id=new.id and e.revoked_at is null
      and not (e.assignee_id=any(coalesce(new.assignee_ids,'{}'::uuid[])));
  end if;
  insert into public.portal_notification_events(kind,task_id,assignee_id,actor_id)
  select 'task_assigned',new.id,a.uid,auth.uid()
  from (select distinct unnest(coalesce(new.assignee_ids,'{}'::uuid[])) uid) a
  join public.profiles p on p.id=a.uid and p.active
  where not (a.uid=any(v_previous));
  return new;
end;
$$;
revoke all on function public.portal_notify_task_assignment() from public,anon,authenticated;
drop trigger if exists portal_notify_task_assignment on public.tasks;
create trigger portal_notify_task_assignment after insert or update on public.tasks
  for each row execute function public.portal_notify_task_assignment();

create or replace function public.portal_notify_private_message()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if new.entry_type='mensaje' then
    insert into public.portal_notification_events(kind,entry_id)
      values('private_space_message',new.id);
  end if;
  return new;
end;
$$;
revoke all on function public.portal_notify_private_message() from public,anon,authenticated;
drop trigger if exists portal_notify_private_message on public.private_space_entries;
create trigger portal_notify_private_message after insert on public.private_space_entries
  for each row execute function public.portal_notify_private_message();

create or replace function public.portal_notification_unread()
returns bigint language sql stable security invoker set search_path=''
as $$
  select count(*) from public.portal_notification_events e
  where not exists(select 1 from public.portal_notification_receipts r
    where r.event_id=e.id and r.user_id=(select auth.uid()))
$$;
revoke all on function public.portal_notification_unread() from public,anon;
grant execute on function public.portal_notification_unread() to authenticated;

create or replace function public.portal_notifications_read_all()
returns void language sql security invoker set search_path=''
as $$
  insert into public.portal_notification_receipts(event_id,user_id)
  select e.id,(select auth.uid()) from public.portal_notification_events e
  where not exists(select 1 from public.portal_notification_receipts r
    where r.event_id=e.id and r.user_id=(select auth.uid()))
  on conflict(event_id,user_id) do nothing
$$;
revoke all on function public.portal_notifications_read_all() from public,anon;
grant execute on function public.portal_notifications_read_all() to authenticated;

-- Personal dismissal preserves shared events and existing read receipts.
alter table public.portal_notification_receipts
  add column if not exists dismissed_at timestamptz;

grant insert(dismissed_at), update(dismissed_at)
  on public.portal_notification_receipts to authenticated;

drop policy if exists portal_notification_receipts_update on public.portal_notification_receipts;
create policy portal_notification_receipts_update on public.portal_notification_receipts
  for update to authenticated
  using (user_id=(select auth.uid())
    and exists(select 1 from public.portal_notification_events e where e.id=event_id))
  with check (user_id=(select auth.uid())
    and exists(select 1 from public.portal_notification_events e where e.id=event_id));

create or replace function public.portal_notification_page(
  p_unread_only boolean, p_offset integer, p_limit integer
)
returns table(id uuid, kind text, task_id uuid, entry_id uuid, assignee_id uuid, created_at timestamptz)
language sql stable security invoker set search_path=''
as $$
  select e.id,e.kind,e.task_id,e.entry_id,e.assignee_id,e.created_at
  from public.portal_notification_events e
  left join public.portal_notification_receipts r
    on r.event_id=e.id and r.user_id=(select auth.uid())
  where r.dismissed_at is null and (not p_unread_only or r.event_id is null)
  order by e.created_at desc,e.id desc
  offset greatest(0,coalesce(p_offset,0)) limit greatest(1,least(26,coalesce(p_limit,26)))
$$;
revoke all on function public.portal_notification_page(boolean,integer,integer) from public,anon;
grant execute on function public.portal_notification_page(boolean,integer,integer) to authenticated;

create or replace function public.portal_notification_dismiss(p_event_id uuid)
returns void language sql security invoker set search_path=''
as $$
  insert into public.portal_notification_receipts(event_id,user_id,dismissed_at)
  select e.id,(select auth.uid()),now()
  from public.portal_notification_events e where e.id=p_event_id
  on conflict(event_id,user_id) do update
  set dismissed_at=coalesce(portal_notification_receipts.dismissed_at,excluded.dismissed_at)
$$;
revoke all on function public.portal_notification_dismiss(uuid) from public,anon;
grant execute on function public.portal_notification_dismiss(uuid) to authenticated;

create or replace function public.portal_notifications_dismiss_read()
returns void language sql security invoker set search_path=''
as $$
  update public.portal_notification_receipts r set dismissed_at=now()
  where r.user_id=(select auth.uid()) and r.dismissed_at is null
$$;
revoke all on function public.portal_notifications_dismiss_read() from public,anon;
grant execute on function public.portal_notifications_dismiss_read() to authenticated;

-- ============================================================
-- Privilegios del cliente: no TRUNCATE ni CREATE TRIGGER.
-- En produccion se aplico la migracion operacional
-- 20261220012633_harden_public_client_truncate_trigger_grants.
-- RLS NO protege TRUNCATE. Los permisos DML siguen sujetos a RLS.
-- ============================================================
revoke truncate, trigger on table
  public.comments,
  public.library_categories,
  public.library_document_versions,
  public.library_folders,
  public.private_space_entries,
  public.private_space_images,
  public.private_space_reactions,
  public.private_space_replies,
  public.profiles,
  public.resource_favorites,
  public.resources,
  public.task_attachments,
  public.tasks
from public, anon, authenticated;

-- Evita volver a entregar esos permisos a clientes cuando postgres
-- cree nuevas tablas public. No modifica los privilegios de service_role.
alter default privileges for role postgres in schema public
  revoke truncate, trigger on tables from anon, authenticated;

-- ============================================================
-- Inventarios · fase 1A: referencia de la base de lectura
-- No aplicar schema.sql completo a una base existente.
-- Sin datos reales, mutaciones de cliente ni integración SharePoint.
-- Ver docs/inventory-architecture.md.
-- ============================================================

create table if not exists public.inventory_categories (
  code text primary key check (code ~ '^[a-z][a-z0-9_]{1,39}$'),
  label text not null check (char_length(btrim(label)) between 1 and 80),
  active boolean not null default true
);

create table if not exists public.inventory_locations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 160),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Las personas responsables no son cuentas del portal.
-- No almacenar DNI, correo, PIN ni otros secretos en esta fase.
create table if not exists public.inventory_people (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 180),
  employee_code text check (employee_code is null or char_length(btrim(employee_code)) between 1 and 80),
  company text check (company is null or char_length(btrim(company)) between 1 and 160),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.inventory_assets (
  id uuid primary key default gen_random_uuid(),
  category_code text not null references public.inventory_categories(code) on delete restrict,
  location_id uuid references public.inventory_locations(id) on delete restrict,
  asset_tag text check (asset_tag is null or char_length(btrim(asset_tag)) between 1 and 120),
  serial_number text check (serial_number is null or char_length(btrim(serial_number)) between 1 and 180),
  brand text check (brand is null or char_length(btrim(brand)) between 1 and 120),
  model text check (model is null or char_length(btrim(model)) between 1 and 160),
  model_number text check (model_number is null or char_length(btrim(model_number)) between 1 and 160),
  device_name text check (device_name is null or char_length(btrim(device_name)) between 1 and 160),
  ip_address text check (ip_address is null or
    case when ip_address ~ '^((25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])$'
      then family(ip_address::inet)=4 and host(ip_address::inet)=ip_address else false end),
  operational_state text not null default 'unknown'
    check (operational_state in ('unknown','operational','repair','in_storage','warranty','damaged','return_to_puebla','retired','lost')),
  created_at timestamptz not null default now()
);

-- No asumir unicidad de folios/series hasta reconciliar fuentes.
create index if not exists inventory_assets_category_idx on public.inventory_assets(category_code);
create index if not exists inventory_assets_location_idx on public.inventory_assets(location_id);
create index if not exists inventory_assets_serial_idx on public.inventory_assets(lower(btrim(serial_number)));
create index if not exists inventory_assets_tag_idx on public.inventory_assets(lower(btrim(asset_tag)));
create unique index if not exists inventory_assets_generated_folio_key
  on public.inventory_assets(upper(btrim(asset_tag)))
  where btrim(asset_tag) ~* '^(ACC|BAT|CAR)-[0-9]{6,10}$';
create index if not exists inventory_people_code_idx on public.inventory_people(lower(btrim(employee_code)));

-- RLS antes de cualquier permiso de API. Helpers ya existentes verifican
-- el perfil activo desde BD y no datos de autorización editables del JWT.
alter table public.inventory_categories enable row level security;
alter table public.inventory_locations enable row level security;
alter table public.inventory_people enable row level security;
alter table public.inventory_assets enable row level security;

revoke all on public.inventory_categories, public.inventory_locations,
  public.inventory_people, public.inventory_assets from public, anon, authenticated, service_role;

drop policy if exists inventory_categories_read on public.inventory_categories;
create policy inventory_categories_read on public.inventory_categories for select to authenticated
  using ((select public.is_super_admin()) or (select public.is_it()));
drop policy if exists inventory_locations_read on public.inventory_locations;
create policy inventory_locations_read on public.inventory_locations for select to authenticated
  using ((select public.is_super_admin()) or (select public.is_it()));
drop policy if exists inventory_people_read on public.inventory_people;
create policy inventory_people_read on public.inventory_people for select to authenticated
  using ((select public.is_super_admin()) or (select public.is_it()));
drop policy if exists inventory_assets_read on public.inventory_assets;
create policy inventory_assets_read on public.inventory_assets for select to authenticated
  using ((select public.is_super_admin()) or (select public.is_it()));

-- Sin INSERT/UPDATE/DELETE desde cliente hasta fase 1B (auditoría y RPC).
grant select on public.inventory_categories, public.inventory_locations,
  public.inventory_people, public.inventory_assets to authenticated;

-- Solo categorías genéricas; no información de origen ni activos reales.
insert into public.inventory_categories(code,label) values
  ('computer','Equipos de cómputo'),
  ('scanner','Escáneres'),
  ('phone','Telefonía'),
  ('tablet','Tablets'),
  ('printer','Impresoras'),
  ('battery','Baterías'),
  ('charger','Cargadores'),
  ('accessory','Accesorios'),
  ('sim','Tarjetas SIM')
on conflict (code) do nothing;

-- ============================================================
-- Inventarios · fase 1B: relaciones y operaciones controladas.
-- Aplicar únicamente mediante migración incremental revisada.
-- ============================================================

create table if not exists public.inventory_identifiers (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.inventory_assets(id) on delete restrict,
  kind text not null check (kind in ('imei1','imei2','iccid','chip_code','phone_number','part_number','notes')),
  value text not null check (char_length(btrim(value)) >= 1 and char_length(btrim(value)) <= case when kind='notes' then 500 else 180 end),
  unique(asset_id,kind),
  check (kind not in ('imei1','imei2') or value ~ '^[0-9]{15}$'),
  constraint inventory_chip_code_format check (kind <> 'chip_code' or value ~ '^[0-9]{9}[A-Za-z]?$'),
  check (kind <> 'iccid' or value ~ '^[0-9]{18,22}$')
);
-- No imponer unicidad cruzada de identificadores de origen sin reconciliar.
create index if not exists inventory_identifiers_lookup_idx on public.inventory_identifiers(kind,value);

create table if not exists public.inventory_assignments (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.inventory_assets(id) on delete restrict,
  person_id uuid not null references public.inventory_people(id) on delete restrict,
  assigned_at timestamptz not null default clock_timestamp(),
  assigned_by uuid not null,
  returned_at timestamptz,
  returned_by uuid,
  check ((returned_at is null) = (returned_by is null)),
  check (returned_at is null or returned_at >= assigned_at)
);
-- A physical asset may have concurrent responsible people, but each person
-- can have only one open assignment for that asset.
create unique index if not exists inventory_assignment_current_person_idx on public.inventory_assignments(asset_id,person_id) where returned_at is null;
create index if not exists inventory_assignment_person_idx on public.inventory_assignments(person_id,assigned_at desc);

create table if not exists public.inventory_asset_links (
  id uuid primary key default gen_random_uuid(),
  parent_asset_id uuid not null references public.inventory_assets(id) on delete restrict,
  child_asset_id uuid not null references public.inventory_assets(id) on delete restrict,
  linked_at timestamptz not null default clock_timestamp(),
  linked_by uuid not null,
  unlinked_at timestamptz,
  unlinked_by uuid,
  check (parent_asset_id <> child_asset_id),
  check ((unlinked_at is null) = (unlinked_by is null)),
  check (unlinked_at is null or unlinked_at >= linked_at)
);
create unique index if not exists inventory_link_current_child_idx on public.inventory_asset_links(child_asset_id) where unlinked_at is null;
create index if not exists inventory_link_parent_idx on public.inventory_asset_links(parent_asset_id,linked_at desc);

create table if not exists public.inventory_products (
  id uuid primary key default gen_random_uuid(),
  category_code text not null references public.inventory_categories(code) on delete restrict,
  label text not null check (char_length(btrim(label)) between 1 and 160),
  part_number text check (part_number is null or char_length(btrim(part_number)) between 1 and 180),
  active boolean not null default true
);
create table if not exists public.inventory_stock (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.inventory_products(id) on delete restrict,
  location_id uuid not null references public.inventory_locations(id) on delete restrict,
  quantity integer not null default 0 check (quantity >= 0),
  unique(product_id,location_id)
);
create table if not exists public.inventory_stock_movements (
  id uuid primary key default gen_random_uuid(),
  stock_id uuid not null references public.inventory_stock(id) on delete restrict,
  delta integer not null check (delta <> 0),
  quantity_before integer not null check (quantity_before >= 0),
  quantity_after integer not null check (quantity_after >= 0),
  reason text not null check (reason in ('receipt','issue','adjustment','transfer_out','transfer_in')),
  actor_id uuid not null,
  occurred_at timestamptz not null default clock_timestamp(),
  check (quantity_before::bigint + delta::bigint = quantity_after::bigint),
  check ((reason in ('receipt','transfer_in') and delta>0) or (reason in ('issue','transfer_out') and delta<0) or reason='adjustment')
);
create index if not exists inventory_stock_movements_stock_idx on public.inventory_stock_movements(stock_id,occurred_at desc);

-- Fase 4N: current stock version advances on every balance change, even if
-- a later movement restores the previous balance. Existing rows start at 1.
alter table public.inventory_stock add column if not exists revision bigint not null default 1 check (revision>0);
create table if not exists public.inventory_stock_counts (
  request_id uuid primary key,
  stock_id uuid not null references public.inventory_stock(id) on delete restrict,
  actor_id uuid not null,
  expected_revision bigint not null check (expected_revision>0),
  registered_quantity integer not null check (registered_quantity>=0),
  counted_quantity integer not null check (counted_quantity>=0),
  action text not null check (action in ('observe','reconcile')),
  movement_id uuid unique references public.inventory_stock_movements(id) on delete restrict,
  occurred_at timestamptz not null default clock_timestamp(),
  check ((action='observe' and movement_id is null)
    or (action='reconcile' and movement_id is not null and registered_quantity<>counted_quantity))
);
create index if not exists inventory_stock_counts_history_idx
  on public.inventory_stock_counts(stock_id,occurred_at desc,request_id desc);
alter table public.inventory_stock_counts enable row level security;
revoke all on public.inventory_stock_counts from public,anon,authenticated,service_role;
drop policy if exists inventory_stock_counts_read on public.inventory_stock_counts;
create policy inventory_stock_counts_read on public.inventory_stock_counts for select to authenticated
  using ((select public.is_super_admin()) or (select public.is_it()));
grant select on public.inventory_stock_counts to authenticated;

-- Paired audit of one atomic transfer. Both movement IDs are immutable.
create table if not exists public.inventory_stock_transfers (
  request_id uuid primary key,
  actor_id uuid not null,
  product_id uuid not null references public.inventory_products(id) on delete restrict,
  from_stock_id uuid not null references public.inventory_stock(id) on delete restrict,
  to_stock_id uuid not null references public.inventory_stock(id) on delete restrict,
  units integer not null check (units>0),
  from_before integer not null check (from_before>=0),
  to_before integer not null check (to_before>=0),
  out_movement_id uuid not null unique references public.inventory_stock_movements(id) on delete restrict,
  in_movement_id uuid not null unique references public.inventory_stock_movements(id) on delete restrict,
  occurred_at timestamptz not null default clock_timestamp(),
  check (from_stock_id<>to_stock_id and out_movement_id<>in_movement_id),
  check (from_before>=units and to_before::bigint+units::bigint<=2147483647)
);
create index if not exists inventory_stock_transfer_from_idx on public.inventory_stock_transfers(from_stock_id,occurred_at desc);
create index if not exists inventory_stock_transfer_to_idx on public.inventory_stock_transfers(to_stock_id,occurred_at desc);

-- One request id per committed operation. Actor UUID intentionally has no
-- cascading FK: deleting a portal account must not erase the audit trail.
create table if not exists public.inventory_audit (
  request_id uuid primary key,
  actor_id uuid not null,
  action text not null check (action in ('assign','return','link','unlink','stock')),
  subject_id uuid not null,
  related_id uuid,
  delta integer,
  reason text,
  result_id uuid not null,
  occurred_at timestamptz not null default clock_timestamp()
);
create index if not exists inventory_audit_subject_idx on public.inventory_audit(subject_id,occurred_at desc);

-- Phase 2G: declared source lineage for a reviewed battery link. No raw
-- serials, workbook contents or personal data added to the movement audit.
alter table public.inventory_audit add column if not exists import_source_key text;
alter table public.inventory_audit add column if not exists import_source_row integer;
alter table public.inventory_audit add column if not exists import_parent_revision bigint;
alter table public.inventory_audit add column if not exists import_child_revision bigint;
alter table public.inventory_audit drop constraint if exists inventory_audit_import_origin_check;
alter table public.inventory_audit add constraint inventory_audit_import_origin_check check (
  (import_source_key is null and import_source_row is null and import_parent_revision is null and import_child_revision is null)
  or (import_source_key is not null and import_source_key in ('ESCANER.XLSX|BATERIAS','ESCANER.XLSX|SIM') and action='link'
      and import_source_row is not null and import_source_row between 3 and 10002
      and import_parent_revision is not null and import_parent_revision>0
      and import_child_revision is not null and import_child_revision>0)
);
create index if not exists inventory_link_child_history_idx on public.inventory_asset_links(child_asset_id);

-- Read access for active IT or global admins only. All writes through the
-- narrow operations below; no client table mutation, including audit.
do $inventory_rls$
declare t text;
begin
  foreach t in array array['inventory_identifiers','inventory_assignments','inventory_asset_links',
    'inventory_products','inventory_stock','inventory_stock_movements','inventory_stock_transfers','inventory_audit']
  loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role',t);
    execute format('drop policy if exists inventory_read on public.%I',t);
    execute format('create policy inventory_read on public.%I for select to authenticated using ((select public.is_super_admin()) or (select public.is_it()))',t);
    execute format('grant select on public.%I to authenticated',t);
  end loop;
end
$inventory_rls$;

-- Privileged implementation stays in an unexposed schema. Deployment
-- prerequisite: inventory_private must not be an exposed Data API schema.
-- The public wrapper is SECURITY INVOKER. The private implementation checks
-- the real active profile itself, even when invoked directly by SQL.
create schema if not exists inventory_private;
revoke all on schema inventory_private from public,anon,authenticated,service_role;
grant usage on schema inventory_private to authenticated;

-- Folios automáticos de accesorios, baterías y cargadores. Las secuencias no
-- se conceden al cliente: solo las usan las funciones SECURITY DEFINER.
create sequence if not exists inventory_private.folio_accessory_seq as bigint start 1 increment 1 no cycle;
create sequence if not exists inventory_private.folio_battery_seq as bigint start 1 increment 1 no cycle;
create sequence if not exists inventory_private.folio_charger_seq as bigint start 1 increment 1 no cycle;
revoke all on sequence inventory_private.folio_accessory_seq, inventory_private.folio_battery_seq,
  inventory_private.folio_charger_seq from public,anon,authenticated,service_role;

-- Revision covers ordinary movements, transfer pairs and reconciliation.
create or replace function inventory_private.bump_stock_revision()
returns trigger language plpgsql set search_path=''
as $stock_revision$
begin
  if new.quantity is distinct from old.quantity then
    new.revision:=old.revision+1;
  else
    new.revision:=old.revision;
  end if;
  return new;
end
$stock_revision$;
revoke all on function inventory_private.bump_stock_revision() from public,anon,authenticated,service_role;
drop trigger if exists inventory_stock_revision on public.inventory_stock;
create trigger inventory_stock_revision before update on public.inventory_stock
  for each row execute function inventory_private.bump_stock_revision();

create or replace function inventory_private.perform_operation(
  p_request uuid, p_action text, p_subject uuid, p_related uuid,
  p_delta integer, p_reason text
) returns uuid
language plpgsql security definer set search_path=''
as $inventory_op$
declare
  v_actor uuid := auth.uid();
  v_old public.inventory_audit%rowtype;
  v_a public.inventory_assets%rowtype;
  v_b public.inventory_assets%rowtype;
  v_stock public.inventory_stock%rowtype;
  v_result uuid;
  v_child uuid;
  v_after bigint;
  v_time timestamptz;
begin
  if v_actor is null or not (public.is_super_admin() or public.is_it()) then
    raise exception using errcode='42501', message='Acceso a inventarios denegado';
  end if;
  if p_request is null or p_subject is null or p_action is null
     or p_action not in ('assign','return','link','unlink','stock') then
    raise exception using errcode='22023', message='Operación inválida';
  end if;
  if (p_action in ('assign','return','link','unlink') and (p_related is null or p_delta is not null or p_reason is not null))
     or (p_action='stock' and (p_related is not null or p_delta is null or p_delta=0 or p_reason is null
        or p_reason not in ('receipt','issue','adjustment')
        or (p_reason='receipt' and p_delta<0) or (p_reason='issue' and p_delta>0))) then
    raise exception using errcode='22023', message='Parámetros inválidos';
  end if;
  if p_action='stock' and p_reason='adjustment' and not public.is_admin() then
    raise exception using errcode='42501', message='Ajustes reservados a administradores';
  end if;

  -- Serialize retries of the same request; hash collisions only serialize
  -- unrelated requests. Never replay a different payload or actor.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory:'||p_request::text,0));
  select * into v_old from public.inventory_audit where request_id=p_request;
  if found then
    if v_old.import_source_key is null and v_old.actor_id=v_actor and v_old.action=p_action and v_old.subject_id=p_subject
       and v_old.related_id is not distinct from p_related
       and v_old.delta is not distinct from p_delta and v_old.reason is not distinct from p_reason then
      return v_old.result_id;
    end if;
    raise exception using errcode='22023', message='Identificador de operación ya utilizado';
  end if;

  if p_action='stock' then
    select * into v_stock from public.inventory_stock where id=p_subject for update;
    if not found then raise exception 'Existencia no encontrada'; end if;
    if not exists(select 1 from public.inventory_products where id=v_stock.product_id and active)
       or not exists(select 1 from public.inventory_locations where id=v_stock.location_id and active) then
      raise exception 'Producto o ubicación inactivos';
    end if;
    v_after := v_stock.quantity::bigint+p_delta::bigint;
    if v_after<0 or v_after>2147483647 then raise exception 'Cantidad fuera de rango'; end if;
    update public.inventory_stock set quantity=v_after::integer where id=p_subject;
    insert into public.inventory_stock_movements(stock_id,delta,quantity_before,quantity_after,reason,actor_id)
      values(p_subject,p_delta,v_stock.quantity,v_after::integer,p_reason,v_actor) returning id into v_result;
  else
    -- All asset operations lock involved assets in UUID order. The row lock
    -- on the child serializes link vs direct assignment.
    v_child := p_related;
    if p_action='unlink' then
      -- Use the expected link id, not the child id: a stale request must
      -- never close a newer link between the same two assets.
      select child_asset_id into v_child from public.inventory_asset_links
        where id=p_related and parent_asset_id=p_subject and unlinked_at is null;
      if not found then raise exception 'Vínculo vigente no encontrado'; end if;
    end if;
    perform id from public.inventory_assets
      where id=p_subject or (p_action in ('link','unlink') and id=v_child)
      order by id for update;
    select * into v_a from public.inventory_assets where id=p_subject;
    if not found then raise exception 'Activo no encontrado'; end if;
    v_time := clock_timestamp();
    if p_action='assign' then
      if v_a.operational_state not in ('operational','in_storage') then raise exception 'Activo no disponible para asignación'; end if;
      perform id from public.inventory_people where id=p_related and active for update;
      if not found then raise exception 'Responsable inexistente o inactivo'; end if;
      if exists(select 1 from public.inventory_asset_links where child_asset_id=p_subject and unlinked_at is null) then
        raise exception 'Desvincula primero el accesorio';
      end if;
      insert into public.inventory_assignments(asset_id,person_id,assigned_at,assigned_by)
        values(p_subject,p_related,v_time,v_actor) returning id into v_result;
    elsif p_action='return' then
      -- p_related is the expected assignment id, not a person id.
      update public.inventory_assignments set returned_at=v_time,returned_by=v_actor
        where id=p_related and asset_id=p_subject and returned_at is null returning id into v_result;
      if not found then raise exception 'Asignación vigente no coincide'; end if;
    elsif p_action='link' then
      if p_subject=p_related then raise exception 'No se permite vincular un activo consigo mismo'; end if;
      select * into v_b from public.inventory_assets where id=p_related;
      if not found then raise exception 'Accesorio no encontrado'; end if;
      -- Only primary devices can be parents; children cannot be parents.
      -- Conservative category pairs: additional pairs require explicit review.
      if not (
        (v_a.category_code='scanner' and v_b.category_code in ('battery','charger','sim','accessory')) or
        (v_a.category_code in ('phone','tablet') and v_b.category_code in ('charger','sim','accessory')) or
        (v_a.category_code='computer' and v_b.category_code in ('charger','battery','accessory')) or
        (v_a.category_code='printer' and v_b.category_code in ('battery','charger','accessory'))
      ) then raise exception 'Relación de categorías no permitida'; end if;
      if v_a.operational_state in ('retired','lost') or v_b.operational_state<>'operational' then
        raise exception 'Equipo o accesorio no apto';
      end if;
      if exists(select 1 from public.inventory_assignments where asset_id=p_related and returned_at is null) then
        raise exception 'El accesorio tiene una asignación propia vigente';
      end if;
      insert into public.inventory_asset_links(parent_asset_id,child_asset_id,linked_at,linked_by)
        values(p_subject,p_related,v_time,v_actor) returning id into v_result;
    else
      -- p_related is the expected link id. Recheck after row locking.
      update public.inventory_asset_links set unlinked_at=v_time,unlinked_by=v_actor
        where id=p_related and parent_asset_id=p_subject and child_asset_id=v_child and unlinked_at is null returning id into v_result;
      if not found then raise exception 'Vínculo vigente no encontrado'; end if;
    end if;
  end if;
  insert into public.inventory_audit(request_id,actor_id,action,subject_id,related_id,delta,reason,result_id)
    values(p_request,v_actor,p_action,p_subject,p_related,p_delta,p_reason,v_result);
  return v_result;
end
$inventory_op$;
revoke all on function inventory_private.perform_operation(uuid,text,uuid,uuid,integer,text)
  from public,anon,authenticated,service_role;
grant execute on function inventory_private.perform_operation(uuid,text,uuid,uuid,integer,text) to authenticated;

create or replace function public.inventory_operation(
  p_request uuid,p_action text,p_subject uuid,p_related uuid default null,
  p_delta integer default null,p_reason text default null
) returns uuid language sql security invoker set search_path=''
as $$
  select inventory_private.perform_operation(p_request,p_action,p_subject,p_related,p_delta,p_reason);
$$;
revoke all on function public.inventory_operation(uuid,text,uuid,uuid,integer,text)
  from public,anon,authenticated,service_role;
grant execute on function public.inventory_operation(uuid,text,uuid,uuid,integer,text) to authenticated;

-- ============================================================
-- Inventarios · fase 1C: altas y edición con control de versión.
-- ============================================================
alter table public.inventory_assets add column if not exists revision bigint not null default 1 check (revision>0);
alter table public.inventory_people add column if not exists revision bigint not null default 1 check (revision>0);
alter table public.inventory_locations add column if not exists revision bigint not null default 1 check (revision>0);
alter table public.inventory_products add column if not exists revision bigint not null default 1 check (revision>0);

-- Metadata only: do not replicate employee names or other field values in the
-- audit. Payload hash enables an identical retry without storing its contents.
create table if not exists public.inventory_record_audit (
  request_id uuid primary key,
  actor_id uuid not null,
  entity text not null check (entity in ('asset','person','location','product')),
  record_id uuid not null,
  previous_revision bigint not null check (previous_revision>=0),
  new_revision bigint not null check (new_revision=previous_revision+1),
  changed_fields text[] not null,
  payload_hash text not null check (payload_hash ~ '^[0-9a-f]{64}$'),
  occurred_at timestamptz not null default clock_timestamp()
);
-- Phase 2I: source provenance for individually confirmed catalog additions.
alter table public.inventory_record_audit add column if not exists import_source_key text;
alter table public.inventory_record_audit add column if not exists import_source_row integer;
alter table public.inventory_record_audit add column if not exists import_part_hash text;
alter table public.inventory_record_audit drop constraint if exists inventory_record_product_source_check;
alter table public.inventory_record_audit add constraint inventory_record_product_source_check check (
  (import_source_key is null and import_source_row is null and import_part_hash is null)
  or (entity='product' and previous_revision=0 and new_revision=1
    and import_source_key is not null and import_source_key in ('IMPRESORA.XLSX|CABLE ALIMENTACION DC','IMPRESORA.XLSX|CABLE DE LINEA','IMPRESORA.XLSX|CABLE TRANSF DATOS','IMPRESORA.XLSX|ADAPTADOR BASE')
    and import_source_row is not null and import_source_row between 3 and 10002
    and import_part_hash is not null and import_part_hash ~ '^[0-9a-f]{64}$')
);
-- Phase 4I: documented final retirement without deleting or anonymizing history.
alter table public.inventory_record_audit add column if not exists retirement_reason text;
alter table public.inventory_record_audit add column if not exists retirement_previous_state text;
alter table public.inventory_record_audit drop constraint if exists inventory_record_retirement_check;
alter table public.inventory_record_audit add constraint inventory_record_retirement_check check (
  (retirement_reason is null and retirement_previous_state is null)
  or (retirement_reason is not null and retirement_reason in ('obsolete','irreparable','lease_end','other_approved')
      and retirement_previous_state is not null and retirement_previous_state in ('unknown','operational','repair','in_storage','warranty','damaged','return_to_puebla')
      and entity='asset' and previous_revision>=1 and changed_fields=array['operational_state']::text[]
      and import_source_key is null and import_source_row is null and import_part_hash is null)
);
-- Phase 4J: typed provenance of existing-asset location changes.
alter table public.inventory_record_audit add column if not exists transfer_reason text;
alter table public.inventory_record_audit add column if not exists transfer_from_id uuid references public.inventory_locations(id) on delete restrict;
alter table public.inventory_record_audit add column if not exists transfer_to_id uuid references public.inventory_locations(id) on delete restrict;
alter table public.inventory_record_audit drop constraint if exists inventory_record_transfer_check;
alter table public.inventory_record_audit add constraint inventory_record_transfer_check check (
  (transfer_reason is null and transfer_from_id is null and transfer_to_id is null)
  or (entity='asset' and previous_revision>=1 and changed_fields=array['location_id']::text[]
    and import_source_key is null and import_source_row is null and import_part_hash is null
    and retirement_reason is null and retirement_previous_state is null
    and transfer_reason is not null and transfer_from_id is distinct from transfer_to_id
    and ((transfer_reason='relocation' and transfer_from_id is not null and transfer_to_id is not null)
      or (transfer_reason='register' and transfer_from_id is null and transfer_to_id is not null)
      or transfer_reason='correction'))
);
create index if not exists inventory_record_transfer_history_idx on public.inventory_record_audit(record_id,new_revision desc) where transfer_reason is not null;
create unique index if not exists inventory_record_retired_once_idx on public.inventory_record_audit(record_id) where retirement_reason is not null;
create index if not exists inventory_record_import_part_idx on public.inventory_record_audit(import_part_hash) where import_part_hash is not null;
create index if not exists inventory_record_audit_lookup_idx on public.inventory_record_audit(entity,record_id,occurred_at desc);
alter table public.inventory_record_audit enable row level security;
revoke all on public.inventory_record_audit from public,anon,authenticated,service_role;
drop policy if exists inventory_record_audit_read on public.inventory_record_audit;
create policy inventory_record_audit_read on public.inventory_record_audit for select to authenticated
  using ((select public.is_super_admin()) or (select public.is_it()));
-- Keep the request fingerprint out of the Data API read surface.
grant select(request_id,actor_id,entity,record_id,previous_revision,new_revision,changed_fields,occurred_at,import_source_key,import_source_row,retirement_reason,retirement_previous_state,transfer_reason,transfer_from_id,transfer_to_id)
  on public.inventory_record_audit to authenticated;

create or replace function inventory_private.save_record(
  p_request uuid,p_entity text,p_id uuid,p_expected bigint,p_fields jsonb
) returns bigint
language plpgsql security definer set search_path=''
as $inventory_save$
declare
  v_actor uuid:=auth.uid();
  v_table text;
  v_allowed text[];
  v_required text[];
  v_key text;
  v_val jsonb;
  v_old jsonb;
  v_next jsonb;
  v_hash text;
  v_audit public.inventory_record_audit%rowtype;
  v_revision bigint;
  v_changes text[];
  v_columns text;
  v_values text;
  v_sim_ids jsonb:='{}'::jsonb;
  v_payload jsonb:=p_fields;
begin
  if v_actor is null or not (public.is_super_admin() or public.is_it()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  case p_entity
    when 'asset' then
      v_table:='inventory_assets';
      v_allowed:=array['category_code','location_id','asset_tag','serial_number','brand','model','model_number','device_name','ip_address','operational_state'];
      v_required:=array['category_code','operational_state'];
    when 'person' then
      v_table:='inventory_people';v_allowed:=array['display_name','employee_code','company'];v_required:=array['display_name'];
    when 'location' then
      v_table:='inventory_locations';v_allowed:=array['name'];v_required:=array['name'];
    when 'product' then
      v_table:='inventory_products';v_allowed:=array['category_code','label','part_number'];v_required:=array['category_code','label'];
    else raise exception using errcode='22023',message='Entidad inválida';
  end case;
  if p_entity in ('location','product') and not public.is_admin() then
    raise exception using errcode='42501',message='Catálogos reservados a administradores';
  end if;
  if p_request is null or p_id is null or p_expected is null or p_expected<0
     or p_fields is null or jsonb_typeof(p_fields)<>'object' or p_fields='{}'::jsonb
     or octet_length(p_fields::text)>8192 then
    raise exception using errcode='22023',message='Solicitud inválida';
  end if;
  -- SIM creation only. Keep the full payload for idempotent retries and
  -- exclude identifiers from the dynamic inventory_assets column list.
  if p_entity='asset' and p_expected=0 and p_fields->>'category_code'='sim' then
    foreach v_key in array array['iccid','chip_code','phone_number','notes'] loop
      if not (p_fields ? v_key) then continue; end if;
      v_val:=p_fields->v_key;
      if jsonb_typeof(v_val)<>'string' or btrim(p_fields->>v_key)=''
         or btrim(p_fields->>v_key)<>p_fields->>v_key or (p_fields->>v_key) ~ '[[:cntrl:]]'
         or (v_key='phone_number' and (p_fields->>v_key) !~ '^[+]?[0-9]{7,15}$')
         or (v_key='notes' and char_length(p_fields->>v_key)>500)
         or (v_key='iccid' and (p_fields->>v_key) !~ '^[0-9]{18,22}$')
         or (v_key='chip_code' and (p_fields->>v_key) !~ '^[0-9]{9}[A-Za-z]?$') then
        raise exception using errcode='22023',message='Identificador de SIM inválido';
      end if;
      v_sim_ids:=v_sim_ids||jsonb_build_object(v_key,v_val);
      p_fields:=p_fields-v_key;
    end loop;
  end if;
  for v_key,v_val in select key,value from pg_catalog.jsonb_each(p_fields) loop
    if not (v_key=any(v_allowed)) or jsonb_typeof(v_val) not in ('string','null')
       or (jsonb_typeof(v_val)='string' and (v_val#>>'{}'='' or v_val#>>'{}'<>btrim(v_val#>>'{}')))
       or (v_key=any(v_required) and v_val='null'::jsonb) then
      raise exception using errcode='22023',message='Campo inválido o no permitido';
    end if;
    if v_key='ip_address' and v_val<>'null'::jsonb then
      if (v_val#>>'{}') !~ '^((25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])$' then
        raise exception using errcode='22023',message='Dirección IP inválida';
      end if;
    end if;
  end loop;
  if p_expected=0 then
    foreach v_key in array v_required loop
      if not (p_fields ? v_key) then raise exception using errcode='22023',message='Falta campo obligatorio'; end if;
    end loop;
  end if;
  -- Serialize identity-changing manual asset writes with import confirmation.
  if p_entity='asset' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-asset-import-v1',0));
  elsif p_entity='product' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-product-import-v1',0));
  end if;
  v_hash:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_payload::text,'UTF8')),'hex');
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-record:'||p_request::text,0));
  select * into v_audit from public.inventory_record_audit where request_id=p_request;
  if found then
    if v_audit.actor_id=v_actor and v_audit.entity=p_entity and v_audit.record_id=p_id
       and v_audit.previous_revision=p_expected and v_audit.payload_hash=v_hash and v_audit.import_source_key is null and v_audit.retirement_reason is null and v_audit.transfer_reason is null then
      return v_audit.new_revision;
    end if;
    raise exception using errcode='22023',message='Identificador de solicitud ya utilizado';
  end if;
  -- Per-record lock also serializes creation of the same UUID. Existing rows
  -- share their row lock with assign/return/link/unlink.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-record-row:'||p_entity||':'||p_id::text,0));
  execute format('select to_jsonb(t) from public.%I t where id=$1 for update',v_table) into v_old using p_id;
  if (v_old is null and p_expected<>0) or (v_old is not null and (v_old->>'revision')::bigint<>p_expected) then
    raise exception using errcode='40001',message='Registro cambió; vuelve a consultarlo';
  end if;
  v_next:=coalesce(v_old,'{}'::jsonb)||p_fields;
  -- Category is immutable after creation: links and stock depend on it.
  if p_entity in ('asset','product') then
    if v_old is not null and v_old->>'category_code' is distinct from v_next->>'category_code' then
      raise exception using errcode='22023',message='No se permite reclasificar un registro existente';
    end if;
    if not exists(select 1 from public.inventory_categories where code=v_next->>'category_code' and active) then
      raise exception 'Categoría no disponible';
    end if;
  end if;
  if p_entity='asset' and p_fields ? 'ip_address' and p_fields->'ip_address' <> 'null'::jsonb and v_next->>'category_code'<>'printer' then
    raise exception using errcode='22023',message='La dirección IP solo aplica a impresoras';
  end if;
  if p_entity='asset' then
    if v_old is not null and p_fields ? 'location_id' then
      raise exception using errcode='22023',message='Cambia la ubicación mediante el flujo auditado';
    end if;
    if v_old is null and v_next->>'location_id' is not null and not exists(
      select 1 from public.inventory_locations where id=(v_next->>'location_id')::uuid and active
    ) then raise exception 'Ubicación no disponible'; end if;
    if v_next->>'operational_state'='retired' or v_old->>'operational_state'='retired' then
      raise exception using errcode='22023',message='La baja requiere el flujo controlado; los activos retirados son de solo lectura';
    end if;
  end if;
  -- Reserva del espacio de folios automáticos: solo la categoría que lo posee
  -- puede usar su prefijo y un folio generado no se reemplaza en ediciones.
  if p_entity='asset' and p_fields ? 'asset_tag' then
    if (p_fields->>'asset_tag') ~* '^(ACC|BAT|CAR)-[0-9]{6,10}$' then
      if (upper(left(p_fields->>'asset_tag',3))='ACC' and v_next->>'category_code'<>'accessory')
         or (upper(left(p_fields->>'asset_tag',3))='BAT' and v_next->>'category_code'<>'battery')
         or (upper(left(p_fields->>'asset_tag',3))='CAR' and v_next->>'category_code'<>'charger') then
        raise exception using errcode='22023',message='El prefijo del folio no corresponde a la categoría';
      end if;
    end if;
    if p_expected>0 and v_next->>'category_code' in ('accessory','battery','charger')
       and (p_fields->>'asset_tag') is distinct from (v_old->>'asset_tag') then
      raise exception using errcode='22023',message='El folio automático no se puede modificar';
    end if;
  end if;
  -- El folio definitivo de estas categorías lo asigna el servidor dentro de
  -- la misma transacción. La vista previa del cliente nunca es autoritativa.
  if p_entity='asset' and p_expected=0 and (p_fields->>'category_code') in ('accessory','battery','charger') then
    p_fields:=p_fields-'asset_tag';
    if p_fields->>'category_code'='accessory' then
      p_fields:=p_fields||jsonb_build_object('asset_tag','ACC-'||lpad(nextval('inventory_private.folio_accessory_seq')::text,6,'0'));
    elsif p_fields->>'category_code'='battery' then
      p_fields:=p_fields||jsonb_build_object('asset_tag','BAT-'||lpad(nextval('inventory_private.folio_battery_seq')::text,6,'0'));
    else
      p_fields:=p_fields||jsonb_build_object('asset_tag','CAR-'||lpad(nextval('inventory_private.folio_charger_seq')::text,6,'0'));
    end if;
    v_next:=coalesce(v_old,'{}'::jsonb)||p_fields;
  end if;
  -- The dynamic table is selected only from hard-coded branches. Columns
  -- come exclusively from the whitelist validated above; values are bound.
  select array_agg(key order by key) into v_changes
    from pg_catalog.jsonb_each(p_fields)
    where v_old is null or value is distinct from (v_old->key);
  if v_changes is null then raise exception using errcode='22023',message='No hay cambios'; end if;
  v_revision:=p_expected+1;
  if v_old is null then
    select string_agg(format('%I',key),',' order by key),
           string_agg(format('r.%I',key),',' order by key)
      into v_columns,v_values from pg_catalog.jsonb_each(p_fields);
    execute format('insert into public.%I(id,revision,%s) select $1,$2,%s from pg_catalog.jsonb_populate_record(null::public.%I,$3) r',
      v_table,v_columns,v_values,v_table) using p_id,v_revision,p_fields;
  else
    select string_agg(format('%I=r.%I',key,key),',' order by key)
      into v_columns from pg_catalog.jsonb_each(p_fields);
    execute format('update public.%I t set revision=$2,%s from pg_catalog.jsonb_populate_record(null::public.%I,$3) r where t.id=$1',
      v_table,v_columns,v_table) using p_id,v_revision,p_fields;
  end if;
  if v_sim_ids<>'{}'::jsonb then
    insert into public.inventory_identifiers(asset_id,kind,value)
      select p_id,key,value from pg_catalog.jsonb_each_text(v_sim_ids);
    v_changes:=v_changes||array(select 'identifier.'||key from pg_catalog.jsonb_each(v_sim_ids) order by key);
  end if;
  insert into public.inventory_record_audit(request_id,actor_id,entity,record_id,previous_revision,new_revision,changed_fields,payload_hash)
    values(p_request,v_actor,p_entity,p_id,p_expected,v_revision,v_changes,v_hash);
  return v_revision;
end
$inventory_save$;
revoke all on function inventory_private.save_record(uuid,text,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function inventory_private.save_record(uuid,text,uuid,bigint,jsonb) to authenticated;

create or replace function public.inventory_save_record(
  p_request uuid,p_entity text,p_id uuid,p_expected bigint,p_fields jsonb
) returns bigint language sql security invoker set search_path=''
as $$ select inventory_private.save_record(p_request,p_entity,p_id,p_expected,p_fields); $$;
revoke all on function public.inventory_save_record(uuid,text,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.inventory_save_record(uuid,text,uuid,bigint,jsonb) to authenticated;

-- Vista previa del folio automático. No consume la secuencia: solo informa del
-- siguiente valor probable. La asignación definitiva ocurre en save_record.
create or replace function inventory_private.preview_folio(p_category text)
returns text language plpgsql security definer set search_path=''
as $inventory_preview_folio$
declare v_prefix text; v_last bigint; v_called boolean; v_next bigint;
begin
  if auth.uid() is null or not (public.is_super_admin() or public.is_it()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  if p_category='accessory' then
    v_prefix:='ACC';select last_value,is_called into v_last,v_called from inventory_private.folio_accessory_seq;
  elsif p_category='battery' then
    v_prefix:='BAT';select last_value,is_called into v_last,v_called from inventory_private.folio_battery_seq;
  elsif p_category='charger' then
    v_prefix:='CAR';select last_value,is_called into v_last,v_called from inventory_private.folio_charger_seq;
  else
    raise exception using errcode='22023',message='Categoría de folio inválida';
  end if;
  v_next:=case when v_called then v_last+1 else v_last end;
  return v_prefix||'-'||lpad(v_next::text,6,'0');
end
$inventory_preview_folio$;
revoke all on function inventory_private.preview_folio(text) from public,anon,authenticated,service_role;
grant execute on function inventory_private.preview_folio(text) to authenticated;

create or replace function public.inventory_folio_preview(p_category text)
returns text language sql security invoker set search_path=''
as $$ select inventory_private.preview_folio(p_category); $$;
revoke all on function public.inventory_folio_preview(text) from public,anon,authenticated,service_role;
grant execute on function public.inventory_folio_preview(text) to authenticated;

-- Safe catalog deletion: only unused products or locations; audit row persists.
create or replace function inventory_private.delete_catalog_record(
  p_request uuid,p_entity text,p_id uuid,p_expected bigint
) returns bigint language plpgsql security definer set search_path=''
as $delete_catalog$
declare
  v_actor uuid:=auth.uid();
  v_table text;
  v_old jsonb;
  v_prior public.inventory_record_audit%rowtype;
  v_hash text;
  v_rows integer;
begin
  if v_actor is null or not (public.is_super_admin() or (public.is_it() and public.is_admin())) then
    raise exception using errcode='42501',message='Eliminación de catálogo reservada a administradores autorizados';
  end if;
  if p_entity is null or p_entity not in ('product','location') or p_request is null or p_id is null
     or p_expected is null or p_expected<1 or p_expected>=9007199254740991 then
    raise exception using errcode='22023',message='Solicitud de eliminación inválida';
  end if;
  v_table:=case p_entity when 'product' then 'inventory_products' else 'inventory_locations' end;
  v_hash:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('delete-catalog:'||p_entity||':'||p_id::text||':'||p_expected::text,'UTF8')),'hex');
  if p_entity='product' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-product-import-v1',0));
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-record:'||p_request::text,0));
  select * into v_prior from public.inventory_record_audit where request_id=p_request;
  if found then
    if v_prior.actor_id=v_actor and v_prior.entity=p_entity and v_prior.record_id=p_id
       and v_prior.previous_revision=p_expected and v_prior.new_revision=p_expected+1 and v_prior.payload_hash=v_hash
       and v_prior.changed_fields=array['_deleted']::text[] and v_prior.import_source_key is null
       and v_prior.retirement_reason is null and v_prior.transfer_reason is null then
      return v_prior.new_revision;
    end if;
    raise exception using errcode='22023',message='Identificador de solicitud ya utilizado';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-record-row:'||p_entity||':'||p_id::text,0));
  execute format('select to_jsonb(t) from public.%I t where id=$1 for update',v_table) into v_old using p_id;
  if v_old is null or (v_old->>'revision')::bigint<>p_expected then
    raise exception using errcode='40001',message='Registro cambió; vuelve a consultarlo';
  end if;
  if p_entity='product' then
    if exists(select 1 from public.inventory_stock where product_id=p_id)
       or exists(select 1 from public.inventory_stock_transfers where product_id=p_id) then
      raise exception using errcode='22023',message='El producto tiene existencias o movimientos; no se puede eliminar';
    end if;
  else
    if exists(select 1 from public.inventory_assets where location_id=p_id)
       or exists(select 1 from public.inventory_stock where location_id=p_id)
       or exists(select 1 from public.inventory_group_transfers where from_id=p_id or to_id=p_id)
       or exists(select 1 from public.inventory_record_audit where transfer_from_id=p_id or transfer_to_id=p_id) then
      raise exception using errcode='22023',message='La ubicación tiene activos, existencias o historial relacionado; no se puede eliminar';
    end if;
  end if;
  execute format('delete from public.%I where id=$1 and revision=$2',v_table) using p_id,p_expected;
  get diagnostics v_rows = row_count;
  if v_rows<>1 then raise exception using errcode='40001',message='Registro cambió; vuelve a consultarlo'; end if;
  insert into public.inventory_record_audit(request_id,actor_id,entity,record_id,previous_revision,new_revision,changed_fields,payload_hash)
    values(p_request,v_actor,p_entity,p_id,p_expected,p_expected+1,array['_deleted']::text[],v_hash);
  return p_expected+1;
end
$delete_catalog$;
revoke all on function inventory_private.delete_catalog_record(uuid,text,uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function inventory_private.delete_catalog_record(uuid,text,uuid,bigint) to authenticated;
create or replace function public.inventory_delete_catalog_record(
  p_request uuid,p_entity text,p_id uuid,p_expected bigint
) returns bigint language sql security invoker set search_path=''
as $delete_catalog_wrapper$ select inventory_private.delete_catalog_record(p_request,p_entity,p_id,p_expected); $delete_catalog_wrapper$;
revoke all on function public.inventory_delete_catalog_record(uuid,text,uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function public.inventory_delete_catalog_record(uuid,text,uuid,bigint) to authenticated;

-- Dedicated retirement boundary. No generic state edit can bypass this path.
create or replace function inventory_private.retire_asset(
  p_request uuid,p_asset uuid,p_expected bigint,p_reason text
) returns bigint language plpgsql security definer set search_path=''
as $retire_asset$
declare
  v_actor uuid:=auth.uid();
  v_asset public.inventory_assets%rowtype;
  v_prior public.inventory_record_audit%rowtype;
  v_hash text;
begin
  if v_actor is null or not (public.is_super_admin() or (public.is_it() and public.is_admin())) then
    raise exception using errcode='42501',message='Bajas reservadas a administradores autorizados';
  end if;
  if p_request is null or p_asset is null or p_expected is null or p_expected<1 or p_expected>=9007199254740991
    or p_reason is null or p_reason not in ('obsolete','irreparable','lease_end','other_approved') then
    raise exception using errcode='22023',message='Solicitud de baja inválida';
  end if;
  v_hash:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('retire-asset:'||p_reason,'UTF8')),'hex');
  -- Same order as save_record/confirm_import; row lock serializes custody and links.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-asset-import-v1',0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-record:'||p_request::text,0));
  select * into v_prior from public.inventory_record_audit where request_id=p_request;
  if found then
    if v_prior.actor_id=v_actor and v_prior.entity='asset' and v_prior.record_id=p_asset
      and v_prior.previous_revision=p_expected and v_prior.payload_hash=v_hash and v_prior.retirement_reason=p_reason then
      return v_prior.new_revision;
    end if;
    raise exception using errcode='22023',message='Identificador de solicitud ya utilizado';
  end if;
  select * into v_asset from public.inventory_assets where id=p_asset for update;
  if not found or v_asset.revision<>p_expected then
    raise exception using errcode='40001',message='Registro cambió; vuelve a consultarlo';
  end if;
  if v_asset.operational_state not in ('unknown','operational','repair','in_storage','warranty','damaged','return_to_puebla') then
    raise exception using errcode='22023',message='Activo retirado o extraviado; requiere revisión separada';
  end if;
  if exists(select 1 from public.inventory_assignments where asset_id=p_asset and returned_at is null)
    or exists(select 1 from public.inventory_asset_links where (parent_asset_id=p_asset or child_asset_id=p_asset) and unlinked_at is null) then
    raise exception using errcode='22023',message='Devuelve y desvincula el activo antes de retirarlo';
  end if;
  update public.inventory_assets set operational_state='retired',revision=revision+1 where id=p_asset;
  insert into public.inventory_record_audit(request_id,actor_id,entity,record_id,previous_revision,new_revision,changed_fields,payload_hash,retirement_reason,retirement_previous_state)
    values(p_request,v_actor,'asset',p_asset,p_expected,p_expected+1,array['operational_state'],v_hash,p_reason,v_asset.operational_state);
  return p_expected+1;
end
$retire_asset$;
revoke all on function inventory_private.retire_asset(uuid,uuid,bigint,text) from public,anon,authenticated,service_role;
grant execute on function inventory_private.retire_asset(uuid,uuid,bigint,text) to authenticated;
create or replace function public.inventory_retire_asset(p_request uuid,p_asset uuid,p_expected bigint,p_reason text)
returns bigint language sql security invoker set search_path=''
as $retire_wrapper$ select inventory_private.retire_asset(p_request,p_asset,p_expected,p_reason); $retire_wrapper$;
revoke all on function public.inventory_retire_asset(uuid,uuid,bigint,text) from public,anon,authenticated,service_role;
grant execute on function public.inventory_retire_asset(uuid,uuid,bigint,text) to authenticated;

-- Individual location change. Keep physical state and all custody unchanged.
create or replace function inventory_private.transfer_asset(
  p_request uuid,p_asset uuid,p_expected bigint,p_from uuid,p_to uuid,p_reason text
) returns bigint language plpgsql security definer set search_path=''
as $transfer_asset$
declare
  v_actor uuid:=auth.uid();
  v_asset public.inventory_assets%rowtype;
  v_prior public.inventory_record_audit%rowtype;
  v_hash text;
begin
  if v_actor is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  if p_request is null or p_asset is null or p_expected is null or p_expected<1 or p_expected>=9007199254740991
    or p_reason is null or p_reason not in ('relocation','register','correction')
    or p_from is not distinct from p_to
    or (p_reason='relocation' and (p_from is null or p_to is null))
    or (p_reason='register' and (p_from is not null or p_to is null)) then
    raise exception using errcode='22023',message='Origen, destino o motivo inválido';
  end if;
  v_hash:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('transfer-asset:'||jsonb_build_array(p_from,p_to,p_reason)::text,'UTF8')),'hex');
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-asset-import-v1',0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-record:'||p_request::text,0));
  select * into v_prior from public.inventory_record_audit where request_id=p_request;
  if found then
    if v_prior.actor_id=v_actor and v_prior.entity='asset' and v_prior.record_id=p_asset
      and v_prior.previous_revision=p_expected and v_prior.payload_hash=v_hash and v_prior.transfer_reason=p_reason
      and v_prior.transfer_from_id is not distinct from p_from and v_prior.transfer_to_id is not distinct from p_to then
      return v_prior.new_revision;
    end if;
    raise exception using errcode='22023',message='Identificador de solicitud ya utilizado';
  end if;
  select * into v_asset from public.inventory_assets where id=p_asset for update;
  if not found or v_asset.revision<>p_expected or v_asset.location_id is distinct from p_from then
    raise exception using errcode='40001',message='Revisión u origen cambió; vuelve a consultar';
  end if;
  if v_asset.operational_state not in ('unknown','operational','repair','in_storage','warranty','damaged','return_to_puebla') then
    raise exception using errcode='22023',message='Activo retirado o extraviado; requiere revisión separada';
  end if;
  if exists(select 1 from public.inventory_assignments where asset_id=p_asset and returned_at is null)
    or exists(select 1 from public.inventory_asset_links where (parent_asset_id=p_asset or child_asset_id=p_asset) and unlinked_at is null) then
    raise exception using errcode='22023',message='Devuelve y desvincula el activo antes de cambiar su ubicación';
  end if;
  if p_to is not null then
    perform id from public.inventory_locations where id=p_to and active for share;
    if not found then raise exception using errcode='22023',message='Destino inexistente o inactivo'; end if;
  end if;
  update public.inventory_assets set location_id=p_to,revision=revision+1 where id=p_asset;
  insert into public.inventory_record_audit(request_id,actor_id,entity,record_id,previous_revision,new_revision,changed_fields,payload_hash,transfer_reason,transfer_from_id,transfer_to_id)
    values(p_request,v_actor,'asset',p_asset,p_expected,p_expected+1,array['location_id'],v_hash,p_reason,p_from,p_to);
  return p_expected+1;
end
$transfer_asset$;
revoke all on function inventory_private.transfer_asset(uuid,uuid,bigint,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function inventory_private.transfer_asset(uuid,uuid,bigint,uuid,uuid,text) to authenticated;
create or replace function public.inventory_transfer_asset(p_request uuid,p_asset uuid,p_expected bigint,p_from uuid,p_to uuid,p_reason text)
returns bigint language sql security invoker set search_path=''
as $transfer_wrapper$ select inventory_private.transfer_asset(p_request,p_asset,p_expected,p_from,p_to,p_reason); $transfer_wrapper$;
revoke all on function public.inventory_transfer_asset(uuid,uuid,bigint,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.inventory_transfer_asset(uuid,uuid,bigint,uuid,uuid,text) to authenticated;

-- Fase 4M: one immutable group request and one location audit per member.
create table if not exists public.inventory_group_transfers (
  request_id uuid primary key,
  actor_id uuid not null,
  parent_asset_id uuid not null references public.inventory_assets(id) on delete restrict,
  from_id uuid not null references public.inventory_locations(id) on delete restrict,
  to_id uuid not null references public.inventory_locations(id) on delete restrict,
  members jsonb not null check (jsonb_typeof(members)='array' and jsonb_array_length(members) between 2 and 51),
  occurred_at timestamptz not null default clock_timestamp(),
  check (from_id<>to_id)
);
alter table public.inventory_group_transfers enable row level security;
revoke all on public.inventory_group_transfers from public,anon,authenticated,service_role;
drop policy if exists inventory_group_transfer_read on public.inventory_group_transfers;
create policy inventory_group_transfer_read on public.inventory_group_transfers for select to authenticated
  using ((select public.is_super_admin()) or (select public.is_it()));
grant select on public.inventory_group_transfers to authenticated;
alter table public.inventory_record_audit add column if not exists group_transfer_id uuid
  references public.inventory_group_transfers(request_id) on delete restrict;
alter table public.inventory_record_audit drop constraint if exists inventory_record_group_transfer_check;
alter table public.inventory_record_audit add constraint inventory_record_group_transfer_check
  check (group_transfer_id is null or (entity='asset' and transfer_reason is not null and transfer_reason='relocation'));
create unique index if not exists inventory_record_group_member_idx
  on public.inventory_record_audit(group_transfer_id,record_id) where group_transfer_id is not null;
grant select(group_transfer_id) on public.inventory_record_audit to authenticated;

-- Exact UUID history; current location labels are a convenience, not snapshots.
create or replace function public.inventory_transfer_history(p_asset uuid,p_before_revision bigint default null)
returns jsonb language plpgsql stable security invoker set search_path=''
as $transfer_history$
declare v_data jsonb;
begin
  if auth.uid() is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  if p_asset is null or (p_before_revision is not null and (p_before_revision<2 or p_before_revision>9007199254740991)) then
    raise exception using errcode='22023',message='Consulta inválida';
  end if;
  if not exists(select 1 from public.inventory_assets where id=p_asset) then
    raise exception using errcode='22023',message='Activo no disponible';
  end if;
  with candidates as (
    select r.request_id,r.record_id,r.previous_revision,r.new_revision,r.occurred_at,r.actor_id,
      r.transfer_reason as reason,r.transfer_from_id as from_id,r.transfer_to_id as to_id,r.group_transfer_id,
      f.name as from_name,t.name as to_name
    from public.inventory_record_audit r
    left join public.inventory_locations f on f.id=r.transfer_from_id
    left join public.inventory_locations t on t.id=r.transfer_to_id
    where r.entity='asset' and r.record_id=p_asset and r.transfer_reason is not null
      and (p_before_revision is null or r.new_revision<p_before_revision)
    order by r.new_revision desc limit 26
  ), page as (select * from candidates order by new_revision desc limit 25)
  select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(p) order by p.new_revision desc) from page p),'[]'::jsonb),
    'more',(select count(*)>25 from candidates)) into v_data;
  return v_data;
end
$transfer_history$;
revoke all on function public.inventory_transfer_history(uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function public.inventory_transfer_history(uuid,bigint) to authenticated;

-- ============================================================
-- Inventarios · fase 1D: identificadores y alta de existencias.
-- ============================================================
alter table public.inventory_record_audit drop constraint if exists inventory_record_audit_entity_check;
alter table public.inventory_record_audit add constraint inventory_record_audit_entity_check
  check (entity in ('asset','person','location','product','stock'));

-- Exact identifiers, never inferred from numeric Excel cells. IMEI1 and IMEI2
-- share one namespace; phone numbers and part numbers are not unique.
create unique index if not exists inventory_imei_unique_idx
  on public.inventory_identifiers(value) where kind in ('imei1','imei2');
create unique index if not exists inventory_iccid_unique_idx
  on public.inventory_identifiers(value) where kind='iccid';

create or replace function inventory_private.save_identifiers(
  p_request uuid,p_asset uuid,p_expected bigint,p_fields jsonb
) returns bigint language plpgsql security definer set search_path=''
as $inventory_ids$
declare
  v_actor uuid:=auth.uid();
  v_asset public.inventory_assets%rowtype;
  v_prior public.inventory_record_audit%rowtype;
  v_hash text;
  v_key text;
  v_val jsonb;
  v_before text;
  v_after text;
  v_changes text[]:='{}'::text[];
begin
  if v_actor is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  if p_request is null or p_asset is null or p_expected is null or p_expected<1
    or p_fields is null or jsonb_typeof(p_fields)<>'object' or p_fields='{}'::jsonb
    or octet_length(p_fields::text)>4096 then
    raise exception using errcode='22023',message='Solicitud inválida';
  end if;
  for v_key,v_val in select key,value from pg_catalog.jsonb_each(p_fields) loop
    if v_key not in ('imei1','imei2','iccid','chip_code','phone_number','part_number','notes')
      or jsonb_typeof(v_val) not in ('string','null') then
      raise exception using errcode='22023',message='Identificador inválido';
    end if;
    if v_val='null'::jsonb then continue; end if;
    v_after:=v_val#>>'{}';
    if char_length(v_after) not between 1 and (case when v_key='notes' then 500 else 180 end) or btrim(v_after)<>v_after
      or v_after ~ '[[:cntrl:]]'
      or (v_key in ('imei1','imei2') and v_after !~ '^[0-9]{15}$')
      or (v_key='iccid' and v_after !~ '^[0-9]{18,22}$')
      or (v_key='chip_code' and v_after !~ '^[0-9]{9}[A-Za-z]?$')
      or (v_key='phone_number' and v_after !~ '^[+]?[0-9]{7,15}$') then
      raise exception using errcode='22023',message='Formato de identificador inválido';
    end if;
  end loop;
  v_hash:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('identifiers:'||p_fields::text,'UTF8')),'hex');
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-record:'||p_request::text,0));
  select * into v_prior from public.inventory_record_audit where request_id=p_request;
  if found then
    if v_prior.actor_id=v_actor and v_prior.entity='asset' and v_prior.record_id=p_asset
       and v_prior.previous_revision=p_expected and v_prior.payload_hash=v_hash then return v_prior.new_revision; end if;
    raise exception using errcode='22023',message='Identificador de solicitud ya utilizado';
  end if;
  select * into v_asset from public.inventory_assets where id=p_asset for update;
  if not found or v_asset.revision<>p_expected then
    raise exception using errcode='40001',message='Registro cambió; vuelve a consultarlo';
  end if;
  if v_asset.operational_state='retired' then
    raise exception using errcode='22023',message='Los activos retirados son de solo lectura';
  end if;
  for v_key,v_val in select key,value from pg_catalog.jsonb_each(p_fields) order by key loop
    if (v_key in ('imei1','imei2') and v_asset.category_code not in ('scanner','phone','tablet'))
       or (v_key in ('iccid','chip_code','phone_number') and v_asset.category_code<>'sim')
       or (v_key='part_number' and v_asset.category_code='computer') then
      raise exception using errcode='22023',message='Identificador no corresponde a la categoría';
    end if;
    select value into v_before from public.inventory_identifiers where asset_id=p_asset and kind=v_key;
    v_after:=v_val#>>'{}';
    if v_before is distinct from v_after then
      v_changes:=array_append(v_changes,'identifier.'||v_key);
    end if;
  end loop;
  if cardinality(v_changes)=0 then raise exception using errcode='22023',message='No hay cambios'; end if;
  -- Remove changed slots first, permitting an atomic swap of the IMEI slots.
  delete from public.inventory_identifiers i
    where i.asset_id=p_asset and ('identifier.'||i.kind)=any(v_changes);
  for v_key,v_val in select key,value from pg_catalog.jsonb_each(p_fields) order by key loop
    if ('identifier.'||v_key)=any(v_changes) and v_val<>'null'::jsonb then
      insert into public.inventory_identifiers(asset_id,kind,value) values(p_asset,v_key,v_val#>>'{}');
    end if;
  end loop;
  update public.inventory_assets set revision=revision+1 where id=p_asset;
  insert into public.inventory_record_audit(request_id,actor_id,entity,record_id,previous_revision,new_revision,changed_fields,payload_hash)
    values(p_request,v_actor,'asset',p_asset,p_expected,p_expected+1,v_changes,v_hash);
  return p_expected+1;
end
$inventory_ids$;
revoke all on function inventory_private.save_identifiers(uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function inventory_private.save_identifiers(uuid,uuid,bigint,jsonb) to authenticated;
create or replace function public.inventory_save_identifiers(p_request uuid,p_asset uuid,p_expected bigint,p_fields jsonb)
returns bigint language sql security invoker set search_path=''
as $$ select inventory_private.save_identifiers(p_request,p_asset,p_expected,p_fields); $$;
revoke all on function public.inventory_save_identifiers(uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.inventory_save_identifiers(uuid,uuid,bigint,jsonb) to authenticated;

create or replace function inventory_private.create_stock(
  p_request uuid,p_stock uuid,p_product uuid,p_location uuid
) returns uuid language plpgsql security definer set search_path=''
as $inventory_create_stock$
declare
  v_actor uuid:=auth.uid();
  v_prior public.inventory_record_audit%rowtype;
  v_hash text;
begin
  if v_actor is null or not (public.is_super_admin() or (public.is_it() and public.is_admin())) then
    raise exception using errcode='42501',message='Alta de existencias reservada a administradores autorizados';
  end if;
  if p_request is null or p_stock is null or p_product is null or p_location is null then
    raise exception using errcode='22023',message='Solicitud inválida';
  end if;
  v_hash:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('stock:'||p_product::text||':'||p_location::text,'UTF8')),'hex');
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-record:'||p_request::text,0));
  select * into v_prior from public.inventory_record_audit where request_id=p_request;
  if found then
    if v_prior.actor_id=v_actor and v_prior.entity='stock' and v_prior.record_id=p_stock
      and v_prior.previous_revision=0 and v_prior.payload_hash=v_hash then return p_stock; end if;
    raise exception using errcode='22023',message='Identificador de solicitud ya utilizado';
  end if;
  perform id from public.inventory_products where id=p_product and active for share;
  if not found then raise exception 'Producto no disponible'; end if;
  perform id from public.inventory_locations where id=p_location and active for share;
  if not found then raise exception 'Ubicación no disponible'; end if;
  -- A newly registered stock row always starts at zero. All opening balances
  -- must be recorded separately through an audited receipt or adjustment.
  insert into public.inventory_stock(id,product_id,location_id,quantity) values(p_stock,p_product,p_location,0);
  insert into public.inventory_record_audit(request_id,actor_id,entity,record_id,previous_revision,new_revision,changed_fields,payload_hash)
    values(p_request,v_actor,'stock',p_stock,0,1,array['product_id','location_id'],v_hash);
  return p_stock;
end
$inventory_create_stock$;
revoke all on function inventory_private.create_stock(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function inventory_private.create_stock(uuid,uuid,uuid,uuid) to authenticated;
create or replace function public.inventory_create_stock(p_request uuid,p_stock uuid,p_product uuid,p_location uuid)
returns uuid language sql security invoker set search_path=''
as $$ select inventory_private.create_stock(p_request,p_stock,p_product,p_location); $$;
revoke all on function public.inventory_create_stock(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.inventory_create_stock(uuid,uuid,uuid,uuid) to authenticated;

-- ============================================================
-- Inventarios · fase 2B: persistencia de importaciones básicas.
-- Only explicitly confirmed, non-conflicting asset rows; no raw workbooks.
-- ============================================================
create table if not exists public.inventory_imports (
  id uuid primary key,
  actor_id uuid not null,
  row_count integer not null check (row_count between 1 and 100),
  payload_hash text not null check (payload_hash ~ '^[0-9a-f]{64}$'),
  committed_at timestamptz not null default clock_timestamp()
);
create table if not exists public.inventory_import_baselines (
  asset_id uuid not null references public.inventory_assets(id) on delete restrict,
  source_key text not null,
  revision bigint not null check (revision>0),
  fields jsonb not null check (jsonb_typeof(fields)='object'),
  last_import_id uuid not null references public.inventory_imports(id) on delete restrict,
  primary key(asset_id,source_key)
);
create index if not exists inventory_import_baseline_serial_idx
  on public.inventory_import_baselines(lower(btrim(fields->>'serial_number')));
create table if not exists public.inventory_import_rows (
  import_id uuid not null references public.inventory_imports(id) on delete restrict,
  source_key text not null,
  source_row integer not null check(source_row between 1 and 10002),
  asset_id uuid not null references public.inventory_assets(id) on delete restrict,
  action text not null check(action in ('new','match')),
  asset_revision bigint not null check(asset_revision>0),
  baseline_revision bigint not null check(baseline_revision>0),
  applied_fields text[] not null,
  preserved_fields text[] not null,
  resolutions jsonb not null default '{}'::jsonb check (jsonb_typeof(resolutions)='object'),
  primary key(import_id,source_key,source_row),
  unique(import_id,asset_id)
);
do $inventory_import_rls$
declare t text;
begin
  foreach t in array array['inventory_imports','inventory_import_baselines','inventory_import_rows'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
    execute format('drop policy if exists inventory_import_read on public.%I',t);
    execute format('create policy inventory_import_read on public.%I for select to authenticated using ((select public.is_super_admin()) or ((select public.is_it()) and (select public.is_admin())))',t);
  end loop;
end
$inventory_import_rls$;
grant select(id,actor_id,row_count,committed_at) on public.inventory_imports to authenticated;
grant select on public.inventory_import_baselines,public.inventory_import_rows to authenticated;

create or replace function inventory_private.confirm_import(p_batch uuid,p_rows jsonb)
returns uuid language plpgsql security definer set search_path=''
as $inventory_confirm$
declare
  v_actor uuid:=auth.uid();
  v_hash text;
  v_prior public.inventory_imports%rowtype;
  v_item jsonb;
  v_fields jsonb;
  v_asset public.inventory_assets%rowtype;
  v_base public.inventory_import_baselines%rowtype;
  v_base_fields jsonb;
  v_patch jsonb;
  v_local jsonb;
  v_action text;
  v_source text;
  v_category text;
  v_id uuid;
  v_expected bigint;
  v_expected_base bigint;
  v_row integer;
  v_key text;
  v_val jsonb;
  v_text text;
  v_serial text;
  v_tag text;
  v_revision bigint;
  v_preserved text[];
  v_applied text[];
  v_resolutions jsonb;
  v_used_resolutions jsonb;
  v_intake boolean;
begin
  if v_actor is null or not (public.is_super_admin() or (public.is_it() and public.is_admin())) then
    raise exception using errcode='42501',message='Importación reservada a administradores autorizados';
  end if;
  if p_batch is null or p_rows is null or jsonb_typeof(p_rows)<>'array'
     or octet_length(p_rows::text)>524288 then
    raise exception using errcode='22023',message='Lote inválido';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 100 then
    raise exception using errcode='22023',message='El lote debe tener entre 1 y 100 filas';
  end if;
  v_hash:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_rows::text,'UTF8')),'hex');
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-asset-import-v1',0));
  select * into v_prior from public.inventory_imports where id=p_batch;
  if found then
    if v_prior.actor_id=v_actor and v_prior.payload_hash=v_hash then return p_batch; end if;
    raise exception using errcode='22023',message='Identificador de lote ya utilizado';
  end if;
  insert into public.inventory_imports(id,actor_id,row_count,payload_hash)
    values(p_batch,v_actor,jsonb_array_length(p_rows),v_hash);
  for v_item in select value from pg_catalog.jsonb_array_elements(p_rows) loop
    if jsonb_typeof(v_item)<>'object' then raise exception using errcode='22023',message='Fila inválida'; end if;
    if exists(select 1 from pg_catalog.jsonb_object_keys(v_item) k(key)
      where key not in ('action','source_key','source_row','asset_id','expected_revision','expected_baseline_revision','fields','resolutions'))
      or not (v_item ?& array['action','source_key','source_row','asset_id','expected_revision','expected_baseline_revision','fields'])
      or jsonb_typeof(v_item->'action')<>'string' or jsonb_typeof(v_item->'source_key')<>'string'
      or jsonb_typeof(v_item->'asset_id')<>'string' or jsonb_typeof(v_item->'source_row')<>'number'
      or jsonb_typeof(v_item->'expected_revision')<>'number' or jsonb_typeof(v_item->'expected_baseline_revision')<>'number'
      or jsonb_typeof(v_item->'fields')<>'object' then
      raise exception using errcode='22023',message='Campos de fila inválidos';
    end if;
    if (v_item->>'source_row') !~ '^[0-9]+$' or (v_item->>'expected_revision') !~ '^[0-9]+$'
       or (v_item->>'expected_baseline_revision') !~ '^[0-9]+$' then
      raise exception using errcode='22023',message='Revisión o fila inválida';
    end if;
    v_action:=v_item->>'action';v_source:=v_item->>'source_key';v_id:=(v_item->>'asset_id')::uuid;
    v_expected:=(v_item->>'expected_revision')::bigint;v_expected_base:=(v_item->>'expected_baseline_revision')::bigint;
    v_row:=(v_item->>'source_row')::integer;v_fields:=v_item->'fields';
    v_resolutions:=coalesce(v_item->'resolutions','{}'::jsonb);
    v_used_resolutions:='{}'::jsonb;
    if jsonb_typeof(v_resolutions)<>'object' then
      raise exception using errcode='22023',message='Resoluciones inválidas';
    end if;
    for v_key,v_val in select key,value from pg_catalog.jsonb_each(v_resolutions) loop
      if v_key not in ('brand','model','model_number','device_name') or not(v_fields ? v_key)
        or v_val not in ('"keep_local"'::jsonb,'"accept_source"'::jsonb) then
        raise exception using errcode='22023',message='Decisión de conflicto no permitida';
      end if;
    end loop;
    if v_action='new' and v_resolutions<>'{}'::jsonb then
      raise exception using errcode='22023',message='Un alta no admite resolución de conflictos';
    end if;
    v_category:=case
      when v_source in ('ESCANER.XLSX|ESCANER','ESCANER.XLSX|RENTA','ESCANER.XLSX|PRUEBA') then 'scanner'
      when v_source in ('TELEFONIA V2.XLSX|TELEFONIA','TELEFONIA V2.XLSX|APLICATIVOS') then 'phone'
      when v_source in ('PC.XLSM|COMPUTO','PC.XLSM|INGRESO') then 'computer'
      when v_source='TABLET.XLSX|TABLET' then 'tablet'
      when v_source='IMPRESORA.XLSX|IMPRESORA' then 'printer'
      when v_source='CARGADOR Y BATERIA ESCANER.XLSX|CARGADOR' then 'charger'
      when v_source='CARGADOR Y BATERIA ESCANER.XLSX|BATERIA' then 'battery'
      when v_source='CARGADOR Y BATERIA ESCANER.XLSX|ADAPTADORES DE CORRIENTE' then 'accessory'
      else null end;
    if v_intake is null then v_intake:=(v_source='PC.XLSM|INGRESO'); end if;
    if v_intake is distinct from (v_source='PC.XLSM|INGRESO') then
      raise exception using errcode='22023',message='El lote de ingresos debe ser independiente';
    end if;
    if v_source='PC.XLSM|INGRESO' and (v_action<>'new' or v_row not between 2 and 10001) then
      raise exception using errcode='22023',message='Ingreso solo admite altas nuevas';
    end if;
    if v_category is null or v_action not in ('new','match') or v_row not between (case when v_intake then 2 else 3 end) and 10002
      or octet_length(v_fields::text)>4096 or not(v_fields ? 'serial_number') then
      raise exception using errcode='22023',message='Origen o identificación inválidos';
    end if;
    for v_key,v_val in select key,value from pg_catalog.jsonb_each(v_fields) loop
      if v_key not in ('asset_tag','serial_number','brand','model','model_number','device_name')
         or jsonb_typeof(v_val)<>'string' then
        raise exception using errcode='22023',message='Campo de origen no permitido';
      end if;
      v_text:=v_val#>>'{}';
      if v_text='' or btrim(v_text)<>v_text or v_text ~ '[[:cntrl:]]'
        or char_length(v_text)>(case v_key when 'asset_tag' then 120 when 'brand' then 120 when 'serial_number' then 180 else 160 end)
        or upper(v_text) in ('NA','N/A','SN','S/N','SIN SERIE','SIN NUMERO','NO APLICA','NO DISPONIBLE','-') then
        raise exception using errcode='22023',message='Valor de origen inválido';
      end if;
    end loop;
    v_serial:=lower(v_fields->>'serial_number');v_tag:=lower(v_fields->>'asset_tag');
    -- Revalidate identity server-side, including previous source serials.
    if exists(select 1 from public.inventory_assets a where a.id<>v_id
         and (lower(btrim(a.serial_number))=v_serial or
         (v_tag is not null and a.category_code=v_category and lower(btrim(a.asset_tag))=v_tag)))
       or exists(select 1 from public.inventory_import_baselines b where b.asset_id<>v_id
         and lower(btrim(b.fields->>'serial_number'))=v_serial) then
      raise exception using errcode='22023',message='Coincidencia ambigua: revisa serie o folio';
    end if;
    select * into v_asset from public.inventory_assets where id=v_id for update;
    select * into v_base from public.inventory_import_baselines where asset_id=v_id and source_key=v_source for update;
    v_base_fields:=coalesce(v_base.fields,'{}'::jsonb);
    if coalesce(v_base.revision,0)<>v_expected_base then
      raise exception using errcode='40001',message='El origen cambió; vuelve a generar la vista previa';
    end if;
    v_patch:='{}'::jsonb;v_preserved:='{}'::text[];
    if v_action='new' then
      if v_asset.id is not null or v_expected<>0 or v_expected_base<>0 then
        raise exception using errcode='40001',message='El activo ya existe o la vista previa cambió';
      end if;
      -- Never infer physical availability from a basic Excel row.
      v_patch:=v_fields||jsonb_build_object('category_code',v_category,'operational_state','unknown');
      v_revision:=inventory_private.save_record(gen_random_uuid(),'asset',v_id,0,v_patch);
    else
      if v_asset.id is null or v_expected<1 or v_asset.revision<>v_expected then
        raise exception using errcode='40001',message='Activo cambió; vuelve a generar la vista previa';
      end if;
      if v_asset.operational_state='retired' then
        raise exception using errcode='22023',message='Activo retirado: conserva su historial sin reimportar';
      end if;
      if v_asset.category_code<>v_category or lower(btrim(v_asset.serial_number)) is distinct from v_serial then
        raise exception using errcode='22023',message='Identidad o categoría no coincide';
      end if;
      v_local:=to_jsonb(v_asset);
      for v_key,v_val in select key,value from pg_catalog.jsonb_each(v_fields) loop
        if (v_local->v_key) is not distinct from v_val then
          continue; -- convergence
        elsif (v_base_fields->v_key) is not distinct from v_val then
          v_preserved:=array_append(v_preserved,v_key); -- manual edit wins
        elsif v_key in ('asset_tag','serial_number') then
          raise exception using errcode='22023',message='Cambio de identidad requiere revisión separada';
        elsif v_base_fields ? v_key and (v_local->v_key) is not distinct from (v_base_fields->v_key) then
          v_patch:=v_patch||jsonb_build_object(v_key,v_val);
        elsif v_resolutions ? v_key then
          -- Only genuinely conflicting descriptive fields can be resolved.
          v_used_resolutions:=v_used_resolutions||jsonb_build_object(v_key,v_resolutions->v_key);
          if v_resolutions->>v_key='accept_source' then
            v_patch:=v_patch||jsonb_build_object(v_key,v_val);
          else
            v_preserved:=array_append(v_preserved,v_key);
          end if;
        else
          raise exception using errcode='22023',message='Conflicto o base de origen ausente';
        end if;
      end loop;
      if v_used_resolutions<>v_resolutions then
        raise exception using errcode='22023',message='La decisión no corresponde a un conflicto actual';
      end if;
      v_revision:=v_asset.revision;
      if v_patch<>'{}'::jsonb then
        v_revision:=inventory_private.save_record(gen_random_uuid(),'asset',v_id,v_expected,v_patch);
      end if;
    end if;
    select coalesce(array_agg(key order by key),'{}'::text[]) into v_applied
      from pg_catalog.jsonb_object_keys(v_patch) k(key);
    insert into public.inventory_import_baselines(asset_id,source_key,revision,fields,last_import_id)
      values(v_id,v_source,v_expected_base+1,v_base_fields||v_fields,p_batch)
      on conflict(asset_id,source_key) do update set revision=excluded.revision,fields=excluded.fields,last_import_id=excluded.last_import_id;
    insert into public.inventory_import_rows(import_id,source_key,source_row,asset_id,action,asset_revision,baseline_revision,applied_fields,preserved_fields,resolutions)
      values(p_batch,v_source,v_row,v_id,v_action,v_revision,v_expected_base+1,v_applied,v_preserved,v_used_resolutions);
  end loop;
  return p_batch;
end
$inventory_confirm$;
revoke all on function inventory_private.confirm_import(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function inventory_private.confirm_import(uuid,jsonb) to authenticated;
create or replace function public.inventory_confirm_import(p_batch uuid,p_rows jsonb)
returns uuid language sql security invoker set search_path=''
as $$ select inventory_private.confirm_import(p_batch,p_rows); $$;
revoke all on function public.inventory_confirm_import(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.inventory_confirm_import(uuid,jsonb) to authenticated;

-- Fase 2C: consistent, bounded import snapshot. SECURITY INVOKER retains RLS.
-- Only fields necessary for matching and source reconciliation; no people.
create or replace function public.inventory_import_snapshot()
returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_snapshot$
declare v_result jsonb;
begin
  if auth.uid() is null or not (public.is_super_admin() or (public.is_it() and public.is_admin())) then
    raise exception using errcode='42501',message='Importación reservada a administradores autorizados';
  end if;
  -- All arrays and custody flags are obtained at one MVCC snapshot.
  -- Fetch one beyond each cap, then reject instead of silently truncating.
  with a as (
    select a.id,a.category_code,a.revision,a.asset_tag,a.serial_number,a.brand,a.model,a.model_number,a.device_name,a.operational_state,
      exists(select 1 from public.inventory_assignments x where x.asset_id=a.id and x.returned_at is null) as assigned,
      exists(select 1 from public.inventory_asset_links x where x.child_asset_id=a.id) as linked_before,
      (select x.parent_asset_id from public.inventory_asset_links x where x.child_asset_id=a.id and x.unlinked_at is null) as current_parent_id
      from public.inventory_assets a order by a.id limit 10001
  ), b as (
    select asset_id,source_key,revision,fields
      from public.inventory_import_baselines order by asset_id,source_key limit 30001
  ), p as (
    select id,category_code,revision,label,part_number,active from public.inventory_products order by id limit 10001
  )
  select jsonb_build_object(
    'assets',coalesce((select jsonb_agg(to_jsonb(a) order by a.id) from a),'[]'::jsonb),
    'baselines',coalesce((select jsonb_agg(to_jsonb(b) order by b.asset_id,b.source_key) from b),'[]'::jsonb),
    'products',coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from p),'[]'::jsonb)
  ) into v_result;
  if jsonb_array_length(v_result->'assets')>10000
     or jsonb_array_length(v_result->'baselines')>30000
     or jsonb_array_length(v_result->'products')>10000
     or octet_length(v_result::text)>12582912 then
    raise exception using errcode='54000',message='Inventario excede límites de vista previa; requiere consulta especializada';
  end if;
  return v_result;
end
$inventory_snapshot$;
revoke all on function public.inventory_import_snapshot() from public,anon,authenticated,service_role;
grant execute on function public.inventory_import_snapshot() to authenticated;

-- Phase 2G: a single reviewed source relationship, never a bulk or
-- implicit link, and never restoration of manually closed link history.
create or replace function inventory_private.confirm_first_source_link(
  p_source text,p_request uuid,p_source_row integer,p_parent uuid,p_child uuid,
  p_parent_revision bigint,p_child_revision bigint
) returns uuid language plpgsql security definer set search_path=''
as $source_link$
declare
  v_actor uuid:=auth.uid();
  v_prior public.inventory_audit%rowtype;
  v_parent public.inventory_assets%rowtype;
  v_child public.inventory_assets%rowtype;
  v_result uuid;
begin
  if v_actor is null or not (public.is_super_admin() or (public.is_it() and public.is_admin())) then
    raise exception using errcode='42501',message='Importación reservada a administradores autorizados';
  end if;
  if p_source is null or p_source not in ('ESCANER.XLSX|BATERIAS','ESCANER.XLSX|SIM') or p_request is null or p_source_row is null or p_source_row not between 3 and 10002
     or p_parent is null or p_child is null or p_parent=p_child
     or p_parent_revision is null or p_child_revision is null
     or p_parent_revision<1 or p_child_revision<1 then
    raise exception using errcode='22023',message='Propuesta de vínculo inválida';
  end if;
  -- Same import/identity lock, same request lock and UUID-ordered row locks
  -- as existing writes; no gap between validating and creating the link.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-asset-import-v1',0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory:'||p_request::text,0));
  select * into v_prior from public.inventory_audit where request_id=p_request;
  if found then
    if v_prior.actor_id=v_actor and v_prior.action='link' and v_prior.subject_id=p_parent and v_prior.related_id=p_child
      and v_prior.import_source_key=p_source and v_prior.import_source_row=p_source_row
      and v_prior.import_parent_revision=p_parent_revision and v_prior.import_child_revision=p_child_revision then
      return v_prior.result_id;
    end if;
    raise exception using errcode='22023',message='Identificador de operación ya utilizado';
  end if;
  perform id from public.inventory_assets where id in (p_parent,p_child) order by id for update;
  select * into v_parent from public.inventory_assets where id=p_parent;
  select * into v_child from public.inventory_assets where id=p_child;
  if v_parent.id is null or v_child.id is null or v_parent.revision<>p_parent_revision or v_child.revision<>p_child_revision then
    raise exception using errcode='40001',message='Activo cambió; vuelve a analizar';
  end if;
  if (p_source='ESCANER.XLSX|BATERIAS' and (v_parent.category_code<>'scanner' or v_child.category_code<>'battery'))
     or (p_source='ESCANER.XLSX|SIM' and (v_parent.category_code not in ('scanner','phone','tablet') or v_child.category_code<>'sim'))
     or v_parent.operational_state in ('retired','lost') or v_child.operational_state<>'operational'
     or v_parent.serial_number is null or (p_source='ESCANER.XLSX|BATERIAS' and v_child.serial_number is null)
     or upper(btrim(v_parent.serial_number)) in ('','NA','N/A','SN','S/N','SIN SERIE','SIN NUMERO','NO APLICA','NO DISPONIBLE','-')
     or (p_source='ESCANER.XLSX|BATERIAS' and upper(btrim(v_child.serial_number)) in ('','NA','N/A','SN','S/N','SIN SERIE','SIN NUMERO','NO APLICA','NO DISPONIBLE','-'))
     or v_parent.serial_number ~ '[[:cntrl:]]' or (p_source='ESCANER.XLSX|BATERIAS' and v_child.serial_number ~ '[[:cntrl:]]')
     or exists(select 1 from public.inventory_assets a
       where (a.id<>p_parent and lower(btrim(a.serial_number))=lower(btrim(v_parent.serial_number)))
          or (p_source='ESCANER.XLSX|BATERIAS' and a.id<>p_child and lower(btrim(a.serial_number))=lower(btrim(v_child.serial_number))))
     or exists(select 1 from public.inventory_import_baselines b
       where (b.asset_id<>p_parent and lower(btrim(b.fields->>'serial_number'))=lower(btrim(v_parent.serial_number)))
          or (p_source='ESCANER.XLSX|BATERIAS' and b.asset_id<>p_child and lower(btrim(b.fields->>'serial_number'))=lower(btrim(v_child.serial_number))))
     or exists(select 1 from public.inventory_assets a where a.id<>p_child and a.category_code=v_child.category_code
       and lower(btrim(a.asset_tag))=lower(btrim(v_child.asset_tag))) then
    raise exception using errcode='22023',message='Identidad o estado de vínculo requiere revisión';
  end if;
  -- SIM must already have an independently registered, unique ICCID.
  -- A phone number, declared serial, or a SIM-shaped string is not identity.
  if p_source='ESCANER.XLSX|SIM' and (
     not exists(select 1 from public.inventory_identifiers i where i.asset_id=p_child and i.kind='iccid' and i.value ~ '^[0-9]{18,22}$'
       and not exists(select 1 from public.inventory_identifiers j where j.kind='iccid' and j.value=i.value and j.asset_id<>p_child))
     or exists(select 1 from public.inventory_asset_links l join public.inventory_assets a on a.id=l.child_asset_id
       where l.parent_asset_id=p_parent and l.unlinked_at is null and a.category_code='sim')) then
    raise exception using errcode='22023',message='ICCID o capacidad de asociación requiere revisión';
  end if;
  -- No inferred custody and no resurrection or transfer of a historical link.
  if exists(select 1 from public.inventory_assignments x where x.asset_id in (p_parent,p_child) and x.returned_at is null)
     or exists(select 1 from public.inventory_asset_links x where x.child_asset_id in (p_parent,p_child)) then
    raise exception using errcode='22023',message='Custodia o historial de vínculo requiere revisión manual';
  end if;
  v_result:=inventory_private.perform_operation(p_request,'link',p_parent,p_child,null,null);
  update public.inventory_audit set import_source_key=p_source,import_source_row=p_source_row,
    import_parent_revision=p_parent_revision,import_child_revision=p_child_revision where request_id=p_request;
  return v_result;
end
$source_link$;
revoke all on function inventory_private.confirm_first_source_link(text,uuid,integer,uuid,uuid,bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function inventory_private.confirm_first_source_link(text,uuid,integer,uuid,uuid,bigint,bigint) to authenticated;

create or replace function inventory_private.confirm_battery_link(
  p_request uuid,p_source_row integer,p_parent uuid,p_child uuid,p_parent_revision bigint,p_child_revision bigint
) returns uuid language sql security invoker set search_path=''
as $battery_private_wrapper$ select inventory_private.confirm_first_source_link('ESCANER.XLSX|BATERIAS',p_request,p_source_row,p_parent,p_child,p_parent_revision,p_child_revision); $battery_private_wrapper$;
revoke all on function inventory_private.confirm_battery_link(uuid,integer,uuid,uuid,bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function inventory_private.confirm_battery_link(uuid,integer,uuid,uuid,bigint,bigint) to authenticated;

create or replace function public.inventory_confirm_battery_link(
  p_request uuid,p_source_row integer,p_parent uuid,p_child uuid,p_parent_revision bigint,p_child_revision bigint
) returns uuid language sql security invoker set search_path=''
as $battery_wrapper$ select inventory_private.confirm_battery_link(p_request,p_source_row,p_parent,p_child,p_parent_revision,p_child_revision); $battery_wrapper$;
revoke all on function public.inventory_confirm_battery_link(uuid,integer,uuid,uuid,bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function public.inventory_confirm_battery_link(uuid,integer,uuid,uuid,bigint,bigint) to authenticated;

-- Lookup one independently verified ICCID; no broad identifier snapshot.
-- Return only minimal association metadata; phone, if supplied, is a comparison.
create or replace function public.inventory_verify_sim(p_iccid text,p_phone text default null)
returns jsonb language plpgsql stable security invoker set search_path=''
as $verify_sim$
declare v_result jsonb;
begin
  if auth.uid() is null or not (public.is_super_admin() or (public.is_it() and public.is_admin())) then
    raise exception using errcode='42501',message='Importación reservada a administradores autorizados';
  end if;
  if p_iccid is null or p_iccid !~ '^[0-9]{18,22}$' or (p_phone is not null and p_phone !~ '^[+]?[0-9]{7,15}$') then
    raise exception using errcode='22023',message='Identificador inválido';
  end if;
  select jsonb_build_object('id',a.id,'revision',a.revision,'asset_tag',a.asset_tag) into v_result
    from public.inventory_identifiers i join public.inventory_assets a on a.id=i.asset_id
    where i.kind='iccid' and i.value=p_iccid and a.category_code='sim' and a.operational_state='operational'
      and not exists(select 1 from public.inventory_identifiers j where j.kind='iccid' and j.value=i.value and j.asset_id<>a.id)
      and not exists(select 1 from public.inventory_assignments x where x.asset_id=a.id and x.returned_at is null)
      and not exists(select 1 from public.inventory_asset_links x where x.child_asset_id=a.id)
      and not exists(select 1 from public.inventory_assets x where x.id<>a.id and x.category_code='sim' and lower(btrim(x.asset_tag))=lower(btrim(a.asset_tag)))
      and (p_phone is null or exists(select 1 from public.inventory_identifiers t where t.asset_id=a.id and t.kind='phone_number' and t.value=p_phone));
  return v_result;
end
$verify_sim$;
revoke all on function public.inventory_verify_sim(text,text) from public,anon,authenticated,service_role;
grant execute on function public.inventory_verify_sim(text,text) to authenticated;

create or replace function public.inventory_confirm_sim_link(
  p_request uuid,p_source_row integer,p_parent uuid,p_child uuid,p_parent_revision bigint,p_child_revision bigint
) returns uuid language sql security invoker set search_path=''
as $sim_wrapper$ select inventory_private.confirm_first_source_link('ESCANER.XLSX|SIM',p_request,p_source_row,p_parent,p_child,p_parent_revision,p_child_revision); $sim_wrapper$;
revoke all on function public.inventory_confirm_sim_link(uuid,integer,uuid,uuid,bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function public.inventory_confirm_sim_link(uuid,integer,uuid,uuid,bigint,bigint) to authenticated;

-- Phase 2I: a verified product catalog addition, not an opening balance.
-- Source metadata is the operator's declaration; it is not workbook custody.
create or replace function inventory_private.confirm_product_import(
  p_request uuid,p_source_key text,p_source_row integer,p_product uuid,p_label text,p_part_number text
) returns uuid language plpgsql security definer set search_path=''
as $confirm_product$
declare
  v_actor uuid:=auth.uid();
  v_fields jsonb;
  v_hash text;
  v_part_hash text;
  v_prior public.inventory_record_audit%rowtype;
begin
  if v_actor is null or not (public.is_super_admin() or (public.is_it() and public.is_admin())) then
    raise exception using errcode='42501',message='Importación reservada a administradores autorizados';
  end if;
  if p_request is null or p_product is null or p_source_key is null or p_source_key not in ('IMPRESORA.XLSX|CABLE ALIMENTACION DC','IMPRESORA.XLSX|CABLE DE LINEA','IMPRESORA.XLSX|CABLE TRANSF DATOS','IMPRESORA.XLSX|ADAPTADOR BASE')
     or p_source_row is null or p_source_row not between 3 and 10002
     or p_label is null or p_label<>btrim(p_label) or char_length(p_label) not between 1 and 160
     or p_part_number is null or p_part_number<>btrim(p_part_number) or char_length(p_part_number) not between 1 and 180
     or p_label ~ '[[:cntrl:]]' or p_part_number ~ '[[:cntrl:]]'
     or p_label ~* '^(N/?A|S/?N|SIN SERIE|SIN NUMERO|NO APLICA|NO DISPONIBLE|-)$'
     or p_part_number ~* '^(N/?A|S/?N|SIN SERIE|SIN NUMERO|NO APLICA|NO DISPONIBLE|-)$' then
    raise exception using errcode='22023',message='Origen o producto inválido';
  end if;
  v_fields:=jsonb_build_object('category_code','accessory','label',p_label,'part_number',p_part_number);
  v_hash:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_fields::text,'UTF8')),'hex');
  v_part_hash:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(lower(btrim(p_part_number)),'UTF8')),'hex');
  -- Same lock order as manual catalog writes; duplicate checks and creation
  -- are atomic for all sanctioned application paths.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-product-import-v1',0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-record:'||p_request::text,0));
  select * into v_prior from public.inventory_record_audit where request_id=p_request;
  if found then
    if v_prior.actor_id=v_actor and v_prior.entity='product' and v_prior.record_id=p_product
       and v_prior.previous_revision=0 and v_prior.new_revision=1 and v_prior.payload_hash=v_hash
       and v_prior.import_source_key=p_source_key and v_prior.import_source_row=p_source_row
       and v_prior.import_part_hash=v_part_hash then return p_product; end if;
    raise exception using errcode='22023',message='Identificador de solicitud ya utilizado';
  end if;
  if exists(select 1 from public.inventory_products where lower(btrim(part_number))=lower(btrim(p_part_number))
    or lower(btrim(label))=lower(btrim(p_label)))
    or exists(select 1 from public.inventory_record_audit where import_part_hash=v_part_hash) then
    raise exception using errcode='23505',message='Producto actual o histórico requiere revisión manual';
  end if;
  perform inventory_private.save_record(p_request,'product',p_product,0,v_fields);
  update public.inventory_record_audit set import_source_key=p_source_key,import_source_row=p_source_row,import_part_hash=v_part_hash
    where request_id=p_request;
  return p_product;
end
$confirm_product$;
revoke all on function inventory_private.confirm_product_import(uuid,text,integer,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function inventory_private.confirm_product_import(uuid,text,integer,uuid,text,text) to authenticated;
create or replace function public.inventory_confirm_product_import(
  p_request uuid,p_source_key text,p_source_row integer,p_product uuid,p_label text,p_part_number text
) returns uuid language sql security invoker set search_path=''
as $product_wrapper$ select inventory_private.confirm_product_import(p_request,p_source_key,p_source_row,p_product,p_label,p_part_number); $product_wrapper$;
revoke all on function public.inventory_confirm_product_import(uuid,text,integer,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.inventory_confirm_product_import(uuid,text,integer,uuid,text,text) to authenticated;

-- Fase 3B: aggregate dashboard, no personal data or unbounded asset list.
create or replace function public.inventory_dashboard()
returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_dashboard$
declare v_data jsonb;
begin
  if auth.uid() is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  with current_assignments as (
    select asset_id from public.inventory_assignments where returned_at is null
  ), current_links as (
    select parent_asset_id,child_asset_id from public.inventory_asset_links where unlinked_at is null
  ), custody as (
    select asset_id from current_assignments
    union
    select l.child_asset_id from current_links l join current_assignments a on a.asset_id=l.parent_asset_id
  ), counted as (
    select a.category_code,a.operational_state,
      exists(select 1 from custody c where c.asset_id=a.id) as in_custody,
      exists(select 1 from current_links l where l.child_asset_id=a.id) as linked_child
    from public.inventory_assets a
  ), category_counts as (
    select c.code,c.label,c.active,count(a.category_code) as total
    from public.inventory_categories c left join counted a on a.category_code=c.code
    group by c.code,c.label,c.active
  )
  select jsonb_build_object(
    'total',count(*),
    'in_custody',count(*) filter(where in_custody),
    'available',count(*) filter(where operational_state in ('operational','in_storage') and not in_custody and not linked_child),
    'in_storage',count(*) filter(where operational_state='in_storage'),
    'warranty',count(*) filter(where operational_state='warranty'),
    'damaged',count(*) filter(where operational_state='damaged'),
    'return_to_puebla',count(*) filter(where operational_state='return_to_puebla'),
    'repair',count(*) filter(where operational_state='repair'),
    'unknown',count(*) filter(where operational_state='unknown'),
    'retired',count(*) filter(where operational_state='retired'),
    'lost',count(*) filter(where operational_state='lost'),
    'stock_units',(select coalesce(sum(quantity),0) from public.inventory_stock),
    'categories',(select coalesce(jsonb_agg(to_jsonb(c) order by c.label,c.code),'[]'::jsonb) from category_counts c)
  ) into v_data from counted;
  return v_data;
end
$inventory_dashboard$;
revoke all on function public.inventory_dashboard() from public,anon,authenticated,service_role;
grant execute on function public.inventory_dashboard() to authenticated;

create index if not exists inventory_assets_location_page_idx on public.inventory_assets(location_id,id);
create index if not exists inventory_stock_location_page_idx on public.inventory_stock(location_id,id);

-- Fase 3C/4H: bounded, read-only asset directory, including registered location.
-- Replace old signatures without leaving conflicting PostgREST overloads.
-- p_sort='id' keeps the legacy UUID order for cached clients; new clients use
-- semantic orderings with an opaque keyset cursor returned as next_cursor.
drop function if exists public.inventory_asset_page(text,text,text,uuid);
drop function if exists public.inventory_asset_page(text,text,text,uuid,uuid,boolean);
create or replace function public.inventory_asset_page(
  p_query text default '',p_category text default null,p_state text default null,p_after uuid default null,
  p_location uuid default null,p_unlocated boolean default false,
  p_sort text default 'id',p_cursor text default null
) returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_asset_page$
declare
  v_data jsonb;
  v_query text:=lower(btrim(coalesce(p_query,'')));
  v_sort text:=coalesce(p_sort,'id');
  v_cursor jsonb;
  v_cursor_key text;
  v_cursor_id uuid;
begin
  if auth.uid() is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  if char_length(v_query)>180 or (p_category is not null and char_length(p_category)>40)
    or (p_state is not null and p_state not in ('unknown','operational','repair','in_storage','warranty','damaged','return_to_puebla','retired','lost','available','in_custody'))
    or p_unlocated is null or (p_unlocated and p_location is not null)
    or v_sort not in ('id','equipo','folio','serie','estado')
    or (p_cursor is not null and char_length(p_cursor)>4096) then
    raise exception using errcode='22023',message='Filtros inválidos';
  end if;
  if (v_sort='id' and p_cursor is not null) or (v_sort<>'id' and p_after is not null) then
    raise exception using errcode='22023',message='Filtros inválidos';
  end if;
  if p_cursor is not null then
    if p_cursor !~* '^[0-9a-f]+$' or length(p_cursor)%2<>0 then
      raise exception using errcode='22023',message='Filtros inválidos';
    end if;
    begin
      v_cursor:=convert_from(decode(p_cursor,'hex'),'UTF8')::jsonb;
    exception when others then
      raise exception using errcode='22023',message='Filtros inválidos';
    end;
    if jsonb_typeof(v_cursor)<>'array' or jsonb_array_length(v_cursor)<>3
      or jsonb_typeof(v_cursor->0)<>'string' or jsonb_typeof(v_cursor->1)<>'string' or jsonb_typeof(v_cursor->2)<>'string'
      or (v_cursor->>0) is distinct from v_sort
      or (v_cursor->>2) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception using errcode='22023',message='Filtros inválidos';
    end if;
    v_cursor_key:=v_cursor->>1;
    v_cursor_id:=(v_cursor->>2)::uuid;
  end if;
  -- Identical custody semantics to inventory_dashboard: direct assignment or
  -- a currently linked child of an assigned primary device. Filter before paging.
  with current_assignments as (
    select asset_id from public.inventory_assignments where returned_at is null
  ), current_links as (
    select parent_asset_id,child_asset_id from public.inventory_asset_links where unlinked_at is null
  ), sim_numbers as (
    select a.id as sim_id,i.value
    from public.inventory_assets a join public.inventory_identifiers i on i.asset_id=a.id
    where a.category_code='sim' and i.kind='phone_number'
  ), phone_numbers as (
    select sim_id as asset_id,value from sim_numbers
    union
    select l.parent_asset_id,n.value from current_links l join sim_numbers n on n.sim_id=l.child_asset_id
  ), custody as (
    select asset_id from current_assignments
    union
    select l.child_asset_id from current_links l join current_assignments a on a.asset_id=l.parent_asset_id
  ), base as (
    select a.id,a.category_code,c.label as category_label,a.asset_tag,a.serial_number,a.brand,a.model,
      a.model_number,a.device_name,a.operational_state,a.location_id,l.name as location_name,l.active as location_active,
      exists(select 1 from custody c where c.asset_id=a.id) as in_custody,
      exists(select 1 from current_links l where l.child_asset_id=a.id) as linked_child,
      case v_sort
        when 'equipo' then
          lower(c.label)||E'\x1f'||lower(coalesce(a.brand,''))||E'\x1f'||lower(coalesce(a.model,''))||E'\x1f'||lower(coalesce(a.serial_number,''))
        when 'folio' then
          case
            when btrim(coalesce(a.asset_tag,''))='' then '3'
            when btrim(a.asset_tag) ~ '^[0-9]+$' then
              '0:'||lpad(length(coalesce(nullif(ltrim(btrim(a.asset_tag),'0'),''),'0'))::text,10,'0')||':'||coalesce(nullif(ltrim(btrim(a.asset_tag),'0'),''),'0')
            when btrim(a.asset_tag) ~ '^.*[^0-9]-[0-9]+$' then
              '1:'||lower(regexp_replace(btrim(a.asset_tag),'-[0-9]+$',''))||':'||
              lpad(length(substring(btrim(a.asset_tag) from '([0-9]+)$'))::text,10,'0')||':'||substring(btrim(a.asset_tag) from '([0-9]+)$')
            else '2:'||lower(btrim(a.asset_tag))
          end
        when 'serie' then
          case when nullif(btrim(coalesce(a.serial_number,'')),'') is null then '1' else '0:'||lower(btrim(a.serial_number)) end
        when 'estado' then
          (case a.operational_state
            when 'unknown' then '0' when 'operational' then '1' when 'in_storage' then '2'
            when 'repair' then '3' when 'warranty' then '4' when 'damaged' then '5' when 'retired' then '6' when 'lost' then '7' when 'return_to_puebla' then '8' else '9'
          end)||':'||lower(c.label)||E'\x1f'||lower(coalesce(a.brand,''))||E'\x1f'||lower(coalesce(a.model,''))||E'\x1f'||lower(coalesce(a.serial_number,''))
        else null
      end as sort_key
    from public.inventory_assets a join public.inventory_categories c on c.code=a.category_code
    left join public.inventory_locations l on l.id=a.location_id
    where (p_location is null or a.location_id=p_location)
      and (not p_unlocated or a.location_id is null)
      and (p_category is null or a.category_code=p_category)
      and (p_state is null or a.operational_state=p_state
        or (p_state='in_custody' and exists(select 1 from custody c where c.asset_id=a.id))
        or (p_state='available' and a.operational_state in ('operational','in_storage')
          and not exists(select 1 from custody c where c.asset_id=a.id)
          and not exists(select 1 from current_links l where l.child_asset_id=a.id)))
      and (v_query='' or exists(select 1 from unnest(array[a.asset_tag,a.serial_number,a.brand,a.model,a.model_number,a.device_name]) s(value)
        where strpos(lower(s.value),v_query)>0)
        or exists(select 1 from public.inventory_identifiers i where i.asset_id=a.id and lower(i.value)=v_query)
        or exists(select 1 from phone_numbers n where n.asset_id=a.id and n.value=v_query))
  ), candidates as (
    select b.* from base b
    where (v_sort='id' and (p_after is null or b.id>p_after))
       or (v_sort<>'id' and (v_cursor_key is null
          or b.sort_key collate "C" > v_cursor_key collate "C"
          or (b.sort_key=v_cursor_key and b.id>v_cursor_id)))
  ), page as (
    select c.* from candidates c
    order by case when v_sort<>'id' then c.sort_key end collate "C",c.id
    limit 25
  )
  select jsonb_build_object(
    'rows',coalesce((
      select jsonb_agg(((to_jsonb(p)-'sort_key')||jsonb_build_object('phone_numbers',coalesce(
        (select jsonb_agg(n.value order by n.value) from phone_numbers n where n.asset_id=p.id),'[]'::jsonb)))
        order by case when v_sort<>'id' then p.sort_key end collate "C",p.id)
      from page p),'[]'::jsonb),
    'more',(select count(*)>25 from candidates),
    'next_cursor',case when v_sort<>'id' then (
      select case when (select count(*)>25 from candidates) then
        encode(convert_to(jsonb_build_array(v_sort,last_row.sort_key,last_row.id::text)::text,'UTF8'),'hex')
      end
      from (select p.sort_key,p.id from page p
        order by case when v_sort<>'id' then p.sort_key end collate "C",p.id offset 24 limit 1) last_row
    ) else null end,
    'categories',(select coalesce(jsonb_agg(jsonb_build_object('code',code,'label',label) order by label,code),'[]'::jsonb)
      from public.inventory_categories)
  ) into v_data;
  return v_data;
end
$inventory_asset_page$;
revoke all on function public.inventory_asset_page(text,text,text,uuid,uuid,boolean,text,text) from public,anon,authenticated,service_role;
grant execute on function public.inventory_asset_page(text,text,text,uuid,uuid,boolean,text,text) to authenticated;

create or replace function public.inventory_asset_detail(p_asset uuid)
returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_asset_detail$
declare v_data jsonb;
begin
  if auth.uid() is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  if p_asset is null then raise exception using errcode='22023',message='Activo inválido'; end if;
  with a as (
    select x.id,x.category_code,c.label as category_label,x.asset_tag,x.serial_number,x.brand,x.model,
      x.model_number,x.device_name,x.ip_address,x.operational_state,x.revision,x.location_id,l.name as location_name
    from public.inventory_assets x join public.inventory_categories c on c.code=x.category_code
    left join public.inventory_locations l on l.id=x.location_id where x.id=p_asset
  ), custody as (
    select s.id as assignment_id,s.asset_id,s.person_id,p.display_name,s.assigned_at,'direct'::text as mode
    from public.inventory_assignments s join public.inventory_people p on p.id=s.person_id
    where s.asset_id=p_asset and s.returned_at is null
    union all
    select s.id,s.asset_id,s.person_id,p.display_name,greatest(s.assigned_at,l.linked_at) as assigned_at,'linked'::text
    from public.inventory_asset_links l join public.inventory_assignments s on s.asset_id=l.parent_asset_id and s.returned_at is null
    join public.inventory_people p on p.id=s.person_id
    where l.child_asset_id=p_asset and l.unlinked_at is null
  ), links as (
    select l.id as link_id,x.id,x.category_code,x.brand,x.model,x.serial_number,x.asset_tag,
      case when l.parent_asset_id=p_asset then 'child' else 'parent' end as direction,l.linked_at
    from public.inventory_asset_links l join public.inventory_assets x
      on x.id=case when l.parent_asset_id=p_asset then l.child_asset_id else l.parent_asset_id end
    where (l.parent_asset_id=p_asset or l.child_asset_id=p_asset) and l.unlinked_at is null
    order by l.linked_at desc,l.id desc limit 51
  ), history as (
    select s.id,s.person_id,p.display_name,s.assigned_at,s.returned_at
    from public.inventory_assignments s join public.inventory_people p on p.id=s.person_id
    where s.asset_id=p_asset order by s.assigned_at desc,s.id desc limit 26
  )
  select jsonb_build_object(
    'asset',to_jsonb(a),
    'retirement',(select jsonb_build_object('request_id',r.request_id,'reason',r.retirement_reason,'previous_state',r.retirement_previous_state,
      'previous_revision',r.previous_revision,'new_revision',r.new_revision,'occurred_at',r.occurred_at)
      from public.inventory_record_audit r where r.entity='asset' and r.record_id=p_asset and r.retirement_reason is not null),
    'identifiers',(select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'value',value) order by kind),'[]'::jsonb)
      from public.inventory_identifiers where asset_id=p_asset),
    'phone_numbers',(select coalesce(jsonb_agg(distinct i.value order by i.value),'[]'::jsonb)
      from public.inventory_identifiers i join public.inventory_assets sim on sim.id=i.asset_id
      where sim.category_code='sim' and i.kind='phone_number' and (sim.id=p_asset or exists(
        select 1 from public.inventory_asset_links l where l.parent_asset_id=p_asset
          and l.child_asset_id=sim.id and l.unlinked_at is null))),
    'custody',(select coalesce(jsonb_agg(to_jsonb(c) order by c.mode),'[]'::jsonb) from custody c),
    'links',(select coalesce(jsonb_agg(to_jsonb(l) order by l.linked_at desc,l.link_id desc),'[]'::jsonb)
      from (select * from links order by linked_at desc,link_id desc limit 50) l),
    'links_more',(select count(*)>50 from links),
    'history',(select coalesce(jsonb_agg(to_jsonb(h) order by h.assigned_at desc,h.id desc),'[]'::jsonb)
      from (select * from history order by assigned_at desc,id desc limit 25) h),
    'history_more',(select count(*)>25 from history)
  ) into v_data from a;
  return v_data;
end
$inventory_asset_detail$;
revoke all on function public.inventory_asset_detail(uuid) from public,anon,authenticated,service_role;
grant execute on function public.inventory_asset_detail(uuid) to authenticated;

-- Fase 4A: employee directory and current custody / direct assignment history.
create or replace function public.inventory_person_page(
  p_query text default '',p_active boolean default null,p_after uuid default null
) returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_person_page$
declare v_data jsonb; v_query text:=lower(btrim(coalesce(p_query,'')));
begin
  if auth.uid() is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  if char_length(v_query)>180 then raise exception using errcode='22023',message='Filtro inválido'; end if;
  with candidates as (
    select p.id,p.display_name,p.employee_code,p.company,p.active
    from public.inventory_people p
    where (p_after is null or p.id>p_after)
      and (p_active is null or p.active=p_active)
      and (v_query='' or exists(select 1 from unnest(array[p.display_name,p.employee_code,p.company]) s(value)
        where strpos(lower(s.value),v_query)>0))
    order by p.id limit 26
  ), page as (select * from candidates order by id limit 25)
  select jsonb_build_object(
    'rows',coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from page p),'[]'::jsonb),
    'more',(select count(*)>25 from candidates)
  ) into v_data;
  return v_data;
end
$inventory_person_page$;
revoke all on function public.inventory_person_page(text,boolean,uuid) from public,anon,authenticated,service_role;
grant execute on function public.inventory_person_page(text,boolean,uuid) to authenticated;

create or replace function public.inventory_person_detail(
  p_person uuid,p_custody_offset integer default 0,p_history_offset integer default 0
) returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_person_detail$
declare v_data jsonb;
begin
  if auth.uid() is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  if p_person is null or p_custody_offset is null or p_history_offset is null
     or p_custody_offset not between 0 and 100000 or p_history_offset not between 0 and 100000 then
    raise exception using errcode='22023',message='Persona o página inválida';
  end if;
  with person as (
    select id,display_name,employee_code,company,active,revision
    from public.inventory_people where id=p_person
  ), assigned as (
    select id,asset_id,assigned_at from public.inventory_assignments
    where person_id=p_person and returned_at is null
  ), custody_raw as (
    select a.asset_id,a.id as assignment_id,a.assigned_at,null::uuid as parent_asset_id,'direct'::text as mode
    from assigned a
    union all
    select l.child_asset_id,a.id,greatest(a.assigned_at,l.linked_at),a.asset_id,'linked'::text
    from assigned a join public.inventory_asset_links l on l.parent_asset_id=a.asset_id and l.unlinked_at is null
  ), custody as (
    select distinct on (r.asset_id) r.asset_id,r.assignment_id,r.assigned_at,r.parent_asset_id,r.mode,
      a.brand,a.model,a.serial_number,a.asset_tag,a.operational_state,c.label as category_label
    from custody_raw r join public.inventory_assets a on a.id=r.asset_id
    join public.inventory_categories c on c.code=a.category_code
    order by r.asset_id,r.mode,r.assignment_id
  ), custody_page as (
    select * from custody order by mode,asset_id offset p_custody_offset limit 25
  ), history as (
    select s.id,s.asset_id,s.assigned_at,s.returned_at,a.brand,a.model,a.serial_number,
      c.label as category_label
    from public.inventory_assignments s join public.inventory_assets a on a.id=s.asset_id
    join public.inventory_categories c on c.code=a.category_code
    where s.person_id=p_person
  ), history_page as (
    select * from history order by assigned_at desc,id desc offset p_history_offset limit 25
  )
  select jsonb_build_object(
    'person',to_jsonb(p),
    'direct_count',(select count(*) from custody where mode='direct'),
    'linked_count',(select count(*) from custody where mode='linked'),
    'custody_total',(select count(*) from custody),
    'history_total',(select count(*) from history),
    'custody',(select coalesce(jsonb_agg(to_jsonb(c) order by c.mode,c.asset_id),'[]'::jsonb) from custody_page c),
    'history',(select coalesce(jsonb_agg(to_jsonb(h) order by h.assigned_at desc,h.id desc),'[]'::jsonb) from history_page h)
  ) into v_data from person p;
  return v_data;
end
$inventory_person_detail$;
revoke all on function public.inventory_person_detail(uuid,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.inventory_person_detail(uuid,integer,integer) to authenticated;

-- Fase 4G/4H: bounded stock reads, including exact location filter.
-- Existing RLS and write RPCs stay authoritative.
drop function if exists public.inventory_stock_page(text,uuid);
create or replace function public.inventory_stock_page(p_query text default '',p_after uuid default null,p_location uuid default null)
returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_stock_page$
declare v_data jsonb; v_query text:=lower(btrim(coalesce(p_query,'')));
begin
  if auth.uid() is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  if char_length(v_query)>180 then raise exception using errcode='22023',message='Filtro inválido'; end if;
  with candidates as (
    select s.id,s.product_id,s.location_id,s.quantity,p.label as product_label,p.part_number,
      p.category_code,c.label as category_label,p.active as product_active,l.name as location_name,l.active as location_active
    from public.inventory_stock s
    join public.inventory_products p on p.id=s.product_id
    join public.inventory_categories c on c.code=p.category_code
    join public.inventory_locations l on l.id=s.location_id
    where (p_after is null or s.id>p_after)
      and (p_location is null or s.location_id=p_location)
      and (v_query='' or exists(select 1 from unnest(array[p.label,p.part_number,l.name,c.label]) q(value)
        where strpos(lower(q.value),v_query)>0))
    order by s.id limit 26
  ), page as (select * from candidates order by id limit 25)
  select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from page p),'[]'::jsonb),
    'more',(select count(*)>25 from candidates)) into v_data;
  return v_data;
end
$inventory_stock_page$;
revoke all on function public.inventory_stock_page(text,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.inventory_stock_page(text,uuid,uuid) to authenticated;

create or replace function public.inventory_stock_detail(p_stock uuid,p_offset integer default 0)
returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_stock_detail$
declare v_data jsonb;
begin
  if auth.uid() is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  if p_stock is null or p_offset is null or p_offset<0 or p_offset>100000 or mod(p_offset,25)<>0 then
    raise exception using errcode='22023',message='Consulta inválida';
  end if;
  with item as (
    select s.id,s.product_id,s.location_id,s.quantity,s.revision,p.label as product_label,p.part_number,
      p.category_code,c.label as category_label,p.active as product_active,l.name as location_name,l.active as location_active
    from public.inventory_stock s
    join public.inventory_products p on p.id=s.product_id
    join public.inventory_categories c on c.code=p.category_code
    join public.inventory_locations l on l.id=s.location_id where s.id=p_stock
  ), movements as (
    select m.id,m.stock_id,m.delta,m.quantity_before,m.quantity_after,m.reason,m.occurred_at,
      t.request_id as transfer_request_id,sc.request_id as count_request_id,
      case when m.reason='transfer_out' then t.to_stock_id when m.reason='transfer_in' then t.from_stock_id end as peer_stock_id
    from public.inventory_stock_movements m
    left join public.inventory_stock_transfers t on
      (m.reason='transfer_out' and t.out_movement_id=m.id) or (m.reason='transfer_in' and t.in_movement_id=m.id)
    left join public.inventory_stock_counts sc on sc.movement_id=m.id
    where m.stock_id=p_stock
    order by m.occurred_at desc,m.id desc limit 26 offset p_offset
  )
  select jsonb_build_object('stock',to_jsonb(item),
    'rows',coalesce((select jsonb_agg(to_jsonb(m) order by m.occurred_at desc,m.id desc)
      from (select * from movements order by occurred_at desc,id desc limit 25) m),'[]'::jsonb),
    'more',(select count(*)>25 from movements)) into v_data from item;
  return v_data;
end
$inventory_stock_detail$;
revoke all on function public.inventory_stock_detail(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.inventory_stock_detail(uuid,integer) to authenticated;


-- Fase 4K: read-only intersection of recorded link and assignment intervals.
-- Half-open intervals: touching boundaries or zero-duration records do not count.
create index if not exists inventory_assignment_asset_history_idx
  on public.inventory_assignments(asset_id,assigned_at desc);
create or replace function public.inventory_linked_custody_history(
  p_asset uuid default null,p_person uuid default null,p_offset integer default 0
) returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_linked_custody_history$
declare v_data jsonb;
begin
  if auth.uid() is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  if (p_asset is null)=(p_person is null) or p_offset is null
    or p_offset not between 0 and 100000 or mod(p_offset,25)<>0 then
    raise exception using errcode='22023',message='Consulta inválida';
  end if;
  if (p_asset is not null and not exists(select 1 from public.inventory_assets where id=p_asset))
    or (p_person is not null and not exists(select 1 from public.inventory_people where id=p_person)) then
    return null;
  end if;
  with linked_intersections as (
    select l.id as link_id,s.id as assignment_id,l.child_asset_id,l.parent_asset_id,s.person_id,
      l.linked_at,l.unlinked_at,s.assigned_at,s.returned_at,
      greatest(l.linked_at,s.assigned_at) as started_at,
      least(l.unlinked_at,s.returned_at) as ended_at
    from public.inventory_asset_links l
    join public.inventory_assignments s on s.asset_id=l.parent_asset_id
    where (p_asset is null or l.child_asset_id=p_asset) and (p_person is null or s.person_id=p_person)
      and (l.unlinked_at is null or l.unlinked_at>s.assigned_at)
      and (s.returned_at is null or s.returned_at>l.linked_at)
  ), candidates as (
    select * from linked_intersections where ended_at is null or started_at<ended_at
    order by started_at desc,link_id desc,assignment_id desc limit 26 offset p_offset
  ), page as (
    select o.*,p.display_name,
      jsonb_build_object('id',a.id,'brand',a.brand,'model',a.model,'category_label',ac.label,
        'serial_number',a.serial_number,'asset_tag',a.asset_tag) as child,
      jsonb_build_object('id',b.id,'brand',b.brand,'model',b.model,'category_label',bc.label,
        'serial_number',b.serial_number,'asset_tag',b.asset_tag) as parent
    from (select * from candidates order by started_at desc,link_id desc,assignment_id desc limit 25) o
    join public.inventory_people p on p.id=o.person_id
    join public.inventory_assets a on a.id=o.child_asset_id
    join public.inventory_categories ac on ac.code=a.category_code
    join public.inventory_assets b on b.id=o.parent_asset_id
    join public.inventory_categories bc on bc.code=b.category_code
  )
  select jsonb_build_object(
    'rows',coalesce((select jsonb_agg(to_jsonb(r) order by r.started_at desc,r.link_id desc,r.assignment_id desc) from page r),'[]'::jsonb),
    'more',(select count(*)>25 from candidates)) into v_data;
  return v_data;
end
$inventory_linked_custody_history$;
revoke all on function public.inventory_linked_custody_history(uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.inventory_linked_custody_history(uuid,uuid,integer) to authenticated;


-- Fase 5A: immutable document preparation records, never signature evidence.
-- Only typed metadata is persisted; no form content, files, URLs or secrets.
create table if not exists public.inventory_responsiva_drafts (
  request_id uuid primary key,
  movement_request_id uuid not null unique references public.inventory_audit(request_id) on delete restrict,
  assignment_id uuid not null references public.inventory_assignments(id) on delete restrict,
  direction text not null check (direction in ('assign','return')),
  template_family text not null check (template_family in ('scanner','phone','computer')),
  event_at timestamptz not null,
  status text not null default 'draft' check (status='draft'),
  created_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  unique(assignment_id,direction)
);
alter table public.inventory_responsiva_drafts enable row level security;
revoke all on public.inventory_responsiva_drafts from public,anon,authenticated,service_role;
drop policy if exists inventory_responsiva_draft_read on public.inventory_responsiva_drafts;
create policy inventory_responsiva_draft_read on public.inventory_responsiva_drafts for select to authenticated
  using ((select public.is_it()) or (select public.is_super_admin()));
grant select on public.inventory_responsiva_drafts to authenticated;

create index if not exists inventory_audit_assignment_event_idx on public.inventory_audit(result_id,action)
  where action in ('assign','return');

-- One explicit assignment, at most two verified source movements.
-- A legacy assignment without a matching audit event is not a document candidate.
create or replace function public.inventory_responsiva_events(p_assignment uuid)
returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_responsiva_events$
declare v_data jsonb;
begin
  if auth.uid() is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  if p_assignment is null then raise exception using errcode='22023',message='Asignación inválida'; end if;
  with source_assignment as (
    select s.id,s.asset_id,s.person_id,s.assigned_at,s.assigned_by,s.returned_at,s.returned_by,
      case when a.category_code in ('scanner','phone','computer') then a.category_code end as template_family
    from public.inventory_assignments s join public.inventory_assets a on a.id=s.asset_id where s.id=p_assignment
  ), audit_candidates as (
    select m.request_id as movement_request_id,m.action as direction,
      case when m.action='assign' then s.assigned_at else s.returned_at end as event_at,
      count(*) over(partition by m.action) as occurrences
    from source_assignment s join public.inventory_audit m on m.result_id=s.id and m.subject_id=s.asset_id
    where s.template_family is not null and m.action in ('assign','return') and m.import_source_key is null
  ), verified as (
    select c.movement_request_id,c.direction,c.event_at,
      case when d.request_id is null then null else jsonb_build_object(
        'request_id',d.request_id,'movement_request_id',d.movement_request_id,'assignment_id',d.assignment_id,
        'direction',d.direction,'template_family',d.template_family,'event_at',d.event_at,
        'status',d.status,'created_at',d.created_at) end as draft
    from audit_candidates c
    join public.inventory_audit m on m.request_id=c.movement_request_id
    cross join source_assignment s
    left join public.inventory_responsiva_drafts d on d.assignment_id=s.id and d.direction=c.direction
    where c.occurrences=1 and c.event_at is not null and m.delta is null and m.reason is null
      and ((c.direction='assign' and m.related_id=s.person_id and m.actor_id=s.assigned_by)
        or (c.direction='return' and m.related_id=s.id and m.actor_id=s.returned_by))
  )
  select jsonb_build_object('assignment_id',s.id,'asset_id',s.asset_id,'person_id',s.person_id,'template_family',s.template_family,
    'events',coalesce((select jsonb_agg(to_jsonb(v) order by v.event_at,v.direction) from verified v),'[]'::jsonb))
    into v_data from source_assignment s;
  return v_data;
end
$inventory_responsiva_events$;
revoke all on function public.inventory_responsiva_events(uuid) from public,anon,authenticated,service_role;
grant execute on function public.inventory_responsiva_events(uuid) to authenticated;

-- Atomic registration, explicit actor and a single draft per audited direction.
-- No ability to issue, sign, update, delete, or modify underlying custody.
create or replace function inventory_private.create_responsiva_draft(p_request uuid,p_assignment uuid,p_movement uuid)
returns uuid language plpgsql security definer set search_path=''
as $inventory_responsiva_draft$
declare v_actor uuid:=auth.uid(); v_old public.inventory_responsiva_drafts%rowtype; v_data jsonb; v_event jsonb;
begin
  if v_actor is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  if p_request is null or p_assignment is null or p_movement is null then
    raise exception using errcode='22023',message='Solicitud inválida';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory:responsiva:'||p_request::text,0));
  select * into v_old from public.inventory_responsiva_drafts where request_id=p_request;
  if found then
    if v_old.created_by=v_actor and v_old.assignment_id=p_assignment and v_old.movement_request_id=p_movement then
      return v_old.request_id;
    end if;
    raise exception using errcode='22023',message='Identificador de solicitud ya utilizado';
  end if;
  -- Serialize competing preparations for either event of this assignment.
  perform id from public.inventory_assignments where id=p_assignment for update;
  if not found then raise exception using errcode='22023',message='Asignación no encontrada'; end if;
  v_data:=public.inventory_responsiva_events(p_assignment);
  select e into v_event from jsonb_array_elements(v_data->'events') e
    where e->>'movement_request_id'=p_movement::text;
  if v_event is null then raise exception using errcode='22023',message='Movimiento no verificable o sin plantilla'; end if;
  if v_event->'draft'<>'null'::jsonb then
    raise exception using errcode='23505',message='Ya existe preparación para este movimiento';
  end if;
  insert into public.inventory_responsiva_drafts(request_id,movement_request_id,assignment_id,direction,template_family,event_at,created_by)
    values(p_request,p_movement,p_assignment,v_event->>'direction',v_data->>'template_family',(v_event->>'event_at')::timestamptz,v_actor);
  return p_request;
end
$inventory_responsiva_draft$;
revoke all on function inventory_private.create_responsiva_draft(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function inventory_private.create_responsiva_draft(uuid,uuid,uuid) to authenticated;

create or replace function public.inventory_create_responsiva_draft(p_request uuid,p_assignment uuid,p_movement uuid)
returns uuid language sql security invoker set search_path=''
as $inventory_create_responsiva_draft$
  select inventory_private.create_responsiva_draft(p_request,p_assignment,p_movement);
$inventory_create_responsiva_draft$;
revoke all on function public.inventory_create_responsiva_draft(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.inventory_create_responsiva_draft(uuid,uuid,uuid) to authenticated;


-- Fase 5B: current suggestions for one verified preparation, no document data writes.
create or replace function public.inventory_responsiva_context(p_assignment uuid,p_movement uuid,p_draft uuid)
returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_responsiva_context$
declare v_events jsonb; v_event jsonb; v_data jsonb;
begin
  if auth.uid() is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado';
  end if;
  if p_assignment is null or p_movement is null or p_draft is null then
    raise exception using errcode='22023',message='Preparación inválida';
  end if;
  v_events:=public.inventory_responsiva_events(p_assignment);
  select e into v_event from jsonb_array_elements(v_events->'events') e
    where e->>'movement_request_id'=p_movement::text and e#>>'{draft,request_id}'=p_draft::text;
  if v_event is null then return null; end if;
  select jsonb_build_object(
    'assignment_id',s.id,'asset_id',a.id,'person_id',p.id,'movement_request_id',d.movement_request_id,
    'draft_request_id',d.request_id,'direction',d.direction,'event_at',d.event_at,'template_family',d.template_family,
    'current_fields',jsonb_build_object('employee_name',p.display_name,'company',p.company,
      'brand',a.brand,'model',a.model,'serial_number',a.serial_number) ||
      case d.template_family
        when 'scanner' then jsonb_build_object('imei',(select case when count(*)=1 then max(i.value) end
          from public.inventory_identifiers i where i.asset_id=a.id and i.kind in ('imei1','imei2')))
        when 'phone' then jsonb_build_object(
          'imei1',(select i.value from public.inventory_identifiers i where i.asset_id=a.id and i.kind='imei1'),
          'imei2',(select i.value from public.inventory_identifiers i where i.asset_id=a.id and i.kind='imei2'))
        when 'computer' then jsonb_build_object('model_number',a.model_number,'device_name',a.device_name)
      end)
    into v_data from public.inventory_responsiva_drafts d
    join public.inventory_assignments s on s.id=d.assignment_id
    join public.inventory_assets a on a.id=s.asset_id
    join public.inventory_people p on p.id=s.person_id
    where d.request_id=p_draft and d.assignment_id=p_assignment and d.movement_request_id=p_movement
      and d.status='draft' and d.direction=v_event->>'direction' and d.template_family=v_events->>'template_family'
      and d.event_at=(v_event->>'event_at')::timestamptz and a.category_code=d.template_family;
  return v_data;
end
$inventory_responsiva_context$;
revoke all on function public.inventory_responsiva_context(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.inventory_responsiva_context(uuid,uuid,uuid) to authenticated;

-- Fase 5D: manual references to signed PDFs held by an approved SharePoint library.
-- Empty allowlist by default. Only an authorized database operator may configure it.
create table if not exists public.inventory_responsiva_sources (
  web_id uuid not null check(web_id <> '00000000-0000-0000-0000-000000000000'),
  library_id uuid not null check(library_id <> '00000000-0000-0000-0000-000000000000'),
  active boolean not null default true,
  primary key(web_id,library_id)
);
alter table public.inventory_responsiva_sources enable row level security;
revoke all on public.inventory_responsiva_sources from public,anon,authenticated,service_role;
drop policy if exists inventory_responsiva_source_read on public.inventory_responsiva_sources;
create policy inventory_responsiva_source_read on public.inventory_responsiva_sources for select to authenticated
  using ((select public.is_admin()) and ((select public.is_it()) or (select public.is_super_admin())));
grant select on public.inventory_responsiva_sources to authenticated;

-- Immutable attestation of manual review, NOT proof of a signature, file contents or SharePoint access.
-- No URL, file bytes, names, document hash, signer identity or free text.
create table if not exists public.inventory_responsiva_references (
  request_id uuid primary key,
  draft_request_id uuid not null unique references public.inventory_responsiva_drafts(request_id) on delete restrict,
  web_id uuid not null,
  library_id uuid not null,
  file_id uuid not null check(file_id <> '00000000-0000-0000-0000-000000000000'),
  recorded_by uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  foreign key(web_id,library_id) references public.inventory_responsiva_sources(web_id,library_id) on delete restrict,
  unique(web_id,library_id,file_id)
);
alter table public.inventory_responsiva_references enable row level security;
revoke all on public.inventory_responsiva_references from public,anon,authenticated,service_role;
drop policy if exists inventory_responsiva_reference_read on public.inventory_responsiva_references;
create policy inventory_responsiva_reference_read on public.inventory_responsiva_references for select to authenticated
  using ((select public.is_admin()) and ((select public.is_it()) or (select public.is_super_admin())));
grant select on public.inventory_responsiva_references to authenticated;

create or replace function public.inventory_responsiva_reference(p_assignment uuid,p_movement uuid,p_draft uuid)
returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_responsiva_reference$
declare v_data jsonb;
begin
  if auth.uid() is null or not (public.is_admin() and (public.is_it() or public.is_super_admin())) then
    raise exception using errcode='42501',message='Acceso a referencias denegado';
  end if;
  if public.inventory_responsiva_context(p_assignment,p_movement,p_draft) is null then return null; end if;
  select jsonb_build_object('assignment_id',p_assignment,'movement_request_id',p_movement,'draft_request_id',p_draft,
    'reference',(select to_jsonb(r) from public.inventory_responsiva_references r where r.draft_request_id=p_draft),
    'sources',coalesce((select jsonb_agg(jsonb_build_object('web_id',s.web_id,'library_id',s.library_id)
      order by s.web_id,s.library_id) from public.inventory_responsiva_sources s where s.active),'[]'::jsonb))
    into v_data;
  return v_data;
end
$inventory_responsiva_reference$;
revoke all on function public.inventory_responsiva_reference(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.inventory_responsiva_reference(uuid,uuid,uuid) to authenticated;

create or replace function inventory_private.register_responsiva_reference(
  p_request uuid,p_assignment uuid,p_movement uuid,p_draft uuid,p_web uuid,p_library uuid,p_file uuid,p_confirmed boolean)
returns uuid language plpgsql security definer set search_path=''
as $inventory_register_responsiva_reference$
declare v_actor uuid:=auth.uid(); v_old public.inventory_responsiva_references%rowtype;
begin
  if v_actor is null or not (public.is_admin() and (public.is_it() or public.is_super_admin())) then
    raise exception using errcode='42501',message='Acceso a referencias denegado';
  end if;
  if p_request is null or p_assignment is null or p_movement is null or p_draft is null or p_web is null
    or p_library is null or p_file is null or p_file='00000000-0000-0000-0000-000000000000' or p_confirmed is distinct from true then
    raise exception using errcode='22023',message='Referencia o confirmación inválida';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory:responsiva:reference:'||p_request::text,0));
  -- Serialize competitors per draft. The existing preparation and its movement must match exactly.
  perform request_id from public.inventory_responsiva_drafts where request_id=p_draft for update;
  if not found or public.inventory_responsiva_context(p_assignment,p_movement,p_draft) is null then
    raise exception using errcode='22023',message='Preparación no verificable';
  end if;
  select * into v_old from public.inventory_responsiva_references where request_id=p_request;
  if found then
    if v_old.recorded_by=v_actor and v_old.draft_request_id=p_draft and v_old.web_id=p_web
      and v_old.library_id=p_library and v_old.file_id=p_file then return v_old.request_id; end if;
    raise exception using errcode='22023',message='Identificador de solicitud ya utilizado';
  end if;
  -- Hold the approved source stable while registering; disabled sources cannot accept new references.
  perform web_id from public.inventory_responsiva_sources where web_id=p_web and library_id=p_library and active for share;
  if not found then raise exception using errcode='22023',message='Biblioteca no aprobada o inactiva'; end if;
  insert into public.inventory_responsiva_references(request_id,draft_request_id,web_id,library_id,file_id,recorded_by)
    values(p_request,p_draft,p_web,p_library,p_file,v_actor);
  return p_request;
end
$inventory_register_responsiva_reference$;
revoke all on function inventory_private.register_responsiva_reference(uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function inventory_private.register_responsiva_reference(uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean) to authenticated;

create or replace function public.inventory_register_responsiva_reference(
  p_request uuid,p_assignment uuid,p_movement uuid,p_draft uuid,p_web uuid,p_library uuid,p_file uuid,p_confirmed boolean)
returns uuid language sql security invoker set search_path=''
as $inventory_register_responsiva_reference$
  select inventory_private.register_responsiva_reference(p_request,p_assignment,p_movement,p_draft,p_web,p_library,p_file,p_confirmed);
$inventory_register_responsiva_reference$;
revoke all on function public.inventory_register_responsiva_reference(uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.inventory_register_responsiva_reference(uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean) to authenticated;

-- Fase 5E: append-only decisions, with a private current-head uniqueness guard.
-- Original 5D records and every decision are preserved, even when a file is reassigned.
create table if not exists public.inventory_responsiva_reference_changes (
  request_id uuid primary key,
  reference_id uuid not null references public.inventory_responsiva_references(request_id) on delete restrict,
  previous_request_id uuid not null,
  revision integer not null check(revision between 1 and 100),
  action text not null check(action in ('correct','void','restore')),
  reason text not null check(reason in ('wrong_file','wrong_library','wrong_movement','review_failed','other_verified')),
  web_id uuid,
  library_id uuid,
  file_id uuid check(file_id <> '00000000-0000-0000-0000-000000000000'),
  recorded_by uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  unique(reference_id,revision),
  unique(previous_request_id),
  foreign key(web_id,library_id) references public.inventory_responsiva_sources(web_id,library_id) on delete restrict,
  check((action='void' and web_id is null and library_id is null and file_id is null) or
    (action in ('correct','restore') and web_id is not null and library_id is not null and file_id is not null))
);
alter table public.inventory_responsiva_reference_changes enable row level security;
revoke all on public.inventory_responsiva_reference_changes from public,anon,authenticated,service_role;
drop policy if exists inventory_responsiva_reference_change_read on public.inventory_responsiva_reference_changes;
create policy inventory_responsiva_reference_change_read on public.inventory_responsiva_reference_changes for select to authenticated
  using ((select public.is_admin()) and ((select public.is_it()) or (select public.is_super_admin())));
grant select on public.inventory_responsiva_reference_changes to authenticated;

-- Mutable private index of current claims only; authoritative history remains append-only.
create table if not exists inventory_private.responsiva_reference_heads (
  reference_id uuid primary key references public.inventory_responsiva_references(request_id) on delete restrict,
  head_request_id uuid not null unique,
  revision integer not null check(revision between 0 and 100),
  web_id uuid,
  library_id uuid,
  file_id uuid check(file_id <> '00000000-0000-0000-0000-000000000000'),
  foreign key(web_id,library_id) references public.inventory_responsiva_sources(web_id,library_id) on delete restrict,
  unique(web_id,library_id,file_id),
  check((web_id is null and library_id is null and file_id is null) or
    (web_id is not null and library_id is not null and file_id is not null))
);
alter table inventory_private.responsiva_reference_heads enable row level security;
revoke all on inventory_private.responsiva_reference_heads from public,anon,authenticated,service_role;
-- Safe ordered upgrade from 5D: seed only records without a current head or decisions.
insert into inventory_private.responsiva_reference_heads(reference_id,head_request_id,revision,web_id,library_id,file_id)
select r.request_id,r.request_id,0,r.web_id,r.library_id,r.file_id
from public.inventory_responsiva_references r
where not exists(select 1 from inventory_private.responsiva_reference_heads h where h.reference_id=r.request_id)
  and not exists(select 1 from public.inventory_responsiva_reference_changes c where c.reference_id=r.request_id);
-- After initial claims exist, historical originals need not reserve a file forever.
alter table public.inventory_responsiva_references
  drop constraint if exists inventory_responsiva_references_web_id_library_id_file_id_key;

-- Current reference query includes the complete typed chain; original remains immutable.
create or replace function public.inventory_responsiva_reference(p_assignment uuid,p_movement uuid,p_draft uuid)
returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_responsiva_reference$
declare v_data jsonb;
begin
  if auth.uid() is null or not (public.is_admin() and (public.is_it() or public.is_super_admin())) then
    raise exception using errcode='42501',message='Acceso a referencias denegado';
  end if;
  if public.inventory_responsiva_context(p_assignment,p_movement,p_draft) is null then return null; end if;
  select jsonb_build_object('assignment_id',p_assignment,'movement_request_id',p_movement,'draft_request_id',p_draft,
    'reference',(select to_jsonb(r) from public.inventory_responsiva_references r where r.draft_request_id=p_draft),
    'changes',coalesce((select jsonb_agg(to_jsonb(c) order by c.revision) from public.inventory_responsiva_reference_changes c
      join public.inventory_responsiva_references r on r.request_id=c.reference_id where r.draft_request_id=p_draft),'[]'::jsonb),
    'sources',coalesce((select jsonb_agg(jsonb_build_object('web_id',s.web_id,'library_id',s.library_id)
      order by s.web_id,s.library_id) from public.inventory_responsiva_sources s where s.active),'[]'::jsonb))
    into v_data;
  return v_data;
end
$inventory_responsiva_reference$;
revoke all on function public.inventory_responsiva_reference(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.inventory_responsiva_reference(uuid,uuid,uuid) to authenticated;


-- Initial registration now also atomically claims the active file.
create or replace function inventory_private.register_responsiva_reference(
  p_request uuid,p_assignment uuid,p_movement uuid,p_draft uuid,p_web uuid,p_library uuid,p_file uuid,p_confirmed boolean)
returns uuid language plpgsql security definer set search_path=''
as $inventory_register_responsiva_reference$
declare v_actor uuid:=auth.uid(); v_old public.inventory_responsiva_references%rowtype;
begin
  if v_actor is null or not (public.is_admin() and (public.is_it() or public.is_super_admin())) then
    raise exception using errcode='42501',message='Acceso a referencias denegado';
  end if;
  if p_request is null or p_assignment is null or p_movement is null or p_draft is null or p_web is null
    or p_library is null or p_file is null or p_file='00000000-0000-0000-0000-000000000000' or p_confirmed is distinct from true then
    raise exception using errcode='22023',message='Referencia o confirmación inválida';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory:responsiva:reference:'||p_request::text,0));
  -- Serialize competitors per draft. The existing preparation and its movement must match exactly.
  perform request_id from public.inventory_responsiva_drafts where request_id=p_draft for update;
  if not found or public.inventory_responsiva_context(p_assignment,p_movement,p_draft) is null then
    raise exception using errcode='22023',message='Preparación no verificable';
  end if;
  select * into v_old from public.inventory_responsiva_references where request_id=p_request;
  if found then
    if v_old.recorded_by=v_actor and v_old.draft_request_id=p_draft and v_old.web_id=p_web
      and v_old.library_id=p_library and v_old.file_id=p_file then return v_old.request_id; end if;
    raise exception using errcode='22023',message='Identificador de solicitud ya utilizado';
  end if;
  if exists(select 1 from public.inventory_responsiva_reference_changes where request_id=p_request) then
    raise exception using errcode='22023',message='Identificador de solicitud ya utilizado'; end if;
  -- Hold the approved source stable while registering; disabled sources cannot accept new references.
  perform web_id from public.inventory_responsiva_sources where web_id=p_web and library_id=p_library and active for share;
  if not found then raise exception using errcode='22023',message='Biblioteca no aprobada o inactiva'; end if;
  insert into public.inventory_responsiva_references(request_id,draft_request_id,web_id,library_id,file_id,recorded_by)
    values(p_request,p_draft,p_web,p_library,p_file,v_actor);
  insert into inventory_private.responsiva_reference_heads(reference_id,head_request_id,revision,web_id,library_id,file_id)
    values(p_request,p_request,0,p_web,p_library,p_file);
  return p_request;
end
$inventory_register_responsiva_reference$;
revoke all on function inventory_private.register_responsiva_reference(uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function inventory_private.register_responsiva_reference(uuid,uuid,uuid,uuid,uuid,uuid,uuid,boolean) to authenticated;


create or replace function inventory_private.change_responsiva_reference(
  p_request uuid,p_assignment uuid,p_movement uuid,p_draft uuid,p_expected uuid,p_action text,p_reason text,
  p_web uuid,p_library uuid,p_file uuid,p_confirmed boolean)
returns uuid language plpgsql security definer set search_path=''
as $inventory_change_responsiva_reference$
declare v_actor uuid:=auth.uid(); v_original public.inventory_responsiva_references%rowtype;
  v_head inventory_private.responsiva_reference_heads%rowtype; v_old public.inventory_responsiva_reference_changes%rowtype;
begin
  if v_actor is null or not (public.is_admin() and (public.is_it() or public.is_super_admin())) then
    raise exception using errcode='42501',message='Acceso a referencias denegado';
  end if;
  if p_request is null or p_assignment is null or p_movement is null or p_draft is null or p_expected is null
    or p_action is null or p_action not in ('correct','void','restore')
    or p_reason is null or p_reason not in ('wrong_file','wrong_library','wrong_movement','review_failed','other_verified')
    or p_confirmed is distinct from true
    or (p_action='void' and (p_web is not null or p_library is not null or p_file is not null))
    or (p_action in ('correct','restore') and (p_web is null or p_library is null or p_file is null
      or p_file='00000000-0000-0000-0000-000000000000')) then
    raise exception using errcode='22023',message='Cambio o confirmación inválido';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory:responsiva:reference:'||p_request::text,0));
  perform request_id from public.inventory_responsiva_drafts where request_id=p_draft for update;
  if not found or public.inventory_responsiva_context(p_assignment,p_movement,p_draft) is null then
    raise exception using errcode='22023',message='Preparación no verificable'; end if;
  select * into v_original from public.inventory_responsiva_references where draft_request_id=p_draft;
  if not found then raise exception using errcode='22023',message='Referencia inicial no encontrada'; end if;
  select * into v_old from public.inventory_responsiva_reference_changes where request_id=p_request;
  if found then
    if v_old.recorded_by=v_actor and v_old.reference_id=v_original.request_id and v_old.previous_request_id=p_expected
      and v_old.action=p_action and v_old.reason=p_reason and v_old.web_id is not distinct from p_web
      and v_old.library_id is not distinct from p_library and v_old.file_id is not distinct from p_file then return v_old.request_id; end if;
    raise exception using errcode='22023',message='Identificador de solicitud ya utilizado';
  end if;
  if exists(select 1 from public.inventory_responsiva_references where request_id=p_request) then
    raise exception using errcode='22023',message='Identificador de solicitud ya utilizado'; end if;
  select * into v_head from inventory_private.responsiva_reference_heads where reference_id=v_original.request_id for update;
  if not found or v_head.head_request_id<>p_expected or v_head.revision>=100 then
    raise exception using errcode='22023',message='Referencia cambió o requiere revisión administrativa'; end if;
  if (p_action in ('void','correct') and v_head.file_id is null) or (p_action='restore' and v_head.file_id is not null)
    or (p_action='correct' and (v_head.web_id,v_head.library_id,v_head.file_id)=(p_web,p_library,p_file)) then
    raise exception using errcode='22023',message='Cambio incompatible con el estado actual'; end if;
  if p_action in ('correct','restore') then
    perform web_id from public.inventory_responsiva_sources where web_id=p_web and library_id=p_library and active for share;
    if not found then raise exception using errcode='22023',message='Biblioteca no aprobada o inactiva'; end if;
  end if;
  -- The unique current-claim constraint rejects competing assignments of the same active file.
  update inventory_private.responsiva_reference_heads set head_request_id=p_request,revision=v_head.revision+1,
    web_id=p_web,library_id=p_library,file_id=p_file where reference_id=v_original.request_id;
  insert into public.inventory_responsiva_reference_changes(request_id,reference_id,previous_request_id,revision,
    action,reason,web_id,library_id,file_id,recorded_by)
    values(p_request,v_original.request_id,p_expected,v_head.revision+1,p_action,p_reason,p_web,p_library,p_file,v_actor);
  return p_request;
end
$inventory_change_responsiva_reference$;
revoke all on function inventory_private.change_responsiva_reference(uuid,uuid,uuid,uuid,uuid,text,text,uuid,uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function inventory_private.change_responsiva_reference(uuid,uuid,uuid,uuid,uuid,text,text,uuid,uuid,uuid,boolean) to authenticated;

create or replace function public.inventory_change_responsiva_reference(
  p_request uuid,p_assignment uuid,p_movement uuid,p_draft uuid,p_expected uuid,p_action text,p_reason text,
  p_web uuid,p_library uuid,p_file uuid,p_confirmed boolean)
returns uuid language sql security invoker set search_path=''
as $inventory_change_responsiva_reference$
  select inventory_private.change_responsiva_reference(p_request,p_assignment,p_movement,p_draft,p_expected,p_action,
    p_reason,p_web,p_library,p_file,p_confirmed);
$inventory_change_responsiva_reference$;
revoke all on function public.inventory_change_responsiva_reference(uuid,uuid,uuid,uuid,uuid,text,text,uuid,uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.inventory_change_responsiva_reference(uuid,uuid,uuid,uuid,uuid,text,text,uuid,uuid,uuid,boolean) to authenticated;

-- Fase 6A: explicit audited associations with existing IT tasks; never update a task.
-- Task deletion must retain historical identity, without blocking existing task deletion or
-- reviving the link if a UUID is reused. Hidden/deleted/non-IT tasks are never exposed by RLS.
create table if not exists public.inventory_task_links (
  request_id uuid primary key,
  asset_id uuid not null references public.inventory_assets(id) on delete restrict,
  task_id uuid references public.tasks(id) on delete set null,
  original_task_id uuid not null,
  linked_by uuid not null,
  linked_at timestamptz not null default clock_timestamp(),
  unlink_request_id uuid unique,
  unlinked_by uuid,
  unlinked_at timestamptz,
  check(task_id is null or task_id=original_task_id),
  check((unlink_request_id is null and unlinked_by is null and unlinked_at is null) or
    (unlink_request_id is not null and unlinked_by is not null and unlinked_at is not null and unlinked_at>=linked_at))
);
create unique index if not exists inventory_task_links_active_idx on public.inventory_task_links(asset_id,task_id)
  where unlinked_at is null and task_id is not null;
create index if not exists inventory_task_links_asset_history_idx on public.inventory_task_links(asset_id,linked_at desc,request_id desc);
create index if not exists inventory_task_links_task_idx on public.inventory_task_links(task_id);
alter table public.inventory_task_links enable row level security;
revoke all on public.inventory_task_links from public,anon,authenticated,service_role;
drop policy if exists inventory_task_links_read on public.inventory_task_links;
create policy inventory_task_links_read on public.inventory_task_links for select to authenticated
  using (((select public.is_it()) or (select public.is_super_admin())) and
    exists(select 1 from public.tasks t where t.id=task_id and t.department='it' and public.can_view_task(t.id)));
grant select on public.inventory_task_links to authenticated;

-- Scoped history: both the task's actual SELECT RLS and link policy apply. No task description,
-- assigned person, comments, or inaccessible counts; titles/status are live, not historical snapshots.
create or replace function public.inventory_asset_task_history(p_asset uuid,p_offset integer default 0)
returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_asset_task_history$
declare v_data jsonb;
begin
  if auth.uid() is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado'; end if;
  if p_asset is null or p_offset is null or p_offset<0 or p_offset>100000 or p_offset%25<>0 then
    raise exception using errcode='22023',message='Consulta inválida'; end if;
  if not exists(select 1 from public.inventory_assets where id=p_asset) then return null; end if;
  with page as (
    select l.request_id as link_id,l.asset_id,l.task_id,t.title,t.status,l.linked_at,l.linked_by,
      l.unlink_request_id,l.unlinked_at,l.unlinked_by
      from public.inventory_task_links l join public.tasks t on t.id=l.task_id
      where l.asset_id=p_asset and t.department='it' order by l.linked_at desc,l.request_id desc offset p_offset limit 26
  ), visible as (select * from page order by linked_at desc,link_id desc limit 25)
  select jsonb_build_object('asset_id',p_asset,'offset',p_offset,'more',(select count(*)>25 from page),
    'rows',coalesce((select jsonb_agg(to_jsonb(v) order by linked_at desc,link_id desc) from visible v),'[]'::jsonb))
    into v_data;
  return v_data;
end
$inventory_asset_task_history$;
revoke all on function public.inventory_asset_task_history(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.inventory_asset_task_history(uuid,integer) to authenticated;

-- Candidate discovery is admin-only: existing visible IT tasks, exact asset, no active link.
create or replace function public.inventory_task_candidates(p_asset uuid,p_query text default '',p_after uuid default null)
returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_task_candidates$
declare v_data jsonb;
begin
  if auth.uid() is null or not (public.is_admin() and (public.is_it() or public.is_super_admin())) then
    raise exception using errcode='42501',message='Acceso a vinculación denegado'; end if;
  if p_asset is null or p_query is null or char_length(p_query)>120 then
    raise exception using errcode='22023',message='Consulta inválida'; end if;
  if not exists(select 1 from public.inventory_assets where id=p_asset and operational_state<>'retired') then return null; end if;
  with page as (
    select t.id,t.title,t.status from public.tasks t
    where t.department='it' and public.can_view_task(t.id) and (p_after is null or t.id>p_after)
      and (p_query='' or position(lower(p_query) in lower(t.title))>0 or t.id::text=lower(p_query))
      and not exists(select 1 from public.inventory_task_links l where l.asset_id=p_asset and l.task_id=t.id and l.unlinked_at is null)
    order by t.id limit 26
  ), visible as (select * from page order by id limit 25)
  select jsonb_build_object('asset_id',p_asset,'after',p_after,'more',(select count(*)>25 from page),
    'rows',coalesce((select jsonb_agg(to_jsonb(v) order by id) from visible v),'[]'::jsonb))
    into v_data;
  return v_data;
end
$inventory_task_candidates$;
revoke all on function public.inventory_task_candidates(uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.inventory_task_candidates(uuid,text,uuid) to authenticated;

create or replace function inventory_private.change_task_link(p_request uuid,p_asset uuid,p_task uuid,p_action text,p_link uuid)
returns uuid language plpgsql security definer set search_path=''
as $inventory_change_task_link$
declare v_actor uuid:=auth.uid(); v_asset_state text; v_task public.tasks%rowtype; v_old public.inventory_task_links%rowtype;
begin
  if v_actor is null or not (public.is_admin() and (public.is_it() or public.is_super_admin())) then
    raise exception using errcode='42501',message='Acceso a vinculación denegado'; end if;
  if p_request is null or p_asset is null or p_task is null or p_action is null or p_action not in ('link','unlink')
    or (p_action='link' and p_link is not null) or (p_action='unlink' and p_link is null) then
    raise exception using errcode='22023',message='Vinculación inválida'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory:task:link:'||p_request::text,0));
  select operational_state into v_asset_state from public.inventory_assets where id=p_asset for share;
  if not found then raise exception using errcode='22023',message='Activo no verificable'; end if;
  -- Lock the actual task before consulting any link. Scope cannot change during mutation.
  select * into v_task from public.tasks where id=p_task and department='it' for share;
  if not found or not public.can_view_task(p_task) or not public.can_view_task_row_ids(v_task.department,v_task.assignee_ids,v_task.created_by) then
    raise exception using errcode='22023',message='Tarea no verificable'; end if;
  select * into v_old from public.inventory_task_links where request_id=p_request or unlink_request_id=p_request;
  if found then
    if v_old.asset_id=p_asset and v_old.task_id=p_task and
      ((p_action='link' and v_old.request_id=p_request and v_old.linked_by=v_actor) or
       (p_action='unlink' and v_old.request_id=p_link and v_old.unlink_request_id=p_request and v_old.unlinked_by=v_actor))
      then return v_old.request_id; end if;
    raise exception using errcode='22023',message='Identificador de solicitud ya utilizado'; end if;
  if p_action='link' then
    if v_asset_state='retired' then raise exception using errcode='22023',message='Activo retirado'; end if;
    insert into public.inventory_task_links(request_id,asset_id,task_id,original_task_id,linked_by)
      values(p_request,p_asset,p_task,p_task,v_actor);
    return p_request;
  end if;
  update public.inventory_task_links set unlink_request_id=p_request,unlinked_by=v_actor,unlinked_at=clock_timestamp()
    where request_id=p_link and asset_id=p_asset and task_id=p_task and unlinked_at is null;
  if not found then raise exception using errcode='22023',message='Vinculación vigente no encontrada'; end if;
  return p_link;
end
$inventory_change_task_link$;
revoke all on function inventory_private.change_task_link(uuid,uuid,uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function inventory_private.change_task_link(uuid,uuid,uuid,text,uuid) to authenticated;

create or replace function public.inventory_change_task_link(p_request uuid,p_asset uuid,p_task uuid,p_action text,p_link uuid default null)
returns uuid language sql security invoker set search_path=''
as $inventory_change_task_link$
  select inventory_private.change_task_link(p_request,p_asset,p_task,p_action,p_link);
$inventory_change_task_link$;
revoke all on function public.inventory_change_task_link(uuid,uuid,uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.inventory_change_task_link(uuid,uuid,uuid,text,uuid) to authenticated;

-- Fase 6B: reverse read-only navigation. Never enrich task cache or task rows.
create or replace function public.inventory_task_asset_history(p_task uuid,p_offset integer default 0)
returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_task_asset_history$
declare v_data jsonb;
begin
  if auth.uid() is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado'; end if;
  if p_task is null or p_offset is null or p_offset<0 or p_offset>100000 or p_offset%25<>0 then
    raise exception using errcode='22023',message='Consulta inválida'; end if;
  -- A nonexistent, non-IT or invisible task is deliberately indistinguishable.
  if not exists(select 1 from public.tasks t where t.id=p_task and t.department='it' and public.can_view_task(t.id)) then return null; end if;
  with page as (
    select l.request_id as link_id,l.task_id,l.asset_id,a.category_code,c.label as category_label,
      a.brand,a.model,a.asset_tag,a.operational_state,l.linked_at,l.unlinked_at
    from public.inventory_task_links l
      join public.inventory_assets a on a.id=l.asset_id
      join public.inventory_categories c on c.code=a.category_code
    where l.task_id=p_task order by l.linked_at desc,l.request_id desc offset p_offset limit 26
  ), visible as (select * from page order by linked_at desc,link_id desc limit 25)
  select jsonb_build_object('task_id',p_task,'offset',p_offset,'more',(select count(*)>25 from page),
    'rows',coalesce((select jsonb_agg(to_jsonb(v) order by linked_at desc,link_id desc) from visible v),'[]'::jsonb))
    into v_data;
  return v_data;
end
$inventory_task_asset_history$;
revoke all on function public.inventory_task_asset_history(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.inventory_task_asset_history(uuid,integer) to authenticated;

-- Fase 6C: explicit maintenance work records, separate from task and physical asset state.
-- Every record belongs to one audited task link. No free text, personal data or state transitions.
create table if not exists public.inventory_maintenance_cycles (
  request_id uuid primary key,
  link_id uuid not null references public.inventory_task_links(request_id) on delete restrict,
  kind text not null check(kind in ('preventive','corrective','diagnostic')),
  started_by uuid not null,
  started_at timestamptz not null default clock_timestamp(),
  close_request_id uuid unique,
  outcome text check(outcome in ('work_completed','no_fault_found','not_resolved','cancelled')),
  closed_by uuid,
  closed_at timestamptz,
  check((close_request_id is null and outcome is null and closed_by is null and closed_at is null) or
    (close_request_id is not null and outcome is not null and closed_by is not null and closed_at is not null and closed_at>=started_at))
);
create unique index if not exists inventory_maintenance_open_idx on public.inventory_maintenance_cycles(link_id)
  where closed_at is null;
create index if not exists inventory_maintenance_history_idx on public.inventory_maintenance_cycles(link_id,started_at desc,request_id desc);
alter table public.inventory_maintenance_cycles enable row level security;
revoke all on public.inventory_maintenance_cycles from public,anon,authenticated,service_role;
drop policy if exists inventory_maintenance_cycles_read on public.inventory_maintenance_cycles;
create policy inventory_maintenance_cycles_read on public.inventory_maintenance_cycles for select to authenticated
  using (((select public.is_it()) or (select public.is_super_admin())) and
    exists(select 1 from public.inventory_task_links l where l.request_id=link_id));
grant select on public.inventory_maintenance_cycles to authenticated;

create or replace function public.inventory_maintenance_history(p_asset uuid,p_task uuid,p_link uuid,p_offset integer default 0)
returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_maintenance_history$
declare v_data jsonb;
begin
  if auth.uid() is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado'; end if;
  if p_asset is null or p_task is null or p_link is null or p_offset is null or p_offset<0 or p_offset>100000 or p_offset%25<>0 then
    raise exception using errcode='22023',message='Consulta inválida'; end if;
  with scope as (
    select l.request_id,l.asset_id,l.task_id,l.unlinked_at,a.operational_state,t.status
      from public.inventory_task_links l join public.inventory_assets a on a.id=l.asset_id
      join public.tasks t on t.id=l.task_id
      where l.request_id=p_link and l.asset_id=p_asset and l.task_id=p_task and t.department='it'
  ), page as (
    select m.request_id as cycle_id,m.link_id,m.kind,m.started_by,m.started_at,m.close_request_id,m.outcome,m.closed_by,m.closed_at
      from public.inventory_maintenance_cycles m join scope s on s.request_id=m.link_id
      order by m.started_at desc,m.request_id desc offset p_offset limit 26
  ), visible as (select * from page order by started_at desc,cycle_id desc limit 25),
  current_cycle as (
    select m.request_id from public.inventory_maintenance_cycles m join scope s on s.request_id=m.link_id where m.closed_at is null
  )
  select jsonb_build_object('asset_id',s.asset_id,'task_id',s.task_id,'link_id',s.request_id,'offset',p_offset,
    'asset_state',s.operational_state,'task_status',s.status,'link_active',s.unlinked_at is null,
    'open_cycle_id',(select request_id from current_cycle),
    'can_start',public.is_admin() and s.unlinked_at is null and s.operational_state not in ('retired','lost')
      and s.status<>'done' and not exists(select 1 from current_cycle),
    'more',(select count(*)>25 from page),
    'rows',coalesce((select jsonb_agg(to_jsonb(v) order by started_at desc,cycle_id desc) from visible v),'[]'::jsonb))
    into v_data from scope s;
  return v_data;
end
$inventory_maintenance_history$;
revoke all on function public.inventory_maintenance_history(uuid,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.inventory_maintenance_history(uuid,uuid,uuid,integer) to authenticated;

create or replace function inventory_private.change_maintenance(p_request uuid,p_asset uuid,p_task uuid,p_link uuid,
  p_action text,p_cycle uuid,p_kind text,p_outcome text,p_confirmed boolean)
returns uuid language plpgsql security definer set search_path=''
as $inventory_change_maintenance$
declare v_actor uuid:=auth.uid(); v_asset_state text; v_task public.tasks%rowtype;
  v_link public.inventory_task_links%rowtype; v_old public.inventory_maintenance_cycles%rowtype;
begin
  if v_actor is null or not (public.is_admin() and (public.is_it() or public.is_super_admin())) then
    raise exception using errcode='42501',message='Acceso a mantenimiento denegado'; end if;
  if p_request is null or p_asset is null or p_task is null or p_link is null or p_action is null or p_action not in ('start','close')
    or p_confirmed is distinct from true
    or (p_action='start' and (p_cycle is not null or p_kind is null or p_kind not in ('preventive','corrective','diagnostic') or p_outcome is not null))
    or (p_action='close' and (p_cycle is null or p_kind is not null or p_outcome is null
      or p_outcome not in ('work_completed','no_fault_found','not_resolved','cancelled'))) then
    raise exception using errcode='22023',message='Mantenimiento o confirmación inválida'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory:maintenance:'||p_request::text,0));
  select operational_state into v_asset_state from public.inventory_assets where id=p_asset for share;
  if not found then raise exception using errcode='22023',message='Activo no verificable'; end if;
  select * into v_task from public.tasks where id=p_task and department='it' for share;
  if not found or not public.can_view_task(p_task) or not public.can_view_task_row_ids(v_task.department,v_task.assignee_ids,v_task.created_by) then
    raise exception using errcode='22023',message='Tarea no verificable'; end if;
  -- Same lock order as task linking: asset, task, link. Serialize work records per link.
  select * into v_link from public.inventory_task_links where request_id=p_link and asset_id=p_asset and task_id=p_task for update;
  if not found then raise exception using errcode='22023',message='Vínculo no verificable'; end if;
  select * into v_old from public.inventory_maintenance_cycles where request_id=p_request or close_request_id=p_request;
  if found then
    if v_old.link_id=p_link and
      ((p_action='start' and v_old.request_id=p_request and v_old.started_by=v_actor and v_old.kind=p_kind) or
       (p_action='close' and v_old.request_id=p_cycle and v_old.close_request_id=p_request and v_old.closed_by=v_actor and v_old.outcome=p_outcome))
      then return v_old.request_id; end if;
    raise exception using errcode='22023',message='Identificador de solicitud ya utilizado'; end if;
  if p_action='start' then
    if v_link.unlinked_at is not null or v_asset_state in ('retired','lost') or v_task.status='done' then
      raise exception using errcode='22023',message='Vínculo, activo o tarea no admite nuevo mantenimiento'; end if;
    insert into public.inventory_maintenance_cycles(request_id,link_id,kind,started_by)
      values(p_request,p_link,p_kind,v_actor);
    return p_request;
  end if;
  -- Closing records is permitted after link/task closure or asset retirement, while the task
  -- is still visible IT. This never changes task/asset status, custody, location or stock.
  update public.inventory_maintenance_cycles set close_request_id=p_request,outcome=p_outcome,closed_by=v_actor,closed_at=clock_timestamp()
    where request_id=p_cycle and link_id=p_link and closed_at is null;
  if not found then raise exception using errcode='22023',message='Mantenimiento abierto no encontrado'; end if;
  return p_cycle;
end
$inventory_change_maintenance$;
revoke all on function inventory_private.change_maintenance(uuid,uuid,uuid,uuid,text,uuid,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function inventory_private.change_maintenance(uuid,uuid,uuid,uuid,text,uuid,text,text,boolean) to authenticated;

create or replace function public.inventory_change_maintenance(p_request uuid,p_asset uuid,p_task uuid,p_link uuid,
  p_action text,p_cycle uuid,p_kind text,p_outcome text,p_confirmed boolean)
returns uuid language sql security invoker set search_path=''
as $inventory_change_maintenance$
  select inventory_private.change_maintenance(p_request,p_asset,p_task,p_link,p_action,p_cycle,p_kind,p_outcome,p_confirmed);
$inventory_change_maintenance$;
revoke all on function public.inventory_change_maintenance(uuid,uuid,uuid,uuid,text,uuid,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.inventory_change_maintenance(uuid,uuid,uuid,uuid,text,uuid,text,text,boolean) to authenticated;

-- Fase 6D: a live, private work queue, not a persisted notification or external delivery.
-- The date is an explicit client calendar date used only to compare current task due dates.
create or replace function public.inventory_maintenance_alerts(p_as_of date,p_filter text default 'all',p_offset integer default 0)
returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_maintenance_alerts$
declare v_data jsonb;
begin
  if auth.uid() is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado'; end if;
  if p_as_of is null or p_as_of<date '2000-01-01' or p_as_of>date '2100-12-31' or p_filter is null
    or p_filter not in ('all','review','overdue','open') or p_offset is null or p_offset<0 or p_offset>100000 or p_offset%25<>0 then
    raise exception using errcode='22023',message='Consulta inválida'; end if;
  with scoped as (
    select m.request_id as cycle_id,l.request_id as link_id,l.asset_id,l.task_id,m.kind,m.started_at,
      c.label as category_label,a.asset_tag,a.operational_state as asset_state,t.title as task_title,t.status as task_status,
      t.due_date,l.unlinked_at is null as link_active,
      case when l.unlinked_at is not null or t.status='done' or a.operational_state in ('retired','lost') then 'review'
        when t.due_date<p_as_of then 'overdue' else 'open' end as attention
    from public.inventory_maintenance_cycles m join public.inventory_task_links l on l.request_id=m.link_id
      join public.inventory_assets a on a.id=l.asset_id join public.inventory_categories c on c.code=a.category_code
      join public.tasks t on t.id=l.task_id
    where m.closed_at is null and t.department='it'
  ), selected as (
    select *,case attention when 'review' then 0 when 'overdue' then 1 else 2 end as rank
      from scoped where p_filter='all' or attention=p_filter
  ), page as (
    select * from selected order by rank,started_at,cycle_id offset p_offset limit 26
  ), visible as (select * from page order by rank,started_at,cycle_id limit 25)
  select jsonb_build_object('as_of',p_as_of,'filter',p_filter,'offset',p_offset,
    'counts',(select jsonb_build_object('review',count(*) filter(where attention='review'),
      'overdue',count(*) filter(where attention='overdue'),'open',count(*) filter(where attention='open')) from scoped),
    'more',(select count(*)>25 from page),'rows',coalesce((select jsonb_agg(to_jsonb(v)-'rank' order by rank,started_at,cycle_id)
      from visible v),'[]'::jsonb)) into v_data;
  return v_data;
end
$inventory_maintenance_alerts$;
revoke all on function public.inventory_maintenance_alerts(date,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.inventory_maintenance_alerts(date,text,integer) to authenticated;


-- Fase 4L: transferencias de existencias entre dos filas existentes.
-- Admin only, positive quantity, explicit review, both balances checked under
-- locks. No inferred stock, no auto-created destination, no asset changes.
create or replace function inventory_private.transfer_stock(
  p_request uuid,p_from uuid,p_to uuid,p_units integer,p_expected_from integer,p_expected_to integer,p_confirmed boolean
) returns uuid language plpgsql security definer set search_path=''
as $inventory_stock_transfer$
declare
  v_actor uuid:=auth.uid();
  v_prior public.inventory_stock_transfers%rowtype;
  v_source public.inventory_stock%rowtype;
  v_target public.inventory_stock%rowtype;
  v_product uuid;
  v_from_loc uuid;
  v_to_loc uuid;
  v_out uuid;
  v_in uuid;
  v_now timestamptz;
begin
  if v_actor is null or not (public.is_super_admin() or (public.is_it() and public.is_admin())) then
    raise exception using errcode='42501',message='Transferencia reservada a administradores autorizados';
  end if;
  if p_request is null or p_from is null or p_to is null or p_from=p_to or
     p_units is null or p_units<=0 or p_expected_from is null or p_expected_from<0 or
     p_expected_to is null or p_expected_to<0 or p_confirmed is distinct from true then
    raise exception using errcode='22023',message='Solicitud de transferencia inválida';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-stock-transfer:'||p_request::text,0));
  select * into v_prior from public.inventory_stock_transfers where request_id=p_request;
  if found then
    if v_prior.actor_id=v_actor and v_prior.from_stock_id=p_from and v_prior.to_stock_id=p_to
      and v_prior.units=p_units and v_prior.from_before=p_expected_from and v_prior.to_before=p_expected_to then
      return v_prior.request_id;
    end if;
    raise exception using errcode='22023',message='Identificador de transferencia ya utilizado';
  end if;
  -- Read immutable identities, then lock product, locations and both stock
  -- rows in stable order. The same stock row locks serialize ordinary movements.
  select * into v_source from public.inventory_stock where id=p_from;
  if not found then raise exception 'Existencia origen no disponible'; end if;
  select * into v_target from public.inventory_stock where id=p_to;
  if not found or v_source.product_id<>v_target.product_id or v_source.location_id=v_target.location_id then
    raise exception 'Destino no compatible';
  end if;
  v_product:=v_source.product_id;v_from_loc:=v_source.location_id;v_to_loc:=v_target.location_id;
  perform id from public.inventory_products where id=v_product and active for share;
  if not found then raise exception 'Producto no disponible'; end if;
  perform id from public.inventory_locations where id in (v_from_loc,v_to_loc) order by id for share;
  if (select count(*) from public.inventory_locations where id in (v_from_loc,v_to_loc) and active)<>2 then
    raise exception 'Ubicación no disponible';
  end if;
  perform id from public.inventory_stock where id in (p_from,p_to) order by id for update;
  select * into v_source from public.inventory_stock where id=p_from;
  if not found then raise exception 'Existencia origen no disponible'; end if;
  select * into v_target from public.inventory_stock where id=p_to;
  if not found or v_source.product_id<>v_product or v_target.product_id<>v_product
    or v_source.location_id<>v_from_loc or v_target.location_id<>v_to_loc then
    raise exception 'Identidad de existencias cambió';
  end if;
  if v_source.quantity<>p_expected_from or v_target.quantity<>p_expected_to then
    raise exception using errcode='40001',message='Saldos cambiaron; vuelve a consultar';
  end if;
  if p_units>v_source.quantity or v_target.quantity::bigint+p_units::bigint>2147483647 then
    raise exception using errcode='22023',message='Cantidad fuera de rango';
  end if;
  v_now:=clock_timestamp();
  update public.inventory_stock set quantity=quantity-p_units where id=p_from;
  update public.inventory_stock set quantity=quantity+p_units where id=p_to;
  insert into public.inventory_stock_movements(stock_id,delta,quantity_before,quantity_after,reason,actor_id,occurred_at)
    values(p_from,-p_units,v_source.quantity,v_source.quantity-p_units,'transfer_out',v_actor,v_now)
    returning id into v_out;
  insert into public.inventory_stock_movements(stock_id,delta,quantity_before,quantity_after,reason,actor_id,occurred_at)
    values(p_to,p_units,v_target.quantity,v_target.quantity+p_units,'transfer_in',v_actor,v_now)
    returning id into v_in;
  insert into public.inventory_stock_transfers(request_id,actor_id,product_id,from_stock_id,to_stock_id,units,
    from_before,to_before,out_movement_id,in_movement_id,occurred_at)
    values(p_request,v_actor,v_product,p_from,p_to,p_units,v_source.quantity,v_target.quantity,v_out,v_in,v_now);
  return p_request;
end
$inventory_stock_transfer$;
revoke all on function inventory_private.transfer_stock(uuid,uuid,uuid,integer,integer,integer,boolean) from public,anon,authenticated,service_role;
grant execute on function inventory_private.transfer_stock(uuid,uuid,uuid,integer,integer,integer,boolean) to authenticated;
create or replace function public.inventory_transfer_stock(
  p_request uuid,p_from uuid,p_to uuid,p_units integer,p_expected_from integer,p_expected_to integer,p_confirmed boolean
) returns uuid language sql security invoker set search_path=''
as $$ select inventory_private.transfer_stock(p_request,p_from,p_to,p_units,p_expected_from,p_expected_to,p_confirmed); $$;
revoke all on function public.inventory_transfer_stock(uuid,uuid,uuid,integer,integer,integer,boolean) from public,anon,authenticated,service_role;
grant execute on function public.inventory_transfer_stock(uuid,uuid,uuid,integer,integer,integer,boolean) to authenticated;

create or replace function public.inventory_stock_transfer_candidates(p_from uuid)
returns jsonb language plpgsql stable security invoker set search_path=''
as $inventory_stock_transfer_candidates$
declare v_data jsonb;
begin
  if auth.uid() is null or not (public.is_super_admin() or (public.is_it() and public.is_admin())) then
    raise exception using errcode='42501',message='Transferencia reservada a administradores autorizados';
  end if;
  if p_from is null then raise exception using errcode='22023',message='Origen inválido'; end if;
  if not exists(select 1 from public.inventory_stock s join public.inventory_products p on p.id=s.product_id
    join public.inventory_locations l on l.id=s.location_id where s.id=p_from and p.active and l.active) then
    raise exception 'Origen no disponible';
  end if;
  with candidates as (
    select s.id,s.product_id,s.location_id,s.quantity,p.label as product_label,p.part_number,
      p.category_code,c.label as category_label,p.active as product_active,l.name as location_name,l.active as location_active
    from public.inventory_stock origin join public.inventory_stock s on s.product_id=origin.product_id and s.id<>origin.id
    join public.inventory_products p on p.id=s.product_id join public.inventory_categories c on c.code=p.category_code
    join public.inventory_locations l on l.id=s.location_id
    where origin.id=p_from and p.active and l.active
    order by l.name,s.id limit 501
  )
  select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(v) order by v.location_name,v.id)
    from (select * from candidates order by location_name,id limit 500) v),'[]'::jsonb),
    'more',(select count(*)>500 from candidates)) into v_data;
  return v_data;
end
$inventory_stock_transfer_candidates$;
revoke all on function public.inventory_stock_transfer_candidates(uuid) from public,anon,authenticated,service_role;
grant execute on function public.inventory_stock_transfer_candidates(uuid) to authenticated;

-- Fase 4M: explicit complete group review. Never infer a child's location
-- from its parent. Custody-active, nested, mixed-origin and oversized groups
-- require separate review and cannot be moved by this operation.
create or replace function public.inventory_group_transfer_preview(p_parent uuid)
returns jsonb language plpgsql stable security invoker set search_path=''
as $group_preview$
declare
  v_source uuid; v_name text; v_ids uuid[]; v_data jsonb;
begin
  if auth.uid() is null or not (public.is_super_admin() or (public.is_it() and public.is_admin())) then
    raise exception using errcode='42501',message='Traslado coordinado reservado a administradores autorizados';
  end if;
  select a.location_id,l.name into v_source,v_name
    from public.inventory_assets a join public.inventory_locations l on l.id=a.location_id and l.active
    where a.id=p_parent;
  if not found then raise exception using errcode='22023',message='Origen registrado activo requerido'; end if;
  select array_agg(x.id order by x.id) into v_ids from (
    select p_parent as id union all
    select child_asset_id from public.inventory_asset_links where parent_asset_id=p_parent and unlinked_at is null limit 52
  ) x;
  if cardinality(v_ids) not between 2 and 51 then
    raise exception using errcode='22023',message='Se requiere un conjunto de 1 a 50 accesorios directos';
  end if;
  if exists(select 1 from public.inventory_assets where id=any(v_ids)
    and (location_id is distinct from v_source or operational_state not in ('unknown','operational','repair','in_storage','warranty','damaged','return_to_puebla')
      or revision<1 or revision>=9007199254740991))
    or exists(select 1 from public.inventory_assignments where asset_id=any(v_ids) and returned_at is null)
    or exists(select 1 from public.inventory_asset_links where unlinked_at is null
      and ((child_asset_id=any(v_ids) and (child_asset_id=p_parent or parent_asset_id<>p_parent))
        or (parent_asset_id=any(v_ids) and parent_asset_id<>p_parent))) then
    raise exception using errcode='22023',message='Conjunto no apto: ubicación, estado, custodia o vínculos requieren revisión';
  end if;
  select jsonb_build_object('parent_id',p_parent,'from_id',v_source,'from_name',v_name,
    'members',jsonb_agg(jsonb_build_object('asset_id',a.id,'revision',a.revision,'link_id',l.id,
      'category_label',c.label,'asset_tag',a.asset_tag,'serial_number',a.serial_number,
      'brand',a.brand,'model',a.model) order by a.id),
    'manifest',jsonb_agg(jsonb_build_object('asset_id',a.id,'revision',a.revision,'link_id',l.id) order by a.id))
    into v_data from public.inventory_assets a join public.inventory_categories c on c.code=a.category_code
    left join public.inventory_asset_links l on l.child_asset_id=a.id and l.parent_asset_id=p_parent and l.unlinked_at is null
    where a.id=any(v_ids);
  return v_data;
end
$group_preview$;
revoke all on function public.inventory_group_transfer_preview(uuid) from public,anon,authenticated,service_role;
grant execute on function public.inventory_group_transfer_preview(uuid) to authenticated;

create or replace function inventory_private.transfer_group(
  p_request uuid,p_parent uuid,p_from uuid,p_to uuid,p_members jsonb,p_confirmed boolean
) returns uuid language plpgsql security definer set search_path=''
as $group_transfer$
declare
  v_actor uuid:=auth.uid(); v_prior public.inventory_group_transfers%rowtype;
  v_ids uuid[]; v_preview jsonb; v_now timestamptz; v_hash text;
begin
  if v_actor is null or not (public.is_super_admin() or (public.is_it() and public.is_admin())) then
    raise exception using errcode='42501',message='Traslado coordinado reservado a administradores autorizados'; end if;
  if p_request is null or p_parent is null or p_from is null or p_to is null or p_from=p_to
    or p_confirmed is distinct from true or p_members is null or jsonb_typeof(p_members)<>'array'
    or octet_length(p_members::text)>16384 then
    raise exception using errcode='22023',message='Solicitud de traslado inválida'; end if;
  if jsonb_array_length(p_members) not between 2 and 51 then
    raise exception using errcode='22023',message='Conjunto fuera de rango'; end if;
  -- Same import lock used by individual location changes. Exact group retry
  -- comes before state checks so later legitimate edits do not break recovery.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-asset-import-v1',0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-group-transfer:'||p_request::text,0));
  select * into v_prior from public.inventory_group_transfers where request_id=p_request;
  if found then
    if v_prior.actor_id=v_actor and v_prior.parent_asset_id=p_parent and v_prior.from_id=p_from
      and v_prior.to_id=p_to and v_prior.members=p_members then return p_request; end if;
    raise exception using errcode='22023',message='Identificador de traslado ya utilizado';
  end if;
  -- Validate expected IDs, then lock all assets in the same order used by
  -- link/unlink and custody operations. The parent lock serializes additions.
  if exists(select 1 from jsonb_array_elements(p_members) x
    where jsonb_typeof(x)<>'object' or not (x ?& array['asset_id','revision','link_id'])
      or jsonb_typeof(x->'asset_id') is distinct from 'string'
      or (x->>'asset_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise exception using errcode='22023',message='Identidades de conjunto inválidas'; end if;
  select array_agg((x->>'asset_id')::uuid order by (x->>'asset_id')::uuid) into v_ids from jsonb_array_elements(p_members) x;
  if not p_parent=any(v_ids) or (select count(distinct x) from unnest(v_ids) x)<>cardinality(v_ids) then
    raise exception using errcode='22023',message='Identidades de conjunto inválidas'; end if;
  perform id from public.inventory_assets where id=any(v_ids) order by id for update;
  if (select count(*) from public.inventory_assets where id=any(v_ids))<>cardinality(v_ids) then
    raise exception using errcode='40001',message='Conjunto cambió; vuelve a consultar'; end if;
  perform id from public.inventory_locations where id in (p_from,p_to) order by id for share;
  if (select count(*) from public.inventory_locations where id in (p_from,p_to) and active)<>2 then
    raise exception using errcode='22023',message='Origen o destino no disponible'; end if;
  -- Fresh comparison after locks: exact membership, link IDs and revisions,
  -- same non-null origin and no active custody. Never partially update.
  v_preview:=public.inventory_group_transfer_preview(p_parent);
  if v_preview->'manifest' is distinct from p_members or v_preview->>'from_id' is distinct from p_from::text then
    raise exception using errcode='40001',message='Conjunto, origen o revisión cambió; vuelve a consultar'; end if;
  v_now:=clock_timestamp();
  v_hash:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('group-transfer:'||p_request::text,'UTF8')),'hex');
  insert into public.inventory_group_transfers(request_id,actor_id,parent_asset_id,from_id,to_id,members,occurred_at)
    values(p_request,v_actor,p_parent,p_from,p_to,p_members,v_now);
  update public.inventory_assets set location_id=p_to,revision=revision+1 where id=any(v_ids);
  insert into public.inventory_record_audit(request_id,actor_id,entity,record_id,previous_revision,new_revision,
    changed_fields,payload_hash,occurred_at,transfer_reason,transfer_from_id,transfer_to_id,group_transfer_id)
    select gen_random_uuid(),v_actor,'asset',id,revision-1,revision,array['location_id'],v_hash,v_now,
      'relocation',p_from,p_to,p_request from public.inventory_assets where id=any(v_ids);
  return p_request;
end
$group_transfer$;
revoke all on function inventory_private.transfer_group(uuid,uuid,uuid,uuid,jsonb,boolean) from public,anon,authenticated,service_role;
grant execute on function inventory_private.transfer_group(uuid,uuid,uuid,uuid,jsonb,boolean) to authenticated;

create or replace function public.inventory_transfer_group(
  p_request uuid,p_parent uuid,p_from uuid,p_to uuid,p_members jsonb,p_confirmed boolean
) returns uuid language sql security invoker set search_path=''
as $group_wrapper$ select inventory_private.transfer_group(p_request,p_parent,p_from,p_to,p_members,p_confirmed); $group_wrapper$;
revoke all on function public.inventory_transfer_group(uuid,uuid,uuid,uuid,jsonb,boolean) from public,anon,authenticated,service_role;
grant execute on function public.inventory_transfer_group(uuid,uuid,uuid,uuid,jsonb,boolean) to authenticated;

-- Fase 4N: physically verified observation OR explicitly chosen reconciliation.
-- Observation never changes stock. Reconciliation is one atomic count plus
-- adjustment movement, not a silent correction of workbook quantities.
create or replace function inventory_private.record_stock_count(
  p_request uuid,p_stock uuid,p_expected integer,p_revision bigint,p_counted integer,p_action text,p_confirmed boolean
) returns uuid language plpgsql security definer set search_path=''
as $stock_count$
declare
  v_actor uuid:=auth.uid(); v_prior public.inventory_stock_counts%rowtype;
  v_stock public.inventory_stock%rowtype; v_product uuid; v_location uuid;
  v_movement uuid; v_now timestamptz;
begin
  if v_actor is null or not (public.is_super_admin() or (public.is_it() and public.is_admin())) then
    raise exception using errcode='42501',message='Conteo reservado a administradores autorizados'; end if;
  if p_request is null or p_stock is null or p_expected is null or p_expected<0
    or p_revision is null or p_revision<1 or p_revision>=9007199254740991
    or p_counted is null or p_counted<0 or p_action is null or p_action not in ('observe','reconcile')
    or p_confirmed is distinct from true or (p_action='reconcile' and p_counted=p_expected) then
    raise exception using errcode='22023',message='Conteo o confirmación inválida'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('inventory-stock-count:'||p_request::text,0));
  select * into v_prior from public.inventory_stock_counts where request_id=p_request;
  if found then
    if v_prior.actor_id=v_actor and v_prior.stock_id=p_stock and v_prior.expected_revision=p_revision
      and v_prior.registered_quantity=p_expected and v_prior.counted_quantity=p_counted and v_prior.action=p_action then
      return p_request;
    end if;
    raise exception using errcode='22023',message='Identificador de conteo ya utilizado';
  end if;
  select product_id,location_id into v_product,v_location from public.inventory_stock where id=p_stock;
  if not found then raise exception using errcode='22023',message='Existencia no disponible'; end if;
  perform id from public.inventory_products where id=v_product and active for share;
  if not found then raise exception using errcode='22023',message='Producto no disponible'; end if;
  perform id from public.inventory_locations where id=v_location and active for share;
  if not found then raise exception using errcode='22023',message='Ubicación no disponible'; end if;
  select * into v_stock from public.inventory_stock where id=p_stock for update;
  if not found or v_stock.product_id<>v_product or v_stock.location_id<>v_location
    or v_stock.revision<>p_revision or v_stock.quantity<>p_expected then
    raise exception using errcode='40001',message='Saldo o revisión cambió; vuelve a verificar el conteo'; end if;
  v_now:=clock_timestamp();
  if p_action='reconcile' then
    update public.inventory_stock set quantity=p_counted where id=p_stock;
    insert into public.inventory_stock_movements(stock_id,delta,quantity_before,quantity_after,reason,actor_id,occurred_at)
      values(p_stock,p_counted-p_expected,p_expected,p_counted,'adjustment',v_actor,v_now)
      returning id into v_movement;
  end if;
  insert into public.inventory_stock_counts(request_id,stock_id,actor_id,expected_revision,registered_quantity,
    counted_quantity,action,movement_id,occurred_at)
    values(p_request,p_stock,v_actor,p_revision,p_expected,p_counted,p_action,v_movement,v_now);
  return p_request;
end
$stock_count$;
revoke all on function inventory_private.record_stock_count(uuid,uuid,integer,bigint,integer,text,boolean)
  from public,anon,authenticated,service_role;
grant execute on function inventory_private.record_stock_count(uuid,uuid,integer,bigint,integer,text,boolean) to authenticated;

create or replace function public.inventory_record_stock_count(
  p_request uuid,p_stock uuid,p_expected integer,p_revision bigint,p_counted integer,p_action text,p_confirmed boolean
) returns uuid language sql security invoker set search_path=''
as $stock_count_wrapper$
  select inventory_private.record_stock_count(p_request,p_stock,p_expected,p_revision,p_counted,p_action,p_confirmed);
$stock_count_wrapper$;
revoke all on function public.inventory_record_stock_count(uuid,uuid,integer,bigint,integer,text,boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.inventory_record_stock_count(uuid,uuid,integer,bigint,integer,text,boolean) to authenticated;

create or replace function public.inventory_stock_count_history(p_stock uuid,p_offset integer default 0)
returns jsonb language plpgsql stable security invoker set search_path=''
as $stock_count_history$
declare v_data jsonb;
begin
  if auth.uid() is null or not (public.is_it() or public.is_super_admin()) then
    raise exception using errcode='42501',message='Acceso a inventarios denegado'; end if;
  if p_stock is null or p_offset is null or p_offset not between 0 and 100000 or mod(p_offset,25)<>0 then
    raise exception using errcode='22023',message='Consulta inválida'; end if;
  if not exists(select 1 from public.inventory_stock where id=p_stock) then return null; end if;
  with candidates as (
    select request_id,stock_id,actor_id,expected_revision,registered_quantity,counted_quantity,action,movement_id,occurred_at
    from public.inventory_stock_counts where stock_id=p_stock order by occurred_at desc,request_id desc limit 26 offset p_offset
  )
  select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(r) order by r.occurred_at desc,r.request_id desc)
    from (select * from candidates order by occurred_at desc,request_id desc limit 25) r),'[]'::jsonb),
    'more',(select count(*)>25 from candidates)) into v_data;
  return v_data;
end
$stock_count_history$;
revoke all on function public.inventory_stock_count_history(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.inventory_stock_count_history(uuid,integer) to authenticated;
