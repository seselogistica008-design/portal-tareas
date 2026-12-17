> **Borrador de integración v110:** la implementación de esta rama aún no está desplegada. El análisis inicial narrativo sustituye al procesamiento normal anterior; el resumen es de solo lectura, sin preguntas posteriores. `cv-chat` conserva únicamente acceso a historial guardado, sin nuevas solicitudes a IA. Las secciones históricas siguientes describen etapas anteriores. Ver `docs/integration-release-plan.md` antes de cualquier operación.

> **ACTUALIZACIÓN OPERATIVA — 2026-12-16, posterior al PR #59**
>
> Esta actualización prevalece sobre el estado del 2026-12-15 descrito abajo.
> Se integró el PR #59 en `main` mediante squash, commit
> `72f9f3215eac69e129f132da2d56ffe7ad300e24`.
>
> **Cambios remotos confirmados en el proyecto Supabase `tareas-sese`
> (`njuezoxdsiwweqcaurzy`):**
>
> - Se aplicó la migración
>   `20261216131000_add_cv_chat_conversations`.
> - Se crearon `cv_conversations` y `cv_chat_turns`. Ambas tablas tienen RLS
>   habilitado y una política SELECT para RH. `authenticated` puede consultar,
>   pero no tiene INSERT/UPDATE/DELETE; `anon` no tiene SELECT y
>   `service_role` conserva los permisos de escritura requeridos por las Edge
>   Functions.
> - Edge Function `cv-chat`: versión 2 ACTIVE, `verify_jwt=true`, imports
>   fijados al commit `72f9f321`.
> - Edge Function `cv-delete`: versión 27 ACTIVE, `verify_jwt=true`, imports
>   fijados al commit `72f9f321`. La eliminación explícita del CV también
>   elimina su conversación; el flujo de reemplazo conserva el historial
>   desligándolo del documento anterior.
> - `cv-process` permanece en v33; `cv-create` en v25 y `cv-download` en v25.
>   No se modificaron `notify-teams` ni sus secretos.
> - Verificación de datos: `cv_conversations=0` y `cv_chat_turns=0`. No se
>   cargaron ni procesaron CV reales durante esta implementación.
>
> **Límites pendientes antes de considerar el asistente operativo:**
>
> - No se inspeccionaron ni modificaron secretos o flags. Los valores remotos
>   de `CV_AI_ENABLED`, `CV_PROCESSING_PAUSED`, `OPENAI_API_KEY`,
>   `OPENAI_MODEL` y `PORTAL_URL` no se verificaron en esta actualización.
>   El endpoint falla cerrado: requiere `CV_AI_ENABLED=true` y
>   `CV_PROCESSING_PAUSED=false`; no se habilitó el envío de CV a OpenAI.
> - La activación de IA requiere aprobación empresarial/privacidad y confirmar
>   la configuración de proveedor/modelo. El usuario autorizó el código,
>   integración y despliegue, pero eso no sustituye la aprobación corporativa
>   para transferir datos personales de candidatos a un proveedor externo.
> - No se ejecutaron pruebas automatizadas, pruebas SQL locales ni una prueba
>   de navegador autenticada de extremo a extremo, de acuerdo con
>   `AGENTS.md`. Las consultas de verificación fueron de solo lectura.
> - La consulta de ejecuciones de GitHub Actions para el commit de merge no
>   devolvió runs. Por ello, el despliegue del frontend en GitHub Pages no se
>   considera verificado en esta actualización.
>
> Las secciones históricas siguientes se conservan como registro de las etapas
> anteriores. Cuando contradigan este bloque, prevalece esta actualización.
>
> ---
>
> **ACTUALIZACIÓN OPERATIVA — 2026-12-15, posterior al PR #47**
>
> Esta actualización **prevalece sobre los estados previos de preparación** descritos más abajo. Se integró el PR #47 en `main` (commit `8448519c70a40aabccaf3b8a8c775786db91e14e`), y después se aplicaron las migraciones CV pendientes al proyecto Supabase `tareas-sese` (`njuezoxdsiwweqcaurzy`). El proyecto QA eliminado no se recreó.
>
> **Estado remoto confirmado:**
>
> - Migraciones equivalentes para `additional`, `attempt_id` y persistencia del análisis ya constaban en el historial remoto bajo las versiones `20261212054220`, `20261212213256` y `20261214060926`; sus columnas y CHECK se verificaron.
> - Se aplicaron las fases de candidatos, edición auditada, reemplazo, reserva SHA-256 y fusión. Supabase registró respectivamente `20261215045552`, `20261215045600`, `20261215045603`, `20261215045608`, `20261215045611` y `20261215045613`.
> - Se aplicó `20261215045749_revoke_cv_trigger_helper_exec` para retirar EXECUTE a cinco funciones auxiliares de trigger. La migración correspondiente quedó integrada mediante el PR #48 (commit `5efc1fb309179e31967660a9cb6637286eeb4cae`).
> - Las cuatro Edge Functions CV están activas y desplegadas desde el commit `8448519`: `cv-create` v18, `cv-process` v22, `cv-delete` v18 y `cv-download` v18. Todas conservan `verify_jwt=true`. `notify-teams` no se modificó.
> - GitHub Pages completó correctamente el despliegue del commit `8448519` (run 93).
> - El bucket `hr-cvs` existe, es privado y acepta PDF/DOCX con límite de 10 MiB.
> - Tras las migraciones: `hr_candidates=0`, `cv_documents=0`, `cv_hash_reservations=0`, `cv_candidate_merges=0` y `hr_candidate_changes=0`. No se cargaron ni procesaron CV reales.
> - Se revocó EXECUTE de `PUBLIC`, `anon`, `authenticated` y `service_role` en los cinco helpers trigger. La comprobación de privilegios confirmó que ninguno de esos roles puede invocarlos directamente.
>
> **Límites pendientes antes de considerar el módulo operativo:**
>
> - No se inspeccionaron ni modificaron secretos del proyecto. Por ello, el valor remoto de `PORTAL_URL`, `CV_AI_ENABLED` y `CV_PROCESSING_PAUSED` no está verificado. El código falla cerrado: si `PORTAL_URL` falta, CORS no permite el portal; si `CV_AI_ENABLED` no es explícitamente `true`, no se crea proveedor de IA; si `CV_PROCESSING_PAUSED` no es explícitamente `false`, el procesamiento permanece pausado.
> - La IA no se habilitó, no se configuró proveedor ni se procesaron CV reales. Activarla requiere aprobación empresarial/privacidad, configuración de clave y modelo, y autorización explícita.
> - No se ejecutó una prueba de navegador autenticada de extremo a extremo. El despliegue de las funciones confirma que Supabase aceptó sus bundles, no que el flujo de usuario ya haya sido validado.
> - El Security Advisor ya no reporta los cinco helpers trigger como ejecutables por anon/authenticated. Permanecen advertencias genéricas sobre RPC `SECURITY DEFINER` que sí están diseñadas para usuarios autenticados y realizan comprobaciones internas de sesión/rol; `cv_hash_reservations` tiene RLS sin políticas y sin privilegios directos, intencionalmente.
>
> Las secciones siguientes conservan el análisis y procedimiento previo al despliegue como referencia histórica; cuando contradigan esta actualización, prevalece este bloque.
>
> ---
# Resumir CVs · registro previo al despliegue (histórico post-PR #46)

Documento operativo del módulo CV Analyzer tras integrar la fusión manual de
candidatos en `main`. No autoriza por sí mismo cambios en Supabase, despliegues
ni procesamiento de CV reales.

## 1. Estado y decisión (fotografía anterior al despliegue del 2026-12-15)

