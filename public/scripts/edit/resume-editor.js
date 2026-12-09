// ============================================================================
// RESUME EDITOR — opened from the Resume button while editing, laid out like a
// word processor: a ribbon at the top, a navigation pane at the side and the
// resume as a page you type on. Empty details show as faint placeholders only
// on the entry you're in. "Print preview" shows it in the chosen theme.
// ============================================================================

import { h, svgIcon } from "../utils.js";
import { ICONS } from "../icons.js";
import { selectMenu } from "../ui.js";
import { renderResume, CURATED_THEMES } from "../resume/index.js";
import { getPath, setPath, prune, validateField } from "../editor-core.js";
import { ed, hooks, changed, undo, redo } from "./core.js";
import { normalizeConfig } from "../config.js";
import { SECTIONS, BASICS_FIELDS, LOCATION_FIELDS } from "../template.js";
import { dropdown } from "../account.js";

let open = null;
const PAGE_WIDTH = 816;
const INLINE_LISTS = new Set(["keywords", "roles", "courses"]);

export function openResumeEditor() {
  if (open) return;
  const prevChange = hooks.onChange;
  const themeOf = () => ed.resume.meta?.theme || normalizeConfig(ed.resume.meta || {}).config.resume.theme || "even";
  let typing = false;
  let mode = "edit";

  // ---------- one editable piece of text ----------
  const commit = (path, value, key = path.join(".")) => {
    typing = true;
    setPath(ed.resume, path, value);
    changed({ key: `resume:${key}` });
    typing = false;
    later();
  };
  function text(path, placeholder, { tag = "span", cls = "", optional = true, multiline = false, kind = "text" } = {}) {
    const el = h(`${tag}.ed-doc-text${cls}`, {
      contenteditable: "plaintext-only", spellcheck: kind === "text" ? "true" : "false",
      role: "textbox", "aria-label": placeholder, "aria-multiline": multiline ? "true" : null, dataset: { ph: placeholder, path: path.join(".") },
    });
    el.textContent = String(getPath(ed.resume, path) ?? "");
    const mark = () => el.classList.toggle("is-empty", !el.textContent.trim());
    mark();
    if (optional) el.classList.add("is-opt");
    el.addEventListener("input", () => {
      mark();
      commit(path, el.textContent.trim());
      stats();
    });
    el.addEventListener("blur", () => {
      const err = kind !== "text" && el.textContent.trim() ? validateField(kind, el.textContent.trim()) : "";
      el.toggleAttribute("aria-invalid", !!err);
      el.title = err || "";
    });
    if (!multiline) el.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      nextField(el);
    });
    return el;
  }
  const nextField = (el) => {
    const all = [...page.querySelectorAll(".ed-doc-text")];
    all[all.indexOf(el) + 1]?.focus();
  };

  // bullets: Enter adds one below, Backspace on an empty one removes it
  function bullets(path, placeholder) {
    const list = () => [...(getPath(ed.resume, path) || [])];
    const ul = h("ul.ed-doc-bullets");
    const save = () => commit(path, [...ul.children].map((li) => li.textContent.trim()).filter(Boolean), path.join("."));
    const li = (value) => {
      const el = h("li.ed-doc-text", { contenteditable: "plaintext-only", role: "textbox", "aria-label": placeholder, dataset: { ph: placeholder, path: `${path.join(".")}.${ul.children.length}` } });
      el.textContent = value;
      el.classList.toggle("is-empty", !value);
      el.addEventListener("input", () => {
        el.classList.toggle("is-empty", !el.textContent.trim());
        save();
      });
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          const n = li("");
          el.after(n);
          n.focus();
        } else if (e.key === "Backspace" && !el.textContent && ul.children.length > 1) {
          e.preventDefault();
          const prev = el.previousElementSibling || el.nextElementSibling;
          el.remove();
          save();
          if (prev) caretEnd(prev);
        }
      });
      return el;
    };
    const items = list();
    for (const v of items.length ? items : [""]) ul.appendChild(li(v));
    if (!items.length) ul.classList.add("is-opt", "is-empty");
    return ul;
  }
  // keywords, roles, courses: one line, separated by commas
  function inlineList(path, placeholder) {
    const el = h("span.ed-doc-text.is-opt", { contenteditable: "plaintext-only", role: "textbox", "aria-label": placeholder, dataset: { ph: placeholder, path: path.join(".") } });
    el.textContent = (getPath(ed.resume, path) || []).join(", ");
    el.classList.toggle("is-empty", !el.textContent);
    el.addEventListener("input", () => {
      el.classList.toggle("is-empty", !el.textContent.trim());
      commit(path, el.textContent.split(",").map((s) => s.trim()).filter(Boolean));
    });
    el.addEventListener("keydown", (e) => e.key === "Enter" && (e.preventDefault(), nextField(el)));
    return el;
  }
  const caretEnd = (el) => {
    el.focus();
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  };
  const sep = () => h("span.ed-doc-sep", { "aria-hidden": "true" });

  // ---------- the page ----------
  const page = h("article.ed-doc-page", { "aria-label": "Resume page" });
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
        second ? [h("span.ed-doc-dash", " — "), text([...base, second[0]], second[3] || second[1])] : null),
      dates.length ? h("div.ed-doc-dates",
        text([...base, dates[0][0]], dates[0][1].replace(/ \(.*/, ""), { kind: "date" }),
        dates[1] ? [h("span.ed-doc-dash", " – "), text([...base, dates[1][0]], dates[1][0] === "endDate" ? "Present" : dates[1][1], { kind: "date" })] : null) : null);
    const meta = [...rest.map(([k, l, , ph]) => text([...base, k], ph || l)), ...urls.map(([k, l]) => text([...base, k], l, { kind: "url", cls: ".ed-doc-link" }))];
    const metaLine = meta.length ? h("div.ed-doc-meta", meta.flatMap((m, j) => (j ? [sep(), m] : [m]))) : null;
    const body = [
      ...paras.map(([k, l, , ph]) => text([...base, k], ph || l, { tag: "p", cls: ".ed-doc-para", multiline: true })),
      ...lists.map(([k, l, , ph]) => (INLINE_LISTS.has(k) ? h("p.ed-doc-inline-list", h("span.ed-doc-label", `${l}: `), inlineList([...base, k], "Separate with commas")) : bullets([...base, k], ph?.replace(/One (\w+) per line/, "A $1") || l))),
    ];
    const tools = h("div.ed-doc-tools", { role: "toolbar", "aria-label": `${s.noun} tools` },
      tool("chevronUp", "Move up", i > 0, () => move(s.key, i, i - 1)),
      tool("chevronDown", "Move down", i < count - 1, () => move(s.key, i, i + 1)),
      tool("copy", "Duplicate", true, () => {
        const items = ed.resume[s.key];
        items.splice(i + 1, 0, structuredClone(items[i]));
        changed();
      }),
      tool("trash", `Delete ${s.noun}`, true, () => {
        ed.resume[s.key].splice(i, 1);
        changed();
      }, ".is-danger"));
    return h("div.ed-doc-entry", { dataset: { section: s.key, index: String(i) } }, tools, head, metaLine, ...body);
  }
  const tool = (icon, label, enabled, onclick, cls = "") => h(`button.ed-doc-tool${cls}`, { type: "button", "aria-label": label, title: label, disabled: !enabled, onclick }, svgIcon(ICONS[icon]));
  const move = (key, from, to) => {
    const items = ed.resume[key];
    const [x] = items.splice(from, 1);
    items.splice(to, 0, x);
    changed();
  };
  const addItem = (key, focus = true) => {
    if (!Array.isArray(ed.resume[key])) ed.resume[key] = [];
    ed.resume[key].push({});
    changed();
    if (focus) requestAnimationFrame(() => page.querySelector(`.ed-doc-entry[data-section="${key}"]:last-of-type .ed-doc-text`)?.focus());
  };

  function draw() {
    const b = ed.resume.basics || {};
    const loc = (k) => text(["basics", "location", k], LOCATION_FIELDS.find(([x]) => x === k)[1]);
    const basic = (k, opts = {}) => {
      const [, label, kind, ph] = BASICS_FIELDS.find(([x]) => x === k);
      return text(["basics", k], ph || label, { kind: ["email", "url"].includes(kind) ? kind : "text", ...opts });
    };
    const profiles = (b.profiles || []).map((p, i) => h("span.ed-doc-profile",
      text(["basics", "profiles", i, "network"], "Network", { optional: false }), h("span.ed-doc-dash", ": "),
      text(["basics", "profiles", i, "url"], "https://…", { kind: "url", optional: false, cls: ".ed-doc-link" }),
      tool("close", "Remove link", true, () => { b.profiles.splice(i, 1); changed(); })));
    const header = h("header.ed-doc-head", { id: "doc-basics" },
      text(["basics", "name"], "Your name", { tag: "h1", cls: ".ed-doc-name", optional: false }),
      basic("label", { tag: "p", cls: ".ed-doc-title", optional: false }),
      h("p.ed-doc-contact", [basic("email"), basic("phone"), basic("url", { cls: ".ed-doc-link" }), h("span.ed-doc-loc", loc("city"), ", ", loc("region"), ", ", loc("countryCode"))].flatMap((m, j) => (j ? [sep(), m] : [m]))),
      h("p.ed-doc-contact.ed-doc-profiles", ...profiles,
        h("button.ed-doc-add.is-inline", { type: "button", onclick: () => { ed.resume.basics ||= {}; (ed.resume.basics.profiles ||= []).push({}); changed(); requestAnimationFrame(() => page.querySelector(".ed-doc-profile:last-of-type .ed-doc-text")?.focus()); } }, svgIcon(ICONS.plus), "Link")),
      basic("summary", { tag: "p", cls: ".ed-doc-para.ed-doc-summary", multiline: true, optional: false }));

    const shown = SECTIONS.filter((s) => (ed.resume[s.key] || []).length);
    const sections = shown.map((s) => {
      const items = ed.resume[s.key];
      return h("section.ed-doc-section", { id: `doc-${s.key}` },
        h("h2.ed-doc-h2", s.label, h("button.ed-doc-tool.ed-doc-remove", { type: "button", title: `Remove ${s.label}`, "aria-label": `Remove ${s.label}`, onclick: () => { delete ed.resume[s.key]; changed(); } }, svgIcon(ICONS.trash))),
        items.map((_, i) => entry(s, i, items.length)),
        h("button.ed-doc-add", { type: "button", onclick: () => addItem(s.key) }, svgIcon(ICONS.plus), `Add ${s.noun}`));
    });
    const y = canvas.scrollTop;
    const caret = saveCaret();
    page.replaceChildren(header, ...sections);
    canvas.scrollTop = y;
    restoreCaret(caret);
    stats();

    nav.replaceChildren(h("p.ed-doc-nav-title", "Navigation"),
      [["basics", "Name & contact"], ...shown.map((s) => [s.key, s.label])].map(([k, label]) =>
        h("a.ed-doc-nav-link", { href: `#doc-${k}`, onclick: (e) => { e.preventDefault(); page.querySelector(`#doc-${k}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); } }, label)));
    insert.replaceWith((insert = insertMenu()));
  }

  // ---------- moving through the page like one document ----------
  const fields = () => [...page.querySelectorAll(".ed-doc-text")].filter((el) => el.offsetParent || el === document.activeElement);
  const caretOffset = (el) => {
    const sel = getSelection();
    if (!sel.rangeCount || !el.contains(sel.anchorNode)) return null;
    const r = sel.getRangeAt(0).cloneRange();
    r.selectNodeContents(el);
    r.setEnd(sel.anchorNode, sel.anchorOffset);
    return r.toString().length;
  };
  const placeCaret = (el, at) => {
    el.focus({ preventScroll: false });
    const len = el.textContent.length;
    const want = Math.max(0, Math.min(at === "end" ? len : at, len));
    const node = el.firstChild;
    const r = document.createRange();
    if (node && node.nodeType === 3) r.setStart(node, want);
    else r.selectNodeContents(el), r.collapse(want > 0 ? false : true);
    r.collapse(true);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  };
  function saveCaret() {
    const el = document.activeElement;
    if (!el?.classList?.contains("ed-doc-text") || !page.contains(el)) return null;
    return { path: el.dataset.path, at: caretOffset(el) ?? "end" };
  }
  function restoreCaret(c) {
    if (!c) return;
    const el = page.querySelector(`.ed-doc-text[data-path="${CSS.escape(c.path)}"]`);
    if (el) placeCaret(el, c.at);
  }
  // Is the caret on the first / last visual line of the field?
  const lineEdge = (el, top) => {
    const sel = getSelection();
    if (!sel.rangeCount) return true;
    const rects = sel.getRangeAt(0).getClientRects();
    const box = el.getBoundingClientRect();
    if (!rects.length) return true;
    const lh = parseFloat(getComputedStyle(el).lineHeight) || 20;
    return top ? rects[0].top - box.top < lh * 0.8 : box.bottom - rects[rects.length - 1].bottom < lh * 0.8;
  };
  page.addEventListener("keydown", (e) => {
    const el = e.target.closest?.(".ed-doc-text");
    if (!el || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const all = fields();
    const i = all.indexOf(el);
    const at = caretOffset(el);
    const len = el.textContent.length;
    const go = (j, where) => {
      const t = all[j];
      if (!t) return;
      e.preventDefault();
      placeCaret(t, where);
      t.scrollIntoView({ block: "nearest" });
    };
    if (e.key === "ArrowLeft" && at === 0) go(i - 1, "end");
    else if (e.key === "ArrowRight" && at === len) go(i + 1, 0);
    else if (e.key === "ArrowUp" && lineEdge(el, true)) go(i - 1, "end");
    else if (e.key === "ArrowDown" && lineEdge(el, false)) go(i + 1, 0);
    else if (e.key === "Backspace" && at === 0 && !len && !el.matches("li")) go(i - 1, "end");
    else if (e.key === "Tab") go(i + (e.shiftKey ? -1 : 1), "end");
  }, true);

  // where you are: the entry lights up, the ribbon names the field
  const where = h("span.ed-doc-where", { "aria-live": "polite" });
  const onSelect = () => {
    const el = document.activeElement;
    const inside = el?.classList?.contains("ed-doc-text") && page.contains(el);
    page.querySelectorAll(".ed-doc-entry.is-active").forEach((x) => x !== el?.closest?.(".ed-doc-entry") && x.classList.remove("is-active"));
    if (!inside) return void (where.textContent = "");
    el.closest(".ed-doc-entry")?.classList.add("is-active");
    const sec = el.closest(".ed-doc-section")?.querySelector(".ed-doc-h2")?.firstChild?.textContent || "Name & contact";
    where.textContent = `${sec} · ${el.dataset.ph}`;
  };
  document.addEventListener("selectionchange", onSelect);

  // status bar: words and pages, with a band where each printed page ends
  const statusBar = h("footer.ed-doc-status", { role: "status" });
  const PAGE_H = 1056;
  function stats() {
    const words = (page.innerText.match(/\S+/g) || []).length;
    requestAnimationFrame(() => {
      const pages = Math.max(1, Math.ceil(page.scrollHeight / PAGE_H));
      statusBar.textContent = `Page count ≈ ${pages} · ${words} words`;
      page.style.setProperty("--pages", pages);
    });
  }

  // ---------- ribbon ----------
  const insertMenu = () => {
    const missing = SECTIONS.filter((s) => !(ed.resume[s.key] || []).length);
    return dropdown({
      button: h("button.ed-doc-btn", { type: "button" }, svgIcon(ICONS.plus), h("span", "Insert")),
      label: "Insert a section",
      className: ".ed-doc-insert",
      items: missing.length ? missing.map((s) => ({ label: s.label, onclick: () => {
        addItem(s.key, false);
        requestAnimationFrame(() => {
          page.querySelector(`#doc-${s.key}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
          page.querySelector(`#doc-${s.key} .ed-doc-text`)?.focus({ preventScroll: true });
        });
      } })) : [{ label: "Every section is in", onclick: () => {} }],
    });
  };
  let insert = h("span");
  const themes = CURATED_THEMES.some((t) => t.name === themeOf()) ? CURATED_THEMES : [...CURATED_THEMES, { name: themeOf(), label: themeOf() }];
  const theme = selectMenu({
    options: themes.map((t) => ({ value: t.name, label: t.label })),
    value: themeOf(),
    onChange: (v) => {
      setPath(ed.resume, ["meta", "theme"], v);
      changed();
      if (mode === "preview") renderPreview();
    },
  });
  theme.control.setAttribute("aria-label", "Theme");
  const views = h("div.ed-doc-views", { role: "radiogroup", "aria-label": "View" }, [["edit", "Edit"], ["preview", "Print preview"]].map(([v, label]) =>
    h("button.ed-doc-view", { type: "button", role: "radio", "aria-checked": String(v === "edit"), dataset: { v }, onclick: () => setMode(v) }, label)));
  const btn = (icon, label, onclick, cls = "") => h(`button.ed-doc-btn${cls}`, { type: "button", title: label, "aria-label": label, onclick }, svgIcon(ICONS[icon]), h("span", label));
  const ribbon = h("header.ed-doc-ribbon",
    h("div.ed-doc-ribbon-group", h("strong.ed-doc-app", svgIcon(ICONS.doc), "Resume"),
      btn("undo", "Undo", () => undo(), ".is-icon"), btn("redo", "Redo", () => redo(), ".is-icon")),
    h("div.ed-doc-ribbon-group", insert, h("span.ed-doc-theme", theme), where),
    h("div.ed-doc-ribbon-group.is-end", views,
      btn("print", "Print / PDF", async () => {
        if (mode !== "preview") await setMode("preview");
        frame.contentWindow?.print();
      }),
      h("button.btn.btn-primary.ed-doc-done", { type: "button", onclick: () => dialog.close() }, "Done")));

  // ---------- print preview ----------
  const frame = h("iframe.ed-re-frame", { title: "Print preview", sandbox: "allow-same-origin allow-modals" });
  const paper = h("div.ed-re-paper", frame);
  const status = h("p.ed-re-status", { role: "status", "aria-live": "polite" });
  const preview = h("div.ed-doc-preview", { hidden: true }, status, paper);
  function fit() {
    const avail = canvas.clientWidth - 32;
    if (avail <= 0 || preview.hidden) return;
    const scale = Math.min(1, avail / PAGE_WIDTH);
    let height = 1056;
    try { height = Math.max(height, frame.contentDocument?.documentElement?.scrollHeight || 0); } catch { /* opaque */ }
    Object.assign(frame.style, { width: `${PAGE_WIDTH}px`, height: `${height}px`, transform: `scale(${scale})` });
    Object.assign(paper.style, { width: `${PAGE_WIDTH * scale}px`, height: `${height * scale}px` });
  }
  let token = 0;
  function renderPreview() {
    const mine = ++token;
    status.textContent = "Updating…";
    return renderResume(prune(structuredClone(ed.resume)), themeOf()).then((r) => new Promise((done) => {
      if (mine !== token) return done();
      frame.setAttribute("sandbox", r.native ? "allow-same-origin allow-modals" : "allow-modals");
      frame.onload = () => { fit(); done(); };
      frame.srcdoc = r.html;
      status.textContent = r.notice || "";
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
    views.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.v === v)));
    page.hidden = v !== "edit";
    preview.hidden = v !== "preview";
    dialog.dataset.mode = v;
    return v === "preview" ? renderPreview() : Promise.resolve();
  }

  const canvas = h("main.ed-doc-canvas", page, preview);
  const dialog = h("dialog.ed-doc", { "aria-label": "Resume editor", dataset: { mode } }, ribbon, h("div.ed-doc-body", nav, canvas), statusBar);
  const ro = new ResizeObserver(fit);
  ro.observe(canvas);

  // undo/redo and edits made elsewhere redraw the page; typing here doesn't
  hooks.onChange = () => {
    prevChange();
    if (!typing) {
      draw();
      later();
    }
  };
  dialog.addEventListener("close", () => {
    clearTimeout(timer);
    ro.disconnect();
    document.removeEventListener("selectionchange", onSelect);
    hooks.onChange = prevChange;
    dialog.remove();
    open = null;
  });
  dialog.addEventListener("keydown", (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
    } else if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
    } else if (mod && e.key.toLowerCase() === "p") {
      e.preventDefault();
      setMode("preview").then(() => frame.contentWindow?.print());
    }
  });

  document.body.appendChild(dialog);
  draw();
  dialog.showModal();
  open = dialog;
  requestAnimationFrame(() => page.querySelector(".ed-doc-name")?.focus());
}
