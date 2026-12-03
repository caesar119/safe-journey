// Safe Journey — utilidades geográficas (millas náuticas, rumbos, formato)
window.SJ = window.SJ || {};
(function (SJ) {
  const R_NM = 3440.065;
  const rad = d => d * Math.PI / 180;
  const deg = r => r * 180 / Math.PI;

  function dist(a, b) {
    const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R_NM * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function bearing(a, b) {
    const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
    const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
    return (deg(Math.atan2(y, x)) + 360) % 360;
  }
  function angDiff(a, b) { let d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; }
  function lerp(a, b, t) { return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t }; }
  const PTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
  function compass(d) { return d == null || isNaN(d) ? '—' : PTS[Math.round(((d % 360) + 360) % 360 / 22.5) % 16]; }
  function dm(v, pos, neg) {
    const a = Math.abs(v), d = Math.floor(a), m = (a - d) * 60;
    return `${d}°${m.toFixed(1).padStart(4, '0')}'${v >= 0 ? pos : neg}`;
  }
  function fmtPos(p) { return `${dm(p.lat, 'N', 'S')} ${dm(p.lon, 'E', 'O')}`; }
  function beaufort(kn) {
    const lim = [1, 4, 7, 11, 17, 22, 28, 34, 41, 48, 56, 64];
    let f = 0; while (f < lim.length && kn >= lim[f]) f++; return f;
  }
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dfmt = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const hfmt = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit' });
  const fmtDate = t => dfmt.format(new Date(t));
  const fmtHour = t => hfmt.format(new Date(t));
  function fmtDur(h) {
    if (!isFinite(h)) return '—';
    const d = Math.floor(h / 24), hh = Math.floor(h % 24), m = Math.round((h % 1) * 60);
    return (d ? d + ' d ' : '') + hh + ' h' + (d ? '' : ' ' + String(m).padStart(2, '0') + ' min');
  }

  SJ.geo = { dist, bearing, angDiff, lerp, compass, fmtPos, beaufort, rad, esc, fmtDate, fmtHour, fmtDur };
})(window.SJ);
