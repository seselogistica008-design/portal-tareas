# Evaluación acumulada de rendimiento · Portal360 (fases 1–11b)

Fecha de corte: 2026-12-20. Base: `main` tras PR #179 (fase 10f), más las entregas de fase 10g (issue #180, `CACHE_VERSION` v198) y fase 11b (issue #183, `CACHE_VERSION` v199; cambios locales en rama, PR en borrador pendiente de publicar). El diagnóstico de fase 11a (PR #182) permanece como borrador externo no fusionado. Este documento resume las fases de rendimiento realizadas, sus evidencias, límites y pendientes. Complementa `docs/performance-roadmap.md`, que conserva el detalle y la reversión de cada entrega.

**Naturaleza de las mediciones:** los números de frontend de las fases 1–10g son conteos deterministas de llamadas/operaciones con el arnés Node (`assets/app.js` real en `vm` con DOM/DB falsos) o comparaciones de hash HTML; los de SQL provienen de `EXPLAIN (ANALYZE, BUFFERS)` y pruebas sintéticas en PostgreSQL aislado. La fase 11b añade medición en el navegador integrado con autorización expresa de la issue #183, limitada a un servidor local con datos sintéticos, `config.js`/`cloud.js`/`pwa.js` sustituidos y sin escrituras ni credenciales de producción. Ningún porcentaje de reducción de llamadas o bytes representa por sí solo una ganancia proporcional de tiempo en producción: no hay medición real del portal publicado, Lighthouse ni E2E autenticado.

## 1. Resumen por fases

| Fase | Entrega | Cambio principal | Evidencia | Caché |
| --- | --- | --- | --- | --- |
| 1 | Entrega inicial | Sondeo sin solapamiento; RPC de perfiles y URLs en paralelo; `can_view_task` simplificada | Pruebas sintéticas de equivalencia en PostgreSQL aislado | v183 |
| 2 | Carga/refresco por módulos | Carga bajo demanda (`core`, `tasks`, `resources`, `library`, `privateSpace`, `taskDetail`); caché ligada a sesión | Solicitudes fijas por refresco 18 → 2–7 según vista | v184 |
| 3 | Refresco sin lectura duplicada | Perfil propio desde `core`; `remove(paths)` en lote; guarda de generación | Solicitudes 7→6 (Resumen), 5→4 (Tablero/Tareas), 2→1 (Perfil/QR/etc.) | v185 |
| 4 | Detalle acotado | Historial y adjuntos filtrados por `task_id` | Payload acotado a la tarea abierta | v186 |
| 5 | Concurrencia | Guardas de generación/vigencia de detalle y sesión; sin respuestas obsoletas | Pruebas de contrato; sin aumento de consultas | v187 |
| 6 | RLS SQL | 13 políticas SELECT con InitPlan/subplans hash; mismas reglas | `EXPLAIN`: tareas 1.036→0.440 ms/30→5 buffers; comentarios 3.469→0.491 ms/270→7 | v187 |
| 7 | Modularización | `assets/format.js` (`window.PortalFormat`) | Funciones puras + pruebas de humo; sin cambio de comportamiento | v188 |
| 7b | Modularización | `assets/color.js` (`window.PortalColor`) y recursos en `format.js` | Pruebas de humo; sin cambio de comportamiento | v189 |
| 8a | PWA | Shell coherente por versión, precache de assets, aviso de actualización explícito | Revisión de estrategia; sin medición de tiempos | v190 |
| #161 | UI | Tarjeta «Activos relacionados» alineada con el detalle | CSS con alcance y tokens; sin cambios de lógica | v191 |
| 9a–9e | Auditorías/seguridad SQL (ChatGPT) | Conciliación de esquema, privilegios mínimos, auditoría de RPC y matriz sintética de roles/RLS | Pruebas SQL/CI y documentación de seguridad; sin cambios de rendimiento frontend | v187–v198 |
| 10a | Modularización de vistas | `assets/view-components.js` + pruebas de contrato permanentes | 8 pruebas iniciales; JS total +0.18 % | v192 |
| 10b | Renderizado DOM | `PortalView.updateHTML` evita escrituras DOM idénticas | Escenario unitario: 24→4 asignaciones `innerHTML` (sintético) | v193 |
| 10c | Búsquedas/filtros | `normalizeSearch`/`searchChanged`; `onInput`/`applyFilter` omiten refrescos sin cambio efectivo; `updateHTML` valida hijos directos | Búsquedas de 6 eventos: 6→2 derivaciones HTML; filtros repetidos 4→0 | v194 |
| 10d | Recursos | Instantánea `Set` de favoritos por render | `isResourceFavorite` 70→0; `getResourceFavorites` 0→1; HTML idéntico | v195 |
| 10e | Biblioteca | Resolvedores locales de versiones/categorías/carpetas y conteos de carpeta en una pasada | Búsqueda: versiones 9→7; carpeta anidada: `getLibraryFolder` 11→3; HTML idéntico | v196 |
| 10f | Tablero/Lista | Resolvedor local de usuarios responsables y responsables calculados una vez por tarjeta/fila | `DB.getUser`: Tablero 42→3, Lista 36→3 (3 usuarios únicos); HTML idéntico | v197 |
| 10g | Resumen general | Un `getUsers` para admin, resolvedores locales, eventos top‑7 resueltos al pintar, agregado de equipo en una pasada | Mediano admin: `getUser` 37→6, `getUsers` 5→1; grande: 112→3; HTML idéntico en 15 escenarios | v198 |
| 11b | Carga bajo demanda | `inventory-loader.js` con orden, dedupe, timeout y reintento; `app.js` con permisos/estados/guardas; nueve scripts de Inventarios fuera del arranque | JS inicial 24→16 scripts y 1 432 735→1 087 153 B (−345 582 B, −24.12 %); navegador local sintético frío/caliente, offline y 189 pruebas | v199 |

