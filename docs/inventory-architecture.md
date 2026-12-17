# Portal360 · Inventarios — arquitectura y plan de entrega

Estado: borrador Fases 1A/1B/1C/1D y vista previa de Fase 2. No desplegar ni ejecutar schema.sql completo. No contiene datos corporativos reales.

## Decisiones de alcance

- Portal360 es una herramienta auxiliar del equipo de Sistemas, no el inventario oficial de TI. SharePoint sigue siendo la fuente corporativa; Portal360 nunca escribe en sus Excel ni altera permisos de documentos.
- Solo perfiles activos de Sistemas (admin o miembro) y administradores generales activos pueden consultar el módulo. Se reutilizan public.is_it() y public.is_super_admin() existentes; no se añade bypass ni se confía en la UI.
- Operaciones ordinarias propuestas para estos mismos perfiles; importaciones, resolución de conflictos y plantillas solo para admin general o admin de Sistemas. Las escrituras todavía están denegadas en Fase 1A, hasta diseñar auditoría y RPC transaccionales.
- No almacenar PIN, PUK, contraseñas, claves de licencia ni copias completas de Excel. DNI y otros identificadores personales solo si existe autorización y necesidad; preferir completar datos sensibles de responsiva localmente sin persistirlos. No incluir registros, documentos internos, enlaces reales ni plantillas de la empresa en Git o caché PWA.

## Fase 1A — modelo mínimo

Tablas nuevas en schema.sql: inventory_categories, inventory_locations, inventory_people, inventory_assets. Categorías con código estable; ubicación operativa independiente de department de perfiles. La persona responsable no tiene por qué ser usuaria del portal. Código de empleado opcional; nombre no es identificador único. Identificadores propios UUID; número de serie/folio texto, nunca convertir a número. No imponer unicidad global de serie o folio sin reconciliar origen; no identificar un activo solo por nombre de equipo.

El estado operativo del activo es independiente de la asignación. Asignado/disponible se calculará a partir de asignaciones vigentes y estado operativo, no se duplicará como campo editable. Accesorios con serie pueden ser activos; los de cantidad serán existencias en una tabla posterior, con movimientos transaccionales; no inventar números de serie. SIM se identificará por ICCID textual, separado del número telefónico y del dispositivo. IMEI 1/2 y demás identificadores específicos se modelarán con reglas por tipo; nunca usar un PIN como identificador. No crear asociaciones por coincidencia ambigua.

Fase 1A concede SELECT a authenticated con RLS de acceso activo; sin INSERT/UPDATE/DELETE ni permisos anon/service_role para las tablas nuevas. No cambia perfiles, tablas existentes, UI, Storage ni Edge Functions. SQL de referencia únicamente; migración operativa incremental fuera del repo conforme AGENTS.md, previa revisión de esquema real y autorización. No hay datos de empleados ni dispositivos.

## Fase 1B — relaciones, auditoría y mutaciones

Diseñar inventory_identifiers, inventory_assignments, inventory_asset_links, catálogo y stock, movimientos y auditoría. Una sola asignación vigente por activo (índice parcial), conservar intervalos y devoluciones; enlaces con fechas y exclusividad según tipo de accesorio; movimientos de stock no negativos bajo bloqueo de fila; auditoría inmutable al cliente con actor auth.uid(), fecha servidor y operación transaccional. Validar concurrencia y permisos dentro de la BD, no solo UI. Evitar cascadas destructivas y bajas físicas automáticas. Definir retención de datos y baja de personas con autorización corporativa.

## Fase 2 — importaciones repetibles de Excel

Compatibilidad prevista con ESCANER, TELEFONIA V2, TABLET, CARGADOR Y BATERIA ESCANER, IMPRESORA y PC (incluido XLSM sin ejecutar macros). Verificar encabezados reales, formatos, filas históricas, tipos de identificador y columnas ambiguas antes de implementar cada mapeo. Parseo local sin enviar archivos originales al servidor; límites de tamaño, filas, fórmulas no ejecutadas, tratar celdas como datos no HTML; advertir pérdida de precisión Excel en identificadores largos y nunca reconstruir dígitos perdidos por inferencia. No persistir columnas innecesarias. Guardar origen lógico y clave estable, identificador del lote, fecha, valores normalizados permitidos por campo y versión de importación. Validar/mostrar vista previa y confirmar por administrador. No equiparar folios repetidos ni reimportar historial como equipo nuevo.

