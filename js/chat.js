// Safe Journey — consultas en lenguaje natural sobre el plan y el pronóstico (reglas, sin servidor)
window.SJ = window.SJ || {};
(function (SJ) {
  const { geo, risk } = SJ;
  const { esc, fmtDate, fmtHour, fmtDur, compass } = geo;
  const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const r1 = x => x == null ? '—' : (Math.round(x * 10) / 10).toLocaleString('es-ES');
  const DAYS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
  const VERD = ['Buenas condiciones', 'Sal con precaución', 'No recomendado', 'No salgas'];

  // Día del mes: «el 3», «jueves 3», «día 5 de diciembre» (no confundir con la hora: «a las 3»)
  function dateOffset(q) {
    const m = q.match(/\b(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|dia|el)\s+(\d{1,2})\b(?!\s*(?:h\b|:|horas))/);
    if (!m || +m[1] < 1 || +m[1] > 31) return null;
    const now = new Date(); now.setHours(0, 0, 0, 0);
    const d = new Date(now); d.setDate(+m[1]);
    if (d < now) d.setMonth(d.getMonth() + 1, +m[1]); // ya pasó este mes: el mes que viene
    return Math.round((d - now) / 864e5);
  }
  function dayOffset(q) {
    const dm = dateOffset(q);
    if (dm != null) return dm;
    if (/pasado manana/.test(q)) return 2;
    if (/\bmanana\b/.test(q) && !/por la manana|de la manana/.test(q)) return 1;
    if (/\bhoy\b|esta tarde|esta noche/.test(q)) return 0;
    const now = new Date().getDay();
    for (let d = 0; d < 7; d++) if (new RegExp('\\b' + DAYS[d] + '\\b').test(q)) return (d - now + 7) % 7;
    return null;
  }
  function parseTime(q) {
    const m = q.match(/\b(?:a las|sobre las|hacia las|las)\s*(\d{1,2})(?:[:h.](\d{2}))?/);
    if (!m) return null;
    let h = +m[1]; const min = +(m[2] || 0);
    if (/tarde|noche/.test(q) && h < 12) h += 12;
    const off = dayOffset(q), d = new Date();
    d.setHours(h, min, 0, 0);
    if (off != null) d.setDate(d.getDate() + off); else if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1);
    return d.getTime();
  }

  // Salida pedida en la pregunta: con hora («a las 10») o solo con el día («salgo hoy», «el jueves 3»)
  function parseWhen(q) {
    const t = parseTime(q);
    if (t != null) return { t, hour: true };
    const off = dayOffset(q);
    if (off == null || !/sal(go|ir|imos|dria)|zarp|recomiend|puedo ir|me voy|nos vamos|seguro/.test(q)) return null;
    const d = new Date();
    if (off === 0) { d.setHours(d.getHours() + 1, 0, 0, 0); }
    else { d.setDate(d.getDate() + off); d.setHours(9, 0, 0, 0); }
    return { t: d.getTime(), hour: false };
  }

  // Coordenadas en el mensaje. Formatos: 41°20.5'N 2°35.2'E · 41 20,5 N 002 35,2 E · 41°20'30"N 2°35'12"E · 41.342N 2.587E
  // o un par decimal «41.342, 2.587» / «41,342 2,587» (con 1 decimal solo si el mensaje habla de posición).
  function parsePos(raw) {
    const s = raw.replace(/[º˚]/g, '°').replace(/[’′´]/g, "'").replace(/[”″]|''/g, '"');
    const num = x => x == null ? 0 : parseFloat(x.replace(',', '.'));
    const rx = /(\d{1,3}(?:[.,]\d+)?)\s*°?\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*'?\s*)?(?:(\d{1,2}(?:[.,]\d+)?)\s*"?\s*)?([NSEWO])(?![a-záéíóúñ])/gi;
    let lat = null, lon = null; const spans = [];
    for (const m of s.matchAll(rx)) {
      const v = num(m[1]) + num(m[2]) / 60 + num(m[3]) / 3600, h = m[4].toUpperCase();
      if (m[2] != null && num(m[2]) >= 60) continue;
      if ((h === 'N' || h === 'S') && lat == null && v <= 90) { lat = h === 'S' ? -v : v; spans.push(m); }
      else if ('EWO'.includes(h) && lon == null && v <= 180) { lon = h === 'E' ? v : -v; spans.push(m); }
    }
    let used = spans.map(m => m[0]);
    if (lat == null || lon == null) {
      lat = lon = null; used = [];
      const kw = /posici|estoy|coorden|gps|\blat|situaci/i.test(s);
      const m = s.match(new RegExp(`(-?\\d{1,2}[.,]\\d{${kw ? 1 : 2},})\\s*(?:[;/]|,\\s|\\s)\\s*(-?\\d{1,3}[.,]\\d{${kw ? 1 : 2},})`));
      if (!m) return null;
      lat = num(m[1]); lon = num(m[2]); used = [m[0]];
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    }
    let note = s; for (const u of used) note = note.replace(u, ' ');
    note = note.replace(/\b(posici[oó]n|pos|gps|estoy en|estamos en|situaci[oó]n|coordenadas|lat(itud)?|lon(gitud)?)\b[:\s]*/gi, ' ').replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, '').replace(/\s+/g, ' ');
    return { p: { lat, lon }, note };
  }

  function stat(track, f) {
    let best = null;
    for (const p of track) { const v = f(p); if (v != null && (!best || v > best.v)) best = { v, p }; }
    return best;
  }
  function originDay(S, off) {
    const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + off);
    const rows = [];
    for (let h = 0; h < 24; h++) { const t = d.getTime() + h * 36e5; if (t >= S.F.t0 && t <= S.F.tEnd) rows.push({ t, c: S.F.at(S.O.lat, S.O.lon, t) }); }
    return rows;
  }
  function list(items) { return '<ul>' + items.map(x => `<li>${x}</li>`).join('') + '</ul>'; }
  function hazards(sim) {
    const agg = SJ.app.aggregate(sim);
    if (!agg.length) return 'No veo peligros relevantes en esta travesía con los datos actuales.';
    return 'Esto es lo que vigilaría:' + list(agg.map(a => `<b>${esc(risk.TITLE[a.k])}</b>: ${esc(a.txt)} (${esc(fmtDate(a.t0))}). ${esc(risk.ADVICE[a.k])}`));
  }
  function verdictText(sim) {
    return `<b>${VERD[SJ.app.finalLv(sim)]}</b> saliendo el ${esc(fmtDate(sim.dep))}: ${r1(sim.nm)} mn en ${esc(fmtDur(sim.hours))}, llegada ${esc(fmtDate(sim.arr))}.`;
  }

  function answer(raw, S) {
    // Posición durante la travesía: se anota en el cuaderno y se recalcula la ruta (respuesta asíncrona)
    const pos = parsePos(raw);
    if (pos) return SJ.app.underway(pos.p, pos.note);
    if (!S || !S.sim) return 'Primero traza una ruta con el formulario y luego pregúntame lo que quieras sobre ella.';
    const q = norm(raw), sim = S.sim, tr = sim.track;

    // "¿y si salgo mañana a las 8?", "salgo hoy", "salgo el jueves 3"
    const when = parseWhen(q);
    if (when && SJ.app.isCrew()) return 'La hora de salida la decide el capitán. Te respondo sobre su plan: ' + verdictText(sim) + ' Pregúntame por el viento, las olas, los peligros o la llegada.';
    if (when) {
      const t = when.t;
      if (t < S.F.t0 || t > S.F.tEnd - 6 * 36e5) return 'Esa hora queda fuera del pronóstico disponible (unos 7 días). Prueba con otra.';
      const alt = SJ.router.trip(S, t);
      if (!alt) return 'No encuentro una ruta por mar para esa salida.';
      SJ.app.show(alt);
      const note = when.hour ? '' : ` No me dijiste la hora: calculo saliendo a las ${esc(fmtHour(t))}. Pregúntame con otra hora, por ejemplo «a las 15».`;
      return verdictText(alt) + note + ' Lo he dibujado en el mapa. ' + (alt.maxLv ? hazards(alt) : '');
    }
    if (/mejor (hora|momento|ventana|dia)|cuando (salgo|salir|zarpo|zarpar)|cuando es mejor/.test(q)) {
      const b = S.best;
      if (!b) return 'No he podido calcular ventanas de salida.';
      const top = [...S.wins].sort((a, c) => a.score - c.score).slice(0, 3);
      return `La mejor ventana en los próximos días es salir el <b>${esc(fmtDate(b.dep))}</b> (${VERD[SJ.app.finalLv(b)].toLowerCase()}, ${esc(fmtDur(b.hours))}). Alternativas:` +
        list(top.slice(1).map(w => `${esc(fmtDate(w.dep))}: ${VERD[SJ.app.finalLv(w)].toLowerCase()}, ${esc(fmtDur(w.hours))}`));
    }
    if (/salir|salgo|zarpar|zarpo|recomiend|seguro|puedo ir|vale la pena|me arriesgo/.test(q)) {
      let s = verdictText(sim);
      if (S.formSim && sim.dep !== S.formSim.dep) s += ` Ojo: es la salida que tienes en pantalla; la de tu formulario era el ${esc(fmtDate(S.formSim.dep))}.`;
      if (S.best && S.best.score < sim.score * 0.85 && S.best.dep !== sim.dep) s += ` Si puedes esperar, sería mejor salir el <b>${esc(fmtDate(S.best.dep))}</b> (${VERD[SJ.app.finalLv(S.best)].toLowerCase()}).`;
      return s + ' ' + (SJ.app.finalLv(sim) ? hazards(sim) : 'No hay avisos importantes; aun así, revisa el parte oficial antes de zarpar.');
    }
    if (/aemet|oficial|\bparte\b|fuentes|coinciden|contraste/.test(q)) {
      const A = S.aemet;
      if (!A) return 'No tengo el parte de AEMET: añade tu clave de AEMET OpenData en el formulario y vuelve a trazar la ruta.';
      if (A.error) return 'No pude leer el parte de AEMET: ' + esc(A.error);
      if (A.none) return 'Tu ruta no pasa por aguas de los partes costeros de AEMET; solo uso Open-Meteo.';
      const omWs = Math.max(0, ...tr.filter(p => p.t <= A.fin).map(p => p.c.ws ?? 0));
      const rel = A.zones.flatMap(z => (z.items || []).filter(i => i.relevant).map(i => `<b>${esc(i.title)}</b>: ${esc(i.text)}`));
      return `AEMET prevé en tu zona: <b>${esc(SJ.app.aemetSummary(A))}</b>. El modelo de Open-Meteo da hasta ${Math.round(omWs)} kn (fuerza ${geo.beaufort(omWs)}). ` +
        (A.maxF > geo.beaufort(omWs) ? 'AEMET es más pesimista: hazle caso al parte oficial.' : A.maxF && A.maxF < geo.beaufort(omWs) ? 'El modelo es más pesimista que AEMET; ve preparado para lo peor de ambos.' : 'Ambas fuentes coinciden razonablemente.') +
        (rel.length ? list(rel.slice(0, 4)) : '');
    }
    if (/motor|gasoil|gasolina|combustible|consumo|repostar|a vela|navegar a vela|propulsion/.test(q)) {
      const b = S.boat;
      if (b.type === 'motor') return `Vas a motor todo el trayecto: ${esc(fmtDur(sim.motorH))} a ${r1(b.fuel)} L/h, unos <b>${Math.round(sim.fuel)} L</b>${b.tank ? ` de tus ${Math.round(b.tank)} L de depósito` : ''}.` + (sim.fuelItem ? ' ' + esc(sim.fuelItem.txt) + '. ' + esc(risk.ADVICE.combustible) : ' Te llega con reserva.');
      const runs = []; let cur = null;
      for (let k = 0; k < tr.length - 1; k++) {
        const m = !!tr[k].mot;
        if (!cur || cur.m !== m) { cur = { m, t0: tr[k].t, t1: tr[k + 1].t, ws: tr[k].c.ws }; runs.push(cur); } else cur.t1 = tr[k + 1].t;
      }
      const big = runs.filter(r => r.t1 - r.t0 >= 18e5).slice(0, 6);
      return `A vela <b>${esc(fmtDur(sim.sailH))}</b> y a motor <b>${esc(fmtDur(sim.motorH))}</b> (${r1(sim.motorNm)} mn). Gasoil estimado: <b>${Math.round(sim.fuel)} L</b> a ${r1(b.fuel)} L/h${b.tank ? `, de ${Math.round(b.tank)} L de depósito` : ''}.` +
        (big.length ? list(big.map(r => `${esc(fmtHour(r.t0))}–${esc(fmtHour(r.t1))}: ${r.m ? 'motor' : 'vela'}`)) : '') +
        (b.motor ? 'Paso a motor cuando a vela irías a menos del 90 % de tu velocidad a motor (poco viento o ceñida muy cerrada).' : 'Tienes desactivado el motor auxiliar.') +
        (sim.fuelItem ? ' ' + esc(sim.fuelItem.txt) + '.' : '');
    }
    if (/marea|pleamar|bajamar|creciente|vaciante|repunte/.test(q)) {
      const T = S.tide;
      if (!T) return 'No tengo datos de marea para esta zona.';
      if (!T.O.active && !T.D.active) return `En esta zona la marea es de menos de ${r1(SJ.tide.MIN_RANGE)} m (Mediterráneo): no condiciona la navegación.`;
      const line = (P, when, label) => {
        if (!P.active) return `${esc(P.name)}: marea despreciable.`;
        const st = SJ.tide.stage(P, when), ext = P.ext.filter(e => e.t >= when - 6 * 36e5 && e.t <= when + 12 * 36e5);
        return `<b>${esc(P.name)}</b> (${label} ${esc(fmtDate(when))}): ${st.h != null ? `${r1(st.h)} m sobre el nivel medio, ${st.rising ? 'subiendo' : 'bajando'}` : 'sin dato'}. ` +
          ext.map(e => `${e.type === 'HW' ? 'Pleamar' : 'Bajamar'} ${esc(fmtHour(e.t))} (${r1(e.h)} m)`).join(' · ');
      };
      return list([line(T.O, sim.dep, 'salida'), line(T.D, sim.arr, 'llegada')]) + (sim.tide && sim.tide.lv ? esc(sim.tide.txt) + '. ' : '') +
        'Es un modelo de mar abierto: confirma horas y alturas con el anuario de mareas del puerto.';
    }
    if (/bajo|fondo|profund|calado|varar|varada|sonda|veril/.test(q)) {
      const d = sim.depth, b = S.boat;
      if (!S.G.bathy) return 'No tengo datos de profundidad para esta zona: EMODnet solo cubre los mares europeos. Navega con la carta.';
      if (!d) return 'Estoy comprobando el fondo a lo largo de esta ruta; pregúntame de nuevo en unos segundos.';
      const fmtMin = m => m ? (m.z > 0 ? 'un punto que EMODnet marca como tierra' : `<b>${r1(-m.z)} m</b> cerca de ${esc(geo.fmtPos(m))}, a ${r1(Math.min(geo.dist(m, S.O), geo.dist(m, S.D)))} mn del puerto más cercano`) : 'sin datos';
      let r = `Con ${r1(b.draft)} m de calado y ${r1(b.margin)} m de margen pido al menos ${r1(b.draft + b.margin)} m de agua. Fondo mínimo en travesía (en bajamar): ${fmtMin(d.min)}.`;
      if (d.max) r += ` En mar abierto el fondo llega a ${Math.round(-d.max.z).toLocaleString('es-ES')} m.`;
      if (d.minApproach) r += ` En la entrada y salida de puerto (tramo recto desde la bocana, que no sigue el canal real): ${fmtMin(d.minApproach)}.`;
      r += d.hits.length ? ' Zonas a vigilar:' + list(d.hits.map(h => `${h.z > 0 ? 'Tierra/roca' : r1(-h.z) + ' m'}${h.tide > 0.05 && h.z < 0 ? ` (unos ${r1(-h.z + h.tide)} m con la marea a tu paso)` : ''} en ${esc(geo.fmtPos(h))}${h.entry ? ' (línea recta de entrada a puerto, no es la bocana real)' : h.approach ? ' (aproximación a puerto)' : ''}`)) : ' No encuentro bajos en el trazado.';
      return r + ' Tomo la profundidad de EMODnet como referida a la bajamar, igual que las cartas, así que la marea solo suma agua. La malla es de unos 115 m: confirma siempre con la carta y la sonda.';
    }
    if (/peligro|riesgo|cuidado|tener en cuenta|precaucion|aviso/.test(q)) return hazards(sim);
    if (/racha/.test(q)) {
      const g = stat(tr, p => p.c.wg);
      return g ? `Las rachas más fuertes del trayecto serán de <b>${Math.round(g.v)} kn</b> hacia las ${esc(fmtDate(g.p.t))}, cerca de ${esc(geo.fmtPos(g.p))}.` : 'Sin datos de rachas.';
    }
    if (/viento|nudos|fuerza|beaufort/.test(q)) {
      const w = stat(tr, p => p.c.ws), lo = stat(tr, p => p.c.ws == null ? null : -p.c.ws);
      if (!w) return 'Sin datos de viento.';
      const st = tr[0].c;
      return `Al salir: ${Math.round(st.ws)} kn del ${compass(st.wd)}. Máximo en ruta: <b>${Math.round(w.v)} kn</b> (fuerza ${geo.beaufort(w.v)}) del ${compass(w.p.c.wd)} hacia las ${esc(fmtDate(w.p.t))}. Mínimo: ${Math.round(-lo.v)} kn.`;
    }
    if (/ola|oleaje|mar de fondo|mar\b|swell|marejada/.test(q)) {
      const h = stat(tr, p => p.c.hs);
      if (!h) return 'No hay datos de oleaje para esta zona (el modelo marino no cubre aguas tan cerradas).';
      const sw = h.p.c.sw;
      return `Ola significativa máxima: <b>${r1(h.v)} m</b>${h.p.c.tp ? ` con periodo de ${Math.round(h.p.c.tp)} s` : ''} del ${compass(h.p.c.wvd)} hacia las ${esc(fmtDate(h.p.t))}${sw != null ? `; de ella, mar de fondo ${r1(sw)} m` : ''}. Recuerda que la ola máxima puede ser casi el doble de la significativa.`;
    }
    if (/tormenta|rayo|electric|granizo/.test(q)) {
      const st = tr.filter(p => (p.c.code ?? 0) >= 95);
      return st.length ? `Sí: hay tormentas previstas en ruta a partir de las ${esc(fmtDate(st[0].t))}. ${esc(risk.ADVICE.tormenta)}` : 'No hay tormentas eléctricas previstas en tu ruta y horario.';
    }
    if (/niebla|visibilidad|bruma/.test(q)) {
      const v = stat(tr, p => p.c.vis == null ? null : -p.c.vis);
      return v ? `Visibilidad mínima en ruta: <b>${v.v > -1000 ? Math.round(-v.v) + ' m' : r1(-v.v / 1000) + ' km'}</b> hacia las ${esc(fmtDate(v.p.t))}.` + (v.v > -3000 ? ' ' + esc(risk.ADVICE.niebla) : '') : 'Sin datos de visibilidad.';
    }
    if (/lluvia|llover|chubasco|precipit/.test(q)) {
      const r = stat(tr, p => p.c.pr);
      return r && r.v > 0.1 ? `Lluvia máxima de ${r1(r.v)} mm/h hacia las ${esc(fmtDate(r.p.t))}.` : 'No se espera lluvia significativa durante la travesía.';
    }
    if (/corriente/.test(q)) {
      const c = stat(tr, p => p.c.cur);
      return c ? `Corriente máxima en ruta: ${r1(c.v / 1.852)} kn hacia el ${compass(c.p.c.curd)} (${esc(fmtDate(c.p.t))}). Ya la tengo en cuenta en la velocidad estimada.` : 'Sin datos de corrientes en esta zona.';
    }
    if (/cuanto|tarda|duracion|llego|llegada|hora de llegada|eta|distancia|millas/.test(q))
      return `${r1(sim.nm)} millas náuticas, unas <b>${esc(fmtDur(sim.hours))}</b> a una media de ${r1(sim.nm / sim.hours)} kn. Llegada estimada: ${esc(fmtDate(sim.arr))}.` + (sim.outOfRange ? ' Ojo: la llegada supera el horizonte del pronóstico.' : '');
    if (/noche|oscur|amanec|anochec|sol/.test(q)) {
      const n = tr.filter(p => p.items.some(i => i.k === 'noche'));
      return n.length ? `Navegarás de noche desde las ${esc(fmtDate(n[0].t))} (${Math.round(100 * n.length / tr.length)}% del trayecto). ${esc(risk.ADVICE.noche)}` : 'Toda la travesía transcurre de día.';
    }
    if (/temperatura|agua|frio|calor/.test(q)) {
      const c = tr[0].c;
      return `Aire: ${r1(c.temp)} °C. Agua: ${c.sst != null ? r1(c.sst) + ' °C' : 'sin dato'}.` + (c.sst != null && c.sst < 15 ? ' ' + esc(risk.ADVICE.agua_fria) : '');
    }
    if (/llevar|checklist|lista|equipo|preparar|revisar/.test(q))
      return 'Antes de zarpar:' + list(['Parte oficial (AEMET, NOAA o servicio local) y avisos costeros', 'Plan de navegación entregado a alguien en tierra, con hora de llegada', 'Chalecos y arneses para todos, líneas de vida montadas', 'VHF probado (canal 16), radiobaliza/PLB, bengalas', 'Combustible, agua, baterías y luces de navegación', 'Puertos de refugio identificados a lo largo de la ruta', 'Cartas actualizadas y anuario de mareas: esta app no ve piedras aisladas ni zonas prohibidas']);
    const off = dayOffset(q);
    if (off != null) {
      const rows = originDay(S, off);
      if (!rows.length) return 'Ese día queda fuera del pronóstico.';
      const ws = rows.map(r => r.c.ws ?? 0), hs = rows.map(r => r.c.hs).filter(x => x != null), st = rows.filter(r => (r.c.code ?? 0) >= 95);
      return `En ${esc(S.O.name)} ese día: viento entre ${Math.round(Math.min(...ws))} y <b>${Math.round(Math.max(...ws))} kn</b>` +
        (hs.length ? `, olas hasta ${r1(Math.max(...hs))} m` : '') + (st.length ? `, tormentas desde las ${esc(fmtHour(st[0].t))}` : '') +
        '. Pregúntame "¿y si salgo ' + (off === 1 ? 'mañana' : 'ese día') + ' a las 9?" para ver la ruta completa.';
    }
    return 'Puedo responder sobre viento, rachas, olas, tormentas, niebla, lluvia, corrientes, noche, duración, peligros y la mejor hora para salir. También puedes preguntarme "¿y si salgo mañana a las 8?".';
  }

  SJ.chat = { answer, parsePos };
})(window.SJ);
