// ============================================================================
// POST PRINT — the post editor's Print tab: how the post looks on paper, shown
// as separate sheets that break where print would, with the settings a print
// dialog needs (paper, orientation, margins, text size, what to include, page
// numbers and a running title). Printing uses the same page, so what you see
// is what comes out.
// ============================================================================

import { h, svgIcon, escapeHtml, readingTime } from "../utils.js";
import { ICONS } from "../icons.js";
import { markdownToHtml } from "../markdown.js";
import { dropdown } from "../account.js";
import { rbButton, rbGroup, remember } from "./ribbon.js";
import { paginate, themeUnits, withNext, GAP } from "./paginate.js";

const PAPER = {
  letter: { label: "Letter", note: "8.5 × 11 in", w: 816, h: 1056, css: "letter" },
  a4: { label: "A4", note: "8.27 × 11.69 in", w: 794, h: 1123, css: "A4" },
  legal: { label: "Legal", note: "8.5 × 14 in", w: 816, h: 1344, css: "legal" },
};
const MARGINS = {
  normal: { label: "Normal", note: "1 in on every side", px: 96 },
  narrow: { label: "Narrow", note: "0.5 in", px: 48 },
  wide: { label: "Wide", note: "1.25 in", px: 120 },
};
const TEXT = {
  small: { label: "Small", note: "10 pt", pt: 10 },
  normal: { label: "Normal", note: "11.5 pt", pt: 11.5 },
  large: { label: "Large", note: "13 pt", pt: 13 },
};
const ORIENT = {
  portrait: { label: "Portrait", note: "Tall pages" },
  landscape: { label: "Landscape", note: "Wide pages" },
};
const DEFAULTS = { paper: "letter", orient: "portrait", margins: "normal", text: "normal", cover: true, lead: true, details: true, links: false, numbers: true, header: false };
const KEY = "mz-post-print";

/**
 * @param {object} o
 * @param {() => object} o.post        the post as it is now ({ title, description, date, tags, image, body })
 * @param {(text: string) => void} o.onPages   tells the status bar how many pages
 */
