// ============================================================================
// POST EDITOR — a blog post in the same window as the resume editor: a ribbon
// (Home, Insert, Post, View) over one flowing page where the title, the
// description, the date, the tags, the cover and the text are all typed where
// they show. The text is written directly (or as Markdown from View) and is
// saved as Markdown. Posts save on their own, separately from the portfolio.
// ============================================================================

import { h, svgIcon, toast, slugify, readingTime, escapeHtml } from "../utils.js";
import { ICONS } from "../icons.js";
import { validateField } from "../editor-core.js";
import { markdownToHtml, htmlToMarkdown, markdownToText } from "../markdown.js";
import { frontmatter } from "../posts.js";
import { storage } from "../storage.js";
import { ed, store, loadPost, savePostDraft, POST_DRAFT_KEY, uploadImage } from "./core.js";
import { chips, imageMenu } from "./direct.js";
import { attachDatePicker } from "./datepicker.js";
import { createRibbon, rbButton, rbGroup, rbCheck, createZoom, remember, phone } from "./ribbon.js";
import { editPopover } from "./popover.js";
import { dropdown } from "../account.js";
import { createPostPrint } from "./post-print.js";

let open = null;
export const postEditorOpen = () => !!open;

/**
 * Opens the post window over `article` (the post's page, or the blog for a new post).
 * @param {HTMLElement} article
 * @param {object|null} post     the stored post (from ed.posts), or null for a new one
 * @param {object} o
 * @param {(post) => void} o.onSaved     after a save (the post's new address may differ)
 * @param {() => void} o.onDeleted
 * @param {() => void} o.onClose         the window was closed
 */
