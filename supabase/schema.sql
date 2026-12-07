-- ============================================================
--  Portal de Tareas · Sesé
--  Esquema completo para Supabase (PostgreSQL + Auth + RLS)
--
--  Para una instalación nueva:
--   1. Abre tu proyecto en https://supabase.com
--   2. Ve a "SQL Editor" → "New query"
--   3. Pega todo este archivo y pulsa "Run"
--
--  Si la base de datos ya existe, ejecuta en su lugar:
--   supabase/actualizacion-visibilidad.sql
-- ============================================================

create extension if not exists "pgcrypto";

-- ============================================================
-- 1. Tablas
-- ============================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  email text not null default '',
  role text not null default 'member' check (role in ('admin', 'member')),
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
  assignee_id uuid references public.profiles(id) on delete set null,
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
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists tasks_status_idx on public.tasks(status);
create index if not exists tasks_assignee_idx on public.tasks(assignee_id);
create index if not exists comments_task_idx on public.comments(task_id);
create index if not exists profiles_active_idx on public.profiles(active);
create index if not exists resources_category_idx on public.resources(category);
create index if not exists resources_created_idx on public.resources(created_at desc);

-- ============================================================
-- 2. Funciones de permisos
-- ============================================================

create or replace function public.is_active()
returns boolean
language sql
stable
security definer
set search_path = public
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
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active = true
      and p.role = 'admin'
  );
$$;

create or replace function public.can_view_task(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.tasks t
    where t.id = p_task_id
      and public.is_active()
      and (
        public.is_admin()
        or t.assignee_id = auth.uid()
        or t.assignee_id is null
      )
  );
$$;

-- ============================================================
-- 3. Perfil automático al crear un usuario en Supabase Auth
-- ============================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  first_user boolean;
  display_name text;
begin
  select not exists (select 1 from public.profiles) into first_user;

  display_name := coalesce(
    nullif(new.raw_user_meta_data->>'name', ''),
    split_part(coalesce(new.email, 'usuario'), '@', 1)
  );

  insert into public.profiles (id, name, email, role, active, color)
  values (
    new.id,
    left(display_name, 80),
    coalesce(new.email, ''),
    case when first_user then 'admin' else 'member' end,
    first_user,
    '#0066f9'
  );

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Si ya existían usuarios de Auth antes de este esquema, se crean sus perfiles.
-- Si no hay ningún administrador, el usuario más antiguo queda como admin activo.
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

update public.profiles p
set role = 'admin', active = true
where p.id = (
  select u.id
  from auth.users u
  order by u.created_at asc
  limit 1
)
and not exists (
  select 1 from public.profiles a
  where a.role = 'admin' and a.active = true
);

-- ============================================================
-- 4. Actualizar updated_at en tareas
-- ============================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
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
  -- esas operaciones administrativas se permiten.
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role
       or new.active is distinct from old.active
       or new.email is distinct from old.email
       or new.id is distinct from old.id then
      raise exception 'No tienes permiso para cambiar el rol, el estado o el correo.';
    end if;
  end if;

  if new.email is distinct from old.email then
    raise exception 'El correo se gestiona desde Supabase Auth.';
  end if;

  if old.role = 'admin' and old.active
     and (new.role <> 'admin' or new.active = false)
     and not exists (
       select 1
       from public.profiles p
       where p.id <> old.id
         and p.role = 'admin'
         and p.active = true
     ) then
    raise exception 'Debe quedar al menos un administrador activo.';
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_protect on public.profiles;
create trigger profiles_protect
  before update on public.profiles
  for each row execute function public.protect_profile_update();

-- ============================================================
-- 6. Row Level Security
-- ============================================================

alter table public.profiles enable row level security;
alter table public.tasks enable row level security;
alter table public.comments enable row level security;
alter table public.resources enable row level security;

-- Perfiles
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select"
  on public.profiles
  for select
  to authenticated
  using (id = auth.uid() or public.is_active());

drop policy if exists "profiles_update_own_or_admin" on public.profiles;
create policy "profiles_update_own_or_admin"
  on public.profiles
  for update
  to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- Tareas: los administradores ven todo; los miembros solo lo suyo
