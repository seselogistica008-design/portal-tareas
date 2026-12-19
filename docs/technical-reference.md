# Portal360 · Referencia técnica

> Referencia histórica trasladada desde el README. Los estados de despliegue y funcionalidades aquí descritos deben verificarse antes de operar en producción.

Plataforma modular de gestión interna (anteriormente Portal de Tareas). Centraliza tareas, colaboración, Recursos Humanos, documentos, recursos y herramientas. Incluye tema claro/oscuro y se puede instalar como aplicación (PWA). Inventarios es una línea de evolución futura, no un módulo activo. El cambio de identidad conserva la URL, el ID de la PWA, las cuentas, los datos y los permisos.

## Equipo de desarrollo y agradecimientos

Portal360 es un proyecto dirigido por Luis Carlos, desarrollado con la colaboración de asistentes de inteligencia artificial.

| Participante | Contribución |
| --- | --- |
| Luis Carlos | Fundador, propietario, dirección del producto, decisiones y validación. |
| [ChatGPT (OpenAI)](https://chatgpt.com/) | Asistencia en arquitectura, desarrollo, diseño, seguridad y mantenimiento. |
| [OpenCode](https://opencode.ai/) | Asistencia en implementación, revisión, optimización y mantenimiento. |

Gracias a quienes contribuyen a construir y mejorar Portal360. Consulta [CONTRIBUTORS.md](../CONTRIBUTORS.md) para conocer el reconocimiento y las reglas de atribución.

## Tecnología

- Interfaz estática en HTML, CSS y JavaScript, sin proceso de compilación.
- Supabase para autenticación, base de datos y almacenamiento de adjuntos.
- Despliegue en cualquier hosting estático, como GitHub Pages.

## Funcionalidad

- Tablero con columnas por estado y arrastrar y soltar.
- Editor de texto enriquecido para descripciones de tareas, comentarios, notas y mensajes de Mi espacio; admite negritas, cursivas, subrayado, tachado, encabezados, listas, citas y enlaces. El contenido se conserva como Markdown compatible con registros anteriores y se representa con un renderizador seguro.
- Tareas con responsables, prioridad, comentarios, historial y adjuntos.
- Búsqueda, filtros y vistas de resumen.
- Directorio de recursos compartidos.
- Biblioteca documental con ámbito General, categorías, carpetas, búsqueda, versiones, ZIP y vista previa/impresión de PDF.
- Analizador narrativo de CV para Recursos Humanos (borrador de integración): extracción conservadora de texto para PDF fiables, archivo original para PDF complejos/escaneados, texto y adjunto para DOCX. Una solicitud inicial, resumen ejecutivo guardado y revisión humana; sin consultas posteriores. Conserva documentos e historial, permite corregir únicamente el nombre. Activación sujeta a aprobación y migración.
- Detalles especiales privados y programados, con fotos verificadas antes de publicar; pareja deshabilitada hasta revisión y configuración privada (borrador).
- Centro de notificaciones internas según asignaciones, permisos de área y mensajes privados; lecturas individuales (borrador).
- Herramienta local de QR a PDF y lector de correos Splan `.eml` para generar pases de visitante, sin subir archivos. Ver `SPLAN.md`.
- Modo claro y oscuro, diseño responsive y uso sin conexión de la interfaz.

## Estructura

- `index.html`, `manifest.webmanifest`, `sw.js` y `offline.html`: entrada y PWA.
- `assets/`: interfaz, estilos, iconos, fuentes, herramientas locales y librerías de terceros.
- `assets/config.js`: URL y clave pública del proyecto de Supabase.
- `supabase/schema.sql`: esquema de referencia de la base de datos (tablas, RLS y Storage).
- `supabase/migrations/`: migraciones SQL versionadas del módulo CV y de endurecimiento de seguridad; no se aplican automáticamente.
- `supabase/functions/`: funciones de servidor desplegadas en Supabase.
- `tests/sql/`: pruebas SQL locales; no son migraciones ni se ejecutan contra Supabase. `81_cv_chat.sql` cubre RLS, privilegios y retención del historial; `82_cv_candidate_filters.sql` cubre filtros compartidos, clasificación exclusiva y permisos por área; `83_security_advisors.sql` verifica el endurecimiento de funciones privilegiadas.

El esquema de referencia se publica para mantenimiento. Las migraciones versionadas y sus pruebas SQL se mantienen en `supabase/migrations/` y `tests/sql/`; los hotfixes temporales y respaldos se mantienen fuera del repositorio. Ninguna migración se aplica automáticamente.

`supabase/schema.sql` es la referencia canónica. No lo ejecutes sobre una base existente como sustituto de las migraciones: `create table if not exists` no añade columnas a tablas ya creadas y las políticas se reemplazan. Cualquier cambio futuro de estructura debe reflejarse en este archivo. El orden documentado para CV y endurecimiento de seguridad es:

1. Esquema base de `cv_documents` y `is_cv_hr()` ya existente en el proyecto.
2. `20261212054220_fix_cv_documents_additional_object.sql`.
3. `20261212213256_add_cv_attempt_id.sql`.
4. `20261214060926_add_cv_analysis_persistence.sql`.
5. `20261215045552_add_cv_candidates_profiles.sql` (fase 4A).
6. `20261215045600_add_cv_profile_overrides_rpc.sql` (edición de perfiles por RH y auditoría).
7. `20261215045603_fix_cv_profile_audit_effective_values.sql` (historial con valores efectivos del perfil).
8. `20261215045608_add_cv_replacement.sql` (reemplazo seguro del CV por candidato, documento vigente y limpieza del anterior).
9. `20261215045611_add_cv_hash_reservations.sql` (reserva atómica de CV duplicados por SHA-256 y autorización atómica previa a IA).
10. `20261215045613_add_cv_candidate_merge.sql` (fusión manual de candidatos con vista previa, decisiones explícitas, snapshots SHA-256, bloqueos y trazabilidad; requiere el preflight de solo lectura de `DEPLOYMENT.md`).
11. `20261215045749_revoke_cv_trigger_helper_exec.sql` (revoca la ejecución directa de funciones auxiliares que solo deben ejecutarse como triggers).
12. `20261216131000_add_cv_chat_conversations.sql` (conversaciones persistentes por CV, turnos y RLS; requiere las fases de candidatos y reemplazo).
13. `20261216150000_add_cv_candidate_filters.sql` (filtros compartidos de RH, clasificación exclusiva por candidato y RLS).
14. `20261216230000_harden_security_definer_functions.sql` (fija `search_path` de funciones privilegiadas, retira un overload obsoleto de `can_create_task` y limita la comprobación de rutas de Storage a documentos administrables).
15. `20261216235900_cv_database_performance_hardening.sql` (añade índices de cobertura para siete claves foráneas CV y optimiza la política RLS de inserción de filtros).

Las migraciones CV están versionadas en el repositorio y sus versiones aplicadas se documentan en `supabase/functions/_shared/cv/DEPLOYMENT.md`. Las Edge Functions CV están desplegadas. El código de frontend `portal-tareas-v94` está integrado en `main`, pero la publicación actual de GitHub Pages debe verificarse. El estado remoto de los flags de IA no está verificado; no procesar CV reales hasta completar los pendientes de privacidad, configuración y pruebas sintéticas documentados en `supabase/functions/_shared/cv/DEPLOYMENT.md`. El proyecto QA fue eliminado y no debe recrearse.

## Uso local

No hay instalación ni compilación. Sirve la carpeta con un servidor estático y abre `index.html` en el navegador. La conexión a Supabase se configura en `assets/config.js`; solo debe contener la URL y la clave pública del proyecto. Nunca incluyas claves privadas.

## Primer administrador

El esquema no promociona automáticamente al primer registro. Después de instalar, crea la cuenta del administrador general y promuévela una sola vez desde el SQL Editor de Supabase.

Comprueba que `select auth.uid();` devuelve `NULL` en el SQL Editor. El `UPDATE` incluye `auth.uid() is null` para que no se aplique desde una sesión con JWT de usuario:

```sql
update public.profiles
set role = 'admin', is_super_admin = true, active = true
where id = '<uuid-del-admin-general>'
  and auth.uid() is null
  and not exists (
    select 1
    from public.profiles
    where role = 'admin' and is_super_admin = true and active = true
  );
```

Si `auth.uid()` no es NULL, la consulta no modifica nada. No ejecutes esta promoción desde la app. No abras el registro público hasta que exista un superadmin activo.

## Seguridad

- El repositorio no contiene datos de tareas, correos ni adjuntos.
- La autorización se aplica en la base de datos, no solo en la interfaz.
- Para reportar una vulnerabilidad, usa **Security → Report a vulnerability** en GitHub. No abras un issue público con detalles.

## Identidad y terceros

- La interfaz usa una identidad neutra y no incluye logotipos corporativos.
- Las librerías de terceros y sus licencias están en `assets/vendor/NOTICES.md`.

---

## Un detalle para el dueño

Con cariño a Luis, el dueño de esta repo. ❤️

Que este proyecto siga creciendo, que cada bug se deje encontrar (y corregir a la primera, si se puede JAJAJA), y que nunca falten las ganas de aprender, construir y mejorar.

**Hecho con buena vibra y un poquito de código.** <3


> Plan de integración pendiente de despliegue: `docs/integration-release-plan.md`.

### Atajos de emojis
Los campos con selector de emojis de Portal360 admiten `:sob:`, `:heart:`, `:corazon:` y un atajo único para cada uno de los 399 emojis del catálogo actual. El atajo aparece en el tooltip de cada emoji; la búsqueda admite nombres y alias. Las caritas clásicas (`:)`, `:D`, `<3`) se convierten al escribir un espacio. La pestaña Recientes guarda hasta 24 emojis insertados mediante el selector o los atajos, por cuenta y navegador, con opción Limpiar. No sincroniza el historial con Supabase. No convierte texto pegado ni enlaces en los editores enriquecidos.
