/* Label Check SPEED TEST copy of ocr-paddle/paddle-worker-13.js (turbo/index.html only; the app never loads it).
   Two changes: the models come from ../ocr-paddle/, and ?t=N in this file's address sets the WebAssembly threads
   (threads need the page headers that turbo/coi-sw.js adds). Made by tools/make_turbo_reader.py. */
/* Label Check — PaddleOCR reader (v2.23; v2.31: curved and tilted lines are straightened before reading;
   v2.33: the Cyrillic reader is PP-OCRv5 cyrillic (rec-eslav-5.onnx). Runs in a Web Worker.
   v2.78: helper readers. One WebAssembly reader uses one core, and GitHub Pages cannot send the headers that WebAssembly
   threads need. So this worker starts up to 2 more copies of this file (worker name 'rec') and shares the boxes with them.
   The text does not change: every box is read by the same model with the same input; only more boxes are read at the same time.)
   Models: PP-OCR (det v3 + rec Latin v3 / rec Cyrillic v5), Apache-2.0 (see LICENSE-Apache-2.0.txt in ocr/), ONNX files from
   huggingface.co/monkt/paddleocr-onnx (det, Latin) and github.com/PT-Perkasa-Pilar-Utama/ppu-paddle-ocr-models (Cyrillic v5,
   dictionary without its first empty line). Engine: onnxruntime-web 1.20.1 (MIT), WebAssembly, one thread.
   New file name on purpose when the code changes: phones keep ocr-paddle/ files forever.
   Message in:  { id, image: Uint8Array (PNG/JPEG), lang: 'eng'|'deu'|'bul'|…, layout?: true, maxside?: number }
   Message out: { id, text, conf, tsv, ms, layout, boxes } or { id, error }   (and { id, step } while loading)
   v2.85 (paddle-worker-6.js): while the boxes of the main read are read: { id, step: 'boxes', done, total } (at most every
   120 ms), so the app can show the real progress (user 4 Dec: "I want a visible progress bar or circle").
   v2.95 (paddle-worker-7.js; user 6 Dec: "any other idea to generally repair this?" -> "read with the name list"): the reader
   gives a score for every letter at every step. A word that is not a known word ("Meersaliz") is read again against the known
   words close to it (data/lexicon.txt: food names, INCI names, additive names): the known word that the scores explain almost as
   well as the letters read wins ("Meersalz"); its capitals and accents come from the photo. Clear letters are never changed:
   a known word that needs another letter where the reader was sure scores low and loses. { lexicon: false } switches it off.
   "tsv" has the same columns as the Tesseract reader (level 5 rows), so the app code that finds the list does not change.
   v3.05 (paddle-worker-9.js; reader plan step 4, "Word Beam Search"): after the known-word step, a run of letters and spaces
   that still has a word the app does not know ("Senfund", "tracesof", "естественароматизантотслънчогледовомасло") is read again
   with several readings side by side; a known word may take its letters and spaces from the reader's other choices (a space the
   reader lost or added) when the frames allow it (an unknown word costs WBS_OOV, e^3 = 20 times). The signs and digits between
   the runs stay exactly as read (commas, brackets, %, *). A new reading is kept only when it has fewer unknown words.
   v2.97 (paddle-worker-8.js; research 6 Dec): the Cyrillic reader puts Latin letters of the same shape into Bulgarian words
   ("Brлexидpaти", "проgykm"). Before a word is checked against the known words, such letters take the word's alphabet (the same
   rule as LCDB.fixScript in the app: letters of one alphabet only decide, else the line; m/u can be м/т and и/у: the known word
   wins), and a known word may use the scores of a look-alike letter of the other alphabet ("а" from "a").
   v3.21 (paddle-worker-10.js; user 10 Dec: the granola and the seed mix read mixed lists): columns side by side (a table
   "Zutaten 23 % | Ingrédients 23 % | Nährwerte") are kept apart: a gap at the same place in 3+ rows that no box crosses is a column
   edge, and boxes on its two sides are not joined into one line (colEdges). A number on the right ("23 %") is no column of its own.
   Gold 1000: see HANDOFF (no photo worse).
   v3.22 (paddle-worker-11.js; user 11 Dec: "yes start" the faster finder): the alphabet check reads only the start of the 8 widest
   boxes (SAMPLE_CAP = 240 px of the 48 px high reader input, about 10 letters each) instead of the whole boxes. It took 0.6-1.3 s of
   every read without a known alphabet; a Latin label read those 8 boxes twice (Cyrillic reader for the check, then the Latin reader).
   Gold 1000 photos: the check 999 -> 348 ms (one reader); the same alphabet on 994 photos, 6 change, all to the reader of the list
   the app wants (4 Romanian / Czech / Slovenian / Croatian lists were read with the Cyrillic reader; 2 Bulgarian packs with an English
   list now get the Latin reader). The user's 12 photos + 16 test photos: the same box, list and text. A Cyrillic label now reads its
   8 boxes again with the Cyrillic reader (the short check cannot be kept): about 0.1 s more there.
   v3.24 (paddle-worker-12.js; user 11 Dec: "ok go" after the column study): lines are joined into blocks as before, but a join
   stops when it would cross a column edge, when the block has no line just above in the same column, or when the step is much
   bigger than the block's own line step (a title, the next language). Gold 1000: 74.81 -> 75.17 % (+31 names, 12 photos better,
   4 worse). The user's granola box: 27 -> 9 % of the photo, the whole English list. See _proposals/v3.24-columns.
   v3.25 (paddle-worker-13.js; user 11 Dec "Mixed-alphabet labels", photo 09: BIH + BG + GR on one pack): one alphabet per photo read the
   Bulgarian list of a mostly Latin label with the Latin reader (almost nothing came out). A wide box with far fewer signs than its width
   holds is read again with the East-Slavic reader; that read stays when it is mostly Cyrillic with 2+ Cyrillic words of 4+ letters.
   Gold 1000: 976 photos the same, 24 changed: 1 photo -1 name, 1 Bulgarian list now found (7 names). The pretzels: the BG list, 27 of 32. */
'use strict';
const BASE = new URL('../ocr-paddle/', self.location.href).href;
const TURBO_T = Math.max(1, Math.min(8, parseInt(new URL(self.location.href).searchParams.get('t'), 10) || 1));
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
let det = null;
const recs = {};
let lexOn = true;                 // v2.95: a message can switch it off ({ lexicon: false }) for tests and comparisons
let ortReady = null;

