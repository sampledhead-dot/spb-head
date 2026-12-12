/* cut.js — pestaña «✂️ Separar sonidos» del Sample Pack Builder (26.12.35)
 * Una pista larga (vinilo de scratch, disco de breaks, notas de un instrumento…) → sonidos sueltos, sin repetidos.
 * Todo DSP propio en el navegador. Usa del app.js: samples, render bits (renderGroups, refresh, CATS…), makeZip, wav24, safeName.
 */
'use strict';
/* ---------------------------------------------------------------- categorías nuevas */
CATS.push(
  { key: 'fx', color: '#fb7185', folder: 'Scratch_FX', prefix: 'FX', numbered: true, title: 'Efectos y sonidos de scratch' },
  { key: 'note', color: '#a3e635', folder: 'Notas', prefix: 'Nota', numbered: false, title: 'Notas del instrumento' },
);
for (const c of CATS) CAT[c.key] = c;
let MODE = 'song', CUT = { file: null, buf: null, info: null };
const CUT_SR = 11025, HOP = 256, WIN = 512;
const NOTE_N = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTE_ES = { C: 'Do', 'C#': 'Do#', D: 'Re', 'D#': 'Re#', E: 'Mi', F: 'Fa', 'F#': 'Fa#', G: 'Sol', 'G#': 'Sol#', A: 'La', 'A#': 'La#', B: 'Si' };
const noteName = (m) => NOTE_N[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
const INSTR = { auto: 'Detectar', bass: 'Bajo', ac_guitar: 'Guitarra acústica', el_guitar: 'Guitarra eléctrica', upright: 'Contrabajo', keys: 'Teclado / piano',
  organ: 'Órgano', synth: 'Sintetizador', drums: 'Baterías (golpes sueltos)', banjo: 'Banjo', other: 'Otro' };
const INSTR_FILE = { bass: 'Bass', ac_guitar: 'AcGuitar', el_guitar: 'ElGuitar', upright: 'UprightBass', keys: 'Keys', organ: 'Organ', synth: 'Synth', banjo: 'Banjo' };
const yieldUI = () => new Promise((r) => setTimeout(r, 0));

/* ---------------------------------------------------------------- FFT (radix 2, en sitio) */
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const p = i + k, q = p + len / 2, tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr;
        re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

/* ---------------------------------------------------------------- análisis por tramas (11 025 Hz) */
function downMono(L, R, sr) {          // mezcla a mono y baja a 11 025 Hz (paso bajo de 2 polos + diezmado)
  const f = sr / CUT_SR, n = Math.floor(L.length / f), out = new Float32Array(n);
  const fc = 4500 / sr, c = Math.exp(-2 * Math.PI * fc); let y1 = 0, y2 = 0, k = 0, nxt = 0;
  for (let i = 0; i < L.length && k < n; i++) {
    const x = R ? (L[i] + R[i]) * 0.5 : L[i]; y1 = (1 - c) * x + c * y1; y2 = (1 - c) * y1 + c * y2;
    if (i >= nxt) { out[k++] = y2; nxt = Math.round(k * f); }
  }
  return out;
}
async function frameFeatures(x, onProg) {
  const nf = Math.max(1, Math.floor((x.length - WIN) / HOP) + 1), db = new Float32Array(nf), flux = new Float32Array(nf);
  const bLow = new Float32Array(nf), bMid = new Float32Array(nf), bHigh = new Float32Array(nf), cent = new Float32Array(nf);
  const NB = 24, bands = new Float32Array(nf * NB);
  const re = new Float64Array(WIN), im = new Float64Array(WIN), win = new Float64Array(WIN), prev = new Float64Array(WIN / 2);
  for (let i = 0; i < WIN; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (WIN - 1));
  const hz = (k) => k * CUT_SR / WIN, edges = [];
  for (let b = 0; b <= NB; b++) edges.push(Math.max(1, Math.round(40 * Math.pow(5000 / 40, b / NB) * WIN / CUT_SR)));
  for (let f = 0; f < nf; f++) {
    const o = f * HOP; let e = 0;
    for (let i = 0; i < WIN; i++) { const v = x[o + i]; e += v * v; re[i] = v * win[i]; im[i] = 0; }
    db[f] = 10 * Math.log10(e / WIN + 1e-12);
    fft(re, im);
    let fl = 0, lo = 0, mi = 0, hi = 0, cs = 0, ms = 0;
    for (let k = 1; k < WIN / 2; k++) {
      const m = Math.sqrt(re[k] * re[k] + im[k] * im[k]), d = m - prev[k]; if (d > 0) fl += d; prev[k] = m;
      const h = hz(k), p = m * m; if (h < 200) lo += p; else if (h < 2000) mi += p; else hi += p; cs += h * m; ms += m;
    }
    flux[f] = fl; bLow[f] = lo; bMid[f] = mi; bHigh[f] = hi; cent[f] = ms > 0 ? cs / ms : 0;
    for (let b = 0; b < NB; b++) { let s = 0; for (let k = edges[b]; k < Math.max(edges[b] + 1, edges[b + 1]); k++) s += re[k] * re[k] + im[k] * im[k]; bands[f * NB + b] = Math.log10(s + 1e-9); }
    if ((f & 4095) === 0) { onProg && onProg(f / nf); await yieldUI(); }
  }
  return { nf, db, flux, bLow, bMid, bHigh, cent, bands, NB, fps: CUT_SR / HOP };
}
/* 26.12.36: el silencio digital cuenta como -100 dB (antes se ignoraba y el umbral subía hasta el sonido) */
function pct(arr, p) { const a = Array.from(arr, (v) => Math.max(-100, v)).sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : -100; }

/* regiones con sonido (umbral con histéresis respecto al ruido de fondo) */
function regionsOf(F, opt) {
  const floor = pct(F.db, 0.1), peak = pct(F.db, 0.995);
  const on = Math.max(floor + opt.above, peak - opt.range), off = on - 4;
  const out = []; let s = -1, lastOn = -1;
  for (let f = 0; f < F.nf; f++) {
    if (s < 0) { if (F.db[f] > on) { s = f; lastOn = f; } }
    else if (F.db[f] > off) lastOn = f;
    else if (f - lastOn > opt.gap * F.fps) { out.push([s, lastOn + 1]); s = -1; }
  }
  if (s >= 0) out.push([s, lastOn + 1]);
  return { list: out.filter(([a, b]) => (b - a) / F.fps >= opt.minLen), floor, on };
}
/* parte una región larga por los valles de energía (sonidos pegados) */
function splitByDips(F, a, b, opt) {
  const res = [], minF = Math.round(opt.minPiece * F.fps), dip = opt.dip;
  let st = a, loc = -200;
  for (let f = a; f < b; f++) {
    loc = Math.max(loc - 0.15, F.db[f]);
    if (f - st > minF && F.db[f] < loc - dip) {
      let g = f; while (g + 1 < b && F.db[g + 1] <= F.db[g]) g++;
      let h = g; while (h + 1 < b && F.db[h + 1] < loc - dip) h++;
      if (b - h > minF) { res.push([st, g]); st = h; loc = F.db[h]; f = h; }
    }
  }
  res.push([st, b]);
  return res;
}
/* inicios de golpe/nota: picos del flujo espectral con subida de energía */
function onsetsIn(F, a, b, minGapS, sens) {
  const w = Math.round(0.25 * F.fps), out = [];
  let last = -1e9;
  for (let f = a + 1; f < b - 1; f++) {
    if (!(F.flux[f] > F.flux[f - 1] && F.flux[f] >= F.flux[f + 1])) continue;
    let m = 0, c = 0; for (let g = Math.max(a, f - w); g < Math.min(b, f + w); g++) { m += F.flux[g]; c++; }
    m /= c;
    const rise = F.db[Math.min(b - 1, f + 2)] - Math.min(F.db[Math.max(a, f - 3)], F.db[Math.max(a, f - 1)]);
    if (F.flux[f] > m * sens && rise > 4 && f - last >= minGapS * F.fps) { out.push(f); last = f; }
  }
  return out;
}

/* ---------------------------------------------------------------- huella para quitar repetidos */
function fingerprint(F, a, b) {        // 12 bandas × 8 trozos de tiempo (suavizado: aguanta el ruido de una copia a otra), normalizada
  const T = 8, NB = F.NB, NG = 12, v = new Float32Array(T * NG), n = Math.max(1, b - a);
  for (let t = 0; t < T; t++) {
    const s = a + Math.floor(t * n / T), e = Math.max(s + 1, a + Math.floor((t + 1) * n / T));
    for (let g = 0; g < NG; g++) { let m = 0; for (let f = s; f < e; f++) for (let k = g * 2; k < g * 2 + 2; k++) m += Math.pow(10, F.bands[f * NB + k]); v[t * NG + g] = Math.log10(m / (e - s) + 1e-9); }
  }
  let mu = 0; for (const x of v) mu += x; mu /= v.length;
  let nr = 0; for (let i = 0; i < v.length; i++) { v[i] -= mu; nr += v[i] * v[i]; }
  nr = Math.sqrt(nr) || 1; for (let i = 0; i < v.length; i++) v[i] /= nr;
  return v;
}
function specFp(F, a, b) {             // golpes cortos: espectro medio del ataque (24 bandas) + caída
  const NB = F.NB, e = Math.min(b, a + Math.max(2, Math.round(0.15 * F.fps))), v = new Float32Array(NB + 2);
  for (let k = 0; k < NB; k++) { let m = 0; for (let f = a; f < e; f++) m += Math.pow(10, F.bands[f * NB + k]); v[k] = Math.log10(m / (e - a) + 1e-9); }
  let pk = -200; for (let f = a; f < b; f++) pk = Math.max(pk, F.db[f]);
  v[NB] = Math.log2(Math.max(0.02, (b - a) / F.fps)) * 1.5; v[NB + 1] = 0;
  let mu = 0; for (let k = 0; k < NB; k++) mu += v[k]; mu /= NB; for (let k = 0; k < NB; k++) v[k] -= mu;
  let nr = 0; for (const x of v) nr += x * x; nr = Math.sqrt(nr) || 1; for (let i = 0; i < v.length; i++) v[i] /= nr;
  return v;
}
const cosSim = (p, q) => { let s = 0; for (let i = 0; i < p.length; i++) s += p[i] * q[i]; return s; };
function dedupe(items, thr, durTol) {   // items con .fp .dur .score → grupos; se queda el mejor de cada grupo
  const sorted = items.slice().sort((x, y) => y.score - x.score), groups = [];
  for (const it of sorted) {
    const g = groups.find((G) => { const r = G.rep; const dr = Math.max(r.dur, it.dur) / Math.max(0.01, Math.min(r.dur, it.dur)); return dr <= durTol && cosSim(r.fp, it.fp) >= thr && (r.midi == null || r.midi === it.midi); });
    if (g) { g.n++; g.first = Math.min(g.first, it.a); } else groups.push({ rep: it, n: 1, first: it.a });
  }
  return groups;
}

/* ---------------------------------------------------------------- tono (YIN con FFT) */
function yinAt(x, center, W) {
  if (x.length < 2 * W) return null;
  const s = Math.max(0, Math.min(x.length - 2 * W, center - W)), N = 4 * W;
  const ar = new Float64Array(N), ai = new Float64Array(N), br = new Float64Array(N), bi = new Float64Array(N);
  for (let i = 0; i < W; i++) ar[i] = x[s + i];
  for (let i = 0; i < 2 * W; i++) br[i] = x[s + i];
  const r2 = new Float64Array(2 * W + 1); for (let i = 0; i < 2 * W; i++) r2[i + 1] = r2[i] + br[i] * br[i];
  fft(ar, ai); fft(br, bi);
  for (let i = 0; i < N; i++) { const re = ar[i] * br[i] + ai[i] * bi[i], im = ar[i] * bi[i] - ai[i] * br[i]; ar[i] = re; ai[i] = -im; }   // conj(A)·B, conjugado para la inversa
  fft(ar, ai);                                                                     // c[τ] = Σ a_j b_{j+τ} (·N)
  const tauMax = Math.min(W - 1, Math.floor(CUT_SR / 38)), tauMin = Math.floor(CUT_SR / 1400), d = new Float64Array(tauMax + 1);
  for (let t = 1; t <= tauMax; t++) d[t] = r2[W] + (r2[W + t] - r2[t]) - 2 * ar[t] / N;
  let run = 0; const cm = new Float64Array(tauMax + 1); cm[0] = 1;
  for (let t = 1; t <= tauMax; t++) { run += d[t]; cm[t] = run > 0 ? d[t] * t / run : 1; }
  let tau = -1; for (let t = tauMin; t < tauMax; t++) if (cm[t] < 0.18) { while (t + 1 < tauMax && cm[t + 1] < cm[t]) t++; tau = t; break; }
  if (tau < 0) { let bt = tauMin; for (let t = tauMin; t < tauMax; t++) if (cm[t] < cm[bt]) bt = t; if (cm[bt] > 0.35) return null; tau = bt; }
  const a = cm[tau - 1], b = cm[tau], c = cm[tau + 1], den = a - 2 * b + c, tt = tau + (den ? 0.5 * (a - c) / den : 0);
  return { f0: CUT_SR / tt, conf: 1 - cm[tau] };
}
function pitchOf(x, F, a, b) {          // nota mediana de varias ventanas del tramo estable
  const n = b - a, pts = [], W = 1024;
  for (let k = 0; k < 7; k++) { const f = a + Math.floor(n * (0.12 + 0.6 * k / 6)); const p = yinAt(x, f * HOP + WIN / 2, W); if (p && p.conf > 0.6) pts.push(69 + 12 * Math.log2(p.f0 / 440)); }
  if (pts.length < 3) return null;
  pts.sort((p, q) => p - q); const med = pts[pts.length >> 1], ok = pts.filter((p) => Math.abs(p - med) < 0.6);
  if (ok.length < 3) return null;
  const m = ok.reduce((s, p) => s + p, 0) / ok.length;
  return { midi: Math.round(m), cents: Math.round((m - Math.round(m)) * 100), voiced: ok.length / 7 };
}

/* ---------------------------------------------------------------- escala y tempo */
const SCALES = [['mayor', [0, 2, 4, 5, 7, 9, 11]], ['menor', [0, 2, 3, 5, 7, 8, 10]], ['pentatónica menor', [0, 3, 5, 7, 10]], ['pentatónica mayor', [0, 2, 4, 7, 9]],
  ['blues', [0, 3, 5, 6, 7, 10]], ['dórica', [0, 2, 3, 5, 7, 9, 10]], ['mixolidia', [0, 2, 4, 5, 7, 9, 10]], ['menor armónica', [0, 2, 3, 5, 7, 8, 11]]];
function scaleOf(midis) {
  const pcs = [...new Set(midis.map((m) => ((m % 12) + 12) % 12))];
  if (pcs.length >= 11) return { name: 'cromática (todas las notas)', pcs };
  if (pcs.length < 3) return { name: '', pcs };
  let best = null;
  for (const [nm, iv] of SCALES) for (let r = 0; r < 12; r++) {
    const set = new Set(iv.map((i) => (i + r) % 12)), hit = pcs.filter((p) => set.has(p)).length, miss = pcs.length - hit;
    const sc = hit - 2 * miss - (iv.length - hit) * 0.15 + (pcs.includes(r) ? 0.3 : 0) + (r === ((Math.min(...midis) % 12) + 12) % 12 ? 0.2 : 0);
    if (!best || sc > best.sc) best = { sc, name: NOTE_N[r] + ' ' + nm, miss };
  }
  return { name: best.miss ? best.name + ' (con notas de fuera)' : best.name, pcs };
}
function tempoOf(F, a, b) {             // autocorrelación del flujo · 70–180 BPM (prefiere 85–115)
  const n = b - a; if (n < F.fps * 2) return null;
  const o = new Float32Array(n); let mu = 0; for (let i = 0; i < n; i++) { o[i] = F.flux[a + i]; mu += o[i]; } mu /= n; for (let i = 0; i < n; i++) o[i] = Math.max(0, o[i] - mu);
  let best = null;
  for (let bpm = 70; bpm <= 180; bpm += 0.5) {
    const lag = 60 / bpm * F.fps, l0 = Math.floor(lag), fr = lag - l0; let s = 0;
    for (const mul of [1, 2, 4]) { const L = lag * mul, i0 = Math.floor(L), w = L - i0; let t = 0; for (let i = 0; i + i0 + 1 < n; i++) t += o[i] * (o[i + i0] * (1 - w) + o[i + i0 + 1] * w); s += t / (mul === 1 ? 1 : 1.5); }
    s *= 1 + 0.12 * Math.exp(-Math.pow((bpm - 98) / 18, 2));
    if (!best || s > best.s) best = { s, bpm };
    void l0; void fr;
  }
  return best.bpm;
}

/* ---------------------------------------------------------------- modos */
const OPT = {
  fx: { above: 12, range: 50, gap: 0.3, minLen: 0.07 },      // 26.12.36: 0,3 s de hueco (antes 0,12: partía las frases palabra a palabra)
  notes: { above: 12, range: 45, gap: 0.08, minLen: 0.1 },
  breaks: { above: 10, range: 40, gap: 0.45, minLen: 0.8 },
  drums: { above: 12, range: 48, gap: 0.05, minLen: 0.03 },
};
const sensK = (s) => (s === 'more' ? 0.8 : s === 'less' ? 1.25 : 1);

async function cutFx(ctx) {
  const { F, sens } = ctx, R = regionsOf(F, { ...OPT.fx, gap: sens === 'more' ? 0.12 : sens === 'less' ? 0.6 : OPT.fx.gap }), pieces = [];
  for (const [a, b] of R.list) {
    const parts = sens === 'more' || (sens === 'norm' && (b - a) / F.fps > 8) ? splitByDips(F, a, b, { dip: sens === 'more' ? 14 : 26, minPiece: sens === 'more' ? 0.25 : 1.5 }) : [[a, b]];
    for (const [s, e] of parts) if ((e - s) / F.fps >= 0.07) pieces.push([s, Math.min(e, s + Math.round(20 * F.fps))]);
  }
  const items = pieces.map(([a, b]) => ({ a, b, dur: (b - a) / F.fps, fp: fingerprint(F, a, b), score: snr(F, a, b, R.floor) }));
  return { items, floor: R.floor, cat: 'fx', thr: 0.9, durTol: 1.35 };
}
function snr(F, a, b, floor) { let pk = -200; for (let f = a; f < b; f++) pk = Math.max(pk, F.db[f]); return pk - floor + Math.min(6, (b - a) / F.fps); }

async function cutNotes(ctx) {
  const { F, x, sens } = ctx, R = regionsOf(F, OPT.notes), pieces = [];
  for (const [a, b] of R.list) {
    const on = onsetsIn(F, a, b, 0.09, sens === 'more' ? 1.5 : sens === 'less' ? 2.6 : 2).filter((f) => f - a > 0.08 * F.fps);
    let st = a; for (const f of on) { if (f - st > 0.08 * F.fps) pieces.push([st, f - 1]); st = f - 1; } pieces.push([st, b]);
  }
  const items = [], noPitch = [];
  for (let i = 0; i < pieces.length; i++) {
    const [a, b] = pieces[i]; if ((b - a) / F.fps < 0.08) continue;
    const p = pitchOf(x, F, a, b);
    if (!p) { noPitch.push([a, b]); continue; }
    items.push({ a, b, dur: (b - a) / F.fps, midi: p.midi, cents: p.cents, fp: fingerprint(F, a, b), score: snr(F, a, b, R.floor) + p.voiced * 4 + Math.min(4, (b - a) / F.fps) - Math.abs(p.cents) / 25, feat: timbre(F, a, b, p.midi) });
    if ((i & 31) === 0) await yieldUI();
  }
  return { items, floor: R.floor, cat: 'note', thr: -1, durTol: 1e9, noPitch: noPitch.length };
}
function timbre(F, a, b, midi) {        // rasgos para adivinar el instrumento
  let pk = -200, pf = a; for (let f = a; f < b; f++) if (F.db[f] > pk) { pk = F.db[f]; pf = f; }
  const att = (pf - a) / F.fps, after = Math.min(b - 1, pf + Math.round(0.5 * F.fps)), decay = (pk - F.db[after]) / Math.max(0.05, (after - pf) / F.fps);
  let c = 0, n = 0, flat = 0; for (let f = pf; f < Math.min(b, pf + Math.round(0.4 * F.fps)); f++) { c += F.cent[f]; n++; flat += F.bHigh[f] / (F.bLow[f] + F.bMid[f] + F.bHigh[f] + 1e-12); }
  const f0 = 440 * Math.pow(2, (midi - 69) / 12);
  return { att, decay, bright: n ? c / n / f0 : 0, hiRatio: n ? flat / n : 0, midi, dur: (b - a) / F.fps };
}
function guessInstrument(items) {
  if (!items.length) return { key: 'other', why: 'sin notas claras' };
  const med = (k) => { const a = items.map((i) => i.feat[k]).sort((x, y) => x - y); return a[a.length >> 1]; };
  const midi = med('midi'), att = med('att'), dec = med('decay'), br = med('bright'), hr = med('hiRatio');
  const sc = {
    bass: (midi < 50 ? 3 : midi < 55 ? 1 : -3) + (att < 0.04 ? 1 : 0) + (dec > 4 ? 0.5 : 0),
    upright: (midi < 50 ? 2.5 : -3) + (att > 0.07 ? 1.5 : -0.5) + (br < 3 ? 1 : 0) + (dec > 12 ? 0.5 : 0),
    organ: (dec < 3 ? 2.5 : -1.5) + (att < 0.05 ? 0.5 : 0) + (br > 3 ? 0.5 : 0) + (midi >= 48 ? 0.5 : -1),
    synth: (dec < 5 ? 1.5 : -0.5) + (br > 5 ? 1 : 0) + (hr > 0.15 ? 0.5 : 0),
    keys: (dec > 4 && dec < 25 ? 2 : 0) + (att < 0.03 ? 1 : 0) + (midi >= 45 && midi <= 84 ? 1 : -1),
    ac_guitar: (dec > 6 ? 1.5 : 0) + (att < 0.02 ? 1 : 0) + (br > 4 ? 1 : 0) + (midi >= 40 && midi <= 84 ? 0.5 : -1),
    el_guitar: (dec < 8 ? 1 : 0) + (hr > 0.2 ? 1.5 : 0) + (midi >= 40 && midi <= 88 ? 0.5 : -1),
    banjo: (dec > 25 ? 2 : -1) + (br > 6 ? 1 : 0) + (midi >= 55 ? 1 : -1),
  };
  const order = Object.keys(sc).sort((p, q) => sc[q] - sc[p]);
  return { key: order[0], alt: order[1], why: `nota media ${noteName(midi)}, ataque ${Math.round(att * 1000)} ms, caída ${dec.toFixed(1)} dB/s` };
}

async function cutDrums(ctx) {
  const { F, sens } = ctx, R = regionsOf(F, OPT.drums), items = [];
  for (const [a, b] of R.list) {
    const on = onsetsIn(F, a, b, 0.06, sens === 'more' ? 1.4 : sens === 'less' ? 2.4 : 1.8);
    if (!on.length || on[0] - a > 2) on.unshift(a);
    for (let i = 0; i < on.length; i++) {
      const s = Math.max(a, on[i] - 1); let e = i + 1 < on.length ? on[i + 1] - 1 : b; e = Math.min(e, s + Math.round(2.5 * F.fps));
      let pk = -200; for (let f = s; f < e; f++) pk = Math.max(pk, F.db[f]);
      let z = s + 2; while (z < e && F.db[z] > pk - 42) z++; e = Math.min(e, z + 2);
      if ((e - s) / F.fps < 0.03) continue;
      items.push({ a: s, b: e, dur: (e - s) / F.fps, fp: specFp(F, s, e), score: snr(F, s, e, R.floor), drum: drumClass(F, s, e) });
    }
  }
  return { items, floor: R.floor, cat: 'drum', thr: 0.92, durTol: 1.6 };
}
function drumClass(F, a, b) {
  let lo = 0, mi = 0, hi = 0; const e = Math.min(b, a + Math.round(0.12 * F.fps));
  for (let f = a; f < e; f++) { lo += F.bLow[f]; mi += F.bMid[f]; hi += F.bHigh[f]; }
  const t = lo + mi + hi + 1e-12, L = lo / t, H = hi / t, dur = (b - a) / F.fps;
  if (L > 0.55) return 'kick';
  if (H > 0.6) return dur > 0.35 ? (dur > 0.9 ? 'cymbal' : 'hat_open') : 'hat_closed';
  if (L > 0.35 && H < 0.12) return 'tom';
  return 'snare';
}

async function cutBreaks(ctx) {
  const { F, sens } = ctx, R = regionsOf(F, OPT.breaks), items = [], NBAR = 48;
  for (const [a, b] of R.list) {
    const bpm = ctx.bpm || tempoOf(F, a, b);
    if (!bpm) { items.push({ a, b, dur: (b - a) / F.fps, fp: fingerprint(F, a, b), score: snr(F, a, b, R.floor), bars: 0 }); continue; }
    const beat = 60 / bpm * F.fps, n = b - a;
    // fase del pulso: la que más flujo recoge; primer tiempo del compás: más graves en 1 y 3
    let bp = 0, bs = -1; for (let p = 0; p < beat; p += 0.5) { let s = 0; for (let t = a + p; t < b; t += beat) s += F.flux[Math.round(t)] || 0; if (s > bs) { bs = s; bp = p; } }
    let db = 0, dbs = -1; for (let k = 0; k < 4; k++) { let s = 0; for (let t = a + bp + k * beat; t < b; t += 4 * beat) s += (F.bLow[Math.round(t)] || 0) + 0.5 * (F.bLow[Math.round(t + 2 * beat)] || 0); if (s > dbs) { dbs = s; db = k; } }
    let st = a + bp + db * beat; if (st - 4 * beat >= a - beat * 0.25) st -= 4 * beat * Math.floor((st - a + beat * 0.25) / (4 * beat));
    const barLen = 4 * beat, nb = Math.floor((b - st + beat * 0.5) / barLen);
    if (nb < 1) { items.push({ a, b, dur: (b - a) / F.fps, fp: fingerprint(F, a, b), score: snr(F, a, b, R.floor), bars: 0 }); continue; }
    const bars = [];
    for (let k = 0; k < nb; k++) {          // huella rítmica del compás: 16 semicorcheas × 3 bandas
      const v = new Float32Array(NBAR), s0 = st + k * barLen;
      for (let q = 0; q < 16; q++) for (let f = Math.round(s0 + q * barLen / 16); f < Math.round(s0 + (q + 1) * barLen / 16); f++) {
        if (f < 0 || f >= F.nf) continue; v[q * 3] += Math.sqrt(F.bLow[f]); v[q * 3 + 1] += Math.sqrt(F.bMid[f]); v[q * 3 + 2] += Math.sqrt(F.bHigh[f]);
      }
      for (let c = 0; c < 3; c++) { let m = 0; for (let q = 0; q < 16; q++) m = Math.max(m, v[q * 3 + c]); if (m) for (let q = 0; q < 16; q++) v[q * 3 + c] /= m; }
      let nr = 0; for (const x of v) nr += x * x; nr = Math.sqrt(nr) || 1; for (let i = 0; i < NBAR; i++) v[i] /= nr;
      bars.push(v);
    }
    // tramos: empieza un break nuevo cuando un compás no se parece a los anteriores
    const nov = sens === 'more' ? 0.72 : sens === 'less' ? 0.55 : 0.64, cuts = [0];
    for (let k = 1; k < nb; k++) {
      const sims = [1, 2, 4].filter((d) => k - d >= cuts[cuts.length - 1]).map((d) => cosSim(bars[k], bars[k - d]));
      if (sims.length && Math.max(...sims) < nov && k - cuts[cuts.length - 1] >= 1) cuts.push(k);
    }
    cuts.push(nb);
    for (let c = 0; c + 1 < cuts.length; c++) {
      const k0 = cuts[c], k1 = cuts[c + 1], len = k1 - k0;
      let P = Math.min(len, 8);
      for (const p of [1, 2, 4, 8]) { if (p >= len) break; let s = 0, m = 0; for (let k = k0; k + p < k1; k++) { s += cosSim(bars[k], bars[k + p]); m++; } if (m && s / m > 0.8) { P = p; break; } }
      if (len === 1) P = 1;
      const fa = Math.round(st + k0 * barLen), fb = Math.round(st + (k0 + P) * barLen), fp = new Float32Array(NBAR * 8);
      for (let k = 0; k < Math.min(P, 8); k++) fp.set(bars[k0 + k], k * NBAR);
      let nr = 0; for (const x of fp) nr += x * x; nr = Math.sqrt(nr) || 1; for (let i = 0; i < fp.length; i++) fp[i] /= nr;
      items.push({ a: Math.max(0, fa), b: Math.min(F.nf, fb), dur: (fb - fa) / F.fps, fp, score: snr(F, fa, fb, R.floor) + len, bars: P, bpm, reps: Math.floor(len / P), tStart: (st + k0 * barLen) / F.fps, tLen: P * barLen / F.fps });
    }
    await yieldUI();
  }
  return { items, floor: R.floor, cat: 'break', thr: 0.86, durTol: 1.08 };
}

/* «No lo sé»: decide entre notas, breaks y efectos */
async function guessKind(ctx) {
  const { F, x } = ctx, R = regionsOf(F, OPT.notes);
  let voiced = 0, tested = 0;
  for (const [a, b] of R.list.slice(0, 60)) { tested++; if (pitchOf(x, F, a, b)) voiced++; }
  if (tested && voiced / tested > 0.6) return 'notes';
  const RB = regionsOf(F, OPT.breaks); let tot = 0, longT = 0;
  for (const [a, b] of RB.list) { const d = (b - a) / F.fps; tot += d; if (d > 4) longT += d; }
  if (tot && longT / tot > 0.5) {                  // tramos largos con pulso regular y golpes graves/agudos → breaks
    const [a, b] = RB.list.find(([p, q]) => (q - p) / F.fps > 4), on = onsetsIn(F, a, b, 0.06, 1.6);
    if (on.length / ((b - a) / F.fps) > 1.5 && tempoOf(F, a, b)) return 'breaks';
  }
  const RD = regionsOf(F, OPT.drums), durs = RD.list.map(([a, b]) => (b - a) / F.fps).sort((p, q) => p - q), kinds = new Set();
  for (const [a, b] of RD.list.slice(0, 80)) kinds.add(drumClass(F, a, b));
  if (durs.length >= 4 && durs[durs.length >> 1] < 0.5 && kinds.size >= 2 && (kinds.has('kick') || kinds.has('snare'))) return 'drums';
  return 'fx';
}
/* ---------------------------------------------------------------- flujo principal */
async function runCut() {
  if (!CUT.file && !CUT.buf) return;
  MODE = 'cut'; showError(''); $('#repbar').hidden = true; keepAwake();
  const kind0 = $('#ckind').value, inst0 = $('#cinst').value, sens = $('#csens').value, dedup = $('#cdedup').checked;
  showProgress(CUT.name || 'Grabación'); $('#cut').hidden = true;
  step(`separar sonidos: ${CUT.name}, tipo=${kind0}, instrumento=${inst0}, sens=${sens}, repetidos=${dedup}`);
  try {
    if (actx.state === 'suspended') await actx.resume();
    let buf = CUT.buf;
    if (!buf) { setBar(2, 'Decodificando audio'); buf = await actx.decodeAudioData(await CUT.file.arrayBuffer()); }
    const maxMin = isMobile() ? 10 : 40;
    if (buf.duration > maxMin * 60) throw new Error(`El audio es demasiado largo (máximo ${maxMin} min en este dispositivo). Córtalo en trozos.`);
    if (buf.duration < 1) throw new Error('El audio es demasiado corto.');
    DIAG.durationSec = Math.round(buf.duration);
    const L = buf.getChannelData(0), Rc = buf.numberOfChannels > 1 ? buf.getChannelData(1) : null, sr = buf.sampleRate;
    setBar(6, 'Preparando el análisis'); await yieldUI();
    const x = downMono(L, Rc, sr);
    setBar(10, 'Analizando el sonido');
    const F = await frameFeatures(x, (p) => setBar(10 + p * 40, 'Analizando el sonido'));
    let kind = kind0 === 'notes' && inst0 === 'drums' ? 'drums' : kind0;
    const ctx = { F, x, sens, bpm: parseFloat($('#cbpm').value) || 0 };
    if (kind === 'auto') { setBar(52, 'Adivinando qué tipo de sonidos son'); kind = await guessKind(ctx); step('tipo detectado: ' + kind); }
    setBar(55, kind === 'breaks' ? 'Buscando los breaks' : kind === 'notes' ? 'Buscando las notas' : kind === 'drums' ? 'Buscando los golpes' : 'Buscando los sonidos');
    const res = kind === 'breaks' ? await cutBreaks(ctx) : kind === 'notes' ? await cutNotes(ctx) : kind === 'drums' ? await cutDrums(ctx) : await cutFx(ctx);
    setBar(80, 'Quitando repetidos'); await yieldUI();
    let groups;
    if (kind === 'notes') {                  // una muestra por nota (la más limpia y larga)
      const by = {}; for (const it of res.items) (by[it.midi] ||= []).push(it);
      groups = Object.values(by).map((arr) => { arr.sort((p, q) => q.score - p.score); return { rep: arr[0], n: arr.length, all: arr }; });
      if (!dedup) groups = res.items.map((it) => ({ rep: it, n: 1 }));
    } else if (kind === 'drums') {
      const by = {}; for (const it of res.items) (by[it.drum] ||= []).push(it);
      groups = []; for (const k in by) groups.push(...(dedup ? dedupe(by[k], res.thr * (sens === 'more' ? 1.02 : sens === 'less' ? 0.97 : 1), res.durTol) : by[k].map((it) => ({ rep: it, n: 1 }))));
    } else groups = dedup ? dedupe(res.items, res.thr * (sens === 'more' ? 1.03 : sens === 'less' ? 0.96 : 1), res.durTol) : res.items.map((it) => ({ rep: it, n: 1 }));
    // instrumento
    let inst = inst0 === 'other' ? 'other' : inst0, instName = inst0 === 'other' ? ($('#cother').value.trim() || 'Otro') : INSTR[inst0], guess = null;
    if (kind === 'notes' && inst0 === 'auto') { guess = guessInstrument(groups.map((g) => g.rep)); inst = guess.key; instName = INSTR[inst]; }
    const prefix = kind === 'notes' ? (inst === 'other' ? safeName(instName).replace(/ /g, '') || 'Inst' : INSTR_FILE[inst] || 'Inst') : null;
    if (prefix) CAT.note.prefix = prefix;
    CAT.note.title = 'Notas: ' + (instName || 'instrumento') + (guess ? ' (detectado)' : '');
    // muestras finales a 44,1 kHz mono desde el audio original
    setBar(85, 'Cortando las muestras'); await yieldUI();
    const out = [], fScale = sr / CUT_SR * HOP, rs = SR / sr;
    groups.sort((p, q) => (p.first ?? p.rep.a) - (q.first ?? q.rep.a));
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi], it = g.rep;
      let s0, s1;
      if (kind === 'breaks' && it.bars) { s0 = Math.round(it.tStart * sr); s1 = Math.round((it.tStart + it.tLen) * sr); s0 = snapOnset(L, Rc, s0, sr); s1 = s0 + Math.round(it.tLen * sr); }
      else { s0 = Math.max(0, Math.round(it.a * fScale) - Math.round(0.004 * sr)); s1 = Math.min(L.length, Math.round(it.b * fScale + WIN / 2 * sr / CUT_SR) + Math.round(0.03 * sr)); }
      s0 = Math.max(0, s0); s1 = Math.min(L.length, Math.max(s0 + 64, s1));
      const audio = finishAudio(L, Rc, s0, s1, sr, kind === 'breaks' && it.bars ? 0.002 : 0.003, kind === 'breaks' && it.bars ? 0.004 : 0.015);
      const dur = audio.length / SR, cat = kind === 'notes' ? 'note' : kind === 'drums' ? it.drum : kind === 'breaks' ? 'break' : 'fx';
      const sm = { s0, s1, kind, id: 'c' + gi, cat, rank: kind === 'notes' ? it.midi * 100 + gi / 1000 : gi, dur, audio, peaks: peaksOf(audio), score: Math.max(5, Math.min(100, Math.round(it.score * 2))), suffix: '', label: '', reps: g.n, src: s0 / sr };
      if (kind === 'notes') { sm.label = noteName(it.midi); sm.midi = it.midi; sm.cents = it.cents; }
      if (kind === 'breaks') { sm.suffix = it.bars ? `_${Math.round(it.bpm)}bpm_${it.bars}bar` : ''; sm.bpm = it.bpm; sm.bars = it.bars; }
      if (g.n > 1) sm.suffix += `_x${g.n}`;
      out.push(sm);
      void rs;
    }
    // etiquetas repetidas (dos notas iguales sin quitar repetidos)
    const seen = {}; for (const s of out) if (s.cat === 'note') { const k = s.label; seen[k] = (seen[k] || 0) + 1; if (seen[k] > 1) s.suffix = `_${seen[k]}` + s.suffix; }
    const total = groups.reduce((p, g) => p + g.n, 0);
    const info = { kind, kind0, inst, instName, guess, total, unique: out.length, noPitch: res.noPitch || 0, dur: buf.duration, scale: kind === 'notes' ? scaleOf(out.map((s) => s.midi)) : null,
      bpms: kind === 'breaks' ? [...new Set(out.filter((s) => s.bpm).map((s) => Math.round(s.bpm)))] : [] };
    CUT.info = info; CUT.src = { L, R: Rc, sr }; CUT.undo = []; samples = out; song = null;
    step(`separar sonidos listo: ${total} encontrados, ${out.length} únicos (${kind})`);
    renderCut(info);
  } catch (e) { console.error(e); showError(e.message || String(e)); $('#prog').hidden = true; $('#cut').hidden = false; reportError(e, 'separar sonidos'); }
  releaseAwake();
}
function snapOnset(L, R, s0, sr) {      // ajusta el inicio del break al golpe más cercano (±25 ms)
  const w = Math.round(0.025 * sr), h = Math.round(0.002 * sr); let best = s0, bv = -1, prev = 0;
  for (let s = Math.max(h, s0 - w); s < Math.min(L.length - h, s0 + w); s += h) {
    let e = 0; for (let i = s; i < s + h; i++) { const v = R ? (L[i] + R[i]) * 0.5 : L[i]; e += v * v; }
    const d = e - prev; prev = e; if (d > bv) { bv = d; best = s - h; }
  }
  return Math.max(0, best);
}
function finishAudio(L, R, s0, s1, sr, fin, fout) {   // mono, 44,1 kHz, fundidos, normalizado a -1 dBFS
  const n = s1 - s0, m = new Float32Array(n);
  for (let i = 0; i < n; i++) m[i] = R ? (L[s0 + i] + R[s0 + i]) * 0.5 : L[s0 + i];
  let a = m;
  if (sr !== SR) { const k = SR / sr, n2 = Math.floor(n * k); a = new Float32Array(n2); for (let i = 0; i < n2; i++) { const p = i / k, j = Math.floor(p), f = p - j; a[i] = (m[j] || 0) * (1 - f) + (m[j + 1] || 0) * f; } }
  const fi = Math.round(fin * SR), fo = Math.min(Math.round(fout * SR), a.length >> 1);
  for (let i = 0; i < fi && i < a.length; i++) a[i] *= i / fi;
  for (let i = 0; i < fo; i++) a[a.length - 1 - i] *= i / fo;
  let pk = 0; for (const v of a) pk = Math.max(pk, Math.abs(v)); if (pk > 1e-6) { const g = 0.891 / pk; for (let i = 0; i < a.length; i++) a[i] *= g; }
  return a;
}
function peaksOf(a) { const N = 64, out = []; for (let k = 0; k < N; k++) { let m = 0; const s = Math.floor(k * a.length / N), e = Math.floor((k + 1) * a.length / N); for (let i = s; i < e; i++) m = Math.max(m, Math.abs(a[i])); out.push(m); } return out; }
const isMobile = () => /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);

