/* Office conversions done on the phone: Word, Excel, PowerPoint, HTML and Markdown to PDF, and PDF to Word, Excel,
   PowerPoint and Markdown. These are best-effort layouts: the text and structure carry over; exotic formatting may not. */
"use strict";

const xmlParse = s => new DOMParser().parseFromString(s, "application/xml");
const xkids = (el, name) => el ? Array.from(el.children).filter(c => c.localName === name) : [];
const xkid = (el, name) => el ? Array.from(el.children).find(c => c.localName === name) || null : null;
const xdesc = (el, name) => el ? el.getElementsByTagNameNS("*", name)[0] || null : null;
const xdescAll = (el, name) => el ? Array.from(el.getElementsByTagNameNS("*", name)) : [];
const xattr = (el, name) => { if (!el) return null; const v = el.getAttribute(name); if (v != null) return v; for (const a of el.attributes) if (a.localName === name) return a.value; return null; };
const xrid = (el, name) => { if (!el) return null; for (const a of el.attributes) if (a.localName === name && a.namespaceURI && /relationships$/.test(a.namespaceURI)) return a.value; return xattr(el, name); };
const xmlEsc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "");
function zipPath(base, target) {
  if (target.startsWith("/")) return target.slice(1);
  const parts = base.split("/"); parts.pop();
  for (const t of target.split("/")) { if (t === "..") parts.pop(); else if (t !== ".") parts.push(t); }
  return parts.join("/");
}
async function zipRels(zip, relsPath, basePath) {
  const f = zip.file(relsPath); const m = {};
  if (!f) return m;
  const d = xmlParse(await f.async("string"));
  for (const r of xdescAll(d, "Relationship")) m[r.getAttribute("Id")] = { target: zipPath(basePath, r.getAttribute("Target")), type: r.getAttribute("Type") || "", external: r.getAttribute("TargetMode") === "External" };
  return m;
}

/* ---------- Markdown to HTML (small, covers common writing) ---------- */
function mdInline(s) {
  s = esc(s);
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, '<img alt="$1" src="$2">');
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)[^)]*\)/g, '<a href="$2">$1</a>');
  s = s.replace(/\*\*\*([^*]+)\*\*\*/g, "<strong><em>$1</em></strong>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/__([^_]+)__/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>").replace(/(^|\W)_([^_\s][^_]*)_(?=\W|$)/g, "$1<em>$2</em>");
  s = s.replace(/~~([^~]+)~~/g, "<s>$1</s>");
  return s;
}
function mdToHtml(md) {
  const lines = String(md).replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let i = 0;
  const listStack = [];
  const closeLists = (depth) => { while (listStack.length > depth) out.push("</" + listStack.pop() + ">"); };
  while (i < lines.length) {
    const L = lines[i];
    let m;
    if (/^```/.test(L)) { closeLists(0); const buf = []; i++; while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]); i++; out.push("<pre>" + esc(buf.join("\n")) + "</pre>"); continue; }
    if ((m = /^(#{1,6})\s+(.*?)\s*#*$/.exec(L))) { closeLists(0); out.push(`<h${m[1].length}>${mdInline(m[2])}</h${m[1].length}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(L)) { closeLists(0); out.push("<hr>"); i++; continue; }
    if (/^\s*\|.*\|\s*$/.test(L) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      closeLists(0);
      const cells = s => s.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim());
      const head = cells(L); i += 2;
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      out.push("<table><thead><tr>" + head.map(c => "<th>" + mdInline(c) + "</th>").join("") + "</tr></thead><tbody>" + rows.map(r => "<tr>" + r.map(c => "<td>" + mdInline(c) + "</td>").join("") + "</tr>").join("") + "</tbody></table>");
      continue;
    }
    if ((m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(L))) {
      const depth = Math.floor(m[1].replace(/\t/g, "    ").length / 2) + 1;
      const type = /\d/.test(m[2]) ? "ol" : "ul";
      while (listStack.length < depth) { listStack.push(type); out.push("<" + type + ">"); }
      closeLists(depth);
      let t = m[3]; i++;
      while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) t += " " + lines[i++].trim();
      out.push("<li>" + mdInline(t.replace(/^\[ \]\s*/, "☐ ").replace(/^\[x\]\s*/i, "☑ ")) + "</li>");
      continue;
    }
    if (/^>\s?/.test(L)) { closeLists(0); const buf = []; while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, "")); out.push("<blockquote>" + mdToHtml(buf.join("\n")) + "</blockquote>"); continue; }
    if (!L.trim()) { closeLists(0); i++; continue; }
    closeLists(0);
    const buf = [L]; i++;
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|>|\s*([-*+]|\d+[.)])\s+|\s*\|)/.test(lines[i])) buf.push(lines[i++]);
    out.push("<p>" + buf.map(mdInline).join(/ {2}$/.test(buf[0]) ? "<br>" : " ") + "</p>");
  }
  closeLists(0);
  return out.join("\n");
}
function textToHtml(t) {
  return String(t).replace(/\r\n?/g, "\n").split(/\n{2,}/).map(p => "<p>" + esc(p).replace(/\n/g, "<br>") + "</p>").join("\n");
}

/* ---------- Word (.docx) to PDF ---------- */
async function docxSettings(u8) {
  const out = { size: null, margin: null, family: "calibri", base: 11 };
  try {
    await need("jszip");
    const zip = await JSZip.loadAsync(u8);
    const doc = zip.file("word/document.xml") ? xmlParse(await zip.file("word/document.xml").async("string")) : null;
    const sects = doc ? xdescAll(doc, "sectPr") : [];
    const sp = sects[sects.length - 1];
    if (sp) {
      const sz = xkid(sp, "pgSz"), mar = xkid(sp, "pgMar");
      if (sz) { let w = +xattr(sz, "w") / 20, hh = +xattr(sz, "h") / 20; if (w > 100 && hh > 100) out.size = [w, hh]; }
      if (mar) { const g = k => clamp((+xattr(mar, k) || 1440) / 20, 18, 144); out.margin = [g("top"), g("right"), g("bottom"), g("left")]; }
    }
    let themeMinor = "", themeMajor = "";
    const th = zip.file("word/theme/theme1.xml");
    if (th) { const t = xmlParse(await th.async("string")); const mn = xdesc(t, "minorFont"), mj = xdesc(t, "majorFont"); themeMinor = xattr(xkid(mn, "latin"), "typeface") || ""; themeMajor = xattr(xkid(mj, "latin"), "typeface") || ""; }
    const st = zip.file("word/styles.xml");
    if (st) {
      const s = xmlParse(await st.async("string"));
      const rpr = xdesc(xdesc(s, "rPrDefault"), "rPr");
      const fonts = xkid(rpr, "rFonts");
      let face = xattr(fonts, "ascii") || "";
      if (!face && /minor/i.test(xattr(fonts, "asciiTheme") || "")) face = themeMinor;
      if (!face && /major/i.test(xattr(fonts, "asciiTheme") || "")) face = themeMajor;
      // The Normal style can override the defaults.
      const normal = xdescAll(s, "style").find(e => xattr(e, "styleId") === "Normal");
      const nr = xkid(normal, "rPr");
      const nf = xkid(nr, "rFonts"); if (nf && xattr(nf, "ascii")) face = xattr(nf, "ascii");
      const sz = xkid(nr, "sz") || xkid(rpr, "sz");
      if (sz && +xattr(sz, "val")) out.base = clamp(+xattr(sz, "val") / 2, 6, 28);
      else if (!rpr) out.base = 10;
      out.family = familyFor(face || "calibri", "calibri");
      out.face = face;
    }
  } catch (e) { /* defaults */ }
  return out;
}
async function wordToPdf(f, opts) {
  opts = opts || {};
  const ext = fileExt(f.name);
  const u8 = await readBytes(f);
  let html, set = { family: "sans", base: 11, size: null, margin: null };
  if (ext === "docx") {
    await need("mammoth");
    set = await docxSettings(u8);
    const r = await mammoth.convertToHtml({ arrayBuffer: u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) }, {
      styleMap: ["p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => h2:fresh", "p[style-name='Quote'] => blockquote:fresh", "p[style-name='Intense Quote'] => blockquote:fresh", "u => u", "strike => s", "p[style-name='Caption'] => p > em:fresh"],
      includeDefaultStyleMap: true
    });
    html = r.value;
  } else if (ext === "txt") { html = textToHtml(new TextDecoder().decode(u8)); }
  else if (ext === "md" || ext === "markdown") { html = mdToHtml(new TextDecoder().decode(u8)); }
  else if (ext === "doc") throw new Error(f.name + " is an old Word file (.doc). Open it in Word or Google Docs and save it as .docx, then try again.");
  else throw new Error(f.name + " isn't a Word file this app can read. Use .docx, .txt or .md.");
  const size = opts.size === "auto" || !opts.size ? (set.size || PAGE_SIZES.letter) : PAGE_SIZES[opts.size];
  const r = await htmlToPdf(html, { size, margin: set.margin || [72, 72, 72, 72], family: set.family, base: set.base, lineH: set.family === "calibri" ? 1.22 : 1.18 });
  r.doc.setTitle(baseName(f.name));
  return savePdf(r.doc);
}

