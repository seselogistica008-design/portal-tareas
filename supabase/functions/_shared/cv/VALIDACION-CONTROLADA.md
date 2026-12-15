# Procedimiento de validación controlada del analizador de CV

## 1. Objetivo y alcance

Este procedimiento define cómo realizar una única validación funcional acotada del flujo de CV, después de que la organización autorice expresamente su habilitación.

La validación busca comprobar que:

- Un CV sintético con información profesional explícita produce un análisis coherente y trazable.
- Un CV sintético sin hechos profesionales utilizables termina como `completed` con `analysis_status='partial'` y un resumen profesional `insufficient` que contiene `missing_information`.
- La interfaz presenta los resultados y los estados sin inventar experiencia, estudios ni habilidades.
- Los permisos impiden que usuarios no autorizados consulten o descarguen documentos.

**Este documento no autoriza la ejecución.** No se deben cambiar variables, desplegar funciones, aplicar migraciones, ejecutar SQL, activar IA ni procesar documentos hasta contar con las aprobaciones descritas aquí.

## 2. Estado conocido y restricciones

- No existe un entorno QA activo. El proyecto QA anterior fue eliminado y no se debe recrear como parte de este procedimiento.
- La aplicación de las migraciones CV en Supabase remoto no está confirmada en la documentación disponible.
- Las versiones de Edge Functions y los valores remotos de `PORTAL_URL`, `CV_AI_ENABLED` y `CV_PROCESSING_PAUSED` deben verificarse de forma independiente; no se deben inferir de los archivos locales ni de despliegues históricos.
- La IA debe permanecer deshabilitada y el procesamiento pausado mientras no exista autorización.
- No se usarán CV reales, datos de empleados, documentos de candidatos ni información personal. Los únicos archivos de prueba serán sintéticos y ficticios.
- No se utilizará producción como entorno exploratorio. Una comprobación funcional en producción solo podrá considerarse como una aceptación controlada, después de completar todos los prerrequisitos y obtener autorización explícita para esa ejecución concreta.

## 3. Aprobaciones obligatorias antes de ejecutar

El responsable del sistema debe conservar evidencia de cada punto:

1. **Aprobación empresarial:** autorización escrita para la validación, indicando responsable, ventana y alcance.
2. **Privacidad y proveedor:** aprobación del tratamiento de documentos sintéticos por el proveedor de IA que se vaya a utilizar, junto con la revisión de sus condiciones de retención, ubicación y tratamiento de datos.
3. **Entorno y despliegue:** confirmación del entorno autorizado, URL, commit frontend y versiones reales de las Edge Functions. No asumir que el código de `main` ya está desplegado.
4. **Base de datos:** verificación de que las migraciones requeridas están aplicadas en el entorno autorizado y de que el esquema corresponde al código desplegado. Esta verificación debe ser de solo lectura; cualquier reparación o aplicación de SQL queda fuera de este procedimiento.
5. **Storage:** confirmar que `hr-cvs` existe, es privado, tiene el límite y los MIME permitidos esperados, y que sus policies corresponden al esquema aprobado.
6. **Configuración:** leer y registrar los valores efectivos de `PORTAL_URL`, `CV_AI_ENABLED` y `CV_PROCESSING_PAUSED`. No modificarlos durante esta comprobación previa.
7. **Acceso:** identificar una cuenta autorizada de Recursos Humanos y una cuenta sin permisos para comprobar el control de acceso. No compartir credenciales.
8. **Recuperación:** designar a la persona autorizada para volver a pausar el procesamiento y deshabilitar IA si aparece un comportamiento inesperado.

Si falta cualquiera de estos puntos, el resultado es **NO EJECUTAR**.

## 4. Preparación de los archivos sintéticos

Preparar dos documentos ficticios, sin nombres, correos, teléfonos, domicilios, fotografías, identificadores ni datos de personas reales:

### Documento A — Información profesional verificable

Incluir únicamente datos inventados y consistentes, por ejemplo:

- Un puesto y una empresa ficticios.
- Un periodo laboral ficticio.
- Una responsabilidad explícita.
- Un estudio o habilidad claramente indicada.

Los datos deben aparecer literalmente en el documento para permitir comprobar la trazabilidad. No incluir logros, métricas ni certificaciones que no estén escritos expresamente.

### Documento B — Sin hechos profesionales utilizables

Incluir solo contenido neutro que no permita extraer experiencia, estudios ni habilidades profesionales. No incluir identidad ni datos personales.

El resultado esperado para este caso, de acuerdo con la decisión funcional aprobada, es:

- Estado operativo: `completed`.
- Estado del análisis: `partial`.
- Resumen profesional: `insufficient`.
- Sección `missing_information` generada por el servidor.
- Sin afirmaciones inventadas ni error técnico por la sola falta de hechos profesionales.

