# Optimización de Portal360 · fase 1

## Entrega inicial
- El sondeo de actualización conserva su frecuencia, pero no inicia otro refresco mientras uno está en curso; no cambia los controles de sesión, visibilidad ni acceso.
- Las RPC de perfiles y la hidratación de URLs de buckets independientes dejan de esperar una tras otra. Se conserva el tratamiento de errores y la validez de las URLs existentes.
- `can_view_task` consulta la tarea y el perfil activo en una sola evaluación, en vez de invocar repetidamente helpers de autorización. `get_visible_task_profiles` reutiliza el predicado de visibilidad de la fila. Mismas firmas, permisos, salida y reglas de departamentos/asignación/autoría.
- Pruebas sintéticas de equivalencia lógica para usuarios activos, inactivos, administradores, miembros, múltiple asignación, autoría, sin sesión y tarea inexistente, ejecutadas en PostgreSQL aislado por CI. Caché v183. Reversión: restaurar las dos definiciones previas y revertir los cambios de frontend, conservando el esquema y los registros.

## Próximas entregas
1. Separar el refresco general por módulos; inventariar qué información consume cada vista (incluidos contadores globales), conservar verificación de sesión y evitar caches que sobrevivan a un cambio de usuario/permisos. Medir número de solicitudes y tiempo de carga antes/después.
2. Revisar consultas de tareas y almacenamiento; paginar datos voluminosos sin truncar silenciosamente, mantener filtros y RLS, evitar solicitudes N+1; no cambiar semántica de búsquedas.
3. Revisar índices mediante planes y estadísticas con carga representativa. No eliminar índices solo por un reporte de poco uso ni crear todos los índices sugeridos sin justificar su impacto. Revisar funciones privilegiadas por separado, sin cambios automáticos de permisos.
4. Modularizar archivos grandes en entregas pequeñas, preservando PWA, rutas, dependencias y cobertura. Evitar reescrituras del framework, estilos o módulos ya aprobados.

No se incluyen datos corporativos ni credenciales. La validación visual y medición real desde el navegador quedan pendientes de aprobación/ejecución del propietario.

## Fase 2 · carga y refresco por módulos

La entrega 1 de la lista anterior queda cubierta por esta fase.

- `assets/cloud.js` carga los datos bajo demanda por módulos declarados por vista. `core` (perfiles visibles y avatares) es la base común; `tasks` (tareas, comentarios y `get_visible_task_profiles`) se usa en Resumen, Tablero, Tareas, detalle de tarea, Equipo y Administración general; `resources` en Resumen y Recursos; `library` en Biblioteca; `privateSpace` en Mi espacio; `taskDetail` (historial y adjuntos) solo en el detalle de tarea.
- El sondeo de 30 s, el foco y la navegación verifican la sesión y refrescan únicamente los módulos de la vista activa. La primera visita a una vista carga sus módulos con un skeleton accesible; un fallo muestra un estado de error con reintento.
- Las vistas con datos en caché se revalidan al entrar sin bloquear el primer pintado. Se conservan las URLs firmadas de avatares de perfiles de tareas y de Mi espacio durante la sesión; solo se renuevan al cambiar el avatar o al estar por expirar.
- Caché ligada a la sesión: cerrar sesión limpia todos los módulos (antes quedaban Biblioteca y Mi espacio en memoria); un cambio de usuario, rol, área, superadmin o estado reinicia la caché y recarga solo lo necesario; `clearData()` también limpia filtros de CV.
- `exportData()` es asíncrono y carga los módulos que incluye antes de generar el respaldo. `deleteTask()` consulta los adjuntos de la tarea si el detalle no estaba cargado, para no dejar archivos huérfanos en Storage. `updateTask()` carga tareas si la edición llega sin ese módulo.
- Sin cambios en SQL, RLS, rutas, lógica de negocio ni estilos aprobados. `CACHE_VERSION` v184.

### Solicitudes fijas por refresco (antes / después)

| Vista activa | Antes | Después | Reducción |
| --- | ---: | ---: | ---: |
| Resumen | 18 | 7 | −61 % |
| Tablero, Tareas, Equipo, Administración general | 18 | 5 | −72 % |
| Detalle de tarea | 18 | 7 | −61 % |
| Recursos | 18 | 4 | −78 % |
| Biblioteca | 18 | 6 | −67 % |
| Mi espacio | 18 | 7 | −61 % |
| Perfil, QR, Splan, Inventarios, Resumir CV, Administración de área | 18 | 2 | −89 % |

Antes: 15 consultas de tablas + 2 RPC + 1 lectura de perfil en cualquier vista, más hasta 3 firmas de Storage. Después: 1 lectura de perfil + los módulos de la vista. El volumen descargado baja en mayor proporción porque antes se traían todas las filas de tareas, historial, biblioteca y Mi espacio en cualquier vista. Tiempo real en navegador: pendiente de validación del propietario; no se ejecutaron pruebas de navegador.

Reversión: restaurar `loadData()` y el refresco completo, retirar las llamadas de módulos en `app.js` y revertir `CACHE_VERSION`. Sin cambios de datos ni de seguridad.

## Fase 3 · refresco sin lectura duplicada y limpieza por lotes

- `refreshData()` deja de hacer la lectura individual del perfil: la lista de perfiles del módulo `core` ya incluye al usuario propio activo según `profiles_select` (`id = auth.uid()`) y se usa para verificar estado y permisos. Si el perfil propio no aparece, se consulta `get_my_access_state` como antes para distinguir una cuenta pendiente de un error.
- `deleteTask()` elimina los adjuntos de Storage con una sola llamada `remove(paths)` en lugar de una por archivo.
- Guarda de generación de datos: si la sesión o los permisos se reinician mientras una consulta de módulo está en vuelo, su resultado ya no se aplica ni marca el módulo como cargado.
- Sin cambios de contrato de UI ni de seguridad. `CACHE_VERSION` v185.

| Vista activa | Antes de fase 2 | Fase 2 | Fase 3 |
| --- | ---: | ---: | ---: |
| Resumen | 18 | 7 | 6 |
| Tablero, Tareas, Equipo, Administración general | 18 | 5 | 4 |
| Detalle de tarea | 18 | 7 | 6 |
| Recursos | 18 | 4 | 3 |
| Biblioteca | 18 | 6 | 5 |
| Mi espacio | 18 | 7 | 6 |
| Perfil, QR, Splan, Inventarios, Resumir CV, Administración de área | 18 | 2 | 1 |

Solicitudes fijas por refresco. La limpieza de adjuntos al eliminar una tarea pasa de N llamadas de Storage a 1 cuando hay varios archivos. Tiempo real en navegador: pendiente de validación del propietario.

## Fase 4 · detalle de tarea acotado a la tarea abierta

- El módulo `taskDetail` deja de traer todas las filas de `task_history` y `task_attachments`: al entrar al detalle consulta solo `task_id = <tarea abierta>`. Al cambiar de tarea se reemplaza la caché acotada; una carga en vuelo de otra tarea se descarta por generación de detalle.
- `deleteTask()` consulta los adjuntos de la tarea por `task_id`, sin depender de la caché del detalle.
- `exportData()` conserva el respaldo completo: consulta todas las filas de historial y adjuntos al generar el JSON.
- El detalle sigue haciendo 2 solicitudes (historial y adjuntos), pero el payload baja de «todo el historial y adjuntos del portal» a «solo los de la tarea abierta»; el ahorro crece con el número de tareas e historial acumulado. Sin cambios en SQL, RLS, UI ni contrato de datos. `CACHE_VERSION` v186.

Pendiente para próximas entregas: paginación explícita de tareas, recursos o biblioteca si el volumen lo exige; revisión de índices con planes y carga representativa; y modularización progresiva de `app.js` y `cloud.js` en extracciones pequeñas.

## Fase 5 · concurrencia del detalle y de la sesión

- La carga del detalle comprueba la tarea que sigue visible antes de publicar historial y adjuntos y antes de marcarla como cargada. Las firmas actúan sobre los objetos de esa respuesta y no vuelven a publicar la lista tras operaciones de alta/baja. Las respuestas de otra vista se descartan; volver rápidamente A → B → A permite reutilizar la solicitud de A si aún es válida. No se marca como cargado un resultado descartado.
- Una solicitud de ruta obsoleta no vuelve a pintar ni muestra errores en otra sesión. Si una solicitud vigente terminó sin aplicar sus datos (por navegación), la vista solicita únicamente los módulos pendientes, sin esperar el sondeo de 30 s.
- La generación de sesión se comprueba antes de iniciar módulos tras cargar perfiles y después de operaciones asíncronas de verificación de acceso e hidratación. Se reinicia el estado de carga de la vista al mostrar autenticación, cuenta pendiente o arranque.
- Sin cambios en SQL, RLS, permisos, estilos, Inventarios o Resumir CV. El número de consultas en navegación normal se conserva; las respuestas de detalle que ya no corresponde mostrar no desencadenan solicitudes adicionales de firmas. Caché v187.
- Validación pendiente del propietario: cambiar A → B → A con red lenta; repetir con A ya en caché, cambiar a otra vista en medio del refresco, cerrar/reabrir sesión e intentar con una cuenta distinta o pendiente; comprobar detalle, adjuntos, edición y errores/reintentos. No se ejecutan pruebas del portal ni navegador por AGENTS.md.
- Reversión: revertir el PR completo; no requiere restaurar datos ni SQL.

## Fase 6 · diagnóstico SQL y optimización de RLS

Diagnóstico de solo lectura con el MCP de Supabase (sin datos de negocio):
- Asesores: `unindexed_foreign_keys` (14, en inventario, notificaciones y mensajes) y `unused_index` (53). No se eliminó ningún índice por poco uso ni se crearon todos los sugeridos; tampoco se tocaron inventario, CV ni permisos.
- `pg_stat_statements` mostró consultas de lectura/conteo sobre comentarios, historial y adjuntos con tiempos desproporcionados para tablas pequeñas y millones de `seq_scan` sobre `profiles`.
- `EXPLAIN (ANALYZE, BUFFERS)` como `authenticated` mostró que las políticas SELECT reevaluaban por fila `is_active()`, `can_view_task(task_id)`, `can_view_task_row_ids(...)`, `can_view_library_department(...)`, `is_private_space_member()` y `is_*()`. Esas funciones `SECURITY DEFINER` consultan `profiles` en cada fila. Las lecturas y los volúmenes actuales son pequeños (decenas de filas) y quedan lejos del límite de filas de PostgREST; no se añadió paginación porque truncaría KPIs, búsqueda local o Tablero, o exigiría una arquitectura mayor.

Cambio aplicado (13 políticas SELECT; mismas reglas de acceso, sin tocar escrituras, funciones ni permisos):
- `tasks_select_visible`: equivalente a `can_view_task_row_ids(department, assignee_ids, created_by)` con el contexto de sesión en InitPlan (`(select public.is_active())`, `(select auth.uid())`, `is_super_admin`, `is_admin`, `current_department`) y comparaciones por fila de `department`, `assignee_ids` y `created_by`.
- `comments_select_visible`, `task_history_select_visible`, `task_attachments_select_visible`: `task_id in (select id from public.tasks)`. La política SELECT de `tasks` (misma regla que `can_view_task`) se resuelve una vez por consulta como subplan hash.
- `resources_select_active`, `profiles_select`, `library_documents_select_department`, `library_folders_select_department`: contexto de sesión envuelto en `(select ...)`; se conserva la condición por fila de audiencia o departamento.
- `library_versions_select_department`: `document_id in (select id from public.library_documents)` (evita evaluar dos veces la política de documentos).
- `private_space_entries/images/replies/reactions_select_members`: `(select public.is_private_space_member())`.
- `supabase/schema.sql` actualizado. La migración operativa se aplicó fuera del repo con el MCP de Supabase. Reversión: `ALTER POLICY` de las 13 políticas a sus definiciones previas capturadas de `pg_policies`; no requiere cambios de datos.

Medición (EXPLAIN ANALYZE en caliente, administrador general activo; Execution Time y `shared hit`):
| Consulta | Antes | Después |
| --- | --- | --- |
| tareas | 1.036 ms · 30 buffers | 0.440 ms · 5 buffers |
| comentarios | 3.469 ms · 270 buffers | 0.491 ms · 7 buffers |
| historial | 2.361 ms · 187 buffers | 0.433 ms · 6 buffers |
| adjuntos | 1.341 ms · 65 buffers | 0.400 ms · 6 buffers |
| recursos | 0.544 ms · 17 buffers | 0.353 ms · 3 buffers |
| documentos de biblioteca | 0.348 ms · 9 buffers | 0.389 ms · 3 buffers |
| versiones de biblioteca | 0.623 ms · 18 buffers | 0.392 ms · 4 buffers |
| entradas de Mi espacio | 0.449 ms · 18 buffers | 0.223 ms · 3 buffers |
| perfiles | 0.433 ms · 6 buffers | 0.343 ms · 3 buffers |

En tablas de pocas filas el tiempo absoluto es bajo y las diferencias sub-milisegundo son ruido; el trabajo por fila y los buffers bajan de forma consistente y el ahorro crece con el número de filas. La tabla `library_folders` (vacía) no mostró diferencia relevante.

Equivalencia: prueba transaccional con `ROLLBACK` y datos sintéticos (8 perfiles: admin general, admin de IT, admin de RH, miembros de General/IT/RH activos e inactivos; tareas con y sin responsables, multirresponsables, creador y autoría; comentarios, historial, adjuntos, recursos de las 5 audiencias y biblioteca con documentos/versiones en las 3 áreas). Se compararon conteo y hash de claves naturales de las filas visibles antes y después por perfil: 8/8 iguales, 0 diferencias.

Notas de coordinación:
- Sin cambios de frontend: `CACHE_VERSION` sigue en v187. Validación visual y tiempos reales en navegador quedan para el propietario.
- Se detectó una diferencia previa entre producción y `schema.sql` en `library_categories_select_active` y las políticas de gestión de `library_categories`; está fuera del alcance de esta fase y no se modificó. Reconciliar con ChatGPT antes de cualquier cambio.


## Fase 9a · conciliación inicial del esquema y del historial

Entrega independiente de la fase 7 de modularización. Se comparó el catálogo de políticas públicas de producción con las definiciones estáticas y los dos bloques de políticas dinámicas de `schema.sql`. Tras los ajustes, coinciden las 91 políticas públicas por tabla, nombre y operación (incluidas las 11 creadas dinámicamente). Esta coincidencia no constituye una auditoría completa de predicados, funciones, grants, Storage o estructuras.

- Biblioteca: se refleja en `schema.sql` la política de lectura y las tres políticas de gestión por operación que ya estaban desplegadas en `library_categories`. Se conserva el criterio de usuario activo/administrador general y la gestión exclusiva del administrador general. Se elimina del esquema la creación de la política general anterior y se conserva su DROP de compatibilidad. No se ejecutó DDL en Biblioteca ni se modificaron permisos de categorías o registros.
- Historial de tareas: se restauró en producción el contrato de solo lectura del cliente que ya documentaban `schema.sql` y `SECURITY.md`. Migración operativa `20261220004805_restore_task_history_read_only_contract`, fuera del repositorio. Se verificó que el frontend solo consulta el historial, que el trigger `tasks_history` está activo y que el propietario de `log_task_history()` (SECURITY DEFINER) tiene permiso para escribir. La migración elimina una política de inserción heredada y limita los privilegios efectivos de `authenticated` a SELECT. No altera la política de lectura ni los datos existentes; `service_role` no se modifica. La migración incluye una comprobación transaccional de privilegios y del trigger.
- Verificación posterior: RLS habilitada, solo política SELECT del historial; `authenticated` no tiene INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES ni TRIGGER, `anon` no tiene privilegios; el trigger sigue habilitado y su propietario conserva INSERT. Los asesores de seguridad conservan los mismos tres avisos preexistentes; ninguno nuevo.
- Reversión: el cambio de Biblioteca es exclusivamente documental/de referencia y se puede revertir en Git. El ajuste de historial fue aplicado en producción para cumplir el contrato documentado; cualquier restauración de privilegios anteriores requiere verificar una dependencia legítima y revisar seguridad, no se revierte automáticamente con el PR. No requiere restauración de datos.
- Sin cambios en frontend, CSS, Inventarios ni CV; caché permanece v187 en esta entrega. Validación manual pendiente del propietario: crear/editar una tarea y confirmar que el historial automático aparece; abrir Biblioteca y gestionar categorías con admin general, consultar con miembro activo y comprobar que conserva acceso de lectura.

