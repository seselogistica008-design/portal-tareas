-- ============================================================
-- Corrección de auditoría de perfiles: valores efectivos del perfil.
--
-- Reemplaza public.update_cv_candidate_profile(uuid, jsonb) para que
-- hr_candidate_changes.old_value / new_value representen lo que RH veía antes
-- y ve después de guardar, combinando analysis_profile con profile_overrides.
-- No modifica analysis_profile, analysis_result ni los datos existentes.
--
-- Requiere 20261214120000_add_cv_profile_overrides_rpc.sql.
-- No ejecutar en Supabase sin revisión y autorización expresa.
-- ============================================================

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

  select c.profile_overrides
    into v_old
    from public.hr_candidates c
   where c.id = p_candidate_id
   for update;

  if not found then
    raise exception 'Candidato no encontrado.' using errcode = 'P0002';
  end if;

  v_old := coalesce(v_old, '{}'::jsonb);

  -- Perfil original inmutable para resolver valores efectivos del historial.
  select d.analysis_profile
    into v_profile
    from public.cv_documents d
   where d.candidate_id = p_candidate_id
     and d.analysis_profile is not null
   order by d.processed_at desc nulls last, d.created_at desc
   limit 1;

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

    -- Valor efectivo anterior: ajuste previo o valor original del análisis.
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

    -- Valor efectivo nuevo: ajuste nuevo o valor original del análisis.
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
    )
    values (
      p_candidate_id,
      auth.uid(),
      v_key,
      v_old_effective,
      v_new_effective
    );
    v_changed := v_changed + 1;
  end loop;

  if v_changed = 0 then
    select c.updated_at
      into v_updated_at
      from public.hr_candidates c
     where c.id = p_candidate_id;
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

comment on function public.update_cv_candidate_profile(uuid, jsonb) is
  'Actualiza solo profile_overrides de un candidato y registra en hr_candidate_changes los valores efectivos anteriores y nuevos del perfil. No modifica analysis_profile.';
