# Pruebas manuales: varios responsables

Plan para un entorno Supabase aislado después de aplicar
`2026-12-10-tareas-multi-responsable.sql`. No se ejecuta automáticamente.

## Crear y editar

- [ ] Una tarea General permite seleccionar varios usuarios activos.
- [ ] Una tarea de Sistemas solo muestra usuarios de Sistemas.
- [ ] Una tarea de Recursos Humanos solo muestra usuarios de RH.
- [ ] «Todo el equipo» guarda una tarea sin filas en `task_assignees` y con `assignee_id` nulo.
- [ ] Un miembro solo puede seleccionarse a sí mismo.
- [ ] Un miembro conserva a los demás responsables y no puede quitarlos.
- [ ] Un miembro de RH no puede dejar la tarea sin responsable.
- [ ] Editar una tarea conserva el área y el conjunto de responsables.
- [ ] Al cambiar de área, la lista de responsables se recalcula.
- [ ] El detalle muestra todos los responsables y permite cambiarlos.
- [ ] La tarjeta y la lista muestran un resumen de varios responsables.

## Visibilidad y permisos

- [ ] El responsable principal ve la tarea.
- [ ] Un responsable secundario ve la tarea, sus comentarios y su historial.
- [ ] Un usuario ajeno al área no ve la tarea.
- [ ] Un miembro de RH ve solo las tareas en las que es responsable.
- [ ] Un admin de área ve todas las tareas de su área.
- [ ] El admin general ve todas las tareas.
- [ ] Un miembro no puede asignar la tarea a otra persona.
- [ ] Un admin de área no puede asignar usuarios de otra área.
- [ ] El admin general puede asignar cualquier usuario activo en General.
- [ ] El admin general no puede asignar usuarios de otra área en Sistemas o RH.

## Filtros, resumen e historial

- [ ] El filtro por persona encuentra tareas donde esa persona es responsable principal o secundaria.
- [ ] El filtro «Todo el equipo» encuentra solo tareas sin responsables.
- [ ] «Mis tareas» incluye las tareas donde soy responsable secundario.
- [ ] Los contadores por persona incluyen todas sus tareas.
- [ ] El historial muestra el conjunto anterior y el nuevo, no solo el principal.
- [ ] Eliminar una tarea borra sus filas de `task_assignees`.
- [ ] Eliminar un usuario lo quita de las tareas y actualiza el principal.

## Notificaciones

- [ ] Al crear una tarea con varios responsables, Teams menciona a todos los que tengan correo configurado.
- [ ] Al agregar un responsable nuevo, Teams avisa.
- [ ] Un comentario menciona a los responsables que no son el autor.
- [ ] Si no hay responsables, no se envía aviso de asignación.

## Límites

- Las pruebas RLS requieren PostgreSQL local o un proyecto Supabase aislado.
- No ejecutar este plan contra producción.
