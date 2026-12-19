# Rediseño Nexus · Portal360

Documento de mantenimiento del rediseño visual integral ejecutado por OpenCode (2026-12-19), sobre la base de los PR #127–#131 de ChatGPT (#127 login orbital, #128 planeta del login, #129 Dashboard Nexus, #130 renovación inicial de módulos, #131 Kanban y navegación).

## Alcance

- **Incluido:** Dashboard, navegación lateral, tablero Kanban, listado y detalle de tareas (incluidos adjuntos, historial, comentarios, editor enriquecido, emojis y reacciones), Recursos, Biblioteca, Equipo, Administración, Perfil/Personalización, Mi espacio, Notificaciones y componentes compartidos de las vistas incluidas.
- **Módulos de gestión incluidos en la segunda iteración:** Inventarios, Splan y CV reciben una capa visual propia en `assets/nexus-modules.css` (cargada después de `inventory-import-view.css`), sin alterar su lógica, permisos ni contratos de datos.
- **Sin añadidos fuera de alcance:** no se añadió buscador global, Ctrl+K, command palette ni módulo de ubicaciones.
- **Sin cambios de datos:** no se modificaron Supabase, SQL, RLS, Storage, Edge Functions, autenticación, permisos ni contratos de datos.

## Arquitectura visual

- Nueva hoja **assets/nexus.css**, cargada después de styles.css y antes de inventory-import-view.css, precacheada en sw.js.
- Nueva hoja **assets/nexus-modules.css**, cargada después de inventory-import-view.css para Inventarios, Splan y CV, también precacheada en sw.js.
- Ámbitos: .nexus-app (shell y navegación en todas las vistas autenticadas), .nexus-workspace (módulos de productividad), .nexus-module.nexus-inventory / .nexus-splan / .nexus-cvs (módulos de gestión), .nexus-modal y notificaciones compartidas.
- Los modales de vistas incluidas reciben .nexus-modal desde openModal; los de Inventarios, Splan y CV conservan su modal base.
- Los colores de acento salen de --primary, --primary-rgb, --accent y --accent-rgb. Los semánticos de estado (éxito, aviso, error, prioridades) se mantienen independientes.
- Aspekta, la iconografía de assets/icons.js y la identidad geométrica modular se conservan. No se añadieron fuentes, binarios ni dependencias.

## Decisiones por módulo

- **Dashboard:** hero con retícula ambiental y luz derivada del acento, KPIs en bento suave, gráficas con jerarquía y actividad en timeline compacto. Se respetan roles, áreas y alcance (mine/all) existentes.
- **Navegación:** sidebar con profundidad, indicador activo luminoso, grupos más claros, perfil refinado y preferencias de barra compacta respetadas. La barra móvil gana marco y la campana conserva sus estados.
- **Kanban:** columnas con borde superior semántico por estado, tarjetas más densas, estados de arrastre (dragging/drop-target) y vacíos cuidados; se conserva el scroll independiente y los filtros.
- **Tareas:** filas con mejor jerarquía tipográfica, marcador de estado y acciones más claras; el layout responsive base se mantiene.
- **Detalle de tarea:** cabecera tipo hero, secciones jerarquizadas, sidebar sticky, adjuntos como tarjetas, comentarios en burbujas y composer destacado; historial en timeline. Se conservan IDs, data-actions, editor enriquecido, emojis recientes, reacciones y permisos.
- **Recursos, Biblioteca, Equipo, Administración y Perfil:** tarjetas/paneles refinados con hover contenido, iconografía y metadatos más legibles, separación clara de acciones destructivas y personalización visual intacta por usuario.
- **Mi espacio:** se conserva su carácter cálido y especial, animaciones propias y toda la lógica de contenido privado.
- **Notificaciones:** popover y centro con jerarquía y transición de apertura; campana, no leídas y descartes individuales intactos.
- **Inventarios:** pestañas, paneles, tarjetas de métricas con tono semántico, tablas, formularios, estados y fichas de activo refinados con la capa Nexus; sin tocar datos ni flujos de inventario.
- **Splan:** zona de carga, formulario, resumen, tarjetas de correo, badges y avisos con estilo propio; la hoja imprimible del pase conserva su diseño blanco independiente.
- **CV / Resumir CVs:** pestañas, zona de carga, cola, resultados, secciones de ficha, análisis, evidencias, historial y modales refinados; sin cambios en procesamiento ni permisos.
- **Login:** no se reemplazó el concepto orbital de ChatGPT; se mantuvo su identidad y personalización.

## Animaciones y accesibilidad

- Transiciones 120–240 ms basadas en transform/opacity y color; hover solo con puntero fino; prefers-reduced-motion desactiva animaciones y transforms decorativos.
- No se añadieron animaciones de entrada que se reinicien al actualizar contadores o filtros.
- Foco visible con --primary, contraste mediante tokens existentes y variantes dark; se revisó el código para evitar overflow horizontal y textos largos.

## Caché PWA

- sw.js precachea ./assets/nexus.css.
- CACHE_VERSION: portal-tareas-v172.

- Refuerzo de cascada: selectores Nexus con prefijo `.nexus-app` para que el rediseño prevalezca sobre reglas heredadas de temas antiguos en modo claro y oscuro.

## Verificación

- CI de GitHub del PR: Integration release validation (syntax JS, Edge Functions, SQL drafts, inventarios).
- No se ejecutaron pruebas de navegador, E2E ni capturas en el equipo corporativo (sin Node/Deno y conforme a AGENTS.md). Validación visual pendiente de Luis Carlos.

## Atribución

- **ChatGPT (OpenAI):** PR #127–#131 y base visual Nexus inicial.
- **OpenCode:** sistema visual Nexus integral, hoja nexus.css, cableado de ámbitos, documentación y verificación estática.
- **Luis Carlos:** dirección de producto, identidad y validación final.
