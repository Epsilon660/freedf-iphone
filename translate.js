/* Translate PDF: Mozilla's Bergamot engine runs in the app. Each language needs a one-time pack download
   (about 36 MB, checked against its SHA-256 sums), then translation works with no connection at all. */
"use strict";

const TR_NAMES = { en: "English", es: "Spanish", fr: "French", de: "German", it: "Italian", pt: "Portuguese", ru: "Russian", uk: "Ukrainian", pl: "Polish", nl: "Dutch", tr: "Turkish", zh: "Chinese", ja: "Japanese", ko: "Korean", ar: "Arabic" };
const TR_PACKS = { "en-es": "2026.1125.0", "en-fr": "2026.1125.0", "en-de": "2026.1125.0", "en-it": "2026.1125.0", "en-pt": "2026.1125.0", "en-ru": "2026.1125.0", "en-uk": "2026.1206.0", "en-pl": "2026.1125.0", "en-nl": "2026.1212.0", "en-tr": "2026.1125.0",
  "es-en": "2026.1125.0", "fr-en": "2026.1125.0", "de-en": "2026.1125.0", "it-en": "2026.1206.0", "pt-en": "2026.1206.0", "ru-en": "2026.1207.0", "zh-en": "2026.1207.0", "ja-en": "2026.1207.0", "ko-en": "2026.1210.0", "ar-en": "2026.1211.0" };
const TR_FROM = ["en", "es", "fr", "de", "it", "pt", "ru", "zh", "ja", "ko", "ar"];
const TR_TO = ["es", "fr", "de", "it", "pt", "ru", "uk", "pl", "nl", "tr", "en"];
const TR_CDNS = ["https://cdn.jsdelivr.net/npm/@langle/mt-{pair}@{v}/", "https://unpkg.com/@langle/mt-{pair}@{v}/"];
function trRoute(from, to) {
  if (from === to) return [];
  if (from === "en") return TR_PACKS["en-" + to] ? ["en-" + to] : null;
  if (to === "en") return TR_PACKS[from + "-en"] ? [from + "-en"] : null;
  return TR_PACKS[from + "-en"] && TR_PACKS["en-" + to] ? [from + "-en", "en-" + to] : null;
}

/* ---------- Language packs kept on the phone ---------- */
const TrPacks = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((ok, bad) => {
    const r = indexedDB.open("freedf-translate", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("packs");
    r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error || new Error("Storage unavailable"));
  }));
  const req = (mode, fn) => open().then(db => new Promise((ok, bad) => { const t = db.transaction("packs", mode); const r = fn(t.objectStore("packs")); t.oncomplete = () => ok(r && r.result); t.onerror = () => bad(t.error); t.onabort = () => bad(t.error || new Error("Storage full")); }));
  const hex = buf => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, "0")).join("");
  return {
    async has(pair) { try { return !!(await req("readonly", s => s.getKey(pair))); } catch (e) { return false; } },
    async get(pair) { return req("readonly", s => s.get(pair)); },
    async clear() { try { await req("readwrite", s => s.clear()); } catch (e) { /* nothing stored */ } },
    async download(pair, onProgress) {
      const v = TR_PACKS[pair];
      let base = null, manifest = null, lastErr = null;
      for (const tpl of TR_CDNS) {
        const b = tpl.replace("{pair}", pair).replace("{v}", v);
        try { const r = await fetch(b + "manifest.json", { cache: "no-store" }); if (!r.ok) throw new Error("HTTP " + r.status); manifest = await r.json(); base = b; break; } catch (e) { lastErr = e; }
      }
      if (!manifest) throw new Error("Couldn't download the " + pair + " language pack. Check your connection and try again. (" + niceError(lastErr) + ")");
      const total = Object.values(manifest.files).reduce((a, f) => a + f.size, 0);
      let got = 0;
      const rec = { manifest, files: {} };
      for (const [key, info] of Object.entries(manifest.files)) {
        const parts = [];
        for (const part of info.parts) {
          Busy.check();
          let buf = null;
          for (let attempt = 0; attempt < 3 && !buf; attempt++) {
            try {
              const r = await fetch(base + part.path);
              if (!r.ok) throw new Error("HTTP " + r.status);
              const b = await r.arrayBuffer();
              if (b.byteLength !== part.size) throw new Error("incomplete download");
              if (crypto.subtle && hex(await crypto.subtle.digest("SHA-256", b)) !== part.sha256) throw new Error("the download was corrupted");
              buf = b;
            } catch (e) { lastErr = e; if (attempt === 2) throw new Error("Language pack download failed: " + niceError(e)); await sleep(800); }
          }
          parts.push(buf);
          got += part.size;
          if (onProgress) onProgress(got / total);
        }
        rec.files[key] = new Blob(parts);
      }
      await req("readwrite", s => s.put(rec, pair));
      return rec;
    },
    size(pair) { return pair ? 37 : 0; }
  };
})();

