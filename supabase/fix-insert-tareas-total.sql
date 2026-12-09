-- ============================================================
--  Portal de Tareas · Sesé
--  HOTFIX TEMPORAL: permitir INSERT autenticado sin condición
--
--  Ejecutar en Supabase → SQL Editor → New query.
--  Sirve para confirmar si el bloqueo es la condición de la fila.
--  Después se puede volver a poner la regla de área/creador.
-- ============================================================

begin;

drop policy if exists "tasks_insert_active" on public.tasks;
drop policy if exists "tasks_insert_visible" on public.tasks;

create policy "tasks_insert_visible"
  on public.tasks
  for insert
  to authenticated
  with check (true);

notify pgrst, 'reload schema';

commit;
