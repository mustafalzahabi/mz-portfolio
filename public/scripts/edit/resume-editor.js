// ============================================================================
// RESUME EDITOR — opened from the Resume button while editing, laid out like a
// word processor: a ribbon at the top, a navigation pane at the side and the
// resume as one page you type on, select across and paste into. Each piece of
// text is a field tied to its place in the resume; empty details show as faint
// placeholders only on the entry you are in. "Print preview" shows the theme.
// ============================================================================

import { h, svgIcon, toast, ask, showWorking } from "../utils.js";
import { ICONS } from "../icons.js";
import { renderResume, CURATED_THEMES, OWN_THEME } from "../resume/index.js";
import { OFFICIAL_THEMES, themeLabel, themeThumbnail } from "../resume/official-themes.js";
import { getPath, setPath, prune, validateField, isPublished } from "../editor-core.js";
import { ed, hooks, changed, undo, redo, setCfg, githubForPreview } from "./core.js";
import { dropdown } from "../account.js";
import { rbButton, rbGroup, remember, phone } from "./ribbon.js";
import { createDocWindow } from "./window.js";
import { tip, labelKeys, shortcutFor } from "./shortcuts.js";
import { paginate, withNext, GAP } from "./paginate.js";
import { createPrintLayout, fullLayout, sheetOf, emulatePrint, PAPER as PRINT_PAPER } from "./print-layout.js";
import { normalizeConfig } from "../config.js";
import { exportFile } from "../resume-file.js";
import { onRequestOf, contactValues, splitContact, contactList } from "../contact.js";
import { linksWithPass } from "../passes.js";
import { isThisPortfolio } from "../components.js";
import { SECTIONS, BASICS_FIELDS, LOCATION_FIELDS } from "../template.js";

let open = null;
const SECTION_ICONS = { work: "folder", projects: "layers", education: "doc", skills: "zap", volunteer: "user", awards: "star", certificates: "check", publications: "file", languages: "globe", interests: "tag", references: "quote" };
// paper sizes at 96 px per inch (print-layout.js); the resume's layout keeps its choice
export const PAPER = PRINT_PAPER;
let sheet = PAPER.letter;
const INLINE_LISTS = new Set(["keywords", "roles", "courses"]);

let viewer = null; // the same window, read-only, for visitors at {portfolio}/resume

/** Is the resume editor showing? */
export const resumeEditorOpen = () => !!open;
/** Closes it without asking the route to move (the route already moved). */
export function closeResumeEditor() {
  if (!open) return;
  const d = open;
  d.dataset.quiet = "1";
  d.close();
}

/**
 * The resume viewer: the editor's window without the editing, showing the
 * resume in its theme. Returns close(quiet).
 * @param {{ resume, theme, login, allowPrint, canEdit, onEdit, onThemeChange, onClose }} o
 *   login: the GitHub user whose published resume this is (official themes render it)
 */
export function openResumeViewer(o) {
  if (open || viewer) return null;
  openResumeEditor({ ...o, readOnly: true });
  const d = viewer;
  return (quiet = true) => {
    if (!d?.isConnected) return;
    if (quiet) d.dataset.quiet = "1";
    d.close();
  };
}

