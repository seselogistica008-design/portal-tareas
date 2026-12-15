# Resumir CVs · backend (fase 2)

Edge Functions de la funcionalidad **Resumir CVs**, exclusiva de Recursos
Humanos. La interfaz visual se implementa en una fase posterior.

## Funciones

| Función | Entrada | Responsabilidad |
|---|---|---|
| `cv-create` | `{ files: [{ name, mimeType, size }] }` o `{ replaceDocumentId, files: [un archivo] }` | Valida el lote (1–15), crea una ficha de candidato y filas `pending`, y devuelve un token de subida por documento. Con `replaceDocumentId` registra un único reemplazo `pending` en el mismo candidato sin mover el documento vigente |
| `cv-process` | `{ documentId }` | Reclama el documento, valida bytes, reconstruye el documento, extrae hechos y borrador de resumen ejecutivo en una sola llamada estructurada, valida localmente las referencias y guarda el resumen final con el perfil normalizado compatible con la ficha RH. Si es un reemplazo validado, activa el nuevo como vigente y limpia el anterior |
| `cv-delete` | `{ documentId }` | Solicita la eliminación: deja una tumba si pudo haber un worker vivo o una URL de subida vigente y purga objeto y fila tras el plazo de seguridad; también completa la limpieza posterior de un documento anterior reemplazado |
| `cv-download` | `{ documentId }` | Devuelve una URL firmada de lectura de 60 segundos |

Flujo: `cv-create` → subida directa con `uploadToSignedUrl` → `cv-process` por
documento. Un fallo en un documento no detiene el resto del lote. El reemplazo
usa el mismo flujo con un único archivo y `replaceDocumentId`.

## Extracción estructurada (etapa 1)

- `extract.ts` produce un `ReconstructedDocument` con páginas, bloques y texto.
- PDF conserva páginas y líneas a partir de los items de texto de pdfjs.
- DOCX conserva párrafos, listas, tablas, estilos de encabezado y saltos de página
  razonables.
- `document.ts` reconoce secciones por títulos convencionales y variantes; si no
  hay títulos, aplica una clasificación heurística por contenido.
- Los encabezados solo se aceptan si el texto coincide exactamente con un título
  conocido o una de sus variantes. Un párrafo con estilo de título cuyo texto es
  descriptivo (`Experiencia en logística`, `Formación en administración`,
  `Habilidades para el trabajo en equipo`) se conserva como contenido: ante
  ambigüedad nunca se descarta información.
- La reconstrucción es mixta: conserva encabezados confiables y clasifica
  bloques sin título solo cuando hay evidencia fuerte (`Licenciatura…`,
  `Máster…`, `Habilidades:…`, `Idiomas:…`, etc.). Los nombres de instituciones
  por sí solos no abren una sección; si el título de grado aparece después, la
  institución pasa con él a formación. En documentos sin encabezados las
  instituciones siguen ayudando a clasificar. Los bloques ambiguos no se
  eliminan.
- DOCX reconoce `w:lastRenderedPageBreak`, `w:br type="page"` y
  `w:pageBreakBefore` sin duplicar el salto entre párrafos adyacentes ni en
  tablas: los marcadores se clasifican por su posición (inicio, medio o fin del
  fragmento) y los saltos consecutivos se colapsan en una sola transición. Se
  ignoran `w:pageBreakBefore` desactivados (`w:val="0|false|off"`), los cambios
  registrados y el salto forzado en el primer fragmento; un `w:br type="page"`
  explícito al inicio sí puede abrir una página nueva. `pageBreakBefore` se
  aplica antes del párrafo; los saltos dentro de un párrafo se aplican al bloque
  completo y no se parte el texto.
- En PDF, la separación en dos columnas solo se aplica con un hueco geométrico
  claro, al menos tres líneas por lado, extensión vertical comparable, ritmo
  vertical similar, columna derecha alineada y sin líneas mixtas dentro del
  cuerpo. Las cabeceras o pies a todo el ancho, los títulos centrados
  intercalados y las fechas en líneas propias se conservan en su posición. En
  caso contrario se mantiene el orden de lectura disponible.
- `cv-process` realiza **una sola llamada estructurada** al proveedor por CV.
  Esa respuesta contiene hechos con `source_id` y el resumen ejecutivo con
  referencias a esos IDs. El servidor remapea las referencias a IDs internos y
  valida cada afirmación contra hechos aceptados, evidencia documental y unidad;
  una afirmación sin respaldo se descarta. No hay una segunda llamada para
  redactar ni chat conversacional.
- Las etapas 3–5 (hechos con evidencia, relaciones y validación final) y la
  redacción profesional están integradas en `cv-process`. Sigue sin haber OCR
  ni visión artificial; los PDF escaneados sin texto seleccionable no se leen.
- Limitaciones actuales: tablas PDF y documentos a dos columnas se conservan de
  forma heurística; si ambas columnas comparten líneas base, se mantiene el
  orden vertical y no se separan. Los PDF escaneados o imágenes no se leen.
- Los encabezados y pies DOCX (`word/header*.xml`, `word/footer*.xml`) no se
  extraen todavía: solo se procesa `word/document.xml`. Se pospone para resolver
  relaciones, duplicados por página y procedencia sin añadir riesgo ZIP.

## Infraestructura de la fase 0.1

- `buildDocument` asigna `block_id` (`b1`, `b2`…) y `section_id` (`s1`…) de forma
  determinista. `buildDocumentUnits` crea una unidad por sección con
  `reliability` (`reliable`, `heuristic`, `unreliable`) y solo guarda IDs y
  metadatos, nunca texto.
- `documentToEvidencePromptText` serializa los IDs para la extracción de hechos;
  lo usa `extractCvFacts`, no el serializador legacy.
- `StructuredProvider.generate` usa la operación `facts`; el esquema `cv_facts`
  devuelve tanto `facts` como `professional_summary`. OpenAI y DeepSeek
  implementan la operación; las pruebas usan mocks, sin llamadas reales.
- `attempt_id` y `CV_PROCESSING_PAUSED` son la infraestructura de concurrencia y
  ventana operativa. El motor de hechos está integrado, pero la IA sigue
  deshabilitada (`CV_AI_ENABLED=false`) hasta autorización expresa.

## Fase 3 · extracción de hechos

- Contrato: `facts/types.ts`. Categorías `identity`, `experience`, `education`,
  `skill`, `certification`, `course`, `language` y `additional`, con campos
  permitidos por categoría. Cada hecho tiene `value` (texto literal validado),
  `profile_value` (`string` o `null`; traducción solo para campos genéricos que
  la necesiten, `null` si no hay traducción), `status` (`explicit`/`ambiguous`),
  `unit_id` y `block_ids`; el servidor añade `id` y `evidence`.
- La IA no devuelve citas, páginas ni secciones: solo IDs existentes. El
  validador (`facts/validate.ts`) comprueba estructura, claves requeridas y
  opcionales permitidas, categorías/campos, límites, bloques existentes,
  unidades existentes y que cada bloque pertenezca a la unidad declarada.
  También exige que `value` aparezca completo en **un bloque individual**; no
  concatena bloques para justificarlo. `profile_value` no se valida contra el
  texto porque es la versión en español; se valida su tipo y longitud y solo
  se conserva en campos genéricos.
- Separación de idioma: `PROFILE_VALUE_FIELDS` en `facts/types.ts` limita
  `profile_value` a campos genéricos (puesto, responsabilidad, actividad,
  programa/nivel de formación, habilidades administrativas/operativas/genéricas,
  idioma y disponibilidad/notas). Nombres de personas, empresas, instituciones,
  contacto/ubicación, fechas y periodos, certificaciones/cursos y sus emisores,
  productos, tecnologías, herramientas y denominaciones oficiales se conservan
  siempre literales desde `value`. El validador descarta `profile_value` en esos
  campos y `factDisplayValue()` aplica la misma política en la ficha y en el
  resumen seguro; no depende solo del prompt.
- Compatibilidad categoría/unidad: `experience→experience`,
  `education→education`, `skill→skills`, `certification→certifications`,
  `course→certifications` (el reconstructor agrupa cursos ahí),
  `language→languages`, `identity→profile`, `additional→additional`. Los tipos
  son los `SectionKind` reales. `unit_id:null` solo se permite donde el contrato
  lo autoriza; si los bloques pertenecen a unidades, sus `SectionKind` también
  deben ser compatibles. Una unidad `heuristic` o `unreliable` degrada el hecho a
  `ambiguous`, incluso si no se declaró `unit_id` pero los bloques pertenecen a
  una unidad no fiable; no se presenta como confirmado.
- Limitación: un valor legítimo repartido entre bloques separados se rechaza;
  una futura ampliación deberá definirlo sin concatenar arbitrariamente.
- Prompt y esquema: `facts/prompt.ts` y `facts/schema.ts`. El prompt usa
  `documentToEvidencePromptText` y trata el CV como información no confiable.
  Exige `value` literal y `profile_value` en `required` por compatibilidad con
  OpenAI Structured Outputs `strict: true`; `profile_value` acepta `string` o
  `null` y el prompt lo solicita únicamente cuando un campo genérico necesita
  traducción al español, usando `null` en campos protegidos o sin traducción.
  El servidor aplica la política de `PROFILE_VALUE_FIELDS` y usa `value` como
  respaldo si `profile_value` es `null` o falta. `CV_FACTS_SCHEMA` es
  `cv_facts`; `FACTS_PROMPT_VERSION` es `cv-facts-v3` e identifica el contrato combinado.
- Límites: 200 hechos, 500 caracteres por valor, 1–3 bloques por hecho y 8192
  tokens de salida.
- `extractCvFacts` (`facts/pipeline.ts`) usa `StructuredProvider.generate` con
  la operación `facts`. La fase 5C lo conecta a `cv-process`: el flujo descarga
  y reconstruye el documento, extrae hechos y ejecuta validación, contradicciones
  y resumen seguro antes de guardar. `createStructuredProvider` reutiliza la
  configuración de proveedores existente: OpenAI y DeepSeek implementan la
  operación `facts` y se usa el proveedor configurado. Ninguno se ejecuta
  mientras `CV_AI_ENABLED=false`; DeepSeek sigue sin uso en producción. La IA de
  producción permanece deshabilitada.
- Solo identidad/contacto permitidos: `full_name`, `email`, `phone`, `location`.
  No se extraen puntuaciones, recomendaciones ni atributos personales sensibles.
- La fase 4 segmenta unidades y mantiene la relación hecho→unidad. La fase 5A
  valida hechos, detecta contradicciones y construye un resumen seguro y
  trazable. La fase 5B cubre las pruebas integrales y la fase 5C la integración
  con `cv-process`; la validación en producción sigue pendiente.

## Fase 4 · unidades documentales y relaciones

- `units.ts` segmenta cada sección sin cambiar `DocumentUnit` ni
  `FACT_COMPATIBLE_UNIT_KINDS`. Cada bloque pertenece a exactamente una unidad;
  los bloques que no pueden asignarse con seguridad van a una unidad residual
  `unreliable`.
- Experiencia y formación usan periodos como anclas. Solo se separan entradas
  cuando cada una tiene **exactamente dos** cabeceras contiguas y válidas
  (empresa+puesto o institución+programa) antes del periodo. Las cabeceras deben
  parecer de cabecera, no responsabilidades o descripciones, y aportar señales
  **complementarias y distintas**: organización+puesto, institución+grado o
  certificación+emisor. Si solo una línea tiene señal, o ambas son del mismo
  tipo, la sección no es `reliable`: queda en una unidad `heuristic`.
