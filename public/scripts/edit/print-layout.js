// ============================================================================
// PRINT LAYOUT — page setup and page breaks for every print preview (the
// resume in its theme, a post's Print tab).
//
// The preview is the printed page: the document's print rules apply on screen
// and its screen-only rules don't; paper, orientation, margins and scale are
// the ones print uses; and print breaks where the sheets do, because each block
// that starts a sheet is a page break on paper (print-pages.js). The margins,
// numbers and title are drawn as part of each sheet, so what the browser's own
// print window remembers from last time (margins, headers) can't change them.
//
// Click a block on the page to start it on a new page, keep it with the next
// block, hide it on paper, or pull it back onto the page before (everything is
// made a little smaller until it fits). The bar in each gap between sheets
// offers the same for the block that starts the page. Blocks are known by a
// short key made from their tag and text, so the choices survive a reload.
// ============================================================================

import { h, svgIcon, toast } from "../utils.js";
import { ICONS } from "../icons.js";
import { dropdown } from "../account.js";
import { rbButton, rbGroup } from "./ribbon.js";
import { editPopover, closePopover } from "./popover.js";
import { GAP } from "./paginate.js";
import { blocksOf, layPages, clearPages, fitWide, steadyColumns, SLACK } from "./print-pages.js";
import { cleanPrintFlags } from "../config.js";

/** Paper at 96 px per inch. */
export const PAPER = {
  letter: { label: "Letter", note: "8.5 × 11 in", w: 816, h: 1056, css: "letter" },
  a4: { label: "A4", note: "210 × 297 mm", w: 793.7, h: 1122.5, css: "A4" },
  legal: { label: "Legal", note: "8.5 × 14 in", w: 816, h: 1344, css: "legal" },
  a5: { label: "A5", note: "148 × 210 mm", w: 559.4, h: 793.7, css: "A5" },
};
export const ORIENT = {
  portrait: { label: "Portrait", note: "Tall pages" },
  landscape: { label: "Landscape", note: "Wide pages" },
};
/** Margins in inches: top, right, bottom, left. */
export const MARGINS = {
  normal: { label: "Normal", note: "1 in on every side", m: [1, 1, 1, 1] },
  moderate: { label: "Moderate", note: "1 in top and bottom, 0.75 in sides", m: [1, 0.75, 1, 0.75] },
  narrow: { label: "Narrow", note: "0.5 in on every side", m: [0.5, 0.5, 0.5, 0.5] },
  wide: { label: "Wide", note: "1 in top and bottom, 2 in sides", m: [1, 2, 1, 2] },
  none: { label: "None", note: "Edge to edge, for PDFs", m: [0, 0, 0, 0] },
};
export const NUMBERS = {
  none: { label: "None", note: "No page numbers" },
  center: { label: "1 / 3", note: "Bottom center" },
  of: { label: "Page 1 of 3", note: "Bottom center" },
  right: { label: "1", note: "Bottom right corner" },
};
const SCALES = [100, 95, 90, 85, 80, 75, 70];
const MIN_SCALE = 50;
const MARK_ROOM = 24; // a margin smaller than this (px) has no room for numbers or a title
const SIM_LESS = 1; // the preview's text is this much (px) narrower than the sheet allows
const SIDES = ["top", "right", "bottom", "left"];

const clampIn = (v, def) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(3, Math.max(0, Math.round(n * 100) / 100)) : def;
};

/** A layout with every field filled in (from a partial or older one). */
export function fullLayout(l = {}, defaults = {}) {
  const d = { paper: "letter", orient: "portrait", margins: { top: 1, right: 1, bottom: 1, left: 1 }, scale: 100, numbers: "none", header: false, ...defaults };
  const m = { ...d.margins, ...(l?.margins && typeof l.margins === "object" ? l.margins : {}) };
  const scale = Number(l?.scale);
  return {
    paper: PAPER[l?.paper] ? l.paper : d.paper,
    orient: ORIENT[l?.orient] ? l.orient : d.orient,
    margins: Object.fromEntries(SIDES.map((k) => [k, clampIn(m[k], d.margins[k])])),
    scale: Number.isFinite(scale) && scale > 0 ? Math.min(150, Math.max(MIN_SCALE, Math.round(scale))) : d.scale,
    numbers: NUMBERS[l?.numbers] ? l.numbers : d.numbers,
    header: typeof l?.header === "boolean" ? l.header : d.header,
  };
}

