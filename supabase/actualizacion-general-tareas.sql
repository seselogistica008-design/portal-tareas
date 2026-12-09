-- ============================================================
--  Portal de Tareas · Sesé
--  Corregir permisos de tareas para el administrador general
--
--  Ejecutar una vez en Supabase → SQL Editor → New query.
--  Es idempotente: se puede volver a ejecutar.
--
--  Qué corrige:
--   - Reinstala las funciones que usan las políticas RLS.
--   - Recrea las políticas de tareas con el bypass del admin general.
--   - Asegura los permisos de ejecución para usuarios autenticados.
--   - Refresca el esquema de PostgREST.
-- ============================================================

begin;

-- 1. Funciones de permisos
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

-- 2. Permisos de las funciones
revoke execute on function public.is_active() from public;
revoke execute on function public.is_admin() from public;
revoke execute on function public.is_super_admin() from public;
revoke execute on function public.current_department() from public;
revoke execute on function public.is_area_admin() from public;
revoke execute on function public.can_view_task(uuid) from public;

grant execute on function public.is_active() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_super_admin() to authenticated;
grant execute on function public.current_department() to authenticated;
grant execute on function public.is_area_admin() to authenticated;
grant execute on function public.can_view_task(uuid) to authenticated;

-- 3. Políticas de tareas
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
            select 1
            from public.profiles p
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
          or (
            assignee_id is null
            and public.current_department() <> 'hr'
          )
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
            select 1
            from public.profiles p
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
          or (
            assignee_id is null
            and public.current_department() <> 'hr'
          )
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

-- 4. El historial usa can_view_task; refrescamos su política por si quedó vieja.
drop policy if exists "task_history_select_visible" on public.task_history;
create policy "task_history_select_visible"
  on public.task_history
  for select
  to authenticated
  using (
    public.is_active()
    and public.can_view_task(task_id)
  );

notify pgrst, 'reload schema';

commit;
