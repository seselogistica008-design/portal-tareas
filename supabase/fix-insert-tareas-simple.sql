-- ============================================================
--  Portal de Tareas · Sesé
--  HOTFIX TEMPORAL: permitir INSERT de tareas autenticadas
--
--  Ejecutar en Supabase → SQL Editor → New query.
--  Luego probar crear la tarea. Si funciona, después se puede
--  volver a poner la validación de área.
-- ============================================================

begin;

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
