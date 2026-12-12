-- ============================================================
-- Corrige el contrato de public.cv_documents.additional
--
-- La migración original 20261212012022_add_resumir_cvs_hr_schema
-- creó `additional` como array. La aplicación valida y persiste un
-- objeto AdditionalInfo, por lo que el CHECK debe exigir `object`.
--
-- Esta migración:
--   1. elimina específicamente cv_documents_additional_check;
--   2. convierte arrays, escalares y NULL a `{}` conservando los objetos;
--   3. fija el default en `{}`::jsonb;
--   4. exige `jsonb_typeof(additional) = 'object'`.
--
-- Si existe otra restricción CHECK que mencione `additional`, o si
-- cv_documents_additional_check afecta a más de una columna, la migración
-- falla antes de borrar nada para que se revise manualmente: no se eliminan
-- restricciones ajenas ni combinadas con otras columnas.
--
-- Se ejecuta como un único bloque DO para que sea atómica incluso si el
-- runner no envuelve el archivo en una transacción. Es idempotente: puede
-- volver a ejecutarse sin duplicar la restricción.
--
-- NO aplicada a Supabase en este cambio.
-- ============================================================

do $$
declare
  v_other_constraint text;
  v_old_definition text;
  v_old_columns smallint[];
  v_additional_attnum smallint;
begin
  if to_regclass('public.cv_documents') is null then
    raise exception 'Falta public.cv_documents; aplica primero la migración original de Resumir CVs';
  end if;

  select attnum
    into v_additional_attnum
    from pg_attribute
   where attrelid = 'public.cv_documents'::regclass
     and attname = 'additional'
     and not attisdropped;

  if v_additional_attnum is null then
    raise exception 'Falta la columna public.cv_documents.additional';
  end if;

  -- No tocar restricciones con otro nombre que también afecten a additional.
  select conname
    into v_other_constraint
    from pg_constraint
   where conrelid = 'public.cv_documents'::regclass
     and contype = 'c'
     and conname <> 'cv_documents_additional_check'
     and pg_get_constraintdef(oid) ilike '%additional%'
   limit 1;

  if v_other_constraint is not null then
    raise exception 'Restricción CHECK inesperada sobre additional: %. Revísala manualmente antes de aplicar la migración', v_other_constraint;
  end if;

  -- Solo se elimina la restricción histórica con el nombre esperado.
  select conkey, pg_get_constraintdef(oid)
    into v_old_columns, v_old_definition
    from pg_constraint
   where conrelid = 'public.cv_documents'::regclass
     and conname = 'cv_documents_additional_check';

  if v_old_definition is not null then
    if v_old_columns is distinct from array[v_additional_attnum] then
      raise exception 'cv_documents_additional_check afecta a otras columnas: %', v_old_columns;
    end if;
    if (
      v_old_definition not ilike '%jsonb_typeof(additional)%'
      or not (
        v_old_definition ilike '%array%'
        or v_old_definition ilike '%object%'
      )
    ) then
      raise exception 'cv_documents_additional_check no es la restricción histórica esperada: %', v_old_definition;
    end if;
  end if;

  execute 'alter table public.cv_documents drop constraint if exists cv_documents_additional_check';

  -- Conserva los objetos válidos; normaliza arrays, escalares y NULL.
  -- El trigger updated_at puede refrescar las filas corregidas: ejecutar la
  -- migración sin procesamientos activos.
  update public.cv_documents
     set additional = '{}'::jsonb
   where additional is null
      or jsonb_typeof(additional) <> 'object';

  execute 'alter table public.cv_documents alter column additional set default ''{}''::jsonb';
  execute 'alter table public.cv_documents alter column additional set not null';
  execute 'alter table public.cv_documents add constraint cv_documents_additional_check check (jsonb_typeof(additional) = ''object'')';
end $$;