- Base de código: `main` en `73def869475554b45b2da17df1bd5dc556974ba5`,
  integración del PR #46 (`feat(cv): implementa fusión manual y segura de
  candidatos`).
- El proyecto Supabase de QA `qaipllwgoocfesloivgj` fue eliminado
  intencionalmente por el propietario. **No existe un entorno Supabase de
  pruebas activo**, no debe recrearse ese proyecto ni aprovisionarse otro como
  requisito de esta etapa y no se ejecutaron conexiones hacia el proyecto
  eliminado.
- La migración de fusión
  `supabase/migrations/20261215045613_add_cv_candidate_merge.sql` está
  versionada, implementada y probada en PostgreSQL local. **No hay aplicación
  remota confirmada** de esta ni de las demás migraciones pendientes; no debe
  asumirse que el esquema remoto coincida con `supabase/schema.sql`.
- El módulo CV Analyzer tiene la implementación de código integrada en `main`,
  pero **no está en uso operativo en producción**. Implementación de código y
  habilitación operativa son estados distintos.
- Producción no es un entorno de pruebas y no debe utilizarse para validar
  migraciones, RLS, Storage ni Edge Functions.
- Configuración segura recomendada: `CV_AI_ENABLED=false` y
  `CV_PROCESSING_PAUSED=true`. El estado remoto actual no se ha verificado desde
  esta rama; no se afirma que la IA esté deshabilitada ni pausada.
- El estado de despliegue y verificación actual de las Edge Functions y del
  frontend no está confirmado; no afirmar despliegues recientes ni validaciones
  remotas.
- Deno, Supabase CLI, PostgreSQL/`psql` y navegador automatizado no están
  disponibles en el equipo de esta actualización documental.
- Decisión: **documentación operativa actualizada para revisión; no listo para
  uso con CV reales ni para aplicar cambios en Supabase sin autorización y
  verificación previas**. Las observaciones restantes están en la sección 11.

### Implementación integrada en `main`

La implementación de código del CV Analyzer incluye:

- Extracción estructurada de CV (PDF/DOCX).
- Validación de hechos y evidencias.
- Resumen ejecutivo generado en la misma respuesta estructurada que los hechos,
  con validación de referencias/evidencia y sección de información faltante
  generada por el servidor; perfil normalizado `cv-profile-v2`.
- Perfiles de candidatos y correcciones manuales auditadas.
- Reemplazo seguro de documentos con documento vigente por candidato.
- Reserva atómica de duplicados por SHA-256 y recuperación de procesos
  obsoletos.
- Fusión manual de candidatos con vista previa, decisiones explícitas,
  snapshots SHA-256, bloqueos y eventos append-only.
- Historial combinado y trazabilidad por ficha/evento de fusión.

Esta lista describe código integrado en el repositorio; no implica que las
migraciones estén aplicadas en un Supabase remoto, que las Edge Functions estén
desplegadas ni que el módulo esté habilitado operativamente.

## 2. Funciones y responsabilidades

| Función | Autenticación | Escritura | Dependencias externas |
|---|---|---|---|
| `cv-create` | JWT + `is_cv_hr_admin()` | ficha de candidato + filas `pending` + URLs de subida; con `replaceDocumentId`, fila de reemplazo en el mismo candidato sin mover el vigente | Storage, `service_role`, RPC `prepare_cv_replacement()` |
| `cv-process` | JWT + `is_cv_hr_admin()`, después pausa/IA | `cv_documents`; adquiere reserva atómica por hash, activa reemplazo validado, autoriza la IA y limpia el anterior | Storage, proveedor estructurado, `service_role`, RPC `acquire_cv_hash_reservation()`, RPC `authorize_cv_ai_processing()`, RPC `promote_cv_replacement()` |
| `cv-delete` | JWT + `is_cv_hr_admin()` | tumba y purga; también completa limpieza de un documento anterior reemplazado | Storage, `service_role` |
| `cv-download` | JWT + `is_cv_hr_viewer()` | ninguna | Storage, `service_role` |
| `notify-teams` | fuera del módulo CV | notificaciones | `TEAMS_WEBHOOK_URL` |

`cv-process` ejecuta `extractCvDocument → extractCvFacts → runCvAnalysis →
`generateProfessionalSummary → buildLegacyView → buildPersistedAnalysis →
`buildCvProfile → saveCompleted` con `createStructuredProvider`. La extracción de hechos y el borrador de resumen ejecutivo se reciben en una
sola llamada estructurada. Cada afirmación cita `source_id`, que el servidor
remapea y valida contra los hechos/evidencias aceptados. El resumen final se
guarda en `summary` y `analysis_profile.summary`; el objeto detallado de
validación existe solo en memoria y no se escribe en `analysis_result` para los
documentos nuevos. Las filas históricas no se modifican. Ante una respuesta
inválida se conserva el respaldo determinista.
La autorización se resuelve antes de comprobar `CV_PROCESSING_PAUSED`; el reclamo
es atómico y el guardado exige `attempt_id`.

## 3. Auditoría Deno

### Imports revisados

- Solo tres dependencias externas, fijadas por versión:
  - `npm:unpdf@3.0.0` en `extract.ts`.
  - `npm:fflate@0.8.4` en `extract.ts`.
  - `npm:@supabase/supabase-js@2.120.0` en `data.ts`.
- El resto son imports relativos `.ts`, compatibles con Deno.
- `Deno.serve` se usa en las cuatro funciones CV.
- No se encontraron imports `jsr:` ni URLs remotas adicionales.

### Comandos que deben ejecutarse con Deno instalado

No se ejecutaron porque Deno no está instalado. No se debe afirmar que pasaron.

```bash
deno check \
  supabase/functions/cv-create/index.ts \
  supabase/functions/cv-process/index.ts \
  supabase/functions/cv-delete/index.ts \
  supabase/functions/cv-download/index.ts

deno lint supabase/functions/cv-create supabase/functions/cv-process \
  supabase/functions/cv-delete supabase/functions/cv-download \
  supabase/functions/_shared

deno fmt --check supabase/functions/cv-create supabase/functions/cv-process \
  supabase/functions/cv-delete supabase/functions/cv-download \
  supabase/functions/_shared
```

Pendiente de validación real: tipos de Deno, resolución de `npm:`, y que el
runtime de Supabase soporte la versión fijada de cada paquete.

## 4. Auditoría SQL y migración

### Qué cambia

`supabase/migrations/20261214060926_add_cv_analysis_persistence.sql`:

- añade `analysis_status text` nullable;
- añade `analysis_result jsonb` nullable;
- exige `analysis_status in ('ok','partial')` o `NULL`;
- exige `analysis_result` objeto JSONB o `NULL`;
- añade comentarios de columna.

No toca filas, `status`, RLS, grants, Storage ni funciones. Las filas antiguas
conservan `NULL`.

### Correspondencia

- `supabase/schema.sql` refleja ambas columnas y sus CHECK.
- `tests/sql/76_cv_analysis_persistence.sql` prueba la migración en una base
  desechable `portal_cv_analysis_test*`.
- `analysis/persistence.ts` usa el contrato `cv-analysis-v1` con `units`, `facts`,
  `contradictions`, `warnings` y `summary`.
- `assets/cloud.js` y `assets/cv-core.js` consumen los mismos campos.

Política de repositorio: las migraciones del módulo CV se versionan en
`supabase/migrations/`; las pruebas SQL correspondientes, en `tests/sql/`. No se
aplican automáticamente, no se usa `schema.sql` como sustituto sobre una base
existente y el orden de la sección siguiente es obligatorio.

### Matriz de migraciones CV

Estados separados: **Git** indica que el archivo está versionado en
`supabase/migrations/`; **local** indica si existe prueba local o se documenta
ejecución en PostgreSQL local; **remoto** indica si hay aplicación confirmada en
un Supabase remoto. El proyecto QA fue eliminado y no se consultó ningún remoto:
ninguna migración tiene estado remoto verificado actualmente.

| Migración | Funcionalidad que incorpora | Estado en Git | Estado local conocido | Estado remoto conocido | Dependencias antes de desplegar |
|---|---|---|---|---|---|
| `20261212054220_fix_cv_documents_additional_object.sql` | Normaliza `cv_documents.additional` a objeto JSONB; CHECK, default `{}` y `NOT NULL`; protege contra restricciones ajenas. | Versionada | Prueba local disponible: `tests/sql/75_cv_additional_migration.sql`; no se reejecutó en esta actualización. | **No verificado.** Documentación histórica la asociaba a una versión remota del QA eliminado; no usar como estado actual. | Esquema base existente con `cv_documents.additional`; ejecutar antes del resto. |
| `20261212213256_add_cv_attempt_id.sql` | Añade `cv_documents.attempt_id uuid` nullable para propiedad del intento. | Versionada | Migración aditiva simple; forma parte de bases locales usadas por pruebas SQL. | **No verificado.** Documentación histórica la daba por aplicada en QA eliminado; no confirmado. | Esquema base de `cv_documents`. |
| `20261214060926_add_cv_analysis_persistence.sql` | Añade `cv_documents.analysis_status` y `analysis_result` con CHECK de estados y objeto JSONB, más comentarios. | Versionada | Prueba local disponible: `tests/sql/76_cv_analysis_persistence.sql`; no se reejecutó en esta actualización. | **No verificado.** La documentación histórica la citaba como aplicada en QA eliminado y producción; no comprobado aquí ni asumir aplicada. | Después de `20261212213256`; antes de desplegar `cv-process`. |
| `20261215045552_add_cv_candidates_profiles.sql` | Crea `hr_candidates`, `hr_candidate_changes`, añade `candidate_id`, `file_sha256`, `analysis_profile` en `cv_documents`; funciones RH; RLS y backfill de fichas históricas. | Versionada | Prueba local disponible: `tests/sql/77_cv_candidates_profile.sql`; no se reejecutó en esta actualización. | **No verificado.** No hay aplicación remota confirmada; la documentación histórica es contradictoria. | Después de `20261214060926` y del esquema base con `profiles`. |
| `20261215045600_add_cv_profile_overrides_rpc.sql` | RPC auditada `update_cv_candidate_profile`; retira `UPDATE(profile_overrides)` directo y la policy de UPDATE de `hr_candidates`. | Versionada | Dependencia de `tests/sql/77`; no se reejecutó en esta actualización. | **No verificado.** Documentación previa la marcaba pendiente de remoto. | Después de `20261215045552`. |
| `20261215045603_fix_cv_profile_audit_effective_values.sql` | Reemplaza la RPC de perfil para registrar valores efectivos anteriores/nuevos en auditoría. | Versionada | Dependencia de `tests/sql/77`; no se reejecutó en esta actualización. | **No verificado.** Documentación previa la marcaba pendiente de remoto. | Después de `20261215045600`. |
| `20261215045608_add_cv_replacement.sql` | Documento vigente y reemplazo seguro: `current_document_id`, `replaces_document_id`, índice único parcial, trigger y RPC de preparación/promoción. | Versionada | Prueba local disponible: `tests/sql/78_cv_replacement.sql`; no se reejecutó en esta actualización. | **No verificado.** Documentación previa la marcaba pendiente de remoto. | Después de `20261215045603`. |
| `20261215045611_add_cv_hash_reservations.sql` | Reserva atómica SHA-256, autorización previa a IA y trigger de sincronización; tabla `cv_hash_reservations` sin privilegios directos. | Versionada | Prueba local disponible: `tests/sql/79_cv_hash_reservation.sql` (requiere `dblink`); no se reejecutó en esta actualización. | **No verificado.** Documentación previa la marcaba pendiente de remoto. | Después de `20261215045608`; antes de desplegar `cv-process`. |
| `20261215045613_add_cv_candidate_merge.sql` | Fusión manual de candidatos: columnas de estado terminal, `cv_candidate_merges`, `merge_id` en auditoría, triggers/FKs, bloqueos, snapshots SHA-256, RPC de vista previa/ejecución, borrado seguro y limpieza de huérfanas. | Versionada | **Probada en PostgreSQL local** según documentación del Bloque 4 (`tests/sql/80_cv_candidate_merge.sql` aprobada en `portal_test`); no reejecutada aquí. | **No hay aplicación remota confirmada.** No asumir aplicada en ningún Supabase. | Después de `20261215045611`; requiere `pgcrypto` y ejecutar el preflight de solo lectura de esta sección antes de aplicarla. |

`supabase/schema.sql` refleja el estado final deseado como referencia canónica,
pero no es un historial de migraciones ni sustituye la aplicación ordenada de
los archivos anteriores.

### Riesgos

1. **Orden de despliegue:** `cv-process` escribe/limpia las columnas nuevas en el
   `claim`. Si se despliega antes de la migración, el procesamiento falla.
2. **Invariante no impuesta en base:** `status='completed'` no exige
   `analysis_status NOT NULL`; la aplicación lo exige, pero SQL manual o
   restauraciones pueden dejar filas sin traza.
3. **Lock de validación:** los `ADD CHECK` validan la tabla bajo lock. Con el
   tamaño actual es aceptable; en una tabla grande habría que usar `NOT VALID` +
   `VALIDATE`.
4. **Rollback:** no borrar columnas sin analizar antes el impacto y sin respaldo.
   La migración es aditiva, pero revertirla perdería la traza persistida.

### Orden de migraciones

1. Esquema base de `cv_documents` y `is_cv_hr()` ya existente en el proyecto.
2. `20261212054220_fix_cv_documents_additional_object.sql`.
3. `20261212213256_add_cv_attempt_id.sql`.
4. `20261214060926_add_cv_analysis_persistence.sql`.
5. `20261215045552_add_cv_candidates_profiles.sql` (fase 4A: candidatos,
   `cv-profile-v2`, hash y auditoría). Debe aplicarse antes de desplegar las
   Edge Functions de la fase 4A.
6. `20261215045600_add_cv_profile_overrides_rpc.sql` (edición de perfiles por
   RH y auditoría mediante RPC). Añade `update_cv_candidate_profile(uuid, jsonb)`,
   revoca el UPDATE directo de `profile_overrides` y retira la policy de UPDATE
   directo. Sin aplicación remota confirmada.
7. `20261215045603_fix_cv_profile_audit_effective_values.sql` (reemplaza la RPC
   para registrar los valores efectivos anteriores y nuevos en el historial de
   auditoría). Sin aplicación remota confirmada.
8. `20261215045608_add_cv_replacement.sql` (Bloque 2: documento vigente por
   candidato, índice único de reemplazo activo, trigger de protección y RPC
   `prepare_cv_replacement()`/`promote_cv_replacement()`). Debe aplicarse antes
   de desplegar las funciones y el frontend actualizados. Sin aplicación remota
   confirmada.
9. `20261215045611_add_cv_hash_reservations.sql` (Bloque 3: reserva atómica
   por SHA-256, RPC `acquire_cv_hash_reservation()`,
   `authorize_cv_ai_processing()` y trigger
   `sync_cv_document_hash_reservation()`). Debe aplicarse antes de desplegar
   `cv-process` actualizado; sin las RPC el procesamiento falla cerrado. Sin
   aplicación remota confirmada.
10. `20261215045613_add_cv_candidate_merge.sql` (Bloque 4: fusión manual de
    fichas duplicadas). Añade `hr_candidates.merged_into_candidate_id/merged_at`,
    `cv_candidate_merges`, `hr_candidate_changes.merge_id`, triggers/FKs de
    protección, `cv_merge_sha256()`, las RPC `preview_cv_candidate_merge()` y
    `merge_cv_candidates()`, `delete_cv_documents_safe()` y
    `cleanup_cv_orphan_candidates()`, y adapta las RPC existentes. Debe aplicarse
    solo después de ejecutar y revisar el preflight de solo lectura siguiente, y
    antes de desplegar el frontend con el modal de fusión. Sin aplicación remota
    confirmada.

Este orden es obligatorio en cualquier entorno que se autorice. No usar
`supabase db push`, `supabase migration repair` ni ejecución manual de SQL como
sustituto de un procedimiento autorizado y respaldado; no asumir que las
migraciones ya están aplicadas porque figuren en el repositorio.

### Preflight de solo lectura para fusión de fichas (Bloque 4)

Ejecutar **solo** con autorización explícita y únicamente sentencias `SELECT`
sobre una copia/sesión de lectura de un entorno autorizado; no modifica datos ni
debe ejecutarse en producción ni en este entorno sin acceso autorizado. Si
cualquier consulta devuelve filas que impidan la migración, detenerse y revisar
antes de aplicarla. No hay un proyecto QA activo al que ejecutar este preflight.

```sql
-- 1) Documentos vigentes duplicados entre fichas.
select current_document_id, count(*) as fichas
  from public.hr_candidates
 where current_document_id is not null
 group by current_document_id
