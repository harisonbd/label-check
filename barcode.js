/* Label Check barcode reader (v2.53).
   Reads EAN-13, EAN-8, UPC-A and UPC-E from camera frames when the browser has no built-in
   BarcodeDetector (iPhone Safari, Firefox, some Android browsers). Written for Label Check from the
   public EAN/UPC symbol rules (GS1 General Specifications, ISO/IEC 15420). No outside code.
   How it works: grey values along many lines across the frame (rows and columns) -> light/dark with a
   local threshold -> widths of the bars and spaces (with sub-pixel edges) -> guard patterns and the
   4-element digit patterns -> check digit. A code counts only when two lines (or two frames) agree. */
(function (root) {
  'use strict';

  // Module widths of the 4 elements of each digit in the "L" set (space, bar, space, bar).
  // "G" = the same widths in reverse order; the right half ("R") has the L widths, starting with a bar.
  const L = [[3, 2, 1, 1], [2, 2, 2, 1], [2, 1, 2, 2], [1, 4, 1, 1], [1, 1, 3, 2], [1, 2, 3, 1], [1, 1, 1, 4], [1, 3, 1, 2], [1, 2, 1, 3], [3, 1, 1, 2]];
  const G = L.map(p => p.slice().reverse());
  const LG = L.concat(G);                     // 0-9 = L (odd parity), 10-19 = G (even parity)
  const FIRST = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  const UPCE0 = ['GGGLLL', 'GGLGLL', 'GGLLGL', 'GGLLLG', 'GLGGLL', 'GLLGGL', 'GLLLGG', 'GLGLGL', 'GLGLLG', 'GLLGLG'];   // number system 0, by check digit
  const MAX_ONE = 0.6, MAX_SUM = 1.6;         // allowed error per element / per digit, in modules

  // ---------- check digits ----------
  function eanCheckOk(s) {                     // EAN-13 / EAN-8 / UPC-A (12): weights 3,1,3,1… from the right, before the check digit
    let sum = 0;
    for (let i = s.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += (s.charCodeAt(i) - 48) * w;
    return (10 - sum % 10) % 10 === s.charCodeAt(s.length - 1) - 48;
  }
  function upceToA(ns, d, check) {             // UPC-E (6 digits) -> UPC-A (12 digits), for the check digit
    const [a, b, c, e, f, g] = d;
    let body;
    if (g <= 2) body = [a, b, g, 0, 0, 0, 0, c, e, f];
    else if (g === 3) body = [a, b, c, 0, 0, 0, 0, 0, e, f];
    else if (g === 4) body = [a, b, c, e, 0, 0, 0, 0, 0, f];
    else body = [a, b, c, e, f, 0, 0, 0, 0, g];
    return String(ns) + body.join('') + check;
  }

  // ---------- one digit ----------
  // r = run widths, i = first run, spread = how much wider the bars look than they are (pixels),
  // barFirst = the first of the 4 runs is a bar. Returns the best pattern index or -1.
  function digit(r, i, set, spread, barFirst) {
    let a = r[i], b = r[i + 1], c = r[i + 2], d = r[i + 3];
    if (barFirst) { a -= spread; b += spread; c -= spread; d += spread; } else { a += spread; b -= spread; c += spread; d -= spread; }
    const u = (a + b + c + d) / 7;
    if (!(u > 0.3)) return -1;
    let best = -1, bv = MAX_SUM;
    for (let k = 0; k < set.length; k++) {
      const p = set[k];
      const e0 = Math.abs(a / u - p[0]), e1 = Math.abs(b / u - p[1]), e2 = Math.abs(c / u - p[2]), e3 = Math.abs(d / u - p[3]);
      if (e0 > MAX_ONE || e1 > MAX_ONE || e2 > MAX_ONE || e3 > MAX_ONE) continue;
      const v = e0 + e1 + e2 + e3;
      if (v < bv) { bv = v; best = k; }
    }
    return best;
  }
  // Edge-to-edge reading (sturdy against blur and ink spread): the distances between two leading
  // edges (t1 = e1 + e2, t2 = e2 + e3, in modules) name the digit and its parity; 1/7 and 2/8 share
  // t1/t2 and differ by 2 modules of bar width.
  function e2eTable(set) {
    const t = {};
    set.forEach((p, k) => { const key = (p[0] + p[1]) * 10 + p[1] + p[2]; (t[key] = t[key] || []).push(k); });
    return t;
  }
  const T_LG = e2eTable(LG), T_L = e2eTable(L);
  function e2eCands(r, i, set, barFirst) {
    const a = r[i], b = r[i + 1], c = r[i + 2], d = r[i + 3], u = (a + b + c + d) / 7;
    if (!(u > 0.3)) return null;
    const t1 = (a + b) / u, t2 = (b + c) / u, k1 = Math.round(t1), k2 = Math.round(t2);
    if (k1 < 2 || k1 > 5 || k2 < 2 || k2 > 5 || Math.abs(t1 - k1) > 0.42 || Math.abs(t2 - k2) > 0.42) return null;
    const cands = (set === L ? T_L : T_LG)[k1 * 10 + k2];
    return cands ? { cands, bars: (barFirst ? a + c : b + d) / u } : null;
  }
  const near = (x, m, lo, hi) => x >= m * lo && x <= m * hi;
  // Guard of n runs of 1 module each, starting at i; returns the module size or 0.
  function guard(r, i, n, m) {
    let s = 0;
    for (let k = 0; k < n; k++) s += r[i + k];
    const g = s / n;
    if (m && !near(g, m, 0.7, 1.4)) return 0;
    for (let k = 0; k < n; k++) if (!near(r[i + k], g, 0.45, 1.65)) return 0;
    return g;
  }
  // The whole symbol must have one size: guards and digits against total width / modules.
  function sameSize(r, from, to, modules, parts) {
    let tot = 0;
    for (let k = from; k < to; k++) tot += r[k];
    const u = tot / modules;
    return parts.every(([i, n, mods]) => { let w = 0; for (let k = 0; k < n; k++) w += r[i + k]; return near(w, mods * u, 0.75, 1.3); }) ? u : 0;
  }
  // Bars look wider than spaces when the picture is blurred or over-exposed: measure it on a guard.
  function spreadOf(r, i, n, barFirst) {
    let bs = 0, bn = 0, ss = 0, sn = 0;
    for (let k = 0; k < n; k++) { if ((k % 2 === 0) === barFirst) { bs += r[i + k]; bn++; } else { ss += r[i + k]; sn++; } }
    const m = (bs + ss) / n, sp = (bs / bn - ss / sn) / 2;
    return Math.max(-0.4 * m, Math.min(0.4 * m, sp));
  }

  // ---------- one symbol, starting at the start guard (a bar run at index i) ----------
  function symbolAt(r, n, i) {
    if (i < 1 || i + 3 > n) return null;
    const m = guard(r, i, 3, 0);
    if (!m || r[i - 1] < 3 * m) return null;                         // quiet zone before the code
    const sp = spreadOf(r, i, 3, true);
    return ean13(r, n, i, m, sp) || ean8(r, n, i, m, sp) || upce(r, n, i, m, sp);
  }
  // Reads count digits from run i. 1/7 and 2/8 are decided with the bar spread measured on the
  // other digits of the same half (more exact than the guard alone); unclear -> no read.
  function digitsRun(r, i, count, set, sp, m, barFirst) {
    const out = [], amb = [];
    let j = i, mod = m, sSum = 0, sN = 0;
    for (let k = 0; k < count; k++, j += 4) {
      const w = r[j] + r[j + 1] + r[j + 2] + r[j + 3];
      if (!near(w, 7 * mod, 0.7, 1.35)) return null;
      const c = e2eCands(r, j, set, barFirst);
      let d;
      if (c && c.cands.length === 1) {
        d = c.cands[0];
        const p = set[d];
        sSum += (c.bars - (barFirst ? p[0] + p[2] : p[1] + p[3])) / 2; sN++;
      } else if (c) { amb.push([k, c]); d = -2; }
      else { d = digit(r, j, set, sp, barFirst); if (d < 0) return null; }
      out.push(d);
      mod = (mod + w / 7) / 2;
    }
    const spM = (sSum + sp / mod) / (sN + 1);                          // spread per bar, in modules
    for (const [k, c] of amb) {
      let best = -1, bd = 9;
      for (const q of c.cands) {
        const p = set[q], dd = Math.abs(c.bars - 2 * spM - (barFirst ? p[0] + p[2] : p[1] + p[3]));
        if (dd < bd) { bd = dd; best = q; }
      }
      if (bd > 0.95) return null;
      out[k] = best;
    }
    out.mod = mod;
    return out;
  }
  const digitsLeft = (r, i, count, set, sp, m) => digitsRun(r, i, count, set, sp, m, false);
  const digitsRight = (r, i, count, sp, m) => digitsRun(r, i, count, L, sp, m, true);
  function ean13(r, n, i, m, sp) {
    if (i + 59 >= n) return null;                                   // 3 + 24 + 5 + 24 + 3 runs, then the quiet zone
    const left = digitsLeft(r, i + 3, 6, LG, sp, m);
    if (!left) return null;
    const mid = i + 27, gm = guard(r, mid, 5, left.mod);
    if (!gm) return null;
    const sp2 = spreadOf(r, mid, 5, false);
    const right = digitsRight(r, mid + 5, 6, sp2, gm);
    if (!right) return null;
    const end = mid + 29;
    if (!guard(r, end, 3, right.mod) || r[end + 3] < 3 * right.mod) return null;
    const parts = [[i, 3, 3], [mid, 5, 5], [end, 3, 3]];
    for (let k = 0; k < 6; k++) parts.push([i + 3 + 4 * k, 4, 7], [mid + 5 + 4 * k, 4, 7]);
    if (!sameSize(r, i, end + 3, 95, parts)) return null;
    const parity = left.map(d => (d >= 10 ? 'G' : 'L')).join('');
    const first = FIRST.indexOf(parity);
    if (first < 0) return null;
    const s = first + left.map(d => d % 10).join('') + right.join('');
    if (!eanCheckOk(s)) return null;
    return { rawValue: s, format: s[0] === '0' ? 'upc_a' : 'ean_13', code13: s };
  }
  function ean8(r, n, i, m, sp) {
    if (i + 43 >= n) return null;                                   // 3 + 16 + 5 + 16 + 3 runs
    const left = digitsLeft(r, i + 3, 4, L, sp, m);
    if (!left) return null;
    const mid = i + 19, gm = guard(r, mid, 5, left.mod);
    if (!gm) return null;
    const right = digitsRight(r, mid + 5, 4, spreadOf(r, mid, 5, false), gm);
    if (!right) return null;
    const end = mid + 21;
    const parts = [[i, 3, 3], [mid, 5, 5], [end, 3, 3]];
    for (let k = 0; k < 4; k++) parts.push([i + 3 + 4 * k, 4, 7], [mid + 5 + 4 * k, 4, 7]);
    const u = guard(r, end, 3, right.mod) && sameSize(r, i, end + 3, 67, parts);
    if (!u || r[end + 3] < 5 * u || r[i - 1] < 5 * u) return null;   // EAN-8: wider quiet zones (7 modules in the standard)
    const s = left.join('') + right.join('');
    return eanCheckOk(s) ? { rawValue: s, format: 'ean_8' } : null;
  }
  function upce(r, n, i, m, sp) {
    if (i + 33 >= n) return null;                                   // 3 + 24 + 6 runs
    const left = digitsLeft(r, i + 3, 6, LG, sp, m);
    if (!left) return null;
    const end = i + 27;
    const parts = [[i, 3, 3], [end, 6, 6]];
    for (let k = 0; k < 6; k++) parts.push([i + 3 + 4 * k, 4, 7]);
    const u = guard(r, end, 6, left.mod) && sameSize(r, i, end + 6, 51, parts);
    if (!u || r[end + 6] < 6 * u || r[i - 1] < 4 * u) return null;   // after: wider than any space inside an EAN-13 (4 modules)
    const parity = left.map(d => (d >= 10 ? 'G' : 'L')).join('');
    const inv = parity.replace(/[LG]/g, c => (c === 'L' ? 'G' : 'L'));
    let ns = -1, check = UPCE0.indexOf(parity);
    if (check >= 0) ns = 0; else { check = UPCE0.indexOf(inv); if (check >= 0) ns = 1; }
    if (ns < 0) return null;
    const d = left.map(x => x % 10);
    if (!eanCheckOk(upceToA(ns, d, check))) return null;
    return { rawValue: String(ns) + d.join('') + check, format: 'upc_e' };
  }

  // ---------- one line of grey values -> run widths ----------
  // line: grey values (0 = black), n: length. Fills runs and returns { n, dark0 } (dark0: the first run is dark).
  function lineRuns(line, n, runs, tmp) {
    const s = tmp.s, hi = tmp.hi, lo = tmp.lo, q = tmp.q, f = tmp.f;
    s[0] = line[0]; s[n - 1] = line[n - 1];
    for (let x = 1; x < n - 1; x++) s[x] = (line[x - 1] + 2 * line[x] + line[x + 1]) / 4;
    // Local lightest and darkest value (sliding window): the threshold is half way between them,
    // so a light quiet zone next to the bars does not make the bars look wider.
    const hw = Math.max(6, Math.round(n / 40));
    envelope(s, n, hw, hi, q, (a, b) => a >= b);
    envelope(s, n, hw, lo, q, (a, b) => a <= b);
    for (let x = 0; x < n; x++) {
      const c = hi[x] - lo[x];
      f[x] = c < 24 ? 255 : s[x] - (hi[x] + lo[x]) / 2;              // flat area = paper (light); f < 0: dark
    }
    let cnt = 0, lastEdge = 0, dark = f[0] < 0;
    const dark0 = dark;
    for (let x = 1; x < n; x++) {
      const d = f[x] < 0;
      if (d === dark) continue;
      const f0 = f[x - 1], f1 = f[x];
      let pos = x - 0.5;
      if (f0 !== 255 && f1 !== 255 && f0 !== f1) pos = x - 1 + f0 / (f0 - f1);
      runs[cnt++] = pos - lastEdge;
      lastEdge = pos;
      dark = d;
    }
    runs[cnt++] = n - lastEdge;
    return { n: cnt, dark0 };
  }
  // Second way, for small or blurred codes: find the light peaks and dark valleys (with a small
  // hysteresis against noise); each edge is half way between a peak and the next valley. A thin space
  // that never gets as light as the paper still counts.
  function lineRunsPV(line, n, runs, tmp, raw) {
    const s = tmp.s, hi = tmp.hi, lo = tmp.lo, q = tmp.q, ep = tmp.ep, ev = tmp.ev;
    s[0] = line[0]; s[n - 1] = line[n - 1];
    if (raw) for (let x = 1; x < n - 1; x++) s[x] = line[x];
    else for (let x = 1; x < n - 1; x++) s[x] = (line[x - 1] + 2 * line[x] + line[x + 1]) / 4;
    const hw = Math.max(6, Math.round(n / 40));
    envelope(s, n, hw, hi, q, (a, b) => a >= b);
    envelope(s, n, hw, lo, q, (a, b) => a <= b);
    let m = 0, mode = 0, maxV = s[0], maxP = 0, minV = s[0], minP = 0, firstMax = true;
    const push = (p, v) => { ep[m] = p; ev[m] = v; m++; };
    for (let x = 1; x < n; x++) {
      const v = s[x], c = hi[x] - lo[x], dl = c < 24 ? 1e9 : raw ? Math.max(14, 0.24 * c) : Math.max(8, 0.16 * c);
      if (mode >= 0 && v > maxV) { maxV = v; maxP = x; }
      if (mode <= 0 && v < minV) { minV = v; minP = x; }
      if (mode >= 0 && maxV - v > dl) { if (mode === 0) firstMax = true; push(maxP, maxV); mode = -1; minV = v; minP = x; }
      else if (mode <= 0 && v - minV > dl) { if (mode === 0) firstMax = false; push(minP, minV); mode = 1; maxV = v; maxP = x; }
    }
    if (mode === 1) push(maxP, maxV); else if (mode === -1) push(minP, minV);
    if (m < 2) { runs[0] = n; return { n: 1, dark0: false }; }
    let cnt = 0, last = 0;
    for (let k = 0; k + 1 < m; k++) {
      const a = ep[k], b = ep[k + 1], mid = (ev[k] + ev[k + 1]) / 2;
      let pos = (a + b) / 2;
      for (let x = a; x < b; x++) {
        const d0 = s[x] - mid, d1 = s[x + 1] - mid;
        if (d0 === 0) { pos = x; break; }
        if ((d0 < 0) !== (d1 < 0)) { pos = x + d0 / (d0 - d1); break; }
      }
      runs[cnt++] = pos - last; last = pos;
    }
    runs[cnt++] = n - last;
    return { n: cnt, dark0: !firstMax };
  }

  const lineRunsRaw = (line, n, runs, tmp) => lineRunsPV(line, n, runs, tmp, true);   // small codes: no smoothing
  // Sliding max (better(a, b) = a >= b) or min over x-hw … x+hw, in one pass (monotonic queue).
  function envelope(s, n, hw, out, q, better) {
    let head = 0, tail = 0;
    for (let x = 0; x < n + hw; x++) {
      if (x < n) { while (tail > head && better(s[x], s[q[tail - 1]])) tail--; q[tail++] = x; }
      const c = x - hw;
      if (c >= 0) { while (q[head] < c - hw) head++; out[c] = s[q[head]]; }
    }
  }

  function decodeRuns(runs, n, dark0) {
    for (let i = 1; i < n; i++) {
      if (((i % 2 === 0) === dark0) && runs[i - 1] > 0) {             // run i is a bar
        const hit = symbolAt(runs, n, i);
        if (hit) return hit;
      }
    }
    return null;
  }
  function decodeLine(line, n, tmp) {
    const hit = decodeWith(lineRuns, line, n, tmp) || decodeWith(lineRunsPV, line, n, tmp);
    if (hit) return hit;
    const raw = decodeWith(lineRunsRaw, line, n, tmp);                 // weaker proof: counts half
    return raw ? Object.assign(raw, { weight: 0.5 }) : null;
  }
  function decodeWith(how, line, n, tmp) {
    const runs = tmp.runs, rev = tmp.rev;
    const { n: rn, dark0 } = how(line, n, runs, tmp);
    if (rn < 34) return null;
    const hit = decodeRuns(runs, rn, dark0);
    if (hit) return hit;
    for (let k = 0; k < rn; k++) rev[k] = runs[rn - 1 - k];         // upside down
    return decodeRuns(rev, rn, (rn % 2 === 1) === dark0);
  }

  function tmpFor(size) {
    return { s: new Float32Array(size), hi: new Float32Array(size), lo: new Float32Array(size), q: new Int32Array(size + 1), f: new Float32Array(size), ep: new Int32Array(size + 1), ev: new Float32Array(size + 1),
      runs: new Float64Array(size + 2), rev: new Float64Array(size + 2), line: new Float32Array(size) };
  }

  // Reads many rows and columns of a picture. px(x, y) is not used: the data is grey (1 byte per pixel)
  // or RGBA (4 bytes per pixel). Returns all hits: [{ rawValue, format, count }], most seen first.
  function scan(data, w, h, step, lines) {
    const tmp = tmpFor(Math.max(w, h)), line = tmp.line, found = new Map();
    const lum = step === 4 ? (o => (data[o] * 77 + data[o + 1] * 150 + data[o + 2] * 29) / 256) : (o => data[o]);
    const add = hit => {
      if (!hit) return;
      const wgt = hit.weight || 1, f = found.get(hit.rawValue);
      if (f) f.count += wgt; else found.set(hit.rawValue, { rawValue: hit.rawValue, format: hit.format, count: wgt });
    };
    const N = lines || 40;
    const order = [];
    for (let k = 0; k < N; k++) order.push(0.5 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) / (N + 2));
    for (const fr of order) {                                       // rows (barcode lying flat)
      const y = Math.min(h - 1, Math.max(0, Math.round(fr * h)));
      for (let x = 0; x < w; x++) line[x] = lum((y * w + x) * step);
      add(decodeLine(line, w, tmp));
    }
    for (const fr of order) {                                       // columns (barcode standing up)
      const x = Math.min(w - 1, Math.max(0, Math.round(fr * w)));
      for (let y = 0; y < h; y++) line[y] = lum((y * w + x) * step);
      add(decodeLine(line, h, tmp));
    }
    return [...found.values()].sort((a, b) => b.count - a.count);
  }

  // A BarcodeDetector look-alike for the camera loop: detect(video) -> [{ rawValue, format }].
  // Votes of the last 3 frames: a 13-digit code needs 2 lines in 2 frames (or 4 lines), an 8-digit
  // code (EAN-8, UPC-E) 3 lines in 2 frames, and twice the votes of any other code. A short code is ignored while a 13-digit code is seen
  // (a part of an EAN-13 can look like a short code).
  function detector() {
    let canvas = null, ctx = null;
    const frames = [];
    return {
      async detect(src) {
        const vw = src.videoWidth || src.naturalWidth || src.width, vh = src.videoHeight || src.naturalHeight || src.height;
        if (!vw || !vh) return [];
        const k = Math.min(1, 1920 / Math.max(vw, vh)), w = Math.round(vw * k), h = Math.round(vh * k);
        if (!canvas) { canvas = document.createElement('canvas'); ctx = canvas.getContext('2d', { willReadFrequently: true }); }
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        ctx.drawImage(src, 0, 0, w, h);
        frames.push(scan(ctx.getImageData(0, 0, w, h).data, w, h, 4));
        if (frames.length > 3) frames.shift();
        const pick = choose(frames);
        if (pick) frames.length = 0;
        return pick ? [pick] : [];
      }
    };
  }
  function choose(frames) {
    const votes = new Map();
    frames.forEach((hits, f) => { for (const x of hits) {
      const v = votes.get(x.rawValue) || { rawValue: x.rawValue, format: x.format, n: 0, frames: new Set() };
      v.n += x.count; v.frames.add(f); votes.set(x.rawValue, v);
    } });
    const all = [...votes.values()].sort((a, b) => b.n - a.n), long = all.some(v => v.rawValue.length === 13 && v.n >= 2);
    const list = long ? all.filter(v => v.rawValue.length === 13) : all;
    const best = list[0];
    if (!best) return null;
    const sure = best.rawValue.length === 13 ? best.n >= 2 && (best.frames.size >= 2 || best.n >= 4) : best.n >= 3 && best.frames.size >= 2;
    if (!sure || (list[1] && best.n < 2 * list[1].n)) return null;
    return { rawValue: best.rawValue, format: best.format };
  }

  const api = {
    scan,
    decodeGrey: (lum, w, h, lines) => scan(lum, w, h, 1, lines),
    detector,
    choose,
    _test: { eanCheckOk, upceToA, lineRuns, lineRunsPV, lineRunsRaw, symbolAt, tmpFor, digit, guard, L, LG }
  };
  root.LCBarcode = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
