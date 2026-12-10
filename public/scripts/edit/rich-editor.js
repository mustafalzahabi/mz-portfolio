// ============================================================================
// RICH EDITOR — one editor for written content (custom tabs, blog posts):
// a Word-style ribbon over a surface you can write on directly (Write) or as
// Markdown text (Markdown). Both keep the same Markdown underneath, which is
// what gets saved. Callers can add more modes (the tab editor adds HTML and
// Web address) and more ribbon tabs.
// ============================================================================

import { h, svgIcon, escapeHtml } from "../utils.js";
import { ICONS } from "../icons.js";
import { markdownToHtml, htmlToMarkdown } from "../markdown.js";
import { applyMarkdown } from "../editor-core.js";
import { createRibbon, rbButton, rbGroup, remember } from "./ribbon.js";
import { editPopover } from "./popover.js";

const WRITE_MODES = ["write", "markdown"];

/**
 * @param {object} o
 * @param {string} o.value                 Markdown
 * @param {(md: string) => void} o.onInput
 * @param {string} [o.label]
 * @param {string} [o.mode]                "write" | "markdown" | a key from extraModes
 * @param {Array<{key,label,icon,pane:Element,title?}>} [o.extraModes]
 * @param {(key: string) => void} [o.onMode]
 * @param {Array<[string, string, Node[]]>} [o.extraTabs]   more ribbon tabs
 * @param {(file: File) => Promise<string>} [o.uploadImage] returns the image's address
 * @param {string} [o.id]
 * @param {string} [o.storageKey]
 */
