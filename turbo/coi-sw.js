/* Label Check speed test (turbo/ only). GitHub Pages cannot send the two headers that WebAssembly threads need
   (Cross-Origin-Opener-Policy, Cross-Origin-Embedder-Policy). This service worker adds them to our own files.
   Scope: turbo/ only. The app's own service worker (sw.js) and the app pages do not change.
   turbo/ort/<file> = ../ocr-paddle/<file>: Chrome gives a worker script to the service worker of the script's own folder,
   so the threads' workers must load their script from inside turbo/ to get the headers (tested 11 Dec: from ocr-paddle/
   the thread workers never start).
   Reader files the app already keeps on the phone (Cache Storage of this website) are used from there: no second download. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
const withHeaders = res => {
  const h = new Headers(res.headers);
  h.set('Cross-Origin-Embedder-Policy', 'require-corp');
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
};
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (u.origin !== self.location.origin || r.method !== 'GET') return;   // only our own files
  if (r.cache === 'only-if-cached' && r.mode !== 'same-origin') return;
  const m = u.pathname.match(/\/turbo\/ort\/([\w.-]+)$/);
  const url = m ? new URL('../ocr-paddle/' + m[1], self.location.href).href : r.url;
  const isReader = m || u.pathname.includes('/ocr-paddle/');
  e.respondWith((async () => {
    if (isReader) {
      const hit = await caches.match(url, { ignoreSearch: true });
      if (hit) return withHeaders(hit);
    }
    const res = await fetch(m ? new Request(url, { credentials: 'same-origin' }) : r);
    return !res || res.status === 0 ? res : withHeaders(res);
  })());
});