having count(*) > 1;

-- 2) Punteros current_document_id que no pertenecen a su ficha.
select c.id as candidate_id, c.current_document_id
  from public.hr_candidates c
  left join public.cv_documents d
    on d.id = c.current_document_id
   and d.candidate_id = c.id
 where c.current_document_id is not null
   and d.id is null;

-- 3) Fichas con documentos pero sin vigente (informativo; no bloquea por sí solo).
select c.id as candidate_id
  from public.hr_candidates c
 where c.current_document_id is null
   and exists (
     select 1 from public.cv_documents d where d.candidate_id = c.id
   );

-- 4) Referencias de reemplazo fuera de la ficha.
select d.id, d.candidate_id, d.replaces_document_id
  from public.cv_documents d
  join public.cv_documents r on r.id = d.replaces_document_id
 where d.candidate_id is distinct from r.candidate_id;

-- 5) Ciclos en la cadena de reemplazos.
with recursive walk(id, current_id, path, cycle) as (
  select d.id, d.replaces_document_id, array[d.id], false
    from public.cv_documents d
   where d.replaces_document_id is not null
  union all
  select w.id, r.replaces_document_id, w.path || r.id, r.id = any(w.path)
    from walk w
    join public.cv_documents r on r.id = w.current_id
   where not w.cycle and w.current_id is not null
)
select distinct id from walk where cycle;

-- 6) Reservas SHA-256 en processing con lease vencido (informativo; la fusión
--    las bloquea por estado aunque expires_at haya pasado).
select file_sha256, document_id, expires_at
  from public.cv_hash_reservations
 where state = 'processing' and expires_at < now();

-- 7) Comprobar si la migración ya está parcialmente aplicada.
select column_name
  from information_schema.columns
 where table_schema = 'public'
   and table_name = 'hr_candidates'
   and column_name in ('merged_into_candidate_id', 'merged_at');
