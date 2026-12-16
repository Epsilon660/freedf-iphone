/* FreeDF core: platform bridge, small UI helpers, files, saving and sharing, settings, recents, loaders. */
"use strict";

const APP_VERSION = "1.2";
const IS_ANDROID = !!window.AndroidBridge;
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const IS_STANDALONE = window.navigator.standalone === true || !!(window.matchMedia && matchMedia("(display-mode: standalone)").matches);

/* ---------- DOM ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k === "html") el.innerHTML = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k in el && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tick = () => new Promise(r => setTimeout(r, 0));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let _uid = 0;
const uid = () => Date.now().toString(36) + (++_uid).toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- Icons (24px stroke) ---------- */
const DOC = "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5";
const ICONS = {
  back: "M19 12H5M12 19l-7-7 7-7",
  close: "M18 6 6 18M6 6l12 12",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.6-3.6",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01",
  help: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.6 9.2a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.5M12 17h.01",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  check: "M5 12.5l4.5 4.5L19 7.5",
  share: "M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5",
  save: "M12 4v11M7 10l5 5 5-5M5 20h14",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  grip: ["M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01", { "stroke-width": 3 }],
  rotcw: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  rotccw: "M4 11a8 8 0 1 1 2.3 5.7M4 4v7h7",
  file: DOC,
  right: "M9 6l6 6-6 6",
  left: "M15 6l-6 6 6 6",
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
  camera: "M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 10a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 8.5h.01",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  text: "M5 7V4h14v3M12 4v16M9 20h6",
  pen: "M16 3l5 5L8 21H3v-5z",
  square: "M4 4h16v16H4z",
  circle: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
  line: "M5 19L19 5",
  arrow: "M5 19L19 5M10 5h9v9",
  highlight: "M9 11l-5 5v4h4l5-5M9 11l6-6 4 4-6 6zM14 20h6",
  whiteout: "M4 20h16M7 16l-3-3 9-9 7 7-6 6H9z",
  undo: "M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
  moon: "M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z",
  zip: DOC + "M10 9h2M10 12h2M10 15h2v3h-2z",
  sliders: "M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4",
  date: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  initials: "M4 18l3-12 3 12M5.2 14h3.6M14 18V6h3.5a3 3 0 0 1 0 6H14M17.5 12a3 3 0 0 1 0 6H14",
  fit: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
  wand: "M15 4V2M15 10V8M11 6h2M17 6h2M13 8 3 18l3 3L16 11M17.5 15l1 2 2 1-2 1-1 2-1-2-2-1 2-1z",
  // tools
  merge: "M6 4v5l6 5v6M18 4v5l-6 5M9 17l3 3 3-3",
  split: "M12 20v-7M12 13L6 7V4M12 13l6-6V4M3 7l3-3 3 3M15 7l3-3 3 3",
  removep: DOC + "M9.5 12.5l5 5M14.5 12.5l-5 5",
  extract: "M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h7M13 3v5h5v3M14 16h7M18 13l3 3-3 3",
  organize: "M4 4h6v7H4zM14 4h6v7h-6zM4 15h6v5H4zM14 15h6v5h-6z",
  scan: "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16",
  compress: "M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5",
  repair: "M15 4a5 5 0 0 0-4.6 7L4 17.4V20h2.6l6.4-6.4A5 5 0 0 0 20 9l-3 1-3-3 1-3z",
  ocr: "M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 9h8M12 9v7",
  word: DOC + "M8 12l1.3 5L12 13.5 14.7 17 16 12",
  ppt: DOC + "M10 18v-7h2.5a2 2 0 0 1 0 4H10",
  excel: DOC + "M9 11l6 7M15 11l-6 7",
  html: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z",
  pdfa: "M3 4h18v4H3zM5 8v12h14V8M10 12h4",
  hash: "M10 4L8 20M16 4l-2 16M4 9h16M3 15h16",
  drop: "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z",
  crop: "M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14",
  forms: "M4 4h16v6H4zM4 14h16v6H4zM7 7h5M7 17h3",
  lock: "M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4",
  unlock: "M6 11h12v10H6zM8 11V7a4 4 0 0 1 7.5-2",
  sign: "M3 17c3-1 4-8 6-8s0 7 2 7 2-3 3-3 1 2 3 2 2-1 4-1M3 21h18",
  redact: ["M4 5h16M4 10h16M4 15h6M4 20h10", {}, "M13 15.5h7", { "stroke-width": 4 }],
  compare: "M4 4h7v16H4zM13 4h7v16h-7zM6.5 9h2M15.5 13h2M6.5 13h2",
  summary: "M4 6h9M4 11h9M4 16h6M18 4l1 2.5 2.5 1-2.5 1L18 11l-1-2.5-2.5-1 2.5-1z",
  translate: "M4 5h8M8 3v2M5.5 5c1 3 3.5 6 6 7M10.5 5c-1 3-3.5 6-6.5 7M13 21l4-9 4 9M14.5 18h5",
  markdown: "M3 6h18v12H3zM6 15V9l2.5 3L11 9v6M16 9v6M14 13l2 2 2-2",
  view: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"
};
function icon(name, cls) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  if (cls) svg.setAttribute("class", cls);
  let spec = ICONS[name] || ICONS.file;
  if (typeof spec === "string") spec = [spec, {}];
  for (let i = 0; i < spec.length; i += 2) {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", spec[i]);
    const extra = spec[i + 1] || {};
    for (const k in extra) p.setAttribute(k, extra[k]);
    svg.appendChild(p);
  }
  return svg;
}
const LOGO_SVG = '<svg viewBox="0 0 64 64" class="mark" aria-hidden="true"><rect width="64" height="64" rx="15" fill="var(--accent)"/><path d="M21 14h16l9 9v25a3 3 0 0 1-3 3H21a3 3 0 0 1-3-3V17a3 3 0 0 1 3-3z" fill="#fff" opacity=".96"/><path d="M37 14v9h9" fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linejoin="round" opacity=".55"/><path d="M26 41V27h10M26 34h8" fill="none" stroke="var(--accent)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/* ---------- Settings ---------- */
const Settings = {
  get(k, d) { try { const v = localStorage.getItem("freedf." + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("freedf." + k, JSON.stringify(v)); } catch (e) { /* storage off */ } }
};
function systemDark() {
  if (IS_ANDROID) { try { return !!window.AndroidBridge.isDark(); } catch (e) { /* fall through */ } }
  return !!(window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
}
function applyTheme() {
  const t = Settings.get("theme", "auto");
  const dark = t === "dark" || (t === "auto" && systemDark());
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute("content", dark ? "#141212" : "#f4f3f1"));
}
applyTheme();
if (window.matchMedia) { try { matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme); } catch (e) { /* old */ } }

