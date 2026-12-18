# Integración CV, detalles especiales y notificaciones · borrador

Esta rama reúne los cambios de los PR #96, #94, #93 y #95 sin integrar main. Base común revisada; versión PWA v110. No recrear el proyecto QA eliminado. Ninguna de las migraciones de esta rama se ha aplicado, ni se han cambiado flags, secretos o funciones remotas.

## Precondiciones de lanzamiento
- Confirmar aprobación del propietario para merge y operaciones productivas, aprobación empresarial de privacidad para enviar CV a OpenAI, respaldo y ventana operativa. Producción no es un entorno de prueba.
- Revisar las definiciones, permisos y triggers reales frente a los borradores SQL. Convertir el candidato CV a migración versionada por el procedimiento del proyecto. Mantener migraciones operativas generales según AGENTS.md. No ejecutar schema.sql completo.
- Los borradores separados son docs/cv-narrative-rpc-migration-draft.sql, docs/special-messages-migration-draft.sql y docs/portal-notifications-migration-draft.sql. No contienen IDs de participantes ni datos reales.
- Confirmar que no hay reemplazos CV pendientes, que los modelos y los límites son compatibles, y mantener el procesamiento pausado durante la transición. No se ha comprobado el valor de los flags remotos.
- Validar el módulo privado antes de configurar y activar la pareja; definir limpieza de borradores cancelados/abandonados y tratamiento de baja de cuentas. No usar mensajes o fotografías reales para pruebas.

## Orden de operación, sujeto a autorización
1. Revisar PR de integración y conservar las ramas originales como referencia; no fusionar individualmente los mismos cambios y el PR combinado.
2. Preparar migraciones por separado y verificar sintaxis, permisos, dependencias y respaldos. Aplicar primero CV, luego el módulo privado (pareja aún sin configurar/deshabilitada) y después el centro de notificaciones. Las notificaciones no reconstruyen asignaciones históricas.
3. Desplegar cv-chat de solo lectura, cv-process y special-message-verify con JWT habilitado, desde un commit fijado. El retiro posterior de notify-teams tiene un plan separado en NOTIFICATIONS.md; no reactivar el endpoint antiguo. Mantener CV_NARRATIVE_ENABLED=false/ausente mientras no se complete el preflight; la ruta normal falla cerrada. Mantener antiguos flags de piloto desactivados.
4. Publicar frontend y verificar GitHub Pages y caché. Activar narrativa únicamente con autorización y controles completados. Configurar la pareja privada solo con IDs verificados fuera de Git y después de aceptación.
5. Verificar con documentos sintéticos y cuentas aisladas: PDF digital, complejo, escaneado, DOCX, nombre nulo/corrección, un envío al proveedor por intento, respuesta inválida sin segunda llamada, reserva hash, descarga original, historial de solo lectura (initialize y message no invocan IA). Detalles: entrega inmediata/programada, seis fotos, rechazo de formatos y metadatos, acceso ajeno denegado, cierre e historial, cambio de sesión, edición/cancelación antes de hora. Notificaciones: asignación individual/múltiple, cambio de área, retiro/reasignación, lector independiente, mensaje privado y nota, admin ajeno, móvil y oscuro.

## Contención y reversión
Ante un fallo detener la activación: pausar CV, deshabilitar la pareja mediante operación administrativa autorizada, retirar el frontend mediante un cambio revisado con versión de caché creciente; conservar datos históricos y eventos. No borrar tablas, objetos o históricos para revertir. El contrato RPC conserva la versión anterior. El retorno al antiguo cv-chat con inferencia no es un rollback aceptable. No hay pruebas funcionales ni compilación confirmadas; revisar y validar antes de producción.