/** The sheet in px, turned for landscape. */
export function sheetOf(l) {
  const p = PAPER[l.paper] || PAPER.letter;
  return l.orient === "landscape" ? { ...p, w: p.h, h: p.w } : { ...p };
}
const px = (inch) => Math.round(inch * 96);
const marginsPx = (l) => ({ t: px(l.margins.top), r: px(l.margins.right), b: px(l.margins.bottom), l: px(l.margins.left) });
const presetOf = (l) => Object.keys(MARGINS).find((k) => MARGINS[k].m.every((v, i) => v === l.margins[SIDES[i]])) || "custom";
const inches = (n) => `${n} in`;

const mediaWas = new WeakMap(); // each rule's media as the document wrote it
/** A width condition, true or false on this paper (null: not one). */
function widthHolds(cond, width) {
  const m = cond.match(/^\(\s*(min|max)-width\s*:\s*([\d.]+)(px|em|rem)\s*\)$/i) || cond.match(/^\(\s*width\s*([<>])=?\s*([\d.]+)(px|em|rem)\s*\)$/i);
  if (!m) return null;
  const v = Number(m[2]) * (m[3].toLowerCase() === "px" ? 1 : 16);
  return /max|</i.test(m[1]) ? width <= v : width >= v;
}
/** A media query as print sees it, on paper `width` px wide: print rules apply, screen-only ones don't. */
export function printMedia(text, width = 0) {
  return text.split(",").map((q) => {
    let s = q.trim();
    if (/\bprint\b/i.test(s)) s = s.replace(/\b(only\s+)?print\b/i, "all");
    else if (/\bscreen\b/i.test(s)) return "not all";
    if (!width || /^not\b/i.test(s)) return s;
    // the paper's width, not the window's: print measures the page without its margins, the preview with them
    const parts = s.split(/\s+and\s+/i);
    const holds = parts.map((x) => widthHolds(x, width));
    if (holds.includes(false)) return "not all";
    return parts.filter((_, i) => holds[i] === null).join(" and ") || "all";
  }).join(", ");
}

/** Print rules apply on screen, screen-only rules don't: the preview shows the printed page. */
export function emulatePrint(doc, width = 0) {
  const set = (owner, media) => {
    if (!mediaWas.has(owner)) mediaWas.set(owner, media.mediaText);
    const t = printMedia(mediaWas.get(owner), width);
    if (t !== media.mediaText) media.mediaText = t;
  };
  const walk = (parent) => {
    for (let i = parent.cssRules.length - 1; i >= 0; i--) {
      const r = parent.cssRules[i];
      if (r.type === 6) { // the document's own @page: the paper and margins are chosen here
        parent.deleteRule(i);
        continue;
      }
      if (r.media && r.cssRules) set(r, r.media);
      if (r.cssRules && !r.selectorText) walk(r);
    }
  };
  for (const sheet of doc.styleSheets) {
    if (sheet.ownerNode?.dataset?.mzPrint) continue;
    try {
      if (sheet.media?.mediaText) set(sheet, sheet.media);
      walk(sheet);
    } catch { /* a stylesheet from elsewhere: left as it is */ }
  }
}

/** A short key per block from its tag and text (and its place among blocks that read the same). */
export function blockKeys(units) {
  const hash = (s) => {
    let x = 5381;
    for (let i = 0; i < s.length; i++) x = ((x * 33) ^ s.charCodeAt(i)) >>> 0;
    return x.toString(36);
  };
  const seen = new Map();
  return units.map((u) => {
    const text = u.textContent.replace(/\s+/g, " ").trim().slice(0, 160) || u.getAttribute("src") || u.querySelector?.("img")?.getAttribute("src") || "";
    const base = hash(`${u.tagName}|${text}`);
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    return n ? `${base}.${n}` : base;
  });
}

/** Flags per block: b = starts a new page, k = keeps with the next block, x = hidden on paper. */
export const cleanFlags = cleanPrintFlags;

/** Where a sheet's number and title go, and how far its last line may run into the bottom margin. */
function marksOf(l, sheet, m) {
  const numbers = l.numbers !== "none" && m.b >= MARK_ROOM;
  return {
    top: l.header && m.t >= MARK_ROOM ? m.t / 2 - 6 : null,
    bottom: numbers ? sheet.h - m.b / 2 - 6 : null,
    // the preview fills the sheet down to its margin; paper lets a line run into it (not over the numbers)
    spare: Math.max(0, Math.min(SLACK, numbers ? m.b / 2 - 7 : m.b)),
  };
}
const numberText = (l, k, pages) => ({ center: `${k + 1} / ${pages}`, of: `Page ${k + 1} of ${pages}`, right: String(k + 1) }[l.numbers] || "");

