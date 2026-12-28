// ============================================================================
// POST PRINT — the post editor's Print tab: the post as it prints, in sheets
// that break where print will. Page setup, fitting, page breaks and the header
// and footer come from print-layout.js (the same as the resume's); the post
// adds its text size and what to include. Printing uses the same page, so what
// you see is what comes out.
// ============================================================================

import { h, svgIcon, escapeHtml, readingTime } from "../utils.js";
import { ICONS } from "../icons.js";
import { markdownToHtml } from "../markdown.js";
import { dropdown } from "../account.js";
import { rbButton, rbGroup, remember } from "./ribbon.js";
import { createPrintLayout, fullLayout, MARGINS } from "./print-layout.js";

const TEXT = {
  small: { label: "Small", note: "10 pt", pt: 10 },
  normal: { label: "Normal", note: "11.5 pt", pt: 11.5 },
  large: { label: "Large", note: "13 pt", pt: 13 },
};
const DEFAULTS = { text: "normal", cover: true, lead: true, details: true, links: false };
const KEY = "mz-post-print";
const BLOCKS_KEY = "mz-post-print-blocks";

/** The settings kept on this device; older ones (margins by name, numbers on or off) still read. */
function readSettings() {
  let raw = {};
  try { raw = JSON.parse(remember(KEY) || "{}") || {}; } catch { /* defaults */ }
  if (typeof raw.margins === "string") {
    const m = (MARGINS[raw.margins] || MARGINS.normal).m;
    raw.margins = { top: m[0], right: m[1], bottom: m[2], left: m[3] };
  }
  if (typeof raw.numbers === "boolean") raw.numbers = raw.numbers ? "center" : "none";
  const layout = fullLayout(raw, { numbers: "center" });
  const rest = Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, typeof raw[k] === typeof DEFAULTS[k] ? raw[k] : DEFAULTS[k]]));
  return { ...rest, ...layout };
}

/**
 * @param {object} o
 * @param {() => object} o.post        the post as it is now ({ gistId, slug, title, description, date, tags, image, body })
 * @param {(text: string) => void} o.onPages   tells the status bar how many pages
 */
export function createPostPrint({ post, onPages = () => {} }) {
  let s = readSettings();
  const save = () => remember(KEY, JSON.stringify(s));
  // page breaks and hidden blocks belong to one post: kept per post on this device
  const postKey = () => { const p = post(); return String(p.gistId || p.slug || "new"); };
  const allBlocks = () => { try { return JSON.parse(remember(BLOCKS_KEY) || "{}") || {}; } catch { return {}; } };

  // ---------- the page as it prints (paper, margins and scale come from the layout) ----------
  function html() {
    const p = post();
    const title = escapeHtml(p.title || "Untitled post");
    const details = [p.date ? escapeHtml(p.date) : "", `${readingTime(p.body || "")} min read`, ...(p.tags || []).map((t) => `#${escapeHtml(t)}`)].filter(Boolean).join(" · ");
    return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>
html { background: white; }
body { margin: 0; color: black; font: ${(TEXT[s.text] || TEXT.normal).pt}pt/1.6 Georgia, "Times New Roman", serif; }
h1 { font-size: 2.1em; line-height: 1.15; margin: 0 0 0.35em; }
h2 { font-size: 1.45em; margin: 1.4em 0 0.5em; line-height: 1.25; }
h3 { font-size: 1.2em; margin: 1.2em 0 0.4em; }
h4 { font-size: 1.05em; margin: 1em 0 0.3em; }
h1, h2, h3, h4 { break-after: avoid; font-family: Georgia, serif; }
p, li, blockquote, pre, figure, img, table { break-inside: avoid; }
p { margin: 0 0 0.8em; orphans: 3; widows: 3; }
.lead { font-size: 1.15em; color: dimgray; margin: 0 0 0.6em; }
.details { font-size: 0.85em; color: dimgray; margin: 0 0 1.4em; }
.cover { display: block; width: 100%; max-height: 4in; object-fit: cover; margin: 0 0 1.4em; border-radius: 4px; }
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

  // ---------- on screen: the sheets, laid out by print-layout ----------
  const frame = h("iframe.ed-re-frame", { title: "Print preview", sandbox: "allow-same-origin allow-modals" });
  const paper = h("div.ed-re-paper.ed-post-print-paper", frame);
  const el = h("div.ed-post-print", { hidden: true }, paper);
  let zoom = 1;
  const pl = createPrintLayout({
    frame,
    paper,
    layout: () => fullLayout(s),
    save: (patch) => { s = { ...s, ...patch }; save(); },
    flags: () => allBlocks()[postKey()] || {},
    saveFlags: (next) => {
      const all = allBlocks();
      if (Object.keys(next).length) all[postKey()] = next;
      else delete all[postKey()];
      remember(BLOCKS_KEY, JSON.stringify(all));
    },
    header: () => post().title || "",
    headerLabel: "Title on each page",
    font: "9pt Georgia, serif",
    onPages: (n, l) => onPages(`${n} ${n === 1 ? "page" : "pages"} · ${pl.sheet.label}${l.orient === "landscape" ? " landscape" : ""}${l.scale !== 100 ? ` · ${l.scale}%` : ""}`),
  });
  const screenScale = () => Math.min(1, ((el.parentElement?.clientWidth || pl.sheet.w) - 32) / pl.sheet.w) * zoom;
  const layout = () => pl.layout(screenScale());
  function render() {
    if (el.hidden) return;
    frame.onload = () => {
      pl.prepare();
      layout();
    };
    frame.srcdoc = html();
  }
  const ro = new ResizeObserver(() => !el.hidden && layout());
  ro.observe(el);

  // ---------- the post's own options: text size, what to include ----------
  const shows = [];
  function set(key, v) {
    s = { ...s, [key]: v };
    save();
    shows.forEach((f) => f());
    render();
  }
  const textMenu = () => {
    const label = h("span", "Text size ▾");
    const menu = dropdown({
      button: h("button.ed-doc-btn.is-big", { type: "button", title: "Text size" }, svgIcon(ICONS.heading), label),
      label: "Text size",
      className: ".ed-size-menu",
      items: Object.entries(TEXT).map(([k, x]) => ({ label: h("span.ed-size-item", { dataset: { v: k } }, h("strong", x.label), h("small", x.note)), onclick: () => set("text", k) })),
    });
    shows.push(() => menu.querySelectorAll(".ed-size-item").forEach((x) => x.closest(".account-item")?.classList.toggle("is-current", x.dataset.v === s.text)));
    return menu;
  };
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
  const [pageSetup, fit, breaks, headFoot] = pl.groups;
  const groups = [
    rbGroup("Print", rbButton("print", "Print / PDF", printNow, { big: true, keep: false, title: "Print, or save as a PDF from the print dialog" })),
    pageSetup,
    fit,
    breaks,
    headFoot,
    rbGroup("Content", textMenu(), toggles("eye", "Include", [["Cover image", "cover"], ["Description", "lead"], ["Date and tags", "details"], ["Link addresses", "links"]])),
  ];
  shows.forEach((f) => f());

  return {
    el,
    groups,
    print: printNow,
    show() { el.hidden = false; render(); },
    hide() { el.hidden = true; pl.select(""); onPages(""); },
    refresh: () => render(),
    setZoom(z) { zoom = z; if (!el.hidden) layout(); },
    get shown() { return !el.hidden; },
  };
}
