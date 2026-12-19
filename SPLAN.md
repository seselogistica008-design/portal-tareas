# Splan · lectura local de correos y pases de visitante

## Qué hace

La sección **Splan** del portal lee correos `.eml` de Splan, extrae los datos de la visita y genera un PDF con una página por visitante.

El PDF es un **pase de visitante International**, un documento operativo independiente de la identidad visual del portal. Su logo, textos y formato se conservan tal cual.

Todo ocurre en el navegador:

- No sube los `.eml` a Supabase.
- No sube los QR a ningún servidor.
- No necesita Power Automate ni la Edge Function antigua.

## Quién puede usarlo

Usuarios con **Área = Recursos Humanos** y el **administrador general**.

## Flujo recomendado

1. En Outlook, guarda o exporta los correos de Splan como `.eml`.
2. Guárdalos en la carpeta `Splan`.
3. Abre el portal y entra a **Splan** (`#/splan`).
4. Pulsa **Seleccionar .eml** o **Elegir carpeta Splan**.
5. Revisa las tarjetas. Si falta un dato, usa el botón de editar.
6. Corrige o quita los registros con avisos.
7. Selecciona los pases que quieres incluir.
8. Pulsa **Generar PDF**.
9. Pulsa **Marcar procesados** si quieres que el historial local los recuerde.

La opción **Elegir carpeta Splan** ignora automáticamente la subcarpeta de correos procesados.

## Filtros de revisión

Debajo del resumen hay filtros con contador para localizar los correos problemáticos sin recorrer la lista completa:

- **Todos**: muestra la lista completa.
- **Listos**: correos sin avisos (incluye los ya procesados).
- **Con avisos**: cualquier correo que no esté listo; agrupa duplicados, datos con problemas, sin QR y no Splan.
- **Duplicados**: copias sobrantes detectadas contra otro correo de la lista o del historial.
- **Datos con problemas**: correos incompletos o con caracteres dañados que requieren edición.
- **Sin QR**: correos donde no se encontró la imagen del QR.
- **No es Splan**: correos cuyo asunto no corresponde a un `Visitor Registration`.

Al elegir un filtro solo se muestran las tarjetas de ese grupo y el botón activo queda marcado con `aria-pressed`. Si el filtro no tiene resultados aparece **Ver todos** para regresar a la lista completa. Los contadores se actualizan al editar, quitar duplicados o agregar correos; al cargar un lote nuevo se vuelve automáticamente a **Todos**.

## Cambiar anfitrión de todos los QR

El botón **Cambiar anfitrión** abre un formulario para aplicar el mismo nombre de anfitrión a todos los correos cargados, sin cambiar el correo del anfitrión, el visitante, la fecha, la hora ni el código. El campo se prellena con el anfitrión más frecuente. Al guardar se recalculan estados, duplicados y selección de los correos que quedan listos. Cada tarjeta conserva su edición individual.

## Duplicados

Splan a veces manda el mismo registro dos veces. La herramienta lo detecta de dos formas:

- **Mismo código QR**: si dos correos traen el mismo código.
- **Misma visita**: si coinciden visitante, anfitrión o correo del anfitrión, fecha y hora, aunque Splan haya generado otro código.

El historial local también detecta duplicados entre sesiones:

- Guarda el `Message-ID`, un hash del código y un hash de la visita.
- No guarda nombres, correos ni direcciones en `localStorage`.
- Se conservan los últimos 500 registros.

Cuando hay duplicados:

- Se marca la copia sobrante como **Duplicado**.
- Se desmarca automáticamente.
- Se muestra con qué archivo coincide.
- Aparece el botón **Quitar duplicados** para limpiar la lista.

Se conserva como registro bueno el que ya estaba procesado o el más completo.

## Botón Generar PDF

El botón **Generar PDF** se habilita solo cuando:

- Hay al menos un correo seleccionado y listo.
- No hay duplicados en la lista.
- No hay registros incompletos.
- No hay registros sin QR.

Si hay avisos, el portal muestra qué falta y bloquea la generación. Las entradas **No es Splan** (por ejemplo, `Visitor Registration Initiated`) y las **ya procesadas** no bloquean el botón porque no forman parte del PDF.

## Estilo del PDF

Cada página es un **Pase de visitante International**:

- Logo de International.
- Línea azul.
- `Página X de N` arriba a la derecha.
- Título `PASE DE VISITANTE INTERNATIONAL`.
- Nombre del visitante en mayúsculas.
- Saludo y texto de invitación.
- QR centrado.
- Código debajo del QR.
- Bloque de datos: código, anfitrión, correo, fecha, hora, planta y dirección.
- Sin pie de página y sin nombre del `.eml`.

## Privacidad

- Los `.eml`, los QR y los datos se procesan en el equipo de la persona usuaria.
- Los archivos originales siguen en OneDrive o en la carpeta local.
- `localStorage` solo guarda identificadores y hashes para el historial de procesados.
- No se envían correos ni códigos a Supabase.

## Límites

- Máximo 200 `.eml` por lote.
- Máximo 12 MB por `.eml`.
- Las imágenes adjuntas se procesan solo si son PNG o JPEG y pesan menos de 2 MB.
- El historial local es por navegador y por equipo.
- Si se borra el historial o los datos del navegador, se pierde la detección de procesados; la carpeta de correos procesados sigue siendo la referencia.

## Solución de problemas

- **No es Splan**: el asunto no es un `Visitor Registration` final. Los correos `Initiated` se pueden quitar o dejar sin seleccionar.
- **Sin QR**: el correo no trae un PNG de QR reconocible. Revisa el adjunto o quita el registro.
- **Faltan datos**: edita la tarjeta y completa visitante, anfitrión, fecha, hora o código.
- **Carácter dañado**: si el correo trae `�`, el portal intenta reparar nombres comunes; si no puede, marca el registro como incompleto para que lo edites.
- **Duplicado**: usa **Quitar duplicados** o elimina la copia sobrante.
- **Generar PDF deshabilitado**: corrige o quita los registros con avisos.
- **Ya procesado**: el correo ya se generó antes en este equipo. Si necesitas regenerarlo, usa **Olvidar historial**.

## Nota sobre la integración anterior

La integración con Supabase y Power Automate se eliminó del proyecto. Si todavía quedan la tabla `splan_visits`, la Edge Function `splan-intake`, el secreto o el flujo de Power Automate, se pueden limpiar con el script interno de limpieza (no versionado) y desde el panel de Supabase.
