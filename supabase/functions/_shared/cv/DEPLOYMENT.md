# Resumir CVs · despliegue y operación (fase 10)

Documento operativo del módulo CV para el **entorno de pruebas** y la
operación controlada en producción. No autoriza por sí mismo cambios en
Supabase, producción ni despliegues.

## 1. Estado y decisión

- Base de código: rama de correcciones de auditoría; commit de referencia
  `e1ea207f626a62a927a10ebf08e9054e034a1fcd` (fase 10).
- Proyecto de pruebas: `pruebas` (`qaipllwgoocfesloivgj`), PostgreSQL 17,
  ACTIVE_HEALTHY.
- En `pruebas`: esquema base y las migraciones CV versionadas registradas como
  aplicadas; dos perfiles sintéticos activos (RH y general); Edge Functions no
  desplegadas; secretos no verificados.
- En producción: la migración `add_cv_analysis_persistence` ya fue aplicada y las
  cuatro Edge Functions (`cv-create`, `cv-download`, `cv-delete`, `cv-process`)
  están desplegadas y ACTIVE con `verify_jwt=true`.
- En producción sigue pendiente de comprobar el estado efectivo de `attempt_id`,
  el contrato de `additional` y los CHECK/índices de `analysis_*` (sección 4).
- Producción mantiene `CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true`.
- El frontend productivo sigue pendiente de integración/publicación. No se han
  completado pruebas HTTP integrales contra producción.
- Deno, Supabase CLI, PostgreSQL/`psql` y navegador automatizado: no disponibles
  en el equipo usado para esta revisión.
- Decisión: **listo para Pull Request con observaciones**; no autoriza activar
  IA, retirar la pausa ni publicar el frontend productivo. Las observaciones
  restantes están en la sección 11.

## 2. Funciones y responsabilidades

| Función | Autenticación | Escritura | Dependencias externas |
|---|---|---|---|
| `cv-create` | JWT + `is_cv_hr_admin()` | ficha de candidato + filas `pending` + URLs de subida; con `replaceDocumentId`, fila de reemplazo en el mismo candidato sin mover el vigente | Storage, `service_role`, RPC `prepare_cv_replacement()` |
| `cv-process` | JWT + `is_cv_hr_admin()`, después pausa/IA | `cv_documents`; adquiere reserva atómica por hash, activa reemplazo validado, autoriza la IA y limpia el anterior | Storage, proveedor estructurado, `service_role`, RPC `acquire_cv_hash_reservation()`, RPC `authorize_cv_ai_processing()`, RPC `promote_cv_replacement()` |
| `cv-delete` | JWT + `is_cv_hr_admin()` | tumba y purga; también completa limpieza de un documento anterior reemplazado | Storage, `service_role` |
| `cv-download` | JWT + `is_cv_hr_viewer()` | ninguna | Storage, `service_role` |
| `notify-teams` | fuera del módulo CV | notificaciones | `TEAMS_WEBHOOK_URL` |

`cv-process` ejecuta `extractCvDocument → extractCvFacts → runCvAnalysis →
buildLegacyView → saveCompleted` con `createStructuredProvider`. La autorización
se resuelve antes de comprobar `CV_PROCESSING_PAUSED`; el reclamo es atómico y el
guardado exige `attempt_id`.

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

`supabase/migrations/20261213100000_add_cv_analysis_persistence.sql`:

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
2. `20261212013000_fix_cv_documents_additional_object.sql`.
3. `20261212020000_add_cv_attempt_id.sql`.
4. `20261213100000_add_cv_analysis_persistence.sql`.
5. `20261214100000_add_cv_candidates_profiles.sql` (fase 4A: candidatos,
   `cv-profile-v2`, hash y auditoría). Debe aplicarse antes de desplegar las
   Edge Functions de la fase 4A.
6. `20261214120000_add_cv_profile_overrides_rpc.sql` (edición de perfiles por
   RH y auditoría mediante RPC). Añade `update_cv_candidate_profile(uuid, jsonb)`,
   revoca el UPDATE directo de `profile_overrides` y retira la policy de UPDATE
   directo. Queda pendiente de aplicar en remoto.