-- (tareas asignadas a ellos o a "Todo el equipo").
drop policy if exists "tasks_select_active" on public.tasks;
drop policy if exists "tasks_select_visible" on public.tasks;
create policy "tasks_select_visible"
  on public.tasks
  for select
  to authenticated
  using (
    public.is_active()
    and (
      public.is_admin()
      or assignee_id = auth.uid()
      or assignee_id is null
    )
  );

drop policy if exists "tasks_insert_active" on public.tasks;
drop policy if exists "tasks_insert_visible" on public.tasks;
create policy "tasks_insert_visible"
  on public.tasks
  for insert
  to authenticated
  with check (
    public.is_active()
    and created_by = auth.uid()
    and (
      public.is_admin()
      or assignee_id = auth.uid()
      or assignee_id is null
    )
  );

drop policy if exists "tasks_update_active" on public.tasks;
drop policy if exists "tasks_update_visible" on public.tasks;
create policy "tasks_update_visible"
  on public.tasks
  for update
  to authenticated
  using (
    public.is_active()
    and (
      public.is_admin()
      or assignee_id = auth.uid()
      or assignee_id is null
    )
  )
  with check (
    public.is_active()
    and (
      public.is_admin()
      or assignee_id = auth.uid()
      or assignee_id is null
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
      public.is_admin()
      or (
        created_by = auth.uid()
        and (assignee_id = auth.uid() or assignee_id is null)
      )
    )
  );

-- Comentarios: solo de tareas visibles para el usuario.
drop policy if exists "comments_select_active" on public.comments;
drop policy if exists "comments_select_visible" on public.comments;
create policy "comments_select_visible"
  on public.comments
  for select
  to authenticated
  using (
    public.is_active()
    and public.can_view_task(task_id)
  );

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
    public.is_active()
    and (public.is_admin() or user_id = auth.uid())
    and public.can_view_task(task_id)
  );

-- Recursos / enlaces útiles
drop policy if exists "resources_select_active" on public.resources;
create policy "resources_select_active"
  on public.resources
  for select
  to authenticated
  using (public.is_active());

drop policy if exists "resources_insert_active" on public.resources;
create policy "resources_insert_active"
  on public.resources
  for insert
  to authenticated
  with check (public.is_active() and created_by = auth.uid());

drop policy if exists "resources_update_owner_or_admin" on public.resources;
create policy "resources_update_owner_or_admin"
  on public.resources
  for update
  to authenticated
  using (public.is_active() and (public.is_admin() or created_by = auth.uid()))
  with check (public.is_active() and (public.is_admin() or created_by = auth.uid()));

drop policy if exists "resources_delete_owner_or_admin" on public.resources;
create policy "resources_delete_owner_or_admin"
  on public.resources
  for delete
  to authenticated
  using (public.is_active() and (public.is_admin() or created_by = auth.uid()));

-- ============================================================
-- 7. Permisos de las tablas y funciones
-- ============================================================

revoke all on public.profiles, public.tasks, public.comments, public.resources from anon;
grant select, insert, update, delete on public.profiles, public.tasks, public.comments, public.resources to authenticated;

revoke execute on function public.is_active() from anon;
revoke execute on function public.is_admin() from anon;
revoke execute on function public.can_view_task(uuid) from anon;

grant execute on function public.is_active() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.can_view_task(uuid) to authenticated;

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

drop policy if exists "task_history_select_visible" on public.task_history;
create policy "task_history_select_visible"
  on public.task_history
  for select
  to authenticated
  using (
    public.is_active()
    and public.can_view_task(task_id)
  );

revoke all on public.task_history from anon;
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

  if new.assignee_id is distinct from old.assignee_id then
    insert into public.task_history (task_id, user_id, action, old_value, new_value)
    values (new.id, auth.uid(), 'assignee', old.assignee_id::text, new.assignee_id::text);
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
create policy "task_attachments_select_visible"
  on public.task_attachments
  for select
  to authenticated
  using (
    public.is_active()
    and public.can_view_task(task_id)
  );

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
    and (public.is_admin() or uploaded_by = auth.uid())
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
    and (public.is_admin() or owner = auth.uid())
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.can_view_task(((storage.foldername(name))[1])::uuid)
  );

