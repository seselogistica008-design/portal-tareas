-- Administradores por área: general, Sistemas (IT) y RH.
-- Ejecutar una vez en el SQL Editor de Supabase antes de publicar el frontend.
--
-- Ajusta los correos de la sección de datos si en tu base son distintos.

begin;

-- 1. Columnas y restricciones
alter table public.profiles
  add column if not exists is_super_admin boolean not null default false;

alter table public.profiles drop constraint if exists profiles_department_check;
alter table public.profiles
  add constraint profiles_department_check
  check (department in ('general', 'it', 'hr'));

alter table public.tasks
  add column if not exists department text not null default 'general';

alter table public.tasks drop constraint if exists tasks_department_check;
alter table public.tasks
  add constraint tasks_department_check
  check (department in ('general', 'it', 'hr'));

create index if not exists tasks_department_idx on public.tasks(department);

alter table public.resources drop constraint if exists resources_audience_check;
alter table public.resources
  add constraint resources_audience_check
  check (audience in ('all', 'hr', 'both', 'it', 'everyone'));

-- 2. Datos iniciales de los tres administradores
--    Luis: general; María Victoria: IT; Berenice: RH.
update public.profiles
set role = 'admin', is_super_admin = true, active = true, department = 'general'
where lower(email) = 'luis.sandoval@navistar.com';

update public.profiles
set role = 'admin', is_super_admin = false, active = true, department = 'it'
where lower(email) = 'victoria.cruz@grupocese.com';

update public.profiles
set role = 'admin', is_super_admin = false, active = true, department = 'hr'
where lower(email) = 'berenice.guerrero@grupocese.com';

-- Si no coincidió ningún correo, deja al menos un administrador general.
update public.profiles
set is_super_admin = true
where id = (
  select id
  from public.profiles
  where role = 'admin' and active = true
  order by created_at asc
  limit 1
)
and not exists (
  select 1 from public.profiles where is_super_admin = true and active = true
);

-- Las tareas heredan el área del responsable; si no hay, la del creador.
update public.tasks t
set department = coalesce(
  (select p.department from public.profiles p where p.id = t.assignee_id),
  (select p.department from public.profiles p where p.id = t.created_by),
  'general'
);

-- 3. Perfil automático de nuevos usuarios con el primer admin como general.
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

  insert into public.profiles (id, name, email, role, is_super_admin, active, color)
  values (
    new.id,
    left(display_name, 80),
    coalesce(new.email, ''),
    case when first_user then 'admin' else 'member' end,
    first_user,
    first_user,
    '#0066f9'
  );

  return new;
end;
$$;

-- 4. Funciones de permisos
create or replace function public.is_super_admin()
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
      and p.is_super_admin = true
  );
$$;

create or replace function public.current_department()
returns text
language sql
stable
security definer
set search_path = public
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
set search_path = public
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

create or replace function public.is_it()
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
      and p.department = 'it'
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
        public.is_super_admin()
        or t.assignee_id = auth.uid()
        or (public.is_area_admin() and t.department = public.current_department())
        or (
          not public.is_area_admin()
          and public.current_department() <> 'hr'
          and t.department = public.current_department()
          and t.assignee_id is null
        )
      )
  );
$$;

create or replace function public.protect_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;

  if new.id is distinct from old.id then
    raise exception 'No puedes cambiar el identificador del perfil.';
  end if;

  if new.email is distinct from old.email then
    raise exception 'El correo se gestiona desde Supabase Auth.';
  end if;

  if public.is_super_admin() then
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

