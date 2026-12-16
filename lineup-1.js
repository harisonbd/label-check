/* Label Check — the line-up compare (v3.35 / v3.36 / v3.38). Shared by the page (app.js) and its worker (line-worker-1.js), so the
   heavy part of each look runs off the page's thread (v3.38: on a slow phone a look took 110-140 ms of the page's time, 3 times a
   second: the screen stuttered). Pure maths on small grey pictures: no canvas, no page. */
(function (G) {
  'use strict';
  const DY = 0.10, SCALES = [0.92, 1, 1.08], OK = { fine: 0.45, gap: 0.10, fr: 0.6 }, GREEN = { fine: 0.55, gap: 0.15 };
  // only the detail ALONG the lines: the mean of 3 rows x (2 r1 + 1) columns minus the mean of 3 rows x (2 r2 + 1) columns. The text lines
  // themselves (stripes that look the same at every side shift) drop out, so a dense list does not match at the wrong place (measure:
  // synthetic dense list, best other place 0.92 -> 0.25)
  function band(g, w, h, r1, r2) {
    const W1 = w + 1, S = new Float64Array(W1 * (h + 1)), o = new Float32Array(w * h);
    for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += g[y * w + x]; S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + row; } }
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - 1), y1 = Math.min(h, y + 2), box = (x, r) => { const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1); return (S[y1 * W1 + x1] - S[y0 * W1 + x1] - S[y1 * W1 + x0] + S[y0 * W1 + x0]) / ((y1 - y0) * (x1 - x0)); };
      for (let x = 0; x < w; x++) o[y * w + x] = box(x, r1) - box(x, r2);
    }
    return { d: o, w, h };
  }
  function prep(g, w, h) {                                       // full size + half size
    const W = w >> 1, H = h >> 1, hg = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = 2 * y * w + 2 * x; hg[y * W + x] = (g[k] + g[k + 1] + g[k + w] + g[k + w + 1]) / 4; }
    return { f: band(g, w, h, 1, 4), c: band(hg, W, H, 0, 3) };
  }
  function scan(T, I, x0, x1, dy0, dy1, ty0, ty1, minFrac, out, s) {   // match T at every place: [score, x, dy, size, part of T in view]
    const tw = T.w, iw = I.w, ih = I.h, td = T.d, id = I.d;
    for (let dy = dy0; dy <= dy1; dy++) for (let x = x0; x <= x1; x++) {
      const c0 = Math.max(0, -x), c1 = Math.min(tw, iw - x);
      if (c1 - c0 < minFrac * tw) continue;
      let st = 0, stt = 0, sii = 0;
      for (let ty = ty0; ty < ty1; ty++) {
        const iy = ty + dy; if (iy < 0 || iy >= ih) continue;
        const to = ty * tw, io = iy * iw + x;
        for (let c = c0; c < c1; c++) { const a = td[to + c], b = id[io + c]; st += a * b; stt += a * a; sii += b * b; }
      }
      out.push(st / Math.sqrt(stt * sii + 1e-6), x, dy, s, (c1 - c0) / tw);
    }
  }
  function find(T, L) {                                          // where is the right edge of the strip in the live picture (0..1 of the view)?
    const Ic = L.c, dyr = Math.round(Ic.h * DY), res = [], rows = (h, a) => Math.round(h * (a ? 0.8 : 0.2));   // the middle 60 % of the rows
    for (const s of SCALES) { const q = T.t[s]; scan(q.c, Ic, -Math.floor(0.6 * q.c.w), Ic.w - Math.ceil(0.4 * q.c.w), q.offC - dyr, q.offC + dyr, rows(q.c.h), rows(q.c.h, 1), 0.4, res, s); }
    if (!res.length) return null;
    // the 4 best places at half size that lie apart (more than 6 % of the view), each checked again at full size (the letters themselves:
    // at half size the lines of a dense list look the same everywhere); the answer = the best full-size match, sure = far better than the next
    const ex = Math.max(4, 0.06 * Ic.w), order = [], cand = [];
    for (let i = 0; i < res.length; i += 5) order.push(i);
    order.sort((a, b) => res[b] - res[a]);
    for (const i of order) { const e = res[i + 1] + T.t[res[i + 3]].c.w; if (cand.every(c => Math.abs(c - e) > ex)) cand.push(e, i); if (cand.length >= 8) break; }
    const fine = [];
    for (let k = 1; k < cand.length; k += 2) {
      const i = cand[k], s = res[i + 3], q = T.t[s], Tf = q.f, If = L.f, dyF = 2 * (res[i + 2] - q.offC) + q.offF, r2 = [];
      scan(Tf, If, 2 * res[i + 1] - 2, 2 * res[i + 1] + 2, dyF - 2, dyF + 2, rows(Tf.h), rows(Tf.h, 1), 0.35, r2, s);
      let f = -2, fx = 2 * res[i + 1];
      let fy = dyF;
      for (let j = 0; j < r2.length; j += 5) if (r2[j] > f) { f = r2[j]; fx = r2[j + 1]; fy = r2[j + 2]; }
      fine.push({ fine: f, edge: (fx + Tf.w) / If.w, dy: (fy - q.offF) / If.h, sc: res[i], fr: res[i + 4], size: s });
    }
    fine.sort((a, b) => b.fine - a.fine);
    const r = fine[0], gap = r.fine - (fine[1] ? fine[1].fine : 0);
    return { edge: r.edge, dy: r.dy, sc1: r.sc, fine: r.fine, gap, fr: r.fr, size: r.size,
      ok: r.fine >= OK.fine && gap >= OK.gap && r.fr >= OK.fr, green: r.fine >= GREEN.fine && gap >= GREEN.gap };
  }
  G.LCLine = { DY, SCALES, OK, GREEN, band, prep, scan, find };
})(typeof self !== 'undefined' ? self : this);
