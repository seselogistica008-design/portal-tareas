# Evaluación acumulada de rendimiento · Portal360 (fases 1–10g)

Fecha de corte: 2026-12-20. Base: `main` tras PR #179 (fase 10f), más la entrega de fase 10g (issue #180, `CACHE_VERSION` v198). Este documento resume las fases de rendimiento realizadas, sus evidencias, límites y pendientes. Complementa `docs/performance-roadmap.md`, que conserva el detalle y la reversión de cada entrega.

**Naturaleza de las mediciones:** los números de frontend son conteos deterministas de llamadas/operaciones con el arnés Node (`assets/app.js` real en `vm` con DOM/DB falsos) o comparaciones de hash HTML; los de SQL provienen de `EXPLAIN (ANALYZE, BUFFERS)` y pruebas sintéticas en PostgreSQL aislado. Ningún porcentaje de reducción de llamadas representa una ganancia proporcional de tiempo en navegador: no se han ejecutado pruebas de navegador, Lighthouse ni E2E según `AGENTS.md`.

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

## 2. Mejoras consolidadas por área

### Red y datos (fases 2–5)
- La carga inicial ya no trae todos los módulos en cualquier vista: las solicitudes fijas por refresco pasaron de 18 a 1–6 según la vista (fase 3), y el detalle de tarea dejó de descargar historial/adjuntos de todo el portal (fase 4).
- La caché está ligada a la sesión y se reinicia ante cambio de usuario, rol, área, superadmin o estado; el sondeo de 30 s no se solapa y las respuestas obsoletas se descartan (fases 2 y 5).
- La eliminación de tareas con varios adjuntos usa una llamada de Storage en lugar de N (fase 3).

### Base de datos (fase 6)
- Las políticas SELECT dejaron de reevaluar helpers `SECURITY DEFINER` por fila; el trabajo por fila y los buffers bajaron de forma consistente (p. ej., comentarios 270→7 buffers). El tiempo absoluto sigue siendo sub-milisegundo o de pocos milisegundos por el volumen pequeño actual; no se añadió paginación para no truncar KPIs, búsqueda local ni Tablero.
- Las fases 9a–9e añadieron conciliación y pruebas sintéticas de autorización (privilegios mínimos, RPC, roles), sin cambiar la interfaz ni el rendimiento percibido.

### PWA (fase 8a)
- El service worker precarga el shell versionado y evita mezclar HTML de red con scripts de otra revisión en una pestaña controlada; la actualización requiere aviso explícito.
- Límite conocido: la precarga no verifica criptográficamente todos los recursos; un despliegue parcial de GitHub Pages puede mezclar revisiones durante la instalación. `networkFirst` para scripts/estilos sigue haciendo peticiones de red cuando el worker está activo; no se cambió la estrategia.

### Renderizado y derivaciones (fases 10b–10g)
- **Evitar trabajo cuando la entrada efectiva no cambia (10b–10c):** `updateHTML` omite escrituras DOM idénticas y `searchChanged`/normalización evitan filtrados, ordenamientos y construcción de HTML en teclas que solo cambian mayúsculas/espacios o filtros reaplicados. La prueba permanente mide 6→2 derivaciones HTML en una búsqueda de 6 eventos y 4→0 en filtros repetidos.
- **Resolución única dentro del render (10d–10g):** favoritos de Recursos (70→0 llamadas SQL simuladas a `isResourceFavorite`), versiones/categorías/carpetas de Biblioteca (p. ej., `getLibraryFolder` 11→3 en carpeta anidada), usuarios responsables de Tablero/Lista (42/36→3) y usuarios/agregados de Resumen (37→6 en mediano; 112→3 en grande; `getUsers` 5→1 en admin y 1→0 en miembro).
- **Estructuras locales:** todos los `Map`/`Set` se crean y se descartan dentro del render; no hay cachés persistidas entre rutas, sesiones o usuarios ni reutilización de HTML entre sesiones. Los cambios de datos, usuarios, favoritos, versiones y permisos se reflejan en el siguiente render, cubierto por pruebas de mutación.
- **Fidelidad:** en las fases 10d–10g los hashes de HTML fueron idénticos antes/después en los escenarios del arnés. Se conservan ordenamientos, contadores, textos, permisos, accesibilidad y estados vacíos.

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