## 2. Mejoras consolidadas por área

### Red y datos (fases 2–5)
- La carga inicial ya no trae todos los módulos en cualquier vista: las solicitudes fijas por refresco pasaron de 18 a 1–6 según la vista (fase 3), y el detalle de tarea dejó de descargar historial/adjuntos de todo el portal (fase 4).
- La caché está ligada a la sesión y se reinicia ante cambio de usuario, rol, área, superadmin o estado; el sondeo de 30 s no se solapa y las respuestas obsoletas se descartan (fases 2 y 5).
- La eliminación de tareas con varios adjuntos usa una llamada de Storage en lugar de N (fase 3).

### Base de datos (fase 6)
- Las políticas SELECT dejaron de reevaluar helpers `SECURITY DEFINER` por fila; el trabajo por fila y los buffers bajaron de forma consistente (p. ej., comentarios 270→7 buffers). El tiempo absoluto sigue siendo sub-milisegundo o de pocos milisegundos por el volumen pequeño actual; no se añadió paginación para no truncar KPIs, búsqueda local ni Tablero.
- Las fases 9a–9e añadieron conciliación y pruebas sintéticas de autorización (privilegios mínimos, RPC, roles), sin cambiar la interfaz ni el rendimiento percibido.

### PWA (fase 8a)
- **PWA (fase 8a):** el service worker precarga el shell versionado y evita mezclar HTML de red con scripts de otra revisión en una pestaña controlada; la actualización requiere aviso explícito.
- **Límite conocido:** la precarga no verifica criptográficamente todos los recursos; un despliegue parcial de GitHub Pages puede mezclar revisiones durante la instalación. `networkFirst` para scripts/estilos sigue haciendo peticiones de red cuando el worker está activo; no se cambió la estrategia.
- **Fase 11b:** el precache se conserva completo (nueve scripts de Inventarios, CSS y cargador) para mantener offline; el ahorro es de scripts iniciales, no de descarga de instalación/actualización.

### Renderizado y derivaciones (fases 10b–10g)
- **Evitar trabajo cuando la entrada efectiva no cambia (10b–10c):** `updateHTML` omite escrituras DOM idénticas y `searchChanged`/normalización evitan filtrados, ordenamientos y construcción de HTML en teclas que solo cambian mayúsculas/espacios o filtros reaplicados. La prueba permanente mide 6→2 derivaciones HTML en una búsqueda de 6 eventos y 4→0 en filtros repetidos.
- **Resolución única dentro del render (10d–10g):** favoritos de Recursos (70→0 llamadas SQL simuladas a `isResourceFavorite`), versiones/categorías/carpetas de Biblioteca (p. ej., `getLibraryFolder` 11→3 en carpeta anidada), usuarios responsables de Tablero/Lista (42/36→3) y usuarios/agregados de Resumen (37→6 en mediano; 112→3 en grande; `getUsers` 5→1 en admin y 1→0 en miembro).
- **Estructuras locales:** todos los `Map`/`Set` se crean y se descartan dentro del render; no hay cachés persistidas entre rutas, sesiones o usuarios ni reutilización de HTML entre sesiones. Los cambios de datos, usuarios, favoritos, versiones y permisos se reflejan en el siguiente render, cubierto por pruebas de mutación.
- **Fidelidad:** en las fases 10d–10g los hashes de HTML fueron idénticos antes/después en los escenarios del arnés. Se conservan ordenamientos, contadores, textos, permisos, accesibilidad y estados vacíos.

