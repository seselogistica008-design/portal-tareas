/* Aplica el tema guardado antes del primer pintado para evitar el destello. */
(function () {
  'use strict';
  const THEME_KEY = 'tareas-theme-v1';
  let preference = 'light';
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') preference = saved;
  } catch (error) {
    /* Sin almacenamiento local: se usa el tema claro. */
  }

  let theme = preference;
  if (preference === 'system') {
    try {
      theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch (error) {
      theme = 'light';
    }
  }
  document.documentElement.setAttribute('data-theme', theme);
})();
