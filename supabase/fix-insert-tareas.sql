-- ============================================================
--  Portal de Tareas · Sesé
--  Fix: INSERT de tareas para administradores
--
--  Ejecutar en Supabase → SQL Editor → New query.
--  La validación va en una función security definer para que
--  pueda leer profiles sin quedar bloqueada por RLS.
-- ============================================================

begin;

create or replace function public.can_create_task(
  p_department text,
  p_assignee uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles me
    where me.id = auth.uid()
      and me.active = true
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

revoke execute on function public.can_create_task(text, uuid) from public;
grant execute on function public.can_create_task(text, uuid) to authenticated;

drop policy if exists "tasks_insert_active" on public.tasks;
drop policy if exists "tasks_insert_visible" on public.tasks;

create policy "tasks_insert_visible"
  on public.tasks
  for insert
  to authenticated
  with check (
    created_by = auth.uid()
    and public.can_create_task(department, assignee_id)
  );

notify pgrst, 'reload schema';

commit;
