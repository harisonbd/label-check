/* Label Check — v3.38: the line-up worker. The page draws a small grey picture of the live view (144 px wide) and sends it here; the
   compare with the last photo's strip (lineup-1.js) runs here, off the page's thread, so the camera screen does not stutter. */
importScripts('lineup-1.js');
let T = null;                                   // the strip of the last photo, at 3 sizes (made once per photo by the page)
onmessage = e => {
  const m = e.data;
  if (m.t === 'tpl') { T = m.tpl; return; }
  if (m.t !== 'find') return;
  const t0 = performance.now();
  let r = null;
  try { if (T && T.key === m.key) r = LCLine.find(T, LCLine.prep(m.g, m.w, m.h)); } catch (err) { r = null; }
  postMessage({ id: m.id, key: m.key, r, ms: performance.now() - t0 });
};
