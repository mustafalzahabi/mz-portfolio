// ============================================================================
// PAGINATE — shows a resume as separate printed sheets on screen. Sheets are
// Letter size (816 × 1056 px) with a gap between them. A block that would run
// over the bottom margin of a sheet is pushed to the top of the next one, as
// print does with break-inside: avoid (a heading stays with what follows it).
// Works on the editable page and inside the preview frame alike.
// ============================================================================

export const PAGE_H = 1056;
export const GAP = 24;
export const PERIOD = PAGE_H + GAP;

/**
 * @param {Element[]} units          blocks in document order
 * @param {(el: Element) => number} topOf   an element's top, in page pixels
 * @param {object} o
 * @param {number} [o.margin]         top and bottom margin of each sheet (or marginTop / marginBottom)
 * @param {number} [o.marginTop]
 * @param {number} [o.marginBottom]
 * @param {number} [o.pageH]          sheet height in px (Letter 1056, A4 1123, Legal 1344)
 * @param {(el: Element) => number} [o.heightOf]
 * @param {(el: Element) => boolean} [o.forced]  starts a new sheet even when it fits
 * @param {number} [o.zoom]           the content's CSS zoom: the push is set in its own pixels
 * @returns {number} how many sheets
 */
export function paginate(units, topOf, { margin = 0, marginTop = margin, marginBottom = margin, pageH = PAGE_H, heightOf = (el) => el.getBoundingClientRect().height, forced = () => false, zoom = 1 }) {
  const period = pageH + GAP;
  for (const u of units) {
    if (u.dataset.pg) {
      u.style.marginTop = "";
      delete u.dataset.pg;
    }
  }
  const room = pageH - marginTop - marginBottom;
  let bottom = 0;
  for (const u of units) {
    if (!u.isConnected || !u.getClientRects().length) continue;
    // margins can collapse with the block before: push again until it lands
    for (let tries = 0; tries < 3; tries++) {
      const top = topOf(u);
      const k = Math.floor(top / period);
      const sheetTop = k * period + marginTop;
      const sheetEnd = k * period + pageH - marginBottom;
      const h = heightOf(u);
      const inGap = top >= sheetEnd; // in the bottom margin or the gap
      const crosses = top + h > sheetEnd && top > sheetTop + 1 && h <= room;
      const breaks = forced(u) && top > sheetTop + 1;
      if (!inGap && !crosses && !breaks) break;
      const next = (k + 1) * period + marginTop;
      const cur = parseFloat(getComputedStyle(u).marginTop) || 0;
      u.style.marginTop = `${cur + (next - top) / zoom}px`;
      u.dataset.pg = "1";
    }
    bottom = Math.max(bottom, topOf(u) + heightOf(u));
  }
  return Math.max(1, Math.ceil((bottom + marginBottom) / period));
}

/** The leaf blocks of a themed resume (headings keep with what follows). */
export function themeUnits(doc) {
  const sel = "h1, h2, h3, h4, h5, h6, p, li, tr, img, figure, blockquote, pre, dt, dd";
  return [...doc.body.querySelectorAll(sel)].filter((el) => !el.parentElement.closest("li, p, blockquote, pre, figure, tr, dd"));
}

/** A heading's height counts the block after it, so it never ends a sheet alone. */
export function withNext(el) {
  const r = el.getBoundingClientRect();
  if (!/^H[1-6]$/.test(el.tagName) && !el.matches(".ed-doc-h2")) return r.height;
  const next = el.nextElementSibling;
  return next ? Math.max(r.height, next.getBoundingClientRect().bottom - r.top) : r.height;
}
