-- ============================================================
-- Bloque 3 (fase 4A): reserva atómica de CV duplicados por SHA-256.
--
-- Aditiva sobre 20261215045608:
--   * Crea public.cv_hash_reservations como tabla independiente. La clave
--     primaria file_sha256 serializa la adquisición y evita depender de una
--     consulta previa seguida de una escritura separada.
--   * No añade un índice único sobre cv_documents.file_sha256: los documentos
--     históricos, los errores reintentables y los reemplazos conservan su
--     compatibilidad. Los completados existentes también bloquean duplicados.
--   * RPC acquire_cv_hash_reservation(...) para service_role: valida el
--     documento y el attempt_id, comprueba completados históricos y adquiere o
--     sustituye la reserva de forma atómica.
--   * RPC authorize_cv_ai_processing(...) para service_role: autoriza la
--     llamada a IA en una sola transacción comprobando el documento y que la
--     reserva SHA-256 sigue siendo suya (document_id, attempt_id y hash).
--   * Trigger sync_cv_document_hash_reservation(): finaliza la reserva al
--     completar el documento con un resultado válido; libera únicamente la
--     reserva del intento anterior al pasar a error, tumba, reclamo o borrado.
--
-- Requiere 20261215045608_add_cv_replacement.sql.
-- No modifica analysis_profile, analysis_result, profile_overrides ni datos
-- existentes. No se ejecuta en Supabase desde el repositorio.
-- ============================================================

create table if not exists public.cv_hash_reservations (
  file_sha256 text primary key,
  document_id uuid not null references public.cv_documents(id) on delete cascade,
  attempt_id uuid not null,
  state text not null default 'processing',
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cv_hash_reservations_file_sha256_check
    check (file_sha256 ~ '^[0-9a-f]{64}$'),
  constraint cv_hash_reservations_state_check
    check (state in ('processing', 'completed')),
  constraint cv_hash_reservations_expiry_check
    check (
      (state = 'processing' and expires_at is not null)
      or (state = 'completed' and expires_at is null)
    )
);

create index if not exists cv_hash_reservations_document_idx
  on public.cv_hash_reservations(document_id);

drop trigger if exists cv_hash_reservations_updated_at on public.cv_hash_reservations;
create trigger cv_hash_reservations_updated_at
  before update on public.cv_hash_reservations
  for each row execute function public.set_updated_at();

-- Finaliza o libera la reserva en la misma transacción que actualiza el
-- documento. La condición por attempt_id impide que un worker antiguo toque la
-- reserva de un intento posterior.
create or replace function public.sync_cv_document_hash_reservation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'completed'
     and old.status is distinct from 'completed'
     and new.file_sha256 is not null then
    if new.attempt_id is null then
      raise exception 'El documento completado no tiene un intento asociado.'
        using errcode = 'P0001';
    end if;

    update public.cv_hash_reservations r
       set state = 'completed',
           attempt_id = new.attempt_id,
           expires_at = null,
           updated_at = now()
     where r.file_sha256 = new.file_sha256
       and r.document_id = new.id
       and r.attempt_id = new.attempt_id
       and r.state = 'processing'
       and r.expires_at > now();

    if not found then
      raise exception 'El documento no posee una reserva vigente para su hash.'
        using errcode = 'P0001';
    end if;
  elsif old.status = 'processing'
        and (new.status <> 'processing'
             or old.attempt_id is distinct from new.attempt_id) then
    delete from public.cv_hash_reservations r
     where r.document_id = old.id
       and r.state = 'processing'
       and r.attempt_id = old.attempt_id;
  elsif old.status = 'completed' and new.status <> 'completed' then
    delete from public.cv_hash_reservations r
     where r.document_id = old.id
       and r.state = 'completed';
  end if;

  return new;
end;
$$;

drop trigger if exists cv_documents_sync_hash_reservation on public.cv_documents;
create trigger cv_documents_sync_hash_reservation
  before update on public.cv_documents
  for each row execute function public.sync_cv_document_hash_reservation();

