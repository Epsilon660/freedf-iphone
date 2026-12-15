/* PDF Intelligence: summaries, translation and Markdown. All of it runs on the phone. */
"use strict";

const STOP = new Set(("a about above after again against all also am an and any are aren't as at be because been before being below between both but by can can't cannot could couldn't did didn't do does doesn't doing don't down during each either few for from further get got had hadn't has hasn't have haven't having he he'd he'll he's her here here's hers herself him himself his how how's however i i'd i'll i'm i've if in into is isn't it it's its itself just let's may me might more most must mustn't my myself no nor not now of off on once one only or other ought our ours ourselves out over own per rather same shall shan't she she'd she'll she's should shouldn't since so some such than that that's the their theirs them themselves then there there's these they they'd they'll they're they've this those though through thus to too under until up upon us use used using very via was wasn't we we'd we'll we're we've were weren't what what's when when's where where's whether which while who who's whom why why's will with within without won't would wouldn't yet you you'd you'll you're you've your yours yourself yourselves page pages figure table also e.g i.e etc").split(" "));
function stem(w) { return w.replace(/(ies)$/, "y").replace(/(ing|ed|es|s)$/, m => w.length > 5 ? "" : m); }
function splitSentences(text) {
  const out = [];
  for (const para of text.split(/\n{2,}/)) {
    const p = para.replace(/\s+/g, " ").trim();
    if (!p) continue;
    const parts = p.match(/[^.!?]+(?:[.!?]+["'”’)\]]*|$)\s*/g) || [p];
    // Re-join splits that came from abbreviations like "e.g." or "Dr."
    let buf = "";
    for (const s of parts) {
      buf += s;
      if (/\b(?:e\.g|i\.e|etc|vs|Dr|Mr|Mrs|Ms|No|Fig|St|Inc|Ltd|U\.S|approx|Sgt|Lt|Col|Gen|Capt|Maj)\.\s*$/i.test(buf) || /\b[A-Z]\.\s*$/.test(buf)) continue;
      out.push({ text: buf.trim() });
      buf = "";
    }
    if (buf.trim()) out.push({ text: buf.trim() });
    if (out.length) out[out.length - 1].endPara = true;
  }
  return out;
}
function summarize(text, length) {
  const sents = splitSentences(text).filter(s => s.text.length > 2);
  const words = text.toLowerCase().match(/[a-z][a-z'\-]{2,}/g) || [];
  const tf = {};
  for (const w of words) { if (STOP.has(w)) continue; const s = stem(w); tf[s] = (tf[s] || 0) + 1; }
  const maxTf = Math.max(1, ...Object.values(tf));
  let firstOfPara = true;
  sents.forEach((s, i) => {
    const ws = (s.text.toLowerCase().match(/[a-z][a-z'\-]{2,}/g) || []).filter(w => !STOP.has(w)).map(stem);
    const n = (s.text.match(/\S+/g) || []).length;
    let score = ws.reduce((a, w) => a + (tf[w] || 0) / maxTf, 0) / Math.pow(Math.max(ws.length, 1), 0.65);
    if (i < 3) score *= 1.35;
    if (firstOfPara) score *= 1.15;
    if (n < 7) score *= 0.45; else if (n > 55) score *= 0.6;
    if (/^(this|that|these|it|they|he|she|however|but|and)\b/i.test(s.text)) score *= 0.8;
    if (/\d/.test(s.text)) score *= 1.08;
    if (!/[.!?]["'”’)\]]*$/.test(s.text)) score *= 0.6;
    s.score = score; s.i = i; s.words = ws; s.n = n;
    firstOfPara = !!s.endPara;
  });
  const total = sents.length;
  const want = { short: clamp(Math.round(total * 0.06), 3, 6), medium: clamp(Math.round(total * 0.12), 5, 12), long: clamp(Math.round(total * 0.22), 8, 25) }[length || "medium"];
  const picked = [];
  for (const s of sents.slice().sort((a, b) => b.score - a.score)) {
    if (picked.length >= want) break;
    const set = new Set(s.words);
    if (picked.some(p => { const o = p.words.filter(w => set.has(w)).length; return o / Math.max(1, Math.min(set.size, p.words.length)) > 0.6; })) continue;
    picked.push(s);
  }
  picked.sort((a, b) => a.i - b.i);
  // Key terms: frequent words and two-word phrases.
  const bi = {};
  const toks = text.toLowerCase().match(/[a-z][a-z'\-]{2,}/g) || [];
  for (let i = 0; i < toks.length - 1; i++) if (!STOP.has(toks[i]) && !STOP.has(toks[i + 1])) { const k = toks[i] + " " + toks[i + 1]; bi[k] = (bi[k] || 0) + 1; }
  const terms = Object.entries(bi).filter(([, c]) => c >= 3).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => k);
  const used = new Set(terms.join(" ").split(" ").map(stem));
  const singles = Object.entries(tf).filter(([w]) => !used.has(w) && w.length > 3).sort((a, b) => b[1] - a[1]).slice(0, 12 - terms.length);
  // Show the most common full spelling of each stem.
  const spell = {};
  for (const w of toks) { const s = stem(w); spell[s] = spell[s] || {}; spell[s][w] = (spell[s][w] || 0) + 1; }
  const best = s => spell[s] ? Object.entries(spell[s]).sort((a, b) => b[1] - a[1])[0][0] : s;
  return { points: picked.map(s => s.text), terms: terms.concat(singles.map(([w]) => best(w))), sentences: total, words: words.length };
}

/* ---------- Offline translation (Mozilla Bergamot engine, language packs saved on the phone) ---------- */
const TR_LANGS = [["es", "Spanish"], ["fr", "French"], ["de", "German"], ["it", "Italian"], ["pt", "Portuguese"], ["ru", "Russian"], ["zh", "Chinese"], ["ja", "Japanese"], ["ko", "Korean"], ["ar", "Arabic"], ["tr", "Turkish"], ["uk", "Ukrainian"], ["pl", "Polish"], ["nl", "Dutch"]];

TOOLS.push(
  { id: "summarize", cat: "ai", name: "AI Summarizer", icon: "summary", desc: "Get the key points, main terms and outline of a long PDF.", accept: "pdf", action: "Summarize",
    defaults: { length: "medium" },
    async options(ctx) { return h("div", null, optSeg(ctx, "length", "Summary length", [["short", "Short"], ["medium", "Medium"], ["long", "Detailed"]]), h("p", { class: "hint" }, "Picks the sentences that carry the most meaning, right on your phone. Nothing is sent anywhere.")); },
    async run(ctx) {
      const f = ctx.files[0];
      const pages = await docPages(f, { fonts: true, ocr: true, progress: (k, n, s) => { Busy.step(k, n); if (s) Busy.sub(s); } });
      const text = pagesPlainText(pages);
      if (text.replace(/\s/g, "").length < 40) throw new Error("There isn't enough text in this PDF to summarize.");
      const body = bodySize(pages);
      // Key points come from running paragraphs, not headings or list fragments, when there are enough of them.
      const paras = [];
      for (const p of pages) for (const b of toBlocks(p, body)) if (b.kind === "p" && (b.text.match(/\S+/g) || []).length >= 6) paras.push(b.text);
      const S = summarize(paras.join(" ").length > 400 ? paras.join("\n\n") : text, ctx.opts.length);
      const all = summarize(text, ctx.opts.length);
      S.terms = all.terms; S.words = all.words;
      const outline = [];
      for (const p of pages) for (const b of toBlocks(p, body)) if (/^h[123]$/.test(b.kind) && b.text.length < 100 && outline.length < 24) outline.push({ t: b.text, lvl: +b.kind[1], page: p.n });
      const mins = Math.max(1, Math.round(S.words / 230));
      const view = h("div", { class: "prose" },
        h("h3", null, "Key points"), h("ul", null, S.points.map(p => h("li", null, p))),
        S.terms.length ? [h("h3", null, "Main terms"), h("div", { class: "kw" }, S.terms.map(t => h("span", null, t)))] : null,
        outline.length ? [h("h3", null, "Outline"), h("ul", null, outline.map(o => h("li", { style: { marginLeft: (o.lvl - 1) * 14 + "px" } }, o.t, h("span", { class: "muted small" }, "  p." + o.page))))] : null);
      const md = "# Summary of " + f.name + "\n\n" + S.words.toLocaleString() + " words, " + pages.length + " pages, about " + mins + " min to read.\n\n## Key points\n\n" + S.points.map(p => "- " + p).join("\n") + (S.terms.length ? "\n\n## Main terms\n\n" + S.terms.join(", ") : "") + (outline.length ? "\n\n## Outline\n\n" + outline.map(o => "  ".repeat(o.lvl - 1) + "- " + o.t + " (p. " + o.page + ")").join("\n") : "") + "\n";
      const rep = await htmlToPdf(mdToHtml(md), { size: PAGE_SIZES.letter, margin: [60, 60, 60, 60], base: 11 });
      rep.doc.setTitle("Summary of " + baseName(f.name));
      return { view, copyText: md, outs: [pdfOut(outName(f, "summary", "pdf"), await savePdf(rep.doc)), { name: outName(f, "summary", "md"), mime: "text/markdown", data: new TextEncoder().encode(md) }],
        stats: [[pages.length.toLocaleString(), "Pages"], [S.words.toLocaleString(), "Words"], [mins + " min", "Reading time"]], summary: pages.ocrUsed ? "Scanned pages were read with OCR first." : "" };
    } },
  { id: "translate", cat: "ai", name: "Translate PDF", icon: "translate", desc: "Translate a PDF between English and other languages, on your phone.", accept: "pdf", action: "Translate",
    defaults: { from: "en", to: "es", layout: "keep" },
    async options(ctx) { return translateOptions(ctx); },
    async run(ctx) { return translateRun(ctx); } },
  { id: "markdown", cat: "ai", name: "PDF to Markdown", icon: "markdown", desc: "Clean Markdown with headings, lists and tables, ready for notes or AI tools.", accept: "pdf", action: "Convert",
    defaults: { pageBreaks: false, ocr: true },
    async options(ctx) { return h("div", null, optToggle(ctx, "pageBreaks", "Mark where pages end"), optToggle(ctx, "ocr", "Read scanned pages (OCR)")); },
    async run(ctx) {
      const f = ctx.files[0];
      const r = await pdfToMarkdown(f, ctx.opts);
      const view = h("div", { class: "viewer", style: { padding: 0 } }, h("pre", null, r.text.length > 60000 ? r.text.slice(0, 60000) + "\n…" : r.text));
      return { view, copyText: r.text, outs: [{ name: outName(f, "", "md"), mime: "text/markdown", data: new TextEncoder().encode(r.text) }], summary: r.ocrUsed ? "Scanned pages were read with OCR." : "" };
    } }
);