- Los nombres propios cuentan como organización o institución sin exigir
  palabras literales como «Empresa» o «Universidad»; una línea genérica no.
- Certificaciones y cursos se agrupan igual: nombre/emisor + periodo. Varias
  certificaciones con cabeceras y periodos propios se separan; sin anclas
  suficientes se conserva una sola unidad `heuristic` en lugar de una por bloque.
  Una tabla en la sección se marca `unreliable`.
- Habilidades, idiomas, perfil e información adicional conservan una unidad por
  sección. El título exacto no basta para `reliable`: se exige contenido y una
  asignación sin ambigüedad.
- `documentToEvidencePromptText` recorre todas las unidades de una sección,
  repite el título con cada `[uN]` y no omite ni duplica bloques.
- La relación hecho→unidad sigue siendo `fact.unitId`; no se añade una capa de
  relaciones. `facts/validate.ts` no se debilita: sigue comprobando bloque,
  unidad, pertenencia, categoría, confiabilidad y valor.
- Limitaciones: tablas y listas multiítem no se parten a nivel de fila/ítem;
  certificaciones repartidas en varios bloques solo se agrupan si el nombre y el
  emisor preceden al periodo; cabeceras de más de dos líneas son ambiguas y no
  se segmentan.

## Fase 5A · validación determinista y resumen seguro

- Módulo de `analysis/`; la fase 5C lo integra en `cv-process` mediante un
  adaptador, sin persistir directamente hechos ni advertencias.
- `analysis/validate.ts` valida el `CvFact[]` ya normalizado contra el
  `ReconstructedDocument`: IDs únicos, categoría/campo permitidos, valor no vacío
  y dentro de límites, evidencia existente y consistente con bloque/página,
  correspondencia `blockIds`↔`evidence`, pertenencia a la unidad, compatibilidad
  categoría/unidad, estados `explicit`/`ambiguous` y confiabilidad de la unidad.
  Un hecho puede quedar `valid`, `ambiguous`, `invalid` o `not_summarizable`.
  Un ID repetido invalida a **todos** los hechos que lo usan, no solo al segundo.
- `analysis/contradictions.ts` aplica reglas conservadoras: periodo imposible
  (bloqueante), periodos distintos en una unidad, valores distintos del mismo
  campo, variación de puestos, nombres de candidato incompatibles, duplicados y
  periodos superpuestos entre unidades. Los conflictos de campo solo se comparan
  dentro de una unidad real; los hechos sin unidad no se agrupan artificialmente.
  Los meses inicial y final se interpretan por separado. Un periodo superpuesto
  es solo un aviso; dos empleos distintos no son contradicción. Un periodo
  abierto sin año de inicio (`presente`, `actual`, `vigente`) se marca
  incompleto; `2018 - presente` no.
- `analysis/warnings.ts` define códigos estables, severidades `info`/`warning`/
  `error` y mensajes estáticos sin texto del CV.
- `analysis/summary.ts` genera un resumen determinista solo con hechos válidos,
  explícitos y no bloqueados por contradicciones. Cada afirmación conserva
  `factIds`; el resumen expone `factIds` y `excludedFactIds`. No inventa datos,
  no completa fechas, no infiere niveles ni logros y no rellena palabras. Los
  hechos sin unidad no se agrupan artificialmente: certificaciones, cursos,
  idiomas y niveles se presentan por separado salvo que compartan una unidad real.
  Compartir la unidad de una sección de idiomas tampoco basta: solo se asocia un
  nombre con un nivel si son el único nombre y el único nivel del grupo y
  comparten un bloque de evidencia; en caso contrario se presentan por separado.
  Cuando un hecho trae `profile_value` (Fase 4A) y su campo es genérico según
  `PROFILE_VALUE_FIELDS`, las frases usan esa versión en español; en campos
  protegidos o si no existe, usan siempre `value`. Los `factIds` no cambian.
- `analysis/pipeline.ts` orquesta todo. Ante un fallo inesperado conserva los
  hechos como ambiguos, emite `validation_failed` y devuelve un resumen
  insuficiente; nunca presenta un resultado parcial como completo. La ruta de
  excepción solo conserva hechos con ID no vacío y único, descarta todos los que
  comparten un ID duplicado, advierte `empty_fact_id`/`duplicate_fact_id` y
  refleja los conservados en `excludedFactIds`.
- Fallback: sin hechos válidos, todos ambiguos, contradicciones relevantes,
  error de validación o resumen vacío → estado explícito `insufficient` con
  advertencias, conservando los hechos válidos disponibles.

## Fase 5B · pruebas integrales y contratos

- Flujo integral cubierto:
  `CvFact[] → validateFacts() → detectContradictions() → buildSafeSummary() → runCvAnalysis()`.
- `tests/cv/analysis-integration.test.ts` comprueba evidencia, unidades,
  duplicados, contradicciones, periodos, idiomas, certificaciones, resumen,
  trazabilidad y resiliencia con documentos sintéticos.
- Contratos:
  - `CvAnalysisResult`: `facts`, `contradictions`, `warnings`, `summary`.
  - `FactValidationResult`: `facts` validados e `issues`.
  - `ValidatedFact`: `fact`, `validity`, `issueCodes`; validez `valid`,
    `ambiguous`, `invalid` o `not_summarizable`.
  - `CvContradiction`: `code`, `severity`, `factIds`, `unitIds`, `blocking`.
  - `CvWarning`: `code`, `severity`, `message`, `factIds`, `blockIds`, `unitIds`.
  - `SafeSummary`: `status`, `sections`, `factIds`, `excludedFactIds`.
  - `SummarySection`: `kind`, `heading`, `statements`.
  - `SummaryStatement`: `text`, `factIds`.
- Reglas comprobadas:
  - IDs duplicados invalidan **todos** los hechos que los usan.
  - Conflictos de campo solo dentro de una unidad real; sin unidad no se agrupa.
  - `period_overlap` solo se emite entre unidades reales distintas; sin unidad
    o en la misma unidad no se compara.
  - Los meses inicial y final se interpretan por separado.
  - Un periodo abierto sin año de inicio es `incomplete_period`; `2020` sin
    cierre también, pero `2018 - presente` o `2018 - actual` no.
  - Certificaciones y cursos solo combinan nombre, emisor y periodo cuando hay
    un único nombre y como máximo un emisor y un periodo en la unidad; en caso
    contrario se presentan por separado.
  - Las entradas que no son objetos se descartan con `invalid_fact`; no forman
    parte de `facts` ni del resumen y no alteran el estado. El resto se proyecta
    al contrato de `CvFact` sin claves arbitrarias, con el valor recortado y la
    evidencia conservada.
  - `summary.factIds` no se solapa con `excludedFactIds`; no hay IDs repetidos
    dentro de `summary.factIds`.
  - Trazabilidad: cada `SummaryStatement.factIds` referencia hechos de entrada;
    `summary.factIds` es la unión sin duplicados de las afirmaciones y
    `excludedFactIds` contiene todos los hechos de entrada no representados,
    incluidos inválidos, ambiguos, no resumibles y bloqueados.
  - Un hecho válido no representado se informa como excluido.
  - `ok`: sin incertidumbre de validez ni contradicción bloqueante; los avisos
    no bloqueantes no lo degradan. `partial`: hay exclusiones resumibles o
    incertidumbre; `insufficient`: no hay secciones. `email`, `phone` y
    `location` son `not_summarizable`; `full_name` no forma parte del resumen
    profesional y se excluye por diseño.
  - Las salidas solo exponen las propiedades del contrato; `ValidatedFact.fact`
    se proyecta sin claves arbitrarias de la entrada.
- Limitaciones conocidas: las pruebas usan solo documentos y hechos sintéticos;
  no miden calidad lingüística ni sustituyen una validación con Deno, que no
  está disponible en este equipo. La integración con el procesamiento real se
  completa en la fase 5C; la validación en producción sigue pendiente. El
  consumidor debe tratar los textos del resumen como texto plano, nunca como
  HTML.
- Fuera de alcance de 5B: integración con `cv-process`, persistencia, UI,
  proveedores e IA. La integración se realiza en la fase 5C.

## Fase 5C · integración con `cv-process`

- Flujo anterior: descarga → `extractCvText` → `AiProvider.analyze(texto)` en una
  sola llamada legacy → validación del resumen → `saveCompleted`.
- Flujo actual: descarga → `extractCvDocument` (documento reconstruido con
  bloques y unidades) → `extractCvFacts` con `StructuredProvider` →
  `runCvAnalysis` (validación, contradicciones, advertencias y resumen seguro) →
  `buildLegacyAnalysis` → `saveCompleted`.
- `integration.ts` expone `runCvPipeline(document, provider)` y devuelve:
  - `analysis`: vista legacy `AiResult` compatible con las columnas actuales.
  - `extraction`: hechos, uso, modelo y `FACTS_PROMPT_VERSION`.
  - `result`: `CvAnalysisResult` completo, con hechos válidos/ambiguos/rechazados,
    contradicciones, advertencias y resumen.
  - `status`, `counts`, `warnings` y `contradictions` derivados del resultado.
- La vista legacy usa solo hechos válidos, explícitos, no bloqueados y presentes
  en el resumen seguro; nunca promociona un hecho ambiguo. `candidateName` se
  devuelve solo si hay un único nombre y no existe `identity_conflict`; un nombre
  de más de 160 caracteres se descarta. El resumen es la unión de afirmaciones
  seguras, recortado a 12000 caracteres en un límite de palabra: si se recorta,
  el resultado pasa a `partial`. No se aplican topes artificiales a las listas;
  experiencia exige empresa o puesto, y formación exige institución o programa.
  Las entradas con solo periodo o herramientas no crean registros fantasma.
- Errores: extracción inválida conserva `extract_failed`/`text_too_large`;
  respuesta de hechos inválida lanza `schema_invalid`; fallo desconocido del
  proveedor se sanea como `ai_request_failed`; un resumen legacy insuficiente o
  vacío se rechaza con `summary_length`, salvo la excepción documentada de CV
  sin hechos profesionales utilizables y con resumen determinista de información
  faltante; un fallo de persistencia es `save_failed`.
- Resultado parcial: si el resumen es `partial` o la persistencia recorta el
  resumen, se guarda la vista segura y el resultado de `cv-process` expone
  `analysisStatus: 'partial'` y `warningCount`. La columna `status` sigue siendo
  `completed` porque el procesamiento terminó; no significa que todos los hechos
  se aceptaran. Desde la fase 6 el estado del análisis también se persiste en
  `analysis_status`. `cv-process` registra los códigos únicos de advertencia y
  contradicción en el log (sin texto del CV).
- Persistencia y compatibilidad: no hay cambios de esquema, migraciones, SQL ni
  RLS. Solo se guardan `candidate_name`, `summary`, `experience`, `education`,
  `skills`, `additional`, `model`, `prompt_version`, tokens y fechas. Se persiste
  `FACTS_PROMPT_VERSION` como `prompt_version`. Hasta la fase 5C no cabían en el
  esquema los hechos completos, unidades, evidencia, contradicciones ni
  advertencias; la fase 6 los persiste en `analysis_result` (JSONB versionado) y
  el estado en `analysis_status`. La vista legacy admite un puesto por unidad:
  puestos adicionales quedan en el resumen, no en `experience`.
  `additional.languages` contiene solo nombres de idioma únicos; el nivel
  permanece en el resumen.