function renderCut(info) {
  lastWarns = [];
  excluded = new Set(); overrides = {}; selId = null; stopPlay();
  $('#prog').hidden = true; $('#up').hidden = true; $('#cut').hidden = true; $('#res').hidden = false; $('#dock').hidden = false; $('#newbtn').textContent = 'Nueva pista'; $('#cutundo').hidden = false; cutUndoBtn();
  const base = (CUT.name || 'Sonidos').replace(/\.[^.]+$/, '');
  $('#packname2').value = safeName($('#cpack').value || base);
  const K = { fx: 'Efectos / scratch', breaks: 'Breaks de batería', notes: 'Notas de instrumento', drums: 'Golpes de batería' };
  const mm = Math.floor(info.dur / 60), ss = String(Math.round(info.dur % 60)).padStart(2, '0');
  let html = `<span class="chip">Tipo <b>${K[info.kind]}</b>${info.kind0 === 'auto' ? ' (detectado)' : ''}</span><span class="chip">Duración <b>${mm}:${ss}</b></span>
    <span class="chip">Encontrados <b>${info.total}</b> → únicos <b>${info.unique}</b></span>`;
  if (info.kind === 'notes') {
    html += `<span class="chip">Instrumento <b>${info.instName}</b>${info.guess ? ` (aprox.; si no, ${INSTR[info.guess.alt]})` : ''}</span>`;
    if (info.scale && info.scale.name) html += `<span class="chip">Escala <b>${info.scale.name}</b></span>`;
    const ms = samples.map((s) => s.midi); if (ms.length) html += `<span class="chip">Rango <b>${noteName(Math.min(...ms))}–${noteName(Math.max(...ms))}</b></span>`;
    if (info.noPitch) html += `<span class="chip" title="Trozos sin una nota clara (ruidos, golpes…) que no se han incluido">Sin nota clara <b>${info.noPitch}</b></span>`;
  }
  if (info.bpms.length) html += `<span class="chip">Tempo <b>${info.bpms.slice(0, 6).join(', ')} BPM</b></span>`;
  html += `<button id="diagbtn" class="small" title="Descarga un .txt con el análisis detallado">Informe (.txt)</button>`;
  $('#chips').innerHTML = html;
  $('#diagbtn').onclick = async () => { await reportError(null, 'informe manual'); downloadText(lastReportName, lastReport); };
  const w = $('#sepwarn'), msgs = [];
  if (info.kind === 'notes' && info.guess) msgs.push(`El instrumento se ha adivinado por cómo suenan las notas (${info.guess.why}); puede fallar. Si lo sabes, elígelo antes de separar.`);
  if (info.kind === 'breaks') msgs.push('Cada break se corta a compases enteros desde el primer tiempo; el nombre lleva su tempo, los compases y las veces que se repetía (x3…).');
  if (!info.unique) msgs.push('No he encontrado sonidos. Prueba con otra sensibilidad o con otro tipo.');
  w.hidden = !msgs.length; w.textContent = msgs.join(' ');
  renderGroups(); refresh();
}

