# Fusión manual de fichas de candidatos · diseño definitivo

**Estado:** aprobada e integrada en `main` mediante el PR #46
(`73def869475554b45b2da17df1bd5dc556974ba5`); migración aplicada en Supabase el 2026-12-15.

- Rama de desarrollo original: `opencode/cv-candidate-merge`
- Base original: `3c40758e22a0ed65c1a1ee2ec148cad4c5a167268` (`main`)
- Implementación integrada: migración `20261215045613_add_cv_candidate_merge.sql`,
  `schema.sql`, `data.ts`, frontend, pruebas SQL/Node y documentación.
- El proyecto QA fue eliminado. La migración y las Edge Functions CV están aplicadas/desplegadas en el proyecto autorizado; GitHub Pages publicó el frontend. No se ha activado IA ni procesado CV reales. Los límites operativos actuales están documentados en `DEPLOYMENT.md`.

---

## 1. Decisiones aprobadas e incorporadas

### A. Perfil canónico

- `hr_candidates.current_document_id` es la fuente canónica del perfil efectivo.
- `profile_overrides` se aplica exclusivamente al documento vigente.
- Los documentos históricos conservan su `analysis_profile` y su vista original; no reciben los overrides de la ficha.
- La UI no editará el perfil desde documentos históricos.
- Si no hay un documento vigente elegible y existen overrides que reconciliar, la fusión aborta con un error explícito.
- Ningún campo se sobrescribe sin una decisión registrada.

### B. Bloqueo de operaciones

La fusión se aborta sin modificar datos si cualquiera de las fichas tiene:

- reemplazos `pending` o `processing`;
- documentos `pending` o `processing`;
- documentos con `delete_pending` o `delete_pending_upload`;
- reservas SHA-256 en estado `processing`;
- cualquier operación de subida, reemplazo o eliminación incompatible.

Las reservas se consideran activas por su **estado y propietario**, no por `expires_at`. Una reserva `processing` bloquea aunque su fecha ya haya pasado. No se usa la expiración como criterio único.

### C. Autorización

- RPC `SECURITY DEFINER` con `search_path=''`.
- `EXECUTE` únicamente para `authenticated`.
- Validación interna obligatoria:
  - `auth.uid()` no nulo;
  - perfil activo;
  - `department='hr'`;
  - `role='admin'`;
  - `is_super_admin=false`.
- La comprobación se apoya en `public.is_cv_hr_admin()` y no confía en la interfaz.
- Sin `INSERT`/`UPDATE`/`DELETE` directos para `authenticated`.
- La vista previa también exige administrador RH.

### D. Auditoría

- `hr_candidate_changes` de origen y destino se conservan intactos.
- Los registros históricos de origen **no se reasignan** al destino.
- Se crea un evento independiente en `cv_candidate_merges`.
- Los cambios nuevos derivados de la fusión se vinculan con `merge_id`.
- La ficha de origen se conserva como registro persistente marcado como fusionada.
- La UI muestra la procedencia de los cambios de origen.

### E. Protección de limpieza

- `deleteOrphanCandidates` y cualquier limpieza equivalente no eliminan:
  - fichas fusionadas (`merged_into_candidate_id IS NOT NULL`);
  - fichas referenciadas por `cv_candidate_merges` como origen o destino;
  - fichas con auditoría protegida.
- Se añade una protección en base de datos para impedir borrados accidentales de fichas con trazabilidad de fusión.

---

## 2. Revisión adicional obligatoria

### 2.1 Índice único parcial de `current_document_id`

**Decisión:** es viable y recomendable, con preflight previo.

Diseño:

```sql
create unique index if not exists hr_candidates_current_document_unique_idx
  on public.hr_candidates(current_document_id)
  where current_document_id is not null;
```

Los flujos actuales son compatibles:

- `cv-create` inserta la ficha, inserta su documento y después fija `current_document_id`; no hay dos fichas apuntando al mismo documento.
- `promote_cv_replacement` mueve el puntero dentro de la misma ficha.
- El backfill crea una ficha por documento y le asigna su propio documento.
- La fusión debe limpiar el puntero de origen antes de asignar el documento elegido al destino.

Antes de crearla hay que ejecutar estas consultas de solo lectura:

```sql
-- Un documento no puede ser vigente de dos fichas.
select current_document_id, count(*) as fichas
from public.hr_candidates
where current_document_id is not null
group by current_document_id
having count(*) > 1;

-- El vigente debe pertenecer a la ficha.
select c.id as candidate_id, c.current_document_id, d.candidate_id as document_candidate
from public.hr_candidates c
join public.cv_documents d on d.id = c.current_document_id
where d.candidate_id is distinct from c.id;

-- El vigente no debe ser nulo cuando la ficha tiene documentos.
select c.id, count(d.id) as documentos
from public.hr_candidates c
join public.cv_documents d on d.candidate_id = c.id
where c.current_document_id is null
group by c.id;
```

Si hay duplicados o punteros inconsistentes, la migración debe detenerse y resolverse manualmente. No se corregirán datos automáticamente.

### 2.2 Datos actuales que podrían violar el índice

No se puede afirmar sin consultar producción. El diseño exige ejecutar el preflight anterior antes de crear el índice. No se declara compatible con datos no verificados.

Si el preflight devuelve filas:

- no crear el índice en esa migración;
- no borrar ni reasignar datos automáticamente;
- documentar las fichas afectadas y resolverlas con una tarea autorizada.

### 2.3 Trigger `cv_documents_updated_at` y reservas SHA-256

`cv_documents_updated_at` es un trigger `BEFORE UPDATE` que ajusta `updated_at`. Reasignar `candidate_id` lo dispara, por lo que todos los documentos movidos cambian su `updated_at`.

Efectos:

- `sync_cv_document_hash_reservation` se ejecuta en el mismo `UPDATE`, pero solo reacciona a cambios de `status`, `attempt_id`, `error_code` o `file_sha256`; cambiar solo `candidate_id` no modifica la reserva.
- Una reserva `processing` no se toca por el movimiento, pero `acquire_cv_hash_reservation` usa `updated_at` del documento propietario para decidir si sigue vigente. Por eso la fusión **bloquea cualquier documento `processing` y cualquier reserva `processing`**. No se permite que un movimiento refresque artificialmente un lease.
- Las reservas `completed` no usan `expires_at` ni `updated_at` para autorizar IA; no se ven afectadas.
- El cambio de `updated_at` es metadato de auditoría; no altera `analysis_profile`, `analysis_result`, `status`, Storage ni `replaces_document_id`.

No se desactiva el trigger durante la fusión. Hacerlo afectaría a toda la tabla y a otras operaciones concurrentes. El evento de fusión registra el movimiento y los documentos afectados.

### 2.4 Conservación de `replaces_document_id` y cadenas

La fusión mueve todos los documentos de origen al destino y **no modifica `replaces_document_id`**. Las cadenas se conservan porque ambos extremos quedan en la misma ficha destino.

Validaciones previas:

- todo `replaces_document_id` de los documentos de origen/destino debe apuntar a un documento dentro de la unión de ambas fichas;
- no debe haber ciclos en la cadena de reemplazos;
- no debe existir un reemplazo activo (`pending`/`processing`) en ninguna de las fichas;
- los reemplazos históricos (`completed`/`error` no tumba) se conservan tal cual.

Si una referencia apunta fuera de la unión o hay un ciclo, la fusión aborta con `merge_invalid_replacement_chain`; no se repara ni se borra nada.

El índice único de reemplazo activo no colisiona porque la fusión bloquea los reemplazos activos. Los reemplazos históricos no forman parte de ese índice.

### 2.5 Conservación de análisis y procedencia de documentos históricos

La fusión solo modifica `cv_documents.candidate_id` (y el `updated_at` que ajusta el trigger). No modifica:

