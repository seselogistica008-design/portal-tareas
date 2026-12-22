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
      storageKey: 'tareas-auth'
    },
    global: {
      headers: {
        apikey: cfg.supabaseKey
      }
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
  let resourceFavorites = [];
  let taskHistory = [];
  let attachments = [];
  let privateSpaceEntries = [];
  let privateSpaceImages = [];
  let privateSpaceReplies = [];
  let privateSpaceReactions = [];
  let privateSpaceProfiles = [];
  let taskProfiles = [];
  let libraryCategories = [];
  let libraryFolders = [];
  let libraryDocuments = [];
  let libraryVersions = [];
  let cvDocuments = [];
  let cvCandidates = [];
  let cvFilters = [];
  let cvFiltersAvailable = false;
  let cvLoaded = false;
  let cvLoading = null;
  let ready = false;
  let libraryCleanupRunning = false;

  // Carga por módulos: cada vista declara los datos que necesita.
  // `core` (perfiles y avatares) es la base común de toda vista autenticada.
  const DATA_MODULES = ['core', 'tasks', 'resources', 'library', 'privateSpace', 'taskDetail'];
  let dataLoaded = {};
  let modulePromises = {};
  let dataGeneration = 0;
  let taskDetailTaskId = null;

  const ATTACHMENT_BUCKET = 'task-attachments';
  const AVATAR_BUCKET = 'avatars';
  const PRIVATE_SPACE_IMAGE_BUCKET = 'private-space-images';
  const LIBRARY_BUCKET = 'library-documents';
  const CV_BUCKET = 'hr-cvs';
  const CV_COLUMNS = 'id,uploaded_by,candidate_id,replaces_document_id,original_file_name,mime_type,size_bytes,status,attempts,error_code,candidate_name,summary,experience,education,skills,additional,model,prompt_version,tokens_in,tokens_out,analysis_status,analysis_result,analysis_profile,processed_at,created_at,updated_at';
  const CV_CANDIDATE_COLUMNS = 'id,profile_overrides,current_document_id,updated_at,created_at,merged_into_candidate_id,merged_at,filter_id';
  const CV_CANDIDATE_COLUMNS_LEGACY = 'id,profile_overrides,current_document_id,updated_at,created_at,merged_into_candidate_id,merged_at';
  const LIBRARY_CLEANUP_KEY = 'tareas-library-cleanup-v1';
  const MAX_AVATAR_SIZE = 8 * 1024 * 1024;
  const AVATAR_SIZE = 512;
  const AVATAR_URL_TTL = 60 * 60 * 24 * 7;
  const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024;
  const MAX_PRIVATE_SPACE_IMAGE_SIZE = 8 * 1024 * 1024;
  const MAX_PRIVATE_SPACE_IMAGES = 6;
  const PRIVATE_SPACE_IMAGE_MAX_SIDE = 1600;
  const PRIVATE_SPACE_IMAGE_URL_TTL = 60 * 60;
  const MAX_LIBRARY_FILE_SIZE = 25 * 1024 * 1024;
  const LIBRARY_URL_TTL = 60 * 60;
  const LIBRARY_FILE_TYPES = {
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    txt: 'text/plain',
    csv: 'text/csv',
    rtf: 'application/rtf',
    zip: 'application/zip'
  };
  const ALLOWED_ATTACHMENT_TYPES = [
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/plain',
    'text/csv'
  ];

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
    if (lower.indexOf('duplicate key') !== -1 && lower.indexOf('resources_url') !== -1) {
      return 'Ya existe un recurso con esa URL. Edita el recurso existente.';
    }
    if (lower.indexOf('duplicate key') !== -1) return 'Ese registro ya existe.';
    if (lower.indexOf('violates check constraint') !== -1) return 'Revisa los datos: hay un valor que no es válido.';
    if (lower.indexOf('payload too large') !== -1 || lower.indexOf('maximum allowed size') !== -1) return 'El archivo supera el límite de tamaño permitido.';
    if (lower.indexOf('mime type') !== -1 && lower.indexOf('not supported') !== -1) return 'Ese tipo de archivo no está permitido.';
    if (lower.indexOf('bucket not found') !== -1) return 'Falta crear el bucket de Storage en Supabase.';
    if (lower.indexOf('no api key') !== -1) return 'La configuración de Supabase no es válida.';
    return message;
  }

  function fail(error) {
    throw new Error(friendlyError(error));
  }

  async function restFetch(path, options) {
    const result = await client.auth.getSession();
    if (result.error) fail(result.error);
    const current = result.data ? result.data.session : null;
    if (!current || !current.access_token) {
      throw new Error('Tu sesión expiró. Vuelve a iniciar sesión.');
    }

    const headers = new Headers(options && options.headers ? options.headers : {});
    headers.set('apikey', cfg.supabaseKey);
    headers.set('Authorization', `Bearer ${current.access_token}`);
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

    const response = await fetch(`${cfg.supabaseUrl}/rest/v1/${path}`, {
      method: options && options.method ? options.method : 'GET',
      headers: headers,
      body: options && options.body ? options.body : undefined
    });

    const raw = await response.text();
    let data = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch (error) {
      data = raw;
    }

    if (!response.ok) {
      const detail = data && typeof data === 'object'
        ? (data.message || data.hint || data.details)
        : data;
      throw new Error(detail || `Supabase respondió ${response.status}`);
    }

    return data;
  }

  function mapProfile(row) {
    return {
      id: row.id,
      name: row.name,
      email: row.email || '',
      avatarPath: row.avatar_path || '',
      avatarUrl: '',
      preferences: row.preferences && typeof row.preferences === 'object' && !Array.isArray(row.preferences) ? row.preferences : {},
      role: row.role === 'admin' ? 'admin' : 'member',
      isSuperAdmin: row.is_super_admin === true,
      department: row.department === 'hr' ? 'hr' : row.department === 'it' ? 'it' : 'general',
      active: row.active === true,
      color: /^#[0-9a-fA-F]{6}$/.test(row.color || '') ? row.color : '#0066f9',
      createdAt: row.created_at
    };
  }

  function mapTask(row) {
    const storedIds = Array.isArray(row.assignee_ids) ? row.assignee_ids.filter(Boolean) : [];
    // Compatibilidad: las tareas antiguas solo tienen assignee_id.
    const assigneeIds = storedIds.length ? storedIds : (row.assignee_id ? [row.assignee_id] : []);
    return {
      id: row.id,
      title: row.title,
      description: row.description || '',
      status: row.status || 'todo',
      priority: row.priority || 'medium',
      department: row.department === 'hr' ? 'hr' : row.department === 'it' ? 'it' : 'general',
      assigneeId: row.assignee_id || assigneeIds[0] || null,
      assigneeIds: assigneeIds,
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
      audience: row.audience === 'hr' ? 'hr' : row.audience === 'both' ? 'both' : row.audience === 'it' ? 'it' : row.audience === 'everyone' ? 'everyone' : 'all',
      createdBy: row.created_by || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  function mapHistory(row) {
    return {
      id: row.id,
      taskId: row.task_id,
      userId: row.user_id || null,
      action: row.action,
      oldValue: row.old_value,
      newValue: row.new_value,
      createdAt: row.created_at
    };
  }

  function mapAttachment(row) {
    return {
      id: row.id,
      taskId: row.task_id,
      storagePath: row.storage_path,
      fileName: row.file_name,
      mimeType: row.mime_type || '',
      sizeBytes: Number(row.size_bytes) || 0,
      uploadedBy: row.uploaded_by || null,
      createdAt: row.created_at,
      signedUrl: '',
      signedUrlExpiresAt: 0
    };
  }

  function normalizePrivateSpaceEntryType(value) {
    return value === 'mensaje' ? 'mensaje' : 'nota';
  }

  function mapPrivateSpaceEntry(row) {
    return {
      id: row.id,
      authorId: row.author_id || null,
      entryType: normalizePrivateSpaceEntryType(row.entry_type),
      title: row.title,
      body: row.body || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  function mapPrivateSpaceImage(row) {
    return {
      id: row.id,
      entryId: row.entry_id,
      storagePath: row.storage_path,
      uploadedBy: row.uploaded_by || null,
      createdAt: row.created_at,
      signedUrl: '',
      signedUrlExpiresAt: 0
    };
  }

  function mapPrivateSpaceReply(row) {
    return {
      id: row.id,
      entryId: row.entry_id,
      authorId: row.author_id || null,
      body: row.body || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  function mapPrivateSpaceReaction(row) {
    return {
      id: row.id,
      entryId: row.entry_id,
      userId: row.user_id || null,
      kind: row.kind || 'heart',
      createdAt: row.created_at
    };
  }

  function mapPrivateSpaceProfile(row) {
    return {
      id: row.id,
      name: row.name || '',
      email: '',
      avatarPath: row.avatar_path || '',
      avatarUrl: '',
      preferences: {},
      role: 'member',
      isSuperAdmin: false,
      department: 'general',
      active: true,
      color: /^#[0-9a-fA-F]{6}$/.test(row.color || '') ? row.color : '#0066f9',
      createdAt: null
    };
  }

  function mapTaskProfile(row) {
    return mapPrivateSpaceProfile(row);
  }

  function mapLibraryCategory(row) {
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      sortOrder: Number(row.sort_order) || 0,
      createdAt: row.created_at
    };
  }

  function mapLibraryFolder(row) {
    return {
      id: row.id,
      department: row.department === 'it' ? 'it' : row.department === 'hr' ? 'hr' : 'general',
      categoryId: row.category_id,
      parentId: row.parent_id || null,
      name: row.name,
      createdBy: row.created_by || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  function mapLibraryDocument(row) {
    return {
      id: row.id,
      department: row.department === 'it' ? 'it' : row.department === 'hr' ? 'hr' : 'general',
      categoryId: row.category_id,
      folderId: row.folder_id || null,
      title: row.title,
      description: row.description || '',
      createdBy: row.created_by || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  function mapLibraryVersion(row) {
    return {
      id: row.id,
      documentId: row.document_id,
      versionNumber: Number(row.version_number) || 0,
      storagePath: row.storage_path,
      fileName: row.file_name,
      mimeType: row.mime_type || '',
      sizeBytes: Number(row.size_bytes) || 0,
      uploadedBy: row.uploaded_by || null,
      createdAt: row.created_at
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
    const previous = profiles.find(function (p) { return p.id === updated.id; });
    if (previous && !updated.avatarUrl && previous.avatarPath === updated.avatarPath) {
      updated.avatarUrl = previous.avatarUrl;
    }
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

  async function fetchAccessState() {
    const result = await client.rpc('get_my_access_state');
    if (result.error) fail(result.error);
    const rows = Array.isArray(result.data)
      ? result.data
      : (result.data ? [result.data] : []);
    return rows[0] || null;
  }

  function pendingProfile(state) {
    return {
      id: state.id,
      name: state.name || '',
      email: session && session.user ? (session.user.email || '') : '',
      avatarPath: '',
      avatarUrl: '',
      preferences: {},
      role: 'member',
      isSuperAdmin: false,
      department: 'general',
      active: false,
      color: '#0066f9',
      createdAt: null
    };
  }

  function clearData() {
    profiles = [];
    tasks = [];
    comments = [];
    resources = [];
    resourceFavorites = [];
    taskHistory = [];
    attachments = [];
    privateSpaceEntries = [];
    privateSpaceImages = [];
    privateSpaceReplies = [];
    privateSpaceReactions = [];
    privateSpaceProfiles = [];
    taskProfiles = [];
    libraryCategories = [];
    libraryFolders = [];
    libraryDocuments = [];
    libraryVersions = [];
    cvDocuments = [];
    cvCandidates = [];
    cvFilters = [];
    cvFiltersAvailable = false;
    cvLoaded = false;
    cvLoading = null;
    resetDataModules();
    ready = false;
  }

  async function resolvePendingProfile() {
    const access = await fetchAccessState();
    if (!access || access.active !== false) return null;
    clearData();
    profile = pendingProfile(access);
    return profile;
  }

  async function fetchTaskHistory(taskId) {
    const result = await client
      .from('task_history')
      .select('*')
      .eq('task_id', taskId)
      .order('created_at', { ascending: true });
    if (result.error) {
      if (result.error.code === 'PGRST205') return;
      fail(result.error);
    }
    const rows = (result.data || []).map(mapHistory);
    taskHistory = taskHistory.filter(function (entry) { return entry.taskId !== taskId; }).concat(rows);
  }

  // Invalida las cargas en curso: si la sesión o los permisos cambian mientras
  // una consulta viaja, su resultado ya no se aplica ni marca el módulo cargado.
  function resetDataModules() {
    dataGeneration += 1;
    dataLoaded = {};
    modulePromises = {};
    taskDetailTaskId = null;
  }

  function normalizeDataModules(modules) {
    const requested = Array.isArray(modules) ? modules : (modules ? [modules] : []);
    const list = ['core'];
    requested.forEach(function (name) {
      if (DATA_MODULES.indexOf(name) !== -1 && list.indexOf(name) === -1) list.push(name);
    });
    return list;
  }

  function optionalRows(result) {
    if (!result.error) return result.data || [];
    if (result.error.code === 'PGRST205') return [];
    fail(result.error);
    return [];
  }

  function hydrateUrlCache(entries, signed) {
    const cache = {};
    entries.forEach(function (entry) {
      if (!signed(entry)) return;
      const url = signed(entry);
      if (url) cache[entry.storagePath] = { url: url, expires: entry.signedUrlExpiresAt || 0 };
    });
    return cache;
  }

  // Carga base: perfiles visibles y avatares firmados. Presente en toda vista.
  async function loadCoreData(isCurrent) {
    const result = await client.from('profiles').select('*').order('created_at', { ascending: true });
    if (result.error) fail(result.error);
    if (!isCurrent()) return;
    const avatarCache = {};
    profiles.forEach(function (entry) {
      if (entry.avatarPath && entry.avatarUrl) avatarCache[entry.avatarPath] = entry.avatarUrl;
    });
    profiles = (result.data || []).map(mapProfile);
    profiles.forEach(function (entry) {
      if (entry.avatarPath && avatarCache[entry.avatarPath]) entry.avatarUrl = avatarCache[entry.avatarPath];
    });
    await hydrateAvatarUrls();
    if (!isCurrent()) return;
    if (profile) {
      const fresh = profiles.find(function (entry) { return entry.id === profile.id; });
      if (fresh) profile = fresh;
    }
  }

  // Tareas, comentarios y perfiles visibles en tareas (Resumen, Tablero, Tareas, Equipo, Administración).
  async function loadTasksData(isCurrent) {
    const taskProfilesPromise = (async function () {
      try { return await client.rpc('get_visible_task_profiles'); } catch (error) { return null; }
    })();
    const results = await Promise.all([
      client.from('tasks').select('*').order('created_at', { ascending: true }),
      client.from('comments').select('*').order('created_at', { ascending: true })
    ]);
    if (results[0].error) fail(results[0].error);
    if (results[1].error) fail(results[1].error);
    const taskProfilesResult = await taskProfilesPromise;
    if (!isCurrent()) return;
    tasks = (results[0].data || []).map(mapTask);
    comments = (results[1].data || []).map(mapComment);
    rebuildComments();
    if (taskProfilesResult && !taskProfilesResult.error) {
      const avatarCache = {};
      taskProfiles.forEach(function (entry) {
        if (entry.avatarPath && entry.avatarUrl) avatarCache[entry.avatarPath] = entry.avatarUrl;
      });
      taskProfiles = (taskProfilesResult.data || []).map(mapTaskProfile);
      taskProfiles.forEach(function (entry) {
        if (entry.avatarPath && avatarCache[entry.avatarPath]) entry.avatarUrl = avatarCache[entry.avatarPath];
      });
      await hydrateAvatarUrls();
    }
  }

  // Recursos y favoritos (Recursos y Resumen).
  async function loadResourcesData(isCurrent) {
    const results = await Promise.all([
      client.from('resources').select('*').order('created_at', { ascending: false }),
      client.from('resource_favorites').select('*')
    ]);
    if (!isCurrent()) return;
    resources = optionalRows(results[0]).map(mapResource);
    resourceFavorites = optionalRows(results[1]).map(function (row) { return row.resource_id; });
  }

  // Biblioteca documental: catálogo, carpetas, documentos y versiones.
  async function loadLibraryData(isCurrent) {
    const results = await Promise.all([
      client.from('library_categories').select('*').order('sort_order', { ascending: true }),
      client.from('library_folders').select('*').order('name', { ascending: true }),
      client.from('library_documents').select('*').order('updated_at', { ascending: false }),
      client.from('library_document_versions').select('*').order('version_number', { ascending: false })
    ]);
    if (!isCurrent()) return;
    libraryCategories = optionalRows(results[0]).map(mapLibraryCategory);
    libraryFolders = optionalRows(results[1]).map(mapLibraryFolder);
    libraryDocuments = optionalRows(results[2]).map(mapLibraryDocument);
    libraryVersions = optionalRows(results[3]).map(mapLibraryVersion);
  }

  // Mi espacio privado: entradas, fotos, respuestas, reacciones y perfiles autorizados.
  async function loadPrivateSpaceData(isCurrent) {
    const profilesPromise = (async function () {
      try { return await client.rpc('get_private_space_profiles'); } catch (error) { return null; }
    })();
    const results = await Promise.all([
      client.from('private_space_entries').select('*').order('updated_at', { ascending: false }),
      client.from('private_space_images').select('*').order('created_at', { ascending: true }),
      client.from('private_space_replies').select('*').order('created_at', { ascending: true }),
      client.from('private_space_reactions').select('*').order('created_at', { ascending: true })
    ]);
    const profilesResult = await profilesPromise;
    if (!isCurrent()) return;
    const imageCache = hydrateUrlCache(privateSpaceImages, function (entry) { return entry.signedUrl; });
    privateSpaceEntries = optionalRows(results[0]).map(mapPrivateSpaceEntry);
    privateSpaceImages = optionalRows(results[1]).map(mapPrivateSpaceImage);
    privateSpaceReplies = optionalRows(results[2]).map(mapPrivateSpaceReply);
    privateSpaceReactions = optionalRows(results[3]).map(mapPrivateSpaceReaction);
    privateSpaceImages.forEach(function (entry) {
      const cached = imageCache[entry.storagePath];
      if (cached && cached.expires > Date.now() + 300000) {
        entry.signedUrl = cached.url;
        entry.signedUrlExpiresAt = cached.expires;
      }
    });
    if (profilesResult && !profilesResult.error) {
      const avatarCache = {};
      privateSpaceProfiles.forEach(function (entry) {
        if (entry.avatarPath && entry.avatarUrl) avatarCache[entry.avatarPath] = entry.avatarUrl;
      });
      privateSpaceProfiles = (profilesResult.data || []).map(mapPrivateSpaceProfile);
      privateSpaceProfiles.forEach(function (entry) {
        if (entry.avatarPath && avatarCache[entry.avatarPath]) entry.avatarUrl = avatarCache[entry.avatarPath];
      });
    }
    sortPrivateSpaceEntries();
    await Promise.all([hydratePrivateSpaceImageUrls(), hydrateAvatarUrls()]);
  }

  // Detalle de tarea: historial y adjuntos solo de la tarea abierta.
  async function loadTaskDetailData(isCurrent, taskId) {
    const id = taskId ? String(taskId) : '';
    const historyQuery = client.from('task_history').select('*').order('created_at', { ascending: true });
    const attachmentsQuery = client.from('task_attachments').select('*').order('created_at', { ascending: true });
    const results = await Promise.all([
      id ? historyQuery.eq('task_id', id) : historyQuery,
      id ? attachmentsQuery.eq('task_id', id) : attachmentsQuery
    ]);
    if (!isCurrent()) return false;
    const attachmentCache = hydrateUrlCache(attachments, function (entry) { return entry.signedUrl; });
    const nextHistory = optionalRows(results[0]).map(mapHistory);
    const nextAttachments = optionalRows(results[1]).map(mapAttachment);
    nextAttachments.forEach(function (entry) {
      const cached = attachmentCache[entry.storagePath];
      if (cached && cached.expires > Date.now() + 300000) {
        entry.signedUrl = cached.url;
        entry.signedUrlExpiresAt = cached.expires;
      }
    });
    taskHistory = nextHistory;
    attachments = nextAttachments;
    taskDetailTaskId = id || null;
    // Las firmas solo actualizan los objetos de esta respuesta; nunca vuelven
    // a publicar la lista ni pisan altas/bajas realizadas durante la firma.
    await hydrateAttachmentUrls(nextAttachments);
    return isCurrent();
  }

  const DATA_MODULE_LOADERS = {
    core: loadCoreData,
    tasks: loadTasksData,
    resources: loadResourcesData,
    library: loadLibraryData,
    privateSpace: loadPrivateSpaceData,
    taskDetail: loadTaskDetailData
  };

  function loadModule(name, arg, isTaskDetailCurrent) {
    const scopedKey = name === 'taskDetail' && arg ? name + ':' + arg : name;
    if (modulePromises[scopedKey]) return modulePromises[scopedKey];
    const loader = DATA_MODULE_LOADERS[name];
    if (!loader) return Promise.resolve();
    const generation = dataGeneration;
    // Para el detalle importa la tarea visible al recibir la respuesta, no cuál
    // solicitud empezó al final: A → B → A puede reutilizar la carga vigente de A.
    const isCurrent = function () {
      return generation === dataGeneration &&
        (name !== 'taskDetail' || !isTaskDetailCurrent || isTaskDetailCurrent());
    };
    const promise = Promise.resolve().then(function () {
      if (!isCurrent()) return false;
      return loader(isCurrent, arg);
    }).then(function (applied) {
      if (modulePromises[scopedKey] === promise) delete modulePromises[scopedKey];
      if (!isCurrent() || applied === false) return;
      dataLoaded[name] = true;
    }, function (error) {
      if (modulePromises[scopedKey] === promise) delete modulePromises[scopedKey];
      if (!isCurrent()) return;
      throw error;
    });
    modulePromises[scopedKey] = promise;
    return promise;
  }

  function taskDetailReady(taskId) {
    if (dataLoaded.taskDetail !== true) return false;
    if (!taskId) return true;
    return taskDetailTaskId === null || taskDetailTaskId === taskId;
  }

  function hasData(modules, options) {
    const taskId = options && options.taskId ? String(options.taskId) : null;
    return normalizeDataModules(modules).every(function (name) {
      if (name === 'taskDetail') return taskDetailReady(taskId);
      return dataLoaded[name] === true;
    });
  }

  // Carga los módulos que falten para la vista actual (sin repetir los ya cargados).
  async function ensureData(modules, options) {
    if (!profile || !profile.active) return;
    const taskId = options && options.taskId ? String(options.taskId) : null;
    const generation = dataGeneration;
    const names = normalizeDataModules(modules);
    const missing = names.filter(function (name) {
      if (name === 'taskDetail') return !taskDetailReady(taskId);
      return dataLoaded[name] !== true;
    });
    if (!missing.length) return;
    if (missing.indexOf('core') !== -1) await loadModule('core');
    if (generation !== dataGeneration || !profile || !profile.active) return;
    const rest = missing.filter(function (name) { return name !== 'core'; });
    if (rest.length) await Promise.all(rest.map(function (name) {
      return loadModule(name, name === 'taskDetail' ? taskId : undefined, options && options.isTaskDetailCurrent);
    }));
    if (generation !== dataGeneration || !profile || !profile.active) return;
    ready = true;
    await flushLibraryCleanupQueue();
  }

  // Refresca la verificación de sesión y solo los módulos de la vista activa.
  async function refreshData(modules, options) {
    if (!session) return { status: 'anon' };
    try {
      let generation = dataGeneration;
      const before = signature();
      const previous = profile;
      // La lista de perfiles ya incluye el perfil propio activo (RLS: id = auth.uid()).
      await loadModule('core');
      if (!session) return { status: 'anon' };
      if (generation !== dataGeneration) return { status: 'error', error: 'La sesión cambió durante la actualización.' };
      const freshProfile = profiles.find(function (entry) { return entry.id === session.user.id; }) || null;
      if (!freshProfile) {
        const access = await fetchAccessState();
        if (!session) return { status: 'anon' };
        if (generation !== dataGeneration) return { status: 'error', error: 'La sesión cambió durante la actualización.' };
        if (access && access.active === false) {
          clearData();
          profile = pendingProfile(access);
          return { status: 'pending', profile: profile };
        }
        return { status: 'error', error: 'No se encontró tu perfil.' };
      }
      const accessChanged = !previous || previous.id !== freshProfile.id ||
        previous.role !== freshProfile.role || previous.isSuperAdmin !== freshProfile.isSuperAdmin ||
        previous.department !== freshProfile.department || previous.active !== freshProfile.active;
      profile = freshProfile;
      if (!profile.active) {
        clearData();
        return { status: 'pending', profile: profile };
      }
      if (accessChanged) {
        clearData();
        generation = dataGeneration;
      }

      const taskId = options && options.taskId ? String(options.taskId) : null;
      const names = normalizeDataModules(modules);
      const rest = names.filter(function (name) { return name !== 'core'; });
      if (rest.length) await Promise.all(rest.map(function (name) {
        return loadModule(name, name === 'taskDetail' ? taskId : undefined, options && options.isTaskDetailCurrent);
      }));
      if (!session) return { status: 'anon' };
      if (generation !== dataGeneration) return { status: 'error', error: 'La sesión cambió durante la actualización.' };
      ready = true;
      await flushLibraryCleanupQueue();
      if (!session) return { status: 'anon' };
      if (generation !== dataGeneration) return { status: 'error', error: 'La sesión cambió durante la actualización.' };

      const after = signature();
      if (!profile.active) return { status: 'pending', profile: profile };
      return { status: 'ready', changed: accessChanged || before !== after };
    } catch (error) {
      return { status: 'error', error: friendlyError(error) };
    }
  }

  async function hydrateAttachmentUrls(entries) {
    const pending = entries.filter(function (entry) {
      return !entry.signedUrl || !entry.signedUrlExpiresAt || entry.signedUrlExpiresAt < Date.now() + 300000;
    });
    if (!pending.length) return;
    try {
      const result = await client.storage
        .from(ATTACHMENT_BUCKET)
        .createSignedUrls(pending.map(function (entry) { return entry.storagePath; }), 3600);
      if (result.error) return;
      const byPath = {};
      (result.data || []).forEach(function (item) {
        if (item && item.signedUrl) byPath[item.path] = item.signedUrl;
      });
      const expiresAt = Date.now() + 3600 * 1000;
      pending.forEach(function (entry) {
        if (byPath[entry.storagePath]) {
          entry.signedUrl = byPath[entry.storagePath];
          entry.signedUrlExpiresAt = expiresAt;
        }
      });
    } catch (error) {
      /* Si el bucket aún no existe, la app sigue funcionando sin miniaturas. */
    }
  }

  async function hydrateAvatarUrls() {
    const allProfiles = profiles.concat(privateSpaceProfiles, taskProfiles);
    const paths = [];
    allProfiles.forEach(function (p) {
      if (p.avatarPath && !p.avatarUrl && paths.indexOf(p.avatarPath) === -1) paths.push(p.avatarPath);
    });
    if (!paths.length) return;
    try {
      const result = await client.storage
        .from(AVATAR_BUCKET)
        .createSignedUrls(paths, AVATAR_URL_TTL);
      if (result.error) return;
      const byPath = {};
      (result.data || []).forEach(function (item) {
        if (item && item.signedUrl) byPath[item.path] = item.signedUrl;
      });
      allProfiles.forEach(function (p) {
        if (p.avatarPath && byPath[p.avatarPath]) p.avatarUrl = byPath[p.avatarPath];
      });
    } catch (error) {
      /* Si el bucket aún no existe, quedan los avatares de iniciales. */
    }
  }

  async function hydratePrivateSpaceImageUrls() {
    const pending = privateSpaceImages.filter(function (entry) {
      return !entry.signedUrl || !entry.signedUrlExpiresAt || entry.signedUrlExpiresAt < Date.now() + 300000;
    });
    if (!pending.length) return;
    try {
      const result = await client.storage
        .from(PRIVATE_SPACE_IMAGE_BUCKET)
        .createSignedUrls(pending.map(function (entry) { return entry.storagePath; }), PRIVATE_SPACE_IMAGE_URL_TTL);
      if (result.error) return;
      const byPath = {};
      (result.data || []).forEach(function (item) {
        if (item && item.signedUrl) byPath[item.path] = item.signedUrl;
      });
      const expiresAt = Date.now() + PRIVATE_SPACE_IMAGE_URL_TTL * 1000;
      pending.forEach(function (entry) {
        if (byPath[entry.storagePath]) {
          entry.signedUrl = byPath[entry.storagePath];
          entry.signedUrlExpiresAt = expiresAt;
        }
      });
    } catch (error) {
      /* Si el bucket aún no existe, la app sigue funcionando sin miniaturas. */
    }
  }

  function signature() {
    return JSON.stringify({
      profiles: profiles.map(function (profile) {
        const copy = Object.assign({}, profile);
        delete copy.avatarUrl;
        return copy;
      }),
      tasks: tasks,
      comments: comments,
      resources: resources,
      resourceFavorites: resourceFavorites.slice().sort(),
      taskHistory: taskHistory,
      attachments: attachments.map(function (entry) {
        const copy = Object.assign({}, entry);
        delete copy.signedUrl;
        delete copy.signedUrlExpiresAt;
        return copy;
      }),
      privateSpaceEntries: privateSpaceEntries,
      privateSpaceImages: privateSpaceImages.map(function (entry) {
        const copy = Object.assign({}, entry);
        delete copy.signedUrl;
        delete copy.signedUrlExpiresAt;
        return copy;
      }),
      privateSpaceReplies: privateSpaceReplies,
      privateSpaceProfiles: privateSpaceProfiles.map(function (profile) {
        const copy = Object.assign({}, profile);
        delete copy.avatarUrl;
        return copy;
      }),
      taskProfiles: taskProfiles.map(function (profile) {
        const copy = Object.assign({}, profile);
        delete copy.avatarUrl;
        return copy;
      }),
      libraryCategories: libraryCategories,
      libraryFolders: libraryFolders,
      libraryDocuments: libraryDocuments,
      libraryVersions: libraryVersions
    });
  }

  async function init() {
    try {
      const result = await client.auth.getSession();
      if (result.error) fail(result.error);
      session = result.data ? result.data.session : null;
      if (!session) return { status: 'anon' };

      profile = await fetchProfileWithRetry(session.user.id);
      if (!profile) {
        const pending = await resolvePendingProfile();
        if (pending) return { status: 'pending', profile: pending };
        return {
          status: 'error',
          message: 'Tu cuenta existe, pero no tiene un perfil en el portal. Pide al administrador que revise la base de datos.'
        };
      }
      if (!profile.active) {
        const pending = await resolvePendingProfile();
        if (pending) return { status: 'pending', profile: pending };
        return { status: 'error', message: 'No se pudo comprobar el estado de tu cuenta.' };
      }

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
        const access = await fetchAccessState();
        if (access && access.active === false) {
          clearData();
          profile = pendingProfile(access);
          return { status: 'pending', profile: profile };
        }
        await logout();
        return { status: 'error', error: 'Tu cuenta no tiene perfil en el portal. Contacta al administrador.' };
      }
      if (!profile.active) {
        clearData();
        return { status: 'pending', profile: profile };
      }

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

      // La cuenta de Auth ya se creó. Si el perfil aún no es visible
      // (RLS lo oculta hasta activarlo) o está inactivo, no es un error
      // de registro: se cierra la sesión y se muestra la confirmación.
      let access = null;
      try {
        access = await fetchAccessState();
      } catch (error) {
        access = null;
      }

      if (access && access.active === false) {
        const pending = pendingProfile(access);
        await logout();
        return { status: 'created', email: cleanEmail, profile: pending };
      }

      profile = await fetchProfileWithRetry(session.user.id);
      if (!profile) {
        await logout();
        return { status: 'created', email: cleanEmail, profile: null };
      }
      if (!profile.active) {
        const pending = pendingProfile(profile);
        await logout();
        return { status: 'created', email: cleanEmail, profile: pending };
      }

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
    clearData();
    return { ok: true };
  }

  async function retryPending() {
    try {
      if (!session) return { status: 'anon' };
      profile = await fetchProfileWithRetry(session.user.id);
      if (!profile) {
        const access = await fetchAccessState();
        if (access && access.active === false) {
          clearData();
          profile = pendingProfile(access);
          return { status: 'pending', profile: profile };
        }
        return { status: 'error', error: 'No se encontró tu perfil.' };
      }
      if (!profile.active) {
        clearData();
        return { status: 'pending', profile: profile };
      }
      return { status: 'ready', profile: profile };
    } catch (error) {
      return { status: 'error', error: friendlyError(error) };
    }
  }

  async function createTask(fields, userId) {
    const title = String(fields.title || '').trim();
    if (!title) throw new Error('El título de la tarea es obligatorio.');
    const status = STATUSES.some(function (s) { return s.id === fields.status; }) ? fields.status : 'todo';
    const priority = PRIORITIES.some(function (p) { return p.id === fields.priority; }) ? fields.priority : 'medium';

    const authResult = await client.auth.getUser();
    if (authResult.error || !authResult.data || !authResult.data.user) {
      throw new Error('Tu sesión expiró. Vuelve a iniciar sesión.');
    }
    const authUserId = authResult.data.user.id;

    const assigneeIds = (Array.isArray(fields.assigneeIds) ? fields.assigneeIds : (fields.assigneeId ? [fields.assigneeId] : []))
      .filter(Boolean);
    const primaryAssignee = assigneeIds[0] || null;
    const assignee = primaryAssignee ? getUser(primaryAssignee) : null;
    const requestedDepartment = fields.department === 'hr' ? 'hr' : fields.department === 'it' ? 'it' : 'general';
    const department = fields.department
      ? requestedDepartment
      : (assignee ? assignee.department : (profile ? profile.department : 'general'));

    const row = {
      title: title.slice(0, 200),
      description: String(fields.description || '').trim().slice(0, 8000),
      status: status,
      priority: priority,
      department: department,
      assignee_id: primaryAssignee,
      assignee_ids: assigneeIds,
      created_by: authUserId,
      due_date: fields.dueDate || null,
      completed_at: status === 'done' ? new Date().toISOString() : null
    };

    const data = await restFetch('tasks?select=*', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Prefer': 'return=representation',
        'Accept': 'application/vnd.pgrst.object+json'
      },
      body: JSON.stringify(row)
    });
    const task = mapTask(Array.isArray(data) ? data[0] : data);
    task.comments = [];
    tasks.push(task);
    await fetchTaskHistory(task.id);
    return task;
  }

  async function updateTask(id, patch) {
    let existing = tasks.find(function (t) { return t.id === id; });
    if (!existing && dataLoaded.tasks !== true) {
      await ensureData(['tasks']);
      existing = tasks.find(function (t) { return t.id === id; });
    }
    if (!existing) throw new Error('Tarea no encontrada.');

    const payload = {};
    if (patch.title !== undefined) {
      const title = String(patch.title).trim();
      if (!title) throw new Error('El título de la tarea es obligatorio.');
      payload.title = title.slice(0, 200);
    }
    if (patch.description !== undefined) payload.description = String(patch.description || '').trim().slice(0, 8000);
    if (patch.priority !== undefined && PRIORITIES.some(function (p) { return p.id === patch.priority; })) payload.priority = patch.priority;
    const currentAssigneeIds = Array.isArray(existing.assigneeIds)
      ? existing.assigneeIds
      : (existing.assigneeId ? [existing.assigneeId] : []);
    let nextAssigneeIds = Array.isArray(patch.assigneeIds)
      ? patch.assigneeIds
      : (patch.assigneeId !== undefined
        ? (patch.assigneeId ? [patch.assigneeId] : [])
        : currentAssigneeIds);
    nextAssigneeIds = nextAssigneeIds.filter(Boolean);
    const hasDepartment = patch.department !== undefined;

    if (hasDepartment) {
      payload.department = patch.department === 'hr' ? 'hr' : patch.department === 'it' ? 'it' : 'general';
      if (patch.assigneeIds === undefined && patch.assigneeId === undefined) {
        nextAssigneeIds = nextAssigneeIds.filter(function (assigneeId) {
          const user = getUser(assigneeId);
          return user && user.department === payload.department;
        });
      }
    }

    const assigneesChanged = !(nextAssigneeIds.length === currentAssigneeIds.length &&
      nextAssigneeIds.every(function (assigneeId) { return currentAssigneeIds.indexOf(assigneeId) !== -1; }));

    if ((patch.assigneeIds !== undefined || patch.assigneeId !== undefined || hasDepartment) && assigneesChanged) {
      payload.assignee_ids = nextAssigneeIds;
      payload.assignee_id = nextAssigneeIds[0] || null;
    }

    if (!hasDepartment && assigneesChanged && nextAssigneeIds.length) {
      const departments = nextAssigneeIds.map(function (assigneeId) {
        const user = getUser(assigneeId);
        return user ? user.department : '';
      }).filter(Boolean);
      if (departments.length === nextAssigneeIds.length && departments.every(function (department) { return department === departments[0]; })) {
        payload.department = departments[0];
      }
    }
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
    await fetchTaskHistory(id);
    return updated;
  }

  async function deleteTask(id) {
    let files = [];
    try {
      // Los adjuntos pueden ser de otra tarea: se consultan los de esta tarea.
      const result = await client.from('task_attachments').select('*').eq('task_id', id);
      if (!result.error) files = (result.data || []).map(mapAttachment);
    } catch (error) {
      /* La limpieza de Storage es best-effort. */
    }
    if (files.length) {
      try {
        // Una sola llamada por lote en lugar de una por archivo.
        await client.storage.from(ATTACHMENT_BUCKET).remove(files.map(function (file) { return file.storagePath; }));
      } catch (error) {
        /* Archivo huérfano: se limpia en Supabase. */
      }
    }

    const result = await client.from('tasks').delete().eq('id', id);
    if (result.error) fail(result.error);
    tasks = tasks.filter(function (t) { return t.id !== id; });
    comments = comments.filter(function (c) { return c.taskId !== id; });
    taskHistory = taskHistory.filter(function (entry) { return entry.taskId !== id; });
    attachments = attachments.filter(function (entry) { return entry.taskId !== id; });
  }

  function requireOwner(authorId) {
    if (!profile || !profile.id || authorId !== profile.id) throw new Error('Solo puedes eliminar tu propio contenido.');
    return profile.id;
  }

  async function deleteOwned(query, column, owner) {
    requireOwner(owner);
    const result = await query.eq(column, owner).select('id').maybeSingle();
    if (result.error) fail(result.error);
    if (!result.data) throw new Error('No se pudo eliminar. Comprueba los permisos y si hay respuestas o fotos de otra persona.');
    requireOwner(owner);
  }

  async function deleteComment(taskId, id) {
    const task = getTask(taskId);
    const comment = task && task.comments.find(function (item) { return item.id === id; });
    const owner = requireOwner(comment && comment.userId);
    await deleteOwned(client.from('comments').delete().eq('id', id).eq('task_id', taskId), 'user_id', owner);
    comments = comments.filter(function (item) { return item.id !== id; });
    const current = getTask(taskId);
    if (current) current.comments = current.comments.filter(function (item) { return item.id !== id; });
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
      if (!profile || !profile.isSuperAdmin) throw new Error('Solo un administrador general puede cambiar roles.');
      payload.role = patch.role === 'admin' ? 'admin' : 'member';
    }
    if (patch.isSuperAdmin !== undefined) {
      if (!profile || !profile.isSuperAdmin) throw new Error('Solo un administrador general puede cambiar el nivel de administración.');
      payload.is_super_admin = !!patch.isSuperAdmin;
    }
    if (patch.active !== undefined) {
      const nextActive = !!patch.active;
      if (nextActive && !target.active) {
        if (!profile || !profile.isSuperAdmin) {
          throw new Error('Solo un administrador general puede aprobar cuentas pendientes.');
        }
        if (patch.role === undefined || patch.department === undefined || patch.isSuperAdmin !== false) {
          throw new Error('La aprobación requiere área, rol y nivel de administración.');
        }
      }
      const canToggle = profile && (
        profile.isSuperAdmin ||
        (profile.role === 'admin' && target.department === profile.department)
      );
      if (!canToggle) throw new Error('No puedes activar o desactivar cuentas de otra área.');
      payload.active = nextActive;
    }
    if (patch.department !== undefined) {
      if (!profile || !profile.isSuperAdmin) throw new Error('Solo un administrador general puede cambiar el área.');
      const department = String(patch.department);
      if (['general', 'it', 'hr'].indexOf(department) === -1) {
        throw new Error('Selecciona un área válida.');
      }
      payload.department = department;
    }

    if (!Object.keys(payload).length) return target;

    const result = await client.from('profiles').update(payload).eq('id', id).select().single();
    if (result.error) fail(result.error);
    return replaceProfile(mapProfile(result.data));
  }

  async function updatePreferences(patch) {
    if (!profile) throw new Error('No hay una sesión activa.');
    const current = profile.preferences && typeof profile.preferences === 'object' ? profile.preferences : {};
    const next = Object.assign({}, current);

    if (patch.theme !== undefined) {
      if (['light', 'dark', 'system'].indexOf(patch.theme) === -1) throw new Error('Tema no válido.');
      next.theme = patch.theme;
    }
    if (patch.density !== undefined) {
      if (['comfortable', 'compact'].indexOf(patch.density) === -1) throw new Error('Densidad no válida.');
      next.density = patch.density;
    }
    if (patch.sidebar !== undefined) {
      if (['expanded', 'compact'].indexOf(patch.sidebar) === -1) throw new Error('Barra lateral no válida.');
      next.sidebar = patch.sidebar;
    }
    if (patch.defaultView !== undefined) {
      if (['dashboard', 'board', 'tasks', 'resources'].indexOf(patch.defaultView) === -1) throw new Error('Vista inicial no válida.');
      next.defaultView = patch.defaultView;
    }
    if (patch.palette !== undefined) {
      const palette = String(patch.palette);
      if (!/^[a-z0-9_-]{1,20}$/i.test(palette)) throw new Error('Paleta de colores no válida.');
      next.palette = palette;
    }
    if (patch.primary !== undefined) {
      const primary = String(patch.primary);
      if (!/^#[0-9a-f]{6}$/i.test(primary)) throw new Error('Color principal no válido.');
      next.primary = primary.toLowerCase();
    }
    if (patch.accent !== undefined) {
      const accent = String(patch.accent);
      if (!/^#[0-9a-f]{6}$/i.test(accent)) throw new Error('Color de acento no válido.');
      next.accent = accent.toLowerCase();
    }

    const result = await client
      .from('profiles')
      .update({ preferences: next })
      .eq('id', profile.id)
      .select()
      .single();
    if (result.error) fail(result.error);
    return replaceProfile(mapProfile(result.data));
  }

  async function approveUser(id, options) {
    if (!profile || !profile.isSuperAdmin) {
      throw new Error('Solo un administrador general puede aprobar cuentas.');
    }
    const target = profiles.find(function (p) { return p.id === id; });
    if (!target) throw new Error('Usuario no encontrado.');
    if (target.active) throw new Error('La cuenta ya está activa.');
    if (target.role === 'admin' && target.isSuperAdmin) {
      throw new Error('No puedes aprobar una cuenta de administrador general.');
    }

    const department = options && options.department;
    const role = options && options.role;
    if (['general', 'it', 'hr'].indexOf(String(department)) === -1) {
      throw new Error('Selecciona un área válida.');
    }
    if (role !== 'member' && role !== 'admin_area') {
      throw new Error('Selecciona un rol válido.');
    }

    return updateUser(id, {
      role: role === 'admin_area' ? 'admin' : 'member',
      isSuperAdmin: false,
      department: String(department),
      active: true
    });
  }

  async function setUserActive(id, active) {
    const target = profiles.find(function (p) { return p.id === id; });
    if (active && target && !target.active) {
      throw new Error('Usa el flujo de aprobación para activar una cuenta pendiente.');
    }
    return updateUser(id, { active: !!active });
  }

  async function deleteUser(id) {
    if (!profile || !profile.isSuperAdmin) throw new Error('Solo un administrador general puede eliminar usuarios.');
    if (id === profile.id) throw new Error('No puedes eliminar tu propia cuenta.');
    const result = await client.rpc('admin_delete_user', { target_id: id });
    if (result.error) fail(result.error);
    profiles = profiles.filter(function (p) { return p.id !== id; });
    tasks.forEach(function (task) {
      if (task.assigneeIds && task.assigneeIds.indexOf(id) !== -1) {
        task.assigneeIds = task.assigneeIds.filter(function (assigneeId) { return assigneeId !== id; });
        task.assigneeId = task.assigneeIds[0] || null;
      }
      if (task.createdBy === id) task.createdBy = null;
    });
    comments.forEach(function (comment) {
      if (comment.userId === id) comment.userId = null;
    });
    attachments.forEach(function (attachment) {
      if (attachment.uploadedBy === id) attachment.uploadedBy = null;
    });
    return true;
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

  function resizeAvatar(file) {
    return new Promise(function (resolve, reject) {
      if (!file) return reject(new Error('Selecciona una imagen.'));
      if (!/^image\/(png|jpeg|webp)$/i.test(file.type || '')) {
        return reject(new Error('Usa una imagen PNG, JPG o WebP.'));
      }
      if (file.size > MAX_AVATAR_SIZE) {
        return reject(new Error('La imagen no puede superar 8 MB.'));
      }

      const objectUrl = URL.createObjectURL(file);
      const image = new Image();
      image.onload = function () {
        try {
          const side = Math.min(image.width, image.height);
          if (!side) throw new Error('La imagen no es válida.');
          const canvas = document.createElement('canvas');
          canvas.width = AVATAR_SIZE;
          canvas.height = AVATAR_SIZE;
          const context = canvas.getContext('2d');
          if (!context) throw new Error('No se pudo procesar la imagen.');
          context.drawImage(
            image,
            (image.width - side) / 2,
            (image.height - side) / 2,
            side,
            side,
            0,
            0,
            AVATAR_SIZE,
            AVATAR_SIZE
          );
          canvas.toBlob(function (blob) {
            URL.revokeObjectURL(objectUrl);
            if (!blob) return reject(new Error('No se pudo procesar la imagen.'));
            resolve(blob);
          }, 'image/webp', 0.86);
        } catch (error) {
          URL.revokeObjectURL(objectUrl);
          reject(error);
        }
      };
      image.onerror = function () {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('No se pudo leer la imagen.'));
      };
      image.src = objectUrl;
    });
  }

  async function uploadAvatar(file) {
    if (!profile) throw new Error('No hay una sesión activa.');
    const blob = await resizeAvatar(file);
    const path = profile.id + '/avatar';

    const upload = await client.storage
      .from(AVATAR_BUCKET)
      .upload(path, blob, {
        upsert: true,
        contentType: blob.type || 'image/webp',
        cacheControl: '3600'
      });
    if (upload.error) fail(upload.error);

    const result = await client
      .from('profiles')
      .update({ avatar_path: path })
      .eq('id', profile.id)
      .select()
      .single();
    if (result.error) fail(result.error);

    const updated = mapProfile(result.data);
    const signed = await client.storage.from(AVATAR_BUCKET).createSignedUrl(path, AVATAR_URL_TTL);
    if (!signed.error && signed.data) updated.avatarUrl = signed.data.signedUrl;
    return replaceProfile(updated);
  }

  async function removeAvatar() {
    if (!profile) throw new Error('No hay una sesión activa.');
    const path = profile.avatarPath;

    if (path) {
      const removed = await client.storage.from(AVATAR_BUCKET).remove([path]);
      // Si el archivo ya no existe, igualmente limpiamos la referencia.
      if (removed.error && !/not found/i.test(String(removed.error.message || ''))) {
        fail(removed.error);
      }
    }

    const result = await client
      .from('profiles')
      .update({ avatar_path: '' })
      .eq('id', profile.id)
      .select()
      .single();
    if (result.error) fail(result.error);

    const updated = mapProfile(result.data);
    updated.avatarUrl = '';
    return replaceProfile(updated);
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

  function getPrivateSpaceUser(id) {
    return privateSpaceProfiles.find(function (p) { return p.id === id; }) || null;
  }

  function getTaskUser(id) {
    return taskProfiles.find(function (p) { return p.id === id; }) || null;
  }

  // Contact-card data is refreshed on demand under existing profile RLS.
  async function getProfilePreview(id) {
    if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||id.length!==36)
      throw new Error('Perfil no disponible.');
    const actor=notificationActor();
    function guard(){if(notificationActor()!==actor||!session||session.user.id!==actor)throw new Error('Sesión cambió.');}
    guard();
    const contact=await client.from('profiles').select('id,name,email,department,active,avatar_path,color').eq('id',id).maybeSingle();
    guard();
    if(contact.error)fail(contact.error);
    let row=contact.data,full=!!row;
    if(!row){
      // For a visible cross-area task, use only the already-authorized minimal projection.
      const minimal=await client.rpc('get_visible_task_profiles');
      guard();
      if(minimal.error)fail(minimal.error);
      row=(minimal.data||[]).find(p=>p.id===id);
    }
    if(!row||row.id!==id||typeof row.name!=='string'||!row.name.trim()||(full&&row.active!==true))return null;
    const cached=getUser(id)||getTaskUser(id);
    return {
      id:row.id,name:row.name,active:true,
      email:full&&typeof row.email==='string'?row.email:'',
      department:full&&['general','it','hr'].includes(row.department)?row.department:null,
      avatarUrl:cached&&cached.avatarPath===row.avatar_path?cached.avatarUrl:'',
      color:/^#[0-9a-fA-F]{6}$/.test(row.color||'')?row.color:'#0066f9'
    };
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

  function getResourceFavorites() {
    return resourceFavorites;
  }

  function isResourceFavorite(id) {
    return resourceFavorites.indexOf(id) !== -1;
  }

  async function toggleResourceFavorite(id) {
    if (!profile) throw new Error('No hay una sesión activa.');
    if (!getResource(id)) throw new Error('Recurso no encontrado.');

    const index = resourceFavorites.indexOf(id);
    if (index !== -1) {
      const result = await client
        .from('resource_favorites')
        .delete()
        .eq('user_id', profile.id)
        .eq('resource_id', id);
      if (result.error) fail(result.error);
      resourceFavorites.splice(index, 1);
      return false;
    }

    const result = await client
      .from('resource_favorites')
      .insert({ user_id: profile.id, resource_id: id });
    if (result.error) fail(result.error);
    resourceFavorites.push(id);
    return true;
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
    const duplicate = resources.find(function (r) { return String(r.url).toLowerCase() === url.toLowerCase(); });
    if (duplicate) throw new Error('Ya existe un recurso con esa URL. Edita el recurso existente.');
    const description = String(fields.description || '').trim().slice(0, 500);
    const category = (String(fields.category || '').trim() || 'General').slice(0, 40);
    const audience = fields.audience === 'hr' ? 'hr' : fields.audience === 'both' ? 'both' : fields.audience === 'it' ? 'it' : fields.audience === 'everyone' ? 'everyone' : 'all';

    const result = await client
      .from('resources')
      .insert({ title: title.slice(0, 120), url: url, description: description, category: category, audience: audience, created_by: profile.id })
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
    if (fields.url !== undefined) {
      const url = normalizeUrl(fields.url);
      const duplicate = resources.find(function (r) { return r.id !== id && String(r.url).toLowerCase() === url.toLowerCase(); });
      if (duplicate) throw new Error('Ya existe un recurso con esa URL. Edita el recurso existente.');
      payload.url = url;
    }
    if (fields.description !== undefined) payload.description = String(fields.description || '').trim().slice(0, 500);
    if (fields.category !== undefined) payload.category = (String(fields.category || '').trim() || 'General').slice(0, 40);
    if (fields.audience !== undefined) payload.audience = fields.audience === 'hr' ? 'hr' : fields.audience === 'both' ? 'both' : fields.audience === 'it' ? 'it' : fields.audience === 'everyone' ? 'everyone' : 'all';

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

  function sortPrivateSpaceEntries() {
    privateSpaceEntries.sort(function (a, b) {
      return String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt));
    });
  }

  function getPrivateSpaceEntries() {
    return privateSpaceEntries;
  }

  function getPrivateSpaceEntry(id) {
    return privateSpaceEntries.find(function (entry) { return entry.id === id; }) || null;
  }

  async function createPrivateSpaceEntry(fields) {
    if (!profile) throw new Error('No hay una sesión activa.');
    const title = String(fields.title || '').trim();
    if (!title) throw new Error('El título de la entrada es obligatorio.');
    const body = String(fields.body || '').trim();
    const entryType = normalizePrivateSpaceEntryType(fields.entryType);

    const result = await client
      .from('private_space_entries')
      .insert({
        author_id: profile.id,
        entry_type: entryType,
        title: title.slice(0, 160),
        body: body.slice(0, 20000)
      })
      .select()
      .single();
    if (result.error) fail(result.error);

    const entry = mapPrivateSpaceEntry(result.data);
    privateSpaceEntries.push(entry);
    sortPrivateSpaceEntries();
    return entry;
  }

  function requireEditOwner(item) {
    if (!profile || !profile.active || !profile.id || !item || item.authorId !== profile.id) {
      throw new Error('Solo puedes editar tu propio contenido.');
    }
    return profile.id;
  }

  async function updatePrivateSpaceEntry(id, fields) {
    const existing = getPrivateSpaceEntry(id);
    if (!existing) throw new Error('Entrada no encontrada.');
    const owner = requireEditOwner(existing);

    const payload = {};
    if (fields.entryType !== undefined) payload.entry_type = normalizePrivateSpaceEntryType(fields.entryType);
    if (fields.title !== undefined) {
      const title = String(fields.title).trim();
      if (!title) throw new Error('El título de la entrada es obligatorio.');
      payload.title = title.slice(0, 160);
    }
    if (fields.body !== undefined) payload.body = String(fields.body || '').trim().slice(0, 20000);

    if (!Object.keys(payload).length) return existing;

    const result = await client
      .from('private_space_entries')
      .update(payload)
      .eq('id', id)
      .eq('author_id', owner)
      .select()
      .single();
    if (result.error) fail(result.error);

    const updated = mapPrivateSpaceEntry(result.data);
    requireEditOwner(updated);
    const index = privateSpaceEntries.findIndex(function (entry) { return entry.id === id; });
    if (index !== -1) privateSpaceEntries[index] = updated;
    sortPrivateSpaceEntries();
    return updated;
  }

  async function deletePrivateSpaceEntry(id) {
    const entry = getPrivateSpaceEntry(id);
    const owner = requireOwner(entry && entry.authorId);
    // Se consulta Storage desde la base y no solo desde la copia local:
    // asi se limpian tambien fotos que no se hayan refrescado en pantalla.
    const images = await client
      .from('private_space_images')
      .select('storage_path')
      .eq('entry_id', id);

    if (images.error && images.error.code !== 'PGRST205') fail(images.error);

    // RLS may reject a cascade. Keep the photos intact until the row is deleted.
    await deleteOwned(client.from('private_space_entries').delete().eq('id', id), 'author_id', owner);
    privateSpaceEntries = privateSpaceEntries.filter(function (entry) { return entry.id !== id; });
    privateSpaceImages = privateSpaceImages.filter(function (entry) { return entry.entryId !== id; });
    privateSpaceReplies = privateSpaceReplies.filter(function (reply) { return reply.entryId !== id; });
    privateSpaceReactions = privateSpaceReactions.filter(function (reaction) { return reaction.entryId !== id; });
    try {
      await removePrivateSpaceImageObjects((images.data || []).map(function (image) { return image.storage_path; }));
      return true;
    } catch (_) { return false; }
  }

  function getPrivateSpaceReplies(entryId) {
    return privateSpaceReplies
      .filter(function (reply) { return reply.entryId === entryId; })
      .slice()
      .sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)); });
  }

  function getPrivateSpaceReply(id) {
    return privateSpaceReplies.find(function (reply) { return reply.id === id; }) || null;
  }

  async function createPrivateSpaceReply(entryId, body) {
    if (!profile) throw new Error('No hay una sesión activa.');
    if (!getPrivateSpaceEntry(entryId)) throw new Error('Entrada no encontrada.');
    const text = String(body || '').trim();
    if (!text) throw new Error('Escribe una respuesta antes de enviarla.');

    const result = await client
      .from('private_space_replies')
      .insert({
        entry_id: entryId,
        author_id: profile.id,
        body: text.slice(0, 4000)
      })
      .select()
      .single();
    if (result.error) fail(result.error);

    const reply = mapPrivateSpaceReply(result.data);
    privateSpaceReplies.push(reply);
    return reply;
  }

  async function updatePrivateSpaceReply(id, body) {
    const existing = getPrivateSpaceReply(id);
    if (!existing) throw new Error('Respuesta no encontrada.');
    const owner = requireEditOwner(existing);
    const text = String(body || '').trim();
    if (!text) throw new Error('Escribe una respuesta antes de guardarla.');

    const result = await client
      .from('private_space_replies')
      .update({ body: text.slice(0, 4000) })
      .eq('id', id)
      .eq('author_id', owner)
      .select()
      .single();
    if (result.error) fail(result.error);

    const updated = mapPrivateSpaceReply(result.data);
    requireEditOwner(updated);
    const index = privateSpaceReplies.findIndex(function (reply) { return reply.id === id; });
    if (index !== -1) privateSpaceReplies[index] = updated;
    return updated;
  }

  async function deletePrivateSpaceReply(id) {
    const reply = getPrivateSpaceReply(id);
    const owner = requireOwner(reply && reply.authorId);
    await deleteOwned(client.from('private_space_replies').delete().eq('id', id), 'author_id', owner);
    privateSpaceReplies = privateSpaceReplies.filter(function (reply) { return reply.id !== id; });
  }

  function getPrivateSpaceReactions(entryId) {
    return privateSpaceReactions.filter(function (reaction) { return reaction.entryId === entryId; });
  }

  function hasPrivateSpaceReaction(entryId, userId) {
    return privateSpaceReactions.some(function (reaction) {
      return reaction.entryId === entryId && reaction.userId === userId;
    });
  }

  async function refreshPrivateSpaceReactions(entryId) {
    const result = await client.from('private_space_reactions').select('*').eq('entry_id', entryId);
    // Si la relectura falla no se puede confirmar el estado real: el error se
    // propaga y la caché local queda intacta.
    if (result.error) fail(result.error);
    const rows = (result.data || []).map(mapPrivateSpaceReaction);
    privateSpaceReactions = privateSpaceReactions
      .filter(function (reaction) { return reaction.entryId !== entryId; })
      .concat(rows);
  }

  async function togglePrivateSpaceReaction(entryId) {
    if (!profile) throw new Error('No hay una sesión activa.');
    if (!getPrivateSpaceEntry(entryId)) throw new Error('Entrada no encontrada.');

    const userId = profile.id;
    const mine = privateSpaceReactions.find(function (reaction) {
      return reaction.entryId === entryId && reaction.userId === userId;
    });

    if (mine) {
      const result = await client.from('private_space_reactions').delete().eq('id', mine.id).select();
      if (result.error) fail(result.error);
      if (!result.data || !result.data.length) {
        // Otra pestaña pudo borrar y volver a crear la reacción: se relee el
        // estado real antes de tocar la caché local.
        await refreshPrivateSpaceReactions(entryId);
      } else {
        privateSpaceReactions = privateSpaceReactions.filter(function (reaction) { return reaction.id !== mine.id; });
      }
    } else {
      const result = await client
        .from('private_space_reactions')
        .insert({ entry_id: entryId, user_id: userId, kind: 'heart' })
        .select()
        .single();
      if (result.error && result.error.code === '23505') {
        // La clave única (entry_id, user_id) confirma que otra pestaña ya
        // reaccionó: se relee la fila en lugar de inventar el estado.
        await refreshPrivateSpaceReactions(entryId);
      } else if (result.error) {
        fail(result.error);
      } else if (result.data) {
        privateSpaceReactions.push(mapPrivateSpaceReaction(result.data));
      }
    }

    return {
      entryId: entryId,
      reacted: hasPrivateSpaceReaction(entryId, userId),
      count: getPrivateSpaceReactions(entryId).length
    };
  }

  function getPrivateSpaceImages(entryId) {
    return privateSpaceImages
      .filter(function (entry) { return entry.entryId === entryId; })
      .slice()
      .sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)); });
  }

  function getPrivateSpaceImage(id) {
    return privateSpaceImages.find(function (entry) { return entry.id === id; }) || null;
  }

  function newPrivateSpaceImageId() {
    try { return crypto.randomUUID(); } catch (error) {
      return 'img_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    }
  }

  function isPrivateSpaceStorageNotFound(error) {
    if (!error) return false;
    const message = String(error.message || error.error || error || '');
    if (/bucket\s+not\s+found/i.test(message)) return false;
    if (String(error.statusCode || error.status || '') === '404') return true;
    return /object\s+not\s+found|resource.*not\s+found|not_found|404/i.test(message);
  }

  async function removePrivateSpaceImageObjects(paths) {
    const list = (paths || []).filter(Boolean);

    for (const path of list) {
      const result = await client.storage
        .from(PRIVATE_SPACE_IMAGE_BUCKET)
        .remove([path]);

      if (result.error && !isPrivateSpaceStorageNotFound(result.error)) {
        fail(result.error);
      }
    }
  }

  function resizePrivateSpaceImage(file, specialPng) {
    return new Promise(function (resolve, reject) {
      if (!file) return reject(new Error('Selecciona una foto.'));
      const mime = String(file.type || '').toLowerCase();
      const allowed = /^image\/(png|jpeg|webp)$/i.test(mime) || (specialPng && (mime === 'image/jpg' || ((!mime || mime === 'application/octet-stream') && /\.(png|jpe?g|webp)$/i.test(file.name || ''))));
      if (!allowed) {
        return reject(new Error('Usa una foto PNG, JPG, JPEG o WebP.'));
      }
      if (file.size > MAX_PRIVATE_SPACE_IMAGE_SIZE) {
        return reject(new Error('Cada foto puede pesar hasta 8 MB.'));
      }

      const objectUrl = URL.createObjectURL(file);
      const image = new Image();
      image.onload = function () {
        try {
          const maxSide = Math.max(image.width, image.height);
          if (!maxSide) throw new Error('La foto no es válida.');
          const scale = Math.min(1, PRIVATE_SPACE_IMAGE_MAX_SIDE / maxSide);
          const width = Math.max(1, Math.round(image.width * scale));
          const height = Math.max(1, Math.round(image.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const context = canvas.getContext('2d');
          if (!context) throw new Error('No se pudo procesar la foto.');
          context.drawImage(image, 0, 0, width, height);
          // Special details use canonical canvas PNG to avoid browser-specific WebP
          // encodings being rejected by the private structural verifier. Bound
          // the output to the existing bucket limit before reserving a slot.
          function encode(remaining) {
            canvas.toBlob(function (blob) {
              if (!blob) { URL.revokeObjectURL(objectUrl); return reject(new Error('No se pudo procesar la foto.')); }
              if (specialPng && blob.size > 5 * 1024 * 1024 && remaining > 0) {
                canvas.width = Math.max(1, Math.floor(canvas.width * .78));
                canvas.height = Math.max(1, Math.floor(canvas.height * .78));
                context.drawImage(image, 0, 0, canvas.width, canvas.height);
                encode(remaining - 1);
                return;
              }
              URL.revokeObjectURL(objectUrl);
              if (specialPng && (blob.type !== 'image/png' || blob.size > 5 * 1024 * 1024)) return reject(new Error('No se pudo optimizar la foto dentro del límite de 5 MB.'));
              resolve(blob);
            }, specialPng ? 'image/png' : 'image/webp', 0.84);
          }
          encode(3);
        } catch (error) {
          URL.revokeObjectURL(objectUrl);
          reject(error);
        }
      };
      image.onerror = function () {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('No se pudo leer la foto.'));
      };
      image.src = objectUrl;
    });
  }

  async function uploadPrivateSpaceImage(entryId, file) {
    if (!profile) throw new Error('No hay una sesión activa.');
    const entry = getPrivateSpaceEntry(entryId);
    if (!entry) throw new Error('Entrada no encontrada.');
    requireEditOwner(entry);
    if (getPrivateSpaceImages(entryId).length >= MAX_PRIVATE_SPACE_IMAGES) {
      throw new Error('Puedes guardar hasta 6 fotos por entrada.');
    }

    const blob = await resizePrivateSpaceImage(file);
    const storagePath = entryId + '/' + newPrivateSpaceImageId() + '.webp';

    const upload = await client.storage
      .from(PRIVATE_SPACE_IMAGE_BUCKET)
      .upload(storagePath, blob, {
        contentType: blob.type || 'image/webp',
        upsert: false,
        cacheControl: '3600'
      });
    if (upload.error) fail(upload.error);

    const result = await client
      .from('private_space_images')
      .insert({
        entry_id: entryId,
        storage_path: storagePath,
        uploaded_by: profile.id
      })
      .select()
      .single();

    if (result.error) {
      try {
        await removePrivateSpaceImageObjects([storagePath]);
      } catch (cleanupError) {
        throw new Error(
          friendlyError(result.error) +
          ' Además, no se pudo limpiar el archivo de Storage; revisa el bucket antes de reintentar.'
        );
      }
      fail(result.error);
    }

    const image = mapPrivateSpaceImage(result.data);
    privateSpaceImages.push(image);

    try {
      const signed = await client.storage
        .from(PRIVATE_SPACE_IMAGE_BUCKET)
        .createSignedUrl(storagePath, PRIVATE_SPACE_IMAGE_URL_TTL);
      if (!signed.error) {
        image.signedUrl = signed.data.signedUrl;
        image.signedUrlExpiresAt = Date.now() + PRIVATE_SPACE_IMAGE_URL_TTL * 1000;
      }
    } catch (error) {
      /* La miniatura se puede regenerar después. */
    }

    return image;
  }

  async function deletePrivateSpaceImage(id) {
    const image = getPrivateSpaceImage(id);
    if (!image) throw new Error('Foto no encontrada.');

    const owner = requireOwner(image.uploadedBy);
    // Si Storage falla, el registro queda para poder reintentar.
    await removePrivateSpaceImageObjects([image.storagePath]);

    await deleteOwned(client.from('private_space_images').delete().eq('id', id), 'uploaded_by', owner);

    privateSpaceImages = privateSpaceImages.filter(function (entry) { return entry.id !== id; });
  }

  async function getPrivateSpaceImageUrl(id) {
    const image = getPrivateSpaceImage(id);
    if (!image) throw new Error('Foto no encontrada.');
    const result = await client.storage
      .from(PRIVATE_SPACE_IMAGE_BUCKET)
      .createSignedUrl(image.storagePath, PRIVATE_SPACE_IMAGE_URL_TTL);
    if (result.error) fail(result.error);
    image.signedUrl = result.data.signedUrl;
    image.signedUrlExpiresAt = Date.now() + PRIVATE_SPACE_IMAGE_URL_TTL * 1000;
    return image.signedUrl;
  }

  function getLibraryCategories() {
    return libraryCategories;
  }

  function getLibraryCategory(id) {
    return libraryCategories.find(function (category) { return category.id === id; }) || null;
  }

  function getLibraryFolders(department, categoryId) {
    return libraryFolders
      .filter(function (folder) {
        return (!department || folder.department === department)
          && (!categoryId || folder.categoryId === categoryId);
      })
      .slice()
      .sort(function (a, b) { return a.name.localeCompare(b.name, 'es'); });
  }

  function getLibraryFolder(id) {
    return libraryFolders.find(function (folder) { return folder.id === id; }) || null;
  }

  function sortLibraryDocuments() {
    libraryDocuments.sort(function (a, b) {
      return String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt));
    });
  }

  function getLibraryDocuments() {
    return libraryDocuments;
  }

  function getLibraryDocument(id) {
    return libraryDocuments.find(function (document) { return document.id === id; }) || null;
  }

  function getLibraryVersions(documentId) {
    return libraryVersions
      .filter(function (version) { return version.documentId === documentId; })
      .slice()
      .sort(function (a, b) { return b.versionNumber - a.versionNumber; });
  }

  function getLibraryVersion(id) {
    return libraryVersions.find(function (version) { return version.id === id; }) || null;
  }

  function getCurrentLibraryVersion(documentId) {
    return getLibraryVersions(documentId)[0] || null;
  }

  function newLibraryId() {
    try {
      return crypto.randomUUID();
    } catch (error) {
      // La ruta de Storage exige un UUID en el segmento de versión.
      const bytes = new Uint8Array(16);
      if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
        window.crypto.getRandomValues(bytes);
      } else {
        for (let index = 0; index < bytes.length; index++) {
          bytes[index] = Math.floor(Math.random() * 256);
        }
      }
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.prototype.map.call(bytes, function (byte) {
        return byte.toString(16).padStart(2, '0');
      }).join('');
      return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' +
        hex.slice(16, 20) + '-' + hex.slice(20);
    }
  }

  function safeLibraryFileName(name) {
    const clean = String(name || 'documento')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\w.\-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(-120);
    return clean || 'documento';
  }

  function libraryFileInfo(file) {
    if (!file) throw new Error('Selecciona un archivo.');
    const original = String(file.name || 'documento').trim().slice(0, 200);
    const dot = original.lastIndexOf('.');
    const extension = dot === -1 ? '' : original.slice(dot + 1).toLowerCase();
    const mimeType = LIBRARY_FILE_TYPES[extension];
    if (!mimeType) {
      throw new Error('Formato no permitido. Usa PDF, Word, Excel, PowerPoint, imagen, TXT, CSV, RTF o ZIP.');
    }
    if (!file.size || file.size > MAX_LIBRARY_FILE_SIZE) {
      throw new Error('El archivo debe pesar entre 1 byte y 25 MB.');
    }
    const base = dot === -1 ? original : original.slice(0, dot);
    return {
      fileName: original,
      mimeType: mimeType,
      sizeBytes: file.size,
      extension: extension,
      storageName: safeLibraryFileName(base) + '.' + extension
    };
  }

  function libraryUploadFile(file, info) {
    // storage-js ignora `contentType` cuando el cuerpo es un File/Blob y deja
    // que el navegador ponga el MIME. Windows reporta algunos .zip como
    // application/x-zip-compressed; el bucket solo admite application/zip.
    if (typeof File === 'function') {
      return new File([file], info.fileName, {
        type: info.mimeType,
        lastModified: file.lastModified || Date.now()
      });
    }
    return new Blob([file], { type: info.mimeType });
  }

  function canManageLibraryDepartment(department) {
    return !!profile
      && profile.active === true
      && !!department
      && department !== 'all'
      && (
        (profile.role === 'admin' && profile.isSuperAdmin === true)
        || (
          department !== 'general'
          && profile.role === 'admin'
          && profile.isSuperAdmin === false
          && profile.department === department
        )
      );
  }

  function isLibraryStorageNotFound(error) {
    if (!error) return false;
    const message = String(error.message || error.error || error || '');
    if (/bucket\s+not\s+found/i.test(message)) return false;
    if (String(error.statusCode || error.status || '') === '404') return true;
    return /object\s+not\s+found|resource.*not\s+found|not_found|404/i.test(message);
  }

  function readLibraryCleanupQueue() {
    try {
      const raw = window.localStorage.getItem(LIBRARY_CLEANUP_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed.filter(function (path) { return typeof path === 'string' && path; })
        : [];
    } catch (error) {
      return [];
    }
  }

  function writeLibraryCleanupQueue(paths) {
    try {
      const unique = [];
      (paths || []).forEach(function (path) {
        if (typeof path === 'string' && path && unique.indexOf(path) === -1) unique.push(path);
      });
      if (unique.length) {
        window.localStorage.setItem(LIBRARY_CLEANUP_KEY, JSON.stringify(unique));
      } else {
        window.localStorage.removeItem(LIBRARY_CLEANUP_KEY);
      }
    } catch (error) {
      /* La limpieza de Storage es best-effort. */
    }
  }

  function queueLibraryCleanup(paths) {
    writeLibraryCleanupQueue(readLibraryCleanupQueue().concat(paths || []));
  }

  function dequeueLibraryCleanup(paths) {
    const remove = paths || [];
    writeLibraryCleanupQueue(readLibraryCleanupQueue().filter(function (path) {
      return remove.indexOf(path) === -1;
    }));
  }

  async function tryRemoveLibraryStorageObjects(paths) {
    const list = (paths || []).filter(Boolean);
    const failed = [];

    for (const path of list) {
      try {
        const result = await client.storage
          .from(LIBRARY_BUCKET)
          .remove([path]);
        if (result.error && !isLibraryStorageNotFound(result.error)) failed.push(path);
      } catch (error) {
        failed.push(path);
      }
    }

    return failed;
  }

  async function flushLibraryCleanupQueue() {
    if (libraryCleanupRunning) return;
    const queue = readLibraryCleanupQueue();
    if (!queue.length) return;

    libraryCleanupRunning = true;
    try {
      const failed = await tryRemoveLibraryStorageObjects(queue);
      const succeeded = queue.filter(function (path) {
        return failed.indexOf(path) === -1;
      });
      dequeueLibraryCleanup(succeeded);
    } finally {
      libraryCleanupRunning = false;
    }
  }

  async function createLibraryFolder(fields) {
    if (!profile) throw new Error('No hay una sesión activa.');
    const department = fields.department === 'it' ? 'it' : fields.department === 'hr' ? 'hr' : 'general';
    if (!canManageLibraryDepartment(department)) {
      throw new Error('No tienes permiso para administrar este departamento.');
    }
    const category = getLibraryCategory(fields.categoryId);
    if (!category) throw new Error('Selecciona una categoría válida.');
    const name = String(fields.name || '').trim();
    if (!name) throw new Error('Escribe el nombre de la carpeta.');
    let parentId = fields.parentId || null;
    if (parentId) {
      const parent = getLibraryFolder(parentId);
      if (!parent || parent.department !== department || parent.categoryId !== category.id) {
        throw new Error('La carpeta padre no corresponde al departamento y categoría.');
      }
    } else {
      parentId = null;
    }

    const result = await client
      .from('library_folders')
      .insert({
        department: department,
        category_id: category.id,
        parent_id: parentId,
        name: name.slice(0, 120),
        created_by: profile.id
      })
      .select()
      .single();
    if (result.error) fail(result.error);

    const folder = mapLibraryFolder(result.data);
    libraryFolders.push(folder);
    return folder;
  }

  async function createLibraryDocument(fields, file) {
    if (!profile) throw new Error('No hay una sesión activa.');
    const department = fields.department === 'it' ? 'it' : fields.department === 'hr' ? 'hr' : 'general';
    if (!canManageLibraryDepartment(department)) {
      throw new Error('No tienes permiso para publicar en este departamento.');
    }
    const category = getLibraryCategory(fields.categoryId);
    if (!category) throw new Error('Selecciona una categoría válida.');
    const title = String(fields.title || '').trim();
    if (!title) throw new Error('El título del documento es obligatorio.');
    const description = String(fields.description || '').trim().slice(0, 2000);
    let folderId = fields.folderId || null;
    if (folderId) {
      const folder = getLibraryFolder(folderId);
      if (!folder || folder.department !== department || folder.categoryId !== category.id) {
        throw new Error('La carpeta no corresponde al departamento y categoría.');
      }
    }
    const info = libraryFileInfo(file);

    const documentResult = await client
      .from('library_documents')
      .insert({
        department: department,
        category_id: category.id,
        folder_id: folderId,
        title: title.slice(0, 200),
        description: description,
        created_by: profile.id
      })
      .select()
      .single();
    if (documentResult.error) fail(documentResult.error);

    const document = mapLibraryDocument(documentResult.data);
    const versionId = newLibraryId();
    const storagePath = document.department + '/' + document.id + '/' + versionId + '/' + info.storageName;

    const upload = await client.storage
      .from(LIBRARY_BUCKET)
      .upload(storagePath, libraryUploadFile(file, info), {
        contentType: info.mimeType,
        upsert: false,
        cacheControl: '3600'
      });

    if (upload.error) {
      try { await client.rpc('delete_library_document', { p_document_id: document.id }); } catch (error) { /* limpieza best effort */ }
      queueLibraryCleanup([storagePath]);
      const failedCleanup = await tryRemoveLibraryStorageObjects([storagePath]);
      if (!failedCleanup.length) dequeueLibraryCleanup([storagePath]);
      fail(upload.error);
    }

    const versionResult = await client
      .from('library_document_versions')
      .insert({
        document_id: document.id,
        storage_path: storagePath,
        file_name: info.fileName,
        mime_type: info.mimeType,
        size_bytes: info.sizeBytes,
        uploaded_by: profile.id
      })
      .select()
      .single();

    if (versionResult.error) {
      // No hay fila de version: se borra primero el documento y luego el
      // archivo. Si la RPC falla, la cola reintenta la limpieza del archivo.
      try { await client.rpc('delete_library_document', { p_document_id: document.id }); } catch (error) { /* limpieza best effort */ }
      queueLibraryCleanup([storagePath]);
      const failedCleanup = await tryRemoveLibraryStorageObjects([storagePath]);
      if (!failedCleanup.length) dequeueLibraryCleanup([storagePath]);
      fail(versionResult.error);
    }

    const version = mapLibraryVersion(versionResult.data);
    document.updatedAt = version.createdAt;
    libraryDocuments.unshift(document);
    libraryVersions.push(version);
    sortLibraryDocuments();
    return document;
  }

  async function updateLibraryDocument(id, fields) {
    const document = getLibraryDocument(id);
    if (!document) throw new Error('Documento no encontrado.');
    if (!canManageLibraryDepartment(document.department)) {
      throw new Error('No tienes permiso para editar este documento.');
    }

    const payload = {};
    if (fields.title !== undefined) {
      const title = String(fields.title || '').trim();
      if (!title) throw new Error('El título del documento es obligatorio.');
      payload.title = title.slice(0, 200);
    }
    if (fields.description !== undefined) payload.description = String(fields.description || '').trim().slice(0, 2000);
    if (fields.categoryId !== undefined) {
      const category = getLibraryCategory(fields.categoryId);
      if (!category) throw new Error('Selecciona una categoría válida.');
      payload.category_id = category.id;
    }
    if (fields.folderId !== undefined) {
      const folderId = fields.folderId || null;
      if (folderId) {
        const folder = getLibraryFolder(folderId);
        const nextCategory = payload.category_id || document.categoryId;
        if (!folder || folder.department !== document.department || folder.categoryId !== nextCategory) {
          throw new Error('La carpeta no corresponde al departamento y categoría del documento.');
        }
        payload.folder_id = folder.id;
      } else {
        payload.folder_id = null;
      }
    }

    if (!Object.keys(payload).length) return document;

    const result = await client
      .from('library_documents')
      .update(payload)
      .eq('id', id)
      .select()
      .single();
    if (result.error) fail(result.error);

    const updated = mapLibraryDocument(result.data);
    const index = libraryDocuments.findIndex(function (entry) { return entry.id === id; });
    if (index !== -1) libraryDocuments[index] = updated;
    sortLibraryDocuments();
    return updated;
  }

  async function uploadLibraryVersion(documentId, file) {
    const document = getLibraryDocument(documentId);
    if (!document) throw new Error('Documento no encontrado.');
    if (!canManageLibraryDepartment(document.department)) {
      throw new Error('No tienes permiso para publicar versiones de este documento.');
    }
    const info = libraryFileInfo(file);
    const versionId = newLibraryId();
    const storagePath = document.department + '/' + document.id + '/' + versionId + '/' + info.storageName;

    const upload = await client.storage
      .from(LIBRARY_BUCKET)
      .upload(storagePath, libraryUploadFile(file, info), {
        contentType: info.mimeType,
        upsert: false,
        cacheControl: '3600'
      });
    if (upload.error) fail(upload.error);

    const result = await client
      .from('library_document_versions')
      .insert({
        document_id: document.id,
        storage_path: storagePath,
        file_name: info.fileName,
        mime_type: info.mimeType,
        size_bytes: info.sizeBytes,
        uploaded_by: profile.id
      })
      .select()
      .single();

    if (result.error) {
      queueLibraryCleanup([storagePath]);
      const failedCleanup = await tryRemoveLibraryStorageObjects([storagePath]);
      if (!failedCleanup.length) dequeueLibraryCleanup([storagePath]);
      fail(result.error);
    }

    const version = mapLibraryVersion(result.data);
    libraryVersions.push(version);
    document.updatedAt = version.createdAt;
    sortLibraryDocuments();
    return version;
  }

  function parseLibraryCleanupPaths(data) {
    let value = data;
    if (typeof value === 'string') {
      try {
        value = JSON.parse(value);
      } catch (error) {
        return value.indexOf('/') !== -1 ? [value] : [];
      }
    }
    return Array.isArray(value)
      ? value.filter(function (path) { return typeof path === 'string' && path; })
      : [];
  }

  async function deleteLibraryDocument(id) {
    const document = getLibraryDocument(id);
    if (!document) throw new Error('Documento no encontrado.');
    if (!canManageLibraryDepartment(document.department)) {
      throw new Error('No tienes permiso para eliminar este documento.');
    }

    // La RPC borra primero las filas (y sus versiones por cascade) y devuelve
    // las rutas de Storage. Despues se limpian los archivos huerfanos.
    const result = await client.rpc('delete_library_document', { p_document_id: id });
    if (result.error) fail(result.error);

    const paths = parseLibraryCleanupPaths(result.data);
    libraryDocuments = libraryDocuments.filter(function (entry) { return entry.id !== id; });
    libraryVersions = libraryVersions.filter(function (version) { return version.documentId !== id; });

    if (!paths.length) return { cleanupPending: false };

    queueLibraryCleanup(paths);
    const failed = await tryRemoveLibraryStorageObjects(paths);
    const succeeded = paths.filter(function (path) { return failed.indexOf(path) === -1; });
    if (succeeded.length) dequeueLibraryCleanup(succeeded);

    return { cleanupPending: failed.length > 0 };
  }

  async function getLibraryVersionUrl(id) {
    const version = getLibraryVersion(id);
    if (!version) throw new Error('Versión no encontrada.');
    const result = await client.storage
      .from(LIBRARY_BUCKET)
      .createSignedUrl(version.storagePath, LIBRARY_URL_TTL, { download: version.fileName || true });
    if (result.error) fail(result.error);
    return result.data.signedUrl;
  }

  async function getLibraryVersionPreviewUrl(id) {
    const version = getLibraryVersion(id);
    if (!version) throw new Error('Versión no encontrada.');
    const result = await client.storage
      .from(LIBRARY_BUCKET)
      .createSignedUrl(version.storagePath, LIBRARY_URL_TTL);
    if (result.error) fail(result.error);
    return result.data.signedUrl;
  }

  async function downloadLibraryVersionFile(id) {
    const version = getLibraryVersion(id);
    if (!version) throw new Error('Versión no encontrada.');
    const result = await client.storage
      .from(LIBRARY_BUCKET)
      .download(version.storagePath);
    if (result.error) fail(result.error);
    return result.data;
  }

  function getTaskHistory(taskId) {
    return taskHistory
      .filter(function (entry) { return entry.taskId === taskId; })
      .slice()
      .sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)); });
  }

  function getAttachments(taskId) {
    return attachments
      .filter(function (entry) { return entry.taskId === taskId; })
      .slice()
      .sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
  }

  function getAttachment(id) {
    return attachments.find(function (entry) { return entry.id === id; }) || null;
  }

  function newAttachmentId() {
    try { return crypto.randomUUID(); } catch (error) {
      return 'att_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    }
  }

  function safeFileName(name) {
    const clean = String(name || 'archivo')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\w.\-]+/g, '_')
      .slice(-80);
    return clean || 'archivo';
  }

  function inferMimeType(file) {
    if (file.type === 'image/jpg') return 'image/jpeg';
    if (file.type && file.type !== 'application/octet-stream') return file.type;
    const extension = String(file.name || '').split('.').pop().toLowerCase();
    const map = {
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
      gif: 'image/gif',
      pdf: 'application/pdf',
      doc: 'application/msword',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      xls: 'application/vnd.ms-excel',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      txt: 'text/plain',
      csv: 'text/csv'
    };
    return map[extension] || file.type || 'application/octet-stream';
  }

  async function uploadAttachment(taskId, file) {
    if (!profile) throw new Error('No hay una sesión activa.');
    if (!file) throw new Error('Selecciona un archivo.');
    if (file.size > MAX_ATTACHMENT_SIZE) throw new Error('El archivo supera el límite de 10 MB.');
    const mimeType = inferMimeType(file);
    if (ALLOWED_ATTACHMENT_TYPES.indexOf(mimeType) === -1) {
      throw new Error('Ese tipo de archivo no está permitido.');
    }

    const attachmentId = newAttachmentId();
    const storagePath = taskId + '/' + attachmentId + '-' + safeFileName(file.name);

    const upload = await client.storage
      .from(ATTACHMENT_BUCKET)
      .upload(storagePath, file, { contentType: mimeType, upsert: false });
    if (upload.error) fail(upload.error);

    const result = await client
      .from('task_attachments')
      .insert({
        task_id: taskId,
        storage_path: storagePath,
        file_name: String(file.name || 'archivo').slice(0, 200),
        mime_type: mimeType,
        size_bytes: file.size,
        uploaded_by: profile.id
      })
      .select()
      .single();

    if (result.error) {
      try { await client.storage.from(ATTACHMENT_BUCKET).remove([storagePath]); } catch (error) { /* limpieza best effort */ }
      fail(result.error);
    }

    const attachment = mapAttachment(result.data);
    attachments.push(attachment);

    try {
      const signed = await client.storage.from(ATTACHMENT_BUCKET).createSignedUrl(storagePath, 3600);
      if (!signed.error) attachment.signedUrl = signed.data.signedUrl;
    } catch (error) {
      /* La miniatura se puede regenerar después. */
    }

    return attachment;
  }

  async function deleteAttachment(id) {
    const attachment = attachments.find(function (entry) { return entry.id === id; });
    if (!attachment) throw new Error('Adjunto no encontrado.');

    const remove = await client.storage.from(ATTACHMENT_BUCKET).remove([attachment.storagePath]);
    if (remove.error) fail(remove.error);

    const result = await client.from('task_attachments').delete().eq('id', id);
    if (result.error) fail(result.error);

    attachments = attachments.filter(function (entry) { return entry.id !== id; });
  }

  async function getAttachmentUrl(id) {
    const attachment = attachments.find(function (entry) { return entry.id === id; });
    if (!attachment) throw new Error('Adjunto no encontrado.');
    const result = await client.storage.from(ATTACHMENT_BUCKET).createSignedUrl(attachment.storagePath, 3600);
    if (result.error) fail(result.error);
    attachment.signedUrl = result.data.signedUrl;
    return result.data.signedUrl;
  }

  // Resumir CVs (exclusivo de RH). El navegador solo lee cv_documents;
  // las altas, el procesamiento y el borrado pasan por Edge Functions.

  function cvError(code, status) {
    const error = new Error(code);
    error.code = code;
    error.status = status || 0;
    return error;
  }

  function mapCvCandidate(candidate) {
    const overrides = candidate &&
      candidate.profile_overrides &&
      typeof candidate.profile_overrides === 'object' &&
      !Array.isArray(candidate.profile_overrides)
      ? candidate.profile_overrides
      : {};
    return {
      id: candidate && candidate.id ? candidate.id : null,
      profileOverrides: overrides,
      filterId: candidate && typeof candidate.filter_id === 'string' ? candidate.filter_id : null,
      currentDocumentId: candidate && typeof candidate.current_document_id === 'string'
        ? candidate.current_document_id
        : null,
      updatedAt: candidate && candidate.updated_at ? candidate.updated_at : null,
      createdAt: candidate && candidate.created_at ? candidate.created_at : null,
      mergedIntoId: candidate && typeof candidate.merged_into_candidate_id === 'string'
        ? candidate.merged_into_candidate_id
        : null,
      mergedAt: candidate && candidate.merged_at ? candidate.merged_at : null
    };
  }

  function mapCvDocument(row, candidate) {
    const skills = row.skills && typeof row.skills === 'object' && !Array.isArray(row.skills)
      ? row.skills
      : {};
    const additional = row.additional && typeof row.additional === 'object' && !Array.isArray(row.additional)
      ? row.additional
      : {};
    const analysisResult = row.analysis_result &&
      typeof row.analysis_result === 'object' &&
      !Array.isArray(row.analysis_result)
      ? row.analysis_result
      : null;
    const analysisProfile = row.analysis_profile &&
      typeof row.analysis_profile === 'object' &&
      !Array.isArray(row.analysis_profile)
      ? row.analysis_profile
      : null;
    const analysisStatus = row.analysis_status === 'ok' || row.analysis_status === 'partial'
      ? row.analysis_status
      : null;
    const mappedCandidate = mapCvCandidate(candidate);

    return {
      id: row.id,
      uploadedBy: row.uploaded_by || null,
      candidateId: row.candidate_id || null,
      replacesDocumentId: row.replaces_document_id || null,
      isReplacement: !!row.replaces_document_id,
      isCurrent: !!mappedCandidate.currentDocumentId && mappedCandidate.currentDocumentId === row.id,
      fileName: row.original_file_name || '',
      mimeType: row.mime_type || '',
      sizeBytes: Number(row.size_bytes) || 0,
      status: row.status || 'pending',
      attempts: Number(row.attempts) || 0,
      errorCode: row.error_code || '',
      candidateName: row.candidate_name || '',
      summary: row.summary || '',
      experience: Array.isArray(row.experience) ? row.experience : [],
      education: Array.isArray(row.education) ? row.education : [],
      skills: skills,
      additional: additional,
      model: row.model || '',
      promptVersion: row.prompt_version || '',
      tokensIn: Number(row.tokens_in) || 0,
      tokensOut: Number(row.tokens_out) || 0,
      analysisStatus: analysisStatus,
      analysisResult: analysisResult,
      analysisProfile: analysisProfile,
      profileOverrides: mappedCandidate.currentDocumentId && mappedCandidate.currentDocumentId === row.id
        ? mappedCandidate.profileOverrides
        : {},
      profileUpdatedAt: mappedCandidate.updatedAt,
      processedAt: row.processed_at || null,
      createdAt: row.created_at || null,
      updatedAt: row.updated_at || null
    };
  }

  function isMissingCvTableError(error) {
    const code = error && error.code ? String(error.code) : '';
    return code === 'PGRST205' || code === 'PGRST204' || code === '42P01' || code === '42703';
  }

  async function loadCvCandidateRow(candidateId) {
    if (!candidateId) return null;
    let result = await client
      .from('hr_candidates')
      .select(CV_CANDIDATE_COLUMNS)
      .eq('id', candidateId)
      .maybeSingle();
    if (result.error && (result.error.code === '42703' || result.error.code === 'PGRST204')) {
      result = await client
        .from('hr_candidates')
        .select(CV_CANDIDATE_COLUMNS_LEGACY)
        .eq('id', candidateId)
        .maybeSingle();
    }
    if (result.error) {
      if (isMissingCvTableError(result.error)) return null;
      if (result.status === 401 || result.error.code === 'PGRST301') {
        throw cvError('session_expired', 401);
      }
      if (result.status === 403) throw cvError('forbidden', 403);
      throw cvError('request_failed', result.status || 0);
    }
    return result.data || null;
  }

  function sortCvDocumentList() {
    cvDocuments.sort(function (a, b) {
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
  }

  async function invokeCvFunction(name, payload) {
    const auth = await client.auth.getSession();
    const current = auth && auth.data ? auth.data.session : null;
    if (!current || !current.access_token) throw cvError('session_expired', 401);

    const base = String(cfg.supabaseUrl || '').replace(/\/+$/, '');
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller
      ? setTimeout(function () { controller.abort(); }, 150000)
      : null;
    let response;
    try {
      response = await fetch(base + '/functions/v1/' + name, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: cfg.supabaseKey,
          Authorization: 'Bearer ' + current.access_token
        },
        body: JSON.stringify(payload || {}),
        signal: controller ? controller.signal : undefined
      });
    } catch (error) {
      throw cvError('network_error');
    } finally {
      if (timer) clearTimeout(timer);
    }

    let body = null;
    let text = '';
    try {
      text = await response.text();
    } catch (error) {
      text = '';
    }
    if (text) {
      try {
        body = JSON.parse(text);
      } catch (error) {
        body = null;
      }
    }

    if (!response.ok) {
      const code = body && body.error && body.error.code
        ? body.error.code
        : response.status === 401 ? 'session_expired'
        : response.status === 403 ? 'forbidden'
        : response.status === 404 ? 'function_unavailable'
        : response.status === 409 ? 'conflict'
        : response.status === 413 ? 'file_too_large'
        : response.status === 422 ? 'invalid_file'
        : response.status === 429 ? 'rate_limited'
        : response.status === 503 ? 'ai_disabled'
        : 'request_failed';
      throw cvError(code, response.status);
    }

    return body;
  }

  async function loadCvDocuments(force) {
    if (cvLoading && !force) return cvLoading;
    if (cvLoaded && !force) return cvDocuments;

    cvLoading = (async function () {
      try {
        const [result, initialCandidatesResult, filtersResult] = await Promise.all([
          client.from('cv_documents').select(CV_COLUMNS).order('created_at', { ascending: false }),
          client.from('hr_candidates').select(CV_CANDIDATE_COLUMNS),
          client.from('hr_cv_filters').select('id,name,created_by,created_at,updated_at').order('name', { ascending: true })
        ]);
        let candidatesResult = initialCandidatesResult;
        let candidateFilterColumnAvailable = true;
        if (candidatesResult.error && (candidatesResult.error.code === '42703' || candidatesResult.error.code === 'PGRST204')) {
          // Compatibilidad temporal mientras se aplica la migración de filtros.
          candidateFilterColumnAvailable = false;
          candidatesResult = await client.from('hr_candidates').select(CV_CANDIDATE_COLUMNS_LEGACY);
        }

        if (result.error) {
          if (result.error.code === 'PGRST205') {
            cvDocuments = [];
            cvLoaded = true;
            return cvDocuments;
          }
          if (result.error.code === '42501' || result.status === 401) {
            throw cvError('session_expired', 401);
          }
          if (result.status === 403) throw cvError('forbidden', 403);
          throw cvError('request_failed', result.status || 0);
        }

        let candidates = [];
        if (candidatesResult.error) {
          if (!isMissingCvTableError(candidatesResult.error)) {
            if (candidatesResult.status === 401 || candidatesResult.error.code === 'PGRST301') {
              throw cvError('session_expired', 401);
            }
            if (candidatesResult.status === 403) throw cvError('forbidden', 403);
            throw cvError('request_failed', candidatesResult.status || 0);
          }
        } else {
          candidates = Array.isArray(candidatesResult.data) ? candidatesResult.data : [];
        }
        if (filtersResult.error) {
          if (!isMissingCvTableError(filtersResult.error)) {
            if (filtersResult.status === 401 || filtersResult.error.code === 'PGRST301') throw cvError('session_expired', 401);
            if (filtersResult.status === 403) throw cvError('forbidden', 403);
            throw cvError('request_failed', filtersResult.status || 0);
          }
          cvFilters = [];
          cvFiltersAvailable = false;
        } else {
          cvFilters = (Array.isArray(filtersResult.data) ? filtersResult.data : []).map(function (filter) {
            return { id: filter.id, name: filter.name || '', createdBy: filter.created_by || null, createdAt: filter.created_at || null, updatedAt: filter.updated_at || null };
          });
          cvFiltersAvailable = candidateFilterColumnAvailable;
        }
        const candidateById = {};
        cvCandidates = candidates.map(function (candidate) {
          return mapCvCandidate(candidate);
        }).filter(function (candidate) {
          return !!candidate.id;
        });
        candidates.forEach(function (candidate) {
          if (candidate && typeof candidate.id === 'string') {
            candidateById[candidate.id] = candidate;
          }
        });

        cvDocuments = (result.data || []).map(function (row) {
          return mapCvDocument(row, row.candidate_id ? candidateById[row.candidate_id] : null);
        });
        sortCvDocumentList();
        cvLoaded = true;
        return cvDocuments;
      } finally {
        cvLoading = null;
      }
    })();

    return cvLoading;
  }

  function getCvDocuments() {
    return cvDocuments;
  }

  function getCvDocument(id) {
    return cvDocuments.find(function (document) { return document.id === id; }) || null;
  }

  function getCvCandidates() { return cvCandidates.slice(); }
  function getCvFilters() { return cvFilters.slice(); }
  function getCvFiltersAvailable() { return cvFiltersAvailable; }

  function cvFilterError(error) {
    if (error && error.code === '23505') { const duplicate = cvError('cv_filter_exists', 409); throw duplicate; }
    if (error && (error.code === '42501' || error.status === 403)) throw cvError('forbidden', 403);
    if (error && error.status === 401) throw cvError('session_expired', 401);
    throw cvError('request_failed', error && error.status || 0);
  }

  async function createCvFilter(name) {
    const clean = String(name || '').trim();
    if (!clean || clean.length > 60) throw cvError('invalid_request', 400);
    const result = await client.from('hr_cv_filters').insert({ name: clean, created_by: profile.id })
      .select('id,name,created_by,created_at,updated_at').single();
    if (result.error) cvFilterError(result.error);
    const item = { id: result.data.id, name: result.data.name, createdBy: result.data.created_by || null, createdAt: result.data.created_at || null, updatedAt: result.data.updated_at || null };
    cvFilters.push(item); cvFilters.sort(function (a, b) { return a.name.localeCompare(b.name, 'es'); });
    return item;
  }

  async function updateCvFilter(id, name) {
    const clean = String(name || '').trim();
    if (!id || !clean || clean.length > 60) throw cvError('invalid_request', 400);
    const result = await client.from('hr_cv_filters').update({ name: clean }).eq('id', id)
      .select('id,name,created_by,created_at,updated_at').maybeSingle();
    if (result.error) cvFilterError(result.error);
    if (!result.data) throw cvError('not_found', 404);
    const item = { id: result.data.id, name: result.data.name, createdBy: result.data.created_by || null, createdAt: result.data.created_at || null, updatedAt: result.data.updated_at || null };
    const index = cvFilters.findIndex(function (filter) { return filter.id === id; });
    if (index < 0) cvFilters.push(item); else cvFilters[index] = item;
    cvFilters.sort(function (a, b) { return a.name.localeCompare(b.name, 'es'); });
    return item;
  }

  async function deleteCvFilter(id) {
    if (!id) throw cvError('invalid_request', 400);
    const result = await client.from('hr_cv_filters').delete().eq('id', id).select('id').maybeSingle();
    if (result.error) cvFilterError(result.error);
    if (!result.data) throw cvError('not_found', 404);
    cvFilters = cvFilters.filter(function (filter) { return filter.id !== id; });
    return true;
  }

  async function setCvCandidateFilter(candidateId, filterId) {
    if (!candidateId) throw cvError('invalid_request', 400);
    const result = await client.from('hr_candidates').update({ filter_id: filterId || null })
      .eq('id', candidateId).select('id,filter_id').maybeSingle();
    if (result.error) cvFilterError(result.error);
    if (!result.data) throw cvError('profile_not_found', 404);
    const candidate = cvCandidates.find(function (item) { return item.id === candidateId; });
    if (candidate) candidate.filterId = result.data.filter_id || null;
    return result.data;
  }

  function mapCreatedCvDocument(document) {
    if (!document || !document.id || !document.path || !document.token) {
      throw cvError('invalid_response');
    }
    return {
      id: document.id,
      path: document.path,
      token: document.token,
      expiresIn: Number(document.expiresIn) || 0
    };
  }

  async function createCvBatch(payload) {
    const body = await invokeCvFunction('cv-create', payload);
    const expected = payload && Array.isArray(payload.files) ? payload.files.length : 0;

    if (!body || body.ok !== true || !Array.isArray(body.documents) || body.documents.length !== expected) {
      throw cvError('invalid_response');
    }

    return body.documents.map(mapCreatedCvDocument);
  }

  async function uploadCvFile(path, token, file, mimeType) {
    if (!path || !token || !file) throw cvError('upload_failed');

    const result = await client
      .storage
      .from(CV_BUCKET)
      .uploadToSignedUrl(path, token, file, {
        upsert: false,
        contentType: mimeType
      });

    if (result.error) {
      const status = Number(result.error.statusCode || result.error.status || 0);
      const message = String(result.error.message || '');
      if (status === 409 || /already exists|duplicate/i.test(message)) {
        // La subida pudo completarse aunque se perdiera la respuesta.
        return { path: path, duplicate: true };
      }
      throw cvError('upload_failed', status);
    }
    return result.data;
  }

  async function reloadCvDocument(id) {
    const result = await client
      .from('cv_documents')
      .select(CV_COLUMNS)
      .eq('id', id)
      .maybeSingle();

    if (result.error) {
      if (result.status === 401) throw cvError('session_expired', 401);
      if (result.status === 403) throw cvError('forbidden', 403);
      throw cvError('request_failed', result.status || 0);
    }

    if (!result.data) {
      cvDocuments = cvDocuments.filter(function (document) { return document.id !== id; });
      return null;
    }

    const candidate = await loadCvCandidateRow(result.data.candidate_id || null);
    if (candidate && candidate.id) {
      const mappedCandidate = mapCvCandidate(candidate);
      const candidateIndex = cvCandidates.findIndex(function (item) { return item.id === candidate.id; });
      if (candidateIndex === -1) cvCandidates.push(mappedCandidate);
      else cvCandidates[candidateIndex] = mappedCandidate;
      cvDocuments.forEach(function (document) {
        if (document.candidateId !== candidate.id) return;
        document.profileOverrides = mappedCandidate.currentDocumentId === document.id
          ? mappedCandidate.profileOverrides
          : {};
        document.profileUpdatedAt = mappedCandidate.updatedAt;
        document.isCurrent = mappedCandidate.currentDocumentId === document.id;
      });
    }
    const mapped = mapCvDocument(result.data, candidate);
    const index = cvDocuments.findIndex(function (document) { return document.id === id; });
    if (index === -1) cvDocuments.push(mapped);
    else cvDocuments[index] = mapped;
    sortCvDocumentList();
    return mapped;
  }

  async function saveCvProfileOverrides(candidateId, overrides) {
    if (!candidateId || typeof candidateId !== 'string') {
      throw cvError('profile_not_found', 404);
    }
    if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
      throw cvError('profile_invalid', 422);
    }
    const result = await client.rpc('update_cv_candidate_profile', {
      p_candidate_id: candidateId,
      p_profile_overrides: overrides
    });
    if (result.error) {
      const code = String(result.error.code || '');
      const status = Number(result.status) || 0;
      if (status === 401 || code === 'PGRST301' || code === 'PGRST303') {
        throw cvError('session_expired', 401);
      }
      if (status === 403 || code === '42501') throw cvError('profile_forbidden', 403);
      if (code === 'P0002' || code === 'PGRST116') throw cvError('profile_not_found', 404);
      if (code === '22023' || code === '23514' || code === '22P02') {
        throw cvError('profile_invalid', 422);
      }
      if (code === 'PGRST202' || code === '42883') throw cvError('profile_unavailable', 503);
      throw cvError('profile_save_failed', status);
    }
    const body = result.data;
    if (!body || typeof body !== 'object' || body.ok !== true ||
        !body.profile_overrides || typeof body.profile_overrides !== 'object' ||
        Array.isArray(body.profile_overrides)) {
      throw cvError('invalid_response');
    }
    return body;
  }

  async function getCvCandidateMerges() {
    const result = await client
      .from('cv_candidate_merges')
      .select('id,source_candidate_id,target_candidate_id,merged_by,merged_at,source_current_document_id,target_current_document_id,resulting_current_document_id,documents,decisions,source_profile_overrides,target_profile_overrides,resulting_profile_overrides')
      .order('merged_at', { ascending: true });
    if (result.error) {
      if (isMissingCvTableError(result.error)) return [];
      if (result.status === 401 || result.error.code === 'PGRST301') {
        throw cvError('session_expired', 401);
      }
      if (result.status === 403) throw cvError('forbidden', 403);
      throw cvError('request_failed', result.status || 0);
    }
    return (Array.isArray(result.data) ? result.data : []).map(function (row) {
      return {
        id: row.id,
        sourceCandidateId: row.source_candidate_id,
        targetCandidateId: row.target_candidate_id,
        mergedBy: row.merged_by || null,
        mergedAt: row.merged_at || null,
        sourceCurrentDocumentId: row.source_current_document_id || null,
        targetCurrentDocumentId: row.target_current_document_id || null,
        resultingCurrentDocumentId: row.resulting_current_document_id || null,
        documents: Array.isArray(row.documents) ? row.documents : [],
        decisions: row.decisions && typeof row.decisions === 'object' ? row.decisions : {},
        sourceProfileOverrides: row.source_profile_overrides || {},
        targetProfileOverrides: row.target_profile_overrides || {},
        resultingProfileOverrides: row.resulting_profile_overrides || {}
      };
    });
  }

  async function processCvDocument(id) {
    const body = await invokeCvFunction('cv-process', { documentId: id });
    if (!body || body.ok !== true) throw cvError('invalid_response');
    const replacement = body.replacement && typeof body.replacement === 'object'
      ? {
          replacedDocumentId: typeof body.replacement.replacedDocumentId === 'string'
            ? body.replacement.replacedDocumentId
            : null,
          cleanup: body.replacement.cleanup === 'pending' ? 'pending' : 'deleted'
        }
      : null;
    if (replacement && replacement.replacedDocumentId) {
      if (replacement.cleanup === 'deleted') {
        cvDocuments = cvDocuments.filter(function (document) {
          return document.id !== replacement.replacedDocumentId;
        });
      } else {
        try {
          await reloadCvDocument(replacement.replacedDocumentId);
        } catch (error) {
          /* La recarga completa del historial corrige el estado visual. */
        }
      }
    }
    const document = await reloadCvDocument(id);
    return { document: document, replacement: replacement };
  }

  async function loadCvChat(id) {
    if (!id || typeof id !== 'string') throw cvError('invalid_request', 400);
    const body = await invokeCvFunction('cv-chat', { action: 'history', documentId: id });
    if (!body || body.ok !== true || !Array.isArray(body.turns)) throw cvError('invalid_response');
    return { conversation: body.conversation || null, turns: body.turns };
  }

  // Compatibility only: initialization must never request new inference.
  async function initializeCvChat(id) {
    return loadCvChat(id);
  }

  async function deleteCvDocument(id) {
    const body = await invokeCvFunction('cv-delete', { documentId: id });

    if (body && body.pending === true) {
      const updated = await reloadCvDocument(id);
      if (!updated) return { deleted: true, pending: false, retryAfter: 0 };
      return {
        deleted: false,
        pending: true,
        retryAfter: Number(body.retryAfter) || 0
      };
    }

    cvDocuments = cvDocuments.filter(function (document) { return document.id !== id; });
    return { deleted: true, pending: false, retryAfter: 0 };
  }

  async function getCvDownloadUrl(id) {
    const body = await invokeCvFunction('cv-download', { documentId: id });
    if (!body || body.ok !== true || typeof body.url !== 'string' || !body.url) {
      throw cvError('invalid_response');
    }
    return body.url;
  }

  async function exportData() {
    if (!profile || !profile.isSuperAdmin) throw new Error('Solo un administrador general puede descargar respaldos.');
    await ensureData(['tasks', 'resources']);
    // El respaldo incluye todo el historial y los adjuntos, no solo los de la tarea abierta.
    const results = await Promise.all([
      client.from('task_history').select('*').order('created_at', { ascending: true }),
      client.from('task_attachments').select('*').order('created_at', { ascending: true })
    ]);
    const exportedHistory = optionalRows(results[0]).map(mapHistory);
    const exportedAttachments = optionalRows(results[1]).map(mapAttachment);
    return JSON.stringify({
      app: 'tareas',
      version: 2,
      exportedAt: new Date().toISOString(),
      profiles: profiles.map(function (profile) {
        const copy = Object.assign({}, profile);
        delete copy.avatarUrl;
        return copy;
      }),
      tasks: tasks.map(function (task) {
        const copy = Object.assign({}, task);
        delete copy.comments;
        return copy;
      }),
      comments: comments,
      resources: resources,
      resourceFavorites: resourceFavorites.slice(),
      taskHistory: exportedHistory,
      attachments: exportedAttachments.map(function (entry) {
        const copy = Object.assign({}, entry);
        delete copy.signedUrl;
        delete copy.signedUrlExpiresAt;
        return copy;
      })
    }, null, 2);
  }


  // Special messages use the caller's JWT; SQL enforces the configured pair.
  // No private message bodies, photos or signed URLs are cached in DB globals.
  function specialActor() {
    if (!profile || !profile.active) throw new Error('Sesión no disponible.');
    return profile.id;
  }

  async function specialMessagePair() {
    const actor = specialActor();
    const result = await client.from('special_message_pair').select('sender_id,recipient_id').maybeSingle();
    if (specialActor() !== actor) throw new Error('La sesión cambió.');
    if (result.error) {
      if (['PGRST205','42P01'].includes(result.error.code)) return null;
      fail(result.error);
    }
    return result.data ? { role: result.data.sender_id === actor ? 'sender' : 'recipient' } : null;
  }

  async function specialMessageAction(fields) {
    const actor = specialActor();
    if (fields && fields.p_action === 'publish') {
      let checked;
      try {
        checked = await invokeCvFunction('special-message-verify', { messageId: fields.p_message_id });
      } catch (error) {
        const code = error && error.code;
        const messages = {
          invalid_special_image:'El servidor rechazó la estructura, formato o tamaño de una fotografía.',
          invalid_file:'El servidor no pudo verificar una fotografía.',
          rate_limited:'Se alcanzó el límite temporal de verificaciones. Intenta después de un minuto.',
          session_expired:'Tu sesión expiró. Vuelve a iniciar sesión.',
          forbidden:'No tienes permiso para verificar este detalle.',
          network_error:'No hubo conexión con el verificador de fotografías.',
          conflict:'Las fotografías del borrador cambiaron durante la verificación.'
        };
        const friendly = new Error(messages[code] || 'No se pudo verificar el detalle.');
        friendly.specialPhotoMessage = friendly.message;
        throw friendly;
      }
      if (specialActor() !== actor || !checked || checked.ok !== true) throw new Error('No se pudo verificar el detalle.');
    }
    const result = await client.rpc('special_message_mutate', fields);
    if (specialActor() !== actor) throw new Error('La sesión cambió.');
    if (result.error) fail(result.error);
    return result.data;
  }

  async function deleteSpecialMessage(id) {
    const actor = specialActor();
    const prepared = await specialMessageAction({p_action:'delete_prepare',p_message_id:id});
    if (specialActor() !== actor || !prepared || prepared.ok !== true || !Array.isArray(prepared.paths)) {
      throw new Error('No se pudo preparar la eliminación.');
    }
    if (prepared.paths.length > 6 || prepared.paths.some(function (path) {
      return typeof path !== 'string' || !path.startsWith(id + '/') || !/^[0-9a-f-]{36}\/[0-9a-f-]{36}$/i.test(path);
    })) throw new Error('No se pudo validar la galería.');
    if (prepared.paths.length) {
      const removed = await client.storage.from('special-message-images').remove(prepared.paths);
      if (specialActor() !== actor) throw new Error('La sesión cambió.');
      if (removed.error) throw new Error('No se pudieron eliminar las fotografías. Puedes reintentar desde el historial.');
    }
    const finished = await specialMessageAction({p_action:'delete_finish',p_message_id:id});
    if (!finished || finished.ok !== true) throw new Error('No se completó la eliminación.');
  }

  async function specialMessageHistory(page) {
    const actor = specialActor();
    const start = Math.max(0, Number(page) || 0) * 20;
    const result = await client.from('special_messages')
      .select('id,title,body,state,deliver_at,created_at').order('deliver_at',{ascending:false})
      .order('id',{ascending:false}).range(start,start+20);
    if (specialActor() !== actor) throw new Error('La sesión cambió.');
    if (result.error) fail(result.error);
    return { rows: result.data.slice(0,20), more: result.data.length > 20 };
  }

  async function specialMessageGet(id) {
    const actor = specialActor();
    const result = await client.from('special_messages')
      .select('id,title,body,state,deliver_at,created_at').eq('id',id).maybeSingle();
    if (specialActor() !== actor) throw new Error('La sesión cambió.');
    if (result.error) fail(result.error);
    if (!result.data) throw new Error('Mensaje no disponible.');
    return result.data;
  }

  async function specialMessagePending() {
    const actor = specialActor();
    const result = await client.rpc('special_message_pending');
    if (specialActor() !== actor) throw new Error('La sesión cambió.');
    if (result.error) fail(result.error);
    return Array.isArray(result.data) ? result.data[0] || null : null;
  }

  async function specialMessagePhotos(id) {
    const actor = specialActor();
    const result = await client.from('special_message_images').select('id,storage_path').eq('message_id',id).order('slot');
    if (specialActor() !== actor) throw new Error('La sesión cambió.');
    if (result.error) fail(result.error);
    const photos = [];
    for (const item of result.data) {
      if (specialActor() !== actor) throw new Error('La sesión cambió.');
      const downloaded = await client.storage.from('special-message-images').download(item.storage_path);
      if (specialActor() !== actor) throw new Error('La sesión cambió.');
      if (!downloaded.error && downloaded.data) photos.push(downloaded.data);
    }
    return photos;
  }

  async function prepareSpecialMessagePhoto(file) {
    const actor = specialActor();
    try {
      const blob = await resizePrivateSpaceImage(file,true);
      if (specialActor() !== actor) throw new Error('La sesión cambió.');
      if (blob.type !== 'image/png' || blob.size > 5242880 || !blob.size) throw new Error('La foto optimizada supera el límite o no es válida.');
      return blob;
    } catch (error) {
      const friendly = new Error(error.message || 'No se pudo preparar la fotografía.');
      friendly.specialPhotoMessage = friendly.message;
      throw friendly;
    }
  }

  async function uploadSpecialMessagePhoto(id,slot,blob) {
    const actor = specialActor();
    if (!blob || blob.type !== 'image/png' || !blob.size || blob.size > 5242880) throw new Error('La foto optimizada supera el límite o no es válida.');
    const reservation = await specialMessageAction({p_action:'reserve_image',p_message_id:id,p_slot:slot});
    if (specialActor() !== actor || !reservation || !reservation.path) throw new Error('No se pudo reservar la foto.');
    const upload = await client.storage.from('special-message-images').upload(reservation.path,blob,{
      contentType:blob.type || 'image/webp',upsert:false,cacheControl:'0'
    });
    if (specialActor() !== actor) throw new Error('La sesión cambió.');
    if (upload.error) fail(upload.error);
  }


  // Notifications are queried with the caller's session, never a service key.
  function notificationActor() {
    if (!profile || !profile.active) throw new Error('Sesión no disponible.');
    return profile.id;
  }
  async function portalNotificationCount() {
    const actor=notificationActor();
    const result=await client.rpc('portal_notification_unread');
    if (notificationActor() !== actor) throw new Error('Sesión cambió.');
    if (result.error) {
      if (['PGRST202','PGRST205','42883','42P01'].includes(result.error.code)) return null;
      fail(result.error);
    }
    return Math.max(0,Number(result.data)||0);
  }
  async function portalNotificationPage(page, pageSize, unreadOnly) {
    const actor=notificationActor(), size=Math.max(1,Math.min(25,Number(pageSize)||25)), start=Math.max(0,Number(page)||0)*size;
    // Explicit independent reads avoid PostgREST's ambiguous embedded relationships.
    // All queries retain the caller's JWT and RLS. Never fetch private message text.
    const result=await client.rpc('portal_notification_page',{
      p_unread_only:unreadOnly===true,p_offset:start,p_limit:size+1
    });
    if (notificationActor() !== actor) throw new Error('Sesión cambió.');
    if (result.error) fail(result.error);
    const rows=(result.data||[]).slice(0,size);
    if (!rows.length) return {rows:[],more:false};
    const ids=rows.map(function (r) { return r.id; });
    const taskIds=Array.from(new Set(rows.map(function (r) { return r.task_id; }).filter(Boolean)));
    const peopleIds=Array.from(new Set(rows.map(function (r) { return r.assignee_id; }).filter(Boolean)));
    const empty=function () { return Promise.resolve({data:[],error:null}); };
    const results=await Promise.all([
      taskIds.length?client.from('tasks').select('id,title,department').in('id',taskIds):empty(),
      peopleIds.length?client.from('profiles').select('id,name').in('id',peopleIds):empty(),
      client.from('portal_notification_receipts').select('event_id,user_id,dismissed_at').eq('user_id',actor).in('event_id',ids)
    ]);
    if (notificationActor() !== actor) throw new Error('Sesión cambió.');
    // Names are optional (some roles cannot see the assignee's profile).
    if (results[0].error) fail(results[0].error);
    if (results[2].error) fail(results[2].error);
    const tasks=new Map((results[0].data||[]).map(function (t) {return [t.id,t];}));
    const people=new Map((results[1].error?[]:results[1].data||[]).map(function (p) {return [p.id,p];}));
    const receipts=results[2].data||[];
    const read=new Set(receipts.map(function (r) {return r.event_id;}));
    const dismissed=new Set(receipts.filter(function (r) {return r.dismissed_at!==null;}).map(function (r) {return r.event_id;}));
    // Recheck event visibility after enrichment in case the assignment changed.
    const visible=await client.from('portal_notification_events').select('id').in('id',ids);
    if (notificationActor() !== actor) throw new Error('Sesión cambió.');
    if (visible.error) fail(visible.error);
    const allowed=new Set((visible.data||[]).map(function (r) {return r.id;}));
    return {rows:rows.filter(function (r) {
      return allowed.has(r.id)&&!dismissed.has(r.id)&&(!unreadOnly||!read.has(r.id));
    }).map(function (r) {
      return Object.assign({},r,{task:tasks.get(r.task_id)||null,assignee:people.get(r.assignee_id)||null,receipts:read.has(r.id)?[{user_id:actor}]:[]});
    }),more:(result.data||[]).length>size};
  }
  async function portalNotificationRead(id) {
    const actor=notificationActor();
    const result=await client.from('portal_notification_receipts').upsert({event_id:id,user_id:actor},
      {onConflict:'event_id,user_id',ignoreDuplicates:true});
    if (notificationActor() !== actor) throw new Error('Sesión cambió.');
    if (result.error) fail(result.error);
  }
  async function portalNotificationDismiss(id) {
    const actor=notificationActor(),result=await client.rpc('portal_notification_dismiss',{p_event_id:id});
    if (notificationActor() !== actor) throw new Error('Sesión cambió.');
    if (result.error) fail(result.error);
  }
  async function portalNotificationsDismissRead() {
    const actor=notificationActor(),result=await client.rpc('portal_notifications_dismiss_read');
    if (notificationActor() !== actor) throw new Error('Sesión cambió.');
    if (result.error) fail(result.error);
  }
  async function portalNotificationsReadAll() {
    const actor=notificationActor(),result=await client.rpc('portal_notifications_read_all');
    if (notificationActor() !== actor) throw new Error('Sesión cambió.');
    if (result.error) fail(result.error);
  }


  // Inventories use the existing client, only through a narrow actor-bound API.
  // No inventory data enters the portal's shared synchronization cache.
  function inventoryAccess(owner) {
    const fingerprint = function (p) {
      return p && p.active === true && (p.role === 'admin' || p.role === 'member')
        && (p.department === 'it' || (p.role === 'admin' && p.isSuperAdmin === true))
        ? JSON.stringify([p.id,p.role,p.department,p.isSuperAdmin === true]) : null;
    };
    const expected=fingerprint(profile);
    if(!expected||!profile||profile.id!==owner)throw new Error('Acceso a inventarios denegado.');
    const admin=profile.role==='admin';
    function guard(requireAdmin) {
      if(fingerprint(profile)!==expected||!session||session.user.id!==owner||requireAdmin&&!admin)
        throw new Error('Acceso a inventarios cambió.');
    }
    async function who() {
      guard(false);
      const result=await client.auth.getUser();
      guard(false);
      if(result.error||result.data?.user?.id!==owner)throw new Error('Sesión de inventarios no disponible.');
      return result;
    }
    async function rpc(name,payload) {
      const requireAdmin=name==='inventory_import_snapshot'||name==='inventory_confirm_import'||name==='inventory_confirm_battery_link'||name==='inventory_verify_sim'||name==='inventory_confirm_sim_link'||name==='inventory_confirm_product_import'||name==='inventory_delete_catalog_record'||name==='inventory_retire_asset'||
        name==='inventory_responsiva_reference'||name==='inventory_register_responsiva_reference'||name==='inventory_change_responsiva_reference'||name==='inventory_task_candidates'||name==='inventory_change_task_link'||name==='inventory_change_maintenance'||
        name==='inventory_save_record'&&['location','product'].includes(payload?.p_entity)||name==='inventory_create_stock'||name==='inventory_transfer_stock'||name==='inventory_stock_transfer_candidates'||name==='inventory_group_transfer_preview'||name==='inventory_transfer_group'||name==='inventory_record_stock_count'||
        name==='inventory_operation'&&payload?.p_action==='stock'&&payload?.p_reason==='adjustment';
      if(!['inventory_dashboard','inventory_asset_page','inventory_asset_detail','inventory_person_page','inventory_person_detail','inventory_save_record','inventory_save_identifiers','inventory_folio_preview','inventory_operation','inventory_stock_page','inventory_stock_detail','inventory_stock_count_history','inventory_create_stock','inventory_transfer_asset','inventory_transfer_history','inventory_linked_custody_history','inventory_responsiva_events','inventory_create_responsiva_draft','inventory_responsiva_context','inventory_asset_task_history','inventory_task_asset_history','inventory_maintenance_history','inventory_maintenance_alerts'].includes(name)&&!requireAdmin)throw new Error('Operación de inventario no permitida.');
      guard(requireAdmin);await who();guard(requireAdmin);
      const result=await client.rpc(name,payload);
      await who();guard(requireAdmin);
      return result;
    }
    async function assetMovement(request,allowed){
      guard(false);
      const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if(!request||!allowed.includes(request.action)||
        ![request.requestId,request.subjectId,request.relatedId].every(v=>typeof v==='string'&&uuid.test(v))||
        request.action==='link'&&request.subjectId.toLowerCase()===request.relatedId.toLowerCase())
        throw new Error('Solicitud de movimiento inválida.');
      // Copy the exact intent before awaiting a session check.
      const payload={p_request:request.requestId,p_action:request.action,p_subject:request.subjectId,p_related:request.relatedId,p_delta:null,p_reason:null};
      try{
        const result=await rpc('inventory_operation',payload);
        if(result.error){
          if(['22023','23502','23503','23505','23514','42501','P0001'].includes(result.error.code))return {status:'rejected'};
          return {status:'unknown'};
        }
        return typeof result.data==='string'&&uuid.test(result.data)&&(!['return','unlink'].includes(payload.p_action)||result.data===payload.p_related)
          ?{status:'saved',resultId:result.data}:{status:'unknown'};
      }catch(_){return {status:'unknown'};}
    }
    return Object.freeze({
      dashboard:async function(){
        const result=await rpc('inventory_dashboard');
        if(result.error)throw new Error('No se pudo consultar inventarios.');
        return result.data;
      },
      assetPage:async function(filters){
        guard(false);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const locationId=filters?.locationId??null,unlocated=filters?.unlocated??false;
        if((locationId!==null&&(typeof locationId!=='string'||!uuid.test(locationId)))||typeof unlocated!=='boolean'||(locationId!==null&&unlocated))
          throw new Error('Filtro de ubicación inválido.');
        const sortKey=filters?.sort??'equipo',cursor=filters?.cursor??null;
        if(!['equipo','folio','serie','estado'].includes(sortKey)||
          (cursor!==null&&(typeof cursor!=='string'||!/^[0-9a-f]{1,4096}$/.test(cursor))))
          throw new Error('Orden o cursor inválido.');
        const result=await rpc('inventory_asset_page',{
          p_query:filters.query,p_category:filters.category||null,p_state:filters.state||null,p_after:null,
          p_location:locationId,p_unlocated:unlocated,p_sort:sortKey,p_cursor:cursor
        });
        if(result.error)throw new Error('No se pudo consultar el catálogo.');
        return result.data;
      },
      assetDetail:async function(id){
        const result=await rpc('inventory_asset_detail',{p_asset:id});
        if(result.error)throw new Error('No se pudo consultar el activo.');
        return result.data;
      },
      personPage:async function(filters){
        const result=await rpc('inventory_person_page',{
          p_query:filters.query,p_active:filters.active,p_after:filters.after||null
        });
        if(result.error)throw new Error('No se pudo consultar empleados.');
        return result.data;
      },
      personDetail:async function(id,custodyOffset,historyOffset){
        const result=await rpc('inventory_person_detail',{
          p_person:id,p_custody_offset:custodyOffset,p_history_offset:historyOffset
        });
        if(result.error)throw new Error('No se pudo consultar la ficha de empleado.');
        return result.data;
      },
      maintenanceAlerts:async function(asOf,filter='all',offset=0){
        guard(false);
        if(typeof asOf!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(asOf)||!['all','review','overdue','open'].includes(filter)||
          !Number.isSafeInteger(offset)||offset<0||offset>100000||offset%25!==0)throw new Error('Consulta de seguimiento inválida.');
        const result=await rpc('inventory_maintenance_alerts',{p_as_of:asOf,p_filter:filter,p_offset:offset});
        if(result.error)throw new Error('No se pudo consultar el seguimiento de mantenimiento.');
        return result.data;
      },
      maintenanceHistory:async function(scope,offset=0){
        guard(false);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const id=v=>typeof v==='string'&&uuid.test(v);
        if(!scope||![scope.assetId,scope.taskId,scope.linkId].every(id)||!Number.isSafeInteger(offset)||offset<0||offset>100000||offset%25!==0)
          throw new Error('Consulta de mantenimiento inválida.');
        const result=await rpc('inventory_maintenance_history',{p_asset:scope.assetId,p_task:scope.taskId,p_link:scope.linkId,p_offset:offset});
        if(result.error)throw new Error('No se pudo consultar el mantenimiento.');
        return result.data;
      },
      changeMaintenance:async function(request){
        guard(true);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const id=v=>typeof v==='string'&&uuid.test(v);
        if(!request||![request.requestId,request.assetId,request.taskId,request.linkId].every(id)||request.confirmed!==true||
          !['start','close'].includes(request.action)||(request.action==='start'
          ?(request.cycleId!==null||!['preventive','corrective','diagnostic'].includes(request.kind)||request.outcome!==null)
          :(!id(request.cycleId)||request.kind!==null||!['work_completed','no_fault_found','not_resolved','cancelled'].includes(request.outcome))))
          throw new Error('Mantenimiento inválido.');
        const payload={p_request:request.requestId,p_asset:request.assetId,p_task:request.taskId,p_link:request.linkId,
          p_action:request.action,p_cycle:request.cycleId,p_kind:request.kind,p_outcome:request.outcome,p_confirmed:true};
        try{
          const result=await rpc('inventory_change_maintenance',payload);
          if(result.error)return ['22023','23502','23503','23505','23514','42501'].includes(result.error.code)?{status:'rejected'}:{status:'unknown'};
          return result.data===(request.action==='start'?payload.p_request:payload.p_cycle)?{status:'saved',resultId:result.data}:{status:'unknown'};
        }catch(_){return {status:'unknown'};}
      },
      taskAssetHistory:async function(taskId,offset=0){
        guard(false);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(typeof taskId!=='string'||!uuid.test(taskId)||!Number.isSafeInteger(offset)||offset<0||offset>100000||offset%25!==0)
          throw new Error('Consulta inválida.');
        const result=await rpc('inventory_task_asset_history',{p_task:taskId,p_offset:offset});
        if(result.error)throw new Error('No se pudieron consultar activos vinculados.');
        return result.data;
      },
      assetTaskHistory:async function(assetId,offset=0){
        guard(false);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(typeof assetId!=='string'||!uuid.test(assetId)||!Number.isSafeInteger(offset)||offset<0||offset>100000||offset%25!==0)
          throw new Error('Consulta inválida.');
        const result=await rpc('inventory_asset_task_history',{p_asset:assetId,p_offset:offset});
        if(result.error)throw new Error('No se pudieron consultar tareas vinculadas.');
        return result.data;
      },
      taskCandidates:async function(assetId,query='',after=null){
        guard(true);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(typeof assetId!=='string'||!uuid.test(assetId)||typeof query!=='string'||query.length>120||
          (after!==null&&(typeof after!=='string'||!uuid.test(after))))throw new Error('Consulta inválida.');
        const result=await rpc('inventory_task_candidates',{p_asset:assetId,p_query:query,p_after:after});
        if(result.error)throw new Error('No se pudieron consultar tareas de IT.');
        return result.data;
      },
      changeTaskLink:async function(request){
        guard(true);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const id=v=>typeof v==='string'&&uuid.test(v);
        if(!request||![request.requestId,request.assetId,request.taskId].every(id)||!['link','unlink'].includes(request.action)||
          (request.action==='link'?request.linkId!==null:!id(request.linkId)))throw new Error('Vinculación inválida.');
        const payload={p_request:request.requestId,p_asset:request.assetId,p_task:request.taskId,p_action:request.action,p_link:request.linkId};
        try{
          const result=await rpc('inventory_change_task_link',payload);
          if(result.error)return ['22023','23502','23503','23505','23514','42501'].includes(result.error.code)?{status:'rejected'}:{status:'unknown'};
          return result.data===(request.action==='link'?payload.p_request:payload.p_link)?{status:'saved',resultId:result.data}:{status:'unknown'};
        }catch(_){return {status:'unknown'};}
      },
      responsivaReferencesAllowed:admin,
      responsivaReference:async function(scope){
        guard(true);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(!scope||![scope.assignmentId,scope.movementId,scope.draftId].every(v=>typeof v==='string'&&uuid.test(v)))
          throw new Error('Preparación inválida.');
        const result=await rpc('inventory_responsiva_reference',{p_assignment:scope.assignmentId,p_movement:scope.movementId,p_draft:scope.draftId});
        if(result.error)throw new Error('No se pudo verificar la referencia.');
        return result.data;
      },
      registerResponsivaReference:async function(request){
        guard(true);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(!request||request.confirmed!==true||![request.requestId,request.assignmentId,request.movementId,request.draftId,
          request.webId,request.libraryId,request.fileId].every(v=>typeof v==='string'&&uuid.test(v)))
          throw new Error('Referencia inválida.');
        const payload={p_request:request.requestId,p_assignment:request.assignmentId,p_movement:request.movementId,
          p_draft:request.draftId,p_web:request.webId,p_library:request.libraryId,p_file:request.fileId,p_confirmed:true};
        try{
          const result=await rpc('inventory_register_responsiva_reference',payload);
          if(result.error)return ['22023','23502','23503','23505','23514','42501'].includes(result.error.code)?{status:'rejected'}:{status:'unknown'};
          return result.data===payload.p_request?{status:'saved',resultId:result.data}:{status:'unknown'};
        }catch(_){return {status:'unknown'};}
      },
      changeResponsivaReference:async function(request){
        guard(true);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const id=v=>typeof v==='string'&&uuid.test(v);
        if(!request||request.confirmed!==true||![request.requestId,request.assignmentId,request.movementId,request.draftId,request.expectedId].every(id)||
          !['correct','void','restore'].includes(request.action)||!['wrong_file','wrong_library','wrong_movement','review_failed','other_verified'].includes(request.reason)||
          (request.action==='void'?![request.webId,request.libraryId,request.fileId].every(v=>v===null):![request.webId,request.libraryId,request.fileId].every(id)))
          throw new Error('Cambio de referencia inválido.');
        const payload={p_request:request.requestId,p_assignment:request.assignmentId,p_movement:request.movementId,p_draft:request.draftId,
          p_expected:request.expectedId,p_action:request.action,p_reason:request.reason,p_web:request.webId,p_library:request.libraryId,p_file:request.fileId,p_confirmed:true};
        try{
          const result=await rpc('inventory_change_responsiva_reference',payload);
          if(result.error)return ['22023','23502','23503','23505','23514','42501'].includes(result.error.code)?{status:'rejected'}:{status:'unknown'};
          return result.data===payload.p_request?{status:'saved',resultId:result.data}:{status:'unknown'};
        }catch(_){return {status:'unknown'};}
      },
      responsivaEvents:async function(assignmentId){
        guard(false);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(typeof assignmentId!=='string'||!uuid.test(assignmentId))throw new Error('Asignación inválida.');
        const result=await rpc('inventory_responsiva_events',{p_assignment:assignmentId});
        if(result.error)throw new Error('No se pudo consultar la preparación de responsivas.');
        return result.data;
      },
      responsivaContext:async function(scope){
        guard(false);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(!scope||![scope.assignmentId,scope.movementId,scope.draftId].every(id=>typeof id==='string'&&uuid.test(id)))
          throw new Error('Preparación inválida.');
        const result=await rpc('inventory_responsiva_context',{p_assignment:scope.assignmentId,p_movement:scope.movementId,p_draft:scope.draftId});
        if(result.error)throw new Error('No se pudo verificar el contexto de la responsiva.');
        return result.data;
      },
      createResponsivaDraft:async function(request){
        guard(false);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(!request||![request.requestId,request.assignmentId,request.movementId].every(id=>typeof id==='string'&&uuid.test(id)))
          throw new Error('Solicitud inválida.');
        const payload={p_request:request.requestId,p_assignment:request.assignmentId,p_movement:request.movementId};
        try{
          const result=await rpc('inventory_create_responsiva_draft',payload);
          if(result.error){
            if(['22023','23502','23503','23505','23514','42501'].includes(result.error.code))return {status:'rejected'};
            return {status:'unknown'};
          }
          return result.data===payload.p_request?{status:'saved',resultId:result.data}:{status:'unknown'};
        }catch(_){return {status:'unknown'};}
      },
      linkedCustodyHistory:async function(scope,offset){
        guard(false);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const asset=scope?.assetId??null,person=scope?.personId??null;
        if((asset===null)===(person===null)||![asset,person].every(id=>id===null||typeof id==='string'&&uuid.test(id))||
          !Number.isSafeInteger(offset)||offset<0||offset>100000||offset%25!==0)throw new Error('Consulta inválida.');
        const result=await rpc('inventory_linked_custody_history',{p_asset:asset,p_person:person,p_offset:offset});
        if(result.error)throw new Error('No se pudo consultar la custodia indirecta.');
        return result.data;
      },
      stockPage:async function(query,after,locationId=null){
        guard(false);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(typeof query!=='string'||query.length>180||(after!==null&&(typeof after!=='string'||!uuid.test(after)))||
          (locationId!==null&&(typeof locationId!=='string'||!uuid.test(locationId))))
          throw new Error('Filtro de existencias inválido.');
        const result=await rpc('inventory_stock_page',{p_query:query,p_after:after,p_location:locationId});
        if(result.error)throw new Error('No se pudo consultar existencias.');
        return result.data;
      },
      stockDetail:async function(id,offset){
        guard(false);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(typeof id!=='string'||!uuid.test(id)||!Number.isSafeInteger(offset)||offset<0||offset>100000||offset%25!==0)
          throw new Error('Consulta inválida.');
        const result=await rpc('inventory_stock_detail',{p_stock:id,p_offset:offset});
        if(result.error)throw new Error('No se pudo consultar la existencia.');
        return result.data;
      },
      stockCountHistory:async function(id,offset){
        guard(false);
        if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||!Number.isSafeInteger(offset)||offset<0||offset>100000||offset%25!==0)throw new Error('Consulta inválida.');
        const result=await rpc('inventory_stock_count_history',{p_stock:id,p_offset:offset});
        if(result.error)throw new Error('No se pudo consultar conteos.');
        return result.data;
      },
      recordStockCount:async function(request){
        guard(true);
        const valid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
        const qty=v=>Number.isSafeInteger(v)&&v>=0&&v<=2147483647;
        if(!request||!valid(request.id)||!valid(request.requestId)||!qty(request.expected)||!qty(request.counted)||
          !Number.isSafeInteger(request.revision)||request.revision<1||request.revision>=Number.MAX_SAFE_INTEGER||
          !['observe','reconcile'].includes(request.action)||request.confirmed!==true||
          request.action==='reconcile'&&request.expected===request.counted)throw new Error('Conteo inválido.');
        const payload={p_request:request.requestId,p_stock:request.id,p_expected:request.expected,p_revision:request.revision,
          p_counted:request.counted,p_action:request.action,p_confirmed:true};
        try{
          const result=await rpc('inventory_record_stock_count',payload);
          if(result.error){
            if(result.error.code==='40001')return {status:'stale'};
            if(['22023','23502','23503','23505','23514','42501','P0001'].includes(result.error.code))return {status:'rejected'};
            return {status:'unknown'};
          }
          return result.data===payload.p_request?{status:'saved',resultId:result.data}:{status:'unknown'};
        }catch(_){return {status:'unknown'};}
      },
      lookupStockCount:async function(id){
        guard(false);
        const valid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
        const qty=v=>Number.isSafeInteger(v)&&v>=0&&v<=2147483647;
        if(!valid(id))throw new Error('Solicitud inválida.');
        await who();guard(false);
        const result=await client.from('inventory_stock_counts').select('request_id,stock_id,registered_quantity,counted_quantity,action,movement_id,occurred_at')
          .eq('request_id',id).eq('actor_id',owner).maybeSingle();
        await who();guard(false);
        if(result.error)throw new Error('No se pudo verificar el conteo.');
        const r=result.data;
        if(r&&(!valid(r.request_id)||r.request_id.toLowerCase()!==id.toLowerCase()||!valid(r.stock_id)||
          !qty(r.registered_quantity)||!qty(r.counted_quantity)||!['observe','reconcile'].includes(r.action)||
          (r.action==='observe'?r.movement_id!==null:!valid(r.movement_id)||r.registered_quantity===r.counted_quantity)||
          typeof r.occurred_at!=='string'||!Number.isFinite(Date.parse(r.occurred_at))))throw new Error('Respuesta inválida.');
        return r;
      },
      stockTransferCandidates:async function(id){
        guard(true);
        if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw new Error('Origen inválido.');
        const result=await rpc('inventory_stock_transfer_candidates',{p_from:id});
        if(result.error)throw new Error('No se pudieron consultar destinos.');
        return result.data;
      },
      transferStock:async function(request){
        guard(true);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const quantity=v=>Number.isSafeInteger(v)&&v>=0&&v<=2147483647;
        if(!request||![request.requestId,request.fromId,request.toId].every(v=>typeof v==='string'&&uuid.test(v))||
          request.fromId.toLowerCase()===request.toId.toLowerCase()||request.confirmed!==true||
          !quantity(request.units)||request.units===0||!quantity(request.expectedFrom)||!quantity(request.expectedTo)||
          request.units>request.expectedFrom||!quantity(request.expectedTo+request.units))throw new Error('Transferencia inválida.');
        const payload={p_request:request.requestId,p_from:request.fromId,p_to:request.toId,p_units:request.units,
          p_expected_from:request.expectedFrom,p_expected_to:request.expectedTo,p_confirmed:true};
        try{
          const result=await rpc('inventory_transfer_stock',payload);
          if(result.error){
            if(result.error.code==='40001')return {status:'stale'};
            if(['22023','23502','23503','23505','23514','42501','P0001'].includes(result.error.code))return {status:'rejected'};
            return {status:'unknown'};
          }
          return result.data===payload.p_request?{status:'saved',resultId:result.data}:{status:'unknown'};
        }catch(_){return {status:'unknown'};}
      },
      lookupStockTransfer:async function(id){
        guard(false);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(typeof id!=='string'||!uuid.test(id))throw new Error('Solicitud inválida.');
        await who();guard(false);
        const result=await client.from('inventory_stock_transfers').select('request_id,from_stock_id,to_stock_id,units,occurred_at')
          .eq('request_id',id).eq('actor_id',owner).maybeSingle();
        await who();guard(false);
        if(result.error)throw new Error('No se pudo verificar la transferencia.');
        const row=result.data;
        if(row&&(![row.request_id,row.from_stock_id,row.to_stock_id].every(v=>typeof v==='string'&&uuid.test(v))||
          row.request_id.toLowerCase()!==id.toLowerCase()||row.from_stock_id===row.to_stock_id||
          !Number.isSafeInteger(row.units)||row.units<=0||row.units>2147483647||
          typeof row.occurred_at!=='string'||!Number.isFinite(Date.parse(row.occurred_at))))throw new Error('Respuesta inválida.');
        return row;
      },
      activeProducts:async function(){
        guard(true);await who();guard(true);
        const result=await client.from('inventory_products').select('id,label,part_number,category_code,active',{count:'exact'})
          .eq('active',true).order('label',{ascending:true}).order('id',{ascending:true}).limit(501);
        await who();guard(true);
        if(result.error||!Array.isArray(result.data)||result.data.length>500||result.count!==result.data.length)
          throw new Error('No se pudo verificar el catálogo de productos.');
        return result.data;
      },
      createStock:async function(request){
        guard(true);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(!request||![request.requestId,request.id,request.productId,request.locationId].every(v=>typeof v==='string'&&uuid.test(v)))
          throw new Error('Alta de existencia inválida.');
        const payload={p_request:request.requestId,p_stock:request.id,p_product:request.productId,p_location:request.locationId};
        try{
          const result=await rpc('inventory_create_stock',payload);
          if(result.error){
            if(result.error.code==='23505')return {status:'duplicate'};
            if(['22023','23502','23503','23514','42501','P0001'].includes(result.error.code))return {status:'rejected'};
            return {status:'unknown'};
          }
          return result.data===payload.p_stock?{status:'saved',resultId:result.data}:{status:'unknown'};
        }catch(_){return {status:'unknown'};}
      },
      stockOperation:async function(request){
        guard(request?.reason==='adjustment');
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(!request||![request.requestId,request.id].every(v=>typeof v==='string'&&uuid.test(v))||
          !['receipt','issue','adjustment'].includes(request.reason)||!Number.isSafeInteger(request.delta)||request.delta===0||
          Math.abs(request.delta)>2147483647||request.reason==='receipt'&&request.delta<0||request.reason==='issue'&&request.delta>0)
          throw new Error('Movimiento de existencias inválido.');
        const payload={p_request:request.requestId,p_action:'stock',p_subject:request.id,p_related:null,p_delta:request.delta,p_reason:request.reason};
        try{
          const result=await rpc('inventory_operation',payload);
          if(result.error){
            if(['22023','23502','23503','23505','23514','42501','P0001'].includes(result.error.code))return {status:'rejected'};
            return {status:'unknown'};
          }
          return typeof result.data==='string'&&uuid.test(result.data)?{status:'saved',resultId:result.data}:{status:'unknown'};
        }catch(_){return {status:'unknown'};}
      },
      locationFilterOptions:async function(){
        guard(false);await who();guard(false);
        const result=await client.from('inventory_locations').select('id,name,active',{count:'exact'})
          .order('name',{ascending:true}).order('id',{ascending:true}).limit(501);
        await who();guard(false);
        if(result.error||!Array.isArray(result.data)||result.data.length>500||result.count!==result.data.length)
          throw new Error('No se pudo verificar el listado de ubicaciones.');
        return result.data;
      },
      activeLocations:async function(){
        guard(false);await who();guard(false);
        const result=await client.from('inventory_locations').select('id,name,active',{count:'exact'})
          .eq('active',true).order('name',{ascending:true}).order('id',{ascending:true}).limit(501);
        await who();guard(false);
        if(result.error||!Array.isArray(result.data)||result.data.length>500||result.count!==result.data.length)throw new Error('No se pudo verificar el catálogo de ubicaciones.');
        return result.data;
      },
      referencePage:async function(entity,query,after){
        guard(true);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(!['location','product'].includes(entity)||typeof query!=='string'||query.length>160||
          (after!==null&&(typeof after!=='string'||!uuid.test(after))))throw new Error('Filtro de catálogo inválido.');
        await who();guard(true);
        const isLocation=entity==='location',name=isLocation?'name':'label';
        let req=client.from(isLocation?'inventory_locations':'inventory_products')
          .select(isLocation?'id,name,active,revision':'id,label,category_code,part_number,active,revision')
          .order('id',{ascending:true}).limit(26);
        if(after!==null)req=req.gt('id',after);
        // Escape LIKE metacharacters; no raw PostgREST filter expressions.
        if(query.trim())req=req.ilike(name,'%'+query.trim().replace(/[\\%_]/g,ch=>'\\'+ch)+'%');
        const result=await req;await who();guard(true);
        if(result.error||!Array.isArray(result.data)||result.data.length>26)throw new Error('No se pudo consultar el catálogo.');
        return {rows:result.data.slice(0,25),more:result.data.length===26};
      },
      previewFolio:async function(category){
        guard(false);
        if(typeof category!=='string'||!['accessory','battery','charger'].includes(category))
          throw new Error('Categoría de folio inválida.');
        await who();guard(false);
        const result=await rpc('inventory_folio_preview',{p_category:category});
        await who();guard(false);
        if(result.error)throw new Error('No se pudo consultar el folio.');
        if(typeof result.data!=='string'||!/^[A-Z]{3}-[0-9]{6,10}$/.test(result.data))
          throw new Error('Folio previsto inválido.');
        return result.data;
      },
      saveRecord:async function(request){
        guard(['location','product'].includes(request?.entity));
        const allowed=request?.entity==='asset'
          ? ['category_code','location_id','asset_tag','serial_number','brand','model','model_number','device_name','ip_address','operational_state']
          : request?.entity==='person'?['display_name','employee_code','company']:
            request?.entity==='location'?['name']:request?.entity==='product'?['category_code','label','part_number']:null;
        const newSim=request?.entity==='asset'&&request.expected===0&&request.fields?.category_code==='sim';
        if(newSim)allowed.push('iccid','chip_code','phone_number','notes');
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(!allowed||typeof request.id!=='string'||!uuid.test(request.id)||typeof request.requestId!=='string'||!uuid.test(request.requestId)||
          !Number.isSafeInteger(request.expected)||request.expected<0||request.expected>=Number.MAX_SAFE_INTEGER||
          !request.fields||typeof request.fields!=='object'||Array.isArray(request.fields)||!Object.keys(request.fields).length||
          Object.entries(request.fields).some(([k,v])=>!allowed.includes(k)||(v!==null&&typeof v!=='string')))
          throw new Error('Solicitud de inventario inválida.');
        try{
          const result=await rpc('inventory_save_record',{
            p_request:request.requestId,p_entity:request.entity,p_id:request.id,p_expected:request.expected,p_fields:{...request.fields}
          });
          if(result.error){
            if(result.error.code==='40001')return {status:'stale'};
            if(newSim&&result.error.code==='23505')return {status:'duplicate'};
            if(['22023','23502','23503','23505','23514','42501','P0001'].includes(result.error.code))return {status:'rejected'};
            return {status:'unknown'};
          }
          return result.data===request.expected+1?{status:'saved',revision:result.data}:{status:'unknown'};
        }catch(_){return {status:'unknown'};}
      },
      deleteCatalogRecord:async function(request){
        guard(true);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(!request||!['location','product'].includes(request.entity)||typeof request.requestId!=='string'||!uuid.test(request.requestId)||
          typeof request.id!=='string'||!uuid.test(request.id)||!Number.isSafeInteger(request.expected)||request.expected<1||request.expected>=Number.MAX_SAFE_INTEGER)
          throw new Error('Solicitud de eliminación inválida.');
        try{
          const result=await rpc('inventory_delete_catalog_record',{
            p_request:request.requestId,p_entity:request.entity,p_id:request.id,p_expected:request.expected
          });
          if(result.error){
            if(result.error.code==='40001')return {status:'stale'};
            if(['22023','23502','23503','23505','23514','42501','P0001'].includes(result.error.code))return {status:'rejected'};
            return {status:'unknown'};
          }
          return result.data===request.expected+1?{status:'saved',revision:result.data}:{status:'unknown'};
        }catch(_){return {status:'unknown'};}
      },
      groupTransferPreview:async function(id){
        guard(true);
        if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw new Error('Equipo inválido.');
        const result=await rpc('inventory_group_transfer_preview',{p_parent:id});
        if(result.error)throw new Error('Conjunto no disponible.');
        return result.data;
      },
      transferGroup:async function(request){
        guard(true);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
        const valid=v=>typeof v==='string'&&uuid.test(v);
        if(!request||![request.requestId,request.parentId,request.from,request.to].every(valid)||request.from===request.to||
          request.confirmed!==true||!Array.isArray(request.members)||request.members.length<2||request.members.length>51||
          !request.members.every(m=>m&&valid(m.asset_id)&&Number.isSafeInteger(m.revision)&&m.revision>0&&m.revision<Number.MAX_SAFE_INTEGER&&
            (m.asset_id===request.parentId?m.link_id===null:valid(m.link_id))))throw new Error('Solicitud de conjunto inválida.');
        const payload={p_request:request.requestId,p_parent:request.parentId,p_from:request.from,p_to:request.to,
          p_members:request.members,p_confirmed:true};
        try{
          const result=await rpc('inventory_transfer_group',payload);
          if(result.error){
            if(result.error.code==='40001')return {status:'stale'};
            if(['22023','22P02','23502','23503','23505','23514','42501','P0001'].includes(result.error.code))return {status:'rejected'};
            return {status:'unknown'};
          }
          return result.data===payload.p_request?{status:'saved',resultId:result.data}:{status:'unknown'};
        }catch(_){return {status:'unknown'};}
      },
      lookupGroupTransfer:async function(id){
        guard(false);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(typeof id!=='string'||!uuid.test(id))throw new Error('Solicitud inválida.');
        await who();guard(false);
        const result=await client.from('inventory_group_transfers').select('request_id,parent_asset_id,from_id,to_id,members,occurred_at')
          .eq('request_id',id).eq('actor_id',owner).maybeSingle();
        await who();guard(false);
        if(result.error)throw new Error('No se pudo verificar el traslado.');
        const row=result.data;
        if(row&&(![row.request_id,row.parent_asset_id,row.from_id,row.to_id].every(v=>typeof v==='string'&&uuid.test(v))||
          row.request_id.toLowerCase()!==id.toLowerCase()||row.from_id===row.to_id||!Array.isArray(row.members)||row.members.length<2||row.members.length>51||
          typeof row.occurred_at!=='string'||!Number.isFinite(Date.parse(row.occurred_at))))throw new Error('Respuesta inválida.');
        return row;
      },
      transferAsset:async function(request){
        guard(false);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const validLocation=v=>v===null||typeof v==='string'&&uuid.test(v);
        if(!request||typeof request.id!=='string'||!uuid.test(request.id)||typeof request.requestId!=='string'||!uuid.test(request.requestId)||
          !Number.isSafeInteger(request.expected)||request.expected<1||request.expected>=Number.MAX_SAFE_INTEGER||
          !validLocation(request.from)||!validLocation(request.to)||request.from?.toLowerCase()===request.to?.toLowerCase()||
          !['relocation','register','correction'].includes(request.reason)||
          request.reason==='relocation'&&(request.from===null||request.to===null)||
          request.reason==='register'&&(request.from!==null||request.to===null))throw new Error('Solicitud de ubicación inválida.');
        const payload={p_request:request.requestId,p_asset:request.id,p_expected:request.expected,p_from:request.from,p_to:request.to,p_reason:request.reason};
        try{
          const result=await rpc('inventory_transfer_asset',payload);
          if(result.error){
            if(result.error.code==='40001')return {status:'stale'};
            if(['22023','23502','23503','23505','23514','42501','P0001'].includes(result.error.code))return {status:'rejected'};
            return {status:'unknown'};
          }
          return result.data===payload.p_expected+1?{status:'saved',resultId:payload.p_asset,revision:result.data}:{status:'unknown'};
        }catch(_){return {status:'unknown'};}
      },
      transferHistory:async function(id,beforeRevision=null){
        guard(false);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(typeof id!=='string'||!uuid.test(id)||(beforeRevision!==null&&(!Number.isSafeInteger(beforeRevision)||beforeRevision<2)))
          throw new Error('Consulta de ubicaciones inválida.');
        const result=await rpc('inventory_transfer_history',{p_asset:id,p_before_revision:beforeRevision});
        if(result.error)throw new Error('No se pudo consultar el historial de ubicaciones.');
        return result.data;
      },
      retireAsset:async function(request){
        guard(true);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(!request||typeof request.id!=='string'||!uuid.test(request.id)||typeof request.requestId!=='string'||!uuid.test(request.requestId)||
          !Number.isSafeInteger(request.expected)||request.expected<1||request.expected>=Number.MAX_SAFE_INTEGER||
          !['obsolete','irreparable','lease_end','other_approved'].includes(request.reason))
          throw new Error('Solicitud de baja inválida.');
        const payload={p_request:request.requestId,p_asset:request.id,p_expected:request.expected,p_reason:request.reason};
        try{
          const result=await rpc('inventory_retire_asset',payload);
          if(result.error){
            if(result.error.code==='40001')return {status:'stale'};
            if(['22023','23502','23503','23505','23514','42501','P0001'].includes(result.error.code))return {status:'rejected'};
            return {status:'unknown'};
          }
          return result.data===payload.p_expected+1?{status:'saved',resultId:payload.p_asset,revision:result.data}:{status:'unknown'};
        }catch(_){return {status:'unknown'};}
      },
      saveIdentifiers:async function(request){
        guard(false);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const allowed=['imei1','imei2','iccid','chip_code','phone_number','part_number','notes'];
        if(!request||typeof request.id!=='string'||!uuid.test(request.id)||typeof request.requestId!=='string'||!uuid.test(request.requestId)||
          !Number.isSafeInteger(request.expected)||request.expected<1||request.expected>=Number.MAX_SAFE_INTEGER||
          !request.fields||typeof request.fields!=='object'||Array.isArray(request.fields)||!Object.keys(request.fields).length||
          Object.entries(request.fields).some(([k,v])=>!allowed.includes(k)||(v!==null&&typeof v!=='string')))
          throw new Error('Solicitud de identificadores inválida.');
        const payload={p_request:request.requestId,p_asset:request.id,p_expected:request.expected,p_fields:{...request.fields}};
        try{
          const result=await rpc('inventory_save_identifiers',payload);
          if(result.error){
            if(result.error.code==='40001')return {status:'stale'};
            if(result.error.code==='23505')return {status:'duplicate'};
            if(['22023','23502','23503','23514','42501','P0001'].includes(result.error.code))return {status:'rejected'};
            return {status:'unknown'};
          }
          return result.data===payload.p_expected+1?{status:'saved',revision:result.data}:{status:'unknown'};
        }catch(_){return {status:'unknown'};}
      },
      assignmentOperation:function(request){return assetMovement(request,['assign','return']);},
      linkOperation:function(request){return assetMovement(request,['link','unlink']);},
      linkHistory:async function(id,offset){
        guard(false);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(typeof id!=='string'||!uuid.test(id)||!Number.isSafeInteger(offset)||offset<0||offset>100000||offset%25!==0)
          throw new Error('Consulta de vínculos inválida.');
        await who();guard(false);
        const result=await client.from('inventory_asset_links')
          .select('id,parent_asset_id,child_asset_id,linked_at,unlinked_at,parent:inventory_assets!parent_asset_id(id,category_code,brand,model,serial_number,asset_tag),child:inventory_assets!child_asset_id(id,category_code,brand,model,serial_number,asset_tag)')
          .or('parent_asset_id.eq.'+id+',child_asset_id.eq.'+id)
          .order('linked_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+25);
        await who();guard(false);
        if(result.error||!Array.isArray(result.data)||result.data.length>26)
          throw new Error('No se pudo consultar el historial de vínculos.');
        return {rows:result.data.slice(0,25),more:result.data.length>25};
      },
      lookupMovement:async function(id){
        guard(false);
        const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if(typeof id!=='string'||!uuid.test(id))throw new Error('Identificador de solicitud inválido.');
        await who();guard(false);
        const result=await client.from('inventory_audit').select('request_id,action,subject_id,result_id,occurred_at,delta,reason,import_source_key,import_source_row')
          .eq('request_id',id).eq('actor_id',owner).in('action',['assign','return','link','unlink','stock']).maybeSingle();
        await who();guard(false);
        if(result.error)throw new Error('No se pudo verificar el movimiento.');
        if(result.data&&(result.data.request_id.toLowerCase()!==id.toLowerCase()||!['assign','return','link','unlink','stock'].includes(result.data.action)||
          (result.data.action==='stock'&&(!Number.isSafeInteger(result.data.delta)||result.data.delta===0||!['receipt','issue','adjustment'].includes(result.data.reason)))||
          !(result.data.import_source_key===null&&result.data.import_source_row===null||
            result.data.action==='link'&&['ESCANER.XLSX|BATERIAS','ESCANER.XLSX|SIM'].includes(result.data.import_source_key)&&Number.isSafeInteger(result.data.import_source_row)&&result.data.import_source_row>=3&&result.data.import_source_row<=10002)||
          ![result.data.subject_id,result.data.result_id].every(v=>typeof v==='string'&&uuid.test(v))))
          throw new Error('Respuesta de movimiento inválida.');
        return result.data;
      },
      lookupRecord:async function(id){
        guard(false);
        if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
          throw new Error('Identificador de solicitud inválido.');
        await who();guard(false);
        const result=await client.from('inventory_record_audit')
          .select('request_id,entity,record_id,new_revision,occurred_at,import_source_key,import_source_row,retirement_reason,retirement_previous_state,transfer_reason,transfer_from_id,transfer_to_id').eq('request_id',id).eq('actor_id',owner)
          .in('entity',admin?['asset','person','location','product','stock']:['asset','person']).maybeSingle();
        await who();guard(false);
        if(result.error)throw new Error('No se pudo verificar la solicitud.');
        const locationId=v=>v===null||typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
        const validTransfer=r=>r.transfer_reason===null&&r.transfer_from_id===null&&r.transfer_to_id===null||
          r.entity==='asset'&&r.new_revision>=2&&r.import_source_key===null&&r.retirement_reason===null&&
          locationId(r.transfer_from_id)&&locationId(r.transfer_to_id)&&r.transfer_from_id!==r.transfer_to_id&&
          (r.transfer_reason==='relocation'&&r.transfer_from_id!==null&&r.transfer_to_id!==null||
            r.transfer_reason==='register'&&r.transfer_from_id===null&&r.transfer_to_id!==null||r.transfer_reason==='correction');
        if(result.data&&(!validTransfer(result.data)||result.data.request_id.toLowerCase()!==id.toLowerCase()||!(admin?['asset','person','location','product','stock']:['asset','person']).includes(result.data.entity)||
          !Number.isSafeInteger(result.data.new_revision)||result.data.new_revision<1||
          !(result.data.import_source_key===null&&result.data.import_source_row===null||
            result.data.entity==='product'&&result.data.new_revision===1&&['IMPRESORA.XLSX|CABLE ALIMENTACION DC','IMPRESORA.XLSX|CABLE DE LINEA','IMPRESORA.XLSX|CABLE TRANSF DATOS','IMPRESORA.XLSX|ADAPTADOR BASE'].includes(result.data.import_source_key)&&Number.isSafeInteger(result.data.import_source_row)&&result.data.import_source_row>=3&&result.data.import_source_row<=10002)||
          !(result.data.retirement_reason===null&&result.data.retirement_previous_state===null||
            result.data.entity==='asset'&&result.data.new_revision>=2&&result.data.import_source_key===null&&
            ['obsolete','irreparable','lease_end','other_approved'].includes(result.data.retirement_reason)&&
            ['unknown','operational','repair','in_storage','warranty','damaged','return_to_puebla'].includes(result.data.retirement_previous_state))))
          throw new Error('Respuesta de solicitud inválida.');
        return result.data;
      },
      importFlow:function(){
        guard(true);
        if(!window.InventoryImport)throw new Error('Importador no disponible.');
        return window.InventoryImport.createFlow({auth:{getUser:who},rpc:rpc});
      },
      lookupBatch:async function(id){
        guard(true);
        if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw new Error('Identificador de lote inválido.');
        await who();guard(true);
        const result=await client.from('inventory_imports').select('id,row_count,committed_at').eq('id',id).maybeSingle();
        await who();guard(true);
        if(result.error)throw new Error('No se pudo consultar el lote.');
        return result.data;
      },
      onInvalidated:function(callback){
        guard(false);
        const registration=client.auth.onAuthStateChange(function(event,next){
          if(event==='SIGNED_OUT'||(next&&next.user&&next.user.id!==owner)){
            callback();
          }
        });
        return function(){registration.data.subscription.unsubscribe();};
      }
    });
  }

  window.DB = {
    inventoryAccess: inventoryAccess,
    specialMessagePair: specialMessagePair,
    specialMessageAction: specialMessageAction,
    deleteSpecialMessage: deleteSpecialMessage,
    specialMessageHistory: specialMessageHistory,
    specialMessagePending: specialMessagePending,
    specialMessageGet: specialMessageGet,
    specialMessagePhotos: specialMessagePhotos,
    prepareSpecialMessagePhoto: prepareSpecialMessagePhoto,
    uploadSpecialMessagePhoto: uploadSpecialMessagePhoto,
    getProfilePreview: getProfilePreview,
    portalNotificationCount: portalNotificationCount,
    portalNotificationPage: portalNotificationPage,
    portalNotificationRead: portalNotificationRead,
    portalNotificationDismiss: portalNotificationDismiss,
    portalNotificationsDismissRead: portalNotificationsDismissRead,
    portalNotificationsReadAll: portalNotificationsReadAll,
    STATUSES: STATUSES,
    PRIORITIES: PRIORITIES,
    AVATAR_COLORS: AVATAR_COLORS,
    PRIVATE_SPACE_MAX_PHOTOS: MAX_PRIVATE_SPACE_IMAGES,
    PRIVATE_SPACE_PHOTO_MAX_SIZE: MAX_PRIVATE_SPACE_IMAGE_SIZE,
    LIBRARY_MAX_FILE_SIZE: MAX_LIBRARY_FILE_SIZE,
    escapeHtml: escapeHtml,

    init: init,
    login: login,
    signup: signup,
    logout: logout,
    retryPending: retryPending,
    refreshData: refreshData,
    ensureData: ensureData,
    hasData: hasData,

    getSessionUser: getSessionUser,
    isAuthenticated: isAuthenticated,
    isReady: isReady,
    getUser: getUser,
    getPrivateSpaceUser: getPrivateSpaceUser,
    getTaskUser: getTaskUser,
    getUsers: getUsers,
    getTask: getTask,
    getTasks: getTasks,
    getResources: getResources,
    getResource: getResource,
    getResourceFavorites: getResourceFavorites,
    isResourceFavorite: isResourceFavorite,
    toggleResourceFavorite: toggleResourceFavorite,
    getTaskHistory: getTaskHistory,
    getAttachments: getAttachments,
    getAttachment: getAttachment,

    createTask: createTask,
    updateTask: updateTask,
    deleteTask: deleteTask,
    addComment: addComment,
    deleteComment: deleteComment,

    updateUser: updateUser,
    updatePreferences: updatePreferences,
    setUserActive: setUserActive,
    approveUser: approveUser,
    deleteUser: deleteUser,
    changeOwnPassword: changeOwnPassword,
    uploadAvatar: uploadAvatar,
    removeAvatar: removeAvatar,

    createResource: createResource,
    updateResource: updateResource,
    deleteResource: deleteResource,

    getPrivateSpaceEntries: getPrivateSpaceEntries,
    getPrivateSpaceEntry: getPrivateSpaceEntry,
    getPrivateSpaceImages: getPrivateSpaceImages,
    getPrivateSpaceImage: getPrivateSpaceImage,
    getPrivateSpaceReplies: getPrivateSpaceReplies,
    getPrivateSpaceReply: getPrivateSpaceReply,
    createPrivateSpaceEntry: createPrivateSpaceEntry,
    updatePrivateSpaceEntry: updatePrivateSpaceEntry,
    deletePrivateSpaceEntry: deletePrivateSpaceEntry,
    createPrivateSpaceReply: createPrivateSpaceReply,
    updatePrivateSpaceReply: updatePrivateSpaceReply,
    deletePrivateSpaceReply: deletePrivateSpaceReply,
    getPrivateSpaceReactions: getPrivateSpaceReactions,
    hasPrivateSpaceReaction: hasPrivateSpaceReaction,
    togglePrivateSpaceReaction: togglePrivateSpaceReaction,
    uploadPrivateSpaceImage: uploadPrivateSpaceImage,
    deletePrivateSpaceImage: deletePrivateSpaceImage,
    getPrivateSpaceImageUrl: getPrivateSpaceImageUrl,

    getLibraryCategories: getLibraryCategories,
    getLibraryCategory: getLibraryCategory,
    getLibraryFolders: getLibraryFolders,
    getLibraryFolder: getLibraryFolder,
    getLibraryDocuments: getLibraryDocuments,
    getLibraryDocument: getLibraryDocument,
    getLibraryVersions: getLibraryVersions,
    getLibraryVersion: getLibraryVersion,
    getCurrentLibraryVersion: getCurrentLibraryVersion,
    createLibraryFolder: createLibraryFolder,
    createLibraryDocument: createLibraryDocument,
    updateLibraryDocument: updateLibraryDocument,
    uploadLibraryVersion: uploadLibraryVersion,
    deleteLibraryDocument: deleteLibraryDocument,
    getLibraryVersionUrl: getLibraryVersionUrl,
    getLibraryVersionPreviewUrl: getLibraryVersionPreviewUrl,
    downloadLibraryVersionFile: downloadLibraryVersionFile,

    getCvDocuments: getCvDocuments,
    getCvDocument: getCvDocument,
    getCvCandidates: getCvCandidates,
    getCvFilters: getCvFilters,
    getCvFiltersAvailable: getCvFiltersAvailable,
    createCvFilter: createCvFilter,
    updateCvFilter: updateCvFilter,
    deleteCvFilter: deleteCvFilter,
    setCvCandidateFilter: setCvCandidateFilter,
    loadCvDocuments: loadCvDocuments,
    createCvBatch: createCvBatch,
    uploadCvFile: uploadCvFile,
    processCvDocument: processCvDocument,
    loadCvChat: loadCvChat,
    initializeCvChat: initializeCvChat,
    reloadCvDocument: reloadCvDocument,
    deleteCvDocument: deleteCvDocument,
    getCvDownloadUrl: getCvDownloadUrl,
    saveCvProfileOverrides: saveCvProfileOverrides,
    getCvCandidateMerges: getCvCandidateMerges,

    uploadAttachment: uploadAttachment,
    deleteAttachment: deleteAttachment,
    getAttachmentUrl: getAttachmentUrl,

    exportData: exportData
  };
})();