7. `20261214130000_fix_cv_profile_audit_effective_values.sql` (reemplaza la RPC
   para registrar los valores efectivos anteriores y nuevos en el historial de
   auditoría). Queda pendiente de aplicar en remoto.
8. `20261214140000_add_cv_replacement.sql` (Bloque 2: documento vigente por
   candidato, índice único de reemplazo activo, trigger de protección y RPC
   `prepare_cv_replacement()`/`promote_cv_replacement()`). Debe aplicarse antes
   de desplegar las funciones y el frontend actualizados. Queda pendiente de
   aplicar en remoto.
9. `20261214150000_add_cv_hash_reservations.sql` (Bloque 3: reserva atómica
   por SHA-256, RPC `acquire_cv_hash_reservation()`,
   `authorize_cv_ai_processing()` y trigger
   `sync_cv_document_hash_reservation()`). Debe aplicarse antes de desplegar
   `cv-process` actualizado; sin las RPC el procesamiento falla cerrado. Queda
   pendiente de aplicar en remoto.
10. `20261215100000_add_cv_candidate_merge.sql` (Bloque 4: fusión manual de
    fichas duplicadas). Añade `hr_candidates.merged_into_candidate_id/merged_at`,
    `cv_candidate_merges`, `hr_candidate_changes.merge_id`, triggers/FKs de
    protección, `cv_merge_sha256()`, las RPC `preview_cv_candidate_merge()` y
    `merge_cv_candidates()`, `delete_cv_documents_safe()` y
    `cleanup_cv_orphan_candidates()`, y adapta las RPC existentes. Debe aplicarse
    solo después de ejecutar y revisar el preflight de solo lectura siguiente, y
    antes de desplegar el frontend con el modal de fusión. Queda pendiente de
    aplicar en remoto.

### Preflight de solo lectura para fusión de fichas (Bloque 4)

Ejecutar **solo** con autorización explícita y únicamente sentencias `SELECT`
sobre una copia/sesión de lectura; no modifica datos ni debe ejecutarse en este
entorno sin acceso autorizado a producción. Si cualquier consulta devuelve filas
que impidan la migración, detenerse y revisar antes de aplicarla.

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
| `analysis_profile` | `jsonb` nullable, objeto con `schema_version = 'cv-profile-v2'` | `cv-process` la guarda junto a `analysis_result`; `assets/cloud.js` la selecciona y la ficha la usa si existe | El guardado falla si el CHECK no existe o no coincide; el frontend cae a la vista legacy si es nula |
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
- Ninguna migración del módulo añade índices.
- `attempt_id` se filtra solo después de `id` (clave primaria), por lo que no
  necesita un índice propio.
- `analysis_status`/`analysis_result` no se usan en filtros ni ordenaciones.

El código desplegado no requiere ningún índice nuevo. Los dos índices base son
suficientes para el patrón actual.

El límite de 1 MiB de `analysis_result` y la coherencia entre `status='completed'`
y la traza se validan en la aplicación; no hay un CHECK de tamaño ni una
restricción cruzada en la base. `attempt_id` tampoco es único: identifica el
intento y se compara junto con `id` y `status`. `cv-download` solo necesita
`id`, `storage_path` y `error_code`; hoy usa el selector compartido y por eso
también depende de `attempt_id`. Separar ese selector reduciría el acoplamiento,
pero no se cambió en esta fase.

Estado de estas dependencias:

- **Producción, confirmado por el operador:** `add_cv_analysis_persistence` está
  aplicada. No se verificó desde este equipo.
- **Producción, pendiente de verificar:** `attempt_id`, el contrato de
  `additional`, los CHECK de `analysis_*` y los índices efectivos.
- **`pruebas`:** las migraciones CV versionadas figuran registradas como aplicadas. La
  verificación de columnas y del contrato de `additional` consta en la
  documentación de la fase 10; no se reejecutó en esta revisión.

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
- La falta de índices no bloquea el flujo; solo afecta al rendimiento.