export function createPostPrint({ post, onPages = () => {} }) {
  let s = { ...DEFAULTS };
  try { s = { ...DEFAULTS, ...JSON.parse(remember(KEY) || "{}") }; } catch { /* keep defaults */ }
  const save = () => remember(KEY, JSON.stringify(s));
  const size = () => {
    const p = PAPER[s.paper] || PAPER.letter;
    return s.orient === "landscape" ? { w: p.h, h: p.w } : { w: p.w, h: p.h };
  };
  const margin = () => (MARGINS[s.margins] || MARGINS.normal).px;

  // ---------- the page as it prints ----------
  function html() {
    const p = post();
    const { w, h: ht } = size();
    const m = margin();
    const title = escapeHtml(p.title || "Untitled post");
    const details = [p.date ? escapeHtml(p.date) : "", `${readingTime(p.body || "")} min read`, ...(p.tags || []).map((t) => `#${escapeHtml(t)}`)].filter(Boolean).join(" · ");
    const box = (where, text) => `@${where} { content: ${text}; font: 9pt Georgia, serif; color: dimgray; }`;
    return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>
@page { size: ${(PAPER[s.paper] || PAPER.letter).css} ${s.orient}; margin: ${m}px;
  ${s.numbers ? box("bottom-center", 'counter(page) " / " counter(pages)') : ""}
  ${s.header ? box("top-center", JSON.stringify(p.title || "")) : ""} }
html { background: white; }
body { margin: 0; color: black; font: ${(TEXT[s.text] || TEXT.normal).pt}pt/1.6 Georgia, "Times New Roman", serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
@media screen { body { width: ${w}px; box-sizing: border-box; padding: ${m}px; } }
h1 { font-size: 2.1em; line-height: 1.15; margin: 0 0 0.35em; }
h2 { font-size: 1.45em; margin: 1.4em 0 0.5em; line-height: 1.25; }
h3 { font-size: 1.2em; margin: 1.2em 0 0.4em; }
h4 { font-size: 1.05em; margin: 1em 0 0.3em; }
h1, h2, h3, h4 { break-after: avoid; font-family: Georgia, serif; }
p, li, blockquote, pre, figure, img, table { break-inside: avoid; }
p { margin: 0 0 0.8em; orphans: 3; widows: 3; }
.lead { font-size: 1.15em; color: dimgray; margin: 0 0 0.6em; }
.details { font-size: 0.85em; color: dimgray; margin: 0 0 1.4em; }
.cover { display: block; width: 100%; max-height: ${Math.round(ht * 0.4)}px; object-fit: cover; margin: 0 0 1.4em; border-radius: 4px; }
img { max-width: 100%; height: auto; }
a { color: black; text-decoration: underline; }
${s.links ? 'a[href^="http"]::after { content: " (" attr(href) ")"; font-size: 0.8em; color: dimgray; word-break: break-all; }' : ""}
blockquote { margin: 1em 0; padding: 0 0 0 1em; border-left: 3px solid silver; color: dimgray; }
pre { white-space: pre-wrap; word-break: break-word; font: 0.85em/1.5 ui-monospace, Menlo, Consolas, monospace; background: whitesmoke; padding: 0.8em 1em; border-radius: 4px; }
code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 0.9em; }
hr { border: 0; border-top: 1px solid silver; margin: 1.6em 0; }
table { border-collapse: collapse; width: 100%; } td, th { border: 1px solid silver; padding: 0.3em 0.5em; }
</style></head><body><article>
<h1>${title}</h1>
${s.lead && p.description ? `<p class="lead">${escapeHtml(p.description)}</p>` : ""}
${s.details && details ? `<p class="details">${details}</p>` : ""}
${s.cover && p.image ? `<img class="cover" src="${escapeHtml(p.image)}" alt="">` : ""}
${markdownToHtml(p.body || "")}
</article></body></html>`;
  }

  // ---------- on screen: sheets with a gap, page numbers and the title drawn where print puts them ----------
  const frame = h("iframe.ed-re-frame", { title: "Print preview", sandbox: "allow-same-origin allow-modals" });
  const paper = h("div.ed-re-paper.ed-post-print-paper", frame);
  const el = h("div.ed-post-print", { hidden: true }, paper);
  let pages = 1;
  let scale = 1;
  function layout() {
    const { w, h: ht } = size();
    const m = margin();
    let d;
    try { d = frame.contentDocument; } catch { return; }
    if (!d?.body) return;
    pages = paginate(themeUnits(d), (x) => x.getBoundingClientRect().top + d.defaultView.scrollY, { margin: m, pageH: ht, heightOf: withNext });
    const total = pages * (ht + GAP) - GAP;
    const avail = (el.parentElement?.clientWidth || w) - 32;
    scale = Math.min(1, avail / w) * zoom;
    paper.querySelectorAll(".ed-re-gap, .ed-post-print-mark").forEach((x) => x.remove());
    for (let k = 0; k < pages; k++) {
      const top = k * (ht + GAP);
      if (k) paper.appendChild(h("div.ed-re-gap", { style: { top: `${(top - GAP) * scale}px`, height: `${GAP * scale}px` } }));
      const mark = (y, text) => paper.appendChild(h("div.ed-post-print-mark", { style: { top: `${(top + y) * scale}px`, fontSize: `${9 * 1.333 * scale}px` } }, text));
      if (s.numbers) mark(ht - m / 2 - 8, `${k + 1} / ${pages}`);
      if (s.header && post().title) mark(m / 2 - 8, post().title);
    }
    let bg = "";
    for (let x = el; x && !bg; x = x.parentElement) {
      const c = getComputedStyle(x).backgroundColor;
      if (c && c !== "transparent" && !/rgba\(.*,\s*0\)$/.test(c)) bg = c;
    }
    paper.style.setProperty("--ed-canvas-bg", bg || "transparent");
    Object.assign(frame.style, { width: `${w}px`, height: `${total}px`, transform: `scale(${scale})` });
    Object.assign(paper.style, { width: `${w * scale}px`, height: `${total * scale}px` });
    onPages(`${pages} ${pages === 1 ? "page" : "pages"} · ${(PAPER[s.paper] || PAPER.letter).label}${s.orient === "landscape" ? " landscape" : ""}`);
  }
  let zoom = 1;
  function render() {
    if (el.hidden) return;
    frame.onload = () => {
      try {
        const win = frame.contentWindow;
        // print without the on-screen spacing between sheets
        win.addEventListener("beforeprint", () => win.document.querySelectorAll("[data-pg]").forEach((x) => { x.style.marginTop = ""; delete x.dataset.pg; }));
        win.addEventListener("afterprint", layout);
        win.document.querySelectorAll("img").forEach((img) => !img.complete && img.addEventListener("load", layout, { once: true }));
      } catch { /* opaque */ }
      layout();
    };
    frame.srcdoc = html();
  }
  const ro = new ResizeObserver(() => !el.hidden && layout());
  ro.observe(el);

  // ---------- the Print tab ----------
  const choice = (icon, name, table, key) => {
    const label = h("span");
    const menu = dropdown({
      button: h("button.ed-doc-btn.is-big", { type: "button", title: name }, svgIcon(ICONS[icon]), label),
      label: name,
      className: ".ed-size-menu",
      items: Object.entries(table).map(([k, x]) => ({ label: h("span.ed-size-item", { dataset: { v: k } }, h("strong", x.label), h("small", x.note)), onclick: () => set(key, k) })),
    });
    const show = () => {
      label.textContent = `${name} ▾`;
      menu.querySelectorAll(".ed-size-item").forEach((x) => x.closest(".account-item")?.classList.toggle("is-current", x.dataset.v === s[key]));
      menu.querySelector("button").title = `${name}: ${table[s[key]]?.label}`;
    };
    show();
    shows.push(show);
    return menu;
  };
  const shows = [];
  function set(key, v) {
    s[key] = v;
    save();
    shows.forEach((f) => f());
    render();
  }
  // on/off options: one button with a menu of ticked items, so the tools stay on one row
  const toggles = (icon, name, list) => {
    const menu = dropdown({
      button: h("button.ed-doc-btn.is-big", { type: "button", title: name }, svgIcon(ICONS[icon]), h("span", `${name} ▾`)),
      label: name,
      className: ".ed-post-status-menu",
      items: list.map(([label, key]) => ({ label: h("span.ed-size-item", { dataset: { v: key } }, h("strong", label)), onclick: () => set(key, !s[key]) })),
    });
    const show = () => {
      menu.querySelectorAll(".ed-size-item").forEach((x) => {
        const item = x.closest(".account-item");
        item?.classList.toggle("is-current", !!s[x.dataset.v]);
        item?.setAttribute("role", "menuitemcheckbox");
        item?.setAttribute("aria-checked", String(!!s[x.dataset.v]));
      });
      menu.querySelector("button").title = `${name}: ${list.filter(([, k]) => s[k]).map(([l]) => l.toLowerCase()).join(", ") || "none"}`;
    };
    show();
    shows.push(show);
    return menu;
  };
  const printNow = () => {
    try { frame.contentWindow.print(); } catch { window.print(); }
  };
  const groups = [
    rbGroup("Print", rbButton("print", "Print / PDF", printNow, { big: true, keep: false, title: "Print, or save as a PDF from the print dialog" })),
    rbGroup("Page setup", choice("file", "Size", PAPER, "paper"), choice("orientation", "Orientation", ORIENT, "orient"), choice("margins", "Margins", MARGINS, "margins")),
    rbGroup("Text", choice("heading", "Text size", TEXT, "text")),
    rbGroup("Show", toggles("eye", "Include", [["Cover image", "cover"], ["Description", "lead"], ["Date and tags", "details"]]),
      toggles("sliders", "Extras", [["Page numbers", "numbers"], ["Title on each page", "header"], ["Link addresses", "links"]])),
  ];

  return {
    el,
    groups,
    print: printNow,
    show() { el.hidden = false; render(); },
    hide() { el.hidden = true; onPages(""); },
    refresh: () => render(),
    setZoom(z) { zoom = z; if (!el.hidden) layout(); },
    get shown() { return !el.hidden; },
  };
}
