// Supabase Edge Function: notificaciones del Portal de Tareas.
//
// Se ejecuta cuando un Database Webhook de Supabase llama a esta función.
// Envía un Adaptive Card a Teams y, si está configurado, un correo con Resend.
//
// Variables de entorno (Supabase → Edge Functions → Secrets):
//   TEAMS_WEBHOOK_URL      URL del workflow de Teams (obligatoria para Teams)
//   WEBHOOK_SECRET         Secreto compartido con el Database Webhook
//   PORTAL_URL             URL base del portal
//   RESEND_API_KEY         API key de Resend (opcional, para correo)
//   NOTIFICATION_FROM      Remitente verificado en Resend (opcional)
//   NOTIFICATION_EMAIL     Destinatario(s) separados por coma (opcional)
//
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los proporciona Supabase.

type WebhookPayload = {
  type?: string;
  table?: string;
  schema?: string;
  record?: Record<string, unknown> | null;
  old_record?: Record<string, unknown> | null;
};

type Task = {
  id: string;
  title: string;
  status: string;
  priority: string;
  assignee_id: string | null;
  created_by: string | null;
};

type Profile = {
  id: string;
  name: string;
  email: string;
};

type Fact = { title: string; value: string };

type Notification = {
  title: string;
  text: string;
  facts: Fact[];
  taskId: string;
};

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') || '').replace(/\/+$/, '');
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const TEAMS_WEBHOOK_URL = Deno.env.get('TEAMS_WEBHOOK_URL') || '';
const WEBHOOK_SECRET = Deno.env.get('WEBHOOK_SECRET') || '';
const PORTAL_URL = (Deno.env.get('PORTAL_URL') || 'https://seselogistica008-design.github.io/portal-tareas').replace(/\/+$/, '');
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') || '';
const NOTIFICATION_FROM = Deno.env.get('NOTIFICATION_FROM') || '';
const NOTIFICATION_EMAIL = Deno.env.get('NOTIFICATION_EMAIL') || '';

const STATUS_LABELS: Record<string, string> = {
  todo: 'Pendiente',
  doing: 'En progreso',
  review: 'En revisión',
  done: 'Completada'
};

const PRIORITY_LABELS: Record<string, string> = {
  low: 'Baja',
  medium: 'Media',
  high: 'Alta',
  urgent: 'Urgente'
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}

