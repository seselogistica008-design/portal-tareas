# Optimización de Portal360 · fase 1

## Entrega inicial
- El sondeo de actualización conserva su frecuencia, pero no inicia otro refresco mientras uno está en curso; no cambia los controles de sesión, visibilidad ni acceso.
- Las RPC de perfiles y la hidratación de URLs de buckets independientes dejan de esperar una tras otra. Se conserva el tratamiento de errores y la validez de las URLs existentes.
- `can_view_task` consulta la tarea y el perfil activo en una sola evaluación, en vez de invocar repetidamente helpers de autorización. `get_visible_task_profiles` reutiliza el predicado de visibilidad de la fila. Mismas firmas, permisos, salida y reglas de departamentos/asignación/autoría.
- Pruebas sintéticas de equivalencia lógica para usuarios activos, inactivos, administradores, miembros, múltiple asignación, autoría, sin sesión y tarea inexistente, ejecutadas en PostgreSQL aislado por CI. Caché v183. Reversión: restaurar las dos definiciones previas y revertir los cambios de frontend, conservando el esquema y los registros.

## Próximas entregas
1. Separar el refresco general por módulos; inventariar qué información consume cada vista (incluidos contadores globales), conservar verificación de sesión y evitar caches que sobrevivan a un cambio de usuario/permisos. Medir número de solicitudes y tiempo de carga antes/después.
2. Revisar consultas de tareas y almacenamiento; paginar datos voluminosos sin truncar silenciosamente, mantener filtros y RLS, evitar solicitudes N+1; no cambiar semántica de búsquedas.
3. Revisar índices mediante planes y estadísticas con carga representativa. No eliminar índices solo por un reporte de poco uso ni crear todos los índices sugeridos sin justificar su impacto. Revisar funciones privilegiadas por separado, sin cambios automáticos de permisos.
4. Modularizar archivos grandes en entregas pequeñas, preservando PWA, rutas, dependencias y cobertura. Evitar reescrituras del framework, estilos o módulos ya aprobados.

No se incluyen datos corporativos ni credenciales. La validación visual y medición real desde el navegador quedan pendientes de aprobación/ejecución del propietario.

## Fase 2 · carga y refresco por módulos

La entrega 1 de la lista anterior queda cubierta por esta fase.

- `assets/cloud.js` carga los datos bajo demanda por módulos declarados por vista. `core` (perfiles visibles y avatares) es la base común; `tasks` (tareas, comentarios y `get_visible_task_profiles`) se usa en Resumen, Tablero, Tareas, detalle de tarea, Equipo y Administración general; `resources` en Resumen y Recursos; `library` en Biblioteca; `privateSpace` en Mi espacio; `taskDetail` (historial y adjuntos) solo en el detalle de tarea.
- El sondeo de 30 s, el foco y la navegación verifican la sesión y refrescan únicamente los módulos de la vista activa. La primera visita a una vista carga sus módulos con un skeleton accesible; un fallo muestra un estado de error con reintento.
- Las vistas con datos en caché se revalidan al entrar sin bloquear el primer pintado. Se conservan las URLs firmadas de avatares de perfiles de tareas y de Mi espacio durante la sesión; solo se renuevan al cambiar el avatar o al estar por expirar.
- Caché ligada a la sesión: cerrar sesión limpia todos los módulos (antes quedaban Biblioteca y Mi espacio en memoria); un cambio de usuario, rol, área, superadmin o estado reinicia la caché y recarga solo lo necesario; `clearData()` también limpia filtros de CV.
- `exportData()` es asíncrono y carga los módulos que incluye antes de generar el respaldo. `deleteTask()` consulta los adjuntos de la tarea si el detalle no estaba cargado, para no dejar archivos huérfanos en Storage. `updateTask()` carga tareas si la edición llega sin ese módulo.
- Sin cambios en SQL, RLS, rutas, lógica de negocio ni estilos aprobados. `CACHE_VERSION` v184.

### Solicitudes fijas por refresco (antes / después)

| Vista activa | Antes | Después | Reducción |
| --- | ---: | ---: | ---: |
| Resumen | 18 | 7 | −61 % |
| Tablero, Tareas, Equipo, Administración general | 18 | 5 | −72 % |
| Detalle de tarea | 18 | 7 | −61 % |
| Recursos | 18 | 4 | −78 % |
| Biblioteca | 18 | 6 | −67 % |
| Mi espacio | 18 | 7 | −61 % |
| Perfil, QR, Splan, Inventarios, Resumir CV, Administración de área | 18 | 2 | −89 % |

Antes: 15 consultas de tablas + 2 RPC + 1 lectura de perfil en cualquier vista, más hasta 3 firmas de Storage. Después: 1 lectura de perfil + los módulos de la vista. El volumen descargado baja en mayor proporción porque antes se traían todas las filas de tareas, historial, biblioteca y Mi espacio en cualquier vista. Tiempo real en navegador: pendiente de validación del propietario; no se ejecutaron pruebas de navegador.

Reversión: restaurar `loadData()` y el refresco completo, retirar las llamadas de módulos en `app.js` y revertir `CACHE_VERSION`. Sin cambios de datos ni de seguridad.
