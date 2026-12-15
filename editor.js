/* Interactive pieces: page grids, the page editor (edit, sign, redact, crop), signatures and the document scanner. */
"use strict";

/* ---------- Page grid ---------- */
/* items: [{ f, n, rot, blank, sel, del }]  mode: view | select | delete | rotate | organize */
class PageGrid {
  constructor(items, opts) {
    this.items = items; this.o = opts || {};
    this.el = h("div", { class: "pgrid" });
    this.render();
  }
  render() {
    this.el.innerHTML = "";
    this.items.forEach((it, i) => this.el.append(this.cell(it, i)));
    if (this.o.mode === "organize") this.sortable();
  }
  cell(it, i) {
    const pc = h("div", { class: "pc" });
    if (it.blank) pc.append(h("div", { style: { width: "70%", aspectRatio: "0.77", background: "#fff", boxShadow: "0 1px 3px rgba(0,0,0,.2)" } }));
    else { const img = thumbImg(it.f, it.n, 120); pc.append(img); }
    const media = pc.firstChild;
    if (media) media.style.transform = "rotate(" + (it.rot || 0) + "deg)";
    const mode = this.o.mode;
    const cls = "pg" + (it.sel ? " sel" : "") + (it.del ? " del" : "") + (it.blank ? " blank" : "");
    const label = this.o.label ? this.o.label(it, i) : (it.blank ? "Blank" : String(it.n));
    const cell = h("div", { class: cls, dataset: { i } }, pc, h("div", { class: "num" }, label), h("div", { class: "mark" }, icon(mode === "delete" ? "close" : "check")));
    if (mode === "select" || mode === "delete") {
      cell.addEventListener("click", () => {
        if (mode === "select") it.sel = !it.sel; else it.del = !it.del;
        cell.classList.toggle("sel", !!it.sel); cell.classList.toggle("del", !!it.del);
        if (this.o.onChange) this.o.onChange();
      });
    }
    if (mode === "rotate" || mode === "organize") {
      const rot = d => { it.rot = ((it.rot || 0) + d + 360) % 360; if (media) media.style.transform = "rotate(" + it.rot + "deg)"; if (this.o.onChange) this.o.onChange(); };
      const btns = h("div", { class: "pbtns" },
        h("button", { "aria-label": "Turn left", onclick: e => { e.stopPropagation(); rot(-90); } }, icon("rotccw")),
        h("button", { "aria-label": "Turn right", onclick: e => { e.stopPropagation(); rot(90); } }, icon("rotcw")),
        mode === "organize" ? h("button", { "aria-label": "Delete page", onclick: e => { e.stopPropagation(); this.items.splice(this.items.indexOf(it), 1); this.render(); if (this.o.onChange) this.o.onChange(); } }, icon("trash")) : null);
      cell.append(btns);
      if (mode === "rotate") cell.addEventListener("click", () => rot(90));
    }
    return cell;
  }
  async sortable() {
    await need("sortable");
    if (this._sortable) this._sortable.destroy();
    this._sortable = Sortable.create(this.el, {
      animation: 150, delay: 120, delayOnTouchOnly: true, ghostClass: "ghost", filter: "button", preventOnFilter: false,
      onEnd: ev => {
        if (ev.oldIndex === ev.newIndex) return;
        const [m] = this.items.splice(ev.oldIndex, 1);
        this.items.splice(ev.newIndex, 0, m);
        $$(".pg", this.el).forEach((c, k) => { c.dataset.i = k; });
        if (this.o.onChange) this.o.onChange();
      }
    });
  }
}

/* ---------- Coordinates: page view (top-left, rotated as shown) to PDF space ---------- */
function pdfBox(pg) { const cb = pg.getCropBox ? pg.getCropBox() : pg.getMediaBox(); return cb; }
function viewToPdf(pg, x, y) {
  const r = ((pg.getRotation().angle % 360) + 360) % 360, cb = pdfBox(pg);
  if (r === 90) return { x: cb.x + y, y: cb.y + x };
  if (r === 180) return { x: cb.x + cb.width - x, y: cb.y + y };
  if (r === 270) return { x: cb.x + cb.width - y, y: cb.y + cb.height - x };
  return { x: cb.x + x, y: cb.y + cb.height - y };
}
function pageRot(pg) { return ((pg.getRotation().angle % 360) + 360) % 360; }
function viewSize(pg) { const cb = pdfBox(pg), r = pageRot(pg); return r % 180 ? { w: cb.height, h: cb.width } : { w: cb.width, h: cb.height }; }

/* Draws editor objects onto pdf-lib pages. Objects are in page-view points. */
async function drawObjects(doc, objs) {
  const pages = doc.getPages();
  const fs = fontSet(doc);
  const imgCache = {};
  for (const o of objs) {
    const pg = pages[o.page - 1];
    if (!pg) continue;
    const rot = degrees(pageRot(pg));
    const at = (x, y) => viewToPdf(pg, x, y);
    const col = hexToRgb(o.color || "#000000");
    if (o.type === "text" || o.type === "date") {
      const font = await fs.get(o.family || "sans", !!o.bold, !!o.italic);
      const lines = String(o.text || "").split("\n");
      const lh = o.size * 1.2;
      lines.forEach((ln, i) => {
        const p = at(o.x, o.y + i * lh + o.size * 0.92);
        pg.drawText(safeText(font, ln), { x: p.x, y: p.y, size: o.size, font, color: col, rotate: rot });
      });
    } else if (o.type === "image" || o.type === "sig") {
      let im = imgCache[o.src];
      if (!im) {
        const b64 = o.src.slice(o.src.indexOf(",") + 1);
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        im = imgCache[o.src] = /^data:image\/png/.test(o.src) ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      }
      const p = at(o.x, o.y + o.h);
      pg.drawImage(im, { x: p.x, y: p.y, width: o.w, height: o.h, rotate: rot, opacity: o.opacity == null ? 1 : o.opacity });
    } else if (o.type === "rect" || o.type === "highlight" || o.type === "whiteout" || o.type === "redact") {
      const p = at(o.x, o.y + o.h);
      const spec = { x: p.x, y: p.y, width: o.w, height: o.h, rotate: rot };
      if (o.type === "highlight") Object.assign(spec, { color: hexToRgb(o.color || "#ffe14d"), opacity: 0.38, blendMode: PDFLib.BlendMode.Multiply });
      else if (o.type === "whiteout") spec.color = rgb(1, 1, 1);
      else if (o.type === "redact") spec.color = rgb(0, 0, 0);
      else { spec.borderColor = col; spec.borderWidth = o.stroke || 2; if (o.fill) { spec.color = hexToRgb(o.fill); spec.opacity = o.fillOpacity == null ? 1 : o.fillOpacity; } }
      pg.drawRectangle(spec);
    } else if (o.type === "ellipse") {
      const c = at(o.x + o.w / 2, o.y + o.h / 2);
      const r90 = pageRot(pg) % 180 !== 0;
      const spec = { x: c.x, y: c.y, xScale: (r90 ? o.h : o.w) / 2, yScale: (r90 ? o.w : o.h) / 2, borderColor: col, borderWidth: o.stroke || 2 };
      if (o.fill) spec.color = hexToRgb(o.fill);
      pg.drawEllipse(spec);
    } else if (o.type === "line" || o.type === "arrow") {
      const a = at(o.x + o.x1, o.y + o.y1), b = at(o.x + o.x2, o.y + o.y2);
      const th = o.stroke || 2;
      pg.drawLine({ start: a, end: b, thickness: th, color: col, lineCap: PDFLib.LineCapStyle.Round });
      if (o.type === "arrow") {
        const ang = Math.atan2(b.y - a.y, b.x - a.x), L = Math.max(8, th * 4);
        for (const s of [-1, 1]) pg.drawLine({ start: b, end: { x: b.x - L * Math.cos(ang + s * 0.45), y: b.y - L * Math.sin(ang + s * 0.45) }, thickness: th, color: col, lineCap: PDFLib.LineCapStyle.Round });
      }
    } else if (o.type === "draw") {
      for (const stroke of o.strokes) {
        if (stroke.length < 2) continue;
        for (let i = 1; i < stroke.length; i++) {
          const a = at(o.x + stroke[i - 1][0], o.y + stroke[i - 1][1]), b = at(o.x + stroke[i][0], o.y + stroke[i][1]);
          pg.drawLine({ start: a, end: b, thickness: o.stroke || 2, color: col, lineCap: PDFLib.LineCapStyle.Round });
        }
      }
    }
  }
}