async function loadOrt() {
  if (ortReady) return ortReady;
  ortReady = (async () => {
    importScripts(BASE + 'ort.wasm.min.js');
    ort.env.wasm.wasmPaths = self.crossOriginIsolated ? new URL('ort/', self.location.href).href : BASE;   // turbo/ort/ = ../ocr-paddle/ (coi-sw.js)
    ort.env.wasm.numThreads = TURBO_T;   // speed test: 1 = the app today
    ort.env.wasm.proxy = false;
  })();
  return ortReady;
}
async function fetchBuf(name) {
  const r = await fetch(BASE + name);
  if (!r.ok) throw new Error('paddle file ' + name + ' ' + r.status);
  return new Uint8Array(await r.arrayBuffer());
}
async function getDet() {
  if (det) return det;
  det = await ort.InferenceSession.create(await fetchBuf('det.onnx'), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  return det;
}
const REC_FILE = { latin: 'latin', eslav: 'eslav-5' };   // v2.33: rec-eslav-5.onnx + dict-eslav-5.txt
async function getRec(kind) {
  if (recs[kind]) return recs[kind];
  const f = REC_FILE[kind] || kind;
  const bytes = await fetchBuf('rec-' + f + '.onnx');
  const sess = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  const dict = new TextDecoder('utf-8').decode(await fetchBuf('dict-' + f + '.txt')).split('\n');
  if (dict[dict.length - 1] === '') dict.pop();
  recs[kind] = { sess, bytes, chars: [''].concat(dict.map(s => s.replace(/\r$/, '')), [' ']) };   // bytes: for the helper readers
  return recs[kind];
}

// ---- detection (DB): probability map -> boxes ----
async function detect(bmp, maxside, pixCap) {
  const w = bmp.width, h = bmp.height;
  let r = Math.min(1, maxside / Math.max(w, h));
  if (r >= 1 && Math.max(w, h) < maxside) r = Math.min(2, maxside / Math.max(w, h));
  if (w * r * h * r > pixCap) r *= Math.sqrt(pixCap / (w * r * h * r));
  const nh = Math.max(32, Math.round(h * r / 32) * 32), nw = Math.max(32, Math.round(w * r / 32) * 32);
  const cv = new OffscreenCanvas(nw, nh), cx = cv.getContext('2d', { willReadFrequently: true });
  cx.imageSmoothingQuality = 'high';
  cx.drawImage(bmp, 0, 0, nw, nh);
  const px = cx.getImageData(0, 0, nw, nh).data, n = nw * nh, x = new Float32Array(3 * n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    x[i] = (px[j] / 255 - MEAN[0]) / STD[0]; x[n + i] = (px[j + 1] / 255 - MEAN[1]) / STD[1]; x[2 * n + i] = (px[j + 2] / 255 - MEAN[2]) / STD[2];
  }
  const s = await getDet();
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, nh, nw]) });
  const p = out[s.outputNames[0]].data;
  // connected components of p > 0.3 (4-neighbour)
  const lab = new Int32Array(n), stack = new Int32Array(n), boxes = [];
  const THR = 0.3, UNCLIP = 1.8, MINSCORE = 0.5;
  let L = 0;
  for (let i0 = 0; i0 < n; i0++) {
    if (lab[i0] || p[i0] <= THR) continue;
    L++; let sp = 0; stack[sp++] = i0; lab[i0] = L;
    let x0 = nw, y0 = nh, x1 = 0, y1 = 0, area = 0, sum = 0;
    while (sp) {
      const i = stack[--sp], yy = (i / nw) | 0, xx = i - yy * nw;
      area++; sum += p[i];
      if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy;
      if (xx > 0 && !lab[i - 1] && p[i - 1] > THR) { lab[i - 1] = L; stack[sp++] = i - 1; }
      if (xx < nw - 1 && !lab[i + 1] && p[i + 1] > THR) { lab[i + 1] = L; stack[sp++] = i + 1; }
      if (yy > 0 && !lab[i - nw] && p[i - nw] > THR) { lab[i - nw] = L; stack[sp++] = i - nw; }
      if (yy < nh - 1 && !lab[i + nw] && p[i + nw] > THR) { lab[i + nw] = L; stack[sp++] = i + nw; }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (bw < 4 || bh < 4 || sum / area < MINSCORE) continue;
    const d = area * UNCLIP / (2 * (bw + bh));
    boxes.push({ x0: Math.max(0, x0 - d) * w / nw, y0: Math.max(0, y0 - d) * h / nh, x1: Math.min(nw, x1 + 1 + d) * w / nw, y1: Math.min(nh, y1 + 1 + d) * h / nh,
      line: midLine(lab, L, nw, x0, y0, bw, bh, d, w / nw, h / nh) });
  }
  return boxes;
}

// ---- v2.31: the middle line of a text area ----
// On a bottle or a tilted photo a text line is curved or slanted. A level rectangle around it also holds parts of the lines
// above and below, and the reader gets the text squashed. So: per column of the area, take the top and the bottom of the
// text, fit a smooth curve through the middle (2nd or 3rd degree), and later cut a straight strip along that curve.
// Measured on 9 test photos (Python copy of this code, list box placed by hand): 112 -> 146 of 178 names right;
// 4 Fuze Tea photos 3 -> 29 of 60. Upright text, short words and two lines grown together keep the rectangle (null).
const LINE_PAD = 1.4;            // strip height = (text height + 2 x unclip) x 1.4: 1.3-1.5 was best, 1.0 and 1.7 were worse
function midLine(lab, L, nw, x0, y0, bw, bh, d, sx, sy) {
  if (bh > bw * 1.5 || bw < bh * 2.2) return null;
  const top = new Int32Array(bw).fill(-1), bot = new Int32Array(bw).fill(-1);
  for (let yy = 0; yy < bh; yy++) {
    const row = (y0 + yy) * nw + x0;
    for (let xx = 0; xx < bw; xx++) if (lab[row + xx] === L) { if (top[xx] < 0) top[xx] = yy; bot[xx] = yy; }
  }
  const xs = [], hs = [], ms = [];
  for (let xx = 0; xx < bw; xx++) if (top[xx] >= 0) { xs.push(xx); hs.push(bot[xx] - top[xx] + 1); ms.push((top[xx] + bot[xx]) / 2); }
  if (xs.length < 6) return null;
  const sorted = hs.slice().sort((a, b) => a - b), med = sorted[sorted.length >> 1], p90 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))];
  if (med < 2 || p90 > 1.9 * med) return null;                    // two lines grown together, or a picture
  const gx = [], gy = [];
  for (let i = 0; i < xs.length; i++) if (Math.abs(hs[i] - med) < 0.6 * med + 1) { gx.push(xs[i]); gy.push(ms[i]); }
  if (gx.length < 6) return null;
  const deg = bw < 25 * med ? 2 : 3, xm = (bw - 1) / 2, xr = Math.max(1, (bw - 1) / 2);
  const c = polyFit(gx.map(v => (v - xm) / xr), gy, deg);
  if (!c) return null;
  return { c, xm, xr, med, d, x0, y0, bw, sx, sy };
}
// Least squares through the points (normal equations, x already scaled to about -1..1).
function polyFit(xs, ys, deg) {
  const m = deg + 1, A = [];
  for (let i = 0; i < m; i++) { A.push(new Float64Array(m + 1)); }
  for (let k = 0; k < xs.length; k++) {
    const pw = [1]; for (let i = 1; i < 2 * m; i++) pw.push(pw[i - 1] * xs[k]);
    for (let i = 0; i < m; i++) { for (let j = 0; j < m; j++) A[i][j] += pw[i + j]; A[i][m] += pw[i] * ys[k]; }
  }
  for (let i = 0; i < m; i++) {
    let piv = i; for (let r = i + 1; r < m; r++) if (Math.abs(A[r][i]) > Math.abs(A[piv][i])) piv = r;
    if (Math.abs(A[piv][i]) < 1e-12) return null;
    [A[i], A[piv]] = [A[piv], A[i]];
    for (let r = 0; r < m; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let cc = i; cc <= m; cc++) A[r][cc] -= f * A[i][cc]; }
  }
  return A.map((row, i) => row[m] / row[i]);
}
const polyAt = (ln, x) => { const t = (x - ln.xm) / ln.xr; let v = 0, p = 1; for (const k of ln.c) { v += k * p; p *= t; } return v; };
const polySlope = (ln, x) => { const t = (x - ln.xm) / ln.xr; let v = 0, p = 1; for (let k = 1; k < ln.c.length; k++) { v += k * ln.c[k] * p; p *= t; } return v / ln.xr; };

