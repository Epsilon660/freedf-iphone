/* PDF helpers: opening (with automatic unlocking), rendering, thumbnails, text lines, OCR, images. */
"use strict";

pdfjsLib.GlobalWorkerOptions.workerSrc = "pdf.worker.min.js";
const { PDFDocument, rgb, degrees, StandardFonts, PageSizes } = PDFLib;
const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792], legal: [612, 1008] };

/* ---------- Opening PDFs ---------- */
function bytesIndexOf(u8, pat, from) {
  const p0 = pat[0], n = pat.length;
  outer: for (let i = from || 0; i <= u8.length - n; i++) {
    if (u8[i] !== p0) continue;
    for (let j = 1; j < n; j++) if (u8[i + j] !== pat[j]) continue outer;
    return i;
  }
  return -1;
}
const ENC_PAT = Array.from("/Encrypt").map(c => c.charCodeAt(0));
function looksEncrypted(u8) { return bytesIndexOf(u8, ENC_PAT) >= 0; }
function isPdfBytes(u8) {
  const head = new TextDecoder("latin1").decode(u8.subarray(0, Math.min(1024, u8.length)));
  return head.indexOf("%PDF") >= 0;
}
/* Returns the PDF's bytes, unlocked when needed. A password is asked for only when the file truly needs one. */
async function plainPdf(f, opts) {
  opts = opts || {};
  if (f._plain) return f._plain;
  const raw = await readBytes(f);
  if (!isPdfBytes(raw)) throw new Error(f.name + " isn't a PDF file.");
  if (!looksEncrypted(raw)) { f._plain = raw; return raw; }
  let test = null;
  try { test = await PDFDocument.load(raw, { updateMetadata: false }); } catch (e) { test = null; }
  if (test) { f._plain = raw; return raw; }
  // Locked with an owner password only: opens without asking.
  let r = await qpdfRun(["--decrypt", "IN", "OUT"], raw);
  if ((r.rc === 0 || r.rc === 3) && r.bytes) { f._plain = r.bytes; f._wasLocked = "owner"; return r.bytes; }
  if (opts.noPrompt) throw Object.assign(new Error(f.name + " needs a password."), { needsPassword: true });
  let msg = "";
  const wasBusy = $("#busy").classList.contains("on");
  if (wasBusy) $("#busy").classList.remove("on");
  try {
    for (let tries = 0; tries < 5; tries++) {
      const pw = await promptSheet("Password needed", { message: f.name + " is password protected. Type its password to open it.", label: "Password", type: "password", ok: "Open", error: msg });
      if (pw == null) throw new CancelledError();
      r = await qpdfRun(["--password=" + pw, "--decrypt", "IN", "OUT"], raw);
      if ((r.rc === 0 || r.rc === 3) && r.bytes) { f._plain = r.bytes; f._wasLocked = "user"; f._password = pw; return r.bytes; }
      msg = /invalid password/i.test(r.err) || !r.err.trim() ? "That password didn't work. Try again." : "Couldn't open it: " + r.err.split("\n").filter(Boolean)[0];
    }
    throw new Error("Too many wrong passwords.");
  } finally { if (wasBusy) $("#busy").classList.add("on"); }
}
async function libDoc(f) {
  const bytes = await plainPdf(f);
  try { return await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false }); }
  catch (e) {
    // Damaged structure: let qpdf rebuild it, then try again.
    const r = await qpdfRun(["IN", "OUT"], bytes);
    if (r.bytes) { f._plain = r.bytes; return PDFDocument.load(r.bytes, { updateMetadata: false, throwOnInvalidObject: false }); }
    throw e;
  }
}
async function pjsDoc(f) {
  if (f._pjs) return f._pjs;
  const bytes = await plainPdf(f);
  f._pjs = pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false, useSystemFonts: true, verbosity: 0 }).promise;
  try { return await f._pjs; } catch (e) { f._pjs = null; throw e; }
}
async function pageCount(f) {
  if (f._pages) return f._pages;
  const d = await pjsDoc(f);
  f._pages = d.numPages;
  return f._pages;
}
async function savePdf(doc, opts) {
  return doc.save(Object.assign({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false }, opts || {}));
}