## Fase 7 · modularización progresiva: utilidades de formato

Primera extracción pequeña de `assets/app.js` a un archivo clásico sin build ni dependencias, cargado antes que `app.js` con `<script defer>`.

- Nuevo `assets/format.js` (IIFE `'use strict'`) expone `window.PortalFormat` congelado con `plural`, `truncate`, `formatLongDate`, `formatDateShort`, `formatCreatedAt`, `timeAgo`, `isThisWeek` y `formatBytes`. Son funciones puras sin DOM, Supabase ni estado; el código se movió literal desde `app.js`.
- `assets/app.js` conserva los mismos nombres locales mediante alias de `window.PortalFormat`; no cambian las llamadas, plantillas, estados, cachés, guardas de concurrencia, contratos de `window.DB`, rutas, permisos ni estilos.
- `index.html` carga `assets/format.js` antes de `assets/app.js`; `assets/test-bootstrap.js` lo incluye en la misma posición para el portal de pruebas; `sw.js` lo añade al precache del shell y sube `CACHE_VERSION` de v187 a v188. Sin peticiones extra después de la precarga.
- `assets/cloud.js` no se tocó. Sin cambios en inventarios, CV, SQL, Supabase ni `schema.sql`.

Medición (LF, bytes UTF-8; la modularidad no implica mejora de velocidad):
| Archivo | Antes | Después |
| --- | ---: | ---: |
| `assets/app.js` | 8873 líneas · 421 324 B | 8804 líneas · 419 006 B |
| `assets/cloud.js` | 4393 líneas · 193 382 B | igual |
| `assets/format.js` | — | 95 líneas · 3 230 B |
| Total JS | 13 266 líneas · 614 706 B | 13 292 líneas · 615 618 B (+0.15 % por cabecera y alias del módulo) |

Interfaz: `window.PortalFormat.{plural(n, one, many), truncate(text, max), formatLongDate(), formatDateShort(iso), formatCreatedAt(iso), timeAgo(iso), isThisWeek(iso), formatBytes(bytes)}`.

Verificación: `node --check` de `app.js`, `format.js`, `test-bootstrap.js` y `sw.js`; prueba de humo en Node de las 8 funciones (12/12: plural, truncado, tamaños B/KB/MB, entradas vacías o inválidas y formato ISO); CI del PR. No se ejecutaron pruebas de navegador ni E2E. La primera visita descarga `format.js` una vez y el service worker lo sirve desde caché.

Reversión: revertir el PR (eliminar `format.js`, devolver las funciones a `app.js`, quitar el script de `index.html`, `test-bootstrap.js` y el precache de `sw.js`, y volver `CACHE_VERSION` a v187). Sin cambios de datos ni permisos.

Siguientes candidatos: (1) helpers puros de color/apariencia (`normalizeHex`, `hexToRgb`, `rgbToHex`, `mixHex`) a `assets/color.js`; (2) utilidades puras de recursos (`resourceHost`, `resourceInitial`); (3) helpers de rol/permisos de solo lectura (`isHrUser`, `isItUser`, `isSuperAdmin`, `isAreaAdmin`, `roleLabel`, `departmentLabel`) una vez acordado su contrato; (4) vistas de autenticación fuera de `app.js` en una extracción posterior con prueba de contrato. Evitar extraer bloques que dependan de `state` o del DOM sin interfaz explícita.

## Fase 7b · color y utilidades de recursos

Segunda extracción pequeña desde `assets/app.js`, sin cambios de comportamiento ni de diseño.

- Nuevo `assets/color.js` (IIFE `'use strict'`, sin dependencias) expone `window.PortalColor` congelado con `normalizeHex`, `hexToRgb`, `rgbToHex` y `mixHex`, movidos literalmente desde `app.js`. `shadeHex`, `relativeLuminance` y `contrastInk` permanecen en `app.js` y consumen esos alias.
- `assets/format.js` amplía `window.PortalFormat` con `resourceHost` y `resourceInitial` (mismo código que en `app.js`; `resourceHost` usa el constructor estándar `URL` y devuelve la entrada si no es una URL válida).
- `assets/app.js` conserva los mismos nombres locales mediante alias de `window.PortalColor` y `window.PortalFormat`; no cambian llamadas, plantillas, estados, permisos, contratos ni estilos.
- `index.html` carga `assets/color.js` antes de `assets/format.js` y `assets/app.js`; `assets/test-bootstrap.js` añade `assets/color.js` en la misma posición; `sw.js` añade `./assets/color.js` al precache del shell y sube `CACHE_VERSION` de v188 a v189.
- `assets/cloud.js` no se tocó. Sin cambios en inventarios, CV, SQL, Supabase ni `schema.sql`.

Medición (LF, bytes UTF-8; la modularidad no implica mejora de velocidad):
| Archivo | Antes | Después |
| --- | ---: | ---: |
| `assets/app.js` | 8804 líneas · 419 006 B | 8768 líneas · 418 099 B |
| `assets/cloud.js` | 4393 líneas · 193 382 B | igual |
| `assets/format.js` | 95 líneas · 3 230 B | 110 líneas · 3 608 B |
| `assets/color.js` | — | 44 líneas · 1 283 B |
| Total JS | 13 292 líneas · 615 618 B | 13 315 líneas · 616 372 B (+0.12 %) |

Interfaz: `window.PortalColor.{normalizeHex(value, fallback), hexToRgb(hex), rgbToHex(r, g, b), mixHex(first, second, weightFirst)}` y `window.PortalFormat.{resourceHost(url), resourceInitial(resource)}` además de las utilidades de la fase 7.

Verificación: `node --check` de `app.js`, `color.js`, `format.js`, `test-bootstrap.js` y `sw.js`; prueba de humo en Node de las funciones nuevas y las existentes (13/13: normalización, RGB, mezcla con pesos extremos, host con/sin `www`, URL inválida, inicial y respaldo `?`); CI del PR. No se ejecutaron pruebas de navegador ni E2E.

Caché del shell: `sw.js` sirve scripts y estilos con `networkFirst`, por lo que el precache no elimina por sí solo las peticiones de red y puede haber mezcla de versiones entre archivos durante un despliegue. En esta entrega no se cambia esa estrategia; queda para la revisión separada de caché PWA acordada con ChatGPT. El nuevo `color.js` sigue el mismo orden de carga y precache que `format.js`.

Reversión: revertir el PR (eliminar `assets/color.js`, devolver las cuatro funciones de color a `app.js`, retirar `resourceHost`/`resourceInitial` de `format.js` y devolverlas a `app.js`, quitar el script de `index.html`, `test-bootstrap.js` y el precache, y volver `CACHE_VERSION` a v188). Sin cambios de datos ni permisos.

Próximos candidatos acordados: no extraer autenticación ni helpers de roles sin coordinar antes con ChatGPT; posibles siguientes pasos son `assets/color.js` ampliado con `shadeHex`/luminancia/contraste si se acuerda el contrato, o un módulo de vistas con pruebas de contrato.


## Fase 8a · shell PWA coherente y actualizaciones explícitas

- `sw.js` v190 precarga `assets/rich-text.js`, que faltaba aunque `index.html` lo utiliza. `APP_SHELL` incluye las dependencias estáticas usadas para la carga ordinaria (incluidos `assets/color.js` y `assets/format.js`).
- La navegación al portal (`./` y `index.html`) usa su HTML **del caché de la versión activa**, junto con sus scripts/estilos/imágenes precargados. Se evita mezclar HTML recuperado por red con scripts de un despliegue distinto mientras una versión está activa.
- Los assets del shell se sirven desde su caché validada; no se hacen peticiones repetidas a GitHub Pages por cada script, hoja de estilos, fuente o imagen estática. La nueva versión descarga el shell durante su instalación y no se activa si la precarga falla.
- Los `?v=N` de iconos estáticos apuntan a su entrada precargada. Rutas fuera del shell (incluidos `test.html` y archivos dinámicos del mismo origen) se sirven por red **sin caché del service worker**. Las solicitudes de Supabase son de otro origen y siguen sin interceptarse.
- `assets/pwa.js` muestra el aviso de actualización y envía `SKIP_WAITING` **cuando el propietario pulsa «Recargar»**. La pestaña espera `controllerchange` antes de recargar. Una actualización activada por otra pestaña muestra el aviso en lugar de interrumpir formularios. Se conserva la recarga normal cuando no hay worker en espera.
- Sin cambios de SQL, RLS, inventarios, CV, estilos ni contratos `window.DB`. El incremento de versión es `v189 → v190`. No se añadieron dependencias ni herramientas.

**Limitación importante:** la precarga no incluye una verificación criptográfica de todos los recursos. Un despliegue parcial de GitHub Pages podría responder archivos de revisiones diferentes durante la instalación; el cambio garantiza que una pestaña controlada no mezcla versiones por solicitudes posteriores de `networkFirst`, pero no una atomicidad global del alojamiento. La primera visita sin control del service worker sigue siendo de red. Tampoco se garantiza una mejora de tiempo real sin medición de navegador.

**Checklist del propietario:** tras publicar, abrir Portal360 con red y comprobar Tareas/Recursos/Biblioteca/Mi espacio e inventarios; recargar y comprobar uso sin red (shell disponible; Supabase requiere red); actualizar con dos pestañas abiertas y comprobar que el aviso no interrumpe una edición, que al pulsarlo se carga la nueva versión; comprobar página de pruebas `test.html` independiente; en DevTools comprobar ausencia de nuevas peticiones a GitHub Pages para scripts/estilos ya precargados. No se ejecutaron pruebas del portal, de navegador ni E2E según `AGENTS.md`.

**Reversión:** revertir los cambios en `sw.js` y `assets/pwa.js`, publicar una versión de caché **nueva** (no reutilizar v189/v190) para que los navegadores la detecten; permitir que el worker previo termine la transición mediante el aviso. No hay cambios de datos ni SQL.

## Corrección visual · tarjeta «Activos relacionados» en el detalle de tarea (#161)

- `assets/app.js`: el contenedor `#task-asset-links-root` recibe `class="task-asset-links"` dentro de la tarjeta `card detail-card` para aplicar los estilos del detalle sin depender de las clases internas de inventario.
- `assets/nexus.css`: bloque con alcance `.nexus-app .nexus-task .detail-card .task-asset-links` que replica el cuerpo de Descripción/Adjuntos: padding `14px 18px 16px`, avisos `12px/1.6` en `--muted`, alertas `inv-status` con padding/borde/radio propios, controles alineados al inicio, paneles internos con borde `--line`, radio 12 px, padding `12px 14px` y jerarquía tipográfica 12.5/11.5/11 px. Solo usa tokens (`--surface`, `--line`, `--muted`, `--text-2`, `--ink`, `--primary`), por lo que cubre claro y oscuro. Cubre estado inicial (aviso + «Consultar activos relacionados»), carga, vacío, error con «Reintentar», paginación/«Actualizar» y lista de activos; `min-width:0` y `overflow-wrap:anywhere` evitan desbordes en móvil.
- No se modificó `assets/inventory-workspace.js` ni las acciones, permisos, advertencia de reparación o lógica de inventarios. Sin cambios de SQL/Supabase.
- `CACHE_VERSION` v190 → v191. Reversión: revertir el PR (retirar la clase y el bloque CSS; volver a v190). Verificación: `node --check assets/app.js` y CI; sin pruebas de navegador (queda checklist del propietario).

## Fase 10a · modularización de vistas y pruebas de contrato permanentes

Inventario de dependencias (revisión estática; sin cambios de carga):
- `assets/app.js` depende de `window.DB` (sesión, perfiles, tareas, recursos, biblioteca, CV, notificaciones y espacio privado), `window.Icons.icon`, `window.CvCore`, `window.RichText`, `window.PortalFormat`, `window.PortalColor`, `window.PortalView`, `window.QRTool`, `window.SplanTool`, `window.InventoryWorkspace`, `window.EMOJI_GROUPS`, `window.EmojiShortcuts` y `window.APP_CONFIG` (solo lectura). Sin bundler: scripts clásicos `defer` en orden.
- `assets/cloud.js` depende de `window.supabase`, `window.APP_CONFIG`, `window.localStorage`, `window.crypto` y `window.InventoryImport`; expone `window.DB` con constantes (`STATUSES`, `PRIORITIES`, `AVATAR_COLORS`) y métodos de sesión/datos/storage. No usa DOM.
- Módulos extraídos: `format.js` y `color.js` son puros; `view-components.js` consume `Icons.icon`, `DB.escapeHtml`, `DB.STATUSES`, `DB.PRIORITIES` y `PortalFormat.plural`; `app.js` consume todos mediante alias locales.
- Candidatos siguientes tras acuerdo: vistas de recursos (estado/DB), listados/tablas, vistas de autenticación con contrato explícito y helpers de roles/perfiles (coordinar antes). Inventarios y CV quedan fuera.

Cambio:
- Nuevo `assets/view-components.js` (IIFE `'use strict'`, sin dependencias nuevas): `window.PortalView` congelado con `viewHead`, `emptyState`, `statCard`, `chartCardHTML`, `statusBarsHTML`, `areaChartHTML` y `priorityDonutHTML`, movidos literalmente desde `app.js`.
- `assets/app.js`: alias locales a `window.PortalView`; sin cambios en llamadas, plantillas, estados, guardas de concurrencia de fase 5, permisos, estilos ni contratos.
- `index.html` y `assets/test-bootstrap.js`: cargan `assets/view-components.js` antes de `app.js`. `sw.js`: precache del nuevo archivo y `CACHE_VERSION` v191 → v192.
- Pruebas permanentes: `tests/view-components.test.cjs` (Node `node:test`, sin dependencias) con 8 pruebas de contrato (API congelada, `viewHead`, `emptyState`, `statCard`, `chartCardHTML`, `statusBarsHTML`, `areaChartHTML`, `priorityDonutHTML`: vacío, porcentajes, orden, plural, escaping de atributos/títulos y paradas del donut). Se ejecutan en CI (`.github/workflows/integration-release-validation.yml`, job `edge-functions`) junto a `node --check assets/view-components.js`.

Medición (LF, bytes UTF-8; modularidad no equivale a velocidad):
| Archivo | Antes | Después |
| --- | ---: | ---: |
| `assets/app.js` | 8768 líneas · 418 141 B | 8661 líneas · 413 130 B |
| `assets/cloud.js` | 4393 líneas · 193 382 B | igual |
| `assets/format.js` + `assets/color.js` | 154 líneas · 4 891 B | igual |
| `assets/view-components.js` | — | 138 líneas · 6 103 B |
| Total JS de shell | 13 315 líneas · 616 414 B | 13 346 líneas · 617 506 B (+0.18 %) |
| `tests/view-components.test.cjs` | — | 147 líneas · 7 616 B |

Verificación: `node --check` de `app.js`, `view-components.js`, `test-bootstrap.js` y `sw.js`; `node --test tests/view-components.test.cjs` 8/8; CI completo. Sin pruebas de navegador ni E2E.

