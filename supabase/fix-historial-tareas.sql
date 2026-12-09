-- ============================================================
--  Portal de Tareas · Sesé
--  Fix puntual: el trigger de historial no debe bloquear tareas
--
--  Ejecutar en Supabase → SQL Editor → New query.
-- ============================================================

begin;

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