/* ---------------------------------------------------------------- entrada: archivo, enlace, otras apps, grabar */
function setCutFile(f) {
  CUT.file = f; CUT.buf = null; CUT.name = f.name;
  $('#cfname').textContent = f.name + ' · ' + (f.size / 1048576).toFixed(1) + ' MB'; $('#cgo').disabled = false;
  $('#cpack').placeholder = f.name.replace(/\.[^.]+$/, '');
}
function setCutBuffer(buf, name) {
  CUT.file = null; CUT.buf = buf; CUT.name = name;
  $('#cfname').textContent = name + ' · ' + fmtDur(buf.duration); $('#cgo').disabled = false; $('#cpack').placeholder = name;
}
const fmtDur = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
function showTab(t) {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  if (!$('#res').hidden || !$('#prog').hidden) return;      // con resultados en pantalla, «Nueva» vuelve a la pestaña elegida
  $('#up').hidden = t !== 'song'; $('#cut').hidden = t !== 'cut'; $('#mobilehint').hidden = true;
}
const curTab = () => (document.querySelector('#tabs button.on') || {}).dataset?.t || 'song';
(function initCut() {
  const ft = document.getElementById('spbver'); if (ft) ft.textContent = 'Sample Pack Builder ' + VERSION + ' · By SampledHead';
  document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => { if (!$('#res').hidden && !confirm('¿Dejar estos resultados y empezar otra cosa?')) return; if (!$('#res').hidden) $('#newbtn').click(); showTab(b.dataset.t); }));
  const d = $('#cdrop'), fi = $('#cfile');
  d.addEventListener('click', () => fi.click());
  d.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fi.click(); } });
  ['dragenter', 'dragover'].forEach((ev) => d.addEventListener(ev, (e) => { e.preventDefault(); d.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => d.addEventListener(ev, (e) => { e.preventDefault(); d.classList.remove('over'); }));
  d.addEventListener('drop', (e) => { e.stopPropagation(); if (e.dataTransfer.files[0]) setCutFile(e.dataTransfer.files[0]); });
  fi.addEventListener('change', () => { if (fi.files[0]) { if (!$('#res').hidden) $('#newbtn').click(); showTab('cut'); setCutFile(fi.files[0]); } });
  try { SH.media.box('#curlbox', { target: '#cfile', label: '🔗 Cargar enlace' }); } catch (e) { }
  const kindSel = $('#ckind'), instSel = $('#cinst');
  const upd = () => { $('#cinstf').hidden = kindSel.value !== 'notes'; $('#cother').hidden = $('#cotherf').hidden = kindSel.value !== 'notes' || instSel.value !== 'other'; $('#cbpmf').hidden = kindSel.value !== 'breaks'; };
  kindSel.onchange = upd; instSel.onchange = upd; upd();
  $('#cgo').onclick = runCut;
  recInit();
})();