// Cut a straight strip along the middle line, 48 px high, ready for the reader. null = use the rectangle.
function lineStrip(bmp, ln) {
  const { d, bw, sx, sy } = ln;
  const half = (ln.med / 2 + d) * sy * LINE_PAD;
  const N = Math.max(20, Math.ceil((bw + 2 * d) * sx));
  const X = new Float64Array(N), Y = new Float64Array(N), S = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const x = -d + (bw - 1 + 2 * d) * i / (N - 1), xc = Math.min(bw - 1, Math.max(0, x));
    const y = polyAt(ln, xc) + polySlope(ln, xc) * (x - xc);       // straight on past the ends
    X[i] = (ln.x0 + x + 0.5) * sx; Y[i] = (ln.y0 + y + 0.5) * sy;
    if (i) S[i] = S[i - 1] + Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]);
  }
  const len = S[N - 1];
  if (!(len >= 4) || !(half > 1)) return null;
  const Hn = Math.max(8, Math.ceil(2 * half)), f = Math.min(1, 128 / Hn);   // sample at most 128 px high, the browser scales to 48 later
  const Wo = Math.max(4, Math.round(len * f)), Ho = Math.max(8, Math.round(Hn * f));
  const px = new Float64Array(Wo), py = new Float64Array(Wo), nx = new Float64Array(Wo), ny = new Float64Array(Wo);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let u = 0, j = 0; u < Wo; u++) {
    const su = len * u / (Wo - 1);
    while (j < N - 2 && S[j + 1] < su) j++;
    const seg = S[j + 1] - S[j] || 1, a = Math.min(1, Math.max(0, (su - S[j]) / seg));
    px[u] = X[j] + (X[j + 1] - X[j]) * a; py[u] = Y[j] + (Y[j + 1] - Y[j]) * a;
    const tx = X[j + 1] - X[j], ty = Y[j + 1] - Y[j], tn = Math.hypot(tx, ty) || 1;
    nx[u] = -ty / tn; ny[u] = tx / tn;                                // normal, pointing down
    for (const o of [-half, half]) {
      const qx = px[u] + o * nx[u], qy = py[u] + o * ny[u];
      if (qx < minX) minX = qx; if (qx > maxX) maxX = qx; if (qy < minY) minY = qy; if (qy > maxY) maxY = qy;
    }
  }
  // the photo area under the strip, at the sampling scale (the browser scales down with a proper filter)
  const rx0 = Math.max(0, Math.floor(minX) - 2), ry0 = Math.max(0, Math.floor(minY) - 2);
  const rx1 = Math.min(bmp.width, Math.ceil(maxX) + 2), ry1 = Math.min(bmp.height, Math.ceil(maxY) + 2);
  if (rx1 - rx0 < 2 || ry1 - ry0 < 2) return null;
  const rw = Math.max(2, Math.round((rx1 - rx0) * f)), rh = Math.max(2, Math.round((ry1 - ry0) * f));
  const fx = rw / (rx1 - rx0), fy = rh / (ry1 - ry0);
  const rc = new OffscreenCanvas(rw, rh), rcx = rc.getContext('2d', { willReadFrequently: true });
  rcx.imageSmoothingQuality = 'high';
  rcx.drawImage(bmp, rx0, ry0, rx1 - rx0, ry1 - ry0, 0, 0, rw, rh);
  const src = rcx.getImageData(0, 0, rw, rh).data;
  const out = new ImageData(Wo, Ho), o4 = out.data;
  for (let v = 0; v < Ho; v++) {
    const off = -half + 2 * half * v / (Ho - 1);
    for (let u = 0; u < Wo; u++) {
      let qx = (px[u] + off * nx[u] - rx0) * fx - 0.5, qy = (py[u] + off * ny[u] - ry0) * fy - 0.5;
      qx = Math.min(rw - 1, Math.max(0, qx)); qy = Math.min(rh - 1, Math.max(0, qy));
      const ix = Math.min(rw - 2, qx | 0), iy = Math.min(rh - 2, qy | 0), ax = qx - ix, ay = qy - iy;
      const i00 = (iy * rw + ix) * 4, i01 = i00 + 4, i10 = i00 + rw * 4, i11 = i10 + 4, k = (v * Wo + u) * 4;
      for (let ch = 0; ch < 3; ch++) {
        o4[k + ch] = (src[i00 + ch] * (1 - ax) + src[i01 + ch] * ax) * (1 - ay) + (src[i10 + ch] * (1 - ax) + src[i11 + ch] * ax) * ay;
      }
      o4[k + 3] = 255;
    }
  }
  const sc = new OffscreenCanvas(Wo, Ho); sc.getContext('2d').putImageData(out, 0, 0);
  const W = Math.max(8, Math.min(3200, Math.ceil(len * 48 / Hn)));
  const cv = new OffscreenCanvas(W, 48), cx = cv.getContext('2d', { willReadFrequently: true });
  cx.imageSmoothingQuality = 'high';
  cx.drawImage(sc, 0, 0, W, 48);
  return { W, px: cx.getImageData(0, 0, W, 48).data };
}

