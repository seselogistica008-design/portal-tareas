# Seguridad

## Cómo reportar un problema

No abras un issue público con detalles de una vulnerabilidad. Usa **Security → Report a vulnerability** en GitHub (Security Advisories) o contacta al administrador del portal por un canal privado.

## Qué se publica y qué no

El repositorio y GitHub Pages son públicos. Eso significa que cualquier persona puede leer:

- El código HTML, CSS y JavaScript.
- El esquema de referencia `supabase/schema.sql` y las políticas RLS que contiene.
- La URL del proyecto de Supabase y la `publishable key`.
- Los iconos neutros y recursos de identidad.

Lo que **no** se publica en el repositorio son las tareas, los correos, los comentarios, los adjuntos ni los datos de las personas: esos viven en Supabase y están protegidos por autenticación y RLS.

El esquema de referencia se publica para mantenimiento. Las migraciones del módulo CV se versionan en `supabase/migrations/` y sus pruebas en `tests/sql/`; las migraciones operativas generales no relacionadas con CV, hotfixes y respaldos SQL se mantienen fuera del repositorio.

`supabase/schema.sql` es la referencia canónica, no una herramienta de migración. No lo ejecutes indiscriminadamente sobre una base existente como sustituto de las migraciones. Cualquier cambio futuro de estructura debe reflejarse en `schema.sql`; las migraciones del módulo CV se aplican en orden y no de forma automática.

La `publishable key` está diseñada para el navegador. **Nunca** se debe poner la `service_role` key, una contraseña de base de datos ni un secret de Edge Functions en el repositorio, en `assets/config.js` o en cualquier archivo que llegue al navegador.

## Modelo de seguridad

