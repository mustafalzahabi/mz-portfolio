// ============================================================================
// PRINT LAYOUT — page setup and page breaks for every print preview (the
// resume in its theme, a post's Print tab).
//
// The preview is the printed page: the document's print rules apply on screen
// and its screen-only rules don't; paper, orientation, margins and scale are
// the ones print uses (@page and zoom); and the sheets break where print will,
// because the breaks shown on screen become the printed ones (beforeprint turns
// each pushed block into a page break, every block is kept whole).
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
import { paginate, themeUnits, GAP } from "./paginate.js";
import { cleanPrintFlags } from "../config.js";

/** Paper at 96 px per inch. */
export const PAPER = {
  letter: { label: "Letter", note: "8.5 × 11 in", w: 816, h: 1056, css: "letter" },
  a4: { label: "A4", note: "210 × 297 mm", w: 794, h: 1123, css: "A4" },
  legal: { label: "Legal", note: "8.5 × 14 in", w: 816, h: 1344, css: "legal" },
  a5: { label: "A5", note: "148 × 210 mm", w: 559, h: 794, css: "A5" },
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

/** Print rules apply on screen, screen-only rules don't: the preview shows the printed page. */
export function emulatePrint(doc) {
  const map = (text) => text.split(",").map((q) => {
    const s = q.trim();
    if (/\bprint\b/i.test(s)) return s.replace(/\b(only\s+)?print\b/i, "all");
    if (/\bscreen\b/i.test(s)) return "not all";
    return s;
  }).join(", ");
  const walk = (rules) => {
    for (const r of rules) {
      if (r.media && r.cssRules && typeof r.conditionText === "string") {
        const t = map(r.media.mediaText);
        if (t !== r.media.mediaText) r.media.mediaText = t;
      }
      if (r.cssRules) walk(r.cssRules);
    }
  };
  for (const sheet of doc.styleSheets) {
    if (sheet.ownerNode?.dataset?.mzPrint) continue;
    try {
      if (sheet.media?.mediaText) {
        const t = map(sheet.media.mediaText);
        if (t !== sheet.media.mediaText) sheet.media.mediaText = t;
      }
      walk(sheet.cssRules);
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

/** The page's own print style: paper, margins, scale, numbers, the running title and each block's choices. */
function printCss(l, { header = "", font = "9pt system-ui, sans-serif" } = {}) {
  const s = sheetOf(l);
  const m = marginsPx(l);
  const box = (where, content) => `@${where} { content: ${content}; font: ${font}; color: dimgray; }`;
  const numbers = {
    center: box("bottom-center", 'counter(page) " / " counter(pages)'),
    of: box("bottom-center", '"Page " counter(page) " of " counter(pages)'),
    right: box("bottom-right", "counter(page)"),
  }[l.numbers] || "";
  const top = l.header && header ? box("top-center", JSON.stringify(header)) : "";
  return `@page { size: ${s.css} ${l.orient}; margin: ${m.t}px ${m.r}px ${m.b}px ${m.l}px; ${numbers} ${top} }
${top ? "@page :first { @top-center { content: none; } }" : ""}
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { zoom: ${l.scale / 100}; }
[data-mz-unit] { break-inside: avoid; }
[data-mz-hide] { display: none !important; }
[data-mz-break], [data-mz-auto] { break-before: page !important; }
[data-mz-keep] { break-after: avoid !important; }`;
}

/** On screen only: the sheet's width and side margins, as print lays them out. */
function simCss(l) {
  const s = sheetOf(l);
  const m = marginsPx(l);
  return `html { box-sizing: border-box; width: ${s.w}px; margin: 0; padding: ${m.t}px ${m.r}px 0 ${m.l}px; background: white; overflow: hidden; }`;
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
    emulatePrint(doc);
    units = themeUnits(doc);
    blockKeys(units).forEach((k, i) => { units[i].dataset.mzUnit = k; });
    const win = doc.defaultView;
    // print breaks where the preview does: each pushed block starts its page
    win.addEventListener("beforeprint", () => doc.querySelectorAll("[data-pg]").forEach((x) => {
      x.style.marginTop = "";
      delete x.dataset.pg;
      x.dataset.mzAuto = "1";
    }));
    win.addEventListener("afterprint", () => {
      doc.querySelectorAll("[data-mz-auto]").forEach((x) => delete x.dataset.mzAuto);
      layout();
    });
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
      style("mz-print-layout", printCss(l, { header: header(), font }));
      style("mz-print-sim", simCss(l), "screen");
      const fl = F();
      for (const u of units) {
        const f = fl[u.dataset.mzUnit] || {};
        attr(u, "data-mz-break", f.b);
        attr(u, "data-mz-keep", f.k);
        attr(u, "data-mz-hide", f.x);
      }
      const shown = units.filter((u) => !u.hasAttribute("data-mz-hide"));
      const after = new Map(shown.map((u, i) => [u, shown[i + 1]]));
      const heightOf = (el) => {
        const r = el.getBoundingClientRect();
        const next = (isHeading(el) || el.hasAttribute("data-mz-keep")) && after.get(el);
        return next ? Math.max(r.height, next.getBoundingClientRect().bottom - r.top) : r.height;
      };
      const topOf = (el) => el.getBoundingClientRect().top + doc.defaultView.scrollY;
      pages = paginate(shown, topOf, { marginTop: m.t, marginBottom: m.b, pageH: sheet.h, heightOf, forced: (u) => u.hasAttribute("data-mz-break"), zoom: l.scale / 100 });
      starts = [];
      for (const u of shown) {
        if (!u.getClientRects().length) continue;
        const k = Math.floor((topOf(u) + 1) / period);
        if (!starts[k]) starts[k] = u;
      }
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
    paper.querySelectorAll(".ed-re-gap, .ed-pl-mark, .ed-pl-bar").forEach((x) => x.remove());
    let bg = "";
    for (let x = paper.parentElement; x && !bg; x = x.parentElement) {
      const c = getComputedStyle(x).backgroundColor;
      if (c && c !== "transparent" && !/rgba\(.*,\s*0\)$/.test(c)) bg = c;
    }
    paper.style.setProperty("--ed-canvas-bg", bg || "transparent");
    const markFont = `${9 * 1.333 * scale}px`;
    for (let k = 0; k < pages; k++) {
      const top = k * period;
      if (k) paper.appendChild(h("div.ed-re-gap", { style: { top: `${(top - GAP) * scale}px`, height: `${GAP * scale}px` } }));
      const mark = (y, text, cls = "") => paper.appendChild(h(`div.ed-pl-mark${cls}`, { style: { top: `${(top + y) * scale}px`, fontSize: markFont, paddingInline: `${m.l * scale}px ${m.r * scale}px` } }, text));
      const num = { center: `${k + 1} / ${pages}`, of: `Page ${k + 1} of ${pages}`, right: String(k + 1) }[l.numbers];
      if (num && m.b >= 24) mark(sheet.h - m.b / 2 - 6, num, l.numbers === "right" ? ".is-right" : "");
      if (l.header && k && header() && m.t >= 24) mark(m.t / 2 - 6, header());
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
    const forced = u?.hasAttribute("data-mz-break");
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
    /** Pages as print makes them, for a page that isn't shown (the status bar's count). */
    measureOnly: (s) => layout(s, { measure: true }),
  };
}
