# Diagnóstico de rendimiento y escalabilidad · fase 11a

Fecha: 2026-12-20. Base: `main` en `856d316` (tras PR #181, fase 10g, `CACHE_VERSION` v198). Alcance: **solo diagnóstico**; no se modificó producción, no se ejecutaron optimizaciones, no se tocó SQL/Supabase/RLS/autenticación/roles/Inventarios/CV ni se insertaron datos sintéticos en Supabase.

## 1. Resumen ejecutivo

1. **Listas y Tablero son el cuello de botella dominante al crecer en tareas.** Con 5 000 tareas sintéticas, un render en el VM Node genera **5.94 MiB / 80 911 etiquetas HTML** en Tablero y **6.11 MiB / 103 810 etiquetas** en Tareas (3 750 activas), tardando ~1.70 s y ~1.33 s en Node. El HTML y las etiquetas crecen linealmente (~1.2–1.6 KiB y ~16–21 etiquetas por tarea); el coste de parsear/pintar ese HTML en el navegador no se midió aquí y queda para el plan de DevTools.
2. **Resumen general mantiene el HTML constante pero no el trabajo interno.** El HTML es ~24.7 KiB (admin) o ~17.5 KiB (miembro) porque solo pinta top‑6/top‑7, pero a 5 000 tareas hace ~12 500–13 800 llamadas `taskAssigneeIds`, 5 000 `taskHasAssignee`, crea/ordena ~8 750 eventos (`≈1.75·N`) y recorre las tareas en varios filtros/gráficos. `DB.getUser`/`DB.getUsers` ya son constantes (10–11/1 admin; 7–9/0 miembro) tras 10f/10g.
3. **El arranque carga y precarga mucho más de lo que necesita la vista inicial.** El JS inicial son **1 432 735 B en 23 scripts**; el precache PWA tiene **43 entradas / 2 336 921 B** (incluye 420 165 B de `jspdf`, ya cargado bajo demanda por QR/Splan). El bloque de Inventarios suma 359 801 B (25.1 % del JS inicial) y se carga aunque el rol no acceda a Inventarios; QR+Splan, CV y otros suman hasta **575 587 B (40.2 %)** como candidatos de carga diferida con distintos riesgos.
4. **`app.js` y `cloud.js` siguen concentrando la deuda modular.** `app.js` (8 752 líneas, 417 383 B, ~296 funciones) dedica 1 811 líneas/89 011 B a la UI de CV, 1 875 líneas/68 035 B a manejadores de eventos y ~1 582 líneas a Recursos+Biblioteca. `cloud.js` (4 393 líneas, 193 382 B, ~200 funciones) tiene 680 líneas/48 348 B (25 % de sus bytes) en la API de Inventarios y ~590 líneas/24 KB en CV+exportación.
5. **No hay cachés persistentes de render**, por diseño; el coste se repite en cada actualización. Las mejoras aplicadas en 10f/10g hicieron constantes las lecturas de usuario por render, pero el trabajo de filtrado/orden/HTML sigue siendo O(N) u O(N log N). Cualquier optimización futura debe medirse con este mismo arnés y con DevTools antes de implementarse.

**Decisión de esta fase:** no se implementa ninguna optimización. Se entrega evidencia, clasificación y planes para revisión de ChatGPT y Luis.

## 2. Metodología y reproducibilidad

Herramienta añadida: `tools/performance-diagnostic.cjs` (Node ≥ 18, sin dependencias externas). Carga `assets/app.js`, `icons.js`, `format.js`, `color.js` y `view-components.js` reales en un `vm` con DOM/DB falsos y datos sintéticos locales; nunca usa Supabase, red ni navegador.

```sh
node --expose-gc tools/performance-diagnostic.cjs
node --expose-gc tools/performance-diagnostic.cjs --sizes=100,500,1000,5000 --json
node --expose-gc tools/performance-diagnostic.cjs --sizes=500 --iterations=10
```

Fixtures por escenario: 12 usuarios activos + 1 inactivo; 1 comentario en 1 de cada 2 tareas; 25 % completadas; 1–2 responsables salvo 1 de cada 5 tareas sin responsable; 1/3 por departamento. Se miden `Resumen (admin, todo)`, `Resumen (miembro General)`, `Tablero (todas)` y `Tareas (activas, 75 % de las tareas)`.

- **Tiempos ms:** mediana de 5 renders (3 para 5 000), tras un warm‑up, en un proceso Node. Son orientativos del VM Node; el JIT/GC produce variación (p. ej., Resumen admin 5 000 varió ~166–256 ms entre corridas). **No son tiempos de navegador.**
- **HTML bytes y etiquetas:** deterministas (bytes UTF‑8 del string; etiquetas de apertura `<tag`).
- **Heap:** deltas de `process.memoryUsage().heapUsed` antes/después de GC forzado y sin forzar; el GC/JIT y la representación interna de strings hacen que sean **aproximados** (varios valores retenidos quedan cerca de 0 por ruido/GC). El tamaño del HTML y el número de etiquetas son la referencia estable de memoria de salida; la memoria real del DOM debe medirse en Chrome.
- **Contadores:** instrumentación solo para diagnóstico dentro del VM (no existe en producción): llamadas a funciones de recorrido y a `DB`. Salida reproducible con `--json`.

Entorno de la captura: Node v24.19.0, win32/x64, 2026-12-20T14:31:37Z.

## 3. Resultados del arnés (100 / 500 / 1 000 / 5 000 tareas)

### 3.1 Tiempo, HTML y memoria aproximada

| Tareas | Vista | ms mediana (VM Node) | HTML | Etiquetas | Heap retenido aprox. | Heap neto aprox. | Resultados pintados |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | Resumen (admin, todo) | 7.43 | 24.7 KiB | 456 | 15.4 KiB | 246.5 KiB | 7 eventos |
| 100 | Resumen (miembro) | 6.17 | 17.4 KiB | 319 | 0.3 KiB | 174.9 KiB | 7 eventos |
| 100 | Tablero (todas) | 39.16 | 125.4 KiB | 1 693 | 12.6 KiB | 1 018.1 KiB | 100 tarjetas |
| 100 | Tareas (activas) | 26.17 | 127.5 KiB | 2 135 | 13.8 KiB | 701.8 KiB | 75 filas |
| 500 | Resumen (admin, todo) | 26.65 | 24.7 KiB | 455 | 1.3 KiB | 665.1 KiB | 7 eventos |
| 500 | Resumen (miembro) | 16.01 | 17.4 KiB | 319 | 0.0 KiB | 488.8 KiB | 7 eventos |
| 500 | Tablero (todas) | 184.84 | 610.6 KiB | 8 161 | 0.2 KiB | 5 010.2 KiB | 500 tarjetas |
| 500 | Tareas (activas) | 131.05 | 626.5 KiB | 10 435 | 9.4 KiB | 3 420.3 KiB | 375 filas |
| 1 000 | Resumen (admin, todo) | 38.69 | 24.8 KiB | 456 | 0.1 KiB | 1 200.1 KiB | 7 eventos |
| 1 000 | Resumen (miembro) | 30.84 | 17.5 KiB | 319 | 0.0 KiB | 870.0 KiB | 7 eventos |
| 1 000 | Tablero (todas) | 341.51 | 1.19 MiB | 16 243 | 22.6 KiB | 9 989.0 KiB | 1 000 tarjetas |
| 1 000 | Tareas (activas) | 268.18 | 1.22 MiB | 20 810 | 0.0 KiB | 6 694.5 KiB | 750 filas |
| 5 000 | Resumen (admin, todo) | 165.76 | 24.7 KiB | 455 | 9.1 KiB | 5 471.3 KiB | 7 eventos |
| 5 000 | Resumen (miembro) | 126.40 | 17.5 KiB | 319 | 10.8 KiB | 4 015.1 KiB | 7 eventos |
| 5 000 | Tablero (todas) | 1 697.99 | 5.94 MiB | 80 911 | 3 026.3 KiB | 17 736.9 KiB | 5 000 tarjetas |
| 5 000 | Tareas (activas) | 1 329.24 | 6.11 MiB | 103 810 | 3 116.1 KiB | 33 489.3 KiB | 3 750 filas |

Observaciones:
- El HTML de listas escala linealmente: ~1.2–1.6 KiB y ~16–21 etiquetas por tarea; a 5 000 tareas supera 5.9–6.1 MiB por render.
- El heap neto observado crece con N (aunque GC puede ejecutarse durante el render en 5 000 y hacer que el delta no sea lineal exacto). El heap retenido de los strings es ruidoso; no debe usarse como medición de memoria del navegador. El DOM real (nodos, propiedades, listeners) será mayor que el HTML.
- Resumen mantiene el HTML constante, pero su tiempo y asignación crecen con N (165.76 ms admin y 126.40 ms miembro a 5 000, con variación entre corridas).

### 3.2 Contadores de recorridos y DB (una render)

| Tareas | Vista | DB.getTasks | DB.getUser | DB.getUsers | taskAssigneeIds | taskHasAssignee | matchesQuery | sortForView · elementos |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | Resumen admin | 1 | 10 | 1 | 257 | 100 | 0 | 2 · 90 |
| 100 | Resumen miembro | 1 | 7 | 0 | 282 | 100 | 0 | 2 · 21 |
| 100 | Tablero | 2 | 12 | 1 | 100 | 0 | 100 | 4 · 100 |
| 100 | Tareas | 2 | 11 | 1 | 75 | 0 | 100 | 0 · 0 |
| 500 | Resumen admin | 1 | 11 | 1 | 1 257 | 500 | 0 | 2 · 450 |
| 500 | Resumen miembro | 1 | 9 | 0 | 1 382 | 500 | 0 | 2 · 107 |
| 500 | Tablero | 2 | 12 | 1 | 500 | 0 | 500 | 4 · 500 |
| 500 | Tareas | 2 | 11 | 1 | 375 | 0 | 500 | 0 · 0 |
| 1 000 | Resumen admin | 1 | 10 | 1 | 2 507 | 1 000 | 0 | 2 · 900 |
| 1 000 | Resumen miembro | 1 | 7 | 0 | 2 757 | 1 000 | 0 | 2 · 216 |
| 1 000 | Tablero | 2 | 12 | 1 | 1 000 | 0 | 1 000 | 4 · 1 000 |
| 1 000 | Tareas | 2 | 11 | 1 | 750 | 0 | 1 000 | 0 · 0 |
| 5 000 | Resumen admin | 1 | 11 | 1 | 12 507 | 5 000 | 0 | 2 · 4 500 |
| 5 000 | Resumen miembro | 1 | 9 | 0 | 13 757 | 5 000 | 0 | 2 · 1 082 |
| 5 000 | Tablero | 2 | 12 | 1 | 5 000 | 0 | 5 000 | 4 · 5 000 |
| 5 000 | Tareas | 2 | 11 | 1 | 3 750 | 0 | 5 000 | 0 · 0 |

Notas:
- `Tareas` ordena con su propio `sort` en `getListTasks` (no pasa por `sortForView`; no aparece en la columna de orden). `Tablero` hace 2 llamadas a `DB.getTasks` (la vista y `getBoardTasks`) y 4 ordenamientos por estado que suman N elementos.
- `Resumen admin` ejecuta `taskAssigneeIds ≈ 2.5·N` y `taskHasAssignee = N`; el miembro `≈2.75·N` porque además calcula `teamTasks`/`teamChartTasks`. Los `sortForView` son apertura/orden y equipos sin responsable; el orden de eventos (`events.sort`) no está instrumentado y añade O(E log E) con E ≈ 1.75·N (5 000 tareas + 2 500 comentarios + 1 250 completadas ≈ 8 750 eventos).
- `DB.getUser` y `DB.getUsers` son constantes respecto de N tras las fases 10f/10g (los resolvedores locales evitan que crezcan con el número de tarjetas/eventos).

## 4. Complejidad y cuellos de botella restantes

1. **Generación de HTML de Tablero/Tareas (impacto alto, riesgo medio, esfuerzo L).** Cada render concatena tarjetas/filas completas (`map().join('')`) con iconos SVG, avatares y botones; a 5 000 tareas son 5.9–6.1 MiB y 81k–104k etiquetas. En el navegador, asignar eso a `innerHTML` implica parseo y creación de DOM; no se midió aquí. Virtualizar/paginar listas o render incremental cambiaría desplazamiento, foco, filtros y drag‑and‑drop de Tablero; requiere decisión de producto y pruebas de navegador. Es el mayor coste observado al escalar tareas.
2. **Trabajo interno de Resumen (impacto alto a 5 000, riesgo medio, esfuerzo M–L).** Aunque el HTML es fijo (top‑6/top‑7), se recorren todas las tareas en `mine`, abiertas, estados, sin responsable, 3 gráficos y agregados; se construyen y ordenan todos los eventos (~1.75·N) antes de recortar a 7. Los `sort` de eventos y chart builders dominan; una pasada única de estadísticas/top‑7 con heap o selección parcial es posible, pero debe preservar empates/orden/permission y medirse antes.
3. **Arranque, precache y carga inicial (impacto alto, riesgo medio, esfuerzo M–L).** Ver sección 5. El primer load/actualización PWA descarga/parsea scripts de rutas no visitadas y `jspdf` aunque no se use.
4. **Payload/sincronización de datos sin paginación (impacto alto si crece el volumen, riesgo alto, esfuerzo L; fuera de frontend).** `cloud.js` carga módulos completos (`tasks` con comentarios, recursos, biblioteca, adjuntos por tarea, Mi espacio) y el refresco de 30 s/foco revalida el módulo activo; con 5 000 tareas el payload de red y la memoria de datos crecen con N. Paginar/ventanear requiere coordinación con Supabase/RLS/PostgREST y no truncar KPIs, búsqueda local ni exportaciones. No tocar en esta fase.
5. **Modularidad de `app.js`/`cloud.js` (impacto medio, riesgo medio, esfuerzo L progresivo).** Ver sección 6. Afecta mantenibilidad, testabilidad, parse/compilación inicial y posibilidad de carga diferida por dominio; no es una optimización automática de tiempo.
6. **Recursos/Biblioteca (impacto medio en catálogos grandes, riesgo bajo–medio, esfuerzo S–M).** En el render completo de Recursos, `viewResources` llama a `visibleResources()` en la toolbar y de nuevo en resultados (dos filtrados de `DB.getResources` y repetidas resoluciones `getUser` por creador); Biblioteca mantiene `libraryFolderOptionsHTML` con filtrado recursivo O(F²) en modales (no en el render principal) y `libraryDocumentHTML` resuelve `getUser` por tarjeta. Son candidatos estáticos; no se midieron con 5 000 elementos en este arnés.
7. **Detalle de tarea (impacto bajo–medio con historial/comentarios grandes, riesgo bajo–medio, esfuerzo S).** Historial, comentarios y adjuntos resuelven usuarios por entrada; con muchas entradas se repiten lecturas. No escala con el total de tareas, sí con el detalle abierto.
8. **Memoria/DOM en navegador (impacto incierto hasta medir, riesgo n/d, esfuerzo M de medición).** No hay datos de heap del navegador ni de costo de parseo/pintura; el plan de DevTools de la sección 7 debe medir 100 vs varios cientos/miles de tareas reales o de un entorno de pruebas local, sin insertar datos sintéticos en Supabase producción.

## 5. Carga inicial, precache y carga diferida

### 5.1 Peso actual

- **JS inicial (`index.html`)**: 23 scripts, **1 432 735 B** (bytes de archivo, LF/UTF‑8; sin compresión de servidor). Mayores: `app.js` 417 383 B, `supabase.js` 222 811 B, `cloud.js` 193 382 B, `inventory-workspace.js` 214 754 B.
- **Otros activos del precache** (`sw.js` `APP_SHELL`, 43 entradas, **2 336 921 B** en bruto): JS 1 432 735 B · CSS 323 140 B (incluye `inventory-import-view.css` 23 026 B) · fuentes 85 952 B · HTML 9 967 B · imágenes/iconos 63 022 B · JSON 1 940 B · **vendor `jspdf.umd.min.js` 420 165 B**.
- `qr-tool.js` y `splan.js` ya cargan `jsqr`, `jszip`, `tesseract` y `jspdf` con `ensureLib()` bajo demanda; sin embargo `APP_SHELL` precarga `jspdf` siempre. Los vendor `jsqr`/`jszip`/`tesseract` no están en `APP_SHELL` (primera OCR/exportación requiere red si no se cachearon).
- `index.html` usa `defer` para todos los scripts de aplicación, por lo que el navegador los descarga y ejecuta en orden aunque la vista inicial no use Inventarios, CV, QR o Splan.

### 5.2 Candidatos de carga diferida (diagnóstico, sin implementar)

| Candidato | Bytes / % del JS inicial | Usuarios/rutas que lo necesitan | Riesgo / esfuerzo | Observaciones |
| --- | ---: | --- | --- | --- |
| Inventarios: `inventory-workspace.js`, `import-view`, `import`, `responsiva`, `responsiva-docx`, `workbook`, `source-map`, `preview`, `reconcile` + `inventory-import-view.css` (23 026 B) | 359 801 B · **25.1 %** (+23 KB CSS) | Solo ruta `#/inventarios` y roles con acceso | Medio / M–L | Mayor ahorro inicial; requiere loader de ruta, permisos antes de montar, decidir si sigue en precache offline y no interferir con la API `DB.inventoryAccess`/RLS. |
| CV: `cv-core.js` (+ UI en `app.js` aún no extraída) | 68 456 B · **4.8 %** | Rutas/roles de CV | Alto / L | `app.js` consulta `CvCore.canManageCv` en `render()`; requiere fachada/contrato y coordinación; UI CV son 1 811 líneas/89 KB de `app.js`, gran beneficio si se extrae y difiere. |
| QR + Splan: `qr-tool.js` + `splan.js` | 94 709 B · **6.6 %** | Roles RH/superadmin y rutas `#/qr`, `#/splan` | Medio / M | Ya tienen `ensureLib`; posibles primero en diferir; conservar OCR/PDF offline si se desea. |
| `rich-text.js` | 33 854 B · **2.4 %** | Tablero/Tareas/detalle/edición con texto enriquecido | Medio / M | `app.js` captura `RichText` al cargar; hoy `preview` se usa en tarjetas/filas; requiere carga bajo demanda con fachada. |
| `emoji-data.js` | 18 767 B · **1.3 %** | Formularios con selector emoji | Bajo–medio / S–M | `EMOJI_GROUPS` se captura al inicio de `app.js`; beneficio pequeño. |
| `jspdf.umd.min.js` en precache | 420 165 B · **18.0 % del precache** | Solo al generar PDF (QR/Splan) | Bajo–medio / S–M | Ya es carga bajo demanda en `qr-tool`/`splan`; retirarlo de la precarga inicial ahorra descarga de instalación/actualización PWA, a costa de offline tras limpiar caché. |
| `supabase.js`, `cloud.js`, `app.js`, `styles.css`, `nexus.css`, fuentes | Núcleo | Todas las sesiones | N/A | No diferibles sin rediseño; el foco es reducir lo accesorio y mejorar renderizado. |

**Suma de candidatos de rutas/roles** (Inventarios + CV + QR/Splan + rich-text + emoji): **575 587 B = 40.2 % del JS inicial**. Es un límite superior: algunos scripts pueden necesitarse antes según la vista/rol y la carga diferida exige decidir política PWA/offline. No se modificó `index.html`, `sw.js` ni la estrategia de caché en esta fase.

## 6. Oportunidades de modularización de `app.js` y `cloud.js`

### 6.1 Estructura actual (LF y bytes)

| `app.js` · 8 752 líneas · 417 383 B · ~296 funciones | Líneas | Bytes | % bytes |
| --- | ---: | ---: | ---: |
| Núcleo, arranque, notificaciones, mensajes privados y carga de datos (1–1268) | 1 268 | 68 260 | 16.4 % |
| Shell, componentes y resolvedores (1269–1586) | 318 | 14 722 | 3.5 % |
| Vistas de tareas y Resumen (1587–2464) | 878 | 47 934 | 11.5 % |
| Recursos y catálogo de avatares (2465–3269) | 805 | 36 688 | 8.8 % |
| Biblioteca documental (3270–4046) | 777 | 37 152 | 8.9 % |
| Mi espacio privado (4047–4281) | 235 | 12 914 | 3.1 % |
| Resumir CVs (4282–6092) | 1 811 | 89 011 | 21.3 % |
| Equipo, Administración y Perfil (6093–6358) | 266 | 17 299 | 4.1 % |
| Controles, formularios, modales y toasts (6359–6877) | 519 | 25 358 | 6.1 % |
| Manejadores de eventos (6878–8752) | 1 875 | 68 035 | 16.3 % |

| `cloud.js` · 4 393 líneas · 193 382 B · ~200 funciones | Líneas | Bytes | % bytes |
| --- | ---: | ---: | ---: |
| Fundaciones, sesión, carga por módulos y datos (1–1606) | 1 606 | 60 833 | 31.5 % |
| Operaciones CRUD y consultas de tareas/usuarios/recursos/biblioteca/Mi espacio/adjuntos (1607–2777) | 1 171 | 43 703 | 22.6 % |
| CV (2778–3367, incluye `exportData`) | 590 | 24 109 | 12.5 % |
| Mensajes especiales (3370–3505) | 136 | 6 853 | 3.5 % |
| Notificaciones (3506–3584) | 79 | 4 679 | 2.4 % |
| Inventarios · API RPC acotada (3585–4264) | 680 | 48 348 | 25.0 % |
| Exportación de `window.DB` (4265–4393) | 129 | 4 849 | 2.5 % |

### 6.2 Propuesta de arquitectura modular progresiva

Principios: sin bundler/npm, IIFE clásicas con `defer`, namespaces congelados (`window.Portal*`, `window.DB` como fachada), extraer primero piezas puras/contratos y después vistas/eventos; un PR pequeño por extracción con pruebas permanentes y comparación de HTML/cuentas; **no** tocar autenticación/CV/Inventarios/SQL sin coordinación específica.

1. **Etapa 1 · Modelos/normalizadores puros de `cloud.js` (riesgo bajo, esfuerzo S–M).** Extraer `escapeHtml`, `normalizeUrl`, mapeadores `mapTask/mapComment/mapResource/mapHistory/mapAttachment/mapLibrary*/mapPrivateSpace*` y helpers de validación a un módulo sin estado (`assets/cloud-models.js` o `assets/data-models.js`), con pruebas unitarias de contrato. No cambia API `window.DB`, red, sesión ni RLS.
2. **Etapa 2 · Controles/UI reutilizables de `app.js` (riesgo bajo–medio, esfuerzo M).** Extraer campos, selects, modales y toasts (519 líneas, ~25 KB) a `assets/ui-controls.js` con contrato explícito (`fieldHTML`, `selectFieldHTML`, `openModal`, `toast`, etc.) y tests de HTML/escape. Depende de `state`, DOM y iconos; inyectar contexto o mantener namespace controlado.
3. **Etapa 3 · Vistas y acciones de Biblioteca/Recursos (riesgo medio, esfuerzo M).** Extraer `library-view.js` (777 líneas) y `resources-view.js` (~234 líneas de vista + opciones/modales asociados) con APIs de render/acciones y estado recibido; ya existen pruebas de render/permisos que sirven de red de seguridad. Objetivo: reducir ~1 500 líneas y habilitar carga diferida por ruta si se aprueba.
4. **Etapa 4 · Dominio CV (riesgo alto, esfuerzo L, fuera de alcance actual).** Extraer la UI de CV (1 811 líneas/89 KB) y el adaptador CV de `cloud.js` (~590 líneas/24 KB) a un módulo cargado bajo demanda solo para roles/rutas autorizados. Requiere coordinar con la auditoría de CV/seguridad y mantener `CvCore.canManageCv` en el guard de render; no iniciar sin aprobación.
5. **Etapa 5 · Inventarios como módulo de ruta (riesgo medio–alto, esfuerzo L).** Ya están separados del shell (`inventory-*.js` + `cloud.js` RPC); falta cargarlos bajo demanda y extraer la API de Inventarios de `cloud.js` (680 líneas/25 % de bytes) a un adaptador con fachada `DB.inventoryAccess`/RPC; revisar caché PWA y RLS sin cambios de seguridad.
6. **Etapa 6 · Eventos y dominios restantes (riesgo medio–alto, esfuerzo L).** El `onClick`/`onSubmit`/`onInput` concentra 2 550 líneas; migrar por tablas de acciones/dominio (`tasks`, `resources`, `library`, `admin`, `auth`) con pruebas de cada `data-action`, sin cambiar delegación global. Después evaluar views de Tareas/Resumen en módulos con `ctx` explícito.
7. **Etapa 7 · Adaptadores de dominio en `cloud.js` (riesgo alto, esfuerzo L).** Dividir la API de datos por módulos (`tasks`, `resources`, `library`, `private-space`, `notifications`, `inventory`, `cv`) detrás de la misma fachada `window.DB`, preservando `dataGeneration`, sesión, RLS, sincronización y pruebas sintéticas. No hacerlo antes de las etapas 1–2 y de contar con pruebas de contrato/integración; cualquier cambio de red/SQL requiere coordinación con ChatGPT.

### 6.3 Reglas para futuras extracciones

- Una extracción = un PR; medir bytes/líneas y verificar HTML/cuentas con el arnés antes/después; no declarar mejoras de velocidad sin DevTools.
- Módulos puros primero; si necesita `state`/DOM, definir contexto explícito y pruebas de contrato; evitar singletons con estado duplicado.
- Mantener orden de carga y PWA (`sw.js`, `test-bootstrap.js`), actualizar `CACHE_VERSION` en cada cambio frontend y nunca reutilizar versiones de caché.
- No extraer autenticación, roles, RLS ni CV/Inventarios sin coordinación; no crear cachés persistentes entre sesiones.

## 7. Plan de medición manual con Chrome DevTools (para Luis)

Objetivo: validar en el navegador real el coste de renderizado/DOM/red y comparar antes/después de futuras fases. **No insertar datos sintéticos en Supabase producción ni modificar datos**. Usar el portal real con los datos existentes; para escalabilidad extrema, este diagnóstico ya aporta el arnés Node; no crear tablas/registros de prueba en producción.

**Preparación (una vez por sesión de medición):**
1. Anotar fecha, versión (`CACHE_VERSION` visible en `sw.js`), rol/área, navegador y SO; usar Chrome actualizado, ventana de incógnito o perfil sin extensiones. Cerrar otras pestañas.
2. Abrir DevTools (F12) → **Network**: activar «Preserve log», desactivar caché solo para la medición en frío y recargar con `Ctrl+Shift+R`; luego repetir una carga en caliente con service worker activo. Anotar peticiones, `transferred`, `resource size`, y si aparece el aviso de actualización de PWA.
3. En **Application → Service Workers** confirmar el worker activo y la versión de caché; en **Storage** anotar tamaño de Cache Storage. No borrar datos de producción.
4. Opcional para móvil: **Network throttling → Fast 4G** y **Performance → CPU: 4× slowdown**; repetir la misma ruta en escritorio sin throttling.

**Mediciones por ruta (Resumen, Tablero, Tareas, Recursos, Biblioteca, detalle de tarea; e Inventarios/CV solo con un rol autorizado):**
1. **Performance**: iniciar grabación, navegar a la ruta y detenerse tras cargar. Anotar `FCP`, `LCP`, `TBT` (si aparece), `Scripting`, `Rendering`, `Painting`, `GC`, duración total y tareas largas en Main. Guardar el perfil `.json` o captura.
2. **Network**: número de solicitudes y bytes transferidos/decodificados de JS/CSS/fuentes; comparar arranque en frío vs caliente; comprobar que no se descargan de nuevo scripts ya precargados.
3. **Elements**: anotar nº de nodos DOM (contador de Elements) y nº de tarjetas/filas visibles antes/después de buscar, filtrar o cambiar de columna; comprobar si el DOM se reemplaza completo (parpadeo/pérdida de foco/scroll).
4. **Interacciones**: con Performance grabando, escribir en búsqueda (p. ej. 5–10 teclas), cambiar filtros, abrir/cerrar detalle y volver atrás; anotar duración de cada evento, long tasks y si el foco/scroll se conserva.
5. **Memory**: en **Memory** tomar Heap snapshot tras cargar la vista; navegar tres veces entre Resumen ↔ Tablero ↔ Tareas; forzar GC (icono de papelera) y comparar tamaño retenido/DOM nodes. Grabar Allocation instrumentation on timeline durante una búsqueda. Repetir con una pestaña nueva como línea base.
6. **Coverage**: `Ctrl+Shift+P` → *Coverage* → recargar; anotar % no usado de JS inicial. Debe confirmar el peso de Inventarios/CV/QR/Splan en rutas que no los usan (sección 5).
7. **Lighthouse (opcional, no única fuente)**: solo Rendimiento en modo móvil/escritorio, sin guardar datos de negocio; usar el reporte como complemento, no como métrica principal.

**Tabla de registro sugerida (copiar para cada ruta):**

| Campo | Resumen | Tablero | Tareas | Recursos | Biblioteca | Detalle |
| --- | --- | --- | --- | --- | --- | --- |
| Fecha/versión/rol/datos visibles (# tareas, recursos, docs) | | | | | | |
| Frío: req · KB transferidos · LCP/FCP · Scripting (ms) | | | | | | |
| Caliente: req · KB · Load (ms) | | | | | | |
| Nodos DOM · tarjetas/filas · Heap retenido tras 3 navegaciones | | | | | | |
| Interacción búsqueda/filtro: duración · long tasks · foco/scroll OK | | | | | | |
| Coverage JS no usado (%) · observaciones | | | | | | |

**Precauciones:** no usar datos reales en capturas públicas; no pegar tokens/correos; no cambiar datos de negocio; medir 3 veces y usar mediana; comparar siempre misma ruta/rol/red/equipo/versión; cerrar el perfil de grabación antes de abrir incógnito de nuevo. Las métricas de OpenCode en esta fase son del VM Node, no sustituyen esta medición.

## 8. Clasificación de problemas (impacto · riesgo · esfuerzo)

| ID | Hallazgo | Evidencia | Impacto | Riesgo de cambio | Esfuerzo | Siguiente paso |
| --- | --- | --- | --- | --- | --- | --- |
| B1 | HTML/DOM de Tablero y Tareas crece lineal con N | 5 000 ≈ 5.94/6.11 MiB; 80 911/103 810 etiquetas; ~1.70/1.33 s VM | Alto | Medio (scroll/foco/drag/filtros) | L | Medir DOM/parse en DevTools; evaluar virtualización/paginación con producto |
| B2 | Recorridos y orden de eventos/estadísticas en Resumen | 5 000: ~12.5k–13.8k `taskAssigneeIds`, 8 750 eventos (E≈1.75N) ordenados; 166/126 ms VM | Alto en N grande | Medio (empates/orden/permisos) | M–L | Prototipar top‑7/agregados en una pasada y medir en futuro PR |
| B3 | JS inicial/precache sobredimensionado | 1.43 MB JS inicial; 2.34 MB precache; 40.2 % candidatos diferibles; `jspdf` 420 KB precargado | Alto en frío/móvil | Medio (PWA offline/permisos) | M–L | Acordar política offline y priorizar Inventarios/QR+Splan/jspdf |
| B4 | Payload/sync completo de datos sin paginación | `cloud.js` carga módulos completos; refresco activo; 5 000 tareas en memoria/red | Alto si N crece | Alto (SQL/RLS/contratos) | L | Coordinar con ChatGPT; diseñar paginación sin truncar KPIs/búsqueda |
| B5 | `app.js`/`cloud.js` monolíticos | 8 752/4 393 líneas; CV UI 1 811 l; eventos 1 875 l; API Inv. 680 l | Medio | Medio (globals/orden/caché) | L progresivo | Ejecutar etapas 1–2 de extracción pura/UI y medir |
| B6 | Repeticiones en Recursos/Biblioteca | `visibleResources()` dos veces en render completo; `getUser` por creador; `libraryFolderOptionsHTML` O(F²) en modal | Medio con catálogos grandes | Bajo–medio | S–M | Medir con arnés de catálogo y resolver local por render |
| B7 | Usuarios repetidos en detalle/historial | `userById` por comentario/historial/adjunto; no escala con N de tareas | Bajo–medio con historial grande | Bajo | S | Medir y aplicar resolvedor local por render si procede |
| B8 | Memoria/DOM del navegador sin medir | Heap Node ruidoso; HTML/tags deterministas | Incierto hasta medir | N/A | S (medición) | Ejecutar plan DevTools (sección 7) antes de decidir |

## 9. Decisiones pendientes para ChatGPT y Luis (no automáticas)

1. Revisar y aprobar este diagnóstico; no se ha iniciado la fase 11b ni cambios de código/optimización.
2. Priorizar entre **B1/B2 (renderizado y recorridos)**, **B3 (carga diferida/precache)** y **B4 (datos/paginación con Supabase)**; B4 y cualquier cambio SQL/RLS quedan fuera hasta coordinación con ChatGPT.
3. Aprobar la política de offline PWA para módulos diferidos (mantener en precache vs cargar bajo demanda) y el orden de extracciones de la sección 6.
4. Definir si Luis ejecuta el plan DevTools con datos reales y aporta perfiles/medianas para calibrar el arnés.

## 10. Reproducción y archivos

- Herramienta: `tools/performance-diagnostic.cjs` (solo lectura del repo; sintéticos locales; no CI; no modifica producción).
- Comando de captura: `node --expose-gc tools/performance-diagnostic.cjs` · salida JSON: añadir `--json`.
- Documentación actualizada: `docs/performance-roadmap.md` (sección fase 11a), `docs/performance-evaluation.md` (actualización de la evaluación acumulada).
- Sin cambios en `assets/`, `sw.js`, `index.html`, SQL/Supabase, RLS, autenticación, roles, Inventarios, CV, estilos ni versión de caché (`CACHE_VERSION` sigue v198).