/* grabar del micrófono o de cualquier entrada */
const REC = { on: false, chunksL: [], chunksR: [], n: 0, stream: null, node: null, src: null, t0: 0 };
async function recDevices(ask) {
  const sel = $('#crdev'); if (!navigator.mediaDevices) { sel.innerHTML = '<option>No disponible en este navegador</option>'; return; }
  try {
    if (ask) { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach((t) => t.stop()); }
    const ds = (await navigator.mediaDevices.enumerateDevices()).filter((x) => x.kind === 'audioinput'), cur = sel.value;
    sel.innerHTML = ds.map((x, i) => `<option value="${x.deviceId}">${x.label || 'Entrada ' + (i + 1)}</option>`).join('') || '<option value="">Entrada por defecto</option>';
    if (cur && ds.some((x) => x.deviceId === cur)) sel.value = cur;
  } catch (e) { sel.innerHTML = '<option value="">Sin permiso para el micrófono</option>'; }
}
function recInit() {
  recDevices(false);
  $('#crdev').addEventListener('focus', () => { if (![...$('#crdev').options].some((o) => o.textContent && !/^Entrada \d/.test(o.textContent))) recDevices(true); }, { once: true });
  $('#crgo').onclick = () => (REC.on ? recStop() : recStart());
}
async function recStart() {
  try {
    if (actx.state === 'suspended') await actx.resume();
    const dev = $('#crdev').value;
    const st = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: dev ? { exact: dev } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 } });
    recDevices(false);
    const src = actx.createMediaStreamSource(st), node = actx.createScriptProcessor(4096, 2, 2), mute = actx.createGain(); mute.gain.value = 0;
    Object.assign(REC, { on: true, chunksL: [], chunksR: [], n: 0, stream: st, node, src, t0: performance.now(), pk: 0 });
    const maxN = (isMobile() ? 10 : 30) * 60 * actx.sampleRate;
    node.onaudioprocess = (e) => {
      if (!REC.on) return;
      const l = e.inputBuffer.getChannelData(0), r = e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : l;
      const il = new Int16Array(l.length), ir = new Int16Array(r.length); let pk = 0;
      for (let i = 0; i < l.length; i++) { il[i] = Math.max(-32768, Math.min(32767, l[i] * 32767)); ir[i] = Math.max(-32768, Math.min(32767, r[i] * 32767)); pk = Math.max(pk, Math.abs(l[i]), Math.abs(r[i])); }
      REC.chunksL.push(il); REC.chunksR.push(ir); REC.n += l.length; REC.pk = Math.max(REC.pk * 0.9, pk);
      if (REC.n >= maxN) recStop();
    };
    src.connect(node); node.connect(mute); mute.connect(actx.destination);
    $('#crgo').textContent = '■ Parar'; $('#crgo').classList.add('primary');
    const meter = () => { if (!REC.on) return; $('#crtime').textContent = fmtDur((performance.now() - REC.t0) / 1000); $('#crmeter > div').style.width = Math.min(100, REC.pk * 100) + '%'; $('#crmeter > div').style.background = REC.pk > 0.98 ? 'var(--bad)' : ''; requestAnimationFrame(meter); };
    meter();
  } catch (e) { showError('No se pudo grabar: ' + (e.message || e)); }
}
function recStop() {
  if (!REC.on) return; REC.on = false;
  try { REC.src.disconnect(); REC.node.disconnect(); } catch (e) { }
  REC.stream.getTracks().forEach((t) => t.stop());
  $('#crgo').textContent = '● Grabar'; $('#crgo').classList.remove('primary'); $('#crmeter > div').style.width = '0';
  if (REC.n < actx.sampleRate * 0.5) { showError('La grabación es demasiado corta.'); return; }
  const b = actx.createBuffer(2, REC.n, actx.sampleRate), L = b.getChannelData(0), R = b.getChannelData(1); let o = 0;
  for (let k = 0; k < REC.chunksL.length; k++) { const l = REC.chunksL[k], r = REC.chunksR[k]; for (let i = 0; i < l.length; i++) { L[o + i] = l[i] / 32768; R[o + i] = r[i] / 32768; } o += l.length; }
  REC.chunksL = []; REC.chunksR = [];
  const nm = 'Grabación ' + new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }).replace(':', '.');
  setCutBuffer(b, nm);
}

