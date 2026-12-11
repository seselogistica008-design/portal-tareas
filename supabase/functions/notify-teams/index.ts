// Supabase Edge Function: avisos de tareas a Teams.
//
// El portal llama a esta función después de asignar una tarea o crear un
// comentario. La función valida la sesión del usuario con Supabase Auth,
// consulta los datos con RLS y envía un Adaptive Card al webhook de Teams.
// La mención usa profiles.teams_email si está configurado; si no, profiles.email.
//
// Secrets:
//   TEAMS_WEBHOOK_URL  URL del workflow de Teams
//   PORTAL_URL         URL base del portal (opcional)
//
// Supabase inyecta SUPABASE_URL y SUPABASE_ANON_KEY.
// Despliega con "Verify JWT" desactivado: la función valida el token a mano
// para poder responder también al preflight CORS del navegador.

type AppUser = { id: string; email?: string };
type Task = { id: string; title: string; status: string; priority: string; department: string; assignee_id: string | null; created_by: string | null };
type TaskAssignee = { task_id: string; user_id: string; position: number };
type Comment = { id: string; task_id: string; user_id: string | null; body: string };
type Profile = { id: string; name: string; email: string; teams_email?: string; role: string; is_super_admin?: boolean; department?: string; active: boolean };
type Fact = { title: string; value: string; color?: string };
type Mention = { id: string; name: string };

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') || '').replace(/\/+$/, '');
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') || '';
const TEAMS_WEBHOOK_URL = Deno.env.get('TEAMS_WEBHOOK_URL') || '';
const PORTAL_URL = (Deno.env.get('PORTAL_URL') || 'https://seselogistica008-design.github.io/portal-tareas').replace(/\/+$/, '');
const PORTAL_ORIGIN = (() => {
  try { return new URL(PORTAL_URL).origin; } catch { return '*'; }
})();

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

const STATUS_DOTS: Record<string, string> = {
  todo: '⚪',
  doing: '🔵',
  review: '🟠',
  done: '🟢'
};
const STATUS_COLORS: Record<string, string> = {
  todo: 'Default',
  doing: 'Accent',
  review: 'Warning',
  done: 'Good'
};
const PRIORITY_DOTS: Record<string, string> = {
  low: '⚪',
  medium: '🔵',
  high: '🟠',
  urgent: '🔴'
};
const PRIORITY_COLORS: Record<string, string> = {
  low: 'Default',
  medium: 'Accent',
  high: 'Warning',
  urgent: 'Attention'
};

const CORS = {
  'Access-Control-Allow-Origin': PORTAL_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin'
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' }
  });
}

function truncate(value: unknown, max: number): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

function taskUrl(taskId: string): string {
  return `${PORTAL_URL}/#/tarea/${encodeURIComponent(taskId)}`;
}

async function selectAsUser<T>(table: string, query: string, authorization: string): Promise<T[]> {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: authorization
    }
  });
  if (!response.ok) {
    throw new Error(`Supabase ${table} respondió ${response.status}`);
  }
  return await response.json() as T[];
}

async function getUser(authorization: string): Promise<AppUser | null> {
  if (!authorization) return null;
  const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: authorization
    }
  });
  if (!response.ok) return null;
  return await response.json() as AppUser;
}

async function getProfile(userId: string, authorization: string): Promise<Profile | null> {
  const rows = await selectAsUser<Profile>(
    'profiles',
    `select=id,name,email,teams_email,role,is_super_admin,department,active&id=eq.${encodeURIComponent(userId)}&limit=1`,
    authorization
  );
  return rows[0] || null;
}

async function getTask(taskId: string, authorization: string): Promise<Task | null> {
  const rows = await selectAsUser<Task>(
    'tasks',
    `select=id,title,status,priority,department,assignee_id,created_by&id=eq.${encodeURIComponent(taskId)}&limit=1`,
    authorization
  );
  return rows[0] || null;
}