// ---- recognition (CRNN + CTC) ----
function boxStrip(bmp, b) {
  let sx = Math.floor(b.x0), sy = Math.floor(b.y0), sw = Math.max(1, Math.ceil(b.x1) - sx), sh = Math.max(1, Math.ceil(b.y1) - sy);
  const vertical = sh > sw * 1.5;
  const tw = vertical ? sh : sw, th = vertical ? sw : sh;
  const W = Math.max(8, Math.min(3200, Math.ceil(tw * 48 / th)));
  const cv = new OffscreenCanvas(W, 48), cx = cv.getContext('2d', { willReadFrequently: true });
  cx.imageSmoothingQuality = 'high';
  if (vertical) { cx.translate(0, 48); cx.rotate(-Math.PI / 2); cx.drawImage(bmp, sx, sy, sw, sh, 0, 0, W, 48); }
  else cx.drawImage(bmp, sx, sy, sw, sh, 0, 0, W, 48);
  return { W, px: cx.getImageData(0, 0, W, 48).data };
}
let straightOn = true;            // a message can switch it off ({ straight: false }) for tests and comparisons
const SAMPLE_CAP = 240;           // v3.22: the alphabet check reads only the first 240 px of a box (the reader input is 48 px high)
const MIXED_ON = true, MIXED_SHARE = 0.3;   // v3.25: a wide box with fewer signs than 30 % of what its width holds is read again (mixed alphabets)
// One box -> the reader's input (the same for both readers). v2.78: split from the reading, so a helper can read it.
function boxInput(bmp, b) {
  let strip = null;
  if (straightOn && b.line) { try { strip = lineStrip(bmp, b.line); } catch (e) { strip = null; } }
  if (strip) b.straight = true; else strip = boxStrip(bmp, b);
  if (b.cap && strip.W > b.cap) {   // v3.22: only the start of the box (the alphabet check)
    const W0 = strip.W, W1 = b.cap, p1 = new Uint8ClampedArray(W1 * 48 * 4);
    for (let y = 0; y < 48; y++) p1.set(strip.px.subarray(y * W0 * 4, (y * W0 + W1) * 4), y * W1 * 4);
    strip = { W: W1, px: p1 };
  }
  const { W, px } = strip, n = W * 48, x = new Float32Array(3 * n);
  for (let i = 0, j = 0; i < n; i++, j += 4) { x[i] = px[j] / 127.5 - 1; x[n + i] = px[j + 1] / 127.5 - 1; x[2 * n + i] = px[j + 2] / 127.5 - 1; }
  return { W, x };
}
// ---- v2.95: known words (data/lexicon.txt) ----
const nrm = s => String(s).toLowerCase().replace(/ß/g, 'ss').replace(/ё/g, 'е').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
let lex = null, lexTask = null;
function getLex() {
  if (!lexTask) lexTask = fetch(BASE + '../data/lexicon.txt').then(r => (r.ok ? r.text() : '')).then(txt => {
    const set = new Set(), byLen = new Map();
    for (const w of txt.split('\n')) { if (!w) continue; set.add(w); if (!byLen.has(w.length)) byLen.set(w.length, []); byLen.get(w.length).push(w); }
    lex = set.size ? { set, byLen } : null;
    trie = lex ? buildTrie([...set, ...SHORT_W]) : null;   // v3.05
    return lex;
  }).catch(() => null);
  return lexTask;
}
// the reader's letters grouped by their plain form: 'a' = a A á à ä Ä … (a known word is plain letters; the photo decides the form)
// v2.97: r.own = only this letter (for the text of a known word); r.cls also has the look-alike letters of the other alphabet
const TWIN = [['a', 'а'], ['c', 'с'], ['e', 'е'], ['o', 'о'], ['p', 'р'], ['x', 'х'], ['y', 'у'], ['k', 'к'], ['m', 'м'], ['m', 'т'], ['u', 'и'], ['g', 'д'], ['r', 'г'], ['n', 'п'], ['b', 'в'], ['h', 'н'], ['t', 'т']];
function classes(r) {
  if (r.cls) return r.cls;
  const m = new Map();
  r.chars.forEach((ch, i) => { if (!ch || ch === ' ') return; const k = nrm(ch); if (k.length !== 1 || !/[a-zа-я]/.test(k)) return; if (!m.has(k)) m.set(k, []); m.get(k).push(i); });
  r.own = m;
  const mm = new Map([...m].map(([k, v]) => [k, v.slice()]));
  for (const [l, c] of TWIN) if (m.has(l) && m.has(c)) { mm.get(c).push(...m.get(l)); mm.get(l).push(...m.get(c)); }
  r.cls = mm;
  return mm;
}
// v2.97: one alphabet per word (as LCDB.fixScript(text, true) in the app)
const L2C = { A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т', X: 'Х', Y: 'У', a: 'а', c: 'с', e: 'е', o: 'о', p: 'р', x: 'х', y: 'у', k: 'к', m: 'м', u: 'и', g: 'д', r: 'г', n: 'п' };
const C2L = { А: 'A', В: 'B', С: 'C', Е: 'E', Н: 'H', К: 'K', М: 'M', О: 'O', Р: 'P', Т: 'T', Х: 'X', У: 'Y', а: 'a', с: 'c', е: 'e', о: 'o', р: 'p', х: 'x', у: 'y', к: 'k', и: 'u', т: 'm', м: 'm', п: 'n' };
const ALT = { m: 'т', u: 'у' }, SHORT_BG = new Set(['от', 'до', 'по', 'на', 'за', 'се', 'да', 'не', 'при', 'със', 'без', 'или', 'към', 'след', 'като', 'през']);
const isC = ch => /\p{Script=Cyrillic}/u.test(ch), isLt = ch => /\p{Script=Latin}/u.test(ch);
function foldToks(toks) {
  let tc = 0, tl = 0;
  for (const t of toks) { if (isC(t.ch)) tc++; else if (isLt(t.ch)) tl++; }
  if (!tc || !tl) return false;
  const side0 = tc >= 2 * tl ? 1 : tl >= 2 * tc ? -1 : 0, isL = ch => /\p{L}/u.test(ch);
  let changed = false;
  for (let i = 0; i < toks.length;) {
    if (!isL(toks[i].ch)) { i++; continue; }
    let j = i; while (j < toks.length && isL(toks[j].ch)) j++;
    let c = 0, l = 0, oc = 0, ol = 0;
    for (let q = i; q < j; q++) { const ch = toks[q].ch; if (isC(ch)) { c++; if (!C2L[ch]) oc++; } else if (isLt(ch)) { l++; if (!L2C[ch]) ol++; } }
    if (c && l && toks.slice(i, j).every(t => [...t.ch].length === 1)) {
      const side = oc > ol ? 1 : ol > oc ? -1 : side0 || (c > l ? 1 : l > c ? -1 : 0);
      if (side < 0) for (let q = i; q < j; q++) { const v = C2L[toks[q].ch]; if (v) { toks[q].ch = v; changed = true; } }
      else if (side > 0) {
        const alt = []; for (let q = i; q < j; q++) if (ALT[toks[q].ch]) alt.push(q);
        const word = mask => { let w = ''; for (let q = i; q < j; q++) { const ch = toks[q].ch, k = alt.indexOf(q); w += k >= 0 && k < 3 && (mask >> k) & 1 ? ALT[ch] : L2C[ch] || ch; } return w; };
        const known = w => { const k = nrm(w); return SHORT_BG.has(k) || !!(lex && lex.set.has(k)); };
        let best = word(0);
        if (alt.length && !known(best)) for (let mask = 1; mask < (1 << Math.min(3, alt.length)); mask++) { const w = word(mask); if (known(w)) { best = w; break; } }
        const arr = [...best]; for (let q = i; q < j; q++) if (toks[q].ch !== arr[q - i]) { toks[q].ch = arr[q - i]; changed = true; }
      }
    }
    i = j;
  }
  return changed;
}
function editDist(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let p = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const c = [i]; let mn = i;
    for (let j = 1; j <= b.length; j++) { const v = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); c.push(v); if (v < mn) mn = v; }
    if (mn > max) return max + 1;
    p = c;
  }
  return p[b.length];
}
// best path (Viterbi) of a word over the frames a..b: log score and, per letter, the reader's own letter (case, accents)
function wordPath(d, C, a, b, word, cls, chars, own) {
  const L = word.length, S = 2 * L + 1, NEG = -1e30, lab = [], mine = [];
  for (let i = 0; i < L; i++) { const c = cls.get(word[i]); if (!c) return null; lab.push(c); mine.push((own && own.get(word[i])) || c); }
  const em = (t, s) => { if (s % 2 === 0) return Math.log(d[t * C] + 1e-12); let best = 0; for (const c of lab[(s - 1) >> 1]) if (d[t * C + c] > best) best = d[t * C + c]; return Math.log(best + 1e-12); };
  const n = b - a + 1;
  if (n < L) return null;
  let prev = new Float64Array(S).fill(NEG);
  const back = [];
  prev[0] = em(a, 0); prev[1] = em(a, 1);
  back.push(new Int8Array(S));
  for (let t = a + 1; t <= b; t++) {
    const cur = new Float64Array(S).fill(NEG), bk = new Int8Array(S);
    for (let s = 0; s < S; s++) {
      let v = prev[s], k = 0;
      if (s > 0 && prev[s - 1] > v) { v = prev[s - 1]; k = 1; }
      if (s > 1 && s % 2 === 1 && word[(s - 1) >> 1] !== word[(s - 3) >> 1] && prev[s - 2] > v) { v = prev[s - 2]; k = 2; }
      if (v > NEG / 2) cur[s] = v + em(t, s);
      bk[s] = k;
    }
    back.push(bk); prev = cur;
  }
  let s = prev[S - 1] >= prev[S - 2] ? S - 1 : S - 2, score = prev[s];
  if (score < NEG / 2) return null;
  const at = new Array(L).fill(-1);   // the frame where each letter is strongest on the path
  const atv = new Array(L).fill(-1);
  for (let t = b; t >= a; t--) {
    if (s % 2 === 1) { const li = (s - 1) >> 1; let bv = -1; for (const c of lab[li]) if (d[t * C + c] > bv) bv = d[t * C + c]; if (bv > atv[li]) { atv[li] = bv; at[li] = t; } }
    const k = back[t - a][s]; s -= k;
  }
  let out = '';
  for (let i = 0; i < L; i++) { let bi = mine[i][0], bv = -1; for (const c of mine[i]) if (d[at[i] * C + c] > bv) { bv = d[at[i] * C + c]; bi = c; } out += chars[bi]; }
  return { score, text: out };
}
const LEX_MARGIN = 3;            // the known word may explain the frames up to e^3 (about 20 times) worse than the letters read
function lexFix(d, T, C, toks, r) {
  if (!lex || !toks.length) return null;
  const cls = classes(r), chars = r.chars, isL = ch => /\p{L}/u.test(ch);
  let changed = false;
  const words = [];
  for (let i = 0; i < toks.length;) {
    if (!isL(toks[i].ch)) { i++; continue; }
    let j = i; while (j < toks.length && isL(toks[j].ch)) j++;
    words.push([i, j]); i = j;
  }
  for (const [i, j] of words) {
    const word = toks.slice(i, j).map(x => x.ch).join(''), w = nrm(word);
    if (w.length < 4 || lex.set.has(w) || !/^[a-zа-я]+$/.test(w)) continue;
    const max = w.length <= 5 ? 1 : 2, cand = [];
    for (let len = w.length - max; len <= w.length + max; len++) for (const k of lex.byLen.get(len) || []) { const e = editDist(w, k, max); if (e <= max) cand.push([e, k]); }
    if (!cand.length) continue;
    cand.sort((x, y) => x[0] - y[0]);
    const a = i > 0 ? toks[i - 1].t1 + 1 : Math.max(0, toks[i].t0 - 2), b = j < toks.length ? toks[j].t0 - 1 : Math.min(T - 1, toks[j - 1].t1 + 2);
    let greedy = 0; for (let t = a; t <= b; t++) { let bv = 0; for (let c = 0; c < C; c++) if (d[t * C + c] > bv) bv = d[t * C + c]; greedy += Math.log(bv + 1e-12); }
    let best = null;
    for (const [, k] of cand.slice(0, 40)) { const p = wordPath(d, C, a, b, k, cls, chars, r.own); if (p && (!best || p.score > best.score)) best = p; }
    if (best && best.score >= greedy - LEX_MARGIN && best.text !== word) {
      for (let q = i; q < j; q++) toks[q].ch = q === i ? best.text : '';
      changed = true;
    }
  }
  return changed ? toks.map(x => x.ch).join('') : null;
}