- La interfaz solo oculta opciones; la autorización real está en **Row Level Security**.
- Un usuario inactivo no puede leer ni escribir datos.
- La pantalla de cuenta pendiente usa `get_my_access_state()`, que solo devuelve `id`, `name` y `active` del propio usuario; no expone el perfil completo.
- Un miembro solo ve sus tareas y las de “Todo el equipo” de su área; RH miembro solo las suyas.
- Solo el administrador general cambia roles y áreas; los administradores de área activan o desactivan a su propia gente.
- Las operaciones privilegiadas sin identidad JWT —el SQL Editor ejecutado como rol privilegiado y `service_role` cuando `auth.uid()` devuelve NULL— omiten **todas** las validaciones de `protect_profile_update()`. Deben reservarse exclusivamente para bootstrap y mantenimiento controlado; no son una vía para la gestión diaria desde la app.
- Los adjuntos están en un bucket privado y se sirven con URLs firmadas temporales.
- Las fotos de perfil están en el bucket privado `avatars`; solo el equipo activo puede verlas mediante URL firmada.
- La biblioteca documental usa el bucket privado `library-documents`; las descargas y la vista previa de PDF usan URLs firmadas temporales. General es visible para todo el personal activo y solo lo administra el admin general; los documentos de áreas específicas se limitan por RLS. Las versiones son inmutables en tabla y Storage; el borrado de un documento pasa por `delete_library_document()`, que elimina primero las filas y después limpia los archivos huérfanos. El bucket acepta PDF, Office, imágenes, TXT, CSV, RTF y ZIP, siempre con el límite de 25 MB.
- Los favoritos de recursos son personales y no cambian la audiencia del recurso.
- El área (General / Sistemas / Recursos Humanos) se asigna manualmente desde Administración, no por el correo.
- Un usuario de RH con rol Miembro solo puede leer y modificar sus propias tareas; no ve las de “Todo el equipo” ni las de otras personas. Esta regla se aplica con RLS, no solo en la interfaz.
- En tareas, un responsable que no la creó solo puede cambiar `status` y `priority`; `protect_task_fields()` lo impone comparando columnas, independientemente de RLS. La excepción interna usa `is_internal_task_session()` (JWT `service_role`/rol `service_role`, o `session_user` administrativo cuando no hay `SET ROLE`), no simplemente `auth.uid()` nulo: una petición `anon` sigue bloqueada.
- Los recursos con `audience = 'hr'` solo los ve RH; `audience = 'it'` solo Sistemas; `audience = 'all'` solo el equipo general; `audience = 'both'` General y RH; `audience = 'everyone'` todas las áreas.
- Un administrador de área solo ve usuarios, tareas y recursos de su área. El administrador general conserva la visibilidad completa.
- El historial de tareas es de solo lectura para el usuario autenticado; el trigger `log_task_history()` lo escribe con `SECURITY DEFINER`.
- `resources.created_by` e `id` están protegidos por `resources_protect`; solo el superadministrador general o las operaciones con `auth.uid()` NULL pueden cambiarlos.
- La sección **QR a PDF** procesa las imágenes localmente en el navegador; no las envía a Supabase ni a un servidor. El OCR también se ejecuta localmente con Tesseract.js.
- La sección **Splan** procesa los correos `.eml`, sus QR y sus datos localmente en el navegador; no los envía a Supabase ni a un servidor. El historial local solo guarda identificadores y hashes, no nombres ni direcciones.
- La sección **Resumir CVs** es exclusiva de RH. `is_cv_hr_viewer()` exige un perfil activo de Recursos Humanos (admin o miembro) y excluye explícitamente al administrador general; permite consultar y descargar. `is_cv_hr_admin()` exige además rol admin de RH y habilita subir, procesar, reintentar y eliminar. La creación de nuevos reemplazos de CV está deshabilitada en `cv-create`; `cv-process` conserva compatibilidad para terminar de forma segura cualquier reemplazo que ya estuviera pendiente. Los CV viven en el bucket privado `hr-cvs` y el documento original se abre con URLs firmadas de vida corta (60 segundos) generadas solo dentro de la vista de RH. Esas URLs no deben registrarse en logs, guardarse en el historial del navegador ni compartirse con personas ajenas a RH. `hr_candidates.profile_overrides` solo puede actualizarse por admin RH mediante la RPC `update_cv_candidate_profile()`, que registra la auditoría; `hr_candidate_changes` es de solo lectura desde el navegador y no hay UPDATE directo del navegador sobre `profile_overrides`. Los mecanismos SQL de reemplazo se conservan para compatibilidad y limpieza de registros previos; las RPC `prepare_cv_replacement()` y `promote_cv_replacement()` son `SECURITY DEFINER` con `search_path=''`, solo tienen `EXECUTE` para `service_role` y mantienen un único documento vigente por candidato (`hr_candidates.current_document_id`). El documento anterior no se modifica ni se elimina mientras el reemplazo esté pendiente o en proceso; solo pasa a tumba de eliminación después de validar y activar el nuevo. Si falla la limpieza del anterior, el nuevo permanece vigente y la tumba permite reintentar el borrado sin afectar al nuevo. RH elimina cada candidato o documento manualmente y con confirmación; no hay borrado automático de candidatos ni retención de versiones anteriores como historial. La reserva atómica de duplicados por SHA-256 vive en `cv_hash_reservations`, con RLS activa, sin privilegios directos para `public`, `anon`, `authenticated` ni `service_role`; solo se opera mediante las funciones `SECURITY DEFINER` con `search_path=''` `acquire_cv_hash_reservation()` y `authorize_cv_ai_processing()`, y el trigger `sync_cv_document_hash_reservation()`, con `EXECUTE` exclusivo de `service_role`. `authorize_cv_ai_processing()` valida en una sola transacción el documento y la propiedad de la reserva SHA-256 inmediatamente antes de la llamada a IA. El hash nunca se expone al navegador ni se registra en logs.

- Los filtros compartidos de candidatos usan `hr_cv_filters`, visible y administrable solo por perfiles activos de RH mediante RLS. `hr_candidates.filter_id` permite una sola clasificación por candidato; el navegador solo recibe UPDATE sobre esa columna, nunca sobre `profile_overrides`. Al eliminar un filtro, la FK `ON DELETE SET NULL` devuelve sus candidatos a “Sin clasificar”. La migración `20261216150000_add_cv_candidate_filters.sql` debe aplicarse antes de publicar la interfaz.

## Lista de comprobación

### Supabase

