/* FreeDF screens: home, tools, results, viewer, recent files and settings. */
"use strict";

["crop", "edit", "sign", "redact"].forEach(id => { TOOL(id).interactive = true; });
const KEYWORDS = { merge: "combine join", split: "separate cut", remove: "delete pages", extract: "pull pages", organize: "reorder sort arrange move", scan: "camera photo document", compress: "shrink reduce size smaller", repair: "fix broken damaged", ocr: "searchable text recognize scanned", jpg2pdf: "image photo picture png", word2pdf: "docx doc", ppt2pdf: "pptx slides", excel2pdf: "xlsx csv spreadsheet", html2pdf: "web page url website", pdf2jpg: "image picture png", pdf2word: "docx doc", pdf2ppt: "pptx slides", pdf2excel: "xlsx spreadsheet table", pdfa: "archive", rotate: "turn", pagenums: "number", watermark: "stamp", crop: "trim margins", edit: "text draw annotate highlight", forms: "fill fields", unlock: "password remove decrypt", protect: "password encrypt lock", sign: "signature initials", redact: "black out hide censor", compare: "diff difference", summarize: "summary ai key points", translate: "language spanish french", markdown: "md notes" };
const NEXT_TOOLS = ["compress", "sign", "protect", "merge", "organize", "watermark", "pagenums", "edit", "ocr", "split", "pdf2word"];

const App = {
  stack: [],
  incoming: [],
  el: () => $("#app"),
  show(render, opts) {
    const node = render();
    const app = this.el();
    app.innerHTML = "";
    app.append(node);
    window.scrollTo(0, 0);
    if (!opts || !opts.replace) this.stack.push(render); else this.stack[this.stack.length - 1] = render;
  },
  back() {
    if (Busy.token) return true;
    if (sheetOpen()) { closeSheet(); return true; }
    if (this.stack.length <= 1) return false;
    this.stack.pop();
    const r = this.stack[this.stack.length - 1];
    const app = this.el(); app.innerHTML = ""; app.append(r()); window.scrollTo(0, 0);
    return true;
  },
  home() { this.stack = []; this.show(() => homeScreen()); },
  openTool(id, files) {
    const tool = TOOL(id);
    const ctx = { tool, files: (files || []).slice(), opts: Object.assign({}, tool.defaults || {}) };
    this.show(() => toolScreen(ctx));
  }
};
window.onAndroidBack = () => App.back();

function topBar(title, sub, right) {
  const bar = h("div", { class: "top" },
    h("button", { class: "ib", "aria-label": "Back", onclick: () => { if (!App.back()) App.home(); } }, icon("back")),
    h("h1", null, title, sub ? h("span", { class: "sub" }, sub) : null), right || null);
  return bar;
}
window.addEventListener("scroll", () => { const t = $(".top"); if (t) t.classList.toggle("scrolled", window.scrollY > 4); }, { passive: true });
function catOf(tool) { return CATS.find(c => c.id === tool.cat); }
function toolIcon(tool, big) { return h("div", { class: "ticon" + (big ? " big" : ""), style: { color: catOf(tool).color } }, icon(tool.icon)); }

