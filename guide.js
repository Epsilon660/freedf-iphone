/* FreeDF how-to guide, iPhone install banner and first-visit tips. */
"use strict";

/* What each screen or tool group is for. Shown once as a tip, and again in the guide. */
const TIPS = {
  home: { title: "Welcome to FreeDF", points: [
    "Every tool is free and works offline. Your files never leave this phone.",
    "Tap a tool, pick your files, then tap the button at the bottom.",
    "Search finds a tool by what you want to do, like \"shrink\" or \"signature\".",
    "The clock button shows your recent results. The info button has Settings and this guide."] },
  org: { title: "Organize PDF", points: [
    "Merge joins PDFs and pictures. Drag the handle on the left to change the order.",
    "Split, Remove pages and Extract pages let you tap pages or type them, like 1-3, 5.",
    "Organize shows every page: drag to reorder, rotate, delete or add a blank page.",
    "Scan to PDF takes photos of paper pages and turns them into one PDF."] },
  opt: { title: "Optimize PDF", points: [
    "Compress shrinks the pictures inside a PDF. If it can't make it smaller, you get the original back.",
    "Repair rebuilds a PDF that won't open or shows errors.",
    "OCR makes a scanned PDF searchable and copyable (English text)."] },
  to: { title: "Convert to PDF", points: [
    "Turn photos, Word, PowerPoint, Excel or a web page into a PDF.",
    "Office files keep text, headings, lists, tables and pictures. Exact fonts and complex layouts can differ.",
    "HTML to PDF can fetch a web address. That is the only tool here that goes online."] },
  from: { title: "Convert from PDF", points: [
    "Turn a PDF into pictures, Word, PowerPoint or Excel to edit it elsewhere.",
    "PDF to JPG can save each page, or just the pictures inside the PDF.",
    "Scanned pages are read with OCR first, so their text carries over.",
    "PDF/A makes a copy meant for long-term archiving."] },
  edit: { title: "Edit PDF", points: [
    "Rotate, add page numbers or a watermark to every page at once.",
    "Crop trims the margins. Drag the box on the page.",
    "Edit PDF adds text, drawings, shapes, highlights and white-out. Tap a tool at the bottom, then tap the page.",
    "PDF Forms fills in a form's fields and can lock them so they can't be changed."] },
  sec: { title: "PDF Security", points: [
    "Unlock removes a password or restrictions (you need the password to open it).",
    "Protect locks a PDF with a password (AES-256).",
    "Sign draws or types your signature and initials and places them on the page. It is a visible signature, not a certificate.",
    "Redact blacks out text for good: the covered words are removed, not just hidden.",
    "Compare shows what changed between two versions of a PDF."] },
  ai: { title: "PDF Intelligence", points: [
    "AI Summarizer pulls out the key points of a long PDF, right on this phone.",
    "Translate downloads a language pack once (about 37 MB), then works offline.",
    "Translate can't write Chinese, Japanese, Korean or Arabic, but can translate them into English.",
    "PDF to Markdown turns a PDF into plain text with headings, for notes apps."] },
  results: { title: "Your results", points: [
    (IS_ANDROID ? "Tap a file to view it. Save puts it in Documents/FreeDF." : "Tap a file to view it. Save / Share keeps it in Files or sends it to another app."),
    "Several files? Save all as ZIP keeps them together.",
    "Keep going opens another tool with this result already loaded."] },
  recent: { title: "Recent files", points: [
    "Your last 20 results stay here, on this phone only.",
    "Tap one to view it, or use its button to save or share it again. Clear them in Settings."] },
  settings: { title: "Settings", points: [
    "Clear recent files, saved signatures or language packs to free up space.",
    "Show tips again brings back these first-time tips. What's new lists the changes in each update."] }
};
const TIP_KEYS = Object.keys(TIPS);

/* A tip card shown the first time a screen or tool group is opened. Returns null once seen. */
function tipCard(key) {
  const t = TIPS[key];
  if (!t || Settings.get("tipsOff", false) || Settings.get("tip." + key, false)) return null;
  const cat = typeof CATS !== "undefined" && CATS.find(c => c.id === key);
  const card = h("div", { class: "tip", "data-tip": key, style: cat ? "--tipc:" + cat.color : null },
    h("b", null, t.title),
    h("ul", null, t.points.map(p => h("li", null, p))),
    h("div", { class: "btns" },
      h("button", { class: "btn small primary", onclick: () => { Settings.set("tip." + key, true); card.remove(); } }, "Got it"),
      h("button", { class: "btn small", onclick: () => { Settings.set("tipsOff", true); card.remove(); toast("Tips turned off. Turn them back on in Settings."); } }, "Don't show tips")));
  return card;
}
function resetTips() {
  Settings.set("tipsOff", false);
  TIP_KEYS.forEach(k => Settings.set("tip." + k, false));
}