Reversión: revertir el PR (eliminar `view-components.js` y su prueba, devolver las funciones a `app.js`, quitar el script de `index.html`/`test-bootstrap.js`, el precache y las líneas de CI, y volver `CACHE_VERSION` a v191). Sin cambios de datos, SQL ni permisos.

## Fase 10b · renderizado de listas sin reemplazos idénticos (#165)

Problema medible (revisión estática de `assets/app.js`; sin navegador):
- `refreshBoard`, `refreshList`, `refreshResources` y `refreshLibrary` asignaban `innerHTML` en cada evento. Se disparan en cada tecla de búsqueda (`onInput`), en filtros (`applyFilter`), al alternar favoritos y al navegar carpetas de Biblioteca.
- Casos reproducibles con HTML derivado idéntico: teclear caracteres adicionales cuando la búsqueda ya no tiene resultados (`Sin resultados`), cambios de mayúsculas o espacios que no alteran la consulta normalizada, o refrescar la misma vista. Cada evento destruía y recreaba tarjetas, enlaces, iconos y nodos del contenedor aunque el resultado fuera el mismo.
- Resumen (`viewDashboard`) no tiene refresco parcial: solo se repinta en `render()` cuando cambian datos o ruta; no se modificó.

Cambio:
- `assets/view-components.js`: nuevo `PortalView.updateHTML(el, html)` en el contrato congelado. Usa un `WeakMap` por elemento para recordar el último HTML escrito y omitir la asignación cuando coincide; devuelve `true` si escribió y `false` si omitió o la entrada no es válida. La caché vive con el elemento: al reconstruir la vista o cambiar de sesión hay contenedores nuevos y nunca se reutiliza HTML entre sesiones.
- `assets/app.js`: alias local `updateHTML` y uso en `refreshBoard`, `refreshList`, `refreshResources` y `refreshLibrary`. `refreshBoard` conserva el contrato de llevar cada columna al inicio en cambios de búsqueda/filtro aun cuando el HTML se omite (recorre `.board-col-body` solo en ese caso). Sin cambios en plantillas, estado, filtros, contadores, guardas de concurrencia de fase 5, permisos, accesibilidad ni estilos.
- `sw.js`: `CACHE_VERSION` v192 → v193; sin cambios de estrategia PWA ni de precache (no hay scripts nuevos).
- `tests/view-components.test.cjs`: 4 pruebas nuevas (12 en total): `updateHTML` omite HTML idéntico, escribe al cambiar y al volver al estado anterior, aísla contenedores/sesiones y rechaza entradas ausentes o no textuales; además comprueba estáticamente que los cuatro refrescos usan `updateHTML`, leen su contenedor correcto y no asignan `innerHTML` directo. CI ya ejecuta la prueba.

Medición (determinista, sin navegador; LF y bytes UTF-8):
| Archivo / escenario | Antes | Después |
| --- | ---: | ---: |
| `assets/app.js` | 8661 líneas · 413 130 B | 8666 líneas · 413 332 B |
| `assets/view-components.js` | 138 líneas · 6 103 B | 152 líneas · 6 606 B |
| `assets/cloud.js` | 4393 líneas · 193 382 B | igual |
| `assets/format.js` + `assets/color.js` | 154 líneas · 4 891 B | igual |
| Total JS de shell | 13 346 líneas · 617 506 B | 13 365 líneas · 618 211 B (+0.11 %) |
| `tests/view-components.test.cjs` | 147 líneas · 7 616 B | 214 líneas · 10 360 B |
| Simulación unitaria: 6 refrescos con HTML idéntico en 4 contenedores (24 llamadas) | 24 asignaciones `innerHTML` | 4 asignaciones (-83.3 %) |

La simulación carga el `assets/view-components.js` real con contenedores falsos que cuentan escrituras; no mide tiempos de navegador. El primer refresco de cada contenedor escribe (la caché empieza vacía tras el render inicial) y los 5 siguientes se omiten.

Verificación: `node --check` de `assets/app.js`, `assets/view-components.js` y `sw.js`; `node --test tests/view-components.test.cjs` 12/12; CI completo. Sin pruebas de navegador ni E2E.

Reversión: revertir el PR (retirar `updateHTML` y sus pruebas, volver las cuatro asignaciones directas en `assets/app.js`, y bajar `CACHE_VERSION` a v192). Sin cambios de datos, SQL ni permisos.

Checklist manual del propietario:
1. Recargar una vez (service worker v193) y revisar Resumen, Tablero, Tareas, Recursos y Biblioteca en claro y oscuro.
2. En Tareas y Tablero, buscar un término sin resultados y seguir escribiendo: la vista no debe parpadear; al cambiar filtros debe repintarse y, en Tablero, las columnas deben volver al inicio.
3. En Recursos, alternar favoritos, categoría y búsqueda: tarjetas, orden, botones y contadores deben quedar iguales. En Biblioteca, entrar/salir de carpetas, buscar y limpiar filtros.
4. Confirmar que el buscador conserva el foco, sin errores en consola, y revisar en móvil.

Próximos candidatos: medir antes de optimizar el costo de derivar HTML (`resourceResultsHTML`, `libraryBrowserHTML`) por tecla; valorar debounce solo si el propietario acepta el cambio de comportamiento. Extracciones de vistas de autenticación/roles quedan fuera hasta coordinar con ChatGPT; inventarios y CV fuera.

## Fase 10c · omitir derivaciones HTML redundantes en búsquedas y filtros (#168)

Problema y evidencia reproducible (sin navegador):
- Aunque `updateHTML` ya omitía escrituras idénticas, `onInput` y `applyFilter` invocaban siempre `refreshBoard`, `refreshList`, `refreshResources` o `refreshLibrary`: se ejecutaban filtrado, orden, lecturas a `DB` y construcción del HTML completo antes de comparar.
- Casos reproducibles con la misma entrada efectiva (tras `trim().toLowerCase()`): secuencias como `plan`, `plan `, `Plan`, `PLAN `; filtros reaplicados con el mismo valor (`applyFilter('board-assignee','all')` repetido); y búsqueda en Biblioteca estando dentro de una carpeta, que debe salir de ella aunque la consulta normalizada no cambie.
- Medición con un arnés Node que carga `assets/app.js` real en `vm` con DOM/DB falsos (mismos fixtures y secuencias; 6 eventos de búsqueda por vista y 4 filtros repetidos):

| Escenario | Antes: derivaciones HTML (`updateHTML`) · lecturas | Después | Omitido |
| --- | --- | --- | --- |
| Búsqueda Tablero (6 eventos, 2 consultas efectivas) | 6 derivaciones · 12 `getTasks` | 2 · 4 | 4 derivaciones · 8 `getTasks` |
| Búsqueda Lista (6 eventos, 2 consultas efectivas) | 6 · 12 `getTasks` | 2 · 4 | 4 · 8 |
| Búsqueda Recursos (6 eventos, 2 consultas efectivas) | 6 · 6 `getResources` · 280 `isResourceFavorite` | 2 · 2 · 70 | 4 · 4 · 210 |
| Búsqueda Biblioteca (6 eventos, 2 consultas efectivas) | 6 · 6 `getLibraryDocuments` · 22 `getCurrentLibraryVersion` | 2 · 2 · 7 | 4 · 4 · 15 |
| Filtro repetido mismo valor (4 llamadas) | 4 derivaciones · 8 `getTasks` | 0 · 0 | 4 · 8 |
| Biblioteca dentro de carpeta + espacio | 1 derivación · 1 `getLibraryDocuments` | 1 · 1 | 0 (se conserva la salida de carpeta) |

Son conteos deterministas de llamadas en el arnés unitario, no tiempos ni porcentajes de navegador. El caso de Recursos mide además lecturas de favoritos dentro del orden y render (solo se ejecuta una derivación con resultados tras omitir las repetidas).

Cambio:
- `assets/view-components.js`: `PortalView.normalizeSearch(value)` (`trim().toLowerCase()` y `null`/`undefined` → `''`) y `PortalView.searchChanged(previous, next)` en el contrato congelado; los filtros de Tablero, Lista, Recursos y Biblioteca usan la misma normalización. `updateHTML` ahora guarda además la identidad de los hijos directos escritos: si otro código reemplaza, agrega o quita hijos (`innerHTML`, `textContent`, `append`), la comprobación falla y reescribe el HTML en vez de omitirlo. Sigue siendo una caché `WeakMap` por elemento vivo, sin reutilizar HTML entre vistas, usuarios ni sesiones.
- `assets/app.js`: `onInput` actualiza siempre el valor crudo del estado, pero solo llama al refresco si cambió la consulta efectiva; en Biblioteca también refresca si había una carpeta abierta (para salir de ella). `applyFilter` vuelve sin refrescar cuando el valor ya estaba seleccionado; si cambia, actualiza y refresca. Búsqueda inmediata sin debounce; sin cambios en orden, contadores, permisos, plantillas, foco, accesibilidad, estilos ni concurrencia.
- `sw.js`: `CACHE_VERSION` v193 → v194; sin cambios de estrategia PWA ni precache (no hay scripts nuevos).
- `tests/view-components.test.cjs`: 15 pruebas (3 nuevas): invalidación de `updateHTML` ante reemplazo/alteración externa de hijos, normalización de búsqueda y `searchChanged`.
- `tests/view-render-recalc.test.cjs`: 6 pruebas permanentes (`node:test`, sin dependencias) que cargan `assets/app.js` real en `vm` con DOM/DB falsos y ejecutan `onInput`, `applyFilter`, `refresh*` y `updateHTML`: verifican los conteos anteriores, la consulta cruda preservada en estado, la salida de carpeta en Biblioteca y que un cambio real sí refresca. CI las ejecuta en el job `edge-functions`.

Medición de archivos (LF, bytes UTF-8):
| Archivo | Antes | Después |
| --- | ---: | ---: |
| `assets/app.js` | 8666 líneas · 413 332 B | 8677 líneas · 413 983 B |
| `assets/view-components.js` | 152 líneas · 6 606 B | 178 líneas · 7 538 B |
| `assets/cloud.js` | 4393 líneas · 193 382 B | igual |
| `assets/format.js` + `assets/color.js` | 154 líneas · 4 891 B | igual |
| Total JS de shell | 13 365 líneas · 618 211 B | 13 402 líneas · 619 794 B (+0.26 %) |
| `tests/view-components.test.cjs` | 214 líneas · 10 360 B | 261 líneas · 12 259 B |
| `tests/view-render-recalc.test.cjs` | — | 316 líneas · 13 929 B |

Verificación: `node --check` de `assets/app.js`, `assets/view-components.js` y `sw.js`; `node --test tests/view-components.test.cjs` 15/15; `node --test tests/view-render-recalc.test.cjs` 6/6; CI completo. Sin pruebas de navegador ni E2E.

Reversión: revertir el PR (retirar `normalizeSearch`/`searchChanged` y la validación de hijos de `updateHTML`; restaurar llamadas directas en `onInput`/`applyFilter` y la normalización anterior en los filtros; quitar la prueba nueva y `CACHE_VERSION` a v193). Sin cambios de datos, SQL ni permisos.

Checklist manual del propietario:
1. Recargar una vez (service worker v194) y revisar Tablero, Tareas, Recursos y Biblioteca en claro/oscuro.
2. En Tablero y Tareas, escribir una búsqueda y luego agregar espacios o cambiar mayúsculas: la lista no debe parpadear ni perder foco; al cambiar la consulta real o un filtro debe actualizarse al instante y, en Tablero, las columnas volver al inicio.
3. Reaplicar un filtro con el mismo valor (si la interfaz lo permite) no debe alterar la vista; al elegir otro valor sí debe refrescar.
4. En Biblioteca, entrar en una carpeta y escribir un espacio en el buscador: debe salir de la carpeta mostrando el resultado de búsqueda; alternar carpetas, categorías y búsquedas debe conservar el comportamiento.
5. Revisar consola y móvil; confirmar que no hay regresiones de permisos, contadores ni tema.

Próximos candidatos: evaluar con medición previa la resolución única de favoritos en Recursos (`isResourceFavorite` repetido en orden/render) y las consultas de versiones/carpetas en Biblioteca dentro de cada render; sin cachés entre sesiones. Inventarios, CV, autenticación y SQL quedan fuera hasta coordinar con ChatGPT.

## Fase 10d · favoritos de Recursos resueltos una vez por render (#170)

Contexto y flujo elegido:
- `resourceResultsHTML` llamaba a `DB.isResourceFavorite` dentro del filtro «Favoritos», en cada comparación del orden y otra vez por cada tarjeta. Con 12 recursos y 4 favoritos se contabilizaron 70 lecturas por render; el comparador consultaba el arreglo de favoritos repetidamente.
- Se eligió este flujo por alto beneficio (afecta cada render de Recursos con o sin búsqueda) y bajo riesgo; Biblioteca queda como candidato medido sin tocar en esta fase.

Cambio:
- `assets/app.js` (`resourceResultsHTML`): tras filtrar por búsqueda/categoría se crea un `Set` local con `DB.getResourceFavorites()` (solo si hay coincidencias), se calcula `favorite` una vez por recurso y se reutiliza en el filtro «Favoritos», el orden estable (favoritos primero, mismo comparador) y el render de la tarjeta. El `Set` y el arreglo de decoración se crean y se descartan dentro de la misma llamada; no hay caché persistente entre renders, rutas ni sesiones. Los datos de permisos (`visibleResources`, `canManageResource`), contadores, textos, estrellas/aria y plantillas no cambian.
- `sw.js`: `CACHE_VERSION` v194 → v195; sin cambios de estrategia PWA ni precache.
- `tests/view-render-recalc.test.cjs`: 9 pruebas (3 nuevas) con el arnés `vm` sobre `assets/app.js` real: favoritos resueltos una sola vez (`isResourceFavorite` = 0, `getResourceFavorites` = 1), orden estable y estado de estrella; actualización de favoritos entre derivaciones sucesivas (sin caché); y cambio de permisos superadmin → miembro General → miembro RH comprobando tarjetas, contadores y orden. Fixtures con audiencias `everyone`/`hr`/`it`/`both`.
- `docs/performance-roadmap.md`: esta sección.

Medición determinista (arnés Node con DOM/DB falsos, un render por escenario; el HTML resultante conserva el mismo hash y orden antes/después):
| Escenario | Antes: `isResourceFavorite` · `getResourceFavorites` | Después | Resultado |
| --- | --- | --- | --- |
| Superadmin, 12 recursos, 4 favoritos | 70 · 0 | 0 · 1 | 12 tarjetas, mismo orden/hash |
| Filtro «Favoritos» | 22 · 0 | 0 · 1 | 4 de 12, mismo orden/hash |
| Búsqueda «guía» | 9 · 0 | 0 · 1 | 3 de 12, mismo orden/hash |
| Categoría «General» | 26 · 0 | 0 · 1 | 6 de 12, mismo orden/hash |
| Miembro General (6 visibles) | 26 · 0 | 0 · 1 | 6 tarjetas, mismo hash |
| Miembro RH (9 visibles) | 43 · 0 | 0 · 1 | 9 tarjetas, mismo hash |
| Tras mutar favoritos a r1, r4, r9 | 64 · 0 | 0 · 1 | Nuevo orden/estado aplicado |
| Tras mutación, filtro «Favoritos» | 19 · 0 | 0 · 1 | 3 tarjetas r1, r4, r9 |
| Búsqueda sin resultados | 0 · 0 | 0 · 0 | Estado vacío, mismo hash |

Son conteos deterministas de llamadas del arnés, no tiempos ni porcentajes de navegador. La Biblioteca no se modificó; como referencia, un render raíz hace 3 `getCurrentLibraryVersion` y la búsqueda «guia» 4 (3 en filtro + 1 en render), además de lecturas de carpetas/categorías por documento; queda para una entrega posterior.

