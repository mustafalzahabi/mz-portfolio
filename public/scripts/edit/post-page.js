// ============================================================================
// POST EDITOR — a blog post in the editors' window (window.js): a ribbon
// (Home, Insert, Post, Print, View) over one flowing page where the title, the
// description, the date, the tags, the cover and the text are all typed where
// they show. The text (text-editor.js) is written directly or as Markdown, and
// the mode switch in the title bar also shows it as it prints. Posts save on
// their own, separately from the portfolio.
// ============================================================================

import { h, svgIcon, toast, slugify, readingTime } from "../utils.js";
import { ICONS } from "../icons.js";
import { validateField } from "../editor-core.js";
import { markdownToText } from "../markdown.js";
import { frontmatter } from "../posts.js";
import { storage } from "../storage.js";
import { ed, store, loadPost, savePostDraft, POST_DRAFT_KEY } from "./core.js";
import { chips, imageMenu } from "./direct.js";
import { attachDatePicker } from "./datepicker.js";
import { rbButton, rbGroup, createZoom, remember, phone } from "./ribbon.js";
import { createDocWindow } from "./window.js";
import { createTextEditor } from "./text-editor.js";
import { editPopover } from "./popover.js";
import { dropdown } from "../account.js";
import { createPostPrint } from "./post-print.js";

let open = null;
export const postEditorOpen = () => !!open;

/** The modes of a post, in the title bar. */
const POST_MODES = [
  { key: "write", label: "Write", icon: "pencil", title: "With formatting, as it shows on the blog" },
  { key: "markdown", label: "Markdown", icon: "markdown", title: "The same text as Markdown" },
  { key: "preview", label: "Preview", icon: "eye", title: "As it prints, page by page (Ctrl+P)" },
];

/**
 * Opens the post window over `article` (the post's page, or the blog for a new post).
 * @param {HTMLElement} article
 * @param {object|null} post     the stored post (from ed.posts), or null for a new one
 * @param {object} o
 * @param {(post) => void} o.onSaved     after a save (the post's new address may differ)
 * @param {() => void} o.onDeleted
 * @param {() => void} o.onClose         the window was closed
 */