export function richEditor({ value = "", onInput = () => {}, label = "Content", mode: startMode, extraModes = [], onMode = () => {}, extraTabs = [], uploadImage = null, id = "rich", storageKey = "mz-rich" } = {}) {
  let md = value;
  // the Write / Markdown preference is remembered; other modes come from the content
  const preferred = remember(`${storageKey}-mode`);
  let mode = startMode || (WRITE_MODES.includes(preferred) ? preferred : "write");
  if (![...WRITE_MODES, ...extraModes.map((m) => m.key)].includes(mode)) mode = "write";

  // ---------- the two surfaces ----------
  const surface = h("div.prose.ed-rich-surface", { contenteditable: "true", role: "textbox", "aria-multiline": "true", "aria-label": `${label} (rich text)`, spellcheck: "true", dataset: { placeholder: "Start writing…" } });
  const textarea = h("textarea.input.ed-rich-md", { spellcheck: "true", "aria-label": `${label} (Markdown)`, placeholder: "Write in Markdown…" });
  const drawSurface = () => {
    surface.innerHTML = md.trim() ? markdownToHtml(md) : "";
    surface.querySelectorAll("pre code").forEach((c) => c.removeAttribute("data-highlighted"));
    surface.classList.toggle("is-empty", !md.trim());
  };
  let timer = null;
  const fromSurface = () => {
    md = htmlToMarkdown(surface.innerHTML);
    surface.classList.toggle("is-empty", !surface.textContent.trim() && !surface.querySelector("img, hr"));
    onInput(md);
  };
  surface.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(fromSurface, 250);
  });
  surface.addEventListener("blur", () => {
    clearTimeout(timer);
    fromSurface();
  });
  textarea.addEventListener("input", () => {
    md = textarea.value;
    onInput(md);
  });
  // pasted rich text comes in clean: only what Markdown can hold
  surface.addEventListener("paste", (e) => {
    const html = e.clipboardData?.getData("text/html");
    const text = e.clipboardData?.getData("text/plain") || "";
    e.preventDefault();
    if (html) document.execCommand("insertHTML", false, markdownToHtml(htmlToMarkdown(html)));
    else document.execCommand("insertText", false, text);
  });
  // links inside the surface don't navigate while writing
  surface.addEventListener("click", (e) => e.target.closest("a") && e.preventDefault());

  // ---------- commands, for whichever surface is showing ----------
  const inWrite = () => mode === "write";
  const sel = () => getSelection();
  let saved = null;
  const keepSelection = () => {
    const s = sel();
    saved = s.rangeCount && surface.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null;
  };
  const restoreSelection = () => {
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
  };
  const blockIs = (tag) => {
    let n = sel().anchorNode;
    while (n && n !== surface) {
      if (n.nodeName?.toLowerCase() === tag) return true;
      n = n.parentNode;
    }
    return false;
  };
  const toggleBlock = (tag) => exec("formatBlock", blockIs(tag) ? "p" : tag);
  const mdRun = (action) => {
    const r = applyMarkdown(textarea.value, textarea.selectionStart, textarea.selectionEnd, action);
    textarea.value = r.text;
    textarea.focus();
    textarea.setSelectionRange(r.start, r.end);
    textarea.dispatchEvent(new Event("input"));
  };
  const mdInsert = (before, after = "", fallback = "") => {
    const { selectionStart: a, selectionEnd: b, value: v } = textarea;
    const inner = v.slice(a, b) || fallback;
    textarea.value = v.slice(0, a) + before + inner + after + v.slice(b);
    textarea.focus();
    textarea.setSelectionRange(a + before.length, a + before.length + inner.length);
    textarea.dispatchEvent(new Event("input"));
  };
  const COMMANDS = {
    bold: () => (inWrite() ? exec("bold") : mdRun("bold")),
    italic: () => (inWrite() ? exec("italic") : mdRun("italic")),
    strike: () => (inWrite() ? exec("strikeThrough") : mdInsert("~~", "~~", "text")),
    code: () => {
      if (!inWrite()) return mdRun("code");
      const t = sel().toString() || "code";
      exec("insertHTML", `<code>${escapeHtml(t)}</code>&#8203;`);
    },
    heading: () => (inWrite() ? toggleBlock("h2") : mdRun("heading")),
    subheading: () => (inWrite() ? toggleBlock("h3") : mdInsert("### ", "", "")),
    list: () => (inWrite() ? exec("insertUnorderedList") : mdRun("list")),
    ordered: () => (inWrite() ? exec("insertOrderedList") : mdRun("ordered")),
    quote: () => (inWrite() ? toggleBlock("blockquote") : mdRun("quote")),
    codeBlock: () => (inWrite() ? toggleBlock("pre") : mdInsert("\n```\n", "\n```\n", "code")),
    divider: () => (inWrite() ? exec("insertHorizontalRule") : mdInsert("\n\n---\n\n")),
    undo: () => (inWrite() ? exec("undo") : (textarea.focus(), document.execCommand("undo"))),
    redo: () => (inWrite() ? exec("redo") : (textarea.focus(), document.execCommand("redo"))),
  };
  // link and image ask for an address in a small box next to the button
  function askAddress(anchor, title, { upload = false, onDone }) {
    keepSelection();
    const input = h("input.input", { type: "url", inputmode: "url", placeholder: "https://…", "aria-label": `${title} address` });
    const text = h("input.input", { type: "text", placeholder: upload ? "Description (for screen readers)" : "Text to show (optional)", "aria-label": upload ? "Image description" : "Link text" });
    const file = upload && uploadImage ? h("input", { type: "file", accept: "image/*", hidden: true, onchange: async () => {
      const f = file.files?.[0];
      if (!f) return;
      pop.close();
      const src = await uploadImage(f);
      if (src) onDone(src, text.value.trim());
    } }) : null;
    let doneOnce = false;
    const finish = () => {
      if (doneOnce) return;
      doneOnce = true;
      const v = input.value.trim();
      if (/^https:\/\//i.test(v)) onDone(v, text.value.trim());
    };
    input.addEventListener("blur", () => setTimeout(() => !document.querySelector(".ed-pop")?.contains(document.activeElement) && finish()));
    const pop = editPopover(anchor, {
      title,
      fields: [input, text, file],
      actions: file ? [{ label: "Upload a picture", icon: "upload", onclick: () => file.click() }] : [],
    });
    pop.box.addEventListener("keydown", (e) => e.key === "Enter" && finish(), true);
  }
  const linkBtn = rbButton("link", "Link", () => askAddress(linkBtn, "Link", {
    onDone: (href, label) => {
      if (inWrite()) {
        restoreSelection();
        if (sel().isCollapsed || label) exec("insertHTML", `<a href="${escapeHtml(href)}">${escapeHtml(label || sel().toString() || href)}</a>`);
        else exec("createLink", href);
      } else mdInsert("[", `](${href})`, label || "link text");
    },
  }), { keep: true });
  const imageBtn = rbButton("image", "Image", () => askAddress(imageBtn, "Image", {
    upload: true,
    onDone: (src, alt) => {
      if (inWrite()) {
        restoreSelection();
        exec("insertHTML", `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}">`);
      } else mdInsert(`![${alt.replace(/[[\]]/g, "")}](${src})`);
    },
  }), { big: true });
  const cmd = (icon, label, key, opts) => rbButton(icon, label, COMMANDS[key], opts);
  const formatBtns = [
    cmd("bold", "Bold", "bold", { title: "Bold (Ctrl+B)" }), cmd("italic", "Italic", "italic", { title: "Italic (Ctrl+I)" }),
    cmd("strike", "Strikethrough", "strike"), cmd("code", "Inline code", "code"),
  ];
  const paraBtns = [
    cmd("heading", "Heading", "heading", { big: true }), cmd("heading", "Subheading", "subheading"),
    cmd("list", "Bullets", "list"), cmd("listOrdered", "Numbered", "ordered"), cmd("quote", "Quote", "quote"),
  ];

  // ---------- modes ----------
  const modeDefs = [
    { key: "write", label: "Write", icon: "pencil", title: "Write and format directly" },
    { key: "markdown", label: "Markdown", icon: "markdown", title: "Edit the Markdown text" },
    ...extraModes,
  ];
  const modeBtns = modeDefs.map((m) => rbButton(m.icon, m.label, () => setMode(m.key), { big: true, keep: false, title: m.title || m.label, pressed: m.key === mode }));
  const panes = { write: surface, markdown: textarea, ...Object.fromEntries(extraModes.map((m) => [m.key, m.pane])) };
  const writingOnly = [...formatBtns, ...paraBtns, linkBtn, imageBtn];
  function setMode(next) {
    if (next === mode) return;
    if (mode === "write") fromSurface();
    mode = next;
    if (WRITE_MODES.includes(next)) remember(`${storageKey}-mode`, next);
    if (next === "write") drawSurface();
    if (next === "markdown") textarea.value = md;
    for (const [k, el] of Object.entries(panes)) el.hidden = k !== next;
    modeBtns.forEach((b, i) => b.setAttribute("aria-pressed", String(modeDefs[i].key === next)));
    const writing = WRITE_MODES.includes(next);
    writingOnly.forEach((b) => (b.disabled = !writing));
    root.dataset.mode = next;
    onMode(next);
  }

  // ---------- ribbon ----------
  const rb = createRibbon({
    id,
    storageKey,
    host: () => root,
    tabs: [
      ["home", "Home", [
        rbGroup("Undo", cmd("undo", "Undo", "undo"), cmd("redo", "Redo", "redo")),
        rbGroup("Text", ...formatBtns),
        rbGroup("Paragraph", ...paraBtns),
      ]],
      ["insert", "Insert", [
        rbGroup("Media", imageBtn, linkBtn),
        rbGroup("Blocks", cmd("codeBlock", "Code block", "codeBlock", { big: true }), cmd("divider", "Divider", "divider")),
      ]],
      ["mode", "Mode", [rbGroup("Edit as", ...modeBtns)]],
      ...extraTabs,
    ],
  });
  const keys = (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = { b: "bold", i: "italic" }[e.key.toLowerCase()];
    if (k) {
      e.preventDefault();
      COMMANDS[k]();
    } else if (e.key.toLowerCase() === "k") {
      e.preventDefault();
      linkBtn.click();
    }
  };
  surface.addEventListener("keydown", keys);
  textarea.addEventListener("keydown", keys);

  const root = h("div.ed-rich.ed-keep", { dataset: { mode } },
    h("div.ed-rich-ribbon", h("div.ed-rb-bar", rb.tablist, h("span.ed-rb-spacer"), rb.collapseBtn), rb.body),
    h("div.ed-rich-panes", surface, textarea, ...extraModes.map((m) => m.pane)));
  for (const [k, el] of Object.entries(panes)) el.hidden = k !== mode;
  if (mode === "write") drawSurface();
  else if (mode === "markdown") textarea.value = md;
  writingOnly.forEach((b) => (b.disabled = !WRITE_MODES.includes(mode)));
  rb.restore();

  return {
    el: root,
    get value() {
      if (mode === "write") fromSurface();
      return md;
    },
    set value(v) {
      md = v;
      if (mode === "write") drawSurface();
      if (mode === "markdown") textarea.value = v;
    },
    get mode() { return mode; },
    setMode,
    ribbon: rb,
  };
}