- `storage_path`, `original_file_name`, `mime_type`, `size_bytes`;
- `status`, `attempts`, `attempt_id`, `error_code`;
- `file_sha256`;
- `analysis_profile`, `analysis_result`, `analysis_status`;
- `replaces_document_id`;
- objetos de Storage.

Procedencia:

- `cv_candidate_merges.documents` registra, por documento movido: id, ficha anterior, estado, si era vigente, su `replaces_document_id` y si queda vigente después.
- La ficha de origen se conserva con `merged_into_candidate_id`, `merged_at` y sus `hr_candidate_changes`.
- Los documentos históricos conservan su análisis original y no reciben overrides de la ficha.

### 2.6 Estados de ficha e historial combinado en la UI

Estados derivados de `hr_candidates` y `cv_candidate_merges` (no se guardan como un enum nuevo):

- **Ficha original:** ficha activa sin eventos de fusión como origen ni como destino. Es una ficha activa no absorbente.
- **Ficha absorbente:** ficha activa (`merged_into_candidate_id IS NULL`) con al menos un evento como `target_candidate_id` y ninguno como `source_candidate_id`. Puede seguir absorbiendo y después convertirse en origen una vez.
- **Ficha terminal/fusionada:** ficha con `merged_into_candidate_id IS NOT NULL` y evento como `source_candidate_id`. No se puede editar, reemplazar, fusionar ni recibir documentos.
- **Ficha raíz actual:** ficha activa a la que se llega siguiendo `merged_into` desde una ficha dada. Puede ser original o absorbente.

Ejemplo `A → B → C`:

- A fue original, luego absorbida/fusionada en B: estado terminal.
- B fue original, luego absorbente de A y después terminal al fusionarse en C.
- C es la raíz actual y absorbente (recibió B, que a su vez contenía A).
- La UI muestra A y B como “Fusionada en …”, C como “Ficha raíz actual” y, si aplica, “Absorbente de N fichas”.

Resolución de la raíz:

- Se sigue `merged_into_candidate_id` con una CTE recursiva que arrastra el camino de ids (`path`) y un límite de profundidad.
- Al llegar a `merged_into IS NULL`, esa ficha es la raíz actual.
- Si se detecta un ciclo, una referencia a una ficha inexistente, una ficha terminal sin evento o un evento sin ficha terminal, la UI muestra “cadena de fusión inconsistente” y **deshabilita** edición, reemplazo y nuevas fusiones; no adivina ni repara datos.
- La base de datos impide crear esas inconsistencias; la UI solo las detecta como protección de lectura.

Historial combinado sin duplicados:

- Los cambios históricos de A permanecen con `candidate_id = A`; los de B con `candidate_id = B`; los de C con `candidate_id = C`. No se copian, reasignan ni reescriben.
- Para consultar C se obtiene la cadena completa C ← B ← A; se consultan los cambios de todos los ids de la cadena una sola vez (`WHERE candidate_id = ANY(ids)`) y se deduplican por `hr_candidate_changes.id` (nunca por campo/fecha, para no colapsar cambios legítimos repetidos).
- Cada fila muestra:
  - ficha de procedencia (“A”, “B” o “C”) y su estado (“fusionada en B”, “raíz actual”);
  - usuario, fecha y campo;
  - etiqueta “Cambio histórico de A/B” cuando corresponda;
  - si la fila tiene `merge_id`, etiqueta “Generado por fusión” y vínculo al evento.
- Los eventos `cv_candidate_merges` se muestran como línea de tiempo separada: `A → B` y `B → C`, con actor, fecha, decisiones y documentos movidos.
- La procedencia de documentos se reconstruye con los eventos de la cadena; no se duplica un documento por aparecer en dos eventos: se muestra una cadena de origen (“A → B → C”) por documento.
- No se muestran dos veces los mismos cambios: una fila de `hr_candidate_changes` pertenece a un único `candidate_id` y se incluye una sola vez en la consulta de la cadena.

### 2.7 Competencia entre `cv-delete`, limpieza y fusión

- `cv-delete` actualiza el documento con `markDeleting` y después elimina Storage/fila; no mantiene una transacción abierta entre pasos.
- El borrado de una fila de `cv_documents` que sea vigente dispara `ON DELETE SET NULL` sobre `hr_candidates`; no se puede borrar la fila sin bloquear antes la ficha. Se usará una RPC de borrado segura con el orden global de 4.8.
- La fusión bloquea fichas y documentos; si `cv-delete` ya dejó una tumba, la fusión la detecta después del bloqueo y aborta.
- Si la fusión obtiene los bloqueos primero, `cv-delete` espera; después de la fusión puede continuar sobre el documento ya movido. La fusión ya terminó y no se pierde nada.
- La limpieza de fichas huérfanas no debe ejecutarse sobre fichas fusionadas ni sobre fichas referenciadas por eventos. Se implementará una comprobación previa y una protección `BEFORE DELETE` en base de datos.
- Para evitar carreras entre limpieza y fusión, la limpieza de huérfanas se hará en una RPC transaccional con bloqueo ordenado de fichas o en un flujo que:
  1. bloquee las fichas candidatas en orden de id;
  2. compruebe de nuevo que no tienen documentos;
  3. compruebe que no son origen/destino de ninguna fusión;
  4. compruebe que no tienen `hr_candidate_changes`;
  5. elimine solo las que cumplan todo.

No se permite que `deleteOrphanCandidates` elimine una ficha con `hr_candidate_changes` históricos.

### 2.8 Otras RPC que deben rechazar fichas fusionadas

- `update_cv_candidate_profile`: rechaza fichas ya fusionadas.
- `prepare_cv_replacement`: rechaza fichas ya fusionadas.
- `promote_cv_replacement`: rechaza fichas ya fusionadas.
- `merge_cv_candidates`: rechaza origen o destino ya fusionados y exige destino activo.
- `preview_cv_candidate_merge`: solo fichas activas.
- `cv-create`, `cv-process`, `cv-download` y `cv-delete` operan por documento; no necesitan un parámetro de candidato, pero los documentos de una ficha fusionada ya pertenecen al destino.

---

## 3. Riesgos adicionales encontrados

1. **Perfil base ambiguo en datos existentes.** `update_cv_candidate_profile` elige el `analysis_profile` más reciente, no el vigente. La fusión debe usar el vigente y conviene corregir esa función para que el historial de perfiles sea consistente. *Mitigado en `20261215045613_add_cv_candidate_merge.sql`: la RPC prioriza el `analysis_profile` del documento vigente; solo usa el más reciente como respaldo cuando no hay vigente.*

2. **Overrides indexados fuera de rango.** Un override `experience.3.company` puede existir aunque el perfil base tenga menos entradas. La validación actual no comprueba la longitud del array. La fusión debe validar que las claves finales sean aplicables al perfil del documento vigente. *Mitigado en `20261215045613_add_cv_candidate_merge.sql`: `update_cv_candidate_profile` rechaza claves indexadas fuera de rango o con índices no canónicos respecto al perfil base, y la fusión mantiene su propia validación.*

3. **Fichas sin documento vigente.**  
   El índice único parcial permite `NULL`; la fusión debe exigir un vigente elegible si hay overrides. La UI debe mostrar el bloqueo.

4. **Documentos históricos sin `analysis_profile`.**  
   Son válidos; no deben impedir la fusión si el documento vigente elegido sí tiene perfil. Si no lo tiene y hay overrides, se aborta.

5. **Reemplazos históricos con referencias cruzadas.**  
   La FK actual no exige que `replaces_document_id` pertenezca a la misma ficha. La fusión debe validar la cadena antes de mover.

6. **Doble fusión y cadenas.**  
   El origen se conserva y `merged_into_candidate_id` no nulo impide reutilizarlo. El destino debe estar activo; una ficha ya fusionada no puede ser destino. Esto evita ciclos, pero obliga a resolver la ficha raíz en la UI.