/* ---------- Toast, busy, sheets ---------- */
let toastT = 0;
function toast(msg, ms) {
  const t = $("#toast");
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), ms || 2600);
}
const Busy = {
  token: null,
  on(text, opts) {
    opts = opts || {};
    $("#busyText").textContent = text || "Working…";
    $("#busySub").textContent = opts.sub || "";
    this.pct(null);
    const c = $("#busyCancel");
    c.classList.toggle("hidden", !opts.cancel);
    this.token = { cancelled: false };
    const tok = this.token;
    c.onclick = () => { tok.cancelled = true; c.textContent = "Stopping…"; c.disabled = true; };
    c.textContent = "Cancel"; c.disabled = false;
    $("#busy").classList.add("on");
    return tok;
  },
  sub(s) { $("#busySub").textContent = s || ""; },
  text(s) { $("#busyText").textContent = s || ""; },
  pct(p) {
    const b = $("#busyBar");
    if (p == null) { b.classList.add("ind"); b.firstChild.style.width = ""; }
    else { b.classList.remove("ind"); b.firstChild.style.width = clamp(p, 0, 1) * 100 + "%"; }
  },
  step(i, n, label) { this.sub((label || "Page") + " " + (i + 1) + " of " + n); this.pct(n ? (i + 1) / n : null); },
  off() { $("#busy").classList.remove("on"); this.token = null; },
  check() { if (this.token && this.token.cancelled) throw new CancelledError(); }
};
class CancelledError extends Error { constructor() { super("Cancelled"); this.cancelled = true; } }