/* ---------- Home ---------- */
function homeScreen() {
  const wrap = h("div");
  const bar = h("div", { class: "top" },
    h("div", { class: "brand", html: LOGO_SVG + '<div><b>FreeDF</b><span>Every PDF tool. Free, offline, private.</span></div>' }),
    h("button", { class: "ib", "aria-label": "How to use FreeDF", onclick: () => App.show(() => guideScreen()) }, icon("help")),
    h("button", { class: "ib", "aria-label": "Recent files", onclick: () => App.show(() => recentScreen()) }, icon("clock")),
    h("button", { class: "ib", "aria-label": "Settings and about", onclick: () => App.show(() => aboutScreen()) }, icon("info")));
  const body = h("div", { class: "wrap" });
  const q = h("input", { type: "search", placeholder: "Search tools", "aria-label": "Search tools", autocomplete: "off" });
  const list = h("div");
  const paint = () => {
    const s = q.value.trim().toLowerCase();
    list.innerHTML = "";
    for (const c of CATS) {
      const tools = TOOLS.filter(t => t.cat === c.id && (!s || (t.name + " " + t.desc + " " + (KEYWORDS[t.id] || "")).toLowerCase().includes(s)));
      if (!tools.length) continue;
      list.append(h("div", { class: "section" }, h("i", { style: { background: c.color } }), c.name),
        h("div", { class: "grid" }, tools.map(t => h("button", { class: "tool", onclick: () => App.openTool(t.id, App.incoming.length ? App.incoming : null) }, toolIcon(t), h("b", null, t.name), h("small", null, t.desc)))));
    }
    if (!list.children.length) list.append(h("div", { class: "empty" }, "No tool matches “" + q.value + "”."));
  };
  q.addEventListener("input", paint);
  const banner = installBanner();
  if (banner) body.append(banner);
  body.append(h("div", { class: "search" }, icon("search"), q));
  const tip = tipCard("home");
  if (tip) body.append(tip);
  if (App.incoming.length) body.append(incomingCard());
  body.append(list);
  paint();
  wrap.append(bar, body);
  return wrap;
}
function incomingCard() {
  const files = App.incoming;
  const kinds = new Set(files.map(kindOf));
  const fit = TOOLS.filter(t => { const a = t.accept; return [...kinds].every(k => a === k || (a === "pdf+image" && (k === "pdf" || k === "image"))) && (t.multiple || files.length === 1); });
  const pick = ["merge", "compress", "sign", "edit", "pdf2word", "organize", "split", "protect", "jpg2pdf", "word2pdf", "excel2pdf", "ppt2pdf", "ocr", "summarize"].map(TOOL).filter(t => fit.includes(t)).slice(0, 6);
  return h("div", { class: "card pad mt" },
    h("div", { class: "flex" }, h("div", { class: "grow" }, h("b", null, files.length === 1 ? files[0].name : files.length + " files"), h("div", { class: "small muted" }, "Pick a tool below to use " + (files.length === 1 ? "it" : "them") + ".")),
      h("button", { class: "ib", "aria-label": "Clear", onclick: () => { App.incoming = []; App.home(); } }, icon("close"))),
    pick.length ? h("div", { class: "chips mt" }, pick.map(t => h("button", { class: "chip", onclick: () => App.openTool(t.id, files) }, icon(t.icon), t.name))) : null);
}

