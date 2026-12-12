// Label Check v3.05: tests for the word beam search in ocr-paddle/paddle-worker-14.js (reader plan step 4; v3.30: 14 = 13 + the finder's progress), without the models.
// v3.24: + the block rule of reader 12 (columns and sections kept apart), compared with reader 11.
// Run from the repo root: node tools/test_wbs.js
// The worker's word code (known words, look-alike letters, known-word step, word beam search) runs here on made-up letter
// chances: one frame per letter, a blank frame after it.
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'ocr-paddle', 'paddle-worker-14.js'), 'utf8');
const part = src.slice(src.indexOf('// ---- v2.95: known words'), src.indexOf('async function runRec('));
const lexTxt = fs.readFileSync(path.join(ROOT, 'data', 'lexicon.txt'), 'utf8');
global.fetch = async () => ({ ok: true, text: async () => lexTxt });
const env = new Function('BASE', 'self', part + '\nreturn { getLex, wbsToks, lexFix, foldToks, kid, trieRef: () => trie };')('x/', {});

let fails = 0;
const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
const chars = ['', ...'abcdefghijklmnopqrstuvwxyzäöüßABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÜабвгдежзийклмнопрстуфхцчшщъьюяАБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЬЮЯ', ' ', ',', '(', ')', '*', '%', '1', '2'];
const C = chars.length, ci = ch => chars.indexOf(ch);
// text: one frame per letter (0.95) + a blank frame; '_' = a weak space (blank 0.75, space 0.2); '~x' = letter x weak (0.4, with a 0.5 blank)
function frames(txt) {
  const fr = [];
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (ch === '_') { fr.push([['', 0.75], [' ', 0.2]]); continue; }
    if (ch === '~') { fr.push([['', 0.5], [txt[++i], 0.4]]); continue; }
    fr.push([[ch, 0.95]]); fr.push([['', 0.95]]);
  }
  const T = fr.length, d = new Float32Array(T * C).fill(1e-6);
  fr.forEach((f, t) => { for (const [ch, p] of f) d[t * C + (ch === '' ? 0 : ci(ch))] = p; });
  return { d, T };
}
function read(txt) {   // as runRec: plain reading, alphabet fold, known-word step, word beam search
  const { d, T } = frames(txt), r = { chars };
  let prev = 0; const toks = [];
  for (let t = 0; t < T; t++) {
    let bi = 0, bv = -1;
    for (let c = 0; c < C; c++) if (d[t * C + c] > bv) { bv = d[t * C + c]; bi = c; }
    if (bi && bi !== prev) toks.push({ c: bi, ch: chars[bi], t0: t, t1: t }); else if (bi && bi === prev && toks.length) toks[toks.length - 1].t1 = t;
    prev = bi;
  }
  env.foldToks(toks);
  const fixed = env.lexFix(d, T, C, toks, r);
  const w = env.wbsToks(d, T, C, toks, r);
  return w !== null ? w : fixed !== null ? fixed : toks.map(x => x.ch).join('');
}