7. **Limpieza de huérfanas.**  
   La ficha origen queda vacía por diseño; sin la nueva protección, `deleteOrphanCandidates` podría borrarla y perder auditoría. Debe excluirse también cualquier ficha que sea destino de una fusión y se quede sin documentos.

8. **Storage y borrado.**  
   La fusión no elimina objetos. La limpieza posterior de reemplazos o eliminaciones sigue usando las tumbas existentes; no se acelera ni se borra Storage durante la fusión.

9. **Duplicados de hash.**  
   Dos documentos completados con el mismo SHA-256 pueden quedar en la ficha destino. La fusión no los deduplica ni borra; solo preserva ambos.

10. **UI document-centric.**  
    La interfaz actual muestra tarjetas por documento y aplica overrides de la ficha a todos. La fusión exige que el override de ficha se aplique solo al documento vigente y que los históricos muestren su análisis original.

11. **Deadlocks por orden inverso.**  
    `promote_cv_replacement` bloquea actualmente documento nuevo → documento antiguo; `cv-delete` borra la fila y la FK `ON DELETE SET NULL` puede bloquear la ficha después del documento; `merge` bloquea fichas → documentos. Sin un orden global y una RPC de borrado segura, dos operaciones pueden formar un ciclo.

12. **Cadenas de fusión y procedencia.**  
    Una cadena `A → B → C` es válida si B sigue activa cuando se fusiona en C. Hay que impedir que A/B se reutilicen, resolver la raíz C en lectura y reconstruir la procedencia de A mediante los eventos, sin mover sus cambios ni reescribir eventos anteriores.

13. **Protección de limpieza solo en frontend.**  
    Si `deleteOrphanCandidates` o el frontend evitan borrar fichas fusionadas pero PostgreSQL lo permite, una llamada service_role o un flujo futuro puede perder la auditoría. La protección debe estar en triggers/FKs de base de datos.

14. **`p_expected` insuficiente.**  
    Comparar solo listas de ids no detecta cambios de estado, hashes de perfil/análisis, reservas o reemplazos. La vista previa debe invalidarse ante cualquier cambio relevante y la RPC debe rechazar un `p_expected` parcial.

15. **Decisiones de overrides ambiguas.**  
    Si `p_override_decisions` no define tipos, campos permitidos y comportamiento ante ausencia de decisión, la RPC podría ignorar conflictos o aceptar valores fuera de contrato. El contrato debe ser cerrado y rechazar cualquier ambigüedad.

16. **Dependencia de `pgcrypto` y esquema de extensión.**  
    `schema.sql` declara `pgcrypto`, pero en Supabase puede estar en `extensions` o en `public`. La función de hash debe resolver el esquema real y fallar explícitamente si falta; no se acepta fallback a MD5.

17. **Consistencia terminal/evento.**  
    Si un trigger exigiera el evento antes de marcar la ficha como terminal, el orden actual fallaría. La garantía debe ser diferida al `COMMIT` y probarse con inserciones/updates incompletos que deben hacer rollback.

18. **Historial combinado de cadenas.**  
    Consultar cambios de varias fichas puede duplicar filas si se hace por partes o se agrupa por campo/fecha. La UI debe consultar por ids únicos y deduplicar por `hr_candidate_changes.id`; una cadena inconsistente debe bloquear acciones, no repararse sola.

---

## 4. Diseño SQL/RPC definitivo

### 4.1 Columnas y tablas nuevas

```sql
alter table public.hr_candidates
  add column if not exists merged_into_candidate_id uuid
    references public.hr_candidates(id) on delete restrict,
  add column if not exists merged_at timestamptz;

alter table public.hr_candidates
  add constraint hr_candidates_merge_not_self
    check (merged_into_candidate_id is null or merged_into_candidate_id <> id),
  add constraint hr_candidates_merge_state
    check ((merged_into_candidate_id is null) = (merged_at is null));
```

Se añadirá, tras el preflight:

```sql
create unique index if not exists hr_candidates_current_document_unique_idx
  on public.hr_candidates(current_document_id)
  where current_document_id is not null;
```

Evento de fusión:

```sql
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
  constraint cv_candidate_merges_documents_array
    check (jsonb_typeof(documents) = 'array'),
  constraint cv_candidate_merges_decisions_object
    check (jsonb_typeof(decisions) = 'object')
);
```

`documents` contiene por cada documento movido:

```json
{
  "document_id": "...",
  "previous_candidate_id": "...",
  "status": "completed",
  "was_current": true,
  "replaces_document_id": null,
  "is_current_after": false
}
```

`decisions` contiene:

```json
{
  "current_document_id": "...",
  "base_candidate_id": "...",
  "override_decisions": {
    "candidate.email": "target",
    "experience.0.company": {"value": "ACME"}
  }
}
```

Auditoría:

```sql
alter table public.hr_candidate_changes
  add column if not exists merge_id uuid
    references public.cv_candidate_merges(id) on delete restrict;

create index if not exists hr_candidate_changes_merge_idx
  on public.hr_candidate_changes(merge_id)
  where merge_id is not null;
```

### 4.2 Invariantes y protecciones en PostgreSQL

La protección es de base de datos; el frontend y `deleteOrphanCandidates` son capas adicionales, no la fuente de verdad.

- Trigger `BEFORE DELETE` en `hr_candidates`: impide borrar una ficha si:
  - `old.merged_into_candidate_id IS NOT NULL`;
  - existe un evento en `cv_candidate_merges` con `source_candidate_id = old.id` o `target_candidate_id = old.id`;
  - existen filas en `hr_candidate_changes` con `candidate_id = old.id`.
- FK `ON DELETE RESTRICT` de `cv_candidate_merges.source_candidate_id` y `target_candidate_id`.
- **Consistencia diferida entre estado terminal y evento:** ningún trigger `BEFORE` exige que el evento exista antes de marcar `merged_into`. La coherencia se garantiza con `CONSTRAINT TRIGGER ... DEFERRABLE INITIALLY DEFERRED`:
  - trigger sobre `hr_candidates` (`AFTER INSERT OR UPDATE`): al finalizar la transacción, toda ficha con `merged_into_candidate_id IS NOT NULL` debe tener exactamente un evento en `cv_candidate_merges` con `source_candidate_id = id`, `target_candidate_id = merged_into_candidate_id` y `merged_at` igual al de la ficha; toda ficha con `merged_into IS NULL` no debe tener eventos como `source_candidate_id`.
  - trigger sobre `cv_candidate_merges` (`AFTER INSERT OR UPDATE`): todo evento debe corresponder a una ficha origen con `merged_into = target` y `merged_at` coincidente.
  - `cv_candidate_merges` es append-only: un `BEFORE UPDATE OR DELETE` rechaza modificaciones y eliminaciones; `PUBLIC`, `anon`, `authenticated` y `service_role` no tienen escritura directa (solo `SELECT` para `authenticated` con RLS de RH).
  - Si falta el evento o no coincide, el trigger diferido falla en el `COMMIT` y provoca rollback completo. Nunca puede quedar una ficha terminal sin evento, ni un evento huérfano.
  - El `BEFORE UPDATE` de `hr_candidates` valida destino activo, ausencia de ciclo, ausencia de evento previo como origen y transición de estado; no exige el evento en ese instante, para permitir el orden “marcar terminal → insertar evento”.
- Trigger `BEFORE UPDATE` en `hr_candidates`:
  - una ficha terminal no puede cambiar `merged_into_candidate_id`, `merged_at`, `profile_overrides` ni `current_document_id`;
  - el origen debe estar activo y no tener ya un evento como `source_candidate_id`;
  - el destino de una fusión debe existir, ser distinto y estar activo (`merged_into_candidate_id IS NULL`);
  - se rechazan ciclos recorriendo la cadena `merged_into` del destino;
  - una ficha terminal no puede tener `current_document_id`.