/* ---------- A tool ---------- */
function acceptsFile(tool, f) {
  const k = kindOf(f), a = tool.accept;
  if (a === "pdf+image") return k === "pdf" || k === "image";
  return a === k;
}
function toolScreen(ctx) {
  const tool = ctx.tool;
  const wrap = h("div");
  const body = h("div", { class: "wrap" });
  const filesBox = h("div");
  const optsBox = h("div", { class: "mt" });
  const btn = h("button", { class: "btn primary", onclick: () => runTool(ctx) }, tool.action || "Start");
  const bar = h("div", { class: "actionbar" }, h("div", { class: "inner" }, btn));
  const multiple = !!tool.multiple;
  const min = tool.min || 1;
  const ready = () => {
    const ok = tool.ready ? tool.ready(ctx) : ctx.files.length >= min;
    btn.disabled = !ok;
    bar.classList.toggle("hidden", !ctx.files.length && !tool.allowNoFiles);
  };
  ctx.refresh = () => { paintFiles(); paintOpts(); };
  const addFiles = async list => {
    const ok = [], bad = [];
    for (const f of list) (acceptsFile(tool, f) ? ok : bad).push(f);
    if (bad.length) toast((bad.length === 1 ? bad[0].name + " isn't" : bad.length + " files aren't") + " a " + ACCEPT_LABEL[tool.accept] + " file.", 3500);
    if (!ok.length) return;
    if (!multiple) ctx.files = [ok[0]];
    else ctx.files = ctx.files.concat(ok);
    if (tool.max) ctx.files = ctx.files.slice(0, tool.max);
    ctx.items = null; ctx.scans = ctx.scans || null;
    ctx.refresh();
  };
  const pick = async capture => addFiles(await pickFiles({ accept: ACCEPT[tool.accept], multiple, capture }));
  const paintFiles = () => {
    filesBox.innerHTML = "";
    if (!ctx.files.length) {
      if (tool.allowNoFiles) { filesBox.append(h("div", { class: "btns" }, h("button", { class: "btn", onclick: () => pick() }, icon("file"), "Choose " + ACCEPT_LABEL[tool.accept] + " file"))); return; }
      const drop = h("div", { class: "drop" },
        toolIcon(tool, true),
        h("div", { class: "btns", style: { justifyContent: "center" } },
          tool.camera ? h("button", { class: "btn primary", onclick: () => pick(true) }, icon("camera"), "Take photo") : null,
          h("button", { class: "btn " + (tool.camera ? "" : "primary"), onclick: () => pick() }, icon(tool.accept === "image" ? "image" : "file"), "Choose " + ACCEPT_LABEL[tool.accept] + (multiple ? " files" : " file"))),
        h("p", null, tool.camera ? "Take photos of each page, or pick photos you already have." : multiple ? "You can pick several at once." : "Your file stays on this device."));
      drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
      drop.addEventListener("dragleave", () => drop.classList.remove("over"));
      drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("over"); addFiles(Array.from(e.dataTransfer.files || [])); });
      filesBox.append(drop);
      return;
    }
    if (tool.id === "scan") return;
    const list = h("div", { class: "list" });
    ctx.files.forEach((f, i) => {
      const th = h("div", { class: "thumb" });
      const info = h("div", { class: "s" }, fmtSize(f.size));
      const k = kindOf(f);
      if (k === "pdf") {
        pageCount(f).then(n => { info.textContent = fmtSize(f.size) + " · " + n + " page" + (n === 1 ? "" : "s") + (f._wasLocked ? " · unlocked" : ""); th.append(thumbImg(f, 1, 46)); })
          .catch(e => { if (e && e.cancelled) { ctx.files.splice(ctx.files.indexOf(f), 1); ctx.refresh(); return; } info.textContent = niceError(e); info.style.color = "var(--bad)"; });
      } else if (k === "image") { const u = URL.createObjectURL(f); th.append(h("img", { src: u, alt: "" })); }
      else th.textContent = (fileExt(f.name) || "?").toUpperCase();
      const row = h("div", { class: "row" },
        multiple && tool.sortable && ctx.files.length > 1 ? h("span", { class: "handle", "aria-label": "Drag to reorder" }, icon("grip")) : null,
        th, h("div", { class: "main" }, h("div", { class: "t" }, f.name), info),
        h("button", { class: "ib", "aria-label": "Remove " + f.name, onclick: () => { ctx.files.splice(i, 1); ctx.items = null; ctx.refresh(); } }, icon("close")));
      list.append(row);
    });
    filesBox.append(list);
    const extra = h("div", { class: "btns mt" });
    if (multiple && (!tool.max || ctx.files.length < tool.max)) extra.append(h("button", { class: "btn small", onclick: () => pick() }, icon("plus"), "Add more"));
    if (tool.id === "compare" && ctx.files.length === 2) extra.append(h("button", { class: "btn small", onclick: () => { ctx.files.reverse(); ctx.refresh(); } }, icon("down"), "Swap old and new"));
    if (!multiple) extra.append(h("button", { class: "btn small", onclick: () => pick() }, icon("file"), "Choose a different file"));
    filesBox.append(extra);
    if (multiple && tool.sortable && ctx.files.length > 1) need("sortable").then(() => Sortable.create(list, { handle: ".handle", animation: 150, onEnd: ev => { const [m] = ctx.files.splice(ev.oldIndex, 1); ctx.files.splice(ev.newIndex, 0, m); } }));
    if (ctx.files.length < min) filesBox.append(h("p", { class: "hint" }, "Add " + (min - ctx.files.length) + " more file" + (min - ctx.files.length === 1 ? "" : "s") + " to continue."));
  };
  let optsGen = 0;
  const paintOpts = async () => {
    const gen = ++optsGen;
    optsBox.innerHTML = "";
    ready();
    if (!tool.options || (!ctx.files.length && !tool.allowNoFiles)) return;
    if (ctx.files.length < min && tool.id !== "scan") return;
    optsBox.append(h("div", { class: "center muted mt" }, h("span", { class: "spin" })));
    try {
      const el = await tool.options(ctx);
      if (gen !== optsGen) return;
      optsBox.innerHTML = "";
      if (el) optsBox.append(el);
    } catch (e) {
      if (gen !== optsGen) return;
      optsBox.innerHTML = "";
      if (e && e.cancelled) { ctx.files = []; ctx.refresh(); return; }
      optsBox.append(note(niceError(e), "bad"));
    }
    ready();
    if (tool.id === "html2pdf") optsBox.addEventListener("input", ready);
  };
  const tip = tipCard(tool.cat);
  if (tip) body.append(tip);
  body.append(h("div", { class: "flex mb" }, toolIcon(tool, true), h("p", { class: "intro grow", style: { margin: 0 } }, tool.desc)), filesBox, optsBox);
  wrap.append(topBar(tool.name), body, bar);
  ctx.refresh();
  if (!ctx.files.length && tool.id === "scan" && !ctx.autoOpened) { ctx.autoOpened = true; }
  return wrap;
}
async function runTool(ctx) {
  const tool = ctx.tool;
  if (!tool.interactive) Busy.on(tool.name + "…", { cancel: true });
  try {
    const res = await tool.run(ctx);
    Busy.off();
    for (const o of res.outs || []) Recents.add(o, tool.name);
    App.show(() => resultScreen(ctx, res));
  } catch (e) {
    Busy.off();
    if (e && e.cancelled) { if (!tool.interactive) toast("Stopped."); return; }
    console.error(e);
    openSheet("Couldn't finish", h("div", null, h("p", { style: { marginTop: 0 } }, niceError(e)), h("button", { class: "btn block", onclick: () => closeSheet() }, "OK")));
  }
}