function escapeHtml(value: unknown): string {
  const replacements: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  };
  return String(value ?? '').replace(/[&<>"']/g, (ch) => replacements[ch] || ch);
}

function truncate(value: unknown, max: number): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

function taskUrl(taskId: string): string {
  return `${PORTAL_URL}/#/tarea/${encodeURIComponent(taskId)}`;
}

async function selectRows<T>(table: string, query: string): Promise<T[]> {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`
    }
  });
  if (!response.ok) {
    throw new Error(`Supabase ${table} respondió ${response.status}`);
  }
  return await response.json() as T[];
}

async function getTask(taskId: string): Promise<Task | null> {
  if (!taskId) return null;
  const rows = await selectRows<Task>(
    'tasks',
    `select=id,title,status,priority,assignee_id,created_by&id=eq.${encodeURIComponent(taskId)}&limit=1`
  );
  return rows[0] || null;
}

async function getProfile(profileId: string | null | undefined): Promise<Profile | null> {
  if (!profileId) return null;
  const rows = await selectRows<Profile>(
    'profiles',
    `select=id,name,email&id=eq.${encodeURIComponent(profileId)}&limit=1`
  );
  return rows[0] || null;
}

function factsForTask(task: Task, assignee: Profile | null): Fact[] {
  const facts: Fact[] = [
    { title: 'Estado', value: STATUS_LABELS[task.status] || task.status },
    { title: 'Prioridad', value: PRIORITY_LABELS[task.priority] || task.priority }
  ];
  if (assignee) facts.push({ title: 'Asignada a', value: assignee.name });
  return facts;
}

async function buildNotification(payload: WebhookPayload): Promise<Notification | null> {
  if (payload.schema && payload.schema !== 'public') return null;

  if (payload.table === 'comments' && payload.type === 'INSERT') {
    const comment = payload.record || {};
    const taskId = String(comment.task_id || '');
    if (!taskId) return null;
    const task = await getTask(taskId);
    if (!task) return null;
    const author = await getProfile(String(comment.user_id || ''));
    const assignee = await getProfile(task.assignee_id);
    return {
      title: 'Nuevo comentario',
      text: `${author?.name || 'Alguien'} comentó en «${task.title}»: ${truncate(comment.body, 220)}`,
      facts: [
        { title: 'Tarea', value: task.title },
        { title: 'Responsable', value: assignee?.name || 'Todo el equipo' },
        { title: 'Estado', value: STATUS_LABELS[task.status] || task.status }
      ],
      taskId: task.id
    };
  }

  if (payload.table === 'tasks' && (payload.type === 'INSERT' || payload.type === 'UPDATE')) {
    const task = payload.record as unknown as Task | null;
    if (!task || !task.id || !task.assignee_id) return null;
    const oldAssignee = payload.old_record?.assignee_id ?? null;
    if (payload.type === 'UPDATE' && oldAssignee === task.assignee_id) return null;
    const assignee = await getProfile(task.assignee_id);
    return {
      title: 'Nueva tarea asignada',
      text: `${assignee?.name || 'Una persona'} recibió la tarea «${task.title}».`,
      facts: factsForTask(task, assignee),
      taskId: task.id
    };
  }

  return null;
}

function adaptiveCard(notification: Notification): unknown {
  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.5',
          body: [
            { type: 'TextBlock', text: 'Sesé · Portal de Tareas', size: 'Small', weight: 'Bolder', color: 'Accent', spacing: 'None' },
            { type: 'TextBlock', text: notification.title, size: 'Medium', weight: 'Bolder', wrap: true, spacing: 'Small' },
            { type: 'TextBlock', text: notification.text, wrap: true, spacing: 'Small' },
            { type: 'FactSet', facts: notification.facts, spacing: 'Small' }
          ],
          actions: [
            { type: 'Action.OpenUrl', title: 'Abrir tarea', url: taskUrl(notification.taskId) }
          ]
        }
      }
    ]
  };
}

async function sendTeams(notification: Notification): Promise<void> {
  if (!TEAMS_WEBHOOK_URL) return;
  const response = await fetch(TEAMS_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(adaptiveCard(notification))
  });
  if (!response.ok) {
    throw new Error(`Teams respondió ${response.status}`);
  }
}

function emailHtml(notification: Notification): string {
  const rows = notification.facts.map((fact) => (
    `<tr><td style="padding:4px 12px 4px 0;color:#667085;">${escapeHtml(fact.title)}</td>` +
    `<td style="padding:4px 0;color:#1e1e1e;font-weight:600;">${escapeHtml(fact.value)}</td></tr>`
  )).join('');
  return `<div style="font-family:'Segoe UI',Arial,sans-serif;color:#1e1e1e;line-height:1.5;max-width:620px;">` +
    `<p style="margin:0 0 6px;color:#0066f9;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;">Sesé · Portal de Tareas</p>` +
    `<h2 style="margin:0 0 8px;font-size:20px;">${escapeHtml(notification.title)}</h2>` +
    `<p style="margin:0 0 12px;">${escapeHtml(notification.text)}</p>` +
    `<table style="border-collapse:collapse;font-size:13px;">${rows}</table>` +
    `<p style="margin:18px 0 0;"><a href="${escapeHtml(taskUrl(notification.taskId))}" style="background:#0066f9;color:#fff;padding:9px 14px;border-radius:8px;text-decoration:none;font-weight:600;">Abrir tarea</a></p>` +
    `</div>`;
}

async function sendEmail(notification: Notification): Promise<void> {
  if (!RESEND_API_KEY || !NOTIFICATION_FROM || !NOTIFICATION_EMAIL) return;
  const recipients = NOTIFICATION_EMAIL.split(',').map((value) => value.trim()).filter(Boolean);
  if (!recipients.length) return;
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: NOTIFICATION_FROM,
      to: recipients,
      subject: `[Portal de Tareas] ${notification.title}`,
      html: emailHtml(notification)
    })
  });
  if (!response.ok) {
    throw new Error(`Resend respondió ${response.status}`);
  }
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') {
    return json({ error: 'Método no permitido' }, 405);
  }

  if (!WEBHOOK_SECRET || request.headers.get('x-webhook-secret') !== WEBHOOK_SECRET) {
    return json({ error: 'No autorizado' }, 401);
  }

  let payload: WebhookPayload;
  try {
    payload = await request.json() as WebhookPayload;
  } catch {
    return json({ error: 'JSON inválido' }, 400);
  }

  try {
    const notification = await buildNotification(payload);
    if (!notification) {
      return new Response(null, { status: 204 });
    }

    const jobs: Promise<void>[] = [];
    if (TEAMS_WEBHOOK_URL) jobs.push(sendTeams(notification));
    if (RESEND_API_KEY && NOTIFICATION_FROM && NOTIFICATION_EMAIL) {
      jobs.push(sendEmail(notification));
    }

    if (!jobs.length) {
      return json({ error: 'No hay canal de notificación configurado' }, 500);
    }

    const results = await Promise.allSettled(jobs);
    const sent = results.some((result) => result.status === 'fulfilled');
    if (!sent) {
      console.error('Notificaciones fallidas', results);
      return json({ error: 'No se pudo enviar la notificación' }, 502);
    }

    return json({ ok: true });
  } catch (error) {
    console.error('Error de notificación', error);
    return json({ error: 'Error interno' }, 500);
  }
});
