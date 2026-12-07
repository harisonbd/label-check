#!/usr/bin/env node
/* Label Check - tools/build_misreads.js (v3.00, reader plan step 3b "error table", 6 Dec 2026)
   Builds data/misreads.txt: the words and letter groups that the photo reader (ocr-paddle/paddle-worker-8.js) reads wrong.
   Way: reader 8 reads Open Food Facts ingredient photos; each read is lined up word by word with the typed ingredient list of the
   same product (OFF ingredients_text_<lang>). A read word that stands where the typed list has a close but other word is a misread
   ("zuckcr" where the list has "zucker"). It counts only when Google's text of the same photo has the typed word and not the read
   word, so a wrong typed list does not teach wrong pairs. The whole read is also lined up with Google's text of the photo: there a
   pair counts when Google's word is a known word (data/lexicon.txt) and the read word is not (headings, label words, names the
   typed list left out). Pairs seen on 2+ products go in the table.
   Input: JSON lines, one product per line:
     {"c": code, "l": "de"|"bg"|"en", "t": typed list, "g": Google's text of the photo or null, "r": reader 8 text}
     "r" is the reader's text after LCDB.fixScript(text, true) (what app.js fixMixed gives), as the app sees it.
     How to make the file: _proposals\harness-2026-12-06.md, "v3.00 additions" (the pane harness reads the photos with the live
     reader 8; photos = images.openfoodfacts.org ingredients_<l>.<rev>.full.jpg, Google's text = <imgid>.json).
   Run:  node tools/build_misreads.js reads.jsonl [data/lexicon.txt] > data/misreads.txt
   The same file runs in the browser (window.BuildMisreads.build(records, lexiconText)) so the harness and Node give the same table.
   Data: Open Food Facts (ODbL; photos CC BY-SA), Google Cloud Vision text stored by Open Food Facts. The table holds no product data,
   only word pairs and letter groups.
   Lines of data/misreads.txt (tab between the fields; words in plain form = lowercase, no accents, as LCDB.norm):
     w <read> <right> <products>            a whole word the reader gets wrong in the same way on 2+ products (right = the typed
                                            spelling, lowercase, with its accents); not a word Google's text has on 2+ other labels
     c <read> <right> <products> <rate> <right/wrong>   a letter group read as another on 5+ products (rate = share of the right group
                                            read wrong); kept only when the app's use of it agrees with Google's text 70 %+ (right/wrong)
     k <word>                                a real word (in Google's text on 2+ labels) that a letter group would change: it stays
   data/misreads.txt depends on data/lexicon.txt (known words): build it again when the lexicon changes. */
