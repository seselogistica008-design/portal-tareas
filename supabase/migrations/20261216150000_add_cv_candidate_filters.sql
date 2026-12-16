-- Filtros compartidos de candidatos para Recursos Humanos.
-- Cada candidato puede pertenecer a una sola categoría; NULL = Sin clasificar.
-- No modifica documentos, perfiles, conversaciones ni historial de CV.

create table if not exists public.hr_cv_filters (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hr_cv_filters_name_check check (char_length(btrim(name)) between 1 and 60)
);

create unique index if not exists hr_cv_filters_name_unique_idx on public.hr_cv_filters(lower(btrim(name)));
drop trigger if exists hr_cv_filters_updated_at on public.hr_cv_filters;
create trigger hr_cv_filters_updated_at before update on public.hr_cv_filters
  for each row execute function public.set_updated_at();

alter table public.hr_candidates add column if not exists filter_id uuid;
alter table public.hr_candidates drop constraint if exists hr_candidates_filter_id_fkey;
alter table public.hr_candidates add constraint hr_candidates_filter_id_fkey
  foreign key (filter_id) references public.hr_cv_filters(id) on delete set null;
create index if not exists hr_candidates_filter_idx on public.hr_candidates(filter_id) where filter_id is not null;

alter table public.hr_cv_filters enable row level security;
drop policy if exists "hr_cv_filters_select_hr" on public.hr_cv_filters;
create policy "hr_cv_filters_select_hr" on public.hr_cv_filters for select to authenticated
  using (public.is_cv_hr_viewer());
drop policy if exists "hr_cv_filters_insert_hr" on public.hr_cv_filters;
create policy "hr_cv_filters_insert_hr" on public.hr_cv_filters for insert to authenticated
  with check (public.is_cv_hr_viewer() and (created_by is null or created_by = auth.uid()));
drop policy if exists "hr_cv_filters_update_hr" on public.hr_cv_filters;
create policy "hr_cv_filters_update_hr" on public.hr_cv_filters for update to authenticated
  using (public.is_cv_hr_viewer()) with check (public.is_cv_hr_viewer());
drop policy if exists "hr_cv_filters_delete_hr" on public.hr_cv_filters;
create policy "hr_cv_filters_delete_hr" on public.hr_cv_filters for delete to authenticated
  using (public.is_cv_hr_viewer());

drop policy if exists "hr_candidates_classify_hr" on public.hr_candidates;
create policy "hr_candidates_classify_hr" on public.hr_candidates for update to authenticated
  using (public.is_cv_hr_viewer()) with check (public.is_cv_hr_viewer());

revoke all on public.hr_cv_filters from public, anon, authenticated;
grant select, insert, update (name), delete on public.hr_cv_filters to authenticated;
grant select, insert, update, delete on public.hr_cv_filters to service_role;
grant update (filter_id) on public.hr_candidates to authenticated;

comment on table public.hr_cv_filters is
  'Filtros compartidos de candidatos de RH. Eliminar un filtro devuelve sus candidatos a Sin clasificar.';
comment on column public.hr_candidates.filter_id is
  'Única clasificación del candidato. NULL significa Sin clasificar.';