/* ---------- The page editor ---------- */
const ED_TOOLS = {
  edit: [["select", "Select", "pen"], ["text", "Text", "text"], ["image", "Picture", "image"], ["draw", "Draw", "sign"], ["highlight", "Highlight", "highlight"], ["rect", "Box", "square"], ["ellipse", "Circle", "circle"], ["arrow", "Arrow", "arrow"], ["line", "Line", "line"], ["whiteout", "White-out", "whiteout"]],
  sign: [["sig", "Signature", "sign"], ["initials", "Initials", "initials"], ["date", "Date", "date"], ["text", "Text", "text"], ["select", "Move", "pen"]],
  redact: [["redact", "Black box", "redact"], ["find", "Find text", "search"], ["select", "Select", "pen"]],
  crop: []
};
class PageEditor {
  constructor(file, opts) {
    this.f = file; this.o = opts; this.mode = opts.mode;
    this.objs = opts.objs || []; this.n = 1; this.tool = ED_TOOLS[this.mode][0] ? ED_TOOLS[this.mode][0][0] : null; this.sel = null; this.zoom = 1;
    this.style = { color: "#1a1a1a", size: 14, family: "sans", bold: false, stroke: 2, hl: "#ffe14d" };
    this.history = [];
  }
  async open() {
    this.doc = await pjsDoc(this.f);
    this.total = this.doc.numPages;
    const ed = this.el = h("div", { class: "ed" });
    this.title = h("b", null, this.o.title || "");
    const doneBtn = h("button", { class: "btn primary small", onclick: () => this.finish() }, this.o.doneText || "Done");
    ed.append(h("div", { class: "edtop" }, h("button", { class: "ib", "aria-label": "Close", onclick: () => this.close() }, icon("close")), this.title,
      this.mode !== "crop" ? h("button", { class: "ib", "aria-label": "Undo", onclick: () => this.undo() }, icon("undo")) : null, doneBtn));
    this.stage = h("div", { class: "stage" });
    this.box = h("div", { class: "pagebox" });
    this.cv = h("canvas", { class: "bgc" });
    this.layer = h("div", { class: "layer" });
    this.box.append(this.cv, this.layer);
    this.stage.append(this.box);
    this.props = h("div", { class: "props" });
    this.toolsEl = h("div", { class: "tools" });
    this.pageLbl = h("span");
    const pager = h("div", { class: "pager" },
      h("button", { class: "ib", "aria-label": "Zoom out", onclick: () => this.setZoom(this.zoom / 1.4) }, icon("minus")),
      h("button", { class: "ib", "aria-label": "Previous page", onclick: () => this.go(this.n - 1) }, icon("left")), this.pageLbl,
      h("button", { class: "ib", "aria-label": "Next page", onclick: () => this.go(this.n + 1) }, icon("right")),
      h("button", { class: "ib", "aria-label": "Zoom in", onclick: () => this.setZoom(this.zoom * 1.4) }, icon("plus")));
    ed.append(this.stage, this.props, this.toolsEl, pager);
    document.body.append(ed);
    this.prevBack = window.onAndroidBack;
    window.onAndroidBack = () => { if (sheetOpen()) { closeSheet(); return true; } this.close(); return true; };
    this.buildTools();
    this.bindLayer();
    this._resize = () => this.go(this.n, true);
    window.addEventListener("resize", this._resize);
    if (this.mode === "crop") this.initCrop();
    await this.go(1);
    if (this.mode === "sign" && !this.objs.length) setTimeout(() => this.addSig(), 250);
    return new Promise(res => { this.resolve = res; });
  }
  close(result) {
    window.removeEventListener("resize", this._resize);
    window.onAndroidBack = this.prevBack;
    this.el.remove();
    if (this.resolve) this.resolve(result || null);
  }
  async finish() {
    if (this.mode === "crop") return this.close({ crop: this.crop });
    if (!this.objs.length) { toast(this.mode === "sign" ? "Add your signature first." : this.mode === "redact" ? "Draw a box over what to hide first." : "Add something to the page first."); return; }
    this.close({ objs: this.objs });
  }
  buildTools() {
    this.toolsEl.innerHTML = "";
    for (const [id, label, ic] of ED_TOOLS[this.mode]) {
      const b = h("button", { class: this.tool === id ? "on" : "", onclick: () => this.pickTool(id) }, icon(ic), label);
      this.toolsEl.append(b);
    }
    if (!ED_TOOLS[this.mode].length) this.toolsEl.classList.add("hidden");
  }
  pickTool(id) {
    if (id === "image") { this.addImage(); return; }
    if (id === "sig") { this.addSig(); return; }
    if (id === "initials") { this.addSig(true); return; }
    if (id === "date") { this.addText(new Date().toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }), null, "date"); return; }
    if (id === "find") { this.findText(); return; }
    this.tool = id;
    this.select(null);
    this.buildTools();
    this.layer.style.touchAction = id === "select" ? "pan-x pan-y" : "none";
    if (id === "text") toast("Tap where the text goes");
    else if (id === "redact") toast("Drag over what to hide");
    else if (id === "draw") toast("Draw with your finger");
  }
  setZoom(z) { this.zoom = clamp(z, 1, 4); this.go(this.n, true); }
  async go(n, force) {
    if (n < 1 || n > this.total) return;
    if (n === this.n && !force && this.rendered === n) return;
    this.n = n;
    this.pageLbl.textContent = n + " / " + this.total;
    const page = await this.doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    this.vw = vp.width; this.vh = vp.height;
    const avail = Math.max(200, this.stage.clientWidth - 24);
    const availH = Math.max(200, this.stage.clientHeight - 32);
    let cssW = Math.min(avail, 900);
    if (this.zoom === 1 && cssW * vp.height / vp.width > availH && this.mode === "crop") cssW = availH * vp.width / vp.height;
    cssW *= this.zoom;
    this.k = cssW / vp.width;
    this.box.style.width = cssW + "px"; this.box.style.height = cssW * vp.height / vp.width + "px";
    const scale = this.k * Math.min(window.devicePixelRatio || 1, 2);
    await renderPage(page, safeScale(vp.width, vp.height, scale), { canvas: this.cv });
    this.cv.style.width = "100%"; this.cv.style.height = "100%";
    this.rendered = n;
    this.drawObjs();
    if (this.mode === "crop") this.placeCrop();
  }
  /* ----- objects ----- */
  push(o) { o.id = o.id || uid(); o.page = o.page || this.n; this.objs.push(o); this.history.push({ add: o }); this.drawObjs(); this.select(o); return o; }
  undo() {
    const last = this.history.pop();
    if (!last) { toast("Nothing to undo"); return; }
    if (last.add) this.objs.splice(this.objs.indexOf(last.add), 1);
    else if (last.del) this.objs.push(last.del);
    else if (last.move) Object.assign(last.move.o, last.move.before);
    this.select(null); this.drawObjs();
  }
  remove(o) { const i = this.objs.indexOf(o); if (i >= 0) { this.objs.splice(i, 1); this.history.push({ del: o }); } this.select(null); this.drawObjs(); }
  drawObjs() {
    this.layer.innerHTML = "";
    const k = this.k;
    for (const o of this.objs) {
      if (o.page !== this.n) continue;
      const el = h("div", { class: "obj" + (this.sel === o ? " sel" : ""), style: { left: o.x * k + "px", top: o.y * k + "px", width: o.w * k + "px", height: o.h * k + "px" } });
      if (o.type === "text" || o.type === "date") {
        el.append(h("div", { class: "txt", style: { fontSize: o.size * k + "px", color: o.color, fontWeight: o.bold ? "700" : "400", fontStyle: o.italic ? "italic" : "normal", fontFamily: o.family === "serif" ? "Times New Roman, serif" : o.family === "mono" ? "Courier New, monospace" : "Arial, Helvetica, sans-serif" } }, o.text));
      } else if (o.type === "image" || o.type === "sig") el.append(h("img", { src: o.src, alt: "" }));
      else if (o.type === "highlight") { el.style.background = o.color || "#ffe14d"; el.style.opacity = ".38"; el.style.mixBlendMode = "multiply"; }
      else if (o.type === "whiteout") { el.style.background = "#fff"; el.style.boxShadow = "inset 0 0 0 1px rgba(0,0,0,.12)"; }
      else if (o.type === "redact") { el.style.background = "rgba(0,0,0,.85)"; }
      else if (o.type === "rect" || o.type === "ellipse") el.append(svgShape(o, k));
      else if (o.type === "line" || o.type === "arrow" || o.type === "draw") el.append(svgShape(o, k));
      if (o.type !== "draw" && o.type !== "line" && o.type !== "arrow") el.append(h("div", { class: "rz" }));
      el._o = o;
      this.layer.append(el);
    }
  }
  select(o) {
    this.sel = o;
    $$(".obj", this.layer).forEach(e => e.classList.toggle("sel", e._o === o));
    this.renderProps();
  }
  renderProps() {
    const p = this.props; p.innerHTML = "";
    const o = this.sel;
    if (this.mode === "crop") return this.cropProps();
    if (!o) {
      if (this.tool === "text") p.append(h("span", { class: "small muted" }, "Tap the page to add text"));
      else if (["draw", "rect", "ellipse", "arrow", "line"].includes(this.tool)) p.append(this.colorIn(this.style.color, v => { this.style.color = v; }), this.strokeIn(this.style.stroke, v => { this.style.stroke = v; }));
      else if (this.tool === "highlight") p.append(this.colorIn(this.style.hl, v => { this.style.hl = v; }));
      return;
    }
    const del = h("button", { class: "btn small danger", onclick: () => this.remove(o) }, icon("trash"), "Delete");
    if (o.type === "text" || o.type === "date") {
      p.append(h("button", { class: "btn small", onclick: () => this.editText(o) }, "Edit"),
        h("button", { class: "btn small", onclick: () => { o.size = Math.max(5, o.size - 2); this.fitText(o); } }, "A−"),
        h("button", { class: "btn small", onclick: () => { o.size = Math.min(96, o.size + 2); this.fitText(o); } }, "A+"),
        h("button", { class: "btn small" + (o.bold ? " primary" : ""), onclick: () => { o.bold = !o.bold; this.style.bold = o.bold; this.fitText(o); this.renderProps(); } }, "B"),
        this.selectIn([["sans", "Sans"], ["serif", "Serif"], ["mono", "Mono"]], o.family, v => { o.family = v; this.style.family = v; this.fitText(o); }),
        this.colorIn(o.color, v => { o.color = v; this.style.color = v; this.drawObjs(); }), del);
    } else if (o.type === "sig" || o.type === "image") {
      p.append(h("button", { class: "btn small", onclick: () => this.copyToAll(o) }, icon("copy"), "All pages"), del);
    } else if (o.type === "highlight") {
      p.append(this.colorIn(o.color, v => { o.color = v; this.style.hl = v; this.drawObjs(); }), del);
    } else if (["rect", "ellipse", "line", "arrow", "draw"].includes(o.type)) {
      p.append(this.colorIn(o.color, v => { o.color = v; this.style.color = v; this.drawObjs(); }), this.strokeIn(o.stroke, v => { o.stroke = v; this.style.stroke = v; this.drawObjs(); }));
      if (o.type === "rect" || o.type === "ellipse") p.append(h("button", { class: "btn small" + (o.fill ? " primary" : ""), onclick: () => { o.fill = o.fill ? null : o.color; this.drawObjs(); this.renderProps(); } }, "Fill"));
      p.append(del);
    } else if (o.type === "redact") {
      p.append(h("button", { class: "btn small", onclick: () => this.copyToAll(o) }, icon("copy"), "Same spot, all pages"), del);
    } else p.append(del);
  }
  colorIn(v, on) { const i = h("input", { type: "color", value: v || "#000000", "aria-label": "Color" }); i.addEventListener("input", () => on(i.value)); return i; }
  strokeIn(v, on) { return this.selectIn([[1, "Thin"], [2, "Medium"], [4, "Thick"], [7, "Heavy"]], v, x => on(+x)); }
  selectIn(opts, v, on) { const s = h("select", { class: "in" }, opts.map(([val, lab]) => h("option", { value: val, selected: String(val) === String(v) }, lab))); s.addEventListener("change", () => on(s.value)); return s; }
  fitText(o) {
    const lines = String(o.text).split("\n");
    const cv = fitText.cv || (fitText.cv = document.createElement("canvas"));
    const ctx = cv.getContext("2d");
    ctx.font = (o.bold ? "700 " : "400 ") + o.size + "px " + (o.family === "serif" ? "Times New Roman, serif" : o.family === "mono" ? "Courier New, monospace" : "Arial, sans-serif");
    o.w = Math.max(10, ...lines.map(l => ctx.measureText(l).width)) + 2;
    o.h = lines.length * o.size * 1.2;
    this.drawObjs(); this.select(o);
  }
  async editText(o) {
    const t = await textSheet(o.text);
    if (t == null) return;
    if (!t.trim()) { this.remove(o); return; }
    o.text = t; this.fitText(o);
  }
  async addText(text, at, type) {
    if (text == null) { text = await textSheet(""); if (!text || !text.trim()) return; }
    const o = { type: type || "text", text, size: this.style.size, color: this.style.color, family: this.style.family, bold: this.style.bold, x: 0, y: 0, w: 10, h: 10 };
    this.fitText(o);
    o.x = at ? at.x : (this.vw - o.w) / 2; o.y = at ? at.y - o.h / 2 : this.vh * 0.75;
    o.x = clamp(o.x, 0, Math.max(0, this.vw - o.w)); o.y = clamp(o.y, 0, Math.max(0, this.vh - o.h));
    this.push(o);
    this.tool = "select"; this.buildTools(); this.layer.style.touchAction = "pan-x pan-y";
  }
  async addImage() {
    const [f] = await pickFiles({ accept: "image/*" });
    if (!f) return;
    try {
      const im = await fileToImage(f);
      const s = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight));
      const c = newCanvas(im.naturalWidth * s, im.naturalHeight * s);
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      const png = /png|gif|webp/i.test(f.type);
      const src = c.toDataURL(png ? "image/png" : "image/jpeg", 0.9);
      const w = Math.min(this.vw * 0.5, c.width * 0.75), hh = w * c.height / c.width;
      this.push({ type: "image", src, x: (this.vw - w) / 2, y: (this.vh - hh) / 3, w, h: hh });
    } catch (e) { toast(niceError(e), 4000); }
  }
  async addSig(initials) {
    const src = await signatureSheet(initials);
    if (!src) return;
    const im = await loadImage(src);
    const w = Math.min(this.vw * (initials ? 0.12 : 0.32), im.naturalWidth), hh = w * im.naturalHeight / im.naturalWidth;
    this.push({ type: "sig", src, x: this.vw * 0.58 - w / 2, y: this.vh * 0.78, w, h: hh });
    this.tool = "select"; this.buildTools(); this.layer.style.touchAction = "pan-x pan-y";
    toast("Drag it into place. Use the corner to resize.");
  }
  copyToAll(o) {
    for (let p = 1; p <= this.total; p++) if (p !== o.page && !this.objs.some(x => x.copyOf === o.id && x.page === p)) this.objs.push(Object.assign({}, o, { id: uid(), page: p, copyOf: o.id }));
    toast("Added to all " + this.total + " pages");
  }
  async findText() {
    const q = await promptSheet("Find and hide text", { label: "Words to black out on every page", placeholder: "Name, number, email…", ok: "Find" });
    if (!q || !q.trim()) return;
    const needle = q.trim().toLowerCase();
    let hits = 0;
    Busy.on("Searching…");
    try {
      for (let n = 1; n <= this.total; n++) {
        const page = await this.doc.getPage(n);
        const P = await pageLines(page);
        for (const it of P.items) {
          if (it.vertical) continue;
          const s = it.str.toLowerCase();
          let i = s.indexOf(needle);
          while (i >= 0) {
            const cw = it.w / Math.max(1, it.str.length);
            // Character widths are estimated, so the box reaches a little past each end.
            this.objs.push({ id: uid(), type: "redact", page: n, x: it.x + cw * (i - 0.6) - 1, y: it.y - it.size * 0.92, w: cw * (needle.length + 1.2) + 2, h: it.size * 1.2 });
            hits++;
            i = s.indexOf(needle, i + needle.length);
          }
        }
      }
    } finally { Busy.off(); }
    this.drawObjs();
    toast(hits ? "Covered " + hits + " match" + (hits === 1 ? "" : "es") + ". Check each page." : "No matches. Scanned pages need OCR first.", 3500);
  }
  pt(e) { const r = this.layer.getBoundingClientRect(); return { x: (e.clientX - r.left) / this.k, y: (e.clientY - r.top) / this.k }; }
  bindLayer() {
    let drag = null;
    this.layer.addEventListener("pointerdown", e => {
      if (this.mode === "crop") return;
      const objEl = e.target.closest(".obj");
      const p = this.pt(e);
      if (objEl && (this.tool === "select" || objEl._o === this.sel || this.mode === "sign")) {
        const o = objEl._o;
        this.select(o);
        const resize = e.target.classList.contains("rz");
        drag = { o, resize, start: p, before: { x: o.x, y: o.y, w: o.w, h: o.h, size: o.size }, moved: false };
        this.layer.setPointerCapture(e.pointerId);
        e.preventDefault();
        return;
      }
      if (this.tool === "select" || !this.tool) { this.select(null); return; }
      if (this.tool === "text") { e.preventDefault(); this.addText(null, p); return; }
      e.preventDefault();
      this.layer.setPointerCapture(e.pointerId);
      if (this.tool === "draw") {
        drag = { draw: true, pts: [[p.x, p.y]] };
        const svgEl = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svgEl.setAttribute("style", "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("fill", "none"); path.setAttribute("stroke", this.style.color); path.setAttribute("stroke-width", this.style.stroke * this.k); path.setAttribute("stroke-linecap", "round"); path.setAttribute("stroke-linejoin", "round");
        svgEl.append(path); this.layer.append(svgEl);
        drag.path = path; drag.svg = svgEl;
        return;
      }
      drag = { create: this.tool, start: p, ghost: h("div", { class: "obj sel", style: { left: p.x * this.k + "px", top: p.y * this.k + "px" } }) };
      if (this.tool === "redact") drag.ghost.style.background = "rgba(0,0,0,.6)";
      if (this.tool === "highlight") { drag.ghost.style.background = this.style.hl; drag.ghost.style.opacity = ".4"; }
      if (this.tool === "whiteout") drag.ghost.style.background = "#fff";
      this.layer.append(drag.ghost);
    });
    this.layer.addEventListener("pointermove", e => {
      if (!drag) return;
      const p = this.pt(e);
      if (drag.o) {
        const o = drag.o, dx = p.x - drag.start.x, dy = p.y - drag.start.y;
        if (Math.abs(dx) + Math.abs(dy) > 1) drag.moved = true;
        if (drag.resize) {
          const ratio = drag.before.h / drag.before.w;
          o.w = Math.max(8, drag.before.w + dx);
          if (o.type === "text" || o.type === "date") { o.size = clamp(drag.before.size * o.w / drag.before.w, 4, 120); o.h = drag.before.h * o.size / drag.before.size; }
          else if (o.type === "sig" || o.type === "image") o.h = o.w * ratio;
          else o.h = Math.max(4, drag.before.h + dy);
        } else { o.x = clamp(drag.before.x + dx, -o.w * 0.8, this.vw - o.w * 0.2); o.y = clamp(drag.before.y + dy, -o.h * 0.8, this.vh - o.h * 0.2); }
        const el = $$(".obj", this.layer).find(x => x._o === o);
        if (el) { el.style.left = o.x * this.k + "px"; el.style.top = o.y * this.k + "px"; el.style.width = o.w * this.k + "px"; el.style.height = o.h * this.k + "px"; if (o.size && el.firstChild && el.firstChild.classList && el.firstChild.classList.contains("txt")) el.firstChild.style.fontSize = o.size * this.k + "px"; if (o.type === "rect" || o.type === "ellipse") { el.innerHTML = ""; el.append(svgShape(o, this.k), h("div", { class: "rz" })); } }
      } else if (drag.draw) {
        drag.pts.push([p.x, p.y]);
        drag.path.setAttribute("d", "M" + drag.pts.map(q => (q[0] * this.k).toFixed(1) + " " + (q[1] * this.k).toFixed(1)).join(" L"));
      } else if (drag.create) {
        const x0 = Math.min(p.x, drag.start.x), y0 = Math.min(p.y, drag.start.y);
        Object.assign(drag.ghost.style, { left: x0 * this.k + "px", top: y0 * this.k + "px", width: Math.abs(p.x - drag.start.x) * this.k + "px", height: Math.abs(p.y - drag.start.y) * this.k + "px" });
        drag.end = p;
      }
    });
    const end = () => {
      if (!drag) return;
      const d = drag; drag = null;
      if (d.o) { if (d.moved) this.history.push({ move: { o: d.o, before: d.before } }); this.drawObjs(); return; }
      if (d.draw) {
        d.svg.remove();
        if (d.pts.length < 2) return;
        const xs = d.pts.map(q => q[0]), ys = d.pts.map(q => q[1]);
        const x0 = Math.min(...xs), y0 = Math.min(...ys);
        const last = this.objs[this.objs.length - 1];
        // Strokes drawn one after another join into one drawing.
        if (last && last.type === "draw" && last.page === this.n && last._open && Date.now() - last._t < 2500) {
          const nx = Math.min(last.x, x0), ny = Math.min(last.y, y0);
          last.strokes = last.strokes.map(s => s.map(q => [q[0] + last.x - nx, q[1] + last.y - ny]));
          last.strokes.push(d.pts.map(q => [q[0] - nx, q[1] - ny]));
          const all = last.strokes.flat();
          last.x = nx; last.y = ny; last.w = Math.max(...all.map(q => q[0])) + 1; last.h = Math.max(...all.map(q => q[1])) + 1; last._t = Date.now();
          this.drawObjs(); return;
        }
        const o = { type: "draw", strokes: [d.pts.map(q => [q[0] - x0, q[1] - y0])], x: x0, y: y0, w: Math.max(...xs) - x0 + 1, h: Math.max(...ys) - y0 + 1, color: this.style.color, stroke: this.style.stroke, _open: true, _t: Date.now() };
        this.push(o); this.select(null);
        return;
      }
      if (d.create) {
        d.ghost.remove();
        const p = d.end || d.start;
        let x0 = Math.min(p.x, d.start.x), y0 = Math.min(p.y, d.start.y), w = Math.abs(p.x - d.start.x), hh = Math.abs(p.y - d.start.y);
        const t = d.create;
        if (w < 4 && hh < 4) {
          if (t === "line" || t === "arrow") { w = 80; hh = 0; }
          else { w = t === "highlight" ? 120 : 80; hh = t === "highlight" ? 16 : 50; x0 -= w / 2; y0 -= hh / 2; }
        }
        const o = { type: t, x: x0, y: y0, w: Math.max(w, 2), h: Math.max(hh, 2), color: t === "highlight" ? this.style.hl : this.style.color, stroke: this.style.stroke };
        if (t === "line" || t === "arrow") {
          const sx = d.start.x, sy = d.start.y, ex = d.end ? d.end.x : sx + 80, ey = d.end ? d.end.y : sy;
          o.x = Math.min(sx, ex); o.y = Math.min(sy, ey); o.w = Math.abs(ex - sx) || 1; o.h = Math.abs(ey - sy) || 1;
          o.x1 = sx - o.x; o.y1 = sy - o.y; o.x2 = ex - o.x; o.y2 = ey - o.y;
        }
        this.push(o);
      }
    };
    this.layer.addEventListener("pointerup", end);
    this.layer.addEventListener("pointercancel", end);
  }
  /* ----- crop ----- */
  initCrop() { this.crop = { x: 0, y: 0, w: 0, h: 0, all: true, set: false }; this.title.textContent = this.o.title || "Crop PDF"; }
  placeCrop() {
    const c = this.crop;
    if (!c.set) { c.x = this.vw * 0.05; c.y = this.vh * 0.05; c.w = this.vw * 0.9; c.h = this.vh * 0.9; c.set = true; }
    if (this.cropEl) this.cropEl.remove();
    const k = this.k;
    const el = this.cropEl = h("div", { class: "cropbox" });
    const pos = () => Object.assign(el.style, { left: c.x * k + "px", top: c.y * k + "px", width: c.w * k + "px", height: c.h * k + "px" });
    pos();
    const handles = [["nw", -13, -13], ["ne", null, -13], ["sw", -13, null], ["se", null, null]];
    for (const [id, l, t] of handles) {
      const hd = h("div", { class: "h", dataset: { h: id } });
      Object.assign(hd.style, l == null ? { right: "-13px" } : { left: l + "px" }, t == null ? { bottom: "-13px" } : { top: t + "px" });
      el.append(hd);
    }
    let d = null;
    el.addEventListener("pointerdown", e => { e.preventDefault(); el.setPointerCapture(e.pointerId); d = { hnd: e.target.dataset.h || "move", sx: e.clientX, sy: e.clientY, c0: Object.assign({}, c) }; });
    el.addEventListener("pointermove", e => {
      if (!d) return;
      const dx = (e.clientX - d.sx) / k, dy = (e.clientY - d.sy) / k, o = d.c0, M = 20;
      if (d.hnd === "move") { c.x = clamp(o.x + dx, 0, this.vw - o.w); c.y = clamp(o.y + dy, 0, this.vh - o.h); }
      else {
        let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
        if (/w/.test(d.hnd)) x0 = clamp(o.x + dx, 0, x1 - M); if (/e/.test(d.hnd)) x1 = clamp(x1 + dx, x0 + M, this.vw);
        if (/n/.test(d.hnd)) y0 = clamp(o.y + dy, 0, y1 - M); if (/s/.test(d.hnd)) y1 = clamp(y1 + dy, y0 + M, this.vh);
        c.x = x0; c.y = y0; c.w = x1 - x0; c.h = y1 - y0;
      }
      pos();
    });
    el.addEventListener("pointerup", () => { d = null; this.cropProps(); });
    this.layer.append(el);
    this.cropProps();
  }
  cropProps() {
    const p = this.props; p.innerHTML = "";
    const c = this.crop;
    p.append(h("div", { class: "seg", style: { margin: 0, flex: "none" } },
      h("button", { class: c.all ? "on" : "", onclick: () => { c.all = true; this.cropProps(); } }, "All pages"),
      h("button", { class: !c.all ? "on" : "", onclick: () => { c.all = false; c.page = this.n; this.cropProps(); } }, "This page")),
      h("button", { class: "btn small", onclick: () => this.autoTrim() }, icon("wand"), "Auto trim"),
      h("span", { class: "small muted", style: { whiteSpace: "nowrap" } }, Math.round(c.w) + " × " + Math.round(c.h) + " pt"));
    c.page = c.all ? null : (c.page || this.n);
  }
  async autoTrim() {
    Busy.on("Finding the content…");
    try {
      const pages = this.crop.all ? Array.from({ length: Math.min(this.total, 30) }, (_, i) => i + 1) : [this.n];
      let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
      for (const n of pages) {
        const page = await this.doc.getPage(n);
        const vp = page.getViewport({ scale: 1 });
        const s = 0.6;
        const cv = await renderPage(page, s);
        const d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data;
        let x0 = cv.width, y0 = cv.height, x1 = -1, y1 = -1;
        for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
          const i = (y * cv.width + x) * 4;
          if (d[i] < 235 || d[i + 1] < 235 || d[i + 2] < 235) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        }
        if (x1 >= 0 && vp.width === this.vw) { bx0 = Math.min(bx0, x0 / s); by0 = Math.min(by0, y0 / s); bx1 = Math.max(bx1, x1 / s); by1 = Math.max(by1, y1 / s); }
      }
      if (!isFinite(bx0)) { toast("The page looks empty."); return; }
      const pad = 10;
      Object.assign(this.crop, { x: Math.max(0, bx0 - pad), y: Math.max(0, by0 - pad), w: Math.min(this.vw, bx1 + pad) - Math.max(0, bx0 - pad), h: Math.min(this.vh, by1 + pad) - Math.max(0, by0 - pad) });
      this.placeCrop();
    } finally { Busy.off(); }
  }
}
function fitText() { /* holds a shared canvas */ }
function svgShape(o, k) {
  const NS = "http://www.w3.org/2000/svg";
  const s = document.createElementNS(NS, "svg");
  const sw = (o.stroke || 2) * k;
  const add = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const a in attrs) e.setAttribute(a, attrs[a]); s.append(e); return e; };
  const base = { fill: "none", stroke: o.color || "#000", "stroke-width": sw, "stroke-linecap": "round", "stroke-linejoin": "round" };
  if (o.type === "rect") add("rect", Object.assign({}, base, { x: sw / 2, y: sw / 2, width: Math.max(0, o.w * k - sw), height: Math.max(0, o.h * k - sw), fill: o.fill || "none" }));
  else if (o.type === "ellipse") add("ellipse", Object.assign({}, base, { cx: o.w * k / 2, cy: o.h * k / 2, rx: Math.max(0, o.w * k / 2 - sw / 2), ry: Math.max(0, o.h * k / 2 - sw / 2), fill: o.fill || "none" }));
  else if (o.type === "line" || o.type === "arrow") {
    add("line", Object.assign({}, base, { x1: o.x1 * k, y1: o.y1 * k, x2: o.x2 * k, y2: o.y2 * k }));
    if (o.type === "arrow") { const ang = Math.atan2(o.y2 - o.y1, o.x2 - o.x1), L = Math.max(8, (o.stroke || 2) * 4) * k; for (const sg of [-1, 1]) add("line", Object.assign({}, base, { x1: o.x2 * k, y1: o.y2 * k, x2: o.x2 * k - L * Math.cos(ang + sg * 0.45), y2: o.y2 * k - L * Math.sin(ang + sg * 0.45) })); }
  } else if (o.type === "draw") for (const st of o.strokes) add("path", Object.assign({}, base, { d: "M" + st.map(q => (q[0] * k).toFixed(1) + " " + (q[1] * k).toFixed(1)).join(" L") }));
  return s;
}
function textSheet(initial) {
  return new Promise(res => {
    const ta = h("textarea", { class: "in", rows: 3, placeholder: "Type here" }, initial || "");
    ta.value = initial || "";
    const body = h("div", null, ta, h("div", { class: "btns mt" }, h("button", { class: "btn primary grow", onclick: () => closeSheet(ta.value) }, "Done"), h("button", { class: "btn", onclick: () => closeSheet(null) }, "Cancel")));
    openSheet(initial ? "Edit text" : "Add text", body, v => res(v == null ? null : v));
    setTimeout(() => ta.focus(), 250);
  });
}