- Duplicación: una sola llamada estructurada devuelve hechos y resumen; un solo
  pipeline y un solo `saveCompleted`. No se llama a `generateProfessionalSummary`
  ni al análisis legacy en paralelo. El reclamo y el estado `completed` existentes
  siguen impidiendo reprocesar.

## Fase 6 · persistencia y trazabilidad

- Columnas nuevas en `public.cv_documents`, ambas nullable y sin backfill:
  - `analysis_status`: `ok`, `partial` o `NULL` (documento antiguo o sin traza).
  - `analysis_result`: objeto JSONB con contrato `cv-analysis-v1` o `NULL`.
- `analysis_status` no sustituye a `status`: `status` sigue siendo el estado
  operativo (`pending`, `processing`, `completed`, `error`).
- Contrato `cv-analysis-v1` (`analysis/persistence.ts`):
  - `schema_version`: `"cv-analysis-v1"`.
  - `units`: `DocumentUnit[]` con IDs, tipo, páginas, `blockIds` y
    `reliability`; nunca texto del CV.
  - `facts`: `ValidatedFact[]` con el hecho, su validez y sus códigos; la
    evidencia conserva el texto exacto del bloque ya citado por el hecho (no se
    recorta ni se reconstruye), nunca el documento completo.
  - `contradictions`, `warnings`: estructuras ya producidas por la fase 5A.
  - `summary`: `SafeSummary` completo con secciones, afirmaciones, `factIds` y
    `excludedFactIds`.
- El objeto se construye desde `document.units` y `result` del mismo pipeline;
  no se vuelve a llamar a la IA, no se reconstruye evidencia desde la vista
  legacy y no se guardan respuestas crudas ni prompts.
- Límite: **1 MiB** serializado en UTF-8. Se mide el JSON real; si lo supera se
  lanza `analysis_too_large` y no se marca el documento como completado. No se
  truncan unidades, hechos, evidencias ni advertencias. El tamaño medido no
  incluye la normalización interna de `jsonb` en PostgreSQL; es una cota de
  aplicación, no un CHECK de base.
- Guardado atómico: `saveCompleted` valida forma y tamaño y envía en una sola
  actualización `status`, `analysis_status`, `analysis_result`, campos legacy,
  modelo, prompt, tokens y fechas. Un fallo no deja un `completed` parcial.
- El reclamo (`claimDocument`) limpia `analysis_status` y `analysis_result` de
  forma condicional a `status`/`attempts`, y el guardado sigue exigiendo
  `attempt_id`, por lo que un worker antiguo no puede sobrescribir la traza.
- Documentos antiguos: `NULL` en ambas columnas; la capa de datos los expone
  como `analysisStatus: null` y `analysisResult: null`. No se asume `ok`.
- Acceso: las evidencias incluyen fragmentos literales del CV y quedan
  protegidas por la misma policy `cv_documents_select_hr` que el documento
  original: solo `is_cv_hr()` puede leer la fila. No se añaden INSERT/UPDATE/
  DELETE para `authenticated` ni se cambia RLS, Storage o `is_cv_hr()`.
- Privacidad: `analysis_result` puede contener datos personales en las
  evidencias. No debe aparecer en logs, errores, URLs, telemetría ni diagnóstico.
  La retención/eliminación requiere aprobación antes de procesar CV reales;
  mientras tanto solo se usan datos sintéticos. No se autoriza todavía el uso con
  CV reales ni se ha decidido conservar esos fragmentos en producción.
- La base no impone la invariante “`completed` siempre con traza”: las filas
  antiguas y las restauraciones pueden tener `NULL`. La aplicación exige
  `analysis` en `saveCompleted`; no se añade un CHECK que rompería filas previas
  o rollbacks. `analysis_status` no admite `insufficient` a propósito: ese
  estado no se persiste como completado.
- Orden de despliegue obligatorio: **primero** aplicar y verificar la migración
  (columnas y constraints), **después** desplegar `cv-process`. El reclamo limpia
  `analysis_status`/`analysis_result`; si las columnas no existen, el `claim`
  falla y el procesamiento existente se bloquea. La migración local
  `20261214060926_add_cv_analysis_persistence.sql` está versionada; no hay
  aplicación remota confirmada ni un proyecto QA activo (el proyecto QA fue
  eliminado). No asumir que está aplicada en producción ni en otro Supabase.
- Migración:
  `supabase/migrations/20261214060926_add_cv_analysis_persistence.sql` añade
  columnas y restricciones de estado y objeto JSONB, sin tocar datos existentes.
  El `ADD CHECK` valida la tabla bajo lock; con el tamaño actual de
  `cv_documents` es aceptable. Cualquier aplicación en un entorno autorizado
  debe hacerse en una ventana controlada; esta documentación no la ejecutó.
- Validación posterior en un entorno autorizado: aplicar la migración y verificar
  las columnas/constraints; procesar un CV sintético, comprobar
  `analysis_status`/`analysis_result` y consultar de nuevo la fila desde la capa
  de datos. `tests/sql/76_cv_analysis_persistence.sql` prueba la migración en una
  base local desechable, no en producción.

## Fase 7 · interfaz de análisis y trazabilidad

- El detalle de cada resultado de CV incluye una sección **“Análisis del CV”**
  dentro de la tarjeta existente, sin sustituir el resumen profesional ni las
  secciones legacy.
- La lectura se realiza con `CvCore.normalizeAnalysis(doc)` (`assets/cv-core.js`);
  consume `analysisStatus` y `analysisResult` ya expuestos por la capa de datos.
  No hay escrituras nuevas ni consultas directas a Supabase desde `app.js`.
- La interfaz muestra:
  - Estado del análisis: `ok`, `partial` o sin análisis disponible, separado del
    estado operativo `status`.
  - Conteos de hechos totales, válidos, ambiguos, rechazados/excluidos,
    advertencias y contradicciones.
  - Hechos agrupados por categoría, con campo, valor, estado, validez, unidad,
    incidencias y evidencias desplegables (texto literal, página y sección).
  - Unidades documentales con tipo, rango de páginas, confiabilidad, sección,
    número de bloques y hechos asociados.
  - Advertencias y contradicciones con etiquetas comprensibles, severidad,
    bloqueo, hechos/unidades relacionados y explicación estática del código.
  - Resumen seguro con estado, secciones, afirmaciones y referencias a
    `factIds`/`excludedFactIds`, mostrando por separado los hechos incluidos y
    los excluidos.
- Los valores técnicos se traducen a etiquetas en español; los identificadores
  internos solo aparecen como referencias secundarias.
- Contrato compatible: solo se interpreta `schema_version === "cv-analysis-v1"`.
  Un resultado ausente, inválido o con versión desconocida muestra “Sin análisis
  disponible” y no bloquea el resto del detalle. Las filas antiguas con `NULL`
  siguen funcionando.
- Todo el contenido se escapa como texto; no se guarda en `localStorage` ni
  `sessionStorage`, no se registra en consola y no se añaden descargas o
  ediciones de evidencias.
- Limitaciones: no hay pruebas de navegador automatizado ni capturas; la
  verificación es de lógica pura y estática. La vista no modifica el análisis ni
  presenta el resumen como evaluación definitiva. Las unidades persistidas no
  conservan el título de sección: se muestra el tipo y el `sectionId` como
  referencia. Si un análisis parcial no incluye `summary`, la interfaz muestra
  “Sin resumen seguro disponible” sin ocultar los hechos disponibles.

## Fase 8 · pruebas integrales y límites de validación

- `tests/cv/end-to-end.test.ts` recorre con datos sintéticos:
  `buildDocument → proveedor simulado → extractCvFacts → runCvAnalysis →
  buildPersistedAnalysis → payload atómico de saveCompleted → recuperación →
  CvCore.normalizeAnalysis`. Cubre `ok`, `partial`, documento antiguo, error de
  proveedor y contrato de trazabilidad sin documento completo.
- `tests/cv/security-static.test.ts` comprueba la clave pública `anon`, ausencia
  de `service_role`/secretos en frontend, ausencia de escrituras o almacenamiento
  de evidencias en el navegador, RLS exclusiva de RH, grants de solo lectura,
  migración sin cambios de RLS/grants y logs sin contenido del CV.
- `tests/cv/contracts.test.ts` contrasta `schema.sql` con la migración, la
  versión `cv-analysis-v1`, el límite de 1 MiB y los campos consumidos por la
  capa de datos y la interfaz.
- La suite local incluye pruebas backend e interfaz; las nuevas pruebas de la
  fase 4A cubren `cv-profile-v2`, hash, permisos y persistencia conjunta.
- Limitaciones de entorno: Deno, PostgreSQL/`psql` y navegador no están
  disponibles; `deno check`, `tests/sql/**` y la validación visual/DOM quedan
  pendientes. La extracción real de PDF/DOCX y la persistencia contra Supabase
  tampoco se ejecutan en estas pruebas.

## Fase 9 · preparación de despliegue

- La auditoría, requisitos de variables, Storage, migración, procedimiento por
  etapas, criterios de aceptación y reversión están en
  [`DEPLOYMENT.md`](./DEPLOYMENT.md).
- Decisión: implementación integrada en `main` tras el PR #46, **no lista para
  uso operativo ni para procesar CV reales**. El módulo no está actualmente en
  uso operativo en producción; producción no es un entorno de pruebas. No hay un
  proyecto QA activo (fue eliminado), no hay aplicación remota de migraciones
  confirmada y no debe asumirse despliegue ni verificación actual de Edge
  Functions o frontend. `CV_AI_ENABLED=false` y `CV_PROCESSING_PAUSED=true` se
  mantienen.
- El estado efectivo de `attempt_id`, `additional`, los CHECK/índices de
  `analysis_*` y el resto del esquema remoto no está confirmado; la auditoría de
  dependencias, el impacto y la comprobación de solo lectura están en
  `DEPLOYMENT.md` §4.
- Esta documentación no ejecuta SQL, migraciones, despliegues ni cambios en
  Supabase. Las pruebas locales Node/SQL se conservan; no sustituyen una
  verificación en un entorno autorizado.

## Correcciones posteriores a la auditoría

- La pausa es fail-closed: solo `CV_PROCESSING_PAUSED=false` la desactiva;
  ausente, vacía o inválida mantiene el procesamiento pausado.
- `analysis_too_large` es un error terminal: no se reclama de nuevo ni se llama
  al proveedor; la interfaz no ofrece reintento para ese código.
- Si el resumen legacy se recorta, `analysis_status` y el estado del resumen
  persistido quedan ambos en `partial`; no se truncan hechos ni evidencias.
- `MockStructuredProvider` se usa en pruebas Node para recorrer el pipeline sin
  red ni tokens. No se añadió una ruta de proveedor mock al runtime.
- `DEPLOYMENT.md` incluye la auditoría de `additional`, el preflight de fusión y
  los requisitos para un entorno autorizado. El proyecto QA
  `qaipllwgoocfesloivgj` fue eliminado y no se recrea como requisito.

## Fase 10 · herramientas locales de pruebas tras eliminar QA

- El proyecto Supabase de QA `qaipllwgoocfesloivgj` fue eliminado
  intencionalmente por el propietario. No hay QA activo, usuarios sintéticos
  existentes, bucket disponible, Edge Functions desplegadas en QA ni historial
  remoto vigente que reconciliar. No se debe conectar con el proyecto eliminado
  ni recrear QA como requisito de esta etapa.
- `index.test.html` es el punto de entrada local aislado. No carga
  `assets/config.js`, no registra Service Worker y no reutiliza cachés de
  producción. Sigue siendo útil para revisar la interfaz con configuración local,
  pero sin un Supabase autorizado no permite validar RLS, Storage ni Edge
  Functions reales.
