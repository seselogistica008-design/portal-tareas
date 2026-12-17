# Portal360 · Inventarios — arquitectura y plan de entrega

Estado: borrador Fase 1A. No desplegar ni ejecutar schema.sql completo. No contiene datos corporativos reales.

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
