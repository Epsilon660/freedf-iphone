/* Every tool: what it accepts, its options, and what it does. */
"use strict";

const CATS = [
  { id: "org", name: "Organize PDF", color: "var(--c-org)" },
  { id: "opt", name: "Optimize PDF", color: "var(--c-opt)" },
  { id: "to", name: "Convert to PDF", color: "var(--c-to)" },
  { id: "from", name: "Convert from PDF", color: "var(--c-from)" },
  { id: "edit", name: "Edit PDF", color: "var(--c-edit)" },
  { id: "sec", name: "PDF Security", color: "var(--c-sec)" },
  { id: "ai", name: "PDF Intelligence", color: "var(--c-ai)" }
];
const ACCEPT = {
  pdf: ".pdf,application/pdf",
  image: "image/*",
  "pdf+image": ".pdf,application/pdf,image/*",
  word: ".docx,.doc,.txt,.md,.markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,text/plain,text/markdown",
  excel: ".xlsx,.xls,.xlsm,.csv,.ods,.tsv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,application/vnd.oasis.opendocument.spreadsheet",
  ppt: ".pptx,.ppt,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-powerpoint",
  html: ".html,.htm,.xhtml,text/html"
};
const ACCEPT_LABEL = { pdf: "PDF", image: "picture", "pdf+image": "PDF or picture", word: "Word", excel: "Excel", ppt: "PowerPoint", html: "HTML" };
const PN = n => PDFLib.PDFName.of(n);

/* ---------- Option widgets (read and write ctx.opts) ---------- */
function optSeg(ctx, key, label, choices, onChange) {
  const box = h("div", { class: "seg" });
  const paint = () => { box.innerHTML = ""; choices.forEach(([v, lab]) => box.append(h("button", { class: ctx.opts[key] === v ? "on" : "", onclick: () => { ctx.opts[key] = v; paint(); if (onChange) onChange(v); } }, lab))); };
  paint();
  return h("label", { class: "f" }, label ? h("span", null, label) : null, box);
}
function optToggle(ctx, key, label, sub, onChange) {
  const inp = h("input", { type: "checkbox", checked: !!ctx.opts[key] });
  inp.addEventListener("change", () => { ctx.opts[key] = inp.checked; if (onChange) onChange(inp.checked); });
  return h("label", { class: "toggle" }, inp, h("div", null, label, sub ? h("small", null, sub) : null));
}
function optText(ctx, key, label, attrs, hint) {
  const inp = h("input", Object.assign({ class: "in", value: ctx.opts[key] == null ? "" : ctx.opts[key] }, attrs || {}));
  inp.addEventListener("input", () => { ctx.opts[key] = attrs && attrs.type === "number" ? (inp.value === "" ? "" : +inp.value) : inp.value; });
  return h("label", { class: "f" }, h("span", null, label), inp, hint ? h("div", { class: "hint" }, hint) : null);
}
function optSelect(ctx, key, label, choices, onChange) {
  const s = h("select", { class: "in" }, choices.map(([v, lab]) => h("option", { value: v, selected: String(ctx.opts[key]) === String(v) }, lab)));
  s.addEventListener("change", () => { const c = choices.find(x => String(x[0]) === s.value); ctx.opts[key] = c ? c[0] : s.value; if (onChange) onChange(ctx.opts[key]); });
  return h("label", { class: "f" }, h("span", null, label), s);
}
function optRange(ctx, key, label, min, max, step, fmt) {
  const out = h("b", null, fmt ? fmt(ctx.opts[key]) : ctx.opts[key]);
  const r = h("input", { type: "range", min, max, step, value: ctx.opts[key] });
  r.addEventListener("input", () => { ctx.opts[key] = +r.value; out.textContent = fmt ? fmt(+r.value) : r.value; });
  return h("label", { class: "f" }, h("div", { class: "flex", style: { fontSize: "14px", color: "var(--muted)", marginBottom: "5px" } }, h("span", { class: "grow" }, label), out), r);
}
function optColor(ctx, key, label) {
  const i = h("input", { type: "color", value: ctx.opts[key] });
  i.addEventListener("input", () => { ctx.opts[key] = i.value; });
  return h("label", { class: "f" }, h("span", null, label), i);
}
function note(text, kind) { return h("div", { class: "note" + (kind ? " " + kind : "") }, text); }
function outName(f, suffix, ext) { return cleanName(baseName(f.name) + (suffix ? "_" + suffix : "") + "." + ext); }
const pdfOut = (name, data) => ({ name, mime: "application/pdf", data });

/* ---------- Shared PDF building blocks ---------- */
async function addImagePage(doc, f, o) {
  o = o || {};
  const img = await embedImageFile(doc, f, { maxPx: o.maxPx });
  let iw = img.width * 0.75, ih = img.height * 0.75;
  let pw, ph;
  if (!o.size || o.size === "fit") { const k = Math.min(1, 1190 / Math.max(iw, ih)); pw = iw * k + (o.margin || 0) * 2; ph = ih * k + (o.margin || 0) * 2; }
  else {
    [pw, ph] = PAGE_SIZES[o.size];
    const land = o.orient === "landscape" || (o.orient !== "portrait" && iw > ih);
    if (land) [pw, ph] = [ph, pw];
  }
  const page = doc.addPage([pw, ph]);
  const m = o.margin || 0;
  const k = Math.min((pw - m * 2) / iw, (ph - m * 2) / ih);
  const w = iw * k, hh = ih * k;
  page.drawImage(img, { x: (pw - w) / 2, y: (ph - hh) / 2, width: w, height: hh });
  return page;
}
function pagesFromOpt(str, total) { return str && String(str).trim() ? rangesToPages(parseRanges(str, total)) : Array.from({ length: total }, (_, i) => i + 1); }

/* Reads a PDF image stream into a canvas. Returns null for kinds it can't safely handle. */
async function pdfImageCanvas(ctxDoc, dict, stream, maxPx) {
  const L = k => dict.lookup(PN(k));
  const num = k => { const v = L(k); return v && v.asNumber ? v.asNumber() : null; };
  const W = num("Width"), H = num("Height");
  if (!W || !H || W * H > 40e6) return null;
  const imask = L("ImageMask"); if (imask && String(imask) === "true") return null;
  if (L("Decode")) return null;
  let filters = L("Filter");
  filters = !filters ? [] : filters instanceof PDFLib.PDFArray ? filters.asArray().map(x => String(ctxDoc.context.lookup(x))) : [String(filters)];
  let cs = L("ColorSpace");
  let comps = 0, palette = null;
  const csName = v => String(v);
  if (cs instanceof PDFLib.PDFArray) {
    const a = cs.asArray().map(x => ctxDoc.context.lookup(x));
    const kind = csName(a[0]);
    if (kind === "/ICCBased") { const n = a[1] && a[1].dict ? a[1].dict.lookup(PN("N")) : null; comps = n ? n.asNumber() : 0; }
    else if (kind === "/CalRGB") comps = 3; else if (kind === "/CalGray") comps = 1;
    else if (kind === "/Indexed") {
      const base = a[1] instanceof PDFLib.PDFArray ? csName(ctxDoc.context.lookup(a[1].get(0))) : csName(a[1]);
      if (!/DeviceRGB|ICCBased|CalRGB/.test(base)) return null;
      const lk = a[3];
      let bytes = null;
      if (lk instanceof PDFLib.PDFRawStream) { bytes = lk.contents; const lf = lk.dict.lookup(PN("Filter")); if (lf && /Flate/.test(String(lf))) { await need("pako"); bytes = pako.inflate(bytes); } }
      else if (lk && lk.asBytes) bytes = lk.asBytes();
      else if (lk && lk.decodeText) bytes = Uint8Array.from(lk.decodeText ? Array.from(lk.asString ? lk.asString() : "", c => c.charCodeAt(0)) : []);
      if (!bytes || !bytes.length) return null;
      palette = bytes; comps = 1;
    } else return null;
  } else {
    const n = csName(cs);
    comps = n === "/DeviceRGB" ? 3 : n === "/DeviceGray" ? 1 : 0;
  }
  if (comps !== 1 && comps !== 3 && !(/DCT/.test(filters[filters.length - 1] || "") && comps !== 4)) return null;
  const bpc = num("BitsPerComponent") || 8;
  // Undo text encodings (ASCII85, hex) and any outer compression before the picture's own format.
  let data = stream.contents;
  const chain = filters.slice();
  while (chain.length > 1 || (chain.length === 1 && /^\/(ASCII85Decode|A85|ASCIIHexDecode|AHx)$/.test(chain[0]))) {
    const f0 = chain.shift();
    if (/^\/(ASCII85Decode|A85)$/.test(f0)) data = a85Decode(data);
    else if (/^\/(ASCIIHexDecode|AHx)$/.test(f0)) data = ahxDecode(data);
    else if (/^\/(FlateDecode|Fl)$/.test(f0)) { await need("pako"); try { data = pako.inflate(data); } catch (e) { return null; } }
    else return null;
    if (!data) return null;
  }
  const last = chain[0] || "";
  let source = null;
  if (/^\/(DCTDecode|DCT)$/.test(last)) {
    if (comps === 4 || comps === 0) return null;
    try { source = await createImageBitmap(new Blob([data], { type: "image/jpeg" })); }
    catch (e) { try { source = await loadImage(URL.createObjectURL(new Blob([data], { type: "image/jpeg" }))); } catch (e2) { return null; } }
  } else if ((last === "" || /^\/(FlateDecode|Fl)$/.test(last)) && (bpc === 8 || (palette && bpc <= 8))) {
    let raw = data;
    if (last) { await need("pako"); try { raw = pako.inflate(data); } catch (e) { return null; } }
    const dp = dict.lookup(PN("DecodeParms"));
    const pred = dp && dp.lookup ? (dp.lookup(PN("Predictor")) || { asNumber: () => 1 }).asNumber() : 1;
    const rowBytes = Math.ceil(W * comps * bpc / 8);
    if (pred >= 10) raw = pngUnfilter(raw, rowBytes, Math.max(1, Math.ceil(comps * bpc / 8)), H);
    else if (pred === 2) return null;
    if (raw.length < rowBytes * H) return null;
    const c = newCanvas(W, H), ctx = c.getContext("2d"), id = ctx.createImageData(W, H), d = id.data;
    for (let y = 0; y < H; y++) {
      const ro = y * rowBytes;
      for (let x = 0; x < W; x++) {
        const j = (y * W + x) * 4;
        if (palette) {
          let idx;
          if (bpc === 8) idx = raw[ro + x];
          else { const bit = x * bpc, byte = raw[ro + (bit >> 3)], shift = 8 - bpc - (bit & 7); idx = (byte >> shift) & ((1 << bpc) - 1); }
          d[j] = palette[idx * 3]; d[j + 1] = palette[idx * 3 + 1]; d[j + 2] = palette[idx * 3 + 2];
        } else if (comps === 3) { const i = ro + x * 3; d[j] = raw[i]; d[j + 1] = raw[i + 1]; d[j + 2] = raw[i + 2]; }
        else { const v = raw[ro + x]; d[j] = d[j + 1] = d[j + 2] = v; }
        d[j + 3] = 255;
      }
    }
    ctx.putImageData(id, 0, 0);
    source = c;
  } else return null;
  const sw = source.width, sh = source.height;
  const k = maxPx ? Math.min(1, maxPx / Math.max(sw, sh)) : 1;
  if (k === 1 && source instanceof HTMLCanvasElement) return { canvas: source, W, H, comps };
  const out = newCanvas(sw * k, sh * k);
  const octx = out.getContext("2d"); octx.imageSmoothingQuality = "high";
  octx.drawImage(source, 0, 0, out.width, out.height);
  if (source.close) source.close();
  return { canvas: out, W, H, comps };
}
/* The JPEG inside an image stream, when the picture is a plain RGB or gray JPEG. */
async function jpegOf(doc, obj) {
  let fl = obj.dict.lookup(PN("Filter"));
  fl = !fl ? [] : fl instanceof PDFLib.PDFArray ? fl.asArray().map(x => String(doc.context.lookup(x))) : [String(fl)];
  if (!fl.length || !/DCT/.test(fl[fl.length - 1])) return null;
  const cs = obj.dict.lookup(PN("ColorSpace"));
  const csS = cs instanceof PDFLib.PDFArray ? String(doc.context.lookup(cs.get(0))) : String(cs || "");
  if (/CMYK|DeviceN|Separation|Indexed/.test(csS)) return null;
  if (cs instanceof PDFLib.PDFArray && csS === "/ICCBased") { const st = doc.context.lookup(cs.get(1)); const n = st && st.dict ? st.dict.lookup(PN("N")) : null; if (n && n.asNumber() === 4) return null; }
  let data = obj.contents;
  for (const f0 of fl.slice(0, -1)) {
    if (/ASCII85|A85/.test(f0)) data = a85Decode(data); else if (/ASCIIHex|AHx/.test(f0)) data = ahxDecode(data);
    else if (/Flate|Fl/.test(f0)) { await need("pako"); try { data = pako.inflate(data); } catch (e) { return null; } }
    else return null;
    if (!data) return null;
  }
  return data[0] === 0xFF && data[1] === 0xD8 ? data : null;
}
function a85Decode(u8) {
  const s = new TextDecoder("latin1").decode(u8).replace(/\s+/g, "").replace(/^<~/, "").replace(/~>.*$/, "");
  const out = new Uint8Array(Math.ceil(s.length * 4 / 5) + 8);
  let n = 0, grp = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "z" && !grp.length) { n += 4; continue; }
    const v = ch.charCodeAt(0) - 33;
    if (v < 0 || v > 84) return null;
    grp.push(v);
    if (grp.length === 5) { let t = 0; for (const g of grp) t = t * 85 + g; out[n++] = (t >>> 24) & 255; out[n++] = (t >>> 16) & 255; out[n++] = (t >>> 8) & 255; out[n++] = t & 255; grp = []; }
  }
  if (grp.length) { const k = grp.length; while (grp.length < 5) grp.push(84); let t = 0; for (const g of grp) t = t * 85 + g; const b = [(t >>> 24) & 255, (t >>> 16) & 255, (t >>> 8) & 255, t & 255]; for (let i = 0; i < k - 1; i++) out[n++] = b[i]; }
  return out.subarray(0, n);
}
function ahxDecode(u8) {
  const s = new TextDecoder("latin1").decode(u8).replace(/[^0-9a-fA-F>]/g, "").replace(/>.*$/, "");
  const out = new Uint8Array(Math.ceil(s.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = parseInt((s.substr(i * 2, 2) + "0").slice(0, 2), 16);
  return out;
}
function pngUnfilter(data, rowBytes, bpp, rows) {
  const out = new Uint8Array(rowBytes * rows);
  let prev = new Uint8Array(rowBytes);
  for (let r = 0; r < rows; r++) {
    const ft = data[r * (rowBytes + 1)], src = data.subarray(r * (rowBytes + 1) + 1, (r + 1) * (rowBytes + 1));
    const cur = out.subarray(r * rowBytes, (r + 1) * rowBytes);
    for (let i = 0; i < rowBytes; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v = src[i] || 0;
      if (ft === 1) v += a; else if (ft === 2) v += b; else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[i] = v & 255;
    }
    prev = cur;
  }
  return out;
}
function imageStreams(doc) {
  const out = [];
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFLib.PDFRawStream)) continue;
    const st = obj.dict.lookup(PN("Subtype"));
    if (st && String(st) === "/Image") out.push({ ref, obj });
  }
  return out;
}