/* ---------- HTML to PDF ---------- */
async function fetchViaApp(url) {
  if (!IS_ANDROID || !window.AndroidBridge.fetchUrl) {
    const r = await fetch(url);
    if (!r.ok) throw new Error("The site answered " + r.status);
    return { bytes: new Uint8Array(await r.arrayBuffer()), type: r.headers.get("content-type") || "" };
  }
  return new Promise((ok, bad) => {
    const id = uid();
    window.__fetchDone = window.__fetchDone || {};
    window.__fetchDone[id] = (res) => {
      delete window.__fetchDone[id];
      if (!res || !res.ok) return bad(new Error(res && res.error ? res.error : "Couldn't reach that address."));
      fetch(res.url).then(r => r.arrayBuffer()).then(b => ok({ bytes: new Uint8Array(b), type: res.type || "" })).catch(bad);
    };
    window.AndroidBridge.fetchUrl(url, id);
  });
}
async function htmlSourceToPdf(src, opts) {
  opts = opts || {};
  const dom = new DOMParser().parseFromString(src.html, "text/html");
  const title = (dom.querySelector("title") || {}).textContent || src.name || "Web page";
  const base = src.url || "";
  dom.querySelectorAll("nav, [role=navigation], [aria-hidden=true], .cookie, #cookie, .advert, .ads").forEach(n => { if (opts.clean !== false) n.remove(); });
  const body = (opts.clean !== false && (dom.querySelector("article") || dom.querySelector("main"))) || dom.body;
  const loadImg = async s => {
    if (/^data:/.test(s)) return null;
    let u; try { u = new URL(s, base || location.href).href; } catch (e) { return null; }
    if (!/^https?:/.test(u) || (!base && !IS_ANDROID)) return null;
    try { const r = await fetchViaApp(u); return r.bytes; } catch (e) { return null; }
  };
  let count = 0;
  const r = await htmlToPdf(body, { size: PAGE_SIZES[opts.size || "letter"], margin: [50, 50, 50, 50], family: "sans", base: 11, loadImage: async s => (++count <= 60 ? loadImg(s) : null) });
  r.doc.setTitle(title.trim().slice(0, 200));
  return { bytes: await savePdf(r.doc), title: title.trim() };
}

/* ---------- Excel to PDF ---------- */
async function excelToPdf(f, opts) {
  opts = opts || {};
  await need("xlsx");
  const u8 = await readBytes(f);
  let wb;
  try { wb = XLSX.read(u8, { type: "array", cellDates: true, cellNF: true, cellStyles: true }); }
  catch (e) { throw new Error("Couldn't read " + f.name + ". " + (/password|encrypt/i.test(e.message) ? "It's password protected; remove the password in Excel first." : "")); }
  const doc = await PDFDocument.create();
  let first = true, any = false;
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws || !ws["!ref"] || (wb.Workbook && wb.Workbook.Sheets && (wb.Workbook.Sheets.find(s => s.name === name) || {}).Hidden)) continue;
    const rg = XLSX.utils.decode_range(ws["!ref"]);
    let r0 = Infinity, r1 = -1, c0 = Infinity, c1 = -1;
    for (let r = rg.s.r; r <= rg.e.r; r++) for (let c = rg.s.c; c <= rg.e.c; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (cell && cell.v != null && String(cell.w != null ? cell.w : cell.v).trim() !== "") { r0 = Math.min(r0, r); r1 = Math.max(r1, r); c0 = Math.min(c0, c); c1 = Math.max(c1, c); }
    }
    if (r1 < 0) continue;
    const merges = ws["!merges"] || [], covered = {}, spans = {};
    for (const m of merges) { spans[m.s.r + ":" + m.s.c] = m; for (let r = m.s.r; r <= m.e.r; r++) for (let c = m.s.c; c <= m.e.c; c++) if (r !== m.s.r || c !== m.s.c) covered[r + ":" + c] = 1; }
    let html = "<table>";
    for (let r = r0; r <= r1; r++) {
      html += "<tr>";
      for (let c = c0; c <= c1; c++) {
        if (covered[r + ":" + c]) continue;
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        let txt = "";
        if (cell) txt = cell.w != null ? cell.w : (cell.v instanceof Date ? cell.v.toLocaleDateString() : String(cell.v));
        const sp = spans[r + ":" + c];
        const attrs = sp ? ` colspan="${Math.min(sp.e.c, c1) - c + 1}" rowspan="${Math.min(sp.e.r, r1) - r + 1}"` : "";
        const num = cell && (cell.t === "n" || cell.t === "d");
        const st = cell && cell.s ? cell.s : null;
        const bold = st && st.font && st.font.bold;
        const fill = st && st.fgColor && st.fgColor.rgb && st.patternType === "solid" ? "#" + String(st.fgColor.rgb).slice(-6) : "";
        html += `<td${attrs} style="${num ? "text-align:right;" : ""}${fill ? "background-color:" + fill + ";" : ""}">${bold ? "<b>" : ""}${esc(txt)}${bold ? "</b>" : ""}</td>`;
      }
      html += "</tr>";
    }
    html += "</table>";
    const body = new DOMParser().parseFromString(html, "text/html").body;
    // Choose orientation and text size so the sheet fits the page width.
    let base = 9;
    const port = PAGE_SIZES[opts.size || "letter"], land = [port[1], port[0]];
    const margin = 32;
    const fb = new FlowBuilder(base);
    fb.walk(body, { size: base, family: "sans" }, { indent: 0, align: "left" }); fb.flush();
    const tbl = fb.blocks.find(b => b.type === "table");
    const probe = new FlowWriter(doc, { size: land, margin: [margin, margin, margin, margin], base });
    const ws0 = tbl ? (await probe.colWidths(tbl, 1e6)).reduce((a, b) => a + b, 0) : 0;
    let size = port;
    if (opts.orient === "landscape" || (opts.orient !== "portrait" && ws0 > port[0] - margin * 2)) size = land;
    const avail = size[0] - margin * 2;
    if (opts.fit !== false && ws0 > avail) {
      base = clamp(base * avail / ws0, 5, 9);
      const setSize = bl => { for (const b of bl) { if (b.runs) b.runs.forEach(r => { r.st = Object.assign({}, r.st, { size: base }); }); if (b.rows) b.rows.forEach(rw => rw.cells.forEach(c => setSize(c.blocks))); } };
      setSize(fb.blocks);
    }
    const w = new FlowWriter(doc, { size, margin: [margin, margin, margin, margin], base, lineH: 1.18 });
    if (!first || true) w.newPage();
    first = false;
    if (wb.SheetNames.length > 1) {
      const hb = new FlowBuilder(base); hb.walk(new DOMParser().parseFromString("<h3>" + esc(name) + "</h3>", "text/html").body, { size: base * 1.1, family: "sans" }, { indent: 0 }); hb.flush();
      await w.run(hb.blocks);
    }
    await w.run(fb.blocks);
    any = true;
  }
  if (!any) throw new Error(f.name + " has no cells with data.");
  doc.setTitle(baseName(f.name));
  return savePdf(doc);
}

