-- ============================================================
--  Portal de Tareas · Sesé
--  Actualización: visibilidad restringida para Recursos Humanos
--
--  Requiere haber ejecutado antes actualizacion-rh.sql (columna
--  department). Este archivo se puede ejecutar varias veces.
--
--  Qué hace:
--   - Los usuarios de RH (no administradores) solo ven sus propias
--     tareas, nunca las de "Todo el equipo" ni las de otras personas.
--   - Los recursos generales dejan de ser visibles para RH; solo ven
--     los marcados con audience = 'hr'.
--   - Los usuarios normales siguen viendo los recursos audience = 'all'.
--   - No crea tablas nuevas ni módulos de RH.
-- ============================================================

alter table public.profiles
  add column if not exists department text not null default 'general';

alter table public.profiles
  drop constraint if exists profiles_department_check;

alter table public.profiles
  add constraint profiles_department_check
  check (department in ('general', 'hr'));

-- Solo un administrador puede cambiar el área, aunque este archivo se
-- ejecute sin haber ejecutado antes actualizacion-rh.sql.
create or replace function public.protect_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role
       or new.active is distinct from old.active
       or new.email is distinct from old.email
       or new.id is distinct from old.id
       or new.department is distinct from old.department then
      raise exception 'No tienes permiso para cambiar el rol, el estado, el correo o el área.';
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

create or replace function public.is_hr()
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
      and p.department = 'hr'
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
        or (public.is_hr() and t.assignee_id = auth.uid())
        or (
          not public.is_hr()
          and (t.assignee_id = auth.uid() or t.assignee_id is null)
        )
      )
  );
$$;

-- Tareas: RH solo ve las suyas; los miembros normales mantienen su
-- visibilidad actual (suyas + "Todo el equipo").
drop policy if exists "tasks_select_active" on public.tasks;
drop policy if exists "tasks_insert_active" on public.tasks;
drop policy if exists "tasks_update_active" on public.tasks;
drop policy if exists "tasks_delete_admin_or_creator" on public.tasks;
drop policy if exists "tasks_select_visible" on public.tasks;
create policy "tasks_select_visible"
  on public.tasks
  for select
  to authenticated
  using (
    public.is_active()
    and (
      public.is_admin()
      or (public.is_hr() and assignee_id = auth.uid())
      or (
        not public.is_hr()
        and (assignee_id = auth.uid() or assignee_id is null)
      )
    )
  );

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
      or (public.is_hr() and assignee_id = auth.uid())
      or (
        not public.is_hr()
        and (assignee_id = auth.uid() or assignee_id is null)
      )
    )
  );

drop policy if exists "tasks_update_visible" on public.tasks;
create policy "tasks_update_visible"
  on public.tasks
  for update
  to authenticated
  using (
    public.is_active()
    and (
      public.is_admin()
      or (public.is_hr() and assignee_id = auth.uid())
      or (
        not public.is_hr()
        and (assignee_id = auth.uid() or assignee_id is null)
      )
    )
  )
  with check (
    public.is_active()
    and (
      public.is_admin()
      or (public.is_hr() and assignee_id = auth.uid())
      or (
        not public.is_hr()
        and (assignee_id = auth.uid() or assignee_id is null)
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
      public.is_admin()
      or (
        public.is_hr()
        and created_by = auth.uid()
        and assignee_id = auth.uid()
      )
      or (
        not public.is_hr()
        and created_by = auth.uid()
        and (assignee_id = auth.uid() or assignee_id is null)
      )
    )
  );

-- Comentarios: se recrean para que las políticas antiguas no amplíen
-- la visibilidad de las tareas restringidas.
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

-- Recursos: audience = 'all' para el equipo, 'hr' solo para RH.
alter table public.resources
  add column if not exists audience text not null default 'all';

alter table public.resources
  drop constraint if exists resources_audience_check;

alter table public.resources
  add constraint resources_audience_check
  check (audience in ('all', 'hr'));

drop policy if exists "resources_select_active" on public.resources;
create policy "resources_select_active"
  on public.resources
  for select
  to authenticated
  using (
    public.is_active()
    and (
      public.is_admin()
      or (public.is_hr() and audience = 'hr')
      or (not public.is_hr() and audience = 'all')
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
      public.is_admin()
      or (public.is_hr() and audience in ('all', 'hr'))
      or (not public.is_hr() and audience = 'all')
    )
  );

drop policy if exists "resources_update_owner_or_admin" on public.resources;
create policy "resources_update_owner_or_admin"
  on public.resources
  for update
  to authenticated
  using (public.is_active() and (public.is_admin() or created_by = auth.uid()))
  with check (
    public.is_active()
    and (public.is_admin() or created_by = auth.uid())
    and (
      public.is_admin()
      or (public.is_hr() and audience in ('all', 'hr'))
      or (not public.is_hr() and audience = 'all')
    )
  );

revoke execute on function public.is_hr() from anon;
grant execute on function public.is_hr() to authenticated;