- `assets/config.test.example.js` es la plantilla versionada;
  `assets/config.test.local.js` está ignorado por Git y no existe en el
  repositorio. La plantilla y la guarda todavía referencian el `project-ref` del
  proyecto QA eliminado; no son un destino válido actual y no deben usarse para
  intentar conexión.
- `assets/test-config-guard.js` rechaza configuración ausente, otro proyecto,
  claves arbitrarias, `service_role` o JWT de otro `ref`. `validateTestConfig`
  acepta el formato de publishable key/JWT anon y `verifyTestProject` realiza una
  petición de solo lectura al endpoint REST fijo del proyecto configurado, con
  límite de tiempo y sin seguir redirecciones. La lógica se conserva como
  herramienta local; su referencia al QA eliminado deberá revisarse en una tarea
  separada si se autoriza un entorno nuevo.
- `assets/test-bootstrap.js` no carga el portal hasta que `verifyTestProject`
  devuelve `ok: true`; si falla, muestra el mensaje y detiene el arranque.
  Cuando no se puede comprobar el proyecto, no hay arranque ni alternativa con
  configuración productiva.
- `tools/serve-test.mjs` sirve únicamente `index.test.html` y `assets/` en
  `127.0.0.1`, usando módulos nativos de Node. Se conserva como utilidad local
  sin requerir una instancia Supabase.
- `supabase/config.toml` fija `verify_jwt=true` para las cuatro funciones CV;
  ello no implica que estén desplegadas ni verificadas actualmente.
- No hay aplicación remota confirmada de las migraciones CV, incluidas
  `add_cv_analysis_persistence` ni la fusión `20261215045613`; no asumir esquema
  ni funciones desplegadas en producción u otro entorno. El estado remoto es
  **no verificado**.
- No se modificó producción ni se activó IA. `CV_AI_ENABLED=false` y
  `CV_PROCESSING_PAUSED=true` siguen vigentes.

## Fase 4A — MVP funcional de CV Analyzer

- `cv-profile-v2` se construye de forma determinista desde los hechos validados
  de `cv-analysis-v1` (`analysis/profile.ts`). No hay una segunda llamada a IA.
- El perfil usa solo hechos `valid`, `explicit` y no bloqueados. Los campos que
  el contrato de hechos todavía no extrae de forma segura quedan en `null` o
  `[]`: edad, tipo de experiencia, estado de formación, movilidad, licencia de
  conducir, expectativa salarial y logros. Si una unidad contiene varios idiomas
  o certificaciones, sus campos se emparejan por orden; si el orden no es
  fiable, el campo secundario queda en `null`.
- `cv-analysis-v1` conserva en `fact.value` el texto literal validado contra la
  evidencia, que puede estar en el idioma original del CV. La misma llamada de
  extracción aporta `profile_value` (`string` o `null`) solo cuando un campo
  genérico necesita traducción al español, pero el servidor solo lo usa en
  campos genéricos (`PROFILE_VALUE_FIELDS`: puesto, responsabilidad,
  actividad, programa/nivel de formación, habilidades administrativas,
  operativas u otras genéricas, idioma y disponibilidad/notas). Nombres de
  personas, empresas, instituciones, correos, teléfonos, ubicaciones, fechas y
  periodos, certificaciones, cursos y sus emisores, productos, tecnologías,
  herramientas y denominaciones oficiales se conservan siempre literales desde
  `value`; si el proveedor envía `profile_value` en un campo protegido o fuera
  de la política, se descarta. La ficha y el resumen seguro usan
  `factDisplayValue()`; si `profile_value` es `null` o falta (incluidos los
  análisis antiguos) se usa `value` como fallback y la evidencia conserva
  siempre el texto literal. `FACTS_PROMPT_VERSION` es `cv-facts-v2`.
- Certificaciones y cursos de `cv-profile-v2` usan `name`, `institution` y
  `date`; el adaptador mapea los hechos `name`, `issuer` y `period` a esos
  campos.
- `hr_candidates` guarda una ficha por candidato y `profile_overrides` contiene
  exclusivamente ajustes manuales de RH como mapa plano de rutas de campo
  (`candidate.full_name`, `summary`, `experience.0.position`, etc.) a su valor
  corregido; `null` limpia un campo escalar y `[]` limpia una lista. No se
  modifican ni se sobrescriben `cv_documents.analysis_profile`,
  `analysis_result` ni los hechos originales. La ficha mostrada combina ambos
  en el navegador (`CvCore.normalizeProfile` → `CvCore.applyProfileOverrides`);
  un campo sin ajuste conserva el valor original y no se inventan campos vacíos.
- La edición de perfiles está disponible solo para admin RH y pasa por la RPC
  `update_cv_candidate_profile(p_candidate_id, p_profile_overrides)`
  (`supabase/migrations/20261215045600_add_cv_profile_overrides_rpc.sql`):
  valida rutas, tipos y límites; actualiza solo `hr_candidates.profile_overrides`
  y registra cada campo cambiado en `hr_candidate_changes` con
  `changed_by = auth.uid()`, `created_at` y los valores efectivos anteriores y
  nuevos del perfil (combinando `analysis_profile` con `profile_overrides`:
  restaurar el original muestra el valor original y limpiar muestra vacío).
  `20261215045603_fix_cv_profile_audit_effective_values.sql` reemplaza la RPC
  para aplicar esa semántica de auditoría, y
  `20261215045613_add_cv_candidate_merge.sql` la redefine para priorizar el
  perfil del documento vigente y rechazar claves indexadas fuera de rango o con
  índices no canónicos respecto al perfil base. La RPC es `security definer` con
  `search_path = ''`, exige `is_cv_hr_admin()` y revoca el UPDATE directo de
  `profile_overrides` para que no exista una vía sin auditoría. Un miembro RH
  viewer solo consulta el perfil y su historial, y descarga el original.
- La UI ofrece «Editar perfil» (solo admin RH) e «Historial» (RH viewer/admin)
  sin mostrar JSON ni detalles técnicos; los cambios persisten al recargar
  porque `profile_overrides` se lee de `hr_candidates`.
- `cv_documents.candidate_id` relaciona el documento con su ficha. La migración
  crea una ficha por cada documento histórico sin candidate_id.
- `cv_documents.file_sha256` se calcula en el servidor sobre los bytes reales.
  La reserva atómica de duplicados se implementa en el Bloque 3
  (`acquire_cv_hash_reservation()` + `cv_hash_reservations`): un hash ya
  completado o con un propietario activo evita una segunda llamada a IA y marca
  el nuevo documento como `duplicate_file`. La reserva no fusiona candidatos
  automáticamente; la fusión manual de fichas está implementada en el Bloque 4.
  Ya no existe la comprobación best-effort `findCompletedHash()`.
- `cv_documents.analysis_profile` se persiste en la misma actualización que
  `analysis_result`. Un fallo de persistencia no marca el documento como
  completado.
- `cv-delete` elimina el documento y el objeto de Storage; la ficha
  `hr_candidates` se conserva salvo la limpieza protegida de huérfanas. El
  reemplazo de CV del Bloque 2 conserva la misma ficha y no crea otro candidato;
  la fusión manual de fichas está integrada en el Bloque 4. En el rollback de
  `cv-create`, `insertDocuments()` y `deleteDocumentRows()` usan
  `delete_cv_documents_safe()` y `cleanup_cv_orphan_candidates()` mediante
  `deleteOrphanCandidates()`: la RPC de limpieza nunca elimina fichas fusionadas,
  referenciadas por eventos o con auditoría histórica. Si falla la limpieza,
  registran `candidate_cleanup_failed` o `document_cleanup_failed` con etapa,
  conteos y código; `deleteDocumentRows()` devuelve `ok: false` y no se informa
  éxito.
- Permisos: `is_cv_hr_viewer()` permite consultar y descargar a RH admin o
  miembro activo, nunca al superadmin. `is_cv_hr_admin()` exige RH admin activo.
  `cv-create`, `cv-process` y `cv-delete` usan admin; `cv-download` usa viewer.
  `hr_candidate_changes` es de solo lectura desde el navegador y
  `profile_overrides` solo se modifica mediante la RPC auditada.
- La ficha de la interfaz muestra datos de contacto, resumen, experiencia,
  formación, habilidades, idiomas, certificaciones, cursos e información
  adicional. No muestra JSON crudo, evidencias, IDs de hechos, prompts, tokens
  ni detalles del proveedor. Si `analysis_profile` es nulo, usa la vista legacy.

## Bloque 2 · reemplazo seguro del CV

- Solo un **admin RH** puede reemplazar el CV de un candidato existente. La
  acción «Reemplazar CV» aparece en la ficha vigente y en el Historial; RH
  member (viewer) no la ve y, aunque llamara a las funciones, `cv-create` y
  `cv-process` exigen `is_cv_hr_admin()`. El reemplazo conserva la misma ficha
  `hr_candidates` y sus `profile_overrides`; no se crea otro candidato ni se
  modifican `analysis_profile` o `profile_overrides` por el simple hecho de
  reemplazar el archivo.
- Modelo: `hr_candidates.current_document_id` apunta al documento vigente y
  `cv_documents.replaces_document_id` identifica el documento anterior de una
  fila de reemplazo. La migración
  `20261215045608_add_cv_replacement.sql` añade ambas columnas, backfillea el
  documento vigente de cada candidato existente, crea un índice único parcial
  para permitir como máximo un reemplazo `pending`/`processing` por candidato y
  añade un trigger que impide modificar o eliminar el documento vigente mientras
  exista un reemplazo activo. No añade tablas nuevas.
- Preparación: el navegador valida el archivo (PDF/DOCX, no vacío, ≤ 10 MB),
  pide `cv-create` con `replaceDocumentId` y un único archivo, y recibe un
  token y una ruta generados por el servidor. `prepare_cv_replacement()` bloquea
  la ficha, comprueba que el documento sea el vigente, que esté en
  `completed`/`error` y que no haya otro reemplazo activo, y crea la fila nueva
  en `pending` enlazada al mismo candidato. El puntero vigente y el archivo
  anterior no se tocan durante esta etapa.
- Subida y validación: el archivo se sube con la URL firmada existente. Si la
  validación local, la creación o la subida fallan, el CV anterior permanece
  intacto. Si la fila `pending` ya existe y la subida falla, se intenta su
  limpieza con `cv-delete` (tumba `delete_pending_upload` si pudo emitirse una
  URL) sin tocar el documento vigente. Después de subir, `cv-process` valida
  bytes reales, tamaño, tipo, SHA-256, duplicados, extracción y longitud de
  texto antes de activar el reemplazo.
- Activación y limpieza: solo tras superar la validación de bytes,
  `promote_cv_replacement()` mueve `current_document_id` al nuevo documento y
  deja el anterior en tumba `delete_pending` en una misma transacción. La
  función es idempotente para que un reintento complete la limpieza. Después se
  elimina el objeto de Storage y la fila anterior; si cualquiera de los dos
  falla, el nuevo documento sigue vigente y el anterior conserva su tumba para
  completar la eliminación desde Historial con `cv-delete`. La interfaz muestra
  un aviso honesto de limpieza pendiente y no afirma que todo se eliminó.
- Análisis: la activación ocurre antes de la llamada a IA. Si el análisis del
  nuevo CV falla, el nuevo documento queda vigente en `error` (no se elimina) y
  RH admin puede reintentarlo manualmente; no hay reintentos automáticos. Si el
  análisis falla o el procesamiento está pausado/desactivado antes de la
  validación, el documento anterior sigue vigente.