/* ---------------------------------------------------------------- exportar a MPC Sample, SP-404MK2 y ScratchHead */
function packItems() {                  // lo marcado, en el orden de la pantalla (notas de grave a agudo)
  const names = computeNames(false), list = [];
  for (const c of CATS) for (const s of samples.filter((x) => catOf(x) === c.key && !excluded.has(x.id)).sort((a, b) => a.rank - b.rank || (a.id < b.id ? -1 : 1))) list.push({ s, name: names[s.id].replace(/\.wav$/, '') });
  return list;
}
function wav16(f32, sr) {
  const n = f32.length, buf = new ArrayBuffer(44 + n * 2), dv = new DataView(buf);
  const str = (o, t) => { for (let i = 0; i < t.length; i++) dv.setUint8(o + i, t.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); str(36, 'data'); dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) dv.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, f32[i])) * 32767), true);
  return new Uint8Array(buf);
}
function resampleTo(a, sr) { if (sr === SR) return a; const k = sr / SR, n = Math.floor(a.length * k), o = new Float32Array(n); for (let i = 0; i < n; i++) { const p = i / k, j = Math.floor(p), f = p - j; o[i] = (a[j] || 0) * (1 - f) + (a[j + 1] || 0) * f; } return o; }
const ascii = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w .+()#-]/g, '_').trim();
function saveBlobAs(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); }
const BK = 'ABCDEFGHIJ';
async function exportDevice(kind) {
  const it = packItems(); if (!it.length) return showError('No hay nada marcado.');
  const pack = safeName($('#packname2').value), enc = new TextEncoder(); showError('');
  try {
    if (kind === 'mpc' || kind === 'melodee') {
      const list = it.slice(0, 128); const seen = new Set();
      const items = list.map((x, k) => { let n = ascii(x.name).slice(0, 40) || 'pad', j = 2; while (seen.has(n.toLowerCase())) n = ascii(x.name).slice(0, 36) + ' ' + j++; seen.add(n.toLowerCase()); return { pad: k, name: n, frames: x.s.audio.length, grp: 0, data: wav16(x.s.audio, SR) }; });
      const M = window.SH && SH.melodee, can = kind === 'melodee' && M && M.can();
      const nm = can ? await M.freeName('MPC-Sample/Projects', pack, ['.xpj', '_[ProjectData]']) : pack;
      const xpj = await gz(enc.encode(MPC_HEAD + await mpcJson(items, nm)));
      const files = [{ name: nm + '.xpj', data: xpj }, ...items.map((x) => ({ name: nm + '_[ProjectData]/' + x.name + '.wav', data: x.data }))];
      const readme = ['Sample Pack Builder -> MPC Sample · ' + nm, '', 'Copia ' + nm + '.xpj y la carpeta ' + nm + '_[ProjectData] en la carpeta de proyectos de la tarjeta (con Melodee: MPC-Sample/Projects).', 'En la MPC: Projects -> ' + nm + ' -> Load.', '', 'Pads:', ...items.map((x) => '  ' + BK[x.pad >> 4] + String((x.pad & 15) + 1).padStart(2, '0') + '  ' + x.name), it.length > 128 ? '\n(Un proyecto de la MPC Sample tiene 128 pads, 8 bancos A-H: se han dejado fuera ' + (it.length - 128) + ' sonidos.)' : ''].join('\r\n');
      if (can) { await M.send('MPC-Sample/Projects', files, (i, n) => setDockMsg('Enviando a Melodee… ' + i + '/' + n)); setDockMsg('En la MPC: Projects → ' + nm + ' → Load'); return; }
      files.push({ name: 'LEEME_MPC.txt', data: enc.encode(readme) });
      saveBlobAs(makeZip(files), nm + '_MPC-Sample.zip'); setDockMsg(it.length > 128 ? 'MPC: solo caben 128 pads (A–H)' : 'Descargado para la MPC Sample');
    } else if (kind === 'mk2') {
      const list = it.slice(0, 160), dir = ascii(pack).slice(0, 24) || 'Pack';
      const files = list.map((x, k) => ({ name: `IMPORT/${dir}/${BK[k >> 4]}/${String((k & 15) + 1).padStart(2, '0')}_${ascii(x.name).slice(0, 24)}.wav`, data: wav16(resampleTo(padMin(x.s.audio), 48000), 48000), k }));
      const readme = ['Sample Pack Builder -> SP-404MK2 · ' + pack, '', '1. Copia la carpeta IMPORT de este zip en la raíz de la tarjeta SD (dentro queda IMPORT/' + dir + ').',
        '2. Mete la tarjeta en la SP. [SHIFT] + pad 14 (IMPORT/EXPORT) -> IMPORT -> IMPORT from SD-CARD -> SAMPLE.', '3. Elige el pad de destino del banco.',
        '4. Entra en ' + dir + ' y en la carpeta del banco (A, B…); [SHIFT] + [VALUE] marca varios.', '', 'WAV mono 16 bit / 48 kHz. Cada archivo lleva su número de pad (01-16) y cada banco su carpeta.', '',
        'Archivos:', ...files.map((f) => '  ' + f.name.replace('IMPORT/', '')), it.length > 160 ? '\n(Se han dejado fuera ' + (it.length - 160) + ' sonidos: máximo 160 = bancos A–J.)' : ''].join('\r\n');
      files.push({ name: 'LEEME_SP-404MK2.txt', data: enc.encode(readme) });
      saveBlobAs(makeZip(files), pack + '_SP-404MK2.zip'); setDockMsg('Descargado para la SP-404MK2');
    } else if (kind === 'scratch') {
      const pads = []; for (let b = 0; b < 4; b++) for (let p = 0; p < 16; p++) if (p !== 3) pads.push(b * 16 + p);     // pad 4 de cada banco = corte del crossfader
      const list = it.slice(0, pads.length), dir = ascii(pack).slice(0, 32) || 'Pack', root = 'ScratchHead/' + dir;
      const files = list.map((x, k) => { const pd = pads[k], b = BK[pd >> 4], n = String((pd & 15) + 1).padStart(2, '0'); return { name: `${b}/${b}${n}_${ascii(x.name).slice(0, 28)}.wav`, data: wav16(x.s.audio.length > SR * 90 ? x.s.audio.subarray(0, SR * 90) : x.s.audio, SR), pad: b + n }; });
      const man = ['scratchhead-banco 1', 'nombre ' + pack, ...files.map((f) => f.pad + ' ' + f.name)].join('\n') + '\n';
      const readme = ['Sample Pack Builder -> ScratchHead · ' + pack, '', 'Copia la carpeta ScratchHead de este zip dentro de Melodee/Samples en la tarjeta de la MPC Sample', '(queda Melodee/Samples/ScratchHead/' + dir + '/A, B, C y D). No la metas en Plugins/ScratchHead: al actualizar el plugin se borraría.', '',
        'En ScratchHead 1.1 o posterior: toca un pad, pulsa el encoder -> INICIO -> BANCOS SCRATCHHEAD -> ' + dir + ' -> «> CARGAR BANCO» y se cargan todos los bancos de una vez.', '(Con ScratchHead 1.0: entra en la carpeta de cada banco y elige el .wav de cada pad.)', 'Los nombres empiezan por su pad (A01, A02, A03, A05…): el pad 4 de cada banco se deja libre porque es el corte del crossfader.', '',
        'Pads:', ...files.map((f) => '  ' + f.pad + '  ' + f.name), it.length > pads.length ? '\n(Caben 60 sonidos: 15 por banco. Se han dejado fuera ' + (it.length - pads.length) + '.)' : ''].join('\r\n');
      const all = [...files, { name: 'scratchhead-banco.txt', data: enc.encode(man) }, { name: 'LEEME_ScratchHead.txt', data: enc.encode(readme) }];
      const M = window.SH && SH.melodee;
      if (M && M.can()) { await M.send('Melodee/Samples/' + root, all, (i, n) => setDockMsg('Enviando a Melodee… ' + i + '/' + n)); setDockMsg('En la MPC: Melodee/Samples/' + root); return; }
      saveBlobAs(makeZip(all.map((f) => ({ name: root + '/' + f.name, data: f.data }))), pack + '_ScratchHead.zip'); setDockMsg('Descargado para ScratchHead');
    }
  } catch (e) { console.error(e); showError('No se pudo exportar: ' + (e.message || e)); reportError(e, 'exportar ' + kind); }
}
function padMin(a) { const min = Math.ceil(SR * 0.12); if (a.length >= min) return a; const o = new Float32Array(min); o.set(a); return o; }   // la SP rechaza archivos de menos de ~100 ms
function setDockMsg(t) { const e = $('#dockmsg'); if (e) { e.textContent = t; clearTimeout(e._t); e._t = setTimeout(() => (e.textContent = ''), 8000); } }
(function initExports() {
  const b = $('#expdev'); if (!b) return;
  b.onclick = () => { const m = $('#expmenu'); m.hidden = !m.hidden; };
  document.querySelectorAll('#expmenu button').forEach((x) => (x.onclick = () => { $('#expmenu').hidden = true; exportDevice(x.dataset.k); }));
  document.addEventListener('click', (e) => { if (!e.target.closest('#expdev,#expmenu')) $('#expmenu').hidden = true; });
})();

