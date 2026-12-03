// Safe Journey — travesías compartidas con Supabase (varias personas, un mismo cuaderno de bitácora)
// La configuración (URL y clave pública del proyecto) está en js/config.js. Ambas son públicas por diseño:
// la seguridad la ponen las funciones de supabase/schema.sql, que exigen el código de la travesía.
window.SJ = window.SJ || {};
(function (SJ) {
  const C = window.SJ_CONFIG || {};
  const KEY = 'sj-share';
  const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin I, O, 0 ni 1 para no confundirlos: 32 símbolos
  const BUCKET = 'sj-photos';

  const enabled = () => !!(C.supabaseUrl && C.supabaseKey);
  function state() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } }
  function setState(s) { try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY); } catch (e) { /* nada */ } }

  function headers(extra) {
    const h = { apikey: C.supabaseKey, ...extra };
    if (String(C.supabaseKey).startsWith('eyJ')) h.Authorization = 'Bearer ' + C.supabaseKey; // clave «anon» antigua (JWT)
    return h;
  }
  async function fetchT(url, opt, ms = 20000) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
    try { return await fetch(url, { ...opt, signal: ctl.signal }); }
    catch (e) { throw new Error(ctl.signal.aborted ? 'El servidor de travesías no responde.' : 'Sin conexión con el servidor de travesías.'); }
    finally { clearTimeout(timer); }
  }
  async function rpc(fn, body) {
    const r = await fetchT(`${C.supabaseUrl}/rest/v1/rpc/${fn}`, { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
    const txt = await r.text();
    if (!r.ok) { let m = ''; try { m = JSON.parse(txt).message; } catch (e) { /* sin cuerpo */ } throw new Error(m || `El servidor de travesías respondió ${r.status}`); }
    return txt ? JSON.parse(txt) : null;
  }

  function newCode() { return [...crypto.getRandomValues(new Uint8Array(10))].map(x => ALPH[x & 31]).join(''); }
  const normCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const fmtCode = c => String(c).replace(/^(.{4})(.{4})(.{2})$/, '$1-$2-$3');
  const validCode = c => /^[A-Z0-9]{10}$/.test(c);
  const link = code => `${location.origin}${location.pathname}?t=${fmtCode(code)}`;

  async function create(data, author) {
    for (let k = 0; k < 3; k++) {
      const code = newCode();
      try { await rpc('sj_trip_create', { p_code: code, p_data: data }); setState({ code, author, since: '1970-01-01T00:00:00Z' }); return code; }
      catch (e) { if (!/duplicate|unique/i.test(e.message) || k === 2) throw e; }
    }
  }
  async function join(codeIn, author) {
    const code = normCode(codeIn);
    if (!validCode(code)) throw new Error('El código tiene 10 letras y números, por ejemplo 7K4Q-2M9P-XC.');
    const data = await rpc('sj_trip_get', { p_code: code });
    if (!data) throw new Error('No existe ninguna travesía con ese código. Revísalo con quien te lo pasó.');
    const prev = state();
    setState({ code, author, since: prev && prev.code === code ? prev.since : '1970-01-01T00:00:00Z' });
    return { code, data };
  }
  const leave = () => setState(null);

  async function uploadPhoto(code, id, blob) {
    const path = `${code}/${id}.jpg`;
    const r = await fetchT(`${C.supabaseUrl}/storage/v1/object/${BUCKET}/${path}`, { method: 'POST', headers: headers({ 'Content-Type': 'image/jpeg', 'Cache-Control': '31536000' }), body: blob }, 60000);
    if (!r.ok && r.status !== 409) { // 409: ya estaba subida (reintento tras perder la conexión)
      let m = ''; try { const j = await r.json(); m = j.message || j.error; } catch (e) { /* sin cuerpo */ }
      if (!/exists|duplicate/i.test(m)) throw new Error('No se pudo subir la foto' + (m ? ': ' + m : ''));
    }
    return path;
  }
  const photoURL = path => `${C.supabaseUrl}/storage/v1/object/public/${BUCKET}/${path}`;
  const putEntry = (code, entry) => rpc('sj_entry_put', { p_code: code, p_entry: entry });
  const pull = (code, since) => rpc('sj_entries', { p_code: code, p_since: since });
  const del = (code, id, author) => rpc('sj_entry_delete', { p_code: code, p_id: id, p_author: author });

  SJ.share = { enabled, state, setState, create, join, leave, uploadPhoto, photoURL, putEntry, pull, del, normCode, fmtCode, validCode, link };
})(window.SJ);