- Concurrencia: `prepare_cv_replacement()` y `promote_cv_replacement()` son
  `SECURITY DEFINER` con `search_path=''`, bloquean la ficha con `FOR UPDATE` y
  solo tienen `EXECUTE` para `service_role`; `anon` y `authenticated` no pueden
  ejecutarlas. El índice único parcial y la comprobación del puntero vigente
  impiden que dos reemplazos simultáneos dejen documentos vigentes
  inconsistentes. El trigger de protección también bloquea un `cv-delete`
  manual del documento vigente mientras hay un reemplazo activo.
- UI: la lista de resultados solo muestra documentos vigentes; el Historial
  etiqueta el documento vigente, el reemplazo pendiente/en proceso, el rechazo
  de reemplazo y la limpieza pendiente del archivo anterior o de una subida
  fallida. `CvCore.canReplaceCv()` exige admin, documento vigente en
  `completed`/`error`, sin eliminación pendiente y sin otro reemplazo activo.
- Despliegue: `20261215045608_add_cv_replacement.sql` debe aplicarse antes de
  desplegar las Edge Functions y el frontend actualizados, porque
  `cv-create`/`cv-process` usan las RPC nuevas y el navegador selecciona
  `current_document_id` y `replaces_document_id`. La migración está versionada,
  pero no hay aplicación remota confirmada; no se ejecutó desde este repositorio
  y el proyecto QA fue eliminado. `tests/sql/78_cv_replacement.sql` es una prueba
  local de estructura, permisos, protección y transición feliz.

## Bloque 3 · reserva atómica de CV duplicados por SHA-256

- **Arquitectura elegida:** tabla independiente
  `public.cv_hash_reservations` con `file_sha256` como clave primaria,
  `document_id` propietario/completado, `attempt_id` del intento propietario,
  `state` (`processing`/`completed`), `expires_at` y `created_at`/`updated_at`.
  No se añade un índice único sobre `cv_documents.file_sha256`: así se evitan
  bloqueos por duplicados históricos, se conservan los documentos `error`
  reintentables y no se rompen reemplazos ni filas antiguas. La clave primaria
  y el bloqueo `FOR UPDATE` de la fila de reserva serializan la adquisición.
- **Ciclo de vida y estados:**
  1. `cv-process` reclama el documento (`pending`/`error`/`processing` obsoleto
     -> `processing`) con `claimDocument()`, que genera un `attempt_id` nuevo y
     limpia `file_sha256`.
  2. Descarga y valida los bytes reales y calcula el SHA-256 en el servidor.
  3. Llama a `acquire_cv_hash_reservation(p_document_id, p_attempt_id,
     p_file_sha256)`. La RPC valida que el documento siga en `processing`, sin
     `error_code`, con el mismo `attempt_id`. Comprueba si existe algún
     `cv_documents` con ese hash en `completed` (incluidos los históricos sin
     fila de reserva) y devuelve `duplicate` sin llamar a la IA. Si no, bloquea
     la reserva con `FOR UPDATE`:
     - propietario vigente (documento existente en `processing`, sin
       `error_code`, con el mismo `attempt_id` y `updated_at` dentro de los
       últimos 15 min) de otro documento/intento -> `duplicate`, aunque
       `expires_at` ya haya pasado;
     - propietario vigente del mismo documento e intento -> `acquired`
       idempotente y renueva el lease;
     - propietario realmente obsoleto (`updated_at` con más de 15 min), en
       `error`/tumba, con intento perdido (`attempt_id` distinto), en otro estado
       o inexistente -> se sustituye atómicamente por el nuevo propietario;
     - `completed` cuyo documento completado sigue existiendo -> `duplicate`;
     - sin fila -> `INSERT ...` atómico; una colisión `unique_violation` espera
       y reevalúa la fila existente. `lease_lost` si el documento o intento ya no
       son los reclamados.
  4. Solo con `acquired` continúa extracción, activación de reemplazo si
     aplica, autorización atómica previa a IA y llamada al proveedor. La
     autorización llama a `authorize_cv_ai_processing(p_document_id,
     p_attempt_id, p_file_sha256)`, que en una única transacción bloquea el
     documento y la reserva y exige: documento existente en `processing`, sin
     `error_code`, con el mismo `attempt_id`; reserva existente en `processing`
     con `document_id`, `attempt_id` y `file_sha256` coincidentes. Si algo no
     coincide devuelve `false`, el worker responde conflicto `lease_lost` y no
     llama a IA; si coincide renueva `updated_at` y `expires_at`. Así un worker
     que perdió la reserva durante una extracción larga no puede autorizar la
     IA. `duplicate` termina en `error` con código `duplicate_file` (sin IA);
     `lease_lost` devuelve conflicto sin marcar error.
  5. Al guardar `completed`, el trigger `sync_cv_document_hash_reservation()`
     exige que la reserva pertenezca al documento y `attempt_id` y esté vigente
     (`expires_at > now()`); la pasa a `completed` con `expires_at = NULL` en la
     misma transacción que actualiza `cv_documents`. Un documento no puede
     completarse con hash si no posee una reserva válida.
  6. Al pasar a `error` (proveedor, extracción, `analysis_too_large`, tumba o
     `duplicate_file`), el trigger libera únicamente la reserva `processing` del
     `attempt_id` anterior. Al reclamar de nuevo el mismo documento, el cambio
     de `attempt_id` libera la reserva vieja; el intento nuevo adquiere una
     nueva. Al salir de `completed` (eliminación o reemplazo), se libera la
     reserva `completed`; al borrar la fila, `ON DELETE CASCADE` elimina la
     reserva. Un worker antiguo no puede liberar ni finalizar la reserva de un
     intento posterior porque todas las operaciones se condicionan por
     `document_id` + `attempt_id`.
- **Expiración y recuperación:** el lease `expires_at` de una reserva
  `processing` es de 15 minutos, alineado con `STALE_PROCESSING_MS`. Su
  expiración **no es suficiente por sí sola** para robar la reserva: la RPC
  consulta el documento propietario real y solo sustituye si ya no existe, no
  está en `processing`, tiene `error_code`, perdió su `attempt_id` o su
  `updated_at` superó los 15 minutos (procesamiento obsoleto).
  `authorize_cv_ai_processing()` actualiza `updated_at` del documento y renueva
  el `expires_at` de la reserva justo antes de la llamada a IA, por lo que la
  antigüedad se mide desde el documento propietario y no solo desde la reserva;
  un propietario con `updated_at` reciente sigue bloqueando aunque `expires_at`
  haya vencido. Un fallo al marcar `error` o una caída de Edge Function deja la
  reserva hasta que el documento quede obsoleto o cambie de intento; una
  recuperación manual de `processing` obsoleto cambia `attempt_id`, el trigger
  libera la anterior y el nuevo intento adquiere la suya. El umbral de 15 min es
  una cota superior al máximo de ejecución de Edge Functions (400 s), por lo que
  un worker antiguo no sigue vivo cuando el propietario se considera obsoleto.
- **Autorización y carrera de recuperación:** `authorize_cv_ai_processing()`
  bloquea primero el documento (`FOR UPDATE`, mismo orden que el trigger y el
  reclamo) y después la reserva (`FOR UPDATE`). Si otra transacción recupera la
  reserva mientras la autorización espera, PostgreSQL devuelve la versión
  confirmada más reciente y la comprobación de `document_id`/`attempt_id` falla;
  si la autorización obtiene antes el bloqueo, renueva `updated_at` y la
  recuperación posterior ve al propietario vigente y recibe `duplicate`. Un
  worker que perdió la reserva nunca obtiene autorización para llamar a IA.
- **Duplicados y candidatos:** la política de detección por hash es global: un CV
  idéntico a un documento `completed` o en `processing` activo se rechaza con
  `duplicate_file`; la detección automática no fusiona candidatos ni sobrescribe
  fichas, `profile_overrides` o auditoría. La fusión de fichas es una operación
  manual y explícita del Bloque 4 (con vista previa, conflictos y trazabilidad),
  no una consecuencia automática de un duplicado de hash. En reemplazos, la reserva se adquiere antes de extraer y activar:
  un archivo con el mismo hash que el CV vigente termina en `error` en la fila
  de reemplazo sin activar ni eliminar el documento anterior. Un documento
  `error` reintentable (incluido `duplicate_file`) no bloquea el hash: al
  reintentarlo se vuelve a calcular el hash, se adquiere si el propietario
  anterior ya falló/liberó y, si el completado sigue existiendo, vuelve a
  rechazarse como duplicado.
- **Compatibilidad histórica:** los documentos con `file_sha256 NULL` siguen
  siendo consultables y no participan en duplicados; los completados históricos
  con hash no nulo bloquean duplicados mediante la comprobación dentro de la
  misma RPC, aunque no tengan fila en `cv_hash_reservations`. No se hace
  backfill de reservas para evitar conflictos entre duplicados históricos.
- **Seguridad:** `cv_hash_reservations` tiene RLS activa y no concede permisos
  directos a `public`, `anon`, `authenticated` ni `service_role`. Las RPC
  `acquire_cv_hash_reservation(uuid, uuid, text)` y
  `authorize_cv_ai_processing(uuid, uuid, text)` y el trigger
  `sync_cv_document_hash_reservation()` son `SECURITY DEFINER` con
  `search_path=''`; solo `service_role` tiene `EXECUTE`. `cv-process` sigue
  validando JWT + `is_cv_hr_admin()` y la pausa antes de usar `service_role`.
  El hash no se envía al navegador ni se registra en logs; los errores de las
  RPC solo registran documento y código.
- **Migración y pruebas:** `20261215045611_add_cv_hash_reservations.sql` crea
  tabla, índice, trigger, ambas RPC, permisos y comentarios; debe aplicarse antes
  de desplegar `cv-process` actualizado (si falta alguna RPC, el procesamiento
  falla cerrado). `tests/cv/hash-reservation.test.ts` cubre en lógica pura
  simultaneidad de dos documentos, duplicado completado, liberación por fallo,
  reintento, protección de intento y autorización previa a IA con propietario
  legítimo, reserva recuperada, intento cambiado, documento eliminado o no
  procesable; `tests/cv/hash-reservation-static.test.ts` revisa contratos
  estáticos. `tests/sql/79_cv_hash_reservation.sql` prueba en `portal_test`
  estructura/permisos y usa dos conexiones `dblink` con transacciones
  concurrentes reales para comprobar que solo una adquiere la reserva y la otra
  queda bloqueada hasta recibir `duplicate`, además de liberación, reserva
  expirada con propietario vigente (no se roba), propietario realmente obsoleto
  (se recupera), `attempt_id`, worker antiguo, completado que sigue bloqueando
  tras un reintento, autorización atómica (casos A–D) y carrera concurrente
  entre recuperación y autorización en ambos órdenes con `dblink`, completados
  históricos y documentos sin hash. La prueba SQL requiere `dblink` local y no
  se ejecutó en este entorno.
- **Limitaciones conocidas:** la detección de duplicados es global y no fusiona
  automáticamente candidatos; la fusión de fichas es manual (Bloque 4). Un
  `duplicate_file` concurrente queda como error reintentable y no como copia del
  resultado. Si alguna RPC no está aplicada, `cv-process` falla cerrado al
  intentar reservar o autorizar. La reserva no bloquea una consulta de solo
  lectura ni la descarga de documentos existentes. Los documentos históricos con
  hash duplicado siguen existiendo; la política solo impide nuevos procesamientos
  con IA.

