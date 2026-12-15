-- ============================================================
-- Fase 4A: candidatos, perfil normalizado cv-profile-v2 y auditoría.
--
-- Aditiva y no destructiva:
--   * No elimina ni renombra columnas existentes.
--   * No reescribe analysis_result ni cv-analysis-v1.
--   * Crea una ficha histórica por cada documento sin candidate_id.
--   * No aplica correcciones ni migra datos de producción.
--
-- Orden: aplicar después de 20261214060926_add_cv_analysis_persistence.sql
-- y antes de desplegar las Edge Functions de la fase 4A.
-- ============================================================

-- 1. Autorización separada de consulta y administración de RH.
create or replace function public.is_cv_hr_viewer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active = true
      and p.department = 'hr'
      and p.role in ('admin', 'member')
      and p.is_super_admin = false
  );
$$;

create or replace function public.is_cv_hr_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active = true
      and p.department = 'hr'
      and p.role = 'admin'
      and p.is_super_admin = false
  );
$$;

-- Compatibilidad: is_cv_hr() conserva el significado de consulta (viewer).
create or replace function public.is_cv_hr()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_cv_hr_viewer();
$$;

revoke all on function public.is_cv_hr_viewer() from public;
revoke all on function public.is_cv_hr_viewer() from anon;
revoke all on function public.is_cv_hr_viewer() from service_role;
grant execute on function public.is_cv_hr_viewer() to authenticated;

revoke all on function public.is_cv_hr_admin() from public;
revoke all on function public.is_cv_hr_admin() from anon;
revoke all on function public.is_cv_hr_admin() from service_role;
grant execute on function public.is_cv_hr_admin() to authenticated;

revoke all on function public.is_cv_hr() from public;
revoke all on function public.is_cv_hr() from anon;
revoke all on function public.is_cv_hr() from service_role;
grant execute on function public.is_cv_hr() to authenticated;

-- 2. Ficha de candidato. profile_overrides solo contiene correcciones de RH.
create table if not exists public.hr_candidates (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  profile_overrides jsonb not null default '{}'::jsonb,
  constraint hr_candidates_profile_overrides_object
    check (jsonb_typeof(profile_overrides) = 'object')
);

drop trigger if exists hr_candidates_updated_at on public.hr_candidates;
create trigger hr_candidates_updated_at
  before update on public.hr_candidates
  for each row execute function public.set_updated_at();

create index if not exists hr_candidates_created_idx
  on public.hr_candidates(created_at desc);

-- 3. Columnas nuevas de cv_documents. Nullable para filas antiguas.
alter table public.cv_documents
  add column if not exists candidate_id uuid,
  add column if not exists file_sha256 text,
  add column if not exists analysis_profile jsonb;

alter table public.cv_documents
  drop constraint if exists cv_documents_candidate_id_fkey;
alter table public.cv_documents
  add constraint cv_documents_candidate_id_fkey
  foreign key (candidate_id) references public.hr_candidates(id)
  on delete set null;

alter table public.cv_documents
  drop constraint if exists cv_documents_file_sha256_check;
alter table public.cv_documents
  add constraint cv_documents_file_sha256_check
  check (file_sha256 is null or file_sha256 ~ '^[0-9a-f]{64}$');

alter table public.cv_documents
  drop constraint if exists cv_documents_analysis_profile_check;
alter table public.cv_documents
  add constraint cv_documents_analysis_profile_check
  check (
    analysis_profile is null or (
      jsonb_typeof(analysis_profile) = 'object'
      and analysis_profile->>'schema_version' = 'cv-profile-v2'
    )
  );

create index if not exists cv_documents_candidate_idx
  on public.cv_documents(candidate_id);

create index if not exists cv_documents_file_sha256_idx
  on public.cv_documents(file_sha256)
  where file_sha256 is not null;

-- 4. Crear una ficha para cada documento histórico que no tenga una.
-- No se agrupan documentos por nombre, correo ni similitud: una ficha por
-- documento hasta implementar la actualización/fusión de candidatos.
do $$
declare
  doc record;
  new_candidate_id uuid;
