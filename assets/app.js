/* Portal360: interfaz, vistas y eventos. Sin frameworks ni dependencias. */
(function () {
  'use strict';

  const DB = window.DB;
  const icon = window.Icons.icon;
  const CvCore = window.CvCore;
  const RichText = window.RichText;
  const esc = DB.escapeHtml;
  const Format = window.PortalFormat;
  const plural = Format.plural;
  const truncate = Format.truncate;
  const formatLongDate = Format.formatLongDate;
  const formatDateShort = Format.formatDateShort;
  const formatCreatedAt = Format.formatCreatedAt;
  const timeAgo = Format.timeAgo;
  const isThisWeek = Format.isThisWeek;
  const formatBytes = Format.formatBytes;
  const resourceHost = Format.resourceHost;
  const resourceInitial = Format.resourceInitial;
  const Color = window.PortalColor;
  const normalizeHex = Color.normalizeHex;
  const hexToRgb = Color.hexToRgb;
  const rgbToHex = Color.rgbToHex;
  const mixHex = Color.mixHex;
  const View = window.PortalView;
  const viewHead = View.viewHead;
  const emptyState = View.emptyState;
  const statCard = View.statCard;
  const chartCardHTML = View.chartCardHTML;
  const statusBarsHTML = View.statusBarsHTML;
  const areaChartHTML = View.areaChartHTML;
  const priorityDonutHTML = View.priorityDonutHTML;
  const normalizeSearch = View.normalizeSearch;
  const searchChanged = View.searchChanged;
  const updateHTML = View.updateHTML;

  // Modelo de Biblioteca con dependencias explícitas. Las funciones se
  // exponen con los mismos nombres locales que usaban las vistas.
  const Library = window.PortalLibrary.create({
    escapeHtml: esc,
    icon: icon,
    isSuperAdmin: isSuperAdmin,
    getFolders: function (department, categoryId) { return DB.getLibraryFolders(department, categoryId); },
    getCategories: function () { return DB.getLibraryCategories(); },
    getDocuments: function () { return DB.getLibraryDocuments(); },
    getFolder: function (id) { return DB.getLibraryFolder(id); }
  });
  const libraryDepartmentLabel = Library.departmentLabel;
  const libraryAllowedDepartments = Library.allowedDepartments;
  const canManageLibraryDepartment = Library.canManageDepartment;
  const libraryFolderPath = Library.folderPath;
  const libraryFolderOptionsHTML = Library.folderOptionsHTML;
  const libraryDepartmentOptionsHTML = Library.departmentOptionsHTML;
  const libraryScopeOptionsHTML = Library.scopeOptionsHTML;
  const libraryCategoryOptionsHTML = Library.categoryOptionsHTML;
  const libraryBreadcrumbHTML = Library.breadcrumbHTML;
  const libraryFolderCardsHTML = Library.folderCardsHTML;
  const isLibraryPdfVersion = Library.isPdfVersion;

  const STATUSES = DB.STATUSES;
  const PRIORITIES = DB.PRIORITIES;
  const AVATAR_COLORS = DB.AVATAR_COLORS;
  const PRIVATE_SPACE_MAX_PHOTOS = DB.PRIVATE_SPACE_MAX_PHOTOS || 6;
  const PRIVATE_SPACE_PHOTO_MAX_SIZE = DB.PRIVATE_SPACE_PHOTO_MAX_SIZE || 8 * 1024 * 1024;
  const STATUS_MAP = {};
  const PRIORITY_MAP = {};
  STATUSES.forEach(function (s) { STATUS_MAP[s.id] = s; });
  PRIORITIES.forEach(function (p) { PRIORITY_MAP[p.id] = p; });
  const PRIORITY_WEIGHT = { low: 1, medium: 2, high: 3, urgent: 4 };
  const COLOR_NAMES = {
    '#0066f9': 'Azul',
    '#0b4fa8': 'Azul marino',
    '#0891b2': 'Turquesa',
    '#0d9488': 'Verde azulado',
    '#d97706': 'Naranja',
    '#dc2626': 'Rojo',
    '#7c3aed': 'Morado',
    '#65a30d': 'Verde oliva'
  };

  const DEFAULT_APPEARANCE = { palette: 'blue', primary: '#0066f9', accent: '#00b8d9' };
  const COLOR_PRESETS = [
    { id: 'blue', name: 'Azul', primary: '#0066f9', accent: '#00b8d9' },
    { id: 'teal', name: 'Fresco', primary: '#0f766e', accent: '#f59e0b' },
    { id: 'violet', name: 'Violeta', primary: '#6d28d9', accent: '#ec4899' },
    { id: 'rose', name: 'Rosa', primary: '#be123c', accent: '#f59e0b' },
    { id: 'forest', name: 'Bosque', primary: '#15803d', accent: '#0ea5e9' },
    { id: 'graphite', name: 'Grafito', primary: '#334155', accent: '#f59e0b' }
  ];
  // Mismo UUID verificado que usa assets/splan.js para el detalle de SPLAN.
  const SPECIAL_PROFILE_ID = '1eb0a42a-e1b2-4c40-9be9-fc1c0320f780';
  const PRIVATE_SPACE_OWNER_ID = 'c9881ce9-c55c-40fa-9cf0-12adcb67f62d';
  // Solo controla la entrada visible; RLS valida el acceso real en Supabase.
  const PRIVATE_SPACE_IDS = [SPECIAL_PROFILE_ID, PRIVATE_SPACE_OWNER_ID];
  const REFLECTION_KEY = 'tareas-reflection-v1:' + SPECIAL_PROFILE_ID;
  const REFLECTIONS = [
    { text: 'Nunca olvides lo valiosa que eres. Tu presencia hace una diferencia muy bonita.', kind: 'Para ti' },
    { text: 'Eres una persona muy especial. Espero que nunca dudes de lo mucho que vales.', kind: 'Para ti' },
    { text: 'No olvides que hay alguien que te aprecia muchísimo y que desea verte feliz.', kind: 'Para ti' },
    { text: 'Tu esfuerzo, tu corazón y tu forma de ser tienen un valor enorme.', kind: 'Para ti' },
    { text: 'Que hoy recuerdes lo importante que eres, para Dios y para quienes te queremos.', kind: 'Para ti' },
    { text: 'Te quiero mucho, Berita de mi corazón 💖', kind: 'Para ti' },
    { text: 'Te quiero muchoteee 🥰💕', kind: 'Para ti' },
    { text: 'Me importas mucho y lo sabes 💗✨', kind: 'Para ti' },
    { text: 'Eres una personita muy especial para mí 🌷💫', kind: 'Para ti' },
    { text: 'Gracias por estar, Berita. Te quiero un montón 🤍💐', kind: 'Para ti' },
    { text: 'Dios te formó con cuidado y con propósito. Tu vida tiene un valor que no depende de lo que otros opinen. ❤️', kind: 'Reflexión', ref: 'Inspirada en Salmos 139:14 (NBLA)' },
    { text: 'No estás sola: hay una presencia que te acompaña y te sostiene incluso cuando sientes miedo. 💖', kind: 'Reflexión', ref: 'Inspirada en Isaías 41:10 (NBLA)' },
    { text: 'Su amor por ti no es pasajero. Es un amor que permanece y te invita a descansar en él. 💗', kind: 'Reflexión', ref: 'Inspirada en Jeremías 31:3 (NBLA)' },
    { text: 'La fuerza para seguir no tiene que venir solo de ti; también puedes apoyarte en Dios. 💕', kind: 'Reflexión', ref: 'Inspirada en Filipenses 4:13 (NBLA)' },
    { text: 'La dignidad y la fortaleza no dependen de la aprobación de otros. Puedes caminar con seguridad. 💓', kind: 'Reflexión', ref: 'Inspirada en Proverbios 31:25 (NBLA)' },
    { text: 'Aun cuando todo se sienta inestable, hay una presencia que te da seguridad y te sostiene. 💞', kind: 'Reflexión', ref: 'Inspirada en Salmos 46:5 (NBLA)' },
    { text: 'El amor de Dios es paciente y bondadoso; no se rinde, no guarda rencor y se alegra con la verdad. Ese amor también te sostiene a ti. 💝', kind: 'Reflexión', ref: 'Inspirada en 1 Corintios 13:4-7 (NBLA)' },
    { text: 'Dios es el Padre que consuela. En los días difíciles, Él puede darte fuerzas y acompañarte con su ternura. 💟', kind: 'Reflexión', ref: 'Inspirada en 2 Corintios 1:3-4 (NBLA)' },
    { text: 'No tienes que poder con todo por tu cuenta: la gracia de Dios se muestra fuerte incluso en tu debilidad. ❤️', kind: 'Reflexión', ref: 'Inspirada en 2 Corintios 12:9 (NBLA)' },
    { text: 'A los ojos de Dios eres valiosa y honrada. Él te ama y te llama suya; tu valor no está en duda. 💖', kind: 'Reflexión', ref: 'Inspirada en Isaías 43:4 (NBLA)' },
    { text: 'Dios se alegra por ti. Su amor te rodea y encuentra descanso en ti con alegría. 💗', kind: 'Reflexión', ref: 'Inspirada en Sofonías 3:17 (NBLA)' },
    { text: 'Nada de lo alto ni de lo profundo, ni el pasado ni el futuro, puede separarte del amor de Dios. ❤️', kind: 'Reflexión', ref: 'Inspirada en Romanos 8:38-39 (NBLA)' },
    { text: 'Eres una obra de Dios, creada con propósito para hacer cosas buenas que Él preparó para ti. 💕', kind: 'Reflexión', ref: 'Inspirada en Efesios 2:10 (NBLA)' }
  ];
  const EMOJI_GROUPS = window.EMOJI_GROUPS || [];
  const EmojiShortcuts = window.EmojiShortcuts;
  const LIST_BATCH_SIZE = 100;
  const BOARD_BATCH_SIZE = 50;

  function freshBoardLimits() {
    const limits = {};
    STATUSES.forEach(function (status) { limits[status.id] = BOARD_BATCH_SIZE; });
    return limits;
  }
  function freshListState(overrides) {
    return Object.assign({ q: '', status: 'active', assignee: 'all', priority: 'all', sort: 'newest', limit: LIST_BATCH_SIZE }, overrides || {});
  }
  function freshBoardState(overrides) {
    return Object.assign({ q: '', assignee: 'all', priority: 'all', limits: freshBoardLimits() }, overrides || {});
  }
  function listRenderLimit() {
    const value = state.list && state.list.limit;
    return Number.isSafeInteger(value) && value > 0 ? value : LIST_BATCH_SIZE;
  }
  function boardColumnRenderLimit(status) {
    const value = state.board && state.board.limits && state.board.limits[status];
    return Number.isSafeInteger(value) && value > 0 ? value : BOARD_BATCH_SIZE;
  }
  function resetListLimit() {
    state.list.limit = LIST_BATCH_SIZE;
  }
  function resetBoardLimits() {
    state.board.limits = freshBoardLimits();
  }
  function ensureBoardLimits() {
    if (!state.board.limits || typeof state.board.limits !== 'object') state.board.limits = freshBoardLimits();
    return state.board.limits;
  }
  function resetTaskViewState() {
    state.list = freshListState();
    state.board = freshBoardState();
  }
  function focusElement(element, reveal) {
    if (!element || typeof element.focus !== 'function') return;
    try {
      element.focus({ preventScroll: true });
    } catch (error) {
      element.focus();
    }
    if (reveal && typeof element.scrollIntoView === 'function') {
      try {
        element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } catch (error) { /* Navegadores antiguos: el foco ya se movió. */ }
    }
  }

  const state = {
    user: null,
    authMode: 'login',
    authNotice: null,
    dashboardScope: 'mine',
    commentDrafts: {},
    board: freshBoardState(),
    list: freshListState(),
    resources: { q: '', category: 'all', favoritesOnly: false },
    library: { q: '', category: 'all', department: '', folderId: null },
    preferences: {},
    reflectionIndex: null,
    privateRepliesOpen: {},
    privateReplyDrafts: {},
    cv: {
      tab: 'upload',
      queue: [],
      rejected: [],
      busy: false,
      notice: '',
      noticeType: 'info',
      noticeKey: 0,
      expanded: {},
      error: '',
      loading: false,
      loaded: false,
      processing: {},
      highlight: '',
      merges: [],
      selectedFilterId: 'all',
      selectedDeleteIds: [],
      deletingBatch: null
    }
  };

  let fieldSeq = 0;
  let lastRenderedHash = null;
  let inventoryMount = null;
  let taskAssetsMount = null;
  let inventoryModuleRequest = null;
  let inventoryModuleScripts = null;
  let inventoryModuleFailure = null;
  let inventoryAccessBlockedOwner = null;
  const inventoryRouteUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const INVENTORY_LOAD_ERROR = 'No se pudo cargar el módulo de inventarios. Revisa tu conexión e inténtalo de nuevo.';
  const TASK_ASSETS_LOAD_ERROR = 'No se pudieron cargar los activos relacionados. Revisa tu conexión e inténtalo de nuevo.';
  const INVENTORY_ACCESS_BLOCKED = 'No se pudo verificar el acceso a inventarios. Actualiza el portal.';
  const TASK_ASSETS_ACCESS_BLOCKED = 'No se pudo verificar la sesión. Actualiza el portal.';

  function resetInventoryLoadUi() {
    inventoryModuleFailure = null;
    inventoryAccessBlockedOwner = null;
  }
  function inventoryReadAllowed(user) {
    return !!(user && user.active === true && (user.role === 'admin' || user.role === 'member') &&
      (user.department === 'it' || (user.role === 'admin' && user.isSuperAdmin === true)));
  }
  function inventoryManageAllowed(user) {
    return inventoryReadAllowed(user) && user.role === 'admin';
  }
  function inventoryModuleReady() {
    return !!(window.InventoryWorkspace &&
      typeof window.InventoryWorkspace.mount === 'function' &&
      typeof window.InventoryWorkspace.contextKey === 'function' &&
      typeof window.InventoryWorkspace.decodeAssetFilter === 'function' &&
      typeof window.InventoryWorkspace.mountTaskAssetPanel === 'function');
  }
  function inventoryRoutePermitted(route, user) {
    if (!route || route.name !== 'inventory' || !inventoryReadAllowed(user) || !user.id) return false;
    if (['dashboard', 'assets', 'people', 'stock', 'catalogs', 'import'].indexOf(route.section) === -1) return false;
    if ((route.section === 'catalogs' || route.section === 'import') && !inventoryManageAllowed(user)) return false;
    if (route.assetId && !inventoryRouteUuid.test(route.assetId)) return false;
    return true;
  }
  function inventoryEntryKey(route) {
    if (!route) return null;
    if (route.name === 'inventory') return 'inventory:' + String(location.hash || '');
    if (route.name === 'task' && route.id) return 'task:' + route.id;
    return null;
  }
  function inventoryFailureMatches(user, route) {
    return !!(inventoryModuleFailure && user && user.id === inventoryModuleFailure.owner &&
      routeDataSession === inventoryModuleFailure.session && inventoryEntryKey(route) === inventoryModuleFailure.key);
  }
  function inventoryLoadingMarkup() {
    return '<section class="inventory-workspace inventory-import-view" aria-busy="true"><div class="inv-dashboard-content"><p class="inv-status" role="status" aria-live="polite">Cargando módulo de inventarios…</p></div></section>';
  }
  function inventoryErrorMarkup() {
    return '<section class="inventory-workspace inventory-import-view"><div class="inv-dashboard-content"><p class="inv-status" data-tone="error" role="alert">' + INVENTORY_LOAD_ERROR + '</p><button type="button" class="btn btn-primary btn-sm" data-action="retry-inventory-module">Reintentar</button></div></section>';
  }
  function taskAssetsLoadingMarkup() {
    return '<div class="inv-dashboard-content" aria-busy="true"><p class="inv-status" role="status" aria-live="polite">Cargando activos relacionados…</p></div>';
  }
  function taskAssetsErrorMarkup() {
    return '<div class="inv-dashboard-content"><p class="inv-status" data-tone="error" role="alert">' + TASK_ASSETS_LOAD_ERROR + '</p><button type="button" class="btn btn-primary btn-sm" data-action="retry-inventory-module">Reintentar</button></div>';
  }
  function loadInventoryScripts() {
    if (inventoryModuleReady()) return Promise.resolve(window.InventoryWorkspace);
    if (inventoryModuleScripts) return inventoryModuleScripts;
    if (!window.InventoryLoader || typeof window.InventoryLoader.load !== 'function') {
      return Promise.reject(new Error('No se pudo cargar el módulo de inventarios.'));
    }
    let started;
    try {
      started = window.InventoryLoader.load();
    } catch (error) {
      return Promise.reject(error);
    }
    const task = Promise.resolve(started).then(function () {
      if (!inventoryModuleReady()) throw new Error('No se pudo cargar el módulo de inventarios.');
      return window.InventoryWorkspace;
    });
    inventoryModuleScripts = task;
    task.then(function () {
      if (inventoryModuleScripts === task) inventoryModuleScripts = null;
    }, function () {
      if (inventoryModuleScripts === task) inventoryModuleScripts = null;
    });
    return task;
  }
  function inventorySessionUser() {
    const user = DB.getSessionUser ? DB.getSessionUser() : null;
    return user && user.active === true ? user : null;
  }
  function handleInventoryModuleLoaded(owner, session) {
    const user = inventorySessionUser();
    if (!user || user.id !== owner || session !== routeDataSession) return;
    if (inventoryAccessBlockedOwner === user.id) return;
    inventoryModuleFailure = null;
    const route = parseRoute();
    if (route.name === 'inventory') {
      if (!inventoryRouteKey(route, user)) {
        if (location.hash !== '#/' && location.hash !== '#') location.hash = '#/';
        return;
      }
      mountInventory(route, user);
      return;
    }
    if (route.name === 'task') {
      const task = DB.getTask(route.id);
      if (task && canShowTaskAssets(task, user)) mountTaskAssets(route, user);
    }
  }
  function handleInventoryModuleFailed(owner, session) {
    const user = inventorySessionUser();
    if (!user || user.id !== owner || session !== routeDataSession) return;
    if (inventoryAccessBlockedOwner === owner) return;
    const route = parseRoute();
    if (route.name === 'inventory' && inventoryRoutePermitted(route, user)) {
      inventoryModuleFailure = { owner: owner, session: session, key: inventoryEntryKey(route) };
      const host = document.getElementById('inventory-workspace-root');
      if (host) host.innerHTML = inventoryErrorMarkup();
      return;
    }
    if (route.name === 'task') {
      const task = DB.getTask(route.id);
      if (task && canShowTaskAssets(task, user)) {
        inventoryModuleFailure = { owner: owner, session: session, key: inventoryEntryKey(route) };
        const host = document.getElementById('task-asset-links-root');
        if (host) host.innerHTML = taskAssetsErrorMarkup();
      }
    }
  }
  function startInventoryModuleLoad(user) {
    if (!user || !user.id || inventoryModuleReady()) return;
    const session = routeDataSession;
    if (inventoryModuleRequest && inventoryModuleRequest.owner === user.id && inventoryModuleRequest.session === session) return;
    const request = { owner: user.id, session: session };
    inventoryModuleRequest = request;
    const promise = loadInventoryScripts();
    promise.then(function () {
      if (inventoryModuleRequest === request) inventoryModuleRequest = null;
      handleInventoryModuleLoaded(request.owner, request.session);
    }, function () {
      if (inventoryModuleRequest === request) inventoryModuleRequest = null;
      handleInventoryModuleFailed(request.owner, request.session);
    });
  }
  function retryInventoryModule() {
    resetInventoryLoadUi();
    render();
  }
  function destroyTaskAssetsMount() {
    if (taskAssetsMount) taskAssetsMount.view.destroy();
    taskAssetsMount = null;
  }
  function destroyInventoryMount() {
    destroyTaskAssetsMount();
    if (inventoryMount) inventoryMount.view.destroy();
    inventoryMount = null;
  }
  function canShowTaskAssets(task, user) {
    return !!(task && task.department === 'it' && typeof task.id === 'string' && inventoryRouteUuid.test(task.id) &&
      inventoryReadAllowed(user));
  }
  function mountTaskAssets(route, user) {
    const host = document.getElementById('task-asset-links-root');
    const task = DB.getTask(route.id);
    if (!host || !canShowTaskAssets(task, user)) { destroyTaskAssetsMount(); return; }
    if (inventoryAccessBlockedOwner === user.id) {
      destroyTaskAssetsMount();
      host.textContent = TASK_ASSETS_ACCESS_BLOCKED;
      return;
    }
    if (!inventoryModuleReady()) {
      destroyTaskAssetsMount();
      if (inventoryFailureMatches(user, route)) {
        host.innerHTML = taskAssetsErrorMarkup();
        return;
      }
      host.innerHTML = taskAssetsLoadingMarkup();
      startInventoryModuleLoad(user);
      return;
    }
    destroyTaskAssetsMount();
    try {
      const key = window.InventoryWorkspace.contextKey(user, 'assets');
      const valid = function () {
        const current = parseRoute();
        return host.isConnected && current.name === 'task' && current.id === task.id &&
          canShowTaskAssets(DB.getTask(task.id), DB.getSessionUser()) &&
          window.InventoryWorkspace.contextKey(DB.getSessionUser(), 'assets') === key;
      };
      const view = window.InventoryWorkspace.mountTaskAssetPanel(host, DB.inventoryAccess(user.id), task.id, {
        valid: valid,
        openAsset: function (id) { if (valid() && inventoryRouteUuid.test(id)) go('#/inventarios/activos/' + id.toLowerCase()); }
      });
      taskAssetsMount = { host: host, view: view };
    } catch (error) {
      host.textContent = 'No se pudo verificar el acceso a los activos relacionados.';
    }
  }
  function inventoryRouteKey(route, user) {
    return route.name === 'inventory' && inventoryModuleReady()
      ? window.InventoryWorkspace.contextKey(user, route.section, route.assetId || null, route.assetFilter || null) : null;
  }
  function mountInventory(route, user) {
    const host = document.getElementById('inventory-workspace-root');
    if (!host) { destroyInventoryMount(); return; }
    if (inventoryAccessBlockedOwner === user.id) {
      destroyInventoryMount();
      host.textContent = INVENTORY_ACCESS_BLOCKED;
      return;
    }
    if (!inventoryModuleReady()) {
      destroyInventoryMount();
      if (inventoryFailureMatches(user, route)) {
        host.innerHTML = inventoryErrorMarkup();
        return;
      }
      host.innerHTML = inventoryLoadingMarkup();
      startInventoryModuleLoad(user);
      return;
    }
    const key = inventoryRouteKey(route, user);
    if (!key) { destroyInventoryMount(); return; }
    if (inventoryMount && inventoryMount.key === key) {
      // Preserve selection, pending request and DOM across ordinary shell refreshes.
      host.replaceWith(inventoryMount.host);
      inventoryMount.view.refresh?.();
      return;
    }
    destroyInventoryMount();
    try {
      const view = window.InventoryWorkspace.mount(host, user, route.section, DB.inventoryAccess(user.id), {
        assetId: route.assetId || null,
        assetFilter: route.assetFilter || null,
        openCatalog: function () { go('#/inventarios/activos'); },
        openAsset: function (id) { if (typeof id === 'string' && inventoryRouteUuid.test(id)) go('#/inventarios/activos/' + id.toLowerCase()); },
        openTask: function (id) { if (typeof id === 'string' && inventoryRouteUuid.test(id)) go('#/tarea/' + id.toLowerCase()); }
      });
      inventoryMount = { key: key, host: host, view: view };
    } catch (error) {
      host.textContent = 'El módulo de inventarios no está disponible. Vuelve a consultar cuando tengas acceso.';
    }
  }
  let suppressOpenUntil = 0;
  let lastSyncAttempt = 0;
  let syncInProgress = false;
  let avatarPreviewUrl = null;
  let pendingAvatarFile = null;
  let libraryPdfPreviewUrl = null;
  let imageGallery = null;
  let imageGalleryRequest = 0;
  let pendingPrivateSpacePhotos = [];
  let privateSpacePhotosToRemove = [];
  let emojiTargetId = '';
  let emojiCategoryId = 'caritas';
  let emojiPickerEl = null;
  let cvNoticeTimer = null;
  let cvNoticeDeadline = 0;
  let cvNoticeSequence = 0;
  let modalGeneration = 0;

  const appEl = document.getElementById('app');
  // Reuse the initial, non-interactive skeleton during session bootstrap/retry.
  const bootPlaceholder = appEl.querySelector('[data-boot-placeholder]');
  const modalRoot = document.getElementById('modal-root');
  const toastRoot = document.getElementById('toast-root');

  const THEME_KEY = 'tareas-theme-v1';
  const DEFAULT_VIEW_HASH = { dashboard: '#/', board: '#/tablero', tasks: '#/tareas', resources: '#/recursos' };
  const themeMedia = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function systemTheme() {
    return themeMedia && themeMedia.matches ? 'dark' : 'light';
  }

  let themePreference = 'light';
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') themePreference = saved;
  } catch (error) {
    themePreference = 'light';
  }
  let currentTheme = themePreference === 'system' ? systemTheme() : themePreference;
  document.documentElement.setAttribute('data-theme', currentTheme);

  function shadeHex(hex, percent) {
    const target = percent < 0 ? '#000000' : '#ffffff';
    const weight = Math.min(1, Math.abs(percent) / 100);
    return mixHex(hex, target, 1 - weight);
  }

  function relativeLuminance(hex) {
    const rgb = hexToRgb(hex);
    const channels = [rgb.r, rgb.g, rgb.b].map(function (value) {
      const channel = value / 255;
      return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  }

  function contrastInk(hex) {
    return relativeLuminance(hex) > 0.42 ? '#111827' : '#ffffff';
  }

  function colorPreset(id) {
    return COLOR_PRESETS.find(function (preset) { return preset.id === id; }) || COLOR_PRESETS[0];
  }

  function applyColorPreferences(prefs) {
    const source = prefs && typeof prefs === 'object' ? prefs : {};
    const preset = colorPreset(source.palette);
    const primary = normalizeHex(source.primary, preset.primary);
    const accent = normalizeHex(source.accent, preset.accent);
    const root = document.documentElement;
    const dark = currentTheme === 'dark';
    const surface = dark ? '#151a23' : '#ffffff';
    const primaryRgb = hexToRgb(primary);
    const accentRgb = hexToRgb(accent);

    root.style.setProperty('--primary', primary);
    root.style.setProperty('--primary-dark', shadeHex(primary, -18));
    root.style.setProperty('--primary-light', shadeHex(primary, 22));
    root.style.setProperty('--primary-strong', shadeHex(primary, -26));
    root.style.setProperty('--primary-soft', mixHex(primary, surface, dark ? 0.16 : 0.10));
    root.style.setProperty('--primary-line', mixHex(primary, surface, dark ? 0.32 : 0.22));
    root.style.setProperty('--primary-rgb', primaryRgb.r + ', ' + primaryRgb.g + ', ' + primaryRgb.b);
    root.style.setProperty('--on-primary', contrastInk(primary));
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--accent-soft', mixHex(accent, surface, dark ? 0.18 : 0.12));
    root.style.setProperty('--accent-rgb', accentRgb.r + ', ' + accentRgb.g + ', ' + accentRgb.b);
    root.style.setProperty('--on-accent', contrastInk(accent));
  }

  function themeButtonLabel() {
    if (themePreference === 'system') {
      return 'Tema automático (' + (currentTheme === 'dark' ? 'oscuro' : 'claro') + ')';
    }
    return currentTheme === 'dark' ? 'Usar modo claro' : 'Usar modo oscuro';
  }

  function updateThemeButton() {
    const button = document.querySelector('.sidebar-theme');
    if (!button) return;
    button.innerHTML = icon(currentTheme === 'dark' ? 'sun' : 'moon', 18);
    const label = themeButtonLabel();
    button.title = label;
    button.setAttribute('aria-label', label);
  }

  function applyThemePreference(preference, persist) {
    themePreference = ['light', 'dark', 'system'].indexOf(preference) !== -1 ? preference : 'light';
    currentTheme = themePreference === 'system' ? systemTheme() : themePreference;
    document.documentElement.setAttribute('data-theme', currentTheme);
    applyColorPreferences(state.preferences || {});
    if (persist !== false) {
      try { localStorage.setItem(THEME_KEY, themePreference); } catch (error) { /* sin almacenamiento */ }
    }
    updateThemeButton();
  }

  function normalizePreferences(raw) {
    const prefs = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const allowedPalettes = ['custom'].concat(COLOR_PRESETS.map(function (preset) { return preset.id; }));
    const palette = allowedPalettes.indexOf(prefs.palette) !== -1 ? prefs.palette : DEFAULT_APPEARANCE.palette;
    const preset = colorPreset(palette);
    const custom = palette === 'custom';
    return {
      theme: ['light', 'dark', 'system'].indexOf(prefs.theme) !== -1 ? prefs.theme : themePreference,
      density: prefs.density === 'compact' ? 'compact' : 'comfortable',
      sidebar: prefs.sidebar === 'compact' ? 'compact' : 'expanded',
      defaultView: ['dashboard', 'board', 'tasks', 'resources'].indexOf(prefs.defaultView) !== -1
        ? prefs.defaultView
        : 'dashboard',
      palette: palette,
      primary: custom ? normalizeHex(prefs.primary, preset.primary) : preset.primary,
      accent: custom ? normalizeHex(prefs.accent, preset.accent) : preset.accent
    };
  }

  function applyUserPreferences(user) {
    const prefs = normalizePreferences(user && user.preferences);
    state.preferences = prefs;
    applyThemePreference(prefs.theme, true);
    document.documentElement.setAttribute('data-density', prefs.density);
    document.documentElement.setAttribute('data-sidebar', prefs.sidebar);
  }

  function applyDefaultView() {
    const prefs = state.preferences || normalizePreferences(state.user && state.user.preferences);
    const hash = DEFAULT_VIEW_HASH[prefs.defaultView];
    if (!hash || hash === '#/') return false;
    if (!location.hash || location.hash === '#' || location.hash === '#/') {
      location.hash = hash;
      return true;
    }
    return false;
  }

  if (themeMedia) {
    themeMedia.addEventListener('change', function () {
      if (themePreference === 'system') applyThemePreference('system', false);
    });
  }

  // Arranque y navegación

  function init() {
    window.addEventListener('hashchange', onRouteChange);
    document.addEventListener('click', onClick);
    document.addEventListener('submit', onSubmit);
    document.addEventListener('change', onChange);
    document.addEventListener('input', onInput);
    document.addEventListener('portal-emoji-used', function (event) {
      if (event.target.closest('.emoji-field') && event.detail) rememberEmoji(event.detail.emoji);
    });
    document.addEventListener('dragstart', onDragStart);
    document.addEventListener('dragend', onDragEnd);
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('dragleave', onDragLeave);
    document.addEventListener('drop', onDrop);
    document.addEventListener('keydown', onKeyDown);
    setupSync();
    bootApp();
  }

  async function bootApp() {
    renderBoot();
    const result = await DB.init();
    if (result.status === 'ready') {
      state.user = DB.getSessionUser();
      applyUserPreferences(state.user);
      if (applyDefaultView()) return;
      render();
    } else if (result.status === 'pending') {
      state.user = DB.getSessionUser() || result.profile;
      renderPending();
    } else if (result.status === 'anon') {
      state.user = null;
      renderAuth();
    } else {
      state.user = null;
      renderBootError(result.message || result.error);
    }
  }

  function setupSync() {
    setInterval(silentRefresh, 30000);
    window.addEventListener('focus', silentRefresh);
  }

  function onRouteChange() {
    const route = parseRoute();
    const modules = dataModulesForRoute(route, state.user);
    const hadData = !!state.user && DB.hasData(modules, dataOptionsForRoute(route));
    render();
    // Si la vista ya tenía datos en caché, se revalidan solo sus módulos.
    if (hadData) void silentRefresh();
  }

  async function silentRefresh() {
    if (syncInProgress || !DB.isAuthenticated() || !DB.isReady() || document.hidden) return;
    if (Date.now() - lastSyncAttempt < 4000) return;
    lastSyncAttempt = Date.now();
    if(modalRoot.querySelector('.profile-preview-modal'))closeModal();
    if (modalRoot.querySelector('.modal-backdrop')) return;
    const active = document.activeElement;
    if (active && ['INPUT', 'TEXTAREA', 'SELECT'].indexOf(active.tagName) !== -1 && parseRoute().name !== 'inventory') {
      if (taskAssetsMount && parseRoute().name === 'task') taskAssetsMount.view.refresh();
      return;
    }

    syncInProgress = true;
    try {
      await refreshPortalData();
    } finally {
      syncInProgress = false;
    }
  }

  async function refreshPortalData() {
    const startRoute = parseRoute();
    const syncSession = routeDataSession;
    const result = await DB.refreshData(dataModulesForRoute(startRoute, state.user), dataOptionsForRoute(startRoute));
    if (syncSession !== routeDataSession) return;
    if (result.status === 'pending') {
      state.user = DB.getSessionUser() || result.profile;
      renderPending();
    } else if (result.status === 'anon') {
      state.user = null;
      if (window.SplanTool && window.SplanTool.reset) window.SplanTool.reset();
      renderAuth();
    } else if (result.status === 'ready') {
      const previousUser = state.user;
      state.user = DB.getSessionUser() || state.user;
      applyUserPreferences(state.user);
      inventoryAccessBlockedOwner = null;
      const userChanged = !previousUser || !state.user || previousUser.id !== state.user.id;
      const permissionsChanged = previousUser && state.user && (
        previousUser.role !== state.user.role ||
        previousUser.isSuperAdmin !== state.user.isSuperAdmin ||
        previousUser.department !== state.user.department ||
        previousUser.active !== state.user.active
      );
      if (userChanged || permissionsChanged) {
        routeDataRequest = null;
        routeDataError = null;
        resetTaskViewState();
        if (window.SplanTool && window.SplanTool.reset) window.SplanTool.reset();
        render();
        return;
      }
      const route = parseRoute();
      const routeName = route.name;
      if (!DB.hasData(dataModulesForRoute(route, state.user), dataOptionsForRoute(route))) {
        render();
        return;
      }
      const inventoryWaiting = routeName === 'inventory' && !inventoryModuleReady();
      if ((result.changed && routeName !== 'qr' && routeName !== 'splan' && !inventoryWaiting) ||
          (routeName === 'inventory' && !inventoryMount && inventoryModuleReady())) render();
      else if (routeName === 'inventory' && inventoryMount) inventoryMount.view.refresh?.();
      else if (routeName === 'task') {
        if (taskAssetsMount) taskAssetsMount.view.refresh();
        else mountTaskAssets(route, state.user);
      }
    } else if (parseRoute().name === 'task') {
      destroyTaskAssetsMount();
      const host = document.getElementById('task-asset-links-root');
      if (host) host.textContent = TASK_ASSETS_ACCESS_BLOCKED;
      const owner = inventorySessionUser();
      if (owner) inventoryAccessBlockedOwner = owner.id;
    } else if (parseRoute().name === 'inventory') {
      // A failed refresh must not leave a potentially revoked profile's data on screen.
      destroyInventoryMount();
      const host = document.getElementById('inventory-workspace-root');
      if (host) host.textContent = INVENTORY_ACCESS_BLOCKED;
      const owner = inventorySessionUser();
      if (owner) inventoryAccessBlockedOwner = owner.id;
    }
  }

  function parseRoute() {
    const raw = String(location.hash || '').replace(/^#\/?/, '');
    const parts = raw.split('/').filter(Boolean);
    if (!parts.length) return { name: 'dashboard' };
    if (parts[0] === 'inventarios' && parts.length === 1) return { name: 'inventory', section: 'dashboard' };
    if (parts[0] === 'inventarios' && parts.length === 2 && parts[1] === 'empleados') return { name: 'inventory', section: 'people' };
    if (parts[0] === 'inventarios' && parts.length === 2 && parts[1] === 'activos') return { name: 'inventory', section: 'assets' };
    if (parts[0] === 'inventarios' && parts.length === 4 && parts[1] === 'activos') {
      if (!inventoryModuleReady()) return { name: 'inventory', section: 'assets', assetFilterPending: { kind: parts[2], value: parts[3] } };
      const filter = window.InventoryWorkspace.decodeAssetFilter(parts[2], parts[3]);
      return filter ? { name: 'inventory', section: 'assets', assetFilter: filter } : { name: 'inventory', section: 'invalid' };
    }
    if (parts[0] === 'inventarios' && parts.length === 3 && parts[1] === 'activos' && inventoryRouteUuid.test(parts[2])) return { name: 'inventory', section: 'assets', assetId: parts[2].toLowerCase() };
    if (parts[0] === 'inventarios' && parts.length === 2 && parts[1] === 'existencias') return { name: 'inventory', section: 'stock' };
    if (parts[0] === 'inventarios' && parts.length === 2 && parts[1] === 'catalogos') return { name: 'inventory', section: 'catalogs' };
    if (parts[0] === 'inventarios' && parts.length === 2 && parts[1] === 'importar') return { name: 'inventory', section: 'import' };
    if (parts[0] === 'tarea' && parts[1]) return { name: 'task', id: decodeURIComponent(parts[1]) };
    const routes = { tablero: 'board', tareas: 'tasks', equipo: 'team', admin: 'admin', perfil: 'profile', recursos: 'resources', biblioteca: 'library', qr: 'qr', splan: 'splan', espacio: 'privateSpace', cvs: 'cvs' };
    if (routes[parts[0]]) return { name: routes[parts[0]] };
    return { name: 'dashboard' };
  }

  function go(hash) {
    if (location.hash === hash) {
      render();
    } else {
      location.hash = hash;
    }
  }


  // Private message UI. Authenticated data and photo blobs only live in memory.
  let specialSession = { owner: null, role: null, loaded: false, busy: false, popupChecked: false };
  let specialPhotoUrls = [];
  function clearSpecialPhotoUrls() {
    specialPhotoUrls.forEach(function (url) { URL.revokeObjectURL(url); });
    specialPhotoUrls = [];
  }
  function specialCurrent(context) {
    const me = DB.getSessionUser();
    return context === specialSession && !!me && me.active && me.id === context.owner;
  }
  function resetSpecialSession(owner) {
    specialSession = { owner: owner || null, role: null, loaded: false, busy: false, popupChecked: false };
    if (modalRoot.querySelector('.special-message-modal')) closeModal();
    clearSpecialPhotoUrls();
  }
  function specialHeader(title) {
    return '<div class="modal-head"><div><h2>' + icon('heart', 19) + ' ' + esc(title) + '</h2></div>' +
      '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x',18) + '</button></div>';
  }
  function specialDeliveryDisplay(iso) {
    const d = new Date(iso);
    return Number.isFinite(d.getTime()) ? d.toLocaleString('es-MX',{timeZone:'America/Monterrey',dateStyle:'medium',timeStyle:'short'}) : '—';
  }
  function specialLocalParts(d) {
    const parts = new Intl.DateTimeFormat('en-CA',{
      timeZone:'America/Monterrey',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
    }).formatToParts(d);
    const p = {};
    parts.forEach(function (part) { p[part.type] = part.value; });
    return p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute;
  }
  function specialScheduleIso(value) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error('Selecciona fecha y hora en Monterrey.');
    const desired = Date.parse(value + ':00Z');
    if (!Number.isFinite(desired)) throw new Error('Fecha inválida.');
    let instant = desired;
    for (let n=0;n<3;n++) {
      const displayed = Date.parse(specialLocalParts(new Date(instant)) + ':00Z');
      instant += desired - displayed;
    }
    if (specialLocalParts(new Date(instant)) !== value || instant <= Date.now()) throw new Error('Elige una fecha futura válida.');
    return new Date(instant).toISOString();
  }
  async function loadSpecialLogin() {
    const me = state.user;
    if (!me || !me.active || !isPrivateSpaceUser(me)) return;
    const context = specialSession;
    if (!specialCurrent(context) || context.busy) return;
    context.busy = true;
    try {
      if (!context.loaded) {
        const pair = await DB.specialMessagePair();
        if (!specialCurrent(context)) return;
        context.loaded = true;
        context.role = pair ? pair.role : null;
        render();
      }
      if (context.role !== 'recipient' || context.popupChecked || modalRoot.firstElementChild) return;
      const item = await DB.specialMessagePending();
      if (!specialCurrent(context)) return;
      if (modalRoot.firstElementChild) return;
      context.popupChecked = true;
      if (item) await showSpecialMessage(item, true, context);
    } catch (error) {
      // Missing/unavailable feature must not interrupt the ordinary portal.
      if (specialCurrent(context)) { context.loaded = true; context.popupChecked = true; }
    } finally { context.busy = false; }
  }

  async function showSpecialMessage(item, popup, context) {
    if (!specialCurrent(context)) return;
    openModal(specialHeader(popup ? 'Un detalle especial para ti' : 'Detalle especial') +
      '<div class="modal-body special-message-body"' + (popup ? ' data-special-popup="' + esc(item.id) + '"' : '') + '>' +
      '<div class="special-message-heart">' + icon('heart',32) + '</div>' +
      '<h2>' + esc(item.title) + '</h2><div class="rich-content">' + RichText.render(item.body) + '</div>' +
      '<div class="special-message-photos" data-special-photos></div>' +
      '<p class="muted">' + esc(specialDeliveryDisplay(item.deliver_at)) + '</p></div>' +
      '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-action="special-history">Ver historial</button>' +
      '<button type="button" class="btn btn-primary" data-action="close-modal">Continuar</button></div>',
      {className:'special-message-modal'});
    const generation = modalGeneration;
    const closeButton = modalRoot.querySelector('[data-action="close-modal"]');
    if (closeButton) closeButton.focus();
    try {
      const photos = await DB.specialMessagePhotos(item.id);
      if (!specialCurrent(context) || generation !== modalGeneration) return;
      const container = modalRoot.querySelector('[data-special-photos]');
      if (!container) return;
      photos.forEach(function (blob) {
        if (!/^image\/(png|jpeg|webp)$/i.test(blob.type || '')) return;
        const url = URL.createObjectURL(blob);
        specialPhotoUrls.push(url);
        const img = document.createElement('img');
        img.src = url; img.alt = 'Foto del detalle';
        container.appendChild(img);
      });
    } catch (error) {
      if (specialCurrent(context) && generation === modalGeneration) {
        const container = modalRoot.querySelector('[data-special-photos]');
        if (container) container.textContent = 'No se pudieron cargar las fotos.';
      }
    }
  }

  async function openSpecialHistory(page) {
    const context = specialSession;
    if (!specialCurrent(context) || !context.role) return;
    closeModal();
    openModal(specialHeader('Detalles especiales') + '<div class="modal-body"><p>Cargando…</p></div>',
      {className:'special-message-modal'});
    const generation = modalGeneration;
    try {
      const data = await DB.specialMessageHistory(page);
      if (!specialCurrent(context) || generation !== modalGeneration) return;
      const sender = context.role === 'sender';
      const cards = data.rows.map(function (item) {
        const scheduled = item.state === 'published' && new Date(item.deliver_at).getTime() > Date.now();
        const editable = sender && (item.state === 'draft' || scheduled);
        const resendable = sender && item.state === 'published' && !scheduled;
        const status = item.state === 'draft' ? 'Borrador' : item.state === 'cancelled' ? 'Cancelado' : scheduled ? 'Programado' : 'Disponible';
        return '<article class="card special-history-item"><strong>' + esc(item.title) + '</strong>' +
          '<p class="muted">' + esc(specialDeliveryDisplay(item.deliver_at)) + (sender ? ' · ' + esc(status) : '') + '</p>' +
          '<div class="special-history-actions"><button type="button" class="btn btn-ghost btn-sm" data-action="special-view" data-id="' + esc(item.id) + '">Ver</button>' +
          (editable ? '<button type="button" class="btn btn-ghost btn-sm" data-action="special-edit" data-id="' + esc(item.id) + '">Editar</button>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="special-cancel" data-id="' + esc(item.id) + '">Cancelar</button>' : '') +
          (resendable ? '<button type="button" class="btn btn-ghost btn-sm" data-action="special-resend" data-id="' + esc(item.id) + '">Reenviar</button>' : '') +
          (sender ? '<button type="button" class="btn btn-danger btn-sm" data-action="special-delete" data-id="' + esc(item.id) + '">Eliminar</button>' : '') + '</div></article>';
      }).join('');
      openModal(specialHeader('Detalles especiales') + '<div class="modal-body">' +
        (sender ? '<button type="button" class="btn btn-primary" data-action="special-compose">Nuevo detalle</button>' :
          '<div class="special-history-actions"><button type="button" class="btn btn-ghost btn-sm" data-action="special-preference" data-enabled="false">Desactivar sorpresas emergentes</button><button type="button" class="btn btn-ghost btn-sm" data-action="special-preference" data-enabled="true">Activar sorpresas</button></div>') +
        (cards || '<p class="muted">Todavía no hay mensajes.</p>') + '</div><div class="modal-foot">' +
        (page > 0 ? '<button type="button" class="btn btn-ghost" data-action="special-history" data-page="' + (page-1) + '">Anterior</button>' : '') +
        (data.more ? '<button type="button" class="btn btn-ghost" data-action="special-history" data-page="' + (page+1) + '">Siguiente</button>' : '') +
        '<button type="button" class="btn btn-primary" data-action="close-modal">Cerrar</button></div>',{className:'special-message-modal'});
    } catch (error) {
      if (specialCurrent(context) && generation === modalGeneration) { closeModal(); toast('No se pudieron cargar los detalles.', 'error'); }
    }
  }

  function openSpecialCompose(item) {
    const context = specialSession;
    if (!specialCurrent(context) || context.role !== 'sender') return;
    const scheduled = item && new Date(item.deliver_at).getTime() > Date.now();
    openModal(specialHeader(item ? 'Editar detalle' : 'Nuevo detalle especial') +
      '<form data-form="special-message" data-id="' + esc(item ? item.id : '') + '" data-state="' + esc(item ? item.state : '') + '" novalidate><div class="modal-body">' +
      fieldHTML({label:'Título',name:'title',value:item ? item.title : '',required:true,maxlength:160}) +
      textareaFieldHTML({label:'Mensaje',name:'body',value:item ? item.body : '',rows:8,maxlength:20000,emoji:true,rich:true}) +
      selectFieldHTML({label:'Envío',name:'delivery',value:scheduled ? 'scheduled' : 'now',options:[{value:'now',label:'Inmediato'},{value:'scheduled',label:'Programado'}]}) +
      '<div class="field" data-special-schedule' + (scheduled ? '' : ' hidden') + '><label for="special-deliver-at">Fecha y hora programada (Monterrey)</label><input id="special-deliver-at" type="datetime-local" name="deliverAt" value="' + esc(scheduled ? specialLocalParts(new Date(item.deliver_at)) : '') + '"' + (scheduled ? ' required' : ' disabled') + '><p class="field-help">El detalle estará disponible a partir de esta fecha y hora.</p></div>' +
      (!item ? '<div class="field"><label for="special-images">Fotografías (máximo 6)</label><input type="file" id="special-images" name="photos" accept="image/png,image/jpeg,image/webp" multiple></div>' :
        '<p class="field-help">Las fotografías ya reservadas no se reemplazan. Si un borrador quedó incompleto, cancélalo y crea otro.</p>') +
      formErrorHTML() + '</div><div class="modal-foot"><button type="button" class="btn btn-ghost" data-action="special-history">Volver</button>' +
      '<button type="submit" class="btn btn-primary">' + (item && item.state === 'published' ? 'Guardar cambios' : 'Publicar detalle') + '</button></div></form>',
      {className:'special-message-modal'});
  }

  async function handleSpecialMessageForm(form) {
    const context = specialSession;
    if (!specialCurrent(context) || context.role !== 'sender') {
      showFormError(form, 'La sesión ya no permite publicar detalles. Vuelve a iniciar sesión.');
      return;
    }
    // onSubmit owns the busy flag and double-submit protection for every form.
    const generation = modalGeneration;
    const stillCurrent = function () { return specialCurrent(context) && generation === modalGeneration && form.isConnected; };
    try {
      const data = new FormData(form);
      const title = String(data.get('title') || '').trim(), body = String(data.get('body') || '').trim();
      if (!title || title.length > 160 || !body || body.length > 20000) throw new Error('Escribe un título y un mensaje válidos.');
      const delivery = data.get('delivery') === 'scheduled' ? specialScheduleIso(String(data.get('deliverAt') || '')) : null;
      const photos = form.querySelector('input[type="file"]');
      const files = photos ? Array.from(photos.files || []) : [];
      if (files.length > 6) throw new Error('Puedes agregar hasta seis fotos.');
      // Normalize and size-check the entire gallery before creating a draft.
      const prepared = [];
      for (const file of files) {
        if (!stillCurrent()) return;
        prepared.push(await DB.prepareSpecialMessagePhoto(file));
      }
      if (!stillCurrent()) return;
      const fields = {p_title:title,p_body:body,p_deliver_at:delivery};
      let id = form.dataset.id;
      if (id) {
        await DB.specialMessageAction(Object.assign({p_action:'edit',p_message_id:id},fields));
      } else {
        const draft = await DB.specialMessageAction(Object.assign({p_action:'create'},fields));
        id = draft && draft.id;
        if (!id) throw new Error('No se pudo crear el borrador.');
      }
      if (!stillCurrent()) return;
      form.dataset.id = id;
      for (let i=0;i<files.length;i++) {
        if (!stillCurrent()) return;
        await DB.uploadSpecialMessagePhoto(id,i+1,prepared[i]);
      }
      if (!stillCurrent()) return;
      if (form.dataset.state !== 'published') await DB.specialMessageAction({p_action:'publish',p_message_id:id});
      if (!stillCurrent()) return;
      closeModal(); toast(delivery ? 'Detalle programado.' : 'Detalle disponible.', 'success');
      await openSpecialHistory(0);
    } catch (error) {
      if (stillCurrent()) {
        const message = error && error.specialPhotoMessage ? error.specialPhotoMessage : (!form.dataset.id ? (error.message || 'No se pudo guardar.') : 'No se pudo completar la operación.');
        showFormError(form, message + (form.dataset.id ? ' Revisa el borrador en el historial antes de reintentar. Si hay fotos reservadas, elimínalo y crea uno nuevo.' : ''));
      }
    }
  }


  // A session-scoped count; no notification content is saved in localStorage.
  let notificationState = {owner:null,available:false,count:0,last:0,loading:false};
  function notificationCurrent(context) {
    const me=DB.getSessionUser();
    return context===notificationState && !!me && me.active && me.id===context.owner;
  }
  function resetNotifications(owner) {
    notificationState={owner:owner||null,available:false,count:0,last:0,loading:false};
    if (modalRoot.querySelector('.portal-notification-modal')) closeModal();
  }
  function notificationButton() {
    const context=notificationState;
    const sleeping=context.available&&context.count===0;
    const label=context.available?(context.count?'Notificaciones: '+context.count+' sin leer':'Notificaciones: todo al día'):'Notificaciones';
    return '<div class="portal-notification-anchor"><button type="button" class="icon-btn portal-notification-button'+(sleeping?' is-sleeping':'')+'" data-count="'+context.count+'" data-action="portal-notification-toggle" aria-label="'+esc(label)+'" aria-expanded="false" aria-controls="portal-notification-popover" title="'+esc(label)+'">' +
      icon('bell',20) + '<span class="portal-notification-zzz" aria-hidden="true"><i>z</i><i>z</i><i>Z</i></span><span class="portal-notification-count" aria-live="polite"' + (context.count?'':' hidden') + '>' +
      esc(context.count>99?'99+':context.count) + '</span></button>' +
      '<section id="portal-notification-popover" class="portal-notification-popover" aria-label="Notificaciones recientes" hidden></section></div>';
  }
  function paintNotificationCount() {
    document.querySelectorAll('.portal-notification-button').forEach(function (button) {
      // Keep the entry point visible even during a temporary network failure.
      const count=button.querySelector('.portal-notification-count'),context=notificationState;
      const sleeping=context.available&&context.count===0;
      const increased=context.available&&context.count>Number(button.dataset.count||0);
      button.classList.toggle('is-sleeping',sleeping);
      if(increased){button.classList.remove('is-waking');void button.offsetWidth;button.classList.add('is-waking');}
      else if(!context.available||!context.count)button.classList.remove('is-waking');
      button.dataset.count=String(context.count);
      const label=context.available?(context.count?'Notificaciones: '+context.count+' sin leer':'Notificaciones: todo al día'):'Notificaciones';
      button.setAttribute('aria-label',label);button.title=label;
      if (count) { count.hidden=!context.count; count.textContent=context.count>99?'99+':String(context.count); }
    });
  }
  async function refreshNotificationCount(force) {
    const context=notificationState;
    if (!notificationCurrent(context)) return;
    if(context.loading){if(force)context.refreshPending=true;return;}
    if(!force && Date.now()-context.last<20000)return;
    context.loading=true;context.last=Date.now();
    try {
      const count=await DB.portalNotificationCount();
      if (!notificationCurrent(context)) return;
      context.available=count!==null;context.count=count||0;
      paintNotificationCount();
    } catch (error) {
      if (notificationCurrent(context)) { context.available=false;context.count=0;paintNotificationCount(); }
    } finally {
      context.loading=false;
      if(context.refreshPending&&notificationCurrent(context)){context.refreshPending=false;void refreshNotificationCount(true);}
    }
  }
  function notificationTitle(item) {
    if (item.kind==='private_space_message') return 'Nuevo mensaje en Mi espacio';
    if (item.assignee_id===notificationState.owner) return 'Te asignaron una tarea';
    return 'Tarea asignada a ' + (item.assignee && item.assignee.name || 'una persona');
  }
  function notificationDepartment(item) {
    const area=item.task && item.task.department;
    return area==='hr'?'Recursos Humanos':area==='it'?'Sistemas':area==='general'?'General':'';
  }
  function notificationHeader() {
    return '<div class="modal-head"><h2>' + icon('bell',18) + ' Notificaciones</h2><button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x',18) + '</button></div>';
  }
  function notificationRows(items) {
    return items.map(function (item) {
        const read=Array.isArray(item.receipts)&&item.receipts.length>0;
        const target=item.kind==='task_assigned'&&item.task_id?'#/tarea/'+encodeURIComponent(item.task_id):item.kind==='private_space_message'?'#/espacio':'';
        const sub=item.kind==='task_assigned'&&item.task ? item.task.title + (notificationDepartment(item)?' · '+notificationDepartment(item):'') : '';
        return '<div class="portal-notification-item"><button type="button" class="portal-notification-row'+(read?'':' is-unread')+'" data-action="portal-notification-open" data-id="'+esc(item.id)+'" data-target="'+esc(target)+'">' +
          icon(item.kind==='task_assigned'?'list':'lock',18)+'<span><strong>'+esc(notificationTitle(item))+'</strong>' +
          (sub?'<span>'+esc(sub)+'</span>':'')+'<small>'+esc(formatCreatedAt(item.created_at))+'</small></span>'+
          (read?'':'<span class="portal-notification-dot" aria-label="Sin leer"></span>')+'</button><div class="portal-notification-item-actions">'+
          (read?'':'<button type="button" class="icon-btn" data-action="portal-notification-mark-read" data-id="'+esc(item.id)+'" aria-label="Marcar como leída" title="Marcar como leída">'+icon('check',16)+'</button>')+
          '<button type="button" class="icon-btn portal-notification-delete" data-action="portal-notification-dismiss" data-id="'+esc(item.id)+'" aria-label="Eliminar notificación" title="Eliminar notificación">'+icon('trash',16)+'</button></div></div>';
      }).join('');
  }
  function closeNotificationPopover(restoreFocus) {
    const panel=document.getElementById('portal-notification-popover');
    const button=document.querySelector('.portal-notification-button');
    if (panel) {panel.hidden=true;panel.innerHTML='';}
    if (button) {button.setAttribute('aria-expanded','false');if(restoreFocus)button.focus();}
  }
  async function openNotificationPopover(force) {
    const context=notificationState, panel=document.getElementById('portal-notification-popover');
    const button=document.querySelector('.portal-notification-button');
    if (!notificationCurrent(context)||!panel||!button) return;
    if (!force&&!panel.hidden) {closeNotificationPopover(true);return;}
    panel.hidden=false;button.setAttribute('aria-expanded','true');
    const request=String((Number(panel.dataset.request)||0)+1);panel.dataset.request=request;
    const current=function () {return notificationCurrent(context)&&panel.isConnected&&!panel.hidden&&panel.dataset.request===request;};
    const header='<div class="portal-notification-popover-head"><strong>Notificaciones</strong><button type="button" class="icon-btn" data-action="portal-notification-close" aria-label="Cerrar">'+icon('x',16)+'</button></div>';
    const footer='<button type="button" class="portal-notification-all" data-action="portal-notifications">Mostrar todas las notificaciones '+icon('chevronDown',16)+'</button>';
    panel.innerHTML=header+'<p class="portal-notification-empty" role="status">Cargando…</p>'+footer;
    void refreshNotificationCount(true);
    try {
      const data=await DB.portalNotificationPage(0,5,true);
      if(!current())return;
      panel.innerHTML=header+(data.rows.length?'<div class="portal-notification-popover-tools"><button type="button" class="btn btn-ghost btn-sm" data-action="portal-notifications-read-all">Marcar todas como leídas</button></div>':'')+
        '<div class="portal-notification-recent">'+(notificationRows(data.rows)||'<div class="portal-notification-empty portal-notification-rest">'+icon('bell',28)+'<strong>¡Todo al día!</strong><span>Tu campanita está descansando.</span></div>')+'</div>'+footer;
    }catch(error){
      if(current())panel.innerHTML=header+'<p class="portal-notification-empty" role="alert">No se pudieron cargar las notificaciones.</p><button type="button" class="btn btn-ghost btn-sm portal-notification-retry" data-action="portal-notification-retry">Reintentar</button>'+footer;
    }
  }
  async function openNotificationCenter(page) {
    const context=notificationState;
    if (!notificationCurrent(context)) return;
    closeNotificationPopover(false);
    openModal(notificationHeader()+'<div class="modal-body"><p>Cargando…</p></div>',{className:'portal-notification-modal'});
    const generation=modalGeneration;
    try {
      const data=await DB.portalNotificationPage(page);
      if (!notificationCurrent(context)||generation!==modalGeneration) return;
      const rows=notificationRows(data.rows);
      openModal(notificationHeader()+'<div class="modal-body">'+
        '<div class="portal-notification-history-tools"><button type="button" class="btn btn-ghost btn-sm" data-action="portal-notifications-read-all">Marcar todas como leídas</button>'+
        '<button type="button" class="btn btn-ghost btn-sm btn-danger-text" data-action="portal-notifications-dismiss-read">'+icon('trash',14)+' Eliminar leídas</button></div>'+
        '<div class="portal-notification-list">'+(rows||'<p class="muted">No tienes notificaciones.</p>')+'</div></div>'+
        '<div class="modal-foot">'+(page>0?'<button type="button" class="btn btn-ghost" data-action="portal-notifications" data-page="'+(page-1)+'">Anterior</button>':'')+
        (data.more?'<button type="button" class="btn btn-ghost" data-action="portal-notifications" data-page="'+(page+1)+'">Siguiente</button>':'')+
        '<button type="button" class="btn btn-primary" data-action="close-modal">Cerrar</button></div>',{className:'portal-notification-modal'});
    } catch(error) {
      if(notificationCurrent(context)&&generation===modalGeneration){closeModal();toast('No se pudieron cargar las notificaciones.','error');}
    }
  }

  // Carga de datos por módulo: cada vista declara qué información necesita.
  function dataModulesForRoute(route, user) {
    const modules = ['core'];
    const add = function (name) { if (modules.indexOf(name) === -1) modules.push(name); };
    if (!user) return modules;
    if (route.name === 'dashboard') { add('tasks'); add('resources'); }
    else if (route.name === 'board' || route.name === 'tasks' || route.name === 'team') add('tasks');
    else if (route.name === 'task') { add('tasks'); add('taskDetail'); }
    else if (route.name === 'admin') { if (isSuperAdmin(user)) add('tasks'); }
    else if (route.name === 'resources') add('resources');
    else if (route.name === 'library') add('library');
    else if (route.name === 'privateSpace') add('privateSpace');
    return modules;
  }

  function dataOptionsForRoute(route) {
    if (route.name !== 'task' || !route.id) return null;
    const taskId = route.id;
    return {
      taskId: taskId,
      isTaskDetailCurrent: function () {
        const current = parseRoute();
        return current.name === 'task' && current.id === taskId;
      }
    };
  }

  let routeDataRequest = null;
  let routeDataError = null;
  let routeDataSession = 0;

  // Motion is a visual hint for ready-to-ready navigation only.
  const motionRoutes = new Set(['dashboard', 'board', 'tasks', 'resources', 'library',
    'team', 'admin', 'profile', 'privateSpace']);
  let lastMotionView = null;

  function routeMotionFor(route, user, ready) {
    const previous = lastMotionView;
    if (!ready || !user || !user.active || !motionRoutes.has(route.name)) {
      lastMotionView = null;
      return false;
    }
    const current = { name: route.name, owner: user.id, role: user.role,
      department: user.department, superAdmin: isSuperAdmin(user), session: routeDataSession };
    lastMotionView = current;
    return !!previous && previous.name !== current.name &&
      previous.owner === current.owner && previous.role === current.role &&
      previous.department === current.department && previous.superAdmin === current.superAdmin &&
      previous.session === current.session;
  }

  // Fase 12b: un solo título compartido entre tarjeta/fila y detalle de tarea.
  // La navegación ocurre de inmediato; la animación es un realce visual sin
  // bloquear el render ni conservar el DOM anterior.
  const taskSharedDuration = 200;
  const taskSharedEasing = 'cubic-bezier(0.23, 1, 0.32, 1)';
  const taskSharedMotion = { back: null, pending: null, animation: null, target: null, previousOrigin: null };

  function taskSharedReducedMotion() {
    if (typeof window.matchMedia !== 'function') return false;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    return !!(media && media.matches);
  }

  function taskIdFromRowLink(link) {
    if (!link || typeof link.getAttribute !== 'function') return null;
    const href = link.getAttribute('href') || '';
    const match = /^#\/tarea\/([^/?#]+)$/.exec(href);
    if (!match) return null;
    try { return decodeURIComponent(match[1]); } catch (_) { return null; }
  }

  function taskSharedFontSize(element) {
    if (typeof window.getComputedStyle !== 'function') return 0;
    try {
      const computed = window.getComputedStyle(element);
      const size = computed ? parseFloat(computed.fontSize) : NaN;
      return Number.isFinite(size) && size > 0 ? size : 0;
    } catch (_) { return 0; }
  }

  function prepareTaskSharedElement(target, taskId) {
    taskSharedMotion.back = null;
    taskSharedMotion.pending = null;
    if (!target || typeof taskId !== 'string' || !taskId || typeof target.closest !== 'function') return false;
    if (!state.user || !state.user.active || taskSharedReducedMotion()) return false;
    const card = target.closest('.task-card[data-task-id]');
    let title = null;
    if (card) {
      if (!card.dataset || card.dataset.taskId !== taskId ||
          (card.classList && typeof card.classList.contains === 'function' && card.classList.contains('dragging'))) return false;
      title = typeof card.querySelector === 'function' ? card.querySelector('.task-card-title') : null;
    } else {
      const row = target.closest('a.task-row[href]');
      if (!row || taskIdFromRowLink(row) !== taskId) return false;
      title = typeof row.querySelector === 'function' ? row.querySelector('.row-title') : null;
    }
    if (!title || typeof title.getBoundingClientRect !== 'function') return false;
    const rect = title.getBoundingClientRect();
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) return false;
    const fontSize = taskSharedFontSize(title);
    taskSharedMotion.pending = {
      source: card ? 'board' : 'tasks',
      taskId: taskId,
      owner: state.user.id,
      role: state.user.role,
      department: state.user.department,
      superAdmin: isSuperAdmin(state.user),
      session: routeDataSession,
      left: rect.left,
      top: rect.top,
      fontSize: fontSize
    };
    return true;
  }

  function cancelTaskSharedElementAnimation() {
    const animation = taskSharedMotion.animation;
    const target = taskSharedMotion.target;
    const previousOrigin = taskSharedMotion.previousOrigin;
    taskSharedMotion.animation = null;
    taskSharedMotion.target = null;
    taskSharedMotion.previousOrigin = null;
    if (animation && typeof animation.cancel === 'function') {
      try { animation.cancel(); } catch (_) {}
    }
    if (target && target.style && target.style.transformOrigin === 'left top') {
      target.style.transformOrigin = previousOrigin || '';
    }
  }

  function resetTaskSharedMotion() {
    taskSharedMotion.back = null;
    taskSharedMotion.pending = null;
    cancelTaskSharedElementAnimation();
  }

  function playTaskSharedElement(route) {
    const returning = !!taskSharedMotion.back;
    const pending = taskSharedMotion.back || taskSharedMotion.pending;
    taskSharedMotion.pending = null;
    taskSharedMotion.back = null;
    if (!pending || !route ||
        !state.user || !state.user.active || state.user.id !== pending.owner ||
        state.user.role !== pending.role || state.user.department !== pending.department ||
        isSuperAdmin(state.user) !== pending.superAdmin ||
        routeDataSession !== pending.session || taskSharedReducedMotion()) return false;
    const sameDetail = route.name === 'task' && route.id === pending.taskId;
    if (returning && sameDetail) {
      taskSharedMotion.back = pending;
      return false;
    }
    if (returning ? route.name !== pending.source : !sameDetail) return false;
    if (!appEl || typeof appEl.querySelector !== 'function') return false;
    let selector = '.detail-title';
    if (returning) {
      if (!/^[a-zA-Z0-9_-]+$/.test(pending.taskId) || typeof document.elementFromPoint !== 'function') return false;
      selector = route.name === 'board'
        ? '.task-card:not(.dragging)[data-task-id="' + pending.taskId + '"] .task-card-title'
        : 'a.task-row[href="#/tarea/' + pending.taskId + '"] .row-title';
    }
    const title = appEl.querySelector(selector);
    if (!title || typeof title.getBoundingClientRect !== 'function' || typeof title.animate !== 'function') return false;
    const targetRect = title.getBoundingClientRect();
    if (!targetRect || !(targetRect.width > 0) || !(targetRect.height > 0)) return false;
    if (returning) {
      // Skip clipped columns, offscreen rows and titles behind another surface.
      const hit = document.elementFromPoint(targetRect.left + targetRect.width / 2, targetRect.top + targetRect.height / 2);
      if (hit !== title && !title.contains(hit)) return false;
    }
    const targetFontSize = returning ? 0 : taskSharedFontSize(title);
    let scale = 1;
    if (pending.fontSize > 0 && targetFontSize > 0) {
      scale = Math.max(0.35, Math.min(1, pending.fontSize / targetFontSize));
    }
    // Keep the returning title inside its row rather than crossing other cards.
    if (returning) scale = 0.96;
    const dx = returning ? 0 : pending.left - targetRect.left;
    const dy = returning ? 0 : pending.top - targetRect.top;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return false;
    cancelTaskSharedElementAnimation();
    const previousOrigin = title.style ? title.style.transformOrigin : '';
    if (title.style) title.style.transformOrigin = 'left top';
    let animation;
    try {
      animation = title.animate([
        { transform: 'translate3d(' + dx.toFixed(2) + 'px, ' + dy.toFixed(2) + 'px, 0) scale(' + scale.toFixed(3) + ')', opacity: 0.7 },
        { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 }
      ], { duration: taskSharedDuration, easing: taskSharedEasing, fill: 'none' });
    } catch (_) {
      if (title.style) title.style.transformOrigin = previousOrigin || '';
      return false;
    }
    if (!animation) {
      if (title.style) title.style.transformOrigin = previousOrigin || '';
      return false;
    }
    taskSharedMotion.animation = animation;
    taskSharedMotion.target = title;
    taskSharedMotion.previousOrigin = previousOrigin;
    const finish = function () {
      if (taskSharedMotion.animation !== animation) return;
      taskSharedMotion.animation = null;
      const currentTarget = taskSharedMotion.target;
      const origin = taskSharedMotion.previousOrigin;
      taskSharedMotion.target = null;
      taskSharedMotion.previousOrigin = null;
      if (currentTarget && currentTarget.style && currentTarget.style.transformOrigin === 'left top') {
        currentTarget.style.transformOrigin = origin || '';
      }
    };
    animation.onfinish = function () {
      if (!returning && taskSharedMotion.animation === animation) {
        const { source, taskId, owner, role, department, superAdmin, session } = pending;
        taskSharedMotion.back = { source, taskId, owner, role, department, superAdmin, session };
      }
      finish();
    };
    animation.oncancel = finish;
    return true;
  }

  function routeDataKey(route, modules) {
    return route.name + ':' + (route.id || '') + ':' + (route.section || '') + '|' + modules.join(',');
  }

  function routeLoadingHTML() {
    return '<div class="route-loading" role="status" aria-live="polite">' +
      '<p class="route-loading-status">Cargando…</p>' +
      '<div class="portal-sk-hero" aria-hidden="true"><span class="portal-sk-block portal-sk-title"></span><span class="portal-sk-block portal-sk-subtitle"></span></div>' +
      '<div class="portal-sk-stats" aria-hidden="true">' +
        [0, 1, 2, 3].map(function () {
          return '<div class="portal-sk-stat"><span class="portal-sk-block portal-sk-icon"></span><span class="portal-sk-block portal-sk-value"></span><span class="portal-sk-block portal-sk-line"></span></div>';
        }).join('') +
      '</div>' +
      '<div class="portal-sk-panels" aria-hidden="true">' +
        [0, 1, 2].map(function () {
          return '<div class="portal-sk-panel"><span class="portal-sk-block portal-sk-heading"></span><div class="portal-sk-chart"><span class="portal-sk-block"></span><span class="portal-sk-block"></span><span class="portal-sk-block"></span></div></div>';
        }).join('') +
      '</div>' +
    '</div>';
  }

  function ensureRouteData(route, modules) {
    const key = routeDataKey(route, modules);
    if (routeDataRequest && routeDataRequest.key === key) return;
    routeDataError = null;
    const request = { key: key, owner: state.user.id };
    request.promise = DB.ensureData(modules, dataOptionsForRoute(route)).then(function () {
      if (routeDataRequest !== request) return;
      routeDataRequest = null;
      const current = parseRoute();
      const owner = DB.getSessionUser();
      // Si la carga se descartó por navegación, render vuelve a solicitar los
      // módulos que falten en vez de dejar el skeleton hasta el próximo sondeo.
      if (state.user && owner && owner.active && owner.id === request.owner && routeDataKey(current, dataModulesForRoute(current, owner)) === key) render();
    }, function (error) {
      if (routeDataRequest !== request) return;
      routeDataRequest = null;
      routeDataError = { key: key, message: (error && error.message) || 'No se pudieron cargar los datos de esta sección.' };
      const current = parseRoute();
      const owner = DB.getSessionUser();
      if (state.user && owner && owner.active && owner.id === request.owner && routeDataKey(current, dataModulesForRoute(current, owner)) === key) render();
    });
    routeDataRequest = request;
  }

  function renderRouteDataState(route, modules) {
    taskSharedMotion.back = null;
    const key = routeDataKey(route, modules);
    let content;
    if (route.name !== 'task') taskSharedMotion.pending = null;
    if (routeDataError && routeDataError.key === key) {
      taskSharedMotion.pending = null;
      content = emptyState({
        iconName: 'alert',
        title: 'No se pudieron cargar los datos',
        text: esc(routeDataError.message) + ' Revisa tu conexión e inténtalo de nuevo.',
        action: '<button type="button" class="btn btn-primary btn-sm" data-action="retry-route-data">Reintentar</button>'
      });
    } else {
      ensureRouteData(route, modules);
      content = routeLoadingHTML();
    }
    destroyInventoryMount();
    renderShell(route, { content: content });
  }

  function render() {
    cancelTaskSharedElementAnimation();
    if(modalRoot.querySelector('.profile-preview-modal'))closeModal();
    destroyTaskAssetsMount();
    if (emojiPickerEl) closeEmojiPicker();
    const previousUserId = state.user && state.user.id;
    state.user = DB.getSessionUser();
    if (!state.user || state.user.id !== previousUserId) resetTaskSharedMotion();
    const currentInventoryKey = inventoryRouteKey(parseRoute(), state.user);
    if (inventoryMount && inventoryMount.key !== currentInventoryKey) destroyInventoryMount();
    if (!state.user || state.user.id !== previousUserId || !CvCore.canManageCv(state.user)) {
      state.cv.selectedDeleteIds = [];
      state.cv.deletingBatch = null;
    }
    const specialOwner = state.user && state.user.active ? state.user.id : null;
    if (specialSession.owner !== specialOwner) resetSpecialSession(specialOwner);
    const notificationOwner=state.user&&state.user.active?state.user.id:null;
    if(notificationState.owner!==notificationOwner) resetNotifications(notificationOwner);

    if (!state.user) {
      if (DB.isAuthenticated()) {
        renderBootError('No se pudo cargar tu perfil. Intenta de nuevo en unos segundos.');
      } else {
        if (window.SplanTool && window.SplanTool.reset) window.SplanTool.reset();
        renderAuth();
      }
      return;
    }

    if (!state.user.active) {
      renderPending();
      return;
    }

    const route = parseRoute();
    if (inventoryModuleFailure && (inventoryModuleFailure.owner !== state.user.id ||
        inventoryModuleFailure.session !== routeDataSession || inventoryModuleFailure.key !== inventoryEntryKey(route))) {
      inventoryModuleFailure = null;
    }
    if (inventoryAccessBlockedOwner && inventoryAccessBlockedOwner !== state.user.id) inventoryAccessBlockedOwner = null;
    if (route.name === 'inventory' && !(inventoryModuleReady() ? inventoryRouteKey(route, state.user) : inventoryRoutePermitted(route, state.user))) {
      location.hash = '#/';
      return;
    }
    if (route.name === 'admin' && state.user.role !== 'admin') {
      location.hash = '#/';
      return;
    }
    if (route.name === 'team' && !isSuperAdmin(state.user)) {
      location.hash = state.user.role === 'admin' ? '#/admin' : '#/';
      return;
    }
    if (route.name === 'qr' && !isHrUser(state.user)) {
      location.hash = '#/';
      return;
    }
    if (route.name === 'splan' && !isHrUser(state.user) && !isSuperAdmin(state.user)) {
      location.hash = '#/';
      return;
    }
    if (route.name === 'privateSpace' && !isPrivateSpaceUser(state.user)) {
      location.hash = '#/';
      return;
    }
    if (route.name === 'cvs' && !CvCore.canAccessCv(state.user)) {
      location.hash = '#/';
      return;
    }

    if (route.name === 'library' && location.hash !== lastRenderedHash) {
      state.library.q = '';
      state.library.department = 'all';
      state.library.category = 'all';
      state.library.folderId = null;
    }

    const routeModules = dataModulesForRoute(route, state.user);
    if (!DB.hasData(routeModules, dataOptionsForRoute(route))) {
      renderRouteDataState(route, routeModules);
      return;
    }

    if (route.name === 'cvs') loadCvViewIfNeeded();

    // The shell is rebuilt during cloud sync; keep each board column in place.
    const boardScroll = route.name === 'board' && location.hash === lastRenderedHash && previousUserId === state.user.id
      ? captureBoardScroll() : null;
    renderShell(route);
    if(route.name==='cvs'&&state.cv.tab==='results')paintCvDeleteSelection();
    void loadSpecialLogin();
    void refreshNotificationCount(false);
    if (boardScroll) restoreBoardScroll(boardScroll);

    if (location.hash !== lastRenderedHash) {
      lastRenderedHash = location.hash;
      window.scrollTo(0, 0);
    }
    playTaskSharedElement(route);
  }

  // Autenticación

  function productMark(size) {
    return '<span class="brand-mark">' + icon('portal360', size || 18) + '</span>';
  }

  function authSceneHTML() {
    const particles = [
      [12, 22, 16, 0], [84, 14, 20, -3], [70, 76, 14, -6], [24, 64, 18, -2],
      [48, 8, 22, -8], [90, 48, 15, -5], [8, 42, 19, -7], [36, 90, 17, -1],
      [60, 30, 21, -9], [16, 86, 13, -4], [78, 92, 23, -10], [44, 52, 18, -6]
    ];
    return '<div class="auth-scene">' +
      particles.map(function (p) {
        return '<span class="auth-particle" style="--px:' + p[0] + '%;--py:' + p[1] + '%;--dur:' + p[2] + 's;--delay:' + p[3] + 's"></span>';
      }).join('') +
      '<span class="auth-scene-glow auth-scene-glow-a"></span>' +
      '<span class="auth-scene-glow auth-scene-glow-b"></span>' +
      '<svg class="auth-planet-art" viewBox="0 0 600 540" fill="none" aria-hidden="true">' +
        '<defs><radialGradient id="portalPlanet" cx="30%" cy="22%" r="85%"><stop stop-color="#d2efff"/><stop offset=".18" stop-color="#408fff"/><stop offset=".52" stop-color="#123d94"/><stop offset="1" stop-color="#030b20"/></radialGradient><clipPath id="portalPlanetClip"><circle cx="300" cy="270" r="174"/></clipPath><linearGradient id="portalPlanetSheen"><stop stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><radialGradient id="portalAtmosphere"><stop offset=".72" stop-color="#176bff" stop-opacity="0"/><stop offset=".82" stop-color="#368dff" stop-opacity=".32"/><stop offset="1" stop-color="#176bff" stop-opacity="0"/></radialGradient></defs>' +
        '<circle cx="300" cy="270" r="215" fill="url(#portalAtmosphere)"/><circle cx="300" cy="270" r="181" stroke="#448dff" stroke-opacity=".24" stroke-width="3"/><circle cx="300" cy="270" r="174" fill="url(#portalPlanet)" stroke="#83baff" stroke-opacity=".8"/>' +
        '<g clip-path="url(#portalPlanetClip)"><g class="auth-planet-grid" stroke="#b5dbff" stroke-opacity=".16">' +
          Array.from({length:12}, function (_, i) { return '<ellipse cx="' + (108 + i * 64) + '" cy="270" rx="65" ry="174"/>'; }).join('') +
        '</g><g stroke="#b5dbff" stroke-opacity=".25"><ellipse cx="300" cy="270" rx="174" ry="32"/><ellipse cx="300" cy="220" rx="166" ry="26"/><ellipse cx="300" cy="320" rx="166" ry="26"/><ellipse cx="300" cy="175" rx="145" ry="17"/><ellipse cx="300" cy="365" rx="145" ry="17"/></g><rect class="auth-planet-sheen" x="255" y="110" width="90" height="320" fill="url(#portalPlanetSheen)"/></g>' +
        '<g class="auth-planet-orbit"><ellipse cx="300" cy="270" rx="236" ry="78" transform="rotate(-28 300 270)" stroke="#75adff" stroke-opacity=".65"/><circle cx="508" cy="159" r="4" fill="#bce8ff"/></g>' +
        '<g class="auth-planet-orbit is-second"><ellipse cx="300" cy="270" rx="222" ry="94" transform="rotate(33 300 270)" stroke="#448dff" stroke-opacity=".48"/><circle cx="486" cy="391" r="3" fill="#83caff"/></g></svg>' +
      '<div class="auth-core">' + productMark(32) + '</div>' +
    '</div>';
  }

  function bindAuthScene() {
    const scene = appEl.querySelector('.auth-scene');
    if (!scene || !scene.offsetParent || !window.matchMedia('(pointer: fine)').matches) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    scene.addEventListener('pointermove', function (event) {
      if (frame) return;
      scene.classList.add('is-tilting');
      frame = requestAnimationFrame(function () {
        frame = 0;
        const rect = scene.getBoundingClientRect();
        const px = (event.clientX - rect.left) / rect.width - 0.5;
        const py = (event.clientY - rect.top) / rect.height - 0.5;
        scene.style.setProperty('--tilt-x', (py * -4).toFixed(2) + 'deg');
        scene.style.setProperty('--tilt-y', (px * 4).toFixed(2) + 'deg');
      });
    });
    scene.addEventListener('pointerleave', function () {
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      scene.classList.remove('is-tilting');
      scene.style.setProperty('--tilt-x', '0deg');
      scene.style.setProperty('--tilt-y', '0deg');
    });
  }

  function authPitchHTML() {
  return '<div class="auth-pitch">' +
    '<h2>Todo tu trabajo. <strong>Un solo lugar.</strong></h2>' +
    '<p>Conecta personas, simplifica procesos y transforma la manera de trabajar.</p>' +
    '<span class="auth-pitch-note">Hecho para equipos que quieren claridad.</span>' +
    '</div>';
}

function authLayout(cardHTML) {
    return '<div class="auth">' +
      '<main class="auth-panel">' +
        '<div class="auth-card">' +
          '<div class="auth-form-brand">' + productMark(20) + '<span class="brand-product">Portal360</span></div>' +
          cardHTML +
          '<p class="auth-foot">Portal360 · Acceso del equipo</p>' +
        '</div>' +
      '</main>' +
      '<aside class="auth-brand" aria-hidden="true">' + authSceneHTML() + authPitchHTML() + '</aside>' +
    '</div>';
  }

  function renderAuth() {
    routeDataSession += 1;
    lastMotionView = null;
    resetTaskSharedMotion();
    routeDataRequest = null;
    routeDataError = null;
    resetTaskViewState();
    resetInventoryLoadUi();
    if(modalRoot.querySelector('.profile-preview-modal'))closeModal();
    destroyInventoryMount();
    const mode = state.authMode || 'login';
    if (!state.user) applyColorPreferences({});
    document.title = (mode === 'signup' ? 'Crear cuenta' : 'Iniciar sesión') + ' · Portal360';

    let card;
    if (state.authNotice) card = authNoticeHTML(state.authNotice);
    else if (mode === 'signup') card = signupFormHTML();
    else card = loginFormHTML();

    appEl.innerHTML = authLayout(card);
    bindAuthScene();

    const firstInput = appEl.querySelector('input:not([type="hidden"])');
    if (firstInput && window.matchMedia('(pointer: fine)').matches) setTimeout(function () {
      if (firstInput.isConnected && document.activeElement === document.body) firstInput.focus({ preventScroll: true });
    }, 60);
  }

  function authNoticeHTML(notice) {
    return '<div class="auth-head">' +
        '<h1>' + esc(notice.title) + '</h1>' +
      '</div>' +
      '<div class="auth-message">' + icon(notice.icon || 'mail', 24) + '<p>' + notice.text + '</p></div>' +
      '<button type="button" class="btn btn-primary btn-block" data-action="auth-back">Volver a iniciar sesión</button>';
  }

  function loginFormHTML() {
    return (
      '<div class="auth-head">' +
        '<h1>Inicia sesión</h1>' +
        '<p>Tu equipo y tus tareas siguen donde los dejaste.</p>' +
      '</div>' +
      '<form data-form="login" novalidate>' +
        '<div class="field">' +
          '<label for="login-email">Correo electrónico</label>' +
          '<input id="login-email" name="email" type="email" autocomplete="email" required>' +
        '</div>' +
        '<div class="field">' +
          '<label for="login-password">Contraseña</label>' +
          '<div class="input-wrap has-toggle">' +
            '<input id="login-password" name="password" type="password" autocomplete="current-password" required>' +
            '<button type="button" class="pass-toggle" data-action="toggle-pass" aria-label="Mostrar contraseña">' + icon('eye', 18) + '</button>' +
          '</div>' +
        '</div>' +
        '<p class="form-error" data-error role="alert" hidden></p>' +
        '<button type="submit" class="btn btn-primary btn-block btn-lg">Iniciar sesión</button>' +
      '</form>' +
      '<p class="auth-switch">¿No tienes cuenta? <button type="button" class="link-button" data-action="show-signup">Crear una cuenta</button></p>' +
      '<p class="auth-help">¿Olvidaste tu contraseña? Pídele al administrador que te ayude a restablecerla.</p>'
    );
  }

  function signupFormHTML() {
    return (
      '<div class="auth-head">' +
        '<h1>Crea tu cuenta</h1>' +
        '<p>Usa tu correo de trabajo. Después el administrador activará tu acceso.</p>' +
      '</div>' +
      '<form data-form="signup" novalidate>' +
        '<div class="field">' +
          '<label for="signup-name">Nombre completo</label>' +
          '<input id="signup-name" name="name" type="text" autocomplete="name" required maxlength="80">' +
        '</div>' +
        '<div class="field">' +
          '<label for="signup-email">Correo electrónico</label>' +
          '<input id="signup-email" name="email" type="email" autocomplete="email" required>' +
        '</div>' +
        '<div class="field">' +
          '<label for="signup-password">Contraseña</label>' +
          '<div class="input-wrap has-toggle">' +
            '<input id="signup-password" name="password" type="password" autocomplete="new-password" required>' +
            '<button type="button" class="pass-toggle" data-action="toggle-pass" aria-label="Mostrar contraseña">' + icon('eye', 18) + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="field">' +
          '<label for="signup-confirm">Confirmar contraseña</label>' +
          '<div class="input-wrap has-toggle">' +
            '<input id="signup-confirm" name="confirm" type="password" autocomplete="new-password" required>' +
            '<button type="button" class="pass-toggle" data-action="toggle-pass" aria-label="Mostrar contraseña">' + icon('eye', 18) + '</button>' +
          '</div>' +
        '</div>' +
        '<p class="form-error" data-error role="alert" hidden></p>' +
        '<button type="submit" class="btn btn-primary btn-block btn-lg">Crear cuenta</button>' +
      '</form>' +
      '<p class="auth-switch">¿Ya tienes cuenta? <button type="button" class="link-button" data-action="show-login">Inicia sesión</button></p>' +
      '<p class="auth-help">El administrador general revisará tu solicitud y aprobará tu acceso.</p>'
    );
  }

  function renderPending() {
    routeDataSession += 1;
    lastMotionView = null;
    resetTaskSharedMotion();
    routeDataRequest = null;
    routeDataError = null;
    resetInventoryLoadUi();
    if(modalRoot.querySelector('.profile-preview-modal'))closeModal();
    destroyInventoryMount();
    const me = state.user || DB.getSessionUser();
    document.title = 'Cuenta pendiente · Portal360';
    const name = me ? esc(me.name) : '';
    const email = me && me.email ? esc(me.email) : '';

    appEl.innerHTML = authLayout(
      '<div class="auth-head">' +
        '<h1>Tu cuenta está pendiente</h1>' +
        '<p>' + (name ? 'Hola, ' + name + '. ' : '') + 'Tu cuenta aún no está activa.</p>' +
      '</div>' +
      '<div class="auth-message auth-message-info">' + icon('clock', 24) +
        '<p>Pide al administrador que active tu cuenta. Cuando lo haga, pulsa «Reintentar».</p>' +
      '</div>' +
      (email ? '<p class="pending-email">' + icon('mail', 15) + email + '</p>' : '') +
      '<button type="button" class="btn btn-primary btn-block" data-action="retry-pending">Reintentar</button>' +
      '<button type="button" class="btn btn-ghost btn-block" data-action="logout">Cerrar sesión</button>'
    );
  }

  function renderBoot() {
    routeDataSession += 1;
    lastMotionView = null;
    resetTaskSharedMotion();
    routeDataRequest = null;
    routeDataError = null;
    resetInventoryLoadUi();
    destroyInventoryMount();
    document.title = 'Conectando · Portal360';
    if (bootPlaceholder) appEl.replaceChildren(bootPlaceholder.cloneNode(true));
    else appEl.innerHTML = '<div class="boot-screen"><div class="boot-card"><p role="status">Preparando Portal360…</p></div></div>';
  }

  function renderBootError(message) {
    routeDataSession += 1;
    lastMotionView = null;
    resetTaskSharedMotion();
    routeDataRequest = null;
    routeDataError = null;
    resetInventoryLoadUi();
    if(modalRoot.querySelector('.profile-preview-modal'))closeModal();
    destroyInventoryMount();
    document.title = 'Sin conexión · Portal360';
    appEl.innerHTML = '<div class="boot-screen"><div class="boot-card">' +
      '<span class="boot-error-icon">' + icon('alert', 24) + '</span>' +
      '<h1>No se pudo conectar</h1>' +
      '<p>' + esc(message || 'Revisa tu conexión e intenta de nuevo.') + '</p>' +
      '<button type="button" class="btn btn-primary" data-action="retry-boot">Reintentar</button>' +
    '</div></div>';
  }

  // Estructura de la aplicación

  function renderShell(route, options) {
    const me = state.user;
    const customContent = options && options.content ? options.content : '';
    const activeKey = route.name === 'task' ? 'tasks' : route.name;
    const titles = {
      dashboard: 'Resumen',
      board: 'Tablero',
      tasks: 'Tareas',
      task: 'Tarea',
      team: 'Equipo',
      admin: 'Administración',
      profile: 'Mi perfil',
      resources: 'Recursos',
      library: 'Biblioteca',
      cvs: 'Resumir CVs',
      qr: 'QR a PDF',
      splan: 'Splan',
      privateSpace: 'Mi espacio',
      inventory: 'Inventarios'
    };

    const navItem = function (hash, label, iconName, key) {
      return '<a class="nav-item' + (activeKey === key ? ' active' : '') + '" href="' + hash + '">' +
        icon(iconName, 18) + '<span>' + label + '</span></a>';
    };

    const privateSpaceLink = isPrivateSpaceUser(me)
      ? '<a class="sidebar-space' + (activeKey === 'privateSpace' ? ' active' : '') + '" href="#/espacio" title="Mi espacio privado">' +
          icon('lock', 15) + '<span>Mi espacio</span></a>'
      : '';

    const sidebar =
      '<aside class="sidebar" id="sidebar">' +
        '<a class="brand" href="#/">' +
          productMark(18) +
          '<span class="brand-product">Portal360</span>' +
        '</a>' +
        '<button type="button" class="btn btn-primary btn-block new-task-btn" data-action="new-task">' +
          icon('plus', 18) + ' Nueva tarea' +
        '</button>' +
        '<nav class="nav">' +
          '<p class="nav-label">Principal</p>' +
          navItem('#/', 'Resumen', 'home', 'dashboard') +
          navItem('#/tablero', 'Tablero', 'board', 'board') +
          navItem('#/tareas', 'Tareas', 'list', 'tasks') +
          navItem('#/recursos', 'Recursos', 'link', 'resources') +
          navItem('#/biblioteca', 'Biblioteca', 'folder', 'library') +
          (inventoryReadAllowed(me) ? navItem('#/inventarios', 'Inventarios', 'database', 'inventory') : '') +
          (CvCore.canAccessCv(me) ? navItem('#/cvs', 'Resumir CVs', 'fileText', 'cvs') : '') +
          (isHrUser(me) ? navItem('#/qr', 'QR a PDF', 'qr', 'qr') : '') +
          ((isHrUser(me) || isSuperAdmin(me)) ? navItem('#/splan', 'Splan', 'mail', 'splan') : '') +
          (me.role === 'admin'
            ? '<p class="nav-label">Equipo</p>' +
              (isSuperAdmin(me) ? navItem('#/equipo', 'Equipo', 'users', 'team') : '') +
              navItem('#/admin', isSuperAdmin(me) ? 'Administración' : 'Administración ' + (isHrUser(me) ? 'RH' : 'IT'), 'sliders', 'admin')
            : '') +
        '</nav>' +
        '<div class="sidebar-foot' + (privateSpaceLink ? ' has-private' : '') + '">' +
          privateSpaceLink +
          '<a class="sidebar-user" href="#/perfil" title="Mi perfil">' +
            avatar(me, 'sm') +
            '<span class="sidebar-user-text"><strong>' + esc(me.name) + '</strong><span>' + roleLabel(me) + (me.department && !isSuperAdmin(me) ? ' · ' + departmentLabel(me) : '') + '</span></span>' +
          '</a>' +
          '<button type="button" class="icon-btn sidebar-theme" data-action="toggle-theme" title="' + themeButtonLabel() + '" aria-label="' + themeButtonLabel() + '">' + icon(currentTheme === 'dark' ? 'sun' : 'moon', 18) + '</button>' +
          '<button type="button" class="icon-btn sidebar-logout" data-action="logout" title="Cerrar sesión" aria-label="Cerrar sesión">' + icon('logout', 18) + '</button>' +
        '</div>' +
      '</aside>';

    const mobileBar =
      '<header class="mobile-bar portal-global-bar">' +
        '<button type="button" class="icon-btn" data-action="toggle-nav" aria-label="Abrir menú">' + icon('menu', 22) + '</button>' +
        '<a class="mobile-brand" href="#/">' + productMark(16) + '<span class="mobile-product">Portal360</span></a>' +
        '<button type="button" class="btn btn-primary btn-icon" data-action="new-task" aria-label="Nueva tarea">' + icon('plus', 20) + '</button>' +
        notificationButton() +
      '</header>';

    let content = '';
    if (customContent) content = customContent;
    else if (route.name === 'dashboard') content = viewDashboard();
    else if (route.name === 'board') content = viewBoard();
    else if (route.name === 'tasks') content = viewTasks();
    else if (route.name === 'task') content = viewTaskDetail(route.id);
    else if (route.name === 'team') content = viewTeam();
    else if (route.name === 'admin') content = viewAdmin();
    else if (route.name === 'profile') content = viewProfile();
    else if (route.name === 'resources') content = viewResources();
    else if (route.name === 'library') content = viewLibrary();
    else if (route.name === 'cvs') content = viewCv();
    else if (route.name === 'qr') content = viewQr();
    else if (route.name === 'splan') content = viewSplan();
    else if (route.name === 'privateSpace') content = viewPrivateSpace();
    else if (route.name === 'inventory') content = '<div id="inventory-workspace-root"></div>';

    const nexusRoutes = ['dashboard','board','tasks','task','resources','library','team','admin','profile','privateSpace','qr'];
    const isNexusRoute = nexusRoutes.indexOf(route.name) !== -1;
    const moduleRoutes = ['inventory','cvs','splan'];
    const isModuleRoute = moduleRoutes.indexOf(route.name) !== -1;
    const welcome = route.name === 'dashboard' && !customContent && me.active &&
      (!lastMotionView || lastMotionView.name !== 'dashboard');
    const enterMotion = routeMotionFor(route, me, !customContent);
    appEl.innerHTML =
      '<div class="app nexus-app" id="app-shell">' +
        sidebar +
        '<div class="scrim" data-action="close-nav"></div>' +
        '<div class="main-wrap">' +
          mobileBar +
          '<main class="content' + (isNexusRoute ? ' nexus-workspace nexus-' + route.name : isModuleRoute ? ' nexus-module nexus-' + route.name : '') + (welcome ? ' welcome-enter' : '') + (enterMotion ? ' portal-route-enter' : '') + '" id="content">' + content + '</main>' +
        '</div>' +
      '</div>';

    document.title = (titles[route.name] || 'Tareas') + ' · Portal360';
    if (customContent) return;
    if (route.name === 'inventory') mountInventory(route, me);
    if (route.name === 'task') mountTaskAssets(route, me);

    if (route.name === 'qr' && window.QRTool) {
      window.QRTool.mount(document.getElementById('qr-tool-root'));
    }
    if (route.name === 'splan' && window.SplanTool) {
      window.SplanTool.mount(document.getElementById('splan-root'));
    }
    if (route.name === 'cvs') {
      scheduleCvNoticeDismiss();
    } else {
      clearCvNoticeTimer();
    }
  }

  // Componentes reutilizables

  function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
    const value = parts.map(function (part) { return part.charAt(0); }).join('');
    return (value || '?').toUpperCase();
  }

  function isHrUser(user) {
    return !!user && user.department === 'hr';
  }

  function isItUser(user) {
    return !!user && user.department === 'it';
  }

  function isSuperAdmin(user) {
    return !!user && user.role === 'admin' && user.isSuperAdmin === true;
  }

  function isPrivateSpaceUser(user) {
    return !!user && PRIVATE_SPACE_IDS.indexOf(user.id) !== -1;
  }

  function isAreaAdmin(user) {
    return !!user && user.role === 'admin' && !isSuperAdmin(user);
  }

  function isHrWorkspace(user) {
    return isHrUser(user) && !isSuperAdmin(user);
  }

  function isItWorkspace(user) {
    return isItUser(user) && !isSuperAdmin(user);
  }

  function roleLabel(user) {
    if (!user) return '';
    if (isSuperAdmin(user)) return 'Administrador general';
    if (isAreaAdmin(user)) return user.department === 'hr' ? 'Administrador RH' : user.department === 'it' ? 'Administrador IT' : 'Administrador';
    return 'Miembro';
  }

  function departmentLabel(user) {
    if (!user) return '';
    return user.department === 'hr' ? 'Recursos Humanos' : user.department === 'it' ? 'Sistemas' : 'General';
  }

  function avatar(user, size) {
    const cls = 'avatar avatar-' + (size || 'md');
    if (!user) {
      return '<span class="' + cls + ' team-avatar" title="Sin responsable">' + icon('users', size === 'xs' ? 11 : 13) + '</span>';
    }
    if (user.avatarUrl) {
      return '<img class="' + cls + ' avatar-photo' + (user.active === false ? ' is-muted' : '') + '" src="' + esc(user.avatarUrl) + '" alt="' + esc(user.name) + '" title="' + esc(user.name) + '" decoding="async">';
    }
    return '<span class="' + cls + (user.active === false ? ' is-muted' : '') + '" style="background-color:' + user.color + '" title="' + esc(user.name) + '">' + esc(initials(user.name)) + '</span>';
  }

  function profileTrigger(user, size, label) {
    if(!user||user.active!==true)return label?esc(label):avatar(user,size);
    const content=label?esc(label):avatar(user,size);
    return '<button type="button" class="profile-preview-trigger'+(label?' is-name':' is-avatar')+'" data-action="profile-preview" data-id="'+esc(user.id)+'" aria-haspopup="dialog" aria-label="Ver perfil de '+esc(user.name)+'">'+content+'</button>';
  }

  let profilePreviewTrigger=null;
  async function openProfilePreview(id,trigger) {
    const actor=DB.getSessionUser();
    if(!actor||!actor.active)return;
    profilePreviewTrigger=trigger;
    const close='<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar perfil">'+icon('x',18)+'</button>';
    const head='<div class="modal-head"><h2>Perfil</h2>'+close+'</div>';
    openModal(head+'<div class="modal-body" role="status">Consultando perfil…</div>',{className:'profile-preview-modal'});
    const generation=modalGeneration,hash=location.hash;
    const current=()=>{const me=DB.getSessionUser();return me&&me.active&&me.id===actor.id&&location.hash===hash&&generation===modalGeneration&&!!modalRoot.querySelector('.profile-preview-modal');};
    const focusClose=()=>{const modal=modalRoot.querySelector('.profile-preview-modal');if(modal){modal.setAttribute('aria-label','Vista previa del perfil');modal.querySelector('[data-action="close-modal"]')?.focus();}};
    focusClose();
    try {
      const person=await DB.getProfilePreview(id);
      if(!current())return;
      const body=person?'<div class="profile-preview-identity">'+avatar(person,'xl')+'<div><h3>'+esc(person.name)+'</h3>'+
        (person.department?'<p>'+esc(departmentLabel(person))+'</p>':'')+'</div></div>'+
        '<dl class="profile-preview-contact"><dt>Correo electrónico</dt><dd>'+esc(person.email||'No disponible para tu cuenta')+'</dd></dl>'
        :'<p class="muted">Perfil no disponible.</p>';
      openModal(head+'<div class="modal-body">'+body+'</div>',{className:'profile-preview-modal'});
      focusClose();
    }catch(_){if(current()){openModal(head+'<div class="modal-body" role="alert">No se pudo consultar el perfil.</div>',{className:'profile-preview-modal'});focusClose();}}
  }

  function statusBadge(statusId) {
    const s = STATUS_MAP[statusId] || STATUS_MAP.todo;
    return '<span class="badge status-' + s.id + '"><span class="dot" style="background:' + s.color + '"></span>' + s.name + '</span>';
  }

  function priorityBadge(priorityId) {
    const p = PRIORITY_MAP[priorityId] || PRIORITY_MAP.medium;
    return '<span class="badge prio-' + p.id + '"><span class="dot" style="background:' + p.color + '"></span>' + p.name + '</span>';
  }

  function userById(id) {
    return DB.getUser(id);
  }

  function taskAssigneeIds(task) {
    if (!task) return [];
    const ids = Array.isArray(task.assigneeIds) ? task.assigneeIds.filter(Boolean) : [];
    if (ids.length) return ids;
    return task.assigneeId ? [task.assigneeId] : [];
  }

  function taskUserById(id) {
    return DB.getUser(id) || (DB.getTaskUser ? DB.getTaskUser(id) : null);
  }

  function createUserLookup(loadUser) {
    const users = new Map();
    return function (id) {
      if (!users.has(id)) users.set(id, loadUser(id));
      return users.get(id);
    };
  }

  // Resolvedores locales por render: se crean y se descartan en cada vista.
  function taskUserLookup() {
    return createUserLookup(taskUserById);
  }

  function userByIdLookup() {
    return createUserLookup(userById);
  }

  function taskHasAssignee(task, userId) {
    return taskAssigneeIds(task).indexOf(userId) !== -1;
  }

  function taskAssigneeUsers(task, resolveUser) {
    const loadUser = resolveUser || taskUserById;
    return taskAssigneeIds(task).map(function (id) { return loadUser(id); }).filter(Boolean);
  }

  function taskAssigneeLabel(task, assignees) {
    const users = assignees || taskAssigneeUsers(task);
    if (!users.length) return 'Sin responsable';
    return users.map(function (user) { return user.name; }).join(', ');
  }

  function taskAssigneeAvatars(task, size, interactive, assignees) {
    const users = assignees || taskAssigneeUsers(task);
    if (!users.length) return avatar(null, size || 'xs');
    return '<span class="avatar-stack">' + users.map(function (user) { return interactive ? profileTrigger(user, size || 'xs') : avatar(user, size || 'xs'); }).join('') + '</span>';
  }

  function canChangeTaskAssignees(task, user) {
    if (!task || !user) return false;
    if (isSuperAdmin(user)) return true;
    if (isAreaAdmin(user) && task.department === user.department) return true;
    return task.createdBy === user.id;
  }

  function canDeleteTask(task, user) {
    if (!task || !user) return false;
    if (isSuperAdmin(user)) return true;
    // El admin de área solo elimina dentro de su departamento.
    if (isAreaAdmin(user)) return task.department === user.department;
    if (task.createdBy !== user.id) return false;
    const ids = taskAssigneeIds(task);
    if (isHrWorkspace(user)) return ids.length === 1 && ids[0] === user.id;
    return ids.length === 0 || (ids.length === 1 && ids[0] === user.id);
  }

  function canEditTaskFields(task, user) {
    if (!task || !user) return false;
    // El admin general conserva permisos generales.
    if (isSuperAdmin(user)) return true;
    // El admin de área conserva la edición completa solo en su departamento.
    if (isAreaAdmin(user) && task.department === user.department) return true;
    // El creador conserva la edición completa que permiten RLS y los triggers.
    if (task.createdBy === user.id) return true;
    // Las tareas sin responsable mantienen la edición anterior para quien pueda verlas.
    // Un responsable que no creó la tarea solo cambia estado/prioridad desde el detalle.
    return taskAssigneeIds(task).length === 0;
  }

  function compareViewTasks(a, b) {
    const weight = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
    if (weight) return weight;
    return String(b.createdAt).localeCompare(String(a.createdAt));
  }

  function sortForView(tasks) {
    return tasks.slice().sort(compareViewTasks);
  }

  // Vista: Resumen

  // Inserción estable: los empates conservan el orden original, incluso en el límite.
  function dashboardTopInsert(items, item, limit, compare) {
    if (items.length === limit && compare(item, items[limit - 1]) >= 0) return;
    let lo = 0;
    let hi = items.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (compare(item, items[mid]) < 0) hi = mid;
      else lo = mid + 1;
    }
    items.splice(lo, 0, item);
    if (items.length > limit) items.pop();
  }

  function dashboardTopTasks(tasks, limit) {
    // Una prioridad desconocida activa el comparador histórico (puede no ser
    // transitivo); conservar entonces el orden exacto de la ordenación completa.
    if (tasks.some(function (t) {
      return !Object.prototype.hasOwnProperty.call(PRIORITY_WEIGHT, t.priority);
    })) return sortForView(tasks).slice(0, limit);
    const top = [];
    tasks.forEach(function (t) { dashboardTopInsert(top, t, limit, compareViewTasks); });
    return top;
  }

  function dashboardRecentEvents(tasks) {
    const limit = 7;
    const top = [];
    const compare = function (a, b) { return b.sortKey.localeCompare(a.sortKey); };
    function offer(at, kind, actorId, task, body) {
      const sortKey = String(at);
      // No construir objetos de eventos que no pueden entrar en el top-7.
      if (top.length === limit && top[limit - 1].sortKey.localeCompare(sortKey) >= 0) return;
      dashboardTopInsert(top, { at: at, sortKey: sortKey, kind: kind, actorId: actorId, task: task, body: body }, limit, compare);
    }
    tasks.forEach(function (t) {
      offer(t.createdAt, 'created', t.createdBy, t);
      if (t.completedAt) offer(t.completedAt, 'done', null, t);
      t.comments.forEach(function (c) { offer(c.createdAt, 'comment', c.userId, t, c.body); });
    });
    return top;
  }

  function dashboardTaskStats(tasks) {
    const open = [];
    let doing = 0;
    let review = 0;
    let doneWeek = 0;
    tasks.forEach(function (t) {
      if (t.status !== 'done') open.push(t);
      if (t.status === 'doing') doing += 1;
      if (t.status === 'review') review += 1;
      if (t.status === 'done' && t.completedAt && isThisWeek(t.completedAt)) doneWeek += 1;
    });
    return { open: open, doing: doing, review: review, doneWeek: doneWeek };
  }

  function viewGeneralAdminHero(me, actions, users) {
    const allUsers = users || DB.getUsers();
    const activeUsers = allUsers.filter(function (u) { return u.active; }).length;
    const activeAreas = ['general', 'it', 'hr'].filter(function (area) {
      return allUsers.some(function (u) { return u.active && u.department === area; });
    }).length;
    return '<section class="hr-hero admin-hero">' +
        '<div class="hr-hero-copy">' +
          '<p class="hr-hero-eyebrow">' + formatLongDate() + ' · CONTROL GENERAL</p>' +
          '<h1>Hola, ' + esc(me.name) + '</h1>' +
          '<p class="hr-hero-sub">Vista global del portal: <strong>General, Sistemas y RH</strong>.</p>' +
          '<div class="admin-hero-actions">' + actions +
            '<a class="btn btn-admin-hero" href="#/admin">' + icon('sliders', 16) + ' Administración</a>' +
          '</div>' +
        '</div>' +
        '<div class="hr-hero-brand">' +
          productMark(20) +
          '<span class="hr-hero-tag">Admin general</span>' +
          '<span class="admin-hero-meta">' + activeUsers + ' ' + plural(activeUsers, 'persona activa', 'personas activas') + ' · ' + activeAreas + ' ' + plural(activeAreas, 'área', 'áreas') + '</span>' +
        '</div>' +
      '</section>';
  }

  function reflectionCard() {
    if (!state.user || state.user.id !== SPECIAL_PROFILE_ID) return '';
    if (state.reflectionIndex === null) {
      let index = 0;
      try {
        const last = parseInt(localStorage.getItem(REFLECTION_KEY), 10);
        if (Number.isFinite(last)) index = (last + 1) % REFLECTIONS.length;
        localStorage.setItem(REFLECTION_KEY, String(index));
      } catch (error) {
        /* Sin almacenamiento local: se muestra el primer mensaje. */
      }
      state.reflectionIndex = index;
    }
    const item = REFLECTIONS[state.reflectionIndex] || REFLECTIONS[0];
    return '<section class="reflection-card" aria-label="Mensaje para ti">' +
      '<span class="reflection-icon">' + icon('sparkles', 20) + '</span>' +
      '<div>' +
        '<p class="reflection-kind">' + esc(item.kind) + '</p>' +
        '<p class="reflection-text">' + esc(item.text) + '</p>' +
        (item.ref ? '<p class="reflection-ref">' + esc(item.ref) + '</p>' : '') +
      '</div>' +
    '</section>';
  }

  function viewDashboard() {
    const me = state.user;
    const isAdmin = isSuperAdmin(me);
    if (isHrWorkspace(me)) return viewAreaDashboard('hr');
    if (isItWorkspace(me)) return viewAreaDashboard('it');
    const all = DB.getTasks();
    const allUsers = isAdmin ? DB.getUsers() : null;
    const resolveTaskUser = taskUserLookup();
    const resolveUserById = userByIdLookup();
    const scopeAll = isAdmin && state.dashboardScope === 'all';
    const scopeTasks = scopeAll ? all : [];
    const unassigned = [];
    const unassignedOpen = [];
    const activeUsers = isAdmin ? (allUsers || []).filter(function (u) { return u.active; }).sort(function (a, b) {
      return a.name.localeCompare(b.name, 'es');
    }) : [];
    const openCounts = new Map();
    activeUsers.forEach(function (u) { openCounts.set(u.id, 0); });
    all.forEach(function (t) {
      const open = t.status !== 'done';
      if (scopeAll && !open) return;
      const ids = taskAssigneeIds(t);
      if (!scopeAll && ids.indexOf(me.id) !== -1) scopeTasks.push(t);
      if (!ids.length) {
        if (!isAdmin) unassigned.push(t);
        if (open) unassignedOpen.push(t);
      } else if (isAdmin && open) {
        const seen = new Set();
        ids.forEach(function (id) {
          if (seen.has(id) || !openCounts.has(id)) return;
          seen.add(id);
          openCounts.set(id, openCounts.get(id) + 1);
        });
      }
    });
    const summary = dashboardTaskStats(scopeTasks);
    const openTasks = summary.open;
    const doing = summary.doing;
    const review = summary.review;
    const doneWeek = summary.doneWeek;

    const scopeToggle = isAdmin
      ? '<div class="segmented" role="group" aria-label="Alcance del resumen">' +
          '<button type="button" class="segment' + (!scopeAll ? ' active' : '') + '" data-action="dashboard-scope" data-scope="mine" aria-pressed="' + (!scopeAll) + '">Mis tareas</button>' +
          '<button type="button" class="segment' + (scopeAll ? ' active' : '') + '" data-action="dashboard-scope" data-scope="all" aria-pressed="' + scopeAll + '">Todo el equipo</button>' +
        '</div>'
      : '';

    const newTaskButton = '<button type="button" class="btn btn-primary" data-action="new-task">' + icon('plus', 17) + ' Nueva tarea</button>';
    const actions = scopeToggle + newTaskButton;

    const stats =
      '<div class="stats-grid">' +
        statCard('inbox', 'indigo', openTasks.length, 'Tareas abiertas', scopeAll ? 'En el equipo' : (openTasks.length ? 'A tu cargo' : 'Sin pendientes'), 'open') +
        statCard('clock', 'blue', doing, 'En progreso', doing ? 'En movimiento' : 'Nada en curso', 'doing') +
        statCard('flag', 'amber', review, 'En revisión', review ? 'Listas para validar' : 'Nada en revisión', 'review') +
        statCard('checkCircle', 'green', doneWeek, 'Completadas', 'Esta semana', 'doneWeek') +
      '</div>';

    const listTitle = scopeAll ? 'Todas las tareas' : 'Mis tareas';
    const myTasksHTML = openTasks.length
      ? dashboardTopTasks(openTasks, 6).map(function (task) { return miniTaskRow(task, resolveTaskUser); }).join('')
      : emptyState({
          compact: true,
          iconName: 'checkCircle',
          title: scopeAll ? 'Sin tareas abiertas' : 'Todo al día',
          text: scopeAll ? 'No hay tareas abiertas en el equipo.' : 'No tienes tareas abiertas asignadas.',
          action: '<button type="button" class="btn btn-ghost btn-sm" data-action="new-task">Crear una tarea</button>'
        });

    const teamTasks = dashboardTopTasks(unassignedOpen, 5);

    const teamTasksHTML = teamTasks.length
      ? teamTasks.map(function (t) {
          const status = STATUS_MAP[t.status] || STATUS_MAP.todo;
          const priority = PRIORITY_MAP[t.priority] || PRIORITY_MAP.medium;
          return '<a class="mini-row" href="#/tarea/' + t.id + '">' +
            '<span class="mini-row-main"><span class="mini-row-title">' + esc(t.title) + '</span>' +
            '<span class="mini-row-sub">' + status.name + ' · ' + priority.name + '</span></span>' +
            avatar(null, 'sm') +
          '</a>';
        }).join('')
      : '<p class="panel-empty">No hay tareas sin responsable.</p>';

    let teamHTML = '';
    if (isAdmin) {
      const teamCounts = activeUsers.map(function (u) {
        return { user: u, open: openCounts.get(u.id) || 0 };
      });
      const maxOpen = Math.max.apply(null, [1].concat(teamCounts.map(function (c) { return c.open; })));
      teamHTML = teamCounts.length
        ? teamCounts.map(function (item) {
            const pct = Math.round((item.open / maxOpen) * 100);
            return '<button type="button" class="team-mini" data-action="go-user-tasks" data-id="' + item.user.id + '">' +
              avatar(item.user, 'sm') +
              '<span class="team-mini-info">' +
                '<span class="team-mini-line"><span class="team-mini-name">' + esc(item.user.name) + '</span><span class="team-mini-count">' + item.open + '</span></span>' +
                '<span class="bar"><span style="width:' + pct + '%;background:' + item.user.color + '"></span></span>' +
              '</span>' +
            '</button>';
          }).join('')
        : '<p class="panel-empty">Todavía no hay personas en el equipo.</p>';
    }

    const events = dashboardRecentEvents(all);

    const activityHTML = events.length
      ? events.map(function (event) {
          const user = event.kind === 'done'
            ? (taskAssigneeUsers(event.task, resolveTaskUser)[0] || null)
            : resolveUserById(event.actorId);
          const name = user ? user.name : 'Alguien';
          const taskLink = '<a class="inline-link" href="#/tarea/' + event.task.id + '">' + esc(truncate(event.task.title, 46)) + '</a>';
          let sentence = '';
          if (event.kind === 'created') sentence = '<strong>' + esc(name) + '</strong> creó ' + taskLink;
          else if (event.kind === 'done') sentence = '<strong>' + esc(name) + '</strong> completó ' + taskLink;
          else sentence = '<strong>' + esc(name) + '</strong> comentó en ' + taskLink;
          return '<div class="activity-row">' +
            avatar(user, 'sm') +
            '<div class="activity-body">' +
              '<p>' + sentence + '</p>' +
              (event.kind === 'comment' ? '<p class="activity-snippet">“' + esc(truncate(event.body, 74)) + '”</p>' : '') +
              '<span class="activity-time">' + timeAgo(event.at) + '</span>' +
            '</div>' +
          '</div>';
        }).join('')
      : '<p class="panel-empty">Aún no hay actividad. Crea la primera tarea para empezar.</p>';

    const head = isAdmin
      ? viewGeneralAdminHero(me, actions, allUsers)
      : viewHead({
          eyebrow: formatLongDate(),
          title: 'Hola, ' + esc(me.name) + (isHrUser(me) ? ' <span class="role-chip dept">Recursos Humanos</span>' : ''),
          sub: scopeAll ? 'Este es el panorama del equipo hoy.' : 'Este es tu panorama de hoy.',
          actions: actions
        });

    return '<div class="dash-aurora dash-nexus">' + head +
    reflectionCard() +
    stats +
    '<div class="nexus-section-label">Tu jornada</div>' + '<div class="dash-grid">' +
      '<div class="stack">' +
        '<section class="card">' +
          '<div class="card-head"><h2>' + listTitle + '</h2><a class="link" href="#/tareas">Ver todas ' + icon('arrowRight', 14) + '</a></div>' +
          '<div class="card-body list-body">' + myTasksHTML + '</div>' +
        '</section>' +
        '<section class="card">' +
          '<div class="card-head"><h2>Actividad reciente</h2></div>' +
          '<div class="card-body">' + activityHTML + '</div>' +
        '</section>' +
      '</div>' +
      '<div class="stack">' +
        '<section class="card">' +
          '<div class="card-head"><h2>Tareas sin responsable</h2><span class="count-pill">' + teamTasks.length + '</span></div>' +
          '<div class="card-body">' + teamTasksHTML + '</div>' +
        '</section>' +
        (isAdmin
          ? '<section class="card">' +
              '<div class="card-head"><h2>Equipo</h2><a class="link" href="#/equipo">Ver equipo ' + icon('arrowRight', 14) + '</a></div>' +
              '<div class="card-body">' + teamHTML + '</div>' +
            '</section>'
          : '') +
      '</div>' +
    '</div>' +
    '<div class="nexus-section-label">Panorama de tareas</div>' + '<div class="dashboard-charts">' +
      chartCardHTML(isAdmin ? (scopeAll ? 'Estado global' : 'Mis tareas') : 'Mis tareas', 'Por estado', statusBarsHTML(scopeTasks)) +
      chartCardHTML(isAdmin ? (scopeAll ? 'Prioridades globales' : 'Mis prioridades') : 'Mis prioridades', 'Tareas abiertas por prioridad', priorityDonutHTML(openTasks)) +
      (isAdmin
        ? chartCardHTML('Tareas por área', 'General, Sistemas y RH', areaChartHTML(scopeTasks))
        : chartCardHTML('Sin asignar', 'Tareas visibles sin responsable', statusBarsHTML(unassigned))) +
    '</div>' +
    '</div>';
  }

  function viewAreaDashboard(area) {
    const me = state.user;
    const admin = isAreaAdmin(me) && me.department === area;
    const areaLabel = area === 'hr' ? 'Recursos Humanos' : 'Sistemas';
    const areaShort = area === 'hr' ? 'RH' : 'IT';
    const areaTasks = DB.getTasks().filter(function (t) { return t.department === area; });
    const mine = admin ? areaTasks : areaTasks.filter(function (t) { return taskHasAssignee(t, me.id); });
    const summary = dashboardTaskStats(mine);
    const openTasks = summary.open;
    const doing = summary.doing;
    const review = summary.review;
    const doneWeek = summary.doneWeek;

    const stats =
      '<div class="stats-grid">' +
        statCard('inbox', 'indigo', openTasks.length, 'Tareas abiertas', openTasks.length ? (admin ? 'En el área' : 'A tu cargo') : 'Sin pendientes', 'open') +
        statCard('clock', 'blue', doing, 'En progreso', doing ? 'En movimiento' : 'Nada en curso', 'doing') +
        statCard('flag', 'amber', review, 'En revisión', review ? 'Listas para validar' : 'Nada en revisión', 'review') +
        statCard('checkCircle', 'green', doneWeek, 'Completadas', 'Esta semana', 'doneWeek') +
      '</div>';

    const resolveTaskUser = taskUserLookup();
    const tasksHTML = openTasks.length
      ? dashboardTopTasks(openTasks, 6).map(function (task) { return miniTaskRow(task, resolveTaskUser); }).join('')
      : emptyState({
          compact: true,
          iconName: 'checkCircle',
          title: admin ? 'Sin tareas abiertas en el área' : 'Todo al día',
          text: admin ? 'No hay tareas abiertas en ' + areaLabel + '.' : 'No tienes tareas abiertas asignadas.',
          action: '<button type="button" class="btn btn-ghost btn-sm" data-action="new-task">Crear una tarea</button>'
        });

    const resources = DB.getResources().filter(function (r) {
      return area === 'hr'
        ? (r.audience === 'hr' || r.audience === 'both' || r.audience === 'everyone')
        : (r.audience === 'it' || r.audience === 'everyone');
    }).slice(0, 6);
    const resourcesHTML = resources.length
      ? resources.map(function (resource) {
          return '<a class="hr-resource" href="' + esc(resource.url) + '" target="_blank" rel="noopener noreferrer">' +
            '<span class="resource-logo">' + esc(resourceInitial(resource)) + '</span>' +
            '<span class="hr-resource-main"><strong>' + esc(resource.title) + '</strong><small>' + esc(resourceHost(resource.url)) + '</small></span>' +
            icon('arrowRight', 15) +
          '</a>';
        }).join('')
      : emptyState({
          compact: true,
          iconName: 'link',
          title: 'Sin recursos asignados',
          text: 'Tu administrador todavía no ha asignado recursos a ' + areaLabel + '.'
        });

    return '<section class="hr-hero">' +
        '<div class="hr-hero-copy">' +
          '<p class="hr-hero-eyebrow">' + formatLongDate() + '</p>' +
          '<h1>Hola, ' + esc(me.name) + '</h1>' +
          '<p class="hr-hero-sub">Tu espacio de <strong>' + areaLabel + '</strong>.</p>' +
          '<button type="button" class="btn hr-hero-btn" data-action="new-task">' + icon('plus', 17) + ' Nueva tarea</button>' +
        '</div>' +
        '<div class="hr-hero-brand">' +
          productMark(20) +
          '<span class="hr-hero-tag">' + areaLabel + '</span>' +
        '</div>' +
      '</section>' +
      reflectionCard() +
      stats +
      '<div class="dashboard-charts">' +
        chartCardHTML(admin ? 'Tareas del área' : 'Mis tareas', 'Por estado', statusBarsHTML(mine)) +
        chartCardHTML(admin ? 'Prioridades del área' : 'Mis prioridades', 'Tareas abiertas por prioridad', priorityDonutHTML(openTasks)) +
      '</div>' +
      '<p class="hr-scope-note">' + icon('lock', 13) + (admin
        ? ' Ves las tareas y recursos de ' + areaLabel + '; no tienes acceso a otras áreas.'
        : ' Ves únicamente tus tareas y los recursos asignados a ' + areaLabel + '.') + '</p>' +
      '<div class="dash-grid">' +
        '<div class="stack">' +
          '<section class="card">' +
            '<div class="card-head"><h2>' + (admin ? 'Tareas del área' : 'Mis tareas') + '</h2><a class="link" href="#/tareas">Ver todas ' + icon('arrowRight', 14) + '</a></div>' +
            '<div class="card-body list-body">' + tasksHTML + '</div>' +
          '</section>' +
        '</div>' +
        '<div class="stack">' +
          '<section class="card">' +
            '<div class="card-head"><h2>Recursos de ' + areaShort + '</h2><a class="link" href="#/recursos">Ver todos ' + icon('arrowRight', 14) + '</a></div>' +
            '<div class="card-body hr-resources-body">' + resourcesHTML + '</div>' +
          '</section>' +
        '</div>' +
      '</div>';
  }

  function openStatTasksModal(kind, label) {
    const me = state.user;
    const all = DB.getTasks();
    const areaAdmin = isAreaAdmin(me);
    const scopeAll = isSuperAdmin(me) && state.dashboardScope === 'all';
    const base = scopeAll
      ? all
      : areaAdmin
        ? all.filter(function (t) { return t.department === me.department; })
        : all.filter(function (t) { return taskHasAssignee(t, me.id); });
    let tasks = [];

    if (kind === 'open') tasks = base.filter(function (t) { return t.status !== 'done'; });
    else if (kind === 'doing') tasks = base.filter(function (t) { return t.status === 'doing'; });
    else if (kind === 'review') tasks = base.filter(function (t) { return t.status === 'review'; });
    else if (kind === 'doneWeek') {
      tasks = base.filter(function (t) {
        return t.status === 'done' && t.completedAt && isThisWeek(t.completedAt);
      });
    }

    if (kind === 'doneWeek') {
      tasks.sort(function (a, b) { return String(b.completedAt).localeCompare(String(a.completedAt)); });
    } else {
      tasks = sortForView(tasks);
    }

    const rows = tasks.length
      ? tasks.map(function (task) {
          const status = STATUS_MAP[task.status] || STATUS_MAP.todo;
          const priority = PRIORITY_MAP[task.priority] || PRIORITY_MAP.medium;
          const assigneeLabel = taskAssigneeLabel(task);
          return '<a class="stat-task-row" href="#/tarea/' + task.id + '" data-action="close-modal">' +
            '<span class="stat-task-main">' +
              '<strong>' + esc(task.title) + '</strong>' +
              '<span class="stat-task-meta">' + status.name + ' · ' + priority.name + ' · ' + esc(assigneeLabel) + '</span>' +
            '</span>' +
            icon('arrowRight', 15) +
          '</a>';
        }).join('')
      : emptyState({
          compact: true,
          iconName: 'checkCircle',
          title: 'Sin tareas',
          text: 'No hay tareas en esta categoría.'
        });

    openModal(
      '<div class="modal-head">' +
        '<div><h2>' + esc(label) + '</h2><p class="modal-sub">' + tasks.length + ' ' + plural(tasks.length, 'tarea', 'tareas') + '</p></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
      '</div>' +
      '<div class="modal-body"><div class="stat-task-list">' + rows + '</div></div>' +
      '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-action="close-modal">Cerrar</button></div>'
    );
  }

  function miniTaskRow(task, resolveUser) {
    const assignees = taskAssigneeUsers(task, resolveUser);
    return '<div class="mini-task">' +
      '<button type="button" class="check-round" data-action="quick-done" data-id="' + task.id + '" title="Marcar como completada" aria-label="Completar ' + esc(task.title) + '">' + icon('check', 13) + '</button>' +
      '<div class="mini-task-main">' +
        '<a class="mini-task-title" href="#/tarea/' + task.id + '">' + esc(task.title) + '</a>' +
        '<div class="mini-task-meta">' + statusBadge(task.status) + priorityBadge(task.priority) + '</div>' +
      '</div>' +
      taskAssigneeAvatars(task, 'xs', false, assignees) +
    '</div>';
  }

  // Vista: Tablero

  function viewBoard() {
    return viewHead({
      title: 'Tablero',
      sub: 'Mueve las tareas entre columnas para actualizar su estado. En escritorio, cada columna tiene su propio desplazamiento.',
      actions: '<button type="button" class="btn btn-primary" data-action="new-task">' + icon('plus', 17) + ' Nueva tarea</button>'
    }) +
    boardToolbarHTML() +
    '<div id="board-results">' + boardResultsHTML() + '</div>';
  }

  function boardToolbarHTML() {
    return '<div class="toolbar card">' +
      '<div class="search-box">' + icon('search', 17) +
        '<input type="search" data-search="board" value="' + esc(state.board.q) + '" placeholder="Buscar tareas..." aria-label="Buscar en el tablero">' +
      '</div>' +
      '<div class="toolbar-filters">' +
        '<select data-filter="board-assignee" aria-label="Filtrar por responsable">' + assigneeOptions(state.board.assignee, (isSuperAdmin(state.user) || isAreaAdmin(state.user)) ? 'Todas las personas' : 'Todas') + '</select>' +
        '<select data-filter="board-priority" aria-label="Filtrar por prioridad">' + priorityOptions(state.board.priority) + '</select>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="clear-board-filters">Limpiar</button>' +
      '</div>' +
    '</div>';
  }

  function boardMoreHTML(status, remaining) {
    const next = Math.min(BOARD_BATCH_SIZE, remaining);
    const nextLabel = next === 1 ? '1 tarea más' : next + ' tareas más';
    const remainingLabel = remaining === 1 ? '1 restante' : remaining + ' restantes';
    const remainingText = remaining === 1 ? 'queda 1' : 'quedan ' + remaining;
    return '<div class="load-more-row"><button type="button" class="btn btn-ghost btn-sm" data-action="load-more-board" data-status="' + status.id + '" aria-label="Mostrar ' + nextLabel + ' en ' + esc(status.name) + '; ' + remainingText + '">Mostrar ' + next + ' más (' + remainingLabel + ')</button></div>';
  }

  function boardResultsHTML() {
    const all = DB.getTasks();
    if (!all.length) {
      return emptyState({
        iconName: 'board',
        title: 'Tu tablero está vacío',
        text: 'Crea la primera tarea y asígnala a alguien del equipo.',
        action: '<button type="button" class="btn btn-primary" data-action="new-task">' + icon('plus', 17) + ' Crear primera tarea</button>'
      });
    }
    const tasks = getBoardTasks();
    const resolveUser = taskUserLookup();
    const hasFilters = !!(state.board.q.trim() || state.board.assignee !== 'all' || state.board.priority !== 'all');
    return '<div class="nexus-board-summary"><span><strong>' + tasks.length + '</strong> de ' + all.length + ' tareas visibles</span><span>' + (hasFilters ? 'Filtros activos' : 'Todos los estados') + '</span></div>' + '<div class="board">' + STATUSES.map(function (status) {
      const column = sortForView(tasks.filter(function (t) { return t.status === status.id; }));
      const visible = column.slice(0, boardColumnRenderLimit(status.id));
      const remaining = column.length - visible.length;
      return '<section class="board-col" data-status="' + status.id + '">' +
        '<header class="board-col-head">' +
          '<span class="status-dot" style="background:' + status.color + '"></span>' +
          '<h2>' + status.name + '</h2>' +
          '<span class="count-pill">' + column.length + '</span>' +
          (status.id === 'done' ? '' : '<button type="button" class="icon-btn board-add" data-action="new-task" data-status="' + status.id + '" title="Nueva tarea en ' + status.name + '" aria-label="Nueva tarea en ' + status.name + '">' + icon('plus', 16) + '</button>') +
        '</header>' +
        '<div class="board-col-body" data-status="' + status.id + '" role="region" tabindex="0" aria-label="Tareas en ' + esc(status.name) + '">' +
          (visible.length ? visible.map(function (task) { return taskCardHTML(task, resolveUser); }).join('') : '<div class="column-empty">' + (hasFilters ? 'Sin tareas con estos filtros' : 'Suelta una tarea aquí') + '</div>') +
        '</div>' +
        (remaining ? boardMoreHTML(status, remaining) : '') +
      '</section>';
    }).join('') + '</div>';
  }

  function taskCardHTML(task, resolveUser) {
    const assignees = taskAssigneeUsers(task, resolveUser);
    return '<article class="task-card prio-' + task.priority + '" draggable="true" data-task-id="' + task.id + '" data-action="open-task" tabindex="0" aria-label="Abrir ' + esc(task.title) + '">' +
      '<div class="task-card-top">' + priorityBadge(task.priority) + '<span class="task-card-created">' + esc(formatCreatedAt(task.createdAt)) + '</span></div>' +
      '<h3 class="task-card-title">' + esc(task.title) + '</h3>' +
      (task.description ? '<p class="task-card-desc">' + esc(truncate(RichText.preview(task.description), 110)) + '</p>' : '') +
      '<div class="task-card-foot">' +
        '<span class="task-assignee">' + taskAssigneeAvatars(task, 'xs', true, assignees) + '<span>' + esc(taskAssigneeLabel(task, assignees)) + '</span></span>' +
        (task.comments.length ? '<span class="meta-count">' + icon('message', 14) + task.comments.length + '</span>' : '') +
      '</div>' +
    '</article>';
  }

  function getBoardTasks() {
    const q = normalizeSearch(state.board.q);
    return DB.getTasks().filter(function (t) {
      return matchesAssignee(t, state.board.assignee) &&
        (state.board.priority === 'all' || t.priority === state.board.priority) &&
        matchesQuery(t, q);
    });
  }

  function captureBoardScroll() {
    return Array.from(appEl.querySelectorAll('#board-results .board-col-body')).map(function (el) {
      return { status: el.dataset.status, top: el.scrollTop };
    });
  }

  function restoreBoardScroll(positions) {
    appEl.querySelectorAll('#board-results .board-col-body').forEach(function (el) {
      const saved = positions.find(function (entry) { return entry.status === el.dataset.status; });
      if (saved) el.scrollTop = saved.top;
    });
  }

  function refreshBoard(options) {
    const el = document.getElementById('board-results');
    if (!el) return;
    const preserveScroll = !!(options && options.preserveScroll);
    const positions = preserveScroll ? captureBoardScroll() : null;
    if (updateHTML(el, boardResultsHTML())) {
      if (positions) restoreBoardScroll(positions);
      return;
    }
    el.querySelectorAll('.board-col-body').forEach(function (column) {
      if (column.scrollTop !== 0) column.scrollTop = 0;
    });
  }

  function ensureBoardTaskVisible(taskId, status) {
    if (!taskId || !STATUS_MAP[status]) return;
    const column = sortForView(getBoardTasks().filter(function (task) { return task.status === status; }));
    const index = column.findIndex(function (task) { return task.id === taskId; });
    if (index === -1) return;
    const current = boardColumnRenderLimit(status);
    if (index < current) return;
    const limits = ensureBoardLimits();
    state.board.limits = Object.assign({}, limits, { [status]: Math.ceil((index + 1) / BOARD_BATCH_SIZE) * BOARD_BATCH_SIZE });
  }

  function loadMoreBoard(status) {
    const statusInfo = STATUS_MAP[status];
    if (!statusInfo) return;
    const columnCount = getBoardTasks().filter(function (task) { return task.status === status; }).length;
    const current = boardColumnRenderLimit(status);
    if (current >= columnCount) return;
    const limits = ensureBoardLimits();
    const nextLimit = current + BOARD_BATCH_SIZE;
    state.board.limits = Object.assign({}, limits, { [status]: nextLimit });
    refreshBoard({ preserveScroll: true });
    const nextButton = document.querySelector('[data-action="load-more-board"][data-status="' + status + '"]');
    if (nextButton) {
      focusElement(nextButton, true);
      return;
    }
    const cards = document.querySelectorAll('.board-col[data-status="' + status + '"] .task-card');
    if (cards.length) focusElement(cards[Math.min(current, cards.length - 1)], true);
  }

  // Vista: Lista de tareas

  function viewTasks() {
    const admin = isAreaAdmin(state.user);
    const areaWorkspace = isHrWorkspace(state.user) || isItWorkspace(state.user);
    return viewHead({
      title: 'Tareas',
      sub: admin ? 'Tareas de tu área, con su estado y responsable.' : areaWorkspace ? 'Tus tareas, con su estado y prioridad.' : 'Todas las tareas del equipo, con su estado y responsable.',
      actions: '<button type="button" class="btn btn-primary" data-action="new-task">' + icon('plus', 17) + ' Nueva tarea</button>'
    }) +
    listToolbarHTML() +
    '<div id="list-results">' + listResultsHTML() + '</div>';
  }

  function listToolbarHTML() {
    return '<div class="toolbar card toolbar-wrap">' +
      '<div class="search-box">' + icon('search', 17) +
        '<input type="search" data-search="list" value="' + esc(state.list.q) + '" placeholder="Buscar por título o descripción..." aria-label="Buscar tareas">' +
      '</div>' +
      '<div class="toolbar-filters">' +
        '<select data-filter="list-status" aria-label="Filtrar por estado"><option value="active"' + (state.list.status === 'active' ? ' selected' : '') + '>Tareas activas</option><option value="all"' + (state.list.status === 'all' ? ' selected' : '') + '>Todos los estados</option>' +
          STATUSES.map(function (s) { return '<option value="' + s.id + '"' + (state.list.status === s.id ? ' selected' : '') + '>' + s.name + '</option>'; }).join('') +
        '</select>' +
        '<select data-filter="list-assignee" aria-label="Filtrar por responsable">' + assigneeOptions(state.list.assignee, (isSuperAdmin(state.user) || isAreaAdmin(state.user)) ? 'Todas las personas' : 'Todas') + '</select>' +
        '<select data-filter="list-priority" aria-label="Filtrar por prioridad">' + priorityOptions(state.list.priority) + '</select>' +
        '<select data-filter="list-sort" aria-label="Ordenar tareas">' +
          '<option value="newest"' + (state.list.sort === 'newest' ? ' selected' : '') + '>Más recientes</option>' +
          '<option value="priority"' + (state.list.sort === 'priority' ? ' selected' : '') + '>Prioridad</option>' +
          '<option value="title"' + (state.list.sort === 'title' ? ' selected' : '') + '>Título A–Z</option>' +
        '</select>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="clear-list-filters">Limpiar</button>' +
      '</div>' +
    '</div>';
  }

  function listMoreHTML(remaining) {
    const next = Math.min(LIST_BATCH_SIZE, remaining);
    const nextLabel = next === 1 ? '1 tarea más' : next + ' tareas más';
    const remainingLabel = remaining === 1 ? '1 restante' : remaining + ' restantes';
    return '<div class="load-more-row"><button type="button" class="btn btn-ghost" data-action="load-more-list">Mostrar ' + nextLabel + ' (' + remainingLabel + ')</button></div>';
  }

  function listResultsHTML() {
    const all = DB.getTasks();
    const tasks = getListTasks();

    if (!all.length) {
      const areaWorkspace = isHrWorkspace(state.user) || isItWorkspace(state.user);
      return emptyState({
        iconName: 'inbox',
        title: areaWorkspace ? 'Aún no tienes tareas' : 'Aún no hay tareas',
        text: areaWorkspace ? 'Crea tu primera tarea para empezar.' : 'Crea la primera tarea del equipo y asigna un responsable.',
        action: '<button type="button" class="btn btn-primary" data-action="new-task">' + icon('plus', 17) + ' Crear tarea</button>'
      });
    }

    if (!tasks.length) {
      return '<div class="card">' + emptyState({
        compact: true,
        iconName: 'search',
        title: 'Sin resultados',
        text: 'No hay tareas que coincidan con los filtros actuales.',
        action: '<button type="button" class="btn btn-ghost btn-sm" data-action="clear-list-filters">Limpiar filtros</button>'
      }) + '</div>';
    }

    const resolveUser = taskUserLookup();
    const visible = tasks.slice(0, listRenderLimit());
    const remaining = tasks.length - visible.length;
    return '<p class="results-hint">' + tasks.length + ' de ' + all.length + ' ' + plural(all.length, 'tarea', 'tareas') + '</p>' +
      '<div class="card table-card">' +
        '<div class="task-row task-row-head">' +
          '<span>Tarea</span><span>Estado</span><span>Prioridad</span><span>Responsable</span><span class="head-comments" title="Comentarios">' + icon('message', 13) + '</span>' +
        '</div>' +
        visible.map(function (t) {
          const status = STATUS_MAP[t.status] || STATUS_MAP.todo;
          const canDelete = canDeleteTask(t, state.user);
          const assignees = taskAssigneeUsers(t, resolveUser);
          return '<div class="task-row-wrap">' +
            '<a class="task-row" href="#/tarea/' + t.id + '">' +
              '<span class="cell-title">' +
                '<span class="status-marker" style="background:' + status.color + '"></span>' +
                '<span class="cell-title-text"><span class="row-title">' + esc(t.title) + '</span>' +
                  (t.description ? '<span class="row-desc">' + esc(truncate(RichText.preview(t.description), 90)) + '</span>' : '') +
                  '<span class="row-created">Creada: ' + esc(formatCreatedAt(t.createdAt)) + '</span>' +
                '</span>' +
              '</span>' +
              '<span class="cell">' + statusBadge(t.status) + '</span>' +
              '<span class="cell">' + priorityBadge(t.priority) + '</span>' +
              '<span class="cell cell-assignee">' + taskAssigneeAvatars(t, 'xs', false, assignees) + '<span>' + esc(taskAssigneeLabel(t, assignees)) + '</span></span>' +
              '<span class="cell cell-comments">' + (t.comments.length ? icon('message', 14) + t.comments.length : '') + '</span>' +
            '</a>' +
            (canDelete ? '<button type="button" class="row-delete" data-action="delete-task" data-id="' + t.id + '" title="Eliminar tarea" aria-label="Eliminar tarea">' + icon('trash', 15) + '</button>' : '') +
          '</div>';
        }).join('') +
      '</div>' +
      (remaining ? listMoreHTML(remaining) : '');
  }

  function getListTasks() {
    const q = normalizeSearch(state.list.q);
    const tasks = DB.getTasks().filter(function (t) {
      return matchesQuery(t, q) &&
        (state.list.status === 'all' || (state.list.status === 'active' ? t.status !== 'done' : t.status === state.list.status)) &&
        matchesAssignee(t, state.list.assignee) &&
        (state.list.priority === 'all' || t.priority === state.list.priority);
    });

    const sorted = tasks.slice();
    if (state.list.sort === 'priority') {
      sorted.sort(function (a, b) {
        return (PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority]) ||
          String(b.createdAt).localeCompare(String(a.createdAt));
      });
    } else if (state.list.sort === 'title') {
      sorted.sort(function (a, b) { return a.title.localeCompare(b.title, 'es'); });
    } else {
      sorted.sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    }
    return sorted;
  }

  function refreshList() {
    const el = document.getElementById('list-results');
    if (el) updateHTML(el, listResultsHTML());
  }

  function loadMoreList() {
    const total = getListTasks().length;
    const current = listRenderLimit();
    if (current >= total) return;
    const nextLimit = current + LIST_BATCH_SIZE;
    state.list.limit = nextLimit;
    refreshList();
    const rows = document.querySelectorAll('#list-results .task-row-wrap .task-row');
    if (rows.length > current) {
      focusElement(rows[current], true);
      return;
    }
    const nextButton = document.querySelector('[data-action="load-more-list"]');
    if (nextButton) focusElement(nextButton, true);
  }

  function matchesAssignee(task, value) {
    if (value === 'all') return true;
    if (value === 'none') return taskAssigneeIds(task).length === 0;
    return taskHasAssignee(task, value);
  }

  function matchesQuery(task, query) {
    if (!query) return true;
    return (task.title + ' ' + task.description).toLowerCase().indexOf(query) !== -1;
  }

  // Utilidades de historial y adjuntos

  function historyValueLabel(action, value) {
    if (value === null || value === undefined || value === '') {
      return action === 'assignee' ? 'Sin responsable' : '—';
    }
    if (action === 'status') {
      const status = STATUS_MAP[value];
      return status ? status.name : String(value);
    }
    if (action === 'priority') {
      const priority = PRIORITY_MAP[value];
      return priority ? priority.name : String(value);
    }
    if (action === 'assignee') {
      const names = String(value).split(',').map(function (id) { return id.trim(); }).filter(Boolean).map(function (id) {
        const user = userById(id);
        return user ? user.name : 'Usuario eliminado';
      });
      return names.length ? names.join(', ') : 'Sin responsable';
    }
    return String(value);
  }

  function historyDescription(entry) {
    if (entry.action === 'created') return 'creó la tarea';
    if (entry.action === 'status') {
      return 'cambió el estado de ' + statusBadge(entry.oldValue || 'todo') + ' a ' + statusBadge(entry.newValue || 'todo');
    }
    if (entry.action === 'priority') {
      return 'cambió la prioridad de ' + priorityBadge(entry.oldValue || 'medium') + ' a ' + priorityBadge(entry.newValue || 'medium');
    }
    if (entry.action === 'assignee') {
      return 'cambió los responsables de <strong>' + esc(historyValueLabel('assignee', entry.oldValue)) + '</strong> a <strong>' + esc(historyValueLabel('assignee', entry.newValue)) + '</strong>';
    }
    if (entry.action === 'title') {
      return 'cambió el título de «' + esc(truncate(entry.oldValue, 42)) + '» a «' + esc(truncate(entry.newValue, 42)) + '»';
    }
    return 'actualizó la tarea';
  }

  function historyRowHTML(entry) {
    const actor = userById(entry.userId);
    return '<div class="history-row">' +
      profileTrigger(actor, 'sm') +
      '<div class="history-body">' +
        '<p><strong>' + profileTrigger(actor,null,actor ? actor.name : 'Alguien') + '</strong> ' + historyDescription(entry) + '</p>' +
        '<span class="history-time">' + timeAgo(entry.createdAt) + '</span>' +
      '</div>' +
    '</div>';
  }

  function attachmentCode(entry) {
    const clean = String(entry.id || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    return 'ADJ-' + (clean.slice(0, 6) || '000000');
  }

  function attachmentExtension(entry) {
    const parts = String(entry.fileName || '').split('.');
    return parts.length > 1 ? parts.pop().toUpperCase().slice(0, 5) : 'FILE';
  }

  function attachmentRowHTML(entry, me, taskId) {
    const uploader = userById(entry.uploadedBy);
    const canDelete = me.role === 'admin' || entry.uploadedBy === me.id;
    const isImage = entry.signedUrl && String(entry.mimeType || '').indexOf('image/') === 0;
    const thumb = isImage
      ? '<button type="button" class="attachment-thumb" data-action="preview-attachment" data-id="' + entry.id + '" data-task-id="' + esc(taskId) + '" title="Vista previa"><img src="' + esc(entry.signedUrl) + '" alt=""></button>'
      : '<span class="attachment-icon">' + icon('fileText', 17) + '</span>';

    return '<div class="attachment-row">' +
      thumb +
      '<div class="attachment-main">' +
        '<button type="button" class="attachment-name" data-action="preview-attachment" data-id="' + entry.id + '" data-task-id="' + esc(taskId) + '" title="Ver ' + esc(entry.fileName) + '">' + attachmentCode(entry) + '</button>' +
        '<span class="attachment-meta">' + attachmentExtension(entry) + ' · ' + formatBytes(entry.sizeBytes) + ' · ' + esc(uploader ? uploader.name : 'Alguien') + ' · ' + timeAgo(entry.createdAt) + '</span>' +
      '</div>' +
      '<div class="attachment-actions">' +
        '<button type="button" class="icon-btn" data-action="preview-attachment" data-id="' + entry.id + '" data-task-id="' + esc(taskId) + '" title="Vista previa" aria-label="Vista previa">' + icon('eye', 15) + '</button>' +
        '<button type="button" class="icon-btn" data-action="download-attachment" data-id="' + entry.id + '" title="Descargar" aria-label="Descargar adjunto">' + icon('download', 15) + '</button>' +
        (canDelete ? '<button type="button" class="icon-btn attachment-delete" data-action="delete-attachment" data-id="' + entry.id + '" data-name="' + esc(entry.fileName) + '" title="Eliminar adjunto" aria-label="Eliminar adjunto">' + icon('trash', 15) + '</button>' : '') +
      '</div>' +
    '</div>';
  }

  function attachmentUploadHTML(task) {
    return '<div class="attachment-upload-row">' +
      '<label class="btn btn-ghost btn-sm attachment-upload">' +
        icon('paperclip', 15) + ' Adjuntar archivo' +
        '<input type="file" class="attachment-input" data-attachment-input data-task-id="' + task.id + '" multiple accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv">' +
      '</label>' +
      '<span class="attachment-hint">Arrastra archivos aquí o usa el botón · máx. 10 MB</span>' +
    '</div>';
  }

  async function openAttachmentPreview(id, taskId) {
    const entry = DB.getAttachment(id);
    if (!entry) {
      toast('Adjunto no encontrado.', 'error');
      return;
    }

    const extension = attachmentExtension(entry);
    const mime = String(entry.mimeType || '');
    const isImage = mime.indexOf('image/') === 0;
    if (isImage && taskId) {
      await openImageGallery('task', taskId, id);
      return;
    }

    let signedUrl = entry.signedUrl;
    try {
      signedUrl = await DB.getAttachmentUrl(id);
    } catch (error) {
      if (!signedUrl) {
        toast(error.message || 'No se pudo generar la vista previa.', 'error');
        return;
      }
    }

    const isPdf = mime === 'application/pdf';
    const isText = mime.indexOf('text/') === 0;
    let preview;

    if (isImage) {
      preview = '<img class="attachment-preview-image" src="' + esc(signedUrl) + '" alt="' + esc(entry.fileName) + '">';
    } else if (isPdf || isText) {
      preview = '<iframe class="attachment-preview-frame" src="' + esc(signedUrl) + '" title="' + esc(entry.fileName) + '"></iframe>';
    } else {
      preview = '<div class="attachment-preview-empty">' + icon('fileText', 26) +
        '<p>No hay vista previa para este tipo de archivo.</p>' +
        '<p class="field-help">Descárgalo para abrirlo con la aplicación correspondiente.</p></div>';
    }

    openModal(
      '<div class="modal-head">' +
        '<div><h2>' + attachmentCode(entry) + ' · ' + esc(extension) + '</h2>' +
        '<p class="modal-sub">' + esc(entry.fileName) + ' · ' + formatBytes(entry.sizeBytes) + '</p></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
      '</div>' +
      '<div class="modal-body attachment-preview-body">' + preview + '</div>' +
      '<div class="modal-foot">' +
        '<a class="btn btn-primary" href="' + esc(signedUrl) + '" download="' + esc(entry.fileName) + '" target="_blank" rel="noopener">' + icon('download', 15) + ' Descargar</a>' +
        '<button type="button" class="btn btn-ghost" data-action="close-modal">Cerrar</button>' +
      '</div>',
      { wide: true }
    );
  }

  // Vista: Detalle de tarea

  function viewTaskDetail(id) {
    const task = DB.getTask(id);
    if (!task) {
      return '<div class="card">' + emptyState({
        iconName: 'search',
        title: 'No encontramos esa tarea',
        text: 'Puede que se haya eliminado o que el enlace no sea correcto.',
        action: '<a class="btn btn-primary" href="#/tareas">Volver a tareas</a>'
      }) + '</div>';
    }

    const me = state.user;
    const creator = userById(task.createdBy);
    const canDelete = canDeleteTask(task, me);
    const comments = task.comments.slice().sort(function (a, b) {
      return String(a.createdAt).localeCompare(String(b.createdAt));
    });

    const commentsHTML = comments.length
      ? comments.map(function (comment) {
          const author = taskUserById(comment.userId);
          return '<div class="comment">' +
            profileTrigger(author, 'sm') +
            '<div class="comment-body">' +
              '<div class="comment-head"><strong>' + profileTrigger(author,null,author ? author.name : 'Usuario eliminado') + '</strong><time datetime="' + esc(comment.createdAt || '') + '" title="Fecha y hora de creación">' + esc(formatCreatedAt(comment.createdAt)) + '</time>' +
                (me.id && comment.userId === me.id ? '<button type="button" class="icon-btn btn-danger-text" data-action="delete-comment" data-task-id="' + esc(task.id) + '" data-id="' + esc(comment.id) + '" aria-label="Eliminar mi comentario" title="Eliminar mi comentario">' + icon('trash', 14) + '</button>' : '') +
              '</div>' +
              '<div class="rich-content">' + RichText.render(comment.body) + '</div>' +
            '</div>' +
          '</div>';
        }).join('')
      : '<p class="comments-empty">Aún no hay comentarios. Sé el primero en escribir uno.</p>';

    const history = DB.getTaskHistory(task.id);
    const files = DB.getAttachments(task.id);
    const historyHTML = history.length
      ? history.slice().reverse().slice(0, 40).map(historyRowHTML).join('')
      : '<p class="comments-empty">Todavía no hay cambios registrados.</p>';
    const departmentChip = task.department === 'hr'
      ? '<span class="role-chip dept">RH</span>'
      : task.department === 'it'
        ? '<span class="role-chip">IT</span>'
        : '';
    const attachmentsHTML = files.length
      ? files.map(function (entry) { return attachmentRowHTML(entry, me, task.id); }).join('')
      : '<p class="comments-empty">Sin adjuntos.</p>';

    return '<a class="back-link" href="#/tareas">' + icon('arrowLeft', 16) + ' Volver a tareas</a>' +
      '<div class="detail-head">' +
        '<div class="detail-head-main">' +
          '<div class="detail-badges">' + statusBadge(task.status) + priorityBadge(task.priority) + departmentChip + '</div>' +
          '<h1 class="detail-title">' + esc(task.title) + '</h1>' +
          '<p class="detail-meta">Creada por ' + profileTrigger(creator,null,creator ? creator.name : 'alguien del equipo') + ' · ' + esc(formatCreatedAt(task.createdAt)) + ' · Actualizada ' + timeAgo(task.updatedAt) + '</p>' +
        '</div>' +
        '<div class="view-actions">' +
          (canEditTaskFields(task, me) ? '<button type="button" class="btn btn-ghost" data-action="edit-task" data-id="' + task.id + '">' + icon('edit', 16) + ' Editar</button>' : '') +
          (canDelete ? '<button type="button" class="btn btn-ghost btn-danger-text" data-action="delete-task" data-id="' + task.id + '">' + icon('trash', 16) + ' Eliminar</button>' : '') +
        '</div>' +
      '</div>' +
      '<div class="detail-grid">' +
        '<div class="stack">' +
          '<section class="card detail-card">' +
            '<div class="card-head"><h2>Descripción</h2></div>' +
            '<div class="detail-description rich-content">' + (task.description ? RichText.render(task.description) : '<span class="muted">Sin descripción.</span>') + '</div>' +
          '</section>' +
          (canShowTaskAssets(task, me) ? '<section class="card detail-card task-assets-card"><div class="card-head"><h2>Activos relacionados</h2></div><div id="task-asset-links-root" class="task-asset-links"></div></section>' : '') +
          '<section class="card detail-card attachment-card" data-attachment-drop="' + task.id + '">' +
            '<div class="card-head"><h2>Adjuntos</h2><span class="count-pill">' + files.length + '</span></div>' +
            '<div class="attachments">' + attachmentsHTML + '</div>' +
            attachmentUploadHTML(task) +
          '</section>' +
          '<section class="card detail-card">' +
            '<div class="card-head"><h2>Comentarios</h2><span class="count-pill">' + comments.length + '</span></div>' +
            '<div class="comments">' + commentsHTML + '</div>' +
            '<form class="comment-form" data-form="comment" data-id="' + task.id + '">' +
              avatar(me, 'sm') +
              '<div class="comment-entry">' +
                '<div class="rich-editor comment-rich-editor">' + RichText.toolbarHTML() + '<div class="input-wrap emoji-field"><textarea id="comment-body-' + task.id + '" name="body" data-comment-input rows="2" maxlength="3000" required>' + esc(state.commentDrafts[task.id] || '') + '</textarea>' + emojiButtonHTML('comment-body-' + task.id) + '</div></div>' +
                '<div class="comment-actions"><span class="hint">Enter para enviar · En listas, Enter continúa y doble Enter sale · Shift + Enter para nueva línea</span>' +
                '<button type="submit" class="btn btn-primary btn-sm">' + icon('send', 15) + ' Comentar</button></div>' +
              '</div>' +
            '</form>' +
          '</section>' +
          '<section class="card detail-card">' +
            '<div class="card-head"><h2>Historial de cambios</h2><span class="count-pill">' + history.length + '</span></div>' +
            '<div class="history-list">' + historyHTML + '</div>' +
          '</section>' +
        '</div>' +
        '<div class="stack">' +
          '<section class="card side-card">' +
            '<div class="card-head"><h2>Detalles</h2></div>' +
            '<div class="side-fields">' +
              '<div class="side-field"><label>Responsables</label><div class="assignee-readonly profile-preview-assignees">' + (taskAssigneeUsers(task).map(function(user){return '<span>'+profileTrigger(user,'xs')+profileTrigger(user,null,user.name)+'</span>';}).join('') || '<span>Sin responsable</span>') + '</div></div>' +
              '<div class="side-field"><label for="detail-status">Estado</label><div class="select-wrap"><select id="detail-status" data-task-field="status" data-task-id="' + task.id + '">' +
                STATUSES.map(function (s) { return '<option value="' + s.id + '"' + (task.status === s.id ? ' selected' : '') + '>' + s.name + '</option>'; }).join('') +
              '</select>' + icon('chevronDown', 16, 'select-chevron') + '</div></div>' +
              '<div class="side-field"><label for="detail-priority">Prioridad</label><div class="select-wrap"><select id="detail-priority" data-task-field="priority" data-task-id="' + task.id + '">' +
                PRIORITIES.map(function (p) { return '<option value="' + p.id + '"' + (task.priority === p.id ? ' selected' : '') + '>' + p.name + '</option>'; }).join('') +
              '</select>' + icon('chevronDown', 16, 'select-chevron') + '</div></div>' +
            '</div>' +
            '<p class="side-hint">' + icon('check', 13) + ' Los cambios se guardan al instante.</p>' +
          '</section>' +
          '<section class="card side-card">' +
            '<div class="card-head"><h2>Información</h2></div>' +
            '<dl class="meta-list">' +
              '<div><dt>Responsables</dt><dd>' + esc(taskAssigneeLabel(task)) + '</dd></div>' +
              '<div><dt>Creada por</dt><dd>' + esc(creator ? creator.name : '—') + '</dd></div>' +
              '<div><dt>Fecha de creación</dt><dd>' + esc(formatCreatedAt(task.createdAt)) + '</dd></div>' +
              '<div><dt>Última actualización</dt><dd>' + timeAgo(task.updatedAt) + '</dd></div>' +
              '<div><dt>Comentarios</dt><dd>' + comments.length + '</dd></div>' +
            '</dl>' +
          '</section>' +
        '</div>' +
      '</div>';
  }

  // Vista: Recursos / enlaces útiles

  const RESOURCE_CATEGORIES = ['Sistemas', 'Documentación', 'Proveedores', 'Herramientas', 'General'];

  function canManageResource(resource) {
    if (isSuperAdmin(state.user)) return true;
    if (isAreaAdmin(state.user)) {
      return isHrUser(state.user)
        ? (resource.audience === 'hr' || resource.audience === 'both')
        : (isItUser(state.user) && resource.audience === 'it');
    }
    if (resource.createdBy !== state.user.id) return false;
    if (isHrUser(state.user)) return resource.audience === 'hr';
    if (isItUser(state.user)) return resource.audience === 'it';
    return resource.audience === 'all';
  }

  function viewQr() {
    return viewHead({
      title: 'QR a PDF',
      sub: 'Une las invitaciones PNG en un solo PDF con nombre completo y número de página.'
    }) +
    '<div id="qr-tool-root"></div>';
  }

  function viewSplan() {
    return viewHead({
      title: 'Splan',
      sub: 'Lee los correos .eml de Splan, revisa los datos y genera un PDF con una página por visitante.'
    }) +
    '<div id="splan-root"></div>';
  }

  function visibleResources() {
    const me = state.user;
    if (isSuperAdmin(me)) return DB.getResources();
    if (isHrWorkspace(me)) {
      return DB.getResources().filter(function (resource) { return resource.audience === 'hr' || resource.audience === 'both' || resource.audience === 'everyone'; });
    }
    if (isItWorkspace(me)) {
      return DB.getResources().filter(function (resource) { return resource.audience === 'it' || resource.audience === 'everyone'; });
    }
    return DB.getResources().filter(function (resource) { return resource.audience === 'all' || resource.audience === 'both' || resource.audience === 'everyone'; });
  }

  function viewResources() {
    const all = visibleResources();
    const hr = isHrWorkspace(state.user);
    const it = isItWorkspace(state.user);
    const actions = '<button type="button" class="btn btn-primary" data-action="new-resource">' + icon('plus', 17) + ' Agregar enlace</button>';
    return viewHead({
      title: hr ? 'Recursos de RH' : it ? 'Recursos de Sistemas' : 'Recursos',
      sub: hr ? 'Enlaces y herramientas asignados a Recursos Humanos.' : it ? 'Enlaces y herramientas asignados a Sistemas.' : 'Enlaces útiles y páginas que usa el equipo.',
      actions: actions
    }) +
    resourceToolbarHTML(all) +
    '<div id="resources-results">' + resourceResultsHTML(all) + '</div>';
  }

  function resourceToolbarHTML(resources) {
    const categories = {};
    (resources || visibleResources()).forEach(function (r) {
      if (r.category) categories[r.category] = true;
    });
    const options = Object.keys(categories).sort(function (a, b) { return a.localeCompare(b, 'es'); });

    return '<div class="toolbar card">' +
      '<div class="search-box">' + icon('search', 17) +
        '<input type="search" data-search="resources" value="' + esc(state.resources.q) + '" placeholder="Buscar recursos..." aria-label="Buscar recursos">' +
      '</div>' +
      '<div class="toolbar-filters">' +
        '<select data-filter="resources-category" aria-label="Filtrar por categoría">' +
          '<option value="all">Todas las categorías</option>' +
          options.map(function (category) {
            return '<option value="' + esc(category) + '"' + (state.resources.category === category ? ' selected' : '') + '>' + esc(category) + '</option>';
          }).join('') +
        '</select>' +
        '<button type="button" class="btn btn-ghost btn-sm' + (state.resources.favoritesOnly ? ' is-active' : '') + '" data-action="toggle-resource-favorites" aria-pressed="' + (state.resources.favoritesOnly ? 'true' : 'false') + '">' + icon('star', 14) + ' Favoritos</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="clear-resource-filters">Limpiar</button>' +
      '</div>' +
    '</div>';
  }

  function resourceResultsHTML(resources) {
    const hr = isHrWorkspace(state.user);
    const it = isItWorkspace(state.user);
    const all = resources || visibleResources();
    if (!all.length) {
      return emptyState({
        iconName: 'link',
        title: hr ? 'Sin recursos de RH' : it ? 'Sin recursos de Sistemas' : 'Todavía no hay recursos',
        text: hr
          ? 'Tu administrador todavía no ha asignado recursos a Recursos Humanos.'
          : it
            ? 'Tu administrador todavía no ha asignado recursos a Sistemas.'
            : 'Agrega la primera página útil para el equipo: sistemas, manuales, proveedores...',
        action: '<button type="button" class="btn btn-primary" data-action="new-resource">' + icon('plus', 17) + ' Agregar enlace</button>'
      });
    }

    const query = normalizeSearch(state.resources.q);
    const category = state.resources.category;
    let list = all.filter(function (resource) {
      const matchesQuery = !query || (resource.title + ' ' + resource.description + ' ' + resource.url).toLowerCase().indexOf(query) !== -1;
      const matchesCategory = category === 'all' || resource.category === category;
      return matchesQuery && matchesCategory;
    });
    // Instantánea por render: el Set se crea y se descarta dentro de esta llamada.
    const favoriteIds = new Set(list.length ? DB.getResourceFavorites() : []);
    list = list.map(function (resource) {
      return { resource: resource, favorite: favoriteIds.has(resource.id) };
    });
    if (state.resources.favoritesOnly) {
      list = list.filter(function (entry) { return entry.favorite; });
    }
    list.sort(function (a, b) {
      return (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0);
    });

    if (!list.length) {
      return '<div class="card">' + emptyState({
        compact: true,
        iconName: 'search',
        title: 'Sin resultados',
        text: 'No hay recursos que coincidan con los filtros.',
        action: '<button type="button" class="btn btn-ghost btn-sm" data-action="clear-resource-filters">Limpiar filtros</button>'
      }) + '</div>';
    }

    const resolveCreator = userByIdLookup();
    return '<p class="results-hint">' + list.length + ' de ' + all.length + ' ' + plural(all.length, 'recurso', 'recursos') + '</p>' +
      '<div class="resources-grid">' + list.map(function (entry) {
        const resource = entry.resource;
        const creator = resolveCreator(resource.createdBy);
        const manage = canManageResource(resource);
        const favorite = entry.favorite;
        return '<article class="card resource-card">' +
          '<div class="resource-head">' +
            '<span class="resource-logo">' + esc(resourceInitial(resource)) + '</span>' +
            '<div class="resource-id"><h2>' + esc(resource.title) + '</h2>' +
              '<span class="resource-host">' + icon('link', 12) + ' ' + esc(resourceHost(resource.url)) + '</span></div>' +
            '<div class="resource-badges">' +
              '<span class="resource-category">' + esc(resource.category) + '</span>' +
              (resource.audience === 'everyone'
                ? '<span class="role-chip dept">Todos</span>'
                : resource.audience === 'both'
                  ? '<span class="role-chip dept">General y RH</span>'
                  : resource.audience === 'hr'
                    ? '<span class="role-chip dept">RH</span>'
                    : resource.audience === 'it'
                      ? '<span class="role-chip">IT</span>'
                      : '') +
            '</div>' +
          '</div>' +
          '<p class="resource-desc">' + (resource.description ? esc(resource.description) : '<span class="muted">Sin descripción.</span>') + '</p>' +
          '<div class="resource-foot">' +
            '<a class="btn btn-ghost btn-sm" href="' + esc(resource.url) + '" target="_blank" rel="noopener noreferrer">' + icon('arrowRight', 14) + ' Abrir enlace</a>' +
            '<span class="resource-meta">' + (creator ? esc(creator.name) : 'Alguien') + ' · ' + timeAgo(resource.createdAt) + '</span>' +
            '<span class="resource-actions">' +
              '<button type="button" class="icon-btn favorite-btn' + (favorite ? ' is-favorite' : '') + '" data-action="toggle-resource-favorite" data-id="' + resource.id + '" title="' + (favorite ? 'Quitar de favoritos' : 'Agregar a favoritos') + '" aria-label="' + (favorite ? 'Quitar de favoritos' : 'Agregar a favoritos') + '" aria-pressed="' + (favorite ? 'true' : 'false') + '">' + icon('star', 15) + '</button>' +
              (manage
                ? '<button type="button" class="icon-btn" data-action="edit-resource" data-id="' + resource.id + '" title="Editar enlace" aria-label="Editar enlace">' + icon('edit', 15) + '</button>' +
                  '<button type="button" class="icon-btn" data-action="delete-resource" data-id="' + resource.id + '" title="Eliminar enlace" aria-label="Eliminar enlace">' + icon('trash', 15) + '</button>'
                : '') +
            '</span>' +
          '</div>' +
        '</article>';
      }).join('') + '</div>';
  }

  function refreshResources() {
    const el = document.getElementById('resources-results');
    if (el) updateHTML(el, resourceResultsHTML());
  }

  function openResourceModal(resource) {
    const editing = !!resource;
    const me = state.user;
    const categories = RESOURCE_CATEGORIES.slice();
    if (resource && categories.indexOf(resource.category) === -1) categories.push(resource.category);
    const hr = isHrWorkspace(me);
    const it = isItWorkspace(me);
    const superAdmin = isSuperAdmin(me);
    const audienceValue = editing ? (resource.audience || 'all') : (hr ? 'hr' : it ? 'it' : 'all');
    let audienceField;
    if (superAdmin) {
      audienceField = selectFieldHTML({
        label: 'Visible para',
        name: 'audience',
        value: audienceValue,
        options: [
          { value: 'all', label: 'Solo equipo general' },
          { value: 'hr', label: 'Solo Recursos Humanos' },
          { value: 'both', label: 'General y RH' },
          { value: 'it', label: 'Solo Sistemas' },
          { value: 'everyone', label: 'Todo el equipo (General, RH e IT)' }
        ]
      });
    } else if (isAreaAdmin(me)) {
      audienceField = selectFieldHTML({
        label: 'Visible para',
        name: 'audience',
        value: audienceValue,
        options: hr
          ? [
              { value: 'hr', label: 'Solo Recursos Humanos' },
              { value: 'both', label: 'General y RH' }
            ]
          : [{ value: 'it', label: 'Solo Sistemas' }]
      });
    } else {
      audienceField = '<input type="hidden" name="audience" value="' + audienceValue + '">';
    }

    openModal(
      '<div class="modal-head">' +
        '<div><h2>' + (editing ? 'Editar recurso' : 'Agregar recurso') + '</h2><p class="modal-sub">' + (editing ? 'Actualiza el enlace o su descripción.' : (hr ? 'Guarda un enlace para Recursos Humanos.' : it ? 'Guarda un enlace para Sistemas.' : 'Guarda una página útil para todo el equipo.')) + '</p></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
      '</div>' +
      '<form data-form="resource" data-id="' + (editing ? resource.id : '') + '" novalidate>' +
        '<div class="modal-body">' +
          fieldHTML({ label: 'Título', name: 'title', value: editing ? resource.title : '', required: true, maxlength: 120, emoji: true }) +
          fieldHTML({ label: 'URL', name: 'url', value: editing ? resource.url : '', required: true, autocomplete: 'url' }) +
          textareaFieldHTML({ label: 'Descripción', name: 'description', value: editing ? resource.description : '', rows: 3, maxlength: 500, emoji: true }) +
          selectFieldHTML({ label: 'Categoría', name: 'category', value: editing ? resource.category : 'General', options: categories.map(function (category) { return { value: category, label: category }; }) }) +
          audienceField +
          formErrorHTML() +
        '</div>' +
        '<div class="modal-foot">' +
          '<button type="button" class="btn btn-ghost" data-action="close-modal">Cancelar</button>' +
          '<button type="submit" class="btn btn-primary">' + (editing ? 'Guardar cambios' : 'Agregar enlace') + '</button>' +
        '</div>' +
      '</form>'
    );
  }

  // Catalog entries are repository-owned images; no external URLs or user paths.
  const AVATAR_PRESET_CATALOG = './assets/avatar-presets.json';
  async function openAvatarPresets() {
    const actor=DB.getSessionUser();
    if(!actor||!actor.active)return;
    const head='<div class="modal-head"><div><h2>Fotos de perfil predeterminadas</h2><p class="modal-sub">Elige una imagen para personalizar tu perfil.</p></div><button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">'+icon('x',18)+'</button></div>';
    const foot='<div class="modal-foot"><button type="button" class="btn btn-ghost" data-action="close-modal">Cerrar</button></div>';
    openModal(head+'<div class="modal-body"><p class="muted" role="status">Cargando galería…</p></div>'+foot);
    const generation=modalGeneration;
    const current=function(){const me=DB.getSessionUser();return me&&me.active&&me.id===actor.id&&generation===modalGeneration;};
    try {
      const response=await fetch(AVATAR_PRESET_CATALOG,{cache:'no-cache'});
      if(!response.ok)throw new Error('Galería no disponible.');
      const data=await response.json();
      if(!Array.isArray(data))throw new Error('Galería inválida.');
      const entries=data.filter(function(entry){return entry&&typeof entry.label==='string'&&typeof entry.file==='string'&&/^[a-zA-Z0-9_-]+\.(webp|png|jpe?g)$/i.test(entry.file);}).slice(0,200);
      if(!current())return;
      const cards=entries.map(function(entry){
        return '<button type="button" class="avatar-preset-card" data-action="avatar-preset-select" data-file="'+esc(entry.file)+'" aria-label="Elegir '+esc(entry.label)+'"><img loading="lazy" decoding="async" src="./assets/avatars/'+esc(entry.file)+'" alt=""><span>'+esc(entry.label)+'</span></button>';
      }).join('');
      openModal(head+'<div class="modal-body">'+(cards?'<div class="avatar-preset-grid">'+cards+'</div>':'<div class="avatar-preset-empty">'+icon('image',32)+'<strong>Próximamente</strong><p class="muted">Todavía no hay fotos predeterminadas. Puedes seguir subiendo tu propia imagen.</p></div>')+formErrorHTML()+'</div>'+foot,{wide:true});
    }catch(error){if(current())openModal(head+'<div class="modal-body"><p class="form-error">No se pudo cargar la galería.</p><button type="button" class="btn btn-ghost" data-action="avatar-presets">Reintentar</button></div>'+foot);}
  }
  async function selectAvatarPreset(button) {
    const actor=DB.getSessionUser(),generation=modalGeneration;
    const file=String(button.dataset.file||'');
    if(!actor||!actor.active||!button.closest('.avatar-preset-grid')||!/^[a-zA-Z0-9_-]+\.(webp|png|jpe?g)$/i.test(file)||button.disabled)return;
    button.disabled=true;
    try{
      const response=await fetch('./assets/avatars/'+file);
      if(!response.ok)throw new Error('No se pudo cargar la imagen.');
      const blob=await response.blob();
      if(!/^image\/(png|jpeg|webp)$/i.test(blob.type)||!blob.size||blob.size>8*1024*1024)throw new Error('Imagen no válida.');
      const me=DB.getSessionUser();
      if(!me||!me.active||me.id!==actor.id||generation!==modalGeneration)return;
      openAvatarPreview(new File([blob],file,{type:blob.type}),true);
    }catch(error){
      if(generation===modalGeneration&&button.isConnected)showFormError(modalRoot,error.message||'No se pudo cargar la imagen.');
    }finally{if(button.isConnected)button.disabled=false;}
  }

  function handleAvatarUpload(input) {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;

    if (!/^image\/(png|jpeg|webp)$/i.test(file.type || '')) {
      toast('Usa una imagen PNG, JPG o WebP.', 'error');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast('La imagen no puede superar 8 MB.', 'error');
      return;
    }

    openAvatarPreview(file);
  }

  function openAvatarPreview(file, fromPreset) {
    if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl);
    avatarPreviewUrl = URL.createObjectURL(file);
    pendingAvatarFile = file;

    openModal(
      '<div class="modal-head">' +
        '<div><h2>Vista previa de la foto</h2><p class="modal-sub">Así se verá tu foto de perfil.</p></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
      '</div>' +
      '<div class="modal-body avatar-preview-body">' +
        '<div class="avatar-preview"><img src="' + avatarPreviewUrl + '" alt="Vista previa de la foto de perfil"></div>' +
        '<p class="field-help">Se recorta al centro y se optimiza al guardar. Puedes elegir otra imagen antes de confirmar.</p>' +
        formErrorHTML() +
      '</div>' +
      '<div class="modal-foot">' +
        '<button type="button" class="btn btn-ghost" data-action="close-modal">Cancelar</button>' +
        '<button type="button" class="btn btn-ghost" data-action="' + (fromPreset?'avatar-presets':'choose-avatar') + '">Elegir otra</button>' +
        '<button type="button" class="btn btn-primary" data-action="save-avatar">Guardar foto</button>' +
      '</div>'
    );
  }

  async function handleAttachmentUpload(input) {
    const files = Array.from(input.files || []);
    const taskId = input.dataset.taskId;
    input.value = '';
    await handleAttachmentFiles(taskId, files);
  }

  async function handleAttachmentFiles(taskId, files) {
    const list = Array.from(files || []);
    if (!taskId || !list.length) return;

    toast('Subiendo ' + (list.length === 1 ? 'archivo' : 'archivos') + '...', 'info');
    let uploaded = 0;
    const errors = [];

    for (const file of list) {
      try {
        await DB.uploadAttachment(taskId, file);
        uploaded++;
      } catch (err) {
        errors.push(file.name + ': ' + (err.message || 'No se pudo subir'));
      }
    }

    if (uploaded) toast(uploaded === 1 ? 'Archivo adjuntado' : uploaded + ' archivos adjuntados');
    if (errors.length) toast(errors.join(' · '), 'error');
    if (uploaded) render();
  }

  function askDeleteAttachment(id, fileName) {
    confirmDialog({
      title: 'Eliminar adjunto',
      message: 'Se eliminará <strong>«' + esc(fileName) + '»</strong> de esta tarea.',
      confirmLabel: 'Eliminar adjunto',
      busyLabel: 'Eliminando adjunto…',
      onConfirm: async function () {
        try {
          await DB.deleteAttachment(id);
          closeModal();
          toast('Adjunto eliminado', 'info');
          render();
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    });
  }

  async function handleResourceForm(form) {
    const id = form.dataset.id;
    const data = new FormData(form);
    const title = String(data.get('title') || '').trim();
    const url = String(data.get('url') || '').trim();
    const me = state.user;
    const hr = isHrWorkspace(me);
    const it = isItWorkspace(me);
    const superAdmin = isSuperAdmin(me);

    if (!title || !url) {
      showFormError(form, 'Completa el título y la URL.');
      return;
    }

    const existing = id ? DB.getResource(id) : null;
    const requestedAudience = String(data.get('audience') || '');
    let audience;
    if (superAdmin) {
      audience = requestedAudience === 'both' ? 'both' : requestedAudience === 'hr' ? 'hr' : requestedAudience === 'it' ? 'it' : requestedAudience === 'everyone' ? 'everyone' : 'all';
    } else if (isAreaAdmin(me)) {
      audience = hr ? (requestedAudience === 'both' ? 'both' : 'hr') : 'it';
    } else {
      audience = existing ? existing.audience : (hr ? 'hr' : it ? 'it' : 'all');
    }

    const payload = {
      title: title,
      url: url,
      description: String(data.get('description') || ''),
      category: String(data.get('category') || 'General'),
      audience: audience
    };

    try {
      if (id) {
        await DB.updateResource(id, payload);
        closeModal();
        toast('Recurso actualizado');
      } else {
        await DB.createResource(payload);
        closeModal();
        toast('Recurso agregado');
      }
      render();
    } catch (err) {
      showFormError(form, err.message || 'No se pudo guardar el recurso.');
    }
  }

  async function handlePrivateSpaceForm(form) {
    if (!isPrivateSpaceUser(state.user)) return;
    const wasEditing = !!form.dataset.id;
    let entryId = form.dataset.id;
    if (entryId && DB.getPrivateSpaceEntry(entryId)?.authorId !== state.user.id) return;
    const data = new FormData(form);
    const title = String(data.get('title') || '').trim();
    const body = String(data.get('body') || '').trim();
    const entryType = String(data.get('entryType') || '') === 'mensaje' ? 'mensaje' : 'nota';

    if (!title) {
      showFormError(form, 'El título de la entrada es obligatorio.');
      return;
    }

    const button = form.querySelector('button[type="submit"]');
    setBusy(button, true, 'Guardando...');
    try {
      if (entryId) {
        await DB.updatePrivateSpaceEntry(entryId, { entryType: entryType, title: title, body: body });
      } else {
        const entry = await DB.createPrivateSpaceEntry({ entryType: entryType, title: title, body: body });
        entryId = entry.id;
        form.dataset.id = entryId;
      }

      for (const imageId of privateSpacePhotosToRemove.slice()) {
        await DB.deletePrivateSpaceImage(imageId);
        privateSpacePhotosToRemove = privateSpacePhotosToRemove.filter(function (id) { return id !== imageId; });
      }

      if (pendingPrivateSpacePhotos.length) setBusy(button, true, 'Subiendo fotos...');
      while (pendingPrivateSpacePhotos.length) {
        const photo = pendingPrivateSpacePhotos[0];
        await DB.uploadPrivateSpaceImage(entryId, photo.file);
        URL.revokeObjectURL(photo.previewUrl);
        pendingPrivateSpacePhotos.shift();
        renderPrivateSpacePhotoGrid();
      }

      closeModal();
      toast(wasEditing ? 'Entrada actualizada' : 'Entrada creada');
      render();
    } catch (err) {
      setBusy(button, false);
      showFormError(form, err.message || 'No se pudo guardar la entrada. Si ya se creó, vuelve a intentar las fotos.');
      renderPrivateSpacePhotoGrid();
    }
  }

  async function handlePrivateQuickNote(form) {
    if (!isPrivateSpaceUser(state.user)) return;
    const textarea = form.querySelector('textarea[name="body"]');
    const text = String(textarea && textarea.value || '').trim();
    if (!text) {
      if (textarea) RichText.focusField(textarea);
      return;
    }

    const lines = text.split(/\r?\n/);
    let title = RichText.preview(lines.shift().trim());
    let body = lines.join('\n').trim();
    if (title.length > 160) {
      body = [title.slice(160).trim(), body].filter(Boolean).join('\n');
      title = title.slice(0, 160).trim();
    }
    if (!title) title = 'Nota rápida';

    const button = form.querySelector('button[type="submit"]');
    setBusy(button, true, 'Guardando...');
    try {
      await DB.createPrivateSpaceEntry({ entryType: 'nota', title: title, body: body });
      toast('Notita guardada');
      render();
    } catch (err) {
      setBusy(button, false);
      toast(err.message || 'No se pudo guardar la notita.', 'error');
    }
  }

  async function handlePrivateSpaceReply(form) {
    if (!isPrivateSpaceUser(state.user)) return;
    const entryId = form.dataset.id;
    const textarea = form.querySelector('textarea[name="body"]');
    const body = String(textarea && textarea.value || '').trim();
    if (!body) {
      showFormError(form, 'Escribe una respuesta antes de enviarla.');
      if (textarea) RichText.focusField(textarea);
      return;
    }

    const button = form.querySelector('button[type="submit"]');
    setBusy(button, true, 'Enviando...');
    try {
      await DB.createPrivateSpaceReply(entryId, body);
      delete state.privateReplyDrafts[entryId];
      state.privateRepliesOpen[entryId] = true;
      toast('Respuesta enviada');
      render();
    } catch (err) {
      setBusy(button, false);
      showFormError(form, err.message || 'No se pudo enviar la respuesta.');
    }
  }

  function openPrivateSpaceReplyModal(reply) {
    if (!isPrivateSpaceUser(state.user) || (!reply || reply.authorId !== state.user.id)) return;
    openModal(
      '<div class="modal-head">' +
        '<div><h2>Editar respuesta</h2><p class="modal-sub">El autor original y la fecha de creación se conservan.</p></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
      '</div>' +
      '<form data-form="private-space-reply-edit" data-id="' + esc(reply.id) + '" data-entry-id="' + esc(reply.entryId) + '" novalidate>' +
        '<div class="modal-body">' +
          textareaFieldHTML({ label: 'Respuesta', name: 'body', value: reply.body, rows: 5, maxlength: 4000, emoji: true, rich: true }) +
          formErrorHTML() +
        '</div>' +
        '<div class="modal-foot">' +
          '<button type="button" class="btn btn-ghost" data-action="close-modal">Cancelar</button>' +
          '<button type="submit" class="btn btn-primary">Guardar respuesta</button>' +
        '</div>' +
      '</form>',
      { wide: true }
    );
  }

  async function handlePrivateSpaceReplyEdit(form) {
    if (!isPrivateSpaceUser(state.user)) return;
    const id = form.dataset.id;
    if (DB.getPrivateSpaceReply(id)?.authorId !== state.user.id) return;
    const entryId = form.dataset.entryId;
    const data = new FormData(form);
    const body = String(data.get('body') || '').trim();
    if (!body) {
      showFormError(form, 'Escribe una respuesta antes de guardarla.');
      return;
    }

    const button = form.querySelector('button[type="submit"]');
    setBusy(button, true, 'Guardando...');
    try {
      await DB.updatePrivateSpaceReply(id, body);
      if (entryId) state.privateRepliesOpen[entryId] = true;
      closeModal();
      toast('Respuesta actualizada');
      render();
    } catch (err) {
      setBusy(button, false);
      showFormError(form, err.message || 'No se pudo actualizar la respuesta.');
    }
  }

  function askDeletePrivateSpaceReply(reply) {
    if (!isPrivateSpaceUser(state.user) || reply.authorId !== state.user.id) return;
    const author = reply.authorId ? userById(reply.authorId) : null;
    confirmDialog({
      title: 'Eliminar respuesta',
      message: 'Se eliminará la respuesta de <strong>' + esc(author ? author.name : 'una persona autorizada') + '</strong>: «' + esc(truncate(reply.body, 120)) + '».',
      confirmLabel: 'Eliminar respuesta',
      busyLabel: 'Eliminando respuesta…',
      onConfirm: async function () {
        try {
          await DB.deletePrivateSpaceReply(reply.id);
          state.privateRepliesOpen[reply.entryId] = true;
          closeModal();
          toast('Respuesta eliminada', 'info');
          render();
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    });
  }

  function privateSpacePhotoTileHTML(image, entryId) {
    return '<button type="button" class="private-photo" data-action="preview-space-photo" data-id="' + esc(image.id) + '" data-entry-id="' + esc(entryId || '') + '" aria-label="Ver foto">' +
      (image.signedUrl
        ? '<img src="' + esc(image.signedUrl) + '" alt="" loading="lazy">'
        : '<span class="private-photo-placeholder">' + icon('image', 20) + '</span>') +
    '</button>';
  }

  function privateSpacePhotoEditTileHTML(opts) {
    return '<div class="private-photo-edit">' +
      (opts.url
        ? '<img src="' + esc(opts.url) + '" alt="' + esc(opts.alt || 'Foto') + '">'
        : '<span class="private-photo-placeholder">' + icon('image', 20) + '</span>') +
      (opts.kind === 'pending' || opts.uploadedBy === state.user.id ? '<button type="button" class="private-photo-remove" data-action="remove-space-photo" data-photo-kind="' + opts.kind + '"' +
        (opts.kind === 'pending'
          ? ' data-photo-index="' + opts.index + '"'
          : ' data-photo-id="' + esc(opts.id) + '"') +
        ' title="Quitar foto" aria-label="Quitar foto">' + icon('x', 13) + '</button>' : '') +
    '</div>';
  }

  function privateSpacePhotoGridHTML(entryId) {
    const existing = entryId
      ? DB.getPrivateSpaceImages(entryId).filter(function (image) {
          return privateSpacePhotosToRemove.indexOf(image.id) === -1;
        })
      : [];
    const total = existing.length + pendingPrivateSpacePhotos.length;
    const items = existing.map(function (image) {
      return privateSpacePhotoEditTileHTML({
        kind: 'existing',
        uploadedBy: image.uploadedBy,
        id: image.id,
        url: image.signedUrl,
        alt: 'Foto guardada'
      });
    }).join('') + pendingPrivateSpacePhotos.map(function (photo, index) {
      return privateSpacePhotoEditTileHTML({
        kind: 'pending',
        index: index,
        url: photo.previewUrl,
        alt: photo.file.name
      });
    }).join('');

    const add = total < PRIVATE_SPACE_MAX_PHOTOS
      ? '<label class="private-photo-add" title="Agregar fotos">' +
          icon('image', 20) +
          '<span>Agregar fotos</span>' +
          '<input type="file" data-space-photo-input accept="image/png,image/jpeg,image/webp" multiple hidden>' +
        '</label>'
      : '<p class="private-photo-limit">Máximo ' + PRIVATE_SPACE_MAX_PHOTOS + ' fotos.</p>';

    return (items || '<p class="private-photo-empty">Aún no hay fotos.</p>') + add;
  }

  function renderPrivateSpacePhotoGrid() {
    const grid = document.getElementById('private-space-photo-grid');
    if (!grid) return;
    const form = grid.closest('form[data-form="private-space"]');
    const entryId = form ? form.dataset.id : '';
    grid.innerHTML = privateSpacePhotoGridHTML(entryId);
    const count = document.getElementById('private-space-photo-count');
    if (count) {
      const existing = entryId
        ? DB.getPrivateSpaceImages(entryId).filter(function (image) {
            return privateSpacePhotosToRemove.indexOf(image.id) === -1;
          }).length
        : 0;
      count.textContent = ' (' + (existing + pendingPrivateSpacePhotos.length) + '/' + PRIVATE_SPACE_MAX_PHOTOS + ')';
    }
  }

  function handlePrivateSpacePhotoInput(input) {
    const form = input.closest('form[data-form="private-space"]');
    const files = Array.from(input.files || []);
    input.value = '';
    if (!form || !files.length) return;

    const entryId = form.dataset.id || '';
    const existing = entryId
      ? DB.getPrivateSpaceImages(entryId).filter(function (image) {
          return privateSpacePhotosToRemove.indexOf(image.id) === -1;
        }).length
      : 0;
    const available = PRIVATE_SPACE_MAX_PHOTOS - existing - pendingPrivateSpacePhotos.length;
    if (available <= 0) {
      toast('Ya tienes el máximo de ' + PRIVATE_SPACE_MAX_PHOTOS + ' fotos.', 'info');
      return;
    }

    let added = 0;
    for (const file of files) {
      if (added >= available) {
        toast('Solo puedes guardar hasta ' + PRIVATE_SPACE_MAX_PHOTOS + ' fotos por entrada.', 'info');
        break;
      }
      if (!/^image\/(png|jpeg|webp)$/i.test(file.type || '')) {
        toast('Usa fotos PNG, JPG o WebP.', 'error');
        continue;
      }
      if (file.size > PRIVATE_SPACE_PHOTO_MAX_SIZE) {
        toast('Cada foto puede pesar hasta ' + Math.round(PRIVATE_SPACE_PHOTO_MAX_SIZE / (1024 * 1024)) + ' MB.', 'error');
        continue;
      }
      pendingPrivateSpacePhotos.push({ file: file, previewUrl: URL.createObjectURL(file) });
      added++;
    }

    renderPrivateSpacePhotoGrid();
  }

  function removePrivateSpacePendingPhoto(index) {
    const photo = pendingPrivateSpacePhotos[index];
    if (!photo) return;
    if (photo.previewUrl) URL.revokeObjectURL(photo.previewUrl);
    pendingPrivateSpacePhotos.splice(index, 1);
    renderPrivateSpacePhotoGrid();
  }

  function markPrivateSpacePhotoForRemoval(id) {
    const photo = DB.getPrivateSpaceImage(id);
    if (!photo || !state.user || photo.uploadedBy !== state.user.id) return;
    if (privateSpacePhotosToRemove.indexOf(id) === -1) privateSpacePhotosToRemove.push(id);
    renderPrivateSpacePhotoGrid();
  }

  async function openImageGallery(kind, ownerId, selectedId) {
    const images = kind === 'task'
      ? DB.getAttachments(ownerId).filter(function (item) { return String(item.mimeType || '').indexOf('image/') === 0; })
      : DB.getPrivateSpaceImages(ownerId);
    if (!images.length) { toast('No hay imágenes disponibles para mostrar.', 'info'); return; }
    const index = Math.max(0, images.findIndex(function (item) { return item.id === selectedId; }));
    imageGallery = { kind: kind, ownerId: ownerId, images: images, index: index };
    await renderImageGalleryItem();
  }

  async function renderImageGalleryItem() {
    if (!imageGallery) return;
    const gallery = imageGallery, request = ++imageGalleryRequest, item = gallery.images[gallery.index];
    if (!item) return;
    let url = item.signedUrl || '';
    try {
      if (gallery.kind === 'task') url = await DB.getAttachmentUrl(item.id);
      else if (!url || !item.signedUrlExpiresAt || item.signedUrlExpiresAt < Date.now() + 60000) url = await DB.getPrivateSpaceImageUrl(item.id);
    } catch (err) { toast(err.message || 'No se pudo cargar la imagen.', 'error'); return; }
    if (request !== imageGalleryRequest || imageGallery !== gallery) return;
    const title = gallery.kind === 'task' ? (item.fileName || 'Imagen adjunta') : 'Foto de Mi espacio';
    const counter = (gallery.index + 1) + ' de ' + gallery.images.length;
    const previous = gallery.images.length > 1 ? '<button type="button" class="gallery-nav gallery-nav-prev" data-action="gallery-prev" aria-label="Imagen anterior">' + icon('arrowLeft', 24) + '</button>' : '';
    const next = gallery.images.length > 1 ? '<button type="button" class="gallery-nav gallery-nav-next" data-action="gallery-next" aria-label="Imagen siguiente">' + icon('arrowRight', 24) + '</button>' : '';
    const download = gallery.kind === 'task' ? '<a class="btn btn-primary" href="' + esc(url) + '" download="' + esc(item.fileName || 'imagen') + '" target="_blank" rel="noopener">' + icon('download', 15) + ' Descargar</a>' : '';
    openModal(
      '<div class="modal-head"><div><h2>' + esc(title) + '</h2><p class="modal-sub">' + esc(counter) + '</p></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button></div>' +
      '<div class="modal-body image-gallery-body">' + previous + '<img class="image-gallery-image" src="' + esc(url) + '" alt="' + esc(title) + '">' + next + '</div>' +
      '<div class="modal-foot">' + download + '<button type="button" class="btn btn-ghost" data-action="close-modal">Cerrar</button></div>',
      { wide: true, className: 'modal-image-gallery' }
    );
  }

  async function moveImageGallery(direction) {
    if (!imageGallery || imageGallery.images.length < 2) return;
    imageGallery.index = (imageGallery.index + direction + imageGallery.images.length) % imageGallery.images.length;
    await renderImageGalleryItem();
  }

  async function openPrivateSpacePhoto(id, entryId) {
    if (entryId) {
      await openImageGallery('private-space', entryId, id);
      return;
    }
    const image = DB.getPrivateSpaceImage(id);
    if (!image) {
      toast('Foto no encontrada.', 'error');
      return;
    }

    let url = image.signedUrl;
    if (!url || !image.signedUrlExpiresAt || image.signedUrlExpiresAt < Date.now() + 60000) {
      try {
        url = await DB.getPrivateSpaceImageUrl(id);
      } catch (err) {
        toast(err.message || 'No se pudo abrir la foto.', 'error');
        return;
      }
    }

    openModal(
      '<div class="modal-head">' +
        '<div><h2>Foto de Mi espacio</h2></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
      '</div>' +
      '<div class="modal-body private-photo-viewer">' +
        '<img src="' + esc(url) + '" alt="Foto de Mi espacio">' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button type="button" class="btn btn-ghost" data-action="close-modal">Cerrar</button>' +
      '</div>',
      { wide: true }
    );
  }

  function askDeleteResource(resource) {
    confirmDialog({
      title: 'Eliminar recurso',
      message: 'Se eliminará <strong>«' + esc(resource.title) + '»</strong> de los recursos del equipo.',
      confirmLabel: 'Eliminar recurso',
      busyLabel: 'Eliminando recurso…',
      onConfirm: async function () {
        try {
          await DB.deleteResource(resource.id);
          closeModal();
          toast('Recurso eliminado', 'info');
          render();
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    });
  }

  // Vista: Biblioteca documental

  function libraryDepartment() {
    const me = state.user;
    const allowed = libraryAllowedDepartments(me);
    const selected = state.library.department;
    if (selected === 'all' && allowed.length > 1) return 'all';
    if (allowed.indexOf(selected) !== -1) return selected;
    if (allowed.length > 1) return 'all';
    return allowed[0] || 'general';
  }

  function librarySelectFieldHTML(opts) {
    const id = 'lib-fld-' + (++fieldSeq);
    return '<div class="field">' +
      '<label for="' + id + '">' + opts.label + '</label>' +
      '<div class="select-wrap"><select id="' + id + '" name="' + opts.name + '"' + (opts.attrs ? ' ' + opts.attrs : '') + '>' + opts.options + '</select>' + icon('chevronDown', 16, 'select-chevron') + '</div>' +
      (opts.help ? '<p class="field-help">' + opts.help + '</p>' : '') +
    '</div>';
  }

  function refreshLibraryFolderSelect(form) {
    if (!form) return;
    const departmentSelect = form.querySelector('[data-library-department-select]');
    const department = departmentSelect ? departmentSelect.value : (form.dataset.department || libraryDepartment());
    const categorySelect = form.querySelector('[data-library-category-select]');
    const categoryId = categorySelect ? categorySelect.value : '';
    const folderSelect = form.querySelector('[data-library-folder-select]');
    if (!folderSelect) return;
    folderSelect.innerHTML = libraryFolderOptionsHTML(
      department,
      categoryId,
      folderSelect.value,
      folderSelect.dataset.rootLabel || 'Sin carpeta'
    );
  }

  function refreshLibrary() {
    const browser = document.getElementById('library-browser');
    if (browser) updateHTML(browser, libraryBrowserHTML());
  }

  function libraryCategoryChipsHTML() {
    let active = state.library.category;
    if (active !== 'all' && !DB.getLibraryCategory(active)) active = 'all';
    const chips = [{ id: 'all', name: 'Todas' }].concat(DB.getLibraryCategories());
    return '<div class="library-categories" role="group" aria-label="Categorías de la biblioteca">' +
      chips.map(function (category) {
        return '<button type="button" class="library-chip' + (active === category.id ? ' active' : '') + '" data-action="library-category" data-category="' + esc(category.id) + '" aria-pressed="' + (active === category.id) + '">' + esc(category.name) + '</button>';
      }).join('') +
    '</div>';
  }

  function libraryDocumentHTML(doc, lookup) {
    const me = state.user;
    const scope = libraryDepartment();
    const version = lookup ? lookup.version(doc.id) : DB.getCurrentLibraryVersion(doc.id);
    const category = lookup ? lookup.category(doc.categoryId) : DB.getLibraryCategory(doc.categoryId);
    const author = doc.createdBy ? (lookup && lookup.user ? lookup.user : userById)(doc.createdBy) : null;
    const manage = scope !== 'all' && doc.department === scope && canManageLibraryDepartment(me, doc.department);
    const folderPath = libraryFolderPath(doc.folderId, lookup ? lookup.folder : null).map(function (folder) { return folder.name; }).join(' / ');
    const extension = version ? String(version.fileName || '').split('.').pop().toUpperCase().slice(0, 5) : 'DOC';
    return '<article class="card library-doc">' +
      '<div class="library-doc-icon"><span>' + esc(extension || 'DOC') + '</span>' + icon('fileText', 20) + '</div>' +
      '<div class="library-doc-main">' +
        '<div class="library-doc-title"><h2>' + esc(doc.title) + '</h2>' +
          '<span class="library-doc-category">' + esc(category ? category.name : 'Sin categoría') + '</span>' +
          '<span class="role-chip dept">' + esc(libraryDepartmentLabel(doc.department)) + '</span>' +
        '</div>' +
        (doc.description ? '<p class="library-doc-desc">' + esc(doc.description) + '</p>' : '') +
        '<p class="library-doc-meta">' + icon('user', 13) + ' ' + esc(author ? author.name : 'Alguien') + ' · ' + formatDateShort(doc.createdAt) + (folderPath ? ' · ' + esc(folderPath) : '') + '</p>' +
        (version
          ? '<p class="library-doc-version">' + icon('fileText', 13) + ' v' + version.versionNumber + ' · ' + esc(version.fileName) + ' · ' + formatBytes(version.sizeBytes) + '</p>'
          : '<p class="library-doc-version is-empty">Sin versión publicada.</p>') +
      '</div>' +
      '<div class="library-doc-actions">' +
        (version && isLibraryPdfVersion(version) ? '<button type="button" class="icon-btn" data-action="preview-library-version" data-id="' + esc(version.id) + '" title="Ver PDF" aria-label="Ver PDF">' + icon('eye', 16) + '</button>' : '') +
        (version ? '<button type="button" class="icon-btn" data-action="download-library-version" data-id="' + esc(version.id) + '" title="Descargar versión vigente" aria-label="Descargar versión vigente">' + icon('download', 16) + '</button>' : '') +
        '<button type="button" class="icon-btn" data-action="library-versions" data-id="' + esc(doc.id) + '" title="Historial de versiones" aria-label="Historial de versiones">' + icon('clock', 16) + '</button>' +
        (manage
          ? '<button type="button" class="icon-btn" data-action="new-library-version" data-id="' + esc(doc.id) + '" title="Subir nueva versión" aria-label="Subir nueva versión">' + icon('upload', 16) + '</button>' +
            '<button type="button" class="icon-btn" data-action="edit-library-document" data-id="' + esc(doc.id) + '" title="Editar documento" aria-label="Editar documento">' + icon('edit', 16) + '</button>' +
            '<button type="button" class="icon-btn btn-danger-text" data-action="delete-library-document" data-id="' + esc(doc.id) + '" title="Eliminar documento" aria-label="Eliminar documento">' + icon('trash', 16) + '</button>'
          : '') +
      '</div>' +
    '</article>';
  }

  function libraryBrowserHTML() {
    const me = state.user;
    const scope = libraryDepartment();
    const allowed = libraryAllowedDepartments(me);
    const allScopes = scope === 'all';
    const departments = allScopes ? allowed : [scope];
    // Resoluciones de un solo render: se crean y se descartan en esta llamada.
    const folderCache = new Map();
    const categoryCache = new Map();
    const versionCache = new Map();
    const lookup = {
      user: userByIdLookup(),
      folder: function (id) {
        if (!folderCache.has(id)) folderCache.set(id, DB.getLibraryFolder(id));
        return folderCache.get(id);
      },
      category: function (id) {
        if (!categoryCache.has(id)) categoryCache.set(id, DB.getLibraryCategory(id));
        return categoryCache.get(id);
      },
      version: function (documentId) {
        if (!versionCache.has(documentId)) versionCache.set(documentId, DB.getCurrentLibraryVersion(documentId));
        return versionCache.get(documentId);
      }
    };
    let categoryId = state.library.category;
    if (categoryId !== 'all' && !lookup.category(categoryId)) categoryId = 'all';
    const q = normalizeSearch(state.library.q);
    let folderId = state.library.folderId;
    if (allScopes || categoryId === 'all' || q) folderId = null;
    if (folderId) {
      const folder = lookup.folder(folderId);
      if (!folder || folder.department !== scope || folder.categoryId !== categoryId) folderId = null;
    }
    const currentFolder = folderId ? lookup.folder(folderId) : null;
    const canManage = canManageLibraryDepartment(me, scope);
    const folders = !allScopes && categoryId !== 'all' && !q
      ? DB.getLibraryFolders(scope, categoryId).filter(function (folder) {
          return folder.parentId === (currentFolder ? currentFolder.id : null);
        })
      : [];

    const allDocuments = DB.getLibraryDocuments();
    let documents = allDocuments.filter(function (doc) {
      return departments.indexOf(doc.department) !== -1;
    });
    if (categoryId !== 'all') documents = documents.filter(function (doc) { return doc.categoryId === categoryId; });
    if (q) {
      documents = documents.filter(function (doc) {
        const version = lookup.version(doc.id);
        const haystack = doc.title + ' ' + doc.description + ' ' + (version ? version.fileName : '');
        return haystack.toLowerCase().indexOf(q) !== -1;
      });
    } else if (categoryId !== 'all' && !allScopes) {
      documents = documents.filter(function (doc) {
        return currentFolder ? doc.folderId === currentFolder.id : !doc.folderId;
      });
    }
    documents.sort(function (a, b) {
      return String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt));
    });

    const crumbs = !allScopes && categoryId !== 'all' && !q ? libraryBreadcrumbHTML(folderId, lookup.folder) : '';
    let folderCards = '';
    if (folders.length) {
      const folderCounts = new Map();
      allDocuments.forEach(function (document) {
        if (document.folderId) folderCounts.set(document.folderId, (folderCounts.get(document.folderId) || 0) + 1);
      });
      folderCards = libraryFolderCardsHTML(folders, folderCounts);
    }
    const docsHTML = documents.length ? '<div class="library-docs">' + documents.map(function (document) { return libraryDocumentHTML(document, lookup); }).join('') + '</div>' : '';
    let empty = '';

    if (!folders.length && !documents.length) {
      if (q) {
        empty = '<div class="card">' + emptyState({
          compact: true,
          iconName: 'search',
          title: 'Sin resultados',
          text: 'No hay documentos que coincidan con la búsqueda.',
          action: '<button type="button" class="btn btn-ghost btn-sm" data-action="clear-library-filters">Limpiar filtros</button>'
        }) + '</div>';
      } else if (allScopes) {
        empty = '<div class="card">' + emptyState({
          compact: true,
          iconName: 'folder',
          title: categoryId === 'all' ? 'Todavía no hay documentos' : 'No hay documentos en esta categoría',
          text: 'No hay documentos en los ámbitos disponibles.'
        }) + '</div>';
      } else {
        empty = '<div class="card">' + emptyState({
          compact: true,
          iconName: 'folder',
          title: categoryId === 'all' ? 'Todavía no hay documentos' : 'Esta ubicación está vacía',
          text: categoryId === 'all'
            ? 'Publica la primera guía, formato o documento del equipo.'
            : 'Puedes publicar un documento aquí o entrar en otra carpeta.',
          action: canManage
            ? '<button type="button" class="btn btn-primary btn-sm" data-action="new-library-document">' + icon('plus', 15) + ' Publicar documento</button>'
            : ''
        }) + '</div>';
      }
    } else if (!documents.length && folders.length) {
      empty = '<p class="library-empty-line">No hay documentos en esta ubicación; puedes entrar en una carpeta.</p>';
    }

    return crumbs + folderCards + docsHTML + empty;
  }

  function viewLibrary() {
    const me = state.user;
    const allowed = libraryAllowedDepartments(me);
    const department = libraryDepartment();
    const canManage = canManageLibraryDepartment(me, department);
    const actions = canManage
      ? '<button type="button" class="btn btn-ghost" data-action="new-library-folder">' + icon('folder', 16) + ' Nueva carpeta</button>' +
        '<button type="button" class="btn btn-primary" data-action="new-library-document">' + icon('plus', 17) + ' Publicar documento</button>'
      : '';
    const departmentControl = allowed.length > 1
      ? '<label class="library-dept-filter"><span>Ámbito</span><select data-filter="library-department">' + libraryScopeOptionsHTML(department, allowed) + '</select></label>'
      : '<span class="library-dept-label">' + icon('folder', 14) + ' ' + esc(libraryDepartmentLabel(department)) + '</span>';
    const sub = 'Guías, documentación y formatos del equipo.';

    return viewHead({
      title: 'Biblioteca',
      sub: sub,
      actions: actions
    }) +
    '<div class="library-toolbar card">' +
      '<div class="search-box">' + icon('search', 17) +
        '<input type="search" data-search="library" value="' + esc(state.library.q) + '" placeholder="Buscar por nombre, archivo o descripción..." aria-label="Buscar documentos">' +
      '</div>' +
      '<div class="toolbar-filters">' + departmentControl + '</div>' +
    '</div>' +
    libraryCategoryChipsHTML() +
    '<div id="library-browser">' + libraryBrowserHTML() + '</div>';
  }

  function openLibraryDocumentModal(doc) {
    const editing = !!doc;
    const me = state.user;
    const isSuper = isSuperAdmin(me);
    const scope = libraryDepartment();
    if (scope === 'all') return;
    if (editing && doc.department !== scope) return;
    const categories = DB.getLibraryCategories();
    if (!categories.length) {
      toast('No hay categorías configuradas en la biblioteca.', 'error');
      return;
    }
    const department = editing ? doc.department : scope;
    if (!canManageLibraryDepartment(me, department)) return;

    const selectedCategory = editing
      ? doc.categoryId
      : (state.library.category !== 'all' && DB.getLibraryCategory(state.library.category) ? state.library.category : categories[0].id);
    let selectedFolder = editing ? (doc.folderId || '') : (state.library.folderId || '');
    const folder = selectedFolder ? DB.getLibraryFolder(selectedFolder) : null;
    if (folder && (folder.department !== department || folder.categoryId !== selectedCategory)) selectedFolder = '';

    const departmentField = (isSuper && !editing)
      ? librarySelectFieldHTML({
          label: 'Departamento',
          name: 'department',
          options: libraryDepartmentOptionsHTML(department, libraryAllowedDepartments(me)),
          attrs: 'data-library-department-select'
        })
      : '<div class="field"><label>Departamento</label><input type="text" value="' + esc(libraryDepartmentLabel(department)) + '" disabled></div>' +
        '<input type="hidden" name="department" value="' + department + '">';

    openModal(
      '<div class="modal-head">' +
        '<div><h2>' + (editing ? 'Editar documento' : 'Publicar documento') + '</h2><p class="modal-sub">' + (editing ? 'Actualiza los datos del documento; las versiones anteriores se conservan.' : 'La primera versión queda guardada como archivo independiente.') + '</p></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
      '</div>' +
      '<form data-form="library-document" data-id="' + (editing ? esc(doc.id) : '') + '" data-department="' + department + '" novalidate>' +
        '<div class="modal-body">' +
          departmentField +
          fieldHTML({ label: 'Título', name: 'title', value: editing ? doc.title : '', required: true, maxlength: 200 }) +
          textareaFieldHTML({ label: 'Descripción', name: 'description', value: editing ? doc.description : '', rows: 3, maxlength: 2000 }) +
          librarySelectFieldHTML({
            label: 'Categoría',
            name: 'categoryId',
            options: libraryCategoryOptionsHTML(selectedCategory),
            attrs: 'data-library-category-select'
          }) +
          librarySelectFieldHTML({
            label: 'Carpeta',
            name: 'folderId',
            options: libraryFolderOptionsHTML(department, selectedCategory, selectedFolder, 'Sin carpeta'),
            attrs: 'data-library-folder-select data-root-label="Sin carpeta"'
          }) +
          (editing ? '' :
            '<div class="field">' +
              '<label for="library-file">Archivo</label>' +
              '<input id="library-file" type="file" data-library-file accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.txt,.csv,.rtf,.zip">' +
              '<p class="field-help">PDF, Word, Excel, PowerPoint, imágenes, TXT, CSV, RTF o ZIP. Máximo 25 MB.</p>' +
            '</div>') +
          formErrorHTML() +
        '</div>' +
        '<div class="modal-foot">' +
          '<button type="button" class="btn btn-ghost" data-action="close-modal">Cancelar</button>' +
          '<button type="submit" class="btn btn-primary">' + (editing ? 'Guardar cambios' : 'Publicar documento') + '</button>' +
        '</div>' +
      '</form>',
      { wide: true }
    );
  }

  async function handleLibraryDocumentForm(form) {
    if (libraryDepartment() === 'all') return;
    const id = form.dataset.id;
    const editing = !!id;
    const data = new FormData(form);
    const departmentSelect = form.querySelector('[data-library-department-select]');
    const department = departmentSelect ? departmentSelect.value : (form.dataset.department || 'general');
    const title = String(data.get('title') || '').trim();
    const description = String(data.get('description') || '').trim();
    const categoryId = String(data.get('categoryId') || '');
    const folderId = String(data.get('folderId') || '') || null;
    const fileInput = form.querySelector('[data-library-file]');
    const file = fileInput && fileInput.files ? fileInput.files[0] : null;

    if (!title) {
      showFormError(form, 'El título del documento es obligatorio.');
      return;
    }
    if (!categoryId) {
      showFormError(form, 'Selecciona una categoría.');
      return;
    }
    if (!editing && !file) {
      showFormError(form, 'Selecciona el archivo que quieres publicar.');
      return;
    }

    const button = form.querySelector('button[type="submit"]');
    setBusy(button, true, editing ? 'Guardando...' : 'Publicando...');
    try {
      if (editing) {
        await DB.updateLibraryDocument(id, {
          title: title,
          description: description,
          categoryId: categoryId,
          folderId: folderId
        });
        closeModal();
        toast('Documento actualizado');
      } else {
        await DB.createLibraryDocument({
          department: department,
          title: title,
          description: description,
          categoryId: categoryId,
          folderId: folderId
        }, file);
        state.library.department = department;
        state.library.category = categoryId;
        state.library.folderId = folderId;
        state.library.q = '';
        closeModal();
        toast('Documento publicado');
      }
      render();
    } catch (err) {
      setBusy(button, false);
      showFormError(form, err.message || 'No se pudo guardar el documento.');
    }
  }

  function openLibraryFolderModal() {
    const me = state.user;
    const isSuper = isSuperAdmin(me);
    const department = libraryDepartment();
    if (department === 'all' || !canManageLibraryDepartment(me, department)) return;
    const categories = DB.getLibraryCategories();
    if (!categories.length) {
      toast('No hay categorías configuradas en la biblioteca.', 'error');
      return;
    }
    const selectedCategory = state.library.category !== 'all' && DB.getLibraryCategory(state.library.category)
      ? state.library.category
      : categories[0].id;
    const currentFolder = state.library.folderId ? DB.getLibraryFolder(state.library.folderId) : null;
    const selectedParent = currentFolder && currentFolder.department === department && currentFolder.categoryId === selectedCategory
      ? currentFolder.id
      : '';
    const departmentField = isSuper
      ? librarySelectFieldHTML({
          label: 'Departamento',
          name: 'department',
          options: libraryDepartmentOptionsHTML(department, libraryAllowedDepartments(me)),
          attrs: 'data-library-department-select'
        })
      : '<div class="field"><label>Departamento</label><input type="text" value="' + esc(libraryDepartmentLabel(department)) + '" disabled></div>' +
        '<input type="hidden" name="department" value="' + department + '">';

    openModal(
      '<div class="modal-head">' +
        '<div><h2>Nueva carpeta</h2><p class="modal-sub">Organiza los documentos dentro de una categoría.</p></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
      '</div>' +
      '<form data-form="library-folder" data-department="' + department + '" novalidate>' +
        '<div class="modal-body">' +
          departmentField +
          fieldHTML({ label: 'Nombre de la carpeta', name: 'name', required: true, maxlength: 120 }) +
          librarySelectFieldHTML({
            label: 'Categoría',
            name: 'categoryId',
            options: libraryCategoryOptionsHTML(selectedCategory),
            attrs: 'data-library-category-select'
          }) +
          librarySelectFieldHTML({
            label: 'Carpeta padre',
            name: 'parentId',
            options: libraryFolderOptionsHTML(department, selectedCategory, selectedParent, 'Carpeta raíz'),
            attrs: 'data-library-folder-select data-root-label="Carpeta raíz"'
          }) +
          formErrorHTML() +
        '</div>' +
        '<div class="modal-foot">' +
          '<button type="button" class="btn btn-ghost" data-action="close-modal">Cancelar</button>' +
          '<button type="submit" class="btn btn-primary">Crear carpeta</button>' +
        '</div>' +
      '</form>',
      { wide: true }
    );
  }

  async function handleLibraryFolderForm(form) {
    if (libraryDepartment() === 'all') return;
    const data = new FormData(form);
    const departmentSelect = form.querySelector('[data-library-department-select]');
    const department = departmentSelect ? departmentSelect.value : (form.dataset.department || 'general');
    const name = String(data.get('name') || '').trim();
    const categoryId = String(data.get('categoryId') || '');
    const parentId = String(data.get('parentId') || '') || null;
    if (!name) {
      showFormError(form, 'Escribe el nombre de la carpeta.');
      return;
    }
    if (!categoryId) {
      showFormError(form, 'Selecciona una categoría.');
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    setBusy(button, true, 'Creando...');
    try {
      await DB.createLibraryFolder({
        department: department,
        categoryId: categoryId,
        parentId: parentId,
        name: name
      });
      state.library.department = department;
      state.library.category = categoryId;
      state.library.folderId = parentId;
      state.library.q = '';
      closeModal();
      toast('Carpeta creada');
      render();
    } catch (err) {
      setBusy(button, false);
      showFormError(form, err.message || 'No se pudo crear la carpeta.');
    }
  }

  function openLibraryVersionModal(doc) {
    const scope = libraryDepartment();
    if (!doc || scope === 'all' || doc.department !== scope || !canManageLibraryDepartment(state.user, doc.department)) return;
    const current = DB.getCurrentLibraryVersion(doc.id);
    openModal(
      '<div class="modal-head">' +
        '<div><h2>Nueva versión</h2><p class="modal-sub">' + esc(doc.title) + (current ? ' · versión vigente v' + current.versionNumber : '') + '</p></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
      '</div>' +
      '<form data-form="library-version" data-id="' + esc(doc.id) + '" novalidate>' +
        '<div class="modal-body">' +
          '<div class="field">' +
            '<label for="library-version-file">Archivo de la nueva versión</label>' +
            '<input id="library-version-file" type="file" data-library-file accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.txt,.csv,.rtf,.zip">' +
            '<p class="field-help">La versión anterior se conserva. Formatos permitidos: PDF, Word, Excel, PowerPoint, imágenes, TXT, CSV, RTF o ZIP. Máximo 25 MB.</p>' +
          '</div>' +
          formErrorHTML() +
        '</div>' +
        '<div class="modal-foot">' +
          '<button type="button" class="btn btn-ghost" data-action="close-modal">Cancelar</button>' +
          '<button type="submit" class="btn btn-primary">Publicar versión</button>' +
        '</div>' +
      '</form>',
      { wide: true }
    );
  }

  async function handleLibraryVersionForm(form) {
    if (libraryDepartment() === 'all') return;
    const documentId = form.dataset.id;
    const input = form.querySelector('[data-library-file]');
    const file = input && input.files ? input.files[0] : null;
    if (!file) {
      showFormError(form, 'Selecciona el archivo de la nueva versión.');
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    setBusy(button, true, 'Publicando...');
    try {
      await DB.uploadLibraryVersion(documentId, file);
      closeModal();
      toast('Nueva versión publicada');
      render();
    } catch (err) {
      setBusy(button, false);
      showFormError(form, err.message || 'No se pudo publicar la versión.');
    }
  }

  function openLibraryVersionsModal(doc) {
    if (!doc) return;
    const scope = libraryDepartment();
    const versions = DB.getLibraryVersions(doc.id);
    const manage = scope !== 'all' && doc.department === scope && canManageLibraryDepartment(state.user, doc.department);
    const currentId = versions.length ? versions[0].id : '';
    const rows = versions.length
      ? versions.map(function (version) {
          const author = version.uploadedBy ? userById(version.uploadedBy) : null;
          return '<div class="library-version-row">' +
            '<span class="library-version-number">v' + version.versionNumber + '</span>' +
            '<div class="library-version-main"><strong>' + esc(version.fileName) + '</strong><span>' + esc(author ? author.name : 'Alguien') + ' · ' + formatDateShort(version.createdAt) + ' · ' + formatBytes(version.sizeBytes) + '</span></div>' +
            (version.id === currentId ? '<span class="role-chip dept">Vigente</span>' : '') +
            (isLibraryPdfVersion(version) ? '<button type="button" class="icon-btn" data-action="preview-library-version" data-id="' + esc(version.id) + '" title="Ver PDF" aria-label="Ver PDF">' + icon('eye', 16) + '</button>' : '') +
            '<button type="button" class="icon-btn" data-action="download-library-version" data-id="' + esc(version.id) + '" title="Descargar versión" aria-label="Descargar versión">' + icon('download', 16) + '</button>' +
          '</div>';
        }).join('')
      : '<p class="library-version-empty">Todavía no hay versiones publicadas.</p>';

    openModal(
      '<div class="modal-head">' +
        '<div><h2>Versiones</h2><p class="modal-sub">' + esc(doc.title) + '</p></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
      '</div>' +
      '<div class="modal-body"><div class="library-version-list">' + rows + '</div></div>' +
      '<div class="modal-foot">' +
        (manage ? '<button type="button" class="btn btn-ghost" data-action="new-library-version" data-id="' + esc(doc.id) + '">' + icon('upload', 15) + ' Subir nueva versión</button>' : '') +
        '<button type="button" class="btn btn-ghost" data-action="close-modal">Cerrar</button>' +
      '</div>',
      { wide: true }
    );
  }

  async function downloadLibraryVersion(id) {
    const version = DB.getLibraryVersion(id);
    if (!version) {
      toast('Versión no encontrada.', 'error');
      return;
    }
    try {
      let url = '';
      let revoke = false;
      if (DB.downloadLibraryVersionFile) {
        const blob = await DB.downloadLibraryVersionFile(id);
        url = URL.createObjectURL(blob);
        revoke = true;
      } else {
        url = await DB.getLibraryVersionUrl(id);
      }

      const link = document.createElement('a');
      link.href = url;
      link.download = version.fileName || 'documento';
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      if (revoke) setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    } catch (err) {
      toast(err.message || 'No se pudo descargar el documento.', 'error');
    }
  }

  async function openLibraryPdfPreview(id) {
    const version = DB.getLibraryVersion(id);
    if (!version || !isLibraryPdfVersion(version)) {
      toast('La versión seleccionada no es un PDF.', 'error');
      return;
    }

    try {
      const signedUrl = await DB.getLibraryVersionPreviewUrl(id);
      let previewUrl = signedUrl;
      let blobUrl = '';

      // Blob same-origin para que el visor nativo pueda imprimirse desde el
      // portal. Si el navegador bloquea el fetch CORS, se usa la URL firmada.
      try {
        const response = await fetch(signedUrl, { credentials: 'omit', cache: 'no-store' });
        if (!response.ok) throw new Error('No se pudo preparar la vista previa.');
        const blob = await response.blob();
        blobUrl = URL.createObjectURL(blob);
        previewUrl = blobUrl;
      } catch (error) {
        previewUrl = signedUrl;
      }

      if (libraryPdfPreviewUrl) {
        URL.revokeObjectURL(libraryPdfPreviewUrl);
        libraryPdfPreviewUrl = null;
      }
      libraryPdfPreviewUrl = blobUrl || null;
      const viewerUrl = previewUrl + '#zoom=page-fit';

      openModal(
        '<div class="modal-head">' +
          '<div><h2>Vista previa de PDF</h2><p class="modal-sub">' + esc(version.fileName) + ' · v' + version.versionNumber + '</p></div>' +
          '<div class="library-pdf-head-actions">' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="toggle-library-pdf-fullscreen" aria-pressed="false">Pantalla completa</button>' +
            '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="modal-body library-pdf-preview-body">' +
          '<iframe class="library-pdf-frame" data-pdf-frame data-pdf-blob="' + (blobUrl ? '1' : '0') + '" src="' + esc(viewerUrl) + '" title="Vista previa de PDF"></iframe>' +
          (blobUrl ? '' : '<p class="field-help">El navegador muestra el PDF. Si el botón de imprimir no está disponible, usa la barra del visor.</p>') +
        '</div>' +
        '<div class="modal-foot">' +
          '<button type="button" class="btn btn-ghost" data-action="print-library-pdf">Imprimir</button>' +
          '<button type="button" class="btn btn-ghost" data-action="download-library-version" data-id="' + esc(version.id) + '">' + icon('download', 15) + ' Descargar</button>' +
          '<button type="button" class="btn btn-ghost" data-action="close-modal">Cerrar</button>' +
        '</div>',
        { wide: true, className: 'modal-pdf' }
      );
    } catch (err) {
      toast(err.message || 'No se pudo abrir la vista previa.', 'error');
    }
  }

  function printLibraryPdf() {
    const frame = modalRoot.querySelector('[data-pdf-frame]');
    if (!frame) return;

    if (frame.dataset.pdfBlob === '1') {
      try {
        if (frame.contentWindow) {
          frame.contentWindow.focus();
          frame.contentWindow.print();
          return;
        }
      } catch (error) {
        /* Se usa la pestaña como respaldo. */
      }
    }

    const url = frame.getAttribute('src');
    if (!url) return;
    const opened = window.open(url, '_blank');
    if (opened) {
      opened.opener = null;
    } else {
      toast('Permite las ventanas emergentes para imprimir el PDF.', 'error');
    }
  }

  function askDeleteLibraryDocument(doc) {
    const scope = libraryDepartment();
    if (!doc || scope === 'all' || doc.department !== scope || !canManageLibraryDepartment(state.user, doc.department)) return;
    confirmDialog({
      title: 'Eliminar documento',
      message: 'Se eliminará <strong>«' + esc(doc.title) + '»</strong> y todas sus versiones. Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar documento',
      busyLabel: 'Eliminando documento…',
      onConfirm: async function () {
        try {
          const result = await DB.deleteLibraryDocument(doc.id);
          closeModal();
          if (result && result.cleanupPending) {
            toast('Documento eliminado. Quedaron archivos pendientes de limpieza; se reintentará automáticamente.', 'info');
          } else {
            toast('Documento eliminado', 'info');
          }
          render();
        } catch (err) {
          toast(err.message || 'No se pudo eliminar el documento.', 'error');
        }
      }
    });
  }

  // Vista: Mi espacio privado

  function privateSpaceReplyHTML(reply) {
    const author = reply.authorId ? (DB.getPrivateSpaceUser(reply.authorId) || userById(reply.authorId)) : null;
    const authorAvatar = author
      ? avatar(author, 'xs')
      : '<span class="avatar avatar-xs team-avatar" title="Persona autorizada">' + icon('user', 11) + '</span>';
    const authorName = author ? esc(author.name) : 'Persona autorizada';
    const own = reply.authorId === state.user.id;
    const edited = reply.updatedAt && reply.createdAt &&
      (new Date(reply.updatedAt).getTime() - new Date(reply.createdAt).getTime() > 1000);

    return '<article class="private-reply' + (own ? ' is-own' : '') + '" data-reply-id="' + esc(reply.id) + '">' +
      authorAvatar +
      '<div class="private-reply-main">' +
        '<div class="private-reply-head">' +
          '<strong>' + authorName + '</strong>' +
          (own ? '<span class="you-tag">Tú</span>' : '') +
          '<time class="private-reply-time" datetime="' + esc(reply.createdAt || '') + '" title="Fecha y hora de creación">' + esc(formatCreatedAt(reply.createdAt)) + '</time>' +
          (edited ? '<span class="private-reply-edited">Editada</span>' : '') +
          '<div class="private-reply-actions">' +
            (own ? '<button type="button" class="icon-btn" data-action="edit-space-reply" data-id="' + esc(reply.id) + '" title="Editar respuesta" aria-label="Editar respuesta">' + icon('edit', 14) + '</button>' : '') +
            (own ? '<button type="button" class="icon-btn btn-danger-text" data-action="delete-space-reply" data-id="' + esc(reply.id) + '" title="Eliminar respuesta" aria-label="Eliminar respuesta">' + icon('trash', 14) + '</button>' : '') +
          '</div>' +
        '</div>' +
        '<div class="private-reply-body rich-content">' + RichText.render(reply.body) + '</div>' +
      '</div>' +
    '</article>';
  }

  function privateSpaceRepliesSectionHTML(entry) {
    const replies = DB.getPrivateSpaceReplies(entry.id);
    const open = state.privateRepliesOpen[entry.id] !== undefined
      ? state.privateRepliesOpen[entry.id]
      : false;
    const bodyId = 'private-replies-' + entry.id;
    const draft = state.privateReplyDrafts[entry.id] || '';
    const repliesHTML = replies.length
      ? replies.map(privateSpaceReplyHTML).join('')
      : '<p class="private-replies-empty">Todavía no hay respuestas. Escribe la primera.</p>';

    return '<section class="private-replies" data-replies-section="' + esc(entry.id) + '">' +
      '<div class="private-replies-head">' +
        '<button type="button" class="private-replies-toggle" data-action="toggle-space-replies" data-id="' + esc(entry.id) + '" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="' + bodyId + '">' +
          icon('message', 14) +
          '<span>Respuestas</span>' +
          '<span class="count-pill">' + replies.length + '</span>' +
          icon('chevronDown', 14, 'replies-chevron') +
        '</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="reply-space-entry" data-id="' + esc(entry.id) + '">' + icon('send', 14) + ' Responder</button>' +
      '</div>' +
      '<div class="private-replies-body" id="' + bodyId + '"' + (open ? '' : ' hidden') + '>' +
        '<div class="private-reply-list">' + repliesHTML + '</div>' +
        '<form class="private-reply-form" data-form="private-space-reply" data-id="' + esc(entry.id) + '" novalidate>' +
          avatar(state.user, 'xs') +
          '<div class="private-reply-form-entry">' +
            '<div class="rich-editor">' + RichText.toolbarHTML() + '<div class="emoji-field private-reply-field">' +
              '<textarea id="private-reply-body-' + esc(entry.id) + '" name="body" data-space-reply-input data-entry-id="' + esc(entry.id) + '" rows="2" maxlength="4000" placeholder="Escribe una respuesta..." aria-label="Escribe una respuesta" required>' + esc(draft) + '</textarea>' +
              emojiButtonHTML('private-reply-body-' + esc(entry.id)) +
            '</div></div>' +
            '<div class="private-reply-form-foot">' +
              '<button type="submit" class="btn btn-primary btn-sm">' + icon('send', 15) + ' Enviar</button>' +
            '</div>' +
            '<p class="form-error" data-error hidden></p>' +
          '</div>' +
        '</form>' +
      '</div>' +
    '</section>';
  }

  function setPrivateSpaceRepliesOpen(entryId, open) {
    const section = document.querySelector('[data-replies-section="' + entryId + '"]');
    if (!section) return;
    const body = section.querySelector('.private-replies-body');
    const toggle = section.querySelector('[data-action="toggle-space-replies"]');
    state.privateRepliesOpen[entryId] = !!open;
    if (body) body.hidden = !open;
    if (toggle) toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function togglePrivateSpaceReplies(entryId) {
    const section = document.querySelector('[data-replies-section="' + entryId + '"]');
    if (!section) return;
    const body = section.querySelector('.private-replies-body');
    const open = body ? body.hidden : !state.privateRepliesOpen[entryId];
    setPrivateSpaceRepliesOpen(entryId, open);
  }

  function focusPrivateSpaceReply(entryId) {
    setPrivateSpaceRepliesOpen(entryId, true);
    const section = document.querySelector('[data-replies-section="' + entryId + '"]');
    const textarea = section ? section.querySelector('textarea[data-space-reply-input]') : null;
    if (textarea) {
      RichText.focusField(textarea, true);
    }
  }

  function privateSpaceEntryHTML(entry) {
    const author = entry.authorId ? (DB.getPrivateSpaceUser(entry.authorId) || userById(entry.authorId)) : null;
    const authorAvatar = author
      ? avatar(author, 'xs')
      : '<span class="avatar avatar-xs team-avatar" title="Persona autorizada">' + icon('user', 11) + '</span>';
    const authorName = author ? esc(author.name) : 'Persona autorizada';
    const entryType = entry.entryType === 'mensaje' ? 'mensaje' : 'nota';
    const typeLabel = entryType === 'mensaje' ? 'Mensaje' : 'Nota';
    const photos = DB.getPrivateSpaceImages(entry.id);
    const photosHTML = photos.length
      ? '<div class="private-entry-photos">' + photos.map(function (image) { return privateSpacePhotoTileHTML(image, entry.id); }).join('') + '</div>'
      : '';
    const edited = entry.updatedAt && entry.createdAt &&
      (new Date(entry.updatedAt).getTime() - new Date(entry.createdAt).getTime() > 60000);

    return '<article class="card private-entry">' +
      '<div class="private-entry-head">' +
        '<div class="private-entry-title">' +
          '<h2>' + esc(entry.title) + '</h2>' +
          '<p class="private-entry-meta">' +
            '<span class="private-entry-type is-' + entryType + '">' + icon(entryType === 'mensaje' ? 'message' : 'fileText', 12) + typeLabel + '</span>' +
            '<span class="private-entry-author">' + authorAvatar + '<span>' + authorName + '</span></span>' +
            '<span class="private-entry-sep">·</span>' +
            '<span>Creada el ' + esc(formatCreatedAt(entry.createdAt)) + '</span>' +
          '</p>' +
        '</div>' +
        '<div class="private-entry-actions">' +
          (entry.authorId === state.user.id ? '<button type="button" class="icon-btn" data-action="edit-space-entry" data-id="' + esc(entry.id) + '" title="Editar entrada" aria-label="Editar entrada">' + icon('edit', 16) + '</button>' : '') +
          (entry.authorId === state.user.id ? '<button type="button" class="icon-btn btn-danger-text" data-action="delete-space-entry" data-id="' + esc(entry.id) + '" title="Eliminar entrada" aria-label="Eliminar entrada">' + icon('trash', 16) + '</button>' : '') +
        '</div>' +
      '</div>' +
      (entry.body
        ? '<div class="private-entry-body rich-content">' + RichText.render(entry.body) + '</div>'
        : (photos.length ? '' : '<p class="private-entry-empty">Sin contenido.</p>')) +
      photosHTML +
      '<div class="private-entry-foot">' +
        '<span>' + (edited ? 'Editada ' + timeAgo(entry.updatedAt) : 'Sin cambios desde su creación') + '</span>' +
        privateSpaceReactionHTML(entry) +
      '</div>' +
      privateSpaceRepliesSectionHTML(entry) +
    '</article>';
  }

  function privateSpaceReactionHTML(entry) {
    const reactions = DB.getPrivateSpaceReactions(entry.id);
    const mine = !!(state.user && DB.hasPrivateSpaceReaction(entry.id, state.user.id));
    const count = reactions.length;
    const actionLabel = mine ? 'Quitar me encanta' : 'Me encanta';
    const countLabel = count === 1 ? '1 reacción' : count + ' reacciones';
    const ariaLabel = count ? actionLabel + ', ' + countLabel : actionLabel;

    return '<button type="button" class="private-heart-btn' + (mine ? ' is-reacted' : '') + '"' +
      ' data-action="toggle-space-reaction" data-id="' + esc(entry.id) + '"' +
      ' aria-pressed="' + (mine ? 'true' : 'false') + '"' +
      ' aria-label="' + esc(ariaLabel) + '" title="' + esc(actionLabel) + '">' +
      icon('heart', 15) +
      '<span class="private-heart-count"' + (count ? '' : ' hidden') + '>' + count + '</span>' +
    '</button>';
  }

  function applyPrivateSpaceReaction(button, result) {
    if (!button || !result) return;
    const reacted = !!result.reacted;
    const count = Number(result.count) || 0;
    const actionLabel = reacted ? 'Quitar me encanta' : 'Me encanta';
    const countLabel = count === 1 ? '1 reacción' : count + ' reacciones';
    button.classList.toggle('is-reacted', reacted);
    button.setAttribute('aria-pressed', reacted ? 'true' : 'false');
    button.setAttribute('aria-label', count ? actionLabel + ', ' + countLabel : actionLabel);
    button.title = actionLabel;
    const countEl = button.querySelector('.private-heart-count');
    if (countEl) {
      countEl.textContent = String(count);
      countEl.hidden = count === 0;
    }
    button.classList.remove('is-bumping');
    // Reinicia la animación para que se note cada reacción nueva.
    void button.offsetWidth;
    if (reacted) button.classList.add('is-bumping');
  }

  async function togglePrivateSpaceReaction(entryId, button) {
    if (!entryId || !button || button.dataset.pending === '1') return;
    // Se bloquea con marca lógica en lugar de disabled para no perder el foco
    // de teclado mientras viaja la petición.
    button.dataset.pending = '1';
    button.setAttribute('aria-disabled', 'true');
    try {
      const result = await DB.togglePrivateSpaceReaction(entryId);
      applyPrivateSpaceReaction(button, result);
    } catch (err) {
      toast(err.message || 'No se pudo guardar la reacción.', 'error');
    } finally {
      delete button.dataset.pending;
      button.removeAttribute('aria-disabled');
    }
  }

  function privateSpaceQuickNoteHTML() {
    return '<form class="private-quick-note" data-form="private-quick-note">' +
      '<div class="private-quick-note-head">' + icon('sparkles', 16) + '<span>Notita rápida</span></div>' +
      '<div class="rich-editor">' + RichText.toolbarHTML() + '<div class="emoji-field">' +
        '<textarea id="private-quick-note-body" name="body" rows="2" maxlength="20000" placeholder="Escribe una notita rápida..." aria-label="Notita rápida" required></textarea>' +
        emojiButtonHTML('private-quick-note-body') +
      '</div></div>' +
      '<div class="private-quick-note-foot">' +
        '<span class="hint">La primera línea será el título.</span>' +
        '<button type="submit" class="btn btn-primary btn-sm">' + icon('send', 15) + ' Guardar notita</button>' +
      '</div>' +
    '</form>';
  }

  function viewPrivateSpace() {
    const entries = DB.getPrivateSpaceEntries();
    const actions = entries.length
      ? '<button type="button" class="btn btn-primary" data-action="new-space-entry">' + icon('plus', 17) + ' Nueva entrada</button>'
      : '';
    const list = entries.length
      ? '<p class="private-space-count">' + entries.length + ' ' + plural(entries.length, 'entrada', 'entradas') + '</p>' +
        '<div class="private-space-list">' + entries.map(privateSpaceEntryHTML).join('') + '</div>'
      : '<div class="card">' + emptyState({
          iconName: 'lock',
          title: 'Aquí empieza lo bonito',
          text: 'Déjate una notita rápida o comparte una foto.',
          action: '<button type="button" class="btn btn-primary" data-action="new-space-entry">' + icon('plus', 17) + ' Crear la primera entrada</button>'
        }) + '</div>';

    return viewHead({
      eyebrow: 'Privado',
      title: 'Mi espacio',
      sub: 'Un rincón reservado para las dos personitas especiales.',
      actions: actions + (specialCurrent(specialSession) && specialSession.role
        ? '<button type="button" class="btn btn-ghost" data-action="special-history">' + icon('heart',17) + ' Detalles especiales</button>' : '')
    }) +
    privateSpaceQuickNoteHTML() +
    list;
  }

  // Resumir CVs

  const CV_QUEUE_LABELS = {
    ready: ['Listo', 'is-ready'],
    uploading: ['Subiendo', 'is-processing'],
    processing: ['Procesando', 'is-processing'],
    completed: ['Completado', 'is-completed'],
    error: ['Error', 'is-error']
  };

  function cvQueueStatus(item) {
    if (item.status === 'ready' && item.uploaded) return ['Subido, pendiente', 'is-pending'];
    return CV_QUEUE_LABELS[item.status] || ['Listo', 'is-ready'];
  }

  function cvStatusChip(status) {
    return '<span class="cv-status ' + CvCore.statusClass(status) + '">' +
      esc(CvCore.statusLabel(status)) +
    '</span>';
  }

  function clearCvNoticeTimer() {
    if (cvNoticeTimer !== null) {
      clearTimeout(cvNoticeTimer);
      cvNoticeTimer = null;
    }
  }

  function clearCvNotice() {
    clearCvNoticeTimer();
    state.cv.notice = '';
    state.cv.noticeType = 'info';
    state.cv.noticeKey = 0;
    cvNoticeDeadline = 0;
  }

  function setCvNotice(message, type) {
    clearCvNoticeTimer();
    const text = String(message || '');
    state.cv.notice = text;
    state.cv.noticeType = type || 'info';
    cvNoticeSequence += 1;
    state.cv.noticeKey = text ? cvNoticeSequence : 0;
    cvNoticeDeadline = text ? Date.now() + CvCore.cvNoticeDuration(state.cv.noticeType) : 0;
  }

  function scheduleCvNoticeDismiss() {
    clearCvNoticeTimer();
    if (!state.cv.notice || !state.cv.noticeKey) return;

    const notice = document.querySelector('.cv-notice[data-cv-notice-key]');
    if (!notice || notice.getAttribute('data-cv-notice-key') !== String(state.cv.noticeKey)) return;

    const key = String(state.cv.noticeKey);
    const remaining = Math.max(0, cvNoticeDeadline - Date.now());
    function expireNotice() {
      if (String(state.cv.noticeKey) === key) {
        state.cv.notice = '';
        state.cv.noticeType = 'info';
        state.cv.noticeKey = 0;
        cvNoticeDeadline = 0;
      }
    }

    cvNoticeTimer = setTimeout(function () {
      cvNoticeTimer = null;
      const current = document.querySelector('.cv-notice[data-cv-notice-key]');
      if (!current || current.getAttribute('data-cv-notice-key') !== key) {
        expireNotice();
        return;
      }

      current.classList.add('is-leaving');
      cvNoticeTimer = setTimeout(function () {
        cvNoticeTimer = null;
        const still = document.querySelector('.cv-notice[data-cv-notice-key]');
        if (!still || still.getAttribute('data-cv-notice-key') !== key) {
          expireNotice();
          return;
        }

        still.remove();
        expireNotice();
      }, 300);
    }, remaining);
  }

  function cvNoticeHTML() {
    if (!state.cv.notice) return '';
    const type = state.cv.noticeType || 'info';
    const leaving = cvNoticeDeadline > 0 && Date.now() >= cvNoticeDeadline;
    return '<div class="cv-notice is-' + esc(type) + (leaving ? ' is-leaving' : '') + '" role="status" data-cv-notice-key="' + esc(String(state.cv.noticeKey || 0)) + '">' +
      icon(type === 'error' ? 'alert' : type === 'success' ? 'checkCircle' : 'info', 16) +
      '<p>' + esc(state.cv.notice) + '</p>' +
    '</div>';
  }

  function loadCvViewIfNeeded() {
    if (state.cv.loaded || state.cv.loading) return;
    state.cv.loading = true;
    state.cv.error = '';

    Promise.all([
      DB.loadCvDocuments(true),
      DB.getCvCandidateMerges().catch(function () { return []; })
    ]).then(function (results) {
      state.cv.merges = Array.isArray(results && results[1]) ? results[1] : [];
      const filters = DB.getCvFilters();
      if (state.cv.selectedFilterId !== 'all' && state.cv.selectedFilterId !== 'unassigned' &&
          !filters.some(function (filter) { return filter.id === state.cv.selectedFilterId; })) {
        state.cv.selectedFilterId = 'all';
      }
      state.cv.loading = false;
      state.cv.loaded = true;
      render();
    }).catch(function (error) {
      state.cv.loading = false;
      state.cv.loaded = true;
      const info = CvCore.normalizeCvError(error);
      if (info.code === 'session_expired') {
        handleCvSessionExpired();
        return;
      }
      state.cv.error = info.message;
      render();
    });
  }

  function reloadCvView() {
    if (state.cv.busy) return;
    state.cv.loaded = false;
    state.cv.loading = false;
    loadCvViewIfNeeded();
    render();
  }

  async function handleCvSessionExpired() {
    destroyInventoryMount();
    closeModal();
    toast(CvCore.errorMessage('session_expired'), 'error');
    try {
      await DB.logout();
    } catch (error) {
      /* La sesión ya no es válida. */
    }
    state.user = null;
    state.authMode = 'login';
    state.authNotice = null;
    state.cv.tab = 'upload';
    state.cv.selectedDeleteIds=[];
    state.cv.deletingBatch=null;
    state.cv.queue = [];
    state.cv.rejected = [];
    state.cv.busy = false;
    clearCvNotice();
    state.cv.error = '';
    state.cv.loading = false;
    state.cv.loaded = false;
    state.cv.processing = {};

    state.cv.highlight = '';
    state.cv.expanded = {};
    state.cv.merges = [];
    render();
  }

  function handleCvError(error) {
    const info = CvCore.normalizeCvError(error);
    if (info.code === 'session_expired') {
      handleCvSessionExpired();
      return;
    }
    setCvNotice(info.message, info.code === 'ai_disabled' ? 'info' : 'error');
    if (info.code !== 'ai_disabled') toast(info.message, 'error');
    render();
  }

  function addCvFiles(fileList) {
    if (state.cv.busy) return;

    const incoming = Array.prototype.slice.call(fileList || []);
    if (!incoming.length) return;

    const parsed = CvCore.validateCvSelection(incoming);
    const existing = {};
    state.cv.queue.forEach(function (item) { existing[item.key] = true; });

    let remaining = CvCore.MAX_BATCH - state.cv.queue.length;
    const accepted = [];
    const rejected = parsed.rejected.slice();

    parsed.accepted.forEach(function (item) {
      if (remaining <= 0) {
        rejected.push({
          name: item.meta.name,
          code: 'too_many',
          message: CvCore.errorMessage('too_many')
        });
        return;
      }
      const key = item.meta.name + '|' + item.meta.size;
      if (existing[key]) {
        rejected.push({
          name: item.meta.name,
          code: 'duplicate',
          message: CvCore.errorMessage('duplicate')
        });
        return;
      }
      existing[key] = true;
      remaining -= 1;
      accepted.push({
        key: key,
        file: item.file,
        meta: item.meta,
        status: 'ready',
        error: '',
        documentId: null,
        path: '',
        token: '',
        mimeType: item.meta.mimeType,
        uploaded: false
      });
    });

    state.cv.queue = state.cv.queue.concat(accepted);
    state.cv.rejected = rejected;

    if (rejected.length) toast(rejected[0].message, accepted.length ? 'info' : 'error');
    render();
  }

  function removeCvQueueItem(key) {
    if (state.cv.busy) return;
    const item = state.cv.queue.find(function (entry) { return entry.key === key; });
    state.cv.queue = state.cv.queue.filter(function (entry) { return entry.key !== key; });
    if (item && item.documentId) {
      toast('Quitado de la lista. El documento sigue en Historial.', 'info');
    }
    render();
  }

  function clearCvQueue() {
    if (state.cv.busy) return;
    const hasDocuments = state.cv.queue.some(function (item) { return !!item.documentId; });
    state.cv.queue = [];
    state.cv.rejected = [];
    if (hasDocuments) toast('Lista vacía. Los documentos enviados siguen en Historial.', 'info');
    render();
  }

  async function startCvBatch() {
    if (state.cv.busy || state.cv.deletingBatch || Object.keys(state.cv.processing).length) return;
    if (!CvCore.canManageCv(state.user)) {
      toast('Solo un administrador de RH puede cargar y procesar CVs.', 'error');
      return;
    }

    const pending = state.cv.queue.filter(function (item) {
      return item.status !== 'completed' && item.status !== 'processing' && item.status !== 'uploading';
    });

    if (!pending.length) {
      toast('Selecciona al menos un CV pendiente.', 'info');
      return;
    }

    state.cv.busy = true;
    const batchUserId = state.user.id;
    const batchProcessing = state.cv.processing;
    const batchStillCurrent = () => state.user && state.user.id === batchUserId &&
      state.cv.processing === batchProcessing && state.cv.busy;
    clearCvNotice();
    state.cv.rejected = [];
    state.cv.error = '';
    pending.forEach(function (item) {
      item.error = '';
      if (item.documentId) item.status = 'ready';
    });
    render();

    const fresh = pending.filter(function (item) { return !item.documentId; });

    if (fresh.length) {
      try {
        const created = await DB.createCvBatch(CvCore.buildCreatePayload(fresh));
        if (!batchStillCurrent()) return;
        fresh.forEach(function (item, index) {
          const document = created[index];
          item.documentId = document.id;
          item.path = document.path;
          item.token = document.token;
          item.mimeType = item.meta.mimeType;
          item.status = 'uploading';
        });
        render();
      } catch (error) {
        if (!batchStillCurrent()) return;
        const info = CvCore.normalizeCvError(error);
        fresh.forEach(function (item) {
          item.status = 'error';
          item.error = info.message;
        });
        state.cv.busy = false;
        handleCvError(error);
        return;
      }
    }

    for (const item of fresh) {
      if (!batchStillCurrent()) return;
      if (!item.documentId || !item.path || !item.token) {
        item.status = 'error';
        item.error = CvCore.errorMessage('upload_failed');
        continue;
      }
      try {
        await DB.uploadCvFile(item.path, item.token, item.file, item.mimeType || item.meta.mimeType);
        if (!batchStillCurrent()) return;
        item.uploaded = true;
        item.status = 'ready';
      } catch (error) {
        if (!batchStillCurrent()) return;
        const info = CvCore.normalizeCvError(error);
        item.status = 'error';
        item.error = info.message;
      }
      render();
    }

    // Reintento de subida de un intento anterior que conserva token.
    const reupload = state.cv.queue.filter(function (item) {
      return item.documentId && !item.uploaded && item.path && item.token;
    });

    for (const item of reupload) {
      if (!batchStillCurrent()) return;
      try {
        await DB.uploadCvFile(item.path, item.token, item.file, item.mimeType || item.meta.mimeType);
        if (!batchStillCurrent()) return;
        item.uploaded = true;
        item.status = 'ready';
        item.error = '';
      } catch (error) {
        if (!batchStillCurrent()) return;
        const info = CvCore.normalizeCvError(error);
        item.status = 'error';
        item.error = info.message;
      }
      render();
    }

    if (!batchStillCurrent()) return;
    const toProcess = state.cv.queue.filter(function (item) {
      return item.uploaded && item.documentId && item.status !== 'completed';
    });
    let processedCount = 0;

    // Run a bounded pair, not an unbounded Promise.all of the entire queue.
    // Each item still uses the complete original analysis + chat workflow.
    let stopInfo = null;
    async function processItem(item) {
      if (!batchStillCurrent() || batchProcessing[item.documentId]) return;
      batchProcessing[item.documentId] = true;
      item.status = 'processing';
      item.error = '';
      try {
        render();
        await processCvAndConfirm(item.documentId, batchStillCurrent);
        if (!batchStillCurrent()) return;
        item.status = 'completed';
        processedCount += 1;
      } catch (error) {
        if (!batchStillCurrent()) return;
        const info = CvCore.normalizeCvError(error);
        if (batchStillCurrent() && info.code !== 'session_expired') {
          await DB.reloadCvDocument(item.documentId).catch(function () { return null; });
        }
        if (['ai_disabled', 'processing_paused', 'session_expired', 'rate_limited', 'forbidden'].includes(info.code)) {
          item.status = 'ready';
          item.error = '';
          // An expired session always takes precedence over other stop causes.
          if (!stopInfo || info.code === 'session_expired') stopInfo = info;
        } else {
          item.status = 'error';
          item.error = info.message;
        }
      } finally {
        delete batchProcessing[item.documentId];
        if (batchStillCurrent()) render();
      }
    }

    for (let offset = 0; offset < toProcess.length; offset += 2) {
      if (!batchStillCurrent() || stopInfo) break;
      const pair = toProcess.slice(offset, offset + 2);
      const outcomes = await Promise.allSettled(pair.map(processItem));
      if (outcomes.some((result) => result.status === 'rejected') && !stopInfo) {
        stopInfo = { code: 'request_failed', message: CvCore.errorMessage('request_failed') };
      }
    }

    // Drain both in-flight requests before unlocking the UI or logging out.
    if (!batchStillCurrent()) return;
    state.cv.busy = false;
    if (stopInfo) {
      state.cv.queue = state.cv.queue.filter(function (item) { return item.status !== 'completed'; });
      state.cv.loaded = false;
      if (stopInfo.code === 'session_expired') {
        await handleCvSessionExpired();
        return;
      }
      setCvNotice(stopInfo.message, 'info');
      render();
      return;
    }

    const failed = state.cv.queue.some(function (item) { return item.status === 'error'; });
    state.cv.queue = state.cv.queue.filter(function (item) { return item.status !== 'completed'; });
    const notice = CvCore.cvBatchNotice(processedCount, failed);
    setCvNotice(notice.message, notice.type);
    state.cv.loaded = false;
    render();
  }

  // Si la conexión del navegador se interrumpe al final de un análisis largo,
  // confirma el estado persistido antes de mostrar un error falso al usuario.
  async function processCvAndConfirm(id, isCurrent = () => true) {
    if (!isCurrent()) throw cvError('session_expired');
    let processed;
    try {
      processed = await DB.processCvDocument(id);
    } catch (error) {
      if (!isCurrent()) throw error;
      const latest = await DB.reloadCvDocument(id).catch(function () { return null; });
      if (!latest || latest.status !== 'completed') throw error;
      processed = { document: latest, replacement: null };
    }
    if (!isCurrent()) throw cvError('session_expired');
    if (!processed || !processed.document || processed.document.status !== 'completed') {
      const latest = await DB.reloadCvDocument(id).catch(function () { return null; });
      if (!latest || latest.status !== 'completed') throw cvError('invalid_response');
      processed = {
        document: latest,
        replacement: processed && processed.replacement ? processed.replacement : null
      };
    }
    if (!isCurrent()) throw cvError('session_expired');
    return processed;
  }

  async function retryCvDocument(id) {
    if (state.cv.busy || Object.keys(state.cv.processing).length) return;
    if (!CvCore.canManageCv(state.user)) {
      toast('Solo un administrador de RH puede reprocesar CVs.', 'error');
      return;
    }
    const doc = DB.getCvDocument(id);
    if (!doc || state.cv.processing[id]) return;
    if (!CvCore.canRetryCv(doc)) {
      toast(CvCore.errorMessage('conflict'), 'info');
      return;
    }

    state.cv.processing[id] = true;
    clearCvNotice();
    render();

    try {
      await processCvAndConfirm(id);
      const notice = CvCore.cvBatchNotice(1, false);
      setCvNotice(notice.message, notice.type);
    } catch (error) {
      await DB.loadCvDocuments(true).catch(function () { return []; });
      const info = CvCore.normalizeCvError(error);
      if (info.code === 'ai_disabled' || info.code === 'processing_paused') {
        setCvNotice(info.message, 'info');
      } else {
        handleCvError(error);
      }
    } finally {
      delete state.cv.processing[id];
      state.cv.loaded = true;
      render();
    }
  }

  async function downloadCvOriginal(id) {
    try {
      const url = await DB.getCvDownloadUrl(id);
      const doc = DB.getCvDocument(id);
      openCvOriginalModal(url, doc ? (doc.fileName || doc.candidateName) : 'CV');
    } catch (error) {
      handleCvError(error);
    }
  }

  function openCvOriginalModal(url, title) {
    if (!CvCore.isSafeDownloadUrl(url)) {
      handleCvError({ code: 'invalid_response' });
      return;
    }
    openModal(
      '<div class="modal-head">' +
        '<div><h2>Documento original</h2><p class="modal-sub">' + esc(title || 'CV') + '</p></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
      '</div>' +
      '<div class="modal-body">' +
        '<p class="confirm-copy">El enlace es temporal y caduca en 60 segundos. No lo compartas fuera de Recursos Humanos.</p>' +
        '<a class="btn btn-primary" href="' + esc(url) + '" target="_blank" rel="noopener">' + icon('download', 16) + ' Abrir documento</a>' +
      '</div>' +
      '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-action="close-modal">Cerrar</button></div>'
    );
  }

  function cvPendingDeleteNotice(seconds) {
    const totalMinutes = Math.max(1, Math.ceil((Number(seconds) || 0) / 60));
    if (totalMinutes >= 60) {
      const hours = Math.floor(totalMinutes / 60);
      const minutes = totalMinutes % 60;
      return 'Eliminación pendiente. La URL de subida sigue vigente; podrás completarla en ' +
        hours + (hours === 1 ? ' hora' : ' horas') +
        (minutes ? ' y ' + minutes + ' min' : '') + '.';
    }
    return 'Eliminación pendiente. Por seguridad, podrás completarla en ' +
      totalMinutes + (totalMinutes === 1 ? ' minuto.' : ' minutos.');
  }

  function askDeleteCvDocument(doc) {
    if (!doc || !doc.id || state.cv.deletingBatch) return;
    if (!CvCore.canManageCv(state.user)) {
      toast('Solo un administrador de RH puede eliminar CVs.', 'error');
      return;
    }
    const title = CvCore.displayText(doc.candidateName || doc.fileName);
    const deleting = CvCore.isDeletePending(doc.errorCode);
    confirmDialog({
      title: deleting ? 'Completar eliminación' : 'Eliminar CV',
      message: deleting
        ? 'Se intentará completar el borrado definitivo de <strong>«' + esc(title) + '»</strong>. Si el plazo de seguridad aún no ha terminado, seguirá pendiente.'
        : 'Se eliminará <strong>«' + esc(title) + '»</strong> junto con el documento original. Esta acción no se puede deshacer.',
      confirmLabel: deleting ? 'Completar eliminación' : 'Eliminar CV',
      busyLabel: 'Eliminando CV…',
      onConfirm: async function () {
        try {
          const result = await DB.deleteCvDocument(doc.id);
          state.cv.queue = state.cv.queue.filter(function (item) { return item.documentId !== doc.id; });
          state.cv.expanded = CvCore.setCvResultExpanded(state.cv.expanded, doc.id, false);
          if (result && result.pending) {
            setCvNotice(cvPendingDeleteNotice(result.retryAfter), 'info');
            closeModal();
            render();
            toast('Eliminación pendiente', 'info');
            return;
          }
          setCvNotice('CV eliminado.', 'success');
          closeModal();
          render();
          toast('CV eliminado', 'info');
        } catch (error) {
          closeModal();
          handleCvError(error);
        }
      }
    });
  }

  // Reuse the authorized per-document Edge Function; no direct table deletes.
  const CV_DELETE_BATCH_LIMIT = 25;
  function cvCanSelectDelete(doc) {
    return CvCore.canManageCv(state.user) && !!doc && doc.status === 'completed' &&
      doc.isCurrent === true && !CvCore.hasActiveCvReplacement(DB.getCvDocuments(), doc.candidateId, doc.id);
  }
  function cvVisibleDeleteIds() {
    return Array.from(document.querySelectorAll('[data-cv-delete-select]')).map(function (el) { return el.value; })
      .filter(function (id) { return cvCanSelectDelete(DB.getCvDocument(id)); });
  }
  function paintCvDeleteSelection() {
    const ids = cvVisibleDeleteIds();
    state.cv.selectedDeleteIds = state.cv.selectedDeleteIds.filter(function (id) {return ids.includes(id);});
    const chosen = state.cv.selectedDeleteIds;
    const all = document.querySelector('[data-cv-delete-all]');
    if (all) {
      const selectable=ids.slice(0,CV_DELETE_BATCH_LIMIT);
      all.checked = selectable.length > 0 && selectable.every(function (id) {return chosen.includes(id);});
      all.indeterminate = chosen.length > 0 && !all.checked;
      all.disabled = !!state.cv.deletingBatch || state.cv.busy || !ids.length;
    }
    document.querySelectorAll('[data-cv-delete-select]').forEach(function (el) {
      el.checked = chosen.includes(el.value);
      el.disabled = !!state.cv.deletingBatch || state.cv.busy;
      const card = el.closest('.cv-result');
      if (card) card.classList.toggle('is-selected',el.checked);
    });
    const count = document.querySelector('[data-cv-delete-count]');
    if (count) count.textContent = state.cv.deletingBatch ? 'Eliminando ' + state.cv.deletingBatch.done + ' de ' + state.cv.deletingBatch.total + '…' : chosen.length + ' seleccionados';
    const button = document.querySelector('[data-action="cv-delete-selected"]');
    if (button) button.disabled = !chosen.length || !!state.cv.deletingBatch || state.cv.busy;
  }
  function askDeleteSelectedCvs() {
    if (!CvCore.canManageCv(state.user) || state.cv.busy || state.cv.deletingBatch || Object.keys(state.cv.processing).length) return;
    const visible = cvVisibleDeleteIds();
    const ids = state.cv.selectedDeleteIds.filter(function (id) {return visible.includes(id);}).slice(0,CV_DELETE_BATCH_LIMIT);
    if (!ids.length) return;
    const actor = state.user.id;
    const names = ids.map(function (id) {return esc(CvCore.resultTitle(DB.getCvDocument(id)));});
    confirmDialog({
      title:'Eliminar ' + ids.length + (ids.length===1?' CV':' CVs'),
      message:'Se eliminarán definitivamente los CVs seleccionados, sus documentos originales y sus resultados. Esta acción no se puede deshacer.<ul class="cv-delete-confirm-list">' + names.map(function (name) {return '<li>'+name+'</li>';}).join('') + '</ul>',
      confirmLabel:'Eliminar seleccionados',busyLabel:'Eliminando…',
      onConfirm:async function () {
        if (!state.user || state.user.id!==actor || !CvCore.canManageCv(state.user) || state.cv.busy || state.cv.deletingBatch || Object.keys(state.cv.processing).length) return;
        const batch={done:0,total:ids.length};
        state.cv.deletingBatch=batch;
        const current=function () {const me=DB.getSessionUser();return !!me&&me.id===actor&&CvCore.canManageCv(me)&&state.cv.deletingBatch===batch;};
        let deleted=0,pending=0,failed=0,skipped=0,stopCode='';
        const remaining=[];
        const generation=modalGeneration;
        paintCvDeleteSelection();
        try {
          for (const id of ids) {
            if (!current()) return;
            if (!cvCanSelectDelete(DB.getCvDocument(id))) {skipped++;batch.done++;paintCvDeleteSelection();continue;}
            try {
              const result=await DB.deleteCvDocument(id);
              if (!current()) return;
              state.cv.queue=state.cv.queue.filter(function (item) {return item.documentId!==id;});
              state.cv.expanded=CvCore.setCvResultExpanded(state.cv.expanded,id,false);
              if (result && result.pending) pending++; else deleted++;
            } catch (error) {
              if (!current()) return;
              failed++;remaining.push(id);
              const info=CvCore.normalizeCvError(error);
              if (['session_expired','forbidden','rate_limited'].includes(info.code)) stopCode=info.code;
            }
            batch.done++;
            const progress=modalRoot.querySelector('[data-confirm]');
            if (generation===modalGeneration&&progress) setBusy(progress,true,'Eliminando '+batch.done+' de '+batch.total+'…');
            paintCvDeleteSelection();
            if (stopCode) {skipped+=ids.length-batch.done;remaining.push(...ids.slice(batch.done));break;}
          }
          if (!current()) return;
          if (stopCode==='session_expired') {await handleCvSessionExpired();return;}
          try {await DB.loadCvDocuments(true);} catch (error) { /* Keep confirmed results. */ }
          if (!current()) return;
          state.cv.selectedDeleteIds=remaining;
          if(generation===modalGeneration)closeModal();
          const message=deleted+' eliminados · '+pending+' pendientes de eliminación · '+failed+' con error · '+skipped+' sin procesar.';
          setCvNotice(message+(pending?' Completa los pendientes desde Historial.':'')+(stopCode==='rate_limited'?' Reintenta los restantes después de un minuto.':''),failed||skipped?'error':pending?'info':'success');
          toast(message,failed||skipped?'error':pending?'info':'success');
        } finally {
          if(state.cv.deletingBatch===batch){state.cv.deletingBatch=null;render();}
        }
      }
    });
  }

  function focusCvResult(id) {
    state.cv.tab = 'results';
    state.cv.highlight = id;
    state.cv.expanded = CvCore.setCvResultExpanded(state.cv.expanded, id, true);
    render();
    setTimeout(function () {
      const target = document.querySelector('[data-cv-result="' + id + '"]');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  }

  function cvTabsHTML(completedCount, totalCount) {
    const canManage = CvCore.canManageCv(state.user);
    const tab = function (id, label, iconName, count) {
      const active = state.cv.tab === id;
      return '<button type="button" class="cv-tab' + (active ? ' active' : '') + '" id="cv-tab-' + id + '" role="tab" aria-selected="' + (active ? 'true' : 'false') + '" aria-controls="cv-panel-' + id + '" tabindex="' + (active ? '0' : '-1') + '" data-action="cv-tab" data-tab="' + id + '">' +
        icon(iconName, 15) + '<span>' + label + '</span>' +
        (count !== null ? '<span class="count-pill">' + count + '</span>' : '') +
      '</button>';
    };

    return '<div class="cv-tabs" role="tablist" aria-label="Secciones de Resumir CVs">' +
      (canManage ? tab('upload', 'Cargar CVs', 'upload', null) : '') +
      tab('results', 'Resultados', 'sparkles', completedCount) +
      tab('history', 'Historial', 'clock', totalCount) +
    '</div>';
  }

  function cvUploadTab() {
    const queue = state.cv.queue;
    const rejected = state.cv.rejected || [];
    const busy = state.cv.busy;
    const completed = queue.filter(function (item) { return item.status === 'completed'; }).length;
    const settled = queue.filter(function (item) { return item.status === 'completed' || item.status === 'error'; }).length;
    const progressHTML = busy && queue.length
      ? '<div class="cv-batch-progress"><div class="cv-batch-progress-label"><span role="status" aria-live="polite">' + completed + ' de ' + queue.length + ' completados · ' + settled + ' finalizados</span><span class="hint">Hasta 2 simultáneos</span></div>' +
        '<progress aria-label="CV finalizados en el lote" max="' + queue.length + '" value="' + settled + '"></progress></div>'
      : '';

    const dropzone =
      '<div class="cv-dropzone' + (busy ? ' is-disabled' : '') + '" data-cv-dropzone data-action="cv-pick" tabindex="' + (busy ? '-1' : '0') + '" role="button" aria-disabled="' + (busy ? 'true' : 'false') + '" aria-label="Seleccionar archivos PDF o DOCX">' +
        '<span class="cv-dropzone-icon">' + icon('upload', 24) + '</span>' +
        '<strong class="cv-dropzone-default">' + (busy ? 'Procesando el lote…' : 'Arrastra tus CVs aquí') + '</strong>' +
        '<strong class="cv-dropzone-drag" aria-hidden="true">Suelta tus CVs aquí</strong>' +
        '<span>' + (busy ? 'Espera a que termine el lote actual.' : 'o haz clic para seleccionarlos') + '</span>' +
        '<span class="hint">PDF o DOCX · máximo 15 archivos · 10 MB por archivo. Los PDF escaneados se interpretan con visión cuando la IA está habilitada.</span>' +
      '</div>' +
      '<input type="file" id="cv-file-input" data-cv-file-input accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" multiple hidden>';

    const rejectedHTML = rejected.length
      ? '<div class="cv-rejected" role="alert">' +
          '<strong>No se añadieron:</strong>' +
          '<ul>' + rejected.map(function (item) {
            return '<li>' + esc(item.name || 'Archivo') + ' · ' + esc(item.message) + '</li>';
          }).join('') + '</ul>' +
        '</div>'
      : '';

    const list = queue.length
      ? '<div class="cv-file-list">' + queue.map(function (item) {
          const status = cvQueueStatus(item);
          return '<div class="cv-file-row ' + status[1] + '">' +
            '<span class="cv-file-symbol" aria-hidden="true">' + icon(item.status === 'completed' ? 'check' : item.status === 'error' ? 'alert' : 'fileText', 18) + '</span>' +
            '<div class="cv-file-main">' +
              '<strong title="' + esc(item.meta.name) + '">' + esc(item.meta.name) + '</strong>' +
              '<span>' + esc(item.meta.ext.toUpperCase()) + ' · ' + esc(CvCore.fileSizeLabel(item.meta.size)) +
                (item.error ? ' · ' + esc(item.error) : '') +
              '</span>' +
            '</div>' +
            '<span class="cv-status ' + status[1] + '">' + esc(status[0]) + '</span>' +
            (busy ? '' : '<button type="button" class="icon-btn" data-action="cv-remove" data-key="' + esc(item.key) + '" title="Quitar de la lista" aria-label="Quitar de la lista">' + icon('x', 16) + '</button>') +
          '</div>';
        }).join('') + '</div>'
      : '';

    const actions = queue.length
      ? '<div class="cv-upload-actions">' +
          '<button type="button" class="btn btn-primary" data-action="cv-submit"' + (busy ? ' disabled' : '') + '>' +
            icon('upload', 16) + (busy ? ' Procesando…' : ' Subir y procesar') +
          '</button>' +
          '<button type="button" class="btn btn-ghost" data-action="cv-clear"' + (busy ? ' disabled' : '') + '>Quitar de la lista</button>' +
        '</div>'
      : '';

    return '<div class="cv-upload">' +
      dropzone +
      '<p class="cv-help">Se admiten PDF y DOCX. Se rechazan los .doc, los archivos vacíos y los que superan 10 MB. Cada CV se procesa por separado.</p>' +
      rejectedHTML +
      (queue.length
        ? '<div class="cv-queue"><div class="cv-queue-head"><strong>' + queue.length + ' ' + plural(queue.length, 'archivo', 'archivos') + '</strong><span class="hint">Máximo ' + CvCore.MAX_BATCH + '</span></div>' + progressHTML + list + actions + '</div>'
        : '<div class="cv-empty-hint">' + icon('inbox', 18) + '<span>Todavía no has seleccionado ningún CV.</span></div>') +
    '</div>';
  }

  function cvExperienceHTML(item) {
    const company = CvCore.displayText(item && item.company);
    const period = CvCore.displayText(item && item.period);
    const position = CvCore.displayText(item && item.position);
    const responsibilities = CvCore.displayText(item && item.responsibilities);
    const activities = CvCore.displayText(item && item.activities);
    const tools = CvCore.displayList(item && item.tools);
    const head = (company !== CvCore.FALLBACK || period !== CvCore.FALLBACK)
      ? '<div class="cv-exp-head">' +
          (company !== CvCore.FALLBACK ? '<strong>' + esc(company) + '</strong>' : '<span></span>') +
          (period !== CvCore.FALLBACK ? '<span>' + esc(period) + '</span>' : '') +
        '</div>'
      : '';
    const role = position !== CvCore.FALLBACK
      ? '<p class="cv-exp-role">' + esc(position) + '</p>'
      : '';
    const details = [];
    if (responsibilities !== CvCore.FALLBACK) {
      details.push('<p><strong>Responsabilidades:</strong> ' + esc(responsibilities) + '</p>');
    }
    if (activities !== CvCore.FALLBACK) {
      details.push('<p><strong>Actividades:</strong> ' + esc(activities) + '</p>');
    }
    if (tools.length) {
      details.push('<p><strong>Herramientas:</strong> ' + esc(tools.join(', ')) + '</p>');
    }

    const content = head + role + details.join('');
    return content ? '<article class="cv-exp">' + content + '</article>' : '';
  }

  function cvEducationHTML(item) {
    const institution = CvCore.displayText(item && item.institution);
    const period = CvCore.displayText(item && item.period);
    const program = CvCore.displayText(item && item.program);
    const level = CvCore.displayText(item && item.level);
    const head = (institution !== CvCore.FALLBACK || period !== CvCore.FALLBACK)
      ? '<div class="cv-exp-head">' +
          (institution !== CvCore.FALLBACK ? '<strong>' + esc(institution) + '</strong>' : '<span></span>') +
          (period !== CvCore.FALLBACK ? '<span>' + esc(period) + '</span>' : '') +
        '</div>'
      : '';
    const role = program !== CvCore.FALLBACK
      ? '<p class="cv-exp-role">' + esc(program) + '</p>'
      : '';
    const details = level !== CvCore.FALLBACK
      ? '<p><strong>Nivel:</strong> ' + esc(level) + '</p>'
      : '';

    const content = head + role + details;
    return content ? '<article class="cv-edu">' + content + '</article>' : '';
  }

  function cvSkillsHTML(doc) {
    const groups = [
      ['Conocimientos técnicos', 'technical'],
      ['Herramientas y programas', 'tools'],
      ['Habilidades administrativas', 'administrative'],
      ['Conocimientos operativos', 'operational'],
      ['Otros conocimientos', 'other']
    ];
    const skills = doc.skills || {};
    const html = groups.map(function (group) {
      const items = CvCore.displayList(skills[group[1]]);
      if (!items.length) return '';
      return '<div class="cv-skill-group">' +
        '<h4>' + group[0] + '</h4>' +
        '<p>' + esc(items.join(', ')) + '</p>' +
      '</div>';
    }).join('');

    return html
      ? '<div class="cv-skill-groups">' + html + '</div>'
      : '<p class="cv-empty-line">Sin conocimientos identificados.</p>';
  }

  function cvAdditionalHTML(doc) {
    const additional = doc.additional || {};
    const languages = CvCore.displayList(additional.languages);
    const certifications = CvCore.displayList(additional.certifications);
    const courses = CvCore.displayList(additional.courses);
    const notes = CvCore.displayList(additional.notes);
    const availability = CvCore.displayText(additional.availability);
    const rows = [];

    if (languages.length) rows.push('<div><dt>Idiomas</dt><dd>' + esc(languages.join(', ')) + '</dd></div>');
    if (certifications.length) rows.push('<div><dt>Certificaciones</dt><dd>' + esc(certifications.join(', ')) + '</dd></div>');
    if (courses.length) rows.push('<div><dt>Cursos</dt><dd>' + esc(courses.join(', ')) + '</dd></div>');
    if (availability !== CvCore.FALLBACK) rows.push('<div><dt>Disponibilidad</dt><dd>' + esc(availability) + '</dd></div>');
    if (notes.length) rows.push('<div><dt>Información complementaria</dt><dd>' + esc(notes.join(', ')) + '</dd></div>');

    return rows.length
      ? '<dl class="cv-kv">' + rows.join('') + '</dl>'
      : '<p class="cv-empty-line">Sin información adicional.</p>';
  }

  function cvAnalysisStatusBadge(analysis) {
    const status = analysis && analysis.available ? analysis.status : null;
    const label = analysis && analysis.available ? analysis.statusLabel : 'Sin análisis';
    return '<span class="cv-analysis-status ' + esc(CvCore.analysisStatusClass(status)) + '">' +
      esc(label) +
    '</span>';
  }

  function cvAnalysisRefs(refs, emptyText) {
    if (!refs || !refs.length) return emptyText ? '<span class="cv-analysis-muted">' + esc(emptyText) + '</span>' : '';
    return refs.map(function (ref) {
      const label = String(ref.label || ref.id || '');
      const short = label.length > 60 ? label.slice(0, 57).trim() + '…' : label;
      return '<span class="cv-analysis-ref" title="' + esc((ref.id ? ref.id + ' · ' : '') + label) + '" aria-label="' + esc(label + (ref.id ? ' (' + ref.id + ')' : '')) + '">' + esc(short || ref.id || '—') + '</span>';
    }).join(' ');
  }

  function cvAnalysisEvidenceHTML(evidence) {
    if (!evidence.length) return '<p class="cv-analysis-muted">Sin evidencia disponible.</p>';
    return '<div class="cv-analysis-evidence">' +
      '<h5>Evidencias</h5>' +
      evidence.map(function (item) {
        const meta = [];
        if (item.page > 0) meta.push('Página ' + item.page);
        if (item.section) meta.push(item.section);
        return '<figure class="cv-analysis-quote">' +
          '<blockquote>' + esc(item.text) + '</blockquote>' +
          '<figcaption>' + esc(meta.join(' · ') || 'Origen no indicado') + '</figcaption>' +
        '</figure>';
      }).join('') +
    '</div>';
  }

  function cvAnalysisFactHTML(fact) {
    const unit = fact.unitLabel
      ? '<p><strong>Unidad:</strong> ' + esc(fact.unitLabel) +
        (fact.unitReliabilityLabel ? ' · ' + esc(fact.unitReliabilityLabel) : '') + '</p>'
      : '';
    const issues = fact.issues.length
      ? '<p><strong>Incidencias:</strong> ' + esc(fact.issues.map(function (issue) { return issue.label; }).join(', ')) + '</p>'
      : '';
    return '<details class="cv-analysis-fact">' +
      '<summary>' +
        '<span class="cv-analysis-fact-title"><strong>' + esc(fact.fieldLabel) + ':</strong> ' + esc(fact.value) + '</span>' +
        '<span class="cv-analysis-badges">' +
          '<span class="cv-analysis-tag ' + esc(fact.validityClass) + '">' + esc(fact.validityLabel) + '</span>' +
          '<span class="cv-analysis-tag">' + esc(fact.statusLabel) + '</span>' +
        '</span>' +
      '</summary>' +
      '<div class="cv-analysis-fact-body">' +
        unit + issues +
        cvAnalysisEvidenceHTML(fact.evidence) +
      '</div>' +
    '</details>';
  }

  function cvAnalysisFactsHTML(analysis) {
    const count = analysis.categories.reduce(function (total, category) {
      return total + category.facts.length;
    }, 0);
    const body = count
      ? analysis.categories.map(function (category) {
          return '<div class="cv-analysis-category">' +
            '<h4>' + esc(category.label) + ' <span class="count-pill">' + category.facts.length + '</span></h4>' +
            category.facts.map(cvAnalysisFactHTML).join('') +
          '</div>';
        }).join('')
      : '<p class="cv-analysis-muted">No se extrajeron hechos en este análisis.</p>';
    return '<details class="cv-analysis-block">' +
      '<summary><span>Hechos extraídos</span><span class="count-pill">' + count + '</span></summary>' +
      '<div class="cv-analysis-body">' + body + '</div>' +
    '</details>';
  }

  function cvAnalysisUnitsHTML(analysis) {
    const body = analysis.units.length
      ? '<ul class="cv-analysis-units">' + analysis.units.map(function (unit) {
          const pages = unit.pageStart && unit.pageEnd
            ? (unit.pageStart === unit.pageEnd ? 'Página ' + unit.pageStart : 'Páginas ' + unit.pageStart + '–' + unit.pageEnd)
            : 'Páginas no indicadas';
          return '<li>' +
            '<div class="cv-analysis-unit-head"><strong>' + esc(unit.kindLabel) + '</strong>' +
              '<span class="cv-analysis-tag is-reliability-' + esc(unit.reliability) + '">' + esc(unit.reliabilityLabel) + '</span>' +
            '</div>' +
            '<p>' + esc(pages) + ' · ' + unit.blockCount + ' bloques · ' + unit.factCount + ' hechos</p>' +
            '<p class="cv-analysis-meta">Sección: ' + esc(unit.kindLabel) +
              (unit.sectionId ? ' (' + esc(unit.sectionId) + ')' : '') + '</p>' +
          '</li>';
        }).join('') + '</ul>'
      : '<p class="cv-analysis-muted">No hay unidades documentales disponibles.</p>';
    return '<details class="cv-analysis-block">' +
      '<summary><span>Unidades documentales</span><span class="count-pill">' + analysis.units.length + '</span></summary>' +
      '<div class="cv-analysis-body">' + body + '</div>' +
    '</details>';
  }

  function cvAnalysisWarningsHTML(analysis) {
    const body = analysis.warnings.length
      ? analysis.warnings.map(function (warning) {
          return '<article class="cv-analysis-item">' +
            '<div class="cv-analysis-item-head"><strong>' + esc(warning.label) + '</strong>' +
              '<span class="cv-analysis-tag is-severity-' + esc(warning.severity) + '">' + esc(warning.severityLabel) + '</span>' +
            '</div>' +
            '<p>' + esc(warning.message) + '</p>' +
            (warning.factRefs.length ? '<p class="cv-analysis-meta">Hechos: ' + cvAnalysisRefs(warning.factRefs) + '</p>' : '') +
            (warning.unitRefs.length ? '<p class="cv-analysis-meta">Unidades: ' + cvAnalysisRefs(warning.unitRefs) + '</p>' : '') +
          '</article>';
        }).join('')
      : '<p class="cv-analysis-muted">Sin advertencias registradas.</p>';
    return '<details class="cv-analysis-block">' +
      '<summary><span>Advertencias</span><span class="count-pill">' + analysis.warnings.length + '</span></summary>' +
      '<div class="cv-analysis-body">' + body + '</div>' +
    '</details>';
  }

  function cvAnalysisContradictionsHTML(analysis) {
    const body = analysis.contradictions.length
      ? analysis.contradictions.map(function (contradiction) {
          return '<article class="cv-analysis-item">' +
            '<div class="cv-analysis-item-head"><strong>' + esc(contradiction.label) + '</strong>' +
              '<span class="cv-analysis-tag ' + (contradiction.blocking ? 'is-blocking' : '') + '">' + esc(contradiction.blockingLabel) + '</span>' +
            '</div>' +
            '<p>' + esc(contradiction.explanation) + '</p>' +
            (contradiction.fields.length ? '<p class="cv-analysis-meta">Campos: ' + esc(contradiction.fields.join(', ')) + '</p>' : '') +
            (contradiction.factRefs.length ? '<p class="cv-analysis-meta">Hechos: ' + cvAnalysisRefs(contradiction.factRefs) + '</p>' : '') +
            (contradiction.unitRefs.length ? '<p class="cv-analysis-meta">Unidades: ' + cvAnalysisRefs(contradiction.unitRefs) + '</p>' : '') +
          '</article>';
        }).join('')
      : '<p class="cv-analysis-muted">Sin contradicciones registradas.</p>';
    return '<details class="cv-analysis-block">' +
      '<summary><span>Contradicciones</span><span class="count-pill">' + analysis.contradictions.length + '</span></summary>' +
      '<div class="cv-analysis-body">' + body + '</div>' +
    '</details>';
  }

  function cvProfessionalSummaryHTML(analysis, doc) {
    const professional = analysis && analysis.professionalSummary;
    if (!professional) return '';
    const sections = Array.isArray(professional.sections) ? professional.sections : [];
    const byKind = {};
    sections.forEach(function (section) {
      if (section.kind !== 'missing_information') byKind[section.kind] = section;
    });

    function paragraph(kinds, className) {
      const statements = [];
      kinds.forEach(function (kind) {
        const section = byKind[kind];
        if (!section || !Array.isArray(section.statements)) return;
        section.statements.forEach(function (statement) {
          if (statement && statement.text) statements.push(esc(statement.text));
        });
      });
      return statements.length
        ? '<p class="cv-summary-paragraph' + (className ? ' ' + className : '') + '">' + statements.join(' ') + '</p>'
        : '';
    }

    const narrative = [
      paragraph(['profile', 'experience'], 'is-intro'),
      paragraph(['education', 'skills'], 'is-experience'),
      paragraph(['certifications_languages', 'additional'], 'is-competencies')
    ].join('');
    const profile = doc ? CvCore.normalizeProfile(doc) : null;
    const candidateName = profile && profile.available && profile.candidate.full_name
      ? profile.candidate.full_name
      : (doc && (doc.candidateName || doc.candidate_name) || '');
    const candidate = candidateName
      ? '<p class="cv-summary-candidate"><strong>Candidato:</strong> ' + esc(candidateName) + '</p>'
      : '';
    return '<div class="cv-summary cv-professional-summary">' +
      candidate +
      (narrative || '<p class="cv-analysis-muted">No fue posible construir un resumen con la información extraída del documento.</p>') +
    '</div>';
  }

  function cvAssistantIntent(message) {
    const text = String(message || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[¿?¡!.,;:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (
      /\b(revisa|revisar|analiza|analizar|resume|resumir|muestra|mostrar|genera|generar)\b/.test(text) &&
      /\b(cv|curriculum|curriculum vitae|resumen ejecutivo)\b/.test(text)
    ) return 'review';
    if (/aspectos por validar|aspectos debo validar|informacion faltante|informacion que falta|pendientes por validar/.test(text)) {
      return 'missing';
    }
    if (/experiencia laboral|trayectoria laboral/.test(text)) return 'experience';
    if (/formacion academica|estudios academicos/.test(text)) return 'education';
    if (/habilidades|competencias profesionales|conocimientos tecnicos/.test(text)) return 'skills';
    return null;
  }

  function appendCvAssistantMessage(container, role, content, html) {
    if (!container) return;
    const message = document.createElement('div');
    message.className = 'cv-agent-message cv-agent-message-' + role;
    const body = document.createElement('div');
    body.className = 'cv-agent-message-body';
    if (html) body.innerHTML = content;
    else body.textContent = content;
    message.appendChild(body);
    container.appendChild(message);
    container.scrollTop = container.scrollHeight;
  }

  function cvAssistantSectionHTML(analysis, kinds, emptyMessage) {
    const professional = analysis && analysis.professionalSummary;
    const sections = professional && Array.isArray(professional.sections)
      ? professional.sections
      : [];
    const statements = [];
    sections.forEach(function (section) {
      if (kinds.indexOf(section.kind) === -1 || !Array.isArray(section.statements)) return;
      section.statements.forEach(function (statement) {
        if (statement && statement.text) statements.push(esc(statement.text));
      });
    });
    return statements.length
      ? '<p>' + statements.join(' ') + '</p>'
      : (emptyMessage ? '<p>' + esc(emptyMessage) + '</p>' : '');
  }

  // Compatibility for stale navigation actions: display persisted analysis only.
  function openCvAssistantModal(doc) {
    if (!doc || !doc.id || !CvCore.canAccessCv(state.user)) return;
    const profile = CvCore.normalizeProfile(doc);
    const summary = (profile.available && profile.summary) || doc.summary || '';
    openModal(
      '<div class="modal-head"><div><h2>Resumen ejecutivo</h2><p class="modal-sub">' + esc(CvCore.resultTitle(doc)) + '</p></div>' +
      '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button></div>' +
      '<div class="modal-body"><div class="cv-summary">' + (summary ? RichText.renderCvSummary(summary) : '<p>Sin resumen disponible.</p>') +
      '</div><p class="cv-analysis-muted">Análisis guardado. No admite consultas adicionales a la IA.</p></div>',
      { wide: true }
    );
  }

  function cvAssistantErrorMessage(error) {
    const info = CvCore.normalizeCvError(error);
    const code = error && error.code ? String(error.code) : info.code;
    const messages = {
      ai_disabled: 'El asistente de IA está deshabilitado en este momento. El CV se conserva y no se envió a ningún proveedor de IA.',
      processing_paused: 'El procesamiento de CV está pausado temporalmente. El documento se conserva sin cambios.',
      provider_unsupported: 'El proveedor de IA configurado no es compatible con el chat de CV.',
      chat_not_initialized: 'No se ha iniciado una conversación para este currículum. Cierra y vuelve a abrir el asistente.',
      chat_conflict: 'La conversación recibió otro mensaje al mismo tiempo. Actualiza el chat e inténtalo de nuevo.',
      document_processing: 'Este CV ya está siendo procesado. Espera a que termine antes de iniciar el chat.',
      extract_failed: 'No fue posible interpretar el documento. Revisa que el PDF o DOCX esté completo y sea legible.',
      ai_request_failed: 'El proveedor de IA no pudo completar la respuesta. El historial anterior se conserva.',
      ai_incomplete: 'La respuesta quedó incompleta. Puedes volver a intentarlo.',
      ai_invalid_output: 'La respuesta no cumplió el formato esperado. Inténtalo de nuevo.',
      rate_limited: 'Se alcanzó el límite temporal de mensajes. Espera un momento e inténtalo de nuevo.',
      forbidden: 'Tu cuenta no tiene permisos para consultar esta conversación.',
      session_expired: 'Tu sesión expiró. Inicia sesión nuevamente.',
      file_too_large: 'El documento supera el tamaño permitido para procesarlo.'
    };
    return messages[code] || info.message || 'No fue posible completar la operación del asistente.';
  }

  function cvAssistantProfileResponse(profile, intent) {
    if (!profile || !profile.available) return '';
    if (intent === 'experience') {
      const entries = Array.isArray(profile.experience) ? profile.experience : [];
      if (!entries.length) return '';
      return entries.map(function (item) {
        const role = [item.position, item.company].filter(Boolean).join(' en ');
        const period = item.period ? ' (' + esc(item.period) + ')' : '';
        const details = []
          .concat(item.responsibilities || [], item.activities || [], item.tools || [])
          .map(function (value) { return String(value || '').trim(); })
          .filter(function (value, index, values) { return value && values.indexOf(value) === index; });
        return '<p>' + esc(role || 'Experiencia documentada') + period +
          (details.length ? ': ' + esc(details.join('; ')) + '.' : '.') + '</p>';
      }).join('');
    }
    if (intent === 'education') {
      const entries = Array.isArray(profile.education) ? profile.education : [];
      if (!entries.length) return '';
      return entries.map(function (item) {
        const program = item.program || item.level || 'Formación académica';
        const label = item.institution ? program + ' en ' + item.institution : program;
        const details = [];
        if (item.period) details.push('periodo: ' + item.period);
        if (item.status) details.push('estado indicado: ' + item.status);
        return '<p>Se registra ' + esc(label) +
          (details.length ? ' (' + esc(details.join('; ')) + ')' : '') + '.</p>';
      }).join('');
    }
    if (intent === 'skills') {
      const skills = profile.skills || {};
      const values = []
        .concat(skills.technical || [], skills.professional || [], skills.tools || [])
        .map(function (value) { return String(value || '').trim(); })
        .filter(function (value, index, list) { return value && list.indexOf(value) === index; });
      const languages = (profile.languages || []).map(function (item) {
        return item.name ? item.name + (item.level ? ' (' + item.level + ')' : '') : '';
      }).filter(Boolean);
      const credentials = []
        .concat(profile.certifications || [], profile.courses || [])
        .map(function (item) { return item.name || ''; })
        .filter(Boolean);
      const all = values.concat(languages, credentials).filter(function (value, index, list) {
        return value && list.indexOf(value) === index;
      });
      return all.length
        ? '<p>El currículum declara competencias, conocimientos e información complementaria en ' + esc(all.join(', ')) + '.</p>'
        : '';
    }
    return '';
  }

  function cvAssistantStoredSummaryHTML(doc, profile, analysis) {
    const summary = profile && profile.available ? profile.summary : (doc && doc.summary);
    if (summary) {
      return '<div class="cv-summary">' + CvCore.summaryParagraphs(summary).map(function (paragraph) {
        return '<p>' + esc(paragraph) + '</p>';
      }).join('') + '</div>';
    }
    return cvProfessionalSummaryHTML(analysis, doc);
  }

  function cvAssistantMissingHTML(doc, profile, analysis) {
    const structured = cvAssistantSectionHTML(analysis, ['missing_information'], '');
    if (structured) return structured;
    const summary = profile && profile.available ? profile.summary : (doc && doc.summary);
    const pending = summary
      ? CvCore.summaryParagraphs(summary).filter(function (paragraph) {
          return /validar|pendiente|no se especifica|no se documenta|no permite confirmar|conviene confirmar|sin información verificable/i.test(paragraph);
        })
      : [];
    return pending.length
      ? '<p>' + pending.map(esc).join(' ') + '</p>'
      : '<p>El resumen guardado no registra observaciones específicas de validación. Contrasta los datos y periodos con el documento original antes de tomar decisiones.</p>';
  }

  function cvAnalysisSummaryHTML(analysis) {
    const summary = analysis.summary;
    if (!summary) {
      return '<details class="cv-analysis-block">' +
        '<summary><span>Resumen seguro</span><span class="count-pill">0</span></summary>' +
        '<div class="cv-analysis-body"><p class="cv-analysis-muted">Sin resumen seguro disponible.</p></div>' +
      '</details>';
    }
    const statements = summary.sections.length
      ? summary.sections.map(function (section) {
          return '<div class="cv-analysis-summary-section">' +
            '<h4>' + esc(section.heading || section.label) + '</h4>' +
            section.statements.map(function (statement) {
              return '<p>' + esc(statement.text) +
                (statement.factRefs.length ? ' ' + cvAnalysisRefs(statement.factRefs) : '') +
              '</p>';
            }).join('') +
          '</div>';
        }).join('')
      : '<p class="cv-analysis-muted">Sin afirmaciones en el resumen seguro.</p>';
    return '<details class="cv-analysis-block" open>' +
      '<summary><span>Resumen seguro</span><span class="count-pill">' + summary.sections.length + '</span></summary>' +
      '<div class="cv-analysis-body">' +
        '<p class="cv-analysis-meta">Estado: ' + esc(summary.statusLabel) + '</p>' +
        statements +
        (summary.factRefs.length
          ? '<p class="cv-analysis-meta">Hechos incluidos en el resumen: ' + cvAnalysisRefs(summary.factRefs) + '</p>'
          : '') +
        (summary.excludedRefs.length
          ? '<p class="cv-analysis-meta">Hechos excluidos: ' + cvAnalysisRefs(summary.excludedRefs) + '</p>'
          : '') +
      '</div>' +
    '</details>';
  }

  function cvAnalysisHTML(doc, analysis) {
    analysis = analysis || CvCore.normalizeAnalysis(doc);
    if (!analysis.available) {
      const messages = {
        missing: 'Este documento no tiene trazabilidad de análisis guardada.',
        unsupported: 'La versión del análisis no es compatible con esta interfaz.',
        invalid: 'El análisis guardado no tiene un formato válido.'
      };
      return '<section class="cv-section cv-analysis">' +
        '<div class="cv-analysis-head"><div><h3>Análisis del CV</h3>' +
          '<p class="cv-analysis-muted">Estado del análisis separado del estado operativo del documento.</p>' +
        '</div>' + cvAnalysisStatusBadge(analysis) + '</div>' +
        '<p class="cv-analysis-empty">' + esc(messages[analysis.reason] || messages.missing) + '</p>' +
      '</section>';
    }

    return '<section class="cv-section cv-analysis">' +
      '<div class="cv-analysis-head"><div><h3>Análisis del CV</h3>' +
        '<p class="cv-analysis-muted">Resultado persistido. No es una evaluación definitiva de la persona candidata.</p>' +
      '</div>' + cvAnalysisStatusBadge(analysis) + '</div>' +
      '<div class="cv-analysis-counts">' +
        '<div><span>Hechos</span><strong>' + analysis.counts.facts + '</strong></div>' +
        '<div><span>Válidos</span><strong>' + analysis.counts.valid + '</strong></div>' +
        '<div><span>Ambiguos</span><strong>' + analysis.counts.ambiguous + '</strong></div>' +
        '<div><span>Rechazados o excluidos</span><strong>' + analysis.counts.rejected + '</strong></div>' +
        '<div><span>Advertencias</span><strong>' + analysis.counts.warnings + '</strong></div>' +
        '<div><span>Contradicciones</span><strong>' + analysis.counts.contradictions + '</strong></div>' +
      '</div>' +
      cvAnalysisFactsHTML(analysis) +
      cvAnalysisUnitsHTML(analysis) +
      cvAnalysisWarningsHTML(analysis) +
      cvAnalysisContradictionsHTML(analysis) +
      cvAnalysisSummaryHTML(analysis) +
    '</section>';
  }

  function cvProfileText(value) {
    return value === null || value === undefined ? '' : String(value).trim();
  }

  function cvProfileContactHTML(profile) {
    const candidate = profile.candidate || {};
    const rows = [];
    if (cvProfileText(candidate.email)) rows.push('<div><dt>Correo</dt><dd>' + esc(candidate.email) + '</dd></div>');
    if (cvProfileText(candidate.phone)) rows.push('<div><dt>Teléfono</dt><dd>' + esc(candidate.phone) + '</dd></div>');
    if (cvProfileText(candidate.location)) rows.push('<div><dt>Ubicación</dt><dd>' + esc(candidate.location) + '</dd></div>');
    if (candidate.age !== null && candidate.age !== undefined) {
      rows.push('<div><dt>Edad</dt><dd>' + esc(String(candidate.age)) + '</dd></div>');
    }
    return rows.length ? '<dl class="cv-kv">' + rows.join('') + '</dl>' : '';
  }

  function cvProfileExperienceHTML(item) {
    const company = cvProfileText(item && item.company);
    const position = cvProfileText(item && item.position);
    const type = cvProfileText(item && item.typeLabel);
    const period = cvProfileText(item && item.period);
    const head = (company || period)
      ? '<div class="cv-exp-head">' +
          (company ? '<strong>' + esc(company) + '</strong>' : '<span></span>') +
          (period ? '<span>' + esc(period) + '</span>' : '') +
        '</div>'
      : '';
    const roleParts = [];
    if (position) roleParts.push(position);
    if (type) roleParts.push(type);
    const role = roleParts.length
      ? '<p class="cv-exp-role">' + esc(roleParts.join(' · ')) + '</p>'
      : '';
    const details = [];
    if (item.responsibilities && item.responsibilities.length) {
      details.push('<p><strong>Responsabilidades:</strong> ' + esc(item.responsibilities.join('; ')) + '</p>');
    }
    if (item.activities && item.activities.length) {
      details.push('<p><strong>Actividades:</strong> ' + esc(item.activities.join('; ')) + '</p>');
    }
    if (item.tools && item.tools.length) {
      details.push('<p><strong>Herramientas:</strong> ' + esc(item.tools.join(', ')) + '</p>');
    }
    const content = head + role + details.join('');
    return content ? '<article class="cv-exp">' + content + '</article>' : '';
  }

  function cvProfileEducationHTML(item) {
    const institution = cvProfileText(item && item.institution);
    const program = cvProfileText(item && item.program);
    const level = cvProfileText(item && item.level);
    const period = cvProfileText(item && item.period);
    const status = cvProfileText(item && item.status);
    const head = (institution || period)
      ? '<div class="cv-exp-head">' +
          (institution ? '<strong>' + esc(institution) + '</strong>' : '<span></span>') +
          (period ? '<span>' + esc(period) + '</span>' : '') +
        '</div>'
      : '';
    const role = program ? '<p class="cv-exp-role">' + esc(program) + '</p>' : '';
    const details = [];
    if (level) details.push('<p><strong>Nivel:</strong> ' + esc(level) + '</p>');
    if (status) details.push('<p><strong>Estado:</strong> ' + esc(status) + '</p>');
    const content = head + role + details.join('');
    return content ? '<article class="cv-edu">' + content + '</article>' : '';
  }

  function cvProfileSkillsHTML(profile) {
    const groups = [
      ['Conocimientos técnicos', profile.skills.technical],
      ['Habilidades profesionales', profile.skills.professional],
      ['Herramientas y programas', profile.skills.tools]
    ];
    const html = groups.map(function (group) {
      if (!group[1] || !group[1].length) return '';
      return '<div class="cv-skill-group">' +
        '<h4>' + esc(group[0]) + '</h4>' +
        '<p>' + esc(group[1].join(', ')) + '</p>' +
      '</div>';
    }).join('');
    return html
      ? '<div class="cv-skill-groups">' + html + '</div>'
      : '<p class="cv-empty-line">Sin habilidades identificadas.</p>';
  }

  function cvProfileLanguagesHTML(profile) {
    if (!profile.languages.length) return '<p class="cv-empty-line">Sin idiomas identificados.</p>';
    return '<dl class="cv-kv">' + profile.languages.map(function (item) {
      return '<div><dt>' + esc(item.name) + '</dt><dd>' + esc(item.level || '—') + '</dd></div>';
    }).join('') + '</dl>';
  }

  function cvProfileEntriesHTML(entries) {
    return '<div class="cv-profile-entries">' + entries.map(function (item) {
      const parts = [];
      if (item.institution) parts.push(item.institution);
      if (item.date) parts.push(item.date);
      return '<p><strong>' + esc(item.name) + '</strong>' +
        (parts.length ? ' · ' + esc(parts.join(' · ')) : '') +
      '</p>';
    }).join('') + '</div>';
  }

  function cvProfileCertificationsHTML(profile) {
    const certs = profile.certifications.length
      ? cvProfileEntriesHTML(profile.certifications)
      : '<p class="cv-empty-line">Sin certificaciones identificadas.</p>';
    const courses = profile.courses.length
      ? cvProfileEntriesHTML(profile.courses)
      : '<p class="cv-empty-line">Sin cursos identificados.</p>';
    return '<h4>Certificaciones</h4>' + certs + '<h4>Cursos</h4>' + courses;
  }

  function cvProfileAdditionalHTML(profile) {
    const additional = profile.additional;
    const rows = [];
    if (additional.availability) rows.push('<div><dt>Disponibilidad</dt><dd>' + esc(additional.availability) + '</dd></div>');
    if (additional.mobility) rows.push('<div><dt>Movilidad</dt><dd>' + esc(additional.mobility) + '</dd></div>');
    if (additional.driver_license) rows.push('<div><dt>Licencia de conducir</dt><dd>' + esc(additional.driver_license) + '</dd></div>');
    if (additional.salary_expectation) rows.push('<div><dt>Expectativa salarial</dt><dd>' + esc(additional.salary_expectation) + '</dd></div>');
    if (additional.achievements.length) rows.push('<div><dt>Logros</dt><dd>' + esc(additional.achievements.join('; ')) + '</dd></div>');
    return rows.length
      ? '<dl class="cv-kv">' + rows.join('') + '</dl>'
      : '<p class="cv-empty-line">Sin información laboral adicional.</p>';
  }

  function cvProfileSectionsHTML(doc, profile, analysis) {
    const contact = cvProfileContactHTML(profile);
    const hasManualSummary = !!(doc && doc.profileOverrides &&
      Object.prototype.hasOwnProperty.call(doc.profileOverrides, 'summary'));
    const professionalSummary = !hasManualSummary && analysis && analysis.available && analysis.professionalSummary
      ? cvProfessionalSummaryHTML(analysis, doc)
      : '';
    const summary = professionalSummary || (profile.summary
      ? RichText.renderCvSummary(profile.summary)
      : '<p class="cv-empty-line">Sin resumen disponible.</p>');
    const summaryContent = professionalSummary
      ? summary
      : '<div class="cv-summary">' + summary + '</div>';
    // La ficha nueva prioriza exclusivamente el resumen ejecutivo.
    // El perfil estructurado se conserva para edición, historial y compatibilidad,
    // pero no se presenta como un informe curricular de secciones vacías.
    return '<section class="cv-section"><h3>Resumen ejecutivo para Recursos Humanos</h3>' +
      summaryContent + '</section>';
  }

  function openCvProfileEditModal(doc) {
    if (!CvCore.canManageCv(state.user)) { toast(CvCore.errorMessage('profile_forbidden'), 'error'); return; }
    if (!doc || !doc.candidateId || doc.isCurrent !== true) { toast(CvCore.errorMessage('profile_not_found'), 'error'); return; }
    const profile = CvCore.normalizeProfile(doc);
    if (!profile.available) { toast('Este CV no tiene un perfil editable.', 'info'); return; }
    const currentName = String((profile.candidate && profile.candidate.full_name) || doc.candidateName || doc.candidate_name || '').trim();
    openModal(
      '<div class="modal-head">' +
        '<div><h2>Editar nombre del candidato</h2><p class="modal-sub">' + esc(CvCore.resultTitle(doc)) + '</p></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
      '</div>' +
      '<form data-form="cv-profile-name" data-id="' + esc(doc.id) + '" novalidate>' +
        '<div class="modal-body">' +
          '<p class="cv-edit-intro">Solo puedes modificar el nombre del candidato. El CV y el análisis original se conservan sin cambios.</p>' +
          fieldHTML({ label: 'Nombre del candidato', name: 'name', value: currentName, required: true, maxlength: 200 }) +
          formErrorHTML() +
        '</div>' +
        '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-action="close-modal">Cancelar</button>' +
          '<button type="submit" class="btn btn-primary">Guardar nombre</button></div>' +
      '</form>', { className: 'cv-profile-modal' }
    );
  }

  async function handleCvProfileNameForm(form) {
    if (!CvCore.canManageCv(state.user)) { showFormError(form, CvCore.errorMessage('profile_forbidden')); return; }
    const doc = DB.getCvDocument(form.dataset.id);
    if (!doc || !doc.candidateId || doc.isCurrent !== true) { showFormError(form, CvCore.errorMessage('profile_not_found')); return; }
    const name = String(new FormData(form).get('name') || '').trim();
    if (!name || name.length > 200) { showFormError(form, 'Escribe un nombre válido de máximo 200 caracteres.'); return; }
    const overrides = Object.assign({}, doc.profileOverrides || {});
    overrides['candidate.full_name'] = name;
    const button = form.querySelector('button[type="submit"]');
    setBusy(button, true, 'Guardando...');
    try {
      await DB.saveCvProfileOverrides(doc.candidateId, overrides);
      await DB.reloadCvDocument(doc.id);
      closeModal();
      state.cv.expanded = CvCore.setCvResultExpanded(state.cv.expanded, doc.id, true);
      setCvNotice('Nombre del candidato actualizado. El análisis original se conserva.', 'success');
      toast('Nombre actualizado');
      render();
    } catch (error) {
      setBusy(button, false);
      const info = CvCore.normalizeCvError(error);
      if (info.code === 'session_expired') { handleCvSessionExpired(); return; }
      showFormError(form, info.message);
    }
  }

  function cvLegacySectionsHTML(doc, analysis) {
    const professionalSummary = analysis && analysis.available && analysis.professionalSummary
      ? cvProfessionalSummaryHTML(analysis, doc)
      : '';
    const summary = professionalSummary || RichText.renderCvSummary(doc.summary);
    const summaryContent = professionalSummary
      ? summary
      : '<div class="cv-summary">' + summary + '</div>';
    // Los documentos sin perfil normalizado también muestran solo el resumen.
    return '<section class="cv-section"><h3>Resumen ejecutivo para Recursos Humanos</h3>' +
      summaryContent + '</section>';
  }

  function cvResultCard(doc) {
    const title = CvCore.resultTitle(doc);
    const expanded = CvCore.isCvResultExpanded(state.cv.expanded, doc.id);
    const role = CvCore.cvResultRole(doc);
    const analysis = CvCore.normalizeAnalysis(doc);
    const profile = CvCore.normalizeProfile(doc);
    const canManage = CvCore.canManageCv(state.user);
    const candidates = DB.getCvCandidates();
    const activeReplacement = CvCore.hasActiveCvReplacement(DB.getCvDocuments(), doc.candidateId, doc.id);
    const docCandidate = candidates.filter(function (candidate) { return candidate.id === doc.candidateId; })[0] || null;
    const lineage = doc.candidateId
      ? CvCore.collectCvMergeLineage(doc.candidateId, candidates, state.cv.merges || [])
      : { ok: true };
    const chainInconsistent = !lineage.ok;
    const canEditProfile = CvCore.canEditCvProfile(state.user, doc, docCandidate) &&
      profile.available && !chainInconsistent;
    const chainWarning = chainInconsistent
      ? '<p class="cv-history-warning" role="alert">' + icon('alert', 14) + ' La ficha presenta una inconsistencia y la edición del perfil está bloqueada hasta revisarla.</p>'
      : '';
    const hasProfileOverrides = CvCore.profileOverrideCount(doc.profileOverrides) > 0;
    const bodyId = 'cv-result-body-' + doc.id;
    const editedNote = profile.available && hasProfileOverrides
      ? '<p class="cv-profile-edited-note">' + icon('info', 14) + ' Esta ficha incluye ajustes manuales de Recursos Humanos. El análisis original se conserva.</p>'
      : '';
    const sections = profile.available
      ? editedNote + cvProfileSectionsHTML(doc, profile, analysis)
      : cvLegacySectionsHTML(doc, analysis);
    const analysisDetails = doc.promptVersion === 'cv-narrative-v1'
      ? '<p class="cv-analysis-muted" role="note">Resumen narrativo generado por IA. Requiere revisión de Recursos Humanos contra el CV original; no incluye validación detallada de hechos.</p>'
      : analysis.available ? cvAnalysisHTML(doc, analysis) : '';

    return '<article class="card cv-result' + (state.cv.highlight === doc.id ? ' is-highlight' : '') + '" data-cv-result="' + esc(doc.id) + '">' +
      '<div class="cv-result-head">' +
        '<div class="cv-result-identity">' +
        (cvCanSelectDelete(doc) ? '<label class="cv-delete-check" title="Seleccionar CV"><input type="checkbox" data-cv-delete-select value="' + esc(doc.id) + '" aria-label="Seleccionar ' + esc(title) + '"' + (state.cv.selectedDeleteIds.includes(doc.id)?' checked':'') + ((state.cv.deletingBatch||state.cv.busy)?' disabled':'') + '></label>' : '') +
        '<div class="cv-result-title">' +
          '<h2>' + esc(title) + '</h2>' +
          '<p class="cv-result-meta">' + esc(doc.fileName || 'Archivo') + ' · ' + esc(formatDateShort(doc.processedAt || doc.createdAt)) + '</p>' +
          (role ? '<p class="cv-result-role">' + esc(role) + '</p>' : '') +
        '</div></div>' +
        '<div class="cv-result-head-actions">' +
          cvStatusChip(doc.status) +
          (analysis.available ? cvAnalysisStatusBadge(analysis) : '') +
          '<button type="button" class="btn btn-ghost btn-sm cv-result-toggle" data-action="cv-result-toggle" data-id="' + esc(doc.id) + '" aria-expanded="' + (expanded ? 'true' : 'false') + '" aria-controls="' + esc(bodyId) + '">' +
            icon(expanded ? 'eyeOff' : 'eye', 15) + (expanded ? ' Ocultar ficha' : ' Ver ficha') +
          '</button>' +
        '</div>' +
      '</div>' +
      '<div class="cv-result-body" id="' + esc(bodyId) + '"' + (expanded ? '' : ' hidden') + '>' +
        sections + analysisDetails +
      '</div>' +
      '<div class="cv-result-foot">' +
        cvFilterSelectHTML(doc) +
        chainWarning +
        (canEditProfile
          ? '<button type="button" class="btn btn-ghost btn-sm" data-action="cv-edit-profile" data-id="' + esc(doc.id) + '">' + icon('edit', 15) + ' Editar perfil</button>'
          : '') +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="cv-download" data-id="' + esc(doc.id) + '">' + icon('download', 15) + ' Descargar original</button>' +
        (canManage && !activeReplacement
          ? '<button type="button" class="btn btn-ghost btn-sm btn-danger-text" data-action="cv-delete" data-id="' + esc(doc.id) + '">' + icon('trash', 15) + ' Eliminar</button>'
          : '') +
      '</div>' +
    '</article>';
  }

  function cvFilterModal(filter) {
    const editing = !!(filter && filter.id);
    openModal(
      '<div class="modal-head"><div><h2>' + (editing ? 'Renombrar filtro' : 'Crear filtro') + '</h2><p class="modal-sub">Los filtros se comparten entre todas las personas de Recursos Humanos.</p></div>' +
      '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button></div>' +
      '<form data-form="cv-filter" data-id="' + (editing ? esc(filter.id) : '') + '" novalidate><div class="modal-body">' +
      fieldHTML({ label: 'Nombre del filtro', name: 'name', value: editing ? filter.name : '', required: true, maxlength: 60 }) +
      '<p class="field-help">Ejemplos: Supervisor, Ayudante general o Sistemas.</p>' + formErrorHTML() +
      '</div><div class="modal-foot"><button type="button" class="btn btn-ghost" data-action="close-modal">Cancelar</button>' +
      '<button type="submit" class="btn btn-primary">' + (editing ? 'Guardar nombre' : 'Crear filtro') + '</button></div></form>'
    );
  }

  async function handleCvFilterForm(form) {
    const name = String(new FormData(form).get('name') || '').trim();
    if (!name || name.length > 60) { showFormError(form, 'Escribe un nombre de entre 1 y 60 caracteres.'); return; }
    try {
      if (form.dataset.id) await DB.updateCvFilter(form.dataset.id, name);
      else await DB.createCvFilter(name);
      await DB.loadCvDocuments(true);
      state.cv.selectedFilterId = form.dataset.id || 'all';
      closeModal();
      toast(form.dataset.id ? 'Filtro actualizado.' : 'Filtro creado.');
      render();
    } catch (error) {
      showFormError(form, error && error.code === 'cv_filter_exists' ? 'Ya existe un filtro con ese nombre.' : (error.message || 'No se pudo guardar el filtro.'));
    }
  }

  function askDeleteCvFilter(filter) {
    if (!filter || !filter.id) return;
    confirmDialog({
      title: 'Eliminar filtro',
      message: 'Se eliminará <strong>«' + esc(filter.name) + '»</strong>. Sus candidatos volverán a <strong>Sin clasificar</strong>; sus CV y conversaciones se conservarán.',
      confirmLabel: 'Eliminar filtro', busyLabel: 'Eliminando…',
      onConfirm: async function () {
        try {
          await DB.deleteCvFilter(filter.id);
          await DB.loadCvDocuments(true);
          if (state.cv.selectedFilterId === filter.id) state.cv.selectedFilterId = 'all';
          closeModal(); toast('Filtro eliminado. Los candidatos siguen en el historial.', 'success'); render();
        } catch (error) { closeModal(); handleCvError(error); }
      }
    });
  }

  function cvFilterSelectHTML(doc) {
    if (!DB.getCvFiltersAvailable() || !doc || !doc.candidateId) return '';
    const candidate = DB.getCvCandidates().find(function (item) { return item.id === doc.candidateId; });
    if (!candidate) return '';
    return '<label class="cv-candidate-filter"><span>Clasificación</span><select data-cv-candidate-filter data-candidate-id="' + esc(doc.candidateId) + '">' +
      '<option value=""' + (!candidate.filterId ? ' selected' : '') + '>Sin clasificar</option>' +
      DB.getCvFilters().map(function (filter) {
        return '<option value="' + esc(filter.id) + '"' + (candidate.filterId === filter.id ? ' selected' : '') + '>' + esc(filter.name) + '</option>';
      }).join('') + '</select></label>';
  }

  function cvFilterBarHTML(completed) {
    const filters = DB.getCvFilters();
    const candidates = DB.getCvCandidates();
    function countFor(filterId) {
      return completed.filter(function (doc) {
        const candidate = candidates.find(function (item) { return item.id === doc.candidateId; });
        return filterId === 'unassigned' ? !candidate || !candidate.filterId : candidate && candidate.filterId === filterId;
      }).length;
    }
    function button(id, label, count) {
      const active = state.cv.selectedFilterId === id;
      return '<button type="button" class="cv-filter-chip' + (active ? ' is-active' : '') + '" data-action="cv-filter-select" data-filter-id="' + esc(id) + '" aria-pressed="' + (active ? 'true' : 'false') + '">' + esc(label) + '<span>' + count + '</span></button>';
    }
    const manage = filters.map(function (filter) {
      return '<div class="cv-filter-manage-item"><span>' + esc(filter.name) + '</span>' +
        '<button type="button" class="icon-btn" data-action="cv-filter-edit" data-id="' + esc(filter.id) + '" aria-label="Renombrar ' + esc(filter.name) + '" title="Renombrar">' + icon('edit', 14) + '</button>' +
        '<button type="button" class="icon-btn" data-action="cv-filter-delete" data-id="' + esc(filter.id) + '" aria-label="Eliminar ' + esc(filter.name) + '" title="Eliminar">' + icon('trash', 14) + '</button></div>';
    }).join('');
    return '<section class="cv-filter-panel"><div class="cv-filter-panel-head"><div><h3>Filtros de candidatos</h3><p>Una persona solo puede estar en un filtro a la vez.</p></div>' +
      '<button type="button" class="btn btn-primary btn-sm" data-action="cv-filter-new">' + icon('plus', 15) + ' Crear filtro</button></div>' +
      '<div class="cv-filter-chips">' + button('all', 'Todos', completed.length) + button('unassigned', 'Sin clasificar', countFor('unassigned')) +
      filters.map(function (filter) { return button(filter.id, filter.name, countFor(filter.id)); }).join('') + '</div>' +
      (manage ? '<div class="cv-filter-manage">' + manage + '</div>' : '') + '</section>';
  }

  function cvResultsTab(completed) {
    const canManage = CvCore.canManageCv(state.user);
    const candidates = DB.getCvCandidates();
    const selected = state.cv.selectedFilterId;
    const visible = selected === 'all' ? completed : completed.filter(function (doc) {
      const candidate = candidates.find(function (item) { return item.id === doc.candidateId; });
      return selected === 'unassigned' ? !candidate || !candidate.filterId : candidate && candidate.filterId === selected;
    });
    const filterPanel = CvCore.canAccessCv(state.user) && DB.getCvFiltersAvailable() ? cvFilterBarHTML(completed) : '';
    if (!completed.length) {
      return '<div class="card">' + emptyState({
        iconName: 'sparkles',
        title: 'Aún no hay resultados',
        text: 'Cuando un CV termine de procesarse aparecerá aquí con su ficha profesional.',
        action: canManage ? '<button type="button" class="btn btn-primary" data-action="cv-tab" data-tab="upload">' + icon('upload', 16) + ' Cargar CVs</button>' : ''
      }) + '</div>' + filterPanel;
    }
    if (!visible.length) return filterPanel + '<div class="card">' + emptyState({ iconName: 'filter', title: 'No hay candidatos en este filtro', text: 'Asigna candidatos desde sus fichas o selecciona otra categoría.' }) + '</div>';
    const eligible=visible.filter(cvCanSelectDelete).map(function (doc) {return doc.id;});
    state.cv.selectedDeleteIds=state.cv.selectedDeleteIds.filter(function (id) {return eligible.includes(id);});
    const selectedCount=state.cv.selectedDeleteIds.length;
    const disabled=!!state.cv.deletingBatch||state.cv.busy;
    const bulk=canManage&&eligible.length ? '<div class="card cv-delete-toolbar"><label class="cv-delete-check"><input type="checkbox" data-cv-delete-all'+(selectedCount===Math.min(eligible.length,CV_DELETE_BATCH_LIMIT)?' checked':'')+(disabled?' disabled':'')+'> Seleccionar '+(eligible.length>CV_DELETE_BATCH_LIMIT?'hasta '+CV_DELETE_BATCH_LIMIT+' visibles':'todos los visibles')+'</label><span class="muted" data-cv-delete-count role="status">'+selectedCount+' seleccionados</span><button type="button" class="btn btn-ghost btn-sm btn-danger-text" data-action="cv-delete-selected"'+(!selectedCount||disabled?' disabled':'')+'>'+icon('trash',15)+' Eliminar seleccionados</button></div>' : '';
    return filterPanel + bulk + '<div class="cv-results">' + visible.map(cvResultCard).join('') + '</div>';
  }

  function cvHistoryTab(documents) {
    const canManage = CvCore.canManageCv(state.user);
    if (!documents.length) {
      return '<div class="card">' + emptyState({
        iconName: 'clock',
        title: 'El historial está vacío',
        text: 'Los documentos que cargues se conservarán aquí hasta que decidas eliminarlos.',
        action: canManage ? '<button type="button" class="btn btn-primary" data-action="cv-tab" data-tab="upload">' + icon('upload', 16) + ' Cargar CVs</button>' : ''
      }) + '</div>';
    }

    return '<div class="cv-history">' + documents.map(function (doc) {
      const processing = !!state.cv.processing[doc.id];
      const deleting = CvCore.isDeletePending(doc.errorCode);
      const activeReplacement = CvCore.hasActiveCvReplacement(documents, doc.candidateId, doc.id);
      const replacingCurrent = doc.isCurrent === true && activeReplacement;
      const canRetry = canManage && CvCore.canRetryCv(doc) && !replacingCurrent;
      const staleProcessing = canRetry && CvCore.isCvProcessingStale(doc);
      const canDownload = doc.isCurrent === true &&
        (doc.status === 'completed' || doc.status === 'error') && !deleting;
      const contextLabel = CvCore.cvDocumentLabel(doc);
      const contextClass = doc.isCurrent === true
        ? 'is-current'
        : (deleting ? 'is-warning' : 'is-secondary');
      return '<article class="card cv-history-row">' +
        '<div class="cv-history-main">' +
          '<div class="cv-history-title">' +
            '<strong title="' + esc(doc.fileName) + '">' + esc(doc.fileName || 'Archivo') + '</strong>' +
            '<span class="cv-history-tag ' + contextClass + '">' + esc(contextLabel) + '</span>' +
          '</div>' +
          '<span>' + esc(CvCore.resultTitle(doc)) + ' · ' + esc(formatDateShort(doc.createdAt)) + '</span>' +
          (doc.errorCode ? '<span class="cv-error-text">' + esc(CvCore.errorMessage(doc.errorCode)) + '</span>' : '') +
          '<span class="hint">Intento ' + Math.min(doc.attempts, CvCore.MAX_ATTEMPTS) + ' de ' + CvCore.MAX_ATTEMPTS + '</span>' +
        '</div>' +
        '<div class="cv-history-side">' +
          cvStatusChip(doc.status) +
          '<div class="cv-history-actions">' +
            (doc.status === 'completed' && doc.isCurrent === true
              ? '<button type="button" class="btn btn-ghost btn-sm" data-action="cv-view" data-id="' + esc(doc.id) + '">' + icon('eye', 14) + ' Ver ficha</button>'
              : '') +
            (canRetry
              ? '<button type="button" class="btn btn-ghost btn-sm" data-action="cv-retry" data-id="' + esc(doc.id) + '"' +
                  (processing ? ' disabled' : '') +
                  (staleProcessing && !processing ? ' title="El procesamiento superó el tiempo de espera; se recuperará con un intento nuevo."' : '') +
                '>' + icon('undo', 14) +
                (processing ? ' Procesando…' : (staleProcessing ? ' Recuperar' : ' Reintentar')) +
                '</button>'
              : '') +
            (canDownload
              ? '<button type="button" class="btn btn-ghost btn-sm" data-action="cv-download" data-id="' + esc(doc.id) + '">' + icon('download', 14) + ' Original</button>'
              : '') +
            (canManage && !replacingCurrent
              ? '<button type="button" class="btn btn-ghost btn-sm btn-danger-text" data-action="cv-delete" data-id="' + esc(doc.id) + '">' + icon('trash', 14) + (deleting ? ' Completar eliminación' : ' Eliminar') + '</button>'
              : '') +
          '</div>' +
        '</div>' +
      '</article>';
    }).join('') + '</div>';
  }

  function viewCv() {
    const documents = DB.getCvDocuments();
    const completed = documents.filter(function (doc) {
      return doc.status === 'completed' && doc.isCurrent === true;
    });
    const canManage = CvCore.canManageCv(state.user);
    if (!canManage && state.cv.tab === 'upload') state.cv.tab = 'results';
    if (state.cv.tab !== 'upload' && state.cv.tab !== 'results' && state.cv.tab !== 'history') {
      state.cv.tab = 'results';
    }

    const head = viewHead({
      eyebrow: 'Recursos Humanos',
      title: 'Resumir CVs',
      sub: canManage
        ? 'Carga hasta 15 currículos, procesa cada uno por separado y consulta fichas profesionales.'
        : 'Consulta las fichas profesionales y descarga los CV originales autorizados.',
      actions: '<button type="button" class="btn btn-ghost" data-action="cv-reload">' + icon('undo', 16) + ' Actualizar</button>'
    });

    const tabs = cvTabsHTML(completed.length, documents.length);
    const notice = cvNoticeHTML();
    let body;

    if (state.cv.loading && !state.cv.loaded) {
      body = '<div class="card cv-loading"><span class="boot-spinner" aria-hidden="true"></span><p>Cargando documentos…</p></div>';
    } else if (state.cv.error) {
      body = '<div class="card">' + emptyState({
        iconName: 'alert',
        title: 'No se pudieron cargar los CVs',
        text: esc(state.cv.error),
        action: '<button type="button" class="btn btn-primary" data-action="cv-reload">Reintentar</button>'
      }) + '</div>';
    } else if (state.cv.tab === 'results') {
      body = cvResultsTab(completed);
    } else if (state.cv.tab === 'history') {
      body = cvHistoryTab(documents);
    } else if (canManage) {
      body = cvUploadTab();
    } else {
      body = cvResultsTab(completed);
    }

    return head + tabs +
      '<div class="cv-panel" role="tabpanel" id="cv-panel-' + state.cv.tab + '" aria-labelledby="cv-tab-' + state.cv.tab + '">' +
        notice + body +
      '</div>';
  }

  function openPrivateSpaceModal(entry) {
    if (!isPrivateSpaceUser(state.user) || (entry && entry.authorId !== state.user.id)) return;
    clearPrivateSpacePhotoState();
    const editing = !!entry;
    const entryType = editing && entry.entryType === 'mensaje' ? 'mensaje' : 'nota';
    openModal(
      '<div class="modal-head">' +
        '<div><h2>' + (editing ? 'Editar entrada' : 'Nueva entrada') + '</h2><p class="modal-sub">' + (editing ? 'Puedes cambiar el tipo, el título, el contenido y las fotos; el autor original se conserva.' : 'Este contenido solo será visible en Mi espacio.') + '</p></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
      '</div>' +
      '<form data-form="private-space" data-id="' + (editing ? esc(entry.id) : '') + '" novalidate>' +
        '<div class="modal-body">' +
          fieldHTML({ label: 'Título', name: 'title', value: editing ? entry.title : '', required: true, maxlength: 160 }) +
          selectFieldHTML({
            label: 'Tipo',
            name: 'entryType',
            value: entryType,
            options: [
              { value: 'nota', label: 'Nota' },
              { value: 'mensaje', label: 'Mensaje' }
            ]
          }) +
          textareaFieldHTML({ label: 'Contenido', name: 'body', value: editing ? entry.body : '', rows: 8, maxlength: 20000, emoji: true, rich: true }) +
          '<div class="field">' +
            '<label>Fotos <span class="field-optional" id="private-space-photo-count"></span></label>' +
            '<div class="private-photo-grid" id="private-space-photo-grid"></div>' +
            '<p class="field-help">Hasta ' + PRIVATE_SPACE_MAX_PHOTOS + ' fotos. Se optimizan al guardar.</p>' +
          '</div>' +
          (editing ? '<p class="field-help">El autor original de la entrada se conserva al editar.</p>' : '') +
          formErrorHTML() +
        '</div>' +
        '<div class="modal-foot">' +
          '<button type="button" class="btn btn-ghost" data-action="close-modal">Cancelar</button>' +
          '<button type="submit" class="btn btn-primary">' + (editing ? 'Guardar cambios' : 'Crear entrada') + '</button>' +
        '</div>' +
      '</form>',
      { wide: true }
    );
    renderPrivateSpacePhotoGrid();
  }

  function askDeletePrivateSpaceEntry(entry) {
    if (!isPrivateSpaceUser(state.user) || entry.authorId !== state.user.id) return;
    if (DB.getPrivateSpaceReplies(entry.id).some(function (reply) { return reply.authorId !== state.user.id; }) ||
        DB.getPrivateSpaceImages(entry.id).some(function (photo) { return photo.uploadedBy !== state.user.id; })) {
      toast('No puedes borrar una entrada con respuestas o fotos de otra persona.', 'error');
      return;
    }
    confirmDialog({
      title: 'Eliminar entrada',
      message: 'Se eliminará <strong>«' + esc(entry.title) + '»</strong> de Mi espacio junto con tus respuestas y fotos. Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar entrada',
      busyLabel: 'Eliminando entrada…',
      onConfirm: async function () {
        try {
          const cleaned = await DB.deletePrivateSpaceEntry(entry.id);
          delete state.privateReplyDrafts[entry.id];
          delete state.privateRepliesOpen[entry.id];
          closeModal();
          toast(cleaned ? 'Entrada eliminada' : 'Entrada eliminada. No se pudieron limpiar todas las fotos del almacenamiento.', cleaned ? 'info' : 'error');
          render();
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    });
  }

  // Vista: Equipo

  function viewTeam() {
    const tasks = DB.getTasks();
    const users = DB.getUsers().slice().sort(function (a, b) {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return a.name.localeCompare(b.name, 'es');
    });

    const actions = state.user.role === 'admin'
      ? '<button type="button" class="btn btn-primary" data-action="share-portal">' + icon('userPlus', 17) + ' Invitar al equipo</button>'
      : '';

    const cards = users.map(function (user) {
      const own = tasks.filter(function (t) { return taskHasAssignee(t, user.id); });
      const open = own.filter(function (t) { return t.status !== 'done'; }).length;
      const doing = own.filter(function (t) { return t.status === 'doing'; }).length;
      const done = own.filter(function (t) { return t.status === 'done'; }).length;
      return '<article class="card team-card' + (user.active ? '' : ' is-inactive') + '">' +
        '<div class="team-card-head">' +
          profileTrigger(user, 'lg') +
          '<div class="team-card-id"><h2>' + profileTrigger(user,null,user.name) + (user.id === state.user.id ? '<span class="you-tag">tú</span>' : '') + '</h2><p>' + esc(user.email) + '</p></div>' +
          (user.active ? '' : '<span class="badge badge-muted">Inactivo</span>') +
        '</div>' +
        '<div class="team-stats">' +
          '<div><strong>' + open + '</strong><span>Abiertas</span></div>' +
          '<div><strong>' + doing + '</strong><span>En progreso</span></div>' +
          '<div><strong>' + done + '</strong><span>Completadas</span></div>' +
        '</div>' +
        '<div class="team-card-foot">' +
          '<span class="chip-row">' +
            '<span class="role-chip ' + user.role + '">' + (user.role === 'admin' ? icon('shield', 13) + ' ' + roleLabel(user) : 'Miembro') + '</span>' +
            (user.department !== 'general' ? '<span class="role-chip dept">' + (isHrUser(user) ? 'RH' : 'IT') + '</span>' : '') +
          '</span>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="go-user-tasks" data-id="' + user.id + '">Ver tareas ' + icon('arrowRight', 14) + '</button>' +
        '</div>' +
      '</article>';
    }).join('');

    return viewHead({
      title: 'Equipo',
      sub: users.length + ' ' + plural(users.length, 'persona', 'personas') + ' con acceso al portal.',
      actions: actions
    }) +
    '<div class="team-grid">' + cards + '</div>' +
    (state.user.role !== 'admin' ? '<p class="hint">Solo un administrador puede activar nuevas cuentas.</p>' : '');
  }

  // Vista: Administración

  function viewAdmin() {
    const superAdmin = isSuperAdmin(state.user);
    let users = DB.getUsers().slice().sort(function (a, b) {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return a.name.localeCompare(b.name, 'es');
    });
    if (!superAdmin) users = users.filter(function (u) { return u.department === state.user.department; });
    const tasks = superAdmin ? DB.getTasks() : [];
    const pending = users.filter(function (u) { return !u.active; });
    const supabaseRef = String((window.APP_CONFIG && window.APP_CONFIG.supabaseUrl) || '').replace(/^https?:\/\//, '').split('.')[0];
    const supabaseDashboard = 'https://supabase.com/dashboard/project/' + supabaseRef;
    const areaName = isHrUser(state.user) ? 'RH' : 'IT';

    const pendingList = pending.map(function (user) {
      const action = superAdmin
        ? '<button type="button" class="btn btn-ghost btn-sm btn-success-text" data-action="approve-user" data-id="' + user.id + '">' + icon('check', 14) + ' Aprobar</button>'
        : '<span class="muted-text">Solo el administrador general</span>';
      return '<div class="pending-row">' + avatar(user, 'sm') +
        '<div class="pending-user"><strong>' + esc(user.name) + '</strong><span>' + esc(user.email) + '</span></div>' +
        action +
      '</div>';
    }).join('');

    const pendingSection = pending.length
      ? '<section class="card admin-section pending-section">' +
          '<div class="card-head"><div><h2>Cuentas pendientes</h2><p class="card-sub">' + pending.length + ' ' + plural(pending.length, 'persona espera', 'personas esperan') + ' aprobación</p></div><span class="count-pill">' + pending.length + '</span></div>' +
          '<div class="pending-list">' + pendingList + '</div>' +
          '<p class="pending-help">' + (superAdmin
            ? 'Revisa cada solicitud y asigna área y rol antes de activar la cuenta. Mientras esté inactiva no podrá ver las tareas.'
            : 'Solo el administrador general puede aprobar cuentas y asignar área o rol.') + '</p>' +
        '</section>'
      : '';

    const rows = users.map(function (user) {
      const open = tasks.filter(function (t) { return taskHasAssignee(t, user.id) && t.status !== 'done'; }).length;
      return '<div class="admin-row">' +
        '<div class="admin-user">' + profileTrigger(user,'sm') +
          '<div><strong>' + profileTrigger(user,null,user.name) + (user.id === state.user.id ? '<span class="you-tag">tú</span>' : '') + '</strong><span>' + esc(user.email) + '</span></div>' +
        '</div>' +
        '<div class="chip-row"><span class="role-chip ' + user.role + '">' + (isSuperAdmin(user) ? icon('shield', 13) + ' General' : isAreaAdmin(user) ? (isHrUser(user) ? 'Admin RH' : 'Admin IT') : 'Miembro') + '</span>' + (user.department !== 'general' ? '<span class="role-chip dept">' + (isHrUser(user) ? 'RH' : 'IT') + '</span>' : '') + '</div>' +
        '<div><span class="state-chip ' + (user.active ? 'active' : 'inactive') + '"><span class="state-dot"></span>' + (user.active ? 'Activo' : 'Inactivo') + '</span></div>' +
        (superAdmin ? '<div class="admin-tasks">' + open + ' ' + plural(open, 'abierta', 'abiertas') + '</div>' : '') +
        '<div class="admin-actions">' +
          '<button type="button" class="btn btn-ghost btn-xs" data-action="edit-user" data-id="' + user.id + '">' + icon('edit', 14) + ' Editar</button>' +
          (user.active
            ? '<button type="button" class="btn btn-ghost btn-xs btn-danger-text" data-action="toggle-user-active" data-id="' + user.id + '" data-next="0">' +
                icon('power', 14) + ' Desactivar' +
              '</button>'
            : superAdmin
              ? '<button type="button" class="btn btn-ghost btn-xs btn-success-text" data-action="approve-user" data-id="' + user.id + '">' +
                  icon('check', 14) + ' Aprobar' +
                '</button>'
              : '<span class="muted-text">Pendiente del administrador general</span>') +
          (superAdmin && user.id !== state.user.id ? '<button type="button" class="btn btn-ghost btn-xs btn-danger-text" data-action="delete-user" data-id="' + user.id + '">' + icon('trash', 14) + ' Eliminar</button>' : '') +
        '</div>' +
      '</div>';
    }).join('');

    const tableClass = superAdmin ? 'admin-table' : 'admin-table admin-table-scoped';
    const tableHead = superAdmin
      ? '<div class="admin-head"><span>Usuario</span><span>Rol</span><span>Estado</span><span>Tareas</span><span>Acciones</span></div>'
      : '<div class="admin-head"><span>Usuario</span><span>Rol</span><span>Estado</span><span>Acciones</span></div>';
    const adminTools = superAdmin
      ? '<div class="admin-grid">' +
          '<section class="card">' +
            '<div class="card-head"><h2>Respaldo de datos</h2></div>' +
            '<div class="card-body">' +
              '<p class="muted-text">Descarga una copia de los usuarios, las tareas y los comentarios en un archivo JSON. Guárdala en un lugar seguro.</p>' +
              '<div class="btn-row">' +
                '<button type="button" class="btn btn-ghost" data-action="export-data">' + icon('download', 16) + ' Descargar respaldo</button>' +
              '</div>' +
              '<p class="field-help">Los respaldos automáticos de la base de datos se gestionan desde el panel de Supabase.</p>' +
            '</div>' +
          '</section>' +
          '<section class="card">' +
            '<div class="card-head"><h2>Base de datos</h2></div>' +
            '<div class="card-body">' +
              '<p class="cloud-state"><span class="cloud-dot"></span> Conectado a Supabase</p>' +
              '<p class="muted-text">Las tareas, los usuarios y los comentarios se guardan en la nube y se comparten con todo el equipo.</p>' +
              '<a class="btn btn-ghost" href="' + supabaseDashboard + '" target="_blank" rel="noopener">' + icon('database', 16) + ' Abrir Supabase</a>' +
              '<p class="field-help">Desde Supabase se pueden revisar los usuarios de acceso y los respaldos automáticos.</p>' +
            '</div>' +
          '</section>' +
        '</div>'
      : '';

    return viewHead({
      title: superAdmin ? 'Administración' : 'Administración ' + areaName,
      sub: superAdmin ? 'Gestiona el acceso del equipo y los respaldos de información.' : 'Gestiona el acceso de tu área.',
      actions: superAdmin ? '<button type="button" class="btn btn-primary" data-action="share-portal">' + icon('link', 17) + ' Compartir portal</button>' : ''
    }) +
    pendingSection +
    '<section class="card admin-section">' +
      '<div class="card-head"><div><h2>Usuarios</h2><p class="card-sub">' + users.length + ' ' + plural(users.length, 'cuenta', 'cuentas') + ' en ' + (superAdmin ? 'este equipo' : 'tu área') + '</p></div></div>' +
      '<div class="' + tableClass + '">' +
        tableHead +
        rows +
      '</div>' +
    '</section>' +
    adminTools +
    '<p class="hint">' + icon('lock', 14) + (superAdmin
      ? ' Solo los administradores pueden activar cuentas y cambiar roles.'
      : ' Solo puedes gestionar usuarios de ' + (isHrUser(state.user) ? 'Recursos Humanos' : 'Sistemas') + '.') + '</p>';
  }

  // Vista: Perfil

  function viewProfile() {
    const me = DB.getUser(state.user.id) || state.user;
    const colors = AVATAR_COLORS.map(function (color) {
      return '<label class="color-swatch" style="--sw:' + color + '" title="' + esc(COLOR_NAMES[color] || 'Color') + '">' +
        '<input type="radio" name="color" value="' + color + '" aria-label="' + esc(COLOR_NAMES[color] || 'Color de avatar') + '"' + (me.color === color ? ' checked' : '') + '>' +
        '<span></span></label>';
    }).join('');
    const colorField = (me.avatarPath || me.avatarUrl)
      ? ''
      : '<div class="field"><label>Color de avatar</label><div class="color-row">' + colors + '</div></div>';
    const avatarHeader = me.avatarUrl
      ? '<button type="button" class="avatar-preview-trigger" data-action="preview-current-avatar" aria-label="Ver foto de perfil">' + avatar(me, 'xl') + '</button>'
      : avatar(me, 'xl');
    const prefs = normalizePreferences(me.preferences);
    const paletteOptions = COLOR_PRESETS.map(function (preset) {
      return '<label class="palette-option" style="--palette-primary:' + preset.primary + ';--palette-accent:' + preset.accent + '" title="' + esc(preset.name) + '">' +
        '<input type="radio" name="palette" value="' + preset.id + '" data-palette' + (prefs.palette === preset.id ? ' checked' : '') + '>' +
        '<span class="palette-dots"><i></i><i></i></span>' +
        '<span>' + esc(preset.name) + '</span>' +
      '</label>';
    }).join('');

    return viewHead({
      title: 'Mi perfil',
      sub: 'Actualiza tus datos personales, tu contraseña y tu experiencia.'
    }) +
    '<div class="profile-grid">' +
      '<section class="card profile-section">' +
        '<div class="profile-head">' + avatarHeader +
          '<div><h2>' + esc(me.name) + (me.department !== 'general' ? ' <span class="role-chip dept">' + (isHrUser(me) ? 'Recursos Humanos' : 'Sistemas') + '</span>' : '') + '</h2><p>' + esc(me.email) + ' · ' + roleLabel(me) + '</p></div>' +
        '</div>' +
        '<p class="field-help">PWA activa · <span data-worker-version>' + esc(window.portalWorkerVersion || 'Versión sin confirmar') + '</span> · Movimiento reducido: ' +
          (taskSharedReducedMotion() ? 'sí' : 'no') + '</p>' +
        '<div class="avatar-editor">' +
          '<div><strong>Foto de perfil</strong><p class="field-help">PNG, JPG o WebP. Se recorta en cuadrado y se optimiza automáticamente.</p></div>' +
          '<div class="avatar-editor-actions">' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="choose-avatar">' + icon('upload', 15) + ' Cambiar foto</button>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="avatar-presets">' + icon('image',15) + ' Fotos de perfil predeterminadas</button>' +
            '<input id="avatar-input" type="file" accept="image/png,image/jpeg,image/webp" data-avatar-input hidden>' +
            (me.avatarUrl ? '<button type="button" class="btn btn-ghost btn-sm btn-danger-text" data-action="remove-avatar">' + icon('trash', 15) + ' Quitar</button>' : '') +
          '</div>' +
        '</div>' +
        '<form data-form="profile">' +
          '<div class="field"><label for="profile-name">Nombre completo</label><input id="profile-name" name="name" type="text" value="' + esc(me.name) + '" maxlength="80" required></div>' +
          '<div class="field"><label>Correo electrónico</label><input type="email" value="' + esc(me.email) + '" disabled></div>' +
          colorField +
          '<p class="form-error" data-error hidden></p>' +
          '<button type="submit" class="btn btn-primary">Guardar cambios</button>' +
        '</form>' +
      '</section>' +
      '<section class="card profile-section">' +
        '<div class="card-head"><h2>Cambiar contraseña</h2></div>' +
        '<form data-form="profile-pass">' +
          passwordFieldHTML('Contraseña actual', 'current', 'current-password') +
          passwordFieldHTML('Nueva contraseña', 'password', 'new-password') +
          passwordFieldHTML('Confirmar nueva contraseña', 'confirm', 'new-password') +
          '<p class="form-error" data-error hidden></p>' +
          '<button type="submit" class="btn btn-primary">Actualizar contraseña</button>' +
        '</form>' +
      '</section>' +
      '<section class="card profile-section profile-preferences">' +
        '<div class="card-head"><h2>Personalización</h2></div>' +
        '<p class="muted-text">Estas preferencias son tuyas y se aplican en todos tus dispositivos.</p>' +
        '<form data-form="preferences">' +
          '<div class="preferences-grid">' +
            selectFieldHTML({ label: 'Tema', name: 'theme', value: prefs.theme, options: [
              { value: 'light', label: 'Claro' },
              { value: 'dark', label: 'Oscuro' },
              { value: 'system', label: 'Automático (sistema)' }
            ] }) +
            selectFieldHTML({ label: 'Densidad', name: 'density', value: prefs.density, options: [
              { value: 'comfortable', label: 'Cómoda' },
              { value: 'compact', label: 'Compacta' }
            ] }) +
            selectFieldHTML({ label: 'Barra lateral', name: 'sidebar', value: prefs.sidebar, options: [
              { value: 'expanded', label: 'Expandida' },
              { value: 'compact', label: 'Compacta' }
            ] }) +
            selectFieldHTML({ label: 'Página inicial', name: 'defaultView', value: prefs.defaultView, options: [
              { value: 'dashboard', label: 'Resumen' },
              { value: 'board', label: 'Tablero' },
              { value: 'tasks', label: 'Tareas' },
              { value: 'resources', label: 'Recursos' }
            ] }) +
          '</div>' +
          '<div class="appearance-block">' +
            '<div class="appearance-head"><h3>Colores</h3><p class="field-help">Elige una combinación o ajusta tus propios colores. El cambio es solo para tu cuenta.</p></div>' +
            '<div class="palette-grid">' + paletteOptions + '</div>' +
            '<div class="color-custom">' +
              '<label class="color-field"><span>Principal</span><input type="color" name="primary" value="' + prefs.primary + '" data-color-input="primary"></label>' +
              '<label class="color-field"><span>Acento</span><input type="color" name="accent" value="' + prefs.accent + '" data-color-input="accent"></label>' +
            '</div>' +
            '<div class="appearance-preview" data-appearance-preview style="--preview-primary:' + prefs.primary + ';--preview-accent:' + prefs.accent + ';--preview-on:' + contrastInk(prefs.primary) + '">' +
              '<div class="appearance-preview-head"><span class="preview-dot"></span><span class="preview-dot accent"></span><strong>Vista previa</strong></div>' +
              '<div class="appearance-preview-body">' +
                '<button type="button" class="btn btn-primary btn-sm">Botón principal</button>' +
                '<span class="preview-chip">Etiqueta</span>' +
                '<span class="preview-link">Enlace</span>' +
              '</div>' +
            '</div>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="reset-colors">Restaurar colores predeterminados</button>' +
          '</div>' +
          '<p class="field-help">La página inicial se aplica al entrar o recargar el portal.</p>' +
          formErrorHTML() +
          '<button type="submit" class="btn btn-primary">Guardar preferencias</button>' +
        '</form>' +
      '</section>' +
    '</div>' +
    '<p class="hint">Cuenta creada el ' + formatDateShort(me.createdAt) + '.</p>';
  }

  // Selects y opciones

  function assignableUsers() {
    const me = state.user;
    const users = DB.getUsers().slice().sort(function (a, b) { return a.name.localeCompare(b.name, 'es'); });
    if (isSuperAdmin(me)) return users;
    if (isAreaAdmin(me)) return users.filter(function (u) { return u.department === me.department; });
    return users.filter(function (u) { return u.id === me.id; });
  }

  function assignableUsersFor(department, includeAreaMembers) {
    const me = state.user;
    const users = DB.getUsers().slice().sort(function (a, b) { return a.name.localeCompare(b.name, 'es'); });
    let candidates = assignableUsers();
    if (
      includeAreaMembers
      && !isSuperAdmin(me)
      && !isAreaAdmin(me)
      && department
      && department === me.department
    ) {
      // Un creador miembro puede editar responsables de su misma área.
      candidates = users.filter(function (user) { return user.department === me.department; });
    }
    const actorIsSuperAdmin = isSuperAdmin(me);
    return candidates.filter(function (user) {
      if (!actorIsSuperAdmin && isSuperAdmin(user)) return false;
      const includeSelf = actorIsSuperAdmin && user.id === me.id;
      return user.active !== false && (includeSelf || !department || user.department === department);
    });
  }

  function assigneeCheckboxHTML(user, checked) {
    return '<label class="assignee-option">' +
      '<input type="checkbox" name="assigneeIds" value="' + user.id + '"' + (checked ? ' checked' : '') + '>' +
      avatar(user, 'xs') +
      '<span>' + esc(user.name) + '</span>' +
    '</label>';
  }

  function assigneeTeamHTML(checked) {
    return '<label class="assignee-option assignee-option-team">' +
      '<input type="checkbox" data-assignee-team' + (checked ? ' checked' : '') + '>' +
      '<span class="assignee-team-icon">' + icon('users', 13) + '</span>' +
      '<span>Todo el equipo</span>' +
    '</label>';
  }

  function assigneeOptionsHTML(users, selectedIds) {
    if (!users.length) return '<p class="field-help">No hay personas activas en esta área.</p>';
    const selectedSet = {};
    selectedIds.forEach(function (id) { selectedSet[id] = true; });
    const selectedCount = users.filter(function (user) { return selectedSet[user.id]; }).length;
    const team = users.length > 1 ? assigneeTeamHTML(selectedCount === users.length) : '';
    return team + users.map(function (user) {
      return assigneeCheckboxHTML(user, !!selectedSet[user.id]);
    }).join('');
  }

  function assigneeChipHTML(user, removable) {
    return '<span class="assignee-chip" data-assignee-chip="' + user.id + '"' +
      (removable === false ? ' title="Responsable histórico; no seleccionable"' : '') + '>' +
      avatar(user, 'xs') +
      '<span>' + esc(user.name) + '</span>' +
      (removable === false
        ? ''
        : '<button type="button" class="assignee-chip-remove" data-action="remove-assignee" data-id="' + user.id + '" aria-label="Quitar a ' + esc(user.name) + '">' + icon('x', 12) + '</button>') +
    '</span>';
  }

  function updateAssigneePicker(picker, selectedIds, refreshOptions) {
    if (!picker) return;
    const department = picker.getAttribute('data-department') || '';
    const includeAreaMembers = picker.getAttribute('data-include-area-members') === 'true';
    const users = assignableUsersFor(department, includeAreaMembers);
    const selectedSet = {};
    selectedIds.forEach(function (id) { selectedSet[id] = true; });
    const selectedUsers = users.filter(function (user) { return selectedSet[user.id]; });
    const lockedIds = String(picker.getAttribute('data-locked-assignees') || '').split(',').filter(Boolean);
    const lockedUsers = lockedIds.map(function (id) {
      return taskUserById(id) || { id: id, name: 'Usuario no disponible', active: false, color: '#64748b' };
    });
    const options = picker.querySelector('[data-assignee-options]');
    const chips = picker.querySelector('[data-assignee-selected]');
    if (options && refreshOptions !== false) {
      options.innerHTML = assigneeOptionsHTML(users, selectedIds);
    } else if (options) {
      const team = options.querySelector('[data-assignee-team]');
      if (team) team.checked = users.length > 1 && selectedUsers.length === users.length;
    }
    if (chips) {
      const selectedChips = selectedUsers.map(function (user) { return assigneeChipHTML(user); }).join('');
      const lockedChips = lockedUsers.map(function (user) { return assigneeChipHTML(user, false); }).join('');
      chips.innerHTML = (selectedUsers.length || lockedUsers.length)
        ? selectedChips + lockedChips
        : '<span class="assignee-empty">Selecciona una o varias personas.</span>';
    }
  }

  function selectedAssigneeIds(form) {
    return Array.from(form.querySelectorAll('input[name="assigneeIds"]:checked')).map(function (input) { return input.value; });
  }

  function assigneeOptions(selected, allLabel) {
    const allowNone = !isHrUser(state.user) || isAreaAdmin(state.user);
    let html = '<option value="all"' + (selected === 'all' ? ' selected' : '') + '>' + esc(allLabel || 'Todas las personas') + '</option>';
    if (allowNone) {
      html += '<option value="none"' + (selected === 'none' ? ' selected' : '') + '>Sin responsable</option>';
    }
    assignableUsers().forEach(function (u) {
      html += '<option value="' + u.id + '"' + (selected === u.id ? ' selected' : '') + '>' + esc(u.name) + (u.active ? '' : ' (inactivo)') + '</option>';
    });
    return html;
  }

  function priorityOptions(selected) {
    return '<option value="all"' + (selected === 'all' ? ' selected' : '') + '>Todas las prioridades</option>' +
      PRIORITIES.map(function (p) {
        return '<option value="' + p.id + '"' + (selected === p.id ? ' selected' : '') + '>' + p.name + '</option>';
      }).join('');
  }

  // Formularios: campos y modales

  function emojiButtonHTML(targetId) {
    return '<button type="button" class="emoji-trigger" data-emoji-trigger data-emoji-target="' + targetId + '" aria-label="Insertar emoji" title="Insertar emoji" aria-expanded="false">' + icon('smile', 19) + '</button>';
  }

  function fieldHTML(opts) {
    const id = 'fld-' + (++fieldSeq);
    const input = '<input id="' + id + '" name="' + opts.name + '" type="' + (opts.type || 'text') + '" value="' + esc(opts.value || '') + '"' +
        (opts.required ? ' required' : '') +
        ' autocomplete="' + (opts.autocomplete || 'off') + '"' +
        (opts.maxlength ? ' maxlength="' + opts.maxlength + '"' : '') + '>';
    return '<div class="field">' +
      '<label for="' + id + '">' + opts.label + '</label>' +
      (opts.emoji
        ? '<div class="emoji-field">' + input + emojiButtonHTML(id) + '</div>'
        : input) +
      (opts.help ? '<p class="field-help">' + opts.help + '</p>' : '') +
    '</div>';
  }

  function textareaFieldHTML(opts) {
    const id = 'fld-' + (++fieldSeq);
    const textarea = '<textarea id="' + id + '" name="' + opts.name + '" rows="' + (opts.rows || 4) + '"' +
        (opts.maxlength ? ' maxlength="' + opts.maxlength + '"' : '') + '>' + esc(opts.value || '') + '</textarea>';
    const input = opts.emoji
      ? '<div class="emoji-field">' + textarea + emojiButtonHTML(id) + '</div>'
      : textarea;
    const editor = opts.rich
      ? '<div class="rich-editor">' + RichText.toolbarHTML() + input + '</div>'
      : input;
    return '<div class="field">' +
      '<label for="' + id + '">' + opts.label + '</label>' +
      editor +
    '</div>';
  }

  function selectFieldHTML(opts) {
    const id = 'fld-' + (++fieldSeq);
    const options = opts.options.map(function (option) {
      return '<option value="' + esc(option.value) + '"' + (String(option.value) === String(opts.value) ? ' selected' : '') + '>' + esc(option.label) + '</option>';
    }).join('');
    return '<div class="field">' +
      '<label for="' + id + '">' + opts.label + '</label>' +
      '<div class="select-wrap"><select id="' + id + '" name="' + opts.name + '">' + options + '</select>' + icon('chevronDown', 16, 'select-chevron') + '</div>' +
    '</div>';
  }

  function passwordFieldHTML(label, name, autocomplete) {
    const id = 'fld-' + (++fieldSeq);
    return '<div class="field">' +
      '<label for="' + id + '">' + label + '</label>' +
      '<div class="input-wrap has-toggle">' +
        '<input id="' + id + '" name="' + name + '" type="password" autocomplete="' + (autocomplete || 'new-password') + '" required>' +
        '<button type="button" class="pass-toggle" data-action="toggle-pass" aria-label="Mostrar contraseña">' + icon('eye', 18) + '</button>' +
      '</div>' +
    '</div>';
  }

  function formErrorHTML() {
    return '<p class="form-error" data-error role="alert" hidden></p>';
  }

  function showFormError(form, message) {
    const el = form.querySelector('[data-error]');
    if (el) {
      el.textContent = message;
      el.hidden = false;
    } else {
      toast(message, 'error');
    }
  }

  function clearFormError(form) {
    const el = form.querySelector('[data-error]');
    if (el) {
      el.hidden = true;
      el.textContent = '';
    }
  }

  function setBusy(button, busy, label) {
    if (!button) return;
    if (busy) {
      if (!button.dataset.originalHtml) button.dataset.originalHtml = button.innerHTML;
      button.disabled = true;
      button.textContent = label || 'Guardando...';
    } else {
      button.disabled = false;
      if (button.dataset.originalHtml) button.innerHTML = button.dataset.originalHtml;
    }
  }

  function openModal(html, opts) {
    clearSpecialPhotoUrls();
    modalGeneration += 1;
    const wide = opts && opts.wide;
    const extraClass = opts && opts.className ? ' ' + String(opts.className) : '';
    const modalRoute = parseRoute();
    const nexusModal = ['dashboard','board','tasks','task','team','admin','profile','resources','library','privateSpace','qr','inventory','cvs','splan'].indexOf(modalRoute.name) !== -1;
    const nexusClass = nexusModal ? ' nexus-modal' : '';
    modalRoot.innerHTML = '<div class="modal-backdrop"><div class="modal' + (wide ? ' modal-wide' : '') + extraClass + nexusClass + '" role="dialog" aria-modal="true">' + html + '</div></div>';
    document.body.classList.add('modal-open');
    const first = modalRoot.querySelector('input:not([type="hidden"]), textarea, select');
    if (first) setTimeout(function () { if (first.isConnected) RichText.focusField(first); }, 40);
  }

  function clearPrivateSpacePhotoState() {
    pendingPrivateSpacePhotos.forEach(function (photo) {
      if (photo.previewUrl) URL.revokeObjectURL(photo.previewUrl);
    });
    pendingPrivateSpacePhotos = [];
    privateSpacePhotosToRemove = [];
  }

  function closeModal() {
    const returnProfileFocus=modalRoot.querySelector('.profile-preview-modal')?profilePreviewTrigger:null;
    profilePreviewTrigger=null;
    const specialPopup = modalRoot.querySelector('[data-special-popup]');
    if (specialPopup && specialCurrent(specialSession) && specialSession.role === 'recipient') {
      void DB.specialMessageAction({p_action:'dismiss',p_message_id:specialPopup.dataset.specialPopup}).catch(function () {});
    }
    clearSpecialPhotoUrls();
    modalGeneration += 1;
    modalRoot.innerHTML = '';
    imageGallery = null;
    imageGalleryRequest++;
    document.body.classList.remove('modal-open');
    if (emojiPickerEl) closeEmojiPicker();
    if (avatarPreviewUrl) {
      URL.revokeObjectURL(avatarPreviewUrl);
      avatarPreviewUrl = null;
    }
    if (libraryPdfPreviewUrl) {
      URL.revokeObjectURL(libraryPdfPreviewUrl);
      libraryPdfPreviewUrl = null;
    }
    pendingAvatarFile = null;
    clearPrivateSpacePhotoState();
    if(returnProfileFocus?.isConnected)returnProfileFocus.focus();
  }

  function openTaskModal(opts) {
    const task = opts && opts.task ? opts.task : null;
    const me = state.user;
    if (task && !canEditTaskFields(task, me)) {
      toast('Como responsable solo puedes cambiar el estado y la prioridad.', 'info');
      return;
    }
    const requestedStatus = task ? task.status : ((opts && opts.status) || 'todo');
    const status = !task && requestedStatus === 'done' ? 'todo' : requestedStatus;
    const statusOptions = STATUSES.filter(function (s) { return task || s.id !== 'done'; }).map(function (s) {
      return { value: s.id, label: s.name };
    });
    const departmentValue = task ? task.department : (isSuperAdmin(me) ? 'general' : me.department);
    const initialUsers = assignableUsersFor(departmentValue, !!task);
    const initialAssigneeIds = task
      ? taskAssigneeIds(task)
      : (!isSuperAdmin(me) && !isAreaAdmin(me) ? [me.id] : []);
    const selectedInitialUsers = initialUsers.filter(function (u) { return initialAssigneeIds.indexOf(u.id) !== -1; });
    const lockedAssigneeIds = task
      ? initialAssigneeIds.filter(function (id) { return !initialUsers.some(function (u) { return u.id === id; }); })
      : [];
    const lockedAssigneeUsers = lockedAssigneeIds.map(function (id) {
      return taskUserById(id) || { id: id, name: 'Usuario no disponible', active: false, color: '#64748b' };
    });
    const canPickAssignees = !task || canChangeTaskAssignees(task, me);
    const assigneePickerHTML = canPickAssignees
      ? '<div class="field assignee-field">' +
        '<label>Responsables</label>' +
        '<div class="assignee-picker" data-assignee-picker data-department="' + departmentValue + '" data-include-area-members="' + (task ? 'true' : 'false') + '" data-locked-assignees="' + esc(lockedAssigneeIds.join(',')) + '">' +
          '<div class="assignee-selected" data-assignee-selected>' +
            (selectedInitialUsers.length || lockedAssigneeUsers.length
              ? selectedInitialUsers.map(function (user) { return assigneeChipHTML(user); }).join('') +
                lockedAssigneeUsers.map(function (user) { return assigneeChipHTML(user, false); }).join('')
              : '<span class="assignee-empty">Selecciona una o varias personas.</span>') +
          '</div>' +
          '<div class="assignee-options" data-assignee-options>' +
            assigneeOptionsHTML(initialUsers, initialAssigneeIds) +
          '</div>' +
        '</div>' +
        '<p class="field-help">' + (lockedAssigneeUsers.length
          ? 'Solo se muestran personas activas del área seleccionada. Los responsables históricos se conservan.'
          : 'Solo se muestran personas activas del área seleccionada.') + '</p>' +
      '</div>'
      : '<div class="field"><label>Responsables</label><div class="assignee-readonly">' + taskAssigneeAvatars(task, 'xs') + '<span>' + esc(taskAssigneeLabel(task)) + '</span></div></div>';
    const departmentField = isSuperAdmin(me)
      ? '<div class="field"><label for="task-department">Área</label><div class="select-wrap"><select id="task-department" name="department" data-task-department>' +
          [{ value: 'general', label: 'General' }, { value: 'it', label: 'Sistemas' }, { value: 'hr', label: 'Recursos Humanos' }].map(function (option) {
            return '<option value="' + option.value + '"' + (departmentValue === option.value ? ' selected' : '') + '>' + option.label + '</option>';
          }).join('') +
        '</select>' + icon('chevronDown', 16, 'select-chevron') + '</div></div>'
      : '<input type="hidden" name="department" value="' + departmentValue + '">';

    openModal(
      '<div class="modal-head">' +
        '<div><h2>' + (task ? 'Editar tarea' : 'Nueva tarea') + '</h2><p class="modal-sub">' + (task ? 'Actualiza la información de la tarea.' : 'Describe qué hay que hacer y a quién le corresponde.') + '</p></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
      '</div>' +
      '<form data-form="task" data-id="' + (task ? task.id : '') + '" novalidate>' +
        '<div class="modal-body">' +
          fieldHTML({ label: 'Título', name: 'title', value: task ? task.title : '', required: true, maxlength: 200, emoji: true }) +
          textareaFieldHTML({ label: 'Descripción', name: 'description', value: task ? task.description : '', rows: 4, maxlength: 8000, emoji: true, rich: true }) +
          '<div class="form-grid">' +
            selectFieldHTML({ label: 'Estado', name: 'status', value: status, options: statusOptions }) +
            selectFieldHTML({ label: 'Prioridad', name: 'priority', value: task ? task.priority : 'medium', options: PRIORITIES.map(function (p) { return { value: p.id, label: p.name }; }) }) +
          '</div>' +
          departmentField +
          assigneePickerHTML +
          formErrorHTML() +
        '</div>' +
        '<div class="modal-foot">' +
          '<button type="button" class="btn btn-ghost" data-action="close-modal">Cancelar</button>' +
          '<button type="submit" class="btn btn-primary">' + (task ? 'Guardar cambios' : 'Crear tarea') + '</button>' +
        '</div>' +
      '</form>',
      { wide: true }
    );
  }

  function openUserModal(user) {
    if (!user) return;
    const superAdmin = isSuperAdmin(state.user);
    const roleValue = isSuperAdmin(user) ? 'admin_general' : user.role === 'admin' ? 'admin_area' : 'member';
    const roleField = superAdmin
      ? selectFieldHTML({ label: 'Tipo de cuenta', name: 'role', value: roleValue, options: [
          { value: 'member', label: 'Miembro' },
          { value: 'admin_area', label: 'Administrador de área' },
          { value: 'admin_general', label: 'Administrador general' }
        ] })
      : '<div class="field"><label>Rol</label><input type="text" value="' + esc(roleLabel(user)) + '" disabled></div>';
    const departmentField = superAdmin
      ? selectFieldHTML({ label: 'Área', name: 'department', value: user.department || 'general', options: [
          { value: 'general', label: 'General' },
          { value: 'it', label: 'Sistemas' },
          { value: 'hr', label: 'Recursos Humanos' }
        ] })
      : '<div class="field"><label>Área</label><input type="text" value="' + esc(departmentLabel(user)) + '" disabled></div>';

    openModal(
      '<div class="modal-head">' +
        '<div><h2>Editar usuario</h2><p class="modal-sub">Actualiza sus datos y su correo de avisos.</p></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
      '</div>' +
      '<form data-form="user" data-id="' + user.id + '" novalidate>' +
        '<div class="modal-body">' +
          fieldHTML({ label: 'Nombre completo', name: 'name', value: user.name, required: true, autocomplete: 'name', maxlength: 80 }) +
          '<div class="field"><label>Correo electrónico</label><input type="email" value="' + esc(user.email) + '" disabled></div>' +
          roleField +
          departmentField +
          formErrorHTML() +
        '</div>' +
        '<div class="modal-foot">' +
          '<button type="button" class="btn btn-ghost" data-action="close-modal">Cancelar</button>' +
          '<button type="submit" class="btn btn-primary">Guardar cambios</button>' +
        '</div>' +
      '</form>'
    );
  }

  function openApproveUserModal(user) {
    if (!user || user.active || !isSuperAdmin(state.user)) return;

    openModal(
      '<div class="modal-head">' +
        '<div><h2>Aprobar cuenta</h2><p class="modal-sub">Asigna el área y el rol antes de activar el acceso.</p></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
      '</div>' +
      '<form data-form="approve-user" data-id="' + user.id + '" novalidate>' +
        '<div class="modal-body">' +
          '<p class="confirm-copy"><strong>' + esc(user.name) + '</strong><br>' + esc(user.email) + '</p>' +
          selectFieldHTML({ label: 'Área', name: 'department', value: '', options: [
            { value: '', label: 'Selecciona un área' },
            { value: 'it', label: 'Sistemas' },
            { value: 'hr', label: 'Recursos Humanos' },
            { value: 'general', label: 'General' }
          ] }) +
          selectFieldHTML({ label: 'Rol', name: 'role', value: '', options: [
            { value: '', label: 'Selecciona un rol' },
            { value: 'member', label: 'Miembro' },
            { value: 'admin_area', label: 'Administrador de área' }
          ] }) +
          '<p class="field-help">El nivel de Administrador general no se otorga desde este flujo.</p>' +
          formErrorHTML() +
        '</div>' +
        '<div class="modal-foot">' +
          '<button type="button" class="btn btn-ghost" data-action="close-modal">Cancelar</button>' +
          '<button type="submit" class="btn btn-primary">Confirmar aprobación</button>' +
        '</div>' +
      '</form>'
    );
  }

  function openShareModal() {
    const url = location.href.split('#')[0];
    openModal(
      '<div class="modal-head">' +
        '<div><h2>Comparte el portal</h2><p class="modal-sub">Cada persona crea su cuenta y tú la activas.</p></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
      '</div>' +
      '<div class="modal-body">' +
        '<p class="confirm-copy">Envía este enlace a tu equipo. Cuando se registren, aparecerán en <strong>Cuentas pendientes</strong> para que las actives.</p>' +
        '<div class="share-row">' +
          '<input id="share-url" type="text" readonly value="' + esc(url) + '">' +
          '<button type="button" class="btn btn-primary" data-action="copy-link">' + icon('copy', 16) + ' Copiar</button>' +
        '</div>' +
        '<p class="field-help">Si el portal aún no está publicado, el enlace será local y no funcionará en otros equipos.</p>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button type="button" class="btn btn-ghost" data-action="close-modal">Cerrar</button>' +
      '</div>'
    );
  }

  function confirmDialog(opts) {
    openModal(
      '<div class="modal-head">' +
        '<div><h2>' + esc(opts.title) + '</h2></div>' +
        '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
      '</div>' +
      '<div class="modal-body"><p class="confirm-copy">' + opts.message + '</p></div>' +
      '<div class="modal-foot">' +
        '<button type="button" class="btn btn-ghost" data-action="close-modal">Cancelar</button>' +
        '<button type="button" class="btn ' + (opts.danger === false ? 'btn-primary' : 'btn-danger') + '" data-confirm>' + esc(opts.confirmLabel || 'Confirmar') + '</button>' +
      '</div>'
    );
    const confirmButton = modalRoot.querySelector('[data-confirm]');
    if (confirmButton) {
      confirmButton.addEventListener('click', async function () {
        if (confirmButton.disabled) return;
        setBusy(confirmButton, true, opts.busyLabel || 'Procesando…');
        try {
          if (typeof opts.onConfirm === 'function') await opts.onConfirm();
        } finally {
          if (confirmButton.isConnected) setBusy(confirmButton, false);
        }
      });
    }
  }

  function askDeleteTask(task) {
    confirmDialog({
      title: 'Eliminar tarea',
      message: 'Se eliminará <strong>«' + esc(task.title) + '»</strong> junto con sus comentarios. Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar tarea',
      busyLabel: 'Eliminando tarea…',
      onConfirm: async function () {
        try {
          await DB.deleteTask(task.id);
          closeModal();
          toast('Tarea eliminada', 'info');
          go('#/tareas');
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    });
  }

  function askDeleteUser(user) {
    if (!user || !state.user || user.id === state.user.id) return;
    confirmDialog({
      title: 'Eliminar usuario',
      message: 'Se eliminará la cuenta de <strong>' + esc(user.name) + '</strong> y su perfil. Sus tareas quedarán sin responsable. Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar usuario',
      busyLabel: 'Eliminando usuario…',
      onConfirm: async function () {
        try {
          await DB.deleteUser(user.id);
          closeModal();
          toast('Usuario eliminado', 'info');
          render();
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    });
  }

  // Toasts

  function toast(message, type, action) {
    const kinds = { success: 'checkCircle', error: 'alert', info: 'info' };
    const kind = type || 'success';
    const el = document.createElement('div');
    el.className = 'toast toast-' + kind;
    el.innerHTML =
      '<span class="toast-icon">' + icon(kinds[kind] || 'info', 18) + '</span>' +
      '<span class="toast-msg">' + esc(message) + '</span>' +
      (action ? '<button type="button" class="toast-action" data-action="' + esc(action.action) + '" data-id="' + esc(action.id || '') + '" data-prev="' + esc(action.prev || '') + '">' + esc(action.label) + '</button>' : '');
    toastRoot.appendChild(el);
    setTimeout(function () {
      el.classList.add('toast-out');
      setTimeout(function () { el.remove(); }, 220);
    }, action ? 6000 : 3800);
  }

  // Eventos: clic

  let recentEmojiOwner = null;
  let recentEmojiMemory = [];
  function recentEmojis() {
    const user = DB.getSessionUser();
    const owner = user && user.active ? user.id : null;
    if (owner !== recentEmojiOwner) {
      recentEmojiOwner = owner;
      recentEmojiMemory = [];
    }
    if (!owner || !EmojiShortcuts) return [];
    try {
      const raw = localStorage.getItem('portal360:emoji-recent:v1:' + owner);
      if (raw !== null) recentEmojiMemory = EmojiShortcuts.recent(JSON.parse(raw));
    } catch (error) { /* Private mode or malformed local preferences. */ }
    return recentEmojiMemory.slice();
  }
  function rememberEmoji(emoji) {
    const values = recentEmojis();
    if (!recentEmojiOwner || !EmojiShortcuts || !EmojiShortcuts.known(emoji)) return;
    recentEmojiMemory = EmojiShortcuts.recent(values,emoji);
    try { localStorage.setItem('portal360:emoji-recent:v1:' + recentEmojiOwner, JSON.stringify(recentEmojiMemory)); } catch(error) {}
  }
  function clearRecentEmojis() {
    recentEmojis();
    recentEmojiMemory=[];
    if(recentEmojiOwner) try { localStorage.removeItem('portal360:emoji-recent:v1:' + recentEmojiOwner); } catch(error) {}
  }
  function emojiPickerHTML() {
    return '<div class="emoji-picker" data-emoji-picker role="dialog" aria-label="Selector de emojis">' +
      '<div class="emoji-picker-head">' +
        '<input type="search" data-emoji-search placeholder="Buscar emoji" aria-label="Buscar emoji" autocomplete="off">' +
        '<button type="button" class="icon-btn" data-emoji-close aria-label="Cerrar selector de emojis">' + icon('x', 16) + '</button>' +
      '</div>' +
      '<div class="emoji-tabs" role="tablist" aria-label="Categorías de emojis">' +
        [{id:'recent',label:'Recientes'}].concat(EMOJI_GROUPS).map(function (group) {
          return '<button type="button" class="emoji-tab' + (group.id === emojiCategoryId ? ' active' : '') + '" data-emoji-category="' + group.id + '" role="tab" aria-selected="' + (group.id === emojiCategoryId) + '">' + esc(group.label) + '</button>';
        }).join('') +
      '</div>' +
      '<div class="emoji-recent-head" data-emoji-recent-head hidden><strong>Usados recientemente</strong><button type="button" class="btn btn-ghost btn-sm" data-emoji-clear>Limpiar</button></div>' +
      '<div class="emoji-grid" data-emoji-grid></div>' +
      '<p class="emoji-shortcut-hint">Escribe <code>:sob:</code> para 😭 o <code>:heart:</code> para ❤️.</p>' +
    '</div>';
  }

  function emojiSearchValue(value) {
    return String(value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/^:+|:+$/g, '')
      .trim();
  }

  function renderEmojiGrid() {
    if (!emojiPickerEl) return;
    const search = emojiPickerEl.querySelector('[data-emoji-search]');
    const grid = emojiPickerEl.querySelector('[data-emoji-grid]');
    if (!grid) return;
    const query = emojiSearchValue(search && search.value);
    let items;
    if (query) {
      items = EMOJI_GROUPS.reduce(function (all, group) { return all.concat(group.items); }, []).filter(function (item) {
        return emojiSearchValue(item[1]).indexOf(query) !== -1 || item[0].indexOf(query) !== -1 ||
          (EmojiShortcuts && EmojiShortcuts.aliases(item[0]).some(function(alias){return alias.indexOf(query.replace(/\s+/g,'_'))!==-1;}));
      });
    } else if (emojiCategoryId === 'recent') {
      const catalog = new Map(EMOJI_GROUPS.flatMap(function(group){return group.items;}).map(function(item){return [item[0],item];}));
      items = recentEmojis().map(function(emoji){return catalog.get(emoji);}).filter(Boolean);
    } else {
      const group = EMOJI_GROUPS.find(function (entry) { return entry.id === emojiCategoryId; }) || EMOJI_GROUPS[0];
      items = group ? group.items : [];
    }
    const recentHead=emojiPickerEl.querySelector('[data-emoji-recent-head]');
    if(recentHead)recentHead.hidden=!!query||emojiCategoryId!=='recent';
    grid.innerHTML = items.length
      ? items.map(function (item) {
          const shortcut = EmojiShortcuts ? EmojiShortcuts.primary(item[0]) : '';
          const description = item[1] + (shortcut ? ' · Atajo: :' + shortcut + ':' : '');
          return '<button type="button" class="emoji-item" data-emoji-value="' + esc(item[0]) + '" title="' + esc(description) + '" aria-label="' + esc(description) + '">' + esc(item[0]) + '</button>';
        }).join('')
      : '<p class="emoji-empty">' + (!query&&emojiCategoryId==='recent'?'Aquí aparecerán los emojis que utilices.':'Sin resultados.') + '</p>';
    emojiPickerEl.querySelectorAll('[data-emoji-category]').forEach(function (tab) {
      const active = tab.getAttribute('data-emoji-category') === emojiCategoryId;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
  }

  function openEmojiPicker(button) {
    if (!button) return;
    document.querySelectorAll('[data-emoji-trigger][aria-expanded="true"]').forEach(function (openButton) {
      openButton.setAttribute('aria-expanded', 'false');
    });
    emojiTargetId = button.getAttribute('data-emoji-target') || '';
    if (!emojiTargetId) return;
    if (!emojiPickerEl) {
      emojiPickerEl = document.createElement('div');
      emojiPickerEl.innerHTML = emojiPickerHTML();
      emojiPickerEl = emojiPickerEl.firstElementChild;
      document.body.appendChild(emojiPickerEl);
    } else {
      emojiPickerEl.hidden = false;
      const search = emojiPickerEl.querySelector('[data-emoji-search]');
      if (search) search.value = '';
    }
    emojiCategoryId = recentEmojis().length ? 'recent' : 'caritas';
    renderEmojiGrid();

    const rect = button.getBoundingClientRect();
    const width = Math.min(380, window.innerWidth - 16);
    emojiPickerEl.style.width = width + 'px';
    emojiPickerEl.style.left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)) + 'px';
    emojiPickerEl.style.top = '0px';
    emojiPickerEl.style.visibility = 'hidden';
    const height = emojiPickerEl.offsetHeight || 360;
    const below = rect.bottom + 8;
    const top = below + height <= window.innerHeight - 8 ? below : Math.max(8, rect.top - height - 8);
    emojiPickerEl.style.top = top + 'px';
    emojiPickerEl.style.visibility = '';
    button.setAttribute('aria-expanded', 'true');
    const search = emojiPickerEl.querySelector('[data-emoji-search]');
    if (search) setTimeout(function () { search.focus(); }, 30);
  }

  function closeEmojiPicker() {
    if (!emojiPickerEl) return;
    emojiPickerEl.hidden = true;
    document.querySelectorAll('[data-emoji-trigger][aria-expanded="true"]').forEach(function (button) {
      button.setAttribute('aria-expanded', 'false');
    });
    emojiTargetId = '';
  }

  function insertEmojiAtCursor(emoji) {
    const input = emojiTargetId ? document.getElementById(emojiTargetId) : null;
    if (!input) {
      closeEmojiPicker();
      return;
    }
    if (RichText.insertText(input, emoji, function(){rememberEmoji(emoji);})) {
      closeEmojiPicker();
      return;
    }
    const start = typeof input.selectionStart === 'number' ? input.selectionStart : input.value.length;
    const end = typeof input.selectionEnd === 'number' ? input.selectionEnd : start;
    const next=input.value.slice(0,start)+emoji+input.value.slice(end);
    if(input.maxLength>=0&&next.length>input.maxLength){toast('El texto alcanzó su límite de caracteres.','info');return;}
    input.value = next;
    rememberEmoji(emoji);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
    const cursor = start + emoji.length;
    if (typeof input.setSelectionRange === 'function') input.setSelectionRange(cursor, cursor);
    closeEmojiPicker();
  }

  async function onClick(event) {
    const rowTaskLink = event.target.closest ? event.target.closest('a.task-row[href]') : null;
    if (rowTaskLink && (event.button === 0 || event.button === undefined) && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && !event.defaultPrevented) {
      const rowTaskId = taskIdFromRowLink(rowTaskLink);
      if (rowTaskId) prepareTaskSharedElement(rowTaskLink, rowTaskId);
    }
    if (!event.target.closest('.portal-notification-anchor')) closeNotificationPopover(false);
    if (event.target.classList && event.target.classList.contains('modal-backdrop')) {
      closeModal();
      return;
    }

    const emojiTrigger = event.target.closest('[data-emoji-trigger]');
    if (emojiTrigger) {
      event.preventDefault();
      openEmojiPicker(emojiTrigger);
      return;
    }

    if(event.target.closest('[data-emoji-clear]')) {
      clearRecentEmojis();renderEmojiGrid();return;
    }
    if (event.target.closest('[data-emoji-close]')) {
      closeEmojiPicker();
      return;
    }

    const emojiValue = event.target.closest('[data-emoji-value]');
    if (emojiValue) {
      insertEmojiAtCursor(emojiValue.getAttribute('data-emoji-value'));
      return;
    }

    const emojiCategory = event.target.closest('[data-emoji-category]');
    if (emojiCategory) {
      emojiCategoryId = emojiCategory.getAttribute('data-emoji-category');
      renderEmojiGrid();
      return;
    }

    if (emojiPickerEl && !event.target.closest('[data-emoji-picker]')) closeEmojiPicker();

    const target = event.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;

    switch (action) {
      case 'special-history':
        await openSpecialHistory(Math.max(0,Number(target.dataset.page)||0));
        break;
      case 'special-compose':
        openSpecialCompose(null);
        break;
      case 'special-view':
      case 'special-edit': {
        const context = specialSession, generation = modalGeneration;
        try {
          const item = await DB.specialMessageGet(target.dataset.id);
          if (!specialCurrent(context) || generation !== modalGeneration) break;
          if (action === 'special-edit') openSpecialCompose(item);
          else await showSpecialMessage(item,false,context);
        } catch (err) { if (specialCurrent(context)) toast('Detalle no disponible.','error'); }
        break;
      }
      case 'special-cancel': {
        const context = specialSession, id = target.dataset.id;
        if (!specialCurrent(context) || context.role !== 'sender') break;
        confirmDialog({title:'Cancelar detalle',message:'El detalle dejará de estar disponible para entrega.',confirmLabel:'Cancelar detalle',onConfirm:async function () {
          try {
            if (!specialCurrent(context)) return;
            await DB.specialMessageAction({p_action:'cancel',p_message_id:id});
            if (specialCurrent(context)) await openSpecialHistory(0);
          } catch (err) { if (specialCurrent(context)) toast('No se pudo cancelar.','error'); }
        }});
        break;
      }
      case 'special-resend': {
        const context = specialSession, id = target.dataset.id;
        if (!specialCurrent(context) || context.role !== 'sender') break;
        confirmDialog({
          title:'Reenviar detalle',
          message:'El mismo detalle quedará pendiente para el próximo inicio de sesión de la destinataria, si tiene activadas las sorpresas. El contenido, las fotos y el historial se conservarán.',
          confirmLabel:'Reenviar',
          busyLabel:'Reenviando…',
          danger:false,
          onConfirm:async function () {
            const generation = modalGeneration;
            try {
              if (!specialCurrent(context) || context.role !== 'sender') return;
              const result = await DB.specialMessageAction({p_action:'resend',p_message_id:id});
              if (!result || result.ok !== true) throw new Error('Reenvío no confirmado.');
              if (specialCurrent(context) && generation === modalGeneration) {
                toast('Detalle listo para volver a mostrarse.','success');
                await openSpecialHistory(0);
              }
            } catch (err) {
              if (specialCurrent(context) && generation === modalGeneration) toast('No se pudo reenviar el detalle.','error');
            }
          }
        });
        break;
      }
      case 'special-delete': {
        const context = specialSession, id = target.dataset.id;
        if (!specialCurrent(context) || context.role !== 'sender') break;
        confirmDialog({
          title:'Eliminar detalle',
          message:'El detalle y sus fotos desaparecerán de ambos historiales. Si ya fue visto, no es posible deshacer lo que la destinataria haya leído o guardado. Esta acción no se puede deshacer.',
          confirmLabel:'Eliminar definitivamente',
          busyLabel:'Eliminando…',
          onConfirm:async function () {
            try {
              if (!specialCurrent(context)) return;
              await DB.deleteSpecialMessage(id);
              if (specialCurrent(context)) {
                toast('Detalle eliminado.','success');
                await openSpecialHistory(0);
              }
            } catch (err) {
              if (specialCurrent(context)) {
                toast('No se completó la eliminación. Reintenta desde el historial.','error');
                await openSpecialHistory(0);
              }
            }
          }
        });
        break;
      }
      case 'special-preference': {
        const context = specialSession;
        if (!specialCurrent(context) || context.role !== 'recipient') break;
        try {
          await DB.specialMessageAction({p_action:'preference',p_popup_enabled:target.dataset.enabled === 'true'});
          if (specialCurrent(context)) toast('Preferencia guardada.','success');
        } catch (err) { if (specialCurrent(context)) toast('No se pudo guardar la preferencia.','error'); }
        break;
      }
      case 'profile-preview':
        event.preventDefault();event.stopPropagation();
        await openProfilePreview(target.dataset.id,target);
        break;
      case 'portal-notification-toggle':
        await openNotificationPopover(false);
        break;
      case 'portal-notification-retry':
        await openNotificationPopover(true);
        break;
      case 'portal-notification-close':
        closeNotificationPopover(true);
        break;
      case 'portal-notifications':
        await openNotificationCenter(Math.max(0,Number(target.dataset.page)||0));
        break;
      case 'portal-notification-open': {
        const context=notificationState,generation=modalGeneration,destination=target.dataset.target;
        if (!notificationCurrent(context)) break;
        try {
          await DB.portalNotificationRead(target.dataset.id);
          if (!notificationCurrent(context)||generation!==modalGeneration) break;
          closeNotificationPopover(false);closeModal();void refreshNotificationCount(true);
          if (destination==='#/espacio'&&isPrivateSpaceUser(state.user)) go(destination);
          else if (/^#\/tarea\/[0-9a-f-]{36}$/i.test(destination)) go(destination);
        } catch(error) { if(notificationCurrent(context)) toast('Notificación no disponible.','error'); }
        break;
      }
      case 'portal-notification-mark-read':
      case 'portal-notification-dismiss':
      case 'portal-notifications-dismiss-read': {
        const context=notificationState,generation=modalGeneration;
        const fromPopover=!!target.closest('.portal-notification-popover');
        const action=target.dataset.action;
        if (!notificationCurrent(context)||target.disabled) break;
        target.disabled=true;
        try {
          if(action==='portal-notification-mark-read')await DB.portalNotificationRead(target.dataset.id);
          else if(action==='portal-notification-dismiss')await DB.portalNotificationDismiss(target.dataset.id);
          else await DB.portalNotificationsDismissRead();
          if (!notificationCurrent(context)) break;
          void refreshNotificationCount(true);
          if(generation!==modalGeneration)break;
          if(fromPopover){const panel=document.getElementById('portal-notification-popover');if(panel&&!panel.hidden)await openNotificationPopover(true);}
          else if(modalRoot.querySelector('.portal-notification-modal'))await openNotificationCenter(0);
        } catch(error) {
          if(notificationCurrent(context))toast('No se pudo actualizar la notificación.','error');
        } finally {target.disabled=false;}
        break;
      }
      case 'portal-notifications-read-all': {
        const context=notificationState,generation=modalGeneration;
        const fromPopover=!!target.closest('.portal-notification-popover');
        if (!notificationCurrent(context)) break;
        try {
          await DB.portalNotificationsReadAll();
          if (!notificationCurrent(context)||generation!==modalGeneration) break;
          void refreshNotificationCount(true);
          if(fromPopover){const panel=document.getElementById('portal-notification-popover');if(panel&&!panel.hidden)await openNotificationPopover(true);}
          else await openNotificationCenter(0);
        } catch(error) { if(notificationCurrent(context)) toast('No se pudieron marcar como leídas.','error'); }
        break;
      }
      case 'cv-filter-new':
        cvFilterModal(null);
        break;
      case 'cv-filter-edit': {
        const filter = DB.getCvFilters().find(function (item) { return item.id === target.dataset.id; });
        if (filter) cvFilterModal(filter);
        break;
      }
      case 'cv-filter-delete': {
        const filter = DB.getCvFilters().find(function (item) { return item.id === target.dataset.id; });
        if (filter) askDeleteCvFilter(filter);
        break;
      }
      case 'cv-filter-select':
        if(state.cv.deletingBatch)break;
        state.cv.selectedDeleteIds=[];
        state.cv.selectedFilterId = target.dataset.filterId || 'all';
        render();
        break;
      case 'cv-tab': {
        if(state.cv.deletingBatch)break;
        state.cv.selectedDeleteIds=[];
        state.cv.tab = target.dataset.tab || 'upload';
        if (state.cv.tab === 'upload' && !CvCore.canManageCv(state.user)) {
          state.cv.tab = 'results';
        }
        state.cv.highlight = '';
        render();
        setTimeout(function () {
          const tab = document.getElementById('cv-tab-' + state.cv.tab);
          if (tab) tab.focus();
        }, 0);
        break;
      }

      case 'cv-pick': {
        if (state.cv.busy) break;
        if (!CvCore.canManageCv(state.user)) {
          toast('Solo un administrador de RH puede cargar CVs.', 'error');
          break;
        }
        const input = document.getElementById('cv-file-input');
        if (input) input.click();
        break;
      }

      case 'cv-remove':
        removeCvQueueItem(target.dataset.key);
        break;

      case 'cv-clear':
        clearCvQueue();
        break;

      case 'cv-submit':
        await startCvBatch();
        break;

      case 'cv-retry':
        await retryCvDocument(target.dataset.id);
        break;

      case 'cv-result-toggle': {
        const id = target.dataset.id;
        state.cv.expanded = CvCore.toggleCvResultExpanded(state.cv.expanded, id);
        const expanded = CvCore.isCvResultExpanded(state.cv.expanded, id);
        const card = target.closest('[data-cv-result]');
        const body = card && card.querySelector('.cv-result-body');
        const button = card && card.querySelector('[data-action="cv-result-toggle"]');

        if (body && button) {
          body.hidden = !expanded;
          button.setAttribute('aria-expanded', expanded ? 'true' : 'false');
          button.innerHTML = icon(expanded ? 'eyeOff' : 'eye', 15) +
            (expanded ? ' Ocultar ficha' : ' Ver ficha');
          button.focus();
        } else {
          render();
        }
        break;
      }

      case 'cv-download':
        await downloadCvOriginal(target.dataset.id);
        break;

      case 'cv-delete-selected':
        askDeleteSelectedCvs();
        break;
      case 'cv-delete': {
        const cvDoc = DB.getCvDocument(target.dataset.id);
        if (cvDoc) {
          askDeleteCvDocument(cvDoc);
        } else {
          const queued = state.cv.queue.find(function (item) { return item.documentId === target.dataset.id; });
          if (queued) {
            askDeleteCvDocument({ id: queued.documentId, fileName: queued.meta.name, candidateName: '' });
          }
        }
        break;
      }

      case 'cv-view':
        focusCvResult(target.dataset.id);
        break;

      case 'cv-edit-profile': {
        const cvDoc = DB.getCvDocument(target.dataset.id);
        if (cvDoc) openCvProfileEditModal(cvDoc);
        break;
      }

      case 'cv-assistant': {
        const cvDoc = DB.getCvDocument(target.dataset.id);
        if (cvDoc) openCvAssistantModal(cvDoc);
        break;
      }

      case 'cv-reload':
        reloadCvView();
        break;

      case 'toggle-nav':
        document.getElementById('app-shell').classList.toggle('nav-open');
        break;

      case 'close-nav':
        document.getElementById('app-shell').classList.remove('nav-open');
        break;

      case 'close-modal':
        closeModal();
        break;

      case 'stat-tasks':
        openStatTasksModal(target.dataset.statKind, target.dataset.statLabel);
        break;

      case 'toggle-pass':
        togglePassword(target);
        break;

      case 'new-task':
        openTaskModal({ status: target.dataset.status || 'todo' });
        break;

      case 'new-resource':
        openResourceModal(null);
        break;

      case 'toggle-resource-favorites':
        state.resources.favoritesOnly = !state.resources.favoritesOnly;
        render();
        break;

      case 'toggle-resource-favorite':
        try {
          await DB.toggleResourceFavorite(target.dataset.id);
          refreshResources();
        } catch (err) {
          toast(err.message || 'No se pudo actualizar el favorito.', 'error');
        }
        break;

      case 'edit-resource': {
        const resource = DB.getResource(target.dataset.id);
        if (resource) openResourceModal(resource);
        break;
      }

      case 'delete-resource': {
        const resource = DB.getResource(target.dataset.id);
        if (resource) askDeleteResource(resource);
        break;
      }

      case 'library-category':
        state.library.category = target.dataset.category || 'all';
        state.library.folderId = null;
        render();
        break;

      case 'library-folder':
        state.library.folderId = target.dataset.id || null;
        refreshLibrary();
        break;

      case 'clear-library-filters':
        state.library.q = '';
        state.library.category = 'all';
        state.library.folderId = null;
        render();
        break;

      case 'new-library-document':
        openLibraryDocumentModal(null);
        break;

      case 'edit-library-document': {
        const doc = DB.getLibraryDocument(target.dataset.id);
        if (doc) openLibraryDocumentModal(doc);
        break;
      }

      case 'delete-library-document': {
        const doc = DB.getLibraryDocument(target.dataset.id);
        if (doc) askDeleteLibraryDocument(doc);
        break;
      }

      case 'new-library-folder':
        openLibraryFolderModal();
        break;

      case 'new-library-version': {
        const doc = DB.getLibraryDocument(target.dataset.id);
        if (doc) openLibraryVersionModal(doc);
        break;
      }

      case 'library-versions': {
        const doc = DB.getLibraryDocument(target.dataset.id);
        if (doc) openLibraryVersionsModal(doc);
        break;
      }

      case 'preview-library-version':
        await openLibraryPdfPreview(target.dataset.id);
        break;

      case 'print-library-pdf':
        printLibraryPdf();
        break;

      case 'toggle-library-pdf-fullscreen': {
        const modal = modalRoot.querySelector('.modal-pdf');
        if (!modal) break;
        const expanded = modal.classList.toggle('modal-pdf-fullscreen');
        const button = modal.querySelector('[data-action="toggle-library-pdf-fullscreen"]');
        if (button) {
          button.textContent = expanded ? 'Salir de pantalla completa' : 'Pantalla completa';
          button.setAttribute('aria-pressed', expanded ? 'true' : 'false');
        }
        break;
      }

      case 'gallery-prev':
        await moveImageGallery(-1);
        break;

      case 'gallery-next':
        await moveImageGallery(1);
        break;

      case 'download-library-version':
        await downloadLibraryVersion(target.dataset.id);
        break;

      case 'delete-comment': {
        const task = DB.getTask(target.dataset.taskId);
        const comment = task && task.comments.find(function (item) { return item.id === target.dataset.id; });
        if (!comment || !state.user || !state.user.id || comment.userId !== state.user.id) break;
        confirmDialog({
          title: 'Eliminar mi comentario',
          message: 'Este comentario se eliminará de la tarea. Esta acción no se puede deshacer.',
          confirmLabel: 'Eliminar comentario',
          onConfirm: async function () {
            try {
              await DB.deleteComment(task.id, comment.id);
              closeModal();
              toast('Comentario eliminado', 'info');
              render();
            } catch (err) { toast(err.message, 'error'); }
          }
        });
        break;
      }

      case 'new-space-entry':
        openPrivateSpaceModal(null);
        break;

      case 'edit-space-entry': {
        const entry = DB.getPrivateSpaceEntry(target.dataset.id);
        if (entry) openPrivateSpaceModal(entry);
        break;
      }

      case 'delete-space-entry': {
        const entry = DB.getPrivateSpaceEntry(target.dataset.id);
        if (entry) askDeletePrivateSpaceEntry(entry);
        break;
      }

      case 'toggle-space-reaction':
        await togglePrivateSpaceReaction(target.dataset.id, target);
        break;

      case 'toggle-space-replies':
        togglePrivateSpaceReplies(target.dataset.id);
        break;

      case 'reply-space-entry':
        focusPrivateSpaceReply(target.dataset.id);
        break;

      case 'edit-space-reply': {
        const reply = DB.getPrivateSpaceReply(target.dataset.id);
        if (reply) openPrivateSpaceReplyModal(reply);
        break;
      }

      case 'delete-space-reply': {
        const reply = DB.getPrivateSpaceReply(target.dataset.id);
        if (reply) askDeletePrivateSpaceReply(reply);
        break;
      }

      case 'remove-space-photo':
        if (target.dataset.photoKind === 'pending') {
          removePrivateSpacePendingPhoto(Number(target.dataset.photoIndex));
        } else {
          markPrivateSpacePhotoForRemoval(target.dataset.photoId);
        }
        break;

      case 'preview-space-photo':
        await openPrivateSpacePhoto(target.dataset.id, target.dataset.entryId);
        break;

      case 'open-task':
        if (Date.now() < suppressOpenUntil) break;
        prepareTaskSharedElement(target, target.dataset.taskId);
        go('#/tarea/' + target.dataset.taskId);
        break;

      case 'load-more-list':
        loadMoreList();
        break;

      case 'load-more-board':
        loadMoreBoard(target.dataset.status);
        break;

      case 'edit-task': {
        const task = DB.getTask(target.dataset.id);
        if (task) openTaskModal({ task: task });
        break;
      }

      case 'delete-task': {
        const task = DB.getTask(target.dataset.id);
        if (task) askDeleteTask(task);
        break;
      }

      case 'avatar-presets':
        await openAvatarPresets();
        break;
      case 'avatar-preset-select':
        await selectAvatarPreset(target);
        break;
      case 'choose-avatar': {
        const input = document.getElementById('avatar-input');
        if (input) input.click();
        break;
      }

      case 'save-avatar': {
        if (!pendingAvatarFile) break;
        setBusy(target, true, 'Guardando...');
        try {
          await DB.uploadAvatar(pendingAvatarFile);
          state.user = DB.getUser(state.user.id) || state.user;
          closeModal();
          toast('Foto de perfil actualizada');
          render();
        } catch (err) {
          setBusy(target, false);
          showFormError(modalRoot, err.message || 'No se pudo guardar la foto.');
        }
        break;
      }

      case 'preview-current-avatar': {
        const me = DB.getUser(state.user.id) || state.user;
        if (!me || !me.avatarUrl) break;
        openModal(
          '<div class="modal-head">' +
            '<div><h2>Foto de perfil</h2><p class="modal-sub">' + esc(me.name) + '</p></div>' +
            '<button type="button" class="icon-btn" data-action="close-modal" aria-label="Cerrar">' + icon('x', 18) + '</button>' +
          '</div>' +
          '<div class="modal-body avatar-preview-body">' +
            '<div class="avatar-preview avatar-preview-lg"><img src="' + esc(me.avatarUrl) + '" alt="Foto de perfil de ' + esc(me.name) + '"></div>' +
          '</div>' +
          '<div class="modal-foot">' +
            '<button type="button" class="btn btn-ghost" data-action="close-modal">Cerrar</button>' +
          '</div>'
        );
        break;
      }

      case 'remove-avatar':
        confirmDialog({
          title: 'Quitar foto de perfil',
          message: 'Se quitará tu foto y volverás a usar tus iniciales.',
          confirmLabel: 'Quitar foto',
          busyLabel: 'Eliminando foto…',
          onConfirm: async function () {
            try {
              await DB.removeAvatar();
              state.user = DB.getUser(state.user.id) || state.user;
              closeModal();
              toast('Foto eliminada', 'info');
              render();
            } catch (err) {
              toast(err.message || 'No se pudo quitar la foto.', 'error');
            }
          }
        });
        break;

      case 'delete-user': {
        const user = DB.getUser(target.dataset.id);
        if (user) askDeleteUser(user);
        break;
      }

      case 'preview-attachment':
        await openAttachmentPreview(target.dataset.id, target.dataset.taskId);
        break;

      case 'download-attachment':
        try {
          const url = await DB.getAttachmentUrl(target.dataset.id);
          const link = document.createElement('a');
          link.href = url;
          link.target = '_blank';
          link.rel = 'noopener';
          document.body.appendChild(link);
          link.click();
          link.remove();
        } catch (err) {
          toast(err.message || 'No se pudo abrir el adjunto.', 'error');
        }
        break;

      case 'delete-attachment':
        askDeleteAttachment(target.dataset.id, target.dataset.name || 'archivo');
        break;

      case 'quick-done': {
        const task = DB.getTask(target.dataset.id);
        if (!task) break;
        const previousStatus = task.status;
        try {
          await DB.updateTask(task.id, { status: 'done' });
          toast('Tarea completada', 'success', { label: 'Deshacer', action: 'undo-done', id: task.id, prev: previousStatus });
          render();
        } catch (err) {
          toast(err.message, 'error');
        }
        break;
      }

      case 'undo-done': {
        try {
          await DB.updateTask(target.dataset.id, { status: target.dataset.prev || 'todo' });
          const el = target.closest('.toast');
          if (el) el.remove();
          toast('Cambio deshecho', 'info');
          render();
        } catch (err) {
          toast(err.message, 'error');
        }
        break;
      }

      case 'logout':
        destroyInventoryMount();
        resetSpecialSession(null);
        resetNotifications(null);
        await DB.logout();
        if (window.SplanTool && window.SplanTool.reset) window.SplanTool.reset();
        state.user = null;
        state.authMode = 'login';
        state.authNotice = null;
        state.dashboardScope = 'mine';
        state.preferences = {};
        state.reflectionIndex = null;
        resetTaskViewState();
        state.privateRepliesOpen = {};
        state.privateReplyDrafts = {};
        state.cv.tab = 'upload';
        state.cv.selectedDeleteIds=[];
        state.cv.deletingBatch=null;
        state.cv.queue = [];
        state.cv.rejected = [];
        state.cv.busy = false;
        clearCvNotice();
        state.cv.expanded = {};
        state.cv.error = '';
        state.cv.loading = false;
        state.cv.loaded = false;
        state.cv.processing = {};
    
        state.cv.highlight = '';
        state.library = { q: '', category: 'all', department: '', folderId: null };
        applyColorPreferences({});
        document.documentElement.setAttribute('data-density', 'comfortable');
        document.documentElement.setAttribute('data-sidebar', 'expanded');
        closeModal();
        try {
          history.replaceState(null, '', location.pathname + location.search + '#/');
        } catch (err) { location.hash = '#/'; }
        renderAuth();
        toast('Sesión cerrada', 'info');
        break;

      case 'toggle-theme': {
        const nextTheme = themePreference === 'light' ? 'dark' : themePreference === 'dark' ? 'system' : 'light';
        applyThemePreference(nextTheme, true);
        try {
          await DB.updatePreferences({ theme: nextTheme });
        } catch (err) {
          toast(err.message || 'No se pudo guardar el tema.', 'error');
        }
        break;
      }

      case 'dashboard-scope':
        if (!isSuperAdmin(state.user)) break;
        state.dashboardScope = target.dataset.scope === 'all' ? 'all' : 'mine';
        render();
        break;

      case 'go-user-tasks':
        state.list = freshListState({ assignee: target.dataset.id });
        go('#/tareas');
        break;

      case 'share-portal':
        openShareModal();
        break;

      case 'copy-link': {
        const input = document.getElementById('share-url');
        const text = input ? input.value : location.href.split('#')[0];
        try {
          await navigator.clipboard.writeText(text);
          toast('Enlace copiado');
        } catch (err) {
          if (input) {
            input.focus();
            input.select();
            try { document.execCommand('copy'); toast('Enlace copiado'); }
            catch (copyErr) { toast('Copia el enlace manualmente.', 'info'); }
          }
        }
        break;
      }

      case 'edit-user': {
        const user = DB.getUser(target.dataset.id);
        if (user) openUserModal(user);
        break;
      }

      case 'approve-user': {
        if (!isSuperAdmin(state.user)) {
          toast('Solo el administrador general puede aprobar cuentas.', 'error');
          break;
        }
        const user = DB.getUser(target.dataset.id);
        if (user && !user.active) openApproveUserModal(user);
        break;
      }

      case 'toggle-user-active': {
        const user = DB.getUser(target.dataset.id);
        if (!user) break;
        if (target.dataset.next === '1') {
          if (isSuperAdmin(state.user) && !user.active) openApproveUserModal(user);
          else toast('Solo el administrador general puede aprobar cuentas.', 'error');
          break;
        }
        try {
          await DB.setUserActive(user.id, false);
          toast('Usuario desactivado');
          render();
        } catch (err) {
          toast(err.message, 'error');
        }
        break;
      }

      case 'remove-assignee': {
        const form = target.closest('form');
        if (!form) break;
        const checkbox = form.querySelector('input[name="assigneeIds"][value="' + target.dataset.id + '"]');
        if (checkbox) checkbox.checked = false;
        const picker = form.querySelector('[data-assignee-picker]');
        if (picker) updateAssigneePicker(picker, selectedAssigneeIds(form), false);
        break;
      }

      case 'reset-colors': {
        const form = target.closest('form[data-form="preferences"]');
        if (form) resetAppearance(form);
        break;
      }

      case 'export-data':
        downloadBackup();
        break;

      case 'retry-boot':
        bootApp();
        break;

      case 'retry-route-data':
        routeDataError = null;
        routeDataRequest = null;
        render();
        break;

      case 'retry-inventory-module':
        retryInventoryModule();
        break;

      case 'retry-pending':
        await retryPending();
        break;

      case 'show-signup':
        state.authMode = 'signup';
        state.authNotice = null;
        renderAuth();
        break;

      case 'show-login':
        state.authMode = 'login';
        state.authNotice = null;
        renderAuth();
        break;

      case 'auth-back':
        state.authNotice = null;
        state.authMode = 'login';
        renderAuth();
        break;

      case 'clear-resource-filters':
        state.resources = { q: '', category: 'all', favoritesOnly: false };
        render();
        break;

      case 'clear-board-filters':
        state.board = freshBoardState();
        render();
        document.querySelectorAll('#board-results .board-col-body').forEach(function (column) {
          column.scrollTop = 0;
        });
        break;

      case 'clear-list-filters':
        state.list = freshListState();
        render();
        break;

      default:
        break;
    }
  }

  function togglePassword(button) {
    const wrap = button.closest('.input-wrap');
    const input = wrap ? wrap.querySelector('input') : null;
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    button.innerHTML = icon(show ? 'eyeOff' : 'eye', 18);
    button.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
  }

  // Eventos: formularios

  async function onSubmit(event) {
    const form = event.target.closest('form[data-form]');
    if (!form) return;
    event.preventDefault();
    if (form.dataset.submitting === 'true') return;
    if (!RichText.validateForm(form)) return;
    clearFormError(form);

    const kind = form.dataset.form;
    const button = form.querySelector('button[type="submit"]');
    const labels = {
      login: 'Entrando…',
      signup: 'Creando cuenta…',
      task: form.dataset.id ? 'Guardando tarea…' : 'Creando tarea…',
      comment: 'Enviando…',
      user: 'Guardando cambios…',
      'approve-user': 'Activando cuenta…',
      profile: 'Guardando perfil…',
      'profile-pass': 'Actualizando contraseña…',
      preferences: 'Guardando preferencias…',
      resource: form.dataset.id ? 'Guardando recurso…' : 'Creando recurso…',
      'private-space': 'Guardando…',
      'special-message': 'Publicando detalle…',
      'private-quick-note': 'Guardando…',
      'private-space-reply': 'Enviando…',
      'private-space-reply-edit': 'Guardando…',
      'library-document': 'Guardando documento…',
      'library-folder': 'Guardando carpeta…',
      'library-version': 'Guardando versión…',
      'cv-profile-name': 'Guardando nombre…',
      'cv-filter': 'Guardando filtro…',
    };
    const handlers = {
      login: handleLogin,
      signup: handleSignup,
      task: handleTaskForm,
      comment: handleComment,
      user: handleUserForm,
      'approve-user': handleApproveUser,
      profile: handleProfile,
      'profile-pass': handleProfilePassword,
      preferences: handlePreferences,
      resource: handleResourceForm,
      'private-space': handlePrivateSpaceForm,
      'special-message': handleSpecialMessageForm,
      'private-quick-note': handlePrivateQuickNote,
      'private-space-reply': handlePrivateSpaceReply,
      'private-space-reply-edit': handlePrivateSpaceReplyEdit,
      'library-document': handleLibraryDocumentForm,
      'library-folder': handleLibraryFolderForm,
      'library-version': handleLibraryVersionForm,
      'cv-profile-name': handleCvProfileNameForm,
      'cv-filter': handleCvFilterForm,
    };
    const handler = handlers[kind];
    if (!handler) return;

    form.dataset.submitting = 'true';
    if (button) setBusy(button, true, labels[kind] || 'Procesando…');
    try {
      await handler(form);
    } finally {
      delete form.dataset.submitting;
      if (button && button.isConnected) setBusy(button, false);
    }
  }

  async function handleLogin(form) {
    const data = new FormData(form);
    const email = String(data.get('email') || '').trim();
    const password = String(data.get('password') || '');
    const button = form.querySelector('button[type="submit"]');

    if (!email || !password) {
      showFormError(form, 'Completa tu correo y tu contraseña.');
      return;
    }

    setBusy(button, true, 'Entrando...');
    const result = await DB.login(email, password);
    setBusy(button, false);

    if (result.status === 'error') {
      showFormError(form, result.error || 'No se pudo iniciar sesión.');
      const pass = form.querySelector('[name="password"]');
      if (pass) pass.focus();
      return;
    }

    state.user = DB.getSessionUser();
    if (result.status === 'pending') {
      state.authNotice = null;
      renderPending();
      toast('Tu cuenta está pendiente de aprobación', 'info');
      return;
    }

    toast('Hola, ' + state.user.name);
    applyUserPreferences(state.user);
    if (!applyDefaultView()) go('#/');
  }

  async function handleSignup(form) {
    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    const email = String(data.get('email') || '').trim();
    const password = String(data.get('password') || '');
    const confirm = String(data.get('confirm') || '');
    const button = form.querySelector('button[type="submit"]');

    if (!name || !email || !password) {
      showFormError(form, 'Completa todos los campos.');
      return;
    }
    if (password !== confirm) {
      showFormError(form, 'Las contraseñas no coinciden.');
      return;
    }

    setBusy(button, true, 'Creando cuenta...');
    const result = await DB.signup(name, email, password);
    setBusy(button, false);

    if (result.status === 'error') {
      showFormError(form, result.error || 'No se pudo crear la cuenta.');
      return;
    }

    if (result.status === 'confirm') {
      state.authMode = 'login';
      state.authNotice = {
        eyebrow: 'Revisa tu correo',
        title: 'Confirma tu cuenta',
        icon: 'mail',
        text: 'Te enviamos un enlace de confirmación a <strong>' + esc(result.email) + '</strong>.<br>Abre el enlace y después inicia sesión.'
      };
      renderAuth();
      return;
    }

    if (result.status === 'created') {
      state.user = null;
      state.authMode = 'login';
      state.authNotice = {
        eyebrow: 'Cuenta creada',
        title: 'Solicitud registrada',
        icon: 'check',
        text: 'Su cuenta se creó correctamente. El administrador podrá revisar tu solicitud y aprobar tu acceso.' +
          '<br>No es necesario registrarse de nuevo; podrás iniciar sesión cuando tu cuenta esté activa.'
      };
      renderAuth();
      return;
    }

    state.user = DB.getSessionUser();
    if (result.status === 'pending') {
      renderPending();
      toast('Tu cuenta quedó pendiente de aprobación', 'info');
      return;
    }

    toast('Bienvenido, ' + state.user.name);
    applyUserPreferences(state.user);
    if (!applyDefaultView()) go('#/');
  }

  async function retryPending() {
    const result = await DB.retryPending();
    if (result.status === 'ready') {
      state.user = DB.getSessionUser();
      applyUserPreferences(state.user);
      toast('Tu cuenta ya está activa');
      if (!applyDefaultView()) go('#/');
    } else if (result.status === 'pending') {
      state.user = DB.getSessionUser() || result.profile;
      renderPending();
      toast('Aún está pendiente de aprobación', 'info');
    } else if (result.status === 'anon') {
      state.user = null;
      renderAuth();
    } else {
      toast(result.error || 'No se pudo comprobar tu cuenta.', 'error');
    }
  }

  async function handleTaskForm(form) {
    const id = form.dataset.id;
    const data = new FormData(form);
    const title = String(data.get('title') || '').trim();

    if (!title) {
      showFormError(form, 'El título de la tarea es obligatorio.');
      return;
    }

    const picker = form.querySelector('[data-assignee-picker]');
    const assigneeIds = data.getAll('assigneeIds').map(function (value) { return String(value); }).filter(Boolean);
    const existingTask = id ? DB.getTask(id) : null;
    const formDepartment = String(data.get('department') || (existingTask ? existingTask.department : 'general'));
    if (picker && existingTask && formDepartment === existingTask.department) {
      // Conserva responsables ya asignados que no aparecen en el selector
      // (inactivos o fuera del área) para no borrarlos al editar otros campos.
      const selectableIds = assignableUsersFor(formDepartment, !!existingTask).map(function (user) { return user.id; });
      taskAssigneeIds(existingTask).forEach(function (assigneeId) {
        if (selectableIds.indexOf(assigneeId) === -1 && assigneeIds.indexOf(assigneeId) === -1) {
          assigneeIds.push(assigneeId);
        }
      });
    }
    if (picker && !assigneeIds.length) {
      showFormError(form, 'Selecciona al menos un responsable.');
      return;
    }

    const payload = {
      title: title,
      description: String(data.get('description') || ''),
      status: String(data.get('status') || 'todo'),
      priority: String(data.get('priority') || 'medium')
    };
    // En edición solo se envía el área cuando la persona puede elegir responsables;
    // así un responsable no administrador no altera la lista sin querer.
    if (!id || picker) payload.department = formDepartment;
    if (picker) payload.assigneeIds = assigneeIds;

    try {
      if (id) {
        await DB.updateTask(id, payload);
        closeModal();
        toast('Cambios guardados');
        go('#/tarea/' + id);
      } else {
        const task = await DB.createTask(payload, state.user.id);
        closeModal();
        toast('Tarea creada');
        go('#/tarea/' + task.id);
      }
    } catch (err) {
      showFormError(form, err.message || 'No se pudo guardar la tarea.');
    }
  }

  async function handleComment(form) {
    const data = new FormData(form);
    const body = String(data.get('body') || '').trim();
    if (!body) {
      const textarea = form.querySelector('textarea');
      if (textarea) RichText.focusField(textarea);
      return;
    }
    try {
      await DB.addComment(form.dataset.id, state.user.id, body);
      delete state.commentDrafts[form.dataset.id];
      form.reset();
      render();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function handleUserForm(form) {
    const id = form.dataset.id;
    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    const roleValue = String(data.get('role') || 'member');
    const department = String(data.get('department') || 'general');
    const button = form.querySelector('button[type="submit"]');

    if (!name) {
      showFormError(form, 'Completa el nombre.');
      return;
    }

    const patch = { name: name };
    if (isSuperAdmin(state.user)) {
      patch.role = roleValue === 'member' ? 'member' : 'admin';
      patch.isSuperAdmin = roleValue === 'admin_general';
      patch.department = department;
    }

    setBusy(button, true);
    try {
      await DB.updateUser(id, patch);
      closeModal();
      toast('Usuario actualizado');
      state.user = DB.getUser(state.user.id) || state.user;
      render();
    } catch (err) {
      setBusy(button, false);
      showFormError(form, err.message || 'No se pudo guardar el usuario.');
    }
  }

  async function handleApproveUser(form) {
    const id = form.dataset.id;
    const data = new FormData(form);
    const department = String(data.get('department') || '');
    const role = String(data.get('role') || '');
    const button = form.querySelector('button[type="submit"]');

    if (!department) {
      showFormError(form, 'Selecciona el área.');
      return;
    }
    if (!role) {
      showFormError(form, 'Selecciona el rol.');
      return;
    }

    setBusy(button, true);
    try {
      await DB.approveUser(id, { department: department, role: role });
      closeModal();
      toast('Cuenta aprobada');
      render();
    } catch (err) {
      setBusy(button, false);
      showFormError(form, err.message || 'No se pudo aprobar la cuenta.');
    }
  }

  async function handleProfile(form) {
    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    const color = String(data.get('color') || '');
    try {
      await DB.updateUser(state.user.id, { name: name, color: color });
      state.user = DB.getUser(state.user.id) || state.user;
      toast('Perfil actualizado');
      render();
    } catch (err) {
      showFormError(form, err.message || 'No se pudo guardar el perfil.');
    }
  }

  async function handlePreferences(form) {
    const data = new FormData(form);
    const primary = String(data.get('primary') || '');
    const button = form.querySelector('button[type="submit"]');
    if (!/^#[0-9a-f]{6}$/i.test(primary) || relativeLuminance(primary) > 0.30) {
      showFormError(form, 'Elige un color principal más oscuro para mantener el contraste.');
      return;
    }
    setBusy(button, true);
    try {
      await DB.updatePreferences({
        theme: String(data.get('theme') || 'light'),
        density: String(data.get('density') || 'comfortable'),
        sidebar: String(data.get('sidebar') || 'expanded'),
        defaultView: String(data.get('defaultView') || 'dashboard'),
        palette: String(data.get('palette') || 'custom'),
        primary: String(data.get('primary') || ''),
        accent: String(data.get('accent') || '')
      });
      state.user = DB.getUser(state.user.id) || state.user;
      applyUserPreferences(state.user);
      toast('Preferencias guardadas');
      render();
    } catch (err) {
      setBusy(button, false);
      showFormError(form, err.message || 'No se pudieron guardar las preferencias.');
    }
  }

  async function handleProfilePassword(form) {
    const data = new FormData(form);
    const current = String(data.get('current') || '');
    const password = String(data.get('password') || '');
    const confirm = String(data.get('confirm') || '');
    const button = form.querySelector('button[type="submit"]');

    if (password !== confirm) {
      showFormError(form, 'Las contraseñas nuevas no coinciden.');
      return;
    }

    setBusy(button, true);
    try {
      await DB.changeOwnPassword(current, password);
      form.reset();
      setBusy(button, false);
      toast('Contraseña actualizada');
    } catch (err) {
      setBusy(button, false);
      showFormError(form, err.message || 'No se pudo actualizar la contraseña.');
    }
  }

  // Eventos: filtros, búsqueda y archivos

  function updateAppearancePreview(form) {
    if (!form) return;
    const preview = form.querySelector('[data-appearance-preview]');
    if (!preview) return;
    const primary = form.querySelector('[name="primary"]');
    const accent = form.querySelector('[name="accent"]');
    preview.style.setProperty('--preview-primary', primary ? primary.value : DEFAULT_APPEARANCE.primary);
    preview.style.setProperty('--preview-accent', accent ? accent.value : DEFAULT_APPEARANCE.accent);
    preview.style.setProperty('--preview-on', contrastInk(primary ? primary.value : DEFAULT_APPEARANCE.primary));
  }

  function selectPalette(form, paletteId) {
    const preset = COLOR_PRESETS.find(function (item) { return item.id === paletteId; });
    if (!preset || !form) return;
    const primary = form.querySelector('[name="primary"]');
    const accent = form.querySelector('[name="accent"]');
    if (primary) primary.value = preset.primary;
    if (accent) accent.value = preset.accent;
    updateAppearancePreview(form);
  }

  function markCustomPalette(form) {
    if (!form) return;
    form.querySelectorAll('[data-palette]').forEach(function (input) { input.checked = false; });
    updateAppearancePreview(form);
  }

  function resetAppearance(form) {
    if (!form) return;
    const preset = colorPreset(DEFAULT_APPEARANCE.palette);
    form.querySelectorAll('[data-palette]').forEach(function (input) {
      input.checked = input.value === DEFAULT_APPEARANCE.palette;
    });
    const primary = form.querySelector('[name="primary"]');
    const accent = form.querySelector('[name="accent"]');
    if (primary) primary.value = preset.primary;
    if (accent) accent.value = preset.accent;
    updateAppearancePreview(form);
  }

  async function onChange(event) {
    const el = event.target;

    if (el.matches('form[data-form="special-message"] select[name="delivery"]')) {
      const field = el.form && el.form.querySelector('[data-special-schedule]');
      const input = field && field.querySelector('input[name="deliverAt"]');
      if (field && input) {
        const scheduled = el.value === 'scheduled';
        field.hidden = !scheduled;
        input.disabled = !scheduled;
        input.required = scheduled;
      }
      return;
    }

    if (el.matches('[data-cv-delete-select], [data-cv-delete-all]')) {
      if (!CvCore.canManageCv(state.user)||state.cv.deletingBatch||state.cv.busy) {paintCvDeleteSelection();return;}
      if (el.matches('[data-cv-delete-all]')) {
        state.cv.selectedDeleteIds=el.checked?cvVisibleDeleteIds().slice(0,CV_DELETE_BATCH_LIMIT):[];
      } else if(el.checked&&cvCanSelectDelete(DB.getCvDocument(el.value))) {
        if(state.cv.selectedDeleteIds.length>=CV_DELETE_BATCH_LIMIT&&!state.cv.selectedDeleteIds.includes(el.value))toast('Selecciona hasta '+CV_DELETE_BATCH_LIMIT+' CVs por operación.','info');
        else state.cv.selectedDeleteIds=Array.from(new Set(state.cv.selectedDeleteIds.concat(el.value)));
      } else state.cv.selectedDeleteIds=state.cv.selectedDeleteIds.filter(function (id) {return id!==el.value;});
      paintCvDeleteSelection();return;
    }

    if (el.matches('[data-cv-candidate-filter]')) {
      const candidateId = el.dataset.candidateId;
      const filterId = el.value || null;
      el.disabled = true;
      try {
        await DB.setCvCandidateFilter(candidateId, filterId);
        await DB.loadCvDocuments(true);
        toast(filterId ? 'Candidato clasificado.' : 'Candidato movido a Sin clasificar.', 'success');
        render();
      } catch (error) { el.disabled = false; handleCvError(error); }
      return;
    }

    if (el.matches('[data-cv-file-input]')) {
      const files = Array.prototype.slice.call(el.files || []);
      el.value = '';
      if (!CvCore.canManageCv(state.user)) {
        toast('Solo un administrador de RH puede cargar CVs.', 'error');
        return;
      }
      if (files.length) addCvFiles(files);
      return;
    }

    if (el.matches('[data-task-department]')) {
      const form = el.form;
      const picker = form && form.querySelector('[data-assignee-picker]');
      if (picker) {
        const team = picker.querySelector('[data-assignee-team]');
        const teamWasSelected = !!(team && team.checked);
        const previousDepartment = picker.getAttribute('data-department') || '';
        picker.setAttribute('data-department', el.value);
        if (el.value !== previousDepartment) picker.setAttribute('data-locked-assignees', '');
        const includeAreaMembers = picker.getAttribute('data-include-area-members') === 'true';
        const users = assignableUsersFor(el.value, includeAreaMembers);
        let selected = selectedAssigneeIds(form).filter(function (id) {
          return users.some(function (user) { return user.id === id; });
        });
        if (teamWasSelected) selected = users.map(function (user) { return user.id; });
        updateAssigneePicker(picker, selected);
      }
      return;
    }

    if (el.matches('[data-assignee-team]')) {
      const form = el.form;
      const picker = form && form.querySelector('[data-assignee-picker]');
      if (picker) {
        picker.querySelectorAll('input[name="assigneeIds"]').forEach(function (input) {
          input.checked = el.checked;
        });
        updateAssigneePicker(picker, selectedAssigneeIds(form), false);
      }
      return;
    }

    if (el.matches('input[name="assigneeIds"]')) {
      const form = el.form;
      const picker = form && form.querySelector('[data-assignee-picker]');
      if (picker) updateAssigneePicker(picker, selectedAssigneeIds(form), false);
      return;
    }

    if (el.matches('[data-palette]')) {
      selectPalette(el.form, el.value);
      return;
    }

    if (el.matches('[data-color-input]')) {
      markCustomPalette(el.form);
      return;
    }

    if (el.matches('[data-space-photo-input]')) {
      handlePrivateSpacePhotoInput(el);
      return;
    }

    if (el.matches('[data-avatar-input]')) {
      await handleAvatarUpload(el);
      return;
    }

    if (el.matches('[data-attachment-input]')) {
      await handleAttachmentUpload(el);
      return;
    }

    if (el.matches('[data-filter="library-department"]')) {
      state.library.department = el.value;
      state.library.folderId = null;
      render();
      return;
    }

    if (el.matches('[data-library-category-select]') || el.matches('[data-library-department-select]')) {
      refreshLibraryFolderSelect(el.form);
      return;
    }

    if (el.matches('[data-filter]')) {
      applyFilter(el.dataset.filter, el.value);
      return;
    }

    const field = el.closest('[data-task-field]');
    if (field) {
      const id = field.dataset.taskId;
      const key = field.dataset.taskField;
      let value = field.value;
      if (key === 'assigneeId' && !value) value = null;
      const draft = document.querySelector('textarea[data-comment-input]');
      if (draft) state.commentDrafts[id] = draft.value;
      try {
        await DB.updateTask(id, { [key]: value });
        toast('Tarea actualizada');
        render();
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  }

  function onInput(event) {
    const el = event.target;
    if (EmojiShortcuts && !event.isComposing && event.inputType==='insertText' && (event.data===':'||event.data===' ') &&
        el.matches('.emoji-field input[type="text"], .emoji-field textarea:not(.rich-source)') &&
        !el.readOnly && !el.disabled && el.selectionStart===el.selectionEnd) {
      const match=EmojiShortcuts.replacement(el.value,el.selectionStart,event.data);
      if(match && (el.maxLength<0 || el.value.length-match.end+match.start+match.value.length<=el.maxLength)) {
        el.setRangeText(match.value,match.start,match.end,'end');
        rememberEmoji(match.emoji);
      }
    }
    if (el.matches('[data-color-input]')) {
      updateAppearancePreview(el.form);
      return;
    }
    if (el.matches('[data-emoji-search]')) {
      renderEmojiGrid();
      return;
    }
    if (el.matches('textarea[data-space-reply-input]')) {
      const entryId = el.dataset.entryId;
      if (entryId) state.privateReplyDrafts[entryId] = el.value;
      return;
    }
    if (el.matches('textarea[data-comment-input]')) {
      const form = el.closest('form[data-form="comment"]');
      if (form) state.commentDrafts[form.dataset.id] = el.value;
      return;
    }
    if (el.matches('[data-search="board"]')) {
      const changed = searchChanged(state.board.q, el.value);
      state.board.q = el.value;
      if (changed) {
        resetBoardLimits();
        refreshBoard();
      }
    } else if (el.matches('[data-search="list"]')) {
      const changed = searchChanged(state.list.q, el.value);
      state.list.q = el.value;
      if (changed) {
        resetListLimit();
        refreshList();
      }
    } else if (el.matches('[data-search="resources"]')) {
      const changed = searchChanged(state.resources.q, el.value);
      state.resources.q = el.value;
      if (changed) refreshResources();
    } else if (el.matches('[data-search="library"]')) {
      const changed = searchChanged(state.library.q, el.value) || state.library.folderId !== null;
      state.library.q = el.value;
      state.library.folderId = null;
      if (changed) refreshLibrary();
    }
  }

  function applyFilter(key, value) {
    if (key === 'resources-category') {
      if (state.resources.category === value) return;
      state.resources.category = value;
      refreshResources();
      return;
    }
    let target;
    let field;
    if (key === 'board-assignee') { target = state.board; field = 'assignee'; }
    else if (key === 'board-priority') { target = state.board; field = 'priority'; }
    else if (key === 'list-status') { target = state.list; field = 'status'; }
    else if (key === 'list-assignee') { target = state.list; field = 'assignee'; }
    else if (key === 'list-priority') { target = state.list; field = 'priority'; }
    else if (key === 'list-sort') { target = state.list; field = 'sort'; }
    else return;
    if (target[field] === value) return;

    target[field] = value;
    if (key.indexOf('board-') === 0) {
      resetBoardLimits();
      refreshBoard();
    } else {
      resetListLimit();
      refreshList();
    }
  }

  async function downloadBackup() {
    try {
      const json = await DB.exportData();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const today = new Date();
      const stamp = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
      const link = document.createElement('a');
      link.href = url;
      link.download = 'tareas-respaldo-' + stamp + '.json';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      toast('Respaldo descargado');
    } catch (err) {
      toast('No se pudo generar el respaldo.', 'error');
      console.error(err);
    }
  }

  // Eventos: arrastrar y soltar

  function onDragStart(event) {
    const card = event.target.closest('.task-card');
    if (!card) return;
    event.dataTransfer.setData('text/plain', card.dataset.taskId);
    event.dataTransfer.effectAllowed = 'move';
    card.classList.add('dragging');
  }

  function onDragEnd(event) {
    const card = event.target.closest('.task-card');
    if (card) card.classList.remove('dragging');
    document.querySelectorAll('.board-col-body.drop-target').forEach(function (el) {
      el.classList.remove('drop-target');
    });
    document.querySelectorAll('.attachment-card.is-drop-target').forEach(function (el) {
      el.classList.remove('is-drop-target');
    });
    suppressOpenUntil = Date.now() + 250;
  }

  function onDragOver(event) {
    const cvZone = event.target.closest('[data-cv-dropzone]');
    if (cvZone) {
      const types = Array.from((event.dataTransfer && event.dataTransfer.types) || []);
      if (types.indexOf('Files') !== -1 && !state.cv.busy) {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        cvZone.classList.add('is-drag');
      }
      return;
    }

    const dropZone = event.target.closest('[data-attachment-drop]');
    if (dropZone) {
      const types = Array.from((event.dataTransfer && event.dataTransfer.types) || []);
      if (types.indexOf('Files') !== -1) {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        dropZone.classList.add('is-drop-target');
      }
      return;
    }

    const column = event.target.closest('.board-col-body');
    if (!column) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    document.querySelectorAll('.board-col-body.drop-target').forEach(function (el) {
      if (el !== column) el.classList.remove('drop-target');
    });
    column.classList.add('drop-target');
  }

  function onDragLeave(event) {
    const cvZone = event.target.closest('[data-cv-dropzone]');
    if (cvZone) {
      if (event.relatedTarget && cvZone.contains(event.relatedTarget)) return;
      cvZone.classList.remove('is-drag');
      return;
    }

    const dropZone = event.target.closest('[data-attachment-drop]');
    if (dropZone) {
      if (event.relatedTarget && dropZone.contains(event.relatedTarget)) return;
      dropZone.classList.remove('is-drop-target');
      return;
    }

    const column = event.target.closest('.board-col-body');
    if (!column) return;
    if (event.relatedTarget && column.contains(event.relatedTarget)) return;
    column.classList.remove('drop-target');
  }

  async function onDrop(event) {
    const cvZone = event.target.closest('[data-cv-dropzone]');
    if (cvZone) {
      event.preventDefault();
      cvZone.classList.remove('is-drag');
      if (!CvCore.canManageCv(state.user)) {
        toast('Solo un administrador de RH puede cargar CVs.', 'error');
        return;
      }
      if (!state.cv.busy && event.dataTransfer && event.dataTransfer.files) {
        addCvFiles(event.dataTransfer.files);
      }
      return;
    }

    const dropZone = event.target.closest('[data-attachment-drop]');
    if (dropZone) {
      event.preventDefault();
      dropZone.classList.remove('is-drop-target');
      const files = event.dataTransfer && event.dataTransfer.files;
      if (files && files.length) {
        await handleAttachmentFiles(dropZone.dataset.attachmentDrop, files);
      }
      return;
    }

    const column = event.target.closest('.board-col-body');
    if (!column) return;
    event.preventDefault();
    column.classList.remove('drop-target');
    const id = event.dataTransfer.getData('text/plain');
    const task = DB.getTask(id);
    const status = column.dataset.status;
    if (!task || !status || task.status === status) return;
    try {
      await DB.updateTask(task.id, { status: status });
      ensureBoardTaskVisible(task.id, status);
      toast('Tarea movida a «' + (STATUS_MAP[status] ? STATUS_MAP[status].name : status) + '»');
      render();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  // Eventos: teclado

  function onKeyDown(event) {
    const profileCard=modalRoot.querySelector('.profile-preview-modal');
    if(profileCard&&event.key==='Tab'){event.preventDefault();profileCard.querySelector('[data-action="close-modal"]')?.focus();return;}
    const noticePanel=document.getElementById('portal-notification-popover');
    if(event.key==='Escape'&&noticePanel&&!noticePanel.hidden){event.preventDefault();closeNotificationPopover(true);return;}
    if (imageGallery && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      moveImageGallery(event.key === 'ArrowLeft' ? -1 : 1);
      return;
    }
    const cvTab = event.target.closest('[data-action="cv-tab"]');
    if (cvTab && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].indexOf(event.key) !== -1) {
      event.preventDefault();
      const order = CvCore.canManageCv(state.user)
        ? ['upload', 'results', 'history']
        : ['results', 'history'];
      let index = order.indexOf(state.cv.tab);
      if (event.key === 'ArrowLeft') index = (index - 1 + order.length) % order.length;
      else if (event.key === 'ArrowRight') index = (index + 1) % order.length;
      else if (event.key === 'Home') index = 0;
      else index = order.length - 1;
      state.cv.tab = order[index];
      state.cv.highlight = '';
      render();
      setTimeout(function () {
        const next = document.getElementById('cv-tab-' + state.cv.tab);
        if (next) next.focus();
      }, 0);
      return;
    }

    if ((event.key === 'Enter' || event.key === ' ') && event.target.closest('[data-cv-dropzone]')) {
      event.preventDefault();
      if (!CvCore.canManageCv(state.user)) {
        toast('Solo un administrador de RH puede cargar CVs.', 'error');
        return;
      }
      if (!state.cv.busy) {
        const input = document.getElementById('cv-file-input');
        if (input) input.click();
      }
      return;
    }

    if (event.key === 'Escape') {
      if (emojiPickerEl && !emojiPickerEl.hidden) {
        closeEmojiPicker();
        return;
      }
      if (modalRoot.querySelector('.modal-backdrop')) {
        closeModal();
        return;
      }
      const shell = document.getElementById('app-shell');
      if (shell) shell.classList.remove('nav-open');
      return;
    }

    const card = event.target.closest('.task-card');
    if (card && event.target===card && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      prepareTaskSharedElement(card, card.dataset.taskId);
      go('#/tarea/' + card.dataset.taskId);
      return;
    }

    const richSource = RichText.sourceFor(event.target);
    if (!event.defaultPrevented && richSource && richSource.matches('textarea[data-comment-input]') && event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      if (RichText.inList(richSource)) return;
      event.preventDefault();
      const form = event.target.closest('form');
      if (form) form.requestSubmit();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