let sheetResolve = null;
function openSheet(title, body, onClose) {
  const s = $("#sheet");
  s.innerHTML = "";
  s.append(h("div", { class: "grab" }));
  if (title) s.append(h("h2", null, title));
  s.append(body);
  $("#sheetWrap").classList.add("open");
  s.scrollTop = 0;
  $("#sheetWrap .bd").onclick = () => closeSheet();
  sheetResolve = onClose || null;
}
function closeSheet(val) {
  $("#sheetWrap").classList.remove("open");
  const r = sheetResolve; sheetResolve = null;
  if (r) r(val);
}
function sheetOpen() { return $("#sheetWrap").classList.contains("open"); }
function chooseSheet(title, options) {
  return new Promise(res => {
    const box = h("div", null, options.map(o => h("button", { class: "opt", onclick: () => closeSheet(o.value) },
      o.icon ? icon(o.icon) : null, h("div", null, o.label, o.sub ? h("small", null, o.sub) : null))));
    openSheet(title, box, v => res(v === undefined ? null : v));
  });
}
function promptSheet(title, opts) {
  opts = opts || {};
  return new Promise(res => {
    const inp = h("input", { class: "in", type: opts.type || "text", placeholder: opts.placeholder || "", value: opts.value || "", autocomplete: "off", autocapitalize: "off", spellcheck: false });
    const err = h("div", { class: "hint", style: { color: "var(--bad)" } }, opts.error || "");
    const ok = () => closeSheet(inp.value);
    inp.addEventListener("keydown", e => { if (e.key === "Enter") ok(); });
    const body = h("div", null,
      opts.message ? h("p", { class: "muted", style: { marginTop: 0 } }, opts.message) : null,
      h("label", { class: "f" }, h("span", null, opts.label || ""), inp), err,
      h("div", { class: "btns mt" }, h("button", { class: "btn primary grow", onclick: ok }, opts.ok || "OK"), h("button", { class: "btn", onclick: () => closeSheet(null) }, "Cancel")));
    openSheet(title, body, v => res(v == null ? null : v));
    setTimeout(() => inp.focus(), 250);
  });
}
function confirmSheet(title, message, okText, danger) {
  return new Promise(res => {
    const body = h("div", null, h("p", { class: "muted", style: { marginTop: 0 } }, message),
      h("div", { class: "btns mt" }, h("button", { class: "btn grow " + (danger ? "danger" : "primary"), onclick: () => closeSheet(true) }, okText || "OK"), h("button", { class: "btn", onclick: () => closeSheet(false) }, "Cancel")));
    openSheet(title, body, v => res(!!v));
  });
}

/* ---------- Loading extra libraries on demand ---------- */
const scriptCache = {};
function loadScript(src) {
  if (scriptCache[src]) return scriptCache[src];
  scriptCache[src] = new Promise((ok, bad) => {
    const s = document.createElement("script");
    s.src = src; s.async = true;
    s.onload = () => ok(); s.onerror = () => { delete scriptCache[src]; bad(new Error("Couldn't load " + src)); };
    document.head.appendChild(s);
  });
  return scriptCache[src];
}
const LIBS = { xlsx: ["xlsx.full.min.js", "XLSX"], mammoth: ["mammoth.min.js", "mammoth"], pptx: ["pptxgen.min.js", "PptxGenJS"], sortable: ["sortable.min.js", "Sortable"], diff: ["diff.min.js", "Diff"], pako: ["pako.min.js", "pako"], fontkit: ["fontkit.min.js", "fontkit"], jszip: ["jszip.min.js", "JSZip"], tesseract: ["tesseract.min.js", "Tesseract"], qpdf: ["qpdf.js", "createQPDF"] };
async function need(...names) {
  for (const n of names) {
    const [file, glob] = LIBS[n];
    if (n === "pptx") await need("jszip");
    if (!window[glob]) await loadScript(file);
  }
}
function absURL(p) { return new URL(p, location.href).href; }

