// ============================================================================
// PRINT PAGES — where a document breaks into sheets. The preview decides every
// break and print follows it: the block that starts a sheet is marked
// (data-pg) and pushed down on screen; on paper the same mark is a page break.
// The browser never picks a break of its own, so the two can't differ.
//
// What belongs together stays together, as the document's own print rules ask
// (break-inside: avoid), and a heading stays with what follows it. A block too
// tall for a sheet is broken between the blocks in it, and code between lines.
// ============================================================================

import { GAP } from "./paginate.js";

/** Room for one more line at the bottom of each sheet: a formula can measure a little wider on paper, and its line must not spill onto a page of its own. */
export const SLACK = 24;
const BLOCKS = "h1, h2, h3, h4, h5, h6, p, li, tr, img, figure, blockquote, pre, dt, dd";
const HEAD = /^H[1-6]$/;
const ONE_PIECE = /^(math|svg|canvas|video|iframe|object|picture)$/i;

const css = (el) => el.ownerDocument.defaultView.getComputedStyle(el);
const shown = (el) => el.getClientRects().length > 0;
const isInline = (d) => d.startsWith("inline") || d.startsWith("ruby");
const outOfFlow = (s) => s.position === "absolute" || s.position === "fixed";
const isGrid = (d) => /grid$/.test(d);
const isRow = (s) => isGrid(s.display) || (/flex$/.test(s.display) && s.flexDirection.startsWith("row"));

/** Things side by side: a title and its date, a row of cards. */
function sideBySide(el) {
  const kids = [...el.children].filter(shown);
  return kids.some((k, i) => i && k.getBoundingClientRect().top < kids[i - 1].getBoundingClientRect().bottom - 1);
}

function hasInline(el) {
  for (const n of el.childNodes) {
    if (n.nodeType === 3 && n.data.trim()) return true;
    if (n.nodeType === 1 && !["STYLE", "SCRIPT", "TEMPLATE"].includes(n.tagName) && shown(n) && isInline(css(n).display)) return true;
  }
  return false;
}

/** The blocks of a page in reading order: paragraphs, list items, rows, titles beside their dates… */
export function blocksOf(root, room) {
  const out = [];
  const walk = (el) => {
    for (const k of el.children) {
      if (["STYLE", "SCRIPT", "TEMPLATE", "LINK", "META"].includes(k.tagName)) continue;
      const s = css(k);
      if (s.display === "none" || outOfFlow(s)) continue;
      if (s.display === "contents") walk(k);
      else if (k.matches(BLOCKS) || (ONE_PIECE.test(k.tagName) && !isInline(s.display))) out.push(k);
      else if (isInline(s.display)) continue; // part of the block it's in
      else if (!k.childElementCount || hasInline(k)) { if (k.getBoundingClientRect().height > 0) out.push(k); }
      else if (k.getBoundingClientRect().height <= room / 4 && !k.querySelector(BLOCKS.replace(/h\d, /g, "")) && sideBySide(k)) out.push(k);
      else walk(k);
    }
  };
  walk(root);
  return out;
}

/** Code is broken between lines: each becomes a block of its own (once). */
function linesOf(pre) {
  const had = pre.querySelectorAll("[data-mz-line]");
  if (had.length) return [...had];
  const code = pre.querySelector("code") || pre;
  if (code.childElementCount) return [];
  const doc = pre.ownerDocument;
  const lines = code.textContent.replace(/\n$/, "").split("\n").map((t) => {
    const line = doc.createElement("span");
    line.dataset.mzLine = "";
    line.style.display = "block";
    line.textContent = t || "\u200b";
    return line;
  });
  code.replaceChildren(...lines);
  return lines;
}

/**
 * Columns made with floats become a flex row that looks the same. A float that goes on to the next sheet
 * loses its place there: Chrome moves it to the left edge.
 */
