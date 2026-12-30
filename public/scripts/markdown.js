// ============================================================================
// MARKDOWN → SAFE HTML
// Small in-house CommonMark/GFM subset: headings, paragraphs, emphasis,
// strikethrough, inline/fenced code, links, autolinks, images, block quotes,
// nested ordered/unordered/task lists, tables, horizontal rules, and a
// whitelisted subset of inline HTML (img, a, br, b, i, em, strong, code, kbd,
// sub, sup, details, summary). Everything else is escaped. All URLs pass
// through safeUrl(). Pure string code — runs in Node for tests.
// ============================================================================

import { escapeHtml, safeUrl } from "./utils.js";
import { latexToMathml } from "./latex.js";

/**
 * @param {string} markdown
 * @param {{ baseUrl?: string, rawBaseUrl?: string, headingOffset?: number }} opts
 *   baseUrl     resolves relative links (e.g. https://github.com/u/r/blob/main/)
 *   rawBaseUrl  resolves relative images (e.g. https://raw.githubusercontent.com/u/r/main/)
 *   headingOffset shifts heading levels (1 → "# x" renders as <h2>)
 */
export function markdownToHtml(markdown, opts = {}) {
  const src = String(markdown || "").replace(/\r\n?/g, "\n").replace(/\t/g, "    ");
  return parseBlocks(stripReferences(src).split("\n"), contextOf(src, opts));
}

const contextOf = (src, opts) => ({
  baseUrl: opts.baseUrl || "",
  rawBaseUrl: opts.rawBaseUrl || opts.baseUrl || "",
  headingOffset: opts.headingOffset ?? 0,
  refs: collectReferences(src),
});

/**
 * The same HTML in pieces, each with the Markdown it came from, for the Write
 * view: a block nobody touched is saved exactly as it was written (see
 * edit/text-editor.js). Math carries its LaTeX, so it can be read back.
 * @returns {{ blocks: { html: string, md: string, gap: string }[], refs: string }}
 *   gap: what stood before the block; refs: the link definitions ([label]: url)
 */
export function markdownToBlocks(markdown) {
  const lines = String(markdown || "").replace(/\r\n?/g, "\n").split("\n"); // as typed, tabs too
  const isRef = (l) => REF_RE.test(l.replace(/\t/g, "    "));
  const raw = lines.filter((l) => !isRef(l));
  const src = lines.join("\n").replace(/\t/g, "    ");
  const marks = [];
  parseBlocks(raw.map((l) => l.replace(/\t/g, "    ")), { ...contextOf(src, {}), editable: true }, marks);
  const blocks = [];
  let end = 0;
  let open = 0; // inside <details>, whose parts are one block
  for (const { from, to, html } of marks) {
    if (open > 0) blocks.at(-1).html += `\n${html}`;
    else blocks.push({ html, from: end, start: from });
    blocks.at(-1).to = to;
    open += (html.match(/<details\b/g) || []).length - (html.match(/<\/details>/g) || []).length;
    end = to;
  }
  return {
    refs: lines.filter(isRef).join("\n"),
    blocks: blocks.map(({ html, from, start, to }) => {
      const gap = raw.slice(from, start).map((l) => `${l}\n`).join("");
      return { html, md: raw.slice(start, to).join("\n"), gap: from ? `\n${gap}` : gap };
    }),
  };
}

// ============================================================================
// REFERENCES  [label]: url "title"
// ============================================================================

const REF_RE = /^ {0,3}\[([^\]]+)\]:\s*<?(\S+?)>?(?:\s+["'(].*["')])?\s*$/;

function collectReferences(src) {
  const refs = {};
  for (const line of src.split("\n")) {
    const m = line.match(REF_RE);
    if (m) refs[m[1].toLowerCase()] = m[2];
  }
  return refs;
}

function stripReferences(src) {
  return src
    .split("\n")
    .filter((line) => !REF_RE.test(line))
    .join("\n");
}

// ============================================================================
// BLOCK PARSER
// ============================================================================

const RE = {
  fence: /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)?.*$/,
  heading: /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/,
  setextH1: /^ {0,3}=+\s*$/,
  setextH2: /^ {0,3}-+\s*$/,
  hr: /^ {0,3}([-*_])(\s*\1){2,}\s*$/,
  quote: /^ {0,3}>\s?(.*)$/,
  list: /^( *)([-*+]|\d{1,9}[.)])\s+(.*)$/,
  tableSep: /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/,
  blank: /^\s*$/,
  summary: /^\s*(<details\b[^>]*>)?\s*<summary\b[^>]*>(.*?)<\/summary>\s*$/i,
  htmlBlock: /^\s*<\/?(div|p|center|table|section|picture|h[1-6]|details|summary)\b[^>]*>\s*$/i,
};