async function getTaskAssignees(taskId: string, authorization: string): Promise<string[]> {
  try {
    const rows = await selectAsUser<TaskAssignee>(
      'task_assignees',
      `select=task_id,user_id,position&task_id=eq.${encodeURIComponent(taskId)}&order=position.asc`,
      authorization
    );
    if (rows.length) return rows.map((row) => row.user_id);
  } catch (error) {
    // Si la migración aún no está aplicada, se usa el responsable principal.
  }
  const task = await getTask(taskId, authorization);
  return task?.assignee_id ? [task.assignee_id] : [];
}

function mentionFor(profile: Profile | null): Mention | null {
  const email = String(profile?.teams_email || profile?.email || '').trim();
  if (!profile || !email) return null;
  const name = String(profile.name || '').replace(/[<>]/g, '').trim();
  return name && email ? { id: email, name: name } : null;
}

function adaptiveCard(title: string, text: string, facts: Fact[], taskId: string, mentions: Mention[] = []): unknown {
  const content: Record<string, unknown> = {
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    type: 'AdaptiveCard',
    version: '1.5',
    body: [
      { type: 'TextBlock', text: 'Sesé · Portal de Tareas', size: 'Small', weight: 'Bolder', color: 'Accent', spacing: 'None' },
      { type: 'TextBlock', text: title, size: 'Medium', weight: 'Bolder', wrap: true, spacing: 'Small' },
      { type: 'TextBlock', text: text, wrap: true, spacing: 'Small' },
      {
        type: 'ColumnSet',
        spacing: 'Medium',
        columns: facts.map((fact) => ({
          type: 'Column',
          width: 'stretch',
          items: [
            { type: 'TextBlock', text: fact.title, size: 'Small', isSubtle: true, spacing: 'None' },
            { type: 'TextBlock', text: fact.value, weight: 'Bolder', color: fact.color || 'Default', wrap: true, spacing: 'None' }
          ]
        }))
      }
    ],
    actions: [
      { type: 'Action.OpenUrl', title: 'Abrir tarea', url: taskUrl(taskId) }
    ]
  };

  if (mentions.length) {
    content.msteams = {
      entities: mentions.map((mention) => ({
        type: 'mention',
        text: '<at>' + mention.name + '</at>',
        mentioned: { id: mention.id, name: mention.name }
      }))
    };
  }

  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        content: content
      }
    ]
  };
}

