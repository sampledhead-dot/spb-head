/* proj.js — guardar y abrir proyectos del Sample Pack Builder (26.12.38)
 * «Mis proyectos» en IndexedDB «spb-projects» (store «p», keyPath «name»; entra en la copia de datos de sh-core)
 * y archivo .spbproj para llevarlo a otro dispositivo.
 * Formato .spbproj: «SPBPRJ1» + u32 largo del JSON + JSON + datos binarios (Float32 de cada sample, Int16 de la pista original).
 * Guarda: modo (canción o separar sonidos), samples con su audio, marcados, cambios de categoría, nombre del pack,
 * datos del análisis y —en «Separar sonidos», si se quiere— la pista original en mono para seguir corrigiendo cortes. */
'use strict';
const PJ = { name: null, withSrc: true };
const PJDB = {
  open() { return new Promise((ok, ko) => { const q = indexedDB.open('spb-projects', 1); q.onupgradeneeded = () => q.result.createObjectStore('p', { keyPath: 'name' }); q.onsuccess = () => ok(q.result); q.onerror = () => ko(q.error); }); },
  async tx(mode, fn) { const db = await this.open(); return new Promise((ok, ko) => { const t = db.transaction('p', mode), st = t.objectStore('p'); let r; const q = fn(st); if (q) q.onsuccess = () => (r = q.result); t.oncomplete = () => { db.close(); ok(r); }; t.onerror = () => { db.close(); ko(t.error); }; t.onabort = () => { db.close(); ko(t.error || new Error('Sin espacio para guardar')); }; }); },
  list() { return this.tx('readonly', (s) => s.getAll()).then((a) => (a || []).map(({ blob, ...m }) => m).sort((x, y) => y.ts - x.ts)); },
  get(n) { return this.tx('readonly', (s) => s.get(n)); },
  put(rec) { return this.tx('readwrite', (s) => s.put(rec)); },
  del(n) { return this.tx('readwrite', (s) => s.delete(n)); },
};
async function pjBuild(withSrc) {
  const bins = []; let off = 0;
  const addBin = (ta) => { const u = new Uint8Array(ta.buffer, ta.byteOffset, ta.byteLength); bins.push(u); const r = { o: off, n: ta.length, t: ta.constructor.name }; off += u.byteLength; return r; };
  const sm = samples.map((s) => { const o = {}; for (const k in s) { const v = s[k]; if (v instanceof Float32Array) o[k] = { __b: addBin(v) }; else o[k] = v; } return o; });
  const J = { v: 1, app: VERSION, ts: Date.now(), mode: MODE, pack: $('#packname2').value, samples: sm, excluded: [...excluded], overrides, warns: lastWarns || [] };
  if (MODE === 'cut') {
    J.cut = { name: CUT.name, info: CUT.info, note: { prefix: CAT.note.prefix, title: CAT.note.title } };
    if (withSrc && CUT.src) {          // pista original en mono, 16 bit (lo único que usan los cortes)
      const { L, R, sr } = CUT.src, n = L.length, m = new Int16Array(n);
      for (let i = 0; i < n; i++) { const v = R ? (L[i] + R[i]) * 0.5 : L[i]; m[i] = Math.max(-32768, Math.min(32767, Math.round(v * 32767))); }
      J.cut.src = { sr, b: addBin(m) };
    }
  } else { J.song = song; J.sepMethod = sepMethod; J.chosen = chosen ? chosen.name : ''; }
  const js = new TextEncoder().encode(JSON.stringify(J)), head = new Uint8Array(11);
  head.set(new TextEncoder().encode('SPBPRJ1')); new DataView(head.buffer).setUint32(7, js.length, true);
  return new Blob([head, js, ...bins], { type: 'application/octet-stream' });
}
async function pjLoad(blob) {
  const ab = await blob.arrayBuffer(), u = new Uint8Array(ab);
  if (new TextDecoder().decode(u.subarray(0, 7)) !== 'SPBPRJ1') throw new Error('No es un proyecto del Sample Pack Builder (.spbproj)');
  const jl = new DataView(ab).getUint32(7, true), J = JSON.parse(new TextDecoder().decode(u.subarray(11, 11 + jl))), base = 11 + jl;
  const bin = (r) => { const C = window[r.t] || Float32Array; return new C(ab.slice(base + r.o, base + r.o + r.n * C.BYTES_PER_ELEMENT)); };
  stopPlay(); showError('');
  const sm = J.samples.map((o) => { const s = {}; for (const k in o) { const v = o[k]; s[k] = v && typeof v === 'object' && v.__b ? bin(v.__b) : v; } return s; });
  samples = sm;
  if (J.mode === 'cut') {
    MODE = 'cut'; CUT.file = null; CUT.buf = null; CUT.name = J.cut.name; CUT.info = J.cut.info; CUT.undo = [];
    if (J.cut.note) { CAT.note.prefix = J.cut.note.prefix; CAT.note.title = J.cut.note.title; }
    CUT.src = null;
    if (J.cut.src) { const m = bin(J.cut.src.b), L = new Float32Array(m.length); for (let i = 0; i < m.length; i++) L[i] = m[i] / 32768; CUT.src = { L, R: null, sr: J.cut.src.sr }; }
    $('#cpack').value = J.pack || ''; renderCut(CUT.info);
  } else {
    song = J.song; sepMethod = J.sepMethod || ''; chosen = J.chosen ? { name: J.chosen } : null; stemsLost = true;
    $('#packname').value = J.pack || ''; render(J.warns || []);
    const rp = $('#reproc'); if (rp) { rp.disabled = true; rp.title = 'Al abrir un proyecto guardado no están los stems: para reanalizar, vuelve a analizar la canción'; }
  }
  excluded = new Set(J.excluded || []); overrides = J.overrides || {};
  $('#packname2').value = J.pack || $('#packname2').value; renderGroups(); refresh();
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === (J.mode === 'cut' ? 'cut' : 'song')));
}
let stemsLost = false;
const pjSize = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
async function pjSave(name, withSrc) {
  const blob = await pjBuild(withSrc);
  await PJDB.put({ name, ts: Date.now(), size: blob.size, mode: MODE, n: samples.length, src: MODE === 'cut' && withSrc && !!CUT.src, blob });
  PJ.name = name; PJ.withSrc = withSrc; pjBtn(); return blob;
}
function pjBtn() { const b = $('#pjsave'); if (b) b.title = PJ.name ? 'Guardar encima de «' + PJ.name + '» (Ctrl+S) · Mayús+clic: guardar como' : 'Guardar el proyecto para seguir otro día (Ctrl+S)'; }
async function pjQuick(e) {
  if (!samples.length) return showError('Todavía no hay nada que guardar.');
  if (!PJ.name || (e && e.shiftKey)) return pjSheet(true);
  try { setDockMsg('Guardando…'); await pjSave(PJ.name, PJ.withSrc); setDockMsg('Guardado «' + PJ.name + '» ' + new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })); }
  catch (err) { showError('No se pudo guardar: ' + (err.message || err) + '. Prueba a guardarlo sin la pista original o descarga el archivo.'); }
}
async function pjSheet(saveFirst) {
  const box = $('#pj'); box.hidden = false;
  const has = samples.length > 0 && !$('#res').hidden;
  $('#pjsavebox').hidden = !has;
  $('#pjname').value = PJ.name || $('#packname2').value || ''; $('#pjsrc').checked = PJ.withSrc;
  $('#pjsrcrow').hidden = !(MODE === 'cut' && CUT.src);
  if (MODE === 'cut' && CUT.src) $('#pjsrcinfo').textContent = '(+' + pjSize(CUT.src.L.length * 2) + ')';
  await pjList();
  if (saveFirst && has) setTimeout(() => $('#pjname').focus(), 50);
}
async function pjList() {
  const ul = $('#pjlist'); let L = []; try { L = await PJDB.list(); } catch (e) { ul.innerHTML = '<div class="hint">No se pueden guardar proyectos en este navegador (' + (e.message || e) + ').</div>'; return; }
  if (!L.length) { ul.innerHTML = '<div class="hint">Todavía no hay proyectos guardados.</div>'; return; }
  ul.innerHTML = '';
  for (const m of L) {
    const r = document.createElement('div'); r.className = 'pjrow';
    r.innerHTML = `<div style="flex:1;min-width:0"><b></b><small></small></div><button class="small" data-a="op">Abrir</button><button class="small" data-a="dl" title="Descargar el archivo .spbproj">⬇</button><button class="small" data-a="rn" title="Cambiar el nombre">✎</button><button class="small" data-a="rm" title="Borrar">🗑</button>`;
    r.querySelector('b').textContent = m.name + (m.name === PJ.name ? ' (abierto)' : '');
    r.querySelector('small').textContent = (m.mode === 'cut' ? 'Separar sonidos' : 'Canción → pack') + ' · ' + (m.n || 0) + ' samples · ' + pjSize(m.size || 0) + (m.mode === 'cut' ? (m.src ? ' · con la pista original' : ' · sin la pista original') : '') + ' · ' + new Date(m.ts).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
    r.querySelector('[data-a=op]').onclick = async () => {
      if (samples.length && !$('#res').hidden && !confirm('¿Abrir «' + m.name + '»? Lo que no hayas guardado de lo que tienes ahora se perderá.')) return;
      try { const rec = await PJDB.get(m.name); $('#pj').hidden = true; await pjLoad(rec.blob); PJ.name = m.name; PJ.withSrc = m.mode !== 'cut' || !!m.src; pjBtn(); setDockMsg('Abierto «' + m.name + '»'); }
      catch (e) { showError('No se pudo abrir: ' + (e.message || e)); reportError(e, 'abrir proyecto'); }
    };
    r.querySelector('[data-a=dl]').onclick = async () => { const rec = await PJDB.get(m.name); saveBlobAs(rec.blob, safeName(m.name) + '.spbproj'); };
    r.querySelector('[data-a=rn]').onclick = () => pjInline(r, m.name, async (nn) => { if (nn === m.name) return; if ((await PJDB.list()).some((x) => x.name === nn)) return alertLine(r, 'Ya hay uno con ese nombre'); const rec = await PJDB.get(m.name); rec.name = nn; await PJDB.put(rec); await PJDB.del(m.name); if (PJ.name === m.name) PJ.name = nn; pjBtn(); pjList(); });
    r.querySelector('[data-a=rm]').onclick = async () => { if (!confirm('¿Borrar el proyecto «' + m.name + '»?')) return; await PJDB.del(m.name); if (PJ.name === m.name) { PJ.name = null; pjBtn(); } pjList(); };
    ul.appendChild(r);
  }
}
function pjInline(row, cur, done) {          // cambiar el nombre sin prompt()
  const d = row.querySelector('div'), old = d.innerHTML, i = document.createElement('input'); i.type = 'text'; i.value = cur; i.maxLength = 60; i.style.width = '100%';
  d.innerHTML = ''; d.appendChild(i); i.focus(); i.select();
  const fin = async (ok) => { const v = i.value.trim(); d.innerHTML = old; if (ok && v) await done(v); };
  i.onkeydown = (e) => { if (e.key === 'Enter') fin(true); if (e.key === 'Escape') fin(false); }; i.onblur = () => fin(true);
}
function alertLine(row, t) { const s = row.querySelector('small'); if (s) { s.textContent = t; s.style.color = 'var(--bad)'; } }
(function initPj() {
  if (!$('#pj')) return;
  $('#pjsave').onclick = (e) => pjQuick(e);
  $('#pjopen').onclick = () => pjSheet(false); $('#pjopen2').onclick = () => pjSheet(false);
  $('#pjclose').onclick = () => ($('#pj').hidden = true);
  $('#pj').addEventListener('click', (e) => { if (e.target.id === 'pj') $('#pj').hidden = true; });
  $('#pjgo').onclick = async () => {
    const nm = $('#pjname').value.trim(); if (!nm) return $('#pjname').focus();
    const ex = (await PJDB.list()).some((x) => x.name === nm);
    if (ex && nm !== PJ.name && !confirm('Ya hay un proyecto «' + nm + '». ¿Guardar encima?')) return;
    try { $('#pjgo').disabled = true; $('#pjgo').textContent = 'Guardando…'; await pjSave(nm, MODE === 'cut' ? $('#pjsrc').checked : true); $('#pj').hidden = true; setDockMsg('Guardado «' + nm + '»'); }
    catch (err) { showError('No se pudo guardar: ' + (err.message || err) + '. Prueba sin la pista original o con «Descargar archivo».'); }
    finally { $('#pjgo').disabled = false; $('#pjgo').textContent = 'Guardar'; }
  };
  $('#pjname').onkeydown = (e) => { if (e.key === 'Enter') $('#pjgo').click(); };
  $('#pjfile').onclick = async () => { try { const blob = await pjBuild(MODE === 'cut' ? $('#pjsrc').checked : true); saveBlobAs(blob, safeName($('#pjname').value.trim() || $('#packname2').value || 'proyecto') + '.spbproj'); } catch (e) { showError('No se pudo preparar el archivo: ' + (e.message || e)); } };
  const fi = $('#pjin');
  $('#pjload').onclick = () => fi.click();
  fi.onchange = async () => {
    const f = fi.files[0]; fi.value = ''; if (!f) return;
    if (samples.length && !$('#res').hidden && !confirm('¿Abrir «' + f.name + '»? Lo que no hayas guardado de lo que tienes ahora se perderá.')) return;
    try { $('#pj').hidden = true; await pjLoad(f); PJ.name = null; pjBtn(); setDockMsg('Abierto «' + f.name + '» (para tenerlo en «Mis proyectos», guárdalo)'); }
    catch (e) { showError('No se pudo abrir: ' + (e.message || e)); }
  };
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's' && !$('#res').hidden) { e.preventDefault(); if (e.shiftKey) pjSheet(true); else pjQuick(); } });
  $('#newbtn').addEventListener('click', () => { PJ.name = null; pjBtn(); });
  pjBtn();
})();
