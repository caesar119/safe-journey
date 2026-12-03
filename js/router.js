// Safe Journey — enrutamiento meteorológico
// 1) Malla mar/tierra rasterizando la línea de costa (Natural Earth 1:10m)  2) A* dependiente del tiempo sobre la malla
// (coste = horas de navegación penalizadas por riesgo)  3) suavizado  4) simulación hora a hora.
window.SJ = window.SJ || {};
(function (SJ) {
  const { geo, risk } = SJ;
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1],
    [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];
  const PEN = [0, 0.35, 4, 40]; // penalización extra por hora según nivel de riesgo

  function bboxFor(O, D) {
    const d = geo.dist(O, D), k = Math.cos(geo.rad((O.lat + D.lat) / 2));
    const latMin = Math.min(O.lat, D.lat), latMax = Math.max(O.lat, D.lat);
    const lonMin = Math.min(O.lon, D.lon), lonMax = Math.max(O.lon, D.lon);
    const hNm0 = (latMax - latMin) * 60, wNm0 = (lonMax - lonMin) * 60 * k;
    const pad = Math.max(d * 0.22, 6), side = Math.max(hNm0, wNm0);
    const hNm = Math.max(hNm0, side * 0.6) + 2 * pad, wNm = Math.max(wNm0, side * 0.6) + 2 * pad;
    const cLat = (latMin + latMax) / 2, cLon = (lonMin + lonMax) / 2;
    return {
      latMin: Math.max(-84, cLat - hNm / 120), latMax: Math.min(84, cLat + hNm / 120),
      lonMin: cLon - wNm / (120 * k), lonMax: cLon + wNm / (120 * k), hNm, wNm
    };
  }

  const K = 5; // píxeles finos por celda de la malla

  async function buildGrid(O, D, progress) {
    const b = bboxFor(O, D);
    let cell = Math.max(0.4, Math.max(b.hNm, b.wNm) / 48), nx, ny;
    const dims = () => { nx = Math.round(b.wNm / cell) + 1; ny = Math.round(b.hNm / cell) + 1; };
    dims(); while (nx * ny > 2600) { cell *= 1.08; dims(); }
    const pts = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++)
      pts.push({ lat: b.latMin + (b.latMax - b.latMin) * j / (ny - 1), lon: b.lonMin + (b.lonMax - b.lonMin) * i / (nx - 1) });
    await SJ.coast.load(progress);
    progress('Cartografiando la costa…');
    const W = (nx - 1) * K + 1, H = (ny - 1) * K + 1;
    const dx = (b.lonMax - b.lonMin) / (W - 1), dy = (b.latMax - b.latMin) / (H - 1);
    const fine = SJ.coast.rasterize(b.lonMin, b.latMin, dx, dy, W, H);
    const sea = new Uint8Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) sea[j * nx + i] = fine[j * K * W + i * K];
    return { b, nx, ny, cell, sea, pts, fine, W, H, dx, dy, edges: new Uint8Array(nx * ny * DIRS.length) };
  }

  // ¿Es mar el punto según la máscara fina?
  function seaAt(G, p) {
    const x = Math.round((p.lon - G.b.lonMin) / G.dx), y = Math.round((p.lat - G.b.latMin) / G.dy);
    return x >= 0 && y >= 0 && x < G.W && y < G.H && G.fine[y * G.W + x] === 1;
  }
  function los(G, a, b) {
    const n = Math.ceil(geo.dist(a, b) / (G.cell / (2 * K)));
    for (let k = 1; k < n; k++) if (!seaAt(G, geo.lerp(a, b, k / n))) return false;
    return true;
  }

  function nearestSea(G, p) {
    let best = -1, bd = Infinity;
    for (let k = 0; k < G.pts.length; k++) if (G.sea[k]) { const d = geo.dist(p, G.pts[k]); if (d < bd) { bd = d; best = k; } }
    return { idx: best, nm: bd };
  }

  function edgeOk(G, i, j, d) {
    const u = j * G.nx + i, key = u * DIRS.length + d, c = G.edges[key];
    if (c) return c === 1;
    const [dx, dy] = DIRS[d], i2 = i + dx, j2 = j + dy;
    let ok = i2 >= 0 && j2 >= 0 && i2 < G.nx && j2 < G.ny && G.sea[j2 * G.nx + i2] === 1;
    if (ok) {
      const n = (Math.abs(dx) + Math.abs(dy)) * K * 2;
      for (let k = 1; k < n && ok; k++) {
        const x = Math.round((i + dx * k / n) * K), y = Math.round((j + dy * k / n) * K);
        if (!G.fine[y * G.W + x]) ok = false;
      }
    }
    G.edges[key] = ok ? 1 : 2;
    return ok;
  }

  class Heap {
    constructor() { this.k = []; this.p = []; }
    get size() { return this.k.length; }
    push(k, p) {
      const K = this.k, P = this.p; let i = K.length; K.push(k); P.push(p);
      while (i > 0) { const q = (i - 1) >> 1; if (P[q] <= p) break; K[i] = K[q]; P[i] = P[q]; i = q; }
      K[i] = k; P[i] = p;
    }
    pop() {
      const K = this.k, P = this.p, top = K[0], lk = K.pop(), lp = P.pop(), n = K.length;
      if (n) {
        let i = 0;
        for (;;) {
          let c = 2 * i + 1; if (c >= n) break;
          if (c + 1 < n && P[c + 1] < P[c]) c++;
          if (P[c] >= lp) break;
          K[i] = K[c]; P[i] = P[c]; i = c;
        }
        K[i] = lk; P[i] = lp;
      }
      return top;
    }
  }

  // A* dependiente del tiempo. Devuelve la lista de nodos de la malla.
  function search(S, dep) {
    const { G, F, boat } = S, N = G.nx * G.ny, s = S.s, e = S.e;
    const cost = new Float64Array(N).fill(Infinity), tim = new Float64Array(N), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N);
    const vmax = Math.max(boat.cruise, boat.motor ? boat.mspd : 0) * 1.4 + 3;
    const cache = S.cache || (S.cache = new Map());
    const cond = (k, t) => {
      const key = k * 1000 + F.hour(t);
      let c = cache.get(key);
      if (!c) { c = F.at(G.pts[k].lat, G.pts[k].lon, t); c.lv = risk.level(boat, c); cache.set(key, c); }
      return c;
    };
    const heap = new Heap(); cost[s] = 0; tim[s] = dep; heap.push(s, 0);
    while (heap.size) {
      const u = heap.pop();
      if (done[u]) continue; done[u] = 1;
      if (u === e) break;
      const ui = u % G.nx, uj = (u / G.nx) | 0, c = cond(u, tim[u]);
      for (let d = 0; d < DIRS.length; d++) {
        if (!edgeOk(G, ui, uj, d)) continue;
        const [dx, dy] = DIRS[d];
        const v = (uj + dy) * G.nx + ui + dx; if (done[v]) continue;
        const leg = geo.dist(G.pts[u], G.pts[v]), hdg = geo.bearing(G.pts[u], G.pts[v]);
        const dt = leg / risk.speed(boat, c, hdg);
        const nc = cost[u] + dt * (1 + PEN[c.lv]);
        if (nc < cost[v]) {
          cost[v] = nc; tim[v] = tim[u] + dt * 36e5; prev[v] = u;
          heap.push(v, nc + geo.dist(G.pts[v], G.pts[e]) / vmax);
        }
      }
    }
    if (e !== s && prev[e] < 0) return null;
    const path = []; for (let k = e; k !== -1; k = prev[k]) path.push(k);
    return path.reverse();
  }

  // Suavizado: quita escalones de la malla sin cruzar tierra (saltos cortos para respetar desvíos por meteo).
  function smooth(G, nodes) {
    const pts = nodes.map(k => G.pts[k]), out = [pts[0]];
    let i = 0;
    while (i < pts.length - 1) {
      let j = Math.min(pts.length - 1, i + 6);
      while (j > i + 1 && !los(G, pts[i], pts[j])) j--;
      out.push(pts[j]); i = j;
    }
    return out;
  }

  function simulate(S, wps, dep) {
    const { F, boat, sun, G } = S, track = [];
    let t = dep, nm = 0, motorH = 0, motorNm = 0;
    const hrs = [0, 0, 0, 0];
    const step = Math.min(G.cell, 4);
    for (let w = 0; w < wps.length - 1; w++) {
      const a = wps[w], b = wps[w + 1], d = geo.dist(a, b), hdg = geo.bearing(a, b);
      const n = Math.max(1, Math.ceil(d / step));
      for (let s = 0; s < n; s++) {
        const p = geo.lerp(a, b, s / n), c = F.at(p.lat, p.lon, t);
        const prevP = F.at(p.lat, p.lon, t - 3 * 36e5).pres;
        const pr = risk.propulsion(boat, c, hdg), sp = pr.v, dd = d / n, dt = dd / sp;
        const as = risk.assess(boat, c, hdg, t, { sun, presPrev: prevP });
        track.push({ t, lat: p.lat, lon: p.lon, hdg, sp, nm, c, lv: as.lv, items: as.items, wp: s === 0 ? w : -1, mot: pr.motor });
        hrs[as.lv] += dt; t += dt * 36e5; nm += dd;
        if (pr.motor) { motorH += dt; motorNm += dd; }
      }
    }
    const last = wps[wps.length - 1];
    track.push({ t, lat: last.lat, lon: last.lon, hdg: track.length ? track[track.length - 1].hdg : 0, sp: 0, nm, c: F.at(last.lat, last.lon, t), lv: 0, items: [], wp: wps.length - 1 });
    const maxLv = track.reduce((m, x) => Math.max(m, x.lv), 0);
    const hours = (t - dep) / 36e5;
    // En velero, a igualdad de lo demás, se prefiere la salida con menos horas de motor
    const score = hours + 3 * hrs[1] + 25 * hrs[2] + 200 * hrs[3] + (t > F.tEnd ? 30 : 0) + (boat.type === 'vela' ? 0.1 * motorH : 0);
    const fuel = motorH * (boat.fuel || 0);
    return { dep, arr: t, hours, nm, track, maxLv, hrs, score, wps, outOfRange: t > F.tEnd, motorH, motorNm, sailH: Math.max(0, hours - motorH), fuel };
  }

  function trip(S, dep) {
    const nodes = search(S, dep);
    if (!nodes) return null;
    const wps = [S.O, ...smooth(S.G, nodes), S.D];
    return simulate(S, wps, dep);
  }

  function direct(S, dep) {
    const wps = [S.O, S.D];
    const sim = simulate(S, wps, dep);
    sim.crossesLand = !los(S.G, S.G.pts[S.s], S.G.pts[S.e]);
    return sim;
  }

  function windows(S, start, count = 24, stepH = 3) {
    const out = [];
    for (let k = 0; k < count; k++) {
      const dep = start + k * stepH * 36e5;
      if (dep > S.F.tEnd - 6 * 36e5) break;
      const sim = trip(S, dep);
      if (sim) out.push(sim);
    }
    return out;
  }

  SJ.router = { buildGrid, nearestSea, trip, direct, windows, simulate };
})(window.SJ);
