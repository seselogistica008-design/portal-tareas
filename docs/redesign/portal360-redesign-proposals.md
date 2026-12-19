# Portal360 · Rediseño integral de la experiencia visual

Documento de conceptos para revisión de Luis Carlos y ChatGPT. No contiene código de producción ni cambios funcionales.

- **Rama:** opencode/portal360-redesign-concepts
- **Base:** main remota (1e03c33)
- **Alcance de esta entrega:** análisis, refinamiento del login, tres propuestas (A/B/C), híbrido recomendado (D), prototipos aislados, componentes compartidos, riesgos y plan por fases.
- **Skills aplicadas en esta fase:** portal360-design-system y frontend-design. El catálogo remoto (docs/agent-skills.md) se consultó para verificar versiones. Las skills de ejecución (taste-skill, ui-ux-pro-max, animate, animation-performance, web-design-guidelines) se reservan para las fases donde aporten.

---

## 1. Análisis del diseño actual

### Lo que ya funciona
- **Sistema de tokens sólido:** :root define superficies, texto, líneas, radios, sombras y la familia Aspekta (assets/styles.css). El color de acento se aplica en tiempo real con --primary, --primary-rgb, --accent y derivados.
- **Personalización real:** presets Azul, Fresco, Violeta, Rosa, Bosque y Grafito, más color personalizado, aplicados por applyColorPreferences (assets/app.js). Es una fortaleza poco visible en la interfaz.
- **Arquitectura clara:** sidebar con navegación agrupada, cabecera de vista, tarjetas, tablas, tablero Kanban, modales y toasts con clases compartidas.
- **Accesibilidad de base:** foco visible, modo claro/oscuro, responsive, skeletons de arranque y estados vacíos.
- **Login ya rediseñado:** composición 44/56, tarjeta glass, constelación de fichas con lazos SVG, glows, tilt 3D y animaciones (styles.css, sección "Portal360 entry").

### Lo que hoy limita la experiencia
1. **Dos personalidades:** el login es cinematográfico; la app autenticada es un panel administrativo convencional.
2. **Jerarquía plana:** casi todo es una tarjeta blanca del mismo radio y sombra; cuesta distinguir nivel de información.
3. **El acento se queda corto:** --primary aparece en botones y estados activos, pero no en superficies, iluminación, gráficos ni navegación.
4. **Dashboard centrado en tareas:** mide tareas, pero no ayuda a decidir qué hacer ahora ni da contexto del equipo o de los documentos.
5. **Densidad desigual:** algunas vistas son muy compactas y otras dejan espacio sin propósito.
6. **Movimiento escaso y disperso:** microtransiciones puntuales, sin una coreografía de entrada ni transiciones entre vistas.
7. **Carga y vacío funcionan, pero no comparten lenguaje** con el resto de la interfaz.

### Restricciones que el rediseño debe respetar
- Individuos y módulos excluidos: inventarios y análisis/resumen de CV conservan apariencia y comportamiento.
- La personalización de cada usuario manda: el azul solo es predeterminado.
- HTML, CSS y JS nativo; sin frameworks; compatible con GitHub Pages y la PWA.
- Aspekta y la identidad geométrica modular se conservan.

---

## 2. Refinamiento del login

### Copy propuesto
- **Frase protagonista:** "Todo tu trabajo. Un solo lugar."
  - Primera parte en peso ligero, segunda en peso fuerte (como el h1 actual con strong).
- **Descripción:** "Conecta personas, simplifica procesos y transforma la manera de trabajar."
- **Fichas flotantes (sustituyen Inventario, Biblioteca, CV, Equipo y Permisos):**
  1. Organiza tu día
  2. Conecta a tu equipo
  3. Simplifica procesos
  4. Centraliza información
  5. Decide con contexto
- **Microtexto inferior:** "Hecho para equipos que quieren claridad."

Las fichas hablan de beneficios; ninguna nombra módulos. La frase y la descripción pueden variar por locale sin cambiar la escena.

