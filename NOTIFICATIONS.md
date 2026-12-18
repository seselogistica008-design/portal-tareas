# Notificaciones a Teams

Esta es la ruta **simple**: el portal llama directamente a una Edge Function cuando asignan una tarea o alguien comenta. **No usa Database Webhooks** ni la sección de Integrations.

```
Portal  →  Edge Function notify-teams  →  Workflow de Teams
```

## 1. Crear el workflow de Teams

1. En Teams abre **Workflows**.
2. Busca la plantilla **“Post to a channel when a webhook request is received”** o **“Send webhook alerts to a channel”**.
3. Elige el equipo y el canal.
4. Guarda el workflow y copia la URL del webhook.

Esa URL es un secreto: no la pongas en el repositorio ni en `config.js`.

## 2. Desplegar la Edge Function

En Supabase:

1. Ve a **Edge Functions → Deploy a new function**.
2. Llámala `notify-teams`.
3. Pega el contenido de `supabase/functions/notify-teams/index.ts`.
4. Desactiva **Verify JWT**. La función valida la sesión del usuario directamente contra Supabase Auth y necesita responder al preflight CORS del navegador.
5. En **Edge Functions → Secrets**, guarda:

| Secreto | Valor |
|---|---|
| `TEAMS_WEBHOOK_URL` | URL del workflow de Teams |
| `PORTAL_URL` | URL base del portal, por ejemplo `https://<usuario>.github.io/<repositorio>`. Es obligatoria: se usa para CORS y para los enlaces de las tarjetas |
| `SUPABASE_SERVICE_ROLE_KEY` | Clave service_role, solo como secreto de la Edge Function; nunca en el frontend ni en `config.js` |

`SUPABASE_URL` y `SUPABASE_ANON_KEY` los inyecta Supabase automáticamente. La función usa la service_role únicamente para leer los correos mínimos de los responsables mediante `get_task_notification_profiles`; el navegador no recibe esa clave ni puede ejecutar esa RPC.

Con la CLI sería:

```powershell
npx supabase login
npx supabase link --project-ref njuezoxdsiwweqcaurzy
npx supabase functions deploy notify-teams --no-verify-jwt
```

## 3. Publicar el portal

El código del portal ya llama a la función cuando:

- se crea una tarea con uno o varios responsables,
- cambia la lista de responsables de una tarea,
- se agrega un comentario.

La tarjeta menciona con `@` a cada responsable usando el **correo para Teams** configurado en su perfil; si está vacío, usa el correo de la cuenta. Debe coincidir con el correo con el que la persona aparece en Teams y pertenecer al canal.

Solo hace falta desplegar de nuevo `notify-teams` y publicar los cambios del frontend (`index.html`, `assets/app.js`, `assets/cloud.js`, `assets/emoji-data.js`, `assets/icons.js`, `assets/styles.css` y `sw.js`). No hay que crear webhooks.

> **Orden obligatorio:** primero la migración SQL (`assignee_ids`, triggers y RLS), después la Edge Function y al final el frontend/PWA. Si el frontend se publica antes, las tareas fallarán por la columna inexistente.

## 4. Probar

1. Asigna una tarea a una o varias personas.
2. Revisa el canal de Teams.
3. Agrega un comentario a una tarea.

Si no llega nada:

- Revisa **Edge Functions → Logs**.
- Revisa el historial de ejecuciones del workflow de Teams.
- Confirma que `TEAMS_WEBHOOK_URL` está guardada como secreto.
- Confirma que la función se desplegó con **Verify JWT** desactivado.

## Seguridad

- La URL del webhook vive solo en los secretos de Supabase; no se envía al navegador.
- La función exige una sesión válida de Supabase y comprueba que el usuario pueda ver la tarea.
- Para comentarios, solo el autor del comentario puede generar el aviso.
- Para asignaciones, puede avisar un administrador, cualquiera de los responsables o quien creó la tarea.
- Si Teams falla, la operación en el portal no se bloquea.

## Correo (opcional)

Si más adelante quieres correo, se puede usar Resend o Brevo por API, sin montar un servidor SMTP. Habría que añadir esa integración a `notify-teams`; por ahora la ruta activa es Teams.

## Centro interno (borrador de integración)
Independiente de Teams: los eventos nuevos de asignación y mensajes de Mi espacio se muestran en el portal según RLS y permisos de área. Cada usuario conserva sus propias lecturas. No hay push ni backfill. Ver `docs/portal-notifications-design.md` y `docs/integration-release-plan.md`.


## Inventarios (borrador 6D)

El seguimiento de mantenimiento se consulta únicamente en la bandeja del resumen de Inventarios. La consulta aplica RLS de ambos módulos, clasifica trabajos abiertos y no persiste ni envía notificaciones. No se incorpora a Teams, email, push ni al centro global; cualquier entrega externa requerirá aprobación específica de audiencia, canal y contenido mínimo. No exponer identificadores de inventario, custodia, documentos ni permisos a usuarios que no tengan acceso. Ver docs/inventory-architecture.md, fase 6D.
