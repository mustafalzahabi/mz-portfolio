// ============================================================================
// PORTFOLIO WINDOW — edit mode's frame: the same title bar, ribbon, navigation
// pane and status bar as the resume, post and tab editors (window.js), around
// the live site instead of a page canvas. The site itself is still edited in
// place; the frame holds what used to float over it (Undo, Publish, Site
// settings, Edit with AI, the page's own actions) and the portfolio's
// sections to jump between (pages are the site's own tabs, as visitors see).
//
// Differences from the document editors: no zoom or paper, a "Page" tab whose
// tools follow the page you're on, File for drafts. A page with text of its own
// (a custom tab) adds its text tools to Home, Insert and View, its modes to the
// title bar and its headings to the Sections pane while you're on it.
// ============================================================================

import { h, svgIcon } from "../utils.js";
import { ICONS } from "../icons.js";
import { rbButton, rbGroup, rbCheck, phone } from "./ribbon.js";
import { dropdown } from "../account.js";
import { createDocWindow } from "./window.js";
import { labelKeys } from "./shortcuts.js";

const SECTION_ICONS = { about: "user", work: "folder", experience: "folder", projects: "layers", education: "doc", skills: "zap", volunteer: "user", awards: "star", certificates: "check", publications: "file", languages: "globe", interests: "tag", references: "quote", contact: "mail", blog: "blog" };

/**
 * @param {object} o
 * @param {boolean} o.own           your own portfolio (drafts in your account, posts)
 * @param {() => object} o.site     { base, page, vm, cfg }
 * @param {(href: string) => void} o.go
 * @param {object} o.do             the actions: undo, redo, publish, done, ai, settings, resume,
 *                                  addSection(key), addProject, addTab, newPost, saveDraft, download, discard, changes, shortcuts
 * @param {Array<{key: string, label: string}>} o.sections  what Insert → Section ▾ offers
 * @returns the window and its live parts
 */