### Composición
- **Tres zonas en el panel derecho:** filo superior con wordmark y etiqueta breve; centro con la constelación; bloque inferior con frase y descripción. Alternativa preferida: frase anclada abajo-izquierda, escena ocupando el centro-derecha y descripción bajo la frase, para usar mejor el espacio negativo.
- **Jerarquía:** frase (clamp 30-40px) > descripción (14-15px) > fichas (11.5-12px). El logotipo central deja de competir con la frase.
- **Fichas en asimetría controlada:** dos a la izquierda, tres a la derecha, sin solaparse con el texto; tamaños 8-10% distintos para dar profundidad.
- **Conexiones luminosas:** trazados SVG con dash animado y un pulso que viaja del logotipo a cada ficha; opacidad ligada a --primary-rgb.
- **Reflejos y profundidad:** conservar backdrop blur, añadir borde cónico animado en el núcleo y brillo interior en las fichas.
- **Partículas discretas:** 12-16 puntos de 1-2px con deriva lenta de 12-20s; se desactivan con prefers-reduced-motion.
- **Sin scroll vertical:** .auth a 100dvh, .auth-brand en grid con filas auto 1fr auto, min-height 0; escena dimensionada por altura y ancho disponible. En pantallas bajas (menos de 700px de alto) se reduce la frase o se ocultan partículas y una ficha, nunca el formulario.
- **Formulario intacto:** no se toca markup de campos, validación, handlers ni lógica de autenticación. Solo cambia authSceneHTML y CSS.
- **Accesibilidad:** el panel decorativo sigue con aria-hidden; las instrucciones esenciales permanecen en la tarjeta. Contraste mínimo 4.5:1 en texto y 3:1 en elementos gráficos.

### Qué no cambia
- Iluminación azul, transparencias, glass, formulario, flujo de login/signup/recuperación, mensajes de error y comportamiento responsive del formulario.

---

## 3. Tres propuestas visuales

### A · Premium Glass

**Concepto.** El portal como una superficie continua de cristal sobre luz ambiental. El color del usuario no pinta la interfaz: la ilumina. Continuidad directa con el login.

**Dashboard.**
- Hero de 12 columnas con saludo, contexto (fecha, rol, área) y dos acciones primarias.
- Cuatro indicadores en cristal fino, cada uno con icono, valor y variación contextual real.
- Dos paneles: "Carga del equipo" (medidor radial) y "Actividad reciente" (timeline).
- Banda ancha "Mi día" con las siguientes acciones.

**Navegación lateral.**
- Rail de 248px translúcido con blur moderado; item activo como píldora luminosa con borde de acento; iconos de 18px; tarjeta de usuario al pie.

**Distribución de componentes.**
- Grid de 12 columnas, separación 16-20px, superficie glass solo en sidebar, hero, modales y paneles destacados; las listas usan superficies casi opacas para legibilidad.

**Vista de tareas.**
- Filas con separador glass, riel de prioridad a la izquierda, meta a la derecha y acciones rápidas al hover; detalle en panel lateral glass.
- Wireframe: [riel] Título · responsable · fecha · estado [⋯]

**Formularios y modales.**
- Modal centrado de 560px con scrim desenfocado, título fuerte, campos de 48px como el login y footer fijo; edición rápida en drawer.

**Paleta y personalización dinámica.**
- Base neutra fría + --primary del usuario como luz (glows, borde activo, gráficos) y --accent como segundo matiz; semánticos independientes (éxito, error, aviso).

**Animaciones.**
- Beam lento en la tarjeta activa, entrada 180-240ms, shimmer en carga, parallax mínimo; todo condicionado a reduced motion.

**Modo claro y oscuro.**
- Claro: blanco translúcido al 72% sobre gris azulado. Oscuro: blanco al 5.5% sobre #0d1016, con glows al 30-40%.

**Responsive.**
- Sidebar a drawer bajo 1024px; hero a una columna; indicadores 2x2; paneles apilados.

**Ventajas.** Coherencia total con el login; percepción premium; el acento se siente propio.

**Inconvenientes.** El blur es caro; el contraste es delicado; puede sentirse pesado para trabajo diario.

**Impacto técnico.** Bajo en estructura, medio en CSS: nuevos tokens de glass, glows y bordes; backdrop-filter limitado a pocas superficies.

**Riesgos.** Contraste insuficiente con acentos claros; caída de FPS en equipos modestos; regresión en módulos excluidos si se tocan clases compartidas.

---

### B · Modern Workspace

**Concepto.** Herramienta de trabajo precisa: tipografía con jerarquía real, líneas finas, cero decoración que no informe. La elegancia está en la densidad bien resuelta.

**Dashboard.**
- Barra de comando superior (buscar, crear tarea, atajos).
- Saludo breve y una lista "Enfoque de hoy" con tres asuntos priorizados.
- Franja de KPIs sin tarjetas, separada por hairlines.
- Dos columnas: actividad (timeline) y carga por persona (barras).
- Tabla de documentos recientes al pie.

**Navegación lateral.**
- Rail de iconos de 64px expandible a 232px; grupos con etiquetas; tooltips y atajos; estado activo con barra de acento de 3px.

**Distribución de componentes.**
- Una sola columna maestra con máximo 1320px; el espacio separa, no las tarjetas; bordes de 1px y radios de 10-12px solo donde agrupan.