begin
  for doc in
    select id, uploaded_by, created_at
    from public.cv_documents
    where candidate_id is null
    order by created_at
  loop
    new_candidate_id := gen_random_uuid();
    insert into public.hr_candidates (id, created_by, created_at, updated_at)
    values (
      new_candidate_id,
      doc.uploaded_by,
      coalesce(doc.created_at, now()),
      now()
    );
    update public.cv_documents
      set candidate_id = new_candidate_id
      where id = doc.id;
  end loop;
end $$;

-- 5. Auditoría de correcciones manuales. Solo lectura desde el navegador;
-- las escrituras futuras deben pasar por una RPC controlada.
create table if not exists public.hr_candidate_changes (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.hr_candidates(id) on delete cascade,
  changed_by uuid references public.profiles(id) on delete set null,
  field_path text not null,
  old_value jsonb,
  new_value jsonb,
  created_at timestamptz not null default now(),
  constraint hr_candidate_changes_field_path_check
    check (char_length(btrim(field_path)) between 1 and 200)
);

create index if not exists hr_candidate_changes_candidate_idx
  on public.hr_candidate_changes(candidate_id, created_at desc);

alter table public.hr_candidates enable row level security;
alter table public.hr_candidate_changes enable row level security;
alter table public.cv_documents enable row level security;

-- 6. Políticas RLS.
drop policy if exists "hr_candidates_select_hr" on public.hr_candidates;
create policy "hr_candidates_select_hr"
  on public.hr_candidates
  for select
  to authenticated
  using (public.is_cv_hr_viewer());

drop policy if exists "hr_candidates_update_admin" on public.hr_candidates;
create policy "hr_candidates_update_admin"
  on public.hr_candidates
  for update
  to authenticated
  using (public.is_cv_hr_admin())
  with check (public.is_cv_hr_admin());

drop policy if exists "hr_candidate_changes_select_hr" on public.hr_candidate_changes;
create policy "hr_candidate_changes_select_hr"
  on public.hr_candidate_changes
  for select
  to authenticated
  using (public.is_cv_hr_viewer());

-- No hay policies de INSERT/UPDATE/DELETE para authenticated en la auditoría.
-- Tampoco hay INSERT/DELETE de candidatos desde el navegador.

drop policy if exists "cv_documents_select_hr" on public.cv_documents;
create policy "cv_documents_select_hr"
  on public.cv_documents
  for select
  to authenticated
  using (public.is_cv_hr_viewer());

drop policy if exists "hr_cvs_storage_read" on storage.objects;
create policy "hr_cvs_storage_read"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'hr-cvs'
    and public.is_cv_hr_viewer()
  );

-- 7. Privilegios. El navegador solo puede leer candidatos y auditoría;
-- el admin RH puede actualizar exclusivamente profile_overrides.
revoke all on public.hr_candidates from public;
revoke all on public.hr_candidates from anon;
revoke all on public.hr_candidates from authenticated;
grant select on public.hr_candidates to authenticated;
grant update (profile_overrides) on public.hr_candidates to authenticated;

revoke all on public.hr_candidate_changes from public;
revoke all on public.hr_candidate_changes from anon;
revoke all on public.hr_candidate_changes from authenticated;
grant select on public.hr_candidate_changes to authenticated;

-- service_role conserva la gestión interna de las Edge Functions.
grant select, insert, update, delete on public.hr_candidates to service_role;
grant select, insert, update, delete on public.hr_candidate_changes to service_role;

revoke all on public.cv_documents from public;
revoke all on public.cv_documents from anon;
revoke all on public.cv_documents from authenticated;
grant select on public.cv_documents to authenticated;
grant select, insert, update, delete on public.cv_documents to service_role;

comment on table public.hr_candidates is
  'Ficha de candidato. profile_overrides contiene exclusivamente correcciones manuales de RH.';
comment on column public.cv_documents.candidate_id is
  'Ficha de candidato asociada. Una ficha por documento hasta implementar la fusión de candidatos.';
comment on column public.cv_documents.file_sha256 is
  'SHA-256 hexadecimal calculado en el servidor sobre los bytes reales del CV.';
comment on column public.cv_documents.analysis_profile is
  'Perfil normalizado cv-profile-v2 construido desde los hechos validados de cv-analysis-v1.';
comment on table public.hr_candidate_changes is
  'Auditoría inmutable de correcciones manuales. Sin escrituras directas desde el navegador.';