export function mountSiteWindow({ own, site, go, do: act, sections: addable = [] }) {
  const win = createDocWindow({
    app: "Portfolio", icon: "globe", label: "Edit mode", tag: "div", cls: ".ed-site-doc",
    nav: { id: "ed-site-nav-panel", key: "mz-site-nav", label: "Sections", topLabel: "Sections", onToggle: () => requestAnimationFrame(layout) },
  });
  const big = (icon, label, onclick, o = {}) => rbButton(icon, label, onclick, { big: true, keep: false, ...o });
  const small = (icon, label, onclick, o = {}) => rbButton(icon, label, onclick, { keep: false, ...o });

  // ---------- ribbon: the resume editor's tabs and groups, where they apply ----------
  const undoBtn = small("undo", "Undo", act.undo, { keys: "undo" });
  const redoBtn = small("redo", "Redo", act.redo, { keys: "redo" });
  // the clipboard works on the text you're typing on the page, as in the resume
  const clip = {
    cut: () => document.execCommand("cut"),
    copy: () => document.execCommand("copy"),
    paste: async () => {
      try {
        document.execCommand("insertText", false, await navigator.clipboard.readText());
      } catch {
        say("Your browser keeps the clipboard private here: press Ctrl+V (⌘V) to paste.");
      }
    },
  };
  // Insert → Section ▾: the same menu as the resume editor's, plus the hidden sections to show again
  const sectionMenu = (hidden = []) => dropdown({
    button: h("button.ed-doc-btn.is-big", { type: "button" }, svgIcon(ICONS.layers), h("span", "Section ▾")),
    label: "Add a section or an entry to one",
    className: ".ed-doc-section-menu",
    head: h("div.ed-sec-menu-head", "Add a section, or an entry to one you have"),
    items: [
      ...addable.map((x) => ({ label: x.label, icon: SECTION_ICONS[x.key] || "plus", onclick: () => act.addSection(x.key) })),
      ...(hidden.length ? ["sep"] : []),
      ...hidden.map((x) => ({ label: `Show ${x.label}`, icon: "eye", onclick: () => act.showSection(x.key) })),
    ],
  });
  const sectionsGroup = rbGroup("Sections", sectionMenu());
  let hiddenKey = "";
  const pageGroups = h("div.ed-site-page-tools");
  // a page's own text tools (a custom tab's), in the tabs where the post editor has them
  const ctx = { home: h("div.ed-site-page-tools"), insert: h("div.ed-site-page-tools"), view: h("div.ed-site-page-tools") };
  // View → Tabs: the tabs that can be hidden, as switches (a hidden one comes back from here)
  const tabsGroup = rbGroup("Tabs");
  tabsGroup.hidden = true;
  const rb = win.ribbon({
    id: "site-rb",
    storageKey: "mz-site-doc",
    tabs: [
      ["home", "Home", [
        rbGroup("Clipboard", rbButton("paste", "Paste", clip.paste, { big: true }), rbButton("cut", "Cut", clip.cut), rbButton("copy", "Copy", clip.copy)),
        rbGroup("Undo", undoBtn, redoBtn),
        ctx.home,
        rbGroup("Edit", big("doc", "Resume", act.resume, { title: "Open the resume editor" }),
          big("sliders", "Site settings", act.settings, { title: "Colors, fonts, layout, SEO" }),
          act.ai ? big("sparkles", "Edit with AI", act.ai, { title: "Say what to change" }) : null),
      ]],
      ["insert", "Insert", [
        ctx.insert,
        sectionsGroup,
        rbGroup("Pages", big("layers", "Project", act.addProject, { title: "Add a project, with a page of its own" }),
          small("file", "Tab", act.addTab, { title: "Add a tab: a page of its own" }),
          own ? small("blog", "Post", act.newPost, { title: "Write a blog post" }) : null),
      ]],
      ["page", "Page", [pageGroups]],
      ["file", "File", [
        rbGroup("Changes", big("eye", "See changes", act.changes, { title: "What changed since you last published" }),
          small("undo", "Discard changes", act.discard, { cls: ".is-danger" })),
        rbGroup("Draft", own ? small("upload", "Save draft to account", act.saveDraft, { title: "Continue on another device" }) : null,
          small("download", "Download resume.json", act.download)),
      ]],
      ["view", "View", [
        ctx.view,
        rbGroup("Show", ...win.show),
        tabsGroup,
        rbGroup("Help", big("keyboard", "Shortcuts", act.shortcuts, { title: "Keyboard shortcuts", keys: "help" })),
      ]],
    ],
  });
  const pageTab = rb.tablist.querySelector("#site-rb-tab-page");

  // ---------- title bar: the save state (click: what changed) and Publish ----------
  const statusEl = h("button.ed-doc-save.ed-status", { type: "button", title: "See what changed", onclick: act.changes });
  const saveBtn = labelKeys(h("button.btn.btn-primary.ed-doc-publish", { type: "button", onclick: act.publish }, "Publish"), "publish", "Publish your portfolio");

  // ---------- navigation: the portfolio's sections (a tab's own headings while you're on it) ----------
  const list = h("div.ed-doc-nav-list.ed-site-pages");
  const link = (icon, label, { sub = false, onclick, key = "" }) =>
    h(`a.ed-doc-nav-link${sub ? ".is-sub" : ""}`, {
      href: key ? `#${key}` : "#",
      dataset: { key },
      onclick: (e) => {
        e.preventDefault();
        if (phone()) win.toggleNav(false);
        onclick();
      },
    }, svgIcon(ICONS[icon] || ICONS.doc), h("span", label));
  const title = (text) => h("p.ed-doc-nav-title", text);

  /** The home page's sections, from the page itself (what a visitor sees, in order). */
  const domSections = () => [...document.querySelectorAll("#view section[data-section]")].map((s) => ({
    key: s.dataset.section,
    label: (s.querySelector("h2")?.textContent || s.dataset.section).trim(),
  })).filter((x) => x.label);
  // away from home the sections aren't on the page: the last ones seen there, or the order in the settings
  let known = [];
  function sections() {
    const { page, vm, cfg } = site();
    if (page === "profile") return (known = domSections());
    if (known.length) return known;
    const hidden = new Set(cfg.sections?.hide || []);
    const label = (k) => cfg.text?.sections?.[k] || addable.find((x) => x.key === k)?.label || k;
    const has = (k) => (k === "about" ? Boolean(vm?.basics?.summary) : Array.isArray(vm?.[k]) && vm[k].length > 0);
    return (cfg.sections?.order || []).filter((k) => !hidden.has(k) && has(k)).map((k) => ({ key: k, label: label(k) }));
  }
  const sectionEl = (key) => document.querySelector(`#view section[data-section="${CSS.escape(key)}"]`);
  function scrollToSection(el) {
    const sticky = document.querySelector(".tabs, .page-bar")?.offsetHeight || 0;
    const top = el.getBoundingClientRect().top + scrollY - (parseFloat(document.documentElement.style.getPropertyValue("--ed-top")) || 0) - sticky - 12;
    scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }
  // from another page, a section goes home first, then to the section once it's drawn
  let pendingKey = "";
  function goToSection(key) {
    const { base, page } = site();
    if (page === "profile") return sectionEl(key) && scrollToSection(sectionEl(key));
    pendingKey = key;
    go(`${base}/edit`);
  }

  let outline = null; // { title, items: [{ text, level }], pick(i) } while a page lists its own headings
  function drawNav() {
    if (outline) {
      const top = Math.min(...outline.items.map((x) => x.level), 4);
      list.replaceChildren(title(outline.title),
        ...(outline.items.length
          ? outline.items.map((x, i) => {
            const a = link("heading", x.text, { onclick: () => outline.pick(i) });
            a.style.marginInlineStart = `${(x.level - top) * 0.9}rem`;
            return a;
          })
          : [h("p.ed-post-outline-empty", outline.empty || "Headings you add show here.")]));
      return;
    }
    const items = sections();
    list.replaceChildren(title(site().page === "profile" ? "Sections" : "Portfolio sections"),
      ...(items.length
        ? items.map((s) => link(SECTION_ICONS[s.key] || "doc", s.label, { key: s.key, onclick: () => goToSection(s.key) }))
        : [h("p.ed-post-outline-empty", "Sections you add (Insert → Section) show here.")]));
    markNav();
  }
  // the section in view is marked, as on the site's own section menu
  function markNav() {
    if (outline || site().page !== "profile") return;
    const line = (parseFloat(document.documentElement.style.getPropertyValue("--ed-top")) || 0) + innerHeight / 3;
    let cur = "";
    for (const s of document.querySelectorAll("#view section[data-section]")) if (s.getBoundingClientRect().top < line) cur = s.dataset.section;
    list.querySelectorAll(".ed-doc-nav-link").forEach((a) => (a.dataset.key === cur ? a.setAttribute("aria-current", "location") : a.removeAttribute("aria-current")));
  }
  let markQueued = false;
  const onScroll = () => {
    if (markQueued) return;
    markQueued = true;
    requestAnimationFrame(() => { markQueued = false; markNav(); });
  };
  addEventListener("scroll", onScroll, { passive: true });

  // ---------- status bar ----------
  const where = h("span.ed-doc-where");
  const note = h("span.ed-doc-note", { role: "status", "aria-live": "polite" });
  const counts = h("span.ed-doc-words");
  function say(text) {
    note.textContent = text;
    setTimeout(() => note.textContent === text && (note.textContent = ""), 5000);
  }

  const el = win.build({
    actions: [statusEl, saveBtn],
    close: { label: "Close the editor", onclick: act.done },
    panel: [list],
    status: [where, note, null, counts],
  });

  // ---------- the live page sits between the bars ----------
  const body = el.querySelector(".ed-doc-body");
  const navEl = el.querySelector(".ed-doc-nav");
  const root = document.documentElement;
  function layout() {
    if (!el.isConnected) return;
    const r = body.getBoundingClientRect();
    root.style.setProperty("--ed-top", `${Math.round(r.top)}px`);
    root.style.setProperty("--ed-bottom", `${Math.round(innerHeight - r.bottom)}px`);
    root.style.setProperty("--ed-left", `${phone() ? 0 : Math.round(navEl.getBoundingClientRect().width)}px`);
  }
  const ro = new ResizeObserver(layout);
  ro.observe(body);
  ro.observe(navEl);
  addEventListener("resize", layout);
  // phones: the drawer closes when you tap the page
  const onOutside = (e) => phone() && win.navOpen() && !el.contains(e.target) && win.toggleNav(false);
  document.addEventListener("pointerdown", onOutside, true);

  document.body.appendChild(el);
  win.restore();
  layout();

  return {
    el,
    win,
    undoBtn,
    redoBtn,
    statusEl,
    saveBtn,
    /** A page was drawn: its name, the Page tab's tools, the sections and the counts. */
    page(label, tabLabel = "Page") {
      const { vm, cfg, page } = site();
      where.textContent = label;
      pageTab.textContent = tabLabel;
      pageGroups.replaceChildren();
      Object.values(ctx).forEach((x) => x.replaceChildren());
      win.modes(null);
      outline = null;
      drawNav();
      if (pendingKey && page === "profile") {
        const key = pendingKey;
        pendingKey = "";
        requestAnimationFrame(() => sectionEl(key) && scrollToSection(sectionEl(key)));
      }
      const n = (x, one) => `${x} ${one}${x === 1 ? "" : "s"}`;
      counts.textContent = [n(sections().length || 0, "section"), n(vm?.projects?.length || 0, "project"), n(cfg.tabs?.length || 0, "tab")].join(" · ");
    },
    /** One of the page's own actions (Delete project, New post…), as a button in the Page tab. */
    action(label, icon, onclick) {
      let group = pageGroups.querySelector(".ed-rb-group.is-page-actions");
      if (!group) {
        group = rbGroup(where.textContent.split(" · ")[0] || "This page");
        group.classList.add("is-page-actions");
        pageGroups.appendChild(group);
      }
      const items = group.querySelector(".ed-rb-items");
      if ([...items.children].some((b) => b.textContent === label)) return;
      items.appendChild(big(icon, label, onclick, { cls: icon === "trash" ? ".is-danger" : "" }));
    },
    /** Nothing of its own on this page: a note in a captioned group, as the resume's "Everything is filled in". */
    empty(text) {
      if (!pageGroups.childElementCount) pageGroups.appendChild(rbGroup(where.textContent.split(" · ")[0] || "This page", h("span.ed-rb-empty", text)));
    },
    /** A page's own tools: groups for Home, Insert and View (shown until the next page). */
    tools({ home = [], insert = [], view = [] } = {}) {
      ctx.home.replaceChildren(...home.filter(Boolean));
      ctx.insert.replaceChildren(...insert.filter(Boolean));
      ctx.view.replaceChildren(...view.filter(Boolean));
    },
    /** A page's own groups in the Page tab, in front of its actions. */
    pageTools(...groups) {
      pageGroups.prepend(...groups.filter(Boolean));
    },
    /** Insert → Section ▾ lists these hidden sections ({key, label}) to show again. */
    hiddenSections(list = []) {
      const key = list.map((x) => x.key).join();
      if (key === hiddenKey) return;
      hiddenKey = key;
      sectionsGroup.querySelector(".ed-rb-items").replaceChildren(sectionMenu(list));
    },
    /** View → Tabs: one switch per tab that can be hidden ({label, on, onchange}); none hides the group. */
    tabs(list = []) {
      tabsGroup.hidden = !list.length;
      tabsGroup.querySelector(".ed-rb-items").replaceChildren(...list.map((t) => {
        const [check, box] = rbCheck(t.label, t.onchange, t.on);
        check.title = `${t.on ? "Hide" : "Show"} the “${t.label}” tab`;
        box.setAttribute("aria-label", `“${t.label}” tab shown`);
        return check;
      }));
    },
    /** The title bar's mode switch (see window.js); null removes it. */
    modes: (o) => win.modes(o),
    /** The Sections pane lists a page's own headings instead (null: the portfolio's sections again). */
    outline(o) {
      outline = o;
      drawNav();
    },
    /** Where you are, in the status bar. */
    where(text) {
      where.textContent = text;
    },
    say,
    remove() {
      removeEventListener("scroll", onScroll);
      ro.disconnect();
      removeEventListener("resize", layout);
      document.removeEventListener("pointerdown", onOutside, true);
      el.remove();
      for (const k of ["--ed-top", "--ed-bottom", "--ed-left"]) root.style.removeProperty(k);
    },
  };
}
