/* Aplica el tema guardado antes del primer pintado para evitar el destello. */
(function () {
  'use strict';
  try {
    if (localStorage.getItem('tareas-theme-v1') === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    }
  } catch (error) {
    /* Sin almacenamiento local: se usa el tema claro. */
  }
})();