Comparación por campo: B = último valor de origen observado y reconciliado, L = valor local, R = nuevo origen. R=B conserva L; L=B permite proponer R; L=R no requiere conflicto; cambios divergentes se muestran para decisión explícita y conservan L. En conflicto, no avanzar B hasta resolver; guardar R pendiente y versión del lote. Campo ausente no equivale a vacío; borrado explícito requiere revisión. Filas ausentes no eliminan activos. Campos exclusivamente locales nunca se reemplazan. Confirmación transaccional con versión esperada para detectar cambios concurrentes. Identidad ambigua queda pendiente; deduplicar lotes y filas sin confiar solo en número de fila. Mostrar importación anterior, origen, discrepancias y resultado; no escribir SharePoint.

## Fase 3 — interfaz

Menú visible solo a perfiles autorizados; rutas directas, búsquedas y API también deben fallar cerrado. Dashboard por categorías, búsqueda por serie/folio/modelo, fichas, filtros de ubicación/estado. No usar localStorage, service worker ni logs para datos de inventarios, documentos o tokens. Reutilizar diseño Portal360.

## Fase 4 — asignaciones y movimientos

Ficha de persona: equipos vigentes, accesorios relacionados, historial de entrega/devolución, responsivas pendientes/firmadas y exportación autorizada. El histórico no se sobreescribe al cambiar de responsable. La generación de un borrador no confirma una entrega ni una firma.

## Fase 5 — responsivas

Tres plantillas internas suministradas (escáner, celular, computadora); preservar formato aprobado, revisión documental, cláusulas, páginas y campo firma. Seleccionar entrega/devolución, fecha real del movimiento, nombre, DNI si corresponde y empresa. Campos según categoría: escáner marca/modelo/serie/IMEI, SIM serie y chip code; móvil marca/modelo/SN/IMEI1/IMEI2, SIM serie/chip code/número; PC marca/modelo/número de modelo/SN/nombre PC y cargador marca/modelo/serie. No interpretar chip code automáticamente como PIN o ICCID sin validación. Notas editables. Previsualizar y descargar PDF; nunca marcar firmado por solo generarlo. Las plantillas se cargarán por vía privada autorizada o local; no se versionan en Git. Mantener versión de plantilla y trazabilidad. PDF firmado oficial permanece en SharePoint; registrar referencia privada, estado validado por usuario y relación con movimiento/persona/activo. No publicar enlaces anónimos ni aceptar URLs de esquemas inseguros; validar tenant/host autorizado. Revisar clasificación, retención y política corporativa antes de persistir documentos o datos personales. Si se requiere Storage, bucket privado y RLS en metadata y objetos, no reutilizar buckets públicos.

## Fase 6 — integración Portal360

Tareas de mantenimiento y notificaciones dentro del mismo perímetro de permisos, QR sin datos personales ni acceso anónimo. No filtrar inventarios vía notificaciones, historial global, exportaciones ni copias de seguridad no autorizadas.

## Fase 7 — SharePoint de solo lectura

Con aprobación de TI y responsable de datos, evaluar acceso de mínimo privilegio a archivos concretos; no credenciales en frontend/Git. Importación automática crea propuestas, no sobrescribe conflictos. No asumir acceso disponible. Índice PDF: sugerir por identificadores y fechas; OCR si necesario y autorizado, sin servicios externos no aprobados; revisión humana de coincidencias. Las firmas existentes permanecen en SharePoint.

## Criterios de aceptación de la base

- Matriz RLS: admin general activo, admin IT activo, miembro IT activo pueden leer; admin RH, miembro RH, miembro general, admin de área general no superadmin, inactivos y anon no pueden leer filas. En esta subfase ninguna cuenta de cliente puede escribir.
- Probar contra fixture aislada, no producción; verificar grants efectivos, permisos de funciones existentes y ausencia de exposición por vistas/RPC/Storage. Después revisar advisors en entorno de prueba.
- Las tablas existentes no cambian. No aplicar schema.sql completo. Ninguna importación real ni datos personales hasta contar con autorización y controles validados. El propietario conserva autorización explícita de merge/despliegue.

## Entrega técnica 1B y avance 2 — estado actual

Se añadieron siete tablas de referencia: inventory_identifiers, inventory_assignments, inventory_asset_links, inventory_products, inventory_stock, inventory_stock_movements e inventory_audit. Son de lectura exclusiva para perfiles autorizados; las tablas 1A continúan sin mutaciones directas. La única API de mutación inicial es inventory_operation, invoker, con implementación privilegiada en inventory_private (obligatorio mantener este esquema fuera de Data API). La implementación verifica auth.uid() y perfil activo de IT o admin general; ajuste de stock exige además admin. No hay permisos de escritura directa desde clientes, ni función de borrado.

