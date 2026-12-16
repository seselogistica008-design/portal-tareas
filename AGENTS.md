# AGENTS.md · Portal de Tareas

## Contexto
Portal personal de tareas para un equipo pequeño. La interfaz es estática (GitHub Pages) y los datos viven en Supabase (Auth + Postgres + RLS + Storage). Hay dos administradores. La documentación de referencia está en `README.md`, `SECURITY.md` y `NOTIFICATIONS.md`.

## Mapa rápido
- `index.html`, `manifest.webmanifest`, `sw.js`, `offline.html`: entrada y PWA.
- `assets/app.js`: vistas, rutas, formularios y eventos.
- `assets/cloud.js`: Supabase (sesión, datos, Storage, notificaciones).
- `assets/theme.js`, `assets/pwa.js`, `assets/qr-tool.js`: tema, service worker y QR/PDF/OCR.
- `assets/styles.css`, `assets/icons.js`: identidad neutra, modo oscuro y componentes.
- `assets/config.js`: URL y publishable key de Supabase (nunca secretos).
- `assets/vendor/**`: librerías de terceros y licencias; no editar.
- `supabase/schema.sql`: esquema de referencia público. Las migraciones del módulo CV se versionan en `supabase/migrations/` y sus pruebas SQL en `tests/sql/`; el resto de migraciones operativas, hotfixes y respaldos SQL viven fuera del repo. También se versionan `supabase/functions/**`.
- El primer superadmin se promueve manualmente; `handle_new_user` no autopromociona.
- `supabase/functions/notify-teams`: Edge Function versionada (sin secretos en código).
- `supabase/functions/cv-chat`: Edge Function del asistente conversacional de CV, con lectura del documento y persistencia de turnos.
- `tests/sql/**`: pruebas SQL locales sobre un PostgreSQL temporal; no son migraciones operativas y no se ejecutan contra Supabase.
- No hay build ni dependencias npm. El portal se sirve tal cual.

## Reglas no negociables
1. Entorno de trabajo: **no instalar ni actualizar programas**. Nada de `winget`, `choco`, `npm install`, `npx`, `pip install`, `Install-*` ni similar.
2. No ejecutar PowerShell que modifique el equipo: registro, servicios, políticas, firewall, tareas programadas, variables de entorno o permisos. Shell solo para lectura; el resto se pregunta. Esta prohibición no impide usar Git para las operaciones autorizadas en la regla 3: consultar el estado, crear y cambiar a ramas cuyo nombre comience con `opencode/`, crear commits, hacer `push` exclusivamente en esas ramas y abrir Pull Requests dirigidos a `main`.
3. Git y flujo de trabajo
   - La rama `main` es la rama de producción. OpenCode nunca debe trabajar directamente sobre ella.
   - La protección de `main` está pendiente de verificar y configurar en GitHub; no se debe asumir que ya está protegida.
   - OpenCode puede crear commits y hacer `push` exclusivamente en ramas cuyo nombre comience con `opencode/`.
   - OpenCode puede crear Pull Requests dirigidos a `main`, pero nunca aprobarlos ni integrarlos.
   - No ejecutar `push --force`, `reset --hard`, `clean -fd` ni comandos de borrado de ramas sin autorización.
   - La persona usuaria conserva la decisión final sobre la aprobación y fusión de Pull Requests.
   - Antes de trabajar, verificar la rama activa. Si es `main`, detenerse y solicitar instrucciones.
   - No modificar la configuración de protección de ramas ni los permisos de GitHub sin autorización.
4. No correr pruebas del portal, navegador, E2E ni capturas salvo petición explícita. La usuaria prueba y reporta.
5. Secretos: solo la `publishable key` puede estar en el navegador. Nunca `service_role`, contraseña de base de datos, `TEAMS_WEBHOOK_URL` ni SMTP. Se versionan `supabase/schema.sql` y `supabase/functions/**`; las migraciones y respaldos son locales. No versionar SQL con secretos.
6. RLS es la fuente de verdad, no la interfaz. Roles `admin`/`member`; `admin` + `is_super_admin` distingue admin general de admin de área; `department` (`general`/`it`/`hr`); tareas con `department`; recursos con audiencia `all`/`hr`/`both`/`it`. No cambiar permisos sin revisar las migraciones.
7. Identidad neutra: azul `#0066F9`, negro `#171717` y tipografía Aspekta. No hay logotipo corporativo; no introducir marcas de terceros sin pedirlo.
8. No editar `assets/vendor/**` ni los binarios de fuentes. Los iconos PWA solo se reemplazan con autorización de identidad. Si se cambia frontend, subir `CACHE_VERSION` en `sw.js`.
9. Las migraciones del módulo CV se versionan en `supabase/migrations/` y sus pruebas SQL en `tests/sql/`; no se ejecutan automáticamente. Las migraciones operativas generales, hotfixes y respaldos SQL se mantienen fuera del repo. Se versionan `supabase/schema.sql` como referencia canónica y `supabase/functions/**`; ninguno contiene secretos. No reejecutar `schema.sql` sobre una base existente: los cambios futuros de estructura deben reflejarse ahí y aplicarse mediante migraciones ordenadas.

## Flujo eficiente (ahorro de tokens)
1. Antes de leer, buscar con `glob`/`grep`; leer solo rangos relevantes. No volcar archivos completos.
2. Para análisis amplios, usar el subagente `portal-scout`; para UI, `portal-frontend`; para SQL/RLS/Edge Functions, `portal-backend`; para revisión, `portal-reviewer`.
3. Cargar solo la skill necesaria: `portal-arquitectura`, `supabase-rls`, `pwa-release`, `qr-pdf-ocr`, `teams` o `ui-marca`.
4. Resumir con rutas y líneas; no repetir lo que ya devolvió un subagente. Entregar cambios pequeños y verificables.
5. Toda respuesta final: qué cambió, archivos tocados, SQL/pasos manuales y qué debe probar la usuaria. Sin pruebas propias.
6. Si hay duda de permisos o secretos, preguntar antes de tocar nada.