'use strict';
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BuildMisreads = api;
  if (typeof require === 'function' && typeof module === 'object' && require.main === module) api.main(process.argv.slice(2));
})(typeof self !== 'undefined' ? self : null, function () {
  // the same plain form as LCDB.norm for one word (no fixScript: "r" has had it already)
  const norm = w => String(w).toLowerCase().replace(/ß/g, 'ss').replace(/ё/g, 'е').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9а-я]+/g, '');
  const rawTokens = text => (String(text || '').normalize('NFC').match(/[\p{L}\p{M}\p{N}]+/gu) || []).filter(w => norm(w));
  const tokens = text => rawTokens(text).map(norm);
  // app.js fixMisreads changes Bulgarian "ь" before a consonant to "ъ" before it uses the table (the most frequent mix-up of the first
  // table, 25 products), not on a Russian line: the table is made from the text as the app sees it then (keep both the same)
  const RU_LINE = /[ыэё]|\p{Script=Cyrillic}(?:ое|ый|ые)(?!\p{L})/iu;
  const bgSoft = s => String(s || '').split('\n').map(line => (RU_LINE.test(line) ? line : line.replace(/ь(?=[бвгджзйклмнпрстфхцчшщ])/g, 'ъ').replace(/Ь(?=[БВГДЖЗЙКЛМНПРСТФХЦЧШЩ])/g, 'Ъ'))).join('\n');
  function lev(a, b, max) {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let mn = i;
      for (let j = 1; j <= b.length; j++) { const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); cur.push(v); if (v < mn) mn = v; }
      if (mn > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  const maxD = n => (n <= 4 ? 1 : n <= 8 ? 2 : 3);
  const LETTERS = /^[a-zа-я]+$/;
  // a near word: same alphabet, 3+ letters, 1-3 letters off (by length)
  function nearFn() {
    const memo = new Map();
    return (a, b) => {
      if (a === b || a.length < 3 || b.length < 3 || !LETTERS.test(a) || !LETTERS.test(b)) return false;
      if (/[а-я]/.test(a) !== /[а-я]/.test(b)) return false;
      const k = a + '|' + b;
      let v = memo.get(k);
      if (v === undefined) { const m = maxD(b.length); v = lev(a, b, m) <= m; memo.set(k, v); }
      return v;
    };
  }
  // Local alignment of the read words A with the typed words B, up to 3 separate stretches (a list read in two columns).
  // Steps: same word +3, near word +1 (a misread), other word -2, a word skipped -1.5, two read words = one typed word
  // (split) and one read word = two typed words (glued): +3 same, +1 near.
  // Result: [{ op, i: [read index…], j: [typed index…] }], op: 'same' | 'near' | 'other' | 'split' | 'splitNear' | 'glued' | 'gluedNear'
  function align(A, B, near) {
    const n = A.length, m = B.length, W = m + 1, usedA = new Uint8Array(n), usedB = new Uint8Array(m), out = [];
    const OPS = [null, 'same', 'near', 'other', 'split', 'splitNear', 'glued', 'gluedNear'];
    for (let round = 0; round < 3; round++) {
      const H = new Float32Array((n + 1) * W), T = new Uint8Array((n + 1) * W);
      let best = 0, bi = 0, bj = 0;
      for (let i = 1; i <= n; i++) {
        const a = A[i - 1];
        for (let j = 1; j <= m; j++) {
          const b = B[j - 1];
          let h = 0, t = 0, v;
          if (!usedA[i - 1] && !usedB[j - 1]) {
            const s = a === b ? 3 : near(a, b) ? 1 : -2;
            v = H[(i - 1) * W + j - 1] + s; if (v > h) { h = v; t = s === 3 ? 1 : s === 1 ? 2 : 3; }
            if (i > 1 && !usedA[i - 2]) {
              const ab = A[i - 2] + a, s2 = ab === b ? 3 : near(ab, b) ? 1 : null;
              if (s2 !== null) { v = H[(i - 2) * W + j - 1] + s2; if (v > h) { h = v; t = s2 === 3 ? 4 : 5; } }
            }
            if (j > 1 && !usedB[j - 2]) {
              const bb = B[j - 2] + b, s3 = a === bb ? 3 : near(a, bb) ? 1 : null;
              if (s3 !== null) { v = H[(i - 1) * W + j - 2] + s3; if (v > h) { h = v; t = s3 === 3 ? 6 : 7; } }
            }
          }
          v = H[(i - 1) * W + j] - 1.5; if (v > h) { h = v; t = 8; }
          v = H[i * W + j - 1] - 1.5; if (v > h) { h = v; t = 9; }
          H[i * W + j] = h; T[i * W + j] = t;
          if (h > best) { best = h; bi = i; bj = j; }
        }
      }
      if (best < Math.max(6, Math.min(9, 3 * m - 2))) break;   // 3 words in a row (a list of 3 words: all 3, near words count less)
      const ops = [];
      let i = bi, j = bj;
      while (i > 0 && j > 0 && H[i * W + j] > 0) {
        const t = T[i * W + j];
        if (t >= 1 && t <= 3) { ops.push({ op: OPS[t], i: [i - 1], j: [j - 1] }); i--; j--; }
        else if (t === 4 || t === 5) { ops.push({ op: OPS[t], i: [i - 2, i - 1], j: [j - 1] }); i -= 2; j--; }
        else if (t === 6 || t === 7) { ops.push({ op: OPS[t], i: [i - 1], j: [j - 2, j - 1] }); i--; j -= 2; }
        else if (t === 8) i--;
        else if (t === 9) j--;
        else break;
      }
      for (const o of ops) { o.i.forEach(x => { usedA[x] = 1; }); o.j.forEach(x => { usedB[x] = 1; }); }
      out.push(...ops.reverse());
    }
    return out;
  }
  // the letter groups that differ between a read word and the right word ("rn" -> "m", "c" -> "e"): runs of changed letters
  function chunks(a, b) {
    const D = [Array.from({ length: b.length + 1 }, (_, j) => j)];
    for (let i = 1; i <= a.length; i++) { D.push([i]); for (let j = 1; j <= b.length; j++) D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); }
    const ops = [];
    let i = a.length, j = b.length;
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && a[i - 1] === b[j - 1] && D[i][j] === D[i - 1][j - 1]) { ops.push(['=', a[i - 1], b[j - 1]]); i--; j--; }
      else if (i > 0 && j > 0 && D[i][j] === D[i - 1][j - 1] + 1) { ops.push(['x', a[i - 1], b[j - 1]]); i--; j--; }
      else if (i > 0 && D[i][j] === D[i - 1][j] + 1) { ops.push(['x', a[i - 1], '']); i--; }
      else { ops.push(['x', '', b[j - 1]]); j--; }
    }
    ops.reverse();
    const out = [];
    let ra = '', rb = '';
    for (const [k, x, y] of ops.concat([['=', '', '']])) {
      if (k === 'x') { ra += x; rb += y; continue; }
      if (ra || rb) out.push([ra, rb]);
      ra = ''; rb = '';
    }
    return out;
  }
  const inc = (m, k, c) => { m.set(k, (m.get(k) || 0) + (c || 1)); };
  const addTo = (m, k, v) => { let s = m.get(k); if (!s) m.set(k, (s = new Set())); s.add(v); };

  // records: [{c, l, t, g, r}]; lexText: data/lexicon.txt; returns { text, stats, pairs }
  function build(records, lexText, opts) {
    opts = Object.assign({ minWord: 2, minChunk: 5, dominance: 0.75, minShare: 0.3, useGoogle: true, date: '' }, opts || {});
    const LEX = new Set(String(lexText || '').split(/\r?\n/).filter(Boolean));
    const typedFreq = new Map(), readOcc = new Map(), googleOcc = new Map(), spell = new Map();   // spell: plain word -> its spellings in the typed lists and Google's texts (lowercase)
    for (const e of records) {
      for (const w of new Set(tokens(e.t))) inc(typedFreq, w);
      for (const w of new Set(tokens(bgSoft(e.r)))) addTo(readOcc, w, e.c);
      for (const w of new Set(tokens(e.g))) inc(googleOcc, w);
      for (const w of rawTokens(e.t).concat(rawTokens(e.g))) { const k = norm(w); if (!spell.has(k)) spell.set(k, new Map()); inc(spell.get(k), w.toLowerCase()); }
    }
    const spelling = k => { const m = spell.get(k); return m ? [...m].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0][0] : k; };
    const gAligned = [];   // the reads lined up with Google's text, for the letter-group check
    const pairs = new Map(), chunkN = new Map(), rightGroups = new Map(), stats = { products: 0, aligned: 0, same: 0, near: 0, conf: 0, confG: 0, noG: 0, split: 0, glued: 0, knownRead: 0 };
    const addPair = (r, t, e, seenChunk) => {
      const k = r + '\t' + t;
      let p = pairs.get(k);
      if (!p) pairs.set(k, (p = { r, t, prods: new Set(), langs: new Set() }));
      p.prods.add(e.c); p.langs.add(e.l);
      for (const [x, y] of chunks(r, t)) { const ck = x + '\t' + y; if (!seenChunk.has(ck)) { seenChunk.add(ck); addTo(chunkN, ck, e.c); } }
    };
    for (const e of records) {
      if (!e.r || !e.t) continue;
      stats.products++;
      const A = tokens(bgSoft(e.r)), B = tokens(e.t), G = e.g ? new Set(tokens(e.g)) : null, near = nearFn();
      const ops = align(A, B, near);
      if (ops.length) stats.aligned++;
      const seenChunk = new Set();
      for (const o of ops) {
        if (o.op === 'same') { stats.same++; const b = B[o.j[0]]; if (b.length >= 3) inc(rightGroups, b); continue; }
        if (o.op === 'split' || o.op === 'splitNear') { stats.split++; continue; }
        if (o.op === 'glued' || o.op === 'gluedNear') { stats.glued++; continue; }
        if (o.op !== 'near') continue;
        stats.near++;
        const r = A[o.i[0]], t = B[o.j[0]];
        inc(rightGroups, t);
        if (!G) { stats.noG++; continue; }
        if (!G.has(t) || G.has(r)) continue;   // Google's text does not back the typed word
        stats.conf++;
        addPair(r, t, e, seenChunk);
      }
      // the whole photo against Google's text: a near word where Google's word is a known word (headings, label words, names
      // the typed list left out); the read word must be unknown and not in Google's text
      if (opts.useGoogle && e.g) {
        const Gt = tokens(e.g), gops = align(A, Gt, near);
        gAligned.push({ A, Gt, gops });
        for (const o of gops) {
          if (o.op !== 'near') continue;
          const r = A[o.i[0]], t = Gt[o.j[0]];
          if (!LEX.has(t) || LEX.has(r) || G.has(r)) continue;
          stats.confG++;
          addPair(r, t, e, seenChunk);
        }
      }
    }
    // whole words: an unknown read word, a known right word (lexicon or typed on 3+ products), 2+ products, the main reading of it
    const byRead = new Map();
    for (const p of pairs.values()) { if (!byRead.has(p.r)) byRead.set(p.r, []); byRead.get(p.r).push(p); }
    const W = [];
    for (const [r, list] of byRead) {
      const tot = list.reduce((s, p) => s + p.prods.size, 0);
      list.sort((x, y) => y.prods.size - x.prods.size || (x.t < y.t ? -1 : 1));
      const p = list[0], n = p.prods.size;
      if (LEX.has(r)) { stats.knownRead += n; continue; }
      if ((googleOcc.get(r) || 0) >= 2) { stats.realWord = (stats.realWord || 0) + 1; continue; }   // printed on other labels ("four", "alt"): a real word
      if (n < opts.minWord || n < opts.dominance * tot) continue;
      if (!LEX.has(p.t) && (typedFreq.get(p.t) || 0) < 3) continue;
      const occ = (readOcc.get(r) || new Set()).size;
      if (n < opts.minShare * occ) continue;
      W.push([r, spelling(p.t), n, occ]);
    }
    W.sort((x, y) => y[2] - x[2] || (x[0] < y[0] ? -1 : 1));
    // letter groups: one group read as another (not a lost or extra letter: those are mostly words cut at the photo edge, and the
    // w lines cover the frequent ones), 5+ products; rate = products with the mix-up / words that hold the right group
    const C = [];
    for (const [ck, prods] of chunkN) {
      const [x, y] = ck.split('\t');
      if (!x || !y || prods.size < opts.minChunk) continue;
      let have = 0;
      for (const [w, c] of rightGroups) if (y ? w.includes(y) : true) have += c;
      C.push([x, y, prods.size, have ? prods.size / have : 0]);
    }
    C.sort((x, y) => y[2] - x[2] || (x[0] + x[1] < y[0] + y[1] ? -1 : 1));
    // Check each letter group as the app uses it (an unknown read word, exactly one known word from all groups) on every read word
    // lined up with Google's text: right when Google has the new word, wrong when Google has the word as read. A group stays only
    // when it is right 3+ times and in 70 %+ of the cases ("o" -> "a" turned "Form" into "Farm": dropped).
    const fires = (w, rules) => {
      if (w.length < 4 || LEX.has(w) || !LETTERS.test(w)) return null;
      const hits = new Map();
      for (const [x, y] of rules) for (let i = 0; i <= w.length - x.length; i++) if (w.startsWith(x, i)) { const c = w.slice(0, i) + y + w.slice(i + x.length); if (LEX.has(c) && !hits.has(c)) hits.set(c, x + '\t' + y); }
      return hits.size === 1 ? [...hits][0] : null;
    };
    const check = new Map(C.map(x => [x[0] + '\t' + x[1], { good: 0, bad: 0 }]));
    for (const { A, Gt, gops } of gAligned) for (const o of gops) {
      if (o.op !== 'same' && o.op !== 'near') continue;
      const a = A[o.i[0]], g = Gt[o.j[0]], f = fires(a, C);
      if (!f) continue;
      const ck = check.get(f[1]);
      if (g === f[0]) ck.good++; else if (g === a) ck.bad++;
    }
    for (let i = C.length - 1; i >= 0; i--) { const ck = check.get(C[i][0] + '\t' + C[i][1]); C[i].push(ck.good, ck.bad); if (ck.good < 3 || ck.good < 0.7 * (ck.good + ck.bad)) C.splice(i, 1); }
    stats.groupCheck = [...check].map(([k, v]) => k.replace('\t', '>') + ' ' + v.good + '/' + v.bad).join(', ');
    // words printed on 2+ labels (in Google's text) that a letter group would turn into exactly one known word ("store" -> "stone",
    // "cool" -> "coal"): real words, they stay as read (k lines; the app's rule: one known word = change)
    const K = [];
    for (const [w, n] of googleOcc) {
      if (n < 2 || w.length < 4 || LEX.has(w) || !LETTERS.test(w)) continue;
      const hits = new Set();
      for (const [x, y] of C) for (let i = 0; i <= w.length - x.length; i++) if (w.startsWith(x, i)) { const c = w.slice(0, i) + y + w.slice(i + x.length); if (LEX.has(c)) hits.add(c); }
      if (hits.size === 1 && n * 10 >= (googleOcc.get([...hits][0]) || 0)) K.push(w);   // not when the known word is 10x more frequent (Google's own misread: "welzenmehl")
    }
    K.sort();
    const head = ['# Label Check: words and letter groups that the photo reader (reader 8) reads wrong. Made by tools/build_misreads.js',
      '# from ' + stats.products + ' Open Food Facts photos' + (opts.date ? ' (' + opts.date + ')' : '') + ': reads lined up with the typed lists, checked with Google\'s text.',
      '# w <read> <right> <products>: a whole word (read in plain form, right as typed). c <read> <right> <products> <rate>: a letter group',
      '# in plain form (lowercase, no accents), used only when the result is exactly one known word. k <word>: a real word that stays.',
      '# Open Food Facts data: ODbL.'];
    const lines = head.concat(W.map(x => ['w', x[0], x[1], x[2]].join('\t')), C.map(x => ['c', x[0], x[1], x[2], x[3].toFixed(4), x[4] + '/' + x[5]].join('\t')), K.map(w => 'k\t' + w));
    return { text: lines.join('\n') + '\n', stats, W, C, K, pairs };
  }
  function main(argv) {
    const fs = require('fs');
    if (!argv[0]) { process.stderr.write('usage: node tools/build_misreads.js reads.jsonl [data/lexicon.txt] > data/misreads.txt\n'); process.exit(2); }
    const recs = fs.readFileSync(argv[0], 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l));
    const lex = fs.readFileSync(argv[1] || require('path').join(__dirname, '..', 'data', 'lexicon.txt'), 'utf8');
    const res = build(recs, lex, { date: argv[2] || '' });
    process.stdout.write(res.text);
    process.stderr.write(JSON.stringify(res.stats) + '\n');
  }
  return { build, align, chunks, tokens, norm, bgSoft, main };
});
