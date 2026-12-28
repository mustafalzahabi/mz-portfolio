// ============================================================================
// PORTFOLIO WINDOW — edit mode's frame: the same title bar, ribbon, navigation
// pane and status bar as the resume, post and tab editors (window.js), around
// the live site instead of a page canvas. The site itself is still edited in
// place; the frame holds what used to float over it (Undo, Publish, Site
// settings, Edit with AI, the page's own actions) and a list of the site's
// pages to jump between.
//
// Differences from the document editors: no zoom or paper, a "Page" tab whose
// tools follow the page you're on, File for drafts, and the navigation pane
// lists pages (and the home page's sections) instead of headings.
// ============================================================================

import { h, svgIcon } from "../utils.js";
import { ICONS } from "../icons.js";
import { rbButton, rbGroup, phone } from "./ribbon.js";
import { dropdown } from "../account.js";
import { createDocWindow } from "./window.js";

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
    nav: { id: "ed-site-nav-panel", key: "mz-site-nav", label: "Pages", topLabel: "Pages and sections", onToggle: () => requestAnimationFrame(layout) },
  });
  const big = (icon, label, onclick, o = {}) => rbButton(icon, label, onclick, { big: true, keep: false, ...o });
  const small = (icon, label, onclick, o = {}) => rbButton(icon, label, onclick, { keep: false, ...o });

  // ---------- ribbon: the resume editor's tabs and groups, where they apply ----------
  const undoBtn = small("undo", "Undo", act.undo, { title: "Undo (Ctrl+Z)" });
  const redoBtn = small("redo", "Redo", act.redo, { title: "Redo (Ctrl+Shift+Z)" });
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
  // Insert → Section ▾: the same menu as the resume editor's
  const sectionMenu = dropdown({
    button: h("button.ed-doc-btn.is-big", { type: "button" }, svgIcon(ICONS.layers), h("span", "Section ▾")),
    label: "Add a section or an entry to one",
    className: ".ed-doc-section-menu",
    head: h("div.ed-sec-menu-head", "Add a section, or an entry to one you have"),
    items: addable.map((x) => ({ label: x.label, icon: SECTION_ICONS[x.key] || "plus", onclick: () => act.addSection(x.key) })),
  });
  const pageGroups = h("div.ed-site-page-tools");
  const rb = win.ribbon({
    id: "site-rb",
    storageKey: "mz-site-doc",
    tabs: [
      ["home", "Home", [
        rbGroup("Clipboard", rbButton("paste", "Paste", clip.paste, { big: true }), rbButton("cut", "Cut", clip.cut), rbButton("copy", "Copy", clip.copy)),
        rbGroup("Undo", undoBtn, redoBtn),
        rbGroup("Edit", big("doc", "Resume", act.resume, { title: "Open the resume editor" }),
          big("sliders", "Site settings", act.settings, { title: "Colors, fonts, layout, SEO" }),
          big("sparkles", "Edit with AI", act.ai, { title: "Say what to change" })),
      ]],
      ["insert", "Insert", [
        rbGroup("Sections", sectionMenu),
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
        rbGroup("Show", ...win.show),
        rbGroup("Help", big("keyboard", "Shortcuts", act.shortcuts, { title: "Keyboard shortcuts (?)" })),
      ]],
    ],
  });
  const pageTab = rb.tablist.querySelector("#site-rb-tab-page");

  // ---------- title bar: the save state (click: what changed) and Publish ----------
  const statusEl = h("button.ed-doc-save.ed-status", { type: "button", title: "See what changed", onclick: act.changes });
  const saveBtn = h("button.btn.btn-primary.ed-doc-publish", { type: "button", onclick: act.publish }, "Publish");

  // ---------- navigation: the site's pages, and the home page's sections ----------
  const list = h("div.ed-doc-nav-list.ed-site-pages");
  const link = (icon, label, href, { current = false, sub = false, onclick = null } = {}) =>
    h(`a.ed-doc-nav-link${sub ? ".is-sub" : ""}`, {
      href, "aria-current": current ? "page" : null,
      onclick: (e) => {
        e.preventDefault();
        if (phone()) win.toggleNav(false);
        (onclick || (() => go(href)))();
      },
    }, svgIcon(ICONS[icon] || ICONS.doc), h("span", label));
  const title = (text) => h("p.ed-doc-nav-title", text);

  /** The home page's sections, from the page itself (what a visitor sees, in order). */
  function sections() {
    return [...document.querySelectorAll("#view section[data-section]")].map((s) => ({
      key: s.dataset.section,
      el: s,
      label: (s.querySelector("h2")?.textContent || s.dataset.section).trim(),
    })).filter((x) => x.label);
  }
  function scrollToSection(el) {
    const sticky = document.querySelector(".tabs, .page-bar")?.offsetHeight || 0;
    const top = el.getBoundingClientRect().top + scrollY - (parseFloat(document.documentElement.style.getPropertyValue("--ed-top")) || 0) - sticky - 12;
    scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }

  function drawNav() {
    const { base, page, vm, cfg } = site();
    const editHref = (path) => `${base}${path}/edit`;
    const items = [title("Pages"), link("user", cfg.text?.tabs?.profile || "Home", editHref(""), { current: page === "profile" })];
    if (page === "profile") items.push(...sections().map((s) => link(SECTION_ICONS[s.key] || "doc", s.label, `#${s.key}`, { sub: true, onclick: () => scrollToSection(s.el) })));
    items.push(link("doc", "Resume", editHref("/resume"), { onclick: act.resume }));
    if (cfg.blog?.enabled && vm?.posts?.length) items.push(link("blog", cfg.text?.tabs?.blog || "Blog", editHref("/blog"), { current: page === "blog" }));
    for (const t of cfg.tabs || []) items.push(link(t.type === "link" ? "link" : "file", t.label, editHref(`/tab/${encodeURIComponent(t.slug)}`), { current: page === `tab:${t.slug}` }));
    const projects = vm?.projects || [];
    if (projects.length) {
      items.push(title("Projects"));
      for (const p of projects) items.push(link("layers", p.name, editHref(`/project/${encodeURIComponent(p.slug)}`), { current: page === `project:${p.slug}` }));
    }
    const posts = own && cfg.blog?.enabled ? vm?.posts || [] : [];
    if (posts.length) {
      items.push(title("Posts"));
      for (const p of posts) items.push(link("doc", p.title, editHref(`/blog/${encodeURIComponent(p.slug)}`), { current: page === `post:${p.slug}` }));
    }
    list.replaceChildren(...items);
    list.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
  }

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
    close: { label: "Done editing", onclick: act.done },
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
    undoBtn,
    redoBtn,
    statusEl,
    saveBtn,
    /** A page was drawn: its name, the Page tab's tools, the pages list and the counts. */
    page(label, tabLabel = "Page") {
      const { vm, cfg } = site();
      where.textContent = label;
      pageTab.textContent = tabLabel;
      pageGroups.replaceChildren();
      drawNav();
      const n = (x, one) => `${x} ${one}${x === 1 ? "" : "s"}`;
      counts.textContent = [n(sections().length || 0, "section"), n(vm?.projects?.length || 0, "project"), n(cfg.tabs?.length || 0, "tab")].join(" · ");
    },
    /** One of the page's own actions (Delete project, New post…), as a button in the Page tab. */
    action(label, icon, onclick) {
      let group = pageGroups.querySelector(".ed-rb-group");
      if (!group) pageGroups.appendChild((group = rbGroup(where.textContent.split(" · ")[0] || "This page")));
      const items = group.querySelector(".ed-rb-items");
      if ([...items.children].some((b) => b.textContent === label)) return;
      items.appendChild(big(icon, label, onclick, { cls: icon === "trash" ? ".is-danger" : "" }));
    },
    /** Nothing of its own on this page: a note in a captioned group, as the resume's "Everything is filled in". */
    empty(text) {
      if (!pageGroups.childElementCount) pageGroups.appendChild(rbGroup(where.textContent.split(" · ")[0] || "This page", h("span.ed-rb-empty", text)));
    },
    say,
    remove() {
      ro.disconnect();
      removeEventListener("resize", layout);
      document.removeEventListener("pointerdown", onOutside, true);
      el.remove();
      for (const k of ["--ed-top", "--ed-bottom", "--ed-left"]) root.style.removeProperty(k);
    },
  };
}