Balance respecto al inicio de fase 7: **+211 líneas (+1.59 %) y +8 488 B (+1.38 %)** en el JS de shell; `app.js` bajó de 8873 a 8752 líneas (−121 líneas, −3 941 B) mientras los tres módulos extraídos suman 332 líneas y 12 429 B; `cloud.js` permaneció intacto. Al corte, `app.js` representa ~67.0 % del JS de shell, `cloud.js` ~31.0 % y los módulos extraídos ~2.0 %.

Las pruebas permanentes añaden mantenimiento en el repositorio, no peso de descarga: `tests/view-components.test.cjs` (261 líneas · 12 259 B) y `tests/view-render-recalc.test.cjs` (865 líneas · 40 715 B) suman 1 126 líneas y 52 974 B fuera del shell.

## 4. Limitaciones y riesgos

- **Sin medición real de navegador:** las cifras son de operaciones/llamadas y de SQL; el tiempo de pintura, fuentes, CSS y red del usuario queda pendiente de medición del propietario.
- **Sin cachés persistentes por diseño:** cada render vuelve a derivar HTML y a leer datos frescos. Esto evita obsolescencia tras mutaciones, refrescos de Supabase, cambios de permisos o navegación, a costa de no reutilizar trabajo entre renders.
- **Límite de `updateHTML`:** valida la identidad de hijos directos; no detecta mutaciones de texto/atributos en descendientes que conservan esos nodos. La auditoría de la fase 10d no encontró mutaciones persistentes en los cuatro contenedores (solo clases transitorias de arrastre y `scrollTop`), por lo que no se amplió la caché.
- **Resolvedores separados:** `taskUserLookup` (con respaldo `DB.getTaskUser`) y `userByIdLookup` (solo `DB.getUser`) no se comparten entre sí para conservar la semántica; un mismo identificador ausente puede consultarse una vez en cada resolvedor si aparece en contextos distintos.
- **Alcance funcional:** Inventarios y CV no se tocaron; SQL/Supabase/RLS/autenticación/roles quedan fuera de las fases 10b–10g y las auditorías 9a–9e corresponden a ChatGPT.
- **Deuda de tamaño:** `app.js` sigue concentrando ~67 % del shell y `cloud.js` ~31 %; la extracción de vistas/autenticación y helpers de roles requiere coordinación previa.
- **PWA:** la coherencia del shell depende de que la instalación complete la precarga; no hay verificación criptográfica de todos los recursos ni garantía de atomicidad de despliegues parciales de GitHub Pages.

## 5. Cuellos de botella y candidatos pendientes

1. **Resumen general:** aún se recorren las tareas en varios filtros (`mine`, abiertas, por estado, sin responsable, gráficos) y se construye/ordena el arreglo completo de eventos antes de recortar a 7. Se puede evaluar una pasada de estadísticas y una selección top‑7 conservando empates y orden, solo si la medición muestra beneficio.
2. **Recursos:** el render completo llama a `visibleResources()` dos veces (toolbar y resultados) y resuelve `getUser` por tarjeta; candidato a una instantánea local por render.
3. **Biblioteca:** `libraryFolderOptionsHTML` filtra recursivamente en modales (`O(F²)` aproximado) y `libraryDocumentHTML` resuelve usuarios creadores por tarjeta; el resto de versiones/carpetas ya se resolvió en 10e.
4. **Tablero/Lista:** columnas filtran las tareas cuatro veces y `getListTasks` vuelve a pedir `DB.getTasks()` (misma referencia en `cloud.js`); el costo es menor que la resolución de usuarios ya eliminada.
5. **Detalle de tarea:** historial/comentarios/adjuntos resuelven usuarios por entrada; candidato a resolvedor local si el detalle crece.
6. **Backend/SQL:** la paginación explícita de tareas/recursos/biblioteca y la revisión de índices se pospusieron para no truncar KPIs ni romper búsquedas; revisar cuando el volumen lo justifique, en coordinación con las auditorías de ChatGPT.
7. **Navegador:** perfilado real de pintura, fuentes, CSS y red por parte del propietario; no se ejecutan pruebas de navegador/E2E por instrucciones del proyecto.