/* ---------- Files ---------- */
function fileExt(name) { const m = /\.([a-z0-9]+)$/i.exec(name || ""); return m ? m[1].toLowerCase() : ""; }
function baseName(name) { return String(name || "file").replace(/\.[a-z0-9]+$/i, ""); }
function cleanName(s) { return String(s || "file").replace(/[\\/:*?"<>|\x00-\x1f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "file"; }
function fmtSize(n) {
  if (n == null) return "";
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + " KB";
  return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + " MB";
}
const MIMES = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", txt: "text/plain", md: "text/markdown", html: "text/html", htm: "text/html", zip: "application/zip", csv: "text/csv",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", json: "application/json" };
function mimeFor(name) { return MIMES[fileExt(name)] || "application/octet-stream"; }
function kindOf(f) {
  const e = fileExt(f.name), t = f.type || "";
  if (e === "pdf" || t === "application/pdf") return "pdf";
  if (/^image\//.test(t) || /^(jpe?g|png|webp|gif|bmp|heic|heif|avif|tiff?)$/.test(e)) return "image";
  if (/^(docx|doc|odt|rtf|txt|md|markdown)$/.test(e)) return "word";
  if (/^(xlsx|xls|xlsm|csv|ods|tsv)$/.test(e)) return "excel";
  if (/^(pptx|ppt|odp)$/.test(e)) return "ppt";
  if (/^(html?|xhtml|mht)$/.test(e)) return "html";
  return "other";
}
async function readBytes(f) {
  if (f._bytes) return f._bytes;
  const buf = await f.arrayBuffer();
  f._bytes = new Uint8Array(buf);
  return f._bytes;
}
function makeFile(bytes, name, type) {
  const f = new File([bytes], name, { type: type || mimeFor(name) });
  if (bytes instanceof Uint8Array) f._bytes = bytes;
  return f;
}
let pickerInput = null;
function pickFiles(opts) {
  opts = opts || {};
  return new Promise(res => {
    if (pickerInput) pickerInput.remove();
    const inp = document.createElement("input");
    inp.type = "file";
    inp.className = "hidden";
    if (opts.accept) inp.accept = opts.accept;
    if (opts.multiple) inp.multiple = true;
    if (opts.capture) inp.setAttribute("capture", "environment");
    inp.onchange = () => { const files = Array.from(inp.files || []); inp.remove(); res(files); };
    document.body.appendChild(inp);
    pickerInput = inp;
    inp.click();
  });
}

/* ---------- Outputs: save, share, open ---------- */
/* An output is { name, mime, data: Uint8Array | Blob, note? } */
function outBlob(o) { return o.data instanceof Blob ? o.data : new Blob([o.data], { type: o.mime || mimeFor(o.name) }); }
async function outBytes(o) { return o.data instanceof Blob ? new Uint8Array(await o.data.arrayBuffer()) : o.data; }
function outSize(o) { return o.data instanceof Blob ? o.data.size : o.data.length; }
function outToFile(o) { const f = new File([o.data], o.name, { type: o.mime || mimeFor(o.name) }); if (o.data instanceof Uint8Array) f._bytes = o.data; return f; }

function b64FromBytes(u8, start, end) {
  let s = "";
  const CH = 0x8000;
  for (let i = start; i < end; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, Math.min(i + CH, end)));
  return btoa(s);
}
/* Android: the file is streamed to the app's own storage in pieces, then copied or shared natively. */
async function androidStage(o) {
  if (o._apath) return o._apath;
  const u8 = await outBytes(o);
  const id = window.AndroidBridge.outBegin(cleanName(o.name));
  const CH = 768 * 1024;
  for (let i = 0; i < u8.length; i += CH) {
    if (!window.AndroidBridge.outAppend(id, b64FromBytes(u8, i, Math.min(i + CH, u8.length)))) throw new Error("Couldn't write the file. Your phone's storage may be full.");
    if (i && i % (CH * 8) === 0) await tick();
  }
  o._apath = window.AndroidBridge.outEnd(id);
  if (!o._apath) throw new Error("Couldn't write the file.");
  return o._apath;
}
async function saveOut(o) {
  if (IS_ANDROID) {
    const p = await androidStage(o);
    let r = {};
    try { r = JSON.parse(window.AndroidBridge.exportToDocuments(p, cleanName(o.name), o.mime || mimeFor(o.name))); } catch (e) { r = { ok: false, error: String(e.message || e) }; }
    if (r.ok) { toast("Saved to " + (r.where || "Documents/FreeDF")); return true; }
    toast(r.error || "Couldn't save. Try Share instead.", 4000);
    return false;
  }
  if (IS_IOS && navigator.canShare) {
    const f = outToFile(o);
    if (navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f] }); return true; } catch (e) { if (e && e.name === "AbortError") return false; }
    }
  }
  const url = URL.createObjectURL(outBlob(o));
  const a = h("a", { href: url, download: cleanName(o.name) });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}
