# Resumir CVs · backend (fase 2)

Edge Functions de la funcionalidad **Resumir CVs**, exclusiva de Recursos
Humanos. La interfaz visual se implementa en una fase posterior.

## Funciones

| Función | Entrada | Responsabilidad |
|---|---|---|
| `cv-create` | `{ files: [{ name, mimeType, size }] }` | Valida el lote (1–15), crea filas `pending` y devuelve un token de subida por documento |
| `cv-process` | `{ documentId }` | Reclama el documento, valida bytes, extrae texto, llama al proveedor de IA y guarda el resultado |
| `cv-delete` | `{ documentId }` | Solicita la eliminación: deja una tumba si pudo haber un worker vivo y purga objeto y fila tras el plazo de seguridad |
| `cv-download` | `{ documentId }` | Devuelve una URL firmada de lectura de 60 segundos |

Flujo: `cv-create` → subida directa con `uploadToSignedUrl` → `cv-process` por
documento. Un fallo en un documento no detiene el resto del lote.

## Seguridad

- Todas las funciones validan el JWT contra Supabase Auth y consultan
  `public.is_cv_hr()` **con el JWT del usuario**. Nunca con `service_role`.
- `service_role` se usa solo después de autorizar: insertar filas, reclamar,
  descargar, firmar y borrar.
- La ruta de Storage la genera el servidor (`<document_id>/<uuid>.<ext>`); el
  navegador nunca envía rutas y solo recibe el token y la ruta ya generada.
- `cv_documents` no tiene INSERT/UPDATE/DELETE para `authenticated`.
- El bucket `hr-cvs` es privado; solo hay policy de lectura para RH.
- Los logs solo contienen identificadores, códigos y duración. No se registran
  CV, nombres, rutas de Storage ni URLs firmadas.
- El contenido del CV se marca como no confiable en el prompt. El JSON Schema
  impide campos de puntuación o recomendación.

Las funciones deben desplegarse con `verify_jwt = true`. Además, cada función
vuelve a validar el JWT y el perfil, de modo que el ajuste del gateway es una
capa adicional y no la única.

## Eliminación y concurrencia

- `cv-process` reclama con una actualización condicional por `status` y
  `attempts`; al reclamar limpia `error_code` para que un reintento normal no
  quede bloqueado, pero no puede reclamar una tumba `delete_pending`. Antes de
  llamar al proveedor renueva la autorización con otra actualización
  condicional que exige `error_code IS NULL`.
- `cv-delete` nunca borra primero y pregunta después. Si el documento está en
  `processing` o `pending`, lo convierte en una tumba `error` +
  `delete_pending`. Esa marca invalida al worker y su autorización previa a la
  IA falla; en `pending` también deja tiempo a que una subida en curso termine.
- La purga de una tumba espera `DELETE_GRACE_MS` (10 minutos), un plazo
  superior al máximo de ejecución de una Edge Function (400 s). Hasta entonces
  la respuesta es `202` con `pending: true` y `retryAfter`; una llamada
  posterior completa la eliminación.
- Los estados sin worker ni subida en curso (`completed`, `error`) se marcan y
  purgan en la misma llamada. La marca condicional impide que un reclamo nuevo
  gane la carrera entre la lectura y el borrado del objeto.
- Storage se elimina antes que la fila. Si falla Storage, la fila se conserva;
  si falla la fila, la tumba permite reintentar sin reabrir la carrera.
- `cv-process` guarda resultados y errores solo si siguen coincidiendo
  `status`, `attempts` y `error_code`. Un worker antiguo no puede sobrescribir
  un intento posterior.

## Variables de entorno

| Variable | Uso |
|---|---|
| `CV_AI_ENABLED` | `false` por defecto. Sin `true`, `cv-process` responde 503 y no modifica el documento |
| `CV_AI_PROVIDER` | `openai` (único registrado) |
| `OPENAI_API_KEY` | Secreto de Supabase; nunca en el repositorio |
| `OPENAI_MODEL` | Obligatorio; no hay modelo por defecto. Se valida el formato |
| `PORTAL_URL` | Origen permitido por CORS. Obligatoria antes del despliegue; si falta, CORS falla cerrado |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Inyectadas por Supabase |