## Bloque 4 — fusión manual de fichas duplicadas

La fusión de fichas es **manual, exclusiva de un administrador de RH activo**
(`auth.uid()` + `is_cv_hr_admin()`) y no se hace desde el navegador con escrituras
directas. El diseño aprobado está en `CANDIDATE_MERGE_DESIGN.md`.

- **RPC:** `preview_cv_candidate_merge(source, target, current_document)` es de
  solo lectura y devuelve fichas, documentos, opciones de vigente, bloqueos,
  conflictos de `profile_overrides` y `expected`. `merge_cv_candidates(...)`
  bloquea en orden global `hr_candidates (id) → cv_documents (id) →
  cv_hash_reservations (file_sha256)`, revalida todo tras los bloqueos y exige
  `p_expected` completo. `40P01`, `55P03` y `57014` se traducen a
  `merge_retryable_conflict` sin reintentar dentro de la transacción.
- **Snapshot e invariantes:** `p_expected` y el evento guardan hashes SHA-256
  mediante `cv_merge_sha256` (`pgcrypto.digest`) con timestamps UTC y orden
  determinista; no hay fallback MD5. Las decisiones de override (`target`,
  `source`, `remove`, `{value: ...}`) deben ser explícitas para cada conflicto y
  se validan contra el `analysis_profile` del documento vigente elegido.
- **Bloqueos:** se rechazan reemplazos activos, documentos `pending`/`processing`,
  tumbas `delete_pending`/`delete_pending_upload` y reservas SHA-256 en
  `processing` (también con `expires_at` vencido), además de cadenas de
  reemplazo inconsistentes o cíclicas. La fusión no borra documentos ni objetos
  de Storage.
- **Origen y cadenas:** `current_document_id` es la fuente del perfil vigente y
  los overrides solo se aplican a ese documento. La ficha origen queda persistente
  y terminal (`merged_into_candidate_id`/`merged_at`), con auditoría intacta y no
  reutilizable; se permiten cadenas `A → B → C` resolviendo la raíz en lectura.
  `cv_candidate_merges` es append-only (trigger `BEFORE UPDATE OR DELETE` y
  permisos revocados para `PUBLIC`, `anon`, `authenticated` y `service_role`,
  conservando solo `SELECT` con RLS para RH) y `hr_candidate_changes.merge_id`
  identifica los cambios derivados. Triggers/FKs impiden borrar fichas fusionadas,
  con trazabilidad o auditoría, y constraint triggers diferidos garantizan al
  `COMMIT` la correspondencia entre ficha terminal y evento. La FK `merged_by`
  usa `ON DELETE RESTRICT` para preservar la identidad histórica del evento. La
  vista previa devuelve los blockers `merge_no_current_document` (sin documento
  vigente con overrides que reconciliar) e `invalid_replacement_chain`
  (referencias inexistentes, fuera de la unión o ciclos de reemplazo); la RPC de
  ejecución mantiene sus validaciones independientes.
- **Protección de limpieza/borrado:** `delete_cv_documents_safe(uuid[])` y
  `cleanup_cv_orphan_candidates(uuid[])` son RPC `SECURITY DEFINER` con
  `search_path=''`, `EXECUTE` solo para `service_role`; `deleteDocumentRow(s)` y
  `deleteOrphanCandidates` en `data.ts` las usan y registran fallos/retryable.
  `update_cv_candidate_profile`, `prepare_cv_replacement` y
  `promote_cv_replacement` rechazan fichas fusionadas y mantienen el orden de
  bloqueo ficha → documentos.
- **Interfaz:** botón “Fusionar fichas” solo para admin RH, modal de selección y
  vista previa con bloqueos/conflictos, resolución obligatoria antes de confirmar,
  actualización de vista previa ante `merge_preview_stale`/retryable, historial
  combinado deduplicado por `hr_candidate_changes.id` con línea de tiempo de
  eventos, y bloqueo/aviso ante cadenas inconsistentes o fichas terminales.
- **Migración y pruebas:** `supabase/migrations/20261215045613_add_cv_candidate_merge.sql`
  (y `supabase/schema.sql` consolidado) debe aplicarse solo tras el preflight de
  solo lectura documentado en `DEPLOYMENT.md` y con autorización separada.
  `tests/sql/80_cv_candidate_merge.sql` cubre en `portal_test` fusión simple,
  elección de vigente, conflictos/decisiones, cadena `A→B→C`, determinismo y
  manipulaciones de `p_expected`, bloqueos, rollback intermedio, seguridad y
  concurrencia con `dblink`; requiere `dblink` local y nunca se ejecuta contra
  Supabase. `tests/cv/candidate-merge.test.js` cubre lógica pura de estados,
  raíz/cadena, decisiones y contratos estáticos de frontend/SQL/backend.
- **Estado local:** esta fase se implementó solo en local. No se aplicó la
  migración ni se desplegaron funciones/frontend en Supabase; `CV_AI_ENABLED=false`
  y `CV_PROCESSING_PAUSED=true` se mantienen. La prueba SQL 80 y las pruebas Node
  relacionadas se ejecutaron contra el PostgreSQL local `portal_test` y Node 24,
  sin usar producción ni CV reales.

- Todas las funciones validan el JWT contra Supabase Auth y consultan
  `public.is_cv_hr_viewer()` o `public.is_cv_hr_admin()` **con el JWT del
  usuario**. Las funciones de escritura exigen admin; la descarga exige viewer.
  Nunca se usa `service_role` para autorizar.
- `service_role` se usa solo después de autorizar: insertar filas, reclamar,
  descargar, firmar y borrar.
- La ruta de Storage la genera el servidor (`<document_id>/<uuid>.<ext>`); el
  navegador nunca envía rutas y solo recibe el token y la ruta ya generada.
- `cv_documents` no tiene INSERT/UPDATE/DELETE para `authenticated`.
- El bucket `hr-cvs` es privado; solo hay policy de lectura para RH.
- Los logs solo contienen identificadores, códigos y duración. No se registran
  CV, nombres, rutas de Storage ni URLs firmadas.
- El contenido del CV se marca como no confiable en el prompt. El servidor
  valida los campos requeridos y sus límites, y persiste solo la estructura
  permitida; OpenAI también aplica Structured Outputs. Ningún proveedor genera
  puntuaciones ni recomendaciones.

Las funciones deben desplegarse con `verify_jwt = true`. Además, cada función
vuelve a validar el JWT y el perfil, de modo que el ajuste del gateway es una
capa adicional y no la única.

## Contrato JSON de `cv_documents`

| Columna | PostgreSQL | Aplicación |
|---|---|---|
| `experience` | `jsonb`, array | `ExperienceItem[]` |
| `education` | `jsonb`, array | `EducationItem[]` |
| `skills` | `jsonb`, objeto | `Skills` |
| `additional` | `jsonb`, objeto | `AdditionalInfo` |
| `analysis_status` | `text`, nullable | `ok`, `partial` o `NULL` |
| `analysis_result` | `jsonb`, nullable | `cv-analysis-v1` o `NULL` |
| `candidate_id` | `uuid`, nullable | Ficha de candidato; el reemplazo conserva la misma ficha |
| `replaces_document_id` | `uuid`, nullable | Documento anterior de una fila de reemplazo; `NULL` en cargas iniciales |
| `file_sha256` | `text`, nullable | SHA-256 hexadecimal de los bytes reales |
| `analysis_profile` | `jsonb`, nullable | `cv-profile-v2` o `NULL` en filas antiguas |
| `attempt_id` | `uuid`, nullable | Token interno de propiedad del intento; no se expone a la UI |

`attempt_id` lo genera `claimDocument` en la misma actualización atómica. Las
filas anteriores a la fase 0.1 conservan `NULL` y siguen siendo legibles y
borrables. La migración `20261212213256_add_cv_attempt_id.sql` está versionada;
`public.cv_documents.attempt_id` es `uuid` nullable y sin valor por defecto en
`supabase/schema.sql`, sin backfill. No hay aplicación remota confirmada (el
proyecto QA fue eliminado) y no debe asumirse su estado en producción ni en otro
entorno; debe confirmarse antes de procesar CV reales.

`additional` debe ser un objeto con `languages`, `certifications`, `courses`,
`availability` y `notes`. El default correcto es `{}` y el CHECK exige
`jsonb_typeof(additional) = 'object'`. La migración
`20261212054220_fix_cv_documents_additional_object.sql` está versionada;
convierte arrays, escalares y SQL `NULL` a `{}` y conserva los objetos
existentes. `supabase/schema.sql` refleja el estado final deseado, pero no hay
aplicación remota confirmada y no debe asumirse su estado en producción ni en
otro entorno. En un entorno autorizado, la migración debe ejecutarse sin
procesamientos activos porque el trigger `updated_at` puede refrescar las filas
corregidas.

## Eliminación y concurrencia

- `cv-process` reclama con una actualización condicional por `status` y
  `attempts`; al reclamar limpia `error_code` y genera un `attempt_id` único. La
  autorización, el guardado y el marcado de error exigen ese token, no solo el
  número de intento. Un worker antiguo no puede guardar aunque `attempts` se
  reutilice.
- `processing` obsoleto: un documento `processing` solo se puede reclamar si
  superó `STALE_PROCESSING_MS` (15 min) desde `updated_at`; un `processing`
  reciente devuelve conflicto y no se reclama. Si un `cv-process` se interrumpe
  después de activar un reemplazo y antes de guardar o marcar error, el
  documento queda en `processing`; pasado el umbral, RH admin ve «Recuperar» en
  Historial (`CvCore.isCvProcessingStale()` usa el mismo umbral que el backend).
  El backend vuelve a validar `isStale()` y el claim condicional por
  `status`/`attempts` garantiza que solo una recuperación gane; un segundo
  intento simultáneo recibe conflicto y el token de intento impide que un worker
  anterior guarde. En un reemplazo, la recuperación vuelve a pasar por la
  activación idempotente y la limpieza pendiente antes de continuar; no hay
  reintentos automáticos.
- `CV_PROCESSING_PAUSED=true` bloquea nuevas reclamaciones **después** de
  autenticar y autorizar, antes de reclamar o modificar un documento:
  `cv-process` responde 503 `processing_paused`. Un usuario sin sesión o sin
  permiso recibe 401/403 y no puede inferir el estado de la compuerta. Durante la
  preparación actual debe permanecer en `true`; retirar la pausa exige
  autorización expresa, migración aplicada y validación previa. El merge no
  cambia este valor.
- Hay dos tumbas: `delete_pending` para un documento que estuvo `processing` y
  `delete_pending_upload` para uno que estuvo `pending`. La primera espera
  `DELETE_GRACE_MS` (10 minutos), superior al máximo de ejecución de una Edge
  Function (400 s). La segunda espera a que caduque cualquier URL de subida
  firmada: `created_at + SIGNED_UPLOAD_SECONDS (2 h) +
  UPLOAD_URL_ISSUE_MARGIN_MS (15 min)`. El margen cubre el tiempo entre el
  INSERT y la emisión de la URL, la emisión secuencial de hasta 15 URLs y el
  desfase de relojes.
- Mientras la tumba está pendiente, la respuesta es `202` con `pending: true` y
  `retryAfter`; una llamada posterior completa la eliminación. `created_at` es
  la cota inferior de emisión; el margen garantiza que la purga ocurra después
  de la caducidad real, no de `updated_at`.