/* ---------- Rendering ---------- */
async function renderPage(page, scale, opts) {
  opts = opts || {};
  const vp = page.getViewport({ scale, rotation: opts.rotation != null ? (page.rotate + opts.rotation) % 360 : undefined });
  const c = opts.canvas || newCanvas(vp.width, vp.height);
  if (opts.canvas) { c.width = Math.round(vp.width); c.height = Math.round(vp.height); }
  const ctx = c.getContext("2d", { alpha: false });
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  const task = page.render({ canvasContext: ctx, viewport: vp, annotationMode: opts.forms ? pdfjsLib.AnnotationMode.ENABLE_STORAGE : pdfjsLib.AnnotationMode.ENABLE, intent: opts.print ? "print" : "display" });
  await task.promise;
  return c;
}
async function renderPageAt(doc, n, scale, opts) { const p = await doc.getPage(n); return renderPage(p, scale, opts); }
/* Scale that renders a page at a given width in CSS pixels times the screen density. */
function fitScale(page, cssW, maxDpr) {
  const vp = page.getViewport({ scale: 1 });
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr || 2);
  return (cssW * dpr) / vp.width;
}
const thumbCache = new WeakMap();
async function thumbOf(f, n, w) {
  w = w || 150;
  let m = thumbCache.get(f); if (!m) { m = {}; thumbCache.set(f, m); }
  const key = n + ":" + w;
  if (!m[key]) m[key] = (async () => {
    const d = await pjsDoc(f);
    const p = await d.getPage(n);
    const s = fitScale(p, w, 2);
    const c = await renderPage(p, s);
    p.cleanup();
    return c.toDataURL("image/jpeg", 0.8);
  })();
  return m[key];
}
/* Thumbnails are drawn one or two at a time so the phone stays responsive. */
const thumbQueue = { q: [], running: 0 };
function queueThumb(f, n, w, img) {
  thumbQueue.q.push({ f, n, w, img });
  pumpThumbs();
}
function pumpThumbs() {
  while (thumbQueue.running < 2 && thumbQueue.q.length) {
    const job = thumbQueue.q.shift();
    if (!job.img.isConnected && job.img._wasConnected) continue;
    thumbQueue.running++;
    thumbOf(job.f, job.n, job.w).then(src => { job.img.src = src; }).catch(() => { job.img.alt = "?"; })
      .finally(() => { thumbQueue.running--; pumpThumbs(); });
  }
}
function thumbImg(f, n, w) {
  const img = h("img", { alt: "", loading: "lazy" });
  queueThumb(f, n, w || 150, img);
  return img;
}

