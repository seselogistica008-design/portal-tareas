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
   - Include Attachments: **Sí**
4. Agrega la acción **Get attachments** usando el mensaje del trigger.
5. Inicializa una variable de tipo Array llamada `attachments`.
6. Agrega **Apply to each** sobre los adjuntos y dentro **Append to array variable**:
   ```json
   {
     "name": "@items('Apply_to_each')?['name']",
     "contentType": "@items('Apply_to_each')?['contentType']",
     "contentBytes": "@items('Apply_to_each')?['contentBytes']",
     "cid": "@items('Apply_to_each')?['cid']"
   }
   ```
7. Agrega **HTTP**:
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
8. Guarda y prueba moviendo un correo de Splan a la carpeta.

## 4. Ver en el portal

Los usuarios con **Área = Recursos Humanos** o rol **Administrador** verán la sección **Splan**:

- Nombre del visitante.
- Anfitrión y ubicación.
- Fecha y hora.
- Código QR.
- Estado: pre-registro o registrado.
- Descarga del QR y PDF de todos los registros.

## Notas

- El QR se guarda como `data:` URL dentro de la tabla; no va a un bucket público.
- RLS limita la tabla a RH y administradores.
- Si Splan cambia la plantilla del correo, habrá que ajustar los patrones de la Edge Function.
- Si más adelante se crea un buzón compartido, solo cambia la carpeta/cuenta del trigger de Power Automate; el resto sigue igual.