// ---- v3.05: word beam search (reader plan step 4) ----
// Short words that count as known (data/lexicon.txt has words of 4+ letters): words of 1-2 letters are always free.
const SHORT_W = ('und mit aus von der die das den dem des ein eine zum zur bei bis fur auf ist nur pro eis tee rum gin hat wie als oel ' +
  'and the for may can not are has its per oil egg tea rye oat nut fig yam soy gum pea low fat dry raw all see use any from with this that ' +
  'some made also milk salt sea gel jam kann ohne oder mehr sowie spuren enthalten от на за до по със при без или към се да не сол лук мед ' +
  'чай сок мая соя мак лен сос сух ром жив вит бял нар фъстък').split(' ').map(nrm);
const WBS_OOV = 3, WBS_BEAM = 16, WBS_TOP = 6, WBS_MIN = 1e-4, WBS_PROT = 2, WBS_MINW = 3;
let trie = null;
// the known words as a small trie in typed arrays (about 160,000 nodes, 2 MB): kids of node n = kc/kn[off[n] .. off[n + 1]]
function buildTrie(words) {
  const ws = [...new Set(words)].filter(Boolean).sort(), ch = [0], par = [-1], end = [0], path = [0];
  let prev = '';
  for (const w of ws) {
    let k = 0; while (k < w.length && k < prev.length && w[k] === prev[k]) k++;
    path.length = k + 1;
    for (let i = k; i < w.length; i++) { const n = ch.length; ch.push(w.charCodeAt(i)); par.push(path[i]); end.push(0); path.push(n); }
    end[path[w.length]] = 1; prev = w;
  }
  const N = ch.length, off = new Int32Array(N + 1), cnt = new Int32Array(N);
  for (let n = 1; n < N; n++) cnt[par[n]]++;
  for (let n = 0; n < N; n++) off[n + 1] = off[n] + cnt[n];
  const kc = new Uint16Array(N), kn = new Int32Array(N), fill = off.slice(0, N);
  for (let n = 1; n < N; n++) { const i = fill[par[n]]++; kc[i] = ch[n]; kn[i] = n; }
  return { off, kc, kn, end: Uint8Array.from(end) };
}
function kid(n, code) { const t = trie; for (let i = t.off[n], e = t.off[n + 1]; i < e; i++) if (t.kc[i] === code) return t.kn[i]; return -1; }
const TWIN_OF = new Map();
for (const [a, b] of TWIN) { if (!TWIN_OF.has(a)) TWIN_OF.set(a, []); if (!TWIN_OF.has(b)) TWIN_OF.set(b, []); TWIN_OF.get(a).push(b); TWIN_OF.get(b).push(a); }
// per class: 0 = blank, 1 = a letter with a plain form a-z / а-я (key), 2 = another letter (the word is unknown), 3 = no letter
function charInfo(r) {
  if (r.wbsInfo) return r.wbsInfo;
  const kind = new Uint8Array(r.chars.length), key = [], canon = new Int32Array(r.chars.length), first = new Map();
  r.chars.forEach((ch, c) => {
    if (!first.has(ch)) first.set(ch, c); canon[c] = first.get(ch);
    if (c === 0) return;
    const k = nrm(ch);
    if (/^[a-zа-я]{1,2}$/.test(k)) { kind[c] = 1; key[c] = k; } else kind[c] = /\p{L}/u.test(ch) ? 2 : 3;
  });
  r.wbsInfo = { kind, key, canon };
  return r.wbsInfo;
}
function stepNodes(nodes, k) {   // the trie nodes after the plain letters k; a look-alike letter of the other alphabet counts too
  let cur = nodes;
  for (const ch of k) {
    const nx = [];
    for (const n of cur) for (const x of [ch, ...(TWIN_OF.get(ch) || [])]) { const m = kid(n, x.charCodeAt(0)); if (m >= 0 && !nx.includes(m)) nx.push(m); }
    cur = nx.slice(0, 4);
    if (!cur.length) break;
  }
  return cur;
}
const lse = (a, b) => (a === -Infinity ? b : b === -Infinity ? a : a > b ? a + Math.log1p(Math.exp(b - a)) : b + Math.log1p(Math.exp(a - b)));
const wordEnd = bm => (bm.wl >= WBS_MINW && !bm.wp && !bm.nodes.some(n => trie.end[n]) ? WBS_OOV : 0);
const knownW = w => { const k = nrm(w); return k.length < WBS_MINW || lex.set.has(k) || SHORT_W.includes(k); };
const foldText = x => { const t = [...x].map(ch => ({ ch })); return foldToks(t) ? t.map(y => y.ch).join('') : x; };
const unknownN = x => foldText(x).split(/[^\p{L}]+/u).filter(w => w && !knownW(w)).length;
// CTC prefix beam search over the frames a..b, letters and spaces only. Beam: text, pb / pnb = log chance of the frames so far
// ending in a blank / a letter, last = class of the last letter, nodes = trie nodes of the word so far ([] = unknown word),
// wl = plain letters of the word, wp = the word paid WBS_OOV, pen = all costs. The 2 readings with the best frame chance are
// always kept (an unknown word pays at once, a known word only at its end).
function wbsRange(d, a, b, C, r) {
  const { kind, key, canon } = charInfo(r), chars = r.chars, top = new Int32Array(WBS_TOP);
  let beams = new Map([['', { text: '', pb: 0, pnb: -Infinity, last: -1, nodes: [0], wl: 0, wp: 0, pen: 0, inw: false }]]);
  for (let t = a; t <= b; t++) {
    const row = t * C, lb = Math.log(d[row] + 1e-12);
    let nt = 0;
    for (let c = 1; c < C; c++) {
      if (kind[c] === 3 && chars[c] !== ' ') continue;
      const v = d[row + c]; if (v < WBS_MIN) continue;
      if (nt < WBS_TOP) { let i = nt++; while (i > 0 && d[row + top[i - 1]] < v) { top[i] = top[i - 1]; i--; } top[i] = c; }
      else if (v > d[row + top[WBS_TOP - 1]]) { let i = WBS_TOP - 1; while (i > 0 && d[row + top[i - 1]] < v) { top[i] = top[i - 1]; i--; } top[i] = c; }
    }
    const next = new Map();
    for (const bm of beams.values()) {
      const all = lse(bm.pb, bm.pnb);
      let same = next.get(bm.text);
      if (!same) { same = Object.assign({}, bm, { pb: -Infinity, pnb: -Infinity }); next.set(bm.text, same); }
      same.pb = lse(same.pb, all + lb);
      if (bm.last >= 0) same.pnb = lse(same.pnb, bm.pnb + Math.log(d[row + bm.last] + 1e-12));
      for (let i = 0; i < nt; i++) {
        const c = top[i], cc = canon[c], from = cc === bm.last ? bm.pb : all;
        if (from === -Infinity) continue;
        const text = bm.text + chars[c];
        let nb = next.get(text);
        if (!nb) {
          const k = kind[c];
          nb = { text, pb: -Infinity, pnb: -Infinity, last: cc, nodes: bm.nodes, wl: bm.wl, wp: bm.wp, pen: bm.pen, inw: bm.inw };
          if (k === 1 || k === 2) {
            if (!bm.inw) { nb.nodes = [0]; nb.wl = 0; nb.wp = 0; nb.inw = true; }
            nb.nodes = k === 1 ? stepNodes(nb.nodes, key[c]) : [];
            nb.wl += k === 1 ? key[c].length : 1;
            if (!nb.nodes.length && nb.wl >= WBS_MINW && !nb.wp) { nb.pen += WBS_OOV; nb.wp = 1; }
          } else if (bm.inw) { nb.pen += wordEnd(bm); nb.inw = false; nb.nodes = [0]; nb.wl = 0; nb.wp = 0; }
          next.set(text, nb);
        }
        nb.pnb = lse(nb.pnb, from + Math.log(d[row + c] + 1e-12));
      }
    }
    let arr = [...next.values()];
    if (arr.length > WBS_BEAM) {
      const keep = arr.slice().sort((x, y) => lse(y.pb, y.pnb) - lse(x.pb, x.pnb)).slice(0, WBS_PROT);
      arr.sort((x, y) => (lse(y.pb, y.pnb) - y.pen) - (lse(x.pb, x.pnb) - x.pen)); arr = arr.slice(0, WBS_BEAM);
      for (const k of keep) if (!arr.includes(k)) arr.push(k);
    }
    beams = new Map(arr.map(x => [x.text, x]));
  }
  let best = null, bs = -Infinity;
  for (const bm of beams.values()) { const sc = lse(bm.pb, bm.pnb) - bm.pen - (bm.inw ? wordEnd(bm) : 0); if (sc > bs) { bs = sc; best = bm; } }
  return best ? best.text : null;
}
// the line after the known-word step (toks: { c, ch, t0, t1 }): each run of letters and spaces between two signs that still has an
// unknown word is searched; the new run is kept only with fewer unknown words. null = no change.
function wbsToks(d, T, C, toks, r) {
  const { kind } = charInfo(r), chars = r.chars, isRun = c => kind[c] === 1 || kind[c] === 2 || chars[c] === ' ';
  let out = '', i = 0, changed = false;
  while (i <= toks.length) {
    let j = i; while (j < toks.length && isRun(toks[j].c)) j++;
    const a = i > 0 ? toks[i - 1].t1 + 1 : 0, b = j < toks.length ? toks[j].t0 - 1 : T - 1;
    const g = toks.slice(i, j).map(x => x.ch).join('');
    let run = g;
    const ng = b >= a && /\p{L}/u.test(g) ? unknownN(g) : 0;
    if (ng) { const w = wbsRange(d, a, b, C, r); if (w !== null && w !== g && unknownN(w) < ng) { run = foldText(w); changed = true; } }
    out += run;
    if (j < toks.length) out += toks[j].ch;
    i = j + 1;
  }
  return changed ? out : null;
}
async function runRec(r, inp) {
  const { sess, chars } = r;
  const out = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('float32', inp.x, [1, 3, 48, inp.W]) });
  const o = out[sess.outputNames[0]], T = o.dims[1], C = o.dims[2], d = o.data;
  let prev = 0, text = '', csum = 0, cn = 0;
  const toks = [];
  for (let t = 0; t < T; t++) {
    let bi = 0, bv = -1;
    for (let c = 0; c < C; c++) { const v = d[t * C + c]; if (v > bv) { bv = v; bi = c; } }
    if (bi !== 0 && bi !== prev) { text += chars[bi] || ''; csum += bv; cn++; toks.push({ c: bi, ch: chars[bi] || '', t0: t, t1: t }); }
    else if (bi !== 0 && bi === prev && toks.length) toks[toks.length - 1].t1 = t;
    prev = bi;
  }
  if (foldToks(toks)) text = toks.map(x => x.ch).join('');   // v2.97
  if (lexOn && lex) {
    let hit = 0;
    const fixed = lexFix(d, T, C, toks, r); if (fixed !== null) { text = fixed; hit = 1; }
    const w = trie ? wbsToks(d, T, C, toks, r) : null; if (w !== null) { text = w; hit = 1; }   // v3.05
    if (hit) return { text, conf: cn ? csum / cn : 0, lex: 1 };
  }
  return { text, conf: cn ? csum / cn : 0 };
}