export function steadyColumns(root, zoom = 1) {
  const back = (box) => {
    delete box.dataset.mzCols;
    for (const k of box.children) {
      if (k.dataset.mzCol === undefined) continue;
      delete k.dataset.mzCol;
      k.style.removeProperty("--mz-w");
    }
  };
  root.querySelectorAll("[data-mz-cols]").forEach(back);
  const boxes = new Set([...root.querySelectorAll("*")].filter((x) => css(x).float !== "none" && x.getBoundingClientRect().height > 60).map((x) => x.parentElement));
  for (const box of boxes) {
    if (isRow(css(box)) || hasInline(box)) continue;
    const kids = [...box.children].filter((k) => shown(k) && !outOfFlow(css(k)) && k.getBoundingClientRect().height > 0);
    const at = kids.map((k) => k.getBoundingClientRect());
    if (kids.length < 2 || at.some((r) => Math.abs(r.top - at[0].top) > 40) || at.some((r, i) => i && r.left < at[i - 1].right - 1)) continue;
    kids.forEach((k, i) => {
      k.dataset.mzCol = "";
      k.style.setProperty("--mz-w", `${at[i].width / zoom}px`);
    });
    box.dataset.mzCols = "";
    const same = kids.every((k, i) => {
      const r = k.getBoundingClientRect();
      return Math.abs(r.left - at[i].left) < 1.5 && Math.abs(r.top - at[i].top) < 1.5 && Math.abs(r.height - at[i].height) < 1.5;
    });
    if (!same) back(box);
  }
}

/** Something is shown before `el` in its parent. */
function hasBefore(el) {
  for (let n = el.previousSibling; n; n = n.previousSibling) {
    if (n.nodeType === 3 && n.data.trim()) return true;
    if (n.nodeType === 1 && n.dataset.mzGap === undefined && shown(n) && !outOfFlow(css(n)) && n.getBoundingClientRect().height > 0) return true;
  }
  return false;
}

/** The outermost element that starts with `el`: breaking before it leaves nothing of it behind. */
function startOf(el, root) {
  const path = [el];
  let e = el;
  while (e.parentElement && e.parentElement !== root && !hasBefore(e)) {
    const p = e.parentElement;
    if (isInline(css(p).display)) break;
    path.push(p);
    e = p;
  }
  // a group of rows or a cell can't be pushed down: the row does it, or the block in the cell
  while (path.length > 1 && /^table-(cell|row-group|header-group|footer-group)$/.test(css(path.at(-1)).display)) path.pop();
  return path.at(-1);
}

/** What starts a row with `el` in a grid or a row of columns: they move together. */
function rowOf(el) {
  const p = el.parentElement;
  if (!p || !isRow(css(p))) return [el];
  const top = el.getBoundingClientRect().top;
  return [...p.children].filter((k) => k === el || (shown(k) && Math.abs(k.getBoundingClientRect().top - top) < 2));
}

/**
 * Makes what's wider than the page fit its width. Otherwise print shrinks every page to hold one wide
 * table, and nothing lands where the preview shows it.
 * @returns {number} the scale the whole page still needs (1 when everything fits)
 */
export function fitWide(root, blocks, right) {
  root.querySelectorAll("[data-mz-fit]").forEach((x) => { x.style.zoom = ""; delete x.dataset.mzFit; });
  for (const el of root.querySelectorAll("table, math, img, svg, pre")) {
    const box = el.parentElement;
    if (!shown(el) || el.closest("[data-mz-fit]") || isInline(css(box).display)) continue;
    const s = css(box);
    const avail = Math.min(box.getBoundingClientRect().right - parseFloat(s.paddingRight || 0), right) - el.getBoundingClientRect().left;
    const wide = Math.max(el.getBoundingClientRect().width, el.tagName === "TABLE" ? 0 : el.scrollWidth || 0);
    if (avail < 40 || wide <= avail + 1) continue;
    const target = el.localName === "math" ? box : el;
    target.style.zoom = String(Math.max(0.3, Math.floor((avail / wide) * 100) / 100));
    target.dataset.mzFit = "";
  }
  const left = root.getBoundingClientRect().left;
  const edge = Math.max(right, ...blocks.filter(shown).map((b) => b.getBoundingClientRect().right));
  return edge > right + 2 ? Math.max(0.3, (right - left) / (edge - left)) : 1;
}

