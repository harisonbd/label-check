// v2.53: tests for barcode.js (the app's own EAN/UPC reader). Run: node tools/test_barcode.js
// Makes barcode pictures in memory (sizes, blur, noise, low contrast, tilt, turned 90/180 degrees)
// and checks the reads, the check digits and the vote that the camera loop uses.
'use strict';
const B = require('../barcode.js');
let fails = 0, n = 0;
const ok = (c, msg) => { n++; if (c) console.log('  ok   ' + msg); else { fails++; console.log('  FAIL ' + msg); } };

// ---------- symbols ----------
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const R = L.map(p => p.replace(/./g, c => (c === '0' ? '1' : '0')));
const G = R.map(p => p.split('').reverse().join(''));
const FIRST = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
const UPCE0 = ['GGGLLL', 'GGLGLL', 'GGLLGL', 'GGLLLG', 'GLGGLL', 'GLLGGL', 'GLLLGG', 'GLGLGL', 'GLGLLG', 'GLLGLG'];
const check = s => { let t = 0; for (let i = s.length - 1, w = 3; i >= 0; i--, w = 4 - w) t += +s[i] * w; return String((10 - t % 10) % 10); };
const bits13 = c => '101' + [...c.slice(1, 7)].map((d, i) => (FIRST[+c[0]][i] === 'L' ? L : G)[+d]).join('') + '01010' + [...c.slice(7)].map(d => R[+d]).join('') + '101';
const bits8 = c => '101' + [...c.slice(0, 4)].map(d => L[+d]).join('') + '01010' + [...c.slice(4)].map(d => R[+d]).join('') + '101';
function upce(ns, d6) {                                   // -> [8-digit code, bits]
  const d = d6.split('').map(Number), [a, b, c, e, f, g] = d;
  const body = g <= 2 ? [a, b, g, 0, 0, 0, 0, c, e, f] : g === 3 ? [a, b, c, 0, 0, 0, 0, 0, e, f] : g === 4 ? [a, b, c, e, 0, 0, 0, 0, 0, f] : [a, b, c, e, f, 0, 0, 0, 0, g];
  const ck = +check(ns + body.join(''));
  const par = ns === 0 ? UPCE0[ck] : UPCE0[ck].replace(/[LG]/g, x => (x === 'L' ? 'G' : 'L'));
  return [ns + d6 + ck, '101' + d.map((x, i) => (par[i] === 'L' ? L : G)[x]).join('') + '010101'];
}

// ---------- pictures ----------
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
// A frame w x h with the code drawn at module m (pixels, may be a fraction), centred, height hh px.
function frame(bits, m, o = {}) {
  const w = o.w || 640, h = o.h || 480, img = new Float32Array(w * h).fill(o.paper || 215);
  const width = (bits.length + 20) * m, x0 = (w - width) / 2 + 10 * m, hh = o.hh || Math.min(h * 0.6, width * 0.5), y0 = (h - hh) / 2;
  const tilt = (o.tilt || 0) * Math.PI / 180, cx = w / 2, cy = h / 2, ink = o.ink || 30;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // turn the picture point back by the tilt, then see if it falls on a bar (4x4 samples per pixel)
    let dark = 0;
    for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
      const px = x + (sx + 0.5) / 4 - cx, py = y + (sy + 0.5) / 4 - cy;
      const ux = px * Math.cos(tilt) + py * Math.sin(tilt) + cx, uy = -px * Math.sin(tilt) + py * Math.cos(tilt) + cy;
      if (uy < y0 || uy > y0 + hh) continue;
      const k = Math.floor((ux - x0) / m);
      if (k >= 0 && k < bits.length && bits[k] === '1') dark++;
    }
    if (dark) img[y * w + x] = (o.paper || 215) + ((ink - (o.paper || 215)) * dark) / 16;
  }
  let out = img;
  if (o.blur) out = blur(out, w, h, o.blur);
  const g = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = Math.max(0, Math.min(255, Math.round(out[i] + (o.noise || 0) * gauss())));
  return turn(g, w, h, o.turn || 0);
}
function blur(a, w, h, sigma) {                           // Gaussian, in two passes
  const r = Math.ceil(sigma * 3), k = []; let s = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-i * i / (2 * sigma * sigma)); k.push(v); s += v; }
  const kk = k.map(v => v / s), t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -r; i <= r; i++) v += a[y * w + Math.min(w - 1, Math.max(0, x + i))] * kk[i + r]; t[y * w + x] = v; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let i = -r; i <= r; i++) v += t[Math.min(h - 1, Math.max(0, y + i)) * w + x] * kk[i + r]; o[y * w + x] = v; }
  return o;
}
function turn(g, w, h, deg) {                             // 0, 90, 180 -> { data, w, h }
  if (deg === 180) return { data: g.slice().reverse(), w, h };
  if (deg === 90) { const o = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[x * h + (h - 1 - y)] = g[y * w + x]; return { data: o, w: h, h: w }; }
  return { data: g, w, h };
}
const read = f => { const hits = B.decodeGrey(f.data, f.w, f.h); return hits.length ? hits[0] : null; };
const sure = (f, code) => { const h = read(f); return !!h && h.rawValue === code && h.count >= 2; };