/* ---------- Text extraction ---------- */
/* Reads a page's text as lines with positions (top-left origin, points). */
async function pageLines(page, opts) {
  opts = opts || {};
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  let fontNames = {};
  if (opts.fonts) {
    try {
      await page.getOperatorList();
      for (const it of tc.items) {
        if (!it.fontName || fontNames[it.fontName] != null) continue;
        let nm = "";
        try { const fo = page.commonObjs.get(it.fontName); nm = (fo && (fo.name || fo.loadedName)) || ""; } catch (e) { nm = ""; }
        fontNames[it.fontName] = nm;
      }
    } catch (e) { fontNames = {}; }
  }
  const items = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue;
    const t = pdfjsLib.Util.transform(vp.transform, it.transform);
    const size = Math.hypot(t[2], t[3]) || Math.abs(t[3]) || 10;
    const vertical = Math.abs(t[1]) > Math.abs(t[0]) + 0.01;
    const fname = fontNames[it.fontName] || "";
    const fam = (tc.styles[it.fontName] && tc.styles[it.fontName].fontFamily) || "";
    items.push({
      str: it.str, x: t[4], y: t[5], size, w: Math.abs(it.width) * vp.scale, vertical,
      bold: /bold|black|heavy|semibold|demi/i.test(fname), italic: /italic|oblique/i.test(fname), mono: /mono|courier/i.test(fname + fam),
      font: fname
    });
  }
  const lines = groupLines(items.filter(i => !i.vertical));
  return { w: vp.width, h: vp.height, lines, items };
}
function groupLines(items) {
  items.sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const it of items) {
    let best = null;
    for (let k = lines.length - 1; k >= 0 && k >= lines.length - 4; k--) {
      const L = lines[k];
      if (Math.abs(L.y - it.y) < Math.max(L.size, it.size) * 0.45) { best = L; break; }
    }
    if (best) { best.items.push(it); best.size = Math.max(best.size, it.size); }
    else lines.push({ y: it.y, size: it.size, items: [it] });
  }
  for (const L of lines) {
    L.items.sort((a, b) => a.x - b.x);
    let text = "", prevEnd = null, sizes = [], boldN = 0, italN = 0, monoN = 0, total = 0;
    for (const it of L.items) {
      if (prevEnd != null) {
        const gap = it.x - prevEnd;
        if (gap > it.size * 0.18 && !/\s$/.test(text) && !/^\s/.test(it.str)) text += gap > it.size * 2.5 ? "\t" : " ";
      }
      text += it.str;
      prevEnd = it.x + it.w;
      sizes.push(it.size);
      const n = it.str.length; total += n;
      if (it.bold) boldN += n; if (it.italic) italN += n; if (it.mono) monoN += n;
    }
    // The line's size is the size most of its characters use, so bullets and symbols don't skew it.
    const bySize = {};
    for (const it of L.items) { const k = Math.round(it.size * 4) / 4; bySize[k] = (bySize[k] || 0) + it.str.replace(/\s/g, "").length; }
    let bestSize = sizes[0], bestN = -1;
    for (const k in bySize) if (bySize[k] > bestN) { bestN = bySize[k]; bestSize = +k; }
    L.text = text.replace(/ {2,}/g, " ").trim();
    L.size = bestSize;
    L.x0 = L.items[0].x;
    L.x1 = Math.max(...L.items.map(i => i.x + i.w));
    L.top = L.y - L.size * 0.85;
    L.bottom = L.y + L.size * 0.25;
    L.bold = boldN > total * 0.6; L.italic = italN > total * 0.6; L.mono = monoN > total * 0.6;
  }
  return lines.filter(L => L.text);
}
/* Most common text size, weighted by amount of text. */
function bodySize(pages) {
  const hist = {};
  for (const p of pages) for (const L of p.lines) { const k = Math.round(L.size * 2) / 2; hist[k] = (hist[k] || 0) + L.text.length; }
  let best = 11, bn = -1;
  for (const k in hist) if (hist[k] > bn) { bn = hist[k]; best = +k; }
  return best;
}
const BULLET_RE = /^([•●▪◦■‣⁃∙·\-–*]|\(?\d{1,3}[.)]|\(?[a-zA-Z][.)])\s+/;
/* Joins lines into headings, list items and paragraphs. */
function toBlocks(page, body) {
  const out = [];
  let cur = null;
  const lines = page.lines.slice().sort((a, b) => a.top - b.top || a.x0 - b.x0);
  // Typical distance between lines of body text, to tell a new paragraph from the next line.
  const pitches = [];
  for (let i = 1; i < lines.length; i++) { const a = lines[i - 1], b = lines[i]; if (Math.abs(a.size - b.size) < 0.5 && Math.abs(a.size - body) < 1.5) { const d = b.y - a.y; if (d > 0 && d < a.size * 3) pitches.push(d); } }
  pitches.sort((a, b) => a - b);
  const pitch = pitches.length ? pitches[Math.floor(pitches.length * 0.3)] : body * 1.25;
  const rightEdge = lines.length ? lines.map(L => L.x1).sort((a, b) => a - b)[Math.floor(lines.length * 0.85)] : 0;
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i], prev = lines[i - 1];
    const ratio = L.size / body;
    const isBullet = BULLET_RE.test(L.text);
    let kind = "p";
    if (ratio >= 1.18 && L.text.length < 160 && !isBullet) kind = ratio >= 1.6 ? "h1" : ratio >= 1.32 ? "h2" : "h3";
    else if (L.bold && L.text.length < 90 && !/[.,;:]$/.test(L.text) && (!lines[i + 1] || !lines[i + 1].bold || lines[i + 1].top - L.bottom > L.size * 0.6)) kind = "h4";
    if (isBullet && kind === "p") kind = "li";
    let join = false;
    if (cur && prev) {
      const gap = L.top - prev.bottom, step = L.y - prev.y;
      const sameSize = Math.abs(L.size - prev.size) < Math.max(0.8, prev.size * 0.12);
      const prevEnded = /[.!?:]["'\u201D\u2019)]?$/.test(prev.text) && prev.x1 < rightEdge - prev.size * 2.5;
      const tight = step <= Math.max(pitch * 1.18, prev.size * 1.05) && gap < prev.size * 0.9;
      if (cur.kind === "p" && kind === "p" && sameSize && tight && !prevEnded && L.x0 < prev.x0 + prev.size * 2.2 && L.x0 > prev.x0 - prev.size * 6) join = true;
      if (cur.kind === "li" && kind === "p" && sameSize && tight && !prevEnded && L.x0 > cur.x0 + 1) join = true;
      if (/^h/.test(cur.kind) && kind === cur.kind && sameSize && gap < prev.size * 0.35 && prev.x1 > rightEdge - prev.size * 4) join = true;
    }
    if (join) {
      const t = cur.text;
      cur.text = /[A-Za-z]-$/.test(t) && /^[a-z]/.test(L.text) ? t.slice(0, -1) + L.text : t + " " + L.text;
      cur.lines.push(L); cur.bottom = L.bottom;
      continue;
    }
    cur = { kind, text: L.text, size: L.size, bold: L.bold, italic: L.italic, mono: L.mono, x0: L.x0, top: L.top, bottom: L.bottom, lines: [L] };
    out.push(cur);
  }
  return out;
}
/* Text of every page. Pages without any text can be read with OCR. */
async function docPages(f, opts) {
  opts = opts || {};
  const d = await pjsDoc(f);
  const pages = [];
  const list = opts.pages || Array.from({ length: d.numPages }, (_, i) => i + 1);
  let ocrUsed = 0;
  for (let k = 0; k < list.length; k++) {
    Busy.check();
    if (opts.progress) opts.progress(k, list.length);
    const page = await d.getPage(list[k]);
    let P = await pageLines(page, { fonts: opts.fonts });
    if (opts.ocr && P.lines.length === 0) {
      if (opts.progress) opts.progress(k, list.length, "Reading page " + list[k] + " with OCR");
      P = await ocrPageLines(page);
      ocrUsed++;
    }
    P.n = list[k];
    pages.push(P);
    page.cleanup();
  }
  pages.ocrUsed = ocrUsed;
  return pages;
}
function pagesPlainText(pages) {
  const body = bodySize(pages);
  return pages.map(p => toBlocks(p, body).map(b => b.text).join("\n\n")).join("\n\n");
}