export function clearPages(root) {
  root.querySelectorAll("[data-mz-gap]").forEach((x) => x.remove());
  root.querySelectorAll("[data-pg]").forEach((x) => {
    delete x.dataset.pg;
    x.style.removeProperty("--mz-push");
    x.style.removeProperty("--mz-top");
  });
  root.querySelectorAll("[data-mz-top]").forEach((x) => delete x.dataset.mzTop);
  root.querySelectorAll("[data-mz-end]").forEach((x) => delete x.dataset.mzEnd);
}

/** Moves a block down to `target` (page pixels): marked, so paper breaks there. */
function push(el, target, topOf, zoom, marginTop) {
  // the sheet's top margin on paper, in the block's own (zoomed) pixels
  const room = `${marginTop / (el.currentCSSZoom || zoom)}px`;
  if (css(el).display === "table-row") {
    // a row takes no margin: an empty row before it makes the space (on paper: the top margin)
    const gap = el.ownerDocument.createElement("tr");
    gap.dataset.mzGap = "";
    gap.setAttribute("aria-hidden", "true");
    const cell = el.ownerDocument.createElement("td");
    cell.colSpan = 100;
    gap.append(cell);
    gap.style.setProperty("--mz-top", room);
    el.before(gap);
    let height = 0;
    for (let i = 0; i < 3 && Math.abs(target - topOf(el)) > 0.5; i++) {
      height += (target - topOf(el)) / zoom;
      cell.style.height = `${Math.max(0, height)}px`;
    }
  } else {
    let margin = parseFloat(css(el).marginTop) || 0;
    el.dataset.pg = "1";
    // margins can collapse with the block before: again until it lands
    for (let i = 0; i < 4 && Math.abs(target - topOf(el)) > 0.5; i++) {
      margin += (target - topOf(el)) / zoom;
      el.style.setProperty("--mz-push", `${margin}px`);
    }
  }
  el.dataset.pg = "1";
  el.style.setProperty("--mz-top", el.previousElementSibling?.dataset.mzGap === "" ? "0px" : room);
  // on paper a margin at the top of a sheet stays: the ones that show through the block's top edge go too
  for (let e = el; ;) {
    const s = css(e);
    if (!["block", "list-item"].includes(s.display) || parseFloat(s.paddingTop) || parseFloat(s.borderTopWidth) || hasInline(e)) break;
    e = [...e.children].find((k) => shown(k) && !outOfFlow(css(k)));
    if (!e) break;
    e.dataset.mzTop = "";
  }
}

/**
 * Breaks a page into sheets.
 * @param {HTMLElement} root      the document's body
 * @param {Element[]} blocks      from blocksOf(), without the hidden ones
 * @param {object} o
 * @param {number} o.pageH        the sheet's height, with its margins
 * @param {number} o.marginTop
 * @param {number} o.marginBottom
 * @param {number} [o.zoom]       the content's CSS zoom
 * @param {(el: Element) => boolean} [o.forced]   starts a sheet even when it fits
 * @param {(el: Element) => boolean} [o.keep]     stays with the next block
 * @returns {{ pages: number, starts: Element[] }} how many sheets, and the block each one starts with
 */
