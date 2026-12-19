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