/**
 * On paper only. The page has no margins of its own: they are part of the sheet, like its numbers and title
 * (see drawSheets). Margins given to @page are replaced by whatever the browser's print window was last
 * set to, and leave room for the browser's own date and address.
 */
function printCss(l, { font = "9pt system-ui, sans-serif" } = {}) {
  const s = sheetOf(l);
  const m = marginsPx(l);
  // a hair more room than the preview has: a line may only get shorter on paper (a whole pixel can make a theme add a column)
  const right = m.r + SIM_LESS - 0.25 - (s.w - Math.floor(s.w));
  return `@page { size: ${s.css} ${l.orient}; margin: 0; }
html { width: ${Math.floor(s.w)}px !important; padding: ${m.t}px ${right}px 0 ${m.l}px !important; overflow: visible !important; contain: style !important; }
body { overflow-x: clip !important; } /* or Chrome shrinks every page to fit what sticks out unseen */
* { break-before: auto !important; break-after: auto !important; break-inside: auto !important; }
[data-pg] { break-before: page !important; margin-top: var(--mz-top, 0px) !important; }
[data-mz-top] { margin-top: 0 !important; }
[data-mz-end] { margin-bottom: 0 !important; padding-bottom: 0 !important; min-height: 0 !important; }
[data-mz-gap] { break-before: page !important; }
[data-mz-gap] td { height: var(--mz-top, 0px) !important; }
[data-mz-gap] + [data-pg] { break-before: auto !important; }
mz-sheets { display: block !important; position: absolute; top: 0; left: 0; width: ${Math.floor(s.w)}px; z-index: 2147483647; }
mz-room { position: absolute; top: 0; left: 0; height: 1px; width: calc(${Math.floor(s.h) - 2}px * tan(atan2(100vw, 100vh))); }
mz-sheet { display: block; position: relative; height: 1px; }
mz-sheet + mz-sheet { break-before: page !important; }
mz-sheet > * { display: block; position: absolute; left: 0; right: 0; box-sizing: border-box; }
mz-blank { background: white; }
mz-mark { padding: 0 ${m.r}px 0 ${m.l}px; font: ${font}; line-height: 1; color: dimgray; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }`;
}

/** On paper: a layer with one part per sheet, holding its blank margins, its number and its title. */
function drawSheets(doc, l, pages, header) {
  const sheet = sheetOf(l);
  const m = marginsPx(l);
  const at = marksOf(l, sheet, m);
  const el = (tag, style, text = "") => {
    const x = doc.createElement(tag);
    Object.assign(x.style, style);
    x.textContent = text;
    return x;
  };
  const layer = el("mz-sheets", {});
  for (let k = 0; k < pages; k++) {
    const one = el("mz-sheet", {});
    const foot = sheet.h - m.b + at.spare;
    if (m.t) one.append(el("mz-blank", { top: "0", height: `${m.t}px` }));
    // nothing reaches the end of the last sheet, and a strip that did could add a page
    if (k < pages - 1 && m.b > at.spare) one.append(el("mz-blank", { top: `${foot}px`, height: `${sheet.h - foot}px` }));
    if (at.top !== null && k && header) one.append(el("mz-mark", { top: `${at.top}px` }, header));
    if (at.bottom !== null) one.append(el("mz-mark", { top: `${at.bottom}px`, textAlign: l.numbers === "right" ? "end" : "" }, numberText(l, k, pages)));
    layer.append(one);
  }
  // Chrome makes a page smaller until its width fits. With larger margins chosen in its print window the height
  // may not fit yet: this is as wide as the sheet's height needs.
  layer.append(el("mz-room", {}));
  doc.querySelector("mz-sheets")?.remove();
  doc.documentElement.append(layer);
}

/** On screen only: the sheet's width and margins, and each marked block pushed onto its sheet. */
function simCss(l) {
  const s = sheetOf(l);
  const m = marginsPx(l);
  return `html { width: ${s.w}px !important; padding: ${m.t}px ${m.r + SIM_LESS}px 0 ${m.l}px !important; overflow: hidden !important; }
[data-pg] { margin-top: var(--mz-push, 0px) !important; }
mz-sheets { display: none !important; }`;
}

