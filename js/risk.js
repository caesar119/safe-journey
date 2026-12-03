// Safe Journey — modelo de velocidad del barco y evaluación de peligros
// Niveles: 0 bien · 1 precaución · 2 peligro · 3 extremo (no navegar)
window.SJ = window.SJ || {};
(function (SJ) {
  const { angDiff, rad, beaufort, compass } = SJ.geo;

  // Umbrales según eslora, tipo y experiencia. Orientativos: cada barco y tripulación es distinto.
  function limits(boat) {
    if (boat._lim) return boat._lim;
    const L = boat.len, e = { novato: 0.8, intermedio: 1, experto: 1.15 }[boat.exp] || 1;
    const f = e * (boat.type === 'motor' ? 0.9 : 1);
    const wc = (L < 8 ? 15 : L < 12 ? 19 : 23) * f;
    const wd = Math.min(40, (L < 8 ? 22 : L < 12 ? 27 : 32) * f);
    const wx = (L >= 12 && boat.exp === 'experto') ? 41 : 34; // temporal F8 / F9
    boat._lim = {
      wc, wd, wx, gc: wc + 8, gd: wd + 10,
      hc: Math.max(0.8, 0.17 * L) * f, hd: Math.max(1.4, 0.3 * L) * f, hx: Math.max(2.5, 0.45 * L) * f
    };
    return boat._lim;
  }

  function hullSpeed(boat) { const lwlFt = boat.len * 0.85 * 3.281; return 1.34 * Math.sqrt(lwlFt); }

  // Velocidad efectiva sobre el fondo (nudos) siguiendo el rumbo hdg.
  // Velocidad y modo de propulsión ({ v, motor }) siguiendo el rumbo hdg.
  function propulsion(boat, c, hdg) {
    let v, motor = false;
    const ws = c.ws ?? 10, twa = c.wd != null ? angDiff(hdg, c.wd) : 90;
    if (boat.type === 'motor') { v = boat.cruise; motor = true; }
    else {
      // Polar simplificada; con TWA < 35° se usa la velocidad efectiva dando bordos (VMG).
      const pol = twa < 35 ? 0.5 : twa < 50 ? 0.75 : twa < 70 ? 0.92 : twa < 140 ? 1 : twa < 165 ? 0.92 : 0.82;
      const wf = ws < 3 ? 0 : ws < 6 ? 0.5 : ws < 10 ? 0.8 : ws < 22 ? 1 : ws < 30 ? 0.85 : 0.65;
      v = Math.min(boat.cruise * pol * wf, hullSpeed(boat));
      if (boat.motor && v < boat.mspd * 0.9) { v = boat.mspd; motor = true; } // motor-velero
    }
    if (c.hs != null) {
      const head = c.wvd != null ? Math.cos(rad(angDiff(hdg, c.wvd))) : 0; // 1 = olas de proa
      const pen = Math.max(0, c.hs - 0.5) * (0.1 + 0.08 * head) * (10 / Math.max(6, boat.len));
      v *= Math.max(0.35, 1 - pen);
    }
    if (c.cur != null && c.curd != null) v += (c.cur / 1.852) * Math.cos(rad(hdg - c.curd));
    return { v: Math.max(0.6, v), motor };
  }
  const speed = (boat, c, hdg) => propulsion(boat, c, hdg).v;

  function isNight(t, sun) {
    if (!sun) return false;
    const d = sun.find(s => s.rise && s.set && t >= s.rise - 12 * 36e5 && t < s.rise + 12 * 36e5);
    if (!d) return false;
    return t < d.rise || t > d.set;
  }

  // Versión rápida (solo nivel) para el enrutador.
  function level(boat, c) {
    const L = limits(boat); let lv = 0;
    const up = x => { if (x > lv) lv = x; };
    if (c.ws != null) up(c.ws >= L.wx ? 3 : c.ws >= L.wd ? 2 : c.ws >= L.wc ? 1 : 0);
    if (c.wg != null) up(c.wg >= L.gd ? 2 : c.wg >= L.gc ? 1 : 0);
    if (c.hs != null) {
      up(c.hs >= L.hx ? 3 : c.hs >= L.hd ? 2 : c.hs >= L.hc ? 1 : 0);
      if (c.hs >= 1 && c.tp && c.tp < 2.2 * c.hs + 2 && c.hs >= L.hc * 0.7) up(1);
    }
    if (c.code != null) up(c.code === 99 ? 3 : c.code >= 95 ? 2 : 0);
    if (c.vis != null) up(c.vis < 1000 ? 2 : c.vis < 3000 ? 1 : 0);
    if (c.pr != null && c.pr >= 6) up(1);
    return lv;
  }

  const ADVICE = {
    viento: 'Toma rizos antes de que haga falta, trinca todo en cubierta y ten pensado un puerto de refugio.',
    rachas: 'Ajusta el trapo a las rachas, no al viento medio. Cuidado con las trasluchadas involuntarias.',
    olas: 'Arnés y líneas de vida, tambuchos cerrados y evita llevar la mar de través.',
    mar_corta: 'Mar corta y empinada: reduce velocidad y toma la ola a 30–45° por la amura.',
    tormenta: 'Riesgo de rayos y reventones: aléjate de mástil y obenques, desconecta electrónica no esencial y busca refugio.',
    granizo: 'Tormenta severa con granizo prevista: no salgas a navegar en esa franja.',
    niebla: 'Luces de navegación, señales acústicas, radar/AIS y vigía permanente; reduce velocidad.',
    visibilidad: 'Visibilidad reducida: refuerza la guardia y usa AIS/radar si lo tienes.',
    lluvia: 'Chubascos fuertes: suelen traer rachas y mala visibilidad.',
    inestable: 'Atmósfera inestable: vigila nubes de desarrollo vertical, sobre todo por la tarde.',
    contracorriente: 'Viento contra corriente levanta mar empinada, especialmente en estrechos y cabos.',
    presion: 'Caída rápida de presión: señal de empeoramiento. Revisa el parte oficial antes de comprometerte.',
    noche: 'Luces de navegación, guardias organizadas, chalecos con luz y AIS.',
    calma: 'Poco viento: lleva combustible de sobra o considera retrasar la salida.',
    cenida: 'Ceñida: más millas, más escora y más cansancio. Planifica bordos y descansos.',
    agua_fria: 'Agua fría: una caída al agua es crítica. Chaleco siempre y maniobra de hombre al agua ensayada.',
    fuera: 'Parte de la travesía queda fuera del horizonte de pronóstico: vuelve a consultar durante la navegación.',
    bajos: 'Poco fondo para tu calado más el margen: compruébalo en la carta, ten en cuenta la marea y la mar (la ola reduce el agua bajo la quilla) y vigila la sonda.',
    combustible: 'Reposta antes de salir o planifica una escala para repostar. Calcula siempre con un tercio de reserva: con mar de proa y corriente en contra el consumo sube mucho.',
    entrada: 'Entra y sal siguiendo la bocana, el balizamiento y la carta del puerto.',
    marea: 'Confirma horas y alturas en el anuario de mareas del puerto (Puertos del Estado o IHM): el modelo es de mar abierto y en rías, estuarios y dársenas la carrera real suele ser mayor. Con marea vaciante contra el viento la mar se levanta en barras y bocanas.',
    varada: 'Menos agua que tu calado según EMODnet: riesgo de varada. Rodea la zona con la carta en la mano o entra solo con marea y a poca máquina.'
  };
  const TITLE = {
    viento: 'Viento fuerte', rachas: 'Rachas', olas: 'Oleaje', mar_corta: 'Mar corta', tormenta: 'Tormentas', granizo: 'Granizo',
    niebla: 'Niebla', visibilidad: 'Visibilidad reducida', lluvia: 'Lluvia intensa', inestable: 'Inestabilidad',
    contracorriente: 'Viento contra corriente', presion: 'Caída de presión', noche: 'Navegación nocturna', calma: 'Calmas',
    cenida: 'Ceñida', agua_fria: 'Agua fría', fuera: 'Fuera de pronóstico', bajos: 'Poco fondo', varada: 'Riesgo de varada', marea: 'Marea', entrada: 'Entrada a puerto', combustible: 'Combustible'
  };

  // Evaluación detallada de un punto de la travesía.
  function assess(boat, c, hdg, t, ctx) {
    const L = limits(boat), items = [];
    const add = (k, lv, txt, val) => items.push({ k, lv, txt, val });
    const r1 = x => Math.round(x * 10) / 10;
    if (c.ws != null) {
      const f = beaufort(c.ws);
      if (c.ws >= L.wc) add('viento', c.ws >= L.wx ? 3 : c.ws >= L.wd ? 2 : 1, `${Math.round(c.ws)} kn del ${compass(c.wd)} (fuerza ${f})`, c.ws);
      if (boat.type === 'vela' && c.ws < 4) add('calma', boat.motor ? 0 : 1, `Solo ${Math.round(c.ws)} kn de viento`, c.ws);
      if (boat.type === 'vela' && c.wd != null && angDiff(hdg, c.wd) < 45 && c.ws >= 12) add('cenida', 0, `Viento de proa (${Math.round(c.ws)} kn del ${compass(c.wd)})`, c.ws);
    }
    if (c.wg != null && c.wg >= L.gc) add('rachas', c.wg >= L.gd ? 2 : 1, `Rachas de ${Math.round(c.wg)} kn`, c.wg);
    if (c.hs != null) {
      if (c.hs >= L.hc) add('olas', c.hs >= L.hx ? 3 : c.hs >= L.hd ? 2 : 1, `Olas de ${r1(c.hs)} m${c.tp ? `, periodo ${Math.round(c.tp)} s` : ''} del ${compass(c.wvd)}`, c.hs);
      if (c.hs >= 1 && c.tp && c.tp < 2.2 * c.hs + 2 && c.hs >= L.hc * 0.7) add('mar_corta', 1, `Ola de ${r1(c.hs)} m con solo ${Math.round(c.tp)} s de periodo`, c.hs / c.tp);
    }
    if (c.code != null && c.code >= 95) c.code === 99 || c.code === 96
      ? add(c.code === 99 ? 'granizo' : 'tormenta', c.code === 99 ? 3 : 2, c.code === 99 ? 'Tormenta con granizo fuerte' : 'Tormenta con posible granizo', c.code)
      : add('tormenta', 2, 'Tormenta eléctrica', c.code);
    if (c.vis != null && c.vis < 3000) add(c.vis < 1000 ? 'niebla' : 'visibilidad', c.vis < 1000 ? 2 : 1, `Visibilidad ${c.vis < 1000 ? Math.round(c.vis) + ' m' : r1(c.vis / 1000) + ' km'}`, -c.vis);
    if (c.pr != null && c.pr >= 6) add('lluvia', 1, `${r1(c.pr)} mm/h de lluvia`, c.pr);
    if (c.cape != null && c.cape >= 1200 && (c.code ?? 0) >= 61) add('inestable', 1, `CAPE ${Math.round(c.cape)} J/kg`, c.cape);
    if (c.cur != null && c.curd != null && c.wd != null && c.cur / 1.852 >= 1.2 && c.ws >= 12 && angDiff((c.wd + 180) % 360, c.curd) > 120)
      add('contracorriente', 1, `Corriente de ${r1(c.cur / 1.852)} kn contra ${Math.round(c.ws)} kn de viento`, c.cur);
    if (ctx && ctx.presPrev != null && c.pres != null && ctx.presPrev - c.pres >= 3)
      add('presion', 1, `La presión cae ${r1(ctx.presPrev - c.pres)} hPa en 3 h`, ctx.presPrev - c.pres);
    if (ctx && isNight(t, ctx.sun)) add('noche', boat.exp === 'novato' ? 1 : 0, 'Tramo de noche', 1);
    if (c.sst != null && c.sst < 15) add('agua_fria', 0, `Agua a ${r1(c.sst)} °C`, -c.sst);
    if (c.out) add('fuera', 0, 'Sin datos de pronóstico para esta hora', 1);
    const lv = items.reduce((m, x) => Math.max(m, x.lv), 0);
    return { lv, items };
  }

  SJ.risk = { limits, speed, propulsion, level, assess, isNight, ADVICE, TITLE, hullSpeed };
})(window.SJ);