export async function editPostOnPage(article, post, { onSaved, onDeleted, onClose = () => {}, tab = null }) {
  if (open) return;
  article.classList.add("ed-post-editing");
  let p;
  if (tab) {
    // a custom tab: its name and its text; HTML tabs keep their HTML until it's edited elsewhere
    p = { title: tab.label(), body: tab.type() === "html" ? htmlToMarkdown(tab.content()) : tab.content(), tags: [], draft: false };
  } else {
    try {
      p = await loadPost(post);
    } catch (e) {
      toast(e.message, "error");
      return;
    }
  }
  const isNew = !tab && !p.gistId;
  const kind = () => (tab ? `tab-${tab.slug}` : `post-${slugify(p.slug || p.title || "new")}`);

  // ---------- save state, in the title bar ----------
  const saveState = h("span.ed-doc-save", { role: "status", "aria-live": "polite" });
  const showState = (text, tone) => {
    saveState.textContent = text;
    saveState.dataset.tone = tone;
  };
  showState(tab ? "" : isNew ? "New post · not published" : "Published", isNew ? "warn" : "ok");
  const touch = () => {
    if (tab) {
      // a tab is part of the portfolio: it publishes with it
      if (htmlMode) tab.set("html", htmlArea.value);
      else if (!htmlKept()) tab.set("markdown", p.body);
      tab.setLabel(p.title);
      showState("Changed · publish your portfolio to keep it", "warn");
      stats();
      return;
    }
    p.dirty = true;
    savePostDraft(p);
    showState("Draft kept on this device · not saved", "warn");
    stats();
  };

  // ---------- the page: everything typed where it shows ----------
  const plain = (tag, value, placeholder, write, cls = "") => {
    const el = h(`${tag}.ed-doc-text.ed-post-field${cls}`, { contenteditable: "plaintext-only", spellcheck: "true", dataset: { ph: placeholder }, "aria-label": placeholder }, value || "");
    const sync = () => {
      el.classList.toggle("is-empty", !el.textContent.trim());
      write(el.textContent.replace(/\s+/g, " ").trim());
    };
    el.addEventListener("input", () => {
      sync();
      touch();
    });
    el.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault(); // one line: Enter moves on to the next part
      (el.nextElementSibling?.matches?.(".ed-post-field") ? el.nextElementSibling : surface).focus();
    });
    el.classList.toggle("is-empty", !el.textContent.trim());
    return el;
  };
  const title = plain("h1", p.title, tab ? "Tab name" : "Post title", (v) => (p.title = v), ".ed-post-title");
  const lead = plain("p", p.description, "A one-line description (shown on the blog and in link previews)", (v) => (p.description = v), ".ed-post-lead");

  const date = h("input.ed-date-input.ed-post-date", { size: 10, type: "text", inputmode: "numeric", placeholder: "YYYY-MM-DD", "aria-label": "Date", value: p.date || "" });
  attachDatePicker(date, { day: true });
  date.addEventListener("change", () => {
    const err = validateField("date", date.value.trim());
    date.setAttribute("aria-invalid", err ? "true" : "false");
    if (err) return toast(err, "error");
    p.date = date.value.trim();
    touch();
  });
  const readTime = h("span.muted");
  const tags = chips(() => p.tags, (v) => { p.tags = v; touch(); }, { label: "", placeholder: "Add a tag" });

  const cover = h("figure.ed-post-cover");
  // no cover yet: one faint line in the flow, like the resume's empty parts
  const drawCover = () => {
    const menu = imageMenu(cover, {
      kind: kind(), label: p.image ? "Change cover image" : "Add a cover image", current: p.image,
      buttonText: p.image ? "" : "Add a cover image",
      onSet: (v) => { p.image = v; touch(); drawCover(); },
    });
    cover.replaceChildren(...(p.image ? [h("img.post-cover", { src: p.image, alt: "", decoding: "async" }), h("div.ed-media-tools", menu)] : [menu]));
    cover.classList.toggle("has-image", Boolean(p.image));
    cover.classList.toggle("is-empty", !p.image);
  };
  drawCover();

  // the text: written directly, or as Markdown (View → Markdown)
  const surface = h("div.prose.ed-post-surface", { contenteditable: "true", role: "textbox", "aria-multiline": "true", "aria-label": "Post text", spellcheck: "true", dataset: { ph: "Start writing…" } });
  // Markdown is typed in the same place as the rich text: no box, it grows with the text
  const mdArea = h("textarea.ed-post-md", { spellcheck: "true", "aria-label": "Post text (Markdown)", hidden: true, rows: 1, placeholder: "Start writing… (Markdown)" });
  const growMd = () => { mdArea.style.height = "auto"; mdArea.style.height = `${mdArea.scrollHeight}px`; };
  mdArea.addEventListener("input", growMd);
  let markdownMode = remember("mz-post-md") === "1";
  // tabs also have HTML: typed in the same place; it's the tab's own HTML until Write or Markdown change the text
  const htmlArea = h("textarea.ed-post-md.ed-post-html", { spellcheck: "false", autocapitalize: "off", "aria-label": "Tab content (HTML)", hidden: true, rows: 1, placeholder: "<h2>Hello</h2>\n<p>Write HTML here. CSS and JavaScript run in the live tab.</p>" });
  const growHtml = () => { htmlArea.style.height = "auto"; htmlArea.style.height = `${htmlArea.scrollHeight}px`; };
  let htmlMode = false;
  let htmlSource = tab && tab.type() === "html" ? tab.content() : null; // the tab's HTML, kept as typed
  let htmlBase = htmlSource === null ? null : p.body;                    // the text it showed as, to tell if it changed
  const htmlKept = () => htmlSource !== null && p.body === htmlBase;
  const prettyHtml = (x) => x.replace(/></g, ">\n<").replace(/\n<\/(li|a|strong|em|code|s)>/g, "</$1>");
  htmlArea.addEventListener("input", () => {
    growHtml();
    htmlSource = htmlArea.value;
    p.body = htmlToMarkdown(htmlSource);
    htmlBase = p.body;
    outlineLater();
    touch();
  });
  const drawSurface = () => {
    surface.innerHTML = p.body.trim() ? markdownToHtml(p.body) : "";
    surface.classList.toggle("is-empty", !p.body.trim());
  };
  let timer = null;
  const fromSurface = () => {
    clearTimeout(timer);
    const md = htmlToMarkdown(surface.innerHTML);
    surface.classList.toggle("is-empty", !surface.textContent.trim() && !surface.querySelector("img, hr"));
    if (md === p.body) return;
    p.body = md;
    touch();
  };
  surface.addEventListener("input", () => outlineLater());
  surface.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(fromSurface, 250);
  });
  surface.addEventListener("blur", fromSurface);
  surface.addEventListener("paste", (e) => {
    const html = e.clipboardData?.getData("text/html");
    e.preventDefault();
    if (html) document.execCommand("insertHTML", false, markdownToHtml(htmlToMarkdown(html)));
    else document.execCommand("insertText", false, e.clipboardData?.getData("text/plain") || "");
  });
  surface.addEventListener("click", (e) => e.target.closest("a") && e.preventDefault());
  mdArea.addEventListener("input", () => outlineLater());
  mdArea.addEventListener("input", () => {
    p.body = mdArea.value;
    touch();
  });
  function setMarkdown(on) {
    if (htmlMode) leaveHtml();
    else if (!on) p.body = mdArea.value;
    else fromSurface();
    markdownMode = on;
    remember("mz-post-md", on ? "1" : "0");
    if (on) mdArea.value = p.body;
    else drawSurface();
    surface.hidden = on;
    mdArea.hidden = !on;
    htmlArea.hidden = true;
    if (on) requestAnimationFrame(growMd);
    showMode();
    (on ? mdArea : surface).focus();
    drawOutline();
  }

  function setHtml() {
    if (htmlMode) return;
    if (markdownMode) p.body = mdArea.value;
    else fromSurface();
    htmlMode = true;
    htmlArea.value = htmlKept() ? htmlSource : prettyHtml(markdownToHtml(p.body));
    surface.hidden = mdArea.hidden = true;
    htmlArea.hidden = false;
    requestAnimationFrame(growHtml);
    showMode();
    htmlArea.focus();
    drawOutline();
  }
  function leaveHtml() {
    htmlMode = false;
    htmlArea.hidden = true;
  }
  // web-address tabs show their settings in place of the text
  const webBox = tab?.webPane ? h("div.ed-post-web", tab.webPane) : null;
  const page = tab
    ? h("article.ed-post-page.ed-tab-doc", title, webBox, surface, mdArea, htmlArea)
    : h("article.ed-post-page",
      title, lead,
      h("p.ed-post-meta", h("label.ed-inline-label", svgIcon(ICONS.clock), date), " · ", readTime),
      tags, cover, surface, mdArea);

  // ---------- formatting, on whichever surface is showing ----------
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
  };
  const inBlock = (tag) => {
    for (let n = sel().anchorNode; n && n !== surface; n = n.parentNode) if (n.nodeName?.toLowerCase() === tag) return true;
    return false;
  };
  const block = (tag) => exec("formatBlock", inBlock(tag) ? "p" : tag);
  const textView = () => (htmlMode ? htmlArea : mdArea);
  const md = (before, after = "", fallback = "") => {
    const area = textView();
    const { selectionStart: a, selectionEnd: b, value: v } = area;
    const inner = v.slice(a, b) || fallback;
    area.value = v.slice(0, a) + before + inner + after + v.slice(b);
    area.focus();
    area.setSelectionRange(a + before.length, a + before.length + inner.length);
    area.dispatchEvent(new Event("input"));
  };
  const linePrefix = (prefix) => {
    const area = textView();
    const a = area.value.lastIndexOf("\n", area.selectionStart - 1) + 1;
    area.setSelectionRange(a, a);
    md(prefix);
  };
  // the HTML view gets tags; Markdown its marks; Write formats directly
  const run = (writeFn, mdFn, htmlFn = mdFn) => () => (htmlMode ? htmlFn() : markdownMode ? mdFn() : writeFn());
  const tag = (t, fallback) => () => md(`<${t}>`, `</${t}>`, fallback);
  const C = {
    undo: () => (markdownMode || htmlMode ? (textView().focus(), document.execCommand("undo")) : exec("undo")),
    redo: () => (markdownMode || htmlMode ? (textView().focus(), document.execCommand("redo")) : exec("redo")),
    bold: run(() => exec("bold"), () => md("**", "**", "bold"), tag("strong", "bold")),
    italic: run(() => exec("italic"), () => md("*", "*", "italic"), tag("em", "italic")),
    strike: run(() => exec("strikeThrough"), () => md("~~", "~~", "text"), tag("s", "text")),
    code: run(() => exec("insertHTML", `<code>${escapeHtml(sel().toString() || "code")}</code>&#8203;`), () => md("`", "`", "code"), tag("code", "code")),
    heading: run(() => block("h2"), () => linePrefix("## "), tag("h2", "Heading")),
    subheading: run(() => block("h3"), () => linePrefix("### "), tag("h3", "Subheading")),
    list: run(() => exec("insertUnorderedList"), () => linePrefix("- "), () => md("<ul>\n  <li>", "</li>\n</ul>", "item")),
    ordered: run(() => exec("insertOrderedList"), () => linePrefix("1. "), () => md("<ol>\n  <li>", "</li>\n</ol>", "item")),
    quote: run(() => block("blockquote"), () => linePrefix("> "), tag("blockquote", "quote")),
    codeBlock: run(() => block("pre"), () => md("\n```\n", "\n```\n", "code"), () => md("<pre><code>", "</code></pre>", "code")),
    divider: run(() => exec("insertHorizontalRule"), () => md("\n\n---\n\n"), () => md("\n<hr>\n")),
  };
  const clip = {
    cut: () => document.execCommand("cut"),
    copy: () => document.execCommand("copy"),
    paste: async () => {
      try {
        const text = await navigator.clipboard.readText();
        if (markdownMode || htmlMode) md(text);
        else exec("insertText", text);
      } catch {
        toast("Your browser keeps the clipboard private here: press Ctrl+V (⌘V) to paste.");
      }
    },
  };
  // link and image: a small box beside the button asks for the address
  function ask(anchor, what, onDone, { upload = false } = {}) {
    keep();
    const url = h("input.input", { type: "url", inputmode: "url", placeholder: "https://…", "aria-label": `${what} address` });
    const text = h("input.input", { type: "text", placeholder: upload ? "Description (for screen readers)" : "Text to show (optional)", "aria-label": upload ? "Image description" : "Link text" });
    const file = upload ? h("input", { type: "file", accept: "image/*", hidden: true, onchange: async () => {
      const f = file.files?.[0];
      if (!f) return;
      pop.close();
      const src = await uploadImage(kind(), f);
      if (src) onDone(src, text.value.trim());
    } }) : null;
    let done = false;
    const finish = () => {
      if (done || !/^https:\/\//i.test(url.value.trim())) return;
      done = true;
      onDone(url.value.trim(), text.value.trim());
    };
    const pop = editPopover(anchor, { title: what, fields: [url, text, file], actions: upload ? [{ label: "Upload a picture", icon: "upload", onclick: () => file.click() }] : [] });
    pop.box.addEventListener("keydown", (e) => e.key === "Enter" && finish(), true);
    url.addEventListener("change", finish);
  }
  const linkBtn = rbButton("link", "Link", () => ask(linkBtn, "Link", (href, label) => {
    if (htmlMode) return md(`<a href="${escapeHtml(href)}">`, "</a>", label || "link text");
    if (markdownMode) return md("[", `](${href})`, label || "link text");
    restore();
    if (sel().isCollapsed || label) exec("insertHTML", `<a href="${escapeHtml(href)}">${escapeHtml(label || sel().toString() || href)}</a>`);
    else exec("createLink", href);
  }));
  const imageBtn = rbButton("image", "Picture", () => ask(imageBtn, "Picture", (src, alt) => {
    if (htmlMode) return md(`<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}">`);
    if (markdownMode) return md(`![${alt.replace(/[[\]]/g, "")}](${src})`);
    restore();
    exec("insertHTML", `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}">`);
  }, { upload: true }), { big: true });
  const b = (icon, label, key, opts) => rbButton(icon, label, C[key], opts);

  // ---------- Post tab: address, original link, draft, public, delete ----------
  const slugInput = h("input.input", { type: "text", spellcheck: "false", placeholder: "post-address", "aria-label": "Address", value: p.slug || slugify(p.title || "") });
  slugInput.addEventListener("change", () => { p.slug = slugify(slugInput.value); slugInput.value = p.slug; touch(); });
  const canonical = h("input.input", { type: "url", placeholder: "https://…", "aria-label": "Original link", value: p.canonical || "" });
  canonical.addEventListener("change", () => {
    const err = validateField("url", canonical.value.trim());
    if (err) return toast(err, "error");
    p.canonical = canonical.value.trim();
    touch();
  });
  // Status: one button that says what the post is, a menu to change it (like Word's Publish state)
  const statusLabel = h("span");
  const statusBtn = h("button.ed-doc-btn.is-big.ed-post-status", { type: "button" }, h("span.ed-post-status-icon"), statusLabel);
  const status = dropdown({
    button: statusBtn,
    label: "Post status",
    className: ".ed-post-status-menu",
    items: [
      { label: h("span.ed-size-item", { dataset: { v: "live" } }, h("strong", "Published"), h("small", "Shown on your blog")), icon: "globe", onclick: () => setDraft(false) },
      { label: h("span.ed-size-item", { dataset: { v: "draft" } }, h("strong", "Draft"), h("small", "Hidden: only you can see it")), icon: "eyeOff", onclick: () => setDraft(true) },
      ...(isNew && storage()?.canBePrivate ? ["sep", { label: h("span.ed-size-item", { dataset: { v: "secret" } }, h("strong", "Secret gist"), h("small", "Not listed on GitHub; it won't show on the portfolio")), icon: "eye", onclick: () => { p.isPublic = p.isPublic === false; showStatus(); touch(); } }] : []),
    ],
  });
  function showStatus() {
    statusLabel.textContent = `${p.draft ? "Draft" : "Published"} ▾`;
    statusBtn.querySelector(".ed-post-status-icon").replaceChildren(svgIcon(ICONS[p.draft ? "eyeOff" : "globe"]));
    statusBtn.classList.toggle("is-draft", !!p.draft);
    statusBtn.title = p.draft ? "Draft: hidden from your blog" : "Published: shown on your blog";
    status.querySelectorAll(".ed-size-item").forEach((el) => {
      const on = el.dataset.v === "secret" ? p.isPublic === false : (el.dataset.v === "draft") === !!p.draft;
      el.closest(".account-item")?.classList.toggle("is-current", on);
    });
  }
  function setDraft(v) {
    p.draft = v;
    showStatus();
    touch();
  }
  showStatus();
  // Address and original link: buttons that show the value; a small box edits it
  const blogBase = () => `${location.origin}${location.pathname.replace(/\/blog(\/.*)?$/, "")}/blog/`;
  const addrValue = h("small.ed-post-meta-value");
  const addrBtn = rbButton("link", "Address", () => {
    const url = h("p.ed-pop-note.ed-post-url");
    const showUrl = () => (url.textContent = blogBase() + (slugify(slugInput.value) || "…"));
    slugInput.oninput = showUrl;
    showUrl();
    editPopover(addrBtn, { title: "Post address", fields: [slugInput, url], note: "Letters, numbers and dashes. Changing it changes the link people use.",
      actions: [{ label: "Copy link", icon: "copy", onclick: () => navigator.clipboard?.writeText(blogBase() + p.slug).then(() => toast("Link copied.")) }] });
    slugInput.focus();
  }, { big: true, keep: false, title: "The post's web address" });
  const origValue = h("small.ed-post-meta-value");
  const origBtn = rbButton("external", "Original", () => {
    editPopover(origBtn, { title: "Original link", fields: [canonical], note: "If this post first appeared somewhere else, add that page here. Search engines then credit the original.",
      actions: [p.canonical ? { label: "Remove", icon: "trash", danger: true, onclick: () => { canonical.value = ""; p.canonical = ""; showMeta(); touch(); } } : null] });
    canonical.focus();
  }, { big: true, keep: false, title: "Where this post first appeared, if somewhere else" });
  function showMeta() {
    addrValue.textContent = `/${p.slug || slugify(slugInput.value) || "…"}`;
    let host = "";
    try { host = p.canonical ? new URL(p.canonical).hostname.replace(/^www\./, "") : ""; } catch { /* not a URL */ }
    origValue.textContent = host || "None";
    origBtn.classList.toggle("is-unset", !host);
    // the values show in the box and on hover, not on the buttons
    addrBtn.title = `Web address: …/blog${addrValue.textContent}`;
    origBtn.title = host ? `First published on ${host}` : "Where this post first appeared, if somewhere else";
  }
  slugInput.addEventListener("change", showMeta);
  canonical.addEventListener("change", showMeta);
  showMeta();
  const remove = async () => {
    if (!confirm(`Delete "${p.title}"? This deletes the ${storage()?.postNoun || "post"} and can't be undone.`)) return;
    try {
      await storage().deletePost(p);
      ed.posts = ed.posts?.filter((x) => x !== p);
      storage().forgetCache();
      toast("Post deleted.");
      dialog.dataset.quiet = "1";
      dialog.close();
      onDeleted?.();
    } catch (e) {
      toast(e.message, "error");
    }
  };

  // ---------- save ----------
  const saveBtn = h("button.btn.btn-primary.ed-doc-publish", { type: "button" }, tab ? "Done" : isNew ? "Publish post" : "Save post");
  async function save() {
    if (tab) return dialog.close(); // the tab's changes are already in the portfolio; it publishes with it
    if (!markdownMode) fromSurface();
    if (!p.title.trim()) {
      title.focus();
      return toast("Give the post a title first.", "error");
    }
    p.slug = slugify(slugInput.value || p.slug || p.title);
    saveBtn.disabled = true;
    showState("Saving…", "busy");
    try {
      const filename = isNew ? `${p.slug}.md` : p.filename;
      Object.assign(p, await storage().writePost(isNew ? null : p, { title: p.title, filename, content: frontmatter(p), isPublic: p.isPublic !== false }));
      if (isNew) ed.posts?.unshift(p);
      p.dirty = false;
      store.remove(POST_DRAFT_KEY);
      storage().forgetCache();
      ed.ownResume = null;
      showState("Saved", "ok");
      toast(p.draft ? "Saved as a draft (hidden from the blog)." : p.isPublic !== false ? "Post saved. It's live on your portfolio." : "Post saved as a secret gist.");
      onSaved?.(p);
    } catch (e) {
      showState("Not saved", "warn");
      toast(e.message, "error");
    }
    saveBtn.disabled = false;
  }
  saveBtn.addEventListener("click", save);

  // ---------- the ribbon ----------
  // View → one switch for how the post shows: written, as Markdown, or as it prints
  const printView = createPostPrint({ post: () => { if (htmlMode) { /* p.body follows the HTML */ } else if (!markdownMode) fromSurface(); else p.body = mdArea.value; return p; }, onPages: (t) => (pagesInfo.textContent = t) });
  const pagesInfo = h("span.ed-doc-prints");
  const modeBtns = {
    write: rbButton("pencil", "Write", () => toMode("write"), { big: true, keep: false, title: "Write with formatting, as it shows on the blog" }),
    markdown: rbButton("markdown", "Markdown", () => toMode("markdown"), { big: true, keep: false, title: "The same text as Markdown" }),
    html: tab ? rbButton("code", "HTML", () => toMode("html"), { big: true, keep: false, title: "The same content as HTML: edit tags, add CSS and JavaScript" }) : null,
    print: rbButton("print", "Print layout", () => toMode("print"), { big: true, keep: false, title: "How it looks printed, page by page (Ctrl+P)" }),
  };
  function toMode(m) {
    if (m === "print") return rb.selectTab("print");
    if (printView.shown) rb.selectTab("home");
    if (m === "html") setHtml();
    else if (htmlMode || (m === "markdown") !== markdownMode) setMarkdown(m === "markdown");
    if (tab) remember("mz-tab-view", m);
    showMode();
  }
  function showMode() {
    const now = printView.shown ? "print" : htmlMode ? "html" : markdownMode ? "markdown" : "write";
    Object.entries(modeBtns).forEach(([k, b2]) => b2?.setAttribute("aria-pressed", String(k === now)));
  }
  function onTab(k) {
    if (k === "print" && !printView.shown) {
      if (!markdownMode && !htmlMode) fromSurface();
      page.hidden = true;
      printView.show();
      canvas.scrollTop = 0;
    } else if (k !== "print" && printView.shown) {
      printView.hide();
      page.hidden = false;
    }
    requestAnimationFrame(showMode);
  }
  // ---------- Sections: the post's headings, like Word's navigation pane ----------
  const outline = h("div.ed-doc-nav-list.ed-post-outline");
  const navPanel = h("div.ed-doc-nav-panel", { id: "ed-post-nav-panel" }, h("p.ed-doc-nav-title", "Sections"), outline);
  // as in the resume editor: a rail with the Sections button, the list unfolds beside it
  const railBtn = h("button.ed-doc-rail-toggle", { type: "button", title: "Sections", "aria-label": "Sections", "aria-controls": "ed-post-nav-panel", onclick: () => toggleNav() }, svgIcon(ICONS.bookmark));
  const nav = h("nav.ed-doc-nav.ed-post-nav", { "aria-label": "Sections" }, h("div.ed-doc-rail", railBtn), navPanel);
  function headings() {
    if (htmlMode) {
      const out = [];
      const re = /<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/gi;
      for (let m; (m = re.exec(htmlArea.value));) out.push({ level: Number(m[1]), text: m[2].replace(/<[^>]+>/g, "").trim(), at: m.index });
      return out.filter((x) => x.text);
    }
    if (markdownMode) {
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
    if (phone()) toggleNav(false);
    if (x.el) {
      x.el.scrollIntoView({ behavior: "smooth", block: "start" });
      const r = document.createRange();
      r.selectNodeContents(x.el);
      r.collapse(false);
      getSelection().removeAllRanges();
      getSelection().addRange(r);
      surface.focus({ preventScroll: true });
    } else if (x.at !== undefined) {
      htmlArea.focus({ preventScroll: true });
      htmlArea.setSelectionRange(x.at, x.at);
      const before = htmlArea.value.slice(0, x.at).split("\n").length;
      const lh = parseFloat(getComputedStyle(htmlArea).lineHeight) || 22;
      canvas.scrollTop = htmlArea.offsetTop + before * lh - canvas.clientHeight / 4;
    } else {
      const lines = mdArea.value.split("\n");
      const at = lines.slice(0, x.line).reduce((n, l) => n + l.length + 1, 0);
      mdArea.focus({ preventScroll: true });
      mdArea.setSelectionRange(at, at + lines[x.line].length);
      const lh = parseFloat(getComputedStyle(mdArea).lineHeight) || 24;
      mdArea.scrollIntoView({ block: "start" });
      canvas.scrollTop += x.line * lh - canvas.clientHeight / 4;
    }
  }
  let outlineItems = [];
  function drawOutline() {
    outlineItems = headings();
    const top = Math.min(...outlineItems.map((x) => x.level), 4);
    outline.replaceChildren(...(outlineItems.length
      ? outlineItems.map((x) => h("a.ed-doc-nav-link.ed-post-outline-link", { href: "#", style: { marginInlineStart: `${(x.level - top) * 0.9}rem` }, dataset: { level: x.level }, onclick: (e) => { e.preventDefault(); goToHeading(x); } }, svgIcon(ICONS.heading), h("span", x.text)))
      : [h("p.ed-post-outline-empty", "Headings you add (Home → Heading) show here, so you can jump between sections.")]));
    markOutline();
  }
  let outlineTimer = null;
  const outlineLater = () => { clearTimeout(outlineTimer); outlineTimer = setTimeout(drawOutline, 300); };
  function markOutline() {
    const links = [...outline.querySelectorAll(".ed-post-outline-link")];
    let cur = -1;
    if (!markdownMode) outlineItems.forEach((x, i) => { if (x.el && x.el.getBoundingClientRect().top < canvas.getBoundingClientRect().top + canvas.clientHeight / 3) cur = i; });
    links.forEach((l, i) => (i === cur ? l.setAttribute("aria-current", "true") : l.removeAttribute("aria-current")));
  }
  function toggleNav(show) {
    const hidden = show === undefined ? !dialog.classList.contains("is-nav-hidden") : !show;
    dialog.classList.toggle("is-nav-hidden", hidden);
    if (!phone()) remember("mz-post-nav", hidden ? "hidden" : "shown");
    navBox.checked = !hidden;
    navTopBtn.setAttribute("aria-expanded", String(!hidden));
    railBtn.setAttribute("aria-expanded", String(!hidden));
    railBtn.setAttribute("aria-pressed", String(!hidden));
  }
  const [navCheck, navBox] = rbCheck("Navigation pane", (on) => toggleNav(on));
  const navTopBtn = h("button.ed-doc-navbtn", { type: "button", title: "Sections", "aria-label": "Sections", "aria-controls": "ed-post-nav-panel", "aria-expanded": "false", onclick: () => toggleNav() }, svgIcon(ICONS.list));

  // ---------- zoom, as in the resume editor (the post has no pages, so no fit modes) ----------
  const applyZoom = (z) => {
    page.style.zoom = phone() || z === 1 ? "" : String(z);
    printView.setZoom(phone() ? 1 : z);
    actualBtns.forEach((x) => x.setAttribute("aria-pressed", String(z === 1)));
  };
  const actualIcon = h("button.ed-zoom-step.ed-zoom-fit", { type: "button", title: "Actual size, 100% (Ctrl+1)", "aria-label": "Actual size, 100%", onclick: () => zoom.set(1) }, svgIcon(ICONS.actualSize));
  const actualBig = rbButton("actualSize", "100%", () => zoom.set(1), { big: true, keep: false, title: "Actual size (Ctrl+1)" });
  const actualBtns = [actualIcon, actualBig];
  const zoom = createZoom({ storageKey: "mz-post-zoom", onChange: applyZoom, extras: [actualIcon] });
  const [ribbonCheck, ribbonBox] = rbCheck("Ribbon", (on) => {
    rb.toggle(on);
    requestAnimationFrame(() => (ribbonBox.checked = true)); // shown only while the ribbon is
  });
  const rb = createRibbon({
    id: "post-rb",
    storageKey: "mz-post-doc",
    host: () => dialog,
    onSelect: (k) => onTab(k),
    tabs: [
      ["home", "Home", [
        rbGroup("Clipboard", rbButton("paste", "Paste", clip.paste, { big: true }), rbButton("cut", "Cut", clip.cut), rbButton("copy", "Copy", clip.copy)),
        rbGroup("Undo", b("undo", "Undo", "undo"), b("redo", "Redo", "redo")),
        rbGroup("Text", b("bold", "Bold", "bold", { title: "Bold (Ctrl+B)" }), b("italic", "Italic", "italic", { title: "Italic (Ctrl+I)" }), b("strike", "Strikethrough", "strike"), b("code", "Code", "code")),
        rbGroup("Paragraph", b("heading", "Heading", "heading", { big: true }), b("heading", "Subheading", "subheading"), b("list", "Bullets", "list"), b("listOrdered", "Numbered", "ordered"), b("quote", "Quote", "quote")),
      ]],
      ["insert", "Insert", [
        rbGroup("Media", imageBtn, linkBtn, tab ? null : rbButton("camera", "Cover", () => cover.querySelector("button")?.click(), { keep: false, title: "Add or change the cover image" })),
        rbGroup("Blocks", b("codeBlock", "Code block", "codeBlock", { big: true }), b("divider", "Divider", "divider")),
      ]],
      tab ? ["tab", "Tab", tab.tools] : ["post", "Post", [
        rbGroup("Status", status),
        rbGroup("Link", addrBtn, origBtn),
        isNew ? null : rbGroup("Remove", rbButton("trash", "Delete post", remove, { big: true, keep: false, cls: ".is-danger" })),
      ]],
      ["print", "Print", printView.groups],
      ["view", "View", [
        rbGroup("View", modeBtns.write, modeBtns.markdown, modeBtns.html, modeBtns.print),
        rbGroup("Show", navCheck, ribbonCheck),
        rbGroup("Zoom", actualBig, rbButton("minus", "Zoom out", () => zoom.step(-1), { keep: false }), rbButton("plus", "Zoom in", () => zoom.step(1), { keep: false })),
      ]],
    ],
  });

  // ---------- status bar ----------
  const words = h("span.ed-doc-words");
  const minutes = h("span.ed-doc-prints");
  function stats() {
    const n = markdownToText(p.body).split(/\s+/).filter(Boolean).length;
    words.textContent = `${n} ${n === 1 ? "word" : "words"}`;
    readTime.textContent = `${readingTime(p.body)} min read`;
    minutes.textContent = readTime.textContent;
  }
  stats();

  // ---------- the window ----------
  const closeLabel = tab ? "Close the tab editor" : "Close the post";
  const closeBtn = h("button.ed-doc-btn.is-icon.ed-doc-close", { type: "button", title: closeLabel, "aria-label": closeLabel, onclick: () => dialog.close() }, svgIcon(ICONS.close));
  const canvas = h("main.ed-doc-canvas", page, printView.el);
  const dialog = h(`dialog.ed-doc.ed-post-doc.is-nav-hidden${tab ? ".ed-tab-doc-window" : ""}`, { "aria-label": tab ? "Tab editor" : "Post editor" },
    h("header.ed-doc-ribbon",
      h("div.ed-rb-bar", h("strong.ed-doc-app", svgIcon(ICONS[tab ? "doc" : "blog"]), tab ? "Tab" : "Post"), navTopBtn, rb.tablist, h("span.ed-rb-spacer"), saveState, saveBtn, rb.collapseBtn, closeBtn),
      rb.body),
    h("div.ed-doc-body", nav, canvas),
    h("footer.ed-doc-status", h("span.ed-doc-where", tab ? "Publish your portfolio to keep changes" : "Ctrl+S saves"), h("span.ed-rb-spacer"), pagesInfo, words, minutes, zoom.bar));
  canvas.addEventListener("wheel", (e) => {
    if (!e.ctrlKey || phone()) return;
    e.preventDefault();
    zoom.step(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });

  dialog.addEventListener("keydown", (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    const k = e.key.toLowerCase();
    // zoom keys, as in the resume editor
    const z = !e.altKey && !phone() && { "1": () => zoom.set(1), "0": () => zoom.set(1), "=": () => zoom.step(1), "+": () => zoom.step(1), "-": () => zoom.step(-1) }[k];
    if (z) {
      e.preventDefault();
      z();
    } else if (k === "p" && !e.shiftKey) {
      // Ctrl+P opens the print layout; pressed there, it prints
      e.preventDefault();
      if (printView.shown) printView.print();
      else toMode("print");
    } else if (k === "s") {
      e.preventDefault();
      save();
    } else if ((k === "b" || k === "i") && (surface.contains(e.target) || e.target === mdArea || e.target === htmlArea)) {
      e.preventDefault();
      C[k === "b" ? "bold" : "italic"]();
    } else if (k === "k" && (surface.contains(e.target) || e.target === mdArea || e.target === htmlArea)) {
      e.preventDefault();
      linkBtn.click();
    }
  });
  dialog.addEventListener("cancel", (e) => {
    // Esc closes a menu or box first; the window only by its × (or Esc with nothing open)
    if (document.querySelector(".ed-pop, .account-menu:not([hidden])")) e.preventDefault();
  });
  dialog.addEventListener("close", () => {
    clearTimeout(timer);
    if (!markdownMode && !htmlMode) fromSurface();
    dialog.remove();
    open = null;
    article.classList.remove("ed-post-editing");
    if (!dialog.dataset.quiet) onClose();
  });

  document.body.appendChild(dialog);
  rb.restore();
  if (rb.tab === "print") rb.selectTab("home"); // opens to writing, not the print layout
  showMode();
  applyZoom(zoom.value);
  canvas.addEventListener("scroll", () => requestAnimationFrame(markOutline), { passive: true });
  canvas.addEventListener("pointerdown", () => phone() && !dialog.classList.contains("is-nav-hidden") && toggleNav(false));
  // a tab opens in the view it was last edited in; an HTML tab in HTML
  const tabView = tab && (tab.type() === "html" ? "html" : remember("mz-tab-view"));
  if (tab) markdownMode = tabView === "markdown";
  if (markdownMode) {
    mdArea.value = p.body;
    surface.hidden = true;
    mdArea.hidden = false;
    requestAnimationFrame(growMd);
  } else drawSurface();
  if (tabView === "html") setHtml();
  // Tab → Content: text (the three views) or a web address (its settings in place of the text)
  if (tab) {
    const showWeb = (on) => {
      webBox.hidden = !on;
      surface.hidden = on || markdownMode || htmlMode;
      mdArea.hidden = on || !markdownMode || htmlMode;
      htmlArea.hidden = on || !htmlMode;
      Object.entries(modeBtns).forEach(([k, b2]) => { if (b2 && k !== "print") b2.disabled = on; });
      drawOutline();
    };
    tab.hook.showWeb = showWeb;
    showWeb(tab.isWeb());
  }
  drawOutline();
  toggleNav(!phone() && remember("mz-post-nav") !== "hidden");
  dialog.showModal();
  open = dialog;
  if (!tab?.isWeb?.()) (isNew && !p.title ? title : htmlMode ? htmlArea : markdownMode ? mdArea : surface).focus();
  if (phone()) canvas.scrollTop = 0;
}