/** onClose: runs when the person closes the editor (the close button, Escape). */
export function openResumeEditor({ onClose = () => {}, onExit = null, onPublish = null, onSaveDraft = null, readOnly = false, resume = null, theme = null, login = "", allowPrint = true, canEdit = false, onEdit = () => {}, onThemeChange = () => {} } = {}) {
  if (open || (readOnly && viewer)) return;
  const doc = () => (readOnly ? resume : ed.resume);
  // official themes are drawn by jsonresume.org from a published resume: the viewer's, or the owner's GitHub
  const regLogin = () => (readOnly ? login : githubForPreview()?.login || "");
  const themeParam = () => new URLSearchParams(location.search).get("theme");
  let viewTheme = (readOnly && themeParam()) || theme;
  const setThemeParam = (name) => {
    const url = new URL(location.href);
    if (!name || name === theme) url.searchParams.delete("theme");
    else url.searchParams.set("theme", name);
    // bare flags like ?demo stay bare (URLSearchParams would write ?demo=)
    const search = url.search.replace(/=(?=&|$)/g, "");
    history.replaceState(history.state, "", url.pathname + search + url.hash);
  };
  const prevChange = hooks.onChange;
  // the owner's own prints have the details visitors must ask for, unless left out (Print tab)
  let withPrivate = true;
  const asked = () => (readOnly ? [] : Object.keys(contactValues(doc(), onRequestOf(doc()))));
  const toDraw = () => {
    const copy = prune(structuredClone(doc()));
    return withPrivate ? copy : splitContact(copy).resume;
  };
  // the link to their portfolio in the PDF can show the same details, so nobody who has the PDF must ask (contact-access.js)
  let pdfLink = null; // { pass, home, access } once read from the owner's account
  const askedValues = () => contactValues(doc(), onRequestOf(doc()).filter((k) => k !== "address")); // most themes don't print the street
  const pdfValues = () => (withPrivate ? askedValues() : {});
  const canLink = () => !readOnly && Boolean(ed.user) && isPublished(ed.source) && Object.keys(pdfValues()).length > 0;
  const withPdfLink = (html) => (pdfLink?.pass && canLink() ? linksWithPass(html, (href) => isThisPortfolio(href, pdfLink.home), pdfLink.pass) : html);
  const themeOf = () => (readOnly && viewTheme) || normalizeConfig(doc().meta || {}).config.resume.theme;
  let typing = false;
  let mode = readOnly ? "preview" : "edit";

  // ---------- the page is one editable document ----------
  // Every piece of text is a field (.ed-doc-text) bound to a path in the resume;
  // everything else on the page (tools, dashes, labels) can't be typed into.
  // All typing goes through beforeinput, so text always lands in a field.
  const fixed = (sel, ...kids) => h(sel, { contenteditable: "false" }, ...kids);
  function setText(el, value) {
    el.textContent = value;
    if (value.endsWith("\n")) el.appendChild(document.createElement("br")); // a trailing line break needs a box to show
    el.classList.toggle("is-empty", !value.trim());
  }
  function text(path, placeholder, { tag = "span", cls = "", optional = true, multiline = false, kind = "text" } = {}) {
    const el = h(`${tag}.ed-doc-text${cls}`, {
      spellcheck: kind === "text" ? "true" : "false",
      dataset: { ph: placeholder, path: JSON.stringify(path), kind, multi: multiline ? "1" : null },
    });
    setText(el, String(getPath(doc(), path) ?? ""));
    if (optional) el.classList.add("is-opt");
    return el;
  }
  const newLi = (ul, value = "") => {
    const li = h("li.ed-doc-text", { dataset: { ph: ul.dataset.ph } });
    setText(li, value);
    return li;
  };
  // bullets: Enter splits one in two, Backspace at the start joins it to the one above
  function bullets(path, placeholder) {
    const ul = h("ul.ed-doc-bullets", { dataset: { path: JSON.stringify(path), ph: placeholder } });
    const items = [...(getPath(doc(), path) || [])];
    for (const v of items.length ? items : [""]) ul.appendChild(newLi(ul, String(v)));
    if (!items.length) ul.classList.add("is-opt", "is-empty");
    return ul;
  }
  // keywords, roles, courses: one line, separated by commas
  function inlineList(path, placeholder) {
    const el = h("span.ed-doc-text.is-opt", { spellcheck: "true", dataset: { ph: placeholder, path: JSON.stringify(path), kind: "text", list: "inline" } });
    setText(el, (getPath(doc(), path) || []).join(", "));
    return el;
  }
  const sep = () => h("span.ed-doc-sep", { "aria-hidden": "true", contenteditable: "false" });

  // ---------- the page ----------
  const page = h("article.ed-doc-page", { "aria-label": "Resume page", contenteditable: "true", role: "textbox", "aria-multiline": "true", spellcheck: "true", translate: "no" });
  // how it prints: the resume's own layout (resume.layout), as its owner set it in the Print tab;
  // a visitor may choose another paper for their own printer (kept on their device)
  const layoutNow = () => {
    const l = fullLayout(normalizeConfig(doc().meta || {}).config.resume.layout, { margins: { top: 0.5, right: 0.5, bottom: 0.5, left: 0.5 } });
    const mine = readOnly && remember("mz-doc-paper");
    return mine && PAPER[mine] ? { ...l, paper: mine } : l;
  };
  const flagsNow = () => normalizeConfig(doc().meta || {}).config.resume.layout.blocks?.[themeOf()] || {};
  sheet = sheetOf(layoutNow());
  const paperVars = () => {
    page.style.setProperty("--sheet-w", `${sheet.w}px`);
    page.style.setProperty("--sheet-h", `${sheet.h}px`);
  };
  paperVars();
  const nav = h("nav.ed-doc-nav", { "aria-label": "Sections" });

  function entry(s, i, count) {
    const base = [s.key, i];
    const texts = s.fields.filter(([, , kind]) => kind === "text");
    const [primary, second, ...rest] = texts;
    const urls = s.fields.filter(([k, , kind]) => kind === "url" && k !== "image");
    const dates = s.fields.filter(([, , kind]) => kind === "date");
    const paras = s.fields.filter(([, , kind]) => kind === "textarea");
    const lists = s.fields.filter(([, , kind]) => kind === "list");

    const head = h("div.ed-doc-entry-head",
      h("div.ed-doc-entry-title",
        primary ? text([...base, primary[0]], primary[3] || primary[1], { cls: ".ed-doc-strong", optional: false }) : null,
        second ? [fixed("span.ed-doc-dash", " — "), text([...base, second[0]], second[3] || second[1])] : null),
      dates.length ? h("div.ed-doc-dates",
        text([...base, dates[0][0]], dates[0][1].replace(/ \(.*/, ""), { kind: "date" }),
        dates[1] ? [fixed("span.ed-doc-dash", " – "), text([...base, dates[1][0]], dates[1][0] === "endDate" ? "Present" : dates[1][1], { kind: "date" })] : null) : null);
    const meta = [...rest.map(([k, l, , ph]) => text([...base, k], ph || l)), ...urls.map(([k, l]) => text([...base, k], l, { kind: "url", cls: ".ed-doc-link" }))];
    const metaLine = meta.length ? h("div.ed-doc-meta", meta.flatMap((m, j) => (j ? [sep(), m] : [m]))) : null;
    const body = [
      ...paras.map(([k, l, , ph]) => text([...base, k], ph || l, { tag: "p", cls: ".ed-doc-para", multiline: true })),
      ...lists.map(([k, l, , ph]) => (INLINE_LISTS.has(k) ? h("p.ed-doc-inline-list", fixed("span.ed-doc-label", `${l}: `), inlineList([...base, k], "Separate with commas")) : bullets([...base, k], ph?.replace(/One (\w+) per line/, (_, w) => `${/^[aeiou]/i.test(w) ? "An" : "A"} ${w}`) || l))),
    ];
    return h("div.ed-doc-entry", { dataset: { section: s.key, index: String(i) } }, head, metaLine, ...body);
  }
  const addItem = (key, focus = true) => {
    if (!Array.isArray(doc()[key])) doc()[key] = [];
    doc()[key].push({});
    changed();
    if (focus) focusField(`.ed-doc-entry[data-section="${key}"]:last-of-type .ed-doc-text`);
  };

  function draw() {
    const b = doc().basics || {};
    const loc = (k) => text(["basics", "location", k], LOCATION_FIELDS.find(([x]) => x === k)[1]);
    const basic = (k, opts = {}) => {
      const [, label, kind, ph] = BASICS_FIELDS.find(([x]) => x === k);
      return text(["basics", k], ph || label, { kind: ["email", "url"].includes(kind) ? kind : "text", ...opts });
    };
    // kept out of the public file (contact.js): said beside it, chosen on the portfolio
    const seen = (k) => (b[k] && onRequestOf(doc()).includes(k) ? h("span.ed-doc-loc", basic(k), fixed("span.ed-doc-asked", { title: "Visitors don't see it: they can ask you for it. Change that on your portfolio, by tapping it." }, svgIcon(ICONS.lock), "on request")) : basic(k));
    const plist = b.profiles?.length ? b.profiles : [{}];
    const profiles = plist.map((p, i) => h(`span.ed-doc-profile${b.profiles?.length ? "" : ".is-opt.is-empty"}`, { dataset: { index: String(i) } },
      text(["basics", "profiles", i, "network"], "Network", { optional: false }), fixed("span.ed-doc-dash", ": "),
      text(["basics", "profiles", i, "url"], "https://…", { kind: "url", optional: false, cls: ".ed-doc-link" }),
    ));
    const header = h("header.ed-doc-head", { id: "doc-basics" },
      text(["basics", "name"], "Your name", { tag: "h1", cls: ".ed-doc-name", optional: false }),
      basic("label", { tag: "p", cls: ".ed-doc-title", optional: false }),
      h("p.ed-doc-contact", [seen("email"), seen("phone"), basic("url", { cls: ".ed-doc-link" }), h("span.ed-doc-loc", loc("city"), fixed("span.ed-doc-dash", ", "), loc("region"), fixed("span.ed-doc-dash", ", "), loc("countryCode"))].flatMap((m, j) => (j ? [sep(), m] : [m]))),
      h("p.ed-doc-contact.ed-doc-profiles", ...profiles),
      basic("summary", { tag: "p", cls: ".ed-doc-para.ed-doc-summary", multiline: true, optional: false }));

    const shown = SECTIONS.filter((s) => (doc()[s.key] || []).length);
    const sections = shown.map((s) => {
      const items = doc()[s.key];
      return h("section.ed-doc-section", { id: `doc-${s.key}`, dataset: { label: s.label } },
        h("h2.ed-doc-h2", { contenteditable: "false" }, s.label),
        items.map((_, i) => entry(s, i, items.length)));
    });
    const y = canvas.scrollTop;
    const caret = saveCaret();
    page.replaceChildren(header, ...sections);
    requestAnimationFrame(sheets);
    canvas.scrollTop = y;
    restoreCaret(caret);
    stats();

    const marks = [["basics", "Name & contact", "user"], ...shown.map((x) => [x.key, x.label, SECTION_ICONS[x.key] || "doc"])];
    const go = (k, label) => (e) => {
      e.preventDefault();
      goTo(k, label);
    };
    bookmarkList.replaceChildren(...marks.map(([k, label, icon]) => h("a.ed-doc-nav-link", { href: `#doc-${k}`, onclick: go(k, label) }, svgIcon(ICONS[icon] || ICONS.doc), h("span", label))));
    if (!nav.firstChild) {
      nav.append(
        h("div.ed-doc-rail", navToggleRail, pagesRail),
        h("div.ed-doc-nav-panel", { id: "ed-doc-nav-panel" },
          h("div.ed-doc-nav-views", { role: "tablist", "aria-label": "Navigation" }, ...viewTabs),
          navTitle,
          bookmarkList, pageList));
    }
    showNavView();
    refreshInsert();
  }

  // ---------- text in, text out ----------
  const norm = (v) => (v == null || v === "" || (Array.isArray(v) && !v.length) ? null : JSON.stringify(v));
  /** Reads every field back into the resume; one undo step per edit. */
  function sync() {
    const diffs = [];
    for (const el of page.querySelectorAll(".ed-doc-text:not(li)")) {
      const path = JSON.parse(el.dataset.path);
      const raw = el.textContent;
      const value = el.dataset.list === "inline" ? raw.split(",").map((x) => x.trim()).filter(Boolean) : raw.trim();
      if (norm(value) !== norm(getPath(doc(), path))) diffs.push([path, value]);
      el.classList.toggle("is-empty", !raw.trim());
    }
    for (const ul of page.querySelectorAll("ul.ed-doc-bullets")) {
      const path = JSON.parse(ul.dataset.path);
      const value = [...ul.children].map((li) => li.textContent.trim()).filter(Boolean);
      if (norm(value) !== norm(getPath(doc(), path))) diffs.push([path, value]);
      [...ul.children].forEach((li) => li.classList.toggle("is-empty", !li.textContent.trim()));
      ul.classList.toggle("is-empty", !value.length);
    }
    if (diffs.length) {
      typing = true;
      for (const [path, value] of diffs) setPath(doc(), path, value);
      changed({ key: diffs.length === 1 ? `resume:${diffs[0][0].join(".")}` : null });
      typing = false;
      later();
    }
    stats();
  }

  // ---------- where the caret is ----------
  let pinned = null; // the field the caret was put in, while the browser reports a spot just outside it
  const allFields = () => [...page.querySelectorAll(".ed-doc-text")];
  const visibleFields = () => allFields().filter((el) => el.getClientRects().length || el === pinned);
  const fieldOf = (node) => (node?.nodeType === 1 ? node : node?.parentElement)?.closest?.(".ed-doc-text") || null;
  const offsetIn = (el, node, off) => {
    const r = document.createRange();
    r.setStart(el, 0);
    r.setEnd(node, off);
    return Math.min(r.toString().length, el.textContent.length);
  };
  /** A point in the page → { el, at } in the nearest field. */
  function pointToField(node, off, side) {
    const f = fieldOf(node);
    if (f && page.contains(f)) return { el: f, at: offsetIn(f, node, off) };
    if (pinned?.isConnected) return { el: pinned, at: pinned.textContent.length };
    const cmp = (el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      return r.comparePoint(node, off);
    };
    const list = visibleFields();
    if (side === "start") {
      const el = list.find((x) => cmp(x) <= 0);
      return el ? { el, at: 0 } : null;
    }
    const el = list.findLast((x) => cmp(x) >= 0);
    return el ? { el, at: el.textContent.length } : null;
  }
  function placeCaret(el, at = 0) {
    if (!el) return;
    page.focus({ preventScroll: true });
    const len = el.textContent.length;
    const want = Math.max(0, Math.min(at === "end" ? len : at, len));
    const r = document.createRange();
    const node = el.firstChild;
    if (node?.nodeType === 3) r.setStart(node, want);
    else r.setStart(el, 0);
    r.collapse(true);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    pinned = el;
    (el.closest(".ed-doc-entry, .ed-doc-head") || el).scrollIntoView({ block: "nearest" });
    onSelect();
  }
  const caret = () => {
    const sel = getSelection();
    return sel.rangeCount && page.contains(sel.anchorNode) ? pointToField(sel.anchorNode, sel.anchorOffset, "start") : null;
  };
  function saveCaret() {
    if (document.activeElement !== page) return null;
    const c = caret();
    if (!c) return null;
    const ul = c.el.closest("ul.ed-doc-bullets");
    return ul ? { ul: ul.dataset.path, li: [...ul.children].indexOf(c.el), at: c.at } : { path: c.el.dataset.path, at: c.at };
  }
  function restoreCaret(c) {
    if (!c) return;
    const el = c.ul
      ? page.querySelector(`ul[data-path="${CSS.escape(c.ul)}"]`)?.children[c.li]
      : page.querySelector(`.ed-doc-text[data-path="${CSS.escape(c.path)}"]`);
    if (el) placeCaret(el, c.at);
  }
  const focusField = (selector) => requestAnimationFrame(() => placeCaret(page.querySelector(selector)));

  // ---------- editing ----------
  const oneLine = (el, v) => (el.dataset.multi ? v : v.replace(/\s*\n+\s*/g, " "));
  /** Replaces a range of the page, even one across several fields, with text. */
  function replaceRange(range, insert) {
    const a = pointToField(range.startContainer, range.startOffset, "start");
    const b = range.collapsed ? a : pointToField(range.endContainer, range.endOffset, "end");
    if (!a || !b) return;
    insert = oneLine(a.el, insert);
    if (a.el === b.el || allFields().indexOf(b.el) < allFields().indexOf(a.el)) {
      const v = a.el.textContent;
      const end = a.el === b.el ? Math.max(b.at, a.at) : a.at;
      setText(a.el, v.slice(0, a.at) + insert + v.slice(end));
    } else {
      const fields = allFields();
      const between = fields.slice(fields.indexOf(a.el) + 1, fields.indexOf(b.el));
      const head = a.el.textContent.slice(0, a.at) + insert;
      const tail = b.el.textContent.slice(b.at);
      for (const m of between) (m.matches("li") ? m.remove() : setText(m, ""));
      if (a.el.matches("li") && b.el.matches("li")) {
        setText(a.el, head + tail);
        b.el.remove();
      } else {
        setText(a.el, head);
        setText(b.el, tail);
      }
      for (const ul of page.querySelectorAll("ul.ed-doc-bullets")) if (!ul.children.length) ul.appendChild(newLi(ul));
    }
    placeCaret(a.el, a.at + insert.length);
    sync();
  }
  const selRange = () => (getSelection().rangeCount ? getSelection().getRangeAt(0) : null);
  function enter(soft) {
    const r = selRange();
    if (!r) return;
    if (!r.collapsed) replaceRange(r, "");
    const c = caret();
    if (!c) return;
    const v = c.el.textContent;
    const block = c.el.closest(".ed-doc-entry, .ed-doc-profile");
    const empty = (el) => [...el.querySelectorAll(".ed-doc-text")].every((x) => !x.textContent.trim());
    if (c.el.matches("li") && !v.trim() && block?.matches(".ed-doc-entry")) {
      // Enter on an empty bullet leaves the list: the next entry starts
      if (c.el.parentElement.children.length > 1) c.el.remove();
      sync();
      return newEntry(block);
    }
    if (c.el.matches("li")) {
      setText(c.el, v.slice(0, c.at));
      const n = newLi(c.el.parentElement, v.slice(c.at));
      c.el.after(n);
      placeCaret(n, 0);
      return sync();
    }
    if (c.el.dataset.multi) {
      // a second Enter on an empty line leaves the paragraph
      if (soft || !(c.at === v.length && v.endsWith("\n"))) return replaceRange(selRange(), "\n");
      setText(c.el, v.replace(/\n+$/, ""));
      sync();
    } else if (soft) return;
    const list = visibleFields();
    const next = list[list.indexOf(c.el) + 1];
    if (block && empty(block)) return leave(block); // Enter on an empty entry: out of the list
    if (block && !(next && block.contains(next))) return newEntry(block); // end of an entry: a new one
    placeCaret(next, 0);
  }
  /** A new entry (or link) right after this one, caret in it. */
  function newEntry(block) {
    if (block.matches(".ed-doc-profile")) {
      const i = Number(block.dataset.index);
      doc().basics ||= {};
      (doc().basics.profiles ||= []).splice(i + 1, 0, {});
      changed();
      return placeCaret(page.querySelector(`.ed-doc-profile[data-index="${i + 1}"] .ed-doc-text`));
    }
    const { section: key, index } = block.dataset;
    doc()[key].splice(Number(index) + 1, 0, {});
    changed();
    placeCaret(page.querySelector(`.ed-doc-entry[data-section="${key}"][data-index="${Number(index) + 1}"] .ed-doc-text`));
  }
  /** Drops an empty entry and moves on to what follows it. */
  function leave(block) {
    const fields = allFields();
    const inside = [...block.querySelectorAll(".ed-doc-text")];
    const next = fields[fields.indexOf(inside.at(-1)) + 1];
    const nextEntry = next?.closest(".ed-doc-entry");
    // what follows, found again after the redraw (entries after this one move up by one)
    const find = next && !next.closest(`.ed-doc-section`)?.isSameNode(block.closest(".ed-doc-section"))
      ? (next.dataset.path || next.closest("ul")?.dataset.path)
      : null;
    if (block.matches(".ed-doc-profile")) {
      const list = doc().basics?.profiles;
      if (list?.length) {
        list.splice(Number(block.dataset.index), 1);
        changed();
      }
      return placeCaret(page.querySelector(".ed-doc-summary"), 0);
    }
    const key = block.dataset.section;
    const sameSection = nextEntry && nextEntry.dataset.section === key;
    doc()[key].splice(Number(block.dataset.index), 1);
    changed();
    let target = sameSection
      ? page.querySelector(`.ed-doc-entry[data-section="${key}"][data-index="${block.dataset.index}"] .ed-doc-text`)
      : find ? page.querySelector(`[data-path="${CSS.escape(find)}"]`) : null;
    if (target?.matches("ul")) target = target.firstElementChild;
    placeCaret(target || allFields().at(-1), 0);
  }
  function joinBack(el) {
    const prev = el.matches("li") ? el.previousElementSibling : null;
    if (prev) {
      const at = prev.textContent.length;
      setText(prev, prev.textContent + el.textContent);
      el.remove();
      placeCaret(prev, at);
      return sync();
    }
    const list = visibleFields();
    const i = list.indexOf(el);
    const block = el.closest(".ed-doc-entry, .ed-doc-profile");
    const inside = block ? [...block.querySelectorAll(".ed-doc-text")] : [];
    if (block && inside.every((x) => !x.textContent.trim())) {
      // Backspace in an empty entry (or link) removes it, back to the end of what came before
      const prev = allFields()[allFields().indexOf(inside[0]) - 1];
      const back = prev && (prev.matches("li")
        ? { ul: prev.parentElement.dataset.path, li: [...prev.parentElement.children].indexOf(prev), at: "end" }
        : { path: prev.dataset.path, at: "end" });
      removeBlock(block);
      return back ? restoreCaret(back) : null;
    }
    if (block?.matches(".ed-doc-entry") && el.matches("li") && el === inside.find((x) => x.matches("li")) && !el.textContent && el.parentElement.children.length === 1) {
      // the only, empty bullet: back to the end of the text above it
      return placeCaret(list[i - 1], "end");
    }
    if (i > 0) placeCaret(list[i - 1], "end");
  }
  function removeBlock(block) {
    if (block.matches(".ed-doc-profile")) {
      const list = doc().basics?.profiles;
      if (!list?.length) return;
      list.splice(Number(block.dataset.index), 1);
    } else doc()[block.dataset.section].splice(Number(block.dataset.index), 1);
    changed();
  }
  function joinForward(el) {
    const next = el.matches("li") ? el.nextElementSibling : null;
    if (next) {
      const at = el.textContent.length;
      setText(el, el.textContent + next.textContent);
      next.remove();
      placeCaret(el, at);
      return sync();
    }
    const list = visibleFields();
    placeCaret(list[list.indexOf(el) + 1], 0);
  }
  function paste(textIn) {
    const r = selRange();
    if (!r) return;
    const t = textIn.replace(/\r/g, "");
    if (!r.collapsed) replaceRange(r, "");
    const c = caret();
    if (!c) return;
    const lines = t.split("\n").map((x) => x.replace(/^\s*[-•*]\s+/, ""));
    if (!c.el.matches("li") || lines.length < 2) return replaceRange(selRange(), t);
    // several lines into a bullet: one bullet each
    const v = c.el.textContent;
    setText(c.el, v.slice(0, c.at) + lines[0]);
    let last = c.el;
    lines.slice(1).forEach((line, j) => {
      const n = newLi(c.el.parentElement, line + (j === lines.length - 2 ? v.slice(c.at) : ""));
      last.after(n);
      last = n;
    });
    placeCaret(last, lines.at(-1).length);
    sync();
  }

  page.addEventListener("beforeinput", (e) => {
    const t = e.inputType;
    if (t === "insertCompositionText") return; // typing with an IME: let it run, read it back on input
    e.preventDefault();
    if (t === "historyUndo") return undo();
    if (t === "historyRedo") return redo();
    const r = selRange();
    if (!r) return;
    if (t === "insertText") return replaceRange(r, e.data || "");
    if (t === "insertReplacementText") return replaceRange(e.getTargetRanges()[0] || r, e.dataTransfer?.getData("text/plain") ?? e.data ?? "");
    if (t === "insertFromPaste" || t === "insertFromPasteAsQuotation") return paste(e.dataTransfer?.getData("text/plain") || e.data || "");
    if (t === "insertParagraph" || t === "insertLineBreak") return enter(t === "insertLineBreak");
    if (t.startsWith("delete") && t !== "deleteByDrag") {
      if (r.collapsed) {
        const c = caret();
        if (!c) return;
        const back = t.includes("Backward");
        if (back && c.at === 0) return joinBack(c.el);
        if (!back && c.at === c.el.textContent.length) return joinForward(c.el);
      }
      return replaceRange(e.getTargetRanges()[0] || r, "");
    }
    // formatting and drops do nothing: a resume is plain text, the theme styles it
  });
  page.addEventListener("input", () => {
    sync();
    clearTimeout(sheetTimer);
    sheetTimer = setTimeout(sheets, 250);
  });
  // ---------- sheets: the page splits where print would ----------
  let sheetTimer = null;
  function sheets() {
    if (!page.isConnected || page.hidden) return;
    const on = !phone();
    page.classList.toggle("is-sheets", on);
    const units = on ? [page.querySelector(".ed-doc-head"), ...page.querySelectorAll(".ed-doc-h2, .ed-doc-entry")].filter(Boolean) : [];
    if (!on) {
      page.querySelectorAll("[data-pg]").forEach((el) => { el.style.marginTop = ""; delete el.dataset.pg; });
      page.style.minHeight = "";
      editSheets = 1;
      return;
    }
    const z = page.style.zoom;
    page.style.zoom = "";
    const top0 = () => page.getBoundingClientRect().top;
    const n = paginate(units, (el) => el.getBoundingClientRect().top - top0(), { margin: 64, pageH: sheet.h, heightOf: withNext });
    page.style.minHeight = `${n * (sheet.h + GAP) - GAP}px`;
    editSheets = n;
    page.style.zoom = z;
    thumbsLater();
    markThumb();
  }
  page.addEventListener("copy", (e) => {
    e.preventDefault();
    e.clipboardData.setData("text/plain", getSelection().toString());
  });
  page.addEventListener("cut", (e) => {
    e.preventDefault();
    e.clipboardData.setData("text/plain", getSelection().toString());
    const r = selRange();
    if (r && !r.collapsed) replaceRange(r, "");
  });
  page.addEventListener("dragstart", (e) => e.preventDefault());
  page.addEventListener("drop", (e) => e.preventDefault());
  // an empty field has only its placeholder: clicking it puts the caret inside
  page.addEventListener("click", (e) => {
    const f = e.target.closest?.(".ed-doc-text");
    if (f?.classList.contains("is-empty")) placeCaret(f, 0);
  });
  page.addEventListener("keydown", (e) => {
    if (e.key !== "Tab" || e.ctrlKey || e.altKey || e.metaKey) return;
    const c = caret();
    if (!c) return;
    e.preventDefault();
    const list = visibleFields();
    placeCaret(list[list.indexOf(c.el) + (e.shiftKey ? -1 : 1)] || c.el, "end");
  });

  // where you are: the entry lights up, the ribbon names the field, a field you leave is checked
  const where = h("span.ed-doc-where", { "aria-live": "polite" });
  let current = null;
  function onSelect() {
    const sel = getSelection();
    const inPage = sel.rangeCount && page.contains(sel.anchorNode);
    let f = inPage ? fieldOf(sel.anchorNode) : null;
    if (f && f !== pinned) pinned = null;
    if (!f && inPage) f = pinned?.isConnected ? pinned : null;
    if (f === current) return;
    if (current?.isConnected) {
      current.classList.remove("is-current");
      const kind = current.dataset.kind;
      const v = current.textContent.trim();
      const err = kind && kind !== "text" && v ? validateField(kind, v) : "";
      current.toggleAttribute("aria-invalid", !!err);
      current.title = err || "";
    }
    current = f;
    const block = f?.closest(".ed-doc-entry, .ed-doc-head");
    page.querySelectorAll(".is-active").forEach((x) => x !== block && x.classList.remove("is-active"));
    if (!f) return void (where.textContent = "", inPage && refreshEntryBar(null));
    refreshEntryBar(f);
    f.classList.add("is-current");
    const id = f.closest(".ed-doc-section")?.id || "doc-basics";
    nav.querySelectorAll(".ed-doc-nav-link").forEach((l) => (l.getAttribute("href") === `#${id}` ? l.setAttribute("aria-current", "true") : l.removeAttribute("aria-current")));
    block?.classList.add("is-active");
    f.closest(".ed-doc-profile")?.classList.add("is-active");
    const sec = f.closest(".ed-doc-section")?.dataset.label || "Name & contact";
    where.textContent = `${sec} · ${f.dataset.ph || f.closest("ul")?.dataset.ph || ""}`;
  }
  document.addEventListener("selectionchange", onSelect);

  // status bar: words, and pages as the chosen theme prints them (measured off-screen)
  const statusWords = h("span.ed-doc-words");
  const statusNote = h("span.ed-doc-note", { role: "status", "aria-live": "polite" });
  // like Word: the page you're on first, then where the caret is; counts on the right
  const statusPrint = h("span.ed-doc-prints");
  // zoom: Word's slider (100% in the middle) with Acrobat's presets, fit modes and page box
  let zoom = Math.min(5, Math.max(0.1, Number(remember("mz-doc-zoom")) || 1));
  let fitMode = ["width", "page"].includes(remember("mz-doc-fit")) ? remember("mz-doc-fit") : "";
  const PRESETS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 5];
  const toSlider = (z) => (z <= 1 ? ((z - 0.1) / 0.9) * 50 : 50 + ((z - 1) / 4) * 50);
  const fromSlider = (v) => (v <= 50 ? 0.1 + (v / 50) * 0.9 : 1 + ((v - 50) / 50) * 4);
  const zoomRange = h("input.ed-zoom-range", { type: "range", min: "0", max: "100", step: "any", value: String(toSlider(zoom)), "aria-label": "Zoom", oninput: () => setZoom(Math.abs(zoomRange.value - 50) < 2 ? 1 : fromSlider(Number(zoomRange.value))) });
  const stepZoom = (dir) => setZoom(dir > 0 ? PRESETS.find((p) => p > zoom + 0.001) ?? 5 : [...PRESETS].reverse().find((p) => p < zoom - 0.001) ?? 0.1);
  const zoomStep = (dir, icon, label) => h("button.ed-zoom-step", { type: "button", title: label, "aria-label": label, onclick: () => stepZoom(dir) }, svgIcon(ICONS[icon]));
  // Fit page and Fit width are buttons only: Ctrl+1 and Ctrl+2 belong to the browser (its tabs)
  const fitBtn = (m, icon, label, keys = "") => h("button.ed-zoom-step.ed-zoom-fit", { type: "button", title: keys ? tip(keys, label) : label, "aria-label": label, "aria-pressed": "false", dataset: { fit: m }, onclick: () => setFit(m) }, svgIcon(ICONS[icon]));
  const fitBtns = [fitBtn("page", "fitPage", "Fit page"), fitBtn("width", "fitWidth", "Fit width"), fitBtn("actual", "actualSize", "Actual size, 100%", "zoom100")];
  fitBtns[2].onclick = () => setZoom(1);
  // the percentage is typed (any value from 10 to 500); ▾ lists the presets
  const zoomPctLabel = h("input.ed-zoom-input", { type: "text", inputmode: "numeric", "aria-label": "Zoom percentage, 10 to 500",
    onfocus: () => zoomPctLabel.select(),
    onkeydown: (e) => {
      if (e.key === "Enter") { e.preventDefault(); const v = parseFloat(zoomPctLabel.value); zoomPctLabel.blur(); if (v > 0) setZoom(v / 100); zoomPctLabel.value = `${Math.round(zoom * 100)}%`; }
      else if (e.key === "Escape") { e.stopPropagation(); zoomPctLabel.blur(); }
      else if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); stepZoom(e.key === "ArrowUp" ? 1 : -1); zoomPctLabel.select(); }
    },
    onblur: () => (zoomPctLabel.value = `${Math.round(zoom * 100)}%`) });
  const showPct = () => { if (document.activeElement !== zoomPctLabel) zoomPctLabel.value = `${Math.round(zoom * 100)}%`; };
  const zoomPct = dropdown({
    button: h("button.ed-zoom-more", { type: "button", title: "Zoom presets" }, svgIcon(ICONS.chevronDown)),
    label: "Zoom presets",
    className: ".ed-zoom-menu",
    items: [5, 4, 3, 2, 1.5, 1.25, 1, 0.75, 0.5, 0.25, 0.1].map((z) => ({ label: `${Math.round(z * 100)}%`, onclick: () => setZoom(z) })),
  });
  const zoomBar = h("span.ed-zoom", ...fitBtns, h("span.ed-zoom-sep", { "aria-hidden": "true" }), labelKeys(zoomStep(-1, "minus", "Zoom out"), "zoomOut"), zoomRange, labelKeys(zoomStep(1, "plus", "Zoom in"), "zoomIn"), h("span.ed-zoom-box", zoomPctLabel, zoomPct));
  // the page box, as in Acrobat: ‹ [2] of 4 ›, type a number to go there
  const pageInput = h("input.ed-page-input", { type: "text", inputmode: "numeric", "aria-label": "Page number", value: "1",
    onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); goToSheet(Math.min(Math.max(1, parseInt(pageInput.value, 10) || 1), sheetCount()) - 1); pageInput.blur(); } else if (e.key === "Escape") { e.stopPropagation(); markThumb(); pageInput.blur(); } },
    onfocus: () => pageInput.select(), onblur: () => markThumb() });
  const pageTotal = h("span.ed-page-total");
  const pageStep = (d, icon, label) => h("button.ed-zoom-step", { type: "button", title: label, "aria-label": label, onclick: () => goToSheet(Math.min(Math.max(0, curSheet + d), sheetCount() - 1)) }, svgIcon(ICONS[icon]));
  const statusPage = h("span.ed-doc-pageno", pageStep(-1, "chevronUp", "Previous page"), h("span", "Page"), pageInput, pageTotal, pageStep(1, "chevronDown", "Next page"));
  const measure = h("iframe.ed-doc-measure", { "aria-hidden": "true", tabindex: "-1", sandbox: "allow-same-origin", title: "", style: { width: `${sheet.w}px` } });
  // the page count in the status bar: the theme laid out as it prints, off screen
  const measurer = createPrintLayout({ frame: measure, paper: h("div"), layout: layoutNow, flags: flagsNow });
  let pages = null;
  let measureTimer = null;
  const showStats = () => {
    const words = allFields().reduce((n, el) => n + (el.textContent.match(/\S+/g) || []).length, 0);
    statusWords.textContent = `${words} ${words === 1 ? "word" : "words"}`;
    const l = layoutNow();
    statusPrint.textContent = `${labelOf(themeOf())} · ${sheet.label}${l.orient === "landscape" ? " landscape" : ""}${l.scale !== 100 ? ` · ${l.scale}%` : ""}`;
    statusPrint.title = pages ? `Theme and paper · prints on ${pages} ${pages === 1 ? "page" : "pages"}` : "Theme and paper";
  };
  function stats() {
    showStats();
    clearTimeout(measureTimer);
    measureTimer = setTimeout(() => {
      renderResume(toDraw(), themeOf(), { login: readOnly ? login : "" }).then((r) => {
        measure.onload = () => {
          pages = measurer.prepare() ? measurer.measureOnly(1) : null;
          showStats();
        };
        measure.srcdoc = r.html;
      }).catch(() => {});
    }, 1200);
  }

  // ---------- ribbon ----------
  function goTo(k, label) {
    if (phone()) toggleNav(false); // the sheet gives way to the page
    if (mode === "edit") {
      const target = page.querySelector(`#doc-${k}`);
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
      // the caret goes there too: the first thing to type in that section
      const first = target?.querySelector(".ed-doc-text:not(.is-empty)") || target?.querySelector(".ed-doc-text");
      if (first && !readOnly) setTimeout(() => placeCaret(first, "end"), 0);
      return;
    }
    let y = 0;
    try {
      const d = frame.contentDocument;
      const want = label.toLowerCase();
      const el = k === "basics" ? null : [...d.querySelectorAll("h1, h2, h3, h4")].find((x) => x.textContent.trim().toLowerCase().includes(want));
      const scale = paper.getBoundingClientRect().width / sheet.w || 1;
      if (el) y = el.getBoundingClientRect().top * scale;
    } catch { /* a registry theme: its page can't be read, so go to the top */ }
    canvas.scrollTo({ top: Math.max(0, paper.offsetTop + y - 16), behavior: "smooth" });
  }

  // ---------- ribbon: tabs like a word processor ----------
  const btn = rbButton;
  const group = rbGroup;

  // Insert: every section, always there; a section you have gets one more entry
  const insertGroup = h("div.ed-rb-items");
  function refreshInsert() {
    if (!insertGroup.isConnected) return;
    insertGroup.replaceChildren(...SECTIONS.map((x) => {
      const has = (doc()[x.key] || []).length;
      return btn(SECTION_ICONS[x.key] || "plus", x.label, () => {
        sync();
        addItem(x.key, false);
        requestAnimationFrame(() => {
          const last = [...page.querySelectorAll(`.ed-doc-entry[data-section="${x.key}"]`)].at(-1);
          last?.scrollIntoView({ behavior: "smooth", block: "center" });
          placeCaret(last?.querySelector(".ed-doc-text"));
        });
      }, { title: has ? `Add a ${x.noun} to ${x.label}` : `Add ${x.label}` });
    }));
  }
  // ---------- themes: this site's look, or any official JSON Resume theme ----------
  const labelOf = (n) => (n === OWN_THEME.name ? OWN_THEME.label : CURATED_THEMES.find((t) => t.name === n)?.label || themeLabel(n));
  const themeNow = h("span.ed-theme-now-name");
  const themePic = h("span.ed-theme-pick-pic");
  const picOf = (n) => (n === OWN_THEME.name ? "/assets/images/themes/mz-portfolio-default.webp" : OFFICIAL_THEMES.includes(n) ? themeThumbnail(n) : "");
  function showPic(n) {
    const src = picOf(n);
    themePic.replaceChildren(src
      ? h("img", { src, alt: "", decoding: "async", onerror: (e) => e.target.replaceWith(svgIcon(ICONS.palette)) })
      : svgIcon(ICONS.palette));
  }
  const showTheme = () => {
    themeNow.textContent = labelOf(themeOf());
    showPic(themeOf());
    resetBtn.hidden = !readOnly || themeOf() === theme;
  };
  function chooseTheme(name) {
    if (readOnly) {
      viewTheme = name;
      setThemeParam(name);
      onThemeChange(name);
    } else {
      // two places: this site (mz-config resume.theme) and resume.json (meta.theme, what the registry uses)
      const json = jsonTheme();
      const site = themeOf();
      if (themeScope === "site" || name === OWN_THEME.name) {
        setCfg(["resume", "theme"], name === (json || OWN_THEME.name) ? "" : name);
      } else {
        ed.resume.meta = { ...(ed.resume.meta || {}), theme: name };
        // resume.json only: this site keeps what it shows now
        setCfg(["resume", "theme"], themeScope === "json" && site !== name ? site : "");
      }
      changed();
    }
    showTheme();
    if (mode === "preview") renderPreview();
    else stats();
  }
  // where a pick goes: this site, resume.json, or both (remembered)
  let themeScope = ["site", "json", "both"].includes(remember("mz-theme-scope")) ? remember("mz-theme-scope") : "site";
  const jsonTheme = () => (typeof doc().meta?.theme === "string" ? doc().meta.theme.trim() : "");
  // the theme the resume itself names: one click back to it
  const defaultTheme = () => (readOnly ? theme : null);
  const resetBtn = btn("undo", "Default theme", () => chooseTheme(defaultTheme()), { keep: false, title: "Back to the theme this resume comes with" });
  let gallery = null;
  // drawn themes, kept while the content stays the same
  const peekCache = new Map();
  let peekFor = null;
  function openThemes() {
    if (gallery) return gallery.close(); // the Themes button toggles it
    const current = themeOf();
    const key = JSON.stringify(doc());
    if (key !== peekFor) { peekCache.clear(); peekFor = key; }
    const search = h("input.input.ed-theme-search", { type: "search", placeholder: `Search ${OFFICIAL_THEMES.length + 1} themes`, "aria-label": "Search themes", autocomplete: "off" });
    const thumb = (name) => h("img", { src: themeThumbnail(name), alt: "", loading: "lazy", decoding: "async", onerror: (e) => e.target.replaceWith(h("span.ed-theme-noimg", svgIcon(ICONS.doc))) });
    const card = (name, label, pic) => h(`button.ed-theme-card${name === defaultTheme() ? ".is-default" : ""}`, {
      type: "button", "aria-pressed": String(name === current), dataset: { name, q: `${name} ${label}`.toLowerCase() },
      onclick: () => (touch ? showSheet(name) : (chooseTheme(name), close())),
    }, pic, h("span.ed-theme-name", label), name === defaultTheme() ? h("span.ed-theme-badge", "Default") : null,
      readOnly ? null : h("span.ed-theme-where"));
    // which card is where: "This site" and "resume.json" tags, and what the scope allows
    const markCards = () => panel.querySelectorAll(".ed-theme-card").forEach((c) => {
      const n = c.dataset.name, tags = [];
      if (n === themeOf()) tags.push("mz-portfolio");
      if (n === (jsonTheme() || "")) tags.push("jsonresume");
      const w = c.querySelector(".ed-theme-where");
      if (w) w.replaceChildren(...tags.map((t) => h("span", t)));
      c.setAttribute("aria-pressed", String(themeScope === "json" ? n === jsonTheme() : n === themeOf()));
      // the registry can't draw this site's own theme
      const own = n === OWN_THEME.name && themeScope !== "site";
      c.disabled = own;
      c.title = own ? "jsonresume can't show mz-portfolio Default: choose mz-portfolio above to use it" : "";
    });
    const odd = [...new Set([current, defaultTheme()])].filter((n) => n && n !== OWN_THEME.name && !OFFICIAL_THEMES.includes(n));
    const extra = odd.map((n) => card(n, labelOf(n), h("span.ed-theme-noimg", svgIcon(ICONS.doc))));
    const ownPic = h("img", { src: "/assets/images/themes/mz-portfolio-default.webp", alt: "", decoding: "async" });
    const ownGrid = h("div.ed-theme-grid.is-own", { role: "list" }, card(OWN_THEME.name, OWN_THEME.label, ownPic));
    const grid = h("div.ed-theme-grid", { role: "list" },
      ...extra,
      ...OFFICIAL_THEMES.map((n) => card(n, labelOf(n), thumb(n))));
    const extHead = h("h3.ed-theme-heading", "External themes");
    const extNote = h("p.ed-theme-note", "Official JSON Resume themes, drawn by jsonresume.org from your published resume.");
    const empty = h("p.ed-theme-empty", { hidden: true }, "No theme by that name.");
    search.addEventListener("input", () => {
      const q = search.value.trim().toLowerCase();
      let shown = 0;
      for (const g of [ownGrid, grid]) {
        let inGroup = 0;
        for (const c of g.children) {
          c.hidden = !!q && !c.dataset.q.includes(q);
          if (!c.hidden) inGroup++;
        }
        g.hidden = !inGroup;
        shown += inGroup;
      }
      extHead.hidden = extNote.hidden = grid.hidden;
      empty.hidden = shown > 0;
    });
    const scopeBtns = [["site", "mz-portfolio"], ["json", "jsonresume"], ["both", "Both"]].map(([k, label]) => h("button.ed-theme-scope-btn", {
      type: "button", role: "radio", "aria-checked": String(k === themeScope),
      onclick: () => { themeScope = k; remember("mz-theme-scope", k); scopeBtns.forEach((b, i) => b.setAttribute("aria-checked", String(["site", "json", "both"][i] === k))); scopeHint(); markCards(); },
    }, label));
    const hint = h("span.ed-theme-scope-hint");
    const scopeHint = () => {
      const json = jsonTheme();
      hint.textContent = {
        site: "Only how your resume looks on mz-portfolio. jsonresume keeps " + (json ? labelOf(json) : "no theme") + ".",
        json: "The theme saved in your resume.json, used by jsonresume.org and other tools. mz-portfolio keeps " + labelOf(themeOf()) + ".",
        both: "mz-portfolio and jsonresume use the same theme.",
      }[themeScope];
    };
    scopeHint();
    const scopeBar = readOnly ? null : h("div.ed-theme-scope", h("span.ed-theme-scope-label", "Apply to"),
      h("div.ed-theme-scope-seg", { role: "radiogroup", "aria-label": "Apply the theme to" }, ...scopeBtns), hint);
    const panel = h("div.ed-theme-gallery", { role: "dialog", "aria-label": "Choose a theme" },
      h("div.ed-theme-head", h("strong", "Themes"), search,
        h("button.ed-doc-btn.is-icon", { type: "button", "aria-label": "Close themes", title: "Close", onclick: () => close() }, svgIcon(ICONS.close))),
      scopeBar, ownGrid, extHead, extNote, grid, empty);
    markCards();
    // a live look beside the gallery: rest on a card for a moment to see your resume in it
    // one picture: a desktop monitor (drawn 1200px wide) with a phone (390px) in front of it
    const device = (kind, w, label) => {
      const frame = h("iframe.ed-theme-peek-frame", { title: `${label} preview`, sandbox: "allow-same-origin", scrolling: "no", tabindex: "-1", "aria-hidden": "true" });
      const screen = h("div.ed-theme-peek-screen", frame);
      const el = h(`div.ed-theme-device.is-${kind}`, { role: "img", "aria-label": `${label} preview` }, h("div.ed-theme-device-body", screen));
      return { el, frame, screen, w };
    };
    const desk = device("desktop", 1200, "Desktop");
    const mobile = device("phone", 390, "Phone");
    const peekPic = h("img.ed-theme-peek-pic", { alt: "", hidden: true, decoding: "async" });
    const mock = h("div.ed-theme-mock", desk.el, mobile.el);
    const peekBox = h("div.ed-theme-peek-box", mock, peekPic);
    const peekName = h("strong");
    const peekNote = h("span.ed-theme-peek-note");
    let peekTimer = null, peekToken = 0, peeking = "";
    // the look as on a desktop screen (themes fold to one column below ~900px)
    const applyBtn = h("button.btn.btn-primary.ed-theme-peek-apply", { type: "button", onclick: () => { if (peeking && !applyBtn.disabled) { chooseTheme(peeking); close(); } } }, "Apply");
    const backBtn = h("button.ed-doc-btn.is-icon.ed-theme-peek-back", { type: "button", title: "Back to themes", "aria-label": "Back to themes", onclick: () => hideSheet() }, svgIcon(ICONS.arrowLeft));
    const peek = h("aside.ed-theme-peek", { "aria-live": "polite" },
      h("div.ed-theme-peek-head", backBtn, h("div.ed-theme-peek-title", peekName, peekNote), applyBtn), peekBox);
    // phones and touch: tapping a card opens its preview full screen, with Apply
    const touch = !matchMedia("(min-width: 1100px) and (hover: hover)").matches;
    function showSheet(name) {
      peek.classList.add("is-sheet");
      if (!peek.isConnected) dialog.appendChild(peek);
      peeking = "";
      showPeek(name);
      applyBtn.focus();
    }
    function hideSheet() {
      peek.classList.remove("is-sheet");
      peek.remove();
      peeking = "";
    }
    function showPeek(name) {
      if (!peek.isConnected || name === peeking) return;
      peeking = name;
      const mine = ++peekToken;
      const isNow = name === current;
      peekName.textContent = labelOf(name);
      peekNote.textContent = isNow ? "Current" : touch ? "Preview" : "Preview · click to apply";
      applyBtn.disabled = isNow || panel.querySelector(`.ed-theme-card[data-name="${CSS.escape(name)}"]`)?.disabled;
      peek.classList.add("is-loading");
      const got = peekCache.get(name) || renderResume(prune(structuredClone(doc())), name, { login: regLogin() }).then((r) => (r.theme === name || name === OWN_THEME.name ? { html: r.html, official: !!r.official } : { pic: picOf(name), notice: r.notice }));
      peekCache.set(name, got);
      got.then(({ html, pic, notice, official }) => {
        if (mine !== peekToken) return;
        peekPic.hidden = !pic;
        mock.hidden = !!pic;
        if (pic) {
          // jsonresume.org can't draw it for this resume yet: its sample picture instead
          peekPic.src = pic;
          peekNote.textContent = `${isNow ? "Current" : "Sample picture"} — ${notice.replace(/, so it's shown in this site's look\.|; until then it's shown in this site's look\./, ".")}`;
          peek.classList.remove("is-loading");
          return;
        }
        if (official) peekNote.textContent += " · from your published resume";
        let left = 2;
        for (const d of [desk, mobile]) {
          // laid out at the device's width before it loads, then scaled into its screen
          Object.assign(d.frame.style, { width: `${d.w}px`, height: `${d.w * 2}px`, transform: "" });
          d.frame.onload = () => {
            if (mine !== peekToken) return;
            // just the top of the page, like a screenshot
            const scale = d.screen.clientWidth / d.w;
            Object.assign(d.frame.style, { height: `${Math.ceil(d.screen.clientHeight / scale)}px`, transform: `scale(${scale})` });
            if (!--left) peek.classList.remove("is-loading");
          };
          d.frame.srcdoc = html;
        }
      }).catch(() => { if (mine === peekToken) { peekNote.textContent = "Couldn't draw this one"; peek.classList.remove("is-loading"); } });
    }
    const peekSoon = (name, ms = 450) => { clearTimeout(peekTimer); peekTimer = setTimeout(() => showPeek(name), ms); };
    const cardOf = (e) => e.target.closest?.(".ed-theme-card:not(:disabled)");
    const onOver = (e) => { const c = cardOf(e); if (c) peekSoon(c.dataset.name); };
    // moving onto the preview keeps it; anywhere else goes back to the current theme
    const onAway = (e) => { if (!(e.relatedTarget instanceof Node && peek.contains(e.relatedTarget))) peekSoon(current, 250); };
    panel.addEventListener("pointerover", onOver);
    panel.addEventListener("focusin", (e) => { const c = cardOf(e); if (c) peekSoon(c.dataset.name, 250); });
    panel.addEventListener("pointerleave", onAway);
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (peek.classList.contains("is-sheet")) hideSheet();
      else close();
    };
    // a click anywhere outside the gallery closes it (the Themes button toggles it)
    const onOutside = (e) => {
      if (!panel.contains(e.target) && !peek.contains(e.target) && !themesBtn.contains(e.target)) close(false);
    };
    function close(refocus = true) {
      clearTimeout(peekTimer);
      peekToken++;
      peek.remove();
      panel.remove();
      gallery = null;
      dialog.removeEventListener("keydown", onKey, true);
      dialog.removeEventListener("pointerdown", onOutside, true);
      if (refocus) themesBtn.focus();
    }
    dialog.addEventListener("keydown", onKey, true);
    dialog.addEventListener("pointerdown", onOutside, true);
    dialog.appendChild(panel);
    // only where there's room beside the gallery, and only with a pointer that can rest
    if (matchMedia("(min-width: 1100px) and (hover: hover)").matches) {
      panel.classList.add("has-peek");
      dialog.appendChild(peek);
      showPeek(current);
    }
    gallery = { close };
    // "External themes" sticks just under the search bar
    panel.style.setProperty("--theme-head-h", `${panel.querySelector(".ed-theme-head").offsetHeight}px`);
    search.focus();
    grid.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "center" });
  }
  // one button, like Word's Design → Themes: the current theme's picture, its name and a ▾
  const themesBtn = h("button.ed-doc-btn.is-big.ed-theme-pick", { type: "button", title: "Choose a theme", "aria-haspopup": "dialog", onclick: openThemes },
    themePic, h("span.ed-theme-pick-label", themeNow, h("span.ed-theme-caret", { "aria-hidden": "true" }, "▾")));
  const themeGroup = group("Theme", themesBtn, resetBtn);
  // the mode (Edit · Preview) is the window's switch, in the title bar
  let modeSet = null;
  const showModeBtn = () => modeSet?.set(mode);
  function setZoom(z, keepFit = false) {
    if (!keepFit) { fitMode = ""; remember("mz-doc-fit", ""); }
    zoom = Math.min(5, Math.max(0.1, Math.round(z * 100) / 100));
    remember("mz-doc-zoom", String(zoom));
    zoomRange.value = String(toSlider(zoom));
    zoomRange.setAttribute("aria-valuetext", `${Math.round(zoom * 100)}%`);
    showPct();
    [...fitBtns, ...fitRibbon].forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.fit === fitMode || (b.dataset.fit === "actual" && !fitMode && zoom === 1))));
    actualBtn.setAttribute("aria-pressed", String(!fitMode && zoom === 1));
    page.style.zoom = phone() || zoom === 1 ? "" : String(zoom);
    sheets();
    fit();
  }
  /** Fit page / Fit width stay on while the window changes size, as in Acrobat. */
  const fitZoom = (m) => {
    const w = (canvas.clientWidth - 40) / sheet.w;
    return m === "page" ? Math.min(w, (canvas.clientHeight - 40) / sheet.h) : w;
  };
  function setFit(m) {
    fitMode = m;
    remember("mz-doc-fit", m);
    setZoom(fitZoom(m), true);
    goToSheet(curSheet);
  }
  function refit() {
    if (!fitMode || phone() || !canvas.clientWidth) return;
    const z = fitZoom(fitMode);
    if (Math.abs(z - zoom) > 0.01) setZoom(z, true);
  }
  const actualBtn = btn("actualSize", "Actual size", () => setZoom(1), { big: true, keep: false, title: "100%, the real size", keys: "zoom100" });
  const fitRibbon = [
    btn("fitPage", "Fit page", () => setFit("page"), { keep: false, title: "The whole page in view" }),
    btn("fitWidth", "Fit width", () => setFit("width"), { keep: false, title: "The page fills the width" }),
  ];
  fitRibbon[0].dataset.fit = "page";
  fitRibbon[1].dataset.fit = "width";
  const zoomGroup = group("Zoom", actualBtn, ...fitRibbon, btn("minus", "Zoom out", () => stepZoom(-1), { keep: false }), btn("plus", "Zoom in", () => stepZoom(1), { keep: false }));
  // View → Page size, for visitors: the paper in their printer (the owner sets it in the Print tab)
  const inches = (px) => (px / 96).toFixed(2).replace(/\.?0+$/, "");
  const sizeMenu = dropdown({
    button: h("button.ed-doc-btn.is-big", { type: "button", title: "Page size" }, svgIcon(ICONS.file), h("span", "Size ▾")),
    label: "Page size",
    className: ".ed-size-menu",
    items: Object.entries(PAPER).map(([k, x]) => ({
      label: h("span.ed-size-item", { dataset: { paper: k } }, h("strong", x.label), h("small", `${inches(x.w)} × ${inches(x.h)} in`)),
      onclick: () => setPaper(k),
    })),
  });
  const markSize = () => sizeMenu.querySelectorAll(".ed-size-item").forEach((el) => {
    const on = el.dataset.paper === layoutNow().paper;
    el.closest(".account-item")?.classList.toggle("is-current", on);
    el.closest(".account-item")?.setAttribute("aria-current", on ? "true" : "false");
  });
  markSize();
  const paperGroup = group("Page setup", sizeMenu);
  function setPaper(k) {
    remember("mz-doc-paper", k);
    markSize();
    paperChanged();
  }
  /** The paper (or its orientation) changed: the sheets on screen, the preview and the page count follow. */
  function paperChanged() {
    sheet = sheetOf(layoutNow());
    paperVars();
    measure.style.width = `${sheet.w}px`;
    sheets();
    fit();
    stats();
  }
  // View → Show: checkboxes, as Word does
  // the window every editor shares: title bar, ribbon, navigation (Sections or Pages) and status bar
  const win = createDocWindow({
    app: "Resume",
    keys: "resume",
    escCloses: readOnly, // the viewer is a preview: Esc closes it
    nav: { id: "ed-doc-nav-panel", key: "mz-doc-nav", topLabel: "Sections and pages", railClick: (e) => railClick("bookmarks")(e), onToggle: () => showNavView() },
  });
  modeSet = readOnly ? null : win.modes({
    options: [
      { key: "edit", label: "Edit", icon: "pencil", title: "Edit the page" },
      { key: "preview", label: "Preview", icon: "eye", title: tip("print", "As it prints, in the chosen theme") },
    ],
    value: mode,
    onChange: (k) => setMode(k),
  });
  const showGroup = () => group("Show", ...win.show);
  const navToggleRail = win.railBtn;
  const printNow = async () => {
    if (mode !== "preview") await setMode("preview");
    await loadPdfLink();
    if (pdfLink?.pass && canLink()) {
      try {
        const before = pdfLink.pass;
        pdfLink.pass = await showWorking(pdfLink.access.renewResumePass(pdfValues(), before));
        if (pdfLink.pass.id !== before.id) await renderPreview();
      } catch {
        pdfLink = null; // read again next time; never a link that may have ended, or shows something else than the PDF
        toast("This PDF has your normal portfolio link: the private one couldn't be renewed. Check your connection, then print again.", "error");
        await renderPreview();
      }
    }
    await printLayout.print();
  };
  const clip = {
    cut: () => document.execCommand("cut"),
    copy: () => document.execCommand("copy"),
    paste: async () => {
      try {
        paste(await navigator.clipboard.readText());
      } catch {
        toastLike("Your browser keeps the clipboard private here: press Ctrl+V (⌘V) to paste.");
      }
    },
  };
  const toastLike = (msg) => { statusNote.textContent = msg; setTimeout(() => (statusNote.textContent = ""), 5000); };

  let lastField = null;
  const blockOf = () => (lastField?.isConnected ? lastField.closest(".ed-doc-entry, .ed-doc-profile") : null);
  const sectionOf = (block) => SECTIONS.find((x) => x.key === block?.dataset.section);
  const entryBtn = (icon, label, run, cls = "") => h(`button.ed-doc-btn${cls}`, { type: "button", title: label, "aria-label": label, disabled: true, onclick: () => run(blockOf()) }, svgIcon(ICONS[icon]), h("span", label));
  const entryLabel = h("span.ed-rb-caption.ed-doc-entry-label", "Entry");
  const newBtn = h("button.ed-doc-btn", { type: "button", disabled: true, onclick: () => { const b = blockOf(); if (b) { sync(); newEntry(b); } } }, svgIcon(ICONS.plus), h("span", "New entry"));
  const bulletBtn = entryBtn("list", "New bullet", (b) => {
    const ul = b?.querySelector("ul.ed-doc-bullets");
    if (!ul) return;
    const li = lastField?.matches("li") && ul.contains(lastField) ? lastField : ul.lastElementChild;
    const n = li.textContent.trim() ? newLi(ul) : li;
    if (n !== li) li.after(n);
    ul.classList.remove("is-empty");
    placeCaret(n, 0);
  });
  const upBtn = entryBtn("chevronUp", "Move up", (b) => b && shift(b, -1));
  const downBtn = entryBtn("chevronDown", "Move down", (b) => b && shift(b, 1));
  const dupBtn = entryBtn("copy", "Duplicate", (b) => {
    if (!b?.matches(".ed-doc-entry")) return;
    const items = doc()[b.dataset.section];
    const i = Number(b.dataset.index);
    items.splice(i + 1, 0, structuredClone(items[i]));
    changed();
    placeCaret(page.querySelector(`.ed-doc-entry[data-section="${b.dataset.section}"][data-index="${i + 1}"] .ed-doc-text`), "end");
  });
  const delBtn = entryBtn("trash", "Delete entry", (b) => {
    if (!b) return;
    const prev = allFields()[allFields().indexOf(b.querySelector(".ed-doc-text")) - 1];
    const back = prev && !prev.matches("li") ? { path: prev.dataset.path, at: "end" } : null;
    removeBlock(b);
    if (back) restoreCaret(back);
  }, ".is-danger");
  const sectionDelBtn = entryBtn("trash", "Remove section", (b) => {
    const key = b?.dataset.section;
    if (!key) return;
    delete doc()[key];
    changed();
    placeCaret(page.querySelector(".ed-doc-summary"), "end");
  }, ".is-danger");
  function shift(b, d) {
    const list = b.matches(".ed-doc-profile") ? doc().basics?.profiles : doc()[b.dataset.section];
    const i = Number(b.dataset.index);
    const j = i + d;
    if (!list || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    changed();
    const sel = b.matches(".ed-doc-profile") ? `.ed-doc-profile[data-index="${j}"]` : `.ed-doc-entry[data-section="${b.dataset.section}"][data-index="${j}"]`;
    placeCaret(page.querySelector(`${sel} .ed-doc-text`), "end");
  }
  function refreshEntryBar(f) {
    if (f) lastField = f;
    const b = blockOf();
    const isLink = b?.matches(".ed-doc-profile");
    const real = isLink ? (doc().basics?.profiles?.length || 0) : (doc()[b?.dataset.section]?.length || 0);
    const i = Number(b?.dataset.index);
    const noun = isLink ? "link" : sectionOf(b)?.noun || "entry";
    entryLabel.textContent = b ? (isLink ? "Link" : sectionOf(b)?.label || "Entry") : "Entry";
    newBtn.lastChild.textContent = `New ${noun}`;
    newBtn.disabled = !b;
    bulletBtn.disabled = !b?.querySelector("ul.ed-doc-bullets");
    upBtn.disabled = !b || i <= 0 || i >= real;
    downBtn.disabled = !b || i >= real - 1;
    dupBtn.disabled = !b || isLink || i >= real;
    delBtn.disabled = !b || i >= real;
    delBtn.title = delBtn.ariaLabel = `Delete ${noun}`;
    const sec = sectionOf(b);
    sectionDelBtn.disabled = !sec;
    sectionDelBtn.lastChild.textContent = sectionDelBtn.title = sec ? `Remove ${sec.label}` : "Remove section";
    refreshParts();
  }
  // Insert: the parts this entry (or the header) doesn't have yet; filled ones are on the page already
  const partsItems = h("div.ed-rb-items");
  const partsCaption = h("span.ed-rb-caption", "Add to this entry");
  const partsGroup = h("div.ed-rb-group", { role: "group", "aria-label": "Add to this entry" }, partsItems, partsCaption);
  const PART_ICONS = { url: "link", date: "clock", list: "list", email: "mail", textarea: "doc" };
  const newProfile = () => {
    const b = doc().basics?.profiles?.length ? page.querySelector(".ed-doc-profile:last-of-type") : null;
    if (b) return (sync(), newEntry(b));
    const virtual = page.querySelector(".ed-doc-profile .ed-doc-text");
    virtual?.closest(".ed-doc-head")?.classList.add("is-active");
    placeCaret(virtual, 0);
  };
  /** A field's name (its label in the resume schema), not its placeholder. */
  function partLabel(el) {
    const path = JSON.parse(el.dataset.path || "[]");
    const key = path.at(-1);
    if (path[0] === "basics") {
      if (path[1] === "profiles") return key === "network" ? "Link name" : "Link address";
      const f = (path[1] === "location" ? LOCATION_FIELDS : BASICS_FIELDS).find(([k]) => k === key);
      return f ? f[1].replace(/ \(.*/, "") : key;
    }
    const f = SECTIONS.find((x) => x.key === path[0])?.fields.find(([k]) => k === key);
    return f ? f[1].replace(/ \(.*/, "") : String(key);
  }
  function refreshParts() {
    const b = blockOf();
    const entryEl = b?.matches(".ed-doc-entry") ? b : null;
    const scope = entryEl || page.querySelector(".ed-doc-head");
    const s = sectionOf(entryEl);
    partsCaption.textContent = s ? `Add to this ${s.noun}` : "Add to the header";
    const seen = new Set();
    const items = [];
    for (const el of scope ? scope.querySelectorAll(".ed-doc-text.is-opt.is-empty:not(li), ul.ed-doc-bullets") : []) {
      if (el.closest(".ed-doc-profile")) continue;
      const isList = el.matches("ul");
      const path = JSON.parse(el.dataset.path || "[]");
      const label = isList ? "Bullet point" : path[1] === "location" ? "Location" : partLabel(el);
      if (seen.has(label)) continue;
      seen.add(label);
      const kind = isList || el.dataset.list ? "list" : el.dataset.multi ? "textarea" : el.dataset.kind;
      items.push(btn(PART_ICONS[kind] || "plus", label, () => {
        if (isList) {
          const last = el.lastElementChild;
          if (last?.textContent.trim()) {
            const n = newLi(el);
            last.after(n);
            el.classList.remove("is-empty");
            return placeCaret(n, 0);
          }
          return placeCaret(last, 0);
        }
        scope.classList.add("is-active");
        placeCaret(el, "end");
      }));
    }
    if (!entryEl) items.push(btn("link", "Profile link", newProfile, { title: "Add a link such as LinkedIn or GitHub" }));
    partsItems.replaceChildren(...(items.length ? items : [h("span.ed-rb-empty", "Everything is filled in")]));
  }
  const sectionMenu = dropdown({
    button: h("button.ed-doc-btn.is-big", { type: "button" }, svgIcon(ICONS.layers), h("span", "Section ▾")),
    label: "Add a section or an entry to one",
    className: ".ed-doc-section-menu",
    head: h("div.ed-sec-menu-head", "Add a section, or an entry to one you have"),
    items: SECTIONS.map((x) => ({ label: x.label, icon: SECTION_ICONS[x.key] || "plus", onclick: () => {
      sync();
      addItem(x.key, false);
      requestAnimationFrame(() => {
        const last = [...page.querySelectorAll(`.ed-doc-entry[data-section="${x.key}"]`)].at(-1);
        last?.scrollIntoView({ behavior: "smooth", block: "center" });
        placeCaret(last?.querySelector(".ed-doc-text"));
      });
    } })),
  });

  const big = { big: true };
  newBtn.classList.add("is-big");
  // ---------- the page as it prints: drawn in the preview, laid out by print-layout.js ----------
  const frame = h("iframe.ed-re-frame", { title: "Print preview", sandbox: "allow-same-origin allow-modals" });
  const paper = h("div.ed-re-paper", frame);
  // the owner lays the print out (Print tab); visitors get it as it is
  const printLayout = createPrintLayout({
    frame,
    paper,
    layout: layoutNow,
    save: readOnly ? null : (patch) => {
      for (const [k, v] of Object.entries(patch)) setCfg(["resume", "layout", k], v);
      changed({ key: `resume.layout.${Object.keys(patch).join(".")}` });
      if ("paper" in patch || "orient" in patch) paperChanged();
      else stats();
    },
    flags: flagsNow,
    saveFlags: readOnly ? null : (next) => {
      const all = { ...(normalizeConfig(doc().meta || {}).config.resume.layout.blocks || {}) };
      if (Object.keys(next).length) all[themeOf()] = next;
      else delete all[themeOf()];
      setCfg(["resume", "layout", "blocks"], all);
      changed({ key: "resume.layout.blocks" });
      stats();
    },
    header: () => doc().basics?.name || "",
    headerLabel: "Name on each page",
    onPages: (n) => {
      previewSheets = n;
      thumbsLater();
      requestAnimationFrame(markThumb);
    },
  });
  const privateBtn = btn("lock", "Private details", () => {
    withPrivate = !withPrivate;
    showPrivate();
    if (mode === "preview") renderPreview();
  }, { big: true, keep: false, title: "Print the contact details visitors only get on request" });
  const linkBtn = btn("link", "Private link", async () => {
    linkBtn.disabled = true;
    try {
      await (pdfLink.pass ? stopPdfLink() : startPdfLink());
    } catch (e) {
      toast(e.message, "error");
    }
    showPrivate();
    if (mode === "preview") renderPreview();
  }, { big: true, keep: false, title: "Your portfolio link in the PDF also shows the contact details that are in the PDF" });
  const privateGroup = group("Contact", privateBtn, linkBtn);
  async function startPdfLink() {
    const what = contactList(Object.keys(pdfValues()));
    const { html } = await renderResume(toDraw(), themeOf());
    if (linksWithPass(html, (href) => isThisPortfolio(href, pdfLink.home), { id: "", key: "" }) === html) {
      throw new Error("Your resume doesn't link to your portfolio yet. Add its address as your website, then switch this on.");
    }
    if (!await ask(`Show your ${what} to people who have the PDF?`, `When they click your portfolio link in the PDF, the page shows your ${what} too, with nothing to fill in. The PDF already has it, and looks the same. It works for 90 days after the last PDF you make, and you can end it any time.`, "Switch on")) return;
    pdfLink.pass = await showWorking(pdfLink.access.renewResumePass(pdfValues(), null));
    toast("On. It's in every PDF you make from now on.");
  }
  async function stopPdfLink() {
    if (!await ask("End the link in your PDF?", "PDFs you already sent open your normal page again, within a few minutes.", "End it")) return;
    await showWorking(pdfLink.access.endPass(pdfLink.pass.id));
    pdfLink.pass = null;
    toast("Ended.");
  }
  /** Is it on? Read once, when the Print tab or a print needs it. */
  async function loadPdfLink() {
    if (pdfLink || !canLink()) return;
    try {
      const [access, { myPortfolioPath }] = await Promise.all([import("../contact-access.js"), import("../storage.js")]);
      pdfLink = { access, home: myPortfolioPath(), pass: await access.resumePass() };
    } catch {
      return; // offline: the button waits, and a print has the normal link
    }
    showPrivate();
    if (pdfLink.pass && mode === "preview") await renderPreview();
  }
  function showPrivate() {
    privateGroup.hidden = !asked().length;
    privateBtn.setAttribute("aria-pressed", String(withPrivate));
    linkBtn.hidden = readOnly || !ed.user || !isPublished(ed.source) || !Object.keys(askedValues()).length;
    linkBtn.disabled = !pdfLink || !withPrivate;
    linkBtn.setAttribute("aria-pressed", String(Boolean(pdfLink?.pass && withPrivate)));
  }
  showPrivate();
  const TABS = [
    ["home", "Home", [
      group("Clipboard", btn("paste", "Paste", clip.paste, big), btn("cut", "Cut", clip.cut), btn("copy", "Copy", clip.copy)),
      group("Undo", btn("undo", "Undo", () => undo(), { keys: "undo" }), btn("redo", "Redo", () => redo(), { keys: "redo" })),
      group(entryLabel, newBtn, bulletBtn, upBtn, downBtn, dupBtn, delBtn),
      group("Section", sectionDelBtn),
      themeGroup,
    ]],
    ["insert", "Insert", [
      partsGroup,
      group("Sections", sectionMenu),
    ]],
    ["view", "View", [
      showGroup(),
      zoomGroup,
    ]],
    ["print", "Print", [
      group("Print", btn("print", "Print / PDF", printNow, { big: true, keep: false, keys: "print" })),
      privateGroup,
      ...printLayout.groups,
      group("Export", btn("download", "resume.json", () => download(), { big: true, keep: false, title: "Download your resume as resume.json" })),
    ]],
  ];
  // resume.json is offered only to its owner, in the editor
  const download = () => {
    const url = URL.createObjectURL(new Blob([`${JSON.stringify(exportFile(prune(structuredClone(doc()))), null, 2)}\n`], { type: "application/json" }));
    const a = h("a", { href: url, download: "resume.json", rel: "noopener" });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  if (readOnly) {
    TABS.splice(0, TABS.length,
      ["home", "Home", [
        themeGroup,
        allowPrint ? group("Print", btn("print", "Print / Save as PDF", printNow, { big: true, keep: false })) : null,
      ].filter(Boolean)],
      ["view", "View", [showGroup(), paperGroup, zoomGroup]]);
  }
  const rb = win.ribbon({
    tabs: TABS,
    storageKey: readOnly ? "mz-doc-view" : "mz-doc",
    // the editing tabs bring the page back from the preview
    // the Print tab shows the page as it prints
    onSelect: (k) => {
      if (readOnly) return;
      if (k === "print") {
        showPrivate();
        loadPdfLink();
      }
      if (mode === "preview" && (k === "home" || k === "insert")) setMode("edit");
      else if (k === "print" && mode !== "preview") setMode("preview");
    },
  });
  const panels = rb.panels;
  // an editing tool used during the preview: show the page again first
  panels.forEach((x, i) => !readOnly && ["home", "insert"].includes(TABS[i][0]) && x.addEventListener("click", (e) => {
    if (mode === "preview" && e.target.closest("button")) setMode("edit");
  }, true));
  // the same save state as the portfolio editor: every change is kept as a draft; Publish puts it online
  const saveState = win.saveState;
  const publishBtn = !readOnly && onPublish ? h("button.btn.btn-primary.ed-doc-publish", { type: "button", title: tip("publish", "Publish your portfolio"), onclick: async () => {
    sync();
    await onPublish();
    showSave();
  } }, "Publish") : null;
  function showSave() {
    if (readOnly) return;
    const [text, tone] = ed.saving ? ["Publishing…", "busy"] : ed.dirty ? ["Draft saved · not published", "warn"] : ["Published", "ok"];
    saveState.textContent = text;
    saveState.dataset.tone = tone;
    if (publishBtn) {
      publishBtn.disabled = !!ed.saving || (!ed.dirty && !!ed.user);
      publishBtn.textContent = ed.saving ? "Publishing…" : !ed.user ? "Sign in to publish" : "Publish";
    }
  }
  const prevStatus = hooks.onStatus;
  if (!readOnly) hooks.onStatus = () => {
    prevStatus();
    queueMicrotask(showSave);
  };

  // ---------- navigation: Bookmarks (sections) or Pages (the sheets), like a PDF reader ----------
  let navView = remember("mz-doc-nav-view") === "pages" ? "pages" : "bookmarks";
  const bookmarkList = h("div.ed-doc-nav-list", { role: "tabpanel", "aria-label": "Sections" });
  const navTitle = h("p.ed-doc-nav-title");
  const pageList = h("div.ed-doc-thumbs", { role: "tabpanel", "aria-label": "Pages" });
  const viewTabs = [["bookmarks", "Sections"], ["pages", "Pages"]].map(([v, label]) => h("button.ed-doc-nav-view", {
    type: "button", role: "tab", dataset: { v }, onclick: () => setNavView(v),
  }, label));
  function setNavView(v) {
    navView = v;
    remember("mz-doc-nav-view", v);
    showNavView();
  }
  function showNavView() {
    viewTabs.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.v === navView)));
    bookmarkList.hidden = navView !== "bookmarks";
    navTitle.textContent = navView === "pages" ? "Pages" : "Sections";
    pageList.hidden = navView !== "pages";
    const open = !dialog?.classList.contains("is-nav-hidden");
    navToggleRail.setAttribute("aria-pressed", String(open && navView === "bookmarks"));
    pagesRail.setAttribute("aria-pressed", String(open && navView === "pages"));
    if (navView === "pages" && open) thumbsLater(0);
  }
  /** A rail button opens its view; pressed again, it closes the panel. */
  const railClick = (v) => () => {
    const open = !dialog.classList.contains("is-nav-hidden");
    if (open && navView === v) return toggleNav(false);
    navView = v;
    remember("mz-doc-nav-view", v);
    toggleNav(true);
    showNavView();
  };
  const pagesRail = h("button.ed-doc-rail-toggle.ed-doc-rail-pages", { type: "button", title: "Pages", "aria-label": "Pages", "aria-controls": "ed-doc-nav-panel", onclick: railClick("pages") }, svgIcon(ICONS.file));

  // thumbnails: each sheet drawn small from what's on screen
  const THUMB_W = 112;
  let editSheets = 1;
  let previewSheets = 1;
  let thumbTimer = null;
  const thumbsLater = (ms = 500) => {
    clearTimeout(thumbTimer);
    thumbTimer = setTimeout(drawThumbs, ms);
  };
  function drawThumbs() {
    if (dialog.classList.contains("is-nav-hidden") || navView !== "pages") return;
    const s = THUMB_W / sheet.w;
    const inPreview = mode === "preview";
    const n = inPreview ? previewSheets : editSheets;
    let html = "";
    if (inPreview) {
      try { html = `<!doctype html>${frame.contentDocument.documentElement.outerHTML}`; } catch { html = ""; }
    }
    const source = inPreview ? null : page.cloneNode(true);
    source?.removeAttribute("contenteditable");
    source?.removeAttribute("id");
    source?.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
    pageList.replaceChildren(...Array.from({ length: n }, (_, k) => {
      const view = h("div.ed-doc-thumb-view", { style: { width: `${sheet.w}px`, height: `${n * (sheet.h + GAP)}px`, transform: `scale(${s}) translateY(${-k * (sheet.h + GAP)}px)` } });
      // the preview's page as it prints (its print rules apply again: they don't come with the HTML)
      if (inPreview) view.appendChild(h("iframe", { srcdoc: html, sandbox: "allow-same-origin", tabindex: "-1", "aria-hidden": "true", title: "", style: { width: `${sheet.w}px`, height: `${n * (sheet.h + GAP)}px` },
        onload: (e) => { try { emulatePrint(e.target.contentDocument, sheet.w); } catch { /* not readable */ } } }));
      else view.appendChild(k === n - 1 ? source : source.cloneNode(true));
      return h("button.ed-doc-thumb", { type: "button", dataset: { k: String(k) }, "aria-label": `Page ${k + 1}`, onclick: () => goToSheet(k) },
        h("span.ed-doc-thumb-paper", { style: { width: `${THUMB_W}px`, height: `${Math.round(sheet.h * s)}px` } }, view),
        h("span.ed-doc-thumb-num", String(k + 1)));
    }));
    markThumb();
  }
  function sheetTop(k) {
    if (mode === "preview") return paper.offsetTop + k * (sheet.h + GAP) * (paper.getBoundingClientRect().width / sheet.w || 1);
    return page.getBoundingClientRect().top - canvas.getBoundingClientRect().top + canvas.scrollTop + k * (sheet.h + GAP) * (Number(page.style.zoom) || 1);
  }
  function goToSheet(k) {
    if (phone()) toggleNav(false);
    canvas.scrollTo({ top: Math.max(0, sheetTop(k) - 16), behavior: "smooth" });
  }
  let curSheet = 0;
  const sheetCount = () => (mode === "preview" ? previewSheets : editSheets);
  function markThumb() {
    const n = mode === "preview" ? previewSheets : editSheets;
    let cur = 0;
    for (let k = 0; k < n; k++) if (canvas.scrollTop + canvas.clientHeight / 3 >= sheetTop(k)) cur = k;
    curSheet = cur;
    if (document.activeElement !== pageInput) pageInput.value = String(cur + 1);
    pageInput.size = Math.max(1, String(n).length);
    pageTotal.textContent = `of ${n}`;
    [...pageList.children].forEach((t, k) => (k === cur ? t.setAttribute("aria-current", "page") : t.removeAttribute("aria-current")));
  }
  function toggleNav(show) {
    win.toggleNav(show);
  }

  // ---------- print preview ----------
  const status = h("p.ed-re-status", { role: "status", "aria-live": "polite" });
  const preview = h("div.ed-doc-preview", { hidden: true }, status, paper);
  function fit() {
    const avail = canvas.clientWidth - 32;
    if (avail <= 0 || preview.hidden) return;
    // a registry theme's page can't be read: it shows as one sheet, and prints as the theme makes it
    printLayout.layout(phone() ? Math.min(1, avail / sheet.w) : zoom);
    if (!printLayout.readable) previewSheets = 1;
    if (!printLayout.readable && frame.srcdoc) status.textContent = "This theme lays out its own pages: page breaks and margins can't be changed here.";
  }
  let token = 0;
  function renderPreview() {
    const mine = ++token;
    status.textContent = "Updating…";
    return renderResume(toDraw(), themeOf(), { login: readOnly ? login : "" }).then((r) => new Promise((done) => {
      if (mine !== token) return done();
      // scripts never run in the preview (no allow-scripts); same-origin only lets this page read it to split it into sheets
      frame.setAttribute("sandbox", "allow-same-origin allow-modals");
      frame.onload = () => {
        // print rules on screen, the blocks found; breaks, margins and scale are laid out in fit()
        printLayout.prepare();
        fit();
        done();
      };
      status.textContent = r.notice || "";
      frame.srcdoc = withPdfLink(r.html);
    })).catch(() => { status.textContent = "The preview couldn't be drawn."; });
  }
  let timer = null;
  const later = () => {
    if (mode !== "preview") return;
    clearTimeout(timer);
    timer = setTimeout(renderPreview, 450);
  };
  function setMode(v) {
    mode = v;
    showModeBtn();
    page.hidden = v !== "edit";
    if (v === "edit") requestAnimationFrame(sheets);
    thumbsLater(v === "edit" ? 300 : 900);
    preview.hidden = v !== "preview";
    dialog.dataset.mode = v;
    return v === "preview" ? renderPreview() : Promise.resolve();
  }

  const canvas = h("main.ed-doc-canvas", page, preview);
  canvas.addEventListener("scroll", () => requestAnimationFrame(markThumb), { passive: true });
  // Ctrl + wheel zooms, as in Word
  canvas.addEventListener("wheel", (e) => {
    if (!e.ctrlKey || phone()) return;
    e.preventDefault();
    stepZoom(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  showPct();
  [...fitBtns, ...fitRibbon].forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.fit === fitMode || (b.dataset.fit === "actual" && !fitMode && zoom === 1))));
  actualBtn.setAttribute("aria-pressed", String(!fitMode && zoom === 1));
  if (zoom !== 1 && !phone()) page.style.zoom = String(zoom);
  // the viewer only closes; the editor goes back to the portfolio (‹) or closes editing altogether (×)
  const closeLabel = readOnly ? "Close the resume" : "Close the editor";
  const editBtn = readOnly && canEdit ? h("button.btn.btn-primary.ed-doc-edit", { type: "button", onclick: () => onEdit() }, svgIcon(ICONS.pencil), "Edit") : null;
  const dialog = win.build({
    actions: [readOnly ? null : saveState, publishBtn, editBtn],
    back: readOnly ? null : { label: "Portfolio", title: "Back to editing the portfolio" },
    close: { label: closeLabel, onclick: readOnly || !onExit ? null : () => onExit() },
    navEl: nav,
    canvas,
    status: [statusPage, where, statusNote, null, statusWords, statusPrint, zoomBar],
    extra: [measure],
    attrs: { "aria-label": readOnly ? `Resume${resume?.basics?.name ? ` — ${resume.basics.name}` : ""}` : "Resume editor", dataset: { mode } },
  });
  const ro = new ResizeObserver(() => {
    refit();
    fit();
    clearTimeout(sheetTimer);
    sheetTimer = setTimeout(sheets, 150);
  });
  ro.observe(canvas);

  // undo/redo and edits made elsewhere redraw the page; typing here doesn't
  if (!readOnly) hooks.onChange = () => {
    prevChange();
    // the paper or its orientation changed (or came back with Ctrl+Z): the sheets follow
    const next = sheetOf(layoutNow());
    if (next.w !== sheet.w || next.h !== sheet.h) paperChanged();
    if (!typing) {
      draw();
      later();
    }
  };
  dialog.addEventListener("close", () => {
    clearTimeout(timer);
    ro.disconnect();
    document.removeEventListener("selectionchange", onSelect);
    clearTimeout(measureTimer);
    if (!readOnly) hooks.onChange = prevChange;
    if (!readOnly) hooks.onStatus = prevStatus;
    dialog.remove();
    if (readOnly) viewer = null;
    else open = null;
    if (readOnly && themeParam()) setThemeParam(null);
    if (readOnly) onClose({ quiet: !!dialog.dataset.quiet });
    else if (!dialog.dataset.quiet) onClose();
  });
  dialog.addEventListener("keydown", (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (readOnly && mod && e.key.toLowerCase() === "p") {
      e.preventDefault();
      if (allowPrint) printNow();
      return;
    }
    // zoom keys, as in Google Docs and Word: Ctrl+0 actual size, Ctrl+= / Ctrl+− in and out (shortcuts.js)
    const zk = !phone() && shortcutFor(e, ["zoom100", "zoomIn", "zoomOut"]);
    if (zk) {
      e.preventDefault();
      if (zk === "zoom100") setZoom(1);
      else stepZoom(zk === "zoomIn" ? 1 : -1);
      return;
    }
    if (readOnly) return;
    if (e.key === "Escape" && mode === "preview" && !dialog.querySelector(".ed-theme-gallery")) {
      e.preventDefault(); // Esc leaves the preview, not the editor
      setMode("edit");
      return;
    }
    const id = shortcutFor(e, ["undo", "redo", "print", "save", "publish"]);
    if (!id) return;
    e.preventDefault();
    if (id === "undo") undo();
    else if (id === "redo") redo();
    else if (id === "print") mode === "preview" ? printLayout.print() : setMode("preview"); // again in the preview, it prints
    else if (id === "save") onSaveDraft?.();
    else if (id === "publish") onPublish?.();
  });

  document.body.appendChild(dialog);
  win.restore();
  draw();
  showTheme();
  showSave();
  dialog.showModal();
  if (readOnly) {
    viewer = dialog;
    dialog.classList.add("is-viewer");
    page.setAttribute("contenteditable", "false");
    page.removeAttribute("role");
    setMode("preview");
    return;
  }
  open = dialog;
  // the viewer stays up until the editor is ready, then gives way
  if (viewer) {
    viewer.dataset.quiet = "1";
    viewer.close();
  }
  requestAnimationFrame(() => placeCaret(page.querySelector(".ed-doc-name"), "end"));
}