export async function editPostOnPage(article, post, { onSaved, onDeleted, onClose = () => {} }) {
  if (open) return;
  article.classList.add("ed-post-editing");
  let p;
  try {
    p = await loadPost(post);
  } catch (e) {
    toast(e.message, "error");
    return;
  }
  const isNew = !p.gistId;
  const kind = () => `post-${slugify(p.slug || p.title || "new")}`;

  // the window: title bar (with the mode switch), ribbon, Sections pane and status bar, as in every editor
  const win = createDocWindow({ app: "Post", icon: "blog", label: "Post editor", cls: ".ed-post-doc", nav: { id: "ed-post-nav-panel", key: "mz-post-nav" } });
  const showState = win.showSave;
  showState(isNew ? "New post · not published" : "Published", isNew ? "warn" : "ok");
  const touch = () => {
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
      (el.nextElementSibling?.matches?.(".ed-post-field") ? el.nextElementSibling : te).focus();
    });
    el.classList.toggle("is-empty", !el.textContent.trim());
    return el;
  };
  const title = plain("h1", p.title, "Post title", (v) => (p.title = v), ".ed-post-title");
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

  // the text: Write or Markdown, typed in the same place
  const te = createTextEditor({
    body: p.body || "",
    view: remember("mz-post-md") === "1" ? "markdown" : "write",
    label: "Post text",
    kind,
    onChange: () => { p.body = te.body; touch(); },
    onEdit: () => outlineLater(),
    scroller: () => canvas,
  });
  const page = h("article.ed-post-page",
    title, lead,
    h("p.ed-post-meta", h("label.ed-inline-label", svgIcon(ICONS.clock), date), " · ", readTime),
    tags, cover, ...te.els);
  const { C, clip } = te;
  const b = te.btn;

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
  // Address and original link: buttons; a small box shows and edits the value
  const blogBase = () => `${location.origin}${location.pathname.replace(/\/blog(\/.*)?$/, "")}/blog/`;
  const addrBtn = rbButton("link", "Address", () => {
    const url = h("p.ed-pop-note.ed-post-url");
    const showUrl = () => (url.textContent = blogBase() + (slugify(slugInput.value) || "…"));
    slugInput.oninput = showUrl;
    showUrl();
    editPopover(addrBtn, { title: "Post address", fields: [slugInput, url], note: "Letters, numbers and dashes. Changing it changes the link people use.",
      actions: [{ label: "Copy link", icon: "copy", onclick: () => navigator.clipboard?.writeText(blogBase() + p.slug).then(() => toast("Link copied.")) }] });
    slugInput.focus();
  }, { big: true, keep: false, title: "The post's web address" });
  const origBtn = rbButton("external", "Original", () => {
    editPopover(origBtn, { title: "Original link", fields: [canonical], note: "If this post first appeared somewhere else, add that page here. Search engines then credit the original.",
      actions: [p.canonical ? { label: "Remove", icon: "trash", danger: true, onclick: () => { canonical.value = ""; p.canonical = ""; showMeta(); touch(); } } : null] });
    canonical.focus();
  }, { big: true, keep: false, title: "Where this post first appeared, if somewhere else" });
  function showMeta() {
    let host = "";
    try { host = p.canonical ? new URL(p.canonical).hostname.replace(/^www\./, "") : ""; } catch { /* not a URL */ }
    origBtn.classList.toggle("is-unset", !host);
    // the values show in the box and on hover, not on the buttons
    addrBtn.title = `Web address: …/blog/${p.slug || slugify(slugInput.value) || "…"}`;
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
  const saveBtn = h("button.btn.btn-primary.ed-doc-publish", { type: "button", title: "Ctrl+S" }, isNew ? "Publish post" : "Save post");
  async function save() {
    p.body = te.body;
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

  // ---------- modes: Write · Markdown · Preview (as it prints), in the title bar ----------
  const pagesInfo = h("span.ed-doc-prints");
  const printView = createPostPrint({ post: () => { p.body = te.body; return p; }, onPages: (t) => (pagesInfo.textContent = t) });
  let lastText = te.view;
  const modes = win.modes({ options: POST_MODES, value: te.view, onChange: (k) => toMode(k) });
  function toMode(m) {
    if (m === "preview") {
      if (!printView.shown) {
        p.body = te.body;
        page.hidden = true;
        printView.show();
        canvas.scrollTop = 0;
      }
    } else {
      if (printView.shown) {
        printView.hide();
        page.hidden = false;
        // the print settings belong to the preview: leaving it leaves them too
        if (rb.tab === "print") rb.selectTab("home");
      }
      if (m !== te.view) te.setView(m);
      lastText = m;
      remember("mz-post-md", m === "markdown" ? "1" : "0");
    }
    modes.set(m);
    showWhere();
    drawOutline();
  }
  // as in the resume: the print settings show the preview; the writing tabs bring the page back
  function onTab(k) {
    if (k === "print") toMode("preview");
    else if (["home", "insert"].includes(k) && printView.shown) toMode(lastText);
  }

  // ---------- Sections: the post's headings, like Word's navigation pane ----------
  const outline = h("div.ed-doc-nav-list.ed-post-outline");
  let outlineItems = [];
  function drawOutline() {
    outlineItems = printView.shown ? [] : te.headings();
    const top = Math.min(...outlineItems.map((x) => x.level), 4);
    outline.replaceChildren(...(outlineItems.length
      ? outlineItems.map((x) => h("a.ed-doc-nav-link.ed-post-outline-link", { href: "#", style: { marginInlineStart: `${(x.level - top) * 0.9}rem` }, dataset: { level: x.level }, onclick: (e) => {
        e.preventDefault();
        if (phone()) win.toggleNav(false);
        te.goToHeading(x);
      } }, svgIcon(ICONS.heading), h("span", x.text)))
      : [h("p.ed-post-outline-empty", "Headings you add (Home → Heading) show here, so you can jump between sections.")]));
    markOutline();
  }
  let outlineTimer = null;
  const outlineLater = () => { clearTimeout(outlineTimer); outlineTimer = setTimeout(drawOutline, 300); };
  let curHeading = "";
  function markOutline() {
    const links = [...outline.querySelectorAll(".ed-post-outline-link")];
    let cur = -1;
    outlineItems.forEach((x, i) => { if (x.el && x.el.getBoundingClientRect().top < canvas.getBoundingClientRect().top + canvas.clientHeight / 3) cur = i; });
    links.forEach((l, i) => (i === cur ? l.setAttribute("aria-current", "true") : l.removeAttribute("aria-current")));
    curHeading = outlineItems[cur]?.text || "";
    showWhere();
  }
  // status bar: where you are, as in the resume ("Text · Introduction", "Title", "Tags"…)
  const where = h("span.ed-doc-where", { "aria-live": "polite" });
  function showWhere() {
    const a = document.activeElement;
    const place = a === title ? "Title" : a === lead ? "Description" : a === date ? "Date" : tags.contains(a) ? "Tags"
      : printView.shown ? "Preview" : te.view === "markdown" ? "Markdown" : "Text";
    where.textContent = curHeading && ["Text", "Markdown"].includes(place) ? `${place} · ${curHeading}` : place;
  }

  // ---------- zoom, as in the resume editor (the post has no pages, so no fit modes) ----------
  const applyZoom = (z) => {
    page.style.zoom = phone() || z === 1 ? "" : String(z);
    printView.setZoom(phone() ? 1 : z);
    actualBtns.forEach((x) => x.setAttribute("aria-pressed", String(z === 1)));
  };
  const actualIcon = h("button.ed-zoom-step.ed-zoom-fit", { type: "button", title: "Actual size, 100% (Ctrl+0)", "aria-label": "Actual size, 100%", onclick: () => zoom.set(1) }, svgIcon(ICONS.actualSize));
  const actualBig = rbButton("actualSize", "Actual size", () => zoom.set(1), { big: true, keep: false, title: "Actual size, 100% (Ctrl+0)" });
  const actualBtns = [actualIcon, actualBig];
  const zoom = createZoom({ storageKey: "mz-post-zoom", onChange: applyZoom, extras: [actualIcon] });
  const rb = win.ribbon({
    id: "post-rb",
    storageKey: "mz-post-doc",
    onSelect: (k) => onTab(k),
    tabs: [
      ["home", "Home", [
        rbGroup("Clipboard", rbButton("paste", "Paste", clip.paste, { big: true }), rbButton("cut", "Cut", clip.cut), rbButton("copy", "Copy", clip.copy)),
        rbGroup("Undo", b("undo", "Undo", "undo"), b("redo", "Redo", "redo")),
        rbGroup("Text", b("bold", "Bold", "bold", { title: "Bold (Ctrl+B)" }), b("italic", "Italic", "italic", { title: "Italic (Ctrl+I)" }), b("strike", "Strikethrough", "strike"), b("code", "Code", "code")),
        rbGroup("Paragraph", b("heading", "Heading", "heading", { big: true }), b("heading", "Subheading", "subheading"), b("list", "Bullets", "list"), b("listOrdered", "Numbered", "ordered"), b("quote", "Quote", "quote")),
      ]],
      ["insert", "Insert", [
        rbGroup("Media", te.imageBtn, te.linkBtn, rbButton("camera", "Cover", () => cover.querySelector("button")?.click(), { keep: false, title: "Add or change the cover image" })),
        rbGroup("Blocks", b("codeBlock", "Code block", "codeBlock", { big: true }), b("divider", "Divider", "divider")),
      ]],
      ["post", "Post", [
        rbGroup("Status", status),
        rbGroup("Link", addrBtn, origBtn),
        isNew ? null : rbGroup("Remove", rbButton("trash", "Delete post", remove, { big: true, keep: false, cls: ".is-danger" })),
      ]],
      ["print", "Print", printView.groups],
      ["view", "View", [
        rbGroup("Mode", ...modes.buttons()),
        rbGroup("Show", ...win.show),
        rbGroup("Zoom", actualBig, rbButton("minus", "Zoom out", () => zoom.step(-1), { keep: false }), rbButton("plus", "Zoom in", () => zoom.step(1), { keep: false })),
      ]],
    ],
  });

  // ---------- status bar ----------
  const words = h("span.ed-doc-words");
  const minutes = h("span.ed-doc-prints");
  function stats() {
    const n = markdownToText(p.body || "").split(/\s+/).filter(Boolean).length;
    words.textContent = `${n} ${n === 1 ? "word" : "words"}`;
    readTime.textContent = `${readingTime(p.body || "")} min read`;
    minutes.textContent = readTime.textContent;
  }
  stats();

  // ---------- the window ----------
  const canvas = h("main.ed-doc-canvas", page, printView.el);
  const dialog = win.build({
    actions: [win.saveState, saveBtn],
    close: { label: "Close the post" },
    panel: [h("p.ed-doc-nav-title", "Sections"), outline],
    canvas,
    status: [where, null, pagesInfo, words, minutes, zoom.bar],
  });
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
    const z = !e.altKey && !phone() && { "0": () => zoom.set(1), "=": () => zoom.step(1), "+": () => zoom.step(1), "-": () => zoom.step(-1) }[k];
    if (z) {
      e.preventDefault();
      z();
    } else if (k === "p" && !e.shiftKey) {
      // Ctrl+P opens the preview; pressed there, it prints
      e.preventDefault();
      if (printView.shown) printView.print();
      else toMode("preview");
    } else if (k === "s") {
      e.preventDefault();
      save();
    } else if ((k === "b" || k === "i") && te.contains(e.target)) {
      e.preventDefault();
      C[k === "b" ? "bold" : "italic"]();
    } else if (k === "k" && te.contains(e.target)) {
      e.preventDefault();
      te.linkBtn.click();
    }
  });
  dialog.addEventListener("focusin", () => showWhere());
  dialog.addEventListener("cancel", (e) => {
    // Esc closes a menu or box first; the window only by its × (or Esc with nothing open)
    if (document.querySelector(".ed-pop, .account-menu:not([hidden])")) e.preventDefault();
  });
  dialog.addEventListener("close", () => {
    p.body = te.body;
    dialog.remove();
    open = null;
    article.classList.remove("ed-post-editing");
    if (!dialog.dataset.quiet) onClose();
  });

  document.body.appendChild(dialog);
  win.restore();
  if (rb.tab === "print") rb.selectTab("home"); // opens to writing, not the preview
  applyZoom(zoom.value);
  canvas.addEventListener("scroll", () => requestAnimationFrame(markOutline), { passive: true });
  drawOutline();
  dialog.showModal();
  open = dialog;
  (isNew && !p.title ? title : te).focus();
  if (phone()) canvas.scrollTop = 0;
}
