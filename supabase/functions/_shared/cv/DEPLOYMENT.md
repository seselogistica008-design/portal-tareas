# Resumir CVs · preparación de despliegue (fase 9)

Documento operativo para llevar el módulo CV a un **entorno de pruebas**.
No autoriza por sí mismo cambios en Supabase, producción ni despliegues.

## 1. Estado y decisión

- Base de código: fase 8, commit `0ab8e02973fb987a89fc6cccca81a0c750261202`.
- Migración de fase 6: **pendiente de aplicar**.
- Deno, Supabase CLI, PostgreSQL/`psql` y navegador automatizado: no disponibles
  en el entorno usado para preparar esta guía.
- Decisión: **LISTO CON OBSERVACIONES para un entorno de pruebas**, nunca para
  producción todavía. Las observaciones bloqueantes están en la sección 11.

## 2. Funciones y responsabilidades

| Función | Autenticación | Escritura | Dependencias externas |
|---|---|---|---|
| `cv-create` | JWT + `is_cv_hr()` | filas `pending` + URLs de subida | Storage, `service_role` |
| `cv-process` | JWT + `is_cv_hr()`, después pausa/IA | `cv_documents` | Storage, proveedor estructurado, `service_role` |
| `cv-delete` | JWT + `is_cv_hr()` | tumba y purga | Storage, `service_role` |
| `cv-download` | JWT + `is_cv_hr()` | ninguna | Storage, `service_role` |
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

No ejecutar `schema.sql` sobre una base existente como sustituto de migraciones.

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

## 5. Auditoría de Storage

- Bucket: `hr-cvs`, privado (`public = false`).
- Límite: 10 MiB.
- MIME: `application/pdf` y DOCX de WordprocessingML.
- Ruta: `<document_id>/<uuid>.(pdf|docx)` generada por el servidor.
- Subida: URL firmada de 2 h; el navegador no elige ruta.
- Lectura: URL firmada de 60 s; la policy `hr_cvs_storage_read` exige
  `bucket_id='hr-cvs'` y `is_cv_hr()`.
- Eliminación: primero Storage y después la fila; una tumba permite reintentar.
- Un fallo de Storage deja la fila en estado de error/tumba, no completada.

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
  la preparación y las pruebas. Dejarla ausente equivale a no tener la pausa
  activada. Retirar la pausa requiere autorización expresa, migración aplicada y
  validación previa.
- `SUPABASE_*` las inyecta Supabase; no copiarlas al repositorio.
- No se identificaron otras variables para el módulo CV.

## 7. Entorno Supabase de pruebas

Requisitos que deben decidirse antes de crearlo:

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

Orden mínimo:

1. Crear/verificar proyecto de pruebas.
2. Aplicar migraciones en orden.
3. Verificar columnas/constraints.
4. Crear/verificar bucket y policies.
5. Configurar variables no secretas y secretos del entorno de pruebas.
6. Desplegar las cuatro funciones con JWT verificado.
7. Ejecutar pruebas de autenticación, Storage, procesamiento simulado y UI.
8. Limpiar filas, objetos y usuarios sintéticos.

No usar producción como entorno de pruebas.

## 8. Procedimiento de despliegue (no ejecutado)

### Etapa A · Preparación

- [ ] Rama y commit aprobados; árbol limpio.
- [ ] `deno check`, `deno lint` y `deno fmt --check` aprobados.
- [ ] 394 pruebas locales y pruebas SQL locales aprobadas.
- [ ] Respaldo/point-in-time recovery del entorno de pruebas.
- [ ] Migración revisada y orden confirmado.
- [ ] Variables y secretos del entorno de pruebas verificados.
- [ ] `CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true`.
- [ ] `verify_jwt=true` confirmado para las cuatro funciones.

### Etapa B · Base de datos

- [ ] Aplicar migraciones en orden en el entorno de pruebas.
- [ ] Verificar `analysis_status`/`analysis_result` y sus CHECK.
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

- `node --test` del módulo: **394/394** en fase 8.
- `node --check` de archivos JS modificados en fases anteriores.
- `git diff --check`.
- Auditoría estática de RLS, grants, migración, Storage, variables y logs.
- No se ejecutaron Deno, PostgreSQL, Supabase ni navegador.

## 11. Observaciones bloqueantes para producción

1. Aplicar y verificar la migración **antes** de desplegar `cv-process`.
2. Ejecutar `deno check`/lint con Deno real.
3. Ejecutar `tests/sql/76` y las pruebas SQL base en PostgreSQL local.
4. Validar bucket, policy y URLs firmadas en un proyecto de pruebas.
5. Validar la UI en navegador, responsive, modo oscuro y teclado.
6. Confirmar `verify_jwt=true` en el despliegue (no hay `config.toml` en el repo).
7. Confirmar que `CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true` están
   configuradas en el entorno de pruebas.

## 12. Decisión

**LISTO CON OBSERVACIONES para entorno de pruebas.** No listo para producción
hasta completar las observaciones bloqueantes y obtener autorización expresa.