// ---- v2.78: helper readers ----
const CORES = (self.navigator && navigator.hardwareConcurrency) || 1;
const HELPERS = Math.max(0, Math.min(2, CORES - 1));
const pool = [];
let jobSeq = 0, helperFails = 0, helperTest = '';   // helperTest: tests only ('fail' = the file is missing, 'silent' = never answers)
function helper(k) {
  if (pool[k]) return pool[k];
  const h = { w: null, kinds: {}, jobs: new Map(), dead: false };
  pool[k] = h;
  if (helperFails >= 3) { h.dead = true; return h; }   // helpers keep failing on this phone (memory?): one reader from now on
  const url = helperTest === 'fail' ? BASE + 'no-such-helper.js' : helperTest === 'silent' ? URL.createObjectURL(new Blob([''])) : self.location.href;
  try { h.w = new Worker(url, { name: 'rec' }); } catch (e) { h.dead = true; return h; }
  h.w.onmessage = e => { const d = e.data, j = h.jobs.get(d.job); if (!j) return; h.jobs.delete(d.job); clearTimeout(j.tm); if (d.error) j.reject(new Error(d.error)); else j.resolve(d); };
  h.w.onerror = e => { if (e && e.preventDefault) e.preventDefault(); kill(h); };
  return h;
}
function kill(h) {   // a helper that fails is stopped; its boxes go back to the list (the next helper is made on the next read)
  if (h.dead) return;
  h.dead = true; helperFails++;
  for (const j of h.jobs.values()) { clearTimeout(j.tm); j.reject(new Error('helper stopped')); }
  h.jobs.clear();
  try { h.w.terminate(); } catch (e) { /* gone already */ }
  const k = pool.indexOf(h);
  if (k >= 0) pool[k] = null;
}
function call(h, msg, ms) {   // one job; no answer in time = the helper is stuck: stop it
  return new Promise((resolve, reject) => {
    if (h.dead) { reject(new Error('helper stopped')); return; }
    const job = ++jobSeq, tm = setTimeout(() => kill(h), ms);
    h.jobs.set(job, { resolve, reject, tm });
    h.w.postMessage(Object.assign({ job }, msg));
  });
}
function helperKind(h, kind) {   // the helper loads this reader once (a copy of the model bytes this worker already has)
  if (!h.kinds[kind]) {
    h.kinds[kind] = getRec(kind).then(r => call(h, { init: kind, model: r.bytes, chars: r.chars, lexicon: lexOn }, 120000));
    h.kinds[kind].catch(() => kill(h));
  }
  return h.kinds[kind];
}
// Read the boxes (with up to nHelp helpers). done: results already known (index -> result). Results in the order of the boxes.
async function readAll(bmp, boxes, kind, nHelp, done, prog) {
  const r = await getRec(kind), res = done ? done.slice() : new Array(boxes.length), inp = [], back = [];
  const input = i => inp[i] || (inp[i] = boxInput(bmp, boxes[i]));
  let nDone = res.filter(Boolean).length, lastPost = 0;
  const put = (i, a) => {   // the input is not needed any more (memory)
    res[i] = a; inp[i] = null;
    if (prog) { nDone++; const now = performance.now(); if (now - lastPost > 120 || nDone === boxes.length) { lastPost = now; prog(nDone, boxes.length); } }
  };
  let next = 0, stop = false, mainDone;
  const over = new Promise(ok => { mainDone = ok; });
  const take = () => { if (stop) return -1; if (back.length) return back.shift(); while (next < boxes.length && res[next]) next++; return next < boxes.length ? next++ : -1; };
  const lanes = [(async () => {
    // tick: the reading here never gives the helpers' answers a turn by itself, so wait one turn after each box
    try { for (let i; (i = take()) >= 0; await tick()) put(i, await runRec(r, input(i))); } catch (e) { stop = true; throw e; } finally { mainDone(); }
  })()];
  for (let k = 0; k < nHelp; k++) {
    const h = helper(k);
    if (h.dead) continue;
    // two jobs on the way per helper, so a helper does not wait while this worker reads its own box
    for (let s = 0; s < 2; s++) lanes.push((async () => {
      // a helper that is still loading when this worker has taken the last box: not needed this time (it keeps loading)
      try { if (!(await Promise.race([helperKind(h, kind).then(() => true), over.then(() => false)]))) return; } catch (e) { kill(h); return; }
      for (let i; !h.dead && (i = take()) >= 0;) {
        const x = input(i);
        try { const a = await call(h, { kind, W: x.W, x: x.x, lexicon: lexOn }, 30000); put(i, { text: a.text, conf: a.conf, lex: a.lex }); used.add(h); }
        catch (e) { kill(h); back.push(i); return; }
      }
    })());
  }
  await Promise.all(lanes);
  for (let i; (i = take()) >= 0;) put(i, await runRec(r, input(i)));   // boxes of a helper that stopped after this worker was done
  return res;
}
const used = new Set();   // helpers that read at least one box in this read (for the report and the tests)
const tick = () => new Promise(ok => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); ok(); }; c.port2.postMessage(0); });