/* ---------- Results ---------- */
function outRow(o, opts) {
  const k = kindOf({ name: o.name, type: o.mime });
  const th = h("div", { class: "thumb" }, (fileExt(o.name) || "").toUpperCase());
  if (k === "image") { th.textContent = ""; th.append(h("img", { src: URL.createObjectURL(outBlob(o)), alt: "" })); }
  else if (k === "pdf" && outSize(o) < 80e6) { const f = outToFile(o); th.textContent = ""; th.append(thumbImg(f, 1, 46)); }
  const viewable = k === "pdf" || k === "image" || /^text\//.test(o.mime || "");
  const acts = h("div", { class: "btns", style: { marginTop: "8px" } },
    viewable ? h("button", { class: "btn small", onclick: () => App.show(() => viewerScreen(o)) }, icon("eye"), "View") : null,
    h("button", { class: "btn small primary", onclick: () => saveOut(o) }, icon("save"), IS_ANDROID ? "Save" : IS_IOS ? "Save / Share" : "Download"),
    IS_IOS ? null : h("button", { class: "btn small", onclick: () => shareOuts([o]) }, icon("share"), "Share"),
    IS_ANDROID ? h("button", { class: "btn small", onclick: () => openWithOut(o) }, icon("external"), "Open") : null,
    opts && opts.remove ? h("button", { class: "btn small danger", onclick: opts.remove }, icon("trash")) : null);
  return h("div", { class: "row", style: { flexWrap: "wrap" } }, th, h("div", { class: "main" }, h("div", { class: "t" }, o.name), h("div", { class: "s" }, fmtSize(outSize(o)) + (opts && opts.sub ? " · " + opts.sub : ""))), h("div", { style: { flexBasis: "100%" } }, acts));
}
function resultScreen(ctx, res) {
  const tool = ctx.tool, outs = res.outs || [];
  const body = h("div", { class: "wrap" });
  body.append(h("div", { class: "done" }, h("div", { class: "ok" }, icon("check")), h("h2", null, "Done"), res.summary ? h("p", null, res.summary) : null));
  const tip = tipCard("results");
  if (tip) body.append(tip);
  if (res.stats) body.append(h("div", { class: "stat" }, res.stats.map(([v, l]) => h("div", null, h("b", null, v), h("span", null, l)))));
  if (res.view) body.append(h("div", { class: "mt" }, res.view));
  if (res.copyText) body.append(h("div", { class: "btns mt" }, h("button", { class: "btn small", onclick: async () => { try { await navigator.clipboard.writeText(res.copyText); toast("Copied"); } catch (e) { toast("Couldn't copy on this device."); } } }, icon("copy"), "Copy text")));
  if (outs.length > 1) {
    body.append(h("div", { class: "section" }, outs.length + " files"),
      h("div", { class: "btns mb" },
        h("button", { class: "btn primary", onclick: async () => { Busy.on("Making a ZIP…"); try { const z = await zipOuts(outs, cleanName(res.zipName || tool.name + ".zip")); Busy.off(); await saveOut(z); } catch (e) { Busy.off(); toast(niceError(e)); } } }, icon("zip"), "Save all as ZIP"),
        h("button", { class: "btn", onclick: () => shareOuts(outs) }, icon("share"), "Share all")));
  } else body.append(h("div", { class: "section" }, "Your file"));
  const list = h("div", { class: "list" });
  outs.slice(0, 60).forEach(o => list.append(outRow(o)));
  if (outs.length > 60) list.append(h("p", { class: "hint" }, "And " + (outs.length - 60) + " more in the ZIP."));
  body.append(list);
  const pdfs = outs.filter(o => kindOf({ name: o.name, type: o.mime }) === "pdf");
  if (pdfs.length) {
    const next = NEXT_TOOLS.filter(id => id !== tool.id).slice(0, 8).map(TOOL);
    body.append(h("div", { class: "section" }, "Keep going"),
      h("div", { class: "chips" }, next.map(t => h("button", { class: "chip", onclick: () => App.openTool(t.id, pdfs.slice(0, t.multiple ? 50 : 1).map(outToFile)) }, icon(t.icon), t.name))));
  }
  body.append(h("div", { class: "btns mt", style: { marginTop: "24px" } },
    h("button", { class: "btn", onclick: () => App.openTool(tool.id) }, icon("plus"), "New " + tool.name),
    h("button", { class: "btn", onclick: () => { App.incoming = []; App.home(); } }, "All tools")));
  const top = topBar(tool.name);
  top.querySelector(".ib").onclick = () => App.home();
  return h("div", null, top, body);
}

