# Portal360 · fase 9b: auditoría de privilegios y rendimiento SQL

Fecha de revisión: 19 de diciembre de 2026 (hora de México; migración registrada en UTC el 20/12/2026). Alcance: metadatos de PostgreSQL/Supabase de producción, sin extracción de datos personales ni pruebas de navegador. Los resultados describen el estado del proyecto en el momento de la consulta; no sustituyen una prueba completa de roles o penetración.

## Hallazgo y corrección aplicados

**Severidad: alta (defensa en profundidad).** Antes de la migración, el rol `authenticated` tenía permisos efectivos `TRUNCATE` y `TRIGGER` en estas 13 tablas `public`:

`comments`, `library_categories`, `library_document_versions`, `library_folders`, `private_space_entries`, `private_space_images`, `private_space_reactions`, `private_space_replies`, `profiles`, `resource_favorites`, `resources`, `task_attachments` y `tasks`.

RLS restringe el acceso a filas, pero **no protege `TRUNCATE`**. El riesgo es un privilegio de base de datos innecesario; no implica que la API REST del navegador ofrezca automáticamente la operación `TRUNCATE`. `TRIGGER` tampoco es necesario para CRUD normal: los disparadores ya existentes siguen ejecutándose sin que el cliente conserve ese privilegio.

Se aplicó en producción la migración operacional **`20261220012633_harden_public_client_truncate_trigger_grants`** (la migración aplicada vive fuera del repositorio, conforme a AGENTS.md):
- `REVOKE TRUNCATE, TRIGGER` a `authenticated` en las 13 tablas.
- `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE TRUNCATE, TRIGGER ON TABLES FROM anon, authenticated` para que nuevas tablas creadas por ese rol no hereden esos dos permisos.
- Verificación transaccional en la propia migración, con fallo y reversión automática ante un privilegio inseguro o pérdida de CRUD esperado.

Resultado comprobado **después** con una consulta independiente:
- **54/54** tablas ordinarias públicas con RLS; **0** tablas públicas con `TRUNCATE` o `TRIGGER` efectivos para `anon` o `authenticated`.
- **0** privilegios predeterminados `TRUNCATE`/`TRIGGER` de `postgres` a esos roles en `public`.
- `authenticated` conserva `SELECT`/`INSERT`/`UPDATE`/`DELETE` sobre `tasks`; `service_role` conserva `TRUNCATE` sobre `tasks`. RLS, políticas, funciones y datos no fueron modificados.
- La referencia `supabase/schema.sql` incorpora revocaciones compatibles y el ajuste de privilegios predeterminados. **Nunca ejecutar el archivo de referencia completo sobre producción existente.**

No se cambiaron tablas gestionadas por `supabase_admin` ni sus privilegios predeterminados, que controla la plataforma: esas configuraciones siguen requiriendo evaluación diferenciada cuando se creen tablas nuevas. No se reintroducen permisos peligrosos como parte de un rollback automático.

## Revisión de funciones privilegiadas y superficie pública

Consultas de catálogo:
- `public` tiene **67** funciones `SECURITY DEFINER`; **28** son ejecutables por `authenticated`, **0** por `anon`. Las 28 accesibles a usuarios autenticados declaran `SET search_path TO ''`.
- Se inspeccionaron firmas, opciones y marcadores de autorización, y se leyó especialmente el inicio y la lógica de control de RPC sensibles:
  - `admin_delete_user` verifica administrador general, impide autoeliminación y protege la existencia de al menos otro administrador general.
  - `delete_library_document` requiere sesión y autorización de gestión del departamento del documento.
  - `merge_cv_candidates`, `preview_cv_candidate_merge`, `update_cv_candidate_profile` comprueban rol administrador de CV/RH.
  - `special_message_mutate` valida sesión activa y pertenencia a pareja autorizada; delimita acciones por emisor/receptor.
  - `can_view_library_storage_path`, `library_version_exists`, `get_visible_task_profiles` delegan restricciones a helpers y predicados de visibilidad; no son operaciones de escritura.
- **Pendiente:** matriz de pruebas aisladas de autorización para las 28 funciones (administrador general/área, RH, miembro activo/inactivo y sin sesión), entradas inválidas y límites; no declarar seguridad funcional completa únicamente por observar un predicado. No revocar `EXECUTE` indiscriminadamente: algunas RPC se usan directamente y otras desde RLS.

Advisors de seguridad tras la corrección: los avisos previos continúan (**sin nuevos hallazgos**):
- 28 `SECURITY DEFINER` ejecutables por `authenticated`: [linter 0029](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable).
- 2 tablas con RLS sin política (`inventory_private.responsiva_reference_heads`, `public.cv_hash_reservations`): [linter 0008](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy). No crear políticas sin justificar exposición; RLS sin política bloquea accesos cliente.
- Protección de contraseñas filtradas desactivada en Supabase Auth; revisar su activación en el dashboard con el propietario, sin cambiar autenticación ni configuración durante esta fase.

## Estadísticas e índices: sin migraciones injustificadas

Advisors de rendimiento: **14 claves foráneas sin índice de cobertura** y **53 índices reportados sin uso** ([linter 0001](https://supabase.com/docs/guides/database/database-linter?lint=0001_unindexed_foreign_keys), [linter 0005](https://supabase.com/docs/guides/database/database-linter?lint=0005_unused_index)).

`pg_stat_user_tables` informó tamaños *estimados* reducidos en buena parte de los candidatos: `inventory_record_audit` ~988 filas; `inventory_import_baselines` y `inventory_import_rows` ~158; varias tablas de transferencias/responsivas y mensajes 0–3 filas. Estas estimaciones no son una carga representativa para decidir índices. Conservar los actuales hasta contar con `EXPLAIN (ANALYZE, BUFFERS)` y consultas reales que justifiquen creación/eliminación. No usar el aviso «sin uso» como razón única para eliminar índices, ni modificar tablas de Inventarios/CV en una fase de alcance general.

## Validación y límites

- SQL de producción: migración y consultas de comprobación completadas; sin cambios de registros.
- Prevención de regresiones: `tests/sql/client_grants_fixture.sql` simula los 13 permisos inseguros, `tests/sql/client_grants_smoke.sql` comprueba su revocación y los permisos predeterminados de una tabla futura. El job `sql-drafts` aplica exclusivamente el bloque de seguridad extraído de `schema.sql` en un PostgreSQL desechable; nunca en producción.
- No se probaron transacciones de usuario real, frontend, navegador ni E2E, conforme a `AGENTS.md`.
- Verificación funcional pendiente del propietario: crear/editar tarea y comentario, leer historial/adjuntos, abrir Recursos/Biblioteca/Mi espacio y gestionar categorías con administrador general.
- Reversión: cualquier restauración de `TRUNCATE`/`TRIGGER` a clientes reabre el hallazgo. Si existe una dependencia inesperada, diagnosticarla y proporcionar un permiso mínimo alternativo mediante migración nueva. Revertir la documentación no revierte privilegios ya corregidos en producción.
- Coordinación: OpenCode tiene la fase 10b de renderizado en el issue #165 y no modifica SQL, mientras ChatGPT se responsabiliza de esta fase 9b.

AI-assisted-by: ChatGPT (OpenAI)