### Carga bajo demanda de Inventarios (fase 11b)
- **Arranque:** los nueve scripts de Inventarios dejan de declararse y ejecutarse al abrir el portal; `assets/inventory-loader.js` los pide en orden solo al entrar en Inventarios o al mostrar «Activos relacionados» del detalle IT. La reducción neta es 345 582 B iniciales (−24.12 %), tras sumar el cargador (5 065 B) y el crecimiento de `app.js` (+9 154 B) a los 359 801 B retirados.
- **Experiencia y seguridad:** estado de carga/error accesible con reintento manual; filtros directos pendientes hasta cargar y validación posterior; guardas por usuario/sesión/ruta contra navegación rápida o cierre de sesión; el bloqueo de refresco fallido no se sobrescribe con cargas tardías ni con renders intermedios en la misma ruta. RLS y los permisos de servidor no cambiaron; la guarda de UI replica `InventoryWorkspace.access` y se revalida con `contextKey`.
- **PWA y límites:** la estrategia `networkFirst` y el precache deliberado se conservan; `APP_SHELL` pasa de 44 a 45 entradas (+13 213 B; 10 JS de Inventarios incluyendo cargador, 364 866 B). El service worker sigue descargando esos archivos durante instalación/actualización para mantener offline; el ahorro medido es de scripts ejecutados/solicitados al arrancar, no de peso de precache. La primera entrada a Inventarios espera la carga secuencial de los scripts.

## 3. Crecimiento del JavaScript

Medición en LF y bytes UTF-8 del shell servido al navegador (no incluye CSS, PWA ni pruebas). La modularización no busca reducir bytes, sino aislar contratos y hacer verificable el comportamiento.

| Hito | `app.js` | `cloud.js` | Módulos extraídos | Total JS de shell |
| --- | ---: | ---: | --- | ---: |
| Antes de fase 7 | 8873 l · 421 324 B | 4393 l · 193 382 B | — | 13 266 l · 614 706 B |
| Tras fase 7 | 8804 l · 419 006 B | igual | `format.js` 95 l · 3 230 B | 13 292 l · 615 618 B |
| Tras fase 7b | 8768 l · 418 099 B | igual | `format` 110 l · 3 608 B + `color` 44 l · 1 283 B | 13 315 l · 616 372 B |
| Tras fase 10a | 8661 l · 413 130 B | igual | + `view-components` 138 l · 6 103 B | 13 346 l · 617 506 B |
| Tras fase 10b | 8666 l · 413 332 B | igual | `view-components` 152 l · 6 606 B | 13 365 l · 618 211 B |
| Tras fase 10c | 8677 l · 413 983 B | igual | `view-components` 178 l · 7 538 B | 13 402 l · 619 794 B |
| Tras fase 10d | 8683 l · 414 235 B | igual | sin cambios en módulos | 13 408 l · 620 046 B |
| Tras fase 10e | 8712 l · 415 617 B | igual | sin cambios en módulos | 13 437 l · 621 428 B |
| Tras fase 10f | 8726 l · 416 304 B | igual | sin cambios en módulos | 13 451 l · 622 115 B |
| Tras fase 10g | 8752 l · 417 383 B | igual | sin cambios en módulos | 13 477 l · 623 194 B |
| Tras fase 11b | 8946 l · 426 537 B | igual | + `inventory-loader.js` 151 l · 5 065 B | 13 822 l · 637 413 B |

Balance respecto al inicio de fase 7: **+211 líneas (+1.59 %) y +8 488 B (+1.38 %)** en el JS de shell hasta 10g; con la fase 11b el shell inicial (incluido el cargador) suma 13 822 líneas y 637 413 B (+2.28 % sobre 10g). `app.js` bajó de 8873 a 8752 líneas (−121 líneas, −3 941 B) hasta 10g y subió a 8946 líneas / 426 537 B en 11b por la integración bajo demanda; `cloud.js` permaneció intacto. Los nueve scripts de Inventarios (359 801 B) quedan fuera de este total de shell inicial y se cargan bajo demanda; siguen en el precache PWA. Al corte, `app.js` representa ~66.9 % del JS de shell, `cloud.js` ~30.3 % y los módulos extraídos ~2.7 %.

