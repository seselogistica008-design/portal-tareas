-- ============================================================
--  Portal de Tareas · Sesé
--  Eliminación de usuarios desde Administración
--
--  Ejecutar una vez en Supabase → SQL Editor → New query.
--  La función solo puede ejecutarla un administrador activo.
-- ============================================================

create or replace function public.admin_delete_user(target_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador puede eliminar usuarios.';
  end if;

  if target_id = auth.uid() then
    raise exception 'No puedes eliminar tu propia cuenta.';
  end if;

  if not exists (
    select 1
    from public.profiles p
    where p.id = target_id
  ) then
    raise exception 'Usuario no encontrado.';
  end if;

  if exists (
    select 1
    from public.profiles p
    where p.id = target_id
      and p.role = 'admin'
      and p.active = true
  ) and not exists (
    select 1
    from public.profiles p
    where p.id <> target_id
      and p.role = 'admin'
      and p.active = true
  ) then
    raise exception 'Debe quedar al menos un administrador activo.';
  end if;

  -- El perfil se elimina en cascada por la relación con auth.users.
  delete from auth.users where id = target_id;
end;
$$;

revoke all on function public.admin_delete_user(uuid) from public;
revoke all on function public.admin_delete_user(uuid) from anon;
grant execute on function public.admin_delete_user(uuid) to authenticated;
