/* Modelo de Biblioteca de Portal360: alcance por departamento, permisos de
   gestión, jerarquía de carpetas y fragmentos HTML de selectores, ruta y
   tarjetas. Es un módulo sin estado propio: la fábrica recibe las dependencias
   (escape, iconos, predicado de superadmin y lectores de datos) y devuelve
   funciones puras para que la vista conserve sus contratos actuales.
   Se carga antes de assets/app.js y se expone como window.PortalLibrary. */
(function () {
  'use strict';

  function create(deps) {
    const escapeHtml = deps.escapeHtml;
    const icon = deps.icon;
    const isSuperAdmin = deps.isSuperAdmin;
    const getFolders = deps.getFolders;
    const getCategories = deps.getCategories;
    const getDocuments = deps.getDocuments;
    const getFolder = deps.getFolder;

    function departmentLabel(department) {
      return department === 'hr' ? 'Recursos Humanos' : department === 'it' ? 'Sistemas' : 'General';
    }

    function scopeLabel(department) {
      if (department !== 'all') return departmentLabel(department);
      return 'Todos';
    }

    function allowedDepartments(user) {
      if (!user) return ['general'];
      if (isSuperAdmin(user)) return ['general', 'it', 'hr'];
      const own = user.department === 'it' ? 'it' : user.department === 'hr' ? 'hr' : 'general';
      return own === 'general' ? ['general'] : ['general', own];
    }

    function canManageDepartment(user, department) {
      if (!user || !user.active) return false;
      if (!department || department === 'all') return false;
      if (isSuperAdmin(user)) return true;
      return department !== 'general' && user.role === 'admin' && user.department === department;
    }

    function folderPath(folderId, findFolder) {
      const loadFolder = findFolder || getFolder;
      const path = [];
      let current = folderId ? loadFolder(folderId) : null;
      let guard = 0;
      while (current && guard < 20) {
        path.unshift(current);
        current = current.parentId ? loadFolder(current.parentId) : null;
        guard++;
      }
      return path;
    }

    function folderOptionsHTML(department, categoryId, selectedId, rootLabel) {
      const options = ['<option value="">' + escapeHtml(rootLabel || 'Sin carpeta') + '</option>'];
      const children = new Map();
      getFolders(department, categoryId).forEach(function (folder) {
        const parentId = folder.parentId;
        if (!children.has(parentId)) children.set(parentId, []);
        children.get(parentId).push(folder);
      });
      const walk = function (parentId, depth) {
        (children.get(parentId) || []).forEach(function (folder) {
          options.push(
            '<option value="' + escapeHtml(folder.id) + '"' + (selectedId === folder.id ? ' selected' : '') + '>' +
              '— '.repeat(Math.min(depth, 8)) + escapeHtml(folder.name) +
            '</option>'
          );
          walk(folder.id, depth + 1);
        });
      };
      walk(null, 0);
      return options.join('');
    }

    function departmentOptionsHTML(selected, allowed) {
      const list = allowed && allowed.length ? allowed : ['general', 'it', 'hr'];
      return list.map(function (department) {
        return '<option value="' + department + '"' + (selected === department ? ' selected' : '') + '>' + escapeHtml(departmentLabel(department)) + '</option>';
      }).join('');
    }

    function scopeOptionsHTML(selected, allowed) {
      const list = allowed.length > 1 ? ['all'].concat(allowed) : allowed;
      return list.map(function (department) {
        return '<option value="' + department + '"' + (selected === department ? ' selected' : '') + '>' + escapeHtml(scopeLabel(department)) + '</option>';
      }).join('');
    }

    function categoryOptionsHTML(selected) {
      const categories = getCategories();
      if (!categories.length) return '<option value="">Sin categorías</option>';
      return categories.map(function (category) {
        return '<option value="' + escapeHtml(category.id) + '"' + (selected === category.id ? ' selected' : '') + '>' + escapeHtml(category.name) + '</option>';
      }).join('');
    }

    function breadcrumbHTML(folderId, findFolder) {
      const path = folderPath(folderId, findFolder);
      return '<nav class="library-breadcrumb" aria-label="Ruta de carpetas">' +
        '<button type="button" data-action="library-folder" data-id="">' + icon('folder', 14) + ' Biblioteca</button>' +
        path.map(function (folder) {
          return '<span class="library-crumb-sep">/</span><button type="button" data-action="library-folder" data-id="' + escapeHtml(folder.id) + '">' + escapeHtml(folder.name) + '</button>';
        }).join('') +
      '</nav>';
    }

    function folderCardsHTML(folders, folderCounts) {
      return '<div class="library-folders">' +
        folders.map(function (folder) {
          const count = folderCounts
            ? (folderCounts.get(folder.id) || 0)
            : getDocuments().filter(function (document) { return document.folderId === folder.id; }).length;
          return '<button type="button" class="library-folder-card" data-action="library-folder" data-id="' + escapeHtml(folder.id) + '">' +
            '<span class="library-folder-icon">' + icon('folder', 20) + '</span>' +
            '<span class="library-folder-name">' + escapeHtml(folder.name) + '</span>' +
            (count ? '<span class="count-pill">' + count + '</span>' : '') +
          '</button>';
        }).join('') +
      '</div>';
    }

    function isPdfVersion(version) {
      return !!version && (version.mimeType === 'application/pdf' || /\.pdf$/i.test(version.fileName || ''));
    }

    return Object.freeze({
      departmentLabel: departmentLabel,
      scopeLabel: scopeLabel,
      allowedDepartments: allowedDepartments,
      canManageDepartment: canManageDepartment,
      folderPath: folderPath,
      folderOptionsHTML: folderOptionsHTML,
      departmentOptionsHTML: departmentOptionsHTML,
      scopeOptionsHTML: scopeOptionsHTML,
      categoryOptionsHTML: categoryOptionsHTML,
      breadcrumbHTML: breadcrumbHTML,
      folderCardsHTML: folderCardsHTML,
      isPdfVersion: isPdfVersion
    });
  }

  window.PortalLibrary = Object.freeze({ create: create });
})();