select to_regclass('public.cv_candidate_merges') as merge_table;
```

La migración es aditiva, con preflight interno propio que aborta si hay
`current_document_id` duplicados o punteros que no pertenecen a su ficha, y no
elimina documentos ni archivos de Storage. Tras aplicarla, verificar en el
entorno autorizado: columnas/tabla/índice único parcial, triggers diferidos y de
protección, RLS/policy de `cv_candidate_merges`, `EXECUTE` de
`preview_cv_candidate_merge`/`merge_cv_candidates` solo para `authenticated`,
`delete_cv_documents_safe`/`cleanup_cv_orphan_candidates` solo para
`service_role`, y ausencia de escritura directa para `authenticated`. No se
ejecutó este preflight ni la migración contra Supabase en esta fase.

No ejecutar `schema.sql` sobre una base existente como sustituto de migraciones.

### Dependencias de esquema del código desplegado

Auditoría estática, sin ejecutar SQL. El código de las Edge Functions y del
frontend usa estas columnas de `public.cv_documents` y de `public.hr_candidates`:

| Columna | Contrato esperado | Uso en el código | Si falta o no coincide |
|---|---|---|---|
| `attempt_id` | `uuid` nullable | `findVisibleDocument` la selecciona; `claimDocument` la escribe; `authorizeAi`, `saveCompleted`, `markError` y `markDeleting` filtran por ella. `cv-download` la recibe por el selector compartido aunque no la use directamente | PostgREST falla por columna inexistente: `cv-delete`, `cv-download` y `cv-process` devuelven 500. `cv-create` y el listado del frontend no la usan |
| `analysis_status` | `text` nullable; `NULL`, `ok` o `partial` | `claimDocument` la limpia; `buildCompletedUpdatePayload` la escribe; `assets/cloud.js` la selecciona | El listado de CV falla al seleccionar una columna inexistente; el claim y el guardado del análisis fallan |
| `analysis_result` | `jsonb` nullable; objeto JSONB o `NULL` | Igual que `analysis_status` | Igual que `analysis_status` |
| `candidate_id` | `uuid` nullable, FK a `hr_candidates` | `cv-create` la escribe al crear la ficha; el listado del frontend la selecciona | El listado falla si la columna no existe; la creación de documentos falla al insertar |
| `file_sha256` | `text` nullable, 64 hex minúsculas | `cv-process` la calcula sobre los bytes y la guarda al completar o marcar error; no se envía desde el navegador | El guardado y la detección de duplicados fallan |
| `analysis_profile` | `jsonb` nullable, objeto con `schema_version = 'cv-profile-v2'` | `cv-process` la guarda junto al resumen ejecutivo y metadatos; `assets/cloud.js` la selecciona y la ficha la usa si existe | El guardado falla si el CHECK no existe o no coincide; el frontend cae a la vista legacy si es nula |
| `additional` | `jsonb NOT NULL DEFAULT '{}'` con `jsonb_typeof = 'object'` | `cv-create` no la envía y usa el default; `saveCompleted` escribe un objeto; el frontend normaliza a `{}` si no es objeto | Si conserva el CHECK de array, la subida puede funcionar pero el guardado final falla; si el default o el tipo no admiten objeto, puede fallar la subida. Las filas antiguas con array se muestran como `{}` |
| `replaces_document_id` | `uuid` nullable, FK a `cv_documents` con `ON DELETE SET NULL` | `cv-create` crea reemplazos con este campo; `cv-process`/`data.ts` lo lee para activar; `cloud.js` lo selecciona | El listado del frontend y `findVisibleDocument` fallan si falta la columna; no se puede distinguir un reemplazo |
| `hr_candidates.current_document_id` | `uuid` nullable, FK a `cv_documents` con `ON DELETE SET NULL` | `insertDocuments` lo fija en cargas iniciales; `prepare_cv_replacement()` lo conserva; `promote_cv_replacement()` lo mueve; `cloud.js` lo selecciona | El listado de candidatos falla si falta; no se puede determinar el documento vigente |
| `cv_hash_reservations` | tabla independiente con PK `file_sha256`, `document_id`, `attempt_id`, `state`, `expires_at`; RLS y sin privilegios directos | `acquire_cv_hash_reservation()` la adquiere; `authorize_cv_ai_processing()` valida en una transacción que la reserva pertenece al documento e intento justo antes de la IA; el trigger de `cv_documents` la finaliza/libera; `cv-process` la usa antes de extraer/IA | Si falta la tabla o alguna RPC, `cv-process` falla cerrado y no procesa documentos nuevos; no se debe desplegar el backend sin esta migración |
| `hr_candidates.merged_into_candidate_id/merged_at` | columnas nullables con FK `ON DELETE RESTRICT`, CHECK de estado y triggers de fusión | `cloud.js` las selecciona/mapea; `preview_cv_candidate_merge()`/`merge_cv_candidates()` leen y escriben; triggers impiden reutilizar o borrar fichas terminales; `update_cv_candidate_profile`/reemplazos rechazan fichas fusionadas | El listado de candidatos falla si faltan; sin triggers/constraint triggers la fusión no es atómica ni trazable, por lo que el frontend de fusión no debe desplegarse sin la migración |
| `cv_candidate_merges` y `hr_candidate_changes.merge_id` | tabla append-only de eventos y FK opcional en la auditoría; RLS de solo lectura para RH | `merge_cv_candidates()` inserta el evento y las filas de auditoría con `merge_id`; `cloud.js` consulta eventos/cambios y el frontend reconstruye la cadena e historial | Si faltan, el modal de fusión y el historial combinado fallan; la fusión debe fallar cerrada sin insertar estado parcial |

Columnas base como `id`, `storage_path`, `status`, `attempts`, `error_code`,
`created_at` y `updated_at` forman parte del esquema inicial y se asumen
existentes; el código no puede funcionar sin ellas. También se asumen
`uploaded_by`, `original_file_name`, `mime_type`, `size_bytes`,
`candidate_name`, `summary`, `experience`, `education`, `skills`, `model`,
`prompt_version`, `tokens_in`, `tokens_out` y `processed_at`, definidas en
`supabase/schema.sql`.

Índices:

- `cv_documents_created_idx` y `cv_documents_status_idx` cubren el orden y los
  filtros del listado.
- Las migraciones CV añaden índices propios: `cv_documents_candidate_idx`,
  `cv_documents_file_sha256_idx`, `cv_documents_active_replacement_idx`,
  `cv_hash_reservations_document_idx`, `hr_candidates_current_document_unique_idx`,
  `hr_candidates_merged_into_idx`, `cv_candidate_merges_target_idx`,
  `cv_candidate_merges_merged_at_idx`, `hr_candidate_changes_merge_idx` y los
  índices de `hr_candidates`/`hr_candidate_changes` de la fase 4A.
- `attempt_id` se filtra solo después de `id` (clave primaria), por lo que no
  necesita un índice propio.
- `analysis_status`/`analysis_result` no se usan en filtros ni ordenaciones.

Los índices de las migraciones son necesarios para las restricciones de
unicidad de documento vigente, reemplazo activo y fusión; no asumir su
existencia en remoto sin verificarlos.

`analysis_result` conserva su CHECK de tipo JSONB para trazas históricas, pero el
flujo nuevo no lo escribe. La coherencia entre `status='completed'` y
`analysis_status` se valida en la aplicación; no hay una restricción cruzada en
la base. `attempt_id` tampoco es único: identifica el
intento y se compara junto con `id` y `status`. `cv-download` solo necesita
`id`, `storage_path` y `error_code`; hoy usa el selector compartido y por eso
también depende de `attempt_id`. Separar ese selector reduciría el acoplamiento,
pero no se cambió en esta fase.

Estado de estas dependencias:

- **Repositorio (`main`):** las columnas, tablas, funciones y migraciones CV
  están versionadas y `supabase/schema.sql` refleja el estado final deseado.
- **Remoto:** **no verificado**. El proyecto QA fue eliminado y no se consultó
  ningún Supabase remoto; no asumir que estas columnas o migraciones existan en
  producción ni en otro entorno.
- **Producción:** no usar como entorno de pruebas; cualquier verificación o
  cambio requiere autorización y ventana separadas.

Comprobación de solo lectura propuesta (no ejecutada en esta fase):

```sql
-- Columnas y nulabilidad
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'cv_documents'
  and column_name in (
    'attempt_id', 'analysis_status', 'analysis_result', 'additional',
    'candidate_id', 'file_sha256', 'analysis_profile'
  )
order by column_name;

-- CHECK de la tabla
select conname, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid = 'public.cv_documents'::regclass and contype = 'c'
order by conname;

-- Índices
select indexname, indexdef
from pg_indexes
where schemaname = 'public' and tablename = 'cv_documents'
order by indexname;

-- Historial de migraciones (si el rol puede leerlo)
select version, name
from supabase_migrations.schema_migrations
order by version;
```

Qué podría fallar si se habilita el procesamiento sin confirmar el esquema:

- Sin `attempt_id`, `cv-delete` y `cv-download` fallan al seleccionar la columna;
  `cv-process` fallaría al reclamar en cuanto se habilite el procesamiento.
  Todos fallan antes de tocar Storage.
- Sin `analysis_status`/`analysis_result`, el listado del frontend falla y el
  guardado del análisis no puede persistirse.
- Con el CHECK antiguo de array, la IA podría ejecutarse y consumir tokens, pero
  el guardado final falla por el CHECK. Si no existe CHECK pero el tipo o el
  default no admiten el objeto, el fallo puede ocurrir en la subida o en el
  guardado; en ambos casos el documento no queda completado.
- La falta de índices de unicidad/reemplazo/fusión puede impedir las invariantes
  esperadas o degradar el rendimiento; no asumir su existencia sin verificar
  `pg_indexes`.

### Historial de migraciones

El proyecto QA `qaipllwgoocfesloivgj` fue eliminado por el propietario; no existe
un historial remoto vigente que consultar ni tareas de reconciliación sobre ese
proyecto. No usar referencias históricas al desaparecido QA como fuente de
estado actual.

Los archivos locales usan los nombres `20261212054220`, `20261212213256`,
`20261214060926`, `20261215045552`–`20261215045611` y `20261215045613`. No hay un
archivo local de baseline `bootstrap_portal_schema`. En cualquier entorno futuro
autorizado debe verificarse el historial real antes de aplicar migraciones; no
renombrar, reparar ni reaplicar historiales desde esta fase. No usar
`supabase db push` ni `supabase migration repair` sin respaldo, autorización y un
procedimiento de reconciliación aprobado. No hay evidencia de que estas
migraciones estén aplicadas en producción.

### Verificación posterior

```sql
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public' and table_name = 'cv_documents'
  and column_name in ('analysis_status', 'analysis_result');

select conname, pg_get_constraintdef(oid)
from pg_constraint
where conrelid = 'public.cv_documents'::regclass
  and conname like 'cv_documents_analysis_%';
```

Comprobar además que una fila antigua conserva ambos campos en `NULL` y que se
rechazan `analysis_status='insufficient'` y un `analysis_result` array/escalar.

### Auditoría de `additional` antes de aplicar 20261212054220

La migración normaliza `NULL`, arrays y escalares a `{}` y conserva solo objetos.
Eso puede descartar contenido histórico. SQL `NULL` (`additional is null`) y el
valor JSON `null` (`jsonb_typeof(additional) = 'null'`) son casos distintos y se
cuentan por separado. Antes de aplicarla, ejecutar solo lectura sobre una
copia/snapshot:

```sql
select
  count(*) filter (where additional is null) as nulos,
  count(*) filter (where jsonb_typeof(additional) = 'null') as json_nulls,
  count(*) filter (where jsonb_typeof(additional) = 'array') as arrays,
  count(*) filter (where jsonb_typeof(additional) = 'string') as textos,
  count(*) filter (where jsonb_typeof(additional) = 'number') as numeros,
  count(*) filter (where jsonb_typeof(additional) = 'boolean') as booleanos,
  count(*) filter (where jsonb_typeof(additional) = 'object') as objetos
from public.cv_documents;