/** marks: gets { from, to, html } for each block, when its place in the source matters. */
function parseBlocks(lines, ctx, marks = null) {
  const out = [];
  let i = 0;
  let from = 0;
  let seen = 0;
  const mark = () => {
    if (marks && out.length > seen) marks.push({ from, to: i, html: out.slice(seen).join("\n") });
    seen = out.length;
    from = i;
  };

  while (i < lines.length) {
    mark();
    const line = lines[i];

    if (RE.blank.test(line)) {
      i++;
      continue;
    }

    // Fenced code
    const fence = line.match(RE.fence);
    if (fence) {
      const marker = fence[1];
      const lang = (fence[2] || "").toLowerCase();
      const body = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(marker)) {
        body.push(lines[i]);
        i++;
      }
      i++; // closing fence
      if (lang === "math") {
        out.push(`<div class="math-block"${texAttr(body.join("\n"), ctx)}>${latexToMathml(body.join("\n"), { display: true })}</div>`);
        continue;
      }
      const cls = lang ? ` class="language-${escapeHtml(lang)}"` : "";
      out.push(`<pre><code${cls}>${escapeHtml(body.join("\n"))}</code></pre>`);
      continue;
    }

    // Indented code (4 spaces) — only when not inside a list context
    if (/^ {4,}\S/.test(line)) {
      const body = [];
      while (i < lines.length && (/^ {4,}/.test(lines[i]) || RE.blank.test(lines[i]))) {
        body.push(lines[i].replace(/^ {4}/, ""));
        i++;
      }
      out.push(`<pre><code>${escapeHtml(body.join("\n").replace(/\n+$/, ""))}</code></pre>`);
      continue;
    }

    // ATX heading
    const heading = line.match(RE.heading);
    if (heading) {
      out.push(renderHeading(heading[1].length, heading[2], ctx));
      i++;
      continue;
    }

    // Horizontal rule
    if (RE.hr.test(line)) {
      out.push("<hr>");
      i++;
      continue;
    }

    // Block quote
    if (RE.quote.test(line)) {
      const body = [];
      while (i < lines.length && !RE.blank.test(lines[i])) {
        const m = lines[i].match(RE.quote);
        body.push(m ? m[1] : lines[i]);
        i++;
      }
      out.push(`<blockquote>${parseBlocks(body, ctx)}</blockquote>`);
      continue;
    }

    // List
    if (RE.list.test(line)) {
      const result = parseList(lines, i, ctx);
      out.push(result.html);
      i = result.next;
      continue;
    }

    // Table
    if (line.includes("|") && i + 1 < lines.length && RE.tableSep.test(lines[i + 1])) {
      const result = parseTable(lines, i, ctx);
      out.push(result.html);
      i = result.next;
      continue;
    }

    // <summary>Title</summary>, straight inside its <details> (not in a paragraph, or it wouldn't open it)
    const summary = line.match(RE.summary);
    if (summary) {
      out.push(`${summary[1] ? "<details>" : ""}<summary>${renderInline(summary[2].trim(), ctx)}</summary>`);
      i++;
      continue;
    }

    // Standalone HTML block line (<p align="center">, </div>, …) → sanitize inline
    if (RE.htmlBlock.test(line)) {
      const html = sanitizeHtml(line.trim(), ctx);
      if (html) out.push(html);
      i++;
      continue;
    }

    // Paragraph (with setext heading detection)
    const para = [];
    while (
      i < lines.length &&
      !RE.blank.test(lines[i]) &&
      !RE.fence.test(lines[i]) &&
      !RE.heading.test(lines[i]) &&
      !RE.quote.test(lines[i]) &&
      !(para.length && RE.list.test(lines[i]) && !/^\s*\d{2,}/.test(lines[i])) &&
      !(para.length && RE.hr.test(lines[i]) && !RE.setextH2.test(lines[i]))
    ) {
      if (para.length && RE.setextH1.test(lines[i])) {
        out.push(renderHeading(1, para.join(" "), ctx));
        para.length = 0;
        i++;
        break;
      }
      if (para.length && RE.setextH2.test(lines[i])) {
        out.push(renderHeading(2, para.join(" "), ctx));
        para.length = 0;
        i++;
        break;
      }
      para.push(lines[i]);
      i++;
    }
    if (para.length) out.push(`<p>${renderInline(para.join("\n"), ctx)}</p>`);
  }
  mark();

  return out.join("\n");
}

