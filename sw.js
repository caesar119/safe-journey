// Safe Journey — service worker: app instalable y usable sin cobertura.
// · Archivos de la app: primero red (para recibir actualizaciones) y, sin conexión, la copia guardada.
// · Librerías, fuentes y costa: primero la copia guardada.
// · Teselas del mapa: se guardan las que ya has visto (hasta ~1500) para tener mapa sin cobertura.
// · APIs (Open-Meteo, AEMET, EMODnet): siempre a la red; sin conexión no hay pronóstico nuevo.
const VERSION = 'sj-v6';
const SHELL = `${VERSION}-app`, LIBS = `${VERSION}-libs`, TILES = `${VERSION}-tiles`;
const APP_FILES = [
  './', 'index.html', 'css/styles.css', 'manifest.webmanifest', 'env.js',
  'assets/logo.svg', 'assets/icon-192.png', 'assets/icon-512.png',
  'js/geo.js', 'js/ports.js', 'js/ports-es.js', 'js/meteo.js', 'js/coast.js', 'js/risk.js', 'js/router.js',
  'js/bathy.js', 'js/tide.js', 'js/aemet.js', 'js/chat.js', 'js/config.js', 'js/share.js', 'js/app.js'
];
const LIB_HOSTS = ['unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com', 'cdn.jsdelivr.net'];
const TILE_HOSTS = ['server.arcgisonline.com', 'tile.openstreetmap.org', 'tiles.openseamap.org', 'ows.emodnet-bathymetry.eu'];
const MAX_TILES = 1500;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(APP_FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => !k.startsWith(VERSION)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

async function networkFirst(req) {
  const c = await caches.open(SHELL);
  try {
    const r = await fetch(req, { cache: 'no-cache' });   // siempre comprueba si hay versión nueva (GitHub Pages guarda 10 min)
    if (r.ok) c.put(req, r.clone());
    return r;
  } catch (e) {
    return (await c.match(req, { ignoreSearch: true })) || (await c.match('index.html')) || Response.error();
  }
}
async function cacheFirst(req, name) {
  const c = await caches.open(name), hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok || r.type === 'opaque') c.put(req, r.clone());
  return r;
}
let trimming = false;
async function tile(req) {
  const c = await caches.open(TILES), hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok) {
    await c.put(req, r.clone());
    if (!trimming) { // recorta las más antiguas si hay demasiadas
      trimming = true;
      c.keys().then(keys => Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_TILES)).map(k => c.delete(k)))).finally(() => { trimming = false; });
    }
  }
  return r;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) { e.respondWith(networkFirst(req)); return; }
  if (LIB_HOSTS.includes(url.hostname)) { e.respondWith(cacheFirst(req, LIBS)); return; }
  if (TILE_HOSTS.includes(url.hostname) && (url.pathname.includes('/tile/') || /\.png$/.test(url.pathname) || /GetMap/i.test(url.search))) { e.respondWith(tile(req)); return; }
  // El resto (APIs de datos) va directo a la red
});
