# Resumir CVs · backend (fase 2)

Edge Functions de la funcionalidad **Resumir CVs**, exclusiva de Recursos
Humanos. La interfaz visual se implementa en una fase posterior.

## Funciones

| Función | Entrada | Responsabilidad |
|---|---|---|
| `cv-create` | `{ files: [{ name, mimeType, size }] }` | Valida el lote (1–15), crea filas `pending` y devuelve un token de subida por documento |
| `cv-process` | `{ documentId }` | Reclama el documento, valida bytes, extrae texto, llama al proveedor de IA y guarda el resultado |
| `cv-delete` | `{ documentId }` | Elimina el objeto privado y después la fila, con la ruta leída de PostgreSQL |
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

Las **100 pruebas** (84 backend + 16 interfaz) cubren autorización con JWT simulado, validación del lote, firmas
de archivo, ZIP, JSON Schema, proveedor simulado, concurrencia del reclamo,
límite de intentos, errores, borrado, descarga, persistencia del estado de
error y la lógica de la interfaz: acceso, selección, estados, errores y
ausencia de escrituras directas.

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
- No se puede borrar un documento mientras se está procesando, salvo que el
  procesamiento esté obsoleto (más de 15 minutos).
- La comprobación de páginas del PDF ocurre después de abrirlo; un PDF muy
  complejo puede consumir CPU/memoria antes de rechazarse.
- La verificación de formato real ocurre en `cv-process`; `cv-create` solo
  valida extensión, MIME declarado y tamaño.
- El bloqueo de `.doc` es intencionado: el runtime no puede convertirlo.
- Un archivo que el cliente no llegue a subir deja una fila `pending` sin
  objeto; RH puede eliminarla con `cv-delete`.
- La interfaz debe escapar todo el texto generado; el backend no sanea HTML.
