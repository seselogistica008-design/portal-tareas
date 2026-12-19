# Agent Skills de Portal360

Catálogo de mantenimiento de las skills disponibles para OpenCode en este proyecto. Complementa a [AGENTS.md](../AGENTS.md), [CONTRIBUTORS.md](../CONTRIBUTORS.md) y [SECURITY.md](../SECURITY.md).

- **Mecanismo:** OpenCode descubre skills nativas en `.opencode/skills/<id>/SKILL.md` (también acepta `.claude/skills` y `.agents/skills`). El ID es el nombre del directorio, no el campo `name`.
- **Versión de OpenCode verificada:** 1.18.32.
- **Ubicación local:** `.opencode/` está en `.gitignore` (línea 17). Las skills viven solo en el equipo; este catálogo y la referencia de `AGENTS.md` son lo versionado.
- **Formato:** Agent Skills con frontmatter YAML (`name`, `description` y campos de portabilidad opcionales).

## Reglas de selección

1. `AGENTS.md` y las instrucciones del propietario prevalecen sobre cualquier skill externa.
2. Las skills `portal360-*` definen las convenciones del proyecto.
3. Las skills oficiales de Supabase complementan las reglas de seguridad y base de datos.
4. Las skills de diseño complementan la identidad visual; no la sustituyen.
5. Carga solo las skills pertinentes a la tarea; no todas a la vez.
6. Una skill no amplía permisos técnicos ni autorizaciones existentes.
7. Si una skill exige algo prohibido por `AGENTS.md` (instalar, ejecutar pruebas no autorizadas, scripts externos), no se ejecuta: se documenta la limitación.
8. No se afirma que algo está verificado si no se ejecutó la verificación.

## Fuentes externas registradas