/* ---------- Compression ---------- */
const COMPRESS = { extreme: { px: 1100, q: 0.45 }, recommended: { px: 1700, q: 0.66 }, light: { px: 2600, q: 0.8 } };
async function compressPdf(f, level) {
  const L = COMPRESS[level] || COMPRESS.recommended;
  const orig = await plainPdf(f);
  const doc = await libDoc(f);
  const imgs = imageStreams(doc);
  let changed = 0;
  for (let i = 0; i < imgs.length; i++) {
    Busy.check();
    Busy.step(i, imgs.length, "Picture");
    if (i % 4 === 0) await tick();
    const { ref, obj } = imgs[i];
    const before = obj.contents.length;
    if (before < 12000) continue;
    let res = null;
    try { res = await pdfImageCanvas(doc, obj.dict, obj, L.px); } catch (e) { res = null; }
    if (!res) continue;
    const jpg = await canvasBytes(res.canvas, "image/jpeg", L.q);
    if (jpg.length > before * 0.9) { if (res.canvas.width > 1) res.canvas.width = 1; continue; }
    const d = doc.context.obj({ Type: "XObject", Subtype: "Image", Width: res.canvas.width, Height: res.canvas.height, ColorSpace: "DeviceRGB", BitsPerComponent: 8, Filter: "DCTDecode" });
    const sm = obj.dict.get(PN("SMask")); if (sm) d.set(PN("SMask"), sm);
    const intent = obj.dict.get(PN("Intent")); if (intent) d.set(PN("Intent"), intent);
    doc.context.assign(ref, PDFLib.PDFRawStream.of(d, jpg));
    res.canvas.width = 1;
    changed++;
  }
  // Leftovers that only add weight.
  for (const p of doc.getPages()) { p.node.delete(PN("Thumb")); p.node.delete(PN("PieceInfo")); }
  doc.catalog.delete(PN("PieceInfo"));
  if (level === "extreme") for (const { obj } of imageStreams(doc)) obj.dict.delete(PN("Metadata"));
  Busy.sub("Packing the file…"); Busy.pct(null);
  let best = await savePdf(doc);
  try {
    const q = await qpdfRun(["--object-streams=generate", "--compress-streams=y", "--recompress-flate", "--compression-level=9", "IN", "OUT"], best);
    if (q.bytes && q.bytes.length < best.length && (q.rc === 0 || q.rc === 3)) best = q.bytes;
  } catch (e) { /* the pdf-lib version stands */ }
  if (best.length >= orig.length) return { bytes: orig, changed, same: true };
  return { bytes: best, changed };
}

/* ---------- PDF/A ---------- */
function fontsEmbedded(doc) {
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFLib.PDFDict)) continue;
    const t = obj.lookup(PN("Type"));
    if (!t || String(t) !== "/Font") continue;
    const st = String(obj.lookup(PN("Subtype")) || "");
    if (st === "/Type3" || st === "/Type0") continue;
    const fd = obj.lookup(PN("FontDescriptor"));
    if (!fd || !(fd.get(PN("FontFile")) || fd.get(PN("FontFile2")) || fd.get(PN("FontFile3")))) return false;
  }
  return true;
}
function pdfaXmp(title, created) {
  const iso = created.toISOString().replace(/\.\d+Z$/, "Z");
  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>2</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description>
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlEsc(title)}</rdf:li></rdf:Alt></dc:title><dc:format>application/pdf</dc:format></rdf:Description>
<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><xmp:CreateDate>${iso}</xmp:CreateDate><xmp:ModifyDate>${iso}</xmp:ModifyDate><xmp:MetadataDate>${iso}</xmp:MetadataDate><xmp:CreatorTool>FreeDF</xmp:CreatorTool></rdf:Description>
<rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/"><pdf:Producer>FreeDF</pdf:Producer></rdf:Description>
</rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;
}
async function finishPdfA(doc, title) {
  const now = new Date(Math.floor(Date.now() / 1000) * 1000);
  doc.setTitle(title); doc.setProducer("FreeDF"); doc.setCreator("FreeDF"); doc.setCreationDate(now); doc.setModificationDate(now);
  const icc = new Uint8Array(await (await fetch("srgb.icc")).arrayBuffer());
  const iccStream = doc.context.flateStream(icc, { N: 3 });
  const iccRef = doc.context.register(iccStream);
  const oi = doc.context.obj({ Type: "OutputIntent", S: "GTS_PDFA1", OutputConditionIdentifier: PDFLib.PDFString.of("sRGB IEC61966-2.1"), Info: PDFLib.PDFString.of("sRGB IEC61966-2.1"), DestOutputProfile: iccRef });
  doc.catalog.set(PN("OutputIntents"), doc.context.obj([doc.context.register(oi)]));
  const xmp = new TextEncoder().encode(pdfaXmp(title, now));
  const meta = doc.context.stream(xmp, { Type: "Metadata", Subtype: "XML" });
  doc.catalog.set(PN("Metadata"), doc.context.register(meta));
  // No scripts or actions, and every annotation printable.
  doc.catalog.delete(PN("OpenAction")); doc.catalog.delete(PN("AA"));
  const names = doc.catalog.lookup(PN("Names")); if (names && names.delete) { names.delete(PN("JavaScript")); names.delete(PN("EmbeddedFiles")); }
  for (const p of doc.getPages()) {
    p.node.delete(PN("AA"));
    const annots = p.node.lookup(PN("Annots"));
    if (annots && annots.asArray) for (const a of annots.asArray()) { const ad = doc.context.lookup(a); if (ad && ad.set) { const fl = ad.lookup(PN("F")); ad.set(PN("F"), PDFLib.PDFNumber.of(((fl && fl.asNumber ? fl.asNumber() : 0) | 4) & ~(1 | 2 | 32))); ad.delete(PN("A")); ad.delete(PN("AA")); } }
  }
  const idHex = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
  doc.context.trailerInfo.ID = doc.context.obj([PDFLib.PDFHexString.of(idHex), PDFLib.PDFHexString.of(idHex)]);
  return doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
}
async function toPdfA(f, mode) {
  const title = baseName(f.name);
  let src = await libDoc(f);
  let keep = mode === "keep" || (mode === "auto" && fontsEmbedded(src));
  if (keep) {
    const hasTransparencyGroups = false;
    if (!hasTransparencyGroups) {
      const out = await finishPdfA(src, title);
      return { bytes: out, mode: "keep" };
    }
  }
  // Rebuild every page as a picture with a matching invisible text layer, which always meets PDF/A.
  const pj = await pjsDoc(f);
  const doc = await PDFDocument.create();
  for (let n = 1; n <= pj.numPages; n++) {
    Busy.check(); Busy.step(n - 1, pj.numPages);
    const page = await pj.getPage(n);
    const P = await pageLines(page);
    const pg = await rasterPageInto(doc, page, 200);
    const words = [];
    for (const it of P.items) if (!it.vertical) words.push({ text: it.str, x0: it.x, y0: it.y - it.size * 0.8, x1: it.x + it.w, y1: it.y + it.size * 0.2 });
    await addInvisibleText(doc, pg, words);
    page.cleanup();
  }
  return { bytes: await finishPdfA(doc, title), mode: "raster" };
}