/* ---------- PowerPoint (.pptx) to PDF ---------- */
const EMU = 12700;
function hsl2rgb(hh, s, l) { const f = n => { const k = (n + hh * 12) % 12; const a = s * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return [f(0), f(8), f(4)]; }
function rgb2hsl(r, g, b) { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let hh = 0, s = 0; const l = (mx + mn) / 2; if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh /= 6; } return [hh, s, l]; }
class PptxRenderer {
  constructor(zip) { this.zip = zip; this.imgCache = {}; }
  async xml(p) { const f = this.zip.file(p); return f ? xmlParse(await f.async("string")) : null; }
  async load() {
    const pres = await this.xml("ppt/presentation.xml");
    if (!pres) throw new Error("That file isn't a PowerPoint (.pptx) presentation.");
    const sz = xdesc(pres, "sldSz");
    this.W = (+xattr(sz, "cx") || 9144000) / EMU; this.H = (+xattr(sz, "cy") || 6858000) / EMU;
    const rels = await zipRels(this.zip, "ppt/_rels/presentation.xml.rels", "ppt/presentation.xml");
    this.slides = xdescAll(pres, "sldId").map(s => rels[xrid(s, "id")]).filter(Boolean).map(r => r.target);
    this.cache = {};
  }
  async part(path) {
    if (this.cache[path]) return this.cache[path];
    const doc = await this.xml(path);
    const rels = await zipRels(this.zip, path.replace(/([^/]+)$/, "_rels/$1.rels"), path);
    const p = { path, doc, rels };
    this.cache[path] = p;
    return p;
  }
  colorFrom(el, ctx) {
    if (!el) return null;
    const c = Array.from(el.children).find(k => /^(srgbClr|schemeClr|sysClr|prstClr|scrgbClr|hslClr)$/.test(k.localName));
    if (!c) return null;
    let rgbv = null;
    if (c.localName === "srgbClr") rgbv = hexTo3(xattr(c, "val"));
    else if (c.localName === "sysClr") rgbv = hexTo3(xattr(c, "lastClr") || (xattr(c, "val") === "window" ? "FFFFFF" : "000000"));
    else if (c.localName === "prstClr") rgbv = hexTo3({ black: "000000", white: "FFFFFF", red: "FF0000", blue: "0000FF", green: "008000", gray: "808080", yellow: "FFFF00" }[xattr(c, "val")] || "000000");
    else if (c.localName === "schemeClr") { let v = xattr(c, "val"); if (v === "phClr") v = ctx && ctx.phClr || "accent1"; const mapped = ctx.clrMap[v] || v; rgbv = ctx.scheme[mapped] || ctx.scheme[v] || [0, 0, 0]; }
    else if (c.localName === "scrgbClr") rgbv = [+xattr(c, "r") / 100000, +xattr(c, "g") / 100000, +xattr(c, "b") / 100000];
    if (!rgbv) return null;
    let [r, g, b] = rgbv;
    for (const m of c.children) {
      const v = +xattr(m, "val") / 100000;
      if (m.localName === "lumMod" || m.localName === "lumOff") { const hs = rgb2hsl(r, g, b); hs[2] = m.localName === "lumMod" ? hs[2] * v : hs[2] + v; [r, g, b] = hsl2rgb(hs[0], hs[1], clamp(hs[2], 0, 1)); }
      else if (m.localName === "shade") { r *= v; g *= v; b *= v; }
      else if (m.localName === "tint") { r = r + (1 - r) * (1 - v); g = g + (1 - g) * (1 - v); b = b + (1 - b) * (1 - v); }
      else if (m.localName === "alpha" && v < 0.15) return null;
    }
    return [clamp(r, 0, 1), clamp(g, 0, 1), clamp(b, 0, 1)];
  }
  fillOf(spPr, style, ctx) {
    if (spPr) {
      if (xkid(spPr, "noFill")) return null;
      const sf = xkid(spPr, "solidFill"); if (sf) return this.colorFrom(sf, ctx);
      const gf = xkid(spPr, "gradFill"); if (gf) { const gs = xdesc(gf, "gs"); return this.colorFrom(gs, ctx); }
      if (xkid(spPr, "blipFill")) return null;
    }
    const fr = xkid(style, "fillRef");
    if (fr && +xattr(fr, "idx") > 0) return this.colorFrom(fr, ctx);
    return null;
  }
  lineOf(spPr, style, ctx) {
    const ln = xkid(spPr, "ln");
    if (ln) {
      if (xkid(ln, "noFill")) return null;
      const sf = xkid(ln, "solidFill");
      const w = (+xattr(ln, "w") || 9525) / EMU;
      if (sf) return { c: this.colorFrom(sf, ctx), w };
    }
    const lr = xkid(style, "lnRef");
    if (lr && +xattr(lr, "idx") > 0 && !(ln && !xkid(ln, "solidFill") && xattr(ln, "w") == null && false)) { const c = this.colorFrom(lr, ctx); if (c) return { c, w: (ln && +xattr(ln, "w") || 12700) / EMU }; }
    return null;
  }
  async ctxFor(slidePath) {
    const slide = await this.part(slidePath);
    const layoutRel = Object.values(slide.rels).find(r => /slideLayout$/.test(r.type));
    const layout = layoutRel ? await this.part(layoutRel.target) : null;
    const masterRel = layout ? Object.values(layout.rels).find(r => /slideMaster$/.test(r.type)) : null;
    const master = masterRel ? await this.part(masterRel.target) : null;
    const themeRel = master ? Object.values(master.rels).find(r => /theme$/.test(r.type)) : null;
    const theme = themeRel ? await this.part(themeRel.target) : null;
    const scheme = {}, fonts = {};
    if (theme && theme.doc) {
      const cs = xdesc(theme.doc, "clrScheme");
      for (const k of cs ? cs.children : []) { const v = k.firstElementChild; if (!v) continue; scheme[k.localName] = hexTo3(v.localName === "sysClr" ? xattr(v, "lastClr") : xattr(v, "val")); }
      fonts.major = xattr(xkid(xdesc(theme.doc, "majorFont"), "latin"), "typeface") || "";
      fonts.minor = xattr(xkid(xdesc(theme.doc, "minorFont"), "latin"), "typeface") || "";
    }
    const clrMap = {};
    const cm = master && xdesc(master.doc, "clrMap");
    if (cm) for (const a of cm.attributes) clrMap[a.localName] = a.value;
    const ov = xdesc(slide.doc, "overrideClrMapping"); if (ov) for (const a of ov.attributes) clrMap[a.localName] = a.value;
    return { slide, layout, master, scheme, clrMap, fonts };
  }
  phOf(sp) { const nv = Array.from(sp.children).find(c => /^nv/.test(c.localName)); const ph = nv ? xdesc(nv, "ph") : null; return ph ? { type: xattr(ph, "type") || "body", idx: xattr(ph, "idx"), explicitType: !!xattr(ph, "type") } : null; }
  findPh(part, ph) {
    if (!part || !part.doc || !ph) return null;
    const all = xdescAll(part.doc, "sp");
    let m = null;
    if (ph.idx != null) m = all.find(s => { const p = this.phOf(s); return p && p.idx === ph.idx; });
    if (!m) m = all.find(s => { const p = this.phOf(s); return p && (p.type === ph.type || (ph.type === "ctrTitle" && p.type === "title") || (ph.type === "subTitle" && p.type === "body")); });
    return m;
  }
  xfrmOf(sp) { const pr = Array.from(sp.children).find(c => /spPr$/.test(c.localName)); return xkid(pr, "xfrm"); }
  geom(xf) { const off = xkid(xf, "off"), ext = xkid(xf, "ext"); if (!off || !ext) return null; return { x: +xattr(off, "x") / EMU, y: +xattr(off, "y") / EMU, w: +xattr(ext, "cx") / EMU, h: +xattr(ext, "cy") / EMU, rot: (+xattr(xf, "rot") || 0) / 60000, flipH: xattr(xf, "flipH") === "1" }; }
  styleLevel(ctx, ph, lvl, chain) {
    // Merges paragraph and run defaults from the master text styles and placeholder list styles.
    const o = {};
    const take = (lst) => {
      if (!lst) return;
      const p = xkid(lst, "lvl" + lvl + "pPr"); if (!p) return;
      if (xattr(p, "algn")) o.algn = xattr(p, "algn");
      if (xattr(p, "marL") != null) o.marL = +xattr(p, "marL") / EMU;
      if (xattr(p, "indent") != null) o.indent = +xattr(p, "indent") / EMU;
      if (xkid(p, "buNone")) o.bu = null; else if (xkid(p, "buChar")) o.bu = xattr(xkid(p, "buChar"), "char"); else if (xkid(p, "buAutoNum")) o.bu = "#";
      const d = xkid(p, "defRPr");
      if (d) { if (xattr(d, "sz")) o.sz = +xattr(d, "sz") / 100; if (xattr(d, "b") != null) o.b = xattr(d, "b") === "1"; if (xattr(d, "i") != null) o.i = xattr(d, "i") === "1"; const sf = xkid(d, "solidFill"); if (sf) o.colorEl = sf; const lt = xkid(d, "latin"); if (lt) o.face = xattr(lt, "typeface"); }
    };
    if (ctx.master) {
      const tx = xdesc(ctx.master.doc, "txStyles");
      const cat = !ph ? "otherStyle" : /title|ctrTitle/i.test(ph.type) ? "titleStyle" : /body|subTitle|obj/.test(ph.type) || !ph.explicitType ? "bodyStyle" : "otherStyle";
      take(xkid(tx, cat));
    }
    for (const sp of chain) take(xdesc(xkid(sp, "txBody"), "lstStyle"));
    return o;
  }
  async image(relTarget, crop) {
    const key = relTarget + JSON.stringify(crop || "");
    if (this.imgCache[key] !== undefined) return this.imgCache[key];
    const f = this.zip.file(relTarget);
    let out = null;
    if (f && /\.(png|jpe?g|gif|bmp|tiff?|webp)$/i.test(relTarget)) {
      const bytes = await f.async("uint8array");
      try {
        const isJ = bytes[0] === 0xFF && bytes[1] === 0xD8, isP = bytes[0] === 0x89 && bytes[1] === 0x50;
        if (!crop && isJ) out = await this.doc.embedJpg(bytes);
        else if (!crop && isP) out = await this.doc.embedPng(bytes);
        else {
          const im = await loadImage(URL.createObjectURL(new Blob([bytes])));
          let sx = 0, sy = 0, sw = im.naturalWidth, sh = im.naturalHeight;
          if (crop) { sx = sw * crop.l; sy = sh * crop.t; sw = sw * (1 - crop.l - crop.r); sh = sh * (1 - crop.t - crop.b); }
          const s = Math.min(1, 2400 / Math.max(sw, sh));
          const c = newCanvas(sw * s, sh * s);
          c.getContext("2d").drawImage(im, sx, sy, sw, sh, 0, 0, c.width, c.height);
          out = isJ ? await this.doc.embedJpg(await canvasBytes(c, "image/jpeg", 0.9)) : await this.doc.embedPng(await canvasBytes(c, "image/png"));
        }
      } catch (e) { out = null; }
    }
    this.imgCache[key] = out;
    return out;
  }
  async drawTree(page, ctx, part, nodes, tf, inherited) {
    for (const n of nodes) {
      Busy.check();
      if (n.localName === "sp") await this.drawShape(page, ctx, part, n, tf, inherited);
      else if (n.localName === "pic") await this.drawPic(page, ctx, part, n, tf);
      else if (n.localName === "grpSp") {
        const gxf = xkid(xkid(n, "grpSpPr"), "xfrm");
        const g = this.geom(gxf), cho = xkid(gxf, "chOff"), che = xkid(gxf, "chExt");
        let t2 = tf;
        if (g && cho && che) {
          const cx = +xattr(cho, "x") / EMU, cy = +xattr(cho, "y") / EMU, cw = +xattr(che, "cx") / EMU || 1, chh = +xattr(che, "cy") / EMU || 1;
          const sx = g.w / cw, sy = g.h / chh;
          t2 = p => tf({ x: g.x + (p.x - cx) * sx, y: g.y + (p.y - cy) * sy, w: p.w * sx, h: p.h * sy, rot: p.rot, flipH: p.flipH });
        }
        await this.drawTree(page, ctx, part, Array.from(n.children), t2, inherited);
      } else if (n.localName === "graphicFrame") await this.drawFrame(page, ctx, part, n, tf);
      else if (n.localName === "AlternateContent") { const ch = xkid(n, "Choice") || xkid(n, "Fallback"); if (ch) await this.drawTree(page, ctx, part, Array.from(ch.children), tf, inherited); }
    }
  }
  rectPath(g) { return g; }
  drawGeom(page, kind, g, fill, line) {
    const H = this.H;
    const y = H - g.y - g.h;
    const rot = g.rot ? -g.rot : 0;
    const common = {};
    if (fill) common.color = rgb(...fill);
    if (line && line.c) { common.borderColor = rgb(...line.c); common.borderWidth = Math.max(0.25, line.w); }
    if (!fill && !(line && line.c)) return;
    if (kind === "line" || kind === "straightConnector1" || /Connector/.test(kind)) {
      if (!line || !line.c) return;
      const x1 = g.flipH ? g.x + g.w : g.x, x2 = g.flipH ? g.x : g.x + g.w;
      page.drawLine({ start: { x: x1, y: H - g.y }, end: { x: x2, y: H - g.y - g.h }, thickness: Math.max(0.25, line.w), color: rgb(...line.c) });
      return;
    }
    if (kind === "ellipse") { page.drawEllipse(Object.assign({ x: g.x + g.w / 2, y: y + g.h / 2, xScale: g.w / 2, yScale: g.h / 2, rotate: degrees(rot) }, common)); return; }
    let path = null;
    if (kind === "roundRect") { const r = Math.min(g.w, g.h) * 0.16667; path = `M${r},0 H${g.w - r} Q${g.w},0 ${g.w},${r} V${g.h - r} Q${g.w},${g.h} ${g.w - r},${g.h} H${r} Q0,${g.h} 0,${g.h - r} V${r} Q0,0 ${r},0 Z`; }
    else if (kind === "triangle") path = `M${g.w / 2},0 L${g.w},${g.h} L0,${g.h} Z`;
    else if (kind === "rtTriangle") path = `M0,0 L${g.w},${g.h} L0,${g.h} Z`;
    else if (kind === "diamond") path = `M${g.w / 2},0 L${g.w},${g.h / 2} L${g.w / 2},${g.h} L0,${g.h / 2} Z`;
    else if (kind === "parallelogram") { const o = g.w * 0.25; path = `M${o},0 L${g.w},0 L${g.w - o},${g.h} L0,${g.h} Z`; }
    else if (kind === "rightArrow") path = `M0,${g.h * 0.25} H${g.w - g.h / 2} V0 L${g.w},${g.h / 2} L${g.w - g.h / 2},${g.h} V${g.h * 0.75} H0 Z`;
    else if (kind === "chevron" || kind === "homePlate") { const o = Math.min(g.h / 2, g.w / 2); path = kind === "chevron" ? `M0,0 H${g.w - o} L${g.w},${g.h / 2} L${g.w - o},${g.h} H0 L${o},${g.h / 2} Z` : `M0,0 H${g.w - o} L${g.w},${g.h / 2} L${g.w - o},${g.h} H0 Z`; }
    if (path) {
      if (rot) { const cx = g.x + g.w / 2, cy = g.y + g.h / 2; page.pushOperators(PDFLib.pushGraphicsState()); page.pushOperators(PDFLib.concatTransformationMatrix(1, 0, 0, 1, cx, H - cy), PDFLib.rotateDegrees(rot), PDFLib.concatTransformationMatrix(1, 0, 0, 1, -cx, -(H - cy))); }
      page.drawSvgPath(path, Object.assign({ x: g.x, y: H - g.y }, common));
      if (rot) page.pushOperators(PDFLib.popGraphicsState());
      return;
    }
    const pos = rotatedOrigin(g.x, y, g.w, g.h, rot);
    page.drawRectangle(Object.assign({ x: pos.x, y: pos.y, width: g.w, height: g.h, rotate: degrees(rot) }, common));
  }
  async drawShape(page, ctx, part, sp, tf, inherited) {
    const ph = this.phOf(sp);
    const chain = [];
    if (ph && part === ctx.slide) { const l = this.findPh(ctx.layout, ph); const m = this.findPh(ctx.master, ph) || (l ? this.findPh(ctx.master, this.phOf(l)) : null); if (m) chain.push(m); if (l) chain.push(l); }
    else if (ph && part === ctx.layout) { const m = this.findPh(ctx.master, ph); if (m) chain.push(m); }
    chain.push(sp);
    let xf = null;
    for (const c of chain) { const x = this.xfrmOf(c); if (x && xkid(x, "off")) xf = x; }
    const g0 = this.geom(xf);
    if (!g0) return;
    const g = tf(g0);
    const spPr = xkid(sp, "spPr");
    const style = xkid(sp, "style");
    const pg = xkid(spPr, "prstGeom");
    const kind = pg ? xattr(pg, "prst") : (xkid(spPr, "custGeom") ? "rect" : "rect");
    const fill = this.fillOf(spPr, style, ctx);
    const line = this.lineOf(spPr, style, ctx);
    const bf = xkid(spPr, "blipFill");
    if (bf) { const bl = xkid(bf, "blip"); const rel = bl && part.rels[xrid(bl, "embed")]; if (rel) { const im = await this.image(rel.target); if (im) this.drawImg(page, im, g); } }
    this.drawGeom(page, kind, g, fill, line);
    await this.drawText(page, ctx, sp, chain, ph, g, style);
  }
  drawImg(page, im, g) {
    const y = this.H - g.y - g.h;
    const rot = g.rot ? -g.rot : 0;
    const pos = rotatedOrigin(g.x, y, g.w, g.h, rot);
    page.drawImage(im, { x: pos.x, y: pos.y, width: g.w, height: g.h, rotate: degrees(rot) });
  }
  async drawPic(page, ctx, part, pic, tf) {
    let xf = this.xfrmOf(pic);
    const ph = this.phOf(pic);
    if ((!xf || !xkid(xf, "off")) && ph) { const l = this.findPh(ctx.layout, ph); if (l) xf = this.xfrmOf(l); }
    const g0 = this.geom(xf); if (!g0) return;
    const g = tf(g0);
    const bf = xkid(pic, "blipFill"), bl = xkid(bf, "blip");
    const rel = bl && part.rels[xrid(bl, "embed")];
    if (!rel) return;
    const sr = xkid(bf, "srcRect");
    let crop = null;
    if (sr) { const v = k => (+xattr(sr, k) || 0) / 100000; crop = { l: v("l"), t: v("t"), r: v("r"), b: v("b") }; if (!crop.l && !crop.t && !crop.r && !crop.b) crop = null; }
    const im = await this.image(rel.target, crop);
    if (im) this.drawImg(page, im, g);
    const ln = this.lineOf(xkid(pic, "spPr"), xkid(pic, "style"), ctx);
    if (ln) this.drawGeom(page, "rect", g, null, ln);
  }
  async drawFrame(page, ctx, part, fr, tf) {
    const xf = xkid(fr, "xfrm");
    const g0 = this.geom(xf); if (!g0) return;
    const g = tf(g0);
    const tbl = xdesc(fr, "tbl");
    if (!tbl) return;
    const cols = xdescAll(xkid(tbl, "tblGrid"), "gridCol").map(c => +xattr(c, "w") / EMU);
    let y = g.y;
    const fw = this.fw;
    for (const tr of xkids(tbl, "tr")) {
      let x = g.x, ci = 0;
      const rh = (+xattr(tr, "h") || 370840) / EMU;
      const cells = [];
      let maxH = rh;
      for (const tc of xkids(tr, "tc")) {
        const span = +xattr(tc, "gridSpan") || 1;
        const w = cols.slice(ci, ci + span).reduce((a, b) => a + b, 0) || 50;
        ci += span;
        if (xattr(tc, "hMerge") === "1" || xattr(tc, "vMerge") === "1") { x += w; continue; }
        const blocks = this.paraBlocks(ctx, tc, [], null, 1);
        const prep = await fw.prepare(blocks, Math.max(10, w - 10));
        maxH = Math.max(maxH, prep.h + 8);
        const tcPr = xkid(tc, "tcPr");
        cells.push({ x, w, prep, fill: tcPr ? this.fillOf(tcPr, null, ctx) : null });
        x += w;
      }
      for (const c of cells) {
        if (c.fill) page.drawRectangle({ x: c.x, y: this.H - y - maxH, width: c.w, height: maxH, color: rgb(...c.fill) });
        page.drawRectangle({ x: c.x, y: this.H - y - maxH, width: c.w, height: maxH, borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.5 });
        c.prep.draw(page, c.x + 5, y + 4);
      }
      y += maxH;
    }
  }
  paraBlocks(ctx, sp, chain, ph, scale) {
    const tb = xkid(sp, "txBody");
    if (!tb) return [];
    const blocks = [];
    let num = 0;
    for (const p of xkids(tb, "p")) {
      const pPr = xkid(p, "pPr");
      const lvl = (+xattr(pPr, "lvl") || 0) + 1;
      const st = this.styleLevel(ctx, ph, lvl, chain);
      const algn = xattr(pPr, "algn") || st.algn || "l";
      let bu = st.bu;
      if (ph && (/title|ctrTitle|subTitle|dt|ftr|sldNum/.test(ph.type))) bu = st.bu && pPr && xkid(pPr, "buChar") ? st.bu : null;
      if (pPr) { if (xkid(pPr, "buNone")) bu = null; else if (xkid(pPr, "buChar")) bu = xattr(xkid(pPr, "buChar"), "char"); else if (xkid(pPr, "buAutoNum")) bu = "#"; }
      if (!ph && !(pPr && (xkid(pPr, "buChar") || xkid(pPr, "buAutoNum")))) bu = null;
      const runs = [];
      let firstSize = null;
      for (const r of p.children) {
        if (r.localName !== "r" && r.localName !== "fld" && r.localName !== "br") continue;
        if (r.localName === "br") { runs.push({ text: "\n", st: { size: firstSize || 18 } }); continue; }
        const rPr = xkid(r, "rPr");
        const t = xkid(r, "t"); const text = t ? t.textContent : "";
        if (!text) continue;
        let size = (rPr && xattr(rPr, "sz") ? +xattr(rPr, "sz") / 100 : st.sz || 18) * scale;
        const bold = rPr && xattr(rPr, "b") != null ? xattr(rPr, "b") === "1" : !!st.b;
        const ital = rPr && xattr(rPr, "i") != null ? xattr(rPr, "i") === "1" : !!st.i;
        const und = rPr && xattr(rPr, "u") && xattr(rPr, "u") !== "none";
        const sf = xkid(rPr, "solidFill");
        let color = sf ? this.colorFrom(sf, ctx) : ctx.textColor ? ctx.textColor : st.colorEl ? this.colorFrom(st.colorEl, ctx) : (this.colorFrom(xmlParse('<a:x xmlns:a="a"><a:schemeClr val="tx1"/></a:x>').documentElement, ctx));
        let face = xattr(xkid(rPr, "latin"), "typeface") || st.face || "";
        if (/^\+mj/.test(face)) face = ctx.fonts.major; else if (/^\+mn/.test(face)) face = ctx.fonts.minor;
        const base = xattr(rPr, "baseline");
        firstSize = firstSize || size;
        runs.push({ text, st: { size, b: bold, i: ital, u: und, color, family: familyFor(face || ctx.fonts.minor || "calibri", "calibri"), sup: base && +base > 0, sub: base && +base < 0 } });
      }
      if (!runs.length) {
        const end = xkid(p, "endParaRPr");
        const size = (end && xattr(end, "sz") ? +xattr(end, "sz") / 100 : st.sz || 18) * scale;
        blocks.push({ type: "p", runs: [{ text: " ", st: { size } }], align: "left", spaceAfter: 0 });
        continue;
      }
      if (bu === "#") { num++; bu = num + "."; } else num = 0;
      const marL = st.marL != null ? st.marL : (bu ? 22 * lvl : 0);
      blocks.push({ type: "p", runs, align: { ctr: "center", r: "right", just: "justify", dist: "justify" }[algn] || "left", indent: (pPr && xattr(pPr, "marL") != null ? +xattr(pPr, "marL") / EMU : marL), bullet: bu || null, spaceAfter: runs[0].st.size * 0.12 });
    }
    return blocks;
  }
  async drawText(page, ctx, sp, chain, ph, g, style) {
    const tb = xkid(sp, "txBody");
    if (!tb || !xdescAll(tb, "t").some(t => t.textContent.trim())) return;
    let bodyPr = null;
    for (const c of chain) { const b = xkid(xkid(c, "txBody"), "bodyPr"); if (b) bodyPr = Object.assign({}, bodyPr || {}, attrsOf(b), { _el: b }); }
    bodyPr = bodyPr || {};
    const naf = bodyPr._el ? xkid(bodyPr._el, "normAutofit") : null;
    const scale = naf && xattr(naf, "fontScale") ? +xattr(naf, "fontScale") / 100000 : 1;
    const ins = k => bodyPr[k] != null ? +bodyPr[k] / EMU : (k === "lIns" || k === "rIns" ? 7.2 : 3.6);
    const fr = xkid(style, "fontRef");
    const sctx = Object.assign({}, ctx, { textColor: fr ? this.colorFrom(fr, ctx) : null });
    const blocks = this.paraBlocks(sctx, sp, chain, ph, scale);
    const wrapNone = bodyPr.wrap === "none";
    const innerW = Math.max(10, g.w - ins("lIns") - ins("rIns"));
    const prep = await this.fw.prepare(blocks, wrapNone ? Math.max(innerW, 2000) : innerW);
    let anchor = bodyPr.anchor || (ph && /title|ctrTitle/.test(ph.type) ? "ctr" : "t");
    const innerH = g.h - ins("tIns") - ins("bIns");
    let top = g.y + ins("tIns");
    if (anchor === "ctr") top += (innerH - prep.h) / 2; else if (anchor === "b") top += innerH - prep.h;
    let left = g.x + ins("lIns");
    if (wrapNone) { /* centred text boxes that don't wrap keep their alignment around the box */ }
    prep.draw(page, left, top);
  }
  bgOf(part, ctx) {
    if (!part || !part.doc) return undefined;
    const bg = xdesc(part.doc, "bg");
    if (!bg) return undefined;
    const pr = xkid(bg, "bgPr");
    if (pr) {
      const bf = xkid(pr, "blipFill");
      if (bf) { const bl = xkid(bf, "blip"); const rel = bl && part.rels[xrid(bl, "embed")]; if (rel) return { img: rel.target }; }
      return { color: this.fillOf(pr, null, ctx) };
    }
    const ref = xkid(bg, "bgRef");
    if (ref) return { color: this.colorFrom(ref, ctx) };
    return undefined;
  }
  async render(doc, onSlide) {
    this.doc = doc;
    this.fw = new FlowWriter(doc, { size: [this.W, this.H], margin: [0, 0, 0, 0], lineH: 1.16 });
    for (let i = 0; i < this.slides.length; i++) {
      Busy.check();
      if (onSlide) onSlide(i, this.slides.length);
      const ctx = await this.ctxFor(this.slides[i]);
      const slideDoc = ctx.slide.doc;
      if (xattr(slideDoc.documentElement, "show") === "0") continue;
      const page = doc.addPage([this.W, this.H]);
      this.fw.page = page;
      const bg = this.bgOf(ctx.slide, ctx) || this.bgOf(ctx.layout, ctx) || this.bgOf(ctx.master, ctx) || { color: [1, 1, 1] };
      if (bg.color) page.drawRectangle({ x: 0, y: 0, width: this.W, height: this.H, color: rgb(...bg.color) });
      else if (bg.img) { const im = await this.image(bg.img); if (im) page.drawImage(im, { x: 0, y: 0, width: this.W, height: this.H }); }
      const id = p => p;
      const tree = d => { const t = xdesc(d, "spTree"); return t ? Array.from(t.children) : []; };
      const noPh = nodes => nodes.filter(n => !(n.localName === "sp" && this.phOf(n)) && !(n.localName === "pic" && this.phOf(n)));
      const showMaster = !ctx.layout || xattr(ctx.layout.doc.documentElement, "showMasterSp") !== "0";
      if (ctx.master && showMaster && xattr(slideDoc.documentElement, "showMasterSp") !== "0") await this.drawTree(page, ctx, ctx.master, noPh(tree(ctx.master.doc)), id);
      if (ctx.layout && xattr(slideDoc.documentElement, "showMasterSp") !== "0") await this.drawTree(page, ctx, ctx.layout, noPh(tree(ctx.layout.doc)), id);
      await this.drawTree(page, ctx, ctx.slide, tree(slideDoc), id);
      if (i % 3 === 2) await tick();
    }
  }
}
function attrsOf(el) { const o = {}; for (const a of el.attributes) o[a.localName] = a.value; return o; }
function hexTo3(hex) { const n = parseInt(String(hex || "000000").slice(-6), 16) || 0; return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }
/* pdf-lib turns shapes around their lower-left corner; PowerPoint turns them around their centre. */
function rotatedOrigin(x, y, w, hh, rotDeg) {
  if (!rotDeg) return { x, y };
  const a = rotDeg * Math.PI / 180, cx = x + w / 2, cy = y + hh / 2;
  const dx = -w / 2, dy = -hh / 2;
  return { x: cx + dx * Math.cos(a) - dy * Math.sin(a), y: cy + dx * Math.sin(a) + dy * Math.cos(a) };
}
async function pptToPdf(f) {
  if (fileExt(f.name) !== "pptx") throw new Error(f.name + " is an old or different PowerPoint format. Save it as .pptx first.");
  await need("jszip");
  const zip = await JSZip.loadAsync(await readBytes(f));
  const r = new PptxRenderer(zip);
  await r.load();
  if (!r.slides.length) throw new Error("No slides found in " + f.name + ".");
  const doc = await PDFDocument.create();
  await r.render(doc, (i, n) => Busy.step(i, n, "Slide"));
  doc.setTitle(baseName(f.name));
  return savePdf(doc);
}