/* ---------- Viewer ---------- */
function viewerScreen(o) {
  const box = h("div", { class: "viewer" });
  const k = kindOf({ name: o.name, type: o.mime });
  if (k === "image") box.append(h("div", { class: "vp" }, h("img", { src: URL.createObjectURL(outBlob(o)), alt: o.name })));
  else if (/^text\//.test(o.mime || "") || /\.(md|txt|csv)$/i.test(o.name)) { outBytes(o).then(b => box.append(h("pre", null, new TextDecoder().decode(b).slice(0, 200000)))); }
  else {
    const f = outToFile(o);
    pjsDoc(f).then(doc => {
      const io = new IntersectionObserver(ents => ents.forEach(async en => {
        if (!en.isIntersecting || en.target._done) return;
        en.target._done = true;
        const page = await doc.getPage(+en.target.dataset.n);
        const c = await renderPage(page, fitScale(page, en.target.clientWidth || 360, 2));
        en.target.style.aspectRatio = ""; en.target.append(c); page.cleanup();
      }), { rootMargin: "600px" });
      for (let n = 1; n <= doc.numPages; n++) {
        const vp = h("div", { class: "vp", dataset: { n }, style: { aspectRatio: "0.77" } });
        doc.getPage(n).then(p => { const v = p.getViewport({ scale: 1 }); if (!vp._done) vp.style.aspectRatio = v.width + " / " + v.height; });
        box.append(vp); io.observe(vp);
      }
    }).catch(e => box.append(note(niceError(e), "bad")));
  }
  const right = h("button", { class: "ib", "aria-label": IS_IOS ? "Save or share" : "Save", onclick: () => saveOut(o) }, icon(IS_IOS ? "share" : "save"));
  return h("div", null, topBar(o.name, null, right), h("div", { class: "wrap" }, box));
}

/* ---------- Recent files ---------- */
function recentScreen() {
  const body = h("div", { class: "wrap" });
  const paint = async () => {
    const list = await Recents.list();
    body.innerHTML = "";
    if (!list.length) { body.append(h("div", { class: "empty" }, h("b", null, "No recent files"), h("p", null, "Files you make show up here, kept on this device only."))); return; }
    body.append(h("p", { class: "hint" }, "Your last " + list.length + " results, kept on this device only."));
    const box = h("div", { class: "list" });
    for (const r of list) {
      const o = { name: r.name, mime: r.mime, data: r.blob };
      box.append(outRow(o, { sub: r.tool + " · " + new Date(r.at).toLocaleDateString(), remove: async () => { await Recents.remove(r.id); paint(); } }));
    }
    body.append(box, h("div", { class: "btns mt" }, h("button", { class: "btn danger", onclick: async () => { if (await confirmSheet("Clear recent files?", "This removes the copies kept in FreeDF. Files you saved elsewhere stay.", "Clear", true)) { await Recents.clear(); paint(); } } }, icon("trash"), "Clear all")));
  };
  paint();
  const tip = tipCard("recent");
  return h("div", null, topBar("Recent files"), tip ? h("div", { class: "wrap", style: { paddingBottom: 0 } }, tip) : null, body);
}

/* ---------- Settings and about ---------- */
function aboutScreen() {
  const ctx = { opts: { theme: Settings.get("theme", "auto") } };
  const body = h("div", { class: "wrap" },
    h("div", { class: "card pad" }, h("div", { class: "flex", html: LOGO_SVG.replace('class="mark"', 'class="mark" style="width:52px;height:52px"') + '<div><b style="font-size:20px">FreeDF ' + APP_VERSION + '</b><div class="muted small">Every tool free. No accounts, no ads, no premium.</div></div>' }),
      h("p", { class: "small", style: { marginBottom: 0 } }, "Your files never leave this device. Everything, including OCR, conversions and translation, runs right here.")),
    tipCard("settings"),
    h("div", { class: "section" }, "Help"),
    h("div", { class: "btns" },
      h("button", { class: "btn small", onclick: () => App.show(() => guideScreen()) }, icon("help"), "How to use FreeDF"),
      h("button", { class: "btn small", onclick: () => { resetTips(); toast("Tips will show again"); } }, icon("info"), "Show tips again")),
    optSeg(ctx, "theme", "Appearance", [["auto", "Automatic"], ["light", "Light"], ["dark", "Dark"]], v => { Settings.set("theme", v); applyTheme(); }),
    h("div", { class: "section" }, "Storage"),
    h("div", { class: "btns" },
      h("button", { class: "btn small", onclick: async () => { await Recents.clear(); toast("Recent files cleared"); } }, icon("trash"), "Clear recent files"),
      h("button", { class: "btn small", onclick: () => { Settings.set("sigs.sig", []); Settings.set("sigs.init", []); toast("Saved signatures deleted"); } }, icon("trash"), "Delete saved signatures"),
      typeof TrPacks !== "undefined" ? h("button", { class: "btn small", onclick: async () => { await TrPacks.clear(); toast("Language packs removed"); } }, icon("trash"), "Remove language packs") : null),
    IS_ANDROID ? h("p", { class: "hint" }, "Saved files go to Documents/FreeDF on your phone.") : IS_IOS ? h("p", { class: "hint" }, "Use Save / Share, then Save to Files, to keep a result in the Files app.") : null,
    h("div", { class: "section" }, "Made with open-source software"),
    h("p", { class: "small muted" }, "pdf.js (Apache-2.0), pdf-lib (MIT), qpdf (Apache-2.0), Tesseract.js (Apache-2.0), Bergamot translator and Mozilla translation models (MPL-2.0), SheetJS CE (Apache-2.0), Mammoth (BSD-2), PptxGenJS (MIT), JSZip (MIT), SortableJS (MIT), jsdiff (BSD-3), pako (MIT), fontkit (MIT). Fonts: Liberation, Carlito, Caladea and Dancing Script (SIL OFL)."));
  return h("div", null, topBar("Settings"), body);
}

/* ---------- Files shared into the Android app ---------- */
async function takeIncoming() {
  if (!IS_ANDROID || !window.AndroidBridge.takeIncoming) return;
  let list = [];
  try { list = JSON.parse(window.AndroidBridge.takeIncoming() || "[]"); } catch (e) { list = []; }
  if (!list.length) return;
  const files = [];
  for (const it of list) {
    try { const r = await fetch(it.url); const b = new Uint8Array(await r.arrayBuffer()); files.push(makeFile(b, it.name, it.mime || mimeFor(it.name))); }
    catch (e) { toast("Couldn't read " + it.name); }
  }
  if (!files.length) return;
  App.incoming = files;
  App.home();
}
window.onIncomingFiles = takeIncoming;

/* ---------- Start ---------- */
App.home();
takeIncoming();
if ("serviceWorker" in navigator && !IS_ANDROID && location.protocol === "https:") {
  window.addEventListener("load", () => { navigator.serviceWorker.register("sw.js").catch(() => { /* offline copy unavailable */ }); });
}