/* ---------------------------------------------------------------- 26.12.36: unir, partir y corregir el corte antes de exportar */
function cutReextract(s) {
  const { L, R, sr } = CUT.src, br = s.kind === 'breaks' && s.bars;
  s.audio = finishAudio(L, R, s.s0, s.s1, sr, br ? 0.002 : 0.003, br ? 0.004 : 0.015);
  s.dur = s.audio.length / SR; s.peaks = peaksOf(s.audio); s.src = s.s0 / sr;
}
function cutSnapshot() { CUT.undo.push({ samples: samples.map((x) => ({ ...x })), excluded: new Set(excluded), overrides: { ...overrides } }); if (CUT.undo.length > 30) CUT.undo.shift(); cutUndoBtn(); }
function cutUndo() { const u = CUT.undo.pop(); if (!u) return; stopPlay(); samples = u.samples; excluded = u.excluded; overrides = u.overrides; renderGroups(); refresh(); cutUndoBtn(); }
function cutUndoBtn() { const b = $('#cutundo'); if (b) b.disabled = !CUT.undo.length; }
const cutOrder = () => samples.filter((x) => x.s0 != null).sort((a, b) => a.s0 - b.s0);
function cutNext(s) { const o = cutOrder(), i = o.indexOf(s); return i >= 0 ? o[i + 1] : null; }
function cutMerge(s) {                  // une este sonido con el que viene justo después en la pista
  const n = cutNext(s); if (!n) { setDockMsg('Es el último sonido de la pista'); return; }
  stopPlay(); cutSnapshot();
  s.s0 = Math.min(s.s0, n.s0); s.s1 = Math.max(s.s1, n.s1); s.reps = Math.max(s.reps || 1, 1);
  s.suffix = s.suffix.replace(/_x\d+$/, ''); cutReextract(s);
  samples = samples.filter((x) => x !== n); excluded.delete(n.id);
  renderGroups(); refresh(); select(s.id); setDockMsg('Unidos en un solo sonido');
}
function cutRelabel(s) {                // notas: si cambia el trozo, vuelve a medir la nota
  if (s.cat !== 'note' || !CUT.src) return;
  const { L, R, sr } = CUT.src, x = downMono(L.subarray(s.s0, s.s1), R ? R.subarray(s.s0, s.s1) : null, sr), F = { nf: Math.floor((x.length - WIN) / HOP) + 1 };
  const p = F.nf > 4 ? pitchOf(x, F, 0, F.nf) : null;
  if (p) { s.midi = p.midi; s.label = noteName(p.midi); s.rank = p.midi * 100 + (parseInt(s.id.slice(1), 36) % 100) / 1000; }
}
function cutRowExtras(row, s) {
  if (typeof MODE === 'undefined' || MODE !== 'cut' || s.s0 == null || !CUT.src) return;
  const wrap = document.createElement('span'); wrap.className = 'cx';
  wrap.innerHTML = '<button class="small" data-a="ed" title="Corregir el punto de corte (inicio y fin), partir en dos">✎ Corte</button><button class="small" data-a="mg" title="Unir con el sonido que viene después en la pista (frases partidas)">＋ Unir sig.</button>';
  wrap.querySelector('[data-a=ed]').onclick = (e) => { e.stopPropagation(); cutEditor(s); };
  wrap.querySelector('[data-a=mg]').onclick = (e) => { e.stopPropagation(); cutMerge(s); };
  row.appendChild(wrap);
}