-- Adquisición atómica de la reserva para un documento en processing.
-- La fila de reserva se bloquea con FOR UPDATE y la clave primaria resuelve
-- las carreras de inserción. Un completado existente (aunque sea histórico y
-- no tenga fila propia) o un propietario activo devuelven duplicate.
create or replace function public.acquire_cv_hash_reservation(
  p_document_id uuid,
  p_attempt_id uuid,
  p_file_sha256 text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc record;
  v_res public.cv_hash_reservations%rowtype;
  v_owner record;
begin
  if p_document_id is null
     or p_attempt_id is null
     or p_file_sha256 is null
     or p_file_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'La reserva de hash no es válida.' using errcode = '22023';
  end if;

  select d.id, d.status, d.attempt_id, d.error_code
    into v_doc
    from public.cv_documents d
   where d.id = p_document_id
   for update;

  if not found
     or v_doc.status <> 'processing'
     or v_doc.error_code is not null
     or v_doc.attempt_id is distinct from p_attempt_id then
    return jsonb_build_object('status', 'lease_lost');
  end if;

  -- Cubre documentos completados históricos sin fila de reserva y también
  -- cualquier completado creado por el flujo nuevo.
  if exists (
    select 1
      from public.cv_documents d
     where d.file_sha256 = p_file_sha256
       and d.status = 'completed'
       and d.id <> p_document_id
  ) then
    return jsonb_build_object('status', 'duplicate');
  end if;

  loop
    select *
      into v_res
      from public.cv_hash_reservations r
     where r.file_sha256 = p_file_sha256
     for update;

    if found then
      if v_res.state = 'completed' then
        -- Revalidar tras el bloqueo: otro worker pudo completar y finalizar
        -- la reserva mientras esta transacción esperaba.
        if exists (
          select 1
            from public.cv_documents d
           where d.id = v_res.document_id
             and d.status = 'completed'
             and d.file_sha256 = p_file_sha256
        ) then
          return jsonb_build_object('status', 'duplicate');
        end if;

        update public.cv_hash_reservations r
           set document_id = p_document_id,
               attempt_id = p_attempt_id,
               state = 'processing',
               expires_at = now() + interval '15 minutes',
               updated_at = now()
         where r.file_sha256 = p_file_sha256;
        return jsonb_build_object('status', 'acquired');
      end if;

      select d.id, d.status, d.attempt_id, d.error_code, d.updated_at
        into v_owner
        from public.cv_documents d
       where d.id = v_res.document_id;

      -- Propietario vigente: mismo intento, processing sin error y updated_at
      -- reciente. authorizeAi() actualiza updated_at justo antes de la IA, por
      -- lo que la antigüedad se mide desde el documento, no solo desde la
      -- reserva. La expiración de expires_at por sí sola NO permite robar la
      -- reserva si el propietario sigue vigente.
      if found
         and v_owner.status = 'processing'
         and v_owner.error_code is null
         and v_owner.attempt_id = v_res.attempt_id
         and v_owner.updated_at is not null
         and now() - v_owner.updated_at <= interval '15 minutes' then
        if v_res.document_id = p_document_id
           and v_res.attempt_id = p_attempt_id then
          -- Reintento idempotente del mismo intento: renueva el lease.
          update public.cv_hash_reservations r
             set expires_at = now() + interval '15 minutes'
           where r.file_sha256 = p_file_sha256;
          return jsonb_build_object('status', 'acquired');
        end if;
        return jsonb_build_object('status', 'duplicate');
      end if;

      -- Propietario realmente obsoleto (> 15 min desde updated_at), fallido,
      -- con intento perdido, en otro estado o inexistente: sustitución atómica.
      update public.cv_hash_reservations r
         set document_id = p_document_id,
             attempt_id = p_attempt_id,
             state = 'processing',
             expires_at = now() + interval '15 minutes',
             updated_at = now()
       where r.file_sha256 = p_file_sha256;
      return jsonb_build_object('status', 'acquired');
    end if;

    begin
      insert into public.cv_hash_reservations (
        file_sha256,
        document_id,
        attempt_id,
        state,
        expires_at
      ) values (
        p_file_sha256,
        p_document_id,
        p_attempt_id,
        'processing',
        now() + interval '15 minutes'
      );
      return jsonb_build_object('status', 'acquired');
    exception when unique_violation then
      -- Otra transacción insertó la misma reserva: bloquear y reevaluar.
      null;
    end;
  end loop;
end;
$$;

-- Autorización atómica inmediatamente anterior a la llamada a IA.
-- Bloquea el documento y la reserva SHA-256 en la misma transacción: si otra
-- transacción recuperó la reserva (propietario realmente obsoleto), la
-- comprobación posterior al bloqueo ve el propietario nuevo y rechaza al
-- worker anterior. También renueva el lease del documento y de la reserva.
create or replace function public.authorize_cv_ai_processing(
  p_document_id uuid,
  p_attempt_id uuid,
  p_file_sha256 text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc record;
  v_res public.cv_hash_reservations%rowtype;
begin
  if p_document_id is null
     or p_attempt_id is null
     or p_file_sha256 is null
     or p_file_sha256 !~ '^[0-9a-f]{64}$' then
    return false;
  end if;

  -- Bloquear primero el documento (mismo orden que el trigger de
  -- sincronización y el reclamo de intento) para evitar deadlocks.
  select d.id, d.status, d.attempt_id, d.error_code
    into v_doc
    from public.cv_documents d
   where d.id = p_document_id
   for update;

  if not found
     or v_doc.status <> 'processing'
     or v_doc.error_code is not null
     or v_doc.attempt_id is distinct from p_attempt_id then
    return false;
  end if;

  -- Bloquear la reserva y validar su propietario real. Si una recuperación
  -- concurrente la sustituyó mientras esta transacción esperaba, FOR UPDATE
  -- devuelve la versión confirmada más reciente y la comprobación falla.
  select *
    into v_res
    from public.cv_hash_reservations r
   where r.file_sha256 = p_file_sha256
   for update;

  if not found
     or v_res.file_sha256 is distinct from p_file_sha256
     or v_res.state <> 'processing'
     or v_res.document_id is distinct from p_document_id
     or v_res.attempt_id is distinct from p_attempt_id then
    return false;
  end if;

  -- Renovar updated_at del documento (authorizeAi) y el lease de la reserva
  -- justo antes de la llamada externa. El trigger de sincronización no libera
  -- la reserva porque status y attempt_id no cambian.
  update public.cv_documents d
     set status = 'processing'
   where d.id = p_document_id;

  update public.cv_hash_reservations r
     set expires_at = now() + interval '15 minutes'
   where r.file_sha256 = p_file_sha256;

  return true;
end;
$$;

alter table public.cv_hash_reservations enable row level security;

revoke all on public.cv_hash_reservations from public;
revoke all on public.cv_hash_reservations from anon;
revoke all on public.cv_hash_reservations from authenticated;
revoke all on public.cv_hash_reservations from service_role;

revoke all on function public.sync_cv_document_hash_reservation() from public;
revoke all on function public.sync_cv_document_hash_reservation() from anon;
revoke all on function public.sync_cv_document_hash_reservation() from authenticated;
grant execute on function public.sync_cv_document_hash_reservation() to service_role;

revoke all on function public.acquire_cv_hash_reservation(uuid, uuid, text) from public;
revoke all on function public.acquire_cv_hash_reservation(uuid, uuid, text) from anon;
revoke all on function public.acquire_cv_hash_reservation(uuid, uuid, text) from authenticated;
grant execute on function public.acquire_cv_hash_reservation(uuid, uuid, text) to service_role;

revoke all on function public.authorize_cv_ai_processing(uuid, uuid, text) from public;
revoke all on function public.authorize_cv_ai_processing(uuid, uuid, text) from anon;
revoke all on function public.authorize_cv_ai_processing(uuid, uuid, text) from authenticated;
grant execute on function public.authorize_cv_ai_processing(uuid, uuid, text) to service_role;

comment on table public.cv_hash_reservations is
  'Reserva atómica por SHA-256 para evitar que dos documentos inicien procesamiento con IA en paralelo. Solo accesible mediante RPC security definer de service_role.';
comment on column public.cv_hash_reservations.file_sha256 is
  'SHA-256 hexadecimal que identifica la reserva única.';
comment on column public.cv_hash_reservations.document_id is
  'Documento propietario o completado asociado a la reserva.';
comment on column public.cv_hash_reservations.attempt_id is
  'Intento propietario de la reserva; impide que un worker antiguo la libere o complete.';
comment on column public.cv_hash_reservations.state is
  'processing mientras hay un propietario activo; completed mientras el documento completado siga existiendo.';
comment on column public.cv_hash_reservations.expires_at is
  'Lease de la reserva processing (15 min, alineado con STALE_PROCESSING_MS). Su expiración no basta para sustituirla si el documento propietario sigue vigente. NULL en completed.';
comment on function public.acquire_cv_hash_reservation(uuid, uuid, text) is
  'Adquiere de forma atómica la reserva de un SHA-256 para un documento en processing y su attempt_id. Devuelve acquired, duplicate o lease_lost; no roba la reserva a un propietario vigente aunque expires_at haya pasado.';
comment on function public.authorize_cv_ai_processing(uuid, uuid, text) is
  'Autoriza la llamada a IA solo si el documento sigue en processing sin error, con el mismo attempt_id, y la reserva SHA-256 sigue en processing y pertenece a ese documento e intento. Bloquea ambas filas en la misma transacción y renueva sus leases.';
comment on function public.sync_cv_document_hash_reservation() is
  'Finaliza la reserva al completar un documento válido y libera solo la reserva del intento anterior al pasar a error, tumba o reclamo.';