- Trigger de validación de `current_document_id`:
  - si no es nulo, el documento debe existir y tener `candidate_id = hr_candidates.id`.
- Trigger sobre `cv_documents` (INSERT/UPDATE): rechaza `candidate_id` de una ficha con `merged_into_candidate_id IS NOT NULL`.
- `update_cv_candidate_profile`, `prepare_cv_replacement` y `promote_cv_replacement` rechazan fichas fusionadas.
- La limpieza de huérfanas se realiza mediante RPC transaccional y, además, el trigger `BEFORE DELETE` impide cualquier borrado no autorizado.
- Los documentos no se borran ni se mueven a Storage en la fusión.

### 4.3 `preview_cv_candidate_merge`

```sql
public.preview_cv_candidate_merge(
  p_source_candidate_id uuid,
  p_target_candidate_id uuid
) returns jsonb
```

Comportamiento:

1. `SECURITY DEFINER`, `search_path=''`.
2. `auth.uid()` + `is_cv_hr_admin()`.
3. Valida fichas distintas, existentes y activas.
4. Devuelve:
   - datos de ambas fichas;
   - documentos y estados;
   - documento vigente de cada una;
   - overrides y perfil base del vigente;
   - bloqueos operativos;
   - cadena de reemplazos y conflictos;
   - opciones de documento vigente;
   - conflictos de overrides;
   - `expected` para la ejecución.
5. Solo lectura: no adquiere locks de escritura ni modifica datos.

### 4.4 `merge_cv_candidates`

```sql
public.merge_cv_candidates(
  p_source_candidate_id uuid,
  p_target_candidate_id uuid,
  p_current_document_id uuid,
  p_override_decisions jsonb,
  p_expected jsonb
) returns jsonb
```

Orden transaccional:

1. Autorizar `auth.uid()` + `is_cv_hr_admin()`.
2. Rechazar nulos, iguales, fichas terminales o un origen con evento previo como `source_candidate_id`.
3. `SET LOCAL lock_timeout = '5s'` y aplicar el orden global de 4.8.
4. Bloquear ambas fichas en orden `id` con `FOR UPDATE`.
5. Releer y validar antes de documentos:
   - existencia y estado activo;
   - origen sin evento previo como `source_candidate_id`;
   - destino activo (`merged_into_candidate_id IS NULL`);
   - `p_expected` completo de 4.6;
   - ausencia de reemplazos activos;
   - ausencia de documentos `pending`/`processing`;
   - ausencia de tumbas;
   - ausencia de reservas SHA-256 `processing`;
   - cadena de reemplazos dentro de la unión y sin ciclos.
6. Bloquear todos los documentos de ambas fichas en orden `id` con `FOR UPDATE`.
7. Bloquear las reservas asociadas a esos documentos en orden de `file_sha256` con `FOR UPDATE`.
8. Repetir todas las comprobaciones de estado y `p_expected` después de los bloqueos.
9. Validar `p_current_document_id`:
   - debe ser uno de los vigentes de origen/destino;
   - debe existir y pertenecer a la unión;
   - queda como `resulting_current_document_id`;
   - si ninguna ficha tiene vigente, se permite `NULL` solo cuando no hay overrides que reconciliar; en caso contrario se aborta con `merge_no_current_document`.
10. Construir y validar los overrides finales conforme a 4.5:
    - se parte de los overrides del lado base (la ficha del documento vigente elegido);
    - se exige decisión para cada override de la otra ficha que no coincida con el valor de la base;
    - se exige decisión para cada clave presente en ambos con valores distintos;
    - se rechazan claves desconocidas y valores inválidos;
    - se valida la aplicabilidad de claves indexadas al `analysis_profile` base;
    - si falta una decisión obligatoria o no hay perfil base con overrides que reconciliar, abortar.
11. Limpiar `current_document_id` de la ficha origen.
12. Reasignar todos los documentos:
    ```sql
    update public.cv_documents
       set candidate_id = p_target_candidate_id
     where candidate_id = p_source_candidate_id;
    ```
    No se modifican otros campos.
13. Actualizar la ficha destino:
    - `current_document_id = p_current_document_id`;
    - `profile_overrides = overrides_finales`.
14. Marcar la ficha origen:
    - `v_merged_at := now()`;
    - `merged_into_candidate_id = p_target_candidate_id`;
    - `merged_at = v_merged_at`.
15. Insertar `cv_candidate_merges` con `merged_at = v_merged_at`.
16. Insertar en `hr_candidate_changes` solo los cambios de overrides derivados de la fusión:
    - `candidate_id = target`;
    - `changed_by = auth.uid()`;
    - `merge_id` igual al id del evento insertado;
    - valores efectivos antes/después de las claves resueltas.
17. Devolver resumen con `merge_id`, documentos movidos, vigente resultante y overrides finales.
18. En el `COMMIT`, los `CONSTRAINT TRIGGER ... DEFERRABLE INITIALLY DEFERRED` verifican que la ficha terminal y el evento se corresponden; si no, el commit falla y se hace rollback completo.

Cualquier error produce rollback completo. Los errores `40P01`, `55P03` y `57014` se traducen al contrato retryable de 4.8 sin reintentar dentro de la transacción.

#### Orden exacto de actualización y snapshots

Después de adquirir todos los bloqueos y revalidar, y antes de mutar:

1. **Tomar snapshots en variables locales:**
   - `source` y `target`: `id`, `updated_at`, `merged_into_candidate_id`, `merged_at`, `current_document_id`, `profile_overrides`;
   - todos los documentos de ambas fichas: id, candidato, estado, intento, `attempt_id`, `error_code`, `replaces_document_id`, `file_sha256`, hashes de análisis, `processed_at`, `updated_at`;
   - reservas de esos documentos;
   - reemplazos activos;
   - `expected` validado;
   - documento base y `analysis_profile`.
2. **Guardar el snapshot en el evento:** `source_current_document_id`, `target_current_document_id`, `documents`, `decisions`, overrides de origen/destino/resultado y `expected_snapshot`.
3. **Poner `current_document_id` del origen en `NULL`.**
4. **Mover los documentos:** `candidate_id = target`.
5. **Asignar el vigente definitivo al destino:** `current_document_id = p_current_document_id` y `profile_overrides = overrides_finales`.
6. **Fijar el timestamp de fusión:** `v_merged_at := now()`.
7. **Marcar el origen como terminal:** `merged_into_candidate_id = target`, `merged_at = v_merged_at`.
8. **Insertar `cv_candidate_merges`** con los snapshots, decisiones y `merged_at = v_merged_at`.
9. **Insertar `hr_candidate_changes`** con `merge_id`.

Este orden respeta el índice único y los triggers:

- El puntero del origen se limpia antes de asignar el puntero del destino, por lo que el índice único parcial de `current_document_id` nunca ve el mismo documento como vigente de dos fichas.
- Al mover documentos, el origen ya no tiene vigente y el destino conserva su vigente anterior hasta el paso 5.
- El trigger de pertenencia del vigente se evalúa en el paso 5, después de mover los documentos: el documento elegido ya tiene `candidate_id = target`.
- El `BEFORE UPDATE` de inmutabilidad solo ve la transición del origen en el paso 7; no hay más actualizaciones del origen después.
- Ningún trigger `BEFORE` exige el evento durante el paso 7. Los constraint triggers diferidos comprueban en el `COMMIT` que la ficha terminal y el evento del paso 8 coinciden; si no, rollback.
- El trigger de protección de reemplazo no encuentra reemplazos activos porque la fusión los bloquea antes.
- `cv_documents_updated_at` actualiza `updated_at` al mover; no se altera ningún resultado de análisis.
- `sync_cv_document_hash_reservation` no cambia reservas por mover solo `candidate_id`.
- Evento y auditoría se insertan al final; si cualquiera falla o falla la verificación diferida, rollback total.

### 4.5 Contrato definitivo de `p_override_decisions`