async function sendTeams(card: unknown): Promise<void> {
  if (!TEAMS_WEBHOOK_URL) {
    throw new Error('Falta TEAMS_WEBHOOK_URL');
  }
  const response = await fetch(TEAMS_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(card)
  });
  if (!response.ok) {
    throw new Error(`Teams respondió ${response.status}`);
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS });
  }
  if (request.method !== 'POST') {
    return json({ error: 'Método no permitido' }, 405);
  }

  const authorization = request.headers.get('Authorization') || '';
  try {
    const user = await getUser(authorization);
    if (!user) return json({ error: 'No autorizado' }, 401);

    const profile = await getProfile(user.id, authorization);
    if (!profile || !profile.active) return json({ error: 'Cuenta inactiva' }, 403);

    const payload = await request.json() as { event?: string; taskId?: string; commentId?: string };
    const event = String(payload.event || '');

    if (event === 'task_assigned' && payload.taskId) {
      const task = await getTask(payload.taskId, authorization);
      if (!task) return new Response(null, { status: 204, headers: CORS });

      const assigneeIds = await getTaskAssignees(task.id, authorization);
      if (!assigneeIds.length) return new Response(null, { status: 204, headers: CORS });

      const canNotify = profile.is_super_admin === true ||
        (profile.role === 'admin' && profile.department === task.department) ||
        assigneeIds.includes(user.id) ||
        task.created_by === user.id;
      if (!canNotify) return json({ error: 'Sin permiso' }, 403);

      const assignees = (await Promise.all(
        assigneeIds.map((assigneeId) => getProfile(assigneeId, authorization))
      )).filter((assignee): assignee is Profile => !!assignee && assignee.active);
      if (!assignees.length) return new Response(null, { status: 204, headers: CORS });
      const mentions = assignees
        .map((assignee) => mentionFor(assignee))
        .filter((mention): mention is Mention => !!mention);
      const names = assignees.map((assignee) => assignee.name).join(', ') || 'Una persona';
      const multiple = assigneeIds.length > 1;
      const mentionText = assignees.length
        ? assignees.map((assignee) => {
            const mention = mentionFor(assignee);
            return mention ? '<at>' + mention.name + '</at>' : assignee.name;
          }).join(', ')
        : names;

      const card = adaptiveCard(
        multiple ? 'Nueva tarea con varios responsables' : 'Nueva tarea asignada',
        `${mentionText} ${multiple ? 'recibieron' : 'recibió'} la tarea «${task.title}».`,
        [
          {
            title: 'Estado',
            value: (STATUS_DOTS[task.status] || '') + ' ' + (STATUS_LABELS[task.status] || task.status),
            color: STATUS_COLORS[task.status] || 'Default'
          },
          {
            title: 'Prioridad',
            value: (PRIORITY_DOTS[task.priority] || '') + ' ' + (PRIORITY_LABELS[task.priority] || task.priority),
            color: PRIORITY_COLORS[task.priority] || 'Default'
          },
          { title: multiple ? 'Responsables' : 'Asignada a', value: names }
        ],
        task.id,
        mentions
      );
      await sendTeams(card);
      return json({ ok: true });
    }

    if (event === 'comment_created' && payload.commentId) {
      const comments = await selectAsUser<Comment>(
        'comments',
        `select=id,task_id,user_id,body&id=eq.${encodeURIComponent(payload.commentId)}&limit=1`,
        authorization
      );
      const comment = comments[0];
      if (!comment) return new Response(null, { status: 204, headers: CORS });
      if (comment.user_id !== user.id) return json({ error: 'Sin permiso' }, 403);

      const task = await getTask(comment.task_id, authorization);
      if (!task) return new Response(null, { status: 204, headers: CORS });

      const assigneeIds = await getTaskAssignees(task.id, authorization);
      const assignees = (await Promise.all(
        assigneeIds.map((assigneeId) => getProfile(assigneeId, authorization))
      )).filter((assignee): assignee is Profile => !!assignee && assignee.active);
      const recipients = assignees.filter((assignee) => assignee.id !== user.id);
      const mentions = recipients
        .map((assignee) => mentionFor(assignee))
        .filter((mention): mention is Mention => !!mention);
      const names = assignees.map((assignee) => assignee.name).join(', ') || 'Todo el equipo';
      const mentionText = recipients.map((assignee) => {
        const mention = mentionFor(assignee);
        return mention ? '<at>' + mention.name + '</at>' : assignee.name;
      }).join(', ');

      const card = adaptiveCard(
        'Nuevo comentario',
        `${mentionText ? mentionText + ', ' : ''}${profile.name} comentó en «${task.title}»: ${truncate(comment.body, 220)}`,
        [
          { title: 'Tarea', value: task.title },
          { title: assignees.length > 1 ? 'Responsables' : 'Responsable', value: names },
          {
            title: 'Estado',
            value: (STATUS_DOTS[task.status] || '') + ' ' + (STATUS_LABELS[task.status] || task.status),
            color: STATUS_COLORS[task.status] || 'Default'
          }
        ],
        task.id,
        mentions
      );
      await sendTeams(card);
      return json({ ok: true });
    }

    return json({ error: 'Evento no válido' }, 400);
  } catch (error) {
    console.error('Error de notificación', error);
    return json({ error: 'No se pudo enviar la notificación' }, 500);
  }
});
