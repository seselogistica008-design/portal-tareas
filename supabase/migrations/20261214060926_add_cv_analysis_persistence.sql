-- ============================================================
-- Fase 6: persistencia y trazabilidad del análisis de CV.
--
-- Aditiva y nullable: las filas anteriores conservan NULL y no se reescriben.
-- No hay backfill, no se eliminan columnas y no cambia el estado operativo.
--
-- analysis_status: ok | partial | NULL (desconocido/no disponible).
-- analysis_result: objeto JSON versionado (cv-analysis-v1) o NULL.
--
-- La migración se aplicó externamente en `pruebas` y en producción; este archivo
-- se conserva como referencia versionada y no debe reejecutarse a ciegas.
-- Orden obligatorio: aplicar esta migración antes de desplegar cv-process;
-- el claim limpia analysis_status/analysis_result y falla si no existen.
-- ============================================================

alter table public.cv_documents
  add column if not exists analysis_status text,
  add column if not exists analysis_result jsonb;

alter table public.cv_documents
  drop constraint if exists cv_documents_analysis_status_check;
alter table public.cv_documents
  add constraint cv_documents_analysis_status_check
  check (analysis_status is null or analysis_status in ('ok', 'partial'));

alter table public.cv_documents
  drop constraint if exists cv_documents_analysis_result_check;
alter table public.cv_documents
  add constraint cv_documents_analysis_result_check
  check (analysis_result is null or jsonb_typeof(analysis_result) = 'object');

comment on column public.cv_documents.analysis_status is
  'Estado del analisis persistido: ok, partial o NULL (antiguo/no disponible).';
comment on column public.cv_documents.analysis_result is
  'Contrato versionado cv-analysis-v1 con unidades, hechos, contradicciones, advertencias y resumen seguro. No contiene el documento completo.';