| Repositorio | Commit | Licencia | Skills tomadas |
|---|---|---|---|
| [supabase/agent-skills](https://github.com/supabase/agent-skills) | `c9be0e931b7930f7d02126d04774d904c381e7d7` | MIT | `supabase`, `supabase-postgres-best-practices` |
| [obra/superpowers](https://github.com/obra/superpowers) | `522986dabe61efd8bee711a6ffe30df679cf6195` | MIT | `brainstorming`, `systematic-debugging`, `test-driven-development`, `writing-plans`, `requesting-code-review`, `receiving-code-review`, `verification-before-completion` |
| [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) | `18e8440f8e9eebe072fe1617bf19af957e942a97` | **No declarada** | `web-design-guidelines` |
| [emilkowalski/skills](https://github.com/emilkowalski/skills) | `82d613b20ae1ef6e8c1951232d8f8edabf784f95` | MIT | `animate`, `animation-performance`, `emil-design-eng` |
| [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill) | `bada7b70eb0c0f0d59ebfeac5c3022d54646b0eb` | MIT | `taste-skill` |
| [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | `babcba7506f82f64221d38b2899698dcd046bced` | MIT | `ui-ux-pro-max` |
| [anthropics/skills](https://github.com/anthropics/skills) | Sin commit; blobs `a533345` (SKILL.md) y `f433b1a` (LICENSE) | Apache-2.0 | `frontend-design` |

Todas las copias externas conservan su archivo `LICENSE` en el directorio de la skill, salvo `web-design-guidelines`, que no tiene licencia declarada en origen.

## Catálogo

Ruta de instalación de todas: `.opencode/skills/<id>/SKILL.md`.

### Supabase, seguridad y datos

| ID | Finalidad | Versión / commit | Licencia | Cuándo usarla | Dependencias y limitaciones | Estado |
|---|---|---|---|---|---|---|
| `supabase` | Guía general de productos Supabase: Auth, Storage, Edge Functions, RLS, MCP, CLI, logs | 0.1.2 · `c9be0e9` | MIT | Cualquier tarea que toque Supabase | Puede pedir CLI o red; el MCP de Supabase está disponible. No ejecuta scripts propios | Descubierta; sin prueba funcional |
| `supabase-postgres-best-practices` | Reglas de Postgres: consultas, índices, locks, RLS, esquema | 1.1.1 · `c9be0e9` | MIT | Antes de escribir SQL o cambiar esquema | Solo referencias Markdown | Descubierta; sin prueba funcional |
| `supabase-rls` | Reglas del portal: roles, áreas, audiencias, migraciones y Storage | Local (sin upstream) | Proyecto | Antes de tocar tablas, políticas, triggers o buckets | Referencias a migraciones operativas que viven fuera del repo | Descubierta; sin prueba funcional |
| `portal360-security` | Auditoría de seguridad del portal: RLS, mínimo privilegio, XSS, IDOR, secretos, `SECURITY DEFINER` | Local (creada en esta tarea) | Proyecto | Antes de permisos, auth, Storage o datos personales | Depende de `AGENTS.md` y `SECURITY.md`; no sustituye asesores de Supabase | Descubierta; sin prueba funcional |
| `portal360-data-integrity` | Constraints, transacciones, concurrencia, idempotencia, auditoría y Storage | Local (creada en esta tarea) | Proyecto | Antes de mutaciones, migraciones o cambios de inventario | Depende de `schema.sql` y del estado real de la base | Descubierta; sin prueba funcional |

### Diseño e identidad

| ID | Finalidad | Versión / commit | Licencia | Cuándo usarla | Dependencias y limitaciones | Estado |
|---|---|---|---|---|---|---|
| `frontend-design` | Dirección de arte y crítica de diseño web | Blob `a533345` | Apache-2.0 | Cuando hace falta una mirada creativa | Anthropic la plantea genérica; `portal360-design-system` manda en identidad | Descubierta; sin prueba funcional |
| `taste-skill` | Proceso de dirección de arte, anti-genérico y verificación responsive | 2.6 · `bada7b7` | MIT | Para briefs visuales nuevos o rediseños | Su frontmatter declara un hook `Stop` que ejecuta `gate.mjs`: OpenCode no interpreta hooks. Sus scripts Node están copiados pero no se ejecutaron | Parcial: hook y scripts no ejecutados |
| `emil-design-eng` | Filosofía de pulido de componentes e interacciones | Sin versión · `82d613b` | MIT | Detalles de interacción, press, hover, popovers | Asume React/Motion en ejemplos; aplicar los principios | Descubierta; sin prueba funcional |
| `ui-ux-pro-max` | Base de reglas UI/UX y guías por dominio | Sin versión · `babcba7` | MIT | Accesibilidad, formularios, tipografía, responsive | `scripts/search.py` (Python) copiado pero no ejecutado; se puede leer `references/` | Parcial: script no ejecutado |
| `portal360-design-system` | Identidad Portal360: Aspekta, azul `#0066F9`, negro `#171717`, geometría modular, componentes y motion | Local (sin upstream) | Proyecto | Todo cambio visual del portal | Referencia a tokens de `assets/styles.css` | Descubierta; sin prueba funcional |
| `ui-marca` | Identidad neutra, variables CSS, modo oscuro, responsive y accesibilidad | Local (sin upstream) | Proyecto | Cambios de `styles.css`, `icons.js`, `index.html` | Se solapa con `portal360-design-system`; cargar una, no ambas | Descubierta; sin prueba funcional |
| `web-design-guidelines` | Revisión contra Web Interface Guidelines: accesibilidad, UX, diseño | 1.1.0 · `18e8440` | **No declarada** | Auditar una UI existente | Mantener solo en local; no redistribuir ni versionar sin licencia clara | Descubierta; licencia pendiente |

### Arquitectura, rendimiento y PWA

| ID | Finalidad | Versión / commit | Licencia | Cuándo usarla | Dependencias y limitaciones | Estado |
|---|---|---|---|---|---|---|
| `portal-arquitectura` | Mapa del portal, capas, roles y flujo de petición | Local (sin upstream) | Proyecto | Onboarding y cambios transversales | Se solapa con `portal360-architecture` | Descubierta; sin prueba funcional |
| `portal360-architecture` | Convenciones de arquitectura, modularidad, deuda técnica y compatibilidad PWA/Pages | Local (creada en esta tarea) | Proyecto | Decidir dónde tocar y revisar acoplamiento | Depende de la estructura real de `assets/` | Descubierta; sin prueba funcional |
| `portal360-performance` | Carga inicial, DOM, Supabase, imágenes, animaciones, Service Worker | Local (creada en esta tarea) | Proyecto | Antes de optimizar o al revisar lentitud | Requiere medir; no corre pruebas por sí sola | Descubierta; sin prueba funcional |
| `pwa-release` | Manifest, `sw.js`, caché offline, iconos y despliegue en Pages | Local (sin upstream) | Proyecto | Cambios de PWA o publicación | Se solapa con `portal360-release-management` | Descubierta; sin prueba funcional |
| `animate` | Marco de decisión para construir animaciones | Sin versión · `82d613b` | MIT | Antes de animar algo | Asume Motion en ejemplos; usar CSS/WAAPI nativo | Descubierta; sin prueba funcional |
| `animation-performance` | Presupuesto de frame y diagnóstico de jank | Sin versión · `82d613b` | MIT | Animaciones lentas o elección de propiedades | Requiere medir en dispositivo real | Descubierta; sin prueba funcional |

### Proceso, revisión y release

| ID | Finalidad | Versión / commit | Licencia | Cuándo usarla | Dependencias y limitaciones | Estado |
|---|---|---|---|---|---|---|
| `brainstorming` | Explorar el problema y el deseo real antes de construir | Sin versión · `522986d` | MIT | Antes de trabajo creativo nuevo | Los scripts del visual companion se omitieron; modo textual | Parcial: sin scripts |
| `writing-plans` | Planes de implementación por tareas | Sin versión · `522986d` | MIT | Cuando ya hay spec y varias tareas | Menciona `executing-plans`, `subagent-driven-development` y `using-git-worktrees`; no se instalaron (ver «Decisiones») | Descubierta; limitación documentada |
| `systematic-debugging` | Encontrar causa raíz antes de arreglar | Sin versión · `522986d` | MIT | Ante cualquier bug o test que falla | `find-polluter.sh` omitido; usa solo Markdown | Descubierta; sin scripts |
| `test-driven-development` | Escribir test que falle antes de implementar | Sin versión · `522986d` | MIT | Implementar features o fixes | En este repo no corre pruebas del portal sin autorización | Descubierta; sin prueba funcional |
| `requesting-code-review` | Prepara una revisión de código | Sin versión · `522986d` | MIT | Al terminar una tarea grande o antes de merge | Depende de un subagente revisor; en OpenCode existe `subagent` | Descubierta; sin prueba funcional |
| `receiving-code-review` | Evaluar críticas con rigor técnico | Sin versión · `522986d` | MIT | Al recibir feedback de revisión | Ninguna | Descubierta; sin prueba funcional |
| `verification-before-completion` | Evidencia antes de afirmar que algo está listo | Sin versión · `522986d` | MIT | Antes de commit, PR o claim de éxito | Si no hay pruebas ejecutadas, se declara pendiente | Descubierta; sin prueba funcional |
| `portal360-release-management` | Ramas, PRs, checks, migraciones, reversión y atribución | Local (creada en esta tarea) | Proyecto | Al preparar o integrar una entrega | Depende de `AGENTS.md` y de la autorización vigente | Descubierta; sin prueba funcional |

### Herramientas locales

| ID | Finalidad | Versión / commit | Licencia | Cuándo usarla | Dependencias y limitaciones | Estado |
|---|---|---|---|---|---|---|
| `qr-pdf-ocr` | QR a PDF, OCR local y privacidad | Local (sin upstream) | Proyecto | Al tocar `qr-tool.js`, `splan.js` o `vendor` | Librerías locales en `assets/vendor/**` | Descubierta; sin prueba funcional |
| `teams` | Integración `notify-teams`, workflow y secretos | Local (sin upstream) | Proyecto | Solo si se toca esa integración | Función inerte según `AGENTS.md`; no reactivar sin autorización | Descubierta; sin prueba funcional |

## Decisiones de incorporación

- **Superpowers selectivo:** se tomaron las 7 skills pedidas. `writing-plans` menciona `executing-plans`, `subagent-driven-development` y `using-git-worktrees` para la fase de ejecución; no se incorporaron porque son flujos de ejecución completos del framework, no necesarios para la capacidad de planificación, y su incorporación ampliaría el alcance sin pedido explícito. Se pueden añadir después si se necesitan.
- **Sin hooks ni plugins:** no se copiaron `hooks/`, `index.js`, `.opencode-plugin`, instaladores ni scripts de instalación de Superpowers.
- **Scripts innecesarios omitidos:** `brainstorming/scripts/**` y `systematic-debugging/find-polluter.sh`. Los ejemplos `.md` conservan las instrucciones; el modo asistido por servidor del brainstorming no está disponible.
- **Vercel:** solo `web-design-guidelines`; nada de React, Next.js ni despliegue. La falta de licencia declarada limita su uso a local.
- **Solapamientos de diseño:** `frontend-design`, `taste-skill`, `emil-design-eng` y `ui-ux-pro-max` son complementarias; carga una o dos según la tarea. `portal360-design-system` y `ui-marca` cubren identidad parecida: usa `portal360-design-system` para trabajo nuevo y `ui-marca` para cambios puntuales de tokens.

## Verificación

- **Descubrimiento:** OpenCode anuncia las skills al crearlas sin reinicio (recarga en vivo).
- **Metadatos:** frontmatter YAML con `name` y `description` en las skills nuevas; IDs únicos, sin duplicados.
- **Referencias internas:** las rutas dentro de cada skill se revisaron; las omisiones se documentan arriba.
- **Secretos:** no se incluyeron tokens, claves ni datos del proyecto.
- **Licencias:** MIT y Apache-2.0 compatibles; `web-design-guidelines` queda pendiente por falta de licencia.
- **Prueba funcional:** no se ejecutaron pruebas del portal ni scripts de las skills.

## Atribución

- **ChatGPT (OpenAI):** planificación de esta incorporación.
- **OpenCode:** revisión, instalación local, catálogo y documentación.
- Reglas de atribución: [CONTRIBUTORS.md](../CONTRIBUTORS.md).