### Historial aplicado en `pruebas` y reconciliación pendiente

En el proyecto `pruebas` el historial remoto registra:

| Versión | Nombre |
|---|---|
| 20261214045931 | `bootstrap_portal_schema` |
| 20261214050219 | `fix_cv_documents_additional_object` |
| 20261214050222 | `add_cv_attempt_id` |
| 20261214050227 | `add_cv_analysis_persistence` |

Los archivos locales conservan otros prefijos (`20261212013000`,
`20261212020000`, `20261213100000`) y no existe un archivo local con la versión
`bootstrap_portal_schema`. **No renombrar, reparar ni reaplicar el historial
desde esta fase.** Antes de un `db push` futuro hay que:

1. Conservar el historial remoto como fuente de verdad de lo ya aplicado.
2. Crear un baseline local verificable para `bootstrap_portal_schema`.
3. Alinear nombres/checksums de las migraciones CV con las versiones remotas,
   con autorización y sin volver a ejecutar el SQL.
4. Usar `supabase migration repair` solo en una tarea autorizada y tras
   respaldo; no ejecutarlo ahora.

Mientras no se reconcilie, no usar `supabase db push` contra `pruebas`: podría
intentar reaplicar migraciones ya registradas. No hay evidencia de que este
historial esté aplicado en producción.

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

### Auditoría de `additional` antes de aplicar 20261212013000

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

### Privacidad de `analysis_result`

- `analysis_result` puede contener fragmentos literales de texto extraídos de CV
  reales y, por tanto, datos personales.
- El acceso queda restringido a los perfiles autorizados de RH mediante
  `cv_documents_select_hr`, `is_cv_hr_viewer()`/`is_cv_hr_admin()` y las
  funciones del módulo.
- Esos fragmentos no deben aparecer en logs, mensajes de error, URLs, telemetría
  ni herramientas de diagnóstico.
- Antes de procesar CV reales debe aprobarse una política de retención y
  eliminación de `analysis_result` y de los documentos originales.
- La eliminación del documento borra la fila de `cv_documents` y, con ella,
  `analysis_result`; el objeto de Storage se elimina antes que la fila.
- Mientras esa decisión siga pendiente, no se autoriza el uso con CV reales; las
  pruebas deben usar datos sintéticos.
- No se elimina ni altera la evidencia textual en esta fase; cualquier cambio de
  esquema o persistencia requiere aprobación separada.

Comprobaciones pendientes en el entorno de pruebas:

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
  entorno de pruebas.
- `CV_PROCESSING_PAUSED` debe estar definida explícitamente como `true` durante
  la preparación y las pruebas. Por diseño fail-closed, dejarla ausente equivale
  a tener la pausa activada; solo el valor explícito `false` la desactiva.
  Retirar la pausa requiere autorización expresa, migración aplicada y
  validación previa.
- `SUPABASE_*` las inyecta Supabase; no copiarlas al repositorio.
- No se identificaron otras variables para el módulo CV.

## 7. Entorno Supabase de pruebas

### Estado actual de `pruebas` (`qaipllwgoocfesloivgj`)

- Las migraciones CV versionadas figuran registradas como aplicadas.
- **No ejecutar SQL de migraciones, `supabase db push` ni
  `supabase migration repair`** en este proyecto.
- Existen dos perfiles sintéticos activos: uno RH (`hr`/`member`) y otro general
  (`general`/`member`).
- En `pruebas` las Edge Functions siguen sin desplegar y los secretos no están
  verificados. En producción ya están desplegadas (ver sección 1).

Para un entorno nuevo, decidir primero:

1. Proyecto separado y su `project-ref` de pruebas.
2. URL y claves de prueba (no las de producción).
3. `PORTAL_URL` del entorno de pruebas.
4. Cuenta/proveedor de IA para pruebas con **mocks**, sin activar IA real.
5. Ventana de mantenimiento y responsable de aplicar la migración.
6. Confirmación de que el bucket y las policies se crean con el esquema.
7. Criterio de limpieza de datos sintéticos.

Comprobaciones al identificar el proyecto:

- El `project-ref` no coincide con producción.
- La URL no es la de producción.
- La base está vacía o es desechable.
- `CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true`.
- No se reutilizan secretos de producción.

Orden mínimo para un entorno nuevo:

1. Crear/verificar proyecto de pruebas.
2. Aprovisionar el esquema base y `is_cv_hr()`.
3. Reconciliar el historial y contar con respaldo y autorización.
4. Aplicar migraciones CV en orden.
5. Verificar columnas/constraints.
6. Crear/verificar bucket y policies.
7. Configurar variables no secretas y secretos del entorno de pruebas.
8. Desplegar las cuatro funciones con JWT verificado.
9. Verificar los dos usuarios sintéticos y Auth/RLS/PostgREST/Storage.
10. Ejecutar pruebas de procesamiento simulado y UI.
11. Limpiar filas, objetos y usuarios sintéticos cuando se autorice.

En el `pruebas` actual, el esquema base y las migraciones ya están aplicados: no
repetir el paso 4. La reconciliación del historial (paso 3) sigue pendiente y no
se ejecuta en esta fase.

### 7.1 Crear el proyecto

- Crear un proyecto Supabase separado, nunca reutilizar producción.
- Anotar `project-ref`, URL y claves de prueba sin copiarlas al repositorio.
- Confirmar que la URL y el `project-ref` no coinciden con producción.
- Definir responsable, ventana y respaldo inicial.

### 7.2 Esquema base

- Partir de un snapshot/base aprobado que contenga las tablas y funciones
  existentes, incluida `public.is_cv_hr()`.
- Si el proyecto está realmente vacío, inicializarlo con el esquema base
  aprobado; `supabase/schema.sql` es la referencia final, no un historial de
  migraciones. No usarlo como sustituto automático de las migraciones CV.
- Verificar que existen `public.profiles`, `public.cv_documents`, `is_cv_hr()`,
  `auth.users` y el esquema `storage` gestionado por Supabase.
- No ejecutar `tests/sql/00_bootstrap.sql` en Supabase: es solo para PostgreSQL
  local.

### 7.3 Funciones y permisos

- Confirmar las firmas y permisos de `is_cv_hr_viewer()` y
  `is_cv_hr_admin()`: `SECURITY DEFINER`, `search_path=''`, ejecución solo para
  `authenticated`. `is_cv_hr()` se conserva como alias de compatibilidad de
  viewer.
- Confirmar que `anon` y `service_role` no ejecutan ninguna de las tres.
- Mantener `authenticated` con `SELECT` en `cv_documents`; las escrituras son de
  `service_role` desde las Edge Functions.
- No crear funciones `SECURITY DEFINER` adicionales fuera de las tres de
  autorización CV.

### 7.4 Bucket `hr-cvs`

- Confirmar bucket privado, límite de 10 MiB y MIME PDF/DOCX.
- Confirmar policy `hr_cvs_storage_read` con `is_cv_hr_viewer()`.
- Verificar que no existe listado público ni policy de escritura para
  `authenticated`.
- Probar ruta `<document_id>/<uuid>.<ext>` y URL firmada de 60 s.

### 7.5 Migraciones CV

**En `pruebas`:** las migraciones CV versionadas ya están registradas como
aplicadas. No ejecutar SQL de migraciones, `supabase db push` ni
`supabase migration repair`. La reconciliación del historial local/remoto sigue
pendiente.

**En un entorno nuevo:** aplicar solo después de:

1. Verificar el esquema base y `is_cv_hr()`.
2. Reconciliar el historial con las versiones reales.
3. Contar con respaldo/point-in-time recovery.
4. Tener autorización explícita para la ventana.

Secuencia local, en orden:

1. `20261212013000_fix_cv_documents_additional_object.sql`.
2. `20261212020000_add_cv_attempt_id.sql`.
3. `20261213100000_add_cv_analysis_persistence.sql`.
4. `20261214100000_add_cv_candidates_profiles.sql` (fase 4A).
5. `20261214120000_add_cv_profile_overrides_rpc.sql` (edición de perfiles y auditoría).
6. `20261214130000_fix_cv_profile_audit_effective_values.sql` (valores efectivos en auditoría).
7. `20261214140000_add_cv_replacement.sql` (reemplazo seguro del CV y limpieza del anterior).
8. `20261214150000_add_cv_hash_reservations.sql` (reserva atómica de duplicados por SHA-256).

Antes de la primera, ejecutar la consulta de auditoría de `additional` de la
sección 4. Aplicar en orden, sin automatización, y verificar después columnas,
CHECK, nulabilidad y filas antiguas. No reejecutar sobre `pruebas` ni producción.

### 7.6 Variables

- Configurar `PORTAL_URL` del entorno de pruebas.
- `CV_AI_ENABLED=false`.
- `CV_PROCESSING_PAUSED=true`; por fail-closed, ausente también pausa.
- No configurar claves de proveedores mientras la IA esté desactivada.
- Las claves `SUPABASE_*` las inyecta el proyecto de pruebas; no versionarlas.

### 7.7 Usuarios sintéticos

**En `pruebas` actual:** ya existen dos perfiles activos:

- RH: `department='hr'`, `role='member'`, `is_super_admin=false`.
- General: `department='general'`, `role='member'`.

No recrearlos ni modificarlos en esta fase. Verificar que siguen activos y sin
datos personales reales.

**En un entorno nuevo:**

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

### 7.8 Verificaciones de Auth, RLS, PostgREST y Storage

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

### 7.9 Limpieza del entorno de pruebas

En el `pruebas` actual, los dos perfiles sintéticos están activos y no deben
eliminarse mientras se usen para las pruebas funcionales. La limpieza solo se
hará con autorización expresa, al terminar la campaña:

- Eliminar objetos del bucket con las funciones/servicio autorizado.
- Eliminar filas `cv_documents` sintéticas.
- Eliminar usuarios Auth y perfiles sintéticos.
- Borrar datos temporales de Storage y comprobar que no queda ningún objeto
  huérfano.
- Conservar solo logs sanitizados de la ejecución.
- No reutilizar datos sintéticos en producción.

### 7.10 Frontend aislado de pruebas

El punto de entrada `index.test.html` no carga `assets/config.js`, no registra
Service Worker y no reutiliza cachés productivas.

```bash
cp assets/config.test.example.js assets/config.test.local.js
# editar solo la URL y la publishable key del proyecto de pruebas
node tools/serve-test.mjs
# abrir http://127.0.0.1:4173/
```

- `assets/config.test.local.js` está en `.gitignore`; nunca se versiona.
- La guarda `assets/test-config-guard.js` exige exactamente
  `https://qaipllwgoocfesloivgj.supabase.co`. `validateTestConfig` comprueba el
  formato y, para JWT antiguo, `role='anon'` y el `ref` declarado; ese
  `projectRefMatches` no verifica la firma. Después, `verifyTestProject` hace una
  petición de solo lectura al endpoint REST fijo del proyecto QA y exige 200 con
  contenido JSON. Para `sb_publishable_` la clave solo viaja en `apikey`; para el
  JWT clásico también en `Authorization`. Una clave de otro proyecto, una
  respuesta no JSON, un fallo de red o superar 10 s detienen el arranque.
  Rechaza claves
  arbitrarias, `service_role` y JWT de otro proyecto. La firma criptográfica del
  JWT la valida el servidor.
- Si falta la configuración, la conexión no se puede confirmar o el proyecto no
  coincide, el portal no carga y muestra un mensaje; no cae a producción.
- El servidor `tools/serve-test.mjs` escucha solo en `127.0.0.1`, sirve
  `index.test.html` y `assets/`, bloquea `assets/config.js`/`assets/pwa.js` y usa
  únicamente módulos nativos de Node.
- El frontend productivo `index.html` y `assets/config.js` no se modifican.

### 7.11 Proveedor determinista para pruebas (propuesta, no implementada)

- El pipeline Node ya se prueba con `MockStructuredProvider`, sin red.
- El registro desplegable solo admite OpenAI y DeepSeek; no se añadirá un mock
  al runtime productivo.