/** On both: letters measured the same way on screen and on paper, so lines wrap at the same words. */
function bothCss(l) {
  return `html { box-sizing: border-box !important; margin: 0 !important; min-width: 0 !important; max-width: none !important; background: white; text-rendering: geometricPrecision; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body { height: auto !important; min-height: 0 !important; }
body { zoom: calc(${l.scale / 100} * var(--mz-wide, 1)); }
thead { display: table-row-group; }
[data-mz-cols] { display: flex !important; flex-wrap: nowrap !important; align-items: flex-start !important; }
[data-mz-cols]::before, [data-mz-cols]::after { display: none !important; }
[data-mz-col] { flex: 0 0 auto !important; box-sizing: border-box !important; width: var(--mz-w) !important; }
[data-mz-gap], [data-mz-gap] td { border: 0 !important; padding: 0 !important; background: none !important; }
[data-mz-hide] { display: none !important; }`;
}

/**
 * Prints a page as laid out and lets you lay it out.
 * @param {object} o
 * @param {HTMLIFrameElement} o.frame         the printed page (same origin, no scripts)
 * @param {HTMLElement} o.paper               holds the frame; the sheets' gaps and tools are drawn in it
 * @param {() => object} o.layout             the full layout (see fullLayout)
 * @param {(patch: object) => void} [o.save]  keeps a change (absent: nothing can be changed)
 * @param {() => object} [o.flags]            the blocks' choices
 * @param {(next: object) => void} [o.saveFlags]
 * @param {() => string} [o.header]           the running title, when it's on
 * @param {string} [o.headerLabel]            "Name on each page", "Title on each page"
 * @param {string} [o.font]                   the numbers' and title's font on paper
 * @param {(pages: number, l: object) => void} [o.onPages]
 */
