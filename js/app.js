// Safe Journey — interfaz: formulario, mapa (Leaflet), veredicto, ventanas, gráfico, plan y consultas
window.SJ = window.SJ || {};
{
  const { geo, risk, router, meteo, chat } = SJ;
  const { esc, fmtDate, fmtHour, fmtDur, compass } = geo;
  const $ = id => document.getElementById(id);
  const VERD = ['Buenas condiciones', 'Sal con precaución', 'No recomendado', 'No salgas'];
  const LVC = ['var(--l0)', 'var(--l1)', 'var(--l2)', 'var(--l3)'];
  const LVHEX = ['#1f8a4c', '#e0a100', '#d22f27', '#6e0f1c'];
  const ORDER = ['varada', 'granizo', 'tormenta', 'bajos', 'viento', 'olas', 'rachas', 'niebla', 'mar_corta', 'contracorriente', 'marea', 'presion', 'visibilidad', 'lluvia', 'inestable', 'calma', 'cenida', 'noche', 'agua_fria', 'fuera', 'combustible', 'entrada'];
  const r1 = x => x == null ? '—' : (Math.round(x * 10) / 10).toLocaleString('es-ES');
  const picked = {};
  let S = null, map, routeLayer, pickMode = null;

  // ---------- Formulario ----------
  // Lista de puertos: principales (ports.js) + puertos y marinas de España (ports-es.js, OpenStreetMap)
  const normName = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const STOP = new Set(['el', 'la', 'les', 'els', 'los', 'las', 'de', 'del', 'd', 'l', 'port', 'puerto', 'porto', 'puertos', 'deportivo', 'esportiu', 'deportiu', 'esportivo', 'club', 'nautico', 'nautic', 'real', 'reial', 'marina', 'darsena', 'muelle']);
  const ALL = [...SJ.PORTS];
  for (const p of (SJ.PORTS_ES || [])) if (!ALL.some(q => normName(q.name) === normName(p.name))) ALL.push(p);
  ALL.forEach((p, k) => { p.key = normName(p.name + ' ' + (p.alt || '')); p.words = p.key.split(' '); p.main = k < SJ.PORTS.length; });
  $('ports').innerHTML = ALL.map(p => `<option value="${esc(p.name)}">${esc(p.region)}</option>`).join('');
  // Busca el puerto que mejor encaja: nombre exacto, o todas las palabras significativas presentes.
  function findPort(text) {
    const q = normName(text);
    if (!q) return null;
    const exact = ALL.find(p => normName(p.name) === q || (p.alt && normName(p.alt) === q));
    if (exact) return exact;
    const toks = q.split(' ').filter(w => !STOP.has(w));
    if (!toks.length) return null;
    // distancia de edición ≤ 1 para tolerar grafías (Pollensa/Pollença, Soller/Sóller, Mao/Mahon…)
    const near = (a, b) => {
      if (Math.abs(a.length - b.length) > 1 || a.length < 5) return false;
      let i = 0, j = 0, e = 0;
      while (i < a.length && j < b.length) {
        if (a[i] === b[j]) { i++; j++; continue; }
        if (++e > 1) return false;
        if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
      }
      return e + (a.length - i) + (b.length - j) <= 1;
    };
    const how = (t, p) => p.words.includes(t) ? 0 : p.words.some(w => w.startsWith(t)) ? 3 : p.words.some(w => near(t, w)) ? 2 : normName(p.region).includes(t) ? 4 : -1;
    let best = null, bs = Infinity;
    for (const p of ALL) {
      const m = toks.map(t => how(t, p));
      if (m.some(x => x < 0)) continue;
      const extra = p.words.filter(w => !STOP.has(w) && !toks.some(t => w === t || w.startsWith(t) || near(t, w))).length;
      const sc = extra * 2 + (p.main ? 0 : 1) + m.reduce((a, b) => a + b, 0);
      if (sc < bs) { bs = sc; best = p; }
    }
    return best;
  }
  // ---------- Mis barcos (guardados en el navegador) ----------
  const BOATF = ['btype', 'blen', 'bspd', 'bmspd', 'bdraft', 'bmargin', 'bfuel', 'btank', 'bexp'];
  const BOATKEY = 'sj-boats';
  function getBoats() { try { return JSON.parse(localStorage.getItem(BOATKEY) || '[]'); } catch (e) { return []; } }
  function setBoats(list) { try { localStorage.setItem(BOATKEY, JSON.stringify(list)); } catch (e) { /* lleno */ } }
  function renderBoats(sel) {
    const list = getBoats();
    $('boat').innerHTML = '<option value="">— Barco nuevo —</option>' + list.map(b => `<option value="${esc(b.name)}">${esc(b.name)} · ${b.btype === 'vela' ? 'velero' : 'motor'} ${esc(b.blen)} m</option>`).join('');
    $('boat').value = sel && list.some(b => b.name === sel) ? sel : '';
    $('boatdel').hidden = !$('boat').value;
  }
  function applyBoat(name) {
    const b = getBoats().find(x => x.name === name);
    if (!b) return;
    BOATF.forEach(f => { if (b[f] != null) $(f).value = b[f]; });
    $('bmotor').checked = !!b.bmotor;
    $('boatname').value = b.name;
    syncType();
  }
  $('boat').addEventListener('change', () => {
    const name = $('boat').value;
    $('boatdel').hidden = !name; $('boatmsg').textContent = '';
    if (name) applyBoat(name); else $('boatname').value = '';
    saveForm();
  });
  $('boatsave').addEventListener('click', () => {
    const name = $('boatname').value.trim();
    if (!name) { $('boatmsg').textContent = 'Escribe un nombre para el barco.'; $('boatname').focus(); return; }
    const b = { name, bmotor: $('bmotor').checked }; BOATF.forEach(f => { b[f] = $(f).value; });
    const list = getBoats(), k = list.findIndex(x => x.name.toLowerCase() === name.toLowerCase());
    if (k >= 0) list[k] = b; else list.push(b);
    list.sort((x, y) => x.name.localeCompare(y.name, 'es'));
    setBoats(list); renderBoats(name); saveForm();
    $('boatmsg').textContent = k >= 0 ? `«${name}» actualizado.` : `«${name}» guardado. La próxima vez elígelo en «Mis barcos».`;
  });
  $('boatdel').addEventListener('click', () => {
    const name = $('boat').value; if (!name) return;
    setBoats(getBoats().filter(x => x.name !== name)); renderBoats(''); $('boatname').value = ''; saveForm();
    $('boatmsg').textContent = `«${name}» borrado.`;
  });

  const FIELDS = ['from', 'to', 'boat', 'btype', 'blen', 'bspd', 'bmspd', 'bdraft', 'bmargin', 'bfuel', 'btank', 'bexp', 'aemetkey'];
  function loadForm() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('sj-form') || '{}'); } catch (e) { /* nada */ }
    renderBoats(saved.boat);
    FIELDS.forEach(f => { if (saved[f] != null && f !== 'boat') $(f).value = saved[f]; });
    if ($('boat').value) $('boatname').value = $('boat').value;
    if (saved.bmotor != null) $('bmotor').checked = saved.bmotor;
    if (envKey()) { $('aemetenv').hidden = false; $('aemetask').hidden = true; $('aemethelp').hidden = true; $('aemetkey').value = ''; }
    const d = new Date(Date.now() + 36e5); d.setMinutes(0, 0, 0);
    $('dep').value = new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
    syncType();
  }
  // Clave de AEMET del archivo .env (la entrega server.js en env.js). Si existe, no se pide en el formulario.
  const envKey = () => (window.SJ_ENV && window.SJ_ENV.aemetKey) || '';
  function saveForm() {
    const o = {}; FIELDS.forEach(f => { o[f] = $(f).value; }); o.bmotor = $('bmotor').checked;
    try { localStorage.setItem('sj-form', JSON.stringify(o)); } catch (e) { /* nada */ }
  }
  function syncType() {
    const sail = $('btype').value === 'vela';
    document.querySelectorAll('.motoronly').forEach(el => { el.hidden = !sail; });
    $('bmotor').closest('label').hidden = !sail;
  }
  $('btype').addEventListener('change', () => {
    const sail = $('btype').value === 'vela';
    // Valores típicos: velero de 10 m con motor de 20–30 CV, o lancha de unos 8 m a velocidad de crucero
    $('bspd').value = sail ? 6 : 15; $('bdraft').value = sail ? 1.8 : 1; $('bfuel').value = sail ? 2.5 : 25; $('btank').value = sail ? 80 : 250; syncType();
  });
  $('swap').addEventListener('click', () => {
    const a = $('from').value; $('from').value = $('to').value; $('to').value = a;
    const p = picked.O; picked.O = picked.D; picked.D = p;
  });
  function readBoat() {
    const n = (id, d) => { const v = parseFloat($(id).value); return isFinite(v) && v > 0 ? v : d; };
    return { type: $('btype').value, len: n('blen', 10), cruise: n('bspd', 6), mspd: n('bmspd', 5), motor: $('bmotor').checked, exp: $('bexp').value, draft: n('bdraft', 1.8), margin: Math.max(0, parseFloat($('bmargin').value) || 0), fuel: Math.max(0, parseFloat($('bfuel').value) || 0), tank: Math.max(0, parseFloat($('btank').value) || 0) };
  }
  async function resolve(text, which) {
    if (picked[which] && picked[which].name === text) return picked[which];
    const port = findPort(text);
    if (port) return port;
    const g = await meteo.geocode(text);
    if (!g.length) throw new Error(`No encuentro «${text}». Prueba con otro nombre o elígelo en el mapa.`);
    return g[0];
  }
  function status(msg, err) { $('status').textContent = msg; $('status').classList.toggle('err', !!err); }
  const tick = () => new Promise(r => setTimeout(r, 20));

  // ---------- Mapa ----------
  function initMap() {
    if (!window.L) { $('map').textContent = 'No se pudo cargar el mapa (Leaflet). Revisa la conexión.'; return; }
    const theme = document.documentElement.dataset.theme;
    const dark = theme ? theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    map = L.map('map', { zoomControl: true, worldCopyJump: true }).setView([39.2, 2], 7);
    // Mapas base gratuitos y sin clave (CARTO pasó a exigir clave en 2026)
    const esri = (svc, maxNativeZoom, attribution) => L.tileLayer(`https://server.arcgisonline.com/ArcGIS/rest/services/${svc}/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 18, maxNativeZoom, attribution, crossOrigin: true });
    const bases = {
      'Océano (Esri)': esri('Ocean/World_Ocean_Base', 13, 'Esri, GEBCO, NOAA, National Geographic, DeLorme, HERE, Geonames.org y otros'),
      'OpenStreetMap': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© colaboradores de OpenStreetMap', crossOrigin: true }),
      'Gris oscuro (Esri)': esri('Canvas/World_Dark_Gray_Base', 16, 'Esri, HERE, Garmin, © OpenStreetMap')
    };
    (dark ? bases['Gris oscuro (Esri)'] : bases['Océano (Esri)']).addTo(map);
    const wms = (layers, opacity) => L.tileLayer.wms('https://ows.emodnet-bathymetry.eu/wms', { layers, format: 'image/png', transparent: true, opacity, attribution: '© EMODnet Bathymetry', crossOrigin: true });
    const relief = wms('emodnet:mean_atlas_land', 0.55), contours = wms('emodnet:contours', 0.8).addTo(map);
    const seamarks = L.tileLayer('https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenSeaMap', crossOrigin: true }).addTo(map);
    L.control.layers(bases, { 'Profundidades (EMODnet)': relief, 'Veriles (EMODnet)': contours, 'Balizamiento (OpenSeaMap)': seamarks }, { collapsed: true, position: 'topright' }).addTo(map);
    routeLayer = L.layerGroup().addTo(map);
    map.on('click', e => {
      if (!pickMode) return;
      const p = { lat: e.latlng.lat, lon: ((e.latlng.lng + 540) % 360) - 180 };
      p.name = 'Punto ' + geo.fmtPos(p);
      picked[pickMode] = p;
      $(pickMode === 'O' ? 'from' : 'to').value = p.name;
      setPick(null);
    });
  }
  function setPick(m) {
    pickMode = m;
    document.querySelectorAll('.pick').forEach(b => b.classList.toggle('on', b.dataset.pick === m));
    $('pickhint').textContent = m ? `Toca el mapa para fijar el ${m === 'O' ? 'origen' : 'destino'}` : '';
  }
  document.querySelectorAll('.pick').forEach(b => b.addEventListener('click', () => setPick(pickMode === b.dataset.pick ? null : b.dataset.pick)));

  function drawMap(sim) {
    if (!map) return;
    routeLayer.clearLayers();
    const tr = sim.track;
    if (S.directSim) L.polyline([[S.O.lat, S.O.lon], [S.D.lat, S.D.lon]], { color: '#6b7b8c', weight: 2, dashArray: '6 8', opacity: 0.8 }).addTo(routeLayer);
    let run = [[tr[0].lat, tr[0].lon]], lv = tr[0].lv;
    const flush = (nextPt) => { run.push(nextPt); L.polyline(run, { color: LVHEX[lv], weight: 6, opacity: 0.95, lineCap: 'round' }).addTo(routeLayer); };
    for (let k = 1; k < tr.length; k++) {
      const pt = [tr[k].lat, tr[k].lon];
      if (tr[k].lv !== lv && k < tr.length - 1) { flush(pt); run = [pt]; lv = tr[k].lv; } else run.push(pt);
    }
    L.polyline(run, { color: LVHEX[lv], weight: 6, opacity: 0.95, lineCap: 'round' }).addTo(routeLayer);
    const every = Math.max(1, Math.floor(tr.length / 10));
    for (let k = 0; k < tr.length - 1; k += every) {
      const c = tr[k].c; if (c.ws == null || c.wd == null) continue;
      const rot = (c.wd + 180) % 360;
      const html = `<div><svg width="18" height="18" viewBox="0 0 18 18" style="transform:rotate(${rot}deg)"><path d="M9 1 L15 16 L9 12 L3 16 Z" fill="#0d4f8b" stroke="#fff" stroke-width="1"/></svg>${Math.round(c.ws)} kn</div>`;
      L.marker([tr[k].lat, tr[k].lon], { icon: L.divIcon({ className: 'warrow', html, iconSize: [64, 20], iconAnchor: [9, 10] }), interactive: false }).addTo(routeLayer);
    }
    sim.wps.slice(1, -1).forEach((w, i) => L.circleMarker([w.lat, w.lon], { radius: 3, color: '#0e1a26', weight: 1, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(`WP${i + 1} · ${geo.fmtPos(w)}`).addTo(routeLayer));
    const pin = (p, label, col) => L.circleMarker([p.lat, p.lon], { radius: 8, color: '#fff', weight: 3, fillColor: col, fillOpacity: 1 }).bindTooltip(`${label}: ${p.name}`, { permanent: false }).addTo(routeLayer);
    for (const h of (sim.depth?.hits || [])) {
      const html = `<svg width="20" height="18" viewBox="0 0 20 18"><path d="M10 1 L19 17 H1 Z" fill="${h.entry ? "#6b7b8c" : LVHEX[h.lv]}" stroke="#fff" stroke-width="1.5"/></svg>`;
      L.marker([h.lat, h.lon], { icon: L.divIcon({ className: 'shoalmk', html, iconSize: [20, 18], iconAnchor: [10, 12] }) })
        .bindTooltip(`${h.z > 0 ? 'Tierra o roca' : 'Fondo ' + r1(-h.z) + ' m'} · ${geo.fmtPos(h)}`).addTo(routeLayer);
    }
    pin(S.O, S.underway ? 'Tu posición' : 'Salida', '#0d4f8b'); pin(S.D, 'Destino', '#f4c430');
    // Cuaderno de bitácora: posiciones anotadas y el rumbo real seguido
    const lg = getLog().filter(e => !e.delPending);
    if (lg.length) {
      const pts = [...(S.home ? [[S.home.O.lat, S.home.O.lon]] : []), ...lg.map(e => [e.lat, e.lon])];
      L.polyline(pts, { color: '#0e1a26', weight: 2, dashArray: '2 6', opacity: 0.9 }).addTo(routeLayer);
      lg.forEach(e => L.circleMarker([e.lat, e.lon], { radius: 4, color: '#fff', weight: 2, fillColor: '#0e1a26', fillOpacity: 1 })
        .bindTooltip(`${e.author ? e.author + ' · ' : ''}${fmtDate(e.t)} · ${geo.fmtPos(e)}${e.photo || e.rphoto ? ' · 📷' : ''}${e.note ? ' · ' + e.note : ''}`).addTo(routeLayer));
    }
    map.fitBounds(L.latLngBounds(tr.map(p => [p.lat, p.lon])).pad(0.15));
  }

  // ---------- Resultados ----------
  function aggregate(sim) {
    const g = new Map();
    for (const p of sim.track) for (const it of p.items) {
      const a = g.get(it.k);
      if (!a) g.set(it.k, { k: it.k, lv: it.lv, txt: it.txt, val: it.val, t0: p.t, t1: p.t, pos: p });
      else {
        a.t1 = p.t; a.lv = Math.max(a.lv, it.lv);
        if (it.val > a.val) { a.val = it.val; a.txt = it.txt; a.pos = p; }
      }
    }
    for (const h of (sim.depth?.hits || [])) {
      const near = sim.track.reduce((b, p) => (geo.dist(p, h) < geo.dist(b, h) ? p : b), sim.track[0]);
      const k = h.entry ? 'entrada' : h.approach ? 'bajos' : h.lv >= 3 ? 'varada' : 'bajos';
      const withTide = h.tide > 0.05 && h.z < 0 ? `; con la marea a tu paso habrá unos ${r1(-h.z + h.tide)} m${h.tideOnly ? ' (pasas solo gracias a la marea: no te retrases)' : ''}` : '';
      const txt = (h.z > 0 ? 'La ruta roza tierra o una roca según EMODnet' : `Fondo de ${r1(-h.z)} m en bajamar para un calado de ${r1(S.boat.draft)} m`) + withTide + (h.entry ? ' en la línea recta de entrada o salida de puerto. Es un efecto del trazado (no sigue la bocana real) y no cambia la recomendación' : h.approach ? ', en el tramo recto de aproximación a puerto: entra por el canal balizado siguiendo la carta del puerto' : '');
      const a = g.get(k);
      if (!a) g.set(k, { k, lv: h.lv, txt, val: h.z, t0: near.t, t1: near.t, pos: h, n: 1 });
      else { a.n++; a.t0 = Math.min(a.t0, near.t); a.t1 = Math.max(a.t1, near.t); if (h.z > a.val) { a.val = h.z; a.txt = txt; a.pos = h; } }
    }
    for (const a of g.values()) if (a.n > 1) a.txt += ` (${a.n} puntos en la ruta)`;
    if (sim.tide) g.set('marea', { ...sim.tide, pos: sim.tide.pos });
    if (sim.fuelItem) g.set('combustible', { ...sim.fuelItem });
    return [...g.values()].sort((a, b) => b.lv - a.lv || ORDER.indexOf(a.k) - ORDER.indexOf(b.k));
  }

  // Nivel final: el peor entre Open-Meteo y el parte oficial de AEMET (si cubre esa salida)
  function finalLv(sim) { return Math.max(sim.maxLv, SJ.aemet.lvFor(S && S.aemet, sim.dep)); }

  function renderVerdict(sim) {
    const agg = aggregate(sim), bad = agg.filter(a => a.lv >= Math.max(1, sim.maxLv)).map(a => risk.TITLE[a.k].toLowerCase());
    const aLv = SJ.aemet.lvFor(S.aemet, sim.dep), lvF = Math.max(sim.maxLv, aLv);
    const names = bad.slice(0, 3).join(', ') || 'condiciones exigentes';
    let txt = [
      'Viento y mar dentro de los márgenes de tu barco durante toda la travesía.',
      `Habrá ${names} en algún tramo. Es manejable si preparas el barco y la tripulación.`,
      `${names.charAt(0).toUpperCase() + names.slice(1)} superan los márgenes recomendados para tu barco y tripulación.`,
      `Condiciones peligrosas en ruta: ${names}.`
    ][lvF];
    if (aLv > sim.maxLv) txt = `El parte oficial de AEMET prevé ${aemetSummary(S.aemet)} en aguas de tu ruta: ` +
      ['', 'exige preparación y vigilancia.', 'por encima de los márgenes recomendados para tu barco y tripulación.', 'condiciones peligrosas para navegar.'][aLv];
    const src = S.aemet && !S.aemet.none && !S.aemet.error ? (aLv > sim.maxLv ? ' El modelo de Open-Meteo es más optimista; prevalece el parte oficial.' : ' El parte oficial de AEMET no empeora esta valoración.') : '';
    $('verdict').className = 'verdict lv' + lvF;
    $('v-title').textContent = VERD[lvF];
    $('v-text').textContent = txt + src + (sim.outOfRange ? ' La llegada queda fuera del horizonte del pronóstico.' : '');
    const maxWs = Math.max(...sim.track.map(p => p.c.ws ?? 0)), maxG = Math.max(...sim.track.map(p => p.c.wg ?? 0));
    const hsv = sim.track.map(p => p.c.hs).filter(x => x != null);
    const kp = [
      ['Distancia', r1(sim.nm) + ' mn'], ['Duración', fmtDur(sim.hours)],
      [sim.underway ? 'Desde posición' : 'Salida', fmtDate(sim.dep)], ['Llegada', fmtDate(sim.arr)],
      ['Viento / rachas', `${Math.round(maxWs)} / ${Math.round(maxG)} kn`],
      ['Fondo mín. en travesía', sim.depth ? (sim.depth.min ? (sim.depth.min.z > 0 ? 'tierra' : r1(-sim.depth.min.z) + ' m') : 's/d') : S.G.bathy ? '…' : 's/d'],
      ['Ola máx.', hsv.length ? r1(Math.max(...hsv)) + ' m' : 's/d'],
      [S.boat.type === 'vela' ? 'Motor · gasoil' : 'Combustible', `${S.boat.type === 'vela' ? fmtDur(sim.motorH).replace(/ \d+ min/, '') + ' · ' : ''}${Math.round(sim.fuel)} L`]
    ].slice(0, 8);
    $('kpis').innerHTML = kp.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
    let best = '';
    // Reparto vela / motor y consumo
    if (S.boat.type === 'vela') {
      const pct = sim.hours ? Math.round(100 * sim.motorH / sim.hours) : 0;
      best += `<p>Propulsión: <b>${esc(fmtDur(sim.sailH))} a vela</b> y <b>${esc(fmtDur(sim.motorH))} a motor</b> (${pct} % del tiempo, ${r1(sim.motorNm)} mn)` +
        `${sim.motorH > 0.05 ? ` · gasoil estimado <b>${Math.round(sim.fuel)} L</b>${S.boat.tank ? ` de ${Math.round(S.boat.tank)} L de depósito` : ''}` : ''}.${S.boat.motor ? '' : ' Sin motor auxiliar: en las calmas el barco apenas avanza.'}</p>`;
    } else best += `<p>Combustible estimado: <b>${Math.round(sim.fuel)} L</b> (${esc(fmtDur(sim.motorH))} a ${r1(S.boat.fuel)} L/h)${S.boat.tank ? ` de ${Math.round(S.boat.tank)} L de depósito` : ''}.</p>`;
    const dp = sim.depth;
    if (dp && dp.min && dp.min.z < 0) {
      const ref = geo.dist(dp.min, S.O) < geo.dist(dp.min, S.D) ? S.O : S.D;
      best += `<p>Fondo mínimo en travesía: ${r1(-dp.min.z)} m, a ${r1(geo.dist(dp.min, ref))} mn de ${esc(ref.name)}${dp.max ? `; en mar abierto llega a ${Math.round(-dp.max.z).toLocaleString('es-ES')} m` : ''}.${dp.minApproach ? ` La entrada a puerto no se cuenta: allí manda el canal balizado.` : ''}</p>`;
    }
    // Si se está viendo otra salida (ventana, mejor ventana o consulta), recordarlo y permitir volver
    if (sim.underway) best += `<p class="small">Ruta recalculada desde tu posición de las <b>${esc(geo.fmtHour(sim.dep))}</b> (${esc(geo.fmtPos(S.O))}).</p><button type="button" id="goform">Volver a mi salida</button>`;
    else if (S.formSim && sim !== S.formSim) best += `<p class="small">Estás viendo la salida del <b>${esc(fmtDate(sim.dep))}</b>. La de tu formulario es el ${esc(fmtDate(S.formSim.dep))}.</p><button type="button" id="goform">Volver a mi salida</button>`;
    const d = S.directSim;
    if (d) best += `<p>${d.crossesLand ? 'La línea recta cruza tierra: la ruta bordea la costa.' : `Ruta directa: ${r1(d.nm)} mn en ${esc(fmtDur(d.hours))} (${esc(VERD[d.maxLv].toLowerCase())}).`}</p>`;
    if (S.best && S.best.dep !== sim.dep && S.best.score < sim.score * 0.85)
      best += `<p>Mejor ventana: <b>${esc(fmtDate(S.best.dep))}</b> · ${esc(VERD[finalLv(S.best)].toLowerCase())}, ${esc(fmtDur(S.best.hours))}.</p><button type="button" id="gobest">Ver esa salida</button>`;
    $('v-best').innerHTML = best;
    const gb = $('gobest'); if (gb) gb.addEventListener('click', () => show(S.best));
    const gf = $('goform'); if (gf) gf.addEventListener('click', () => { S = S.homeS || S; show(S.formSim); });
  }

  function renderWins(sim) {
    if (S.underway) { $('wins').innerHTML = '<p class="note">En navegación: la ruta se calcula desde tu última posición anotada. «Volver a mi salida» recupera el plan original.</p>'; return; }
    const wf = new Intl.DateTimeFormat('es-ES', { weekday: 'short', hour: '2-digit' });
    $('wins').innerHTML = S.wins.map((w, k) => `<button type="button" class="win${w.dep === sim.dep ? ' sel' : ''}${w === S.best ? ' best' : ''}" data-k="${k}" title="${esc(VERD[finalLv(w)])}">
      <b>${esc(wf.format(new Date(w.dep)))}h</b><i style="background:${LVC[finalLv(w)]}"></i>${esc(fmtDur(w.hours).replace(/ \d+ min/, ''))}</button>`).join('') || '<p class="note">Sin ventanas calculadas.</p>';
  }
  $('wins').addEventListener('click', e => { const b = e.target.closest('.win'); if (b && !isCrew()) show(S.wins[+b.dataset.k]); });

  function renderHazards(sim) {
    const agg = aggregate(sim);
    $('hazards').innerHTML = agg.length ? agg.map(a => `<li class="h${a.lv}"><b>${esc(risk.TITLE[a.k])}</b> <span class="when">${esc(fmtDate(a.t0))}${a.t1 - a.t0 > 36e5 ? ' – ' + esc(fmtDate(a.t1)) : ''}</span><br>${esc(a.txt)}, cerca de ${esc(geo.fmtPos(a.pos))}. ${esc(risk.ADVICE[a.k])}</li>`).join('')
      : '<li class="empty">Sin peligros relevantes en la ruta con el pronóstico actual. Revisa igualmente el parte oficial.</li>';
  }

  function aemetSummary(A) {
    const parts = [];
    if (A.maxF) parts.push('fuerza ' + A.maxF);
    if (A.term) parts.push(A.term.replace('montanosa', 'montañosa'));
    if (A.aviso) parts.push('con aviso');
    return parts.join(', ') || 'sin datos de intensidad';
  }
  function renderAemet(sim) {
    const A = S.aemet, box = $('aemet');
    if (!A && isCrew()) { box.innerHTML = '<p class="note">El parte oficial de AEMET necesita la clave del capitán: aquí ves el pronóstico de Open-Meteo.</p>'; return; }
    if (!A) { box.innerHTML = '<p class="note">Añade tu clave de AEMET OpenData en el formulario para comparar el modelo de Open-Meteo con el parte marítimo oficial (solo aguas españolas).</p>'; return; }
    if (A.error) { box.innerHTML = `<p class="err">AEMET: ${esc(A.error)}</p><p class="note">La ruta se ha calculado solo con Open-Meteo.</p>`; return; }
    if (A.none) { box.innerHTML = '<p class="note">La ruta no pasa por aguas cubiertas por los partes costeros de AEMET. Solo se usa Open-Meteo.</p>'; return; }
    const inWin = sim.track.filter(p => p.t <= A.fin);
    const omWs = Math.max(0, ...inWin.map(p => p.c.ws ?? 0)), omHs = Math.max(0, ...inWin.map(p => p.c.hs ?? 0));
    const omF = geo.beaufort(omWs), covers = SJ.aemet.lvFor(A, sim.dep) || sim.dep <= A.fin;
    const agree = (a, b) => a === b ? 'Coinciden' : a > b ? 'AEMET más exigente' : 'Open-Meteo más exigente';
    const aHsTerm = A.term ? A.term.replace('montanosa', 'montañosa') : '—';
    let h = covers ? '' : `<p class="note">El parte vigente termina el ${esc(fmtDate(A.fin))}, antes de esta salida: se muestra como referencia y no cambia la valoración.</p>`;
    h += `<div class="scroll"><table class="cmp"><thead><tr><th>Variable</th><th>Open-Meteo (en ruta)</th><th>AEMET (zonas de la ruta)</th><th>Contraste</th></tr></thead><tbody>
      <tr><td>Viento</td><td class="n">${Math.round(omWs)} kn · F${omF}</td><td class="n">${A.maxF ? 'F' + A.maxF + ' (≥' + SJ.aemet.knOf(A.maxF) + ' kn)' : '—'}</td><td>${A.maxF ? agree(A.maxF, omF) : '—'}</td></tr>
      <tr><td>Estado de la mar</td><td class="n">${r1(omHs)} m · ${esc(SJ.aemet.douglas(omHs))}</td><td class="n">${esc(aHsTerm)}${A.maxHs && !/mar de fondo/.test(aHsTerm) ? ' (~' + r1(A.maxHs) + ' m)' : ''}</td><td>${A.maxHs ? agree(Math.round(A.maxHs * 2), Math.round(omHs * 2)) : '—'}</td></tr>
      <tr><td>Avisos</td><td>—</td><td>${A.aviso ? '<b>Sí</b>' : 'No'}</td><td>${A.aviso ? 'Consulta el aviso completo' : '—'}</td></tr></tbody></table></div>`;
    h += A.zones.map(z => {
      if (z.error) return `<div class="zone"><h3>${esc(z.name)}</h3><p class="err">${esc(z.error)}</p></div>`;
      const rel = z.items.filter(i => i.relevant), rest = z.items.filter(i => !i.relevant);
      const item = i => `<div class="item${i.relevant ? ' rel' : ''}"><b>${esc(i.title)}</b>${i.relevant ? ` <span class="pill" style="background:${LVC[i.lv]}">${esc(['Bien', 'Precaución', 'Peligro', 'No navegar'][i.lv])}</span>` : ''}<p>${esc(i.text)}</p></div>`;
      return `<div class="zone"><h3>${esc(z.name)}</h3><div class="meta">${z.elaborado ? 'Elaborado ' + esc(z.elaborado.replace('T', ' ')) : ''}${z.inicio ? ' · válido ' + esc(z.inicio.replace('T', ' ')) + ' → ' + esc((z.fin || '').replace('T', ' ')) : ''}</div>
        ${rel.map(item).join('')}${rest.length ? `<details><summary>Resto del parte (${rest.length})</summary>${rest.map(item).join('')}</details>` : ''}</div>`;
    }).join('');
    h += '<p class="note">Fuente: © AEMET. Las zonas resaltadas son las que coinciden con tu ruta; el resto se muestra como contexto.</p>';
    box.innerHTML = h;
  }

  function renderLegs(sim) {
    const tr = sim.track, want = new Set([0, tr.length - 1]);
    tr.forEach((p, k) => { if (p.wp >= 0) want.add(k); });
    const step = Math.max(1, Math.ceil(tr.length / 22));
    for (let k = 0; k < tr.length; k += step) want.add(k);
    const rows = [...want].sort((a, b) => a - b).map(k => tr[k]);
    $('legs').tBodies[0].innerHTML = rows.map((p, i) => {
      const c = p.c, last = i === rows.length - 1;
      return `<tr><td data-l="Hora">${esc(fmtDate(p.t))}</td><td data-l="Posición">${esc(geo.fmtPos(p))}</td><td class="n" data-l="Rumbo">${last ? 'Llegada' : Math.round(p.hdg) + '° ' + compass(p.hdg)}</td>
      <td class="n" data-l="Viento">${c.ws != null ? `${compass(c.wd)} ${Math.round(c.ws)}/${Math.round(c.wg ?? c.ws)} kn` : '—'}</td>
      <td class="n" data-l="Olas">${c.hs != null ? `${r1(c.hs)} m${c.tp ? ' · ' + Math.round(c.tp) + ' s' : ''}` : '—'}</td>
      <td class="n" data-l="Velocidad">${last ? '—' : r1(p.sp) + ' kn'}</td><td data-l="Propulsión">${last ? '—' : p.mot ? '<span class="prop mot">Motor</span>' : '<span class="prop sail">Vela</span>'}</td><td class="n" data-l="Milla">${r1(p.nm)}</td>
      <td data-l="Estado"><span class="pill" style="background:${LVC[p.lv]}">${esc(['Bien', 'Precaución', 'Peligro', 'No navegar'][p.lv])}</span></td></tr>`;
    }).join('');
  }

  // Gráfico de viento y olas a lo largo del tiempo de travesía
  const svg = $('profsvg');
  function drawProfile() {
    if (!S || !S.sim) return;
    const sim = S.sim, tr = sim.track, W = svg.clientWidth, H = svg.clientHeight;
    if (!W || !H) return;
    const m = { l: 40, r: 40, t: 14, b: 30 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
    const t0 = sim.dep, t1 = Math.max(sim.arr, t0 + 36e5);
    const X = t => m.l + (t - t0) / (t1 - t0) * iw;
    const wMax = Math.max(10, ...tr.map(p => p.c.wg ?? p.c.ws ?? 0)) * 1.1;
    const hsv = tr.map(p => p.c.hs ?? 0), hMax = Math.max(1, ...hsv) * 1.25;
    const Yw = v => m.t + ih - v / wMax * ih, Yh = v => m.t + ih - v / hMax * ih;
    let out = '';
    for (let k = 0; k < tr.length - 1; k++) {
      const x0 = X(tr[k].t), x1 = X(tr[k + 1].t);
      if (tr[k].items.some(i => i.k === 'noche')) out += `<rect x="${x0}" y="${m.t}" width="${Math.max(0.5, x1 - x0)}" height="${ih}" fill="var(--night)"/>`;
      out += `<rect x="${x0}" y="${m.t + ih + 2}" width="${Math.max(0.5, x1 - x0 + 0.5)}" height="5" fill="${LVC[tr[k].lv]}"/>`;
    }
    const lim = risk.limits(S.boat);
    [[lim.wc, 'var(--l1)'], [lim.wd, 'var(--l2)']].forEach(([v, col]) => { if (v < wMax) out += `<line x1="${m.l}" x2="${m.l + iw}" y1="${Yw(v)}" y2="${Yw(v)}" stroke="${col}" stroke-dasharray="3 5"/>`; });
    if (tr.some(p => p.c.hs != null)) {
      out += `<path d="M${X(tr[0].t)},${Yh(0)} ${tr.map(p => `L${X(p.t)},${Yh(p.c.hs ?? 0)}`).join(' ')} L${X(tr[tr.length - 1].t)},${Yh(0)} Z" fill="color-mix(in srgb,#2a9fd6 30%,transparent)" stroke="#2a9fd6" stroke-width="1.5"/>`;
    }
    const line = f => tr.filter(p => f(p) != null).map((p, i) => `${i ? 'L' : 'M'}${X(p.t)},${Yw(f(p))}`).join(' ');
    out += `<path d="${line(p => p.c.wg)}" fill="none" stroke="var(--sea2)" stroke-width="1.5" stroke-dasharray="4 4"/>`;
    out += `<path d="${line(p => p.c.ws)}" fill="none" stroke="var(--sea2)" stroke-width="3"/>`;
    const wStep = wMax > 40 ? 10 : 5;
    for (let v = 0; v <= wMax; v += wStep) out += `<text x="${m.l - 6}" y="${Yw(v) + 4}" text-anchor="end">${v}</text>`;
    const hStep = hMax > 4 ? 1 : 0.5;
    for (let v = 0; v <= hMax; v += hStep) out += `<text x="${m.l + iw + 6}" y="${Yh(v) + 4}">${r1(v)}</text>`;
    out += `<text x="${m.l - 6}" y="${m.t - 2}" text-anchor="end">kn</text><text x="${m.l + iw + 6}" y="${m.t - 2}">m</text>`;
    const hours = (t1 - t0) / 36e5, maxTicks = Math.max(2, Math.floor(iw / (W < 520 ? 80 : 90)));
    const st = [1, 2, 3, 6, 12, 24, 48].find(s => hours / s <= maxTicks) || 48;
    const first = Math.ceil(t0 / (st * 36e5)) * st * 36e5;
    const tf = new Intl.DateTimeFormat('es-ES', st >= 6 ? { weekday: 'short', hour: '2-digit' } : { hour: '2-digit', minute: '2-digit' });
    for (let t = first; t <= t1; t += st * 36e5) out += `<line x1="${X(t)}" x2="${X(t)}" y1="${m.t + ih}" y2="${m.t + ih + 9}" stroke="var(--mute)"/><text x="${X(t)}" y="${H - 4}" text-anchor="middle">${esc(tf.format(new Date(t)))}</text>`;
    out += `<line x1="${m.l}" x2="${m.l + iw}" y1="${m.t + ih}" y2="${m.t + ih}" stroke="var(--line)"/>`;
    svg.innerHTML = out;
  }
  const profRO = new ResizeObserver(drawProfile); profRO.observe(svg);

  function attachDepth(sim, chk) {
    sim.depth = chk;
    // Marea a la hora de paso: agua extra sobre la bajamar (la batimetría se toma referida a la bajamar)
    const minD = S.boat.draft + S.boat.margin;
    for (const h of chk.hits) {
      const near = h.approach ? null : sim.track.reduce((b, p) => (geo.dist(p, h) < geo.dist(b, h) ? p : b), sim.track[0]);
      const t = near ? near.t : (geo.dist(h, S.O) < geo.dist(h, S.D) ? sim.dep : sim.arr);
      h.tide = SJ.tide.credit(S, h.lat, h.lon, t);
      if (h.tide != null && h.z < 0 && !h.approach && h.lv >= 2 && -h.z + h.tide >= minD) { h.lv = 1; h.tideOnly = true; }
    }
    const lv = chk.hits.reduce((m, h) => Math.max(m, h.lv), 0);
    if (lv > sim.maxLv) sim.maxLv = lv;
    sim.score += chk.hits.filter(h => h.lv).length * 50;
  }
  // Marea en la salida y la llegada (sube el nivel del aviso y penaliza la ventana si llegas en bajamar)
  function applyTide(sim) {
    if (sim.tideDone) return sim;
    sim.tideDone = true;
    sim.tide = SJ.tide.assess(S, sim);
    if (sim.tide && sim.tide.lv) { sim.maxLv = Math.max(sim.maxLv, sim.tide.lv); sim.score *= 1.08; }
    // Combustible: hace falta el consumo estimado más un tercio de reserva
    const b = S.boat;
    if (b.tank > 0 && sim.fuel > 0) {
      const need = sim.fuel * 4 / 3;
      const lv = sim.fuel > b.tank ? 3 : need > b.tank ? 2 : 0;
      if (lv) {
        sim.fuelItem = { k: 'combustible', lv, t0: sim.dep, t1: sim.arr, pos: S.D,
          txt: `Consumo estimado ${Math.round(sim.fuel)} L (${r1(sim.motorH)} h de motor a ${r1(b.fuel)} L/h) ${lv === 3 ? 'supera' : 'con un tercio de reserva supera'} tu depósito de ${Math.round(b.tank)} L` };
        sim.maxLv = Math.max(sim.maxLv, lv);
      }
    }
    return sim;
  }
  function renderTides(sim) {
    const T = S.tide, box = $('tides');
    if (!T) { box.innerHTML = '<p class="note">Sin datos de marea para esta zona.</p>'; return; }
    if (!T.O.active && !T.D.active) {
      box.innerHTML = `<p class="note">En ${esc(S.O.name)} y ${esc(S.D.name)} la marea prevista es de menos de ${r1(SJ.tide.MIN_RANGE)} m: no influye en la navegación.</p>`; return;
    }
    const tf = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const block = (P, when, label) => {
      if (!P.active) return `<div class="zone"><h3>${esc(P.name)}</h3><p class="note">${P.nodata ? 'Sin datos de marea.' : 'Marea inferior a ' + r1(SJ.tide.MIN_RANGE) + ' m.'}</p></div>`;
      const a = when - 9 * 36e5, b = when + 15 * 36e5;
      const ext = P.ext.filter(e => e.t >= a && e.t <= b);
      // Curva de 24 h alrededor del momento de salida o llegada
      const W = 320, H = 70, pad = 4, hs = [], ts = [];
      for (let t = a; t <= b; t += 18e5) { const v = SJ.tide.heightAt(P, t); if (v != null) { hs.push(v); ts.push(t); } }
      const lo = Math.min(...hs), hi = Math.max(...hs), sp = Math.max(0.1, hi - lo);
      const X = t => pad + (t - a) / (b - a) * (W - 2 * pad), Y = v => pad + (hi - v) / sp * (H - 2 * pad);
      const path = ts.map((t, i) => `${i ? 'L' : 'M'}${X(t).toFixed(1)},${Y(hs[i]).toFixed(1)}`).join(' ');
      const st = SJ.tide.stage(P, when);
      const curve = hs.length > 2 ? `<svg class="tidesvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Curva de marea en ${esc(P.name)}">
        <path d="${path} L${X(ts[ts.length - 1])},${H} L${X(ts[0])},${H} Z" fill="color-mix(in srgb,#2a9fd6 25%,transparent)" stroke="#2a9fd6" stroke-width="1.5"/>
        <line x1="${X(when)}" x2="${X(when)}" y1="0" y2="${H}" stroke="var(--flag)" stroke-width="2"/></svg>` : '';
      return `<div class="zone"><h3>${esc(P.name)} · ${label} ${esc(fmtDate(when))}</h3>
        <p class="meta">${st.h != null ? `Al ${label.toLowerCase()}: ${r1(st.h)} m sobre el nivel medio, marea ${st.rising ? 'subiendo' : 'bajando'} · carrera ${r1(st.cycle)} m` : ''}</p>${curve}
        <table class="cmp"><tbody>${ext.map(e => `<tr><td>${e.type === 'HW' ? 'Pleamar' : 'Bajamar'}</td><td class="n">${esc(tf.format(new Date(e.t)))}</td><td class="n">${r1(e.h)} m</td></tr>`).join('')}</tbody></table></div>`;
    };
    box.innerHTML = block(T.O, sim.dep, 'Salida') + block(T.D, sim.arr, 'Llegada') +
      '<p class="note">Fuente: Open-Meteo Marine (marea más efecto del tiempo, sobre el nivel medio). Modelo de mar abierto de unos 8 km: en rías y estuarios la carrera real suele ser mayor. Confirma con el anuario de mareas de Puertos del Estado o del IHM.</p>';
  }

  function show(sim) {
    applyTide(sim);
    S.sim = sim;
    if (S.G.bathy && !sim.depth && !sim.checking) {
      sim.checking = true;
      SJ.bathy.checkRoute(S, sim).then(c => { attachDepth(sim, c); if (S.sim === sim) show(sim); }).catch(() => { sim.checking = false; });
    }
    $('pdf').disabled = false; if (typeof renderRole === 'function') renderRole();
    renderVerdict(sim); renderWins(sim); renderHazards(sim); renderAemet(sim); renderTides(sim); renderLegs(sim); drawMap(sim); drawProfile();
  }

  // Ruta óptima desde S.s con comprobación de fondo: si toca bajos, los bloquea y recalcula (hasta 5 veces)
  async function planRoute(dep, onStatus) {
    let sim = router.trip(S, dep);
    if (!sim || !S.G.bathy) return sim;
    for (let k = 0; k < 5; k++) {
      onStatus('Comprobando el fondo a lo largo de la ruta…');
      const chk = await SJ.bathy.checkRoute(S, sim);
      const open = chk.hits.filter(h => !h.approach);
      if (!open.length || k === 4) { attachDepth(sim, chk); break; }
      SJ.bathy.blockHits(S.G, open);
      const again = router.trip(S, dep);
      if (!again) { attachDepth(sim, chk); break; }
      sim = again;
    }
    return sim;
  }

  // ---------- En navegación: cuaderno de bitácora (con fotos) y nueva ruta desde la posición actual ----------
  // Las anotaciones (texto) van en localStorage; las fotos, reducidas, en IndexedDB.
  const LOGKEY = 'sj-log';
  const shared = () => SJ.share.enabled() ? SJ.share.state() : null;
  const tripKey = () => { const sh = shared(); return sh ? 'share:' + sh.code : S && S.home ? `${S.home.O.name} → ${S.home.D.name}` : (localStorage.getItem('sj-lasttrip') || 'Cuaderno'); };
  function loadLogs() { try { return JSON.parse(localStorage.getItem(LOGKEY) || '{}'); } catch (e) { return {}; } }
  const tripLabel = () => { const sh = shared(); return sh ? (S && S.home ? `${S.home.O.name} → ${S.home.D.name}` : 'travesía compartida') + ' · ' + SJ.share.fmtCode(sh.code) : tripKey(); };
  function getLog() { return loadLogs()[tripKey()] || []; }
  function saveLog(list) {
    const all = loadLogs(); all[tripKey()] = list;
    try { localStorage.setItem(LOGKEY, JSON.stringify(all)); } catch (e) { /* lleno */ }
  }
  const photos = (() => {
    let dbp;
    const open = () => dbp || (dbp = new Promise((res, rej) => {
      const r = indexedDB.open('safe-journey', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('photos');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
    const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('photos', mode), q = fn(t.objectStore('photos')); t.oncomplete = () => res(q.result); t.onerror = () => rej(t.error); }); };
    return { put: (k, v) => tx('readwrite', st => st.put(v, k)), get: k => tx('readonly', st => st.get(k)), del: k => tx('readwrite', st => st.delete(k)) };
  })();
  const urls = new Map(); // id de foto → URL para mostrarla
  async function photoURL(id) {
    if (urls.has(id)) return urls.get(id);
    const blob = await photos.get(id).catch(() => null);
    const u = blob ? URL.createObjectURL(blob) : null; urls.set(id, u); return u;
  }
  // Reduce la foto (máx. 1600 px, JPEG 80 %) para no llenar el móvil
  async function shrink(file) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
    if (!bmp) return file;
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise(r => c.toBlob(bl => r(bl || file), 'image/jpeg', 0.8));
  }
  // Punto del plan más cercano a p (proyección sobre cada tramo): distancia, milla y hora prevista en ese punto
  function projOnTrack(tr, p) {
    const kx = Math.cos(geo.rad(p.lat)) * 60, ky = 60;
    let best = null;
    for (let k = 0; k < tr.length - 1; k++) {
      const a = tr[k], b = tr[k + 1];
      const ax = (a.lon - p.lon) * kx, ay = (a.lat - p.lat) * ky, dx = (b.lon - a.lon) * kx, dy = (b.lat - a.lat) * ky, L2 = dx * dx + dy * dy;
      const u = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
      const d = Math.hypot(ax + u * dx, ay + u * dy);
      if (!best || d < best.d) best = { d, nm: a.nm + u * (b.nm - a.nm), t: a.t + u * (b.t - a.t) };
    }
    return best;
  }
  const fmtDelta = ms => { if (ms == null) return '—'; const m = Math.round(Math.abs(ms) / 6e4); return m < 10 ? 'según el plan' : `${fmtDur(m / 60)} ${ms > 0 ? 'de retraso' : 'de adelanto'}`; };

  // Anota una posición (con nota y foto opcionales) y, si se puede, recalcula la ruta desde ahí.
  async function underway(pos, note, opt = {}) {
    const now = Date.now(), log = getLog(), prev = log[log.length - 1];
    const sh = shared();
    const e = { id: now.toString(36) + Math.random().toString(36).slice(2, 6), t: now, lat: pos.lat, lon: pos.lon, note: note || '' };
    if (opt.photo) e.photo = opt.photo;
    if (sh) { e.author = sh.author; e.pending = true; }
    if (prev && now - prev.t > 5 * 6e4) { const h = (now - prev.t) / 36e5; e.sog = geo.dist(prev, pos) / h; e.cog = geo.bearing(prev, pos); }
    const finish = msg => { log.push(e); saveLog(log); renderLog(); if (S && S.sim) drawMap(S.sim); if (sh) { renderShare(); syncShare(); } return msg; };
    const when = `Anotado a las ${esc(fmtHour(now))} en ${esc(geo.fmtPos(pos))}${e.photo ? ' con foto' : ''}`;
    // Sin ruta calculada (p. ej. app abierta sin cobertura): se anota igual
    if (!S || !S.formSim) return finish(when + '. No hay ruta calculada: cuando tengas cobertura, traza la travesía para comparar con el plan.');
    const plan = S.sim, D = S.home.D, pr = projOnTrack(plan.track, pos);
    Object.assign(e, { dist: geo.dist(pos, D), xte: pr.d, delta: now - pr.t });
    if (e.dist < 0.5) { e.arrived = true; return finish(`${when}: <b>has llegado a ${esc(D.name)}</b>. ¡Buena travesía!`); }
    const head = `${when}: ${r1(e.dist)} mn a ${esc(D.name)}, ${r1(e.xte)} mn ${e.xte < 0.3 ? 'sobre' : 'fuera de'} la ruta prevista, ${esc(fmtDelta(e.delta))}` +
      (e.sog != null ? `. Desde la anotación anterior: ${r1(e.sog)} kn al ${Math.round(e.cog)}° (${compass(e.cog)})` : '') + '.';
    if (opt.recalc === false || isCrew()) return finish(head);
    if (!navigator.onLine) return finish(head + ' Sin conexión: no puedo recalcular la ruta. Vuelve a anotar cuando tengas cobertura.');
    const G = S.G, b = G.b;
    if (pos.lat < b.latMin || pos.lat > b.latMax || pos.lon < b.lonMin || pos.lon > b.lonMax)
      return finish(head + ' Estás fuera de la zona de cálculo de esta travesía: para una ruta nueva, pon tu posición como origen en el formulario (botón «Mapa»).');
    const sn = router.nearestSea(G, pos);
    if (sn.idx < 0 || sn.nm > Math.max(3 * G.cell, 3)) return finish(head + ' Según la costa y el fondo que conozco esa posición no es navegable: revisa las coordenadas.');
    let F = S.F;
    if (now - F.fetched > 3 * 36e5 && S.fargs) F = await meteo.field(G.b, S.fargs.nx, S.fargs.ny, S.fargs.days).catch(() => S.F);
    if (now > F.tEnd - 6 * 36e5) return finish(head + ' El pronóstico no llega más allá: no puedo recalcular.');
    const O = { name: 'Posición ' + fmtHour(now), lat: pos.lat, lon: pos.lon };
    S = { ...S, O, F, s: sn.idx, cache: new Map(), underway: true, wins: [], best: null, directSim: null,
      tide: S.tide ? { O: { name: O.name, active: false }, D: S.tide.D } : null };
    const sim = await planRoute(now, () => {});
    if (!sim) return finish(head + ' No encuentro un paso por mar desde ahí hasta el destino.');
    sim.underway = true;
    S.directSim = router.direct(S, now);
    S.sim = sim; show(sim);
    e.eta = sim.arr; e.lv = finalLv(sim); e.nmLeft = sim.nm;
    const msg = head + `<br><b>Nueva ruta:</b> ${r1(sim.nm)} mn, llegada estimada ${esc(fmtDate(sim.arr))}` +
      (plan.arr ? ` (el plan anterior decía ${esc(fmtDate(plan.arr))})` : '') + `. ${VERD[e.lv]}.` +
      (sim.motorH > 0.1 && S.boat.type === 'vela' ? ` A motor ${esc(fmtDur(sim.motorH))} (unos ${Math.round(sim.fuel)} L).` : '') + ' La he dibujado en el mapa.';
    const top = aggregate(sim).filter(a => a.lv >= 1).slice(0, 3);
    return finish(msg + (top.length ? '<ul>' + top.map(a => `<li><b>${esc(risk.TITLE[a.k])}</b>: ${esc(a.txt)}</li>`).join('') + '</ul>' : ''));
  }

  function renderLog() {
    const log = getLog(), box = $('logbook');
    if (!box) return;
    $('logtrip').textContent = '· ' + tripLabel();
    if (!log.length) { box.innerHTML = '<p class="note">Sin anotaciones todavía. Usa el formulario de arriba, escribe tu posición en el chat o escribe «0» para usar el GPS.</p>'; return; }
    const fd = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const sh = shared();
    const row = e => `<tr data-id="${esc(e.id || e.t)}"><td data-l="Hora">${esc(fd.format(new Date(e.t)))}${e.author ? `<br><b class="lauthor">${esc(e.author)}</b>` : ''}${e.pending ? ' <span class="lpend" title="Se subirá cuando haya conexión">⏳</span>' : ''}</td><td data-l="Posición">${esc(geo.fmtPos(e))}</td>
        <td class="n" data-l="A destino">${e.arrived ? 'Llegada' : e.dist != null ? r1(e.dist) + ' mn' : '—'}</td><td class="n" data-l="Desvío">${e.xte != null ? r1(e.xte) + ' mn' : '—'}</td>
        <td data-l="Respecto al plan">${esc(fmtDelta(e.delta))}</td><td class="n" data-l="Vel. / rumbo">${e.sog != null ? `${r1(e.sog)} kn · ${Math.round(e.cog)}°` : '—'}</td>
        <td data-l="Llegada estimada">${e.eta ? esc(fd.format(new Date(e.eta))) : '—'}${e.lv != null ? ` <span class="pill" style="background:${LVC[e.lv]}">${esc(['Bien', 'Precaución', 'Peligro', 'No navegar'][e.lv])}</span>` : ''}</td>
        <td data-l="Nota" class="lnote">${esc(e.note)}${e.photo || e.rphoto ? `<a class="lthumb" data-photo="${esc(e.photo || '')}" data-rphoto="${esc(e.rphoto || '')}" target="_blank" rel="noopener"><img alt="Foto de la anotación"></a>` : ''}</td>
        <td class="ldel">${!sh || !e.author || e.author === sh.author ? `<button type="button" class="link" data-del="${esc(e.id || e.t)}" aria-label="Borrar anotación">Borrar</button>` : ''}</td></tr>`;
    box.innerHTML = `<div class="scroll"><table class="cmp logt stack"><thead><tr><th>Hora</th><th>Posición</th><th>A destino</th><th>Desvío</th><th>Respecto al plan</th><th>Vel. / rumbo real</th><th>Llegada estimada</th><th>Nota / foto</th><th></th></tr></thead><tbody>${
      log.filter(e => !e.delPending).reverse().map(row).join('')}</tbody></table></div><div class="logbtns"><button type="button" id="logcsv">Exportar CSV</button><button type="button" id="logclear" class="link">Borrar cuaderno</button></div>`;
    // Miniaturas de las fotos
    box.querySelectorAll('.lthumb').forEach(async a => {
      const u = (a.dataset.photo && await photoURL(a.dataset.photo)) || (a.dataset.rphoto && SJ.share.photoURL(a.dataset.rphoto));
      if (u) { a.href = u; a.querySelector('img').src = u; } else a.remove();
    });
    box.querySelectorAll('[data-del]').forEach(btn => btn.addEventListener('click', () => {
      const id = btn.dataset.del, list = getLog(), e = list.find(x => String(x.id || x.t) === id);
      if (!e) return;
      if (btn.dataset.sure !== '1') { btn.dataset.sure = '1'; btn.textContent = '¿Seguro?'; setTimeout(() => { btn.dataset.sure = ''; btn.textContent = 'Borrar'; }, 4000); return; }
      // En una travesía compartida ya subida, se marca para borrarla también en el servidor
      if (sh && !e.pending) { e.delPending = true; saveLog(list); syncShare(); }
      else saveLog(list.filter(x => x !== e));
      if (e.photo) photos.del(e.photo).catch(() => {});
      renderLog(); if (S && S.sim) drawMap(S.sim);
    }));
    $('logcsv').addEventListener('click', () => {
      const rows = [['hora_utc', 'lat', 'lon', 'mn_a_destino', 'desvio_mn', 'respecto_plan', 'vel_kn', 'rumbo', 'llegada_estimada_utc', 'nota', 'foto']].concat(log.map(e =>
        [new Date(e.t).toISOString(), e.lat.toFixed(5), e.lon.toFixed(5), e.dist != null ? r1(e.dist) : '', e.xte != null ? r1(e.xte) : '', fmtDelta(e.delta), e.sog != null ? r1(e.sog) : '', e.cog != null ? Math.round(e.cog) : '', e.eta ? new Date(e.eta).toISOString() : '', e.note, e.photo ? 'sí' : '']));
      const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
      a.download = `bitacora-${tripLabel().replace(/[^\w]+/g, '-')}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    });
    $('logclear').hidden = !!sh; // en una travesía compartida cada uno borra solo lo suyo
    $('logclear').addEventListener('click', e => {
      const btn = e.currentTarget;
      if (btn.dataset.sure !== '1') { btn.dataset.sure = '1'; btn.textContent = 'Pulsa otra vez para borrar todo'; setTimeout(() => { btn.dataset.sure = ''; btn.textContent = 'Borrar cuaderno'; }, 4000); return; }
      getLog().forEach(x => { if (x.photo) photos.del(x.photo).catch(() => {}); });
      saveLog([]); renderLog(); if (S && S.sim) drawMap(S.sim);
    });
  }

  // ---------- Travesía compartida (Supabase): varias personas, un mismo cuaderno ----------
  const EXTRA = ['dist', 'xte', 'delta', 'sog', 'cog', 'eta', 'lv', 'nmLeft', 'arrived'];
  let syncing = false, lastSync = null, syncErr = '';
  async function syncShare() {
    const sh = shared();
    if (!sh || syncing || !navigator.onLine) return;
    syncing = true; syncErr = '';
    try {
      // Subir lo pendiente (primero la foto, luego la anotación) y los borrados propios
      for (const e of getLog()) {
        if (e.delPending) { await SJ.share.del(sh.code, e.id, sh.author); saveLog(getLog().filter(x => x.id !== e.id)); continue; }
        if (!e.pending) continue;
        if (e.photo && !e.rphoto) {
          const blob = await photos.get(e.photo).catch(() => null);
          if (blob) e.rphoto = await SJ.share.uploadPhoto(sh.code, e.id, blob);
        }
        const extra = {}; EXTRA.forEach(k => { if (e[k] != null) extra[k] = e[k]; });
        await SJ.share.putEntry(sh.code, { id: e.id, author: e.author || sh.author, t: new Date(e.t).toISOString(), lat: e.lat, lon: e.lon, note: e.note || '', photo: e.rphoto || null, extra });
        const list = getLog(), x = list.find(y => y.id === e.id);
        if (x) { x.pending = false; x.rphoto = e.rphoto; saveLog(list); }
      }
      // Bajar lo nuevo de los demás
      const rows = await SJ.share.pull(sh.code, sh.since);
      if (rows && rows.length) {
        const list = getLog();
        for (const r of rows) {
          const k = list.findIndex(y => y.id === r.id);
          if (r.deleted) { if (k >= 0) { if (list[k].photo) photos.del(list[k].photo).catch(() => {}); list.splice(k, 1); } continue; }
          if (k >= 0) { list[k].pending = false; list[k].rphoto = r.photo || list[k].rphoto; continue; }
          list.push({ id: r.id, t: Date.parse(r.t), lat: r.lat, lon: r.lon, note: r.note, author: r.author, rphoto: r.photo, ...r.extra });
        }
        list.sort((a, b) => a.t - b.t); saveLog(list);
        const cur = shared(); if (cur && cur.code === sh.code) SJ.share.setState({ ...cur, since: rows[rows.length - 1].updated_at });
      }
      lastSync = Date.now();
    } catch (err) { console.warn('Sincronización', err); syncErr = err.message; }
    finally { syncing = false; renderLog(); renderShare(); if (S && S.sim) drawMap(S.sim); }
  }
  setInterval(() => { if (document.visibilityState === 'visible') syncShare(); }, 30000);
  window.addEventListener('online', () => syncShare());
  window.addEventListener('offline', () => renderShare());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncShare(); });

  // Datos de la travesía que reciben los que se unen: puertos, salida y barco
  function tripData() {
    const boat = { name: $('boat').value || '', bmotor: $('bmotor').checked }; BOATF.forEach(f => { boat[f] = $(f).value; });
    const H = S.homeS || S;
    return { captain: localStorage.getItem('sj-me') || '', from: { name: H.O.name, lat: H.O.lat, lon: H.O.lon }, to: { name: H.D.name, lat: H.D.lat, lon: H.D.lon }, dep: H.formSim.dep, boat, v: 1 };
  }
  function applyTrip(d) {
    picked.O = d.from; picked.D = d.to; $('from').value = d.from.name; $('to').value = d.to.name;
    if (d.dep) { const t = new Date(d.dep); $('dep').value = new Date(t.getTime() - t.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); }
    if (d.boat) { BOATF.forEach(f => { if (d.boat[f] != null) $(f).value = d.boat[f]; }); $('bmotor').checked = !!d.boat.bmotor; $('boat').value = ''; syncType(); }
  }
  async function loadQR() {
    if (window.qrcode) return true;
    await new Promise(res => { const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js'; sc.onload = res; sc.onerror = res; document.head.append(sc); });
    return !!window.qrcode;
  }
  async function createTrip(n, msgEl) {
    if (!S || !S.formSim) { msgEl.textContent = 'Primero traza la ruta de la travesía.'; return false; }
    msgEl.textContent = 'Creando la travesía compartida…';
    try {
      const before = getLog();               // lo ya anotado pasa al cuaderno compartido
      await SJ.share.create(tripData(), n);
      if (before.length) saveLog(before.map(e => ({ ...e, author: e.author || n, pending: true })));
      msgEl.textContent = '';
      renderShare(); renderLog(); renderRole(); syncShare();
      return true;
    } catch (err) { msgEl.textContent = 'No se pudo crear: ' + err.message; return false; }
  }
  async function joinTrip(code, n, msgEl) {
    msgEl.textContent = 'Buscando la travesía…';
    try {
      const { data } = await SJ.share.join(code, n);
      SJ.share.setState({ ...SJ.share.state(), captain: data.captain || '' });
      if (location.search) history.replaceState(null, '', location.pathname);
      msgEl.textContent = '';
      closeWelcome(); applyTrip(data); renderShare(); renderLog(); renderRole();
      $('logsec').scrollIntoView({ behavior: 'smooth' });
      await analyze(); syncShare();
      return true;
    } catch (err) { msgEl.textContent = err.message; return false; }
  }

  // ---------- Bienvenida: ¿capitán o tripulante? ----------
  const ROLE = 'sj-role';
  const role = () => localStorage.getItem(ROLE);
  // Tripulante: solo ve la travesía del capitán (mapa, datos, consultas y cuaderno); no puede cambiar la ruta.
  function isCrew() { return SJ.share.enabled() && role() === 'tripulante'; }
  function renderCrew() {
    const crew = isCrew(), sh = shared();
    document.body.classList.toggle('crew', crew);
    if (!crew) return;
    const hi = document.querySelector('#log .msg.bot');
    if (hi && /y si salgo/.test(hi.textContent)) hi.textContent = 'Pregúntame por el viento, las olas, tormentas o niebla, los peligros o la hora de llegada. Escribe 0 para anotar tu posición en el cuaderno.';
    const ci = $('crewinfo');
    if (!sh) {
      ci.innerHTML = `<h2>Sin travesía</h2><p class="small">Únete a la travesía de tu capitán con su QR o su código.</p><button type="button" class="primary" id="crewjoin">📷 Unirme a una travesía</button>`;
      $('crewjoin').addEventListener('click', () => welcome('tripulante'));
      return;
    }
    const dep = $('dep').value ? fmtDate(new Date($('dep').value).getTime()) : '—';
    ci.innerHTML = `<h2>Travesía de ${esc(sh.captain || 'tu capitán')}</h2>
      <p class="crewroute"><b>${esc($('from').value || '—')}</b> → <b>${esc($('to').value || '—')}</b></p>
      <p class="small">Salida prevista: ${esc(dep)}${$('boat').value ? ' · ' + esc($('boat').value) : ''}<br>Código ${esc(SJ.share.fmtCode(sh.code))} · La ruta la prepara el capitán: tú puedes consultarla, preguntar en el chat y anotar en el cuaderno.</p>`;
  }
  const inviteCode = () => SJ.share.normCode(new URLSearchParams(location.search).get('t'));
  function renderRole() {
    renderCrew();
    const b = $('rolebtn'), r = role(), me = localStorage.getItem('sj-me') || '';
    b.hidden = !SJ.share.enabled() || !r;
    b.innerHTML = `${r === 'capitan' ? '⚓ Capitán' : '🧭 Tripulante'}${me ? ' · ' + esc(me) : ''}`;
    b.title = 'Cambiar de rol o de nombre';
    $('sharebtn').hidden = !(SJ.share.enabled() && r === 'capitan' && !shared() && S && S.formSim);
  }
  function closeWelcome() { $('welcome').hidden = true; document.body.classList.remove('modal'); }
  function welcome(step) {
    const w = $('welcome'), c = $('wcard'), me = localStorage.getItem('sj-me') || '';
    w.hidden = false; document.body.classList.add('modal');
    const nameField = `<label for="wname">Tu nombre</label><input id="wname" maxlength="40" value="${esc(me)}" placeholder="Cómo te verá el resto del barco" autocomplete="given-name">`;
    const getName = () => { const n = $('wname').value.trim(); if (!n) { $('wmsg').textContent = 'Escribe tu nombre.'; $('wname').focus(); return null; } localStorage.setItem('sj-me', n); return n; };
    if (step === 'capitan') {
      c.innerHTML = `<img src="assets/logo.svg" alt="" width="56" height="56"><p class="wtitle" id="wtitle">⚓ Capitán</p>
        <p class="small">Prepara la travesía: puertos, salida y barco. Cuando tengas la ruta, pulsa <b>«Compartir con la tripulación»</b> y te daré un código y un QR para los demás.</p>
        ${nameField}<button type="button" id="wgo" class="primary">Preparar la travesía</button>
        <button type="button" class="link" id="wback">← Volver</button><p id="wmsg" class="err" role="status"></p>`;
      $('wgo').addEventListener('click', () => {
        if (!getName()) return;
        if (role() === 'tripulante' && shared()) { SJ.share.leave(); renderLog(); }   // un tripulante que pasa a capitán deja la travesía del otro
        localStorage.setItem(ROLE, 'capitan'); closeWelcome();
        if (!shared()) {   // travesía nueva: sin puertos de antes
          $('from').value = ''; $('to').value = ''; picked.O = picked.D = null;
          const d = new Date(Date.now() + 36e5); d.setMinutes(0, 0, 0);
          $('dep').value = new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
          saveForm();
          status('Escribe el puerto de salida y el de destino (o elígelos en el mapa) y pulsa «Calcular».');
        }
        renderRole(); renderShare();
        $('from').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('from').focus();
      });
    } else if (step === 'tripulante') {
      const sh = shared();
      c.innerHTML = `<img src="assets/logo.svg" alt="" width="56" height="56"><p class="wtitle" id="wtitle">🧭 Tripulante</p>
        <p class="small">Únete a la travesía de tu capitán: escanea su QR o escribe el código que te ha pasado.</p>
        ${nameField}
        <button type="button" id="wscan" class="primary">📷 Escanear el QR</button>
        <p class="small wor">o escribe el código</p>
        <div class="row"><input id="wcode" placeholder="7K4Q-2M9P-XC" autocapitalize="characters" spellcheck="false" value="${esc(inviteCode() ? SJ.share.fmtCode(inviteCode()) : '')}"><button type="button" id="wjoin">Unirme</button></div>
        ${sh ? `<p class="small">Ahora estás en la travesía ${esc(SJ.share.fmtCode(sh.code))}. <a href="#" id="wstay">Seguir en ella</a></p>` : ''}
        <button type="button" class="link" id="wback">← Volver</button><p id="wmsg" class="err" role="status" aria-live="polite"></p>`;
      const go = code => { const n = getName(); if (!n) return; localStorage.setItem(ROLE, 'tripulante'); renderRole(); joinTrip(code, n, $('wmsg')); };
      $('wjoin').addEventListener('click', () => go($('wcode').value));
      $('wcode').addEventListener('keydown', e => { if (e.key === 'Enter') go($('wcode').value); });
      $('wscan').addEventListener('click', () => { if (getName()) scanQR(code => { $('wcode').value = SJ.share.fmtCode(code); go(code); }); });
      if (sh) $('wstay').addEventListener('click', e => { e.preventDefault(); localStorage.setItem(ROLE, 'tripulante'); closeWelcome(); renderRole(); });
      if (inviteCode() && !me) $('wname').focus();
    } else {
      c.innerHTML = `<img src="assets/logo.svg" alt="" width="64" height="64"><p class="wtitle" id="wtitle">Bienvenido a bordo</p>
        <p class="small">¿Cómo vas a usar Safe Journey en esta travesía?</p>
        <button type="button" class="wrole" id="wcap"><b>⚓ Soy el capitán</b><span>Preparo la ruta y la comparto con la tripulación${role() === 'tripulante' && shared() ? ` (sales de la travesía ${esc(SJ.share.fmtCode(shared().code))})` : ''}</span></button>
        <button type="button" class="wrole" id="wcrew"><b>🧭 Soy tripulante</b><span>Me uno con el código o el QR del capitán</span></button>
        ${role() ? '<button type="button" class="link" id="wclose">Cerrar</button>' : ''}`;
      $('wcap').addEventListener('click', () => welcome('capitan'));
      $('wcrew').addEventListener('click', () => welcome('tripulante'));
      if (role()) $('wclose').addEventListener('click', closeWelcome);
    }
    const back = $('wback'); if (back) back.addEventListener('click', () => welcome());
  }

  // ---------- Lector de QR (cámara del móvil) ----------
  let scanStop = null;
  async function scanQR(onCode) {
    const box = $('scanner'), video = $('scanvideo'), msg = $('scanmsg');
    box.hidden = false; msg.textContent = 'Abriendo la cámara…';
    let stream, timer, done = false;
    const stop = () => { done = true; clearTimeout(timer); if (stream) stream.getTracks().forEach(t => t.stop()); video.srcObject = null; box.hidden = true; scanStop = null; };
    scanStop = stop;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      video.srcObject = stream; await video.play();
    } catch (e) { msg.textContent = 'No se pudo abrir la cámara. Da permiso a la cámara o escribe el código a mano.'; return; }
    let detect;
    if ('BarcodeDetector' in window) {
      try { const bd = new window.BarcodeDetector({ formats: ['qr_code'] }); detect = async () => { const r = await bd.detect(video); return r[0] && r[0].rawValue; }; } catch (e) { /* sin soporte de QR */ }
    }
    if (!detect) {
      if (!window.jsQR) await new Promise(res => { const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js'; sc.onload = res; sc.onerror = res; document.head.append(sc); });
      if (!window.jsQR) { msg.textContent = 'No se pudo cargar el lector de QR. Escribe el código a mano.'; return; }
      const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
      detect = async () => {
        const w = video.videoWidth, h = video.videoHeight; if (!w) return null;
        const k = Math.min(1, 640 / Math.max(w, h)); cv.width = w * k; cv.height = h * k;
        cx.drawImage(video, 0, 0, cv.width, cv.height);
        const r = window.jsQR(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: 'dontInvert' });
        return r && r.data;
      };
    }
    msg.textContent = 'Buscando el código…';
    const tick = async () => {
      if (done) return;
      let raw = null; try { raw = await detect(); } catch (e) { /* fotograma sin leer */ }
      if (raw) {
        let code = '';
        try { code = SJ.share.normCode(new URL(raw).searchParams.get('t')); } catch (e) { code = SJ.share.normCode(raw); }
        if (SJ.share.validCode(code)) { stop(); onCode(code); return; }
        msg.textContent = 'Ese QR no es de una travesía de Safe Journey.';
      }
      timer = setTimeout(tick, 250);
    };
    tick();
  }
  $('scanclose').addEventListener('click', () => scanStop && scanStop());
  $('rolebtn').addEventListener('click', () => welcome());
  $('sharebtn').addEventListener('click', async () => {
    const n = localStorage.getItem('sj-me') || 'Capitán';
    const b = $('sharebtn'); b.disabled = true;
    const ok = await createTrip(n, $('status'));
    b.disabled = false;
    if (ok) $('sharebox').scrollIntoView({ behavior: 'smooth' });
  });

  function renderShare() {
    const box = $('sharebox');
    if (!SJ.share.enabled()) { box.hidden = true; return; }
    box.hidden = false;
    const sh = shared(), me = localStorage.getItem('sj-me') || '';
    if (!sh) {
      box.innerHTML = `<h3>Travesía compartida</h3>
        <p class="small">Para que toda la tripulación anote en el mismo cuaderno (posiciones, notas y fotos) desde su móvil.</p>
        <label for="shname">Tu nombre</label><input id="shname" maxlength="40" value="${esc(me)}" placeholder="Cómo te verán los demás">
        ${role() === 'tripulante' ? '' : `<button type="button" id="shcreate" class="primary">Compartir esta travesía</button>
        <p class="small mt0">o únete a la de otro:</p>`}
        <div class="row"><input id="shcode" placeholder="Código, p. ej. 7K4Q-2M9P-XC" autocapitalize="characters" spellcheck="false"><button type="button" id="shjoin">Unirme</button><button type="button" id="shscan" title="Escanear QR" aria-label="Escanear QR">📷</button></div>
        <div id="shmsg" class="lmsg" role="status" aria-live="polite"></div>`;
      const pend = new URLSearchParams(location.search).get('t');
      if (pend) { $('shcode').value = pend; if (!me) $('shname').focus(); }
      const name = () => { const n = $('shname').value.trim(); if (!n) { $('shmsg').textContent = 'Escribe tu nombre: así los demás saben quién anota.'; $('shname').focus(); return null; } localStorage.setItem('sj-me', n); return n; };
      if ($('shcreate')) $('shcreate').addEventListener('click', () => { const n = name(); if (n) createTrip(n, $('shmsg')); });
      $('shscan').addEventListener('click', () => { const n = name(); if (n) scanQR(code => { $('shcode').value = SJ.share.fmtCode(code); joinTrip(code, n, $('shmsg')); }); });
      $('shjoin').addEventListener('click', () => { const n = name(); if (n) joinTrip($('shcode').value, n, $('shmsg')); });
      return;
    }
    const url = SJ.share.link(sh.code), n = new Set(getLog().map(e => e.author).filter(Boolean)).size;
    const pend = getLog().filter(e => e.pending || e.delPending).length;
    box.innerHTML = `<h3>Travesía compartida</h3>
      <div class="shgrid"><div><p class="shcode">${esc(SJ.share.fmtCode(sh.code))}</p>
        <p class="small">Tú: <b>${esc(sh.author)}</b>${n ? ` · ${n} ${n === 1 ? 'persona ha' : 'personas han'} anotado` : ''}<br>
        ${pend ? `⏳ ${pend} ${pend === 1 ? 'anotación pendiente' : 'anotaciones pendientes'} de subir${navigator.onLine ? '' : ' (sin conexión)'}` : lastSync ? `Sincronizado a las ${esc(fmtHour(lastSync))}` : 'Sincronizando…'}${syncErr ? `<br><span class="err">${esc(syncErr)}</span>` : ''}</p>
        <div class="row wrap"><button type="button" id="shsend">Invitar</button><button type="button" id="shsync">Sincronizar</button><button type="button" id="shleave" class="link">Salir</button></div></div>
        <div id="shqr" class="shqr" aria-label="Código QR para unirse"></div></div>
      <p class="small">Los demás escanean el QR con la cámara del móvil o escriben el código en «Unirme».</p>${(() => {
        const t = SJ.share.normCode(new URLSearchParams(location.search).get('t'));
        return t && t !== sh.code ? `<p class="err">Has abierto la invitación a otra travesía (${esc(SJ.share.fmtCode(t))}). Para unirte, sal primero de esta.</p>` : '';
      })()}`;
    loadQR().then(ok => {
      if (!ok || !$('shqr')) return;
      const qr = window.qrcode(0, 'M'); qr.addData(url); qr.make();
      $('shqr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    });
    $('shsend').addEventListener('click', async () => {
      const text = `Únete a la travesía en Safe Journey: código ${SJ.share.fmtCode(sh.code)}`;
      if (navigator.share) { navigator.share({ title: 'Safe Journey', text, url }).catch(() => {}); return; }
      try { await navigator.clipboard.writeText(`${text}\n${url}`); $('shsend').textContent = 'Enlace copiado'; } catch (e) { prompt('Copia este enlace', url); }
    });
    $('shsync').addEventListener('click', () => syncShare());
    $('shleave').addEventListener('click', e => {
      const b = e.currentTarget;
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Pulsa otra vez para salir'; setTimeout(() => { b.dataset.sure = ''; b.textContent = 'Salir'; }, 4000); return; }
      SJ.share.leave(); renderShare(); renderLog(); renderRole(); if (S && S.sim) drawMap(S.sim);
    });
  }

  // Formulario de anotación (pensado para el móvil): posición manual o GPS, nota y foto
  let pendingPhoto = null;
  function readGPS() {
    return new Promise((res, rej) => {
      if (!navigator.geolocation) return rej(new Error('Este navegador no da la ubicación.'));
      if (!window.isSecureContext) return rej(new Error('El GPS solo funciona con https (o en localhost).'));
      navigator.geolocation.getCurrentPosition(p => res(p.coords), err => rej(new Error(err.code === 1 ? 'Permiso de ubicación denegado: actívalo en los ajustes del navegador.' : 'Sin señal GPS. Escribe la posición a mano.')),
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 });
    });
  }
  async function fillGPS() {
    $('lposinfo').textContent = 'Buscando posición GPS…';
    try {
      const c = await readGPS();
      $('lpos').value = `${c.latitude.toFixed(5)}, ${c.longitude.toFixed(5)}`;
      $('lposinfo').textContent = `GPS: ${geo.fmtPos({ lat: c.latitude, lon: c.longitude })} · precisión ±${Math.round(c.accuracy)} m`;
    } catch (err) { $('lposinfo').textContent = err.message; }
  }
  $('lgps').addEventListener('click', fillGPS);
  $('lpos').addEventListener('input', () => {
    const p = SJ.chat.parsePos($('lpos').value);
    $('lposinfo').textContent = $('lpos').value.trim() ? (p ? 'Entiendo: ' + geo.fmtPos(p.p) : 'No entiendo esa posición. Ejemplos: 41 20.5N 2 35.2E · 41.342, 2.587') : '';
  });
  $('lphoto').addEventListener('change', async () => {
    const f = $('lphoto').files[0]; if (!f) return;
    $('lmsg').textContent = 'Preparando la foto…';
    pendingPhoto = await shrink(f);
    $('lprev').src = URL.createObjectURL(pendingPhoto); $('lprev').hidden = false; $('lphotodel').hidden = false;
    $('lmsg').textContent = '';
  });
  $('lphotodel').addEventListener('click', () => { pendingPhoto = null; $('lphoto').value = ''; $('lprev').hidden = true; $('lphotodel').hidden = true; });
  $('logform').addEventListener('submit', async e => {
    e.preventDefault();
    const txt = $('lpos').value.trim();
    let pos = txt ? SJ.chat.parsePos(txt) : null;
    if (txt && !pos) { $('lmsg').textContent = 'No entiendo la posición. Ejemplos: 41 20.5N 2 35.2E · 41.342, 2.587'; return; }
    $('lsave').disabled = true;
    try {
      if (!pos) { await fillGPS(); pos = SJ.chat.parsePos($('lpos').value); }
      if (!pos) { $('lmsg').textContent = 'Necesito la posición: pulsa «📍 GPS» o escríbela.'; return; }
      let photoId = null;
      if (pendingPhoto) {
        photoId = 'p' + Date.now().toString(36);
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
        await photos.put(photoId, pendingPhoto);
      }
      $('lmsg').textContent = $('lrecalc').checked && S && S.formSim ? 'Anotando y recalculando la ruta…' : 'Anotando…';
      $('lmsg').innerHTML = await underway(pos.p, $('lnote').value.trim() || pos.note, { photo: photoId, recalc: $('lrecalc').checked });
      $('lpos').value = ''; $('lnote').value = ''; $('lposinfo').textContent = ''; $('lphotodel').click();
    } catch (err) { console.error(err); $('lmsg').textContent = 'No se pudo anotar: ' + (err.message || 'error'); }
    finally { $('lsave').disabled = false; }
  });
  // Barra del móvil: «📍 Anotar» lleva al formulario y pide el GPS
  $('mlog').addEventListener('click', () => { setTimeout(() => { if (!$('lpos').value) fillGPS(); }, 300); });

  // ---------- Informe PDF: se monta un informe y se abre «Imprimir» (Guardar como PDF) ----------
  function clone(id) {
    const n = $(id).cloneNode(true);
    n.removeAttribute('id');
    n.querySelectorAll('button').forEach(b => b.remove());
    n.querySelectorAll('[id]').forEach(x => x.removeAttribute('id'));
    n.querySelectorAll('details').forEach(d => d.remove()); // en el informe solo lo relevante (p. ej. zonas AEMET de la ruta)
    return n.outerHTML;
  }
  function waypointsTable(sim) {
    const w = sim.wps, at = i => { const p = sim.track.find(x => x.wp === i); return p ? p.t : (i === w.length - 1 ? sim.arr : null); };
    return `<table class="cmp"><thead><tr><th>Punto</th><th>Posición</th><th>Rumbo al siguiente</th><th>Distancia</th><th>Paso previsto</th></tr></thead><tbody>${
      w.map((p, i) => {
        const last = i === w.length - 1, name = i === 0 ? S.O.name : last ? S.D.name : 'WP' + i;
        const hdg = last ? null : geo.bearing(p, w[i + 1]), t = at(i);
        return `<tr><td>${esc(name)}</td><td>${esc(geo.fmtPos(p))}</td><td class="n">${last ? '—' : Math.round(hdg) + '° ' + compass(hdg)}</td><td class="n">${last ? '—' : r1(geo.dist(p, w[i + 1])) + ' mn'}</td><td>${t ? esc(fmtDate(t)) : '—'}</td></tr>`;
      }).join('')}</tbody></table>`;
  }
  async function makePdf() {
    if (!S || !S.sim || !map) return;
    const sim = S.sim, R = $('report'), b = S.boat, lvF = finalLv(sim);
    const boatName = $('boat').value;
    const gen = new Intl.DateTimeFormat('es-ES', { dateStyle: 'long', timeStyle: 'short' }).format(new Date());
    // Gráfico de viento y olas con viewBox para que escale al ancho de la página
    const svgEl = $('profsvg'), svg = svgEl.cloneNode(true);
    svg.removeAttribute('id'); svg.setAttribute('viewBox', `0 0 ${svgEl.clientWidth || 800} ${svgEl.clientHeight || 220}`); svg.setAttribute('preserveAspectRatio', 'none');
    const log = getLog();
    R.innerHTML = `
      <header class="rhead"><img src="assets/logo.svg" alt="" width="44" height="44"><div><h1>Safe Journey · Plan de travesía</h1>
        <p>${esc(S.home ? S.home.O.name : S.O.name)} → ${esc(S.D.name)}${sim.underway ? ` · recalculado desde ${esc(geo.fmtPos(S.O))}` : ''} · generado el ${esc(gen)}</p></div></header>
      <section class="rverdict lv${lvF}"><b>${esc(VERD[lvF])}</b><p>${esc($('v-text').textContent)}</p></section>
      <p class="rboat"><b>Barco:</b> ${boatName ? esc(boatName) + ' · ' : ''}${b.type === 'vela' ? 'velero' : 'motor'} de ${r1(b.len)} m · crucero ${r1(b.cruise)} kn${b.type === 'vela' ? ` · a motor ${r1(b.mspd)} kn${b.motor ? '' : ' (sin motor auxiliar)'}` : ''} · calado ${r1(b.draft)} m (+${r1(b.margin)} m de margen) · consumo ${r1(b.fuel)} L/h · depósito ${Math.round(b.tank)} L · tripulación ${esc($('bexp').selectedOptions[0].textContent.toLowerCase())}</p>
      ${clone('kpis')}
      <div class="rmap"></div>
      <div class="rnotes">${clone('v-best')}</div>
      <h2>Viento y olas durante la travesía</h2><div class="rfig">${svg.outerHTML}</div>
      <p class="small">Línea gruesa: viento medio (kn, eje izquierdo) · discontinua: rachas · área azul: ola significativa (m, eje derecho) · franjas oscuras: noche · barra inferior: nivel de riesgo.</p>
      <h2>Peligros y circunstancias</h2>${clone('hazards')}
      <h2>Puntos de paso</h2>${waypointsTable(sim)}
      <h2>Mareas</h2>${clone('tides')}
      <h2>Parte oficial de AEMET</h2>${clone('aemet')}
      <h2>Plan de navegación</h2>${clone('legs')}
      ${log.length ? `<h2>Cuaderno de bitácora</h2>${clone('logbook')}` : ''}
      <footer class="rfoot">${document.querySelector('footer.foot') ? document.querySelector('footer.foot').innerHTML : ''}</footer>`;
    // El mapa real se mueve al informe mientras se imprime
    const mapEl = $('map'), home = mapEl.parentNode, next = mapEl.nextSibling;
    R.querySelector('.rmap').append(mapEl);
    document.body.classList.add('printing');
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); // que el mapa ya tenga su tamaño de página
    map.invalidateSize();
    map.fitBounds(L.latLngBounds(sim.track.map(p => [p.lat, p.lon])).pad(0.12), { animate: false });
    // Esperar a que carguen las teselas visibles (máximo 4 s)
    await new Promise(res => {
      let pending = 0, done = false; const fin = () => { if (!done) { done = true; res(); } };
      map.eachLayer(l => { if (l instanceof L.TileLayer && l.isLoading && l.isLoading()) { pending++; l.once('load', () => { if (--pending <= 0) setTimeout(fin, 200); }); } });
      if (!pending) setTimeout(fin, 400);
      setTimeout(fin, 4000);
    });
    const oldTitle = document.title;
    const day = new Date(sim.dep).toISOString().slice(0, 10);
    document.title = `Safe Journey - ${S.home ? S.home.O.name : S.O.name} a ${S.D.name} - ${day}`; // nombre propuesto para el PDF
    const restore = () => {
      window.removeEventListener('afterprint', restore);
      home.insertBefore(mapEl, next);
      document.body.classList.remove('printing');
      document.title = oldTitle;
      R.innerHTML = '';
      map.invalidateSize(); drawMap(S.sim);
    };
    window.addEventListener('afterprint', restore);
    window.print();
  }
  $('pdf').addEventListener('click', () => { makePdf().catch(err => { console.error(err); status('No se pudo preparar el PDF: ' + err.message, true); }); });

  // ---------- Análisis ----------
  async function analyze(e) {
    if (e) e.preventDefault();
    saveForm(); setPick(null);
    $('go').disabled = true;
    try {
      const boat = readBoat();
      if (!$('from').value.trim() || !$('to').value.trim()) {
        status('Escribe el puerto de salida y el de destino (o elígelos en el mapa) y pulsa «Calcular».');
        ($('from').value.trim() ? $('to') : $('from')).focus();
        return;
      }
      status('Buscando puertos…');
      const [O, D] = await Promise.all([resolve($('from').value.trim(), 'O'), resolve($('to').value.trim(), 'D')]);
      if (geo.dist(O, D) < 0.5) throw new Error('Origen y destino están a menos de media milla.');
      if (Math.abs(O.lon - D.lon) > 180) throw new Error('Rutas que cruzan el antimeridiano aún no están soportadas.');
      const G = await router.buildGrid(O, D, m => status(m));
      const sO = router.nearestSea(G, O), sD = router.nearestSea(G, D), far = Math.max(5 * G.cell, 6);
      if (sO.idx < 0 || sD.idx < 0) throw new Error('No encuentro mar entre esos dos puntos.');
      if (sO.nm > far) throw new Error(`${O.name} está a ${Math.round(sO.nm)} mn del mar. Elige un puerto o un punto en la costa.`);
      if (sD.nm > far) throw new Error(`${D.name} está a ${Math.round(sD.nm)} mn del mar. Elige un puerto o un punto en la costa.`);
      let s0 = sO.idx, s1 = sD.idx;
      try {
        const bt = await SJ.bathy.applyToGrid(G, boat.draft + boat.margin, m => status(m));
        if (bt.coverage > 0.05) {
          const a = router.nearestSea(G, O), b = router.nearestSea(G, D);
          if (a.idx < 0 || b.idx < 0) throw new Error('nofondo');
          if (a.nm > far * 2) throw new Error(`No hay ${r1(boat.draft + boat.margin)} m de agua cerca de ${O.name} según EMODnet. Revisa el calado o el margen.`);
          if (b.nm > far * 2) throw new Error(`No hay ${r1(boat.draft + boat.margin)} m de agua cerca de ${D.name} según EMODnet. Revisa el calado o el margen.`);
          s0 = a.idx; s1 = b.idx;
        } else G.bathy = null;
      } catch (err) {
        if (err.message && err.message !== 'nofondo' && err.message.startsWith('No hay')) throw err;
        G.bathy = null; console.warn('Sin batimetría', err);
      }
      const dist = geo.dist(O, D), est = dist / (boat.cruise * 0.6);
      const days = Math.max(3, Math.min(7, Math.ceil((72 + est) / 24) + 1));
      const span = Math.max(G.b.hNm, G.b.wNm), cellW = Math.max(span / 7, 4);
      const nwx = Math.max(3, Math.min(8, Math.round(G.b.wNm / cellW) + 1)), nwy = Math.max(3, Math.min(8, Math.round(G.b.hNm / cellW) + 1));
      status(`Descargando pronóstico de viento y oleaje (${nwx * nwy} puntos, ${days} días)…`);
      const F = await meteo.field(G.b, nwx, nwy, days);
      const sun = await meteo.sun(geo.lerp(O, D, 0.5), days).catch(() => null);
      S = { O, D, boat, G, F, sun, s: s0, e: s1, home: { O, D }, fargs: { nx: nwx, ny: nwy, days } };
      S.homeS = S; // estado de la travesía original (para volver desde el modo navegación)
      try { localStorage.setItem('sj-lasttrip', `${O.name} → ${D.name}`); } catch (e) { /* nada */ }
      S.tide = await SJ.tide.load(S, days).catch(err => { console.warn('Sin mareas', err); return null; });
      let dep = $('dep').value ? new Date($('dep').value).getTime() : Date.now();
      if (!isFinite(dep) || dep < F.t0) dep = Date.now();
      if (dep > F.tEnd - 6 * 36e5) throw new Error('La salida elegida queda fuera del pronóstico disponible (unos 7 días).');
      status('Calculando la ruta óptima…'); await tick();
      const sim = await planRoute(dep, status);
      if (!sim) throw new Error('No encuentro un paso por mar entre los dos puertos' + (G.bathy ? ' con agua suficiente para tu calado.' : '.'));
      S.directSim = router.direct(S, dep);
      status('Evaluando ventanas de salida…'); await tick();
      const now = new Date(Date.now() + 36e5); now.setMinutes(0, 0, 0);
      S.wins = router.windows(S, now.getTime(), 24, 3).map(applyTide);
      S.best = S.wins.reduce((b, w) => (!b || w.score < b.score ? w : b), null);
      S.sim = sim; S.formSim = sim;
      const key = envKey() || $('aemetkey').value.trim();
      if (key) {
        status('Consultando el parte marítimo de AEMET…');
        const limit = new Promise((_, rej) => setTimeout(() => rej(new Error('AEMET no respondió a tiempo.')), 60000));
        S.aemet = await Promise.race([SJ.aemet.forRoute(S, key), limit]).catch(err => ({ error: err.message || 'No se pudo consultar AEMET.' }));
        const pen = w => w.score + [0, 3, 25, 200][SJ.aemet.lvFor(S.aemet, w.dep)] * w.hours;
        S.best = S.wins.reduce((b, w) => (!b || pen(w) < pen(b) ? w : b), null);
      }
      show(sim); renderLog();
      status(`Ruta calculada · horas en tu zona horaria${G.bathy ? ` · fondo mínimo exigido ${r1(boat.draft + boat.margin)} m` : ' · sin datos de profundidad en esta zona'}.`);
    } catch (err) {
      console.error(err);
      const offline = !navigator.onLine || /failed to fetch|networkerror|load failed/i.test(err.message || '');
      status(offline ? 'Sin conexión: no puedo descargar el pronóstico ni calcular la ruta. El cuaderno de bitácora funciona igual; las anotaciones se guardan en el móvil.' : (err.message || 'Algo ha fallado al consultar Open-Meteo.'), true);
    } finally { $('go').disabled = false; }
  }
  $('plan').addEventListener('submit', analyze);

  // ---------- Consultas ----------
  const CHIPS = ['¿Me recomiendas salir?', '¿Cuál es la mejor hora para salir?', '¿Qué peligros hay?', '¿Qué dice AEMET?', '¿Hay bajos en la ruta?', '¿Cómo está la marea?', '¿Cuánto motor y gasoil?', '¿Cuánto viento habrá?', '¿Qué olas habrá?', '¿Y si salgo mañana a las 9?', '¿Qué debo revisar antes?'];
  $('chips').innerHTML = '<button type="button" data-gps="1" class="gpschip">📍 Mi posición (GPS)</button>' + CHIPS.map(c => `<button type="button">${esc(c)}</button>`).join('');
  // Atajos para usar la ubicación actual: «0», «gps», «aquí», «mi posición», «dónde estoy»
  const GPS_SHORT = /^\s*(0|gps|aqu[ií]|mi posici[oó]n|d[oó]nde estoy\??|ubicaci[oó]n)\s*$/i;
  function ask(q) {
    if (!q.trim()) return;
    const me = document.createElement('div'); me.className = 'msg me'; me.textContent = q; $('log').append(me);
    if (GPS_SHORT.test(q)) { gps(); return; }
    const bot = document.createElement('div'); bot.className = 'msg bot';
    const scroll = () => { $('log').scrollTop = $('log').scrollHeight; };
    try {
      const r = chat.answer(q, S);
      if (r && typeof r.then === 'function') {
        bot.textContent = 'Anotando la posición y recalculando la ruta…';
        r.then(h => { bot.innerHTML = h; scroll(); }).catch(err => { console.error(err); bot.textContent = 'No he podido recalcular: ' + (err.message || 'error'); });
      } else bot.innerHTML = r;
    } catch (err) { console.error(err); bot.textContent = 'No he podido responder a eso.'; }
    $('log').append(bot); scroll();
  }
  // Posición del GPS del dispositivo (solo funciona en localhost o https)
  function gps() {
    if (!navigator.geolocation) { const bot = document.createElement('div'); bot.className = 'msg bot'; bot.textContent = 'Este navegador no da la ubicación. Escribe las coordenadas a mano.'; $('log').append(bot); return; }
    navigator.geolocation.getCurrentPosition(
      p => ask(`Posición GPS ${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)}`),
      err => { const bot = document.createElement('div'); bot.className = 'msg bot'; bot.textContent = 'No pude leer el GPS: ' + (err.code === 1 ? 'permiso denegado.' : 'sin señal.') + ' Escribe las coordenadas a mano.'; $('log').append(bot); },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  }
  $('chips').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.gps) gps(); else ask(b.textContent); });
  $('ask').addEventListener('submit', e => { e.preventDefault(); ask($('q').value); $('q').value = ''; });

  SJ.app = { aggregate, show, finalLv, aemetSummary, underway, isCrew };
  loadForm(); initMap(); renderShare(); renderLog(); renderRole();
  let asking = false;
  if (SJ.share.enabled()) {
    const inv = inviteCode(), sh = shared();
    if (inv && sh && sh.code === inv) history.replaceState(null, '', location.pathname);   // ya estás en esa travesía
    else if (inv) { welcome('tripulante'); asking = true; }
    else if (!role()) { welcome(); asking = true; }
  }
  if (!asking && !(isCrew() && !shared()) && $('from').value.trim() && $('to').value.trim()) analyze().then(() => { renderRole(); syncShare(); });
  else { if (!asking) status('Escribe el puerto de salida y el de destino (o elígelos en el mapa) y pulsa «Calcular».'); syncShare(); }
  // App instalable y utilizable sin cobertura (service worker)
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(err => console.warn('Sin modo sin conexión', err));
}