// ---- layout: boxes -> lines (same row, small gap) -> paragraphs (stacked, overlapping) ----
const area = b => (b.x1 - b.x0) * (b.y1 - b.y0);
// v3.21: the column edges of a photo: gaps (at least 0.6 of the text height) between 2 boxes of a row, at the same place in 3+ rows,
// that no box crosses
function colEdges(items) {
  const rows = [];
  for (const it of items.slice().sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1))) {
    const cy = (it.y0 + it.y1) / 2, h = it.y1 - it.y0, r = rows.find(r => Math.abs(r.cy - cy) < Math.min(h, r.h) * 0.5);
    if (r) r.its.push(it); else rows.push({ cy, h, its: [it] });
  }
  const gaps = [];
  for (const r of rows) {
    r.its.sort((a, b) => a.x0 - b.x0);
    for (let i = 1; i < r.its.length; i++) {
      const a = r.its[i - 1], b = r.its[i], h = Math.max(a.y1 - a.y0, b.y1 - b.y0);
      if (b.x0 - a.x1 >= h * 0.6 && (b.text.match(/\p{L}/gu) || []).length >= 2) gaps.push({ x0: a.x1, x1: b.x0, y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) });
    }
  }
  const edges = [];
  for (const g of gaps.sort((a, b) => a.x0 + a.x1 - b.x0 - b.x1)) {
    const e = edges.find(e => Math.max(e.x0, g.x0) < Math.min(e.x1, g.x1));
    if (e) { e.x0 = Math.max(e.x0, g.x0); e.x1 = Math.min(e.x1, g.x1); e.n++; e.y0 = Math.min(e.y0, g.y0); e.y1 = Math.max(e.y1, g.y1); }
    else edges.push(Object.assign({ n: 1 }, g));
  }
  return edges.filter(e => e.n >= 3 && !items.some(it => it.x0 < e.x0 && it.x1 > e.x1 && it.y1 > e.y0 && it.y0 < e.y1)).map(e => ({ x: (e.x0 + e.x1) / 2, y0: e.y0, y1: e.y1 }));
}
function layout(items) {
  items.sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);
  const edges = colEdges(items);                                  // v3.21
  const across = (a, b) => edges.some(e => (a.y0 + a.y1) / 2 > e.y0 && (a.y0 + a.y1) / 2 < e.y1 && (a.x1 <= e.x ? b.x0 >= e.x : a.x0 >= e.x && b.x1 <= e.x));
  const lines = [];
  for (const it of items) {
    const cy = (it.y0 + it.y1) / 2, h = it.y1 - it.y0;
    let hit = null;
    for (const ln of lines) {
      const lh = ln.y1 - ln.y0, lcy = (ln.y0 + ln.y1) / 2;
      if (Math.abs(lcy - cy) < Math.min(h, lh) * 0.5) {
        const gap = it.x0 > ln.x1 ? it.x0 - ln.x1 : ln.x0 > it.x1 ? ln.x0 - it.x1 : 0;
        if (gap < Math.max(h, lh) * 1.5 && !across(ln, it)) { hit = ln; break; }
      }
    }
    if (hit) { hit.parts.push(it); hit.x0 = Math.min(hit.x0, it.x0); hit.x1 = Math.max(hit.x1, it.x1); hit.y0 = Math.min(hit.y0, it.y0); hit.y1 = Math.max(hit.y1, it.y1); }
    else lines.push({ parts: [it], x0: it.x0, x1: it.x1, y0: it.y0, y1: it.y1 });
  }
  for (const ln of lines) { ln.parts.sort((a, b) => a.x0 - b.x0); ln.text = ln.parts.map(p => p.text).join(' ').replace(/\s+/g, ' ').trim(); ln.conf = ln.parts.reduce((s, p) => s + p.conf * (p.text.length || 1), 0) / (ln.parts.reduce((s, p) => s + (p.text.length || 1), 0) || 1); }
  lines.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  // v3.24: the v2 block rule stays; 3 checks stop a join that crosses into another column or section: a block stays on one side of
  // a column edge (colEdges); the block must have a line just above this one in the same column (x overlap); a step much bigger
  // than the block's own line pitch (3+ steps) starts a new block (a title, the next language).
  const over = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > Math.min(a.x1 - a.x0, b.x1 - b.x0) * 0.3;
  const pitchOf = p => { const st = []; p.lines.forEach((q, i) => { let pr = null; for (let j = 0; j < i; j++) { const o = p.lines[j]; if (over(o, q) && (!pr || o.y0 > pr.y0)) pr = o; } if (pr && q.y0 > pr.y0) st.push(q.y0 - pr.y0); });
    if (st.length < 3) return 0; st.sort((a, b) => a - b); return st[st.length >> 1]; };
  const side = (q, e) => (q.x1 <= e.x ? -1 : q.x0 >= e.x ? 1 : 0), inE = (q, e) => (q.y0 + q.y1) / 2 > e.y0 && (q.y0 + q.y1) / 2 < e.y1;
  const straddle = (p, ln) => edges.some(e => { const s = side(ln, e); return s && inE(ln, e) && p.lines.some(q => inE(q, e) && side(q, e) === -s); });
  const pars = [];
  for (const ln of lines) {
    const h = ln.y1 - ln.y0;
    let best = null;
    for (const p of pars) {
      const gap = ln.y0 - p.y1, ov = Math.min(ln.x1, p.x1) - Math.max(ln.x0, p.x0), nar = Math.min(ln.x1 - ln.x0, p.x1 - p.x0);
      if (!(gap < h * 0.9 && gap > -h * 0.5 && ov > nar * 0.3)) continue;
      if (straddle(p, ln)) continue;
      let tail = null;
      for (const q of p.lines) if (over(q, ln) && (!tail || q.y1 > tail.y1)) tail = q;
      if (!tail || tail.y1 < ln.y0 - h * 2.5) continue;
      const pitch = pitchOf(p);
      if (pitch && ln.y0 - tail.y0 > pitch * 1.5) continue;
      if (!best || p.y1 > best.y1) best = p;
    }
    if (best) { best.lines.push(ln); best.x0 = Math.min(best.x0, ln.x0); best.x1 = Math.max(best.x1, ln.x1); best.y1 = Math.max(best.y1, ln.y1); best.y0 = Math.min(best.y0, ln.y0); }
    else pars.push({ lines: [ln], x0: ln.x0, x1: ln.x1, y0: ln.y0, y1: ln.y1 });
  }
  pars.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  return pars;
}
function toResult(pars) {
  const tsv = ['level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext'];
  const texts = []; let cs = 0, cn = 0;
  pars.forEach((p, pi) => {
    texts.push(p.lines.map(l => l.text).join('\n'));
    p.lines.forEach((ln, li) => {
      const words = ln.text.split(' ').filter(Boolean), total = ln.text.length || 1, lw = ln.x1 - ln.x0, lh = Math.round(ln.y1 - ln.y0);
      let pos = 0;
      words.forEach((w, wi) => {
        const x = Math.round(ln.x0 + lw * pos / total), ww = Math.max(1, Math.round(lw * w.length / total));
        pos += w.length + 1;
        tsv.push(['5', 1, pi + 1, 1, li + 1, wi + 1, x, Math.round(ln.y0), ww, lh, Math.round(ln.conf * 100), w].join('\t'));
      });
      cs += ln.conf * ln.text.length; cn += ln.text.length;
    });
  });
  return { text: texts.join('\n\n'), tsv: tsv.join('\n'), conf: cn ? Math.round(cs / cn * 100) : 0 };
}