`p_override_decisions` debe ser un objeto JSON. Cada propiedad es un `field_path` permitido y su valor es una de estas decisiones:

| Decisión | Significado | Validación |
|---|---|---|
| `"target"` | Conservar el override de la ficha destino. | Debe existir esa clave en `target.profile_overrides`; si no, error `merge_override_decision_invalid`. |
| `"source"` | Usar el override de la ficha origen. | Debe existir esa clave en `source.profile_overrides`; si no, error. |
| `"remove"` | No dejar override para ese campo. | La clave debe existir en alguno de los dos mapas; elimina la clave del resultado. |
| `{"value": <json>}` | Fijar un valor explícito. | El objeto debe tener exactamente la propiedad `value`; el valor se valida según el campo. |

No se admiten otras propiedades en el objeto de decisión ni valores de decisión distintos de los anteriores.

#### Campos permitidos

Se reutiliza exactamente la lista de `update_cv_candidate_profile`:

- `summary`.
- `candidate.full_name`, `candidate.email`, `candidate.phone`, `candidate.location`.
- `candidate.age`.
- `experience.N.company|position|period|type|responsibilities|activities|tools`.
- `education.N.institution|program|level|period|status`.
- `languages.N.name|level`.
- `certifications.N.name|institution|date`.
- `courses.N.name|institution|date`.
- `skills.technical|professional|tools`.
- `additional.availability|mobility|driver_license|salary_expectation|achievements`.

`N` es un entero entre 0 y 99, igual que en la validación existente.

#### Validación de tipos

- Campos de texto (`candidate.*` salvo edad, `experience.*.company|position|period`, `education.*`, `languages.*`, `certifications.*`, `courses.*`, `additional.*`): `string` o `null`; máximo 500 caracteres.
- `summary`: `string`, máximo 5000 caracteres; no admite `null` como valor explícito.
- `candidate.age`: entero entre 0 y 120, o `null`.
- `experience.N.type`: `"formal"`, `"internship"`, `"social_service"`, `"freelance"` o `null`.
- Listas (`experience.N.responsibilities|activities|tools`, `skills.*`, `additional.achievements`): `array` de strings no vacíos, máximo 100 elementos y 500 caracteres por elemento; no admite `null`.
- Cualquier otro tipo, campo desconocido, índice fuera de rango o valor fuera de límite produce `merge_override_decision_invalid`.
- La aplicabilidad de las claves indexadas se valida contra el `analysis_profile` del documento vigente elegido. Si una clave no corresponde a una entrada existente, la decisión debe ser `remove` o `{"value": ...}`; `"target"`/`"source"` solo son válidas si la clave existe y aplica.

#### Decisiones obligatorias

Se exige una decisión para:

- cada override de la ficha que **no** es la base del documento vigente elegido y que no coincida exactamente con el valor de la base;
- cada clave presente en ambas fichas con valores distintos;
- cada clave del resultado que no sea aplicable al perfil base.

Las claves presentes solo en la ficha base se conservan automáticamente. Las claves iguales en ambas se conservan. Se permite una decisión explícita de `remove` o `{"value": ...}` sobre una clave de la ficha base para retirarla o cambiarla, pero no es obligatoria.

Si falta una decisión obligatoria, la fusión aborta con `merge_override_decision_missing` y el `field_path` afectado; no se modifica nada. Si una decisión se refiere a una clave fuera de la unión de ambos mapas, se aborta con `merge_override_decision_unexpected`.

Los overrides finales se construyen desde la ficha base, se aplican las decisiones y se validan de nuevo antes de escribir. La ficha origen conserva su `profile_overrides` original.

### 4.6 `p_expected` definitivo

`preview_cv_candidate_merge` devuelve un objeto `expected` generado por el servidor. `merge_cv_candidates` lo recibe en `p_expected` y compara el estado completo antes y después de adquirir los bloqueos. El cliente no construye ni transforma este objeto.

```json
{
  "version": 1,
  "source": {
    "candidate_id": "uuid",
    "updated_at": "timestamptz",
    "merged_into_candidate_id": null,
    "merged_at": null,
    "current_document_id": "uuid|null",
    "profile_overrides_sha256": "hex"
  },
  "target": {
    "candidate_id": "uuid",
    "updated_at": "timestamptz",
    "merged_into_candidate_id": null,
    "merged_at": null,
    "current_document_id": "uuid|null",
    "profile_overrides_sha256": "hex"
  },
  "base": {
    "candidate_id": "uuid",
    "document_id": "uuid|null",
    "analysis_profile_sha256": "hex|null",
    "analysis_result_sha256": "hex|null",
    "processed_at": "timestamptz|null",
    "analysis_status": "ok|partial|null"
  },
  "documents": [
    {
      "document_id": "uuid",
      "candidate_id": "uuid",
      "status": "pending|processing|completed|error",
      "attempts": 0,
      "attempt_id": "uuid|null",
      "error_code": "string|null",
      "replaces_document_id": "uuid|null",
      "file_sha256": "hex|null",
      "analysis_status": "ok|partial|null",
      "analysis_profile_sha256": "hex|null",
      "analysis_result_sha256": "hex|null",
      "processed_at": "timestamptz|null",
      "updated_at": "timestamptz"
    }
  ],
  "active_replacements": [
    {
      "document_id": "uuid",
      "candidate_id": "uuid",
      "status": "pending|processing",
      "replaces_document_id": "uuid",
      "updated_at": "timestamptz"
    }
  ],
  "reservations": [
    {
      "file_sha256": "hex",
      "document_id": "uuid",
      "attempt_id": "uuid",
      "state": "processing|completed",
      "expires_at": "timestamptz|null",
      "updated_at": "timestamptz"
    }
  ]
}
```

Reglas:

- `documents` contiene **todos** los documentos de origen y destino, ordenados por `document_id`.
- `active_replacements` contiene los documentos con `replaces_document_id` no nulo y estado `pending`/`processing`.
- `reservations` contiene todas las reservas asociadas a esos documentos, ordenadas por `file_sha256`.
- `profile_overrides_sha256` y los hashes de análisis se calculan con `cv_merge_sha256` sobre el `jsonb` canónico; sirven para detectar cambios, no como medida criptográfica de seguridad de acceso.
- `base` identifica el documento vigente elegido y el perfil que se usará para reconciliar overrides.
- Los hashes no sustituyen las validaciones; solo detectan cambios entre preview y ejecución.

Cambios que invalidan la vista previa (cualquiera de ellos produce `merge_preview_stale` sin escribir):

- cambio en `source`/`target`: `updated_at`, `merged_into_candidate_id`, `merged_at`, `current_document_id` o hash de overrides;
- alta o baja de cualquier documento de la unión;
- cambio en cualquier documento de: `candidate_id`, `status`, `attempts`, `attempt_id`, `error_code`, `replaces_document_id`, `file_sha256`, `analysis_status`, hash de `analysis_profile`, hash de `analysis_result`, `processed_at` o `updated_at`;
- cambio en el conjunto o estado de reemplazos activos;
- alta, baja o cambio de cualquier reserva de esos documentos (`document_id`, `attempt_id`, `state`, `expires_at`, `updated_at`);
- cambio del documento vigente o del perfil base (`base`);
- cambio del conjunto de documentos esperado, incluso si el estado individual no cambió.

Si `p_expected` falta, no tiene la versión esperada, tiene claves desconocidas o no incluye todos los campos obligatorios, la RPC aborta con `merge_expected_invalid`. No se acepta un `p_expected` parcial ni se completa desde el estado actual en la ejecución.

#### Orden y hashes deterministas

