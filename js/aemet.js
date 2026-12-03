// Safe Journey — parte marítimo oficial de AEMET OpenData (costero y de alta mar)
// Requiere clave gratuita: https://opendata.aemet.es/centrodedescargas/altaUsuario
// Flujo AEMET: la API devuelve {estado, datos:url}; el JSON real se descarga de "datos" (ISO-8859-15).
window.SJ = window.SJ || {};
(function (SJ) {
  const BASE = 'https://opendata.aemet.es/opendata/api';
  // Cajas aproximadas [latMin, latMax, lonMin, lonMax] de cada área costera de AEMET
  const COSTAS = [
    { id: 40, name: 'Costa de Galicia', b: [41.7, 44.3, -10.5, -7.0] },
    { id: 41, name: 'Costa de Asturias, Cantabria y País Vasco', b: [43.1, 44.6, -7.3, -1.4] },
    { id: 42, name: 'Costa de Andalucía Occidental y Ceuta', b: [35.7, 37.5, -7.7, -5.2] },
    { id: 47, name: 'Costa de Andalucía Oriental y Melilla', b: [35.0, 37.1, -5.45, -1.6] },
    { id: 46, name: 'Costa de Valencia y Murcia', b: [37.2, 40.7, -1.9, 0.9] },
    { id: 45, name: 'Costa de Cataluña', b: [40.4, 42.7, 0.4, 3.6] },
    { id: 44, name: 'Costa de Illes Balears', b: [38.4, 40.4, 0.9, 4.7] },
    { id: 43, name: 'Costa de las Islas Canarias', b: [27.3, 29.6, -18.5, -13.0] }
  ];
  const ALTAMAR = [
    // El Cantábrico (al norte de 42° N y al oeste de 1° E) es Atlántico aunque esté al este de 5,6° W
    { id: 2, name: 'Mar Mediterráneo (alta mar)', test: p => p.lon > -5.6 && p.lon < 37 && p.lat > 30 && p.lat < 46.5 && !(p.lat > 42 && p.lon < 1) },
    { id: 1, name: 'Atlántico al norte de 30° N (alta mar)', test: p => (p.lon <= -5.6 || (p.lat > 42 && p.lon < 1)) && p.lon > -35 && p.lat >= 30 && p.lat < 60 },
    { id: 0, name: 'Atlántico al sur de 35° N (alta mar)', test: p => p.lon <= -5.6 && p.lon > -35 && p.lat < 35 && p.lat > 10 }
  ];
  // Zonas de los partes (cajas aproximadas [latMin, latMax, lonMin, lonMax], ya con unas millas mar adentro).
  // Sirven para saber qué apartados del parte toca la ruta; el nombre de la zona se busca en el título del apartado.
  const SUBZONAS = [
    ['girona', [41.6, 42.5, 2.7, 3.6]], ['barcelona', [41.1, 41.75, 1.6, 2.95]], ['tarragona', [40.45, 41.3, 0.4, 1.75]],
    ['castellon', [39.65, 40.6, -0.2, 0.75]], ['valencia', [38.7, 39.8, -0.45, 0.45]], ['alicante', [37.8, 38.9, -0.85, 0.5]],
    ['murcia', [37.3, 37.9, -1.85, -0.5]], ['almeria', [36.5, 37.45, -3.0, -1.55]], ['granada', [36.55, 36.85, -3.85, -3.05]],
    ['malaga', [36.2, 36.85, -5.4, -3.75]], ['cadiz', [35.9, 36.9, -6.6, -5.25]], ['huelva', [36.75, 37.35, -7.5, -6.35]],
    ['ceuta', [35.8, 36.0, -5.45, -5.2]], ['melilla', [35.2, 35.4, -3.0, -2.85]],
    ['mallorca', [38.95, 40.1, 2.2, 3.6]], ['menorca', [39.7, 40.2, 3.7, 4.5]],
    ['noroeste de mallorca', [39.5, 40.1, 2.2, 3.15]], ['nordeste de mallorca', [39.7, 40.15, 3.0, 3.6]], ['este de mallorca', [39.25, 39.8, 3.15, 3.6]],
    ['sur de mallorca', [39.0, 39.6, 2.3, 3.2]], ['canal de mallorca', [38.95, 39.7, 1.55, 2.5]], ['aguas costeras de cabrera', [38.95, 39.3, 2.75, 3.15]],
    ['norte de menorca', [39.95, 40.3, 3.7, 4.45]], ['sur de menorca', [39.65, 39.95, 3.75, 4.4]], ['canal de menorca', [39.75, 40.1, 3.4, 3.9]],
    ['isla de alboran', [35.8, 36.1, -3.2, -2.85]], ['guadalquivir', [36.4, 37.0, -6.7, -6.0]], ['trafalgar', [35.95, 36.5, -6.4, -5.6]], ['tarifa', [35.8, 36.1, -5.8, -5.4]], ['algeciras', [35.75, 36.4, -5.5, -5.1]],
    // Alta mar (Atlántico)
    ['cantabrico', [43.3, 45.6, -9.5, -1.2]], ['finisterre', [41.5, 45.5, -12.5, -8.3]], ['porto', [38.8, 42.2, -12.5, -8.6]],
    ['sao vicente', [36.0, 39.2, -12.5, -8.6]], ['cadiz', [35.7, 37.3, -9.5, -6.0]], ['canarias', [26.5, 30.0, -19.0, -12.5]], ['ibiza', [38.5, 39.2, 1.05, 1.75]], ['formentera', [38.5, 38.85, 1.2, 1.65]],
    ['asturias', [43.3, 43.8, -7.1, -4.45]], ['cantabria', [43.3, 43.65, -4.55, -3.1]], ['bizkaia', [43.3, 43.6, -3.2, -2.35]], ['gipuzkoa', [43.25, 43.55, -2.45, -1.7]],
    ['lugo', [43.4, 43.9, -7.75, -6.95]], ['coruna', [42.7, 43.9, -9.5, -7.6]], ['pontevedra', [41.8, 42.8, -9.1, -8.55]],
    ['lanzarote', [28.75, 29.35, -13.95, -13.3]], ['fuerteventura', [27.95, 28.85, -14.6, -13.75]], ['gran canaria', [27.65, 28.25, -15.9, -15.3]],
    ['tenerife', [27.9, 28.65, -17.0, -16.05]], ['gomera', [27.95, 28.3, -17.45, -17.05]], ['la palma', [28.4, 28.9, -18.1, -17.65]], ['hierro', [27.55, 27.95, -18.25, -17.8]],
    // Alta mar (Mediterráneo occidental)
    ['estrecho', [35.6, 36.4, -6.3, -5.2]], ['alboran', [35.0, 37.0, -5.3, -1.5]], ['palos', [36.5, 39.0, -1.5, 1.2]], ['argelia', [35.0, 37.2, -1.5, 7.5]],
    ['cabrera', [37.0, 39.4, 1.0, 5.0]], ['baleares', [38.8, 41.0, 0.5, 4.2]], ['menorca', [39.0, 41.3, 3.9, 6.5]], ['leon', [41.0, 43.6, 2.6, 6.0]],
    ['provenza', [41.5, 43.6, 5.8, 9.0]], ['liguria', [42.8, 44.6, 7.4, 10.5]], ['corcega', [40.8, 43.4, 8.3, 10.2]], ['cerdena', [38.4, 41.5, 7.4, 10.2]], ['annaba', [36.5, 38.6, 6.8, 10.5]]
  ];
  // Escala Douglas: término → altura representativa (m)
  const DOUGLAS = [['montanosa', 11.5], ['arbolada', 7.5], ['muy gruesa', 5], ['gruesa', 3.25], ['fuerte marejada', 1.9], ['marejada', 0.9], ['marejadilla', 0.3], ['rizada', 0.05], ['calma', 0]];
  const DOUGLAS_FROM_HS = [[0.1, 'rizada'], [0.5, 'marejadilla'], [1.25, 'marejada'], [2.5, 'fuerte marejada'], [4, 'gruesa'], [6, 'muy gruesa'], [9, 'arbolada'], [14, 'montañosa']];
  const BF_KN = [0, 1, 4, 7, 11, 17, 22, 28, 34, 41, 48, 56, 64]; // límite inferior de cada fuerza
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  // AEMET responde en ISO-8859-15 (también los mensajes de error)
  async function readJSON(r) {
    const buf = await r.arrayBuffer();
    let txt;
    try { txt = new TextDecoder('iso-8859-15').decode(buf); } catch (e) { txt = new TextDecoder().decode(buf); }
    try { return JSON.parse(txt); } catch (e) { return null; }
  }
  const wait = ms => new Promise(res => setTimeout(res, ms));
  // AEMET a veces corta la conexión o no contesta: cada petición tiene un límite de tiempo y se reintenta una vez
  async function fetchT(url, ms = 12000) {
    for (let k = 0; ; k++) {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
      try { return await fetch(url, { signal: ctl.signal }); }
      catch (e) { if (k >= 1) throw new Error(ctl.signal.aborted ? 'AEMET no responde (tiempo agotado).' : 'AEMET cortó la conexión.'); await wait(1500); }
      finally { clearTimeout(timer); }
    }
  }
  const CACHE_MIN = 30; // el parte costero se renueva unas pocas veces al día
  async function get(path, key) {
    const ck = 'sj-aemet:' + path;
    try { const c = JSON.parse(sessionStorage.getItem(ck) || 'null'); if (c && Date.now() - c.at < CACHE_MIN * 6e4) return c.d; } catch (e) { /* sin caché */ }
    for (let k = 0; ; k++) {
      const r = await fetchT(`${BASE}${path}?api_key=${encodeURIComponent(key)}`);
      const j = await readJSON(r);
      if (!j) throw new Error(r.status === 401 ? 'Clave de AEMET no válida.' : `AEMET no respondió (${r.status}).`);
      // Límite de peticiones por minuto: esperar y reintentar
      if ((j.estado === 429 || /l[ií]mites? de uso/i.test(j.descripcion || '')) && k < 2) { await wait(8000 * (k + 1)); continue; }
      if (j.estado === 401) throw new Error('Clave de AEMET no válida.');
      if (j.estado !== 200 || !j.datos) throw new Error(j.descripcion || `AEMET respondió ${j.estado}`);
      const d = await readJSON(await fetchT(j.datos));
      if (!d) throw new Error('El parte de AEMET llegó vacío o dañado.');
      try { sessionStorage.setItem(ck, JSON.stringify({ at: Date.now(), d })); } catch (e) { /* lleno */ }
      return d;
    }
  }

  // Recorre la respuesta (su estructura varía entre productos) y recoge cada texto con su zona.
  function collect(node, out, ctx) {
    if (Array.isArray(node)) { node.forEach(n => collect(n, out, ctx)); return; }
    if (!node || typeof node !== 'object') return;
    const name = node.nombre || ctx;
    if (typeof node.texto === 'string' && node.texto.trim()) out.push({ title: name || 'Predicción', text: node.texto.trim(), section: ctx });
    for (const [k, v] of Object.entries(node)) {
      if (!v || typeof v !== 'object') continue;
      collect(v, out, k === 'situacion' ? 'Situación general' : k === 'tendencia' ? 'Tendencia' : k === 'aviso' ? 'Aviso' : name);
    }
  }
  function find(node, key) {
    if (!node || typeof node !== 'object') return null;
    if (typeof node[key] === 'string') return node[key];
    for (const v of Object.values(node)) { const r = find(v, key); if (r) return r; }
    return null;
  }

  function parse(text) {
    const t = norm(text);
    let f = 0;
    for (const m of t.matchAll(/fuerza\s*(\d{1,2})(?:\s*(?:a|o|,)\s*(\d{1,2}))?/g)) f = Math.max(f, +(m[2] || m[1]));
    // Formato habitual de AEMET: «S y SW 2 a 4», «Variable 1 a 3», «E o NE 4 a 5», «en el oeste E 6»
    const DIR = '(?:n|ne|e|se|s|sw|so|w|o|nw|no|nne|ene|ese|sse|ssw|sso|wsw|oso|wnw|ono|nnw|nno|variable|norte|sur|este|oeste|levante|poniente)';
    const rx = new RegExp(`\\b${DIR}(?:\\s*(?:y|o|,)\\s*${DIR})*\\s+(\\d{1,2})(?:\\s*(?:a|o)\\s*(\\d{1,2}))?\\b(?!\\s*(?:m\\b|mb|hpa|km))`, 'g');
    for (const m of t.matchAll(rx)) { const v = +(m[2] || m[1]); if (v <= 12) f = Math.max(f, v); }
    for (const m of t.matchAll(/(?:ocasionalmente|localmente|temporalmente|arreciando a|rolando[^.,]*?)\s*(?:fuerza\s*)?(\d{1,2})\b(?!\s*m\b)/g)) if (+m[1] <= 12) f = Math.max(f, +m[1]);
    // «temporal» (fuerza 8) pero no «temporalmente»
    if (/\btemporal fuerte\b/.test(t)) f = Math.max(f, 9); else if (/\btemporal\b/.test(t)) f = Math.max(f, 8);
    let hs = 0, term = null;
    for (const [w, h] of DOUGLAS) if (new RegExp('\\b' + w + '\\b').test(t) && (term == null || h > hs)) { hs = h; term = w; }
    let swell = 0;
    for (const m of t.matchAll(/mar de fondo[^.]*?(\d+(?:[.,]\d+)?)\s*(?:a\s*(\d+(?:[.,]\d+)?))?\s*m\b/g)) swell = Math.max(swell, parseFloat((m[2] || m[1]).replace(',', '.')));
    const aviso = /\bavisos?\b/.test(t) && !/no hay avisos?|sin avisos?|no se esperan/.test(t);
    return { f, hs, term, swell, aviso };
  }

  function douglas(hs) { const d = DOUGLAS_FROM_HS.find(([h]) => hs < h); return d ? d[1] : 'enorme'; }
  const knOf = f => BF_KN[Math.min(12, f)] ?? 0;

  async function forRoute(S, key) {
    const tr = S.sim.track, pad = 0.25;
    const costas = COSTAS.filter(c => tr.some(p => p.lat >= c.b[0] - pad && p.lat <= c.b[1] + pad && p.lon >= c.b[2] - pad && p.lon <= c.b[3] + pad));
    const alta = S.sim.nm > 40 ? ALTAMAR.filter(a => costas.length && tr.some(a.test)) : [];
    if (!costas.length) return { none: true };
    const words = [...new Set(norm([S.O.name, S.D.name, S.O.region, S.D.region].join(' ')).split(/[^a-z]+/).filter(w => w.length >= 4 && !['puerto', 'costa', 'espana', 'baleares', 'canarias'].includes(w)))];
    // Una petición tras otra: AEMET limita las peticiones por minuto
    const zones = [];
    for (const c of costas) zones.push(await get(`/prediccion/maritima/costera/costa/${c.id}`, key).then(d => ({ kind: 'costera', ...c, d })).catch(e => ({ kind: 'costera', ...c, error: e.message })));
    for (const a of alta) zones.push(await get(`/prediccion/maritima/altamar/area/${a.id}`, key).then(d => ({ kind: 'altamar', ...a, d })).catch(e => ({ kind: 'altamar', ...a, error: e.message })));
    if (zones.every(z => z.error)) throw new Error(zones[0].error);
    let lv = 0, maxF = 0, maxHs = 0, term = null, aviso = false, fin = null;
    for (const z of zones) {
      if (z.error) continue;
      const items = []; collect(z.d, items, null);
      z.elaborado = find(z.d, 'elaborado'); z.inicio = find(z.d, 'inicio'); z.fin = find(z.d, 'fin');
      // Apartados de la zona por la que pasa la ruta (por posición); si no se reconoce ninguno, por el nombre de los puertos
      const pad2 = 0.15, hit = b => tr.some(p => p.lat >= b[0] - pad2 && p.lat <= b[1] + pad2 && p.lon >= b[2] - pad2 && p.lon <= b[3] + pad2);
      const geoRel = title => {
        const tn = norm(title);
        let zs = SUBZONAS.filter(([w]) => new RegExp('\\b' + w + '\\b').test(tn));
        // El nombre más concreto manda («Noroeste de Mallorca» antes que «Mallorca»)
        const longest = Math.max(0, ...zs.map(([w]) => w.length)); zs = zs.filter(([w]) => w.length === longest);
        return zs.length ? zs.some(([, b]) => hit(b)) : null;
      };
      const anyMatch = items.some(it => geoRel(it.title) === true || words.some(w => norm(it.title).includes(w)));
      z.items = items.map(it => {
        const sev = parse(it.text), info = it.section === 'Situación general' || it.section === 'Tendencia';
        const g = geoRel(it.title);
        const relevant = !info && (it.section === 'Aviso' || g === true || (g === null && words.some(w => norm(it.title).includes(w))) || (z.kind === 'costera' && !anyMatch && g === null));
        const hs = Math.max(sev.hs, sev.swell);
        let ilv = SJ.risk.level(S.boat, { ws: sev.f ? knOf(sev.f) : null, hs: hs || null });
        if (sev.aviso) ilv = Math.max(ilv, 1);
        if (relevant) {
          lv = Math.max(lv, ilv); aviso = aviso || sev.aviso;
          if (sev.f > maxF) maxF = sev.f;
          if (hs > maxHs) { maxHs = hs; term = sev.swell > sev.hs ? `${sev.term ? sev.term + ' con ' : ''}mar de fondo de ${String(sev.swell).replace('.', ',')} m` : sev.term; }
        }
        return { ...it, sev, lv: ilv, relevant, info };
      });
      const tf = Date.parse(z.fin);
      if (isFinite(tf)) fin = fin == null ? tf : Math.min(fin, tf);
    }
    return { zones, lv, maxF, maxHs, term, aviso, fin: fin ?? Date.now() + 30 * 36e5, fetched: Date.now() };
  }

  // Nivel AEMET aplicable a una salida concreta (el parte costero cubre ~24-36 h)
  function lvFor(A, dep) {
    if (!A || A.none || A.error) return 0;
    return dep <= A.fin && dep >= A.fetched - 6 * 36e5 ? A.lv : 0;
  }

  SJ.aemet = { forRoute, lvFor, douglas, knOf, COSTAS };
})(window.SJ);