/* ---------- The engine (runs in a background worker) ---------- */
const TrEngine = {
  w: null, id: 0, waits: {}, loaded: new Set(), ready: null,
  start() {
    if (this.ready) return this.ready;
    this.w = new Worker("translator-worker.js");
    this.w.onmessage = ({ data }) => { const p = this.waits[data.id]; if (!p) return; delete this.waits[data.id]; if (data.error) p.bad(new Error(data.error.message || "Translation engine error")); else p.ok(data.result); };
    this.w.onerror = e => { for (const k in this.waits) { this.waits[k].bad(new Error(e.message || "The translation engine stopped.")); delete this.waits[k]; } this.ready = null; this.loaded.clear(); };
    this.ready = this.call("initialize", [{ cacheSize: 0 }]).catch(e => { this.ready = null; this.w.terminate(); throw e; });
    return this.ready;
  },
  call(name, args, transfer) {
    return new Promise((ok, bad) => { const id = ++this.id; this.waits[id] = { ok, bad }; this.w.postMessage({ id, name, args }, transfer || []); });
  },
  async load(pair) {
    await this.start();
    if (this.loaded.has(pair)) return;
    const rec = await TrPacks.get(pair);
    if (!rec) throw new Error("The " + pair + " language pack isn't downloaded yet.");
    const [from, to] = pair.split("-");
    const f = rec.files;
    const buf = async k => f[k] ? await f[k].arrayBuffer() : null;
    const model = await buf("model"), shortlist = await buf("lex");
    const vocabs = f.vocab ? [await buf("vocab")] : [await buf("srcvocab"), await buf("trgvocab")];
    const config = {}; if (rec.manifest.gemmPrecision) config["gemm-precision"] = rec.manifest.gemmPrecision;
    await this.call("loadTranslationModel", [{ from, to }, { model, shortlist, vocabs, config }], [model, shortlist, ...vocabs].filter(Boolean));
    this.loaded.add(pair);
  },
  async translate(route, texts) {
    const models = route.map(p => { const [from, to] = p.split("-"); return { from, to }; });
    const res = await this.call("translate", [{ models, texts: texts.map(t => ({ text: t, html: false })) }]);
    return res.map(r => r.target.text);
  },
  stop() { if (this.w) this.w.terminate(); this.w = null; this.ready = null; this.loaded.clear(); }
};

