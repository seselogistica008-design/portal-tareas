-- ============================================================
--  Portal de Tareas · Sesé
--  HOTFIX: el administrador general puede crear y ver tareas
--
--  Ejecutar en Supabase → SQL Editor → New query.
--  Es idempotente.
--
--  Este archivo evita depender de is_super_admin()/is_area_admin()
--  dentro de las políticas de tareas. Verifica el perfil directamente
--  contra auth.uid(), así una función vieja o sin permiso no bloquea.
-- ============================================================

begin;

-- 1. Visibilidad de tareas: consulta directa al perfil.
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
      and exists (
        select 1
        from public.profiles me
        where me.id = auth.uid()
          and me.active = true
      )
      and (
        exists (
          select 1
          from public.profiles me
          where me.id = auth.uid()
            and me.active = true
            and me.role = 'admin'
            and me.is_super_admin = true
        )
        or t.assignee_id = auth.uid()
        or (
          exists (
            select 1
            from public.profiles me
            where me.id = auth.uid()
              and me.active = true
              and me.role = 'admin'
              and me.is_super_admin = false
          )
          and t.department = (
            select me.department
            from public.profiles me
            where me.id = auth.uid()
              and me.active = true
            limit 1
          )
        )
        or (
          not exists (
            select 1
            from public.profiles me
            where me.id = auth.uid()
              and me.active = true
              and me.role = 'admin'
              and me.is_super_admin = false
          )
          and (
            select me.department
            from public.profiles me
            where me.id = auth.uid()
              and me.active = true
            limit 1
          ) <> 'hr'
          and t.department = (
            select me.department
            from public.profiles me
            where me.id = auth.uid()
              and me.active = true
            limit 1
          )
          and t.assignee_id is null
        )
      )
  );
$$;

revoke execute on function public.can_view_task(uuid) from public;
grant execute on function public.can_view_task(uuid) to authenticated;

-- 2. Trigger de historial: debe poder escribir aunque el usuario tenga RLS.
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

alter function public.log_task_history() owner to postgres;
revoke execute on function public.log_task_history() from public;
grant execute on function public.log_task_history() to authenticated;

-- 3. Políticas de tareas
drop policy if exists "tasks_select_active" on public.tasks;
drop policy if exists "tasks_insert_active" on public.tasks;
drop policy if exists "tasks_update_active" on public.tasks;
drop policy if exists "tasks_delete_admin_or_creator" on public.tasks;
drop policy if exists "tasks_select_visible" on public.tasks;
drop policy if exists "tasks_insert_visible" on public.tasks;
drop policy if exists "tasks_update_visible" on public.tasks;
drop policy if exists "tasks_delete_visible" on public.tasks;

create policy "tasks_select_visible"
  on public.tasks
  for select
  to authenticated
  using (public.can_view_task(id));

create policy "tasks_insert_visible"
  on public.tasks
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.profiles me
      where me.id = auth.uid()
        and me.active = true
    )
    and created_by = auth.uid()
    and (
      exists (
        select 1
        from public.profiles me
        where me.id = auth.uid()
          and me.active = true
          and me.role = 'admin'
          and me.is_super_admin = true
      )
      or (
        exists (
          select 1
          from public.profiles me
          where me.id = auth.uid()
            and me.active = true
            and me.role = 'admin'
            and me.is_super_admin = false
        )
        and department = (
          select me.department
          from public.profiles me
          where me.id = auth.uid()
            and me.active = true
          limit 1
        )
        and (
          assignee_id is null
          or exists (
            select 1
            from public.profiles p
            where p.id = assignee_id
              and p.department = (
                select me.department
                from public.profiles me
                where me.id = auth.uid()
                  and me.active = true
                limit 1
              )
          )
        )
      )
      or (
        not exists (
          select 1
          from public.profiles me
          where me.id = auth.uid()
            and me.active = true
            and me.role = 'admin'
            and me.is_super_admin = false
        )
        and department = (
          select me.department
          from public.profiles me
          where me.id = auth.uid()
            and me.active = true
          limit 1
        )
        and (
          assignee_id = auth.uid()
          or (
            assignee_id is null
            and (
              select me.department
              from public.profiles me
              where me.id = auth.uid()
                and me.active = true
              limit 1
            ) <> 'hr'
          )
        )
      )
    )
  );