create or replace function public.admin_delete_user(target_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_super_admin() then
    raise exception 'Solo un administrador general puede eliminar usuarios.';
  end if;

  if target_id = auth.uid() then
    raise exception 'No puedes eliminar tu propia cuenta.';
  end if;

  if not exists (
    select 1 from public.profiles p where p.id = target_id
  ) then
    raise exception 'Usuario no encontrado.';
  end if;

  if exists (
    select 1 from public.profiles p
    where p.id = target_id
      and p.role = 'admin'
      and p.is_super_admin = true
      and p.active = true
  ) and not exists (
    select 1 from public.profiles p
    where p.id <> target_id
      and p.role = 'admin'
      and p.is_super_admin = true
      and p.active = true
  ) then
    raise exception 'Debe quedar al menos un administrador general activo.';
  end if;

  delete from auth.users where id = target_id;
end;
$$;

-- 4. RLS de perfiles
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select"
  on public.profiles
  for select
  to authenticated
  using (
    id = auth.uid()
    or public.is_super_admin()
    or (public.is_active() and department = public.current_department())
  );

drop policy if exists "profiles_update_own_or_admin" on public.profiles;
create policy "profiles_update_own_or_admin"
  on public.profiles
  for update
  to authenticated
  using (
    id = auth.uid()
    or public.is_super_admin()
    or (public.is_area_admin() and department = public.current_department())
  )
  with check (
    id = auth.uid()
    or public.is_super_admin()
    or (public.is_area_admin() and department = public.current_department())
  );

-- 5. RLS de tareas
drop policy if exists "tasks_select_active" on public.tasks;
drop policy if exists "tasks_insert_active" on public.tasks;
drop policy if exists "tasks_update_active" on public.tasks;
drop policy if exists "tasks_delete_admin_or_creator" on public.tasks;
drop policy if exists "tasks_select_visible" on public.tasks;
create policy "tasks_select_visible"
  on public.tasks
  for select
  to authenticated
  using (public.can_view_task(id));

drop policy if exists "tasks_insert_visible" on public.tasks;
create policy "tasks_insert_visible"
  on public.tasks
  for insert
  to authenticated
  with check (
    public.is_active()
    and created_by = auth.uid()
    and (
      public.is_super_admin()
      or (
        public.is_area_admin()
        and department = public.current_department()
        and (
          assignee_id is null
          or exists (
            select 1 from public.profiles p
            where p.id = assignee_id
              and p.department = public.current_department()
          )
        )
      )
      or (
        not public.is_area_admin()
        and department = public.current_department()
        and (
          assignee_id = auth.uid()
          or (assignee_id is null and public.current_department() <> 'hr')
        )
      )
    )
  );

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
        public.is_area_admin()
        and department = public.current_department()
        and (
          assignee_id is null
          or exists (
            select 1 from public.profiles p
            where p.id = assignee_id
              and p.department = public.current_department()
          )
        )
      )
      or (
        not public.is_area_admin()
        and department = public.current_department()
        and (
          assignee_id = auth.uid()
          or (assignee_id is null and public.current_department() <> 'hr')
        )
      )
    )
  );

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
        and (assignee_id = auth.uid() or assignee_id is null)
      )
      or (
        not public.is_area_admin()
        and public.current_department() = 'hr'
        and created_by = auth.uid()
        and assignee_id = auth.uid()
      )
    )
  );

-- 6. Comentarios
drop policy if exists "comments_select_active" on public.comments;
drop policy if exists "comments_insert_active" on public.comments;
drop policy if exists "comments_delete_own_or_admin" on public.comments;
drop policy if exists "comments_select_visible" on public.comments;
create policy "comments_select_visible"
  on public.comments
  for select
  to authenticated
  using (public.is_active() and public.can_view_task(task_id));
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
drop policy if exists "comments_delete_visible" on public.comments;
create policy "comments_delete_visible"
  on public.comments
  for delete
  to authenticated
  using (
    public.is_active()
    and (
      public.is_super_admin()
      or user_id = auth.uid()
      or (public.is_area_admin() and public.can_view_task(task_id))
    )
    and public.can_view_task(task_id)
  );

-- 7. Recursos
drop policy if exists "resources_select_active" on public.resources;
create policy "resources_select_active"
  on public.resources
  for select
  to authenticated
  using (
    public.is_active()
    and (
      public.is_super_admin()
      or audience = 'everyone'
      or (public.is_hr() and audience in ('hr', 'both'))
      or (public.is_it() and audience = 'it')
      or (
        not public.is_hr()
        and not public.is_it()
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
          or (not public.is_hr() and not public.is_it() and audience = 'all')
        )
      )
    )
  );

drop policy if exists "resources_update_owner_or_admin" on public.resources;
create policy "resources_update_owner_or_admin"
  on public.resources
  for update
  to authenticated
  using (
    public.is_active()
    and (
      public.is_super_admin()
      or public.is_area_admin()
      or created_by = auth.uid()
    )
  )
  with check (
    public.is_active()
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
        created_by = auth.uid()
        and not public.is_area_admin()
        and (
          (public.is_hr() and audience = 'hr')
          or (public.is_it() and audience = 'it')
          or (not public.is_hr() and not public.is_it() and audience = 'all')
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
      or (created_by = auth.uid() and audience <> 'everyone')
      or (
        public.is_area_admin()
        and (
          (public.is_hr() and audience in ('hr', 'both'))
          or (public.is_it() and audience = 'it')
        )
      )
    )
  );

-- 8. Adjuntos y avatares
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

-- 9. Permisos de funciones
revoke execute on function public.is_super_admin() from public;
revoke execute on function public.current_department() from public;
revoke execute on function public.is_area_admin() from public;
revoke execute on function public.is_it() from public;
revoke execute on function public.is_admin() from public;

grant execute on function public.is_super_admin() to authenticated;
grant execute on function public.current_department() to authenticated;
grant execute on function public.is_area_admin() to authenticated;
grant execute on function public.is_it() to authenticated;
grant execute on function public.is_admin() to authenticated;

notify pgrst, 'reload schema';

commit;
