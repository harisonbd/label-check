#!/usr/bin/env python3
"""Label Check - make turbo/reader-13t.js (the speed-test copy of the photo reader) from ocr-paddle/paddle-worker-13.js.
Run from the repo root:  python3 -I tools/make_turbo_reader.py
Changes: models from ../ocr-paddle/, WebAssembly threads from ?t=N, the threads' script from turbo/ort/ (see coi-sw.js). The app itself never loads this copy."""
import os
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
src = open('ocr-paddle/paddle-worker-13.js', encoding='utf-8').read()
a = "const BASE = self.location.href.replace(/[^/]*$/, '');"
b = "    ort.env.wasm.numThreads = 1;          // GitHub Pages cannot send the headers that threads need"
assert src.count(a) == 1 and src.count(b) == 1, 'worker 13 changed: update this script'
head = ("/* Label Check SPEED TEST copy of ocr-paddle/paddle-worker-13.js (turbo/index.html only; the app never loads it).\n"
        "   Two changes: the models come from ../ocr-paddle/, and ?t=N in this file's address sets the WebAssembly threads\n"
        "   (threads need the page headers that turbo/coi-sw.js adds). Made by tools/make_turbo_reader.py. */\n")
src = src.replace(a, "const BASE = new URL('../ocr-paddle/', self.location.href).href;\n"
                     "const TURBO_T = Math.max(1, Math.min(8, parseInt(new URL(self.location.href).searchParams.get('t'), 10) || 1));")
src = src.replace(b, "    ort.env.wasm.numThreads = TURBO_T;   // speed test: 1 = the app today")
c = "    ort.env.wasm.wasmPaths = BASE;"
assert src.count(c) == 1, 'worker 13 changed: update this script'
# turbo/ort/ = ../ocr-paddle/ through turbo/coi-sw.js: the threads' workers must load their script from inside turbo/
src = src.replace(c, "    ort.env.wasm.wasmPaths = self.crossOriginIsolated ? new URL('ort/', self.location.href).href : BASE;   // turbo/ort/ = ../ocr-paddle/ (coi-sw.js)")
open('turbo/reader-13t.js', 'w', encoding='utf-8', newline='\n').write(head + src)
print('turbo/reader-13t.js written')
