// Safe Journey — servidor local sin dependencias: sirve la app y pasa la clave de AEMET del archivo .env.
// Uso: node server.js   (luego abre http://localhost:8000)
// Solo escucha en 127.0.0.1 y nunca sirve archivos ocultos (.env incluido).
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PORT = +process.env.PORT || 8000;

// Lee .env (formato CLAVE=valor; admite comillas y comentarios con #)
function readEnv() {
  const env = {};
  try {
    for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!m || line.trim().startsWith('#')) continue;
      env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  } catch (e) { /* sin .env */ }
  return env;
}
const aemetKey = () => { const e = readEnv(); return e.AEMET_API || e.AEMET_API_KEY || e.AEMET_KEY || process.env.AEMET_API || ''; };

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.md': 'text/plain; charset=utf-8'
};

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = decodeURIComponent(url.pathname);

  // Configuración para el navegador: la clave de AEMET leída de .env en cada petición (cambios sin reiniciar)
  if (p === '/env.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(`window.SJ_ENV = ${JSON.stringify({ aemetKey: aemetKey() })};\n`);
    return;
  }

  // Nada de archivos ocultos (.env, .git…) ni rutas fuera de la carpeta
  if (p.split('/').some(seg => seg.startsWith('.')) || p === '/server.js') { res.writeHead(404); res.end('No encontrado'); return; }
  const file = path.join(ROOT, path.normalize(p === '/' ? '/index.html' : p));
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end(); return; }

  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('No encontrado'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}).on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? `El puerto ${PORT} está ocupado. Prueba con: PORT=8001 node server.js` : e.message);
  process.exit(1);
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Safe Journey en http://localhost:${PORT}`);
  console.log(aemetKey() ? 'Clave de AEMET cargada desde .env' : 'Sin clave de AEMET: añade AEMET_API=... al archivo .env');
});