select id, jsonb_typeof(additional) as tipo, octet_length(additional::text) as bytes
from public.cv_documents
where additional is null or jsonb_typeof(additional) <> 'object'
order by id;
```

No incluir el contenido en logs ni en documentación. Si la migración ya se
aplicó, estas consultas no recuperan el histórico; haría falta un respaldo,
snapshot o WAL anterior. No revertir ni reaplicar sin aprobación y sin un plan de
recuperación de datos.

## 5. Auditoría de Storage

- Bucket: `hr-cvs`, privado (`public = false`).
- Límite: 10 MiB.
- MIME: `application/pdf` y DOCX de WordprocessingML.
- Ruta: `<document_id>/<uuid>.(pdf|docx)` generada por el servidor.
- Subida: URL firmada de 2 h; el navegador no elige ruta.
- Lectura: URL firmada de 60 s; la policy `hr_cvs_storage_read` exige
  `bucket_id='hr-cvs'` y `is_cv_hr_viewer()`.
- Eliminación: primero Storage y después la fila; una tumba permite reintentar.
- Reemplazo: el documento anterior solo se marca como tumba `delete_pending`
  después de que `promote_cv_replacement()` confirme el nuevo como vigente; si
  falla el borrado en Storage o de la fila, el nuevo permanece vigente y la
  limpieza se completa después con `cv-delete`. No se guardan versiones
  anteriores como historial.
- Un fallo de Storage deja la fila en estado de error/tumba, no completada.

### Privacidad de la extracción y `analysis_result`

- Los documentos históricos pueden conservar en `analysis_result` fragmentos
  literales de evidencia que contienen datos personales; su acceso sigue
  restringido a RH mediante `cv_documents_select_hr`.
- El flujo nuevo no escribe el objeto detallado en `analysis_result`; la
  extracción validada permanece en memoria. `analysis_profile` sigue guardando
  información curricular normalizada y el CV original continúa en Storage privado.
- No deben aparecer datos del CV en logs, mensajes de error, URLs, telemetría ni
  herramientas de diagnóstico.
- La política de retención/eliminación debe cubrir tanto documentos originales
  como trazas históricas y perfiles normalizados.
- La eliminación del documento borra la fila y, con ella, las trazas/perfiles
  asociados; Storage se elimina antes que la fila.

Comprobaciones pendientes en un entorno autorizado (no existe QA activo):

1. El bucket existe y es privado.
2. La policy de lectura solo aplica a RH autenticado.
3. Tipos MIME y límite de 10 MiB coinciden con la configuración.
4. Una ruta de otro documento no es accesible.
5. Una URL firmada caduca en el plazo previsto.
6. Tras eliminar, el objeto y la fila desaparecen o quedan en tumba coherente.
7. No hay acceso anónimo ni listados públicos.

## 6. Variables de entorno

| Variable | Propósito | Obligatoria | Sensibilidad | Dónde |
|---|---|---|---|---|
| `SUPABASE_URL` | endpoint del proyecto | Sí | No pública por sí sola | Inyectada por Supabase |
| `SUPABASE_ANON_KEY` | validar JWT/RPC como usuario | Sí | Publicable, pero no en `.env` real | Inyectada por Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | escrituras/Storage tras autorizar | Sí | **Secreto crítico** | Inyectada por Supabase; nunca frontend |
| `PORTAL_URL` | CORS y enlaces | Sí | No secreta | Secrets/entorno de Functions |
| `CV_AI_ENABLED` | habilitar proveedor | No; debe ser `false` | No | Secrets/entorno |
| `CV_PROCESSING_PAUSED` | compuerta de reclamaciones | Sí, durante preparación y pruebas; valor seguro `true` | No | Secrets/entorno |
| `CV_AI_PROVIDER` | `openai`/`deepseek` | Solo al activar IA | No | Secrets/entorno |
| `OPENAI_API_KEY` | proveedor OpenAI | Solo con OpenAI activo | **Secreto** | Secrets |
| `OPENAI_MODEL` | modelo OpenAI | Solo con OpenAI activo | No | Secrets/entorno |
| `DEEPSEEK_API_KEY` | proveedor DeepSeek | Solo con DeepSeek activo | **Secreto** | Secrets |
| `DEEPSEEK_MODEL` | modelo DeepSeek | Solo con DeepSeek activo | No | Secrets/entorno |
| `TEAMS_WEBHOOK_URL` | notificaciones, fuera de CV | No para CV | **Secreto** | Secrets |

Notas:

- `.env.example` incluye `CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true`, sin
  valores secretos. Es una plantilla; la configuración real se confirma en el
  entorno que se autorice. Actualmente no hay proyecto QA activo ni secretos
  remotos verificados.
- `CV_PROCESSING_PAUSED` debe estar definida explícitamente como `true` durante
  la preparación y las pruebas. Por diseño fail-closed, dejarla ausente equivale
  a tener la pausa activada; solo el valor explícito `false` la desactiva.
  Retirar la pausa requiere autorización expresa, migración aplicada y
  validación previa.
- `SUPABASE_*` las inyecta Supabase; no copiarlas al repositorio.
- No se identificaron otras variables para el módulo CV.

## 7. Entornos y herramientas de pruebas

### 7.1 Estado actual: sin proyecto Supabase QA activo

- El proyecto Supabase de QA `qaipllwgoocfesloivgj` fue eliminado
  intencionalmente por el propietario. No existe un entorno QA activo ni un
  destino remoto válido para pruebas.
- No se debe consultar ni intentar conectar con el antiguo proyecto QA, ni
  recrearlo, ni aprovisionar otro proyecto Supabase como requisito obligatorio
  de esta etapa.
- No existen usuarios sintéticos activos en QA, bucket `hr-cvs` disponible,
  Edge Functions desplegadas en QA, secretos de QA configurados ni historial
  remoto vigente que reconciliar. Cualquier referencia histórica al desaparecido
  proyecto QA no debe tratarse como estado actual.
- No hay aplicación remota confirmada de las migraciones CV; no asumir que el
  esquema, las RPC, RLS o Storage existen en algún Supabase remoto.
- Producción no es un entorno de pruebas y no debe utilizarse para validar
  migraciones, RLS, Storage ni Edge Functions.

### 7.2 Herramientas locales conservadas sin QA

Los archivos de pruebas aisladas permanecen en el repositorio y no se eliminan:

- `index.test.html` es un punto de entrada local que no carga
  `assets/config.js`, no registra Service Worker y no reutiliza cachés de
  producción. Sigue siendo útil como página aislada para revisar la interfaz y
  la lógica de guarda con configuración local, pero no permite validar RLS,
  Storage ni Edge Functions reales sin un entorno Supabase autorizado.
- `tools/serve-test.mjs` sirve únicamente `index.test.html` y `assets/` en
  `127.0.0.1`, bloquea `assets/config.js`/`assets/pwa.js` y usa módulos nativos
  de Node. Sigue siendo útil para servir el frontend aislado localmente; no
  requiere Supabase para arrancar el servidor.
- `assets/config.test.example.js`, `assets/test-config-guard.js` y
  `assets/test-bootstrap.js` conservan la lógica de validación de una
  configuración de pruebas separada. La plantilla y la guarda todavía referencian
  el `project-ref` del proyecto QA eliminado: no son un destino válido actual y
  no se debe intentar conexión con él. No existe `assets/config.test.local.js`
  en el repositorio (está ignorado por Git) y no debe improvisarse con
  credenciales ajenas.
- Si en el futuro se autoriza un entorno de pruebas, la configuración y la
  guarda deberán revisarse en una tarea separada con el nuevo destino aprobado.
  Esta actualización documental no modifica esos archivos de frontend.

### 7.3 Aprovisionamiento de un entorno futuro (solo si se autoriza)

Ningún paso de esta subsección es requisito para continuar con las pruebas
locales; aplica únicamente si la empresa autoriza expresamente un entorno
Supabase de pruebas separado. Debe decidirse primero:

1. Proyecto separado autorizado y su `project-ref` de pruebas (nunca producción).
2. URL y claves de prueba (no las de producción).
3. `PORTAL_URL` del entorno autorizado.
4. Estrategia de procesamiento simulado/mocks sin activar IA real.
5. Ventana de mantenimiento, responsable, respaldo y criterio de limpieza.
6. Confirmación de que el bucket y las policies se crean correctamente.

Comprobaciones al identificar el entorno:

- El `project-ref` no coincide con producción.
- La URL no es la de producción.
- La base está vacía o es desechable y cuenta con respaldo.
- `CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true`.
- No se reutilizan secretos de producción.

### 7.4 Esquema y funciones base

- Partir de un snapshot/base aprobado que contenga las tablas y funciones
  existentes, incluida `public.is_cv_hr()`.
- Si el proyecto está realmente vacío, inicializarlo con el esquema base
  aprobado; `supabase/schema.sql` es la referencia final, no un historial de
  migraciones. No usarlo como sustituto automático de las migraciones CV.
- Verificar que existen `public.profiles`, `public.cv_documents`, `is_cv_hr()`,
  `auth.users` y el esquema `storage` gestionado por Supabase.
- No ejecutar `tests/sql/00_bootstrap.sql` en Supabase: es solo para PostgreSQL
  local.

### 7.5 Funciones y permisos esperados

Cualquier entorno que se autorice debe verificarse contra el esquema esperado:

- `is_cv_hr_viewer()` y `is_cv_hr_admin()`: `SECURITY DEFINER`,
  `search_path=''`, `EXECUTE` solo para `authenticated`; `is_cv_hr()` se
  conserva como alias de compatibilidad de viewer. `anon` y `service_role` no
  deben ejecutar ninguna de las tres.
- Las RPC de edición de perfil y fusión (`update_cv_candidate_profile`,
  `preview_cv_candidate_merge`, `merge_cv_candidates`) son `SECURITY DEFINER`,
  `search_path=''`, con `EXECUTE` solo para `authenticated`.
- Las RPC de reemplazo, hash y borrado/limpieza
  (`prepare_cv_replacement`, `promote_cv_replacement`,
  `acquire_cv_hash_reservation`, `authorize_cv_ai_processing`,
  `delete_cv_documents_safe`, `cleanup_cv_orphan_candidates` y la función de
  trigger de sincronización) son `SECURITY DEFINER` con `search_path=''` y
  `EXECUTE` solo para `service_role`.
- `authenticated` conserva `SELECT` en las tablas CV con RLS; no debe tener
  escritura directa no prevista (`UPDATE(profile_overrides)` directo fue
  revocado por `20261215045600`; `cv_candidate_merges` solo permite `SELECT` a
  RH autorizado y su escritura es exclusiva de RPC/tabla interna).
- Verificar `verify_jwt=true` para `cv-create`, `cv-process`, `cv-delete` y
  `cv-download` y que las funciones no exponen `service_role` al navegador.

### 7.6 Bucket `hr-cvs` y Storage

- El bucket privado `hr-cvs` (10 MiB, PDF/DOCX) está definido en
  `supabase/schema.sql`; **ninguna migración CV lo crea**. Si un entorno no fue
  inicializado con el esquema base completo, debe verificarse su existencia y
  configuración antes de desplegar.
- Confirmar bucket privado, límite de 10 MiB y MIME PDF/DOCX.
- Confirmar policy `hr_cvs_storage_read` con `is_cv_hr_viewer()`.
- Verificar que no existe listado público ni policy de escritura para
  `authenticated`.
- Probar ruta `<document_id>/<uuid>.<ext>` y URL firmada de 60 s cuando exista un
  entorno autorizado.

### 7.7 Migraciones CV en un entorno autorizado

No hay un proyecto QA activo donde consultar o reconciliar historial. En un
entorno futuro autorizado, aplicar solo después de:

1. Verificar el esquema base y `is_cv_hr()`.
2. Contar con respaldo/point-in-time recovery y responsable de ventana.
3. Revisar el historial de migraciones existente, sin asumir que coincide con
   los nombres locales.
4. Tener autorización explícita para la ventana.

Secuencia local, en orden, incluida la fusión del PR #46:

1. `20261212054220_fix_cv_documents_additional_object.sql`.
2. `20261212213256_add_cv_attempt_id.sql`.
3. `20261214060926_add_cv_analysis_persistence.sql`.
4. `20261215045552_add_cv_candidates_profiles.sql` (fase 4A).
5. `20261215045600_add_cv_profile_overrides_rpc.sql`.
6. `20261215045603_fix_cv_profile_audit_effective_values.sql`.
7. `20261215045608_add_cv_replacement.sql`.
8. `20261215045611_add_cv_hash_reservations.sql`.
9. `20261215045613_add_cv_candidate_merge.sql`.

Antes de la primera, ejecutar la consulta de auditoría de `additional` de la
sección 4; antes de la novena, ejecutar el preflight de fusión de la sección 4.
Aplicar en orden, sin automatización no autorizada, y verificar después columnas,
CHECK, nulabilidad, índices, triggers, RLS y permisos. No reejecutar sobre un
entorno existente sin respaldo y reconciliación; no usar `db push` ni
`migration repair` sin procedimiento autorizado.

### 7.8 Variables de un entorno autorizado

- Configurar `PORTAL_URL` del entorno autorizado.
- `CV_AI_ENABLED=false`.
- `CV_PROCESSING_PAUSED=true`; por fail-closed, ausente también pausa.
- No configurar claves de proveedores mientras la IA esté desactivada.
- Las claves `SUPABASE_*` las inyecta el proyecto autorizado; no versionarlas.

### 7.9 Usuarios sintéticos en un entorno autorizado

No hay usuarios sintéticos de QA existentes que reutilizar. Si en el futuro se
autoriza un entorno, crear cuentas exclusivamente sintéticas:

- Crear un usuario de Auth ficticio desde **Authentication → Users**, con correo
  y contraseña de prueba no personales.
- `handle_new_user()` crea automáticamente un perfil `active=false`,
  `department='general'`, `role='member'`, `is_super_admin=false`. Actualizar esa
  fila existente, no insertar un duplicado.
- Actualizar el perfil a `active=true`, `department='hr'`, `role='member'`.
- Mantener `is_super_admin=false`, porque el módulo excluye superadmins.
- Crear un segundo usuario general (`department='general'`, `role='member'`)
  para probar 403/RLS.
- No usar cuentas, correos ni nombres de personas reales. No crear estos
  usuarios en producción.

### 7.10 Verificaciones de Auth, RLS, PostgREST y Storage

Cuando exista un entorno autorizado y con datos sintéticos:

- Sin sesión: 401.
- Usuario no HR: 403.
- Usuario HR: `cv-create` y `cv-download` autorizados según permisos.
- `SELECT` directo a `cv_documents`: solo RH.
- Insert/update/delete directos desde `authenticated`: rechazados.
- Subida/descarga/borrado de Storage: solo a través de las funciones y RLS.
- `CV_PROCESSING_PAUSED=true`: `cv-process` responde 503 después de autenticar.
- `CV_AI_ENABLED=false`: `cv-process` responde 503 de IA desactivada si la pausa
  no estuviera activa.
- No hay llamadas a proveedores en ninguna de estas pruebas.

### 7.11 Limpieza de un entorno de pruebas

Si se autoriza una campaña futura, la limpieza se realizará solo con autorización
expresa al terminar y sin tocar producción:

- Eliminar objetos del bucket con las funciones/servicio autorizado.
- Eliminar filas `cv_documents` sintéticas.
- Eliminar usuarios Auth y perfiles sintéticos.
- Borrar datos temporales de Storage y comprobar que no queda ningún objeto
  huérfano.
- Conservar solo logs sanitizados de la ejecución.
- No reutilizar datos sintéticos en producción.

### 7.12 Proveedor determinista para pruebas (propuesta, no implementada)

- El pipeline Node ya se prueba con `MockStructuredProvider`, sin red.
- El registro desplegable solo admite OpenAI y DeepSeek; no se añadirá un mock
  al runtime productivo.
- Para probar la Edge Function completa en Supabase sin llamadas externas se
  necesitaría una variante de pruebas claramente aislada y protegida por una
  guarda de entorno no configurable desde el navegador.
- Esa variante no está implementada ni desplegada; requeriría revisión de
  seguridad, un entorno separado autorizado y datos exclusivamente sintéticos.
- Alternativa inmediata: mantener las pruebas Node con mocks y no usar
  producción como entorno de pruebas.

No usar producción como entorno de pruebas.

## 8. Procedimiento de despliegue (referencia)

### Orden seguro

**Estado actual:** no hay entorno QA activo y no hay autorización para aplicar
migraciones ni desplegar. No ejecutar los pasos siguientes mientras no exista un
entorno expresamente autorizado y respaldado. El procedimiento queda como
referencia futura:

1. Identificar un entorno Supabase autorizado y separado de producción (no
   recrear QA como requisito de esta etapa; producción no es entorno de pruebas).
2. Respaldar y verificar la base del entorno autorizado y comprobar que existe el
   esquema base con `cv_documents` e `is_cv_hr()`.
3. Aplicar las 9 migraciones del módulo CV en el orden de la sección 4, desde
   `20261212054220_fix_cv_documents_additional_object.sql` hasta
   `20261215045613_add_cv_candidate_merge.sql`, solo con autorización expresa,
   respaldo y verificación de historial/versiones. La fusión requiere además el
   preflight de solo lectura de la sección 4. No asumir que alguna migración ya
   está aplicada en remoto.
4. Verificar columnas, CHECK, índices, triggers, políticas RLS, funciones,
   permisos efectivos y bucket requeridos.
5. Desplegar las Edge Functions correspondientes en el entorno autorizado.
6. Verificar sus variables y secretos sin revelar valores; confirmar
   `verify_jwt=true` y existencia de las funciones desplegadas.
7. Mantener `CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true`.
8. Publicar/probar el frontend aislado únicamente cuando backend, esquema y
   entorno sean compatibles; no usar producción como banco de pruebas.
9. Ejecutar pruebas funcionales de extremo a extremo con datos exclusivamente
   sintéticos.

**Sobre el merge en `main`:** la integración del PR #46 en `main` no autoriza
despliegues ni ejecución de SQL remoto. Cualquier publicación de frontend o
cambio de infraestructura debe tratarse como una decisión explícita y separada,
nunca como paso automático de prueba. No asumir que producción tiene el esquema
o las funciones necesarias para la fusión; su estado remoto no está verificado.

### Etapa A · Preparación (solo con entorno autorizado)

- [ ] Rama y commit aprobados; árbol limpio.
- [ ] `deno check`, `deno lint` y `deno fmt --check` aprobados (Deno disponible).
- [ ] Pruebas locales backend/interfaz y pruebas SQL locales aprobadas.
- [ ] Entorno Supabase de pruebas autorizado, separado de producción y con
      respaldo/point-in-time recovery verificado.
- [ ] Migración revisada y orden confirmado; no ejecutar `db push` ni
      `migration repair` sin procedimiento autorizado.
- [ ] Variables y secretos del entorno autorizado verificados sin imprimir
      valores.
- [ ] `CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true`.
- [ ] `verify_jwt=true` confirmado para las cuatro funciones.

### Etapa B · Base de datos

- [ ] Aplicar las migraciones en orden solo tras verificar el historial, con
      respaldo y autorización; no asumir aplicaciones previas.
- [ ] Verificar `current_document_id`, `replaces_document_id`, el índice único
      de reemplazo activo, el trigger de protección y los `EXECUTE` exclusivos
      de `service_role` para `prepare_cv_replacement()`/`promote_cv_replacement()`.
- [ ] Tras el preflight de solo lectura de la sección 4, aplicar y verificar la
      migración de fusión: `merged_into_candidate_id`/`merged_at`,
      `cv_candidate_merges` (append-only con trigger `BEFORE UPDATE OR DELETE` y
      FK `merged_by` con `ON DELETE RESTRICT`),
      `hr_candidate_changes.merge_id`, triggers de protección/diferidos, RLS y
      grants de `preview_cv_candidate_merge()`/`merge_cv_candidates()` (solo
      `authenticated`) y de `delete_cv_documents_safe()`/
      `cleanup_cv_orphan_candidates()` (solo `service_role`). Confirmar que
      `authenticated` no tiene escritura directa y que `PUBLIC`, `anon`,
      `authenticated` y `service_role` no tienen privilegios de escritura directa
      sobre `cv_candidate_merges` (`authenticated` solo `SELECT`).
- [ ] Verificar `analysis_status`/`analysis_result` y sus CHECK en el entorno
      autorizado.
- [ ] Verificar que las filas antiguas siguen con `NULL`.
- [ ] Verificar grants: `authenticated` solo `SELECT`.
- [ ] Verificar policy `cv_documents_select_hr` y RLS activa.
- [ ] Verificar que no se modificaron Storage, funciones ni permisos ajenos.

### Etapa C · Edge Functions

- [ ] Desplegar `cv-create`, `cv-process`, `cv-delete`, `cv-download` solo tras
      confirmar esquema, secretos y autorización.
- [ ] Confirmar versión desplegada y `verify_jwt`.
- [ ] Probar 401 sin sesión, 403 sin RH, 503 con pausa/IA desactivada.
- [ ] Probar límites, UUID inválido, errores de extractor y `save_failed`.
- [ ] Confirmar que no se registran CV, evidencias ni URLs firmadas.

### Etapa D · Interfaz

- [ ] Con un entorno autorizado, cargar un CV sintético y recorrer subida,
      resultados e historial.
- [ ] Verificar `ok`, `partial` y documento antiguo sin análisis.
- [ ] Revisar responsividad, modo oscuro y teclado.
- [ ] Verificar evidencias, unidades, advertencias, contradicciones y resumen.
- [ ] Confirmar que un fallo de análisis no rompe la tarjeta ni el resto de CVs.
- [ ] Confirmar que no hay escrituras ni almacenamiento de evidencias.
- [ ] Con datos sintéticos: previsualizar sin escribir, resolver conflictos,
      confirmar fusión, refrescar ante `merge_preview_stale`, comprobar cadena
      `A → B → C`, historial combinado sin duplicados y bloqueo de acciones en
      fichas fusionadas o cadenas inconsistentes.

### Etapa E · Aceptación

- [ ] Flujo completo sintético aprobado.
- [ ] Persistencia y recuperación `ok`/`partial` aprobadas.
- [ ] Concurrencia, reintentos y worker antiguo aprobados.
- [ ] Sin errores 5xx inesperados ni logs con datos personales.
- [ ] Documentación y rollback revisados.
- [ ] Aprobación explícita para pasar a producción.

## 9. Reversión

- **Código:** revertir el despliegue de la rama/commit y volver a la versión
  anterior de la interfaz; subir `CACHE_VERSION` si cambia el frontend.
- **Edge Functions:** redesplegar la versión anterior de las cuatro funciones y
  confirmar `verify_jwt`; no borrar secretos sin plan.
- **Migración:** no borrar columnas de inmediato. Las columnas son nullable y el
  código anterior las ignora; primero evaluar respaldo, dependencias y datos.
  Si se requiere reversión estructural, hacerlo con migración explícita,
  respaldo y ventana autorizada.
- **Datos:** restaurar desde el respaldo/point-in-time del entorno autorizado
  correspondiente. No restaurar producción desde otro entorno.
- **Storage:** no borrar objetos sin comprobar la relación con filas y tumbas.

## 10. Validaciones locales realizadas

Las validaciones siguientes son evidencia local/histórica registrada en el
repositorio; no constituyen verificación de ningún Supabase remoto y esta
actualización documental no ejecutó pruebas adicionales:

- `node --test "tests/cv/*.test.ts" "tests/cv/*.test.js"`: **410/410** (370
  backend + 40 interfaz) en la validación de fase documentada.
- `node --check` de los JavaScript modificados, incluidos
  `assets/test-config-guard.js` y `assets/test-bootstrap.js`: correcto.
- Verificación de la guarda de pruebas con `fetch` simulado: clave no aceptada,
  red caída, respuesta no JSON, JWT anónimo con y sin `ref`, y clave publishable
  aceptada. No se hizo ninguna petición real.
- `git diff --check`: sin errores.
- Verificación estática de imports relativos de las cuatro Edge Functions:
  28/36/29/29 archivos, sin imports faltantes ni rutas fuera de
  `supabase/functions`. Dependencias externas: `@supabase/supabase-js`,
  `unpdf` y `fflate`.
- Auditoría estática de RLS, grants, migración, Storage, variables y logs.
- Auditoría estática de columnas, constraints e índices que usa el código
  (sección 4). No se ejecutó SQL remoto ni se consultó producción.
- No se ejecutaron Deno, PostgreSQL ni navegador en aquella revisión: no estaban
  disponibles en el equipo.

En la fase de fusión de fichas duplicadas (Bloque 4), sobre Node 24 y PostgreSQL
17 local en `127.0.0.1:55432` (`portal_test`), sin acceso a Supabase remoto:

- `tests/sql/80_cv_candidate_merge.sql`: **OK** en `portal_test` (incluye
  preflight local, determinismo/SHA-256, decisiones, cadena `A → B → C`, bloqueos,
  rollback, consistencia diferida, permisos/RLS y concurrencia real con `dblink`);
  no deja fixtures persistentes.
- Pruebas Node ejecutadas y aprobadas: `tests/cv/candidate-merge.test.js`,
  `tests/cv/security-static.test.ts`, `tests/cv/contracts.test.ts`,
  `tests/cv/phase4a-static.test.ts`, `tests/cv/replacement-static.test.ts`,
  `tests/cv/hash-reservation-static.test.ts`, `tests/cv/test-frontend.test.js`,
  `tests/cv/ui-core.test.js`, `tests/cv/delete-download.test.ts`,
  `tests/cv/create.test.ts`, `tests/cv/replacement.test.ts`,
  `tests/cv/hash-reservation.test.ts` y `tests/cv/process.test.ts`.
- `node --check` de `assets/cloud.js`, `assets/cv-core.js`, `assets/app.js` y
  `sw.js`: correcto.
- `supabase/schema.sql` se validó en una base local vacía desechable (instalación
  limpia correcta); no se ejecutó en Supabase ni se aplicó ninguna migración
  remota.
- No se ejecutaron Deno, navegador ni pruebas HTTP contra Supabase/producción.
- `CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true` permanecen sin cambios.

En la auditoría técnica posterior sobre la rama `opencode/cv-post-merge-docs`,
con Node 24 y PostgreSQL 17 local (`127.0.0.1:55432`), sin conexión remota:

- Suite Node CV completa: **514/514** pruebas aprobadas, incluidas las pruebas
  estáticas, de contrato y de fusión.
- Pruebas SQL locales: `75_cv_additional_migration.sql` y
  `76_cv_analysis_persistence.sql` **OK** en bases desechables
  `portal_cv_migration_test*` y `portal_cv_analysis_test*` (creadas y eliminadas
  para la prueba); `74_resumir_cvs.sql`, `77_cv_candidates_profile.sql`,
  `78_cv_replacement.sql`, `79_cv_hash_reservation.sql` y
  `80_cv_candidate_merge.sql` **OK** en `portal_test`. Se comprobó que no quedan
  fixtures persistentes en `hr_candidates`, `cv_documents`,
  `cv_hash_reservations`, `cv_candidate_merges` ni `hr_candidate_changes`.
- Se corrigió `tests/sql/79_cv_hash_reservation.sql` para consumir el resultado
  vacío adicional de `dblink_get_result` tras `dblink_send_query`.
- Se amplió `tests/sql/80_cv_candidate_merge.sql` y la migración de fusión (y su
  espejo en `schema.sql`) para rechazar overrides indexados fuera de rango o con
  índices no canónicos; `update_cv_candidate_profile` valida la aplicabilidad
  contra el perfil base con `IS DISTINCT FROM 'array'`, incluyendo propiedades
  ausentes, `null` JSON y tipos no-array.
- Se corrigió el error de sintaxis de `facts/prompt.ts` (backticks escapados) y
  el resumen seguro de `analysis/summary.ts` (solo hechos `validity === 'valid'`).
- En interfaz se ajustaron el reintento de vista previa ante
  `merge_preview_stale`/`merge_retryable` (cancelado si se cierra el modal), el
  manejo de fallo de recarga tras una fusión completada y la paginación del
  historial combinado en `cloud.js`.
  `CACHE_VERSION` de `sw.js` subió a `portal-tareas-v84`.
- `node --check` de los JavaScript de interfaz y `sw.js`: correcto.
  `git diff --check`: correcto.
- Deno no está instalado: `deno check`, `deno lint` y `deno fmt --check` siguen
  sin ejecutarse. No se validó en navegador real ni contra Supabase remoto.
  `CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true` permanecen sin cambios.

Las pruebas Node y SQL locales se conservan como herramientas de regresión y no
se eliminan al desaparecer QA.

## 11. Observaciones pendientes

1. No existe un proyecto Supabase de pruebas activo: `qaipllwgoocfesloivgj` fue
   eliminado intencionalmente y no debe recrearse ni usarse como destino. No hay
   estado remoto que reconciliar actualmente; cualquier entorno futuro requiere
   autorización separada.
2. El módulo CV Analyzer está implementado en `main`, pero **no está en uso
   operativo en producción** y no se ha verificado el estado real de esquema,
   RLS, Storage, funciones desplegadas ni secretos en ningún Supabase remoto. No
   usar producción como entorno de pruebas.
3. `deno check`, `deno lint` y `deno fmt --check` siguen pendientes de validación
   real; Deno no está disponible en este equipo. No afirmar que las Edge Functions
   están verificadas o recién desplegadas.
4. Las pruebas SQL locales `75`–`80` están versionadas y se ejecutaron en local
   durante la auditoría técnica (`75` y `76` en bases desechables; `74` y `77`–`80`
   en `portal_test`), sin aplicar migraciones ni ejecutar SQL contra Supabase. No
   se ejecutan contra Supabase. Las pruebas locales se conservan y deben
   ejecutarse en local cuando haya cambios que lo justifiquen.
5. No se han validado en navegador real la interfaz, responsive, modo oscuro,
   teclado ni flujos HTTP integrales. Las pruebas Node de UI son puras/estáticas.
6. `CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true` deben permanecer así.
   Activar IA exige aprobación empresarial, revisión de privacidad, autorización
   expresa, esquema verificado y pruebas con documentos sintéticos; no procesar
   CV reales en esta etapa.
7. `supabase/schema.sql` es una referencia canónica del estado deseado, no un
   historial de migraciones. No ejecutarlo sobre una base existente como
   sustituto de las migraciones ordenadas.
8. `index.test.html`, `tools/serve-test.mjs`, `assets/config.test.example.js`,
   `assets/test-config-guard.js` y `assets/test-bootstrap.js` se conservan como
   herramientas locales aisladas. Sin un Supabase QA autorizado no permiten
   validar RLS/Storage/Edge Functions; la guarda/plantilla todavía referencian el
   proyecto QA eliminado y no constituyen un destino válido. No existe
   `assets/config.test.local.js` en el repositorio. Cualquier actualización de
   guarda o configuración de pruebas requiere una tarea separada con un entorno
   autorizado.
9. El bucket privado `hr-cvs` y su policy están definidos en `schema.sql`; ninguna
   migración CV crea el bucket. Debe verificarse su existencia, límite, MIME y
   policies en cualquier entorno que se autorice antes de desplegar funciones.
10. Las migraciones CV, incluida la fusión `20261215045613`, no tienen aplicación
    remota confirmada. No asumir que fueron aplicadas y no ejecutar `db push`,
    `migration repair` ni SQL remoto sin procedimiento, respaldo y autorización.
11. La implementación de la fusión, perfiles, reemplazo, reserva SHA-256 y
    recuperación de procesos obsoletos está integrada en `main`, pero la
    habilitación operativa depende de aplicar/verificar el esquema, validar las
    Edge Functions con Deno, revisar permisos y contar con autorización expresa.

## 12. Decisión

**Documentación operativa actualizada tras el PR #46; implementación integrada en
`main`, sin entorno QA activo y no lista para uso operativo ni con CV reales.**
El proyecto QA fue eliminado y no debe recrearse ni tratarse como requisito. No
hay aplicación remota confirmada de las migraciones, ni despliegue/verificación
actual de Edge Functions o frontend. La configuración segura recomendada es
`CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true`, pero el estado remoto actual
no está verificado. No se autoriza aplicar SQL/migraciones en un Supabase
remoto, desplegar Edge Functions, publicar frontend, activar IA, retirar la pausa
ni procesar CV reales sin autorización expresa y verificación previa.

### Próximos pasos sin QA

1. Mantener las pruebas automatizadas locales (Node y SQL con PostgreSQL local) y
   las revisiones estáticas/seguridad como red de regresión.
2. Revisar los requisitos de Deno y completar `deno check`, `deno lint` y
   `deno fmt --check` de las Edge Functions antes de considerarlas validables.
3. Revisar la secuencia completa de las 9 migraciones, sus dependencias y la
   diferencia entre `schema.sql` y el historial de migraciones.
4. Si la empresa autoriza un entorno, preparar un procedimiento controlado con
   respaldo, ventana, responsable y verificación de esquema/permisos antes de
   cualquier despliegue; no recrear QA ni usar producción como prueba.
5. Mantener la documentación y la matriz de migraciones sincronizadas con
   evidencia verificable; no declarar migraciones aplicadas sin comprobación.
6. Mantener la IA desactivada hasta contar con aprobación empresarial, privacidad
   y autorización expresa; no retirar `CV_PROCESSING_PAUSED` en esta etapa.
7. No procesar CV reales ni usar datos personales mientras no exista habilitación
   operativa aprobada.

### Resumen ejecutivo de una llamada · PR #54

La rama `opencode/cv-assistant` combina la extracción y el resumen ejecutivo en
una sola respuesta estructurada. El servidor remapea `source_id`, valida las
afirmaciones por evidencia y unidad, y recurre al resumen determinista si la
redacción no supera los controles. No hay una segunda llamada ni chat.

El objeto detallado de extracción se construye solo en memoria. Los documentos
nuevos conservan `summary`, `analysis_profile`, `analysis_status` y metadatos;
`analysis_result` queda NULL. Los registros históricos no se reescriben.

Esta rama no modifica secretos, configuración remota, Edge Functions ni el
estado operativo. No se procesaron CV reales y no se ejecutaron pruebas en esta
revisión. El estado remoto de las variables debe verificarse por separado antes
de cualquier prueba o despliegue.

## Filtros compartidos de candidatos · implementación pendiente

La rama de filtros incorpora la migración
`supabase/migrations/20261216150000_add_cv_candidate_filters.sql`.
Esta migración **no está aplicada** en Supabase. Antes de publicar el frontend
debe revisarse y aplicarse de forma controlada, después de confirmar que
`hr_candidates` y `is_cv_hr_viewer()` existen en el esquema remoto.

- `hr_cv_filters` contiene las categorías compartidas por RH.
- `hr_candidates.filter_id` permite cero o una categoría por candidato.
- Eliminar una categoría pone sus candidatos en `Sin clasificar`; no elimina
  documentos, perfiles ni conversaciones.
- RLS permite gestionar categorías y clasificar candidatos solo a perfiles
  activos de RH. El navegador recibe UPDATE únicamente sobre la columna
  `filter_id`, no sobre `profile_overrides`.
- El frontend oculta los controles mientras detecta que falta la migración y
  conserva compatibilidad de lectura con el esquema anterior.
- No se ha aplicado SQL remoto ni se ha publicado/verificado GitHub Pages en
  esta implementación.


---

## Auditoría operativa de producción · 16 de diciembre de 2026

Esta sección reemplaza las afirmaciones operativas anteriores que no coinciden con la evidencia remota obtenida en esta auditoría. No se debe usar el estado histórico de las secciones anteriores como descripción del entorno actual.

### Supabase remoto verificado

Proyecto: `tareas-sese` (`njuezoxdsiwweqcaurzy`).

La tabla `supabase_migrations.schema_migrations` confirma estas migraciones CV y de seguridad aplicadas:

- `20261212012022_add_resumir_cvs_hr_schema`
- `20261212054220_fix_cv_documents_additional_object`
- `20261212213256_add_cv_attempt_id`
- `20261214060926_add_cv_analysis_persistence`
- `20261215045552_add_cv_candidates_profiles`
- `20261215045600_add_cv_profile_overrides_rpc`
- `20261215045603_fix_cv_profile_audit_effective_values`
- `20261215045608_add_cv_replacement`
- `20261215045611_add_cv_hash_reservations`
- `20261215045613_add_cv_candidate_merge`
- `20261215045749_revoke_cv_trigger_helper_exec`
- `20261216191552_20261216131000_add_cv_chat_conversations`
- `20261216211425_add_cv_candidate_filters`
- `20261216212207_harden_security_definer_functions`

Las cinco Edge Functions CV se encontraban desplegadas y activas durante la revisión: `cv-create` v25, `cv-process` v33, `cv-chat` v5, `cv-delete` v27 y `cv-download` v25. Todas mantienen verificación JWT.

El bucket `hr-cvs` existe y es privado; el límite observado es 10 MiB y los MIME permitidos son PDF y DOCX.

### Estado actual de datos

Las consultas de solo lectura del 16 de diciembre de 2026 encontraron:

- 0 filas en `cv_documents`.
- 14 filas en `hr_candidates`, todas sin documento vigente, sin clasificación, sin fusión y sin correcciones manuales.
- 0 conversaciones y 0 turnos en el asistente.
- 0 reservas de hash, 0 fusiones y 0 eventos de auditoría de candidatos.
- 2 objetos PDF en Storage, ambos sin fila correspondiente en `cv_documents` y con prefijos que no corresponden a candidatos existentes.

Los dos documentos que se habían reportado anteriormente ya no están en `cv_documents`; los registros de `cv-delete` muestran la eliminación confirmada de ambos. Los dos objetos restantes en Storage no se eliminaron durante la auditoría. Tampoco se borraron las 14 fichas vacías: se conservan hasta determinar su procedencia y evitar pérdida accidental de información.

### Funcionalidad conversacional

El PR #61 deshabilitó explícitamente las acciones interactivas `history` y `message` en `cv-chat`, y retiró el acceso al asistente desde la interfaz. La inicialización de la conversación para guardar el resumen inicial es una operación distinta y no reactiva el chat. No documentar el chat como disponible hasta que se implemente y habilite en una tarea aprobada.

### Configuración de IA y publicación web

No se leyeron ni expusieron secretos. El estado actual de `CV_AI_ENABLED`, `CV_PROCESSING_PAUSED`, `OPENAI_API_KEY` y `OPENAI_MODEL` no pudo verificarse con las herramientas disponibles. Existen registros históricos de ejecuciones de IA, por lo que no se debe afirmar que la IA está actualmente deshabilitada sin una comprobación de configuración.

El código de frontend con caché `portal-tareas-v94` está integrado en `main`. No se obtuvo evidencia concluyente de una ejecución exitosa de GitHub Pages asociada al commit actual; la publicación debe comprobarse en GitHub Actions y en la aplicación desplegada antes de usar el nuevo flujo.

### Pendientes antes de procesar CV reales

1. Revisar la procedencia de las 14 fichas vacías y los 2 objetos huérfanos de Storage. No eliminarlos automáticamente.
2. Verificar flags y proveedor/modelo de IA sin revelar secretos, y obtener la aprobación corporativa de privacidad para procesar datos personales con el proveedor externo.
3. Reactivar chat interactivo solo mediante cambio separado, con revisión de autorización, privacidad, rate limits y pruebas.
4. Migración `cv_database_performance_hardening` aplicada en Supabase el 16 de diciembre de 2026; se verificaron los siete índices y la expresión `SELECT` de la policy. El linter dejó de reportar `auth_rls_initplan` y `unindexed_foreign_keys`.
5. Confirmar GitHub Pages y realizar pruebas controladas con documentos sintéticos antes de cualquier CV real.

No se procesaron CV reales durante esta auditoría. No se modificaron documentos, candidatos, objetos Storage, secretos ni flags de IA.