**Vista de tareas.**
- Tabla densa con cabecera sticky, filtros guardados, estado en línea y panel de detalle dividido.
- Wireframe: [ ] Tarea | Responsable | Vence | Estado | Área

**Formularios y modales.**
- Drawer lateral de 420px para crear/editar, con secciones y footer sticky; modales solo para confirmaciones y vistas previas.

**Paleta y personalización dinámica.**
- Papel neutro; el acento aparece en selección, foco, CTA y gráficos finos. --primary y --accent se respetan sin teñir toda la superficie.

**Animaciones.**
- 120-200ms; crossfade entre vistas; expansión de filas; sin efectos ambientales.

**Modo claro y oscuro.**
- Claro tipo papel; oscuro grafito con hairlines más visibles. Contraste alto en ambos.

**Responsive.**
- Rail inferior en móvil; tabla a tarjetas; drawer a pantalla completa.

**Ventajas.** Máxima eficiencia diaria, escalable, bajo riesgo, fácil de mantener.

**Inconvenientes.** Menos "wow"; la identidad depende mucho de la tipografía y el detalle.

**Impacto técnico.** Medio y controlado: reutiliza clases existentes, sin blur ni capas nuevas.

**Riesgos.** Que el resultado se perciba como "otro admin panel"; perder la conexión emocional con el login.

---

### C · Bento Workspace

**Concepto.** Cada bloque del inicio responde una pregunta. El dashboard deja de ser un resumen de tareas y se convierte en un panel modular de decisiones.

**Dashboard.**
- Bento de 12 columnas: hero 6x2, acciones rápidas 3x1, "Mi día" 3x2, carga del equipo 6x1, actividad 4x1, biblioteca 2x2, accesos contextuales 2x1.
- Tamaños diferentes según importancia; no todos los bloques son tarjetas del mismo peso.
- Solo datos existentes: tareas, personas, documentos, actividad y permisos reales.

**Navegación lateral.**
- Rail fino de 72px con iconos y submenú contextual; barra superior con migas y búsqueda.

**Distribución de componentes.**
- Áreas de grid nombradas; radios 14-18px; una tarjeta destacada por vista con borde luminoso; el resto, superficies quietas.

**Vista de tareas.**
- Conmutador tablero/lista; tarjetas modulares con chips de meta y microacciones.
- Wireframe: [chip estado] Título / responsable / vence / área

**Formularios y modales.**
- Modal con secciones tipo bento para crear; el detalle de tarea apila tiles (descripción, adjuntos, historial, responsables).

**Paleta y personalización dinámica.**
- Tintes derivados del acento por tile (rgba del --primary-rgb con opacidades distintas), siempre con semánticos separados; el modo oscuro reduce la saturación.

**Animaciones.**
- Entrada escalonada de tiles (30-50ms), dibujo de gráficos, border beam solo en el hero, spotlight suave al puntero; límite de 6 animaciones simultáneas.

**Modo claro y oscuro.**
- Claro aireado con superficies suaves; oscuro con profundidad por capas y no por sombras.

**Responsive.**
- Bento a 2 columnas en tablet y 1 en móvil; el hero pasa al final si el contenido diario sube.

**Ventajas.** Muy reconocible, muestra la personalización, inicio útil y contemporáneo.

**Inconvenientes.** Riesgo de ruido; tamaño arbitrario de tarjetas; contenido largo rompe el bento.

**Impacto técnico.** Alto en layout (grid areas y variantes), medio en CSS; requiere disciplina de contenido y datos reales.

**Riesgos.** Complejidad de mantenimiento; que el inicio se vuelva más lento por demasiadas tarjetas; inconsistencia entre módulos.

---

### D · Aurora Workspace (híbrido recomendado)

**Concepto.** La estructura de B, la composición de C y el material de A solo donde importa: el login, el hero del inicio y los modales. En el trabajo diario manda la claridad.

- **Dashboard:** bento sereno (hero + 4 KPIs + 2 paneles + actividad), con superficies casi opacas y un único glow en el hero.
- **Navegación:** rail compacto de B, con el acento como riel activo.
- **Vistas de trabajo:** densidad y tablas de B.
- **Login y momentos destacados:** glass de A.
- **Animación:** entrada orquestada de una sola vez, microinteracciones de B, cero ambiente en listas.
- **Por qué:** conserva la emoción del login, mejora el uso diario, mantiene bajo el coste técnico y reduce riesgos en inventarios y CV.

---

## 4. Prototipos

- docs/redesign/prototypes/portal-concepts.html: demo autocontenida con conmutador de concepto A/B/C, seis presets de acento, modo claro/oscuro, dashboard, vista de tareas, modal, estado vacío y skeleton.
- docs/redesign/prototypes/login-refresh.html: refinamiento del panel derecho del login con frase protagonista, beneficios, conexiones luminosas y partículas.

