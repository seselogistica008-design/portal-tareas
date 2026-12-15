-- Fase 0.1: identificador único del intento de procesamiento.
--
-- Aditivo y nullable: las filas anteriores conservan NULL y pueden seguir
-- leyéndose/borrándose. No requiere backfill ni reescritura de la tabla.
-- No ejecutar sin autorización expresa y ventana de mantenimiento.

alter table public.cv_documents
  add column if not exists attempt_id uuid;