- Para probar la Edge Function completa en Supabase sin llamadas externas se
  necesitaría una variante de pruebas claramente aislada (por ejemplo, una
  función de pruebas desplegada solo en `pruebas` y protegida por una guarda de
  entorno no configurable desde el navegador).
- Esa variante no se implementa ni se despliega en esta fase; requeriría
  revisión de seguridad, un proyecto separado y datos exclusivamente sintéticos.
- Alternativa inmediata: mantener las pruebas Node con mock y dejar la prueba
  HTTP/Supabase pendiente hasta disponer de esa variante autorizada.

No usar producción como entorno de pruebas.

## 8. Procedimiento de despliegue (referencia)

### Orden seguro

1. Preparar y verificar un entorno Supabase aislado de pruebas.
2. Respaldar y verificar la base de datos de pruebas.
3. En un entorno nuevo, aplicar las migraciones del módulo CV en orden, incluidas
   `20261213100000_add_cv_analysis_persistence.sql`,
   `20261214100000_add_cv_candidates_profiles.sql`,
   `20261214120000_add_cv_profile_overrides_rpc.sql`,
   `20261214130000_fix_cv_profile_audit_effective_values.sql`,
   `20261214140000_add_cv_replacement.sql`,
   `20261214150000_add_cv_hash_reservations.sql` y
   `20261215100000_add_cv_candidate_merge.sql`, solo tras reconciliar el
   historial y con respaldo/autorización. En `pruebas` ya están registradas las
   dos primeras: no reaplicarlas; las de edición de perfiles, auditoría efectiva,
   reemplazo, reserva de hash y fusión de fichas quedan pendientes. El reemplazo,
   la reserva de hash y la fusión deben aplicarse antes de desplegar las
   funciones/frontend actualizados; la fusión requiere además el preflight de
   solo lectura de la sección 4.
4. Verificar columnas, políticas RLS, funciones y bucket requeridos.
5. Desplegar las Edge Functions correspondientes en el entorno de pruebas.
6. Verificar sus variables y secretos sin revelar valores.
7. Mantener `CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true`.
8. Publicar/probar el frontend únicamente cuando backend y esquema sean
   compatibles.
9. Ejecutar pruebas funcionales de extremo a extremo con datos sintéticos.

**El merge no es inocuo:** `main` alimenta GitHub Pages y fusionar publica el
frontend. En producción el backend CV ya está desplegado y la migración
`add_cv_analysis_persistence` ya está aplicada, pero la interfaz CV aún no se ha
publicado ni se han completado pruebas HTTP integrales. La fusión debe ser una
decisión explícita y no un paso de prueba. En `pruebas` el historial remoto
figura aplicado, pero el historial local/remoto sigue pendiente de reconciliación
y las Edge Functions no se han desplegado allí.

### Etapa A · Preparación

- [ ] Rama y commit aprobados; árbol limpio.
- [ ] `deno check`, `deno lint` y `deno fmt --check` aprobados.
- [ ] Pruebas locales backend/interfaz y pruebas SQL locales aprobadas.
- [ ] Respaldo/point-in-time recovery del entorno de pruebas.
- [ ] Migración revisada y orden confirmado; no ejecutar `db push` ni
      `migration repair` en `pruebas`.
- [ ] Variables y secretos del entorno de pruebas verificados.
- [ ] `CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true`.
- [ ] `verify_jwt=true` confirmado para las cuatro funciones.

### Etapa B · Base de datos

- [ ] En un entorno nuevo: aplicar migraciones en orden solo tras reconciliar el
      historial, con respaldo y autorización. En `pruebas` no reaplicar.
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
- [ ] Verificar `analysis_status`/`analysis_result` y sus CHECK en el entorno que
      se esté preparando; si ya consta verificado, no repetirlo.
- [ ] Verificar que las filas antiguas siguen con `NULL`.
- [ ] Verificar grants: `authenticated` solo `SELECT`.
- [ ] Verificar policy `cv_documents_select_hr` y RLS activa.
- [ ] Verificar que no se modificaron Storage, funciones ni permisos ajenos.

