-- Correo alternativo para menciones de Teams.
-- Ejecutar una vez en el SQL Editor de Supabase sobre una base existente.

alter table public.profiles
  add column if not exists teams_email text not null default '';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_teams_email_check'
  ) then
    alter table public.profiles
      add constraint profiles_teams_email_check
      check (
        teams_email = ''
        or teams_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
      );
  end if;
end $$;

comment on column public.profiles.teams_email is
  'Correo alternativo para menciones de Teams. Vacío usa profiles.email.';

notify pgrst, 'reload schema';