Contrato de operaciones (UUID de solicitud nuevo por intención; reutilizar únicamente para reintento idéntico):
- assign: subject activo individual operativo, related persona activa; una asignación vigente. Un accesorio vinculado no puede asignarse de forma independiente.
- return: subject activo, related ID de asignación vigente esperada; no cierra una asignación posterior.
- link: subject equipo principal, related accesorio individual operativo; pares de categorías permitidos explícitamente, un solo padre vigente por accesorio; sin cadenas ni ciclos.
- unlink: subject equipo principal, related ID del vínculo vigente esperado; no cierra un vínculo posterior. La ficha deberá distinguir asignación propia de custodia derivada de un vínculo activo.
- stock: subject fila de existencia, delta entero no cero, reason receipt/issue/adjustment, related nulo; no negativos, desbordamiento rechazado, movimiento con antes/después. No implementa transferencias ni entregas de existencias a personas todavía.

Las operaciones bloquean filas involucradas, conservan historial y crean el registro de auditoría con actor y hora de servidor en la misma transacción. Reintentos idénticos devuelven el resultado anterior; reutilizar request_id con otro actor o parámetros se rechaza. No se permite crear/editar catálogos, personas, identificadores, activos ni existencias desde cliente todavía: queda pendiente RPC validada de alta/edición con concurrencia y auditoría, importación, desactivación y estados. No se ha ejecutado el esquema en Supabase. No hay firma ni documento generado por asignar.

Fase 2 parcial: assets/inventory-reconcile.js contiene una función pura de comparación B/L/R por campo permitido. Devuelve keep, converged, propose, review o conflict sin mutar ni guardar. Ausente no equivale a null; borrado explícito y cambios de identidad requieren revisión; valor local existente sin baseline divergente se trata como conflicto. No interpreta números como identificadores, no procesa campos locales ni secretos. Aún no está cargado por index.html ni cacheado por sw.js. Pendientes: parseo XLSX/XLSM, mapeos validados, persistencia de lotes/baseline, deduplicación, resolución y commit transaccional con versión esperada. No se conecta a SharePoint.

Validación añadida: tests/inventory-reconcile.test.cjs (Node sin dependencias), tests/sql/inventory_fixture.sql y tests/sql/inventory_smoke.sql (perfiles sintéticos, autorización, historial, stock y reintentos). El workflow integration-release-validation.yml extrae únicamente el bloque final de inventarios para probarlo en una instancia PostgreSQL 16 desechable; mantener dicho bloque al final o actualizar el extractor. No usa credenciales ni datos de producción. Estas pruebas no sustituyen revisión de permisos y advisors de Supabase real, pruebas de concurrencia multi-sesión ni aceptación manual. Mantener PR en borrador hasta resolver pendientes y aprobar migración incremental; no ejecutar schema.sql completo. El núcleo aislado no modifica la UI ni requiere cambio de caché hasta su integración.

## Entrega 1C — altas y edición

inventory_save_record acepta UUID de solicitud, entidad, UUID de registro, revisión esperada (0 para alta), y objeto de campos explícitos. Devuelve la revisión confirmada. Solo perfiles activos de Sistemas y administradores generales para activos/personas; ubicación y producto reservados a administradores autorizados. Las cuatro entidades tienen revision bigint; cambios con versión obsoleta se rechazan. Los campos no enviados se conservan; null explícito solo para opcionales. Lista cerrada de campos, valores textuales, límites, FKs y checks; no se acepta actor, fecha, revisión, identificadores de acceso ni datos secretos en payload. No permite reclasificar un activo/producto ya creado ni retirar un activo con asignación/vínculo vigente. Bloquea la fila para serializar con operaciones de fase 1B. No hay eliminación ni desactivación de catálogos/personas desde cliente en esta entrega.

inventory_record_audit conserva actor, entidad, UUID, revisiones y nombres de campos modificados; no copia valores personales. La huella de solicitud no se concede al navegador; permite reintento idéntico, no reutilización con diferente actor/payload. Es auditoría de metadata, no un historial de valores de campo anterior/nuevo. No debe exportarse de forma indiscriminada. Las columnas con SELECT parcial requieren enumerar campos (no select *). Continúan pendientes alta de filas de stock, identificadores especializados, gestión de bajas, revisión de autorización/retención y concurrencia multi-sesión.

## Fase 2 — adaptador de encabezados

