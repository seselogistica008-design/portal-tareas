-- Endurecimiento de perfiles, tareas y funciones.
-- Ejecutar una vez en el SQL Editor de Supabase sobre una base existente.

begin;

-- 1. Permitir que el trigger de Auth sincronice el correo del perfil.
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

  if new.email is distinct from old.email and auth.uid() is not null then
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

-- 2. Sincronizar profiles.email cuando cambie el correo en Auth.
create or replace function public.handle_user_email_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is distinct from old.email then
    update public.profiles
    set email = coalesce(new.email, '')
    where id = new.id;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated
  after update of email on auth.users
  for each row execute function public.handle_user_email_update();

-- 3. Impedir que un miembro cambie el creador de una tarea.
create or replace function public.protect_task_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.created_by is distinct from old.created_by
       or new.id is distinct from old.id then
      raise exception 'No puedes cambiar el creador de la tarea.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists tasks_protect on public.tasks;
create trigger tasks_protect
  before update on public.tasks
  for each row execute function public.protect_task_update();

-- 4. Las funciones helper no deben ser ejecutables por PUBLIC.
revoke execute on function public.is_active() from public;
revoke execute on function public.is_admin() from public;
revoke execute on function public.is_hr() from public;
revoke execute on function public.can_view_task(uuid) from public;

grant execute on function public.is_active() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_hr() to authenticated;
grant execute on function public.can_view_task(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
