// Safe Journey — línea de costa (Natural Earth 1:10m vía world-atlas) rasterizada en el navegador.
// Evita gastar cuota de Open-Meteo: la API cuenta cada coordenada como una llamada.
window.SJ = window.SJ || {};
(function (SJ) {
  const URL = 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-10m.json';
  let rings = null, loading = null;

  async function fetchJSON(onProg) {
    const r = await fetch(URL);
    if (!r.ok) throw new Error('No se pudo descargar la línea de costa.');
    if (!r.body || !r.body.getReader) return r.json();
    const reader = r.body.getReader(), parts = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.length;
      if (onProg) onProg(`Cargando línea de costa: ${(got / 1048576).toFixed(1)} MB`);
    }
    const buf = new Uint8Array(got); let o = 0;
    for (const p of parts) { buf.set(p, o); o += p.length; }
    return JSON.parse(new TextDecoder().decode(buf));
  }

  // Decodificador TopoJSON mínimo → anillos [lon, lat] con su caja envolvente.
  function decode(t) {
    const [sx, sy] = t.transform.scale, [tx, ty] = t.transform.translate;
    const arcs = t.arcs.map(a => { let x = 0, y = 0; return a.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; }); });
    const o = t.objects.land, geoms = o.type === 'GeometryCollection' ? o.geometries : [o], out = [];
    for (const g of geoms) {
      const polys = g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : [];
      for (const poly of polys) for (const ringArcs of poly) {
        const pts = [];
        for (const ai of ringArcs) {
          const arc = ai >= 0 ? arcs[ai] : arcs[~ai].slice().reverse();
          arc.forEach((p, k) => { if (k > 0 || !pts.length) pts.push(p); });
        }
        let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
        for (const [x, y] of pts) { if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > d) d = y; }
        out.push({ pts, minLon: a, maxLon: b, minLat: c, maxLat: d });
      }
    }
    return out;
  }

  async function load(onProg) {
    if (rings) return rings;
    if (!loading) loading = fetchJSON(onProg).then(decode).then(r => (rings = r)).catch(e => { loading = null; throw e; });
    return loading;
  }

  // Relleno por líneas de barrido (par-impar). Píxel (x, y) centrado en lon0 + x·dx, lat0 + y·dy.
  // Devuelve Uint8Array con 1 = mar, 0 = tierra.
  function rasterize(lon0, lat0, dx, dy, W, H) {
    const sea = new Uint8Array(W * H).fill(1);
    const lonA = lon0 - dx, lonB = lon0 + W * dx, latA = lat0 - dy, latB = lat0 + H * dy;
    const rows = Array.from({ length: H }, () => []);
    for (const r of rings) {
      if (r.maxLon < lonA || r.minLon > lonB || r.maxLat < latA || r.minLat > latB) continue;
      const p = r.pts;
      for (let k = 0; k < p.length - 1; k++) {
        const [x1, y1] = p[k], [x2, y2] = p[k + 1];
        if (y1 === y2) continue;
        const lo = Math.max(0, Math.ceil((Math.min(y1, y2) - lat0) / dy)), hi = Math.min(H - 1, Math.floor((Math.max(y1, y2) - lat0) / dy));
        for (let y = lo; y <= hi; y++) rows[y].push(x1, y1, x2, y2);
      }
    }
    for (let y = 0; y < H; y++) {
      const e = rows[y], yc = lat0 + y * dy, xs = [];
      for (let k = 0; k < e.length; k += 4) {
        const y1 = e[k + 1], y2 = e[k + 3];
        if ((y1 <= yc) !== (y2 <= yc)) xs.push(e[k] + (yc - y1) * (e[k + 2] - e[k]) / (y2 - y1));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const a = Math.max(0, Math.ceil((xs[k] - lon0) / dx)), b = Math.min(W - 1, Math.floor((xs[k + 1] - lon0) / dx));
        for (let x = a; x <= b; x++) sea[y * W + x] = 0;
      }
    }
    return sea;
  }

  SJ.coast = { load, rasterize };
})(window.SJ);