let queue = Promise.resolve();
if (self.name === 'rec') {
  // helper reader: loads a reader, then reads boxes it gets as ready input (one after another)
  const mine = {};
  let q = Promise.resolve();
  self.onmessage = e => { q = q.then(() => recJob(e.data)); };
  async function recJob(d) {
    try {
      await loadOrt();
      if (d.init) {
        lexOn = d.lexicon !== false; if (lexOn) await getLex();
        if (!mine[d.init]) mine[d.init] = { sess: await ort.InferenceSession.create(d.model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }), chars: d.chars };
        self.postMessage({ job: d.job });
        return;
      }
      if (!mine[d.kind]) throw new Error('reader not loaded: ' + d.kind);
      if (typeof d.lexicon === 'boolean') { lexOn = d.lexicon; if (lexOn) await getLex(); }
      self.postMessage(Object.assign({ job: d.job }, await runRec(mine[d.kind], d)));
    } catch (err) {
      self.postMessage({ job: d.job, error: String(err && err.message || err) });
    }
  }
} else self.onmessage = e => { queue = queue.then(() => handle(e)); };
async function handle(e) {
  const { id, image, lang, layout: isLayout, maxside, script, straight, helpers, test, lexicon } = e.data;
  if (test) helperTest = test;
  used.clear();
  const nHelp = Number.isInteger(helpers) ? Math.max(0, Math.min(3, helpers)) : HELPERS;   // helpers: 0 = one reader (tests)
  try {
    straightOn = straight !== false;
    lexOn = lexicon !== false;
    self.postMessage({ id, step: 'load' });
    await loadOrt();
    if (lexOn) await getLex();
    await getDet(); await getRec('eslav');
    // v2.78: the helpers load their reader while this worker finds the boxes
    for (let k = 0; k < nHelp; k++) { const h = helper(k); if (!h.dead) helperKind(h, script === 'lat' ? 'latin' : 'eslav'); }
    if (!isLayout) self.postMessage({ id, step: 'read' });
    const t0 = performance.now();
    const bmp = await createImageBitmap(new Blob([image]));
    const boxes = await detect(bmp, maxside || (isLayout ? 1280 : 1920), 3.4e6);
    const tDet = Math.round(performance.now() - t0);
    // Which alphabet? The Latin reader cannot read Cyrillic. Read the 8 widest boxes with the East-Slavic reader (it reads both)
    // and count the letters. 30 % or more Cyrillic = a Cyrillic label. v3.22: only the start of each box (SAMPLE_CAP).
    let cyr = 0, lat = 0, sample = [], sampled = [];
    if (!script) {
      sample = boxes.map((b, i) => i).sort((a, c) => area(boxes[c]) - area(boxes[a]) || a - c).slice(0, 8);
      sampled = await readAll(bmp, sample.map(i => Object.assign({}, boxes[i], { cap: SAMPLE_CAP })), 'eslav', nHelp);
      for (const { text: s } of sampled) { cyr += (s.match(/[\u0400-\u04FF]/g) || []).length; lat += (s.match(/[A-Za-z\u00C0-\u017F]/g) || []).length; }
    }
    const tSamp = Math.round(performance.now() - t0) - tDet;
    const isCyr = script ? script === 'cyr' : cyr + lat > 0 && cyr / (cyr + lat) >= 0.3;
    const kind = isCyr ? 'eslav' : 'latin';
    // v2.78 kept the sample boxes of a Cyrillic label; v3.22: they are only the start of each box, so every box is read now
    const done = new Array(boxes.length);
    const read = await readAll(bmp, boxes, kind, nHelp, done, isLayout ? null : (n, all) => self.postMessage({ id, step: 'boxes', done: n, total: all }));
    // v3.25 (user photo 09, pretzels: BIH + BG + GR on one pack): one alphabet per photo reads the Bulgarian list of a Latin label
    // with the Latin reader, which gives (almost) nothing. A wide box with far fewer signs than its width holds is read again with the
    // East-Slavic reader; that read stays when it is mostly Cyrillic, has 2+ Cyrillic words of 4+ letters and more signs (a smudge read as
    // "сш с нана" stays out).
    let mixed = 0;
    if (kind === 'latin' && MIXED_ON) {
      const signs = t => String(t || '').replace(/\s+/g, '').length;
      const cand = boxes.map((b, i) => i).filter(i => { const b = boxes[i], h = b.y1 - b.y0, w = b.x1 - b.x0;
        return h > 0 && w >= 4 * h && signs(read[i] && read[i].text) < MIXED_SHARE * w / (0.55 * h); });
      if (cand.length) {
        const again = await readAll(bmp, cand.map(i => boxes[i]), 'eslav', nHelp);
        cand.forEach((i, k) => { const a = again[k], c = (a.text.match(/[\u0400-\u04FF]/g) || []).length, l = (a.text.match(/\p{L}/gu) || []).length;
          if (l >= 3 && c >= 0.6 * l && (a.text.match(/[\u0400-\u04FF]{4,}/g) || []).length >= 2 && signs(a.text) > 1.5 * signs(read[i].text)) { read[i] = a; mixed++; } });
      }
    }
    const items = [];
    boxes.forEach((b, i) => { const r = read[i]; if (r.text.trim()) items.push({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, text: r.text, conf: r.conf }); });
    if (bmp.close) bmp.close();
    const res = toResult(layout(items));
    // Paddle's confidence is 84-95 for good and bad reads alike. Stretch it so the app's old limits (66 = unsure) still mean something.
    const conf = Math.max(0, Math.min(100, Math.round((res.conf - 60) * 2.5)));
    self.postMessage({ id, text: res.text, conf, rawConf: res.conf, tsv: res.tsv, script: isCyr ? 'cyr' : 'lat', cyrShare: cyr + lat ? Math.round(100 * cyr / (cyr + lat)) / 100 : null, layout: !!isLayout, ms: Math.round(performance.now() - t0), tDet, tSamp, boxes: boxes.length, straight: boxes.filter(b => b.straight).length, helpers: used.size, lexFixed: read.filter(x => x && x.lex).length, mixed });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err), layout: !!isLayout });
  }
}
