-- ============================================================
-- Bloque 2: reemplazo seguro del CV de un candidato existente.
--
-- Aditiva sobre 20261215045603:
--   * hr_candidates.current_document_id: documento vigente del candidato.
--   * cv_documents.replaces_document_id: documento anterior al que reemplaza
--     una fila de reemplazo.
--   * Índice único parcial: como máximo un reemplazo activo por candidato.
--   * prepare_cv_replacement(...): registra el reemplazo pendiente en el mismo
--     candidato sin mover todavía el documento vigente ni crear otro candidato.
--   * promote_cv_replacement(...): confirma de forma atómica el cambio de
--     documento vigente y deja el documento anterior en tumba de eliminación.
--   * Trigger de protección: impide modificar o eliminar el documento vigente
--     mientras exista un reemplazo activo.
--
-- No modifica analysis_profile, analysis_result ni profile_overrides.
-- No elimina ni versiona documentos: el documento anterior solo se borra
-- después de que el nuevo quede vigente y la limpieza usa el mecanismo de
-- tumbas existente para poder reintentarse.
--
-- Requiere 20261215045603_fix_cv_profile_audit_effective_values.sql.
-- No ejecutar en Supabase sin revisión y autorización expresa.
-- ============================================================

alter table public.hr_candidates
  add column if not exists current_document_id uuid;

alter table public.cv_documents
  add column if not exists replaces_document_id uuid;

-- Backfill: cada candidato existente recibe su documento más reciente como
-- vigente. La migración 4A creó una ficha por documento, por lo que el caso
-- normal es un único documento por candidato.
update public.hr_candidates c
   set current_document_id = latest.id
  from (
    select distinct on (d.candidate_id) d.candidate_id, d.id
      from public.cv_documents d
     where d.candidate_id is not null
     order by d.candidate_id, d.created_at desc, d.id desc
  ) latest
 where latest.candidate_id = c.id
   and c.current_document_id is null;

alter table public.hr_candidates
  drop constraint if exists hr_candidates_current_document_fkey;
alter table public.hr_candidates
  add constraint hr_candidates_current_document_fkey
  foreign key (current_document_id) references public.cv_documents(id)
  on delete set null;

alter table public.cv_documents
  drop constraint if exists cv_documents_replaces_document_fkey;
alter table public.cv_documents
  add constraint cv_documents_replaces_document_fkey
  foreign key (replaces_document_id) references public.cv_documents(id)
  on delete set null;

alter table public.cv_documents
  drop constraint if exists cv_documents_not_replaces_self_check;
alter table public.cv_documents
  add constraint cv_documents_not_replaces_self_check
  check (replaces_document_id is null or replaces_document_id <> id);

-- Un candidato solo puede tener un reemplazo pendiente o en proceso.
create unique index if not exists cv_documents_active_replacement_idx
  on public.cv_documents(candidate_id)
  where candidate_id is not null
    and replaces_document_id is not null
    and status in ('pending', 'processing');

-- El documento vigente no se puede tocar ni eliminar mientras un reemplazo
-- esté pendiente o en proceso. La promoción cambia primero el puntero del
-- candidato y después marca el documento anterior, dentro de la misma
-- transacción, por lo que el trigger permite esa transición.
create or replace function public.prevent_cv_replacement_target_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
      from public.hr_candidates c
      join public.cv_documents r
        on r.candidate_id = c.id
     where c.current_document_id = old.id
       and r.id <> old.id
       and r.replaces_document_id is not null
       and r.status in ('pending', 'processing')
  ) then
    raise exception 'No se puede modificar ni eliminar el CV vigente mientras hay un reemplazo en curso.'
      using errcode = 'P0001';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists cv_documents_protect_replacement_target on public.cv_documents;
create trigger cv_documents_protect_replacement_target
  before update or delete on public.cv_documents
  for each row execute function public.prevent_cv_replacement_target_change();