console.log('barcode.js: check digits');
ok(B._test.eanCheckOk('4006381333931') && B._test.eanCheckOk('96385074') && !B._test.eanCheckOk('4006381333932'), 'EAN-13 and EAN-8 check digits');
ok(B._test.upceToA(0, [6, 5, 4, 3, 2, 1], 0).length === 12 && B._test.upceToA(0, [1, 2, 3, 4, 5, 5], 3) === '012345000053', 'UPC-E grows to UPC-A');

console.log('barcode.js: clean codes');
const C13 = ['4006381333931', '3800048200014', '9002490100070', '5000112637922', '0012345678905'];
for (const c of C13) ok(sure(frame(bits13(c), 3.2), c), 'EAN-13 ' + c + (c[0] === '0' ? ' (UPC-A)' : ''));
ok(read(frame(bits13('0012345678905'), 3.2)).format === 'upc_a', 'a 13-digit code that starts with 0 is named UPC-A');
const C8 = ['96385074', '40170725', '12345670'];
for (const c of C8) ok(sure(frame(bits8(c), 3.5), c), 'EAN-8 ' + c);
for (const [ns, d] of [[0, '123455'], [0, '654321'], [1, '234560'], [0, '400003']]) { const [c, bits] = upce(ns, d); ok(sure(frame(bits, 3.5), c), 'UPC-E ' + c); }

console.log('barcode.js: harder pictures');
const c = '9001234567896';
ok(sure(frame(bits13(c), 3, { turn: 90 }), c), 'turned 90 degrees (code standing up)');
ok(sure(frame(bits13(c), 3, { turn: 180 }), c), 'upside down');
ok(sure(frame(bits13(c), 3, { tilt: 8 }), c), 'tilted 8 degrees');
ok(sure(frame(bits13(c), 3.4, { blur: 1.1, noise: 5 }), c), 'blurred (sigma 1.1 px at 3.4 px modules) and noisy');
ok(sure(frame(bits13(c), 3, { paper: 150, ink: 95, noise: 3 }), c), 'low contrast (grey on grey)');
ok(sure(frame(bits13(c), 2.2, { blur: 0.6, noise: 3 }), c), 'small: 2.2 px per module');
ok(sure(frame(bits13(c), 5.5, { w: 1280, h: 720, blur: 1.4, noise: 4 }), c), 'big and soft: 5.5 px modules, 1280 x 720');

console.log('barcode.js: no false reads');
const noise = { data: Uint8Array.from({ length: 640 * 480 }, () => Math.floor(rnd() * 255)), w: 640, h: 480 };
ok(B.decodeGrey(noise.data, 640, 480).length === 0, 'random noise: nothing');
const stripes = new Uint8Array(640 * 480);
for (let y = 0; y < 480; y++) for (let x = 0; x < 640; x++) stripes[y * 640 + x] = (Math.floor(x / (3 + (x % 7 === 0 ? 2 : 0))) % 2) ? 30 : 220;
ok(B.decodeGrey(stripes, 640, 480).length === 0, 'stripes that are not a code: nothing');
let short = 0, wrong = 0;
for (let k = 0; k < 12; k++) {
  const code = String(Math.floor(rnd() * 1e12)).padStart(12, '0'), full = code + check(code);
  const hits = B.decodeGrey(frame(bits13(full), 2.6 + rnd() * 2, { blur: 0.5 + rnd(), noise: 4 }).data, 640, 480);
  short += hits.filter(h => h.rawValue.length === 8).length; wrong += hits.filter(h => h.rawValue.length === 13 && h.rawValue !== full).length;
}
ok(wrong === 0, '12 random EAN-13 codes: no wrong 13-digit read (%d)'.replace('%d', wrong));
console.log('       (short codes seen inside EAN-13 pictures: ' + short + '; the vote ignores them while the EAN-13 is seen)');

console.log('barcode.js: the vote of the camera loop');
const h13 = (v, k) => ({ rawValue: v, format: 'ean_13', count: k });
ok(B.choose([[h13('4006381333931', 1)]]) === null, 'one line in one frame: not yet');
ok(B.choose([[h13('4006381333931', 1)], [h13('4006381333931', 1)]]).rawValue === '4006381333931', 'two frames agree: taken');
ok(B.choose([[h13('4006381333931', 4)]]).rawValue === '4006381333931', 'four lines in one frame: taken');
ok(B.choose([[h13('4006381333931', 2)], [h13('4006381333924', 2)]]) === null, 'two different codes with the same votes: wait');
ok(B.choose([[{ rawValue: '96385074', format: 'ean_8', count: 4 }]]) === null && B.choose([[{ rawValue: '96385074', format: 'ean_8', count: 2 }], [{ rawValue: '96385074', format: 'ean_8', count: 1 }]]).rawValue === '96385074',
  'EAN-8 / UPC-E: needs 3 lines in 2 frames');
ok(B.choose([[h13('4006381333931', 2), { rawValue: '40063813', format: 'ean_8', count: 9 }], [h13('4006381333931', 1)]]).rawValue === '4006381333931', 'a short code seen inside an EAN-13 is ignored');

console.log(fails ? `\n${fails} of ${n} FAILED` : `\nALL PASSED (${n})`);
process.exit(fails ? 1 : 0);