- `documents` se ordena por `document_id` ascendente.
- `active_replacements` se ordena por `document_id` ascendente.
- `reservations` se ordena por `file_sha256` ascendente y, como desempate, por `document_id` y `attempt_id` ascendentes.
- Los objetos JSON se construyen con un conjunto fijo de claves; `jsonb` normaliza el orden de claves.
- Los hashes se calculan con una única función interna `public.cv_merge_sha256(p_value jsonb) returns text`:
  ```sql
  encode(
    <esquema_real_de_pgcrypto>.digest(
      convert_to(p_value::text, 'UTF8'),
      'sha256'
    ),
    'hex'
  )
  ```
  El resultado es hexadecimal en minúsculas de 64 caracteres. Se aplica a `profile_overrides`, `analysis_profile` y `analysis_result`; nunca se usa MD5.
- La serialización exacta es `p_value::text` sobre un valor `jsonb` ya normalizado, convertido explícitamente a UTF-8 con `convert_to(..., 'UTF8')`. No se usa `json` (no normaliza claves), texto libre ni concatenación manual.
- `jsonb` normaliza el orden de las claves de los objetos; las claves se construyen con un conjunto fijo y los arrays se ordenan antes de agregarlos. Los arrays anidados dentro de `analysis_profile`/`analysis_result` conservan su orden original, que es parte del dato.
- Los `timestamptz` se serializan en UTC con un formato fijo (`YYYY-MM-DD"T"HH24:MI:SS.US"Z"`), no con la zona horaria de la sesión.
- Los valores ausentes se representan con `null` JSON explícito; las colecciones vacías se representan con `[]`, nunca con `null`. `profile_overrides` nulo se normaliza a `{}` antes del hash.
- `preview_cv_candidate_merge` y `merge_cv_candidates` llaman a la misma función `cv_merge_sha256`; no duplican serialización ni cálculo. La comparación final de `p_expected` es de igualdad `jsonb`, no de texto libre.

Dependencia `pgcrypto`:

- `pgcrypto` ya está declarada por el proyecto en `supabase/schema.sql:14` y por el bootstrap local en `tests/sql/00_bootstrap.sql:26`; no se introduce una extensión nueva.
- La migración comprobará antes de crear la función de hash que la extensión exista en `pg_extension` y localizará su esquema real (`pg_extension.extnamespace`), porque en Supabase puede estar instalada en `extensions` o en `public`. La función `cv_merge_sha256` se creará cualificando el esquema real de `digest` y con `search_path=''` para no depender del `search_path` de la sesión.
- Si `pgcrypto` no está disponible o `digest(bytea, text)` no existe, la migración se detiene con un error explícito y no se instala la función; **no hay fallback a MD5 ni a otro algoritmo**.
- Si la extensión falta en un entorno futuro, `preview` y `merge` fallan cerrado; no generan hashes alternativos.
- `cv_merge_sha256` será `IMMUTABLE STRICT`; no tendrá `EXECUTE` para `anon`/`public` salvo el necesario para las RPC `SECURITY DEFINER` (que pueden invocarla como owner), y no se usará directamente desde el navegador.
- Pruebas de contrato verificarán un vector conocido de `cv_merge_sha256`, la estabilidad entre sesiones con distinto `TimeZone`/`DateStyle` y que dos previews sin cambios produzcan exactamente el mismo JSON.
- No se usan `now()`, `random()`, orden de inserción ni identificadores generados en la construcción de `p_expected`; solo datos persistidos y deterministas.

### 4.7 Permisos

- `REVOKE ALL` de `PUBLIC`, `anon` y `service_role` sobre `preview_cv_candidate_merge` y `merge_cv_candidates`.
- `GRANT EXECUTE` solo a `authenticated`.
- `cv_candidate_merges`: `SELECT` para `is_cv_hr_viewer()`; sin escritura directa.
- `hr_candidate_changes`: se mantiene `SELECT` para viewer; no se añaden escrituras directas.
- `hr_candidates` y `cv_documents`: sin escritura directa para `authenticated`.

### 4.8 Orden global de bloqueos y manejo de deadlocks

Se adopta un único orden global para todas las operaciones que puedan tocar varias filas:

```text
1. hr_candidates        → ORDER BY id
2. cv_documents         → ORDER BY id
3. cv_hash_reservations → ORDER BY file_sha256
4. hr_candidate_changes / cv_candidate_merges → inserts al final, sin locks propios
```

Aplicación por operación:

| Operación | Orden de bloqueo |
|---|---|
| `merge_cv_candidates` | fichas ordenadas → documentos ordenados → reservas ordenadas |
| `update_cv_candidate_profile` | una ficha |
| `prepare_cv_replacement` | ficha → documento anterior |
| `promote_cv_replacement` | ficha → documentos nuevos/antiguos **ordenados por id** |
| `cv-delete` | si el documento es vigente, ficha(s) afectadas ordenadas → documento; la fila se elimina mediante una RPC segura |
| `deleteOrphanCandidates` | fichas candidatas ordenadas; no bloquea documentos porque solo puede borrar fichas sin documentos |
| `cv-create` | ficha nueva/documento nuevo; no compite por fichas existentes |
| `cv-process` | documento → reserva SHA-256; no bloquea fichas |

Reglas adicionales:

- `promote_cv_replacement` debe dejar de bloquear “nuevo y después anterior” y pasar a bloquear ambos documentos en orden de `id`.
- El borrado de una fila de `cv_documents` que sea `current_document_id` provoca una actualización FK en `hr_candidates` (`ON DELETE SET NULL`). Por eso `cv-delete` no puede borrar directamente la fila si no ha bloqueado antes la ficha: se añadirá una RPC de servicio `delete_cv_documents_safe(p_ids uuid[])` que bloquee fichas ordenadas y después documentos ordenados. `deleteDocumentRow`/`deleteDocumentRows` usarán esa RPC.
- La limpieza de huérfanas se ejecutará en una RPC transaccional propia, con fichas ordenadas y comprobación de que no tienen documentos ni referencias de fusión.
- Ninguna operación mantendrá locks de base de datos durante llamadas a Storage. En `cv-delete`, la tumba y las actualizaciones de fila se harán en pasos DB cortos; la RPC de borrado se ejecutará después de retirar el objeto de Storage.
- Las reservas se bloquean después de los documentos. `cv-process` ya sigue documento → reserva, por lo que el orden es compatible.

Auditoría de cumplimiento:

| Componente | Orden real / cambio necesario |
|---|---|
| `prepare_cv_replacement` | Bloquea ficha y después el documento anterior; se mantiene y se revalida el candidato del documento tras el bloqueo. |
| `promote_cv_replacement` | Debe bloquear la ficha y luego **ambos documentos ordenados por id**; no “nuevo y después antiguo”. |
| `delete_cv_documents_safe` | Descubre candidatos por `candidate_id` y por `current_document_id`, los bloquea ordenados, bloquea después los documentos ordenados, revalida que no cambiaron y solo entonces borra. |
| `deleteOrphanCandidates` | Bloquea fichas candidatas ordenadas; al no tener documentos, no bloquea documentos. Si aparece uno, se omite la ficha. |
| `cv-delete` (tumba) | Actualiza el documento sin cambiar el puntero; el borrado físico de la fila usa `delete_cv_documents_safe`. No mantiene locks durante Storage. |
| `cv-process` | Documento → reserva SHA-256. Compatible con el orden global. |
| `sync_cv_document_hash_reservation` | Se ejecuta en el `UPDATE` del documento y actualiza/borra la reserva después del bloqueo del documento. Compatible documento → reserva. |
| `cv_documents_updated_at` | Solo modifica la fila del documento; no adquiere locks de otras tablas. |
| `cv_documents_protect_replacement_target` | Solo lee fichas/documentos para validar; no usa `FOR UPDATE` que invierta el orden. |
| Trigger de pertenencia de `current_document_id` | Se evalúa al actualizar la ficha; lee el documento después de que la fusión ya movió los documentos. Sin locks inversos. |
| Trigger de inmutabilidad de ficha terminal | Solo actúa sobre la ficha; no toca documentos. |
| Trigger de `cv_documents` contra fichas terminales | Solo lee la ficha del `candidate_id`; no adquiere locks de escritura. |
| `cv_create` | Inserta ficha y documento nuevos; la actualización del puntero es sobre la ficha nueva. No compite con fusiones. |
| `update_cv_candidate_profile` | Solo ficha. |
| `cv_hash_reservations` | Trigger de `updated_at` y actualizaciones de reserva siempre después del documento. |