Las pruebas permanentes añaden mantenimiento en el repositorio, no peso de descarga: `tests/view-components.test.cjs` (261 líneas · 12 259 B) y `tests/view-render-recalc.test.cjs` (865 líneas · 40 715 B) suman 1 126 líneas y 52 974 B fuera del shell.

## 4. Limitaciones y riesgos

- **Medición de navegador acotada:** las cifras de operaciones/llamadas y SQL no equivalen a tiempo de usuario; la fase 11b sí se midió y verificó en el navegador integrado, pero solo contra un servidor local sintético (sin producción, credenciales ni datos reales; sin Lighthouse ni E2E). El tiempo de pintura, fuentes, CSS, red y dispositivos reales del portal publicado sigue pendiente del propietario.
- **Sin cachés persistentes por diseño:** cada render vuelve a derivar HTML y a leer datos frescos. Esto evita obsolescencia tras mutaciones, refrescos de Supabase, cambios de permisos o navegación, a costa de no reutilizar trabajo entre renders.
- **Límite de `updateHTML`:** valida la identidad de hijos directos; no detecta mutaciones de texto/atributos en descendientes que conservan esos nodos. La auditoría de la fase 10d no encontró mutaciones persistentes en los cuatro contenedores (solo clases transitorias de arrastre y `scrollTop`), por lo que no se amplió la caché.
- **Resolvedores separados:** `taskUserLookup` (con respaldo `DB.getTaskUser`) y `userByIdLookup` (solo `DB.getUser`) no se comparten entre sí para conservar la semántica; un mismo identificador ausente puede consultarse una vez en cada resolvedor si aparece en contextos distintos.
- **Alcance funcional:** las fases 10b–10g no tocaron Inventarios ni CV; la fase 11b modifica únicamente la carga bajo demanda de los scripts de Inventarios y la integración de rutas/estados en `app.js`, sin cambiar lógica de negocio, SQL/Supabase/RLS, autenticación, permisos, `cloud.js`, CV, QR, Splan ni estilos. Las auditorías 9a–9e son de ChatGPT.
- **Deuda de tamaño:** `app.js` sigue concentrando ~66.9 % del JS de shell y `cloud.js` ~30.4 %; la extracción de vistas/autenticación y helpers de roles requiere coordinación previa. La carga de Inventarios añade una espera secuencial en su primera entrada y un estado de error con reintento manual.
- **PWA:** la coherencia del shell depende de que la instalación complete la precarga; no hay verificación criptográfica de todos los recursos ni garantía de atomicidad de despliegues parciales de GitHub Pages.

## 5. Cuellos de botella y candidatos pendientes

