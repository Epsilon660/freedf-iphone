/* FlowPDF: lays out simple HTML (from Word files, web pages, sheets and reports) into real PDF pages
   with selectable text, wrapped paragraphs, lists, tables and pictures. */
"use strict";

const FLOW_BLOCK = new Set(["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "LI", "TABLE", "BLOCKQUOTE", "PRE", "HR", "SECTION", "ARTICLE", "HEADER", "FOOTER", "MAIN", "ASIDE", "FIGURE", "FIGCAPTION", "DL", "DT", "DD", "ADDRESS", "CENTER", "NAV", "FORM", "FIELDSET", "DETAILS", "SUMMARY", "BODY", "HTML", "CAPTION", "LEGEND", "HGROUP"]);
const FLOW_SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "TITLE", "META", "LINK", "IFRAME", "OBJECT", "EMBED", "SVG", "CANVAS", "VIDEO", "AUDIO", "BUTTON", "SELECT", "TEXTAREA", "MAP", "INPUT", "DIALOG"]);
const H_SIZES = { H1: 2.0, H2: 1.6, H3: 1.3, H4: 1.12, H5: 1.0, H6: 0.9 };

function cssColor(s) {
  if (!s) return null;
  s = String(s).trim().toLowerCase();
  const named = { black: "#000000", white: "#ffffff", red: "#ff0000", blue: "#0000ff", green: "#008000", gray: "#808080", grey: "#808080", yellow: "#ffff00", navy: "#000080", maroon: "#800000", purple: "#800080", orange: "#ffa500", teal: "#008080", silver: "#c0c0c0" };
  if (named[s]) s = named[s];
  let m;
  if ((m = /^#([0-9a-f]{3})$/.exec(s))) s = "#" + m[1].split("").map(c => c + c).join("");
  if ((m = /^#([0-9a-f]{6})$/.exec(s))) { const n = parseInt(m[1], 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }
  if ((m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?/.exec(s))) { if (m[4] != null && +m[4] === 0) return null; return [m[1] / 255, m[2] / 255, m[3] / 255]; }
  return null;
}
function cssSize(s, base) {
  if (!s) return null;
  const m = /^([\d.]+)\s*(pt|px|em|rem|%)?$/.exec(String(s).trim());
  if (!m) { const kw = { "xx-small": 0.6, "x-small": 0.75, small: 0.89, medium: 1, large: 1.2, "x-large": 1.5, "xx-large": 2, smaller: 0.85, larger: 1.2 }; return kw[s] ? kw[s] * base : null; }
  const v = +m[1];
  if (m[2] === "pt") return v;
  if (m[2] === "px" || !m[2]) return v * 0.75;
  if (m[2] === "%") return base * v / 100;
  return base * v;
}
function familyFor(css, fallback) {
  const s = String(css || "").toLowerCase();
  if (!s) return fallback;
  if (/calibri|carlito/.test(s)) return "calibri";
  if (/cambria|caladea/.test(s)) return "cambria";
  if (/mono|courier|consolas|menlo|code/.test(s)) return "mono";
  if (/times|georgia|garamond|serif|book antiqua|palatino/.test(s) && !/sans/.test(s)) return "serif";
  if (/arial|helvetica|sans|verdana|tahoma|segoe|roboto|open sans|inter/.test(s)) return "sans";
  return fallback;
}

/* ---------- HTML to a list of blocks ---------- */
class FlowBuilder {
  constructor(base) { this.base = base; this.blocks = []; this.cur = null; this.lists = []; }
  flush() { if (this.cur) { const r = this.cur.runs; while (r.length && /^\s*$/.test(r[r.length - 1].text) && r[r.length - 1].text !== "\n") r.pop(); if (r.some(x => x.text.trim() || x.img)) this.blocks.push(this.cur); } this.cur = null; }
  para(bc) {
    if (!this.cur) {
      this.cur = { type: "p", runs: [], indent: bc.indent || 0, align: bc.align || "left", spaceBefore: bc.spaceBefore || 0, spaceAfter: bc.spaceAfter == null ? this.base * 0.5 : bc.spaceAfter, quote: bc.quote, keep: bc.keep, bg: bc.bg, size: bc.size };
      if (bc.bullet && bc.bullet.pending) { this.cur.bullet = bc.bullet.text; bc.bullet.pending = false; }
    }
    return this.cur;
  }
  text(t, st, bc) {
    if (!bc.pre) {
      t = t.replace(/[\s ]+/g, m => / /.test(m) && !/[\n\t ]/.test(m) ? " " : " ");
      const p = this.cur;
      const last = p && p.runs.length ? p.runs[p.runs.length - 1].text : "";
      if ((!p || !p.runs.length || /[ \n]$/.test(last)) && t.startsWith(" ")) t = t.slice(1);
      if (!t) return;
    }
    this.para(bc).runs.push({ text: t, st });
  }
  walk(node, st, bc) {
    if (node.nodeType === 3) { this.text(node.nodeValue, st, bc); return; }
    if (node.nodeType !== 1) return;
    const tag = node.tagName.toUpperCase();
    if (FLOW_SKIP.has(tag)) return;
    if (node.getAttribute && /display\s*:\s*none/i.test(node.getAttribute("style") || "")) return;
    if (node.hidden) return;
    const css = node.style || {};
    let s = Object.assign({}, st);
    const fw = css.fontWeight; if (fw === "bold" || +fw >= 600) s.b = true; else if (fw === "normal" || (+fw && +fw < 600)) s.b = false;
    if (css.fontStyle === "italic" || css.fontStyle === "oblique") s.i = true;
    const td = (css.textDecoration || css.textDecorationLine || "");
    if (/underline/.test(td)) s.u = true; if (/line-through/.test(td)) s.s = true;
    if (css.color) { const c = cssColor(css.color); if (c) s.color = c; }
    if (css.fontSize) { const z = cssSize(css.fontSize, s.size); if (z) s.size = clamp(z, 4, 72); }
    if (css.fontFamily) s.family = familyFor(css.fontFamily, s.family);
    if (css.backgroundColor && tag !== "TD" && tag !== "TH" && !FLOW_BLOCK.has(tag)) { const c = cssColor(css.backgroundColor); if (c) s.bg = c; }
    switch (tag) {
      case "B": case "STRONG": s.b = true; break;
      case "I": case "EM": case "CITE": case "VAR": case "DFN": s.i = true; break;
      case "U": case "INS": s.u = true; break;
      case "S": case "STRIKE": case "DEL": s.s = true; break;
      case "CODE": case "KBD": case "SAMP": case "TT": s.family = "mono"; s.size = s.size * 0.92; break;
      case "SUP": s.sup = true; break;
      case "SUB": s.sub = true; break;
      case "SMALL": s.size = s.size * 0.85; break;
      case "BIG": s.size = s.size * 1.2; break;
      case "MARK": s.bg = [1, 0.95, 0.5]; break;
      case "A": if (node.getAttribute("href") && !/^#/.test(node.getAttribute("href"))) { s.color = s.color || [0.08, 0.33, 0.75]; s.u = true; } break;
      case "FONT": { const c = cssColor(node.getAttribute("color")); if (c) s.color = c; if (node.getAttribute("face")) s.family = familyFor(node.getAttribute("face"), s.family); break; }
    }
    if (tag === "BR") { this.para(bc).runs.push({ text: "\n", st: s }); return; }
    if (tag === "IMG") {
      const src = node.getAttribute("src");
      if (!src) return;
      const w = +node.getAttribute("width") || cssSize(css.width, 12) / 0.75 || 0, hh = +node.getAttribute("height") || cssSize(css.height, 12) / 0.75 || 0;
      this.flush();
      this.blocks.push({ type: "img", src, w, h: hh, indent: bc.indent || 0, align: bc.align || "left" });
      return;
    }
    if (!FLOW_BLOCK.has(tag) && tag !== "TR" && tag !== "TD" && tag !== "TH") {
      for (const k of node.childNodes) this.walk(k, s, bc);
      return;
    }
    let b = Object.assign({}, bc);
    b.spaceBefore = 0; b.spaceAfter = null;
    const align = css.textAlign || node.getAttribute("align");
    if (align && /^(left|right|center|justify)$/.test(align)) b.align = align;
    if (tag === "CENTER") b.align = "center";
    if (css.marginLeft) { const ml = cssSize(css.marginLeft, s.size); if (ml) b.indent = (b.indent || 0) + clamp(ml, 0, 200); }
    if (css.backgroundColor) { const c = cssColor(css.backgroundColor); if (c && !(c[0] > 0.97 && c[1] > 0.97 && c[2] > 0.97)) b.bg = c; }
    if (/always|page/.test(css.pageBreakBefore || css.breakBefore || "")) { this.flush(); this.blocks.push({ type: "break" }); }
    if (H_SIZES[tag]) {
      this.flush();
      s.b = true; s.size = this.base * H_SIZES[tag] * (s.size / this.base);
      b.spaceBefore = s.size * 0.55; b.spaceAfter = s.size * 0.3; b.keep = true;
      for (const k of node.childNodes) this.walk(k, s, b);
      this.flush();
      return;
    }
    switch (tag) {
      case "UL": case "OL": {
        this.flush();
        const start = +node.getAttribute("start") || 1;
        this.lists.push({ ol: tag === "OL", n: start, type: node.getAttribute("type") || "" });
        b.indent = (bc.indent || 0) + 18;
        b.spaceAfter = 0;
        for (const k of node.childNodes) this.walk(k, s, b);
        this.lists.pop();
        this.flush();
        if (this.blocks.length && !this.lists.length) { const lb = this.blocks[this.blocks.length - 1]; if (lb.type === "p") lb.spaceAfter = Math.max(lb.spaceAfter || 0, this.base * 0.5); }
        return;
      }
      case "LI": {
        this.flush();
        const L = this.lists[this.lists.length - 1];
        const depth = Math.max(0, this.lists.length - 1);
        let bullet = ["•", "◦", "▪"][depth % 3];
        if (L && L.ol) { bullet = L.type === "a" ? String.fromCharCode(96 + ((L.n - 1) % 26) + 1) + "." : L.type === "A" ? String.fromCharCode(64 + ((L.n - 1) % 26) + 1) + "." : L.type === "i" ? roman(L.n).toLowerCase() + "." : L.n + "."; L.n++; }
        b.bullet = { text: bullet, pending: true };
        b.spaceAfter = s.size * 0.25;
        b.indent = Math.max(bc.indent || 0, 18);
        for (const k of node.childNodes) this.walk(k, s, b);
        this.flush();
        return;
      }
      case "BLOCKQUOTE": this.flush(); b.indent = (bc.indent || 0) + 18; b.quote = true; s.i = true; for (const k of node.childNodes) this.walk(k, s, b); this.flush(); return;
      case "PRE": {
        this.flush();
        const txt = node.textContent.replace(/\r\n?/g, "\n").replace(/\n$/, "");
        this.blocks.push({ type: "pre", text: txt, st: Object.assign({}, s, { family: "mono", size: s.size * 0.88 }), indent: b.indent || 0 });
        return;
      }
      case "HR": this.flush(); this.blocks.push({ type: "hr", indent: b.indent || 0 }); return;
      case "TABLE": this.flush(); this.blocks.push(this.table(node, s, b)); return;
      case "DT": s.b = true; break;
      case "DD": b.indent = (bc.indent || 0) + 18; break;
      case "FIGCAPTION": case "CAPTION": s.i = true; s.size *= 0.92; b.align = b.align === "left" ? "center" : b.align; break;
      case "P": b.spaceAfter = s.size * 0.6; break;
    }
    this.flush();
    for (const k of node.childNodes) this.walk(k, s, b);
    this.flush();
    if (tag === "DIV" || tag === "SECTION" || tag === "ARTICLE") {
      const lb = this.blocks[this.blocks.length - 1];
      if (lb && lb.type === "p" && lb.spaceAfter < s.size * 0.25) lb.spaceAfter = s.size * 0.25;
    }
  }
  table(node, s, bc) {
    const rows = [];
    const grab = el => { for (const k of el.children) { const t = k.tagName.toUpperCase(); if (t === "TR") rows.push({ el: k, head: el.tagName.toUpperCase() === "THEAD" }); else if (t === "THEAD" || t === "TBODY" || t === "TFOOT") grab(k); } };
    grab(node);
    const out = { type: "table", rows: [], indent: bc.indent || 0, border: node.getAttribute("border") !== "0" };
    const occupied = [];
    rows.forEach((r, ri) => {
      const cells = [];
      let col = 0;
      occupied[ri] = occupied[ri] || [];
      for (const c of r.el.children) {
        const t = c.tagName.toUpperCase(); if (t !== "TD" && t !== "TH") continue;
        while (occupied[ri][col]) col++;
        const cs = clamp(+c.getAttribute("colspan") || 1, 1, 50), rs = clamp(+c.getAttribute("rowspan") || 1, 1, 50);
        for (let a = 0; a < rs; a++) { occupied[ri + a] = occupied[ri + a] || []; for (let k = 0; k < cs; k++) occupied[ri + a][col + k] = true; }
        const sub = new FlowBuilder(this.base);
        const cst = Object.assign({}, s, t === "TH" ? { b: true } : {});
        const cb = { indent: 0, align: c.style.textAlign || c.getAttribute("align") || (t === "TH" ? "left" : "left"), spaceAfter: 0 };
        for (const k of c.childNodes) sub.walk(k, cst, cb);
        sub.flush();
        sub.blocks.forEach((bb, i) => { if (bb.type === "p" && i === sub.blocks.length - 1) bb.spaceAfter = 0; });
        const bg = cssColor(c.style.backgroundColor || c.getAttribute("bgcolor"));
        cells.push({ col, cs, rs, blocks: sub.blocks, head: t === "TH" || r.head, bg, valign: c.style.verticalAlign || c.getAttribute("valign") || "top" });
        col += cs;
      }
      out.rows.push({ cells, head: r.head || (cells.length && cells.every(c => c.head)) });
    });
    out.cols = Math.max(1, ...occupied.map(r => r ? r.length : 0));
    return out;
  }
}
function roman(n) { const m = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]]; let s = ""; for (const [v, r] of m) while (n >= v) { s += r; n -= v; } return s; }

/* ---------- Layout and drawing ---------- */
class FlowWriter {
  constructor(doc, o) {
    this.doc = doc;
    this.o = Object.assign({ size: PAGE_SIZES.letter, margin: [54, 54, 54, 54], family: "sans", base: 11, lineH: 1.28, pageNumbers: false, loadImage: null }, o || {});
    this.fs = fontSet(doc);
    this.W = this.o.size[0]; this.H = this.o.size[1];
    const [mt, mr, mb, ml] = this.o.margin;
    this.mt = mt; this.mr = mr; this.mb = mb; this.ml = ml;
    this.cw = this.W - ml - mr;
    this.page = null; this.y = 0; this.pages = [];
    this.wcache = new Map();
  }
  newPage() { this.page = this.doc.addPage([this.W, this.H]); this.pages.push(this.page); this.y = this.mt; return this.page; }
  room() { return this.H - this.mb - this.y; }
  async font(st) { return this.fs.get(st.family || this.o.family, !!st.b, !!st.i); }
  width(font, size, text) {
    let m = this.wcache.get(font); if (!m) { m = new Map(); this.wcache.set(font, m); }
    let w = m.get(text);
    if (w == null) { try { w = font.widthOfTextAtSize(text, 1000) / 1000; } catch (e) { w = text.length * 0.5; } m.set(text, w); }
    return w * size;
  }
  /* Breaks a paragraph's runs into lines that fit a width. */
  async lines(block, width) {
    const toks = [];
    for (const r of block.runs) {
      const st = r.st, font = await this.font(st);
      let size = st.size, raise = 0;
      if (st.sup) { raise = size * 0.33; size *= 0.7; } else if (st.sub) { raise = -size * 0.15; size *= 0.7; }
      const text = r.text.split("\n").map(t => safeText(font, t)).join("\n");
      for (const part of text.split(/(\n| +)/)) {
        if (!part) continue;
        if (part === "\n") { toks.push({ nl: true, size, st }); continue; }
        const sp = /^ +$/.test(part);
        toks.push({ text: part, sp, font, size, st, raise, w: this.width(font, size, part) });
      }
    }
    const lines = [];
    let line = { items: [], w: 0 };
    const push = hard => {
      while (line.items.length && line.items[line.items.length - 1].sp) { line.w -= line.items.pop().w; }
      const sizes = line.items.map(i => i.size);
      const mx = sizes.length ? Math.max(...sizes) : (block.runs[0] ? block.runs[0].st.size : this.o.base);
      line.h = mx * this.o.lineH; line.asc = mx * 0.86; line.hard = hard;
      lines.push(line); line = { items: [], w: 0 };
    };
    for (const t of toks) {
      if (t.nl) { push(true); continue; }
      if (t.sp) { if (line.items.length || block.pre) { line.items.push(t); line.w += t.w; } continue; }
      if (line.w + t.w > width + 0.01 && line.items.some(i => !i.sp)) push(false);
      if (t.w > width) {
        // A word longer than the line is split.
        let rest = t.text;
        while (rest) {
          let n = rest.length;
          while (n > 1 && this.width(t.font, t.size, rest.slice(0, n)) > width - line.w) n--;
          const piece = rest.slice(0, n);
          const it = Object.assign({}, t, { text: piece, w: this.width(t.font, t.size, piece) });
          line.items.push(it); line.w += it.w; rest = rest.slice(n);
          if (rest) push(false);
        }
        continue;
      }
      line.items.push(t); line.w += t.w;
    }
    if (line.items.length || !lines.length) push(true);
    return lines;
  }
  drawLine(page, line, x, yTop, width, align, isLast) {
    let off = 0, extra = 0;
    if (align === "center") off = (width - line.w) / 2;
    else if (align === "right") off = width - line.w;
    else if (align === "justify" && !line.hard && !isLast) { const n = line.items.filter(i => i.sp).length; if (n) extra = (width - line.w) / n; }
    const base = yTop + line.asc;
    let cx = x + Math.max(0, off);
    let batch = null;
    const flushB = () => {
      if (!batch) return;
      const b = batch; batch = null;
      const c = b.st.color || [0, 0, 0];
      if (b.st.bg) page.drawRectangle({ x: b.x, y: this.H - (base + b.size * 0.25), width: b.w, height: b.size * 1.12, color: rgb(...b.st.bg) });
      page.drawText(b.text, { x: b.x, y: this.H - base + b.raise, size: b.size, font: b.font, color: rgb(c[0], c[1], c[2]) });
      if (b.st.u) page.drawLine({ start: { x: b.x, y: this.H - base - b.size * 0.12 }, end: { x: b.x + b.w, y: this.H - base - b.size * 0.12 }, thickness: Math.max(0.5, b.size * 0.06), color: rgb(c[0], c[1], c[2]) });
      if (b.st.s) page.drawLine({ start: { x: b.x, y: this.H - base + b.size * 0.3 }, end: { x: b.x + b.w, y: this.H - base + b.size * 0.3 }, thickness: Math.max(0.5, b.size * 0.06), color: rgb(c[0], c[1], c[2]) });
    };
    for (const it of line.items) {
      const w = it.w + (it.sp ? extra : 0);
      if (it.sp && extra) { flushB(); cx += w; continue; }
      if (batch && batch.font === it.font && batch.size === it.size && batch.raise === it.raise && batch.st === it.st) { batch.text += it.text; batch.w += w; }
      else { flushB(); batch = { text: it.text, x: cx, w, font: it.font, size: it.size, raise: it.raise, st: it.st }; }
      cx += w;
    }
    flushB();
  }
  async image(block, maxW) {
    let bytes = null;
    const src = block.src;
    try {
      if (/^data:/.test(src)) { const b64 = src.slice(src.indexOf(",") + 1); bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); }
      else if (this.o.loadImage) bytes = await this.o.loadImage(src);
    } catch (e) { bytes = null; }
    if (!bytes || bytes.length < 8) return null;
    let img = null;
    const isJpg = bytes[0] === 0xFF && bytes[1] === 0xD8, isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
    try {
      if (isJpg) img = await this.doc.embedJpg(bytes);
      else if (isPng) img = await this.doc.embedPng(bytes);
    } catch (e) { img = null; }
    if (!img) {
      try {
        const im = await loadImage(URL.createObjectURL(new Blob([bytes])));
        const c = newCanvas(im.naturalWidth, im.naturalHeight);
        c.getContext("2d").drawImage(im, 0, 0);
        img = await this.doc.embedPng(await canvasBytes(c, "image/png"));
      } catch (e) { return null; }
    }
    let w = block.w ? block.w * 0.75 : img.width * 0.75, hh = block.h ? block.h * 0.75 : img.height * 0.75;
    if (block.w && !block.h) hh = w * img.height / img.width;
    if (block.h && !block.w) w = hh * img.width / img.height;
    const maxH = this.H - this.mt - this.mb;
    const k = Math.min(1, maxW / w, maxH / hh);
    return { img, w: w * k, h: hh * k };
  }
  /* Measures blocks for a box (table cells) and returns a draw function. */
  async prepare(blocks, width) {
    const parts = [];
    let y = 0;
    for (const b of blocks) {
      if (b.type === "p") {
        const ind = b.indent || 0;
        y += b.spaceBefore || 0;
        const ls = await this.lines(b, width - ind);
        const y0 = y;
        ls.forEach(l => { l.y = y; y += l.h; });
        parts.push({ b, ls, y0, ind, bullet: b.bullet && ls[0] && ls[0].items.length ? b.bullet : null });
        y += b.spaceAfter || 0;
      } else if (b.type === "img") {
        const im = await this.image(b, width);
        if (im) { parts.push({ b, im, y0: y }); y += im.h + 4; }
      } else if (b.type === "pre") {
        const pb = { runs: [{ text: b.text, st: b.st }], pre: true };
        const ls = await this.lines(pb, width - 8);
        const y0 = y; ls.forEach(l => { l.y = y + 4; y += l.h; }); y += 8;
        parts.push({ b, ls, y0, pre: true, hgt: y - y0 });
      } else if (b.type === "hr") { parts.push({ b, y0: y + 4 }); y += 8; }
      else if (b.type === "table") {
        const t = await this.prepTable(b, width);
        parts.push({ b, t, y0: y }); y += t.h + 4;
      }
    }
    const self = this;
    return {
      h: y,
      draw(page, x, top) {
        for (const p of parts) {
          if (p.ls && !p.pre) {
            if (p.bullet) { const l = p.ls[0], it = l.items[0]; const bt = safeText(it.font, p.bullet); const bw = self.width(it.font, it.size, bt); const c = it.st.color || [0, 0, 0]; page.drawText(bt, { x: x + p.ind - bw - Math.max(4, it.size * 0.35), y: self.H - top - l.y - l.asc, size: it.size, font: it.font, color: rgb(c[0], c[1], c[2]) }); }
            p.ls.forEach((l, i) => self.drawLine(page, l, x + p.ind, top + l.y, width - p.ind, p.b.align, i === p.ls.length - 1));
          }
          else if (p.pre) { page.drawRectangle({ x, y: self.H - top - p.y0 - p.hgt + 4, width, height: p.hgt - 4, color: rgb(0.95, 0.95, 0.95) }); p.ls.forEach(l => self.drawLine(page, l, x + 4, top + l.y, width - 8, "left")); }
          else if (p.im) page.drawImage(p.im.img, { x: x + (p.b.align === "center" ? (width - p.im.w) / 2 : p.b.align === "right" ? width - p.im.w : 0), y: self.H - top - p.y0 - p.im.h, width: p.im.w, height: p.im.h });
          else if (p.b.type === "hr") page.drawLine({ start: { x, y: self.H - top - p.y0 }, end: { x: x + width, y: self.H - top - p.y0 }, thickness: 0.6, color: rgb(0.7, 0.7, 0.7) });
          else if (p.t) p.t.rows.forEach(r => { p.t.drawRow(page, x, top + p.y0 + r.y, r); });
        }
      }
    };
  }
  async colWidths(t, width) {
    const n = t.cols, pad = 4, mins = new Array(n).fill(12), maxs = new Array(n).fill(12);
    for (const r of t.rows) for (const c of r.cells) {
      if (c.cs !== 1) continue;
      let mn = 0, mx = 0;
      for (const b of c.blocks) {
        if (b.type === "p") {
          let lineW = 0;
          for (const run of b.runs) {
            const f = await this.font(run.st);
            for (const piece of run.text.split("\n")) {
              const words = piece.split(/\s+/);
              for (const w of words) if (w) mn = Math.max(mn, Math.min(this.width(f, run.st.size, safeText(f, w)), 160));
              lineW += this.width(f, run.st.size, safeText(f, piece));
            }
            if (run.text.includes("\n")) { mx = Math.max(mx, lineW); lineW = 0; }
          }
          mx = Math.max(mx, lineW + (b.indent || 0) + (b.bullet ? 14 : 0));
        } else if (b.type === "img") { mn = Math.max(mn, 40); mx = Math.max(mx, (b.w || 200) * 0.75); }
        else { mn = Math.max(mn, 60); mx = Math.max(mx, 200); }
      }
      mins[c.col] = Math.max(mins[c.col], mn + pad * 2);
      maxs[c.col] = Math.max(maxs[c.col], mx + pad * 2 + 1);
    }
    const sumMax = maxs.reduce((a, b) => a + b, 0), sumMin = mins.reduce((a, b) => a + b, 0);
    if (sumMax <= width) return maxs;
    if (sumMin >= width) return mins.map(m => m * width / sumMin);
    const extra = width - sumMin, span = sumMax - sumMin;
    return mins.map((m, i) => m + (maxs[i] - m) * extra / span);
  }
  async prepTable(t, width) {
    const pad = 4;
    const widths = await this.colWidths(t, width);
    const xs = [0]; widths.forEach((w, i) => xs.push(xs[i] + w));
    const rows = [];
    let y = 0;
    for (const r of t.rows) {
      const cells = [];
      let rh = 0;
      for (const c of r.cells) {
        const cw = xs[Math.min(c.col + c.cs, widths.length)] - xs[c.col];
        const prep = await this.prepare(c.blocks, Math.max(8, cw - pad * 2));
        cells.push({ c, x: xs[c.col], w: cw, prep });
        rh = Math.max(rh, prep.h + pad * 2);
      }
      rh = Math.max(rh, 14);
      rows.push({ cells, h: rh, y, head: r.head });
      y += rh;
    }
    const self = this;
    const drawRow = (page, x, top, row) => {
      for (const cell of row.cells) {
        const bg = cell.c.bg || (cell.c.head ? [0.93, 0.93, 0.93] : null);
        if (bg) page.drawRectangle({ x: x + cell.x, y: self.H - top - row.h, width: cell.w, height: row.h, color: rgb(...bg) });
        let dy = pad;
        if (/middle|center/.test(cell.c.valign)) dy = (row.h - cell.prep.h) / 2;
        else if (/bottom/.test(cell.c.valign)) dy = row.h - cell.prep.h - pad;
        cell.prep.draw(page, x + cell.x + pad, top + dy);
        if (t.border !== false) page.drawRectangle({ x: x + cell.x, y: self.H - top - row.h, width: cell.w, height: row.h, borderColor: rgb(0.62, 0.62, 0.62), borderWidth: 0.5 });
      }
    };
    return { rows, h: y, w: xs[xs.length - 1], drawRow };
  }
  /* Top-level flow with page breaks. */
  async run(blocks) {
    if (!this.page) this.newPage();
    const x0 = this.ml;
    for (let bi = 0; bi < blocks.length; bi++) {
      const b = blocks[bi];
      if (Busy.token) Busy.check();
      if (bi % 40 === 0) await tick();
      if (b.type === "break") { if (this.y > this.mt + 1) this.newPage(); continue; }
      const ind = b.indent || 0, width = this.cw - ind;
      if (b.type === "p") {
        if (this.y > this.mt + 1) this.y += b.spaceBefore || 0;
        const ls = await this.lines(b, width);
        const need = b.keep ? ls.reduce((a, l) => a + l.h, 0) + this.o.base * 3 : ls[0].h;
        if (this.room() < need && this.y > this.mt + 1) this.newPage();
        ls.forEach((l, i) => {
          if (this.room() < l.h && this.y > this.mt + 1) this.newPage();
          if (b.bg) this.page.drawRectangle({ x: x0 + ind - 3, y: this.H - this.y - l.h, width: width + 6, height: l.h, color: rgb(...b.bg) });
          if (i === 0 && b.bullet) {
            const st = b.runs[0].st;
            const f = l.items.length ? l.items[0].font : null;
            if (f) { const bt = safeText(f, b.bullet); const bw = this.width(f, st.size, bt); this.page.drawText(bt, { x: x0 + ind - bw - 5, y: this.H - this.y - l.asc, size: st.size, font: f, color: rgb(...(st.color || [0, 0, 0])) }); }
          }
          if (b.quote) this.page.drawLine({ start: { x: x0 + ind - 9, y: this.H - this.y }, end: { x: x0 + ind - 9, y: this.H - this.y - l.h }, thickness: 2, color: rgb(0.78, 0.78, 0.78) });
          this.drawLine(this.page, l, x0 + ind, this.y, width, b.align, i === ls.length - 1);
          this.y += l.h;
        });
        this.y += b.spaceAfter || 0;
      } else if (b.type === "img") {
        const im = await this.image(b, width);
        if (!im) continue;
        if (this.room() < im.h && this.y > this.mt + 1) this.newPage();
        const x = x0 + ind + (b.align === "center" ? (width - im.w) / 2 : b.align === "right" ? width - im.w : 0);
        this.page.drawImage(im.img, { x, y: this.H - this.y - im.h, width: im.w, height: im.h });
        this.y += im.h + 6;
      } else if (b.type === "hr") {
        if (this.room() < 10) this.newPage();
        this.y += 4;
        this.page.drawLine({ start: { x: x0 + ind, y: this.H - this.y }, end: { x: x0 + this.cw, y: this.H - this.y }, thickness: 0.7, color: rgb(0.7, 0.7, 0.7) });
        this.y += 8;
      } else if (b.type === "pre") {
        const ls = await this.lines({ runs: [{ text: b.text, st: b.st }], pre: true }, width - 12);
        this.y += 3;
        for (const l of ls) {
          if (this.room() < l.h) this.newPage();
          this.page.drawRectangle({ x: x0 + ind, y: this.H - this.y - l.h, width, height: l.h, color: rgb(0.95, 0.95, 0.95) });
          this.drawLine(this.page, l, x0 + ind + 6, this.y, width - 12, "left");
          this.y += l.h;
        }
        this.y += 8;
      } else if (b.type === "table") {
        const t = await this.prepTable(b, width);
        const heads = t.rows.filter((r, i) => r.head && t.rows.slice(0, i).every(q => q.head));
        let first = true;
        for (const r of t.rows) {
          if (this.room() < r.h && this.y > this.mt + 1) {
            this.newPage();
            if (!r.head) for (const hr of heads) { t.drawRow(this.page, x0 + ind, this.y, hr); this.y += hr.h; }
          }
          t.drawRow(this.page, x0 + ind, this.y, r);
          this.y += r.h;
          if (first) first = false;
        }
        this.y += 8;
      }
    }
  }
  async finish() {
    if (!this.pages.length) this.newPage();
    if (this.o.pageNumbers) {
      const f = await this.fs.get(this.o.family, false, false);
      const n = this.pages.length;
      this.pages.forEach((p, i) => {
        const t = (i + 1) + " / " + n;
        p.drawText(t, { x: this.W / 2 - this.width(f, 9, t) / 2, y: this.mb / 2 - 3, size: 9, font: f, color: rgb(0.45, 0.45, 0.45) });
      });
    }
  }
}
/* Convenience: HTML string or element into an existing or new PDF. */
async function htmlToPdf(html, opts) {
  opts = opts || {};
  const doc = opts.doc || await PDFDocument.create();
  const root = typeof html === "string" ? new DOMParser().parseFromString(html, "text/html").body : html;
  const base = opts.base || 11;
  const fb = new FlowBuilder(base);
  fb.walk(root, { size: base, family: opts.family || "sans", color: null }, { indent: 0, align: "left" });
  fb.flush();
  const w = new FlowWriter(doc, opts);
  await w.run(fb.blocks);
  await w.finish();
  return { doc, writer: w, blocks: fb.blocks };
}
