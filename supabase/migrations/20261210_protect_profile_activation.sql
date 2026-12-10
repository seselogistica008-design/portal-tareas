-- ============================================================
-- Migración: solo el administrador general puede aprobar cuentas.
--
-- Reemplaza public.protect_profile_update() para bloquear la transición
-- active = false -> true cuando el actor no es superadministrador.
-- Conserva intactas las protecciones de id, correo, rol, departamento,
-- is_super_admin y último administrador general activo.
--
-- Idempotente: CREATE OR REPLACE de la misma firma; no recrea el trigger.
-- Antes de aplicar, comparar con la definición desplegada en el entorno destino.
-- No ejecutar desde la app. Aplicar con el procedimiento operativo de Supabase.
--
-- Gobernanza: AGENTS.md mantiene las migraciones operativas fuera del repo.
-- Este archivo se incluye únicamente para la revisión del PR #2.
-- supabase/schema.sql contiene la definición canónica equivalente.
-- ============================================================

begin;

create or replace function public.protect_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- auth.uid() es null en el SQL Editor o con una clave de servicio:
  -- esas operaciones administrativas se permiten (incluida la sincronización de Auth).
  -- Este retorno también habilita el bootstrap manual del primer superadmin;
  -- no ejecutar esa promoción con un JWT de usuario.
  if auth.uid() is null then
    return new;
  end if;

  if not public.is_active() then
    raise exception 'Tu cuenta está inactiva.';
  end if;

  -- Solo el administrador general puede aprobar una cuenta pendiente.
  -- Un admin de área conserva la desactivación, pero no la activación.
  if new.active = true and old.active = false and not public.is_super_admin() then
    raise exception 'Solo un administrador general puede aprobar cuentas pendientes.';
  end if;

  if new.id is distinct from old.id then
    raise exception 'No puedes cambiar el identificador del perfil.';
  end if;

  if new.email is distinct from old.email then
    raise exception 'El correo se gestiona desde Supabase Auth.';
  end if;

  if public.is_super_admin() then
    -- Proteger siempre al último administrador general activo.
    if old.role = 'admin' and old.is_super_admin and old.active
       and (new.role <> 'admin' or new.is_super_admin = false or new.active = false)
       and not exists (
         select 1
         from public.profiles p
         where p.id <> old.id
           and p.role = 'admin'
           and p.is_super_admin = true
           and p.active = true
       ) then
      raise exception 'Debe quedar al menos un administrador general activo.';
    end if;

    return new;
  end if;

  if public.is_area_admin() then
    if old.department <> public.current_department() then
      raise exception 'Solo puedes gestionar usuarios de tu área.';
    end if;
    if new.role is distinct from old.role
       or new.department is distinct from old.department
       or new.is_super_admin is distinct from old.is_super_admin then
      raise exception 'Solo un administrador general puede cambiar roles, áreas o superadministradores.';
    end if;

    return new;
  end if;

  if new.role is distinct from old.role
     or new.active is distinct from old.active
     or new.department is distinct from old.department
     or new.is_super_admin is distinct from old.is_super_admin then
    raise exception 'No tienes permiso para cambiar el rol, el estado, el área o el nivel de administración.';
  end if;

  return new;
end;
$$;

commit;