export function layPages(root, blocks, { pageH, marginTop, marginBottom, zoom = 1, forced = () => false, keep = () => false }) {
  clearPages(root);
  const win = root.ownerDocument.defaultView;
  const period = pageH + GAP;
  const below = Math.max(marginBottom, SLACK);
  const room = pageH - marginTop - below;
  const topOf = (el) => el.getBoundingClientRect().top + win.scrollY;
  // a title stretched to the height of what's beside it ends where its text does
  const text = root.ownerDocument.createRange();
  const bottomOf = (el) => {
    const { bottom } = el.getBoundingClientRect();
    if (!el.childNodes.length || !el.parentElement || !isRow(css(el.parentElement))) return bottom + win.scrollY;
    text.selectNodeContents(el);
    return Math.min(bottom, text.getBoundingClientRect().bottom + (parseFloat(css(el).paddingBottom) || 0) * zoom) + win.scrollY;
  };
  const height = (el) => bottomOf(el) - topOf(el);

  // a block taller than a sheet is broken inside
  const units = [];
  const add = (u) => {
    if (!shown(u)) return;
    if (height(u) <= room) return units.push(u);
    const inside = u.tagName === "PRE" ? linesOf(u) : blocksOf(u, room);
    if (inside.length) inside.forEach(add);
    else units.push(u);
  };
  blocks.forEach(add);

  // what each block opens: the largest part of the page that must stay whole and fits on a sheet
  const at = new Map(units.map((u, i) => [u, i]));
  const wholes = new Map();
  for (const u of units) {
    for (let e = u.parentElement; e && e !== root; e = e.parentElement) {
      if (/avoid/.test(css(e).breakInside)) wholes.set(e, [...(wholes.get(e) || []), u]);
    }
  }
  const opens = new Map();
  for (const [e, list] of wholes) {
    if (height(e) > room || list.slice(1).some(forced)) continue;
    const now = opens.get(list[0]);
    if (!now || now.contains(e) === false) opens.set(list[0], e);
  }
  const wholeOf = (u) => opens.get(u) || u;
  const isHead = (u) => HEAD.test(u.tagName) || (u.childElementCount > 0 && !!u.querySelector("h1, h2, h3, h4, h5, h6"));
  /** How far down a block needs, with what must follow it on the same sheet. */
  const needs = (u, limit) => {
    const own = bottomOf(wholeOf(u));
    const next = units[at.get(u) + 1];
    if (!next || forced(next) || !(isHead(u) || keep(u)) || opens.has(u)) return own;
    const start = topOf(u);
    // beside it (another column) isn't after it
    if (topOf(next) < bottomOf(u) - 1) return own;
    for (const end of [needs(next, limit), bottomOf(next)]) if (end - start <= limit) return Math.max(own, end);
    return own;
  };

  const starts = [];
  let bottom = 0;
  let last = null;
  let prev = null;
  let placed = null; // the part that was placed whole: what's in it stays
  for (const u of units) {
    if (!(placed && placed.contains(u) && placed !== u)) {
      const whole = wholeOf(u);
      const el = startOf(whole, root);
      const top = topOf(el);
      const k = Math.max(0, Math.floor(top / period));
      const sheetTop = k * period + marginTop;
      const sheetEnd = k * period + pageH - below;
      const first = top <= sheetTop + 1;
      const end = needs(u, room);
      let target = null;
      if (k > 0 && top < sheetTop - 1) target = sheetTop; // left in the gap by a block that ran over
      else if (top >= sheetEnd - 1) target = sheetTop + period;
      else if (!first && (forced(u) || (end > sheetEnd + 0.5 && end - topOf(u) <= room))) target = sheetTop + period;
      if (target !== null) {
        // the space at the end of what closes here can run past the sheet: Chrome would take the last line along
        for (let e = prev; e && e !== root && !e.contains(el); e = e.parentElement) {
          if (e.getBoundingClientRect().bottom + win.scrollY > Math.floor(topOf(prev) / period) * period + pageH - below) e.dataset.mzEnd = "";
        }
        for (const x of rowOf(el)) push(x, target, topOf, zoom, marginTop);
      }
      placed = whole === u ? null : whole;
    }
    const k = Math.max(0, Math.floor((topOf(u) + 1) / period));
    starts[k] ||= u;
    prev = u;
    if (bottomOf(u) >= bottom) {
      bottom = bottomOf(u);
      last = u;
    }
  }
  // nothing after the last block: its containers' space would print an empty page
  for (let e = last; e && e !== root.parentElement; e = e.parentElement) e.dataset.mzEnd = "";
  return { pages: Math.max(1, Math.ceil((bottom - 1) / period), starts.length), starts };
}