(async () => {
  const L = await env.getLex(), T = env.trieRef();
  let missing = 0;
  const has = w => { let n = 0; for (const ch of w) { n = env.kid(n, ch.charCodeAt(0)); if (n < 0) return false; } return !!T.end[n]; };
  for (const w of L.set) if (!has(w)) missing++;
  ok(missing === 0 && !has('zucke') && has('zucker') && has('und'), 'the known words are all in the small trie, a part of a word is not a word (' + (T.off.length - 1) + ' nodes)');
  ok(read('Senf_und Soja, Salz') === 'Senf und Soja, Salz', 'a space the reader was unsure of comes back when it makes 2 known words ("Senfund" -> "Senf und")');
  ok(read('traces_of Sesam') === 'traces of Sesam', '"tracesof" -> "traces of"');
  ok(read('Zucker, Salz') === 'Zucker, Salz', 'known words: nothing changes');
  ok(read('Xyzabq, Salz') === 'Xyzabq, Salz', 'an unknown word with no known word near it stays as read');
  ok(read('Zucker (12%)*, Salz') === 'Zucker (12%)*, Salz', 'signs and digits stay exactly as read');
  ok(read('Zuck~er_Salz') === 'Zucker Salz', 'a weak letter + a weak space: the known words win');
  // v3.21 (paddle-worker-10.js): columns side by side are kept apart (the seed mix: "Zutaten 23 % | Ingrédients 23 % | Nährwerte")
  const lay = new Function(src.slice(src.indexOf('// ---- layout:'), src.indexOf('let queue = Promise.resolve();')) + '\nreturn { layout, toResult, colEdges };')();
  const B = (text, x0, y0, w) => ({ text, x0, y0, x1: x0 + w, y1: y0 + 20, conf: 0.9 });
  const table = [B('ZUTATEN:', 10, 0, 90), B('INGRÉDIENTS :', 190, 0, 120)];
  [['Sonnenblumenkerne', 'Graines de tournesol'], ['Haferflocken', "Flocons d'avoine"], ['Gerstenflocken', "Flocons d'orge"], ['Sojaflocken', 'Flocons de soja']]
    .forEach(([de, fr], i) => table.push(B(de, 10, 30 + i * 28, 120), B('13%', 140, 30 + i * 28, 30), B(fr, 190, 30 + i * 28, 140), B('13%', 340, 30 + i * 28, 30)));
  const t1 = lay.toResult(lay.layout(table)).text;
  ok(t1.split('\n\n').length === 2 && /^ZUTATEN:\nSonnenblumenkerne 13%\nHaferflocken 13%/.test(t1) && /Graines de tournesol 13%/.test(t1) && !/13% Graines/.test(t1),
    'v3.21: two lists side by side are 2 pieces; a "13%" stays with its name: ' + JSON.stringify(t1));
  const para = [B('Zutaten: Zucker, Weizenmehl, Palmfett,', 10, 0, 300), B('Haselnüsse 13%, Magermilchpulver,', 10, 28, 280), B('Kakao, Emulgator Lecithine', 10, 56, 220), B('(Soja), Vanillin.', 10, 84, 140)];
  ok(lay.colEdges(para).length === 0 && lay.toResult(lay.layout(para)).text.split('\n\n').length === 1, 'v3.21: a normal list (one column) has no column edge and stays 1 piece');
  const two = [B('Zucker,', 10, 0, 60), B('Salz', 110, 0, 40), B('Wasser,', 10, 28, 60), B('Mehl', 110, 28, 40)];
  ok(lay.colEdges(two).length === 0, 'v3.21: a gap in only 2 rows is no column edge');
  // v3.24 (paddle-worker-12.js): a block does not take a line from another column or section
  const src11 = fs.readFileSync(path.join(ROOT, 'ocr-paddle', 'paddle-worker-11.js'), 'utf8');
  const lay11 = new Function(src11.slice(src11.indexOf('// ---- layout:'), src11.indexOf('let queue = Promise.resolve();')) + '\nreturn { layout, toResult, colEdges };')();
  const both = mk => [lay11, lay].map(L => L.toResult(L.layout(mk())).text);
  const L22 = (rows, x0, y0, step, w) => rows.map((t, i) => B(t, x0, y0 + i * step, w));
  const [l11, l12] = both(() => L22(['Ingredients: oat flakes, sugar,', 'sunflower oil, honey, salt,', 'barley malt extract, natural', 'flavouring. May contain nuts.'], 10, 0, 22, 260)
    .concat(L22(['Zutaten: Haferflocken, Zucker,', 'Sonnenblumenöl, Honig, Salz,', 'Gerstenmalzextrakt, Aroma.'], 10, 102, 22, 260)));
  ok(l11.split('\n\n').length === 1 && l12.split('\n\n').length === 2 && /^Ingredients: [^]*nuts\.\n\nZutaten: [^]*Aroma\.$/.test(l12),
    'v3.24: the next language after a bigger step is its own piece (reader 11: one piece): ' + JSON.stringify(l12));
  const [t11, t12] = both(() => [B('Ingredients: wholegrain oat flakes 60%, sugar, honey 5%,', 10, 0, 380)]
    .concat(L22(['sunflower oil,', 'rice flour,', 'salt, natural', 'flavouring.', 'May contain nuts.'], 10, 24, 24, 140), [B('Store in a dry place.', 250, 136, 140)]));
  ok(/nuts\.\nStore/.test(t11) && /nuts\.\n\nStore in a dry place\.$/.test(t12),
    'v3.24: a line far down on the right does not join a list under a wide first line (reader 11 joined it): ' + JSON.stringify(t12));
  let y = 0; const uneven = ['Zutaten: Zucker, Weizenmehl,', 'Palmfett, Haselnüsse 13%,', 'Magermilchpulver, Kakao,', 'Emulgator Lecithine (Soja),', 'Vanillin. Kann Spuren von', 'Erdnüssen enthalten.']
    .map((t, i) => { const b = B(t, 10, y, 250); y += [22, 25, 23, 27, 24][i] || 0; return b; });
  const [u11, u12] = both(() => uneven.map(b => Object.assign({}, b)));
  ok(u12 === u11 && u12.split('\n\n').length === 1, 'v3.24: a normal list with uneven line steps stays 1 piece, as in reader 11');
  ok(both(() => table.map(b => Object.assign({}, b)))[1] === t1 && both(() => para.map(b => Object.assign({}, b))).every(t => t.split('\n\n').length === 1),
    'v3.24: the v3.21 table and the one-column list read the same in reader 11 and 12');
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
