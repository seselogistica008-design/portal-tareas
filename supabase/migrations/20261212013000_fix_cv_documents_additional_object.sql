-- ============================================================
-- Corrige el contrato de public.cv_documents.additional
--
-- La migración original 20261212012022_add_resumir_cvs_hr_schema
-- creó `additional` como array. La aplicación valida y persiste un
-- objeto AdditionalInfo, por lo que el CHECK debe exigir `object`.
--
-- Esta migración:
--   1. elimina las restricciones CHECK que mencionan `additional`;
--   2. convierte arrays, escalares y NULL a `{}` conservando los objetos;
--   3. fija el default en `{}`::jsonb;
--   4. exige `jsonb_typeof(additional) = 'object'`.
--
-- Se ejecuta como un único bloque DO para que sea atómica incluso si el
-- runner no envuelve el archivo en una transacción. Es idempotente: puede
-- volver a ejecutarse sin duplicar la restricción.
--
-- NO aplicada a Supabase en este cambio.
-- ============================================================

do $$
declare
  v_constraint text;
begin
  if to_regclass('public.cv_documents') is null then
    raise exception 'Falta public.cv_documents; aplica primero la migración original de Resumir CVs';
  end if;

  -- Elimina la restricción antigua (y cualquier CHECK que mencione la columna).
  for v_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.cv_documents'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%additional%'
  loop
    execute format(
      'alter table public.cv_documents drop constraint %I',
      v_constraint
    );
  end loop;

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