async function shareOuts(list) {
  if (!list.length) return;
  if (IS_ANDROID) {
    const paths = [];
    for (const o of list) paths.push(await androidStage(o));
    const mimes = Array.from(new Set(list.map(o => o.mime || mimeFor(o.name))));
    window.AndroidBridge.share(JSON.stringify(paths), mimes.length === 1 ? mimes[0] : "*/*");
    return;
  }
  const files = list.map(outToFile);
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files }); } catch (e) { if (!e || e.name !== "AbortError") toast("Couldn't open the share sheet."); }
    return;
  }
  for (const o of list) await saveOut(o);
}
async function openWithOut(o) {
  if (!IS_ANDROID) return shareOuts([o]);
  const p = await androidStage(o);
  if (!window.AndroidBridge.openWith(p, o.mime || mimeFor(o.name))) toast("No app on this phone opens " + (fileExt(o.name) || "this").toUpperCase() + " files.", 3500);
}
async function zipOuts(list, name) {
  await need("jszip");
  const zip = new JSZip();
  const used = {};
  for (const o of list) {
    let n = cleanName(o.name);
    if (used[n]) { let i = 2; while (used[baseName(n) + " (" + i + ")." + fileExt(n)]) i++; n = baseName(n) + " (" + i + ")." + fileExt(n); }
    used[n] = 1;
    zip.file(n, await outBytes(o));
  }
  const data = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
  return { name: name, mime: "application/zip", data };
}

/* ---------- Recent results (kept on this device) ---------- */
const Recents = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise(ok => {
    try {
      const r = indexedDB.open("freedf", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("recent", { keyPath: "id" });
      r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); r.onblocked = () => ok(null);
    } catch (e) { ok(null); }
  }));
  const tx = async (mode, fn) => {
    const db = await open(); if (!db) return null;
    return new Promise(ok => {
      const t = db.transaction("recent", mode), st = t.objectStore("recent");
      let out = null;
      const r = fn(st); if (r) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => ok(out); t.onerror = () => ok(null); t.onabort = () => ok(null);
    });
  };
  const MAX = 20;
  return {
    async add(o, tool) {
      try {
        const rec = { id: uid(), name: o.name, mime: o.mime || mimeFor(o.name), size: outSize(o), tool: tool || "", at: Date.now(), blob: outBlob(o) };
        await tx("readwrite", st => st.put(rec));
        const all = await this.list();
        for (const r of all.slice(MAX)) await this.remove(r.id);
      } catch (e) { /* not important */ }
    },
    async list() {
      const all = (await tx("readonly", st => st.getAll())) || [];
      return all.sort((a, b) => b.at - a.at);
    },
    async remove(id) { await tx("readwrite", st => st.delete(id)); },
    async clear() { await tx("readwrite", st => st.clear()); }
  };
})();

