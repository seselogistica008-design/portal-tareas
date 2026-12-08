# Portal de Tareas · Sesé

Portal web para organizar las tareas del equipo: cada tarea tiene un responsable (o se asigna a todo el equipo), un estado, una prioridad y comentarios.

Esta es la **versión compartida**: la interfaz se publica como sitio estático (por ejemplo en GitHub Pages) y los datos se guardan en **Supabase**, así que todo el equipo ve las mismas tareas.

## Cómo funciona

```
Navegador  →  GitHub Pages (HTML, CSS, JS)  →  Supabase (PostgreSQL + Auth + RLS)
```

- Cada persona inicia sesión con su **correo y contraseña**.
- La **primera cuenta** que se registra queda como administradora.
- Las cuentas siguientes quedan **pendientes de activación** hasta que un administrador las active.
- Los datos se comparten entre todos los miembros activos.
- Los permisos se controlan con **Row Level Security (RLS)** en Supabase.
- No se guarda ninguna clave secreta en el navegador: solo la `publishable key`, que está diseñada para ser pública.

## Primeros pasos (solo una vez)

### 1. Preparar Supabase

1. Entra al proyecto en [supabase.com](https://supabase.com).
2. Ve a **SQL Editor → New query**.
3. Si es una instalación nueva, ejecuta `supabase/schema.sql` desde la copia local del administrador.
4. Si **ya tenías la base de datos creada**, ejecuta las migraciones pendientes de la carpeta local `supabase/`, en este orden:
   - `actualizacion-visibilidad.sql`
   - `actualizacion-recursos.sql`
   - `actualizacion-historial.sql`
   - `actualizacion-adjuntos.sql`
   - `actualizacion-rh.sql`
   - `actualizacion-rh-visibilidad.sql`
   - `actualizacion-eliminar-usuarios.sql`
   - `actualizacion-splan.sql`
5. Pulsa **Run** después de cada archivo.
6. En **Authentication → Providers → Email**, deja **Confirm email** activado para producción. Para pruebas internas se puede desactivar, pero ten en cuenta que entonces el correo no está verificado y no sirve como prueba de identidad.
7. Comprueba que **Allow new users to sign up** esté activado.

> La carpeta `supabase/` está **excluida del repositorio** mediante `.gitignore`, con excepción de `supabase/functions/` (el código de las Edge Functions no contiene secretos). Los SQL se conservan en la copia local del administrador y no se publican. Si alguno ya estaba versionado, quítalo del seguimiento con `git rm --cached <archivo>`; el historial anterior no se borra automáticamente.

### 2. Crear la cuenta de administrador

La forma más sencilla:

1. Abre el portal (`index.html` o la URL de GitHub Pages).
2. Pulsa **Crear una cuenta**.
3. Usa tu correo y una contraseña.
4. Como es la primera cuenta, entrarás directamente como **administrador**.

También puedes crearla desde **Supabase → Authentication → Users → Add user** (marcando la opción de auto-confirmar). El trigger del esquema crea el perfil automáticamente y, si es el primer usuario, queda como administrador.

### 3. Invitar al equipo

1. Inicia sesión como administrador.
2. Ve a **Administración → Compartir portal** y copia el enlace.
3. Comparte el enlace con el equipo.
4. Cada persona crea su cuenta con su correo.
5. En **Administración → Cuentas pendientes**, pulsa **Activar** en cada persona.
6. Ya pueden entrar y ver sus tareas y las de **Todo el equipo**.

## Uso diario

- **Resumen**: tareas abiertas, en revisión y completadas; tareas de todo el equipo; actividad reciente; gráficas por estado y prioridad de tus tareas y, para administradores, del equipo. Los administradores pueden alternar entre **Mis tareas** y **Todo el equipo**.
- **Tablero**: columnas Pendiente, En progreso, En revisión y Completada. Las tarjetas se arrastran entre columnas.
- **Tareas**: búsqueda y filtros por estado, responsable y prioridad.
- **Recursos**: directorio compartido de enlaces útiles, con categorías y buscador. Los administradores pueden marcar un recurso como **Solo Recursos Humanos**.
- **QR a PDF** (solo RH): convierte una carpeta, varios PNG o un ZIP de invitaciones QR en un PDF con una página por persona, su nombre completo y el número de página.
- **Detalle**: descripción, adjuntos, comentarios, historial de cambios, responsable, estado y prioridad; los cambios se guardan al instante.
- **Adjuntos**: imágenes, PDF, Word, Excel o texto de hasta 10 MB por tarea, en un bucket privado, con **vista previa**, **arrastrar y soltar** y un **ID corto** (`ADJ-XXXXXX`) en lugar del nombre del archivo.
- **Historial**: quién cambió el estado, la prioridad, el responsable o el título y cuándo.
- **Equipo** (solo administradores): carga de trabajo por persona.
- **Administración** (solo administradores): activar cuentas, cambiar roles, marcar el área (General o Recursos Humanos), desactivar accesos, eliminar usuarios y descargar un respaldo JSON. El área es solo una etiqueta visible; no cambia permisos.
- **Eliminar tareas**: abre el detalle de la tarea; el botón **Eliminar** está arriba a la derecha para administradores y para quien creó la tarea.
- **Perfil**: nombre, color de avatar, contraseña y **modo oscuro** desde la barra lateral.

La aplicación refresca los datos automáticamente cada 30 segundos y al volver a la pestaña.

## Instalar como aplicación (PWA)

El portal incluye `manifest.webmanifest`, un service worker (`sw.js`) y una página de sin conexión. Se puede instalar como aplicación:

- **Edge/Chrome de escritorio:** icono de instalar en la barra de direcciones o menú → Aplicaciones → Instalar este sitio.
- **Android:** menú del navegador → Instalar aplicación.
- **iPhone/iPad:** Compartir → Añadir a pantalla de inicio.

La interfaz queda cacheada para abrir sin conexión; las tareas, comentarios y adjuntos necesitan conexión porque viven en Supabase. Si después de publicar no ves los cambios, cierra y vuelve a abrir la aplicación o borra los datos del sitio. El service worker usa una versión de caché (`CACHE_VERSION` en `sw.js`) que conviene subir cuando cambien los archivos.

## Visibilidad por rol

- **Administrador**: ve todas las tareas del equipo y puede alternar el resumen entre sus tareas y las de todo el equipo. Tiene acceso a **Equipo** y **Administración**.
- **Miembro**: ve únicamente las tareas asignadas a su usuario y las que están en **Todo el equipo**. No ve las tareas de otras personas ni puede asignarlas a terceros.
- Estas reglas se aplican también en la base de datos con **Row Level Security**: no basta con ocultarlas en la interfaz.

La tarjeta **Completadas** del resumen es personal: cuenta solo las tareas completadas por ti (o por todo el equipo si eres administrador y seleccionas ese alcance). Las tarjetas del resumen son clicables: muestran las tareas de esa categoría.

## Visibilidad de Recursos Humanos

El área se asigna manualmente desde **Administración → Editar usuario → Área**. No se deduce del correo y no concede permisos por sí sola.

Para un usuario con **Área = Recursos Humanos** y rol **Miembro**:

- Ve únicamente las tareas asignadas a su propio usuario. No ve las tareas de “Todo el equipo” ni las de otras personas.
- Su resumen es un panel de RH, con sus propias tareas y los recursos asignados a RH; no muestra “Tareas del equipo” ni actividad de otras personas.
- En **Recursos** solo ve los enlaces marcados como **Solo Recursos Humanos**.
- No puede asignar tareas a otras personas ni crear tareas para “Todo el equipo”.
- Sigue siendo miembro: no accede a **Equipo** ni a **Administración**.

Un usuario con rol **Administrador** conserva la visibilidad completa aunque tenga Área = Recursos Humanos. Si quieres que alguien de RH tenga la vista restringida, su rol debe ser **Miembro**.

Los recursos generales existentes quedan como **Todo el equipo** y, por tanto, no aparecen en el portal de RH. Para asignar un recurso a RH, edítalo y cambia **Visible para** a **Solo Recursos Humanos**. Los cambios se aplican también en la base de datos mediante RLS, no solo en la interfaz.

## QR a PDF (solo Recursos Humanos)

La sección **QR a PDF** solo aparece para usuarios con **Área = Recursos Humanos**. Sirve para juntar las invitaciones PNG de Teams en un solo PDF:

- Acepta una carpeta completa, varios PNG o un archivo `.zip`.
- Lee el código QR de cada imagen. El QR contiene un código; el nombre no viaja dentro del QR.
- Usa el nombre del archivo como nombre de la persona.
- Para los archivos llamados `Screenshot...`, el OCR local se ejecuta automáticamente y lee el nombre del texto de la imagen (`Hi ...`). Usa el modelo de español para respetar la ñ y las tildes; si no se reconoce, se puede escribir a mano.
- Genera un PDF tamaño Carta con una página por persona, encabezado con **Página X de N**, el nombre completo fuera del encabezado, la imagen completa y el código QR.
- Permite dejar el nombre del PDF automático o escoger **Otro - Escribir nombre manualmente**.
- Al pulsar **Generar PDF**, el navegador abre el diálogo del sistema para elegir dónde guardarlo (en navegadores compatibles). Si no lo soporta, lo descarga directamente.

Todo el procesamiento ocurre en el navegador: las imágenes no se suben a Supabase ni a ningún servidor. La primera vez que se usa el OCR se descargan las librerías y el modelo de español desde los archivos locales del proyecto; después el navegador puede reutilizarlos.

## Visitas de Splan

La integración está documentada en `SPLAN.md`. Resume:

- Power Automate lee los correos de Splan desde una carpeta de Outlook.
- La Edge Function `splan-intake` extrae el QR y los datos.
- Las visitas se guardan en Supabase y se ven en la sección **Splan** del portal.
- Solo RH y administradores pueden verlas.
- No requiere API de Splan ni un buzón compartido para empezar.

## Notificaciones a Teams

La integración está documentada en `NOTIFICATIONS.md`. Es la ruta simple:

- El portal llama a la Edge Function `notify-teams` al asignar una tarea o comentar.
- La función envía un Adaptive Card al workflow de Teams.
- **No usa Database Webhooks ni la sección Integrations.**
- Solo necesitas crear el workflow de Teams, desplegar la función y guardar `TEAMS_WEBHOOK_URL` como secreto.

La URL del webhook se queda en Supabase; nunca se envía al navegador.

## Publicar en GitHub Pages

1. Crea un repositorio **público** en GitHub, por ejemplo `portal-tareas`.
2. Sube estos archivos manteniendo la estructura:
   - `index.html`
   - `manifest.webmanifest`
   - `sw.js`
   - `offline.html`
   - `README.md`
   - `SECURITY.md`
   - `.gitignore`
   - la carpeta `assets/`

> La carpeta `supabase/` no se sube porque está en `.gitignore`. Si ya se había subido antes, quítala del repositorio con `git rm -r --cached supabase` y haz commit.
3. Ve a **Settings → Pages**.
4. En **Build and deployment**, elige **Deploy from a branch**.
5. Selecciona la rama `main` y la carpeta `/ (root)`.
6. Guarda y espera uno o dos minutos.
7. La URL será `https://TUUSUARIO.github.io/portal-tareas/`.

Después de publicar:

- En Supabase, ve a **Authentication → URL Configuration** y pon esa URL como **Site URL** y en **Redirect URLs**. Así funcionarán los enlaces de confirmación y recuperación de contraseña.
- Comprueba que el portal abra correctamente y que puedas iniciar sesión.
- Antes de publicar el logo y el fondo de Sesé en un repositorio público, confirma que está permitido por la política de la empresa.

## Estructura del proyecto

```
portal-tareas/
├─ index.html                 Página de entrada
├─ manifest.webmanifest       Manifest de la PWA
├─ sw.js                      Service worker (caché de la interfaz)
├─ offline.html               Página de sin conexión
├─ README.md
├─ SECURITY.md                Política y lista de comprobación
├─ NOTIFICATIONS.md           Integración con Teams
├─ SPLAN.md                   Integración de visitas de Splan
├─ .gitignore                 Excluye supabase/* (salvo functions/), .env y .vs/
├─ assets/
│  ├─ config.js               URL y publishable key de Supabase
│  ├─ supabase.js             Cliente oficial de Supabase (UMD, local)
│  ├─ cloud.js                Sesión, datos y operaciones contra Supabase
│  ├─ app.js                  Vistas, navegación y formularios
│  ├─ icons.js                Iconos y logotipo Sesé
│  ├─ qr-tool.js              Sección QR a PDF (solo RH)
│  ├─ styles.css              Estilos e identidad corporativa
│  ├─ theme.js                Aplica el tema antes del primer pintado
│  ├─ pwa.js                  Registro del service worker
│  ├─ favicon.svg
│  ├─ fonts/                  Tipografía Aspekta
│  ├─ pwa/                    Iconos 192/512, maskable y Apple
│  ├─ brand/                  Fondo corporativo de Teams
│  └─ vendor/                 jsQR, jsPDF, JSZip y Tesseract locales
└─ supabase/                  SQL local · functions/ versionado
   ├─ schema.sql                    Esquema completo
   ├─ actualizacion-visibilidad.sql Permisos por rol
   ├─ actualizacion-recursos.sql    Recursos
   ├─ actualizacion-historial.sql   Historial de cambios
   ├─ actualizacion-adjuntos.sql    Bucket y tabla de adjuntos
   ├─ actualizacion-rh.sql          Etiqueta de área (Recursos Humanos)
   ├─ actualizacion-rh-visibilidad.sql  Tareas y recursos restringidos para RH
   ├─ actualizacion-eliminar-usuarios.sql  Eliminación de usuarios desde Administración
   ├─ actualizacion-splan.sql       Visitas de Splan
   ├─ functions/notify-teams/index.ts  Edge Function para avisos de Teams
   └─ functions/splan-intake/index.ts  Recepción de visitas de Splan
```

## Seguridad y datos

- El repositorio y GitHub Pages son públicos: el código, el esquema SQL y los recursos de marca son visibles. Las tareas, correos y adjuntos viven en Supabase y están protegidos por RLS.
- Hacer privado el repositorio **no** hace privado el sitio de GitHub Pages. Para un portal privado hace falta GitHub Enterprise Cloud con Pages access control o una capa de acceso como Cloudflare Access o Azure Static Web Apps.
- La `publishable key` puede estar en el frontend; no da acceso a nada sin las políticas RLS correctas.
- **Nunca** pongas la `service_role` key (o una clave secreta) en `config.js`, en GitHub ni en el navegador.
- Consulta `SECURITY.md` para la lista de comprobación y el canal de reporte de vulnerabilidades.
- Los usuarios inactivos no pueden leer ni escribir tareas.
- Solo los administradores pueden activar cuentas o cambiar roles.
- Un usuario no puede ascenderse a administrador por su cuenta.
- Los adjuntos están en un bucket privado: solo se pueden ver si se puede ver la tarea.
- El historial y los comentarios siguen la misma visibilidad que la tarea.
- Los correos de los miembros son visibles para el equipo activo. Si se consideran confidenciales, hay que restringir esa política RLS y mostrar solo el nombre al resto del equipo.
- El plan gratuito de Supabase puede **pausar el proyecto tras varios días sin actividad**. Si el portal se usa con frecuencia no pasa nada; si queda inactivo, se reactiva desde el panel de Supabase.

## Respaldos

- **Administración → Descargar respaldo** genera un JSON con usuarios, tareas, comentarios, recursos, historial y metadatos de adjuntos.
- Los archivos de los adjuntos viven en el bucket privado `task-attachments` de Supabase Storage; el JSON no contiene los archivos.
- Los respaldos automáticos de la base de datos se gestionan en **Supabase → Database → Backups**.
- No hay importación desde el portal en esta versión: la base de datos se administra desde Supabase.

## Identidad corporativa

- Azul Sesé `#0066F9`, negro `#171717` y blanco.
- Logotipo oficial de Sesé y tipografía **Aspekta**.
- Fondo corporativo de Teams en la pantalla de acceso.

## Problemas frecuentes

- **“No se pudo conectar”**: revisa tu conexión y que el proyecto de Supabase no esté pausado.
- **“Tu cuenta está pendiente”**: un administrador debe activarla desde **Administración**.
- **“Confirma tu correo”**: revisa el enlace enviado. En producción conviene mantener la confirmación activada; solo desactívala en pruebas internas.
- **No aparecen las tareas**: verifica que el SQL se ejecutó completo y que el usuario está activo.
- **No aparecen los recursos**: ejecuta `actualizacion-recursos.sql`.
- **No funcionan los adjuntos**: ejecuta `actualizacion-adjuntos.sql`; revisa que el bucket `task-attachments` exista y que el archivo sea menor de 10 MB.
- **El historial está vacío**: el registro empieza a funcionar después de ejecutar `actualizacion-historial.sql`; las tareas antiguas no tienen historial retroactivo.
- **No veo los cambios después de publicar**: cierra y abre la PWA o borra los datos del sitio. El service worker puede estar sirviendo una copia cacheada.
- **La carpeta `supabase/` aparece en GitHub**: ejecuta `git rm --cached` sobre los archivos que estén versionados, haz commit y push. Los archivos se quedan en tu equipo y `.gitignore` evita que vuelvan a subirse; el historial anterior no se borra.