## 6. Reversión acumulada

- Cada fase frontend tiene PR independiente y su procedimiento de reversión en `docs/performance-roadmap.md`. Revertir un PR restaura el comportamiento anterior; si se publica, usar siempre una `CACHE_VERSION` **nueva** (no reutilizar valores anteriores) para que los clientes PWA detecten el cambio. No hay datos persistidos ni migraciones que revertir en las fases 10a–10g.
- Las fases 2–5 revierten por PR y limpian la caché de módulos de sesión; la fase 6 (políticas SELECT) revierte con `ALTER POLICY` a las definiciones previas documentadas y no requiere cambios de datos; las fases 9a–9e son documentales/pruebas salvo la migración de privilegios de historial ya aplicada, cuya restauración exige revisión de seguridad.
- Versiones de caché: v183 fase 1, v184 fase 2, v185 fase 3, v186 fase 4, v187 fases 5–6/9, v188 fase 7, v189 fase 7b, v190 fase 8a, v191 #161, v192 10a, v193 10b, v194 10c, v195 10d, v196 10e, v197 10f, v198 10g.

## 7. Checklist manual acumulada (propietario)

1. Recargar una vez con red (service worker v198) y revisar en claro/oscuro las vistas Resumen, Tablero, Tareas, Recursos, Biblioteca, Mi espacio, inventarios y CV.
2. En Resumen (superadmin «Todo el equipo»/«Mis tareas», miembro General, admin RH, workspace IT): comprobar KPIs, gráficos, actividades de 7 eventos, equipo (usuarios activos y conteos), usuarios inactivos/ausentes y estados vacíos.
3. En Tablero/Tareas: búsquedas inmediatas, filtros, orden, contadores, columnas, responsables múltiples y botones según permisos; reasignar/cambiar nombres y refrescar.
4. En Recursos: favoritos (orden/estrella), búsqueda/categoría y botones de administración; en Biblioteca: versiones, carpetas anidadas, breadcrumbs, conteos, búsqueda y permisos por área.
5. Comprobar que el aviso de actualización del service worker no interrumpe ediciones, que el shell abre sin conexión cuando corresponde y que no hay errores en consola; validar en móvil.

## 8. Actualización · fase 11a (diagnóstico de rendimiento y escalabilidad)

Fecha: 2026-12-20, `main` `856d316` (v198). Sin cambios de producción ni de `CACHE_VERSION`; ver `docs/performance-diagnostic-phase-11a.md` y `tools/performance-diagnostic.cjs` para la evidencia completa y reproducibilidad.

- **Escalado sintético 100/500/1 000/5 000 tareas (VM Node):** Tablero/Tareas alcanzan 5.94/6.11 MiB de HTML, ~81k/104k etiquetas y ~1.70/1.33 s a 5 000 tareas; el HTML crece linealmente. El parseo/DOM real del navegador queda pendiente de DevTools.
- **Resumen:** HTML constante por top‑6/top‑7, pero trabajo interno O(N log N) en eventos/orden y ~2.5–2.75·N llamadas `taskAssigneeIds` a 5 000 tareas; `DB.getUser`/`DB.getUsers` son constantes tras 10f/10g.
- **Arranque:** 1.43 MB de JS inicial y 2.34 MB de precache bruto; Inventarios+CV+QR/Splan+rich-text+emoji suman 575 587 B (40.2 % del JS inicial) como candidatos diferibles; `jspdf` (420 KB) ya se carga bajo demanda pero está en la precarga PWA.
- **Modularidad:** `app.js` (8 752 líneas; CV 1 811, eventos 1 875) y `cloud.js` (4 393 líneas; API Inventarios 680) requieren extracción progresiva; se propone empezar por modelos puros y controles UI, luego vistas/dominios con carga diferida.
- **Nuevas prioridades:** B1 DOM/HTML de Tablero/Tareas, B2 recorridos/eventos de Resumen, B3 carga inicial/precache, B4 payload/sync sin paginación (coordinar con ChatGPT), B5 modularización; B6–B8 (Recursos/Biblioteca, detalle, memoria de navegador) requieren medición específica. Plan manual de Chrome DevTools incluido en el documento de diagnóstico.
- No se inició la fase 11b ni se implementó optimización alguna.
