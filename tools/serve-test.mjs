/* Servidor estático mínimo para el frontend aislado de pruebas.
   Solo escucha en 127.0.0.1, solo sirve index.test.html y assets/, y no usa
   dependencias externas. No debe usarse como servidor de producción. */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT) || 4173;
const ROOT = process.cwd();
const INDEX = resolve(ROOT, 'index.test.html');
const ASSETS = resolve(ROOT, 'assets');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2'
};

function safePath(urlPath) {
  let pathname;
  try {
    pathname = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    return null;
  }
  if (pathname === '/' || pathname === '/index.test.html') return INDEX;
  // Rechazar segmentos de navegación y separadores de Windows antes de resolver.
  if (pathname.includes('\\') || pathname.split('/').some((part) => part === '..' || part === '.')) return null;
  if (!pathname.startsWith('/assets/')) return null;
  // El servidor de pruebas no debe entregar configuración productiva ni el
  // registrador del Service Worker. Windows no distingue mayúsculas.
  const lowerPath = pathname.toLowerCase();
  if (lowerPath === '/assets/config.js' || lowerPath === '/assets/pwa.js') return null;
  const target = resolve(ROOT, '.' + pathname);
  if (!target.startsWith(ASSETS + sep)) return null;
  return target;
}

const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Method not allowed');
    return;
  }

  const target = safePath(request.url || '/');
  if (!target) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Not found');
    return;
  }

  try {
    const body = await readFile(target);
    response.writeHead(200, {
      'Content-Type': MIME[extname(target).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    if (request.method === 'HEAD') response.end();
    else response.end(body);
  } catch {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Not found');
  }
});

server.listen(PORT, HOST, () => {
  console.log('Frontend de pruebas: http://' + HOST + ':' + PORT + '/');
  console.log('Usa solo el proyecto Supabase de pruebas y datos sintéticos.');
});
