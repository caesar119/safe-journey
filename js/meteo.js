// Safe Journey — cliente de las APIs de Open-Meteo y campo meteorológico interpolado
// APIs: Forecast, Marine y Geocoding (gratuitas, sin clave, CORS abierto).
window.SJ = window.SJ || {};
(function (SJ) {
  const FC = 'https://api.open-meteo.com/v1/forecast';
  const MAR = 'https://marine-api.open-meteo.com/v1/marine';
  const GEO = 'https://geocoding-api.open-meteo.com/v1/search';

  async function getJSON(url, tries = 3) {
    let r = await fetch(url);
    // Reintento ante saturación temporal del servicio (5xx); el límite por minuto (429) no se reintenta.
    for (let k = 1; k < tries && r.status >= 500; k++) { await new Promise(res => setTimeout(res, 1500 * k)); r = await fetch(url); }
    if (!r.ok) {
      let msg = '';
      try { msg = (await r.json()).reason; } catch (e) { /* sin cuerpo */ }
      throw new Error(msg || `Open-Meteo respondió ${r.status}`);
    }
    return r.json();
  }
  const qs = pts => 'latitude=' + pts.map(p => p.lat.toFixed(4)).join(',') + '&longitude=' + pts.map(p => p.lon.toFixed(4)).join(',');
  const arr = x => Array.isArray(x) ? x : [x];

  async function geocode(name) {
    const j = await getJSON(`${GEO}?name=${encodeURIComponent(name)}&count=6&language=es&format=json`);
    return (j.results || []).map(r => ({ name: r.name, region: [r.admin1, r.country].filter(Boolean).join(', '), lat: r.latitude, lon: r.longitude }));
  }

  async function sun(p, days) {
    const j = await getJSON(`${FC}?latitude=${p.lat.toFixed(3)}&longitude=${p.lon.toFixed(3)}&daily=sunrise,sunset&timezone=GMT&forecast_days=${days}`);
    return j.daily.time.map((_, i) => ({
      rise: j.daily.sunrise[i] ? Date.parse(j.daily.sunrise[i] + 'Z') : null,
      set: j.daily.sunset[i] ? Date.parse(j.daily.sunset[i] + 'Z') : null
    }));
  }

  const WV = 'wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility,weather_code,precipitation,cape,temperature_2m,pressure_msl';
  const MV = 'wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_period,ocean_current_velocity,ocean_current_direction,sea_surface_temperature,sea_level_height_msl';

  // Descarga una malla regular nx × ny y devuelve un "campo" que se consulta en (lat, lon, t).
  async function field(b, nx, ny, days) {
    const pts = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++)
      pts.push({ lat: b.latMin + (b.latMax - b.latMin) * j / (ny - 1), lon: b.lonMin + (b.lonMax - b.lonMin) * i / (nx - 1) });
    const [w, m] = await Promise.all([
      getJSON(`${FC}?${qs(pts)}&hourly=${WV}&wind_speed_unit=kn&timezone=GMT&forecast_days=${days}`),
      getJSON(`${MAR}?${qs(pts)}&hourly=${MV}&timezone=GMT&forecast_days=${days}&cell_selection=sea`).catch(() => null)
    ]);
    const wa = arr(w).map(x => x.hourly), ma = m ? arr(m).map(x => x.hourly) : null;
    const times = wa[0].time.map(s => Date.parse(s + 'Z'));
    // Alinear la serie marina por hora
    let mIdx = null;
    if (ma) { const pos = new Map(ma[0].time.map((s, k) => [Date.parse(s + 'Z'), k])); mIdx = times.map(t => pos.has(t) ? pos.get(t) : -1); }
    const f = makeField(b, nx, ny, times, wa, ma, mIdx);
    f.fetched = Date.now();
    return f;
  }

  function makeField(b, nx, ny, times, wa, ma, mIdx) {
    const n = times.length, t0 = times[0], tEnd = times[n - 1];
    const dlat = (b.latMax - b.latMin) / (ny - 1), dlon = (b.lonMax - b.lonMin) / (nx - 1);
    const hour = t => Math.max(0, Math.min(n - 1, Math.round((t - t0) / 36e5)));

    function corners(lat, lon) {
      const fx = Math.max(0, Math.min(nx - 1.0001, (lon - b.lonMin) / dlon));
      const fy = Math.max(0, Math.min(ny - 1.0001, (lat - b.latMin) / dlat));
      const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
      return [[j * nx + i, (1 - u) * (1 - v)], [j * nx + i + 1, u * (1 - v)], [(j + 1) * nx + i, (1 - u) * v], [(j + 1) * nx + i + 1, u * v]];
    }
    function val(src, key, cs, h) {
      if (!src) return null;
      let s = 0, ws = 0;
      for (const [k, w] of cs) { const x = src[k][key]?.[h]; if (x != null && w > 0) { s += x * w; ws += w; } }
      return ws > 0 ? s / ws : null;
    }
    function dir(src, key, cs, h) {
      if (!src) return null;
      let x = 0, y = 0, ok = false;
      for (const [k, w] of cs) { const d = src[k][key]?.[h]; if (d != null && w > 0) { x += Math.sin(SJ.geo.rad(d)) * w; y += Math.cos(SJ.geo.rad(d)) * w; ok = true; } }
      return ok ? (Math.atan2(x, y) * 180 / Math.PI + 360) % 360 : null;
    }
    function maxv(src, key, cs, h) {
      let m = null;
      for (const [k, w] of cs) { const x = src[k][key]?.[h]; if (x != null && w > 0.05) m = m == null ? x : Math.max(m, x); }
      return m;
    }

    function at(lat, lon, t) {
      const cs = corners(lat, lon), h = hour(t), mh = mIdx ? mIdx[h] : -1;
      const mm = mh >= 0 ? ma : null;
      return {
        h, out: t > tEnd + 18e5,
        ws: val(wa, 'wind_speed_10m', cs, h), wd: dir(wa, 'wind_direction_10m', cs, h), wg: val(wa, 'wind_gusts_10m', cs, h),
        vis: val(wa, 'visibility', cs, h), code: maxv(wa, 'weather_code', cs, h), pr: val(wa, 'precipitation', cs, h),
        cape: val(wa, 'cape', cs, h), temp: val(wa, 'temperature_2m', cs, h), pres: val(wa, 'pressure_msl', cs, h),
        hs: val(mm, 'wave_height', cs, mh), wvd: dir(mm, 'wave_direction', cs, mh), tp: val(mm, 'wave_period', cs, mh),
        sw: val(mm, 'swell_wave_height', cs, mh), swp: val(mm, 'swell_wave_period', cs, mh),
        cur: val(mm, 'ocean_current_velocity', cs, mh), curd: dir(mm, 'ocean_current_direction', cs, mh),
        sst: val(mm, 'sea_surface_temperature', cs, mh), tide: val(mm, 'sea_level_height_msl', cs, mh)
      };
    }
    return { at, hour, t0, tEnd, n, times, hasMarine: !!ma };
  }

  // Altura del mar (marea + efecto meteorológico, m sobre el nivel medio) en puntos concretos, hora a hora.
  async function tide(pts, days) {
    const j = await getJSON(`${MAR}?${qs(pts)}&hourly=sea_level_height_msl&timezone=GMT&forecast_days=${days}&cell_selection=sea`);
    return arr(j).map(x => ({ t: x.hourly.time.map(s => Date.parse(s + 'Z')), h: x.hourly.sea_level_height_msl }));
  }

  SJ.meteo = { geocode, sun, field, tide };
})(window.SJ);
