/* FreeDF offline copy. Only this app's own caches are touched: other apps on the same github.io address keep theirs. */
const PREFIX = "freedf-";
const CACHE = PREFIX + "1_4-202612161625";
const FILES = ["./", "Caladea-Bold.ttf", "Caladea-BoldItalic.ttf", "Caladea-Italic.ttf", "Caladea-Regular.ttf", "Carlito-Bold.ttf", "Carlito-BoldItalic.ttf", "Carlito-Italic.ttf", "Carlito-Regular.ttf", "LiberationMono-Bold.ttf", "LiberationMono-Regular.ttf", "LiberationSans-Bold.ttf", "LiberationSans-BoldItalic.ttf", "LiberationSans-Italic.ttf", "LiberationSans-Regular.ttf", "LiberationSerif-Bold.ttf", "LiberationSerif-BoldItalic.ttf", "LiberationSerif-Italic.ttf", "LiberationSerif-Regular.ttf", "app.js", "apple-touch-icon.png", "bergamot-translator-worker.js", "bergamot-translator-worker.wasm", "core.js", "dancing-script.woff2", "diff.min.js", "editor.js", "eng.traineddata.gz", "flow.js", "fontkit.min.js", "guide.js", "icon-192.png", "icon-512.png", "index.html", "intel.js", "jszip.min.js", "mammoth.min.js", "manifest.webmanifest", "office.js", "pako.min.js", "pdf-lib.min.js", "pdf.min.js", "pdf.worker.min.js", "pdfutil.js", "pptxgen.min.js", "qpdf.js", "qpdf.wasm", "sortable.min.js", "srgb.icc", "tesseract-core-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js", "tesseract.min.js", "tools.js", "translate.js", "translator-worker.js", "worker.min.js", "xlsx.full.min.js"];
const FRESH = /\/(|index\.html|[a-z]+\.js|manifest\.webmanifest)$/;   // app files: newest when online

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
/* If the phone cleared part of the cache, quietly put the files back while online. */
async function heal() {
  try {
    const c = await caches.open(CACHE);
    for (const f of FILES) if (!(await c.match(f))) { try { await c.add(new Request(f, { cache: "reload" })); } catch (err) { return; } }
  } catch (err) { /* offline */ }
}
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const root = new URL("./", self.registration.scope).pathname;
  if (url.origin !== location.origin || !url.pathname.startsWith(root)) return;
  const nav = req.mode === "navigate";
  const key = nav ? "index.html" : url.pathname.slice(root.length) || "index.html";
  if (nav) e.waitUntil(heal());
  if (nav || FRESH.test(url.pathname)) {
    e.respondWith((async () => {
      try {
        const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 3500);
        const r = await fetch(nav ? new URL("index.html", self.registration.scope).href : req.url, { cache: "no-store", signal: ctl.signal });
        clearTimeout(t);
        if (!r.ok) throw new Error(String(r.status));
        (await caches.open(CACHE)).put(key, r.clone());
        return r;
      } catch (err) {
        return (await caches.match(key, { ignoreSearch: true })) || (await caches.match(req, { ignoreSearch: true })) || Response.error();
      }
    })());
    return;
  }
  e.respondWith(caches.match(key, { ignoreSearch: true }).then(hit => hit || caches.match(req, { ignoreSearch: true })).then(hit => hit || fetch(req)));
});