- Los estados sin worker ni subida en curso (`completed`, `error`) se marcan y
  purgan en la misma llamada. La marca condicional impide que un reclamo nuevo
  gane la carrera entre la lectura y el borrado del objeto.
- Storage se elimina antes que la fila. Si falla Storage, la fila se conserva;
  si falla la fila, la tumba permite reintentar sin reabrir la carrera.
- `cv-process` guarda resultados y errores solo si siguen coincidiendo
  `status`, `attempts` y `error_code`. Un worker antiguo no puede sobrescribir
  un intento posterior.

## Variables de entorno

Configuración segura actual del módulo: `CV_AI_ENABLED=false` y
`CV_PROCESSING_PAUSED=true`. El merge no activa la IA ni retira la pausa; ambos
cambios requieren autorización expresa y validación previa.

| Variable | Uso |
|---|---|
| `CV_AI_ENABLED` | `false` como configuración segura documentada. Sin `true`, `cv-process` responde 503 y no modifica el documento. La IA permanece deshabilitada; no se deben procesar CV reales. `CV_PROCESSING_PAUSED` es una compuerta independiente. La activación de IA requiere aprobación empresarial, privacidad y autorización expresa y separada |
| `CV_PROCESSING_PAUSED` | Compuerta operativa; en la preparación actual debe permanecer en `true` y bloquea nuevas reclamaciones con 503 después de autenticar/autorizar y antes de reclamar. Es fail-closed: ausente, vacía o inválida también pausa. Retirarla requiere autorización expresa, migración aplicada y validación previa |
| `CV_AI_PROVIDER` | `openai` o `deepseek`; por defecto `openai` |
| `OPENAI_API_KEY` | Secreto de Supabase; nunca en el repositorio |
| `OPENAI_MODEL` | Obligatorio cuando se usa OpenAI; no hay modelo por defecto. Se valida el formato |
| `DEEPSEEK_API_KEY` | Secreto de Supabase; solo se usa si `CV_AI_PROVIDER=deepseek` |
| `DEEPSEEK_MODEL` | `deepseek-flash` o `deepseek-v4-pro`; obligatorio para DeepSeek |
| `PORTAL_URL` | Origen permitido por CORS. Obligatoria antes del despliegue; si falta, CORS falla cerrado |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Inyectadas por Supabase |

`verify_jwt` y los secretos se configuran en Supabase; no se versionan.

## Proveedores de IA

`AiProvider` es el contrato común (`_shared/cv/ai/types.ts`). Hay dos proveedores:
`OpenAiProvider`, que usa la API Responses con Structured Outputs, `store:false`
y un JSON Schema estricto; y `DeepSeekProvider`, que usa Chat Completions con
JSON Output y validación local del esquema. `cv-process` no necesita conocer
qué proveedor está activo.

`store:false` desactiva el almacenamiento de la respuesta en OpenAI. **No** es
Zero Data Retention ni sustituye al acuerdo de tratamiento de datos.

DeepSeek usa Chat Completions con `response_format: { type: 'json_object' }`.
Ese modo garantiza JSON válido, pero no aplica un JSON Schema estricto; por eso
la respuesta se valida con `validateCvAnalysis()` antes de persistirse. Se
aceptan los modelos `deepseek-flash` y `deepseek-v4-pro`. El proveedor recibe
solo el texto extraído localmente, nunca el PDF/DOCX original. El prompt le pide
buscar empresas e instituciones en los encabezados textuales, las líneas
anteriores y el contexto inmediato; no se le atribuye acceso a imágenes ni a
encabezados o pies que no se hayan extraído.

El ejemplo de JSON del prompt muestra `experience` y `education` como `[]` y
reserva `No especificado` para campos ausentes dentro de un registro real; no
se deben crear registros vacíos solo para rellenar esas listas.

## Resumen ejecutivo

> Contrato del proveedor legacy (`AiProvider.analyze`). Desde la fase 5C
> `cv-process` ya no usa este resumen: persiste el resumen seguro determinista
> descrito arriba. El validador y el prompt se conservan por compatibilidad.

- Objetivo habitual: 120–160 palabras; máximo absoluto: 180.
- Sin mínimo obligatorio: si el CV tiene poca información, el resumen puede ser
  más corto. Solo se rechaza vacío.
- Debe incluir trayectoria, especialidades, conocimientos y último puesto y
  empresa cuando existan. No debe enumerar todos los empleos ni repetir datos.
- No debe contener el texto `No especificado`: el validador descarta las
  oraciones que solo contienen el marcador y, cuando una oración mezcla datos
  útiles con el marcador, recorta únicamente la cláusula del dato ausente si el
  corte es seguro. La limpieza preserva decimales, abreviaturas, razones
  sociales y no altera los resúmenes sin marcador. Si el recorte pudiera perder
  información o dejar una frase rota, se rechaza la respuesta
  (`schema_invalid`); si el resumen queda vacío, se rechaza por longitud
  (`summary_length`). En los registros estructurados,
  empresa e institución se buscan en los encabezados textuales, las líneas
  anteriores y el contexto antes de darlas por ausentes. El validador descarta
  experiencias y formaciones sin información real (campos vacíos o solo
  `No especificado`) y conserva los registros parciales con datos útiles.
- El motivo de separación y la expectativa salarial solo se incluyen si
  aparecen explícitamente en el CV.
- `PROMPT_VERSION` pasa a `cv-v3`. El contrato JSON y los campos estructurados
  de experiencia, educación, habilidades e información adicional no cambian.

**Privacidad:** los términos de DeepSeek Open Platform exigen que el operador
de la aplicación cuente con consentimiento u otra base legal para procesar y
delegar datos personales. Sus condiciones también contemplan un uso limitado
de Inputs/Outputs para operar, desarrollar o mejorar el servicio, con opción
de solicitar exclusión por sus canales de contacto. No se debe asumir que
DeepSeek ofrece Zero Data Retention ni que los CV están excluidos de ese uso.
No enviar CV reales hasta que RH/empresa apruebe por escrito la base legal, el
aviso de privacidad, la transferencia/encargo de datos y las condiciones del
proveedor. La IA permanece deshabilitada con la configuración segura documentada
(`CV_AI_ENABLED=false`); no se deben procesar CV reales. `CV_PROCESSING_PAUSED`
es una compuerta operativa independiente y no habilita la IA. La activación de
IA requiere autorización expresa y separada, además de la revisión de privacidad,
protección de datos y las condiciones del proveedor. Los valores concretos de secretos,
modelo y cuota no se versionan: se configuran en Supabase y deben verificarse
allí antes de cualquier operación.

El modelo indicado en `OPENAI_MODEL` debe existir y soportar Structured
Outputs. El registro valida su formato, pero no lo consulta contra la API; un
identificador incorrecto se traduce en `ai_request_failed` sin guardar nada.

`MockAiProvider` no hace red y solo se inyecta en pruebas; el registro no lo
expone en producción.

## Dependencias

Versiones fijadas en los imports:

- `npm:@supabase/supabase-js@2.120.0`
- `npm:unpdf@3.0.0` (extracción de texto PDF)
- `npm:fflate@0.8.4` (descompresión DOCX)

## Pruebas

Requieren Node.js 24 (ejecuta TypeScript con type stripping) y no hacen red:

```bash
node --test tests/cv/auth.test.ts tests/cv/create.test.ts tests/cv/files.test.ts tests/cv/ai.test.ts tests/cv/deepseek.test.ts tests/cv/document.test.ts tests/cv/units.test.ts tests/cv/facts.test.ts tests/cv/analysis.test.ts tests/cv/analysis-integration.test.ts tests/cv/integration.test.ts tests/cv/persistence.test.ts tests/cv/end-to-end.test.ts tests/cv/security-static.test.ts tests/cv/contracts.test.ts tests/cv/test-frontend.test.js tests/cv/process.test.ts tests/cv/delete-download.test.ts tests/cv/limits.test.ts tests/cv/mark-error.test.ts tests/cv/ui-core.test.js tests/cv/profile.test.ts tests/cv/phase4a-static.test.ts tests/cv/replacement.test.ts tests/cv/replacement-static.test.ts tests/cv/hash-reservation.test.ts tests/cv/hash-reservation-static.test.ts tests/cv/candidate-merge.test.js
```

Las pruebas de backend e interfaz cubren autorización con JWT simulado, validación del lote, firmas
de archivo, ZIP, JSON Schema, proveedor simulado, OpenAI, DeepSeek, limpieza
segura del resumen, filtrado de registros vacíos, `attempt_id`, compuerta de
procesamiento, IDs/unidades documentales, hechos con evidencia, validación de
hechos, contradicciones y resumen seguro, integración del pipeline con
`cv-process`, persistencia versionada y trazabilidad, pruebas integrales,
seguridad estática, concurrencia
del reclamo, límite de intentos, errores, borrado con tumba y plazo de gracia,
carreras entre workers, descarga, persistencia del estado de error, la guarda del
entorno de pruebas (clave rechazada, red caída, respuesta no JSON, JWT con y sin
`ref`, publishable aceptada) y la lógica
de la interfaz: acceso, selección, estados, errores, mensajes de 1 vs varios
CVs, avisos temporales, expansión independiente de resultados y ausencia de
escrituras directas.

Las pruebas de DeepSeek usan un `fetch` simulado y cubren respuesta válida,
JSON inválido o vacío, truncado, rechazo, error HTTP, timeout, validación del
esquema, tokens/modelo, configuración del registro y ausencia de claves o
mensajes sensibles en los errores. No hacen llamadas reales ni de pago.

Las pruebas de interfaz son de lógica pura y comprobaciones estáticas; no hay
navegador automatizado ni DOM real.

`tests/sql/74_resumir_cvs.sql` comprueba además los contratos JSON en PostgreSQL
local: `experience`/`education` arrays, `skills`/`additional` objetos, el default
`additional={}` y el rechazo de arrays, escalares y JSON null. Requiere una base
local `portal_test`.

`tests/sql/75_cv_additional_migration.sql` ejecuta la migración correctiva real
sobre una base desechable cuyo nombre empiece por `portal_cv_migration_test`.
Cubre objeto conservado, array/escalar/JSON null/SQL NULL normalizados, default,
`NOT NULL`, CHECK de objeto, restricción ajena intacta y segunda ejecución
idempotente.

`tests/sql/76_cv_analysis_persistence.sql` prueba en una base desechable
`portal_cv_analysis_test*` la migración de fase 6: columnas nullable, CHECK de
`analysis_status`/objeto JSONB, fila antigua sin backfill y rechazo de valores
inválidos.

`tests/sql/77_cv_candidates_profile.sql` comprueba en `portal_test` la estructura
de la fase 4A: `hr_candidates`, `hr_candidate_changes`, columnas de perfil/hash,
funciones viewer/admin, RLS, privilegios de columnas y CHECK de `cv-profile-v2`.

`tests/sql/78_cv_replacement.sql` comprueba en `portal_test` la estructura y
permisos del reemplazo seguro: columnas `current_document_id` y
`replaces_document_id`, FKs, índice único parcial, trigger de protección sobre el
vigente, RPCs `prepare_cv_replacement()`/`promote_cv_replacement()` con
`EXECUTE` solo para `service_role`, que preparar no mueva el vigente y que
promover deje el anterior en tumba `delete_pending`. No se ejecutó en esta
revisión y no debe correrse contra Supabase.