/* ---------- OCR (Tesseract, fully on the phone) ---------- */
function simdOK() { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch (e) { return false; } }
let ocrWorkerP = null, ocrProgress = null, ocrIdleT = 0;
async function ocrWorker() {
  clearTimeout(ocrIdleT);
  if (ocrWorkerP) return ocrWorkerP;
  ocrWorkerP = (async () => {
    await need("tesseract");
    let fail;
    const failed = new Promise((_, rej) => { fail = rej; setTimeout(() => rej(new Error("The text reader took too long to start.")), 120000); });
    const w = await Promise.race([failed, Tesseract.createWorker("eng", 1, {
      errorHandler: e => fail(e instanceof Error ? e : new Error(String(e))),
      workerPath: absURL("worker.min.js"),
      corePath: absURL(simdOK() ? "tesseract-core-simd-lstm.wasm.js" : "tesseract-core-lstm.wasm.js"),
      langPath: absURL("./").replace(/\/$/, ""), workerBlobURL: false, cacheMethod: "none", gzip: true,
      logger: m => { if (ocrProgress && m.status === "recognizing text") ocrProgress(m.progress); }
    })]);
    return w;
  })();
  try { return await ocrWorkerP; } catch (e) { ocrWorkerP = null; throw e; }
}
function ocrRelease() {
  clearTimeout(ocrIdleT);
  ocrIdleT = setTimeout(async () => { if (ocrWorkerP) { const p = ocrWorkerP; ocrWorkerP = null; try { (await p).terminate(); } catch (e) { /* gone */ } } }, 60000);
}
/* Reads a canvas; returns words with boxes in canvas pixels. */
async function ocrCanvas(canvas, onProgress) {
  const w = await ocrWorker();
  ocrProgress = onProgress || null;
  try {
    const r = await w.recognize(canvas, {}, { text: true, blocks: true });
    const words = [], lines = [];
    for (const b of r.data.blocks || []) for (const pa of b.paragraphs || []) for (const l of pa.lines || []) {
      const lw = [];
      for (const wd of l.words || []) {
        if (!wd.text || !wd.text.trim() || wd.confidence < 25) continue;
        const o = { text: wd.text, x0: wd.bbox.x0, y0: wd.bbox.y0, x1: wd.bbox.x1, y1: wd.bbox.y1, conf: wd.confidence };
        words.push(o); lw.push(o);
      }
      if (lw.length) lines.push({ words: lw, x0: l.bbox.x0, y0: l.bbox.y0, x1: l.bbox.x1, y1: l.bbox.y1, baseline: l.baseline });
    }
    return { words, lines, text: r.data.text || "" };
  } finally { ocrProgress = null; ocrRelease(); }
}
/* Makes a scanned page read like a text page: lines in points, top-left origin. */
async function ocrPageLines(page) {
  const vp1 = page.getViewport({ scale: 1 });
  const scale = clamp(2200 / Math.max(vp1.width, vp1.height), 1.5, 3.2);
  const c = await renderPage(page, scale);
  const res = await ocrCanvas(c);
  const k = 1 / scale;
  const items = [];
  for (const L of res.lines) for (const wd of L.words) {
    const hgt = (L.y1 - L.y0) * k;
    items.push({ str: wd.text, x: wd.x0 * k, y: wd.y1 * k, size: Math.max(4, hgt * 0.78), w: (wd.x1 - wd.x0) * k, bold: false, italic: false, mono: false, ocr: true, box: [wd.x0 * k, wd.y0 * k, wd.x1 * k, wd.y1 * k] });
  }
  c.width = c.height = 1;
  return { w: vp1.width, h: vp1.height, lines: groupLines(items), items, ocr: true };
}

