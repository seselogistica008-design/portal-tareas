# Notificaciones internas de Portal360

La campana del portal es la única integración de avisos de tareas que se mantiene. No hay envíos a Teams, email ni push. El historial y contador son individuales; las notificaciones de Mi espacio conservan sus reglas privadas.

## Asignaciones

- Una asignación nueva registra un evento por cada responsable activo que se añadió; la identidad del ejecutor se obtiene de `auth.uid()` dentro del trigger PostgreSQL, nunca de un dato proporcionado por el navegador.
- El usuario que hace la asignación no puede consultar ese evento, ni en el contador ni en el historial, incluso si es administrador general o uno de los responsables.
- Los nuevos responsables distintos del actor reciben su aviso. Los otros administradores mantienen el alcance ya existente: general, las tareas que puede ver; de área, tareas de su área y asignaciones propias. No se amplía la visibilidad de tareas ni perfiles.
- Si alguien se autoasigna, no ve su propio evento; los otros administradores autorizados sí pueden ver la asignación. Una edición sin nuevos responsables no genera eventos. Retirar un responsable revoca el evento anterior; reasignar crea uno nuevo.
- Los eventos históricos carecen de actor verificable; conservan el comportamiento previo, sin inferir ni borrar registros. El cambio se aplica a nuevos eventos.

## Retiro de Teams

El frontend ya no llama a `notify-teams`, ni en tareas ni en comentarios. Se retiró el campo de correo para Teams de edición de perfil y administración. La columna legada `teams_email` no se borra automáticamente (retención de datos requiere decisión). El código de `supabase/functions/notify-teams/index.ts` es un endpoint inerte HTTP 410, sin acceso a datos, secretos, ni servicios externos: sirve para cerrar llamadas de clientes PWA anteriores cuando se despliegue. No se recrea la RPC de lectura exclusiva de Teams.

**Estado: PR #105 integrado a main el 2026-12-18.** Endpoint inerte v53 y migración incremental aplicada; verificación de catálogo confirmó RLS, trigger, grants y revocación de la RPC histórica. Pendientes: validación visual, publicación efectiva de Pages, revisar workflow y secreto legado con el propietario; no se borraron datos históricos.

Orden propuesto, tras aprobación explícita de despliegue:
1. Revisar catálogo de base y versión actual de eventos y triggers; preparar migración incremental de actor nullable, política SELECT y trigger desde el bloque canónico de `supabase/schema.sql`. Si el centro interno aún no existe, adaptar e instalar su esquema completo en ambiente autorizado. El borrador existente de CI es solo referencia; nunca ejecutar el schema completo sobre base existente.
2. Desplegar primero el endpoint inerte en la función existente `notify-teams` o retirar esa función desde la consola autorizada. Verificar que no envía aunque un cliente antiguo intente llamar. Desactivar el workflow de Teams que usaba exclusivamente Portal360 si existe, y retirar únicamente el secreto `TEAMS_WEBHOOK_URL` una vez verificado que ninguna otra integración lo usa. No retirar claves compartidas ni workflow de otros servicios. Revocar o eliminar exclusivamente la RPC histórica `public.get_task_notification_profiles(uuid,uuid)` tras comprobar dependencias. No borrar mensajes anteriores de Teams.
3. Aplicar la migración revisada de notificaciones y verificar permisos con usuarios ficticios. No tocar eventos históricos ni restablecer lecturas.
4. Publicar frontend con caché nueva (v145 o superior si se integran otros PR); verificar que clientes anteriores actualicen.

## Verificación manual requerida

Sesión A asigna a B: A no presenta aviso propio ni incremento, B lo recibe y administrador C lo ve solo si tiene alcance. A se autoasigna: A no recibe aviso, C sí si le corresponde. B asigna a A: A recibe. Probar múltiples responsables, edición sin cambios, retiro/reasignación, roles/áreas distintas, contador, historial, lecturas independientes, Mi espacio y llamadas de cliente PWA anterior a Teams. Confirmar que no hay peticiones externas de aviso. La CI usa solo un fixture PostgreSQL temporal; no valida la configuración real.

Ver también [diseño del centro interno](docs/portal-notifications-design.md).

## Inventarios (borrador 6D)

El seguimiento de mantenimiento se consulta únicamente en la bandeja del resumen de Inventarios. La consulta aplica RLS de ambos módulos, clasifica trabajos abiertos y no persiste ni envía notificaciones. No se incorpora a Teams, email, push ni al centro global; cualquier entrega externa requerirá aprobación específica de audiencia, canal y contenido mínimo. No exponer identificadores de inventario, custodia, documentos ni permisos a usuarios que no tengan acceso. Ver docs/inventory-architecture.md, fase 6D.

## Bandeja de pendientes y descarte personal

La campana muestra hasta cinco avisos sin leer, filtrados antes de paginar. Abrir un aviso o marcarlo como leído lo retira de la bandeja y conserva su historial. El historial permite eliminar avisos individuales (incluidos los pendientes) o todas las leídas. El descarte persiste en `portal_notification_receipts.dismissed_at`, asociado al usuario actual, y no borra eventos compartidos, tareas ni mensajes. Descartar un pendiente también crea su recibo de lectura, por lo que el contador disminuye. Las políticas de visibilidad existentes permanecen vigentes; las RPC se ejecutan con los permisos del usuario y RLS.

La campana duerme con Zzz cuando el conteo confirmado es cero, y se mueve brevemente al aumentar el conteo. Respeta el tema, color personal y reducción de movimiento. Un error de conexión no se interpreta como ausencia confirmada de avisos.

Verificación manual: marcar un aviso sin abrirlo, abrirlo desde el historial, descartar uno pendiente y uno leído, eliminar todas las leídas sin tocar pendientes, recargar en otra sesión del mismo usuario, comprobar que otro usuario autorizado conserva sus propios avisos y comprobar paginación cuando los avisos más recientes ya están leídos. Verificar animación, móvil, tema oscuro y reducción de movimiento.