- [ ] Activar CAPTCHA (Turnstile o hCaptcha) en Authentication.
- [ ] Revisar los límites de intentos y de correo en Authentication → Rate Limits.
- [ ] Activar la confirmación de correo o usar SSO; no confiar en un correo no verificado.
- [ ] Activar MFA para las cuentas administradoras.
- [ ] Configurar un SMTP propio (Resend, Brevo, SendGrid) para correos reales.
- [ ] Revisar la lista de Redirect URLs y dejar solo las direcciones válidas.
- [ ] Crear el primer administrador general manualmente antes de abrir el registro público.
- [ ] Probar las políticas RLS con una cuenta de miembro y otra inactiva.
- [ ] No exponer correos de empleados a todos los miembros si se consideran confidenciales.
- [ ] Mantener la `service_role` key únicamente en el servidor o en Supabase.

### GitHub

- [ ] Activar 2FA en la cuenta propietaria.
- [ ] Activar Secret scanning y Push protection.
- [ ] Activar Dependabot para las dependencias.
- [ ] Proteger la rama `main` y revisar quién tiene acceso de escritura.
- [ ] No subir `.env`, migraciones operativas generales no relacionadas con CV, hotfixes, respaldos SQL ni archivos de configuración local. Las migraciones de CV y sus pruebas SQL sí se versionan en `supabase/migrations/` y `tests/sql/`.

### Publicación

- [ ] GitHub Pages no permite configurar cabeceras HTTP personalizadas. Si se necesitan CSP, HSTS o control de acceso, usar Cloudflare Pages, Azure Static Web Apps u otro host.
- [ ] Hacer privado el repositorio **no** hace privado el sitio de GitHub Pages: eso requiere GitHub Enterprise Cloud con Pages access control.
- [ ] Si el portal debe ser privado, poner una puerta de acceso delante (Cloudflare Access, Azure Static Web Apps) o usar un host con autenticación.

## Datos personales

El respaldo JSON de Administración incluye correos y datos de las personas. Guárdalo en un lugar cifrado y con acceso restringido. No lo subas al repositorio.

## Integración v110 (pendiente de despliegue)
El nuevo CV falla cerrado si la ruta narrativa no está autorizada; no hay consultas posteriores a la IA. Los detalles especiales requieren pareja activa configurada fuera de Git, RLS y verificación de fotos desde el servidor; no se consideran cifrado de extremo a extremo. Las notificaciones no amplían permisos de las tareas ni de Mi espacio. Consultar `docs/integration-release-plan.md`; no aplicar SQL ni habilitar el módulo privado sin la revisión y aceptación previstas.

## Vista previa de perfil y notificaciones internas

La tarjeta de contacto consulta por UUID solo `id, name, email, department, active, avatar_path, color` bajo la RLS existente de `profiles`. Si la persona solo es visible por una tarea autorizada, se usa la proyección mínima ya existente de `get_visible_task_profiles` (nombre y avatar); nunca se obtiene correo o área mediante privilegios adicionales. Cierra la vista en navegación, cambio de sesión y refresco normal; no almacena datos de tarjeta en caché ni añade RLS/RPC. No hay revocación instantánea de datos ya visualizados. Los eventos nuevos de asignación registran actor desde auth.uid() del trigger, y la política de lectura lo excluye sin cambiar el conjunto de otros destinatarios. La retirada del envío a Teams deja el endpoint inerte en código; requiere autorización para desactivar en producción. Consultar NOTIFICATIONS.md.

### Reenvío de detalles especiales

El emisor activo del par habilitado puede solicitar `resend` únicamente para un detalle publicado cuya entrega ya inició. La RPC `special_message_mutate` comprueba identidad, par, estado y fechas con el reloj de la base de datos, bajo el bloqueo del mensaje. Restablece exclusivamente su marca de cierre; no cambia contenido, galería, fechas ni preferencia de la destinataria. El resultado no distingue entre un detalle cerrado y uno ya pendiente. La sorpresa vuelve a estar disponible para el próximo inicio de sesión, en el orden de entregas pendientes y solo si la destinataria permite ventanas emergentes. El reenvío no habilita editar detalles entregados ni expone identificadores del par.