Deadlocks:

- PostgreSQL detecta los ciclos (`40P01`) y `lock_timeout`/`statement_timeout` puede producir `55P03`/`57014`.
- Las RPC usarán un `lock_timeout` local breve (propuesta: 5 s) y no reintentarán dentro de la misma transacción.
- `40P01` y `55P03` se traducirán a un error retryable (`merge_retryable_conflict` o `delete_retryable_conflict`) con HTTP 409/503, sin cambios parciales.
- La UI deberá refrescar la vista previa y volver a pedir confirmación; nunca reenviar automáticamente la fusión con decisiones antiguas.
- `deleteOrphanCandidates`/la RPC de limpieza capturarán el error, conservarán las fichas y devolverán `retryable`; no se borrará nada a medias.
- Los logs solo contendrán ids, códigos y duración; nunca perfiles, evidencias ni contenido de CV.

### 4.9 Invariantes de fichas fusionadas y cadenas A → B → C

Definiciones formales:

- **Ficha activa:** `merged_into_candidate_id IS NULL` y no ha sido origen de ninguna fusión.
- **Ficha absorbente:** ficha activa que ya fue destino de una o más fusiones. Sigue siendo activa y puede recibir nuevas fusiones como destino.
- **Ficha terminal/fusionada:** `merged_into_candidate_id IS NOT NULL` y tiene un evento como `source_candidate_id`. No puede volver a ser origen ni destino.

Reglas:

- Una ficha **activa** puede ser origen o destino.
- Una ficha **absorbente** puede seguir siendo destino y, más adelante, puede convertirse en origen una sola vez.
- Una ficha que ya fue **origen** no puede volver a ser origen ni destino.
- Una ficha que solo fue **destino** no se considera terminal; puede ser origen después. Esto permite `A → B → C`.
- Una ficha no puede ser origen y destino de la misma fusión.
- `source_candidate_id` es único en `cv_candidate_merges`; una ficha solo puede ser origen una vez.
- Un destino puede absorber varias fichas antes de convertirse en origen.

Cadenas:

1. `A` se fusiona en `B`: A queda terminal (`A.merged_into = B`); B sigue activa y es absorbente. Los documentos de A pasan a B; A conserva sus overrides y auditoría.
2. `B` puede seguir absorbiendo otras fichas mientras esté activa.
3. `B` puede fusionarse después en `C`: B sigue activa antes de la operación, por lo que puede ser origen. Se crea `B.merged_into = C`; B queda terminal; C queda activa (absorbente).
4. `A` conserva `A.merged_into = B` y `B` conserva `B.merged_into = C`. La ficha raíz se resuelve siguiendo `merged_into`; para A y B la raíz es C.
5. No se permite fusionar C hacia A o B: A/B son terminales y C es la raíz. No se permite reutilizar A o B como destino.
6. La procedencia de A se conserva en dos eventos: `A → B` y `B → C`. El evento B→C registra `previous_candidate_id = B` para los documentos que ya estaban en B; el evento A→B conserva la procedencia original A. La UI reconstruye la cadena, no la aplana.
7. Los cambios de A permanecen con `candidate_id = A`; los de B con `candidate_id = B`; la vista de C los muestra con etiquetas de ficha fusionada y su origen.
8. Los overrides de A permanecen en A; los de B se reconcilian en B→C; C conserva el resultado final.

Invariantes en PostgreSQL:

- `merged_into_candidate_id <> id`.
- El origen debe estar activo y no tener ya un evento como `source_candidate_id`.
- El destino debe existir, ser distinto y estar activo (`merged_into_candidate_id IS NULL`).
- Un trigger `BEFORE UPDATE` impide modificar una ficha terminal y valida que el destino esté activo.
- Un trigger recursivo impide ciclos: al fijar `merged_into`, recorre la cadena del destino y rechaza si alcanza la ficha que se está fusionando.
- Un trigger sobre `cv_documents` rechaza `candidate_id` de una ficha terminal (INSERT/UPDATE).
- Un trigger sobre `hr_candidates` impide que una ficha terminal tenga `current_document_id`.
- El `BEFORE DELETE` de `hr_candidates` y las FKs `ON DELETE RESTRICT` de `cv_candidate_merges` protegen eventos y auditoría.
- Los constraint triggers diferidos de 4.2 garantizan que toda ficha terminal tenga su evento correspondiente y que no exista un evento huérfano al hacer `COMMIT`; la comprobación no se adelanta al `BEFORE UPDATE`.
- La ficha terminal conserva `merged_into`, `merged_at`, overrides y cambios históricos; no se le reasigna `merged_into`.

### 4.10 Cambios en funciones existentes

- `update_cv_candidate_profile`:
  - rechazar fichas fusionadas;
  - usar el `analysis_profile` del `current_document_id` como base, con fallback al último perfil analizado si el vigente no tiene perfil;
  - mantener la validación actual de overrides.
- `prepare_cv_replacement` y `promote_cv_replacement`:
  - rechazar fichas fusionadas;
  - conservar el orden ficha → documentos;
  - en `promote_cv_replacement`, bloquear los documentos en orden de `id`.
- `deleteDocumentRow`/`deleteDocumentRows`:
  - usar la RPC de servicio `delete_cv_documents_safe(p_ids uuid[])`, que bloquea fichas ordenadas y después documentos ordenados;
  - nunca borrar directamente una fila que pueda ser `current_document_id` sin haber bloqueado antes su ficha.
- Limpieza de huérfanas:
  - ejecutarse mediante RPC transaccional con bloqueo de fichas en orden de id;
  - no eliminar fichas fusionadas;
  - no eliminar fichas referenciadas por `cv_candidate_merges`;
  - no eliminar fichas con `hr_candidate_changes`;
  - comprobar de nuevo dentro de la transacción antes de borrar.
- `schema.sql`: reflejar todo el estado final.

---

## 5. Cambios de frontend previstos

- `assets/cloud.js`:
  - ampliar columnas de candidato con `merged_into_candidate_id` y `merged_at`;
  - cargar eventos de fusión y cambios de la cadena A → B → C;
  - resolver la ficha raíz siguiendo `merged_into`;
  - métodos `previewCvCandidateMerge`, `mergeCvCandidates` y consulta de historial combinado;
  - enviar `p_expected` sin modificarlo y aplicar overrides solo al documento vigente.
- `assets/cv-core.js`:
  - filtro de candidatos activos;
  - clasificación visual de ficha original, absorbente, terminal y raíz actual;
  - resolución de la ficha raíz y detección de cadenas inconsistentes;
  - deduplicación del historial por `hr_candidate_changes.id`;
  - conflictos y validación de decisiones de overrides según 4.5;
  - `canMergeCv`, `canEditCvProfile` y `canReplaceCv` con estado fusionado.
- `assets/app.js`:
  - acción “Fusionar fichas” solo para admin RH;
  - selector origen/destino entre fichas activas;
  - vista previa de fichas, documentos, estados, vigentes, overrides y conflictos;
  - selección explícita de vigente y resolución de conflictos;
  - confirmación final y refresco desde preview si la RPC devuelve `merge_preview_stale`/retryable;
  - historial combinado con procedencia por ficha, etiquetas de estado y línea de tiempo de eventos;
  - bloqueo de acciones y aviso explícito ante cadena inconsistente;
  - bloqueo de acciones sobre fichas terminales.
