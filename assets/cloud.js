/* Capa de datos compartida con Supabase.
   Mantiene una caché local de perfiles, tareas y comentarios para que la
   interfaz siga siendo rápida, pero todas las escrituras van a la nube. */
(function () {
  'use strict';

  const cfg = window.APP_CONFIG || {};
  if (!window.supabase || !cfg.supabaseUrl || !cfg.supabaseKey) {
    throw new Error('Falta configurar Supabase en assets/config.js.');
  }

  const client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storageKey: 'tareas-sese-auth'
    }
  });

  const STATUSES = [
    { id: 'todo', name: 'Pendiente', color: '#64748b' },
    { id: 'doing', name: 'En progreso', color: '#3b82f6' },
    { id: 'review', name: 'En revisión', color: '#f59e0b' },
    { id: 'done', name: 'Completada', color: '#10b981' }
  ];
  const PRIORITIES = [
    { id: 'low', name: 'Baja', color: '#94a3b8' },
    { id: 'medium', name: 'Media', color: '#3b82f6' },
    { id: 'high', name: 'Alta', color: '#f59e0b' },
    { id: 'urgent', name: 'Urgente', color: '#ef4444' }
  ];
  const AVATAR_COLORS = ['#0066f9', '#0b4fa8', '#0891b2', '#0d9488', '#d97706', '#dc2626', '#7c3aed', '#65a30d'];

  let session = null;
  let profile = null;
  let profiles = [];
  let tasks = [];
  let comments = [];
  let resources = [];
  let ready = false;

  function escapeHtml(value) {
    return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function delay(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function friendlyError(error) {
    const message = String((error && (error.message || error.error_description || error.msg)) || error || '').trim();
    const lower = message.toLowerCase();
    if (!message) return 'Ocurrió un error. Intenta de nuevo.';
    if (lower.indexOf('failed to fetch') !== -1 || lower.indexOf('networkerror') !== -1) {
      return 'No se pudo conectar con el servicio de datos. Revisa tu conexión a internet.';
    }
    if (lower.indexOf('invalid login credentials') !== -1) return 'Correo o contraseña incorrectos.';
    if (lower.indexOf('email not confirmed') !== -1) return 'Confirma tu correo antes de iniciar sesión.';
    if (lower.indexOf('user already registered') !== -1) return 'Ya existe una cuenta con ese correo.';
    if (lower.indexOf('password should be at least') !== -1) return 'La contraseña debe tener al menos 6 caracteres.';
    if (lower.indexOf('unable to validate email') !== -1 || lower.indexOf('invalid email') !== -1) return 'Escribe un correo electrónico válido.';
    if (lower.indexOf('jwt expired') !== -1 || lower.indexOf('invalid jwt') !== -1) return 'Tu sesión expiró. Vuelve a iniciar sesión.';
    if (lower.indexOf('row-level security') !== -1 || lower.indexOf('permission denied') !== -1) {
      return 'No tienes permiso para hacer esa acción.';
    }
    if (lower.indexOf('duplicate key') !== -1) return 'Ese registro ya existe.';
    if (lower.indexOf('violates check constraint') !== -1) return 'Revisa los datos: hay un valor que no es válido.';
    if (lower.indexOf('no api key') !== -1) return 'La configuración de Supabase no es válida.';
    return message;
  }

  function fail(error) {
    throw new Error(friendlyError(error));
  }

  function mapProfile(row) {
    return {
      id: row.id,
      name: row.name,
      email: row.email || '',
      role: row.role === 'admin' ? 'admin' : 'member',
      active: row.active === true,
      color: /^#[0-9a-fA-F]{6}$/.test(row.color || '') ? row.color : '#0066f9',
      createdAt: row.created_at
    };
  }

  function mapTask(row) {
    return {
      id: row.id,
      title: row.title,
      description: row.description || '',
      status: row.status || 'todo',
      priority: row.priority || 'medium',
      assigneeId: row.assignee_id || null,
      createdBy: row.created_by || null,
      dueDate: row.due_date || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      completedAt: row.completed_at || null,
      comments: []
    };
  }

  function mapComment(row) {
    return {
      id: row.id,
      taskId: row.task_id,
      userId: row.user_id || null,
      body: row.body,
      createdAt: row.created_at
    };
  }

  function mapResource(row) {
    return {
      id: row.id,
      title: row.title,
      url: row.url,
      description: row.description || '',
      category: row.category || 'General',
      createdBy: row.created_by || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  function normalizeUrl(value) {
    const raw = String(value || '').trim();
    if (!/^https?:\/\//i.test(raw)) throw new Error('La URL debe empezar por http:// o https://');
    let parsed;
    try {
      parsed = new URL(raw);
    } catch (error) {
      throw new Error('Escribe una URL válida.');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Solo se permiten enlaces http o https.');
    }
    return parsed.toString();
  }

  function rebuildComments() {
    const byTask = {};
    comments.forEach(function (comment) {
      if (!byTask[comment.taskId]) byTask[comment.taskId] = [];
      byTask[comment.taskId].push(comment);
    });
    Object.keys(byTask).forEach(function (taskId) {
      byTask[taskId].sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)); });
    });
    tasks.forEach(function (task) {
      task.comments = byTask[task.id] || [];
    });
  }

  function replaceProfile(updated) {
    const index = profiles.findIndex(function (p) { return p.id === updated.id; });
    if (index === -1) profiles.push(updated);
    else profiles[index] = updated;
    profiles.sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)); });
    if (profile && updated.id === profile.id) profile = updated;
    return updated;
  }

  function replaceTask(updated) {
    const index = tasks.findIndex(function (t) { return t.id === updated.id; });
    if (index === -1) tasks.push(updated);
    else tasks[index] = updated;
    return updated;
  }

  async function fetchProfile(userId) {
    const result = await client
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    if (result.error) fail(result.error);
    return result.data ? mapProfile(result.data) : null;
  }

  async function fetchProfileWithRetry(userId) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const found = await fetchProfile(userId);
      if (found) return found;
      await delay(300);
    }
    return null;
  }

  async function loadData() {
    const results = await Promise.all([
      client.from('profiles').select('*').order('created_at', { ascending: true }),
      client.from('tasks').select('*').order('created_at', { ascending: true }),
      client.from('comments').select('*').order('created_at', { ascending: true }),
      client.from('resources').select('*').order('created_at', { ascending: false })
    ]);

    results.forEach(function (result, index) {
      if (!result.error) return;
      // Si aún no se ejecutó la migración de recursos, el resto del portal sigue funcionando.
      if (index === 3 && result.error.code === 'PGRST205') return;
      fail(result.error);
    });

    profiles = (results[0].data || []).map(mapProfile);
    tasks = (results[1].data || []).map(mapTask);
    comments = (results[2].data || []).map(mapComment);
    resources = (results[3].data || []).map(mapResource);
    rebuildComments();

    if (profile) {
      const fresh = profiles.find(function (p) { return p.id === profile.id; });
      if (fresh) profile = fresh;
    }

    ready = true;
  }

  function signature() {
    return JSON.stringify({ profiles: profiles, tasks: tasks, comments: comments, resources: resources });
  }

  async function init() {
    try {
      const result = await client.auth.getSession();
      if (result.error) fail(result.error);
      session = result.data ? result.data.session : null;
      if (!session) return { status: 'anon' };

      profile = await fetchProfileWithRetry(session.user.id);
      if (!profile) {
        return {
          status: 'error',
          message: 'Tu cuenta existe, pero no tiene un perfil en el portal. Pide al administrador que revise la base de datos.'
        };
      }
      if (!profile.active) return { status: 'pending', profile: profile };

      await loadData();
      return { status: 'ready', profile: profile };
    } catch (error) {
      return { status: 'error', message: friendlyError(error) };
    }
  }

  async function login(email, password) {
    try {
      const result = await client.auth.signInWithPassword({
        email: String(email || '').trim().toLowerCase(),
        password: String(password || '')
      });
      if (result.error) fail(result.error);
      session = result.data.session;

      profile = await fetchProfileWithRetry(session.user.id);
      if (!profile) {
        await logout();
        return { status: 'error', error: 'Tu cuenta no tiene perfil en el portal. Contacta al administrador.' };
      }
      if (!profile.active) return { status: 'pending', profile: profile };

      await loadData();
      return { status: 'ready', profile: profile };
    } catch (error) {
      return { status: 'error', error: friendlyError(error) };
    }
  }

  async function signup(name, email, password) {
    try {
      const cleanName = String(name || '').trim();
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!cleanName) return { status: 'error', error: 'Escribe tu nombre.' };
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return { status: 'error', error: 'Escribe un correo electrónico válido.' };
      }
      if (String(password || '').length < 6) {
        return { status: 'error', error: 'La contraseña debe tener al menos 6 caracteres.' };
      }

      const result = await client.auth.signUp({
        email: cleanEmail,
        password: String(password),
        options: { data: { name: cleanName } }
      });
      if (result.error) fail(result.error);

      if (!result.data.session) {
        return { status: 'confirm', email: cleanEmail };
      }

      session = result.data.session;
      profile = await fetchProfileWithRetry(session.user.id);
      if (!profile) {
        return {
          status: 'error',
          error: 'La cuenta se creó, pero el perfil aún no está disponible. Intenta iniciar sesión en unos segundos.'
        };
      }
      if (!profile.active) return { status: 'pending', profile: profile };

      await loadData();
      return { status: 'ready', profile: profile };
    } catch (error) {
      return { status: 'error', error: friendlyError(error) };
    }
  }

  async function logout() {
    try {
      await client.auth.signOut();
    } catch (error) {
      /* Si no hay red, igualmente limpiamos la sesión local. */
    }
    session = null;
    profile = null;
    profiles = [];
    tasks = [];
    comments = [];
    resources = [];
    ready = false;
    return { ok: true };
  }

  async function retryPending() {
    try {
      if (!session) return { status: 'anon' };
      profile = await fetchProfileWithRetry(session.user.id);
      if (!profile) return { status: 'error', error: 'No se encontró tu perfil.' };
      if (!profile.active) return { status: 'pending', profile: profile };
      await loadData();
      return { status: 'ready', profile: profile };
    } catch (error) {
      return { status: 'error', error: friendlyError(error) };
    }
  }

  async function refreshData() {
    if (!session) return { status: 'anon' };
    try {
      const freshProfile = await fetchProfile(session.user.id);
      if (!freshProfile) return { status: 'error', error: 'No se encontró tu perfil.' };
      profile = freshProfile;
      if (!profile.active) {
        ready = false;
        return { status: 'pending', profile: profile };
      }

      const before = signature();
      await loadData();
      const after = signature();
      if (!profile.active) return { status: 'pending', profile: profile };
      return { status: 'ready', changed: before !== after };
    } catch (error) {
      return { status: 'error', error: friendlyError(error) };
    }
  }

  async function createTask(fields, userId) {
    const title = String(fields.title || '').trim();
    if (!title) throw new Error('El título de la tarea es obligatorio.');
    const status = STATUSES.some(function (s) { return s.id === fields.status; }) ? fields.status : 'todo';
    const priority = PRIORITIES.some(function (p) { return p.id === fields.priority; }) ? fields.priority : 'medium';

    const row = {
      title: title.slice(0, 200),
      description: String(fields.description || '').trim().slice(0, 8000),
      status: status,
      priority: priority,
      assignee_id: fields.assigneeId || null,
      created_by: userId || (profile ? profile.id : null),
      due_date: fields.dueDate || null,
      completed_at: status === 'done' ? new Date().toISOString() : null
    };

    const result = await client.from('tasks').insert(row).select().single();
    if (result.error) fail(result.error);
    const task = mapTask(result.data);
    task.comments = [];
    tasks.push(task);
    return task;
  }

  async function updateTask(id, patch) {
    const existing = tasks.find(function (t) { return t.id === id; });
    if (!existing) throw new Error('Tarea no encontrada.');

    const payload = {};
    if (patch.title !== undefined) {
      const title = String(patch.title).trim();
      if (!title) throw new Error('El título de la tarea es obligatorio.');
      payload.title = title.slice(0, 200);
    }
    if (patch.description !== undefined) payload.description = String(patch.description || '').trim().slice(0, 8000);
    if (patch.priority !== undefined && PRIORITIES.some(function (p) { return p.id === patch.priority; })) payload.priority = patch.priority;
    if (patch.assigneeId !== undefined) payload.assignee_id = patch.assigneeId || null;
    if (patch.dueDate !== undefined) payload.due_date = patch.dueDate || null;
    if (patch.status !== undefined && STATUSES.some(function (s) { return s.id === patch.status; })) {
      payload.status = patch.status;
      payload.completed_at = patch.status === 'done'
        ? (existing.completedAt || new Date().toISOString())
        : null;
    }

    if (!Object.keys(payload).length) return existing;

    const result = await client.from('tasks').update(payload).eq('id', id).select().single();
    if (result.error) fail(result.error);
    const updated = mapTask(result.data);
    updated.comments = existing.comments || [];
    replaceTask(updated);
    return updated;
  }

  async function deleteTask(id) {
    const result = await client.from('tasks').delete().eq('id', id);
    if (result.error) fail(result.error);
    tasks = tasks.filter(function (t) { return t.id !== id; });
    comments = comments.filter(function (c) { return c.taskId !== id; });
  }

  async function addComment(taskId, userId, body) {
    const text = String(body || '').trim();
    if (!text) throw new Error('Escribe un comentario antes de enviarlo.');
    const result = await client
      .from('comments')
      .insert({ task_id: taskId, user_id: userId, body: text.slice(0, 3000) })
      .select()
      .single();
    if (result.error) fail(result.error);
    const comment = mapComment(result.data);
    comments.push(comment);
    const task = tasks.find(function (t) { return t.id === taskId; });
    if (task) {
      task.comments.push(comment);
      task.comments.sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)); });
    }
    return comment;
  }

  async function updateUser(id, patch) {
    const target = profiles.find(function (p) { return p.id === id; });
    if (!target) throw new Error('Usuario no encontrado.');

    const payload = {};
    if (patch.name !== undefined) {
      const name = String(patch.name).trim();
      if (!name) throw new Error('El nombre no puede quedar vacío.');
      payload.name = name.slice(0, 80);
    }
    if (patch.color !== undefined && /^#[0-9a-fA-F]{6}$/.test(patch.color)) payload.color = patch.color;

    if (patch.role !== undefined) {
      if (!profile || profile.role !== 'admin') throw new Error('Solo un administrador puede cambiar roles.');
      payload.role = patch.role === 'admin' ? 'admin' : 'member';
    }
    if (patch.active !== undefined) {
      if (!profile || profile.role !== 'admin') throw new Error('Solo un administrador puede activar o desactivar cuentas.');
      payload.active = !!patch.active;
    }

    if (!Object.keys(payload).length) return target;

    const result = await client.from('profiles').update(payload).eq('id', id).select().single();
    if (result.error) fail(result.error);
    return replaceProfile(mapProfile(result.data));
  }

  async function setUserActive(id, active) {
    return updateUser(id, { active: !!active });
  }

  async function changeOwnPassword(currentPassword, newPassword) {
    if (!profile) throw new Error('No hay una sesión activa.');
    if (String(newPassword || '').length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres.');

    const verify = await client.auth.signInWithPassword({
      email: profile.email,
      password: String(currentPassword || '')
    });
    if (verify.error) throw new Error('La contraseña actual no es correcta.');

    const result = await client.auth.updateUser({ password: String(newPassword) });
    if (result.error) fail(result.error);
    return true;
  }

  function getSessionUser() {
    return profile;
  }

  function isAuthenticated() {
    return !!session;
  }

  function isReady() {
    return ready;
  }

  function getUser(id) {
    return profiles.find(function (p) { return p.id === id; }) || null;
  }

  function getUsers() {
    return profiles;
  }

  function getTask(id) {
    return tasks.find(function (t) { return t.id === id; }) || null;
  }

  function getTasks() {
    return tasks;
  }

  function getResources() {
    return resources;
  }

  function getResource(id) {
    return resources.find(function (r) { return r.id === id; }) || null;
  }

  async function createResource(fields) {
    if (!profile) throw new Error('No hay una sesión activa.');
    const title = String(fields.title || '').trim();
    if (!title) throw new Error('El título del recurso es obligatorio.');
    const url = normalizeUrl(fields.url);
    const description = String(fields.description || '').trim().slice(0, 500);
    const category = (String(fields.category || '').trim() || 'General').slice(0, 40);

    const result = await client
      .from('resources')
      .insert({ title: title.slice(0, 120), url: url, description: description, category: category, created_by: profile.id })
      .select()
      .single();
    if (result.error) fail(result.error);

    const resource = mapResource(result.data);
    resources.unshift(resource);
    return resource;
  }

  async function updateResource(id, fields) {
    const existing = getResource(id);
    if (!existing) throw new Error('Recurso no encontrado.');

    const payload = {};
    if (fields.title !== undefined) {
      const title = String(fields.title).trim();
      if (!title) throw new Error('El título del recurso es obligatorio.');
      payload.title = title.slice(0, 120);
    }
    if (fields.url !== undefined) payload.url = normalizeUrl(fields.url);
    if (fields.description !== undefined) payload.description = String(fields.description || '').trim().slice(0, 500);
    if (fields.category !== undefined) payload.category = (String(fields.category || '').trim() || 'General').slice(0, 40);

    if (!Object.keys(payload).length) return existing;

    const result = await client.from('resources').update(payload).eq('id', id).select().single();
    if (result.error) fail(result.error);

    const updated = mapResource(result.data);
    const index = resources.findIndex(function (r) { return r.id === id; });
    if (index !== -1) resources[index] = updated;
    return updated;
  }

  async function deleteResource(id) {
    const result = await client.from('resources').delete().eq('id', id);
    if (result.error) fail(result.error);
    resources = resources.filter(function (r) { return r.id !== id; });
  }

  function exportData() {
    return JSON.stringify({
      app: 'tareas',
      version: 2,
      exportedAt: new Date().toISOString(),
      profiles: profiles,
      tasks: tasks.map(function (task) {
        const copy = Object.assign({}, task);
        delete copy.comments;
        return copy;
      }),
      comments: comments,
      resources: resources
    }, null, 2);
  }

  window.DB = {
    STATUSES: STATUSES,
    PRIORITIES: PRIORITIES,
    AVATAR_COLORS: AVATAR_COLORS,
    escapeHtml: escapeHtml,

    init: init,
    login: login,
    signup: signup,
    logout: logout,
    retryPending: retryPending,
    refreshData: refreshData,

    getSessionUser: getSessionUser,
    isAuthenticated: isAuthenticated,
    isReady: isReady,
    getUser: getUser,
    getUsers: getUsers,
    getTask: getTask,
    getTasks: getTasks,
    getResources: getResources,
    getResource: getResource,

    createTask: createTask,
    updateTask: updateTask,
    deleteTask: deleteTask,
    addComment: addComment,

    updateUser: updateUser,
    setUserActive: setUserActive,
    changeOwnPassword: changeOwnPassword,

    createResource: createResource,
    updateResource: updateResource,
    deleteResource: deleteResource,

    exportData: exportData
  };
})();
