# Portal360 · Inventarios — plan de salida y verificación

Estado: **borrador técnico; NO aprobado para producción**. La conexión automática a SharePoint queda fuera de alcance: no es requisito del importador manual ni de la generación local de DOCX. El uso de archivos y datos reales permanece sujeto a las autorizaciones correspondientes. Referencia funcional `b25c3ae9e19c17528bc359bcc51914656825592a`, CI [132](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50393792131) aprobada. Rama `chatgpt/inventory-phase-1-foundation`, PR [#104](https://github.com/seselogistica008-design/portal-tareas/pull/104), base `main` `01f4a34073c30c3499721400a3c21b0cda2d4f00`. Esta guía no autoriza migraciones, importaciones, conexión SharePoint ni merge.

## 1. Alcance de la entrega inicial

| Área | Se incluye | Queda bloqueado o pendiente |
|---|---|---|
| Base y permisos | 24 tablas públicas RLS y 1 tabla técnica privada RLS; 40 RPC públicas invoker, 19 funciones privadas, perfiles activos | Verificar ACL/roles, API schemas, protección de main y advisors reales con autorización |
| Importador | 19 hojas, archivos locales, revisión de identidad, resolución B/L/R, lotes atómicos hasta 100, altas y vínculos específicos | Carga real, cantidades no cotejadas, conflictos, historial histórico no reconstruido |
| Inventario | Catálogo, ubicaciones, identificadores, custodia directa/heredada, bajas, cambios de ubicación, stock, transferencias, conteo físico | Traslado con custodia vigente no permitido; no eliminación de activos retirados; no exportación sin autorización |
| Responsivas | Preparación, DOCX local privado, referencia a PDF firmado (manual), corrección/anulación auditable | Validación visual en Word, política corporativa de retención, fuentes aprobadas inicialmente vacías, no validar firma automáticamente |
| Tareas | Vínculo IT con intersección de permisos, historial, mantenimiento, alertas privadas, etiquetas QR autenticadas | Prueba cruzada, lectura QR física, concurrencia; no Teams ni correo/push; no cambios a tareas por mantenimiento |
| SharePoint | Contrato de solo lectura documentado | No conexión, consentimiento, credenciales, fuentes, lectura automática o escritura. Requiere aprobación corporativa separada |

## 2. Decisiones de seguridad y revisión técnica

- La rama añade solo el bloque de inventarios de `supabase/schema.sql`; el resto de la referencia SQL de producción permanece sin diff respecto de la base verificada. Se usan `auth.uid()`, `is_it()`, `is_admin()`, `is_super_admin()`, `can_view_task(uuid)` y `can_view_task_row_ids(text,uuid[],uuid)`; se consulta `public.tasks` y se mantiene su RLS.
- No hay dependencias externas nuevas, cambios a vendor/fuentes, datos corporativos publicados ni Edge Functions nuevas. `index.html` y `sw.js` incorporan el código estático; el worker v149 no debe almacenar respuestas privadas. No reactivar Teams.
- Public RPC invoker, permisos de ejecución acotados, definer privados con search_path vacío y verificación de perfil. El esquema `inventory_private` **no debe exponerse en Data API/PostgREST**, ni concederse a roles de login de clientes. El único privilegio de esquema del cliente es USAGE de authenticated, necesario a wrappers.
- El contrato de CI prueba en PostgreSQL 16 y 17 (incluido MAINTAIN en 17) el inventario exacto de objetos, RLS, políticas exclusivamente SELECT, ACL efectivas (incluyendo ACL por defecto amplias del fixture), huellas internas no visibles, funciones y grants, trigger de revisión de stock, e instalación vacía excepto nueve categorías genéricas. No sustituye verificación de roles/revocaciones en Supabase real.
- No existe aún validación de entorno real ni prueba multi-sesión. No prometer seguridad total por CI; abordar hallazgos de staging/advisors antes de autorizar.

## 3. Puertas de publicación

**G0 — revisión de cambios, autorización y respaldo (pendiente).**
- Confirmar cabeza exacta de PR, CI verde de esa cabeza, base actual y diff; si cambia main, sincronizar/revisar y volver a ejecutar CI. Confirmar protección de main sin cambiar configuración sin permiso.
- Obtener autorización expresa del propietario para ambiente de pruebas autorizado y acciones SQL delimitadas. No crear un proyecto o branch remoto con costo potencial sin verificar y confirmar costo/organización con el propietario. Crear respaldo restaurable según capacidades del proyecto y revisar plan de recuperación con responsable. No copiar datos reales al entorno de pruebas. No usar credenciales/passwords en Git, chat, comandos compartidos o logs.
- Confirmar que hay un ambiente aislado para pruebas (o acordarlo). El portal actual es GitHub Pages de producción; no apuntar un frontend de pruebas a DB real. No fusionar para "probar".

**G1 — preflight de DB de destino (pendiente, solo lectura autorizada).**
- Verificar instancia y versión de PostgreSQL. Según metadatos del destino previsto, el motor mayor es 17; CI se amplía para validar 16 y 17 en fixtures desechables, ambos con DDL transaccional. Comprobar versión y configuración efectiva en staging antes de la migración. Verificar roles anon/authenticated/service_role y helper auth.uid / 5 predicados públicos, firma, semántica activa y grants; revisar sin volcar perfiles/datos.
- Confirmar tipos de tasks.id uuid, department text, assignee_ids uuid[], created_by uuid, title text, status text, due_date date; comparar políticas y permisos reales con fixture. Confirmar que inventarios no existe; detener si hay objetos parciales/preexistentes, **no** ejecutar DDL fresco ni reemplazar objetos existentes.
- Confirmar en configuración efectiva Data API que inventory_private **no** es esquema expuesto; verificar propietarios y default ACLs, grants y configuración de acceso a datos con administrador. Verificar advisors sin alterar políticas. Resolver incompatibilidades de forma incremental revisada.

**G2 — migración de primera instalación en staging (pendiente).**
- Usar exclusivamente el bloque de referencia desde el marcador exacto `-- Inventarios · fase 1A:` hasta EOF de la cabeza validada, no el archivo completo. La secuencia canónica está probada en fixture y no requiere Edge Functions nuevas. DDL operativo se prepara fuera del repo, asociado a hash de revisión; no versionar migraciones operativas generales.
- En inventario inexistente, envolver ese bloque ordenado en una sola transacción con comprobaciones previas y posteriores; rechazar preexistencias y versión incompatible. Dentro de la transacción: (1) categorías genéricas/tablas base/RLS, (2) identificadores, custodia, vínculos, stock, conteos/transferencias, auditorías y esquema privado, (3) operaciones/altas/retiros/ubicaciones/identificadores, control de stock y referencias de grupo, (4) importación y mapeos, (5) fichas y consultas, (6) preparación/referencias de responsivas y su índice privado, (7) relación tareas/mantenimiento y (8) transferencia stock, grupos, conciliación. Respetar **orden textual real** de la referencia, no reordenar por número de fase: dependencias SQL ya están intercaladas.
- Postflight de catálogo: 25 tablas RLS, 40 RPC públicas y 19 funciones privadas; ACL efectivas, sin escritura directa ni SELECT de hashes internos, ninguna fuente SharePoint habilitada, ninguna fila de inventario real; solo 9 categorías. No ejecutar fixture ni smoke SQL en destino. Si cualquier comprobación falla antes de commit, rollback de la transacción; no reintentar a ciegas.
- Confirmar refresco de cache de esquema de API si es necesario; comprobar funciones y sesión mediante staging. No importar datos reales.

**G3 — matriz de aceptación manual en staging (pendiente).**
Usar perfiles y registros sintéticos autorizados. Guardar solo resultados sin datos personales, identificadores reales ni capturas corporativas.

| Caso | Procedimiento y resultado esperado |
|---|---|
| Roles | IT member lee y realiza operación permitida; admin IT/global gestiona catálogos/importa; HR, general no superadmin, inactivo, anon y sesión expirada no leen ni escriben; probar ruta directa, no solo menú. Cambiar sesión/rol y comprobar que se limpia UI. |
| Importación | Probar cada archivo/hoja con copias sanitizadas o sintéticas; ceros a la izquierda y campos vacíos, filas duplicadas, categorías, históricos, variantes especiales; vista previa no escribe. Importar lote pequeño confirmado y repetir mismo UUID. Cambiar manualmente dato y comprobar conflicto B/L/R. Nunca inferir cantidades. |
| Activos | Alta manual, edición versión obsoleta, filtros por UUID y por sin ubicación, identificadores únicos IMEI/ICCID, entrega/devolución, vínculo y desvínculo, custodia indirecta y fechas; baja bloqueada con custodia/vínculos y retiro conserva historial. |
| Traslados | Individual sin custodia/vínculos, corrección de origen/destino; grupo principal + accesorios mismo origen, rechazar origen mixto, inactivo, custodia, vínculos/revisiones que cambian. Ver historial común en todas las fichas. |
| Stock | Alta cero, entrada/salida, ajuste autorizado, insuficiente, transferencia par con total constante, observación de conteo sin cambio, conciliación explícita incluida cantidad cero. Dos sesiones: saldo cambia y regresa, debe rechazar conteo viejo; cambio de destino/producto/ubicación; repetir solicitud por desconexión. |
| Responsivas | Cada familia y movimiento exacto, cotejo huella/versión de plantilla privada, abrir DOCX en Word (dos páginas, campos, cláusulas, espacios de firmas); conversión manual autorizada. Sin conexión externa. Con fuente de prueba autorizada, referencia y corrección/anulación; no usar documentos reales. |
| Tareas | Vínculo solo IT visible, sesión sin acceso cruzado, tarea borrada o cambiada de área, inicio/cierre de mantenimiento, bandeja de revisión y vencimientos; sin cambio de asignados/estado/tareas/avisos. |
| QR/PWA | QR contiene solo URL autenticada + UUID; escanear etiqueta de prueba, login y retorno exacto. Perfil no autorizado no obtiene datos. Actualización v149, offline muestra interfaz pero no datos privados, caché no contiene respuestas Supabase. |
| Regresión general | Inicio/cierre sesión, perfiles básicos, configuración, tareas, comentarios/adjuntos, notificaciones: sin Teams; no aviso generado por propias asignaciones, sí por otro actor según permiso. Probar CV y flujos existentes sin información real. |

**G4 — autorización y despliegue de producción (pendiente).**
- Solo después de G0–G3 y resolución de hallazgos: solicitar aprobación explícita de migración y posterior merge. Ejecutar primero preflight y migración revisada en DB de destino con respaldo; confirmar postflight y que portal anterior sigue operativo. Si el preflight no coincide, detener.
- Publicar frontend únicamente después del éxito comprobado del backend; nunca mezclar el PR con cambios no revisados. Verificar resultado de GitHub Pages, PWA y regresión manual autorizada. No configurar fuentes SharePoint ni importar existencias reales con el despliegue.
- Importación inicial por etapas con inventario físico revisado, autorización de datos, responsables definidos, lote pequeño, cotejo e historial; cantidades solo confirmadas por operador. Mantener fuente corporativa intacta.

**G5 — recuperación y contingencias (pendiente de ensayo).**
- Antes de commit de DDL: rollback de la transacción completa al fallo. Después de commit pero antes de merge: no tocar datos, detener publicación; reparar solo con migración revisada. No repetir schema.sql.
- Después de publicación: detener nuevas capturas si hay incidente. Reversión del frontend mediante PR de revert autorizado (no force, no reset, no borrar ramas). Mantener tablas/auditorías y respaldos inalterados; ocultar UI no basta para bloquear RPC, por lo que si se necesita contener escrituras, diseñar y aprobar una revocación acotada de ejecución de RPC/privadas en DB y comprobar permisos. No borrar datos ni aplicar DROP CASCADE.
- Si ya hubo escrituras: preservar auditoría, comprobar estado y solicitudes inciertas, conciliar por solicitudes nuevas y aprobadas. Toda restauración de respaldo completo podría revertir cambios ajenos de tareas/portal: no realizarla sin analizar impacto y autorización específica. No compensaciones automáticas.
- Criterios de detener: permiso inesperado, fuga de datos, inconsistencia de historial, revisión no detectada, importación errónea, fallos del módulo previo, DB/API incompatibles, cambios de base/cabeza sin revalidación.

## 4. Estado de preparación

Desarrollo funcional local a la rama alcanzado (4N/6E); CI 132 aprobada. Gates G0–G5 y SharePoint aún no aprobados. Una estimación de avance no equivale a autorización ni a validación de seguridad. No cambiar producción, ni realizar pruebas de navegador, datos reales o conexión corporativa en esta entrega.

## Primera instalación de producción — 2026-12-18

- Referencia funcional cdfd8b72d285e675e4137a2863353504eaed4553, CI [137](https://github.com/seselogistica008-design/portal-tareas/actions/runs/50400976693) aprobada (SQL, Edge Functions, fixtures PostgreSQL 16 y 17); base main 896abf0492df97af55a3b617d6412ad93ad403c4. Se conservó el reenvío de detalles especiales.
- Decisión operativa excepcional aprobada por el propietario: proceder sin respaldo restaurable confirmado ni staging remoto. Esto no equivale a tener recuperación integral ni aceptación manual; no repetir la excepción como práctica normal.
- Preflight real de solo lectura: 12 columnas de dependencia, 8 funciones de autorización compatibles, RLS en perfiles/tareas, PG17, cero objetos de Inventarios existentes; esquema privado no expuesto según configuración verificada por el propietario. Solo se aplicó el bloque incremental canónico en una transacción con guardas previas y posteriores; no schema.sql completo.
- Migración de primera instalación confirmada y registrada. Verificación independiente: 24 tablas públicas y 1 privada, todas RLS; 40 RPC públicas invoker y 19 funciones privadas, sin grants inesperados ni exposición de huellas internas; trigger de revisión activo. 9 categorías genéricas, cero activos, existencias o fuentes externas. Revisiones de plataforma completadas; persisten avisos preexistentes de protección de contraseñas y funciones definidoras existentes, sin nuevos hallazgos críticos en la revisión. No se consultaron datos reales ni se ejecutaron fixtures contra producción.
- Frontend v150: listo para fusionar únicamente tras la verificación del backend y aprobación del PR. Verificar estado final de #104 y publicación de Pages en GitHub; aceptación manual por propietario pendiente. No importar archivos reales ni activar fuentes externas sin autorización. SharePoint automático permanece fuera de alcance. Plan de contingencia: detener escrituras si hay incidente, conservar datos/auditoría, revertir frontend por PR autorizado y revisar una migración específica si se necesita contener el acceso. No borrar tablas ni datos como rollback automático.
