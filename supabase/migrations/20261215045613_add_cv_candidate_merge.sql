-- ============================================================
-- Fusión manual de fichas de candidatos (CV Analyzer)
--
-- Aditiva y transaccional. No elimina documentos ni archivos Storage.
-- No concede escritura directa a authenticated.
-- Aplicar solo tras el preflight de solo lectura.
-- ============================================================

-- 1. Precondiciones de datos y dependencia pgcrypto

do $$
declare
  v_count int;
begin
  select count(*) into v_count
  from (
    select current_document_id
    from public.hr_candidates
    where current_document_id is not null
    group by current_document_id
    having count(*) > 1
  ) d;
  if v_count > 0 then
    raise exception 'Preflight merge: hay % documentos vigentes duplicados en hr_candidates.', v_count;
  end if;

  select count(*) into v_count
  from public.hr_candidates c
  join public.cv_documents d on d.id = c.current_document_id
  where d.candidate_id is distinct from c.id;
  if v_count > 0 then
    raise exception 'Preflight merge: hay % punteros current_document_id que no pertenecen a su ficha.', v_count;
  end if;

  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    raise exception 'Preflight merge: falta la extensión pgcrypto requerida por cv_merge_sha256.';
  end if;
end $$;

do $$
declare
  v_schema text;
begin
  select n.nspname
    into v_schema
    from pg_extension e
    join pg_namespace n on n.oid = e.extnamespace
   where e.extname = 'pgcrypto';

  if v_schema is null
     or not exists (
       select 1
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = v_schema
          and p.proname = 'digest'
     ) then
    raise exception 'Preflight merge: pgcrypto no expone digest(). No se instala la función de hash.';
  end if;

  execute format($f$
    create or replace function public.cv_merge_sha256(p_value jsonb)
    returns text
    language sql
    immutable
    strict
    set search_path = ''
    as $body$
      select encode(%I.digest(convert_to(p_value::text, 'UTF8'), 'sha256'), 'hex')
    $body$;
  $f$, v_schema);
end $$;

revoke all on function public.cv_merge_sha256(jsonb) from public;
revoke all on function public.cv_merge_sha256(jsonb) from anon;
revoke all on function public.cv_merge_sha256(jsonb) from authenticated;
revoke all on function public.cv_merge_sha256(jsonb) from service_role;

-- 2. Modelo de fusión

alter table public.hr_candidates
  add column if not exists merged_into_candidate_id uuid,
  add column if not exists merged_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.hr_candidates'::regclass
       and conname = 'hr_candidates_merged_into_fkey'
  ) then
    alter table public.hr_candidates
      add constraint hr_candidates_merged_into_fkey
      foreign key (merged_into_candidate_id)
      references public.hr_candidates(id)
      on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.hr_candidates'::regclass
       and conname = 'hr_candidates_merge_not_self'
  ) then
    alter table public.hr_candidates
      add constraint hr_candidates_merge_not_self
      check (merged_into_candidate_id is null or merged_into_candidate_id <> id);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.hr_candidates'::regclass
       and conname = 'hr_candidates_merge_state'
  ) then
    alter table public.hr_candidates
      add constraint hr_candidates_merge_state
      check ((merged_into_candidate_id is null) = (merged_at is null));
  end if;
end $$;

create unique index if not exists hr_candidates_current_document_unique_idx
  on public.hr_candidates(current_document_id)
  where current_document_id is not null;

create index if not exists hr_candidates_merged_into_idx
  on public.hr_candidates(merged_into_candidate_id)
  where merged_into_candidate_id is not null;

create table if not exists public.cv_candidate_merges (
  id uuid primary key default gen_random_uuid(),
  source_candidate_id uuid not null references public.hr_candidates(id) on delete restrict,
  target_candidate_id uuid not null references public.hr_candidates(id) on delete restrict,
  merged_by uuid references public.profiles(id) on delete restrict,
  merged_at timestamptz not null default now(),
  source_current_document_id uuid,
  target_current_document_id uuid,
  resulting_current_document_id uuid,
  expected_snapshot jsonb not null,
  documents jsonb not null default '[]'::jsonb,
  decisions jsonb not null default '{}'::jsonb,
  source_profile_overrides jsonb not null default '{}'::jsonb,
  target_profile_overrides jsonb not null default '{}'::jsonb,
  resulting_profile_overrides jsonb not null default '{}'::jsonb,
  constraint cv_candidate_merges_not_self
    check (source_candidate_id <> target_candidate_id),
  constraint cv_candidate_merges_source_unique
    unique (source_candidate_id),
  constraint cv_candidate_merges_expected_object
    check (jsonb_typeof(expected_snapshot) = 'object'),
  constraint cv_candidate_merges_documents_array
    check (jsonb_typeof(documents) = 'array'),
  constraint cv_candidate_merges_decisions_object
    check (jsonb_typeof(decisions) = 'object'),
  constraint cv_candidate_merges_source_overrides_object
    check (jsonb_typeof(source_profile_overrides) = 'object'),
  constraint cv_candidate_merges_target_overrides_object
    check (jsonb_typeof(target_profile_overrides) = 'object'),
  constraint cv_candidate_merges_resulting_overrides_object
    check (jsonb_typeof(resulting_profile_overrides) = 'object')
);

-- La identidad histórica del evento no puede perderse al eliminar un perfil:
-- la FK debe ser RESTRICT, coherente con el trigger append-only.
alter table public.cv_candidate_merges
  drop constraint if exists cv_candidate_merges_merged_by_fkey;
alter table public.cv_candidate_merges
  add constraint cv_candidate_merges_merged_by_fkey
  foreign key (merged_by) references public.profiles(id) on delete restrict;

create index if not exists cv_candidate_merges_target_idx
  on public.cv_candidate_merges(target_candidate_id, merged_at desc);
create index if not exists cv_candidate_merges_merged_at_idx
  on public.cv_candidate_merges(merged_at desc);

alter table public.hr_candidate_changes
  add column if not exists merge_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.hr_candidate_changes'::regclass
       and conname = 'hr_candidate_changes_merge_id_fkey'
  ) then
    alter table public.hr_candidate_changes
      add constraint hr_candidate_changes_merge_id_fkey
      foreign key (merge_id)
      references public.cv_candidate_merges(id)
      on delete restrict;
  end if;
end $$;

create index if not exists hr_candidate_changes_merge_idx
  on public.hr_candidate_changes(merge_id)
  where merge_id is not null;

-- 3. Protecciones en PostgreSQL

create or replace function public.cv_guard_hr_candidate_merge()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cycle boolean;
begin
  -- Una ficha terminal es inmutable.
  if tg_op = 'UPDATE' and old.merged_into_candidate_id is not null then
    raise exception 'La ficha ya está fusionada y no puede modificarse.'
      using errcode = 'P0001';
  end if;

  -- El documento vigente debe pertenecer a la ficha.
  if new.current_document_id is not null then
    if not exists (
      select 1
        from public.cv_documents d
       where d.id = new.current_document_id
         and d.candidate_id = new.id
    ) then
      raise exception 'El documento vigente no pertenece a la ficha.'
        using errcode = 'P0001';
    end if;
  end if;

  if new.merged_into_candidate_id is null then
    if new.merged_at is not null then
      raise exception 'Una ficha activa no puede tener merged_at.'
        using errcode = 'P0001';
    end if;
    if exists (
      select 1 from public.cv_candidate_merges m
       where m.source_candidate_id = new.id
    ) then
      raise exception 'Una ficha activa no puede tener un evento como origen.'
        using errcode = 'P0001';
    end if;
    return new;
  end if;

  if new.merged_at is null then
    raise exception 'La ficha fusionada requiere merged_at.'
      using errcode = 'P0001';
  end if;
  if new.current_document_id is not null then
    raise exception 'Una ficha fusionada no puede conservar documento vigente.'
      using errcode = 'P0001';
  end if;
  if new.merged_into_candidate_id = new.id then
    raise exception 'Una ficha no puede fusionarse consigo misma.'
      using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.cv_candidate_merges m
     where m.source_candidate_id = new.id
  ) then
    raise exception 'La ficha ya tiene un evento como origen.'
      using errcode = 'P0001';
  end if;

  -- Recorrido con conjunto de visitados y corte explícito ante ciclos
  -- preexistentes en datos inconsistentes (evita UNION ALL infinito).
  with recursive chain(id, visited, is_cycle) as (
    select new.merged_into_candidate_id,
           array[new.id, new.merged_into_candidate_id],
           new.merged_into_candidate_id = new.id
    union all
    select c.merged_into_candidate_id,
           ch.visited || c.merged_into_candidate_id,
           c.merged_into_candidate_id = any(ch.visited)
      from public.hr_candidates c
      join chain ch on c.id = ch.id
     where c.merged_into_candidate_id is not null
       and not ch.is_cycle
  )
  select exists (
    select 1 from chain where is_cycle or id = new.id
  ) into v_cycle;
  if v_cycle then
    raise exception 'La fusión produciría un ciclo.'
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1
      from public.hr_candidates t
     where t.id = new.merged_into_candidate_id
       and t.merged_into_candidate_id is null
  ) then
    raise exception 'El destino de la fusión debe existir y estar activo.'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.cv_candidate_merges m
     where m.source_candidate_id = new.merged_into_candidate_id
  ) then
    raise exception 'El destino ya fue origen de otra fusión.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists hr_candidates_merge_guard on public.hr_candidates;