Se inspeccionaron localmente los encabezados de los seis libros originales, sin importar sus datos a servicios ni versionar los libros. assets/inventory-source-map.js reconoce 19 nombres de hojas: 11 tienen mapeo posicional de campos básicos, ocho se clasifican explícitamente para revisión (histórico, ingreso, relaciones, SIM y stock). La validación contrasta los encabezados mapeados; no confunde series de accesorios con la principal. Los valores numéricos de identificadores, fórmulas incluso con caché, marcadores vacíos y series duplicadas requieren revisión; se descartan columnas no permitidas. Los folios numéricos también se revisan, aun si parecen válidos. No se generan asignaciones ni se interpreta el estado operativo automáticamente. No hay lectura XLSX binaria todavía; el adaptador recibe celdas tipadas de un futuro lector, con filas posicionales desde el encabezado. Los campos sensibles, datos de personas y relaciones permanecen fuera de este adaptador hasta diseñar su flujo autorizado. La detección de duplicados solo cubre una hoja en este paso; falta comparar entre libros y contra BD, persistir lotes y versiones base, y validar/confirmar transaccionalmente.

Pruebas sintéticas de mapeo y guardado versionado agregadas a CI. La ejecución 23 del commit cb81add aprobó los tres trabajos de la entrega anterior. No equivale a aprobación de los commits nuevos. No se carga el JS nuevo en index.html, no se modifica la caché PWA, ni se activa módulo en producción.

## Entrega 1D — identificadores y apertura de existencias

inventory_save_identifiers recibe UUID de solicitud, UUID de activo, revisión esperada del activo y parche JSON de identificadores. Comparte bloqueo de fila y revisión con inventory_save_record: editar identificadores invalida ediciones antiguas del activo. IMEI1/IMEI2 solo para escáner, celular o tablet; ICCID y teléfono solo en el activo SIM independiente; número de parte para cualquier categoría. Se aceptan valores textuales normalizados, no valores numéricos. IMEI exactamente 15 dígitos, ICCID 18–22 dígitos (validación sintáctica, no certificación de autenticidad), teléfono 7–15 dígitos con + opcional. PIN, PUK y campos ajenos se rechazan. Los índices únicos bloquean IMEI repetido incluso entre slots e ICCID repetido entre SIM; los duplicados históricos deben reconciliarse antes de cargar, nunca truncar ni inventar identificadores. No impone unicidad a teléfono o número de parte. Null explícito elimina un identificador actual; se conserva metadata de auditoría, no el valor eliminado. La huella de solicitud está restringida igual que en 1C.

inventory_create_stock permite a admin general o admin IT activo crear una fila de existencia por producto/ubicación activos. Inicia siempre en cero; cualquier saldo inicial se registra como entrada o ajuste auditado mediante inventory_operation. No permite que miembros creen filas ni modificar cantidad directamente. Reintento idéntico retorna el mismo UUID; la restricción producto/ubicación evita duplicados. Pendientes: baja controlada, transferencias y conciliación de stock, retención, validación de concurrencia en múltiples sesiones y revisión de permisos reales. No se aplicó en producción.

## Fase 2 — vista previa de lote

Se contrastaron nuevamente los encabezados de los seis libros originales en lectura local; los encabezados básicos de las once hojas mapeadas coinciden. No se versionaron filas de origen. inventory-preview.js recibe resultados tipados del adaptador y una instantánea completa autorizada de activos con revisión, más baseline por activo y origen previamente confirmado. No lee archivos directamente ni guarda registros. Clasifica cada fila en new_candidate, match_candidate, review o conflict. La serie se compara sin distinguir mayúsculas para sugerir coincidencias, nunca es prueba de identidad ni permiso de escritura. Duplicados de serie entre hojas/libros o en el inventario existente, incompatibilidad de categorías, folios repetidos por categoría y folio que apunta a otro activo requieren revisión humana. Los datos locales se conservan según el comparador B/L/R y las propuestas llevan revisión esperada. Las ocho hojas especiales permanecen separadas de las altas de activos.

El motor presupone un snapshot completo, no una página parcial. La UI/servidor deberá garantizarlo, comprobar identidad de origen y volver a validar coincidencias, revisión y permisos al confirmar; no aceptar la salida del cliente como autorización. Aún faltan lector de archivos XLSX/XLSM, tratamiento de hojas especiales, persistencia de orígenes/lotes/baselines y RPC de confirmación. No se realiza ninguna importación automática ni se escribe SharePoint. Los módulos JS siguen aislados de index.html y PWA.

Pruebas de IMEI/ICCID, revisiones compartidas y stock inicial, así como ocho casos de preview, añadidas al CI. Los tres trabajos de la ejecución 29 del commit 2b19f08 terminaron con éxito; los nuevos commits necesitan su propia validación. No se hicieron pruebas de navegador ni despliegue. El PR sigue en borrador.
