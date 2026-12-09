-- Permite que un mismo recurso sea visible para todo el equipo y para RH
-- con una sola fila: audience = 'both'.
-- Ejecutar en el SQL Editor de Supabase antes de publicar el frontend.

begin;

alter table public.resources
  drop constraint if exists resources_audience_check;

alter table public.resources
  add constraint resources_audience_check
  check (audience in ('all', 'hr', 'both'));

drop policy if exists "resources_select_active" on public.resources;
create policy "resources_select_active"
  on public.resources
  for select
  to authenticated
  using (
    public.is_active()
    and (
      public.is_admin()
      or (public.is_hr() and audience in ('hr', 'both'))
      or (not public.is_hr() and audience in ('all', 'both'))
    )
  );

drop policy if exists "resources_insert_active" on public.resources;
create policy "resources_insert_active"
  on public.resources
  for insert
  to authenticated
  with check (
    public.is_active()
    and created_by = auth.uid()
    and (
      public.is_admin()
      or (public.is_hr() and audience in ('all', 'hr'))
      or (not public.is_hr() and audience = 'all')
    )
  );

drop policy if exists "resources_update_owner_or_admin" on public.resources;
create policy "resources_update_owner_or_admin"
  on public.resources
  for update
  to authenticated
  using (public.is_active() and (public.is_admin() or created_by = auth.uid()))
  with check (
    public.is_active()
    and (public.is_admin() or created_by = auth.uid())
    and (
      public.is_admin()
      or (public.is_hr() and audience in ('all', 'hr', 'both'))
      or (not public.is_hr() and audience in ('all', 'both'))
    )
  );

notify pgrst, 'reload schema';

commit;