create trigger hr_candidates_merge_guard
  before insert or update on public.hr_candidates
  for each row execute function public.cv_guard_hr_candidate_merge();

create or replace function public.cv_guard_document_candidate_state()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.candidate_id is not null and exists (
    select 1
      from public.hr_candidates c
     where c.id = new.candidate_id
       and c.merged_into_candidate_id is not null
  ) then
    raise exception 'No se pueden asignar documentos a una ficha fusionada.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists cv_documents_guard_terminal_candidate on public.cv_documents;
create trigger cv_documents_guard_terminal_candidate
  before insert or update of candidate_id on public.cv_documents
  for each row execute function public.cv_guard_document_candidate_state();

create or replace function public.cv_guard_hr_candidate_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.merged_into_candidate_id is not null
     or exists (
       select 1 from public.cv_candidate_merges m
        where m.source_candidate_id = old.id or m.target_candidate_id = old.id
     )
     or exists (
       select 1 from public.hr_candidate_changes ch
        where ch.candidate_id = old.id
     ) then
    raise exception 'No se puede eliminar una ficha fusionada, referenciada por una fusión o con auditoría histórica.'
      using errcode = 'P0001';
  end if;
  return old;
end;
$$;

drop trigger if exists hr_candidates_protect_merge_trace on public.hr_candidates;
create trigger hr_candidates_protect_merge_trace
  before delete on public.hr_candidates
  for each row execute function public.cv_guard_hr_candidate_delete();

create or replace function public.cv_guard_merge_event_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'Los eventos de fusión son append-only.'
    using errcode = 'P0001';
end;
$$;

drop trigger if exists cv_candidate_merges_no_delete on public.cv_candidate_merges;
create trigger cv_candidate_merges_no_delete
  before update or delete on public.cv_candidate_merges
  for each row execute function public.cv_guard_merge_event_delete();

create or replace function public.cv_assert_candidate_merge_consistency()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
  v_candidate public.hr_candidates%rowtype;
begin
  if tg_table_name = 'hr_candidates' then
    -- Se relee la fila actual: la comprobación es diferida y puede haber varias
    -- actualizaciones de la misma ficha en la transacción.
    select * into v_candidate
      from public.hr_candidates c
     where c.id = new.id;
    if not found then
      return null;
    end if;

    if v_candidate.merged_into_candidate_id is null then
      if exists (
        select 1 from public.cv_candidate_merges m
         where m.source_candidate_id = v_candidate.id
      ) then
        raise exception 'Ficha activa con evento como origen: %', v_candidate.id
          using errcode = 'P0001';
      end if;
    else
      select count(*) into v_count
        from public.cv_candidate_merges m
       where m.source_candidate_id = v_candidate.id
         and m.target_candidate_id = v_candidate.merged_into_candidate_id
         and m.merged_at = v_candidate.merged_at;
      if v_count <> 1 then
        raise exception 'Ficha terminal sin evento de fusión correspondiente: %', v_candidate.id
          using errcode = 'P0001';
      end if;
    end if;
  else
    if tg_op = 'DELETE' then
      raise exception 'Los eventos de fusión son append-only.'
        using errcode = 'P0001';
    end if;
    if not exists (
      select 1
        from public.hr_candidates c
       where c.id = new.source_candidate_id
         and c.merged_into_candidate_id = new.target_candidate_id
         and c.merged_at = new.merged_at
    ) then
      raise exception 'Evento de fusión sin ficha terminal correspondiente: %', new.source_candidate_id
        using errcode = 'P0001';
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists cv_candidates_merge_consistency on public.hr_candidates;
create constraint trigger cv_candidates_merge_consistency
  after insert or update on public.hr_candidates
  deferrable initially deferred
  for each row execute function public.cv_assert_candidate_merge_consistency();

drop trigger if exists cv_candidate_merges_state_consistency on public.cv_candidate_merges;
create constraint trigger cv_candidate_merges_state_consistency
  after insert or update or delete on public.cv_candidate_merges
  deferrable initially deferred
  for each row execute function public.cv_assert_candidate_merge_consistency();

-- 4. RPC seguras para borrado y limpieza

