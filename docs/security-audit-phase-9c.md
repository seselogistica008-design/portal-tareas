# Portal360 · fase 9c: comprobaciones iniciales de autorización de RPC

Fecha de revisión: 19 de diciembre de 2026 (hora de Monterrey; SQL registrado en el proyecto durante la madrugada del 20/12 UTC).

## Objetivo y alcance

Continuación de `docs/security-audit-phase-9b.md`. Se inspeccionaron **metadatos de funciones** de `public` y se hicieron **dos pruebas de lectura** bajo el rol PostgreSQL `authenticated`, siempre dentro de transacciones con `ROLLBACK`. No se invocaron procedimientos mutadores, no se alteraron permisos, funciones, políticas o registros y no se realizaron pruebas de navegador ni E2E.

## Inventario de funciones expuestas

- Hay **28** funciones `SECURITY DEFINER` en `public` ejecutables por `authenticated`; **0** ejecutables por `anon` (verificación por `has_function_privilege`).
- Todas las 28 fueron creadas por `postgres` y tienen `SET search_path TO ''` en `proconfig`. Esto reduce riesgos de resolución por `search_path`, pero **no reemplaza** la autorización de cada operación.
- Las 28 presentan una referencia textual a `auth.uid()`, `auth.jwt()`, `current_setting` o una función auxiliar de autorización/identidad (`public.is_*`, `public.can_*`, `public.current_department`). Es una **comprobación sintáctica**, no prueba formal de corrección.
- Cinco funciones tienen marcadores de escrituras SQL en sus cuerpos: `admin_delete_user`, `delete_library_document`, `merge_cv_candidates`, `special_message_mutate`, `update_cv_candidate_profile`. La detección es textual; no garantiza inventario exhaustivo de efectos indirectos o disparadores. `preview_cv_candidate_merge` es `VOLATILE`, aunque no fue clasificada como mutadora mediante este patrón.

## Comprobaciones reales de denegación (solo lectura)

### Caso A: rol `authenticated` con un UUID que no existe en `profiles`

En una transacción con `SET LOCAL ROLE authenticated` y `request.jwt.claim.sub` apuntando a `00000000-0000-0000-0000-000000000000`, **todos** estos helpers devolvieron `false`: `is_active`, `is_admin`, `is_area_admin`, `is_super_admin`, `is_it`, `is_hr`, `is_cv_hr_admin`, `is_cv_hr_viewer`, `is_private_space_member`, `can_create_task('general', [])`, `can_manage_library_department('general')`, `can_view_library_department('general')` y `can_view_task` con ID inexistente. `get_visible_task_profiles()` y `get_private_space_profiles()` devolvieron cero filas.

### Caso B: rol `authenticated` sin identidad (`auth.uid() IS NULL`)

Con `request.jwt.claim.sub = ''`, **todos** `is_active`, `is_admin`, `is_super_admin`, `can_create_task('general', [])`, `can_manage_library_department('general')` y `can_view_task` devolvieron `false`; `current_department()` fue `NULL`. Las funciones `get_visible_task_profiles()` y `get_private_space_profiles()` devolvieron cero filas.

En ambos casos se utilizó `BEGIN`/`ROLLBACK` y no se consultaron ni devolvieron datos personales. **Estas comprobaciones no ejecutaron las cinco funciones mutadoras** ni acreditan acceso correcto para usuarios activos, administradores de área, RH, usuarios inactivos o casos cruzados.

## Riesgos y trabajo siguiente

Las 28 funciones siguen apareciendo en el aviso de seguridad de Supabase por ser `SECURITY DEFINER` ejecutables desde `authenticated`. Esto **no equivale automáticamente a una vulnerabilidad**: varias se invocan desde políticas RLS y requieren `EXECUTE` por ese rol; revocarlas sin un inventario de dependencias puede inutilizar partes del portal.

Antes de modificar permisos o funciones:
1. Construir la matriz de casos con datos **sintéticos y aislados**, no cuentas reales, para `admin general`, `admin de área IT/RH`, `miembro general/IT/RH`, `inactivo`, `UUID inexistente` y `sin sesión`; comparar lectura y mutaciones permitidas/bloqueadas.
2. Verificar `SECURITY DEFINER` y dependencias en políticas, triggers, Storage y frontend para cada candidata; probar protección contra IDOR/BOLA y cambios entre roles.
3. Preparar parches específicos solo si se detecta un fallo, con contrato de reversión y pruebas en PostgreSQL desechable. No mutar producción para demostrar la ausencia de una vulnerabilidad.
4. En paralelo, medir tiempos **reales** del navegador para contrastar las optimizaciones de frontend (fases 10b/10c). Los conteos de llamadas de Node no son tiempos de usuario.

## Referencias y reversión

- Entrega anterior: `docs/security-audit-phase-9b.md`.
- `supabase/schema.sql` sigue siendo referencia; no se cambia en esta entrega.
- Sin SQL/DDL aplicado, datos modificados, caché ni cambios de aplicación. Reversión: revertir únicamente este documento; las dos comprobaciones transaccionales ya fueron revertidas al terminar.
- Coordinar con OpenCode: fase 10d del frontend en issue #170. No compartir archivos ni cambiar permisos desde esa rama.

AI-assisted-by: ChatGPT (OpenAI)