/* editor del corte: onda del original con margen, inicio y fin arrastrables, pellizco o Ctrl+rueda para ampliar */
const CE = { s: null, a: 0, b: 0, v0: 0, v1: 0, pps: 0, cur: null, src: null, t0: 0, off: 0, end: 0 };
function cutEditor(s) {
  stopPlay(); const { sr } = CUT.src, len = CUT.src.L.length, d = s.s1 - s.s0, pad = Math.max(sr, Math.round(d * 0.6));
  Object.assign(CE, { s, a: s.s0, b: s.s1, v0: Math.max(0, s.s0 - pad), v1: Math.min(len, s.s1 + pad), cur: null });
  const n = cutNext(s), prevs = cutOrder(), pi = prevs.indexOf(s), pv = pi > 0 ? prevs[pi - 1] : null;
  CE.nb = n ? n.s0 : null; CE.pb = pv ? pv.s1 : null;
  $('#ced').hidden = false; $('#cedname').textContent = $('.row[data-id="' + s.id + '"] .name')?.textContent || '';
  const w = $('#cedwrap'); CE.pps = Math.max(20, (w.clientWidth - 2) / ((CE.v1 - CE.v0) / sr)); cedDraw(); w.scrollLeft = 0;
}
function cedX(i) { return (i - CE.v0) / CUT.src.sr * CE.pps; }
function cedI(x) { return Math.round(CE.v0 + x / CE.pps * CUT.src.sr); }
function cedDraw() {
  const { L, R, sr } = CUT.src, cv = $('#cedcv'), w = $('#cedwrap'), W = Math.max(w.clientWidth, Math.ceil((CE.v1 - CE.v0) / sr * CE.pps)), H = 150, dpr = Math.min(2, devicePixelRatio || 1);
  if (W > 32000) { CE.pps *= 32000 / W; return cedDraw(); }
  cv.style.width = W + 'px'; cv.style.height = H + 'px'; cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#12151b'; g.fillRect(0, 0, W, H);
  const xa = cedX(CE.a), xb = cedX(CE.b); g.fillStyle = 'rgba(94,234,212,.12)'; g.fillRect(xa, 0, xb - xa, H);
  for (const [v, c] of [[CE.pb, '#fb718555'], [CE.nb, '#fb718555']]) if (v != null && v > CE.v0 && v < CE.v1) { g.fillStyle = c; g.fillRect(cedX(v), 0, 2, H); }
  const spp = sr / CE.pps;
  for (let x = 0; x < W; x++) {
    const i0 = Math.floor(CE.v0 + x * spp), i1 = Math.min(L.length, Math.floor(CE.v0 + (x + 1) * spp)); let mn = 0, mx = 0;
    for (let i = i0; i < i1; i += Math.max(1, (i1 - i0) >> 6)) { const v = R ? (L[i] + R[i]) * 0.5 : L[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
    const inS = x >= xa && x <= xb; g.fillStyle = inS ? '#5eead4' : '#3b4354';
    g.fillRect(x, H / 2 - mx * H * 0.48, 1, Math.max(1, (mx - mn) * H * 0.48));
  }
  g.fillStyle = '#fbbf24'; g.fillRect(xa - 1, 0, 3, H); g.fillRect(xa - 1, 0, 12, 14); g.fillStyle = '#f87171'; g.fillRect(xb - 1, 0, 3, H); g.fillRect(xb - 11, H - 14, 12, 14);
  if (CE.cur != null) { g.fillStyle = '#fff'; g.fillRect(cedX(CE.cur), 0, 1, H); }
  $('#cedinfo').textContent = 'Inicio ' + fmtS(CE.a / sr) + ' · Fin ' + fmtS(CE.b / sr) + ' · dura ' + ((CE.b - CE.a) / sr).toFixed(2) + ' s' + (CE.cur != null ? ' · cursor ' + fmtS(CE.cur / sr) : '');
  $('#cedsplit').disabled = !(CE.cur != null && CE.cur > CE.a + sr * 0.05 && CE.cur < CE.b - sr * 0.05);
}
const fmtS = (t) => Math.floor(t / 60) + ':' + (t % 60).toFixed(2).padStart(5, '0');
function cedPlay(from) {
  if (CE.srcN) { try { CE.srcN.stop(); } catch (e) { } CE.srcN = null; }
  const { L, R, sr } = CUT.src, a = from ?? CE.a, n = Math.max(1, CE.b - a), b = actx.createBuffer(1, n, sr), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = R ? (L[a + i] + R[a + i]) * 0.5 : L[a + i];
  const src = actx.createBufferSource(); src.buffer = b; src.connect(actx.destination); src.start(); CE.srcN = src; CE.t0 = actx.currentTime; CE.off = a;
  const tick = () => { if (CE.srcN !== src) return; const i = CE.off + (actx.currentTime - CE.t0) * sr; if (i >= CE.b) { CE.srcN = null; cedDraw(); return; } CE.cur = Math.round(i); cedDraw(); requestAnimationFrame(tick); };
  src.onended = () => { if (CE.srcN === src) CE.srcN = null; }; tick();
}
function cedStop() { if (CE.srcN) { try { CE.srcN.stop(); } catch (e) { } CE.srcN = null; } }
function cedApply() {
  cedStop(); const s = CE.s; cutSnapshot(); s.s0 = CE.a; s.s1 = CE.b; cutReextract(s); cutRelabel(s);
  const inside = samples.filter((x) => x !== s && x.s0 != null && Math.min(x.s1, s.s1) - Math.max(x.s0, s.s0) > (x.s1 - x.s0) * 0.5);   // lo que ahora queda dentro se une
  if (inside.length) { samples = samples.filter((x) => !inside.includes(x)); s.suffix = s.suffix.replace(/_x\d+$/, ''); }
  $('#ced').hidden = true; renderGroups(); refresh(); select(s.id); setDockMsg('Corte corregido');
}
function cedSplit() {
  cedStop(); const s = CE.s, at = CE.cur; cutSnapshot();
  const t = { ...s, id: s.id + 'p' + Date.now().toString(36).slice(-3), s0: at, s1: CE.b, suffix: s.suffix.replace(/_x\d+$/, '') };
  s.s0 = CE.a; s.s1 = at; s.suffix = t.suffix; cutReextract(s); cutReextract(t); cutRelabel(s); cutRelabel(t);
  samples.push(t); $('#ced').hidden = true; renderGroups(); refresh(); select(s.id); setDockMsg('Partido en dos');
}
(function initCed() {
  if (!$('#ced')) return;
  const cv = $('#cedcv'), w = $('#cedwrap'); let drag = null, pin = null;
  const pos = (e) => { const r = cv.getBoundingClientRect(); return e.clientX - r.left; };
  const zoomAt = (f, cx) => { const i = cedI(w.scrollLeft + cx); CE.pps = Math.max(5, Math.min(20000, CE.pps * f)); cedDraw(); w.scrollLeft = Math.max(0, cedX(i) - cx); };
  cv.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' && pin) return;
    const x = pos(e), xa = cedX(CE.a), xb = cedX(CE.b), tol = e.pointerType === 'touch' ? 22 : 10;
    drag = Math.abs(x - xa) < tol ? 'a' : Math.abs(x - xb) < tol ? 'b' : 'c'; cv.setPointerCapture(e.pointerId);
    if (drag === 'c') { CE.cur = cedI(x); cedDraw(); }
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag || pin) return; const i = Math.max(CE.v0, Math.min(CE.v1, cedI(pos(e)))), sr = CUT.src.sr;
    if (drag === 'a') CE.a = Math.min(i, CE.b - Math.round(sr * 0.03)); else if (drag === 'b') CE.b = Math.max(i, CE.a + Math.round(sr * 0.03)); else CE.cur = i;
    cedDraw();
  });
  cv.addEventListener('pointerup', () => { drag = null; });
  cv.addEventListener('pointercancel', () => { drag = null; });
  w.addEventListener('wheel', (e) => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); const r = w.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1.25 : 0.8, e.clientX - r.left); }, { passive: false });
  w.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { drag = null; const [a, b] = e.touches; pin = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2 }; e.preventDefault(); } }, { passive: false });
  w.addEventListener('touchmove', (e) => {
    if (!pin || e.touches.length !== 2) return; e.preventDefault(); const [a, b] = e.touches, d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), cx = (a.clientX + b.clientX) / 2, r = w.getBoundingClientRect();
    w.scrollLeft -= cx - pin.x; if (d > 10) zoomAt(d / pin.d, cx - r.left); pin.d = d; pin.x = cx;
  }, { passive: false });
  w.addEventListener('touchend', (e) => { if (e.touches.length < 2) pin = null; });
  $('#cedplay').onclick = () => cedPlay(); $('#cedfrom').onclick = () => cedPlay(CE.cur != null && CE.cur < CE.b ? CE.cur : CE.a); $('#cedstop').onclick = cedStop;
  $('#cedok').onclick = cedApply; $('#cedno').onclick = () => { cedStop(); $('#ced').hidden = true; }; $('#cedsplit').onclick = cedSplit;
  $('#cedwide').onclick = () => { const sr = CUT.src.sr, len = CUT.src.L.length; CE.v0 = Math.max(0, CE.v0 - sr * 3); CE.v1 = Math.min(len, CE.v1 + sr * 3); cedDraw(); };
  $('#cedtoA').onclick = () => { if (CE.pb != null) { CE.a = Math.min(CE.a, CE.pb); CE.v0 = Math.max(0, Math.min(CE.v0, CE.a - CUT.src.sr * 0.5)); cedDraw(); } };
  $('#cedtoB').onclick = () => { if (CE.nb != null) { const nx = cutNext(CE.s); CE.b = Math.max(CE.b, nx ? nx.s1 : CE.b); CE.v1 = Math.min(CUT.src.L.length, Math.max(CE.v1, CE.b + CUT.src.sr * 0.5)); cedDraw(); } };
  $('#cutundo').onclick = cutUndo;
})();
