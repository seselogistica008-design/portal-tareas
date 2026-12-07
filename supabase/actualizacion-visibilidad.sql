-- ============================================================
--  Actualización de visibilidad por rol
--  Portal de Tareas · Sesé
--
--  Ejecutar una vez en Supabase → SQL Editor → New query.
--
--  Resultado:
--   · Administradores: ven todas las tareas.
--   · Miembros: ven solo sus tareas asignadas y las de
--     "Todo el equipo". No ven tareas de otras personas.
-- ============================================================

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

revoke execute on function public.can_view_task(uuid) from anon;
grant execute on function public.can_view_task(uuid) to authenticated;

-- ============================================================
-- Tareas
-- ============================================================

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

-- ============================================================
-- Comentarios
-- ============================================================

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