/** In the Write view math is one piece (its LaTeX is edited in Markdown), and keeps its source. */
const texAttr = (tex, ctx) => (ctx.editable ? ` data-tex="${escapeHtml(tex)}" contenteditable="false"` : "");

function renderHeading(level, text, ctx) {
  const lvl = Math.min(6, Math.max(1, level + ctx.headingOffset));
  const plain = text.replace(/[`*_~[\]()!<>]/g, "");
  const id = plain
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-");
  return `<h${lvl} id="${escapeHtml(id)}">${renderInline(text, ctx)}</h${lvl}>`;
}

// ============================================================================
// LISTS (nested, ordered/unordered, task items)
// ============================================================================

function parseList(lines, start, ctx) {
  const first = lines[start].match(RE.list);
  const baseIndent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const startNum = ordered ? parseInt(first[2], 10) : 1;
  const items = [];
  let i = start;

  while (i < lines.length) {
    const line = lines[i];
    const m = line.match(RE.list);

    if (m && m[1].length === baseIndent && /\d/.test(m[2]) === ordered) {
      items.push([m[3]]);
      i++;
      continue;
    }

    if (RE.blank.test(line)) {
      // A blank line ends the list unless the next line continues it
      const next = lines[i + 1];
      if (next !== undefined && (indentOf(next) > baseIndent || (RE.list.test(next) && indentOf(next) === baseIndent))) {
        items[items.length - 1]?.push("");
        i++;
        continue;
      }
      break;
    }

    if (indentOf(line) > baseIndent && items.length) {
      items[items.length - 1].push(line.slice(Math.min(indentOf(line), baseIndent + 2)));
      i++;
      continue;
    }

    // Lazy continuation of the last item's paragraph
    if (!m && items.length && !RE.heading.test(line) && !RE.fence.test(line) && !RE.quote.test(line)) {
      items[items.length - 1].push(line);
      i++;
      continue;
    }
    break;
  }

  const tag = ordered ? "ol" : "ul";
  const startAttr = ordered && startNum !== 1 ? ` start="${startNum}"` : "";
  const lis = items.map((itemLines) => {
    let first = itemLines[0];
    let task = "";
    const taskMatch = first.match(/^\[([ xX])\]\s+(.*)$/);
    if (taskMatch) {
      task = `<input type="checkbox" disabled${taskMatch[1] !== " " ? " checked" : ""}> `;
      first = taskMatch[2];
    }
    const rest = itemLines.slice(1);
    const hasBlocks = rest.some((l) => RE.list.test(l) || RE.fence.test(l) || RE.blank.test(l));
    if (!rest.length) return `<li${task ? ' class="task"' : ""}>${task}${renderInline(first, ctx)}</li>`;
    if (!hasBlocks) {
      return `<li${task ? ' class="task"' : ""}>${task}${renderInline([first, ...rest].join("\n"), ctx)}</li>`;
    }
    // Inline first paragraph, nested blocks after
    const firstPara = [first];
    let k = 0;
    while (k < rest.length && !RE.blank.test(rest[k]) && !RE.list.test(rest[k]) && !RE.fence.test(rest[k])) {
      firstPara.push(rest[k]);
      k++;
    }
    return `<li${task ? ' class="task"' : ""}>${task}${renderInline(firstPara.join("\n"), ctx)}${parseBlocks(rest.slice(k), ctx)}</li>`;
  });

  return { html: `<${tag}${startAttr}>${lis.join("")}</${tag}>`, next: i };
}

function indentOf(line) {
  return line.match(/^ */)[0].length;
}

// ============================================================================
// TABLES (GFM)
// ============================================================================

function splitRow(row) {
  let r = row.trim();
  if (r.startsWith("|")) r = r.slice(1);
  if (r.endsWith("|") && !r.endsWith("\\|")) r = r.slice(0, -1);
  const cells = [];
  let cur = "";
  let inCode = false;
  for (let k = 0; k < r.length; k++) {
    const ch = r[k];
    if (ch === "`") inCode = !inCode;
    if (ch === "\\" && r[k + 1] === "|") {
      cur += "|";
      k++;
      continue;
    }
    if (ch === "|" && !inCode) {
      cells.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function parseTable(lines, start, ctx) {
  const header = splitRow(lines[start]);
  const aligns = splitRow(lines[start + 1]).map((c) => {
    const left = c.startsWith(":");
    const right = c.endsWith(":");
    return left && right ? "center" : right ? "right" : left ? "left" : "";
  });
  let i = start + 2;
  const rows = [];
  while (i < lines.length && lines[i].includes("|") && !RE.blank.test(lines[i])) {
    rows.push(splitRow(lines[i]));
    i++;
  }
  const cell = (tag, text, idx) => {
    const align = aligns[idx] ? ` style="text-align:${aligns[idx]}"` : "";
    return `<${tag}${align}>${renderInline(text || "", ctx)}</${tag}>`;
  };
  const thead = `<thead><tr>${header.map((c, k) => cell("th", c, k)).join("")}</tr></thead>`;
  const tbody = rows.length
    ? `<tbody>${rows.map((r) => `<tr>${header.map((_, k) => cell("td", r[k], k)).join("")}</tr>`).join("")}</tbody>`
    : "";
  return { html: `<div class="table-wrap"><table>${thead}${tbody}</table></div>`, next: i };
}

// ============================================================================
// INLINE
// ============================================================================

function resolveUrl(url, base, isImage) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  const isRelative = !/^[a-z][a-z0-9+.-]*:/i.test(raw) && !raw.startsWith("//");
  if (isRelative) {
    if (raw.startsWith("#")) return raw;
    if (!base) return /^[\w./~%-][\w./~%#?=&+-]*$/.test(raw) ? raw : "";
    try {
      return new URL(raw.replace(/^\//, ""), base).href;
    } catch {
      return "";
    }
  }
  return safeUrl(raw.startsWith("//") ? `https:${raw}` : raw, { allowDataImage: isImage });
}

function linkHtml(text, url, ctx) {
  const href = resolveUrl(url, ctx.baseUrl, false);
  if (!href) return text;
  const external = /^https?:/i.test(href);
  return `<a href="${escapeHtml(href)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ""}>${text}</a>`;
}

function imageHtml(alt, url, ctx) {
  const src = resolveUrl(url, ctx.rawBaseUrl, true);
  if (!src) return escapeHtml(alt);
  return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async">`;
}

export function renderInline(text, ctx = { baseUrl: "", rawBaseUrl: "", refs: {} }) {
  const tokens = [];
  const stash = (html) => `\u0000${tokens.push(html) - 1}\u0000`;
  let s = String(text);

  // Code spans
  s = s.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, __, code) => stash(`<code>${escapeHtml(code.trim())}</code>`));

  // Inline math $…$ (GitHub's rule: no space just inside the dollars, no digit after)
  s = s.replace(/(^|[^\\$])\$(?=[^\s$])((?:\\.|[^$\\\n])*?[^\s\\])\$(?![\d$])/g, (_, pre, tex) => pre + stash(ctx.editable ? `<span class="math-inline"${texAttr(tex, ctx)}>${latexToMathml(tex)}</span>` : latexToMathml(tex)));

  // Backslash escapes
  s = s.replace(/\\([\\`*_{}[\]()#+\-.!|~<>$])/g, (_, ch) => stash(escapeHtml(ch)));

  // Whitelisted inline HTML (before escaping); <https://…> and <me@…> are links, below
  s = s.replace(/<(?!https?:|[^\s@<>]+@)\/?[a-z][a-z0-9]*\b[^<>]*>/gi, (tag) => {
    const html = sanitizeTag(tag, ctx);
    return html === null ? tag : stash(html);
  });

  // Images ![alt](url "title") and reference images ![alt][ref]
  s = s.replace(/!\[([^\]]*)\]\(\s*<?((?:[^\s()<>]|\([^\s()<>]*\))+)>?(?:\s+["'][^"']*["'])?\s*\)/g, (_, alt, url) => stash(imageHtml(alt, url, ctx)));
  s = s.replace(/!\[([^\]]*)\]\[([^\]]*)\]/g, (m, alt, ref) => {
    const url = ctx.refs?.[(ref || alt).toLowerCase()];
    return url ? stash(imageHtml(alt, url, ctx)) : m;
  });

  // Links [text](url "title") and reference links [text][ref] / [text]
  s = s.replace(/\[((?:[^\[\]]|\u0000\d+\u0000)+)\]\(\s*<?((?:[^\s()<>]|\([^\s()<>]*\))*)>?(?:\s+["'][^"']*["'])?\s*\)/g, (_, label, url) =>
    stash(linkHtml(renderEmphasis(escapeHtml(label)), url, ctx)),
  );
  s = s.replace(/\[([^\]]+)\]\[([^\]]*)\]/g, (m, label, ref) => {
    const url = ctx.refs?.[(ref || label).toLowerCase()];
    return url ? stash(linkHtml(renderEmphasis(escapeHtml(label)), url, ctx)) : m;
  });

  // Autolinks <https://…> and bare URLs
  s = s.replace(/<(https?:\/\/[^\s>]+)>/g, (_, url) => stash(linkHtml(escapeHtml(url), url, ctx)));
  s = s.replace(/<([^\s@<>]+@[^\s@<>]+\.[a-z]{2,})>/gi, (_, email) => stash(linkHtml(escapeHtml(email), `mailto:${email}`, ctx)));
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g, (_, pre, url) => pre + stash(linkHtml(escapeHtml(url), url, ctx)));

  // Escape the rest, then emphasis + line breaks
  s = renderEmphasis(escapeHtml(s));
  s = s.replace(/( {2,}|\\)\n/g, "<br>").replace(/\n/g, " ");

  // Restore stashed tokens (may be nested)
  for (let pass = 0; pass < 3 && s.includes("\u0000"); pass++) {
    s = s.replace(/\u0000(\d+)\u0000/g, (_, n) => tokens[+n]);
  }
  return s;
}

function renderEmphasis(s) {
  return s
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "<strong>$2</strong>")
    .replace(/(^|[^\w*])\*(?=\S)([^*]*?\S)\*(?!\w)/g, "$1<em>$2</em>")
    .replace(/(^|[^\w_])_(?=\S)([^_]*?\S)_(?!\w)/g, "$1<em>$2</em>")
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, "<del>$1</del>");
}

// ============================================================================
// HTML SANITIZER (whitelist)
// ============================================================================

const ALLOWED_TAGS = new Set([
  "a", "img", "br", "b", "strong", "i", "em", "code", "kbd", "sub", "sup",
  "del", "s", "details", "summary", "p", "div", "span", "center", "picture", "source",
  "h1", "h2", "h3", "h4", "h5", "h6",
]);
const DROP_SILENTLY = new Set(["p", "div", "span", "center", "picture", "source", "h1", "h2", "h3", "h4", "h5", "h6"]);

function getAttr(tag, name) {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? m[1] ?? m[2] ?? m[3] ?? "" : null;
}

/** Returns sanitized HTML for one tag, "" to drop it, or null if not a tag we handle. */
function sanitizeTag(tag, ctx) {
  const m = tag.match(/^<(\/?)([a-z][a-z0-9]*)/i);
  if (!m) return null;
  const closing = m[1] === "/";
  const name = m[2].toLowerCase();
  if (!ALLOWED_TAGS.has(name)) return "";
  if (DROP_SILENTLY.has(name)) return "";

  if (name === "br") return "<br>";
  if (name === "img") {
    if (closing) return "";
    const src = getAttr(tag, "src");
    if (!src) return "";
    const alt = getAttr(tag, "alt") || "";
    const width = getAttr(tag, "width");
    const img = imageHtml(alt, src, ctx);
    return width && /^\d+%?$/.test(width) && img.startsWith("<img")
      ? img.replace("<img ", `<img width="${escapeHtml(width)}" `)
      : img;
  }
  if (name === "a") {
    if (closing) return "</a>";
    const href = resolveUrl(getAttr(tag, "href") || "", ctx.baseUrl, false);
    if (!href) return "<a>";
    const external = /^https?:/i.test(href);
    return `<a href="${escapeHtml(href)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ""}>`;
  }
  return closing ? `</${name}>` : `<${name}>`;
}

function sanitizeHtml(line, ctx) {
  return line.replace(/<\/?[a-z][a-z0-9]*\b[^<>]*>/gi, (tag) => sanitizeTag(tag, ctx) ?? "").trim();
}

// ============================================================================
// PLAIN TEXT (for excerpts / reading time)
// ============================================================================

export function markdownToText(markdown) {
  return String(markdown || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/[#>*_`~|-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ============================================================================
// HTML → MARKDOWN (the Write mode of the text editor, and paste cleaning)
// Must cover everything markdownToHtml makes, or editing would lose it:
// paragraphs, h1–h6, bold, italic, strike, links, images, inline and fenced
// code, nested and task lists (with blocks inside), quotes, tables, rules,
// breaks, details, kbd/sub/sup, and math that carries its LaTeX (data-tex).
// Anything else keeps only its text. Pure string code: runs in Node too.
// private/tests/html-to-markdown.test.mjs holds it to that.
// ============================================================================

const VOID_TAGS = new Set(["br", "hr", "img", "input", "meta", "link", "wbr", "col", "source"]);
const DROP_TAGS = new Set(["script", "style", "template", "noscript", "iframe", "object", "head", "title", "svg", "math"]);
const decodeEntities = (s) => s
  .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, "&");

/** A small tolerant HTML parser: [{ tag, attrs, kids } | string]. */
function parseHtmlTree(html) {
  const root = { tag: "#root", attrs: {}, kids: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*\/?>|[^<]+|</g;
  let m;
  while ((m = re.exec(String(html || "")))) {
    const tok = m[0];
    const top = stack[stack.length - 1];
    if (tok.startsWith("<!--")) continue;
    if (!m[1]) {
      top.kids.push(decodeEntities(tok));
      continue;
    }
    const tag = m[1].toLowerCase();
    if (tok.startsWith("</")) {
      const i = stack.map((n) => n.tag).lastIndexOf(tag);
      if (i > 0) stack.length = i;
      continue;
    }
    const attrs = {};
    for (const a of m[2].matchAll(/([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) attrs[a[1].toLowerCase()] = decodeEntities(a[2] ?? a[3] ?? a[4] ?? "");
    const node = { tag, attrs, kids: [] };
    top.kids.push(node);
    if (!VOID_TAGS.has(tag) && !tok.endsWith("/>")) stack.push(node);
  }
  return root;
}

/** Text that Markdown would read as something else gets a backslash. */
const mdEscape = (s) => s
  .replace(/[\\`*[\]]/g, "\\$&")
  .replace(/_/g, (c, i) => (/\w/.test(s[i - 1] || "") && /[A-Za-z0-9]/.test(s[i + 1] || "") && s[i - 1] !== "_" ? c : "\\_"))
  .replace(/~~/g, "\\~~")
  .replace(/<(?=\/?[a-z!])/gi, "\\<")
  .replace(/(^|[^\\$])\$(?=[^\s$](?:[^$\n]*[^\s])?\$(?![\d$]))/g, "$1\\$")
  .replace(/^(\s*)([#>+-]|#{2,6})(?=\s)/gm, "$1\\$2")
  .replace(/^(\s*\d+)([.)])(?=\s)/gm, "$1\\$2");
const textOf = (n) => (typeof n === "string" ? n : n.tag === "br" ? "\n" : n.kids.map(textOf).join(""));
const BLOCK = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "hr", "table", "section", "article", "header", "footer", "figure", "details"]);
const isTag = (n, ...tags) => typeof n !== "string" && tags.includes(n.tag);
const isBlock = (n) => typeof n !== "string" && BLOCK.has(n.tag);
const findTag = (n, tag) => (typeof n === "string" ? null : n.tag === tag ? n : n.kids.reduce((hit, k) => hit || findTag(k, tag), null));

function codeMd(t) {
  const ticks = "`".repeat(Math.max(0, ...(t.match(/`+/g) || []).map((x) => x.length)) + 1);
  const pad = t.startsWith("`") || t.endsWith("`") ? " " : "";
  return `${ticks}${pad}${t}${pad}${ticks}`;
}

function inlineMd(nodes) {
  let out = "";
  nodes.forEach((n, i) => {
    if (typeof n === "string") { out += mdEscape(n.replace(/\s+/g, " ")); return; }
    if (n.attrs["data-tex"] !== undefined) { out += `$${n.attrs["data-tex"]}$`; return; }
    if (DROP_TAGS.has(n.tag)) return;
    const inner = () => inlineMd(n.kids);
    const wrap = (mark, tag) => {
      const s = inner();
      const t = s.trim();
      if (!t) return s;
      // *a*b isn't italic in Markdown: inside a word, the HTML tag is
      const next = nodes[i + 1];
      const tight = mark === "*" && (/[\w*]$/.test(out) || /^\w/.test(typeof next === "string" ? next : next ? textOf(next) : ""));
      const [a, b] = tight ? [`<${tag}>`, `</${tag}>`] : [mark, mark];
      return s.slice(0, s.indexOf(t[0])) + a + t + b + s.slice(s.lastIndexOf(t.at(-1)) + 1);
    };
    switch (n.tag) {
      case "strong": case "b": out += wrap("**", "strong"); break;
      case "em": case "i": out += wrap("*", "em"); break;
      case "s": case "del": case "strike": out += wrap("~~", "s"); break;
      case "kbd": case "sub": case "sup": out += textOf(n).trim() ? `<${n.tag}>${inner()}</${n.tag}>` : ""; break;
      case "code": { const t = textOf(n); out += t.trim() ? codeMd(t) : t; break; }
      case "br": out += "  \n"; break;
      case "a": {
        const href = safeUrl(n.attrs.href || "") ? n.attrs.href.trim() : "";
        const label = inner().trim();
        if (href && textOf(n).trim() === href) {
          // an address on its own links itself, unless it would run into the text around it
          const next = nodes[i + 1];
          const after = next === undefined ? "" : typeof next === "string" ? next : textOf(next);
          const bare = /^https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]$/.test(href) && /(^|[\s(])$/.test(out) && /^($|[\s)]|[.,;:!?'"]($|\s))/.test(after);
          out += bare ? href : `<${href}>`;
        }
        else out += href ? `[${label || href}](${/[\s()]/.test(href) ? `<${href}>` : href})` : label;
        break;
      }
      case "img": {
        const src = safeUrl(n.attrs.src || "", { allowDataImage: true }) ? n.attrs.src.trim() : "";
        const alt = (n.attrs.alt || "").replace(/[[\]]/g, "");
        if (src && /^\d+%?$/.test(n.attrs.width || "")) out += `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" width="${n.attrs.width}">`;
        else if (src) out += `![${alt}](${src})`;
        break;
      }
      default: out += BLOCK.has(n.tag) ? `\n${blocksMd(n.kids).trim()}\n` : inner();
    }
  });
  return out;
}

/** One line of Markdown: what a table cell or a heading can hold. */
const lineMd = (nodes) => inlineMd(nodes).trim().replace(/\s*\n+\s*/g, " ");

function listMd(n) {
  const ordered = n.tag === "ol";
  let i = Number(n.attrs.start) || 1;
  const items = [];
  for (const li of n.kids) {
    if (typeof li === "string" && !li.trim()) continue;
    const kids = isTag(li, "li") ? li.kids : [li];
    // browsers put a list nested by Tab straight in its parent list
    if (isTag(li, "ul", "ol") && items.length) {
      items[items.length - 1] += `\n${indent(listMd(li))}`;
      continue;
    }
    const box = kids.find((k) => isTag(k, "input") && k.attrs.type === "checkbox");
    const task = box ? `[${box.attrs.checked !== undefined ? "x" : " "}] ` : "";
    let text = "";
    let run = [];
    const flush = () => {
      const t = inlineMd(run).trim();
      if (t) text += `${text ? "\n\n" : ""}${t}`;
      run = [];
    };
    for (const k of kids) {
      if (k === box) continue;
      if (!isBlock(k)) { run.push(k); continue; }
      flush();
      const t = blocksMd([k]);
      if (t) text += `${!text ? "" : isTag(k, "ul", "ol") ? "\n" : "\n\n"}${t}`;
    }
    flush();
    items.push(`${ordered ? `${i++}.` : "-"} ${task}${indent(text).trimStart()}`);
  }
  return items.join("\n");
}
const indent = (text) => text.split("\n").map((l) => (l ? `  ${l}` : l)).join("\n");

function tableMd(n) {
  const rows = [];
  const visit = (k) => {
    if (typeof k === "string") return;
    if (k.tag === "tr") rows.push(k.kids.filter((c) => isTag(c, "td", "th")));
    else if (k.tag !== "td" && k.tag !== "th") k.kids.forEach(visit);
  };
  n.kids.forEach(visit);
  const width = Math.max(0, ...rows.map((r) => r.length));
  if (!width) return "";
  // a break stays a break; everything else is one line, and a | is not a new cell
  const cell = (c) => (c ? inlineMd(c.kids).trim().replace(/ {2}\n/g, "<br>").replace(/\s*\n+\s*/g, " ").replace(/\|/g, "\\|") : "");
  const line = (cells) => `| ${cells.join(" | ")} |`;
  const fill = (r) => Array.from({ length: width }, (_, k) => cell(r[k]));
  const align = (c) => ({ left: ":---", center: ":---:", right: "---:" })[(c?.attrs.style || "").match(/text-align:\s*(\w+)/)?.[1] || c?.attrs.align] || "---";
  return [line(fill(rows[0])), line(Array.from({ length: width }, (_, k) => align(rows[0][k]))), ...rows.slice(1).map((r) => line(fill(r)))].join("\n");
}

function blocksMd(nodes) {
  const out = [];
  let run = [];
  const flush = () => {
    const s = inlineMd(run).replace(/[ \t]+\n/g, (m) => (m.startsWith("  ") ? "  \n" : "\n")).trim();
    if (s) out.push(s);
    run = [];
  };
  for (const n of nodes) {
    if (!isBlock(n)) { run.push(n); continue; }
    flush();
    const t = n.tag;
    if (n.attrs["data-tex"] !== undefined) out.push(`\`\`\`math\n${n.attrs["data-tex"]}\n\`\`\``);
    else if (/^h[1-6]$/.test(t)) out.push(textOf(n).trim() ? `${"#".repeat(Number(t[1]))} ${lineMd(n.kids)}` : "");
    else if (t === "ul" || t === "ol") out.push(listMd(n));
    else if (t === "table") out.push(tableMd(n));
    else if (t === "blockquote") out.push(blocksMd(n.kids).trim().split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n"));
    else if (t === "details") {
      const sum = n.kids.find((k) => isTag(k, "summary"));
      out.push(`<details>\n${sum ? `<summary>${lineMd(sum.kids)}</summary>\n` : ""}\n${blocksMd(n.kids.filter((k) => k !== sum))}\n\n</details>`);
    } else if (t === "pre") {
      const code = findTag(n, "code");
      const lang = ((code?.attrs.class || n.attrs["data-lang"] || "").match(/language-([\w+#.-]+)/) || [])[1] || n.attrs["data-lang"] || "";
      const body = textOf(code && n.kids.filter((k) => typeof k !== "string" || k.trim()).length === 1 ? code : n).replace(/\n$/, "");
      const fence = /^\s*```/m.test(body) ? "~~~" : "```";
      out.push(`${fence}${lang}\n${body}\n${fence}`);
    } else if (t === "hr") out.push("---");
    else out.push(blocksMd(n.kids).trim());
  }
  flush();
  return out.filter(Boolean).join("\n\n");
}

/** @param {string} html @returns {string} Markdown */
export function htmlToMarkdown(html) {
  return blocksMd(parseHtmlTree(html).kids).trim();
}
