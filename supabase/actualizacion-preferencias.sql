-- Preferencias personales del portal.
-- Ejecutar una vez en el SQL Editor de Supabase.

begin;

alter table public.profiles
  add column if not exists preferences jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_preferences_check'
  ) then
    alter table public.profiles
      add constraint profiles_preferences_check
      check (jsonb_typeof(preferences) = 'object');
  end if;
end $$;

comment on column public.profiles.preferences is
  'Preferencias de interfaz: theme, density, sidebar y defaultView.';

notify pgrst, 'reload schema';

commit;