/* ---------- Signatures ---------- */
const SigStore = {
  list(kind) { return Settings.get("sigs." + kind, []); },
  add(kind, src) { const l = this.list(kind).filter(s => s !== src); l.unshift(src); Settings.set("sigs." + kind, l.slice(0, 6)); },
  remove(kind, src) { Settings.set("sigs." + kind, this.list(kind).filter(s => s !== src)); }
};
/* Crops a canvas to its ink and returns a PNG data URL. */
function trimCanvas(c) {
  const ctx = c.getContext("2d");
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const pad = 6;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(c.width - 1, x1 + pad); y1 = Math.min(c.height - 1, y1 + pad);
  const o = newCanvas(x1 - x0 + 1, y1 - y0 + 1);
  o.getContext("2d").drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
  return o.toDataURL("image/png");
}
function signatureSheet(initials) {
  const kind = initials ? "init" : "sig";
  return new Promise(res => {
    let tab = "draw", color = "#10224f";
    const body = h("div");
    const saved = h("div");
    const showSaved = () => {
      saved.innerHTML = "";
      const l = SigStore.list(kind);
      if (!l.length) return;
      saved.append(h("div", { class: "small muted", style: { margin: "0 0 6px" } }, "Saved on this phone. Tap to use, hold to delete."),
        h("div", { class: "sigs mb" }, l.map(src => {
          const b = h("button", { onclick: () => closeSheet(src) }, h("img", { src, alt: "Saved signature" }));
          let t = 0;
          b.addEventListener("pointerdown", () => { t = setTimeout(async () => { SigStore.remove(kind, src); showSaved(); toast("Deleted"); }, 700); });
          b.addEventListener("pointerup", () => clearTimeout(t)); b.addEventListener("pointerleave", () => clearTimeout(t));
          return b;
        })));
    };
    const seg = h("div", { class: "seg" });
    const pane = h("div");
    const tabs = [["draw", "Draw"], ["type", "Type"], ["upload", "Picture"]];
    const colors = h("div", { class: "chips" }, ["#10224f", "#111111", "#1d4fd7"].map(c => h("button", { class: "chip" + (c === color ? " on" : ""), style: { color: c === color ? "" : c }, onclick: e => { color = c; $$(".chip", colors).forEach(x => x.classList.remove("on")); e.currentTarget.classList.add("on"); if (redraw) redraw(); } }, h("span", { style: { width: "14px", height: "14px", borderRadius: "7px", background: c, display: "inline-block" } }), c === "#10224f" ? "Navy" : c === "#111111" ? "Black" : "Blue")));
    let redraw = null, getSrc = null;
    const setTab = t => {
      tab = t; seg.innerHTML = "";
      tabs.forEach(([id, lab]) => seg.append(h("button", { class: id === tab ? "on" : "", onclick: () => setTab(id) }, lab)));
      pane.innerHTML = ""; redraw = null;
      if (t === "draw") {
        const c = h("canvas", { class: "sigpad" });
        pane.append(c, h("div", { class: "flex mt" }, colors, h("div", { class: "grow" }), h("button", { class: "btn small", onclick: () => { strokes = []; paint(); } }, "Clear")));
        let strokes = [], cur = null;
        const fitC = () => { const r = c.getBoundingClientRect(); c.width = r.width * 2; c.height = r.height * 2; paint(); };
        const paint = () => {
          const ctx = c.getContext("2d"); ctx.clearRect(0, 0, c.width, c.height);
          ctx.strokeStyle = color; ctx.lineWidth = 5; ctx.lineCap = "round"; ctx.lineJoin = "round";
          for (const s of strokes) { if (s.length < 2) { ctx.beginPath(); ctx.arc(s[0][0], s[0][1], 2.5, 0, 7); ctx.fillStyle = color; ctx.fill(); continue; } ctx.beginPath(); ctx.moveTo(s[0][0], s[0][1]); for (let i = 1; i < s.length - 1; i++) { const mx = (s[i][0] + s[i + 1][0]) / 2, my = (s[i][1] + s[i + 1][1]) / 2; ctx.quadraticCurveTo(s[i][0], s[i][1], mx, my); } const l = s[s.length - 1]; ctx.lineTo(l[0], l[1]); ctx.stroke(); }
        };
        redraw = paint;
        const P = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * 2, (e.clientY - r.top) * 2]; };
        c.addEventListener("pointerdown", e => { e.preventDefault(); c.setPointerCapture(e.pointerId); cur = [P(e)]; strokes.push(cur); paint(); });
        c.addEventListener("pointermove", e => { if (!cur) return; cur.push(P(e)); paint(); });
        c.addEventListener("pointerup", () => { cur = null; });
        setTimeout(fitC, 60);
        getSrc = () => strokes.length ? trimCanvas(c) : null;
      } else if (t === "type") {
        const inp = h("input", { class: "in", placeholder: initials ? "Your initials" : "Your name", value: Settings.get("sigName." + kind, "") });
        const prev = h("canvas", { class: "sigpad", style: { height: "120px" } });
        const paint = () => {
          const r = prev.getBoundingClientRect(); prev.width = Math.max(300, r.width * 2); prev.height = 240;
          const ctx = prev.getContext("2d"); ctx.clearRect(0, 0, prev.width, prev.height);
          ctx.fillStyle = color; ctx.textBaseline = "middle";
          let fsz = 110; ctx.font = fsz + 'px "FreeDF Script", cursive';
          while (ctx.measureText(inp.value).width > prev.width - 40 && fsz > 30) { fsz -= 6; ctx.font = fsz + 'px "FreeDF Script", cursive'; }
          ctx.fillText(inp.value, 20, prev.height / 2);
        };
        redraw = paint;
        inp.addEventListener("input", paint);
        pane.append(inp, h("div", { class: "mt" }, prev), h("div", { class: "mt" }, colors));
        document.fonts && document.fonts.load('40px "FreeDF Script"').then(paint).catch(paint);
        setTimeout(paint, 80);
        getSrc = () => { if (!inp.value.trim()) return null; Settings.set("sigName." + kind, inp.value.trim()); return trimCanvas(prev); };
      } else {
        const prev = h("div", { class: "center muted small", style: { padding: "18px 0" } }, "Pick a photo of your signature on white paper. The paper is made see-through.");
        let src = null;
        pane.append(h("button", { class: "btn block", onclick: async () => {
          const [f] = await pickFiles({ accept: "image/*" }); if (!f) return;
          const im = await fileToImage(f);
          const s = Math.min(1, 1400 / Math.max(im.naturalWidth, im.naturalHeight));
          const c = newCanvas(im.naturalWidth * s, im.naturalHeight * s);
          const ctx = c.getContext("2d"); ctx.drawImage(im, 0, 0, c.width, c.height);
          const id = ctx.getImageData(0, 0, c.width, c.height), d = id.data;
          for (let i = 0; i < d.length; i += 4) { const lum = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; const a = clamp((200 - lum) * 3, 0, 255); d[i + 3] = a; if (a) { d[i] = d[i] * 0.6; d[i + 1] = d[i + 1] * 0.6; d[i + 2] = d[i + 2] * 0.6; } }
          ctx.putImageData(id, 0, 0);
          src = trimCanvas(c);
          prev.innerHTML = ""; if (src) prev.append(h("img", { src, style: { maxWidth: "100%", maxHeight: "120px", background: "#fff" } }));
        } }, icon("image"), "Choose picture"), prev);
        getSrc = () => src;
      }
    };
    body.append(saved, seg, pane, h("div", { class: "btns mt" }, h("button", { class: "btn primary grow", onclick: () => { const s = getSrc && getSrc(); if (!s) { toast(tab === "type" ? "Type your name first." : tab === "draw" ? "Sign in the box first." : "Choose a picture first."); return; } SigStore.add(kind, s); closeSheet(s); } }, "Use"), h("button", { class: "btn", onclick: () => closeSheet(null) }, "Cancel")));
    showSaved();
    setTab("draw");
    openSheet(initials ? "Your initials" : "Your signature", body, v => res(v || null));
  });
}