create policy "tasks_update_visible"
  on public.tasks
  for update
  to authenticated
  using (public.can_view_task(id))
  with check (
    exists (
      select 1
      from public.profiles me
      where me.id = auth.uid()
        and me.active = true
    )
    and (
      exists (
        select 1
        from public.profiles me
        where me.id = auth.uid()
          and me.active = true
          and me.role = 'admin'
          and me.is_super_admin = true
      )
      or (
        exists (
          select 1
          from public.profiles me
          where me.id = auth.uid()
            and me.active = true
            and me.role = 'admin'
            and me.is_super_admin = false
        )
        and department = (
          select me.department
          from public.profiles me
          where me.id = auth.uid()
            and me.active = true
          limit 1
        )
        and (
          assignee_id is null
          or exists (
            select 1
            from public.profiles p
            where p.id = assignee_id
              and p.department = (
                select me.department
                from public.profiles me
                where me.id = auth.uid()
                  and me.active = true
                limit 1
              )
          )
        )
      )
      or (
        not exists (
          select 1
          from public.profiles me
          where me.id = auth.uid()
            and me.active = true
            and me.role = 'admin'
            and me.is_super_admin = false
        )
        and department = (
          select me.department
          from public.profiles me
          where me.id = auth.uid()
            and me.active = true
          limit 1
        )
        and (
          assignee_id = auth.uid()
          or (
            assignee_id is null
            and (
              select me.department
              from public.profiles me
              where me.id = auth.uid()
                and me.active = true
              limit 1
            ) <> 'hr'
          )
        )
      )
    )
  );

create policy "tasks_delete_visible"
  on public.tasks
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.profiles me
      where me.id = auth.uid()
        and me.active = true
    )
    and (
      exists (
        select 1
        from public.profiles me
        where me.id = auth.uid()
          and me.active = true
          and me.role = 'admin'
          and me.is_super_admin = true
      )
      or (
        exists (
          select 1
          from public.profiles me
          where me.id = auth.uid()
            and me.active = true
            and me.role = 'admin'
            and me.is_super_admin = false
        )
        and department = (
          select me.department
          from public.profiles me
          where me.id = auth.uid()
            and me.active = true
          limit 1
        )
        and public.can_view_task(id)
      )
      or (
        not exists (
          select 1
          from public.profiles me
          where me.id = auth.uid()
            and me.active = true
            and me.role = 'admin'
            and me.is_super_admin = false
        )
        and created_by = auth.uid()
        and (
          select me.department
          from public.profiles me
          where me.id = auth.uid()
            and me.active = true
          limit 1
        ) <> 'hr'
        and (assignee_id = auth.uid() or assignee_id is null)
      )
      or (
        not exists (
          select 1
          from public.profiles me
          where me.id = auth.uid()
            and me.active = true
            and me.role = 'admin'
            and me.is_super_admin = false
        )
        and created_by = auth.uid()
        and (
          select me.department
          from public.profiles me
          where me.id = auth.uid()
            and me.active = true
          limit 1
        ) = 'hr'
        and assignee_id = auth.uid()
      )
    )
  );

-- 4. Historial: lectura y escritura del trigger.
drop policy if exists "task_history_select_visible" on public.task_history;
create policy "task_history_select_visible"
  on public.task_history
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.profiles me
      where me.id = auth.uid()
        and me.active = true
    )
    and public.can_view_task(task_id)
  );

drop policy if exists "task_history_insert_visible" on public.task_history;
create policy "task_history_insert_visible"
  on public.task_history
  for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and public.can_view_task(task_id)
  );

grant insert on public.task_history to authenticated;

notify pgrst, 'reload schema';

commit;
