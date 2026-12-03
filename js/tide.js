// Safe Journey — mareas (Open-Meteo Marine, variable sea_level_height_msl: marea astronómica + efecto meteorológico, m sobre el nivel medio)
// Pensado para el Cantábrico, Galicia, golfo de Cádiz y Atlántico; en el Mediterráneo la marea es de pocos centímetros y se ignora.
// El modelo tiene unos 8 km de resolución: en rías, estuarios y dársenas la carrera real suele ser mayor. Es orientativo.
window.SJ = window.SJ || {};
(function (SJ) {
  const { geo } = SJ;
  const { fmtHour } = geo;
  const r1 = x => x == null ? '—' : ((Math.round(x * 10) / 10) || 0).toLocaleString('es-ES');
  const MIN_RANGE = 0.5;   // m: por debajo, la marea no es relevante para navegar
  const NEAR_LW = 1.5 * 36e5; // salir o llegar a menos de 1 h 30 min de la bajamar

  // Pleamares y bajamares: extremos locales de la serie horaria, afinados con una parábola.
  function extremes(t, h) {
    const out = [];
    for (let k = 1; k < h.length - 1; k++) {
      const a = h[k - 1], b = h[k], c = h[k + 1];
      if (a == null || b == null || c == null) continue;
      const hw = b >= a && b > c, lw = b <= a && b < c;
      if (!hw && !lw) continue;
      const A = (a - 2 * b + c) / 2, B = (c - a) / 2;
      const dx = A ? Math.max(-0.5, Math.min(0.5, -B / (2 * A))) : 0;
      out.push({ type: hw ? 'HW' : 'LW', t: t[k] + dx * 36e5, h: A ? b - B * B / (4 * A) : b });
    }
    // Quita oscilaciones pequeñas (ruido meteorológico) que no son una marea real
    const clean = [];
    for (const e of out) {
      const p = clean[clean.length - 1];
      if (p && p.type === e.type) { if ((e.type === 'HW') === (e.h > p.h)) clean[clean.length - 1] = e; continue; }
      if (p && Math.abs(p.h - e.h) < 0.1) { clean.pop(); continue; }
      clean.push(e);
    }
    return clean;
  }

  function portTide(p, s) {
    const ok = s.h.filter(x => x != null);
    if (ok.length < 24) return { name: p.name, active: false, nodata: true };
    const min = Math.min(...ok), max = Math.max(...ok);
    return { name: p.name, lat: p.lat, lon: p.lon, t: s.t, h: s.h, min, max, range: max - min, active: max - min >= MIN_RANGE, ext: extremes(s.t, s.h) };
  }

  async function load(S, days) {
    const [o, d] = await SJ.meteo.tide([S.O, S.D], days);
    return { O: portTide(S.O, o), D: portTide(S.D, d) };
  }

  function heightAt(P, t) {
    const k = (t - P.t[0]) / 36e5, i = Math.floor(k), u = k - i;
    if (i < 0 || i >= P.t.length - 1) return null;
    const a = P.h[i], b = P.h[i + 1];
    return a == null || b == null ? (a ?? b) : a + (b - a) * u;
  }

  function stage(P, t) {
    const prev = [...P.ext].reverse().find(e => e.t <= t), next = P.ext.find(e => e.t > t);
    const h = heightAt(P, t);
    const rising = next ? next.type === 'HW' : prev ? prev.type === 'LW' : null;
    const lws = P.ext.filter(e => e.type === 'LW');
    const lw = lws.reduce((b, e) => (!b || Math.abs(e.t - t) < Math.abs(b.t - t) ? e : b), null);
    const hws = P.ext.filter(e => e.type === 'HW');
    const hw = hws.reduce((b, e) => (!b || Math.abs(e.t - t) < Math.abs(b.t - t) ? e : b), null);
    const cycle = lw && hw ? Math.abs(hw.h - lw.h) : P.range;
    return { h, rising, prev, next, lw, cycle };
  }

  // Agua extra sobre la bajamar más baja prevista en ese punto (la batimetría se toma como referida a la bajamar, como las cartas).
  function credit(S, lat, lon, t) {
    if (!S.tide || !(S.tide.O.active || S.tide.D.active)) return null;
    const now = S.F.at(lat, lon, t).tide;
    if (now == null) return null;
    let min = Infinity;
    for (const tt of S.F.times) { const v = S.F.at(lat, lon, tt).tide; if (v != null && v < min) min = v; }
    return isFinite(min) ? Math.max(0, now - min) : null;
  }

  // Avisos de marea para la salida y la llegada de una simulación.
  function assess(S, sim) {
    const T = S.tide;
    if (!T) return null;
    const parts = [];
    let lv = 0, pos = S.D, t = sim.arr;
    const one = (P, when, label, prep, port) => {
      if (!P.active) return;
      const st = stage(P, when);
      if (st.h == null) return;
      const nearLw = st.lw && Math.abs(st.lw.t - when) <= NEAR_LW && st.cycle >= 1.5;
      const nx = st.next ? `; ${st.next.type === 'HW' ? 'pleamar' : 'bajamar'} a las ${fmtHour(st.next.t)} (${r1(st.next.h)} m)` : '';
      if (nearLw) {
        parts.push(`${label} ${prep} ${port.name} cerca de la bajamar (${fmtHour(st.lw.t)}, carrera ${r1(st.cycle)} m): mínimo de agua en la bocana y los canales`);
        if (lv < 1) { lv = 1; pos = port; t = when; }
      } else parts.push(`${label} ${prep} ${port.name} con la marea ${st.rising ? 'subiendo' : 'bajando'} (${r1(st.h)} m sobre el nivel medio${nx})`);
    };
    one(T.O, sim.dep, 'Sales', 'de', S.O);
    one(T.D, sim.arr, 'Llegas', 'a', S.D);
    if (!parts.length) return null;
    return { k: 'marea', lv, txt: parts.join('. '), t0: sim.dep, t1: sim.arr, t, pos };
  }

  SJ.tide = { load, extremes, heightAt, stage, credit, assess, MIN_RANGE };
})(window.SJ);
