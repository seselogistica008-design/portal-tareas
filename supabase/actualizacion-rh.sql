-- ============================================================
--  Portal de Tareas · Sesé
--  Actualización: área/departamento del perfil
--
--  Solo añade una etiqueta visible ("Recursos Humanos"). No concede
--  permisos adicionales ni crea tablas nuevas.
--
--  Ejecutar una vez en Supabase → SQL Editor → New query.
-- ============================================================

alter table public.profiles
  add column if not exists department text not null default 'general';

alter table public.profiles
  drop constraint if exists profiles_department_check;

alter table public.profiles
  add constraint profiles_department_check
  check (department in ('general', 'hr'));

-- Un miembro no puede cambiarse el área por su cuenta; solo un
-- administrador puede hacerlo desde Administración.
create or replace function public.protect_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- auth.uid() es null en el SQL Editor o con una clave de servicio:
  -- esas operaciones administrativas se permiten.
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role
       or new.active is distinct from old.active
       or new.email is distinct from old.email
       or new.id is distinct from old.id
       or new.department is distinct from old.department then
      raise exception 'No tienes permiso para cambiar el rol, el estado, el correo o el área.';
    end if;
  end if;

  if new.email is distinct from old.email then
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