-- Registra una fila pending de reemplazo enlazada al mismo candidato y al
-- documento vigente. No mueve current_document_id ni toca el documento actual.
create or replace function public.prepare_cv_replacement(
  p_old_document_id uuid,
  p_new_document_id uuid,
  p_uploaded_by uuid,
  p_original_file_name text,
  p_storage_path text,
  p_mime_type text,
  p_size_bytes bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_candidate_id uuid;
  v_candidate public.hr_candidates%rowtype;
  v_old public.cv_documents%rowtype;
begin
  if p_old_document_id is null
     or p_new_document_id is null
     or p_new_document_id = p_old_document_id then
    raise exception 'El reemplazo de CV no es válido.' using errcode = '22023';
  end if;

  select d.candidate_id
    into v_candidate_id
    from public.cv_documents d
   where d.id = p_old_document_id;
  if not found then
    raise exception 'El CV vigente no existe.' using errcode = 'P0002';
  end if;
  if v_candidate_id is null then
    raise exception 'El CV no pertenece a un candidato.' using errcode = 'P0001';
  end if;

  select *
    into v_candidate
    from public.hr_candidates c
   where c.id = v_candidate_id
   for update;
  if not found then
    raise exception 'El candidato no existe.' using errcode = 'P0002';
  end if;

  select *
    into v_old
    from public.cv_documents d
   where d.id = p_old_document_id
   for update;
  if not found then
    raise exception 'El CV vigente no existe.' using errcode = 'P0002';
  end if;

  if v_candidate.current_document_id is distinct from v_old.id then
    raise exception 'El CV seleccionado ya no es el documento vigente.' using errcode = 'P0001';
  end if;

  if v_old.status not in ('completed', 'error')
     or coalesce(v_old.error_code, '') in ('delete_pending', 'delete_pending_upload') then
    raise exception 'El CV vigente no se puede reemplazar en su estado actual.' using errcode = 'P0001';
  end if;

  if exists (
    select 1
      from public.cv_documents d
     where d.candidate_id = v_candidate.id
       and d.replaces_document_id is not null
       and d.status in ('pending', 'processing')
  ) then
    raise exception 'Ya hay un reemplazo en curso para este candidato.' using errcode = 'P0001';
  end if;

  insert into public.cv_documents (
    id,
    candidate_id,
    uploaded_by,
    original_file_name,
    storage_path,
    mime_type,
    size_bytes,
    status,
    replaces_document_id
  ) values (
    p_new_document_id,
    v_candidate.id,
    p_uploaded_by,
    p_original_file_name,
    p_storage_path,
    p_mime_type,
    p_size_bytes,
    'pending',
    v_old.id
  );

  return jsonb_build_object(
    'ok', true,
    'document_id', p_new_document_id,
    'candidate_id', v_candidate.id,
    'replaces_document_id', v_old.id
  );
end;
$$;

-- Confirma el reemplazo: mueve current_document_id al nuevo documento y marca
-- el anterior como tumba delete_pending en una sola transacción. Es idempotente
-- si el nuevo documento ya es el vigente, para que un reintento pueda completar
-- la limpieza del anterior sin volver a mover el puntero.
create or replace function public.promote_cv_replacement(p_document_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_candidate_id uuid;
  v_candidate public.hr_candidates%rowtype;
  v_new public.cv_documents%rowtype;
  v_old public.cv_documents%rowtype;
  v_old_id uuid;
  v_old_path text;
begin
  if p_document_id is null then
    raise exception 'El documento no es válido.' using errcode = '22023';
  end if;

  select d.candidate_id
    into v_candidate_id
    from public.cv_documents d
   where d.id = p_document_id;
  if not found then
    raise exception 'El documento no existe.' using errcode = 'P0002';
  end if;
  if v_candidate_id is null then
    raise exception 'El documento no pertenece a un candidato.' using errcode = 'P0001';
  end if;

  select *
    into v_candidate
    from public.hr_candidates c
   where c.id = v_candidate_id
   for update;
  if not found then
    raise exception 'El candidato no existe.' using errcode = 'P0002';
  end if;

  select *
    into v_new
    from public.cv_documents d
   where d.id = p_document_id
   for update;
  if not found then
    raise exception 'El documento no existe.' using errcode = 'P0002';
  end if;

  if v_candidate.current_document_id = p_document_id then
    v_old_id := v_new.replaces_document_id;
    if v_old_id is not null and v_old_id <> p_document_id then
      select *
        into v_old
        from public.cv_documents d
       where d.id = v_old_id
       for update;
      if found then
        if v_old.status <> 'error' or coalesce(v_old.error_code, '') <> 'delete_pending' then
          update public.cv_documents
             set status = 'error',
                 error_code = 'delete_pending',
                 processed_at = null
           where id = v_old.id;
        end if;
        v_old_path := v_old.storage_path;
      else
        v_old_id := null;
      end if;
    else
      v_old_id := null;
    end if;

    return jsonb_build_object(
      'ok', true,
      'old_document_id', v_old_id,
      'storage_path', v_old_path,
      'already_current', true
    );
  end if;

  if v_new.status <> 'processing' then
    raise exception 'El nuevo CV no está listo para activarse.' using errcode = 'P0001';
  end if;

  if v_new.replaces_document_id is null
     or v_candidate.current_document_id is distinct from v_new.replaces_document_id then
    raise exception 'El CV vigente cambió durante el reemplazo.' using errcode = 'P0001';
  end if;

  select *
    into v_old
    from public.cv_documents d
   where d.id = v_new.replaces_document_id
   for update;
  if not found or v_old.id = p_document_id then
    raise exception 'El CV anterior ya no está disponible.' using errcode = 'P0001';
  end if;

  if v_old.status not in ('completed', 'error')
     or coalesce(v_old.error_code, '') in ('delete_pending', 'delete_pending_upload') then
    raise exception 'El CV anterior cambió durante el reemplazo.' using errcode = 'P0001';
  end if;

  update public.hr_candidates
     set current_document_id = p_document_id
   where id = v_candidate.id;

  update public.cv_documents
     set status = 'error',
         error_code = 'delete_pending',
         processed_at = null
   where id = v_old.id;

  return jsonb_build_object(
    'ok', true,
    'old_document_id', v_old.id,
    'storage_path', v_old.storage_path,
    'already_current', false
  );
end;
$$;

revoke all on function public.prevent_cv_replacement_target_change() from public;
revoke all on function public.prevent_cv_replacement_target_change() from anon;
revoke all on function public.prevent_cv_replacement_target_change() from authenticated;
grant execute on function public.prevent_cv_replacement_target_change() to service_role;

revoke all on function public.prepare_cv_replacement(uuid, uuid, uuid, text, text, text, bigint) from public;
revoke all on function public.prepare_cv_replacement(uuid, uuid, uuid, text, text, text, bigint) from anon;
revoke all on function public.prepare_cv_replacement(uuid, uuid, uuid, text, text, text, bigint) from authenticated;
grant execute on function public.prepare_cv_replacement(uuid, uuid, uuid, text, text, text, bigint) to service_role;

revoke all on function public.promote_cv_replacement(uuid) from public;
revoke all on function public.promote_cv_replacement(uuid) from anon;
revoke all on function public.promote_cv_replacement(uuid) from authenticated;
grant execute on function public.promote_cv_replacement(uuid) to service_role;

comment on column public.hr_candidates.current_document_id is
  'Documento vigente del candidato. Solo lo actualizan cv-create y promote_cv_replacement() mediante service_role.';
comment on column public.cv_documents.replaces_document_id is
  'Documento anterior al que reemplaza esta fila. NULL en cargas iniciales y tras limpiar el anterior.';
comment on function public.prepare_cv_replacement(uuid, uuid, uuid, text, text, text, bigint) is
  'Registra un reemplazo pending en el mismo candidato sin mover el documento vigente ni crear otro candidato.';
comment on function public.promote_cv_replacement(uuid) is
  'Activa de forma atómica el nuevo documento como vigente y deja el anterior en tumba delete_pending para su limpieza.';
comment on function public.prevent_cv_replacement_target_change() is
  'Impide modificar o eliminar el documento vigente mientras existe un reemplazo pendiente o en proceso.';
