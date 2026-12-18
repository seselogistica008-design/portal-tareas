# Portal360 · Inventarios — bitácora y continuidad

**Última actualización: 2026-12-18.** Este documento registra entregas y sirve como punto de partida para nuevos chats. No contiene información corporativa real. Leer junto con [AGENTS.md](../AGENTS.md), [arquitectura](inventory-architecture.md), SECURITY.md y el diff actual del PR. Las secciones de arquitectura antiguas describen el estado de su entrega, no necesariamente el actual.

## Punto de reanudación

- Repo: seselogistica008-design/portal-tareas.
- Rama de trabajo: chatgpt/inventory-phase-1-foundation.
- PR abierto, borrador: [#104](https://github.com/seselogistica008-design/portal-tareas/pull/104), base main. Verificar estado, SHA de cabeza y base en GitHub antes de escribir; los SHA de esta bitácora son hitos históricos, no instrucciones para reset.
- Último hito de código de esta entrega: a1bd01ea80b941076b16f5b158c47baeba709bcc (bandeja privada de seguimiento de mantenimiento, caché v143). El commit documental posterior puede tener otra cabeza.
- Última validación confirmada antes de esta entrega: [ejecución 123](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50362729599), éxito, commit 6e49e0f608c06e6ad15971e806a30839fa3749b9.
- Fase 6D implementada en borrador: bandeja privada de trabajos abiertos, tarea vencida según fecha local de consulta y casos que requieren revisión; recálculo en vivo con RLS de intersección, conteos/paginación/filtros solo visibles, apertura de equipo revalidada. Sin notificación persistida ni envío Teams/email/push. Verificar CI de nueva cabeza; 6C confirmada en CI 123. Sin merge, migración, despliegue ni datos reales.
- Próximo bloque recomendado: 6E QR autenticado con UUID opaco, sin datos PII ni credenciales y sin acceso anónimo. Después fase 7 SharePoint solo lectura: preparar contrato/configuración privada, conexión real requiere aprobación corporativa. Notificaciones push/Teams/email de inventario no se envían: evaluar solo con autorización y política de audiencia. Antes de producción: pruebas manuales, concurrencia/RLS real, retención, bibliotecas aprobadas, Word, migraciones incrementales. Transferencias de stock/traslados coordinados pendientes; conciliación requiere cantidades verificadas.

## Alcance aprobado y restricciones

Portal360 es auxiliar de Sistemas, no reemplaza SharePoint corporativo. SharePoint y sus Excel/PDF son de solo lectura; no escribir, sincronizar en ambos sentidos, alterar permisos o eliminar automáticamente. Conservar cambios manuales al reimportar. Acceso: administradores generales activos y miembros/admin activos de IT; importaciones, resolución y catálogos reservados a administradores autorizados. RH, otros miembros e inactivos no acceden. RLS y RPC validan los permisos, no solo menú. No crear cuentas de acceso a partir de nombres de empleados. Responsivas: preservar plantillas corporativas aprobadas de escáner, celular y computadora, entrega/devolución y ambas páginas; guardar referencias privadas a PDF firmados en SharePoint, no copiar documentos indiscriminadamente. No publicar logos corporativos en la UI del portal.

Entorno: no instalar programas ni alterar equipo corporativo, vendor o fuentes. No escribir main; autorización expresa para merge y despliegue, no repetir schema.sql en base existente. Migraciones operativas generales fuera del repo; schema.sql referencia. No ejecutar pruebas de navegador/E2E/capturas salvo petición explícita; CI sintético y fixture aislado sin producción. No subir Excel, PDF, plantillas reales, datos personales, PIN, PUK, secretos ni enlaces corporativos a repositorio público. No almacenar datos corporativos en Supabase hasta autorización correspondiente. Sin dependencias nuevas. Identidad visual: azul #0066F9, negro #171717, Aspekta, modos claro/oscuro. No montar datos privados en caché PWA; subir CACHE_VERSION cuando se integre frontend.

## Estado de las siete fases

| Fase | Estado verificable | Pendientes |
|---|---|---|
| 1 Arquitectura y seguridad | 1A–1D: 12 tablas base, RLS, altas versionadas, asignación/devolución, vínculos, stock, identificadores y auditoría | Concurrencia multi-sesión, revisión de esquema y advisors de Supabase autorizado |
| 2 Importador | Lector OOXML, 19 hojas con mapeos (11 básicos y 8 especiales; Ingreso tiene ruta de alta nueva independiente y BATERIAS y SIM tienen confirmación individual de primer vínculo con cotejo explícito, cuatro hojas de accesorios permiten altas nuevas de catálogo y HISTORICO se coteja sin escrituras), comparación B/L/R, vista previa, lotes atómicos de hasta 100, snapshot, coordinador y resolución descriptiva. 3 tablas de importación adicionales | Cantidades de stock no verificadas; resolver P/N o descripciones repetidos manualmente y conservar históricos originales. Validación navegador, revisión de identidad, fuente/fecha de descarga y pruebas completas |
| 3 Interfaz | 3A–3C: importador montado, rutas autorizadas, dashboard, catálogo paginado y ficha de activo en rama | Edición visual, historial ampliado, validación en navegador |
| 4 Asignaciones | 4A directorio/ficha; 4B altas/edición; 4C entregas/devoluciones; 4D vínculos e historial; 4E identificadores y búsqueda exacta; 4F catálogos/ubicación; 4G existencias y movimientos; 4H filtros exactos de ubicación en activos/existencias; 4I bajas auditadas de activos individuales; 4J cambios de ubicación auditados e historial; 4K historial paginado de custodia indirecta por accesorio/responsable | Transferencias de stock/traslados coordinados, conciliación de stock, navegación cruzada y exportaciones |
| 5 Responsivas | 5A preparación; 5B revisión local; 5C borrador DOCX privado; 5D referencia manual; 5E corrección, anulación y nuevo registro auditados | Validación visual Word y proceso de firma, retención y autorización/configuración corporativa |
| 6 Integración | 6A vínculos IT; 6B navegación cruzada; 6C ciclos de mantenimiento; 6D bandeja privada en vivo | QR autenticado; notificaciones externas solo con permiso y audiencia autorizada |
| 7 SharePoint | Pendiente; sin conexión ni permisos concedidos | Aprobación corporativa, acceso de mínimo privilegio de lectura y eventual indexación PDF |

## Bitácora de entregas (acumulativa)

Los commits son ejemplos de hitos por entrega; Git conserva el detalle de todos los commits. Los enlaces a CI corresponden exclusivamente a esa revisión.

| Entrega | Hito | Cambio principal | Validación posterior |
|---|---|---|---|
| 1A | PR #104 abierto | docs/inventory-architecture.md y 4 tablas iniciales de solo lectura | Incluida en ejecución 23 |
| 1B / inicio 2 | cb81add | Asignaciones, accesorios, stock, auditoría, reconciliador y fixtures | [23](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50162269215) éxito |
| 1C / mapeos | 2b19f08 | Altas/edición con revision; adaptador de 19 hojas | [29](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50163389507) éxito |
| 1D / preview | 98df9fa | IMEI/ICCID, apertura de stock, coincidencias cruzadas | [36](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50164207694) éxito |
| 2A lector | a04d825 | Lector local ZIP32/OOXML y límites; sin macros | [43](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50165025249) éxito |
| 2B | df5da89 | Baselines, lotes, filas y confirmación SQL transaccional | [47](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50165687296) éxito |
| 2C | 21ea15d | Snapshot SQL y coordinador JS con selección y reintentos | [55](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50166517964) éxito |
| 2D | e316c37 / 9af75cc / a921d74 / 66b9166 | Resolución descriptiva por campo, auditoría de decisiones, pruebas SQL y JS | [62](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50167356120) éxito |
| 3A | aad9c33 / 1e3b839 / 265ed92 / 744d43f / 85add64 | Vista aislada, CSS, pruebas de selección y revisión de lote | [69](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50168509760) éxito |
| 3B | c79b938 / 4c2e8ea / dfa19c1 / 576fd0e / d3b353a / 64a184e / 75f5619 / afbd1bf / ffa1d7f / ff1f698 | Dashboard SQL, fachada de sesión, navegación, montaje, caché v117 y pruebas | [81](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50170567834) éxito |
| 3C | 32e47ff / cdf5478 / d602ad4 / 9d6bf03 / 1cce39f / e6d1ae0 / 58ba742 / c5671de | RPC de listado/ficha, ruta y UI, búsqueda y cursor, custodia, pruebas y caché v118 | [89](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50171416719) éxito |
| 4A | a87182f / a70562a / 2f7cb67 / 5cdd0e8 / bdd3603 / 5591e83 / d2b19c8 / 67be68e | Directorio, ficha integral de empleados, custodia paginada, historial, RLS, pruebas y caché v119 | [98](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50172432576) éxito |
| 4B | fe7d90c | Formularios básicos, parches versionados, reintento idempotente, consulta de solicitud propia y caché v120 | [99](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50203934884) éxito |
| 4C | 6ceff87 | Selector de responsables activos, entregas/devoluciones, consulta de movimiento y caché v121 | [100](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50204501146) éxito |
| 4D | 93753c6 | Vínculos exclusivos, historial paginado, corrección de fecha de custodia derivada y caché v122 | [101](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50205640420) éxito |
| 4E | fb5eed4 | Edición especializada por categoría, revisión y reintento de solicitud, búsqueda exacta, caché v123 | [102](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50206732339) éxito |
| 4F | e86d341 | Catálogos administrativos, alta/edición de ubicaciones y productos, selección de ubicación del activo, caché v124 | [103](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50207651348) éxito |
| 4G | e1566d0 | Existencias, alta en cero, entradas/salidas/ajustes diferenciales, historial y caché v125 | [104](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50208615525) éxito |
| 2E | 57dda0d | Ocho hojas especiales leídas y revisadas localmente, separadas de los lotes básicos, caché v126 | [105](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50209720771) éxito |
| 2F | 54ba957 | Ingreso solo altas nuevas, separación de lotes, trazabilidad y validación SQL, caché v127 | [106](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50210689985) éxito |
| 2G | ebc82a9 / e817889 | Primer vínculo individual batería/escáner, bloqueo de custodia e historial, trazabilidad de origen, caché v128 | [107](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50212092187) detectó delimitador SQL inválido; corregido, [108](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50212267774) éxito |
| 2H | 485ca74 | Cotejo físico ICCID, teléfono opcional y primer vínculo SIM; sin alta ni cambio de identificadores, caché v129 | [109](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50217767745) éxito |
| 2I | 8059b0c | Alta individual de catálogo de accesorios, procedencia declarada y cotejo histórico local, caché v130 | [110](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50219027478) éxito |
| 4H | 119c764 | Filtros por UUID de ubicación registrada, incluidas inactivas y activos sin ubicación; paginación y caché v131 | [111](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50219857743) éxito |
| 4I | d38f13f | Baja de activo auditada e inmutable, sin custodia/vínculos, sin reactivación o eliminación, caché v132 | [112](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50220785228) éxito |
| 4J | 35dc2e6 | Cambio auditado de ubicación de activo: traslado/registro/corrección, historial, caché v133 | [113](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50328849509) éxito |
| 4K | 7c5fbd5 / 26b24d9 | Historial de custodia indirecta por intersección de registros, acceso acotado y caché v134 | [114](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50331197049) detectó palabra reservada SQL; corregida, [115](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50331415129) éxito |
| 5A | 07e16ac | Registro de preparación por movimiento auditado de entrega/devolución, ficha de activo y empleado; sin PDF ni firma, caché v135 | [116](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50336671255) éxito |
| 5B | 1a5a11f | Sugerencias de contexto, revisión local de campos y formato DOCX/huella por familia; caché v136 | [117](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50338741044) éxito |
| 5C | 235134c | Rellenado en memoria de los originales privados por familia y descarga DOCX sin firma; validación de paquete/relaciones y caché v137 | [118](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50344943529) éxito |
| 5D | b82b97b | Referencia privada de PDF tras revisión manual; catálogo autorizado inicialmente vacío, RLS, registro único, UI de fichas y caché v138 | [119](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50346170744) éxito |
| 5E | 41374c5 | Cadena documental inmutable, índice privado de referencia vigente, corrección/anulación/nuevo registro, caché v139 | [120](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50347753725) éxito |
| 6A | b20ac5c | Vínculos de activos a tareas existentes IT, historial, RLS de intersección y búsqueda paginada, caché v140 | [121](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50358084090) éxito |
| 6B | f399602 | Panel privado de activos vinculados por tarea, navegación cruzada con revalidación, caché v141 | [122](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50361415195) éxito |
| 6C | f788c4c | Ciclos de mantenimiento tipados y auditados por vínculo, inicio/cierre explícito, historial paginado, caché v142 | [123](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50362729599) éxito |
| 6D | a1bd01e | Seguimiento privado de trabajos abiertos, revisión/vencimiento, filtros/conteos y reconsulta de acceso, caché v143 | CI de nueva cabeza pendiente al documentar |

## Mapa del código y validaciones

- supabase/schema.sql: referencia canónica; bloque de inventarios comienza en el comentario "Inventarios · fase 1A:" y debe mantenerse al final mientras CI use ese extractor. 16 tablas y RPC/implementaciones privadas. Revisar permisos efectivos en ambiente autorizado, no ejecutar todo el archivo.
- assets/inventory-reconcile.js: comparación por campo, sin I/O. inventory-source-map.js: encabezados y clasificación. inventory-workbook.js: lectura local. inventory-preview.js: detección cruzada. inventory-import.js: snapshot, preparación, confirmación y decisiones. inventory-import-view.js y .css: interfaz de importador. inventory-workspace.js: permisos de UI, resumen, catálogo paginado, fichas de activos y empleados, formularios de alta/edición, entregas/devoluciones, vínculos/historial, edición de identificadores, catálogos administrativos, selector de ubicación, existencias y movimientos, filtros exactos por ubicación, montaje. Los módulos se cargan en index.html antes de app.js en rama de trabajo; cloud.js ofrece DB.inventoryAccess; inventory-responsiva.js: contrato por familia, revisión local y comprobación estructural/huella; inventory-responsiva-docx.js: rellenado DOCX y validación de paquete local; inventory-workspace.js incorpora referencia privada de PDF e historial de cambios para admin, tareas relacionadas para inventario y panel inverso en detalle IT bajo permisos cruzados; app.js ruta de ficha por UUID; inventory-workspace.js historial, inicio/cierre y bandeja de seguimiento de mantenimiento; sw.js v143 precarga código, no datos. No desplegados.
- tests/inventory-*.test.cjs: pruebas Node puras/sintéticas. tests/sql/inventory_fixture.sql y inventory_smoke.sql: PostgreSQL 16 desechable. .github/workflows/integration-release-validation.yml: ejecuta esos casos además de los módulos existentes. CI no valida navegador real ni producción.
- docs/inventory-architecture.md: contratos y decisiones por entrega. Este archivo: punto de reanudación y bitácora.

## Actualizar en cada entrega

Antes de finalizar un bloque de desarrollo, añadir una entrada con fecha, alcance, archivos y commits, cambios de comportamiento/seguridad, pruebas realizadas y resultado verificable o pendiente, pasos manuales, bloqueos y siguiente trabajo. Actualizar el punto de reanudación y el estado de fases; conservar el historial, no presentar un porcentaje estimado como aprobación. Si se necesita continuar en otro chat, leer primero este documento y AGENTS.md, consultar PR #104 y CI de la cabeza real, y respetar límites de autorización. No guardar información real de empleados/equipos ni contenido de chats privados aquí.

## Mensaje de reanudación para un chat nuevo

"Continuemos Portal360 Inventarios. Repositorio seselogistica008-design/portal-tareas; revisa el PR #104 y su rama actual, AGENTS.md, docs/inventory-handoff.md y docs/inventory-architecture.md. Verifica el SHA y CI actuales; retoma el siguiente pendiente documentado sin tocar producción, importar datos reales ni hacer merge sin mi autorización expresa. Documenta cada entrega en la bitácora."