No utilizar documentos reales anonimizados: pueden conservar datos personales indirectos.

## 5. Secuencia de ejecución autorizada

La ejecución solo comienza después de aprobar todos los prerrequisitos y autorizar expresamente la ventana de validación.

1. Confirmar que el responsable está presente y que existe un medio para pausar el procesamiento.
2. Registrar el commit y las versiones que realmente están desplegados. Si no corresponden a la versión revisada, detenerse y solicitar una nueva revisión.
3. Habilitar únicamente la configuración aprobada para esa ventana. Los cambios de variables y despliegues requieren autorización independiente; este documento no los ejecuta.
4. Ingresar con la cuenta autorizada de Recursos Humanos y cargar primero el Documento A.
5. Verificar que el documento se procesa una sola vez, que el estado termina correctamente y que cada afirmación visible puede vincularse con texto explícito del documento.
6. Comprobar que el resumen no agrega cifras, responsabilidades, niveles, periodos ni logros que no estén respaldados.
7. Cargar el Documento B y verificar exactamente el resultado `completed` + `partial` + `insufficient` descrito en la sección 4.
8. Con una cuenta sin permisos, comprobar que no puede listar, consultar ni descargar los documentos o resultados de prueba.
9. Registrar los resultados mínimos de la sección 6. No conservar capturas ni logs que expongan información sensible; los documentos deben seguir siendo exclusivamente ficticios.
10. Al terminar, detener nuevas cargas y devolver el sistema al estado operativo previamente acordado. Si la autorización fue solo para una ventana temporal, confirmar que IA queda deshabilitada y el procesamiento pausado.

No ampliar la prueba a más documentos, usuarios, formatos o escenarios sin una nueva autorización.

## 6. Evidencia mínima y criterios de aceptación

Registrar únicamente:

| Comprobación | Criterio de aceptación |
|---|---|
| Documento A | Procesamiento terminado sin duplicados ni errores inesperados. |
| Trazabilidad | Cada afirmación profesional visible está respaldada por hechos explícitos del documento. |
| No invención | No aparecen datos, relaciones, periodos, cifras ni logros que no estén en el documento. |
| Documento B | `completed`, `analysis_status='partial'`, resumen `insufficient` y sección `missing_information`. |
| Acceso autorizado | La cuenta de RH autorizada puede consultar el resultado según sus permisos. |
| Acceso no autorizado | La cuenta sin permisos no puede acceder al documento ni al resultado. |
| Cierre | La configuración queda en el estado acordado y no quedan cargas de prueba pendientes. |

El resultado global solo puede ser **APROBADO** si todas las comprobaciones pasan. Si una comprobación no puede realizarse, debe registrarse como **NO VERIFICADA**, nunca como aprobada.

## 7. Criterios de detención inmediata

Detener la prueba y solicitar revisión si ocurre cualquiera de estos casos:

- Se utiliza o aparece información personal real.
- Una cuenta sin permisos puede acceder a un documento o resultado.
- Se generan afirmaciones no respaldadas, se mezclan hechos de distintas experiencias o se inventan cifras.
- El Documento B se marca como error técnico o produce contenido profesional inventado.
- Hay duplicados, estados atascados, errores de autorización, fallos de Storage o respuestas inesperadas.
- El proveedor recibe datos distintos de los documentos sintéticos aprobados.
- No se puede confirmar qué versión o configuración está ejecutándose.

Ante una incidencia, no repetir cargas ni intentar corregirla con SQL o cambios improvisados. El responsable autorizado debe pausar el procesamiento y deshabilitar IA conforme al procedimiento operativo aprobado. Conservar solo los identificadores técnicos mínimos necesarios para investigar.

## 8. Fuera de alcance

Este procedimiento no contempla:

- Aplicar migraciones, ejecutar SQL, modificar RLS, triggers, RPC o policies.
- Desplegar Edge Functions o publicar el frontend.
- Crear o recrear un proyecto QA.
- Cambiar secretos o variables de entorno.
- Habilitar IA o retirar la pausa sin aprobación expresa.
- Procesar CV reales o ampliar el piloto a usuarios reales.
- Declarar seguridad, cumplimiento normativo o preparación productiva a partir de dos documentos sintéticos.

## 9. Resultado y autorización posterior

Al finalizar, elaborar un registro breve con fecha, responsable, entorno, commit/versiones verificadas, resultado de cada criterio y cualquier incidencia.

Una validación aprobada únicamente confirma los escenarios sintéticos ejecutados. No demuestra cobertura completa, cumplimiento legal, calidad para todos los CV ni seguridad absoluta.

Cualquier habilitación operativa posterior, procesamiento de CV reales o ampliación de usuarios requiere una decisión y autorización separadas.