/* ---------- Tool screens ---------- */
async function translateOptions(ctx) {
  const box = h("div");
  const status = h("div");
  const paint = async () => {
    const route = trRoute(ctx.opts.from, ctx.opts.to);
    status.innerHTML = "";
    if (!route) { status.append(note("That pair isn't available. Pick English on one side, or two languages that each pair with English.", "warn")); return; }
    if (!route.length) { status.append(note("Pick two different languages.", "warn")); return; }
    const missing = [];
    for (const p of route) if (!(await TrPacks.has(p))) missing.push(p);
    if (missing.length) status.append(note("First use downloads the " + missing.map(p => TR_NAMES[p.split("-")[0]] + " → " + TR_NAMES[p.split("-")[1]]).join(" and ") + " language pack (about " + missing.length * 37 + " MB) once. After that it translates with no connection.", "warn"));
    else status.append(note("Language pack ready. Translation works offline.", "ok"));
  };
  const langSel = (key, list, label) => optSelect(ctx, key, label, list.map(c => [c, TR_NAMES[c]]), paint);
  box.append(h("div", { class: "two" }, langSel("from", TR_FROM, "From"), langSel("to", TR_TO, "To")),
    optSeg(ctx, "layout", "Result", [["keep", "Keep layout"], ["clean", "Clean document"]]),
    h("p", { class: "hint" }, "Keep layout writes the translation over the original pages. Clean document gives you tidy pages of translated text."),
    status);
  paint();
  return box;
}
async function translateRun(ctx) {
  const f = ctx.files[0], o = ctx.opts;
  const route = trRoute(o.from, o.to);
  if (!route || !route.length) throw new Error("Pick two different languages that can be paired.");
  for (const p of route) {
    if (await TrPacks.has(p)) continue;
    Busy.text("Downloading the " + TR_NAMES[p.split("-")[0]] + " → " + TR_NAMES[p.split("-")[1]] + " pack…");
    Busy.sub("About 37 MB, once. Keep the app open.");
    await TrPacks.download(p, x => Busy.pct(x));
  }
  Busy.text("Starting the translator…"); Busy.sub(""); Busy.pct(null);
  for (const p of route) await TrEngine.load(p);
  Busy.text("Reading the PDF…");
  const pages = await docPages(f, { fonts: true, ocr: true, progress: (k, n, s) => { Busy.step(k, n); if (s) Busy.sub(s); } });
  const body = bodySize(pages);
  const all = [];
  pages.forEach(p => { p.blocks = toBlocks(p, body); p.blocks.forEach(b => all.push(b)); });
  if (!all.length) throw new Error("There's no text in this PDF to translate.");
  Busy.text("Translating…");
  const B = 12;
  for (let i = 0; i < all.length; i += B) {
    Busy.check();
    Busy.sub("Paragraph " + Math.min(i + B, all.length) + " of " + all.length); Busy.pct(i / all.length);
    const batch = all.slice(i, i + B);
    const out = await TrEngine.translate(route, batch.map(b => b.text.replace(BULLET_RE, "")));
    batch.forEach((b, j) => { const m = BULLET_RE.exec(b.text); b.tr = (m && b.kind === "li" ? m[0] : "") + out[j]; });
  }
  Busy.text("Building the PDF…"); Busy.sub(""); Busy.pct(null);
  const name = TR_NAMES[o.to];
  let doc;
  if (o.layout === "clean") {
    let html = "";
    pages.forEach((p, i) => {
      if (i) html += '<div style="page-break-before:always"></div>';
      let inList = false;
      for (const b of p.blocks) {
        const t = esc(b.tr);
        if (b.kind === "li") { if (!inList) { html += "<ul>"; inList = true; } html += "<li>" + t.replace(BULLET_RE, "") + "</li>"; continue; }
        if (inList) { html += "</ul>"; inList = false; }
        html += /^h[1-4]$/.test(b.kind) ? "<" + b.kind + ">" + t + "</" + b.kind + ">" : "<p>" + t + "</p>";
      }
      if (inList) html += "</ul>";
    });
    const r = await htmlToPdf(html, { size: [pages[0].w, pages[0].h], margin: [60, 60, 60, 60], base: clamp(body, 9, 13) });
    doc = r.doc;
  } else {
    doc = await libDoc(f);
    const pgs = doc.getPages();
    const fs = fontSet(doc);
    for (const p of pages) {
      Busy.check();
      const pg = pgs[p.n - 1];
      const cb = pdfBox(pg);
      if (pageRot(pg) !== 0) continue;
      const fw = new FlowWriter(doc, { size: [cb.x + cb.width, cb.y + cb.height], margin: [0, 0, 0, 0], lineH: 1.15 });
      for (const b of p.blocks) {
        const x0 = Math.min(...b.lines.map(L => L.x0)), x1 = Math.max(...b.lines.map(L => L.x1));
        const top = Math.min(...b.lines.map(L => L.top)), bottom = Math.max(...b.lines.map(L => L.bottom));
        const hh = bottom - top;
        // A block may grow to the right margin when nothing else sits beside it.
        const leftM = Math.min(...p.lines.map(L => L.x0));
        const beside = p.blocks.some(o => o !== b && Math.min(...o.lines.map(L => L.x0)) > x1 && Math.min(...o.lines.map(L => L.top)) < bottom && Math.max(...o.lines.map(L => L.bottom)) > top);
        const w = Math.max(20, x1 - x0 + 2, beside ? 0 : p.w - leftM - x0 - 2);
        pg.drawRectangle({ x: cb.x + x0 - 1.5, y: cb.y + cb.height - bottom - 1.5, width: x1 - x0 + 5, height: hh + 3, color: rgb(1, 1, 1) });
        let size = b.size, prep = null;
        for (let k = 0; k < 14; k++) {
          prep = await fw.prepare([{ type: "p", runs: [{ text: b.tr, st: { size, b: b.bold || /^h/.test(b.kind), i: b.italic, family: b.mono ? "mono" : "sans" } }], align: "left", spaceAfter: 0 }], w);
          if (prep.h <= hh * 1.18 + 2 || size <= 5) break;
          size *= 0.9;
        }
        prep.draw(pg, cb.x + x0, top - (b.size - size) * 0.15);
      }
    }
    await fs.get("sans");
  }
  doc.setTitle(baseName(f.name) + " (" + name + ")");
  const text = pages.map(p => p.blocks.map(b => b.tr).join("\n\n")).join("\n\n");
  return { outs: [pdfOut(outName(f, o.to, "pdf"), await savePdf(doc)), { name: outName(f, o.to, "txt"), mime: "text/plain", data: new TextEncoder().encode(text) }],
    summary: "Translated " + all.length + " paragraph" + (all.length === 1 ? "" : "s") + " into " + name + " on this device." + (pages.ocrUsed ? " Scanned pages were read with OCR first." : ""), copyText: text };
}
