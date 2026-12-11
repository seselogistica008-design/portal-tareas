# Pruebas de Biblioteca y Mi espacio

Este documento es un plan de pruebas manuales. No se ejecuta automáticamente y
no modifica `tests/sql/**`.

## General

Con un entorno aislado y perfiles de prueba:

- [ ] Un usuario activo de IT puede consultar y descargar documentos de General.
- [ ] Un usuario activo de RH puede consultar y descargar documentos de General.
- [ ] Un usuario activo de General puede consultar General.
- [ ] Un usuario inactivo no puede consultar General.
- [ ] Un administrador general puede crear, editar, versionar y eliminar documentos de General.
- [ ] Un administrador de área no puede crear, editar, versionar ni eliminar documentos de General.
- [ ] Un usuario normal no puede modificar documentos de General.
- [ ] Un usuario de IT no puede consultar documentos de RH.
- [ ] Un usuario de RH no puede consultar documentos de IT.
- [ ] Un usuario de General no puede consultar documentos de IT ni de RH.
- [ ] Un administrador de área conserva la gestión de su propio departamento.
- [ ] La interfaz muestra un selector de ámbito con Todos, General y el área propia; el administrador general ve Todos, General, Sistemas y Recursos Humanos.
- [ ] El filtro **Todos** muestra General y el área propia para un usuario de área, nunca las demás áreas privadas.
- [ ] El filtro **Todos** muestra los tres ámbitos para el administrador general.
- [ ] En **Todos** no aparecen acciones de creación/edición/borrado; se debe elegir un ámbito concreto para administrar.
- [ ] Los documentos muestran una etiqueta de ámbito (`General`, `Sistemas` o `Recursos Humanos`).
- [ ] Al entrar a Biblioteca, el filtro de ámbito inicia en **Todos** y el de categorías en **Todas**.
- [ ] Al salir y volver a Biblioteca, ambos filtros vuelven a iniciar en **Todos** / **Todas**.

## ZIP

- [ ] Se acepta un ZIP válido de hasta 25 MB.
- [ ] Se rechaza un archivo con extensión `.zip` y MIME distinto de `application/zip`.
- [ ] Se rechaza un MIME `application/zip` con extensión distinta.
- [ ] Se rechaza un ZIP de más de 25 MB.
- [ ] Un ZIP se puede consultar, descargar y versionar.
- [ ] Un ZIP no se extrae ni se ejecuta.
- [ ] Las versiones anteriores de un ZIP se conservan.

## PDF

- [ ] Un PDF autorizado se abre en el visor integrado sin descargarlo primero.
- [ ] El visor PDF queda centrado y con el pie del modal visible, sin desplazarse fuera de la pantalla.
- [ ] El botón Imprimir abre la impresión del visor o, si el navegador lo bloquea, abre el PDF en una pestaña.
- [ ] El botón Descargar obtiene el archivo original.
- [ ] Un PDF de un área no autorizada no aparece ni se puede previsualizar.
- [ ] Un DOC/DOCX/XLS/XLSX/PPT/PPTX sigue disponible para descarga, sin conversión.

## Mi espacio

- [ ] Todas las secciones de respuestas aparecen contraídas al cargar.
- [ ] El contador de respuestas sigue visible.
- [ ] Expandir y contraer funciona.
- [ ] El botón Responder abre la sección correspondiente y enfoca el campo.
- [ ] Crear, editar y eliminar respuestas sigue funcionando.
- [ ] La sincronización entre las dos cuentas autorizadas conserva el estado abierto/cerrado.

## Limitaciones

- Las pruebas SQL/RLS requieren PostgreSQL local o un proyecto Supabase aislado.
- Las pruebas de PDF y de la interfaz requieren navegador.
- No ejecutar este plan contra producción.
