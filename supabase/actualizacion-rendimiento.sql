-- Índices de rendimiento para tareas, perfiles y recursos.
-- Ejecutar una vez en el SQL Editor de Supabase.

begin;

create index if not exists tasks_department_status_idx
  on public.tasks(department, status);

create index if not exists tasks_assignee_status_idx
  on public.tasks(assignee_id, status);

create index if not exists tasks_updated_idx
  on public.tasks(updated_at desc);

create index if not exists comments_task_created_idx
  on public.comments(task_id, created_at);

create index if not exists profiles_department_active_idx
  on public.profiles(department, active);

create index if not exists resources_audience_created_idx
  on public.resources(audience, created_at desc);

notify pgrst, 'reload schema';

commit;