`tests/sql/79_cv_hash_reservation.sql` comprueba en `portal_test` la tabla y
permisos de la reserva atómica, la adquisición concurrente real con dos
conexiones `dblink` y transacciones abiertas simultáneamente (una queda bloqueada
en PostgreSQL y recibe `duplicate` tras confirmar la otra), duplicado completado,
finalización atómica, liberación por error, reserva caducada, protección por
`attempt_id`, documentos históricos sin hash y completados históricos con hash.
Requiere la extensión local `dblink` y no debe correrse contra Supabase.

`tests/sql/80_cv_candidate_merge.sql` prueba la fusión manual en `portal_test`:
SHA-256 y determinismo de `p_expected` (incluido cambio de `TimeZone`/`DateStyle`),
rechazo de snapshot parcial/alterado, fusión simple y con históricos, elección de
vigente, conflictos y decisiones inválidas de overrides, conservación de
auditoría/Storage/análisis, cadena `A → B → C`, origen no reutilizable, bloqueos
por reemplazos/documentos/tumbas/reservas vencidas, protecciones de borrado y
limpieza, consistencia diferida al `COMMIT`, permisos/RLS y concurrencia real con
`dblink` para misma fuente, direcciones cruzadas, borrado seguro y limpieza con
error retryable. Se ejecutó correctamente en el PostgreSQL 17 local
(`portal_test`); no debe correrse contra Supabase.

Las pruebas SQL locales de este bloque se ejecutaron únicamente sobre
`portal_test` en `127.0.0.1`; ninguna se ejecutó contra Supabase ni producción.

No se ejecutaron contra Supabase Storage real, proveedores de IA reales ni el
runtime Deno: esas comprobaciones quedan para el despliegue controlado. Tampoco
se ejecutó la extracción real de PDF/DOCX con `unpdf`/`fflate` en local; se
probaron las comprobaciones de bytes, ZIP y XML que las rodean.

## Límites conocidos

- La subida firmada de Supabase tiene una validez fija de 2 horas; no se puede
  acortar desde el cliente. Las URLs de lectura sí son de 60 segundos.
- El límite de solicitudes es en memoria y por instancia. No es distribuido; el
  gasto de IA queda acotado por el máximo de 10 intentos por documento.
- Un documento que quede en `processing` por una caída se puede reclamar
  pasados 15 minutos.
- Borrar un documento en `processing` no cancela una llamada a IA ya iniciada:
  deja una tumba y la purga espera el plazo de seguridad. Un worker que aún no
  había autorizado la llamada ya no puede enviar el CV.
- Una URL de subida firmada sigue vigente 2 horas y no se puede revocar desde
  el servidor. Por eso una fila `pending` no se purga hasta `created_at +
  2 h + 15 min`; así una subida tardía no puede recrear el objeto después de
  borrar la fila. La contrapartida es que la eliminación de un `pending`
  reciente puede tardar hasta unas 2 h 15 min en completarse.
- Al borrar un CV `completed`, primero se marca `delete_pending` y después se
  borra Storage. Si Storage falla, el resultado deja de mostrarse hasta que se
  complete el reintento; la fila y el objeto se conservan.
- La extracción actual lee texto de PDF/DOCX con capa de texto. Un PDF
  escaneado o una imagen no se OCR automáticamente; la lectura de imágenes
  requiere una fase aparte con revisión de privacidad y coste.
- La comprobación de páginas del PDF ocurre después de abrirlo; un PDF muy
  complejo puede consumir CPU/memoria antes de rechazarse.
- La verificación de formato real ocurre en `cv-process`; `cv-create` solo
  valida extensión, MIME declarado y tamaño.
- DeepSeek se probó solo con respuestas simuladas: no se validó contra su API
  real, su latencia ni sus límites de cuota. El timeout se simula; el registro
  valida los modelos permitidos, pero no los consulta contra el proveedor.
- El bloqueo de `.doc` es intencionado: el runtime no puede convertirlo.
- Un archivo que el cliente no llegue a subir deja una fila `pending` sin
  objeto; RH puede eliminarla con `cv-delete`.
- La interfaz debe escapar todo el texto generado; el backend no sanea HTML.

## Resumen profesional con evidencia

- `analysis/professional_summary.ts` añade una etapa de redacción posterior a la
  extracción y validación de hechos. No recibe el CV completo: recibe hechos
  explícitos y válidos, sus referencias de evidencia, y advertencias y
  contradicciones relacionadas. Se excluyen hechos de identidad/contacto y
  hechos afectados por contradicciones bloqueantes.
- La segunda llamada estructurada solo se ejecuta cuando la IA está habilitada,
  el procesamiento no está pausado y el análisis determinista no es
  `insufficient`. Si no hay hechos utilizables, no se llama al proveedor.
- Cada afirmación debe incluir `fact_ids` existentes y respetar categorías,
  límites de longitud y cantidad. Para experiencia y formación, los hechos
  citados deben pertenecer a una sola unidad documental. La validación exige
  que todos los términos de contenido aparezcan en los valores de los hechos
  citados; esta comprobación léxica conservadora no constituye una prueba
  semántica completa de las relaciones entre conceptos.
- La sección `missing_information` la genera el servidor, no la IA. Describe
  información que no pudo identificarse como verificable; no afirma que la
  persona carezca de una característica.
- Si la respuesta falla o ninguna afirmación supera la validación, se conserva
  el resumen determinista de respaldo. Las afirmaciones rechazadas no se
  persisten.
- El resultado se guarda como `professionalSummary` opcional dentro de
  `analysis_result` (`cv-analysis-v1`); no requiere una migración SQL. Las
  filas antiguas sin este campo siguen siendo compatibles.
- El perfil normalizado conserva la posibilidad de edición manual: cuando
  Recursos Humanos sobrescribe el campo `summary`, la interfaz muestra ese
  valor y no sustituye el texto editado por la redacción original de IA.
- Esta etapa no ejecutó pruebas ni procesó CV reales. La IA continúa
  deshabilitada y el procesamiento pausado según la configuración operativa
  vigente; la integración de código no habilita por sí misma el módulo.

## Correcciones de auditoría del resumen profesional

Esta sección complementa la documentación del PR #50; no modifica las reglas de
validación del resumen seguro, que sigue aceptando únicamente hechos `valid`.

- **Entrada mínima:** la segunda llamada recibe únicamente hechos válidos,
  explícitos, no bloqueados y ajenos a identidad/contacto. Las evidencias se
  envían solo como metadatos de ubicación (`blockId`, página y sección); nunca
  se envía `evidence.text` ni bloques completos. Se excluyen además valores con
  correo electrónico evidente. Esta estrategia no es un DLP completo: un hecho
  no identitario podría contener incidentalmente PII si la extracción lo
  clasificó mal; la primera etapa ya envía el CV completo al proveedor. No se
  afirma eliminación total de PII.
- **Grounding:** cada afirmación debe contener los valores completos de los
  hechos que cita, en su forma `value` o en el `displayValue` validado, como
  secuencias contiguas; no se aceptan recombinaciones de fragmentos de hechos
  distintos. Con una sola fuente se admite un fragmento contiguo verificable.
  Los números independientes no pueden asociarse a unidades de otro hecho. Si
  una afirmación no se puede validar se descarta sin invalidar el resto del
  análisis.
- **Asociaciones por unidad:** experiencia y formación exigen una unidad común
  no nula; certificaciones y cursos exigen unidad común y no mezclan nombre,
  emisor o periodo ambiguos; los idiomas exigen unidad común y bloque de
  evidencia compartido entre nombre y nivel, con un único nombre y nivel en la
  unidad.
- **Límites explícitos de aplicación:** máximo 60 hechos, 2 evidencias por hecho
  (deduplicadas globalmente por metadatos), 20 advertencias y 20 contradicciones,
  y 32 000 caracteres para el JSON de entrada. No se truncan valores: si un hecho
  no cabe, se omite completo; si no cabe ninguno, se usa el respaldo determinista
  sin llamar al proveedor. Estos límites son cotas de aplicación, no una
  capacidad de tokens de un proveedor concreto.
- **`value` y `profileValue`:** se usa `factDisplayValue()` (que solo acepta
  `profileValue` validado por `isSafeProfileValue` y nunca en campos protegidos)
  para `displayValue`, el resumen determinista, el perfil, la vista legacy y
  `doc.summary`. El grounding reconoce tanto `value` como el `displayValue`
  validado. Las traducciones no validadas se ignoran y no se usan como fuente.
- **Revalidación antes de la segunda llamada:** `cv-process` pasa una función que
  vuelve a ejecutar la autorización atómica (`attempt_id`, estado `processing`,
  ausencia de error/tumba y reserva SHA-256 propia) justo antes de llamar al
  proveedor por segunda vez. Si se revoca, no se realiza la llamada, no se guarda
  el resultado y el proceso devuelve conflicto `lease_lost`. Esto reduce la
  ventana de carrera tras la primera llamada, pero no es una garantía absoluta
  frente a una eliminación concurrente posterior a la comprobación; el guardado
  condicional por `attempt_id`/estado sigue siendo la última barrera.
- **CV sin información profesional suficiente (decisión funcional aprobada):**
  se conserva como procesamiento terminado, no como error técnico. Si el resumen
  seguro y el resumen profesional determinista tienen estado `insufficient`, el
  resumen legacy no contiene texto narrativo y el resumen profesional contiene
  únicamente `missing_information`, el documento se guarda con estado operativo
  `completed` y `analysis_status='partial'`. La vista explica qué información
  verificable no se identificó, sin afirmar que la persona carezca de ella ni
  inventar experiencia, estudios o habilidades. La excepción solo aplica cuando
  el resumen profesional persistido también está validado como `insufficient`;
  un resumen vacío o una trazabilidad incompleta fuera de ese caso sigue siendo
  error `summary_length`/validación y no se marca como completado.
- **Pruebas:** las regresiones específicas están en
  `tests/cv/professional-summary-audit.test.ts`; fueron preparadas y no se
  ejecutaron en este entorno.


## Nuevo flujo ejecutivo · rama `opencode/cv-assistant`

- La respuesta de `extractCvFacts` incluye `facts` y `professional_summary`
  en la misma llamada al proveedor. Cada hecho recibe un `source_id` temporal
  (`x1`, `x2`, etc.); el servidor valida evidencia y remapea las referencias
  del resumen a IDs internos `fN`.
- `buildProfessionalSummaryFromResponse` valida las afirmaciones con el mismo
  control de grounding y asociaciones por unidad usado por la etapa anterior.
  Si el resumen no supera la validación, se usa el resumen determinista seguro;
  no se consume una segunda llamada IA.
- El objeto de extracción y `PersistedCvAnalysis` solo existen en memoria para
  validación y compatibilidad interna; no se serializan ni se escriben en DB. Para documentos procesados con este flujo,
  `analysis_result` no se escribe en `cv_documents`; permanece `NULL`.
  Las filas históricas con datos previos no se modifican.
- Se conserva `analysis_status` como metadato de estado. El resumen final se
  guarda en `summary`; `candidate_name`, modelo, versión del prompt, uso de
  tokens, fechas, hash del archivo y estado del documento siguen su flujo actual.
- **Compatibilidad pendiente:** `analysis_profile` y las columnas legacy de
  experiencia, formación, habilidades e información adicional siguen
  generándose para conservar la ficha estructurada, sus correcciones manuales y
  las fusiones de candidatos existentes. No contienen el JSON crudo de extracción
  ni los textos de evidencia; sí representan información curricular normalizada.
  Su eventual retirada requiere rediseñar y probar esas dependencias por separado.
- La interfaz ya no muestra el panel técnico de hechos/advertencias para los
  documentos nuevos sin `analysis_result`; conserva compatibilidad para
  documentos históricos que sí tienen esa traza.
