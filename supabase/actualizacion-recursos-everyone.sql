-- Nueva audiencia de recursos: everyone (General + RH + Sistemas).
-- Los recursos actuales con audience='all' siguen siendo solo del equipo general.

begin;

alter table public.resources drop constraint if exists resources_audience_check;
alter table public.resources
  add constraint resources_audience_check
  check (audience in ('all', 'hr', 'both', 'it', 'everyone'));

drop policy if exists "resources_select_active" on public.resources;
create policy "resources_select_active"
  on public.resources
  for select
  to authenticated
  using (
    public.is_active()
    and (
      public.is_super_admin()
      or audience = 'everyone'
      or (public.is_hr() and audience in ('hr', 'both'))
      or (public.is_it() and audience = 'it')
      or (
        not public.is_hr()
        and not public.is_it()
        and audience in ('all', 'both')
      )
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
      public.is_super_admin()
      or (
        public.is_area_admin()
        and (
          (public.is_hr() and audience in ('hr', 'both'))
          or (public.is_it() and audience = 'it')
        )
      )
      or (
        not public.is_area_admin()
        and (
          (public.is_hr() and audience = 'hr')
          or (public.is_it() and audience = 'it')
          or (not public.is_hr() and not public.is_it() and audience = 'all')
        )
      )
    )
  );

drop policy if exists "resources_update_owner_or_admin" on public.resources;
create policy "resources_update_owner_or_admin"
  on public.resources
  for update
  to authenticated
  using (
    public.is_active()
    and (
      public.is_super_admin()
      or public.is_area_admin()
      or created_by = auth.uid()
    )
  )
  with check (
    public.is_active()
    and (
      public.is_super_admin()
      or (
        public.is_area_admin()
        and (
          (public.is_hr() and audience in ('hr', 'both'))
          or (public.is_it() and audience = 'it')
        )
      )
      or (
        created_by = auth.uid()
        and not public.is_area_admin()
        and (
          (public.is_hr() and audience = 'hr')
          or (public.is_it() and audience = 'it')
          or (not public.is_hr() and not public.is_it() and audience = 'all')
        )
      )
    )
  );

drop policy if exists "resources_delete_owner_or_admin" on public.resources;
create policy "resources_delete_owner_or_admin"
  on public.resources
  for delete
  to authenticated
  using (
    public.is_active()
    and (
      public.is_super_admin()
      or (created_by = auth.uid() and audience <> 'everyone')
      or (
        public.is_area_admin()
        and (
          (public.is_hr() and audience in ('hr', 'both'))
          or (public.is_it() and audience = 'it')
        )
      )
    )
  );

notify pgrst, 'reload schema';

commit;