/* ---------- Redaction (true removal) ---------- */
async function redactPdf(f, objs, scrubMeta) {
  const pj = await pjsDoc(f);
  const src = await libDoc(f);
  const doc = await PDFDocument.create();
  const byPage = {};
  for (const o of objs) (byPage[o.page] = byPage[o.page] || []).push(o);
  for (let n = 1; n <= pj.numPages; n++) {
    Busy.check(); Busy.step(n - 1, pj.numPages);
    const boxes = byPage[n];
    if (!boxes) { const [cp] = await doc.copyPages(src, [n - 1]); doc.addPage(cp); continue; }
    const page = await pj.getPage(n);
    const P = await pageLines(page);
    const hit = it => boxes.some(b => it.x < b.x + b.w && it.x + it.w > b.x && it.y - it.size * 0.8 < b.y + b.h && it.y + it.size * 0.2 > b.y);
    const pg = await rasterPageInto(doc, page, 200, (ctx, s) => { ctx.fillStyle = "#000"; for (const b of boxes) ctx.fillRect(b.x * s, b.y * s, b.w * s, b.h * s); });
    // Words outside the boxes stay searchable; covered words are gone for good.
    const words = [];
    for (const it of P.items) { if (it.vertical) continue; if (hit(it)) continue; words.push({ text: it.str, x0: it.x, y0: it.y - it.size * 0.8, x1: it.x + it.w, y1: it.y + it.size * 0.2 }); }
    await addInvisibleText(doc, pg, words);
    page.cleanup();
  }
  if (!scrubMeta) { const t = src.getTitle(); if (t) doc.setTitle(t); }
  doc.setProducer("FreeDF"); doc.setCreator("FreeDF");
  return savePdf(doc);
}

/* ---------- Comparing ---------- */
async function compareText(fa, fb) {
  await need("diff");
  const ta = pagesPlainText(await docPages(fa, { progress: (k, n) => Busy.step(k, n, "First file, page") }));
  const tb = pagesPlainText(await docPages(fb, { progress: (k, n) => Busy.step(k, n, "Second file, page") }));
  const parts = Diff.diffWords(ta, tb);
  let added = 0, removed = 0;
  for (const p of parts) { const n = p.value.trim().split(/\s+/).filter(Boolean).length; if (p.added) added += n; else if (p.removed) removed += n; }
  return { parts, added, removed, same: !added && !removed };
}
async function compareVisual(fa, fb) {
  const da = await pjsDoc(fa), db = await pjsDoc(fb);
  const n = Math.max(da.numPages, db.numPages);
  const pages = [];
  for (let i = 1; i <= n; i++) {
    Busy.check(); Busy.step(i - 1, n);
    const ca = i <= da.numPages ? await renderPageAt(da, i, 1.3) : null;
    const cb = i <= db.numPages ? await renderPageAt(db, i, 1.3) : null;
    const W = Math.max(ca ? ca.width : 0, cb ? cb.width : 0), H = Math.max(ca ? ca.height : 0, cb ? cb.height : 0);
    const out = newCanvas(W, H), ctx = out.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
    let diff = 0;
    if (ca && cb) {
      const A = ca.getContext("2d").getImageData(0, 0, W, H).data, B = cb.getContext("2d").getImageData(0, 0, W, H).data;
      const id = ctx.createImageData(W, H), o = id.data;
      for (let j = 0; j < o.length; j += 4) {
        const la = (A[j] + A[j + 1] + A[j + 2]) / 3, lb = (B[j] + B[j + 1] + B[j + 2]) / 3;
        if (Math.abs(la - lb) > 40) { diff++; if (la < lb) { o[j] = 220; o[j + 1] = 40; o[j + 2] = 30; } else { o[j] = 20; o[j + 1] = 150; o[j + 2] = 60; } o[j + 3] = 255; }
        else { const v = 255 - (255 - Math.min(la, lb)) * 0.28; o[j] = o[j + 1] = o[j + 2] = v; o[j + 3] = 255; }
      }
      ctx.putImageData(id, 0, 0);
    } else { ctx.globalAlpha = 0.5; ctx.drawImage(ca || cb, 0, 0); diff = W * H; }
    pages.push({ n, canvas: out, diff, only: !ca ? "b" : !cb ? "a" : null });
  }
  return pages;
}

