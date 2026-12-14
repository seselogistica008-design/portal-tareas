/* Ejemplo de configuración local para el entorno de pruebas.
   Copia este archivo como assets/config.test.local.js (ignorado por Git) y
   completa únicamente con la URL y la publishable key del proyecto de pruebas.
   No uses claves de producción ni service_role.
   El formato sb_publishable_ no demuestra por sí mismo que la clave pertenezca
   a qaipllwgoocfesloivgj: assets/test-config-guard.js lo confirma con una
   petición de solo lectura al proyecto de pruebas antes de cargar el portal. */
window.APP_CONFIG = {
  supabaseUrl: 'https://qaipllwgoocfesloivgj.supabase.co',
  supabaseKey: 'REEMPLAZAR_CON_LA_PUBLISHABLE_KEY_DE_PRUEBAS',
  appName: 'Portal de Tareas · Pruebas'
};