### Etapa C · Edge Functions

- [ ] Desplegar `cv-create`, `cv-process`, `cv-delete`, `cv-download`.
- [ ] Confirmar versión desplegada y `verify_jwt`.
- [ ] Probar 401 sin sesión, 403 sin RH, 503 con pausa/IA desactivada.
- [ ] Probar límites, UUID inválido, errores de extractor y `save_failed`.
- [ ] Confirmar que no se registran CV, evidencias ni URLs firmadas.

### Etapa D · Interfaz

- [ ] Cargar un CV sintético y recorrer subida, resultados e historial.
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
- **Datos:** restaurar desde el respaldo/point-in-time del entorno de pruebas.
  No restaurar producción desde pruebas.
- **Storage:** no borrar objetos sin comprobar la relación con filas y tumbas.

## 10. Validaciones locales realizadas

- `node --test "tests/cv/*.test.ts" "tests/cv/*.test.js"`: **410/410** (370
  backend + 40 interfaz).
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
  (sección 4). No se ejecutó SQL ni se consultó producción.
- No se ejecutaron Deno, PostgreSQL ni navegador: no disponibles en este equipo.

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
  limpia correcta); no se ejecutó en Supabase ni se aplicó la migración remota.
- No se ejecutaron Deno, navegador ni pruebas HTTP contra Supabase/producción.
- `CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true` permanecen sin cambios.

## 11. Observaciones pendientes

1. El frontend CV aún no se ha publicado ni validado en navegador; fusionar
   `main` lo publicaría en GitHub Pages.
2. No se han ejecutado pruebas HTTP integrales contra producción: 401/403,
   pausa (503), límites, extractor, Storage y revisión de logs reales.
3. `deno check`, `deno lint` y `deno fmt --check` siguen pendientes porque Deno no
   está disponible.
4. `tests/sql/76`, `tests/sql/77`, `tests/sql/78`, `tests/sql/79` y las pruebas
   SQL base no se ejecutaron: PostgreSQL/`psql` no están disponibles. No se
   ejecutan contra Supabase. Las pruebas Node de los Bloques 2 y 3
   (`tests/cv/replacement.test.ts`, `tests/cv/replacement-static.test.ts`,
   `tests/cv/hash-reservation.test.ts` y
   `tests/cv/hash-reservation-static.test.ts`) tampoco se ejecutaron en esta
   revisión.
5. La UI no se ha validado en navegador (responsive, modo oscuro, teclado).
6. `CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true` deben permanecer así.
   Activar IA o retirar la pausa exige autorización expresa, esquema verificado
   (sección 4) y pruebas con documentos sintéticos.
7. La reconciliación del historial de migraciones de `pruebas` sigue pendiente;
   no ejecutar `db push` ni `migration repair`.
8. La verificación del bucket `hr-cvs`, sus policies y las URLs firmadas contra un
   proyecto real sigue pendiente en `pruebas`; en producción no se ha probado el
   flujo completo de extremo a extremo.
9. Confirmar en producción, con la comprobación de solo lectura de la sección 4,
   que existen `attempt_id`, `analysis_status`, `analysis_result`, `candidate_id`,
   `file_sha256`, `analysis_profile`, `hr_candidates`, `hr_candidate_changes`,
   `cv_hash_reservations`, `is_cv_hr_viewer()`/`is_cv_hr_admin()`, el contrato
   objeto de `additional` y los CHECK/índices esperados. Sin esa confirmación no
   se debe habilitar el procesamiento.
10. Probar en un navegador real que el cliente Supabase vendorizado acepta la
    publishable key del proyecto QA y completa el login; la guarda solo confirma
    que la clave es aceptada por el gateway.