**Cómo visualizarlos sin instalar nada:**
1. El repositorio es público. Abrir https://htmlpreview.github.io/?https://github.com/seselogistica008-design/portal-tareas/blob/opencode/portal360-redesign-concepts/docs/redesign/prototypes/portal-concepts.html (y la ruta equivalente del login).
2. Alternativa: descargar el HTML desde GitHub y abrirlo con doble clic en el navegador.
3. No se despliega nada en GitHub Pages y no se toca la rama main.

**Limitación:** en este entorno corporativo no puedo ejecutar un servidor local ni tomar capturas de la previsualización; los prototipos se entregan como código aislado con datos ficticios, sin Supabase. La validación visual final la hace Luis.

---

## 5. Recomendación personal

Implementar **D · Aurora Workspace**, por fases y con estas prioridades:
1. Refinamiento del login (aislado, alto impacto).
2. Tokens y shell (sidebar, topbar, cabecera de vista).
3. Dashboard bento sereno.
4. Vistas de trabajo (tareas, tablero, recursos, biblioteca).
5. Vistas secundarias y, al final, la capa de movimiento.

Es la opción que eleva la calidad sin convertir el portal diario en una demo de efectos.

---

## 6. Componentes compartidos

- **Navegación y estructura:** .sidebar, .nav-item, .nav-label, .sidebar-user, .mobile-bar, .scrim, .page-head.
- **Superficies:** .card, .card-head, .panel, .stat, .task-card, .team-card, .pending-row.
- **Controles:** .btn y variantes, .field, .input-wrap, .pass-toggle, .chip, .badge, .tabs, .pagination, .dropdown.
- **Feedback:** .modal, .toast, .form-error, .empty, .skeleton / .portal-sk-*.
- **Tokens:** colores (--bg, --surface, --text, --muted, --line, --primary*, --accent*), radios, sombras, tipografía y nuevas variables de movimiento y glass.
- **Personalización:** DEFAULT_APPEARANCE, presets y applyColorPreferences (assets/app.js).

## 7. Riesgos para los módulos excluidos

- **Inventarios** usa clases compartidas (.card, .btn, .field, .modal, .table, .badge) además de inventory-* y su propio inventory-import-view.css. Cualquier cambio global de tokens o de esas clases lo afecta.
- **CV** usa componentes compartidos y estilos cv-* dentro de styles.css (sección "Resumir CVs" y siguientes), además de cv-core.js.
- **Mitigaciones:** estilos nuevos aditivos y con ámbito (por ejemplo [data-ui="workspace"]); no editar inventory-import-view.css ni las secciones cv-*; lista de verificación visual por módulo; comparar antes/después; subir CACHE_VERSION solo al integrar cambios efectivos; revertir con una rama si aparece regresión.
- **Riesgo de tokens:** cambiar --primary-rgb altera ambos módulos. Se conservan los nombres y significados actuales y se añaden tokens nuevos en lugar de redefinirlos.

## 8. Plan de implementación por fases

| Fase | Contenido | Verificación |
|---|---|---|
| 0 | Inventario de clases, capturas de referencia y mapa de componentes compartidos | Revisión de Luis |
| 1 | Tokens y fundamentos (sin cambio visual) | Portal idéntico; comparación visual |
| 2 | Refinamiento del login | Login claro/oscuro, 1366x768 y 1280x720, sin scroll |
| 3 | Shell: sidebar, topbar, cabecera, transiciones | Navegación completa teclado/ratón |
| 4 | Dashboard Aurora (bento sereno) | Datos reales, skeletons, permisos |
| 5 | Tareas y tablero | Flujos crear/editar/completar |
| 6 | Recursos y biblioteca | Listados, adjuntos, visor PDF |
| 7 | Vistas secundarias (Splan, Equipo, Administración, Mi espacio, Perfil) | Cada flujo principal |
| 8 | Formularios, modales, notificaciones, vacíos y skeletons | Todos los estados |
| 9 | Movimiento, responsive, accesibilidad y contraste con los 6 presets | Matriz de contraste y reduced motion |
| 10 | Regresión de inventarios y CV, CACHE_VERSION y revisión final | Checklist por módulo |

Cada fase: rama opencode/*, PR a main, revisión de Luis, sin pruebas locales afirmadas.

---

## 9. Atribución

- **Luis Carlos:** dirección del producto, decisiones de diseño y validación.
- **ChatGPT (OpenAI):** planteamiento previo del rediseño y revisión.
- **OpenCode:** análisis del código, conceptos, documentación y prototipos.

Reglas: CONTRIBUTORS.md. Sin pruebas ejecutadas en este equipo; la validación visual corresponde a Luis.