`verify_jwt` y los secretos se configuran en Supabase; no se versionan.

## Proveedores de IA

`AiProvider` es el contrato común (`_shared/cv/ai/types.ts`). Hoy solo existe
`OpenAiProvider`, que usa la API Responses con Structured Outputs, `store:false`
y un JSON Schema estricto. Añadir Gemini o Mistral consiste en implementar
`AiProvider` y registrarlo en `_shared/cv/ai/registry.ts`; `cv-process` no
cambia.

`store:false` desactiva el almacenamiento de la respuesta en OpenAI. **No** es
Zero Data Retention ni sustituye al acuerdo de tratamiento de datos.

El modelo indicado en `OPENAI_MODEL` debe existir y soportar Structured
Outputs. El registro valida su formato, pero no lo consulta contra la API; un
identificador incorrecto se traduce en `ai_request_failed` sin guardar nada.

`MockAiProvider` no hace red y solo se inyecta en pruebas; el registro no lo
expone en producción.

## Dependencias

Versiones fijadas en los imports:

- `npm:@supabase/supabase-js@2.120.0`
- `npm:unpdf@3.0.0` (extracción de texto PDF)
- `npm:fflate@0.8.4` (descompresión DOCX)

## Pruebas

Requieren Node.js 24 (ejecuta TypeScript con type stripping) y no hacen red:

```bash
node --test tests/cv/auth.test.ts tests/cv/create.test.ts tests/cv/files.test.ts tests/cv/ai.test.ts tests/cv/process.test.ts tests/cv/delete-download.test.ts tests/cv/limits.test.ts tests/cv/mark-error.test.ts tests/cv/ui-core.test.js
```

Las **119 pruebas** (103 backend + 16 interfaz) cubren autorización con JWT simulado, validación del lote, firmas
de archivo, ZIP, JSON Schema, proveedor simulado, concurrencia del reclamo,
límite de intentos, errores, borrado con tumba y plazo de gracia, carreras
entre workers, descarga, persistencia del estado de error y la lógica de la
interfaz: acceso, selección, estados, errores y ausencia de escrituras directas.

Las pruebas de interfaz son de lógica pura y comprobaciones estáticas; no hay
navegador automatizado ni DOM real.

No se ejecutaron contra Supabase Storage real, OpenAI real ni el runtime Deno:
esas comprobaciones quedan para el despliegue controlado. Tampoco se ejecutó la
extracción real de PDF/DOCX con `unpdf`/`fflate` en local; se probaron las
comprobaciones de bytes, ZIP y XML que las rodean.

## Límites conocidos

- La subida firmada de Supabase tiene una validez fija de 2 horas; no se puede
  acortar desde el cliente. Las URLs de lectura sí son de 60 segundos.
- El límite de solicitudes es en memoria y por instancia. No es distribuido; el
  gasto de IA queda acotado por el máximo de 10 intentos por documento.
- Un documento que quede en `processing` por una caída se puede reclamar
  pasados 15 minutos.
- Borrar un documento en `processing` no cancela una llamada a IA ya iniciada:
  deja una tumba y la purga espera el plazo de seguridad. Un worker que aún no
  había autorizado la llamada ya no puede enviar el CV.
- Una URL de subida firmada sigue vigente 2 horas. Si un navegador completa una
  subida después de la purga de una fila `pending`, el objeto quedaría huérfano.
  La gracia de 10 minutos cubre el caso normal, pero la URL no se puede revocar
  desde el servidor.
- Al borrar un CV `completed`, primero se marca `delete_pending` y después se
  borra Storage. Si Storage falla, el resultado deja de mostrarse hasta que se
  complete el reintento; la fila y el objeto se conservan.
- La comprobación de páginas del PDF ocurre después de abrirlo; un PDF muy
  complejo puede consumir CPU/memoria antes de rechazarse.
- La verificación de formato real ocurre en `cv-process`; `cv-create` solo
  valida extensión, MIME declarado y tamaño.
- El bloqueo de `.doc` es intencionado: el runtime no puede convertirlo.
- Un archivo que el cliente no llegue a subir deja una fila `pending` sin
  objeto; RH puede eliminarla con `cv-delete`.
- La interfaz debe escapar todo el texto generado; el backend no sanea HTML.