11. La fase 4A no implementa fusión/actualización de candidatos ni eliminación
    integral de `hr_candidates`; quedan pendientes. La edición de perfiles por
    RH y su auditoría sí están implementadas en la UI y en la RPC
    `public.update_cv_candidate_profile(uuid, jsonb)`; falta aplicar en remoto
    `supabase/migrations/20261214120000_add_cv_profile_overrides_rpc.sql` y
    `supabase/migrations/20261214130000_fix_cv_profile_audit_effective_values.sql`
    antes de habilitar la edición. El Bloque 2 implementa el reemplazo seguro
    del CV de un candidato existente en la misma ficha:
    `20261214140000_add_cv_replacement.sql` añade `current_document_id`,
    `replaces_document_id`, el índice único de reemplazo activo, el trigger de
    protección y las RPC `prepare_cv_replacement()`/`promote_cv_replacement()`
    (solo `service_role`); el documento anterior se conserva hasta validar y
    activar el nuevo, y si falla la limpieza del anterior el nuevo sigue vigente
    y la tumba se completa desde Historial con `cv-delete`. Falta aplicar esa
    migración antes de desplegar las funciones y el frontend actualizados. No se
    ejecutaron pruebas locales ni SQL en esta revisión. Los campos
    que el contrato de hechos no expone de forma segura (edad, tipo de
    experiencia, estado de formación, movilidad, licencia, expectativa salarial)
    permanecen en `null`. La ficha y el resumen seguro usan `profile_value`
    (`string` o `null`) solo en campos genéricos que necesiten traducción; si es
    `null`, falta o el campo es protegido, usan `value` literal. Nombres
    propios, empresas, instituciones, fechas, certificaciones,
    productos/tecnologías y denominaciones oficiales se conservan siempre
    literales desde `value`.
    El Bloque 3 sustituye la comprobación best-effort `findCompletedHash()` por
    una reserva atómica en `cv_hash_reservations`, adquirida con
    `acquire_cv_hash_reservation()`, autorizada justo antes de la IA con
    `authorize_cv_ai_processing()` (que bloquea documento y reserva en una sola
    transacción y valida propietario, intento y hash) y finalizada/liberada por
    el trigger `sync_cv_document_hash_reservation()`. La migración
    `20261214150000_add_cv_hash_reservations.sql` queda pendiente de aplicar en
    remoto; sin ella `cv-process` falla cerrado al no poder reservar o autorizar
    el hash. La reserva no añade un índice único sobre
    `cv_documents.file_sha256` y conserva los documentos históricos sin hash, los
    errores reintentables y los reemplazos. La prueba SQL local
    `tests/sql/79_cv_hash_reservation.sql` requiere `dblink` y no se ejecutó en
    este entorno; incluye los casos A–D de autorización y carreras concurrentes
    entre recuperación y autorización. La limpieza de fichas en
    `deleteDocumentRows()` y en el rollback
    de `insertDocuments()` borra solo candidatos sin documento asociado, verifica
    errores y filas borradas de Supabase, registra
    `candidate_cleanup_failed`/`document_cleanup_failed` con etapa, conteos y
    código, y no informa éxito si queda alguna ficha huérfana o sin verificar.
12. El Bloque 4 implementa en local la fusión manual de fichas duplicadas
    (`20261215100000_add_cv_candidate_merge.sql`, frontend/modal, pruebas y
    documentación). La migración **no se ha aplicado** en `pruebas` ni en
    producción; antes de hacerlo debe ejecutarse el preflight de solo lectura de
    la sección 4 con autorización expresa, y no debe desplegarse el frontend de
    fusión hasta que el esquema y las RPC estén aplicados. La prueba SQL
    `tests/sql/80_cv_candidate_merge.sql` requiere PostgreSQL local y `dblink` y no
    se ejecuta contra Supabase. `CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true`
    siguen vigentes.

## 12. Decisión

**Listo para revisión y Pull Request; no listo para uso con CV reales.** El
backend de producción está desplegado con la IA desactivada y la pausa activa; el
frontend sigue pendiente de publicación y las validaciones de la sección 11 no se
han completado. La fusión de fichas del Bloque 4 queda implementada y probada
solo en local; su migración y preflight remotos siguen pendientes de autorización.
No se autoriza activar IA, retirar la pausa ni procesar CV reales.
