# Librerías de terceros

Estas librerías se incluyen localmente para que la herramienta de QR funcione sin depender de CDN:

| Librería | Versión | Licencia | Uso |
|---|---|---|---|
| jsQR | 1.4.0 | Apache-2.0 | Leer el contenido de los códigos QR |
| jsPDF | 4.2.1 | MIT | Generar el PDF |
| JSZip | 3.10.2 | MIT / GPL-3.0-or-later | Leer archivos `.zip` |
| Tesseract.js | 7.0.0 | Apache-2.0 | OCR local para leer el nombre de las capturas |
| tesseract.js-core | 7.0.0 | Apache-2.0 | Motor OCR WebAssembly |
| Modelo `spa` de Tesseract | 4.0.0_fast | Apache-2.0 | Reconocimiento de nombres en español |

Los textos completos de las licencias están en `licenses/`.

El OCR se ejecuta en el navegador. Las imágenes no se envían a ningún servidor.