/* ---------- Scanner: corner adjust, perspective flattening, clean-up filters ---------- */
function solveHomography(src, dst) {
  // Solves the 3x3 matrix mapping 4 dst points to 4 src points.
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = dst[i], [u, v] = src[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const n = 8;
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = 0; r < n; r++) { if (r === c) continue; const f = A[r][c] / A[c][c]; for (let k = c; k < n; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
  }
  const x = b.map((v, i) => v / A[i][i]);
  return [...x, 1];
}
function warpQuad(img, quad) {
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let W = Math.round(Math.max(d(quad[0], quad[1]), d(quad[3], quad[2])));
  let H = Math.round(Math.max(d(quad[0], quad[3]), d(quad[1], quad[2])));
  const s = Math.min(1, 2600 / Math.max(W, H));
  W = Math.max(10, Math.round(W * s)); H = Math.max(10, Math.round(H * s));
  const src = newCanvas(img.width || img.naturalWidth, img.height || img.naturalHeight);
  src.getContext("2d").drawImage(img, 0, 0);
  const sd = src.getContext("2d").getImageData(0, 0, src.width, src.height).data, sw = src.width, sh = src.height;
  const m = solveHomography(quad, [[0, 0], [W, 0], [W, H], [0, H]]);
  const out = newCanvas(W, H), octx = out.getContext("2d"), od = octx.createImageData(W, H), o = od.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const den = m[6] * x + m[7] * y + m[8];
    const u = (m[0] * x + m[1] * y + m[2]) / den, v = (m[3] * x + m[4] * y + m[5]) / den;
    const x0 = Math.floor(u), y0 = Math.floor(v);
    const j = (y * W + x) * 4;
    if (x0 < 0 || y0 < 0 || x0 >= sw - 1 || y0 >= sh - 1) { o[j] = o[j + 1] = o[j + 2] = 255; o[j + 3] = 255; continue; }
    const fx = u - x0, fy = v - y0, i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
    for (let c = 0; c < 3; c++) o[j + c] = (sd[i00 + c] * (1 - fx) + sd[i10 + c] * fx) * (1 - fy) + (sd[i01 + c] * (1 - fx) + sd[i11 + c] * fx) * fy;
    o[j + 3] = 255;
  }
  octx.putImageData(od, 0, 0);
  src.width = src.height = 1;
  return out;
}
function applyScanFilter(c, mode) {
  if (mode === "color") return c;
  const ctx = c.getContext("2d"), id = ctx.getImageData(0, 0, c.width, c.height), d = id.data;
  const W = c.width, H = c.height;
  // Even out shadows: divide by a blurred background estimate.
  const bs = 24, gw = Math.ceil(W / bs), gh = Math.ceil(H / bs), bg = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    let mx = 0;
    for (let y = gy * bs; y < Math.min(H, gy * bs + bs); y += 3) for (let x = gx * bs; x < Math.min(W, gx * bs + bs); x += 3) { const i = (y * W + x) * 4; const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; if (l > mx) mx = l; }
    bg[gy * gw + gx] = mx;
  }
  const bgAt = (x, y) => { const gx = clamp(x / bs - 0.5, 0, gw - 1), gy = clamp(y / bs - 0.5, 0, gh - 1); const x0 = Math.floor(gx), y0 = Math.floor(gy), x1 = Math.min(gw - 1, x0 + 1), y1 = Math.min(gh - 1, y0 + 1), fx = gx - x0, fy = gy - y0; return (bg[y0 * gw + x0] * (1 - fx) + bg[y0 * gw + x1] * fx) * (1 - fy) + (bg[y1 * gw + x0] * (1 - fx) + bg[y1 * gw + x1] * fx) * fy; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const b = Math.max(60, bgAt(x, y));
    if (mode === "enhance") { for (let k = 0; k < 3; k++) d[i + k] = clamp(d[i + k] * 255 / b * 1.05 - 8, 0, 255); }
    else {
      const l = clamp((0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) * 255 / b, 0, 255);
      const v = mode === "bw" ? (l > 175 ? 255 : clamp((l - 110) * 3.5, 0, 255)) : clamp((l - 30) * 1.15, 0, 255);
      d[i] = d[i + 1] = d[i + 2] = v;
    }
  }
  ctx.putImageData(id, 0, 0);
  return c;
}
/* Rough document-edge finder: brightest large region's corners. Returns 4 points or null. */
function guessCorners(img) {
  const s = 240 / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
  const W = Math.max(8, Math.round((img.naturalWidth || img.width) * s)), H = Math.max(8, Math.round((img.naturalHeight || img.height) * s));
  const c = newCanvas(W, H), ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const lum = new Float32Array(W * H);
  let sum = 0;
  for (let i = 0; i < W * H; i++) { lum[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2]; sum += lum[i]; }
  const sorted = Array.from(lum).sort((a, b) => a - b);
  const thr = Math.max(sum / (W * H), sorted[Math.floor(sorted.length * 0.5)]) * 1.02;
  let best = [null, null, null, null], score = [-Infinity, -Infinity, -Infinity, -Infinity], n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (lum[y * W + x] < thr) continue;
    n++;
    const sc = [-x - y, x - y, x + y, -x + y];
    for (let k = 0; k < 4; k++) if (sc[k] > score[k]) { score[k] = sc[k]; best[k] = [x, y]; }
  }
  if (n < W * H * 0.12 || best.some(p => !p)) return null;
  const area = Math.abs((best[1][0] - best[0][0]) * (best[3][1] - best[0][1]));
  if (area < W * H * 0.15 || n > W * H * 0.97) return null;
  return best.map(p => [p[0] / s, p[1] / s]);
}
function scanAdjust(img, init) {
  return new Promise(res => {
    const W = img.naturalWidth, H = img.naturalHeight;
    let quad = init ? init.map(p => p.slice()) : (guessCorners(img) || [[W * 0.04, H * 0.04], [W * 0.96, H * 0.04], [W * 0.96, H * 0.96], [W * 0.04, H * 0.96]]);
    const ed = h("div", { class: "ed", style: { background: "#0b0c0c", color: "#fff" } });
    const stage = h("div", { class: "stage", style: { background: "#0b0c0c", display: "flex", alignItems: "center", justifyContent: "center", touchAction: "none" } });
    const box = h("div", { class: "scanstage" });
    const cv = h("canvas");
    const NS = "http://www.w3.org/2000/svg";
    const svgEl = document.createElementNS(NS, "svg");
    const poly = document.createElementNS(NS, "polygon");
    poly.setAttribute("fill", "rgba(43,125,233,.18)"); poly.setAttribute("stroke", "#2b7de9"); poly.setAttribute("stroke-width", "2");
    svgEl.append(poly);
    const dots = quad.map(() => { const c = document.createElementNS(NS, "circle"); c.setAttribute("r", "14"); c.setAttribute("fill", "#2b7de9"); c.setAttribute("stroke", "#fff"); c.setAttribute("stroke-width", "3"); svgEl.append(c); return c; });
    box.append(cv, svgEl); stage.append(box);
    let k = 1;
    const layout = () => {
      const r = stage.getBoundingClientRect();
      k = Math.min((r.width - 40) / W, (r.height - 40) / H);
      box.style.width = W * k + "px"; box.style.height = H * k + "px";
      cv.width = Math.round(W * k * Math.min(2, devicePixelRatio || 1)); cv.height = Math.round(H * k * Math.min(2, devicePixelRatio || 1));
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      paint();
    };
    const paint = () => {
      poly.setAttribute("points", quad.map(p => p[0] * k + "," + p[1] * k).join(" "));
      dots.forEach((c, i) => { c.setAttribute("cx", quad[i][0] * k); c.setAttribute("cy", quad[i][1] * k); });
    };
    let drag = -1;
    box.addEventListener("pointerdown", e => {
      const r = box.getBoundingClientRect(), x = (e.clientX - r.left) / k, y = (e.clientY - r.top) / k;
      let bi = -1, bd = Infinity; quad.forEach((p, i) => { const dd = Math.hypot(p[0] - x, p[1] - y); if (dd < bd) { bd = dd; bi = i; } });
      if (bd * k < 60) { drag = bi; box.setPointerCapture(e.pointerId); e.preventDefault(); }
    });
    box.addEventListener("pointermove", e => { if (drag < 0) return; const r = box.getBoundingClientRect(); quad[drag] = [clamp((e.clientX - r.left) / k, 0, W), clamp((e.clientY - r.top) / k, 0, H)]; paint(); });
    box.addEventListener("pointerup", () => { drag = -1; });
    const done = v => { window.removeEventListener("resize", layout); window.onAndroidBack = prevBack; ed.remove(); res(v); };
    const prevBack = window.onAndroidBack;
    window.onAndroidBack = () => { done(null); return true; };
    ed.append(h("div", { class: "edtop", style: { background: "#0b0c0c", borderColor: "#222" } }, h("button", { class: "ib", style: { color: "#fff" }, onclick: () => done(null) }, icon("close")), h("b", null, "Line up the corners"),
      h("button", { class: "btn small", style: { background: "#1f2321", color: "#fff", borderColor: "#3a403d" }, onclick: () => { quad = [[0, 0], [W, 0], [W, H], [0, H]]; paint(); } }, "Whole photo"),
      h("button", { class: "btn small primary", onclick: () => done(quad) }, "Next")), stage,
      h("div", { class: "center small", style: { padding: "8px 12px 16px", color: "#b7bfbb" } }, "Drag the blue dots onto the corners of the paper."));
    document.body.append(ed);
    window.addEventListener("resize", layout);
    setTimeout(layout, 30);
  });
}