/* ---------- Writing .docx files ---------- */
async function buildDocx(o) {
  await need("jszip");
  const zip = new JSZip();
  const imgs = o.images || [];
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`);
  const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  zip.file("docProps/core.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlEsc(o.title || "")}</dc:title><dc:creator>FreeDF</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>`);
  let rels = `<Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`;
  imgs.forEach((im, i) => { zip.file(`word/media/img${i + 1}.${im.ext}`, im.bytes); rels += `<Relationship Id="rIdI${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/img${i + 1}.${im.ext}"/>`; });
  zip.file("word/_rels/document.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`);
  const hs = (id, name, sz, extra) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/>${extra || ""}</w:pPr><w:rPr><w:b/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:style>`;
  zip.file("word/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${o.font || "Calibri"}" w:hAnsi="${o.font || "Calibri"}" w:cs="${o.font || "Calibri"}" w:eastAsia="${o.font || "Calibri"}"/><w:sz w:val="${Math.round((o.base || 11) * 2)}"/><w:szCs w:val="${Math.round((o.base || 11) * 2)}"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${hs("Heading1", "heading 1", 32)}${hs("Heading2", "heading 2", 28)}${hs("Heading3", "heading 3", 24)}${hs("Heading4", "heading 4", 22)}<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="360" w:hanging="360"/><w:spacing w:after="60"/></w:pPr></w:style></w:styles>`);
  zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${o.body}${o.sect || ""}</w:body></w:document>`);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
function docxRun(text, st) {
  st = st || {};
  let pr = "";
  if (st.b) pr += "<w:b/>"; if (st.i) pr += "<w:i/>"; if (st.u) pr += '<w:u w:val="single"/>';
  if (st.mono) pr += '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>';
  if (st.size) pr += `<w:sz w:val="${Math.round(st.size * 2)}"/><w:szCs w:val="${Math.round(st.size * 2)}"/>`;
  return `<w:r>${pr ? "<w:rPr>" + pr + "</w:rPr>" : ""}<w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r>`;
}
function docxImage(relId, idx, wPt, hPt) {
  const cx = Math.round(wPt * EMU), cy = Math.round(hPt * EMU);
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${idx}" name="Picture ${idx}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${idx}" name="Picture ${idx}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}
function sectXml(wPt, hPt, m) {
  const t = v => Math.round(v * 20);
  return `<w:sectPr><w:pgSz w:w="${t(wPt)}" w:h="${t(hPt)}"${wPt > hPt ? ' w:orient="landscape"' : ""}/><w:pgMar w:top="${t(m[0])}" w:right="${t(m[1])}" w:bottom="${t(m[2])}" w:left="${t(m[3])}" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr>`;
}

/* ---------- PDF to Word ---------- */
async function pdfToWord(f, opts) {
  opts = opts || {};
  const d = await pjsDoc(f);
  const first = await d.getPage(1);
  const vp = first.getViewport({ scale: 1 });
  if (opts.mode === "image") {
    const images = [];
    let body = "", lastVp = vp;
    for (let i = 1; i <= d.numPages; i++) {
      Busy.check(); Busy.step(i - 1, d.numPages);
      const p = await d.getPage(i);
      const v = p.getViewport({ scale: 1 });
      const c = await renderPage(p, safeScale(v.width, v.height, 2));
      images.push({ ext: "jpeg", bytes: await canvasBytes(c, "image/jpeg", 0.88) });
      // Each page is its own section, so mixed page sizes and orientations carry over.
      const sect = i < d.numPages ? sectXml(v.width, v.height, [0, 0, 0, 0]) : "";
      body += `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>${sect}</w:pPr>${docxImage("rIdI" + i, i, v.width - 1, v.height - 3)}</w:p>`;
      if (i === d.numPages) lastVp = v;
      c.width = c.height = 1; p.cleanup();
    }
    return buildDocx({ body, images, sect: sectXml(lastVp.width, lastVp.height, [0, 0, 0, 0]), title: baseName(f.name) });
  }
  const pages = await docPages(f, { fonts: true, ocr: opts.ocr !== false, progress: (k, n, s) => { Busy.step(k, n); if (s) Busy.sub(s); } });
  const body = bodySize(pages);
  let xml = "";
  let minX = Infinity;
  for (const p of pages) for (const L of p.lines) minX = Math.min(minX, L.x0);
  const leftM = clamp(isFinite(minX) ? minX : 72, 36, 90);
  pages.forEach((p, pi) => {
    const blocks = toBlocks(p, body);
    for (const b of blocks) {
      const style = { h1: "Heading1", h2: "Heading2", h3: "Heading3", h4: "Heading4", li: "ListParagraph" }[b.kind];
      const cw = p.w - leftM * 2;
      const lineW = Math.max(...b.lines.map(L => L.x1)) - b.x0;
      const center = b.lines.length <= 2 && lineW < cw * 0.7 && Math.abs((b.x0 + lineW / 2) - p.w / 2) < p.w * 0.06;
      let ppr = (style ? `<w:pStyle w:val="${style}"/>` : "") + (center ? '<w:jc w:val="center"/>' : "");
      const ind = b.kind === "p" ? b.x0 - leftM : 0;
      if (ind > 12 && !center) ppr += `<w:ind w:left="${Math.round(ind * 20)}"/>`;
      let runs = "";
      b.lines.forEach((L, li) => {
        let t = L.text;
        if (li < b.lines.length - 1) { if (/[A-Za-z]-$/.test(t) && /^[a-z]/.test(b.lines[li + 1].text)) t = t.slice(0, -1); else t += " "; }
        if (li === 0 && b.kind === "li") t = t.replace(BULLET_RE, m => /\d|[a-z][.)]/i.test(m.trim()) && !/^[\-–*]/.test(m) ? m : "•\t");
        const headingSized = /^h[123]$/.test(b.kind);
        runs += docxRun(t.replace(/\t/g, "    "), { b: L.bold && !headingSized, i: L.italic, mono: L.mono, size: headingSized ? null : Math.round(L.size * 2) / 2 });
      });
      xml += `<w:p>${ppr ? "<w:pPr>" + ppr + "</w:pPr>" : ""}${runs}</w:p>`;
    }
    if (pi < pages.length - 1) xml += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
  });
  if (!xml) xml = "<w:p/>";
  return buildDocx({ body: xml, base: Math.round(body * 2) / 2, sect: sectXml(vp.width, vp.height, [54, leftM, 54, leftM]), title: baseName(f.name), ocrUsed: pages.ocrUsed });
}

/* ---------- PDF to Excel ---------- */
function lineCells(L) {
  const cells = [];
  let cur = null;
  for (const it of L.items) {
    const gap = cur ? it.x - cur.x1 : 0;
    if (cur && gap < Math.max(it.size * 0.9, 4)) { cur.text += (gap > it.size * 0.15 && !/\s$/.test(cur.text) ? " " : "") + it.str; cur.x1 = Math.max(cur.x1, it.x + it.w); }
    else { cur = { text: it.str, x0: it.x, x1: it.x + it.w, size: it.size }; cells.push(cur); }
  }
  cells.forEach(c => { c.text = c.text.replace(/\s+/g, " ").trim(); });
  return cells.filter(c => c.text);
}
function pageTable(p) {
  const lines = p.lines.slice().sort((a, b) => a.top - b.top);
  const rows = lines.map(L => ({ L, cells: lineCells(L) }));
  // Columns come from cells that line up across rows. Long single-cell lines (titles) don't define columns.
  const cols = [];
  // Only rows that look like table rows (several separate cells, not just a bullet and its text) shape the columns.
  rows.forEach(r => { r.table = r.cells.length >= 2 && !(r.cells.length === 2 && r.cells[0].text.length <= 2); });
  for (const r of rows) {
    if (!r.table) continue;
    for (const c of r.cells) {
      let hit = cols.find(k => c.x0 < k.x1 + 2 && c.x1 > k.x0 - 2);
      if (hit) { hit.x0 = Math.min(hit.x0, c.x0); hit.x1 = Math.max(hit.x1, c.x1); hit.n++; }
      else cols.push({ x0: c.x0, x1: c.x1, n: 1 });
    }
  }
  cols.sort((a, b) => a.x0 - b.x0);
  for (let i = 0; i < cols.length - 1; i++) { if (cols[i + 1].x0 < cols[i].x1) { cols[i].x1 = Math.max(cols[i].x1, cols[i + 1].x1); cols[i].n += cols[i + 1].n; cols.splice(i + 1, 1); i--; } }
  if (!cols.length) cols.push({ x0: 0, x1: p.w, n: 1 });
  const grid = rows.map(r => {
    const out = new Array(cols.length).fill("");
    if (!r.table) { out[0] = r.cells.map(c => c.text).join(" "); return out; }
    for (const c of r.cells) {
      let best = 0, bo = -Infinity;
      cols.forEach((k, i) => { const ov = Math.min(c.x1, k.x1) - Math.max(c.x0, k.x0); const score = ov > 0 ? ov : -Math.abs((c.x0 + c.x1) / 2 - (k.x0 + k.x1) / 2) - 1000; if (score > bo) { bo = score; best = i; } });
      out[best] = out[best] ? out[best] + " " + c.text : c.text;
    }
    return out;
  });
  return grid;
}
function cellValue(s) {
  const t = String(s).trim();
  const m = /^(\()?(-)?([$€£¥])?\s?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?(\))?(%)?$/.exec(t);
  if (m && !(m[1] && !m[7]) && !/^0\d/.test(m[4])) {
    let v = parseFloat((m[4] + (m[6] || "")).replace(/,/g, ""));
    if (m[1] || m[2]) v = -v;
    if (m[8]) return { v: v / 100, t: "n", z: "0.00%" };
    if (m[3]) return { v, t: "n", z: m[3] + "#,##0.00" };
    return { v, t: "n", z: m[6] ? "#,##0.00" : (m[5] ? "#,##0" : "General") };
  }
  return { v: t, t: "s" };
}
async function pdfToExcel(f, opts) {
  opts = opts || {};
  await need("xlsx");
  const pages = await docPages(f, { ocr: opts.ocr !== false, progress: (k, n, s) => { Busy.step(k, n); if (s) Busy.sub(s); } });
  const wb = XLSX.utils.book_new();
  const toSheet = grid => {
    const ws = {};
    let maxC = 0;
    const widths = [];
    grid.forEach((row, r) => row.forEach((s, c) => {
      if (s === "" || s == null) return;
      const cv = cellValue(s);
      ws[XLSX.utils.encode_cell({ r, c })] = cv;
      maxC = Math.max(maxC, c);
      widths[c] = Math.max(widths[c] || 6, Math.min(60, String(s).length + 2));
    }));
    ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(0, grid.length - 1), c: maxC } });
    ws["!cols"] = widths.map(w => ({ wch: w || 8 }));
    return ws;
  };
  if (opts.oneSheet) {
    let all = [];
    pages.forEach((p, i) => { const g = pageTable(p); if (i && g.length) all.push([]); all = all.concat(g); });
    XLSX.utils.book_append_sheet(wb, toSheet(all), "Sheet1");
  } else {
    pages.forEach(p => XLSX.utils.book_append_sheet(wb, toSheet(pageTable(p)), "Page " + p.n));
  }
  const data = XLSX.write(wb, { type: "array", bookType: "xlsx", compression: true });
  return { bytes: new Uint8Array(data), ocrUsed: pages.ocrUsed };
}

/* ---------- PDF to PowerPoint ---------- */
async function pdfToPpt(f, opts) {
  opts = opts || {};
  await need("pptx");
  const d = await pjsDoc(f);
  const p1 = await d.getPage(1);
  const v1 = p1.getViewport({ scale: 1 });
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "PDF", width: v1.width / 72, height: v1.height / 72 });
  pptx.layout = "PDF";
  pptx.title = baseName(f.name);
  for (let i = 1; i <= d.numPages; i++) {
    Busy.check(); Busy.step(i - 1, d.numPages);
    const page = await d.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const slide = pptx.addSlide();
    const sx = v1.width / vp.width, sy = v1.height / vp.height;
    const P = await pageLines(page, { fonts: opts.mode === "text" });
    if (opts.mode === "text") {
      const blocks = toBlocks(P, bodySize([P]));
      for (const b of blocks) {
        const x1 = Math.max(...b.lines.map(L => L.x1));
        slide.addText(b.text, { x: b.x0 * sx / 72, y: b.top * sy / 72, w: Math.max(0.5, (x1 - b.x0) * sx * 1.08 / 72 + 0.2), h: Math.max(0.25, (b.bottom - b.top) * sy / 72 + 0.05), fontSize: Math.max(6, Math.round(b.size * Math.min(sx, sy))), bold: b.bold || /^h/.test(b.kind), italic: b.italic, fontFace: "Arial", color: "1A1A1A", margin: 0, valign: "top", fit: "none", wrap: b.lines.length > 1 });
      }
    } else {
      const c = await renderPage(page, safeScale(vp.width, vp.height, 2.2));
      slide.addImage({ data: c.toDataURL("image/jpeg", 0.88), x: 0, y: 0, w: v1.width / 72, h: v1.height / 72 });
      c.width = c.height = 1;
      const txt = P.lines.map(L => L.text).join("\n");
      if (txt) slide.addNotes(txt.slice(0, 20000));
    }
    page.cleanup();
  }
  return new Uint8Array(await pptx.write({ outputType: "uint8array", compression: true }));
}

/* ---------- PDF to Markdown ---------- */
async function pdfToMarkdown(f, opts) {
  opts = opts || {};
  const pages = await docPages(f, { fonts: true, ocr: opts.ocr !== false, progress: (k, n, s) => { Busy.step(k, n); if (s) Busy.sub(s); } });
  const body = bodySize(pages);
  const out = [];
  pages.forEach((p, pi) => {
    const blocks = toBlocks(p, body);
    // Runs of lines that split into the same 3+ columns become a table.
    let i = 0;
    while (i < blocks.length) {
      const b = blocks[i];
      const cellsOf = bb => bb.lines.length === 1 ? lineCells(bb.lines[0]) : null;
      const c0 = cellsOf(b);
      if (c0 && c0.length >= 3) {
        let j = i; const rows = [];
        while (j < blocks.length) { const c = cellsOf(blocks[j]); if (!c || Math.abs(c.length - c0.length) > 1 || c.length < 2) break; rows.push(c.map(x => x.text)); j++; }
        if (rows.length >= 3) {
          const n = Math.max(...rows.map(r => r.length));
          const fix = r => { const a = r.slice(); while (a.length < n) a.push(""); return "| " + a.map(s => s.replace(/\|/g, "\\|")).join(" | ") + " |"; };
          out.push(fix(rows[0]), "|" + " --- |".repeat(n), ...rows.slice(1).map(fix), "");
          i = j; continue;
        }
      }
      let t = b.text.replace(/\s+/g, " ").trim();
      const em = s => b.bold && !/^h/.test(b.kind) ? "**" + s + "**" : b.italic ? "*" + s + "*" : s;
      if (b.kind === "h1") out.push("# " + t);
      else if (b.kind === "h2") out.push("## " + t);
      else if (b.kind === "h3") out.push("### " + t);
      else if (b.kind === "h4") out.push("#### " + t);
      else if (b.kind === "li") { const m = /^(\(?\d{1,3}[.)])\s+/.exec(t); out.push(m ? m[1].replace(/[()]/g, "").replace(")", ".") + " " + t.slice(m[0].length) : "- " + t.replace(BULLET_RE, "")); if (blocks[i + 1] && blocks[i + 1].kind === "li") { i++; continue; } }
      else if (b.mono) out.push("```\n" + b.lines.map(L => L.text).join("\n") + "\n```");
      else out.push(em(t));
      out.push("");
      i++;
    }
    if (opts.pageBreaks && pi < pages.length - 1) out.push("---", "");
  });
  return { text: out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n", ocrUsed: pages.ocrUsed };
}