Límite de `updateHTML` revisado (comentario de revisión del PR #169): se auditaron mutaciones de descendientes en los cuatro contenedores. Solo existen clases transitorias de arrastre en Tablero (`dragging` en `.task-card`, `drop-target` en `.board-col-body`), que se limpian en `dragend`/`drop` (el drop con cambio llama a `render()` completo), y `scrollTop` de columnas, que `refreshBoard` reinicia al omitir HTML. `setBusy` y las acciones de Recursos/Biblioteca operan sobre botones de modales/formularios o provocan `refresh*`/`render()`, no mutan texto/atributos persistentes dentro de los contenedores. No se halló una regresión reproducible; se mantiene la comparación de hijos directos sin ampliar la caché.

Medición de archivos (LF, bytes UTF-8):
| Archivo | Antes | Después |
| --- | ---: | ---: |
| `assets/app.js` | 8677 líneas · 413 983 B | 8683 líneas · 414 235 B |
| `assets/view-components.js` | 178 líneas · 7 538 B | igual |
| `assets/cloud.js` | 4393 líneas · 193 382 B | igual |
| `assets/format.js` + `assets/color.js` | 154 líneas · 4 891 B | igual |
| Total JS de shell | 13 402 líneas · 619 794 B | 13 408 líneas · 620 046 B (+0.04 %) |
| `tests/view-components.test.cjs` | 261 líneas · 12 259 B | igual |
| `tests/view-render-recalc.test.cjs` | 316 líneas · 13 929 B | 406 líneas · 18 290 B |

Verificación: `node --check` de `assets/app.js` y `sw.js`; `node --test tests/view-components.test.cjs` 15/15; `node --test tests/view-render-recalc.test.cjs` 8/9? no; CI completo. Sin pruebas de navegador ni E2E.

Reversión: revertir el PR (restaurar las llamadas a `DB.isResourceFavorite` en filtro, orden y render de `resourceResultsHTML`; retirar las 3 pruebas nuevas y la ampliación de fixtures; bajar `CACHE_VERSION` a v194). Sin cambios de datos, SQL ni permisos.

Checklist manual del propietario:
1. Recargar una vez (service worker v195) y revisar Recursos en claro/oscuro.
2. Alternar favoritos en varias tarjetas: la estrella/`aria-pressed`, el orden (favoritos primero) y el contador deben actualizarse al confirmar la operación; recargar y confirmar que persisten.
3. Activar «Favoritos» y combinarlo con búsqueda y categoría: deben mostrarse solo los favoritos que coinciden, con orden estable y «Limpiar filtros» funcionando.
4. Revisar con perfiles de distinto rol/área (superadmin, miembro General, miembro RH/IT) que cada uno ve sus recursos permitidos y los botones de administración correspondientes.
5. Revisar consola y móvil; sin cambios esperados en Biblioteca, Tablero, Tareas ni tema.

Próximos candidatos: resolver una vez por render las versiones actuales de Biblioteca (`getCurrentLibraryVersion`) y los conteos de carpetas, y revisar lecturas repetidas de `getLibraryFolder`/`getLibraryCategory` dentro de `libraryBrowserHTML`; medir antes y sin cachés entre sesiones. Inventarios, CV, autenticación y SQL quedan fuera hasta coordinar con ChatGPT.

## Fase 10e · versiones, carpetas y categorías de Biblioteca una vez por render (#174)

Problema medible (revisión estática + arnés Node con `assets/app.js` real en `vm` y DOM/DB falsos; sin navegador):
- `libraryBrowserHTML` resolvía `DB.getCurrentLibraryVersion(doc.id)` en el filtro de búsqueda y otra vez al pintar cada tarjeta; `libraryDocumentHTML` repetía `getLibraryCategory` por documento y `libraryFolderPath` repetía `getLibraryFolder` por cada documento y ancestro; `libraryBrowserHTML` validaba/cargaba la carpeta actual dos veces y `libraryFolderCardsHTML` pedía `getLibraryDocuments()` y filtraba la lista completa por cada carpeta.
- Medición con 7 documentos, 6 carpetas (incluida jerarquía `f1 → f3 → f4 → f5`), 2 categorías, varias versiones por documento y audiencias General/IT/RH (un render por escenario; hash HTML idéntico antes/después):

| Escenario | Antes: docs · versiones · carpetas · categorías | Después | Notas |
| --- | --- | --- | --- |
| Superadmin raíz (7 docs) | 1 · 7 · 10 · 7 | 1 · 7 · 6 · 2 | Versiones únicas por doc; carpetas/categorías únicas |
| Superadmin búsqueda «guia» (2 docs) | 1 · 9 · 4 · 2 | 1 · 7 · 3 · 1 | Versión del filtro reutilizada en tarjeta |
| Superadmin búsqueda sin resultados | 1 · 7 · 0 · 0 | 1 · 7 · 0 · 0 | Sin lecturas extra |
| Carpetas raíz con conteos (2 carpetas) | 3 · 1 · 0 · 2 | 1 · 1 · 0 · 1 | `getLibraryDocuments` una vez; conteo en una pasada |
| Carpeta anidada f4 (2 docs, 1 subcarpeta) | 2 · 2 · 11 · 3 | 1 · 2 · 3 · 1 | Ruta y breadcrumb reutilizan f4/f3/f1 |
| Miembro General, búsqueda «guia» | 1 · 7 · 4 · 2 | 1 · 5 · 3 · 1 | Solo documentos general; sin leer versiones IT/RH |
| Miembro IT, búsqueda «guia» | 1 · 8 · 4 · 2 | 1 · 6 · 3 · 1 | Solo General+IT; no lee RH |
| Miembro RH, raíz (6 docs) | 1 · 6 · 9 · 6 | 1 · 6 · 5 · 2 | Excluye IT; sin lecturas de documentos excluidos |
| Tras nueva versión de d1 y renombrar carpeta/categoría | 1 · 9 · 4 · 2 | 1 · 7 · 3 · 1 | HTML refleja versión v3 y nombres nuevos |

Los conteos son llamadas deterministas del arnés; no representan tiempos ni porcentajes de navegador. El orden de documentos (por `updatedAt`/`createdAt` descendente), el HTML, los contadores, breadcrumbs y permisos se conservaron (mismo hash en todos los escenarios).

Cambio:
- `assets/app.js` (`libraryBrowserHTML`): se crean `Map` locales de `folder`, `category` y `version` dentro de la llamada y se descartan al terminar (sin caché entre renders, rutas, sesiones ni usuarios). El lookup de versión se usa en el filtro de búsqueda y en la tarjeta, por lo que cada documento consultado se resuelve una sola vez; solo se consultan documentos que superan el filtro de ámbito/categoría.
- `libraryDocumentHTML`, `libraryBreadcrumbHTML` y `libraryFolderPath` aceptan el resolvedor local (con respaldo directo a `DB` si se llaman sin él). `libraryFolderCardsHTML` recibe los conteos calculados en una pasada sobre los documentos ya obtenidos, en lugar de pedir `getLibraryDocuments` por carpeta. La validación de categoría/carpeta y la ruta anidada reutilizan las mismas resoluciones.
- `sw.js`: `CACHE_VERSION` v195 → v196; sin cambios de estrategia PWA ni precache.
- `tests/view-render-recalc.test.cjs`: 13 pruebas (4 nuevas) con el arnés `vm`: reutilización de versiones/categorías/carpetas en búsqueda y tarjetas, conteos de carpetas y ruta anidada, permisos General/IT/RH sin leer versiones de documentos excluidos y mutación de versión/carpeta/categoría entre renders. Fixtures con varias versiones por documento y jerarquía de carpetas. La prueba de la fase 10c actualiza su expectativa de `getCurrentLibraryVersion` de 7 a 6 por la reutilización (misma secuencia de 2 renders efectivos).
- `docs/performance-roadmap.md`: esta sección.

Medición de archivos (LF, bytes UTF-8):
| Archivo | Antes | Después |
| --- | ---: | ---: |
| `assets/app.js` | 8683 líneas · 414 235 B | 8712 líneas · 415 617 B |
| `assets/view-components.js` | 178 líneas · 7 538 B | igual |
| `assets/cloud.js` | 4393 líneas · 193 382 B | igual |
| `assets/format.js` + `assets/color.js` | 154 líneas · 4 891 B | igual |
| Total JS de shell | 13 408 líneas · 620 046 B | 13 437 líneas · 621 428 B (+0.22 %) |
| `tests/view-components.test.cjs` | 261 líneas · 12 259 B | igual |
| `tests/view-render-recalc.test.cjs` | 406 líneas · 18 290 B | 568 líneas · 26 960 B |

Verificación: `node --check` de `assets/app.js`, `sw.js` y `tests/view-render-recalc.test.cjs`; `node --test tests/view-components.test.cjs` 15/15; `node --test tests/view-render-recalc.test.cjs` 13/13; CI completo. Sin pruebas de navegador ni E2E.

Reversión: revertir el PR (restaurar las llamadas directas a `DB.getCurrentLibraryVersion`, `DB.getLibraryCategory`, `DB.getLibraryFolder` y el conteo por carpeta con `DB.getLibraryDocuments`; retirar los parámetros de lookup y las 4 pruebas nuevas; volver la expectativa de la prueba de fase 10c a 7; bajar `CACHE_VERSION` a v195). Sin cambios de datos, SQL ni permisos.

Checklist manual del propietario:
1. Recargar una vez (service worker v196) y revisar Biblioteca en claro/oscuro.
2. Verificar lista raíz, búsqueda por título/archivo (p. ej. «guia»), tarjetas con versión vigente, botones de vista previa/descarga e historial.
3. Navegar categorías y carpetas anidadas: breadcrumb, tarjetas de carpeta con conteos, orden de documentos y estado vacío deben conservarse.
4. Probar con perfiles superadmin, miembro General y miembros IT/RH: cada uno debe ver solo sus documentos permitidos y los botones de administración que correspondan.
5. Subir una nueva versión a un documento y renombrar una carpeta/categoría (como admin): la vista debe reflejarlo al refrescar, sin valores obsoletos; revisar consola y móvil.

Próximos candidatos: medir resoluciones repetidas de usuarios (`DB.getUser`) y ordenamientos de listas dentro de un render; cualquier nueva optimización debe crear estructuras locales por render y añadir prueba de mutación/permisos. Inventarios, CV, autenticación y SQL quedan fuera hasta coordinar con ChatGPT.

## Fase 10f · usuarios de responsables una vez por render en Tablero y Lista (#178)

Contexto y diagnóstico (arnés Node con `assets/app.js` real en `vm` y DOM/DB falsos; 18 tareas, 4 usuarios, 3 con responsables, comentarios y estados variados; sin navegador):
- `taskCardHTML` (Tablero) y cada fila de Lista llamaban por separado a `taskAssigneeAvatars` y `taskAssigneeLabel`; ambas funciones volvían a resolver los mismos responsables con `DB.getUser` (o `DB.getTaskUser`). Con 21 asignaciones, Tablero hacía 42 lecturas para 3 usuarios únicos y Lista 36 para 3 usuarios únicos.
- Candidatos evaluados en el mismo arnés (antes): Resumen 37 `DB.getUser` (4 únicos) + 5 `DB.getUsers` y varios recorridos de tareas; dashboard de área 5 `DB.getUser`; detalle de tarea 2 `DB.getUser` (1 único). También se revisaron filtros/ordenamientos: `getBoardTasks` + columnas por estado, doble `DB.getTasks()` en Tablero/Lista (devuelve la misma referencia en `cloud.js`), y versiones/favoritos ya resueltos en fases 10d/10e. No se cambió el ordenamiento porque su beneficio es menor y tocaría particiones/orden estable.
- Candidato elegido por mayor beneficio comprobable y menor riesgo: **resolución de usuarios responsables por render en Tablero y Lista**, que comparten `taskAssigneeUsers`. Resumen queda como siguiente candidato (mayor superficie: eventos, `getUsers` y agregados por usuario).

Cambio:
- `assets/app.js`: nuevo `taskUserLookup()` que devuelve un resolvedor con `Map` local por render (se crea y se descarta en cada construcción) usando `taskUserById` (`DB.getUser` y respaldo `DB.getTaskUser`). `taskAssigneeUsers(task, resolveUser)` acepta el resolvedor; `taskAssigneeLabel` y `taskAssigneeAvatars` aceptan los responsables ya calculados y mantienen el respaldo directo a `DB` para los demás llamadores. `boardResultsHTML` crea el resolvedor una vez y `taskCardHTML` calcula los responsables una vez por tarjeta; `listResultsHTML` hace lo equivalente por fila. Sin caché persistente entre renders, rutas, sesiones ni usuarios.
- `sw.js`: `CACHE_VERSION` v196 → v197; sin cambios de estrategia PWA ni precache.
- `tests/view-render-recalc.test.cjs`: 16 pruebas (3 nuevas): Tablero/Lista resuelven cada usuario una vez (2 lecturas para 13 tareas con responsables repetidos), mutación de nombre/usuarios/tareas y desaparición de usuario entre renders sin caché obsoleta, y permisos de Lista (superadmin vs miembro: botones de eliminar y mismos datos) más Tablero. El resto de pruebas de fases anteriores sigue pasando.
- `docs/performance-roadmap.md`: esta sección.

Medición determinista (antes/después; mismo hash HTML en las cinco vistas):
| Vista / escenario | Antes: `DB.getUser` (únicos) | Después | `DB.getUsers` | HTML |
| --- | --- | --- | --- | --- |
| Tablero, 18 tareas (3 usuarios únicos) | 42 (3) | 3 | 0 → 0 | idéntico |
| Lista, 18 tareas (3 usuarios únicos) | 36 (3) | 3 | 0 → 0 | idéntico |
| Resumen general (no modificado) | 37 (4) | 37 | 5 → 5 | idéntico |
| Dashboard RH (no modificado) | 5 (3) | 5 | 0 → 0 | idéntico |
| Detalle de tarea (no modificado) | 2 (1) | 2 | 0 → 0 | idéntico |

Son conteos deterministas de llamadas del arnés; no representan tiempos ni porcentajes de navegador.

Riesgos y mitigación: el resolvedor es local a cada render (una mutación o cambio de permisos en el siguiente render se lee de nuevo); se conserva el orden de `assigneeIds` y el filtrado de usuarios nulos; el respaldo `DB.getTaskUser` no cambia; la salida HTML es idéntica byte a byte en el arnés. No se toca autenticación, permisos ni SQL.

Medición de archivos (LF, bytes UTF-8):
| Archivo | Antes | Después |
| --- | ---: | ---: |
| `assets/app.js` | 8712 líneas · 415 617 B | 8726 líneas · 416 304 B |
| `assets/view-components.js` | 178 líneas · 7 538 B | igual |
| `assets/cloud.js` | 4393 líneas · 193 382 B | igual |
| `assets/format.js` + `assets/color.js` | 154 líneas · 4 891 B | igual |
| Total JS de shell | 13 437 líneas · 621 428 B | 13 451 líneas · 622 115 B (+0.11 %) |
| `tests/view-components.test.cjs` | 261 líneas · 12 259 B | igual |
| `tests/view-render-recalc.test.cjs` | 568 líneas · 26 960 B | 676 líneas · 31 397 B |

Verificación: `node --check` de `assets/app.js`, `sw.js` y `tests/view-render-recalc.test.cjs`; `node --test tests/view-components.test.cjs` 15/15; `node --test tests/view-render-recalc.test.cjs` 16/16; CI completo. Sin pruebas de navegador ni E2E.

Reversión: revertir el PR (restaurar `taskAssigneeUsers`/`taskAssigneeLabel`/`taskAssigneeAvatars` y las llamadas directas en Tablero/Lista; retirar `taskUserLookup` y las 3 pruebas nuevas; bajar `CACHE_VERSION` a v196). Sin cambios de datos, SQL ni permisos.

Checklist manual del propietario:
1. Recargar una vez (service worker v197) y revisar Tablero y Tareas en claro/oscuro.
2. Confirmar que las tarjetas/filas muestran los mismos avatares, nombres y orden que antes, incluidos varios responsables y tareas sin responsable.
3. Probar búsquedas y filtros de Tablero/Lista; las columnas y contadores deben conservarse y el rendimiento no debe degradarse.
4. Reasignar tareas o cambiar un nombre de usuario (como admin) y refrescar: debe verse el cambio sin recargar la página completa; con un perfil miembro comprobar que los botones de eliminar/editar siguen sus permisos.
5. Revisar consola y móvil; sin cambios esperados en Resumen, Recursos, Biblioteca, inventarios ni CV.

Próximos candidatos: resolver por render los usuarios y `DB.getUsers()` repetidos en Resumen (incluidos creadores, comentarios y eventos) y agregar los conteos por persona en una sola pasada; valorar recorridos de columnas de Tablero y usuarios de creadores en Biblioteca/Recursos. Cualquier nueva optimización debe usar estructuras locales por render, medir antes/después y añadir pruebas de mutación/permisos. Inventarios, CV, autenticación y SQL quedan fuera hasta coordinar con ChatGPT.

## Fase 10g · Resumen general: usuarios, eventos y agregados una vez por render (#180)

Contexto: tras PR #179 (fase 10f, `16d8c7c`, v197), se analizaron las 37 llamadas a `DB.getUser` y 5 a `DB.getUsers` del Resumen general, además de los recorridos repetidos para estadísticas, eventos, comentarios y agregados por persona.

Diagnóstico (arnés Node con `assets/app.js` real en `vm` y DOM/DB falsos; escenarios pequeño 6 tareas/4 usuarios, mediano 18/4 y grande 60/8; sin navegador):
- `viewGeneralAdminHero` llamaba a `DB.getUsers()` cuatro veces (conteo activo + tres áreas) y el panel de equipo otra; el panel de equipo y sus agregados se calculaban también para roles no admin aunque no se renderizaban.
- `teamCounts` recorría todas las tareas por cada persona activa (`O(U×N)` con `taskHasAssignee` → `taskAssigneeIds` por celda).
- La actividad resolvía creador, comentarios y responsable de cada tarea completada de todo el historial, aunque solo se muestran 7 eventos; `taskAssigneeUsers(t)[0]` resolvía todos los responsables para quedarse con el primero.
- Las mini filas de «Mis tareas» y del dashboard de área resolvían avatares sin un `Map` local compartido.
- Se descartaron optimizaciones de filtros/ordenamientos de estadísticas y de construcción/orden de eventos no mostrados por bajo beneficio o riesgo de alterar orden/empates; el orden de `events.sort` se conservó intacto.

Cambio (solo optimizaciones con beneficio demostrable y bajo riesgo):
- `assets/app.js`: nuevo `createUserLookup(loadUser)` reutilizado por `taskUserLookup()` (responsables, respaldo `DB.getTaskUser`) y `userByIdLookup()` (creadores/comentarios, `DB.getUser` puro), preservando la semántica de cada llamador. Ambos `Map` se crean y descartan por render.
- `viewDashboard`: un solo `DB.getUsers()` para admin (compartido con `viewGeneralAdminHero(me, actions, users)`); cero para roles no admin; panel de equipo solo si `isAdmin`; `openCounts` se calcula en una pasada sobre tareas abiertas usando `Set` por tarea para no contar duplicados de `assigneeIds` (mismo orden y conteos); las mini filas usan `taskUserLookup` compartido.
- Eventos: se construyen con `actorId`/tarea sin resolver usuarios; solo los 7 eventos mostrados resuelven su usuario (responsable con `taskUserLookup` para `done`, `userByIdLookup` para creador/comentario). El comparador, inserción y desempates no cambian.
- `viewAreaDashboard`: resolvedor local compartido para las mini filas; `miniTaskRow(task, resolveUser)` acepta el resolvedor y reutiliza los responsables ya calculados (respaldo directo a `DB`).
- `sw.js`: `CACHE_VERSION` v197 → v198; sin cambios de estrategia PWA ni precache.
- `tests/view-render-recalc.test.cjs`: 20 pruebas (4 nuevas): roles superadmin (Todo/Mis tareas), miembro General, admin RH y workspace IT con conteos; contrato de eventos/equipo/actividad; usuario ausente (`Alguien`/`Sin responsable`) sin duplicar lecturas por resolvedor; mutaciones de nombre/título/borrado de usuario entre renders sin caché persistente; y conjuntos vacíos de tareas, recursos y usuarios.
- `docs/performance-evaluation.md`: evaluación acumulada de todas las fases de rendimiento (mejoras, límites, crecimiento JS y cuellos de botella).

Medición determinista (un render por combinación; los 15 hashes HTML resultaron idénticos antes/después):
| Escenario | Rol | `DB.getUser` antes → después | `DB.getUsers` | `taskAssigneeIds` antes → después | `taskHasAssignee` antes → después |
| --- | --- | ---: | ---: | ---: | ---: |
| Pequeño (6 tareas/4 usuarios) | Superadmin Todo | 15 → 7 | 5 → 1 | 41 → 22 | 30 → 6 |
| Mediano (18/4) | Superadmin Todo | 37 → 6 | 5 → 1 | 114 → 56 | 90 → 18 |
| Mediano (18/4) | Miembro General | 30 → 4 | 1 → 0 | 126 → 54 | 90 → 18 |
| Grande (60/8) | Superadmin Todo | 112 → 3 | 5 → 1 | 546 → 163 | 480 → 60 |
| Grande (60/8) | Miembro General | 102 → 1 | 1 → 0 | 600 → 172 | 480 → 60 |
| Mediano (18/4) | Admin RH (área) | 5 → 2 | 0 → 0 | 4 → 4 | 0 → 0 |
| Mediano (18/4) | Workspace IT (área) | 6 → 2 | 0 → 0 | 5 → 5 | 0 → 0 |
| Grande (60/8) | Admin RH (área) | 9 → 2 | 0 → 0 | 6 → 6 | 0 → 0 |

Los conteos son llamadas deterministas del arnés (el número posterior depende de los usuarios únicos visibles en las 6 mini filas y los 7 eventos), no tiempos ni porcentajes de velocidad real. `taskAssigneeIds`/`taskHasAssignee` restantes corresponden al filtro de «Mis tareas» y recorridos conservados; el agregado de equipo dejó de multiplicar por persona activa.

Medición de archivos (LF, bytes UTF-8):
| Archivo | Antes | Después |
| --- | ---: | ---: |
| `assets/app.js` | 8712 líneas · 415 617 B | 8752 líneas · 417 383 B |
| `assets/view-components.js` | 178 líneas · 7 538 B | igual |
| `assets/cloud.js` | 4393 líneas · 193 382 B | igual |
| `assets/format.js` + `assets/color.js` | 154 líneas · 4 891 B | igual |
| Total JS de shell | 13 437 líneas · 621 428 B | 13 477 líneas · 623 194 B (+0.28 %) |
| `tests/view-components.test.cjs` | 261 líneas · 12 259 B | igual |
| `tests/view-render-recalc.test.cjs` | 568 líneas · 26 960 B | 865 líneas · 40 715 B |
| `docs/performance-evaluation.md` | — | evaluación acumulada |

Verificación: `node --check` de `assets/app.js`, `sw.js` y `tests/view-render-recalc.test.cjs`; `node --test tests/view-components.test.cjs` 15/15; `node --test tests/view-render-recalc.test.cjs` 20/20; CI completo. Sin pruebas de navegador ni E2E.

Riesgos y mitigación: los dos resolvedores son locales al render y mantienen la diferencia semántica `taskUserById` (con `DB.getTaskUser`) frente a `userById`; los eventos conservan inserción, comparador y recorte de 7; el agregado de equipo usa `Set` por tarea para duplicados de `assigneeIds` y conserva el orden de `activeUsers`; los usuarios inactivos siguen excluidos del equipo; HTML idéntico en los 15 escenarios.

Reversión: revertir el PR (restaurar el cálculo inline de equipo y eventos con usuarios resueltos al construir, el `DB.getUsers()` múltiple de `viewGeneralAdminHero`, las llamadas directas de `miniTaskRow`; retirar `createUserLookup`/`userByIdLookup`, las pruebas nuevas y la evaluación acumulada; volver `CACHE_VERSION` a v197). Sin cambios de datos, SQL ni permisos.

Checklist manual del propietario:
1. Recargar una vez (service worker v198) y revisar Resumen como superadmin en «Todo el equipo» y «Mis tareas», en claro y oscuro.
2. Comprobar KPIs, gráficos, «Mis tareas», «Tareas sin responsable», «Equipo» (conteos por persona y barras), «Actividad reciente» (7 eventos, orden y textos) y estados vacíos.
3. Verificar que usuarios inactivos no aparecen en Equipo y que un usuario eliminado muestra «Alguien» o «Sin responsable» sin errores.
4. Cambiar nombre de usuario/tarea o completar una tarea y refrescar: los cambios deben verse sin recargar toda la página; con roles miembro General, admin RH y workspace IT comprobar vistas y permisos.
5. Revisar consola y móvil; sin cambios esperados en Tablero, Tareas, Recursos, Biblioteca, inventarios ni CV.

Próximos candidatos: recorridos restantes de estadísticas/orden en Resumen, doble `visibleResources()` en el render completo de Recursos, `getUser` por creador en Recursos/Biblioteca, y `libraryFolderOptionsHTML` en modales; evaluar siempre con medición previa y sin cachés persistentes. No se inicia otra fase automáticamente.

## Fase 11b — Carga bajo demanda de Inventarios (#183)

Contexto: tras el diagnóstico de la fase 11a (PR #182, borrador externo, no fusionado ni usado como dependencia), se difiere la ejecución de los nueve scripts de Inventarios hasta que la ruta o el panel de activos relacionados los necesita. Rama de trabajo `opencode/performance-phase-11b-inventory-lazy-load`; cambios locales sin commit/PR desde esta sesión, CI y revisión de ChatGPT/Luis pendientes al publicar el borrador.

Alcance y contrato:
- `assets/inventory-loader.js` (UMD/IIFE, `window.InventoryLoader`) declara orden explícito y globals esperados: `inventory-reconcile.js` → `InventoryReconcile`; `inventory-source-map.js` → `InventorySourceMap`; `inventory-preview.js` → `InventoryPreview`; `inventory-workbook.js` → `InventoryWorkbook`; `inventory-import.js` → `InventoryImport`; `inventory-import-view.js` → `InventoryImportView`; `inventory-responsiva.js` → `InventoryResponsiva`; `inventory-responsiva-docx.js` → `InventoryResponsivaDocx`; `inventory-workspace.js` → `InventoryWorkspace`. Dependencias conservadas: vista previa usa Reconcile/SourceMap; workbook usa SourceMap; import usa Workbook/Preview; responsiva usa Workbook; responsiva-docx usa Workbook/Responsiva; workspace usa `InventoryImportView.mount`; `cloud.js` sigue resolviendo `window.InventoryImport` al llamar a `importFlow()`.
- Carga secuencial con una sola promesa activa y un mapa de pendientes por script; comprueba el global tras `onload`, impone timeout de 15 s, retira el `<script>` fallido y limpia pendientes para que el reintento continúe desde la primera dependencia no cargada usando los globals ya presentes. No hay caché persistente de datos ni peticiones externas.
- `assets/app.js`: predicado de permisos de UI que replica `InventoryWorkspace.access` (usuario activo admin/member; `department==='it'` o admin superadmin; administrar solo admin). Se usa para visibilidad del enlace, guardas de ruta antes de cargar, tarjeta de activos relacionados y estado de carga; tras cargar se revalida con `InventoryWorkspace.contextKey`/`decodeAssetFilter`. RLS sigue siendo la fuente de verdad; no se cambian permisos, auth, SQL, Supabase ni `cloud.js`.
- Rutas: `parseRoute` conserva el filtro pendiente sin cargar el módulo; al resolver el módulo se decodifica y un filtro inválido redirige a `#/`. El estado de carga (`role=status`, `aria-live=polite`, `aria-busy=true`) y el error (`role=alert` + botón `Reintentar` con `data-action="retry-inventory-module"`) reutilizan clases existentes de `.inventory-workspace`, `.inv-dashboard-content` y `.inv-status`; no se añadió CSS.
- Protección asíncrona: cada solicitud registra propietario y `routeDataSession`; al resolver o fallar se descarta si cambió la ruta, la sesión o el usuario, y solo se monta el host actual. Los fallos se conservan por ruta hasta reintento manual. `refreshPortalData` no fuerza renders repetidos mientras el módulo espera y conserva el bloqueo «No se pudo verificar el acceso a inventarios…» ante un refresco fallido; un refresco válido posterior recupera el montaje. El panel de activos relacionados se monta en el host vigente sin re-renderizar el detalle (conserva comentarios y foco).
- `index.html`: se retiran los nueve scripts de Inventarios y se declara `assets/inventory-loader.js`; se conserva `inventory-import-view.css`. `assets/test-bootstrap.js` incluye el cargador. `sw.js`: se añade el cargador a `APP_SHELL`, se conservan los nueve scripts y el CSS para offline, y `CACHE_VERSION` pasa de v198 a v199; estrategia `networkFirst`/precache sin cambios.
- Quedaron fuera de alcance `assets/cloud.js`, CV, QR, Splan, estilos, vendor, funciones cloud, SQL/Supabase/RLS y pruebas SQL. No se instalaron dependencias.

Medición estática reproducible (bytes LF UTF-8; `HEAD` = `856d316`, antes; no incluye CSS, fuentes ni HTML salvo indicación):
| Medición | Antes (`HEAD`) | Después | Cambio |
| --- | ---: | ---: | ---: |
| Scripts JS declarados en `index.html` | 24 | 16 | −8 |
| Bytes JS iniciales declarados | 1 432 735 B | 1 087 153 B | −345 582 B (−24.12 %) |
| Scripts de Inventarios al inicio | 9 / 359 801 B | 0 | −359 801 B |
| Cargador inicial | 0 | 1 / 5 065 B | +5 065 B |
| `assets/app.js` | 417 383 B | 426 537 B | +9 154 B |
| `APP_SHELL` de `sw.js` | 44 entradas / 2 344 953 B | 45 entradas / 2 358 166 B | +13 213 B |
| JS en precache PWA | 25 archivos / 1 852 900 B | 26 archivos / 1 867 119 B | +14 219 B |
| JS de Inventarios en precache | 9 / 359 801 B | 10 / 364 866 B (nueve + cargador) | +5 065 B |

El ahorro neto inicial es 345 582 B porque el cargador (5 065 B) y el código de integración en `app.js` (9 154 B) se suman a los 359 801 B retirados. La precarga PWA sigue descargando los nueve scripts y el CSS durante instalación/actualización (más el cargador); es un costo de precache distinto de la ejecución al arrancar.

Verificación en navegador integrado (autorización expresa de #183; servidor local en `127.0.0.1` con `config.js`/`cloud.js`/`pwa.js` sintéticos, relleno al mismo tamaño normalizado, datos ficticios exclusivamente locales, sin escrituras en producción, credenciales ni datos reales):
| Escenario local sintético | Antes | Después |
| --- | ---: | ---: |
| Arranque frío en `#/tareas`: scripts | 24 / 1 432 735 B codificados (1 439 935 B de transferencia local) | 16 / 1 087 153 B (1 091 953 B de transferencia local) |
| Recarga caliente: scripts / transferencia | 24 / 0 B | 16 / 0 B |
| Módulo de Inventarios al arrancar | `InventoryWorkspace` presente | `InventoryWorkspace`/`InventoryImportView` ausentes; solo cargador |
| SW activo (candidato v199) | — | 45 entradas en caché / 2 358 166 B; 26 JS / 1 867 119 B; 10 JS de Inventarios / 364 866 B |

La medición fría/caliente se hizo sin service worker activo para aislar el arranque; la prueba offline usó `pwa.js` y `sw.js` reales en `localhost`. Comprobaciones visuales/funcionales: carga accesible durante retardo simulado y navegación rápida sin montaje obsoleto; error de red simulado (503), alerta visible y reintento manual que carga los nueve scripts en orden; enlace directo filtrado (`#/inventarios/activos/estado/operational`) con recarga y atrás/adelante; reingreso sin repetir peticiones; miembro IT autorizado y miembro general/importación denegada redirigidos sin cargar el módulo; detalle de tarea IT con error/reintento y panel de activos relacionados sin perder el formulario de comentarios; con servidor simulado sin conexión (503), navegación y recarga en `#/inventarios` sirvieron el shell y los scripts desde el precache v199 (transferencia 0 en los scripts diferidos) y pintaron el resumen. No se guardaron capturas ni HAR en Git; las capturas temporales solo mostraron datos sintéticos.

Pruebas automáticas: `tests/inventory-loader.test.cjs` (4/4: orden/globals, concurrencia, fallo y reintento parcial, global ausente/timeout) y `tests/inventory-lazy-app.test.cjs` (9/9: navegación sin carga, enlace directo/filtro, error/reintento, navegación rápida y cambio/cierre de sesión, permisos y filtros inválidos, activos relacionados, refresco bloqueado en inventario y activos relacionados, contrato de precache). Suites existentes ejecutadas desde la raíz del repo: 189 pruebas pasan y 0 fallan (emoji 5, splan 2, reconcile 9, source-map 16, preview 13, workbook 8, import 23, import-view 12, responsiva 3, responsiva-docx 3, workspace 47, loader 4, lazy-app 9, view-components 15, view-render-recalc 20). `node --check` sobre 20 archivos JS y `git diff --check` sin errores. CI del PR en borrador queda pendiente al publicar la rama.

Riesgos, límites y decisiones:
- El primer acceso a Inventarios espera la carga secuencial de hasta nueve scripts (con servidor local se observó la pantalla de carga); no se afirma mejora de tiempo real ni de red de producción sin medición allí.
- La precarga PWA conserva los scripts para offline; no se redujo el peso de instalación/actualización del service worker y no se cambió `networkFirst`. Un refresco fallido mantiene el bloqueo también si se vuelve a renderizar la ruta; solo un refresco válido o un cambio de usuario/sesión lo levanta.
- La guarda previa de permisos replica la política de UI; cualquier cambio futuro en `InventoryWorkspace.access` debe actualizar el predicado y sus pruebas. RLS y las RPC siguen validando en servidor.
- Una navegación fuera de Inventarios durante la carga puede dejar que los scripts terminen de descargarse en segundo plano, pero el resultado se descarta y no se monta ni se consultan datos; el error solo se reintenta manualmente.
- La verificación de navegador fue local y sintética; no se inspeccionó ni escribió el portal publicado con cuenta real. Medición real de tiempos/pintura y aceptación del propietario quedan pendientes.

Reversión: revertir el PR restaurando los nueve `<script defer>` en `index.html`, eliminando el cargador y sus pruebas, retirando la integración de `app.js` y las entradas de `test-bootstrap.js`/workflow, y devolviendo `sw.js` a v198 con el cargador fuera de `APP_SHELL`. Si ya se publicó v199, usar una `CACHE_VERSION` nueva posterior (p. ej. v201) para que los clientes detecten la vuelta atrás sin reutilizar versiones. Sin cambios de SQL, Supabase/RLS, auth, permisos, datos ni estilos.

Checklist manual del propietario:
1. Publicar/recargar con red (service worker v199) y en DevTools comprobar en Resumen/Tareas/Recursos/Biblioteca/Perfil que no se solicitan los nueve `assets/inventory-*.js`; el enlace Inventarios sigue visible solo para perfiles autorizados.
2. Abrir Inventarios desde el menú, por enlace directo `#/inventarios`, con filtro `#/inventarios/activos/estado/...`, recargar, reentrar y usar atrás/adelante; comprobar carga inicial, resumen/catálogo y que no se repiten descargas al reentrar.
3. Probar roles: admin/superadmin y miembro IT autorizados; miembro general y miembro IT en catálogos/importar redirigidos sin cargar el módulo; comprobar que RLS y las acciones existentes siguen igual.
4. Simular error de red al entrar (DevTools/offline) y comprobar alerta accesible y reintento; navegar rápido a otra vista durante la carga y confirmar que no aparece una vista obsoleta; cerrar sesión o cambiar de usuario durante la carga.
5. Abrir una tarea IT y comprobar «Activos relacionados» (error/reintento, consulta y apertura de ficha); verificar que comentarios/foco no se pierden.
6. Con service worker activo, recargar sin red en Inventarios y en otras vistas; comprobar que el shell y el módulo precargado abren como antes y que instalar/actualizar sigue descargando el precache completo. No iniciar otra fase ni fusionar sin revisión de ChatGPT/Luis.

## Fase 11c — Renderizado progresivo de Tareas y Tablero (#184)

Contexto: rama `opencode/performance-phase-11c-render-progressive` desde `main` `ce6ac20` (fase 11b integrada por PR #185, `CACHE_VERSION` v199). El diagnóstico de fase 11a (PR #182) sigue en borrador sin fusionar y se usa solo como referencia; el arnés se adaptó en el entorno temporal local para medir la base real antes de modificar. Los cambios de esta fase quedan locales en la rama, sin commit/PR desde esta sesión; CI y revisión de ChatGPT/Luis quedan pendientes al publicar el borrador.

Alcance y decisiones:
- **Tareas (lista):** primer lote de **100 filas** y ampliación explícita en bloques de **100** con botón accesible `Mostrar N tareas más (N restantes)` (`data-action="load-more-list"`), oculto cuando no quedan resultados. El total filtrado y el total autorizado del resumen («X de Y tareas») se calculan sobre todo el conjunto; solo se acota el HTML/DOM pintado. La búsqueda y los filtros recorren todo `DB.getTasks()` antes del corte, por lo que una coincidencia fuera del primer lote aparece al buscar/filtrar.
- **Tablero:** **50 tarjetas por columna** y ampliación independiente en bloques de **50** por columna (`data-action="load-more-board"` + `data-status`), con el botón fuera de `.board-col-body` para no interferir con el área de arrastre. Los `count-pill` y el resumen conservan los totales completos por columna y globales; las columnas vacías mantienen su mensaje y no muestran control si no hay más tarjetas.
- **Estado y reinicio:** `state.list.limit` y `state.board.limits` viven solo en memoria, sin `localStorage` ni caché persistente. Búsqueda, filtros, orden, «Limpiar filtros» y `go-user-tasks` reinician el lote correspondiente a 100/50; los filtros repetidos sin cambio efectivo no refrescan ni reinician (se conserva `searchChanged`). «Limpiar» en Tablero también devuelve el scroll de las columnas a 0. Las mutaciones, sincronizaciones y el regreso del detalle conservan el lote expandido y recalculan contadores; cerrar sesión, `renderAuth`, cambio de usuario o de permisos reinician filtros y límites (`resetTaskViewState`).
- **Scroll y foco:** al ampliar Tablero se conserva `scrollTop` de todas las columnas; en Lista el foco pasa a la primera fila nueva y se revela con `scrollIntoView({block:'nearest'})`; en Tablero permanece en el botón nuevo mientras exista y, al agotar la columna, pasa a la primera tarjeta nueva revelada. Los botones incluyen etiqueta accesible con columna y restantes; no se añadieron estados asíncronos ni trabajos diferidos.
- **Arrastre y soltado:** se conservan `onDragStart`/`onDragOver`/`onDrop`, `data-task-id`, destinos `.board-col-body`, columnas vacías y reordenamiento; soltar actualiza el estado, vuelve a renderizar con los límites vigentes y recalcula contadores. Si la tarjeta movida quedaría ordenada fuera del lote visible de la columna destino, `ensureBoardTaskVisible` amplía el límite destino al siguiente múltiplo de 50 para mostrarla (`data-action` y contadores siguen exponiendo el resto).
- **PWA:** `CACHE_VERSION` v199 → v200 y `networkFirst`/precache sin cambios (no hay archivos nuevos de precache; `styles.css` mantiene su ruta). `assets/styles.css`: solo dos reglas para `.load-more-row` (flex centrado y margen); sin rediseño de vistas.
- **Fuera de alcance:** sin cambios en SQL/Supabase/RLS/Auth, `cloud.js`, `supabase/**`, almacenamiento, roles, datos reales, Inventarios, CV, vendor ni estrategia PWA. No se instalaron dependencias.

Medición Node (VM con `app.js` real, DOM/DB falsos, datos sintéticos 0/1/100/500/1 000/5 000 tareas; mediana de 5 renders y 3 a 5 000; tiempos orientativos del VM, no de navegador):
| Tareas | Tareas ms antes→después | Tareas HTML / etiquetas antes→después | Tablero ms antes→después | Tablero HTML / etiquetas antes→después |
| ---: | ---: | --- | ---: | --- |
| 0 | 0.03→0.03 | 3.4 KiB/61 → igual (0) | 0.03→0.01 | 2.9 KiB/50 → igual (0) |
| 1 | 0.12→0.21 | 5.0 KiB/91 → igual (1) | 0.27→0.21 | 6.2 KiB/99 → igual (1) |
| 100 | 33.81→13.03 | 127.5 KiB/2 135 → igual (75) | 20.13→19.64 | 125.4 KiB/1 693 → igual (100) |
| 500 | 73.31→13.70 | 626.5 KiB/10 435 → 169.3 KiB/2 825 (100) | 95.35→38.30 | 610.6 KiB/8 161 → 248.2 KiB/3 319 (200) |
| 1 000 | 113.06→20.32 | 1.22 MiB/20 810 → 169.5 KiB/2 827 (100) | 148.95→37.08 | 1.19 MiB/16 243 → 248.0 KiB/3 317 (200) |
| 5 000 | 642.21→16.79 | 6.11 MiB/103 810 → 169.7 KiB/2 825 (100) | 858.00→54.17 | 5.94 MiB/80 911 → 249.0 KiB/3 319 (200) |

Coste de expandir en Node a 5 000 tareas (una corrida con `--iterations=1`, orientativo): Lista 200 filas = 336.4 KiB/5 591 etiquetas/44.70 ms; Lista completa (3 750 activas) = 6.11 MiB/103 810 etiquetas/547.86 ms; Tablero una columna +50 (250 tarjetas) = 316.5 KiB/4 203 etiquetas/40.80 ms; Tablero completo (5 000) = 5.94 MiB/80 911 etiquetas/759.82 ms. El primer render queda acotado por lote/columnas; llevar todo el conjunto a pantalla sigue siendo lineal y se conserva como límite conocido.

Medición en navegador integrado (servidor local `127.0.0.1` con `config.js`/`cloud.js`/`pwa.js` sintéticos al mismo tamaño normalizado, datos ficticios, sin producción ni credenciales; Chrome local sin compresión):
| Tareas | Tareas HTML app antes→después | Elementos / nodos DOM antes→después | Tablero HTML app antes→después | Elementos / nodos DOM antes→después |
| ---: | --- | --- | --- | --- |
| 0/1/100 | igual (sin cambio de lote) | igual | igual | igual |
| 500 | 688 212 → 192 013 B (−72.10 %) | 10 585→2 975 / 13 645→3 837 | 678 879 → 280 700 B (−58.65 %) | 8 311→3 469 / 11 785→4 897 |
| 1 000 | 1 364 888 → 192 222 B (−85.92 %) | 20 960→2 977 / 27 020→3 841 | 1 344 406 → 280 396 B (−79.14 %) | 16 393→3 467 / 23 283→4 894 |
| 5 000 | 6 784 289 → 192 216 B (−97.17 %) | 103 960→2 975 / 134 020→3 837 | 6 682 488 → 281 322 B (−95.79 %) | 81 061→3 469 / 115 285→4 897 |

En navegador con 5 000 tareas, la ruta inicial pinta 100 filas / 200 tarjetas (50 por columna). Long tasks observadas (una corrida local; ruido de JIT/layout): Tareas `hash` a la vista **2 224 ms → 102 ms** de tarea larga máxima; búsqueda de una tarea fuera del lote **307 ms → sin long tasks (90 ms de interacción)**; Tablero **2 476 ms → 117 ms**; primera ampliación de Lista 100→200: 2 long tasks, máximo 319 ms; segunda 200→300: máximo 498 ms; primera ampliación de columna 50→100: máximo 254 ms. Se verificaron foco visible en la primera fila nueva al ampliar Lista (hasta agotar 375 filas activas), foco en botón/primera tarjeta nueva al agotar columna en Tablero, scroll de columnas y reinicio a 0 al limpiar filtros, retorno del detalle con 300 filas conservadas, filtro que reinicia a 100 filas, y arrastre/soltado real en 500 tareas: columna Pendiente expandida a 100 + En progreso parcial a 50, soltar conserva límites y actualiza contadores 124/126; con búsqueda de 1 tarjeta en revisión, soltarla en Completada vacía funciona; al limpiar búsqueda quedan 50 por columna y contadores 124/126/124/126. Con service worker v200: 45 entradas/2 364 144 B en caché; ampliar sin red 100→200 y recargar sin red `#/tareas` mantuvo shell, 100 filas y botón; sin errores de consola. Capturas temporales no versionadas; solo datos sintéticos.

Pruebas automáticas: nuevo `tests/progressive-render.test.cjs` (**13/13**: límite exacto y orden, expansión/foco visible, búsqueda y filtros sobre todo el conjunto, roles y mutaciones, lotes por columna, columnas vacías, arrastre/soltado y ampliación del destino para mostrar la tarjeta movida, reinicio de sesión, estados vacíos). Suites existentes: **202 pruebas / 202 en 16 suites** (emoji 5, splan 2, reconcile 9, source-map 16, preview 13, workbook 8, import 23, import-view 12, responsiva 3, responsiva-docx 3, workspace 47, loader 4, lazy-app 9, progressive-render 13, view-components 15, view-render-recalc 20). `node --check` en 20 archivos y `git diff --check` correctos. Workflow CI añade la nueva suite; `tests/inventory-lazy-app.test.cjs` y `tests/view-components.test.cjs` ajustan el contrato de `CACHE_VERSION` v200 y la firma de `refreshBoard(options)`.

Riesgos, límites y decisiones:
- El DOM inicial queda acotado por lote y columnas, pero el filtrado/orden y la expansión completa siguen siendo O(N)/O(N log N) y el coste total de mostrar todo no desaparece; no se cambió SQL, payload ni sincronización.
- Las búsquedas/filtros reinician el lote para evitar resultados ocultos; las expansiones no se guardan en almacenamiento persistente ni se comparten entre usuarios/roles/sesiones. El retorno del detalle conserva el lote dentro de la misma sesión y la vista vuelve al inicio de página como antes.
- En Tablero, soltar una tarjeta en una columna con más tareas que el lote puede ampliar el lote destino al siguiente múltiplo de 50 para mostrar la tarjeta movida; el arrastre no cambia de destino fuera de `.board-col-body`. La revisión de solo lectura no encontró críticos ni altos; se corrigieron foco visible al expandir, visibilidad tras soltar, scroll al limpiar filtros y cobertura/documentación.
- Las mediciones de tiempo son locales/sintéticas (Node VM o navegador local sin compresión, sin red real ni dispositivo móvil); no predicen latencia de producción ni autorizan extrapolar porcentajes. La validación visual/móvil y la aceptación en el portal publicado quedan para el propietario.

Reversión: revertir el PR restaurando `assets/app.js`, `assets/styles.css`, `sw.js` a v199, el workflow y retirando `tests/progressive-render.test.cjs` y los ajustes de pruebas; sin datos, SQL/RLS ni migraciones. Si v200 ya se publicó, usar una `CACHE_VERSION` nueva (p. ej. v201) para detectar la vuelta atrás sin reutilizar versiones.

Checklist manual del propietario:
1. Publicar/recargar con red (service worker v200) y en Tareas comprobar 100 filas iniciales, resumen total completo, botón «Mostrar 100 tareas más (N restantes)» y ampliación por teclado con foco conservado; buscar una tarea fuera del lote inicial y confirmar que aparece.
2. Cambiar búsqueda, estado, responsable, prioridad, orden y «Limpiar filtros»: el lote debe volver a 100 y los totales/resultados deben cubrir todo el conjunto; repetir un filtro igual no debe parpadear.
3. Entrar a una tarea y volver: conservar lote expandido/filtros; cerrar sesión o cambiar de usuario/rol: filtros y lotes deben reiniciar.
4. En Tablero comprobar 50 tarjetas por columna, contadores completos y botón por columna; ampliar una columna, mantener scroll de todas y foco; arrastrar una tarjeta en columnas parciales/expandidas y soltarla en una vacía; verificar contadores y que la tarjeta siga accesible.
5. Buscar en Tablero una tarea más allá del primer lote, limpiar filtros y revisar columnas vacías/estados vacíos en móvil y escritorio, claro/oscuro.
6. Recargar sin red con v200 y comprobar shell, Tareas/Tablero y controles de expansión; no iniciar otra fase ni fusionar sin revisión de ChatGPT/Luis.

## Fase 11d · Resumen: selección acotada y agregados (ChatGPT)

Base de desarrollo: 11b integrada (ce6ac20, v199); la fase 11c se desarrolla por separado. La integración conjunta se prepara sobre 11c con CACHE_VERSION v201; se vuelven a ejecutar las pruebas antes de fusionar.

Cambios: top-7 estable de actividad por la misma comparación de fechas de texto, sin retener todos los eventos; top-6 de tareas abiertas y top-5 sin responsable mediante inserción acotada, preservando empates. Si hay una prioridad no reconocida, se usa la ordenación completa histórica para conservar su semántica. Una pasada de responsables para selección, sin asignar y conteos de Equipo; en alcance global se omiten responsables de tareas cerradas que no se necesitan. Los cuatro KPIs de tareas se calculan juntos. Gráficos, permisos, paneles, textos, modales y consultas permanecen intactos; los gráficos reciben todas las tareas correspondientes, no solamente las primeras. Estado exclusivamente local al render.

Medición determinista (VM Node, app real, DB/DOM falsos, 4 tamaños y 5 combinaciones de rol/ámbito; hash HTML idéntico en los 20 casos):

| Tareas | Admin Todo | Admin Mis tareas | Miembro General |
| ---: | ---: | ---: | ---: |
| 100 | 259 → 84 | 259 → 109 | 284 → 109 |
| 1 000 | 2 509 → 759 | 2 509 → 1 009 | 2 759 → 1 009 |
| 5 000 | 12 509 → 3 759 | 12 509 → 5 009 | 13 759 → 5 009 |

Son llamadas a taskAssigneeIds, no tiempos ni mediciones de red. Dataset: estados/prioridades alternados, áreas rotativas, responsables vacíos, únicos, duplicados y múltiples, comentarios en tareas pares y completadas cada cuarta tarea. Con 5 000 tareas se recorren 8 750 eventos (como antes), reteniendo como máximo 7 al concluir cada inserción; anteriormente se almacenaban los 8 750 y se ordenaban todos. La selección de actividad pasa de O(E log E) de ordenación general a O(E) para un límite fijo; la lista acotada de tareas también es lineal en el caso de prioridades válidas. La memoria del conjunto completo de tareas y gráficos no se elimina. Sin pruebas de navegador ni E2E en esta revisión.

Pruebas: 3 nuevas en tests/view-render-recalc.test.cjs: equivalencia top-7 con ordenación estable de referencia, mutación y vacío; top-5/6 con empates y prioridad desconocida; contadores, responsables duplicados/heredados y ámbitos. 192/192 en las pruebas Node locales; comprobación de sintaxis y git diff --check. La prueba de precache de 11b valida versión numérica >=199 en lugar de fijarla a v199, manteniendo las comprobaciones de entradas y carga diferida.

Reversión: revertir el PR y asignar una nueva versión de caché monotónica si ya se desplegó. Sin cambios de datos, SQL, permisos ni estrategia PWA. Verificación manual: Resumen global y Mis tareas, miembro General, admin IT/RH, orden de actividades con empates, KPIs y gráficos, mutaciones y estados vacíos.

## Fase 11e · Instalación y actualización de la PWA (#188)

Contexto: rama `opencode/performance-phase-11e-pwa` desde `main` `02e5393` (fases 11c y 11d integradas por PR #189 y #187; `CACHE_VERSION` v201). El diagnóstico de 11e identificó 45 entradas de `APP_SHELL` (2 365 622 B normalizados), con `./` y `./index.html` apuntando al mismo documento, y una instalación/actualización que forzaba la descarga completa con `cache: 'reload'`. El issue #188 pide reducir ese coste sin perder disponibilidad offline ni coherencia de versiones; el precache completo se conserva porque no existe una decisión expresa para modificarlo.

Alcance y decisiones (solo `sw.js`, pruebas, workflow y documentación):
- **Deduplicación del shell:** se retira `./` de `APP_SHELL`. La navegación a la raíz y a `index.html` ya se sirve desde la entrada `./index.html`; el recurso deja de descargarse y almacenarse dos veces. `APP_SHELL` pasa de 45 a 44 entradas y de 2 365 622 B a 2 358 093 B (−7 529 B, el tamaño normalizado de `index.html`).
- **Revalidación en vez de descarga forzada:** durante `precache()` la petición usa `cache: 'no-cache'` en lugar de `cache: 'reload'`. El navegador revalida cada URL con `ETag`/`Last-Modified`; GitHub Pages responde `304 Not Modified` para lo que no cambió y solo transfiere el cuerpo de los archivos modificados. Se comprobó en producción (solo inspección de cabeceras): `Cache-Control: max-age=600`, `ETag` presente y una petición condicional a `index.html` devuelve `304`. A diferencia de la caché por defecto, `no-cache` siempre revalida, por lo que no sirve versiones obsoletas.
- **Garantías intactas:** `APP_SHELL` sigue completo para offline (incluidos `jspdf`, los nueve scripts de Inventarios y su CSS), `networkFirst`/las rutas de `fetch` no cambian, `verifyPrecache` sigue validando el shell completo al instalar y `activate` sigue negándose a borrar la versión anterior si la precarga está incompleta. `CACHE_VERSION` v201 → v202.
- **Separación esencial/opcional no aplicada:** sería la única vía para reducir más la instalación, pero rompería offline para QR/PDF (`jspdf` 420 165 B), Inventarios (387 892 B en 11 archivos JS/CSS) o recursos de la interfaz. Requiere una decisión expresa de política offline; se documenta como alternativa, no se implementa.

Medición en navegador integrado (servidor local `127.0.0.1` con `config.js`/`cloud.js`/`pwa.js` sintéticos, datos ficticios, `ETag`/`304` simulados como GitHub Pages; sin producción, credenciales ni datos reales):
| Escenario | v201 antes | v202 después | Cambio |
| --- | ---: | ---: | ---: |
| Primera instalación: solicitudes | 46 (45 del shell + `sw.js`) | 45 (44 + `sw.js`) | −1 |
| Primera instalación: bytes de cuerpo 200 | 2 372 401 B | 903 963 B | −1 468 438 B (−61,90 %) |
| Primera instalación: respuestas 304 / 200 | 0 / 46 | 22 / 23 | +22 revalidaciones |
| Actualización v201→v202 con un recurso cambiado: solicitudes | 46 | 45 | −1 |
| Actualización: bytes de cuerpo 200 | 2 372 437 B | 10 999 B | −2 361 438 B (−99,54 %) |
| Actualización: respuestas 304 / 200 | 0 / 46 | 43 / 2 | +43 revalidaciones |
| Actualización: tiempo hasta worker en espera | 2 632,7 ms | 2 343,5 ms | −289,2 ms (−10,98 %) |

Las solicitudes incluyen el propio `sw.js`; los bytes de cuerpo excluyen cabeceras y respuestas 304. En la actualización, los dos cuerpos de 200 son `sw.js` (7 355 B) y el recurso cambiado `format.js` (3 644 B); el resto revalidó. El tiempo es una sola corrida local por escenario, en loopback y sin compresión: orientativo, no una predicción de producción. La primera instalación aún descarga completos los recursos que la página no cargó (`jspdf`, scripts de Inventarios, fuentes e iconos); la ganancia crece en actualizaciones y cuando el navegador ya tiene el shell en su caché HTTP.

Verificación funcional (misma infraestructura sintética):
- Tras activar v202, la caché contiene solo `portal-tareas-v202` con 44 entradas; la v201 se conserva mientras v202 espera y se elimina al activar (una lectura inmediata puede ver ambas durante la propagación de borrado; la lectura posterior muestra solo v202).
- Sin red: recarga de `index.html` con título y aplicación pintados; **44/44** recursos del shell se sirven con 200; `AGENTS.md` (fuera del shell) devuelve 503. Una pestaña nueva también abre offline y los 11 recursos `inventory-*` responden 200 desde el precache. La primera visita sin un service worker activo sigue requiriendo red (contrato previo); no se promete offline antes de completar la instalación.
- Dos pestañas con v202 en espera: ambas muestran el aviso de actualización. Al pulsarlo en la primera, esta recarga a v202; la segunda **no se recarga** (marcador `window.__pwaMarker` conservado), mantiene el aviso y solo recarga al pulsarlo. El recurso cambiado servido offline contiene el cambio sintético, no la versión anterior.
- Regresión visual: con 200 tareas sintéticas, el hash del HTML de `#content` es idéntico entre v201 y v202 en Resumen (`77d000e0:25290`, 430 elementos), Tareas (`f2fd3451:183393`, 2 825 elementos) y Tablero (`4318295:270205`, 3 311 elementos). Capturas temporales no versionadas.

Pruebas automáticas: nuevo `tests/pwa-precache.test.cjs` (**6/6**: unicidad de `APP_SHELL`, existencia de archivos, revalidación sin `reload`, guarda de precarga incompleta, navegación al index precargado y formato de `CACHE_VERSION`), añadido al workflow. Suites Node del workflow: **211/211** (las 205 integradas en `main` más las 6 nuevas). `node --check` en 20 archivos JS y `git diff --check` sin errores. Las suites SQL/Deno del CI no se ejecutaron localmente; CI del PR queda pendiente.

Riesgos y límites:
- El ahorro depende de que el navegador conserve la caché HTTP y de que el servidor revalide. Si no hay entrada en caché, se descarga completo como antes: el comportamiento es correcto, solo se pierde la mejora.
- No se reduce el tamaño del shell offline ni se retira ningún recurso: la primera instalación sigue descargando los recursos opcionales no cargados por la página.
- No cambia la coherencia entre pestañas: una pestaña antigua conserva su documento mientras el worker nuevo sirve recursos nuevos, un compromiso ya existente que el aviso y la recarga explícita mitigan.
- Las mediciones son locales/sintéticas; no sustituyen la validación en el portal publicado ni la aceptación del propietario.

Reversión: revertir el PR (restaurar `./` en `APP_SHELL`, `cache: 'reload'`, `CACHE_VERSION` v201, retirar `tests/pwa-precache.test.cjs`, su línea del workflow y esta documentación). Si v202 ya se publicó, usar una versión nueva posterior (p. ej. v203) en lugar de reutilizarla. Sin datos, SQL/RLS, permisos ni migraciones.

Checklist manual del propietario:
1. Publicar/recargar con red (service worker v202) y comprobar que la app abre normalmente; en DevTools, al actualizar, verificar que los recursos sin cambios responden 304 y no se vuelven a descargar completos.
2. Abrir dos pestañas, esperar el aviso de nueva versión: al pulsarlo en una, la otra no debe perder formularios ni recargarse sola; su aviso debe seguir y recargar solo al pulsarlo.
3. Sin red, recargar el portal, abrir una pestaña nueva y entrar a Inventarios: shell, vistas y scripts precargados deben abrir; Supabase sigue necesitando red.
4. Revisar Resumen, Tareas y Tablero en claro/oscuro y móvil; confirmar que no hay cambios visuales ni errores en consola.
5. No iniciar otra fase ni fusionar sin revisión de ChatGPT/Luis.

## Fase 11f · Recursos y Biblioteca: derivaciones locales (#191)

Responsable: ChatGPT. Base main 7e1485a (11e/v202); candidato v203. En Recursos, el render completo comparte el mismo conjunto autorizado entre toolbar y resultados; el refresco parcial vuelve a obtenerlo. Las tarjetas de Recursos y documentos de Biblioteca reutilizan userByIdLookup (solo DB.getUser, incluso ausencias; sin fallback de tareas) durante cada render, después de filtros y favoritos. En los selectores de carpeta, Map de parentId a hijos creado en una pasada sobre las carpetas ya filtradas/ordenadas por DB.getLibraryFolders; preserva recorrido en profundidad, orden de hermanos, selección, escape, raíz null y sangría máxima de ocho niveles. No persiste nada entre llamadas.

Medición determinista: mismo arnés Node VM de view-render-recalc (app.js real, DOM/DB falsos) para v202 y v203. 0/100/1000/5000 recursos y documentos, cuatro roles (superadmin, General, IT, RH), sin filtros y búsqueda "guia" (favoritos en Recursos); autores u1/u2/ausente, cinco audiencias de Recursos, tres ámbitos de Biblioteca; cada quinto registro coincide con la consulta, cada cuarto recurso es favorito. 64 comparaciones SHA-256 de HTML idénticas, más 4 de opciones de carpeta (0/100/1000/5000, un padre raíz por cada diez, nueve hijos). Ejemplos con 5000 registros:

| Escenario | getResources antes→después | getUser antes→después (Recursos) | getUser antes→después (Biblioteca) |
|---|---:|---:|---:|
| Superadmin, sin filtros | 2→1 | 5000→3 | 5000→3 |
| Superadmin, búsqueda | 2→1 | 250→3 | 1000→3 |
| General, sin filtros | 2→1 | 3000→3 | 1667→1 |
| IT, sin filtros | 2→1 | 2000→3 | 3334→2 |
| RH, sin filtros | 2→1 | 3000→3 | 3333→2 |

Lecturas de parentId en selectores (getter instrumentado): 100 carpetas 10 100→100; 1000: 1 001 000→1000; 5000: 25 005 000→5000. Complejidad del recorrido normal O(F²)→O(F), dejando intacto el orden previo de DB y el costo de construir las opciones. Son operaciones deterministas de memoria local, no solicitudes HTTP ni tiempos de navegador. Casos extremos con datos corruptos/ciclos no cambian el contrato; no se introduce ninguna política de reparación. El HTML completo de Recursos/Biblioteca aún crece con el volumen.

Pruebas: 4 nuevas en tests/view-render-recalc.test.cjs (27/27): roles y lectura compartida, autores ausentes/renombrados/filtrados, cambios de usuario y autor en Biblioteca, selectores con ámbito/huérfanas/orden/selección/mutación. Comparaciones y pruebas históricas sin cambios. 215 pruebas Node del workflow; 20 checks de sintaxis; diff check limpio. app.js +8 líneas/+370 B (433 867→434 237 B). Sin navegador/E2E, datos, SQL, Supabase/RLS, cloud.js, estilos, módulos Inventarios/CV ni estrategia PWA.

Reversión: revertir PR y restaurar lecturas directas y filtro por cada padre, retirar las cuatro pruebas y actualizar documentación. Si v203 llegó a publicarse, usar una versión nueva posterior, no v202. Manual: actualizar con red, revisar Recursos General/IT/RH y admin, favoritos, búsqueda/categoría, autores, acciones según permisos; Biblioteca con ámbitos, rutas, versiones y selectores de carpeta en modales (jerarquía, seleccionado, renombres y movimiento). Probar modo claro/oscuro y recarga offline.

## Fase 11g · Modularización progresiva de app.js (#193)

Contexto: rama `opencode/performance-phase-11g-modularization` desde `main` `7b850d6` (fase 11f integrada por PR #192, `CACHE_VERSION` v203). El issue #193 pide extraer un bloque cohesivo de utilidades o modelos de vista de Recursos/Biblioteca, con dependencias explícitas, contratos estables y sin reescribir el framework. `app.js` partía de 9 153 líneas / 434 237 B (LF, UTF-8) y seguía concentrando el mayor bloque de JS propio.

Diagnóstico y candidato:
- La zona de Biblioteca mezclaba el modelo de alcance, permisos, jerarquía de carpetas y fragmentos de selectores/ruta/tarjetas con las vistas y los modales en `app.js`. Son funciones pequeñas, muy llamadas y verificables sin DOM ni red.
- Se eligió ese bloque por cohesión y bajo riesgo: `libraryAllowedDepartments`, `libraryDepartmentLabel`, `libraryScopeLabel`, `canManageLibraryDepartment`, `libraryFolderPath`, `libraryFolderOptionsHTML`, `libraryDepartmentOptionsHTML`, `libraryScopeOptionsHTML`, `libraryCategoryOptionsHTML`, `libraryBreadcrumbHTML`, `libraryFolderCardsHTML` e `isLibraryPdfVersion`.
- Se descartaron funciones que dependen de estado o de infraestructura compartida: `libraryDepartment` (lee `state`), `libraryCategoryChipsHTML` (estado + DB), `librarySelectFieldHTML` (`fieldSeq` compartido con otros formularios), `libraryDocumentHTML`, `libraryBrowserHTML`, `viewLibrary` y los modales.

Cambio:
- Nuevo `assets/library-model.js` (IIFE clásica, sin build) que expone `window.PortalLibrary.create(deps)`. La fábrica recibe dependencias explícitas: `escapeHtml`, `icon`, `isSuperAdmin`, `getFolders`, `getCategories`, `getDocuments` y `getFolder`. Devuelve un objeto congelado con las doce funciones; no usa `state`, DOM, Supabase, red, almacenamiento ni temporizadores, y no guarda caché propia.
- `assets/app.js` crea una sola instancia al arrancar y conserva los nombres locales mediante alias, de modo que las llamadas de las vistas y modales no cambian. `libraryFolderOptionsHTML` mantiene su firma porque la fábrica encapsula `DB.getLibraryFolders`; `libraryFolderPath` conserva el lector por defecto `DB.getLibraryFolder` y el límite de 20 para ciclos.
- Se conservó exactamente el comportamiento previo: orden de opciones, escape, selección estricta, huérfanas fuera del árbol, sangría máxima de ocho niveles, lectura de documentos por carpeta solo cuando faltan conteos y guardas de permisos.
- Carga: `index.html` declara `assets/library-model.js` antes de `assets/app.js` con `defer`; `assets/test-bootstrap.js` lo incluye en el mismo orden; `sw.js` lo añade a `APP_SHELL` completo y sube `CACHE_VERSION` de v203 a v204. `assets/cloud.js` no se tocó.

Medición (LF, bytes UTF-8; no implica mejora de velocidad):
| Medición | Antes (7b850d6) | Después | Cambio |
| --- | ---: | ---: | ---: |
| `assets/app.js` | 9 153 l · 434 237 B | 9 067 l · 430 667 B | −86 l · −3 570 B (−0,82 %) |
| `assets/library-model.js` | — | 145 l · 6 287 B | +6 287 B |
| Scripts JS declarados en `index.html` | 16 | 17 | +1 |
| Total de JS declarado | 1 094 853 B | 1 097 570 B | +2 717 B (+0,25 %) |
| `APP_SHELL` | 44 entradas | 45 entradas | +1 (neto +2 717 B) |

La modularización no reduce el peso total: `app.js` baja 3 570 B y el módulo añade 6 287 B. La ganancia es de contrato y aislamiento, no de descarga.

Equivalencia HTML byte a byte (VM Node con `app.js` real, DOM/DB falsos, base `git show HEAD:assets/app.js` frente al árbol modificado, mismos datos en ambos): **16 escenarios × 21 salidas = 336 comparaciones idénticas** por SHA-256. Escenarios: superadmin, ámbito «Todos», admin IT, admin RH, miembro General, miembro IT con búsqueda, miembro RH, usuario inactivo, sin usuario, categoría + carpeta, jerarquía padre/hijo, conjunto vacío, mutaciones (renombre de carpeta, carpeta y documento nuevos, versión y categoría), favoritos de Recursos, jerarquía de 10 niveles y carpeta huérfana. Salidas comparadas: vista y navegador de Biblioteca, chips, tarjeta de documento, opciones de carpeta/departamento/ámbito/categoría, breadcrumb, tarjetas de carpeta con y sin conteos, ámbito y permisos calculados, ruta, PDF y las vistas de Recursos con filtros y favoritos.

Verificación en navegador integrado (servidor local `127.0.0.1` con `config.js`/`cloud.js`/`pwa.js` sintéticos, datos ficticios, sin producción ni credenciales):
- Regresión visual: hash del HTML de `#content` idéntico entre v203 y v204 para Resumen, Tareas, Tablero, Recursos y Biblioteca, con rol admin y miembro (**10/10 vistas**; p. ej. Biblioteca admin `5f76d1f4:1680`, miembro `832cd7de:1758`).
- Offline con v204: 45 entradas en caché; recarga sin red con la aplicación pintada; `assets/library-model.js` responde 200 desde el precache; la vista de Biblioteca se renderiza; `AGENTS.md` fuera del shell devuelve 503. Una pestaña nueva también abrió offline. Capturas temporales no versionadas.

Pruebas automáticas: nuevo `tests/library-model.test.cjs` (**11/11**: etiquetas, alcances, permisos, ruta con ciclos y lector inyectado, opciones con escape/huérfanas/profundidad, listas y vacío, breadcrumb, tarjetas con y sin conteos conservando lecturas, PDF, contrato congelado/mutaciones e integración con carga y precache). Los tres arneses que ejecutan `app.js` (view-render, progressive-render e inventory-lazy-app) cargan el módulo. Suite Node del workflow: **226/226**. `node --check` de 21 archivos JS y `git diff --check` sin errores. CI del PR pendiente.

Riesgos y límites:
- El contrato de la fábrica debe actualizarse si cambian las firmas de `DB` que usa; las dependencias son explícitas y no hay globals ocultos, pero `app.js` sigue siendo el punto de composición.
- `folderCardsHTML` conserva una lectura de documentos por carpeta cuando no recibe conteos; no se aprovechó esta extracción para cambiar ese comportamiento.
- El total de JS sube 2 717 B; no se afirma ahorro de tiempo ni de transferencia.
- La equivalencia cubre el arnés sintético y vistas con datos ficticios, no todos los modales ni la aceptación visual del propietario.
- Sin cambios en permisos, SQL/RLS/Supabase/Auth, estilos, datos reales, vendor, Inventarios/CV ni estrategia PWA.

Reversión: revertir el PR (devolver las doce funciones a `app.js`, eliminar `assets/library-model.js`, sus cargas de `index.html`/`test-bootstrap.js`/`APP_SHELL`, `tests/library-model.test.cjs`, su línea del workflow y esta documentación, y volver `CACHE_VERSION` a v203). Si v204 ya se publicó, usar una versión nueva posterior (p. ej. v205). Sin datos, SQL ni migraciones.

Checklist manual del propietario:
1. Publicar/recargar con red (service worker v204) y comprobar que Biblioteca abre en claro/oscuro y móvil sin cambios visuales.
2. Como superadmin, admin de IT/RH y miembro: cambiar ámbito, categoría, carpeta, búsqueda y limpiar filtros; comprobar breadcrumb, tarjetas, contadores y estados vacíos.
3. Abrir los modales de documento/carpeta/versión: selectores de carpeta con jerarquía, seleccionado, renombres y movimiento; verificar permisos de edición/borrado por rol.
4. Comprobar altas/bajas/renombres de carpetas y documentos, y que un cambio de usuario/ámbito refresca la vista.
5. Sin red, recargar Biblioteca y confirmar que el shell y el módulo abren; Supabase sigue necesitando red.
6. No iniciar la fase 11h ni fusionar sin revisión de ChatGPT/Luis.

## Fase 11h · Diagnóstico de escalabilidad de Supabase (#196)

Base b272af1/v204. Informe: [performance-diagnostic-phase-11h.md](performance-diagnostic-phase-11h.md). Consulta real acotada de 15 relaciones, catálogo de índices/RLS y planes estimados sin ANALYZE. Todas las relaciones observadas por separado tienen menos de 100 filas globales. Las consultas de módulos aún no tienen paginación explícita: riesgo de truncamiento al superar el límite efectivo de Data API (documentado 1000 por defecto; configuración del proyecto sin confirmar). Índices pertinentes ya existentes; no se justificó crear/eliminar índices, alterar sincronización o introducir paginación especulativa. Se define umbral de seguimiento y contrato para paginación/respaldos correctos, con pruebas por rol y mutaciones. Estadísticas históricas no son tiempos actuales ni comparación de fases.

Solo documentación; v204 sin cambios. Cierre técnico de la ronda 11, aceptación manual del propietario pendiente. No se inicia fase 12 (#194) automáticamente. Sin SQL de escritura, cambios de código, Auth/RLS, datos, estilos, PWA o CI. Reversión: revertir el PR de documentos.

## Fase 12a · Transición de navegación (plan #194)

La aceptación manual del propietario desbloqueó la fase 12. Desde v204, la transición de entrada del contenido principal usa exclusivamente opacity (.90 a 1 en 150 ms, ease-out). Se aplica solo entre dos vistas principales listas de la misma sesión, usuario y ámbito de permisos; no se anima el primer render, un skeleton/error, un refresco, una búsqueda/filtro ni las rutas de detalle, QR, CV, Splan o Inventarios. La cabecera global, sidebar y modales no reciben la clase. Se elimina la antigua entrada escalonada de Resumen (500 ms más retardos) que se repetía al reconstruirlo. La clase desaparece en el siguiente render y la animación no tiene relleno ni espera de JavaScript. Con movimiento reducido la regla no se aplica.

Es una variante ligera de crossfade: se desvanece solo la vista entrante, sin conservar la saliente, capturar el DOM ni bloquear interacciones. La carga fría que muestra skeleton conserva su comportamiento, sin animación adicional al completarse. No se cambian permisos, datos, rutas, lógica de negocio, estrategia PWA ni dependencias. CACHE_VERSION v205.

Validación: cuatro contratos nuevos en el arnés de app.js (cambio de vista, cambios de sesión/rol/ámbito, regla CSS y shell real con clase solo en main). Navegador sintético local intentado: Chromium no dispone de su ejecutable; no se midieron paint, FPS ni long tasks. Pendiente aceptación visual de Luis y revisión de OpenCode. Probar navegación rápida y retorno, filtros/refresco, claro/oscuro, móvil, teclado, movimiento reducido e interacciones de Tablero. Si el efecto es demasiado sutil o supone coste apreciable, ajustar tras medición en 12e. Reversión: revertir PR con nueva versión PWA monotónica si v205 ya fue publicada.

## Fase 12b · Shared Element ligero al abrir una tarea (plan #194)

Al abrir una tarea desde una tarjeta de Tablero o una fila de Tareas se anima únicamente el título compartido entre el origen y el encabezado del detalle. La navegación y el render ocurren de inmediato; no se conserva ni captura el DOM anterior, no se clona la tarjeta completa, no se usan `requestAnimationFrame`, temporizadores ni esperas artificiales, y no se añaden consultas ni listeners. El título destino recibe una animación Web Animations API de 200 ms con `cubic-bezier(0.23, 1, 0.32, 1)`, exclusivamente `transform` (`translate3d` + `scale` uniforme según tamaño de fuente) y `opacity` (0.7 a 1), con `fill: 'none'` y origen temporal restaurado al terminar o cancelar. Si el detalle requiere carga fría con skeleton se conserva el flujo existente; el pendiente se descarta ante error, cambio de ruta, usuario, rol, ámbito o sesión. Con `prefers-reduced-motion: reduce`, sin soporte de `Element.animate`, geometría no disponible o error de la API se muestra el detalle inmediatamente sin animación. El arrastre de tarjetas sigue protegido por `suppressOpenUntil` y la clase `dragging`; los clics modificadores no capturan origen. La fase 12a no marca la ruta `task`, por lo que no hay animación duplicada de vista.

Solo se modifica `assets/app.js` para el movimiento, `sw.js` (v205 a v206), `tests/view-render-recalc.test.cjs` y esta documentación. Sin cambios de CSS, HTML, permisos, datos, Supabase, PWA salvo la versión de caché, ni dependencias. Validación local: Node no está disponible en el equipo corporativo, por lo que las pruebas contractuales se ejecutaron en CI del PR #202 (4/4 aprobadas); sin navegador, E2E, capturas ni mediciones de FPS. Reversión: revertir el PR; si v206 llegó a publicarse, usar una versión nueva posterior (p. ej. v207) para invalidar la caché sin reutilizar versiones.

## Fases 12c y 12d · Navegación y modales (#194, #201)

Sobre v207, la barra lateral aumenta solo el icono un 10 % en 150 ms y deja fija la fila también al pulsar. Se incluye Mi espacio. La campana conserva sus animaciones de descanso y aviso y solo se amplía en reposo sin esas clases. Requiere hover, puntero fino y movimiento permitido. Se mantienen foco, colores, etiquetas y contadores.

El fondo de los diálogos Nexus hereda el límite común de 2 px en lugar de 7 px. Se conserva la capa oscura sin filtro en pantallas de hasta 768 px, puntero grueso, movimiento o transparencia reducidos y navegadores sin soporte. No se anima el radio. Con movimiento reducido se suprime la entrada del diálogo y del fondo. Sin cambios en apertura, Escape, foco, datos ni precache salvo versión v208.

Dos contratos CSS. Pendientes las pruebas visuales de teclado, ratón, táctil, temas, diálogos sucesivos y coste de pintura en navegador. Reversión mediante revert del PR con versión de caché posterior.

### Fase 12b · Retorno al título de origen (#200)

En v210, al terminar la apertura se conservan en memoria solo los identificadores de tarea, vista y sesión y el contexto de permisos. Volver a la misma vista destaca el título visible una vez, de escala 0.96 a 1 con opacidad en 200 ms. El efecto queda dentro de su fila o tarjeta para evitar recortes y desplazamientos sobre elementos vecinos. Se respeta el scroll y foco que determine la navegación existente. No se fuerza la aparición de una tarea filtrada o fuera del lote.

El retorno se descarta al cambiar de ruta intermedia, permisos o sesión, con movimiento reducido, apertura cancelada, carga no disponible o destino oculto. Pruebas sintéticas de ambas vistas. Pendiente comprobación visual en navegador y medición de pintura en 12e. Revertir este PR con una versión de caché posterior conserva la apertura de 12b.
