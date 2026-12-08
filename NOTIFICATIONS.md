# Notificaciones a Teams y correo

Esta integración envía un aviso cuando:

- se asigna una tarea a una persona;
- alguien comenta en una tarea.

No necesita servidor SMTP ni un servidor propio. Usa una **Edge Function de Supabase** que llama a un **workflow de Teams** y, opcionalmente, a **Resend** para correo.

## 1. Crear el workflow de Teams

1. En Teams, abre **Workflows**.
2. Busca la plantilla **“Post to a channel when a webhook request is received”** o **“Send webhook alerts to a channel”**.
3. Elige el equipo y el canal donde quieres los avisos.
4. Guarda el workflow y copia la **URL del webhook**.

Esa URL es un secreto: no la pongas en el repositorio ni en `config.js`.

## 2. Crear la Edge Function

En Supabase:

1. Ve a **Edge Functions → Deploy a new function**.
2. Llámala `notify`.
3. Pega el contenido de `supabase/functions/notify/index.ts`.
4. Desactiva **Verify JWT** (o despliega con `--no-verify-jwt`). La función valida un secreto propio.
5. Guarda los secretos en **Edge Functions → Secrets**:

| Secreto | Valor |
|---|---|
| `TEAMS_WEBHOOK_URL` | URL del workflow de Teams |
| `WEBHOOK_SECRET` | Una cadena aleatoria larga; la usarás también en el webhook de la base |
| `PORTAL_URL` | `https://seselogistica008-design.github.io/portal-tareas` |

Opcionalmente, para correo:

| Secreto | Valor |
|---|---|
| `RESEND_API_KEY` | API key de Resend |
| `NOTIFICATION_FROM` | Remitente verificado en Resend, por ejemplo `Portal <avisos@tudominio.com>` |
| `NOTIFICATION_EMAIL` | Destinatario o lista separada por comas |

`SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` los pone Supabase automáticamente. No los pongas en el navegador.

También puedes desplegar con la CLI:

```powershell
npx supabase login
npx supabase link --project-ref njuezoxdsiwweqcaurzy
npx supabase functions deploy notify --no-verify-jwt
```

## 3. Crear los Database Webhooks

En Supabase, ve a **Integrations → Webhooks** (antes estaba en Database → Webhooks). Si es la primera vez, pulsa **Enable webhooks** o **Install integration**.

También puedes abrir directamente:

`https://supabase.com/dashboard/project/njuezoxdsiwweqcaurzy/integrations/webhooks/overview`

Crea:

### Tareas

- Tabla: `public.tasks`
- Eventos: `INSERT` y `UPDATE` (si la interfaz solo permite uno, crea dos webhooks)
- Método: `POST`
- URL: `https://njuezoxdsiwweqcaurzy.supabase.co/functions/v1/notify`
- Cabecera:
  - `x-webhook-secret`: el mismo valor de `WEBHOOK_SECRET`
- Tipo de contenido: `application/json`

### Comentarios

- Tabla: `public.comments`
- Evento: `INSERT`
- Misma URL y misma cabecera.

La función solo envía aviso cuando:

- una tarea nueva ya tiene responsable, o
- cambia el responsable de una tarea, o
- se inserta un comentario.

Los demás eventos se ignoran.

## 4. Probar

1. Asigna una tarea a una persona desde el portal.
2. Revisa el canal de Teams.
3. Agrega un comentario a una tarea y revisa de nuevo.
4. Si no llega nada, revisa **Edge Functions → Logs** y el historial del workflow de Teams.

## 5. Correo sin SMTP

Resend es una API de correo transaccional; no hay que montar servidor. Pasos:

1. Crea una cuenta en [resend.com](https://resend.com).
2. Verifica un dominio con los registros DNS que te indique (SPF/DKIM).
3. Crea una API key.
4. Guarda `RESEND_API_KEY`, `NOTIFICATION_FROM` y `NOTIFICATION_EMAIL` en Supabase.
5. La función enviará el mismo aviso por correo, además de Teams.

Para pruebas puedes usar un remitente de pruebas de Resend, pero para producción conviene un dominio propio verificado. Brevo o SendGrid también se pueden usar cambiando la llamada HTTP de `sendEmail`; el resto queda igual.

## Seguridad

- No pongas `TEAMS_WEBHOOK_URL`, `WEBHOOK_SECRET`, `RESEND_API_KEY` ni la `service_role` en el frontend, en GitHub o en `config.js`.
- Si una URL o clave se filtra, rótala y actualiza los secretos.
- El Database Webhook debe enviar `x-webhook-secret`; sin esa cabecera la función responde `401`.
- La función usa la service role solo del lado de Supabase para leer nombres de perfiles y tareas; nunca se envía al navegador.