export function createPrintLayout({ frame, paper, layout: getL, save = null, flags: getF = () => ({}), saveFlags = null, header = () => "", headerLabel = "Title on each page", font, onPages = () => {} }) {
  const editable = typeof save === "function";
  let doc = null;
  let units = [];
  let pages = 1;
  let starts = []; // the first block of each sheet
  let scale = 1;
  let tempScale = null; // tried while fitting
  let selected = ""; // a block's key
  const L = () => {
    const l = getL();
    return tempScale ? { ...l, scale: tempScale } : l;
  };
  const F = () => cleanFlags(getF());
  const readDoc = () => {
    try { return frame.contentDocument?.body ? frame.contentDocument : null; } catch { return null; }
  };

  /** After the page loads: print rules on screen, its blocks found and keyed. */
  function prepare() {
    doc = readDoc();
    units = [];
    starts = [];
    if (!doc) return false;
    clearPages(doc.body);
    const l = L();
    style("mz-print-both", bothCss(l));
    style("mz-print-sim", simCss(l), "screen");
    emulatePrint(doc, sheetOf(l).w);
    const m = marginsPx(l);
    units = blocksOf(doc.body, sheetOf(l).h - m.t - m.b);
    blockKeys(units).forEach((k, i) => { units[i].dataset.mzUnit = k; });
    // the theme's fonts can arrive after the page: the lines wrap again, so the sheets do too
    doc.fonts?.addEventListener("loadingdone", () => layout());
    doc.querySelectorAll("img").forEach((img) => !img.complete && img.addEventListener("load", () => layout(), { once: true }));
    if (selected && !units.some((u) => u.dataset.mzUnit === selected)) selected = "";
    return true;
  }

  const style = (id, css, media) => {
    let st = doc.getElementById(id);
    if (!st) {
      st = doc.createElement("style");
      st.id = id;
      st.dataset.mzPrint = "1";
      if (media) st.media = media;
      doc.head.appendChild(st);
    }
    if (st.textContent !== css) st.textContent = css;
  };
  const attr = (el, name, on) => (on ? el.setAttribute(name, "") : el.removeAttribute(name));
  const isHeading = (u) => /^H[1-6]$/.test(u.tagName);
  const pageOf = (u) => Math.floor((u.getBoundingClientRect().top + doc.defaultView.scrollY + 1) / (sheetOf(L()).h + GAP));

  /** Lays the page out in sheets; draws the gaps, marks and tools (not while only measuring). */
  function layout(s = scale, { measure = false } = {}) {
    scale = s;
    const l = L();
    const sheet = sheetOf(l);
    const m = marginsPx(l);
    const period = sheet.h + GAP;
    if (doc) {
      emulatePrint(doc, sheet.w);
      style("mz-print-both", bothCss(l));
      style("mz-print-sim", simCss(l), "screen");
      style("mz-print-paper", printCss(l, { font }), "print");
      const fl = F();
      for (const u of units) {
        const f = fl[u.dataset.mzUnit] || {};
        attr(u, "data-mz-hide", f.x);
      }
      const shown = units.filter((u) => !u.hasAttribute("data-mz-hide"));
      clearPages(doc.body);
      const root = doc.documentElement;
      root.style.removeProperty("--mz-wide");
      const wide = fitWide(doc.body, shown, sheet.w - m.r - SIM_LESS);
      if (wide < 1) root.style.setProperty("--mz-wide", String(wide));
      steadyColumns(doc.body, (l.scale / 100) * wide);
      const has = (which) => (u) => !!fl[u.dataset.mzUnit]?.[which];
      const laid = layPages(doc.body, shown, { pageH: sheet.h, marginTop: m.t, marginBottom: m.b, zoom: (l.scale / 100) * wide, forced: has("b"), keep: has("k") });
      pages = laid.pages;
      if (!measure) drawSheets(doc, l, pages, header());
      // a sheet that goes on with a block begun on the one before has nothing to pull back
      starts = laid.starts.map((u, k) => {
        const block = u?.closest("[data-mz-unit]");
        return block && pageOf(block) === k ? block : null;
      });
    } else pages = 1;
    if (measure) return pages;
    draw(l, sheet, m, period);
    onPages(pages, l);
    return pages;
  }

  // ---------- on screen: gaps between sheets, the numbers and title where print puts them, the tools ----------
  const hit = h("div.ed-pl-hit", { "aria-hidden": "true" });
  const hover = h("div.ed-pl-hover", { hidden: true });
  const sel = h("div.ed-pl-sel", { hidden: true });
  function draw(l, sheet, m, period) {
    const total = pages * period - GAP;
    paper.querySelectorAll(".ed-re-gap, .ed-pl-blank, .ed-pl-mark, .ed-pl-bar").forEach((x) => x.remove());
    let bg = "";
    for (let x = paper.parentElement; x && !bg; x = x.parentElement) {
      const c = getComputedStyle(x).backgroundColor;
      if (c && c !== "transparent" && !/rgba\(.*,\s*0\)$/.test(c)) bg = c;
    }
    paper.style.setProperty("--ed-canvas-bg", bg || "transparent");
    const at = marksOf(l, sheet, m);
    const markFont = `${9 * 1.333 * scale}px`;
    for (let k = 0; k < pages; k++) {
      const top = k * period;
      if (k) paper.appendChild(h("div.ed-re-gap", { style: { top: `${(top - GAP) * scale}px`, height: `${GAP * scale}px` } }));
      const mark = (y, text, cls = "") => paper.appendChild(h(`div.ed-pl-mark${cls}`, { style: { top: `${(top + y) * scale}px`, fontSize: markFont, paddingInline: `${m.l * scale}px ${m.r * scale}px` } }, text));
      const blank = (y, height) => height > 0 && paper.appendChild(h("div.ed-pl-blank", { style: { top: `${(top + y) * scale}px`, height: `${height * scale}px` } }));
      if (doc) {
        blank(0, m.t);
        if (k < pages - 1) blank(sheet.h - m.b + at.spare, m.b - at.spare);
      }
      if (at.bottom !== null) mark(at.bottom, numberText(l, k, pages), l.numbers === "right" ? ".is-right" : "");
      if (at.top !== null && k && header()) mark(at.top, header());
      if (k && editable && doc) paper.appendChild(breakBar(k, top));
    }
    Object.assign(frame.style, { width: `${sheet.w}px`, height: `${total}px`, transform: `scale(${scale})` });
    Object.assign(paper.style, { width: `${sheet.w * scale}px`, height: `${total * scale}px` });
    if (editable && doc) {
      if (!hit.isConnected) paper.append(hit, hover, sel);
    } else [hit, hover, sel].forEach((x) => x.remove());
    hover.hidden = true;
    drawSel();
    tools.forEach((f) => f());
  }

  /** In the gap before sheet k: what starts it, and the way to put it back on the sheet before. */
  function breakBar(k, top) {
    const u = starts[k];
    const forced = !!u && !!(F()[u.dataset.mzUnit] || {}).b;
    const name = u ? snippet(u, 28) : "";
    const act = (label, title, onclick) => h("button.ed-pl-bar-btn", { type: "button", title, onclick }, label);
    return h("div.ed-pl-bar", { style: { top: `${(top - GAP / 2) * scale}px` } },
      h("span.ed-pl-bar-label", forced ? `Page break · page ${k + 1}` : `Page ${k + 1}`),
      u ? (forced
        ? act("Remove break", `“${name}” goes back to following on from page ${k}`, () => setFlag(u.dataset.mzUnit, "b", false))
        : act("Pull back ↑", `Fit “${name}” on page ${k} by making everything a little smaller`, () => pullBack(u))) : null);
  }

  // ---------- pointing at a block: hover shows it, a click opens its choices ----------
  const toDoc = (e) => {
    const r = paper.getBoundingClientRect();
    return [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale];
  };
  const unitAt = (e) => {
    if (!doc) return null;
    const [x, y] = toDoc(e);
    return doc.elementFromPoint(x, y)?.closest?.("[data-mz-unit]") || null;
  };
  const place = (box, u) => {
    const r = u.getBoundingClientRect();
    const y = r.top + doc.defaultView.scrollY;
    Object.assign(box.style, { left: `${(r.left - 4) * scale}px`, top: `${(y - 4) * scale}px`, width: `${(r.width + 8) * scale}px`, height: `${(r.height + 8) * scale}px` });
    box.hidden = false;
  };
  hit.addEventListener("pointermove", (e) => {
    const u = unitAt(e);
    if (u && u.dataset.mzUnit !== selected) place(hover, u);
    else hover.hidden = true;
  });
  hit.addEventListener("pointerleave", () => { hover.hidden = true; });
  hit.addEventListener("click", (e) => {
    const u = unitAt(e);
    if (!u) return select("");
    select(u.dataset.mzUnit);
    hover.hidden = true;
    blockMenu(u);
  });
  const unitOf = (key) => units.find((u) => u.dataset.mzUnit === key) || null;
  function drawSel() {
    const u = selected && unitOf(selected);
    if (u && u.getClientRects().length) place(sel, u);
    else sel.hidden = true;
  }
  function select(key) {
    selected = key;
    if (!key) closePopover();
    drawSel();
    tools.forEach((f) => f());
  }
  const snippet = (u, n = 48) => {
    const t = u.textContent.replace(/\s+/g, " ").trim() || (u.querySelector?.("img") || u.tagName === "IMG" ? "Picture" : "Block");
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
  };

  /** A block's choices, next to it. */
  function blockMenu(u) {
    const key = u.dataset.mzUnit;
    const f = F()[key] || {};
    const k = pageOf(u);
    const startsPage = k > 0 && starts[k] === u;
    const opt = (icon, label, note, on, onclick, disabled = false) => h("button.ed-pl-opt", {
      type: "button", role: "menuitemcheckbox", "aria-checked": String(!!on), disabled,
      onclick: (e) => {
        onclick();
        e.currentTarget.setAttribute("aria-checked", String(e.currentTarget.getAttribute("aria-checked") !== "true"));
      },
    }, svgIcon(ICONS[icon]), h("span.ed-pl-opt-text", h("strong", label), h("small", note)), h("span.ed-pl-opt-tick", svgIcon(ICONS.check)));
    const fields = h("div.ed-pl-opts", { role: "group", "aria-label": "Page breaks" },
      opt("divider", "Start on a new page", "A page break before it", f.b, () => setFlag(key, "b", !(F()[key] || {}).b)),
      opt("link", "Keep with the next block", isHeading(u) ? "A heading always stays with what follows" : "Never the last thing on a page", isHeading(u) || f.k, () => setFlag(key, "k", !(F()[key] || {}).k), isHeading(u)),
      opt("eyeOff", "Hide on paper", "Still on the site, left out of the print", f.x, () => setFlag(key, "x", !(F()[key] || {}).x)));
    const pull = startsPage && !f.b
      ? { label: `Pull back to page ${k}`, icon: "chevronUp", onclick: () => pullBack(u) }
      : null;
    const reset = Object.keys(f).length ? { label: "Reset", icon: "undo", onclick: () => setFlags(key, null) } : null;
    editPopover(sel, { title: `“${snippet(u)}” · page ${k + 1}`, fields, actions: [pull, reset], note: "" });
  }

  function setFlags(key, f) {
    const next = { ...F() };
    if (f && Object.keys(f).length) next[key] = f;
    else delete next[key];
    saveFlags?.(next);
    layout();
  }
  function setFlag(key, which, on) {
    const f = { ...(F()[key] || {}) };
    if (on) f[which] = 1;
    else delete f[which];
    setFlags(key, f);
  }

  // ---------- fitting: the largest scale that does it ----------
  /** The largest whole-percent scale from `from` down to 50% for which ok() holds, or 0. */
  function largestScale(ok, from) {
    const test = (s) => {
      tempScale = s;
      layout(scale, { measure: true });
      return ok();
    };
    let lo = MIN_SCALE;
    let hi = from;
    let found = 0;
    try {
      if (test(hi)) return hi;
      if (!test(lo)) return 0;
      found = lo;
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (test(mid)) { found = mid; lo = mid; } else hi = mid;
      }
      return found;
    } finally {
      tempScale = null;
    }
  }
  function useScale(s, done) {
    save?.({ scale: s });
    layout();
    toast(done);
  }
  function pullBack(u) {
    const key = u.dataset.mzUnit;
    const k = pageOf(u);
    if (k < 1) return;
    closePopover();
    if ((F()[key] || {}).b) return setFlag(key, "b", false);
    const now = L().scale;
    const s = largestScale(() => pageOf(unitOf(key)) < k, now - 1);
    if (!s) {
      layout();
      return toast(`“${snippet(u, 32)}” doesn't fit on page ${k}, even at ${MIN_SCALE}%. Try narrower margins, or hide something on that page.`, "error");
    }
    useScale(s, `Everything is now ${s}% of its size, so “${snippet(u, 32)}” fits on page ${k}. Ctrl+Z undoes it.`);
  }
  function fitTo(n) {
    const now = L().scale;
    if (pages <= n && now >= 100) return toast(n === 1 ? "It already fits on one page." : `It already fits on ${n} pages.`);
    const s = largestScale(() => pages <= n, Math.max(now, 100));
    if (!s) {
      layout();
      return toast(`It doesn't fit on ${n} ${n === 1 ? "page" : "pages"}, even at ${MIN_SCALE}%. Try narrower margins, or hide some blocks on paper.`, "error");
    }
    useScale(s, `Scaled to ${s}%: ${n === 1 ? "one page" : `${n} pages`}.`);
  }
  function shrinkOnePage() {
    if (pages < 2) return toast("It's one page already.");
    const target = pages - 1;
    const s = largestScale(() => pages <= target, L().scale - 1);
    if (!s) {
      layout();
      return toast(`It doesn't fit on ${target} ${target === 1 ? "page" : "pages"}, even at ${MIN_SCALE}%.`, "error");
    }
    useScale(s, `Scaled to ${s}%: one page less.`);
  }

  // ---------- the Print tab's tools ----------
  const tools = [];
  const current = (menu, v) => menu.querySelectorAll(".ed-size-item").forEach((x) => {
    const on = x.dataset.v === String(v);
    x.closest(".account-item")?.classList.toggle("is-current", on);
    x.closest(".account-item")?.setAttribute("aria-current", on ? "true" : "false");
  });
  const item = (v, title, note) => h("span.ed-size-item", { dataset: { v } }, h("strong", title), note ? h("small", note) : null);
  const menuButton = (icon, label) => h("button.ed-doc-btn.is-big", { type: "button" }, svgIcon(ICONS[icon]), label);
  function choice(icon, name, table, key) {
    const label = h("span", `${name} ▾`);
    const menu = dropdown({
      button: menuButton(icon, label), label: name, className: ".ed-size-menu",
      items: Object.entries(table).map(([k, x]) => ({ label: item(k, x.label, x.note), onclick: () => { save({ [key]: k }); layout(); } })),
    });
    tools.push(() => {
      current(menu, L()[key]);
      menu.querySelector("button").title = `${name}: ${table[L()[key]]?.label || ""}`;
    });
    return menu;
  }
  function marginsMenu() {
    const btn = menuButton("margins", h("span", "Margins ▾"));
    const menu = dropdown({
      button: btn, label: "Margins", className: ".ed-size-menu",
      items: [
        ...Object.entries(MARGINS).map(([k, x]) => ({ label: item(k, x.label, x.note), onclick: () => { save({ margins: Object.fromEntries(SIDES.map((s, i) => [s, x.m[i]])) }); layout(); } })),
        "sep",
        { label: item("custom", "Custom margins…", "Each side, in inches"), onclick: () => customMargins(btn) },
      ],
    });
    tools.push(() => {
      const l = L();
      current(menu, presetOf(l));
      btn.title = `Margins: ${SIDES.map((s) => inches(l.margins[s])).join(", ")} (top, right, bottom, left)`;
    });
    return menu;
  }
  function customMargins(anchor) {
    const l = L();
    const field = (side) => {
      const input = h("input.input", { type: "number", min: 0, max: 3, step: 0.05, value: l.margins[side], inputmode: "decimal", "aria-label": `${side[0].toUpperCase()}${side.slice(1)} margin in inches` });
      input.addEventListener("change", () => {
        const v = clampIn(input.value, L().margins[side]);
        input.value = v;
        save({ margins: { ...L().margins, [side]: v } });
        layout();
      });
      return h("label.ed-strip-field.ed-pop-field", h("span.ed-strip-label", `${side[0].toUpperCase()}${side.slice(1)} (in)`), input);
    };
    editPopover(anchor, { title: "Margins", fields: h("div.ed-pl-margins", ...SIDES.map(field)), note: "0 to 3 inches. 0.5 in is about 13 mm." });
  }
  function scaleMenu() {
    const label = h("span");
    const menu = dropdown({
      button: menuButton("fitPage", label), label: "Scale", className: ".ed-size-menu",
      items: [
        ...SCALES.map((n) => ({ label: item(String(n), `${n}%`, n === 100 ? "Actual size" : ""), onclick: () => { save({ scale: n }); layout(); } })),
        "sep",
        { label: item("fit1", "Fit on 1 page", "The largest size that does"), onclick: () => fitTo(1) },
        { label: item("fit2", "Fit on 2 pages", "The largest size that does"), onclick: () => fitTo(2) },
      ],
    });
    tools.push(() => {
      label.textContent = `${L().scale}% ▾`;
      current(menu, L().scale);
      menu.querySelector("button").title = `Scale: ${L().scale}% of the size the page is made at`;
    });
    return menu;
  }
  const blockBtn = (icon, label, which, title) => {
    const b = rbButton(icon, label, () => selected && setFlag(selected, which, !(F()[selected] || {})[which]), { keep: false, title });
    tools.push(() => {
      const u = selected && unitOf(selected);
      b.disabled = !u || (which === "k" && isHeading(u));
      b.title = u ? title : `${title}. Click a block on the page first.`;
      b.setAttribute("aria-pressed", String(!!(u && ((F()[selected] || {})[which] || (which === "k" && isHeading(u))))));
    });
    return b;
  };
  const clearBtn = rbButton("undo", "Clear all", () => { saveFlags?.({}); select(""); layout(); toast("Every page break, keep and hide is cleared."); }, { keep: false, title: "Take out every page break, keep and hide" });
  tools.push(() => { clearBtn.disabled = !Object.keys(F()).length; });
  const headerBtn = rbButton("heading", headerLabel, () => { save({ header: !L().header }); layout(); }, { keep: false, title: `${headerLabel}, at the top of every page after the first` });
  tools.push(() => headerBtn.setAttribute("aria-pressed", String(!!L().header)));

  const groups = editable ? [
    rbGroup("Page setup", choice("file", "Size", PAPER, "paper"), choice("orientation", "Orientation", ORIENT, "orient"), marginsMenu()),
    rbGroup("Fit", scaleMenu(), rbButton("minus", "Shrink one page", shrinkOnePage, { big: true, keep: false, title: "Make everything a little smaller, just enough for one page less" })),
    rbGroup("Breaks",
      blockBtn("divider", "Page break", "b", "Start the chosen block on a new page"),
      blockBtn("link", "Keep with next", "k", "Never leave the chosen block last on a page"),
      blockBtn("eyeOff", "Hide on paper", "x", "Leave the chosen block out of the print"),
      clearBtn),
    rbGroup("Header & footer", choice("list", "Numbers", NUMBERS, "numbers"), headerBtn),
  ] : [];

  return {
    prepare,
    layout,
    groups,
    select,
    get pages() { return pages; },
    get readable() { return !!doc; },
    get sheet() { return sheetOf(L()); },
    fitTo,
    shrinkOnePage,
    /** Prints it, once its fonts and pictures are here (at most 3 s: a slow one doesn't hold it up). */
    async print() {
      const waits = doc ? [doc.fonts?.ready, ...[...doc.images].filter((i) => !i.complete).map((i) => new Promise((r) => { i.onload = i.onerror = r; }))] : [];
      await Promise.race([Promise.all(waits), new Promise((r) => { setTimeout(r, 3000); })]);
      if (doc) layout();
      frame.contentWindow?.print();
    },
    /** Pages as print makes them, for a page that isn't shown (the status bar's count). */
    measureOnly: (s) => layout(s, { measure: true }),
  };
}
