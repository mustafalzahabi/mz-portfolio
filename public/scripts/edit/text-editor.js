// ============================================================================
// TEXT EDITOR — one text, typed three ways in the same place: Write (with
// formatting, as it shows), Markdown, and (for tabs) HTML. No boxes: each view
// grows with its text. Used by the post window and by custom tabs, which are
// edited right on the portfolio. Stored as Markdown; HTML typed in the HTML
// view is kept exactly as written until the text is changed in another view.
// Write reads back only the blocks that changed: the rest is saved exactly as
// it was written, so opening and touching a post never rewrites it.
//
//   const te = createTextEditor({ body, allowHtml: true, onChange: () => save(te.content()) });
//   page.append(...te.els);
//   rbGroup("Text", te.btn("bold", "Bold", "bold"), ...)
// ============================================================================

import { h, toast, escapeHtml } from "../utils.js";
import { markdownToHtml, markdownToBlocks, htmlToMarkdown } from "../markdown.js";
import { uploadImage } from "./core.js";
import { rbButton } from "./ribbon.js";
import { shortcutFor, labelKeys } from "./shortcuts.js";
import { editPopover } from "./popover.js";
import { whileTyping } from "./inline.js";

/**
 * @param {object} o
 * @param {string} [o.body]           the text, as Markdown
 * @param {string|null} [o.html]      the HTML to keep as typed (an HTML tab), or null
 * @param {boolean} [o.allowHtml]     offer the HTML view
 * @param {"write"|"markdown"|"html"} [o.view]
 * @param {string} [o.label]          the text's name for screen readers
 * @param {() => string} [o.kind]     where uploaded pictures go
 * @param {() => void} [o.onChange]   after every change to the text
 * @param {() => void} [o.onEdit]     while typing (headings may have changed)
 * @param {() => Element} [o.scroller] what scrolls the text
 */
