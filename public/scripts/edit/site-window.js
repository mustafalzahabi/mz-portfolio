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
//
// Everything that changes the page is in the ribbon: Home works on the section
// or entry you clicked (page-tools.js), Design has the photo, the banner and the
// site's look, and a project or a tab gets a tab of its own beside them.
// ============================================================================

import { h, svgIcon } from "../utils.js";
import { ICONS } from "../icons.js";
import { rbButton, rbGroup, rbMenu, phone } from "./ribbon.js";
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
 *                                  addSection(key), addProject, addTab, newPost, saveDraft, download, discard, changes, shortcuts;
 *                                  settings(card) opens Site settings, at one of its cards
 * @param {Array<{key: string, label: string}>} o.sections  what Insert → Section ▾ offers
 * @param {object} o.tools          the picked section's and entry's groups for Home (page-tools.js)
 * @returns the window and its live parts
 */
export function mountSiteWindow({ own, site, go, do: act, sections: addable = [], tools }) {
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
  // Insert → Section ▾: the same menu as the resume editor's (hidden sections come back from View → Hidden)
  const sectionsGroup = rbGroup("Sections", dropdown({
    button: h("button.ed-doc-btn.is-big", { type: "button" }, svgIcon(ICONS.layers), h("span", "Section ▾")),
    label: "Add a section or an entry to one",
    className: ".ed-doc-section-menu",
    head: h("div.ed-sec-menu-head", "Add a section, or an entry to one you have"),
    items: addable.map((x) => ({ label: x.label, icon: SECTION_ICONS[x.key] || "plus", onclick: () => act.addSection(x.key) })),
  }));
  // View → Hidden ▾: everything hidden on the site (tabs, sections, contact details, repos), each brought back with a click
  const hiddenMenu = (list) => rbMenu("eyeOff", `Hidden (${list.length})`,
    list.flatMap((x, i) => [...(i && x.kind !== list[i - 1].kind ? ["sep"] : []), { label: x.label, icon: x.icon || "eye", onclick: x.onclick }]),
    { title: "Show something hidden again", head: "Hidden from visitors: click one to show it again" });
  const hiddenGroup = rbGroup("Hidden");
  hiddenGroup.hidden = true;
  let hiddenKey = "";
  const pageGroups = h("div.ed-site-page-tools");
  // redrawn with the page: the header's images (Design) and the contact details still to add (Insert)
  const headerGroup = rbGroup("Header");
  const detailsGroup = rbGroup("Contact details");
  headerGroup.hidden = detailsGroup.hidden = true;
  // Design: each look has its button; it opens Site settings beside the page, at that setting
  const setting = (icon, label, card, title) => small(icon, label, () => act.settings(card), { title });
  const settingItem = (icon, label, card) => ({ icon, label, onclick: () => act.settings(card) });
  // a page's own text tools (a custom tab's), in the tabs where the post editor has them
  const ctx = { home: h("div.ed-site-page-tools"), insert: h("div.ed-site-page-tools"), view: h("div.ed-site-page-tools") };
  const rb = win.ribbon({
    id: "site-rb",
    storageKey: "mz-site-doc",
    tabs: [
      ["home", "Home", [
        rbGroup("Clipboard", rbButton("paste", "Paste", clip.paste, { big: true }), rbButton("cut", "Cut", clip.cut), rbButton("copy", "Copy", clip.copy)),
        rbGroup("Undo", undoBtn, redoBtn),
        ctx.home,
        ...tools.groups,
        rbGroup("Edit", big("doc", "Resume", act.resume, { title: "Open the resume editor" }),
          act.ai ? big("sparkles", "Edit with AI", act.ai, { title: "Say what to change" }) : null),
      ]],
      ["insert", "Insert", [
        ctx.insert,
        sectionsGroup,
        detailsGroup,
        rbGroup("Pages", big("layers", "Project", act.addProject, { title: "Add a project, with a page of its own" }),
          small("file", "Tab", act.addTab, { title: "Add a tab: a page of its own" }),
          own ? small("blog", "Post", act.newPost, { title: "Write a blog post" }) : null),
      ]],
      ["design", "Design", [
        headerGroup,
        rbGroup("Style", setting("palette", "Colors", "colors", "Your palette"), setting("bold", "Fonts", "typography", "Typefaces and text size"),
          rbMenu("sparkles", "Effects", [
            settingItem("moon", "Light and dark", "theme"), settingItem("layers", "Corners and depth", "shape"), settingItem("zap", "Animations", "animation"),
          ], { title: "Light and dark, corners, animations", big: false })),
        rbGroup("Layout", rbMenu("sidebar", "Layout", [
          settingItem("user", "Header", "header"), settingItem("list", "Order of sections", "sections"), settingItem("menu", "Section menu", "navbar"), settingItem("minus", "Footer", "footer"),
        ], { title: "Header, sections, section menu, footer", big: false }),
        rbMenu("doc", "Content", [
          settingItem("pencil", "Wording and dates", "text"), settingItem("folder", "Projects from GitHub", "projects"), settingItem("zap", "Skills", "skills"),
          settingItem("tag", "Tags", "tags"), settingItem("blog", "Blog", "blog"), settingItem("file", "Resume for visitors", "resume"),
        ], { title: "How projects, skills, posts and the resume are shown", big: false })),
        rbGroup("Settings", big("sliders", "All settings", () => act.settings(), { title: "Site settings, with a search" })),
      ]],
      ["page", "Page", [pageGroups]],
      ["file", "File", [
        rbGroup("Changes", big("eye", "See changes", act.changes, { title: "What changed since you last published" }),
          small("undo", "Discard changes", act.discard, { cls: ".is-danger" })),
        rbGroup("Draft", own ? small("upload", "Save draft to account", act.saveDraft, { title: "Continue on another device" }) : null,
          small("download", "Download resume.json", act.download), setting("code", "Edit as JSON", "json", "Everything as raw JSON, for bulk edits")),
        rbGroup("Sharing", setting("share", "Search and sharing", "seo", "How your portfolio appears in search results and link previews")),
      ]],
      ["view", "View", [
        ctx.view,
        rbGroup("Show", ...win.show),
        hiddenGroup,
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
    if (page === "profile") {
      tools.pick(key); // Home's section tools work on it
      return sectionEl(key) && scrollToSection(sectionEl(key));
    }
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
    /** A page was drawn: its name, the sections and the counts; its own tools come next, then settle(). */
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
    /** The page is drawn: a page without tools of its own has no tab for them. */
    settle() {
      pageTab.hidden = !pageGroups.childElementCount;
      if (pageTab.hidden && rb.tab === "page") rb.selectTab("home", true);
    },
    /** Opens a ribbon tab ("design", "page"…). */
    selectTab: (k) => rb.selectTab(k),
    /** Design → Photo ▾ and Banner ▾: entries as (button) => items; null while the header isn't there. */
    images({ photo, banner }) {
      const menus = [
        photo && rbMenu("camera", "Photo", photo, { title: "Your photo: change, crop or remove it" }),
        banner && rbMenu("image", "Banner", banner, { title: "The image behind your name" }),
      ].filter(Boolean);
      headerGroup.hidden = !menus.length;
      headerGroup.querySelector(".ed-rb-items").replaceChildren(...menus);
    },
    /** Opens Design → Photo ▾ (or Banner ▾), from a click on the image itself. */
    openImage(i = 0) {
      rb.selectTab("design");
      requestAnimationFrame(() => headerGroup.querySelectorAll(".ed-doc-btn")[i]?.click());
    },
    /** Insert → Contact ▾: what the header can still get ({label, icon, onclick(button)}). */
    details(list = []) {
      detailsGroup.hidden = !list.length;
      detailsGroup.querySelector(".ed-rb-items").replaceChildren(rbMenu("contact", "Contact",
        (button) => list.map((x) => ({ label: x.label, icon: x.icon, onclick: () => x.onclick(button) })),
        { title: "Add a link or a contact detail under your name", head: "Shown under your name" }));
    },
    /** A page's own tools: groups for Home, Insert and View (shown until the next page). */
    tools({ home = [], insert = [], view = [] } = {}) {
      ctx.home.replaceChildren(...home.filter(Boolean));
      ctx.insert.replaceChildren(...insert.filter(Boolean));
      ctx.view.replaceChildren(...view.filter(Boolean));
    },
    /** A page's own groups in the Page tab, in front of its actions; drawn again, a group (data-tools) takes its old place. */
    pageTools(...groups) {
      for (const g of groups.filter(Boolean)) if (g.dataset.tools) pageGroups.querySelector(`[data-tools="${g.dataset.tools}"]`)?.remove();
      pageGroups.prepend(...groups.filter(Boolean));
    },
    /** View → Hidden ▾ lists these ({kind, label, icon, onclick}, grouped by kind); none hides the group. */
    hidden(list = []) {
      const key = list.map((x) => `${x.kind}:${x.label}`).join("|");
      if (key === hiddenKey) return;
      hiddenKey = key;
      hiddenGroup.hidden = !list.length;
      hiddenGroup.querySelector(".ed-rb-items").replaceChildren(...(list.length ? [hiddenMenu(list)] : []));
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
      tools.remove();
      removeEventListener("scroll", onScroll);
      ro.disconnect();
      removeEventListener("resize", layout);
      document.removeEventListener("pointerdown", onOutside, true);
      el.remove();
      for (const k of ["--ed-top", "--ed-bottom", "--ed-left"]) root.style.removeProperty(k);
    },
  };
}
