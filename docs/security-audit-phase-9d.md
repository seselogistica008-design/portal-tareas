# Portal360 · fase 9d: matriz sintética de permisos de RPC

## Objetivo y método

Continuación de [fase 9c](security-audit-phase-9c.md). La fase 9d incorpora pruebas automáticas **reproducibles sobre PostgreSQL 16 desechable** sin acceder a perfiles reales ni modificar datos de Supabase. Se ejecutan en `task_perf_test`, que ya tiene nueve identidades sintéticas (administrador general, administradores de área de IT/RH/General, miembros activos General/IT/RH y cuentas inactivas), tareas ficticias y un `auth.uid()` simulado mediante `request.jwt.claim.sub`. Se añaden un documento ficticio por departamento y sus versiones.

El CI extrae de `supabase/schema.sql` las **definiciones reales**, no copias simplificadas, de `is_active`, `is_admin`, `is_super_admin`, `is_area_admin`, `is_it`, `is_hr`, `is_cv_hr_admin`, `is_cv_hr_viewer`, `current_department`, `can_manage_library_department`, `can_view_library_department`, ambas firmas de `can_create_task`, `admin_delete_user` y `delete_library_document`. Las instala junto a `can_view_task_row_ids` y `get_visible_task_profiles`, ya cubiertas por el CI anterior. Todo ocurre en la base desechable.

## Contratos comprobados

- Matriz de nueve perfiles y dos identidades negativas (sin sesión / UUID inexistente): banderas de rol/área/estado, departamento actual, visibilidad y gestión de Biblioteca por departamento, creación de tareas sin responsable y autoasignación.
- Prohibición de crear tareas asignadas a personas inactivas, inexistentes o en listas mixtas con identificadores inválidos. La asignación a miembros de otros departamentos se permite únicamente cuando corresponde al administrador general.
- Visibilidad de tareas por autor, responsable, área y tareas no asignadas; denegación a inactivos, y ausencia de perfiles visibles para inactivos y sin sesión.
- `admin_delete_user` **no puede ejecutarse** por un miembro corriente y el administrador general no puede autoeliminarse. No se ejecuta ninguna eliminación autorizada de usuario.
- `delete_library_document`: miembros y administradores de otras áreas reciben rechazo; administradores de IT/RH pueden eliminar únicamente documentos sintéticos de su área; el administrador general puede eliminar los generales. Se verifican rutas devueltas y borrado en cascada de versiones.
- Toda acción positiva de biblioteca ocurre dentro de **`BEGIN`/`ROLLBACK`** y exclusivamente en fixtures de CI, con el rol PostgreSQL `authenticated`. No se ejecutan estas operaciones en producción.

## Límites y trabajo pendiente

Esta matriz comprueba un subconjunto importante de las 28 funciones privilegiadas detectadas en 9c. No es una auditoría completa de seguridad, ni prueba disparadores reales de Auth, Storage, el frontend ni el comportamiento del proyecto Supabase contra conexiones JWT auténticas. Las RPC complejas de CV y mensajes privados requieren fixtures separados, con sus dependencias, sin utilizar datos de personas reales.

No se cambiaron RLS, datos, funciones ni permisos de producción. No se introdujeron cambios de frontend ni caché; OpenCode mantiene independiente el issue #174 sobre versiones de Biblioteca. Reversión: revertir el PR que añade los dos archivos de pruebas, el paso de CI y esta documentación.

**Verificación:** sintaxis y resultados reales se determinan por el job `sql-drafts` del PR; pruebas de navegador/E2E quedan fuera por `AGENTS.md`.

AI-assisted-by: ChatGPT (OpenAI)
