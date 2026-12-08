# Splan: recepción automática de visitas

Esta integración recibe los correos de Splan, extrae el QR y los datos de la visita, y los guarda en Supabase para verlos en el portal.

No requiere API de Splan ni un servidor propio. Usa el correo de trabajo y Power Automate en la nube.

## 1. Preparar Supabase

1. Ejecuta en **SQL Editor**:
   `supabase/actualizacion-splan.sql`
2. Despliega la Edge Function `splan-intake`:
   - Pega el contenido de `supabase/functions/splan-intake/index.ts`.
   - Desactiva **Verify JWT**.
3. En **Edge Functions → Secrets**, agrega:
   - `SPLAN_INTAKE_SECRET`: una cadena aleatoria larga.

La función usa `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`, que Supabase inyecta automáticamente.

## 2. Preparar el correo

1. En Splan, usa tu correo de trabajo como correo del visitante.
2. En Outlook crea una carpeta llamada **Splan**.
3. Crea una regla:
   - De: `donot-reply@splan.com`
   - Mover a: **Splan**

El correo final **Visitor Registration** es el que trae el QR. El correo **Visitor Registration Initiated** solo trae el enlace del formulario y se guarda como pre-registro.

## 3. Crear el flujo en Power Automate

1. Entra a **Power Automate → Crear → Flujo automatizado**.
2. Trigger: **When a new email arrives (V3)** del conector **Office 365 Outlook**.
3. Configura:
   - Carpeta: **Splan**
   - From: `donot-reply@splan.com`
   - Include Attachments: **No** (los descargamos dentro del bucle).
4. Inicializa una variable de tipo Array llamada `attachments`.
5. Agrega **Apply to each** sobre **Attachments** del trigger.
6. Dentro del bucle, agrega **Get Attachment (V2)**:
   - Message Id: `@triggerOutputs()?['body/messageId']`
   - Attachment Id: `@items('Apply_to_each')?['id']`
   - Si usas un buzón compartido, llena **Original Mailbox Address** con ese correo.
   - Renombra la acción a `GetAttachment` para usar su contenido en el siguiente paso.
7. Dentro del mismo bucle, agrega **Append to array variable**:
   ```json
   {
     "name": "@items('Apply_to_each')?['name']",
     "contentType": "@items('Apply_to_each')?['contentType']",
     "contentBytes": "@body('GetAttachment')?['contentBytes']",
     "cid": "@items('Apply_to_each')?['cid']",
     "contentId": "@items('Apply_to_each')?['contentId']",
     "isInline": "@items('Apply_to_each')?['isInline']"
   }
   ```
   La función usa `contentId`/`cid` para identificar el QR incrustado. Si tu trigger no muestra `contentId`, déjalo vacío: también busca por nombre y por tamaño cuadrado de la imagen.
8. Agrega **HTTP**:
   - Método: `POST`
   - URL: `https://njuezoxdsiwweqcaurzy.supabase.co/functions/v1/splan-intake`
   - Cabecera: `x-splan-secret` con el valor de `SPLAN_INTAKE_SECRET`
   - Cabecera: `Content-Type: application/json`
   - Cuerpo:
   ```json
   {
     "subject": "@triggerOutputs()?['body/subject']",
     "from": "@triggerOutputs()?['body/from']",
     "to": "@triggerOutputs()?['body/to']",
     "receivedAt": "@triggerOutputs()?['body/receivedTime']",
     "messageId": "@triggerOutputs()?['body/messageId']",
     "html": "@triggerOutputs()?['body/body']",
     "attachments": "@variables('attachments')"
   }
   ```
9. Guarda y prueba con un correo **nuevo** de Splan. Si mueves un correo viejo a la carpeta, el trigger podría no dispararse.

## 4. Ver en el portal

Los usuarios con **Área = Recursos Humanos** o rol **Administrador** verán la sección **Splan**:

- Nombre del visitante.
- Anfitrión y ubicación.
- Fecha y hora.
- Código QR.
- Estado: pre-registro o registrado.
- Descarga del QR y PDF de todos los registros.

## Si algo falla

- **401**: el valor de `x-splan-secret` no coincide con `SPLAN_INTAKE_SECRET`.
- **403**: el remitente no es de `@splan.com`; revisa el campo `from` del flujo.
- **422**: no se encontró el saludo con el nombre del visitante; revisa la plantilla del correo.
- **500**: revisa los logs de la Edge Function y confirma que la tabla y las columnas existen.
- **`"qr": false`**: el correo llegó, pero no se encontró el PNG. Revisa que `Get attachments` esté devolviendo `contentBytes` y que el QR sea PNG.
- **Pre-registro y registro separados**: borra las visitas de prueba y vuelve a probar; el emparejamiento usa nombre, anfitrión/ubicación y fecha.

## Notas

- El QR se guarda como `data:` URL dentro de la tabla; no va a un bucket público.
- RLS limita la tabla a RH y administradores.
- La función guarda las fechas con offset `-06:00` (hora de Ciudad de México). Si la empresa usa otra zona, ajusta `toMeetingIso` en la Edge Function.
- Usa un `SPLAN_INTAKE_SECRET` largo y aleatorio. No lo escribas en el repositorio ni en la documentación.
- Si Splan cambia la plantilla del correo, habrá que ajustar los patrones de la Edge Function.
- Si más adelante se crea un buzón compartido, solo cambia la carpeta/cuenta del trigger de Power Automate; el resto sigue igual.