/* ---------- Page ranges like "1-3, 5, 8-" ---------- */
function parseRanges(str, total) {
  const out = [];
  const s = String(str || "").replace(/\s+/g, "");
  if (!s) throw new Error("Type the pages, for example 1-3, 5");
  for (const part of s.split(/[,;]+/)) {
    if (!part) continue;
    let m;
    if ((m = /^(\d+)$/.exec(part))) { const a = +m[1]; out.push([a, a]); }
    else if ((m = /^(\d*)-(\d*)$/.exec(part))) {
      const a = m[1] ? +m[1] : 1, b = m[2] ? +m[2] : total;
      out.push(a <= b ? [a, b] : [b, a]);
    } else if (/^last$/i.test(part)) out.push([total, total]);
    else throw new Error('"' + part + '" isn\'t a page or range. Use numbers like 1-3, 5');
  }
  for (const [a, b] of out) if (a < 1 || b > total) throw new Error("This file has " + total + " page" + (total === 1 ? "" : "s") + ". " + (a < 1 ? "Pages start at 1." : "Page " + b + " doesn't exist."));
  if (!out.length) throw new Error("Type the pages, for example 1-3, 5");
  return out;
}
function rangesToPages(ranges) { const s = []; for (const [a, b] of ranges) for (let i = a; i <= b; i++) s.push(i); return s; }
function pagesToText(pages) {
  const p = Array.from(new Set(pages)).sort((a, b) => a - b), parts = [];
  for (let i = 0; i < p.length; i++) {
    let j = i; while (j + 1 < p.length && p[j + 1] === p[j] + 1) j++;
    parts.push(i === j ? String(p[i]) : p[i] + "-" + p[j]); i = j;
  }
  return parts.join(", ");
}

/* ---------- qpdf (encryption, decryption, repair, structure) ---------- */
async function qpdfRun(args, inputBytes, opts) {
  opts = opts || {};
  await need("qpdf");
  let out = "", err = "";
  // qpdf's messages may go to the console (bound when the module starts), so catch them there while it runs.
  const keep = { error: console.error, warn: console.warn, log: console.log };
  console.error = (...a) => { err += a.join(" ") + "\n"; };
  console.warn = (...a) => { err += a.join(" ") + "\n"; };
  console.log = (...a) => { out += a.join(" ") + "\n"; };
  let rc, bytes = null;
  try {
    const mod = await createQPDF({ locateFile: () => absURL("qpdf.wasm"), print: s => { out += s + "\n"; }, printErr: s => { err += s + "\n"; }, noInitialRun: true });
    mod.FS.writeFile("/in.pdf", inputBytes);
    try { rc = mod.callMain(args.map(a => a === "IN" ? "/in.pdf" : a === "OUT" ? "/out.pdf" : a)); }
    catch (e) { rc = e && typeof e.status === "number" ? e.status : 2; err += String(e && e.message || e); }
    try { bytes = mod.FS.readFile("/out.pdf"); } catch (e) { bytes = null; }
  } finally { console.error = keep.error; console.warn = keep.warn; console.log = keep.log; }
  return { rc, out, err, bytes };
}

