-- ============================================================
--  Portal de Tareas · Sesé
--  HOTFIX: INSERT de tareas para usuarios autenticados
--
--  Ejecutar en Supabase → SQL Editor → New query.
--  Es el último parche: fuerza created_by y deja una política
--  mínima de INSERT. Luego se puede endurecer por área.
-- ============================================================

begin;

-- 1. El creador siempre es el usuario autenticado.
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

revoke execute on function public.set_task_creator() from public;
grant execute on function public.set_task_creator() to authenticated;

drop trigger if exists tasks_set_creator on public.tasks;
create trigger tasks_set_creator
  before insert on public.tasks
  for each row execute function public.set_task_creator();

-- 2. Política mínima de INSERT.
drop policy if exists "tasks_insert_active" on public.tasks;
drop policy if exists "tasks_insert_visible" on public.tasks;

create policy "tasks_insert_visible"
  on public.tasks
  for insert
  to authenticated
  with check (
    created_by = auth.uid()
  );

notify pgrst, 'reload schema';

commit;
