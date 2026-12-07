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
3. Si es una instalación nueva, abre `supabase/schema.sql`, copia todo su contenido y pégalo.
4. Si **ya tenías la base de datos creada**, ejecuta las migraciones pendientes de `supabase/` (`actualizacion-visibilidad.sql` y `actualizacion-recursos.sql`) en lugar del esquema completo.
5. Pulsa **Run**.
6. Ve a **Authentication → Providers → Email** y desactiva **Confirm email** mientras el equipo empieza a usar el portal. (Más adelante se puede activar con un SMTP propio).
7. Comprueba que **Allow new users to sign up** esté activado.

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

- **Resumen**: tareas abiertas, en revisión y completadas; tareas de todo el equipo; actividad reciente. Los administradores pueden alternar entre **Mis tareas** y **Todo el equipo**.
- **Tablero**: columnas Pendiente, En progreso, En revisión y Completada. Las tarjetas se arrastran entre columnas.
- **Tareas**: búsqueda y filtros por estado, responsable y prioridad.
- **Recursos**: directorio compartido de enlaces útiles, con categorías y buscador.
- **Detalle**: comentarios, responsable, estado y prioridad; los cambios se guardan al instante.
- **Equipo** (solo administradores): carga de trabajo por persona.
- **Administración** (solo administradores): activar cuentas, cambiar roles, desactivar accesos y descargar un respaldo JSON.
- **Perfil**: nombre, color de avatar, contraseña y **modo oscuro** desde la barra lateral.

La aplicación refresca los datos automáticamente cada 30 segundos y al volver a la pestaña.

## Visibilidad por rol

- **Administrador**: ve todas las tareas del equipo y puede alternar el resumen entre sus tareas y las de todo el equipo. Tiene acceso a **Equipo** y **Administración**.
- **Miembro**: ve únicamente las tareas asignadas a su usuario y las que están en **Todo el equipo**. No ve las tareas de otras personas ni puede asignarlas a terceros.
- Estas reglas se aplican también en la base de datos con **Row Level Security**: no basta con ocultarlas en la interfaz.

La tarjeta **Completadas** del resumen es personal: cuenta solo las tareas completadas por ti (o por todo el equipo si eres administrador y seleccionas ese alcance).

## Publicar en GitHub Pages

1. Crea un repositorio **público** en GitHub, por ejemplo `portal-tareas`.
2. Sube estos archivos manteniendo la estructura:
   - `index.html`
   - `README.md`
   - la carpeta `assets/`
   - la carpeta `supabase/`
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
├─ README.md
├─ assets/
│  ├─ config.js               URL y publishable key de Supabase
│  ├─ supabase.js             Cliente oficial de Supabase (UMD, local)
│  ├─ cloud.js                Sesión, datos y operaciones contra Supabase
│  ├─ app.js                  Vistas, navegación y formularios
│  ├─ icons.js                Iconos y logotipo Sesé
│  ├─ styles.css              Estilos e identidad corporativa
│  ├─ favicon.svg
│  ├─ fonts/                  Tipografía Aspekta
│  └─ brand/                  Fondo corporativo de Teams
└─ supabase/
   ├─ schema.sql                    Esquema completo para instalaciones nuevas
   ├─ actualizacion-visibilidad.sql Cambios de permisos para bases existentes
   └─ actualizacion-recursos.sql    Tabla de recursos para bases existentes
```

## Seguridad y datos

- La `publishable key` puede estar en el frontend; no da acceso a nada sin las políticas RLS correctas.
- **Nunca** pongas la `service_role` key (o una clave secreta) en `config.js`, en GitHub ni en el navegador.
- Los usuarios inactivos no pueden leer ni escribir tareas.
- Solo los administradores pueden activar cuentas o cambiar roles.
- Un usuario no puede ascenderse a administrador por su cuenta.
- Los correos de los miembros son visibles para el equipo activo.
- El plan gratuito de Supabase puede **pausar el proyecto tras varios días sin actividad**. Si el portal se usa con frecuencia no pasa nada; si queda inactivo, se reactiva desde el panel de Supabase.

## Respaldos

- **Administración → Descargar respaldo** genera un JSON con usuarios, tareas y comentarios.
- Los respaldos automáticos de la base de datos se gestionan en **Supabase → Database → Backups**.
- No hay importación desde el portal en esta versión: la base de datos se administra desde Supabase.

## Identidad corporativa

- Azul Sesé `#0066F9`, negro `#171717` y blanco.
- Logotipo oficial de Sesé y tipografía **Aspekta**.
- Fondo corporativo de Teams en la pantalla de acceso.

## Problemas frecuentes

- **“No se pudo conectar”**: revisa tu conexión y que el proyecto de Supabase no esté pausado.
- **“Tu cuenta está pendiente”**: un administrador debe activarla desde **Administración**.
- **“Confirma tu correo”**: desactiva la confirmación por correo en Supabase o revisa el enlace enviado.
- **No aparecen las tareas**: verifica que el SQL se ejecutó completo y que el usuario está activo.