/* ---------- Fonts for writing text into PDFs ---------- */
const FONT_FAMILIES = {
  sans: ["LiberationSans-Regular.ttf", "LiberationSans-Bold.ttf", "LiberationSans-Italic.ttf", "LiberationSans-BoldItalic.ttf"],
  serif: ["LiberationSerif-Regular.ttf", "LiberationSerif-Bold.ttf", "LiberationSerif-Italic.ttf", "LiberationSerif-BoldItalic.ttf"],
  mono: ["LiberationMono-Regular.ttf", "LiberationMono-Bold.ttf", "LiberationMono-Regular.ttf", "LiberationMono-Bold.ttf"],
  calibri: ["Carlito-Regular.ttf", "Carlito-Bold.ttf", "Carlito-Italic.ttf", "Carlito-BoldItalic.ttf"],
  cambria: ["Caladea-Regular.ttf", "Caladea-Bold.ttf", "Caladea-Italic.ttf", "Caladea-BoldItalic.ttf"]
};
const fontByteCache = {};
function fontBytes(file) {
  if (!fontByteCache[file]) fontByteCache[file] = fetch(file).then(r => { if (!r.ok) throw new Error("Font missing: " + file); return r.arrayBuffer(); }).then(b => new Uint8Array(b)).catch(e => { delete fontByteCache[file]; throw e; });
  return fontByteCache[file];
}
/* Returns a font set for a pdf-lib document: fonts are embedded (subset) on first use. */
function fontSet(pdfDoc) {
  if (pdfDoc._fontSet) return pdfDoc._fontSet;
  const cache = {};
  const fs = {
    async get(family, bold, italic) {
      family = FONT_FAMILIES[family] ? family : "sans";
      const idx = (bold ? 1 : 0) + (italic ? 2 : 0);
      const key = family + idx;
      if (!cache[key]) cache[key] = (async () => {
        await need("fontkit");
        if (!pdfDoc._fkReg) { pdfDoc.registerFontkit(fontkit); pdfDoc._fkReg = true; }
        return pdfDoc.embedFont(await fontBytes(FONT_FAMILIES[family][idx]), { subset: true });
      })();
      return cache[key];
    }
  };
  pdfDoc._fontSet = fs;
  return fs;
}
/* Text a font can't draw is swapped for a close character, so drawing never throws. */
function safeText(font, s) {
  let out = "";
  for (const ch of String(s)) {
    if (ch === "\t") { out += "    "; continue; }
    if (ch < " ") continue;
    try { font.encodeText(ch); out += hasGlyph(font, ch) ? ch : fallbackChar(ch); } catch (e) { out += fallbackChar(ch); }
  }
  return out;
}
function hasGlyph(font, ch) {
  try {
    const fk = font.embedder && font.embedder.font;
    if (!fk || !fk.glyphForCodePoint) return true;
    const g = fk.glyphForCodePoint(ch.codePointAt(0));
    return !!(g && g.id !== 0);
  } catch (e) { return true; }
}
function fallbackChar(ch) {
  const map = { "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "•": "*", "…": "...", " ": " ", "−": "-", "●": "*", "▪": "*", "": "*", "→": "->", "✓": "v", "✔": "v" };
  return map[ch] != null ? map[ch] : "?";
}

/* ---------- Images ---------- */
function loadImage(src) {
  return new Promise((ok, bad) => { const im = new Image(); im.decoding = "async"; im.onload = () => ok(im); im.onerror = () => bad(new Error("Couldn't read that picture")); im.src = src; });
}
async function fileToImage(f) {
  const url = URL.createObjectURL(f);
  try { return await loadImage(url); }
  catch (e) { throw new Error("Couldn't read " + f.name + ". " + (/heic|heif/i.test(f.name) ? "HEIC photos aren't supported on this device; pick JPG or PNG." : "Is it a picture?")); }
  finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
function canvasBytes(canvas, type, q) {
  return new Promise((ok, bad) => canvas.toBlob(b => b ? b.arrayBuffer().then(a => ok(new Uint8Array(a))) : bad(new Error("Out of memory drawing the page")), type || "image/jpeg", q == null ? 0.9 : q));
}
function newCanvas(w, hgt) { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(hgt)); return c; }
/* Phones cap canvas area; keep under about 16 million pixels. */
function safeScale(w, hgt, want) { const max = 16e6; const s = want || 1; return (w * s) * (hgt * s) > max ? Math.sqrt(max / (w * hgt)) : s; }
function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  const n = m ? parseInt(m[1], 16) : 0;
  return PDFLib.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/* ---------- Errors ---------- */
function niceError(e) {
  if (!e) return "Something went wrong.";
  if (e.cancelled) return "Stopped.";
  const m = String(e.message || e);
  if (/out of memory|allocation|RangeError: Array buffer/i.test(m)) return "Ran out of memory. Try fewer pages or a smaller file.";
  if (/Invalid PDF|No PDF header|Failed to parse/i.test(m)) return "That file doesn't look like a working PDF. Try Repair PDF first.";
  return m;
}