/* ---------- Images into PDFs ---------- */
function jpegOrientation(u8) {
  if (u8[0] !== 0xFF || u8[1] !== 0xD8) return 1;
  let i = 2;
  while (i + 4 < u8.length) {
    if (u8[i] !== 0xFF) return 1;
    const mk = u8[i + 1], len = (u8[i + 2] << 8) | u8[i + 3];
    if (mk === 0xE1 && u8[i + 4] === 0x45 && u8[i + 5] === 0x78) {
      const t = i + 10, le = u8[t] === 0x49;
      const r16 = o => le ? u8[o] | (u8[o + 1] << 8) : (u8[o] << 8) | u8[o + 1];
      const r32 = o => le ? (u8[o] | (u8[o + 1] << 8) | (u8[o + 2] << 16) | (u8[o + 3] << 24)) >>> 0 : ((u8[o] << 24) | (u8[o + 1] << 16) | (u8[o + 2] << 8) | u8[o + 3]) >>> 0;
      const ifd = t + r32(t + 4), n = r16(ifd);
      for (let e = 0; e < n; e++) { const p = ifd + 2 + e * 12; if (r16(p) === 0x0112) return r16(p + 8) || 1; }
      return 1;
    }
    if (mk === 0xDA) return 1;
    i += 2 + len;
  }
  return 1;
}
/* Embeds a picture file; returns the PDF image. Photos keep their quality when they can be used as they are. */
async function embedImageFile(doc, f, opts) {
  opts = opts || {};
  const u8 = await readBytes(f);
  const isJpg = u8[0] === 0xFF && u8[1] === 0xD8, isPng = u8[0] === 0x89 && u8[1] === 0x50;
  if (isJpg && jpegOrientation(u8) === 1 && !opts.maxPx) { try { return await doc.embedJpg(u8); } catch (e) { /* re-encode below */ } }
  if (isPng && !opts.maxPx) { try { return await doc.embedPng(u8); } catch (e) { /* re-encode below */ } }
  const im = await fileToImage(f);
  let w = im.naturalWidth, hh = im.naturalHeight;
  const lim = opts.maxPx || 4000;
  const s = Math.min(1, lim / Math.max(w, hh));
  const c = newCanvas(w * s, hh * s);
  const ctx = c.getContext("2d");
  if (!isPng) { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.drawImage(im, 0, 0, c.width, c.height);
  if (isPng || /png|gif|webp/i.test(f.type)) { const b = await canvasBytes(c, "image/png"); return doc.embedPng(b); }
  return doc.embedJpg(await canvasBytes(c, "image/jpeg", 0.92));
}
async function embedCanvas(doc, c, type, q) {
  if (type === "png") return doc.embedPng(await canvasBytes(c, "image/png"));
  return doc.embedJpg(await canvasBytes(c, "image/jpeg", q == null ? 0.9 : q));
}

/* ---------- Saving a page as an image page (used by redaction and flattening) ---------- */
async function rasterPageInto(outDoc, page, dpi, drawExtra) {
  const vp1 = page.getViewport({ scale: 1 });
  const scale = safeScale(vp1.width, vp1.height, dpi / 72);
  const c = await renderPage(page, scale, { forms: true });
  if (drawExtra) drawExtra(c.getContext("2d"), scale, vp1);
  const img = await embedCanvas(outDoc, c, "jpeg", 0.9);
  const p = outDoc.addPage([vp1.width, vp1.height]);
  p.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
  c.width = c.height = 1;
  return p;
}
/* Adds invisible, searchable text over a page (OCR layers, rebuilt pages).
   Words are { text, x0, y0, x1, y1 } in page-view points from the top-left, as the page is shown. */
async function addInvisibleText(doc, page, words) {
  if (!words.length) return;
  const font = await fontSet(doc).get("sans");
  const ops = [];
  const { pushGraphicsState, popGraphicsState, beginText, endText, setFontAndSize, setTextRenderingMode, TextRenderingMode, setTextMatrix, showText } = PDFLib;
  const key = page.node.newFontDictionary(font.name, font.ref);
  const th = pageRot(page) * Math.PI / 180, cs = Math.cos(th), sn = Math.sin(th);
  ops.push(pushGraphicsState(), beginText(), setTextRenderingMode(TextRenderingMode.Invisible));
  for (const w of words) {
    const text = safeText(font, w.text);
    if (!text.trim()) continue;
    const hgt = Math.max(2, w.y1 - w.y0);
    const size = hgt * 0.92;
    const natural = font.widthOfTextAtSize(text, size) || 1;
    const sx = clamp((w.x1 - w.x0) / natural, 0.2, 5);
    const a = viewToPdf(page, w.x0, w.y1 - hgt * 0.18);
    ops.push(setFontAndSize(key, size), setTextMatrix(sx * cs, sx * sn, -sn, cs, a.x, a.y), showText(font.encodeText(text)));
  }
  ops.push(endText(), popGraphicsState());
  page.pushOperators(...ops);
}