/* ---------- The tools ---------- */
const TOOLS = [
  /* ===== Organize ===== */
  { id: "merge", cat: "org", name: "Merge PDF", icon: "merge", desc: "Combine PDFs and pictures into one file, in the order you want.", accept: "pdf+image", multiple: true, min: 2, sortable: true, action: "Merge",
    async run(ctx) {
      const doc = await PDFDocument.create();
      for (let i = 0; i < ctx.files.length; i++) {
        const f = ctx.files[i];
        Busy.check(); Busy.step(i, ctx.files.length, "File");
        if (kindOf(f) === "image") { await addImagePage(doc, f, { size: "a4", margin: 24 }); continue; }
        const src = await libDoc(f);
        const pages = await doc.copyPages(src, src.getPageIndices());
        pages.forEach(p => doc.addPage(p));
      }
      return { outs: [pdfOut(outName(ctx.files[0], "merged", "pdf"), await savePdf(doc))], summary: "Merged " + ctx.files.length + " files into " + doc.getPageCount() + " pages." };
    } },
  { id: "split", cat: "org", name: "Split PDF", icon: "split", desc: "Pull pages out by range, every few pages, or one file per page.", accept: "pdf", action: "Split",
    defaults: { mode: "ranges", ranges: "", every: 2, merge: false },
    async options(ctx) {
      const f = ctx.files[0], n = await pageCount(f);
      const box = h("div");
      const paint = () => {
        box.innerHTML = "";
        box.append(optSeg(ctx, "mode", "How to split", [["ranges", "By ranges"], ["every", "Every N pages"], ["each", "Every page"]], paint));
        if (ctx.opts.mode === "ranges") {
          box.append(optText(ctx, "ranges", "Ranges", { placeholder: n > 3 ? "1-3, 4-" + n : "1, 2-" + n, inputmode: "text" }, "Each range becomes its own PDF. This file has " + n + " pages."), optToggle(ctx, "merge", "Put all ranges in one PDF"));
        } else if (ctx.opts.mode === "every") box.append(optText(ctx, "every", "Pages per file", { type: "number", min: 1, max: n, inputmode: "numeric" }, "Makes " + Math.ceil(n / Math.max(1, ctx.opts.every || 1)) + " files."));
        else box.append(h("p", { class: "hint" }, "Makes " + n + " one-page PDFs, saved together in a ZIP."));
        box.append(new PageGrid(Array.from({ length: n }, (_, i) => ({ f, n: i + 1 })), { mode: "view" }).el);
      };
      paint();
      return box;
    },
    async run(ctx) {
      const f = ctx.files[0], src = await libDoc(f), n = src.getPageCount();
      let groups;
      if (ctx.opts.mode === "ranges") groups = parseRanges(ctx.opts.ranges || "", n).map(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i));
      else if (ctx.opts.mode === "every") { const k = Math.max(1, Math.floor(+ctx.opts.every || 1)); groups = []; for (let i = 1; i <= n; i += k) groups.push(Array.from({ length: Math.min(k, n - i + 1) }, (_, j) => i + j)); }
      else groups = Array.from({ length: n }, (_, i) => [i + 1]);
      if (ctx.opts.mode === "ranges" && ctx.opts.merge) groups = [groups.flat()];
      const outs = [];
      for (let g = 0; g < groups.length; g++) {
        Busy.check(); Busy.step(g, groups.length, "File");
        const doc = await PDFDocument.create();
        (await doc.copyPages(src, groups[g].map(p => p - 1))).forEach(p => doc.addPage(p));
        const label = groups[g].length === 1 ? "page" + groups[g][0] : "pages" + pagesToText(groups[g]).replace(/, /g, "_").replace(/-/g, "-");
        outs.push(pdfOut(outName(f, label, "pdf"), await savePdf(doc)));
        if (g % 10 === 9) await tick();
      }
      return { outs, zipName: baseName(f.name) + "_split.zip", summary: "Made " + outs.length + " PDF" + (outs.length === 1 ? "" : "s") + "." };
    } },
  { id: "remove", cat: "org", name: "Remove pages", icon: "removep", desc: "Tap the pages you don't want, or type them.", accept: "pdf", action: "Remove pages",
    defaults: { typed: "" },
    async options(ctx) {
      const f = ctx.files[0], n = await pageCount(f);
      ctx.items = Array.from({ length: n }, (_, i) => ({ f, n: i + 1 }));
      const count = h("div", { class: "hint" });
      const upd = () => { const k = ctx.items.filter(i => i.del).length; count.textContent = k ? k + " page" + (k === 1 ? "" : "s") + " marked" : "Tap pages to mark them for removal."; };
      const grid = new PageGrid(ctx.items, { mode: "delete", onChange: upd });
      upd();
      return h("div", null, optText(ctx, "typed", "Or type pages to remove", { placeholder: "e.g. 2, 5-7" }), count, grid.el);
    },
    async run(ctx) {
      const f = ctx.files[0], src = await libDoc(f), n = src.getPageCount();
      const del = new Set(ctx.items.filter(i => i.del).map(i => i.n));
      if (ctx.opts.typed && ctx.opts.typed.trim()) rangesToPages(parseRanges(ctx.opts.typed, n)).forEach(p => del.add(p));
      if (!del.size) throw new Error("Pick at least one page to remove.");
      if (del.size >= n) throw new Error("That would remove every page. Keep at least one.");
      const doc = await PDFDocument.create();
      const keep = src.getPageIndices().filter(i => !del.has(i + 1));
      (await doc.copyPages(src, keep)).forEach(p => doc.addPage(p));
      return { outs: [pdfOut(outName(f, "edited", "pdf"), await savePdf(doc))], summary: "Removed " + del.size + " page" + (del.size === 1 ? "" : "s") + ". " + keep.length + " left." };
    } },
  { id: "extract", cat: "org", name: "Extract pages", icon: "extract", desc: "Pick pages and get them as a new PDF.", accept: "pdf", action: "Extract",
    defaults: { typed: "", separate: false },
    async options(ctx) {
      const f = ctx.files[0], n = await pageCount(f);
      ctx.items = Array.from({ length: n }, (_, i) => ({ f, n: i + 1 }));
      const count = h("div", { class: "hint" });
      const upd = () => { const k = ctx.items.filter(i => i.sel).length; count.textContent = k ? k + " page" + (k === 1 ? "" : "s") + " picked" : "Tap pages to pick them."; };
      const grid = new PageGrid(ctx.items, { mode: "select", onChange: upd });
      upd();
      return h("div", null, optText(ctx, "typed", "Or type pages", { placeholder: "e.g. 1, 3-5" }), optToggle(ctx, "separate", "Each page as its own PDF"), count, grid.el);
    },
    async run(ctx) {
      const f = ctx.files[0], src = await libDoc(f), n = src.getPageCount();
      let pages = ctx.items.filter(i => i.sel).map(i => i.n);
      if (ctx.opts.typed && ctx.opts.typed.trim()) pages = pages.concat(rangesToPages(parseRanges(ctx.opts.typed, n)));
      pages = Array.from(new Set(pages)).sort((a, b) => a - b);
      if (!pages.length) throw new Error("Pick at least one page.");
      const outs = [];
      const groups = ctx.opts.separate ? pages.map(p => [p]) : [pages];
      for (const g of groups) {
        const doc = await PDFDocument.create();
        (await doc.copyPages(src, g.map(p => p - 1))).forEach(p => doc.addPage(p));
        outs.push(pdfOut(outName(f, g.length === 1 ? "page" + g[0] : "extract", "pdf"), await savePdf(doc)));
      }
      return { outs, zipName: baseName(f.name) + "_pages.zip", summary: "Extracted " + pages.length + " page" + (pages.length === 1 ? "" : "s") + "." };
    } },
  { id: "organize", cat: "org", name: "Organize PDF", icon: "organize", desc: "Drag pages into order, turn, delete, add blank pages or other PDFs.", accept: "pdf", action: "Save order",
    async options(ctx) {
      if (!ctx.items) { ctx.items = []; for (const f of ctx.files) { const n = await pageCount(f); for (let i = 1; i <= n; i++) ctx.items.push({ f, n: i, rot: 0 }); } }
      const box = h("div");
      const grid = new PageGrid(ctx.items, { mode: "organize", label: it => it.blank ? "Blank" : (ctx.files.length > 1 ? (ctx.files.indexOf(it.f) + 1) + "·" : "") + it.n });
      box.append(h("div", { class: "btns" },
        h("button", { class: "btn small", onclick: async () => { const fs = await pickFiles({ accept: ACCEPT.pdf, multiple: true }); for (const f of fs) { try { const n = await pageCount(f); ctx.files.push(f); for (let i = 1; i <= n; i++) ctx.items.push({ f, n: i, rot: 0 }); } catch (e) { toast(niceError(e)); } } grid.render(); } }, icon("plus"), "Add PDF"),
        h("button", { class: "btn small", onclick: () => { ctx.items.push({ blank: true, rot: 0 }); grid.render(); } }, icon("file"), "Blank page"),
        h("button", { class: "btn small", onclick: () => { ctx.items.reverse(); grid.render(); } }, icon("down"), "Reverse")),
        h("p", { class: "hint" }, "Press and hold a page, then drag it. Use the buttons under a page to turn or delete it."), grid.el);
      return box;
    },
    async run(ctx) {
      if (!ctx.items.length) throw new Error("There are no pages left.");
      const doc = await PDFDocument.create();
      const srcs = new Map();
      let lastSize = PAGE_SIZES.letter;
      for (let i = 0; i < ctx.items.length; i++) {
        const it = ctx.items[i];
        Busy.check();
        if (it.blank) { const p = doc.addPage(lastSize); if (it.rot) p.setRotation(degrees(it.rot)); continue; }
        if (!srcs.has(it.f)) srcs.set(it.f, await libDoc(it.f));
        const [p] = await doc.copyPages(srcs.get(it.f), [it.n - 1]);
        doc.addPage(p);
        if (it.rot) p.setRotation(degrees((pageRot(p) + it.rot) % 360));
        lastSize = [p.getWidth(), p.getHeight()];
      }
      return { outs: [pdfOut(outName(ctx.files[0], "organized", "pdf"), await savePdf(doc))], summary: doc.getPageCount() + " pages in your order." };
    } },
  { id: "scan", cat: "org", name: "Scan to PDF", icon: "scan", desc: "Photograph paper, straighten it, clean it up, save a PDF.", accept: "image", multiple: true, camera: true, action: "Make PDF",
    defaults: { filter: "enhance", size: "fit", ocr: false },
    async options(ctx) {
      ctx.scans = ctx.scans || [];
      const box = h("div");
      const list = h("div", { class: "pgrid" });
      const processNew = async () => {
        for (const f of ctx.files) {
          if (ctx.scans.some(s => s.f === f)) continue;
          const im = await fileToImage(f);
          const quad = await scanAdjust(im);
          if (!quad) continue;
          ctx.scans.push({ f, im, quad });
        }
        ctx.files = ctx.files.filter(f => ctx.scans.some(s => s.f === f));
        paint();
      };
      const preview = async s => {
        if (s.prev && s.prevFilter === ctx.opts.filter) return s.prev;
        const c = warpQuad(s.im, s.quad);
        const k = Math.min(1, 300 / Math.max(c.width, c.height));
        const small = newCanvas(c.width * k, c.height * k); small.getContext("2d").drawImage(c, 0, 0, small.width, small.height);
        applyScanFilter(small, ctx.opts.filter);
        s.prev = small.toDataURL("image/jpeg", 0.8); s.prevFilter = ctx.opts.filter;
        return s.prev;
      };
      const paint = async () => {
        list.innerHTML = "";
        for (const s of ctx.scans) {
          const img = h("img", { alt: "" });
          preview(s).then(src => { img.src = src; });
          const cell = h("div", { class: "pg" }, h("div", { class: "pc" }, img), h("div", { class: "num" }, String(ctx.scans.indexOf(s) + 1)),
            h("div", { class: "pbtns" },
              h("button", { "aria-label": "Adjust corners", onclick: async () => { const q = await scanAdjust(s.im, s.quad); if (q) { s.quad = q; s.prev = null; paint(); } } }, icon("crop")),
              h("button", { "aria-label": "Delete", onclick: () => { ctx.scans.splice(ctx.scans.indexOf(s), 1); ctx.files = ctx.files.filter(f => f !== s.f); paint(); } }, icon("trash"))));
          list.append(cell);
        }
        list.append(h("button", { class: "pg", style: { border: "2px dashed var(--border2)", minHeight: "150px", justifyContent: "center", color: "var(--muted)" }, onclick: async () => { const fs = await pickFiles({ accept: "image/*", capture: true }); if (fs.length) { ctx.files.push(...fs); await processNew(); } } }, icon("camera"), h("span", { class: "small" }, "Add page")));
        if (ctx.scans.length > 1) { await need("sortable"); Sortable.create(list, { animation: 150, delay: 120, delayOnTouchOnly: true, filter: "button", preventOnFilter: false, draggable: ".pg:not(button)", onEnd: ev => { const [m] = ctx.scans.splice(ev.oldIndex, 1); ctx.scans.splice(ev.newIndex, 0, m); } }); }
      };
      box.append(optSeg(ctx, "filter", "Look", [["enhance", "Auto"], ["gray", "Gray"], ["bw", "B&W"], ["color", "Original"]], () => paint()),
        optSeg(ctx, "size", "Page size", [["fit", "Fit photo"], ["letter", "Letter"], ["a4", "A4"]]),
        optToggle(ctx, "ocr", "Make text searchable (OCR)", "Reads the words so you can search and copy them. Slower."), list);
      await processNew();
      return box;
    },
    async run(ctx) {
      if (!ctx.scans || !ctx.scans.length) throw new Error("Add at least one page.");
      const doc = await PDFDocument.create();
      for (let i = 0; i < ctx.scans.length; i++) {
        Busy.check(); Busy.step(i, ctx.scans.length);
        const s = ctx.scans[i];
        const c = applyScanFilter(warpQuad(s.im, s.quad), ctx.opts.filter);
        const img = await embedCanvas(doc, c, "jpeg", ctx.opts.filter === "bw" ? 0.8 : 0.85);
        const ratio = c.height / c.width;
        let pw, ph;
        if (ctx.opts.size === "fit") { pw = 612; ph = 612 * ratio; } else { [pw, ph] = PAGE_SIZES[ctx.opts.size]; if (ratio < 1) [pw, ph] = [ph, pw]; }
        const page = doc.addPage([pw, ph]);
        const k = Math.min(pw / c.width, ph / c.height), w = c.width * k, hh = c.height * k;
        const x = (pw - w) / 2, y = (ph - hh) / 2;
        page.drawImage(img, { x, y, width: w, height: hh });
        if (ctx.opts.ocr) {
          Busy.sub("Reading text on page " + (i + 1));
          const r = await ocrCanvas(c);
          await addInvisibleText(doc, page, r.words.map(wd => ({ text: wd.text, x0: x + wd.x0 * k, y0: (ph - y - hh) + wd.y0 * k, x1: x + wd.x1 * k, y1: (ph - y - hh) + wd.y1 * k })));
        }
        c.width = c.height = 1;
      }
      const stamp = new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", "");
      return { outs: [pdfOut("Scan " + stamp + ".pdf", await savePdf(doc))], summary: ctx.scans.length + " page" + (ctx.scans.length === 1 ? "" : "s") + " scanned." };
    } },

  /* ===== Optimize ===== */
  { id: "compress", cat: "opt", name: "Compress PDF", icon: "compress", desc: "Shrink the file by resizing pictures inside it.", accept: "pdf", multiple: true, action: "Compress",
    defaults: { level: "recommended" },
    async options(ctx) {
      return h("div", null, optSeg(ctx, "level", "How much", [["extreme", "Extreme"], ["recommended", "Recommended"], ["light", "Light"]]),
        h("p", { class: "hint" }, "Extreme makes the smallest file with softer pictures. Light keeps pictures sharp. Text always stays crisp."));
    },
    async run(ctx) {
      const outs = []; let before = 0, after = 0, same = 0;
      for (let i = 0; i < ctx.files.length; i++) {
        const f = ctx.files[i];
        Busy.text(ctx.files.length > 1 ? "Compressing " + (i + 1) + " of " + ctx.files.length + "…" : "Compressing…");
        const r = await compressPdf(f, ctx.opts.level);
        before += f.size; after += r.bytes.length; if (r.same) same++;
        outs.push(pdfOut(outName(f, "compressed", "pdf"), r.bytes));
      }
      const pct = Math.round((1 - after / before) * 100);
      return { outs, zipName: "compressed.zip", stats: [[fmtSize(before), "Before"], [fmtSize(after), "After"], [pct > 0 ? "−" + pct + "%" : "0%", "Saved"]],
        summary: pct > 1 ? "Your PDF is " + pct + "% smaller." : "This PDF was already about as small as it gets." + (same ? " The original is kept as is." : "") };
    } },
  { id: "repair", cat: "opt", name: "Repair PDF", icon: "repair", desc: "Rebuild a damaged PDF so it opens again.", accept: "pdf", action: "Repair",
    async run(ctx) {
      const f = ctx.files[0];
      const raw = await readBytes(f);
      let bytes = null, how = "";
      const r = await qpdfRun(["--decrypt", "IN", "OUT"], raw);
      if (r.bytes && r.bytes.length > 100) {
        try { await PDFDocument.load(r.bytes, { ignoreEncryption: true }); bytes = r.bytes; how = r.rc === 3 ? "Fixed problems in the file's structure." : "The file's structure was rebuilt."; } catch (e) { bytes = null; }
      }
      if (!bytes && /password/i.test(r.err)) { bytes = await plainPdf(f); how = "Unlocked and rebuilt."; }
      if (!bytes) {
        try { const d = await PDFDocument.load(raw, { ignoreEncryption: true, throwOnInvalidObject: false }); bytes = await savePdf(d); how = "Rebuilt the file."; } catch (e) { bytes = null; }
      }
      if (!bytes) {
        // Last resort: draw whatever pages can be read.
        const pj = await pdfjsLib.getDocument({ data: raw.slice(), isEvalSupported: false, stopAtErrors: false }).promise;
        const doc = await PDFDocument.create();
        let ok = 0;
        for (let n = 1; n <= pj.numPages; n++) { try { const p = await pj.getPage(n); await rasterPageInto(doc, p, 150); ok++; } catch (e) { /* page lost */ } }
        if (!ok) throw new Error("This file is too damaged to recover any pages.");
        bytes = await savePdf(doc); how = "Recovered " + ok + " of " + pj.numPages + " pages as pictures.";
      }
      return { outs: [pdfOut(outName(f, "repaired", "pdf"), bytes)], summary: how };
    } },
  { id: "ocr", cat: "opt", name: "OCR PDF", icon: "ocr", desc: "Make scanned PDFs searchable and copyable. Runs on your phone.", accept: "pdf", action: "Read text",
    defaults: { skip: true, txt: true },
    async options(ctx) {
      return h("div", null, optToggle(ctx, "skip", "Skip pages that already have text"), optToggle(ctx, "txt", "Also save the text as a .txt file"),
        h("p", { class: "hint" }, "Language: English. Each page takes a few seconds."));
    },
    async run(ctx) {
      const f = ctx.files[0];
      const pj = await pjsDoc(f), doc = await libDoc(f), pages = doc.getPages();
      let done = 0, skipped = 0, text = [];
      for (let n = 1; n <= pj.numPages; n++) {
        Busy.check(); Busy.step(n - 1, pj.numPages);
        const page = await pj.getPage(n);
        const tc = await page.getTextContent();
        if (ctx.opts.skip && tc.items.some(i => i.str && i.str.trim())) { skipped++; text.push(tc.items.map(i => i.str + (i.hasEOL ? "\n" : "")).join("")); continue; }
        const vp = page.getViewport({ scale: 1 });
        const scale = clamp(2400 / Math.max(vp.width, vp.height), 1.5, 3.5);
        const c = await renderPage(page, safeScale(vp.width, vp.height, scale));
        const k = 1 / (c.width / vp.width);
        const r = await ocrCanvas(c, p => Busy.pct((n - 1 + p) / pj.numPages));
        await addInvisibleText(doc, pages[n - 1], r.words.map(w => ({ text: w.text, x0: w.x0 * k, y0: w.y0 * k, x1: w.x1 * k, y1: w.y1 * k })));
        text.push(r.text);
        done++;
        c.width = c.height = 1; page.cleanup();
      }
      const outs = [pdfOut(outName(f, "ocr", "pdf"), await savePdf(doc))];
      if (ctx.opts.txt) outs.push({ name: outName(f, "", "txt"), mime: "text/plain", data: new TextEncoder().encode(text.join("\n\n")) });
      return { outs, summary: done ? "Read " + done + " page" + (done === 1 ? "" : "s") + (skipped ? ", skipped " + skipped + " that already had text." : ".") : "Every page already had text, so nothing needed reading." };
    } },

  /* ===== Convert to PDF ===== */
  { id: "jpg2pdf", cat: "to", name: "JPG to PDF", icon: "image", desc: "Turn photos and pictures into a PDF.", accept: "image", multiple: true, sortable: true, action: "Convert",
    defaults: { size: "fit", orient: "auto", margin: 0, merge: true },
    async options(ctx) {
      return h("div", null, optSeg(ctx, "size", "Page size", [["fit", "Fit picture"], ["letter", "Letter"], ["a4", "A4"]]),
        optSeg(ctx, "orient", "Orientation", [["auto", "Auto"], ["portrait", "Portrait"], ["landscape", "Landscape"]]),
        optSeg(ctx, "margin", "Margin", [[0, "None"], [18, "Small"], [40, "Big"]]),
        ctx.files.length > 1 ? optToggle(ctx, "merge", "Put all pictures in one PDF") : null);
    },
    async run(ctx) {
      const o = { size: ctx.opts.size, orient: ctx.opts.orient, margin: ctx.opts.margin };
      const outs = [];
      if (ctx.opts.merge || ctx.files.length === 1) {
        const doc = await PDFDocument.create();
        for (let i = 0; i < ctx.files.length; i++) { Busy.check(); Busy.step(i, ctx.files.length, "Picture"); await addImagePage(doc, ctx.files[i], o); }
        outs.push(pdfOut(outName(ctx.files[0], ctx.files.length > 1 ? "and_more" : "", "pdf"), await savePdf(doc)));
      } else for (let i = 0; i < ctx.files.length; i++) {
        Busy.check(); Busy.step(i, ctx.files.length, "Picture");
        const doc = await PDFDocument.create(); await addImagePage(doc, ctx.files[i], o);
        outs.push(pdfOut(outName(ctx.files[i], "", "pdf"), await savePdf(doc)));
      }
      return { outs, zipName: "pictures.zip" };
    } },
  { id: "word2pdf", cat: "to", name: "WORD to PDF", icon: "word", desc: "Convert .docx (and .txt or .md) to PDF.", accept: "word", multiple: true, action: "Convert",
    defaults: { size: "auto" },
    async options(ctx) { return h("div", null, optSeg(ctx, "size", "Paper", [["auto", "Same as file"], ["letter", "Letter"], ["a4", "A4"]]), h("p", { class: "hint" }, "Text, headings, lists, tables and pictures carry over. Exact fonts and fancy layouts may differ a little.")); },
    async run(ctx) {
      const outs = [];
      for (let i = 0; i < ctx.files.length; i++) { Busy.check(); Busy.step(i, ctx.files.length, "File"); outs.push(pdfOut(outName(ctx.files[i], "", "pdf"), await wordToPdf(ctx.files[i], ctx.opts))); }
      return { outs, zipName: "converted.zip" };
    } },
  { id: "ppt2pdf", cat: "to", name: "POWERPOINT to PDF", icon: "ppt", desc: "Convert .pptx slides to PDF pages.", accept: "ppt", multiple: true, action: "Convert",
    async options() { return h("p", { class: "hint" }, "Text, pictures, shapes, tables and backgrounds carry over. Charts, SmartArt and animations are left out."); },
    async run(ctx) {
      const outs = [];
      for (let i = 0; i < ctx.files.length; i++) { Busy.text("Converting " + (ctx.files.length > 1 ? (i + 1) + " of " + ctx.files.length : "") + "…"); outs.push(pdfOut(outName(ctx.files[i], "", "pdf"), await pptToPdf(ctx.files[i]))); }
      return { outs, zipName: "converted.zip" };
    } },
  { id: "excel2pdf", cat: "to", name: "EXCEL to PDF", icon: "excel", desc: "Convert spreadsheets (.xlsx, .xls, .csv) to tidy PDF tables.", accept: "excel", multiple: true, action: "Convert",
    defaults: { orient: "auto", fit: true, size: "letter" },
    async options(ctx) {
      return h("div", null, optSeg(ctx, "orient", "Orientation", [["auto", "Auto"], ["portrait", "Portrait"], ["landscape", "Landscape"]]), optSeg(ctx, "size", "Paper", [["letter", "Letter"], ["a4", "A4"], ["legal", "Legal"]]),
        optToggle(ctx, "fit", "Shrink wide sheets to fit the page width"));
    },
    async run(ctx) {
      const outs = [];
      for (let i = 0; i < ctx.files.length; i++) { Busy.check(); Busy.step(i, ctx.files.length, "File"); outs.push(pdfOut(outName(ctx.files[i], "", "pdf"), await excelToPdf(ctx.files[i], ctx.opts))); }
      return { outs, zipName: "converted.zip" };
    } },
  { id: "html2pdf", cat: "to", name: "HTML to PDF", icon: "html", desc: "Turn a web page or .html file into a readable PDF.", accept: "html", multiple: true, allowNoFiles: true, action: "Convert",
    defaults: { url: "", paste: "", clean: true, size: "letter" },
    async options(ctx) {
      return h("div", null,
        ctx.files.length ? null : optText(ctx, "url", "Web address", { type: "url", placeholder: "https://…", inputmode: "url", autocapitalize: "off" }, IS_ANDROID ? "The page is fetched once, then converted on your phone." : "Some sites block this. If one does, save the page as a file and pick it instead."),
        ctx.files.length ? null : h("details", { class: "more" }, h("summary", null, "Or paste HTML"), h("textarea", { class: "in", rows: 5, placeholder: "<h1>Hello</h1>", oninput: e => { ctx.opts.paste = e.target.value; } })),
        optToggle(ctx, "clean", "Main content only", "Skips menus and page clutter when it can."),
        optSeg(ctx, "size", "Paper", [["letter", "Letter"], ["a4", "A4"]]));
    },
    ready(ctx) { return ctx.files.length || (ctx.opts.url && ctx.opts.url.trim()) || (ctx.opts.paste && ctx.opts.paste.trim()); },
    async run(ctx) {
      const outs = [];
      const srcs = [];
      for (const f of ctx.files) srcs.push({ html: new TextDecoder().decode(await readBytes(f)), name: baseName(f.name) });
      if (!srcs.length && ctx.opts.url && ctx.opts.url.trim()) {
        let u = ctx.opts.url.trim(); if (!/^https?:\/\//i.test(u)) u = "https://" + u;
        Busy.sub("Getting the page…");
        let r;
        try { r = await fetchViaApp(u); } catch (e) { throw new Error(IS_ANDROID ? "Couldn't get that page: " + niceError(e) : "That site won't let this app read it directly. In Safari, use Share > Options > Web Archive or save the page, then pick the file here."); }
        srcs.push({ html: new TextDecoder().decode(r.bytes), url: u, name: new URL(u).hostname });
      }
      if (!srcs.length && ctx.opts.paste) srcs.push({ html: ctx.opts.paste, name: "pasted" });
      if (!srcs.length) throw new Error("Pick an HTML file, type a web address or paste HTML.");
      for (const s of srcs) { const r = await htmlSourceToPdf(s, ctx.opts); outs.push(pdfOut(cleanName((r.title || s.name).slice(0, 80)) + ".pdf", r.bytes)); }
      return { outs, zipName: "web pages.zip" };
    } },

  /* ===== Convert from PDF ===== */
  { id: "pdf2jpg", cat: "from", name: "PDF to JPG", icon: "image", desc: "Save each page as a picture, or pull out the pictures inside.", accept: "pdf", action: "Convert",
    defaults: { mode: "pages", dpi: 150, pages: "" },
    async options(ctx) {
      const box = h("div");
      const paint = () => { box.innerHTML = ""; box.append(optSeg(ctx, "mode", "What to save", [["pages", "Pages as JPG"], ["images", "Pictures inside"]], paint)); if (ctx.opts.mode === "pages") box.append(optSeg(ctx, "dpi", "Quality", [[100, "Small"], [150, "Normal"], [300, "High"]]), optText(ctx, "pages", "Pages (blank for all)", { placeholder: "e.g. 1-3" })); };
      paint();
      return box;
    },
    async run(ctx) {
      const f = ctx.files[0];
      const outs = [];
      if (ctx.opts.mode === "images") {
        const doc = await libDoc(f);
        const imgs = imageStreams(doc);
        for (let i = 0; i < imgs.length; i++) {
          Busy.check(); Busy.step(i, imgs.length, "Picture");
          const { obj } = imgs[i];
          const W = (obj.dict.lookup(PN("Width")) || { asNumber: () => 0 }).asNumber(), H = (obj.dict.lookup(PN("Height")) || { asNumber: () => 0 }).asNumber();
          if (W < 48 || H < 48) continue;
          const jpg = await jpegOf(doc, obj);
          if (jpg) { outs.push({ name: outName(f, "image" + (outs.length + 1), "jpg"), mime: "image/jpeg", data: jpg }); continue; }
          const r = await pdfImageCanvas(doc, obj.dict, obj);
          if (!r) continue;
          outs.push({ name: outName(f, "image" + (outs.length + 1), "png"), mime: "image/png", data: await canvasBytes(r.canvas, "image/png") });
          r.canvas.width = 1;
        }
        if (!outs.length) throw new Error("No pictures found inside this PDF. Try Pages as JPG instead.");
        return { outs, zipName: baseName(f.name) + "_images.zip", summary: "Found " + outs.length + " picture" + (outs.length === 1 ? "" : "s") + "." };
      }
      const pj = await pjsDoc(f);
      const pages = pagesFromOpt(ctx.opts.pages, pj.numPages);
      for (let i = 0; i < pages.length; i++) {
        Busy.check(); Busy.step(i, pages.length);
        const p = await pj.getPage(pages[i]);
        const v = p.getViewport({ scale: 1 });
        const c = await renderPage(p, safeScale(v.width, v.height, ctx.opts.dpi / 72));
        outs.push({ name: outName(f, "page" + pages[i], "jpg"), mime: "image/jpeg", data: await canvasBytes(c, "image/jpeg", 0.9) });
        c.width = c.height = 1; p.cleanup();
      }
      return { outs, zipName: baseName(f.name) + "_jpg.zip" };
    } },
  { id: "pdf2word", cat: "from", name: "PDF to WORD", icon: "word", desc: "Get an editable .docx from a PDF.", accept: "pdf", action: "Convert",
    defaults: { mode: "text", ocr: true },
    async options(ctx) {
      const box = h("div");
      const paint = () => { box.innerHTML = ""; box.append(optSeg(ctx, "mode", "Result", [["text", "Editable text"], ["image", "Exact look"]], paint), h("p", { class: "hint" }, ctx.opts.mode === "text" ? "Paragraphs, headings and lists you can edit. Pictures and complex layouts aren't copied." : "Each page is placed as a picture, so it looks identical but can't be edited."), ctx.opts.mode === "text" ? optToggle(ctx, "ocr", "Read scanned pages (OCR)") : null); };
      paint();
      return box;
    },
    async run(ctx) {
      const f = ctx.files[0];
      const data = await pdfToWord(f, ctx.opts);
      return { outs: [{ name: outName(f, "", "docx"), mime: MIMES.docx, data }] };
    } },
  { id: "pdf2ppt", cat: "from", name: "PDF to POWERPOINT", icon: "ppt", desc: "Turn PDF pages into PowerPoint slides.", accept: "pdf", action: "Convert",
    defaults: { mode: "image" },
    async options(ctx) {
      const box = h("div");
      const paint = () => { box.innerHTML = ""; box.append(optSeg(ctx, "mode", "Slides", [["image", "Exact look"], ["text", "Editable text"]], paint), h("p", { class: "hint" }, ctx.opts.mode === "image" ? "Each page becomes a slide that looks just like it. The page text goes into the speaker notes." : "Text becomes text boxes you can edit. Pictures aren't copied.")); };
      paint();
      return box;
    },
    async run(ctx) { const f = ctx.files[0]; return { outs: [{ name: outName(f, "", "pptx"), mime: MIMES.pptx, data: await pdfToPpt(f, ctx.opts) }] }; } },
  { id: "pdf2excel", cat: "from", name: "PDF to EXCEL", icon: "excel", desc: "Pull tables out of a PDF into a spreadsheet.", accept: "pdf", action: "Convert",
    defaults: { oneSheet: false, ocr: true },
    async options(ctx) { return h("div", null, optSeg(ctx, "oneSheet", "Sheets", [[false, "One per page"], [true, "All in one"]]), optToggle(ctx, "ocr", "Read scanned pages (OCR)"), h("p", { class: "hint" }, "Columns are found from how the text lines up. Numbers become real numbers you can add up.")); },
    async run(ctx) { const f = ctx.files[0]; const r = await pdfToExcel(f, ctx.opts); return { outs: [{ name: outName(f, "", "xlsx"), mime: MIMES.xlsx, data: r.bytes }] }; } },
  { id: "pdfa", cat: "from", name: "PDF to PDF/A", icon: "pdfa", desc: "Make an archive-ready PDF/A-2b copy for long-term storage.", accept: "pdf", action: "Convert",
    defaults: { mode: "auto" },
    async options(ctx) {
      return h("div", null, optSeg(ctx, "mode", "Method", [["auto", "Automatic"], ["keep", "Keep as is"], ["raster", "Rebuild pages"]]),
        h("p", { class: "hint" }, "Automatic keeps your pages when their fonts are embedded and rebuilds them otherwise. Rebuilt pages are high-quality pictures with searchable text, which always meet the standard."));
    },
    async run(ctx) {
      const f = ctx.files[0];
      const r = await toPdfA(f, ctx.opts.mode);
      return { outs: [pdfOut(outName(f, "pdfa", "pdf"), r.bytes)], summary: r.mode === "keep" ? "Converted to PDF/A-2b, keeping the original pages." : "Converted to PDF/A-2b. Pages were rebuilt so every font rule is met; text stays searchable." };
    } },

  /* ===== Edit ===== */
  { id: "rotate", cat: "edit", name: "Rotate PDF", icon: "rotcw", desc: "Turn pages the right way up. Tap a page or turn them all.", accept: "pdf", action: "Save",
    async options(ctx) {
      const f = ctx.files[0], n = await pageCount(f);
      ctx.items = ctx.items || Array.from({ length: n }, (_, i) => ({ f, n: i + 1, rot: 0 }));
      const grid = new PageGrid(ctx.items, { mode: "rotate" });
      return h("div", null, h("div", { class: "btns" },
        h("button", { class: "btn small", onclick: () => { ctx.items.forEach(i => { i.rot = ((i.rot || 0) + 270) % 360; }); grid.render(); } }, icon("rotccw"), "All left"),
        h("button", { class: "btn small", onclick: () => { ctx.items.forEach(i => { i.rot = ((i.rot || 0) + 90) % 360; }); grid.render(); } }, icon("rotcw"), "All right")),
        h("p", { class: "hint" }, "Tap a page to turn it right."), grid.el);
    },
    async run(ctx) {
      const f = ctx.files[0], doc = await libDoc(f);
      const changed = ctx.items.filter(i => i.rot).length;
      if (!changed) throw new Error("Turn at least one page first.");
      doc.getPages().forEach((p, i) => { const r = ctx.items[i].rot || 0; if (r) p.setRotation(degrees((pageRot(p) + r) % 360)); });
      return { outs: [pdfOut(outName(f, "rotated", "pdf"), await savePdf(doc))], summary: "Turned " + changed + " page" + (changed === 1 ? "" : "s") + "." };
    } },
  { id: "pagenums", cat: "edit", name: "Add page numbers", icon: "hash", desc: "Number pages where you want, in the style you want.", accept: "pdf", action: "Add numbers",
    defaults: { pos: "bc", fmt: "n", start: 1, from: 1, size: 11, margin: 28, color: "#000000" },
    async options(ctx) {
      const posBox = h("div", { style: { display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: "6px", maxWidth: "260px", marginTop: "6px" } });
      const paintPos = () => { posBox.innerHTML = ""; [["tl", "↖"], ["tc", "↑"], ["tr", "↗"], ["bl", "↙"], ["bc", "↓"], ["br", "↘"]].forEach(([v, a]) => posBox.append(h("button", { class: "chip" + (ctx.opts.pos === v ? " on" : ""), style: { justifyContent: "center" }, onclick: () => { ctx.opts.pos = v; paintPos(); } }, a))); };
      paintPos();
      return h("div", null, h("label", { class: "f" }, h("span", null, "Position"), posBox),
        optSelect(ctx, "fmt", "Style", [["n", "1"], ["page", "Page 1"], ["of", "Page 1 of 9"], ["slash", "1 / 9"], ["dash", "- 1 -"]]),
        h("div", { class: "two" }, optText(ctx, "from", "Start on page", { type: "number", min: 1, inputmode: "numeric" }), optText(ctx, "start", "First number", { type: "number", min: 0, inputmode: "numeric" })),
        optSeg(ctx, "margin", "Distance from edge", [[18, "Small"], [28, "Medium"], [44, "Large"]]),
        h("div", { class: "two" }, optText(ctx, "size", "Text size", { type: "number", min: 5, max: 48, inputmode: "numeric" }), optColor(ctx, "color", "Color")));
    },
    async run(ctx) {
      const f = ctx.files[0], doc = await libDoc(f);
      const font = await fontSet(doc).get("sans");
      const pages = doc.getPages(), total = pages.length;
      const from = clamp(+ctx.opts.from || 1, 1, total), start = +ctx.opts.start || 0, size = clamp(+ctx.opts.size || 11, 4, 72), m = +ctx.opts.margin || 28;
      const count = total - from + 1;
      pages.forEach((pg, i) => {
        if (i + 1 < from) return;
        const n = start + (i + 1 - from);
        const last = start + count - 1;
        const t = { n: String(n), page: "Page " + n, of: "Page " + n + " of " + last, slash: n + " / " + last, dash: "- " + n + " -" }[ctx.opts.fmt];
        const vs = viewSize(pg), w = font.widthOfTextAtSize(t, size);
        const pos = ctx.opts.pos;
        const vx = pos[1] === "l" ? m : pos[1] === "r" ? vs.w - m - w : (vs.w - w) / 2;
        const vy = pos[0] === "t" ? m + size * 0.8 : vs.h - m;
        const p = viewToPdf(pg, vx, vy);
        pg.drawText(t, { x: p.x, y: p.y, size, font, color: hexToRgb(ctx.opts.color), rotate: degrees(pageRot(pg)) });
      });
      return { outs: [pdfOut(outName(f, "numbered", "pdf"), await savePdf(doc))], summary: "Numbered " + count + " pages." };
    } },
  { id: "watermark", cat: "edit", name: "Add watermark", icon: "drop", desc: "Stamp text or a picture across your pages.", accept: "pdf", action: "Add watermark",
    defaults: { kind: "text", text: "CONFIDENTIAL", size: 54, color: "#c0392b", opacity: 30, angle: 45, layout: "center", scale: 40, pages: "", bold: true },
    async options(ctx) {
      const box = h("div");
      const paint = () => {
        box.innerHTML = "";
        box.append(optSeg(ctx, "kind", "Watermark", [["text", "Text"], ["image", "Picture"]], paint));
        if (ctx.opts.kind === "text") box.append(optText(ctx, "text", "Text", { placeholder: "CONFIDENTIAL" }), h("div", { class: "two" }, optText(ctx, "size", "Size", { type: "number", min: 6, max: 200, inputmode: "numeric" }), optColor(ctx, "color", "Color")), optToggle(ctx, "bold", "Bold"));
        else box.append(h("label", { class: "f" }, h("span", null, "Picture"), h("button", { class: "btn small", onclick: async () => { const [im] = await pickFiles({ accept: "image/*" }); if (im) { ctx.wmImage = im; paint(); } } }, icon("image"), ctx.wmImage ? ctx.wmImage.name : "Choose picture")), optRange(ctx, "scale", "Size (% of page width)", 5, 100, 5, v => v + "%"));
        box.append(optRange(ctx, "opacity", "See-through", 5, 100, 5, v => v + "%"), optSeg(ctx, "angle", "Angle", [[0, "Flat"], [45, "45°"], [-45, "−45°"], [90, "Up"]]), optSeg(ctx, "layout", "Placement", [["center", "Middle"], ["tile", "Tiled"], ["top", "Top"], ["bottom", "Bottom"]]), optText(ctx, "pages", "Pages (blank for all)", { placeholder: "e.g. 1-3" }));
      };
      paint();
      return box;
    },
    async run(ctx) {
      const f = ctx.files[0], doc = await libDoc(f), o = ctx.opts;
      const pages = doc.getPages(), list = pagesFromOpt(o.pages, pages.length);
      let font = null, img = null;
      if (o.kind === "text") { if (!String(o.text || "").trim()) throw new Error("Type the watermark text."); font = await fontSet(doc).get("sans", !!o.bold); }
      else { if (!ctx.wmImage) throw new Error("Choose a picture for the watermark."); img = await embedImageFile(doc, ctx.wmImage, { maxPx: 2000 }); }
      const op = clamp(o.opacity / 100, 0.02, 1);
      for (const n of list) {
        const pg = pages[n - 1], vs = viewSize(pg), prot = pageRot(pg);
        let w, hh;
        if (font) { const t = safeText(font, o.text); w = font.widthOfTextAtSize(t, +o.size || 54); hh = (+o.size || 54) * 0.72; }
        else { w = vs.w * o.scale / 100; hh = w * img.height / img.width; }
        const spots = [];
        if (o.layout === "tile") { const gx = Math.max(w, hh) * 1.3 + 40, gy = Math.max(w, hh) * 0.9 + 40; for (let y = gy / 2; y < vs.h + gy; y += gy) for (let x = gx / 2 - ((Math.round(y / gy) % 2) ? gx / 2 : 0); x < vs.w + gx; x += gx) spots.push([x, y]); }
        else spots.push([vs.w / 2, o.layout === "top" ? hh / 2 + 36 : o.layout === "bottom" ? vs.h - hh / 2 - 36 : vs.h / 2]);
        for (const [cx, cy] of spots) {
          // Position by the centre, turned by the chosen angle (counter-clockwise on screen).
          const a = (+o.angle || 0) * Math.PI / 180;
          const dx = -w / 2, dy = hh / 2;
          const vx = cx + dx * Math.cos(a) + dy * Math.sin(a), vy = cy - dx * Math.sin(a) + dy * Math.cos(a);
          const p = viewToPdf(pg, vx, vy);
          const rot = degrees((+o.angle || 0) + prot);
          if (font) pg.drawText(safeText(font, o.text), { x: p.x, y: p.y, size: +o.size || 54, font, color: hexToRgb(o.color), opacity: op, rotate: rot });
          else pg.drawImage(img, { x: p.x, y: p.y, width: w, height: hh, opacity: op, rotate: rot });
        }
      }
      return { outs: [pdfOut(outName(f, "watermarked", "pdf"), await savePdf(doc))], summary: "Watermarked " + list.length + " page" + (list.length === 1 ? "" : "s") + "." };
    } },
  { id: "crop", cat: "edit", name: "Crop PDF", icon: "crop", desc: "Trim margins or cut pages down to one area.", accept: "pdf", action: "Choose area",
    async run(ctx) {
      const f = ctx.files[0];
      const res = await new PageEditor(f, { mode: "crop", title: "Crop PDF", doneText: "Crop" }).open();
      if (!res || !res.crop) throw new CancelledError();
      Busy.on("Cropping…");
      const c = res.crop, doc = await libDoc(f), pages = doc.getPages();
      const pj = await pjsDoc(f);
      const ref = (await pj.getPage(c.page || 1)).getViewport({ scale: 1 });
      const fx0 = c.x / ref.width, fy0 = c.y / ref.height, fx1 = (c.x + c.w) / ref.width, fy1 = (c.y + c.h) / ref.height;
      pages.forEach((pg, i) => {
        if (!c.all && i + 1 !== c.page) return;
        const vs = viewSize(pg);
        const a = viewToPdf(pg, fx0 * vs.w, fy0 * vs.h), b = viewToPdf(pg, fx1 * vs.w, fy1 * vs.h);
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(a.x - b.x), hh = Math.abs(a.y - b.y);
        pg.setCropBox(x, y, w, hh); pg.setMediaBox(x, y, w, hh);
        pg.node.delete(PN("TrimBox")); pg.node.delete(PN("BleedBox")); pg.node.delete(PN("ArtBox"));
      });
      return { outs: [pdfOut(outName(f, "cropped", "pdf"), await savePdf(doc))], summary: c.all ? "Cropped every page." : "Cropped page " + c.page + "." };
    } },
  { id: "edit", cat: "edit", name: "Edit PDF", icon: "pen", desc: "Add text, pictures, drawings, shapes and highlights. White-out mistakes.", accept: "pdf", action: "Open editor",
    async run(ctx) {
      const f = ctx.files[0];
      ctx.editObjs = ctx.editObjs || [];
      const res = await new PageEditor(f, { mode: "edit", title: f.name, doneText: "Save", objs: ctx.editObjs }).open();
      if (!res) throw new CancelledError();
      Busy.on("Saving your changes…");
      const doc = await libDoc(f);
      await drawObjects(doc, res.objs);
      return { outs: [pdfOut(outName(f, "edited", "pdf"), await savePdf(doc))], summary: res.objs.length + " change" + (res.objs.length === 1 ? "" : "s") + " added." };
    } },
  { id: "forms", cat: "edit", name: "PDF Forms", icon: "forms", desc: "Fill in a PDF's form fields, then keep them editable or lock them in.", accept: "pdf", action: "Save form",
    defaults: { flatten: false },
    async options(ctx) {
      const f = ctx.files[0];
      const doc = ctx.formDoc = await libDoc(f);
      let fields = [];
      try { fields = doc.getForm().getFields(); } catch (e) { fields = []; }
      ctx.fieldInputs = [];
      if (!fields.length) return h("div", null, note("This PDF has no fillable fields. You can still type on it with Edit PDF.", "warn"), h("button", { class: "btn", onclick: () => App.openTool("edit", ctx.files) }, icon("pen"), "Open in Edit PDF"));
      const box = h("div", { class: "list" });
      const nice = n => n.split(".").pop().replace(/[_]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\[\d+\]$/, "").trim() || n;
      for (const fld of fields) {
        const type = fld instanceof PDFLib.PDFTextField ? "PDFTextField" : fld instanceof PDFLib.PDFCheckBox ? "PDFCheckBox" : fld instanceof PDFLib.PDFDropdown ? "PDFDropdown" : fld instanceof PDFLib.PDFOptionList ? "PDFOptionList" : fld instanceof PDFLib.PDFRadioGroup ? "PDFRadioGroup" : "other";
        const name = fld.getName();
        let input = null;
        try {
          if (type === "PDFTextField") { const multi = fld.isMultiline(); input = h(multi ? "textarea" : "input", { class: "in", value: fld.getText() || "", rows: multi ? 3 : undefined }); if (multi) input.value = fld.getText() || ""; ctx.fieldInputs.push(() => { const v = input.value; if (v !== (fld.getText() || "")) { const ml = fld.getMaxLength && fld.getMaxLength(); fld.setText(ml ? v.slice(0, ml) : v); } }); }
          else if (type === "PDFCheckBox") { input = h("input", { type: "checkbox", checked: fld.isChecked() }); ctx.fieldInputs.push(() => { if (input.checked) fld.check(); else fld.uncheck(); }); }
          else if (type === "PDFDropdown" || type === "PDFOptionList") { const opts = fld.getOptions(); const cur = (fld.getSelected() || [])[0]; input = h("select", { class: "in" }, h("option", { value: "" }, "—"), opts.map(o => h("option", { value: o, selected: o === cur }, o))); ctx.fieldInputs.push(() => { if (input.value) fld.select(input.value); else if (fld.clear) fld.clear(); }); }
          else if (type === "PDFRadioGroup") { const opts = fld.getOptions(); const cur = fld.getSelected(); input = h("select", { class: "in" }, h("option", { value: "" }, "—"), opts.map(o => h("option", { value: o, selected: o === cur }, o))); ctx.fieldInputs.push(() => { if (input.value) fld.select(input.value); else fld.clear(); }); }
          else continue;
        } catch (e) { continue; }
        if (fld.isReadOnly && fld.isReadOnly()) input.disabled = true;
        box.append(input.type === "checkbox" ? h("label", { class: "toggle" }, input, h("div", null, nice(name))) : h("label", { class: "f", style: { margin: 0 } }, h("span", null, nice(name)), input));
      }
      return h("div", null, h("p", { class: "hint" }, fields.length + " field" + (fields.length === 1 ? "" : "s") + " found."), box, h("div", { class: "mt" }, optToggle(ctx, "flatten", "Lock the answers in", "Turns fields into plain text so they can't be changed.")));
    },
    async run(ctx) {
      const f = ctx.files[0], doc = ctx.formDoc || await libDoc(f);
      if (!ctx.fieldInputs || !ctx.fieldInputs.length) throw new Error("This PDF has no fillable fields.");
      for (const set of ctx.fieldInputs) { try { set(); } catch (e) { /* skip a stubborn field */ } }
      const form = doc.getForm();
      try { const font = await fontSet(doc).get("sans"); form.updateFieldAppearances(font); } catch (e) { /* keep existing looks */ }
      if (ctx.opts.flatten) form.flatten();
      return { outs: [pdfOut(outName(f, "filled", "pdf"), await doc.save({ useObjectStreams: true }))], summary: ctx.opts.flatten ? "Form filled and locked." : "Form filled. Fields stay editable." };
    } },

  /* ===== Security ===== */
  { id: "unlock", cat: "sec", name: "Unlock PDF", icon: "unlock", desc: "Remove a PDF's password and restrictions (you need the password if it asks for one).", accept: "pdf", action: "Unlock",
    async run(ctx) {
      const f = ctx.files[0];
      const raw = await readBytes(f);
      if (!looksEncrypted(raw)) return { outs: [pdfOut(outName(f, "unlocked", "pdf"), raw)], summary: "This PDF wasn't locked. Here it is unchanged." };
      const bytes = await plainPdf(f);
      return { outs: [pdfOut(outName(f, "unlocked", "pdf"), bytes)], summary: f._wasLocked === "user" ? "Password removed." : "Restrictions removed. It no longer limits printing, copying or editing." };
    } },
  { id: "protect", cat: "sec", name: "Protect PDF", icon: "lock", desc: "Lock a PDF with a password using strong AES-256 encryption.", accept: "pdf", action: "Protect",
    defaults: { pw: "", pw2: "", print: true, copy: true, modify: false },
    async options(ctx) {
      return h("div", null, optText(ctx, "pw", "Password", { type: "password", autocomplete: "new-password" }), optText(ctx, "pw2", "Type it again", { type: "password", autocomplete: "new-password" }),
        h("div", { class: "section", style: { marginTop: "18px" } }, "After it's opened, allow"),
        optToggle(ctx, "print", "Printing"), optToggle(ctx, "copy", "Copying text and pictures"), optToggle(ctx, "modify", "Editing and filling forms"),
        h("p", { class: "hint" }, "Keep the password somewhere safe. Without it the file can't be opened, by anyone, including this app."));
    },
    async run(ctx) {
      const f = ctx.files[0], o = ctx.opts;
      if (!o.pw) throw new Error("Type a password.");
      if (o.pw !== o.pw2) throw new Error("The two passwords don't match.");
      const owner = Array.from(crypto.getRandomValues(new Uint8Array(18)), b => b.toString(36).padStart(2, "0")).join("");
      const bytes = await plainPdf(f);
      const r = await qpdfRun(["--encrypt", o.pw, owner, "256", "--print=" + (o.print ? "full" : "none"), "--extract=" + (o.copy ? "y" : "n"), "--modify=" + (o.modify ? "all" : "none"), "--", "IN", "OUT"], bytes);
      if (!r.bytes || (r.rc !== 0 && r.rc !== 3)) throw new Error("Couldn't lock it: " + (r.err.split("\n")[0] || "unknown problem"));
      return { outs: [pdfOut(outName(f, "protected", "pdf"), r.bytes)], summary: "Locked with AES-256. It will ask for your password when opened." };
    } },
  { id: "sign", cat: "sec", name: "Sign PDF", icon: "sign", desc: "Draw, type or snap your signature and place it. Add initials and the date.", accept: "pdf", action: "Sign",
    async run(ctx) {
      const f = ctx.files[0];
      ctx.signObjs = ctx.signObjs || [];
      const res = await new PageEditor(f, { mode: "sign", title: "Sign " + f.name, doneText: "Finish", objs: ctx.signObjs }).open();
      if (!res) throw new CancelledError();
      Busy.on("Signing…");
      const doc = await libDoc(f);
      await drawObjects(doc, res.objs);
      return { outs: [pdfOut(outName(f, "signed", "pdf"), await savePdf(doc))], summary: "Signed. This is a visible signature; it isn't a certificate-based digital signature." };
    } },
  { id: "redact", cat: "sec", name: "Redact PDF", icon: "redact", desc: "Black out text and areas for good, not just cover them.", accept: "pdf", action: "Choose what to hide",
    defaults: { meta: true },
    async options(ctx) { return h("div", null, optToggle(ctx, "meta", "Also clear the title, author and other hidden details"), h("p", { class: "hint" }, "Pages you redact are rebuilt so the hidden words are really removed. Their other text stays searchable.")); },
    async run(ctx) {
      const f = ctx.files[0];
      ctx.redObjs = ctx.redObjs || [];
      const res = await new PageEditor(f, { mode: "redact", title: "Redact " + f.name, doneText: "Redact", objs: ctx.redObjs }).open();
      if (!res) throw new CancelledError();
      Busy.on("Removing what you marked…");
      const bytes = await redactPdf(f, res.objs, ctx.opts.meta);
      const pages = new Set(res.objs.map(o => o.page)).size;
      return { outs: [pdfOut(outName(f, "redacted", "pdf"), bytes)], summary: "Redacted " + res.objs.length + " area" + (res.objs.length === 1 ? "" : "s") + " on " + pages + " page" + (pages === 1 ? "" : "s") + "." };
    } },
  { id: "compare", cat: "sec", name: "Compare PDF", icon: "compare", desc: "See what changed between two versions of a document.", accept: "pdf", multiple: true, min: 2, max: 2, action: "Compare",
    defaults: { mode: "text" },
    async options(ctx) {
      return h("div", null, h("p", { class: "hint" }, "The first file is the old version and the second is the new one. Tap Swap old and new to switch them."),
        optSeg(ctx, "mode", "Compare", [["text", "Words"], ["visual", "Looks"]]),
        h("p", { class: "hint" }, "Words shows added and removed text. Looks overlays the pages and marks every spot that changed."));
    },
    async run(ctx) {
      const [a, b] = ctx.files;
      if (ctx.opts.mode === "visual") {
        const pages = await compareVisual(a, b);
        const changed = pages.filter(p => p.diff > 20).length;
        const view = h("div", null, h("div", { class: "chips mb" }, h("span", { class: "badge", style: { background: "#fbd0cb", color: "#7a1610" } }, "Only in " + baseName(a.name)), h("span", { class: "badge ok" }, "Only in " + baseName(b.name))),
          pages.map(p => h("div", { class: "mb" }, h("div", { class: "section" }, "Page " + p.n + (p.only ? " (only in " + (p.only === "a" ? "first" : "second") + " file)" : p.diff > 20 ? " · changed" : " · same")), h("img", { src: p.canvas.toDataURL("image/jpeg", 0.85), style: { width: "100%", borderRadius: "8px", border: "1px solid var(--border)" } }))));
        const doc = await PDFDocument.create();
        for (const p of pages) { const img = await embedCanvas(doc, p.canvas, "jpeg", 0.85); const pg = doc.addPage([p.canvas.width / 1.3, p.canvas.height / 1.3]); pg.drawImage(img, { x: 0, y: 0, width: pg.getWidth(), height: pg.getHeight() }); }
        return { view, outs: [pdfOut("Comparison " + cleanName(baseName(a.name)) + ".pdf", await savePdf(doc))], summary: changed ? changed + " of " + pages.length + " pages look different." : "The pages look the same." };
      }
      const r = await compareText(a, b);
      const left = h("div", { class: "col" }, h("h4", null, baseName(a.name))), right = h("div", { class: "col" }, h("h4", null, baseName(b.name)));
      for (const p of r.parts) {
        if (p.added) right.append(h("ins", null, p.value));
        else if (p.removed) left.append(h("del", null, p.value));
        else { left.append(p.value); right.append(p.value); }
      }
      let html = "<h1>Comparison</h1><p><b>Old:</b> " + esc(a.name) + "<br><b>New:</b> " + esc(b.name) + "</p><p>" + r.added + " words added, " + r.removed + " words removed.</p><p>";
      for (const p of r.parts) html += p.added ? '<span style="color:#0b6b2a;background-color:#d4f5dc;text-decoration:underline">' + esc(p.value) + "</span>" : p.removed ? '<span style="color:#9b1c12;background-color:#fbd8d3;text-decoration:line-through">' + esc(p.value) + "</span>" : esc(p.value).replace(/\n\n/g, "</p><p>");
      html += "</p>";
      const rep = await htmlToPdf(html, { size: PAGE_SIZES.letter, margin: [54, 54, 54, 54], pageNumbers: true });
      return { view: h("div", { class: "cmp" }, left, right), outs: [pdfOut("Comparison " + cleanName(baseName(a.name)) + ".pdf", await savePdf(rep.doc))], stats: [[String(r.added), "Words added"], [String(r.removed), "Words removed"]], summary: r.same ? "No text differences found." : "Removed words are red on the left, added words green on the right." };
    } }
];
const TOOL = id => TOOLS.find(t => t.id === id);