1. **Resumen general:** aún se recorren las tareas en varios filtros (`mine`, abiertas, por estado, sin responsable, gráficos) y se construye/ordena el arreglo completo de eventos antes de recortar a 7. Se puede evaluar una pasada de estadísticas y una selección top‑7 conservando empates y orden, solo si la medición muestra beneficio.
2. **Recursos:** el render completo llama a `visibleResources()` dos veces (toolbar y resultados) y resuelve `getUser` por tarjeta; candidato a una instantánea local por render.
3. **Biblioteca:** `libraryFolderOptionsHTML` filtra recursivamente en modales (`O(F²)` aproximado) y `libraryDocumentHTML` resuelve usuarios creadores por tarjeta; el resto de versiones/carpetas ya se resolvió en 10e.
4. **Tablero/Lista:** columnas filtran las tareas cuatro veces y `getListTasks` vuelve a pedir `DB.getTasks()` (misma referencia en `cloud.js`); el costo es menor que la resolución de usuarios ya eliminada.
5. **Detalle de tarea:** historial/comentarios/adjuntos resuelven usuarios por entrada; candidato a resolvedor local si el detalle crece.
6. **Backend/SQL:** la paginación explícita de tareas/recursos/biblioteca y la revisión de índices se pospusieron para no truncar KPIs ni romper búsquedas; revisar cuando el volumen lo justifique, en coordinación con las auditorías de ChatGPT.
7. **Navegador y producción:** perfilado real de pintura, fuentes, CSS, red y dispositivos por parte del propietario; la verificación local sintética de 11b no sustituye la aceptación en el portal publicado ni autoriza nuevas fases. El diagnóstico 11a (#182) sigue como borrador sin fusionar.
8. **Precache PWA:** si más adelante se busca reducir también la descarga de instalación/actualización, revisar la estrategia offline con autorización y medición propias; no se amplió el alcance de 11b.

## 6. Reversión acumulada

- Cada fase frontend tiene PR independiente y su procedimiento de reversión en `docs/performance-roadmap.md`. Revertir un PR restaura el comportamiento anterior; si se publica, usar siempre una `CACHE_VERSION` **nueva** (no reutilizar valores anteriores) para que los clientes PWA detecten el cambio. No hay datos persistidos ni migraciones que revertir en las fases 10a–11b.
- Las fases 2–5 revierten por PR y limpian la caché de módulos de sesión; la fase 6 (políticas SELECT) revierte con `ALTER POLICY` a las definiciones previas documentadas y no requiere cambios de datos; las fases 9a–9e son documentales/pruebas salvo la migración de privilegios de historial ya aplicada, cuya restauración exige revisión de seguridad.
- La fase 11b revierte restaurando los nueve `<script defer>` en `index.html`, retirando `assets/inventory-loader.js`, su integración/pruebas y el cargador de `sw.js`/`test-bootstrap.js`/workflow; si v199 ya se publicó, usar una versión nueva (p. ej. v200) en lugar de reutilizar v199. Sin SQL, datos ni cambios de RLS.
- Versiones de caché: v183 fase 1, v184 fase 2, v185 fase 3, v186 fase 4, v187 fases 5–6/9, v188 fase 7, v189 fase 7b, v190 fase 8a, v191 #161, v192 10a, v193 10b, v194 10c, v195 10d, v196 10e, v197 10f, v198 10g, v199 11b.

## 7. Checklist manual acumulada (propietario)

1. Recargar una vez con red (service worker v199) y revisar en claro/oscuro las vistas Resumen, Tablero, Tareas, Recursos, Biblioteca, Mi espacio, inventarios y CV.
2. En Resumen (superadmin «Todo el equipo»/«Mis tareas», miembro General, admin RH, workspace IT): comprobar KPIs, gráficos, actividades de 7 eventos, equipo (usuarios activos y conteos), usuarios inactivos/ausentes y estados vacíos.
3. En Tablero/Tareas: búsquedas inmediatas, filtros, orden, contadores, columnas, responsables múltiples y botones según permisos; reasignar/cambiar nombres y refrescar.
4. En Recursos: favoritos (orden/estrella), búsqueda/categoría y botones de administración; en Biblioteca: versiones, carpetas anidadas, breadcrumbs, conteos, búsqueda y permisos por área.
5. Comprobar que el aviso de actualización del service worker no interrumpe ediciones, que el shell abre sin conexión cuando corresponde y que no hay errores en consola; validar en móvil.
6. Fase 11b: en DevTools confirmar que las vistas distintas de Inventarios no solicitan los nueve `assets/inventory-*.js`; entrar a Inventarios por menú, enlace directo, filtro, recarga, reentrada y atrás/adelante; probar error de red y reintento, navegación rápida, cierre/cambio de sesión, roles autorizados/no autorizados, activos relacionados en tarea IT y recarga offline con v199. No fusionar ni desplegar sin revisión de ChatGPT/Luis.

### Fase 11d — Resumen (candidato de ChatGPT)

Selección estable acotada: top-7 de actividad, top-6 de tareas abiertas y top-5 sin responsable. Los eventos se recorren una vez, pero no se conservan todos. KPIs calculados en una pasada y resolución de IDs de responsables compartida para ámbito, equipo y sin asignar. A 5 000 tareas sintéticas: admin Todo 12 509→3 759 llamadas a taskAssigneeIds; admin Mis tareas 12 509→5 009; miembro General 13 759→5 009. Los 20 escenarios (0/100/1 000/5 000 × 5 roles/ámbitos) conservaron el mismo hash HTML. 192 pruebas Node aprobadas. No son tiempos del navegador. Sin cambios de consultas, permisos, UI ni estrategia PWA.

Desarrollo sobre 11b, con integración condicionada a 11c (v200); v201 provisional. Véase la hoja de ruta para límites, pruebas y reversión.