export function createTextEditor({ body = "", html = null, allowHtml = false, view = "write", label = "Text", kind = () => "post", onChange = () => {}, onEdit = () => {}, scroller = () => document.scrollingElement }) {
  let text = body;
  const surface = h("div.prose.ed-post-surface", { contenteditable: "true", role: "textbox", "aria-multiline": "true", "aria-label": label, spellcheck: "true", dataset: { ph: "Start writing…" } });
  const mdArea = h("textarea.ed-post-md", { spellcheck: "true", "aria-label": `${label} (Markdown)`, hidden: true, rows: 1, placeholder: "Write in Markdown: # Heading, **bold**, _italic_, - a list, [a link](https://…)" });
  const htmlArea = h("textarea.ed-post-md.ed-post-html", { spellcheck: "false", autocapitalize: "off", "aria-label": `${label} (HTML)`, hidden: true, rows: 1, placeholder: "Write HTML, with <style> and <script> if you like: it runs as a page in the tab.\n\n<h2>Hello</h2>\n<p>…</p>" });
  const grow = (a) => { a.style.height = "auto"; a.style.height = `${a.scrollHeight}px`; };
  let mode = "write";
  let htmlSource = html; // the HTML as typed
  let htmlBase = html === null ? null : text; // the text it showed as, to tell if it changed since
  const htmlKept = () => htmlSource !== null && text === htmlBase;
  const prettyHtml = (x) => x.replace(/></g, ">\n<").replace(/\n<\/(li|a|strong|em|code|s)>/g, "</$1>");

  const changed = () => { onEdit(); onChange(); };
  let drawn = { html: "", text: "", refs: "", blocks: [], byHtml: new Map() }; // what Write shows, and its source
  const drawSurface = () => {
    const { blocks, refs } = markdownToBlocks(text);
    surface.innerHTML = blocks.map((b) => b.html).join("\n");
    surface.classList.toggle("is-empty", !text.trim());
    const byHtml = new Map();
    blocks.forEach((b, i) => {
      const t = document.createElement("template");
      t.innerHTML = b.html;
      const key = t.content.childNodes.length === 1 && t.content.firstElementChild?.outerHTML;
      if (key) byHtml.set(key, [...(byHtml.get(key) || []), i]);
    });
    drawn = { html: surface.innerHTML, text, refs, blocks, byHtml };
  };
  /** The Write view as Markdown: untouched blocks as they were written, the others converted. */
  function readSurface() {
    if (surface.innerHTML === drawn.html) return drawn.text;
    const left = new Map([...drawn.byHtml].map(([k, v]) => [k, [...v]]));
    let out = "";
    let last = -1; // the block before, when it's an untouched one
    let run = ""; // text and inline elements typed outside any block
    const add = (md, gap) => { if (md.trim()) out += out ? gap + md : md; };
    const flush = () => {
      if (run.trim()) { add(htmlToMarkdown(run), "\n\n"); last = -1; }
      run = "";
    };
    for (const node of surface.childNodes) {
      const html = node.outerHTML ?? escapeHtml(node.data || "");
      const same = left.get(html);
      if (same?.length) {
        flush();
        const i = same.includes(last + 1) ? same.splice(same.indexOf(last + 1), 1)[0] : same.shift();
        const { md, gap } = drawn.blocks[i];
        add(md, i && i === last + 1 ? gap : "\n\n");
        last = i;
      } else if (node.nodeType === 1 && getComputedStyle(node).display !== "inline") {
        flush();
        add(htmlToMarkdown(html), "\n\n");
        last = -1;
      } else run += html;
    }
    flush();
    return drawn.refs && out ? `${out.trimEnd()}\n\n${drawn.refs}` : out;
  }
  let timer = null;
  /** Reads the Write view back into the text. */
  const fromSurface = () => {
    clearTimeout(timer);
    if (mode !== "write") return;
    const md = readSurface();
    surface.classList.toggle("is-empty", !surface.textContent.trim() && !surface.querySelector("img, hr, table"));
    if (md === text) return;
    text = md;
    onChange();
  };
  surface.addEventListener("input", () => {
    onEdit();
    clearTimeout(timer);
    timer = setTimeout(fromSurface, 250);
  });
  surface.addEventListener("blur", fromSurface);
  whileTyping(surface, fromSurface);
  // pasted pages come in clean: only what Markdown can hold
  surface.addEventListener("paste", (e) => {
    const pasted = e.clipboardData?.getData("text/html");
    e.preventDefault();
    if (pasted) document.execCommand("insertHTML", false, markdownToHtml(htmlToMarkdown(pasted)));
    else document.execCommand("insertText", false, e.clipboardData?.getData("text/plain") || "");
  });
  surface.addEventListener("click", (e) => e.target.closest("a") && e.preventDefault());
  mdArea.addEventListener("input", () => {
    grow(mdArea);
    text = mdArea.value;
    changed();
  });
  htmlArea.addEventListener("input", () => {
    grow(htmlArea);
    htmlSource = htmlArea.value;
    text = htmlToMarkdown(htmlSource);
    htmlBase = text;
    changed();
  });

  /** Shows the text as Write, Markdown or HTML. */
  function setView(v, { focus = true, quiet = false, read = true } = {}) {
    if (v === "html" && !allowHtml) v = "write";
    // what's typed in Write is read back first (not when the text was just given)
    if (mode === "write" && read) fromSurface();
    mode = v;
    surface.hidden = v !== "write";
    mdArea.hidden = v !== "markdown";
    htmlArea.hidden = v !== "html";
    if (v === "write") drawSurface();
    if (v === "markdown") {
      mdArea.value = text;
      requestAnimationFrame(() => grow(mdArea));
    }
    if (v === "html") {
      htmlArea.value = htmlKept() ? htmlSource : prettyHtml(markdownToHtml(text));
      requestAnimationFrame(() => grow(htmlArea));
    }
    if (focus) area().focus();
    if (!quiet) onEdit();
  }
  const area = () => (mode === "html" ? htmlArea : mode === "markdown" ? mdArea : surface);

  // ---------- formatting, on whichever view is showing ----------
  const sel = () => getSelection();
  let saved = null;
  const keep = () => {
    const s = sel();
    saved = s.rangeCount && surface.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null;
  };
  const restore = () => {
    surface.focus({ preventScroll: true });
    if (saved) {
      sel().removeAllRanges();
      sel().addRange(saved);
    }
  };
  const exec = (cmd, arg = null) => {
    surface.focus({ preventScroll: true });
    document.execCommand(cmd, false, arg);
    fromSurface();
    onEdit();
  };
  const inBlock = (tag) => {
    for (let n = sel().anchorNode; n && n !== surface; n = n.parentNode) if (n.nodeName?.toLowerCase() === tag) return true;
    return false;
  };
  const block = (tag) => exec("formatBlock", inBlock(tag) ? "p" : tag);
  const textView = () => (mode === "html" ? htmlArea : mdArea);
  const md = (before, after = "", fallback = "") => {
    const a2 = textView();
    const { selectionStart: a, selectionEnd: b, value: v } = a2;
    const inner = v.slice(a, b) || fallback;
    a2.value = v.slice(0, a) + before + inner + after + v.slice(b);
    a2.focus();
    a2.setSelectionRange(a + before.length, a + before.length + inner.length);
    a2.dispatchEvent(new Event("input"));
  };
  const linePrefix = (prefix) => {
    const a2 = textView();
    const a = a2.value.lastIndexOf("\n", a2.selectionStart - 1) + 1;
    a2.setSelectionRange(a, a);
    md(prefix);
  };
  // the HTML view gets tags; Markdown its marks; Write formats directly
  const run = (writeFn, mdFn, htmlFn = mdFn) => () => (mode === "html" ? htmlFn() : mode === "markdown" ? mdFn() : writeFn());
  const tag = (t, fallback) => () => md(`<${t}>`, `</${t}>`, fallback);
  const C = {
    undo: () => (mode !== "write" ? (textView().focus(), document.execCommand("undo")) : exec("undo")),
    redo: () => (mode !== "write" ? (textView().focus(), document.execCommand("redo")) : exec("redo")),
    bold: run(() => exec("bold"), () => md("**", "**", "bold"), tag("strong", "bold")),
    italic: run(() => exec("italic"), () => md("*", "*", "italic"), tag("em", "italic")),
    strike: run(() => exec("strikeThrough"), () => md("~~", "~~", "text"), tag("s", "text")),
    code: run(() => exec("insertHTML", `<code>${escapeHtml(sel().toString() || "code")}</code>&#8203;`), () => md("`", "`", "code"), tag("code", "code")),
    heading: run(() => block("h2"), () => linePrefix("## "), tag("h2", "Heading")),
    subheading: run(() => block("h3"), () => linePrefix("### "), tag("h3", "Subheading")),
    normal: run(() => exec("formatBlock", "p"), () => unprefix(), () => {}),
    list: run(() => exec("insertUnorderedList"), () => linePrefix("- "), () => md("<ul>\n  <li>", "</li>\n</ul>", "item")),
    ordered: run(() => exec("insertOrderedList"), () => linePrefix("1. "), () => md("<ol>\n  <li>", "</li>\n</ol>", "item")),
    quote: run(() => block("blockquote"), () => linePrefix("> "), tag("blockquote", "quote")),
    codeBlock: run(() => block("pre"), () => md("\n```\n", "\n```\n", "code"), () => md("<pre><code>", "</code></pre>", "code")),
    divider: run(() => exec("insertHorizontalRule"), () => md("\n\n---\n\n"), () => md("\n<hr>\n")),
  };
  /** Markdown's Normal text: the line loses its heading, list or quote mark. */
  function unprefix() {
    const a2 = textView();
    const at = a2.value.lastIndexOf("\n", a2.selectionStart - 1) + 1;
    const m = a2.value.slice(at).match(/^(#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s?)/);
    if (!m) return;
    a2.setSelectionRange(at, at + m[0].length);
    document.execCommand("delete");
    a2.dispatchEvent(new Event("input"));
  }

  // Markdown as you type, in Write: "## " a heading, "- " a list, "> " a quote, ``` a code block
  const STARTERS = {
    "#": () => exec("formatBlock", "h1"), "##": () => exec("formatBlock", "h2"), "###": () => exec("formatBlock", "h3"),
    "-": () => exec("insertUnorderedList"), "*": () => exec("insertUnorderedList"), "1.": () => exec("insertOrderedList"),
    ">": () => exec("formatBlock", "blockquote"),
  };
  surface.addEventListener("beforeinput", (e) => {
    if (e.inputType !== "insertText" || (e.data !== " " && e.data !== "`")) return;
    const s2 = sel();
    if (!s2.rangeCount || !s2.isCollapsed) return;
    let blockEl = s2.anchorNode;
    while (blockEl && blockEl.parentNode !== surface && blockEl !== surface) blockEl = blockEl.parentNode;
    if (!blockEl || blockEl.closest?.("li, pre, h1, h2, h3, h4, blockquote") || (blockEl.nodeType === 1 && blockEl.matches("ul, ol, pre, blockquote, h1, h2, h3, h4"))) return;
    const r = document.createRange();
    r.setStart(blockEl === surface ? surface : blockEl, 0);
    r.setEnd(s2.anchorNode, s2.anchorOffset);
    const typed = r.toString();
    const go = e.data === " " ? STARTERS[typed] : typed === "``" ? () => block("pre") : null;
    if (!go) return;
    e.preventDefault();
    s2.removeAllRanges();
    s2.addRange(r);
    document.execCommand("delete");
    go();
  });

  const clip = {
    cut: () => document.execCommand("cut"),
    copy: () => document.execCommand("copy"),
    paste: async () => {
      try {
        const t = await navigator.clipboard.readText();
        if (mode !== "write") md(t);
        else exec("insertText", t);
      } catch {
        toast("Your browser keeps the clipboard private here: press Ctrl+V (⌘V) to paste.");
      }
    },
  };
  // link and picture: a small box beside the button asks for the address
  function ask(anchor, what, onDone, { upload = false } = {}) {
    keep();
    const url = h("input.input", { type: "url", inputmode: "url", placeholder: "https://…", "aria-label": `${what} address` });
    const alt = h("input.input", { type: "text", placeholder: upload ? "Description (for screen readers)" : "Text to show (optional)", "aria-label": upload ? "Image description" : "Link text" });
    const file = upload ? h("input", { type: "file", accept: "image/*", hidden: true, onchange: async () => {
      const f = file.files?.[0];
      if (!f) return;
      pop.close();
      const src = await uploadImage(kind(), f).catch((e) => toast(e.message, "error"));
      if (src) onDone(src, alt.value.trim());
    } }) : null;
    let done = false;
    const finish = () => {
      if (done || !/^https:\/\//i.test(url.value.trim())) return;
      done = true;
      onDone(url.value.trim(), alt.value.trim());
    };
    const pop = editPopover(anchor, { title: what, fields: [url, alt, file], actions: upload ? [{ label: "Upload a picture", icon: "upload", onclick: () => file.click() }] : [] });
    pop.box.addEventListener("keydown", (e) => e.key === "Enter" && finish(), true);
    url.addEventListener("change", finish);
  }
  const linkBtn = rbButton("link", "Link", () => ask(linkBtn, "Link", (href, txt) => {
    if (mode === "html") return md(`<a href="${escapeHtml(href)}">`, "</a>", txt || "link text");
    if (mode === "markdown") return md("[", `](${href})`, txt || "link text");
    restore();
    if (sel().isCollapsed || txt) exec("insertHTML", `<a href="${escapeHtml(href)}">${escapeHtml(txt || sel().toString() || href)}</a>`);
    else exec("createLink", href);
  }));
  const imageBtn = rbButton("image", "Picture", () => ask(imageBtn, "Picture", (src, alt) => {
    if (mode === "html") return md(`<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}">`);
    if (mode === "markdown") return md(`![${alt.replace(/[[\]]/g, "")}](${src})`);
    restore();
    exec("insertHTML", `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}">`);
  }, { upload: true }), { big: true });

  // ---------- keys: the text and paragraph shortcuts (shortcuts.js), in every view ----------
  const KEYS = ["bold", "italic", "strike", "code", "link", "heading", "subheading", "normal", "ordered", "list", "quote", "codeBlock"];
  const onKey = (e) => {
    const id = shortcutFor(e, KEYS);
    if (!id) return;
    e.preventDefault();
    if (id === "link") linkBtn.click();
    else C[id]();
  };
  [surface, mdArea, htmlArea].forEach((x) => x.addEventListener("keydown", onKey));
  labelKeys(linkBtn, "link", "Link");

  // ---------- headings: for the Sections pane ----------
  function headings() {
    if (mode === "html") {
      const out = [];
      const re = /<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/gi;
      for (let m; (m = re.exec(htmlArea.value));) out.push({ level: Number(m[1]), text: m[2].replace(/<[^>]+>/g, "").trim(), at: m.index });
      return out.filter((x) => x.text);
    }
    if (mode === "markdown") {
      let inCode = false;
      return mdArea.value.split("\n").map((line, i) => {
        if (/^\s*```/.test(line)) inCode = !inCode;
        const m = !inCode && line.match(/^(#{1,4})\s+(.+?)\s*#*\s*$/);
        return m ? { level: m[1].length, text: m[2].replace(/[*_`]/g, ""), line: i } : null;
      }).filter(Boolean);
    }
    return [...surface.querySelectorAll("h1, h2, h3, h4")].map((el) => ({ level: Number(el.tagName[1]), text: el.textContent.trim(), el })).filter((x) => x.text);
  }
  function goToHeading(x) {
    const box = scroller();
    const view = box === document.scrollingElement ? innerHeight : box.clientHeight;
    if (x.el) {
      x.el.scrollIntoView({ behavior: "smooth", block: "center" });
      const r = document.createRange();
      r.selectNodeContents(x.el);
      r.collapse(false);
      sel().removeAllRanges();
      sel().addRange(r);
      surface.focus({ preventScroll: true });
      return;
    }
    const a2 = x.at !== undefined ? htmlArea : mdArea;
    const lines = a2.value.split("\n");
    const line = x.at !== undefined ? a2.value.slice(0, x.at).split("\n").length - 1 : x.line;
    const at = lines.slice(0, line).reduce((n, l) => n + l.length + 1, 0);
    a2.focus({ preventScroll: true });
    a2.setSelectionRange(at, at + lines[line].length);
    const lh = parseFloat(getComputedStyle(a2).lineHeight) || 24;
    box.scrollTop = a2.getBoundingClientRect().top - (box === document.scrollingElement ? 0 : box.getBoundingClientRect().top) + box.scrollTop + line * lh - view / 3;
  }

  setView(view, { focus: false, quiet: true, read: false });

  return {
    surface,
    mdArea,
    htmlArea,
    els: [surface, mdArea, htmlArea],
    get view() { return mode; },
    setView,
    /** The text as Markdown (what's typed in Write is read first). */
    get body() { fromSurface(); return text; },
    set body(v) { text = v; htmlSource = null; htmlBase = null; setView(mode, { focus: false, quiet: true, read: false }); },
    /** What to store: HTML while it's typed as HTML (or kept as typed), else Markdown. */
    content() {
      fromSurface();
      if (mode === "html") return { type: "html", content: htmlArea.value };
      if (htmlKept()) return { type: "html", content: htmlSource };
      return { type: "markdown", content: text };
    },
    isEmpty: () => !(mode === "html" ? htmlArea.value : mode === "markdown" ? mdArea.value : surface.textContent + (surface.querySelector("img, hr") ? "x" : "")).trim(),
    focus: () => area().focus(),
    contains: (node) => [surface, mdArea, htmlArea].some((x) => x === node || x.contains(node)),
    hide(on) {
      surface.hidden = on || mode !== "write";
      mdArea.hidden = on || mode !== "markdown";
      htmlArea.hidden = on || mode !== "html";
    },
    flush: fromSurface,
    C,
    clip,
    linkBtn,
    imageBtn,
    /** A ribbon button for one of the commands. */
    btn: (icon, lbl, key, opts = {}) => rbButton(icon, lbl, C[key], { keys: KEYS.includes(key) || key === "undo" || key === "redo" ? key : "", ...opts }),
    headings,
    goToHeading,
  };
}
