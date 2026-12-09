# Portal de Tareas

Aplicación web para organizar el trabajo de un equipo pequeño: tareas con responsable, prioridad y estado, tablero visual, comentarios, adjuntos y recursos compartidos. Incluye tema claro/oscuro y se puede instalar como aplicación (PWA).

## Tecnología

- Interfaz estática en HTML, CSS y JavaScript, sin proceso de compilación.
- Supabase para autenticación, base de datos y almacenamiento de adjuntos.
- Despliegue en cualquier hosting estático, como GitHub Pages.

## Funcionalidad

- Tablero con columnas por estado y arrastrar y soltar.
- Tareas con responsable, prioridad, comentarios, historial y adjuntos.
- Búsqueda, filtros y vistas de resumen.
- Directorio de recursos compartidos.
- Herramienta local de QR a PDF y lector de correos Splan `.eml` para generar pases de visitante, sin subir archivos. Ver `SPLAN.md`.
- Modo claro y oscuro, diseño responsive y uso sin conexión de la interfaz.

## Estructura

- `index.html`, `manifest.webmanifest`, `sw.js` y `offline.html`: entrada y PWA.
- `assets/`: interfaz, estilos, iconos, fuentes, herramientas locales y librerías de terceros.
- `assets/config.js`: URL y clave pública del proyecto de Supabase.
- `supabase/schema.sql`: esquema de referencia de la base de datos (tablas, RLS y Storage).
- `supabase/functions/`: funciones de servidor desplegadas en Supabase.

El esquema de referencia se publica para mantenimiento. Las migraciones, hotfixes y la operación de la base de datos se mantienen fuera de este repositorio.

## Uso local

No hay instalación ni compilación. Sirve la carpeta con un servidor estático y abre `index.html` en el navegador. La conexión a Supabase se configura en `assets/config.js`; solo debe contener la URL y la clave pública del proyecto. Nunca incluyas claves privadas.

## Seguridad

- El repositorio no contiene datos de tareas, correos ni adjuntos.
- La autorización se aplica en la base de datos, no solo en la interfaz.
- Para reportar una vulnerabilidad, usa **Security → Report a vulnerability** en GitHub. No abras un issue público con detalles.

## Identidad y terceros

- Los recursos de marca se incluyen únicamente para este proyecto.
- Las librerías de terceros y sus licencias están en `assets/vendor/NOTICES.md`.

---

## Un detalle para el dueño

Con cariño a Luis, el dueño de esta repo. ❤️

Que este proyecto siga creciendo, que cada bug se deje encontrar (y corregir a la primera, si se puede JAJAJA), y que nunca falten las ganas de aprender, construir y mejorar.

**Hecho con buena vibra y un poquito de código.** <3
