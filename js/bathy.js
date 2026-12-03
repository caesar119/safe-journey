// Safe Journey — batimetría EMODnet (DTM europeo ~115 m, valores negativos = profundidad, positivos = tierra)
// REST: https://rest.emodnet-bathymetry.eu/depth_profile?geom=LINESTRING(lon lat, lon lat) → 1000 muestras equiespaciadas.
// Cobertura: mares europeos (incluye Canarias). Fuera de Europa devuelve null y la app sigue sin datos de fondo.
window.SJ = window.SJ || {};
(function (SJ) {
  const { geo } = SJ;
  const REST = 'https://rest.emodnet-bathymetry.eu/depth_profile';
  const PORT_ZONE = 0.5; // mn alrededor de los puertos que no se evalúan (dársenas y bocanas)
  const ENTRY_ZONE = 3;  // mn (la ría de Mahón mide casi 3 mn): en el tramo recto de entrada/salida, los toques más cerca del puerto son del trazado, no del canal real

  const wait = ms => new Promise(r => setTimeout(r, ms));
  // Con reintentos: EMODnet rechaza ráfagas de peticiones.
  async function profileRetry(a, b, tries = 4) {
    for (let k = 0; ; k++) {
      try { return await profile(a, b); } catch (e) { if (k >= tries - 1) throw e; await wait(600 * (k + 1)); }
    }
  }
  async function profile(a, b) {
    const g = `LINESTRING(${a.lon.toFixed(5)} ${a.lat.toFixed(5)},${b.lon.toFixed(5)} ${b.lat.toFixed(5)})`;
    const r = await fetch(`${REST}?geom=${encodeURIComponent(g)}`);
    if (r.status === 204) return null;
    if (!r.ok) throw new Error(`EMODnet respondió ${r.status}`);
    const a2 = await r.json();
    return Array.isArray(a2) ? a2 : null;
  }

  async function pool(tasks, n, onDone) {
    const out = new Array(tasks.length); let next = 0, done = 0;
    async function worker() {
      while (next < tasks.length) { const k = next++; out[k] = await tasks[k](); done++; if (onDone) onDone(done, tasks.length); }
    }
    await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, worker));
    return out;
  }

  // Descarga perfiles este-oeste sobre la malla y guarda, por píxel fino, el valor más somero (en decímetros).
  async function loadRows(G, progress) {
    const R = Math.min(G.H, Math.min(110, 2 * (G.ny - 1) + 1));
    const key = 'sj-bathy1:' + [G.b.latMin, G.b.latMax, G.b.lonMin, G.b.lonMax].map(v => v.toFixed(3)).join(',') + `:${G.W}x${R}`;
    try {
      const c = localStorage.getItem(key);
      if (c) { const bin = atob(c); const v = new Int16Array(R * G.W); for (let i = 0; i < v.length; i++) v[i] = (bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8)) << 16 >> 16; return { R, v }; }
    } catch (e) { /* sin caché */ }
    const NODATA = -32768, v = new Int16Array(R * G.W).fill(NODATA);
    let failed = 0;
    const tasks = [];
    for (let r = 0; r < R; r++) {
      const lat = G.b.latMin + (G.b.latMax - G.b.latMin) * r / (R - 1);
      tasks.push(() => profileRetry({ lat, lon: G.b.lonMin }, { lat, lon: G.b.lonMax }).catch(() => { failed++; return null; }).then(arr => {
        if (!arr) return;
        const n = arr.length;
        for (let x = 0; x < G.W; x++) {
          const s0 = Math.max(0, Math.floor((x - 0.5) / (G.W - 1) * (n - 1))), s1 = Math.min(n - 1, Math.ceil((x + 0.5) / (G.W - 1) * (n - 1)));
          let m = null;
          for (let s = s0; s <= s1; s++) if (arr[s] != null && (m == null || arr[s] > m)) m = arr[s];
          if (m != null) v[r * G.W + x] = Math.max(-30000, Math.min(30000, Math.round(m * 10)));
        }
      }));
    }
    await pool(tasks, 4, (d, t) => progress(`Leyendo profundidades EMODnet: ${d} de ${t} perfiles`));
    if (failed) console.warn(`EMODnet: ${failed} perfiles sin respuesta`);
    if (!failed && v.some(x => x !== NODATA)) {
      try {
        let bin = ''; for (const x of v) bin += String.fromCharCode(x & 255, (x >> 8) & 255);
        localStorage.setItem(key, btoa(bin));
      } catch (e) { /* lleno */ }
    }
    return { R, v };
  }

  // Bloquea en la malla fina los píxeles con menos agua que minDepth. Devuelve cobertura y píxeles bloqueados.
  async function applyToGrid(G, minDepth, progress) {
    const { R, v } = await loadRows(G, progress);
    const NODATA = -32768, lim = -minDepth * 10;
    let cov = 0, blocked = 0;
    G.shoal = new Uint8Array(G.W * G.H);
    for (let y = 0; y < G.H; y++) {
      const f = y / (G.H - 1) * (R - 1), r0 = Math.floor(f), r1 = Math.min(R - 1, Math.ceil(f));
      for (let x = 0; x < G.W; x++) {
        const a = v[r0 * G.W + x], b = v[r1 * G.W + x];
        const vals = [a, b].filter(z => z !== NODATA);
        if (!vals.length) continue;
        cov++;
        const shallowest = Math.max(...vals);
        if (G.fine[y * G.W + x] === 1 && shallowest > lim) { G.fine[y * G.W + x] = 0; G.shoal[y * G.W + x] = 1; blocked++; }
      }
    }
    // Colchón de seguridad: un píxel fino alrededor de cada zona somera (los perfiles van por filas)
    const ring = G.shoal.slice();
    for (let y = 0; y < G.H; y++) for (let x = 0; x < G.W; x++) {
      if (!ring[y * G.W + x]) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy, k = yy * G.W + xx;
        if (xx >= 0 && yy >= 0 && xx < G.W && yy < G.H && G.fine[k] === 1) { G.fine[k] = 0; G.shoal[k] = 1; }
      }
    }
    refreshNodes(G);
    G.bathy = { coverage: cov / (G.W * G.H), minDepth };
    return G.bathy;
  }

  function refreshNodes(G) {
    for (let j = 0; j < G.ny; j++) for (let i = 0; i < G.nx; i++) G.sea[j * G.nx + i] = G.fine[j * 5 * G.W + i * 5];
    G.edges.fill(0);
  }

  // Comprueba el trazado real con perfiles de alta densidad (1000 muestras por tramo).
  async function checkRoute(S, sim) {
    const minD = S.boat.draft + S.boat.margin, draft = S.boat.draft;
    const samples = [];
    const profs = await pool(sim.wps.slice(0, -1).map((a, w) => () => profileRetry(a, sim.wps[w + 1]).catch(() => null)), 4);
    profs.forEach((arr, w) => {
      if (!arr) return;
      const a = sim.wps[w], b = sim.wps[w + 1], n = arr.length;
      for (let k = 0; k < n; k++) {
        if (arr[k] == null) continue;
        const p = geo.lerp(a, b, k / (n - 1));
        if (geo.dist(p, S.O) < PORT_ZONE || geo.dist(p, S.D) < PORT_ZONE) continue;
        samples.push({ lat: p.lat, lon: p.lon, z: arr[k], approach: (w === 0 && !S.underway) || w === sim.wps.length - 2 });
      }
    });
    // min: fondo mínimo en travesía (sin los tramos rectos de entrada/salida de puerto); minApproach: el de esos tramos
    const res = { checked: true, covered: samples.length > 0, min: null, minApproach: null, max: null, hits: [] };
    let cur = null;
    for (const s of samples) {
      const mk = s.approach ? 'minApproach' : 'min';
      if (!res[mk] || s.z > res[mk].z) res[mk] = s;
      if (!res.max || s.z < res.max.z) res.max = s;
      // En la aproximación (tramo recto desde la bocana) el trazado no sigue el canal balizado:
      // a menos de ENTRY_ZONE del puerto solo informamos (nivel 0); más lejos, precaución.
      const lv0 = s.z > 0 ? 3 : -s.z < draft ? 3 : -s.z < minD ? 2 : 0;
      const entry = s.approach && Math.min(geo.dist(s, S.O), geo.dist(s, S.D)) < ENTRY_ZONE;
      const lv = !lv0 ? 0 : entry ? 0 : s.approach ? 1 : lv0;
      if (lv0) {
        if (cur && geo.dist(cur.last, s) < 0.3) { cur.last = s; if (s.z > cur.z) { cur.z = s.z; cur.lat = s.lat; cur.lon = s.lon; } cur.lv = Math.max(cur.lv, lv); cur.approach = cur.approach && s.approach; cur.entry = cur.entry && entry; }
        else { cur = { lat: s.lat, lon: s.lon, z: s.z, lv, last: s, approach: s.approach, entry }; res.hits.push(cur); }
      } else cur = null;
    }
    return res;
  }

  // Marca como no navegables los puntos donde la ruta tocó poco fondo (para recalcular evitándolos).
  function blockHits(G, hits) {
    for (const h of hits) {
      const x = Math.round((h.lon - G.b.lonMin) / G.dx), y = Math.round((h.lat - G.b.latMin) / G.dy);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < G.W && yy < G.H) { G.fine[yy * G.W + xx] = 0; if (G.shoal) G.shoal[yy * G.W + xx] = 1; }
      }
    }
    refreshNodes(G);
  }

  SJ.bathy = { applyToGrid, checkRoute, blockHits, PORT_ZONE, ENTRY_ZONE };
})(window.SJ);