- `assets/styles.css`: estilos del modal y estados.
- `sw.js`: subir `CACHE_VERSION` al publicar frontend.
- No se modifican `index.html`, `assets/config.js`, `manifest.webmanifest` ni `offline.html`.

---

## 6. Orden exacto de implementación

1. **Aprobación final de este documento.**
2. **Preflight de solo lectura sobre producción**, sin cambios:
   - duplicados de `current_document_id`;
   - punteros que no pertenecen a la ficha;
   - fichas con documentos y vigente nulo;
   - referencias de reemplazo fuera de la ficha o ciclos;
   - datos que impedirían la nueva auditoría o la protección de borrado;
   - reservas `processing` con `expires_at` vencido.
3. **Migración local nueva** con columnas, tablas, índices, triggers, RLS y RPC.
4. **Actualización de `schema.sql`** para reflejar el estado final.
5. **Ajustes a RPC existentes** (`update_cv_candidate_profile`, `prepare`/`promote`), RPC segura de borrado de documentos y limpieza transaccional de huérfanas.
6. **Pruebas SQL locales** en `portal_test`, incluida concurrencia con `dblink`, orden de bloqueos y deadlocks.
7. **Frontend**: `cloud.js`, `cv-core.js`, `app.js`, estilos y cache.
8. **Pruebas Node/UI** y revisión de regresiones de carga, reemplazo, hash y permisos.
9. **Revisión de seguridad y aceptación**. No aplicar a Supabase ni desplegar en esta fase.
10. Despliegue y activación solo con autorización separada.

---

## 7. Pruebas necesarias

### SQL

- Fusión simple.
- Fusión con documentos históricos y reemplazos antiguos.
- Dos documentos vigentes: elegir destino y elegir origen.
- Conflictos de `profile_overrides` y claves fuera de rango.
- Decisiones de override: `target`, `source`, `remove`, `value`, null permitido/no permitido, listas, edad, tipo, índice fuera de rango, decisión ausente, decisión inesperada y tipos inválidos.
- Conservación de `hr_candidate_changes` de origen y nuevas filas con `merge_id`.
- Reemplazo pendiente en origen y en destino.
- Documentos `pending`, `processing` y tumbas.
- Reserva SHA-256 `processing` con `expires_at` vencido: debe bloquear.
- `p_expected` completo; invalidación por cambio de ficha, documento, estado, reemplazo, reserva, overrides y perfil base; `p_expected` ausente/parcial/desconocido.
- Determinismo de `p_expected`: dos previews sin cambios devuelven el mismo JSON, orden de arrays y hashes; cambiar `TimeZone`/`DateStyle` de sesión no altera el resultado; un `p_expected` reordenado o manipulado se rechaza.
- Vector conocido de `cv_merge_sha256` con SHA-256; verificación de que el resultado es hexadecimal de 64 caracteres y no hay fallback si `pgcrypto`/`digest` falta.
- Fusión consigo misma.
- Doble fusión.
- Cadena A → B → C: A/B no reutilizables, C raíz, procedencia de A en eventos y auditoría.
- Consistencia diferida terminal/evento: marcar terminal sin insertar evento falla en `COMMIT`; insertar evento sin ficha terminal falla; `merged_at` distinto falla; con ambos válidos el `COMMIT` pasa y no quedan estados huérfanos.
- Dos fusiones concurrentes con `dblink`: misma fuente y direcciones cruzadas; sin ciclos ni doble aplicación.
- Orden global de bloqueos: fusión vs `prepare`/`promote`, `cv-delete`, limpieza de huérfanas y proceso de hash; sin deadlocks y con errores retryables si se fuerzan.
- Error intermedio después de mover documentos: rollback total.
- Usuario sin permisos RH y usuario no autenticado.
- Conservación de documentos, análisis, Storage y cadenas de reemplazo.
- Ficha origen no reutilizable para perfil, reemplazo o nueva fusión.
- Limpieza de huérfanas sin borrar fichas fusionadas ni auditadas; trigger `BEFORE DELETE` rechaza el borrado directo.
- Borrado seguro de documentos vigentes: bloquea ficha antes del documento y no deja punteros huérfanos.
- Concurrencia con `cv-delete`: sin pérdida de documentos ni auditoría.

### Node / UI

- Construcción de conflictos y decisiones.
- Vista previa sin escrituras.
- Bloqueo de confirmación hasta resolver conflictos.
- Filtro de fichas activas y resolución de cadena.
- Distinción visual entre original, absorbente, terminal y raíz actual.
- Cadena A → B → C: cambios de A/B bajo su propia ficha, sin copias ni duplicados; deduplicación por id de cambio.
- Cadena inconsistente/cíclica: aviso y bloqueo de acciones.
- Historial combinado con etiquetas de procedencia y línea de tiempo de eventos.
- Aplicación de overrides solo al documento vigente.
- Pruebas estáticas de RLS, `SECURITY DEFINER`, `search_path=''`, grants y ausencia de escritura directa.

### Criterios de aceptación

- Solo administradores RH activos pueden previsualizar y fusionar.
- La vista previa no escribe.
- La fusión es atómica y no deja estado parcial.
- Ninguna ficha terminal existe sin su evento de fusión y ningún evento existe sin su ficha terminal, verificado al `COMMIT`.
- Los hashes de `p_expected` son SHA-256 deterministas mediante `cv_merge_sha256`; no se usa MD5 ni hay fallback silencioso.
- Cualquier cambio relevante invalida `p_expected`; no se aplica una vista previa obsoleta.
- Las decisiones de override son explícitas, tipadas y completas.
- No se pierde ningún documento, archivo, análisis, perfil ni auditoría.
- Los documentos de origen pasan al destino y conservan su `replaces_document_id`.
- El documento vigente queda elegido explícitamente y es único.
- La ficha de origen queda persistente, marcada como fusionada y no reutilizable.
- La cadena A → B → C conserva la procedencia de A y resuelve C como raíz.
- El evento y los cambios con `merge_id` permiten reconstruir la operación.
- Las protecciones de limpieza y borrado existen en PostgreSQL y no dependen del frontend.
- Doble fusión, ciclos, operaciones activas, órdenes inversos y concurrencia se rechazan sin pérdida.

---

## 8. Archivos que se modificarán

### SQL/backend

- `supabase/migrations/20261215045613_add_cv_candidate_merge.sql` (nuevo)
- `supabase/schema.sql`
- `supabase/functions/_shared/cv/data.ts` (limpieza de huérfanas y columnas)
- `supabase/functions/_shared/cv/README.md` / `DEPLOYMENT.md` (documentación)
- `tests/sql/80_cv_candidate_merge.sql` (nuevo)

### Frontend

- `assets/cloud.js`
- `assets/cv-core.js`
- `assets/app.js`
- `assets/styles.css`
- `sw.js`

### Pruebas

- `tests/cv/candidate-merge.test.js` (nuevo)
- `tests/cv/ui-core.test.js` y pruebas estáticas relacionadas
- `tests/cv/security-static.test.ts` y `contracts.test.ts` si cambian contratos

No se modificarán `index.html`, `assets/config.js`, `manifest.webmanifest`, `offline.html` ni código de producción en esta fase.

---

## 9. Confirmación

- Implementado localmente: migración, `schema.sql`, backend de limpieza/borrado,
  frontend de fusión/historial, pruebas SQL/Node y documentación.
- SQL ejecutado únicamente contra PostgreSQL local `portal_test` con datos
  sintéticos; `tests/sql/80_cv_candidate_merge.sql` aprobado y sin fixtures
  persistentes.
- No se ha accedido a Supabase remoto ni a producción.
- No se han desplegado funciones ni frontend.
- No se ha activado IA ni se han procesado CV reales.
- `CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true` se mantienen.
- Rama actual: `opencode/cv-candidate-merge`.
- La migración remota y el preflight de solo lectura quedan pendientes de
  autorización separada; el frontend no debe desplegarse antes de aplicar el
  esquema y las RPC.