/* Red banner telling iPhone users how to install FreeDF. Hidden once it runs from the Home Screen. */
function installBanner() {
  if (!IS_IOS || IS_STANDALONE || installBanner.hidden) return null;
  const box = h("div", { class: "install" },
    h("b", null, "Get FreeDF as an app on your iPhone"),
    h("ol", null,
      h("li", null, "Open this page in Safari."),
      h("li", null, "Tap the Share button (the square with an arrow pointing up)."),
      h("li", null, "Scroll down and tap Add to Home Screen, then Add."),
      h("li", null, "Open FreeDF from its Home Screen icon. It then works offline, even in airplane mode.")),
    h("button", { class: "ib", "aria-label": "Hide for now", onclick: () => { installBanner.hidden = true; box.remove(); } }, icon("close")));
  return box;
}

/* ---------- How-to guide ---------- */
function guideScreen() {
  const sec = (title, ...kids) => [h("div", { class: "section" }, title), ...kids];
  const list = items => h("ol", { class: "guide" }, items.map(i => h("li", null, i)));
  const body = h("div", { class: "wrap guide-body" });
  body.append(h("p", { class: "intro" }, "FreeDF has 33 PDF tools. All of them are free, work without internet, and keep your files on this phone."));
  if (IS_IOS) {
    body.append(...sec("Install on iPhone", list([
      "Open epsilon660.github.io/freedf-iphone in Safari.",
      "Tap the Share button (square with an arrow pointing up).",
      "Tap Add to Home Screen, then Add.",
      "Always open FreeDF from the Home Screen icon. That copy works offline.",
      "To keep a result, tap Save / Share, then Save to Files."])));
  }
  if (IS_ANDROID) {
    body.append(...sec("Using FreeDF on Android", list([
      "In another app (Files, email, a browser), tap Share or Open with, then pick FreeDF.",
      "FreeDF shows the file at the top and suggests tools for it.",
      "Saved results go to Documents/FreeDF on your phone."])));
  }
  body.append(...sec("The basics", list([
    "On the home screen, tap a tool, or search for what you want to do.",
    "Tap Choose file (or Take photo) and pick your file. Some tools take several.",
    "Set any options, then tap the button at the bottom.",
    "On the results screen, view, save or share the file, or tap Keep going to use another tool on it.",
    "Your last 20 results are under Recent files (the clock button)."])));
  for (const c of CATS) {
    const t = TIPS[c.id];
    body.append(h("div", { class: "section" }, h("i", { style: { background: c.color } }), c.name),
      h("ul", { class: "guide" }, t.points.map(p => h("li", null, p))),
      h("div", { class: "list" }, TOOLS.filter(x => x.cat === c.id).map(x =>
        h("button", { class: "row", onclick: () => App.openTool(x.id) }, toolIcon(x), h("div", { class: "main" }, h("div", { class: "t" }, x.name), h("div", { class: "s" }, x.desc))))));
  }
  body.append(...sec("Good to know", h("ul", { class: "guide" },
    h("li", null, "Nothing is uploaded. The only times FreeDF uses the internet are HTML to PDF from a web address and the first download of a translation language pack."),
    h("li", null, "Locked PDFs: FreeDF asks for the password when it needs it."),
    h("li", null, "Big files can take a while on older phones. You can tap Cancel while a tool runs."),
    h("li", null, "OCR reads English text only."))),
    h("div", { class: "btns mt" }, h("button", { class: "btn", onclick: () => { resetTips(); toast("Tips will show again"); } }, icon("info"), "Show tips again")));
  return h("div", null, topBar("How to use FreeDF"), body);
}

/* ---------- What's new ---------- */
/* Newest first. Add an entry for every release: it pops up once, the first time the updated app opens. */
const CHANGELOG = [
  { v: "1.4", items: [
    "Android: the FreeDF icon now follows your phone's themed icons when they are turned on.",
    "This What's new note shows once after each update. Find it again in Settings."] },
  { v: "1.3", items: ["FreeDF is always in dark mode."] },
  { v: "1.2", items: ["New how-to guide (the ? button on the home screen).", "Tips the first time you open each tool group.", "Install steps for iPhone at the top of the home screen in Safari."] },
  { v: "1.1", items: ["A wrong password now says \"That password didn't work\"."] }
];
function verNum(v) { return String(v || "0").split(".").map(Number).reduce((a, n, i) => a + n / Math.pow(1000, i), 0); }
function whatsNewSheet(since) {
  const list = CHANGELOG.filter(c => since == null || verNum(c.v) > verNum(since));
  const body = h("div", { class: "whatsnew" },
    list.map(c => h("div", null, h("b", null, "Version " + c.v), h("ul", { class: "guide" }, c.items.map(i => h("li", null, i))))),
    h("button", { class: "btn primary block mt", onclick: () => closeSheet() }, "Got it"));
  openSheet("What's new in FreeDF", body);
}
/* Shows What's new once after an update. A fresh install just records the version. */
async function checkWhatsNew() {
  const last = Settings.get("lastVersion", null);
  if (last === APP_VERSION) return;
  let used = last != null;
  if (!used) {
    try { for (let i = 0; i < localStorage.length; i++) if (/^freedf\./.test(localStorage.key(i))) { used = true; break; } } catch (e) { /* storage off */ }
  }
  if (!used) { try { used = (await Recents.list()).length > 0; } catch (e) { /* no recents */ } }
  Settings.set("lastVersion", APP_VERSION);
  if (used && verNum(APP_VERSION) > verNum(last || "0")) whatsNewSheet(last);
}