create or replace function public.delete_cv_documents_safe(p_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_candidates uuid[];
  v_recheck uuid[];
  v_deleted int := 0;
begin
  if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then
    return jsonb_build_object('ok', true, 'deleted', 0, 'candidate_ids', '[]'::jsonb);
  end if;

  select coalesce(array_agg(distinct x order by x), array[]::uuid[])
    into v_candidates
    from (
      select d.candidate_id as x
        from public.cv_documents d
       where d.id = any(p_ids) and d.candidate_id is not null
      union
      select c.id as x
        from public.hr_candidates c
       where c.current_document_id = any(p_ids)
    ) s;

  perform 1
    from public.hr_candidates c
   where c.id = any(v_candidates)
   order by c.id
   for update;

  perform 1
    from public.cv_documents d
   where d.id = any(p_ids)
   order by d.id
   for update;

  select coalesce(array_agg(distinct x order by x), array[]::uuid[])
    into v_recheck
    from (
      select d.candidate_id as x
        from public.cv_documents d
       where d.id = any(p_ids) and d.candidate_id is not null
      union
      select c.id as x
        from public.hr_candidates c
       where c.current_document_id = any(p_ids)
    ) s;

  if v_recheck is distinct from v_candidates then
    raise exception 'delete_stale' using errcode = '40001';
  end if;

  delete from public.cv_documents d where d.id = any(p_ids);
  get diagnostics v_deleted = row_count;

  return jsonb_build_object(
    'ok', true,
    'deleted', v_deleted,
    'candidate_ids', to_jsonb(v_candidates)
  );
exception
  when deadlock_detected or lock_not_available or query_canceled then
    raise exception 'delete_retryable_conflict' using errcode = '40001';
end;
$$;

create or replace function public.cleanup_cv_orphan_candidates(p_candidate_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_id uuid;
  v_deleted uuid[] := array[]::uuid[];
  v_skipped jsonb := '[]'::jsonb;
  v_reason text;
begin
  if p_candidate_ids is null or coalesce(array_length(p_candidate_ids, 1), 0) = 0 then
    return jsonb_build_object('ok', true, 'deleted_ids', '[]'::jsonb, 'skipped', '[]'::jsonb);
  end if;

  select coalesce(array_agg(distinct id order by id), array[]::uuid[])
    into v_ids
    from unnest(p_candidate_ids) id
   where id is not null;

  perform 1
    from public.hr_candidates c
   where c.id = any(v_ids)
   order by c.id
   for update;

  foreach v_id in array v_ids loop
    v_reason := null;
    if not exists (select 1 from public.hr_candidates c where c.id = v_id) then
      v_reason := 'missing';
    elsif exists (select 1 from public.hr_candidates c where c.id = v_id and c.merged_into_candidate_id is not null) then
      v_reason := 'merged';
    elsif exists (select 1 from public.cv_documents d where d.candidate_id = v_id) then
      v_reason := 'documents';
    elsif exists (
      select 1 from public.cv_candidate_merges m
       where m.source_candidate_id = v_id or m.target_candidate_id = v_id
    ) then
      v_reason := 'merge_trace';
    elsif exists (select 1 from public.hr_candidate_changes ch where ch.candidate_id = v_id) then
      v_reason := 'audit';
    end if;

    if v_reason is not null then
      v_skipped := v_skipped || jsonb_build_array(
        jsonb_build_object('candidate_id', v_id, 'reason', v_reason)
      );
    else
      delete from public.hr_candidates c where c.id = v_id;
      v_deleted := array_append(v_deleted, v_id);
    end if;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'deleted_ids', to_jsonb(v_deleted),
    'skipped', v_skipped
  );
exception
  when deadlock_detected or lock_not_available or query_canceled then
    return jsonb_build_object(
      'ok', false,
      'retryable', true,
      'deleted_ids', '[]'::jsonb,
      'skipped', '[]'::jsonb
    );
end;
$$;

-- 5. Funciones auxiliares de perfil y expected

create or replace function public.cv_profile_effective_value(
  p_profile jsonb,
  p_key text,
  p_overrides jsonb
)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_parts text[];
begin
  if p_overrides is not null and jsonb_exists(p_overrides, p_key) then
    return p_overrides -> p_key;
  end if;
  if p_profile is null then
    return null;
  end if;
  if p_key = 'summary' then
    return p_profile -> 'summary';
  elsif p_key ~ '^candidate\.' then
    return p_profile -> 'candidate' -> split_part(p_key, '.', 2);
  elsif p_key ~ '^skills\.' then
    return p_profile -> 'skills' -> split_part(p_key, '.', 2);
  elsif p_key ~ '^additional\.' then
    return p_profile -> 'additional' -> split_part(p_key, '.', 2);
  else
    v_parts := string_to_array(p_key, '.');
    return p_profile -> v_parts[1] -> (v_parts[2]::int) -> v_parts[3];
  end if;
end;
$$;

revoke all on function public.cv_profile_effective_value(jsonb, text, jsonb) from public;
revoke all on function public.cv_profile_effective_value(jsonb, text, jsonb) from anon;
revoke all on function public.cv_profile_effective_value(jsonb, text, jsonb) from authenticated;
revoke all on function public.cv_profile_effective_value(jsonb, text, jsonb) from service_role;

create or replace function public.cv_validate_merge_overrides(
  p_overrides jsonb,
  p_profile jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_value jsonb;
  v_item jsonb;
  v_type text;
  v_number numeric;
  v_parts text[];
  v_idx int;
begin
  if p_overrides is null or jsonb_typeof(p_overrides) <> 'object' then
    raise exception 'merge_profile_invalid' using errcode = '22023';
  end if;
  if octet_length(p_overrides::text) > 65536 then
    raise exception 'merge_profile_invalid' using errcode = '22023';
  end if;

  for v_key, v_value in select key, value from jsonb_each(p_overrides) loop
    v_type := jsonb_typeof(v_value);
    if char_length(v_key) > 120 then
      raise exception 'merge_profile_invalid' using errcode = '22023';
    end if;

    if v_key = 'summary' then
      if v_type <> 'string' or char_length(v_value #>> '{}') > 5000 then
        raise exception 'merge_profile_invalid' using errcode = '22023';
      end if;
    elsif v_key ~ '^(candidate\.(full_name|email|phone|location)|experience\.[0-9]{1,2}\.(company|position|period)|education\.[0-9]{1,2}\.(institution|program|level|period|status)|languages\.[0-9]{1,2}\.(name|level)|certifications\.[0-9]{1,2}\.(name|institution|date)|courses\.[0-9]{1,2}\.(name|institution|date)|additional\.(availability|mobility|driver_license|salary_expectation))$' then
      if v_type <> 'null' then
        if v_type <> 'string' or char_length(v_value #>> '{}') > 500 then
          raise exception 'merge_profile_invalid' using errcode = '22023';
        end if;
      end if;
    elsif v_key = 'candidate.age' then
      if v_type <> 'null' then
        if v_type <> 'number' then
          raise exception 'merge_profile_invalid' using errcode = '22023';
        end if;
        v_number := (v_value #>> '{}')::numeric;
        if v_number < 0 or v_number > 120 or v_number <> trunc(v_number) then
          raise exception 'merge_profile_invalid' using errcode = '22023';
        end if;
      end if;
    elsif v_key ~ '^experience\.[0-9]{1,2}\.type$' then
      if v_type <> 'null' then
        if v_type <> 'string' or (v_value #>> '{}') not in ('formal', 'internship', 'social_service', 'freelance') then
          raise exception 'merge_profile_invalid' using errcode = '22023';
        end if;
      end if;
    elsif v_key ~ '^(experience\.[0-9]{1,2}\.(responsibilities|activities|tools)|skills\.(technical|professional|tools)|additional\.achievements)$' then
      if v_type <> 'array' or jsonb_array_length(v_value) > 100 then
        raise exception 'merge_profile_invalid' using errcode = '22023';
      end if;
      for v_item in select value from jsonb_array_elements(v_value) loop
        if jsonb_typeof(v_item) <> 'string'
           or char_length(v_item #>> '{}') > 500
           or btrim(v_item #>> '{}') = '' then
          raise exception 'merge_profile_invalid' using errcode = '22023';
        end if;
      end loop;
    else
      raise exception 'merge_profile_invalid' using errcode = '22023';
    end if;

    -- Aplicabilidad de claves indexadas al perfil base.
    if v_key ~ '^(experience|education|languages|certifications|courses)\.[0-9]{1,2}\.' then
      v_parts := string_to_array(v_key, '.');
      v_idx := v_parts[2]::int;
      if v_parts[2] <> v_idx::text then
        raise exception 'merge_profile_invalid' using errcode = '22023';
      end if;
      if p_profile is null
         or jsonb_typeof(p_profile -> v_parts[1]) is distinct from 'array' then
        raise exception 'merge_profile_invalid' using errcode = '22023';
      end if;
      if v_idx >= jsonb_array_length(p_profile -> v_parts[1]) then
        raise exception 'merge_profile_invalid' using errcode = '22023';
      end if;
    end if;
  end loop;

  if p_overrides <> '{}'::jsonb and p_profile is null then
    raise exception 'merge_no_current_document' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function public.cv_validate_merge_overrides(jsonb, jsonb) from public;
revoke all on function public.cv_validate_merge_overrides(jsonb, jsonb) from anon;
revoke all on function public.cv_validate_merge_overrides(jsonb, jsonb) from authenticated;
revoke all on function public.cv_validate_merge_overrides(jsonb, jsonb) from service_role;

create or replace function public.cv_candidate_merge_expected(
  p_source uuid,
  p_target uuid,
  p_current_document_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_source uuid;
  v_target uuid;
  v_current uuid;
  v_base_candidate uuid;
  v_base_profile jsonb;
  v_base_result jsonb;
  v_base_processed timestamptz;
  v_base_status text;
  v_docs jsonb;
  v_replacements jsonb;
  v_reservations jsonb;
begin
  select c.id into v_source from public.hr_candidates c where c.id = p_source;
  select c.id into v_target from public.hr_candidates c where c.id = p_target;

  v_current := p_current_document_id;
  if v_current is null then
    select coalesce(
      (select c.current_document_id from public.hr_candidates c where c.id = p_target),
      (select c.current_document_id from public.hr_candidates c where c.id = p_source)
    ) into v_current;
  end if;

  if v_current is not null then
    select d.candidate_id, d.analysis_profile, d.analysis_result, d.processed_at, d.analysis_status
      into v_base_candidate, v_base_profile, v_base_result, v_base_processed, v_base_status
      from public.cv_documents d
     where d.id = v_current;
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'document_id', d.id,
      'candidate_id', d.candidate_id,
      'status', d.status,
      'attempts', d.attempts,
      'attempt_id', d.attempt_id,
      'error_code', d.error_code,
      'replaces_document_id', d.replaces_document_id,
      'file_sha256', d.file_sha256,
      'analysis_status', d.analysis_status,
      'analysis_profile_sha256', case when d.analysis_profile is null then null else public.cv_merge_sha256(d.analysis_profile) end,
      'analysis_result_sha256', case when d.analysis_result is null then null else public.cv_merge_sha256(d.analysis_result) end,
      'processed_at', case when d.processed_at is null then null else to_char(d.processed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') end,
      'updated_at', to_char(d.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    ) order by d.id
  ), '[]'::jsonb)
  into v_docs
  from public.cv_documents d
  where d.candidate_id in (p_source, p_target);

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'document_id', d.id,
      'candidate_id', d.candidate_id,
      'status', d.status,
      'replaces_document_id', d.replaces_document_id,
      'updated_at', to_char(d.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    ) order by d.id
  ), '[]'::jsonb)
  into v_replacements
  from public.cv_documents d
  where d.candidate_id in (p_source, p_target)
    and d.replaces_document_id is not null
    and d.status in ('pending', 'processing');

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'file_sha256', r.file_sha256,
      'document_id', r.document_id,
      'attempt_id', r.attempt_id,
      'state', r.state,
      'expires_at', case when r.expires_at is null then null else to_char(r.expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') end,
      'updated_at', to_char(r.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    ) order by r.file_sha256, r.document_id, r.attempt_id
  ), '[]'::jsonb)
  into v_reservations
  from public.cv_hash_reservations r
  where r.document_id in (
    select d.id from public.cv_documents d where d.candidate_id in (p_source, p_target)
  );

  return jsonb_build_object(
    'version', 1,
    'source', (
      select jsonb_build_object(
        'candidate_id', c.id,
        'updated_at', to_char(c.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'merged_into_candidate_id', c.merged_into_candidate_id,
        'merged_at', case when c.merged_at is null then null else to_char(c.merged_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') end,
        'current_document_id', c.current_document_id,
        'profile_overrides_sha256', public.cv_merge_sha256(coalesce(c.profile_overrides, '{}'::jsonb))
      ) from public.hr_candidates c where c.id = p_source
    ),
    'target', (
      select jsonb_build_object(
        'candidate_id', c.id,
        'updated_at', to_char(c.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'merged_into_candidate_id', c.merged_into_candidate_id,
        'merged_at', case when c.merged_at is null then null else to_char(c.merged_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') end,
        'current_document_id', c.current_document_id,
        'profile_overrides_sha256', public.cv_merge_sha256(coalesce(c.profile_overrides, '{}'::jsonb))
      ) from public.hr_candidates c where c.id = p_target
    ),
    'base', jsonb_build_object(
      'candidate_id', v_base_candidate,
      'document_id', v_current,
      'analysis_profile_sha256', case when v_base_profile is null then null else public.cv_merge_sha256(v_base_profile) end,
      'analysis_result_sha256', case when v_base_result is null then null else public.cv_merge_sha256(v_base_result) end,
      'processed_at', case when v_base_processed is null then null else to_char(v_base_processed at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') end,
      'analysis_status', v_base_status
    ),
    'documents', v_docs,
    'active_replacements', v_replacements,
    'reservations', v_reservations
  );
end;
$$;

revoke all on function public.cv_candidate_merge_expected(uuid, uuid, uuid) from public;
revoke all on function public.cv_candidate_merge_expected(uuid, uuid, uuid) from anon;
revoke all on function public.cv_candidate_merge_expected(uuid, uuid, uuid) from authenticated;
revoke all on function public.cv_candidate_merge_expected(uuid, uuid, uuid) from service_role;

-- 6. RPC de vista previa

create or replace function public.preview_cv_candidate_merge(
  p_source_candidate_id uuid,
  p_target_candidate_id uuid,
  p_current_document_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source public.hr_candidates%rowtype;
  v_target public.hr_candidates%rowtype;
  v_base_candidate uuid;
  v_base_overrides jsonb;
  v_other_overrides jsonb;
  v_current uuid;
  v_key text;
  v_target_value jsonb;
  v_source_value jsonb;
  v_target_present boolean;
  v_source_present boolean;
  v_conflicts jsonb := '[]'::jsonb;
  v_blockers jsonb := '[]'::jsonb;
  v_invalid_chain boolean := false;
  v_options jsonb;
  v_expected jsonb;
  v_docs jsonb;
begin
  if auth.uid() is null or not public.is_cv_hr_admin() then
    raise exception 'Solo un administrador de RH puede previsualizar una fusión.'
      using errcode = '42501';
  end if;

  if p_source_candidate_id is null or p_target_candidate_id is null then
    raise exception 'Fichas inválidas.' using errcode = '22023';
  end if;
  if p_source_candidate_id = p_target_candidate_id then
    raise exception 'No se puede fusionar una ficha consigo misma.' using errcode = 'P0001';
  end if;

  select * into v_source from public.hr_candidates c where c.id = p_source_candidate_id;
  if not found then raise exception 'Ficha origen no encontrada.' using errcode = 'P0002'; end if;
  select * into v_target from public.hr_candidates c where c.id = p_target_candidate_id;
  if not found then raise exception 'Ficha destino no encontrada.' using errcode = 'P0002'; end if;
  if v_source.merged_into_candidate_id is not null or v_target.merged_into_candidate_id is not null then
    raise exception 'Una ficha fusionada no puede participar en otra fusión.' using errcode = 'P0001';
  end if;

  v_current := p_current_document_id;
  if v_current is null then
    v_current := coalesce(v_target.current_document_id, v_source.current_document_id);
  end if;
  if v_current is not null
     and v_current is distinct from v_source.current_document_id
     and v_current is distinct from v_target.current_document_id then
    raise exception 'El documento vigente elegido no pertenece a las fichas.' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.cv_documents d
     where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       and d.replaces_document_id is not null
       and d.status in ('pending', 'processing')
  ) then
    v_blockers := v_blockers || jsonb_build_array(jsonb_build_object('code', 'active_replacement'));
  end if;
  if exists (
    select 1 from public.cv_documents d
     where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       and (d.status in ('pending', 'processing')
            or d.error_code in ('delete_pending', 'delete_pending_upload'))
  ) then
    v_blockers := v_blockers || jsonb_build_array(jsonb_build_object('code', 'document_in_progress'));
  end if;
  if exists (
    select 1
      from public.cv_hash_reservations r
      join public.cv_documents d on d.id = r.document_id
     where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       and r.state = 'processing'
  ) then
    v_blockers := v_blockers || jsonb_build_array(jsonb_build_object('code', 'hash_reservation_processing'));
  end if;
  if v_current is null
     and (coalesce(v_source.profile_overrides, '{}'::jsonb) <> '{}'::jsonb
          or coalesce(v_target.profile_overrides, '{}'::jsonb) <> '{}'::jsonb) then
    v_blockers := v_blockers || jsonb_build_array(jsonb_build_object('code', 'merge_no_current_document'));
  end if;

  -- Mismas inconsistencias estructurales que valida merge_cv_candidates().
  if exists (
    select 1
      from public.cv_documents d
     where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       and d.replaces_document_id is not null
       and not exists (
         select 1 from public.cv_documents r
          where r.id = d.replaces_document_id
            and r.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       )
  ) then
    v_invalid_chain := true;
  else
    with recursive walk(start_id, current_id, path, is_cycle) as (
      select d.id, d.replaces_document_id, array[d.id], false
        from public.cv_documents d
       where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
      union all
      select w.start_id, r.replaces_document_id, w.path || r.id, r.id = any(w.path)
        from walk w
        join public.cv_documents r on r.id = w.current_id
       where not w.is_cycle and w.current_id is not null
    )
    select exists (select 1 from walk where is_cycle) into v_invalid_chain;
  end if;
  if v_invalid_chain then
    v_blockers := v_blockers || jsonb_build_array(jsonb_build_object('code', 'invalid_replacement_chain'));
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'document_id', x.id,
    'candidate_id', x.candidate_id,
    'status', x.status,
    'error_code', x.error_code,
    'replaces_document_id', x.replaces_document_id,
    'is_current', x.id in (v_source.current_document_id, v_target.current_document_id)
  ) order by x.id), '[]'::jsonb)
  into v_docs
  from public.cv_documents x
  where x.candidate_id in (p_source_candidate_id, p_target_candidate_id);

  select coalesce(jsonb_agg(jsonb_build_object(
    'document_id', x.id,
    'candidate_id', x.candidate_id
  ) order by x.id), '[]'::jsonb)
  into v_options
  from public.cv_documents x
  where x.id in (v_source.current_document_id, v_target.current_document_id);

  if v_current is null then
    v_base_candidate := null;
    v_base_overrides := '{}'::jsonb;
    v_other_overrides := '{}'::jsonb;
  else
    select d.candidate_id into v_base_candidate from public.cv_documents d where d.id = v_current;
    if v_base_candidate = p_source_candidate_id then
      v_base_overrides := coalesce(v_source.profile_overrides, '{}'::jsonb);
      v_other_overrides := coalesce(v_target.profile_overrides, '{}'::jsonb);
    else
      v_base_overrides := coalesce(v_target.profile_overrides, '{}'::jsonb);
      v_other_overrides := coalesce(v_source.profile_overrides, '{}'::jsonb);
    end if;

    for v_key in
      select distinct k
        from (
          select jsonb_object_keys(v_base_overrides) as k
          union
          select jsonb_object_keys(v_other_overrides) as k
        ) keys
       order by k
    loop
      v_target_present := jsonb_exists(coalesce(v_target.profile_overrides, '{}'::jsonb), v_key);
      v_source_present := jsonb_exists(coalesce(v_source.profile_overrides, '{}'::jsonb), v_key);
      v_target_value := case when v_target_present then v_target.profile_overrides -> v_key else null end;
      v_source_value := case when v_source_present then v_source.profile_overrides -> v_key else null end;
      if v_target_present and v_source_present and v_target_value = v_source_value then
        continue;
      end if;
      if v_base_candidate = p_source_candidate_id then
        if not v_target_present then
          continue;
        end if;
      else
        if not v_source_present then
          continue;
        end if;
      end if;
      v_conflicts := v_conflicts || jsonb_build_array(jsonb_build_object(
        'field_path', v_key,
        'target_present', v_target_present,
        'target_value', v_target_value,
        'source_present', v_source_present,
        'source_value', v_source_value
      ));
    end loop;
  end if;

  v_expected := public.cv_candidate_merge_expected(p_source_candidate_id, p_target_candidate_id, v_current);

  return jsonb_build_object(
    'ok', true,
    'source', jsonb_build_object(
      'candidate_id', v_source.id,
      'current_document_id', v_source.current_document_id,
      'profile_overrides', v_source.profile_overrides,
      'updated_at', v_source.updated_at
    ),
    'target', jsonb_build_object(
      'candidate_id', v_target.id,
      'current_document_id', v_target.current_document_id,
      'profile_overrides', v_target.profile_overrides,
      'updated_at', v_target.updated_at
    ),
    'documents', v_docs,
    'current_document_options', v_options,
    'base_candidate_id', v_base_candidate,
    'blockers', v_blockers,
    'conflicts', v_conflicts,
    'expected', v_expected
  );
end;
$$;

-- 7. RPC transaccional de fusión

create or replace function public.merge_cv_candidates(
  p_source_candidate_id uuid,
  p_target_candidate_id uuid,
  p_current_document_id uuid,
  p_override_decisions jsonb,
  p_expected jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source public.hr_candidates%rowtype;
  v_target public.hr_candidates%rowtype;
  v_source_current uuid;
  v_target_current uuid;
  v_current uuid;
  v_base_candidate uuid;
  v_base_profile jsonb;
  v_old_target_profile jsonb;
  v_base_overrides jsonb;
  v_other_overrides jsonb;
  v_final_overrides jsonb;
  v_expected jsonb;
  v_merged_at timestamptz := now();
  v_docs_json jsonb;
  v_merge_id uuid;
  v_key text;
  v_decision jsonb;
  v_choice text;
  v_target_overrides jsonb;
  v_source_overrides jsonb;
  v_target_present boolean;
  v_source_present boolean;
  v_required boolean;
  v_value jsonb;
  v_old_present boolean;
  v_new_present boolean;
  v_old_effective jsonb;
  v_new_effective jsonb;
  v_changed int := 0;
  v_cycle boolean;
  v_count int;
  v_doc record;
  v_decisions_valid boolean;
begin
  if auth.uid() is null or not public.is_cv_hr_admin() then
    raise exception 'Solo un administrador de RH puede fusionar fichas.'
      using errcode = '42501';
  end if;

  if p_source_candidate_id is null or p_target_candidate_id is null then
    raise exception 'Fichas inválidas.' using errcode = '22023';
  end if;
  if p_source_candidate_id = p_target_candidate_id then
    raise exception 'No se puede fusionar una ficha consigo misma.' using errcode = 'P0001';
  end if;
  if p_override_decisions is null or jsonb_typeof(p_override_decisions) <> 'object' then
    raise exception 'merge_override_decision_invalid' using errcode = '22023';
  end if;
  if p_expected is null or jsonb_typeof(p_expected) <> 'object' then
    raise exception 'merge_expected_invalid' using errcode = '22023';
  end if;

  set local lock_timeout = '5s';

  perform 1
    from public.hr_candidates c
   where c.id in (p_source_candidate_id, p_target_candidate_id)
   order by c.id
   for update;

  select * into v_source from public.hr_candidates c where c.id = p_source_candidate_id;
  if not found then raise exception 'Ficha origen no encontrada.' using errcode = 'P0002'; end if;
  select * into v_target from public.hr_candidates c where c.id = p_target_candidate_id;
  if not found then raise exception 'Ficha destino no encontrada.' using errcode = 'P0002'; end if;

  if v_source.merged_into_candidate_id is not null
     or v_target.merged_into_candidate_id is not null
     or exists (
       select 1 from public.cv_candidate_merges m
        where m.source_candidate_id in (p_source_candidate_id, p_target_candidate_id)
     ) then
    raise exception 'Una ficha fusionada o ya utilizada como origen no puede volver a fusionarse.'
      using errcode = 'P0001';
  end if;

  perform 1
    from public.cv_documents d
   where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
   order by d.id
   for update;

  perform 1
    from public.cv_hash_reservations r
   where r.document_id in (
     select d.id from public.cv_documents d
      where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
   )
   order by r.file_sha256
   for update;

  v_expected := public.cv_candidate_merge_expected(
    p_source_candidate_id, p_target_candidate_id, p_current_document_id
  );
  if v_expected is distinct from p_expected then
    raise exception 'merge_preview_stale' using errcode = '40001';
  end if;

  -- Revalidar estados después de los bloqueos.
  if exists (
    select 1 from public.cv_documents d
     where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       and d.replaces_document_id is not null
       and d.status in ('pending', 'processing')
  ) then
    raise exception 'La fusión está bloqueada: hay un reemplazo activo.'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.cv_documents d
     where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       and (d.status in ('pending', 'processing')
            or d.error_code in ('delete_pending', 'delete_pending_upload'))
  ) then
    raise exception 'La fusión está bloqueada: hay documentos en proceso o en eliminación.'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1
      from public.cv_hash_reservations r
      join public.cv_documents d on d.id = r.document_id
     where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       and r.state = 'processing'
  ) then
    raise exception 'La fusión está bloqueada: hay reservas SHA-256 en processing.'
      using errcode = 'P0001';
  end if;

  -- Cadena de reemplazos dentro de la unión y sin ciclos.
  if exists (
    select 1
      from public.cv_documents d
     where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       and d.replaces_document_id is not null
       and not exists (
         select 1 from public.cv_documents r
          where r.id = d.replaces_document_id
            and r.candidate_id in (p_source_candidate_id, p_target_candidate_id)
       )
  ) then
    raise exception 'merge_invalid_replacement_chain' using errcode = 'P0001';
  end if;

  with recursive walk(start_id, current_id, path, cycle) as (
    select d.id, d.replaces_document_id, array[d.id], false
      from public.cv_documents d
     where d.candidate_id in (p_source_candidate_id, p_target_candidate_id)
    union all
    select w.start_id, r.replaces_document_id, w.path || r.id, r.id = any(w.path)
      from walk w
      join public.cv_documents r on r.id = w.current_id
     where not w.cycle and w.current_id is not null
  )
  select exists (select 1 from walk where cycle) into v_cycle;
  if v_cycle then
    raise exception 'merge_invalid_replacement_chain' using errcode = 'P0001';
  end if;

  v_current := p_current_document_id;
  if v_current is null then
    if v_source.current_document_id is not null or v_target.current_document_id is not null then
      raise exception 'Debe elegir un documento vigente entre los candidatos.'
        using errcode = 'P0001';
    end if;
    if coalesce(v_source.profile_overrides, '{}'::jsonb) <> '{}'::jsonb
       or coalesce(v_target.profile_overrides, '{}'::jsonb) <> '{}'::jsonb then
      raise exception 'merge_no_current_document' using errcode = 'P0001';
    end if;
    v_base_candidate := null;
    v_base_profile := null;
  else
    if v_current is distinct from v_source.current_document_id
       and v_current is distinct from v_target.current_document_id then
      raise exception 'El documento vigente elegido no pertenece a las fichas.'
        using errcode = 'P0001';
    end if;
    select d.candidate_id, d.analysis_profile
      into v_base_candidate, v_base_profile
      from public.cv_documents d
     where d.id = v_current;
    if not found then
      raise exception 'El documento vigente elegido no existe.' using errcode = 'P0002';
    end if;
  end if;

  v_source_overrides := coalesce(v_source.profile_overrides, '{}'::jsonb);
  v_target_overrides := coalesce(v_target.profile_overrides, '{}'::jsonb);

  if v_base_candidate is null then
    if p_override_decisions <> '{}'::jsonb then
      raise exception 'merge_override_decision_unexpected' using errcode = '22023';
    end if;
    v_final_overrides := '{}'::jsonb;
  else
    if v_base_candidate = p_source_candidate_id then
      v_base_overrides := v_source_overrides;
      v_other_overrides := v_target_overrides;
    else
      v_base_overrides := v_target_overrides;
      v_other_overrides := v_source_overrides;
    end if;

    -- Validar forma de cada decisión y construir overrides finales.
    v_final_overrides := v_base_overrides;
    for v_key, v_decision in select key, value from jsonb_each(p_override_decisions) loop
      if not (v_base_overrides ? v_key or v_other_overrides ? v_key) then
        raise exception 'merge_override_decision_unexpected' using errcode = '22023';
      end if;
      if jsonb_typeof(v_decision) = 'string' then
        v_choice := v_decision #>> '{}';
        if v_choice = 'target' then
          v_target_present := jsonb_exists(v_target_overrides, v_key);
          if not v_target_present then
            raise exception 'merge_override_decision_invalid' using errcode = '22023';
          end if;
          v_final_overrides := jsonb_set(v_final_overrides, array[v_key], v_target_overrides -> v_key, true);
        elsif v_choice = 'source' then
          v_source_present := jsonb_exists(v_source_overrides, v_key);
          if not v_source_present then
            raise exception 'merge_override_decision_invalid' using errcode = '22023';
          end if;
          v_final_overrides := jsonb_set(v_final_overrides, array[v_key], v_source_overrides -> v_key, true);
        elsif v_choice = 'remove' then
          v_final_overrides := v_final_overrides - v_key;
        else
          raise exception 'merge_override_decision_invalid' using errcode = '22023';
        end if;
      elsif jsonb_typeof(v_decision) = 'object' then
        if (select count(*) from jsonb_object_keys(v_decision) as k) = 1
           and v_decision ? 'value' then
          v_final_overrides := jsonb_set(v_final_overrides, array[v_key], v_decision -> 'value', true);
        else
          raise exception 'merge_override_decision_invalid' using errcode = '22023';
        end if;
      else
        raise exception 'merge_override_decision_invalid' using errcode = '22023';
      end if;
    end loop;

    -- Exigir decisiones para overrides no base y conflictos.
    for v_key in
      select distinct k
        from (
          select jsonb_object_keys(v_base_overrides) as k
          union
          select jsonb_object_keys(v_other_overrides) as k
        ) keys
       order by k
    loop
      v_target_present := jsonb_exists(v_target_overrides, v_key);
      v_source_present := jsonb_exists(v_source_overrides, v_key);
      v_required := false;
      if v_other_overrides ? v_key then
        if not v_base_overrides ? v_key
           or v_base_overrides -> v_key is distinct from v_other_overrides -> v_key then
          v_required := true;
        end if;
      end if;
      if v_required and not p_override_decisions ? v_key then
        raise exception 'merge_override_decision_missing: %', v_key
          using errcode = 'P0001';
      end if;
    end loop;

    perform public.cv_validate_merge_overrides(v_final_overrides, v_base_profile);
  end if;

  -- (La vigencia de p_expected ya se comprobó tras adquirir todos los locks.)

  -- Snapshot de documentos.
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'document_id', d.id,
      'previous_candidate_id', p_source_candidate_id,
      'status', d.status,
      'was_current', d.id is not distinct from v_source.current_document_id,
      'replaces_document_id', d.replaces_document_id,
      'is_current_after', d.id = v_current
    ) order by d.id
  ), '[]'::jsonb)
  into v_docs_json
  from public.cv_documents d
  where d.candidate_id = p_source_candidate_id;

  -- Perfil base antiguo del destino para auditoría de overrides.
  if v_target.current_document_id is not null then
    select d.analysis_profile into v_old_target_profile
      from public.cv_documents d where d.id = v_target.current_document_id;
  end if;

  update public.hr_candidates
     set current_document_id = null
   where id = p_source_candidate_id;

  update public.cv_documents
     set candidate_id = p_target_candidate_id
   where candidate_id = p_source_candidate_id;

  update public.hr_candidates
     set current_document_id = v_current,
         profile_overrides = v_final_overrides
   where id = p_target_candidate_id;

  update public.hr_candidates
     set merged_into_candidate_id = p_target_candidate_id,
         merged_at = v_merged_at
   where id = p_source_candidate_id;

  insert into public.cv_candidate_merges (
    source_candidate_id,
    target_candidate_id,
    merged_by,
    merged_at,
    source_current_document_id,
    target_current_document_id,
    resulting_current_document_id,
    expected_snapshot,
    documents,
    decisions,
    source_profile_overrides,
    target_profile_overrides,
    resulting_profile_overrides
  ) values (
    p_source_candidate_id,
    p_target_candidate_id,
    auth.uid(),
    v_merged_at,
    v_source.current_document_id,
    v_target.current_document_id,
    v_current,
    v_expected,
    v_docs_json,
    jsonb_build_object(
      'current_document_id', v_current,
      'base_candidate_id', v_base_candidate,
      'override_decisions', p_override_decisions
    ),
    v_source_overrides,
    v_target_overrides,
    v_final_overrides
  )
  returning id into v_merge_id;

  -- Auditoría de cambios de overrides derivados de la fusión.
  for v_key in
    select distinct k
      from (
        select jsonb_object_keys(v_target_overrides) as k
        union
        select jsonb_object_keys(v_final_overrides) as k
      ) keys
     order by k
  loop
    v_old_present := jsonb_exists(v_target_overrides, v_key);
    v_new_present := jsonb_exists(v_final_overrides, v_key);
    if v_old_present = v_new_present
       and (not v_old_present or v_target_overrides -> v_key = v_final_overrides -> v_key) then
      continue;
    end if;
    v_old_effective := public.cv_profile_effective_value(v_old_target_profile, v_key, v_target_overrides);
    v_new_effective := public.cv_profile_effective_value(v_base_profile, v_key, v_final_overrides);
    insert into public.hr_candidate_changes (
      candidate_id,
      changed_by,
      field_path,
      old_value,
      new_value,
      merge_id
    ) values (
      p_target_candidate_id,
      auth.uid(),
      v_key,
      v_old_effective,
      v_new_effective,
      v_merge_id
    );
    v_changed := v_changed + 1;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'merge_id', v_merge_id,
    'source_candidate_id', p_source_candidate_id,
    'target_candidate_id', p_target_candidate_id,
    'resulting_current_document_id', v_current,
    'changed_fields', v_changed,
    'documents', v_docs_json,
    'profile_overrides', v_final_overrides
  );
exception
  when deadlock_detected or lock_not_available or query_canceled then
    raise exception 'merge_retryable_conflict' using errcode = '40001';
end;
$$;

-- 8. Permisos

revoke all on function public.preview_cv_candidate_merge(uuid, uuid, uuid) from public;
revoke all on function public.preview_cv_candidate_merge(uuid, uuid, uuid) from anon;
revoke all on function public.preview_cv_candidate_merge(uuid, uuid, uuid) from service_role;
grant execute on function public.preview_cv_candidate_merge(uuid, uuid, uuid) to authenticated;

revoke all on function public.merge_cv_candidates(uuid, uuid, uuid, jsonb, jsonb) from public;
revoke all on function public.merge_cv_candidates(uuid, uuid, uuid, jsonb, jsonb) from anon;
revoke all on function public.merge_cv_candidates(uuid, uuid, uuid, jsonb, jsonb) from service_role;
grant execute on function public.merge_cv_candidates(uuid, uuid, uuid, jsonb, jsonb) to authenticated;

revoke all on function public.delete_cv_documents_safe(uuid[]) from public;
revoke all on function public.delete_cv_documents_safe(uuid[]) from anon;
revoke all on function public.delete_cv_documents_safe(uuid[]) from authenticated;
grant execute on function public.delete_cv_documents_safe(uuid[]) to service_role;

revoke all on function public.cleanup_cv_orphan_candidates(uuid[]) from public;
revoke all on function public.cleanup_cv_orphan_candidates(uuid[]) from anon;
revoke all on function public.cleanup_cv_orphan_candidates(uuid[]) from authenticated;
grant execute on function public.cleanup_cv_orphan_candidates(uuid[]) to service_role;

alter table public.cv_candidate_merges enable row level security;

drop policy if exists "cv_candidate_merges_select_hr" on public.cv_candidate_merges;
create policy "cv_candidate_merges_select_hr"
  on public.cv_candidate_merges
  for select
  to authenticated
  using (public.is_cv_hr_viewer());

revoke all on public.cv_candidate_merges from public;
revoke all on public.cv_candidate_merges from anon;
revoke all on public.cv_candidate_merges from authenticated;
revoke all on public.cv_candidate_merges from service_role;
grant select on public.cv_candidate_merges to authenticated;

-- 9. RPC existentes adaptadas

create or replace function public.update_cv_candidate_profile(
  p_candidate_id uuid,
  p_profile_overrides jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_profile jsonb;
  v_current uuid;
  v_merged uuid;
  v_key text;
  v_value jsonb;
  v_item jsonb;
  v_type text;
  v_number numeric;
  v_old_present boolean;
  v_new_present boolean;
  v_old_value jsonb;
  v_new_value jsonb;
  v_old_effective jsonb;
  v_new_effective jsonb;
  v_parts text[];
  v_idx int;
  v_changed int := 0;
  v_updated_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'No hay una sesión activa.' using errcode = '42501';
  end if;

  if not public.is_cv_hr_admin() then
    raise exception 'Solo un administrador de RH puede editar el perfil.' using errcode = '42501';
  end if;

  if p_profile_overrides is null or jsonb_typeof(p_profile_overrides) <> 'object' then
    raise exception 'El perfil contiene ajustes inválidos.' using errcode = '22023';
  end if;

  if octet_length(p_profile_overrides::text) > 65536 then
    raise exception 'El perfil contiene demasiados ajustes.' using errcode = '22023';
  end if;

  select c.profile_overrides, c.current_document_id, c.merged_into_candidate_id
    into v_old, v_current, v_merged
    from public.hr_candidates c
   where c.id = p_candidate_id
   for update;

  if not found then
    raise exception 'Candidato no encontrado.' using errcode = 'P0002';
  end if;

  if v_merged is not null then
    raise exception 'La ficha está fusionada y no puede editarse.' using errcode = 'P0001';
  end if;

  v_old := coalesce(v_old, '{}'::jsonb);

  if v_current is not null then
    select d.analysis_profile
      into v_profile
      from public.cv_documents d
     where d.id = v_current
       and d.candidate_id = p_candidate_id
       and d.analysis_profile is not null;
  end if;
  if v_profile is null then
    select d.analysis_profile
      into v_profile
      from public.cv_documents d
     where d.candidate_id = p_candidate_id
       and d.analysis_profile is not null
     order by d.processed_at desc nulls last, d.created_at desc
     limit 1;
  end if;

  for v_key, v_value in
    select key, value from jsonb_each(p_profile_overrides)
  loop
    v_type := jsonb_typeof(v_value);
    if char_length(v_key) > 120 then
      raise exception 'Campo de perfil no permitido.' using errcode = '22023';
    end if;

    if v_key = 'summary' then
      if v_type <> 'string' then
        raise exception 'El resumen del perfil no es válido.' using errcode = '22023';
      end if;
      if char_length(v_value #>> '{}') > 5000 then
        raise exception 'El resumen del perfil es demasiado largo.' using errcode = '22023';
      end if;
    elsif v_key ~ '^(candidate\.(full_name|email|phone|location)|experience\.[0-9]{1,2}\.(company|position|period)|education\.[0-9]{1,2}\.(institution|program|level|period|status)|languages\.[0-9]{1,2}\.(name|level)|certifications\.[0-9]{1,2}\.(name|institution|date)|courses\.[0-9]{1,2}\.(name|institution|date)|additional\.(availability|mobility|driver_license|salary_expectation))$' then
      if v_type <> 'null' then
        if v_type <> 'string' then
          raise exception 'Campo de perfil no válido: %', v_key using errcode = '22023';
        end if;
        if char_length(v_value #>> '{}') > 500 then
          raise exception 'Campo de perfil demasiado largo: %', v_key using errcode = '22023';
        end if;
      end if;
    elsif v_key = 'candidate.age' then
      if v_type <> 'null' then
        if v_type <> 'number' then
          raise exception 'La edad del perfil no es válida.' using errcode = '22023';
        end if;
        v_number := (v_value #>> '{}')::numeric;
        if v_number < 0 or v_number > 120 or v_number <> trunc(v_number) then
          raise exception 'La edad del perfil no es válida.' using errcode = '22023';
        end if;
      end if;
    elsif v_key ~ '^experience\.[0-9]{1,2}\.type$' then
      if v_type <> 'null' then
        if v_type <> 'string' then
          raise exception 'Tipo de experiencia no válido.' using errcode = '22023';
        end if;
        if (v_value #>> '{}') not in ('formal', 'internship', 'social_service', 'freelance') then
          raise exception 'Tipo de experiencia no válido.' using errcode = '22023';
        end if;
      end if;
    elsif v_key ~ '^(experience\.[0-9]{1,2}\.(responsibilities|activities|tools)|skills\.(technical|professional|tools)|additional\.achievements)$' then
      if v_type <> 'array' then
        raise exception 'Lista de perfil no válida: %', v_key using errcode = '22023';
      end if;
      if jsonb_array_length(v_value) > 100 then
        raise exception 'Lista de perfil demasiado larga: %', v_key using errcode = '22023';
      end if;
      for v_item in select value from jsonb_array_elements(v_value)
      loop
        if jsonb_typeof(v_item) <> 'string' then
          raise exception 'Elemento de lista no válido: %', v_key using errcode = '22023';
        end if;
        if char_length(v_item #>> '{}') > 500 or btrim(v_item #>> '{}') = '' then
          raise exception 'Elemento de lista no válido: %', v_key using errcode = '22023';
        end if;
      end loop;
    else
      raise exception 'Campo de perfil no permitido: %', v_key using errcode = '22023';
    end if;

    if v_key ~ '^(experience|education|languages|certifications|courses)\.[0-9]{1,2}\.' then
      v_parts := string_to_array(v_key, '.');
      v_idx := v_parts[2]::int;
      if v_parts[2] <> v_idx::text then
        raise exception 'Campo de perfil no permitido: %', v_key using errcode = '22023';
      end if;
      if v_profile is null
         or jsonb_typeof(v_profile -> v_parts[1]) is distinct from 'array' then
        raise exception 'Campo de perfil fuera de rango: %', v_key using errcode = '22023';
      end if;
      if v_idx >= jsonb_array_length(v_profile -> v_parts[1]) then
        raise exception 'Campo de perfil fuera de rango: %', v_key using errcode = '22023';
      end if;
    end if;
  end loop;

  for v_key in
    select all_keys.key
      from (
        select key from jsonb_each(v_old)
        union
        select key from jsonb_each(p_profile_overrides)
      ) all_keys
     order by all_keys.key
  loop
    v_old_present := jsonb_exists(v_old, v_key);
    v_new_present := jsonb_exists(p_profile_overrides, v_key);
    v_old_value := case when v_old_present then v_old -> v_key else null::jsonb end;
    v_new_value := case when v_new_present then p_profile_overrides -> v_key else null::jsonb end;
    if v_old_present = v_new_present and v_old_value = v_new_value then
      continue;
    end if;

    if v_old_present then
      v_old_effective := v_old_value;
    elsif v_profile is null then
      v_old_effective := null;
    elsif v_key = 'summary' then
      v_old_effective := v_profile -> 'summary';
    elsif v_key ~ '^candidate\.' then
      v_old_effective := v_profile -> 'candidate' -> split_part(v_key, '.', 2);
    elsif v_key ~ '^skills\.' then
      v_old_effective := v_profile -> 'skills' -> split_part(v_key, '.', 2);
    elsif v_key ~ '^additional\.' then
      v_old_effective := v_profile -> 'additional' -> split_part(v_key, '.', 2);
    else
      v_parts := string_to_array(v_key, '.');
      v_old_effective := v_profile -> v_parts[1] -> (v_parts[2]::int) -> v_parts[3];
    end if;

    if v_new_present then
      v_new_effective := v_new_value;
    elsif v_profile is null then
      v_new_effective := null;
    elsif v_key = 'summary' then
      v_new_effective := v_profile -> 'summary';
    elsif v_key ~ '^candidate\.' then
      v_new_effective := v_profile -> 'candidate' -> split_part(v_key, '.', 2);
    elsif v_key ~ '^skills\.' then
      v_new_effective := v_profile -> 'skills' -> split_part(v_key, '.', 2);
    elsif v_key ~ '^additional\.' then
      v_new_effective := v_profile -> 'additional' -> split_part(v_key, '.', 2);
    else
      v_parts := string_to_array(v_key, '.');
      v_new_effective := v_profile -> v_parts[1] -> (v_parts[2]::int) -> v_parts[3];
    end if;

    insert into public.hr_candidate_changes (
      candidate_id,
      changed_by,
      field_path,
      old_value,
      new_value
    ) values (
      p_candidate_id,
      auth.uid(),
      v_key,
      v_old_effective,
      v_new_effective
    );
    v_changed := v_changed + 1;
  end loop;

  if v_changed = 0 then
    select c.updated_at into v_updated_at from public.hr_candidates c where c.id = p_candidate_id;
    return jsonb_build_object(
      'ok', true,
      'changed_fields', 0,
      'profile_overrides', v_old,
      'updated_at', v_updated_at
    );
  end if;

  update public.hr_candidates
     set profile_overrides = p_profile_overrides
   where id = p_candidate_id
  returning updated_at into v_updated_at;

  return jsonb_build_object(
    'ok', true,
    'changed_fields', v_changed,
    'profile_overrides', p_profile_overrides,
    'updated_at', v_updated_at
  );
end;
$$;

revoke all on function public.update_cv_candidate_profile(uuid, jsonb) from public;
revoke all on function public.update_cv_candidate_profile(uuid, jsonb) from anon;
revoke all on function public.update_cv_candidate_profile(uuid, jsonb) from service_role;
grant execute on function public.update_cv_candidate_profile(uuid, jsonb) to authenticated;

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
  if p_old_document_id is null or p_new_document_id is null or p_new_document_id = p_old_document_id then
    raise exception 'El reemplazo de CV no es válido.' using errcode = '22023';
  end if;

  select d.candidate_id into v_candidate_id
    from public.cv_documents d where d.id = p_old_document_id;
  if not found then raise exception 'El CV vigente no existe.' using errcode = 'P0002'; end if;
  if v_candidate_id is null then raise exception 'El CV no pertenece a un candidato.' using errcode = 'P0001'; end if;

  select * into v_candidate from public.hr_candidates c where c.id = v_candidate_id for update;
  if not found then raise exception 'El candidato no existe.' using errcode = 'P0002'; end if;
  if v_candidate.merged_into_candidate_id is not null then
    raise exception 'La ficha está fusionada y no admite reemplazos.' using errcode = 'P0001';
  end if;

  select * into v_old from public.cv_documents d where d.id = p_old_document_id for update;
  if not found then raise exception 'El CV vigente no existe.' using errcode = 'P0002'; end if;
  if v_old.candidate_id is distinct from v_candidate_id then
    raise exception 'El CV cambió de ficha durante el reemplazo.' using errcode = 'P0001';
  end if;
  if v_candidate.current_document_id is distinct from v_old.id then
    raise exception 'El CV seleccionado ya no es el documento vigente.' using errcode = 'P0001';
  end if;
  if v_old.status not in ('completed', 'error')
     or coalesce(v_old.error_code, '') in ('delete_pending', 'delete_pending_upload') then
    raise exception 'El CV vigente no se puede reemplazar en su estado actual.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.cv_documents d
     where d.candidate_id = v_candidate.id
       and d.replaces_document_id is not null
       and d.status in ('pending', 'processing')
  ) then
    raise exception 'Ya hay un reemplazo en curso para este candidato.' using errcode = 'P0001';
  end if;

  insert into public.cv_documents (
    id, candidate_id, uploaded_by, original_file_name, storage_path,
    mime_type, size_bytes, status, replaces_document_id
  ) values (
    p_new_document_id, v_candidate.id, p_uploaded_by, p_original_file_name,
    p_storage_path, p_mime_type, p_size_bytes, 'pending', v_old.id
  );

  return jsonb_build_object(
    'ok', true,
    'document_id', p_new_document_id,
    'candidate_id', v_candidate.id,
    'replaces_document_id', v_old.id
  );
end;
$$;

revoke all on function public.prepare_cv_replacement(uuid, uuid, uuid, text, text, text, bigint) from public;
revoke all on function public.prepare_cv_replacement(uuid, uuid, uuid, text, text, text, bigint) from anon;
revoke all on function public.prepare_cv_replacement(uuid, uuid, uuid, text, text, text, bigint) from authenticated;
grant execute on function public.prepare_cv_replacement(uuid, uuid, uuid, text, text, text, bigint) to service_role;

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
  v_replaces_from_new uuid;
begin
  if p_document_id is null then
    raise exception 'El documento no es válido.' using errcode = '22023';
  end if;

  select d.candidate_id, d.replaces_document_id
    into v_candidate_id, v_replaces_from_new
    from public.cv_documents d
   where d.id = p_document_id;
  if not found then raise exception 'El documento no existe.' using errcode = 'P0002'; end if;
  if v_candidate_id is null then raise exception 'El documento no pertenece a un candidato.' using errcode = 'P0001'; end if;

  select * into v_candidate from public.hr_candidates c where c.id = v_candidate_id for update;
  if not found then raise exception 'El candidato no existe.' using errcode = 'P0002'; end if;
  if v_candidate.merged_into_candidate_id is not null then
    raise exception 'La ficha está fusionada y no admite promociones.' using errcode = 'P0001';
  end if;

  -- Bloquear ambos documentos en orden determinista.
  perform 1
    from public.cv_documents d
   where d.id in (p_document_id, coalesce(v_replaces_from_new, p_document_id))
   order by d.id
   for update;

  select * into v_new from public.cv_documents d where d.id = p_document_id for update;
  if not found then raise exception 'El documento no existe.' using errcode = 'P0002'; end if;
  if v_new.candidate_id is distinct from v_candidate_id then
    raise exception 'El documento cambió de ficha durante la promoción.' using errcode = 'P0001';
  end if;

  if v_candidate.current_document_id = p_document_id then
    v_old_id := v_new.replaces_document_id;
    if v_old_id is not null and v_old_id <> p_document_id then
      select * into v_old from public.cv_documents d where d.id = v_old_id for update;
      if found then
        if v_old.status <> 'error' or coalesce(v_old.error_code, '') <> 'delete_pending' then
          update public.cv_documents
             set status = 'error', error_code = 'delete_pending', processed_at = null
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

  select * into v_old from public.cv_documents d where d.id = v_new.replaces_document_id for update;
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
     set status = 'error', error_code = 'delete_pending', processed_at = null
   where id = v_old.id;

  return jsonb_build_object(
    'ok', true,
    'old_document_id', v_old.id,
    'storage_path', v_old.storage_path,
    'already_current', false
  );
end;
$$;

revoke all on function public.promote_cv_replacement(uuid) from public;
revoke all on function public.promote_cv_replacement(uuid) from anon;
revoke all on function public.promote_cv_replacement(uuid) from authenticated;
grant execute on function public.promote_cv_replacement(uuid) to service_role;

-- 9. Comentarios de documentación
comment on table public.cv_candidate_merges is
  'Evento append-only de fusión manual de fichas de candidatos. Conserva snapshots, decisiones y trazabilidad.';
comment on column public.hr_candidates.merged_into_candidate_id is
  'Ficha destino de una fusión. No nulo marca la ficha de origen como terminal.';
comment on column public.hr_candidate_changes.merge_id is
  'Evento de fusión que originó este cambio de perfil; NULL en ediciones manuales ordinarias.';
comment on function public.cv_merge_sha256(jsonb) is
  'SHA-256 determinista de un jsonb canónico con pgcrypto; usado por preview y merge.';
comment on function public.preview_cv_candidate_merge(uuid, uuid, uuid) is
  'Vista previa de solo lectura de una fusión manual; exige administrador RH activo.';
comment on function public.merge_cv_candidates(uuid, uuid, uuid, jsonb, jsonb) is
  'Fusión manual transaccional de fichas de candidatos; valida y bloquea en orden determinista.';
comment on function public.delete_cv_documents_safe(uuid[]) is
  'Borrado de documentos con bloqueo de fichas antes que documentos; uso exclusivo service_role.';
comment on function public.cleanup_cv_orphan_candidates(uuid[]) is
  'Limpieza protegida de fichas sin documentos; nunca borra fichas fusionadas o auditadas.';
